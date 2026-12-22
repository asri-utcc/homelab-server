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
