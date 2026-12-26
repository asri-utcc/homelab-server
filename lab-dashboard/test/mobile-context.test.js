'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createMobileContextManager } = require('../mobile-context-manager');

function makeTempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'homelab-mobile-ctx-'));
}

test('listGeofencePlaces filters invalid coordinates and maps fields', () => {
    const dir = makeTempDir();
    try {
        const mgr = createMobileContextManager({
            dataDir: dir,
            listPlaces: () => [
                { id: 'home', name: 'บ้าน', lat: 13.75, lng: 100.5, radius_m: 120 },
                { id: 'bad', name: 'ไม่มีพิกัด', lat: null, lng: 100.5 },
                { id: 'work', name: 'ที่ทำงาน', lat: 13.8, lng: 100.6 },
            ],
        });
        const places = mgr.listGeofencePlaces();
        assert.equal(places.length, 2);
        assert.deepEqual(places[0], { id: 'home', name: 'บ้าน', lat: 13.75, lng: 100.5, radius_m: 120 });
        assert.deepEqual(places[1], { id: 'work', name: 'ที่ทำงาน', lat: 13.8, lng: 100.6, radius_m: 150 });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('geofence rules set/get and event triggers spoken + webhook', async () => {
    const dir = makeTempDir();
    try {
        const calls = [];
        const mgr = createMobileContextManager({
            dataDir: dir,
            listPlaces: () => [],
            fetchImpl: async (url, opts) => {
                calls.push({ url, opts });
                return { ok: true };
            },
        });
        assert.deepEqual(mgr.getGeofenceRules(), []);
        mgr.setGeofenceRules([
            { placeId: 'home', transition: 'enter', action: 'webhook', url: 'https://example.com/hook', message: 'ยินดีต้อนรับกลับบ้านครับ' },
        ]);
        assert.equal(mgr.getGeofenceRules().length, 1);

        const enterRes = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', lat: 13.75, lng: 100.5, ts: 1000 });
        assert.equal(enterRes.ok, true);
        assert.equal(enterRes.spoken, 'ยินดีต้อนรับกลับบ้านครับ');
        assert.equal(calls.length, 1);
        assert.equal(calls[0].url, 'https://example.com/hook');
        assert.equal(calls[0].opts.method, 'POST');

        const exitRes = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'exit', lat: 13.75, lng: 100.5, ts: 2000 });
        assert.equal(exitRes.ok, true);
        assert.equal(exitRes.spoken, 'ออกจากบ้านแล้วครับ');

        const badRes = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'unknown' });
        assert.equal(badRes.ok, false);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('geofence repeat of same place+transition within 10 min is suppressed (no phantom "arrived" voice)', async () => {
    const dir = makeTempDir();
    try {
        const mgr = createMobileContextManager({ dataDir: dir, listPlaces: () => [] });
        const t0 = 1_000_000_000_000;
        const first = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', ts: t0 });
        assert.equal(first.spoken, 'ถึงบ้านแล้วครับ');
        const again = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', ts: t0 + 60_000 });
        assert.equal(again.ok, true);
        assert.equal(again.spoken, null);
        assert.equal(again.suppressed, true);
        // different place at the same instant is a separate place, and a later real arrival still speaks
        const other = await mgr.recordGeofenceEvent({ placeId: 'work', placeName: 'ที่ทำงาน', transition: 'enter', ts: t0 + 60_000 });
        assert.equal(other.spoken, 'ถึงที่ทำงานแล้วครับ');
        const later = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', ts: t0 + 11 * 60_000 });
        assert.equal(later.spoken, 'ถึงบ้านแล้วครับ');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('phone notifications dedupe by key+ts and list respects limit/since', () => {
    const dir = makeTempDir();
    try {
        const mgr = createMobileContextManager({ dataDir: dir });
        const r1 = mgr.ingestPhoneNotifications({
            items: [
                { key: 'k1', pkg: 'org.telegram.messenger', app: 'Telegram', title: 'A'.repeat(600), text: 'hi', ts: 100 },
                { key: 'k1', pkg: 'org.telegram.messenger', app: 'Telegram', title: 'dup', text: 'dup', ts: 100 },
                { key: 'k2', pkg: 'com.whatsapp', app: 'WhatsApp', title: 'B', text: 'hello', ts: 200 },
            ],
        });
        assert.equal(r1.ok, true);
        assert.equal(r1.added, 2);

        const listAll = mgr.listPhoneNotifications({ limit: 10, since: 0 });
        assert.equal(listAll.items.length, 2);
        assert.equal(listAll.items[0].key, 'k2');
        assert.equal(listAll.items[1].title.length, 500);

        const listSince = mgr.listPhoneNotifications({ limit: 10, since: 150 });
        assert.equal(listSince.items.length, 1);
        assert.equal(listSince.items[0].key, 'k2');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('share save/get and rejects path traversal id', () => {
    const dir = makeTempDir();
    try {
        const mgr = createMobileContextManager({ dataDir: dir });
        const imgBytes = Buffer.from('fake-image-bytes');
        const saved = mgr.saveShare({
            text: 'สวัสดีวาฮิด',
            images: [{ name: '../../evil photo.png', mime: 'image/png', b64: imgBytes.toString('base64') }],
        });
        assert.equal(saved.ok, true);
        assert.match(saved.id, /^[a-z0-9-]{4,40}$/);
        assert.equal(saved.files.length, 2);

        const loaded = mgr.getShare(saved.id);
        assert.equal(loaded.ok, true);
        assert.equal(loaded.text, 'สวัสดีวาฮิด');
        assert.equal(loaded.files.length, 1);
        assert.ok(loaded.files[0].includes('evil_photo.png'));

        assert.equal(mgr.getShare('../x').ok, false);
        assert.equal(mgr.getShare('../../etc/passwd').ok, false);
        assert.equal(mgr.getShare('missing-id').ok, false);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
