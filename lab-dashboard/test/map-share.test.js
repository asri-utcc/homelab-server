'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'homelab-map-share-test-'));
process.env.HOMELAB_DATA_DIR = tmpDir;
process.env.MAP_SHARE_NO_FUNNEL = '1';
process.env.MAP_SHARE_PORT = String(18000 + Math.floor(Math.random() * 1000));

const personalDb = require('../personal-db-manager');
const share = require('../map-share-manager');

const PORT = share.SHARE_PORT;
const get = (p) => fetch(`http://127.0.0.1:${PORT}${p}`, { signal: AbortSignal.timeout(5000) });

async function run() {
    let passed = 0;
    const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };
    const now = Date.now();
    for (let i = 0; i < 10; i++) {
        personalDb.recordTelemetry({ deviceId: 'p1', lat: 6.30 + i * 0.001, lng: 101.50, ts: now - (10 - i) * 10000 });
    }
    // old point outside the trail window must never leak
    personalDb.recordTelemetry({ deviceId: 'p1', lat: 7.5, lng: 100.1, ts: now - 6 * 3600000 });
    personalDb.recordTelemetry({ deviceId: 'p1', lat: 6.311, lng: 101.50, ts: now });

    // ── link lifecycle ──
    const l = share.createLink({ hours: 2, label: 'กลับบ้าน' });
    assert.match(l.token, /^[A-Za-z0-9_-]{24}$/);
    assert.ok(l.url.startsWith('https://') && l.url.endsWith(`/share/${l.token}`));
    assert.equal(l.active, true);
    assert.ok(Math.abs(l.expires_at - (Date.now() + 2 * 3600000)) < 5000);
    ok('create link: random token, url, 2h expiry');

    assert.equal(share.createLink({ hours: 999 }).expires_at - Date.now() <= 72 * 3600000 + 1000, true);
    assert.ok(share.createLink({ hours: 0.01 }).expires_at - Date.now() >= 0.25 * 3600000 - 1000);
    ok('duration clamped to 15 min – 72 h');

    const v = share.publicView(l.token);
    assert.equal(v.ok, true);
    assert.equal(v.label, 'กลับบ้าน');
    assert.ok(v.fix && Math.abs(v.fix.lat - 6.311) < 1e-6);
    assert.ok(v.fix.speedKmh != null && v.fix.speedKmh > 5, 'speed derived from previous fix');
    assert.ok(v.trail.length >= 5);
    assert.ok(v.trail.every(([lat]) => lat < 7), 'trail must not include points older than the window');
    for (const k of ['hazards', 'pins', 'trips', 'places']) assert.equal(v[k], undefined);
    ok('public view: latest fix + short trail only');

    const noSpeed = share.createLink({ hours: 1, showSpeed: false, trailMin: 0 });
    const v2 = share.publicView(noSpeed.token);
    assert.equal(v2.fix.speedKmh, null);
    assert.equal(v2.fix.bearing, null);
    assert.deepEqual(v2.trail, []);
    ok('showSpeed=false / trail=0 hides speed and trail');

    assert.equal(share.publicView(l.token, { nowMs: l.expires_at + 1 }).ok, false);
    assert.equal(share.publicView(l.token, { nowMs: l.expires_at + 1 }).status, 'expired');
    ok('expired link refused');

    const ext = share.extendLink(l.token, { hours: 1 });
    assert.ok(ext.expires_at >= l.expires_at + 3600000 - 1000);
    ok('extend adds time');

    // ── public server ──
    const mgr = share.createMapShare({ logger: { error() {}, log() {} } });
    mgr.start();
    await new Promise((r) => setTimeout(r, 150));
    try {
        let r = await get(`/share/${l.token}`);
        assert.equal(r.status, 200);
        const html = await r.text();
        assert.ok(html.includes('/share/_/leaflet.js'));
        assert.ok(!html.includes('__NONCE__'));
        assert.match(r.headers.get('content-security-policy') || '', /nonce-/);
        assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
        r = await get(`/share/${l.token}/data`);
        const j = await r.json();
        assert.equal(j.ok, true);
        assert.ok(j.fix);
        assert.equal(share.getLink(l.token).views, 1, 'page view counted once, data polls not counted');
        ok('public server serves page + data');

        r = await get('/share/_/leaflet.js');
        assert.equal(r.status, 200);
        for (const bad of ['/', '/api/map/state', '/api/map/share', '/map', '/share/../server.js', '/share/short', '/auth']) {
            r = await get(bad);
            assert.equal(r.status, 404, bad);
        }
        r = await get('/share/AAAAAAAAAAAAAAAAAAAAAAAA/data');
        assert.equal(r.status, 410);
        ok('public server exposes nothing else (404/410)');

        await mgr.revoke(l.token);
        r = await get(`/share/${l.token}/data`);
        assert.equal(r.status, 410);
        assert.equal((await r.json()).status, 'revoked');
        r = await get(`/share/${l.token}`);
        assert.equal(r.status, 410);
        assert.ok((await r.text()).includes('ยกเลิก'));
        ok('revoked link → 410 immediately');

        const all = await mgr.revoke('all');
        assert.ok(all.revoked >= 1);
        assert.equal(share.activeCount(), 0);
        ok('revoke all');
    } finally {
        mgr.stop();
    }

    console.log(`\nmap-share: ${passed} checks passed`);
}

run().then(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(0);
}).catch((err) => {
    console.error('❌', err);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(1);
});
