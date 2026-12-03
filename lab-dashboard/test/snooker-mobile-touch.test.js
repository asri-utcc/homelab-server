const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockElement(id, tag = 'div') {
  const listeners = new Map();
  const classSet = new Set();
  const rect = {
    left: 0,
    top: 0,
    width: id === 'snooker-canvas' || id === 'snooker-canvas-wrap' ? 540 : 100,
    height: id === 'snooker-canvas' || id === 'snooker-canvas-wrap' ? 290 : 100,
  };
  return {
    id,
    tagName: tag.toUpperCase(),
    style: {},
    value: id === 'power-slider' ? '45' : '',
    textContent: '',
    disabled: false,
    hidden: false,
    className: '',
    classList: {
      add: (...cls) => cls.forEach((c) => classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        const shouldAdd = force === undefined ? !classSet.has(c) : Boolean(force);
        if (shouldAdd) classSet.add(c);
        else classSet.delete(c);
        return shouldAdd;
      },
      contains: (c) => classSet.has(c),
    },
    appendChild() {},
    getBoundingClientRect: () => ({ ...rect }),
    setPointerCapture() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      const fns = listeners.get(type) || [];
      const ev = {
        type,
        button: 0,
        pointerId: 1,
        pointerType: 'touch',
        preventDefault() {},
        stopPropagation() {},
        ...event,
      };
      for (const fn of fns) fn(ev);
    },
    getContext() {
      const noop = () => {};
      return {
        save: noop,
        restore: noop,
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arc: noop,
        ellipse: noop,
        rect: noop,
        roundRect: noop,
        fillRect: noop,
        strokeRect: noop,
        fill: noop,
        stroke: noop,
        clip: noop,
        setLineDash: noop,
        fillText: noop,
        createPattern: () => ({}),
        createLinearGradient: () => ({ addColorStop: noop }),
        createRadialGradient: () => ({ addColorStop: noop }),
      };
    },
  };
}

function bootSnookerUi() {
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, createMockElement(id));
    return elements.get(id);
  };

  // Pre-populate key elements matching games.html initial hidden state
  [
    'game-hub-view',
    'game-stage-view',
    'game-catalog-grid',
    'hub-stats-summary',
    'snooker-canvas-wrap',
    'snooker-canvas',
    'btn-back-hub',
    'btn-sound-toggle',
    'btn-rules-modal',
    'btn-close-rules',
    'rules-modal',
    'btn-fullscreen',
    'ctrl-mode',
    'ctrl-ai-level',
    'ctrl-rack',
    'ctrl-aim-assist',
    'btn-new-frame',
    'btn-concede',
    'btn-reposition-cue',
    'sb-p1-card',
    'sb-p2-card',
    'sb-p1-name',
    'sb-p2-name',
    'sb-p1-score',
    'sb-p2-score',
    'sb-p1-frames',
    'sb-p2-frames',
    'sb-break-val',
    'sb-high-break-val',
    'sb-remaining-val',
    'sb-target-pill',
    'sb-status-banner',
    'snooker-potted-tray',
    'snooker-toast',
    'power-slider',
    'power-value',
    'btn-shoot',
    'btn-fine-left',
    'btn-fine-right',
    'spin-pad',
    'spin-dot',
    'spin-label',
    'btn-spin-reset',
    'snooker-frame-modal',
    'frame-modal-title',
    'frame-modal-body',
    'btn-modal-new-frame',
    'btn-modal-back-hub',
  ].forEach(getEl);

  const engineSrc = fs.readFileSync(
    path.join(__dirname, '../public/games/snooker-engine.js'),
    'utf8'
  );
  const uiSrc = fs.readFileSync(
    path.join(__dirname, '../public/games/snooker-ui.js'),
    'utf8'
  );

  let rafCb = null;
  const winListeners = new Map();
  const sandbox = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    performance: { now: () => 1000 },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    history: { replaceState: () => {} },
    requestAnimationFrame: (cb) => {
      rafCb = cb;
      return 1;
    },
    document: {
      fullscreenElement: null,
      getElementById: (id) => getEl(id),
      createElement: (tag) => createMockElement(`dyn-${tag}`, tag),
    },
  };
  sandbox.window = {
    ...sandbox,
    devicePixelRatio: 2,
    location: { hash: '#snooker', pathname: '/games', search: '' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  sandbox.globalThis = sandbox.window;

  vm.createContext(sandbox);
  vm.runInContext(engineSrc, sandbox);
  vm.runInContext(uiSrc, sandbox);

  return { sandbox, elements, getEl, rafCb };
}

test('Mobile touch: tapping/dragging outside D confirms placement and smoothly rotates aim direction without accidental shot', () => {
  const { sandbox, getEl } = bootSnookerUi();
  const canvas = getEl('snooker-canvas');
  const statusBanner = getEl('sb-status-banner');
  const powerSlider = getEl('power-slider');
  const shootBtn = getEl('btn-shoot');

  // Canvas rect is 540x290 (half of 1080x580 table), so clientX * 2 = tableX, clientY * 2 = tableY
  // 1) Initial phase is place_cue. Touch outside D (e.g. near blue spot x=540, y=290 => client 270, 145)
  canvas.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 270, clientY: 145 });
  assert.ok(
    statusBanner.textContent.includes('หมุนทิศทาง'),
    `Expected status banner to enter aim phase after touching table outside D, got: ${statusBanner.textContent}`
  );

  // 2) Drag finger upward on the table to rotate aim counter-clockwise (towards top-right pocket client 480, 40)
  canvas.dispatch('pointermove', { pointerType: 'touch', pointerId: 10, clientX: 480, clientY: 40 });
  canvas.dispatch('pointerup', { pointerType: 'touch', pointerId: 10, clientX: 480, clientY: 40 });

  // Ensure releasing aim drag did NOT accidentally trigger a shot!
  assert.ok(
    !statusBanner.textContent.includes('ลูกกำลังเคลื่อนที่'),
    'Touch aim drag release must not accidentally fire the cue ball'
  );

  // 3) Now fire using the Shoot button and verify the cue ball launches toward top-right (vx > 0, vy < 0)
  let capturedStrike = null;
  const origStrike = sandbox.window.SnookerEngine.strikeCueBall;
  sandbox.window.SnookerEngine.strikeCueBall = (state, opts) => {
    capturedStrike = opts;
    return origStrike(state, opts);
  };

  powerSlider.value = '60';
  powerSlider.dispatch('input');
  shootBtn.dispatch('click');

  assert.ok(capturedStrike, 'Expected shoot button to strike cue ball');
  assert.ok(
    capturedStrike.angle < -0.1 && capturedStrike.angle > -Math.PI / 2,
    `Expected rotated aimAngle toward upper-right quadrant, got ${capturedStrike.angle}`
  );
  assert.equal(capturedStrike.power, 0.6);
});

test('Mobile touch: dragging directly on the cue stick pulls back power and shoots on release', () => {
  const { sandbox, getEl } = bootSnookerUi();
  const canvas = getEl('snooker-canvas');
  const repositionBtn = getEl('btn-reposition-cue');

  // Confirm initial cue placement in D (cue is at x=217, y=316 => clientX=108.5, clientY=158)
  repositionBtn.dispatch('click');

  // Aim horizontally right (angle = 0) by tapping at (x=600, y=316 => clientX=300, clientY=158)
  canvas.dispatch('pointerdown', { pointerType: 'touch', pointerId: 21, clientX: 300, clientY: 158 });
  canvas.dispatch('pointerup', { pointerType: 'touch', pointerId: 21, clientX: 300, clientY: 158 });

  let capturedStrike = null;
  const origStrike = sandbox.window.SnookerEngine.strikeCueBall;
  sandbox.window.SnookerEngine.strikeCueBall = (state, opts) => {
    capturedStrike = opts;
    return origStrike(state, opts);
  };

  // Cue stick lies to the left of cue ball (x < 217, y = 316 => clientX ~ 60, clientY = 158)
  canvas.dispatch('pointerdown', { pointerType: 'touch', pointerId: 22, clientX: 60, clientY: 158 });
  // Pull back left to clientX = 10 (dx in table coords = 120 - 20 = 100 => ~77% power)
  canvas.dispatch('pointermove', { pointerType: 'touch', pointerId: 22, clientX: 10, clientY: 158 });
  canvas.dispatch('pointerup', { pointerType: 'touch', pointerId: 22, clientX: 10, clientY: 158 });

  assert.ok(capturedStrike, 'Expected pulling back on the cue stick and releasing to fire a shot');
  assert.ok(Math.abs(capturedStrike.angle) < 0.05, `Expected horizontal angle ~0, got ${capturedStrike.angle}`);
  assert.ok(capturedStrike.power > 0.5 && capturedStrike.power <= 1, `Expected strong pullback power, got ${capturedStrike.power}`);
});
