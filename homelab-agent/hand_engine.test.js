// Run: node --test hand_engine.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEngine } = require('./hand_engine.js');

// Synthetic hand in the user's (mirrored) view, units of hand size; y grows downward.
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
  } else if (name === 'two') {
    curl(p, 13, 14, 15, 16); curl(p, 17, 18, 19, 20); p[3] = [-0.3, -0.6]; p[4] = [-0.1, -0.7];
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
  const e = createEngine({ pointerMode: 'absolute' });
  const { events } = run(e, steady(40, (i) => [hand('open', 0.3 + i * 0.01, 0.6)]));
  const moves = events.filter((v) => v.t === 'move');
  assert.ok(moves.length > 20);
  assert.ok(moves[moves.length - 1].x > moves[0].x + 0.3, 'cursor moved right with the hand');
  assert.ok(!events.some((v) => v.t === 'down'));
});

test('pinch = click at the pre-pinch position, no drag', () => {
  const e = createEngine({ pointerMode: 'absolute' });
  const frames = [...steady(15, () => [hand('open', 0.5, 0.6)]), ...steady(4, () => [hand('pinch', 0.5, 0.6)]), ...steady(6, () => [hand('open', 0.5, 0.6)])];
  const { events } = run(e, frames);
  const btn = events.filter((v) => v.t === 'down' || v.t === 'up');
  assert.deepEqual(btn.map((v) => v.t + ':' + v.b), ['down:left', 'up:left']);
  const iDown = events.findIndex((v) => v.t === 'down');
  const iUp = events.findIndex((v) => v.t === 'up');
  assert.ok(!events.slice(iDown, iUp).some((v) => v.t === 'move'), 'cursor frozen during the click');
});

test('pinch held while moving = drag', () => {
  const e = createEngine({ pointerMode: 'absolute' });
  const frames = [...steady(15, () => [hand('open', 0.4, 0.6)]), ...steady(20, (i) => [hand('pinch', 0.4 + i * 0.01, 0.6)]), [hand('open', 0.6, 0.6)]];
  const { events } = run(e, frames);
  const iDown = events.findIndex((v) => v.t === 'down');
  const iUp = events.findIndex((v) => v.t === 'up');
  assert.ok(iDown >= 0 && iUp > iDown);
  assert.ok(events.slice(iDown, iUp).filter((v) => v.t === 'move').length > 5, 'moves while button held');
});

test('thumb+middle pinch = right click', () => {
  const e = createEngine({});
  const frames = [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(4, () => [hand('midpinch', 0.5, 0.6)]), ...steady(3, () => [hand('open', 0.5, 0.6)])];
  const btn = run(e, frames).events.filter((v) => v.t === 'down' || v.t === 'up');
  assert.deepEqual(btn.map((v) => v.t + ':' + v.b), ['down:right', 'up:right']);
});

test('fist is a clutch: no clicks, no moves', () => {
  const e = createEngine({ pointerMode: 'absolute' });
  run(e, steady(12, () => [hand('open', 0.5, 0.6)]));
  const { events } = run(e, steady(20, (i) => [hand('fist', 0.5 + i * 0.01, 0.6)]), 1000);
  assert.equal(events.length, 0);
});

test('two fingers moving up scrolls up (positive wheel)', () => {
  const e = createEngine({});
  run(e, steady(12, () => [hand('two', 0.5, 0.7)]));
  const { events } = run(e, steady(20, (i) => [hand('two', 0.5, 0.7 - i * 0.008)]), 1000);
  const wheel = events.filter((v) => v.t === 'wheel');
  assert.ok(wheel.length > 2, 'wheel events emitted');
  assert.ok(wheel.every((w) => w.dy > 0));
  assert.ok(!events.some((v) => v.t === 'move'));
});

test('other hand: swipe left = back, thumbs-up hold = playpause once', () => {
  const e = createEngine({});
  const R = () => hand('open', 0.65, 0.6, 'right');
  run(e, steady(12, () => [R(), hand('open', 0.35, 0.6, 'left')]));
  let r = run(e, steady(8, (i) => [R(), hand('open', 0.4 - i * 0.05, 0.6, 'left')]), 1000);
  assert.deepEqual(r.events.filter((v) => v.t === 'action').map((v) => v.name), ['back']);
  r = run(e, steady(40, () => [R(), hand('thumbsUp', 0.3, 0.6, 'left')]), 3000);
  assert.deepEqual(r.events.filter((v) => v.t === 'action').map((v) => v.name), ['playpause']);
});

test('other hand pinch knob raises volume', () => {
  const e = createEngine({});
  const R = () => hand('open', 0.65, 0.6, 'right');
  run(e, steady(12, () => [R(), hand('open', 0.3, 0.6, 'left')]));
  const r = run(e, steady(15, (i) => [R(), hand('pinch', 0.3, 0.6 - i * 0.01, 'left')]), 1000);
  const acts = r.events.filter((v) => v.t === 'action').map((v) => v.name);
  assert.ok(acts.length >= 2 && acts.every((a) => a === 'vol_up'), JSON.stringify(acts));
});

test('both open palms held = toggleArm, and no cursor events meanwhile', () => {
  const e = createEngine({});
  const r = run(e, steady(60, () => [hand('open', 0.65, 0.6, 'right'), hand('open', 0.35, 0.6, 'left')]));
  assert.equal(r.outs.flatMap((o) => o.local).filter((l) => l.t === 'toggleArm').length, 1);
  assert.equal(r.events.filter((v) => v.t !== 'move').length, 0, 'no clicks or actions');
});

test('disarming releases a held button', () => {
  const e = createEngine({});
  run(e, [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(3, () => [hand('pinch', 0.5, 0.6)])]);
  const out = e.update([hand('pinch', 0.5, 0.6)], 2000, { armed: false });
  assert.deepEqual(out.events, [{ t: 'up', b: 'left' }]);
});

test('hand leaving the frame mid-drag releases the button', () => {
  const e = createEngine({});
  run(e, [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(3, () => [hand('pinch', 0.5, 0.6)])]);
  const out = e.update([], 2000, { armed: true });
  assert.deepEqual(out.events, [{ t: 'up', b: 'left' }]);
});

test('relative mode starts from the real cursor position', () => {
  const e = createEngine({ pointerMode: 'relative' });
  e.syncCursor(0.9, 0.1);
  const { events } = run(e, steady(15, () => [hand('open', 0.5, 0.6)]));
  const m = events.filter((v) => v.t === 'move').pop();
  assert.ok(Math.abs(m.x - 0.9) < 0.02 && Math.abs(m.y - 0.1) < 0.02, JSON.stringify(m));
});

test('closing a fist sweeps the thumb over the fingertips without clicking', () => {
  const e = createEngine({});
  const { events } = run(e, [...steady(12, () => [hand('open', 0.5, 0.6)]), ...steady(6, () => [hand('fistSweep', 0.5, 0.6)]), ...steady(6, () => [hand('fist', 0.5, 0.6)])]);
  assert.equal(events.filter((v) => v.t === 'down').length, 0, JSON.stringify(events.filter((v) => v.t !== 'move')));
});
