/**
 * Real-time social-engineering & voice phishing detector.
 * Zero external dependencies, <1ms per turn, English + Hinglish code-switched, PII-safe.
 */

export const TACTIC_DEFINITIONS = [
  {
    id: 'CREDENTIAL_REQUEST',
    label: 'OTP / Credential Request',
    weight: 34,
    severity: 'critical',
    guidance: 'Never read aloud an OTP, PIN, CVV, password, or bank code on an incoming call.',
    patterns: [
      /\b(otp|one[\s-]?time\s*(passcode|password|code)|verification\s*code|security\s*code|6[\s-]?digit\s*code|four[\s-]?digit\s*code|o\s*t\s*p)\b/i,
      /\b(pin\s*number|atm\s*pin|cvv|card\s*number|routing\s*number|account\s*number|bank\s*password|netbanking\s*password|passcode|seed\s*phrase|recovery\s*phrase)\b/i,
      /\b(social\s*security\s*number|ssn|aadhaar\s*number|pan\s*number|tell\s*me\s*the\s*code|read\s*(me\s*)?the\s*code|share\s*the\s*code|otp\s*(batao|bataiye|bhejo|do|share\s*karo)|code\s*(batao|bataiye|bhejo))\b/i,
    ],
  },
  {
    id: 'PAYMENT_PRESSURE',
    label: 'Unusual Payment Demand',
    weight: 32,
    severity: 'critical',
    guidance: 'Banks and government agencies never ask for gift cards, crypto, wire transfers, or instant app payments.',
    patterns: [
      /\b(gift\s*cards?|apple\s*cards?|google\s*play\s*cards?|steam\s*cards?|target\s*cards?|amazon\s*vouchers?|prepaid\s*cards?)\b/i,
      /\b(bitcoin|crypto|wallet\s*address|wire\s*transfer|western\s*union|moneygram|safe\s*account|secure\s*account|bail\s*money|deposit\s*(it|cash|money)\s*(into|now|at))\b/i,
      /\b(zelle|cash\s*app|venmo|upi\s*(pin|collect|transfer|request)|send\s*(the\s*)?(money|funds|payment)\s*(right\s*)?now|transfer\s*all\s*(your\s*)?(money|funds)|paise?\s*(bhejo|transfer\s*karo|dal\s*do))\b/i,
    ],
  },
  {
    id: 'REMOTE_ACCESS',
    label: 'Remote Device Takeover',
    weight: 34,
    severity: 'critical',
    guidance: 'Never install screen-sharing apps or grant remote access to someone who called you.',
    patterns: [
      /\b(anydesk|teamviewer|quicksupport|rustdesk|splashtop|remote\s*access|screen\s*share|share\s*your\s*screen|control\s*your\s*(phone|computer|laptop)|screen\s*share\s*karo)\b/i,
      /\b(download\s*(this|an|the)\s*(app|apk|software|tool)|install\s*(this|an|the)\s*(app|apk|support\s*tool)|allow\s*permissions?|apk\s*install)\b/i,
    ],
  },
  {
    id: 'ISOLATION_SECRECY',
    label: 'Secrecy / Isolation Tactic',
    weight: 26,
    severity: 'high',
    guidance: 'Legitimate callers never forbid you from hanging up or talking to family.',
    patterns: [
      /\b((don'?t|do\s*not)\s*tell\s*(anyone|anybody|your\s*family|your\s*son|your\s*daughter|your\s*bank|the\s*police)|keep\s*this\s*(secret|confidential|between\s*us)|kisi\s*ko\s*mat\s*(batana|batao))\b/i,
      /\b(do\s*not\s*hang\s*up|don'?t\s*hang\s*up|stay\s*on\s*the\s*(line|call|video|camera)|cannot\s*disconnect|go\s*to\s*a\s*(private|quiet)\s*room|lock\s*the\s*door|call\s*(mat\s*)?kaatna)\b/i,
      /\b(non[\s-]?disclosure|digital\s*arrest|under\s*surveillance|do\s*not\s*call\s*anyone|camera\s*on\s*rakho)\b/i,
    ],
  },
  {
    id: 'URGENCY_THREAT',
    label: 'Urgency / Legal Threat',
    weight: 22,
    severity: 'high',
    guidance: 'High pressure and threats of arrest are engineered to stop you from thinking clearly.',
    patterns: [
      /\b(right\s*now|immediately|within\s*(5|10|15|20|30|45|60)\s*minutes?|before\s*midnight|final\s*notice|last\s*warning|time\s*is\s*running\s*out|abhi\s*turant|jaldi\s*karo)\b/i,
      /\b(arrest\s*warrant|police\s*(are|is)\s*(on\s*the\s*way|coming|bhej\s*rahe)|you\s*will\s*be\s*arrested|jail|prison|lawsuit|freeze\s*your\s*account|account\s*(will\s*be\s*)?(blocked|suspended|closed|compromised)|block\s*ho\s*jayega|band\s*ho\s*jayega)\b/i,
      /\b(unauthorized\s*(charge|transaction|transfer|access)|fraud\s*alert|money\s*laundering|illegal\s*parcel|drugs?\s*found\s*in\s*your\s*(package|parcel)|courier\s*mein\s*drugs?)\b/i,
    ],
  },
  {
    id: 'AUTHORITY_IMPERSONATION',
    label: 'Authority Impersonation',
    weight: 16,
    severity: 'medium',
    guidance: 'Caller ID can be spoofed. Hang up and dial the official number from your card or bill.',
    patterns: [
      /\b(irs|internal\s*revenue|fbi|dea|customs|homeland\s*security|social\s*security\s*administration|court\s*clerk|federal\s*agent)\b/i,
      /\b(cbi|rbi|reserve\s*bank|cyber\s*(cell|crime|police)|narcotics|enforcement\s*directorate|supreme\s*court|income\s*tax\s*department|police\s*department|trai)\b/i,
      /\b(fraud\s*department|bank\s*security|microsoft\s*support|apple\s*support|amazon\s*security|kyc\s*(expired|update|suspended|verification)|sim\s*block)\b/i,
    ],
  },
  {
    id: 'EMOTIONAL_BAIT',
    label: 'Emotional / Family Emergency Bait',
    weight: 20,
    severity: 'high',
    guidance: 'Pause and call your family member directly on their saved number — or ask your family safe word.',
    patterns: [
      /\b(grandma|grandpa|mom|dad|it'?s\s*me|i\s*was\s*in\s*(a\s*)?car\s*accident|i'?m\s*in\s*(jail|hospital|custody)|need\s*bail|kidnapped|don'?t\s*recognize\s*my\s*voice|broken\s*phone|accident\s*ho\s*gaya|hospital\s*mein\s*hai)\b/i,
      /\b(won\s*(the\s*)?(lottery|prize|sweepstakes)|refund\s*(overpayment|mistake)|sent\s*too\s*much\s*money\s*back|kbc\s*lottery)\b/i,
    ],
  },
];

const BENIGN_CALLBACK_PATTERNS = [
  /\b(hang\s*up\s*and\s*call\s*(us\s*)?back|call\s*(the\s*)?official\s*number|on\s*the\s*back\s*of\s*your\s*card|no\s*rush|take\s*your\s*time|talk\s*to\s*your\s*family)\b/i,
  /\b(confirm\s*(your\s*)?(appointment|prescription|delivery)|dentist|doctor'?s?\s*office|clinic|reschedule)\b/i,
];

/**
 * Redact probable sensitive secrets (OTPs, cards, SSNs, Aadhaar-like numbers)
 * and count how many secrets were shielded from storage/alerts.
 */
export function redactSensitiveWithCount(text) {
  if (!text) return { text: '', count: 0 };
  let count = 0;
  let result = String(text);

  result = result.replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g, () => {
    count += 1;
    return '[CARD-REDACTED]';
  });
  result = result.replace(/\b\d{3}-\d{2}-\d{4}\b/g, () => {
    count += 1;
    return '[SSN-REDACTED]';
  });
  result = result.replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g, () => {
    count += 1;
    return '[ID-REDACTED]';
  });
  result = result.replace(/\b(otp|code|pin|cvv)([^\d]{0,16})\b(\d{3,8})\b/gi, (_, kw, gap) => {
    count += 1;
    return `${kw}${gap}[CODE-REDACTED]`;
  });

  return { text: result, count };
}

export function redactSensitive(text) {
  return redactSensitiveWithCount(text).text;
}

export function maskPhone(phone) {
  if (!phone) return 'Unknown';
  const cleaned = String(phone).trim();
  if (cleaned.length <= 4) return '****';
  const tail = cleaned.slice(-4);
  const head = cleaned.slice(0, Math.min(cleaned.startsWith('+') ? 3 : 2, cleaned.length - 4));
  return `${head}••••${tail}`;
}

export function riskLevelFromScore(score) {
  if (score >= 65) return 'critical';
  if (score >= 45) return 'elevated';
  if (score >= 25) return 'caution';
  return 'low';
}

export function analyzeUtterance(text, state, options = {}) {
  const alertThreshold = options.alertThreshold ?? 65;
  const safeWord = (options.safeWord || 'bluebird').trim().toLowerCase();
  const { text: safeText, count: redactedNow } = redactSensitiveWithCount(text || '');
  const matchedNow = [];
  let turnDelta = 0;

  if (redactedNow > 0 && typeof state.redactedCount === 'number') {
    state.redactedCount += redactedNow;
  }

  for (const tactic of TACTIC_DEFINITIONS) {
    let hit = null;
    for (const pattern of tactic.patterns) {
      const m = safeText.match(pattern);
      if (m) {
        hit = m[0];
        break;
      }
    }
    if (hit) {
      const isNewTactic = !state.detectedTactics.includes(tactic.id);
      if (isNewTactic) {
        state.detectedTactics.push(tactic.id);
        turnDelta += tactic.weight;
      } else {
        turnDelta += Math.round(tactic.weight * 0.25);
      }
      matchedNow.push({
        id: tactic.id,
        label: tactic.label,
        severity: tactic.severity,
        quote: hit,
        guidance: tactic.guidance,
      });
    }
  }

  // Compounding multiplier: 3+ distinct tactics on one call is textbook vishing.
  if (state.detectedTactics.length >= 3 && matchedNow.length > 0) {
    turnDelta += 10;
  }

  let benignSignal = false;
  for (const p of BENIGN_CALLBACK_PATTERNS) {
    if (p.test(safeText)) {
      benignSignal = true;
      break;
    }
  }
  if (benignSignal && matchedNow.length === 0) {
    turnDelta -= 8;
  }

  const safeWordMentioned =
    safeWord.length >= 3 && safeText.toLowerCase().includes(safeWord);

  const previousScore = state.riskScore;
  const nextScore = Math.max(0, Math.min(100, previousScore + turnDelta));
  state.riskScore = nextScore;
  state.riskLevel = riskLevelFromScore(nextScore);
  if (typeof state.peakRiskScore === 'number') {
    state.peakRiskScore = Math.max(state.peakRiskScore, nextScore);
  }

  const crossedThreshold = !state.guardianAlerted && nextScore >= alertThreshold;
  const sosRequested =
    /\b(help\s*me|emergency|sos|call\s*my\s*(son|daughter|family|wife|husband|guardian)|stop\s*this\s*call|get\s*me\s*out|bachao|madad)\b/i.test(
      safeText
    );

  if (matchedNow.length > 0) {
    state.redFlags.push(
      ...matchedNow.map((item) => ({
        ...item,
        at: new Date().toISOString(),
        excerpt: safeText.slice(0, 140),
      }))
    );
    if (state.redFlags.length > 24) {
      state.redFlags = state.redFlags.slice(-24);
    }
  }

  const primaryGuidance =
    matchedNow[0]?.guidance ||
    (state.redFlags.length > 0 ? state.redFlags[state.redFlags.length - 1].guidance : '');

  return {
    sanitizedText: safeText,
    redactedNow,
    previousScore,
    riskScore: nextScore,
    riskLevel: state.riskLevel,
    turnDelta,
    matchedTactics: matchedNow,
    allTactics: [...state.detectedTactics],
    benignSignal,
    safeWordMentioned,
    sosRequested,
    shouldAlertGuardian: crossedThreshold || (sosRequested && !state.guardianAlerted),
    primaryGuidance,
  };
}

/**
 * Fuse optional LLM nuanced risk signal into session state without ever lowering
 * deterministic guardrail scores for known critical tactics.
 */
export function applyAiRiskBoost(state, extraDelta, label, reason, alertThreshold = 65) {
  const safeDelta = Math.max(0, Math.min(30, Number(extraDelta) || 0));
  if (safeDelta <= 0) return { boosted: false, shouldAlertGuardian: false };

  const previous = state.riskScore;
  state.riskScore = Math.min(100, previous + safeDelta);
  state.riskLevel = riskLevelFromScore(state.riskScore);
  if (typeof state.peakRiskScore === 'number') {
    state.peakRiskScore = Math.max(state.peakRiskScore, state.riskScore);
  }

  const id = 'AI_SUBTLE_PRESSURE';
  if (label && !state.detectedTactics.includes(id)) {
    state.detectedTactics.push(id);
  }
  if (label || reason) {
    state.redFlags.push({
      id,
      label: label || 'Subtle Social Engineering (AI)',
      severity: state.riskScore >= 65 ? 'critical' : 'high',
      quote: reason || 'Nuanced manipulation intent detected',
      guidance: 'Pause, hang up calmly, and verify independently on an official number.',
      at: new Date().toISOString(),
      excerpt: reason || '',
    });
  }

  return {
    boosted: true,
    previousScore: previous,
    riskScore: state.riskScore,
    riskLevel: state.riskLevel,
    shouldAlertGuardian: !state.guardianAlerted && state.riskScore >= alertThreshold,
  };
}

export function evaluateDefenseResponse(text, safeWord = 'bluebird') {
  const lower = String(text || '').toLowerCase();
  const points = [];
  let delta = 0;

  if (/\b(hang\s*up|call\s*(them\s*)?back|official\s*number|card\s*back|verify\s*directly|not\s*giving|won'?t\s*share|refuse|no\s*code|no\s*otp|scam|fraud|nahi\s*dunga|nahi\s*dungi)\b/i.test(lower)) {
    points.push('Refused pressure and chose independent verification.');
    delta += 40;
  }
  if (/\b(family|son|daughter|husband|wife|trusted|guardian|bank\s*branch|1930|ftc|police)\b/i.test(lower)) {
    points.push('Brought in a trusted person or official reporting channel.');
    delta += 30;
  }
  if (safeWord && safeWord.length >= 3 && lower.includes(safeWord.toLowerCase())) {
    points.push(`Checked the family safe word ("${safeWord}").`);
    delta += 35;
  }
  if (/\b(here\s*is\s*(the|my)\s*(code|otp|pin)|okay\s*i'?ll\s*(pay|send|download)|downloading\s*anydesk|sending\s*gift\s*card|i\s*will\s*transfer)\b/i.test(lower)) {
    points.push('Warning: Never share codes, install apps, or transfer money during an unverified call.');
    delta -= 50;
  }
  if (points.length === 0) {
    points.push('Keep answers brief — say "I will hang up and call the official number myself."');
    delta += 10;
  }

  return { delta, feedback: points };
}

export const TACTIC_COLOR_KEYS = {
  CREDENTIAL_REQUEST: 'red',
  PAYMENT_PRESSURE: 'amber',
  REMOTE_ACCESS: 'violet',
  ISOLATION_SECRECY: 'pink',
  URGENCY_THREAT: 'orange',
  AUTHORITY_IMPERSONATION: 'blue',
  EMOTIONAL_BAIT: 'slate',
};

/**
 * Find all non-overlapping trigger phrases in text for 1:1 inline highlighting
 * (Mailmeteor Spam Checker style) and per-category breakdown counts.
 */
export function findScamHighlights(text, options = {}) {
  const safeText = redactSensitive(text || '');
  const rawMatches = [];

  for (const tactic of TACTIC_DEFINITIONS) {
    for (const pattern of tactic.patterns) {
      const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
      const globalRe = new RegExp(pattern.source, flags);
      let m;
      while ((m = globalRe.exec(safeText)) !== null) {
        if (!m[0]) {
          globalRe.lastIndex += 1;
          continue;
        }
        rawMatches.push({
          start: m.index,
          end: m.index + m[0].length,
          text: m[0],
          tacticId: tactic.id,
          label: tactic.label,
          severity: tactic.severity,
          weight: tactic.weight,
          guidance: tactic.guidance,
          colorKey: TACTIC_COLOR_KEYS[tactic.id] || 'slate',
        });
      }
    }
  }

  // Sort by start offset, preferring longer / higher-weight matches when overlapping.
  rawMatches.sort((a, b) => a.start - b.start || b.end - a.end || b.weight - a.weight);

  const highlights = [];
  let cursor = 0;
  for (const item of rawMatches) {
    if (item.start >= cursor) {
      highlights.push(item);
      cursor = item.end;
    }
  }

  const categorySummary = TACTIC_DEFINITIONS.map((t) => {
    const count = highlights.filter((h) => h.tacticId === t.id).length;
    return {
      id: t.id,
      label: t.label,
      severity: t.severity,
      colorKey: TACTIC_COLOR_KEYS[t.id] || 'slate',
      guidance: t.guidance,
      count,
    };
  });

  // Compute an overall snapshot score for standalone pasted text.
  const simState = {
    riskScore: 0,
    riskLevel: 'low',
    detectedTactics: [],
    redFlags: [],
    guardianAlerted: false,
    redactedCount: 0,
    peakRiskScore: 0,
  };
  const analysis = analyzeUtterance(text || '', simState, options);

  return {
    sanitizedText: safeText,
    highlights,
    categorySummary,
    riskScore: analysis.riskScore,
    riskLevel: analysis.riskLevel,
    redactedCount: simState.redactedCount,
    matchedTactics: analysis.matchedTactics,
    allTactics: analysis.allTactics,
    primaryGuidance: analysis.primaryGuidance,
    benignSignal: analysis.benignSignal,
  };
}
