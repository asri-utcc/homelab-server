'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-test-'));
const tmpHome = path.join(tmpRoot, 'home');
const tmpProfiles = path.join(tmpHome, '.agy-profiles');
fs.mkdirSync(path.join(tmpHome, '.gemini/antigravity-cli'), { recursive: true });
fs.writeFileSync(path.join(tmpHome, '.gemini/antigravity-cli/antigravity-oauth-token'), 'mock-g1-token');
fs.mkdirSync(path.join(tmpProfiles, 'acc2/.gemini/antigravity-cli'), { recursive: true });
fs.writeFileSync(path.join(tmpProfiles, 'acc2/.gemini/antigravity-cli/antigravity-oauth-token'), 'mock-g2-token');
process.env.GATEWAY_HOME = tmpHome;
process.env.GATEWAY_PROFILES_DIR = tmpProfiles;
process.env.GATEWAY_DATA_DIR = path.join(tmpRoot, 'data');
process.env.GATEWAY_DASHBOARD_URL = 'http://127.0.0.1:1';
delete process.env.DEEPSEEK_API_KEY;
test.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
const catalog = require('../lib/catalog');
const engines = require('../lib/engines');
const store = require('../lib/store');
const { isPrivateIp, inCidr, anthropicToOpenAI, selectCandidates } = require('../server');

test('ip helpers', () => {
    assert.ok(isPrivateIp('100.88.88.100'));
    assert.ok(isPrivateIp('172.17.0.5'));
    assert.ok(!isPrivateIp('8.8.8.8'));
    assert.ok(inCidr('10.1.2.3', '10.0.0.0/8'));
    assert.ok(!inCidr('11.1.2.3', '10.0.0.0/8'));
    assert.ok(inCidr('1.2.3.4', '1.2.3.4'));
});

test('key policy: paid models need allowPaid, auto pool respects ticks', () => {
    const k = { models: ['auto', 'gemini-flash'], allowPaid: false };
    assert.ok(catalog.keyAllows(k, 'auto'));
    assert.ok(catalog.keyAllows(k, 'gemini-flash'));
    assert.ok(!catalog.keyAllows(k, 'gemini-neon'));
    assert.deepStrictEqual([...catalog.autoPoolFor(k)], ['gemini-flash']);
    const all = { models: ['*'], allowPaid: false };
    assert.ok(!catalog.keyAllows(all, 'deepseek-flash'));
    assert.ok(catalog.keyAllows({ ...all, allowPaid: true }, 'deepseek-flash'));
    assert.ok(!catalog.autoPoolFor(all).has('deepseek-v4-pro'));
});

test('effort clamp', () => {
    const t = catalog.MODELS['gemini-neon'].targets[0];
    assert.strictEqual(catalog.clampEffort(t, 'xhigh', 'medium'), 'medium');
    assert.strictEqual(catalog.clampEffort(t, 'low', 'high'), 'low');
    assert.strictEqual(catalog.clampEffort(t, null, 'low'), 'low');
});

test('reserve blocks low pools', () => {
    const quota = { agy: { g1: { ok: true, pools: { gemini: 20 } } }, claudePro: 50, deepseekUsd: 5 };
    const r = catalog.expandTarget('gemini-flash', catalog.MODELS['gemini-flash'].targets[0], { quota, reservePct: 30, maxEffort: 'medium', minBalanceUsd: 1 });
    assert.ok(r.usable.every((u) => u.account !== 'g1'));
    assert.ok(r.blocked.some((b) => b.account === 'g1' && b.why === 'reserved'));
    const ds = catalog.expandTarget('deepseek-flash', catalog.MODELS['deepseek-flash'].targets[0], { quota: { ...quota, deepseekUsd: 0.5 }, reservePct: 30, minBalanceUsd: 1, isOwner: false });
    assert.strictEqual(ds.usable.length, 0);
});

test('message flattening + anthropic conversion', () => {
    const f = engines.flattenMessages([{ role: 'system', content: 'be brief' }, { role: 'user', content: 'hi' }]);
    assert.strictEqual(f.system, 'be brief');
    assert.strictEqual(f.transcript, 'hi');
    const o = anthropicToOpenAI({ model: 'auto', system: 'S', messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } }] }] });
    assert.strictEqual(o.messages[0].role, 'system');
    assert.strictEqual(o.messages[1].content[1].image_url.url, 'data:image/png;base64,AAA');
    assert.strictEqual(engines.extractImages(o.messages).length, 1);
});

test('store: hash-only keys, rotate, limits', () => {
    const { key, secret } = store.createKey({ name: 't', models: ['auto'], limits: { reqPerDay: 2 } });
    assert.ok(secret.startsWith('hlab_sk_'));
    const raw = store.open().prepare('SELECT * FROM keys WHERE id = ?').get(key.id);
    assert.ok(!JSON.stringify(raw).includes(secret));
    assert.strictEqual(store.findKeyBySecret(secret).id, key.id);
    const r = store.rotateKey(key.id);
    assert.strictEqual(store.findKeyBySecret(secret), null);
    assert.strictEqual(store.findKeyBySecret(r.secret).id, key.id);
    assert.strictEqual(store.getConfig().reservePct, 30);
});

test('expiry: Thai time (UTC+7)', () => {
    const p = store.parseThaiDateTime;
    assert.strictEqual(p('2026-12-31 18:30'), Date.parse('2026-12-31T18:30:00+07:00'));
    assert.strictEqual(p('2026-12-31T18:30'), Date.parse('2026-12-31T18:30:00+07:00'));
    assert.strictEqual(p('2026-12-31'), Date.parse('2026-12-31T23:59:59+07:00'));
    assert.strictEqual(p('2569-12-31 08:00'), Date.parse('2026-12-31T08:00:00+07:00')); // พ.ศ.
    assert.strictEqual(p('2026-12-31T11:30:00Z'), Date.parse('2026-12-31T11:30:00Z'));
    assert.strictEqual(p(''), null);
    assert.strictEqual(p('2026-02-31 10:00'), undefined);
    assert.strictEqual(p('tomorrow'), undefined);
    assert.strictEqual(store.toThaiIso(Date.parse('2026-12-31T11:30:00Z')), '2026-12-31T18:30:00+07:00');
    const { key } = store.createKey({ name: 'exp', expiresAt: '2026-12-31 18:30' });
    assert.strictEqual(key.expiresAtThai, '2026-12-31T18:30:00+07:00');
    assert.throws(() => store.updateKey(key.id, { expiresAt: 'bad' }), /expiresAt/);
});

test('public routes: landing on /, docs on /docs, strict security headers & zero admin leak', async () => {
    const http = require('http');
    const { handlePublic } = require('../server');
    const srv = http.createServer((req, res) => handlePublic(req, res));
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const get = (p) => new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${port}${p}`, (res) => {
            let body = '';
            res.on('data', (c) => { body += c; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        }).on('error', reject);
    });
    try {
        const home = await get('/');
        assert.strictEqual(home.status, 200);
        assert.match(home.body, /Asri Homelab/);
        assert.match(home.body, /youtube\.com\/@yaolokmayam/);
        assert.match(home.body, /facebook\.com\/1434124923126254/);
        assert.match(home.body, /href="\/docs"/);
        assert.match(home.body, /Sign in with Google/);
        assert.strictEqual(home.headers['x-frame-options'], 'DENY');
        assert.strictEqual(home.headers['x-content-type-options'], 'nosniff');
        assert.match(home.headers['content-security-policy'] || '', /frame-ancestors 'none'/);
        // Must not expose internal LAN IPs or admin route
        assert.doesNotMatch(home.body, /192\.168\.|172\.17\.|\/gateway\//);

        const docs = await get('/docs');
        assert.strictEqual(docs.status, 200);
        assert.match(docs.body, /คู่มือใช้งาน Homelab AI API/);

        const redir = await get('/docs.html');
        assert.strictEqual(redir.status, 301);
        assert.strictEqual(redir.headers.location, '/docs');

        const blockedAdminFile = await get('/index.html');
        assert.strictEqual(blockedAdminFile.status, 404);
        assert.doesNotMatch(blockedAdminFile.body, /AI Gateway.*จัดการ Key/);

        const fav = await get('/favicon.ico');
        assert.strictEqual(fav.status, 204);
    } finally {
        await new Promise((r) => srv.close(r));
    }
});

// ── dynamic model catalog (Model Registry) ──────────────
const registryLib = require('../lib/registry');
const entry = (id, family, engine, status = 'active', extra = {}) => ({ id, family, engine, status, accounts: ['g1'], suggested: { pool: 'gemini', cost: 2, q: { code: 90, analysis: 90, chat: 90 } }, name: id, ...extra });
const regOf = (list) => ({ models: Object.fromEntries(list.map((e) => [e.id, e])), customFamilies: [] });

test('registry: discovered family becomes a public model, missing family goes offline', () => {
    const b = registryLib.buildModels({
        baseModels: catalog.BASE_MODELS, baseInfo: {}, baseCheapOrder: ['gemini-flash:low', 'gemini-hydrogen:low', 'deepseek-flash'],
        registry: regOf([
            entry('gemini-4-hydrogen-low', 'gemini-hydrogen', 'agy'), entry('gemini-4-hydrogen-high', 'gemini-hydrogen', 'agy'),
            entry('gemini-4-carbon-low', 'gemini-carbon', 'agy', 'active', { name: 'Gemini 4 Carbon (Low)', suggested: { pool: 'gemini', cost: 0.5, q: { code: 95, analysis: 90, chat: 90 } } }),
            entry('gemini-4-carbon-medium', 'gemini-carbon', 'agy'),
            entry('gemini-3.8-flash-low', 'gemini-flash', 'agy', 'missing'),
            entry('gemini-pro-orchestrator', 'gemini-pro-orchestrator', 'agy'),
            entry('gemini-new-pending-low', 'gemini-newbie', 'agy', 'pending'),
            entry('deepseek-flash', 'deepseek', 'deepseek', 'active', { accounts: [], suggested: { pool: 'deepseek', cost: 0.08 } })
        ])
    });
    assert.ok(b.models['gemini-hydrogen'] && b.models['gemini-carbon']);
    assert.deepStrictEqual(b.models['gemini-carbon'].targets[0].efforts, ['low', 'medium']);
    assert.strictEqual(b.models['gemini-carbon'].targets[0].variants.low, 'gemini-4-carbon-low');
    assert.ok(b.models['gemini-carbon'].discovered);
    assert.ok(b.offline['gemini-flash'] && !b.models['gemini-flash']);
    assert.ok(!b.models['gemini-pro-orchestrator'] && !b.offline['gemini-pro-orchestrator']);
    assert.strictEqual(b.inventory.find((x) => x.id === 'gemini-pro-orchestrator').reason, 'non-chat');
    assert.strictEqual(b.inventory.find((x) => x.id === 'gemini-newbie').reason, 'pending');
    assert.ok(!b.models['gemini-newbie']);
    // auto-cheap: ตัดรุ่นที่หาย เติมรุ่นใหม่ที่ถูก (cost ≤ 1) ก่อนตัวจ่ายเงิน
    assert.deepStrictEqual(b.cheapOrder, ['gemini-hydrogen:low', 'gemini-carbon:low', 'deepseek-flash']);
});

test('registry: owner override on/off + models unknown to registry stay on base', () => {
    const reg = regOf([entry('gemini-pro-orchestrator', 'gemini-pro-orchestrator', 'agy'), entry('gemini-4-neon-low', 'gemini-neon', 'agy')]);
    const on = registryLib.buildModels({ baseModels: catalog.BASE_MODELS, baseInfo: {}, registry: reg, overrides: { 'gemini-pro-orchestrator': 'on' } });
    assert.ok(on.models['gemini-pro-orchestrator']);
    const off = registryLib.buildModels({ baseModels: catalog.BASE_MODELS, baseInfo: {}, registry: reg, overrides: { 'gemini-neon': 'off' } });
    assert.ok(!off.models['gemini-neon'] && !off.offline['gemini-neon']);
    assert.strictEqual(off.inventory.find((x) => x.id === 'gemini-neon').reason, 'admin-off');
    // claude-opus ไม่อยู่ใน registry ที่ส่งมา → ไม่บล็อก ใช้แม่แบบเดิม
    assert.ok(off.models['claude-opus'] && off.models['claude-opus'].targets.length === 2);
    const none = registryLib.buildModels({ baseModels: catalog.BASE_MODELS, baseInfo: {}, registry: null });
    assert.deepStrictEqual(Object.keys(none.models).sort(), Object.keys(catalog.BASE_MODELS).sort());
});

test('registry: claude engines merge into one public id and keep base effort list', () => {
    const b = registryLib.buildModels({
        baseModels: catalog.BASE_MODELS, baseInfo: {}, registry: regOf([
            entry('claude-sonnet-5-5-low', 'claude-sonnet', 'agy', 'active', { suggested: { pool: 'claude' } }),
            entry('claude-sonnet-5-5-high', 'claude-sonnet', 'agy', 'active', { suggested: { pool: 'claude' } }),
            entry('claude-code-sonnet', 'claude-code-sonnet', 'claude-code', 'active', { accounts: [] }),
            entry('claude-code-haiku', 'claude-code-haiku', 'claude-code', 'active', { accounts: [] }),
            entry('claude-code-haiku-xhigh', 'claude-code-haiku', 'claude-code', 'active', { accounts: [] })
        ])
    });
    assert.deepStrictEqual(b.models['claude-sonnet'].targets.map((t) => t.engine), ['agy', 'claude']);
    assert.deepStrictEqual(b.models['claude-haiku'].targets[0].efforts, ['low', 'medium', 'high']);
    assert.strictEqual(b.familyToPublic['claude-code-haiku'], 'claude-haiku');
});

test('catalog: offline model, per-account availability and key policy', () => {
    const reg = regOf([
        entry('gemini-4-neon-low', 'gemini-neon', 'agy', 'active', { accounts: ['g2'] }),
        entry('gemini-3.8-flash-low', 'gemini-flash', 'agy', 'missing')
    ]);
    catalog.rebuildModels({ silent: true }); // เริ่มจากแม่แบบ
    const built = registryLib.buildModels({ baseModels: catalog.BASE_MODELS, baseInfo: {}, registry: reg });
    const t = built.models['gemini-neon'].targets[0];
    const quota = { agy: { g1: { ok: true, pools: { gemini: 90 } }, g2: { ok: true, pools: { gemini: 90 } } }, claudePro: 50, deepseekUsd: 5 };
    const accounts = catalog.listAgyAccounts();
    assert.deepStrictEqual(accounts.map((a) => [a.id, a.ready]), [['g1', true], ['g2', true]]);
    assert.ok(accounts.every((a) => a.home.startsWith(tmpHome)));
    const r = catalog.expandTarget('gemini-neon', t, { quota, reservePct: 0, maxEffort: 'low', minBalanceUsd: 1 });
    assert.ok(r.usable.every((u) => u.account !== 'g1')); // g1 ไม่มีโมเดลนี้ตาม registry
    assert.strictEqual(r.usable.length, 1);
    assert.strictEqual(r.usable[0].account, 'g2');
    assert.strictEqual(r.usable[0].model, 'gemini-4-neon-low');
    // key ที่ระบุเฉพาะรุ่น ห้ามขยาย auto ไปทุกรุ่นเมื่อรุ่นนั้นออฟไลน์
    const savedFlash = catalog.MODELS['gemini-flash'];
    delete catalog.MODELS['gemini-flash'];
    catalog.OFFLINE['gemini-flash'] = { label: 'x', paid: false, targets: [], reasonText: 'x' };
    try {
        const k = { models: ['auto', 'gemini-flash'], allowPaid: false };
        assert.deepStrictEqual([...catalog.autoPoolFor(k)], []);
        assert.ok(catalog.keyAllows(k, 'gemini-flash'));
        assert.ok(catalog.describeModels().find((m) => m.id === 'gemini-flash').offline);
    } finally { delete catalog.OFFLINE['gemini-flash']; catalog.MODELS['gemini-flash'] = savedFlash; }
});

test('selectCandidates: offline model returns 503 with alternative suggestions', async () => {
    await catalog.ensureModels();
    const savedFlash = catalog.MODELS['gemini-flash'];
    delete catalog.MODELS['gemini-flash'];
    catalog.OFFLINE['gemini-flash'] = { label: 'Gemini 3.8 Flash', paid: false, targets: [], reasonText: 'ไม่พบในระบบต้นทางแล้ว' };
    try {
        const k = { id: 'k1', models: ['*'], allowPaid: false, maxEffort: 'medium', limits: { paidThbPerMonth: 0 } };
        const sel = await selectCandidates(k, 'gemini-flash', [{ role: 'user', content: 'hi' }], false);
        assert.ok(sel.error);
        assert.strictEqual(sel.error[0], 503);
        assert.strictEqual(sel.error[2], 'model_offline');
        assert.ok(sel.error[1].includes('Try:'));
    } finally {
        delete catalog.OFFLINE['gemini-flash'];
        catalog.MODELS['gemini-flash'] = savedFlash;
    }
});
