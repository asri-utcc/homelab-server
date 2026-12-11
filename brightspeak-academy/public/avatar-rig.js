'use strict';

/**
 * BrightSpeak Photorealistic 60fps Lip-Sync Face Rig + Dynamic Camera Framing + Simli WebRTC Bridge
 * - Uses sub-pixel MediaPipe FaceMesh landmarks (face-landmarks.json) for all 15 teacher outfits
 * - Real-time audio-driven jaw & lower-lip mesh warp + shaded inner mouth cavity (NO fake cartoon stickers!)
 * - Natural eyelid blinking (sampled from portrait forehead skin) + living micro-breathing + head nods
 * - Dynamic randomized camera framing (close-up, medium-close, medium, lean-in, lean-back, casual off-center)
 * - Full Simli WebRTC PeerConnection bridge when SIMLI_API_KEY + Face ID are configured
 */
window.BrightSpeakAvatar = (function () {
  let canvas = null;
  let ctx2d = null;
  let landmarksMap = null;
  let portraitImg = null;
  let portraitOffscreen = null;
  let currentRig = null;
  let sampledSkinRgb = [224, 185, 160];
  let sampledLipRgb = [180, 96, 94];

  let rafId = null;
  let analyser = null;
  let freqBins = null;
  let running = false;

  // Speech & expression state
  let speaking = false;
  let listening = false;
  let manualPulse = 0;
  let smoothOpen = 0;
  let smoothRound = 0.35;
  let smoothSmile = 0.25;
  let currentEmotion = 'happy';

  // Blinking state
  let nextBlinkAt = performance.now() + 2400;
  let blinkStartAt = 0;
  let blinkDuration = 150;
  let pendingDoubleBlink = false;

  // Dynamic randomized camera framing state (smoothly glides between natural webcam distances!)
  const FRAMING_PRESETS = [
    { name: 'closeup-warm',    scale: 1.34, panX:  0.00, panY:  0.10, tilt:  0.006 },
    { name: 'medium-close',    scale: 1.16, panX:  0.01, panY:  0.04, tilt: -0.004 },
    { name: 'medium-relaxed',  scale: 1.00, panX:  0.00, panY:  0.00, tilt:  0.002 },
    { name: 'lean-in-curious', scale: 1.28, panX: -0.025, panY: 0.08, tilt:  0.014 },
    { name: 'lean-back-warm',  scale: 0.94, panX:  0.02, panY: -0.02, tilt: -0.010 },
    { name: 'casual-right',    scale: 1.22, panX:  0.032, panY: 0.06, tilt: -0.008 },
    { name: 'casual-left',     scale: 1.20, panX: -0.032, panY: 0.05, tilt:  0.009 }
  ];
  let camCur = { scale: 1.15, panX: 0, panY: 0.04, tilt: 0 };
  let camTarget = { ...FRAMING_PRESETS[1] };
  let lastFramingIdx = 1;
  let nextAutoFrameAt = performance.now() + 9000;

  // Simli WebRTC state
  let simliPc = null;
  let simliDc = null;
  let simliActive = false;

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  async function ensureLandmarksLoaded() {
    if (landmarksMap) return landmarksMap;
    try {
      const r = await fetch(`${apiBase()}/assets/teachers/face-landmarks.json?v=4`, { cache: 'no-store' });
      if (r.ok) landmarksMap = await r.json();
    } catch (_) {
      landmarksMap = {};
    }
    return landmarksMap || {};
  }

  function pickSkinSampleFromPortrait(offCanvas, rig) {
    try {
      const g = offCanvas.getContext('2d', { willReadFrequently: true });
      const w = offCanvas.width;
      const h = offCanvas.height;
      // Sample bright clean forehead/upper-cheek skin (avoids eyebrow shadow)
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
      if (rig.lipColor) sampledLipRgb = rig.lipColor;
    } catch (_) {
      if (rig && rig.eyelidColor) sampledSkinRgb = rig.eyelidColor;
    }
  }

  function randomizeFraming(reason = 'auto') {
    let pool = FRAMING_PRESETS.map((_, i) => i).filter((i) => i !== lastFramingIdx);
    // When listening or curious, bias slightly toward closer warm shots
    if (reason === 'listening') pool = [0, 1, 3, 5, 6].filter((i) => i !== lastFramingIdx);
    if (reason === 'celebrate') pool = [2, 4, 1].filter((i) => i !== lastFramingIdx);
    const idx = pool[Math.floor(Math.random() * pool.length)] ?? 0;
    lastFramingIdx = idx;
    const p = FRAMING_PRESETS[idx];
    // Add slight organic randomness so no two framings are ever identical
    camTarget = {
      name: p.name,
      scale: p.scale + (Math.random() - 0.5) * 0.06,
      panX: p.panX + (Math.random() - 0.5) * 0.014,
      panY: p.panY + (Math.random() - 0.5) * 0.018,
      tilt: p.tilt + (Math.random() - 0.5) * 0.005
    };
    nextAutoFrameAt = performance.now() + 8500 + Math.random() * 7500;
    return camTarget.name;
  }

  async function init(canvasEl, outfitId, imageUrl) {
    canvas = canvasEl;
    if (!canvas) return;
    ctx2d = canvas.getContext('2d');
    await ensureLandmarksLoaded();
    await loadOutfit(outfitId, imageUrl);
    randomizeFraming('start');
    if (!running) {
      running = true;
      rafId = requestAnimationFrame(renderLoop);
    }
  }

  async function loadOutfit(outfitId, imageUrl) {
    const map = await ensureLandmarksLoaded();
    currentRig = map[outfitId] || null;
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        portraitImg = img;
        portraitOffscreen = document.createElement('canvas');
        portraitOffscreen.width = img.naturalWidth || img.width;
        portraitOffscreen.height = img.naturalHeight || img.height;
        portraitOffscreen.getContext('2d').drawImage(img, 0, 0);
        if (currentRig) pickSkinSampleFromPortrait(portraitOffscreen, currentRig);
        resolve(true);
      };
      img.onerror = () => resolve(false);
      img.src = imageUrl;
    });
  }

  function setAnalyser(node) {
    analyser = node;
    freqBins = node ? new Uint8Array(node.frequencyBinCount) : null;
  }

  function setSpeaking(isSpk, emotion = null) {
    const wasSpeaking = speaking;
    speaking = Boolean(isSpk);
    if (emotion) currentEmotion = emotion;
    if (speaking && !wasSpeaking) {
      // Slightly shift camera naturally on ~65% of turns so teacher feels alive
      if (Math.random() < 0.65) randomizeFraming('speaking');
    }
  }

  function setListening(isLst) {
    const was = listening;
    listening = Boolean(isLst);
    if (listening && !was && Math.random() < 0.45) {
      randomizeFraming('listening');
    }
  }

  function setEmotion(emotion) {
    currentEmotion = emotion || 'happy';
    if (emotion === 'excited' || emotion === 'surprised') {
      randomizeFraming('celebrate');
    }
  }

  function setManualSpeechPulse(level) {
    manualPulse = Math.max(0, Math.min(1, Number(level) || 0));
  }

  function computeAudioViseme(now) {
    let targetOpen = 0;
    let targetRound = 0.35;

    if (analyser && freqBins) {
      analyser.getByteFrequencyData(freqBins);
      const n = freqBins.length;
      // Compute band energies (assuming 24kHz-48kHz sample rate, 128 bins)
      let lowSum = 0, lowC = 0;
      let midSum = 0, midC = 0;
      let hiSum = 0, hiC = 0;
      for (let i = 1; i < n; i++) {
        const v = freqBins[i] / 255;
        if (i <= Math.max(4, Math.floor(n * 0.08))) { lowSum += v; lowC++; }
        else if (i <= Math.floor(n * 0.28)) { midSum += v; midC++; }
        else if (i <= Math.floor(n * 0.60)) { hiSum += v; hiC++; }
      }
      const low = lowC ? lowSum / lowC : 0;
      const mid = midC ? midSum / midC : 0;
      const hi = hiC ? hiSum / hiC : 0;

      // Primary speech vowel energy
      const energy = low * 0.48 + mid * 0.68 + hi * 0.22;
      // Noise gate so quiet hiss doesn't flutter lips
      if (energy > 0.045) {
        targetOpen = Math.min(1, Math.pow((energy - 0.04) * 2.45, 0.85));
        // Add subtle organic syllable modulation so long sustained vowels still look articulatory
        const syllMod = 0.86 + 0.14 * Math.sin(now * 0.028);
        targetOpen = Math.min(1, targetOpen * syllMod);
        // Roundness: low > mid+hi => OO/OH shape; high/mid => EE/AA wider shape
        const ratio = low / (mid + hi + 0.08);
        targetRound = Math.max(0.05, Math.min(0.95, ratio * 0.42));
      }
    }

    // Fallback syllable pulse if browser speechSynthesis is used (no WebAudio analyser)
    if (targetOpen < 0.02 && (speaking || manualPulse > 0.02)) {
      const env = manualPulse > 0.02 ? manualPulse : 0.7;
      const wave = Math.abs(Math.sin(now * 0.015) * 0.65 + Math.sin(now * 0.027) * 0.35);
      targetOpen = Math.min(0.82, wave * env);
      targetRound = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(now * 0.009));
    }

    // Snappy open attack, natural smooth close release
    const openAlpha = targetOpen > smoothOpen ? 0.42 : 0.24;
    smoothOpen += (targetOpen - smoothOpen) * openAlpha;
    smoothRound += (targetRound - smoothRound) * 0.18;

    const smileGoal = currentEmotion === 'excited' ? 0.75
      : currentEmotion === 'surprised' ? 0.1
      : currentEmotion === 'teasing' ? 0.55
      : 0.32;
    smoothSmile += (smileGoal - smoothSmile) * 0.06;

    return { open: smoothOpen, round: smoothRound, smile: smoothSmile };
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
    // Smooth cosine bell: fast close, slightly gentler open
    return Math.sin(Math.pow(t, 0.85) * Math.PI);
  }

  function drawAnimatedFace(g, imgCanvas, rig, w, h, viseme, blink) {
    // 1. Base high-res portrait
    g.drawImage(imgCanvas, 0, 0, w, h);

    if (!rig) return;

    const m = rig.mouth;
    const jaw = rig.jaw;

    // 2. Photorealistic Mouth & Jaw Animation when speaking!
    // Uses exact native source-pixel mapping (sxScale/syScale) + multi-slice vertical jaw displacement
    // so the teacher's REAL lower lip, chin, and beard/jaw move organically with ZERO hard clipping seams!
    if (viseme.open > 0.06) {
      const openAmt = Math.min(1, (viseme.open - 0.06) / 0.94);
      const sxScale = imgCanvas.width / w;
      const syScale = imgCanvas.height / h;

      const ml = [m.left[0] * w, m.left[1] * h];
      const mr = [m.right[0] * w, m.right[1] * h];
      const uIn = [m.upperInner[0] * w, m.upperInner[1] * h];
      const lIn = [m.lowerInner[0] * w, m.lowerInner[1] * h];
      const lBot = [m.lowerBottom[0] * w, m.lowerBottom[1] * h];
      const chin = [jaw.chin[0] * w, jaw.chin[1] * h];

      const mouthW = Math.hypot(mr[0] - ml[0], mr[1] - ml[1]);
      const chinDist = Math.max(14, chin[1] - lIn[1]);
      // Natural human speech jaw opening (proportional & anatomically realistic!)
      const dropPx = openAmt * Math.min(mouthW * 0.34, chinDist * 0.26);
      const cornerIn = viseme.round * mouthW * 0.065 * openAmt;

      const leftX = ml[0] + cornerIn;
      const rightX = mr[0] - cornerIn;
      const midX = (leftX + rightX) * 0.5;
      const lipMidY = (ml[1] + mr[1]) * 0.5;
      const topY = uIn[1];
      const botY = lIn[1] + dropPx;

      // 2A. Smoothly displace the real lower lip + chin + lower jaw downward via soft oval-clipped strips
      // This shifts the actual portrait pixels (beard, skin, lower lip) down seamlessly without hard corners!
      const jawCx = midX;
      const jawRx = mouthW * 0.88;
      const jawTopY = lIn[1] - 1;
      const jawTotalH = chinDist * 1.18;
      const SLICES = 14;

      g.save();
      // Soft rounded jaw clip (never touches cheeks outside jawline!)
      g.beginPath();
      g.moveTo(leftX - mouthW * 0.28, lipMidY + 1);
      g.quadraticCurveTo(midX, jawTopY - 1, rightX + mouthW * 0.28, lipMidY + 1);
      g.bezierCurveTo(
        jawCx + jawRx, lipMidY + jawTotalH * 0.45,
        jawCx + jawRx * 0.72, chin[1] + dropPx + chinDist * 0.22,
        jawCx, chin[1] + dropPx + chinDist * 0.25
      );
      g.bezierCurveTo(
        jawCx - jawRx * 0.72, chin[1] + dropPx + chinDist * 0.22,
        jawCx - jawRx, lipMidY + jawTotalH * 0.45,
        leftX - mouthW * 0.28, lipMidY + 1
      );
      g.closePath();
      g.clip();

      // Draw horizontal bands from lower lip down to neck, tapering displacement smoothly from dropPx -> 0
      const bandX = Math.max(0, jawCx - jawRx * 1.05);
      const bandW = Math.min(w - bandX, jawRx * 2.1);
      for (let i = 0; i < SLICES; i++) {
        const t0 = i / SLICES;
        const t1 = (i + 1) / SLICES;
        // Displacement: full dropPx on lower lip & chin (t=0..0.65), smoothly tapers to 0 at neck (t=1)
        const disp0 = dropPx * Math.pow(Math.cos(t0 * Math.PI * 0.5), 1.15);
        const disp1 = dropPx * Math.pow(Math.cos(t1 * Math.PI * 0.5), 1.15);

        const srcY0 = jawTopY + t0 * jawTotalH;
        const srcY1 = jawTopY + t1 * jawTotalH;
        const dstY0 = srcY0 + disp0;
        const dstY1 = srcY1 + disp1;

        g.drawImage(
          imgCanvas,
          bandX * sxScale, srcY0 * syScale, bandW * sxScale, Math.max(1, (srcY1 - srcY0) * syScale),
          bandX, dstY0, bandW, Math.max(1, dstY1 - dstY0 + 0.8)
        );
      }
      g.restore();

      // 2B. Photorealistic dark inner mouth cavity between upper lip and displaced lower lip
      g.save();
      g.beginPath();
      g.moveTo(leftX + 1, ml[1] + 0.5);
      g.quadraticCurveTo(midX, topY - mouthW * 0.02, rightX - 1, mr[1] + 0.5);
      g.quadraticCurveTo(midX, botY + mouthW * 0.05, leftX + 1, ml[1] + 0.5);
      g.closePath();

      const cavGrad = g.createLinearGradient(midX, topY, midX, botY + 3);
      cavGrad.addColorStop(0, 'rgba(30, 11, 13, 0.90)');
      cavGrad.addColorStop(0.55, 'rgba(58, 20, 24, 0.88)');
      cavGrad.addColorStop(1, 'rgba(92, 34, 38, 0.82)');
      g.fillStyle = cavGrad;
      g.fill();

      // Subtle natural upper teeth glint & soft tongue hint clipped inside cavity
      g.clip();
      const teethH = Math.min(dropPx * 0.30, mouthW * 0.11);
      if (teethH > 1.8 && openAmt > 0.18) {
        const tGrad = g.createLinearGradient(midX, topY, midX, topY + teethH);
        tGrad.addColorStop(0, 'rgba(244, 239, 232, 0.84)');
        tGrad.addColorStop(1, 'rgba(216, 205, 194, 0.55)');
        g.fillStyle = tGrad;
        g.beginPath();
        g.ellipse(midX, topY + teethH * 0.4, (rightX - leftX) * 0.34, teethH * 0.68, 0, 0, Math.PI * 2);
        g.fill();
      }
      if (openAmt > 0.45) {
        g.fillStyle = 'rgba(154, 64, 68, 0.45)';
        g.beginPath();
        g.ellipse(midX, botY + 1, (rightX - leftX) * 0.26, dropPx * 0.30, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      // 2C. Soft lip-edge inner blending so cavity sits naturally behind the real lips
      g.save();
      g.strokeStyle = `rgba(${sampledLipRgb[0]}, ${sampledLipRgb[1]}, ${sampledLipRgb[2]}, ${(0.28 * openAmt).toFixed(2)})`;
      g.lineWidth = Math.max(1.2, mouthW * 0.025);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(leftX + 2, ml[1] + 0.8);
      g.quadraticCurveTo(midX, botY + mouthW * 0.045, rightX - 2, mr[1] + 0.8);
      g.stroke();
      g.restore();
    }

    // 3. Natural Eyelid Blinking (sampled skin tone + soft lash line)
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

        // Eyelid curtain sliding down from top of eye
        const lidBottom = (topY - ry * 0.35) + (ry * 2.35) * blink;
        const [sr, sg, sb] = sampledSkinRgb;
        const lidGrad = g.createLinearGradient(cx, topY - ry, cx, lidBottom);
        lidGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, 0.96)`);
        lidGrad.addColorStop(0.8, `rgba(${Math.max(0, sr - 14)}, ${Math.max(0, sg - 14)}, ${Math.max(0, sb - 12)}, 0.98)`);
        lidGrad.addColorStop(1, `rgba(${Math.max(0, sr - 38)}, ${Math.max(0, sg - 36)}, ${Math.max(0, sb - 32)}, 0.98)`);
        g.fillStyle = lidGrad;
        g.fillRect(cx - rx - 2, topY - ry * 1.5, rx * 2 + 4, lidBottom - (topY - ry * 1.5));

        // Delicate eyelash line at bottom edge of moving eyelid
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
    if (!canvas || !ctx2d || !portraitOffscreen || simliActive) return;

    // Auto-resize canvas to container DPR
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(rect.width * dpr);
    const ch = Math.round(rect.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    // Periodically glide to a fresh natural webcam framing
    if (now >= nextAutoFrameAt) {
      randomizeFraming(listening ? 'listening' : 'auto');
    }

    // Critically-damped smooth glide for camera framing (feels like natural body posture shift!)
    const camLerp = 0.022;
    camCur.scale += (camTarget.scale - camCur.scale) * camLerp;
    camCur.panX += (camTarget.panX - camCur.panX) * camLerp;
    camCur.panY += (camTarget.panY - camCur.panY) * camLerp;
    camCur.tilt += (camTarget.tilt - camCur.tilt) * camLerp;

    const viseme = computeAudioViseme(now);
    const blink = computeBlink(now);

    // Living micro-motion: breathing + gentle head nod while speaking or listening!
    const tSec = now * 0.001;
    const breathY = Math.sin(tSec * 1.55) * 2.2 * dpr;
    const talkNod = viseme.open > 0.06 ? Math.sin(tSec * 6.5) * viseme.open * 2.6 * dpr : 0;
    const talkTilt = viseme.open > 0.06 ? Math.sin(tSec * 2.4) * viseme.open * 0.018 : 0;
    const listenNod = listening && viseme.open < 0.05 ? Math.sin(tSec * 3.1) * 3.0 * dpr : 0;
    const idleSwayX = Math.sin(tSec * 0.75) * 3.5 * dpr;
    const idleTilt = Math.sin(tSec * 0.6) * 0.008;

    ctx2d.clearRect(0, 0, cw, ch);

    // Fit portrait nicely anchored near bottom-center with eye-level safety!
    const pw = portraitOffscreen.width;
    const ph = portraitOffscreen.height;
    const baseScale = Math.max(ch / ph * 0.98, cw / pw * 0.86);
    const drawW = pw * baseScale;
    const drawH = ph * baseScale;

    // Anchor zoom pivot around the teacher's eyes so close-ups ALWAYS keep perfect eye contact!
    const eyeNormY = currentRig ? (currentRig.leftEye.top[1] + currentRig.rightEye.top[1]) * 0.5 : 0.30;
    const baseLeft = (cw - drawW) * 0.5;
    // Place eyes around ~32% from top of frame for natural video-call eye contact
    const idealTop = ch * 0.32 - drawH * eyeNormY;
    const baseTop = Math.min(ch - drawH * 0.82, Math.max(ch * -0.05, idealTop));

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

    // Draw animated portrait at drawW x drawH
    drawAnimatedFace(ctx2d, portraitOffscreen, currentRig, drawW, drawH, viseme, blink);

    ctx2d.restore();
  }

  // ==================== REAL SIMLI WEBRTC BRIDGE ====================
  // Connects to Simli when SIMLI_API_KEY + Face ID are set, streaming 16kHz PCM16 for true neural lip-sync!
  async function connectSimli(sessionToken, videoEl, audioEl) {
    disconnectSimli();
    if (!sessionToken || !videoEl) return false;
    try {
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
      });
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
      // Wait briefly for ICE candidates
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
      console.warn('[Simli] Fallback to Smart 2D Photorealistic Rig:', e.message);
      return false;
    }
  }

  // Send 16kHz Int16 PCM chunks into Simli WebRTC DataChannel (supports 24kHz -> 16kHz downsampling)
  function feedSimliPcm(int16Data, sampleRate = 24000) {
    if (!simliActive || !simliDc || simliDc.readyState !== 'open' || !int16Data) return;
    let pcm16 = int16Data;
    if (sampleRate !== 16000) {
      const ratio = sampleRate / 16000;
      const outLen = Math.floor(int16Data.length / ratio);
      pcm16 = new Int16Array(outLen);
      for (let i = 0; i < outLen; i++) {
        pcm16[i] = int16Data[Math.floor(i * ratio)];
      }
    }
    const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    // Simli expects ~6000-byte chunks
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
    stop
  };
})();
