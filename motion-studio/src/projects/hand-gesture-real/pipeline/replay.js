// Replay MediaPipe landmarks (per scene clip, 30 fps) through the real Hand Control engine.
// Usage: node replay.js <landmarksDir> <out.json> <scenes.json>
'use strict';
const fs = require('fs');
const path = require('path');
const { createEngine } = require('/home/dev/projects/homelab-server/homelab-agent/hand_engine.js');
const [, , dir, outFile, specFile] = process.argv;
const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
const MODES = ['idle', 'enter', 'move', 'click', 'rightclick', 'drag', 'clutch', 'scroll', 'paused', 'arm-hold'];
const r3 = (v) => Math.round(v * 1000) / 1000;
const out = {};
for (const sc of spec.scenes) {
  if (!sc.clip) continue;
  const lm = JSON.parse(fs.readFileSync(path.join(dir, sc.id + '.json'), 'utf8'));
  const eng = createEngine(sc.settings || {});
  if (sc.hint) eng.syncCursor(sc.hint[0], sc.hint[1]);
  let armed = sc.startArmed !== false;
  const frames = [], events = [];
  lm.frames.forEach((fr, i) => {
    const t = fr.t;
    const res = eng.update(fr.hands.map((h) => ({ landmarks: h.landmarks, label: h.label })), t, { armed });
    for (const l of res.local) if (l.t === 'toggleArm') { armed = !armed; events.push([i, 'arm', armed ? 1 : 0]); }
    for (const e of res.events) {
      if (e.t === 'move') continue;
      if (e.t === 'down' || e.t === 'up') events.push([i, e.t, e.b]);
      else if (e.t === 'wheel') events.push([i, 'wheel', e.dy || 0, e.dx || 0]);
      else if (e.t === 'action') events.push([i, 'action', e.name]);
    }
    const hands = [];
    if (res.cursorHand) hands.push(['c', res.cursorHand.pose, res.cursorHand.pts.flatMap((p) => [r3(p.x), r3(p.y)])]);
    if (res.otherHand) hands.push(['o', res.otherHand.pose, res.otherHand.pts.flatMap((p) => [r3(p.x), r3(p.y)])]);
    frames.push([r3(res.cursor.x), r3(res.cursor.y), Math.max(0, MODES.indexOf(res.mode)), Math.round(res.armProgress * 100), armed ? 1 : 0, hands]);
  });
  out[sc.id] = { n: frames.length, frames, events };
  const summary = events.map((e) => `${(e[0] / 30).toFixed(1)}s ${e.slice(1).join(' ')}`);
  console.log(sc.id, frames.length, 'frames,', lm.frames.filter((f) => f.hands.length).length, 'with hands |', summary.join(' · ') || '(no events)');
}
fs.writeFileSync(outFile, JSON.stringify({ modes: MODES, scenes: out }));
process.exit(0);
