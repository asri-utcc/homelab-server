'use strict';
process.env.VOICE_CALL_LOG_DIR = require('node:path').join(require('node:os').tmpdir(), 'vclog-test-' + process.pid);

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'homelab-gps-speed-test-'));
process.env.HOMELAB_DATA_DIR = tmpDir;
process.env.VOICE_CALL_TEST = '1';

const personalDb = require('../personal-db-manager');
const { createPhoneBridgeManager } = require('../phone-bridge-manager');
const { createVoiceCallManager } = require('../voice-call-manager');

async function run() {
    let passed = 0;
    const check = async (name, fn) => {
        await fn();
        passed++;
        console.log(`  ✅ ${name}`);
    };

    await check('haversineMeters & calculateHaversineSpeed compute accurate speed', () => {
        const lat1 = 6.38614;
        const lng1 = 101.51611;
        // ~1000m north in 50s -> 20 m/s = 72 km/h
        const lat2 = lat1 + (1000 / 111194.9266);
        const t1 = Date.now() - 55000;
        const t2 = t1 + 50000;

        const dist = personalDb.haversineMeters(lat1, lng1, lat2, lng1);
        assert.ok(Math.abs(dist - 1000) < 2, `expected ~1000m, got ${dist}`);

        const spd = personalDb.calculateHaversineSpeed(
            { lat: lat1, lng: lng1, ts: t1, accuracy_m: 10 },
            { lat: lat2, lng: lng1, ts: t2, accuracy_m: 10 },
            { nowMs: t2 + 2000 }
        );
        assert.equal(spd.ok, true);
        assert.equal(spd.method, 'haversine');
        assert.ok(Math.abs(spd.speedMps - 20) < 0.1, `expected ~20 m/s, got ${spd.speedMps}`);
        assert.ok(Math.abs(spd.speedKmh - 72) < 0.4, `expected ~72 km/h, got ${spd.speedKmh}`);
        assert.equal(spd.motionState, 'driving');
        assert.equal(spd.directionEn, 'N');
        assert.equal(spd.isRealtime, true);
    });

    await check('recordTelemetry auto-calculates Haversine speed when speed_mps is omitted', () => {
        const baseTs = Date.now() - 65000;
        const lat1 = 6.38614;
        const lng1 = 101.51611;
        const lat2 = lat1 + (600 / 111194.9266); // ~600m north over 60s -> 10 m/s = 36 km/h

        personalDb.recordTelemetry({
            ts: baseTs,
            lat: lat1,
            lng: lng1,
            accuracyM: 12,
            batteryPct: 88,
            locationProvider: 'fused',
        });
        personalDb.recordTelemetry({
            ts: baseTs + 60000,
            lat: lat2,
            lng: lng1,
            accuracyM: 12,
            batteryPct: 87,
            locationProvider: 'fused',
        });

        const latest = personalDb.getLatestTelemetry();
        assert.ok(latest && latest.latest_gps);
        assert.ok(Math.abs(latest.latest_gps.speed_mps - 10) < 0.2, `expected ~10 m/s, got ${latest.latest_gps.speed_mps}`);
        assert.ok(Math.abs(latest.latest_gps.speed_kmh - 36) < 0.6, `expected ~36 km/h, got ${latest.latest_gps.speed_kmh}`);
        assert.ok(latest.current_speed && latest.current_speed.ok);
        assert.ok(Math.abs(latest.current_speed.speedKmh - 36) < 0.6);

        const rt = personalDb.getRealtimeGpsSpeed();
        assert.equal(rt.ok, true);
        assert.equal(rt.motionState, 'driving');
        assert.ok(rt.isRealtime);
    });

    await check('PhoneBridge location.now & VoiceCall get_health_summary expose real-time speed', async () => {
        const now = Date.now();
        const latest = personalDb.getLatestTelemetry();
        const prevLat = latest.latest_gps.lat;
        const prevLng = latest.latest_gps.lng;
        // Move another ~400m north over 20s -> 20 m/s = 72 km/h
        const nextLat = prevLat + (400 / 111194.9266);
        const fixTs = latest.latest_gps.ts + 20000;

        const mockPush = {
            getNativeStats: () => ({ activeClients: 1, devices: [{ device: 'Pixel-Test' }] }),
            emitNativeCommand: (_ev, payload) => {
                setTimeout(() => {
                    bridgeRef.handleBridgeReply({
                        cmdId: payload.cmdId,
                        ok: true,
                        data: {
                            lat: nextLat,
                            lng: prevLng,
                            accuracyM: 10,
                            provider: 'fused',
                            fixTimeMs: fixTs,
                            ageSec: 1,
                        },
                    });
                }, 10);
                return { ok: true, deliveredLive: 1 };
            },
        };
        const bridgeRef = createPhoneBridgeManager({ pushManager: mockPush, personalDb });
        const locRes = await bridgeRef.searchPhoneData({ source: 'location', caller: 'test' });
        assert.equal(locRes.ok, true);
        assert.equal(locRes.live, true);
        assert.ok(Math.abs(locRes.speedKmh - 72) < 1.0, `expected ~72 km/h, got ${locRes.speedKmh}`);
        assert.equal(locRes.motionState, 'driving');

        const vcm = createVoiceCallManager({ personalDb, phoneBridge: bridgeRef });
        const health = await vcm.runTool('get_health_summary', {});
        assert.equal(health.ok, true);
        assert.ok(health.phone && health.phone.gps);
        assert.ok(Math.abs(health.phone.gps.speedKmh - 72) < 1.0, `expected ~72 km/h in voice summary, got ${health.phone.gps.speedKmh}`);
        assert.equal(health.phone.gps.motionState, 'driving');
        assert.ok(now > 0);
    });

    await check('findHeadingTargets & enrichLocationContext resolve direction, road, and target city', async () => {
        const heading = personalDb.findHeadingTargets(6.470755, 101.395156, 290, { speedKmh: 90 });
        assert.equal(heading.ok, true);
        assert.equal(heading.primary.nameTh, 'เมืองยะลา');
        assert.equal(heading.primary.nameEn, 'Yala');
        assert.ok(heading.primary.distanceKm > 10 && heading.primary.distanceKm < 25);
        assert.ok(heading.primary.etaMinutes >= 5);

        const spd = personalDb.calculateHaversineSpeed(
            { lat: 6.470755, lng: 101.395156, ts: 1700000000000, accuracy_m: 10 },
            { lat: 6.480000, lng: 101.370000, ts: 1700000118000, accuracy_m: 10 },
            { nowMs: 1700000120000 }
        );
        assert.equal(spd.ok, true);
        assert.equal(spd.directionTh, 'ตะวันตก');
        assert.ok(spd.headingTowards && spd.headingTowards.primary.nameTh === 'เมืองยะลา');

        // Seed geocode_cache to test enrichLocationContext offline
        const db = personalDb.ensureDb();
        db.prepare(`
            INSERT OR REPLACE INTO geocode_cache (grid_key, lat, lng, label, address_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            '6.480,101.370',
            6.48,
            101.37,
            '4066, โกตาบารู, จังหวัดยะลา',
            JSON.stringify({ road: '4066', town: 'โกตาบารู', county: 'อำเภอรามัน', province: 'จังหวัดยะลา' }),
            Date.now()
        );
        const ctx = await personalDb.enrichLocationContext({
            lat: 6.48,
            lng: 101.37,
            bearingDeg: spd.bearingDeg,
            speedKmh: spd.speedKmh,
            includeGeocode: false,
        });
        assert.equal(ctx.road, 'ทางหลวงหมายเลข 4066');
        assert.equal(ctx.district, 'อำเภอรามัน');
        assert.ok(ctx.routeSummaryTh.includes('เมืองยะลา'));
        assert.ok(ctx.routeSummaryTh.includes('ทางหลวงหมายเลข 4066'));
    });

    await check('negative and out-of-range bearings normalize safely without crashing', async () => {
        assert.deepEqual(personalDb.bearingToCardinal(-45), { th: 'ตะวันตกเฉียงเหนือ', en: 'NW' });
        assert.deepEqual(personalDb.bearingToCardinal(-180), { th: 'ใต้', en: 'S' });
        assert.deepEqual(personalDb.bearingToCardinal(-1), { th: 'เหนือ', en: 'N' });
        assert.deepEqual(personalDb.bearingToCardinal(359.9), { th: 'เหนือ', en: 'N' });
        assert.deepEqual(personalDb.bearingToCardinal(null), { th: 'อยู่กับที่', en: '-' });
        assert.deepEqual(personalDb.bearingToCardinal(''), { th: 'อยู่กับที่', en: '-' });

        assert.equal(personalDb.normalizeBearingDeg(-70), 290);
        assert.equal(personalDb.normalizeBearingDeg(359.99), 0);

        const negHeading = personalDb.findHeadingTargets(6.470755, 101.395156, -70, { speedKmh: 90 });
        assert.equal(negHeading.ok, true);
        assert.equal(negHeading.primary.nameTh, 'เมืองยะลา');

        const negCtx = await personalDb.enrichLocationContext({
            lat: 6.48,
            lng: 101.37,
            bearingDeg: -70,
            speedKmh: 90,
            includeGeocode: false,
        });
        assert.equal(negCtx.directionTh, 'ตะวันตก');
        assert.equal(negCtx.directionEn, 'W');
        assert.equal(negCtx.road, 'ทางหลวงหมายเลข 4066');
        assert.ok(negCtx.routeSummaryTh.includes('290°'));
        assert.ok(!negCtx.routeSummaryTh.includes('-70'));
        assert.ok(negCtx.routeSummaryEn.includes('290°'));

        // GPS chip sentinel bearing (-1) must be ignored rather than treated as 359° or crashing
        const latest = personalDb.getLatestTelemetry();
        const fixTs = latest.latest_gps.ts + 10000;
        const mockPush = {
            getNativeStats: () => ({ activeClients: 1, devices: [{ device: 'Pixel-Test' }] }),
            emitNativeCommand: (_ev, payload) => {
                setTimeout(() => {
                    bridgeNegRef.handleBridgeReply({
                        cmdId: payload.cmdId,
                        ok: true,
                        data: {
                            lat: 6.48,
                            lng: 101.37,
                            accuracyM: 10,
                            speedMps: 20,
                            bearing: -1,
                            provider: 'fused',
                            fixTimeMs: fixTs,
                            ageSec: 1,
                        },
                    });
                }, 5);
                return { ok: true, deliveredLive: 1 };
            },
        };
        const bridgeNegRef = createPhoneBridgeManager({ pushManager: mockPush, personalDb });
        // Ensure prior point equals current point so haversineSpeed.bearingDeg is null and chip bearing is checked
        personalDb.recordTelemetry({ ts: fixTs - 5000, lat: 6.48, lng: 101.37, accuracyM: 10 });
        const locRes = await bridgeNegRef.searchPhoneData({ source: 'location', caller: 'test' });
        assert.equal(locRes.ok, true);
        assert.equal(locRes.bearingDeg, null);
        assert.equal(locRes.road, 'ทางหลวงหมายเลข 4066');
        assert.equal(locRes.directionEn, '-');
    });

    await check('findRoadTargets traces road network ahead and rejects U-turns', async () => {
        const mockOsrmFetch = async (url) => {
            const pathPart = String(url).split('?')[0];
            const coordsStr = pathPart.split('/').pop();
            const [, destStr] = coordsStr.split(';');
            const [dlon, dlat] = destStr.split(',').map(Number);

            let payload;
            if (Math.abs(dlat - 5.7745) < 0.05 && Math.abs(dlon - 101.0723) < 0.05) {
                // Betong forward along Highway 410
                payload = {
                    code: 'Ok',
                    routes: [{
                        distance: 44400,
                        duration: 2490,
                        legs: [{
                            steps: [
                                {
                                    distance: 538,
                                    duration: 30,
                                    ref: '410',
                                    name: 'ถนนสุขยางค์',
                                    maneuver: { type: 'depart', bearing_before: 0, bearing_after: 110 },
                                },
                                {
                                    distance: 43832,
                                    duration: 2450,
                                    ref: '410',
                                    name: 'ถนนสุขยางค์',
                                    maneuver: { type: 'continue', modifier: 'right', bearing_before: 95, bearing_after: 150 },
                                },
                                {
                                    distance: 30,
                                    duration: 10,
                                    name: 'ถนนวีระพันธ์',
                                    maneuver: { type: 'turn', modifier: 'left', bearing_before: 175, bearing_after: 122 },
                                },
                            ],
                        }],
                    }],
                };
            } else {
                // Behind us: requires immediate U-turn
                payload = {
                    code: 'Ok',
                    routes: [{
                        distance: 23400,
                        duration: 1390,
                        legs: [{
                            steps: [
                                {
                                    distance: 280,
                                    duration: 20,
                                    ref: '410',
                                    name: 'ถนนสุขยางค์',
                                    maneuver: { type: 'depart', bearing_before: 0, bearing_after: 100 },
                                },
                                {
                                    distance: 23120,
                                    duration: 1370,
                                    ref: '410',
                                    name: 'ถนนสุขยางค์',
                                    maneuver: { type: 'continue', modifier: 'uturn', bearing_before: 100, bearing_after: 280 },
                                },
                            ],
                        }],
                    }],
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => payload,
            };
        };

        // Line-of-sight at (6.03456, 101.20707) brg=95 misses Betong, but road routing finds Betong
        const los = personalDb.findHeadingTargets(6.03456, 101.20707, 95, { speedKmh: 80 });
        assert.equal(los.method, 'bearing_fallback');
        assert.notEqual(los.primary.nameTh, 'เบตง');

        const roadRes = await personalDb.findRoadTargets(6.03456, 101.20707, 95, {
            speedKmh: 80,
            osrmBaseUrl: 'http://mock-osrm.local',
            fetchImpl: mockOsrmFetch,
        });
        assert.equal(roadRes.ok, true);
        assert.equal(roadRes.method, 'road_routing');
        assert.equal(roadRes.primary.nameTh, 'เบตง');
        assert.equal(roadRes.primary.roadDistanceKm, 44.4);
        assert.equal(roadRes.primary.sameRoadPct, 100);
        assert.equal(roadRes.candidates.length, 1);

        // Fallback when OSRM fails
        const fb = await personalDb.findRoadTargets(6.470755, 101.395156, 290, {
            speedKmh: 90,
            osrmBaseUrl: 'http://mock-osrm-down.local',
            fetchImpl: async () => { throw new Error('network down'); },
        });
        assert.equal(fb.ok, true);
        assert.equal(fb.method, 'bearing_fallback');
        assert.equal(fb.primary.nameTh, 'เมืองยะลา');
    });

    console.log(`\n🎉 All ${passed} GPS Speed tests passed!`);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(0);
}

run().catch((err) => {
    console.error('❌ Test failed:', err);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(1);
});
