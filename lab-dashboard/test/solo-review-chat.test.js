'use strict';
// เส้นทางแชท Auto + เดี่ยว+ตรวจ ครบวงจร ใน HOME จำลอง (claude ปลอม · ไม่เรียก AI ไม่ใช้โควตา)
//   node --test test/solo-review-chat.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// ต้องตั้ง HOME / CLAUDE_BIN ก่อน require ทุกโมดูล (path ถูกคำนวณตอนโหลด)
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-review-home-'));
fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
fs.mkdirSync(path.join(home, '.gemini'), { recursive: true });
const workdir = path.join(home, 'projects', 'demo');
fs.mkdirSync(workdir, { recursive: true });
fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'fake', expiresAt: 9999999999999, subscriptionType: 'pro' } }));
const callLog = path.join(home, 'calls.jsonl');
const fakeClaude = path.join(home, 'claude');
// ทุกครั้งที่ถูกเรียก: บันทึก argv แล้ว "แก้ไฟล์" app.js ใน cwd (ให้ audit snapshot เห็นการเปลี่ยนแปลง)
fs.writeFileSync(fakeClaude, `#!/usr/bin/env node
const fs = require('fs');
fs.appendFileSync(${JSON.stringify(callLog)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }) + '\\n');
const n = fs.readFileSync(${JSON.stringify(callLog)}, 'utf8').trim().split('\\n').length;
fs.writeFileSync(require('path').join(process.cwd(), 'app.js'), 'module.exports = ' + n + ';\\n');
console.log(JSON.stringify({ type: 'result', result: 'แก้ app.js แล้ว (รอบ ' + n + ')', is_error: false, usage: { input_tokens: 10, output_tokens: 5 } }));
`, { mode: 0o755 });
process.env.HOME = home;
process.env.CLAUDE_BIN = fakeClaude;
process.env.AI_ROUTER_CONFIG_FILE = path.join(home, 'router-config.json');
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(home, 'outcomes.jsonl');

const aiRouter = require('../ai-router');
const crossTeam = require('../cross-team-orchestrator');
const gm = require('../gemini-manager');

const exec = (cand, rework, reviewers) => ({
    ok: true,
    routeKey: 'code:high',
    classification: { type: 'code', tier: 'high', complexity: 72, risk: 10, level: 3 },
    overrides: {},
    candidates: [cand],
    chosen: cand,
    subagents: null,
    teamPlan: { enabled: false },
    reviewPlan: { enabled: true, tier: 'high', executorTier: 'medium', reviewers, reworkCandidates: rework },
    promptSnippet: 'แก้บั๊ก'
});
const sonnetMed = { engine: 'claude-code', family: 'claude-code-sonnet', model: 'claude-code-sonnet-medium', effort: 'medium', account: 'claude-pro', accountLabel: 'Claude Pro', label: 'Claude Code · Sonnet (Medium)' };
const opusHigh = { engine: 'claude-code', family: 'claude-code-opus', model: 'claude-code-opus-high', effort: 'high', account: 'claude-pro', accountLabel: 'Claude Pro', label: 'Claude Code · Opus (High)' };

const run = (label, verdicts) => new Promise((resolve) => {
    const sessionId = gm.createSession(label).session.id;   // ห้องใหม่ต่อเทสต์ (id ที่ไม่รู้จักจะถูกแมปไปห้องล่าสุด)
    fs.rmSync(callLog, { force: true });
    const reviews = [];
    aiRouter.routeTask = async () => exec(sonnetMed, [opusHigh], [{ ...opusHigh, model: 'claude-code-opus-medium' }]);
    crossTeam.runSoloReview = (opts) => {
        reviews.push(opts);
        const v = verdicts.shift() || { ok: true, verdict: 'pass', notes: '' };
        return { promise: Promise.resolve({ reviewer: { label: 'Opus (Medium)', model: 'claude-code-opus-medium', account: 'claude-pro' }, usage: { inputTokens: 7, outputTokens: 3 }, ...v }), abort() {} };
    };
    let streamed = '';
    gm.executePrompt({ sessionId, prompt: 'แก้บั๊กใน app.js', model: 'auto', mode: 'exec', cwd: workdir }, (t, p) => {
        if (t === 'stdout') streamed += String(p);
    }, (code, err) => {
        const calls = fs.existsSync(callLog) ? fs.readFileSync(callLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
        // คำตอบถูกบันทึกลงประวัติแบบ async หลัง onDone → รอสักครู่แล้วอ่านจากไฟล์ห้องแชท
        setTimeout(() => {
            const file = path.join(home, '.gemini', 'sessions', `${sessionId}.json`);
            const msgs = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
            const last = [...msgs].reverse().find((m) => m.role !== 'user') || {};
            resolve({ code, err, streamed, calls, reviews, msgs, answer: String(last.content || '') });
        }, 600);
    });
});
const flag = (argv, f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };

test('เดี่ยว+ตรวจ: ผู้ตรวจผ่าน → ไม่มีรอบแก้ไข, ต่อท้ายผลตรวจ, ผู้ตรวจเห็นไฟล์ที่แก้จริง', async () => {
    const r = await run('sr-pass', [{ ok: true, verdict: 'pass', notes: '- ดีแล้ว' }]);
    assert.equal(r.code, 0, String(r.err));
    assert.equal(r.calls.length, 1, 'ผู้ลงมือถูกเรียกครั้งเดียว');
    assert.equal(flag(r.calls[0].argv, '--model'), 'sonnet');
    assert.equal(flag(r.calls[0].argv, '--effort'), 'medium');
    assert.equal(r.reviews.length, 1);
    assert.ok(r.reviews[0].changedFiles.some((f) => f.path.endsWith('/app.js')), JSON.stringify(r.reviews[0].changedFiles));
    assert.match(r.streamed, /ตรวจแล้วผ่าน/);
    assert.match(r.answer, /แก้ app\.js แล้ว \(รอบ 1\)/);
    assert.match(r.answer, /ตรวจแล้วผ่าน/);
});

test('เดี่ยว+ตรวจ: ผู้ตรวจสั่งแก้ → รอบแก้ไขด้วยผู้สมัครระดับเต็ม (Opus High) ในห้องเดิม และรวมผลทั้งสองรอบ', async () => {
    const r = await run('sr-rework', [{ ok: true, verdict: 'rework', issues: ['ลืมจัดการ null'], fixInstructions: 'เพิ่มการเช็ก null ใน app.js' }]);
    assert.equal(r.code, 0, String(r.err));
    assert.equal(r.calls.length, 2, 'ผู้ลงมือ + รอบแก้ไข');
    assert.equal(flag(r.calls[1].argv, '--model'), 'opus');
    assert.equal(flag(r.calls[1].argv, '--effort'), 'high');
    const reworkPrompt = flag(r.calls[1].argv, '-p');
    assert.match(reworkPrompt, /ลืมจัดการ null/);
    assert.match(reworkPrompt, /เพิ่มการเช็ก null/);
    assert.match(reworkPrompt, /แก้บั๊กใน app\.js/, 'คำสั่งเดิมของผู้ใช้ยังอยู่');
    assert.match(r.answer, /รอบ 1/);
    assert.match(r.answer, /พบจุดต้องแก้/);
    assert.match(r.answer, /รอบ 2/);
    // ประวัติแชท: มีคำสั่งผู้ใช้ 1 ข้อความ ไม่ถูกแทนด้วยคำสั่งภายในของสมองกลาง
    const users = r.msgs.filter((m) => m.role === 'user');
    assert.equal(users.length, 1);
    assert.equal(users[0].content, 'แก้บั๊กใน app.js');
});

test('เดี่ยว+ตรวจ: ผู้ตรวจล้ม → ส่งงานของผู้ลงมือตามเดิม ไม่ค้าง', async () => {
    const r = await run('sr-err', [{ ok: false, verdict: 'error', error: 'timeout' }]);
    assert.equal(r.code, 0);
    assert.equal(r.calls.length, 1);
    assert.match(r.answer, /ผู้ตรวจทำงานไม่สำเร็จ/);
});
