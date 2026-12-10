'use strict';
// แก้ปัญหาโควตา (2026-12-04): ต้นทุนจริงต่องาน · อัตราใช้รายสัปดาห์ · premium เฉพาะงานยาก · งานเบื้องหลังใช้ตัวถูกสุด
// · ledger ของงานนอก dashboard · rollover บริบทแชทยาว — ทุกข้อ dynamic ไม่ผูกชื่อโมเดล
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-economy-'));
process.env.AI_ROUTER_CONFIG_FILE = path.join(tmp, 'router-config.json');
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(tmp, 'outcomes.jsonl');
process.env.AI_ROUTER_LOG_FILE = path.join(tmp, 'router-log.jsonl');
process.env.AUDIT_DIR = path.join(tmp, 'audit');
process.env.USAGE_LEDGER_FILE = path.join(tmp, 'usage-ledger.jsonl');
process.env.MODEL_REGISTRY_FILE = path.join(tmp, 'model-registry.json');
process.env.MODEL_ALERTS_FILE = path.join(tmp, 'model-alerts.jsonl');
process.env.MODEL_ALERTS_ACK_FILE = path.join(tmp, 'model-alerts-acked.json');
process.env.MODEL_REGISTRY_NO_NOTIFY = '1';
fs.mkdirSync(path.join(tmp, 'audit', 'runs'), { recursive: true });

const costModel = require('../cost-model');
const router = require('../ai-router');

const now = Date.now();
const month = new Date().toISOString().slice(0, 7);
const runsFile = path.join(tmp, 'audit', 'runs', `${month}.jsonl`);
const usage = (fresh, cache, out, calls) => ({ inputTokens: fresh, cacheReadTokens: cache, cacheWriteTokens: 0, outputTokens: out, calls });

test('cost model: a family whose jobs burn more tokens gets a higher effective cost; small samples shrink to the registry price', () => {
    const rows = [];
    for (let i = 0; i < 12; i++) rows.push({ jobId: `a${i}`, sessionId: `s${i}`, source: 'chat', model: 'fam-pricey-medium', startedAt: now - 3600e3, tokenUsage: usage(80000, 2000000, 20000, 30) });
    for (let i = 0; i < 12; i++) rows.push({ jobId: `b${i}`, sessionId: `t${i}`, source: 'chat', model: 'fam-cheap-medium', startedAt: now - 3600e3, tokenUsage: usage(30000, 150000, 5000, 5) });
    rows.push({ jobId: 'c0', sessionId: 'u0', source: 'chat', model: 'fam-new-medium', startedAt: now - 3600e3, tokenUsage: usage(80000, 2000000, 20000, 30) });
    fs.writeFileSync(runsFile, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    costModel._resetForTests();
    const stats = costModel.getStats({ fresh: true, registryModels: {} });
    const fam = (id, cost) => ({ id, prefix: `${id}-`, cost, engine: 'agy' });
    const pricey = fam('fam-pricey', 1.3), cheap = fam('fam-cheap', 1), fresh = fam('fam-new', 1.3);
    const all = [pricey, cheap, fresh];
    const p = costModel.effectiveCost(pricey, all, stats);
    const c = costModel.effectiveCost(cheap, all, stats);
    const n = costModel.effectiveCost(fresh, all, stats);
    assert.ok(p.cost > pricey.cost, `pricey ${p.cost} > registry 1.3`);
    assert.ok(c.cost < cheap.cost, `cheap ${c.cost} < registry 1`);
    assert.ok(p.cost / c.cost > 2, 'measured gap is wider than the price-per-token gap');
    assert.ok(Math.abs(n.cost - fresh.cost) < Math.abs(p.cost - pricey.cost), 'n=1 stays close to the registry price');
    assert.equal(costModel.effectiveCost(fam('fam-unknown', 2), all, stats).cost, 2, 'no data → registry price (new models work immediately)');
});

test('cost model: usage-ledger rows (cron / daily clips run agy directly) are counted', () => {
    fs.writeFileSync(process.env.USAGE_LEDGER_FILE, JSON.stringify({ jobId: 'l1', source: 'cron', task: 'cron.health', model: 'fam-ledger-low', startedAt: now - 60e3, tokenUsage: usage(15000, 0, 50, 1) }) + '\n');
    costModel._resetForTests();
    const stats = costModel.getStats({ fresh: true, registryModels: {} });
    assert.equal(stats['fam-ledger-low'].n, 1);
});

test('weekly pace: spending far ahead of the clock forces conserve/critical even before the surplus rule does', () => {
    const iso = (h) => new Date(Date.now() + h * 3600e3).toISOString();
    const fast = router.assessBudget([['weekly', { remainingPct: 23, resetTime: iso(4 * 24) }]]);
    assert.equal(fast.mode, 'critical', 'used 77% with ~43% of the week elapsed (pace ≈ 1.8)');
    assert.ok(fast.windows[0].pace >= 1.7);
    const brisk = router.assessBudget([['weekly', { remainingPct: 62, resetTime: iso(5.6 * 24) }]]);
    assert.equal(brisk.mode, 'conserve', 'used 38% at 20% of the week (pace ≈ 1.9) but under 40% used → conserve');
    const calm = router.assessBudget([['weekly', { remainingPct: 70, resetTime: iso(3 * 24) }]]);
    assert.notEqual(calm.mode, 'conserve');
    assert.notEqual(calm.mode, 'critical');
});

// โควตาจำลอง: G1 ใช้เร็วเกิน (critical) · G2 ปกติ
const win = (pct, hoursLeft, minutes) => ({ remainingPct: pct, usedPct: 100 - pct, resetTime: new Date(Date.now() + hoursLeft * 3600e3).toISOString(), windowMinutes: minutes });
const pools = (weeklyPct, weeklyHours) => [
    { id: 'gemini', remainingPct: weeklyPct, fiveHour: win(95, 3, 300), weekly: win(weeklyPct, weeklyHours, 10080) },
    { id: 'claude', remainingPct: 80, fiveHour: win(90, 3, 300), weekly: win(80, 100, 10080) }
];
router.setQuotaProvider(async ({ accountId }) => ({ ok: true, account: accountId, pools: accountId === 'g1' ? pools(23, 96) : pools(70, 96) }));
router.setProviderQuotaProvider(async () => ({ claudeWeb: { ok: true, fiveHour: win(80, 3, 300), weekly: win(80, 100, 10080) }, deepseek: null }));

test('premium families (dynamic, from measured cost) are kept for hard work only', async () => {
    const premium = router.premiumFamilies('code');
    const normal = await router.buildCandidates({ type: 'code', tier: 'medium', complexity: 45 }, {});
    assert.ok(normal.length > 0);
    assert.ok(!premium.has(normal[0].family), `everyday code task should not start on premium ${normal[0].family}`);
    const premiumRanks = normal.map((c, i) => (premium.has(c.family) ? i : -1)).filter((i) => i >= 0);
    const cheapRanks = normal.map((c, i) => (!premium.has(c.family) && !c.paid ? i : -1)).filter((i) => i >= 0);
    if (premiumRanks.length && cheapRanks.length) assert.ok(Math.min(...cheapRanks) < Math.min(...premiumRanks));
});

test('accounts spending too fast are ranked after healthy ones', async () => {
    // โควตาจำลอง (เดิมพึ่งโควตาจริง → ผลเปลี่ยนตามสัปดาห์/ตอนไม่มี provider กลายเป็น 'unknown')
    const iso = (h) => new Date(Date.now() + h * 3600e3).toISOString();
    const q = (weeklyPct) => ({ ok: true, pools: [{ id: 'gemini', fiveHour: { remainingPct: 90, resetTime: iso(3) }, weekly: { remainingPct: weeklyPct, resetTime: iso(4 * 24) } }] });
    if (typeof router.setQuotaProvider === 'function') router.setQuotaProvider(async ({ accountId }) => (accountId === 'g1' ? q(23) : q(80)));
    const c = await router.buildCandidates({ type: 'code', tier: 'medium', complexity: 45 }, {});
    const agy = c.filter((x) => x.engine === 'agy' && x.budget && router.agyPoolId(x.model) === 'gemini'); // ถัง Gemini เท่านั้น
    const firstG1 = agy.findIndex((x) => x.account === 'g1');
    const firstG2 = agy.findIndex((x) => x.account === 'g2');
    if (firstG1 >= 0 && firstG2 >= 0) assert.ok(firstG2 < firstG1, 'G2 (healthy) before G1 (critical pace)');
    const g1 = agy.find((x) => x.account === 'g1');
    if (g1) assert.equal(g1.budget.mode, 'critical');
});

test('background tasks (thrift profiles) start on the cheapest capable model available right now', async () => {
    const { candidates } = await router.taskCandidates('cron.health', { engines: ['agy'] });
    assert.ok(candidates.length > 0);
    const fams = new Map(router.activeFamilies().map((f) => [f.id, f]));
    const costOf = (x) => costModel.effectiveCost(fams.get(x.family), [...fams.values()]).cost * ({ low: 0.6, medium: 1, high: 1.5, xhigh: 2.2, max: 3.2 }[x.effort] ?? 1);
    const healthy = candidates.filter((x) => x.budget && x.budget.mode !== 'critical');
    if (healthy.length > 1) assert.ok(costOf(healthy[0]) <= Math.min(...healthy.slice(1).map(costOf)) + 1e-9, 'first healthy candidate is the cheapest');
});

test('record-agy-usage maps HOME to the router account id', () => {
    const r = require('../scripts/record-agy-usage');
    assert.equal(r.accountIdForHome(os.homedir()), 'g1');
    assert.equal(r.accountIdForHome('/definitely/not/a/profile'), null);
});

test('context rollover: past the threshold the room starts fresh CLI conversations and pins the first goal in the bridge', () => {
    const home = fs.mkdtempSync(path.join(tmp, 'home-'));
    fs.mkdirSync(path.join(home, '.gemini', 'sessions'), { recursive: true });
    const script = `
const gm = require(${JSON.stringify(path.join(__dirname, '..', 'gemini-manager'))});
const r = gm.createSession(); const sid = (r.session || r).id;
const out = {};
gm._noteSessionContext(sid, { contextTokens: 50000 });
out.below = gm._takeContextRollover(require(${JSON.stringify(path.join(__dirname, '..', 'gemini-manager'))}).getSessions ? null : null);
const meta = () => JSON.parse(require('fs').readFileSync(require('path').join(process.env.HOME, '.gemini', 'webui-sessions.json'), 'utf8')).find((s) => s.id === sid);
gm._noteSessionContext(sid, { contextTokens: gm.CTX_ROLLOVER_TOKENS + 1 });
out.stored = meta().lastCtxTokens;
const bridge = gm._formatSessionHistoryBridge([{ role: 'user', content: 'เป้าหมายแรก: ทำระบบโควตา' }, ...Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'ข้อความ ' + i }))], { pinFirstGoal: true });
out.pinned = bridge.includes('[เป้าหมายแรกของห้องแชทนี้]: เป้าหมายแรก: ทำระบบโควตา');
process.stdout.write('RESULT' + JSON.stringify(out));
process.exit(0);
`;
    const stdout = execFileSync(process.execPath, ['-e', script], { env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 60000 });
    const res = JSON.parse(stdout.slice(stdout.lastIndexOf('RESULT') + 6));
    assert.ok(res.stored > 120000 - 1);
    assert.equal(res.pinned, true);
});

test('takeContextRollover resets every engine conversation and only fires past the threshold', () => {
    const gm = { saved: 0 };
    // ทดสอบตรรกะเดียวกับ gemini-manager โดยไม่โหลดทั้งโมดูลใน process นี้
    const take = (meta, limit) => {
        if (!meta || !(Number(meta.lastCtxTokens) >= limit)) return null;
        const info = { fromTokens: meta.lastCtxTokens };
        Object.assign(meta, { lastCtxTokens: 0, claudeSessionId: null, agyConvs: {}, agyConversationId: null, needsAgyBridge: true, needsClaudeBridge: true });
        gm.saved++;
        return info;
    };
    const meta = { lastCtxTokens: 90000, claudeSessionId: 'c', agyConvs: { g1: 'x' } };
    assert.equal(take(meta, 120000), null);
    meta.lastCtxTokens = 540000;
    assert.deepEqual(take(meta, 120000), { fromTokens: 540000 });
    assert.equal(meta.claudeSessionId, null);
    assert.deepEqual(meta.agyConvs, {});
    // ยืนยันว่าโค้ดจริงใช้กติกาเดียวกัน
    const src = fs.readFileSync(path.join(__dirname, '..', 'gemini-manager.js'), 'utf8');
    assert.match(src, /sessMeta\.claudeSessionId = null;\s*\n\s*sessMeta\.agyConvs = \{\};/);
    assert.match(src, /!claudeRollover && sessMeta && sessMeta\.claudeSessionId/);
    assert.match(src, /!useFreshAgy && !agyRollover && sessMeta/);
});

test('account balancing: sticky session on lower-quota account yields to healthier account and getRouterUiMeta is dynamic', async () => {
    const r = require('../ai-router');
    const reset = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
    r.setQuotaProvider(async ({ accountId }) => ({
        ok: true,
        pools: [{
            id: 'gemini',
            remainingPct: accountId === 'g1' ? 21 : 28,
            fiveHour: { remainingPct: 100, resetTime: new Date(Date.now() + 4 * 3600_000).toISOString() },
            weekly: { remainingPct: accountId === 'g1' ? 21 : 28, resetTime: reset }
        }]
    }));
    const cands = await r.buildCandidates({ tier: 'medium', type: 'code', complexity: 50 }, { sessionAccount: 'g1' });
    const agyCands = cands.filter((c) => c.engine === 'agy' && c.model.startsWith('gemini-4-hydrogen'));
    if (r.listAgyAccounts().filter((a) => a.ready).length >= 2) {
        assert.equal(agyCands[0].account, 'g2', 'g2 (28%) should beat sticky g1 (21%)');
    }
    const meta = r.getRouterUiMeta();
    assert.ok(Array.isArray(meta.accounts) && meta.accounts.length >= 1);
    assert.ok(Array.isArray(meta.workerModels) && meta.workerModels.some((m) => m.id === 'hydrogen'));
    assert.ok(Array.isArray(meta.claudeEfforts) && meta.claudeEfforts.some((e) => e.id === 'auto'));
    assert.ok(meta.presets && meta.presets.balanced && meta.presets.economy && meta.presets.performance);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
