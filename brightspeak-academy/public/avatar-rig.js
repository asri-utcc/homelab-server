'use strict';

/**
 * BrightSpeak AI Photorealistic Lip-Sync Face Rig v5 + Dynamic Camera Framing + Simli WebRTC Bridge
 * - Uses REAL AI-Generated 4-State Photorealistic Mouth Viseme Sprites (closed / smile / open / round)
 *   sub-pixel aligned via MediaPipe FaceMesh for ALL 15 teacher outfits!
 * - ZERO uncanny painted black ovals or sliced jaws — 100% real human lips, teeth, chin & smile!
 * - Smooth audio-driven crossfading at 60fps: relaxes to warm closed-lip listening smile when quiet,
 *   flows organically between smile / open-Ah / round-Oh while speaking!
 * - Natural eyelid blinking (sampled from forehead skin) + micro-breathing + head nods + camera framing!
 * - Full Simli WebRTC PeerConnection bridge when SIMLI_API_KEY + Face ID are configured.
 */
window.BrightSpeakAvatar = (function () {
  let canvas = null;
  let ctx2d = null;
  let landmarksMap = null;
  let visemeManifest = null;
  let portraitOffscreen = null;
  let currentRig = null;
  let currentVisemeEntry = null;
  let currentVisemeImg = null;
  let sampledSkinRgb = [224, 185, 160];

  let rafId = null;
  let analyser = null;
  let freqBins = null;
  let running = false;

  // Speech & expression state
  let speaking = false;
  let listening = false;
  let manualPulse = 0;
  let smoothOpen = 0;
  let smoothRound = 0.25;
  let smoothEnergy = 0;
  let currentEmotion = 'happy';

  // Blinking state
  let nextBlinkAt = performance.now() + 2400;
  let blinkStartAt = 0;
  let blinkDuration = 150;
  let pendingDoubleBlink = false;

  // Dynamic randomized camera framing state (smoothly glides between natural webcam distances, ALWAYS keeping head & eyes centered!)
  const FRAMING_PRESETS = [
    { name: 'closeup-warm',    scale: 1.18, panX:  0.00,  panY:  0.03, tilt:  0.005 },
    { name: 'medium-close',    scale: 1.08, panX:  0.01,  panY:  0.01, tilt: -0.004 },
    { name: 'medium-relaxed',  scale: 0.96, panX:  0.00,  panY: -0.01, tilt:  0.002 },
    { name: 'lean-in-curious', scale: 1.15, panX: -0.020, panY:  0.02, tilt:  0.010 },
    { name: 'lean-back-warm',  scale: 0.92, panX:  0.016, panY: -0.02, tilt: -0.007 },
    { name: 'casual-right',    scale: 1.10, panX:  0.024, panY:  0.02, tilt: -0.005 },
    { name: 'casual-left',     scale: 1.09, panX: -0.024, panY:  0.02, tilt:  0.006 }
  ];
  let camCur = { scale: 1.15, panX: 0, panY: 0.04, tilt: 0 };
  let camTarget = { ...FRAMING_PRESETS[1] };
  let lastFramingIdx = 1;
  let nextAutoFrameAt = performance.now() + 9000;

  // Simli WebRTC state
  let simliPc = null;
  let simliDc = null;
  let simliActive = false;

  // Living Video Teacher (real Google Flow video loops) — replaces the photo canvas when the outfit has loops
  let videoMode = false;

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  async function ensureLandmarksLoaded() {
    if (landmarksMap) return landmarksMap;
    try {
      const r = await fetch(`${apiBase()}/assets/teachers/face-landmarks.json?v=5`, { cache: 'no-store' });
      if (r.ok) landmarksMap = await r.json();
    } catch (_) {
      landmarksMap = {};
    }
    return landmarksMap || {};
  }

  async function ensureVisemeManifestLoaded() {
    if (visemeManifest) return visemeManifest;
    try {
      const r = await fetch(`${apiBase()}/assets/teachers/visemes/manifest.json?v=5`, { cache: 'no-store' });
      if (r.ok) visemeManifest = await r.json();
    } catch (_) {
      visemeManifest = {};
    }
    return visemeManifest || {};
  }

  function pickSkinSampleFromPortrait(offCanvas, rig) {
    try {
      const g = offCanvas.getContext('2d', { willReadFrequently: true });
      const w = offCanvas.width;
      const h = offCanvas.height;
      const sx = Math.round(rig.forehead[0] * w);
      const sy = Math.round((rig.forehead[1] + 0.055) * h);
      const d = g.getImageData(Math.max(0, sx - 4), Math.max(0, sy - 4), 9, 9).data;
      let r = 0, gr = 0, b = 0, c = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 200) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; c++; }
      }
      if (c > 0) {
        sampledSkinRgb = [Math.round(r / c), Math.round(gr / c), Math.round(b / c)];
      } else if (rig.eyelidColor) {
        sampledSkinRgb = rig.eyelidColor;
      }
    } catch (_) {
      if (rig && rig.eyelidColor) sampledSkinRgb = rig.eyelidColor;
    }
  }

  function randomizeFraming(reason = 'auto') {
    let pool = FRAMING_PRESETS.map((_, i) => i).filter((i) => i !== lastFramingIdx);
    if (reason === 'listening') pool = [0, 1, 3, 5, 6].filter((i) => i !== lastFramingIdx);
    if (reason === 'celebrate') pool = [2, 4, 1].filter((i) => i !== lastFramingIdx);
    const idx = pool[Math.floor(Math.random() * pool.length)] ?? 0;
    lastFramingIdx = idx;
    const p = FRAMING_PRESETS[idx];
    camTarget = {
      name: p.name,
      scale: p.scale + (Math.random() - 0.5) * 0.05,
      panX: p.panX + (Math.random() - 0.5) * 0.012,
      panY: p.panY + (Math.random() - 0.5) * 0.016,
      tilt: p.tilt + (Math.random() - 0.5) * 0.004
    };
    nextAutoFrameAt = performance.now() + 9000 + Math.random() * 8000;
    return camTarget.name;
  }

  async function init(canvasEl, outfitId, imageUrl) {
    canvas = canvasEl;
    if (!canvas) return;
    ctx2d = canvas.getContext('2d');
    await Promise.all([ensureLandmarksLoaded(), ensureVisemeManifestLoaded()]);
    await loadOutfit(outfitId, imageUrl);
    videoMode = false;
    canvas.style.visibility = '';
    if (window.BrightSpeakVideoTeacher && canvas.parentElement) {
      videoMode = await window.BrightSpeakVideoTeacher.attach(canvas.parentElement, outfitId, { greet: true });
      if (videoMode) canvas.style.visibility = 'hidden';
    }
    randomizeFraming('start');
    if (!running) {
      running = true;
      rafId = requestAnimationFrame(renderLoop);
    }
  }

  function loadImage(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function loadOutfit(outfitId, imageUrl) {
    const [lmMap, vMap] = await Promise.all([ensureLandmarksLoaded(), ensureVisemeManifestLoaded()]);
    currentRig = lmMap[outfitId] || null;
    currentVisemeEntry = vMap[outfitId] || null;
    currentVisemeImg = null;

    const [img, vImg] = await Promise.all([
      loadImage(imageUrl),
      currentVisemeEntry && currentVisemeEntry.sprite
        ? loadImage(`${apiBase()}${currentVisemeEntry.sprite}?v=5`)
        : Promise.resolve(null)
    ]);

    if (img) {
      portraitOffscreen = document.createElement('canvas');
      portraitOffscreen.width = img.naturalWidth || img.width;
      portraitOffscreen.height = img.naturalHeight || img.height;
      portraitOffscreen.getContext('2d').drawImage(img, 0, 0);
      if (currentRig) pickSkinSampleFromPortrait(portraitOffscreen, currentRig);
    }
    if (vImg) currentVisemeImg = vImg;
    return Boolean(img);
  }

  function setAnalyser(node) {
    analyser = node;
    freqBins = node ? new Uint8Array(node.frequencyBinCount) : null;
  }

  function setSpeaking(isSpk, emotion = null) {
    const wasSpeaking = speaking;
    speaking = Boolean(isSpk);
    if (emotion) currentEmotion = emotion;
    if (videoMode) window.BrightSpeakVideoTeacher.setSpeaking(speaking);
    if (speaking && !wasSpeaking && Math.random() < 0.6) {
      randomizeFraming('speaking');
    }
  }

  function setListening(isLst) {
    const was = listening;
    listening = Boolean(isLst);
    if (listening && !was && Math.random() < 0.4) {
      randomizeFraming('listening');
    }
  }

  function setEmotion(emotion) {
    currentEmotion = emotion || 'happy';
    if (videoMode) window.BrightSpeakVideoTeacher.setEmotion(currentEmotion);
    if (emotion === 'excited' || emotion === 'surprised') {
      randomizeFraming('celebrate');
    }
  }

  function setManualSpeechPulse(level) {
    manualPulse = Math.max(0, Math.min(1, Number(level) || 0));
  }

  function computeAudioViseme(now) {
    let targetOpen = 0;
    let targetRound = 0.25;
    let isAudioActive = false;

    if (analyser && freqBins) {
      analyser.getByteFrequencyData(freqBins);
      const n = freqBins.length;
      let lowSum = 0, lowC = 0;
      let midSum = 0, midC = 0;
      let hiSum = 0, hiC = 0;
      for (let i = 1; i < n; i++) {
        const v = freqBins[i] / 255;
        if (i <= Math.max(4, Math.floor(n * 0.08))) { lowSum += v; lowC++; }
        else if (i <= Math.floor(n * 0.28)) { midSum += v; midC++; }
        else if (i <= Math.floor(n * 0.62)) { hiSum += v; hiC++; }
      }
      const low = lowC ? lowSum / lowC : 0;
      const mid = midC ? midSum / midC : 0;
      const hi = hiC ? hiSum / hiC : 0;

      const energy = low * 0.45 + mid * 0.72 + hi * 0.20;
      if (energy > 0.04) {
        isAudioActive = true;
        // Organic syllable cadence wave layered gently over real vocal loudness
        const t = now * 0.001;
        const syllWave = 0.62 + 0.38 * Math.sin(t * 14.5 + Math.sin(t * 5.2));
        targetOpen = Math.min(1, Math.pow((energy - 0.035) * 2.55, 0.82) * syllWave);
        const ratio = low / (mid + hi + 0.09);
        const roundWave = 0.5 + 0.5 * Math.sin(t * 6.3 + 1.1);
        targetRound = Math.max(0, Math.min(1, ratio * 0.42 * 0.65 + roundWave * 0.35));
      }
    }

    // Fallback smooth articulation when browser speechSynthesis or manual demo pulse is active
    if (!isAudioActive && (speaking || manualPulse > 0.02)) {
      const t = now * 0.001;
      const env = manualPulse > 0.02 ? manualPulse : 0.78;
      const syll = Math.max(0, Math.sin(t * 11.5) * 0.55 + Math.sin(t * 19.2) * 0.30 + 0.35);
      targetOpen = Math.min(0.95, syll * env);
      targetRound = 0.5 + 0.5 * Math.sin(t * 5.4);
      isAudioActive = true;
    }

    // Silky smooth inertia — feels like real human facial muscles (never snappy or robotic!)
    const openAlpha = targetOpen > smoothOpen ? 0.34 : 0.20;
    smoothOpen += (targetOpen - smoothOpen) * openAlpha;
    smoothRound += (targetRound - smoothRound) * 0.16;
    smoothEnergy += ((isAudioActive ? 1 : 0) - smoothEnergy) * 0.14;

    return { open: smoothOpen, round: smoothRound, active: smoothEnergy };
  }

  function computeBlink(now) {
    if (now >= nextBlinkAt && blinkStartAt === 0) {
      blinkStartAt = now;
      blinkDuration = 135 + Math.random() * 45;
      pendingDoubleBlink = Math.random() < 0.18;
    }
    if (blinkStartAt === 0) return 0;
    const t = (now - blinkStartAt) / blinkDuration;
    if (t >= 1) {
      blinkStartAt = 0;
      if (pendingDoubleBlink) {
        pendingDoubleBlink = false;
        nextBlinkAt = now + 170;
      } else {
        nextBlinkAt = now + 2600 + Math.random() * 3200;
      }
      return 0;
    }
    return Math.sin(Math.pow(t, 0.85) * Math.PI);
  }

  function drawVisemeFrame(g, frameIdx, alpha, box, w, h) {
    if (!currentVisemeImg || !currentVisemeEntry || alpha <= 0.01) return;
    const fw = currentVisemeEntry.frameW;
    const fh = currentVisemeEntry.frameH;
    const dx = box.x * w;
    const dy = box.y * h;
    const dw = box.w * w;
    const dh = box.h * h;
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, alpha));
    g.drawImage(currentVisemeImg, frameIdx * fw, 0, fw, fh, dx, dy, dw, dh);
    g.restore();
  }

  function drawAnimatedFace(g, imgCanvas, rig, w, h, viseme, blink) {
    // 1. Base high-res portrait
    g.drawImage(imgCanvas, 0, 0, w, h);

    // 2. REAL AI Photorealistic 4-State Mouth Crossfade (Frames: 0=closed, 1=smile, 2=open-Ah, 3=round-Oh)
    // Always paints a clean base viseme at alpha=1.0 first to avoid double-teeth ghosting,
    // then smoothly blends the target speaking mouth on top!
    if (currentVisemeImg && currentVisemeEntry && currentVisemeEntry.box) {
      const box = currentVisemeEntry.box;
      const o = viseme.open;
      const r = viseme.round;

      if (o < 0.06) {
        // Warm relaxed closed-lip listening smile (occasional gentle happy grin when excited!)
        drawVisemeFrame(g, 0, 1.0, box, w, h);
        const idleSmile = currentEmotion === 'excited' ? 0.55 : 0.14;
        if (idleSmile > 0.02) drawVisemeFrame(g, 1, idleSmile, box, w, h);
      } else if (r > 0.62 && o > 0.16 && o < 0.78) {
        // Rounded vowel articulation ("Oh / Oo / Wu") — smooth glide from closed -> round
        const roundAmt = Math.min(1, (o - 0.10) * 1.45);
        drawVisemeFrame(g, 0, 1.0, box, w, h);
        drawVisemeFrame(g, 3, roundAmt, box, w, h);
      } else if (o < 0.42) {
        // Soft consonant / gentle syllable — smooth glide closed -> smiling parted lips
        const frac = (o - 0.06) / 0.36;
        drawVisemeFrame(g, 0, 1.0, box, w, h);
        drawVisemeFrame(g, 1, frac, box, w, h);
      } else {
        // Expressive open vowel ("Ah / Eh / Ay") — smooth glide smiling parted lips -> natural AI open mouth!
        const frac = Math.min(1, (o - 0.42) / 0.50);
        drawVisemeFrame(g, 1, 1.0, box, w, h);
        drawVisemeFrame(g, 2, frac, box, w, h);
      }
    }

    if (!rig) return;

    // 3. Natural Eyelid Blinking (sampled forehead skin tone + soft lash line)
    if (blink > 0.04) {
      const eyes = [rig.leftEye, rig.rightEye];
      for (const eye of eyes) {
        const x1 = eye.outer[0] * w, y1 = eye.outer[1] * h;
        const x2 = eye.inner[0] * w, y2 = eye.inner[1] * h;
        const topY = eye.top[1] * h;
        const botY = eye.bottom[1] * h;
        const cx = (x1 + x2) * 0.5;
        const cy = (topY + botY) * 0.5;
        const rx = Math.hypot(x2 - x1, y2 - y1) * 0.56;
        const ry = Math.max(3, Math.abs(botY - topY) * 0.72);

        g.save();
        g.beginPath();
        g.ellipse(cx, cy, rx, ry * 1.15, 0, 0, Math.PI * 2);
        g.clip();

        const lidBottom = (topY - ry * 0.35) + (ry * 2.35) * blink;
        const [sr, sg, sb] = sampledSkinRgb;
        const lidGrad = g.createLinearGradient(cx, topY - ry, cx, lidBottom);
        lidGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, 0.96)`);
        lidGrad.addColorStop(0.8, `rgba(${Math.max(0, sr - 14)}, ${Math.max(0, sg - 14)}, ${Math.max(0, sb - 12)}, 0.98)`);
        lidGrad.addColorStop(1, `rgba(${Math.max(0, sr - 38)}, ${Math.max(0, sg - 36)}, ${Math.max(0, sb - 32)}, 0.98)`);
        g.fillStyle = lidGrad;
        g.fillRect(cx - rx - 2, topY - ry * 1.5, rx * 2 + 4, lidBottom - (topY - ry * 1.5));

        g.strokeStyle = `rgba(38, 26, 22, ${(0.72 * blink).toFixed(2)})`;
        g.lineWidth = Math.max(1.4, rx * 0.11);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(cx - rx * 0.9, lidBottom - 1);
        g.quadraticCurveTo(cx, lidBottom + ry * 0.25 * blink, cx + rx * 0.9, lidBottom - 1);
        g.stroke();
        g.restore();
      }
    }
  }

  function renderLoop(now) {
    if (!running) return;
    rafId = requestAnimationFrame(renderLoop);
    if (!canvas || !ctx2d || !portraitOffscreen || simliActive || videoMode) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(rect.width * dpr);
    const ch = Math.round(rect.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    if (now >= nextAutoFrameAt) {
      randomizeFraming(listening ? 'listening' : 'auto');
    }

    const camLerp = 0.022;
    camCur.scale += (camTarget.scale - camCur.scale) * camLerp;
    camCur.panX += (camTarget.panX - camCur.panX) * camLerp;
    camCur.panY += (camTarget.panY - camCur.panY) * camLerp;
    camCur.tilt += (camTarget.tilt - camCur.tilt) * camLerp;

    const viseme = computeAudioViseme(now);
    const blink = computeBlink(now);

    const tSec = now * 0.001;
    const breathY = Math.sin(tSec * 1.55) * 2.0 * dpr;
    const talkNod = viseme.open > 0.08 ? Math.sin(tSec * 5.8) * viseme.open * 2.8 * dpr : 0;
    const talkTilt = viseme.open > 0.08 ? Math.sin(tSec * 2.1) * viseme.open * 0.016 : 0;
    const listenNod = listening && viseme.open < 0.06 ? Math.sin(tSec * 2.8) * 2.6 * dpr : 0;
    const idleSwayX = Math.sin(tSec * 0.72) * 3.0 * dpr;
    const idleTilt = Math.sin(tSec * 0.58) * 0.007;

    ctx2d.clearRect(0, 0, cw, ch);

    const pw = portraitOffscreen.width;
    const ph = portraitOffscreen.height;
    const eyeNormY = currentRig ? (currentRig.leftEye.top[1] + currentRig.rightEye.top[1]) * 0.5 : 0.30;
    const chinNormY = currentRig && currentRig.jaw && currentRig.jaw.chin ? currentRig.jaw.chin[1] : (eyeNormY + 0.20);
    const faceSpanNorm = Math.max(0.14, Math.min(0.32, (chinNormY - eyeNormY) * 1.65));

    // Scale consistently by FACE size so BOTH 1:1 square & 9:16 tall outfits frame head/eyes/shoulders identically!
    const targetFaceH = ch * 0.44;
    const faceBasedScale = targetFaceH / (ph * faceSpanNorm);
    const minCoverHScale = (ch * 1.04) / ph;
    const maxSafeScale = (ch * 1.55) / ph;
    const baseScale = Math.max(minCoverHScale, Math.min(maxSafeScale, faceBasedScale));
    const drawW = pw * baseScale;
    const drawH = ph * baseScale;

    // Place eyes reliably at ~34% from top of frame (golden video-call eye contact, NEVER cutting off forehead!)
    const baseLeft = (cw - drawW) * 0.5;
    const idealTop = ch * 0.34 - drawH * eyeNormY;
    const baseTop = Math.min(ch * 0.04, Math.max(ch - drawH * 0.98, idealTop));

    const pivotX = cw * 0.5;
    const pivotY = baseTop + drawH * eyeNormY;

    ctx2d.save();
    ctx2d.translate(
      pivotX + camCur.panX * cw + idleSwayX,
      pivotY + camCur.panY * ch + breathY + talkNod + listenNod
    );
    ctx2d.rotate(camCur.tilt + talkTilt + idleTilt);
    ctx2d.scale(camCur.scale, camCur.scale);
    ctx2d.translate(-pivotX, -pivotY);
    ctx2d.translate(baseLeft, baseTop);

    drawAnimatedFace(ctx2d, portraitOffscreen, currentRig, drawW, drawH, viseme, blink);

    ctx2d.restore();
  }

  // ==================== REAL SIMLI WEBRTC BRIDGE ====================
  async function connectSimli(sessionToken, videoEl, audioEl) {
    disconnectSimli();
    if (!sessionToken || !videoEl) return false;
    try {
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      simliPc = pc;
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
      const dc = pc.createDataChannel('datachannel', { ordered: true });
      simliDc = dc;

      pc.ontrack = (ev) => {
        if (ev.track.kind === 'video' && videoEl) {
          videoEl.srcObject = ev.streams[0];
          videoEl.classList.remove('hidden');
          videoEl.play().catch(() => {});
          simliActive = true;
        } else if (ev.track.kind === 'audio' && audioEl) {
          audioEl.srcObject = ev.streams[0];
          audioEl.play().catch(() => {});
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await new Promise((resolve) => {
        if (pc.iceGatheringState === 'complete') return resolve();
        const done = () => { pc.removeEventListener('icegatheringstatechange', onState); resolve(); };
        const onState = () => { if (pc.iceGatheringState === 'complete') done(); };
        pc.addEventListener('icegatheringstatechange', onState);
        setTimeout(done, 1800);
      });

      const res = await fetch('https://api.simli.ai/StartWebRTCSession', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sdp: pc.localDescription.sdp,
          type: pc.localDescription.type,
          session_token: sessionToken
        })
      });
      if (!res.ok) throw new Error(`Simli WebRTC HTTP ${res.status}`);
      const answer = await res.json();
      await pc.setRemoteDescription(new RTCSessionDescription({ type: answer.type || 'answer', sdp: answer.sdp }));
      return true;
    } catch (e) {
      disconnectSimli();
      console.warn('[Simli] Fallback to AI Photorealistic Viseme Rig:', e.message);
      return false;
    }
  }

  function feedSimliPcm(int16Data, sampleRate = 24000) {
    if (!simliActive || !simliDc || simliDc.readyState !== 'open' || !int16Data) return;
    let pcm16 = int16Data;
    if (sampleRate !== 16000) {
      const ratio = sampleRate / 16000;
      const outLen = Math.floor(int16Data.length / ratio);
      pcm16 = new Int16Array(outLen);
      for (let i = 0; i < outLen; i++) pcm16[i] = int16Data[Math.floor(i * ratio)];
    }
    const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    const CHUNK = 6000;
    for (let off = 0; off < bytes.length; off += CHUNK) {
      try { simliDc.send(bytes.subarray(off, off + CHUNK)); } catch (_) { break; }
    }
  }

  function disconnectSimli() {
    simliActive = false;
    if (simliDc) { try { simliDc.close(); } catch (_) {} simliDc = null; }
    if (simliPc) { try { simliPc.close(); } catch (_) {} simliPc = null; }
    const v = document.getElementById('simli-video');
    if (v) { v.srcObject = null; v.classList.add('hidden'); }
  }

  function stop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    disconnectSimli();
    if (videoMode && window.BrightSpeakVideoTeacher) window.BrightSpeakVideoTeacher.detach();
    videoMode = false;
    if (canvas) canvas.style.visibility = '';
    speaking = false;
    listening = false;
    smoothOpen = 0;
  }

  return {
    init,
    loadOutfit,
    setAnalyser,
    setSpeaking,
    setListening,
    setEmotion,
    setManualSpeechPulse,
    randomizeFraming,
    connectSimli,
    feedSimliPcm,
    disconnectSimli,
    isSimliActive: () => simliActive,
    isVideoMode: () => videoMode,
    stop
  };
})();
