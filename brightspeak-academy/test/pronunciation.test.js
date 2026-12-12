'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const P = require('../public/pronunciation');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brightspeak-pron-'));
process.env.BRIGHTSPEAK_DATA_DIR = tmpDir;

const verdict = (target, said, level, extra = {}) => P.judge(target, { transcript: said, level, ...extra });

test('standard rejects the reported bugs: "bed" read as "black" or "bod"', () => {
  for (const said of ['black', 'bod', 'bad', 'be']) {
    const v = verdict('bed', said, 'standard');
    assert.strictEqual(v.accept, false, `bed vs ${said}`);
    assert.strictEqual(v.verdict, 'try_again');
  }
  assert.strictEqual(verdict('bed', 'bed', 'standard').verdict, 'correct');
  assert.strictEqual(verdict('bed', 'um... bed!', 'standard').accept, true);
  assert.strictEqual(verdict('bed', 'bet', 'standard').accept, true, 'final voicing slip is OK at standard');
});

test('each strictness level is stricter than the one before', () => {
  const pairs = [['bed', 'bed'], ['bed', 'bet'], ['bed', 'bod'], ['red', 'led'], ['bed', 'black'], ['fish', 'fis'], ['elephant', 'elefant'], ['cat', 'cats'], ['two', '2'], ['pear', 'pair']];
  const order = ['participation', 'gentle', 'standard', 'strict'];
  for (const [t, s] of pairs) {
    const acc = order.map((lv) => verdict(t, s, lv).accept);
    for (let i = 1; i < acc.length; i += 1) assert.ok(!acc[i] || acc[i - 1], `${t}/${s}: ${order[i]} accepts but ${order[i - 1]} does not`);
  }
  assert.strictEqual(verdict('bed', 'bet', 'strict').accept, false);
  assert.strictEqual(verdict('bed', 'bod', 'gentle').accept, true);
  assert.strictEqual(verdict('bed', 'black', 'gentle').accept, false);
  assert.strictEqual(verdict('red', 'led', 'gentle').accept, true, 'r/l swap tolerated when gentle');
});

test('participation never blocks but flags a wrong word as effort', () => {
  const v = verdict('bed', 'black', 'participation');
  assert.strictEqual(v.accept, true);
  assert.strictEqual(v.effort, true);
  assert.strictEqual(verdict('bed', 'bed', 'participation').effort, false);
});

test('after the last try the board moves on (accepted as effort)', () => {
  assert.strictEqual(verdict('bed', 'bod', 'standard', { attempt: 2 }).accept, false);
  const last = verdict('bed', 'bod', 'standard', { attempt: 3 });
  assert.strictEqual(last.accept, true);
  assert.strictEqual(last.effort, true);
  assert.strictEqual(last.verdict, 'moved_on');
  assert.strictEqual(verdict('bed', 'bod', 'gentle', { attempt: 2, transcript: 'black' }).verdict, 'moved_on');
});

test('the teacher cannot overrule the child mic at standard, but can when gentle', () => {
  assert.strictEqual(P.judge('bed', { transcript: 'bod', heard: 'bed', level: 'standard' }).accept, false);
  assert.strictEqual(P.judge('bed', { transcript: 'bod', heard: 'bed', level: 'gentle' }).accept, true);
  // teacher honestly reports a mistake the transcript missed
  assert.strictEqual(P.judge('bed', { transcript: 'bed', heard: 'bod', level: 'standard' }).accept, false);
  // no transcript (e.g. Thai-script ASR) → the teacher's "heard" decides
  assert.strictEqual(P.judge('bed', { transcript: 'เบ็ด', heard: 'bed', level: 'standard' }).accept, true);
  assert.strictEqual(P.judge('bed', { transcript: '', heard: 'black', level: 'standard' }).accept, false);
  // no evidence at all
  assert.strictEqual(P.judge('bed', { level: 'standard' }).verdict, 'no_speech');
  assert.strictEqual(P.judge('bed', { level: 'gentle' }).accept, true);
});

test('multi-word targets and diagnoses', () => {
  assert.strictEqual(verdict('ice cream', 'I like ice cream', 'strict').accept, true);
  assert.strictEqual(verdict('teddy bear', 'teddy', 'standard').diagnosis.code, 'incomplete');
  assert.strictEqual(verdict('bed', 'black', 'standard').diagnosis.code, 'different_word');
  assert.strictEqual(verdict('bed', 'bod', 'standard').diagnosis.code, 'vowel');
  assert.strictEqual(verdict('fish', 'fis', 'standard').diagnosis.code, 'final_sound');
  assert.strictEqual(verdict('red', 'led', 'standard').diagnosis.code, 'first_sound');
});

test('only real words are gated (not song lines, sentences or letters)', () => {
  assert.ok(P.isGateableTarget('bed'));
  assert.ok(P.isGateableTarget('teddy bear'));
  assert.ok(!P.isGateableTarget('Twinkle twinkle little star how I wonder'));
  assert.ok(!P.isGateableTarget('b'));
  assert.ok(!P.isGateableTarget('🐱'));
  assert.ok(!P.isGateableTarget('3 + 4'));
});

test('strictness: global default, per-child override, prompt and engine config agree', () => {
  const dbMod = require('../lib/db');
  const conn = dbMod.openDb(path.join(tmpDir, 'pron.db'));
  const aiEngine = require('../lib/ai-engine');
  const memory = require('../lib/memory');
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  assert.ok(stu, 'seed student exists');
  assert.strictEqual(aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn).pronunciationStrictness, 'standard');

  dbMod.updateSettings({ pronunciationStrictness: 'gentle' }, conn);
  assert.strictEqual(aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn).pronunciationStrictness, 'gentle');

  conn.prepare('UPDATE students SET pronunciation_strictness = ? WHERE id = ?').run('strict', stu.id);
  assert.strictEqual(aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn).pronunciationStrictness, 'strict');

  const ctx = memory.getTeacherStudentContext(stu.id, 'maya', conn);
  const prompt = memory.buildClassroomSystemPrompt(ctx, { student_id: stu.id, subject: 'english' }, { steps: [] }, dbMod.getAllSettings(conn));
  assert.match(prompt, /PRONUNCIATION CHECK — STRICT/);
  assert.match(prompt, /board_mark_spoken_correct\(word, heard\)/);
  assert.doesNotMatch(prompt, /Celebrate every try!`?$/m);

  conn.prepare("UPDATE students SET pronunciation_strictness = '' WHERE id = ?").run(stu.id);
  const prompt2 = memory.buildClassroomSystemPrompt(memory.getTeacherStudentContext(stu.id, 'maya', conn), { student_id: stu.id, subject: 'english' }, { steps: [] }, dbMod.getAllSettings(conn));
  assert.match(prompt2, /PRONUNCIATION CHECK — GENTLE/);
});
