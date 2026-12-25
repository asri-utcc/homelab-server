/**
 * AirHandTracker — Lazy-loaded real-time fingertip tracker for Air-Draw mode.
 * Uses @mediapipe/tasks-vision HandLandmarker loaded from CDN only on start().
 * Maps normalized coordinates accurately for object-fit: cover video previews,
 * supports front/rear camera mirroring, EMA smoothing, gesture hysteresis,
 * and throttled 24–30 FPS inference to keep mobile devices smooth and cool.
 */

const MEDIAPIPE_SOURCES = [
  {
    bundle: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
    wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
  },
  {
    bundle: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
    wasm: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/wasm',
  },
];

const MODEL_URLS = [
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
];

const TARGET_FPS = 28;
const MIN_FRAME_INTERVAL_MS = 1000 / TARGET_FPS;
const EMA_ALPHA = 0.42;
const GESTURE_HYSTERESIS_FRAMES = 3;
const LOST_HAND_GRACE_FRAMES = 4;

function dist2D(a, b, aspect = 1) {
  const dx = (b.x - a.x) * aspect;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export class AirHandTracker {
  /**
   * @param {{
   *   videoEl: HTMLVideoElement,
   *   onPoint?: (pt: { xNorm: number, yNorm: number, visible: boolean, drawing: boolean, gesture: string, rawX?: number, rawY?: number, pinchDist?: number, timestamp: number }) => void,
   *   onStatus?: (status: { state: string, message: string }) => void,
   * }} options
   */
  constructor(options = {}) {
    this.videoEl = options.videoEl || null;
    this.onPoint = typeof options.onPoint === 'function' ? options.onPoint : () => {};
    this.onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};

    this.mirror = true;
    this._active = false;
    this._loading = false;
    this._startToken = 0;

    this._handLandmarker = null;
    this._delegate = null;
    this._rafId = null;

    this._lastDetectWallMs = 0;
    this._lastDetectTs = 0;
    this._lastVideoTime = -1;

    // Smoothing & hysteresis state
    this._hasSmooth = false;
    this._smoothX = 0.5;
    this._smoothY = 0.5;

    this._stableGesture = 'none';
    this._stableDrawing = false;
    this._candidateGesture = 'none';
    this._candidateFrames = 0;
    this._missedFrames = 0;
  }

  isActive() {
    return this._active;
  }

  setMirror(bool) {
    this.mirror = Boolean(bool);
    // Reset smoothing so mirrored cursor jumps cleanly without sliding across the screen
    this._hasSmooth = false;
  }

  async start() {
    if (this._active) return true;
    if (!this.videoEl) {
      this._emitStatus('error', 'ไม่พบภาพจากกล้อง กรุณาอนุญาตการใช้งานกล้องก่อนครับ');
      return false;
    }

    if (typeof WebAssembly !== 'object' || typeof WebAssembly.instantiate !== 'function') {
      this._emitStatus('error', 'เบราว์เซอร์นี้ไม่รองรับ WebAssembly สำหรับระบบจับมือครับ');
      return false;
    }

    const token = ++this._startToken;
    this._loading = true;
    this._resetTrackingState();
    this._emitStatus('loading', 'กำลังโหลดโมเดลตรวจจับมือสำหรับโหมดวาดกลางอากาศ...');

    try {
      await this._ensureLandmarker();
      if (token !== this._startToken) {
        this._loading = false;
        return false;
      }
    } catch (err) {
      this._loading = false;
      const detail = this._translateError(err);
      console.error('[AirHandTracker] Init failed:', err);
      this._emitStatus('error', detail);
      return false;
    }

    this._loading = false;
    this._active = true;
    this._lastDetectWallMs = 0;
    this._lastVideoTime = -1;

    this._emitStatus('ready', 'พร้อมวาดกลางอากาศ! ชูนิ้วชี้เดี่ยวเพื่อวาด แบมือเพื่อยกปากกา');
    this._scheduleLoop();
    return true;
  }

  stop() {
    this._startToken++;
    const wasActive = this._active || this._loading;
    this._active = false;
    this._loading = false;

    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }

    this._resetTrackingState();
    this._emitPoint({
      xNorm: this._smoothX,
      yNorm: this._smoothY,
      visible: false,
      drawing: false,
      gesture: 'none',
      timestamp: performance.now(),
    });

    if (wasActive) {
      this._emitStatus('stopped', 'ปิดโหมดวาดกลางอากาศแล้ว');
    }
  }

  async _ensureLandmarker() {
    if (this._handLandmarker) return this._handLandmarker;

    let lastErr = null;
    for (const src of MEDIAPIPE_SOURCES) {
      try {
        const visionMod = await import(/* @vite-ignore */ src.bundle);
        const FilesetResolver = visionMod.FilesetResolver || visionMod.default?.FilesetResolver;
        const HandLandmarker = visionMod.HandLandmarker || visionMod.default?.HandLandmarker;

        if (!FilesetResolver || !HandLandmarker) {
          throw new Error('MEDIAPIPE_EXPORT_MISSING');
        }

        const filesetResolver = await FilesetResolver.forVisionTasks(src.wasm);

        for (const modelUrl of MODEL_URLS) {
          // Prefer GPU (WebGL) for smooth mobile tracking, fallback cleanly to CPU
          for (const delegate of ['GPU', 'CPU']) {
            try {
              const landmarker = await HandLandmarker.createFromOptions(filesetResolver, {
                baseOptions: {
                  modelAssetPath: modelUrl,
                  delegate,
                },
                runningMode: 'VIDEO',
                numHands: 1,
                minHandDetectionConfidence: 0.55,
                minHandPresenceConfidence: 0.55,
                minTrackingConfidence: 0.5,
              });
              this._handLandmarker = landmarker;
              this._delegate = delegate;
              return landmarker;
            } catch (optErr) {
              lastErr = optErr;
              console.warn(`[AirHandTracker] HandLandmarker init failed (${delegate}):`, optErr);
            }
          }
        }
      } catch (cdnErr) {
        lastErr = cdnErr;
        console.warn(`[AirHandTracker] Failed loading MediaPipe from ${src.bundle}:`, cdnErr);
      }
    }

    throw lastErr || new Error('MODEL_LOAD_FAILED');
  }

  _scheduleLoop() {
    if (!this._active || this._rafId !== null) return;
    const step = (now) => {
      if (!this._active) {
        this._rafId = null;
        return;
      }
      this._rafId = requestAnimationFrame(step);
      this._processFrame(now);
    };
    this._rafId = requestAnimationFrame(step);
  }

  _processFrame(now) {
    if (!this._handLandmarker || !this.videoEl) return;

    // Throttle detection to ~28 FPS (within 24–30 FPS budget)
    if (now - this._lastDetectWallMs < MIN_FRAME_INTERVAL_MS) return;

    const video = this.videoEl;
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0 || video.paused) {
      return;
    }

    // Avoid running inference twice on the same decoded frame
    const vt = video.currentTime;
    if (vt === this._lastVideoTime) return;
    this._lastVideoTime = vt;
    this._lastDetectWallMs = now;

    // MediaPipe requires strictly monotonically increasing timestamps
    const ts = Math.max(now, this._lastDetectTs + 1);
    this._lastDetectTs = ts;

    let result;
    try {
      result = this._handLandmarker.detectForVideo(video, ts);
    } catch (err) {
      console.error('[AirHandTracker] detectForVideo error:', err);
      this.stop();
      this._emitStatus('error', 'การตรวจจับมือขัดข้อง (อาจเกิดจากหน่วยความจำหรือ WebGL) กรุณาลองเปิดใหม่อีกครั้งครับ');
      return;
    }

    const landmarks = result && result.landmarks && result.landmarks[0];
    if (!landmarks || landmarks.length < 21) {
      this._handleLostHand(now);
      return;
    }

    this._missedFrames = 0;

    // Key landmarks requested: index tip (8), index PIP (6), middle tip (12), middle PIP (10), thumb tip (4)
    const wrist = landmarks[0];
    const thumbTip = landmarks[4];
    const indexMcp = landmarks[5];
    const indexPip = landmarks[6];
    const indexTip = landmarks[8];
    const middleMcp = landmarks[9];
    const middlePip = landmarks[10];
    const middleTip = landmarks[12];
    const ringMcp = landmarks[13];
    const ringPip = landmarks[14];
    const ringTip = landmarks[16];

    const videoAspect = video.videoWidth / video.videoHeight;
    const isExtended = (tip, pip, mcp) => {
      const tipToWrist = dist2D(tip, wrist, videoAspect);
      const pipToWrist = dist2D(pip, wrist, videoAspect);
      const tipToMcp = dist2D(tip, mcp, videoAspect);
      const pipToMcp = dist2D(pip, mcp, videoAspect);
      return tipToWrist > pipToWrist * 1.09 && tipToMcp > pipToMcp * 1.2;
    };

    const indexExtended = isExtended(indexTip, indexPip, indexMcp);
    const middleExtended = isExtended(middleTip, middlePip, middleMcp);
    const ringExtended = isExtended(ringTip, ringPip, ringMcp);
    const pinchDist = dist2D(indexTip, thumbTip, videoAspect);

    // Gesture classification:
    // - Single index finger extended (middle & ring folded) -> draw ('point')
    // - Open hand / 2+ fingers extended / folded fist      -> pen up ('hover')
    let rawGesture = 'hover';
    let rawDrawing = false;

    if (indexExtended && !middleExtended && !ringExtended) {
      rawGesture = 'point';
      rawDrawing = true;
    } else if (middleExtended || ringExtended || !indexExtended) {
      rawGesture = 'hover';
      rawDrawing = false;
    }

    // Hysteresis (~3 consecutive frames) to prevent jittery stroke breaks
    if (this._stableGesture === 'none') {
      this._stableGesture = rawGesture;
      this._stableDrawing = rawDrawing;
      this._candidateGesture = rawGesture;
      this._candidateFrames = GESTURE_HYSTERESIS_FRAMES;
    } else if (rawGesture === this._stableGesture) {
      this._candidateGesture = rawGesture;
      this._candidateFrames = 0;
    } else if (rawGesture === this._candidateGesture) {
      this._candidateFrames++;
      if (this._candidateFrames >= GESTURE_HYSTERESIS_FRAMES) {
        this._stableGesture = rawGesture;
        this._stableDrawing = rawDrawing;
        this._candidateFrames = 0;
      }
    } else {
      this._candidateGesture = rawGesture;
      this._candidateFrames = 1;
    }

    // Convert raw landmark index tip (8) to displayed object-fit: cover normalized coords
    const mapped = this._mapVideoPointToDisplay(indexTip.x, indexTip.y, video);

    // EMA smoothing (alpha ~0.42) to suppress mobile camera jitter
    if (!this._hasSmooth) {
      this._smoothX = mapped.xNorm;
      this._smoothY = mapped.yNorm;
      this._hasSmooth = true;
    } else {
      this._smoothX = EMA_ALPHA * mapped.xNorm + (1 - EMA_ALPHA) * this._smoothX;
      this._smoothY = EMA_ALPHA * mapped.yNorm + (1 - EMA_ALPHA) * this._smoothY;
    }

    this._emitPoint({
      xNorm: this._smoothX,
      yNorm: this._smoothY,
      rawX: mapped.xNorm,
      rawY: mapped.yNorm,
      visible: true,
      drawing: this._stableDrawing,
      gesture: this._stableGesture,
      pinchDist,
      timestamp: now,
    });
  }

  _handleLostHand(now) {
    this._missedFrames++;
    if (this._missedFrames < LOST_HAND_GRACE_FRAMES) {
      return;
    }
    const wasVisible = this._stableGesture !== 'none' || this._hasSmooth;
    this._resetTrackingState();
    if (wasVisible) {
      this._emitPoint({
        xNorm: this._smoothX,
        yNorm: this._smoothY,
        visible: false,
        drawing: false,
        gesture: 'none',
        timestamp: now,
      });
    }
  }

  /**
   * Project normalized video frame coords [0..1] onto the visible object-fit: cover box.
   */
  _mapVideoPointToDisplay(lx, ly, video) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const rect = video.getBoundingClientRect();
    const dw = rect.width;
    const dh = rect.height;

    const srcX = this.mirror ? 1 - lx : lx;

    if (vw <= 0 || vh <= 0 || dw <= 0 || dh <= 0) {
      return {
        xNorm: clamp(srcX, 0, 1),
        yNorm: clamp(ly, 0, 1),
      };
    }

    const scale = Math.max(dw / vw, dh / vh);
    const renderedW = vw * scale;
    const renderedH = vh * scale;
    const offsetX = (renderedW - dw) * 0.5;
    const offsetY = (renderedH - dh) * 0.5;

    const xNorm = (srcX * renderedW - offsetX) / dw;
    const yNorm = (ly * renderedH - offsetY) / dh;

    return {
      xNorm: clamp(xNorm, 0, 1),
      yNorm: clamp(yNorm, 0, 1),
    };
  }

  _resetTrackingState() {
    this._hasSmooth = false;
    this._stableGesture = 'none';
    this._stableDrawing = false;
    this._candidateGesture = 'none';
    this._candidateFrames = 0;
    this._missedFrames = 0;
  }

  _emitPoint(payload) {
    try {
      this.onPoint(payload);
    } catch (err) {
      console.error('[AirHandTracker] onPoint callback error:', err);
    }
  }

  _emitStatus(state, message) {
    try {
      this.onStatus({ state, message });
    } catch (err) {
      console.error('[AirHandTracker] onStatus callback error:', err);
    }
  }

  _translateError(err) {
    const msg = String(err?.message || err || '');
    if (/WebGL|GPU|context/i.test(msg)) {
      return 'อุปกรณ์หรือเบราว์เซอร์ไม่รองรับ WebGL สำหรับตรวจจับมือ กรุณาลองใช้โหมดวาดด้วยนิ้วแทนครับ';
    }
    if (/wasm|WebAssembly/i.test(msg)) {
      return 'ไม่สามารถโหลดส่วนประกอบ WebAssembly ได้ กรุณาตรวจสอบเบราว์เซอร์หรืออินเทอร์เน็ตครับ';
    }
    if (/fetch|network|Failed to import|load/i.test(msg)) {
      return 'โหลดโมเดลตรวจจับมือไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่ครับ';
    }
    return 'ไม่สามารถเปิดโหมดวาดกลางอากาศได้ในขณะนี้ กรุณาใช้นิ้ววาดบนหน้าจอแทนครับ';
  }
}
