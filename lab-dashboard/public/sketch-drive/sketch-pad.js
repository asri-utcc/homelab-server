/**
 * SketchPad — Transparent 2D Comic Marker Drawing Layer
 * Supports touch/pointer drawing, real-time Air-Draw fingertip cursor & strokes,
 * automatic circle-to-comic-wheel recognition with elastic pop animation,
 * and responsive quick vehicle templates.
 */

const TWO_PI = Math.PI * 2;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

function easeOutElasticSoft(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c = (2 * Math.PI) / 3.2;
  return Math.pow(2, -9 * t) * Math.sin((t * 10 - 0.75) * c) + 1;
}

function easeOutCubic(t) {
  const x = 1 - clamp(t, 0, 1);
  return 1 - x * x * x;
}

/**
 * Resample a polyline to N evenly spaced points by arc length.
 */
function resamplePolyline(points, targetCount = 48) {
  if (points.length < 2) return points.slice();
  const cumLen = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += dist(points[i - 1], points[i]);
    cumLen.push(total);
  }
  if (total < 1e-4) return points.slice();

  const step = total / (targetCount - 1);
  const out = [{ x: points[0].x, y: points[0].y }];
  let seg = 0;
  for (let k = 1; k < targetCount - 1; k++) {
    const targetD = k * step;
    while (seg < cumLen.length - 2 && cumLen[seg + 1] < targetD) {
      seg++;
    }
    const segLen = cumLen[seg + 1] - cumLen[seg];
    const t = segLen > 1e-6 ? (targetD - cumLen[seg]) / segLen : 0;
    const p0 = points[seg];
    const p1 = points[seg + 1];
    out.push({
      x: p0.x + (p1.x - p0.x) * t,
      y: p0.y + (p1.y - p0.y) * t,
    });
  }
  const last = points[points.length - 1];
  out.push({ x: last.x, y: last.y });
  return out;
}

/**
 * Algebraic circle fit (Kasa method) with stability guards.
 * Falls back to centroid + mean radius if degenerate.
 */
function fitCircleKasa(points) {
  const n = points.length;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += points[i].x;
    my += points[i].y;
  }
  mx /= n;
  my /= n;

  // Solve 2x2 normal equations centered at mean for numerical stability
  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;

  for (let i = 0; i < n; i++) {
    const u = points[i].x - mx;
    const v = points[i].y - my;
    const u2 = u * u;
    const v2 = v * v;
    suu += u2;
    suv += u * v;
    svv += v2;
    suuu += u2 * u;
    svvv += v2 * v;
    suvv += u * v2;
    svuu += v * u2;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-6) {
    let sumR = 0;
    for (let i = 0; i < n; i++) sumR += Math.hypot(points[i].x - mx, points[i].y - my);
    return { cx: mx, cy: my, r: sumR / n, method: 'centroid' };
  }

  const rhs1 = 0.5 * (suuu + suvv);
  const rhs2 = 0.5 * (svvv + svuu);
  const uc = (rhs1 * svv - rhs2 * suv) / det;
  const vc = (suu * rhs2 - suv * rhs1) / det;

  const cx = mx + uc;
  const cy = my + vc;
  let sumR = 0;
  for (let i = 0; i < n; i++) {
    sumR += Math.hypot(points[i].x - cx, points[i].y - cy);
  }
  const r = sumR / n;
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || r <= 0) {
    let fallbackR = 0;
    for (let i = 0; i < n; i++) fallbackR += Math.hypot(points[i].x - mx, points[i].y - my);
    return { cx: mx, cy: my, r: fallbackR / n, method: 'centroid' };
  }
  return { cx, cy, r, method: 'kasa' };
}

/**
 * Compute polygon area via shoelace formula (closing last -> first).
 */
function polygonArea(points) {
  let area = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) * 0.5;
}

/**
 * Count distinct sharp-corner peaks to avoid turning boxy car bodies into wheels.
 */
function countSharpCorners(resampled) {
  const n = resampled.length;
  const step = Math.max(2, Math.floor(n / 16));
  const angles = [];
  for (let i = step; i < n - step; i++) {
    const p0 = resampled[i - step];
    const p1 = resampled[i];
    const p2 = resampled[i + step];
    const v1x = p1.x - p0.x;
    const v1y = p1.y - p0.y;
    const v2x = p2.x - p1.x;
    const v2y = p2.y - p1.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 1e-4 || l2 < 1e-4) continue;
    const dot = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
    const turn = Math.acos(dot); // radians
    angles.push({ idx: i, turn });
  }
  let peaks = 0;
  let cooldown = 0;
  for (let i = 0; i < angles.length; i++) {
    if (cooldown > 0) {
      cooldown--;
      continue;
    }
    if (angles[i].turn > 1.05) { // ~60 degrees bend over short span
      peaks++;
      cooldown = step * 2;
    }
  }
  return peaks;
}

/**
 * Generate a sampled polyline from an array of normalized coordinates relative to a template frame.
 */
function makeTemplateLine(pts, ox, oy, scale, closed = false) {
  const out = [];
  const list = closed ? [...pts, pts[0]] : pts;
  for (let i = 0; i < list.length - 1; i++) {
    const [x0, y0] = list[i];
    const [x1, y1] = list[i + 1];
    const segDist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(2, Math.round(segDist * 14));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push({
        x: ox + (x0 + (x1 - x0) * t) * scale,
        y: oy + (y0 + (y1 - y0) * t) * scale,
      });
    }
  }
  const last = list[list.length - 1];
  out.push({ x: ox + last[0] * scale, y: oy + last[1] * scale });
  return out;
}

function makeTemplateArc(cx, cy, rx, ry, startAng, endAng, ox, oy, scale, segments = 16) {
  const out = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = startAng + (endAng - startAng) * t;
    out.push({
      x: ox + (cx + Math.cos(a) * rx) * scale,
      y: oy + (cy + Math.sin(a) * ry) * scale,
    });
  }
  return out;
}

function makeCirclePoints(cx, cy, r, segments = 32) {
  const out = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * TWO_PI;
    out.push({
      x: cx + Math.cos(a) * r,
      y: cy + Math.sin(a) * r,
    });
  }
  return out;
}

export class SketchPad {
  /**
   * @param {HTMLCanvasElement} canvasEl
   * @param {{ autoWheelSnap?: boolean, onChange?: Function, onWheelSnap?: Function }} options
   */
  constructor(canvasEl, options = {}) {
    if (!canvasEl || typeof canvasEl.getContext !== 'function') {
      throw new Error('SketchPad requires a valid HTMLCanvasElement');
    }

    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');

    this.autoWheelSnap = options.autoWheelSnap !== undefined ? Boolean(options.autoWheelSnap) : true;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    this.onWheelSnap = typeof options.onWheelSnap === 'function' ? options.onWheelSnap : () => {};

    this.inkColor = '#141414';
    this.enabled = true;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    /** @type {Array<object>} */
    this.strokes = [];
    /** @type {object|null} */
    this.activeStroke = null;
    this.activePointerId = null;

    /** @type {Array<{x:number,y:number,r:number,startTime:number,duration:number,color:string}>} */
    this.bursts = [];

    // Air fingertip cursor state
    this.airCursor = {
      visible: false,
      drawing: false,
      gesture: 'none',
      xNorm: 0.5,
      yNorm: 0.5,
      trail: [],
    };

    this._rafId = null;
    this._destroyed = false;
    this._resizeObserver = null;

    // Bind handlers
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerCancel = this._handlePointerCancel.bind(this);
    this._onWindowResize = this.resize.bind(this);

    // Ensure touch gestures don't scroll page while sketching
    this.canvas.style.touchAction = 'none';
    this.canvas.style.userSelect = 'none';
    this.canvas.style.webkitUserSelect = 'none';

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerCancel);

    window.addEventListener('resize', this._onWindowResize, { passive: true });
    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas);
    }

    this.resize();
    this.renderLoop();
  }

  _getBaseLineWidth() {
    const ref = Math.min(this.width || 390, this.height || 700);
    return clamp(ref * 0.0145, 6, 8);
  }

  /**
   * Resize backing store to match CSS size with DPR capped at 2.
   * Scales existing strokes proportionally when dimensions change.
   */
  resize() {
    if (this._destroyed || !this.canvas) return;

    const rect = this.canvas.getBoundingClientRect();
    const newW = Math.round(
      rect.width || this.canvas.parentElement?.clientWidth || window.innerWidth || 390
    );
    const newH = Math.round(
      rect.height || this.canvas.parentElement?.clientHeight || window.innerHeight || 640
    );
    const newDpr = Math.min(window.devicePixelRatio || 1, 2);

    if (newW <= 0 || newH <= 0) return;
    if (newW === this.width && newH === this.height && newDpr === this.dpr) return;

    const prevW = this.width;
    const prevH = this.height;

    this.width = newW;
    this.height = newH;
    this.dpr = newDpr;

    this.canvas.width = Math.round(newW * newDpr);
    this.canvas.height = Math.round(newH * newDpr);
    this.ctx.setTransform(newDpr, 0, 0, newDpr, 0, 0);

    // Rescale existing drawings if viewport resized after initial layout
    if (prevW > 0 && prevH > 0 && (prevW !== newW || prevH !== newH)) {
      const sx = newW / prevW;
      const sy = newH / prevH;
      const sr = Math.min(sx, sy);

      const scaleStroke = (stroke) => {
        if (stroke.points) {
          for (let i = 0; i < stroke.points.length; i++) {
            stroke.points[i].x *= sx;
            stroke.points[i].y *= sy;
          }
        }
        if (stroke.circle) {
          stroke.circle.cx *= sx;
          stroke.circle.cy *= sy;
          stroke.circle.r *= sr;
        }
      };

      for (let i = 0; i < this.strokes.length; i++) {
        scaleStroke(this.strokes[i]);
      }
      if (this.activeStroke) {
        scaleStroke(this.activeStroke);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Public configuration & state methods
  // ---------------------------------------------------------------------------

  setEnabled(bool) {
    this.enabled = Boolean(bool);
    this.canvas.style.pointerEvents = this.enabled ? 'auto' : 'none';
    if (!this.enabled) {
      if (this.activeStroke) {
        this._finishActiveStroke();
      }
      this.activePointerId = null;
    }
  }

  setAutoWheelSnap(bool) {
    this.autoWheelSnap = Boolean(bool);
  }

  setInkColor(hex) {
    if (typeof hex === 'string' && hex.trim()) {
      this.inkColor = hex.trim();
    }
  }

  hasSketch() {
    return this.strokes.length > 0;
  }

  getStats() {
    let wheelCount = 0;
    let bodyStrokeCount = 0;
    let totalPoints = 0;

    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      if (s.type === 'wheel') {
        wheelCount++;
      } else {
        bodyStrokeCount++;
      }
      if (s.points) totalPoints += s.points.length;
    }

    return { wheelCount, bodyStrokeCount, totalPoints };
  }

  getSketchData() {
    const wheels = [];
    const bodyStrokes = [];
    const allStrokes = [];

    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      const pts = (s.points || []).map((p) => ({ x: p.x, y: p.y }));
      if (s.type === 'wheel' && s.circle) {
        const circle = { cx: s.circle.cx, cy: s.circle.cy, r: s.circle.r };
        wheels.push({
          cx: circle.cx,
          cy: circle.cy,
          r: circle.r,
          strokeIndex: i,
        });
        allStrokes.push({
          type: 'wheel',
          circle,
          points: pts,
          color: s.color || this.inkColor,
          lineWidth: s.lineWidth || this._getBaseLineWidth(),
        });
      } else {
        bodyStrokes.push(pts);
        allStrokes.push({
          type: 'body',
          points: pts,
          color: s.color || this.inkColor,
          lineWidth: s.lineWidth || this._getBaseLineWidth(),
        });
      }
    }

    return {
      width: this.width,
      height: this.height,
      wheels,
      bodyStrokes,
      allStrokes,
    };
  }

  /**
   * Serialize strokes for the Garage (canvas-size independent).
   */
  exportStrokes() {
    const round = (v) => Math.round(v * 10) / 10;
    return {
      w: this.width,
      h: this.height,
      strokes: this.strokes.map((s) => ({
        type: s.type,
        points: (s.points || []).map((p) => [round(p.x), round(p.y)]),
        circle: s.circle ? { cx: round(s.circle.cx), cy: round(s.circle.cy), r: round(s.circle.r) } : undefined,
      })),
    };
  }

  /**
   * Restore strokes saved by exportStrokes(), fitted & centered into the current canvas.
   */
  importStrokes(data) {
    if (!data || !Array.isArray(data.strokes) || !data.w || !data.h) return false;
    const k = Math.min(this.width / data.w, this.height / data.h);
    const ox = (this.width - data.w * k) / 2;
    const oy = (this.height - data.h * k) / 2;
    const map = (x, y) => ({ x: ox + x * k, y: oy + y * k });
    const now = performance.now();
    const lw = this._getBaseLineWidth();
    this.clear();
    data.strokes.forEach((s, idx) => {
      const points = (s.points || []).map(([x, y]) => map(x, y));
      if (s.type === 'wheel' && s.circle) {
        const c = map(s.circle.cx, s.circle.cy);
        this.strokes.push({
          type: 'wheel',
          source: 'garage',
          color: this.inkColor,
          lineWidth: lw,
          circle: { cx: c.x, cy: c.y, r: s.circle.r * k },
          points,
          snapAnim: 0,
          snapStartTime: now + idx * 40,
          snapDuration: 460,
          spokeAngle: -Math.PI / 2 + idx * 0.28,
        });
      } else if (points.length) {
        this.strokes.push({
          type: 'body',
          source: 'garage',
          color: this.inkColor,
          lineWidth: lw,
          points,
          revealStart: now + idx * 45,
          revealDuration: 200,
        });
      }
    });
    this._emitChange();
    return true;
  }

  /**
   * Small PNG thumbnail of the current sketch (ink on transparent).
   */
  makeThumbnail(size = 160) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = Math.round(size * 0.62);
    const ctx = c.getContext('2d');
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of this.strokes) {
      for (const p of s.points || []) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      }
    }
    if (!Number.isFinite(minX)) return c.toDataURL('image/png');
    const pad = 10;
    const k = Math.min((c.width - pad * 2) / Math.max(1, maxX - minX), (c.height - pad * 2) / Math.max(1, maxY - minY));
    const ox = (c.width - (maxX - minX) * k) / 2 - minX * k;
    const oy = (c.height - (maxY - minY) * k) / 2 - minY * k;
    ctx.strokeStyle = '#141414';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    for (const s of this.strokes) {
      ctx.beginPath();
      if (s.type === 'wheel' && s.circle) {
        ctx.arc(ox + s.circle.cx * k, oy + s.circle.cy * k, s.circle.r * k, 0, Math.PI * 2);
        ctx.fillStyle = '#24262e';
        ctx.fill();
      } else {
        (s.points || []).forEach((p, i) => {
          if (i === 0) ctx.moveTo(ox + p.x * k, oy + p.y * k);
          else ctx.lineTo(ox + p.x * k, oy + p.y * k);
        });
      }
      ctx.stroke();
    }
    return c.toDataURL('image/png');
  }

  undo() {
    if (this.activeStroke) {
      this.activeStroke = null;
      this.activePointerId = null;
    }
    if (this.strokes.length === 0) return null;
    const removed = this.strokes.pop();
    this._emitChange();
    return removed;
  }

  clear() {
    this.strokes = [];
    this.activeStroke = null;
    this.activePointerId = null;
    this.bursts = [];
    this.airCursor.trail = [];
    this._emitChange();
  }

  // ---------------------------------------------------------------------------
  // Air Hand Tracking External Input API
  // ---------------------------------------------------------------------------

  beginAirStroke(xNorm, yNorm) {
    if (!this.enabled || this._destroyed) return;
    if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm)) return;
    if (this.activeStroke) {
      this._finishActiveStroke();
    }
    const x = clamp(xNorm, 0, 1) * this.width;
    const y = clamp(yNorm, 0, 1) * this.height;
    this._startStroke(x, y, 'air');
  }

  moveAirStroke(xNorm, yNorm) {
    if (!this.enabled || this._destroyed) return;
    if (!this.activeStroke || this.activeStroke.source !== 'air') return;
    if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm)) return;
    const x = clamp(xNorm, 0, 1) * this.width;
    const y = clamp(yNorm, 0, 1) * this.height;
    this._appendStrokePoint(x, y);
  }

  endAirStroke() {
    if (!this.activeStroke || this.activeStroke.source !== 'air') return;
    this._finishActiveStroke();
  }

  setAirCursor(xNorm, yNorm, opts = {}) {
    const visible = Boolean(opts && opts.visible);
    if (!visible || !Number.isFinite(xNorm) || !Number.isFinite(yNorm)) {
      this.airCursor.visible = false;
      this.airCursor.drawing = false;
      this.airCursor.gesture = 'none';
      return;
    }

    const cx = clamp(xNorm, 0, 1);
    const cy = clamp(yNorm, 0, 1);
    const now = performance.now();

    this.airCursor.visible = true;
    this.airCursor.xNorm = cx;
    this.airCursor.yNorm = cy;
    this.airCursor.drawing = Boolean(opts.drawing);
    this.airCursor.gesture = opts.gesture || (this.airCursor.drawing ? 'point' : 'hover');

    const px = cx * this.width;
    const py = cy * this.height;
    const trail = this.airCursor.trail;
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(px - last.x, py - last.y) >= 2) {
      trail.push({
        x: px,
        y: py,
        time: now,
        drawing: this.airCursor.drawing,
      });
      if (trail.length > 16) {
        trail.shift();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Pointer event handlers
  // ---------------------------------------------------------------------------

  _getCanvasPoint(ev) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clamp(ev.clientX - rect.left, 0, this.width),
      y: clamp(ev.clientY - rect.top, 0, this.height),
    };
  }

  _handlePointerDown(ev) {
    if (!this.enabled || this._destroyed) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (this.activePointerId !== null) return;

    ev.preventDefault();
    this.activePointerId = ev.pointerId;
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch (_) {
      // Ignore synthetic events without active pointer capture
    }

    const pt = this._getCanvasPoint(ev);
    this._startStroke(pt.x, pt.y, 'pointer');
  }

  _handlePointerMove(ev) {
    if (!this.enabled || this._destroyed) return;
    if (ev.pointerId !== this.activePointerId) return;
    if (!this.activeStroke) return;

    ev.preventDefault();
    const pt = this._getCanvasPoint(ev);
    this._appendStrokePoint(pt.x, pt.y);
  }

  _handlePointerUp(ev) {
    if (ev.pointerId !== this.activePointerId) return;
    ev.preventDefault();
    try {
      this.canvas.releasePointerCapture(ev.pointerId);
    } catch (_) {
      // Ignore release failures
    }
    this.activePointerId = null;
    this._finishActiveStroke();
  }

  _handlePointerCancel(ev) {
    if (ev.pointerId !== this.activePointerId) return;
    try {
      this.canvas.releasePointerCapture(ev.pointerId);
    } catch (_) {
      // Ignore release failures
    }
    this.activePointerId = null;
    if (this.activeStroke && this.activeStroke.points.length >= 3) {
      this._finishActiveStroke();
    } else {
      this.activeStroke = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Stroke lifecycle & Auto-Wheel Detection
  // ---------------------------------------------------------------------------

  _startStroke(x, y, source) {
    this.activeStroke = {
      type: 'body',
      source,
      color: this.inkColor,
      lineWidth: this._getBaseLineWidth(),
      points: [{ x, y }],
    };
  }

  _appendStrokePoint(x, y) {
    const pts = this.activeStroke.points;
    const prev = pts[pts.length - 1];
    const minDist = this.activeStroke.source === 'air' ? 3 : 2.2;
    if (Math.hypot(x - prev.x, y - prev.y) >= minDist) {
      pts.push({ x, y });
    }
  }

  _finishActiveStroke() {
    const stroke = this.activeStroke;
    this.activeStroke = null;
    if (!stroke || !stroke.points || stroke.points.length === 0) return;

    const now = performance.now();

    if (this.autoWheelSnap && this._getWheelCount() < 4) {
      const detected = this._detectWheelCircle(stroke.points);
      if (detected) {
        const wheelStroke = {
          type: 'wheel',
          circle: { cx: detected.cx, cy: detected.cy, r: detected.r },
          snapAnim: 0,
          snapStartTime: now,
          snapDuration: 460,
          points: stroke.points.map((p) => ({ x: p.x, y: p.y })),
          color: stroke.color,
          lineWidth: stroke.lineWidth,
          spokeAngle: -Math.PI / 2 + (Math.random() - 0.5) * 0.35,
          source: stroke.source,
        };
        this.strokes.push(wheelStroke);
        this.bursts.push({
          x: detected.cx,
          y: detected.cy,
          r: detected.r,
          startTime: now,
          duration: 460,
          color: '#ffd43b',
        });
        this._emitChange();
        try {
          this.onWheelSnap(wheelStroke);
        } catch (err) {
          console.error('[SketchPad] onWheelSnap callback error:', err);
        }
        return;
      }
    }

    this.strokes.push(stroke);
    this._emitChange();
  }

  _getWheelCount() {
    let count = 0;
    for (let i = 0; i < this.strokes.length; i++) {
      if (this.strokes[i].type === 'wheel') count++;
    }
    return count;
  }

  _detectWheelCircle(points) {
    if (!points || points.length < 8) return null;

    // Bounding box & path length
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let pathLen = 0;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (i > 0) pathLen += dist(points[i - 1], p);
    }

    const bw = maxX - minX;
    const bh = maxY - minY;
    if (bw < 32 || bh < 32) return null;

    // Aspect ratio guard (not overly flat/tall)
    const aspect = bw / Math.max(bh, 1e-5);
    if (aspect < 0.55 || aspect > 1.8) return null;

    // Resample evenly by arc length to eliminate drawing speed bias
    const resampled = resamplePolyline(points, 48);
    const fit = fitCircleKasa(resampled);

    const minR = 20;
    const maxR = Math.min(this.width, this.height) * 0.30;
    if (fit.r < minR || fit.r > maxR) return null;

    // Sanity check: fitted center should lie inside or very close to the bounding box
    const padX = bw * 0.35;
    const padY = bh * 0.35;
    if (
      fit.cx < minX - padX ||
      fit.cx > maxX + padX ||
      fit.cy < minY - padY ||
      fit.cy > maxY + padY
    ) {
      return null;
    }

    // Radial deviation (circularity) check
    let sumR = 0;
    const radii = new Array(resampled.length);
    for (let i = 0; i < resampled.length; i++) {
      const ri = Math.hypot(resampled[i].x - fit.cx, resampled[i].y - fit.cy);
      radii[i] = ri;
      sumR += ri;
    }
    const meanR = sumR / resampled.length;
    if (meanR < minR || meanR > maxR) return null;

    let varSum = 0;
    let maxDevRatio = 0;
    for (let i = 0; i < radii.length; i++) {
      const diff = radii[i] - meanR;
      varSum += diff * diff;
      const devRatio = Math.abs(diff) / meanR;
      if (devRatio > maxDevRatio) maxDevRatio = devRatio;
    }
    const stdR = Math.sqrt(varSum / radii.length);
    const circularityErr = stdR / meanR;
    if (circularityErr > 0.28 || maxDevRatio > 0.55) return null;

    // Path length vs circumference (reject short arcs and chaotic scribbles)
    const expectedCirc = TWO_PI * meanR;
    const lenRatio = pathLen / expectedCirc;
    if (lenRatio < 0.62 || lenRatio > 1.85) return null;

    // Angular sweep & unique sector coverage around fitted center
    const NUM_SECTORS = 24; // 15° each
    const visited = new Uint8Array(NUM_SECTORS);
    let totalAbsAngle = 0;
    let signedAngle = 0;
    let prevAng = Math.atan2(resampled[0].y - fit.cy, resampled[0].x - fit.cx);

    for (let i = 0; i < resampled.length; i++) {
      const ang = Math.atan2(resampled[i].y - fit.cy, resampled[i].x - fit.cx);
      const normAng = ang < 0 ? ang + TWO_PI : ang;
      const sec = Math.min(NUM_SECTORS - 1, Math.floor((normAng / TWO_PI) * NUM_SECTORS));
      visited[sec] = 1;

      if (i > 0) {
        let delta = ang - prevAng;
        while (delta > Math.PI) delta -= TWO_PI;
        while (delta < -Math.PI) delta += TWO_PI;
        signedAngle += delta;
        totalAbsAngle += Math.abs(delta);
      }
      prevAng = ang;
    }

    let coveredCount = 0;
    for (let i = 0; i < NUM_SECTORS; i++) coveredCount += visited[i];
    const coveredDeg = (coveredCount / NUM_SECTORS) * 360;
    const netSweepDeg = (Math.abs(signedAngle) * 180) / Math.PI;

    // Closure check: start & end near each other OR sweep >= ~250°
    const startEndDist = dist(points[0], points[points.length - 1]);
    const closureRatio = startEndDist / (2 * meanR);

    const isClosedEnough = closureRatio <= 0.55;
    const isSweptEnough = coveredDeg >= 245 && netSweepDeg >= 245;

    if (!isSweptEnough && !(isClosedEnough && coveredDeg >= 225)) {
      return null;
    }
    // Reject wild back-and-forth zigzags
    if (totalAbsAngle > Math.abs(signedAngle) * 1.65 && totalAbsAngle > TWO_PI * 1.4) {
      return null;
    }

    // Gentle rectangle/box rejection so car bodies stay body strokes
    const bboxArea = Math.max(bw * bh, 1);
    const fillRatio = polygonArea(resampled) / bboxArea;
    const sharpCorners = countSharpCorners(resampled);
    if (sharpCorners >= 4 && fillRatio > 0.87) {
      return null;
    }

    return { cx: fit.cx, cy: fit.cy, r: meanR };
  }

  // ---------------------------------------------------------------------------
  // Responsive Quick Templates
  // ---------------------------------------------------------------------------

  loadTemplate(name) {
    const key = String(name || '').toLowerCase().trim();
    if (!['monster', 'buggy', 'van'].includes(key)) {
      console.warn(`[SketchPad] Unknown template: "${name}"`);
      return false;
    }

    this.resize();
    this.strokes = [];
    this.activeStroke = null;
    this.activePointerId = null;
    this.bursts = [];

    const now = performance.now();
    const ox = this.width * 0.5;
    const oy = this.height * 0.59;
    // Responsive scale so templates look bold on both portrait phones and wide desktops
    const scale = clamp(Math.min(this.width * 0.165, this.height * 0.21), 54, 128);
    const lw = this._getBaseLineWidth();
    const color = this.inkColor;

    const bodyDefs = [];
    const wheelDefs = [];

    if (key === 'monster') {
      // Aggressive lifted monster pickup truck with 2 huge tires
      wheelDefs.push({ cx: ox - 1.22 * scale, cy: oy + 0.34 * scale, r: 0.68 * scale });
      wheelDefs.push({ cx: ox + 1.22 * scale, cy: oy + 0.34 * scale, r: 0.68 * scale });

      // Lifted pickup body shell
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.98, 0.02],
            [-1.98, -0.58],
            [-0.78, -0.60],
            [-0.52, -1.24],
            [0.52, -1.26],
            [0.88, -0.64],
            [1.82, -0.56],
            [2.02, -0.34],
            [2.04, 0.04],
            [1.82, 0.06],
          ],
          ox,
          oy,
          scale
        )
      );
      // Wheel-arch underbody line spanning between front & rear arches
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.62, 0.02],
            [0.62, 0.02],
          ],
          ox,
          oy,
          scale
        )
      );
      // Front & rear lifted wheel-well arches
      bodyDefs.push(makeTemplateArc(-1.22, 0.24, 0.80, 0.72, Math.PI * 1.07, Math.PI * 1.93, ox, oy, scale, 18));
      bodyDefs.push(makeTemplateArc(1.22, 0.24, 0.80, 0.72, Math.PI * 1.07, Math.PI * 1.93, ox, oy, scale, 18));

      // Cab side window
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.54, -0.66],
            [-0.36, -1.10],
            [0.42, -1.11],
            [0.66, -0.66],
          ],
          ox,
          oy,
          scale,
          true
        )
      );
      // Roll bar in truck bed
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.60, -0.59],
            [-0.95, -1.14],
            [-0.60, -1.14],
          ],
          ox,
          oy,
          scale
        )
      );
      // Heavy-duty bull bar / front bumper + headlight
      bodyDefs.push(
        makeTemplateLine(
          [
            [2.00, -0.34],
            [2.16, -0.22],
            [2.10, 0.04],
          ],
          ox,
          oy,
          scale
        )
      );
      // Rear vertical tail accent & chassis suspension struts
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.70, 0.02],
            [-0.90, 0.28],
          ],
          ox,
          oy,
          scale
        )
      );
      bodyDefs.push(
        makeTemplateLine(
          [
            [0.70, 0.02],
            [0.90, 0.28],
          ],
          ox,
          oy,
          scale
        )
      );
    } else if (key === 'buggy') {
      // Low-slung sporty buggy / rally racer
      wheelDefs.push({ cx: ox - 1.24 * scale, cy: oy + 0.30 * scale, r: 0.48 * scale });
      wheelDefs.push({ cx: ox + 1.28 * scale, cy: oy + 0.30 * scale, r: 0.44 * scale });

      // Sleek wedge body profile
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.92, 0.16],
            [-1.88, -0.36],
            [-1.12, -0.58],
            [-0.48, -0.96],
            [0.44, -0.92],
            [1.08, -0.36],
            [1.96, -0.10],
            [2.06, 0.16],
            [1.76, 0.22],
          ],
          ox,
          oy,
          scale
        )
      );
      // Low underbody rail
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.76, 0.24],
            [0.82, 0.24],
          ],
          ox,
          oy,
          scale
        )
      );
      // Wheel arch accents
      bodyDefs.push(makeTemplateArc(-1.24, 0.30, 0.60, 0.56, Math.PI * 1.05, Math.PI * 1.95, ox, oy, scale, 14));
      bodyDefs.push(makeTemplateArc(1.28, 0.30, 0.56, 0.52, Math.PI * 1.05, Math.PI * 1.95, ox, oy, scale, 14));

      // Swept cockpit windshield / canopy
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.72, -0.44],
            [-0.36, -0.82],
            [0.36, -0.78],
            [0.78, -0.38],
          ],
          ox,
          oy,
          scale,
          true
        )
      );
      // Sport rear spoiler wing
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.70, -0.38],
            [-1.92, -0.80],
            [-2.14, -0.82],
            [-1.50, -0.76],
          ],
          ox,
          oy,
          scale
        )
      );
      // Side speed stripe
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.56, -0.10],
            [0.86, -0.10],
          ],
          ox,
          oy,
          scale
        )
      );
    } else if (key === 'van') {
      // Cute rounded camper van
      wheelDefs.push({ cx: ox - 1.06 * scale, cy: oy + 0.36 * scale, r: 0.44 * scale });
      wheelDefs.push({ cx: ox + 1.08 * scale, cy: oy + 0.36 * scale, r: 0.44 * scale });

      // Rounded loaf silhouette
      const outline = [];
      outline.push(...makeTemplateArc(-1.42, -0.78, 0.38, 0.38, Math.PI, Math.PI * 1.5, ox, oy, scale, 8));
      outline.push(...makeTemplateArc(0.96, -0.66, 0.54, 0.50, Math.PI * 1.5, Math.PI * 1.95, ox, oy, scale, 10));
      outline.push(
        ...makeTemplateLine(
          [
            [1.50, -0.66],
            [1.76, -0.22],
            [1.82, 0.24],
            [1.58, 0.28],
          ],
          ox,
          oy,
          scale
        )
      );
      bodyDefs.push(outline);

      // Rear bumper down to rear wheel arch
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.80, -0.78],
            [-1.84, 0.24],
            [-1.56, 0.28],
          ],
          ox,
          oy,
          scale
        )
      );
      // Center floor sill between wheels
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.62, 0.28],
            [0.64, 0.28],
          ],
          ox,
          oy,
          scale
        )
      );
      // Wheel arches
      bodyDefs.push(makeTemplateArc(-1.06, 0.36, 0.54, 0.50, Math.PI * 1.04, Math.PI * 1.96, ox, oy, scale, 14));
      bodyDefs.push(makeTemplateArc(1.08, 0.36, 0.54, 0.50, Math.PI * 1.04, Math.PI * 1.96, ox, oy, scale, 14));

      // Front cab window
      bodyDefs.push(
        makeTemplateLine(
          [
            [0.72, -0.32],
            [0.72, -0.88],
            [1.18, -0.84],
            [1.52, -0.32],
          ],
          ox,
          oy,
          scale,
          true
        )
      );
      // Side camper window 1 (middle)
      bodyDefs.push(
        makeTemplateLine(
          [
            [-0.32, -0.32],
            [-0.32, -0.88],
            [0.44, -0.88],
            [0.44, -0.32],
          ],
          ox,
          oy,
          scale,
          true
        )
      );
      // Side camper window 2 (rear)
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.40, -0.32],
            [-1.40, -0.88],
            [-0.62, -0.88],
            [-0.62, -0.32],
          ],
          ox,
          oy,
          scale,
          true
        )
      );
      // Cute roof rack & camper trim stripe
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.18, -1.16],
            [-1.18, -1.36],
            [0.24, -1.36],
            [0.24, -1.16],
          ],
          ox,
          oy,
          scale
        )
      );
      bodyDefs.push(
        makeTemplateLine(
          [
            [-1.80, -0.06],
            [1.76, -0.06],
          ],
          ox,
          oy,
          scale
        )
      );
    }

    // Add staggered draw-in animation for body strokes
    bodyDefs.forEach((pts, idx) => {
      this.strokes.push({
        type: 'body',
        source: 'template',
        color,
        lineWidth: lw,
        points: pts,
        revealStart: now + idx * 55,
        revealDuration: 220,
      });
    });

    // Add bouncy pop-in animation for template wheels
    const wheelDelay = Math.min(bodyDefs.length * 48, 340);
    wheelDefs.forEach((w, idx) => {
      const startTime = now + wheelDelay + idx * 95;
      this.strokes.push({
        type: 'wheel',
        source: 'template',
        color,
        lineWidth: lw,
        circle: { cx: w.cx, cy: w.cy, r: w.r },
        points: makeCirclePoints(w.cx, w.cy, w.r, 32),
        snapAnim: 0,
        snapStartTime: startTime,
        snapDuration: 460,
        spokeAngle: -Math.PI / 2 + idx * 0.28,
        delayHidden: true,
      });
      this.bursts.push({
        x: w.cx,
        y: w.cy,
        r: w.r,
        startTime,
        duration: 460,
        color: '#ffd43b',
      });
    });

    this._emitChange();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Rendering Loop & Drawing Primitives
  // ---------------------------------------------------------------------------

  renderLoop() {
    if (this._destroyed || this._rafId !== null) return;
    const tick = (now) => {
      if (this._destroyed) {
        this._rafId = null;
        return;
      }
      this._renderFrame(now);
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _renderFrame(now) {
    const ctx = this.ctx;
    if (!ctx || this.width <= 0 || this.height <= 0) return;

    ctx.clearRect(0, 0, this.width, this.height);

    // Draw completed strokes (body first, wheels on top so wheels sit crisply in front)
    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      if (s.type !== 'wheel') {
        this._drawBodyStroke(ctx, s, now);
      }
    }
    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      if (s.type === 'wheel') {
        this._drawWheelStroke(ctx, s, now);
      }
    }

    // Active stroke currently being drawn
    if (this.activeStroke) {
      this._drawBodyStroke(ctx, this.activeStroke, now);
    }

    // Comic wheel-snap burst rings
    this._drawBursts(ctx, now);

    // Glowing golden Air-Draw fingertip cursor
    this._drawAirCursor(ctx, now);
  }

  _drawBodyStroke(ctx, stroke, now) {
    const pts = stroke.points;
    if (!pts || pts.length === 0) return;

    let drawCount = pts.length;
    if (stroke.revealStart !== undefined && stroke.revealDuration) {
      const t = (now - stroke.revealStart) / stroke.revealDuration;
      if (t <= 0) return;
      if (t < 1) {
        drawCount = Math.max(2, Math.ceil(easeOutCubic(t) * pts.length));
      }
    }

    const baseWidth = stroke.lineWidth || this._getBaseLineWidth();
    const color = stroke.color || this.inkColor;

    const buildPath = () => {
      ctx.beginPath();
      if (drawCount === 1) {
        ctx.arc(pts[0].x, pts[0].y, baseWidth * 0.5, 0, TWO_PI);
        return;
      }
      ctx.moveTo(pts[0].x, pts[0].y);
      if (drawCount === 2) {
        ctx.lineTo(pts[1].x, pts[1].y);
        return;
      }
      for (let i = 1; i < drawCount - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const my = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[drawCount - 1];
      ctx.lineTo(last.x, last.y);
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (drawCount === 1) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, baseWidth * 0.82, 0, TWO_PI);
      ctx.fill();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, baseWidth * 0.5, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Soft white outer halo for contrast over dark or bright camera feeds
    buildPath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = baseWidth + 5;
    ctx.stroke();

    // Bold comic marker ink stroke with subtle drop shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
    buildPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = baseWidth;
    ctx.stroke();

    ctx.restore();
  }

  _drawWheelStroke(ctx, wheel, now) {
    const { cx, cy, r } = wheel.circle;
    const elapsed = now - (wheel.snapStartTime ?? now);
    const dur = wheel.snapDuration || 460;

    if (wheel.delayHidden && elapsed < 0) return;

    const rawT = clamp(elapsed / dur, 0, 1);
    wheel.snapAnim = rawT;

    // Bouncy elastic scale pop from 0.25 -> 1.13 -> 0.97 -> 1.0
    const scalePop =
      rawT < 1
        ? wheel.delayHidden
          ? clamp(easeOutBack(rawT), 0.15, 1.25)
          : 0.72 + 0.28 * easeOutElasticSoft(rawT)
        : 1;
    const rotTwist = rawT < 1 ? (1 - easeOutCubic(rawT)) * 0.34 : 0;

    const ink = wheel.color || this.inkColor;
    const outline = clamp(r * 0.085, 3, 6.2);
    const rimOuterR = r * 0.62;
    const tireOuterR = r * 0.93;
    const treadOuterR = r * 1.05;
    const hubR = r * 0.19;
    const spokeBaseAngle = wheel.spokeAngle ?? -Math.PI / 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotTwist);
    ctx.scale(scalePop, scalePop);

    // 1. Subtle white outer halo so wheel stands out cleanly over video background
    ctx.beginPath();
    ctx.arc(0, 0, treadOuterR + outline * 0.65, 0, TWO_PI);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.66)';
    ctx.fill();

    // 2. Chunky tire treads (ดอกยาง)
    const treadCount = r >= 48 ? 14 : 10;
    const lugW = (TWO_PI * tireOuterR) / treadCount * 0.56;
    const lugH = Math.max(4, treadOuterR - tireOuterR + r * 0.06);
    ctx.fillStyle = '#25262b';
    ctx.strokeStyle = ink;
    ctx.lineWidth = outline * 0.72;
    ctx.lineJoin = 'round';
    for (let i = 0; i < treadCount; i++) {
      const ang = (i / treadCount) * TWO_PI;
      ctx.save();
      ctx.rotate(ang);
      const x = -lugW * 0.5;
      const y = -treadOuterR;
      const rad = Math.min(lugW, lugH) * 0.28;
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + lugW - rad, y);
      ctx.quadraticCurveTo(x + lugW, y, x + lugW, y + rad);
      ctx.lineTo(x + lugW, y + lugH);
      ctx.lineTo(x, y + lugH);
      ctx.lineTo(x, y + rad);
      ctx.quadraticCurveTo(x, y, x + rad, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 3. Main rubber tire body
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(0, 0, tireOuterR, 0, TWO_PI);
    ctx.fillStyle = '#2c2d33';
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, tireOuterR, 0, TWO_PI);
    ctx.strokeStyle = ink;
    ctx.lineWidth = outline;
    ctx.stroke();

    // Comic tire sidewall highlight arc
    ctx.beginPath();
    ctx.arc(0, 0, (tireOuterR + rimOuterR) * 0.52, Math.PI * 1.08, Math.PI * 1.48);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(2.2, r * 0.065);
    ctx.lineCap = 'round';
    ctx.stroke();

    // Subtle secondary dash arc on opposite side
    ctx.beginPath();
    ctx.arc(0, 0, (tireOuterR + rimOuterR) * 0.52, Math.PI * 0.16, Math.PI * 0.34);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(1.8, r * 0.045);
    ctx.stroke();

    // 4. Inner rim dish (dark recessed cavity behind spokes)
    ctx.beginPath();
    ctx.arc(0, 0, rimOuterR, 0, TWO_PI);
    ctx.fillStyle = '#484a52';
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = outline * 0.92;
    ctx.stroke();

    // Metallic comic rim lip ring
    ctx.beginPath();
    ctx.arc(0, 0, rimOuterR * 0.90, 0, TWO_PI);
    ctx.strokeStyle = '#eceae0';
    ctx.lineWidth = Math.max(2.5, r * 0.075);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, rimOuterR * 0.84, 0, TWO_PI);
    ctx.strokeStyle = ink;
    ctx.lineWidth = outline * 0.55;
    ctx.stroke();

    // 5. Five bold comic spokes (ซี่ล้อ 5 ก้าน)
    for (let i = 0; i < 5; i++) {
      const ang = spokeBaseAngle + (i / 5) * TWO_PI;
      ctx.save();
      ctx.rotate(ang);
      const innerW = r * 0.095;
      const outerW = r * 0.145;
      const startY = -hubR * 0.65;
      const endY = -rimOuterR * 0.87;

      ctx.beginPath();
      ctx.moveTo(-innerW, startY);
      ctx.lineTo(-outerW, endY);
      ctx.lineTo(outerW, endY);
      ctx.lineTo(innerW, startY);
      ctx.closePath();
      ctx.fillStyle = '#f4f2ea';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = outline * 0.65;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Tiny comic bevel highlight down left edge of spoke
      ctx.beginPath();
      ctx.moveTo(-innerW * 0.35, startY - r * 0.04);
      ctx.lineTo(-outerW * 0.38, endY + r * 0.05);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = Math.max(1.2, r * 0.032);
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.restore();
    }

    // 6. Center hub cap & 5 lug nuts (น็อตกลางล้อ)
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, TWO_PI);
    ctx.fillStyle = '#f6f4ec';
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = outline * 0.78;
    ctx.stroke();

    // Lug nuts circle around axle
    const nutOrbit = hubR * 0.62;
    const nutR = Math.max(1.4, hubR * 0.15);
    ctx.fillStyle = ink;
    for (let i = 0; i < 5; i++) {
      const ang = spokeBaseAngle + (i / 5) * TWO_PI;
      ctx.beginPath();
      ctx.arc(Math.cos(ang) * nutOrbit, Math.sin(ang) * nutOrbit, nutR, 0, TWO_PI);
      ctx.fill();
    }

    // Center axle cap bolt
    ctx.beginPath();
    ctx.arc(0, 0, hubR * 0.28, 0, TWO_PI);
    ctx.fillStyle = '#ffd43b';
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.5, outline * 0.45);
    ctx.stroke();

    ctx.restore();
  }

  _drawBursts(ctx, now) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      const t = (now - b.startTime) / b.duration;
      if (t < 0) continue;
      if (t >= 1) {
        this.bursts.splice(i, 1);
        continue;
      }

      const ease = easeOutCubic(t);
      const alpha = 1 - t;
      const inner = b.r * (1.06 + ease * 0.34);
      const outer = b.r * (1.20 + ease * 0.56);

      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.globalAlpha = alpha;

      // Golden expanding pop ring
      ctx.beginPath();
      ctx.arc(0, 0, b.r * (1.02 + ease * 0.42), 0, TWO_PI);
      ctx.strokeStyle = b.color || '#ffd43b';
      ctx.lineWidth = Math.max(1.5, (1 - t) * 5.5);
      ctx.stroke();

      // Comic radial pop ticks
      const ticks = 8;
      ctx.lineCap = 'round';
      for (let k = 0; k < ticks; k++) {
        const ang = (k / ticks) * TWO_PI + 0.2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
        ctx.lineTo(Math.cos(ang) * outer, Math.sin(ang) * outer);
        ctx.strokeStyle = k % 2 === 0 ? '#141414' : '#ffffff';
        ctx.lineWidth = Math.max(2, (1 - t) * 4);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  _drawAirCursor(ctx, now) {
    const trail = this.airCursor.trail;
    const maxAge = 240;

    // Fade and draw golden spark comet trail
    for (let i = trail.length - 1; i >= 0; i--) {
      if (now - trail[i].time > maxAge) {
        trail.splice(i, 1);
      }
    }

    if (trail.length > 1) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        const p0 = trail[i - 1];
        const p1 = trail[i];
        const age = (now - p1.time) / maxAge;
        const alpha = clamp(1 - age, 0, 1) * (p1.drawing ? 0.72 : 0.34);
        if (alpha <= 0.02) continue;

        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.strokeStyle = p1.drawing
          ? `rgba(255, 212, 64, ${alpha})`
          : `rgba(255, 232, 148, ${alpha})`;
        ctx.lineWidth = p1.drawing ? (1 - age) * 10 : (1 - age) * 6;
        ctx.stroke();
      }
      ctx.restore();
    }

    if (!this.airCursor.visible) return;

    const px = this.airCursor.xNorm * this.width;
    const py = this.airCursor.yNorm * this.height;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.011);
    const isDrawing = this.airCursor.drawing;

    ctx.save();
    ctx.translate(px, py);

    // Wide outer golden aura
    const auraR = isDrawing ? 26 + pulse * 8 : 30 + pulse * 6;
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, auraR);
    if (isDrawing) {
      grad.addColorStop(0, 'rgba(255, 250, 210, 0.96)');
      grad.addColorStop(0.32, 'rgba(255, 208, 48, 0.85)');
      grad.addColorStop(0.68, 'rgba(255, 174, 0, 0.30)');
      grad.addColorStop(1, 'rgba(255, 160, 0, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 244, 194, 0.55)');
      grad.addColorStop(0.45, 'rgba(255, 212, 72, 0.28)');
      grad.addColorStop(1, 'rgba(255, 196, 40, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, TWO_PI);
    ctx.fill();

    // Crisp indicator ring
    ctx.beginPath();
    ctx.arc(0, 0, isDrawing ? 11 + pulse * 2.5 : 15 + pulse * 3, 0, TWO_PI);
    if (isDrawing) {
      ctx.strokeStyle = 'rgba(255, 235, 122, 0.95)';
      ctx.lineWidth = 2.6;
    } else {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 232, 130, 0.88)';
      ctx.lineWidth = 2;
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Bright fingertip light core
    if (isDrawing) {
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, TWO_PI);
      ctx.fillStyle = '#fffbe6';
      ctx.fill();

      // Tiny 4-point sparkle cross while actively air-drawing
      const spLen = 10 + pulse * 4;
      ctx.strokeStyle = 'rgba(255, 252, 224, 0.92)';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-spLen, 0);
      ctx.lineTo(spLen, 0);
      ctx.moveTo(0, -spLen);
      ctx.lineTo(0, spLen);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 3.6, 0, TWO_PI);
      ctx.fillStyle = 'rgba(255, 245, 190, 0.9)';
      ctx.fill();
    }

    ctx.restore();
  }

  _emitChange() {
    try {
      this.onChange(this.getStats());
    } catch (err) {
      console.error('[SketchPad] onChange callback error:', err);
    }
  }

  destroy() {
    this._destroyed = true;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    window.removeEventListener('resize', this._onWindowResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerCancel);
  }
}
