import crypto from 'node:crypto';
import { maskPhone } from './scamEngine.js';

const MAX_SESSIONS = 40;

export class SessionStore {
  constructor(defaultSafeWord = 'bluebird') {
    this.sessions = new Map();
    this.sseClients = new Set();
    this.alerts = [];
    this.safeWord = defaultSafeWord;
  }

  getSafeWord() {
    return this.safeWord;
  }

  setSafeWord(word) {
    const cleaned = String(word || '').trim().toLowerCase();
    if (cleaned.length >= 3 && cleaned.length <= 32) {
      this.safeWord = cleaned;
      this.broadcast('config', { safeWord: this.safeWord });
      return this.safeWord;
    }
    return null;
  }

  createSession({ id, callSid, source = 'twilio', mode = 'guard', from = '', to = '', title = '' } = {}) {
    const sessionId = id || `call_${crypto.randomBytes(5).toString('hex')}`;
    const startedAt = new Date().toISOString();
    const session = {
      id: sessionId,
      callSid: callSid || sessionId,
      source,
      mode,
      title: title || (source === 'twilio' ? 'Live Twilio Phone Call' : 'Interactive Studio Session'),
      fromMasked: maskPhone(from || (source === 'simulator' ? '+15550199' : '')),
      toMasked: maskPhone(to || (source === 'simulator' ? '+15550100' : '')),
      status: 'active',
      startedAt,
      endedAt: null,
      riskScore: 0,
      peakRiskScore: 0,
      riskLevel: 'low',
      riskHistory: [{ t: startedAt, score: 0, turn: 0 }],
      redactedCount: 0,
      interruptCount: 0,
      timeToAlertMs: null,
      detectedTactics: [],
      redFlags: [],
      transcript: [],
      guardianAlerted: false,
      safeWordVerified: false,
      rehearsal: {
        scenarioId: null,
        stepIndex: 0,
        score: 0,
        notes: [],
      },
      provider: 'offline-guardian',
    };

    this.sessions.set(sessionId, session);
    if (this.sessions.size > MAX_SESSIONS) {
      const oldestKey = this.sessions.keys().next().value;
      this.sessions.delete(oldestKey);
    }

    this.broadcast('session', this.serializeSession(session));
    return session;
  }

  getSession(id) {
    return this.sessions.get(id) || null;
  }

  listSessions() {
    return Array.from(this.sessions.values())
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .map((s) => this.serializeSession(s));
  }

  recordRiskPoint(session, score) {
    const turn = session.riskHistory.length;
    session.riskHistory.push({
      t: new Date().toISOString(),
      score,
      turn,
    });
    if (session.riskHistory.length > 40) {
      session.riskHistory = session.riskHistory.slice(-40);
    }
    session.peakRiskScore = Math.max(session.peakRiskScore, score);
  }

  addTranscript(session, entry) {
    const record = {
      id: `msg_${crypto.randomBytes(4).toString('hex')}`,
      role: entry.role,
      text: entry.text,
      riskScore: entry.riskScore ?? session.riskScore,
      tactics: entry.tactics || [],
      highlights: entry.highlights || [],
      provider: entry.provider || null,
      interrupted: Boolean(entry.interrupted),
      at: new Date().toISOString(),
    };
    session.transcript.push(record);
    if (session.transcript.length > 100) {
      session.transcript = session.transcript.slice(-100);
    }
    this.broadcast('transcript', {
      sessionId: session.id,
      entry: record,
      session: this.serializeSession(session),
    });
    return record;
  }

  markLastAssistantInterrupted(session, utteranceUntilInterrupt) {
    session.interruptCount = (session.interruptCount || 0) + 1;
    for (let i = session.transcript.length - 1; i >= 0; i -= 1) {
      if (session.transcript[i].role === 'assistant') {
        session.transcript[i].interrupted = true;
        if (utteranceUntilInterrupt) {
          session.transcript[i].text = `${utteranceUntilInterrupt} [interrupted]`;
        }
        break;
      }
    }
    this.broadcast('session', this.serializeSession(session));
  }

  recordAlert(session, alertReceipt, reason = 'Scam risk crossed threshold') {
    if (!session.guardianAlerted && session.timeToAlertMs === null) {
      session.timeToAlertMs = Math.max(
        0,
        Date.now() - new Date(session.startedAt).getTime()
      );
    }
    session.guardianAlerted = true;
    const item = {
      id: alertReceipt.sid || `alt_${crypto.randomBytes(4).toString('hex')}`,
      sessionId: session.id,
      reason,
      riskScore: session.riskScore,
      tactics: [...session.detectedTactics],
      simulated: Boolean(alertReceipt.simulated),
      ok: Boolean(alertReceipt.ok),
      toMasked: maskPhone(alertReceipt.to || ''),
      body: alertReceipt.body,
      error: alertReceipt.error || null,
      sentAt: alertReceipt.sentAt || new Date().toISOString(),
    };
    this.alerts.unshift(item);
    if (this.alerts.length > 40) this.alerts = this.alerts.slice(0, 40);
    this.broadcast('alert', { alert: item, session: this.serializeSession(session) });
    return item;
  }

  endSession(session, status = 'ended') {
    if (!session) return;
    session.status = status;
    session.endedAt = new Date().toISOString();
    this.broadcast('session', this.serializeSession(session));
  }

  serializeSession(session) {
    return {
      ...session,
      riskHistory: [...session.riskHistory],
      detectedTactics: [...session.detectedTactics],
      redFlags: [...session.redFlags],
      transcript: [...session.transcript],
      rehearsal: {
        ...session.rehearsal,
        notes: [...session.rehearsal.notes],
      },
    };
  }

  getSnapshot() {
    return {
      safeWord: this.safeWord,
      sessions: this.listSessions(),
      alerts: [...this.alerts],
    };
  }

  attachSse(res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: snapshot\ndata: ${JSON.stringify(this.getSnapshot())}\n\n`);
    this.sseClients.add(res);
    return () => {
      this.sseClients.delete(res);
    };
  }

  broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.sseClients) {
      try {
        client.write(payload);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }
}
