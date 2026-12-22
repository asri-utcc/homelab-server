'use strict';
process.env.VOICE_CALL_LOG_DIR = require('node:path').join(require('node:os').tmpdir(), 'vclog-test-' + process.pid);
process.env.VOICE_CALL_PREFS_FILE = require('node:path').join(require('node:os').tmpdir(), 'vcprefs-test-' + process.pid + '.json');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    createVoiceCallManager,
    resolveScheduleTime,
    scheduleConflictReason,
    detectHangupIntent,
    shouldForceHangup,
    TOOL_DECLS,
} = require('../voice-call-manager');

test('resolveScheduleTime handles in_minutes, time_hhmm, date_ymd, and ISO', () => {
    const fixedNow = Date.parse('2026-12-19T02:30:00+07:00');

    const r1 = resolveScheduleTime({ in_minutes: 15 }, fixedNow);
    assert.equal(r1.ok, true);
    assert.equal(r1.runAt, fixedNow + 15 * 60 * 1000);

    const r2 = resolveScheduleTime({ time_hhmm: '08:00' }, fixedNow);
    assert.equal(r2.ok, true);
    assert.equal(r2.runAt, Date.parse('2026-12-19T08:00:00+07:00'));

    const r3 = resolveScheduleTime({ date_ymd: '2026-12-20', time_hhmm: '08:00' }, fixedNow);
    assert.equal(r3.ok, true);
    assert.equal(r3.runAt, Date.parse('2026-12-20T08:00:00+07:00'));

    const r4 = resolveScheduleTime({ run_at_iso: '2026-12-19T09:15:00+07:00' }, fixedNow);
    assert.equal(r4.ok, true);
    assert.equal(r4.runAt, Date.parse('2026-12-19T09:15:00+07:00'));

    const rPast = resolveScheduleTime({ date_ymd: '2026-12-18', time_hhmm: '08:00' }, fixedNow);
    assert.equal(rPast.ok, false);
});

test('TOOL_DECLS includes fast direct tools and wake-up schedule tools', () => {
    const names = new Set(TOOL_DECLS.map((t) => t.name));
    for (const expected of [
        'get_lab_status', 'get_energy', 'get_health_summary',
        'check_emails', 'check_services', 'search_notes',
        'schedule_call', 'list_scheduled_calls', 'cancel_scheduled_call',
        'switch_call_mode', 'hangup_call', 'run_lab_task', 'check_tasks', 'cancel_task',
    ]) {
        assert.ok(names.has(expected), `Missing tool: ${expected}`);
    }
});

test('run_lab_task dispatches normal edit directly without confirmation wall, reuses call session, captures liveStep, and deduplicates', async () => {
    const createdSessions = [];
    const executedPrompts = [];
    let activeSid = null;
    let onChunkCb = null;
    let onDoneCb = null;
    let fakeOutput = '';

    const fakeGemini = {
        createSession: ({ title }) => {
            const id = `sess_test_${createdSessions.length + 1}`;
            createdSessions.push({ id, title });
            return { session: { id, title } };
        },
        getSession: (id) => createdSessions.find((s) => s.id === id) || null,
        getActiveJob: (id) => ({
            status: activeSid === id ? 'running' : 'done',
            output: fakeOutput,
            runningSessionIds: activeSid ? [activeSid] : [],
        }),
        executePrompt: (opts, onChunk, onDone) => {
            executedPrompts.push(opts);
            activeSid = opts.sessionId;
            onChunkCb = onChunk;
            onDoneCb = onDone;
        },
        abortActive: () => { activeSid = null; },
    };
    const emitted = [];
    const fakePush = {
        emitNativeNotification: (ev) => { emitted.push(ev); return { ok: true }; },
        broadcastWebPush: async () => ({ ok: true }),
    };

    const mgr = createVoiceCallManager({ geminiManager: fakeGemini, pushManager: fakePush });

    // 1. Normal coding/editing command runs IMMEDIATELY without needsConfirmation!
    const r1 = await mgr.runTool('run_lab_task', {
        title: 'เพิ่มแผนที่หน้าสุขภาพ',
        instruction: 'แก้ไขไฟล์ public/health.html เพื่อเพิ่มแผนที่แสดงพิกัด GPS ล่าสุด',
    }, { mode: 'lite', callSessionId: 'call_direct_1', rawUserText: 'แก้หน้าสุขภาพให้เพิ่มแผนที่หน่อย' });

    assert.equal(r1.ok, true);
    assert.ok(r1.sessionId, 'Must return live chat sessionId');
    assert.ok(r1.chatUrl.includes(r1.sessionId));
    assert.equal(executedPrompts.length, 1);
    assert.ok(executedPrompts[0].prompt.includes('แก้หน้าสุขภาพให้เพิ่มแผนที่หน่อย'));

    // 2. Live streaming chunk updates liveStep — supports real geminiManager 2-arg (type, payload) signature!
    onChunkCb('meta', { modelInfo: { model: 'auto' } });
    onChunkCb('thought', { currentAction: 'กำลังอ่านไฟล์ health.html และเตรียม Leaflet map...' });
    let chk = await mgr.runTool('check_tasks', { task_id: r1.task_id });
    assert.equal(chk.tasks[0].liveStep, 'กำลังอ่านไฟล์ health.html และเตรียม Leaflet map...');

    onChunkCb('stdout', 'เพิ่มโค้ดแผนที่ Leaflet เรียบร้อย กำลังตรวจ syntax...');
    chk = await mgr.runTool('check_tasks', { task_id: r1.task_id });
    assert.equal(chk.tasks[0].liveStep, 'เพิ่มโค้ดแผนที่ Leaflet เรียบร้อย กำลังตรวจ syntax...');
    assert.ok(mgr._tasks()[0].outputChars > 10, 'stdout payload must accumulate outputChars');

    // 3. Duplicate command while still running is deduplicated (does NOT spawn second agent!)
    const rDup = await mgr.runTool('run_lab_task', {
        title: 'เพิ่มแผนที่หน้าสุขภาพ',
        instruction: 'แก้ไขไฟล์ public/health.html เพื่อเพิ่มแผนที่แสดงพิกัด GPS ล่าสุด',
    }, { mode: 'lite', callSessionId: 'call_direct_1' });
    assert.equal(rDup.ok, true);
    assert.equal(rDup.alreadyRunning, true);
    assert.equal(executedPrompts.length, 1, 'Must NOT spawn duplicate agent');

    // 4. Destructive command STILL asks for confirmation
    const rDestr = await mgr.runTool('run_lab_task', {
        title: 'ลบฐานข้อมูล',
        instruction: 'ลบไฟล์ฐานข้อมูลทั้งหมด',
        destructive: true,
    }, { mode: 'lite', callSessionId: 'call_direct_1' });
    assert.equal(rDestr.ok, false);
    assert.equal(rDestr.needsConfirmation, true);

    // 5. After task 1 completes, next command in the SAME call reuses the SAME chat session!
    fakeOutput = 'เพิ่มแผนที่ Leaflet ใน health.html เสร็จเรียบร้อยแล้วครับนายท่าน';
    activeSid = null;
    onDoneCb(0, null);

    const r2 = await mgr.runTool('run_lab_task', {
        title: 'ปรับสีธีมหน้าสุขภาพ',
        instruction: 'ปรับสีการ์ดใน health.html ให้สว่างขึ้น',
    }, { mode: 'lite', callSessionId: 'call_direct_1', rawUserText: 'ปรับสีการ์ดให้สว่างขึ้นอีกหน่อย' });
    assert.equal(r2.ok, true);
    assert.equal(r2.sessionId, r1.sessionId, 'Consecutive command in same call must reuse unified chat session');

    // Cleanup test tasks from in-memory list and tasks.json
    await mgr.runTool('cancel_task', { task_id: r2.task_id });
    mgr._tasks().splice(0, 2);
    const tasksPath = path.join(os.homedir(), '.gemini', 'voice-call', 'tasks.json');
    fs.writeFileSync(tasksPath, JSON.stringify(mgr._tasks(), null, 1), { mode: 0o600 });
});

test('schedule_call persists, lists, fires incoming_call bypassing Quiet Hours, and cancels cleanly', async () => {
    const emitted = [];
    const fakePush = {
        emitNativeNotification: (ev) => { emitted.push(ev); return { ok: true }; },
        broadcastWebPush: async () => ({ ok: true }),
    };
    const mgr = createVoiceCallManager({ geminiManager: {}, pushManager: fakePush });

    // Schedule 10 minutes from now
    const sc = await mgr.scheduleCall({
        title: 'ทดสอบโทรปลุกตอนเช้า',
        message: 'ได้เวลา 8 โมงแล้วครับ นายท่าน',
        in_minutes: 10,
        repeat: 'once',
        source: 'test',
    });
    assert.equal(sc.ok, true);
    const id = sc.schedule.id;

    // Verify listed
    const listed = mgr.listSchedules();
    assert.ok(listed.active.some((x) => x.id === id));

    // Simulate due time -> tickScheduler fires critical incoming_call bypassing quiet hours!
    const rawEntry = mgr._schedules().find((x) => x.id === id);
    rawEntry.runAt = Date.now() - 1000;
    await mgr._tickScheduler();

    assert.equal(rawEntry.enabled, false, 'One-shot schedule must disable after firing');
    assert.equal(rawEntry.triggerCount, 1);
    const callEv = emitted.find((e) => e.type === 'incoming_call' && e.extra && e.extra.scheduleId === id);
    assert.ok(callEv, 'Scheduled alarm must emit native incoming_call even during quiet hours');
    assert.equal(callEv.priority, 'critical');

    // Clean up test schedule entry from schedules.json so we leave user data spotless
    const idx = mgr._schedules().findIndex((x) => x.id === id);
    if (idx >= 0) mgr._schedules().splice(idx, 1);
    await mgr.cancelSchedule({ id: 'nonexistent' });
    const schedPath = path.join(os.homedir(), '.gemini', 'voice-call', 'schedules.json');
    fs.writeFileSync(schedPath, JSON.stringify(mgr._schedules(), null, 2), { mode: 0o600 });
});

test('scheduleConflictReason detects same minute, recurring overlaps, and allows non-overlapping slots', () => {
    const mon08 = Date.parse('2026-12-21T08:00:00+07:00');
    const mon08Plus20s = Date.parse('2026-12-21T08:00:20+07:00');
    const tue08 = Date.parse('2026-12-22T08:00:00+07:00');
    const sat08 = Date.parse('2026-12-26T08:00:00+07:00');

    assert.equal(scheduleConflictReason(
        { enabled: true, runAt: mon08, timeHHMM: '08:00', repeat: 'once' },
        { runAt: mon08Plus20s, timeHHMM: '08:00', repeat: 'once' }
    ), 'same_datetime');

    // Disabled schedule never blocks
    assert.equal(scheduleConflictReason(
        { enabled: false, runAt: mon08, timeHHMM: '08:00', repeat: 'once' },
        { runAt: mon08, timeHHMM: '08:00', repeat: 'once' }
    ), null);

    // Different dates with 'once' do not conflict
    assert.equal(scheduleConflictReason(
        { enabled: true, runAt: mon08, timeHHMM: '08:00', repeat: 'once' },
        { runAt: tue08, timeHHMM: '08:00', repeat: 'once' }
    ), null);

    // Recurring overlaps: daily vs weekdays conflicts, weekdays vs weekends does NOT conflict
    assert.equal(scheduleConflictReason(
        { enabled: true, runAt: tue08, timeHHMM: '08:00', repeat: 'daily' },
        { runAt: mon08, timeHHMM: '08:00', repeat: 'weekdays' }
    ), 'recurring_overlap');

    assert.equal(scheduleConflictReason(
        { enabled: true, runAt: mon08, timeHHMM: '08:00', repeat: 'weekdays' },
        { runAt: sat08, timeHHMM: '08:00', repeat: 'weekends' }
    ), null);

    // Weekdays recurring conflicts with a Monday 'once', not with a Saturday 'once'
    assert.equal(scheduleConflictReason(
        { enabled: true, runAt: mon08, timeHHMM: '08:00', repeat: 'weekdays' },
        { runAt: tue08, timeHHMM: '08:00', repeat: 'once' }
    ), 'recurring_vs_once');
    assert.equal(scheduleConflictReason(
        { enabled: true, runAt: mon08, timeHHMM: '08:00', repeat: 'weekdays' },
        { runAt: sat08, timeHHMM: '08:00', repeat: 'once' }
    ), null);
});

test('schedule_call rejects duplicate times (sequential & concurrent), returns 409 via HTTP, and allows re-scheduling after cancel', async () => {
    const schedPath = path.join(os.homedir(), '.gemini', 'voice-call', 'schedules.json');
    const backupRaw = fs.existsSync(schedPath) ? fs.readFileSync(schedPath, 'utf8') : null;
    const mgr = createVoiceCallManager({ geminiManager: {}, pushManager: {} });

    try {
        const targetIso = '2099-12-19T09:45:00+07:00';
        const first = await mgr.scheduleCall({
            title: 'นัดประชุมเช้า',
            run_at_iso: targetIso,
            repeat: 'once',
            source: 'test',
        });
        assert.equal(first.ok, true);

        // Second call at the exact same minute must be rejected as duplicate
        const dup = await mgr.scheduleCall({
            title: 'นัดซ้ำเวลาเดิม',
            run_at_iso: '2099-12-19T09:45:30+07:00',
            repeat: 'once',
            source: 'test',
        });
        assert.equal(dup.ok, false);
        assert.equal(dup.duplicate, true);
        assert.equal(dup.existingSchedule.id, first.schedule.id);

        // HTTP POST /api/voice/schedules must return 409 Conflict on duplicate
        let httpStatus = 0;
        let httpBody = null;
        await mgr.handle(
            { method: 'POST' },
            {},
            '/api/voice/schedules',
            new URL('http://localhost/api/voice/schedules'),
            {
                sendJson: (_res, status, body) => { httpStatus = status; httpBody = body; },
                readJsonBody: async () => ({ title: 'ทางเว็บซ้ำ', run_at_iso: targetIso }),
            }
        );
        assert.equal(httpStatus, 409);
        assert.equal(httpBody.ok, false);
        assert.equal(httpBody.duplicate, true);

        // Concurrent Promise.all scheduling at another time must allow only 1 winner
        const concIso = '2099-12-20T10:15:00+07:00';
        const [c1, c2] = await Promise.all([
            mgr.scheduleCall({ title: 'ปลุกพร้อมกัน 1', run_at_iso: concIso, source: 'test' }),
            mgr.scheduleCall({ title: 'ปลุกพร้อมกัน 2', run_at_iso: concIso, source: 'test' }),
        ]);
        assert.equal([c1.ok, c2.ok].filter(Boolean).length, 1);
        assert.equal([c1.duplicate, c2.duplicate].filter(Boolean).length, 1);

        // Cancelling the first allows scheduling that same slot again
        const cancelled = await mgr.cancelSchedule({ id: first.schedule.id });
        assert.equal(cancelled.ok, true);
        const readded = await mgr.scheduleCall({
            title: 'ตั้งใหม่หลังยกเลิก',
            run_at_iso: targetIso,
            repeat: 'once',
            source: 'test',
        });
        assert.equal(readded.ok, true);
    } finally {
        if (backupRaw !== null) fs.writeFileSync(schedPath, backupRaw, { mode: 0o600 });
        else if (fs.existsSync(schedPath)) fs.unlinkSync(schedPath);
    }
});

test('check_services responds in <1.5s with active STT engine info', async () => {
    const mgr = createVoiceCallManager({ geminiManager: { listSessions: () => [] } });
    const t0 = Date.now();
    const res = await mgr.runTool('check_services', { topic: 'stt' });
    const elapsed = Date.now() - t0;
    assert.equal(res.ok, true);
    assert.ok(res.stt && res.stt.ok, 'Local STT service health should respond');
    assert.ok(elapsed < 1500, `check_services(stt) took ${elapsed}ms, expected <1500ms`);
});

test('hangup_call tool and detectHangupIntent handle direct commands safely without misfiring on feature/negation phrases', async () => {
    const mgr = createVoiceCallManager({ geminiManager: {} });
    const res = await mgr.runTool('hangup_call', { reason: 'คุยเสร็จแล้ว' });
    assert.equal(res.ok, true);
    assert.equal(res.hangup, true);
    assert.equal(res.reason, 'คุยเสร็จแล้ว');

    // Positive direct hangup commands
    for (const txt of ['วางสายเลย', 'ตัดสายได้ครับวาฮิด', 'โอเคแค่นี้นะ ปิดสายได้เลย', 'hang up now', 'end the call']) {
        assert.equal(shouldForceHangup(txt), true, `Expected hangup intent for: ${txt}`);
        assert.equal(detectHangupIntent(txt, []).hangup, true, `Expected detectHangupIntent=true for: ${txt}`);
    }

    // Negative / feature-request / troubleshooting phrases must NOT auto-hangup
    for (const txt of [
        'คุณสามารถเพิ่มฟังก์ชันการตัดสายหลังจากที่ผมสั่งให้คุณตัดสายได้ไหม',
        'อย่าเพิ่งตัดสายนะ',
        'ไม่ต้องวางสาย',
        'ทำไมสายหลุดตัดสายไปเองบ่อยจัง',
        'แก้ระบบตัดสายให้หน่อย',
    ]) {
        assert.equal(shouldForceHangup(txt), false, `Must NOT trigger hangup for: ${txt}`);
        assert.equal(detectHangupIntent(txt, []).hangup, false, `Must NOT detect hangup for: ${txt}`);
    }

    // If run_lab_task ran, regex fallback must NOT hang up
    assert.equal(
        detectHangupIntent('วางสายและแก้โค้ดด้วย', [{ name: 'run_lab_task', result: { ok: true } }]).hangup,
        false
    );
    // Explicit hangup_call tool event always triggers hangup
    assert.equal(
        detectHangupIntent('บ๊ายบายครับ', [{ name: 'hangup_call', args: { reason: 'บอกลา' }, result: { ok: true, hangup: true, reason: 'บอกลา' } }]).hangup,
        true
    );
});

test('brain() forces hangup_call when model omits tool call on direct hangup command and returns hangup=true', async () => {
    const origFetch = globalThis.fetch;
    let callCount = 0;
    const reqBodies = [];
    globalThis.fetch = async (_url, opts) => {
        callCount++;
        const body = JSON.parse(opts.body);
        reqBodies.push(body);
        if (callCount === 1) {
            // Model hallucinates plain text reply without calling hangup_call
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    candidates: [{ content: { parts: [{ text: 'รับทราบครับ บ่าวขอวางสายเลย' }] } }],
                    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 },
                }),
            };
        }
        if (callCount === 2) {
            // Forced ANY tool call round
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    candidates: [{ content: { parts: [{ functionCall: { name: 'hangup_call', args: { reason: 'นายท่านสั่งวางสาย' } } }] } }],
                    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 },
                }),
            };
        }
        return {
            ok: true,
            status: 200,
            json: async () => ({
                candidates: [{ content: { parts: [{ text: 'รับทราบครับ นายท่าน บ่าวขอวางสายเลยนะขอรับ' }] } }],
                usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 },
            }),
        };
    };
    try {
        const mgr = createVoiceCallManager({ geminiManager: {} });
        const out = await mgr.brain({ text: 'วางสายเลยครับ' });
        assert.equal(out.ok, true);
        assert.equal(out.hangup, true);
        assert.equal(out.hangupReason, 'นายท่านสั่งวางสาย');
        assert.ok(out.tools.some((t) => t.name === 'hangup_call' && t.result && t.result.hangup === true));
        assert.deepEqual(reqBodies[1].toolConfig.functionCallingConfig.allowedFunctionNames, ['hangup_call']);
    } finally {
        globalThis.fetch = origFetch;
    }
});

test('run_lab_task blocks a re-phrased Thai duplicate of a still-running task (no second chat room)', async () => {
    const created = [];
    const fakeGemini = {
        createSession: ({ title }) => { const id = `sess_dup_${created.length + 1}`; created.push(id); return { session: { id, title } }; },
        getSession: (id) => (created.includes(id) ? { id } : null),
        getActiveJob: () => ({ status: 'running', output: '', runningSessionIds: created }),
        executePrompt: () => {},
        abortActive: () => {},
    };
    const mgr = createVoiceCallManager({ geminiManager: fakeGemini, pushManager: { emitNativeNotification: () => ({ ok: true }), broadcastWebPush: async () => ({ ok: true }) } });
    const before = mgr._tasks().length;
    const r1 = await mgr.runTool('run_lab_task', {
        title: 'สร้างระบบบันทึกเสียงสนทนา (90 วัน)',
        instruction: 'สร้างระบบบันทึกประวัติการสนทนาผ่านสายโทรศัพท์ (Voice Call) โดยแปลงเสียงเป็นข้อความ (Transcription) และจัดเก็บข้อมูลย้อนหลังเป็นเวลา 90 วัน โดยให้ระบบลบข้อมูลที่เก่ากว่า 90 วันออกโดยอัตโนมัติ',
    }, { mode: 'lite', callSessionId: 'call_dup_x' });
    assert.equal(r1.ok, true);
    // Same job re-worded 2+ minutes later (after the old 90s window) with a "call me back" tail
    mgr._tasks().find((t) => t.id === r1.task_id).startedAt -= 140000;
    const r2 = await mgr.runTool('run_lab_task', {
        title: 'ตั้งค่าระบบบันทึกเสียงสนทนา 90 วัน',
        instruction: 'ตั้งค่าระบบบันทึกเสียงสนทนาโทรศัพท์เป็นข้อความ (Transcription) โดยเก็บข้อมูลย้อนหลัง 90 วัน เมื่อระบบดำเนินการเสร็จสิ้นแล้ว ให้ทำการโทรแจ้งนายท่านทันทีครับ',
    }, { mode: 'lite', callSessionId: 'call_dup_x' });
    assert.equal(r2.alreadyRunning, true);
    assert.equal(r2.task_id, r1.task_id);
    assert.equal(created.length, 1, 'must not create a second chat room');
    // An unrelated task is still allowed
    const r3 = await mgr.runTool('run_lab_task', { title: 'ปรับเสียง TTS', instruction: 'ปรับจูนเสียง TTS ให้เป็นเสียงผู้ชายที่มีความนุ่มลึก สุขุม และเป็นธรรมชาติ' }, { mode: 'lite', callSessionId: 'call_dup_y' });
    assert.notEqual(r3.alreadyRunning, true);
    // cleanup in-memory + persisted
    mgr._tasks().splice(0, mgr._tasks().length - before);
    const tasksPath = path.join(os.homedir(), '.gemini', 'voice-call', 'tasks.json');
    fs.writeFileSync(tasksPath, JSON.stringify(mgr._tasks(), null, 1), { mode: 0o600 });
});
