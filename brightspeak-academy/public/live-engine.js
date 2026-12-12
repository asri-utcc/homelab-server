'use strict';

/**
 * BrightSpeak Real-Time Audio & Gemini Live Engine (100% iPadOS / iOS Safari Safe!)
 * - Synchronous Gesture AudioContext Unlock (fixes silent iPad Safari audio permanently!)
 * - Pure Web Audio API playback (AudioBufferSourceNode -> AnalyserNode -> Destination)
 *   Avoids Safari's createMediaElementSource muting bug & async Audio.play() autoplay block!
 * - True Full-Duplex Gemini Live WebSocket (models/gemini-3.1-flash-live-preview & 2.5 Native Audio):
 *   * Continuous 16kHz PCM16 mic streaming (bilingual Thai + English, hands-free OR mute toggle)
 *   * Gapless 24kHz PCM16 teacher voice playback (~0.6s latency!) + automatic barge-in interruption
 *   * 1fps live webcam video frames so teacher genuinely sees child's face, smile, friends & toys
 *   * Real-time Thai + English subtitles via outputAudioTranscription / inputAudioTranscription
 */
window.BrightSpeakLive = (function () {
  let audioCtx = null;
  let analyser = null;
  let activeSources = [];
  let nextPlayTime = 0;

  let ws = null;
  let liveReady = false;
  let isGemini31 = true;
  let micMuted = false;
  let micProcessor = null;
  let micSourceNode = null;
  let micGainZero = null;
  let videoTimer = null;

  let curOutputTranscript = '';
  let curInputTranscript = '';
  // Child mic transcription chunks for the pronunciation gate: { at, text, overTeacher }
  let childSpeechLog = [];
  let childSpeechCheckpointAt = 0;
  let firstChunkAt = 0;
  let lastSendAt = 0;
  let speakingCheckTimer = null;

  // Real-time Gemini Live token & cost meter state (from authoritative msg.usageMetadata)
  let usageState = null;

  function createFreshUsageState(liveCfg) {
    return {
      sessionKey: (liveCfg && liveCfg.liveSessionKey) || `live_${Date.now().toString(36)}`,
      modelName: (liveCfg && (liveCfg.modelName || liveCfg.model)) ? String(liveCfg.modelName || liveCfg.model).replace(/^models\//, '') : 'gemini-3.1-flash-live-preview',
      usdToThb: Number(liveCfg && liveCfg.usdToThb) || 34.5,
      compressionEnabled: Boolean(liveCfg && liveCfg.contextWindowCompression),
      compressionTriggerTokens: (liveCfg && liveCfg.contextWindowCompression && liveCfg.contextWindowCompression.triggerTokens) || 0,
      compressionTargetTokens: (liveCfg && liveCfg.contextWindowCompression && liveCfg.contextWindowCompression.targetTokens) || 0,
      startedAt: Date.now(),
      turnsCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      lastContextTokens: 0,
      peakContextTokens: 0,
      videoFramesSent: 0,
      ttftSumMs: 0,
      ttftCount: 0,
      costUsd: 0,
      costThb: 0,
      tokenDetails: {
        inputTextTokens: 0,
        inputAudioTokens: 0,
        inputImageTokens: 0,
        inputVideoTokens: 0,
        cachedTextTokens: 0,
        cachedAudioTokens: 0,
        cachedImageTokens: 0,
        cachedVideoTokens: 0,
        outputTextTokens: 0,
        outputAudioTokens: 0,
        thoughtsTokens: 0
      }
    };
  }

  function recomputeUsageCost() {
    if (!usageState) return;
    const d = usageState.tokenDetails;
    const is31 = /3\.1|3\.8|4-live/i.test(usageState.modelName || '');
    const r = is31
      ? { inText: 0.75, inAudio: 3.00, inVideo: 1.00, outText: 4.50, outAudio: 12.00 }
      : { inText: 0.50, inAudio: 3.00, inVideo: 1.00, outText: 2.00, outAudio: 12.00 };

    const inVideo = d.inputImageTokens + d.inputVideoTokens;
    const cachedVideo = d.cachedImageTokens + d.cachedVideoTokens;
    const billInText = Math.max(0, d.inputTextTokens - d.cachedTextTokens);
    const billInAudio = Math.max(0, d.inputAudioTokens - d.cachedAudioTokens);
    const billInVideo = Math.max(0, inVideo - cachedVideo);
    const outText = d.outputTextTokens + d.thoughtsTokens;

    const usd = (
      billInText * r.inText +
      billInAudio * r.inAudio +
      billInVideo * r.inVideo +
      d.cachedTextTokens * (r.inText * 0.25) +
      d.cachedAudioTokens * (r.inAudio * 0.25) +
      cachedVideo * (r.inVideo * 0.25) +
      outText * r.outText +
      d.outputAudioTokens * r.outAudio
    ) / 1e6;

    usageState.costUsd = Number(usd.toFixed(6));
    usageState.costThb = Number((usd * usageState.usdToThb).toFixed(4));
  }

  function recordUsageMetadata(um) {
    if (!um || !usageState) return;
    const d = usageState.tokenDetails;
    const pTok = Math.max(0, Number(um.promptTokenCount) || 0);
    const rTok = Math.max(0, Number(um.responseTokenCount ?? um.candidatesTokenCount) || 0);
    const thTok = Math.max(0, Number(um.thoughtsTokenCount) || 0);
    const cTok = Math.max(0, Number(um.cachedContentTokenCount) || 0);

    usageState.turnsCount += 1;
    usageState.inputTokens += pTok;
    usageState.outputTokens += rTok + thTok;
    usageState.cachedTokens += cTok;
    usageState.totalTokens += pTok + rTok + thTok;
    usageState.lastContextTokens = pTok;
    if (pTok > usageState.peakContextTokens) usageState.peakContextTokens = pTok;

    // Input modality breakdown
    let pDetailSum = 0;
    const pDetails = Array.isArray(um.promptTokensDetails) ? um.promptTokensDetails : [];
    for (const item of pDetails) {
      const m = String(item.modality || '').toUpperCase();
      const cnt = Math.max(0, Number(item.tokenCount) || 0);
      pDetailSum += cnt;
      if (m === 'AUDIO') d.inputAudioTokens += cnt;
      else if (m === 'IMAGE') d.inputImageTokens += cnt;
      else if (m === 'VIDEO') d.inputVideoTokens += cnt;
      else d.inputTextTokens += cnt;
    }
    if (pTok > pDetailSum) d.inputTextTokens += (pTok - pDetailSum);

    // Cached modality breakdown
    let cDetailSum = 0;
    const cDetails = Array.isArray(um.cacheTokensDetails) ? um.cacheTokensDetails : [];
    for (const item of cDetails) {
      const m = String(item.modality || '').toUpperCase();
      const cnt = Math.max(0, Number(item.tokenCount) || 0);
      cDetailSum += cnt;
      if (m === 'AUDIO') d.cachedAudioTokens += cnt;
      else if (m === 'IMAGE') d.cachedImageTokens += cnt;
      else if (m === 'VIDEO') d.cachedVideoTokens += cnt;
      else d.cachedTextTokens += cnt;
    }
    if (cTok > cDetailSum) d.cachedTextTokens += (cTok - cDetailSum);

    // Output modality breakdown
    let rDetailSum = 0;
    const rDetails = Array.isArray(um.responseTokensDetails || um.candidatesTokensDetails)
      ? (um.responseTokensDetails || um.candidatesTokensDetails)
      : [];
    for (const item of rDetails) {
      const m = String(item.modality || '').toUpperCase();
      const cnt = Math.max(0, Number(item.tokenCount) || 0);
      rDetailSum += cnt;
      if (m === 'AUDIO') d.outputAudioTokens += cnt;
      else d.outputTextTokens += cnt;
    }
    if (rTok > rDetailSum) d.outputAudioTokens += (rTok - rDetailSum);
    d.thoughtsTokens += thTok;

    recomputeUsageCost();
    callbacks.onUsage(getUsageStats());
  }

  function getUsageStats() {
    if (!usageState) return null;
    const durationSec = Number(((Date.now() - usageState.startedAt) / 1000).toFixed(1));
    const avgTtftMs = usageState.ttftCount > 0 ? Math.round(usageState.ttftSumMs / usageState.ttftCount) : 0;
    return {
      ...usageState,
      tokenDetails: { ...usageState.tokenDetails },
      durationSec,
      avgTtftMs
    };
  }

  let callbacks = {
    onStatus: () => {},
    onTeacherText: () => {},
    onChildText: () => {},
    onSpeakingChange: () => {},
    onAudioChunk: () => {},
    onAudioStateChange: () => {},
    onUsage: () => {},
    onToolCall: async () => ({ ok: true }),
    onReconnected: () => {},
    onDisconnect: () => {}
  };

  function setCallbacks(cbs) {
    callbacks = { ...callbacks, ...(cbs || {}) };
  }

  /**
   * MUST be called synchronously inside a user tap/click handler (e.g. "เข้าห้องเรียนสดเลย!" or Mic tap)
   * Unlocks Web Audio on iPadOS / iOS Safari so all subsequent audio plays cleanly with zero muting!
   */
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx || audioCtx.state === 'closed') {
        audioCtx = new AC({ latencyHint: 'interactive' });
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.62;
        analyser.connect(audioCtx.destination);
        audioCtx.onstatechange = () => {
          callbacks.onAudioStateChange(audioCtx ? audioCtx.state : 'closed');
        };
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer synchronously to permanently unlock iOS/iPadOS audio output
      const silent = audioCtx.createBuffer(1, 1, 22050);
      const src = audioCtx.createBufferSource();
      src.buffer = silent;
      src.connect(audioCtx.destination);
      src.start(0);
      callbacks.onAudioStateChange(audioCtx.state);
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function getAnalyser() {
    if (!analyser) unlockAudio();
    return analyser;
  }

  function getAudioState() {
    return audioCtx ? audioCtx.state : 'uninitialized';
  }

  function stopPlayback() {
    for (const s of activeSources) {
      try { s.onended = null; s.stop(); } catch (_) {}
    }
    activeSources = [];
    nextPlayTime = 0;
    callbacks.onSpeakingChange(false);
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }

  /**
   * Plays server-synthesized MP3 / WAV (from Edge-TTS or Gemini TTS) via unlocked AudioContext!
   * Works 100% reliably on iPad Safari, drives Lip-Sync AnalyserNode, and feeds Simli if active.
   */
  async function playEncodedAudio(base64, mimeType, fallbackText = '', speechRate = 0.88) {
    stopPlayback();
    unlockAudio();

    if (base64 && audioCtx) {
      try {
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        const ab = base64ToArrayBuffer(base64);
        const audioBuf = await audioCtx.decodeAudioData(ab.slice(0));

        // Optional: feed decoded PCM to Simli if active
        if (window.BrightSpeakAvatar && window.BrightSpeakAvatar.isSimliActive()) {
          const ch0 = audioBuf.getChannelData(0);
          const pcm = new Int16Array(ch0.length);
          for (let i = 0; i < ch0.length; i++) {
            const s = Math.max(-1, Math.min(1, ch0[i]));
            pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
          window.BrightSpeakAvatar.feedSimliPcm(pcm, audioBuf.sampleRate);
        }

        return await new Promise((resolve) => {
          const src = audioCtx.createBufferSource();
          src.buffer = audioBuf;
          src.connect(analyser || audioCtx.destination);
          activeSources.push(src);
          callbacks.onSpeakingChange(true);
          src.onended = () => {
            activeSources = activeSources.filter((x) => x !== src);
            if (!activeSources.length) callbacks.onSpeakingChange(false);
            resolve(true);
          };
          src.start(0);
        });
      } catch (e) {
        console.warn('[BrightSpeakLive] decodeAudioData failed, trying <audio> fallback:', e.message);
      }
    }

    // Fallback 2: browser SpeechSynthesis (bilingual Thai/English auto-detect!)
    if ('speechSynthesis' in window && fallbackText) {
      return new Promise((resolve) => {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(fallbackText);
          u.lang = /[\u0E00-\u0E7F]/.test(fallbackText) ? 'th-TH' : 'en-US';
          u.rate = speechRate;
          callbacks.onSpeakingChange(true);
          u.onend = () => { callbacks.onSpeakingChange(false); resolve(true); };
          u.onerror = () => { callbacks.onSpeakingChange(false); resolve(false); };
          window.speechSynthesis.speak(u);
        } catch (_) {
          callbacks.onSpeakingChange(false);
          resolve(false);
        }
      });
    }
    return false;
  }

  /**
   * Queues a raw 24kHz signed Int16 PCM chunk from Gemini Live for gapless playback!
   */
  function enqueuePcm24k(base64Pcm, sampleRate = 24000) {
    if (!audioCtx) unlockAudio();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
      callbacks.onAudioStateChange(audioCtx.state);
    }

    const ab = base64ToArrayBuffer(base64Pcm);
    const int16 = new Int16Array(ab);
    if (!int16.length) return;

    // Feed Simli WebRTC lip-sync if active
    callbacks.onAudioChunk(int16, sampleRate);
    if (window.BrightSpeakAvatar && window.BrightSpeakAvatar.isSimliActive()) {
      window.BrightSpeakAvatar.feedSimliPcm(int16, sampleRate);
    }

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const buf = audioCtx.createBuffer(1, float32.length, sampleRate);
    buf.getChannelData(0).set(float32);

    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(analyser || audioCtx.destination);

    const now = audioCtx.currentTime;
    if (nextPlayTime < now + 0.015) nextPlayTime = now + 0.03;
    const startAt = nextPlayTime;
    nextPlayTime += buf.duration;

    activeSources.push(src);
    callbacks.onSpeakingChange(true);
    src.onended = () => {
      activeSources = activeSources.filter((x) => x !== src);
      if (!activeSources.length && audioCtx && audioCtx.currentTime >= nextPlayTime - 0.05) {
        callbacks.onSpeakingChange(false);
      }
    };
    src.start(startAt);
  }

  /**
   * Downsamples microphone Float32 frames from AudioContext sampleRate (44.1/48kHz) -> 16kHz Int16 PCM
   */
  function downsampleTo16kInt16(float32, inRate) {
    if (inRate === 16000) {
      const out = new Int16Array(float32.length);
      for (let i = 0; i < float32.length; i++) {
        const s = Math.max(-1, Math.min(1, float32[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return out;
    }
    const ratio = inRate / 16000;
    const outLen = Math.floor(float32.length / ratio);
    const out = new Int16Array(outLen);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < outLen) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
      let accum = 0, count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer && i < float32.length; i++) {
        accum += float32[i];
        count++;
      }
      const s = Math.max(-1, Math.min(1, count ? accum / count : 0));
      out[offsetResult] = s < 0 ? s * 0x8000 : s * 0x7fff;
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    return out;
  }

  function startMicStream(mediaStream) {
    stopMicStream();
    if (!mediaStream || !audioCtx) return false;
    const audioTracks = mediaStream.getAudioTracks();
    if (!audioTracks.length) return false;

    try {
      const micOnlyStream = new MediaStream(audioTracks);
      micSourceNode = audioCtx.createMediaStreamSource(micOnlyStream);
      // ScriptProcessorNode works reliably across iPadOS Safari, iOS Safari, Android Chrome & Desktop!
      const bufSize = 4096;
      micProcessor = audioCtx.createScriptProcessor(bufSize, 1, 1);
      // Route through zero-gain so user never hears mic feedback!
      micGainZero = audioCtx.createGain();
      micGainZero.gain.value = 0;

      const waveBars = document.querySelectorAll('#voice-wave span');

      micProcessor.onaudioprocess = (ev) => {
        if (!ws || ws.readyState !== 1 || !liveReady || micMuted) return;
        const input = ev.inputBuffer.getChannelData(0);

        // Animate tiny mic meter bars
        let sumSq = 0;
        for (let i = 0; i < input.length; i += 8) sumSq += input[i] * input[i];
        const rms = Math.sqrt(sumSq / (input.length / 8));
        if (waveBars.length) {
          const h = Math.min(22, Math.max(5, Math.round(rms * 140)));
          waveBars.forEach((b, idx) => { b.style.height = `${Math.max(4, h - Math.abs(idx - 2) * 2)}px`; });
        }

        const pcm16 = downsampleTo16kInt16(input, audioCtx.sampleRate);
        const b64 = arrayBufferToBase64(pcm16.buffer);
        try {
          if (isGemini31) {
            ws.send(JSON.stringify({
              realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: b64 } }
            }));
          } else {
            ws.send(JSON.stringify({
              realtimeInput: { mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: b64 }] }
            }));
          }
        } catch (_) {}
      };

      micSourceNode.connect(micProcessor);
      micProcessor.connect(micGainZero);
      micGainZero.connect(audioCtx.destination);
      return true;
    } catch (e) {
      console.warn('[BrightSpeakLive] Mic stream setup failed:', e.message);
      return false;
    }
  }

  function stopMicStream() {
    if (micProcessor) { try { micProcessor.disconnect(); } catch (_) {} micProcessor = null; }
    if (micSourceNode) { try { micSourceNode.disconnect(); } catch (_) {} micSourceNode = null; }
    if (micGainZero) { try { micGainZero.disconnect(); } catch (_) {} micGainZero = null; }
  }

  function startVideoStream(captureFrameFn, intervalMs = 4000) {
    stopVideoStream();
    if (typeof captureFrameFn !== 'function') return;
    const safeInterval = Math.max(1000, Math.min(15000, Number(intervalMs) || 4000));
    videoTimer = setInterval(() => {
      if (!ws || ws.readyState !== 1 || !liveReady) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const frame = captureFrameFn(0.45);
      if (!frame) return;
      const data = frame.replace(/^data:image\/jpeg;base64,/, '');
      if (usageState) usageState.videoFramesSent += 1;
      try {
        if (isGemini31) {
          ws.send(JSON.stringify({ realtimeInput: { video: { mimeType: 'image/jpeg', data } } }));
        } else {
          ws.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: 'image/jpeg', data }] } }));
        }
      } catch (_) {}
    }, safeInterval);
  }

  function stopVideoStream() {
    if (videoTimer) { clearInterval(videoTimer); videoTimer = null; }
  }

  function sendTextCue(text) {
    if (!text) return false;
    if (!ws || ws.readyState !== 1 || !liveReady) {
      // Mid-reconnect: hold the cue and deliver it on the new socket (same voice) instead of dropping to HTTP TTS
      if (isReconnecting()) {
        pendingCues.push(String(text));
        if (pendingCues.length > 3) pendingCues.shift();
        return true;
      }
      return false;
    }
    lastSendAt = performance.now();
    firstChunkAt = 0;
    if (isGemini31) {
      ws.send(JSON.stringify({ realtimeInput: { text: String(text) } }));
    } else {
      ws.send(JSON.stringify({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: String(text) }] }],
          turnComplete: true
        }
      }));
    }
    return true;
  }

  function setMicMuted(muted) {
    micMuted = Boolean(muted);
  }

  // ── Session lifetime: Gemini Live closes every WebSocket after ~10 minutes (it sends goAway first).
  // We keep the SAME conversation, voice and token meter by reopening with the latest
  // sessionResumption handle, instead of silently falling back to the slower HTTP voice.
  const MAX_RECONNECT_ATTEMPTS = 4;
  let liveSession = null;
  let modelTurnActive = false;
  let pendingCues = [];

  function isReconnecting() {
    return Boolean(liveSession && !liveSession.closedByUser && !liveReady && liveSession.everReady);
  }

  function parseDurationMs(d) {
    if (d == null) return 0;
    if (typeof d === 'number') return d * 1000;
    if (typeof d === 'object') return (Number(d.seconds) || 0) * 1000 + Math.round((Number(d.nanos) || 0) / 1e6);
    const n = parseFloat(String(d));
    return Number.isFinite(n) ? n * 1000 : 0;
  }

  function buildSetupPayload(ls, handle) {
    const cfg = ls.cfg;
    const setupPayload = {
      model: cfg.model,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voiceName || 'Aoede' } }
        }
      },
      outputAudioTranscription: {},
      inputAudioTranscription: {},
      systemInstruction: { parts: [{ text: cfg.liveSystemPrompt }] }
    };
    if (ls.useCompression) {
      const trig = Number(cfg.contextWindowCompression.triggerTokens) || 16000;
      const targ = Number(cfg.contextWindowCompression.targetTokens) || 8000;
      setupPayload.contextWindowCompression = {
        triggerTokens: String(trig),
        slidingWindow: { targetTokens: String(targ) }
      };
    }
    if (ls.useResumption) setupPayload.sessionResumption = handle ? { handle } : {};
    if (Array.isArray(cfg.liveTools) && cfg.liveTools.length) {
      setupPayload.tools = cfg.liveTools;
    }
    return setupPayload;
  }

  function startMediaStreams(ls) {
    if (ls.mediaStream) startMicStream(ls.mediaStream);
    const videoMs = Number(ls.cfg.videoIntervalMs) || 4000;
    if (ls.cameraMode === 'full-1fps' && ls.captureFrameFn) startVideoStream(ls.captureFrameFn, videoMs);
    else if (ls.cameraMode === 'snapshot' && ls.captureFrameFn) startVideoStream(ls.captureFrameFn, Math.max(6000, videoMs));
  }

  // Opens one socket for the session; resolves true once setupComplete arrives and it becomes the active socket.
  function openSocket(ls, handle) {
    return new Promise((resolve) => {
      let sock;
      let ready = false;
      let settled = false;
      const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      try {
        sock = new WebSocket(ls.cfg.wsUrl);
      } catch (_) {
        return done(false);
      }
      const timeout = setTimeout(() => {
        if (ready) return;
        try { sock.onclose = null; sock.close(); } catch (_) {}
        done(false);
      }, 9000);

      sock.onopen = () => {
        sock.send(JSON.stringify({ setup: buildSetupPayload(ls, handle) }));
      };

      sock.onmessage = async (ev) => {
        let raw = ev.data;
        if (raw instanceof Blob) raw = await raw.text();
        let msg;
        try { msg = JSON.parse(raw); } catch (_) { return; }
        if (liveSession !== ls) return;

        if (msg.setupComplete && !ready) {
          ready = true;
          clearTimeout(timeout);
          const old = ws;
          ws = sock;
          if (old && old !== sock) {
            try { old.onclose = null; old.onerror = null; old.close(); } catch (_) {}
          }
          liveReady = true;
          ls.everReady = true;
          modelTurnActive = false;
          startMediaStreams(ls);
          done(true);
          return;
        }
        handleServerMessage(ls, sock, msg);
      };

      sock.onerror = () => {};

      sock.onclose = () => {
        clearTimeout(timeout);
        if (!ready) { done(false); return; }
        if (liveSession !== ls || ls.closedByUser || sock !== ws) return;
        liveReady = false;
        ws = null;
        stopMicStream();
        stopVideoStream();
        if (ls.rotating) return; // the rotation already opening a new socket takes over
        scheduleReconnect(ls);
      };
    });
  }

  function onSocketRestored(ls, resumed) {
    callbacks.onStatus(resumed ? '⚡ ต่อสายครูสำเร็จ (เสียงเดิม · จำบทสนทนาเดิม)' : '⚡ ต่อสายครูใหม่สำเร็จ (เสียงเดิม)');
    const cues = pendingCues;
    pendingCues = [];
    if (typeof callbacks.onReconnected === 'function') callbacks.onReconnected({ resumed });
    cues.forEach((c, i) => setTimeout(() => sendTextCue(c), 300 + i * 200));
  }

  function scheduleReconnect(ls) {
    if (liveSession !== ls || ls.closedByUser || ls.reconnectTimer) return;
    if (ls.attempts >= MAX_RECONNECT_ATTEMPTS) {
      pendingCues = [];
      ls.closedByUser = true;
      callbacks.onDisconnect('reconnect-failed');
      return;
    }
    ls.attempts += 1;
    callbacks.onStatus(`🔄 กำลังต่อสายครูใหม่ (${ls.attempts}/${MAX_RECONNECT_ATTEMPTS})...`);
    ls.reconnectTimer = setTimeout(async () => {
      ls.reconnectTimer = null;
      if (liveSession !== ls || ls.closedByUser) return;
      const hadHandle = Boolean(ls.useResumption && ls.handle);
      let ok = await openSocket(ls, hadHandle ? ls.handle : null);
      let resumed = ok && hadHandle;
      if (!ok && hadHandle && liveSession === ls) {
        // Expired/invalid handle: start a fresh session with the same voice & prompt
        ls.handle = null;
        ok = await openSocket(ls, null);
        resumed = false;
      }
      if (liveSession !== ls || ls.closedByUser) return;
      if (ok) {
        ls.attempts = 0;
        onSocketRestored(ls, resumed);
      } else {
        scheduleReconnect(ls);
      }
    }, ls.attempts === 1 ? 150 : 800 * ls.attempts);
  }

  // goAway: hand over to a new socket at the next pause so the teacher never stops mid-sentence
  function requestRotate(ls, timeLeftMs) {
    if (!ls.useResumption || ls.rotating) return;
    ls.rotatePending = true;
    clearTimeout(ls.rotateTimer);
    ls.rotateTimer = setTimeout(() => doRotate(ls), Math.max(0, timeLeftMs - 2000));
    if (!modelTurnActive) doRotate(ls);
  }

  function doRotate(ls) {
    if (liveSession !== ls || ls.closedByUser || ls.rotating || !ls.rotatePending) return;
    ls.rotatePending = false;
    clearTimeout(ls.rotateTimer);
    ls.rotating = true;
    const hadHandle = Boolean(ls.handle);
    openSocket(ls, ls.handle).then((ok) => {
      ls.rotating = false;
      if (liveSession !== ls || ls.closedByUser) return;
      if (ok) onSocketRestored(ls, hadHandle);
      else if (!ws) scheduleReconnect(ls);
    });
  }

  async function handleServerMessage(ls, sock, msg) {
    if (msg.usageMetadata) {
      recordUsageMetadata(msg.usageMetadata);
    }

    if (msg.sessionResumptionUpdate) {
      const u = msg.sessionResumptionUpdate;
      if (u.newHandle && u.resumable !== false) ls.handle = u.newHandle;
    }

    if (msg.goAway) {
      requestRotate(ls, parseDurationMs(msg.goAway.timeLeft));
    }

    // REAL-TIME TEACHER BOARD CONTROL VIA GEMINI LIVE FUNCTION CALLING!
    if (msg.toolCall && Array.isArray(msg.toolCall.functionCalls)) {
      const functionResponses = [];
      for (const fc of msg.toolCall.functionCalls) {
        let result = { ok: true };
        try {
          result = await callbacks.onToolCall(fc.name, fc.args || {});
        } catch (e) {
          result = { ok: false, error: e.message || 'Tool execution error' };
        }
        functionResponses.push({
          id: fc.id,
          name: fc.name,
          response: result && typeof result === 'object' ? result : { ok: true, result }
        });
      }
      const target = sock.readyState === 1 ? sock : ws;
      if (target && target.readyState === 1) {
        target.send(JSON.stringify({ toolResponse: { functionResponses } }));
      }
      return;
    }

    const sc = msg.serverContent;
    if (!sc) return;

    // Child interrupted teacher naturally (barge-in)!
    if (sc.interrupted) {
      stopPlayback();
      curOutputTranscript = '';
      modelTurnActive = false;
      if (ls.rotatePending) doRotate(ls);
      return;
    }

    if (sc.inputTranscription && sc.inputTranscription.text) {
      curInputTranscript += sc.inputTranscription.text;
      // overTeacher: heard while the teacher's audio was playing (could be speaker echo of the teacher's own model word)
      childSpeechLog.push({ at: Date.now(), text: sc.inputTranscription.text, overTeacher: activeSources.length > 0 });
      if (childSpeechLog.length > 60) childSpeechLog = childSpeechLog.slice(-40);
      callbacks.onChildText(curInputTranscript.trim());
    }

    if (sc.outputTranscription && sc.outputTranscription.text) {
      curOutputTranscript += sc.outputTranscription.text;
      callbacks.onTeacherText(curOutputTranscript.trim(), false);
    }

    if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
      modelTurnActive = true;
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData && part.inlineData.data) {
          if (!firstChunkAt && lastSendAt) {
            firstChunkAt = performance.now();
            const ms = Math.round(firstChunkAt - lastSendAt);
            if (ms > 0 && ms < 15000) {
              if (usageState) {
                usageState.ttftSumMs += ms;
                usageState.ttftCount += 1;
              }
              const costTag = usageState && usageState.totalTokens > 0
                ? ` · ฿${usageState.costThb.toFixed(2)} (${(usageState.totalTokens / 1000).toFixed(1)}k tok)`
                : '';
              callbacks.onStatus(`⚡ ${(ms / 1000).toFixed(2)}s${costTag}`);
            }
          }
          const rateMatch = /rate=(\d+)/.exec(part.inlineData.mimeType || '');
          const sr = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
          enqueuePcm24k(part.inlineData.data, sr);
        }
      }
    }

    if (sc.turnComplete) {
      modelTurnActive = false;
      if (curOutputTranscript.trim()) {
        callbacks.onTeacherText(curOutputTranscript.trim(), true);
      }
      curOutputTranscript = '';
      curInputTranscript = '';
      lastSendAt = 0;
      firstChunkAt = 0;
      if (ls.rotatePending) doRotate(ls);
    }
  }

  async function connect(liveCfg, { mediaStream = null, captureFrameFn = null, cameraMode = 'full-1fps' } = {}) {
    disconnect();
    unlockAudio();
    isGemini31 = Boolean(liveCfg.isGemini31);
    micMuted = false;
    pendingCues = [];

    // Try the full feature set first, then degrade if the API rejects a field
    const wantCompression = Boolean(liveCfg.contextWindowCompression);
    const attempts = [
      { useCompression: wantCompression, useResumption: true },
      { useCompression: wantCompression, useResumption: false },
      ...(wantCompression ? [{ useCompression: false, useResumption: false }] : [])
    ];
    for (const feat of attempts) {
      const ls = {
        cfg: liveCfg, mediaStream, captureFrameFn, cameraMode,
        ...feat,
        handle: null, attempts: 0, everReady: false, closedByUser: false,
        rotating: false, rotatePending: false, rotateTimer: null, reconnectTimer: null
      };
      liveSession = ls;
      usageState = createFreshUsageState({
        ...liveCfg,
        contextWindowCompression: feat.useCompression ? liveCfg.contextWindowCompression : null
      });
      callbacks.onStatus('🔌 กำลังเชื่อม Gemini Live...');
      const ok = await openSocket(ls, null);
      if (liveSession !== ls) return false; // disconnected while connecting
      if (ok) {
        const compTag = feat.useCompression ? ' · ประหยัดบริบท' : '';
        callbacks.onStatus(`⚡ Gemini Live สด${compTag}`);
        return true;
      }
    }
    liveSession = null;
    callbacks.onStatus('⚠️ Live timeout → HTTP');
    return false;
  }

  function disconnect() {
    if (liveSession) {
      liveSession.closedByUser = true;
      clearTimeout(liveSession.rotateTimer);
      clearTimeout(liveSession.reconnectTimer);
      liveSession = null;
    }
    pendingCues = [];
    modelTurnActive = false;
    liveReady = false;
    curOutputTranscript = '';
    curInputTranscript = '';
    childSpeechLog = [];
    childSpeechCheckpointAt = 0;
    stopMicStream();
    stopVideoStream();
    stopPlayback();
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.close(); } catch (_) {}
      ws = null;
    }
    if (speakingCheckTimer) { clearInterval(speakingCheckTimer); speakingCheckTimer = null; }
  }

  function markChildSpeechCheckpoint() {
    childSpeechCheckpointAt = Date.now();
  }

  // What the child's mic transcription heard recently (independent of what the teacher model claims it heard)
  function getRecentChildSpeech(windowMs = 15000) {
    const since = Math.max(Date.now() - windowMs, childSpeechCheckpointAt ? childSpeechCheckpointAt - 1200 : 0);
    const recent = childSpeechLog.filter((c) => c.at >= since);
    const clean = recent.filter((c) => !c.overTeacher);
    return (clean.length ? clean : recent).map((c) => c.text).join('').replace(/\s+/g, ' ').trim();
  }

  return {
    setCallbacks,
    getRecentChildSpeech,
    markChildSpeechCheckpoint,
    unlockAudio,
    getAnalyser,
    getAudioState,
    playEncodedAudio,
    stopPlayback,
    connect,
    disconnect,
    sendTextCue,
    setMicMuted,
    isMicMuted: () => micMuted,
    isLiveConnected: () => liveReady && ws && ws.readyState === 1,
    isReconnecting,
    isCompressionActive: () => Boolean(liveSession && liveSession.useCompression),
    getUsageStats
  };
})();
