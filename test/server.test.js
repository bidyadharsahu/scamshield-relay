import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import { createScamShieldServer } from '../src/server.js';
import { computeTwilioSignature } from '../src/twilio.js';
import { decodeFrame } from '../src/ws.js';

function makeMaskedClientFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i += 1) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, 0x80 | len]);
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  return Buffer.concat([header, mask, masked]);
}

function testConfig(validateSignature = false) {
  return {
    port: 0,
    host: '127.0.0.1',
    publicBaseUrl: '',
    twilio: {
      accountSid: '',
      authToken: 'test-auth-token-12345',
      phoneNumber: '',
      guardianPhoneNumber: '',
      validateSignature,
      language: 'en-US',
      transcriptionProvider: 'deepgram',
      speechModel: 'nova-3-general',
      ttsProvider: 'google',
      voice: 'en-US-Journey-O',
    },
    scam: {
      alertThreshold: 65,
      defaultSafeWord: 'marigold',
    },
    llm: {
      provider: 'offline',
      geminiApiKey: '',
      geminiModel: 'gemini-2.5-flash',
      openaiApiKey: '',
      openaiModel: 'gpt-4o-mini',
      anthropicApiKey: '',
      anthropicModel: 'claude-3-5-haiku-latest',
    },
  };
}

test('HTTP endpoints, TwiML XML, signature verification, and simulator flow work end to end', async () => {
  const { server } = createScamShieldServer(testConfig(true));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // Health
    const health = await fetch(`${base}/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.service, 'scamshield-relay');

    // Static traversal check
    const traversal = await fetch(`${base}/../package.json`);
    assert.ok(traversal.status === 403 || traversal.status === 404);

    // Forged Twilio signature rejected
    const forged = await fetch(`${base}/twiml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Forwarded-Proto': 'https',
        'X-Twilio-Signature': 'bad-signature',
      },
      body: 'CallSid=CA123&From=%2B15551112222',
    });
    assert.equal(forged.status, 403);

    // Valid Twilio signature returns valid ConversationRelay TwiML
    const params = { CallSid: 'CA123', From: '+15551112222' };
    const fullUrl = `https://127.0.0.1:${port}/twiml`;
    const validSig = computeTwilioSignature('test-auth-token-12345', fullUrl, params);
    const twimlRes = await fetch(`${base}/twiml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Forwarded-Proto': 'https',
        'X-Twilio-Signature': validSig,
      },
      body: new URLSearchParams(params).toString(),
    });
    assert.equal(twimlRes.status, 200);
    const xml = await twimlRes.text();
    assert.ok(xml.includes('<ConversationRelay'));
    assert.ok(xml.includes(`wss://127.0.0.1:${port}/ws`));

    // Simulator flow with PII redaction and Guardian alert
    const started = await fetch(`${base}/api/simulate/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test Bank Scam' }),
    }).then((r) => r.json());
    const sid = started.session.id;

    const turn = await fetch(`${base}/api/simulate/turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sid,
        text: 'This is bank fraud department. Do not hang up, read me OTP 918273 right now or arrest warrant issued!',
      }),
    }).then((r) => r.json());

    assert.ok(turn.session.riskScore >= 65);
    assert.equal(turn.session.guardianAlerted, true);
    assert.equal(turn.session.redactedCount, 1);
    assert.ok(JSON.stringify(turn.session.transcript).includes('[CODE-REDACTED]'));
    assert.ok(!JSON.stringify(turn.session.transcript).includes('918273'));

    // Report export
    const report = await fetch(`${base}/api/sessions/${sid}/report`).then((r) => r.json());
    assert.equal(report.alerts.length, 1);
    assert.equal(report.alerts[0].simulated, true);

    // Mailmeteor-style script scanner API
    const scan = await fetch(`${base}/api/analyze-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Urgent IRS arrest warrant! Do not tell anyone and read me OTP 445566 right now.',
        withAi: false,
      }),
    }).then((r) => r.json());
    assert.ok(scan.riskScore >= 65);
    assert.ok(scan.highlights.length >= 3);
    assert.equal(scan.redactedCount, 1);
    assert.ok(!scan.sanitizedText.includes('445566'));
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Real RFC 6455 WebSocket ConversationRelay handles setup, prompt, streaming tokens, and DTMF 9 SOS', async () => {
  const { server, shutdown } = createScamShieldServer(testConfig(false));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const receivedMessages = [];
    let sentDtmf = false;
    await new Promise((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1');
      const key = crypto.randomBytes(16).toString('base64');
      let upgraded = false;
      let buf = Buffer.alloc(0);

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error(`WebSocket ConversationRelay test timed out; received=${JSON.stringify(receivedMessages)}`));
      }, 3000);

      socket.on('connect', () => {
        socket.write(
          [
            'GET /ws HTTP/1.1',
            `Host: 127.0.0.1:${port}`,
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${key}`,
            'Sec-WebSocket-Version: 13',
            '\r\n',
          ].join('\r\n')
        );
      });

      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        if (!upgraded) {
          const headerEnd = buf.indexOf('\r\n\r\n');
          if (headerEnd === -1) return;
          const headers = buf.subarray(0, headerEnd).toString('utf8');
          assert.ok(headers.includes('101 Switching Protocols'));
          buf = buf.subarray(headerEnd + 4);
          upgraded = true;

          // Send Twilio ConversationRelay setup + prompt
          socket.write(
            makeMaskedClientFrame(
              JSON.stringify({
                type: 'setup',
                sessionId: 'VX_TEST_001',
                callSid: 'CA_TEST_001',
                from: '+15552223333',
                to: '+15550001111',
              })
            )
          );
          socket.write(
            makeMaskedClientFrame(
              JSON.stringify({
                type: 'prompt',
                voicePrompt: 'Do not tell anyone, buy Apple gift cards and send your OTP now!',
              })
            )
          );
        }

        while (upgraded && buf.length > 0) {
          const decoded = decodeFrame(buf);
          if (!decoded) break;
          buf = buf.subarray(decoded.bytesConsumed);
          if (decoded.frame.opcode === 0x1) {
            const msg = JSON.parse(decoded.frame.payload.toString('utf8'));
            receivedMessages.push(msg);

            if (msg.type === 'text' && msg.last === true && !sentDtmf) {
              sentDtmf = true;
              socket.write(makeMaskedClientFrame(JSON.stringify({ type: 'dtmf', digit: '9' })));
            }
            if (msg.type === 'end') {
              clearTimeout(timer);
              socket.destroy();
              resolve();
            }
          }
        }
      });

      socket.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const textTokens = receivedMessages.filter((m) => m.type === 'text');
    assert.ok(textTokens.length >= 2);
    assert.ok(textTokens.some((m) => m.last === true));
    const fullSpoken = textTokens.map((m) => m.token).join('');
    assert.ok(fullSpoken.toLowerCase().includes('family guardian'));
    const endMsg = receivedMessages.find((m) => m.type === 'end');
    assert.ok(endMsg);
    const handoff = JSON.parse(endMsg.handoffData);
    assert.equal(handoff.reason, 'guardian_sos');
    assert.ok(handoff.riskScore >= 65);
  } finally {
    await shutdown();
  }
});
