'use strict';
// ทดสอบโปรไฟล์ 🎯 Smart Ladder (economyMode 'smart-ladder'): ช่วงความยาก → ผู้ลงมือ/ผู้ตรวจ + สลับค่ายตาม Weekly → 5 ชม.
//   node --test test/smart-ladder.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-router-ladder-'));
process.env.AI_ROUTER_CONFIG_FILE = path.join(tmp, 'ai-router-config.json');
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(tmp, 'outcomes.jsonl');

const router = require('../ai-router');

const hasAccounts = router.listAgyAccounts().some((a) => a.ready);
const iso = (h) => new Date(Date.now() + h * 3600e3).toISOString();
// เวลารีเซ็ตตั้งให้ %เหลือ = %เวลาที่เหลือของรอบ (ใช้ตรงตามแผน) → โหมด normal ไม่ boost/ถนอม เพื่อให้ effort ตรงตามช่วง
const win = (pct, roundHours) => ({ remainingPct: pct, resetTime: iso(Math.max(0.5, (pct / 100) * roundHours)) });

function agyQuota({ g5 = 80, gwk = 85, c5 = 0, cwk = 0 } = {}) {
    return {
        ok: true,
        pools: [
            { id: 'gemini', fiveHour: win(g5, 5), weekly: win(gwk, 168) },
            { id: 'claude', fiveHour: win(c5, 5), weekly: win(cwk, 168) }
        ]
    };
}

function claudePro(f5, wk) {
    return { ok: true, plan: 'pro', fiveHour: win(f5, 5), weekly: win(wk, 168) };
}

function webQuota(pct1 = 90, pct2 = 80) {
    const mk = (id, label, pct) => ({
        id, label, ok: true, available: true, remainingPct: pct,
        fiveHour: win(pct, 5), weekly: win(pct, 168),
        models: ['auto', 'hydrogen', 'neon'].map((slug) => ({ slug }))
    });
    return { ok: true, accounts: [mk('acc1', 'Web #1', pct1), mk('acc2', 'Web #2', pct2)] };
}

function setQuotas({ agy = {}, claude = null, web = null } = {}) {
    router.clearCooldowns();
    router.setQuotaProvider(async () => agyQuota(agy));
    router.setProviderQuotaProvider(async () => ({ deepseek: null, claudeWeb: claude, geminiWeb: web }));
}

async function ladderRoute(cls) {
    const { candidates, ladder } = router.applySmartLadder(cls, await router.buildCandidates(cls, {}));
    const review = await router.planSoloReview(cls, candidates, {}, 'chat', {});
    return { candidates, ladder, review, chosen: candidates[0] };
}

test.beforeEach(() => {
    router.resetConfig();
    router.updateConfig(router.getRouterUiMeta().presets['smart-ladder']);
});

test.after(() => {
    router.setQuotaProvider(null);
    router.setProviderQuotaProvider(null);
});

test('preset: smart-ladder ถูกบันทึก/validate และมีในเมนูโหมด', () => {
    const cfg = router.getConfig();
    assert.equal(cfg.economyMode, 'smart-ladder');
    assert.equal(cfg.soloReviewMinComplexity, 40);
    assert.equal(cfg.crossTeamMinComplexity, 85);
    assert.equal(cfg.crossTeamMinSubtasks, 3);
    assert.equal(cfg.executorStepDown, false);
    assert.ok(router.getRouterUiMeta().economyModes.some((m) => m.id === 'smart-ladder'));
    assert.deepEqual([0, 29, 30, 64, 65, 84, 85, 100].map((c) => router.ladderBand(c).id),
        ['light', 'light', 'mid', 'mid', 'high', 'high', 'top', 'top']);
});

test('1–29: Gemini Web มาก่อน (รวมงานโค้ด) และเลือกบัญชี Web ที่ Weekly เหลือมากกว่า', { skip: !hasAccounts }, async () => {
    setQuotas({ agy: { g5: 80, gwk: 85 }, claude: claudePro(90, 95), web: webQuota(70, 92) });
    for (const type of ['chat', 'code']) {
        const { chosen, review, ladder } = await ladderRoute({ type, tier: 'medium', complexity: 25 });
        assert.equal(ladder.band, 'light');
        assert.equal(chosen.engine, 'gemini-web', `${type} ช่วง 1–29 ต้องไป Gemini Web ก่อน`);
        assert.equal(chosen.account, 'acc2');
        assert.match(chosen.model, /hydrogen$/);
        assert.equal(review.enabled, false, 'ช่วง 1–29 รันเดี่ยว');
    }
});

test('1–29 fallback: Web ใช้ไม่ได้ → ค่ายที่ Weekly มากกว่า (Sonnet) · 5 ชม. ไม่พอ → สลับเป็น Google Workhorse (Helium)', { skip: !hasAccounts }, async () => {
    setQuotas({ agy: { g5: 80, gwk: 85 }, claude: claudePro(90, 95), web: null });
    let r = await ladderRoute({ type: 'chat', tier: 'low', complexity: 26 });
    assert.equal(r.chosen.family, 'claude-code-sonnet');
    assert.equal(r.chosen.effort, 'medium');
    assert.equal(r.ladder.camp, 'claude');
    assert.ok(r.candidates.some((c) => c.family === 'gemini-helium' || c.family === 'gemini-hydrogen'), 'Google Workhorse ต้องอยู่ในคิวสำรอง');

    setQuotas({ agy: { g5: 80, gwk: 85 }, claude: claudePro(10, 95), web: null });
    r = await ladderRoute({ type: 'chat', tier: 'low', complexity: 20 });
    assert.equal(r.chosen.family, router.resolveDynamicRoles().googleWorkhorse[0], '5 ชม. ของ Claude < 15% → สลับค่ายเป็น Google Workhorse ตัวหลัก (Helium)');
    assert.equal(r.chosen.effort, 'low');
});

test('30–64: ม้างาน (Helium)|Sonnet ทำตรงไม่ดึง Web + Neon (low/medium) ตรวจเฉพาะงานโค้ด', { skip: !hasAccounts }, async () => {
    setQuotas({ agy: { g5: 80, gwk: 90 }, claude: claudePro(90, 60), web: webQuota(95, 95) });
    let r = await ladderRoute({ type: 'code', tier: 'low', complexity: 30 });
    assert.equal(r.ladder.band, 'mid');
    assert.equal(r.chosen.family, router.resolveDynamicRoles().googleWorkhorse[0]);
    assert.equal(r.chosen.effort, 'low');
    assert.ok(!r.candidates.slice(0, 3).some((c) => c.engine === 'gemini-web'), 'ช่วง 30+ ไม่ดึง Web');
    assert.equal(r.review.enabled, true);
    assert.equal(r.review.reviewers[0].family, 'gemini-neon');
    assert.equal(r.review.reviewers[0].effort, 'low');

    r = await ladderRoute({ type: 'code', tier: 'medium', complexity: 50 });
    assert.equal(r.ladder.band, 'mid');
    assert.equal(r.chosen.family, router.resolveDynamicRoles().googleWorkhorse[0]);
    assert.equal(r.chosen.effort, 'medium');
    assert.equal(r.review.enabled, true);
    assert.equal(r.review.reviewers[0].family, 'gemini-neon');
    assert.equal(r.review.reviewers[0].effort, 'low');

    r = await ladderRoute({ type: 'code', tier: 'high', complexity: 60 });
    assert.equal(r.chosen.effort, 'high');
    assert.equal(r.review.reviewers[0].effort, 'medium');

    // บันทึกจากหน้า Dashboard หลักไม่ส่ง soloReviewMinComplexity → ช่วง Ladder ต้องไม่ขึ้นกับค่านี้
    router.updateConfig({ soloReviewMinComplexity: 65 });
    r = await ladderRoute({ type: 'code', tier: 'medium', complexity: 35 });
    assert.equal(r.review.enabled, true);

    r = await ladderRoute({ type: 'analysis', tier: 'medium', complexity: 50 });
    assert.equal(r.review.enabled, false, 'งานวิเคราะห์ไม่ต้องตรวจ');
});

test('65–84: Neon|Opus ตามโควตา + ตรวจไขว้ค่าย (high)', { skip: !hasAccounts }, async () => {
    // Google weekly มากกว่า → Neon ทำ, Opus ตรวจ
    setQuotas({ agy: { g5: 80, gwk: 90 }, claude: claudePro(90, 60) });
    let r = await ladderRoute({ type: 'code', tier: 'high', complexity: 70 });
    assert.equal(r.ladder.band, 'high');
    assert.equal(r.chosen.family, 'gemini-neon');
    assert.equal(r.chosen.effort, 'low');
    assert.match(r.review.reviewers[0].model, /^claude-code-opus-high$/);

    // Claude weekly มากกว่า → Opus (medium ที่ 80) ทำ, Neon high ตรวจ
    setQuotas({ agy: { g5: 80, gwk: 60 }, claude: claudePro(90, 95) });
    r = await ladderRoute({ type: 'code', tier: 'high', complexity: 80 });
    assert.equal(r.chosen.model, 'claude-code-opus-medium');
    assert.equal(r.review.reviewers[0].family, 'gemini-neon');
    assert.equal(r.review.reviewers[0].effort, 'high');

    // Claude 5 ชม. < 20% → กลับมาใช้ Neon แม้ weekly น้อยกว่า
    setQuotas({ agy: { g5: 80, gwk: 60 }, claude: claudePro(15, 95) });
    r = await ladderRoute({ type: 'code', tier: 'high', complexity: 80 });
    assert.equal(r.chosen.family, 'gemini-neon');
    assert.equal(r.chosen.effort, 'high');
});

test('85+: แบ่งไม่ได้ → เดี่ยว + ตรวจไขว้ xhigh · แบ่งได้ ≥3 ส่วน → เปิดทีมข้ามค่าย', { skip: !hasAccounts }, async () => {
    setQuotas({ agy: { g5: 80, gwk: 90 }, claude: claudePro(90, 60) });
    const solo = { type: 'code', tier: 'xhigh', complexity: 96, parallelizable: false, subtasks: 1 };
    let r = await ladderRoute(solo);
    assert.equal(r.ladder.band, 'top');
    assert.equal(r.chosen.model, 'gemini-4-neon-xhigh');
    assert.equal(r.review.reviewers[0].model, 'claude-code-opus-xhigh');
    assert.equal(router.planTeamPipeline(solo, r.candidates, {}, 'chat').enabled, false);

    setQuotas({ agy: { g5: 80, gwk: 50 }, claude: claudePro(90, 95) });
    r = await ladderRoute({ ...solo, complexity: 88 });
    assert.equal(r.chosen.model, 'claude-code-opus-medium');
    assert.equal(r.review.reviewers[0].model, 'gemini-4-neon-xhigh');

    setQuotas({ agy: { g5: 95, gwk: 95 }, claude: claudePro(90, 90) });
    const team = { type: 'code', tier: 'xhigh', complexity: 90, parallelizable: true, subtasks: 3 };
    r = await ladderRoute(team);
    assert.equal(router.planTeamPipeline(team, r.candidates, {}, 'chat').enabled, true);
    assert.equal(router.planTeamPipeline({ ...team, subtasks: 2 }, r.candidates, {}, 'chat').enabled, false);
});

test('โหมดอื่นไม่ถูกกระทบ: balanced ยังไม่ตรวจงานโค้ดระดับกลาง', { skip: !hasAccounts }, async () => {
    router.resetConfig();
    setQuotas({ agy: { g5: 80, gwk: 90 }, claude: claudePro(90, 60) });
    const cls = { type: 'code', tier: 'medium', complexity: 50 };
    const cands = await router.buildCandidates(cls, {});
    assert.equal((await router.planSoloReview(cls, cands, {}, 'chat', {})).enabled, false);
});
