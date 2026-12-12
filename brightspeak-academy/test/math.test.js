'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brightspeak-math-'));
process.env.BRIGHTSPEAK_DATA_DIR = tmpDir;

const dbMod = require('../lib/db');
const math = require('../lib/subjects/math');
const { SKILLS } = require('../lib/subjects/math/skills');
const speech = require('../public/math-speech');

const conn = dbMod.openDb(path.join(tmpDir, 'math.db'));

const RUNS = 400;

function spokenFormOf(problem) {
  const ans = problem.choices.find((c) => c.key === problem.answer);
  if (problem.answerKind === 'choice') return (ans.accept && ans.accept[0]) || ans.label;
  return ans.label || ans.key;
}

test('every skill: one correct choice, distinct choices, no negatives, answer label matches key', () => {
  for (const skill of SKILLS) {
    const r = math.makeRng(1234 + skill.id.length);
    for (let i = 0; i < RUNS; i += 1) {
      const [p] = math.generateProblems([skill.id], 1, r, new Set());
      assert.ok(p, `${skill.id} produced no problem`);
      const keys = p.choices.map((c) => c.key);
      assert.strictEqual(new Set(keys).size, keys.length, `${skill.id} duplicate choice keys ${keys}`);
      assert.ok(p.choices.length >= 2, `${skill.id} needs at least 2 choices`);
      assert.strictEqual(keys.filter((k) => k === p.answer).length, 1, `${skill.id} answer must appear exactly once`);
      const vals = p.choices.filter((c) => Number.isFinite(c.value)).map((c) => Math.round(c.value * 1e6));
      assert.strictEqual(new Set(vals).size, vals.length, `${skill.id} two choices with the same value: ${keys}`);
      for (const c of p.choices) {
        if (Number.isFinite(c.value)) assert.ok(c.value >= 0, `${skill.id} negative choice ${c.key}`);
      }
      assert.ok(p.prompt.th && p.prompt.en, `${skill.id} missing prompt`);
      assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(p)), `${skill.id} bad text: ${JSON.stringify(p).slice(0, 200)}`);
    }
  }
});

test('answers are mathematically right (independent re-computation from the expression)', () => {
  const evalExpr = (expr) => {
    const m = /^([\d.,]+) ([+−×÷]) ([\d.,]+) = \?$/.exec(expr);
    if (!m) return null;
    const a = Number(m[1].replace(/,/g, '')); const b = Number(m[3].replace(/,/g, ''));
    return { '+': a + b, '−': a - b, '×': a * b, '÷': a / b }[m[2]];
  };
  let checked = 0;
  for (const skill of SKILLS) {
    const r = math.makeRng(99);
    for (let i = 0; i < 200; i += 1) {
      const [p] = math.generateProblems([skill.id], 1, r, new Set());
      const expected = p.expr ? evalExpr(p.expr) : null;
      if (expected === null || /เศษ|remainder|left over/.test(p.prompt.th + p.prompt.en)) continue;
      const ans = p.choices.find((c) => c.key === p.answer);
      assert.ok(Math.abs(ans.value - expected) < 1e-6, `${skill.id}: ${p.expr} answer ${ans.value} expected ${expected}`);
      checked += 1;
    }
  }
  assert.ok(checked > 1000, `only ${checked} expressions verified`);
});

test('numbers stay inside each level band (M0–M2 small numbers, no negatives anywhere)', () => {
  const caps = { 0: 5, 1: 10, 2: 20, 3: 100 };
  for (const skill of SKILLS.filter((s) => s.level <= 3)) {
    const r = math.makeRng(7);
    for (let i = 0; i < RUNS; i += 1) {
      const [p] = math.generateProblems([skill.id], 1, r, new Set());
      const ans = p.choices.find((c) => c.key === p.answer);
      if (Number.isFinite(ans.value)) assert.ok(ans.value <= caps[skill.level] + (skill.id === 'M3.add100' ? 0 : 1), `${skill.id} answer ${ans.value} above level cap`);
    }
  }
});

test('spoken answer checker agrees with the generated answer (Thai, English and digits)', () => {
  let n = 0;
  for (const skill of SKILLS) {
    const r = math.makeRng(5);
    for (let i = 0; i < 60; i += 1) {
      const [p] = math.generateProblems([skill.id], 1, r, new Set());
      const said = spokenFormOf(p);
      const res = speech.checkSpoken(p, said);
      assert.strictEqual(res.verdict, 'correct', `${skill.id}: saying "${said}" should be correct (${res.verdict})`);
      const wrong = p.choices.find((c) => c.key !== p.answer);
      const wrongSaid = p.answerKind === 'choice' ? ((wrong.accept && wrong.accept[0]) || wrong.label) : (wrong.label || wrong.key);
      if (wrongSaid) assert.notStrictEqual(speech.checkSpoken(p, wrongSaid).verdict, 'correct', `${skill.id}: "${wrongSaid}" must not be correct`);
      n += 1;
    }
  }
  const p13 = { answer: '13', answerKind: 'number', choices: [{ key: '12', label: '12', value: 12 }, { key: '13', label: '13', value: 13 }] };
  for (const s of ['สิบสาม', 'thirteen', '13', '๑๓', 'ได้ 13 ลูกค่ะ']) assert.strictEqual(speech.checkSpoken(p13, s).verdict, 'correct', s);
  assert.strictEqual(speech.checkSpoken(p13, 'สิบสอง').verdict, 'wrong');
  assert.strictEqual(speech.checkSpoken(p13, 'ไม่รู้').verdict, 'unclear');
  const pFrac = { answer: '3/4', answerKind: 'fraction', choices: [{ key: '3/4', label: '3/4', value: 0.75 }, { key: '1/4', label: '1/4', value: 0.25 }] };
  assert.strictEqual(speech.checkSpoken(pFrac, 'สามส่วนสี่').verdict, 'correct');
  assert.strictEqual(speech.checkSpoken(pFrac, 'six over eight').verdict, 'correct');
  const pTime = { answer: '8:30', answerKind: 'time', choices: [{ key: '8:30', label: '8:30', value: 510 }] };
  assert.strictEqual(speech.checkSpoken(pTime, 'แปดโมงครึ่ง').verdict, 'correct');
  assert.ok(n > 1000);
});

test('lesson plan: sized by class length, easy review first, no duplicate problems, resumable', () => {
  const kid = conn.prepare('SELECT * FROM students LIMIT 1').get();
  conn.prepare('UPDATE students SET age = 7 WHERE id = ?').run(kid.id);
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(kid.id);
  assert.strictEqual(math.getProgress(stu, conn).level, 3, 'age 7 starts at M3 (one grade below ป.2)');
  const p10 = math.buildLessonPlan(stu, 10, conn, { seedKey: 'a' });
  const p15 = math.buildLessonPlan(stu, 15, conn, { seedKey: 'a' });
  const p20 = math.buildLessonPlan(stu, 20, conn, { seedKey: 'a' });
  assert.strictEqual(p10.steps.length, 2);
  assert.strictEqual(p15.steps.length, 3);
  assert.ok(p20.steps.length >= 4);
  assert.ok(p15.steps[0].level <= p15.steps[p15.steps.length - 1].level, 'review board first');
  const sigs = p20.steps.flatMap((s) => s.payload.problems.map((q) => JSON.stringify([q.skillId, q.prompt, q.expr, q.visual, q.choices.map((c) => c.label).sort()])));
  assert.strictEqual(new Set(sigs).size, sigs.length, 'no repeated problem in one class');
  assert.deepStrictEqual(math.buildLessonPlan(stu, 15, conn, { seedKey: 'a' }), p15, 'same seed → same plan');
  for (const st of p20.steps) assert.ok(math.MATH_GAME_IDS.has(st.gameId));
});

test('mastery moves the level up after strong classes and down after two weak ones', () => {
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  math.setLevel(stu, 3, conn, 'manual');
  const lvl3 = SKILLS.filter((s) => s.level === 3);
  let out;
  const changes = [];
  for (let k = 0; k < 4; k += 1) { out = math.recordOutcome(stu, lvl3.map((s) => ({ skillId: s.id, correct: true })), conn); changes.push(out.changed); }
  assert.deepStrictEqual(changes.slice(0, 2), [null, null], 'one or two good classes are not enough');
  assert.ok(changes.includes('up'));
  assert.strictEqual(math.getProgress(stu, conn).level, 4);
  const lvl4 = SKILLS.filter((s) => s.level === 4).slice(0, 6);
  math.recordOutcome(stu, lvl4.map((s) => ({ skillId: s.id, correct: false })), conn);
  out = math.recordOutcome(stu, lvl4.map((s) => ({ skillId: s.id, correct: false })), conn);
  assert.strictEqual(out.changed, 'down');
  assert.strictEqual(math.getProgress(stu, conn).level, 3);
  const off = math.recordOutcome(stu, [{ skillId: 'M3.add100', correct: true }], conn, { mathAutoLevel: false });
  assert.strictEqual(off.changed, null);
});
