'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ff = require('../flow-factory-manager');

test('has 10 built-in diverse modern urban characters', async () => {
  assert.equal(ff.BUILTIN_CHARACTERS.length, 10);
  const chars = await ff.listCharacters();
  assert.ok(chars.length >= 10);
  const categories = new Set(chars.map((c) => c.category));
  for (const req of ['kid', 'adult', 'senior', 'cartoon', 'pet']) {
    assert.ok(categories.has(req), `missing category ${req}`);
  }
  for (const c of chars) {
    assert.ok(c.faceSheetPrompt && c.faceSheetPrompt.includes('90-degree side profile'));
    assert.ok(c.bodySheetPrompt && c.bodySheetPrompt.includes('full-body'));
  }
});

test('has TikTok Shop, Shopee Video, and Webhook publish ports', async () => {
  const ports = await ff.listPorts();
  const keys = new Set(ports.map((p) => p.key));
  for (const req of ['tiktok', 'shopee', 'facebook', 'youtube', 'telegram', 'webhook']) {
    assert.ok(keys.has(req), `missing port ${req}`);
  }
});

test('resolveSafeFile blocks path traversal', async () => {
  assert.equal(await ff.resolveSafeFile('../etc/passwd'), null);
  assert.equal(await ff.resolveSafeFile('../../server.js'), null);
});

test('credit guard rejects generate without dry-run', async () => {
  const proj = await ff.createProject({
    title: 'Unit Test Mop Ad',
    characterId: 'char-thai-woman-pleng',
    durationSec: 20,
  });
  try {
    await assert.rejects(
      () => ff.runProjectGenerate(proj.id, { confirmedMaxCredits: 30 }),
      /Dry-Run/i
    );
  } finally {
    await ff.deleteProject(proj.id);
  }
});

test('story mode supports 30s transformation with face_only lock and co-star refs', async () => {
  const proj = await ff.createProject({
    mode: 'story',
    storyGenre: 'transformation',
    title: 'น้องลีโอลดน้ำหนัก 30 วัน',
    characterId: 'char-kid-boy-leo',
    coCharacterId: 'char-kid-girl-mimi',
    lockScope: 'face_only',
    durationSec: 30,
  });
  try {
    assert.equal(proj.mode, 'story');
    assert.equal(proj.lockScope, 'face_only');
    assert.equal(proj.durationSec, 30);
    assert.equal(proj.baseSec, 10);
    assert.deepEqual(proj.extendPlan, [10, 10]);
    assert.equal(proj.extendPrompts.length, 2);
    assert.match(proj.basePrompt, /FACE-ONLY LOCK/);
    assert.match(proj.extendPrompts[1], /Day 30/i);

    const refs = await ff.collectProjectRefs(proj);
    // Leo face_sheet + Mimi face_sheet (body sheets excluded under face_only)
    assert.ok(refs.every((r) => r.endsWith('face_sheet.png')));
    assert.equal(refs.length, 2);

    const cap = await ff.generateCommerceCaption({ projectId: proj.id, platform: 'tiktok' });
    assert.match(cap.caption, /น้องลีโอลดน้ำหนัก 30 วัน/);
    assert.doesNotMatch(cap.caption, /ป้ายยา/);

    await assert.rejects(
      () => ff.postProduceProject(proj.id, {}),
      /ยังไม่มีไฟล์วิดีโอ/
    );
  } finally {
    await ff.deleteProject(proj.id);
  }
});

test('splitThaiScriptIntoScenes and buildAssSubtitles generate valid ASS output', () => {
  const scenes = ff.splitThaiScriptIntoScenes('บรรทัดแรกของเรื่อง\nบรรทัดสองจุดเปลี่ยน\nบรรทัดสามตอนจบ');
  assert.equal(scenes.length, 3);
  const ass = ff.buildAssSubtitles(
    [
      { startSec: 0.2, endSec: 2.8, text: 'วันที่ 1 ของน้องลีโอ {ทดสอบ}' },
      { startSec: 3.0, endSec: 6.5, text: 'ครบ 30 วัน แข็งแรงขึ้นแล้ว!' },
    ],
    { videoDur: 10, tempo: 1.0, ctaText: 'EP.1 · ลดน้ำหนัก 30 วัน', mode: 'story' }
  );
  assert.match(ass, /Style: Sub,Noto Sans Thai/);
  assert.match(ass, /Dialogue: 0,0:00:00\.20,0:00:02\.80,Sub,,0,0,0,,วันที่ 1 ของน้องลีโอ \\\{ทดสอบ\\\}/);
  assert.match(ass, /Dialogue: 1,0:00:00\.00,0:00:10\.00,Badge,,0,0,0,,EP\.1 · ลดน้ำหนัก 30 วัน/);
});

test('status exposes story genres, Leo 30d preset, voiceOptions, and bgmOptions', async () => {
  const st = await ff.getStatus();
  assert.equal(st.ok, true);
  assert.ok(Array.isArray(st.storyGenres) && st.storyGenres.length >= 5);
  assert.ok(st.storyPresets.some((p) => p.id === 'leo-weight-loss-30d'));
  assert.ok(st.voiceOptions.some((v) => v.id === 'gemini:Puck'));
  assert.ok(st.bgmOptions.some((b) => b.id === 'story_cinematic'));
});

test('cancelActiveJob returns cleanly when no active job is running', () => {
  const res = ff.cancelActiveJob();
  assert.equal(res.ok, true);
  assert.equal(res.cancelled, false);
});
