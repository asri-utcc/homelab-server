'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const core = require('../lib/browser-core');
const { buildMouseTrajectory, mouseButtonMask } = require('../lib/session-daemon');

test('session-daemon: buildMouseTrajectory returns exact endpoint for short distance', () => {
  const pts = buildMouseTrajectory(100, 200, 101, 201);
  assert.deepEqual(pts, [{ x: 101, y: 201 }]);
});

test('session-daemon: buildMouseTrajectory generates smooth multi-step path ending at target', () => {
  const pts = buildMouseTrajectory(50, 80, 954, 639, { minSteps: 4, maxSteps: 9, pxPerStep: 60 });
  assert.ok(pts.length >= 4 && pts.length <= 9, `unexpected steps: ${pts.length}`);
  assert.deepEqual(pts[pts.length - 1], { x: 954, y: 639 });
  for (const pt of pts) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y));
  }
});

test('session-daemon: mouseButtonMask maps mouse buttons to CDP bitmasks', () => {
  assert.equal(mouseButtonMask('left'), 1);
  assert.equal(mouseButtonMask('right'), 2);
  assert.equal(mouseButtonMask('middle'), 4);
  assert.equal(mouseButtonMask('none'), 0);
});

test('browser-core: applyStealthInit attaches initScript to context', async () => {
  const calls = [];
  const mockContext = {
    async addInitScript(fn, arg) {
      calls.push({ fn, arg });
    },
  };
  await core.applyStealthInit(mockContext, { isMobile: false });
  assert.equal(calls.length, 1);
  assert.equal(typeof calls[0].fn, 'function');
  assert.deepEqual(calls[0].arg, {
    isMobile: false,
    langs: ['th-TH', 'th', 'en-US', 'en'],
  });
});
