'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const video = require('../lib/flow-video');
const cli = require('../google-flow');

test('parseCreditCost reads Thai and English readouts', () => {
  assert.equal(video.parseCreditCost('การสร้างจะใช้\n      60 เครดิต'), 60);
  assert.equal(video.parseCreditCost('This generation will use 1,200 credits'), 1200);
  assert.equal(video.parseCreditCost('การสร้างจะใช้ 0 เครดิต'), 0);
  assert.equal(video.parseCreditCost('nothing here'), null);
});

test('parseCreditBalance reads account panel', () => {
  assert.equal(video.parseCreditBalance('PRO สลับบัญชี movie_filter_auto เครดิต Google Flow 1,050 เครดิต รีเซ็ตในวันที่ 10 ธ.ค.'), 1050);
  assert.equal(video.parseCreditBalance('Google Flow credits 980 credits'), 980);
});

test('parseSettingsChip decodes the prompt-box chip', () => {
  const c = video.parseSettingsChip('วิดีโอ · 720p · 15 วินาที crop_9_16 x1');
  assert.deepEqual(
    { kind: c.kind, resolution: c.resolution, seconds: c.seconds, aspect: c.aspect, count: c.count },
    { kind: 'video', resolution: '720p', seconds: 15, aspect: '9:16', count: 1 }
  );
  assert.equal(video.parseSettingsChip('🍌 Nano Banana 3 crop_16_9 x2').kind, 'image');
});

test('estimateOmniCredits matches published Omni Flash 1.2 rates and live readouts', () => {
  assert.equal(video.estimateOmniCredits({ seconds: 15, resolution: '720p', count: 1 }), 60);
  assert.equal(video.estimateOmniCredits({ seconds: 15, resolution: '720p', count: 2 }), 120);
  assert.equal(video.estimateOmniCredits({ seconds: 15, resolution: '360p', count: 1 }), 20);
  assert.equal(video.estimateOmniCredits({ seconds: 8, resolution: '720p', count: 2 }), 48);
});

test('verifyVideoSettings flags every mismatch', () => {
  const chip = video.parseSettingsChip('วิดีโอ · 720p · 8 วินาที crop_16_9 x2');
  const problems = video.verifyVideoSettings(chip, { resolution: '720p', duration: 15, aspect: '9:16', count: 1 });
  assert.equal(problems.length, 3);
  assert.deepEqual(video.verifyVideoSettings(video.parseSettingsChip('วิดีโอ · 720p · 15 วินาที crop_9_16 x1'),
    { resolution: '720p', duration: 15, aspect: '9:16', count: 1 }), []);
});

test('normalizeVideoOpts defaults to vertical Omni and validates ranges', () => {
  const w = video.normalizeVideoOpts({});
  assert.equal(w.aspect, '9:16');
  assert.equal(w.model, 'Omni 1.2 Flash');
  assert.equal(w.mode, 'ingredients');
  assert.equal(video.normalizeVideoOpts({ firstFrame: '/tmp/a.png' }).mode, 'frames');
  assert.throws(() => video.normalizeVideoOpts({ duration: 20 }));
  assert.throws(() => video.normalizeVideoOpts({ aspect: '1:1' }));
  assert.throws(() => video.normalizeVideoOpts({ refs: ['a.png'], firstFrame: 'b.png' }));
});

test('generateVideo refuses real generation without --max-credits (before opening a browser)', async () => {
  let opened = false;
  const mods = { browserCore: { openBrowserSession: async () => { opened = true; throw new Error('should not open'); } } };
  const r = await video.generateVideo('a mop ad', { duration: 15 }, { mods });
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, video.EXIT_GUARD);
  assert.equal(opened, false);
});

test('acquireLock is exclusive', () => {
  const lock = path.join(os.tmpdir(), `gf-lock-test-${process.pid}`);
  const release = video.acquireLock(lock);
  assert.ok(release);
  assert.equal(video.acquireLock(lock), null);
  release();
  const again = video.acquireLock(lock);
  assert.ok(again);
  again();
  assert.equal(fs.existsSync(lock), false);
});

test('isMp4Buffer checks ftyp box', () => {
  const buf = Buffer.alloc(4096);
  buf.write('ftypisom', 4, 'ascii');
  assert.equal(video.isMp4Buffer(buf), true);
  assert.equal(video.isMp4Buffer(Buffer.alloc(4096)), false);
});

test('buildVideoOutputPath stays inside safe roots', () => {
  const p = video.buildVideoOutputPath(null, 'ไม้ถูพื้น spin mop', 0, 1, '20261209-120000');
  assert.ok(p.startsWith(video.DEFAULT_VIDEO_DIR));
  assert.ok(p.endsWith('.mp4'));
  assert.throws(() => video.buildVideoOutputPath('/etc/x.mp4', 'x'));
});

test('CLI parses video flags', () => {
  const { positionals, opts } = cli.parseCliArgs([
    'video', 'mop ad', '--ref', '/tmp/a.png', '--ref', '/tmp/b.png', '--duration', '15',
    '--resolution', '720p', '--aspect', '9:16', '--max-credits', '60', '--dry-run',
  ]);
  assert.deepEqual(positionals, ['video', 'mop ad']);
  assert.deepEqual(opts.refs, ['/tmp/a.png', '/tmp/b.png']);
  assert.equal(opts.duration, 15);
  assert.equal(opts.maxCredits, 60);
  assert.equal(opts.dryRun, true);
  assert.throws(() => cli.parseCliArgs(['video', 'x', '--duration', '30']));
});

test('estimateExtendCredits and parsePlayerDurationSec work for 10s -> 20s -> 30s', () => {
  assert.equal(video.estimateExtendCredits({ seconds: 10, resolution: '720p' }), 30);
  assert.equal(video.estimateExtendCredits({ seconds: 5, resolution: '720p' }), 15);
  assert.equal(video.estimateExtendCredits({ seconds: 10, resolution: '360p' }), 10);
  assert.equal(video.parsePlayerDurationSec('00:00:00  00:15:00'), 15);
  assert.equal(video.parsePlayerDurationSec('00:03:12 / 00:30:00'), 30);
  assert.equal(video.parsePlayerDurationSec('no time here'), null);
});

test('extendVideo refuses real extend without --max-credits before opening browser', async () => {
  let opened = false;
  const mods = { browserCore: { openBrowserSession: async () => { opened = true; throw new Error('should not open'); } } };
  const r = await video.extendVideo('next shot', { projectUrl: 'https://flow.google.com/project/abc', duration: 10 }, { mods });
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, video.EXIT_GUARD);
  assert.equal(opened, false);
});
