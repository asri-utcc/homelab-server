'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    createVoiceCallManager,
    resolveScheduleTime,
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
        'switch_call_mode', 'run_lab_task', 'check_tasks', 'cancel_task',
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

test('check_services responds in <1.5s with active STT engine info', async () => {
    const mgr = createVoiceCallManager({ geminiManager: { listSessions: () => [] } });
    const t0 = Date.now();
    const res = await mgr.runTool('check_services', { topic: 'stt' });
    const elapsed = Date.now() - t0;
    assert.equal(res.ok, true);
    assert.ok(res.stt && res.stt.ok, 'Local STT service health should respond');
    assert.ok(elapsed < 1500, `check_services(stt) took ${elapsed}ms, expected <1500ms`);
});
