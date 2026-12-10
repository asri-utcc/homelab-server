'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-factory-test-'));
for (const cid of ['char-kid-boy-leo', 'char-kid-girl-mimi']) {
  const cdir = path.join(tmpOut, 'characters', cid);
  fs.mkdirSync(cdir, { recursive: true });
  fs.writeFileSync(path.join(cdir, 'face_sheet.png'), Buffer.from('mock-face'));
  fs.writeFileSync(path.join(cdir, 'body_sheet.png'), Buffer.from('mock-body'));
}
process.env.FLOW_FACTORY_OUTPUT_DIR = tmpOut;
test.after(() => {
  try { fs.rmSync(tmpOut, { recursive: true, force: true }); } catch (_) {}
});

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
    assert.match(proj.extendPrompts[1], /BRAND-NEW FINALE SCENE/);
    assert.match(proj.extendPrompts[1], /Do NOT repeat/);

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

  const thaiWrap = ff.splitThaiScriptIntoScenes('วันที่ 1 ของพี่แทน (Tann) จากจุดเริ่มต้นที่เหนื่อยง่ายและเกือบถอดใจ');
  const joined = thaiWrap[0].subtitles.map((s) => s.text).join(' ');
  assert.ok(joined.includes('เกือบ'), `expected unbroken Thai word เกือบ in: ${joined}`);
  assert.ok(joined.includes('เริ่มต้น'), `expected unbroken Thai word เริ่มต้น in: ${joined}`);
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

test('planRemainingSteps calculates 30s 10+10+10 budgets and resume mid-way', async () => {
  assert.equal(ff.calcStepMaxCredits(10, '720p', false), 30);
  assert.equal(ff.calcStepMaxCredits(15, '720p', false), 60);
  assert.equal(ff.calcStepMaxCredits(10, '360p', false), 10);
  assert.equal(ff.calcStepMaxCredits(10, '720p', true), 30);

  const proj = await ff.createProject({
    mode: 'story',
    storyGenre: 'comedy',
    title: 'Pipeline Plan Test',
    characterId: 'char-kid-boy-leo',
    durationSec: 30,
    storyPlot: 'Leo chases a flying pizza across Bangkok rooftops',
    sceneSetting: 'Sunset Bangkok skyline',
  });
  try {
    assert.match(proj.extendPrompts[0], /flying pizza/);
    assert.match(proj.extendPrompts[1], /Sunset Bangkok skyline/);

    const fullPlan = ff.planRemainingSteps(proj, { autoPostProduce: true });
    assert.equal(fullPlan.maxTotalCredits, 90);
    assert.deepEqual(fullPlan.steps.map((s) => s.kind), ['base', 'extend', 'extend', 'post']);

    // Simulate base + 1 extend already done via mocked full pipeline (without TTS)
    const calls = [];
    const mockExec = async (bin, args) => {
      calls.push({ bin, sub: args[0], args });
      if (bin.endsWith('google-flow') && args[0] === 'video') {
        const outIdx = args.indexOf('-o');
        const fs = require('fs');
        if (outIdx >= 0) fs.writeFileSync(args[outIdx + 1], Buffer.from('mock-mp4-base'));
        return { stdout: JSON.stringify({ ok: true, projectUrl: 'https://flow.example/proj/123', liveCost: 30 }), stderr: '' };
      }
      if (bin.endsWith('google-flow') && args[0] === 'extend') {
        const outIdx = args.indexOf('-o');
        const fs = require('fs');
        if (outIdx >= 0) fs.writeFileSync(args[outIdx + 1], Buffer.from('mock-mp4-ext'));
        return { stdout: JSON.stringify({ ok: true, liveCost: 30 }), stderr: '' };
      }
      return { stdout: '{}', stderr: '' };
    };

    const runRes = await ff.startProjectFullPipeline(
      proj.id,
      { autoPostProduce: false, confirmedMaxCredits: 90 },
      { sync: true, execFn: mockExec }
    );
    assert.equal(runRes.ok, true);
    assert.equal(runRes.project.creditsSpent, 90);
    assert.equal(runRes.project.extendStepDone, 2);
    assert.equal(runRes.project.status, 'extended');
    const flowCalls = calls.filter((c) => c.bin.endsWith('google-flow'));
    assert.deepEqual(flowCalls.map((c) => c.sub), ['video', 'extend', 'extend']);
  } finally {
    await ff.deleteProject(proj.id);
    fs.rmSync(path.join(tmpOut, 'projects', proj.id), { recursive: true, force: true });
  }
});
