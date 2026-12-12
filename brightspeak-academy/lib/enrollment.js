'use strict';
const { getDb } = require('./db');
const subjectsMod = require('./subjects');

const SUBJECT_SPRITES = {
  english: '/assets/sprites/subject-english.png',
  math: '/assets/sprites/subject-math.png'
};

const DEFAULT_WEEKLY_SCHEDULE = {
  english: { days: [1, 3, 5], hour: 17, minute: 30, durationMin: 15, monthlyTarget: 12 },
  math: { days: [2, 4, 6], hour: 17, minute: 30, durationMin: 15, monthlyTarget: 12 }
};

function parseDays(jsonStr, fallback = [1, 3, 5]) {
  try {
    const arr = JSON.parse(jsonStr || '[]');
    if (Array.isArray(arr)) {
      const clean = [...new Set(arr.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
      return clean;
    }
  } catch (_) {}
  return fallback.slice();
}

function getEnrollmentRow(studentId, subjectId, conn = getDb()) {
  if (!subjectsMod.SUBJECTS[subjectId]) return null;
  return conn.prepare('SELECT * FROM student_enrollments WHERE student_id = ? AND subject_id = ?').get(studentId, subjectId) || null;
}

function isEnrolled(studentId, subjectId, conn = getDb()) {
  const row = getEnrollmentRow(studentId, subjectId, conn);
  return Boolean(row && row.status === 'enrolled');
}

function getEnrolledSubjectIds(studentId, conn = getDb()) {
  const rows = conn.prepare("SELECT subject_id FROM student_enrollments WHERE student_id = ? AND status = 'enrolled'").all(studentId);
  return rows.map((r) => r.subject_id).filter((id) => Boolean(subjectsMod.SUBJECTS[id]));
}

function getStudentEnrollments(studentId, conn = getDb()) {
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) return [];
  const rows = conn.prepare('SELECT * FROM student_enrollments WHERE student_id = ?').all(studentId);
  const bySubj = new Map(rows.map((r) => [r.subject_id, r]));
  const subjMeta = subjectsMod.describeStudentSubjects(stu, conn);

  return subjectsMod.listSubjects().map((sj) => {
    const row = bySubj.get(sj.id) || null;
    const def = DEFAULT_WEEKLY_SCHEDULE[sj.id] || DEFAULT_WEEKLY_SCHEDULE.english;
    const stats = conn.prepare(`
      SELECT
        SUM(CASE WHEN status IN ('booked', 'in_progress') THEN 1 ELSE 0 END) AS upcoming,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) AS missed
      FROM bookings
      WHERE student_id = ? AND subject = ?
    `).get(studentId, sj.id) || {};

    const nextBk = conn.prepare(`
      SELECT id, scheduled_start_iso, duration_min, teacher_id, status
      FROM bookings
      WHERE student_id = ? AND subject = ? AND status IN ('in_progress', 'booked')
      ORDER BY CASE WHEN status = 'in_progress' THEN 0 ELSE 1 END, scheduled_start_iso ASC
      LIMIT 1
    `).get(studentId, sj.id) || null;

    const upcomingCount = Number(stats.upcoming) || 0;
    const completedCount = Number(stats.completed) || 0;
    const missedCount = Number(stats.missed) || 0;
    const status = row ? row.status : 'not_enrolled';
    const scheduleConfigured = Boolean((row && row.schedule_configured) || upcomingCount > 0 || completedCount > 0);
    const weeklyDays = row ? parseDays(row.weekly_days_json, def.days) : def.days;

    return {
      subjectId: sj.id,
      label: sj.label,
      emoji: sj.emoji,
      sprite: SUBJECT_SPRITES[sj.id] || '',
      status, // 'not_enrolled' | 'pending' | 'enrolled' | 'paused'
      isEnrolled: status === 'enrolled',
      isPending: status === 'pending',
      scheduleConfigured,
      readyToLearn: status === 'enrolled' && upcomingCount > 0,
      needsSchedule: status === 'enrolled' && upcomingCount === 0,
      weeklyDays,
      preferredHour: row ? Number(row.preferred_hour) : def.hour,
      preferredMinute: row ? Number(row.preferred_minute) : def.minute,
      durationMin: row ? Number(row.duration_min) : def.durationMin,
      monthlyTarget: row ? Number(row.monthly_target) : def.monthlyTarget,
      enrolledBy: row ? row.enrolled_by : null,
      enrolledAt: row ? row.enrolled_at : null,
      upcomingCount,
      completedCount,
      missedCount,
      nextBookingId: nextBk ? nextBk.id : null,
      nextBookingIso: nextBk ? nextBk.scheduled_start_iso : null,
      nextBookingStatus: nextBk ? nextBk.status : null,
      levelInfo: subjMeta ? subjMeta[sj.id] : null
    };
  });
}

function enrollSubject({
  studentId,
  subjectId,
  status = 'enrolled',
  weeklyDays = null,
  preferredHour = null,
  preferredMinute = null,
  durationMin = null,
  monthlyTarget = null,
  scheduleConfigured = null,
  actorRole = 'parent'
}, conn = getDb()) {
  if (!subjectsMod.SUBJECTS[subjectId]) {
    throw Object.assign(new Error(`ไม่พบวิชา "${subjectId}" ในระบบค่ะ`), { status: 400 });
  }
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const existing = getEnrollmentRow(studentId, subjectId, conn);
  const isParentOrAdmin = actorRole === 'parent' || actorRole === 'superadmin';

  // Students can only submit a 'pending' request; they cannot self-approve or pause an existing enrollment!
  let nextStatus = status;
  if (!isParentOrAdmin) {
    if (existing && existing.status === 'enrolled') {
      throw Object.assign(new Error('น้องลงทะเบียนวิชานี้เรียบร้อยแล้วค่ะ สามารถจัดตารางเรียนได้เลย!'), { status: 409 });
    }
    nextStatus = 'pending';
  } else if (!['enrolled', 'pending', 'paused'].includes(nextStatus)) {
    throw Object.assign(new Error('Invalid enrollment status'), { status: 400 });
  }

  const hasNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const def = DEFAULT_WEEKLY_SCHEDULE[subjectId] || DEFAULT_WEEKLY_SCHEDULE.english;
  const days = Array.isArray(weeklyDays) && weeklyDays.length
    ? [...new Set(weeklyDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : (existing ? parseDays(existing.weekly_days_json, def.days) : def.days);
  const hour = hasNum(preferredHour)
    ? Math.max(6, Math.min(22, Math.round(Number(preferredHour))))
    : (existing ? existing.preferred_hour : def.hour);
  const minute = hasNum(preferredMinute)
    ? Math.max(0, Math.min(55, Math.round(Number(preferredMinute))))
    : (existing ? existing.preferred_minute : def.minute);
  const dur = hasNum(durationMin)
    ? Math.max(10, Math.min(25, Math.round(Number(durationMin))))
    : (existing ? existing.duration_min : def.durationMin);
  const target = hasNum(monthlyTarget)
    ? Math.max(4, Math.min(28, Math.round(Number(monthlyTarget))))
    : (existing ? existing.monthly_target : def.monthlyTarget);
  const schedCfg = scheduleConfigured !== null
    ? (scheduleConfigured ? 1 : 0)
    : (existing ? existing.schedule_configured : 0);

  const now = new Date().toISOString();
  conn.prepare(`
    INSERT INTO student_enrollments (
      student_id, subject_id, status, schedule_configured, weekly_days_json,
      preferred_hour, preferred_minute, duration_min, monthly_target,
      enrolled_by, enrolled_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, subject_id) DO UPDATE SET
      status = excluded.status,
      schedule_configured = MAX(student_enrollments.schedule_configured, excluded.schedule_configured),
      weekly_days_json = excluded.weekly_days_json,
      preferred_hour = excluded.preferred_hour,
      preferred_minute = excluded.preferred_minute,
      duration_min = excluded.duration_min,
      monthly_target = excluded.monthly_target,
      enrolled_by = excluded.enrolled_by,
      updated_at = excluded.updated_at
  `).run(
    studentId, subjectId, nextStatus, schedCfg, JSON.stringify(days),
    hour, minute, dur, target,
    actorRole, existing ? existing.enrolled_at : now, now
  );

  return getStudentEnrollments(studentId, conn).find((e) => e.subjectId === subjectId);
}

function markScheduleConfigured(studentId, subjectId, opts = {}, conn = getDb()) {
  const existing = getEnrollmentRow(studentId, subjectId, conn);
  if (!existing) return;
  const now = new Date().toISOString();
  const daysJson = Array.isArray(opts.days) && opts.days.length
    ? JSON.stringify([...new Set(opts.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort())
    : existing.weekly_days_json;
  const hasNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const hour = hasNum(opts.hour) ? Math.max(6, Math.min(22, Math.round(Number(opts.hour)))) : existing.preferred_hour;
  const minute = hasNum(opts.minute) ? Math.max(0, Math.min(55, Math.round(Number(opts.minute)))) : existing.preferred_minute;
  const dur = hasNum(opts.durationMin) ? Math.max(10, Math.min(25, Math.round(Number(opts.durationMin)))) : existing.duration_min;
  conn.prepare(`
    UPDATE student_enrollments
    SET schedule_configured = 1, weekly_days_json = ?, preferred_hour = ?, preferred_minute = ?, duration_min = ?, updated_at = ?
    WHERE student_id = ? AND subject_id = ?
  `).run(daysJson, hour, minute, dur, now, studentId, subjectId);
}

function unenrollSubject(studentId, subjectId, conn = getDb()) {
  const running = conn.prepare("SELECT id FROM bookings WHERE student_id = ? AND subject = ? AND status = 'in_progress'").get(studentId, subjectId);
  if (running) {
    throw Object.assign(new Error('ไม่สามารถยกเลิกการลงทะเบียนขณะที่กำลังเข้าห้องเรียนวิชานี้ได้ค่ะ'), { status: 409 });
  }
  conn.prepare('DELETE FROM student_enrollments WHERE student_id = ? AND subject_id = ?').run(studentId, subjectId);
  return true;
}

function getPendingEnrollments(familyId = null, conn = getDb()) {
  const rows = familyId
    ? conn.prepare(`
        SELECT e.*, s.nickname, s.name AS student_name, s.avatar_emoji, s.age, s.family_id
        FROM student_enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.status = 'pending' AND s.family_id = ?
        ORDER BY e.updated_at DESC
      `).all(familyId)
    : conn.prepare(`
        SELECT e.*, s.nickname, s.name AS student_name, s.avatar_emoji, s.age, s.family_id
        FROM student_enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.status = 'pending'
        ORDER BY e.updated_at DESC
      `).all();
  return rows.map((r) => ({
    studentId: r.student_id,
    familyId: r.family_id,
    studentNickname: r.nickname,
    studentName: r.student_name,
    studentEmoji: r.avatar_emoji,
    studentAge: r.age,
    subjectId: r.subject_id,
    subjectLabel: subjectsMod.SUBJECTS[r.subject_id] ? subjectsMod.SUBJECTS[r.subject_id].label.th : r.subject_id,
    subjectEmoji: subjectsMod.SUBJECTS[r.subject_id] ? subjectsMod.SUBJECTS[r.subject_id].emoji : '📚',
    requestedAt: r.updated_at
  }));
}

module.exports = {
  SUBJECT_SPRITES,
  DEFAULT_WEEKLY_SCHEDULE,
  getEnrollmentRow,
  isEnrolled,
  getEnrolledSubjectIds,
  getStudentEnrollments,
  enrollSubject,
  markScheduleConfigured,
  unenrollSubject,
  getPendingEnrollments
};
