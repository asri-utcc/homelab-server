'use strict';
process.env.VOICE_CALL_LOG_DIR = require('node:path').join(require('node:os').tmpdir(), 'vclog-test-' + process.pid);

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'homelab-personal-map-test-'));
process.env.HOMELAB_DATA_DIR = tmpDir;
process.env.VOICE_CALL_TEST = '1';

const personalDb = require('../personal-db-manager');
const map = require('../personal-map-manager');

// ~111 m per 0.001° latitude
const BASE = { lat: 6.30, lng: 101.50 };
const north = (m) => BASE.lat + m / 110540;

// Fake OSRM: a straight north-south road along lng=101.50; anything else is a long detour.
function fakeFetch(url) {
    const u = String(url);
    if (u.includes('/route/v1/driving/')) {
        const coords = u.split('/route/v1/driving/')[1].split('?')[0].split(';').map((c) => c.split(',').map(Number));
        const [[lng1, lat1], [lng2, lat2]] = coords;
        const onRoad = Math.abs(lng1 - 101.50) < 0.0005 && Math.abs(lng2 - 101.50) < 0.0005;
        const straight = personalDb.haversineMeters(lat1, lng1, lat2, lng2);
        const distance = onRoad ? straight : straight * 3 + 2000;
        const steps = 20;
        const geometry = { type: 'LineString', coordinates: Array.from({ length: steps + 1 }, (_, i) => [lng1 + ((lng2 - lng1) * i) / steps, lat1 + ((lat2 - lat1) * i) / steps]) };
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ code: 'Ok', routes: [{ distance, duration: distance / 20, geometry }] }) });
    }
    return Promise.resolve({ ok: false, status: 503, json: async () => ({}) });
}

function makeManager() {
    const calls = [];
    const natives = [];
    const voiceCall = {
        triggerOutboundCall: async (args) => { calls.push(args); return { ok: true, action: 'incoming_call', callId: `vc_${calls.length}` }; },
        scheduleCall: async (args) => ({ ok: true, schedule: { id: 'sc_test' }, confirmedThaiTime: args.run_at_iso, args }),
    };
    const pushManager = {
        emitNativeNotification: (ev) => { natives.push(ev); return { id: natives.length }; },
        getNativeStats: () => ({ activeClients: 1 }),
        broadcastWebPush: async () => ({ ok: true }),
    };
    const mgr = map.createPersonalMapManager({ pushManager, getVoiceCall: () => voiceCall, fetchImpl: fakeFetch, logger: { error() {} } });
    return { mgr, calls, natives };
}

async function run() {
    let passed = 0;
    const check = async (name, fn) => {
        await fn();
        passed++;
        console.log(`  ✅ ${name}`);
    };

    await check('osmElementsToHazards maps cameras, checkpoints and enforcement relations', () => {
        const out = map.osmElementsToHazards([
            { type: 'node', id: 1, lat: 6.1, lon: 101.1, tags: { highway: 'speed_camera', maxspeed: '90', direction: 'N' } },
            { type: 'node', id: 2, lat: 6.2, lon: 101.2, tags: { military: 'checkpoint', name: 'ด่านทดสอบ' } },
            { type: 'node', id: 3, lat: 6.3, lon: 101.3, tags: { police: 'checkpoint' } },
            { type: 'node', id: 10, lat: 6.40, lon: 101.40 },
            { type: 'node', id: 11, lat: 6.41, lon: 101.40 },
            { type: 'node', id: 12, lat: 6.405, lon: 101.40, tags: { highway: 'speed_camera' } },
            { type: 'relation', id: 99, tags: { type: 'enforcement', enforcement: 'maxspeed', maxspeed: '80' }, members: [{ type: 'node', ref: 10, role: 'from' }, { type: 'node', ref: 11, role: 'to' }, { type: 'node', ref: 12, role: 'device' }] },
        ]);
        const cam = out.find((h) => h.osm_ref === 'n1');
        assert.equal(cam.category, 'speed_camera');
        assert.equal(cam.maxspeed_kmh, 90);
        assert.equal(cam.heading_deg, 0);
        assert.equal(out.find((h) => h.osm_ref === 'n2').category, 'checkpoint');
        assert.equal(out.find((h) => h.osm_ref === 'n3').category, 'police_check');
        const rel = out.find((h) => h.osm_ref === 'r99');
        assert.equal(rel.maxspeed_kmh, 80);
        assert.ok(rel.heading_deg < 1 || rel.heading_deg > 359, 'from→to bearing is north');
        assert.ok(!out.find((h) => h.osm_ref === 'n12'), 'device node folded into relation');
    });

    const cam = map.upsertHazard({ category: 'speed_camera', name: 'กล้องทดสอบ', lat: north(1500), lng: BASE.lng, maxspeed_kmh: 80, heading_deg: 0, heading_tol: 50 });
    const cp = map.upsertHazard({ category: 'checkpoint', name: 'ด่านทดสอบ', lat: north(2500), lng: BASE.lng, severity: 3 });
    const sideCam = map.upsertHazard({ category: 'speed_camera', name: 'กล้องถนนคู่ขนาน', lat: north(1200), lng: BASE.lng + 0.004 });

    await check('findHazardsAhead respects travel direction and camera heading', () => {
        const ahead = map.findHazardsAhead({ lat: BASE.lat, lng: BASE.lng, bearing: 0 });
        assert.ok(ahead.some((h) => h.id === cam.id));
        assert.ok(ahead.some((h) => h.id === cp.id));
        const southbound = map.findHazardsAhead({ lat: north(4000), lng: BASE.lng, bearing: 180 });
        assert.ok(!southbound.some((h) => h.id === cam.id), 'northbound-only camera must not alert southbound traffic');
        assert.ok(southbound.some((h) => h.id === cp.id), 'checkpoint alerts both directions');
        const behind = map.findHazardsAhead({ lat: north(3000), lng: BASE.lng, bearing: 0 });
        assert.ok(!behind.some((h) => h.id === cam.id), 'camera already passed');
    });

    await check('speeding near a camera triggers ONE call, road check drops the parallel-road camera, cooldown holds', async () => {
        const { mgr, calls, natives } = makeManager();
        const fix = { ts: Date.now(), lat: BASE.lat, lng: BASE.lng, speedKmh: 112, bearing: 0, simulated: true };
        const r = await mgr.evaluateFix(fix, { force: true });
        const camAction = r.actions.find((a) => a.refId === cam.id);
        assert.equal(camAction.action, 'call');
        assert.equal(camAction.speeding, true);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].urgency, 'critical');
        assert.equal(calls[0].category, 'speedCamera');
        assert.match(calls[0].summary, /ชะลอ|เหยียบเบรก/);
        assert.ok(!r.actions.some((a) => a.refId === sideCam.id), 'parallel road camera filtered by OSRM check');
        const cpAction = r.actions.find((a) => a.refId === cp.id);
        assert.equal(cpAction.action, 'voice');
        assert.ok(natives.some((n) => n.extra && n.extra.speak), 'checkpoint spoken via native notification');

        const again = await mgr.evaluateFix({ ...fix, ts: Date.now() + 5000, lat: north(200) }, { force: true });
        assert.equal(calls.length, 1, 'no repeat call inside cooldown');
        assert.ok(!again.actions.some((a) => a.refId === cam.id));
    });

    await check('within the limit → soft voice warning, later speeding escalates to a call', async () => {
        db().exec('DELETE FROM map_alert_log');
        const { mgr, calls, natives } = makeManager();
        const r1 = await mgr.evaluateFix({ ts: Date.now(), lat: BASE.lat, lng: BASE.lng, speedKmh: 70, bearing: 0, simulated: true }, { force: true });
        assert.equal(r1.actions.find((a) => a.refId === cam.id).action, 'voice');
        assert.equal(calls.length, 0);
        assert.ok(natives.length >= 1);
        const r2 = await mgr.evaluateFix({ ts: Date.now() + 4000, lat: north(150), lng: BASE.lng, speedKmh: 105, bearing: 0, simulated: true }, { force: true });
        assert.equal(r2.actions.find((a) => a.refId === cam.id).action, 'call');
        assert.equal(calls.length, 1);
    });

    await check('slow / stationary movement never alerts; driving hint follows speed', async () => {
        db().exec('DELETE FROM map_alert_log');
        const { mgr, calls } = makeManager();
        const r = await mgr.evaluateFix({ ts: Date.now(), lat: BASE.lat, lng: BASE.lng, speedKmh: 8, bearing: 0, simulated: true }, { force: true });
        assert.equal(r.actions.length, 0);
        assert.equal(calls.length, 0);
        assert.equal(mgr.drivingHint().active, false);
        await mgr.evaluateFix({ ts: Date.now(), lat: BASE.lat, lng: BASE.lng, speedKmh: 60, bearing: 0, simulated: true }, { force: true, dryRun: false });
        assert.equal(mgr.drivingHint().active, true);
        assert.ok(mgr.drivingHint().intervalSec > 0);
    });

    await check('route scan finds hazards on the corridor in travel order and honours direction', async () => {
        const out = await map.routeScan({ from: { lat: BASE.lat, lng: BASE.lng, label: 'A' }, to: { lat: north(5000), lng: BASE.lng, label: 'B' }, roundTrip: true, fetchImpl: fakeFetch });
        assert.equal(out.ok, true);
        const go = out.legs[0].hazards.map((h) => h.id);
        assert.deepEqual(go.filter((id) => id === cam.id || id === cp.id), [cam.id, cp.id]);
        assert.ok(!go.includes(sideCam.id), '400 m off-route camera excluded');
        const back = out.legs[1].hazards.map((h) => h.id);
        assert.ok(back.includes(cp.id));
        assert.ok(!back.includes(cam.id), 'northbound camera not reported on southbound leg');
        assert.match(out.legs[0].summary_th, /ด่านตรวจ/);
    });

    await check('departure planner subtracts drive × pace × traffic + checkpoints + buffer, and schedules a reminder', async () => {
        const nowMs = Date.parse('2026-12-21T05:00:00+07:00');
        const r = await map.planDeparture({ from: { lat: BASE.lat, lng: BASE.lng, label: 'บ้าน' }, to: { lat: north(5000), lng: BASE.lng, label: 'บ้านน้า' }, arriveBy: '2026-12-21T12:00', bufferMin: 10, fetchImpl: fakeFetch, nowMs });
        assert.equal(r.ok, true);
        assert.ok(r.leaveTs < r.arriveTs);
        assert.equal(r.breakdown.checkpointDelayMin, 4, 'strict checkpoint counts double');
        const expected = r.breakdown.driveMin + 4 + 10;
        assert.ok(Math.abs(r.totalMin - expected) <= 1, `total ${r.totalMin} vs ${expected}`);
        assert.match(r.message_th, /ควรออกเดินทาง/);
        const { mgr } = makeManager();
        const rem = await mgr.scheduleDepartureReminder({ ...r, leaveTs: Date.now() + 3 * 3600e3 });
        assert.equal(rem.ok, true);
        assert.match(rem.args.message, /บ้านน้า/);
    });

    await check('parseArriveBy handles HH:MM (rolls to tomorrow) and local ISO', () => {
        const now = Date.parse('2026-12-21T18:00:00+07:00');
        assert.equal(map.parseArriveBy('17:30', now), Date.parse('2026-12-22T17:30:00+07:00'));
        assert.equal(map.parseArriveBy('19:15', now), Date.parse('2026-12-21T19:15:00+07:00'));
        assert.equal(map.parseArriveBy('2026-12-25T08:00', now), Date.parse('2026-12-25T08:00:00+07:00'));
        assert.equal(map.parseArriveBy('', now), null);
    });

    await check('segmentTrips splits drives by dwell and ignores GPS jitter at home', () => {
        const t0 = Date.parse('2026-12-20T08:00:00+07:00');
        const rows = [];
        for (let i = 0; i < 10; i++) rows.push({ ts: t0 + i * 60000, lat: BASE.lat + (i % 2) * 0.0001, lng: BASE.lng, accuracy_m: 15, speed_mps: null });
        let t = t0 + 10 * 60000;
        for (let i = 1; i <= 20; i++) { t += 30000; rows.push({ ts: t, lat: north(i * 500), lng: BASE.lng, accuracy_m: 10, speed_mps: 16 }); }
        const end = north(20 * 500);
        for (let i = 1; i <= 15; i++) rows.push({ ts: t + i * 60000, lat: end, lng: BASE.lng, accuracy_m: 12, speed_mps: 0 });
        const { trips, ongoing } = map.segmentTrips(rows, { nowMs: t + 16 * 60000 });
        assert.equal(trips.length, 1);
        assert.ok(Math.abs(trips[0].distance_km - 10) < 0.3, `distance ${trips[0].distance_km}`);
        assert.ok(trips[0].max_speed_kmh > 55);
        assert.equal(ongoing, null);
    });

    await check('recordLocationFixes stores batched driving fixes idempotently and keeps device stats', () => {
        personalDb.recordTelemetry({ deviceId: 'p1', batteryPct: 77, networkType: 'LTE', lat: BASE.lat, lng: BASE.lng, ts: Date.now() - 60000 });
        const now = Date.now();
        const fixes = [1, 2, 3].map((i) => ({ ts: now - 10000 + i * 3000, lat: north(i * 80), lng: BASE.lng, speedMps: 25, bearing: 0, accuracyM: 5 }));
        const r1 = personalDb.recordLocationFixes({ deviceId: 'p1', fixes });
        assert.equal(r1.accepted, 3);
        assert.equal(r1.fix.speedMps, 25);
        const r2 = personalDb.recordLocationFixes({ deviceId: 'p1', fixes });
        assert.equal(r2.accepted, 0, 're-sent buffer is ignored');
        const latest = personalDb.getLatestTelemetry();
        assert.equal(latest.battery_pct, 77);
        assert.equal(latest.network_type, 'LTE');
    });

    await check('hazard feedback retires a dismissed point and OSM delete leaves a tombstone', () => {
        const h = map.upsertHazard({ category: 'police_check', lat: 7, lng: 100, name: 'ด่านชั่วคราว' });
        map.hazardFeedback(h.id, 'dismiss');
        const after = map.hazardFeedback(h.id, 'dismiss');
        assert.equal(after.hazard.active, false);
        const o = map.upsertHazard({ category: 'checkpoint', lat: 7.1, lng: 100.1, source: 'osm', osm_ref: 'n424242', _fromOsm: true });
        const del = map.deleteHazard(o.id);
        assert.equal(del.tombstoned, true);
        assert.equal(map.getHazard(o.id).active, false);
    });

    await check('voice-call manager exposes personal_map tool and speedCamera policy trigger', async () => {
        const { TOOL_DECLS, DEFAULT_CALL_POLICY, createVoiceCallManager } = require('../voice-call-manager');
        assert.ok(TOOL_DECLS.some((t) => t.name === 'personal_map'));
        assert.equal(DEFAULT_CALL_POLICY.triggers.speedCamera, true);
        const { mgr } = makeManager();
        const vc = createVoiceCallManager({ geminiManager: null, pushManager: null, personalDb, personalMap: mgr });
        const res = await vc.runTool('personal_map', { action: 'route_hazards', from: `${BASE.lat},${BASE.lng}`, to: `${north(5000)},${BASE.lng}` });
        assert.equal(res.ok, true, JSON.stringify(res));
    });

    await check('filterGpsSpikes drops teleport glitches and trip update/analytics/export/import work', () => {
        const t0 = Date.parse('2026-12-21T09:00:00+07:00');
        const spiked = [
            { ts: t0, lat: BASE.lat, lng: BASE.lng, accuracy_m: 10 },
            { ts: t0 + 2000, lat: north(5000), lng: BASE.lng, accuracy_m: 15 }, // 9000 km/h teleport glitch
            { ts: t0 + 4000, lat: north(30), lng: BASE.lng, accuracy_m: 10 },
        ];
        const cleaned = map.filterGpsSpikes(spiked);
        assert.equal(cleaned.length, 2, 'teleport spike filtered');

        // Insert a trip and test metadata edit + analytics + GPX + import
        db().prepare(`INSERT INTO map_trips (start_ts, end_ts, start_lat, start_lng, end_lat, end_lng, start_label, end_label, distance_km, duration_min, moving_min, max_speed_kmh, avg_speed_kmh, points, polyline_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'บ้าน', 'ตลาด', 6.4, 15, 11, 52, 25.6, 2, ?, ?)`).run(
            t0, t0 + 900000, BASE.lat, BASE.lng, north(3000), BASE.lng,
            JSON.stringify([[BASE.lat, BASE.lng, t0, 20], [north(3000), BASE.lng, t0 + 900000, 30]]), Date.now());
        const trips = map.listTrips({ days: 3650 });
        assert.ok(trips.length >= 1);
        const updated = map.updateTrip(trips[0].id, { title: 'ไปซื้อของตลาด', category: 'errand', tags: ['ตลาด', 'ธุระ'], fuel_cost_thb: 40, notes: 'ซื้อกับข้าว' });
        assert.equal(updated.title, 'ไปซื้อของตลาด');
        assert.equal(updated.category, 'errand');
        assert.deepEqual(updated.tags, ['ตลาด', 'ธุระ']);
        assert.equal(updated.fuel_cost_thb, 40);

        const gpx = map.exportGpx(updated);
        assert.match(gpx, /<gpx/);
        assert.match(gpx, /ไปซื้อของตลาด/);

        const an = map.tripAnalytics({ days: 3650 });
        assert.ok(an.tripsCount >= 1);
        assert.ok(an.totalKm >= 6.4);
        assert.ok(an.drivingScore >= 55 && an.drivingScore <= 100);

        const imp = map.importMapData({
            places: [{ name: 'ร้านกาแฟทดสอบ', category: 'cafe', lat: north(1000), lng: BASE.lng, notes: 'ลาเต้อร่อย' }],
            hazards: [{ category: 'speed_camera', name: 'กล้องนำเข้า', lat: north(2000), lng: BASE.lng, maxspeed_kmh: 90 }],
        });
        assert.equal(imp.placesAdded, 1);
        assert.equal(imp.hazardsAdded, 1);
    });

    await check('AI Map Copilot intent detection, diagnostics, insights, route brief & ask fallback work cleanly', async () => {
        const { detectRouteIntent } = require('../map-ai-copilot');
        const i1 = detectRouteIntent('ทางไปนราธิวาสไป-กลับมีด่านตรงไหน');
        assert.equal(i1.to, 'นราธิวาส');
        assert.equal(i1.roundTrip, true);
        const i2 = detectRouteIntent('ไปหาดใหญ่ถึง 17:30 ต้องออกกี่โมง');
        assert.equal(i2.to, 'หาดใหญ่');
        assert.equal(i2.arriveBy, '17:30');

        const { mgr } = makeManager();
        const diag = mgr.getDiagnostics();
        assert.equal(diag.ok, true);
        assert.ok(Array.isArray(diag.checks));

        const insights = await mgr.aiCopilot.generateInsights({ days: 30, force: true });
        assert.equal(insights.ok, true);
        assert.ok(insights.headline.length > 5);
        assert.ok(Array.isArray(insights.tips));

        const brief = await mgr.aiCopilot.briefRoute({ from: { lat: BASE.lat, lng: BASE.lng, label: 'A' }, to: { lat: north(5000), lng: BASE.lng, label: 'B' } });
        assert.equal(brief.ok, true);
        assert.ok(brief.summary.length > 5);

        const asked = await mgr.aiCopilot.ask({ message: 'สรุปการเดินทางให้หน่อย' });
        assert.equal(asked.ok, true);
        assert.ok(asked.reply.length > 5);
    });

    await check('checkpoint quick toggle, snooze, anti-spam voice gap, smartLookahead & AI control intent work', async () => {
        db().exec('DELETE FROM map_alert_log');
        // Add two nearby checkpoints along the same road (both within 1100 m)
        const cpA = map.upsertHazard({ category: 'checkpoint', name: 'ด่าน A', lat: north(350), lng: BASE.lng });
        const cpB = map.upsertHazard({ category: 'checkpoint', name: 'ด่าน B', lat: north(900), lng: BASE.lng });
        const cpFar = map.upsertHazard({ category: 'checkpoint', name: 'ด่านไกล 2.1กม', lat: north(2100), lng: BASE.lng });
        const cpSide = map.upsertHazard({ category: 'checkpoint', name: 'ด่านถนนคู่ขนาน', lat: north(500), lng: BASE.lng + 0.004 });

        // Smart lookahead: at motorcycle town speed 30 km/h (<45), 2.1 km checkpoint is NOT in lookahead (<=1200m)
        const aheadSlow = map.findHazardsAhead({ lat: BASE.lat, lng: BASE.lng, bearing: 0, speedKmh: 30 });
        assert.ok(aheadSlow.some((h) => h.id === cpA.id), '350m checkpoint included at 30 km/h');
        assert.ok(!aheadSlow.some((h) => h.id === cpFar.id), '2100m checkpoint excluded at 30 km/h');
        const aheadFast = map.findHazardsAhead({ lat: BASE.lat, lng: BASE.lng, bearing: 0, speedKmh: 85 });
        assert.ok(aheadFast.some((h) => h.id === cpFar.id), '2100m checkpoint included at 85 km/h');

        // Anti-spam: 2 checkpoints ahead in the same fix only speak ONCE (not 2x in the same second!)
        const { mgr, natives } = makeManager();
        const t0 = Date.now();
        const r1 = await mgr.evaluateFix({ ts: t0, lat: BASE.lat, lng: BASE.lng, speedKmh: 32, bearing: 0, simulated: true }, { nowMs: t0, force: true });
        const voiceActions1 = r1.actions.filter((a) => a.action === 'voice');
        assert.equal(voiceActions1.length, 1, 'at most 1 voice alert per fix');
        assert.equal(voiceActions1[0].refId, cpA.id, 'nearest checkpoint speaks first');
        assert.ok(!r1.actions.some((a) => a.refId === cpSide.id), 'parallel-road checkpoint dropped by OSRM road check');

        // 30 seconds later (inside 90s voiceMinGapSec): second checkpoint cpB is suppressed!
        const r2 = await mgr.evaluateFix({ ts: t0 + 30000, lat: north(200), lng: BASE.lng, speedKmh: 32, bearing: 0, simulated: true }, { nowMs: t0 + 30000, force: true });
        assert.equal(r2.actions.length, 0, 'second checkpoint inside 90s gap does not spam earphones');

        // 100 seconds later (past 90s voiceMinGapSec): cpB can now speak cleanly
        const r3 = await mgr.evaluateFix({ ts: t0 + 100000, lat: north(350), lng: BASE.lng, speedKmh: 32, bearing: 0, simulated: true }, { nowMs: t0 + 100000, force: true });
        assert.equal(r3.actions.filter((a) => a.refId === cpB.id).length, 1, 'cpB speaks after voiceMinGapSec passes');

        // Quick toggle OFF silences checkpoints completely while keeping cameras enabled
        const offRes = map.applyQuickAlertToggle({ checkpointAlertsEnabled: false }, t0 + 200000);
        assert.equal(offRes.alertStatus.checkpointActive, false);
        assert.equal(offRes.alertStatus.cameraActive, true);
        db().exec('DELETE FROM map_alert_log');
        const rOff = await mgr.evaluateFix({ ts: t0 + 300000, lat: BASE.lat, lng: BASE.lng, speedKmh: 32, bearing: 0, simulated: true }, { nowMs: t0 + 300000, force: true });
        assert.equal(rOff.actions.filter((a) => a.kind === 'checkpoint').length, 0, 'no checkpoint alerts when toggled OFF');

        // Timed snooze for 60 min silences checkpoints until snooze expires
        const snRes = map.applyQuickAlertToggle({ checkpointSnoozeMin: 60 }, t0 + 300000);
        assert.equal(snRes.alertStatus.checkpointSnoozed, true);
        assert.equal(snRes.alertStatus.checkpointActive, false);
        assert.equal(snRes.alertStatus.checkpointSnoozeMinLeft, 60);
        const rSnooze = await mgr.evaluateFix({ ts: t0 + 310000, lat: BASE.lat, lng: BASE.lng, speedKmh: 32, bearing: 0, simulated: true }, { nowMs: t0 + 310000, force: true });
        assert.equal(rSnooze.actions.filter((a) => a.kind === 'checkpoint').length, 0, 'no checkpoint alerts during snooze');

        // AI Map Copilot direct control intent
        const { detectControlIntent } = require('../map-ai-copilot');
        assert.deepEqual(detectControlIntent('ปิดเตือนด่าน'), { type: 'toggle', target: 'checkpoint', enabled: false });
        assert.deepEqual(detectControlIntent('เปิดเตือนด่านตรวจ'), { type: 'toggle', target: 'checkpoint', enabled: true });
        assert.deepEqual(detectControlIntent('พักเตือนด่าน 1 ชม.'), { type: 'snooze_checkpoint', minutes: 60 });
        assert.equal(detectControlIntent('ทางไปนราธิวาสมีด่านไหม'), null, 'question must not trigger toggle');

        const aiCtrl = await mgr.aiCopilot.ask({ message: 'ปิดแจ้งเตือนด่านตรวจให้หน่อย' });
        assert.equal(aiCtrl.ok, true);
        assert.equal(aiCtrl.source, 'map-control');
        assert.equal(aiCtrl.mapAction.type, 'settings_updated');
        assert.equal(aiCtrl.mapAction.alertStatus.checkpointActive, false);

        // Tool action set_alerts
        const toolOn = await mgr.tool({ action: 'set_alerts', target: 'checkpoint', enabled: true });
        assert.equal(toolOn.ok, true);
        assert.equal(toolOn.alertStatus.checkpointActive, true);
        assert.ok(natives.length >= 2);
    });

    console.log(`\npersonal-map: ${passed} checks passed`);
}

function db() { return personalDb.ensureDb(); }

run().then(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(0);
}).catch((err) => {
    console.error('❌', err);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(1);
});
