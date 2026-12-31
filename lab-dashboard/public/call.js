// ── AI Call client (2026-12-12) ─────────────────────────────────────────────
// live: ไมค์ → PCM16 16kHz → WebSocket ตรงไป Gemini Live (ephemeral token) → PCM 24kHz เล่นทันที
// lite: Web Speech API (STT บนมือถือ ฟรี) → /api/voice/brain → /api/tts (VachanaTTS) หรือเสียงมือถือ
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const LS = 'aiCall.prefs.v2';
  const prefs = Object.assign({
    mode: 'lite', liveModel: 'gemini-4-live', liveVoice: 'Charon', liteModel: 'gemini-3.1-flash-lite',
    liteVoice: 'capy:male', liteStt: 'auto', liteSpeed: 1.0, gate: false, captions: true,
  }, JSON.parse(localStorage.getItem(LS) || '{}'));
  const savePrefs = () => localStorage.setItem(LS, JSON.stringify(prefs));
  const persistServerPrefs = (patch) => {
    try {
      if (!patch || !Object.keys(patch).length) return Promise.resolve(null);
      return api('/api/voice/prefs', patch).catch(() => null);
    } catch (_) {
      return Promise.resolve(null);
    }
  };

  let cfg = null;
  const DEFAULT_PERSONA = {
    id: 'wahid', name: 'วาฮิด', emoji: '🎩', accent: '#00e5ff',
    callerName: 'วาฮิด (Homelab)', userTitle: 'นายท่าน', selfPronoun: 'บ่าว',
    voice: { liveVoice: 'Charon', liteVoice: 'vachana:th_m_1', speed: 1.0 },
    greetingCall: 'สวัสดีขอรับ นายท่าน มีสิ่งใดให้บ่าววาฮิดรับใช้ครับ',
    switchAckCall: 'ขอรับ นายท่าน บ่าววาฮิดกลับมารับสายแล้วครับ',
  };
  const personaBc = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('homelab-persona') : null;
  const st = {
    inCall: false, mode: prefs.mode, muted: false, startedAt: 0, liveSegmentStartedAt: 0, costThb: 0,
    persona: { ...DEFAULT_PERSONA }, personas: [DEFAULT_PERSONA], switchingPersona: false,
    usage: { textIn: 0, audioIn: 0, videoIn: 0, textOut: 0, audioOut: 0 }, turnUsage: null,
    video: false, videoKind: '', facing: 'user', camStream: null, screenStream: null, frameTimer: null, shareAskTimer: null,
    micStream: null, wakeLock: null, taskTimer: null, tickTimer: null, announced: new Set(),
    switchingMode: false, activeCallSummary: '', callSessionId: '', pendingHangup: null, hangupTimer: null,
    // live
    ws: null, resumeHandle: null, reconnects: 0, capCtx: null, worklet: null, playCtx: null, playAnalyser: null,
    micAnalyser: null, nextPlayAt: 0, sources: new Set(), aiSpeaking: false, lastUserEndAt: 0,
    aiCap: null, userCap: null, closingOnPurpose: false, liveReady: false, liveUserTurnText: '', liveAiTurnText: '',
    // lite
    rec: null, recActive: false, recGen: 0, listenTimer: null, commitTimer: null, commitSpeechNow: null,
    hearingSpeech: false, srFails: 0, forceWhisper: false, liteAbort: null,
    thinking: false, history: [], speakQueue: [], speaking: false, audioEl: null, stopAudio: null,
    pendingAnnounce: [], liteGen: 0,
  };

  // ── UI helpers ────────────────────────────────────────────────────────
  const statusEl = $('status');
  const setStatus = (t) => { statusEl.textContent = t; };
  let toastTimer = null;
  function toast(t, ms = 3500) {
    const el = $('toast'); el.textContent = t; el.style.display = 'block';
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.style.display = 'none'; }, ms);
  }
  function addCap(role, text, opts = {}) {
    const el = document.createElement('div');
    el.className = `cap ${role}${opts.interim ? ' interim' : ''}`;
    el.textContent = text;
    const box = $('captions'); box.appendChild(el);
    while (box.children.length > 40) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
    return el;
  }
  function appendCap(el, role, text) {
    if (!el || !el.isConnected) el = addCap(role, '');
    el.textContent += text; $('captions').scrollTop = 1e9;
    return el;
  }
  const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function refreshMeter() {
    if (st.inCall) $('timer').textContent = fmtTime((Date.now() - st.startedAt) / 1000);
    const liveThb = st.mode === 'live' ? liveCostUsd(st.usage) * ((cfg && cfg.usdThb) || 34) : 0;
    const thb = st.costThb + liveThb;
    $('costNow').textContent = `฿${thb.toFixed(thb < 1 ? 3 : 2)}`;
  }
  function activePersona() { return st.persona || DEFAULT_PERSONA; }
  function renderPersonaPills() {
    const box = $('personaPills');
    if (box) {
      box.innerHTML = '';
      for (const p of (st.personas || [])) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `persona-pill${p.id === activePersona().id ? ' on' : ''}`;
        if (p.accent) btn.style.setProperty('--p-accent', p.accent);
        btn.textContent = `${p.emoji || '🎭'} ${p.name}`;
        btn.title = p.shortTitle || p.name;
        btn.onclick = () => {
          if (p.id !== activePersona().id) hotSwitchPersona(p.id, 'แตะเลือกหน้าจอ');
        };
        box.appendChild(btn);
      }
    }
    const sel = $('optPersona');
    if (sel) {
      sel.innerHTML = (st.personas || []).map((p) =>
        `<option value="${p.id}"${p.id === activePersona().id ? ' selected' : ''}>${p.emoji || '🎭'} ${p.name} — ${p.shortTitle || ''}</option>`
      ).join('');
    }
  }
  function applyPersonaUI(p, { syncVoice = false } = {}) {
    if (!p || !p.id) return;
    st.persona = Object.assign({}, DEFAULT_PERSONA, p, { voice: Object.assign({}, DEFAULT_PERSONA.voice, p.voice || {}) });
    const cur = st.persona;
    const whoEl = $('whoName') || document.querySelector('.who');
    if (whoEl) whoEl.textContent = `${cur.emoji || ''} ${cur.name}`.trim();
    document.title = `📞 AI Call · ${cur.name}`;
    const btnScreen = $('btnScreen');
    if (btnScreen) btnScreen.title = `แชร์หน้าจอให้${cur.name}ดู`;
    const shareAsk = $('shareAsk');
    if (shareAsk) shareAsk.textContent = `🖥️ แตะเพื่อแชร์หน้าจอให้${cur.name}ดู`;
    if (cur.accent) document.documentElement.style.setProperty('--persona-accent', cur.accent);
    if ('mediaSession' in navigator && navigator.mediaSession.metadata) {
      try { navigator.mediaSession.metadata.title = `สายกับ${cur.name}`; } catch (_) {}
    }
    if (syncVoice && cur.voice) {
      if (cur.voice.liveVoice) prefs.liveVoice = cur.voice.liveVoice;
      if (cur.voice.liteVoice) prefs.liteVoice = cur.voice.liteVoice;
      if (typeof cur.voice.speed === 'number' && Number.isFinite(cur.voice.speed)) prefs.liteSpeed = cur.voice.speed;
      savePrefs();
      if ($('optLiveVoice') && cur.voice.liveVoice) $('optLiveVoice').value = cur.voice.liveVoice;
      if ($('optLiteVoice') && cur.voice.liteVoice) $('optLiteVoice').value = cur.voice.liteVoice;
      if ($('optLiteSpeed') && cur.voice.speed) {
        const closest = ['0.9', '1', '1.1', '1.2'].reduce((a, b) => (Math.abs(Number(b) - cur.voice.speed) < Math.abs(Number(a) - cur.voice.speed) ? b : a));
        $('optLiteSpeed').value = closest;
      }
    }
    renderPersonaPills();
  }
  async function hotSwitchPersona(targetOrObj, reason = '', { alreadySwitched = false } = {}) {
    if (st.switchingPersona) return;
    st.switchingPersona = true;
    try {
      let newP = (targetOrObj && typeof targetOrObj === 'object') ? targetOrObj : null;
      if (!alreadySwitched) {
        const id = newP ? newP.id : String(targetOrObj || '').trim();
        const res = await api('/api/personas/active', { id, syncVoice: true, source: 'call-ui' });
        if (!res || !res.ok || !res.active) throw new Error((res && res.error) || 'สลับตัวตนไม่สำเร็จ');
        newP = res.active;
        if (Array.isArray(res.personas)) st.personas = res.personas;
      }
      applyPersonaUI(newP, { syncVoice: true });
      try { if (personaBc) personaBc.postMessage({ type: 'persona-changed', persona: newP }); } catch (_) {}
      addCap('sys', `🎭 สลับตัวตนเป็น ${newP.emoji || ''} ${newP.name}${reason ? ` (${reason})` : ''}`);
      toast(`${newP.emoji || '🎭'} สลับเป็น "${newP.name}" แล้ว`, 2800);

      if (st.inCall && st.mode === 'live') {
        flushLiveTurnHistory();
        const handoffContext = buildHandoffContext(st.history);
        const historySnapshot = st.history.slice(-12);
        await reportAndResetLiveUsage();
        stopLive();
        st.liveSegmentStartedAt = Date.now();
        await startLive(`[ระบบ] เพิ่งสลับตัวตนผู้ช่วยกลางสายมาเป็น "${newP.name}" แล้ว ให้${newP.name}ทักทายรับช่วงต่อทันทีตามบุคลิกของตัวเองสั้นๆ 1 ประโยค`, {
          handoffContext,
          history: historySnapshot,
          callbackSummary: st.activeCallSummary,
        });
      } else if (st.inCall && st.mode === 'lite' && !alreadySwitched) {
        stopSpeaking();
        const ack = newP.switchAckCall || newP.greetingCall || `สลับเป็น ${newP.name} แล้ว`;
        addCap('ai', ack);
        speakLite(ack);
      }
    } catch (err) {
      toast('สลับตัวตนไม่สำเร็จ: ' + err.message, 4000);
    } finally {
      st.switchingPersona = false;
    }
  }
  if (personaBc) {
    personaBc.onmessage = (ev) => {
      if (ev && ev.data && ev.data.type === 'persona-changed' && ev.data.persona) {
        applyPersonaUI(ev.data.persona, { syncVoice: true });
      }
    };
  }

  function buildHandoffContext(hist = st.history) {
    if (!Array.isArray(hist) || !hist.length) return '';
    const p = activePersona();
    const lines = [];
    for (const h of hist.slice(-12)) {
      const t = String((h && h.text) || '').trim();
      if (!t) continue;
      lines.push(`${h.role === 'model' ? p.name : p.userTitle}: ${t.slice(0, 400)}`);
    }
    const joined = lines.join('\n');
    return joined.length > 3000 ? joined.slice(0, 2999) + '…' : joined;
  }
  function flushLiveTurnHistory() {
    const u = String(st.liveUserTurnText || '').trim();
    const a = String(st.liveAiTurnText || '').trim();
    if (u) st.history.push({ role: 'user', text: u.slice(0, 1500) });
    if (a) st.history.push({ role: 'model', text: a.slice(0, 1500) });
    // บันทึกบทสนทนา Live ไว้ตรวจสอบย้อนหลัง (เก็บ 90 วัน) — ล้มเหลวได้ ไม่กระทบสาย
    const turns = [];
    if (u) turns.push({ role: 'user', text: u });
    if (a) turns.push({ role: 'model', text: a });
    if (turns.length) api('/api/voice/transcript', { callSessionId: st.callSessionId, mode: 'live', turns }).catch(() => {});
    if (u || a) st.history = st.history.slice(-16);
    st.liveUserTurnText = '';
    st.liveAiTurnText = '';
  }
  function usageHasTokens(u) {
    return !!(u && (u.textIn || u.audioIn || u.videoIn || u.textOut || u.audioOut));
  }
  function reportAndResetLiveUsage() {
    const liveSec = Math.max(0, (Date.now() - (st.liveSegmentStartedAt || st.startedAt)) / 1000);
    const usageSnap = { ...st.usage };
    const usd = liveCostUsd(usageSnap);
    if (usd > 0) st.costThb += usd * ((cfg && cfg.usdThb) || 34);
    st.usage = { textIn: 0, audioIn: 0, videoIn: 0, textOut: 0, audioOut: 0 };
    st.turnUsage = null;
    st.liveSegmentStartedAt = 0;
    if (liveSec <= 1 && !usageHasTokens(usageSnap)) return Promise.resolve(null);
    return api('/api/voice/usage', { model: prefs.liveModel, usage: usageSnap, seconds: liveSec, video: st.video }).catch(() => null);
  }
  function liveCostUsd(u) {
    if (!cfg) return 0;
    const pr = cfg.prices[prefs.liveModel] || cfg.prices.live;
    return (u.textIn * pr.textIn + u.audioIn * pr.audioIn + u.videoIn * pr.videoIn + u.textOut * pr.textOut + u.audioOut * pr.audioOut) / 1e6;
  }
  async function api(path, body, opts = {}) {
    const r = await fetch(path, body === undefined ? { cache: 'no-store' } : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: opts.signal,
    });
    if (r.status === 401 || r.redirected && /\/login/.test(r.url)) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); throw new Error('login'); }
    const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
    if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }

  // ── Orb visual ────────────────────────────────────────────────────────
  const orb = $('orb'); const g = orb.getContext('2d');
  const levelBuf = new Uint8Array(256);
  function level(an) {
    if (!an) return 0;
    an.getByteTimeDomainData(levelBuf);
    let s = 0; for (let i = 0; i < levelBuf.length; i++) { const v = (levelBuf[i] - 128) / 128; s += v * v; }
    return Math.min(1, Math.sqrt(s / levelBuf.length) * 4);
  }
  let smoothAi = 0, smoothMe = 0, phase = 0;
  function draw() {
    requestAnimationFrame(draw);
    if (document.hidden) return;
    const W = orb.width, C = W / 2;
    const ai = st.mode === 'live' ? level(st.playAnalyser) : (st.speaking ? 0.35 + 0.25 * Math.sin(phase * 7) ** 2 : 0);
    const me = st.muted ? 0 : (st.micAnalyser ? level(st.micAnalyser) : (st.recActive ? (st.hearingSpeech ? 0.38 + 0.22 * Math.sin(phase * 9) ** 2 : 0.08 + 0.04 * Math.sin(phase * 3) ** 2) : 0));
    smoothAi += (ai - smoothAi) * 0.25; smoothMe += (me - smoothMe) * 0.25; phase += 0.016;
    g.clearRect(0, 0, W, W);
    const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#a78bfa';
    const base = W * 0.27 * (st.inCall ? 1 : 0.9);
    for (let k = 3; k >= 0; k--) {
      const r = base * (1 + k * 0.16 + smoothAi * 0.35 * (k + 1) / 2) + Math.sin(phase * 2 + k) * 3;
      g.beginPath(); g.arc(C, C, r, 0, Math.PI * 2);
      g.fillStyle = accent; g.globalAlpha = k === 0 ? 0.9 : 0.08 + smoothAi * 0.12; g.fill();
    }
    // วงแหวนเสียงผู้ใช้
    g.globalAlpha = 0.5 + smoothMe * 0.5; g.lineWidth = 6; g.strokeStyle = '#e8edf5';
    g.beginPath(); g.arc(C, C, base * (1.75 + smoothMe * 0.4), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, smoothMe * 1.4)); g.stroke();
    if (st.thinking) {
      g.globalAlpha = 0.9; g.strokeStyle = '#fff'; g.lineWidth = 5;
      g.beginPath(); g.arc(C, C, base * 1.2, phase * 5, phase * 5 + 1.2); g.stroke();
    }
    g.globalAlpha = 1;
  }
  requestAnimationFrame(draw);

  // ── shared media ──────────────────────────────────────────────────────
  async function getMic() {
    if (st.micStream) return st.micStream;
    st.micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    return st.micStream;
  }
  function releaseMic() {
    try { st.capCtx && st.capCtx.close(); } catch (_) {}
    st.capCtx = st.micAnalyser = null;
    if (st.micStream) { st.micStream.getTracks().forEach((t) => t.stop()); st.micStream = null; }
  }
  function unlockAudio() {
    try {
      const a = st.audioEl || (st.audioEl = new Audio());
      a.setAttribute('playsinline', '');
      a.muted = true;
      const silentSrc = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      a.src = silentSrc;
      const p = a.play();
      if (p && typeof p.then === 'function') {
        p.then(() => { if (a.src === silentSrc) { a.pause(); a.muted = false; } })
         .catch(() => { if (a.src === silentSrc) a.muted = false; });
      } else { a.pause(); a.muted = false; }
    } catch (_) {}
  }
  async function wake() {
    try { if ('wakeLock' in navigator && !st.wakeLock) { st.wakeLock = await navigator.wakeLock.request('screen'); st.wakeLock.addEventListener('release', () => { st.wakeLock = null; }); } } catch (_) {}
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: `สายกับ${activePersona().name}`, artist: 'Homelab AI Call', artwork: [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
      try { navigator.mediaSession.setActionHandler('hangup', () => hangup()); } catch (_) {}
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && st.inCall) {
      wake();
      if (st.capCtx && st.capCtx.state === 'suspended') { try { st.capCtx.resume(); } catch (_) {} }
      if (st.playCtx && st.playCtx.state === 'suspended') { try { st.playCtx.resume(); } catch (_) {} }
    }
  });

  function grabFrame(maxW = 768, q = 0.6) {
    const v = $('cam');
    if (!st.video || !v.videoWidth) return null;
    const scale = Math.min(1, maxW / v.videoWidth);
    const c = grabFrame.c || (grabFrame.c = document.createElement('canvas'));
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  // จอคอมกว้าง ~1920px ย่อเหลือ 768 แล้วอ่านตัวหนังสือไม่ออก → แชร์จอใช้ภาพใหญ่ขึ้น
  function grabShot() { return st.videoKind === 'screen' ? grabFrame(1280, 0.7) : grabFrame(768, 0.6); }
  function canShareScreen() { return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia); }
  // เบราว์เซอร์เปิด getDisplayMedia ได้เฉพาะตอนผู้ใช้แตะ → AI ขอดูจอแล้วโชว์ปุ่มใหญ่ให้แตะ
  function askScreenShare() {
    if (!canShareScreen() || !st.inCall || st.videoKind === 'screen') return;
    document.body.classList.add('share-asking');
    clearTimeout(st.shareAskTimer);
    st.shareAskTimer = setTimeout(hideShareAsk, 30000);
  }
  function hideShareAsk() { clearTimeout(st.shareAskTimer); document.body.classList.remove('share-asking'); }
  async function startVideo(kind = 'cam') {
    hideShareAsk();
    stopVideo();
    try {
      const s = kind === 'screen'
        ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 }, audio: false })
        : await navigator.mediaDevices.getUserMedia({ video: { facingMode: st.facing, width: { ideal: 960 }, height: { ideal: 720 } }, audio: false });
      if (kind === 'screen') st.screenStream = s; else st.camStream = s;
      s.getVideoTracks()[0].addEventListener('ended', () => { if ((kind === 'screen' ? st.screenStream : st.camStream) === s) stopVideo(); });
      $('cam').srcObject = s;
      st.video = true; st.videoKind = kind;
      document.body.classList.add('video');
      document.body.classList.toggle('cam-front', kind === 'cam' && st.facing === 'user');
      $(kind === 'screen' ? 'btnScreen' : 'btnCam').classList.add('on');
      // Live: ส่งภาพ 1 เฟรม/วินาที (เพดานของ Live API)
      if (st.mode === 'live') st.frameTimer = setInterval(sendLiveFrame, 1000);
      if (kind === 'screen' && st.mode === 'live' && st.ws && st.ws.readyState === 1 && st.liveReady) {
        st.ws.send(JSON.stringify({ realtimeInput: { text: '[ระบบ] นายท่านเริ่มแชร์หน้าจอคอมพิวเตอร์แล้ว ภาพต่อจากนี้คือหน้าจอ ไม่ใช่กล้อง ตอบรับสั้นๆ ว่าเห็นจอแล้ว แล้วนำทางทีละขั้นจากสิ่งที่เห็น' } }));
      }
      addCap('sys', kind === 'screen' ? `🖥️ แชร์หน้าจอแล้ว — ${activePersona().name}เห็นจอและนำทางให้ได้ (กดแทนไม่ได้)` : '📷 เปิดกล้องแล้ว — AI มองเห็นภาพ');
    } catch (err) {
      if (kind === 'screen' && err && err.name === 'NotAllowedError') toast('ยกเลิกการแชร์หน้าจอแล้ว');
      else toast((kind === 'screen' ? 'แชร์หน้าจอไม่ได้: ' : 'เปิดกล้องไม่ได้: ') + err.message);
    }
  }
  function stopVideo() {
    clearInterval(st.frameTimer); st.frameTimer = null;
    for (const s of [st.camStream, st.screenStream]) if (s) s.getTracks().forEach((t) => t.stop());
    st.camStream = st.screenStream = null; st.video = false; st.videoKind = '';
    $('cam').srcObject = null; document.body.classList.remove('video'); $('btnCam').classList.remove('on'); $('btnScreen').classList.remove('on');
  }

  // ── tasks & scheduled alarms ──────────────────────────────────────────
  function renderTasks(list) {
    const box = $('tasks'); if (!box) return;
    box.innerHTML = '';
    for (const t of (list || []).slice(0, 5)) {
      const wrap = document.createElement('span');
      wrap.className = `task ${t.status}`;
      const a = document.createElement('a');
      a.href = t.chatUrl || '#';
      a.target = '_blank';
      a.rel = 'noopener';
      a.style.cssText = 'color:inherit;text-decoration:none;display:inline-flex;align-items:center;gap:5px';
      const titleSpan = document.createElement('span');
      titleSpan.textContent = t.title;
      a.appendChild(titleSpan);
      if (t.status === 'running') {
        const meta = document.createElement('span');
        meta.className = 'task-meta';
        meta.textContent = t.liveStep ? `· ${t.liveStep} (${t.elapsedSec || 0}s)` : `· ${t.elapsedSec || 0}s`;
        a.appendChild(meta);
      }
      a.title = t.liveStep || t.summary || t.status;
      wrap.appendChild(a);
      if (t.status === 'running') {
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'task-x';
        cancelBtn.textContent = '✕';
        cancelBtn.title = 'ยกเลิกงานนี้';
        cancelBtn.onclick = (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          api('/api/voice/tasks/cancel', { id: t.id }).then(() => { toast('ยกเลิกงานแล้ว'); pollTasks(); }).catch((e) => toast(e.message));
        };
        wrap.appendChild(cancelBtn);
      }
      box.appendChild(wrap);
    }
  }
  function renderSchedules(list) {
    const box = $('schedules'); if (!box) return;
    box.innerHTML = '';
    for (const s of (list || []).slice(0, 4)) {
      const chip = document.createElement('span');
      chip.className = 'sched-chip';
      const txt = document.createElement('span');
      txt.textContent = `⏰ ${s.timeHHMM || ''} ${s.title}${s.repeat && s.repeat !== 'once' ? ' (' + s.repeat + ')' : ''}`;
      chip.title = s.runAtThai || s.message || '';
      chip.appendChild(txt);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '✕';
      btn.title = 'ยกเลิกเวลาโทรปลุก';
      btn.onclick = () => {
        api('/api/voice/schedules/cancel', { id: s.id }).then(() => { toast('ยกเลิกโทรปลุกแล้ว'); pollTasks(); }).catch((e) => toast(e.message));
      };
      chip.appendChild(btn);
      box.appendChild(chip);
    }
  }
  async function pollTasks() {
    try {
      const j = await api(`/api/voice/tasks?inCall=${st.inCall ? 1 : 0}`);
      renderTasks(j.tasks);
      if (Array.isArray(j.schedules)) renderSchedules(j.schedules);
      if (!st.inCall) return;
      for (const t of j.tasks) {
        if (t.status === 'running' || t.announced || st.announced.has(t.id)) continue;
        if (!t.finishedAt || t.finishedAt < st.startedAt - 30 * 60 * 1000) continue;
        st.announced.add(t.id);
        announceTask(t);
        api('/api/voice/announced', { id: t.id }).catch(() => {});
      }
    } catch (_) {}
  }
  function taskSentence(t) {
    const word = t.status === 'completed' ? 'เสร็จแล้ว' : t.status === 'aborted' ? 'ถูกยกเลิก' : 'มีปัญหา';
    return `งาน "${t.title}" ${word}${t.summary ? ' สรุป: ' + t.summary : ''}${t.note ? ' (' + t.note + ')' : ''}`;
  }
  function announceTask(t) {
    addCap('sys', `🔔 ${taskSentence(t)}`);
    if (st.mode === 'live' && st.ws && st.ws.readyState === 1) {
      st.ws.send(JSON.stringify({ realtimeInput: { text: `[ระบบ] ${taskSentence(t)} — รายงานนายท่านสั้นๆ แบบภาษาพูดของพ่อบ้านชาย` } }));
    } else if (st.mode === 'lite') {
      const msg = `${t.status === 'completed' ? 'เรียนนายท่านครับ' : 'เรียนนายท่าน ขอแจ้งว่า'} ${taskSentence(t).replace(/"/g, '')}ครับ`;
      if (st.speaking || st.thinking) st.pendingAnnounce.push(msg);
      else speakLite(msg);
    }
  }

  // ══ LIVE MODE ═════════════════════════════════════════════════════════
  const WORKLET = `
  class Pcm16 extends AudioWorkletProcessor {
    constructor() { super(); this.ratio = sampleRate / 16000; this.acc = 0; this.out = new Int16Array(1600); this.n = 0; this.gate = false;
      this.port.onmessage = (e) => { this.gate = !!e.data.gate; }; }
    process(inputs) {
      const ch = inputs[0] && inputs[0][0];
      if (!ch) return true;
      for (let i = 0; i < ch.length; i++) {
        this.acc += 1;
        if (this.acc >= this.ratio) { this.acc -= this.ratio;
          const s = this.gate ? 0 : Math.max(-1, Math.min(1, ch[i]));
          this.out[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
          if (this.n === this.out.length) { this.port.postMessage(this.out.buffer.slice(0)); this.n = 0; } }
      }
      return true;
    }
  }
  registerProcessor('pcm16', Pcm16);`;

  function b64FromBuf(buf) {
    const u8 = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function bufFromB64(b64) {
    const s = atob(b64); const u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return u8.buffer;
  }

  async function setupLiveAudio() {
    const mic = await getMic();
    st.capCtx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await st.capCtx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const src = st.capCtx.createMediaStreamSource(mic);
    st.micAnalyser = st.capCtx.createAnalyser(); st.micAnalyser.fftSize = 512;
    st.worklet = new AudioWorkletNode(st.capCtx, 'pcm16');
    src.connect(st.micAnalyser); src.connect(st.worklet);
    st.worklet.port.onmessage = (e) => {
      if (!st.ws || st.ws.readyState !== 1 || !st.liveReady || st.muted) return;
      if (st.ws.bufferedAmount > 512 * 1024) return;
      try {
        st.ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64FromBuf(e.data), mimeType: 'audio/pcm;rate=16000' } } }));
      } catch (_) {}
    };
    st.playCtx = new AudioContext({ sampleRate: 24000 });
    st.playCtx.onstatechange = () => { if (st.inCall && st.playCtx && st.playCtx.state === 'suspended') { try { st.playCtx.resume(); } catch (_) {} } };
    st.capCtx.onstatechange = () => { if (st.inCall && st.capCtx && st.capCtx.state === 'suspended') { try { st.capCtx.resume(); } catch (_) {} } };
    st.playAnalyser = st.playCtx.createAnalyser(); st.playAnalyser.fftSize = 512;
    st.playAnalyser.connect(st.playCtx.destination);
    await st.capCtx.resume(); await st.playCtx.resume();
  }

  function playPcm(b64, rate = 24000) {
    if (!st.playCtx || st.playCtx.state === 'closed') return;
    if (st.playCtx.state === 'suspended') { try { st.playCtx.resume(); } catch (_) {} }
    const i16 = new Int16Array(bufFromB64(b64));
    const f32 = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
    const ab = st.playCtx.createBuffer(1, f32.length, rate);
    ab.copyToChannel(f32, 0);
    const node = st.playCtx.createBufferSource();
    node.buffer = ab; node.connect(st.playAnalyser);
    const t = Math.max(st.playCtx.currentTime + 0.03, st.nextPlayAt);
    node.start(t); st.nextPlayAt = t + ab.duration;
    st.sources.add(node);
    setAiSpeaking(true);
    node.onended = () => { st.sources.delete(node); if (!st.sources.size) setAiSpeaking(false); };
  }
  function stopPlayback() {
    for (const n of st.sources) { try { n.stop(); } catch (_) {} }
    st.sources.clear(); st.nextPlayAt = 0; setAiSpeaking(false);
  }
  function setAiSpeaking(on) {
    if (st.aiSpeaking === on) return;
    st.aiSpeaking = on;
    if (st.worklet) st.worklet.port.postMessage({ gate: on && prefs.gate });
    if (st.inCall && st.mode === 'live') setStatus(on ? `🔊 ${activePersona().name}กำลังพูด… (พูดแทรกได้เลย)` : '🎧 กำลังฟัง…');
  }

  async function connectLive({ greet = null, handoffContext = '', history = null, callbackSummary = '' } = {}) {
    setStatus(st.resumeHandle ? 'กำลังต่อสายใหม่…' : 'กำลังต่อสาย…');
    const tokBody = { model: prefs.liveModel, voice: prefs.liveVoice, resumeHandle: st.resumeHandle };
    if (handoffContext) tokBody.handoffContext = String(handoffContext).slice(0, 3000);
    if (Array.isArray(history) && history.length) tokBody.history = history.slice(-12);
    if (callbackSummary) tokBody.callbackSummary = String(callbackSummary).slice(0, 800);
    const tok = await api('/api/voice/live-token', tokBody);
    st.liveReady = false;
    const ws = new WebSocket(tok.wsUrl);
    st.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ setup: tok.setup }));
    ws.onmessage = async (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
      let m; try { m = JSON.parse(raw); } catch (_) { return; }
      onLiveMessage(m, greet);
    };
    ws.onerror = () => {
      // onclose will run immediately after and trigger auto-reconnect
    };
    ws.onclose = (ev) => {
      if (st.ws !== ws) return;
      st.liveReady = false;
      if (!st.inCall || st.closingOnPurpose || st.mode !== 'live') return;
      if (st.reconnects < 8) {
        st.reconnects += 1;
        const delayMs = Math.min(5000, 700 * st.reconnects);
        addCap('sys', `สายสะดุด (${ev.code}) กำลังต่อใหม่ครั้งที่ ${st.reconnects}…`);
        setStatus(`🔄 กำลังต่อสาย Live ใหม่ (${st.reconnects}/8)…`);
        setTimeout(() => {
          if (!st.inCall || st.mode !== 'live') return;
          connectLive({
            handoffContext: buildHandoffContext(),
            history: st.history.slice(-12),
            callbackSummary: st.activeCallSummary,
          }).catch((e) => {
            if (st.reconnects >= 8) {
              toast('ต่อสาย Live ไม่ได้ — สลับเป็นโหมดฟรีให้แทนครับ: ' + e.message, 4500);
              hotSwitchMode('lite', 'Live หลุดซ้ำ สลับมาโหมดฟรีอัตโนมัติ');
            }
          });
        }, delayMs);
      } else {
        toast(`สาย Live หลุด (${ev.code}) — สลับเป็นโหมดฟรีให้ต่อเนื่องครับ`, 4500);
        hotSwitchMode('lite', 'Live หลุดเกินกำหนด');
      }
    };
  }

  function onLiveMessage(m, greet) {
    if (m.setupComplete) {
      st.liveReady = true; st.reconnects = 0;
      setStatus('🎧 กำลังฟัง… สั่งการได้เลยขอรับ');
      if (greet) st.ws.send(JSON.stringify({ realtimeInput: { text: greet } }));
      if (st.video && !st.frameTimer) st.frameTimer = setInterval(sendLiveFrame, 1000);
      return;
    }
    if (m.sessionResumptionUpdate) {
      if (m.sessionResumptionUpdate.resumable && m.sessionResumptionUpdate.newHandle) st.resumeHandle = m.sessionResumptionUpdate.newHandle;
      return;
    }
    if (m.goAway) {
      // ต่อใหม่ก่อนโดนตัด (connection ~10 นาที) ด้วย resumption handle
      const old = st.ws; st.closingOnPurpose = true;
      connectLive({
        handoffContext: buildHandoffContext(),
        history: st.history.slice(-12),
        callbackSummary: st.activeCallSummary,
      }).then(() => { st.closingOnPurpose = false; try { old.close(1000); } catch (_) {} })
        .catch(() => {
          st.closingOnPurpose = false;
          // Retry cleanly via normal reconnect instead of leaving old WS to die silently
          try { old.close(4000, 'goAway_retry'); } catch (_) {}
        });
      return;
    }
    if (m.usageMetadata) st.turnUsage = m.usageMetadata;
    if (m.toolCall) { handleLiveTools(m.toolCall.functionCalls || []); return; }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.interrupted) { stopPlayback(); st.aiCap = null; st.liveTurnHadOtherTool = false; flushLiveTurnHistory(); }
    if (sc.inputTranscription && sc.inputTranscription.text) {
      st.userCap = appendCap(st.userCap, 'user', sc.inputTranscription.text);
      st.liveUserTurnText += sc.inputTranscription.text;
      st.lastUserEndAt = Date.now();
    }
    if (sc.modelTurn && sc.modelTurn.parts) {
      for (const p of sc.modelTurn.parts) {
        if (p.inlineData && /audio\/pcm/.test(p.inlineData.mimeType || 'audio/pcm')) {
          if (st.lastUserEndAt) { $('latency').textContent = `⚡ ${((Date.now() - st.lastUserEndAt) / 1000).toFixed(1)}s`; st.lastUserEndAt = 0; }
          const rate = Number(((p.inlineData.mimeType || '').match(/rate=(\d+)/) || [])[1]) || 24000;
          playPcm(p.inlineData.data, rate);
        }
      }
    }
    if (sc.outputTranscription && sc.outputTranscription.text) {
      st.userCap = null;
      st.aiCap = appendCap(st.aiCap, 'ai', sc.outputTranscription.text);
      st.liveAiTurnText += sc.outputTranscription.text;
    }
    if (sc.turnComplete) {
      st.aiCap = null; st.userCap = null;
      // Fallback: ตรวจครั้งเดียวตอนจบเทิร์น (ข้อความครบทุก chunk แล้ว) — ถ้านายท่านสั่งวางสายแต่โมเดลไม่เรียก hangup_call
      if (!st.pendingHangup && st.inCall && st.mode === 'live' && !st.liveTurnHadOtherTool && shouldFallbackHangup(st.liveUserTurnText)) {
        armLiveHangup('สั่งด้วยเสียง (fallback)');
      }
      st.liveTurnHadOtherTool = false;
      flushLiveTurnHistory();
      if (st.turnUsage) {
        const b = bucket(st.turnUsage);
        for (const k of Object.keys(st.usage)) st.usage[k] += b[k];
        st.turnUsage = null; refreshMeter();
      }
      if (st.pendingHangup && st.inCall) {
        if (st.hangupTimer) clearTimeout(st.hangupTimer);
        const remainMs = (st.playCtx && st.sources.size)
          ? Math.max(0, Math.round((st.nextPlayAt - st.playCtx.currentTime) * 1000))
          : 0;
        st.hangupTimer = setTimeout(() => finishPendingHangup(), Math.min(4500, remainMs + 250));
      }
    }
  }
  const LIVE_HANGUP_RE = /(?:วางสาย|ตัดสาย|ปิดสาย|จบสาย|เลิกคุย|จบการสนทนา|hang\s*up|end\s*(?:the\s*)?call)/i;
  const LIVE_HANGUP_NEG_RE = /(?:อย่า(?:เพิ่ง|พึ่ง)?|ไม่ต้อง|ห้าม|ยังไม่|เดี๋ยวก่อน|ไม่ยอม|ไม่(?:ได้)?\s*(?:วางสาย|ตัดสาย|ปิดสาย|จบสาย)|(?:วางสาย|ตัดสาย|ปิดสาย|จบสาย)\s*(?:ไม่|พัง|เสีย)|ทำไม|เพราะอะไร|ปัญหา|ระบบ\s*(?:วางสาย|ตัดสาย|ปิดสาย)|(?:แก้|แก้ไข|เพิ่ม|สร้าง|ปรับปรุง|พัฒนา|ตรวจ|เช็ก|ทดสอบ).*(?:วางสาย|ตัดสาย|ปิดสาย|hang\s*up)|don'?t\s+hang|can'?t\s+hang|won'?t\s+hang)/i;
  function shouldFallbackHangup(text) {
    const t = String(text || '').trim();
    return !!t && LIVE_HANGUP_RE.test(t) && !LIVE_HANGUP_NEG_RE.test(t);
  }
  function clearPendingHangup() {
    if (st.hangupTimer) { clearTimeout(st.hangupTimer); st.hangupTimer = null; }
    st.pendingHangup = null;
  }
  function finishPendingHangup() {
    if (!st.pendingHangup || !st.inCall) return;
    clearPendingHangup();
    hangup();
  }
  function armLiveHangup(reason = '') {
    clearPendingHangup();
    st.pendingHangup = { reason, armedAt: Date.now() };
    addCap('sys', '📴 กำลังวางสายตามคำสั่ง…');
    st.hangupTimer = setTimeout(() => finishPendingHangup(), 4500);
  }
  function bucket(meta) {
    const out = { textIn: 0, audioIn: 0, videoIn: 0, textOut: 0, audioOut: 0 };
    const inD = meta.promptTokensDetails || [];
    if (inD.length) for (const d of inD) out[d.modality === 'AUDIO' ? 'audioIn' : (d.modality === 'IMAGE' || d.modality === 'VIDEO') ? 'videoIn' : 'textIn'] += d.tokenCount || 0;
    else out.textIn += meta.promptTokenCount || 0;
    const outD = meta.responseTokensDetails || [];
    if (outD.length) for (const d of outD) out[d.modality === 'AUDIO' ? 'audioOut' : 'textOut'] += d.tokenCount || 0;
    else out.textOut += meta.responseTokenCount || 0;
    out.textOut += meta.thoughtsTokenCount || 0;
    out.textIn += meta.toolUsePromptTokenCount || 0;
    return out;
  }
  function sendLiveFrame() {
    if (!st.ws || st.ws.readyState !== 1 || !st.liveReady) return;
    const url = grabFrame(768, 0.55);
    if (url) st.ws.send(JSON.stringify({ realtimeInput: { video: { data: url.split(',')[1], mimeType: 'image/jpeg' } } }));
  }
  async function handleLiveTools(calls) {
    const responses = [];
    let pendingSwitch = null;
    let pendingPersona = null;
    let pendingHangup = null;
    for (const c of calls) {
      if (c.name !== 'hangup_call') { st.liveTurnHadOtherTool = true; clearPendingHangup(); }
      addCap('sys', `🛠️ ${toolLabel(c.name)}…`);
      let result;
      try {
        const body = {
          name: c.name,
          args: c.args || {},
          mode: 'live',
          callSessionId: st.callSessionId,
          rawUserText: st.liveUserTurnText || '',
        };
        if (c.name === 'run_lab_task' && st.video) body.image = grabFrame(1280, 0.75);
        if (c.name === 'request_screen_share') askScreenShare();
        result = (await api('/api/voice/tool', body)).result;
      } catch (err) { result = { error: err.message }; }
      if (c.name === 'run_lab_task' && result && result.ok) { addCap('sys', `📋 ส่งงานเข้าแชทแล้ว: ${result.title}`); pollTasks(); }
      if ((c.name === 'schedule_call' || c.name === 'cancel_scheduled_call') && result && result.ok) {
        addCap('sys', `⏰ ${result.message || 'อัปเดตเวลาโทรปลุกแล้ว'}`); pollTasks();
      } else if (c.name === 'schedule_call' && result && result.duplicate) {
        addCap('sys', `⚠️ ${result.error || 'เวลาโทรปลุกซ้ำกัน'}`);
        toast(result.error || 'มีรายการโทรปลุกในเวลานี้อยู่แล้วครับ', 4500);
      }
      if (c.name === 'switch_call_mode' && result && result.ok && result.switched && (result.target_mode === 'live' || result.target_mode === 'lite')) {
        pendingSwitch = { target: result.target_mode, reason: (c.args && c.args.reason) || 'สั่งด้วยเสียง' };
      }
      if (c.name === 'switch_persona' && result && result.ok && result.switched && result.persona) {
        pendingPersona = result.persona;
      }
      if (c.name === 'hangup_call' && result && result.ok && result.hangup !== false) {
        pendingHangup = { reason: result.reason || (c.args && c.args.reason) || 'สั่งด้วยเสียง' };
      }
      responses.push({ id: c.id, name: c.name, response: { result } });
    }
    if (st.ws && st.ws.readyState === 1) st.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
    if (pendingHangup && st.inCall && st.mode === 'live') {
      armLiveHangup(pendingHangup.reason);
      return;
    }
    if (pendingPersona && st.inCall && st.mode === 'live') {
      setTimeout(() => {
        if (st.inCall && st.mode === 'live') {
          hotSwitchPersona(pendingPersona, 'สั่งด้วยเสียง', { alreadySwitched: true });
        }
      }, 280);
      return;
    }
    if (pendingSwitch && pendingSwitch.target !== st.mode) {
      setTimeout(() => {
        if (st.inCall && st.mode === 'live' && pendingSwitch.target !== st.mode) {
          hotSwitchMode(pendingSwitch.target, pendingSwitch.reason);
        }
      }, 350);
    }
  }
  const toolLabel = (n) => ({
    get_lab_status: 'ดูสถานะเซิร์ฟเวอร์',
    get_energy: 'อ่านมิเตอร์ไฟ',
    get_health_summary: 'เช็คสุขภาพและมือถือ',
    check_emails: 'ค้นหาอีเมล Gmail',
    check_services: 'ตรวจบริการ/STT/Docker',
    search_notes: 'ค้นหาโน้ตและความจำ',
    schedule_call: 'ตั้งเวลาโทรปลุก',
    list_scheduled_calls: 'ดูรายการโทรปลุก',
    cancel_scheduled_call: 'ยกเลิกโทรปลุก',
    switch_call_mode: 'สลับโหมดสาย',
    switch_persona: 'สลับตัวตนผู้ช่วย',
    list_personas: 'ดูรายชื่อตัวตนผู้ช่วย',
    hangup_call: 'วางสายโทรศัพท์',
    open_app_page: 'เปิดหน้าในแอป',
    run_lab_task: 'ส่งคำสั่งตรงเข้าห้องแชท AI',
    check_tasks: 'เช็คความคืบหน้างาน',
    cancel_task: 'ยกเลิกงาน',
  }[n] || n);

  async function startLive(greet, liveOpts = {}) {
    await setupLiveAudio();
    await connectLive({ greet, ...liveOpts });
  }
  function stopLive() {
    st.closingOnPurpose = true;
    try { if (st.ws) st.ws.close(1000); } catch (_) {}
    st.ws = null; st.liveReady = false;
    stopPlayback();
    for (const c of [st.capCtx, st.playCtx]) { try { c && c.close(); } catch (_) {} }
    st.capCtx = st.playCtx = st.worklet = st.playAnalyser = st.micAnalyser = null;
    st.resumeHandle = null; st.closingOnPurpose = false;
  }

  // ══ LITE (FREE) MODE ══════════════════════════════════════════════════
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const IS_ANDROID = /Android/i.test(navigator.userAgent || '');
  const WHISPER_HALLUCINATION_RE = /^(?:ขอบคุณ(?:ครับ|ค่ะ)?ที่รับชม|โปรดกดติดตาม|กดติดตาม|อย่าลืมกด(?:ไลค์|ติดตาม)|subtitles?\s+by|thank you for watching|thanks for watching)[.\s!…]*$/i;

  function effectiveLiteStt() {
    if (prefs.liteStt === 'whisper') return 'whisper';
    if (prefs.liteStt === 'webspeech') return SR ? 'webspeech' : 'whisper';
    return (SR && !st.forceWhisper) ? 'webspeech' : 'whisper';
  }

  async function ensureVadMic() {
    const mic = await getMic();
    if (st.muted) mic.getAudioTracks().forEach((t) => { t.enabled = false; });
    if (!st.capCtx || st.capCtx.state === 'closed') {
      st.capCtx = new AudioContext();
      st.micAnalyser = st.capCtx.createAnalyser();
      st.micAnalyser.fftSize = 512;
      st.capCtx.createMediaStreamSource(mic).connect(st.micAnalyser);
    }
    if (st.capCtx.state === 'suspended') {
      try { await st.capCtx.resume(); } catch (_) {}
    }
    return mic;
  }

  function clearListenTimers() {
    clearTimeout(st.listenTimer); st.listenTimer = null;
    clearTimeout(st.commitTimer); st.commitTimer = null;
  }

  function abortLiteNet() {
    if (st.liteAbort) { try { st.liteAbort.abort(); } catch (_) {} st.liteAbort = null; }
  }

  async function startLite(greet, { preserveHistory = false, speakText = null } = {}) {
    if (!preserveHistory) st.history = [];
    st.pendingAnnounce = [];
    st.srFails = 0;
    st.forceWhisper = false;
    // ห้ามเปิด getUserMedia ค้างไว้ตอนใช้ Web Speech (บน Android Chrome จะชน AudioRecord จนฟังแป๊บเดียวแล้วตัด!)
    if (effectiveLiteStt() === 'whisper') {
      await ensureVadMic();
    } else {
      releaseMic();
    }
    if (speakText) {
      addCap('ai', speakText);
      speakLite(speakText);
    } else if (greet) await liteTurn(greet, { system: true });
    else {
      const hello = activePersona().greetingCall || 'สวัสดีขอรับ นายท่าน มีสิ่งใดให้บ่าววาฮิดรับใช้ครับ';
      addCap('ai', hello);
      speakLite(hello);
    }
  }

  function stopLite() {
    st.liteGen++;
    clearListenTimers();
    abortLiteNet();
    stopListening();
    stopVad();
    stopSpeaking();
    st.thinking = false;
    st.pendingAnnounce = [];
    releaseMic();
  }

  function switchToWhisperFallback(reason) {
    if (st.forceWhisper) return;
    st.forceWhisper = true;
    stopListening();
    addCap('sys', `🎙️ สลับเป็น Typhoon ASR (ไทย) อัตโนมัติ${reason ? ` (${reason})` : ''}`);
    toast('สลับเป็น Typhoon ASR (ไทย) อัตโนมัติ', 3000);
    if (st.inCall && st.mode === 'lite' && !st.muted && !st.speaking && !st.thinking) {
      startVad();
    }
  }

  function listen() {
    clearListenTimers();
    if (!st.inCall || st.mode !== 'lite' || st.muted || st.speaking || st.thinking) return;
    if (effectiveLiteStt() === 'whisper') return startVad();
    if (st.recActive) return;

    // ปล่อย getUserMedia ออกก่อนเริ่ม Web Speech กันชนไมค์บนมือถือ
    if (st.micStream) releaseMic();

    const myGen = ++st.recGen;
    const liteGen = st.liteGen;
    const rec = new SR();
    rec.lang = 'th-TH';
    rec.interimResults = true;
    // Desktop: continuous=true + silence timer (ไม่ตัดกลางประโยค)
    // Android: continuous=false (เลี่ยงบั๊ก Chrome Android ทำคำซ้ำ) + เก็บ interim ไว้ไม่ให้หายเมื่อตัดก่อน isFinal
    rec.continuous = !IS_ANDROID;
    rec.maxAlternatives = 1;

    let interimEl = null;
    let finalText = '';
    let lastInterim = '';
    let lastError = null;
    let committed = false;
    const startedAt = Date.now();

    const commitNow = () => {
      if (committed || myGen !== st.recGen || liteGen !== st.liteGen) return;
      const text = (finalText + (finalText && lastInterim ? ' ' : '') + lastInterim).trim();
      if (!text) return;
      committed = true;
      clearListenTimers();
      st.commitSpeechNow = null;
      st.hearingSpeech = false;
      if (interimEl) { interimEl.remove(); interimEl = null; }
      try { rec.onend = null; rec.onerror = null; rec.stop(); } catch (_) {}
      st.rec = null; st.recActive = false;
      st.srFails = 0;
      liteTurn(text);
    };

    const scheduleCommit = (ms) => {
      clearTimeout(st.commitTimer);
      st.commitTimer = setTimeout(() => {
        if (myGen !== st.recGen || liteGen !== st.liteGen) return;
        commitNow();
      }, ms);
    };

    rec.onstart = () => {
      if (myGen !== st.recGen) return;
      st.recActive = true;
      st.hearingSpeech = false;
      st.commitSpeechNow = commitNow;
      setStatus('🎧 กำลังฟัง… สั่งการได้เลยขอรับ');
    };

    rec.onresult = (e) => {
      if (myGen !== st.recGen || liteGen !== st.liteGen || committed) return;
      let fin = '';
      let intr = '';
      for (let i = 0; i < e.results.length; i++) {
        const seg = (e.results[i][0] && e.results[i][0].transcript) || '';
        if (e.results[i].isFinal) fin += seg;
        else intr += seg;
      }
      finalText = fin.trim();
      lastInterim = intr.trim();
      const preview = (finalText + (finalText && lastInterim ? ' ' : '') + lastInterim).trim();
      if (preview) {
        st.hearingSpeech = true;
        if (!interimEl) interimEl = addCap('user', '', { interim: true });
        interimEl.textContent = preview;
        setStatus(IS_ANDROID ? '🎙️ กำลังรับเสียง…' : '🎙️ กำลังรับเสียง… (หยุดพูด 1.5 วิ หรือแตะวงกลมเพื่อส่ง)');
        if (!IS_ANDROID) {
          scheduleCommit(lastInterim ? 1600 : 1100);
        }
      }
    };

    rec.onerror = (e) => {
      if (myGen !== st.recGen) return;
      lastError = e && e.error ? e.error : 'unknown';
      if (lastError === 'not-allowed') {
        toast('ไม่ได้รับสิทธิ์ไมค์ กรุณาอนุญาตไมโครโฟนในเบราว์เซอร์', 5000);
        setStatus('🚫 ไม่ได้รับสิทธิ์ไมโครโฟน');
      }
    };

    rec.onend = () => {
      if (myGen !== st.recGen) return;
      clearListenTimers();
      st.recActive = false;
      st.rec = null;
      st.hearingSpeech = false;
      st.commitSpeechNow = null;
      if (interimEl) { interimEl.remove(); interimEl = null; }
      if (committed || liteGen !== st.liteGen || !st.inCall || st.mode !== 'lite' || st.muted || st.speaking || st.thinking) return;

      const spoken = (finalText + (finalText && lastInterim ? ' ' : '') + lastInterim).trim();
      if (spoken) {
        st.srFails = 0;
        liteTurn(spoken);
        return;
      }

      if (lastError === 'not-allowed') return;

      const fatalSr = lastError === 'audio-capture' || lastError === 'network' || lastError === 'service-not-allowed' || lastError === 'language-not-supported';
      const elapsed = Date.now() - startedAt;
      if (fatalSr) {
        if (prefs.liteStt !== 'webspeech') return switchToWhisperFallback(lastError);
        st.srFails += 1;
        toast(`Web Speech มีปัญหา (${lastError}) — แนะนำสลับเป็น Typhoon ASR ในตั้งค่า`, 4500);
        if (st.srFails >= 2) { setStatus(`⚠️ Web Speech ใช้งานไม่ได้ (${lastError})`); return; }
      } else if (lastError === 'no-speech' && elapsed >= 2000) {
        // เงียบปกติจนหมดรอบ ไม่นับเป็นความล้มเหลว
        st.srFails = 0;
      } else if (elapsed < 1200) {
        // ตัดเร็วผิดปกติ (เช่น ไมค์ชนหรือบริการบนเครื่องปิดเองทันที)
        st.srFails += 1;
        if (st.srFails >= 3) {
          if (prefs.liteStt !== 'webspeech') return switchToWhisperFallback('Web Speech ตัดเองซ้ำๆ');
          toast('Web Speech ตัดเองซ้ำๆ — แนะนำเปลี่ยนระบบฟังเสียงเป็น Typhoon ASR ในตั้งค่า ⚙️', 5500);
          setStatus('⚠️ Web Speech ตัดเองซ้ำๆ (เปลี่ยนเป็น Typhoon ASR ในตั้งค่า ⚙️)');
          return;
        }
      }

      const delay = Math.min(1500, 400 + st.srFails * 350);
      st.listenTimer = setTimeout(() => {
        if (liteGen === st.liteGen) listen();
      }, delay);
    };

    st.rec = rec;
    try {
      rec.start();
    } catch (err) {
      st.rec = null;
      st.recActive = false;
      st.srFails += 1;
      if (st.srFails >= 2 && prefs.liteStt !== 'webspeech') {
        switchToWhisperFallback(err && err.name ? err.name : 'start-failed');
      } else {
        st.listenTimer = setTimeout(() => { if (liteGen === st.liteGen) listen(); }, 500);
      }
    }
  }

  function stopListening() {
    st.recGen++;
    clearListenTimers();
    st.commitSpeechNow = null;
    st.hearingSpeech = false;
    if (st.rec) {
      try { st.rec.onend = null; st.rec.onerror = null; st.rec.onresult = null; st.rec.abort(); } catch (_) {}
    }
    st.rec = null;
    st.recActive = false;
  }

  // Whisper Local VAD: อัดเสียงตามระดับเสียง (ปรับฐานเสียงรบกวนอัตโนมัติ) → /api/stt/transcribe
  let vad = null;
  function pickRecorderMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    return ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
      .find((m) => MediaRecorder.isTypeSupported(m)) || '';
  }

  function commitVadNow() {
    if (!vad || !vad.rec || vad.stopping) return false;
    if (vad.rec.state === 'recording') {
      vad.stopping = true;
      try { vad.rec.stop(); } catch (_) { vad.stopping = false; }
      return true;
    }
    return false;
  }

  async function startVad() {
    if (vad || !st.inCall || st.mode !== 'lite' || st.muted || st.speaking || st.thinking) return;
    const gen = st.liteGen;
    try {
      await ensureVadMic();
    } catch (err) {
      if (gen !== st.liteGen) return;
      toast('เปิดไมค์ไม่ได้: ' + (err && err.message || err), 5000);
      setStatus('🚫 เปิดไมโครโฟนไม่ได้');
      return;
    }
    if (gen !== st.liteGen || !st.inCall || st.mode !== 'lite' || st.muted || st.speaking || st.thinking || !st.micStream) return;
    if (!window.MediaRecorder) {
      toast('เบราว์เซอร์นี้ไม่รองรับการอัดเสียง (MediaRecorder)', 5000);
      setStatus('⚠️ ไม่รองรับการอัดเสียง');
      return;
    }

    const buf = new Uint8Array(512);
    const mimeType = pickRecorderMime();
    const myVad = {
      rec: null, chunks: [], voiceAt: 0, startAt: 0, timer: null,
      stopping: false, noiseFloor: 0.012, samples: 0,
    };
    vad = myVad;
    setStatus('🎧 กำลังฟัง (Typhoon ASR ไทย)… สั่งการได้เลยขอรับ');

    myVad.timer = setInterval(() => {
      if (vad !== myVad || !st.micAnalyser || myVad.stopping) return;
      st.micAnalyser.getByteTimeDomainData(buf);
      let s = 0;
      for (let i = 0; i < buf.length; i++) { const d = (buf[i] - 128) / 128; s += d * d; }
      const rms = Math.sqrt(s / buf.length);
      const now = Date.now();

      // ปรับฐานเสียงรบกวนอัตโนมัติขณะยังไม่เริ่มอัด
      if (!myVad.rec) {
        myVad.samples++;
        const alpha = myVad.samples < 15 ? 0.25 : 0.05;
        myVad.noiseFloor = myVad.noiseFloor * (1 - alpha) + Math.min(rms, 0.05) * alpha;
      }

      const startThr = Math.max(0.018, Math.min(0.055, myVad.noiseFloor * 2.3 + 0.007));
      const holdThr = startThr * 0.65;

      if (!myVad.rec) {
        if (rms > startThr) {
          myVad.chunks = [];
          myVad.startAt = now;
          myVad.voiceAt = now;
          st.hearingSpeech = true;
          let rec;
          try {
            rec = mimeType ? new MediaRecorder(st.micStream, { mimeType }) : new MediaRecorder(st.micStream);
          } catch (_) {
            rec = new MediaRecorder(st.micStream);
          }
          myVad.rec = rec;
          setStatus('🎙️ กำลังรับเสียง (Typhoon ASR)… หยุดพูด 1.5 วิ หรือแตะวงกลมเพื่อส่ง');
          rec.ondataavailable = (e) => { if (e.data && e.data.size && vad === myVad) myVad.chunks.push(e.data); };
          rec.onstop = async () => {
            if (vad !== myVad) return;
            const chunks = myVad.chunks.slice();
            const dur = myVad.voiceAt - myVad.startAt;
            const recMime = rec.mimeType || mimeType || 'audio/webm';
            myVad.rec = null;
            myVad.stopping = false;
            myVad.chunks = [];
            st.hearingSpeech = false;
            const blob = new Blob(chunks, { type: recMime });
            if (dur < 250 || blob.size < 1200) {
              setStatus('🎧 กำลังฟัง (Typhoon ASR ไทย)… สั่งการได้เลยขอรับ');
              return;
            }
            stopVad();
            if (gen !== st.liteGen || !st.inCall || st.muted) return;
            st.thinking = true;
            setStatus('📝 กำลังถอดเสียงด้วย Typhoon ASR…');
            abortLiteNet();
            const ac = new AbortController();
            st.liteAbort = ac;
            try {
              const r = await fetch('/api/stt/transcribe?lang=th', {
                method: 'POST',
                headers: { 'content-type': blob.type || 'audio/webm' },
                body: blob,
                signal: ac.signal,
              });
              if (r.status === 401 || (r.redirected && /\/login/.test(r.url))) {
                location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search);
                return;
              }
              const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
              if (gen !== st.liteGen) return;
              st.thinking = false;
              if (!r.ok || j.ok === false) {
                addCap('sys', '⚠️ ถอดเสียงไม่สำเร็จ: ' + (j.error || `HTTP ${r.status}`));
                st.listenTimer = setTimeout(() => { if (gen === st.liteGen) listen(); }, 600);
                return;
              }
              const txt = String(j.text || '').trim();
              if (txt && !(dur < 700 && WHISPER_HALLUCINATION_RE.test(txt))) {
                liteTurn(txt);
              } else {
                listen();
              }
            } catch (err) {
              if (gen !== st.liteGen) return;
              st.thinking = false;
              if (!err || err.name !== 'AbortError') {
                addCap('sys', '⚠️ เชื่อมต่อ Typhoon ASR ไม่สำเร็จ: ' + (err && err.message || 'error'));
              }
              st.listenTimer = setTimeout(() => { if (gen === st.liteGen) listen(); }, 600);
            } finally {
              if (st.liteAbort === ac) st.liteAbort = null;
            }
          };
          rec.start(250);
        }
      } else {
        if (rms > holdThr) {
          myVad.voiceAt = now;
        } else if (now - myVad.voiceAt > 1050) {
          commitVadNow();
        }
        if (now - myVad.startAt > 25000) {
          commitVadNow();
        }
      }
    }, 60);
  }

  function stopVad() {
    if (!vad) return;
    const cur = vad;
    vad = null;
    st.hearingSpeech = false;
    clearInterval(cur.timer);
    if (cur.rec && cur.rec.state !== 'inactive') {
      cur.rec.onstop = null;
      cur.rec.ondataavailable = null;
      try { cur.rec.stop(); } catch (_) {}
    }
  }

  // สมอง agy (helium/hydrogen) — เปิดโปรเซสล่วงหน้าตอนรับสายให้เทิร์นแรกเร็วขึ้น
  function isAgyBrain() { return String(prefs.liteModel || '').startsWith('agy:'); }
  function warmAgyBrain() {
    if (!isAgyBrain() || !st.callSessionId) return;
    api('/api/voice/brain/warm', { model: prefs.liteModel, callSessionId: st.callSessionId }).catch(() => {});
  }
  // บอกตามจริงว่าใครตอบ: Helium คุยเอง หรือส่งให้ flash-lite ดึงข้อมูลจริงด้วยเครื่องมือ (Helium ไม่มีเครื่องมือในตัว)
  const brainName = (m) => { const x = String(m || '').replace(/^agy:/, ''); return /helium/.test(x) ? 'Helium' : /hydrogen/.test(x) ? 'Hydrogen' : x.replace(/^gemini-/, ''); };
  function brainLabel(j) {
    const b = j.brain;
    if (!b) return j.model ? ` · ${brainName(j.model)}` : '';
    if (b.engine === 'agy') return ` · 🧠 ${brainName(b.model)}${b.cold ? ' (เพิ่งเปิด)' : ''}`;
    const tools = (j.tools || []).map((t) => toolLabel(t.name)).filter(Boolean);
    const why = {
      tool: tools.length ? `🛠️ ${tools.slice(0, 2).join(', ')}` : '🛠️ เครื่องมือ',
      image: '👁️ ดูภาพ', hangup: '📴 วางสาย', warming: `${brainName(b.requested)} กำลังอุ่นเครื่อง`,
      busy: `${brainName(b.requested)} ยังคิดเทิร์นก่อน`, 'agy-cooldown': `${brainName(b.requested)} พักชั่วคราว`,
    }[b.reason] || (String(b.reason || '').startsWith('agy-error') ? `${brainName(b.requested)} ขัดข้อง` : '');
    return ` · ${why ? why + ' → ' : ''}${brainName(b.model || 'flash-lite')}`;
  }

  async function liteTurn(text, { system = false } = {}) {
    const gen = st.liteGen;
    stopListening(); stopVad();
    if (!system) addCap('user', text);
    st.thinking = true; setStatus('💭 กำลังคิด…');
    const t0 = performance.now();
    abortLiteNet();
    const ac = new AbortController();
    st.liteAbort = ac;
    try {
      const body = { text, history: st.history, model: prefs.liteModel, callSessionId: st.callSessionId, source: 'web' };
      if (st.video) { body.image = grabShot(); if (st.videoKind === 'screen') body.screenShare = true; }
      const j = await api('/api/voice/brain', body, { signal: ac.signal });
      if (gen !== st.liteGen) return;
      st.thinking = false;
      $('latency').textContent = `⚡ ${((performance.now() - t0) / 1000).toFixed(1)}s${brainLabel(j)}`;
      for (const t of j.tools || []) {
        addCap('sys', `🛠️ ${toolLabel(t.name)}${t.name === 'run_lab_task' && t.result && t.result.ok ? ': ' + t.result.title : ''}`);
        if (t.name === 'schedule_call' && t.result && t.result.duplicate) {
          addCap('sys', `⚠️ ${t.result.error || 'เวลาโทรปลุกซ้ำกัน'}`);
          toast(t.result.error || 'มีรายการโทรปลุกในเวลานี้อยู่แล้วครับ', 4500);
        }
        if (t.name === 'run_lab_task' || t.name === 'schedule_call' || t.name === 'cancel_scheduled_call') pollTasks();
        if (t.name === 'request_screen_share') askScreenShare();
      }
      st.costThb += j.costThb || 0; refreshMeter();
      st.history.push({ role: 'user', text: system ? `(ระบบ) ${text}` : text }, { role: 'model', text: j.reply });
      st.history = st.history.slice(-16);
      addCap('ai', j.reply);
      const shouldHangup = !!(j.hangup || (Array.isArray(j.tools) && j.tools.some((t) => t && t.name === 'hangup_call' && t.result && t.result.hangup !== false)));
      if (j.switchPersona && j.switchPersona.id) {
        applyPersonaUI(j.switchPersona, { syncVoice: true });
        try { if (personaBc) personaBc.postMessage({ type: 'persona-changed', persona: j.switchPersona }); } catch (_) {}
        addCap('sys', `🎭 สลับตัวตนเป็น ${j.switchPersona.emoji || ''} ${j.switchPersona.name} แล้ว`);
      }
      if (shouldHangup && st.inCall) {
        addCap('sys', '📴 กำลังวางสายตามคำสั่ง…');
        speakLite(j.reply, { onDone: () => { if (st.inCall) hangup(); } });
        return;
      }
      if ((j.switchMode === 'live' || j.switchMode === 'lite') && j.switchMode !== st.mode && st.inCall) {
        hotSwitchMode(j.switchMode, 'สั่งด้วยเสียง');
        return;
      }
      speakLite(j.reply);
    } catch (err) {
      if (gen !== st.liteGen) return;
      st.thinking = false;
      if (err && err.name === 'AbortError') return;
      addCap('sys', '⚠️ ' + err.message);
      speakLite('ขออภัยขอรับ นายท่าน ระบบขัดข้องชั่วคราว รบกวนสั่งอีกครั้งนะครับ');
    } finally {
      if (st.liteAbort === ac) st.liteAbort = null;
    }
  }

  // แบ่งประโยคแล้วเตรียมเสียงประโยคถัดไประหว่างเล่นประโยคปัจจุบัน
  function splitSentences(text) {
    const clean = String(text).replace(/[*_`#>|]/g, '').replace(/https?:\/\/\S+/g, '').trim();
    const parts = clean.split(/(?<=[.!?。…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const p of parts) {
      if (out.length && out[out.length - 1].length + p.length < 110) out[out.length - 1] += ' ' + p;
      else out.push(p);
    }
    return out;
  }
  function speakLite(text, { onDone } = {}) {
    stopListening(); stopVad();
    const gen = st.liteGen;
    const items = splitSentences(text).map((s) => ({ text: s, audio: null }));
    if (!items.length) {
      if (typeof onDone === 'function') { onDone(); return; }
      return listen();
    }
    st.speaking = true; setStatus(`🔊 ${activePersona().name}กำลังพูด… (แตะวงกลมเพื่อพูดแทรก)`);
    const useDevice = prefs.liteVoice === 'device';
    const spd = Math.max(0.75, Math.min(1.6, Number(prefs.liteSpeed) || 1.0));
    const fetchAudio = (it) => it.audio || (it.audio = fetch('/api/tts', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: it.text, voice: prefs.liteVoice, speed: spd }),
    }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('tts ' + r.status)))));
    const playNext = async (i) => {
      if (gen !== st.liteGen || !st.speaking) return;
      if (i >= items.length) {
        st.speaking = false;
        if (typeof onDone === 'function') {
          onDone();
          return;
        }
        if (st.pendingAnnounce.length) {
          const nextMsg = st.pendingAnnounce.shift();
          return speakLite(nextMsg);
        }
        // รอเสียงก้องจากลำโพงจางลง ~220ms ก่อนเปิดไมค์ฟังต่อ
        setStatus(st.muted ? '🔇 ปิดไมค์อยู่' : '🎧 พร้อมฟัง…');
        st.listenTimer = setTimeout(() => { if (gen === st.liteGen) listen(); }, 220);
        return;
      }
      if (!useDevice && items[i + 1]) fetchAudio(items[i + 1]).catch(() => {});
      try {
        if (useDevice) await speakDevice(items[i].text);
        else {
          const blob = await fetchAudio(items[i]);
          if (gen !== st.liteGen || !st.speaking) return;
          await playBlob(blob);
        }
      } catch (_) {
        if (gen !== st.liteGen || !st.speaking) return;
        try { await speakDevice(items[i].text); } catch (_) {}
      }
      playNext(i + 1);
    };
    playNext(0);
  }
  function playBlob(blob) {
    return new Promise((resolve, reject) => {
      if (!blob || blob.size < 100) return reject(new Error('empty audio'));
      const a = st.audioEl || (st.audioEl = new Audio());
      a.muted = false;
      const url = URL.createObjectURL(blob);
      let done = false;
      const finish = (ok, err) => {
        if (done) return;
        done = true;
        a.onended = null;
        a.onerror = null;
        if (st.stopAudio === cancel) st.stopAudio = null;
        URL.revokeObjectURL(url);
        if (ok) resolve(); else reject(err || new Error('audio playback failed'));
      };
      const cancel = () => {
        try { a.pause(); } catch (_) {}
        finish(true);
      };
      st.stopAudio = cancel;
      a.onended = () => finish(true);
      a.onerror = () => finish(false, new Error('audio decode error'));
      a.src = url;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch((err) => finish(false, err));
    });
  }
  function speakDevice(text) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve();
      let done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(guard); resolve(); };
      const guard = setTimeout(finish, Math.max(8000, String(text || '').length * 180));
      try { speechSynthesis.cancel(); } catch (_) {}
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'th-TH'; u.rate = Math.max(0.8, Math.min(1.6, 1.18 * (Number(prefs.liteSpeed) || 1.0)));
      const v = speechSynthesis.getVoices().find((x) => /th/i.test(x.lang));
      if (v) u.voice = v;
      u.onend = u.onerror = finish;
      try { speechSynthesis.speak(u); } catch (_) { finish(); }
    });
  }
  function stopSpeaking() {
    st.speaking = false;
    if (st.stopAudio) { const fn = st.stopAudio; st.stopAudio = null; fn(); }
    else if (st.audioEl) { try { st.audioEl.pause(); } catch (_) {} }
    try { speechSynthesis.cancel(); } catch (_) {}
  }

  function applyModeClasses(mode) {
    const prevMode = prefs.mode;
    st.mode = prefs.mode = mode; savePrefs();
    document.body.classList.toggle('mode-lite', mode === 'lite');
    document.body.classList.toggle('mode-live', mode === 'live');
    $('modeSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    return prevMode;
  }

  async function hotSwitchMode(targetMode, reason = '') {
    if (targetMode !== 'live' && targetMode !== 'lite') return;
    if (!st.inCall) return setMode(targetMode);
    if (st.switchingMode || targetMode === st.mode) return;
    st.switchingMode = true;
    const prevMode = st.mode;
    $('modeSeg').querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      if (prevMode === 'live') flushLiveTurnHistory();
      const historySnapshot = st.history.slice(-12);
      const handoffContext = buildHandoffContext(historySnapshot);

      if (targetMode === 'lite') {
        setStatus('🔄 กำลังสลับเป็นโหมดประหยัด (Lite)…');
        reportAndResetLiveUsage();
        stopLive();
        clearInterval(st.frameTimer); st.frameTimer = null;
        unlockAudio();
        applyModeClasses('lite');
        addCap('sys', `🔄 สลับเป็นโหมดประหยัด (Lite)${reason ? ` · ${reason}` : ''}`);
        st.history = historySnapshot;
        st.liteGen++;
        await startLite(null, {
          preserveHistory: true,
          speakText: 'สลับกลับมาโหมดประหยัดเรียบร้อยแล้วขอรับ นายท่าน สนทนาต่อได้เลยครับ',
        });
      } else {
        setStatus('🔄 กำลังสลับเป็นโหมด Live (คุยสด)…');
        stopLite();
        st.usage = { textIn: 0, audioIn: 0, videoIn: 0, textOut: 0, audioOut: 0 };
        st.turnUsage = null;
        st.liveSegmentStartedAt = Date.now();
        applyModeClasses('live');
        addCap('sys', `🔄 สลับเป็นโหมด Live (คุยสด)${reason ? ` · ${reason}` : ''}`);
        await startLive('[ระบบ] เพิ่งสลับจากโหมดประหยัด (Lite) มาเป็นโหมด Live กลางสายแล้ว ให้ตอบรับสั้นๆ แบบพ่อบ้านชายว่าพร้อมคุยสดต่อเนื่องจากเรื่องเดิมครับ', {
          handoffContext,
          history: historySnapshot,
          callbackSummary: st.activeCallSummary,
        });
      }
      refreshMeter();
    } catch (err) {
      toast(`สลับโหมดเป็น ${targetMode} ไม่สำเร็จ: ${err.message}`, 5000);
      addCap('sys', `⚠️ สลับโหมดไม่สำเร็จ: ${err.message}`);
      if (st.inCall) {
        if (targetMode === 'live') {
          stopLive();
          st.liveSegmentStartedAt = 0;
          applyModeClasses('lite');
          st.history = st.history.slice(-16);
          st.liteGen++;
          await startLite(null, {
            preserveHistory: true,
            speakText: 'ขออภัยขอรับ นายท่าน เปิดโหมด Live ไม่สำเร็จ บ่าวคงสายไว้ที่โหมดประหยัดให้ครับ',
          }).catch(() => {});
        } else {
          stopLite();
          applyModeClasses('live');
          st.liveSegmentStartedAt = Date.now();
          await startLive(null, {
            handoffContext: buildHandoffContext(),
            history: st.history.slice(-12),
            callbackSummary: st.activeCallSummary,
          }).catch(() => hangup());
        }
      }
    } finally {
      st.switchingMode = false;
      $('modeSeg').querySelectorAll('button').forEach((b) => { b.disabled = false; });
      refreshMeter();
    }
  }

  // ══ CALL CONTROL ══════════════════════════════════════════════════════
  async function startCall() {
    if (st.inCall) return;
    if (!navigator.mediaDevices || !window.isSecureContext) return toast('ต้องเปิดผ่าน https เพื่อใช้ไมค์');
    st.inCall = true; st.startedAt = Date.now(); st.liveSegmentStartedAt = st.mode === 'live' ? st.startedAt : 0;
    st.callSessionId = `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    warmAgyBrain();
    st.costThb = 0; st.announced = new Set(); st.liteGen++; st.switchingMode = false; clearPendingHangup();
    st.liveUserTurnText = ''; st.liveAiTurnText = ''; st.history = [];
    st.usage = { textIn: 0, audioIn: 0, videoIn: 0, textOut: 0, audioOut: 0 };
    // ปลดล็อก <audio> ภายใน user gesture ทันที กันมือถือบล็อก autoplay และรองรับสลับ live → lite กลางสาย
    unlockAudio();
    document.body.classList.add('in-call');
    $('modeSeg').querySelectorAll('button').forEach((b) => { b.disabled = false; });
    $('captions').innerHTML = '';
    wake();
    st.tickTimer = setInterval(refreshMeter, 1000);
    st.taskTimer = setInterval(pollTasks, 4000);
    let greet = null;
    const cb = params.get('callback');
    const urlSummary = (params.get('callSummary') || '').trim();
    if (urlSummary && !st.activeCallSummary) st.activeCallSummary = urlSummary;
    if (cb) {
      try {
        const j = await api(`/api/voice/tasks?id=${encodeURIComponent(cb)}`);
        const t = j.tasks && j.tasks[0];
        if (t) {
          st.announced.add(t.id);
          api('/api/voice/announced', { id: t.id }).catch(() => {});
          st.activeCallSummary = t.summary || taskSentence(t);
          greet = `[ระบบ] นายท่านรับสายที่โทรกลับเรื่องงาน — ${taskSentence(t)} ทักทายแล้วรายงานผลให้นายท่านฟังสั้นๆ`;
        }
      } catch (_) {}
    } else if (st.activeCallSummary) {
      addCap('sys', `📞 ${st.activeCallSummary}`);
      const p = activePersona();
      greet = p.id === 'aiteng'
        ? `[ระบบ] เพื่อนรับสายที่ไอ้เท่งโทรปลุก/เตือนแล้ว เรื่อง: ${st.activeCallSummary} — เปิดปากด่าปลุกหรือด่าจิกให้ตรงตามเรื่องที่ตั้งเตือนไว้แบบเพื่อนซี้ปากร้ายทันที (ห้ามสุภาพ ห้ามพูดครับ/นายท่าน) แล้วสรุปสิ่งที่ต้องทำสั้นๆ`
        : `[ระบบ] ${p.userTitle}รับสายที่${p.name}โทรหา เรื่อง: ${st.activeCallSummary} ทักทายแล้วรายงานให้ฟังสั้นๆ`;
    }
    if (cb || urlSummary || params.get('callId') || params.get('autoAnswer') || params.get('mode')) {
      history.replaceState(null, '', '/call');
    }
    try {
      if (st.mode === 'live') {
        const p = activePersona();
        const defGreet = p.id === 'aiteng'
          ? '[ระบบ] เพื่อนเพิ่งต่อสายเข้ามา ทักทายแบบไอ้เท่งเพื่อนซี้ปากร้ายกวนตีนสั้นๆ 1 ประโยค (ห้ามพูดครับ/นายท่าน)'
          : `[ระบบ] ${p.userTitle}เพิ่งต่อสายเข้ามา ทักทายตามสไตล์ของ${p.name}สั้นๆ ไม่เกินหนึ่งประโยค`;
        await startLive(greet || defGreet, {
          callbackSummary: st.activeCallSummary,
        });
      } else {
        await startLite(greet);
      }
      pollTasks();
    } catch (err) {
      toast('เริ่มสายไม่ได้: ' + err.message, 6000);
      hangup();
    }
  }

  async function hangup() {
    if (!st.inCall) return;
    if (isAgyBrain()) api('/api/voice/brain/end', { callSessionId: st.callSessionId }).catch(() => {});
    const seconds = (Date.now() - st.startedAt) / 1000;
    const mode = st.mode;
    st.inCall = false;
    st.muted = false;
    hideShareAsk();
    st.switchingMode = false;
    clearPendingHangup();
    $('btnMute').classList.remove('off'); $('btnMute').textContent = '🎙️';
    clearInterval(st.tickTimer); clearInterval(st.taskTimer);
    let usagePromise = null;
    if (mode === 'live') {
      usagePromise = reportAndResetLiveUsage();
      stopLive();
    } else {
      stopLite();
    }
    stopVideo();
    if (st.micStream) { st.micStream.getTracks().forEach((t) => t.stop()); st.micStream = null; }
    try { st.wakeLock && st.wakeLock.release(); } catch (_) {}
    document.body.classList.remove('in-call');
    $('modeSeg').querySelectorAll('button').forEach((b) => { b.disabled = false; });
    refreshMeter();
    setStatus(`วางสายแล้ว · ${fmtTime(seconds)}`);
    if (usagePromise) {
      usagePromise.then((j) => {
        if (j && j.costThb != null) setStatus(`วางสายแล้ว · ${fmtTime(seconds)} · ค่าใช้จ่าย ~฿${j.costThb}`);
        loadConfig();
      }).catch(() => loadConfig());
    } else loadConfig();
  }

  // ── wiring ────────────────────────────────────────────────────────────
  function setMode(mode) {
    if (st.inCall) return hotSwitchMode(mode, 'กดสลับโหมด');
    applyModeClasses(mode);
    if (mode === 'lite' && !SR) addCap('sys', 'เบราว์เซอร์นี้ไม่มี Web Speech — จะใช้ Typhoon ASR (ไทย) บนเซิร์ฟเวอร์แทน');
    setStatus(mode === 'live' ? 'Live: คุยต่อเนื่อง พูดแทรกได้ เห็นภาพกล้องแบบสด' : 'ฟรี: ฟังทีละประโยค ตอบด้วยเสียงไทยในเครื่อง');
  }
  $('modeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });
  $('btnCall').addEventListener('click', () => (st.inCall ? hangup() : startCall()));
  $('btnMute').addEventListener('click', () => {
    st.muted = !st.muted;
    $('btnMute').classList.toggle('off', st.muted); $('btnMute').textContent = st.muted ? '🔇' : '🎙️';
    if (st.micStream) st.micStream.getAudioTracks().forEach((t) => { t.enabled = !st.muted; });
    if (st.mode === 'lite') { if (st.muted) { stopListening(); stopVad(); } else listen(); }
    if (st.mode === 'live' && st.muted && st.ws && st.ws.readyState === 1) st.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    if (st.muted) setStatus('🔇 ปิดไมค์อยู่');
    else if (!st.speaking && !st.thinking && !st.aiSpeaking) setStatus('🎧 กำลังฟัง…');
  });
  $('btnCam').addEventListener('click', () => (st.video ? stopVideo() : startVideo('cam')));
  $('btnFlip').addEventListener('click', () => { st.facing = st.facing === 'user' ? 'environment' : 'user'; if (st.camStream) startVideo('cam'); });
  if (!canShareScreen()) document.body.classList.add('no-screen');
  function toggleScreen() {
    if (!canShareScreen()) return toast('เบราว์เซอร์มือถือแชร์จอไม่ได้ — ใช้แอป Android แทนครับ');
    if (!st.inCall) return toast('เริ่มสายก่อนแล้วค่อยแชร์จอ');
    if (st.videoKind === 'screen') { stopVideo(); addCap('sys', '🖥️ หยุดแชร์หน้าจอแล้ว'); } else startVideo('screen');
  }
  $('btnScreen').addEventListener('click', toggleScreen);
  $('shareAsk').addEventListener('click', toggleScreen);
  $('btnMore').addEventListener('click', () => { document.body.classList.toggle('typing'); if (document.body.classList.contains('typing')) $('typeInput').focus(); });
  $('typebar').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('typeInput').value.trim(); if (!t || !st.inCall) return;
    $('typeInput').value = '';
    if (st.mode === 'live' && st.ws && st.ws.readyState === 1) { addCap('user', t); st.lastUserEndAt = Date.now(); st.ws.send(JSON.stringify({ realtimeInput: { text: t } })); }
    else if (st.mode === 'lite') { st.liteGen++; abortLiteNet(); st.thinking = false; stopSpeaking(); liteTurn(t); }
  });
  // แตะวงกลม = พูดแทรก หรือส่งคำพูดทันที (โหมดฟรี)
  orb.addEventListener('click', () => {
    if (!st.inCall) return startCall();
    if (st.mode === 'lite') {
      if (st.speaking || st.thinking) { st.liteGen++; abortLiteNet(); st.thinking = false; stopSpeaking(); listen(); }
      else if (st.commitSpeechNow && st.hearingSpeech) { st.commitSpeechNow(); }
      else if (commitVadNow()) { /* ส่งคลิปเสียงเข้า Whisper ทันที */ }
    } else if (st.mode === 'live') stopPlayback();
  });

  // settings sheet
  const openSheet = () => { $('sheet').classList.add('open'); $('scrim').classList.add('open'); };
  const closeSheet = () => { $('sheet').classList.remove('open'); $('scrim').classList.remove('open'); };
  $('btnSettings').addEventListener('click', openSheet);
  $('scrim').addEventListener('click', closeSheet);
  function fillSelect(el, list, cur, key, label = (x) => x) {
    el.innerHTML = list.map((x) => `<option value="${x}"${x === cur ? ' selected' : ''}>${label(x)}</option>`).join('');
    el.onchange = () => {
      prefs[key] = el.value; savePrefs(); refreshMeter();
      if (key === 'liveModel' || key === 'liveVoice' || key === 'liteVoice') {
        const patch = {}; patch[key] = el.value;
        persistServerPrefs(patch);
      }
    };
  }
  $('optGate').checked = prefs.gate;
  $('optGate').onchange = () => { prefs.gate = $('optGate').checked; savePrefs(); persistServerPrefs({ gate: prefs.gate }); };
  $('optLiteStt').value = prefs.liteStt || 'auto';
  $('optLiteStt').onchange = () => {
    prefs.liteStt = $('optLiteStt').value; savePrefs(); persistServerPrefs({ liteStt: prefs.liteStt });
    st.forceWhisper = false; st.srFails = 0;
    if (st.inCall && st.mode === 'lite' && !st.speaking && !st.thinking && !st.muted) {
      stopListening(); stopVad(); listen();
    }
  };
  if ($('optLiteSpeed')) {
    $('optLiteSpeed').value = String(prefs.liteSpeed || 1.0);
    $('optLiteSpeed').onchange = () => { prefs.liteSpeed = Number($('optLiteSpeed').value) || 1.0; savePrefs(); persistServerPrefs({ liteSpeed: prefs.liteSpeed }); };
  }
  $('optCaptions').checked = prefs.captions;
  document.body.classList.toggle('no-captions', !prefs.captions);
  $('optCaptions').onchange = () => { prefs.captions = $('optCaptions').checked; savePrefs(); persistServerPrefs({ captions: prefs.captions }); document.body.classList.toggle('no-captions', !prefs.captions); };

  // ผูกครั้งเดียว — loadConfig() ถูกเรียกซ้ำทุกครั้งที่วางสาย (fillSelect ตั้ง onchange ของมันเองแยกต่างหาก)
  $('optLiteModel').addEventListener('change', () => {
    api('/api/voice/prefs', { liteBrain: prefs.liteModel })
      .then(() => toast(`ตั้งสมองเป็น ${brainName(prefs.liteModel)} แล้ว (ใช้กับแอป Android ด้วย)`))
      .catch((e) => toast('บันทึกสมองไม่สำเร็จ: ' + e.message));
    if (st.inCall) warmAgyBrain();
  });

  if ($('optPersona')) {
    $('optPersona').addEventListener('change', () => {
      const targetId = $('optPersona').value;
      if (targetId && targetId !== activePersona().id) {
        hotSwitchPersona(targetId, 'ตั้งค่าในสาย');
      }
    });
  }

  async function loadConfig() {
    try {
      cfg = await api('/api/voice/config');
      if (Array.isArray(cfg.personas) && cfg.personas.length) st.personas = cfg.personas;
      if (cfg.persona) applyPersonaUI(cfg.persona, { syncVoice: false });
      // คืนค่าตั้งค่าการโทรทั้งหมดจากเซิร์ฟเวอร์ (กันหายตอนเปิดปิด/อัปเดตแอป Android)
      if (cfg.prefs && typeof cfg.prefs === 'object') {
        const sp = cfg.prefs;
        if (sp.liteBrain) prefs.liteModel = sp.liteBrain;
        if (sp.liveModel && cfg.live.models.includes(sp.liveModel)) prefs.liveModel = sp.liveModel;
        if (sp.liveVoice && cfg.live.voices.includes(sp.liveVoice)) prefs.liveVoice = sp.liveVoice;
        if (sp.liteVoice && cfg.lite.ttsVoices.includes(sp.liteVoice)) prefs.liteVoice = sp.liteVoice;
        if (sp.liteStt === 'auto' || sp.liteStt === 'webspeech' || sp.liteStt === 'whisper') prefs.liteStt = sp.liteStt;
        if (typeof sp.liteSpeed === 'number' && Number.isFinite(sp.liteSpeed)) prefs.liteSpeed = sp.liteSpeed;
        if (typeof sp.gate === 'boolean') prefs.gate = sp.gate;
        if (typeof sp.captions === 'boolean') prefs.captions = sp.captions;
        if (!urlMode && !st.inCall && (sp.mode === 'lite' || sp.mode === 'live') && sp.mode !== prefs.mode) {
          prefs.mode = sp.mode;
          applyModeClasses(prefs.mode);
        }
        savePrefs();
        $('optGate').checked = !!prefs.gate;
        $('optLiteStt').value = prefs.liteStt || 'auto';
        if ($('optLiteSpeed')) $('optLiteSpeed').value = String(prefs.liteSpeed || 1.0);
        $('optCaptions').checked = !!prefs.captions;
        document.body.classList.toggle('no-captions', !prefs.captions);
      }
      fillSelect($('optLiveModel'), cfg.live.models, prefs.liveModel, 'liveModel');
      fillSelect($('optLiveVoice'), cfg.live.voices, prefs.liveVoice, 'liveVoice');
      fillSelect($('optLiteModel'), cfg.lite.models, prefs.liteModel, 'liteModel', (x) => (x.startsWith('agy:')
        ? `🧠 ${brainName(x)} (โควตา AGY ฟรี) + flash-lite ทำเครื่องมือ`
        : `${x} อย่างเดียว (จ่ายตาม token)`));
      if (cfg.agy && !cfg.agy.available && isAgyBrain()) toast(`${brainName(prefs.liteModel)} พักชั่วคราว — ใช้ flash-lite แทนจนกว่าจะกลับมา`, 5000);
      fillSelect($('optLiteVoice'), cfg.lite.ttsVoices, prefs.liteVoice, 'liteVoice', (x) => (x === 'device' ? 'เสียงมือถือ (ทันที)' : x.replace('capy:male', '🦫 Capy ชาย (ออฟไลน์ เร็ว)').replace('capy:female', '🦫 Capy หญิง (ออฟไลน์ เร็ว)').replace('vachana:', 'Vachana ')));
      const u = cfg.usage, r = cfg.usdThb;
      $('costInfo').innerHTML = `
        <table>
          <tr><td>Live วันนี้ (${u.today.live.calls} สาย · ${u.today.live.minutes} นาที)</td><td>฿${u.today.live.thb}</td></tr>
          <tr><td>Live เดือนนี้ (${u.month.live.minutes} นาที)</td><td>฿${u.month.live.thb}</td></tr>
          <tr><td>ฟรี เดือนนี้ (${u.month.lite.turns} ครั้งตอบ)</td><td>฿${u.month.lite.thb}</td></tr>
        </table>
        คิดราคาแบบ Paid tier จาก token จริงที่ Google รายงาน (ถ้า key อยู่ฟรีเทียร์ จ่ายจริง ฿0 แต่มีโควตาจำกัด)
        · Live คิดบริบทเดิมซ้ำทุกตาพูด สายยาวจึงแพงขึ้นเรื่อยๆ (บีบบริบทไว้ที่ 16k tokens) · เปิดกล้องเพิ่มค่าภาพ 1 เฟรม/วินาที`;
      if (!cfg.hasKey) toast('ยังไม่มี GEMINI_API_KEY — ใช้ได้เฉพาะเสียงมือถือ', 6000);
      if (!st.inCall) renderTasks(cfg.tasks);
      if (Array.isArray(cfg.schedules)) renderSchedules(cfg.schedules);
    } catch (err) {
      if (err.message !== 'login') toast('โหลดค่าไม่สำเร็จ: ' + err.message);
    }
  }

  const urlMode = params.get('mode');
  if (urlMode === 'live' || urlMode === 'lite') { prefs.mode = urlMode; savePrefs(); }
  // Wrap modeSeg clicks to persist user's chosen call mode to server
  $('modeSeg')?.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.mode === 'lite' || b.dataset.mode === 'live') {
        persistServerPrefs({ mode: b.dataset.mode });
      }
    });
  });
  setMode(prefs.mode);
  loadConfig();
  const initSummary = (params.get('callSummary') || '').trim();
  if (initSummary) st.activeCallSummary = initSummary;
  if (params.get('callback')) {
    setStatus(initSummary ? `📞 ${initSummary}` : `📞 ${activePersona().name}โทรกลับรายงานงานที่สั่งไว้ — แตะปุ่มเขียวเพื่อรับสาย`);
    $('btnCall').focus();
  } else if (initSummary) {
    setStatus(`📞 ${initSummary}`);
    $('btnCall').focus();
  }
  if (params.get('autoAnswer') === '1') {
    setTimeout(() => {
      if (!st.inCall) startCall().catch(() => {
        setStatus(`📞 แตะปุ่มเขียวเพื่อรับสายจาก${activePersona().name}`);
      });
    }, 150);
  }
  if ($('btnAddAlarm')) {
    $('btnAddAlarm').addEventListener('click', async () => {
      const time_hhmm = ($('alarmTime') && $('alarmTime').value || '').trim();
      const title = ($('alarmTitle') && $('alarmTitle').value || '').trim() || 'โทรปลุกตอนเช้า';
      if (!time_hhmm) return toast('กรุณาเลือกเวลาโทรปลุกครับ');
      try {
        const j = await api('/api/voice/schedules', { time_hhmm, title });
        toast(`⏰ ตั้งโทรปลุก ${j.confirmedThaiTime || time_hhmm} แล้วครับ`, 4000);
        if ($('alarmTitle')) $('alarmTitle').value = '';
        pollTasks();
      } catch (e) {
        toast('ตั้งปลุกไม่สำเร็จ: ' + e.message, 4500);
      }
    });
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  window.addEventListener('pagehide', (e) => { if (st.inCall && (!e || !e.persisted)) hangup(); });
})();
