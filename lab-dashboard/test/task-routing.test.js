'use strict';
// สมองกลางสำหรับงานอัตโนมัติ (TASK_PROFILES): โรงงานวิดีโอ / คลิปรายวัน / cron / แคปชัน
// agy ปลอม · ไม่เรียก AI ไม่ใช้โควตา:  node --test test/task-routing.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'task-routing-'));
const argvLog = path.join(tmp, 'agy-calls.jsonl');
const fakeAgy = path.join(tmp, 'agy');
// agy ปลอม: โมเดลที่มีคำว่า "hydrogen" ล้มเสมอ (ทดสอบ failover) · ที่เหลือตอบ JSON
fs.writeFileSync(fakeAgy, `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const model = a[a.indexOf('--model') + 1];
fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify({ model, home: process.env.HOME }) + '\\n');
if (/hydrogen/.test(model) && process.env.FAKE_FAIL_HYDROGEN === '1') { console.error('quota exceeded'); process.exit(1); }
console.log('ok \`\`\`json\\n{"summary":"แก้แล้ว","model":"' + model + '"}\\n\`\`\`');
`, { mode: 0o755 });
process.env.AGY_BIN = fakeAgy;
process.env.AI_ROUTER_CONFIG_FILE = path.join(tmp, 'router-config.json');
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(tmp, 'outcomes.jsonl');
const router = require('../ai-router');

// โควตาจำลอง: ทุกบัญชี Google pool gemini เหลือ 60% · Claude Pro 50% (โหมดงบ normal)
const win = (pct, hoursLeft, minutes) => ({ remainingPct: pct, resetTime: new Date(Date.now() + hoursLeft * 3600e3).toISOString(), usedPct: 100 - pct, windowMinutes: minutes });
router.setQuotaProvider(async () => ({ ok: true, pools: [
    { id: 'gemini', remainingPct: 60, fiveHour: win(60, 2, 300), weekly: win(60, 67, 10080) },
    { id: 'claude', remainingPct: 60, fiveHour: win(60, 2, 300), weekly: win(60, 67, 10080) },
    { id: 'argon', remainingPct: 60, weekly: win(60, 67, 10080) }
] }));
router.setProviderQuotaProvider(async () => ({ claudeWeb: { ok: true, fiveHour: win(50, 2.5, 300), weekly: win(50, 84, 10080) }, deepseek: null }));

const hasAccounts = router.listAgyAccounts().some((a) => a.ready);

test('TASK_PROFILES: งานโรงงานวิดีโอ/คลิปรายวัน/cron มีครบ และระดับสมเหตุผล', () => {
    const P = router.TASK_PROFILES;
    for (const id of ['video.research.news', 'video.research', 'video.script', 'video.script.repair', 'video.shorten', 'video.vector-spec', 'video.scene-art-spec', 'video.style-learn', 'video.revision', 'social.captions', 'content.topics', 'youtube.tuner', 'cron.health', 'cron.default']) {
        assert.ok(P[id], id);
        assert.ok(['low', 'medium', 'high', 'xhigh'].includes(P[id].tier), id);
        assert.ok(['code', 'analysis', 'chat'].includes(P[id].type), id);
    }
    assert.equal(P['video.script'].tier, 'high', 'บทวิดีโอต้องแม่น');
    assert.equal(P['video.shorten'].tier, 'medium', 'บทพากย์ไทยที่คนฟังจริง ไม่ใช้ระดับต่ำ');
});

test('taskCandidates: ใช้ระดับจากโปรไฟล์ · ทับด้วยตั้งค่า taskTiers · ทับชั่วคราวด้วย tier · งานไม่รู้จัก → cron.default', { skip: !hasAccounts && 'ไม่มีบัญชี agy ในเครื่องนี้' }, async () => {
    router.resetConfig();
    const s = await router.taskCandidates('video.script');
    assert.equal(s.tier, 'high');
    assert.ok(s.candidates.length > 0);
    assert.ok(s.candidates.every((c) => c.engine === 'agy' && !c.paid && !c.nativeTeam));
    assert.ok(s.candidates.every((c) => c.home), 'ผู้สมัคร agy ต้องมี HOME ของบัญชี');
    const med = await router.taskCandidates('video.shorten');
    assert.equal(med.tier, 'medium');
    // ผู้ใช้ปรับระดับงานเขียนบทเป็น สูงมาก จากตั้งค่า
    router.updateConfig({ taskTiers: { 'video.script': 'xhigh' } });
    assert.equal((await router.taskCandidates('video.script')).tier, 'xhigh');
    assert.equal((await router.taskCandidates('video.script', { tier: 'medium' })).tier, 'medium', 'tier ของผู้เรียกชนะ');
    router.resetConfig();
    const unk = await router.taskCandidates('something.new');
    assert.equal(unk.task, 'cron.default');
    // ขอ engine อื่นได้ (cron ใช้ claude-code ได้)
    const multi = await router.taskCandidates('cron.health', { engines: ['agy', 'claude-code'] });
    assert.ok(multi.candidates.some((c) => c.engine === 'claude-code'));
});

test('taskCandidates: งานระดับต่ำได้โมเดลถูกกว่าหรือเท่างานระดับสูง (ผู้สมัครอันดับแรก)', { skip: !hasAccounts && 'ไม่มีบัญชี agy' }, async () => {
    const fam = (m) => router.MODEL_FAMILIES.find((f) => f.prefix && m.startsWith(f.prefix)) || {};
    const lo = await router.taskCandidates('cron.default', { tier: 'low' });
    const hi = await router.taskCandidates('video.research.news');
    const costOf = (c) => (fam(c.model).cost || 1) * ({ low: 0.6, medium: 1, high: 1.5, xhigh: 2.2 }[c.effort] || 1);
    assert.ok(costOf(lo.candidates[0]) <= costOf(hi.candidates[0]), `${lo.candidates[0].model} vs ${hi.candidates[0].model}`);
});

test('runTaskJson: ใช้ผู้สมัครตามลำดับ · ตัวแรกล้ม → ข้ามไปตัวถัดไป · แยก JSON จาก ```json', { skip: !hasAccounts && 'ไม่มีบัญชี agy' }, async () => {
    router.clearCooldowns();
    fs.rmSync(argvLog, { force: true });
    process.env.FAKE_FAIL_HYDROGEN = '1';
    const r = await router.runTaskJson({ task: 'video.revision', prompt: 'แก้บท', timeoutMs: 5000, maxAttempts: 6 });
    delete process.env.FAKE_FAIL_HYDROGEN;
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.data.summary, 'แก้แล้ว');
    assert.doesNotMatch(r.model, /hydrogen/);
    const calls = fs.readFileSync(argvLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(calls[calls.length - 1].model, r.model);
    router.clearCooldowns();
});

test('extractFirstJsonObject: รองรับข้อความนำหน้า, fences, สตริงที่มีวงเล็บ, ไม่มี JSON', () => {
    assert.deepEqual(router.extractFirstJsonObject('นี่ครับ ```json\n{"a":"x}","b":[1,{"c":2}]}\n``` จบ'), { a: 'x}', b: [1, { c: 2 }] });
    assert.equal(router.extractFirstJsonObject('ไม่มี json'), null);
    assert.equal(router.extractFirstJsonObject('{"broken": '), null);
});

test('sanitizeConfig.taskTiers: รับเฉพาะงานที่รู้จักและระดับที่ถูกต้อง', () => {
    assert.deepEqual(router.sanitizeConfig({ taskTiers: { 'video.script': 'XHIGH', nope: 'high', 'video.shorten': 'ultra' } }).taskTiers, { 'video.script': 'xhigh' });
    assert.deepEqual(router.sanitizeConfig({ taskTiers: 'bad' }).taskTiers, {});
    const base = router.sanitizeConfig({ taskTiers: { 'cron.health': 'high' } });
    assert.deepEqual(router.sanitizeConfig({ economyMode: 'economy' }, base).taskTiers, { 'cron.health': 'high' }, 'บันทึกฟิลด์อื่นไม่ล้าง taskTiers');
});
