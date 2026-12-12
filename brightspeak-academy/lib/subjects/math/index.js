'use strict';
const { makeRng } = require('./kit');
const { SKILLS, SKILL_MAP } = require('./skills');
const { LEVELS, MATH_GAME_MODES, MATH_GAME_IDS, levelInfo, defaultLevelForAge } = require('./curriculum');

const SUBJECT_ID = 'math';
const GAME_EST_MIN = { low: 2.5, high: 3 }; // M0–M2 boards are faster than written problems
const WARMUP_EST_MIN = 1.5;

function clampLevel(v) { return Math.max(0, Math.min(8, Math.round(Number(v) || 0))); }

function hashSeed(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ── Progress & mastery (tables: student_subject_progress, student_skill_mastery) ──
function getProgress(student, conn) {
  const row = conn.prepare('SELECT * FROM student_subject_progress WHERE student_id = ? AND subject_id = ?').get(student.id, SUBJECT_ID);
  if (row) return { ...row, level: clampLevel(row.level) };
  return { student_id: student.id, subject_id: SUBJECT_ID, level: defaultLevelForAge(student.age), level_source: 'age', adjust: 0, classes_count: 0, weak_streak: 0, last_summary: '' };
}

function saveProgress(p, conn) {
  conn.prepare(`
    INSERT INTO student_subject_progress (student_id, subject_id, level, level_source, adjust, classes_count, weak_streak, last_summary, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, subject_id) DO UPDATE SET
      level = excluded.level, level_source = excluded.level_source, adjust = excluded.adjust,
      classes_count = excluded.classes_count, weak_streak = excluded.weak_streak,
      last_summary = excluded.last_summary, updated_at = excluded.updated_at
  `).run(p.student_id, SUBJECT_ID, clampLevel(p.level), p.level_source || 'age', Math.max(-2, Math.min(2, Number(p.adjust) || 0)),
    Number(p.classes_count) || 0, Number(p.weak_streak) || 0, String(p.last_summary || ''), new Date().toISOString());
}

function setLevel(student, level, conn, source = 'manual') {
  const p = getProgress(student, conn);
  p.level = clampLevel(level);
  p.level_source = source;
  p.weak_streak = 0;
  saveProgress(p, conn);
  return getProgress(student, conn);
}

function getMasteryMap(studentId, conn) {
  const rows = conn.prepare('SELECT * FROM student_skill_mastery WHERE student_id = ? AND subject_id = ?').all(studentId, SUBJECT_ID);
  return new Map(rows.map((r) => [r.skill_id, r]));
}

// Level actually taught = stored level + per-child adjust + admin's global offset
function effectiveLevel(progress, settings = {}) {
  const off = Number.isFinite(Number(settings.mathLevelOffset)) ? Number(settings.mathLevelOffset) : 0;
  return clampLevel(progress.level + (Number(progress.adjust) || 0) + off);
}

function instructionLang(settings = {}) {
  const v = settings.mathInstructionLang;
  return ['th', 'bilingual', 'en'].includes(v) ? v : 'th';
}

// ── Problem generation ──
function generateProblems(skillIds, count, r, usedSigs) {
  if (!Array.isArray(skillIds) || !skillIds.length || count <= 0) return [];
  const out = [];
  let guard = 0;
  let k = 0;
  while (out.length < count && guard < count * 25) {
    guard += 1;
    const skill = SKILL_MAP.get(skillIds[k % skillIds.length]);
    k += 1;
    if (!skill) continue;
    const p = skill.gen(r);
    const sig = `${skill.id}|${p.sig}`;
    if (usedSigs.has(sig)) continue;
    usedSigs.add(sig);
    const ans = p.choices.find((c) => c.key === p.answer);
    if (!ans) continue;
    out.push({
      id: `q${out.length + 1}`,
      skillId: skill.id,
      skillTitle: skill.title,
      std: skill.std,
      prompt: { th: p.th, en: p.en },
      expr: p.expr || '',
      visual: p.visual || null,
      choices: p.choices.map((c) => ({ key: c.key, label: c.label, em: c.em, shape: c.shape, swatch: c.swatch, scale: c.scale, repeat: c.repeat, value: c.value, accept: c.accept })),
      answer: p.answer,
      answerLabel: ans.label || (ans.accept && ans.accept[0]) || ans.key,
      answerKind: p.answerKind || 'choice',
      hints: p.hints || [],
      explain: p.explain || { th: '', en: '' }
    });
  }
  return out;
}

function gameDef(gameId) { return MATH_GAME_MODES.find((g) => g.id === gameId); }

// ── Lesson plan: review (level − 1) warm-up, then the weakest skills of the child's level ──
function buildLessonPlan(student, durationMin = 15, conn, { settings = {}, seedKey = '' } = {}) {
  const progress = getProgress(student, conn);
  const level = effectiveLevel(progress, settings);
  const mastery = getMasteryMap(student.id, conn);
  const dur = Math.max(10, Math.min(25, Number(durationMin) || 15));
  const perGame = Math.max(3, Math.min(8, Number(settings.mathProblemsPerGame) || (level <= 1 ? 4 : 5)));
  const estPerGame = level <= 2 ? GAME_EST_MIN.low : GAME_EST_MIN.high;
  const nGames = Math.max(2, Math.min(5, Math.floor((dur - WARMUP_EST_MIN) / (estPerGame + 0.6))));
  const seed = hashSeed(`${student.id}|${seedKey || Date.now()}`);
  const r = makeRng(seed);

  const m = (id) => { const row = mastery.get(id); return row ? Number(row.mastery) || 0 : 0; };
  const byGame = (lv) => {
    const groups = new Map();
    for (const s of SKILLS.filter((x) => x.level === lv)) {
      if (!groups.has(s.game)) groups.set(s.game, []);
      groups.get(s.game).push(s);
    }
    return [...groups.entries()].map(([gameId, skills]) => ({
      gameId, level: lv, skills,
      score: Math.min(...skills.map((s) => m(s.id))) + r.next() * 0.15 // weakest skill first, small jitter for variety
    })).sort((a, b) => a.score - b.score);
  };

  const chosen = [];
  const usedGames = new Set();
  const take = (g) => { if (g && !usedGames.has(g.gameId)) { usedGames.add(g.gameId); chosen.push(g); } };
  const current = byGame(level);
  const review = level > 0 ? byGame(level - 1) : [];
  // Warm-up review from the level below (pictures/easier numbers first) when the class is long enough
  if (nGames >= 3 && review.length) take(review.find((g) => !current.some((c) => c.gameId === g.gameId)) || review[0]);
  for (const g of current) { if (chosen.length >= nGames) break; take(g); }
  for (const g of review) { if (chosen.length >= nGames) break; take(g); }
  if (chosen.length < nGames && level < 8) for (const g of byGame(level + 1)) { if (chosen.length >= nGames) break; take(g); }
  // Easier boards first
  chosen.sort((a, b) => a.level - b.level);

  const usedSigs = new Set();
  const lang = instructionLang(settings);
  const steps = chosen.map((g, i) => {
    const def = gameDef(g.gameId);
    const skillIds = g.skills.slice().sort((a, b) => m(a.id) - m(b.id)).map((s) => s.id);
    const problems = generateProblems(skillIds, perGame, r, usedSigs);
    if (!problems.length) return null;
    return {
      step: i + 1,
      gameId: g.gameId,
      subject: SUBJECT_ID,
      name: def.name,
      emoji: def.emoji,
      skill: g.skills.map((s) => s.title.th).join(' · '),
      goal: g.level < level ? 'ทบทวนพื้นฐาน (อุ่นเครื่อง)' : `ฝึกทักษะระดับ ${levelInfo(g.level).code}`,
      rounds: problems.length,
      level: g.level,
      payload: {
        subject: SUBJECT_ID,
        level: g.level,
        levelCode: levelInfo(g.level).code,
        lang,
        showThaiNumerals: settings.mathShowThaiNumerals !== false && g.level <= 4,
        problems
      }
    };
  }).filter(Boolean).map((st, idx) => ({ ...st, step: idx + 1 }));

  const info = levelInfo(level);
  return {
    subject: SUBJECT_ID,
    title: `คณิตศาสตร์ ${info.code} · ${info.grade}`,
    level,
    levelCode: info.code,
    lang,
    seed,
    estimatedMin: Math.round((WARMUP_EST_MIN + steps.length * estPerGame) * 10) / 10,
    steps
  };
}

// ── After class: per-skill mastery (EWMA), spaced review date, automatic level up/down ──
const REVIEW_DAYS = [1, 2, 4, 7, 14, 30];

function recordOutcome(student, results, conn, settings = {}) {
  const list = Array.isArray(results) ? results.filter((x) => x && SKILL_MAP.has(x.skillId)).slice(0, 80) : [];
  const progress = getProgress(student, conn);
  if (!list.length) return { level: progress.level, changed: null, problems: 0 };

  const now = new Date();
  const upsert = conn.prepare(`
    INSERT INTO student_skill_mastery (student_id, subject_id, skill_id, attempts, correct, streak, mastery, last_seen_at, next_review_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, subject_id, skill_id) DO UPDATE SET
      attempts = excluded.attempts, correct = excluded.correct, streak = excluded.streak,
      mastery = excluded.mastery, last_seen_at = excluded.last_seen_at, next_review_at = excluded.next_review_at
  `);
  const mastery = getMasteryMap(student.id, conn);
  let scoreSum = 0;
  for (const res of list) {
    // First try without a hint = 1 · solved after a hint or a retry = 0.5 · never solved = 0
    const score = res.correct ? (Number(res.wrongTries) > 0 || Number(res.hintsUsed) > 0 ? 0.5 : 1) : 0;
    scoreSum += score;
    const prev = mastery.get(res.skillId) || { attempts: 0, correct: 0, streak: 0, mastery: 0 };
    const nextMastery = prev.attempts ? prev.mastery * 0.6 + score * 0.4 : score * 0.6;
    const streak = score >= 1 ? (prev.streak || 0) + 1 : 0;
    const days = REVIEW_DAYS[Math.min(streak, REVIEW_DAYS.length - 1)];
    const row = {
      attempts: prev.attempts + 1,
      correct: prev.correct + (score >= 1 ? 1 : 0),
      streak,
      mastery: Math.round(nextMastery * 1000) / 1000
    };
    mastery.set(res.skillId, row);
    upsert.run(student.id, SUBJECT_ID, res.skillId, row.attempts, row.correct, row.streak, row.mastery,
      now.toISOString(), new Date(now.getTime() + days * 86400000).toISOString());
  }

  const accuracy = scoreSum / list.length;
  let changed = null;
  const levelSkills = SKILLS.filter((s) => s.level === progress.level);
  const strong = levelSkills.filter((s) => { const x = mastery.get(s.id); return x && x.attempts >= 3 && x.mastery >= 0.75; }).length;
  progress.classes_count = (Number(progress.classes_count) || 0) + 1;
  if (settings.mathAutoLevel !== false) {
    if (progress.level < 8 && levelSkills.length && strong / levelSkills.length >= 0.7) {
      progress.level += 1; progress.level_source = 'auto'; progress.weak_streak = 0; changed = 'up';
    } else if (list.length >= 6 && accuracy < 0.4) {
      progress.weak_streak = (Number(progress.weak_streak) || 0) + 1;
      if (progress.weak_streak >= 2 && progress.level > 0) {
        progress.level -= 1; progress.level_source = 'auto'; progress.weak_streak = 0; changed = 'down';
      }
    } else {
      progress.weak_streak = 0;
    }
  }
  progress.last_summary = `คณิต ${levelInfo(progress.level).code}: ถูก ${Math.round(accuracy * 100)}% จาก ${list.length} ข้อ`;
  saveProgress(progress, conn);
  return { level: progress.level, levelCode: levelInfo(progress.level).code, changed, problems: list.length, accuracyPct: Math.round(accuracy * 100) };
}

function getSkillReport(student, conn) {
  const mastery = getMasteryMap(student.id, conn);
  const progress = getProgress(student, conn);
  return {
    level: progress.level,
    levelCode: levelInfo(progress.level).code,
    levelSource: progress.level_source,
    adjust: progress.adjust,
    skills: SKILLS.map((s) => {
      const row = mastery.get(s.id);
      return { id: s.id, level: s.level, strand: s.strand, title: s.title.th, std: s.std, attempts: row ? row.attempts : 0, mastery: row ? row.mastery : null };
    })
  };
}

module.exports = {
  id: SUBJECT_ID,
  label: { th: 'คณิตศาสตร์', en: 'Math' },
  emoji: '🔢',
  LEVELS,
  SKILLS,
  MATH_GAME_MODES,
  MATH_GAME_IDS,
  defaultLevelForAge,
  levelInfo,
  getProgress,
  setLevel,
  saveProgress,
  effectiveLevel,
  instructionLang,
  buildLessonPlan,
  generateProblems,
  recordOutcome,
  getSkillReport,
  makeRng
};
