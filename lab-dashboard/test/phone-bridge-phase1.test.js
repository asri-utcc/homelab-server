'use strict';
process.env.VOICE_CALL_LOG_DIR = require('node:path').join(require('node:os').tmpdir(), 'vclog-test-' + process.pid);

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'homelab-p1-test-'));
process.env.HOMELAB_DATA_DIR = tmpDir;
process.env.VOICE_CALL_TEST = '1';

const personalDb = require('../personal-db-manager');
const { createPhoneBridgeManager, extractPhoneNumbers } = require('../phone-bridge-manager');
const { createVoiceCallManager, TOOL_DECLS } = require('../voice-call-manager');

async function run() {
    let passed = 0;
    const check = async (name, fn) => {
        await fn();
        passed++;
        console.log(`  ✅ ${name}`);
    };

    // 1. Saved Places CRUD + Geofence Match + Travel Log integration
    await check('Saved Places CRUD & geofence matching', () => {
        const home = personalDb.upsertSavedPlace({
            name: 'บ้านรือเสาะ',
            category: 'home',
            lat: 6.3530,
            lng: 101.5137,
            radius_m: 200,
            notes: 'บ้านหลัก',
        });
        assert.equal(home.icon, '🏠');
        const hit = personalDb.matchSavedPlace(6.3533, 101.5138);
        assert.ok(hit && hit.name === 'บ้านรือเสาะ');
        const miss = personalDb.matchSavedPlace(13.7225, 100.7645);
        assert.equal(miss, null);

        const now = Date.now();
        personalDb.recordTelemetry({ lat: 6.3531, lng: 101.5136, accuracy_m: 15, battery_pct: 90, ts: now });
        const travel = personalDb.getTravelLog({});
        assert.ok(travel.stops.length >= 1);
        assert.ok(travel.stops[0].placeName.includes('บ้านรือเสาะ'));
        assert.ok(travel.stops[0].savedPlace && travel.stops[0].savedPlace.id === home.id);

        const del = personalDb.deleteSavedPlace(home.id);
        assert.equal(del.deleted, 1);
    });

    // 2. Photo Memory Index + Thai FTS5 + Phone Number extraction
    await check('Photo Memory Index metadata + OCR + Thai FTS5 search', () => {
        const up = personalDb.upsertPhonePhotosMetadata([
            {
                mediaId: '9001',
                displayName: 'IMG_20261215_112000.jpg',
                bucketName: 'Camera',
                takenAt: Date.parse('2026-12-15T11:20:00+07:00'),
                lat: 13.7225,
                lng: 100.7645,
                width: 3000,
                height: 4000,
                sizeBytes: 1200000,
            },
            {
                mediaId: '9002',
                displayName: 'Screenshot_wifi.png',
                bucketName: 'Screenshots',
                takenAt: Date.parse('2026-12-10T15:00:00+07:00'),
            },
        ]);
        assert.equal(up.upserted, 2);
        assert.equal(up.newlyAdded, 2);

        const phones = extractPhoneNumbers('ติดต่อลานจอดรถ 081-234-5678 หรือ +66 2-555-1234');
        assert.ok(phones.includes('0812345678'));
        assert.ok(phones.includes('025551234'));

        personalDb.savePhotoOcrResult('9001', {
            ocrText: 'บัตรจอดรถ ลานจอดอาคาร B โทร 081-234-5678 ช่อง B12',
            summaryText: 'บัตรจอดรถลานจอดอาคาร B พร้อมเบอร์ติดต่อ',
            tags: ['บัตรจอดรถ', 'ลานจอดรถ'],
            phoneNumbers: phones,
            ocrModel: 'test',
        });

        const byThai = personalDb.searchIndexedPhotos({ query: 'บัตรจอดรถ' });
        assert.equal(byThai.length, 1);
        assert.equal(byThai[0].mediaId, '9001');
        assert.ok(byThai[0].phoneNumbers.includes('0812345678'));

        const byDate = personalDb.searchIndexedPhotos({ dateFrom: '2026-12-15', dateTo: '2026-12-15', hasPhone: true });
        assert.equal(byDate.length, 1);

        const stats = personalDb.getPhotoIndexStats();
        assert.equal(stats.total, 2);
        assert.equal(stats.indexed, 1);
        assert.equal(stats.pending, 1);
        assert.equal(stats.withPhones, 1);
    });

    // 3. Phone Bridge RPC round-trip + Audit log + Offline fallback
    await check('Phone Bridge RPC round-trip & audit logging', async () => {
        let online = true;
        let bridgeRef = null;
        const mockPush = {
            getNativeStats: () => ({ activeClients: online ? 1 : 0, devices: online ? [{ device: 'Pixel-Test' }] : [] }),
            emitNativeCommand: (ev, payload) => {
                assert.equal(ev, 'phone_cmd');
                setTimeout(() => {
                    bridgeRef.handleBridgeReply({
                        cmdId: payload.cmdId,
                        ok: true,
                        data: { items: [{ address: 'KERRY', body: 'พัสดุ TH123456 กำลังจัดส่ง', date: Date.now() }] },
                    });
                }, 15);
                return { ok: true, deliveredLive: 1 };
            },
        };
        bridgeRef = createPhoneBridgeManager({ pushManager: mockPush, personalDb });
        const smsRes = await bridgeRef.searchPhoneData({ source: 'sms', query: 'พัสดุ', caller: 'test' });
        assert.equal(smsRes.ok, true);
        assert.equal(smsRes.data.items.length, 1);

        const audit = personalDb.listPhoneAccessAudit({ limit: 5 });
        assert.ok(audit.length >= 1 && audit[0].source === 'sms' && audit[0].status === 'ok');

        // Offline fallback still returns SQLite indexed photos!
        online = false;
        const offlinePhotos = await bridgeRef.smartSearchPhotos({ query: 'บัตรจอดรถ', autoInspect: false, caller: 'test' });
        assert.equal(offlinePhotos.ok, true);
        assert.equal(offlinePhotos.phoneOnline, false);
        assert.equal(offlinePhotos.indexedMatches.length, 1);
        assert.ok(offlinePhotos.indexedMatches[0].phoneNumbers.includes('0812345678'));
    });

    // 4. Voice Call Fast Tools & Smart Morning Briefing
    await check('Voice Call Fast Tools declarations & Morning Briefing schedule', async () => {
        const names = TOOL_DECLS.map((t) => t.name);
        for (const reqTool of ['control_iot', 'manage_keep', 'get_weather_prayer', 'search_phone_photos', 'search_phone_data']) {
            assert.ok(names.includes(reqTool), `missing tool ${reqTool}`);
        }
        const mockBridge = createPhoneBridgeManager({
            pushManager: { getNativeStats: () => ({ activeClients: 0, devices: [] }), emitNativeCommand: () => ({ ok: false }) },
            personalDb,
        });
        const vcm = createVoiceCallManager({ personalDb, phoneBridge: mockBridge });

        const sc = await vcm.scheduleCall({ title: 'โทรปลุกตอนเช้า', time_hhmm: '07:45', repeat: 'once', source: 'test' });
        assert.equal(sc.ok, true);
        assert.equal(sc.briefing, true);
        await vcm.cancelSchedule({ schedule_id: sc.schedule.id });

        const wp = await vcm.runTool('get_weather_prayer', { lat: 6.3530, lng: 101.5137 });
        assert.equal(wp.ok, true);
        assert.ok(wp.prayerTimes && /^\d{2}:\d{2}$/.test(wp.prayerTimes.fajr));

        const ph = await vcm.runTool('search_phone_photos', { query: 'บัตรจอดรถ', auto_inspect: false });
        assert.equal(ph.ok, true);
        assert.equal(ph.indexedMatches.length, 1);
    });

    console.log(`\n🎉 All ${passed} Phone Bridge + Photo Memory + Phase 1 tests passed!`);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(0);
}

run().catch((err) => {
    console.error('❌ Test failed:', err);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(1);
});
