import crypto from 'node:crypto';

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Derive the public HTTP/HTTPS base URL for webhook callbacks and wss:// WS links.
 */
export function resolveBaseUrl(req, config) {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  const protoHeader = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = protoHeader || 'https';
  const host = (req.headers['x-forwarded-host'] || req.headers.host || `localhost:${config.port}`)
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

export function httpToWsUrl(baseUrl, wsPath = '/ws') {
  const wsBase = baseUrl.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
  return `${wsBase}${wsPath}`;
}

/**
 * Build spec-exact Twilio <ConversationRelay> TwiML response.
 */
export function buildConversationRelayTwiml(config, options = {}) {
  const wsUrl = options.wsUrl;
  const actionUrl = options.actionUrl;
  const welcomeGreeting =
    options.welcomeGreeting ||
    'Hi, this is ScamShield Relay, your live call guardian. Press 1 or simply start speaking to monitor a suspicious call. Press 2 to try an interactive scam rehearsal. Press 9 anytime to alert your trusted family member.';

  const attrs = [
    `url="${escapeXml(wsUrl)}"`,
    `welcomeGreeting="${escapeXml(welcomeGreeting)}"`,
    `language="${escapeXml(config.twilio.language)}"`,
    `transcriptionProvider="${escapeXml(config.twilio.transcriptionProvider)}"`,
    `speechModel="${escapeXml(config.twilio.speechModel)}"`,
    `ttsProvider="${escapeXml(config.twilio.ttsProvider)}"`,
    `voice="${escapeXml(config.twilio.voice)}"`,
    'interruptible="true"',
    'interruptSensitivity="medium"',
    'dtmfDetection="true"',
    'profanityFilter="false"',
  ];

  const paramTags = Object.entries(options.customParameters || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(
      ([k, v]) =>
        `      <Parameter name="${escapeXml(k)}" value="${escapeXml(v)}" />`
    )
    .join('\n');

  const connectAttr = actionUrl ? ` action="${escapeXml(actionUrl)}"` : '';

  if (paramTags) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect${connectAttr}>
    <ConversationRelay ${attrs.join(' ')}>
${paramTags}
    </ConversationRelay>
  </Connect>
</Response>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect${connectAttr}>
    <ConversationRelay ${attrs.join(' ')} />
  </Connect>
</Response>`;
}

/**
 * Verify X-Twilio-Signature using Twilio's HMAC-SHA1 algorithm.
 * https://www.twilio.com/docs/usage/security#validating-requests
 */
export function computeTwilioSignature(authToken, url, params = {}) {
  let payload = url;
  const keys = Object.keys(params).sort();
  for (const key of keys) {
    payload += key + String(params[key] ?? '');
  }
  return crypto.createHmac('sha1', authToken).update(payload, 'utf8').digest('base64');
}

export function validateTwilioSignature(authToken, signatureHeader, url, params = {}) {
  if (!authToken || !signatureHeader) return false;
  const expected = computeTwilioSignature(authToken, url, params);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signatureHeader), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Send a real SMS alert via Twilio REST API when credentials are configured.
 * Otherwise returns a clean simulated receipt so demos always succeed safely.
 */
export async function sendGuardianSms(config, { to, body }) {
  const { accountSid, authToken, phoneNumber, guardianPhoneNumber } = config.twilio;
  const recipient = to || guardianPhoneNumber;
  const timestamp = new Date().toISOString();

  if (!accountSid || !authToken || !phoneNumber || !recipient) {
    return {
      ok: true,
      simulated: true,
      sid: `SM_SIM_${crypto.randomBytes(6).toString('hex')}`,
      to: recipient || '(demo-guardian)',
      body,
      sentAt: timestamp,
      note: 'Twilio SMS credentials not configured — alert delivered to live Guardian Dashboard.',
    };
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const form = new URLSearchParams({
    From: phoneNumber,
    To: recipient,
    Body: body,
  });

  const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(7000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        simulated: false,
        error: data.message || `Twilio API returned HTTP ${response.status}`,
        to: recipient,
        body,
        sentAt: timestamp,
      };
    }
    return {
      ok: true,
      simulated: false,
      sid: data.sid,
      status: data.status,
      to: recipient,
      body,
      sentAt: timestamp,
    };
  } catch (err) {
    return {
      ok: false,
      simulated: false,
      error: err.message,
      to: recipient,
      body,
      sentAt: timestamp,
    };
  }
}
