// Run: node --test hand_engine.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEngine } = require('./hand_engine.js');

// Synthetic hand in the user's (mirrored) view, units of hand size; y grows downward.
// The synthetic frame is square (camAspect 1); real webcam frames use the default 4:3.
const BASE = [
  [0, 0], [-0.35, -0.2], [-0.55, -0.4], [-0.7, -0.6], [-0.85, -0.8],
  [-0.3, -0.95], [-0.33, -1.35], [-0.35, -1.6], [-0.37, -1.85],
  [0, -1.0], [0, -1.45], [0, -1.72], [0, -1.98],
  [0.25, -0.95], [0.27, -1.35], [0.28, -1.6], [0.29, -1.82],
  [0.48, -0.85], [0.52, -1.15], [0.54, -1.35], [0.56, -1.52],
];
const curl = (p, mcp, pip, dip, tip) => {
  const m = p[mcp];
  p[pip] = [m[0], m[1] - 0.2]; p[dip] = [m[0], m[1] + 0.05]; p[tip] = [m[0], m[1] + 0.25];
};
function pose(name) {
  const p = BASE.map((v) => v.slice());
  if (name === 'fist' || name === 'thumbsUp') {
    curl(p, 5, 6, 7, 8); curl(p, 9, 10, 11, 12); curl(p, 13, 14, 15, 16); curl(p, 17, 18, 19, 20);
    if (name === 'fist') { p[3] = [-0.3, -0.6]; p[4] = [-0.1, -0.7]; } else { p[3] = [-0.5, -1.1]; p[4] = [-0.5, -1.5]; }
  } else if (name === 'fistSweep') {
    // mid-way into a fist: fingers curled, but the index tip still past its knuckle and the thumb on it
    curl(p, 5, 6, 7, 8); curl(p, 9, 10, 11, 12); curl(p, 13, 14, 15, 16); curl(p, 17, 18, 19, 20);
    p[8] = [-0.3, -1.05]; p[4] = [-0.32, -1.08]; p[3] = [-0.5, -0.8];
  } else if (name === 'pinch') {
    p[4] = [-0.5, -1.2]; p[3] = [-0.6, -0.9]; p[6] = [-0.38, -1.3]; p[7] = [-0.42, -1.3]; p[8] = [-0.46, -1.24];
  } else if (name === 'midpinch') {
    p[4] = [-0.15, -1.3]; p[3] = [-0.5, -0.9]; p[12] = [-0.11, -1.33]; p[11] = [-0.05, -1.4];
  } else if (name === 'gun' || name === 'gunPress' || name === 'point') {
    // index straight up, middle/ring/little curled; thumb out sideways, pressed on the index, or tucked
    curl(p, 9, 10, 11, 12); curl(p, 13, 14, 15, 16); curl(p, 17, 18, 19, 20);
    if (name === 'gun') { p[3] = [-0.75, -0.8]; p[4] = [-1.0, -0.75]; }
    if (name === 'gunPress') { p[3] = [-0.55, -0.9]; p[4] = [-0.4, -1.15]; }
    else if (name === 'point') { p[3] = [-0.3, -0.55]; p[4] = [-0.02, -0.62]; }
  } else if (name === 'two' || name === 'twoNear' || name === 'twoPinch') {
    curl(p, 13, 14, 15, 16); curl(p, 17, 18, 19, 20); p[3] = [-0.3, -0.6]; p[4] = [-0.1, -0.7];
    // thumb comes up to the index tip; the fingertips bend toward it (knuckles stay put)
    if (name === 'twoNear') { p[3] = [-0.55, -0.9]; p[4] = [-0.45, -1.3]; p[8] = [-0.3, -1.75]; }
    if (name === 'twoPinch') { p[3] = [-0.55, -1.0]; p[4] = [-0.32, -1.55]; p[7] = [-0.3, -1.55]; p[8] = [-0.28, -1.62]; p[12] = [-0.05, -1.85]; }
  }
  return p;
}
// side: the user's real hand. MediaPipe Tasks labels raw (un-mirrored) frames with the real hand.
function hand(name, cx, cy, side = 'right', s = 0.12) {
  const landmarks = pose(name).map(([x, y]) => ({ x: 1 - (cx + x * s), y: cy + y * s, z: 0 }));
  return { landmarks, label: side === 'right' ? 'Right' : 'Left' };
}

function run(engine, frames, t0 = 0, dt = 33) {
  const all = []; const outs = [];
  frames.forEach((hands, i) => {
    const out = engine.update(hands, t0 + i * dt, { armed: true });
    all.push(...out.events); outs.push(out);
  });
  return { events: all, outs, tEnd: t0 + frames.length * dt };
}
const steady = (n, mk) => Array.from({ length: n }, (_, i) => mk(i));

test('open hand moves the cursor across the zone (absolute)', () => {
  const e = createEngine({ pointer: 'palm', pointerMode: 'absolute' });
  const { events } = run(e, steady(40, (i) => [hand('open', 0.3 + i * 0.01, 0.6)]));
  const moves = events.filter((v) => v.t === 'move');
  assert.ok(moves.length > 20);
  assert.ok(moves[moves.length - 1].x > moves[0].x + 0.3, 'cursor moved right with the hand');
  assert.ok(!events.some((v) => v.t === 'down'));
});

test('pinch = click at the pre-pinch position, no drag', () => {
  const e = createEngine({ pointer: 'palm', pointerMode: 'absolute' });
  const frames = [...steady(15, () => [hand('open', 0.5, 0.6)]), ...steady(4, () => [hand('pinch', 0.5, 0.6)]), ...steady(6, () => [hand('open', 0.5, 0.6)])];
  const { events } = run(e, frames);
  const btn = events.filter((v) => v.t === 'down' || v.t === 'up');
  assert.deepEqual(btn.map((v) => v.t + ':' + v.b), ['down:left', 'up:left']);
  const iDown = events.findIndex((v) => v.t === 'down');
  const iUp = events.findIndex((v) => v.t === 'up');
  assert.ok(!events.slice(iDown, iUp).some((v) => v.t === 'move'), 'cursor frozen during the click');
});

test('pinch held while moving = drag', () => {
  const e = createEngine({ pointer: 'palm', pointerMode: 'absolute' });
  const frames = [...steady(15, () => [hand('open', 0.4, 0.6)]), ...steady(20, (i) => [hand('pinch', 0.4 + i * 0.01, 0.6)]), [hand('open', 0.6, 0.6)]];
  const { events } = run(e, frames);
  const iDown = events.findIndex((v) => v.t === 'down');
  const iUp = events.findIndex((v) => v.t === 'up');
  assert.ok(iDown >= 0 && iUp > iDown);
  assert.ok(events.slice(iDown, iUp).filter((v) => v.t === 'move').length > 5, 'moves while button held');
});

test('thumb+middle pinch = right click', () => {
  const e = createEngine({ pointer: 'palm' });
  const frames = [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(4, () => [hand('midpinch', 0.5, 0.6)]), ...steady(3, () => [hand('open', 0.5, 0.6)])];
  const btn = run(e, frames).events.filter((v) => v.t === 'down' || v.t === 'up');
  assert.deepEqual(btn.map((v) => v.t + ':' + v.b), ['down:right', 'up:right']);
});

test('fist is a clutch: no clicks, no moves', () => {
  const e = createEngine({ pointer: 'palm', pointerMode: 'absolute' });
  run(e, steady(12, () => [hand('open', 0.5, 0.6)]));
  const { events } = run(e, steady(20, (i) => [hand('fist', 0.5 + i * 0.01, 0.6)]), 1000);
  assert.equal(events.length, 0);
});

test('two fingers moving up scrolls up (positive wheel)', () => {
  const e = createEngine({ pointer: 'palm' });
  run(e, steady(12, () => [hand('two', 0.5, 0.7)]));
  const { events } = run(e, steady(20, (i) => [hand('two', 0.5, 0.7 - i * 0.008)]), 1000);
  const wheel = events.filter((v) => v.t === 'wheel');
  assert.ok(wheel.length > 2, 'wheel events emitted');
  assert.ok(wheel.every((w) => w.dy > 0));
  assert.ok(!events.some((v) => v.t === 'move'));
});

test('other hand: swipe left = back, thumbs-up hold = playpause once', () => {
  const e = createEngine({ pointer: 'palm' });
  const R = () => hand('open', 0.65, 0.6, 'right');
  run(e, steady(12, () => [R(), hand('open', 0.35, 0.6, 'left')]));
  let r = run(e, steady(8, (i) => [R(), hand('open', 0.4 - i * 0.05, 0.6, 'left')]), 1000);
  assert.deepEqual(r.events.filter((v) => v.t === 'action').map((v) => v.name), ['back']);
  r = run(e, steady(40, () => [R(), hand('thumbsUp', 0.3, 0.6, 'left')]), 3000);
  assert.deepEqual(r.events.filter((v) => v.t === 'action').map((v) => v.name), ['playpause']);
});

test('other hand pinch knob raises volume', () => {
  const e = createEngine({ pointer: 'palm' });
  const R = () => hand('open', 0.65, 0.6, 'right');
  run(e, steady(12, () => [R(), hand('open', 0.3, 0.6, 'left')]));
  const r = run(e, steady(15, (i) => [R(), hand('pinch', 0.3, 0.6 - i * 0.01, 'left')]), 1000);
  const acts = r.events.filter((v) => v.t === 'action').map((v) => v.name);
  assert.ok(acts.length >= 2 && acts.every((a) => a === 'vol_up'), JSON.stringify(acts));
});

test('both open palms held = toggleArm, and no cursor events meanwhile', () => {
  const e = createEngine({ pointer: 'palm' });
  const r = run(e, steady(60, () => [hand('open', 0.65, 0.6, 'right'), hand('open', 0.35, 0.6, 'left')]));
  assert.equal(r.outs.flatMap((o) => o.local).filter((l) => l.t === 'toggleArm').length, 1);
  assert.equal(r.events.filter((v) => v.t !== 'move').length, 0, 'no clicks or actions');
});

test('disarming releases a held button', () => {
  const e = createEngine({ pointer: 'palm' });
  run(e, [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(3, () => [hand('pinch', 0.5, 0.6)])]);
  const out = e.update([hand('pinch', 0.5, 0.6)], 2000, { armed: false });
  assert.deepEqual(out.events, [{ t: 'up', b: 'left' }]);
});

test('hand leaving the frame mid-drag releases the button', () => {
  const e = createEngine({ pointer: 'palm' });
  run(e, [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(3, () => [hand('pinch', 0.5, 0.6)])]);
  const out = e.update([], 2000, { armed: true });
  assert.deepEqual(out.events, [{ t: 'up', b: 'left' }]);
});

test('relative mode starts from the real cursor position', () => {
  const e = createEngine({ pointer: 'palm', pointerMode: 'relative' });
  e.syncCursor(0.9, 0.1);
  const { events } = run(e, steady(15, () => [hand('open', 0.5, 0.6)]));
  const m = events.filter((v) => v.t === 'move').pop();
  assert.ok(Math.abs(m.x - 0.9) < 0.02 && Math.abs(m.y - 0.1) < 0.02, JSON.stringify(m));
});

test('closing a fist sweeps the thumb over the fingertips without clicking', () => {
  const e = createEngine({ pointer: 'palm' });
  const { events } = run(e, [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(6, () => [hand('fistSweep', 0.5, 0.6)]), ...steady(6, () => [hand('fist', 0.5, 0.6)])]);
  assert.equal(events.filter((v) => v.t === 'down').length, 0, JSON.stringify(events.filter((v) => v.t !== 'move')));
});

// ---------- v1.6 index trackpad ----------
const IDX = (o = {}) => createEngine({ pointer: 'index', camAspect: 1, ...o });
const btns = (events) => events.filter((v) => v.t === 'down' || v.t === 'up').map((v) => v.t + ':' + v.b);

test('index: fingertip moves the cursor relatively; fast moves travel further than slow ones', () => {
  const travel = (dt) => {
    const e = IDX();
    e.syncCursor(0.5, 0.5);
    const frames = [...steady(12, () => [hand('gun', 0.5, 0.6)]), ...steady(10, (i) => [hand('gun', 0.5 + (i + 1) * 0.006, 0.6)])];
    const { events } = run(e, frames, 0, dt);
    const m = events.filter((v) => v.t === 'move');
    return m[m.length - 1].x - 0.5;
  };
  const slow = travel(100), fast = travel(16);
  assert.ok(slow > 0.02, 'slow move still moves: ' + slow);
  assert.ok(fast > slow * 1.8, `acceleration: fast ${fast} vs slow ${slow}`);
});

test('index: small hand motion covers the screen (no arm sweep needed)', () => {
  const e = IDX();
  e.syncCursor(0.1, 0.5);
  const { events } = run(e, [...steady(12, () => [hand('gun', 0.5, 0.6)]), ...steady(8, (i) => [hand('gun', 0.5 + (i + 1) * 0.012, 0.6)])], 0, 33);
  const m = events.filter((v) => v.t === 'move').pop();
  assert.ok(m.x > 0.6, 'a ~0.1 frame-width flick crosses half the screen: ' + m.x);
});

test('index: thumb tap = one left click at the pre-press spot, nothing sent while pressed', () => {
  const e = IDX();
  const frames = [...steady(15, () => [hand('gun', 0.5, 0.6)]), ...steady(4, () => [hand('gunPress', 0.5, 0.6)]), ...steady(6, () => [hand('gun', 0.5, 0.6)])];
  const { events } = run(e, frames);
  assert.deepEqual(btns(events), ['down:left', 'up:left']);
});

test('index: pointing with the thumb already tucked never clicks until the thumb lifts once', () => {
  const e = IDX();
  let r = run(e, steady(40, () => [hand('point', 0.5, 0.6)]));
  assert.deepEqual(btns(r.events), []);
  r = run(e, [...steady(5, () => [hand('gun', 0.5, 0.6)]), ...steady(4, () => [hand('gunPress', 0.5, 0.6)]), ...steady(4, () => [hand('gun', 0.5, 0.6)])], 2000);
  assert.deepEqual(btns(r.events), ['down:left', 'up:left']);
});

test('index: hold the thumb still = right click once, no left click on release', () => {
  const e = IDX();
  const frames = [...steady(15, () => [hand('gun', 0.5, 0.6)]), ...steady(30, () => [hand('gunPress', 0.5, 0.6)]), ...steady(5, () => [hand('gun', 0.5, 0.6)])];
  assert.deepEqual(btns(run(e, frames).events), ['down:right', 'up:right']);
});

test('index: thumb held + finger moves = drag', () => {
  const e = IDX();
  const frames = [...steady(15, () => [hand('gun', 0.4, 0.6)]), ...steady(15, (i) => [hand('gunPress', 0.4 + i * 0.003, 0.6)]), ...steady(3, () => [hand('gun', 0.445, 0.6)])];
  const { events } = run(e, frames);
  assert.deepEqual(btns(events), ['down:left', 'up:left']);
  const iDown = events.findIndex((v) => v.t === 'down'), iUp = events.findIndex((v) => v.t === 'up');
  assert.ok(events.slice(iDown, iUp).filter((v) => v.t === 'move').length > 5, 'moves while held');
});

test('index: closing a fist from the gun pose never clicks', () => {
  const e = IDX();
  const frames = [...steady(15, () => [hand('gun', 0.5, 0.6)]), ...steady(2, () => [hand('gunPress', 0.5, 0.6)]), ...steady(10, () => [hand('fist', 0.5, 0.6)]), ...steady(5, () => [hand('gun', 0.5, 0.6)])];
  assert.deepEqual(btns(run(e, frames).events), []);
});

test('index: fist is a clutch (cursor stays put while the hand moves)', () => {
  const e = IDX();
  run(e, steady(15, () => [hand('gun', 0.5, 0.6)]));
  const r = run(e, steady(15, (i) => [hand('fist', 0.5 - i * 0.01, 0.6)]), 1000);
  assert.equal(r.events.filter((v) => v.t !== 'move').length, 0);
  assert.ok(r.events.filter((v) => v.t === 'move').length <= 1);
});

test('index: pinch click style and two-finger scroll still work', () => {
  const e = IDX({ indexClick: 'pinch' });
  const r = run(e, [...steady(15, () => [hand('open', 0.5, 0.6)]), ...steady(4, () => [hand('pinch', 0.5, 0.6)]), ...steady(6, () => [hand('open', 0.5, 0.6)])]);
  assert.deepEqual(btns(r.events), ['down:left', 'up:left']);
  const s = run(e, steady(25, (i) => [hand('two', 0.5, 0.7 - i * 0.008)]), 3000);
  assert.ok(s.events.filter((v) => v.t === 'wheel').length > 2);
});

// ---------- v1.6 head pointer ----------
function face(nx, ny, blend = {}) {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.4, z: 0 }));
  lm[234] = { x: 1 - (nx - 0.12), y: ny, z: 0 }; lm[454] = { x: 1 - (nx + 0.12), y: ny, z: 0 };
  lm[1] = { x: 1 - nx, y: ny, z: 0 };
  return { landmarks: lm, blend };
}
function runF(engine, frames, t0 = 0, dt = 33) {
  const all = [];
  frames.forEach(([hands, f], i) => all.push(...engine.update(hands, t0 + i * dt, { armed: true, face: f }).events));
  return all;
}

test('head: turning the head moves the cursor; a resting hand pinch clicks', () => {
  const e = createEngine({ pointer: 'head' });
  e.syncCursor(0.5, 0.5);
  let ev = runF(e, [...steady(12, () => [[], face(0.5, 0.4)]), ...steady(10, (i) => [[], face(0.5 + (i + 1) * 0.006, 0.4)])]);
  const m = ev.filter((v) => v.t === 'move').pop();
  assert.ok(m.x > 0.6, 'head turn moves right: ' + m.x);
  ev = runF(e, [...steady(6, () => [[hand('open', 0.3, 0.85, 'left')], face(0.56, 0.4)]), ...steady(4, () => [[hand('pinch', 0.3, 0.85, 'left')], face(0.56, 0.4)]), ...steady(6, () => [[hand('open', 0.3, 0.85, 'left')], face(0.56, 0.4)])], 2000);
  assert.deepEqual(btns(ev), ['down:left', 'up:left']);
});

test('head: face clicks only when enabled (open mouth = click, smile = right click)', () => {
  const frames = [...steady(12, () => [[], face(0.5, 0.4)]), ...steady(4, () => [[], face(0.5, 0.4, { jawOpen: 0.7 })]), ...steady(6, () => [[], face(0.5, 0.4)]),
    ...steady(4, () => [[], face(0.5, 0.4, { mouthSmileLeft: 0.8, mouthSmileRight: 0.8 })]), ...steady(4, () => [[], face(0.5, 0.4)])];
  assert.deepEqual(btns(runF(createEngine({ pointer: 'head' }), frames)), []);
  assert.deepEqual(btns(runF(createEngine({ pointer: 'head', faceClicks: true }), frames)), ['down:left', 'up:left', 'down:right', 'up:right']);
});

test('head: raised brows can toggle control', () => {
  const e = createEngine({ pointer: 'head', actions: { browRaise: 'arm' } });
  let n = 0;
  [...steady(10, () => face(0.5, 0.4)), ...steady(4, () => face(0.5, 0.4, { browInnerUp: 0.8 })), ...steady(4, () => face(0.5, 0.4))]
    .forEach((f, i) => { n += e.update([], i * 33, { armed: false, face: f }).local.filter((l) => l.t === 'toggleArm').length; });
  assert.equal(n, 1);
});

test('switching pointer source mid-session does not jump the cursor', () => {
  const e = IDX();
  e.syncCursor(0.5, 0.5);
  run(e, steady(20, () => [hand('gun', 0.7, 0.8)]));
  e.setSettings({ pointer: 'head', camAspect: 1 });
  const ev = runF(e, steady(20, () => [[], face(0.3, 0.3)]), 2000);
  const m = ev.filter((v) => v.t === 'move');
  assert.ok(m.every((v) => Math.abs(v.x - 0.5) < 0.05 && Math.abs(v.y - 0.5) < 0.05), JSON.stringify(m.slice(0, 3)));
});

// ---- v1.7 two-finger pointer (knuckle-steered, pinch click) ----
const TWO = { pointer: 'two', camAspect: 1, screenAspect: 1, enterGraceMs: 100 };
const lastMove = (events) => events.filter((v) => v.t === 'move').pop();

test('two: moving the hand with two fingers up moves the cursor; tiny jitter does not', () => {
  const e = createEngine(TWO);
  const a = run(e, steady(40, (i) => [hand('two', 0.4 + i * 0.004, 0.6)]));
  const m = a.events.filter((v) => v.t === 'move');
  assert.ok(m.length > 10 && m[m.length - 1].x > m[0].x + 0.05, 'cursor follows the knuckles');
  const before = lastMove(a.events);
  const b = run(e, steady(40, (i) => [hand('two', 0.56 + (i % 2) * 0.0004, 0.6)]), a.tEnd);
  const after = lastMove(b.events) || before;
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 0.003, 'dead band holds the cursor still');
  assert.ok(!a.events.concat(b.events).some((v) => v.t === 'down'));
});

test('two: pinch = one click at the pre-approach spot, fingertip motion never moves the cursor', () => {
  const e = createEngine(TWO);
  const frames = [...steady(20, () => [hand('two', 0.5, 0.6)]), ...steady(3, () => [hand('twoNear', 0.5, 0.6)]),
    ...steady(4, () => [hand('twoPinch', 0.5, 0.6)]), ...steady(10, () => [hand('two', 0.5, 0.6)])];
  const { events } = run(e, frames);
  assert.deepEqual(events.filter((v) => v.t === 'down' || v.t === 'up').map((v) => v.t + ':' + v.b), ['down:left', 'up:left']);
  const xs = events.filter((v) => v.t === 'move').map((v) => v.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 0.002, 'cursor did not move while pinching');
});

test('two: hand drifting while the thumb closes in → click lands where it was before the approach', () => {
  const e = createEngine(TWO);
  const a = run(e, steady(20, () => [hand('two', 0.5, 0.6)]));
  const spot = lastMove(a.events) || { x: 0.5, y: 0.5 };
  const b = run(e, [...steady(4, (i) => [hand('twoNear', 0.5 + i * 0.01, 0.6)]), ...steady(4, () => [hand('twoPinch', 0.54, 0.6)]),
    ...steady(6, () => [hand('two', 0.54, 0.6)])], a.tEnd);
  const iDown = b.events.findIndex((v) => v.t === 'down');
  assert.ok(iDown > 0, 'clicked');
  const at = b.events.slice(0, iDown).filter((v) => v.t === 'move').pop();
  assert.ok(Math.abs(at.x - spot.x) < 0.01, `click at ${at.x} vs pre-approach ${spot.x}`);
});

test('two: pinch held + hand moves = drag; pinch held still = right click', () => {
  const e = createEngine(TWO);
  const d = run(e, [...steady(15, () => [hand('two', 0.5, 0.6)]), ...steady(20, (i) => [hand('twoPinch', 0.5 + i * 0.005, 0.6)]),
    ...steady(6, () => [hand('two', 0.6, 0.6)])]);
  const btn = d.events.filter((v) => v.t === 'down' || v.t === 'up');
  assert.deepEqual(btn.map((v) => v.t + ':' + v.b), ['down:left', 'up:left']);
  const iD = d.events.indexOf(btn[0]), iU = d.events.indexOf(btn[1]);
  assert.ok(d.events.slice(iD, iU).filter((v) => v.t === 'move').length > 5, 'moves while held');

  const e2 = createEngine(TWO);
  const r = run(e2, [...steady(15, () => [hand('two', 0.5, 0.6)]), ...steady(30, () => [hand('twoPinch', 0.5, 0.6)]), ...steady(6, () => [hand('two', 0.5, 0.6)])]);
  assert.deepEqual(r.events.filter((v) => v.t === 'down' || v.t === 'up').map((v) => v.t + ':' + v.b), ['down:right', 'up:right']);
});

test('two: double pinch = click, then the second tap sends a double click right away on the same spot', () => {
  const e = createEngine(TWO);
  const seq = (n) => [...steady(n, () => [hand('two', 0.5, 0.6)]), ...steady(3, () => [hand('twoPinch', 0.5, 0.6)])];
  const { events } = run(e, [...seq(15), ...seq(3), ...steady(8, () => [hand('two', 0.5, 0.6)])]);
  assert.deepEqual(events.filter((v) => v.t !== 'move').map((v) => v.t + (v.b || '')), ['downleft', 'upleft', 'dbl']);
  const at = events.filter((v, i) => v.t === 'move' && events[i + 1] && (events[i + 1].t === 'down' || events[i + 1].t === 'dbl'));
  assert.equal(at.length, 2); assert.deepEqual([at[0].x, at[0].y], [at[1].x, at[1].y]);
});

// a hand between two poses (k = 0 → a, 1 → b)
function mixHand(a, b, k, cx, cy) {
  const A = hand(a, cx, cy), B = hand(b, cx, cy);
  return { label: A.label, landmarks: A.landmarks.map((p, i) => ({ x: p.x + (B.landmarks[i].x - p.x) * k, y: p.y + (B.landmarks[i].y - p.y) * k, z: 0 })) };
}
test('two: a quick shallow double tap (thumb barely opens between taps) is still a double click', () => {
  const { features } = require('./hand_engine.js');
  const f = (k) => features(mixHand('twoPinch', 'two', k, 0.5, 0.6).landmarks, 'Right', { camAspect: 1 }).pinch2;
  // pick the opening between taps so it stays under the fixed off threshold (0.44)
  let k = 0.05; while (f(k) < 0.34) k += 0.02;
  assert.ok(f(k) < 0.44 && f(0) < 0.2, `open ${f(k)} closed ${f(0)}`);
  const e = createEngine(TWO);
  const { events } = run(e, [...steady(15, () => [hand('two', 0.5, 0.6)]), ...steady(3, () => [hand('twoPinch', 0.5, 0.6)]),
    ...steady(2, () => [mixHand('twoPinch', 'two', k, 0.5, 0.6)]), ...steady(3, () => [hand('twoPinch', 0.5, 0.6)]),
    ...steady(8, () => [hand('two', 0.5, 0.6)])]);
  assert.deepEqual(events.filter((v) => v.t !== 'move').map((v) => v.t + (v.b || '')), ['downleft', 'upleft', 'dbl']);
});
test('two: a held pinch with tracking noise never lets go (drag survives)', () => {
  const e = createEngine(TWO);
  const frames = [...steady(15, () => [hand('two', 0.5, 0.6)]),
    ...steady(40, (i) => [mixHand('twoPinch', 'two', i % 7 === 3 ? 0.1 : 0.02, 0.5 + i * 0.004, 0.6)]),
    ...steady(8, () => [hand('two', 0.66, 0.6)])];
  const { events } = run(e, frames);
  assert.deepEqual(events.filter((v) => v.t === 'down' || v.t === 'up').map((v) => v.t + v.b), ['downleft', 'upleft']);
  assert.ok(events.findIndex((v) => v.t === 'up') > events.findIndex((v) => v.t === 'down') + 5, 'dragged');
});
test('two: stillness lock — a resting hand with jitter holds the cursor dead still, a slow move still moves it', () => {
  const e = createEngine(TWO);
  const jit = (i) => Math.sin(i * 2.1) * 0.002;
  const a = run(e, steady(60, (i) => [hand('two', 0.5 + jit(i), 0.6 + jit(i + 5))]));
  const xs = a.outs.slice(20).map((o) => o.cursor.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 1e-6, 'cursor jittered');
  const b = run(e, steady(30, (i) => [hand('two', 0.5 + i * 0.002, 0.6)]), a.tEnd);
  assert.ok(b.outs.at(-1).cursor.x > a.outs.at(-1).cursor.x + 0.005, 'slow move was swallowed');
});
test('two + click with the other hand: left-hand pinch clicks, the pointing hand never moves the target', () => {
  const e = createEngine({ ...TWO, clickHand: 'other' });
  const L = (name) => hand(name === 'open' ? 'two' : name, 0.25, 0.6, 'left');
  const { events } = run(e, [...steady(15, () => [hand('two', 0.6, 0.6), L('two')]),
    ...steady(4, () => [hand('two', 0.6, 0.6), L('twoPinch')]), ...steady(6, () => [hand('two', 0.6, 0.6), L('two')]),
    ...steady(3, () => [hand('two', 0.6, 0.6), L('twoPinch')]), ...steady(6, () => [hand('two', 0.6, 0.6), L('two')])]);
  assert.deepEqual(events.filter((v) => v.t !== 'move').map((v) => v.t + (v.b || '')), ['downleft', 'upleft', 'dbl']);
  // the clicking hand's swipes/knob are off while it clicks
  assert.ok(!events.some((v) => v.t === 'action'));
});
test('other hand: thumbs-up can be set to double click', () => {
  const e = createEngine({ ...TWO, actions: { thumbsUp: 'dblclick' } });
  const { events } = run(e, steady(40, () => [hand('two', 0.6, 0.6), hand('thumbsUp', 0.25, 0.6, 'left')]));
  assert.deepEqual(events.filter((v) => v.t !== 'move').map((v) => v.t), ['dbl']);
});

test('two: fist = clutch (no click, cursor stays), closing the fist never clicks', () => {
  const e = createEngine(TWO);
  const a = run(e, [...steady(15, () => [hand('two', 0.5, 0.6)]), [hand('fistSweep', 0.5, 0.6)], [hand('fistSweep', 0.5, 0.6)],
    ...steady(20, (i) => [hand('fist', 0.5 + i * 0.01, 0.6)]), ...steady(10, () => [hand('two', 0.7, 0.6)])]);
  assert.ok(!a.events.some((v) => v.t === 'down'));
  const xs = a.events.filter((v) => v.t === 'move').map((v) => v.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 0.01, 'fist moved the hand but not the cursor');
});

test('two: open hand moving up/down scrolls', () => {
  const e = createEngine(TWO);
  const { events } = run(e, [...steady(10, () => [hand('two', 0.5, 0.6)]), ...steady(15, () => [hand('open', 0.5, 0.6)]),
    ...steady(25, (i) => [hand('open', 0.5, 0.6 - i * 0.006)])]);
  assert.ok(events.some((v) => v.t === 'wheel' && v.dy > 0));
  assert.ok(!events.some((v) => v.t === 'down'));
});

test('two: a hand that opens while moving does not scroll', () => {
  const e = createEngine(TWO);
  const { events } = run(e, [...steady(10, () => [hand('two', 0.5, 0.6)]), ...steady(30, (i) => [hand('open', 0.5 + i * 0.004, 0.6 - i * 0.006)])]);
  assert.ok(!events.some((v) => v.t === 'wheel'));
});

test('two: opening a fist with the thumb still on the fingertips does not click', () => {
  const e = createEngine(TWO);
  const { events } = run(e, [...steady(10, () => [hand('two', 0.5, 0.6)]), ...steady(10, () => [hand('fist', 0.5, 0.6)]),
    ...steady(5, () => [hand('twoPinch', 0.5, 0.6)]), ...steady(10, () => [hand('two', 0.5, 0.6)])]);
  assert.ok(!events.some((v) => v.t === 'down'));
});
