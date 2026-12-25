const RING_CIRCUMFERENCE = 465;

const ICONS = {
  rose: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  violet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4M12 16h.01"/></svg>',
  amber: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20"/></svg>',
  coral: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>',
  indigo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.8 19.8 0 0 1 3.1 5.18 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.72l.4 2.81"/></svg>',
  emerald: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>',
};

const state = {
  safeWord: 'bluebird',
  scenarios: [],
  sessions: [],
  alerts: [],
  selectedSessionId: null,
  playingTimer: null,
  timerInterval: null,
  aiSpeakingUntil: 0,
  isRecording: false,
  audioCtx: null,
  analyser: null,
  micStream: null,
  waveFrame: null,
  waveEnergy: 0.14,
};

const els = {
  sseStatus: document.getElementById('sseStatus'),
  llmStatus: document.getElementById('llmStatus'),
  smsStatus: document.getElementById('smsStatus'),
  twilioPhoneLabel: document.getElementById('twilioPhoneLabel'),
  safeWordBadge: document.getElementById('safeWordBadge'),
  safeWordForm: document.getElementById('safeWordForm'),
  safeWordInput: document.getElementById('safeWordInput'),
  navScenarioCount: document.getElementById('navScenarioCount'),
  navAlertCount: document.getElementById('navAlertCount'),
  stageTitle: document.getElementById('stageTitle'),
  stageSubtitle: document.getElementById('stageSubtitle'),
  heroPlayBtn: document.getElementById('heroPlayBtn'),
  quickPracticeBtn: document.getElementById('quickPracticeBtn'),
  gaugeFill: document.getElementById('gaugeFill'),
  riskScore: document.getElementById('riskScore'),
  riskLevel: document.getElementById('riskLevel'),
  activeCallSource: document.getElementById('activeCallSource'),
  activeCallStatus: document.getElementById('activeCallStatus'),
  activeCallTitle: document.getElementById('activeCallTitle'),
  activeCallCaller: document.getElementById('activeCallCaller'),
  activeProvider: document.getElementById('activeProvider'),
  tacticBadges: document.getElementById('tacticBadges'),
  statPeakRisk: document.getElementById('statPeakRisk'),
  statRedacted: document.getElementById('statRedacted'),
  statAlertTime: document.getElementById('statAlertTime'),
  statInterrupts: document.getElementById('statInterrupts'),
  waveModeLabel: document.getElementById('waveModeLabel'),
  waveformCanvas: document.getElementById('waveformCanvas'),
  quickStrip: document.getElementById('quickStrip'),
  scenarioGrid: document.getElementById('scenarioGrid'),
  transcript: document.getElementById('transcript'),
  sparkArea: document.getElementById('sparkArea'),
  sparkLine: document.getElementById('sparkLine'),
  flagCount: document.getElementById('flagCount'),
  flagList: document.getElementById('flagList'),
  sessionCount: document.getElementById('sessionCount'),
  sessionList: document.getElementById('sessionList'),
  alertCount: document.getElementById('alertCount'),
  alertList: document.getElementById('alertList'),
  briefContainer: document.getElementById('briefContainer'),
  verifyBtn: document.getElementById('verifyBtn'),
  resolveBtn: document.getElementById('resolveBtn'),
  reportBtn: document.getElementById('reportBtn'),
  dockArt: document.getElementById('dockArt'),
  dockTitle: document.getElementById('dockTitle'),
  dockTimer: document.getElementById('dockTimer'),
  dockRiskText: document.getElementById('dockRiskText'),
  turnForm: document.getElementById('turnForm'),
  turnInput: document.getElementById('turnInput'),
  micBtn: document.getElementById('micBtn'),
  ttsToggle: document.getElementById('ttsToggle'),
  stopPlayBtn: document.getElementById('stopPlayBtn'),
  sosBtn: document.getElementById('sosBtn'),
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function highlightRedactions(text) {
  return escapeHtml(text).replace(
    /\[(CODE|CARD|SSN|ID)-REDACTED\]/g,
    '<span class="redacted-chip">[$1-REDACTED]</span>'
  );
}

function colorForLevel(level) {
  if (level === 'critical') return '#f43f5e';
  if (level === 'elevated') return '#f59e0b';
  if (level === 'caution') return '#facc15';
  return '#10b981';
}

function labelForLevel(level) {
  if (level === 'critical') return 'CRITICAL';
  if (level === 'elevated') return 'ELEVATED';
  if (level === 'caution') return 'CAUTION';
  return 'SAFE';
}

function switchView(viewName) {
  const titles = {
    studio: ['Live Call Studio', 'Real-time Twilio ConversationRelay protection for English & Hinglish phone scams'],
    scenarios: ['Scenario Library', 'Launch any realistic scam call or control call to test detection & coaching'],
    alerts: ['Guardian Alert Log', 'Audit trail of live Twilio SMS dispatches and simulated demo alerts'],
    brief: ['Post-Call Safety Brief', 'Redacted executive summary ready for family members, banks, or helplines'],
    arch: ['Twilio ConversationRelay Engine', 'How live PSTN audio, WebSockets, redaction, and SMS alerts fit together'],
  };
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach((el) => {
    el.classList.toggle('active', el.id === `view-${viewName}`);
  });
  const [title, sub] = titles[viewName] || titles.studio;
  els.stageTitle.textContent = title;
  els.stageSubtitle.textContent = sub;
  if (viewName === 'brief') renderBrief();
}

function speakText(text) {
  if (!els.ttsToggle.checked || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.03;
    utter.onstart = () => { state.aiSpeakingUntil = Date.now() + 9000; };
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

function formatDuration(startedAt, endedAt) {
  if (!startedAt) return '00:00';
  const start = new Date(startedAt).getTime();
  const end = endedAt ? new Date(endedAt).getTime() : Date.now();
  const secs = Math.max(0, Math.floor((end - start) / 1000));
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function renderScenarios() {
  els.navScenarioCount.textContent = String(state.scenarios.length);
  els.quickStrip.innerHTML = state.scenarios
    .map(
      (s) => `
      <button class="mini-card" data-play="${escapeHtml(s.id)}">
        <div class="cover-art ${escapeHtml(s.accent || 'rose')}">${ICONS[s.accent] || ICONS.rose}</div>
        <div class="mini-card-meta">
          <div class="mini-card-title">${escapeHtml(s.title)}</div>
          <div class="mini-card-sub">${escapeHtml(s.badge)} · ${escapeHtml(s.durationHint || '~10s')}</div>
        </div>
      </button>`
    )
    .join('');

  els.scenarioGrid.innerHTML = state.scenarios
    .map(
      (s) => `
      <div class="album-card">
        <div class="album-art ${escapeHtml(s.accent || 'rose')}">
          <span class="album-badge">${escapeHtml(s.badge)}</span>
          ${ICONS[s.accent] || ICONS.rose}
        </div>
        <h3>${escapeHtml(s.title)}</h3>
        <p>${escapeHtml(s.description)}</p>
        <div class="album-actions">
          <button class="btn primary-glow" style="padding:8px 14px;font-size:0.78rem" data-play="${escapeHtml(s.id)}">Play Call</button>
          ${s.expectedRisk === 'low' ? '' : `<button class="btn ghost" style="padding:8px 14px;font-size:0.78rem" data-practice="${escapeHtml(s.id)}">Practice</button>`}
        </div>
      </div>`
    )
    .join('');

  document.querySelectorAll('[data-play]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView('studio');
      playScenario(btn.dataset.play);
    });
  });
  document.querySelectorAll('[data-practice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView('studio');
      startRehearsal(btn.dataset.practice);
    });
  });
}

function renderSparkline(session) {
  const pts = session?.riskHistory?.length ? session.riskHistory : [{ score: 0 }, { score: 0 }];
  const w = 320;
  const h = 92;
  const pad = 6;
  const coords = pts.map((p, i) => {
    const x = pts.length === 1 ? w : (i / (pts.length - 1)) * w;
    const y = h - pad - ((Math.min(100, Math.max(0, p.score)) / 100) * (h - pad * 2));
    return [x, y];
  });
  const lineD = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${w},${h} L0,${h} Z`;
  const color = colorForLevel(session?.riskLevel || 'low');
  els.sparkLine.setAttribute('d', lineD);
  els.sparkLine.setAttribute('stroke', color);
  els.sparkArea.setAttribute('d', areaD);
}

function renderHero() {
  const s = selectedSession();
  const level = s?.riskLevel || 'low';
  document.body.dataset.riskLevel = level;

  els.sosBtn.disabled = !s;
  els.verifyBtn.disabled = !s;
  els.resolveBtn.disabled = !s || s.status === 'resolved';
  els.reportBtn.disabled = !s;

  const score = s?.riskScore ?? 0;
  const color = colorForLevel(level);
  const gradUrl =
    level === 'critical'
      ? 'url(#ringGradCrit)'
      : level === 'elevated' || level === 'caution'
      ? 'url(#ringGradWarn)'
      : 'url(#ringGradSafe)';

  els.gaugeFill.setAttribute('stroke', gradUrl);
  els.gaugeFill.style.stroke = gradUrl;
  els.gaugeFill.style.strokeDashoffset = String(RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * score) / 100);
  els.riskScore.textContent = String(score);
  els.riskLevel.textContent = labelForLevel(level);
  els.riskLevel.style.color = color;

  els.dockArt.className = `dock-art ${level}`;
  els.dockTitle.textContent = s ? s.title : 'ScamShield Ready';
  els.dockTimer.textContent = s ? formatDuration(s.startedAt, s.endedAt) : '00:00';
  els.dockRiskText.textContent = `${labelForLevel(level)} ${score}/100`;

  if (!s) {
    els.statPeakRisk.textContent = '0';
    els.statRedacted.textContent = '0';
    els.statAlertTime.textContent = '—';
    els.statInterrupts.textContent = '0';
    renderSparkline(null);
    return;
  }

  els.activeCallSource.textContent = `${s.source.toUpperCase()} · ${s.mode.toUpperCase()}`;
  els.activeCallStatus.textContent = s.safeWordVerified ? 'Safe Word Verified' : s.status;
  els.activeCallTitle.textContent = s.title;
  els.activeCallCaller.textContent =
    s.mode === 'rehearsal'
      ? `Defense Score: ${s.rehearsal?.score ?? 50}/100 · Caller ${s.fromMasked}`
      : `Caller ${s.fromMasked} → ${s.toMasked} · PII auto-redacted`;
  els.activeProvider.textContent = s.provider || 'offline-guardian';

  els.statPeakRisk.textContent = String(s.peakRiskScore ?? score);
  els.statRedacted.textContent = String(s.redactedCount ?? 0);
  els.statAlertTime.textContent =
    s.timeToAlertMs !== null && s.timeToAlertMs !== undefined
      ? `${(s.timeToAlertMs / 1000).toFixed(1)}s`
      : '—';
  els.statInterrupts.textContent = String(s.interruptCount ?? 0);

  els.tacticBadges.innerHTML =
    s.detectedTactics.length === 0
      ? '<span class="tactic-chip muted">Listening for pressure, secrecy, or code requests</span>'
      : s.detectedTactics.map((t) => `<span class="tactic-chip">${escapeHtml(t.replace(/_/g, ' '))}</span>`).join('');

  renderSparkline(s);
}

function renderTranscript() {
  const s = selectedSession();
  if (!s || s.transcript.length === 0) return;

  els.transcript.innerHTML = s.transcript
    .map((m) => {
      const roleLabel =
        m.role === 'assistant' ? 'ScamShield AI' : m.role === 'system' ? 'System' : 'Caller';
      const time = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return `
        <div class="bubble ${escapeHtml(m.role)}">
          <div class="bubble-meta">
            <span>${roleLabel}${m.interrupted ? ' · barge-in interrupted' : ''}</span>
            <span>${escapeHtml(time)} · Risk ${m.riskScore}</span>
          </div>
          <div>${highlightRedactions(m.text)}</div>
        </div>`;
    })
    .join('');
  els.transcript.scrollTop = els.transcript.scrollHeight;
}

function renderLists() {
  const s = selectedSession();
  const flags = s?.redFlags || [];
  els.flagCount.textContent = String(flags.length);
  els.flagList.innerHTML =
    flags.length === 0
      ? '<div class="empty-small">Evidence snippets appear here with sensitive digits masked.</div>'
      : [...flags]
          .reverse()
          .map(
            (f) => `
            <div class="flag-item ${escapeHtml(f.severity)}">
              <div class="flag-title">${escapeHtml(f.label)}</div>
              <div class="flag-quote">"${highlightRedactions(f.quote)}"</div>
              <div class="flag-guide">${escapeHtml(f.guidance)}</div>
            </div>`
          )
          .join('');

  els.sessionCount.textContent = String(state.sessions.length);
  els.sessionList.innerHTML =
    state.sessions.length === 0
      ? '<div class="empty-small">Your live Twilio &amp; simulator calls appear here.</div>'
      : state.sessions
          .map(
            (item) => `
            <button class="session-item ${s && s.id === item.id ? 'active' : ''}" data-session="${escapeHtml(item.id)}">
              <div class="session-meta">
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
      renderAll();
    });
  });

  els.alertCount.textContent = String(state.alerts.length);
  els.navAlertCount.textContent = String(state.alerts.length);
  els.alertList.innerHTML =
    state.alerts.length === 0
      ? '<div class="empty-hero small-pad"><div class="empty-title">Zero alerts triggered yet</div><div class="empty-sub">When risk crosses 65/100 (or SOS is pressed), Twilio SMS alerts are dispatched and logged here.</div></div>'
      : state.alerts
          .map(
            (a) => `
            <div class="alert-item">
              <div class="alert-top">
                <span>${escapeHtml(a.reason)}</span>
                <span>${a.simulated ? 'DEMO SMS' : 'LIVE TWILIO SMS'}</span>
              </div>
              <div class="alert-body">${highlightRedactions(a.body)}</div>
              <div class="alert-meta">To: ${escapeHtml(a.toMasked)} · Risk ${a.riskScore}/100</div>
            </div>`
          )
          .join('');
}

function renderBrief() {
  const s = selectedSession();
  if (!s) {
    els.briefContainer.innerHTML =
      '<div class="empty-hero"><div class="empty-title">Select or play a call to generate a Safety Brief</div><div class="empty-sub">Includes peak risk, tactics detected, secrets redacted, and a printable family summary.</div></div>';
    return;
  }
  els.briefContainer.innerHTML = `
    <div class="card-head">
      <h3>Safety Brief — ${escapeHtml(s.title)}</h3>
      <span class="score-pill ${escapeHtml(s.riskLevel)}">${labelForLevel(s.riskLevel)} ${s.riskScore}/100</span>
    </div>
    <p class="stage-sub">Source: ${escapeHtml(s.source.toUpperCase())} · Caller: ${escapeHtml(s.fromMasked)} · Status: ${escapeHtml(s.status)}</p>
    <div class="brief-grid">
      <div class="brief-stat"><div class="stat-label">Peak Risk</div><div class="stat-val">${s.peakRiskScore ?? s.riskScore}/100</div></div>
      <div class="brief-stat"><div class="stat-label">Tactics Caught</div><div class="stat-val">${s.detectedTactics.length}</div></div>
      <div class="brief-stat"><div class="stat-label">Secrets Redacted</div><div class="stat-val">${s.redactedCount ?? 0}</div></div>
      <div class="brief-stat"><div class="stat-label">Safe Word Verified</div><div class="stat-val">${s.safeWordVerified ? 'YES' : 'NO'}</div></div>
    </div>
    <p class="disclaimer-note">Share this redacted summary with your bank or cybercrime helpline (India: <strong>1930</strong> / cybercrime.gov.in · US: <strong>ReportFraud.ftc.gov</strong>).</p>
    <div class="brief-actions" style="margin-top:16px">
      <button class="btn primary-glow" id="briefExportBtn">Download Redacted JSON</button>
      <button class="btn ghost" id="briefPrintBtn">Print Summary</button>
    </div>`;
  document.getElementById('briefExportBtn')?.addEventListener('click', downloadReport);
  document.getElementById('briefPrintBtn')?.addEventListener('click', () => window.print());
}

function renderAll() {
  els.safeWordBadge.textContent = state.safeWord;
  renderHero();
  renderTranscript();
  renderLists();
  renderBrief();
}

/* Live Canvas Waveform Visualizer (Web Audio API FFT + Ambient/TTS modes) */
function startWaveformLoop() {
  const canvas = els.waveformCanvas;
  const ctx = canvas.getContext('2d');
  const bars = 56;
  const freqData = new Uint8Array(128);
  let phase = 0;

  const draw = () => {
    phase += 0.085;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const level = selectedSession()?.riskLevel || 'low';
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    if (level === 'critical') {
      grad.addColorStop(0, '#f43f5e');
      grad.addColorStop(0.5, '#fb7185');
      grad.addColorStop(1, '#fb923c');
    } else if (level === 'elevated' || level === 'caution') {
      grad.addColorStop(0, '#f59e0b');
      grad.addColorStop(0.5, '#facc15');
      grad.addColorStop(1, '#fb7185');
    } else {
      grad.addColorStop(0, '#10b981');
      grad.addColorStop(0.5, '#38bdf8');
      grad.addColorStop(1, '#8b5cf6');
    }
    ctx.fillStyle = grad;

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
    const barW = Math.max(3, step * 0.54);

    for (let i = 0; i < bars; i += 1) {
      let amp;
      if (realMic) {
        amp = Math.max(0.08, freqData[i % freqData.length] / 255);
      } else if (speaking) {
        const wave = Math.sin(phase * 1.6 + i * 0.42) * 0.35 + Math.cos(phase * 0.9 - i * 0.25) * 0.25;
        amp = 0.36 + Math.abs(wave) * (level === 'critical' ? 0.65 : 0.48);
      } else {
        const calm = Math.sin(phase * 0.55 + i * 0.28) * 0.09 + Math.sin(phase * 0.3 - i * 0.14) * 0.05;
        amp = 0.11 + Math.abs(calm);
      }
      const barH = Math.max(5, Math.min(h - 6, amp * (h - 6)));
      const x = i * step + (step - barW) / 2;
      const y = (h - barH) / 2;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, barW / 2);
      ctx.fill();
    }

    state.waveFrame = requestAnimationFrame(draw);
  };
  draw();
}

async function startMicVisualizer() {
  if (!navigator.mediaDevices?.getUserMedia) return;
  try {
    state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = state.audioCtx.createMediaStreamSource(state.micStream);
    state.analyser = state.audioCtx.createAnalyser();
    state.analyser.fftSize = 256;
    src.connect(state.analyser);
  } catch {
    // mic waveform is optional polish
  }
}

function stopMicVisualizer() {
  state.micStream?.getTracks().forEach((t) => t.stop());
  state.micStream = null;
  state.audioCtx?.close().catch(() => {});
  state.audioCtx = null;
  state.analyser = null;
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
    state.playingTimer = setTimeout(step, 2600);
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

function connectSse() {
  const es = new EventSource('/api/events');
  es.addEventListener('open', () => {
    els.sseStatus.className = 'status-pill ok';
    els.sseStatus.innerHTML = '<span class="pulse-dot"></span>Live SSE Active';
  });
  es.addEventListener('error', () => {
    els.sseStatus.className = 'status-pill err';
    els.sseStatus.innerHTML = '<span class="pulse-dot"></span>Reconnecting…';
  });
  es.addEventListener('snapshot', (e) => {
    const snap = JSON.parse(e.data);
    state.safeWord = snap.safeWord || state.safeWord;
    state.sessions = snap.sessions || [];
    state.alerts = snap.alerts || [];
    if (!state.selectedSessionId && state.sessions.length > 0) {
      state.selectedSessionId = state.sessions[0].id;
    }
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
    if (payload.alert && !state.alerts.some((a) => a.id === payload.alert.id)) {
      state.alerts.unshift(payload.alert);
    }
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
    els.micBtn.title = 'Speech recognition unavailable in this browser';
    return;
  }
  const recognition = new SpeechRecognition();
  recognition.lang = 'en-US';
  recognition.interimResults = false;
  recognition.onresult = async (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || '';
    if (!transcript) return;
    let active = selectedSession();
    if (!active || active.status !== 'active') {
      active = await createSimulatedSession({ mode: 'guard', title: 'Live Mic Voice Check' });
    }
    await sendTurn(active.id, transcript);
  };
  const cleanup = () => {
    state.isRecording = false;
    els.micBtn.classList.remove('recording');
    stopMicVisualizer();
  };
  recognition.onend = cleanup;
  recognition.onerror = cleanup;

  els.micBtn.addEventListener('click', async () => {
    if (state.isRecording) {
      recognition.stop();
    } else {
      state.isRecording = true;
      els.micBtn.classList.add('recording');
      await startMicVisualizer();
      recognition.start();
    }
  });
}

function wireEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.jump));
  });

  els.heroPlayBtn.addEventListener('click', () => {
    switchView('studio');
    playScenario('bank-otp');
  });
  els.quickPracticeBtn.addEventListener('click', () => {
    switchView('studio');
    startRehearsal('digital-arrest');
  });
  els.stopPlayBtn.addEventListener('click', stopScenarioPlayback);

  els.turnForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = els.turnInput.value.trim();
    if (!text) return;
    els.turnInput.value = '';
    let active = selectedSession();
    if (!active || active.status !== 'active') {
      active = await createSimulatedSession({ mode: 'guard', title: 'Live Browser Voice Check' });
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
  state.safeWord = status.safeWord || 'bluebird';
  state.scenarios = status.scenarios || [];
  els.llmStatus.textContent = `Engine: ${status.llmProvider}`;
  els.smsStatus.textContent = status.twilioSmsLive ? 'SMS: Live Twilio' : 'SMS: Demo Log';
  if (status.twilioPhoneMasked) {
    els.twilioPhoneLabel.textContent = status.twilioPhoneMasked;
  }
  renderScenarios();
  setupMic();
  wireEvents();
  connectSse();
  startWaveformLoop();
  state.timerInterval = setInterval(() => {
    const s = selectedSession();
    if (s && s.status === 'active') {
      els.dockTimer.textContent = formatDuration(s.startedAt, null);
    }
  }, 1000);
}

init();
