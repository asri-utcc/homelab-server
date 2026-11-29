'use strict';
// effort ของ Claude Code (Sub): แยก id → --effort, router เลือกตามระดับงาน, บังคับด้วยแท็ก/ตั้งค่า, ทีมข้ามค่ายส่ง --effort จริง
// ไม่เรียก AI ไม่ใช้โควตา:  node --test test/claude-code-effort.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// claude ปลอม: เขียน argv ลงไฟล์ แล้วตอบ stream-json แบบมี result (ต้องตั้ง CLAUDE_BIN ก่อน require)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-claude-'));
const argvFile = path.join(tmp, 'argv.txt');
const fake = path.join(tmp, 'claude');
fs.writeFileSync(fake, `#!/bin/bash
printf '%s\\n' "$@" > "${argvFile}"
echo '{"type":"result","result":"ok","is_error":false}'
`, { mode: 0o755 });
process.env.CLAUDE_BIN = fake;
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(tmp, 'outcomes.jsonl');
process.env.AI_ROUTER_CONFIG_FILE = path.join(tmp, 'router-config.json'); // ไม่แตะค่าจริง
const router = require('../ai-router');
const ct = require('../cross-team-orchestrator');

const abortCtx = { aborted: false, register() {}, unregister() {}, registerHandle() {}, unregisterHandle() {} };
const runClaude = async (candidate) => {
    try { fs.unlinkSync(argvFile); } catch (_) {}
    const r = await ct.runWithFailover([candidate], {
        stageName: 'architect', prompt: 'p', cwd: tmp, readOnly: true, mode: 'chat', timeoutMs: 5000, idleMs: 5000,
        rolePrefix: 'r', decision: {}, originalPrompt: 'p', onThoughtEvent() {}, abortCtx, claimedBrains: new Set()
    });
    return { r, argv: fs.readFileSync(argvFile, 'utf8').split('\n').filter(Boolean) };
};
const flagValue = (argv, flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };

test('parseClaudeCodeModel: แยกรุ่นกับ effort และคง id เดิมที่ไม่มี effort', () => {
    assert.deepEqual(router.parseClaudeCodeModel('claude-code-opus'), { base: 'claude-code-opus', cli: 'opus', effort: null });
    assert.deepEqual(router.parseClaudeCodeModel('claude-code-opus-high'), { base: 'claude-code-opus', cli: 'opus', effort: 'high' });
    assert.deepEqual(router.parseClaudeCodeModel('claude-code-sonnet-xhigh'), { base: 'claude-code-sonnet', cli: 'sonnet', effort: 'xhigh' });
    assert.deepEqual(router.parseClaudeCodeModel('claude-code-haiku-max'), { base: 'claude-code-haiku', cli: 'haiku', effort: 'max' });
    assert.equal(router.parseClaudeCodeModel('claude-code-').cli, null);
});

test('แคตตาล็อก: ทุกรุ่น Claude Code มี effort ให้เลือก และ label บอก effort', () => {
    for (const id of ['opus', 'sonnet', 'haiku']) {
        const fam = router.MODEL_FAMILIES.find((f) => f.id === `claude-code-${id}`);
        assert.ok(fam, id);
        assert.deepEqual(fam.variants, ['low', 'medium', 'high', 'xhigh']);
        assert.equal(fam.prefix, `claude-code-${id}-`);
    }
    assert.equal(router.modelLabel('claude-code-opus-high'), 'Claude Code · Opus (High)');
    assert.equal(router.modelLabel('claude-code-sonnet-max'), 'Claude Code · Sonnet (Max)');
    assert.equal(router.modelLabel('claude-code-haiku'), 'Claude Code · Haiku');
    assert.deepEqual(router.CLAUDE_CODE_EFFORTS, ['low', 'medium', 'high', 'xhigh', 'max']);
});

test('applyClaudeEffort: เปลี่ยนเฉพาะ Claude Code ไม่แตะ agy/deepseek', () => {
    const cands = [
        { engine: 'claude-code', family: 'claude-code-opus', model: 'claude-code-opus-medium', effort: 'medium' },
        { engine: 'agy', family: 'gemini-neon', model: 'gemini-4-neon-high', effort: 'high' },
        { engine: 'deepseek', model: 'deepseek-v4-pro', paid: true }
    ];
    const out = router.applyClaudeEffort(cands, 'max');
    assert.equal(out[0].model, 'claude-code-opus-max');
    assert.equal(out[0].effort, 'max');
    assert.equal(out[0].label, 'Claude Code · Opus (Max)');
    assert.deepEqual(out[1], cands[1]);
    assert.deepEqual(out[2], cands[2]);
    assert.equal(router.applyClaudeEffort(cands, 'bogus'), cands);
    assert.equal(router.applyClaudeEffort(cands, null), cands);
});

test('config claudeCodeEffort: ค่าเริ่มต้น auto, รับเฉพาะค่าที่ถูกต้อง', () => {
    assert.equal(router.DEFAULT_CONFIG.claudeCodeEffort, 'auto');
    assert.equal(router.sanitizeConfig({}).claudeCodeEffort, 'auto');
    assert.equal(router.sanitizeConfig({ claudeCodeEffort: 'MAX' }).claudeCodeEffort, 'max');
    assert.equal(router.sanitizeConfig({ claudeCodeEffort: 'ultra' }).claudeCodeEffort, 'auto');
    // ค่าเดิมไม่หายเมื่อบันทึกเฉพาะฟิลด์อื่น
    const base = router.sanitizeConfig({ claudeCodeEffort: 'high' });
    assert.equal(router.sanitizeConfig({ crossTeamMaxWorkers: 2 }, base).claudeCodeEffort, 'high');
});

test('ทีมข้ามค่าย: Claude Code ได้ --effort จาก id โมเดล', async () => {
    const { r, argv } = await runClaude({ model: 'claude-code-opus-xhigh', engine: 'claude-code', account: 'claude-pro', label: 'Opus', accountLabel: 'Claude Pro' });
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200));
    assert.equal(flagValue(argv, '--model'), 'opus');
    assert.equal(flagValue(argv, '--effort'), 'xhigh');
});

test('ทีมข้ามค่าย: ไม่มี effort ใน id → ใช้ candidate.effort ที่สมองกลางคำนวณ', async () => {
    const { argv } = await runClaude({ model: 'claude-code-sonnet', effort: 'high', engine: 'claude-code', account: 'claude-pro', label: 'S', accountLabel: 'Claude Pro' });
    assert.equal(flagValue(argv, '--model'), 'sonnet');
    assert.equal(flagValue(argv, '--effort'), 'high');
});

test('ทีมข้ามค่าย: id เดิมที่ไม่มี effort ไม่ส่ง --effort (ใช้ค่าเริ่มต้นของ CLI)', async () => {
    const { argv } = await runClaude({ model: 'claude-code-haiku', engine: 'claude-code', account: 'claude-pro', label: 'H', accountLabel: 'Claude Pro' });
    assert.equal(flagValue(argv, '--model'), 'haiku');
    assert.equal(argv.includes('--effort'), false);
});

test('ทีมข้ามค่าย: effort ใน id ชนะ candidate.effort (ผู้ใช้บังคับด้วยแท็ก/ตั้งค่า)', async () => {
    const { argv } = await runClaude({ model: 'claude-code-opus-max', effort: 'low', engine: 'claude-code', account: 'claude-pro', label: 'O', accountLabel: 'Claude Pro' });
    assert.equal(flagValue(argv, '--effort'), 'max');
});

test('router เลือก effort เองได้แค่ 4 ขั้น (max ต้องให้ผู้ใช้เลือกเท่านั้น)', () => {
    for (const f of router.MODEL_FAMILIES.filter((x) => x.engine === 'claude-code')) {
        assert.ok(!f.variants.includes('max'));
    }
});

// พรอมต์ขึ้นต้น "ok" = ทางลัดทักทาย (ไม่เรียกตัวคัดงาน/ไม่ใช้โควตา) แท็กต่อท้ายยังทำงานตามปกติ
// โควตา Claude Pro จำลอง: เหลือ 50% และผ่านไปครึ่งรอบ → โหมดงบ normal (ไม่ขยับ effort)
const win = (pct, hoursLeft, minutes) => ({ remainingPct: pct, resetTime: new Date(Date.now() + hoursLeft * 3600e3).toISOString(), usedPct: 100 - pct, windowMinutes: minutes });
router.setQuotaProvider(async () => ({ ok: false, error: 'stub' })); // ไม่ยิง agy จริง
router.setProviderQuotaProvider(async () => ({ claudeWeb: { ok: true, fiveHour: win(50, 2.5, 300), weekly: win(50, 84, 10080) }, deepseek: null }));
const claudeCands = (d) => (d.candidates || []).filter((c) => c.engine === 'claude-code');

test('routeTask: ระดับงานกำหนด effort ของ Claude Code (ต่ำ→low … สูงมาก→xhigh)', async () => {
    const want = { '#ต่ำ': 'low', '#กลาง': 'medium', '#สูง': 'high', '#สูงมาก': 'xhigh' };
    for (const [tag, effort] of Object.entries(want)) {
        const cands = claudeCands(await router.routeTask({ prompt: `ok ${tag}`, source: 'chat' }));
        assert.ok(cands.length >= 3, `${tag}: ต้องมี Claude Code ครบ 3 รุ่น`);
        for (const c of cands) {
            assert.equal(c.effort, effort, `${tag} ${c.model}`);
            assert.ok(c.model.endsWith(`-${effort}`), c.model);
        }
    }
});

test('routeTask: แท็ก #effort-xxx บังคับ effort ทุก Claude Code candidate และบันทึกใน overrides', async () => {
    const d = await router.routeTask({ prompt: 'ok #effort-max #ต่ำ', source: 'chat' });
    assert.equal(d.overrides.claudeEffort, 'max');
    assert.equal(d.overrides.tier, 'low');   // แท็กระดับงานยังทำงานแยกกัน
    for (const c of claudeCands(d)) assert.ok(c.model.endsWith('-max') && c.effort === 'max', c.model);
    const th = await router.routeTask({ prompt: 'ok #เอฟฟอร์ด-สูงสุด', source: 'chat' });
    assert.equal(th.overrides.claudeEffort, 'max');
    const mid = await router.routeTask({ prompt: 'ok #effort:medium #สูงมาก', source: 'chat' });
    for (const c of claudeCands(mid)) assert.equal(c.effort, 'medium');
});

test('routeTask: ตั้งค่า claudeCodeEffort บังคับ effort เมื่อไม่ใช่ auto (และแท็กชนะค่าตั้งค่า)', async () => {
    fs.writeFileSync(process.env.AI_ROUTER_CONFIG_FILE, JSON.stringify({ claudeCodeEffort: 'high' }));
    try {
        const d = await router.routeTask({ prompt: 'ok #ต่ำ', source: 'chat' });
        assert.equal(d.overrides.claudeEffort, 'high');
        for (const c of claudeCands(d)) assert.equal(c.effort, 'high');
        const tagWins = await router.routeTask({ prompt: 'ok #effort-low #ต่ำ', source: 'chat' });
        for (const c of claudeCands(tagWins)) assert.equal(c.effort, 'low');
    } finally {
        fs.rmSync(process.env.AI_ROUTER_CONFIG_FILE, { force: true });
    }
});

test('routeTask: ไม่ตั้งอะไรเลย (auto) → ไม่มี claudeEffort ใน overrides', async () => {
    const d = await router.routeTask({ prompt: 'ok #กลาง', source: 'chat' });
    assert.equal(d.overrides.claudeEffort, undefined);
});
