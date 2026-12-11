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
  let firstChunkAt = 0;
  let lastSendAt = 0;
  let speakingCheckTimer = null;

  let callbacks = {
    onStatus: () => {},
    onTeacherText: () => {},
    onChildText: () => {},
    onSpeakingChange: () => {},
    onAudioChunk: () => {},
    onAudioStateChange: () => {},
    onToolCall: async () => ({ ok: true }),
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
        if (isGemini31) {
          ws.send(JSON.stringify({
            realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: b64 } }
          }));
        } else {
          ws.send(JSON.stringify({
            realtimeInput: { mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: b64 }] }
          }));
        }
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

  function startVideoStream(captureFrameFn, intervalMs = 1100) {
    stopVideoStream();
    if (typeof captureFrameFn !== 'function') return;
    videoTimer = setInterval(() => {
      if (!ws || ws.readyState !== 1 || !liveReady) return;
      const frame = captureFrameFn(0.45);
      if (!frame) return;
      const data = frame.replace(/^data:image\/jpeg;base64,/, '');
      if (isGemini31) {
        ws.send(JSON.stringify({ realtimeInput: { video: { mimeType: 'image/jpeg', data } } }));
      } else {
        ws.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: 'image/jpeg', data }] } }));
      }
    }, intervalMs);
  }

  function stopVideoStream() {
    if (videoTimer) { clearInterval(videoTimer); videoTimer = null; }
  }

  function sendTextCue(text) {
    if (!ws || ws.readyState !== 1 || !liveReady || !text) return false;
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

  function connect(liveCfg, { mediaStream = null, captureFrameFn = null, cameraMode = 'full-1fps' } = {}) {
    disconnect();
    unlockAudio();
    isGemini31 = Boolean(liveCfg.isGemini31);
    micMuted = false;

    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (!settled) { settled = true; resolve(ok); }
      };

      try {
        ws = new WebSocket(liveCfg.wsUrl);
      } catch (e) {
        callbacks.onStatus('⚠️ Live WS failed');
        return finish(false);
      }

      const timeout = setTimeout(() => {
        if (!liveReady) {
          callbacks.onStatus('⚠️ Live timeout → HTTP');
          disconnect();
          finish(false);
        }
      }, 9000);

      ws.onopen = () => {
        callbacks.onStatus('🔌 กำลังเชื่อม Gemini Live...');
        const setupPayload = {
          model: liveCfg.model,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: liveCfg.voiceName || 'Aoede' } }
            }
          },
          outputAudioTranscription: {},
          inputAudioTranscription: {},
          systemInstruction: { parts: [{ text: liveCfg.liveSystemPrompt }] }
        };
        if (Array.isArray(liveCfg.liveTools) && liveCfg.liveTools.length) {
          setupPayload.tools = liveCfg.liveTools;
        }
        ws.send(JSON.stringify({ setup: setupPayload }));
      };

      ws.onmessage = async (ev) => {
        let raw = ev.data;
        if (raw instanceof Blob) raw = await raw.text();
        let msg;
        try { msg = JSON.parse(raw); } catch (_) { return; }

        if (msg.setupComplete) {
          clearTimeout(timeout);
          liveReady = true;
          callbacks.onStatus('⚡ Gemini Live สด (คุมกระดานได้!)');
          if (mediaStream) startMicStream(mediaStream);
          if (cameraMode === 'full-1fps' && captureFrameFn) startVideoStream(captureFrameFn, 1100);
          else if (cameraMode === 'snapshot' && captureFrameFn) startVideoStream(captureFrameFn, 4500);
          finish(true);
          return;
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
          if (ws && ws.readyState === 1) {
            ws.send(JSON.stringify({ toolResponse: { functionResponses } }));
          }
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        // Child interrupted teacher naturally (barge-in)!
        if (sc.interrupted) {
          stopPlayback();
          curOutputTranscript = '';
          return;
        }

        if (sc.inputTranscription && sc.inputTranscription.text) {
          curInputTranscript += sc.inputTranscription.text;
          callbacks.onChildText(curInputTranscript.trim());
        }

        if (sc.outputTranscription && sc.outputTranscription.text) {
          curOutputTranscript += sc.outputTranscription.text;
          callbacks.onTeacherText(curOutputTranscript.trim(), false);
        }

        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
          for (const part of sc.modelTurn.parts) {
            if (part.inlineData && part.inlineData.data) {
              if (!firstChunkAt && lastSendAt) {
                firstChunkAt = performance.now();
                const ms = Math.round(firstChunkAt - lastSendAt);
                if (ms > 0 && ms < 15000) {
                  callbacks.onStatus(`⚡ Live ${(ms / 1000).toFixed(2)}s · สด`);
                }
              }
              const rateMatch = /rate=(\d+)/.exec(part.inlineData.mimeType || '');
              const sr = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
              enqueuePcm24k(part.inlineData.data, sr);
            }
          }
        }

        if (sc.turnComplete) {
          if (curOutputTranscript.trim()) {
            callbacks.onTeacherText(curOutputTranscript.trim(), true);
          }
          curOutputTranscript = '';
          curInputTranscript = '';
          lastSendAt = 0;
          firstChunkAt = 0;
        }
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        if (!liveReady) {
          disconnect();
          finish(false);
        }
      };

      ws.onclose = (e) => {
        clearTimeout(timeout);
        const wasReady = liveReady;
        liveReady = false;
        stopMicStream();
        stopVideoStream();
        if (!settled) finish(false);
        if (wasReady) callbacks.onDisconnect(e.code, e.reason);
      };
    });
  }

  function disconnect() {
    liveReady = false;
    stopMicStream();
    stopVideoStream();
    stopPlayback();
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.close(); } catch (_) {}
      ws = null;
    }
    if (speakingCheckTimer) { clearInterval(speakingCheckTimer); speakingCheckTimer = null; }
  }

  return {
    setCallbacks,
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
    isLiveConnected: () => liveReady && ws && ws.readyState === 1
  };
})();
