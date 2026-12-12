'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brightspeak-enr-test-'));
process.env.BRIGHTSPEAK_DATA_DIR = tmpDir;

const dbMod = require('../lib/db');
const bookingMod = require('../lib/booking');
const enrollmentMod = require('../lib/enrollment');
const rewardsMod = require('../lib/rewards');
const { createServer } = require('../server');

const conn = dbMod.getDb();

async function withServer(fn) {
  const srv = createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
}

async function reqJson(base, p, { method = 'GET', body = null, cookie = '' } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${base}${p}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: setCookie.split(';')[0] || cookie };
}

test('pending relative family is blocked from family-code and student-pin until Super Admin approves', async () => {
  await withServer(async (base) => {
    const reg = await reqJson(base, '/api/auth/register-parent', {
      method: 'POST',
      body: {
        familyName: 'บ้านญาติรอตรวจ',
        displayName: 'แม่เมย์',
        email: 'may-pending@example.com',
        password: 'password123'
      }
    });
    assert.strictEqual(reg.status, 201);
    const famCode = reg.data.familyCode;
    assert.ok(famCode);

    // Pending family MUST be rejected at family-code kiosk!
    const blocked = await reqJson(base, '/api/auth/family-code', {
      method: 'POST',
      body: { familyCode: famCode }
    });
    assert.strictEqual(blocked.status, 403);

    // Login as Super Admin and approve the parent user
    const sa = await reqJson(base, '/api/auth/login', {
      method: 'POST',
      body: { email: 'asri.utcc@gmail.com', password: process.env.BRIGHTSPEAK_SUPERADMIN_PASSWORD || '2569' }
    });
    assert.strictEqual(sa.status, 200);
    const pendingUser = conn.prepare('SELECT id FROM users WHERE email = ?').get('may-pending@example.com');
    assert.ok(pendingUser);

    const appr = await reqJson(base, `/api/admin/users/${pendingUser.id}`, {
      method: 'PATCH',
      cookie: sa.cookie,
      body: { status: 'active' }
    });
    assert.strictEqual(appr.status, 200);

    // Now family-code succeeds!
    const ok = await reqJson(base, '/api/auth/family-code', {
      method: 'POST',
      body: { familyCode: famCode }
    });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.data.family.family_code, famCode);
  });
});

test('strict enrollment & timetable flow: brand-new child cannot book until enrolled, student requests pending, parent approves & schedules both subjects', async () => {
  await withServer(async (base) => {
    const sa = await reqJson(base, '/api/auth/login', {
      method: 'POST',
      body: { email: 'asri.utcc@gmail.com', password: process.env.BRIGHTSPEAK_SUPERADMIN_PASSWORD || '2569' }
    });
    assert.strictEqual(sa.status, 200);

    // 1. Create a brand-new 3-year-old student WITHOUT initial enrollments
    const created = await reqJson(base, '/api/students', {
      method: 'POST',
      cookie: sa.cookie,
      body: {
        name: 'น้องต้นกล้า',
        nickname: 'Tonkla',
        age: 3,
        pinCode: '2468',
        avatarEmoji: '🐘'
      }
    });
    assert.strictEqual(created.status, 201);
    const stu = created.data.student;
    assert.strictEqual(stu.age, 3);
    assert.strictEqual(stu.avatarSprite, 'avatar-elephant');
    assert.strictEqual(stu.enrollments.filter((e) => e.isEnrolled).length, 0);

    // 2. Login as student via PIN
    const stuLogin = await reqJson(base, '/api/auth/student-pin', {
      method: 'POST',
      body: { studentId: stu.id, pin: '2468' }
    });
    assert.strictEqual(stuLogin.status, 200);

    // 3. Attempting to book English or Math before enrollment MUST fail with 403 not_enrolled
    const futureIso = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
    const bookEnFail = await reqJson(base, '/api/bookings', {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { scheduledStartIso: futureIso, durationMin: 15, subject: 'english' }
    });
    assert.strictEqual(bookEnFail.status, 403);
    assert.strictEqual(bookEnFail.data.code, 'not_enrolled');

    const bookMathFail = await reqJson(base, '/api/bookings', {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { scheduledStartIso: futureIso, durationMin: 15, subject: 'math' }
    });
    assert.strictEqual(bookMathFail.status, 403);
    assert.strictEqual(bookMathFail.data.code, 'not_enrolled');

    // 4. Student requests enrollment in Math -> becomes 'pending' (NOT auto-approved!)
    const reqMath = await reqJson(base, `/api/students/${stu.id}/enrollments`, {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { subjectId: 'math', status: 'enrolled' } // attempt to self-approve must be ignored
    });
    assert.strictEqual(reqMath.status, 201);
    assert.strictEqual(reqMath.data.enrollment.status, 'pending');
    assert.strictEqual(reqMath.data.enrollment.isEnrolled, false);

    // Still cannot book while pending!
    const bookPendingFail = await reqJson(base, '/api/bookings', {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { scheduledStartIso: futureIso, durationMin: 15, subject: 'math' }
    });
    assert.strictEqual(bookPendingFail.status, 403);

    // 5. Parent/Admin sees pending request in /api/enrollments/pending
    const pendRes = await reqJson(base, '/api/enrollments/pending', { cookie: sa.cookie });
    assert.strictEqual(pendRes.status, 200);
    assert.ok(pendRes.data.pending.some((p) => p.studentId === stu.id && p.subjectId === 'math'));

    // 6. Parent approves Math (with level=0 & autoSchedule) AND enrolls English
    const apprMath = await reqJson(base, `/api/students/${stu.id}/enrollments`, {
      method: 'POST',
      cookie: sa.cookie,
      body: {
        subjectId: 'math',
        status: 'enrolled',
        level: 0,
        weeklyDays: [2, 4, 6],
        preferredHour: 17,
        preferredMinute: 30,
        monthlyTarget: 8,
        autoSchedule: true
      }
    });
    assert.strictEqual(apprMath.status, 201);
    assert.strictEqual(apprMath.data.enrollment.isEnrolled, true);
    assert.ok(apprMath.data.scheduleResult && apprMath.data.scheduleResult.createdCount > 0);

    const enrollEn = await reqJson(base, `/api/students/${stu.id}/enrollments`, {
      method: 'POST',
      cookie: sa.cookie,
      body: { subjectId: 'english', status: 'enrolled', level: 0, weeklyDays: [1, 3, 5], preferredHour: 17, preferredMinute: 0 }
    });
    assert.strictEqual(enrollEn.status, 201);

    // 7. Auto-schedule 'both' creates non-overlapping English + Math slots!
    const bothRes = await reqJson(base, '/api/bookings/auto-schedule', {
      method: 'POST',
      cookie: sa.cookie,
      body: { studentId: stu.id, subject: 'both', days: [1, 2, 3, 4, 5, 6], hour: 18, minute: 0, targetCount: 12 }
    });
    assert.strictEqual(bothRes.status, 200);
    assert.ok(bothRes.data.createdCount >= 1);

    // 8. Invalid subject / teacherId rejected with 400
    const badSubj = await reqJson(base, '/api/bookings', {
      method: 'POST',
      cookie: sa.cookie,
      body: { studentId: stu.id, scheduledStartIso: futureIso, subject: 'physics' }
    });
    assert.strictEqual(badSubj.status, 400);

    const badTeacher = await reqJson(base, '/api/bookings', {
      method: 'POST',
      cookie: sa.cookie,
      body: { studentId: stu.id, scheduledStartIso: futureIso, subject: 'english', teacherId: 'nonexistent' }
    });
    assert.strictEqual(badTeacher.status, 400);
  });
});

test('allowStudentBooking=false blocks student self-booking while allowing parent booking', async () => {
  await withServer(async (base) => {
    const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
    enrollmentMod.enrollSubject({ studentId: stu.id, subjectId: 'english', status: 'enrolled', actorRole: 'parent' }, conn);
    dbMod.updateSettings({ allowStudentBooking: false }, conn);

    try {
      const stuLogin = await reqJson(base, '/api/auth/student-pin', {
        method: 'POST',
        body: { studentId: stu.id, pin: '1111' }
      });
      assert.strictEqual(stuLogin.status, 200);
      const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();

      const stuFail = await reqJson(base, '/api/bookings', {
        method: 'POST',
        cookie: stuLogin.cookie,
        body: { scheduledStartIso: iso, durationMin: 15, subject: 'english' }
      });
      assert.strictEqual(stuFail.status, 403);
      assert.strictEqual(stuFail.data.code, 'student_booking_disabled');

      // Parent can still book
      const sa = await reqJson(base, '/api/auth/login', {
        method: 'POST',
        body: { email: 'asri.utcc@gmail.com', password: process.env.BRIGHTSPEAK_SUPERADMIN_PASSWORD || '2569' }
      });
      const parOk = await reqJson(base, '/api/bookings', {
        method: 'POST',
        cookie: sa.cookie,
        body: { studentId: stu.id, scheduledStartIso: iso, durationMin: 15, subject: 'english' }
      });
      assert.strictEqual(parOk.status, 201);
    } finally {
      dbMod.updateSettings({ allowStudentBooking: true }, conn);
    }
  });
});

test('Star Reward Shop atomic purchase, equip permissions, badges, and 0-THB review deck', async () => {
  await withServer(async (base) => {
    const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
    conn.prepare('UPDATE students SET total_stars = 30, stars_spent = 0 WHERE id = ?').run(stu.id);

    const stuLogin = await reqJson(base, '/api/auth/student-pin', {
      method: 'POST',
      body: { studentId: stu.id, pin: '1111' }
    });
    assert.strictEqual(stuLogin.status, 200);

    // Try equipping an unowned item -> 403
    const eqFail = await reqJson(base, `/api/students/${stu.id}/rewards/equip`, {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { itemId: 'avatar-astronaut' }
    });
    assert.strictEqual(eqFail.status, 403);

    // Try buying an item that costs 50 stars with only 30 -> 400
    const buyFail = await reqJson(base, `/api/students/${stu.id}/rewards/buy`, {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { itemId: 'avatar-astronaut' }
    });
    assert.strictEqual(buyFail.status, 400);

    // Buy avatar-fox (15 stars) -> succeeds, totalStars stays 30, availableStars becomes 15, auto-equipped!
    const buyOk = await reqJson(base, `/api/students/${stu.id}/rewards/buy`, {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { itemId: 'avatar-fox' }
    });
    assert.strictEqual(buyOk.status, 200);
    assert.strictEqual(buyOk.data.alreadyOwned, false);
    assert.strictEqual(buyOk.data.state.totalStars, 30);
    assert.strictEqual(buyOk.data.state.starsSpent, 15);
    assert.strictEqual(buyOk.data.state.availableStars, 15);
    assert.strictEqual(buyOk.data.state.avatarSprite, 'avatar-fox');

    // Buying the same item again is idempotent (no double-charge!)
    const buyDup = await reqJson(base, `/api/students/${stu.id}/rewards/buy`, {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { itemId: 'avatar-fox' }
    });
    assert.strictEqual(buyDup.status, 200);
    assert.strictEqual(buyDup.data.alreadyOwned, true);
    assert.strictEqual(buyDup.data.state.starsSpent, 15);

    // Equip starter frame-classic succeeds
    const eqOk = await reqJson(base, `/api/students/${stu.id}/rewards/equip`, {
      method: 'POST',
      cookie: stuLogin.cookie,
      body: { itemId: 'frame-classic' }
    });
    assert.strictEqual(eqOk.status, 200);
    assert.strictEqual(eqOk.data.state.equippedFrame, 'frame-classic');

    // Review deck returns flashcards + math focus
    const deck = await reqJson(base, `/api/students/${stu.id}/review-deck`, { cookie: stuLogin.cookie });
    assert.strictEqual(deck.status, 200);
    assert.ok(Array.isArray(deck.data.cards) && deck.data.cards.length > 0);
    assert.ok(Array.isArray(deck.data.mathFocus));
  });
});

test('db.updateSettings sanitizes & clamps out-of-range values safely', () => {
  const updated = dbMod.updateSettings({
    punctualityGraceMin: 9999,
    teacherThaiRatioPct: -50,
    liveVideoIntervalSec: 0,
    engineMode: 'invalid-mode-xyz',
    curriculumDifficultyPreset: 'hacked'
  }, conn);
  assert.strictEqual(updated.punctualityGraceMin, 60);
  assert.strictEqual(updated.teacherThaiRatioPct, 0);
  assert.strictEqual(updated.liveVideoIntervalSec, 1);
  assert.strictEqual(updated.engineMode, 'gemini-live');
  assert.strictEqual(updated.curriculumDifficultyPreset, 'age');
});

test('frontend hardening guards: classroom Math cue, games-ui roundLocked/timers, unlockAudio & no admin autofill', () => {
  const pubDir = path.join(__dirname, '..', 'public');
  const classroomSrc = fs.readFileSync(path.join(pubDir, 'classroom.js'), 'utf8');
  const liveSrc = fs.readFileSync(path.join(pubDir, 'live-engine.js'), 'utf8');
  const gamesSrc = fs.readFileSync(path.join(pubDir, 'games-ui.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(pubDir, 'app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(pubDir, 'index.html'), 'utf8');

  // Classroom Math branching + timer leak cleanup
  assert.ok(classroomSrc.includes('function isMathClass()'), 'classroom.js must branch Math vs English');
  assert.ok(classroomSrc.includes('reconnectFallbackTimer = null'), 'classroom.js must clear reconnectFallbackTimer');
  assert.ok(classroomSrc.includes('enterSeq'), 'classroom.js must guard async enter() with enterSeq');

  // Live Engine speech checkpoint + ws.send try/catch
  assert.ok(liveSrc.includes('markChildSpeechCheckpoint'), 'live-engine.js must export speech checkpoint');

  // Games UI hardening
  assert.ok(gamesSrc.includes('stopSeq += 1'), 'games-ui.js stopAll must invalidate pending later() timers');
  assert.ok(gamesSrc.includes('video.onerror'), 'games-ui.js video-theater must handle video playback errors');
  assert.ok(gamesSrc.includes('avatar-elephant.png'), 'games-ui.js feed-bobo should render Mali sprite');
  assert.ok(gamesSrc.includes('trophy-gold.png'), 'games-ui.js victory screen should render trophy sprite');

  // App & HTML onboarding / security checks
  assert.ok(!appSrc.includes('data-hero-book-now'), 'Student lobby must not bypass enrollment/scheduling with instant book-now');
  assert.ok(/data-test-cls[\s\S]{0,160}unlockAudio\(\)/.test(appSrc), 'Parent test-class button must call unlockAudio()');
  assert.ok(htmlSrc.includes('id="new-stu-age" type="number" min="3"'), 'Add-student age input must allow 3-year-olds');
  assert.ok(htmlSrc.includes('id="vid-gen-minlv" type="number" min="0"'), 'Video factory minLevel must allow Lv.0');
  assert.ok(!/value=["']admin["']/i.test(htmlSrc), 'HTML must never default any input to admin');
});

test('reschedule flow & 3-mode family schedule policy: free, approval, parent_only', async () => {
  await withServer(async (base) => {
    const sa = await reqJson(base, '/api/auth/login', {
      method: 'POST',
      body: { email: 'asri.utcc@gmail.com', password: process.env.BRIGHTSPEAK_SUPERADMIN_PASSWORD || '2569' }
    });
    assert.strictEqual(sa.status, 200);

    const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
    enrollmentMod.enrollSubject({ studentId: stu.id, subjectId: 'english', status: 'enrolled', actorRole: 'superadmin' }, conn);
    const stuLogin = await reqJson(base, '/api/auth/student-pin', {
      method: 'POST',
      body: { studentId: stu.id, pin: stu.pin_code }
    });
    assert.strictEqual(stuLogin.status, 200);

    const t1 = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
    const t2 = new Date(Date.now() + 6 * 3600 * 1000).toISOString();
    const t3 = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
    const t4 = new Date(Date.now() + 10 * 3600 * 1000).toISOString();

    try {
      // 1. Free mode: student books & reschedules immediately
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'free' } });
      const bk = await reqJson(base, '/api/bookings', { method: 'POST', cookie: stuLogin.cookie, body: { scheduledStartIso: t1, subject: 'english' } });
      assert.strictEqual(bk.status, 201);
      const bkId = bk.data.booking.id;

      const rsFree = await reqJson(base, `/api/bookings/${bkId}/reschedule`, {
        method: 'POST', cookie: stuLogin.cookie, body: { newStartIso: t2 }
      });
      assert.strictEqual(rsFree.status, 200);
      assert.strictEqual(rsFree.data.mode, 'applied');
      assert.strictEqual(rsFree.data.booking.scheduledStartIso, t2);

      // 2. Approval mode: student reschedule becomes pending -> parent approves -> slot updates
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'approval' } });
      const rsPend = await reqJson(base, `/api/bookings/${bkId}/reschedule`, {
        method: 'POST', cookie: stuLogin.cookie, body: { newStartIso: t3, note: 'ติดทำการบ้าน' }
      });
      assert.strictEqual(rsPend.status, 200);
      assert.strictEqual(rsPend.data.mode, 'pending');
      assert.strictEqual(rsPend.data.booking.scheduledStartIso, t2); // original time stays intact!
      assert.strictEqual(rsPend.data.booking.rescheduleStatus, 'pending');

      const pendList = await reqJson(base, '/api/reschedules/pending', { cookie: sa.cookie });
      assert.strictEqual(pendList.status, 200);
      assert.ok(pendList.data.pending.some((p) => p.bookingId === bkId));

      const appr = await reqJson(base, `/api/bookings/${bkId}/reschedule/decide`, {
        method: 'POST', cookie: sa.cookie, body: { approve: true }
      });
      assert.strictEqual(appr.status, 200);
      assert.strictEqual(appr.data.approved, true);
      assert.strictEqual(appr.data.booking.scheduledStartIso, t3);

      // 3. Parent-only mode: student reschedule & delete rejected with 403; parent still succeeds!
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'parent_only' } });
      const rsBlocked = await reqJson(base, `/api/bookings/${bkId}/reschedule`, {
        method: 'POST', cookie: stuLogin.cookie, body: { newStartIso: t4 }
      });
      assert.strictEqual(rsBlocked.status, 403);
      const delBlocked = await reqJson(base, `/api/bookings/${bkId}`, { method: 'DELETE', cookie: stuLogin.cookie });
      assert.strictEqual(delBlocked.status, 403);

      const parResched = await reqJson(base, `/api/bookings/${bkId}/reschedule`, {
        method: 'POST', cookie: sa.cookie, body: { newStartIso: t4 }
      });
      assert.strictEqual(parResched.status, 200);
      assert.strictEqual(parResched.data.booking.scheduledStartIso, t4);
    } finally {
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'free' } });
    }
  });
});

test('instant learn-now booking & reschedule works in free/approval modes and respects parent_only', async () => {
  await withServer(async (base) => {
    const sa = await reqJson(base, '/api/auth/login', {
      method: 'POST',
      body: { email: 'asri.utcc@gmail.com', password: process.env.BRIGHTSPEAK_SUPERADMIN_PASSWORD || '2569' }
    });
    assert.strictEqual(sa.status, 200);

    // Create a clean student enrolled in english & math
    const cr = await reqJson(base, '/api/students', {
      method: 'POST',
      cookie: sa.cookie,
      body: { name: 'น้องด่วน', nickname: 'QuickKid', age: 7, pinCode: '4321', enrollSubjects: ['english', 'math'] }
    });
    assert.strictEqual(cr.status, 201);
    const stu = cr.data.student;

    const stuLogin = await reqJson(base, '/api/auth/student-pin', {
      method: 'POST',
      body: { studentId: stu.id, pin: '4321' }
    });
    assert.strictEqual(stuLogin.status, 200);

    try {
      // 1. Free mode: student books English RIGHT NOW (now + 30s) -> auto-assigns teacher & canJoin immediately!
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'free' } });
      const nowPlus30 = new Date(Date.now() + 30 * 1000).toISOString();
      const bkNow = await reqJson(base, '/api/bookings', {
        method: 'POST',
        cookie: stuLogin.cookie,
        body: { scheduledStartIso: nowPlus30, durationMin: 15, subject: 'english' }
      });
      assert.strictEqual(bkNow.status, 201);
      assert.strictEqual(bkNow.data.booking.canJoin, true);
      assert.ok(bkNow.data.booking.teacherId, 'Immediate student booking must auto-assign a teacher');
      // Cancel so next test doesn't overlap
      await reqJson(base, `/api/bookings/${bkNow.data.booking.id}`, { method: 'DELETE', cookie: stuLogin.cookie });

      // 2. Free mode: student reschedules a future Math class to RIGHT NOW -> canJoin immediately!
      const tFuture = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const bkFut = await reqJson(base, '/api/bookings', {
        method: 'POST',
        cookie: stuLogin.cookie,
        body: { scheduledStartIso: tFuture, durationMin: 15, subject: 'math' }
      });
      assert.strictEqual(bkFut.status, 201);
      assert.strictEqual(bkFut.data.booking.canJoin, false);

      const rsNow = await reqJson(base, `/api/bookings/${bkFut.data.booking.id}/reschedule`, {
        method: 'POST',
        cookie: stuLogin.cookie,
        body: { newStartIso: new Date(Date.now() + 30 * 1000).toISOString() }
      });
      assert.strictEqual(rsNow.status, 200);
      assert.strictEqual(rsNow.data.mode, 'applied');
      assert.strictEqual(rsNow.data.booking.canJoin, true);
      assert.ok(rsNow.data.booking.teacherId);
      await reqJson(base, `/api/bookings/${bkFut.data.booking.id}`, { method: 'DELETE', cookie: stuLogin.cookie });

      // 3. Approval mode: student requests "learn now", parent approves 40 min later -> clamped to now & unlocked!
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'approval' } });
      const bkAppr = await reqJson(base, '/api/bookings', {
        method: 'POST',
        cookie: sa.cookie,
        body: { studentId: stu.id, scheduledStartIso: tFuture, durationMin: 15, subject: 'english' }
      });
      assert.strictEqual(bkAppr.status, 201);
      const bkApprId = bkAppr.data.booking.id;

      const reqNow = await reqJson(base, `/api/bookings/${bkApprId}/reschedule`, {
        method: 'POST',
        cookie: stuLogin.cookie,
        body: { newStartIso: new Date(Date.now() + 30 * 1000).toISOString(), note: 'เพิ่งกลับถึงบ้านค่ะ' }
      });
      assert.strictEqual(reqNow.status, 200);
      assert.strictEqual(reqNow.data.mode, 'pending');

      // Simulate parent approving 45 minutes later via bookingMod.decideReschedule
      const futureApproveMs = Date.now() + 45 * 60 * 1000;
      const decided = bookingMod.decideReschedule({ bookingId: bkApprId, approve: true }, conn, futureApproveMs);
      assert.strictEqual(decided.approved, true);
      assert.strictEqual(decided.booking.status, 'booked');
      assert.strictEqual(decided.booking.parent_override_unlocked, 1);
      const joinAfterLateApprove = bookingMod.canJoinBooking(decided.booking, conn, futureApproveMs);
      assert.strictEqual(joinAfterLateApprove.ok, true);

      // 4. Parent-only mode: student CANNOT book right now
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'parent_only' } });
      const blkNow = await reqJson(base, '/api/bookings', {
        method: 'POST',
        cookie: stuLogin.cookie,
        body: { scheduledStartIso: new Date(Date.now() + 30 * 1000).toISOString(), subject: 'math' }
      });
      assert.strictEqual(blkNow.status, 403);
    } finally {
      await reqJson(base, '/api/family/settings', { method: 'PATCH', cookie: sa.cookie, body: { studentScheduleMode: 'free' } });
    }
  });
});

test('cross-student reschedule returns 403 session_mismatch & cache-busted GET endpoints work cleanly', async () => {
  await withServer(async (base) => {
    const authMod = require('../lib/auth');
    const adminRow = conn.prepare("SELECT id, family_id, email FROM users WHERE role = 'superadmin' LIMIT 1").get();
    const saCookie = authMod.makeSessionCookie({
      role: 'superadmin', userId: adminRow.id, familyId: adminRow.family_id, email: adminRow.email
    }).split(';')[0];

    const k1Res = await reqJson(base, '/api/students', {
      method: 'POST',
      cookie: saCookie,
      body: { name: 'น้องเอ', nickname: 'KidA', age: 7, pinCode: '1111', enrollSubjects: ['english'] }
    });
    const k2Res = await reqJson(base, '/api/students', {
      method: 'POST',
      cookie: saCookie,
      body: { name: 'น้องบี', nickname: 'KidB', age: 8, pinCode: '2222', enrollSubjects: ['english'] }
    });
    assert.strictEqual(k1Res.status, 201);
    assert.strictEqual(k2Res.status, 201);
    const k1 = k1Res.data.student;
    const k2 = k2Res.data.student;

    const futureIso = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
    const k2Bk = await reqJson(base, '/api/bookings', {
      method: 'POST',
      cookie: saCookie,
      body: { studentId: k2.id, scheduledStartIso: futureIso, durationMin: 15, subject: 'english' }
    });
    assert.strictEqual(k2Bk.status, 201);

    const k1Login = await reqJson(base, '/api/auth/student-pin', {
      method: 'POST',
      body: { studentId: k1.id, pin: '1111' }
    });
    assert.strictEqual(k1Login.status, 200);

    // Cache-busted GET endpoints work cleanly and stay scoped to logged-in student
    const meBust = await reqJson(base, `/api/auth/me?_t=${Date.now()}_1`, { cookie: k1Login.cookie });
    assert.strictEqual(meBust.status, 200);
    assert.strictEqual(meBust.data.student.id, k1.id);
    const bkBust = await reqJson(base, `/api/bookings?_t=${Date.now()}_2`, { cookie: k1Login.cookie });
    assert.strictEqual(bkBust.status, 200);
    assert.ok(bkBust.data.bookings.every((b) => b.studentId === k1.id));

    // Attempting to reschedule sibling's booking yields 403 + code session_mismatch
    const crossTry = await reqJson(base, `/api/bookings/${k2Bk.data.booking.id}/reschedule`, {
      method: 'POST',
      cookie: k1Login.cookie,
      body: { newStartIso: new Date(Date.now() + 30 * 1000).toISOString() }
    });
    assert.strictEqual(crossTry.status, 403);
    assert.strictEqual(crossTry.data.code, 'session_mismatch');
  });
});
