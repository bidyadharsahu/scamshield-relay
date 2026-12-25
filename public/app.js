const RING_CIRCUMFERENCE = 251;

const state = {
  safeWord: 'marigold',
  scenarios: [],
  categories: [],
  sessions: [],
  alerts: [],
  selectedSessionId: null,
  playingTimer: null,
  aiSpeakingUntil: 0,
  isRecording: false,
  audioCtx: null,
  analyser: null,
  micStream: null,
  scriptScanTimer: null,
  lastScriptResult: null,
  activePane: 'live',
};

const els = {
  sseStatus: document.getElementById('sseStatus'),
  llmStatusChip: document.getElementById('llmStatusChip'),
  twilioPhoneLabel: document.getElementById('twilioPhoneLabel'),
  safeWordHero: document.getElementById('safeWordHero'),
  safeWordBadge: document.getElementById('safeWordBadge'),
  safeWordForm: document.getElementById('safeWordForm'),
  safeWordInput: document.getElementById('safeWordInput'),
  navScenarioCount: document.getElementById('navScenarioCount'),
  navAlertCount: document.getElementById('navAlertCount'),
  heroPlayBtn: document.getElementById('heroPlayBtn'),
  quickPracticeBtn: document.getElementById('quickPracticeBtn'),
  callerBanner: document.getElementById('callerBanner'),
  trustVerdictPill: document.getElementById('trustVerdictPill'),
  activeCallSource: document.getElementById('activeCallSource'),
  activeProvider: document.getElementById('activeProvider'),
  activeCallTitle: document.getElementById('activeCallTitle'),
  activeCallCaller: document.getElementById('activeCallCaller'),
  gaugeFill: document.getElementById('gaugeFill'),
  riskScore: document.getElementById('riskScore'),
  sosBtn: document.getElementById('sosBtn'),
  verifyBtn: document.getElementById('verifyBtn'),
  resolveBtn: document.getElementById('resolveBtn'),
  reportBtn: document.getElementById('reportBtn'),
  ttsToggle: document.getElementById('ttsToggle'),
  waveformCanvas: document.getElementById('waveformCanvas'),
  waveModeLabel: document.getElementById('waveModeLabel'),
  transcript: document.getElementById('transcript'),
  turnForm: document.getElementById('turnForm'),
  turnInput: document.getElementById('turnInput'),
  micBtn: document.getElementById('micBtn'),
  stopPlayBtn: document.getElementById('stopPlayBtn'),
  scriptInput: document.getElementById('scriptInput'),
  highlightedProse: document.getElementById('highlightedProse'),
  quickStrip: document.getElementById('quickStrip'),
  scenarioGrid: document.getElementById('scenarioGrid'),
  diagTrustText: document.getElementById('diagTrustText'),
  diagScoreText: document.getElementById('diagScoreText'),
  statRedacted: document.getElementById('statRedacted'),
  statAlertTime: document.getElementById('statAlertTime'),
  aiRiskPill: document.getElementById('aiRiskPill'),
  aiAdviceText: document.getElementById('aiAdviceText'),
  analyzeAiBtn: document.getElementById('analyzeAiBtn'),
  flagTotalLabel: document.getElementById('flagTotalLabel'),
  categoryStack: document.getElementById('categoryStack'),
  sparkLine: document.getElementById('sparkLine'),
  sessionCount: document.getElementById('sessionCount'),
  sessionList: document.getElementById('sessionList'),
  alertCount: document.getElementById('alertCount'),
  alertList: document.getElementById('alertList'),
  briefContainer: document.getElementById('briefContainer'),
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function styleRedactions(escapedHtml) {
  return escapedHtml.replace(
    /\[(CODE|CARD|SSN|ID)-REDACTED\]/g,
    '<span class="redacted-chip">🔒 [$1-REDACTED]</span>'
  );
}

/**
 * Safely render text with inline Mailmeteor-style pastel phrase highlights.
 */
function renderHighlightedText(text, highlights = []) {
  const source = String(text ?? '');
  if (!highlights || highlights.length === 0) {
    return styleRedactions(escapeHtml(source));
  }
  const sorted = [...highlights].sort((a, b) => a.start - b.start);
  let html = '';
  let cursor = 0;
  for (const h of sorted) {
    if (h.start < cursor || h.end > source.length) continue;
    if (h.start > cursor) {
      html += styleRedactions(escapeHtml(source.slice(cursor, h.start)));
    }
    const slice = source.slice(h.start, h.end);
    html += `<mark class="hl hl-${escapeHtml(h.colorKey || 'slate')}" title="${escapeHtml(h.label)}">${styleRedactions(escapeHtml(slice))}</mark>`;
    cursor = h.end;
  }
  if (cursor < source.length) {
    html += styleRedactions(escapeHtml(source.slice(cursor)));
  }
  return html;
}

function switchView(viewName) {
  document.querySelectorAll('.pill-link[data-view]').forEach((el) => {
    el.classList.toggle('active', el.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach((el) => {
    el.classList.toggle('active', el.id === `view-${viewName}`);
  });
  if (viewName === 'brief') renderBrief();
}

function switchPane(paneName) {
  state.activePane = paneName;
  document.querySelectorAll('.mode-tab[data-pane]').forEach((el) => {
    el.classList.toggle('active', el.dataset.pane === paneName);
  });
  document.querySelectorAll('.pane').forEach((el) => {
    el.classList.toggle('active', el.id === `pane-${paneName}`);
  });
  if (paneName === 'script') {
    runScriptScan(false);
  } else {
    renderDiagnostics();
  }
}

function speakText(text) {
  if (!els.ttsToggle.checked || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.03;
    utter.onend = () => { state.aiSpeakingUntil = 0; };
    window.speechSynthesis.speak(utter);
    state.aiSpeakingUntil = Date.now() + Math.min(8000, Math.max(2000, text.length * 55));
  } catch {
    // ignore speech errors
  }
}

function stopScenarioPlayback() {
  if (state.playingTimer) {
    clearTimeout(state.playingTimer);
    state.playingTimer = null;
  }
  els.stopPlayBtn.disabled = true;
}

function selectedSession() {
  return state.sessions.find((s) => s.id === state.selectedSessionId) || state.sessions[0] || null;
}

function upsertSession(session) {
  const idx = state.sessions.findIndex((s) => s.id === session.id);
  if (idx >= 0) state.sessions[idx] = session;
  else state.sessions.unshift(session);
  state.sessions.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  if (!state.selectedSessionId) state.selectedSessionId = session.id;
}

function verdictMeta(level) {
  if (level === 'critical') return { banner: 'LIKELY VOICE SCAM · FAMILY ALERTED', word: 'Poor (High Risk)', cls: 'poor', pill: 'High risk' };
  if (level === 'elevated' || level === 'caution') return { banner: 'SUSPICIOUS PRESSURE DETECTED', word: 'Okay (Caution)', cls: 'okay', pill: 'Medium risk' };
  return { banner: 'CALLER TRUST: SAFE', word: 'Great (Safe)', cls: 'great', pill: 'Low risk' };
}

function renderCallerBanner() {
  const s = selectedSession();
  const level = s?.riskLevel || 'low';
  const score = s?.riskScore ?? 0;
  const meta = verdictMeta(level);

  els.callerBanner.dataset.level = level;
  els.trustVerdictPill.textContent = meta.banner;
  els.gaugeFill.style.strokeDashoffset = String(RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * score) / 100);
  els.riskScore.textContent = String(score);

  els.sosBtn.disabled = !s;
  els.verifyBtn.disabled = !s;
  els.reportBtn.disabled = !s;
  els.resolveBtn.disabled = !s || s.status === 'resolved';

  if (!s) {
    els.activeCallSource.textContent = 'READY';
    els.activeProvider.textContent = 'standby';
    els.activeCallTitle.textContent = 'Pick a live scenario or paste a suspicious call script';
    return;
  }

  els.activeCallSource.textContent = `${s.source.toUpperCase()} · ${s.mode.toUpperCase()}`;
  els.activeProvider.textContent = s.provider || 'offline-guardian';
  els.activeCallTitle.textContent = s.title;
  els.activeCallCaller.innerHTML =
    s.mode === 'rehearsal'
      ? `Practice Defense Score: <strong>${s.rehearsal?.score ?? 50}/100</strong> · Caller ${escapeHtml(s.fromMasked)}`
      : `Caller ${escapeHtml(s.fromMasked)} → ${escapeHtml(s.toMasked)} · ${s.safeWordVerified ? 'Safe Word Verified ✓' : 'PII auto-redacted'}`;
}

function renderDiagnostics() {
  const scriptMode = state.activePane === 'script' && state.lastScriptResult;
  const s = selectedSession();

  const score = scriptMode ? state.lastScriptResult.riskScore : (s?.riskScore ?? 0);
  const level = scriptMode ? state.lastScriptResult.riskLevel : (s?.riskLevel || 'low');
  const redacted = scriptMode ? state.lastScriptResult.redactedCount : (s?.redactedCount ?? 0);
  const meta = verdictMeta(level);

  els.diagTrustText.textContent = meta.word;
  els.diagTrustText.className = `trust-word ${meta.cls}`;
  els.diagScoreText.textContent = `${score} / 100`;
  els.statRedacted.textContent = `${redacted} redacted`;
  els.statAlertTime.textContent =
    !scriptMode && s?.timeToAlertMs !== null && s?.timeToAlertMs !== undefined
      ? `${(s.timeToAlertMs / 1000).toFixed(1)}s`
      : '—';

  els.aiRiskPill.className = `risk-pill ${level}`;
  els.aiRiskPill.textContent = meta.pill;

  if (scriptMode) {
    els.aiAdviceText.textContent = state.lastScriptResult.aiReply || 'Click below to run Gemini AI analysis on this pasted script.';
  } else if (s) {
    const lastAssistant = [...s.transcript].reverse().find((m) => m.role === 'assistant');
    els.aiAdviceText.textContent =
      lastAssistant?.text || 'Monitoring live speech for pressure, secrecy, and credential requests.';
  }

  // Category Breakdown Cards (1:1 color stripe with inline highlights)
  let countsByCat = {};
  if (scriptMode && state.lastScriptResult.categorySummary) {
    for (const c of state.lastScriptResult.categorySummary) countsByCat[c.id] = c.count;
  } else if (s) {
    for (const flag of s.redFlags || []) {
      countsByCat[flag.id] = (countsByCat[flag.id] || 0) + 1;
    }
  }

  const totalFlags = Object.values(countsByCat).reduce((a, b) => a + b, 0);
  els.flagTotalLabel.textContent = `${totalFlags} flag${totalFlags === 1 ? '' : 's'}`;

  const sortedCats = [...state.categories].sort((a, b) => (countsByCat[b.id] || 0) - (countsByCat[a.id] || 0));
  els.categoryStack.innerHTML = sortedCats
    .map((cat) => {
      const count = countsByCat[cat.id] || 0;
      return `
        <div class="cat-card ${escapeHtml(cat.colorKey)} ${count > 0 ? 'active' : ''}" title="${escapeHtml(cat.guidance)}">
          <span>${escapeHtml(cat.label)}</span>
          <span class="cat-count">(${count})</span>
        </div>`;
    })
    .join('');
}

function renderTranscript() {
  const s = selectedSession();
  if (!s || s.transcript.length === 0) return;

  els.transcript.innerHTML = s.transcript
    .map((m) => {
      const roleLabel =
        m.role === 'assistant' ? 'ScamShield AI' : m.role === 'system' ? 'System' : 'Caller';
      const time = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const bodyHtml =
        m.role === 'caller'
          ? renderHighlightedText(m.text, m.highlights || [])
          : styleRedactions(escapeHtml(m.text));
      return `
        <div class="bubble ${escapeHtml(m.role)}">
          <div class="bubble-meta">
            <span>${roleLabel}${m.interrupted ? ' · interrupted' : ''}</span>
            <span>${escapeHtml(time)} · Risk ${m.riskScore}</span>
          </div>
          <div>${bodyHtml}</div>
        </div>`;
    })
    .join('');
  els.transcript.scrollTop = els.transcript.scrollHeight;
}

function renderHistoryAndAlerts() {
  const s = selectedSession();
  const pts = s?.riskHistory?.length ? s.riskHistory : [{ score: 0 }, { score: 0 }];
  const coords = pts.map((p, i) => {
    const x = pts.length === 1 ? 320 : (i / (pts.length - 1)) * 320;
    const y = 62 - ((Math.min(100, Math.max(0, p.score)) / 100) * 54);
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  });
  els.sparkLine.setAttribute('d', coords.join(' '));
  els.sparkLine.setAttribute('stroke', s?.riskLevel === 'critical' ? '#e11d48' : '#0087ff');

  els.sessionCount.textContent = String(state.sessions.length);
  els.sessionList.innerHTML =
    state.sessions.length === 0
      ? '<div class="empty-small">Calls you play or receive via Twilio appear here.</div>'
      : state.sessions
          .map(
            (item) => `
            <button type="button" class="session-item ${s && s.id === item.id ? 'active' : ''}" data-session="${escapeHtml(item.id)}">
              <div>
                <div class="session-title">${escapeHtml(item.title)}</div>
                <div class="session-sub">${escapeHtml(item.source.toUpperCase())} · ${escapeHtml(item.mode)}</div>
              </div>
              <span class="score-pill ${escapeHtml(item.riskLevel)}">${item.riskScore}</span>
            </button>`
          )
          .join('');

  els.sessionList.querySelectorAll('[data-session]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedSessionId = btn.dataset.session;
      switchPane('live');
      renderAll();
    });
  });

  els.alertCount.textContent = String(state.alerts.length);
  els.navAlertCount.textContent = String(state.alerts.length);
  els.alertList.innerHTML =
    state.alerts.length === 0
      ? '<div class="empty-call">No alerts triggered yet. Cross 65/100 risk or press SOS to dispatch a Guardian SMS.</div>'
      : state.alerts
          .map(
            (a) => `
            <div class="alert-item">
              <div class="alert-top">
                <span>${escapeHtml(a.reason)}</span>
                <span>${a.simulated ? 'DEMO SMS' : 'LIVE TWILIO SMS'}</span>
              </div>
              <div class="alert-body">${styleRedactions(escapeHtml(a.body))}</div>
              <div class="alert-meta">To: ${escapeHtml(a.toMasked)} · Risk ${a.riskScore}/100</div>
            </div>`
          )
          .join('');
}

function renderScenarios() {
  els.navScenarioCount.textContent = String(state.scenarios.length);
  els.quickStrip.innerHTML = state.scenarios
    .map(
      (s) => `
      <button type="button" class="scenario-pill-btn ${s.expectedRisk === 'low' ? 'safe' : ''}" data-play="${escapeHtml(s.id)}">
        ${escapeHtml(s.title)}
      </button>`
    )
    .join('');

  els.scenarioGrid.innerHTML = state.scenarios
    .map(
      (s) => `
      <div class="scenario-card">
        <span class="risk-pill ${s.expectedRisk === 'low' ? 'low' : 'critical'}">${escapeHtml(s.badge)}</span>
        <h3>${escapeHtml(s.title)}</h3>
        <p>${escapeHtml(s.description)}</p>
        <div class="scenario-actions">
          <button type="button" class="btn-blue" data-play="${escapeHtml(s.id)}">Play Call</button>
          ${s.expectedRisk === 'low' ? '' : `<button type="button" class="btn-subtle" data-practice="${escapeHtml(s.id)}">Practice</button>`}
        </div>
      </div>`
    )
    .join('');

  document.querySelectorAll('[data-play]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView('scanner');
      switchPane('live');
      playScenario(btn.dataset.play);
    });
  });
  document.querySelectorAll('[data-practice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView('scanner');
      switchPane('live');
      startRehearsal(btn.dataset.practice);
    });
  });
}

function renderBrief() {
  const s = selectedSession();
  if (!s) {
    els.briefContainer.innerHTML = '<div class="empty-call">Play or select a call to generate a redacted Post-Call Safety Brief.</div>';
    return;
  }
  els.briefContainer.innerHTML = `
    <div class="card-head-row">
      <h3>Safety Brief — ${escapeHtml(s.title)}</h3>
      <span class="score-pill ${escapeHtml(s.riskLevel)}">${s.riskScore}/100</span>
    </div>
    <p class="muted-note">Caller ${escapeHtml(s.fromMasked)} · Source: ${escapeHtml(s.source.toUpperCase())} · Status: ${escapeHtml(s.status)}</p>
    <div class="brief-grid">
      <div class="brief-stat"><div class="brief-label">Peak Risk</div><div class="brief-val">${s.peakRiskScore ?? s.riskScore}/100</div></div>
      <div class="brief-stat"><div class="brief-label">Tactics Flagged</div><div class="brief-val">${s.detectedTactics.length}</div></div>
      <div class="brief-stat"><div class="brief-label">Secrets Shielded</div><div class="brief-val">${s.redactedCount ?? 0}</div></div>
      <div class="brief-stat"><div class="brief-label">Safe Word Checked</div><div class="brief-val">${s.safeWordVerified ? 'YES' : 'NO'}</div></div>
    </div>
    <div class="scenario-actions">
      <button type="button" class="btn-blue" id="briefExportBtn">Download Redacted JSON</button>
      <button type="button" class="btn-subtle" id="briefPrintBtn">Print Summary</button>
    </div>`;
  document.getElementById('briefExportBtn')?.addEventListener('click', downloadReport);
  document.getElementById('briefPrintBtn')?.addEventListener('click', () => window.print());
}

function renderAll() {
  els.safeWordBadge.textContent = state.safeWord;
  els.safeWordHero.textContent = state.safeWord;
  renderCallerBanner();
  renderTranscript();
  renderDiagnostics();
  renderHistoryAndAlerts();
  renderBrief();
}

async function runScriptScan(withAi = false) {
  const text = els.scriptInput.value;
  if (withAi) {
    els.analyzeAiBtn.textContent = 'Analyzing…';
    els.analyzeAiBtn.disabled = true;
  }
  try {
    const res = await fetch('/api/analyze-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, withAi }),
    });
    const data = await res.json();
    state.lastScriptResult = data;
    els.highlightedProse.innerHTML = renderHighlightedText(data.sanitizedText, data.highlights);
    if (withAi && data.aiReply) {
      speakText(data.aiReply);
    }
    renderDiagnostics();
  } finally {
    if (withAi) {
      els.analyzeAiBtn.textContent = 'Analyze with AI';
      els.analyzeAiBtn.disabled = false;
    }
  }
}

async function createSimulatedSession({ scenarioId, mode = 'guard', title }) {
  const res = await fetch('/api/simulate/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenarioId, mode, title }),
  });
  const data = await res.json();
  if (data.session) {
    upsertSession(data.session);
    state.selectedSessionId = data.session.id;
    renderAll();
  }
  return data.session;
}

async function sendTurn(sessionId, text) {
  const res = await fetch('/api/simulate/turn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, text }),
  });
  const data = await res.json();
  if (data.session) {
    upsertSession(data.session);
    state.selectedSessionId = data.session.id;
    renderAll();
  }
  if (data.reply) speakText(data.reply);
  return data;
}

async function playScenario(scenarioId) {
  stopScenarioPlayback();
  const scenario = state.scenarios.find((s) => s.id === scenarioId);
  if (!scenario) return;
  const session = await createSimulatedSession({
    scenarioId,
    mode: 'guard',
    title: scenario.title,
  });
  if (!session) return;

  els.stopPlayBtn.disabled = false;
  let index = 0;
  const step = async () => {
    if (index >= scenario.turns.length) {
      state.playingTimer = null;
      els.stopPlayBtn.disabled = true;
      return;
    }
    const line = scenario.turns[index];
    index += 1;
    await sendTurn(session.id, line);
    state.playingTimer = setTimeout(step, 2500);
  };
  step();
}

async function startRehearsal(scenarioId) {
  stopScenarioPlayback();
  const scenario = state.scenarios.find((s) => s.id === scenarioId);
  if (!scenario) return;
  const session = await createSimulatedSession({
    scenarioId,
    mode: 'rehearsal',
    title: `Practice: ${scenario.title}`,
  });
  const last = session?.transcript?.[session.transcript.length - 1];
  if (last?.text) speakText(last.text);
  els.turnInput.focus();
}

async function downloadReport() {
  const s = selectedSession();
  if (!s) return;
  const res = await fetch(`/api/sessions/${encodeURIComponent(s.id)}/report`);
  const report = await res.json();
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `scamshield-report-${s.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function startWaveformLoop() {
  const canvas = els.waveformCanvas;
  const ctx = canvas.getContext('2d');
  const bars = 60;
  const freqData = new Uint8Array(128);
  let phase = 0;

  const draw = () => {
    phase += 0.08;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const level = selectedSession()?.riskLevel || 'low';
    ctx.fillStyle =
      level === 'critical' ? '#e11d48' : level === 'elevated' || level === 'caution' ? '#d97706' : '#0087ff';

    const speaking = Date.now() < state.aiSpeakingUntil || Boolean(state.playingTimer);
    let realMic = false;
    if (state.isRecording && state.analyser) {
      state.analyser.getByteFrequencyData(freqData);
      realMic = true;
      els.waveModeLabel.textContent = 'LIVE MIC';
    } else if (speaking) {
      els.waveModeLabel.textContent = 'ACTIVE VOICE';
    } else {
      els.waveModeLabel.textContent = 'AMBIENT';
    }

    const step = w / bars;
    const barW = Math.max(3, step * 0.52);
    for (let i = 0; i < bars; i += 1) {
      let amp = 0.14 + Math.abs(Math.sin(phase * 0.5 + i * 0.25)) * 0.1;
      if (realMic) amp = Math.max(0.1, freqData[i % freqData.length] / 255);
      else if (speaking) amp = 0.35 + Math.abs(Math.sin(phase * 1.5 + i * 0.42)) * 0.55;
      const barH = Math.max(4, Math.min(h - 4, amp * (h - 4)));
      const x = i * step + (step - barW) / 2;
      const y = (h - barH) / 2;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, barW / 2);
      ctx.fill();
    }
    requestAnimationFrame(draw);
  };
  draw();
}

function connectSse() {
  const es = new EventSource('/api/events');
  es.addEventListener('open', () => {
    els.sseStatus.className = 'sse-chip ok';
    els.sseStatus.innerHTML = '<span class="dot"></span>Live SSE';
  });
  es.addEventListener('error', () => {
    els.sseStatus.className = 'sse-chip err';
    els.sseStatus.innerHTML = '<span class="dot"></span>Reconnecting…';
  });
  es.addEventListener('snapshot', (e) => {
    const snap = JSON.parse(e.data);
    state.safeWord = snap.safeWord || state.safeWord;
    state.sessions = snap.sessions || [];
    state.alerts = snap.alerts || [];
    if (!state.selectedSessionId && state.sessions.length > 0) state.selectedSessionId = state.sessions[0].id;
    renderAll();
  });
  es.addEventListener('session', (e) => {
    upsertSession(JSON.parse(e.data));
    renderAll();
  });
  es.addEventListener('transcript', (e) => {
    const payload = JSON.parse(e.data);
    if (payload.session) {
      upsertSession(payload.session);
      renderAll();
    }
  });
  es.addEventListener('alert', (e) => {
    const payload = JSON.parse(e.data);
    if (payload.alert && !state.alerts.some((a) => a.id === payload.alert.id)) state.alerts.unshift(payload.alert);
    if (payload.session) upsertSession(payload.session);
    renderAll();
  });
  es.addEventListener('config', (e) => {
    const cfg = JSON.parse(e.data);
    if (cfg.safeWord) {
      state.safeWord = cfg.safeWord;
      renderAll();
    }
  });
}

function setupMic() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    els.micBtn.disabled = true;
    return;
  }
  const recognition = new SpeechRecognition();
  recognition.lang = 'en-US';
  recognition.onresult = async (event) => {
    const text = event.results?.[0]?.[0]?.transcript || '';
    if (!text) return;
    let active = selectedSession();
    if (!active || active.status !== 'active') {
      active = await createSimulatedSession({ mode: 'guard', title: 'Live Mic Voice Check' });
    }
    await sendTurn(active.id, text);
  };
  const stopMic = () => {
    state.isRecording = false;
    els.micBtn.classList.remove('recording');
    state.micStream?.getTracks().forEach((t) => t.stop());
    state.micStream = null;
    state.audioCtx?.close().catch(() => {});
    state.analyser = null;
  };
  recognition.onend = stopMic;
  recognition.onerror = stopMic;

  els.micBtn.addEventListener('click', async () => {
    if (state.isRecording) return recognition.stop();
    state.isRecording = true;
    els.micBtn.classList.add('recording');
    try {
      state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = state.audioCtx.createMediaStreamSource(state.micStream);
      state.analyser = state.audioCtx.createAnalyser();
      state.analyser.fftSize = 256;
      src.connect(state.analyser);
    } catch {
      // optional mic visualizer
    }
    recognition.start();
  });
}

function wireEvents() {
  document.querySelectorAll('[data-view]').forEach((el) => {
    el.addEventListener('click', () => switchView(el.dataset.view));
  });
  document.querySelectorAll('.mode-tab[data-pane]').forEach((el) => {
    el.addEventListener('click', () => switchPane(el.dataset.pane));
  });

  els.heroPlayBtn.addEventListener('click', () => {
    switchView('scanner');
    switchPane('live');
    playScenario('bank-otp');
  });
  els.quickPracticeBtn.addEventListener('click', () => {
    switchView('scanner');
    switchPane('live');
    startRehearsal('digital-arrest');
  });
  els.stopPlayBtn.addEventListener('click', stopScenarioPlayback);

  els.analyzeAiBtn.addEventListener('click', () => {
    switchPane('script');
    runScriptScan(true);
  });

  els.scriptInput.addEventListener('input', () => {
    clearTimeout(state.scriptScanTimer);
    state.scriptScanTimer = setTimeout(() => runScriptScan(false), 180);
  });

  els.turnForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = els.turnInput.value.trim();
    if (!text) return;
    els.turnInput.value = '';
    let active = selectedSession();
    if (!active || active.status !== 'active') {
      active = await createSimulatedSession({ mode: 'guard', title: 'Live Voice Check' });
    }
    await sendTurn(active.id, text);
  });

  els.safeWordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const word = els.safeWordInput.value.trim();
    if (word.length < 3) return;
    const res = await fetch('/api/config/safeword', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ safeWord: word }),
    });
    const data = await res.json();
    if (data.safeWord) {
      state.safeWord = data.safeWord;
      els.safeWordInput.value = '';
      renderAll();
    }
  });

  els.sosBtn.addEventListener('click', async () => {
    const s = selectedSession();
    if (!s) return;
    await fetch(`/api/sessions/${encodeURIComponent(s.id)}/sos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Guardian triggered manual SOS' }),
    });
  });

  els.verifyBtn.addEventListener('click', async () => {
    const s = selectedSession();
    if (!s) return;
    await fetch(`/api/sessions/${encodeURIComponent(s.id)}/verify-safeword`, { method: 'POST' });
  });

  els.resolveBtn.addEventListener('click', async () => {
    const s = selectedSession();
    if (!s) return;
    stopScenarioPlayback();
    await fetch(`/api/sessions/${encodeURIComponent(s.id)}/resolve`, { method: 'POST' });
  });

  els.reportBtn.addEventListener('click', downloadReport);
}

async function init() {
  const status = await fetch('/api/status').then((r) => r.json());
  state.safeWord = status.safeWord || 'marigold';
  state.scenarios = status.scenarios || [];
  state.categories = status.categories || [];
  els.llmStatusChip.textContent = `Engine: ${status.llmProvider}`;
  if (status.twilioPhoneMasked) els.twilioPhoneLabel.textContent = status.twilioPhoneMasked;

  renderScenarios();
  setupMic();
  wireEvents();
  connectSse();
  startWaveformLoop();
  // Pre-populate inline highlighter preview immediately
  runScriptScan(false);
}

init();
