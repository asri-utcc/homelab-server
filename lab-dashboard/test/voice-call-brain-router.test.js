'use strict';
const path = require('node:path');
const os = require('node:os');
process.env.VOICE_CALL_LOG_DIR = path.join(os.tmpdir(), 'vclog-brain-test-' + process.pid);
process.env.VOICE_CALL_PREFS_FILE = path.join(os.tmpdir(), 'vcprefs-brain-test-' + process.pid + '.json');
process.env.AGY_BIN = path.join(__dirname, 'fixtures', 'fake-agy.js');
// Smart Brain v2: ตัวคัดแยกเจตนา + agy (Helium) คุย + flash-lite ทำเครื่องมือ + ค่าสมองกลางสำหรับแอป Android
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { createVoiceCallManager, needsTools } = require('../voice-call-manager');

function mockGemini(script) {
    const orig = globalThis.fetch;
    const bodies = [];
    let i = 0;
    globalThis.fetch = async (_url, opts) => {
        bodies.push(JSON.parse(opts.body));
        const parts = script[Math.min(i++, script.length - 1)];
        return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }) };
    };
    return { bodies, restore: () => { globalThis.fetch = orig; } };
}

// ปิดโปรเซส agy ปลอมของสาย ไม่งั้นเทสค้าง
const endCall = (mgr, callSessionId) => mgr.handle({ method: 'POST' }, {}, '/api/voice/brain/end', null, { sendJson() {}, readJsonBody: async () => ({ callSessionId }) });

test.after(() => { try { fs.rmSync(process.env.VOICE_CALL_PREFS_FILE, { force: true }); } catch (_) {} });

test('needsTools routes live-data/action requests and leaves small talk to the chat brain', () => {
    for (const t of ['ตรวจสอบค่าไฟวันนี้หน่อย', 'พรุ่งนี้ฝนตกไหม', 'โทรปลุกตีห้าครึ่ง', 'เช็กอีเมลล่าสุด', 'ปิดไฟห้องนอน', 'วางสายเลย', 'สลับเป็นโหมดไลฟ์', 'ข้างหน้ามีด่านไหม', 'สถานะเซิร์ฟเวอร์เป็นไง']) {
        assert.equal(needsTools(t), true, t);
    }
    for (const t of ['แน่ใจหรอ', 'สวัสดีครับ', 'เล่านิทานให้ฟังหน่อย', 'ขอบคุณมาก', 'อธิบายเรื่องหลุมดำง่ายๆ']) {
        assert.equal(needsTools(t), false, t);
    }
});

test('shared brain pref persists and rejects unknown models', async () => {
    const mgr = createVoiceCallManager({ geminiManager: {} });
    assert.equal(mgr.getVoicePrefs().liteBrain, 'gemini-3.1-flash-lite');
    await mgr.setVoicePrefs({ liteBrain: 'agy:gemini-helium-low' });
    await assert.rejects(mgr.setVoicePrefs({ liteBrain: 'gpt-x' }));
    const again = createVoiceCallManager({ geminiManager: {} });
    assert.equal(again.getVoicePrefs().liteBrain, 'agy:gemini-helium-low');
});

test('helium pref (no model in body, like the Android app): chat → agy, tool → flash-lite, follow-up sees tool data', async () => {
    const g = mockGemini([
        [{ functionCall: { name: 'list_scheduled_calls', args: {} } }],
        [{ text: 'ตอนนี้ยังไม่มีรายการโทรปลุกขอรับ' }],
    ]);
    const mgr = createVoiceCallManager({ geminiManager: {} });
    await mgr.setVoicePrefs({ liteBrain: 'agy:gemini-helium-low' });
    const sid = 'test_' + process.pid;
    try {
        const chat = await mgr.brain({ text: 'สวัสดีครับ', callSessionId: sid });
        assert.equal(chat.brain.engine, 'agy');
        assert.equal(chat.reply, 'สวัสดีขอรับ นายท่าน');
        assert.equal(chat.costThb, 0);

        const tool = await mgr.brain({ text: 'ดูรายการโทรปลุกหน่อย', callSessionId: sid });
        assert.equal(tool.brain.engine, 'flash');
        assert.equal(tool.brain.reason, 'tool');
        assert.equal(tool.brain.requested, 'agy:gemini-helium-low');
        assert.deepEqual(tool.tools.map((t) => t.name), ['list_scheduled_calls']);
        assert.equal(g.bodies.length, 2, 'tool turn must go straight to flash-lite without an agy hop');

        const follow = await mgr.brain({ text: 'แน่ใจหรอ', callSessionId: sid });
        assert.equal(follow.brain.engine, 'agy');
        assert.equal(follow.reply, 'ยืนยันตามข้อมูลจากระบบขอรับ');
        assert.equal(g.bodies.length, 2, 'follow-up must not re-fetch the tool');
    } finally {
        g.restore();
        await mgr.setVoicePrefs({ liteBrain: 'gemini-3.1-flash-lite' });
        await endCall(mgr, sid);
    }
});

test('agy @@TOOL reply hands the turn to flash-lite and the reply never contains the signal', async () => {
    const g = mockGemini([[{ text: 'บ่าวจัดการให้แล้วขอรับ' }]]);
    const mgr = createVoiceCallManager({ geminiManager: {} });
    const sid = 'test_tool_' + process.pid;
    try {
        const out = await mgr.brain({ text: 'ขอเครื่องมือหน่อย', model: 'agy:gemini-helium-low', callSessionId: sid });
        assert.equal(out.brain.engine, 'flash');
        assert.equal(out.brain.reason, 'tool');
        assert.ok(!out.reply.includes('@@TOOL'));
    } finally {
        g.restore();
        await endCall(mgr, sid);
    }
});

const warm = (mgr, model, callSessionId) => mgr.handle({ method: 'POST' }, {}, '/api/voice/brain/warm', null, { sendJson() {}, readJsonBody: async () => ({ model, callSessionId }) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('first turn is a tool (Android, no /warm): tool data still reaches Helium for the "แน่ใจหรอ" follow-up', async () => {
    const g = mockGemini([
        [{ functionCall: { name: 'list_scheduled_calls', args: {} } }],
        [{ text: 'ตอนนี้ยังไม่มีรายการโทรปลุกขอรับ' }],
    ]);
    const mgr = createVoiceCallManager({ geminiManager: {} });
    const sid = 'test_first_tool_' + process.pid;
    try {
        const tool = await mgr.brain({ text: 'ดูรายการโทรปลุกหน่อย', model: 'agy:gemini-helium-low', callSessionId: sid });
        assert.equal(tool.brain.reason, 'tool');
        const sess = mgr._agySessions().find((x) => x.id === sid);
        assert.ok(sess && sess.missed >= 3, 'tool digest + both turns must be queued for Helium');
        const follow = await mgr.brain({ text: 'แน่ใจหรอ', model: 'agy:gemini-helium-low', callSessionId: sid });
        assert.equal(follow.brain.engine, 'agy');
        assert.equal(follow.reply, 'ยืนยันตามข้อมูลจากระบบขอรับ');
        assert.equal(g.bodies.length, 2, 'follow-up must not re-run the tool');
    } finally {
        g.restore();
        await endCall(mgr, sid);
    }
});

test('concurrent setVoicePrefs writes never collide (no ENOENT) and the last value wins', async () => {
    const mgr = createVoiceCallManager({ geminiManager: {} });
    const seq = ['agy:gemini-helium-low', 'gemini-2.5-flash-lite', 'agy:gemini-4-hydrogen-low', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
    await Promise.all(seq.map((liteBrain) => mgr.setVoicePrefs({ liteBrain })));
    const saved = JSON.parse(fs.readFileSync(process.env.VOICE_CALL_PREFS_FILE, 'utf8'));
    assert.equal(saved.liteBrain, 'gemini-3.1-flash-lite');
    const dir = path.dirname(process.env.VOICE_CALL_PREFS_FILE);
    const base = path.basename(process.env.VOICE_CALL_PREFS_FILE);
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith(base) && f.endsWith('.tmp')), []);
});

test('hangup / switch-to-live / empty text never spawn an agy process; hangup keeps reason=hangup; empty → 400', async () => {
    const g = mockGemini([
        [{ functionCall: { name: 'hangup_call', args: { reason: 'นายท่านสั่งวางสาย' } } }],
        [{ text: 'ขอวางสายนะขอรับ' }],
        [{ functionCall: { name: 'switch_call_mode', args: { target_mode: 'live' } } }],
        [{ text: 'สลับเป็นโหมดไลฟ์ขอรับ' }],
    ]);
    const mgr = createVoiceCallManager({ geminiManager: {} });
    const sid = 'test_hangup_' + process.pid;
    try {
        const bye = await mgr.brain({ text: 'วางสายเลย', model: 'agy:gemini-helium-low', callSessionId: sid });
        assert.equal(bye.brain.reason, 'hangup');
        assert.equal(bye.hangup, true);
        const live = await mgr.brain({ text: 'สลับเป็นโหมดไลฟ์', model: 'agy:gemini-helium-low', callSessionId: sid });
        assert.equal(live.brain.reason, 'tool');
        assert.equal(live.switchMode, 'live');
        await assert.rejects(mgr.brain({ text: '   ', model: 'agy:gemini-helium-low', callSessionId: sid }), (err) => err.statusCode === 400);
        assert.deepEqual(mgr._agySessions().filter((x) => x.id === sid), []);
    } finally {
        g.restore();
        await endCall(mgr, sid);
    }
});

test('switching agy model while warming does not let the old process kill the new one', async () => {
    const mgr = createVoiceCallManager({ geminiManager: {} });
    const sid = 'test_switch_' + process.pid;
    try {
        await warm(mgr, 'agy:gemini-helium-low', sid);
        await warm(mgr, 'agy:gemini-4-hydrogen-low', sid);
        await sleep(150);
        const sess = mgr._agySessions().find((x) => x.id === sid);
        assert.ok(sess, 'new session must survive the old one being closed');
        assert.equal(sess.model, 'gemini-4-hydrogen-low');
        const out = await mgr.brain({ text: 'สวัสดีครับ', model: 'agy:gemini-4-hydrogen-low', callSessionId: sid });
        assert.equal(out.brain.engine, 'agy');
        assert.equal(out.brain.model, 'gemini-4-hydrogen-low');
    } finally {
        await endCall(mgr, sid);
    }
});

test('shared screen image is labelled computer for web and phone for the Android app', async () => {
    const mgr = createVoiceCallManager({ geminiManager: {} });
    const img = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg').toString('base64');
    const m = mockGemini([[{ text: 'เห็นจอแล้วครับ' }]]);
    try {
        const web = await mgr.brain({ text: 'ช่วยดูจอหน่อย', model: 'agy:gemini-helium-low', image: img, screenShare: true, source: 'web', callSessionId: 'scr_web' });
        await mgr.brain({ text: 'ช่วยดูจอหน่อย', image: img, screenShare: true, callSessionId: 'scr_app' });
        assert.equal(web.brain.reason, 'image');
        const hint = (b) => b.contents.at(-1).parts.map((p) => p.text || '').join(' ');
        assert.match(hint(m.bodies[0]), /หน้าจอคอมพิวเตอร์/);
        assert.match(hint(m.bodies[1]), /หน้าจอมือถือ/);
        assert.ok(m.bodies[0].contents.at(-1).parts.some((p) => p.inlineData), 'image must be sent');
    } finally {
        m.restore();
    }
});
