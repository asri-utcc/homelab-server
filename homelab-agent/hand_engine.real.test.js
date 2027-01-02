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
