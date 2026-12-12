// ── AI Call client (2026-12-12) ─────────────────────────────────────────────
// live: ไมค์ → PCM16 16kHz → WebSocket ตรงไป Gemini Live (ephemeral token) → PCM 24kHz เล่นทันที
// lite: Web Speech API (STT บนมือถือ ฟรี) → /api/voice/brain → /api/tts (VachanaTTS) หรือเสียงมือถือ
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const LS = 'aiCall.prefs.v1';
  const prefs = Object.assign({
    mode: 'live', liveModel: 'gemini-4-live', liveVoice: 'Aoede', liteModel: 'gemini-3.1-flash-lite',
    liteVoice: 'vachana:th_f_1', gate: false, captions: true,
  }, JSON.parse(localStorage.getItem(LS) || '{}'));
  const savePrefs = () => localStorage.setItem(LS, JSON.stringify(prefs));

  let cfg = null;
  const st = {
    inCall: false, mode: prefs.mode, muted: false, startedAt: 0, costThb: 0,
    usage: { textIn: 0, audioIn: 0, videoIn: 0, textOut: 0, audioOut: 0 }, turnUsage: null,
    video: false, facing: 'user', camStream: null, screenStream: null, frameTimer: null,
    micStream: null, wakeLock: null, taskTimer: null, tickTimer: null, announced: new Set(),
    // live
    ws: null, resumeHandle: null, reconnects: 0, capCtx: null, worklet: null, playCtx: null, playAnalyser: null,
    micAnalyser: null, nextPlayAt: 0, sources: new Set(), aiSpeaking: false, lastUserEndAt: 0,
    aiCap: null, userCap: null, closingOnPurpose: false,
    // lite
    rec: null, recActive: false, thinking: false, history: [], speakQueue: [], speaking: false, audioEl: null, liteGen: 0,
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
    const usd = st.mode === 'live' ? liveCostUsd(st.usage) : 0;
    const thb = st.mode === 'live' ? usd * ((cfg && cfg.usdThb) || 34) : st.costThb;
    $('costNow').textContent = `฿${thb.toFixed(thb < 1 ? 3 : 2)}`;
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
    const me = st.muted ? 0 : level(st.micAnalyser);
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
  async function wake() {
    try { if ('wakeLock' in navigator && !st.wakeLock) { st.wakeLock = await navigator.wakeLock.request('screen'); st.wakeLock.addEventListener('release', () => { st.wakeLock = null; }); } } catch (_) {}
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'สายกับอัดสะรีดา', artist: 'Homelab AI Call', artwork: [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
      try { navigator.mediaSession.setActionHandler('hangup', () => hangup()); } catch (_) {}
    }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && st.inCall) wake(); });

  function grabFrame(maxW = 768, q = 0.6) {
    const v = $('cam');
    if (!st.video || !v.videoWidth) return null;
    const scale = Math.min(1, maxW / v.videoWidth);
    const c = grabFrame.c || (grabFrame.c = document.createElement('canvas'));
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  async function startVideo(kind = 'cam') {
    stopVideo();
    try {
      const s = kind === 'screen'
        ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 }, audio: false })
        : await navigator.mediaDevices.getUserMedia({ video: { facingMode: st.facing, width: { ideal: 960 }, height: { ideal: 720 } }, audio: false });
      if (kind === 'screen') st.screenStream = s; else st.camStream = s;
      s.getVideoTracks()[0].addEventListener('ended', () => { if ((kind === 'screen' ? st.screenStream : st.camStream) === s) stopVideo(); });
      $('cam').srcObject = s;
      st.video = true;
      document.body.classList.add('video');
      document.body.classList.toggle('cam-front', kind === 'cam' && st.facing === 'user');
      $('btnCam').classList.add('on');
      // Live: ส่งภาพ 1 เฟรม/วินาที (เพดานของ Live API)
      if (st.mode === 'live') st.frameTimer = setInterval(sendLiveFrame, 1000);
      addCap('sys', kind === 'screen' ? '🖥️ แชร์หน้าจอแล้ว' : '📷 เปิดกล้องแล้ว — AI มองเห็นภาพ');
    } catch (err) {
      toast('เปิดกล้องไม่ได้: ' + err.message);
    }
  }
  function stopVideo() {
    clearInterval(st.frameTimer); st.frameTimer = null;
    for (const s of [st.camStream, st.screenStream]) if (s) s.getTracks().forEach((t) => t.stop());
    st.camStream = st.screenStream = null; st.video = false;
    $('cam').srcObject = null; document.body.classList.remove('video'); $('btnCam').classList.remove('on');
  }

  // ── tasks (งานที่สั่งด้วยเสียง) ──────────────────────────────────────
  function renderTasks(list) {
    const box = $('tasks'); box.innerHTML = '';
    for (const t of (list || []).slice(0, 6)) {
      const a = document.createElement('a');
      a.className = `task ${t.status}`; a.href = t.chatUrl || '#'; a.target = '_blank';
      a.textContent = t.title; a.title = t.summary || t.status;
      box.appendChild(a);
    }
  }
  async function pollTasks() {
    try {
      const j = await api(`/api/voice/tasks?inCall=${st.inCall ? 1 : 0}`);
      renderTasks(j.tasks);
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
      st.ws.send(JSON.stringify({ realtimeInput: { text: `[ระบบ] ${taskSentence(t)} — แจ้งบังยีสั้นๆ แบบภาษาพูด` } }));
    } else if (st.mode === 'lite') {
      speakLite(`${t.status === 'completed' ? 'บังยีคะ' : 'บังยีคะ ขอแจ้งว่า'} ${taskSentence(t).replace(/"/g, '')}ค่ะ`);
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
    await st.capCtx.audioWorklet.addModule(url);
    const src = st.capCtx.createMediaStreamSource(mic);
    st.micAnalyser = st.capCtx.createAnalyser(); st.micAnalyser.fftSize = 512;
    st.worklet = new AudioWorkletNode(st.capCtx, 'pcm16');
    src.connect(st.micAnalyser); src.connect(st.worklet);
    st.worklet.port.onmessage = (e) => {
      if (!st.ws || st.ws.readyState !== 1 || !st.liveReady || st.muted) return;
      st.ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64FromBuf(e.data), mimeType: 'audio/pcm;rate=16000' } } }));
    };
    st.playCtx = new AudioContext({ sampleRate: 24000 });
    st.playAnalyser = st.playCtx.createAnalyser(); st.playAnalyser.fftSize = 512;
    st.playAnalyser.connect(st.playCtx.destination);
    await st.capCtx.resume(); await st.playCtx.resume();
  }

  function playPcm(b64, rate = 24000) {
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
    if (st.inCall && st.mode === 'live') setStatus(on ? '🔊 อัดสะรีดากำลังพูด… (พูดแทรกได้เลย)' : '🎧 กำลังฟัง…');
  }

  async function connectLive({ greet = null } = {}) {
    setStatus(st.resumeHandle ? 'กำลังต่อสายใหม่…' : 'กำลังต่อสาย…');
    const tok = await api('/api/voice/live-token', { model: prefs.liveModel, voice: prefs.liveVoice, resumeHandle: st.resumeHandle });
    st.liveReady = false;
    const ws = new WebSocket(tok.wsUrl);
    st.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ setup: tok.setup }));
    ws.onmessage = async (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
      let m; try { m = JSON.parse(raw); } catch (_) { return; }
      onLiveMessage(m, greet);
    };
    ws.onclose = (ev) => {
      if (st.ws !== ws) return;
      st.liveReady = false;
      if (!st.inCall || st.closingOnPurpose) return;
      if (st.reconnects < 4) {
        st.reconnects += 1;
        addCap('sys', `สายหลุด (${ev.code}) กำลังต่อใหม่…`);
        setTimeout(() => connectLive().catch((e) => { toast('ต่อสายใหม่ไม่ได้: ' + e.message); hangup(); }), 600 * st.reconnects);
      } else { toast(`สายหลุด: ${ev.code} ${ev.reason || ''}`); hangup(); }
    };
  }

  function onLiveMessage(m, greet) {
    if (m.setupComplete) {
      st.liveReady = true; st.reconnects = 0;
      setStatus('🎧 กำลังฟัง… พูดได้เลยค่ะ');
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
      connectLive().then(() => { st.closingOnPurpose = false; try { old.close(1000); } catch (_) {} })
        .catch(() => { st.closingOnPurpose = false; });
      return;
    }
    if (m.usageMetadata) st.turnUsage = m.usageMetadata;
    if (m.toolCall) { handleLiveTools(m.toolCall.functionCalls || []); return; }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.interrupted) { stopPlayback(); st.aiCap = null; }
    if (sc.inputTranscription && sc.inputTranscription.text) {
      st.userCap = appendCap(st.userCap, 'user', sc.inputTranscription.text);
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
    }
    if (sc.turnComplete) {
      st.aiCap = null; st.userCap = null;
      if (st.turnUsage) {
        const b = bucket(st.turnUsage);
        for (const k of Object.keys(st.usage)) st.usage[k] += b[k];
        st.turnUsage = null; refreshMeter();
      }
    }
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
    for (const c of calls) {
      addCap('sys', `🛠️ ${toolLabel(c.name)}…`);
      let result;
      try {
        const body = { name: c.name, args: c.args || {}, mode: 'live' };
        if (c.name === 'run_lab_task' && st.video) body.image = grabFrame(1280, 0.75);
        result = (await api('/api/voice/tool', body)).result;
      } catch (err) { result = { error: err.message }; }
      if (c.name === 'run_lab_task' && result && result.ok) { addCap('sys', `📋 ส่งงานแล้ว: ${result.title}`); pollTasks(); }
      responses.push({ id: c.id, name: c.name, response: { result } });
    }
    if (st.ws && st.ws.readyState === 1) st.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
  }
  const toolLabel = (n) => ({ get_lab_status: 'ดูสถานะเซิร์ฟเวอร์', get_energy: 'อ่านมิเตอร์ไฟ', run_lab_task: 'ส่งงานให้ทีม AI', check_tasks: 'เช็คงาน', cancel_task: 'ยกเลิกงาน' }[n] || n);

  async function startLive(greet) {
    await setupLiveAudio();
    await connectLive({ greet });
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
  async function startLite(greet) {
    const mic = await getMic();
    // analyser สำหรับวงแหวนเสียงผู้ใช้ (และ VAD ตอนไม่มี Web Speech)
    st.capCtx = new AudioContext();
    st.micAnalyser = st.capCtx.createAnalyser(); st.micAnalyser.fftSize = 512;
    st.capCtx.createMediaStreamSource(mic).connect(st.micAnalyser);
    st.history = [];
    if (greet) await liteTurn(greet, { system: true });
    else speakLite('สวัสดีค่ะบังยี มีอะไรให้อัดสะรีดาช่วยคะ');
  }
  function stopLite() {
    st.liteGen++;
    stopListening(); stopSpeaking();
    try { st.capCtx && st.capCtx.close(); } catch (_) {}
    st.capCtx = st.micAnalyser = null;
    stopVad();
  }

  function listen() {
    if (!st.inCall || st.mode !== 'lite' || st.muted || st.speaking || st.thinking) return;
    if (!SR) return startVad();
    if (st.recActive) return;
    const rec = new SR();
    rec.lang = 'th-TH'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let interimEl = null, finalText = '';
    rec.onstart = () => { st.recActive = true; setStatus('🎧 กำลังฟัง… พูดได้เลยค่ะ'); };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
      }
      if (interim) { if (!interimEl) interimEl = addCap('user', '', { interim: true }); interimEl.textContent = interim; }
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed') { toast('ไม่ได้รับสิทธิ์ไมค์'); } };
    rec.onend = () => {
      st.recActive = false; st.rec = null;
      if (interimEl) interimEl.remove();
      const t = finalText.trim();
      if (t) liteTurn(t); else setTimeout(listen, 150);
    };
    st.rec = rec;
    try { rec.start(); } catch (_) { st.recActive = false; }
  }
  function stopListening() {
    if (st.rec) { try { st.rec.onend = null; st.rec.abort(); } catch (_) {} }
    st.rec = null; st.recActive = false;
  }

  // ทางสำรองเมื่อเบราว์เซอร์ไม่มี Web Speech: อัดเสียงตาม VAD → Whisper ในเครื่อง (/api/stt/transcribe)
  let vad = null;
  function startVad() {
    if (vad || !st.micStream) return;
    const buf = new Uint8Array(512);
    vad = { rec: null, chunks: [], voiceAt: 0, startAt: 0, timer: null };
    setStatus('🎧 กำลังฟัง (Whisper ในเครื่อง)…');
    vad.timer = setInterval(() => {
      if (!st.micAnalyser) return;
      st.micAnalyser.getByteTimeDomainData(buf);
      let s = 0; for (const v of buf) s += ((v - 128) / 128) ** 2;
      const rms = Math.sqrt(s / buf.length);
      const now = Date.now();
      if (rms > 0.035) {
        vad.voiceAt = now;
        if (!vad.rec) {
          vad.chunks = []; vad.startAt = now;
          vad.rec = new MediaRecorder(st.micStream);
          vad.rec.ondataavailable = (e) => e.data.size && vad && vad.chunks.push(e.data);
          vad.rec.onstop = async () => {
            if (!vad) return;
            const blob = new Blob(vad.chunks, { type: vad.rec.mimeType || 'audio/webm' });
            const dur = vad.voiceAt - vad.startAt; vad.rec = null;
            if (dur < 400) return;
            stopVad();
            st.thinking = true; setStatus('📝 กำลังถอดเสียง…');
            try {
              const r = await fetch('/api/stt/transcribe?lang=th', { method: 'POST', headers: { 'content-type': blob.type }, body: blob });
              const j = await r.json();
              st.thinking = false;
              if (j.text && j.text.trim()) liteTurn(j.text.trim()); else listen();
            } catch (_) { st.thinking = false; listen(); }
          };
          vad.rec.start(250);
        }
      } else if (vad.rec && now - vad.voiceAt > 900) {
        vad.rec.stop();
      }
    }, 60);
  }
  function stopVad() {
    if (!vad) return;
    clearInterval(vad.timer);
    if (vad.rec && vad.rec.state !== 'inactive') { vad.rec.onstop = null; try { vad.rec.stop(); } catch (_) {} }
    vad = null;
  }

  async function liteTurn(text, { system = false } = {}) {
    const gen = st.liteGen;
    stopListening(); stopVad();
    if (!system) addCap('user', text);
    st.thinking = true; setStatus('💭 กำลังคิด…');
    const t0 = performance.now();
    try {
      const body = { text, history: st.history, model: prefs.liteModel };
      if (st.video) body.image = grabFrame(768, 0.6);
      const j = await api('/api/voice/brain', body);
      if (gen !== st.liteGen) return;
      st.thinking = false;
      $('latency').textContent = `⚡ ${((performance.now() - t0) / 1000).toFixed(1)}s`;
      for (const t of j.tools || []) {
        addCap('sys', `🛠️ ${toolLabel(t.name)}${t.name === 'run_lab_task' && t.result && t.result.ok ? ': ' + t.result.title : ''}`);
        if (t.name === 'run_lab_task') pollTasks();
      }
      st.costThb += j.costThb || 0; refreshMeter();
      st.history.push({ role: 'user', text: system ? `(ระบบ) ${text}` : text }, { role: 'model', text: j.reply });
      st.history = st.history.slice(-16);
      addCap('ai', j.reply);
      speakLite(j.reply);
    } catch (err) {
      if (gen !== st.liteGen) return;
      st.thinking = false;
      addCap('sys', '⚠️ ' + err.message);
      speakLite('ขอโทษค่ะ ระบบตอบไม่ได้ชั่วคราว ลองพูดใหม่อีกครั้งนะคะ');
    }
  }

  // แบ่งประโยคแล้วเตรียมเสียงประโยคถัดไประหว่างเล่นประโยคปัจจุบัน
  function splitSentences(text) {
    const clean = String(text).replace(/[*_`#>|]/g, '').replace(/https?:\/\/\S+/g, '').trim();
    const parts = clean.split(/(?<=[.!?。…])\s+|\n+|(?<=ค่ะ|คะ|ครับ|นะคะ)\s+/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const p of parts) { if (out.length && out[out.length - 1].length < 25) out[out.length - 1] += ' ' + p; else out.push(p); }
    return out;
  }
  function speakLite(text) {
    stopListening(); stopVad();
    const gen = st.liteGen;
    const items = splitSentences(text).map((s) => ({ text: s, audio: null }));
    if (!items.length) return listen();
    st.speaking = true; setStatus('🔊 อัดสะรีดากำลังพูด… (แตะวงกลมเพื่อพูดแทรก)');
    const useDevice = prefs.liteVoice === 'device';
    const fetchAudio = (it) => it.audio || (it.audio = fetch('/api/tts', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: it.text, voice: prefs.liteVoice }),
    }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('tts ' + r.status)))));
    const playNext = async (i) => {
      if (gen !== st.liteGen || !st.speaking) return;
      if (i >= items.length) { st.speaking = false; return listen(); }
      if (!useDevice && items[i + 1]) fetchAudio(items[i + 1]).catch(() => {});
      try {
        if (useDevice) await speakDevice(items[i].text);
        else {
          const blob = await fetchAudio(items[i]);
          if (gen !== st.liteGen || !st.speaking) return;
          await playBlob(blob);
        }
      } catch (_) {
        try { await speakDevice(items[i].text); } catch (_) {}
      }
      playNext(i + 1);
    };
    playNext(0);
  }
  function playBlob(blob) {
    return new Promise((resolve) => {
      const a = st.audioEl || (st.audioEl = new Audio());
      const url = URL.createObjectURL(blob);
      a.src = url; a.onended = a.onerror = a.onpause = () => { URL.revokeObjectURL(url); resolve(); };
      a.play().catch(() => resolve());
    });
  }
  function speakDevice(text) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'th-TH'; u.rate = 1.05;
      const v = speechSynthesis.getVoices().find((x) => /th/i.test(x.lang));
      if (v) u.voice = v;
      u.onend = u.onerror = () => resolve();
      speechSynthesis.speak(u);
    });
  }
  function stopSpeaking() {
    st.speaking = false;
    if (st.audioEl) { try { st.audioEl.pause(); } catch (_) {} }
    try { speechSynthesis.cancel(); } catch (_) {}
  }

  // ══ CALL CONTROL ══════════════════════════════════════════════════════
  async function startCall() {
    if (st.inCall) return;
    if (!navigator.mediaDevices || !window.isSecureContext) return toast('ต้องเปิดผ่าน https เพื่อใช้ไมค์');
    st.inCall = true; st.startedAt = Date.now(); st.costThb = 0; st.announced = new Set(); st.liteGen++;
    st.usage = { textIn: 0, audioIn: 0, videoIn: 0, textOut: 0, audioOut: 0 };
    document.body.classList.add('in-call');
    $('modeSeg').querySelectorAll('button').forEach((b) => { b.disabled = true; });
    $('captions').innerHTML = '';
    wake();
    st.tickTimer = setInterval(refreshMeter, 1000);
    st.taskTimer = setInterval(pollTasks, 4000);
    let greet = null;
    const cb = params.get('callback');
    if (cb) {
      try {
        const j = await api(`/api/voice/tasks?id=${encodeURIComponent(cb)}`);
        const t = j.tasks && j.tasks[0];
        if (t) { st.announced.add(t.id); api('/api/voice/announced', { id: t.id }).catch(() => {}); greet = `[ระบบ] บังยีรับสายที่โทรกลับเรื่องงาน — ${taskSentence(t)} ทักทายแล้วเล่าผลให้ฟังสั้นๆ`; }
      } catch (_) {}
      history.replaceState(null, '', '/call');
    }
    try {
      if (st.mode === 'live') await startLive(greet || '[ระบบ] บังยีเพิ่งต่อสายเข้ามา ทักทายสั้นๆ ไม่เกินหนึ่งประโยค');
      else await startLite(greet);
      pollTasks();
    } catch (err) {
      toast('เริ่มสายไม่ได้: ' + err.message, 6000);
      hangup();
    }
  }

  async function hangup() {
    if (!st.inCall) return;
    const seconds = (Date.now() - st.startedAt) / 1000;
    const mode = st.mode;
    st.inCall = false;
    clearInterval(st.tickTimer); clearInterval(st.taskTimer);
    if (mode === 'live') stopLive(); else stopLite();
    stopVideo();
    if (st.micStream) { st.micStream.getTracks().forEach((t) => t.stop()); st.micStream = null; }
    try { st.wakeLock && st.wakeLock.release(); } catch (_) {}
    document.body.classList.remove('in-call');
    $('modeSeg').querySelectorAll('button').forEach((b) => { b.disabled = false; });
    refreshMeter();
    setStatus(`วางสายแล้ว · ${fmtTime(seconds)}`);
    if (mode === 'live' && seconds > 2) {
      api('/api/voice/usage', { model: prefs.liveModel, usage: st.usage, seconds, video: false })
        .then((j) => { setStatus(`วางสายแล้ว · ${fmtTime(seconds)} · ค่าใช้จ่าย ~฿${j.costThb}`); loadConfig(); }).catch(() => {});
    } else loadConfig();
  }

  // ── wiring ────────────────────────────────────────────────────────────
  function setMode(mode) {
    if (st.inCall) return;
    st.mode = prefs.mode = mode; savePrefs();
    document.body.classList.toggle('mode-lite', mode === 'lite');
    document.body.classList.toggle('mode-live', mode === 'live');
    $('modeSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    if (mode === 'lite' && !SR) addCap('sys', 'เบราว์เซอร์นี้ไม่มี Web Speech — จะใช้ Whisper ในเครื่องแทน (ช้ากว่า)');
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
    setStatus(st.muted ? '🔇 ปิดไมค์อยู่' : '🎧 กำลังฟัง…');
  });
  $('btnCam').addEventListener('click', () => (st.video ? stopVideo() : startVideo('cam')));
  $('btnFlip').addEventListener('click', () => { st.facing = st.facing === 'user' ? 'environment' : 'user'; if (st.camStream) startVideo('cam'); });
  $('btnScreen').addEventListener('click', () => {
    if (!navigator.mediaDevices.getDisplayMedia) return toast('อุปกรณ์นี้แชร์หน้าจอผ่านเบราว์เซอร์ไม่ได้');
    if (!st.inCall) return toast('เริ่มสายก่อนแล้วค่อยแชร์จอ');
    closeSheet(); startVideo('screen');
  });
  $('btnMore').addEventListener('click', () => { document.body.classList.toggle('typing'); if (document.body.classList.contains('typing')) $('typeInput').focus(); });
  $('typebar').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('typeInput').value.trim(); if (!t || !st.inCall) return;
    $('typeInput').value = '';
    if (st.mode === 'live' && st.ws && st.ws.readyState === 1) { addCap('user', t); st.lastUserEndAt = Date.now(); st.ws.send(JSON.stringify({ realtimeInput: { text: t } })); }
    else if (st.mode === 'lite') { st.liteGen++; stopSpeaking(); liteTurn(t); }
  });
  // แตะวงกลม = พูดแทรก (โหมดฟรี)
  orb.addEventListener('click', () => {
    if (!st.inCall) return startCall();
    if (st.mode === 'lite' && (st.speaking || st.thinking)) { st.liteGen++; st.thinking = false; stopSpeaking(); listen(); }
    else if (st.mode === 'live') stopPlayback();
  });

  // settings sheet
  const openSheet = () => { $('sheet').classList.add('open'); $('scrim').classList.add('open'); };
  const closeSheet = () => { $('sheet').classList.remove('open'); $('scrim').classList.remove('open'); };
  $('btnSettings').addEventListener('click', openSheet);
  $('scrim').addEventListener('click', closeSheet);
  function fillSelect(el, list, cur, key, label = (x) => x) {
    el.innerHTML = list.map((x) => `<option value="${x}"${x === cur ? ' selected' : ''}>${label(x)}</option>`).join('');
    el.onchange = () => { prefs[key] = el.value; savePrefs(); refreshMeter(); };
  }
  $('optGate').checked = prefs.gate;
  $('optGate').onchange = () => { prefs.gate = $('optGate').checked; savePrefs(); };
  $('optCaptions').checked = prefs.captions;
  document.body.classList.toggle('no-captions', !prefs.captions);
  $('optCaptions').onchange = () => { prefs.captions = $('optCaptions').checked; savePrefs(); document.body.classList.toggle('no-captions', !prefs.captions); };

  async function loadConfig() {
    try {
      cfg = await api('/api/voice/config');
      fillSelect($('optLiveModel'), cfg.live.models, prefs.liveModel, 'liveModel');
      fillSelect($('optLiveVoice'), cfg.live.voices, prefs.liveVoice, 'liveVoice');
      fillSelect($('optLiteModel'), cfg.lite.models, prefs.liteModel, 'liteModel');
      fillSelect($('optLiteVoice'), cfg.lite.ttsVoices, prefs.liteVoice, 'liteVoice', (x) => (x === 'device' ? 'เสียงมือถือ (ทันที)' : x.replace('vachana:', 'Vachana ')));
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
    } catch (err) {
      if (err.message !== 'login') toast('โหลดค่าไม่สำเร็จ: ' + err.message);
    }
  }

  setMode(prefs.mode);
  loadConfig();
  if (params.get('callback')) {
    setStatus('📞 อัดสะรีดาโทรกลับเรื่องงานที่สั่งไว้ — แตะปุ่มเขียวเพื่อรับสาย');
    $('btnCall').focus();
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  window.addEventListener('pagehide', () => { if (st.inCall) hangup(); });
})();
