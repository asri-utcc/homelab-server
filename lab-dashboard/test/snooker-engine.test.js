const test = require('node:test');
const assert = require('node:assert/strict');
const SnookerEngine = require('../public/games/snooker-engine.js');

const { TABLE, SPOTS, POCKETS, createGame, isValidCuePlacement, placeCueBall, confirmCuePlacement, strikeCueBall, stepPhysics, respotBall, computeAimGuide, getLegalTargets, getRemainingPoints, concedeFrame, computeAiShot } = SnookerEngine;

function runUntilStop(state, maxFrames = 600) {
  for (let i = 0; i < maxFrames; i++) {
    const res = stepPhysics(state, 1 / 60);
    if (!res.moving) return i + 1;
  }
  throw new Error('Physics did not settle within maxFrames');
}

test('1. Rack setup 15/10/6 reds and color spots match WPBSA proportions', () => {
  const g15 = createGame({ rack: 15 });
  assert.equal(g15.balls.filter((b) => b.type === 'red').length, 15);
  assert.equal(g15.balls.filter((b) => b.type === 'cue').length, 1);
  assert.equal(g15.balls.length, 22);

  const g10 = createGame({ rack: 10 });
  assert.equal(g10.balls.filter((b) => b.type === 'red').length, 10);

  const g6 = createGame({ rack: 6 });
  assert.equal(g6.balls.filter((b) => b.type === 'red').length, 6);

  const black = g15.balls.find((b) => b.type === 'black');
  assert.equal(black.x, SPOTS.black.x);
  assert.equal(black.y, SPOTS.black.y);
});

test('2. Cue ball placement in D validation (valid & invalid)', () => {
  const state = createGame({ rack: 6 });
  assert.equal(isValidCuePlacement(state, TABLE.baulkX - 30, TABLE.centerY), true);
  assert.equal(isValidCuePlacement(state, TABLE.baulkX + 10, TABLE.centerY), false); // outside D (right of baulk)
  assert.equal(isValidCuePlacement(state, TABLE.baulkX - 90, TABLE.centerY), false); // outside D radius
  assert.equal(isValidCuePlacement(state, SPOTS.brown.x, SPOTS.brown.y), false); // overlaps brown

  assert.equal(placeCueBall(state, TABLE.baulkX - 25, TABLE.centerY + 20), true);
  assert.equal(confirmCuePlacement(state), 'aim');
});

test('3. Straight collision + Follow and Draw spin physics', () => {
  // Follow spin
  const sFollow = createGame({ rack: 6 });
  for (const b of sFollow.balls) {
    if (b.type !== 'cue' && b.id !== 'red_1') b.potted = true;
  }
  const cueF = sFollow.balls.find((b) => b.type === 'cue');
  const redF = sFollow.balls.find((b) => b.id === 'red_1');
  cueF.x = 300; cueF.y = 290;
  redF.x = 450; redF.y = 290;
  strikeCueBall(sFollow, { angle: 0, power: 0.65, spinY: 0.9 });
  runUntilStop(sFollow);
  assert.ok(cueF.x > 450, `Expected follow cue ball to advance past 450, got ${cueF.x}`);

  // Draw spin
  const sDraw = createGame({ rack: 6 });
  for (const b of sDraw.balls) {
    if (b.type !== 'cue' && b.id !== 'red_1') b.potted = true;
  }
  const cueD = sDraw.balls.find((b) => b.type === 'cue');
  const redD = sDraw.balls.find((b) => b.id === 'red_1');
  cueD.x = 300; cueD.y = 290;
  redD.x = 450; redD.y = 290;
  strikeCueBall(sDraw, { angle: 0, power: 0.65, spinY: -0.9 });
  runUntilStop(sDraw);
  assert.ok(cueD.x < 440, `Expected draw cue ball to pull back below 440, got ${cueD.x}`);
});

test('4. Potting a red switches targetMode to color and scores 1 point', () => {
  const state = createGame({ rack: 6 });
  for (const b of state.balls) {
    if (b.type !== 'cue' && b.id !== 'red_1' && b.id !== 'red_2') b.potted = true;
  }
  const cue = state.balls.find((b) => b.type === 'cue');
  const red = state.balls.find((b) => b.id === 'red_1');
  const pocket = POCKETS[2]; // top-right
  red.x = pocket.x - 28; red.y = pocket.y + 28;
  cue.x = red.x - 40; cue.y = red.y + 40;
  const angle = Math.atan2(red.y - cue.y, red.x - cue.x);

  strikeCueBall(state, { angle, power: 0.55 });
  runUntilStop(state);

  assert.equal(red.potted, true);
  assert.equal(state.players[0].score, 1);
  assert.equal(state.targetMode, 'color');
  assert.deepEqual(getLegalTargets(state), ['yellow', 'green', 'brown', 'blue', 'pink', 'black']);
});

test('5. Respot color on own spot and fallback when own spot is occupied', () => {
  const state = createGame({ rack: 6 });
  const black = state.balls.find((b) => b.type === 'black');
  const red = state.balls.find((b) => b.id === 'red_1');

  // Block black's spot with red_1
  black.potted = true;
  red.x = SPOTS.black.x;
  red.y = SPOTS.black.y;

  // Pink spot is occupied by pink, so black should fall back to next available highest spot or centerline
  assert.equal(respotBall(state, black), true);
  assert.equal(black.potted, false);
  assert.ok(Math.hypot(black.x - red.x, black.y - red.y) >= TABLE.ballR * 2);
});

test('6. Foul rules: 4 points minimum vs 7 points on black', () => {
  const state = createGame({ rack: 6 });
  const cue = state.balls.find((b) => b.type === 'cue');
  // Miss everything -> 4 point foul
  cue.x = 200; cue.y = 100;
  strikeCueBall(state, { angle: Math.PI, power: 0.25 });
  runUntilStop(state);
  assert.equal(state.lastResolution.foul, true);
  assert.equal(state.lastResolution.foulPoints, 4);
  assert.equal(state.players[1].score, 4);

  // Active player is now player 1; hit black when target is red -> 7 point foul
  const black = state.balls.find((b) => b.type === 'black');
  cue.x = black.x - 60; cue.y = black.y;
  strikeCueBall(state, { angle: 0, power: 0.35 });
  runUntilStop(state);
  assert.equal(state.lastResolution.foul, true);
  assert.equal(state.lastResolution.foulPoints, 7);
  assert.equal(state.players[0].score, 7);
});

test('7. Cue ball potted grants ball-in-hand in D', () => {
  const state = createGame({ rack: 6 });
  const cue = state.balls.find((b) => b.type === 'cue');
  const pocket = POCKETS[0]; // top-left
  cue.x = pocket.x + 35; cue.y = pocket.y + 35;
  const angle = Math.atan2(pocket.y - cue.y, pocket.x - cue.x);
  strikeCueBall(state, { angle, power: 0.5 });
  runUntilStop(state);

  assert.equal(state.lastResolution.foul, true);
  assert.equal(state.lastResolution.ballInHand, true);
  assert.equal(state.phase, 'place_cue');
  assert.equal(cue.potted, false);
});

test('8. Clearance phase progresses yellow -> green -> black', () => {
  const state = createGame({ rack: 6 });
  for (const b of state.balls) {
    if (b.type === 'red') b.potted = true;
  }
  state.targetMode = 'clearance';
  state.clearanceIndex = 0;
  assert.deepEqual(getLegalTargets(state), ['yellow']);

  const cue = state.balls.find((b) => b.type === 'cue');
  const yellow = state.balls.find((b) => b.type === 'yellow');
  const pocket = POCKETS[3]; // bottom-left
  yellow.x = pocket.x + 25; yellow.y = pocket.y - 25;
  cue.x = yellow.x + 40; cue.y = yellow.y - 40;
  strikeCueBall(state, { angle: Math.atan2(yellow.y - cue.y, yellow.x - cue.x), power: 0.5 });
  runUntilStop(state);

  assert.equal(yellow.potted, true);
  assert.deepEqual(getLegalTargets(state), ['green']);
});

test('9. Respotted black tie-breaker when scores are tied', () => {
  const state = createGame({ rack: 6 });
  for (const b of state.balls) {
    if (b.type !== 'cue' && b.type !== 'black') b.potted = true;
  }
  state.targetMode = 'clearance';
  state.clearanceIndex = 5;
  state.players[0].score = 20;
  state.players[1].score = 27;

  const cue = state.balls.find((b) => b.type === 'cue');
  const black = state.balls.find((b) => b.type === 'black');
  const pocket = POCKETS[5]; // bottom-right
  black.x = pocket.x - 25; black.y = pocket.y - 25;
  cue.x = black.x - 40; cue.y = black.y - 40;
  strikeCueBall(state, { angle: Math.atan2(black.y - cue.y, black.x - cue.x), power: 0.55 });
  runUntilStop(state);

  assert.equal(state.respottedBlack, true);
  assert.equal(state.frameOver, false);
  assert.equal(state.phase, 'place_cue');
  assert.equal(black.potted, false);
});

test('10. computeAimGuide detects ball hit, pocket entry, legal flag, and cushion bounce', () => {
  const state = createGame({ rack: 6 });
  for (const b of state.balls) {
    if (b.type !== 'cue' && b.id !== 'red_1') b.potted = true;
  }
  const cue = state.balls.find((b) => b.type === 'cue');
  const red = state.balls.find((b) => b.id === 'red_1');
  const pocket = POCKETS[2]; // top-right
  red.x = pocket.x - 50; red.y = pocket.y + 50;
  cue.x = red.x - 60; cue.y = red.y + 60;

  const guide = computeAimGuide(state, { angle: Math.atan2(red.y - cue.y, red.x - cue.x), level: 'full' });
  assert.equal(guide.hitType, 'ball');
  assert.equal(guide.isLegalTarget, true);
  assert.ok(guide.objectHitsPocket !== null);
  assert.ok(Array.isArray(guide.cueDeflectPath));

  const cushionGuide = computeAimGuide(state, { angle: Math.PI, spinX: 0.5, level: 'full' });
  assert.equal(cushionGuide.hitType, 'cushion');
  assert.ok(Array.isArray(cushionGuide.cushionBouncePath));
});

test('11. computeAiShot returns valid angle and power for all 3 levels', () => {
  for (const aiLevel of ['easy', 'medium', 'pro']) {
    const state = createGame({ mode: 'ai', aiLevel, rack: 6 });
    const shot = computeAiShot(state);
    assert.equal(typeof shot.angle, 'number');
    assert.ok(shot.power > 0 && shot.power <= 1);
  }
});

test('12. getRemainingPoints and concedeFrame work properly', () => {
  const state = createGame({ rack: 6 });
  assert.equal(getRemainingPoints(state), 6 * 8 + 27);
  concedeFrame(state);
  assert.equal(state.frameOver, true);
  assert.equal(state.winner, 1);
  assert.equal(state.players[1].framesWon, 1);
});

test('13. non-finite inputs are rejected safely by isValidCuePlacement, strikeCueBall, computeAimGuide', () => {
  const state = createGame({ rack: 6 });
  assert.equal(isValidCuePlacement(state, NaN, NaN), false);
  assert.equal(isValidCuePlacement(state, Infinity, 290), false);
  assert.equal(isValidCuePlacement(state, 200, -Infinity), false);

  assert.equal(strikeCueBall(state, { angle: NaN, power: 0.5 }), false);
  assert.equal(strikeCueBall(state, { angle: Infinity, power: 0.5 }), false);
  assert.equal(strikeCueBall(state, null), false);
  assert.equal(state.phase, 'place_cue');
  const cue = state.balls.find((b) => b.type === 'cue');
  assert.equal(Number.isFinite(cue.vx), true);
  assert.equal(Number.isFinite(cue.vy), true);

  assert.equal(computeAimGuide(state, { angle: NaN, level: 'full' }), null);
  assert.equal(computeAimGuide(state, { angle: Infinity, level: 'full' }), null);
  assert.equal(computeAimGuide(state, null), null);
});

test('14. stepPhysics pocket event includes ballType matching potted ball', () => {
  const state = createGame({ rack: 6 });
  for (const b of state.balls) {
    if (b.type !== 'cue' && b.id !== 'red_1') b.potted = true;
  }
  const cue = state.balls.find((b) => b.type === 'cue');
  const red = state.balls.find((b) => b.id === 'red_1');
  const pocket = POCKETS[2];
  red.x = pocket.x - 18;
  red.y = pocket.y + 18;
  cue.x = red.x - 35;
  cue.y = red.y + 35;
  state.phase = 'aim';

  const angle = Math.atan2(red.y - cue.y, red.x - cue.x);
  assert.equal(strikeCueBall(state, { angle, power: 0.6 }), true);
  const events = [];
  for (let i = 0; i < 600; i++) {
    const res = stepPhysics(state, 1 / 60);
    if (res.events && res.events.length) events.push(...res.events);
    if (!res.moving) break;
  }
  const pocketEv = events.find((e) => e.type === 'pocket' && e.ball === 'red_1');
  assert.ok(pocketEv);
  assert.equal(pocketEv.ballType, 'red');
});
