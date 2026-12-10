'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-router-gw-test-'));
const tmpCfg = path.join(tmp, 'router-config.json');
process.env.AI_ROUTER_CONFIG_FILE = tmpCfg;
process.env.MODEL_REGISTRY_FILE = path.join(tmp, 'model-registry.json');
process.env.MODEL_ALERTS_FILE = path.join(tmp, 'model-alerts.jsonl');
process.env.MODEL_ALERTS_ACK_FILE = path.join(tmp, 'model-alerts-acked.json');
process.env.MODEL_REGISTRY_NO_NOTIFY = '1';

const router = require('../ai-router');

const iso = (h) => new Date(Date.now() + h * 3600e3).toISOString();

function makeAgyQuota(pct = 80) {
    return {
        ok: true,
        pools: [
            { id: 'gemini', fiveHour: { remainingPct: pct, resetTime: iso(3) }, weekly: { remainingPct: pct, resetTime: iso(4 * 24) } },
            { id: 'claude', fiveHour: { remainingPct: pct, resetTime: iso(3) }, weekly: { remainingPct: pct, resetTime: iso(4 * 24) } }
        ]
    };
}

function makeGeminiWebQuota(acc1Pct = 90, acc2Pct = 90, opts = {}) {
    const mk = (id, label, pct, extra = {}) => ({
        id,
        label,
        ok: extra.ok !== undefined ? extra.ok : true,
        available: extra.available !== undefined ? extra.available : true,
        authError: Boolean(extra.authError),
        needsLogin: Boolean(extra.needsLogin),
        remainingPct: pct,
        fiveHour: { remainingPct: pct, resetTime: iso(3) },
        weekly: { remainingPct: pct, resetTime: iso(4 * 24) },
        models: [
            { slug: 'auto', id: id === 'acc1' ? 'gemini-web-auto' : `gemini-web-${id}-auto` },
            { slug: 'hydrogen', id: id === 'acc1' ? 'gemini-web-hydrogen' : `gemini-web-${id}-hydrogen` },
            { slug: 'neon', id: id === 'acc1' ? 'gemini-web-neon' : `gemini-web-${id}-neon` }
        ]
    });
    return {
        ok: true,
        accounts: [
            mk('acc1', 'Web #1', acc1Pct, opts.acc1 || {}),
            mk('acc2', 'Web #2', acc2Pct, opts.acc2 || {})
        ]
    };
}

test.beforeEach(() => {
    try { fs.unlinkSync(tmpCfg); } catch (_) {}
    router.resetConfig();
    router.clearCooldowns();
});

test.after(() => {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
});

test('Smart Split: light/medium chat & analysis tasks include gemini-web (acc1 & acc2) and pick them when healthy', async () => {
    router.setQuotaProvider(async () => makeAgyQuota(80));
    router.setProviderQuotaProvider(async () => ({
        deepseek: null,
        claudeWeb: null,
        geminiWeb: makeGeminiWebQuota(90, 90)
    }));

    const chatCands = await router.buildCandidates({ type: 'chat', tier: 'low', complexity: 25 }, {});
    const gwChat = chatCands.filter((c) => c.engine === 'gemini-web');
    assert.ok(gwChat.length >= 2, 'should include gemini-web candidates for low chat');
    assert.ok(gwChat.some((c) => c.account === 'acc1'), 'should include acc1');
    assert.ok(gwChat.some((c) => c.account === 'acc2'), 'should include acc2');
    assert.equal(chatCands[0].engine, 'gemini-web', 'healthy gemini-web should offload low chat task');

    const analysisCands = await router.buildCandidates({ type: 'analysis', tier: 'medium', complexity: 48 }, {});
    const gwAnalysis = analysisCands.filter((c) => c.engine === 'gemini-web');
    assert.ok(gwAnalysis.length >= 2, 'should include gemini-web candidates for medium analysis <= 55');
});

test('Smart Split: code tasks and heavy tasks (>55 or high/xhigh) are locked to Native Engine', async () => {
    router.setQuotaProvider(async () => makeAgyQuota(80));
    router.setProviderQuotaProvider(async () => ({
        deepseek: null,
        claudeWeb: null,
        geminiWeb: makeGeminiWebQuota(95, 95)
    }));

    const codeCands = await router.buildCandidates({ type: 'code', tier: 'low', complexity: 25 }, {});
    assert.equal(codeCands.filter((c) => c.engine === 'gemini-web').length, 0, 'code task must never use gemini-web by default');

    const highChat = await router.buildCandidates({ type: 'chat', tier: 'high', complexity: 70 }, {});
    assert.equal(highChat.filter((c) => c.engine === 'gemini-web').length, 0, 'high tier must never use gemini-web');

    const complexMed = await router.buildCandidates({ type: 'analysis', tier: 'medium', complexity: 60 }, {});
    assert.equal(complexMed.filter((c) => c.engine === 'gemini-web').length, 0, 'complexity > 55 must never use gemini-web');
});

test('Load balancing: picks the gemini-web account with higher remaining quota (acc2 vs acc1)', async () => {
    router.setQuotaProvider(async () => makeAgyQuota(75));
    router.setProviderQuotaProvider(async () => ({
        deepseek: null,
        claudeWeb: null,
        geminiWeb: makeGeminiWebQuota(35, 92)
    }));

    const cands = await router.buildCandidates({ type: 'chat', tier: 'low', complexity: 20 }, {});
    const firstGw = cands.find((c) => c.engine === 'gemini-web');
    assert.ok(firstGw, 'should have gemini-web candidate');
    assert.equal(firstGw.account, 'acc2', 'acc2 (92%) should rank ahead of acc1 (35%)');
});

test('Circuit breaker & failover: acc1 cookie failure puts only acc1 in cooldown, acc2 stays active', async () => {
    router.setQuotaProvider(async () => makeAgyQuota(75));
    router.setProviderQuotaProvider(async () => ({
        deepseek: null,
        claudeWeb: null,
        geminiWeb: makeGeminiWebQuota(90, 90)
    }));

    const errMsg = 'คุกกี้ Gemini Web [Web #1] หมดอายุหรือไม่ได้รับอนุญาต (401 Unauthorized)';
    assert.equal(router.isRetryableFailure(errMsg, '', ''), true, 'cookie expiry must be retryable for auto failover');

    const acc1Cand = { model: 'gemini-web-auto', engine: 'gemini-web', account: 'acc1' };
    router.recordFailure(acc1Cand, { errorText: errMsg });

    const cands = await router.buildCandidates({ type: 'chat', tier: 'low', complexity: 20 }, {});
    assert.equal(cands.filter((c) => c.engine === 'gemini-web' && c.account === 'acc1').length, 0, 'acc1 must be in cooldown');
    assert.ok(cands.some((c) => c.engine === 'gemini-web' && c.account === 'acc2'), 'acc2 must remain available');
    assert.equal(cands[0].account, 'acc2', 'acc2 should take over immediately');
});

test('Graceful fallback: when both gemini-web accounts have authError/needsLogin, falls back cleanly to agy', async () => {
    router.setQuotaProvider(async () => makeAgyQuota(80));
    router.setProviderQuotaProvider(async () => ({
        deepseek: null,
        claudeWeb: null,
        geminiWeb: makeGeminiWebQuota(0, 0, {
            acc1: { ok: false, available: false, authError: true, needsLogin: true },
            acc2: { ok: false, available: false, authError: true, needsLogin: true }
        })
    }));

    const cands = await router.buildCandidates({ type: 'chat', tier: 'low', complexity: 20 }, {});
    assert.equal(cands.filter((c) => c.engine === 'gemini-web').length, 0, 'expired gemini-web accounts must be skipped');
    assert.ok(cands.length > 0 && cands[0].engine === 'agy', 'must fall back to native agy engine');
});

test('Config toggle: geminiWebAutoEnabled=false disables gemini-web in auto mode completely', async () => {
    router.updateConfig({ geminiWebAutoEnabled: false });
    router.setQuotaProvider(async () => makeAgyQuota(80));
    router.setProviderQuotaProvider(async () => ({
        deepseek: null,
        claudeWeb: null,
        geminiWeb: makeGeminiWebQuota(95, 95)
    }));

    const cands = await router.buildCandidates({ type: 'chat', tier: 'low', complexity: 20 }, {});
    assert.equal(cands.filter((c) => c.engine === 'gemini-web').length, 0, 'toggle off must exclude all gemini-web candidates');
});
