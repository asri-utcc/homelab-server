'use strict';
// Subject registry: the one place that knows every subject a child can book.
// English keeps its original engine (lib/games.js + lib/object-bank.js); new subjects live in lib/subjects/<id>/.
const { getAllSettings } = require('../db');
const { LEVEL_STANDARDS } = require('../object-bank');
const math = require('./math');

const SUBJECTS = {
  english: { id: 'english', label: { th: 'ภาษาอังกฤษ', en: 'English' }, emoji: '🗣️', order: 1 },
  math: { id: 'math', label: math.label, emoji: math.emoji, order: 2 }
};
const DEFAULT_SUBJECT = 'english';

function normalizeSubject(id) {
  return SUBJECTS[id] ? id : DEFAULT_SUBJECT;
}

function listSubjects() {
  return Object.values(SUBJECTS).sort((a, b) => a.order - b.order);
}

// English level a Thai child is expected to be at by age (Cambridge YLE ↔ หลักสูตรแกนกลาง):
// ≤6 first words · 7 Starters A (ป.1–2) · 8–9 Starters B (ป.3) · 10–11 Movers (ป.4–5) · 12 Flyers (ป.6) · 13+ Key
function englishLevelForAge(age) {
  const a = Number(age);
  if (!Number.isFinite(a)) return 1;
  if (a <= 6) return 0;
  if (a === 7) return 1;
  if (a <= 9) return 2;
  if (a <= 11) return 3;
  if (a === 12) return 4;
  return 5;
}

function getAdjust(studentId, subjectId, conn) {
  try {
    const row = conn.prepare('SELECT adjust FROM student_subject_progress WHERE student_id = ? AND subject_id = ?').get(studentId, subjectId);
    return row ? Math.max(-2, Math.min(2, Number(row.adjust) || 0)) : 0;
  } catch (_) {
    return 0;
  }
}

function setAdjust(studentId, subjectId, adjust, conn) {
  conn.prepare(`
    INSERT INTO student_subject_progress (student_id, subject_id, level, level_source, adjust, updated_at)
    VALUES (?, ?, 0, 'age', ?, ?)
    ON CONFLICT(student_id, subject_id) DO UPDATE SET adjust = excluded.adjust, updated_at = excluded.updated_at
  `).run(studentId, subjectId, Math.max(-2, Math.min(2, Math.round(Number(adjust) || 0))), new Date().toISOString());
}

// The English curriculum level actually taught in class, honouring the admin preset
function resolveEnglishLevel(student, conn, settings = null) {
  const cfg = settings || (() => { try { return getAllSettings(conn); } catch (_) { return {}; } })();
  const raw = Number.isFinite(Number(student && student.level)) ? Math.max(0, Math.min(6, Number(student.level))) : 1;
  const preset = cfg.curriculumDifficultyPreset || 'age';
  if (preset === 'starter') return 0;
  if (preset === 'beginner') return Math.min(1, raw);
  if (preset === 'age' && student && student.id) {
    return Math.max(0, Math.min(6, englishLevelForAge(student.age) + getAdjust(student.id, 'english', conn)));
  }
  return raw;
}

// Parent/admin picks an English level: under the age preset it is stored as an offset from the
// age level (so it keeps moving up as the child grows); otherwise it is the student's own level.
function setEnglishLevel(student, level, conn, settings = null) {
  const cfg = settings || getAllSettings(conn);
  const lv = Math.max(0, Math.min(6, Math.round(Number(level) || 0)));
  if ((cfg.curriculumDifficultyPreset || 'age') === 'age') {
    setAdjust(student.id, 'english', lv - englishLevelForAge(student.age), conn);
  } else {
    conn.prepare('UPDATE students SET level = ? WHERE id = ?').run(lv, student.id);
  }
}

function describeStudentSubjects(student, conn) {
  const settings = getAllSettings(conn);
  const enLevel = resolveEnglishLevel(student, conn, settings);
  const std = LEVEL_STANDARDS[enLevel] || LEVEL_STANDARDS[0];
  const mp = math.getProgress(student, conn);
  const mEff = math.effectiveLevel(mp, settings);
  const mInfo = math.levelInfo(mEff);
  return {
    english: {
      level: enLevel,
      code: std.code,
      cefr: std.cefr,
      thaiGrade: std.thaiGrade,
      preset: settings.curriculumDifficultyPreset || 'age',
      ageLevel: englishLevelForAge(student.age),
      adjust: getAdjust(student.id, 'english', conn)
    },
    math: {
      level: mp.level,
      effectiveLevel: mEff,
      code: mInfo.code,
      grade: mInfo.grade,
      topics: mInfo.th,
      levelSource: mp.level_source,
      lang: math.instructionLang(settings)
    }
  };
}

module.exports = {
  SUBJECTS,
  DEFAULT_SUBJECT,
  normalizeSubject,
  listSubjects,
  englishLevelForAge,
  resolveEnglishLevel,
  setEnglishLevel,
  setAdjust,
  describeStudentSubjects,
  math
};
