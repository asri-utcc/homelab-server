(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else if (typeof root !== 'undefined') {
    root.SnookerEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const TABLE = Object.freeze({
    width: 1080,
    height: 580,
    cushion: 50,
    playLeft: 50,
    playTop: 50,
    playRight: 1030,
    playBottom: 530,
    playW: 980,
    playH: 480,
    centerY: 290,
    ballR: 10.5,
    pocketR: 19,
    middlePocketR: 17.5,
    baulkX: 253,
    dRadius: 80.5
  });

  const BALL_VALUES = Object.freeze({
    cue: 0,
    red: 1,
    yellow: 2,
    green: 3,
    brown: 4,
    blue: 5,
    pink: 6,
    black: 7
  });

  const COLOR_ORDER = Object.freeze(['yellow', 'green', 'brown', 'blue', 'pink', 'black']);

  const SPOTS = Object.freeze({
    yellow: { x: TABLE.baulkX, y: TABLE.centerY + TABLE.dRadius },
    green: { x: TABLE.baulkX, y: TABLE.centerY - TABLE.dRadius },
    brown: { x: TABLE.baulkX, y: TABLE.centerY },
    blue: { x: 540, y: TABLE.centerY },
    pink: { x: 785, y: TABLE.centerY },
    black: { x: 941, y: TABLE.centerY }
  });

  const POCKETS = Object.freeze([
    { id: 'tl', x: TABLE.playLeft + 4, y: TABLE.playTop + 4, r: TABLE.pocketR, captureR: TABLE.pocketR - 2, isMiddle: false },
    { id: 'tm', x: 540, y: TABLE.playTop - 2, r: TABLE.middlePocketR, captureR: TABLE.middlePocketR - 1.5, isMiddle: true },
    { id: 'tr', x: TABLE.playRight - 4, y: TABLE.playTop + 4, r: TABLE.pocketR, captureR: TABLE.pocketR - 2, isMiddle: false },
    { id: 'bl', x: TABLE.playLeft + 4, y: TABLE.playBottom - 4, r: TABLE.pocketR, captureR: TABLE.pocketR - 2, isMiddle: false },
    { id: 'bm', x: 540, y: TABLE.playBottom + 2, r: TABLE.middlePocketR, captureR: TABLE.middlePocketR - 1.5, isMiddle: true },
    { id: 'br', x: TABLE.playRight - 4, y: TABLE.playBottom - 4, r: TABLE.pocketR, captureR: TABLE.pocketR - 2, isMiddle: false }
  ]);

  // Rounded pocket jaws (knuckles) to give realistic pocket entry geometry
  const JAW_CIRCLES = Object.freeze([
    // Top-left
    { x: TABLE.playLeft + 27, y: TABLE.playTop - 2, r: 6 },
    { x: TABLE.playLeft - 2, y: TABLE.playTop + 27, r: 6 },
    // Top-right
    { x: TABLE.playRight - 27, y: TABLE.playTop - 2, r: 6 },
    { x: TABLE.playRight + 2, y: TABLE.playTop + 27, r: 6 },
    // Bottom-left
    { x: TABLE.playLeft + 27, y: TABLE.playBottom + 2, r: 6 },
    { x: TABLE.playLeft - 2, y: TABLE.playBottom - 27, r: 6 },
    // Bottom-right
    { x: TABLE.playRight - 27, y: TABLE.playBottom + 2, r: 6 },
    { x: TABLE.playRight + 2, y: TABLE.playBottom - 27, r: 6 },
    // Top-middle
    { x: 540 - 22, y: TABLE.playTop - 2, r: 5 },
    { x: 540 + 22, y: TABLE.playTop - 2, r: 5 },
    // Bottom-middle
    { x: 540 - 22, y: TABLE.playBottom + 2, r: 5 },
    { x: 540 + 22, y: TABLE.playBottom + 2, r: 5 }
  ]);

  const MAX_SPEED = 1180;
  const SUBSTEPS = 8;
  const BALL_RESTITUTION = 0.94;
  const CUSHION_RESTITUTION = 0.80;
  const STOP_SPEED = 3.5;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function hypot(dx, dy) {
    return Math.hypot(dx, dy);
  }

  function makeBall(id, type, x, y) {
    return {
      id,
      type,
      value: BALL_VALUES[type],
      x,
      y,
      vx: 0,
      vy: 0,
      spinX: 0,
      spinY: 0,
      potted: false
    };
  }

  function buildRackBalls(rackCount) {
    const balls = [];
    const r = TABLE.ballR;
    // Cue ball initial position in D
    balls.push(makeBall('cue', 'cue', TABLE.baulkX - 36, TABLE.centerY + 26));

    // Colors
    for (const color of COLOR_ORDER) {
      const sp = SPOTS[color];
      balls.push(makeBall(color, color, sp.x, sp.y));
    }

    // Reds triangle behind pink
    const count = rackCount === 6 ? 6 : rackCount === 10 ? 10 : 15;
    const rows = count === 6 ? 3 : count === 10 ? 4 : 5;
    const apexX = SPOTS.pink.x + r * 2.25;
    const dx = r * Math.sqrt(3) + 0.35;
    const dy = r * 2 + 0.35;

    let redIdx = 1;
    for (let col = 0; col < rows; col++) {
      const colX = apexX + col * dx;
      const startY = TABLE.centerY - (col * dy) / 2;
      for (let row = 0; row <= col; row++) {
        if (redIdx > count) break;
        balls.push(makeBall(`red_${redIdx}`, 'red', colX, startY + row * dy));
        redIdx++;
      }
    }

    return balls;
  }

  function createGame(options = {}) {
    const mode = options.mode === '2p' || options.mode === 'practice' ? options.mode : 'ai';
    const rack = options.rack === 6 || options.rack === 10 ? options.rack : 15;
    const aiLevel = options.aiLevel === 'easy' || options.aiLevel === 'pro' ? options.aiLevel : 'medium';
    const names = Array.isArray(options.playerNames) ? options.playerNames : [];
    const p1Name = names[0] || 'Player 1';
    const p2Name = names[1] || (mode === 'ai' ? `AI (${aiLevel.toUpperCase()})` : mode === 'practice' ? 'Practice' : 'Player 2');

    const state = {
      mode,
      rack,
      aiLevel,
      players: [
        { name: p1Name, score: 0, framesWon: 0, highBreak: 0 },
        { name: p2Name, score: 0, framesWon: 0, highBreak: 0 }
      ],
      activePlayer: 0,
      currentBreak: 0,
      phase: 'place_cue', // 'place_cue' | 'aim' | 'shooting' | 'frame_over'
      targetMode: 'red', // 'red' | 'color' | 'clearance'
      clearanceIndex: 0,
      balls: [],
      pottedInFrame: [],
      history: [],
      lastResolution: null,
      frameOver: false,
      winner: null,
      respottedBlack: false,
      shot: null
    };

    resetFrame(state, options);
    return state;
  }

  function resetFrame(state, options = {}) {
    if (options.mode) state.mode = options.mode;
    if (options.rack) state.rack = options.rack;
    if (options.aiLevel) state.aiLevel = options.aiLevel;

    state.players[0].score = 0;
    state.players[1].score = 0;
    state.activePlayer = 0;
    state.currentBreak = 0;
    state.phase = 'place_cue';
    state.targetMode = 'red';
    state.clearanceIndex = 0;
    state.balls = buildRackBalls(state.rack);
    state.pottedInFrame = [];
    state.history = [];
    state.lastResolution = null;
    state.frameOver = false;
    state.winner = null;
    state.respottedBlack = false;
    state.shot = null;
    return state;
  }

  function getCueBall(state) {
    return state.balls.find((b) => b.type === 'cue');
  }

  function isPointFree(state, x, y, ignoreBallId = null, minGap = 1) {
    const minDist = TABLE.ballR * 2 + minGap;
    for (const b of state.balls) {
      if (b.potted || b.id === ignoreBallId) continue;
      if (hypot(b.x - x, b.y - y) < minDist) return false;
    }
    return true;
  }

  function isValidCuePlacement(state, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (x > TABLE.baulkX) return false;
    if (x < TABLE.playLeft + TABLE.ballR || y < TABLE.playTop + TABLE.ballR || y > TABLE.playBottom - TABLE.ballR) {
      return false;
    }
    if (hypot(x - TABLE.baulkX, y - TABLE.centerY) > TABLE.dRadius) return false;
    return isPointFree(state, x, y, 'cue', 1);
  }

  function placeCueBall(state, x, y) {
    if (!isValidCuePlacement(state, x, y)) return false;
    const cue = getCueBall(state);
    if (!cue) return false;
    cue.x = x;
    cue.y = y;
    cue.vx = 0;
    cue.vy = 0;
    cue.potted = false;
    return true;
  }

  function confirmCuePlacement(state) {
    if (state.phase === 'place_cue') {
      state.phase = 'aim';
    }
    return state.phase;
  }

  function getLegalTargets(state) {
    if (state.frameOver) return [];
    if (state.respottedBlack) return ['black'];
    const redsLeft = state.balls.some((b) => !b.potted && b.type === 'red');
    if (state.targetMode === 'red') {
      return redsLeft ? ['red'] : [COLOR_ORDER[state.clearanceIndex] || 'black'];
    }
    if (state.targetMode === 'color') {
      return [...COLOR_ORDER];
    }
    return [COLOR_ORDER[state.clearanceIndex] || 'black'];
  }

  function getRemainingPoints(state) {
    if (state.frameOver) return 0;
    if (state.respottedBlack) return 7;
    const reds = state.balls.filter((b) => !b.potted && b.type === 'red').length;
    let pts = reds * 8;
    for (let i = state.clearanceIndex; i < COLOR_ORDER.length; i++) {
      const c = COLOR_ORDER[i];
      const b = state.balls.find((x) => x.type === c);
      if (b && !b.potted) pts += BALL_VALUES[c];
    }
    return pts;
  }

  function strikeCueBall(state, opts) {
    const { angle, power, spinX = 0, spinY = 0 } = opts || {};
    const a = Number(angle);
    if (!Number.isFinite(a)) return false;
    if (state.frameOver) return false;
    if (state.phase !== 'aim' && state.phase !== 'place_cue') return false;
    const cue = getCueBall(state);
    if (!cue || cue.potted) return false;

    const p = clamp(Number(power) || 0, 0.03, 1);
    const sx = clamp(Number(spinX) || 0, -1, 1);
    const sy = clamp(Number(spinY) || 0, -1, 1);
    const speed = p * MAX_SPEED;

    cue.vx = Math.cos(a) * speed;
    cue.vy = Math.sin(a) * speed;
    cue.spinX = sx;
    cue.spinY = sy;

    state.phase = 'shooting';
    state.shot = {
      firstHit: null,
      potted: [],
      cuePotted: false,
      legalTargetsAtStart: getLegalTargets(state),
      cueSpinApplied: false
    };
    return true;
  }

  function inPocketMouthX(x, y) {
    // Top or bottom rail pocket openings
    if (Math.abs(x - 540) < 20) return true;
    if (x < TABLE.playLeft + 25 || x > TABLE.playRight - 25) return true;
    return false;
  }

  function inPocketMouthY(x, y) {
    // Left or right rail pocket openings
    if (y < TABLE.playTop + 25 || y > TABLE.playBottom - 25) return true;
    return false;
  }

  function stepPhysics(state, dtSec = 1 / 60) {
    if (state.phase !== 'shooting') {
      return { moving: false, events: [] };
    }

    const dt = clamp(dtSec, 0.001, 0.033);
    const subDt = dt / SUBSTEPS;
    const events = [];
    const r = TABLE.ballR;

    for (let step = 0; step < SUBSTEPS; step++) {
      // 1. Integrate positions + friction + gentle swerve
      for (const b of state.balls) {
        if (b.potted) continue;
        const speed = hypot(b.vx, b.vy);
        if (speed < STOP_SPEED) {
          b.vx = 0;
          b.vy = 0;
          b.spinX = 0;
          b.spinY = 0;
          continue;
        }

        // Subtle swerve from side english when ball is moving
        if (b.type === 'cue' && Math.abs(b.spinX) > 0.02) {
          const swerve = b.spinX * 14 * subDt;
          const nx = -b.vy / speed;
          const ny = b.vx / speed;
          b.vx += nx * swerve;
          b.vy += ny * swerve;
        }

        b.x += b.vx * subDt;
        b.y += b.vy * subDt;

        // Cloth friction: sliding vs rolling
        const decel = speed > 220 ? 225 : 165;
        const newSpeed = Math.max(0, speed - decel * subDt);
        const ratio = newSpeed / speed;
        b.vx *= ratio;
        b.vy *= ratio;
      }

      // 2. Ball-to-ball collisions
      for (let i = 0; i < state.balls.length; i++) {
        const a = state.balls[i];
        if (a.potted) continue;
        for (let j = i + 1; j < state.balls.length; j++) {
          const b = state.balls[j];
          if (b.potted) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = hypot(dx, dy);
          const minDist = r * 2;
          if (dist > 0 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;

            // Positional correction
            const overlap = (minDist - dist) * 0.5;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;

            if (velAlongNormal < 0) {
              const jImpulse = (-(1 + BALL_RESTITUTION) * velAlongNormal) / 2;
              a.vx -= jImpulse * nx;
              a.vy -= jImpulse * ny;
              b.vx += jImpulse * nx;
              b.vy += jImpulse * ny;

              // Track first hit & apply Follow/Draw spin on cue ball's first impact
              if (state.shot && (a.type === 'cue' || b.type === 'cue')) {
                const cue = a.type === 'cue' ? a : b;
                const other = a.type === 'cue' ? b : a;
                if (!state.shot.firstHit) {
                  state.shot.firstHit = other.type;
                }
                if (!state.shot.cueSpinApplied && Math.abs(cue.spinY) > 0.02) {
                  state.shot.cueSpinApplied = true;
                  const dirX = a.type === 'cue' ? nx : -nx;
                  const dirY = a.type === 'cue' ? ny : -ny;
                  const impactMag = Math.abs(velAlongNormal);
                  const spinImpulse = cue.spinY * impactMag * 0.52;
                  cue.vx += dirX * spinImpulse;
                  cue.vy += dirY * spinImpulse;
                }
              }

              const intensity = clamp(Math.abs(velAlongNormal) / 700, 0.08, 1);
              events.push({ type: 'ball', intensity, ball: a.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
            }
          }
        }
      }

      // 3. Cushion & Pocket Jaw collisions
      for (const b of state.balls) {
        if (b.potted) continue;

        // Check pocket capture first
        let pottedNow = false;
        for (const p of POCKETS) {
          if (hypot(b.x - p.x, b.y - p.y) < p.captureR) {
            b.potted = true;
            b.vx = 0;
            b.vy = 0;
            pottedNow = true;
            if (state.shot) {
              if (b.type === 'cue') state.shot.cuePotted = true;
              else state.shot.potted.push(b);
            }
            events.push({ type: 'pocket', intensity: 0.85, ball: b.id, ballType: b.type, x: p.x, y: p.y });
            break;
          }
        }
        if (pottedNow) continue;

        // Jaw circles
        for (const jaw of JAW_CIRCLES) {
          const dx = b.x - jaw.x;
          const dy = b.y - jaw.y;
          const dist = hypot(dx, dy);
          const minDist = r + jaw.r;
          if (dist > 0 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            b.x = jaw.x + nx * minDist;
            b.y = jaw.y + ny * minDist;
            const vn = b.vx * nx + b.vy * ny;
            if (vn < 0) {
              b.vx -= (1 + CUSHION_RESTITUTION) * vn * nx;
              b.vy -= (1 + CUSHION_RESTITUTION) * vn * ny;
              events.push({ type: 'cushion', intensity: clamp(Math.abs(vn) / 600, 0.1, 1), ball: b.id, x: b.x, y: b.y });
            }
          }
        }

        // Straight cushions (skipping pocket mouths)
        if (b.x - r < TABLE.playLeft && !inPocketMouthY(b.x, b.y)) {
          b.x = TABLE.playLeft + r;
          const impact = Math.abs(b.vx);
          b.vx = Math.abs(b.vx) * CUSHION_RESTITUTION;
          if (b.type === 'cue' && Math.abs(b.spinX) > 0.02) {
            b.vy += b.spinX * impact * 0.24;
            b.spinX *= 0.4;
          }
          events.push({ type: 'cushion', intensity: clamp(impact / 600, 0.1, 1), ball: b.id, x: b.x, y: b.y });
        } else if (b.x + r > TABLE.playRight && !inPocketMouthY(b.x, b.y)) {
          b.x = TABLE.playRight - r;
          const impact = Math.abs(b.vx);
          b.vx = -Math.abs(b.vx) * CUSHION_RESTITUTION;
          if (b.type === 'cue' && Math.abs(b.spinX) > 0.02) {
            b.vy -= b.spinX * impact * 0.24;
            b.spinX *= 0.4;
          }
          events.push({ type: 'cushion', intensity: clamp(impact / 600, 0.1, 1), ball: b.id, x: b.x, y: b.y });
        }

        if (b.y - r < TABLE.playTop && !inPocketMouthX(b.x, b.y)) {
          b.y = TABLE.playTop + r;
          const impact = Math.abs(b.vy);
          b.vy = Math.abs(b.vy) * CUSHION_RESTITUTION;
          if (b.type === 'cue' && Math.abs(b.spinX) > 0.02) {
            b.vx -= b.spinX * impact * 0.24;
            b.spinX *= 0.4;
          }
          events.push({ type: 'cushion', intensity: clamp(impact / 600, 0.1, 1), ball: b.id, x: b.x, y: b.y });
        } else if (b.y + r > TABLE.playBottom && !inPocketMouthX(b.x, b.y)) {
          b.y = TABLE.playBottom - r;
          const impact = Math.abs(b.vy);
          b.vy = -Math.abs(b.vy) * CUSHION_RESTITUTION;
          if (b.type === 'cue' && Math.abs(b.spinX) > 0.02) {
            b.vx += b.spinX * impact * 0.24;
            b.spinX *= 0.4;
          }
          events.push({ type: 'cushion', intensity: clamp(impact / 600, 0.1, 1), ball: b.id, x: b.x, y: b.y });
        }
      }
    }

    const anyMoving = state.balls.some((b) => !b.potted && (Math.abs(b.vx) >= STOP_SPEED || Math.abs(b.vy) >= STOP_SPEED));
    if (!anyMoving) {
      resolveShot(state);
      return { moving: false, events };
    }
    return { moving: true, events };
  }

  function respotBall(state, ball) {
    if (!ball || ball.type === 'red' || ball.type === 'cue') return false;
    ball.potted = false;
    ball.vx = 0;
    ball.vy = 0;

    // 1. Own spot
    const own = SPOTS[ball.type];
    if (isPointFree(state, own.x, own.y, ball.id, 0.5)) {
      ball.x = own.x;
      ball.y = own.y;
      return true;
    }

    // 2. Highest value color spot available
    for (let i = COLOR_ORDER.length - 1; i >= 0; i--) {
      const sp = SPOTS[COLOR_ORDER[i]];
      if (isPointFree(state, sp.x, sp.y, ball.id, 0.5)) {
        ball.x = sp.x;
        ball.y = sp.y;
        return true;
      }
    }

    // 3. Nearest to top cushion along centerline toward own spot
    for (let x = TABLE.playRight - TABLE.ballR - 2; x >= TABLE.playLeft + TABLE.ballR + 2; x -= 2) {
      if (isPointFree(state, x, TABLE.centerY, ball.id, 0.5)) {
        ball.x = x;
        ball.y = TABLE.centerY;
        return true;
      }
    }
    return false;
  }

  function resolveShot(state) {
    const shot = state.shot || { firstHit: null, potted: [], cuePotted: false, legalTargetsAtStart: getLegalTargets(state) };
    state.shot = null;

    const legal = shot.legalTargetsAtStart;
    const potted = shot.potted;
    const active = state.activePlayer;
    const opponent = active === 0 ? 1 : 0;

    let foul = false;
    let foulPoints = 4;

    if (shot.cuePotted) {
      foul = true;
    }
    if (!shot.firstHit) {
      foul = true;
    } else if (!legal.includes(shot.firstHit)) {
      foul = true;
      foulPoints = Math.max(foulPoints, BALL_VALUES[shot.firstHit] || 4);
    }

    for (const b of potted) {
      if (!legal.includes(b.type)) {
        foul = true;
        foulPoints = Math.max(foulPoints, b.value || 4);
      }
    }

    // Respotted black tie-breaker resolution
    if (state.respottedBlack) {
      if (foul) {
        state.players[opponent].score += 7;
        state.frameOver = true;
        state.winner = opponent;
        state.players[opponent].framesWon += 1;
        state.phase = 'frame_over';
        state.lastResolution = {
          foul: true,
          foulPoints: 7,
          pointsScored: 0,
          switchTurn: true,
          ballInHand: false,
          frameOver: true,
          summaryTh: `ฟาวล์ชิงดำ! ${state.players[opponent].name} ชนะเฟรม`
        };
        return state.lastResolution;
      }
      if (potted.some((b) => b.type === 'black')) {
        state.players[active].score += 7;
        state.frameOver = true;
        state.winner = active;
        state.players[active].framesWon += 1;
        state.phase = 'frame_over';
        state.lastResolution = {
          foul: false,
          foulPoints: 0,
          pointsScored: 7,
          switchTurn: false,
          ballInHand: false,
          frameOver: true,
          summaryTh: `${state.players[active].name} แทงดำลงหลุม ชนะเฟรม!`
        };
        return state.lastResolution;
      }
      if (state.mode !== 'practice') state.activePlayer = opponent;
      state.phase = 'aim';
      state.lastResolution = {
        foul: false,
        foulPoints: 0,
        pointsScored: 0,
        switchTurn: state.mode !== 'practice',
        ballInHand: false,
        frameOver: false,
        summaryTh: 'ชิงดำยังไม่ลง สลับตา'
      };
      return state.lastResolution;
    }

    const redsRemainingAfter = state.balls.some((b) => !b.potted && b.type === 'red');

    if (foul) {
      if (state.mode !== 'practice') {
        state.players[opponent].score += foulPoints;
      }
      state.currentBreak = 0;

      // Respot any colors potted on a foul (and reds stay down)
      for (const b of potted) {
        if (b.type !== 'red') respotBall(state, b);
      }

      if (!redsRemainingAfter && state.targetMode !== 'clearance') {
        state.targetMode = 'clearance';
        state.clearanceIndex = 0;
        while (state.clearanceIndex < COLOR_ORDER.length) {
          const c = COLOR_ORDER[state.clearanceIndex];
          const ball = state.balls.find((x) => x.type === c);
          if (ball && !ball.potted) break;
          state.clearanceIndex++;
        }
      } else if (redsRemainingAfter) {
        state.targetMode = 'red';
      }

      if (state.mode !== 'practice') {
        state.activePlayer = opponent;
      }

      if (shot.cuePotted) {
        const cue = getCueBall(state);
        if (cue) {
          cue.potted = false;
          cue.x = TABLE.baulkX - 36;
          cue.y = TABLE.centerY;
          if (!isValidCuePlacement(state, cue.x, cue.y)) {
            cue.x = TABLE.baulkX - 24;
            cue.y = TABLE.centerY + 30;
          }
        }
        state.phase = 'place_cue';
      } else {
        state.phase = 'aim';
      }

      state.lastResolution = {
        foul: true,
        foulPoints,
        pointsScored: 0,
        breakMilestone: null,
        switchTurn: state.mode !== 'practice',
        ballInHand: shot.cuePotted,
        frameOver: false,
        summaryTh: `ฟาวล์! เสีย ${foulPoints} แต้ม${shot.cuePotted ? ' (วางลูกขาวใน D)' : ''}`
      };
      return state.lastResolution;
    }

    // Legal shot
    let pointsScored = 0;
    for (const b of potted) {
      pointsScored += b.value;
      state.pottedInFrame.push(b.type);
    }

    if (pointsScored > 0) {
      state.players[active].score += pointsScored;
      state.currentBreak += pointsScored;
      if (state.currentBreak > state.players[active].highBreak) {
        state.players[active].highBreak = state.currentBreak;
      }

      if (state.targetMode === 'red') {
        // Potted red(s) -> next target is color
        state.targetMode = 'color';
      } else if (state.targetMode === 'color') {
        // Potted color while reds existed (or just after last red) -> respot color
        for (const b of potted) {
          if (b.type !== 'red') respotBall(state, b);
        }
        if (redsRemainingAfter) {
          state.targetMode = 'red';
        } else {
          state.targetMode = 'clearance';
          state.clearanceIndex = 0;
        }
      } else if (state.targetMode === 'clearance') {
        state.clearanceIndex += potted.length;
      }
    } else {
      // No pot -> end break, switch turn
      state.currentBreak = 0;
      if (redsRemainingAfter) {
        state.targetMode = 'red';
      } else {
        state.targetMode = 'clearance';
      }
      if (state.mode !== 'practice') {
        state.activePlayer = opponent;
      }
    }

    // Check frame end (clearance finished)
    const allColorsDown = COLOR_ORDER.every((c) => {
      const b = state.balls.find((x) => x.type === c);
      return !b || b.potted;
    });

    if (!redsRemainingAfter && allColorsDown) {
      if (state.players[0].score === state.players[1].score && state.mode !== 'practice') {
        state.respottedBlack = true;
        const black = state.balls.find((x) => x.type === 'black');
        if (black) respotBall(state, black);
        const cue = getCueBall(state);
        if (cue) {
          cue.potted = false;
          cue.x = TABLE.baulkX - 36;
          cue.y = TABLE.centerY + 26;
        }
        state.phase = 'place_cue';
        state.lastResolution = {
          foul: false,
          foulPoints: 0,
          pointsScored,
          switchTurn: false,
          ballInHand: true,
          frameOver: false,
          summaryTh: 'แต้มเสมอ! ตั้งดำชิงดำ (วางลูกขาวใน D)'
        };
        return state.lastResolution;
      }

      state.frameOver = true;
      state.phase = 'frame_over';
      const w = state.players[0].score >= state.players[1].score ? 0 : 1;
      state.winner = w;
      state.players[w].framesWon += 1;
      state.lastResolution = {
        foul: false,
        foulPoints: 0,
        pointsScored,
        switchTurn: false,
        ballInHand: false,
        frameOver: true,
        summaryTh: `จบเฟรม! ${state.players[w].name} ชนะ (${state.players[0].score} - ${state.players[1].score})`
      };
      return state.lastResolution;
    }

    state.phase = 'aim';
    const milestone = state.currentBreak >= 100 ? 'Century Break!' : state.currentBreak >= 50 ? '50+ Break!' : null;
    state.lastResolution = {
      foul: false,
      foulPoints: 0,
      pointsScored,
      breakMilestone: milestone,
      switchTurn: pointsScored === 0 && state.mode !== 'practice',
      ballInHand: false,
      frameOver: false,
      summaryTh: pointsScored > 0
        ? `ลง ${pointsScored} แต้ม (เบรก ${state.currentBreak})`
        : 'ไม่ลง สลับตา'
    };
    return state.lastResolution;
  }

  function raycastSweptCircle(state, startX, startY, dirX, dirY, ignoreIds = []) {
    const r = TABLE.ballR;
    let bestT = Infinity;
    let hitType = 'cushion';
    let hitBall = null;
    let hitNormal = { x: 0, y: 0 };

    // 1. Cushions
    if (dirX < -1e-6) {
      const t = (TABLE.playLeft + r - startX) / dirX;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
        hitNormal = { x: 1, y: 0 };
      }
    } else if (dirX > 1e-6) {
      const t = (TABLE.playRight - r - startX) / dirX;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
        hitNormal = { x: -1, y: 0 };
      }
    }

    if (dirY < -1e-6) {
      const t = (TABLE.playTop + r - startY) / dirY;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
        hitNormal = { x: 0, y: 1 };
      }
    } else if (dirY > 1e-6) {
      const t = (TABLE.playBottom - r - startY) / dirY;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
        hitNormal = { x: 0, y: -1 };
      }
    }

    // 2. Balls (swept circle radius 2*r)
    const combinedR = r * 2;
    const combinedR2 = combinedR * combinedR;
    for (const b of state.balls) {
      if (b.potted || ignoreIds.includes(b.id)) continue;
      const ocX = startX - b.x;
      const ocY = startY - b.y;
      const proj = ocX * dirX + ocY * dirY;
      const c = ocX * ocX + ocY * ocY - combinedR2;
      const disc = proj * proj - c;
      if (disc >= 0) {
        const t = -proj - Math.sqrt(disc);
        if (t > 0 && t < bestT) {
          bestT = t;
          hitType = 'ball';
          hitBall = b;
        }
      }
    }

    if (!Number.isFinite(bestT)) bestT = 0;
    const gx = startX + dirX * bestT;
    const gy = startY + dirY * bestT;
    return { t: bestT, hitType, hitBall, ghost: { x: gx, y: gy }, normal: hitNormal };
  }

  function computeAimGuide(state, opts) {
    const { angle, spinX = 0, spinY = 0, level = 'full' } = opts || {};
    const a = Number(angle);
    if (!Number.isFinite(a)) return null;
    const cue = getCueBall(state);
    if (!cue || level === 'off') return null;

    const dirX = Math.cos(a);
    const dirY = Math.sin(a);
    const hit = raycastSweptCircle(state, cue.x, cue.y, dirX, dirY, ['cue']);
    const legalTargets = getLegalTargets(state);

    if (hit.hitType === 'ball' && hit.hitBall) {
      const tb = hit.hitBall;
      const objDx = tb.x - hit.ghost.x;
      const objDy = tb.y - hit.ghost.y;
      const objLen = hypot(objDx, objDy) || 1;
      const objDirX = objDx / objLen;
      const objDirY = objDy / objLen;

      const objRay = raycastSweptCircle(state, tb.x, tb.y, objDirX, objDirY, ['cue', tb.id]);
      let objectHitsPocket = null;
      for (const p of POCKETS) {
        if (hypot(objRay.ghost.x - p.x, objRay.ghost.y - p.y) <= p.r + 6) {
          objectHitsPocket = p;
          break;
        }
      }

      // Cue deflection path (tangent line adjusted by spinY)
      let tangX = -objDirY;
      let tangY = objDirX;
      if (tangX * dirX + tangY * dirY < 0) {
        tangX = -tangX;
        tangY = -tangY;
      }
      const deflX = tangX + objDirX * (spinY * 0.55);
      const deflY = tangY + objDirY * (spinY * 0.55);
      const deflLen = hypot(deflX, deflY) || 1;
      const deflLenPx = level === 'full' ? 140 : 70;

      return {
        cueStart: { x: cue.x, y: cue.y },
        hitType: 'ball',
        ghost: hit.ghost,
        targetBall: tb,
        isLegalTarget: legalTargets.includes(tb.type),
        objectPath: [
          { x: tb.x, y: tb.y },
          objRay.ghost
        ],
        objectHitsPocket,
        cueDeflectPath: [
          hit.ghost,
          { x: hit.ghost.x + (deflX / deflLen) * deflLenPx, y: hit.ghost.y + (deflY / deflLen) * deflLenPx }
        ],
        cushionBouncePath: null
      };
    }

    // Cushion hit -> compute bounce with spinX
    let reflX = dirX;
    let reflY = dirY;
    if (hit.normal.x !== 0) {
      reflX = -dirX;
      reflY = dirY + spinX * 0.24 * (hit.normal.x > 0 ? 1 : -1);
    } else if (hit.normal.y !== 0) {
      reflY = -dirY;
      reflX = dirX + spinX * 0.24 * (hit.normal.y > 0 ? -1 : 1);
    }
    const rLen = hypot(reflX, reflY) || 1;
    reflX /= rLen;
    reflY /= rLen;

    const bounceHit = raycastSweptCircle(state, hit.ghost.x, hit.ghost.y, reflX, reflY, ['cue']);

    return {
      cueStart: { x: cue.x, y: cue.y },
      hitType: 'cushion',
      ghost: hit.ghost,
      targetBall: null,
      isLegalTarget: false,
      objectPath: null,
      objectHitsPocket: null,
      cueDeflectPath: null,
      cushionBouncePath: [hit.ghost, bounceHit.ghost]
    };
  }

  function isPathClear(state, x1, y1, x2, y2, ignoreIds = []) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = hypot(dx, dy);
    if (len < 1) return true;
    const ux = dx / len;
    const uy = dy / len;
    const minDist = TABLE.ballR * 2 - 0.5;

    for (const b of state.balls) {
      if (b.potted || ignoreIds.includes(b.id)) continue;
      const px = b.x - x1;
      const py = b.y - y1;
      const proj = px * ux + py * uy;
      if (proj <= 0 || proj >= len) continue;
      const perp = Math.abs(px * uy - py * ux);
      if (perp < minDist) return false;
    }
    return true;
  }

  function computeAiShot(state) {
    const cue = getCueBall(state);
    if (!cue) return { angle: 0, power: 0.4, spinX: 0, spinY: 0 };

    const legal = getLegalTargets(state);
    const candidates = state.balls.filter((b) => !b.potted && legal.includes(b.type));

    let bestShot = null;
    let bestScore = -Infinity;

    for (const ball of candidates) {
      for (const pocket of POCKETS) {
        const toPocketX = pocket.x - ball.x;
        const toPocketY = pocket.y - ball.y;
        const distToPocket = hypot(toPocketX, toPocketY);
        if (distToPocket < 1) continue;
        const px = toPocketX / distToPocket;
        const py = toPocketY / distToPocket;

        const ghostX = ball.x - px * (TABLE.ballR * 2);
        const ghostY = ball.y - py * (TABLE.ballR * 2);

        const toGhostX = ghostX - cue.x;
        const toGhostY = ghostY - cue.y;
        const distToGhost = hypot(toGhostX, toGhostY);
        if (distToGhost < 1) continue;
        const cx = toGhostX / distToGhost;
        const cy = toGhostY / distToGhost;

        const dot = cx * px + cy * py;
        const cutAngleDeg = (Math.acos(clamp(dot, -1, 1)) * 180) / Math.PI;
        if (cutAngleDeg > 72) continue;

        if (!isPathClear(state, cue.x, cue.y, ghostX, ghostY, ['cue', ball.id])) continue;
        if (!isPathClear(state, ball.x, ball.y, pocket.x, pocket.y, ['cue', ball.id])) continue;

        const score = ball.value * 18 - cutAngleDeg * 1.4 - (distToGhost + distToPocket) * 0.08;
        if (score > bestScore) {
          bestScore = score;
          const angle = Math.atan2(toGhostY, toGhostX);
          const power = clamp(0.28 + (distToGhost + distToPocket) / 1700, 0.28, 0.88);
          const spinY = state.aiLevel === 'pro' ? (cutAngleDeg < 25 ? 0.35 : -0.25) : 0;
          bestShot = { angle, power, spinX: 0, spinY };
        }
      }
    }

    if (!bestShot) {
      // Safety shot: tap a legal ball gently or send cue toward baulk
      const target = candidates[0];
      const angle = target
        ? Math.atan2(target.y - cue.y, target.x - cue.x)
        : Math.atan2(TABLE.centerY - cue.y, TABLE.baulkX - 40 - cue.x);
      return { angle, power: 0.25, spinX: 0, spinY: 0 };
    }

    const jitterDeg = state.aiLevel === 'easy' ? 2.2 : state.aiLevel === 'medium' ? 0.85 : 0.25;
    const jitterRad = (((Math.random() * 2 - 1) * jitterDeg) * Math.PI) / 180;
    bestShot.angle += jitterRad;
    return bestShot;
  }

  function concedeFrame(state) {
    if (state.frameOver) return state;
    const winner = state.activePlayer === 0 ? 1 : 0;
    state.frameOver = true;
    state.winner = winner;
    state.players[winner].framesWon += 1;
    state.phase = 'frame_over';
    state.lastResolution = {
      foul: false,
      foulPoints: 0,
      pointsScored: 0,
      switchTurn: false,
      ballInHand: false,
      frameOver: true,
      summaryTh: `${state.players[state.activePlayer].name} ยอมแพ้เฟรม — ${state.players[winner].name} ชนะ`
    };
    return state;
  }

  return {
    TABLE,
    BALL_VALUES,
    COLOR_ORDER,
    SPOTS,
    POCKETS,
    JAW_CIRCLES,
    createGame,
    resetFrame,
    isValidCuePlacement,
    placeCueBall,
    confirmCuePlacement,
    strikeCueBall,
    stepPhysics,
    resolveShot,
    respotBall,
    computeAimGuide,
    getLegalTargets,
    getRemainingPoints,
    concedeFrame,
    computeAiShot
  };
});
