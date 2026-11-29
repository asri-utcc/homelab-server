'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
process.env.GATEWAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-test-'));
const catalog = require('../lib/catalog');
const engines = require('../lib/engines');
const store = require('../lib/store');
const { isPrivateIp, inCidr, anthropicToOpenAI } = require('../server');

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
