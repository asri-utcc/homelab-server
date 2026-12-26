'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
process.env.GATEWAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-test-'));
process.env.GATEWAY_DASHBOARD_URL = 'http://127.0.0.1:1';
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
    const k = { models: ['auto', 'gemini-hydrogen'], allowPaid: false };
    assert.ok(catalog.keyAllows(k, 'auto'));
    assert.ok(catalog.keyAllows(k, 'gemini-hydrogen'));
    assert.ok(!catalog.keyAllows(k, 'gemini-neon'));
    assert.deepStrictEqual([...catalog.autoPoolFor(k)], ['gemini-hydrogen']);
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
    const r = catalog.expandTarget('gemini-hydrogen', catalog.MODELS['gemini-hydrogen'].targets[0], { quota, reservePct: 30, maxEffort: 'medium', minBalanceUsd: 1 });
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
        baseModels: catalog.BASE_MODELS, baseInfo: {}, baseCheapOrder: ['gemini-hydrogen:low', 'deepseek-flash'],
        registry: regOf([
            entry('gemini-4-hydrogen-low', 'gemini-hydrogen', 'agy'), entry('gemini-4-hydrogen-high', 'gemini-hydrogen', 'agy'),
            entry('gemini-5-xenon-low', 'gemini-xenon', 'agy', 'active', { name: 'Gemini 5 Xenon (Low)', suggested: { pool: 'gemini', cost: 0.5, q: { code: 95, analysis: 90, chat: 90 } } }),
            entry('gemini-5-xenon-medium', 'gemini-xenon', 'agy'),
            entry('gemini-3.8-flash-low', 'gemini-flash', 'agy', 'missing'),
            entry('gemini-pro-orchestrator', 'gemini-pro-orchestrator', 'agy'),
            entry('gemini-new-pending-low', 'gemini-newbie', 'agy', 'pending'),
            entry('deepseek-flash', 'deepseek', 'deepseek', 'active', { accounts: [], suggested: { pool: 'deepseek', cost: 0.08 } })
        ])
    });
    assert.ok(b.models['gemini-hydrogen'] && b.models['gemini-xenon']);
    assert.deepStrictEqual(b.models['gemini-xenon'].targets[0].efforts, ['low', 'medium']);
    assert.strictEqual(b.models['gemini-xenon'].targets[0].variants.low, 'gemini-5-xenon-low');
    assert.ok(b.models['gemini-xenon'].discovered);
    assert.ok(b.offline['gemini-flash'] && !b.models['gemini-flash']);
    assert.ok(!b.models['gemini-pro-orchestrator'] && !b.offline['gemini-pro-orchestrator']);
    assert.strictEqual(b.inventory.find((x) => x.id === 'gemini-pro-orchestrator').reason, 'non-chat');
    assert.strictEqual(b.inventory.find((x) => x.id === 'gemini-newbie').reason, 'pending');
    assert.ok(!b.models['gemini-newbie']);
    // auto-cheap: ตัดรุ่นที่หาย เติมรุ่นใหม่ที่ถูก (cost ≤ 1) ก่อนตัวจ่ายเงิน
    assert.deepStrictEqual(b.cheapOrder, ['gemini-hydrogen:low', 'gemini-xenon:low', 'deepseek-flash']);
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
    const readyAccs = catalog.listAgyAccounts().filter((a) => a.ready);
    const targetAcc = readyAccs.length ? readyAccs[readyAccs.length - 1].id : 'g1';
    const reg = regOf([
        entry('gemini-4-neon-low', 'gemini-neon', 'agy', 'active', { accounts: [targetAcc] }),
        entry('gemini-3.8-flash-low', 'gemini-flash', 'agy', 'missing')
    ]);
    catalog.rebuildModels({ silent: true }); // เริ่มจากแม่แบบ
    const built = registryLib.buildModels({ baseModels: catalog.BASE_MODELS, baseInfo: {}, registry: reg });
    const t = built.models['gemini-neon'].targets[0];
    const quota = { agy: Object.fromEntries(readyAccs.map((a) => [a.id, { ok: true, pools: { gemini: 90 } }])), claudePro: 50, deepseekUsd: 5 };
    const r = catalog.expandTarget('gemini-neon', t, { quota, reservePct: 0, maxEffort: 'low', minBalanceUsd: 1 });
    if (readyAccs.length) {
        assert.strictEqual(r.usable.length, 1);
        assert.strictEqual(r.usable[0].account, targetAcc);
        assert.strictEqual(r.usable[0].model, 'gemini-4-neon-low');
    }
    // key ที่ระบุเฉพาะรุ่น ห้ามขยาย auto ไปทุกรุ่นเมื่อรุ่นนั้นออฟไลน์ และรุ่น missing ถูกซ่อนจาก catalog ปกติ
    const savedFlash = catalog.MODELS['gemini-flash'];
    delete catalog.MODELS['gemini-flash'];
    catalog.OFFLINE['gemini-flash'] = { label: 'x', paid: false, targets: [], reason: 'missing', reasonText: 'x' };
    try {
        const k = { models: ['auto', 'gemini-flash'], allowPaid: false };
        assert.deepStrictEqual([...catalog.autoPoolFor(k)], []);
        assert.ok(catalog.keyAllows(k, 'gemini-flash'));
        assert.strictEqual(catalog.describeModels().find((m) => m.id === 'gemini-flash'), undefined);
        assert.ok(catalog.describeModels({ includeOffline: true }).find((m) => m.id === 'gemini-flash').offline);
    } finally { delete catalog.OFFLINE['gemini-flash']; if (savedFlash) catalog.MODELS['gemini-flash'] = savedFlash; }
});

test('selectCandidates: offline model returns 503 with alternative suggestions', async () => {
    await catalog.ensureModels();
    const savedFlash = catalog.MODELS['gemini-flash'];
    delete catalog.MODELS['gemini-flash'];
    catalog.OFFLINE['gemini-flash'] = { label: 'Gemini 3.8 Flash', paid: false, targets: [], reason: 'missing', reasonText: 'ไม่พบในระบบต้นทางแล้ว' };
    try {
        const k = { id: 'k1', models: ['*'], allowPaid: false, maxEffort: 'medium', limits: { paidThbPerMonth: 0 } };
        const sel = await selectCandidates(k, 'gemini-flash', [{ role: 'user', content: 'hi' }], false);
        assert.ok(sel.error);
        assert.strictEqual(sel.error[0], 503);
        assert.strictEqual(sel.error[2], 'model_offline');
        assert.ok(sel.error[1].includes('Try:'));
    } finally {
        delete catalog.OFFLINE['gemini-flash'];
        if (savedFlash) catalog.MODELS['gemini-flash'] = savedFlash;
    }
});


// ── v2 Dynamic & Resilience tests ───────────────────────
const health = require('../lib/health');
const upstreamsLib = require('../lib/upstreams');

test('health: circuit breaker opens on consecutive failures & quota error, tracks latency, resets cleanly', () => {
    health.reset('*');
    const candA = { engine: 'agy', model: 'gemini-4-hydrogen-low', account: 'g1', pool: 'gemini' };
    const candB = { engine: 'agy', model: 'gemini-4-hydrogen-low', account: 'g2', pool: 'gemini' };
    health.recordSuccess(candB, 120);
    health.recordSuccess(candB, 280);
    // 3 non-quota failures open target circuit
    health.recordFailure(candA, { message: 'boom' }, { failureThreshold: 3, cooldownSec: 60 });
    health.recordFailure(candA, { message: 'boom' }, { failureThreshold: 3, cooldownSec: 60 });
    assert.strictEqual(health.isAvailable(candA).allowed, true);
    health.recordFailure(candA, { message: 'boom' }, { failureThreshold: 3, cooldownSec: 60 });
    assert.strictEqual(health.isAvailable(candA).allowed, false);
    const ranked = health.filterAndRank([candA, candB]);
    assert.deepStrictEqual(ranked.ready.map((c) => c.account), ['g2']);
    assert.strictEqual(ranked.skipped.length, 1);
    // Quota error opens pool immediately on 1st failure
    health.recordFailure(candB, { message: '429 quota', quota: true }, { failureThreshold: 3, quotaCooldownSec: 120 });
    assert.strictEqual(health.isAvailable(candB).allowed, false);
    const snap = health.snapshot();
    assert.ok(snap.openCount >= 2);
    health.reset('*');
    assert.strictEqual(health.isAvailable(candA).allowed, true);
    assert.strictEqual(health.isAvailable(candB).allowed, true);
});

test('dynamic pricing: unlocked for arbitrary new models and deletion via null', () => {
    const c1 = store.setConfig({ prices: { 'or-llama-4': { in: 0.25, out: 0.75 } } });
    assert.deepStrictEqual(c1.prices['or-llama-4'], { in: 0.25, out: 0.75 });
    assert.ok(c1.prices['deepseek-flash']);
    const c2 = store.setConfig({ prices: { 'or-llama-4': null } });
    assert.strictEqual(c2.prices['or-llama-4'], undefined);
});

test('smart model resolution: aliases, raw upstream target ids, and industry name normalization', () => {
    const rAlias = catalog.resolveModelName('gpt-4o', { aliases: { 'gpt-4o': 'auto' }, smartFallback: true });
    assert.strictEqual(rAlias.id, 'auto');
    assert.strictEqual(rAlias.via, 'alias');

    const rRaw = catalog.resolveModelName('gemini-4-neon-high', { aliases: {}, smartFallback: true });
    assert.strictEqual(rRaw.id, 'gemini-neon');
    assert.strictEqual(rRaw.effort, 'high');
    assert.strictEqual(rRaw.via, 'raw-target');

    const rSmart1 = catalog.resolveModelName('claude-3-5-sonnet-20241022', { aliases: {}, smartFallback: true });
    assert.strictEqual(rSmart1.id, 'claude-sonnet');
    assert.strictEqual(rSmart1.via, 'smart-fallback');

    const rSmart2 = catalog.resolveModelName('deepseek-chat', { aliases: {}, smartFallback: true });
    assert.strictEqual(rSmart2.id, 'deepseek-flash');
});

test('anthropic conversion preserves tools, tool_choice, tool_use, tool_result and session_id', () => {
    const o = anthropicToOpenAI({
        model: 'auto',
        session_id: 'sess-42',
        tools: [{ name: 'get_weather', description: 'weather', input_schema: { type: 'object', properties: { city: { type: 'string' } } } }],
        tool_choice: { type: 'tool', name: 'get_weather' },
        messages: [
            { role: 'user', content: 'weather?' },
            { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'BKK' } }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '32C' }] }
        ]
    });
    assert.strictEqual(o.session_id, 'sess-42');
    assert.strictEqual(o.tools[0].function.name, 'get_weather');
    assert.deepStrictEqual(o.tool_choice, { type: 'function', function: { name: 'get_weather' } });
    assert.strictEqual(o.messages[1].tool_calls[0].id, 'toolu_1');
    assert.strictEqual(o.messages[2].role, 'tool');
    assert.strictEqual(o.messages[2].tool_call_id, 'toolu_1');
});

test('AGY_DENY includes wildcard *(*) to block future unknown tools', () => {
    assert.ok(engines.AGY_DENY.includes('*(*)'));
});

test('dynamic OpenAI-compat upstream: auto-discovery, OpenAI chat + streaming + tools, GET /v1/models/:id, and Anthropic tool_use', async () => {
    const http = require('http');
    const { handlePublic } = require('../server');
    health.reset('*');

    // Mock upstream OpenAI-compatible server
    const upSrv = http.createServer((req, res) => {
        if (req.url === '/v1/models' && req.method === 'GET') {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({
                object: 'list',
                data: [
                    { id: 'mock-fast', owned_by: 'mock', supports_vision: true, supports_tools: true }
                ]
            }));
        }
        if (req.url === '/v1/chat/completions' && req.method === 'POST') {
            let raw = '';
            req.on('data', (c) => { raw += c; });
            req.on('end', () => {
                const body = JSON.parse(raw || '{}');
                res.writeHead(200, { 'content-type': 'text/event-stream' });
                if (body.tools && body.tools.length) {
                    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_abc', type: 'function', function: { name: body.tools[0].function.name, arguments: '{"city":"Bangkok"}' } }] }, finish_reason: 'tool_calls' }] })}\n\n`);
                } else {
                    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { reasoning_content: 'thinking...', content: 'hello from mock' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`);
                }
                res.write('data: [DONE]\n\n');
                res.end();
            });
            return;
        }
        res.writeHead(404); res.end();
    });
    await new Promise((r) => upSrv.listen(0, '127.0.0.1', r));
    const upPort = upSrv.address().port;

    // Register dynamic upstream in store + refresh
    const up = upstreamsLib.sanitizeUpstream({
        id: 'mock-up', name: 'Mock Upstream', baseUrl: `http://127.0.0.1:${upPort}/v1`,
        enabled: true, autoDiscover: true, paid: false, prefix: 'm-', includeInAutoCheap: true
    });
    store.setConfig({ customUpstreams: [up], modelAliases: { 'my-custom-alias': 'm-mock-fast' } });
    catalog.setUpstreams([up]);
    await catalog.refreshUpstreams({ force: true });
    assert.ok(catalog.MODELS['m-mock-fast'], 'discovered model should be in catalog.MODELS');

    const { secret } = store.createKey({ name: 'up-tester', models: ['*'], allowPaid: false });
    const gwSrv = http.createServer((req, res) => handlePublic(req, res));
    await new Promise((r) => gwSrv.listen(0, '127.0.0.1', r));
    const gwPort = gwSrv.address().port;

    const reqJson = (method, p, body, headers = {}) => new Promise((resolve, reject) => {
        const data = body ? Buffer.from(JSON.stringify(body)) : null;
        const r = http.request({
            hostname: '127.0.0.1', port: gwPort, path: p, method,
            headers: { authorization: `Bearer ${secret}`, ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}), ...headers }
        }, (resp) => {
            let b = ''; resp.on('data', (c) => { b += c; });
            resp.on('end', () => resolve({ status: resp.statusCode, headers: resp.headers, json: JSON.parse(b) }));
        });
        r.on('error', reject);
        if (data) r.end(data); else r.end();
    });

    try {
        // 1. GET /v1/models/:id via alias
        const m1 = await reqJson('GET', '/v1/models/my-custom-alias');
        assert.strictEqual(m1.status, 200);
        assert.strictEqual(m1.json.id, 'm-mock-fast');
        assert.strictEqual(m1.json.function_calling, true);
        assert.strictEqual(m1.json.vision, true);

        // 2. POST /v1/chat/completions via alias → reasoning_content + text + headers
        const c1 = await reqJson('POST', '/v1/chat/completions', { model: 'my-custom-alias', messages: [{ role: 'user', content: 'hi' }] });
        assert.strictEqual(c1.status, 200);
        assert.strictEqual(c1.json.choices[0].message.content, 'hello from mock');
        assert.strictEqual(c1.json.choices[0].message.reasoning_content, 'thinking...');
        assert.strictEqual(c1.headers['x-gateway-resolved-model'], 'm-mock-fast');
        assert.ok(c1.headers['x-request-id']);

        // 3. POST /v1/messages (Anthropic) with tool calling on dynamic upstream
        const a1 = await reqJson('POST', '/v1/messages', {
            model: 'm-mock-fast',
            max_tokens: 128,
            tools: [{ name: 'get_weather', description: 'w', input_schema: { type: 'object', properties: { city: { type: 'string' } } } }],
            messages: [{ role: 'user', content: 'weather in BKK?' }]
        }, { 'x-api-key': secret });
        assert.strictEqual(a1.status, 200);
        assert.strictEqual(a1.json.stop_reason, 'tool_use');
        assert.strictEqual(a1.json.content[0].type, 'tool_use');
        assert.strictEqual(a1.json.content[0].name, 'get_weather');
        assert.deepStrictEqual(a1.json.content[0].input, { city: 'Bangkok' });
    } finally {
        store.setConfig({ customUpstreams: [], modelAliases: {} });
        catalog.setUpstreams([]);
        await new Promise((r) => gwSrv.close(r));
        await new Promise((r) => upSrv.close(r));
    }
});


test('health: HALF_OPEN probe aborted with 499/400 releases lock immediately and stale probe auto-recovers after timeout', () => {
    health.reset('*');
    const cand = { engine: 'openai-compat', upstreamId: 'gemini-web', account: 'gemini-web', model: 'gemini-web-auto', pool: 'upstream:gemini-web' };
    const t0 = 1_700_000_000_000;
    // Open circuit on both target and pool (quota error)
    health.recordFailure(cand, { message: '429 rate limit', quota: true }, { quotaCooldownSec: 60 }, t0);
    assert.strictEqual(health.isAvailable(cand, t0 + 10_000).allowed, false);

    // After cooldown expires -> HALF_OPEN
    const tHalf = t0 + 61_000;
    const st1 = health.isAvailable(cand, tHalf);
    assert.strictEqual(st1.allowed, true);
    assert.strictEqual(st1.state, 'HALF_OPEN');

    // Start probe -> concurrent caller sees probing
    health.markProbeStart(cand, 120_000, tHalf);
    const blocked = health.isAvailable(cand, tHalf + 1000);
    assert.strictEqual(blocked.allowed, false);
    assert.strictEqual(blocked.reason, 'probing');

    // Probe aborted by client (499) -> must release halfOpenProbe on both pool & target
    health.recordFailure(cand, { message: 'client aborted', status: 499 }, { quotaCooldownSec: 60 }, tHalf + 2000);
    const after499 = health.isAvailable(cand, tHalf + 2500);
    assert.strictEqual(after499.allowed, true);
    assert.strictEqual(after499.state, 'HALF_OPEN');

    // Probe gets 400 bad request -> must also release lock immediately
    health.markProbeStart(cand, 120_000, tHalf + 3000);
    assert.strictEqual(health.isAvailable(cand, tHalf + 3500).allowed, false);
    health.recordFailure(cand, { message: 'bad request', status: 400 }, { quotaCooldownSec: 60 }, tHalf + 4000);
    assert.strictEqual(health.isAvailable(cand, tHalf + 4500).allowed, true);

    // Stale guard: if a probe hangs / never reports back, auto-release after timeout
    health.markProbeStart(cand, 120_000, tHalf + 5000);
    assert.strictEqual(health.isAvailable(cand, tHalf + 60_000).allowed, false);
    const afterStale = health.isAvailable(cand, tHalf + 5000 + 121_000);
    assert.strictEqual(afterStale.allowed, true);
    assert.strictEqual(afterStale.state, 'HALF_OPEN');
    health.reset('*');
});

test('health: concurrent failures while OPEN do not escalate cooldown; escalation happens only on HALF_OPEN failure', () => {
    health.reset('*');
    const cand = { engine: 'agy', model: 'gemini-4-hydrogen-low', account: 'g1', pool: 'gemini' };
    const opts = { failureThreshold: 3, cooldownSec: 120, maxCooldownSec: 900 };
    const t0 = 1_700_000_000_000;

    // 3 failures -> CLOSED -> OPEN with 120s cooldown
    health.recordFailure(cand, { message: 'err1' }, opts, t0);
    health.recordFailure(cand, { message: 'err2' }, opts, t0 + 100);
    health.recordFailure(cand, { message: 'err3' }, opts, t0 + 200);
    const snap1 = health.snapshot(t0 + 200).circuits.find((c) => c.key === health.targetKey(cand));
    assert.strictEqual(snap1.state, 'OPEN');
    assert.strictEqual(snap1.openUntil, t0 + 200 + 120_000);

    // Concurrent in-flight failures #4, #5, #6 while still OPEN -> must NOT double cooldown or extend openUntil
    health.recordFailure(cand, { message: 'err4' }, opts, t0 + 500);
    health.recordFailure(cand, { message: 'err5' }, opts, t0 + 800);
    health.recordFailure(cand, { message: 'err6' }, opts, t0 + 1200);
    const snap2 = health.snapshot(t0 + 1200).circuits.find((c) => c.key === health.targetKey(cand));
    assert.strictEqual(snap2.state, 'OPEN');
    assert.strictEqual(snap2.errCount, 6);
    assert.strictEqual(snap2.openUntil, t0 + 200 + 120_000);

    // After 120s cooldown -> HALF_OPEN -> if probe fails, escalate once to 240s
    const tHalf = t0 + 200 + 121_000;
    assert.strictEqual(health.isAvailable(cand, tHalf).state, 'HALF_OPEN');
    health.markProbeStart(cand, 120_000, tHalf);
    health.recordFailure(cand, { message: 'probe failed' }, opts, tHalf + 1000);
    const snap3 = health.snapshot(tHalf + 1000).circuits.find((c) => c.key === health.targetKey(cand));
    assert.strictEqual(snap3.state, 'OPEN');
    assert.strictEqual(snap3.openUntil, tHalf + 1000 + 240_000);
    health.reset('*');
});
