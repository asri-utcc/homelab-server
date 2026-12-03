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
    value: id === 'power-slider' || id === 'fit-power-slider' ? '45' : '',
    textContent: '',
    disabled: false,
    hidden: false,
    className: '',
    setAttribute() {},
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
    _setRect(next) {
      Object.assign(rect, next);
    },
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

function loadUi({ innerWidth, innerHeight } = {}) {
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, createMockElement(id));
    return elements.get(id);
  };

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
    'btn-fit-table',
    'btn-fit-float',
    'fit-hud',
    'fit-power-slider',
    'fit-power-value',
    'btn-fit-shoot',
    'btn-fit-exit',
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
    requestAnimationFrame: () => 1,
    document: {
      fullscreenElement: null,
      body: createMockElement('body'),
      getElementById: (id) => getEl(id),
      createElement: (tag) => createMockElement(`dyn-${tag}`, tag),
      addEventListener() {},
    },
  };
  sandbox.window = {
    ...sandbox,
    innerWidth,
    innerHeight,
    devicePixelRatio: 2,
    location: { hash: '#snooker', pathname: '/games', search: '' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  sandbox.globalThis = sandbox.window;

  vm.createContext(sandbox);
  vm.runInContext(engineSrc, sandbox, { filename: 'snooker-engine.js' });
  vm.runInContext(uiSrc, sandbox, { filename: 'snooker-ui.js' });

  return { sandbox, getEl };
}

test('clicking btn-fit-table toggles is-table-fit on game-stage-view', () => {
  const { getEl } = loadUi({ innerWidth: 844, innerHeight: 390 });
  const stage = getEl('game-stage-view');
  const btn = getEl('btn-fit-table');

  assert.equal(stage.classList.contains('is-table-fit'), false);
  btn.dispatch('click');
  assert.equal(stage.classList.contains('is-table-fit'), true);
  btn.dispatch('click');
  assert.equal(stage.classList.contains('is-table-fit'), false);
});

test('landscape fit mode (844x390) does not rotate and fits height <= 390', () => {
  const { sandbox, getEl } = loadUi({ innerWidth: 844, innerHeight: 390 });
  const fit = sandbox.window.__snookerFit;
  const canvas = getEl('snooker-canvas');

  fit.setTableFit(true);
  assert.equal(fit.isRotated(), false);
  assert.ok(parseFloat(canvas.style.height) <= 390);
  assert.equal(canvas.style.transform || '', '');
});

test('portrait fit mode (390x844) rotates 90deg and fits rotated bounds', () => {
  const { sandbox, getEl } = loadUi({ innerWidth: 390, innerHeight: 844 });
  const fit = sandbox.window.__snookerFit;
  const canvas = getEl('snooker-canvas');

  fit.setTableFit(true);
  assert.equal(fit.isRotated(), true);
  assert.ok(String(canvas.style.transform).includes('rotate(90deg)'));
  assert.ok(parseFloat(canvas.style.width) <= 844);
  assert.ok(parseFloat(canvas.style.height) <= 390);
});

test('clientToTable maps rotated portrait coordinates accurately', () => {
  const { sandbox, getEl } = loadUi({ innerWidth: 390, innerHeight: 844 });
  const fit = sandbox.window.__snookerFit;
  const canvas = getEl('snooker-canvas');

  fit.setTableFit(true);
  canvas._setRect({ left: 0, top: 0, width: 290, height: 540 });

  const p1 = fit.clientToTable(290, 0);
  assert.ok(Math.abs(p1.x - 0) <= 1);
  assert.ok(Math.abs(p1.y - 0) <= 1);

  const p2 = fit.clientToTable(0, 540);
  assert.ok(Math.abs(p2.x - 1080) <= 1);
  assert.ok(Math.abs(p2.y - 580) <= 1);

  const p3 = fit.clientToTable(145, 270);
  assert.ok(Math.abs(p3.x - 540) <= 1);
  assert.ok(Math.abs(p3.y - 290) <= 1);
});

test('setTableFit(false) exits fit mode and clears transform', () => {
  const { sandbox, getEl } = loadUi({ innerWidth: 390, innerHeight: 844 });
  const fit = sandbox.window.__snookerFit;
  const canvas = getEl('snooker-canvas');

  fit.setTableFit(true);
  assert.equal(fit.isFit(), true);
  fit.setTableFit(false);
  assert.equal(fit.isFit(), false);
  assert.equal(canvas.style.transform || '', '');
});

test('fit-power-slider input syncs power-slider and power-value', () => {
  const { getEl } = loadUi({ innerWidth: 844, innerHeight: 390 });
  const fitSlider = getEl('fit-power-slider');
  const mainSlider = getEl('power-slider');
  const mainVal = getEl('power-value');

  fitSlider.value = '80';
  fitSlider.dispatch('input');
  assert.ok(mainSlider.value === '80' || String(mainVal.textContent).includes('80'));
});
