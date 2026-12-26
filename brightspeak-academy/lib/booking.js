'use strict';
const { execFile } = require('child_process');
const { getDb, getAllSettings, genId, bkkMonthRangeIso, bkkDateKey } = require('./db');
const { TEACHERS, getTeacher, pickRandomTeacher, pickRandomOutfit, pickRandomScene } = require('./teachers');
const { buildDailyLessonPlan } = require('./games');
const enrollmentMod = require('./enrollment');
const subjectsMod = require('./subjects');
const env = require('./env');

function notifyTelegram(html) {
  execFile('/usr/bin/python3', [env.NOTIFY_SCRIPT, html], { timeout: 15000 }, () => {});
}

function minutesUntil(iso, nowMs = Date.now()) {
  return (Date.parse(iso) - nowMs) / 60000;
}

const VALID_SCHEDULE_MODES = new Set(['free', 'approval', 'parent_only']);

function resolveScheduleMode(familyId = null, conn = getDb()) {
  if (familyId) {
    const fam = conn.prepare('SELECT student_schedule_mode FROM families WHERE id = ?').get(familyId);
    if (fam && VALID_SCHEDULE_MODES.has(fam.student_schedule_mode)) {
      return fam.student_schedule_mode;
    }
  }
  const settings = getAllSettings(conn);
  if (settings.allowStudentBooking === false) return 'parent_only';
  if (VALID_SCHEDULE_MODES.has(settings.studentScheduleMode)) return settings.studentScheduleMode;
  return 'free';
}

const BKK_OFFSET_MS = 7 * 3600 * 1000;

// A class left 'in_progress' (tab closed, iPad died) would stay joinable forever and never count.
// Close it once the booked time plus a generous buffer has passed.
const STALE_IN_PROGRESS_BUFFER_MIN = 60;

/**
 * Evaluates booking status & teacher lock rules in real time:
 * - If scheduled start + punctualityGraceMin < now AND not parent_override_unlocked => mark 'missed'
 * - If scheduled start - now < teacherLockHours * 60 AND teacher_id is NULL => auto-assign random teacher + outfit + scene
 */
function reconcileBookings(studentId = null, conn = getDb(), nowMs = Date.now()) {
  const settings = getAllSettings(conn);
  const graceMin = Number(settings.punctualityGraceMin) || 30;
  const lockMin = (Number(settings.teacherLockHours) || 1) * 60;

  const live = studentId
    ? conn.prepare("SELECT * FROM bookings WHERE student_id = ? AND status = 'in_progress'").all(studentId)
    : conn.prepare("SELECT * FROM bookings WHERE status = 'in_progress'").all();
  for (const b of live) {
    const startedMs = Date.parse(b.started_at || b.scheduled_start_iso);
    const staleAfterMs = ((Number(b.duration_min) || 15) + STALE_IN_PROGRESS_BUFFER_MIN) * 60000;
    if (Number.isFinite(startedMs) && nowMs - startedMs > staleAfterMs) {
      conn.prepare(`
        UPDATE bookings SET status = 'completed', completed_at = ?,
          summary = CASE WHEN summary = '' THEN 'คาบนี้ปิดอัตโนมัติ (ไม่ได้กดจบคลาสในแอป)' ELSE summary END
        WHERE id = ? AND status = 'in_progress'
      `).run(new Date(startedMs + (Number(b.duration_min) || 15) * 60000).toISOString(), b.id);
    }
  }

  const rows = studentId
    ? conn.prepare("SELECT * FROM bookings WHERE student_id = ? AND status = 'booked'").all(studentId)
    : conn.prepare("SELECT * FROM bookings WHERE status = 'booked'").all();

  for (const b of rows) {
    const minsLeft = minutesUntil(b.scheduled_start_iso, nowMs);

    // Missed class rule (strict 30-min entry wait window unless parent unlocked)
    if (minsLeft < -graceMin && !b.parent_override_unlocked) {
      conn.prepare("UPDATE bookings SET status = 'missed' WHERE id = ?").run(b.id);
      const stu = conn.prepare('SELECT name, nickname FROM students WHERE id = ?').get(b.student_id);
      const startTime = new Date(b.scheduled_start_iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
      const msg = `⏰ น้อง${stu ? stu.nickname : 'Student'} ไม่ได้เข้าเรียนภายใน ${graceMin} นาทีหลังเวลาจอง (${startTime}) — ครูออกจากห้องเรียนแล้ว`;
      conn.prepare('INSERT INTO alerts (id, family_id, student_id, type, message, sent_telegram, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)').run(
        genId('alr_'), b.family_id, b.student_id, 'missed_class', msg, new Date(nowMs).toISOString()
      );
      continue;
    }

    // Auto-assign teacher + fresh outfit + fresh scene once inside 1-hour lock window (if unassigned)
    if (minsLeft <= lockMin && !b.teacher_id) {
      const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
      const teacher = pickRandomTeacher(stu && stu.last_teacher_id);
      const tMem = conn.prepare('SELECT last_outfit_worn FROM teacher_memories WHERE student_id = ? AND teacher_id = ?').get(b.student_id, teacher.id);
      const outfit = pickRandomOutfit(teacher.id, (tMem && tMem.last_outfit_worn) || (stu && stu.last_outfit_id));
      const scene = pickRandomScene(stu && stu.last_scene_id);
      conn.prepare(`
        UPDATE bookings SET teacher_id = ?, teacher_locked_by = 'auto', outfit_id = ?, scene_id = ?
        WHERE id = ?
      `).run(teacher.id, outfit.id, scene.id, b.id);
    }
  }
}

/**
 * Creates a booking: supports (1) Time + Teacher, (2) Time only (random teacher), or (3) Parent override
 */
function createBooking({
  studentId, scheduledStartIso, durationMin = 15,
  teacherId = null, actorRole = 'student', isAutoScheduled = false, subject = 'english'
}, conn = getDb(), nowMs = Date.now()) {
  if (subject !== undefined && subject !== null && !subjectsMod.SUBJECTS[subject]) {
    throw Object.assign(new Error(`ไม่พบวิชา "${subject}" ในระบบครับ`), { status: 400 });
  }
  const subjectId = subjectsMod.normalizeSubject(subject);
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  // Enrollment Gate: a child MUST be enrolled in this subject before booking or attending classes!
  if (!enrollmentMod.isEnrolled(studentId, subjectId, conn)) {
    const sjLbl = subjectsMod.SUBJECTS[subjectId].label.th;
    throw Object.assign(
      new Error(`น้อง${stu.nickname}ยังไม่ได้ลงทะเบียนเรียนวิชา${sjLbl}ครับ กรุณาลงทะเบียนวิชานี้ก่อนจัดตารางเรียนนะครับ`),
      { status: 403, code: 'not_enrolled', subject: subjectId }
    );
  }

  const startMs = Date.parse(scheduledStartIso);
  if (!Number.isFinite(startMs)) throw Object.assign(new Error('Invalid scheduled time'), { status: 400 });

  const settings = getAllSettings(conn);
  const lockMin = (Number(settings.teacherLockHours) || 1) * 60;
  const minsLeft = (startMs - nowMs) / 60000;

  const isParentOrAdmin = actorRole === 'parent' || actorRole === 'superadmin';
  const scheduleMode = resolveScheduleMode(stu.family_id, conn);
  if (!isParentOrAdmin && scheduleMode === 'parent_only') {
    throw Object.assign(new Error('บ้านนี้ตั้งค่าให้ผู้ปกครองเป็นผู้จัดตารางเรียนให้น้องครับ'), { status: 403, code: 'student_booking_disabled' });
  }

  // Students cannot book in the past; parents can book immediate makeup classes
  if (!isParentOrAdmin && minsLeft < -2) {
    throw Object.assign(new Error('Cannot book a class in the past. Please choose an upcoming time.'), { status: 400 });
  }

  // Enforce 1-hour advance rule for students choosing a specific teacher
  let finalTeacherId = teacherId || null;
  let lockedBy = 'auto';
  if (finalTeacherId) {
    if (!TEACHERS.some((t) => t.id === finalTeacherId)) {
      throw Object.assign(new Error(`ไม่พบคุณครู "${finalTeacherId}" ในระบบครับ`), { status: 400 });
    }
    if (!isParentOrAdmin && minsLeft < lockMin) {
      throw Object.assign(new Error(`Students must choose a specific teacher at least ${settings.teacherLockHours} hour(s) before class so the teacher can prepare!`), { status: 400 });
    }
    getTeacher(finalTeacherId); // validate
    lockedBy = isParentOrAdmin ? 'parent' : 'student';
  }

  // Pick non-repeating outfit & scene if teacher is assigned right away
  let outfitId = null;
  let sceneId = null;
  if (finalTeacherId) {
    const tMem = conn.prepare('SELECT last_outfit_worn FROM teacher_memories WHERE student_id = ? AND teacher_id = ?').get(studentId, finalTeacherId);
    outfitId = pickRandomOutfit(finalTeacherId, tMem && tMem.last_outfit_worn).id;
    sceneId = pickRandomScene(stu.last_scene_id).id;
  }

  // One child can only be in one class at a time — reject overlapping slots
  const durMin = Math.max(10, Math.min(25, Number(durationMin) || 15));
  const overlapping = conn.prepare(`
    SELECT id, scheduled_start_iso, duration_min FROM bookings
    WHERE student_id = ? AND status IN ('booked', 'in_progress')
  `).all(studentId).find((o) => {
    const oStart = Date.parse(o.scheduled_start_iso);
    const oEnd = oStart + (Number(o.duration_min) || 15) * 60000;
    return startMs < oEnd && oStart < startMs + durMin * 60000;
  });
  if (overlapping) {
    throw Object.assign(new Error('มีคิวเรียนที่จองไว้ในช่วงเวลานี้แล้วครับ (เวลาซ้อนกัน)'), { status: 409, code: 'overlap' });
  }

  const id = genId('bk_');
  const nowIso = new Date(nowMs).toISOString();
  conn.prepare(`
    INSERT INTO bookings (
      id, student_id, family_id, scheduled_start_iso, duration_min,
      teacher_id, teacher_locked_by, outfit_id, scene_id,
      status, is_auto_scheduled, parent_override_unlocked, created_at, subject
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'booked', ?, ?, ?, ?)
  `).run(
    id, studentId, stu.family_id, new Date(startMs).toISOString(), durMin,
    finalTeacherId, lockedBy, outfitId, sceneId,
    isAutoScheduled ? 1 : 0, isParentOrAdmin && minsLeft <= 5 ? 1 : 0, nowIso, subjectId
  );

  enrollmentMod.markScheduleConfigured(studentId, subjectId, {}, conn);
  reconcileBookings(studentId, conn, nowMs);
  return conn.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
}

/**
 * Updates teacher selection on an existing booking — enforces 1-hour lock for students; parents can always override
 */
function updateBookingTeacher(bookingId, teacherId, actorRole = 'student', conn = getDb(), nowMs = Date.now()) {
  const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw Object.assign(new Error('Booking not found'), { status: 404 });
  if (b.status !== 'booked') throw Object.assign(new Error('Only upcoming booked classes can be changed'), { status: 400 });

  const settings = getAllSettings(conn);
  const lockMin = (Number(settings.teacherLockHours) || 1) * 60;
  const minsLeft = minutesUntil(b.scheduled_start_iso, nowMs);
  const isParentOrAdmin = actorRole === 'parent' || actorRole === 'superadmin';

  if (!isParentOrAdmin && minsLeft < lockMin) {
    throw Object.assign(new Error('Teacher selection is locked within 1 hour of class start — your teacher is already preparing your lesson!'), { status: 403 });
  }

  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
  const finalTeacher = teacherId ? getTeacher(teacherId).id : null;
  let outfitId = null;
  let sceneId = b.scene_id;
  if (finalTeacher) {
    const tMem = conn.prepare('SELECT last_outfit_worn FROM teacher_memories WHERE student_id = ? AND teacher_id = ?').get(b.student_id, finalTeacher);
    outfitId = pickRandomOutfit(finalTeacher, tMem && tMem.last_outfit_worn).id;
    sceneId = sceneId || pickRandomScene(stu && stu.last_scene_id).id;
  }

  conn.prepare(`
    UPDATE bookings SET teacher_id = ?, teacher_locked_by = ?, outfit_id = ?, scene_id = ?
    WHERE id = ?
  `).run(finalTeacher, finalTeacher ? (isParentOrAdmin ? 'parent' : 'student') : 'auto', outfitId, sceneId, bookingId);

  return conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
}

/**
 * Secret Parent Override: unlock a missed class or create an instant makeup slot
 */
function parentUnlockBooking(bookingId, conn = getDb(), nowMs = Date.now()) {
  const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw Object.assign(new Error('Booking not found'), { status: 404 });
  // Re-opening a finished class would let it be completed (and its stars counted) a second time
  if (b.status === 'completed') throw Object.assign(new Error('คาบนี้เรียนจบแล้ว เปิดซ้ำไม่ได้ครับ'), { status: 409 });
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
  const teacherId = b.teacher_id || pickRandomTeacher(stu && stu.last_teacher_id).id;
  const outfitId = b.outfit_id || pickRandomOutfit(teacherId, stu && stu.last_outfit_id).id;
  const sceneId = b.scene_id || pickRandomScene(stu && stu.last_scene_id).id;

  conn.prepare(`
    UPDATE bookings
    SET status = 'booked', parent_override_unlocked = 1, scheduled_start_iso = ?,
        teacher_id = ?, outfit_id = ?, scene_id = ?,
        reschedule_requested_iso = NULL, reschedule_status = '', reschedule_note = '', reschedule_requested_at = NULL
    WHERE id = ?
  `).run(new Date(nowMs).toISOString(), teacherId, outfitId, sceneId, bookingId);

  return conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
}

/**
 * Reschedule an upcoming booking:
 * - Parent / Super Admin OR Student in 'free' mode: moves time immediately (with overlap guard)
 * - Student in 'approval' mode: stores pending reschedule request for parent 1-tap approval
 * - Student in 'parent_only' mode: rejected (403)
 */
function rescheduleBooking({ bookingId, newStartIso, note = '', actorRole = 'student' }, conn = getDb(), nowMs = Date.now()) {
  const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw Object.assign(new Error('ไม่พบคิวเรียนนี้ครับ'), { status: 404 });

  const isParentOrAdmin = actorRole === 'parent' || actorRole === 'superadmin';
  const allowedStatuses = isParentOrAdmin ? ['booked', 'missed'] : ['booked'];
  if (!allowedStatuses.includes(b.status)) {
    throw Object.assign(new Error('เลื่อนเวลาได้เฉพาะคิวที่ยังไม่เริ่มเรียนครับ'), { status: 409 });
  }

  const scheduleMode = resolveScheduleMode(b.family_id, conn);
  if (!isParentOrAdmin && scheduleMode === 'parent_only') {
    throw Object.assign(new Error('บ้านนี้ตั้งค่าให้ผู้ปกครองเป็นผู้จัดเวลาเรียนให้เท่านั้นครับ'), { status: 403, code: 'student_booking_disabled' });
  }

  const origStartMs = Date.parse(b.scheduled_start_iso);
  if (!isParentOrAdmin && Number.isFinite(origStartMs) && origStartMs <= nowMs) {
    throw Object.assign(new Error('ถึงเวลาเรียนแล้ว ไม่สามารถขอเลื่อนเวลาได้ครับ'), { status: 400, code: 'already_started' });
  }

  const newStartMs = Date.parse(newStartIso);
  if (!Number.isFinite(newStartMs)) {
    throw Object.assign(new Error('เวลาใหม่ไม่ถูกต้องครับ'), { status: 400 });
  }
  if (!isParentOrAdmin && newStartMs < nowMs - 2 * 60 * 1000) {
    throw Object.assign(new Error('ไม่สามารถเลื่อนไปเวลาย้อนหลังได้ครับ กรุณาเลือกตอนนี้หรือเวลาข้างหน้า'), { status: 400 });
  }

  const durMin = Math.max(10, Math.min(25, Number(b.duration_min) || 15));
  const overlapping = conn.prepare(`
    SELECT id, scheduled_start_iso, duration_min FROM bookings
    WHERE student_id = ? AND id != ? AND status IN ('booked', 'in_progress')
  `).all(b.student_id, b.id).find((o) => {
    const oStart = Date.parse(o.scheduled_start_iso);
    const oEnd = oStart + (Number(o.duration_min) || 15) * 60000;
    return newStartMs < oEnd && oStart < newStartMs + durMin * 60000;
  });
  if (overlapping) {
    throw Object.assign(new Error('มีคิวเรียนอื่นในช่วงเวลานี้แล้วครับ ลองเลือกเวลาอื่นนะ'), { status: 409, code: 'overlap' });
  }

  const cleanIso = new Date(newStartMs).toISOString();
  const cleanNote = String(note || '').trim().slice(0, 140);
  const nowIso = new Date(nowMs).toISOString();

  if (!isParentOrAdmin && scheduleMode === 'approval') {
    conn.prepare(`
      UPDATE bookings
      SET reschedule_requested_iso = ?, reschedule_status = 'pending',
          reschedule_note = ?, reschedule_requested_at = ?
      WHERE id = ?
    `).run(cleanIso, cleanNote, nowIso, b.id);
    const stu = conn.prepare('SELECT nickname FROM students WHERE id = ?').get(b.student_id);
    const newTimeLbl = new Date(newStartMs).toLocaleString('th-TH', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok'
    });
    conn.prepare('INSERT INTO alerts (id, family_id, student_id, type, message, sent_telegram, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)').run(
      genId('alr_'), b.family_id, b.student_id, 'reschedule_request',
      `🕐 น้อง${stu ? stu.nickname : ''} ขอเลื่อนเวลาเรียนเป็น ${newTimeLbl}`, nowIso
    );
    return { mode: 'pending', booking: conn.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id) };
  }

  const settings = getAllSettings(conn);
  const lockMin = (Number(settings.teacherLockHours) || 1) * 60;
  const resetAutoTeacher = b.teacher_locked_by === 'auto' && ((newStartMs - nowMs) / 60000) > lockMin;
  conn.prepare(`
    UPDATE bookings
    SET scheduled_start_iso = ?, status = 'booked', parent_override_unlocked = ?,
        teacher_id = ?, outfit_id = ?, scene_id = ?,
        reschedule_requested_iso = NULL, reschedule_status = '', reschedule_note = '', reschedule_requested_at = NULL
    WHERE id = ?
  `).run(
    cleanIso,
    isParentOrAdmin && ((newStartMs - nowMs) / 60000) <= 5 ? 1 : 0,
    resetAutoTeacher ? null : b.teacher_id,
    resetAutoTeacher ? null : b.outfit_id,
    resetAutoTeacher ? null : b.scene_id,
    b.id
  );
  reconcileBookings(b.student_id, conn, nowMs);
  return { mode: 'applied', booking: conn.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id) };
}

function cancelRescheduleRequest(bookingId, conn = getDb()) {
  const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw Object.assign(new Error('Booking not found'), { status: 404 });
  conn.prepare(`
    UPDATE bookings
    SET reschedule_requested_iso = NULL, reschedule_status = '', reschedule_note = '', reschedule_requested_at = NULL
    WHERE id = ?
  `).run(b.id);
  return conn.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id);
}

function decideReschedule({ bookingId, approve = true }, conn = getDb(), nowMs = Date.now()) {
  const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw Object.assign(new Error('Booking not found'), { status: 404 });
  if (b.reschedule_status !== 'pending' || !b.reschedule_requested_iso) {
    throw Object.assign(new Error('ไม่มีคำขอเลื่อนเวลาที่รออนุมัติครับ'), { status: 409 });
  }
  if (!approve) {
    conn.prepare(`
      UPDATE bookings
      SET reschedule_requested_iso = NULL, reschedule_status = 'rejected', reschedule_note = ''
      WHERE id = ?
    `).run(b.id);
    return { approved: false, booking: conn.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id) };
  }

  const rawStartMs = Date.parse(b.reschedule_requested_iso);
  if (!Number.isFinite(rawStartMs)) {
    throw Object.assign(new Error('เวลาที่ขอเลื่อนไม่ถูกต้องครับ'), { status: 400 });
  }
  // If time passed while waiting for parent approval (e.g. child asked "learn now"),
  // clamp to now and unlock so approving never immediately expires into 'missed'.
  const isImmediateApproval = rawStartMs <= nowMs + 10 * 60 * 1000;
  const newStartMs = rawStartMs < nowMs ? nowMs : rawStartMs;
  const effectiveIso = new Date(newStartMs).toISOString();
  const durMin = Math.max(10, Math.min(25, Number(b.duration_min) || 15));
  const overlapping = conn.prepare(`
    SELECT id, scheduled_start_iso, duration_min FROM bookings
    WHERE student_id = ? AND id != ? AND status IN ('booked', 'in_progress')
  `).all(b.student_id, b.id).find((o) => {
    const oStart = Date.parse(o.scheduled_start_iso);
    const oEnd = oStart + (Number(o.duration_min) || 15) * 60000;
    return newStartMs < oEnd && oStart < newStartMs + durMin * 60000;
  });
  if (overlapping) {
    throw Object.assign(new Error('เวลาที่น้องขอเลื่อนไปซ้อนกับคิวอื่นแล้วครับ กรุณาปฏิเสธหรือเลือกเวลาอื่น'), { status: 409, code: 'overlap' });
  }

  const settings = getAllSettings(conn);
  const lockMin = (Number(settings.teacherLockHours) || 1) * 60;
  const resetAutoTeacher = b.teacher_locked_by === 'auto' && ((newStartMs - nowMs) / 60000) > lockMin;
  conn.prepare(`
    UPDATE bookings
    SET scheduled_start_iso = ?, status = 'booked', parent_override_unlocked = ?,
        teacher_id = ?, outfit_id = ?, scene_id = ?,
        reschedule_requested_iso = NULL, reschedule_status = 'approved', reschedule_note = ''
    WHERE id = ?
  `).run(
    effectiveIso,
    isImmediateApproval ? 1 : 0,
    resetAutoTeacher ? null : b.teacher_id,
    resetAutoTeacher ? null : b.outfit_id,
    resetAutoTeacher ? null : b.scene_id,
    b.id
  );
  reconcileBookings(b.student_id, conn, nowMs);
  return { approved: true, booking: conn.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id) };
}

function getPendingReschedules(familyId = null, conn = getDb()) {
  const rows = familyId
    ? conn.prepare(`
        SELECT b.*, s.nickname, s.name AS student_name, s.avatar_emoji
        FROM bookings b JOIN students s ON s.id = b.student_id
        WHERE b.status = 'booked' AND b.reschedule_status = 'pending' AND b.reschedule_requested_iso IS NOT NULL AND b.family_id = ?
        ORDER BY b.reschedule_requested_at DESC
      `).all(familyId)
    : conn.prepare(`
        SELECT b.*, s.nickname, s.name AS student_name, s.avatar_emoji
        FROM bookings b JOIN students s ON s.id = b.student_id
        WHERE b.status = 'booked' AND b.reschedule_status = 'pending' AND b.reschedule_requested_iso IS NOT NULL
        ORDER BY b.reschedule_requested_at DESC
      `).all();
  return rows.map((r) => {
    const subj = subjectsMod.normalizeSubject(r.subject);
    const sj = subjectsMod.SUBJECTS[subj];
    return {
      bookingId: r.id,
      studentId: r.student_id,
      familyId: r.family_id,
      studentNickname: r.nickname,
      studentName: r.student_name,
      studentEmoji: r.avatar_emoji,
      subject: subj,
      subjectLabel: sj ? sj.label.th : subj,
      subjectEmoji: sj ? sj.emoji : '📚',
      originalStartIso: r.scheduled_start_iso,
      requestedStartIso: r.reschedule_requested_iso,
      note: r.reschedule_note || '',
      requestedAt: r.reschedule_requested_at
    };
  });
}

/**
 * Auto-Schedule Generator: automatically fills the rest of the month up to student's monthly target
 * based on preferred weekdays (0=Sun..6=Sat) and preferred local time (Asia/Bangkok UTC+7)
 */
function autoScheduleMonth(studentId, { days = [1, 3, 5, 6], hour = 17, minute = 30, durationMin = 15, targetCount = null, subject = 'english' } = {}, conn = getDb(), nowMs = Date.now()) {
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const cleanDays = [...new Set((Array.isArray(days) ? days : [1, 3, 5, 6]).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
  if (!cleanDays.length) {
    throw Object.assign(new Error('กรุณาเลือกวันเรียนอย่างน้อย 1 วันครับ'), { status: 400 });
  }
  const hasNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const cleanHour = Math.max(6, Math.min(22, hasNum(hour) ? Math.round(Number(hour)) : 17));
  const cleanMinute = Math.max(0, Math.min(55, hasNum(minute) ? Math.round(Number(minute)) : 30));
  const cleanDur = Math.max(10, Math.min(25, Number(durationMin) || 15));

  // Resolve enrolled target subject(s)
  let targetSubjects = [];
  if (subject === 'both' || subject === 'all') {
    targetSubjects = enrollmentMod.getEnrolledSubjectIds(studentId, conn);
    if (!targetSubjects.length) {
      throw Object.assign(new Error(`น้อง${stu.nickname}ยังไม่ได้ลงทะเบียนวิชาเรียนใดเลยครับ กรุณาลงทะเบียนวิชาก่อนจัดตารางเรียนนะครับ`), { status: 403, code: 'not_enrolled' });
    }
  } else {
    if (!subjectsMod.SUBJECTS[subject]) {
      throw Object.assign(new Error(`ไม่พบวิชา "${subject}" ในระบบครับ`), { status: 400 });
    }
    if (!enrollmentMod.isEnrolled(studentId, subject, conn)) {
      const sjLbl = subjectsMod.SUBJECTS[subject].label.th;
      throw Object.assign(new Error(`น้อง${stu.nickname}ยังไม่ได้ลงทะเบียนวิชา${sjLbl}ครับ กรุณาลงทะเบียนวิชาก่อนจัดตารางเรียนนะครับ`), { status: 403, code: 'not_enrolled', subject });
    }
    targetSubjects = [subject];
  }

  // Save preferred schedule for future reference
  conn.prepare('UPDATE students SET preferred_schedule_json = ? WHERE id = ?').run(
    JSON.stringify({ days: cleanDays, hour: cleanHour, minute: cleanMinute, durationMin: cleanDur, subject }), studentId
  );

  const bkkOffsetMs = 7 * 3600 * 1000;
  const bkkNow = new Date(nowMs + bkkOffsetMs);
  const year = bkkNow.getUTCFullYear();
  const month = bkkNow.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const [monthStartIso, monthEndIso] = bkkMonthRangeIso(year, month);

  const existingMonth = conn.prepare(`
    SELECT scheduled_start_iso, status, subject FROM bookings
    WHERE student_id = ? AND scheduled_start_iso >= ? AND scheduled_start_iso < ? AND status IN ('booked', 'in_progress', 'completed')
  `).all(studentId, monthStartIso, monthEndIso);

  // Track occupied (dateKey + subject) so a child can schedule English AND Math on the same day at different hours!
  const occupiedByDaySubj = new Set(existingMonth.map((b) => `${bkkDateKey(b.scheduled_start_iso)}|${subjectsMod.normalizeSubject(b.subject)}`));
  const existingForTargets = existingMonth.filter((b) => targetSubjects.includes(subjectsMod.normalizeSubject(b.subject)));
  const goal = Math.max(4, Math.min(28, Number(targetCount) || stu.monthly_target_classes || 16));
  let remaining = Math.max(0, goal - existingForTargets.length);
  const created = [];

  // Scan from today through end of month (and up to 10 days into next month if fewer than 4 days remain this month)
  const extraNextMonthDays = (daysInMonth - bkkNow.getUTCDate()) < 4 ? 10 : 0;
  const totalScanDays = (daysInMonth - bkkNow.getUTCDate()) + extraNextMonthDays;

  for (let offset = 0; offset <= totalScanDays && remaining > 0; offset += 1) {
    const candDate = new Date(Date.UTC(year, month, bkkNow.getUTCDate() + offset, cleanHour, cleanMinute, 0) - bkkOffsetMs);
    const utcCandidateMs = candDate.getTime();
    if (utcCandidateMs < nowMs + 70 * 60 * 1000) continue; // at least > 1h ahead
    const dow = new Date(utcCandidateMs + bkkOffsetMs).getUTCDay();
    if (!cleanDays.includes(dow)) continue;

    const dk = bkkDateKey(utcCandidateMs);
    const pickSubj = targetSubjects[created.length % targetSubjects.length];
    if (occupiedByDaySubj.has(`${dk}|${pickSubj}`)) continue;

    let bk;
    try {
      bk = createBooking({
        studentId,
        scheduledStartIso: new Date(utcCandidateMs).toISOString(),
        durationMin: cleanDur,
        teacherId: null, // auto-random teacher 1h before class
        actorRole: 'parent',
        isAutoScheduled: true,
        subject: pickSubj
      }, conn, nowMs);
    } catch (e) {
      if (e.code === 'overlap') continue;
      throw e;
    }
    created.push(bk);
    occupiedByDaySubj.add(`${dk}|${pickSubj}`);
    remaining -= 1;
  }

  for (const sj of targetSubjects) {
    enrollmentMod.markScheduleConfigured(studentId, sj, { days: cleanDays, hour: cleanHour, minute: cleanMinute, durationMin: cleanDur }, conn);
  }

  return {
    createdCount: created.length,
    monthlyGoal: goal,
    totalThisMonth: existingForTargets.length + created.length,
    subjects: targetSubjects,
    created
  };
}

/**
 * Evaluates whether a student can enter a booking right now (enforcing punctuality + early join window)
 */
function canJoinBooking(booking, conn = getDb(), nowMs = Date.now()) {
  const settings = getAllSettings(conn);
  const earlyMin = Number(settings.earlyJoinMin) || 10;
  const graceMin = Number(settings.punctualityGraceMin) || 30;
  const minsLeft = minutesUntil(booking.scheduled_start_iso, nowMs);
  const entryDeadlineIso = new Date(Date.parse(booking.scheduled_start_iso) + graceMin * 60000).toISOString();
  const waitRemainingMin = Math.max(0, Math.ceil(graceMin + minsLeft));

  if (booking.status === 'completed') return { ok: false, reason: 'already_completed', graceMin, entryDeadlineIso, message: 'This class is already finished!' };
  if (booking.status === 'cancelled') return { ok: false, reason: 'cancelled', graceMin, entryDeadlineIso, message: 'This class was cancelled.' };
  if (booking.status === 'missed' && !booking.parent_override_unlocked) {
    return { ok: false, reason: 'missed', graceMin, entryDeadlineIso, message: `⏰ หมดเวลาเข้าเรียนแล้ว (เกิน ${graceMin} นาทีหลังเวลาจอง — คุณครูออกจากห้องแล้วครับ)` };
  }
  if (booking.status === 'in_progress') {
    // Rejoin after a reload / dropped iPad is fine while the class is still running
    const startedMs = Date.parse(booking.started_at || booking.scheduled_start_iso);
    const endMs = startedMs + ((Number(booking.duration_min) || 15) + STALE_IN_PROGRESS_BUFFER_MIN) * 60000;
    if (Number.isFinite(startedMs) && nowMs > endMs) {
      return { ok: false, reason: 'already_completed', graceMin, entryDeadlineIso, message: 'This class is already finished!' };
    }
    return { ok: true, minsLeft, graceMin, entryDeadlineIso, waitRemainingMin };
  }
  if (booking.parent_override_unlocked) {
    return { ok: true, minsLeft, graceMin, entryDeadlineIso, waitRemainingMin };
  }
  if (minsLeft > earlyMin) {
    return { ok: false, reason: 'too_early', minsLeft: Math.ceil(minsLeft), graceMin, entryDeadlineIso, message: `ห้องเรียนเปิดก่อนเวลา ${earlyMin} นาที (เหลืออีก ${Math.ceil(minsLeft)} นาที)` };
  }
  if (minsLeft < -graceMin) {
    return { ok: false, reason: 'missed', graceMin, entryDeadlineIso, message: `⏰ หมดเวลาเข้าเรียนแล้ว (เกิน ${graceMin} นาทีหลังเวลาจอง — คุณครูไม่รอแล้วครับ)` };
  }
  return { ok: true, minsLeft, graceMin, entryDeadlineIso, waitRemainingMin };
}

/**
 * Starts a class session: ensures teacher, non-repeating outfit, non-repeating scene, and daily 3-4 game lesson plan
 */
function startClassSession(bookingId, conn = getDb(), nowMs = Date.now()) {
  const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw Object.assign(new Error('Booking not found'), { status: 404 });
  reconcileBookings(b.student_id, conn, nowMs);
  const fresh = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  const subjectId = subjectsMod.normalizeSubject(fresh.subject);
  if (!enrollmentMod.isEnrolled(fresh.student_id, subjectId, conn)) {
    const sjLbl = subjectsMod.SUBJECTS[subjectId].label.th;
    throw Object.assign(new Error(`ยังไม่ได้ลงทะเบียนวิชา${sjLbl}ครับ กรุณาลงทะเบียนวิชาก่อนเข้าห้องเรียนนะครับ`), { status: 403, code: 'not_enrolled' });
  }
  const check = canJoinBooking(fresh, conn, nowMs);
  if (!check.ok) throw Object.assign(new Error(check.message), { status: 403, code: check.reason });

  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(fresh.student_id);
  const teacherId = fresh.teacher_id || pickRandomTeacher(stu && stu.last_teacher_id).id;
  const tMem = conn.prepare('SELECT last_outfit_worn FROM teacher_memories WHERE student_id = ? AND teacher_id = ?').get(fresh.student_id, teacherId);
  const outfitId = fresh.outfit_id || pickRandomOutfit(teacherId, tMem && tMem.last_outfit_worn).id;
  const sceneId = fresh.scene_id || pickRandomScene(stu && stu.last_scene_id).id;

  let lessonPlan = null;
  if (fresh.lesson_plan_json) {
    try { lessonPlan = JSON.parse(fresh.lesson_plan_json); } catch (_) { lessonPlan = null; }
  }
  if (!lessonPlan && fresh.subject === 'math') {
    lessonPlan = require('./subjects').math.buildLessonPlan(stu, fresh.duration_min, conn, { settings: getAllSettings(conn), seedKey: fresh.id });
  }
  if (!lessonPlan) {
    let readyVideos = [];
    try { readyVideos = require('./video-lessons').listVideoLessons(conn).filter((v) => v.status === 'ready' && v.hasFile); } catch (_) {}
    lessonPlan = buildDailyLessonPlan(stu, fresh.duration_min, conn, readyVideos);
  }

  conn.prepare(`
    UPDATE bookings
    SET status = 'in_progress', teacher_id = ?, outfit_id = ?, scene_id = ?,
        lesson_plan_json = ?, started_at = COALESCE(started_at, ?)
    WHERE id = ?
  `).run(teacherId, outfitId, sceneId, JSON.stringify(lessonPlan), new Date(nowMs).toISOString(), bookingId);

  return {
    booking: conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId),
    lessonPlan
  };
}

/**
 * Computes Monthly Class Quota Progress & Triggers Alerts if falling behind target (10-20 classes/month)
 */
function getMonthlyQuotaReport(familyId = null, conn = getDb(), nowMs = Date.now(), sendTelegramIfBehind = false) {
  const bkkOffsetMs = 7 * 3600 * 1000;
  const bkkNow = new Date(nowMs + bkkOffsetMs);
  const year = bkkNow.getUTCFullYear();
  const month = bkkNow.getUTCMonth();
  const dayOfMonth = bkkNow.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  const [monthStartIso, monthEndIso] = bkkMonthRangeIso(year, month);
  const expectedRatio = dayOfMonth / daysInMonth;

  const students = familyId
    ? conn.prepare('SELECT * FROM students WHERE family_id = ?').all(familyId)
    : conn.prepare('SELECT * FROM students').all();

  const settings = getAllSettings(conn);
  const report = [];
  const behindAlerts = [];

  for (const stu of students) {
    const enrolledSubjects = enrollmentMod.getEnrolledSubjectIds(stu.id, conn);
    const counts = conn.prepare(`
      SELECT
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status IN ('booked', 'in_progress') THEN 1 ELSE 0 END) AS upcoming,
        SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) AS missed,
        SUM(CASE WHEN status = 'completed' AND subject = 'english' THEN 1 ELSE 0 END) AS en_completed,
        SUM(CASE WHEN status IN ('booked', 'in_progress') AND subject = 'english' THEN 1 ELSE 0 END) AS en_upcoming,
        SUM(CASE WHEN status = 'completed' AND subject = 'math' THEN 1 ELSE 0 END) AS math_completed,
        SUM(CASE WHEN status IN ('booked', 'in_progress') AND subject = 'math' THEN 1 ELSE 0 END) AS math_upcoming
      FROM bookings
      WHERE student_id = ? AND scheduled_start_iso >= ? AND scheduled_start_iso < ?
    `).get(stu.id, monthStartIso, monthEndIso);

    const completed = Number(counts.completed) || 0;
    const upcoming = Number(counts.upcoming) || 0;
    const missed = Number(counts.missed) || 0;
    const target = Number(stu.monthly_target_classes) || settings.defaultMonthlyTarget || 16;
    const expectedByNow = Math.max(1, Math.floor(target * expectedRatio));
    const remainingToGoal = Math.max(0, target - completed);
    const daysLeft = Math.max(0, daysInMonth - dayOfMonth);
    const status = enrolledSubjects.length === 0
      ? 'not_enrolled'
      : completed >= target
        ? 'achieved'
        : (completed + upcoming < target && dayOfMonth >= 5) || (completed < expectedByNow - 1 && dayOfMonth >= 7)
          ? 'behind'
          : 'on_track';

    const item = {
      studentId: stu.id,
      familyId: stu.family_id,
      name: stu.name,
      nickname: stu.nickname,
      month: monthPrefix,
      enrolledSubjects,
      bySubject: {
        english: { completed: Number(counts.en_completed) || 0, upcoming: Number(counts.en_upcoming) || 0 },
        math: { completed: Number(counts.math_completed) || 0, upcoming: Number(counts.math_upcoming) || 0 }
      },
      completed,
      upcoming,
      missed,
      target,
      remainingToGoal,
      daysLeft,
      progressPct: Math.min(100, Math.round((completed / target) * 100)),
      status,
      alertText: status === 'not_enrolled'
        ? `📝 น้อง${stu.nickname} ยังไม่ได้ลงทะเบียนวิชาเรียน — ลงทะเบียนภาษาอังกฤษหรือคณิตศาสตร์แล้วจัดตารางเรียนได้เลยครับ`
        : status === 'behind'
          ? `⚠️ น้อง${stu.nickname} เรียนไปแล้ว ${completed}/${target} คาบในเดือนนี้ (จองไว้อีก ${upcoming} คาบ · เหลือเวลาอีก ${daysLeft} วัน) — รีบจองเวลาเพิ่มเพื่อให้ครบเป้าครับ!`
          : status === 'achieved'
            ? `🏆 ยอดเยี่ยม! น้อง${stu.nickname} เรียนครบเป้า ${completed}/${target} คาบเดือนนี้แล้ว!`
            : `✅ น้อง${stu.nickname} กำลังทำได้ดี (${completed}/${target} คาบ · จองเพิ่มแล้ว ${upcoming} คาบ)`
    };
    report.push(item);

    if (status === 'behind') {
      behindAlerts.push(item);
      // Record at most 1 quota alert per student per Bangkok day
      const todayBkk = bkkDateKey(nowMs);
      const recentAlert = conn.prepare("SELECT created_at FROM alerts WHERE student_id = ? AND type = 'monthly_quota' ORDER BY created_at DESC LIMIT 1").get(stu.id);
      const existsToday = recentAlert && bkkDateKey(recentAlert.created_at) === todayBkk;
      if (!existsToday) {
        conn.prepare('INSERT INTO alerts (id, family_id, student_id, type, message, sent_telegram, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          genId('alr_'), stu.family_id, stu.id, 'monthly_quota', item.alertText, sendTelegramIfBehind ? 1 : 0, new Date(nowMs).toISOString()
        );
      }
    }
  }

  if (sendTelegramIfBehind && settings.telegramAlertsEnabled && behindAlerts.length > 0) {
    const lines = behindAlerts.map((a) => `• <b>${a.nickname}</b>: ${a.completed}/${a.target} คาบ (จองอีก ${a.upcoming}, พลาด ${a.missed})`);
    notifyTelegram(`📚 <b>BrightSpeak VIP Academy — แจ้งเตือนเป้าเรียนประจำเดือน</b>\n${lines.join('\n')}\nกรุณากระตุ้นน้องหรือใช้ Auto-Schedule จองเวลาเพิ่มครับ`);
  }

  return report;
}

module.exports = {
  notifyTelegram,
  resolveScheduleMode,
  reconcileBookings,
  createBooking,
  updateBookingTeacher,
  parentUnlockBooking,
  rescheduleBooking,
  cancelRescheduleRequest,
  decideReschedule,
  getPendingReschedules,
  autoScheduleMonth,
  canJoinBooking,
  startClassSession,
  getMonthlyQuotaReport,
  minutesUntil,
  bkkMonthRangeIso
};
