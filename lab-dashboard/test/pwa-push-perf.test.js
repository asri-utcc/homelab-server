'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const push = require('../push-manager');
const { createOverviewManager } = require('../overview-manager');

test('VAPID ES256 JWT signs and verifies with P-256 public key', () => {
    const vapid = push.ensureVapidKeys();
    const rawPub = Buffer.from(vapid.publicKey, 'base64url');
    assert.equal(rawPub.length, 65);
    assert.equal(rawPub[0], 0x04);

    const authHeader = push.buildVapidAuthHeader('https://fcm.googleapis.com/fcm/send/example', vapid);
    assert.match(authHeader, /^vapid t=[^,]+, k=/);
    const jwt = authHeader.match(/t=([^,]+)/)[1];
    const [h64, p64, s64] = jwt.split('.');

    const pubObj = crypto.createPublicKey({ key: { ...vapid.privateJwk, d: undefined }, format: 'jwk' });
    const ok = crypto.verify(
        'sha256',
        Buffer.from(`${h64}.${p64}`),
        { key: pubObj, dsaEncoding: 'ieee-p1363' },
        Buffer.from(s64, 'base64url')
    );
    assert.equal(ok, true);
});

test('RFC 8291 aes128gcm Web Push payload round-trip decrypts Thai UTF-8 payload', () => {
    const uaEcdh = crypto.createECDH('prime256v1');
    uaEcdh.generateKeys();
    const uaPub = uaEcdh.getPublicKey();
    const authSecret = crypto.randomBytes(16);

    const original = JSON.stringify({
        title: '✅ AI ทำงานเสร็จแล้ว',
        body: 'ทดสอบแจ้งเตือนเข้ามือถือ Android PWA',
        url: '/gemini?session=test_1',
    });

    const body = push.encryptWebPushPayload(
        Buffer.from(original, 'utf8'),
        uaPub.toString('base64url'),
        authSecret.toString('base64url')
    );

    const salt = body.subarray(0, 16);
    const rs = body.readUInt32BE(16);
    const idlen = body.readUInt8(20);
    assert.equal(rs, 4096);
    assert.equal(idlen, 65);

    const asPub = body.subarray(21, 21 + idlen);
    const enc = body.subarray(21 + idlen);
    const ct = enc.subarray(0, enc.length - 16);
    const tag = enc.subarray(enc.length - 16);

    const shared = uaEcdh.computeSecret(asPub);
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'ascii'), uaPub, asPub]);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'ascii'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'ascii'), 12));

    const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
    assert.equal(plain[plain.length - 1], 0x02);
    assert.equal(plain.subarray(0, plain.length - 1).toString('utf8'), original);
});

test('overviewManager passes lite:true to buildSummary and serves SWR cache cleanly', async () => {
    let calls = 0;
    let lastOpts = null;
    let fakeNow = 1_700_000_000_000;
    const mgr = createOverviewManager({
        now: () => fakeNow,
        stateFile: `/tmp/ov-test-${process.pid}.json`,
        videosDir: '/tmp/nonexistent-ov-videos-dir',
        buildSummary: async (opts) => {
            calls += 1;
            lastOpts = opts;
            return {
                host: { hostname: 'homelab', cpu: { pct: 12 }, mem: { pct: 45, used: 1, total: 2 } },
                services: { items: [] },
                pm2: { items: [] },
                docker: { items: [] },
                kuma: { total: 0, up: 0, down: 0 },
                energy: {},
            };
        },
    });

    const first = await mgr.getOverview();
    assert.equal(first.ok, true);
    assert.deepEqual(lastOpts, { view: 'overview', lite: true });
    assert.equal(calls, 1);

    // Within 2.5s TTL -> cache hit, 0 extra calls
    fakeNow += 1000;
    const second = await mgr.getOverview();
    assert.equal(second.generatedAt, first.generatedAt);
    assert.equal(calls, 1);

    // Past 2.5s TTL -> SWR returns stale immediately while refreshing in background
    fakeNow += 3000;
    const third = await mgr.getOverview();
    assert.equal(third.generatedAt, first.generatedAt);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(calls, 2);
});
