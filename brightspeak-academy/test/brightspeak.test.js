'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brightspeak-test-'));
process.env.BRIGHTSPEAK_DATA_DIR = tmpDir;

const dbMod = require('../lib/db');
const bookingMod = require('../lib/booking');
const memoryMod = require('../lib/memory');
const gamesMod = require('../lib/games');
const momentsMod = require('../lib/moments');
const aiEngine = require('../lib/ai-engine');
const { createServer } = require('../server');

const conn = dbMod.openDb(path.join(tmpDir, 'test.db'));

test('seed creates Super Admin, primary family, demo kids, and per-teacher memories', () => {
  const superAdmin = conn.prepare("SELECT * FROM users WHERE role = 'superadmin'").get();
  assert.ok(superAdmin);
  const kids = conn.prepare('SELECT * FROM students').all();
  assert.ok(kids.length >= 2);
  const mems = conn.prepare('SELECT * FROM teacher_memories').all();
  assert.ok(mems.length >= 2);
});

test('booking enforces 1-hour teacher lock for students, allows parent override, and auto-assigns teacher inside 1h', () => {
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  const now = Date.now();

  // Student tries choosing specific teacher only 30 min ahead -> rejected
  assert.throws(() => {
    bookingMod.createBooking({
      studentId: stu.id,
      scheduledStartIso: new Date(now + 30 * 60000).toISOString(),
      teacherId: 'maya',
      actorRole: 'student'
    }, conn, now);
  }, /at least 1 hour/i);

  // Student books time-only 30 min ahead -> allowed and auto-assigned random teacher + outfit + scene!
  const bAuto = bookingMod.createBooking({
    studentId: stu.id,
    scheduledStartIso: new Date(now + 30 * 60000).toISOString(),
    teacherId: null,
    actorRole: 'student'
  }, conn, now);
  assert.ok(bAuto.teacher_id);
  assert.ok(bAuto.outfit_id);
  assert.ok(bAuto.scene_id);
  assert.strictEqual(bAuto.teacher_locked_by, 'auto');

  // Student books 2 hours ahead with specific teacher -> succeeds & can still change teacher
  const bAdv = bookingMod.createBooking({
    studentId: stu.id,
    scheduledStartIso: new Date(now + 130 * 60000).toISOString(),
    teacherId: 'leo',
    actorRole: 'student'
  }, conn, now);
  assert.strictEqual(bAdv.teacher_id, 'leo');
  const changed = bookingMod.updateBookingTeacher(bAdv.id, 'arthur', 'student', conn, now);
  assert.strictEqual(changed.teacher_id, 'arthur');

  // Once 90 minutes pass (only 40 min left) -> student CANNOT change teacher, but parent CAN!
  const later = now + 90 * 60000;
  assert.throws(() => bookingMod.updateBookingTeacher(bAdv.id, 'ruby', 'student', conn, later), /locked within 1 hour/i);
  const parentChanged = bookingMod.updateBookingTeacher(bAdv.id, 'ruby', 'parent', conn, later);
  assert.strictEqual(parentChanged.teacher_id, 'ruby');
});

test('punctuality rule enforces 30-min wait window: allows join at +20m, marks missed past +30m until parent unlocks', () => {
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  const now = Date.now();

  // At +20 min after scheduled start -> STILL within 30-min wait window!
  const bkOk = bookingMod.createBooking({
    studentId: stu.id,
    scheduledStartIso: new Date(now - 20 * 60000).toISOString(),
    teacherId: 'maya',
    actorRole: 'parent'
  }, conn, now - 120 * 60000);
  bookingMod.reconcileBookings(stu.id, conn, now);
  const okRow = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bkOk.id);
  assert.strictEqual(okRow.status, 'booked');
  assert.strictEqual(bookingMod.canJoinBooking(okRow, conn, now).ok, true);

  // At +35 min after scheduled start (> 30m default grace) -> teacher leaves & marks missed!
  const bk = bookingMod.createBooking({
    studentId: stu.id,
    scheduledStartIso: new Date(now - 35 * 60000).toISOString(),
    teacherId: 'claire',
    actorRole: 'parent'
  }, conn, now - 120 * 60000);

  bookingMod.reconcileBookings(stu.id, conn, now);
  const fresh = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bk.id);
  assert.strictEqual(fresh.status, 'missed');
  assert.strictEqual(bookingMod.canJoinBooking(fresh, conn, now).ok, false);

  // Parent secret emergency unlock opens it immediately
  const unlocked = bookingMod.parentUnlockBooking(bk.id, conn, now);
  assert.strictEqual(unlocked.status, 'booked');
  assert.strictEqual(bookingMod.canJoinBooking(unlocked, conn, now).ok, true);
});

test('auto-schedule fills remaining classes for the month & monthly quota report computes status', () => {
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  const res = bookingMod.autoScheduleMonth(stu.id, { days: [0, 1, 2, 3, 4, 5, 6], hour: 18, minute: 0, targetCount: 14 }, conn);
  assert.ok(res.totalThisMonth >= 1);
  const report = bookingMod.getMonthlyQuotaReport(stu.family_id, conn);
  assert.ok(report.some((r) => r.studentId === stu.id && typeof r.alertText === 'string'));
});

test('per-teacher separate memory tracks individual teachers & adaptive difficulty adjusts level', () => {
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  const startLv = stu.level;
  // Record two high-accuracy classes with Teacher Ruby -> level should step up!
  memoryMod.recordClassOutcome({
    studentId: stu.id, teacherId: 'ruby', outfitId: 'ruby-sunny-blouse', sceneId: 'sweet-bakery',
    starsEarned: 5, accuracyPct: 95, avgResponseSec: 2, newMasteredWords: ['cupcake', 'strawberry'],
    summary: 'Mastered bakery words', personalNote: 'Loves mango ice cream', insideJoke: 'Bobo ate the menu!'
  }, conn);
  const out2 = memoryMod.recordClassOutcome({
    studentId: stu.id, teacherId: 'ruby', outfitId: 'ruby-berry-scarf', sceneId: 'sunny-beach',
    starsEarned: 5, accuracyPct: 96, avgResponseSec: 2, newMasteredWords: ['pineapple'],
    summary: 'Aced beach roleplay'
  }, conn);
  assert.ok(out2.level >= startLv);

  const rubyCtx = memoryMod.getTeacherStudentContext(stu.id, 'ruby', conn);
  const arthurCtx = memoryMod.getTeacherStudentContext(stu.id, 'arthur', conn);
  assert.strictEqual(rubyCtx.relationship.haveMetBefore, true);
  assert.ok(rubyCtx.relationship.insideJokes.includes('Bobo ate the menu!'));
  assert.strictEqual(arthurCtx.relationship.haveMetBefore, false);
  // Yet Arthur still sees the shared academy logbook from Ruby's class!
  assert.ok(arthurCtx.student.masteredWords.includes('cupcake'));
});

test('23-mode Thai-kid curated library, 280+ non-repeating object bank, age-matched Goodbye song & warm recognition prompt', () => {
  const objBank = require('../lib/object-bank');
  const songsMod = require('../lib/songs');
  assert.ok(gamesMod.GAME_MODES.length >= 23, `Expected >=23 modes, got ${gamesMod.GAME_MODES.length}`);
  assert.ok(objBank.OBJECT_BANK.length >= 250, `Expected >=250 objects, got ${objBank.OBJECT_BANK.length}`);

  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  // Anti-repetition check: two consecutive picks of 6 objects should NEVER overlap!
  const batch1 = objBank.pickFreshObjects(stu.id, { level: 2, count: 6, conn });
  const batch2 = objBank.pickFreshObjects(stu.id, { level: 2, count: 6, conn });
  const set1 = new Set(batch1.map((x) => x.id));
  assert.strictEqual(batch2.some((x) => set1.has(x.id)), false, 'Consecutive object batches must not repeat!');

  // Age/Level matched Goodbye songs differ between starter & achiever
  const gbStarter = songsMod.pickGoodbyeSong(1, 5);
  const gbAchiever = songsMod.pickGoodbyeSong(5, 11);
  assert.notStrictEqual(gbStarter.id, gbAchiever.id);

  // Daily plan includes diverse games + mandatory Goodbye Song at the end!
  const plan = gamesMod.buildDailyLessonPlan({ id: stu.id, level: 3, age: 8, placement_done: 1, weak_words_json: '["giraffe"]' }, 20, conn);
  assert.ok(plan.steps.length >= 5);
  assert.strictEqual(plan.steps[plan.steps.length - 1].isGoodbye, true);
  assert.strictEqual(plan.steps[plan.steps.length - 1].gameId, 'sing-along');

  // System prompt enforces non-blocking friendly greeting for friends & stand-in helpers
  const tCtx = memoryMod.getTeacherStudentContext(stu.id, 'maya', conn);
  const prompt = memoryMod.buildClassroomSystemPrompt(tCtx, { outfit_id: 'maya-sky-polo', scene_id: 'safari-camp' }, plan);
  assert.match(prompt, /NEVER BLOCK OR KICK OUT/i);
  assert.match(prompt, /friends_joined/i);
  assert.match(prompt, /stand_in/i);
});

test('moments storage saves, retrieves, and deletes clips cleanly', () => {
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();
  const saved = momentsMod.saveMoment({
    studentId: stu.id, familyId: stu.family_id, teacherId: 'maya',
    tag: 'sleepy', caption: 'Fell asleep mid-safari!', buffer: Buffer.from('fake-webm-bytes'), durationSec: 16
  }, conn);
  assert.ok(saved.id.startsWith('mom_'));
  const found = momentsMod.getMomentFile(saved.id, conn);
  assert.ok(found && fs.existsSync(found.fullPath));
  assert.strictEqual(momentsMod.deleteMoment(saved.id, conn), true);
});

test('budget auto-fallback switches engine to free Gateway Hydrogen when monthly cap reached', () => {
  dbMod.updateSettings({ engineMode: 'gemini-live', ttsProvider: 'gemini-tts', avatarProvider: 'simli', cameraMode: 'full-1fps', monthlyBudgetCapThb: 50, autoFallbackOnBudget: true }, conn);
  aiEngine.recordTelemetry({ engineMode: 'gemini-live', brainProvider: 'gemini-live', ttsProvider: 'gemini-live', avatarProvider: 'simli', cameraMode: 'full-1fps', costThb: 60 }, conn);
  const resolved = aiEngine.resolveEngineConfig(null, null, conn);
  assert.strictEqual(resolved.budgetFallbackActive, true);
  assert.strictEqual(resolved.engineMode, 'gateway-hydrogen');
  assert.strictEqual(resolved.ttsProvider, 'edge-tts');
  assert.strictEqual(resolved.avatarProvider, 'smart-2d');
});

test('HTTP API multi-tenant isolation & student PIN auth flow', async () => {
  const srv = createServer(conn);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const req = async (p, method = 'GET', body = null, cookie = '') => {
    const res = await fetch(`http://127.0.0.1:${port}${p}`, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, cookie: res.headers.get('set-cookie') || '', data: await res.json() };
  };

  try {
    const health = await req('/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.ok, true);

    // Super Admin login
    const login = await req('/api/auth/login', 'POST', { email: 'asri.utcc@gmail.com', password: '2569' });
    assert.strictEqual(login.status, 200);
    assert.strictEqual(login.data.role, 'superadmin');

    // Create relative family B
    const famB = await req('/api/admin/families', 'POST', {
      familyName: 'บ้านน้าบี', parentName: 'น้าบี', parentEmail: 'auntb@example.com', parentPassword: 'pass1234'
    }, login.cookie);
    assert.strictEqual(famB.status, 201);

    // Login as Parent B -> MUST see 0 students (cannot see Primary Family's students!)
    const loginB = await req('/api/auth/login', 'POST', { email: 'auntb@example.com', password: 'pass1234' });
    assert.strictEqual(loginB.status, 200);
    const kidsB = await req('/api/students', 'GET', null, loginB.cookie);
    assert.strictEqual(kidsB.data.students.length, 0);

    // Parent B cannot access Super Admin overview
    const denied = await req('/api/admin/overview', 'GET', null, loginB.cookie);
    assert.strictEqual(denied.status, 403);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test('10. Live Token Meter Pricing, Session Upsert Telemetry & Context Compression defaults', () => {
  const meterConn = dbMod.openDb(path.join(tmpDir, 'test-meter.db'));

  // Verify context compression & smart 4s video defaults
  const cfg = aiEngine.resolveEngineConfig(null, null, meterConn);
  assert.strictEqual(cfg.contextCompressionEnabled, true);
  assert.strictEqual(cfg.compressionTriggerTokens, 16000);
  assert.strictEqual(cfg.compressionTargetTokens, 8000);
  assert.strictEqual(cfg.liveVideoIntervalSec, 4);

  // Verify modality-aware Gemini 3.1 Live pricing
  const priced = aiEngine.calculateGeminiLiveCostThb({
    inputTextTokens: 10000,
    inputAudioTokens: 20000,
    inputVideoTokens: 10000,
    outputAudioTokens: 5000
  }, 'gemini-3.1-flash-live-preview');
  // Expected USD = (10k*0.75 + 20k*3.0 + 10k*1.0 + 5k*12.0) / 1e6 = (7500 + 60000 + 10000 + 60000)/1e6 = $0.1375
  assert.ok(Math.abs(priced.usd - 0.1375) < 0.0001, `expected $0.1375 got $${priced.usd}`);
  assert.ok(priced.thb > 4.5 && priced.thb < 5.0, `expected ~4.74 THB got ${priced.thb}`);

  // Verify sessionKey upsert (two flushes for the same live session must NOT create 2 rows!)
  const sk = 'live_test_session_001';
  aiEngine.recordTelemetry({
    sessionKey: sk,
    engineMode: 'gemini-live',
    brainProvider: 'gemini-live:gemini-3.1-flash-live-preview',
    ttsProvider: 'gemini-live-audio',
    avatarProvider: 'smart-2d',
    cameraMode: 'full-1fps',
    turnsCount: 2,
    inputTokens: 4000,
    outputTokens: 600,
    costThb: 0.55,
    durationSec: 25
  }, meterConn);
  aiEngine.recordTelemetry({
    sessionKey: sk,
    engineMode: 'gemini-live',
    brainProvider: 'gemini-live:gemini-3.1-flash-live-preview',
    ttsProvider: 'gemini-live-audio',
    avatarProvider: 'smart-2d',
    cameraMode: 'full-1fps',
    turnsCount: 5,
    inputTokens: 12000,
    outputTokens: 1800,
    costThb: 1.72,
    durationSec: 95
  }, meterConn);

  const count = meterConn.prepare('SELECT COUNT(*) AS n FROM telemetry_logs WHERE session_key = ?').get(sk).n;
  assert.strictEqual(count, 1, 'upsert must keep exactly 1 row per live sessionKey');
  const sum = aiEngine.getBenchmarkSummary(meterConn);
  assert.strictEqual(sum.monthInputTokens, 12000);
  assert.strictEqual(sum.monthOutputTokens, 1800);
  assert.strictEqual(sum.monthLiveDurationSec, 95);
  assert.strictEqual(sum.monthLiveCostThb, '1.72');
});

test('11. Game Engine v2 Anti-Looping Prompt, Starter Lv0 vs Lv1 Payloads & Live Sync Tools', () => {
  const games = require('../lib/games');
  const memory = require('../lib/memory');
  const conn = dbMod.openDb(path.join(tmpDir, 'test-v9.db'));
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();

  // Default preset is 'starter' (Lv.0): 4 ultra-basic first words
  const ispyStarter = games.hydrateGamePayload('safari-ispy', { ...stu, level: 1 }, conn);
  const feedStarter = games.hydrateGamePayload('feed-bobo', { ...stu, level: 1 }, conn);
  assert.strictEqual(ispyStarter.items.length, 4, 'Starter Lv0 safari-ispy should hydrate 4 easy first words');
  assert.strictEqual(feedStarter.items.length, 4, 'Starter Lv0 feed-bobo should hydrate 4 easy foods');

  // Switch preset to 'auto' -> Lv.1 hydrates 6 symmetric items (3x2 grid with zero awkward holes!)
  dbMod.updateSettings({ curriculumDifficultyPreset: 'auto' }, conn);
  const ispy = games.hydrateGamePayload('safari-ispy', { ...stu, level: 1 }, conn);
  const feed = games.hydrateGamePayload('feed-bobo', { ...stu, level: 1 }, conn);
  assert.strictEqual(ispy.items.length, 6, 'Lv1 safari-ispy should hydrate 6 symmetric items');
  assert.strictEqual(feed.items.length, 6, 'Lv1 feed-bobo should hydrate 6 symmetric items');

  // Restore starter preset and verify system prompt honors low Thai ratio (15%), extended warm-up & victory screen
  dbMod.updateSettings({
    curriculumDifficultyPreset: 'starter',
    teacherThaiRatioPct: 15,
    warmupTalkStyle: 'extended',
    victoryScreenSec: 8,
    showStudentBoardControls: false
  }, conn);
  const ctx = memory.getTeacherStudentContext(stu.id, 'maya', conn);
  const plan = games.buildDailyLessonPlan(stu, 15, conn);
  const settings = dbMod.getAllSettings(conn);
  const prompt = memory.buildClassroomSystemPrompt(ctx, { outfit_id: 'maya-polo', scene_id: 'sunny-academy' }, plan, settings);
  assert.ok(prompt.includes('STAGE 1 — LEARN EACH WORD ONCE'), 'prompt must enforce single-pass learn stage');
  assert.ok(prompt.includes('STAGE 2 — SHUFFLED RANDOM QUIZ'), 'prompt must enforce shuffled random quiz stage');
  assert.ok(prompt.includes('STAGE 3 — CELEBRATE & LET THE VICTORY SCREEN SHINE'), 'prompt must protect victory celebration screen');
  assert.ok(prompt.includes('PRIMARY ENGLISH + LIGHT THAI SUPPORT'), 'prompt must enforce 15% light Thai ratio');
  assert.ok(prompt.includes('PHASE 0 — RICH WARM-UP SMALL TALK FIRST'), 'prompt must enforce extended warm-up small talk');
  assert.ok(prompt.includes('ABSOLUTE BEGINNER STARTER LEVEL'), 'prompt must enforce Starter Lv.0 Thai beginner pace');
  assert.ok(prompt.includes('board_set_target') && prompt.includes('board_shuffle_quiz') && prompt.includes('board_mark_spoken_correct') && prompt.includes('board_next_step'));

  // Verify server.js declares all live tools
  const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const fnName of ['board_set_target', 'board_shuffle_quiz', 'board_mark_spoken_correct', 'board_next_step', 'board_highlight_item']) {
    assert.ok(serverSrc.includes(`name: '${fnName}'`), `server.js missing live tool declaration: ${fnName}`);
  }
});

test('12. Admin Teaching Knobs, Starter Lv0 Lesson Plan & Anti-Cascade Guards', () => {
  const games = require('../lib/games');
  const aiEngine = require('../lib/ai-engine');
  const conn = dbMod.openDb(path.join(tmpDir, 'test-v11.db'));
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();

  const cfg = aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn);
  assert.strictEqual(cfg.curriculumDifficultyPreset, 'age');
  assert.strictEqual(cfg.teacherThaiRatioPct, 15);
  assert.strictEqual(cfg.warmupTalkStyle, 'extended');
  assert.strictEqual(cfg.victoryScreenSec, 8);
  assert.strictEqual(cfg.showStudentBoardControls, false);

  // Starter Lv.0 daily plan (even after placement) must ONLY pick beginner-friendly Thai-kid visual games
  const allowedStarter = new Set(['safari-ispy', 'feed-bobo', 'claw-machine', 'whack-a-word', 'boba-chef', 'dress-up-mali',
    'balloon-pop', 'magic-room', 'memory-flip', 'baamboozle-boxes', 'odd-one-out', 'category-sorter', 'sing-along', 'video-theater']);
  dbMod.updateSettings({ curriculumDifficultyPreset: 'starter' }, conn);
  // Plans are random — sample several so a rare pick can't slip through
  for (let i = 0; i < 20; i += 1) {
    const plan = games.buildDailyLessonPlan({ ...stu, placement_done: 1, level: 0 }, 15, conn);
    for (const step of plan.steps) {
      assert.ok(allowedStarter.has(step.gameId), `Unexpected non-starter game in Lv0 plan: ${step.gameId}`);
    }
  }

  // Verify games-ui.js calls runCleanups() BEFORE initSession() and clears victory timer cleanly
  const gamesUiSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'games-ui.js'), 'utf8');
  assert.ok(gamesUiSrc.includes('activeVictoryTimer'), 'games-ui.js must track victory timer at module scope');
  assert.ok(gamesUiSrc.includes('stopAll: () => runCleanups()'), 'games-ui.js must export stopAll()');
  const clsSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'classroom.js'), 'utf8');
  assert.ok(clsSrc.includes('advanceInProgress') && clsSrc.includes('lastStepChangedAt'), 'classroom.js must guard against rapid game cascade');
});

test('13. Per-Lesson Cost Ledger API, Zero-Empty-Board Balloon Guard & Anti-Hallucination Grounding', async () => {
  const aiEngine = require('../lib/ai-engine');
  const bookingMod = require('../lib/booking');
  const memory = require('../lib/memory');
  const games = require('../lib/games');
  const conn = dbMod.openDb(path.join(tmpDir, 'test-v12.db'));
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();

  // Create & complete a class with real Live telemetry (an hour ago, clear of the seeded demo slot)
  const bk = bookingMod.createBooking({
    studentId: stu.id,
    scheduledStartIso: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    durationMin: 15,
    teacherId: 'arthur',
    actorRole: 'superadmin'
  }, conn);
  conn.prepare("UPDATE bookings SET status = 'completed', started_at = ?, completed_at = ?, stars_earned = 12, summary = 'Practiced Two, Ball, Book' WHERE id = ?")
    .run(new Date(Date.now() - 8 * 60 * 1000).toISOString(), new Date().toISOString(), bk.id);

  aiEngine.recordTelemetry({
    sessionKey: `live_${bk.id}_test1`,
    bookingId: bk.id,
    studentId: stu.id,
    familyId: stu.family_id,
    engineMode: 'gemini-live',
    brainProvider: 'gemini-live:gemini-3.1-flash-live-preview',
    ttsProvider: 'gemini-live-audio',
    avatarProvider: 'smart-2d',
    cameraMode: 'full-1fps',
    turnsCount: 20,
    inputTokens: 120000,
    outputTokens: 3200,
    cachedTokens: 40000,
    tokenDetails: { compressionEnabled: true, peakContextTokens: 16200 },
    costThb: 9.85,
    durationSec: 365
  }, conn);

  // Verify getBookingCostMap & getLessonCostLedger
  const costMap = aiEngine.getBookingCostMap([bk.id], conn);
  const c = costMap.get(bk.id);
  assert.ok(c && c.hasExactMeter, 'booking cost map must find exact metered session');
  assert.strictEqual(Number(c.costThb.toFixed(2)), 9.85);
  assert.strictEqual(c.totalTokens, 123200);
  assert.strictEqual(c.peakContextTokens, 16200);

  const ledger = aiEngine.getLessonCostLedger({ familyId: stu.family_id }, conn);
  assert.ok(ledger.lessons.length >= 1, 'ledger must list completed classes');
  assert.strictEqual(ledger.lessons[0].bookingId, bk.id);
  assert.strictEqual(Number(ledger.lessons[0].costThb.toFixed(2)), 9.85);
  assert.ok(ledger.summary.monthCostThb >= 9.85);
  assert.strictEqual(ledger.summary.avgCostPerClassThb, 9.85);

  // Verify HTTP GET /api/costs/lessons returns per-lesson cost & /api/bookings includes apiCostThb
  const srv = createServer(conn);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    const loginRes = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'asri.utcc@gmail.com', password: '2569' })
    });
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie, 'superadmin login must return session cookie');

    const bkRes = await fetch(`http://127.0.0.1:${port}/api/bookings`, { headers: { cookie } });
    const bkData = await bkRes.json();
    const matchedBk = bkData.bookings.find((x) => x.id === bk.id);
    assert.ok(matchedBk && matchedBk.hasExactMeter, '/api/bookings must attach hasExactMeter');
    assert.strictEqual(Number(matchedBk.apiCostThb.toFixed(2)), 9.85);

    const costRes = await fetch(`http://127.0.0.1:${port}/api/costs/lessons`, { headers: { cookie } });
    const costData = await costRes.json();
    assert.strictEqual(costRes.status, 200);
    assert.ok(costData.ok && costData.lessons.some((l) => l.bookingId === bk.id && Math.abs(l.costThb - 9.85) < 0.01));
  } finally {
    await new Promise((r) => srv.close(r));
  }

  // Verify zero-hallucination grounding rules in system prompt & board state
  const ctx = memory.getTeacherStudentContext(stu.id, 'arthur', conn);
  const plan = games.buildDailyLessonPlan({ ...stu, placement_done: 1, level: 0 }, 15, conn);
  const prompt = memory.buildClassroomSystemPrompt(ctx, { outfit_id: 'arthur-vest', scene_id: 'farm-meadow' }, plan, dbMod.getAllSettings(conn));
  assert.ok(prompt.includes('ZERO-HALLUCINATION RULE'), 'system prompt must enforce zero-hallucination rule');
  assert.ok(prompt.includes('TOOL-HONESTY RULE'), 'system prompt must enforce tool-honesty rule');

  // Verify games-ui.js balloon-pop safety guards & classroom.js no-next-game-leak
  const gamesUiSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'games-ui.js'), 'utf8');
  assert.ok(gamesUiSrc.includes('allBalloonsPopped'), 'games-ui.js must auto-complete when all balloons popped');
  assert.ok(gamesUiSrc.includes('session.roundLocked'), 'games-ui.js must prevent rapid double-tap race conditions');
  assert.ok(gamesUiSrc.includes("if (session.gameId === 'balloon-pop') return;"), 'balloon-pop must not push post-pop retries');
  const clsSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'classroom.js'), 'utf8');
  assert.ok(clsSrc.includes("const next = snap.phase === 'completed' ? getNextStepInfo() : null;"), 'classroom.js must not leak next game name mid-game');
});

test('14. Finite time-sized lesson plan, self-paced games & Live session resumption', () => {
  const games = require('../lib/games');
  const conn = dbMod.openDb(path.join(tmpDir, 'test-v13.db'));
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();

  // Plan size follows the booked minutes, always ends with the Goodbye Song, and fits the clock
  const short = games.buildDailyLessonPlan({ ...stu, placement_done: 1, level: 2 }, 10, conn);
  const long = games.buildDailyLessonPlan({ ...stu, placement_done: 1, level: 2 }, 30, conn);
  for (const [plan, mins] of [[short, 10], [long, 30]]) {
    assert.strictEqual(plan.steps[plan.steps.length - 1].isGoodbye, true);
    assert.ok(plan.estimatedMin <= mins + 0.5, `plan of ${plan.estimatedMin} min must fit ${mins} min`);
    assert.ok(plan.steps.every((st) => Number(st.estMin) > 0), 'every step carries an estimate');
  }
  const coreCount = (p) => p.steps.filter((st) => st.gameId !== 'sing-along' && st.gameId !== 'video-theater').length;
  assert.ok(coreCount(short) >= 2);
  assert.ok(coreCount(long) > coreCount(short), 'longer class gets more activities');

  const gamesUi = fs.readFileSync(path.join(__dirname, '..', 'public', 'games-ui.js'), 'utf8');
  assert.match(gamesUi, /SELF_PACED_GAMES = new Set\(\[[^\]]*'memory-flip'/, 'memory match must not end on a spoken answer');
  assert.ok(gamesUi.includes('function beginSong'), 'songs start only on purpose');
  assert.ok(/'sing-along':[^\n]*board_start_song/.test(gamesUi), 'teacher gets per-game HOW_TO_PLAY rules');

  const cls = fs.readFileSync(path.join(__dirname, '..', 'public', 'classroom.js'), 'utf8');
  assert.ok(!cls.includes('isDynamicFresh'), 'no filler games after the plan is done');
  assert.ok(cls.includes("finishClass('lesson-complete')"), 'class ends early when every activity is done');

  const live = fs.readFileSync(path.join(__dirname, '..', 'public', 'live-engine.js'), 'utf8');
  assert.ok(live.includes('sessionResumption') && live.includes('msg.goAway'), 'Live engine resumes the same session on goAway');
});

test('15. Curriculum video library, Lv.0 video lessons, clip rotation & Video Theater auto-pause', () => {
  const games = require('../lib/games');
  const videoLessons = require('../lib/video-lessons');
  const { CURRICULUM } = require('../scripts/seed-video-lessons');
  const conn = dbMod.openDb(path.join(tmpDir, 'test-v15.db'));
  const stu = conn.prepare('SELECT * FROM students LIMIT 1').get();

  // Every curriculum clip is a complete, level-valid lesson (Starter Lv.0 included)
  const titles = new Set();
  for (const c of CURRICULUM) {
    assert.ok(!titles.has(c.title), `duplicate clip title ${c.title}`);
    titles.add(c.title);
    assert.ok(c.minLevel >= 0 && c.maxLevel <= 6 && c.minLevel <= c.maxLevel, `${c.title} level range`);
    assert.ok(c.scenes.length >= 3, `${c.title} needs 3+ scenes`);
    for (const sc of c.scenes) {
      for (const k of ['heading', 'narration', 'teacherExplain', 'question', 'expectedAnswer', 'emoji']) {
        assert.ok(String(sc[k] || '').trim(), `${c.title} / ${sc.heading}: missing ${k}`);
      }
      assert.ok(Array.isArray(sc.vocab) && sc.vocab.length >= 1, `${c.title} / ${sc.heading}: vocab`);
    }
  }
  assert.ok(CURRICULUM.filter((c) => c.minLevel === 0).length >= 3, 'Starter Lv.0 has its own clips');

  // Level 0 is a real level, not "missing" (used to be clamped up to Lv.1)
  const saved = videoLessons.saveVideoLesson({ title: 'Lv0 clip', minLevel: 0, maxLevel: 1, filePath: 'none.mp4' }, conn);
  assert.strictEqual(saved.minLevel, 0);

  // Rotation: a clip seen in a recent class is skipped while another clip fits the level
  const vids = [
    { id: 'vid_seen', status: 'ready', min_level: 0, max_level: 3, duration_sec: 40 },
    { id: 'vid_fresh', status: 'ready', min_level: 0, max_level: 3, duration_sec: 40 }
  ];
  conn.prepare(`INSERT INTO bookings (id, student_id, family_id, scheduled_start_iso, status, lesson_plan_json, created_at)
    VALUES ('bk_vid_seen', ?, ?, ?, 'completed', ?, ?)`).run(
    stu.id, stu.family_id, new Date(Date.now() - 86400000).toISOString(),
    JSON.stringify({ steps: [{ gameId: 'video-theater', payload: { videoLesson: { id: 'vid_seen' } } }] }), new Date().toISOString()
  );
  for (let i = 0; i < 10; i += 1) {
    const plan = games.buildDailyLessonPlan({ ...stu, placement_done: 1, level: 2 }, 15, null, vids);
    const planWithDb = games.buildDailyLessonPlan({ ...stu, placement_done: 1, level: 2 }, 15, conn, vids);
    assert.ok(plan.steps.length > 0);
    const vStep = planWithDb.steps.find((st) => st.gameId === 'video-theater');
    if (vStep) assert.strictEqual(vStep.payload.videoLesson.id, 'vid_fresh');
  }

  // Video Theater pauses at each chapter by itself and escapes text in the explain card
  const gamesUi = fs.readFileSync(path.join(__dirname, '..', 'public', 'games-ui.js'), 'utf8');
  assert.ok(gamesUi.includes('firedCues.has(pp.id)'), 'auto-pause at cue points');
  assert.ok(gamesUi.includes('${escHtml(cue.teacherExplain)}'), 'explain card is escaped');

  // Factory: one narration per scene (no -shortest cut-off), level 0 allowed
  const factory = fs.readFileSync(path.join(__dirname, '..', 'lib', 'video-lessons.js'), 'utf8');
  assert.ok(!factory.includes('"-shortest"'), 'narration is never cut off by -shortest');
  assert.ok(factory.includes('scene_${idx}.mp3'), 'per-scene narration');

  // The worker-side Python is built from a JS template literal — a stray "\\n" there once broke it
  const start = factory.indexOf('fs.writeFileSync(renderPy, `') + 'fs.writeFileSync(renderPy, `'.length;
  const py = eval('`' + factory.slice(start, factory.indexOf('`);', start)) + '`');
  const pyFile = path.join(tmpDir, 'render_lesson.py');
  fs.writeFileSync(pyFile, py);
  const chk = require('child_process').spawnSync('python3', ['-m', 'py_compile', pyFile], { encoding: 'utf8' });
  if (!chk.error) assert.strictEqual(chk.status, 0, `render_lesson.py must compile: ${chk.stderr}`);
});
