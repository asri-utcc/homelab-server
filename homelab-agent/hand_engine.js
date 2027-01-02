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
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HandEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULTS = {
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
    let pose = 'other';
    if (nExt === 0 && thumbOut && pts[4].y < pts[5].y - 0.45 * scale) pose = 'thumbsUp';
    else if (nExt === 0) pose = 'fist';
    else if (fingers.index && fingers.middle && !fingers.ring && !fingers.pinky) pose = 'two';
    else if (nExt >= 4) pose = 'open';
    else if (fingers.index && nExt === 1) pose = 'point';
    // MediaPipe Tasks labels the subject's real hand on un-mirrored frames (a mirrored input would swap it).
    let side = label === 'Right' ? 'right' : label === 'Left' ? 'left' : 'unknown';
    if (cfg.swapHandedness && side !== 'unknown') side = side === 'right' ? 'left' : 'right';
    return { pts, scale, palm, fingers, nExt, thumbOut, pinchIdx, pinchMid, pose, side };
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
    };

    function setSettings(s) {
      cfg = merge(DEFAULTS, s || {});
      fx.p = fy.p = cfg;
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

      if (cfg.scrollEnabled && h.pose === 'two') {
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
        st.lastTarget = target;
        return;
      }
      st.scrollPrev = null; st.scrollAcc = { x: 0, y: 0 };

      st.mode = 'move';
      steer(target, h, dtMs, t >= st.freezeUntil);
      pushMove(ev, t);

      if (cfg.dwellClick) {
        const dw = st.dwell, c = st.cursor;
        if (!dw.anchor || Math.hypot(c.x - dw.anchor.x, c.y - dw.anchor.y) > cfg.dwellRadius * (dw.armed ? 1 : 2.5)) {
          dw.anchor = { x: c.x, y: c.y }; dw.since = t; dw.armed = true;
        } else if (dw.armed && t - dw.since >= cfg.dwellMs) {
          ev.push({ t: 'down', b: 'left' }, { t: 'up', b: 'left' });
          dw.armed = false;
          st.gesture = 'dwell click';
        }
      }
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
            if (act[dir] && act[dir] !== 'none') ev.push({ t: 'action', name: act[dir] });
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
        if (act[holdable] && act[holdable] !== 'none') ev.push({ t: 'action', name: act[holdable] });
        st.gesture = holdable;
      }
    }

    let tPrev = null;
    function update(hands, tMs, opts) {
      const armed = !opts || opts.armed !== false;
      const dtMs = tPrev === null ? 33 : Math.max(1, tMs - tPrev);
      tPrev = tMs;
      const ev = [], local = [];
      const { cur, other, feats } = pickHands(hands || []);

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

      if (!armed) {
        release(ev);
        st.cursorPresent = false; st.other.present = false; st.mode = 'paused';
      } else {
        updateCursorHand(cur, tMs, dtMs, ev);
        updateOtherHand(other, tMs, ev);
      }
      if (armHolding) st.mode = 'arm-hold';
      return {
        events: ev,
        local,
        cursor: { ...st.cursor },
        mode: st.mode,
        gesture: st.gesture,
        armProgress: armHolding && !st.arm.fired ? Math.min(1, (tMs - st.arm.since) / cfg.armHoldMs) : 0,
        cursorHand: cur ? { pose: cur.pose, side: cur.side, pinch: +cur.pinchIdx.toFixed(3), palm: cur.palm, pts: cur.pts } : null,
        otherHand: other ? { pose: other.pose, side: other.side, palm: other.palm, pts: other.pts } : null,
        hands: feats.length,
      };
    }

    function reset() {
      const ev = [];
      release(ev);
      st.cursorPresent = false; st.other.present = false;
      return ev;
    }

    return { update, setSettings, syncCursor, reset, get settings() { return cfg; } };
  }

  return { createEngine, DEFAULTS, features, OneEuro, merge };
});
