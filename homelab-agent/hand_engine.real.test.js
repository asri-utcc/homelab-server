// Real MediaPipe landmarks (testdata/hand_stills.json) through the engine. Run: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEngine } = require('./hand_engine.js');
const data = require('./testdata/hand_stills.json');

const variants = [...new Set(Object.keys(data.frames).map((k) => k.split('|').slice(1).join('|')))];
const still = (pose, v, t) => (data.frames[`${pose}|${v}`] || []).map((h) => ({
  label: h.label,
  // tiny per-frame jitter, like live tracking noise
  landmarks: h.landmarks.map(([x, y], i) => ({ x: x + Math.sin(t * 0.37 + i) * 0.0015, y: y + Math.cos(t * 0.29 + i) * 0.0015, z: 0 })),
}));
function play(seq, settings) {
  const e = createEngine({ pointer: 'index', camAspect: data.camAspect, ...settings });
  const ev = []; let i = 0;
  for (const [pose, n, v] of seq) for (let k = 0; k < n; k++, i++) ev.push(...e.update(still(pose, v, i), i * 33, { armed: true }).events);
  return ev.filter((x) => x.t === 'down' || x.t === 'up').map((x) => x.t + ':' + x.b);
}

for (const v of variants) {
  if (!data.frames[`gun|${v}`].length || !data.frames[`gunpress|${v}`].length) continue;
  test(`real ${v}: thumb out → press → out = one click`, () => {
    assert.deepEqual(play([['gun', 15, v], ['gunpress', 5, v], ['gun', 8, v]]), ['down:left', 'up:left']);
  });
  test(`real ${v}: natural pointing / resting the thumb never clicks`, () => {
    assert.deepEqual(play([['point', 30, v], ['gunpress', 10, v], ['point', 10, v]]), []);
  });
  test(`real ${v}: thumb held in = right click`, () => {
    assert.deepEqual(play([['gun', 15, v], ['gunpress', 30, v], ['gun', 5, v]]), ['down:right', 'up:right']);
  });
  test(`real ${v}: open hand, fist, V sign produce no clicks`, () => {
    assert.deepEqual(play([['r_open', 15, v], ['r_fist', 10, v], ['r_two', 10, v], ['r_open', 10, v], ['r_fist', 10, v]]), []);
  });
}

// ---- v1.7 two-finger pointer on real landmarks ----
function playTwo(seq, settings) {
  const e = createEngine({ pointer: 'two', camAspect: data.camAspect, ...settings });
  const ev = []; let i = 0;
  for (const [pose, n, v] of seq) for (let k = 0; k < n; k++, i++) ev.push(...e.update(still(pose, v, i), i * 33, { armed: true }).events);
  return ev.filter((x) => x.t === 'down' || x.t === 'up').map((x) => x.t + ':' + x.b);
}
for (const v of variants) {
  const has = (p) => (data.frames[`${p}|${v}`] || []).length === 1 && data.frames[`${p}|${v}`][0].label === 'Right';
  if (!has('tf_two') || !has('tf_pinch_idx')) continue;
  test(`real ${v}: two fingers → thumb to index tip → back = one click`, () => {
    assert.deepEqual(playTwo([['tf_two', 15, v], ['tf_pinch_idx', 5, v], ['tf_two', 8, v]]), ['down:left', 'up:left']);
  });
  test(`real ${v}: two-finger pinch held = right click on release`, () => {
    assert.deepEqual(playTwo([['tf_two', 15, v], ['tf_pinch_idx', 30, v], ['tf_two', 5, v]]), ['down:right', 'up:right']);
  });
  test(`real ${v}: two-finger mode — open, fist, V, pointing never click`, () => {
    assert.deepEqual(playTwo([['tf_two', 15, v], ['r_fist', 10, v], ['r_open', 10, v], ['r_two', 10, v], ['point', 10, v], ['r_fist', 10, v], ['tf_two', 10, v]]), []);
  });
}

const clips = require('./testdata/hand_clips.json');
function playClip(name, settings) {
  const c = clips.clips[name];
  const e = createEngine({ pointer: 'two', camAspect: clips.camAspect, cursorHand: 'any', ...settings });
  const ev = [];
  c.frames.forEach((hs, i) => ev.push(...e.update(hs.map((h) => ({ label: h.label, landmarks: h.landmarks.map(([x, y]) => ({ x, y, z: 0 })) })), i * 1000 / c.fps, { armed: true }).events));
  return ev;
}
const buttons = (ev) => ev.filter((x) => x.t === 'down' || x.t === 'up').map((x) => x.t + ':' + x.b);
test('real clips, two-finger: closing / opening a fist and moving with two fingers never click', () => {
  for (const n of ['v_fist_close', 'v_fist_move', 'v_two', 'v_clutch']) assert.deepEqual(buttons(playClip(n)), [], n);
});
test('real clip, two-finger: a double pinch = click, then an instant double click on the same spot', () => {
  // (the clip's first squeeze reads as a fist, which never clicks)
  const ev = playClip('v_click');
  assert.deepEqual(ev.filter((x) => x.t !== 'move' && x.t !== 'wheel').map((x) => x.t + (x.b ? ':' + x.b : '')), ['down:left', 'up:left', 'dbl']);
  const at = ev.filter((x, i) => x.t === 'move' && ev[i + 1] && (ev[i + 1].t === 'down' || ev[i + 1].t === 'dbl'));
  assert.equal(at.length, 2); assert.deepEqual([at[0].x, at[0].y], [at[1].x, at[1].y]);
});
test('real clip, two-finger: the cursor holds still while the fingertips pinch', () => {
  // v_drag: the index tip travels ~0.23 hand sizes as the thumb closes; the knuckles barely move
  const c = clips.clips.v_drag;
  const e = createEngine({ pointer: 'two', camAspect: clips.camAspect, cursorHand: 'any' });
  const xs = [], ys = [], modes = new Set();
  c.frames.forEach((hs, i) => {
    const o = e.update(hs.map((h) => ({ label: h.label, landmarks: h.landmarks.map(([x, y]) => ({ x, y, z: 0 })) })), i * 1000 / c.fps, { armed: true });
    if (i >= 26) { xs.push(o.cursor.x * 1920); ys.push(o.cursor.y * 1080); modes.add(o.mode); }
  });
  assert.ok(modes.has('press') && modes.has('aim'), [...modes].join());
  assert.ok(Math.max(...xs) - Math.min(...xs) < 4 && Math.max(...ys) - Math.min(...ys) < 4, 'cursor moved while pinching');
});
