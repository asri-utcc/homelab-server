'use strict';

/**
 * BrightSpeak Live Classroom Engine:
 * - Pluggable Brain: Mode 1 (Homelab Gateway Hydrogen) | Mode 2 (Direct Gemini + Snapshot) | Mode 3 (Gemini Live WS + 1fps Video)
 * - Pluggable Avatar: Smart 2D (5 teachers x 3 outfits x 8 scenes + audio-reactive mouth glow) | Simli WebRTC
 * - Circular Ring Buffer Special Moment Recorder (15-25s clips uploaded to Parent Portal)
 * - Smart Auto-Listen + Push-to-Talk Voice UX
 */
window.BrightSpeakClassroom = (function () {
  let ctx = null;
  let stepIndex = 0;
  let roundIndex = 0;
  let stars = 0;
  let correctCount = 0;
  let attemptCount = 0;
  let masteredWords = new Set();
  let weakWords = new Set();
  let history = [];
  let timerId = null;
  let remainingSec = 900;
  let localStream = null;
  let ringRecorder = null;
  let ringChunks = [];
  let recognition = null;
  let isListening = false;
  let liveWs = null;
  let snapshotTimer = null;
  let audioCtx = null;
  let currentAudio = null;
  let busy = false;
  let onExitCb = null;

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  async function api(path, opts = {}) {
    const res = await fetch(`${apiBase()}${path}`, {
      headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function toast(msg) {
    if (window.BrightSpeakApp && window.BrightSpeakApp.toast) window.BrightSpeakApp.toast(msg);
  }

  function showSticker(emoji) {
    const el = document.getElementById('teacher-sticker');
    if (!el) return;
    el.textContent = emoji;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function setTeacherSpeech(text, emotion = 'happy') {
    const el = document.getElementById('cls-speech-text');
    if (el) el.textContent = text;
    const stickerMap = { excited: '🌟', teasing: '😜', strict_funny: '🤨', surprised: '😮', happy: '💖' };
    if (stickerMap[emotion]) showSticker(stickerMap[emotion]);
  }

  function setLatencyHud(text) {
    const el = document.getElementById('cls-latency-hud');
    if (el) el.textContent = text;
  }

  function updateAdaptiveBadge() {
    const el = document.getElementById('cls-adaptive-badge');
    if (!el || !ctx) return;
    const acc = attemptCount > 0 ? Math.round((correctCount / attemptCount) * 100) : 100;
    const trend = acc >= 85 ? '⬆️ Stepping Up!' : acc < 55 ? '🌱 Gentle Pace' : '🎯 Just Right';
    el.textContent = `Lv.${ctx.student.level} · ${trend} (${acc}%)`;
  }

  // Play MP3/WAV from server & animate Teacher Portrait + Mouth Glow with live Audio Analyser!
  async function playTeacherAudio(base64, mimeType, fallbackText) {
    const portrait = document.getElementById('teacher-portrait-img');
    const glow = document.getElementById('teacher-mouth-glow');
    if (currentAudio) { try { currentAudio.pause(); } catch (_) {} }

    if (base64 && mimeType) {
      return new Promise((resolve) => {
        const audio = new Audio(`data:${mimeType};base64,${base64}`);
        currentAudio = audio;
        let raf = null;
        const stopAnim = () => {
          if (raf) cancelAnimationFrame(raf);
          if (portrait) portrait.classList.remove('speaking');
          if (glow) glow.style.transform = 'scaleX(0)';
          resolve();
        };
        try {
          if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const src = audioCtx.createMediaElementSource(audio);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          analyser.connect(audioCtx.destination);
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (audio.paused || audio.ended) return;
            analyser.getByteFrequencyData(bins);
            const avg = bins.reduce((a, b) => a + b, 0) / bins.length;
            const scale = Math.min(1, avg / 90);
            if (glow) glow.style.transform = `scaleX(${scale.toFixed(2)})`;
            raf = requestAnimationFrame(tick);
          };
          audio.onplay = () => { if (portrait) portrait.classList.add('speaking'); tick(); };
        } catch (_) {
          audio.onplay = () => { if (portrait) portrait.classList.add('speaking'); };
        }
        audio.onended = stopAnim;
        audio.onerror = stopAnim;
        audio.play().catch(stopAnim);
      });
    }

    // Instant Browser Speech Synthesis fallback (0ms)
    if ('speechSynthesis' in window && fallbackText) {
      return new Promise((resolve) => {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(fallbackText);
        u.lang = 'en-US';
        u.rate = ctx && ctx.student.level <= 2 ? 0.9 : 1.02;
        if (portrait) portrait.classList.add('speaking');
        u.onend = () => { if (portrait) portrait.classList.remove('speaking'); resolve(); };
        u.onerror = () => { if (portrait) portrait.classList.remove('speaking'); resolve(); };
        window.speechSynthesis.speak(u);
      });
    }
  }

  // Capture JPEG snapshot from child's webcam (used by Mode 2 Snapshot Vision & Mode 3 1fps Video)
  function captureWebcamFrame(quality = 0.55) {
    const vid = document.getElementById('child-webcam');
    if (!vid || !vid.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const g = c.getContext('2d');
    g.drawImage(vid, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  }

  // Start child webcam + Circular Ring Buffer Recorder (keeps rolling 20s in RAM)
  async function startChildCamera() {
    const vid = document.getElementById('child-webcam');
    const badge = document.getElementById('pip-vision-badge');
    const recDot = document.getElementById('pip-rec-dot');
    const mode = (ctx && ctx.engineConfig && ctx.engineConfig.cameraMode) || 'local';
    if (badge) {
      badge.textContent = mode === 'full-1fps' ? '👁️ AI 1fps' : mode === 'snapshot' ? '📸 AI Snap' : '📷 Mirror';
    }
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' }, audio: true });
      if (vid) vid.srcObject = localStream;

      // Rolling 20-second ring buffer for Special Moments (if enabled for this family)
      if (ctx.momentsEnabled && typeof MediaRecorder !== 'undefined') {
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm';
        ringRecorder = new MediaRecorder(localStream, { mimeType: mime, videoBitsPerSecond: 350000 });
        ringChunks = [];
        ringRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            ringChunks.push(ev.data);
            if (ringChunks.length > 10) ringChunks.shift(); // 10 chunks x 2s = rolling 20s!
          }
        };
        ringRecorder.start(2000);
        if (recDot) recDot.classList.remove('hidden');
      }
    } catch (_) {
      if (badge) badge.textContent = '📷 No Cam';
    }
  }

  async function saveSpecialMoment(tag = 'special', caption = 'Special classroom moment!') {
    if (!ctx || !ctx.momentsEnabled) return toast('ปิดการอัดคลิป Special Moments ไว้สำหรับบ้านนี้ค่ะ');
    if (!ringChunks.length) return toast('กำลังเก็บบัฟเฟอร์กล้อง (รอสัก 4 วินาทีแล้วลองใหม่ค่ะ)');
    try {
      const blob = new Blob(ringChunks.slice(-9), { type: 'video/webm' });
      const b64 = await new Promise((resolve) => {
        const r = new FileReader();
        r.onloadend = () => resolve(String(r.result || ''));
        r.readAsDataURL(blob);
      });
      await api('/api/moments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: ctx.student.id,
          bookingId: ctx.booking.id,
          teacherId: ctx.teacher.id,
          tag,
          caption,
          videoBase64: b64,
          mimeType: 'video/webm',
          durationSec: ringChunks.length * 2
        })
      });
      toast(`🎬 บันทึกคลิป Special Moment ("${caption}") เก็บให้ผู้ปกครองแล้ว!`);
    } catch (e) {
      toast(`บันทึกคลิปไม่สำเร็จ: ${e.message}`);
    }
  }

  // Send a turn to the backend (Mode 1 Gateway Hydrogen OR Mode 2 Direct Gemini + Snapshot)
  async function sendTurn(userMessage, includeSnapshot = false) {
    if (!ctx || busy) return;
    busy = true;
    const mode = ctx.engineConfig.engineMode;
    setLatencyHud(`⏳ ${mode}...`);

    try {
      const snap = (includeSnapshot || ctx.engineConfig.cameraMode === 'snapshot') ? captureWebcamFrame(0.5) : null;
      const res = await api(`/api/classroom/${ctx.booking.id}/turn`, {
        method: 'POST',
        body: JSON.stringify({
          userMessage,
          history: history.slice(-8),
          snapshotBase64: snap
        })
      });
      history.push({ role: 'user', content: userMessage });
      history.push({ role: 'assistant', content: res.speech });

      const t = res.telemetry || {};
      setLatencyHud(`⚡ ${(t.totalMs / 1000).toFixed(2)}s · ฿${Number(t.costThb || 0).toFixed(2)} · ${t.brainProvider || mode}`);
      setTeacherSpeech(res.speech, res.emotion || 'happy');

      if (res.classroomEvent && res.classroomEvent.type) {
        const evIcon = res.classroomEvent.type === 'friends_joined' ? '👯' : res.classroomEvent.type === 'stand_in' ? '😄' : '✨';
        showSticker(evIcon);
        toast(`${evIcon} ${res.classroomEvent.note || 'Teacher spotted a special guest and warmly welcomed everyone!'}`);
      }

      if (res.boardAction) handleBoardAction(res.boardAction);
      await playTeacherAudio(res.audioBase64, res.mimeType, res.speech);
    } catch (e) {
      setLatencyHud('⚠️ Fallback');
      setTeacherSpeech('Awesome try, superstar! Let us tap the next fun item on our board!', 'happy');
      toast(`AI Turn note: ${e.message}`);
    } finally {
      busy = false;
    }
  }

  function handleBoardAction(act) {
    if (!act || !act.type) return;
    if (act.type === 'award_star') {
      stars += Number(act.stars) || 1;
      document.getElementById('cls-stars').textContent = String(stars);
      window.BrightSpeakGames.burstConfetti();
    } else if (act.type === 'switch_game' && act.gameId) {
      const idx = ctx.lessonPlan.steps.findIndex((s) => s.gameId === act.gameId);
      if (idx >= 0) { stepIndex = idx; roundIndex = 0; renderCurrentGame(); }
    } else if (act.type === 'next_round') {
      roundIndex += 1;
      renderCurrentGame();
    } else if (act.type === 'capture_moment') {
      saveSpecialMoment(act.tag || 'special', act.caption || 'Fun moment noticed by Teacher!');
    } else if (act.type === 'video_pause') {
      window.BrightSpeakGames.controlVideo('pause');
    } else if (act.type === 'video_resume') {
      window.BrightSpeakGames.controlVideo('resume');
    } else if (act.type === 'play_song') {
      jumpToMode('sing-along', { phase: 'topic' });
    }
  }

  // On-demand switcher to ANY of the 28 games, 13 songs, or Video Factory lessons with fresh non-repeating objects!
  async function jumpToMode(gameId, extra = {}) {
    if (!ctx) return;
    try {
      const res = await api(`/api/classroom/${ctx.booking.id}/hydrate-game`, {
        method: 'POST',
        body: JSON.stringify({ gameId, ...extra })
      });
      const def = (ctx.gameDefinitions || []).find((g) => g.id === gameId) || { id: gameId, name: gameId, emoji: '🎮', skill: 'Interactive' };
      const label = gameId === 'sing-along' && res.payload.song
        ? `Sing-Along: ${res.payload.song.title}`
        : gameId === 'video-theater' && res.payload.videoLesson
          ? `Video Theater: ${res.payload.videoLesson.title}`
          : def.name;
      ctx.lessonPlan.steps.push({
        step: ctx.lessonPlan.steps.length + 1,
        gameId,
        name: label,
        emoji: def.emoji,
        skill: def.skill,
        goal: def.description || '',
        rounds: 3,
        payload: res.payload
      });
      stepIndex = ctx.lessonPlan.steps.length - 1;
      roundIndex = 0;
      renderCurrentGame();
      sendTurn(`We just switched the board to ${label}! Introduce it excitedly in English and guide ${ctx.student.nickname}!`, false);
    } catch (e) {
      toast(`สลับกิจกรรมไม่สำเร็จ: ${e.message}`);
    }
  }

  // Mode 3: Gemini Live WebSocket (Native Audio + 1fps Video Stream)
  async function connectGeminiLiveIfEnabled() {
    if (!ctx || ctx.engineConfig.engineMode !== 'gemini-live') return false;
    try {
      const liveCfg = await api(`/api/classroom/${ctx.booking.id}/live-config`, { method: 'POST' });
      if (!liveCfg.ok || !liveCfg.wsUrl) return false;
      liveWs = new WebSocket(liveCfg.wsUrl);
      liveWs.onopen = () => {
        setLatencyHud('⚡ Gemini Live Connected (1fps)');
        liveWs.send(JSON.stringify({
          setup: {
            model: liveCfg.model,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: liveCfg.voiceName || 'Aoede' } } }
            },
            systemInstruction: { parts: [{ text: ctx.systemPrompt }] }
          }
        }));
        // Stream 1fps JPEG video frames from child webcam if cameraMode === 'full-1fps'
        if (ctx.engineConfig.cameraMode === 'full-1fps') {
          snapshotTimer = setInterval(() => {
            if (!liveWs || liveWs.readyState !== 1) return;
            const frame = captureWebcamFrame(0.45);
            if (!frame) return;
            const data = frame.replace(/^data:image\/jpeg;base64,/, '');
            liveWs.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: 'image/jpeg', data }] } }));
          }, 1000);
        }
      };
      liveWs.onerror = () => {
        setLatencyHud('⚠️ Live WS fallback → Direct');
        liveWs = null;
      };
      return true;
    } catch (_) {
      return false;
    }
  }

  // Try Simli WebRTC if enabled in Super Admin
  async function connectSimliIfEnabled() {
    if (!ctx || ctx.engineConfig.avatarProvider !== 'simli') return;
    try {
      const r = await api(`/api/classroom/${ctx.booking.id}/simli-token`, { method: 'POST' });
      if (!r.ok) {
        toast(`Simli fallback → Smart 2D (${r.hint || r.reason})`);
      }
    } catch (_) { /* stay on Smart 2D */ }
  }

  // Render active step's game on the left/bottom board
  function renderCurrentGame() {
    const steps = ctx.lessonPlan.steps || [];
    const step = steps[stepIndex] || steps[0];
    const gameDef = (ctx.gameDefinitions || []).find((g) => g.id === step.gameId) || ctx.gameDefinitions[0];

    document.getElementById('cls-step-pill').textContent = `Step ${stepIndex + 1}/${steps.length}`;
    document.getElementById('board-game-emoji').textContent = gameDef.emoji;
    document.getElementById('board-game-name').textContent = gameDef.name;

    const tabs = document.getElementById('board-step-tabs');
    tabs.innerHTML = '';
    steps.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = `step-tab-btn ${i === stepIndex ? 'active' : ''}`;
      b.textContent = `${i + 1}. ${s.emoji || '🎮'}`;
      b.onclick = () => { stepIndex = i; roundIndex = 0; renderCurrentGame(); };
      tabs.appendChild(b);
    });

    const canvas = document.getElementById('game-canvas');
    window.BrightSpeakGames.render(canvas, gameDef, {
      round: roundIndex,
      payload: step.payload || gameDef,
      onEvent: (evt) => {
        if (!evt.noScore) {
          attemptCount += 1;
          if (evt.correct) {
            correctCount += 1;
            stars += 1;
            if (evt.expected) masteredWords.add(evt.expected);
            document.getElementById('cls-stars').textContent = String(stars);
            if (evt.isMilestone && ctx.momentsEnabled) {
              saveSpecialMoment('milestone', `${ctx.student.nickname} nailed "${evt.chosen}" in ${gameDef.name}!`);
            }
            if (!evt.stayRound) {
              setTimeout(() => { roundIndex += 1; renderCurrentGame(); }, 1300);
            }
          } else {
            if (evt.expected) weakWords.add(evt.expected);
          }
          updateAdaptiveBadge();
        }
        const prompt = evt.teacherCueText
          ? `[Video Theater Auto-Pause in "${step.name}"] The video just paused for you to explain! Explain excitedly to ${ctx.student.nickname} in simple English based on this cue: "${evt.teacherCueText}"`
          : `[Board Event in ${gameDef.name}] Child did ${evt.action}: chose "${evt.chosen}" (expected "${evt.expected}", correct=${evt.correct}). React playfully as ${ctx.teacher.name} and guide the next step!`;
        sendTurn(prompt, evt.action === 'charades_act');
      }
    });
  }

  // Setup Smart Auto-Listen / Speech Recognition
  function setupMic() {
    const btn = document.getElementById('btn-mic-toggle');
    const lbl = document.getElementById('mic-status-text');
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

    btn.onclick = () => {
      if (!SR) {
        toast('เบราว์เซอร์นี้ไม่รองรับ SpeechRecognition — พิมพ์ตอบช่องข้างๆ หรือใช้ Chrome/Safari ได้เลยค่ะ');
        return;
      }
      if (isListening && recognition) {
        recognition.stop();
        return;
      }
      recognition = new SR();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => {
        isListening = true;
        btn.classList.add('listening');
        lbl.textContent = 'Listening... 👂';
      };
      recognition.onresult = (e) => {
        const spoken = e.results[0] && e.results[0][0] ? e.results[0][0].transcript : '';
        if (spoken) {
          toast(`🧒 You said: "${spoken}"`);
          sendTurn(`Child spoke aloud: "${spoken}"`, true);
        }
      };
      recognition.onerror = () => { isListening = false; btn.classList.remove('listening'); lbl.textContent = 'Tap to Speak'; };
      recognition.onend = () => { isListening = false; btn.classList.remove('listening'); lbl.textContent = 'Tap to Speak'; };
      recognition.start();
    };
  }

  function startTimer(minutes) {
    remainingSec = Math.max(60, (minutes || 15) * 60);
    clearInterval(timerId);
    const draw = () => {
      const m = String(Math.floor(remainingSec / 60)).padStart(2, '0');
      const s = String(remainingSec % 60).padStart(2, '0');
      const el = document.getElementById('cls-timer');
      if (el) el.textContent = `${m}:${s}`;
    };
    draw();
    timerId = setInterval(() => {
      remainingSec = Math.max(0, remainingSec - 1);
      draw();
      // Auto-launch age/level-appropriate Goodbye Song during the final 75 seconds of class!
      if (remainingSec === 75 && ctx && ctx.lessonPlan) {
        const gbIdx = ctx.lessonPlan.steps.findIndex((s) => s.isGoodbye);
        if (gbIdx >= 0 && stepIndex !== gbIdx) {
          stepIndex = gbIdx;
          roundIndex = 0;
          renderCurrentGame();
          toast('🎵 เหลือเวลา 1 นาทีสุดท้าย — มาถึงช่วงเพลง Goodbye Song ประจำวัยกันแล้วค่ะ!');
          sendTurn(`Class has 1 minute left! Cheerfully announce it is time for our Goodbye Song ("${ctx.lessonPlan.steps[gbIdx].name}") and invite ${ctx.student.nickname} to press Start Music and sing together!`, false);
        }
      }
      if (remainingSec === 0) finishClass();
    }, 1000);
  }

  async function finishClass() {
    if (!ctx) return;
    clearInterval(timerId);
    clearInterval(snapshotTimer);
    if (liveWs) { try { liveWs.close(); } catch (_) {} liveWs = null; }
    if (ringRecorder && ringRecorder.state !== 'inactive') { try { ringRecorder.stop(); } catch (_) {} }
    if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
    if (currentAudio) { try { currentAudio.pause(); } catch (_) {} }

    const acc = attemptCount > 0 ? Math.round((correctCount / attemptCount) * 100) : 85;
    try {
      const done = await api(`/api/classroom/${ctx.booking.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          starsEarned: stars,
          accuracyPct: acc,
          masteredWords: [...masteredWords],
          weakWords: [...weakWords],
          transcript: history.slice(-12)
        })
      });
      window.BrightSpeakGames.burstConfetti(40);
      toast(`🏆 จบคลาส VIP เรียบร้อย! ได้รับ ⭐ ${stars} ดาว · ระดับตอนนี้ Lv.${done.outcome.level}`);
    } catch (e) {
      toast(`บันทึกจบคลาส: ${e.message}`);
    }
    ctx = null;
    if (typeof onExitCb === 'function') onExitCb();
  }

  async function enter(bookingId, onExit) {
    onExitCb = onExit;
    stepIndex = 0;
    roundIndex = 0;
    stars = 0;
    correctCount = 0;
    attemptCount = 0;
    masteredWords = new Set();
    weakWords = new Set();
    history = [];

    const data = await api(`/api/classroom/${bookingId}/start`, { method: 'POST' });
    ctx = data;

    // Paint Teacher Stage (Portrait + Outfit + Random 8-Scene Background!)
    const sceneEl = document.getElementById('teacher-scene-bg');
    sceneEl.style.backgroundImage = `url('${apiBase()}${data.scene.image}'), ${data.scene.gradient}`;
    const portrait = document.getElementById('teacher-portrait-img');
    portrait.src = `${apiBase()}${data.outfit.image}`;
    portrait.onerror = () => {
      // Crisp inline SVG fallback if image hasn't finished generating yet
      portrait.src = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 420"><rect width="360" height="420" fill="none"/><circle cx="180" cy="145" r="78" fill="#fde68a"/><circle cx="152" cy="136" r="9" fill="#0f172a"/><circle cx="208" cy="136" r="9" fill="#0f172a"/><path d="M148 175 Q180 205 212 175" stroke="#0f172a" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M78 420 Q180 250 282 420 Z" fill="${data.outfit.color || '#38bdf8'}"/></svg>`)}`;
    };

    document.getElementById('cls-title').textContent = `${data.scene.emoji} ${data.scene.name}`;
    document.getElementById('cls-teacher-name').textContent = data.teacher.name;
    document.getElementById('cls-outfit-badge').textContent = `👔 ${data.outfit.label}`;
    document.getElementById('cls-engine-badge').textContent = `${data.engineConfig.engineMode} · ${data.engineConfig.ttsProvider}`;
    document.getElementById('cls-stars').textContent = '0';

    updateAdaptiveBadge();
    renderCurrentGame();
    setupMic();
    startTimer(data.booking.durationMin);

    // Populate live 28-Game + Song + Video Theater picker inside classroom!
    const picker = document.getElementById('cls-mode-picker');
    if (picker) {
      const gameOpts = (data.gameDefinitions || [])
        .filter((g) => !['sing-along', 'video-theater'].includes(g.id))
        .map((g) => `<option value="game:${g.id}">${g.emoji} ${g.name} (Lv.${g.minLevel}-${g.maxLevel})</option>`).join('');
      const songOpts = (data.songs || [])
        .map((s) => `<option value="song:${s.id}">${s.emoji} Song: ${s.title} (Lv.${s.minLevel}-${s.maxLevel})</option>`).join('');
      const vidOpts = (data.videoLessons || [])
        .map((v) => `<option value="video:${v.id}">📽️ Video: ${v.title} (Lv.${v.minLevel}-${v.maxLevel})</option>`).join('');
      picker.innerHTML = `<option value="">🎮 เปลี่ยนเกม / เพลง / วิดีโอ (28 โหมด)...</option>` +
        (vidOpts ? `<optgroup label="📽️ VIP Video Theater (ดูคลิป+ครูหยุดอธิบาย)">${vidOpts}</optgroup>` : '') +
        `<optgroup label="🎵 เพลงร้องตามวัย (ABC / Topic / Goodbye)">${songOpts}</optgroup>` +
        `<optgroup label="🎮 เกมโต้ตอบ 26 แบบ (Object ใหม่ไม่ซ้ำ)">${gameOpts}</optgroup>`;
      picker.onchange = () => {
        const val = picker.value;
        picker.value = '';
        if (!val) return;
        const [kind, id] = val.split(':');
        if (kind === 'game') jumpToMode(id);
        else if (kind === 'song') jumpToMode('sing-along', { songId: id });
        else if (kind === 'video') jumpToMode('video-theater', { videoId: id });
      };
    }

    const gbBtn = document.getElementById('btn-goodbye-song');
    if (gbBtn) {
      gbBtn.onclick = () => {
        const gbIdx = ctx.lessonPlan.steps.findIndex((s) => s.isGoodbye);
        if (gbIdx >= 0) {
          stepIndex = gbIdx;
          roundIndex = 0;
          renderCurrentGame();
          sendTurn(`Let us sing our Goodbye Song ("${ctx.lessonPlan.steps[gbIdx].name}") together before finishing class!`, false);
        } else {
          jumpToMode('sing-along', { phase: 'goodbye' });
        }
      };
    }

    document.getElementById('btn-cls-enlarge').onclick = () => {
      document.getElementById('cls-stage').classList.toggle('teacher-enlarged');
    };
    document.getElementById('btn-cls-moment').onclick = () => {
      saveSpecialMoment('manual', `${data.student.nickname} having fun with ${data.teacher.name}!`);
    };
    document.getElementById('btn-cls-end').onclick = () => finishClass();
    document.getElementById('btn-repeat-teacher').onclick = () => {
      const lastSpeech = document.getElementById('cls-speech-text').textContent;
      playTeacherAudio(null, null, lastSpeech);
    };
    document.getElementById('btn-next-step').onclick = () => {
      stepIndex = (stepIndex + 1) % ctx.lessonPlan.steps.length;
      roundIndex = 0;
      renderCurrentGame();
      const s = ctx.lessonPlan.steps[stepIndex];
      sendTurn(`We just switched the board to Step ${stepIndex + 1}: ${s.name}. Introduce this game excitedly in English!`, false);
    };
    document.getElementById('form-quick-chat').onsubmit = (e) => {
      e.preventDefault();
      const inp = document.getElementById('inp-quick-chat');
      const txt = inp.value.trim();
      if (!txt) return;
      inp.value = '';
      sendTurn(`Child said: "${txt}"`, false);
    };

    await startChildCamera();
    await connectSimliIfEnabled();
    await connectGeminiLiveIfEnabled();

    // Teacher opens the class proactively!
    const introCue = data.lessonPlan.isPlacement
      ? `Start Day-1 Welcome & Placement class for ${data.student.nickname}! Greet warmly as ${data.teacher.name} and start Step 1 (${data.lessonPlan.steps[0].name}).`
      : `Start today's VIP class for ${data.student.nickname}! Greet personally as ${data.teacher.name} referencing your personal memory / days since you last met, and launch Step 1 (${data.lessonPlan.steps[0].name})!`;
    sendTurn(introCue, true);
  }

  return { enter, finishClass };
})();
