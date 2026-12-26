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

test('geofence stateful guard suppresses phantom repeat enters even hours later unless exited or telemetry moved', async () => {
    const dir = makeTempDir();
    try {
        let movedAway = false;
        const places = [
            { id: 'home', name: 'บ้าน', lat: 6.38614, lng: 101.51611, radius_m: 150 },
            { id: 'far_work', name: 'ออฟฟิศไกล', lat: 6.42, lng: 101.55, radius_m: 150 },
        ];
        const mgr = createMobileContextManager({
            dataDir: dir,
            listPlaces: () => places,
            hasLeftPlaceSince: () => movedAway,
        });
        const t0 = 1_000_000_000_000;
        const first = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', lat: 6.38614, lng: 101.51611, ts: t0 });
        assert.equal(first.spoken, 'ถึงบ้านแล้วครับ');

        // Reopen app 1 minute later -> suppressed (cooldown)
        const again1m = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', lat: 6.38614, lng: 101.51611, ts: t0 + 60_000 });
        assert.equal(again1m.suppressed, true);
        assert.equal(again1m.spoken, null);

        // Reopen app 2 hours later while STILL at home -> suppressed (already_in_state!)
        const again2h = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', lat: 6.38614, lng: 101.51611, ts: t0 + 2 * 3600_000 });
        assert.equal(again2h.suppressed, true);
        assert.equal(again2h.reason, 'already_in_state');
        assert.equal(again2h.spoken, null);

        // Separate far place speaks normally
        const far = await mgr.recordGeofenceEvent({ placeId: 'far_work', placeName: 'ออฟฟิศไกล', transition: 'enter', lat: 6.42, lng: 101.55, ts: t0 + 2 * 3600_000 + 5000 });
        assert.equal(far.spoken, 'ถึงออฟฟิศไกลแล้วครับ');

        // Real exit then return after >10 min speaks normally
        const ex = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'exit', lat: 6.39, lng: 101.52, ts: t0 + 3 * 3600_000 });
        assert.equal(ex.spoken, 'ออกจากบ้านแล้วครับ');
        const ret = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', lat: 6.38614, lng: 101.51611, ts: t0 + 3 * 3600_000 + 15 * 60_000 });
        assert.equal(ret.spoken, 'ถึงบ้านแล้วครับ');

        // Missed exit broadcast, but telemetry proves phone genuinely left and returned -> speaks!
        movedAway = true;
        const retMissedExit = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้าน', transition: 'enter', lat: 6.38614, lng: 101.51611, ts: t0 + 5 * 3600_000 });
        assert.equal(retMissedExit.spoken, 'ถึงบ้านแล้วครับ');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('overlapping places suppress double announcement, mute rule silences place, and persona voice adapts', async () => {
    const dir = makeTempDir();
    try {
        let persona = { id: 'aiteng', name: 'ไอ้เท่ง' };
        const places = [
            { id: 'home', name: 'บ้านของนายท่าน', lat: 6.38614, lng: 101.5161127, radius_m: 150 },
            { id: 'work', name: 'ที่ทำงานของนายท่าน', lat: 6.3861373, lng: 101.5161246, radius_m: 150 },
        ];
        const mgr = createMobileContextManager({
            dataDir: dir,
            listPlaces: () => places,
            getPersona: () => persona,
        });

        const overlaps = mgr.detectOverlappingPlaces();
        assert.equal(overlaps.length, 1);
        assert.equal(overlaps[0].severity, 'duplicate');
        assert.ok(overlaps[0].distanceM <= 5);

        const t0 = 1_700_000_000_000;
        const first = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้านของนายท่าน', transition: 'enter', lat: 6.38614, lng: 101.5161127, ts: t0 });
        assert.equal(first.spoken, 'ถึงบ้านแล้วโว้ย');

        // Second overlapping place fires at the exact same instant -> suppressed!
        const second = await mgr.recordGeofenceEvent({ placeId: 'work', placeName: 'ที่ทำงานของนายท่าน', transition: 'enter', lat: 6.38614, lng: 101.5161127, ts: t0 });
        assert.equal(second.suppressed, true);
        assert.equal(second.reason, 'overlap_place');
        assert.equal(second.spoken, null);

        // Mute home -> exit is silent
        mgr.setPlaceMute('home', true);
        const mutedExit = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้านของนายท่าน', transition: 'exit', ts: t0 + 30 * 60_000 });
        assert.equal(mutedExit.suppressed, true);
        assert.equal(mutedExit.reason, 'muted_by_rule');
        assert.equal(mutedExit.spoken, null);

        // Unmute and switch back to Wahid
        mgr.setPlaceMute('home', false);
        persona = { id: 'wahid', name: 'วาฮิด' };
        const wahidEnter = await mgr.recordGeofenceEvent({ placeId: 'home', placeName: 'บ้านของนายท่าน', transition: 'enter', ts: t0 + 60 * 60_000 });
        assert.equal(wahidEnter.spoken, 'ถึงบ้านของนายท่านแล้วครับ');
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
