import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { acceptWebSocketUpgrade } from './ws.js';
import {
  buildConversationRelayTwiml,
  httpToWsUrl,
  resolveBaseUrl,
  sendGuardianSms,
  validateTwilioSignature,
} from './twilio.js';
import {
  analyzeUtterance,
  applyAiRiskBoost,
  evaluateDefenseResponse,
  findScamHighlights,
  redactSensitive,
} from './scamEngine.js';
import { SCENARIOS, getScenarioById } from './scenarios.js';
import {
  chunkForStreaming,
  generateGuardianReply,
  getLastLlmNotice,
  resolveActiveProvider,
} from './llm.js';
import { SessionStore } from './sessionStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MAX_BODY_BYTES = 256 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const raw = await readRawBody(req);
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

async function readFormBody(req) {
  const raw = await readRawBody(req);
  const params = new URLSearchParams(raw);
  const obj = {};
  for (const [k, v] of params.entries()) {
    obj[k] = v;
  }
  return obj;
}

function serveStatic(res, reqPath) {
  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${normalized}`);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(resolved).pipe(res);
}

function buildAlertMessage(session, reason, safeWord) {
  const tacticText =
    session.detectedTactics.length > 0
      ? session.detectedTactics.slice(0, 3).join(', ')
      : 'Manual SOS';
  return `ScamShield ALERT (${reason}): Risk ${session.riskScore}/100 on call ${session.fromMasked}. Tactics: ${tacticText}. Please call your family member back directly and confirm safe word "${safeWord}".`;
}

export function createScamShieldServer(overrideConfig = null) {
  const config = overrideConfig || loadConfig();
  const store = new SessionStore(config.scam.defaultSafeWord);
  const activeWsConnections = new Set();

  async function processCallTurn({ session, utterance, role = 'caller', abortSignal }) {
    const safeWord = store.getSafeWord();
    const rawUtterance = String(utterance || '').trim();
    if (!rawUtterance) return null;

    if (session.mode === 'rehearsal') {
      const cleaned = redactSensitive(rawUtterance);
      const scenario = getScenarioById(session.rehearsal.scenarioId || 'bank-otp');
      const evaluation = evaluateDefenseResponse(cleaned, safeWord);
      session.rehearsal.score = Math.max(0, Math.min(100, session.rehearsal.score + evaluation.delta));
      session.rehearsal.notes.push(...evaluation.feedback);
      store.addTranscript(session, {
        role: 'caller',
        text: cleaned,
        riskScore: session.riskScore,
        tactics: [],
      });

      const nextIndex = session.rehearsal.stepIndex;
      if (nextIndex < scenario.turns.length) {
        const scamLine = scenario.turns[nextIndex];
        session.rehearsal.stepIndex += 1;
        const scamAnalysis = analyzeUtterance(scamLine, session, {
          alertThreshold: config.scam.alertThreshold,
          safeWord,
        });
        store.recordRiskPoint(session, scamAnalysis.riskScore);
        const coachReply =
          evaluation.feedback[0] +
          ` Next line in practice: "${scamLine}" What do you say back?`;
        store.addTranscript(session, {
          role: 'assistant',
          text: coachReply,
          riskScore: scamAnalysis.riskScore,
          tactics: scamAnalysis.matchedTactics.map((t) => t.id),
          provider: 'rehearsal-coach',
        });
        return {
          reply: coachReply,
          analysis: scamAnalysis,
          provider: 'rehearsal-coach',
          rehearsal: { ...session.rehearsal },
        };
      }

      const finalScore = session.rehearsal.score;
      const summary = `Rehearsal complete. Your defense score is ${finalScore} out of 100. Remember: never share codes, hang up calmly, and call the official number or your family using safe word ${safeWord}.`;
      session.mode = 'guard';
      store.addTranscript(session, {
        role: 'assistant',
        text: summary,
        riskScore: session.riskScore,
        provider: 'rehearsal-coach',
      });
      return {
        reply: summary,
        analysis: {
          riskScore: session.riskScore,
          riskLevel: session.riskLevel,
          matchedTactics: [],
          allTactics: [...session.detectedTactics],
          shouldAlertGuardian: false,
        },
        provider: 'rehearsal-coach',
        rehearsal: { ...session.rehearsal, finished: true },
      };
    }

    // Standard live Guard mode
    const analysis = analyzeUtterance(rawUtterance, session, {
      alertThreshold: config.scam.alertThreshold,
      safeWord,
    });
    if (analysis.safeWordMentioned) {
      session.safeWordVerified = true;
    }

    const callerHighlights = findScamHighlights(analysis.sanitizedText).highlights;
    store.addTranscript(session, {
      role,
      text: analysis.sanitizedText,
      riskScore: analysis.riskScore,
      tactics: analysis.matchedTactics.map((t) => t.id),
      highlights: callerHighlights,
    });

    let alertItem = null;
    if (analysis.shouldAlertGuardian) {
      const reason = analysis.sosRequested
        ? 'Caller requested SOS help'
        : `Risk crossed ${config.scam.alertThreshold}/100`;
      const receipt = await sendGuardianSms(config, {
        body: buildAlertMessage(session, reason, safeWord),
      });
      alertItem = store.recordAlert(session, receipt, reason);
    }

    const llmResult = await generateGuardianReply({
      config,
      mode: session.mode,
      utterance: analysis.sanitizedText,
      analysis,
      history: session.transcript.slice(0, -1).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        text: m.text,
      })),
      safeWord,
      abortSignal,
    });

    if (llmResult.aborted) {
      store.recordRiskPoint(session, session.riskScore);
      return { aborted: true, analysis, alert: alertItem };
    }

    if (llmResult.extraRiskDelta > 0) {
      const boost = applyAiRiskBoost(
        session,
        llmResult.extraRiskDelta,
        llmResult.subtleTacticLabel,
        llmResult.reason,
        config.scam.alertThreshold
      );
      if (boost.shouldAlertGuardian) {
        const reason = `AI detected nuanced tactic: ${llmResult.subtleTacticLabel || 'Social engineering'}`;
        const receipt = await sendGuardianSms(config, {
          body: buildAlertMessage(session, reason, safeWord),
        });
        alertItem = store.recordAlert(session, receipt, reason);
      }
    }

    store.recordRiskPoint(session, session.riskScore);
    session.provider = llmResult.provider;
    store.addTranscript(session, {
      role: 'assistant',
      text: llmResult.text,
      riskScore: session.riskScore,
      provider: llmResult.provider,
    });

    return {
      reply: llmResult.text,
      analysis: {
        ...analysis,
        riskScore: session.riskScore,
        riskLevel: session.riskLevel,
      },
      alert: alertItem,
      provider: llmResult.provider,
    };
  }

  async function triggerManualSos(session, reason = 'Manual Guardian SOS') {
    const safeWord = store.getSafeWord();
    const receipt = await sendGuardianSms(config, {
      body: buildAlertMessage(session, reason, safeWord),
    });
    return store.recordAlert(session, receipt, reason);
  }

  function handleConversationRelayConnection(ws) {
    let session = null;
    let activeAbort = null;

    const sendStreamedReply = (text) => {
      const chunks = chunkForStreaming(text, 5);
      if (chunks.length === 0) return;
      for (let i = 0; i < chunks.length; i += 1) {
        if (ws.closed) return;
        ws.sendJson({
          type: 'text',
          token: chunks[i],
          last: i === chunks.length - 1,
        });
      }
    };

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }

      if (msg.type === 'setup') {
        const modeParam = msg.customParameters?.mode === 'rehearsal' ? 'rehearsal' : 'guard';
        session = store.createSession({
          id: msg.sessionId || msg.callSid,
          callSid: msg.callSid || msg.sessionId,
          source: 'twilio',
          mode: modeParam,
          from: msg.from || '',
          to: msg.to || '',
          title: 'Live Twilio Phone Call',
        });
        if (modeParam === 'rehearsal') {
          session.rehearsal.scenarioId = msg.customParameters?.scenarioId || 'bank-otp';
        }
        return;
      }

      if (!session) {
        session = store.createSession({
          source: 'twilio',
          mode: 'guard',
          title: 'Live Twilio Phone Call',
        });
      }

      if (msg.type === 'interrupt') {
        if (activeAbort) {
          activeAbort.abort();
          activeAbort = null;
        }
        store.markLastAssistantInterrupted(session, msg.utteranceUntilInterrupt || '');
        return;
      }

      if (msg.type === 'dtmf') {
        const digit = String(msg.digit || '');
        if (digit === '1') {
          session.mode = 'guard';
          store.broadcast('session', store.serializeSession(session));
          sendStreamedReply('Live Guard mode is active. Put me on speaker or speak normally and I will monitor for scam tactics.');
        } else if (digit === '2') {
          const scenario = getScenarioById('digital-arrest');
          session.mode = 'rehearsal';
          session.rehearsal = { scenarioId: scenario.id, stepIndex: 1, score: 50, notes: [] };
          const firstLine = scenario.turns[0];
          const analysis = analyzeUtterance(firstLine, session, {
            alertThreshold: config.scam.alertThreshold,
            safeWord: store.getSafeWord(),
          });
          store.broadcast('session', store.serializeSession(session));
          sendStreamedReply(
            `Starting scam rehearsal: ${scenario.title}. Listen and practice your response. Caller says: ${firstLine}`
          );
          store.addTranscript(session, {
            role: 'assistant',
            text: `Practice line: ${firstLine}`,
            riskScore: analysis.riskScore,
            provider: 'rehearsal-coach',
          });
        } else if (digit === '9') {
          await triggerManualSos(session, 'Caller pressed DTMF 9 (SOS)');
          sendStreamedReply(
            `I have alerted your family guardian right now. Please hang up safely and wait for your family to call back using the safe word ${store.getSafeWord()}.`
          );
          ws.sendJson({
            type: 'end',
            handoffData: JSON.stringify({
              reason: 'guardian_sos',
              riskScore: session.riskScore,
              tactics: session.detectedTactics,
            }),
          });
        }
        return;
      }

      if (msg.type === 'prompt') {
        const voicePrompt = String(msg.voicePrompt || '').trim();
        if (!voicePrompt) return;

        if (activeAbort) activeAbort.abort();
        activeAbort = new AbortController();
        const myAbort = activeAbort;

        // Voice shortcut to enter rehearsal mode cleanly during solo judge demos.
        if (
          session.mode === 'guard' &&
          session.transcript.length === 0 &&
          /\b(practice|rehearsal|simulate|test\s*scam|roleplay)\b/i.test(voicePrompt)
        ) {
          const scenario = getScenarioById('bank-otp');
          session.mode = 'rehearsal';
          session.rehearsal = { scenarioId: scenario.id, stepIndex: 1, score: 50, notes: [] };
          const opening = `Starting scam rehearsal for ${scenario.title}. First line: ${scenario.turns[0]} How would you respond?`;
          store.addTranscript(session, { role: 'caller', text: voicePrompt, riskScore: session.riskScore });
          store.addTranscript(session, { role: 'assistant', text: opening, riskScore: session.riskScore, provider: 'rehearsal-coach' });
          sendStreamedReply(opening);
          return;
        }

        const result = await processCallTurn({
          session,
          utterance: voicePrompt,
          role: 'caller',
          abortSignal: myAbort.signal,
        });

        if (activeAbort === myAbort) activeAbort = null;
        if (result && !result.aborted && result.reply) {
          sendStreamedReply(result.reply);
        }
        return;
      }

      if (msg.type === 'error') {
        store.addTranscript(session, {
          role: 'system',
          text: `ConversationRelay notice: ${msg.description || 'stream error'}`,
          riskScore: session.riskScore,
        });
      }
    });

    ws.on('close', () => {
      if (activeAbort) activeAbort.abort();
      if (session && session.status === 'active') {
        store.endSession(session, 'ended');
      }
    });
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    try {
      // Health & live runtime info
      if (req.method === 'GET' && pathname === '/health') {
        return sendJson(res, 200, {
          status: 'ok',
          service: 'scamshield-relay',
          uptimeSeconds: Math.round(process.uptime()),
          llmProvider: resolveActiveProvider(config.llm),
          twilioConfigured: Boolean(
            config.twilio.accountSid && config.twilio.authToken && config.twilio.phoneNumber
          ),
          activeSessions: store.listSessions().filter((s) => s.status === 'active').length,
        });
      }

      // Runtime status for dashboard strip
      if (req.method === 'GET' && pathname === '/api/status') {
        return sendJson(res, 200, {
          llmProvider: resolveActiveProvider(config.llm),
          llmNotice: getLastLlmNotice(),
          twilioSmsLive: Boolean(
            config.twilio.accountSid &&
              config.twilio.authToken &&
              config.twilio.phoneNumber &&
              config.twilio.guardianPhoneNumber
          ),
          twilioVoiceLive: Boolean(config.twilio.accountSid && config.twilio.phoneNumber),
          twilioPhoneMasked: config.twilio.phoneNumber
            ? config.twilio.phoneNumber
            : null,
          twilioValidateSignature: config.twilio.validateSignature,
          alertThreshold: config.scam.alertThreshold,
          safeWord: store.getSafeWord(),
          scenarios: SCENARIOS,
          categories: findScamHighlights('').categorySummary,
        });
      }

      // SSE live dashboard feed
      if (req.method === 'GET' && pathname === '/api/events') {
        const detach = store.attachSse(res);
        req.on('close', detach);
        return undefined;
      }

      // List all sessions & alerts
      if (req.method === 'GET' && pathname === '/api/sessions') {
        return sendJson(res, 200, store.getSnapshot());
      }

      // Twilio incoming voice webhook -> returns <ConversationRelay> TwiML
      if ((req.method === 'POST' || req.method === 'GET') && pathname === '/twiml') {
        const params = req.method === 'POST' ? await readFormBody(req) : Object.fromEntries(reqUrl.searchParams);
        const baseUrl = resolveBaseUrl(req, config);
        const fullUrl = `${baseUrl}${reqUrl.pathname}${reqUrl.search}`;

        if (config.twilio.validateSignature) {
          const signature = req.headers['x-twilio-signature'];
          if (!validateTwilioSignature(config.twilio.authToken, signature, fullUrl, params)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Invalid Twilio signature');
            return undefined;
          }
        }

        const wsUrl = httpToWsUrl(baseUrl, '/ws');
        const twiml = buildConversationRelayTwiml(config, {
          wsUrl,
          actionUrl: `${baseUrl}/twiml/status`,
          customParameters: {
            mode: reqUrl.searchParams.get('mode') || 'guard',
            scenarioId: reqUrl.searchParams.get('scenarioId') || '',
          },
        });

        res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
        res.end(twiml);
        return undefined;
      }

      // Twilio <Connect action=...> callback when ConversationRelay exits
      if (req.method === 'POST' && pathname === '/twiml/status') {
        const params = await readFormBody(req);
        const callSid = params.CallSid || params.SessionId || '';
        const session = store.getSession(callSid);
        if (session) {
          store.endSession(session, 'ended');
        }
        res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
        res.end(
          '<?xml version="1.0" encoding="UTF-8"?><Response><Say>Thank you for using ScamShield Relay. Stay safe, and always call back on an official number.</Say><Hangup/></Response>'
        );
        return undefined;
      }

      // Update family safe word
      if (req.method === 'POST' && pathname === '/api/config/safeword') {
        const body = await readJsonBody(req);
        const updated = store.setSafeWord(body.safeWord);
        if (!updated) {
          return sendJson(res, 400, { error: 'Safe word must be 3 to 32 characters.' });
        }
        return sendJson(res, 200, { safeWord: updated });
      }

      // Standalone text / script scanner (Mailmeteor Spam Checker style)
      if (req.method === 'POST' && pathname === '/api/analyze-text') {
        const body = await readJsonBody(req);
        const text = String(body.text || '').trim();
        if (!text) {
          return sendJson(res, 200, {
            sanitizedText: '',
            highlights: [],
            categorySummary: findScamHighlights('').categorySummary,
            riskScore: 0,
            riskLevel: 'low',
            redactedCount: 0,
            aiReply: 'Paste or type any suspicious phone script above to inspect trigger tactics.',
            provider: 'offline-guardian',
          });
        }

        const scan = findScamHighlights(text, {
          alertThreshold: config.scam.alertThreshold,
          safeWord: store.getSafeWord(),
        });

        let aiReply =
          scan.primaryGuidance ||
          (scan.riskScore < 25
            ? 'No high-pressure scam tactics detected. Still verify caller identity independently when in doubt.'
            : 'Hang up safely and dial the official number on your card or bank statement.');
        let provider = 'offline-guardian';

        if (body.withAi) {
          const llmResult = await generateGuardianReply({
            config,
            mode: 'guard',
            utterance: scan.sanitizedText,
            analysis: {
              riskScore: scan.riskScore,
              riskLevel: scan.riskLevel,
              matchedTactics: scan.matchedTactics,
              allTactics: scan.allTactics,
              shouldAlertGuardian: scan.riskScore >= config.scam.alertThreshold,
              sosRequested: false,
              safeWordMentioned: false,
              benignSignal: scan.benignSignal,
              primaryGuidance: scan.primaryGuidance,
            },
            history: [],
            safeWord: store.getSafeWord(),
          });
          aiReply = llmResult.text || aiReply;
          provider = llmResult.provider;
        }

        return sendJson(res, 200, {
          ...scan,
          aiReply,
          provider,
        });
      }

      // Simulated / live browser call endpoints
      if (req.method === 'POST' && pathname === '/api/simulate/start') {
        const body = await readJsonBody(req);
        const scenario = body.scenarioId ? getScenarioById(body.scenarioId) : null;
        const mode = body.mode === 'rehearsal' ? 'rehearsal' : 'guard';
        const session = store.createSession({
          source: 'simulator',
          mode,
          from: body.from || (scenario ? '+15550194821' : '+15550199'),
          to: config.twilio.phoneNumber || '+15550100',
          title: body.title || (scenario ? scenario.title : 'Live Browser Voice Check'),
        });
        if (mode === 'rehearsal') {
          session.rehearsal.scenarioId = scenario?.id || 'bank-otp';
          session.rehearsal.score = 50;
          const opening = (scenario || getScenarioById('bank-otp')).turns[0];
          session.rehearsal.stepIndex = 1;
          store.addTranscript(session, {
            role: 'assistant',
            text: `Practice started: "${opening}" Respond as if you answered this call.`,
            riskScore: 0,
            provider: 'rehearsal-coach',
          });
        } else {
          store.addTranscript(session, {
            role: 'assistant',
            text: 'ScamShield Relay is listening. Speak or play a call line to monitor scam risk in real time.',
            riskScore: 0,
            provider: resolveActiveProvider(config.llm),
          });
        }
        return sendJson(res, 201, { session: store.serializeSession(session) });
      }

      // Submit a spoken/simulated utterance
      if (req.method === 'POST' && pathname === '/api/simulate/turn') {
        const body = await readJsonBody(req);
        const session = store.getSession(body.sessionId);
        if (!session) return sendJson(res, 404, { error: 'Session not found' });
        const result = await processCallTurn({
          session,
          utterance: body.text || '',
          role: 'caller',
        });
        return sendJson(res, 200, {
          ...result,
          session: store.serializeSession(session),
        });
      }

      // Session actions: SOS, resolve, safe-word confirm, or JSON incident export
      const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/(sos|resolve|verify-safeword|report)$/);
      if (sessionMatch) {
        const sessionId = decodeURIComponent(sessionMatch[1]);
        const action = sessionMatch[2];
        const session = store.getSession(sessionId);
        if (!session) return sendJson(res, 404, { error: 'Session not found' });

        if (req.method === 'POST' && action === 'sos') {
          const body = await readJsonBody(req).catch(() => ({}));
          const alert = await triggerManualSos(
            session,
            body.reason || 'Guardian dashboard SOS triggered'
          );
          return sendJson(res, 200, { alert, session: store.serializeSession(session) });
        }

        if (req.method === 'POST' && action === 'verify-safeword') {
          session.safeWordVerified = true;
          store.broadcast('session', store.serializeSession(session));
          return sendJson(res, 200, { session: store.serializeSession(session) });
        }

        if (req.method === 'POST' && action === 'resolve') {
          store.endSession(session, 'resolved');
          return sendJson(res, 200, { session: store.serializeSession(session) });
        }

        if (req.method === 'GET' && action === 'report') {
          return sendJson(res, 200, {
            reportGeneratedAt: new Date().toISOString(),
            disclaimer: 'Redacted summary safe to share with your bank or cybercrime helpline (India: 1930 / cybercrime.gov.in; US: ReportFraud.ftc.gov).',
            session: store.serializeSession(session),
            alerts: store.alerts.filter((a) => a.sessionId === session.id),
          });
        }
      }

      // Static dashboard assets
      if (req.method === 'GET') {
        return serveStatic(res, pathname);
      }

      return sendJson(res, 404, { error: 'Route not found' });
    } catch (err) {
      if (err instanceof SyntaxError) {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      return sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const ws = acceptWebSocketUpgrade(req, socket, head);
    if (ws) {
      activeWsConnections.add(ws);
      ws.on('close', () => activeWsConnections.delete(ws));
      handleConversationRelayConnection(ws);
    }
  });

  function shutdown() {
    for (const ws of activeWsConnections) {
      ws.socket.destroy();
    }
    activeWsConnections.clear();
    server.closeAllConnections?.();
    return new Promise((resolve) => server.close(resolve));
  }

  return { server, store, config, shutdown };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { server, config } = createScamShieldServer();
  server.listen(config.port, config.host, () => {
    console.log(`ScamShield Relay listening at http://${config.host}:${config.port}`);
    console.log(`  TwiML webhook:     POST /twiml`);
    console.log(`  ConversationRelay: WS   /ws`);
    console.log(`  LLM provider:      ${resolveActiveProvider(config.llm)}`);
  });
}
