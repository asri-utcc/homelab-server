/* Homelab Hand Control — gesture engine (pure logic, no DOM).
 *
 * Input:  MediaPipe HandLandmarker results for one video frame (raw, un-mirrored image coords).
 * Output: ordered pointer/keyboard events for the agent ({t:'move'|'down'|'up'|'wheel'|'action'}).
 *
 * Design notes (from webcam-mouse projects and mid-air pointing research):
 *  - The cursor follows the palm centre (wrist + MCP knuckles), not the fingertip, so pinching
 *    does not drag the cursor off target.
 *  - One Euro filter (Casiez et al., CHI 2012): steady when the hand is slow, low lag when fast.
 *  - Clicks freeze the cursor for a moment and land where the cursor was ~90 ms before the pinch
 *    closed; only sustained movement while pinched turns into a drag.
 *  - Pinch uses thumb–finger distance divided by hand size, with hysteresis (on < off).
 *  - "Adaptive" pointing (Koenig et al., CHI 2009): absolute mapping that quietly lowers the gain
 *    when the hand moves slowly (precision) and catches up when it moves fast.
 *  - Midas touch: a fist is the clutch (cursor frozen), a new hand is ignored for a short grace
 *    period, command gestures come from the other hand, and arming is explicit.
 *
 * v1.6 low-fatigue pointers (arm can rest; "gorilla arm" comes from holding the whole arm up):
 *  - 'index' (default): the index fingertip is a relative trackpad with a pointer-acceleration curve
 *    in hand-size units, so small finger/wrist moves with the elbow on the desk cover the screen
 *    (Gunslinger, Liu et al. CHI 2015: arms-down pointing; transfer functions, Casiez et al.).
 *    Click = thumb tap onto the side of the index ("trigger") or pinch; tap = click, hold still = right
 *    click, hold + move = drag (touchpad semantics, so the press never drags the cursor off target).
 *  - 'two' (v1.7, default): index + middle up, elbow resting. The cursor follows the KNUCKLES
 *    (MCP joints 5/9/13/17), which stay put while the thumb and fingertips pinch, so clicking never
 *    nudges the target — the stability of the palm pointer with wrist-sized moves. Relative, slower
 *    acceleration curve with a small dead band. Click = thumb pinch onto the index/middle tip (palm-style
 *    pinch): tap = click, hold still = right click, hold + move = drag. While the thumb is closing in
 *    the cursor is damped, and the click lands where the cursor was before the thumb started closing
 *    ("approach lock"); a quick second pinch reuses the first click's spot (double-click assist).
 *  - 'head': the nose tip steers the cursor (Camera Mouse / Project Gameface), and a pinch from a
 *    resting hand anywhere in view clicks — the webcam version of Gaze + Pinch (Pfeuffer et al.,
 *    SUI 2017). Optional face gestures from MediaPipe blendshapes: open mouth = press (hold to drag),
 *    smile = right click, raised brows = a chosen action.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HandEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULTS = {
    pointer: 'two',             // 'two' (two fingers, knuckle-steered) | 'index' (fingertip trackpad) | 'palm' (v1.5 palm in a zone) | 'head'
    cursorHand: 'right',        // 'right' | 'left' | 'any'
    swapHandedness: false,      // flip if the camera driver already mirrors frames
    pointerMode: 'adaptive',    // 'absolute' | 'adaptive' | 'relative'
    zone: { x0: 0.2, y0: 0.14, x1: 0.8, y1: 0.66 }, // active box in the mirrored camera view
    minCutoff: 1.0,             // One Euro: lower = steadier at rest, more lag
    beta: 12,                   // One Euro: higher = less lag on fast moves
    dCutoff: 1.0,
    relGain: 1.8,               // relative mode: screens per zone-width of hand travel
    relAccel: 1.2,
    adaptiveMinGain: 0.35,
    adaptiveVRef: 0.9,          // zone-units/s at which adaptive gain reaches 1
    pinchOn: 0.32,
    pinchOff: 0.46,
    clickFreezeMs: 230,
    clickLookbackMs: 90,
    dragMoveThresh: 0.03,
    releaseFreezeMs: 110,
    rightClick: true,
    scrollEnabled: true,
    scrollSpeed: 1.0,
    invertScroll: false,
    dwellClick: false,
    dwellMs: 900,
    dwellRadius: 0.012,
    enterGraceMs: 250,
    swipes: true,
    swipeDist: 0.2,
    swipeMs: 280,
    swipeCooldownMs: 850,
    holdMs: 650,
    knobStep: 0.04,
    indexClick: 'thumb',        // 'thumb' (tap thumb onto the index side) | 'pinch'
    thumbOn: 0.52,              // thumb tip → index knuckle / hand size: below = pressed
    thumbOff: 0.66,             // above = thumb out, ready to click
    indexSpeed: 1.0,            // multiplies the trackpad curve below
    tpSlow: 0.35,               // screen widths per hand-size of fingertip travel, slow moves
    tpFast: 2.6,                // ... fast moves
    tpV1: 0.5, tpV2: 3.5,       // hand-sizes per second where the curve starts / saturates
    twoSpeed: 1.0,              // multiplies the two-finger curve below
    tfSlow: 0.22, tfFast: 3.2,  // screen widths per hand-size of knuckle travel (slow = precise / fast = travel)
    tfV1: 0.3, tfV2: 1.8,       // hand-sizes per second where the curve starts / saturates
    tfHoldR: 0.035,             // stillness lock: knuckle travel (hand sizes) ignored around the resting spot
    tfHoldMax: 0.1,             // ...never more than this, however noisy the camera
    tfNoiseK: 8,                // lock radius ≥ this × measured tracking noise (dim light / far hand = bigger)
    tfSettleMs: 250,            // still this long = settled on a target...
    tfSettleMul: 1.8,           // ...and the lock radius grows by this much (sticky until a deliberate move)
    tfRelease: 0.15,            // a pinch also lets go once the thumb opens this far from its tightest point
    clickHand: 'same',          // two-finger pointer: 'same' hand pinches, or 'other' hand pinches (pointer never moves)
    tfPinchOn: 0.3,             // thumb tip → nearer of index/middle tip, / hand size
    tfPinchOff: 0.44,
    tfNear: 0.55,               // thumb closer than this = about to click: damp + remember the spot
    tfNearDamp: 0.3,            // gain multiplier while the thumb closes in
    tfLookMs: 300,              // click lands at the cursor from when the thumb came near, at most this long ago
    tfScrollHoldMs: 350,        // open hand held still this long before up/down scrolls
    tfDrag: 0.09,               // knuckle travel (hand sizes) while pinched that starts a drag
    dblAssistMs: 500,           // a second click this soon after the first...
    dblAssistR: 0.025,          // ...and this close (screen units) lands exactly on the first
    dblInstant: true,           // a second press within dblWindowMs near the first click = double click right away
    dblWindowMs: 700,           //   (the agent completes it against Windows' own double-click time)
    dblR: 0.05,
    headSpeed: 1.0,
    hdSlow: 0.9, hdFast: 5.5,   // screen widths per face-width of nose travel
    hdV1: 0.04, hdV2: 0.5,      // face-widths per second
    longPressMs: 650,           // hold still = right click (index/head pointers)
    longPressRight: true,
    dragHand: 0.15,             // fingertip travel (hand sizes) while pressed that starts a drag
    dragFace: 0.05,             // nose travel (face widths) while pressed that starts a drag
    screenAspect: 16 / 9,
    camAspect: 4 / 3,
    faceClicks: false,          // head pointer: open mouth = press, smile = right click
    faceSize: 1.0,              // >1 needs a bigger expression
    armGesture: true,           // both open palms held 1.5 s toggles control on/off
    armHoldMs: 1500,
    actions: {
      swipeLeft: 'back',
      swipeRight: 'forward',
      swipeUp: 'taskview',
      swipeDown: 'desktop',
      thumbsUp: 'playpause',
      peace: 'osk',
      otherPinch: 'volume',     // 'volume' | 'zoom' | 'scroll' | 'none'
      browRaise: 'none',        // any action name, or 'arm' to toggle control
    },
  };

  function merge(base, over) {
    const out = Array.isArray(base) ? base.slice() : { ...base };
    if (!over || typeof over !== 'object') return out;
    for (const k of Object.keys(over)) {
      const v = over[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') out[k] = merge(base[k], v);
      else if (v !== undefined) out[k] = v;
    }
    return out;
  }

  // ---- One Euro filter ----
  class LowPass {
    constructor() { this.y = null; }
    filter(x, a) { this.y = this.y === null ? x : a * x + (1 - a) * this.y; return this.y; }
  }
  const alpha = (cutoff, dt) => { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); };
  class OneEuro {
    constructor(p) { this.p = p; this.reset(); }
    reset() { this.x = new LowPass(); this.dx = new LowPass(); this.tPrev = null; this.prev = null; }
    filter(v, tMs) {
      if (this.tPrev === null) { this.tPrev = tMs; this.prev = v; this.x.filter(v, 1); this.dx.filter(0, 1); return v; }
      const dt = Math.max(1e-3, (tMs - this.tPrev) / 1000);
      this.tPrev = tMs;
      const dv = (v - this.prev) / dt;
      this.prev = v;
      const edv = this.dx.filter(dv, alpha(this.p.dCutoff, dt));
      const cutoff = this.p.minCutoff + this.p.beta * Math.abs(edv);
      return this.x.filter(v, alpha(cutoff, dt));
    }
  }

  // ---- landmark features ----
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const PALM = [0, 5, 9, 13, 17];

  function features(raw, label, cfg) {
    const pts = raw.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z || 0 })); // mirror to the user's view
    const scale = Math.max(d2(pts[0], pts[9]), d2(pts[5], pts[17]) * 1.3, 1e-4);
    let px = 0, py = 0;
    for (const i of PALM) { px += pts[i].x; py += pts[i].y; }
    const palm = { x: px / PALM.length, y: py / PALM.length };
    const w = pts[0];
    const ext = (tip, pip) => d2(pts[tip], w) > d2(pts[pip], w) * 1.12;
    const fingers = { index: ext(8, 6), middle: ext(12, 10), ring: ext(16, 14), pinky: ext(20, 18) };
    const thumbOut = d2(pts[4], pts[17]) > d2(pts[3], pts[17]) * 1.05 && d2(pts[4], pts[5]) / scale > 0.5;
    const nExt = fingers.index + fingers.middle + fingers.ring + fingers.pinky;
    // Closing or opening a fist sweeps the thumb across the curled fingertips. A real pinch keeps the
    // fingertip past its knuckle and the fingers it doesn't use up (thumb+index: 2 of middle/ring/little;
    // thumb+middle: index plus ring or little), so a fist never clicks.
    const idxReach = d2(pts[8], w) > d2(pts[5], w) * 1.0;
    const restUp = fingers.middle + fingers.ring + fingers.pinky;
    const pinchIdx = idxReach && restUp >= 2 ? d2(pts[4], pts[8]) / scale : 9;
    const pinchMid = fingers.index && (fingers.ring || fingers.pinky) ? d2(pts[4], pts[12]) / scale : 9;
    // Thumb "trigger": thumb tip → index knuckle distance in pixel-aspect units / hand size. On real
    // MediaPipe output a thumb held out (finger gun) reads ~0.75–0.9, while pressed onto the index side
    // or resting tucked reads ~0.35–0.5 — pressed and tucked look the same, so a press only counts
    // after the thumb was out (see pressSignal).
    const ar = cfg.camAspect || 4 / 3;
    const dA = (a, b) => Math.hypot((a.x - b.x) * ar, a.y - b.y);
    const thumbPress = dA(pts[4], pts[5]) / Math.max(dA(pts[0], pts[9]), dA(pts[5], pts[17]) * 1.3, 1e-4);
    // Two-finger pointer: knuckle centroid (no wrist, no fingertips) and the thumb's distance to the
    // nearer of the index/middle tips. A fingertip folded into the palm (fist) can't count.
    const knuck = { x: (pts[5].x + pts[9].x + pts[13].x + pts[17].x) / 4, y: (pts[5].y + pts[9].y + pts[13].y + pts[17].y) / 4 };
    const reach = (tip, mcp) => d2(pts[tip], w) > d2(pts[mcp], w) * 1.0 && d2(pts[tip], knuck) / scale > 0.35;
    const pi2 = reach(8, 5) ? d2(pts[4], pts[8]) : 9, pm2 = reach(12, 9) ? d2(pts[4], pts[12]) : 9;
    const pinch2 = Math.min(pi2, pm2) / scale;
    let pose = 'other';
    if (nExt === 0 && thumbOut && pts[4].y < pts[5].y - 0.45 * scale) pose = 'thumbsUp';
    else if (nExt === 0) pose = 'fist';
    else if (fingers.index && fingers.middle && !fingers.ring && !fingers.pinky) pose = 'two';
    else if (nExt >= 4) pose = 'open';
    else if (fingers.index && nExt === 1) pose = 'point';
    // MediaPipe Tasks labels the subject's real hand on un-mirrored frames (a mirrored input would swap it).
    let side = label === 'Right' ? 'right' : label === 'Left' ? 'left' : 'unknown';
    if (cfg.swapHandedness && side !== 'unknown') side = side === 'right' ? 'left' : 'right';
    return { pts, scale, palm, knuck, tip: pts[8], fingers, nExt, thumbOut, thumbPress, pinchIdx, pinchMid, pinch2, pose, side };
  }

  function faceFeatures(face) {
    if (!face || !face.landmarks || face.landmarks.length < 455) return null;
    const lm = face.landmarks;
    const P = (i) => ({ x: 1 - lm[i].x, y: lm[i].y });
    const fw = Math.max(1e-3, d2(P(234), P(454)));
    const b = face.blend || {};
    return {
      nose: P(1), fw,
      mouth: b.jawOpen || 0,
      smile: ((b.mouthSmileLeft || 0) + (b.mouthSmileRight || 0)) / 2,
      brows: Math.max(b.browInnerUp || 0, ((b.browOuterUpLeft || 0) + (b.browOuterUpRight || 0)) / 2),
    };
  }

  // Pointer acceleration: smoothstep between a slow (precise) gain and a fast (travel) gain.
  function accel(v, slow, fast, v1, v2) {
    const k = Math.min(1, Math.max(0, (v - v1) / Math.max(1e-6, v2 - v1)));
    return slow + (fast - slow) * k * k * (3 - 2 * k);
  }

  function createEngine(userSettings) {
    let cfg = merge(DEFAULTS, userSettings || {});
    const fx = new OneEuro(cfg), fy = new OneEuro(cfg);
    const sfx = new OneEuro({ minCutoff: 2, beta: 4, dCutoff: 1 }), sfy = new OneEuro({ minCutoff: 2, beta: 4, dCutoff: 1 });

    const st = {
      cursor: { x: 0.5, y: 0.5 }, hint: null, lastSent: null, history: [],
      cursorSeen: 0, cursorPresent: false, lastTarget: null, lastRaw: null,
      pinchIdx: false, pinchMid: false, pressed: null, pressT: 0, pressTarget: null, dragging: false, freezeUntil: 0,
      mode: 'idle', scrollPrev: null, scrollAcc: { x: 0, y: 0 },
      dwell: { anchor: null, since: 0, armed: true },
      other: { seen: 0, present: false, hist: [], cooldownUntil: 0, holdPose: null, holdSince: 0, holdFired: false, pinch: false, knobY: null },
      arm: { since: 0, fired: false, prev: null },
      gesture: '',
      // relative pointers (index / head)
      p: { present: false, seen: 0, prevIn: null, scale: 0, virt: { x: 0.5, y: 0.5 }, press: null, thumbArmed: false, pinch: false, mid: false,
        near: false, nearT: 0, pinchN: 0, openSince: 0, openAt: null, scrolling: false, lastClick: null },
      face: { mouth: false, smile: false, brows: false, n: { mouth: 0, smile: 0, brows: 0 }, last: null },
    };
    const hfx = new OneEuro({ minCutoff: 0.8, beta: 6, dCutoff: 1 }), hfy = new OneEuro({ minCutoff: 0.8, beta: 6, dCutoff: 1 });

    function setSettings(s) {
      const before = cfg.pointer;
      cfg = merge(DEFAULTS, s || {});
      fx.p = fy.p = cfg;
      // a new pointer source must not inherit the old one's reference point (cursor would jump)
      if (cfg.pointer !== before) { st.p.present = false; st.p.press = null; st.p.prevIn = null; st.cursorPresent = false; }
    }

    function syncCursor(x, y) { if (Number.isFinite(x) && Number.isFinite(y)) st.hint = { x, y }; }

    function pickHands(hands) {
      const feats = hands.map((h) => features(h.landmarks, h.label, cfg));
      let cur = null, other = null;
      if (cfg.cursorHand === 'any') {
        const sorted = feats.slice().sort((a, b) => b.palm.x - a.palm.x);
        cur = sorted[0] || null; other = sorted[1] || null;
        if (cur && other && cur.side === 'left' && other.side === 'right') [cur, other] = [other, cur];
      } else {
        cur = feats.find((f) => f.side === cfg.cursorHand) || null;
        other = feats.find((f) => f !== cur && f.side !== cfg.cursorHand) || null;
        // Two hands but both labelled the same: the one on the preferred side of the frame drives.
        if (!cur && feats.length === 2 && feats[0].side === feats[1].side) {
          const s = feats.slice().sort((a, b) => b.palm.x - a.palm.x);
          [cur, other] = cfg.cursorHand === 'right' ? [s[0], s[1]] : [s[1], s[0]];
        }
      }
      return { cur, other, feats };
    }

    function zoneMap(p) {
      const z = cfg.zone;
      return {
        x: Math.min(1, Math.max(0, (p.x - z.x0) / Math.max(0.05, z.x1 - z.x0))),
        y: Math.min(1, Math.max(0, (p.y - z.y0) / Math.max(0.05, z.y1 - z.y0))),
      };
    }

    function pushMove(ev, t) {
      const c = st.cursor;
      const last = st.lastSent;
      if (!last || Math.abs(last.x - c.x) > 1e-4 || Math.abs(last.y - c.y) > 1e-4) {
        ev.push({ t: 'move', x: +c.x.toFixed(5), y: +c.y.toFixed(5) });
        st.lastSent = { x: c.x, y: c.y };
      }
      st.history.push({ t, x: c.x, y: c.y });
      while (st.history.length && t - st.history[0].t > 600) st.history.shift();
    }

    function cursorAt(t) {
      for (let i = st.history.length - 1; i >= 0; i--) if (st.history[i].t <= t) return st.history[i];
      return st.history[0] || st.cursor;
    }

    function release(ev) {
      if (st.pressed) { ev.push({ t: 'up', b: st.pressed }); st.pressed = null; st.dragging = false; }
    }

    // Updates st.cursor from the filtered palm target according to the pointer mode.
    function steer(target, raw, dtMs, follow) {
      const c = st.cursor;
      if (cfg.pointerMode === 'absolute') {
        if (follow) { c.x = target.x; c.y = target.y; }
      } else {
        const prev = st.lastTarget || target;
        const dx = target.x - prev.x, dy = target.y - prev.y;
        const speed = Math.hypot(dx, dy) / Math.max(0.001, dtMs / 1000);
        if (follow) {
          if (cfg.pointerMode === 'relative') {
            const g = cfg.relGain * (1 + cfg.relAccel * Math.min(3, speed));
            c.x += dx * g; c.y += dy * g;
          } else {
            const g = Math.min(1, Math.max(cfg.adaptiveMinGain, speed / cfg.adaptiveVRef));
            c.x += dx * g; c.y += dy * g;
            const k = speed > cfg.adaptiveVRef ? 0.25 : 0.02 * g; // catch up with the absolute target
            c.x += (target.x - c.x) * k; c.y += (target.y - c.y) * k;
            if (target.x <= 0 || target.x >= 1) c.x = target.x; // edges stay reachable
            if (target.y <= 0 || target.y >= 1) c.y = target.y;
          }
        }
        c.x = Math.min(1, Math.max(0, c.x)); c.y = Math.min(1, Math.max(0, c.y));
      }
      st.lastTarget = target;
    }

    function doScroll(h, t, ev) {
      st.mode = 'scroll';
      const sp = { x: sfx.filter(h.palm.x, t), y: sfy.filter(h.palm.y, t) };
      if (st.scrollPrev) {
        const dy = (sp.y - st.scrollPrev.y) / h.scale, dx = (sp.x - st.scrollPrev.x) / h.scale;
        const sign = cfg.invertScroll ? -1 : 1;
        if (Math.abs(dy) > 0.004) st.scrollAcc.y += -dy * 900 * cfg.scrollSpeed * sign;
        if (Math.abs(dx) > 0.004) st.scrollAcc.x += dx * 900 * cfg.scrollSpeed * sign;
        const out = { t: 'wheel', dy: 0, dx: 0 };
        if (Math.abs(st.scrollAcc.y) >= 30) { out.dy = Math.round(st.scrollAcc.y); st.scrollAcc.y = 0; }
        if (Math.abs(st.scrollAcc.x) >= 30 && Math.abs(out.dy) < 60) { out.dx = Math.round(st.scrollAcc.x); st.scrollAcc.x = 0; }
        if (out.dy || out.dx) ev.push(out);
      }
      st.scrollPrev = sp;
    }

    function doDwell(t, ev) {
      if (!cfg.dwellClick) return;
      const dw = st.dwell, c = st.cursor;
      if (!dw.anchor || Math.hypot(c.x - dw.anchor.x, c.y - dw.anchor.y) > cfg.dwellRadius * (dw.armed ? 1 : 2.5)) {
        dw.anchor = { x: c.x, y: c.y }; dw.since = t; dw.armed = true;
      } else if (dw.armed && t - dw.since >= cfg.dwellMs) {
        ev.push({ t: 'down', b: 'left' }, { t: 'up', b: 'left' });
        dw.armed = false;
        st.gesture = 'dwell click';
      }
    }

    function updateCursorHand(h, t, dtMs, ev) {
      if (!h) {
        if (st.cursorPresent) { release(ev); st.cursorPresent = false; st.mode = 'idle'; }
        st.pinchIdx = st.pinchMid = false;
        return;
      }
      if (!st.cursorPresent) {
        st.cursorPresent = true; st.cursorSeen = t; st.lastTarget = null; st.scrollPrev = null;
        fx.reset(); fy.reset(); sfx.reset(); sfy.reset();
        if (st.hint && cfg.pointerMode !== 'absolute') st.cursor = { ...st.hint };
      }
      const z = zoneMap(h.palm);
      const target = { x: fx.filter(z.x, t), y: fy.filter(z.y, t) };
      if (t - st.cursorSeen < cfg.enterGraceMs) { st.lastTarget = target; st.mode = 'enter'; return; }

      // pinch state with hysteresis; index wins over middle
      const wasIdx = st.pinchIdx, wasMid = st.pinchMid;
      st.pinchIdx = wasIdx ? h.pinchIdx < cfg.pinchOff : h.pinchIdx < cfg.pinchOn;
      st.pinchMid = !st.pinchIdx && cfg.rightClick && (wasMid ? h.pinchMid < cfg.pinchOff : h.pinchMid < cfg.pinchOn && h.pinchIdx > cfg.pinchOff);
      const want = st.pinchIdx ? 'left' : st.pinchMid ? 'right' : null;

      if (st.pressed && want !== st.pressed) {
        release(ev);
        st.freezeUntil = t + cfg.releaseFreezeMs;
      }
      if (want && !st.pressed) {
        const at = cursorAt(t - cfg.clickLookbackMs);
        st.cursor = { x: at.x, y: at.y };
        st.lastSent = null;
        pushMove(ev, t);
        ev.push({ t: 'down', b: want });
        st.pressed = want; st.pressT = t; st.pressTarget = target; st.dragging = false;
        st.mode = want === 'left' ? 'click' : 'rightclick';
        st.lastTarget = target;
        return;
      }
      if (st.pressed) {
        const moved = Math.hypot(target.x - st.pressTarget.x, target.y - st.pressTarget.y);
        if (!st.dragging && (moved > cfg.dragMoveThresh || (t - st.pressT > cfg.clickFreezeMs && moved > cfg.dragMoveThresh / 3))) st.dragging = true;
        st.mode = st.dragging ? 'drag' : st.mode;
        steer(target, h, dtMs, st.dragging);
        if (st.dragging) pushMove(ev, t);
        return;
      }

      if (h.pose === 'fist') { st.mode = 'clutch'; st.lastTarget = target; st.scrollPrev = null; return; }

      if (cfg.scrollEnabled && h.pose === 'two') { doScroll(h, t, ev); st.lastTarget = target; return; }
      st.scrollPrev = null; st.scrollAcc = { x: 0, y: 0 };

      st.mode = 'move';
      steer(target, h, dtMs, t >= st.freezeUntil);
      pushMove(ev, t);

      doDwell(t, ev);
    }

    // ---- relative pointers: 'index' (fingertip trackpad) and 'head' (nose) ----
    function pressSignal(h, fromFace, t) {
      const p = st.p;
      let down = false;
      if (h && cfg.pointer === 'index' && cfg.indexClick === 'thumb') {
        // A thumb that is already tucked when the finger appears (natural pointing) must lift once
        // before it can click, so resting the thumb never holds the button.
        if (!h.fingers.index) { p.thumbArmed = false; p.pinch = false; }
        else if (p.pinch) p.pinch = h.thumbPress < cfg.thumbOff;
        else {
          if (h.thumbPress > cfg.thumbOff) p.thumbArmed = true;
          p.pinch = p.thumbArmed && h.thumbPress < cfg.thumbOn;
        }
        down = p.pinch;
      } else if (h && cfg.pointer === 'two') {
        // a click needs the thumb to come in from away: opening a fist with the thumb still on the
        // fingertips must not click
        const v = h.pinch2;
        if (h.pose === 'fist') { p.thumbArmed = false; p.pinch = false; p.pinchN = 0; }
        else if (v > cfg.tfNear) p.thumbArmed = true;
        if (p.pinch) {
          // Let go past the off threshold, or (2 frames) once the thumb opened tfRelease from its tightest
          // point: a quick double tap barely opens (real clip: 0.13 → 0.57 → 0.11), so a fixed threshold
          // merged both taps into one long press.
          p.pMin = Math.min(p.pMin, v);
          p.relN = v > p.pMin + cfg.tfRelease ? p.relN + 1 : 0;
          if (v > cfg.tfPinchOff || p.relN >= 2) { p.pinch = false; p.pMax = v; p.relT = t || 0; p.relN = 0; }
        } else {
          p.pMax = Math.max(p.pMax || 0, v);
          // right after a let-go, closing again by tfRelease counts even above the on threshold
          const reclose = p.relT && t - p.relT < cfg.dblWindowMs && v < p.pMax - cfg.tfRelease && v < cfg.tfPinchOff;
          p.pinchN = p.thumbArmed && (v < cfg.tfPinchOn || reclose) ? p.pinchN + 1 : 0;
          if (p.pinchN >= 2) { p.pinch = true; p.pMin = v; p.pinchN = 0; p.relN = 0; }
        }
        down = p.pinch;
      } else if (h) {
        p.pinch = p.pinch ? h.pinchIdx < cfg.pinchOff : h.pinchIdx < cfg.pinchOn;
        down = p.pinch;
      } else { p.pinch = false; p.pinchN = 0; p.relN = 0; }
      return down || !!fromFace;
    }

    function clickAt(pos, b, ev, t) {
      st.cursor = { x: pos.x, y: pos.y }; st.lastSent = null; pushMove(ev, t);
      ev.push({ t: 'down', b }, { t: 'up', b });
    }

    // Touchpad semantics: nothing is sent on press. Release = click at the pre-press position,
    // pointer travel while pressed = drag (however long the hold), held still past longPressMs then
    // released = right click (the ring fills up to show it's armed).
    // inp: current pointer input; drag starts once it travels dragUnits hand/face sizes from the press.
    function runPress(pressing, t, ev, inp, dragUnits, landAt) {
      const p = st.p;
      if (pressing && !p.press) {
        let at = landAt || cursorAt(t - cfg.clickLookbackMs);
        const lc = p.lastClick;
        // Second tap soon after a click = double click NOW, on the first click's spot. Waiting for the
        // release made it miss Windows' double-click time; the agent ('dbl') adds one click if the first
        // is still inside that time, or a full pair if it isn't, so it always opens.
        if (cfg.dblInstant && lc && t - lc.t < cfg.dblWindowMs && Math.hypot(at.x - lc.x, at.y - lc.y) < cfg.dblR) {
          st.cursor = { x: lc.x, y: lc.y }; st.lastSent = null; pushMove(ev, t);
          ev.push({ t: 'dbl' });
          p.press = { t, pos: { x: lc.x, y: lc.y }, in0: inp, unit: p.scale, drag: false, long: false, done: true };
          p.virt = { x: lc.x, y: lc.y };
          p.lastClick = null; st.lastClickT = 0;
          st.gesture = 'double click'; st.mode = 'dbl';
          return true;
        }
        if (lc && t - lc.t < cfg.dblAssistMs && Math.hypot(at.x - lc.x, at.y - lc.y) < cfg.dblAssistR) at = lc;
        p.press = { t, pos: { x: at.x, y: at.y }, in0: inp, unit: p.scale, drag: false, long: false };
        p.virt = { x: at.x, y: at.y };
        st.cursor = { x: at.x, y: at.y };
        st.mode = 'press';
        return true;
      }
      if (!p.press) return false;
      const pr = p.press;
      if (!pressing) {
        if (pr.done) { /* double click already sent on the press */ }
        else if (pr.drag) { release(ev); st.gesture = 'drag'; }
        else if (pr.long) { clickAt(pr.pos, 'right', ev, t); st.gesture = 'long press → right click'; }
        else {
          clickAt(pr.pos, 'left', ev, t);
          st.gesture = st.lastClickT && t - st.lastClickT < 500 ? 'double click' : 'click';
          st.lastClickT = t;
          p.lastClick = { t, x: pr.pos.x, y: pr.pos.y };
        }
        p.virt = { ...st.cursor };
        p.press = null;
        st.freezeUntil = t + cfg.releaseFreezeMs;
        st.mode = 'move';
        return true;
      }
      if (pr.done) { st.mode = 'dbl'; return true; }
      if (pr.drag) { st.cursor = { ...p.virt }; pushMove(ev, t); st.mode = 'drag'; return true; }
      const moved = Math.hypot(inp.x - pr.in0.x, inp.y - pr.in0.y) / pr.unit;
      if (moved > dragUnits) {
        pr.drag = true; pr.long = false;
        st.cursor = { ...pr.pos }; st.lastSent = null; pushMove(ev, t);
        ev.push({ t: 'down', b: 'left' }); st.pressed = 'left'; st.dragging = true;
        st.cursor = { ...p.virt }; pushMove(ev, t);
        st.mode = 'drag';
      } else if (cfg.longPressRight && t - pr.t >= cfg.longPressMs) {
        pr.long = true;
        st.mode = 'rightclick';
      } else st.mode = 'press';
      return true;
    }

    function enterPointer(t) {
      const p = st.p;
      p.present = true; p.seen = t; p.prevIn = null; p.scale = 0; p.thumbArmed = false; p.pinch = false; p.mid = false;
      p.near = false; p.nearT = 0; p.pinchN = 0; p.openSince = 0; p.scrolling = false;
      p.pMin = 9; p.pMax = 0; p.relT = 0; p.relN = 0; p.anchor = null; p.stillT = t; p.jumps = []; p.noise = 0; p.vel = 0;
      fx.reset(); fy.reset(); hfx.reset(); hfy.reset(); sfx.reset(); sfy.reset(); st.scrollPrev = null;
      if (st.hint) st.cursor = { ...st.hint };
      p.virt = { ...st.cursor };
    }

    function leavePointer(ev) {
      const p = st.p;
      if (p.press && p.press.drag) release(ev);
      p.press = null; p.present = false; p.prevIn = null; p.pinch = false;
      st.mode = 'idle';
    }

    // moves the virtual pointer by an input delta measured in hand/face sizes
    function nudge(dx, dy, dtMs, slow, fast, v1, v2, speedMul, vIn) {
      const v = vIn !== undefined ? vIn : Math.hypot(dx, dy) / Math.max(0.001, dtMs / 1000);
      const g = accel(v, slow, fast, v1, v2) * speedMul;
      const p = st.p;
      p.virt.x = Math.min(1, Math.max(0, p.virt.x + dx * g));
      p.virt.y = Math.min(1, Math.max(0, p.virt.y + dy * g * cfg.screenAspect));
    }

    function updateIndexPointer(h, t, dtMs, ev) {
      const p = st.p;
      if (!h) { if (p.present) leavePointer(ev); return; }
      if (!p.present) enterPointer(t);
      p.scale = p.scale ? p.scale * 0.85 + h.scale * 0.15 : h.scale;
      // Thumb style steers with the fingertip. Pinching bends the index, so pinch style steers with
      // the index knuckle, which stays put while the fingers close.
      const pinchStyle = cfg.indexClick === 'pinch';
      const src = pinchStyle ? h.pts[5] : h.tip;
      const inp = { x: fx.filter(src.x * cfg.camAspect, t), y: fy.filter(src.y, t) };
      if (t - p.seen < cfg.enterGraceMs) { p.prevIn = inp; st.mode = 'enter'; return; }

      const pointing = pinchStyle ? h.pose !== 'fist' && h.nExt > 0 || p.pinch : h.fingers.index;
      if (pointing && p.prevIn && t >= st.freezeUntil) nudge((inp.x - p.prevIn.x) / p.scale, (inp.y - p.prevIn.y) / p.scale, dtMs, cfg.tpSlow, cfg.tpFast, cfg.tpV1, cfg.tpV2, cfg.indexSpeed);
      p.prevIn = pointing ? inp : null;

      // right click by thumb+middle pinch (pinch click style only; a pointing hand has the middle curled)
      const wasMid = p.mid;
      p.mid = cfg.rightClick && cfg.indexClick === 'pinch' && (wasMid ? h.pinchMid < cfg.pinchOff : h.pinchMid < cfg.pinchOn && h.pinchIdx > cfg.pinchOff);
      if (p.mid && !wasMid && !p.press) { clickAt(cursorAt(t - cfg.clickLookbackMs), 'right', ev, t); st.gesture = 'right click'; st.mode = 'rightclick'; return; }

      // curling the finger (e.g. closing a fist) cancels a pending tap instead of clicking
      if (!pointing && p.press) { if (p.press.drag) release(ev); p.press = null; }
      if (pointing && runPress(pressSignal(h), t, ev, inp, cfg.dragHand)) return;
      if (!pointing) {
        pressSignal(h);
        if (st.mode === 'move') { const back = cursorAt(t - 120); st.cursor = { x: back.x, y: back.y }; p.virt = { ...st.cursor }; st.lastSent = null; pushMove(ev, t); }
        if (cfg.scrollEnabled && h.pose === 'two') { doScroll(h, t, ev); return; }
        st.mode = h.pose === 'fist' ? 'clutch' : 'lift'; st.scrollPrev = null; return;
      }
      if (cfg.scrollEnabled && h.pose === 'two') { doScroll(h, t, ev); p.virt = { ...st.cursor }; return; }
      st.scrollPrev = null; st.scrollAcc = { x: 0, y: 0 };
      st.mode = 'move';
      st.cursor = { ...p.virt };
      pushMove(ev, t);
      doDwell(t, ev);
    }

    // Two fingers up, steered by the knuckles. Fist = lift (cursor stays), open hand held = scroll.
    // clk: the hand whose thumb clicks (this hand, or the other one when clickHand = 'other').
    function updateTwoPointer(h, t, dtMs, ev, clk) {
      const p = st.p;
      if (!h) { if (p.present) leavePointer(ev); return; }
      if (!p.present) enterPointer(t);
      p.scale = p.scale ? p.scale * 0.85 + h.scale * 0.15 : h.scale;
      const entering = t - p.seen < cfg.enterGraceMs;
      const up = h.fingers.index || h.fingers.middle;
      const open = h.pose === 'open';
      const bimanual = clk !== h;
      const pressing = !entering && pressSignal(clk, false, t);
      // a palm-style pinch (other fingers up) can read as an open hand: once pinched it still points.
      // Clicking with the other hand leaves this hand free to point with any relaxed pose.
      const pointing = h.pose !== 'fist' && (p.pinch || !!p.press || (up && !open) || (bimanual && open && !p.scrolling));
      // back from a lift/clutch at a new spot: restart the filter there, or it would glide over
      if (pointing && !p.prevIn && !entering) { fx.reset(); fy.reset(); }
      const inp = { x: fx.filter(h.knuck.x * cfg.camAspect, t), y: fy.filter(h.knuck.y, t) };
      if (entering) { p.prevIn = inp; p.anchor = { ...inp }; p.stillT = t; st.mode = 'enter'; return; }

      // approach lock: the thumb closing in damps the cursor and pins where the click will land
      const wasNear = p.near;
      p.near = pointing && !!clk && (p.pinch || clk.pinch2 < (wasNear ? cfg.tfNear + 0.08 : cfg.tfNear));
      if (p.near && !wasNear) p.nearT = t;

      // Stillness lock (dead zone that follows the hand): knuckle travel inside tfHoldR of the anchor
      // is tracking noise or tremor and never reaches the cursor; past it, only the excess moves it, so
      // slow deliberate moves stay 1:1 instead of being eaten by a speed threshold. Once the hand has
      // rested on a target the radius grows (sticky), so aiming and clicking don't drift off.
      if (!pointing || !p.prevIn || !p.anchor || t < st.freezeUntil) { p.anchor = { ...inp }; if (!pointing) p.stillT = t; }
      else {
        const dx = (inp.x - p.anchor.x) / p.scale, dy = (inp.y - p.anchor.y) / p.scale;
        const r = Math.hypot(dx, dy);
        // tracking noise = a low percentile of recent frame-to-frame jumps (the still moments)
        p.jumps.push(Math.hypot(inp.x - p.prevIn.x, inp.y - p.prevIn.y) / p.scale);
        if (p.jumps.length > 90) p.jumps.shift();
        if (p.jumps.length >= 10) { const j = p.jumps.slice().sort((a, b) => a - b); p.noise = j[Math.floor(j.length * 0.2)]; }
        const R0 = Math.min(cfg.tfHoldMax, Math.max(cfg.tfHoldR, cfg.tfNoiseK * p.noise));
        const settled = t - p.stillT >= cfg.tfSettleMs;
        const R = R0 * (settled ? cfg.tfSettleMul : 1) * (p.near && !p.press ? 1.5 : 1);
        let mx = 0, my = 0;
        if (r > R) {
          const k = (r - R) / r; mx = dx * k; my = dy * k;
          p.anchor.x += mx * p.scale; p.anchor.y += my * p.scale;
        }
        // the acceleration curve reads a smoothed speed, so a noisy frame can't fling the cursor
        const vNow = Math.hypot(mx, my) / Math.max(0.001, dtMs / 1000);
        p.vel = p.vel * 0.55 + vNow * 0.45;
        if (r > R) {
          const damp = p.near && !p.press ? cfg.tfNearDamp : 1;
          nudge(mx, my, dtMs, cfg.tfSlow * damp, cfg.tfFast * damp, cfg.tfV1, cfg.tfV2, cfg.twoSpeed, p.vel);
          if (vNow > R0 * 2) p.stillT = t;
        }
      }
      p.prevIn = pointing ? inp : null;

      if (!pointing && p.press) { if (p.press.drag) release(ev); p.press = null; }
      const landAt = p.near ? cursorAt(Math.max(p.nearT - 60, t - cfg.tfLookMs)) : null;
      if (pointing && runPress(pressing, t, ev, inp, cfg.tfDrag, landAt)) return;
      if (!pointing) {
        // scroll = open hand held still for a moment ("grab the page"), then moved up/down.
        // A hand that opens while moving (relaxing, repositioning) never scrolls.
        if (open && cfg.scrollEnabled && !bimanual) {
          if (!p.openSince || (!p.scrolling && d2(h.palm, p.openAt) / h.scale > 0.12)) { p.openSince = t; p.openAt = { ...h.palm }; }
          if (p.scrolling || t - p.openSince >= cfg.tfScrollHoldMs) { p.scrolling = true; doScroll(h, t, ev); return; }
          st.mode = 'grab'; st.scrollPrev = null; return;
        }
        p.openSince = 0; p.scrolling = false;
        st.mode = h.pose === 'fist' ? 'clutch' : 'lift'; st.scrollPrev = null; return;
      }
      p.openSince = 0; p.scrolling = false; st.scrollPrev = null; st.scrollAcc = { x: 0, y: 0 };
      st.mode = p.near ? 'aim' : 'move';
      st.cursor = { ...p.virt };
      pushMove(ev, t);
      doDwell(t, ev);
    }

    function faceGestures(f, ev, local, armed) {
      const fs = st.face, k = cfg.faceSize || 1;
      const thr = { mouth: 0.35 * k, smile: 0.55 * k, brows: 0.5 * k };
      const rose = {};
      for (const name of ['mouth', 'smile', 'brows']) {
        const v = f ? f[name] : 0;
        const on = fs[name] ? v > thr[name] * 0.6 : v > thr[name];
        fs.n[name] = on === fs[name] ? 0 : fs.n[name] + 1;
        if (fs.n[name] >= 2) { fs[name] = on; fs.n[name] = 0; if (on) rose[name] = true; }
      }
      const br = cfg.actions && cfg.actions.browRaise;
      if (rose.brows && br && br !== 'none') {
        if (br === 'arm') local.push({ t: 'toggleArm' });
        else if (armed) pushAction(ev, br);
        st.gesture = 'brows';
      }
      return rose;
    }

    function updateHeadPointer(f, h, t, dtMs, ev, rose) {
      const p = st.p;
      if (!f) { if (p.present) leavePointer(ev); return; }
      if (!p.present) enterPointer(t);
      p.scale = p.scale ? p.scale * 0.9 + f.fw * 0.1 : f.fw;
      const inp = { x: hfx.filter(f.nose.x * cfg.camAspect, t), y: hfy.filter(f.nose.y, t) };
      if (t - p.seen < cfg.enterGraceMs) { p.prevIn = inp; st.mode = 'enter'; return; }
      if (p.prevIn && t >= st.freezeUntil) nudge((inp.x - p.prevIn.x) / p.scale, (inp.y - p.prevIn.y) / p.scale, dtMs, cfg.hdSlow, cfg.hdFast, cfg.hdV1, cfg.hdV2, cfg.headSpeed);
      p.prevIn = inp;

      const faceOn = cfg.faceClicks;
      if (faceOn && rose.smile && !p.press) { clickAt(cursorAt(t - cfg.clickLookbackMs), 'right', ev, t); st.gesture = 'smile → right click'; return; }
      const wasMid = p.mid;
      p.mid = !!h && cfg.rightClick && (wasMid ? h.pinchMid < cfg.pinchOff : h.pinchMid < cfg.pinchOn && h.pinchIdx > cfg.pinchOff);
      if (p.mid && !wasMid && !p.press) { clickAt(cursorAt(t - cfg.clickLookbackMs), 'right', ev, t); st.gesture = 'right click'; return; }

      if (runPress(pressSignal(h, faceOn && st.face.mouth), t, ev, inp, cfg.dragFace)) return;
      if (h && cfg.scrollEnabled && h.pose === 'two') { doScroll(h, t, ev); return; }
      st.scrollPrev = null; st.scrollAcc = { x: 0, y: 0 };
      st.mode = 'move';
      st.cursor = { ...p.virt };
      pushMove(ev, t);
      doDwell(t, ev);
    }

    // named actions, plus mouse clicks at the cursor (so a held 👍 can be a double click)
    function pushAction(ev, name) {
      if (name === 'dblclick') ev.push({ t: 'dbl' });
      else if (name === 'rightclick') ev.push({ t: 'down', b: 'right' }, { t: 'up', b: 'right' });
      else ev.push({ t: 'action', name });
    }

    function updateOtherHand(h, t, ev) {
      const o = st.other;
      if (!h) { o.present = false; o.hist = []; o.holdPose = null; o.pinch = false; o.knobY = null; return; }
      if (!o.present) { o.present = true; o.seen = t; o.hist = []; }
      if (t - o.seen < cfg.enterGraceMs) return;
      const act = cfg.actions || {};

      // pinch knob (volume / zoom / scroll)
      o.pinch = o.pinch ? h.pinchIdx < cfg.pinchOff : h.pinchIdx < cfg.pinchOn;
      if (o.pinch && act.otherPinch && act.otherPinch !== 'none') {
        if (o.knobY === null) o.knobY = h.palm.y;
        const steps = Math.trunc((o.knobY - h.palm.y) / cfg.knobStep);
        if (steps !== 0) {
          o.knobY -= steps * cfg.knobStep;
          for (let i = 0; i < Math.min(5, Math.abs(steps)); i++) {
            const up = steps > 0;
            if (act.otherPinch === 'volume') ev.push({ t: 'action', name: up ? 'vol_up' : 'vol_down' });
            else if (act.otherPinch === 'zoom') ev.push({ t: 'action', name: up ? 'zoom_in' : 'zoom_out' });
            else if (act.otherPinch === 'scroll') ev.push({ t: 'wheel', dy: up ? 120 : -120 });
          }
          st.gesture = 'knob ' + act.otherPinch + (steps > 0 ? ' +' : ' −');
        }
        o.hist = [];
        return;
      }
      o.knobY = null;

      // swipes with an open hand
      if (cfg.swipes && h.pose === 'open' && t >= o.cooldownUntil) {
        o.hist.push({ t, x: h.palm.x, y: h.palm.y });
        while (o.hist.length && t - o.hist[0].t > cfg.swipeMs) o.hist.shift();
        const a = o.hist[0], b = o.hist[o.hist.length - 1];
        if (a && b !== a) {
          const dx = b.x - a.x, dy = b.y - a.y;
          let dir = null;
          if (Math.abs(dx) > cfg.swipeDist && Math.abs(dx) > 2 * Math.abs(dy)) dir = dx > 0 ? 'swipeRight' : 'swipeLeft';
          else if (Math.abs(dy) > cfg.swipeDist * 0.8 && Math.abs(dy) > 2 * Math.abs(dx)) dir = dy > 0 ? 'swipeDown' : 'swipeUp';
          if (dir) {
            if (act[dir] && act[dir] !== 'none') pushAction(ev, act[dir]);
            st.gesture = dir;
            o.cooldownUntil = t + cfg.swipeCooldownMs;
            o.hist = [];
          }
        }
      } else if (h.pose !== 'open') o.hist = [];

      // held poses
      const holdable = h.pose === 'thumbsUp' ? 'thumbsUp' : h.pose === 'two' ? 'peace' : null;
      if (holdable !== o.holdPose) { o.holdPose = holdable; o.holdSince = t; o.holdFired = false; }
      else if (holdable && !o.holdFired && t - o.holdSince >= cfg.holdMs) {
        o.holdFired = true;
        if (act[holdable] && act[holdable] !== 'none') pushAction(ev, act[holdable]);
        st.gesture = holdable;
      }
    }

    let tPrev = null;
    function update(hands, tMs, opts) {
      const armed = !opts || opts.armed !== false;
      const face = cfg.pointer === 'head' ? faceFeatures(opts && opts.face) : null;
      const dtMs = tPrev === null ? 33 : Math.max(1, tMs - tPrev);
      tPrev = tMs;
      const ev = [], local = [];
      let { cur, other, feats } = pickHands(hands || []);
      // head pointer: a single resting hand of either side is the clicking hand
      if (cfg.pointer === 'head' && !cur && other && feats.length === 1) { cur = other; other = null; }

      // explicit arm/disarm: both hands open and held still (a swipe moves, so it never counts)
      const palms = feats.map((f) => f.palm);
      const still = st.arm.prev && palms.length === 2 && st.arm.prev.length === 2 &&
        palms.every((p, i) => Math.hypot(p.x - st.arm.prev[i].x, p.y - st.arm.prev[i].y) < 0.012 * Math.max(1, dtMs / 33));
      st.arm.prev = palms;
      if (cfg.armGesture && feats.length === 2 && feats.every((f) => f.pose === 'open') && still) {
        if (!st.arm.since) st.arm.since = tMs;
        if (!st.arm.fired && tMs - st.arm.since >= cfg.armHoldMs) { st.arm.fired = true; local.push({ t: 'toggleArm' }); }
      } else if (!(feats.length === 2 && feats.every((f) => f.pose === 'open'))) { st.arm.since = 0; st.arm.fired = false; }
      else if (!still) st.arm.since = 0;
      const armHolding = st.arm.since > 0 && tMs - st.arm.since > 300;

      const rose = face || cfg.pointer === 'head' ? faceGestures(face, ev, local, armed) : {};
      if (!armed) {
        release(ev);
        if (st.p.present) { st.p.press = null; st.p.present = false; }
        st.cursorPresent = false; st.other.present = false; st.mode = 'paused';
      } else {
        // bimanual: the other hand only clicks (its swipes/knob would fire while it pinches)
        const otherClicks = cfg.pointer === 'two' && cfg.clickHand === 'other';
        if (cfg.pointer === 'two') updateTwoPointer(cur, tMs, dtMs, ev, otherClicks ? other : cur);
        else if (cfg.pointer === 'index') updateIndexPointer(cur, tMs, dtMs, ev);
        else if (cfg.pointer === 'head') updateHeadPointer(face, cur, tMs, dtMs, ev, rose);
        else updateCursorHand(cur, tMs, dtMs, ev);
        updateOtherHand(otherClicks ? null : other, tMs, ev);
      }
      if (armHolding) st.mode = 'arm-hold';
      return {
        events: ev,
        local,
        cursor: { ...st.cursor },
        mode: st.mode,
        gesture: st.gesture,
        armProgress: armHolding && !st.arm.fired ? Math.min(1, (tMs - st.arm.since) / cfg.armHoldMs) : 0,
        cursorHand: cur ? { pose: cur.pose, side: cur.side, pinch: +(cfg.pointer === 'two' ? cur.pinch2 : cur.pinchIdx).toFixed(3), thumb: +cur.thumbPress.toFixed(3), palm: cur.palm, knuck: cur.knuck, tip: cur.tip, pts: cur.pts } : null,
        pointer: cfg.pointer,
        press: st.p.press ? { progress: st.p.press.drag || st.p.press.long ? 1 : Math.min(1, (tMs - st.p.press.t) / cfg.longPressMs), drag: st.p.press.drag } : null,
        thumbReady: st.p.thumbArmed,
        near: st.p.near,
        face: face ? { nose: face.nose, fw: face.fw, mouth: +face.mouth.toFixed(2), smile: +face.smile.toFixed(2), brows: +face.brows.toFixed(2) } : null,
        otherHand: other ? { pose: other.pose, side: other.side, pinch: +other.pinch2.toFixed(3), palm: other.palm, pts: other.pts } : null,
        hands: feats.length,
      };
    }

    function reset() {
      const ev = [];
      release(ev);
      st.p.press = null; st.p.present = false;
      st.cursorPresent = false; st.other.present = false;
      return ev;
    }

    return { update, setSettings, syncCursor, reset, get settings() { return cfg; } };
  }

  return { createEngine, DEFAULTS, features, faceFeatures, accel, OneEuro, merge };
});
