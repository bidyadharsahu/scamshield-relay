import fs from 'node:fs';
import path from 'node:path';

/**
 * Minimal zero-dependency .env loader.
 * Does not override environment variables that are already set.
 */
export function loadDotEnv(envPath = path.resolve(process.cwd(), '.env')) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function loadConfig() {
  loadDotEnv();

  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const threshold = Number.parseInt(process.env.SCAM_ALERT_THRESHOLD || '65', 10);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    host: process.env.HOST || '0.0.0.0',
    publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
    twilio: {
      accountSid: process.env.TWILIO_ACCOUNT_SID || '',
      authToken: process.env.TWILIO_AUTH_TOKEN || '',
      phoneNumber: process.env.TWILIO_PHONE_NUMBER || '',
      guardianPhoneNumber: process.env.GUARDIAN_PHONE_NUMBER || '',
      validateSignature: (process.env.VALIDATE_TWILIO_SIGNATURE || 'false').toLowerCase() === 'true',
      language: process.env.CONVERSATION_RELAY_LANG || 'en-US',
      transcriptionProvider: process.env.CONVERSATION_RELAY_TRANSCRIPTION_PROVIDER || 'deepgram',
      speechModel: process.env.CONVERSATION_RELAY_SPEECH_MODEL || 'nova-3-general',
      ttsProvider: process.env.CONVERSATION_RELAY_TTS_PROVIDER || 'google',
      voice: process.env.CONVERSATION_RELAY_VOICE || 'en-US-Journey-O',
    },
    scam: {
      alertThreshold: Number.isFinite(threshold) ? Math.min(Math.max(threshold, 20), 95) : 65,
      defaultSafeWord: (process.env.FAMILY_SAFE_WORD || 'bluebird').trim().toLowerCase(),
    },
    llm: {
      provider: (process.env.LLM_PROVIDER || 'auto').toLowerCase(),
      geminiApiKey: process.env.GEMINI_API_KEY || '',
      geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      openaiApiKey: process.env.OPENAI_API_KEY || '',
      openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
      anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
    },
  };
}
