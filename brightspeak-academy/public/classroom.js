'use strict';

/**
 * BrightSpeak Live Classroom Engine v4:
 * - True Full-Duplex Gemini Live 3.1 (native Thai+English voice, ~0.6s latency, live 16kHz mic + 1fps video + barge-in)
 * - 100% iPadOS / iOS Safari Safe Web Audio playback (unlocked AudioContext -> AnalyserNode -> Lip-Sync)
 * - 60fps Photorealistic Lip-Sync Face Rig (sub-pixel jaw/mouth animation, blinking, eye contact, randomized framing)
 * - Full Simli WebRTC bridge when SIMLI_API_KEY + Face ID are configured
 * - Balanced 50/50 Teacher + Child Video Call Split + Face-to-Face Warm-Up Fullscreen Mode
 */
window.BrightSpeakClassroom = (function () {
  let ctx = null;
  let stepIndex = 0;
  let stepNonce = 0;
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
  let busy = false;
  let onExitCb = null;
  let lastTeacherSpeech = '';
  let lastTeacherAudioB64 = null;
  let lastTeacherAudioMime = null;
  let childCaptionTimer = null;
  let lastTelemetryFlushAt = 0;
  let telemetryFlushTimer = null;
  let pageHideBound = false;
  let lastStepChangedAt = 0;
  let advanceInProgress = false;
  let teacherSpeaking = false;
  let finishing = false;
  let reconnectFallbackTimer = null;
  let pendingHttpTurn = null;
  let enterSeq = 0;

  function isMathClass() {
    return Boolean(ctx && ((ctx.booking && ctx.booking.subject === 'math') || (ctx.lessonPlan && ctx.lessonPlan.subject === 'math')));
  }

  // If the iPad reloads or the tab is closed mid-class, come back to the same activity, stars and clock
  // instead of restarting at game 1 with a fresh 15 minutes.
  const PROGRESS_MAX_AGE_MS = 25 * 60 * 1000;
  function progressKey(bookingId) { return `bs_class_progress_${bookingId}`; }
  function saveProgress() {
    if (!ctx || finishing) return;
    try {
      localStorage.setItem(progressKey(ctx.booking.id), JSON.stringify({
        stepIndex, stars, correctCount, attemptCount, remainingSec,
        mastered: [...masteredWords].slice(-60), weak: [...weakWords].slice(-60),
        mathLog: window.BrightSpeakGames && window.BrightSpeakGames.getMathLog ? window.BrightSpeakGames.getMathLog() : [],
        savedAt: Date.now()
      }));
    } catch (_) {}
  }
  function loadProgress(bookingId) {
    try {
      const p = JSON.parse(localStorage.getItem(progressKey(bookingId)) || 'null');
      if (p && Date.now() - p.savedAt < PROGRESS_MAX_AGE_MS) return p;
    } catch (_) {}
    return null;
  }
  function clearProgress(bookingId) {
    try { localStorage.removeItem(progressKey(bookingId)); } catch (_) {}
  }

  function formatTokShort(n) {
    const v = Number(n) || 0;
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return String(Math.round(v));
  }

  function flushLiveTelemetry(useBeacon = false) {
    if (!ctx || !window.BrightSpeakLive || !window.BrightSpeakLive.getUsageStats) return;
    const stats = window.BrightSpeakLive.getUsageStats();
    if (!stats || (stats.turnsCount === 0 && stats.durationSec < 2)) return;
    lastTelemetryFlushAt = Date.now();
    const payload = {
      sessionKey: stats.sessionKey,
      engineMode: 'gemini-live',
      modelName: stats.modelName,
      brainProvider: `gemini-live:${stats.modelName}`,
      ttsProvider: 'gemini-live-audio',
      avatarProvider: (ctx.engineConfig && ctx.engineConfig.avatarProvider) || 'smart-2d',
      cameraMode: (ctx.engineConfig && ctx.engineConfig.cameraMode) || 'full-1fps',
      turnsCount: Math.max(1, stats.turnsCount),
      inputTokens: stats.inputTokens,
      outputTokens: stats.outputTokens,
      cachedTokens: stats.cachedTokens,
      tokenDetails: stats.tokenDetails,
      compressionEnabled: stats.compressionEnabled,
      lastContextTokens: stats.lastContextTokens,
      peakContextTokens: stats.peakContextTokens,
      videoFramesSent: stats.videoFramesSent,
      ttftMs: stats.avgTtftMs || 0,
      totalMs: stats.avgTtftMs || 0,
      costThb: stats.costThb,
      durationSec: stats.durationSec
    };
    const url = `${apiBase()}/api/classroom/${ctx.booking.id}/telemetry`;
    if (useBeacon && navigator.sendBeacon) {
      try {
        const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        navigator.sendBeacon(url, blob);
        return;
      } catch (_) {}
    }
    fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(() => {});
  }

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  let apiBustSeq = 0;
  async function api(path, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase();
    let reqPath = path;
    if (method === 'GET' || method === 'HEAD') {
      const sep = reqPath.includes('?') ? '&' : '?';
      reqPath = `${reqPath}${sep}_t=${Date.now()}_${++apiBustSeq}`;
    }
    const res = await fetch(`${apiBase()}${reqPath}`, {
      credentials: 'same-origin',
      cache: 'no-store',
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
    if (!text) return;
    lastTeacherSpeech = text;
    const el = document.getElementById('cls-speech-text');
    if (el) el.textContent = text;
    if (window.BrightSpeakAvatar) window.BrightSpeakAvatar.setEmotion(emotion);
    const stickerMap = { excited: '🌟', teasing: '😜', strict_funny: '🤨', surprised: '😮', happy: '💖' };
    if (stickerMap[emotion]) showSticker(stickerMap[emotion]);
  }

  function setChildCaption(text) {
    const pill = document.getElementById('child-speech-pill');
    if (!pill) return;
    if (!text) { pill.classList.add('hidden'); return; }
    pill.textContent = `🧒 ${text}`;
    pill.classList.remove('hidden');
    clearTimeout(childCaptionTimer);
    childCaptionTimer = setTimeout(() => pill.classList.add('hidden'), 5500);
  }

  function setLatencyHud(text) {
    const el = document.getElementById('cls-latency-hud');
    if (el) el.textContent = text;
  }

  function updateAudioUnlockBanner(state) {
    const banner = document.getElementById('audio-unlock-banner');
    if (!banner) return;
    banner.classList.toggle('hidden', state === 'running');
  }

  function updateAdaptiveBadge() {
    const el = document.getElementById('cls-adaptive-badge');
    if (!el || !ctx) return;
    let lvLabel;
    if (isMathClass()) {
      const mSub = ctx.student && ctx.student.subjects && ctx.student.subjects.math;
      const code = (ctx.lessonPlan && ctx.lessonPlan.levelCode) || (mSub && mSub.code) || 'M0';
      const grade = mSub && mSub.grade ? ` (${mSub.grade})` : '';
      lvLabel = `🔢 คณิต ${code}${grade}`;
    } else {
      const enSub = ctx.student && ctx.student.subjects && ctx.student.subjects.english;
      const preset = (ctx.engineConfig && ctx.engineConfig.curriculumDifficultyPreset) || 'age';
      const effLv = enSub ? Number(enSub.level) : (preset === 'starter' ? 0 : (Number(ctx.student.level) || 0));
      const code = enSub && enSub.code ? enSub.code : (effLv === 0 ? 'Starter' : `Lv.${effLv}`);
      lvLabel = effLv === 0 ? `🌱 ${code} (เริ่มต้นจากศูนย์)` : `🎓 Lv.${effLv} · ${code}`;
    }
    if (attemptCount === 0) {
      el.textContent = `${lvLabel} · พร้อมเรียนรู้`;
      return;
    }
    const acc = Math.round((correctCount / attemptCount) * 100);
    const trend = acc >= 85 ? '⭐ ยอดเยี่ยม!' : acc < 55 ? '🌱 ค่อยๆ ไปด้วยกัน' : '🎯 กำลังดีเลย';
    el.textContent = `${lvLabel} · ${trend} (${acc}%)`;
  }

  // Capture JPEG snapshot from child's webcam (used by Gemini Live 1fps & Snapshot Vision)
  function captureWebcamFrame(quality = 0.5) {
    const vid = document.getElementById('child-webcam');
    if (!vid || !vid.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const g = c.getContext('2d');
    g.drawImage(vid, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  }

  // Start child webcam + echo-cancelled mic + Circular Ring Buffer Recorder
  async function startChildCamera() {
    const vid = document.getElementById('child-webcam');
    const badge = document.getElementById('pip-vision-badge');
    const recDot = document.getElementById('pip-rec-dot');
    const mode = (ctx && ctx.engineConfig && ctx.engineConfig.cameraMode) || 'full-1fps';
    const liveVidSec = (ctx && ctx.engineConfig && Number(ctx.engineConfig.liveVideoIntervalSec)) || 4;
    if (badge) {
      badge.textContent = mode === 'full-1fps'
        ? (liveVidSec <= 1 ? '👁️ AI Live 1fps' : `👁️ AI Live (${liveVidSec}s ประหยัด)`)
        : mode === 'snapshot' ? '📸 AI Snap' : '📷 Mirror';
    }
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      if (vid) {
        vid.srcObject = localStream;
        vid.play().catch(() => {});
      }

      // Rolling 20-second ring buffer for Special Moments (if enabled & supported by browser)
      if (ctx.momentsEnabled && typeof MediaRecorder !== 'undefined') {
        try {
          const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
            ? 'video/webm;codecs=vp8,opus'
            : MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
          ringRecorder = new MediaRecorder(localStream, { mimeType: mime, videoBitsPerSecond: 350000 });
          ringChunks = [];
          ringRecorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              ringChunks.push(ev.data);
              if (ringChunks.length > 10) ringChunks.shift();
            }
          };
          ringRecorder.start(2000);
          if (recDot) recDot.classList.remove('hidden');
        } catch (_) { /* Safari MediaRecorder codec fallback */ }
      }
    } catch (_) {
      if (badge) badge.textContent = '📷 ไม่พบกล้อง/ไมค์';
    }
  }

  async function saveSpecialMoment(tag = 'special', caption = 'Special classroom moment!') {
    if (!ctx || !ctx.momentsEnabled) return toast('ปิดการอัดคลิป Special Moments ไว้สำหรับบ้านนี้ค่ะ');
    if (!ringChunks.length) return toast('กำลังเก็บบัฟเฟอร์กล้อง (รอสัก 4 วินาทีแล้วลองใหม่ค่ะ)');
    try {
      const mime = (ringRecorder && ringRecorder.mimeType) || 'video/webm';
      const blob = new Blob(ringChunks.slice(-9), { type: mime });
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
          mimeType: mime,
          durationSec: ringChunks.length * 2
        })
      });
      toast(`🎬 บันทึกคลิป Special Moment ("${caption}") เก็บให้ผู้ปกครองแล้ว!`);
    } catch (e) {
      toast(`บันทึกคลิปไม่สำเร็จ: ${e.message}`);
    }
  }

  // Send a turn: uses REAL Gemini Live WebSocket (~0.6s) when connected, else fast HTTP Direct/Gateway!
  async function sendTurn(userMessage, includeSnapshot = false) {
    if (!ctx) return;

    // Path 1: True Gemini Live WebSocket is active (or briefly reconnecting — the cue is queued for the same voice)
    if (window.BrightSpeakLive && (window.BrightSpeakLive.isLiveConnected() || window.BrightSpeakLive.isReconnecting())) {
      history.push({ role: 'user', content: userMessage });
      window.BrightSpeakLive.sendTextCue(userMessage);
      return;
    }

    // Path 2: HTTP Brain + TTS Mode (Gateway Hydrogen / Direct Gemini) with iPad-safe Web Audio playback!
    if (busy) {
      // Queue latest cue so rapid game taps are never silently lost!
      pendingHttpTurn = { userMessage, includeSnapshot };
      return;
    }
    busy = true;
    const mode = ctx.engineConfig.engineMode;
    setLatencyHud(`⏳ กำลังคิด...`);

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
      if (!ctx || finishing) return;
      history.push({ role: 'user', content: userMessage });
      history.push({ role: 'assistant', content: res.speech });

      const t = res.telemetry || {};
      setLatencyHud(`⚡ ${(t.totalMs / 1000).toFixed(2)}s · ฿${Number(t.costThb || 0).toFixed(2)} · ${t.brainProvider || mode}`);
      setTeacherSpeech(res.speech, res.emotion || 'happy');

      if (res.classroomEvent && res.classroomEvent.type) {
        const evIcon = res.classroomEvent.type === 'friends_joined' ? '👯' : res.classroomEvent.type === 'stand_in' ? '😄' : '✨';
        showSticker(evIcon);
        toast(`${evIcon} ${res.classroomEvent.note || 'Teacher spotted a special guest!'}`);
      }

      if (res.boardAction) handleBoardAction(res.boardAction);

      lastTeacherAudioB64 = res.audioBase64 || null;
      lastTeacherAudioMime = res.mimeType || null;
      if (window.BrightSpeakLive) {
        await window.BrightSpeakLive.playEncodedAudio(
          res.audioBase64,
          res.mimeType,
          res.speech,
          ctx.student.level <= 2 ? 0.85 : 0.94
        );
      }
    } catch (e) {
      if (!ctx || finishing) return;
      setLatencyHud('⚠️ Fallback');
      setTeacherSpeech(isMathClass() ? 'เก่งมากเลย! ลองทำข้อต่อไปกันนะ!' : 'เก่งมากเลย! ลองกดเล่นอันต่อไปกันนะ! Let us try the next one!', 'happy');
      toast(`AI Turn note: ${e.message}`);
    } finally {
      busy = false;
      const queued = pendingHttpTurn;
      pendingHttpTurn = null;
      if (queued && ctx && !finishing) {
        setTimeout(() => { if (ctx && !finishing) sendTurn(queued.userMessage, queued.includeSnapshot); }, 120);
      }
    }
  }

  // Finite lesson plan: activities in order -> Goodbye Song -> class ends (early if the child is fast).
  function getNextStepInfo() {
    if (!ctx || !ctx.lessonPlan || !Array.isArray(ctx.lessonPlan.steps)) return null;
    const steps = ctx.lessonPlan.steps;
    const cur = steps[stepIndex];
    if (cur && cur.isGoodbye) {
      return { stepNumber: steps.length + 1, index: -1, name: 'จบคลาสวันนี้ · สรุปผลการเรียน', emoji: '🎓', isClassEnd: true };
    }
    const gbIdx = steps.findIndex((st) => st.isGoodbye);
    for (let i = stepIndex + 1; i < steps.length; i += 1) {
      const st = steps[i];
      // Out of time: skip straight to the Goodbye Song
      if (!st.isGoodbye && gbIdx >= 0 && remainingSec <= 90) break;
      return { stepNumber: i + 1, index: i, name: st.name, emoji: st.emoji || '🎮', isGoodbye: Boolean(st.isGoodbye) };
    }
    if (gbIdx >= 0 && gbIdx !== stepIndex) {
      const st = steps[gbIdx];
      return { stepNumber: gbIdx + 1, index: gbIdx, name: st.name, emoji: st.emoji || '🎵', isGoodbye: true };
    }
    return { stepNumber: steps.length + 1, index: -1, name: 'จบคลาสวันนี้ · สรุปผลการเรียน', emoji: '🎓', isClassEnd: true };
  }

  async function advanceToNextStep(notifyTeacher = true, { fromTool = false, force = false } = {}) {
    if (!ctx) return { ok: false, error: 'Class not active' };
    if (advanceInProgress) {
      return { ok: false, blocked: true, reason: 'Already transitioning to the next game — please wait a moment!' };
    }
    const now = Date.now();
    // Anti-cascade protection: never allow rapid double-jumps within 2.5 seconds!
    if (now - lastStepChangedAt < 2500) {
      return { ok: false, blocked: true, reason: 'Just switched to this game moments ago — play this game first!' };
    }
    if (fromTool) {
      const curSnap = (window.BrightSpeakGames && window.BrightSpeakGames.getBoardState && window.BrightSpeakGames.getBoardState()) || {};
      const isDone = window.BrightSpeakGames && window.BrightSpeakGames.isCompleted && window.BrightSpeakGames.isCompleted();
      const boardHasNoClickableItems = curSnap.phase !== 'completed'
        && curSnap.clickableCount === 0
        && Array.isArray(curSnap.visibleItems) && curSnap.visibleItems.length === 0;
      if (!isDone && !boardHasNoClickableItems) {
        if (!force || (now - lastStepChangedAt < 15000)) {
          return {
            ok: false,
            blocked: true,
            reason: 'The current game is NOT finished yet! The board DID NOT change.',
            instruction: 'STOP: The screen DID NOT change! Do NOT pretend you flipped the page or invent another game/topic (like Space or Sun)! Stay strictly on the CURRENT ACTIVE TARGET shown in summary below.',
            currentBoard: curSnap,
            summary: formatBoardSnapshotForAI()
          };
        }
      } else if (isDone) {
        const winAt = (window.BrightSpeakGames && window.BrightSpeakGames.getCompletedAtMs && window.BrightSpeakGames.getCompletedAtMs()) || 0;
        const cfgSec = Number((ctx.engineConfig && ctx.engineConfig.victoryScreenSec) ?? 8);
        const minHoldMs = cfgSec > 0 ? Math.min(4500, cfgSec * 550) : 3500;
        if (winAt > 0 && (now - winAt) < minHoldMs) {
          return {
            ok: true,
            celebrating: true,
            message: `Victory Trophy screen is celebrating right now! Praise the child warmly — the board will smoothly open the next game in a few seconds.`,
            summary: formatBoardSnapshotForAI()
          };
        }
      }
    }

    const next = getNextStepInfo();
    if (!next) return { ok: false, error: 'No next step available' };

    advanceInProgress = true;
    try {
      if (next.isClassEnd) {
        setTimeout(() => finishClass('lesson-complete'), 300);
        return { ok: true, classEnding: true, message: 'All planned activities are done — the class is closing now. Say a short warm goodbye only.' };
      }

      if (next.index >= 0) {
        stepIndex = next.index;
        stepNonce += 1;
        lastStepChangedAt = Date.now();
        renderCurrentGame(true);
        saveProgress();
        const s = ctx.lessonPlan.steps[stepIndex];
        if (notifyTeacher) {
          const extra = s.isGoodbye
            ? `[SYSTEM: GOODBYE_TIME]\n${formatBoardSnapshotForAI()}\nAll activities are done — time for our Goodbye Song ("${s.name}")! Tell ${ctx.student.nickname} in 1 short sentence, then call board_start_song() and sing it line by line together.`
            : `${formatBoardSnapshotForAI()}\nWe just moved to the NEXT GAME: Step ${stepIndex + 1} "${s.name}"! Welcome ${ctx.student.nickname} to it in 1-2 short simple sentences and start it exactly as described in HOW THIS GAME WORKS (for a song: explain first — the music stays off until you call board_start_song()).`;
          sendTurn(extra, false);
        }
        return { ok: true, stepNumber: stepIndex + 1, name: s.name, board: window.BrightSpeakGames.getBoardState(), summary: formatBoardSnapshotForAI() };
      }
      return { ok: false, error: 'Could not determine next step' };
    } finally {
      advanceInProgress = false;
    }
  }

  function replayCurrentStep() {
    if (!ctx) return;
    stepNonce += 1;
    renderCurrentGame(true);
    window.BrightSpeakGames.shuffleToQuiz();
    const s = ctx.lessonPlan.steps[stepIndex];
    sendTurn(`${formatBoardSnapshotForAI()}\nThe child wants a quick randomized replay of "${s.name}"! Cards are freshly shuffled — ask the first random target cheerfully in 1 short sentence!`, false);
  }

  function formatBoardSnapshotForAI() {
    if (!ctx) return '';
    const steps = (ctx.lessonPlan && ctx.lessonPlan.steps) || [];
    const step = steps[stepIndex] || steps[0] || {};
    const snap = (window.BrightSpeakGames && window.BrightSpeakGames.getBoardState()) || {};
    const visItems = snap.visibleItems || [];
    const itemsList = visItems
      .map((it) => `${it.word}${it.th ? ` (${it.th})` : ''}`)
      .join(', ');
    const targetTxt = snap.currentTarget
      ? `${snap.currentTarget.word}${snap.currentTarget.th ? ` (${snap.currentTarget.th})` : ''}${snap.currentTarget.clue ? ` — "${snap.currentTarget.clue}"` : ''}`
      : 'None';
    const remMin = Math.max(1, Math.ceil(remainingSec / 60));
    const gbIdx = steps.findIndex((st) => st.isGoodbye);
    const activitiesLeft = steps.slice(stepIndex + 1).filter((st) => !st.isGoodbye).length;
    const progressLine = step.isGoodbye
      ? `LESSON PROGRESS: Final Goodbye Song (all ${Math.max(0, steps.length - 1)} activities done). ~${remMin} min left on the clock — the class ends right after this song, even if time remains.`
      : `LESSON PROGRESS: Activity ${stepIndex + 1} of ${gbIdx >= 0 ? gbIdx : steps.length} (${activitiesLeft} more after this, then the Goodbye Song). ~${remMin} min left on the clock. Play each planned activity ONCE to completion — NEVER invent extra games, repeat rounds or stall to fill time; finishing early is GOOD.`;
    const phaseLabel = snap.phase === 'learn'
      ? `PHASE 1: LEARN & REPEAT ONCE (${snap.round || 1}/${snap.totalRounds || 1}) — Introduce each word ONCE, call board_mark_spoken_correct(word, heard) when child repeats (the board checks pronunciation — if accepted:false, coach one more try), NEVER loop back to already-taught words!`
      : snap.phase === 'completed'
        ? `PHASE 3: GAME COMPLETE! Trophy & Stats Celebration screen is showing! Cheer warmly for ${ctx.student.nickname} without rushing!`
        : snap.supportsLearnPhase
          ? `PHASE 2: RANDOM QUIZ (${snap.round || 1}/${snap.totalRounds || 1}) — Cards are SHUFFLED! Ask child to find/answer the current random target!`
          : `PLAYING (${snap.round || 1}/${snap.totalRounds || 1}) — follow HOW THIS GAME WORKS below.`;
    // IMPORTANT: NEVER leak future game names/topics while playing the current game (prevents AI hallucinating future steps!)
    const next = snap.phase === 'completed' ? getNextStepInfo() : null;
    const mp = snap.mathProblem;
    const mathLines = mp ? [
      `MATH PROBLEM ${mp.number} (skill: ${mp.skill}): "${mp.prompt.th}"${mp.expr ? ` [${mp.expr}]` : ''}`,
      `Answer choices on screen: ${mp.choices.join(' | ')}${mp.ruledOut.length ? ` — already ruled out (wrong taps): ${mp.ruledOut.join(', ')}` : ''}`,
      `CORRECT ANSWER (for YOU only — never say it before the child has tried; never compute your own): ${mp.answer}`,
      `Wrong tries on this problem: ${mp.wrongTries} · hints shown: ${mp.hintsShown}${mp.nextHint ? ` · next hint: "${mp.nextHint}"` : ''}`,
      `Worked solution (use only after the child answers, or when solving together): ${mp.explain}`
    ] : [];
    if (snap.lastSolved) mathLines.push(`Previous problem (just solved): "${snap.lastSolved.prompt}" → ${snap.lastSolved.answer} (${snap.lastSolved.explain})`);
    const lines = [
      `[BOARD_STATE] Step ${stepIndex + 1}/${steps.length}: "${snap.gameName || step.name || 'Board'}" (gameId=${snap.gameId || step.gameId})`,
      phaseLabel,
      progressLine,
      snap.howToPlay ? `HOW THIS GAME WORKS: ${snap.howToPlay}` : '',
      snap.progressNote ? `GAME PROGRESS: ${snap.progressNote}` : '',
      snap.mascot ? `Character on screen: ${snap.mascot}` : '',
      snap.introStory ? `Scene intro: ${snap.introStory}` : '',
      itemsList ? `EXACT CLICKABLE items visible on screen RIGHT NOW (${visItems.length}): ${itemsList}` : (snap.phase === 'completed' ? 'Board is showing the Trophy Celebration screen.' : 'WARNING: 0 clickable items currently visible — call get_current_board() or board_next_step()!'),
      snap.taughtWords && snap.taughtWords.length ? `Already taught in Learn phase (DO NOT REPEAT!): ${snap.taughtWords.join(', ')}` : '',
      snap.completedWords && snap.completedWords.length ? `Already answered/popped in Quiz phase (GONE/DONE — DO NOT RE-ASK!): ${snap.completedWords.join(', ')}` : '',
      snap.remainingWords && snap.remainingWords.length ? `Remaining unasked targets: ${snap.remainingWords.join(', ')}` : '',
      ...mathLines,
      mp ? '' : `CURRENT ACTIVE TARGET ON BOARD: ${targetTxt}`,
      next ? (next.isClassEnd ? 'After this celebration the class ENDS (all activities done) — say a warm goodbye, start nothing new.' : `Next game after celebration finishes: ${next.emoji} ${next.name}`) : '',
      `STRICT GROUNDING & SYNC RULE: ONLY ask about CURRENT ACTIVE TARGET from the visible clickable items above (or call board_set_target / board_shuffle_quiz FIRST). NEVER invent or pretend to switch to another scene/word (like Space, Sun, etc.) that is NOT in "EXACT CLICKABLE items visible on screen RIGHT NOW"! If the student says an item is missing or gone, ALWAYS call get_current_board() first and follow what is REALLY on screen!`
    ].filter(Boolean);
    return lines.join('\n');
  }

  function ensureBoardVisible() {
    const stage = document.getElementById('cls-stage');
    if (stage && stage.classList.contains('face-to-face')) {
      stage.classList.remove('face-to-face');
      updateF2fButton();
    }
  }

  async function handleLiveToolCall(name, args = {}) {
    if (!ctx) return { ok: false, error: 'Class not active' };
    const steps = (ctx.lessonPlan && ctx.lessonPlan.steps) || [];

    if (name === 'board_show_teach_card') {
      ensureBoardVisible();
      const shown = window.BrightSpeakGames.showTeachCard({
        word: args.word || '',
        thaiHint: args.thaiHint || '',
        exampleSentence: args.exampleSentence || ''
      });
      return { ok: shown, shownWord: args.word, board: window.BrightSpeakGames.getBoardState() };
    }
    if (name === 'board_hide_teach_card') {
      window.BrightSpeakGames.hideTeachCard();
      return { ok: true, board: window.BrightSpeakGames.getBoardState() };
    }
    if (name === 'board_highlight_item') {
      ensureBoardVisible();
      const style = args.style === 'glow' ? 'glow' : 'circle';
      const hit = window.BrightSpeakGames.highlightWord(args.word || '', style);
      return { ok: hit, highlighted: args.word, style, board: window.BrightSpeakGames.getBoardState() };
    }
    if (name === 'board_set_target') {
      ensureBoardVisible();
      const res = window.BrightSpeakGames.setTarget(args.word || 'random', {
        mode: args.mode || undefined,
        circleHint: Boolean(args.circleHint)
      });
      return { ...res, summary: formatBoardSnapshotForAI() };
    }
    if (name === 'board_shuffle_quiz') {
      ensureBoardVisible();
      const board = window.BrightSpeakGames.shuffleToQuiz();
      toast('🎲 สลับการ์ดและเริ่มสุ่มคำถามแล้ว!');
      return { ok: true, shuffled: true, board, summary: formatBoardSnapshotForAI() };
    }
    if (name === 'board_mark_spoken_correct') {
      ensureBoardVisible();
      // Pronunciation gate: the board double-checks the teacher's "correct" against the child's own mic transcript
      const speech = {
        heard: args.heard || '',
        transcript: (window.BrightSpeakLive && window.BrightSpeakLive.getRecentChildSpeech) ? window.BrightSpeakLive.getRecentChildSpeech(15000) : '',
        level: (ctx && ctx.engineConfig && ctx.engineConfig.pronunciationStrictness) || 'standard'
      };
      const res = window.BrightSpeakGames.markSpokenCorrect(args.word || '', speech);
      const pron = res.pronunciation || null;
      if (pron && pron.target && (res.accepted === false || pron.effort)) {
        weakWords.add(pron.target);
        if (res.accepted === false) attemptCount += 1;
        updateAdaptiveBadge();
      }
      if (res.accepted !== false && window.BrightSpeakLive && window.BrightSpeakLive.markChildSpeechCheckpoint) {
        window.BrightSpeakLive.markChildSpeechCheckpoint();
      }
      if (res.awardedStar) {
        stars += 1;
        attemptCount += 1;
        correctCount += 1;
        if (res.markedWord && !(pron && pron.effort)) masteredWords.add(res.markedWord);
        document.getElementById('cls-stars').textContent = String(stars);
        updateAdaptiveBadge();
      }
      if (res.gameCompleted) {
        stars += 2;
        document.getElementById('cls-stars').textContent = String(stars);
        toast('🏆 จบเกมนี้แล้ว! +2 ดาวโบนัส — พร้อมไปเกมถัดไป!');
      }
      return { ...res, totalStars: stars, summary: formatBoardSnapshotForAI() };
    }
    if (name === 'board_check_answer') {
      ensureBoardVisible();
      const res = window.BrightSpeakGames.checkMathAnswer ? window.BrightSpeakGames.checkMathAnswer(args.spoken || args.answer || '') : { ok: false, error: 'Not available' };
      if (res.awardedStar) {
        stars += 1; attemptCount += 1; correctCount += 1;
        document.getElementById('cls-stars').textContent = String(stars);
      } else if (res.correct === false && !res.unclear) {
        attemptCount += 1;
      }
      if (res.gameCompleted && res.correct) {
        stars += 2;
        document.getElementById('cls-stars').textContent = String(stars);
        toast('🏆 ทำครบทุกข้อแล้ว! +2 ดาวโบนัส');
      }
      updateAdaptiveBadge();
      saveProgress();
      return { ...res, totalStars: stars, summary: formatBoardSnapshotForAI() };
    }
    if (name === 'board_show_hint') {
      ensureBoardVisible();
      const res = window.BrightSpeakGames.showMathHint ? window.BrightSpeakGames.showMathHint() : { ok: false, error: 'Not available' };
      return { ...res, summary: formatBoardSnapshotForAI() };
    }
    if (name === 'board_next_round') {
      ensureBoardVisible();
      const res = window.BrightSpeakGames.advanceRound({ notifyTeacher: false });
      if (res.gameCompleted) {
        stars += 2;
        document.getElementById('cls-stars').textContent = String(stars);
        toast('🏆 จบเกมนี้แล้ว! +2 ดาวโบนัส — เรียก board_next_step เพื่อไปเกมถัดไปได้เลย!');
      }
      return { ...res, summary: formatBoardSnapshotForAI() };
    }
    if (name === 'board_next_step') {
      ensureBoardVisible();
      return await advanceToNextStep(false, { fromTool: true, force: Boolean(args.force) });
    }
    if (name === 'board_switch_step') {
      ensureBoardVisible();
      const num = Math.max(1, Math.min(steps.length, Number(args.stepNumber) || 1));
      if (num - 1 === stepIndex) {
        return { ok: true, stepNumber: num, unchanged: true, summary: formatBoardSnapshotForAI() };
      }
      // Same rules as board_next_step: the teacher can't jump away from (or back to) games mid-play
      const curDone = window.BrightSpeakGames.isCompleted && window.BrightSpeakGames.isCompleted();
      if (!curDone || num - 1 < stepIndex) {
        return {
          ok: false,
          blocked: true,
          reason: curDone ? 'Finished steps cannot be replayed.' : 'The current game is NOT finished yet! The board DID NOT change.',
          summary: formatBoardSnapshotForAI()
        };
      }
      stepIndex = num - 1;
      stepNonce += 1;
      lastStepChangedAt = Date.now();
      renderCurrentGame(true);
      saveProgress();
      return { ok: true, stepNumber: num, board: window.BrightSpeakGames.getBoardState(), summary: formatBoardSnapshotForAI() };
    }
    if (name === 'board_award_star') {
      stars += 1;
      document.getElementById('cls-stars').textContent = String(stars);
      if (window.BrightSpeakGames.playSfx) window.BrightSpeakGames.playSfx('star');
      window.BrightSpeakGames.burstConfetti(28);
      showSticker('⭐');
      if (args.reason) toast(`⭐ +1 ดาว! ${args.reason}`);
      return { ok: true, totalStars: stars };
    }
    if (name === 'board_video_control') {
      ensureBoardVisible();
      const action = String(args.action || 'play').toLowerCase();
      window.BrightSpeakGames.controlVideo(action);
      return { ok: true, action, board: window.BrightSpeakGames.getBoardState() };
    }
    if (name === 'board_start_song') {
      ensureBoardVisible();
      const started = window.BrightSpeakGames.startSong();
      const board = window.BrightSpeakGames.getBoardState();
      return {
        ok: started,
        board,
        instruction: started
          ? `Song started at line 1: "${board.currentTarget ? board.currentTarget.word : ''}". Sing/chant it slowly with rhythm, the child sings it back, then call board_mark_spoken_correct() for the next line.`
          : 'This board is not a song.',
        summary: formatBoardSnapshotForAI()
      };
    }
    if (name === 'get_current_board') {
      return {
        ok: true,
        stepNumber: stepIndex + 1,
        totalSteps: steps.length,
        remainingMin: Math.max(1, Math.ceil(remainingSec / 60)),
        board: window.BrightSpeakGames.getBoardState(),
        summary: formatBoardSnapshotForAI()
      };
    }
    return { ok: false, error: `Unknown tool: ${name}` };
  }

  function handleBoardAction(act) {
    if (!act || !act.type) return;
    if (act.type === 'award_star') {
      stars += Number(act.stars) || 1;
      document.getElementById('cls-stars').textContent = String(stars);
      window.BrightSpeakGames.burstConfetti();
    } else if (act.type === 'switch_game' && act.gameId) {
      const idx = ctx.lessonPlan.steps.findIndex((s) => s.gameId === act.gameId);
      if (idx >= 0) { stepIndex = idx; stepNonce += 1; renderCurrentGame(true); }
    } else if (act.type === 'highlight' && act.target) {
      window.BrightSpeakGames.highlightWord(act.target, 'circle');
    } else if (act.type === 'next_round') {
      window.BrightSpeakGames.advanceRound({ notifyTeacher: false });
    } else if (act.type === 'next_step') {
      advanceToNextStep(false);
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

  async function jumpToMode(gameId, extra = {}, notifyTeacher = true) {
    if (!ctx) return;
    const stage = document.getElementById('cls-stage');
    if (stage && stage.classList.contains('face-to-face')) {
      stage.classList.remove('face-to-face');
      updateF2fButton();
    }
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
        rounds: 4,
        payload: res.payload
      });
      stepIndex = ctx.lessonPlan.steps.length - 1;
      stepNonce += 1;
      renderCurrentGame(true);
      saveProgress();
      if (notifyTeacher) {
        sendTurn(`${formatBoardSnapshotForAI()}\nWe just switched the board to "${label}". Warmly introduce this brand-new activity in 1-2 short Thai+English sentences and introduce the FIRST circled word/item on screen!`, false);
      }
    } catch (e) {
      toast(`สลับกิจกรรมไม่สำเร็จ: ${e.message}`);
    }
  }

  function updateF2fButton() {
    const stage = document.getElementById('cls-stage');
    const btn = document.getElementById('btn-cls-f2f');
    if (!stage || !btn) return;
    const isF2f = stage.classList.contains('face-to-face');
    btn.textContent = isF2f ? '🎮 เปิดกระดานเกม' : '💬 คุยสดเต็มจอ';
  }

  function updateMicButtonUI() {
    const btn = document.getElementById('btn-mic-toggle');
    const lbl = document.getElementById('mic-status-text');
    if (!btn || !lbl) return;
    const live = window.BrightSpeakLive && window.BrightSpeakLive.isLiveConnected();
    if (live) {
      const muted = window.BrightSpeakLive.isMicMuted();
      btn.classList.toggle('listening', !muted);
      btn.classList.toggle('muted', muted);
      lbl.textContent = muted ? '🔇 ปิดไมค์อยู่ (แตะเปิด)' : '🎙️ ไมค์สดเปิดอยู่ (พูดได้เลย!)';
      if (window.BrightSpeakAvatar) window.BrightSpeakAvatar.setListening(!muted);
    } else {
      btn.classList.toggle('listening', isListening);
      btn.classList.remove('muted');
      lbl.textContent = isListening ? '👂 กำลังฟัง...' : '🎤 แตะเพื่อพูด (ไทย/อังกฤษ)';
      if (window.BrightSpeakAvatar) window.BrightSpeakAvatar.setListening(isListening);
    }
  }

  // Connect true Gemini Live WebSocket (Models: gemini-3.1-flash-live-preview / 2.5 Native Audio)
  async function connectGeminiLiveIfEnabled(seq = enterSeq) {
    if (!ctx || finishing || seq !== enterSeq || ctx.engineConfig.engineMode !== 'gemini-live') return false;
    if (!window.BrightSpeakLive) return false;
    try {
      setLatencyHud('🔌 เชื่อม Gemini Live...');
      const liveCfg = await api(`/api/classroom/${ctx.booking.id}/live-config`, { method: 'POST' });
      if (!ctx || finishing || seq !== enterSeq) return false;
      if (!liveCfg.ok || !liveCfg.wsUrl) return false;

      const connected = await window.BrightSpeakLive.connect(liveCfg, {
        mediaStream: localStream,
        captureFrameFn: captureWebcamFrame,
        cameraMode: ctx.engineConfig.cameraMode || 'full-1fps'
      });
      if (!ctx || finishing || seq !== enterSeq) {
        window.BrightSpeakLive.disconnect();
        return false;
      }
      if (connected) {
        const compBadge = liveCfg.contextWindowCompression ? ' · 🗜️ประหยัดบริบท' : '';
        document.getElementById('cls-engine-badge').textContent = `⚡ Gemini Live 3.1${compBadge}`;
        updateMicButtonUI();
        clearInterval(telemetryFlushTimer);
        telemetryFlushTimer = setInterval(() => {
          if (window.BrightSpeakLive && window.BrightSpeakLive.isLiveConnected()) {
            flushLiveTelemetry(false);
          }
        }, 25000);
        return true;
      }
      setLatencyHud('⚠️ Live fallback → Direct');
      return false;
    } catch (e) {
      setLatencyHud('⚠️ Live fallback → Direct');
      return false;
    }
  }

  // A fresh Live session has no memory of the class so far — hand the teacher the board and the last few lines
  function sendLiveRecapCue() {
    if (!ctx || !window.BrightSpeakLive) return;
    const recent = history.slice(-6)
      .map((h) => `${h.role === 'assistant' ? 'Teacher' : 'Board/Child'}: ${String(h.content || '').split('\n').filter((ln) => !ln.startsWith('[') && ln.trim()).slice(-1)[0] || ''}`)
      .filter((ln) => !/:\s*$/.test(ln))
      .join('\n');
    window.BrightSpeakLive.sendTextCue(`[SYSTEM: CALL_RECONNECTED] The video call dropped for a moment and you are back. You are in the MIDDLE of class with ${ctx.student.nickname} — do NOT greet again or restart. Say a tiny "Sorry, I'm back!" and continue exactly where the board is now.\n${formatBoardSnapshotForAI()}${recent ? `\nLast moments of class:\n${recent}` : ''}`);
  }

  // Try real Simli WebRTC if enabled & key configured in Super Admin
  async function connectSimliIfEnabled() {
    if (!ctx || ctx.engineConfig.avatarProvider !== 'simli') return false;
    try {
      const r = await api(`/api/classroom/${ctx.booking.id}/simli-token`, { method: 'POST' });
      if (r.ok && r.sessionToken && window.BrightSpeakAvatar) {
        const ok = await window.BrightSpeakAvatar.connectSimli(
          r.sessionToken,
          document.getElementById('simli-video'),
          document.getElementById('simli-audio')
        );
        if (ok) {
          toast('✨ เชื่อมต่อ Simli Real-Time Lip-Sync เรียบร้อย!');
          return true;
        }
      }
      // Stay silently on upgraded 60fps Photorealistic Lip-Sync Face Rig (no distracting error!)
      return false;
    } catch (_) {
      return false;
    }
  }

  function applyBoardControlsVisibility() {
    const showControls = Boolean(ctx && ctx.engineConfig && ctx.engineConfig.showStudentBoardControls);
    const toolbar = document.querySelector('.board-toolbar');
    const nextBtn = document.getElementById('btn-next-step');
    const stepTabs = document.getElementById('board-step-tabs');
    if (toolbar) toolbar.classList.toggle('hidden', !showControls);
    if (nextBtn) nextBtn.classList.toggle('hidden', !showControls);
    if (stepTabs) stepTabs.classList.toggle('teacher-guided-dots', !showControls);
  }

  function renderCurrentGame(forceReset = false) {
    const steps = (ctx && ctx.lessonPlan && ctx.lessonPlan.steps) || [];
    if (!steps.length) {
      setTimeout(() => finishClass('lesson-complete'), 400);
      return;
    }
    const step = steps[stepIndex] || steps[0];
    const gameDef = (ctx.gameDefinitions || []).find((g) => g.id === step.gameId) || ctx.gameDefinitions[0];
    const showControls = Boolean(ctx && ctx.engineConfig && ctx.engineConfig.showStudentBoardControls);
    if (window.BrightSpeakLive && window.BrightSpeakLive.markChildSpeechCheckpoint) {
      window.BrightSpeakLive.markChildSpeechCheckpoint();
    }

    document.getElementById('cls-step-pill').textContent = `ด่าน ${stepIndex + 1}/${steps.length}`;
    document.getElementById('board-game-emoji').textContent = gameDef.emoji;
    document.getElementById('board-game-name').textContent = gameDef.name;
    applyBoardControlsVisibility();

    const tabs = document.getElementById('board-step-tabs');
    tabs.innerHTML = '';
    if (showControls) {
      steps.forEach((s, i) => {
        const b = document.createElement('button');
        b.className = `step-tab-btn ${i === stepIndex ? 'active' : ''}`;
        b.textContent = `${i + 1}. ${s.emoji || '🎮'}`;
        b.onclick = () => {
          stepIndex = i;
          stepNonce += 1;
          lastStepChangedAt = Date.now();
          renderCurrentGame(true);
          sendTurn(`${formatBoardSnapshotForAI()}\nSwitched to Step ${i + 1}: "${s.name}". Introduce ONLY what is on this board warmly in 1-2 short simple sentences!`, false);
        };
        tabs.appendChild(b);
      });
    } else {
      // Clean non-clickable visual progress indicator for kids (Teacher guides every game!)
      const dotsWrap = document.createElement('div');
      dotsWrap.className = 'guided-progress-dots';
      dotsWrap.title = 'คุณครูจะพาเล่นทีละด่านไปเรื่อยๆ นะคะ';
      steps.slice(0, 8).forEach((s, i) => {
        const dot = document.createElement('span');
        dot.className = `guided-dot ${i < stepIndex ? 'done' : i === stepIndex ? 'active' : ''}`;
        dot.textContent = i < stepIndex ? '✓' : (i === stepIndex ? (s.emoji || '⭐') : String(i + 1));
        dotsWrap.appendChild(dot);
      });
      tabs.appendChild(dotsWrap);
    }

    const victorySec = Number.isFinite(Number(ctx.engineConfig && ctx.engineConfig.victoryScreenSec))
      ? Number(ctx.engineConfig.victoryScreenSec)
      : 8;

    const canvas = document.getElementById('game-canvas');
    window.BrightSpeakGames.render(canvas, gameDef, {
      stepKey: `${stepIndex}:${step.gameId}:${stepNonce}`,
      stepIndex,
      forceReset,
      payload: step.payload || gameDef,
      nextStepInfo: getNextStepInfo(),
      victoryDisplaySec: victorySec,
      hideStudentBoardControls: !showControls,
      isTeacherSpeakingFn: () => teacherSpeaking,
      onRequestNextStep: () => advanceToNextStep(true),
      onRequestReplay: () => replayCurrentStep(),
      onEvent: (evt) => {
        if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
        let willAdvance = false;
        if (evt.isGameComplete) {
          stars += 2;
          document.getElementById('cls-stars').textContent = String(stars);
          toast(`🏆 เยี่ยมมาก! จบเกม "${gameDef.name}" แล้ว (+2 ดาวโบนัส)!`);
        }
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
              willAdvance = true;
              const expectedStepKey = `${stepIndex}:${step.gameId}:${stepNonce}`;
              // Pin the exact question that was answered: if the teacher already advanced it by voice
              // during the celebration pause, this delayed advance must not skip the next question.
              const roundToken = window.BrightSpeakGames.getRoundToken ? window.BrightSpeakGames.getRoundToken() : undefined;
              setTimeout(() => {
                // Guard: ignore stale timeout if step already changed!
                if (!ctx || `${stepIndex}:${step.gameId}:${stepNonce}` !== expectedStepKey) return;
                const adv = window.BrightSpeakGames.advanceRound({ notifyTeacher: false, expectRoundToken: roundToken });
                if (adv && adv.stale) return;
                if (adv && adv.gameCompleted) {
                  stars += 2;
                  document.getElementById('cls-stars').textContent = String(stars);
                  toast(`🏆 จบเกม "${gameDef.name}" แล้ว (+2 ดาวโบนัส)! ชมถ้วยรางวัลกันเลย!`);
                  const next = getNextStepInfo();
                  const nextLbl = next ? `${next.emoji} ${next.name}` : 'the next game';
                  const waitInstr = next && next.isClassEnd
                    ? 'That was the LAST planned activity — today\'s class is DONE. Praise one thing and say a warm, short goodbye; start nothing new.'
                    : victorySec > 0
                    ? `The Victory Trophy & Stats screen is celebrating for ${victorySec} seconds before opening ${nextLbl}. Cheer warmly in 1-2 short excited sentences and DO NOT call board_next_step() immediately — let the trophy celebration shine!`
                    : `Cheer warmly in 1-2 short excited sentences for their trophy & stars, then call board_next_step() to start ${nextLbl}!`;
                  sendTurn(`[GAME_COMPLETE]\n${formatBoardSnapshotForAI()}\nWOOHOO! ${ctx.student.nickname} answered "${evt.chosen}" CORRECTLY and FINISHED ALL ROUNDS of "${gameDef.name}"! ${waitInstr}`, false);
                } else if (gameDef.subject === 'math') {
                  sendTurn(`${formatBoardSnapshotForAI()}\nCORRECT! ${ctx.student.nickname} tapped "${evt.chosen}". Praise in one short sentence, say WHY it is right in one short sentence (Previous problem), then read the NEW math problem on the board.`, false);
                } else {
                  sendTurn(`${formatBoardSnapshotForAI()}\nYES! ${ctx.student.nickname} tapped "${evt.chosen}" (CORRECT!). The board moved to the NEXT RANDOM TARGET. Briefly celebrate and ask the NEW current target on screen in 1-2 short simple sentences — NEVER repeat already-completed words!`, false);
                }
              }, 1150);
            }
          } else {
            if (evt.expected) weakWords.add(evt.expected);
          }
          updateAdaptiveBadge();
        }
        if (evt.teacherCueText) {
          sendTurn(`${formatBoardSnapshotForAI()}\n${evt.teacherCueText}`, evt.action === 'charades_act');
        } else if (!willAdvance) {
          const prompt = evt.correct
            ? `${formatBoardSnapshotForAI()}\n[Student Action] ${ctx.student.nickname} tapped "${evt.chosen}" (CORRECT!). Praise warmly in 1-2 short simple sentences!`
            : `${formatBoardSnapshotForAI()}\n[Student Action] ${ctx.student.nickname} tapped "${evt.chosen}", but the current target on screen is "${evt.expected}". Gently encourage them in 1-2 short warm sentences (you may call board_highlight_item("${evt.expected}") to draw a helpful hint circle!).`;
          sendTurn(prompt, evt.action === 'charades_act');
        }
      }
    });
  }

  // Mic toggle: in Gemini Live mode -> mutes/unmutes continuous 16kHz live mic; in HTTP mode -> SpeechRecognition (Thai+English)
  function setupMic() {
    const btn = document.getElementById('btn-mic-toggle');
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

    btn.onclick = () => {
      if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();

      // Mode A: Real-time Gemini Live continuous mic toggle!
      if (window.BrightSpeakLive && window.BrightSpeakLive.isLiveConnected()) {
        const nextMuted = !window.BrightSpeakLive.isMicMuted();
        window.BrightSpeakLive.setMicMuted(nextMuted);
        updateMicButtonUI();
        return;
      }

      // Mode B: HTTP Turn SpeechRecognition fallback
      if (!SR) {
        toast('เบราว์เซอร์นี้ไม่รองรับ SpeechRecognition — พิมพ์ตอบช่องข้างๆ หรือสลับเป็นโหมด Gemini Live ได้เลยค่ะ');
        return;
      }
      if (isListening && recognition) {
        recognition.stop();
        return;
      }
      recognition = new SR();
      // Thai recognition on iOS/Chrome also transcribes English words naturally!
      recognition.lang = ctx && ctx.student.level <= 2 ? 'th-TH' : 'en-US';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => { isListening = true; updateMicButtonUI(); };
      recognition.onresult = (e) => {
        const spoken = e.results[0] && e.results[0][0] ? e.results[0][0].transcript : '';
        if (spoken) {
          setChildCaption(spoken);
          sendTurn(`Child spoke aloud: "${spoken}"`, true);
        }
      };
      recognition.onerror = () => { isListening = false; updateMicButtonUI(); };
      recognition.onend = () => { isListening = false; updateMicButtonUI(); };
      recognition.start();
    };
  }

  function startTimer(minutes, resumeSec = null) {
    remainingSec = resumeSec !== null ? Math.max(60, Math.round(resumeSec)) : Math.max(60, (minutes || 15) * 60);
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
      if (remainingSec % 5 === 0) saveProgress();
      if (remainingSec === 75 && ctx && ctx.lessonPlan) {
        const gbIdx = ctx.lessonPlan.steps.findIndex((s) => s.isGoodbye);
        if (gbIdx >= 0 && stepIndex !== gbIdx) {
          stepIndex = gbIdx;
          stepNonce += 1;
          lastStepChangedAt = Date.now();
          renderCurrentGame(true);
          saveProgress();
          toast('🎵 เหลือเวลา 1 นาทีสุดท้าย — มาถึงช่วงเพลง Goodbye Song ประจำวัยกันแล้วค่ะ!');
          sendTurn(`[SYSTEM: GOODBYE_TIME]\n${formatBoardSnapshotForAI()}\n1 minute left! Cheerfully tell ${ctx.student.nickname} in 1 short sentence it is time for our Goodbye Song, then call board_start_song() and sing it line by line together.`, false);
        }
      }
      if (remainingSec === 0) finishClass('time-up');
    }, 1000);
  }

  async function finishClass(reason = 'manual') {
    if (!ctx || finishing) return;
    // Timer, "class complete" and the End button can all fire — record the class exactly once
    finishing = true;
    enterSeq += 1;
    clearTimeout(reconnectFallbackTimer);
    reconnectFallbackTimer = null;
    pendingHttpTurn = null;
    const wasMath = isMathClass();
    const mathLvCode = (ctx.lessonPlan && ctx.lessonPlan.levelCode) || '';
    const minutesSaved = reason === 'lesson-complete' ? Math.floor(remainingSec / 60) : 0;
    clearInterval(timerId);
    clearInterval(telemetryFlushTimer);
    telemetryFlushTimer = null;
    const finalLiveStats = window.BrightSpeakLive && window.BrightSpeakLive.getUsageStats
      ? window.BrightSpeakLive.getUsageStats()
      : null;
    flushLiveTelemetry(false);
    if (window.BrightSpeakGames && window.BrightSpeakGames.stopAll) window.BrightSpeakGames.stopAll();
    if (window.BrightSpeakLive) window.BrightSpeakLive.disconnect();
    if (window.BrightSpeakAvatar) window.BrightSpeakAvatar.stop();
    if (ringRecorder && ringRecorder.state !== 'inactive') { try { ringRecorder.stop(); } catch (_) {} }
    if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }

    const acc = attemptCount > 0 ? Math.round((correctCount / attemptCount) * 100) : 85;
    clearProgress(ctx.booking.id);
    try {
      const done = await api(`/api/classroom/${ctx.booking.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          starsEarned: stars,
          accuracyPct: acc,
          masteredWords: [...masteredWords],
          weakWords: [...weakWords],
          mathResults: window.BrightSpeakGames.getMathLog ? window.BrightSpeakGames.getMathLog() : [],
          transcript: history.slice(-12)
        })
      });
      window.BrightSpeakGames.burstConfetti(40);
      const costSummary = finalLiveStats && finalLiveStats.totalTokens > 0
        ? ` · ใช้จริง ${formatTokShort(finalLiveStats.totalTokens)} tok (฿${finalLiveStats.costThb.toFixed(2)})`
        : '';
      const earlyNote = minutesSaved > 0 ? ` · เรียนครบทุกบทก่อนเวลา ${minutesSaved} นาที 🎉` : '';
      const lvDoneTxt = wasMath
        ? `คณิต ${(done.outcome && done.outcome.math && done.outcome.math.levelCode) || mathLvCode}`
        : `Lv.${done.outcome.level}`;
      toast(`🏆 จบคลาส VIP เรียบร้อย! ได้รับ ⭐ ${stars} ดาว · ${lvDoneTxt}${earlyNote}${costSummary}`);
    } catch (e) {
      toast(`บันทึกจบคลาส: ${e.message}`);
    }
    ctx = null;
    if (typeof onExitCb === 'function') onExitCb();
  }

  async function enter(bookingId, onExit) {
    onExitCb = onExit;
    finishing = false;
    enterSeq += 1;
    const mySeq = enterSeq;
    clearTimeout(reconnectFallbackTimer);
    reconnectFallbackTimer = null;
    pendingHttpTurn = null;
    stepIndex = 0;
    stepNonce = 0;
    lastStepChangedAt = Date.now();
    advanceInProgress = false;
    teacherSpeaking = false;
    stars = 0;
    correctCount = 0;
    attemptCount = 0;
    masteredWords = new Set();
    weakWords = new Set();
    history = [];
    lastTeacherSpeech = '';
    lastTeacherAudioB64 = null;
    lastTeacherAudioMime = null;

    // Ensure audio context is unlocked right away (also unlocked synchronously in app.js click!)
    if (window.BrightSpeakLive) {
      window.BrightSpeakLive.unlockAudio();
      window.BrightSpeakLive.setCallbacks({
        onStatus: (txt) => setLatencyHud(txt),
        onTeacherText: (txt, isDone) => {
          setTeacherSpeech(txt, 'happy');
          if (isDone) history.push({ role: 'assistant', content: txt });
        },
        onChildText: (txt) => setChildCaption(txt),
        onSpeakingChange: (isSpk) => {
          teacherSpeaking = Boolean(isSpk);
          if (window.BrightSpeakAvatar) window.BrightSpeakAvatar.setSpeaking(isSpk);
          const glow = document.getElementById('teacher-mouth-glow');
          if (glow) glow.style.transform = isSpk ? 'scaleX(1)' : 'scaleX(0)';
        },
        onAudioStateChange: (st) => updateAudioUnlockBanner(st),
        onUsage: (stats) => {
          if (!stats) return;
          const compTag = stats.compressionEnabled ? '🗜️' : '';
          setLatencyHud(`⚡ Live ${compTag} · ฿${stats.costThb.toFixed(2)} · ${formatTokShort(stats.totalTokens)} tok (ctx ${formatTokShort(stats.lastContextTokens)})`);
          // Flush first turn immediately, then throttle every 12s
          if (stats.turnsCount === 1 || (Date.now() - lastTelemetryFlushAt) >= 12000) {
            flushLiveTelemetry(false);
          }
        },
        onToolCall: (name, args) => handleLiveToolCall(name, args),
        onReconnected: ({ resumed }) => {
          updateMicButtonUI();
          if (!resumed) sendLiveRecapCue();
        },
        onDisconnect: () => {
          flushLiveTelemetry(false);
          setLatencyHud('🔄 Live หลุด → กำลังลองเชื่อมใหม่...');
          updateMicButtonUI();
          // One last fresh Live session (same teacher voice) before settling for the HTTP fallback
          clearTimeout(reconnectFallbackTimer);
          reconnectFallbackTimer = setTimeout(async () => {
            reconnectFallbackTimer = null;
            if (!ctx || finishing || mySeq !== enterSeq) return;
            const ok = await connectGeminiLiveIfEnabled(mySeq);
            if (!ctx || finishing || mySeq !== enterSeq) return;
            if (ok) sendLiveRecapCue();
            else setLatencyHud('⚠️ Live หลุด → ใช้โหมดสำรองอัตโนมัติ');
            updateMicButtonUI();
          }, 3000);
        }
      });
    }

    if (!pageHideBound) {
      pageHideBound = true;
      window.addEventListener('pagehide', () => { saveProgress(); flushLiveTelemetry(true); });
      window.addEventListener('beforeunload', () => flushLiveTelemetry(true));
    }

    const data = await api(`/api/classroom/${bookingId}/start`, { method: 'POST' });
    ctx = data;
    const resumed = loadProgress(bookingId);
    const planLen = (data.lessonPlan && data.lessonPlan.steps && data.lessonPlan.steps.length) || 0;
    if (resumed && resumed.stepIndex >= 0 && resumed.stepIndex < planLen) {
      stepIndex = resumed.stepIndex;
      stars = Number(resumed.stars) || 0;
      correctCount = Number(resumed.correctCount) || 0;
      attemptCount = Number(resumed.attemptCount) || 0;
      masteredWords = new Set(resumed.mastered || []);
      weakWords = new Set(resumed.weak || []);
    }
    if (window.BrightSpeakGames.resetMathLog) window.BrightSpeakGames.resetMathLog(resumed ? resumed.mathLog : []);

    // Start in Face-to-Face warm-up mode so teacher & child see each other 50/50 cleanly first!
    // (1 tap on "🎮 เปิดกระดานเกม" brings up the interactive board anytime!)
    const stageEl = document.getElementById('cls-stage');
    if (stageEl) stageEl.classList.remove('face-to-face');
    updateF2fButton();

    // Paint Classroom Scene Background + Initialize 60fps Photorealistic Lip-Sync Face Rig!
    const sceneEl = document.getElementById('teacher-scene-bg');
    sceneEl.style.backgroundImage = `url('${apiBase()}${data.scene.image}'), ${data.scene.gradient}`;

    const faceCanvas = document.getElementById('teacher-face-canvas');
    if (window.BrightSpeakAvatar && faceCanvas) {
      await window.BrightSpeakAvatar.init(faceCanvas, data.outfit.id, `${apiBase()}${data.outfit.image}`);
      if (window.BrightSpeakLive) {
        window.BrightSpeakAvatar.setAnalyser(window.BrightSpeakLive.getAnalyser());
      }
      if (window.BrightSpeakVideoTeacher) window.BrightSpeakVideoTeacher.watchStars(document.getElementById('cls-stars'));
    }

    document.getElementById('cls-title').textContent = `${data.scene.emoji} ${data.scene.name}${data.lessonPlan && data.lessonPlan.subject === 'math' ? ` · 🔢 คณิตศาสตร์ ${data.lessonPlan.levelCode || ''}` : ''}`;
    document.getElementById('cls-teacher-name').textContent = data.teacher.name;
    document.getElementById('cls-outfit-badge').textContent = `👔 ${data.outfit.label}`;
    document.getElementById('cls-engine-badge').textContent = `${data.engineConfig.engineMode}`;
    document.getElementById('cls-stars').textContent = String(stars);
    const childNameEl = document.getElementById('cls-child-cam-name');
    if (childNameEl) childNameEl.textContent = `${data.student.avatarEmoji || '🧒'} ${data.student.nickname}`;

    updateAdaptiveBadge();
    renderCurrentGame();
    setupMic();
    startTimer(data.booking.durationMin, resumed ? resumed.remainingSec : null);

    // iPad Audio Unlock Banner click handler
    const unlockBtn = document.getElementById('audio-unlock-banner');
    if (unlockBtn) {
      unlockBtn.onclick = () => {
        if (window.BrightSpeakLive) {
          window.BrightSpeakLive.unlockAudio();
          updateAudioUnlockBanner(window.BrightSpeakLive.getAudioState());
          if (lastTeacherAudioB64) {
            window.BrightSpeakLive.playEncodedAudio(lastTeacherAudioB64, lastTeacherAudioMime, lastTeacherSpeech);
          }
        }
      };
    }

    // Also unlock AudioContext on any tap inside classroom view for bulletproof iOS/iPadOS sound
    const clsView = document.getElementById('view-classroom');
    if (clsView && !clsView._audioTapBound) {
      clsView._audioTapBound = true;
      clsView.addEventListener('pointerdown', () => {
        if (window.BrightSpeakLive && window.BrightSpeakLive.getAudioState() !== 'running') {
          window.BrightSpeakLive.unlockAudio();
          updateAudioUnlockBanner(window.BrightSpeakLive.getAudioState());
        }
      }, { passive: true });
    }

    // Mode Picker (filtered by subject so English/Math tools always stay 100% synced!)
    const picker = document.getElementById('cls-mode-picker');
    const mathMode = isMathClass();
    if (picker) {
      if (mathMode) {
        const mathOpts = (data.gameDefinitions || [])
          .filter((g) => g.subject === 'math')
          .map((g) => `<option value="game:${g.id}">${g.emoji} ${g.name} (M${g.minLevel}–M${g.maxLevel})</option>`).join('');
        picker.innerHTML = `<option value="">🔢 เปลี่ยนกระดานคณิตศาสตร์...</option>` +
          `<optgroup label="🔢 เกมคณิตศาสตร์ (หลักสูตรแกนกลาง)">${mathOpts}</optgroup>`;
      } else {
        const gameOpts = (data.gameDefinitions || [])
          .filter((g) => g.subject !== 'math' && !['sing-along', 'video-theater'].includes(g.id))
          .map((g) => `<option value="game:${g.id}">${g.emoji} ${g.name} (Lv.${g.minLevel}-${g.maxLevel})</option>`).join('');
        const songOpts = (data.songs || [])
          .map((s) => `<option value="song:${s.id}">${s.emoji} Song: ${s.title} (Lv.${s.minLevel}-${s.maxLevel})</option>`).join('');
        const vidOpts = (data.videoLessons || [])
          .map((v) => `<option value="video:${v.id}">📽️ Video: ${v.title} (Lv.${v.minLevel}-${v.maxLevel})</option>`).join('');
        picker.innerHTML = `<option value="">🎮 เปลี่ยนเกม / เพลง / วิดีโอ (28 โหมด)...</option>` +
          (vidOpts ? `<optgroup label="📽️ VIP Video Theater (ดูคลิป+ครูหยุดอธิบาย)">${vidOpts}</optgroup>` : '') +
          `<optgroup label="🎵 เพลงร้องตามวัย (ABC / Topic / Goodbye)">${songOpts}</optgroup>` +
          `<optgroup label="🎮 เกมโต้ตอบ 26 แบบ (Object ใหม่ไม่ซ้ำ)">${gameOpts}</optgroup>`;
      }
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
      gbBtn.classList.toggle('hidden', mathMode);
      gbBtn.onclick = () => {
        const gbIdx = ctx.lessonPlan.steps.findIndex((s) => s.isGoodbye);
        if (gbIdx >= 0) {
          stepIndex = gbIdx;
          stepNonce += 1;
          renderCurrentGame(true);
          saveProgress();
          sendTurn(`[SYSTEM: GOODBYE_TIME]\n${formatBoardSnapshotForAI()}\nLet us sing our Goodbye Song ("${ctx.lessonPlan.steps[gbIdx].name}") together! Invite ${ctx.student.nickname} warmly in 1-2 short Thai+English sentences.`, false);
        } else {
          jumpToMode('sing-along', { phase: 'goodbye' });
        }
      };
    }

    document.getElementById('btn-cls-f2f').onclick = () => {
      document.getElementById('cls-stage').classList.toggle('face-to-face');
      updateF2fButton();
    };
    document.getElementById('btn-cls-camera-angle').onclick = () => {
      if (window.BrightSpeakAvatar) {
        const preset = window.BrightSpeakAvatar.randomizeFraming('manual');
        toast(`🎥 ปรับระยะกล้องครู: ${preset}`);
      }
    };
    document.getElementById('btn-cls-moment').onclick = () => {
      saveSpecialMoment('manual', `${data.student.nickname} having fun with ${data.teacher.name}!`);
    };
    document.getElementById('btn-cls-end').onclick = () => finishClass('manual');
    document.getElementById('btn-repeat-teacher').onclick = () => {
      if (window.BrightSpeakLive) {
        window.BrightSpeakLive.unlockAudio();
        if (window.BrightSpeakLive.isLiveConnected()) {
          const mathLang = (ctx && ctx.engineConfig && ctx.engineConfig.mathInstructionLang) || 'th';
          const cue = isMathClass() && mathLang !== 'en'
            ? 'กรุณาพูดประโยคเมื่อสักครู่ช้าๆ และอธิบายให้เข้าใจง่ายขึ้นอีกนิดนะคะ'
            : 'Please repeat your last sentence more slowly and gently with a tiny Thai hint so the child can follow easily.';
          window.BrightSpeakLive.sendTextCue(cue);
        } else {
          window.BrightSpeakLive.playEncodedAudio(lastTeacherAudioB64, lastTeacherAudioMime, lastTeacherSpeech, 0.78);
        }
      }
    };
    document.getElementById('btn-next-step').onclick = () => {
      advanceToNextStep(true);
    };
    document.getElementById('form-quick-chat').onsubmit = (e) => {
      e.preventDefault();
      if (window.BrightSpeakLive) window.BrightSpeakLive.unlockAudio();
      const inp = document.getElementById('inp-quick-chat');
      const txt = inp.value.trim();
      if (!txt) return;
      inp.value = '';
      setChildCaption(txt);
      sendTurn(txt, false);
    };

    await startChildCamera();
    if (!ctx || finishing || mySeq !== enterSeq) return;
    await connectSimliIfEnabled();
    if (!ctx || finishing || mySeq !== enterSeq) return;
    await connectGeminiLiveIfEnabled(mySeq);
    if (!ctx || finishing || mySeq !== enterSeq) return;
    updateMicButtonUI();
    if (window.BrightSpeakLive) updateAudioUnlockBanner(window.BrightSpeakLive.getAudioState());

    // Subject-aware Natural Opening: Math obeys mathInstructionLang (Thai-first!), English obeys teacherThaiRatioPct!
    let introCue;
    if (mathMode) {
      const mLang = (data.lessonPlan && data.lessonPlan.lang) || (data.engineConfig && data.engineConfig.mathInstructionLang) || 'th';
      const mLangHint = mLang === 'en'
        ? 'Speak slow, super-simple English (with a short Thai helper only if needed).'
        : mLang === 'bilingual'
          ? 'พูดภาษาไทยอย่างอบอุ่น ช้าๆ ชัดๆ แล้วแทรกคำศัพท์คณิตภาษาอังกฤษสั้นๆ!'
          : 'พูดภาษาไทยเป็นหลัก 100% น้ำเสียงอบอุ่น ช้า ชัด เป็นกันเอง!';
      introCue = resumed
        ? `[SYSTEM: CLASS_RESUMED]\n${formatBoardSnapshotForAI()}\n\nแอปเพิ่งรีโหลดกลางคาบคณิตศาสตร์ น้อง ${data.student.nickname} กลับมาแล้ว ${mLangHint} ไม่ต้องทักทายยาวซ้ำ ให้พูดสั้นๆ ว่า "กลับมาแล้วนะ" แล้วทำโจทย์ข้อปัจจุบันบนกระดานต่อได้เลย!`
        : `${formatBoardSnapshotForAI()}\n\nเริ่มคาบคณิตศาสตร์แล้ว! ${mLangHint} ทักทายน้อง ${data.student.nickname} อย่างอบอุ่นสั้นๆ 1–2 ประโยค ถามสารทุกข์สุกดิบเบาๆ ก่อน แล้วชวนดูโจทย์ข้อแรกบนกระดาน (ห้ามพูดเกิน 2 ประโยค และรอให้น้องตอบก่อนนะ!)`;
    } else {
      const warmupStyle = (data.engineConfig && data.engineConfig.warmupTalkStyle) || 'extended';
      const thaiPct = Number.isFinite(Number(data.engineConfig && data.engineConfig.teacherThaiRatioPct))
        ? Number(data.engineConfig.teacherThaiRatioPct)
        : 15;
      const langHint = thaiPct <= 5
        ? 'Speak ONLY slow, super-simple English!'
        : thaiPct <= 20
          ? `Speak primarily slow, super-simple English (~${100 - thaiPct}%) with at most 1-2 tiny Thai words ONLY if helpful — NO full Thai sentences!`
          : `Mix simple English (~${100 - thaiPct}%) with gentle Thai (~${thaiPct}%).`;
      const warmupInstr = warmupStyle === 'extended'
        ? `First enjoy 3-4 fun casual small-talk turns BEFORE starting the board game! On this VERY FIRST turn, greet ${data.student.nickname} warmly, smile, and ask how they are feeling today (e.g. "Hello ${data.student.nickname}! Happy to see you! How are you today?"), then wait for them to reply. Over the next 2-3 turns, chat about fun everyday things (what they ate, what they did today, favorite animal/color) before inviting them to play Game 1 on the board!`
        : warmupStyle === 'normal'
          ? `First greet ${data.student.nickname} warmly and ask how they are today for 1-2 short turns, then smoothly invite them to Game 1 on the board!`
          : `Give a short cheerful greeting and smoothly introduce the first item on the board!`;
      introCue = resumed
        ? `[SYSTEM: CLASS_RESUMED]\n${formatBoardSnapshotForAI()}\n\nThe app reloaded in the MIDDLE of class — ${data.student.nickname} is back. ${langHint} Do NOT do warm-up small talk again and do NOT restart: say a tiny "Welcome back!" and continue the activity on the board right now. NEVER say Goodbye yet!`
        : `${formatBoardSnapshotForAI()}\n\nClass just started! ${langHint} ${warmupInstr} Remember: 1-2 VERY SHORT sentences max per turn, wait for ${data.student.nickname} to reply, and NEVER say Goodbye yet!`;
    }
    sendTurn(introCue, true);
  }

  return { enter, finishClass };
})();
