/**
 * Hybrid low-latency voice AI engine (Gemini / OpenAI / Anthropic) with
 * structured JSON risk-fusion output and instant offline fallback.
 */

const SYSTEM_PROMPT = `You are ScamShield Relay, a calm, reassuring, protective voice AI sitting beside an older adult or vulnerable caller during a live phone call.
Return ONLY a compact JSON object with these exact keys (no markdown fences):
{
  "spokenReply": "1 to 2 short, calm spoken sentences (max 36 words, no markdown/emojis/bullets). Never instruct sharing OTP/PIN/CVV/password or installing apps.",
  "extraRiskDelta": 0,
  "subtleTacticLabel": "",
  "reason": ""
}
Rules for extraRiskDelta (0 to 25):
- Leave 0 if the deterministic detector already caught the tactic or the call sounds benign.
- Increase (10 to 25) ONLY if you spot subtle/paraphrased social engineering, polite manipulation, or non-English scam intent not yet flagged.
- Always calm the caller when risk is elevated/critical and advise hanging up to dial the official number or confirming with their family safe word.`;

function sanitizeForSpeech(text) {
  return String(text || '')
    .replace(/[*_`#>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function parseHybridResponse(rawText) {
  const trimmed = String(rawText || '').trim();
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (stripped.startsWith('{') && stripped.endsWith('}')) {
    try {
      const parsed = JSON.parse(stripped);
      return {
        spokenReply: sanitizeForSpeech(parsed.spokenReply || ''),
        extraRiskDelta: Math.max(0, Math.min(25, Number(parsed.extraRiskDelta) || 0)),
        subtleTacticLabel: String(parsed.subtleTacticLabel || '').slice(0, 60),
        reason: String(parsed.reason || '').slice(0, 140),
      };
    } catch {
      // fall through to raw text
    }
  }
  return {
    spokenReply: sanitizeForSpeech(trimmed),
    extraRiskDelta: 0,
    subtleTacticLabel: '',
    reason: '',
  };
}

export function resolveActiveProvider(llmConfig) {
  const requested = (llmConfig.provider || 'auto').toLowerCase();
  if (requested === 'gemini' && llmConfig.geminiApiKey) return 'gemini';
  if (requested === 'openai' && llmConfig.openaiApiKey) return 'openai';
  if (requested === 'anthropic' && llmConfig.anthropicApiKey) return 'anthropic';
  if (requested === 'auto') {
    if (llmConfig.geminiApiKey) return 'gemini';
    if (llmConfig.openaiApiKey) return 'openai';
    if (llmConfig.anthropicApiKey) return 'anthropic';
  }
  return 'offline';
}

function buildOfflineReply(analysis, mode, safeWord) {
  if (analysis.sosRequested) {
    return `I have alerted your trusted family guardian right now. Please hang up safely, do not share any codes, and wait for your family to call you back using the safe word ${safeWord}.`;
  }

  if (analysis.safeWordMentioned) {
    return `Good catch checking your family safe word ${safeWord}. If the caller cannot answer naturally, hang up and dial your family member directly.`;
  }

  if (mode === 'guard') {
    if (analysis.riskScore >= 65) {
      const tactic = analysis.matchedTactics[0]?.label || 'multiple scam tactics';
      return `Warning: I just detected ${tactic}, and risk is now ${analysis.riskScore} out of 100. I have notified your family guardian — do not share any code or money, and hang up to call the official number yourself.`;
    }
    if (analysis.riskScore >= 45) {
      const guidance = analysis.primaryGuidance || 'Do not share codes or send money.';
      return `Be careful — risk is elevated at ${analysis.riskScore} out of 100. ${guidance} Press 9 anytime if you want me to alert your family.`;
    }
    if (analysis.riskScore >= 25) {
      return `I noticed a possible warning sign and raised risk to ${analysis.riskScore} out of 100. Stay calm, keep private numbers to yourself, and keep me listening.`;
    }
    if (analysis.benignSignal) {
      return 'This sounds routine and low risk so far. It is still smart to hang up and dial the saved official number if you ever want to double-check.';
    }
    return 'I am listening quietly and risk is still low. Keep going, and I will step in right away if I hear any pressure, secrecy, or code requests.';
  }

  return 'I am listening. Say what the caller just asked you, or press 9 anytime to alert your trusted family member.';
}

let lastLlmNotice = 'ready';

export function getLastLlmNotice() {
  return lastLlmNotice;
}

async function callGemini(llmConfig, contextPrompt, history, signal) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    llmConfig.geminiModel
  )}:generateContent`;

  const contents = [
    ...history.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    })),
    { role: 'user', parts: [{ text: contextPrompt }] },
  ];

  const generationConfig = {
    temperature: 0.25,
    maxOutputTokens: 280,
    responseMimeType: 'application/json',
  };
  if (/2\.5/.test(llmConfig.geminiModel)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': llmConfig.geminiApiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig,
    }),
    signal,
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const msg = errBody?.error?.status || errBody?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Gemini ${response.status}: ${String(msg).slice(0, 80)}`);
  }
  const data = await response.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function callOpenAI(llmConfig, contextPrompt, history, signal) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.text,
    })),
    { role: 'user', content: contextPrompt },
  ];

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${llmConfig.openaiApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: llmConfig.openaiModel,
      messages,
      temperature: 0.25,
      max_tokens: 160,
      response_format: { type: 'json_object' },
    }),
    signal,
  });

  if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}`);
  const data = await response.json();
  return data.choices?.[0]?.message?.content || '';
}

async function callAnthropic(llmConfig, contextPrompt, history, signal) {
  const messages = [
    ...history.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.text,
    })),
    { role: 'user', content: contextPrompt },
  ];

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': llmConfig.anthropicApiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: llmConfig.anthropicModel,
      system: SYSTEM_PROMPT,
      messages,
      max_tokens: 160,
    }),
    signal,
  });

  if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}`);
  const data = await response.json();
  const block = data.content?.find((b) => b.type === 'text');
  return block?.text || '';
}

export async function generateGuardianReply({
  config,
  mode,
  utterance,
  analysis,
  history = [],
  safeWord,
  abortSignal,
}) {
  const provider = resolveActiveProvider(config.llm);
  const offlineFallback = buildOfflineReply(analysis, mode, safeWord);

  if (provider === 'offline') {
    return {
      text: offlineFallback,
      provider: 'offline-guardian',
      extraRiskDelta: 0,
      subtleTacticLabel: '',
      reason: '',
    };
  }

  const tacticSummary =
    analysis.matchedTactics.length > 0
      ? analysis.matchedTactics.map((t) => `${t.label} ("${t.quote}")`).join(', ')
      : 'None on this turn';

  const contextPrompt = [
    `Mode: ${mode}`,
    `Caller utterance (already PII-redacted): "${utterance}"`,
    `Deterministic risk score: ${analysis.riskScore}/100 (${analysis.riskLevel})`,
    `Deterministic tactics this turn: ${tacticSummary}`,
    `All tactics so far: ${analysis.allTactics.join(', ') || 'None'}`,
    `Guardian SMS already triggered: ${analysis.shouldAlertGuardian ? 'YES' : 'NO'}`,
    `Family safe word: ${safeWord}`,
  ].join('\n');

  const timeoutSignal = AbortSignal.timeout(7500);
  const combinedSignal = abortSignal
    ? AbortSignal.any([abortSignal, timeoutSignal])
    : timeoutSignal;

  try {
    let raw = '';
    if (provider === 'gemini') {
      raw = await callGemini(config.llm, contextPrompt, history, combinedSignal);
    } else if (provider === 'openai') {
      raw = await callOpenAI(config.llm, contextPrompt, history, combinedSignal);
    } else if (provider === 'anthropic') {
      raw = await callAnthropic(config.llm, contextPrompt, history, combinedSignal);
    }
    const parsed = parseHybridResponse(raw);
    lastLlmNotice = parsed.spokenReply ? 'ok' : `${provider} empty reply`;
    return {
      text: parsed.spokenReply || offlineFallback,
      provider: parsed.spokenReply ? `${provider}-hybrid` : `${provider}-fallback`,
      extraRiskDelta: parsed.extraRiskDelta,
      subtleTacticLabel: parsed.subtleTacticLabel,
      reason: parsed.reason,
    };
  } catch (err) {
    if (abortSignal?.aborted) {
      return { text: '', provider, aborted: true, extraRiskDelta: 0 };
    }
    lastLlmNotice = String(err?.message || 'error').slice(0, 100);
    return {
      text: offlineFallback,
      provider: `${provider}-fallback`,
      extraRiskDelta: 0,
      subtleTacticLabel: '',
      reason: '',
    };
  }
}

export function chunkForStreaming(text, wordsPerChunk = 5) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const chunks = [];
  for (let i = 0; i < words.length; i += wordsPerChunk) {
    const slice = words.slice(i, i + wordsPerChunk).join(' ');
    chunks.push(i + wordsPerChunk < words.length ? `${slice} ` : slice);
  }
  return chunks;
}
