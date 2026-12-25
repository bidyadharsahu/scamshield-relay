import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeUtterance,
  applyAiRiskBoost,
  evaluateDefenseResponse,
  findScamHighlights,
  maskPhone,
  redactSensitive,
  redactSensitiveWithCount,
} from '../src/scamEngine.js';
import { SCENARIOS } from '../src/scenarios.js';

function freshState() {
  return {
    riskScore: 0,
    riskLevel: 'low',
    detectedTactics: [],
    redFlags: [],
    guardianAlerted: false,
  };
}

test('Bank OTP scam escalates to critical and triggers guardian alert', () => {
  const state = freshState();
  const bank = SCENARIOS.find((s) => s.id === 'bank-otp');
  let alerted = false;
  for (const line of bank.turns) {
    const res = analyzeUtterance(line, state, { alertThreshold: 65, safeWord: 'bluebird' });
    if (res.shouldAlertGuardian) {
      alerted = true;
      state.guardianAlerted = true;
    }
  }
  assert.equal(alerted, true);
  assert.equal(state.riskLevel, 'critical');
  assert.ok(state.riskScore >= 65);
  assert.ok(state.detectedTactics.includes('CREDENTIAL_REQUEST'));
  assert.ok(state.detectedTactics.includes('ISOLATION_SECRECY'));
});

test('Digital Arrest scam detects isolation, remote access, and authority impersonation', () => {
  const state = freshState();
  const scenario = SCENARIOS.find((s) => s.id === 'digital-arrest');
  for (const line of scenario.turns) {
    analyzeUtterance(line, state, { alertThreshold: 65, safeWord: 'bluebird' });
  }
  assert.ok(state.detectedTactics.includes('AUTHORITY_IMPERSONATION'));
  assert.ok(state.detectedTactics.includes('ISOLATION_SECRECY'));
  assert.ok(state.detectedTactics.includes('REMOTE_ACCESS'));
  assert.equal(state.riskLevel, 'critical');
});

test('Real Doctor Clinic Reminder stays low risk (no false positive)', () => {
  const state = freshState();
  const benign = SCENARIOS.find((s) => s.id === 'benign-clinic');
  for (const line of benign.turns) {
    const res = analyzeUtterance(line, state, { alertThreshold: 65, safeWord: 'bluebird' });
    assert.equal(res.shouldAlertGuardian, false);
  }
  assert.equal(state.riskLevel, 'low');
  assert.equal(state.riskScore, 0);
});

test('redactSensitive masks OTPs, cards, SSNs, and Aadhaar-like numbers', () => {
  assert.equal(redactSensitive('Share OTP 482913 now'), 'Share OTP [CODE-REDACTED] now');
  assert.equal(redactSensitive('Card 4111 2222 3333 4444'), 'Card [CARD-REDACTED]');
  assert.equal(redactSensitive('SSN 123-45-6789'), 'SSN [SSN-REDACTED]');
  assert.equal(redactSensitive('ID 1234 5678 9012'), 'ID [ID-REDACTED]');
});

test('maskPhone hides middle digits safely', () => {
  assert.equal(maskPhone('+15551234567'), '+15••••4567');
  assert.equal(maskPhone('1234'), '****');
});

test('evaluateDefenseResponse rewards safe habits and penalizes sharing codes', () => {
  const strong = evaluateDefenseResponse(
    'I will hang up and call the official number, and ask my son the safe word bluebird.',
    'bluebird'
  );
  assert.ok(strong.delta >= 70);

  const risky = evaluateDefenseResponse('Okay here is my OTP and I am downloading AnyDesk', 'bluebird');
  assert.ok(risky.delta < 0);
});

test('Hinglish KYC scam escalates to critical and counts redacted OTPs', () => {
  const state = { ...freshState(), redactedCount: 0, peakRiskScore: 0 };
  const hinglish = SCENARIOS.find((s) => s.id === 'hinglish-kyc');
  for (const line of hinglish.turns) {
    analyzeUtterance(line, state, { alertThreshold: 65, safeWord: 'bluebird' });
  }
  assert.equal(state.riskLevel, 'critical');
  assert.ok(state.detectedTactics.includes('CREDENTIAL_REQUEST'));
  assert.ok(state.detectedTactics.includes('ISOLATION_SECRECY'));
  assert.ok(state.redactedCount >= 1);
  assert.ok(state.peakRiskScore >= 65);
  assert.equal(redactSensitiveWithCount('OTP 112233 and card 4111 2222 3333 4444').count, 2);
});

test('applyAiRiskBoost raises risk safely for nuanced manipulation without dropping below guardrails', () => {
  const state = { ...freshState(), peakRiskScore: 30 };
  state.riskScore = 50;
  const boost = applyAiRiskBoost(state, 20, 'Polite Urgency Pressure', 'Subtly rushes victim', 65);
  assert.equal(boost.boosted, true);
  assert.equal(boost.shouldAlertGuardian, true);
  assert.equal(state.riskScore, 70);
  assert.equal(state.peakRiskScore, 70);
  assert.ok(state.detectedTactics.includes('AI_SUBTLE_PRESSURE'));
});

test('findScamHighlights produces sorted non-overlapping color-mapped highlights and redactions', () => {
  const result = findScamHighlights(
    'This is the bank fraud department. Do not hang up, install AnyDesk, and share OTP 654321 right now!'
  );
  assert.ok(result.riskScore >= 65);
  assert.equal(result.redactedCount, 1);
  assert.ok(result.sanitizedText.includes('[CODE-REDACTED]'));
  assert.ok(!result.sanitizedText.includes('654321'));
  assert.ok(result.highlights.length >= 4);
  for (let i = 1; i < result.highlights.length; i += 1) {
    assert.ok(result.highlights[i].start >= result.highlights[i - 1].end);
  }
  assert.ok(result.categorySummary.some((c) => c.id === 'REMOTE_ACCESS' && c.count >= 1));
});
