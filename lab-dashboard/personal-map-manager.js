'use strict';

/**
 * personal-map-manager.js
 * -----------------------------------------------------------------------------
 * Personal Map OS — แผนที่ส่วนตัวของนายท่าน (ทุกอย่างอยู่ในระบบเดียว)
 *
 *   - Hazard pins: กล้องจับความเร็ว / กล้องฝ่าไฟแดง / ด่านตรวจ / ด่านตำรวจ / จุดอันตราย
 *     (ปักเอง + นำเข้าจาก OpenStreetMap Overpass) — ตาราง map_hazards
 *   - Places (บ้าน / บ้านญาติ / ร้านประจำ ...) ใช้ตาราง saved_places เดิมร่วมกัน
 *   - Live alert engine: ทุกพิกัดใหม่จากมือถือ → หาจุดเสี่ยงข้างหน้าตามทิศวิ่งจริง
 *     (ยืนยันด้วย OSRM ว่าอยู่บนถนนที่กำลังวิ่ง) → ขับเร็วเกินกำหนดจะโทรหานายท่าน,
 *     ไม่เร็วจะเตือนด้วยเสียงสั้นๆ, เข้าเขตเมืองจะสรุปด่าน/กล้องในเมือง, ถึงบ้านญาติจะเตือนโน้ต
 *   - Driving Mode hint: บอกแอปมือถือให้ส่งพิกัดถี่ขึ้นขณะขับรถ
 *   - Trips: ตัดทริปอัตโนมัติจาก phone_telemetry เก็บถาวรในตาราง map_trips (ดูย้อนหลัง/replay)
 *   - Route risk scan: เส้นทางขาไป/ขากลับมีกล้อง/ด่านตรงไหนบ้าง (OSRM + projection)
 *   - Departure planner: ต้องออกกี่โมงเพื่อให้ถึงตามเวลา (OSRM × pace ส่วนตัวจากทริปจริง)
 *
 * Storage: ~/.gemini/personal-vault.db (same SQLite file as personal-db-manager)
 */

const personalDb = require('./personal-db-manager');
const { createMapShare } = require('./map-share-manager');
const { createMapAiCopilot } = require('./map-ai-copilot');
const personaManager = require('./persona-manager');

const TRIP_CATEGORIES = {
    work: { icon: '💼', th: 'ทำงาน' },
    family: { icon: '👨‍👩‍👧', th: 'ครอบครัว' },
    errand: { icon: '🛒', th: 'ธุระ/ซื้อของ' },
    travel: { icon: '🧳', th: 'ท่องเที่ยว/ต่างจังหวัด' },
    food: { icon: '🍜', th: 'กินข้าว/คาเฟ่' },
    health: { icon: '🏥', th: 'สุขภาพ/รพ.' },
    other: { icon: '🚗', th: 'ทั่วไป' },
};
const FUEL_BAHT_PER_KM = 3.2;

const {
    ensureDb,
    haversineMeters,
    calculateBearingDeg,
    normalizeBearingDeg,
    bearingToCardinal,
    listSavedPlaces,
    matchSavedPlace,
    loadThaiPlaces,
    getCachedGeocode,
    reverseGeocode,
} = personalDb;

const OSRM_BASE_URL = (process.env.HOMELAB_OSRM_URL || 'https://router.project-osrm.org').replace(/\/+$/, '');
const OVERPASS_URLS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
];
const HTTP_UA = 'HomelabPersonalMap/1.0 (+https://homelab.tail285279.ts.net)';

const HAZARD_CATEGORIES = {
    speed_camera: { icon: '📸', th: 'กล้องจับความเร็ว', group: 'camera' },
    red_light_camera: { icon: '🚦', th: 'กล้องจับฝ่าไฟแดง', group: 'camera' },
    checkpoint: { icon: '🛂', th: 'ด่านตรวจ', group: 'checkpoint' },
    police_check: { icon: '👮', th: 'ด่านตำรวจ', group: 'checkpoint' },
    hazard: { icon: '⚠️', th: 'จุดอันตราย', group: 'hazard' },
};

const DEFAULT_SETTINGS = {
    alertsEnabled: true,
    checkpointAlertsEnabled: true,
    checkpointSnoozeUntil: 0,
    cameraAlertsEnabled: true,
    hazardAlertsEnabled: true,
    cameraLookaheadM: 2000,
    checkpointLookaheadM: 3000,
    hazardLookaheadM: 1000,
    defaultLimitKmh: 90,
    speedToleranceKmh: 0,
    minAlertSpeedKmh: 25,
    cameraAction: 'call', // when speeding: call | voice | notify
    cameraSafeAction: 'voice', // camera ahead but within limit: voice | notify | none
    checkpointAction: 'voice', // call | voice | notify | none
    strictCheckpointAction: 'voice', // severity 3 checkpoints
    hazardAction: 'voice',
    cooldownMin: 15,
    voiceMinGapSec: 90, // anti-spam gap between consecutive non-call spoken alerts (great for earphones/motorcycle)
    smartLookahead: true, // scale checkpoint lookahead down at city/motorcycle speeds (<45 km/h -> <=1.2km)
    checkpointRoadCheck: true, // confirm checkpoint is actually on the active road via OSRM
    maxFixAgeSec: 120,
    useRoadCheck: true,
    cityBriefing: true,
    cityBriefingRadiusKm: 12,
    arrivalReminders: true,
    carBluetooth: [],
    drivingSpeedKmh: 20,
    drivingIntervalSec: 4,
    drivingExitMin: 5,
    privacyCategories: ['home', 'family'],
    osmAutoRefreshDays: 7,
    osmScope: 'th',
    departureBufferMin: 10,
    departureReminderLeadMin: 15,
    checkpointDelayMin: 2,
};
const ACTIONS = ['call', 'voice', 'notify', 'none'];

let tablesReady = false;
function db() {
    const d = ensureDb();
    if (!tablesReady) {
        d.exec(`
            CREATE TABLE IF NOT EXISTS map_hazards (
                id TEXT PRIMARY KEY,
                category TEXT NOT NULL DEFAULT 'speed_camera',
                name TEXT NOT NULL DEFAULT '',
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                heading_deg REAL DEFAULT NULL,
                heading_tol INTEGER NOT NULL DEFAULT 60,
                maxspeed_kmh INTEGER DEFAULT NULL,
                road_ref TEXT NOT NULL DEFAULT '',
                severity INTEGER NOT NULL DEFAULT 2,
                notes TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT 'user',
                osm_ref TEXT DEFAULT NULL,
                user_edited INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                alert INTEGER NOT NULL DEFAULT 1,
                confirm_count INTEGER NOT NULL DEFAULT 0,
                dismiss_count INTEGER NOT NULL DEFAULT 0,
                last_confirmed_at INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL DEFAULT 0
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_map_hazards_osm ON map_hazards(osm_ref) WHERE osm_ref IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_map_hazards_latlng ON map_hazards(lat, lng);

            CREATE TABLE IF NOT EXISTS map_trips (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                start_ts INTEGER NOT NULL UNIQUE,
                end_ts INTEGER NOT NULL,
                start_lat REAL NOT NULL, start_lng REAL NOT NULL,
                end_lat REAL NOT NULL, end_lng REAL NOT NULL,
                start_label TEXT NOT NULL DEFAULT '',
                end_label TEXT NOT NULL DEFAULT '',
                start_place_id TEXT DEFAULT NULL,
                end_place_id TEXT DEFAULT NULL,
                distance_km REAL NOT NULL DEFAULT 0,
                duration_min REAL NOT NULL DEFAULT 0,
                moving_min REAL NOT NULL DEFAULT 0,
                max_speed_kmh REAL DEFAULT NULL,
                avg_speed_kmh REAL DEFAULT NULL,
                points INTEGER NOT NULL DEFAULT 0,
                polyline_json TEXT NOT NULL DEFAULT '[]',
                osrm_duration_min REAL DEFAULT NULL,
                osrm_distance_km REAL DEFAULT NULL,
                alerts_count INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_map_trips_start ON map_trips(start_ts DESC);

            CREATE TABLE IF NOT EXISTS map_alert_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                kind TEXT NOT NULL,
                level TEXT NOT NULL DEFAULT 'soft',
                ref_id TEXT NOT NULL DEFAULT '',
                action TEXT NOT NULL DEFAULT '',
                distance_m INTEGER DEFAULT NULL,
                speed_kmh REAL DEFAULT NULL,
                limit_kmh REAL DEFAULT NULL,
                lat REAL DEFAULT NULL,
                lng REAL DEFAULT NULL,
                message TEXT NOT NULL DEFAULT '',
                result_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_map_alert_ref ON map_alert_log(ref_id, ts DESC);
            CREATE INDEX IF NOT EXISTS idx_map_alert_ts ON map_alert_log(ts DESC);

            CREATE TABLE IF NOT EXISTS map_kv (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL DEFAULT 'null',
                updated_at INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS map_ai_chat (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                role TEXT NOT NULL,
                text TEXT NOT NULL DEFAULT '',
                action_json TEXT DEFAULT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_map_ai_chat_ts ON map_ai_chat(ts DESC);

            CREATE TABLE IF NOT EXISTS map_3d_buildings (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL DEFAULT '',
                building_type TEXT NOT NULL DEFAULT '',
                roof_type TEXT NOT NULL DEFAULT '',
                height_m REAL DEFAULT NULL,
                wall_color TEXT NOT NULL DEFAULT '',
                roof_color TEXT NOT NULL DEFAULT '',
                model_url TEXT NOT NULL DEFAULT '',
                model_scale REAL NOT NULL DEFAULT 1.0,
                model_rot REAL NOT NULL DEFAULT 0.0,
                geom_json TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL DEFAULT 0
            );
        `);
        const b3dCols = new Set(d.prepare('PRAGMA table_info(map_3d_buildings)').all().map((c) => c.name));
        if (!b3dCols.has('geom_json')) {
            try { d.exec("ALTER TABLE map_3d_buildings ADD COLUMN geom_json TEXT NOT NULL DEFAULT ''"); } catch (_) {}
        }
        const tripCols = new Set(d.prepare('PRAGMA table_info(map_trips)').all().map((c) => c.name));
        for (const [col, def] of [
            ['title', "TEXT NOT NULL DEFAULT ''"],
            ['category', "TEXT NOT NULL DEFAULT ''"],
            ['notes', "TEXT NOT NULL DEFAULT ''"],
            ['tags_json', "TEXT NOT NULL DEFAULT '[]'"],
            ['fuel_cost_thb', 'REAL DEFAULT NULL'],
            ['ai_summary', "TEXT NOT NULL DEFAULT ''"],
            ['via_label', "TEXT NOT NULL DEFAULT ''"],
        ]) {
            if (!tripCols.has(col)) d.exec(`ALTER TABLE map_trips ADD COLUMN ${col} ${def}`);
        }
        tablesReady = true;
    }
    return d;
}

// ── small helpers ────────────────────────────────────────────────────────────
function num(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function round(v, d = 1) { const f = 10 ** d; return Math.round(v * f) / f; }
function angleDiff(a, b) { const d = Math.abs((((a - b) % 360) + 540) % 360 - 180); return d; }
function parseJson(s, fb) { try { return s ? JSON.parse(s) : fb; } catch (_) { return fb; } }
function kvGet(key, fb = null) {
    const r = db().prepare('SELECT value_json FROM map_kv WHERE key = ?').get(key);
    return r ? parseJson(r.value_json, fb) : fb;
}
function kvSet(key, value) {
    db().prepare(`INSERT INTO map_kv (key, value_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
        .run(key, JSON.stringify(value), Date.now());
}
function fmtKm(m) {
    if (m == null) return '';
    if (m < 1000) return `${Math.round(m / 10) * 10} เมตร`;
    return `${round(m / 1000, 1)} กิโลเมตร`;
}
const TZ_MS = 7 * 3600 * 1000;
function bkkHHMM(ts) {
    const d = new Date(ts + TZ_MS);
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
function bkkDateLabel(ts) {
    const d = new Date(ts + TZ_MS);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
function bkkIso(ts) { return `${bkkDateLabel(ts)}T${bkkHHMM(ts)}:00+07:00`; }

async function fetchJson(url, { method = 'GET', body = null, headers = {}, timeoutMs = 8000, fetchImpl = null } = {}) {
    const f = fetchImpl || fetch;
    const resp = await f(url, {
        method,
        body,
        headers: { 'User-Agent': HTTP_UA, Accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
}

// Local equirectangular projection (metres) around a reference latitude
function projector(lat0) {
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
    const ky = 110540;
    return (lat, lng) => [lng * kx, lat * ky];
}

function pointSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    return { dist: Math.hypot(px - cx, py - cy), t };
}

// Ramer–Douglas–Peucker on [lat,lng,...] tuples (keeps extra fields of kept points)
function simplifyPath(points, epsilonM = 12) {
    if (!Array.isArray(points) || points.length <= 2) return points || [];
    const proj = projector(points[0][0]);
    const xy = points.map((p) => proj(p[0], p[1]));
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
        const [s, e] = stack.pop();
        let maxD = 0;
        let idx = -1;
        for (let i = s + 1; i < e; i++) {
            const d = pointSegment(xy[i][0], xy[i][1], xy[s][0], xy[s][1], xy[e][0], xy[e][1]).dist;
            if (d > maxD) { maxD = d; idx = i; }
        }
        if (idx > 0 && maxD > epsilonM) {
            keep[idx] = 1;
            stack.push([s, idx], [idx, e]);
        }
    }
    return points.filter((_, i) => keep[i]);
}

// ── Settings ─────────────────────────────────────────────────────────────────
function sanitizeSettings(patch = {}, base = DEFAULT_SETTINGS) {
    const out = { ...DEFAULT_SETTINGS, ...base };
    const p = patch && typeof patch === 'object' ? patch : {};
    const numKeys = {
        cameraLookaheadM: [300, 6000], checkpointLookaheadM: [300, 10000], hazardLookaheadM: [200, 5000],
        defaultLimitKmh: [30, 160], speedToleranceKmh: [-20, 30], minAlertSpeedKmh: [0, 80],
        cooldownMin: [1, 240], voiceMinGapSec: [0, 600], maxFixAgeSec: [20, 900], cityBriefingRadiusKm: [2, 40],
        drivingSpeedKmh: [5, 60], drivingIntervalSec: [2, 30], drivingExitMin: [1, 30],
        osmAutoRefreshDays: [0, 90], departureBufferMin: [0, 120], departureReminderLeadMin: [0, 120],
        checkpointDelayMin: [0, 15],
    };
    for (const [k, [lo, hi]] of Object.entries(numKeys)) {
        if (p[k] !== undefined && num(p[k]) != null) out[k] = clamp(num(p[k]), lo, hi);
    }
    if (p.checkpointSnoozeUntil !== undefined) {
        const sn = num(p.checkpointSnoozeUntil);
        out.checkpointSnoozeUntil = sn != null && sn > 0 ? Math.round(sn) : 0;
    }
    for (const k of [
        'alertsEnabled', 'checkpointAlertsEnabled', 'cameraAlertsEnabled', 'hazardAlertsEnabled',
        'smartLookahead', 'checkpointRoadCheck', 'useRoadCheck', 'cityBriefing', 'arrivalReminders',
    ]) {
        if (p[k] !== undefined) out[k] = !!p[k];
    }
    for (const k of ['cameraAction', 'cameraSafeAction', 'checkpointAction', 'strictCheckpointAction', 'hazardAction']) {
        if (p[k] !== undefined && ACTIONS.includes(p[k])) out[k] = p[k];
    }
    if (p.osmScope !== undefined && ['th', 'south', 'off'].includes(p.osmScope)) out.osmScope = p.osmScope;
    if (p.carBluetooth !== undefined) {
        const list = Array.isArray(p.carBluetooth) ? p.carBluetooth : String(p.carBluetooth || '').split(',');
        out.carBluetooth = list.map((s) => String(s || '').trim().slice(0, 60)).filter(Boolean).slice(0, 10);
    }
    if (p.privacyCategories !== undefined && Array.isArray(p.privacyCategories)) {
        out.privacyCategories = p.privacyCategories.map((s) => String(s || '').trim().slice(0, 24)).filter(Boolean).slice(0, 12);
    }
    return out;
}
function getSettings() { return sanitizeSettings(kvGet('settings', {}) || {}, kvGet('settings', {}) || {}); }
function updateSettings(patch = {}) {
    const next = sanitizeSettings(patch, getSettings());
    kvSet('settings', next);
    return next;
}
function computeAlertStatus(s = getSettings(), nowMs = Date.now()) {
    const snoozeUntil = Number(s.checkpointSnoozeUntil) || 0;
    const snoozed = snoozeUntil > nowMs;
    const snoozeMinLeft = snoozed ? Math.ceil((snoozeUntil - nowMs) / 60000) : 0;
    const checkpointActionOn = s.checkpointAction !== 'none' || s.strictCheckpointAction !== 'none';
    const cameraActionOn = s.cameraAction !== 'none' || s.cameraSafeAction !== 'none';
    const hazardActionOn = s.hazardAction !== 'none';
    return {
        alertsEnabled: !!s.alertsEnabled,
        checkpointEnabled: !!s.checkpointAlertsEnabled,
        checkpointSnoozed: snoozed,
        checkpointSnoozeUntil: snoozed ? snoozeUntil : 0,
        checkpointSnoozeMinLeft: snoozeMinLeft,
        checkpointSnoozeUntilHHMM: snoozed ? bkkHHMM(snoozeUntil) : '',
        checkpointActive: !!s.alertsEnabled && !!s.checkpointAlertsEnabled && !snoozed && checkpointActionOn,
        cameraEnabled: !!s.cameraAlertsEnabled,
        cameraActive: !!s.alertsEnabled && !!s.cameraAlertsEnabled && cameraActionOn,
        hazardEnabled: !!s.hazardAlertsEnabled,
        hazardActive: !!s.alertsEnabled && !!s.hazardAlertsEnabled && hazardActionOn,
        voiceMinGapSec: s.voiceMinGapSec,
        smartLookahead: !!s.smartLookahead,
    };
}
function applyQuickAlertToggle(input = {}, nowMs = Date.now()) {
    const patch = {};
    if (input.alertsEnabled !== undefined) patch.alertsEnabled = !!input.alertsEnabled;
    if (input.checkpointAlertsEnabled !== undefined) {
        patch.checkpointAlertsEnabled = !!input.checkpointAlertsEnabled;
        patch.checkpointSnoozeUntil = 0; // explicit ON/OFF clears any active snooze timer
    }
    if (input.checkpointSnoozeMin !== undefined && input.checkpointSnoozeMin !== null && input.checkpointSnoozeMin !== '') {
        const mins = clamp(Math.round(Number(input.checkpointSnoozeMin) || 0), 0, 1440);
        if (mins > 0) {
            patch.checkpointAlertsEnabled = true;
            patch.checkpointSnoozeUntil = nowMs + mins * 60000;
        } else {
            patch.checkpointSnoozeUntil = 0;
            if (patch.checkpointAlertsEnabled === undefined) patch.checkpointAlertsEnabled = true;
        }
    }
    if (input.cameraAlertsEnabled !== undefined) patch.cameraAlertsEnabled = !!input.cameraAlertsEnabled;
    if (input.hazardAlertsEnabled !== undefined) patch.hazardAlertsEnabled = !!input.hazardAlertsEnabled;
    const settings = updateSettings(patch);
    const alertStatus = computeAlertStatus(settings, nowMs);
    return { ok: true, settings, alertStatus };
}

// ── Hazards CRUD ─────────────────────────────────────────────────────────────
function hazardRow(r) {
    if (!r) return null;
    const cat = HAZARD_CATEGORIES[r.category] || HAZARD_CATEGORIES.hazard;
    return {
        ...r,
        kind: 'hazard',
        icon: cat.icon,
        category_th: cat.th,
        group: cat.group,
        active: !!r.active,
        alert: !!r.alert,
        user_edited: !!r.user_edited,
    };
}

function listHazards({ bbox = null, category = '', includeInactive = false, limit = 5000 } = {}) {
    const where = [];
    const args = [];
    if (!includeInactive) where.push('active = 1');
    if (category && HAZARD_CATEGORIES[category]) { where.push('category = ?'); args.push(category); }
    if (bbox && [bbox.south, bbox.west, bbox.north, bbox.east].every((v) => num(v) != null)) {
        where.push('lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?');
        args.push(num(bbox.south), num(bbox.north), num(bbox.west), num(bbox.east));
    }
    const sql = `SELECT * FROM map_hazards ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC LIMIT ?`;
    args.push(clamp(num(limit) || 5000, 1, 20000));
    return db().prepare(sql).all(...args).map(hazardRow);
}

function getHazard(id) {
    return hazardRow(db().prepare('SELECT * FROM map_hazards WHERE id = ?').get(String(id || '')));
}

function upsertHazard(input = {}) {
    const d = db();
    const id = String(input.id || '').trim();
    const existing = id ? d.prepare('SELECT * FROM map_hazards WHERE id = ?').get(id) : null;
    const pick = (k, fb) => (input[k] !== undefined ? input[k] : (existing ? existing[k] : fb));
    const lat = num(pick('lat', null));
    const lng = num(pick('lng', null));
    if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('พิกัด lat/lng ไม่ถูกต้องครับ');
    const category = HAZARD_CATEGORIES[pick('category', 'speed_camera')] ? pick('category', 'speed_camera') : 'hazard';
    const heading = input.heading_deg === '' || input.heading_deg === null ? null : num(pick('heading_deg', null));
    const maxspeed = input.maxspeed_kmh === '' || input.maxspeed_kmh === null ? null : num(pick('maxspeed_kmh', null));
    const now = Date.now();
    const row = {
        id: id || `hz_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        category,
        name: String(pick('name', '') || '').trim().slice(0, 100),
        lat,
        lng,
        heading_deg: heading == null ? null : normalizeBearingDeg(heading),
        heading_tol: clamp(num(pick('heading_tol', 60)) || 60, 15, 180),
        maxspeed_kmh: maxspeed == null ? null : clamp(Math.round(maxspeed), 10, 200),
        road_ref: String(pick('road_ref', '') || '').trim().slice(0, 80),
        severity: clamp(Math.round(num(pick('severity', 2)) || 2), 1, 3),
        notes: String(pick('notes', '') || '').trim().slice(0, 500),
        source: existing ? existing.source : String(input.source || 'user').slice(0, 16),
        osm_ref: existing ? existing.osm_ref : (input.osm_ref || null),
        user_edited: existing ? (input._fromOsm ? existing.user_edited : 1) : (input._fromOsm ? 0 : 1),
        active: pick('active', 1) ? 1 : 0,
        alert: pick('alert', 1) ? 1 : 0,
        created_at: existing ? existing.created_at : now,
        updated_at: now,
    };
    d.prepare(`
        INSERT INTO map_hazards (id, category, name, lat, lng, heading_deg, heading_tol, maxspeed_kmh, road_ref, severity,
            notes, source, osm_ref, user_edited, active, alert, created_at, updated_at)
        VALUES (@id, @category, @name, @lat, @lng, @heading_deg, @heading_tol, @maxspeed_kmh, @road_ref, @severity,
            @notes, @source, @osm_ref, @user_edited, @active, @alert, @created_at, @updated_at)
        ON CONFLICT(id) DO UPDATE SET
            category = excluded.category, name = excluded.name, lat = excluded.lat, lng = excluded.lng,
            heading_deg = excluded.heading_deg, heading_tol = excluded.heading_tol, maxspeed_kmh = excluded.maxspeed_kmh,
            road_ref = excluded.road_ref, severity = excluded.severity, notes = excluded.notes,
            user_edited = excluded.user_edited, active = excluded.active, alert = excluded.alert,
            updated_at = excluded.updated_at
    `).run(row);
    return getHazard(row.id);
}

function deleteHazard(id) {
    const d = db();
    const row = d.prepare('SELECT source FROM map_hazards WHERE id = ?').get(String(id || ''));
    if (!row) return { ok: false, error: 'ไม่พบจุดนี้ครับ' };
    if (row.source === 'osm') {
        // Keep a tombstone so the next OSM refresh does not resurrect it
        d.prepare('UPDATE map_hazards SET active = 0, user_edited = 1, updated_at = ? WHERE id = ?').run(Date.now(), id);
        return { ok: true, deleted: 1, tombstoned: true };
    }
    const info = d.prepare('DELETE FROM map_hazards WHERE id = ?').run(String(id));
    return { ok: true, deleted: Number(info.changes || 0) };
}

function hazardFeedback(id, vote) {
    const d = db();
    const h = d.prepare('SELECT * FROM map_hazards WHERE id = ?').get(String(id || ''));
    if (!h) return { ok: false, error: 'ไม่พบจุดนี้ครับ' };
    const now = Date.now();
    if (vote === 'confirm') {
        d.prepare('UPDATE map_hazards SET confirm_count = confirm_count + 1, last_confirmed_at = ?, active = 1, updated_at = ? WHERE id = ?').run(now, now, h.id);
    } else if (vote === 'dismiss') {
        const dismiss = h.dismiss_count + 1;
        // Two "ไม่มีแล้ว" votes beyond confirmations retire the point (kept as tombstone)
        const retire = dismiss - h.confirm_count >= 2;
        d.prepare('UPDATE map_hazards SET dismiss_count = ?, active = ?, user_edited = 1, updated_at = ? WHERE id = ?')
            .run(dismiss, retire ? 0 : h.active, now, h.id);
    } else {
        return { ok: false, error: 'vote ต้องเป็น confirm หรือ dismiss' };
    }
    return { ok: true, hazard: getHazard(h.id) };
}

// ── OSM / Overpass import ────────────────────────────────────────────────────
const OSM_SCOPES = {
    th: { area: '', filter: '(5.6,97.3,20.5,105.7)', label: 'ทั่วประเทศไทย (+แนวชายแดน)' },
    south: { area: '', filter: '(5.5,98.0,9.5,102.2)', label: 'ภาคใต้' },
};

function parseOsmDirection(v) {
    if (v == null) return null;
    const s = String(v).trim().toUpperCase();
    const n = Number(s);
    if (Number.isFinite(n)) return normalizeBearingDeg(n);
    const map = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
    return map[s] != null ? map[s] : null;
}

function parseMaxspeed(v) {
    const m = String(v || '').match(/(\d{2,3})/);
    return m ? Number(m[1]) : null;
}

function osmElementsToHazards(elements = []) {
    const nodes = new Map();
    for (const e of elements) if (e.type === 'node') nodes.set(e.id, e);
    const out = [];
    const deviceNodes = new Set();
    for (const e of elements) {
        if (e.type !== 'relation') continue;
        const t = e.tags || {};
        if (t.type !== 'enforcement') continue;
        const mem = (role) => (e.members || []).find((m) => m.role === role && m.type === 'node');
        const dev = mem('device');
        const from = mem('from');
        const to = mem('to');
        const anchor = nodes.get((dev || from || to || {}).ref);
        if (!anchor || anchor.lat == null) continue;
        if (dev) deviceNodes.add(dev.ref);
        const fromN = from && nodes.get(from.ref);
        const toN = to && nodes.get(to.ref);
        const heading = fromN && toN && fromN.lat != null && toN.lat != null
            ? calculateBearingDeg(fromN.lat, fromN.lon, toN.lat, toN.lon) : null;
        const enf = String(t.enforcement || 'maxspeed');
        out.push({
            osm_ref: `r${e.id}`,
            category: enf === 'traffic_signals' ? 'red_light_camera' : 'speed_camera',
            name: t.name && !/^[NSEW]\s*->/i.test(t.name) ? t.name : '',
            lat: anchor.lat,
            lng: anchor.lon,
            heading_deg: heading,
            maxspeed_kmh: parseMaxspeed(t.maxspeed || (anchor.tags || {}).maxspeed),
            severity: 2,
        });
    }
    for (const e of elements) {
        if (e.type !== 'node' || !e.tags || deviceNodes.has(e.id)) continue;
        const t = e.tags;
        let category = null;
        let severity = 2;
        if (t.highway === 'speed_camera') category = 'speed_camera';
        else if (t.highway === 'traffic_signals' && t.enforcement) category = 'red_light_camera';
        else if (t.police === 'checkpoint') category = 'police_check';
        else if (t.military === 'checkpoint' || t.barrier === 'checkpoint') category = 'checkpoint';
        if (!category) continue;
        if (t.barrier === 'border_control') severity = 3;
        out.push({
            osm_ref: `n${e.id}`,
            category,
            name: String(t['name:th'] || t.name || '').trim(),
            lat: e.lat,
            lng: e.lon,
            heading_deg: parseOsmDirection(t.direction),
            maxspeed_kmh: parseMaxspeed(t.maxspeed),
            severity,
        });
    }
    return out;
}

async function importOsmHazards({ scope = 'th', fetchImpl = null } = {}) {
    const sc = OSM_SCOPES[scope] || OSM_SCOPES.th;
    const f = sc.filter;
    const query = `[out:json][timeout:90];${sc.area}(` +
        `node["highway"="speed_camera"]${f};` +
        `node["highway"="traffic_signals"]["enforcement"]${f};` +
        `node["military"="checkpoint"]${f};` +
        `node["police"="checkpoint"]${f};` +
        `node["barrier"="checkpoint"]${f};` +
        `relation["type"="enforcement"]${f};` +
        `);out body;>;out skel qt;`;
    let data = null;
    const errors = [];
    for (const url of OVERPASS_URLS) {
        try {
            data = await fetchJson(url, {
                method: 'POST',
                body: new URLSearchParams({ data: query }).toString(),
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                timeoutMs: 100000,
                fetchImpl,
            });
            if (data && Array.isArray(data.elements) && !(data.remark && /error|timed out/i.test(data.remark))) break;
            errors.push(`${new URL(url).host}: ${(data && data.remark) || 'no elements'}`);
            data = null;
        } catch (err) { errors.push(`${new URL(url).host}: ${err.message}`); data = null; }
    }
    if (!data) return { ok: false, error: `Overpass ไม่ตอบสนอง (${errors.join(' | ')})` };

    const items = osmElementsToHazards(data.elements);
    const d = db();
    const seen = new Set();
    let added = 0;
    let updated = 0;
    let keptUserEdits = 0;
    d.exec('BEGIN');
    try {
        for (const it of items) {
            seen.add(it.osm_ref);
            const ex = d.prepare('SELECT id, user_edited FROM map_hazards WHERE osm_ref = ?').get(it.osm_ref);
            if (ex && ex.user_edited) { keptUserEdits += 1; continue; }
            if (ex) {
                d.prepare(`UPDATE map_hazards SET category = ?, name = CASE WHEN ? <> '' THEN ? ELSE name END, lat = ?, lng = ?,
                    heading_deg = ?, maxspeed_kmh = ?, updated_at = ? WHERE id = ?`)
                    .run(it.category, it.name, it.name, it.lat, it.lng, it.heading_deg, it.maxspeed_kmh, Date.now(), ex.id);
                updated += 1;
            } else {
                upsertHazard({ ...it, source: 'osm', _fromOsm: true });
                added += 1;
            }
        }
        // Remove OSM points that disappeared upstream (only those never touched by นายท่าน)
        let removed = 0;
        if (scope === 'th' && items.length > 50) {
            const stale = d.prepare("SELECT id, osm_ref FROM map_hazards WHERE source = 'osm' AND user_edited = 0").all()
                .filter((r) => r.osm_ref && !seen.has(r.osm_ref));
            for (const r of stale) { d.prepare('DELETE FROM map_hazards WHERE id = ?').run(r.id); removed += 1; }
        }
        d.exec('COMMIT');
        const result = { ok: true, scope, scopeLabel: sc.label, fetched: items.length, added, updated, removed, keptUserEdits, at: Date.now() };
        kvSet('osm_import', result);
        return result;
    } catch (err) {
        try { d.exec('ROLLBACK'); } catch (_) {}
        return { ok: false, error: err.message };
    }
}

// ── OSRM ─────────────────────────────────────────────────────────────────────
async function osrmRoute(points, { bearing = null, overview = 'full', steps = false, fetchImpl = null, timeoutMs = 7000 } = {}) {
    const coords = points.map((p) => `${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`).join(';');
    const params = new URLSearchParams({ overview: overview === false ? 'false' : overview, geometries: 'geojson', steps: steps ? 'true' : 'false', alternatives: 'false' });
    if (bearing != null) params.set('bearings', [`${Math.round(normalizeBearingDeg(bearing))},50`, ...points.slice(1).map(() => '')].join(';'));
    const data = await fetchJson(`${OSRM_BASE_URL}/route/v1/driving/${coords}?${params}`, { timeoutMs, fetchImpl });
    if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || !data.routes.length) {
        throw new Error(`OSRM: ${(data && (data.message || data.code)) || 'no route'}`);
    }
    return data.routes[0];
}

function osrmStepToThai(step) {
    const m = (step && step.maneuver) || {};
    const type = m.type || 'continue';
    const mod = m.modifier || '';
    const road = step && step.name && String(step.name).trim() ? String(step.name).trim() : '';
    const into = road ? `เข้าสู่ ${road}` : '';
    if (type === 'arrive') return { icon: '🏁', text: `ถึงปลายทาง${mod === 'left' ? 'ด้านซ้าย' : mod === 'right' ? 'ด้านขวา' : ''}` };
    if (type === 'depart') return { icon: '🚗', text: `ออกเดินทาง${into ? ' ' + into : ''}` };
    if (type === 'roundabout' || type === 'rotary') {
        const ex = m.exit ? `ออกทางออกที่ ${m.exit}` : 'วนตามวงเวียน';
        return { icon: '🔄', text: `เข้าวงเวียน ${ex}${into ? ' ' + into : ''}` };
    }
    if (mod === 'uturn') return { icon: '↺', text: `กลับรถ${into ? ' ' + into : ''}` };
    if (mod === 'sharp left') return { icon: '↰', text: `เลี้ยวซ้ายหักศอก${into ? ' ' + into : ''}` };
    if (mod === 'left') return { icon: '↰', text: `เลี้ยวซ้าย${into ? ' ' + into : ''}` };
    if (mod === 'slight left') return { icon: '↖️', text: `เบี่ยงซ้าย${into ? ' ' + into : ''}` };
    if (mod === 'sharp right') return { icon: '↱', text: `เลี้ยวขวาหักศอก${into ? ' ' + into : ''}` };
    if (mod === 'right') return { icon: '↱', text: `เลี้ยวขวา${into ? ' ' + into : ''}` };
    if (mod === 'slight right') return { icon: '↗️', text: `เบี่ยงขวา${into ? ' ' + into : ''}` };
    return { icon: '⬆️', text: `ขับตรงไป${road ? 'ตาม ' + road : ''}` };
}

async function navigateTurnByTurn({ from = 'current', to, fetchImpl = null } = {}) {
    if (!to) return { ok: false, error: 'กรุณาระบุปลายทางครับ' };
    const a = await resolveLocation(from, { fetchImpl });
    if (!a.ok) return a;
    const b = await resolveLocation(to, { fetchImpl });
    if (!b.ok) return b;
    const route = await osrmRoute([a, b], { overview: 'full', steps: true, fetchImpl, timeoutMs: 12000 });
    const coords = (route.geometry && route.geometry.coordinates) || [];
    const rawSteps = (route.legs || []).flatMap((l) => l.steps || []);
    const steps = rawSteps.map((s) => {
        const th = osrmStepToThai(s);
        return {
            type: (s.maneuver && s.maneuver.type) || 'continue',
            modifier: (s.maneuver && s.maneuver.modifier) || '',
            location: (s.maneuver && s.maneuver.location) || coords[0],
            distance: Math.round(s.distance || 0),
            duration: Math.round(s.duration || 0),
            name: String(s.name || ''),
            icon: th.icon,
            instruction_th: th.text,
        };
    });
    const hazards = hazardsAlongRoute(coords, listHazards({}));
    return {
        ok: true,
        from: a,
        to: b,
        coords,
        distance_m: Math.round(route.distance || 0),
        duration_s: Math.round(route.duration || 0),
        steps,
        hazards,
    };
}

// ── 3D City Builder Building Persistence ─────────────────────────────────────
const ALLOWED_3D_TYPES = new Set(['', 'house', 'shophouse', 'civic', 'mosque', 'hospital', 'market', 'small', 'home', 'work']);
const ALLOWED_3D_ROOFS = new Set(['', 'hip', 'gable', 'thai', 'flat', 'dome']);

function sanitizeHexColor(v) {
    const s = String(v || '').trim();
    return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '';
}

function sanitizeModelUrl(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    if (s.startsWith('/data/models/') || s.startsWith('/api/3d-vault/')) return s.slice(0, 260);
    return '';
}

function sanitizeGeomJson(v) {
    if (!v) return '';
    try {
        const obj = typeof v === 'string' ? JSON.parse(v) : v;
        if (!obj || typeof obj !== 'object') return '';
        const lng = Number(obj.lng), lat = Number(obj.lat);
        const w = Math.max(3, Math.min(80, Number(obj.w || 12)));
        const d = Math.max(3, Math.min(80, Number(obj.d || 9)));
        const rot = ((Number(obj.rot || 0) || 0) % 360 + 360) % 360;
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return '';
        return JSON.stringify({ lng: +lng.toFixed(6), lat: +lat.toFixed(6), w: +w.toFixed(1), d: +d.toFixed(1), rot: +rot.toFixed(1) });
    } catch (_) {
        return '';
    }
}

function list3dBuildings() {
    const rows = db().prepare('SELECT * FROM map_3d_buildings ORDER BY updated_at DESC').all();
    const out = {};
    for (const r of rows) {
        let customGeom = null;
        if (r.geom_json) {
            try { customGeom = JSON.parse(r.geom_json); } catch (_) {}
        }
        out[r.id] = {
            ...(r.name ? { n: r.name } : {}),
            ...(r.building_type ? { type: r.building_type } : {}),
            ...(r.roof_type ? { roof: r.roof_type } : {}),
            ...(r.height_m != null ? { h: r.height_m } : {}),
            ...(r.wall_color ? { wallColor: r.wall_color, c: r.wall_color } : {}),
            ...(r.roof_color ? { roofColor: r.roof_color } : {}),
            ...(r.model_url ? { modelUrl: r.model_url } : {}),
            ...(customGeom ? { customGeom } : {}),
            modelScale: r.model_scale ?? 1.0,
            modelRot: r.model_rot ?? 0.0,
            updatedAt: r.updated_at,
        };
    }
    return out;
}

function upsert3dBuilding(payload = {}) {
    const id = String(payload.id || '').trim().slice(0, 64);
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) return { ok: false, error: 'รหัสอาคารไม่ถูกต้อง' };
    const name = String(payload.n || payload.name || '').trim().slice(0, 120);
    const btype = ALLOWED_3D_TYPES.has(String(payload.type || '')) ? String(payload.type || '') : '';
    const rtype = ALLOWED_3D_ROOFS.has(String(payload.roof || '')) ? String(payload.roof || '') : '';
    const hVal = payload.h != null ? Math.max(2.5, Math.min(80, Number(payload.h))) : null;
    const wallColor = sanitizeHexColor(payload.wallColor || payload.c);
    const roofColor = sanitizeHexColor(payload.roofColor);
    const modelUrl = sanitizeModelUrl(payload.modelUrl);
    const modelScale = Math.max(0.1, Math.min(10, Number(payload.modelScale || 1.0) || 1.0));
    const modelRot = ((Number(payload.modelRot || 0) || 0) % 360 + 360) % 360;
    const geomJson = sanitizeGeomJson(payload.customGeom || payload.geom_json);
    const now = Date.now();
    db().prepare(`INSERT INTO map_3d_buildings
        (id, name, building_type, roof_type, height_m, wall_color, roof_color, model_url, model_scale, model_rot, geom_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            name=excluded.name, building_type=excluded.building_type, roof_type=excluded.roof_type,
            height_m=excluded.height_m, wall_color=excluded.wall_color, roof_color=excluded.roof_color,
            model_url=excluded.model_url, model_scale=excluded.model_scale, model_rot=excluded.model_rot,
            geom_json=CASE WHEN excluded.geom_json != '' THEN excluded.geom_json ELSE map_3d_buildings.geom_json END,
            updated_at=excluded.updated_at`)
        .run(id, name, btype, rtype, Number.isFinite(hVal) ? hVal : null, wallColor, roofColor, modelUrl, modelScale, modelRot, geomJson, now);
    return { ok: true, id, updatedAt: now };
}

function delete3dBuilding(id) {
    const clean = String(id || '').trim();
    if (!clean) return { ok: false, error: 'missing id' };
    const r = db().prepare('DELETE FROM map_3d_buildings WHERE id = ?').run(clean);
    return { ok: true, deleted: r.changes > 0 };
}

// ── Location resolving (ต้นทาง/ปลายทางจากข้อความ) ────────────────────────────
function latestFix() {
    const r = db().prepare(`SELECT ts, lat, lng, accuracy_m, speed_mps, bearing FROM phone_telemetry
        WHERE lat IS NOT NULL AND lng IS NOT NULL ORDER BY ts DESC LIMIT 1`).get();
    return r || null;
}

function stripThaiPrefix(s) {
    return String(s || '').trim().toLowerCase()
        .replace(/^(?:ไป|ที่|ถึง)\s*/, '')
        .replace(/^(?:ตัวเมือง|อำเภอเมือง|เมือง|อำเภอ|อ\.|จังหวัด|จ\.)\s*/, '')
        .trim();
}

let lastNominatimSearchAt = 0;
async function resolveLocation(spec, { allowNetwork = true, fetchImpl = null } = {}) {
    if (spec && typeof spec === 'object' && num(spec.lat) != null && num(spec.lng) != null) {
        return { ok: true, lat: num(spec.lat), lng: num(spec.lng), label: String(spec.label || spec.name || `${num(spec.lat).toFixed(4)}, ${num(spec.lng).toFixed(4)}`), source: 'coords' };
    }
    const raw = String((spec && typeof spec === 'object' ? (spec.query || spec.name) : spec) || '').trim();
    if (!raw || /^(current|here|me|ที่นี่|ตรงนี้|ตำแหน่งปัจจุบัน|ตอนนี้|จุดปัจจุบัน)$/i.test(raw)) {
        const fx = latestFix();
        if (!fx) return { ok: false, error: 'ยังไม่มีพิกัด GPS ล่าสุดจากมือถือครับ' };
        const saved = matchSavedPlace(fx.lat, fx.lng);
        return { ok: true, lat: fx.lat, lng: fx.lng, label: saved ? saved.name : 'ตำแหน่งปัจจุบัน', source: 'gps', fixTs: fx.ts };
    }
    const m = raw.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
    if (m) return { ok: true, lat: Number(m[1]), lng: Number(m[2]), label: raw, source: 'coords' };
    if (/^place:/i.test(raw)) {
        const p = listSavedPlaces().find((x) => x.id === raw.slice(6));
        if (p) return { ok: true, lat: p.lat, lng: p.lng, label: p.name, placeId: p.id, source: 'saved_place' };
    }
    if (/^hazard:/i.test(raw)) {
        const h = getHazard(raw.slice(7));
        if (h) return { ok: true, lat: h.lat, lng: h.lng, label: h.name || h.category_th, source: 'hazard' };
    }
    const q = stripThaiPrefix(raw);
    const places = listSavedPlaces();
    if (/^(home|บ้าน|บ้านผม|บ้านเรา)$/i.test(q)) {
        const home = places.find((p) => p.category === 'home');
        if (home) return { ok: true, lat: home.lat, lng: home.lng, label: home.name, placeId: home.id, source: 'saved_place' };
    }
    const exact = places.find((p) => p.name.toLowerCase() === q);
    const partial = exact || places.find((p) => p.name.toLowerCase().includes(q) || (q.length >= 3 && q.includes(p.name.toLowerCase())));
    if (partial) return { ok: true, lat: partial.lat, lng: partial.lng, label: partial.name, placeId: partial.id, source: 'saved_place' };

    const thai = loadThaiPlaces();
    const cands = thai.filter((t) => {
        const names = [t.name_th, t.name_en, t.province_th].map((x) => stripThaiPrefix(x));
        return names.some((n) => n && (n === q || n.replace(/\s+/g, '') === q.replace(/\s+/g, '')));
    }).sort((a, b) => (a.tier || 3) - (b.tier || 3));
    if (cands.length) {
        const t = cands[0];
        return { ok: true, lat: t.lat, lng: t.lng, label: t.name_th || t.name_en, source: 'thai_places' };
    }
    if (!allowNetwork) return { ok: false, error: `ไม่พบสถานที่ "${raw}" ครับ` };
    try {
        const wait = Math.max(0, 1100 - (Date.now() - lastNominatimSearchAt));
        if (wait) await new Promise((r) => setTimeout(r, wait));
        lastNominatimSearchAt = Date.now();
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=th&accept-language=th,en&q=${encodeURIComponent(raw)}`;
        const arr = await fetchJson(url, { timeoutMs: 6000, fetchImpl });
        if (Array.isArray(arr) && arr[0]) {
            return { ok: true, lat: Number(arr[0].lat), lng: Number(arr[0].lon), label: String(arr[0].name || arr[0].display_name || raw).split(',')[0], source: 'nominatim' };
        }
    } catch (_) {}
    return { ok: false, error: `ไม่พบสถานที่ "${raw}" ครับ` };
}

function nearestTown(lat, lng, { maxTier = 3, maxKm = 30 } = {}) {
    let best = null;
    for (const t of loadThaiPlaces()) {
        if ((t.tier || 3) > maxTier) continue;
        const d = haversineMeters(lat, lng, t.lat, t.lng);
        if (d <= maxKm * 1000 && (!best || d < best.distM)) best = { ...t, distM: d };
    }
    return best;
}

function placeLabel(lat, lng) {
    const saved = matchSavedPlace(lat, lng);
    if (saved) return { label: `${saved.icon || '📍'} ${saved.name}`, placeId: saved.id };
    const geo = getCachedGeocode(lat, lng);
    if (geo && geo.label) return { label: geo.label, placeId: null };
    const town = nearestTown(lat, lng, { maxTier: 3, maxKm: 25 });
    if (town) return { label: town.distM < 3000 ? town.name_th : `ใกล้${town.name_th}`, placeId: null };
    return { label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, placeId: null };
}

// ── Route risk scan ──────────────────────────────────────────────────────────
const CORRIDOR_M = { camera: 80, checkpoint: 160, hazard: 100 };

function hazardsAlongRoute(coords, hazards, { corridorM = null } = {}) {
    // coords = [[lng,lat], ...] (GeoJSON order)
    if (!Array.isArray(coords) || coords.length < 2) return [];
    const lat0 = coords[0][1];
    const proj = projector(lat0);
    const xy = coords.map(([lng, lat]) => proj(lat, lng));
    const cum = [0];
    for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    let minLat = 90; let maxLat = -90; let minLng = 180; let maxLng = -180;
    for (const [lng, lat] of coords) { minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat); minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng); }
    const pad = 0.005;
    const hits = [];
    for (const h of hazards) {
        if (h.lat < minLat - pad || h.lat > maxLat + pad || h.lng < minLng - pad || h.lng > maxLng + pad) continue;
        const limitM = corridorM || CORRIDOR_M[h.group] || 100;
        const [px, py] = proj(h.lat, h.lng);
        let best = null;
        for (let i = 0; i < xy.length - 1; i++) {
            const r = pointSegment(px, py, xy[i][0], xy[i][1], xy[i + 1][0], xy[i + 1][1]);
            if (r.dist <= limitM && (!best || r.dist < best.dist - 1)) {
                best = { dist: r.dist, along: cum[i] + r.t * (cum[i + 1] - cum[i]), seg: i };
            }
        }
        if (!best) continue;
        const [aLng, aLat] = coords[best.seg];
        const [bLng, bLat] = coords[best.seg + 1];
        const segBearing = calculateBearingDeg(aLat, aLng, bLat, bLng);
        if (h.heading_deg != null && segBearing != null && angleDiff(segBearing, h.heading_deg) > (h.heading_tol || 60)) continue;
        const town = h.name ? null : nearestTown(h.lat, h.lng, { maxTier: 3, maxKm: 20 });
        hits.push({
            ...h,
            label: h.name || (town ? `${h.category_th}ใกล้${town.name_th}` : h.category_th),
            offset_m: Math.round(best.dist),
            along_m: Math.round(best.along),
            route_bearing: segBearing,
        });
    }
    hits.sort((a, b) => a.along_m - b.along_m);
    // Merge duplicates (OSM often has 2 nodes for one checkpoint)
    const merged = [];
    for (const h of hits) {
        const dup = merged.find((m) => m.group === h.group && Math.abs(m.along_m - h.along_m) < 150);
        if (dup) { dup.duplicates = (dup.duplicates || 0) + 1; continue; }
        merged.push(h);
    }
    return merged;
}

function summarizeRouteHazards(hits, { fromLabel, toLabel, durationMin, distanceKm }) {
    const counts = { camera: 0, checkpoint: 0, hazard: 0 };
    for (const h of hits) counts[h.group] = (counts[h.group] || 0) + 1;
    const head = `เส้นทาง${fromLabel} → ${toLabel} ระยะ ${round(distanceKm, 1)} กม. ประมาณ ${Math.round(durationMin)} นาที`;
    if (!hits.length) return `${head} — ไม่พบกล้องจับความเร็วหรือด่านตรวจที่บันทึกไว้บนเส้นทางนี้ครับ`;
    const bits = [];
    if (counts.camera) bits.push(`กล้อง ${counts.camera} จุด`);
    if (counts.checkpoint) bits.push(`ด่านตรวจ ${counts.checkpoint} จุด`);
    if (counts.hazard) bits.push(`จุดอันตราย ${counts.hazard} จุด`);
    const list = hits.slice(0, 8).map((h) => `${h.icon} ${h.label || h.name || h.category_th} ที่ กม. ${round(h.along_m / 1000, 1)}${h.maxspeed_kmh ? ` (จำกัด ${h.maxspeed_kmh})` : ''}${h.severity >= 3 ? ' ⚠️เข้มงวด' : ''}`);
    return `${head} — พบ${bits.join(', ')}: ${list.join(' · ')}${hits.length > 8 ? ` และอีก ${hits.length - 8} จุด` : ''}`;
}

async function routeScan({ from = 'current', to, roundTrip = false, fetchImpl = null } = {}) {
    if (!to) return { ok: false, error: 'กรุณาระบุปลายทางครับ' };
    const a = await resolveLocation(from, { fetchImpl });
    if (!a.ok) return a;
    const b = await resolveLocation(to, { fetchImpl });
    if (!b.ok) return b;
    const hazards = listHazards({});
    const legs = [];
    const pairs = roundTrip ? [[a, b, 'ขาไป'], [b, a, 'ขากลับ']] : [[a, b, 'ขาไป']];
    for (const [s, e, name] of pairs) {
        const route = await osrmRoute([s, e], { overview: 'full', fetchImpl, timeoutMs: 12000 });
        const coords = route.geometry.coordinates;
        const hits = hazardsAlongRoute(coords, hazards);
        const distanceKm = route.distance / 1000;
        const durationMin = route.duration / 60;
        for (const h of hits) {
            h.eta_min = Math.round((h.along_m / Math.max(1, route.distance)) * durationMin);
        }
        const simplified = simplifyPath(coords.map(([lng, lat]) => [lat, lng]), 15);
        legs.push({
            name,
            from: s,
            to: e,
            distance_km: round(distanceKm, 1),
            duration_min: Math.round(durationMin),
            geometry: simplified,
            hazards: hits,
            summary_th: summarizeRouteHazards(hits, { fromLabel: s.label, toLabel: e.label, durationMin, distanceKm }),
        });
    }
    return { ok: true, legs, summary_th: legs.map((l) => `${l.name}: ${l.summary_th}`).join('\n') };
}

// ── Trips (segmentation from phone_telemetry) ────────────────────────────────
function filterGpsSpikes(pts) {
    if (pts.length <= 2) return pts;
    const clean = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
        const prev = clean[clean.length - 1];
        const p = pts[i];
        const dt = (p.ts - prev.ts) / 1000;
        if (dt <= 0) {
            // Identical or out-of-order timestamp: keep the more accurate sample
            if ((p.accuracy_m ?? 999) < (prev.accuracy_m ?? 999)) clean[clean.length - 1] = p;
            continue;
        }
        const d = haversineMeters(prev.lat, prev.lng, p.lat, p.lng);
        const impliedKmh = (d / dt) * 3.6;
        // Teleport glitch guard: jumping >220 km/h within 30 s (or >1.5 km in <=5 s) is a cell/GPS spike
        if ((dt < 30 && impliedKmh > 220 && d > 120) || (dt <= 5 && d > 1500)) continue;
        clean.push(p);
    }
    return clean;
}

function segmentTrips(rows, {
    moveKmh = 6, stopDwellMin = 8, gapMin = 25, minTripKm = 0.7, nowMs = Date.now(), maxAccuracyM = 200,
} = {}) {
    const rawPts = rows.filter((r) => r.lat != null && r.lng != null && (r.accuracy_m == null || r.accuracy_m <= maxAccuracyM))
        .sort((a, b) => a.ts - b.ts);
    const pts = filterGpsSpikes(rawPts);
    const trips = [];
    let cur = null;
    let ongoing = null;
    const close = (endIdx) => {
        const seg = cur.points.slice(0, endIdx + 1);
        let dist = 0; let moving = 0; let maxSpd = 0;
        let furthest = null;
        let maxFromStart = 0;
        const start = seg[0];
        for (let i = 1; i < seg.length; i++) {
            const d = haversineMeters(seg[i - 1].lat, seg[i - 1].lng, seg[i].lat, seg[i].lng);
            const dt = (seg[i].ts - seg[i - 1].ts) / 1000;
            const spd = dt > 0 ? (d / dt) * 3.6 : 0;
            if (dt > 0 && spd <= 220) dist += d;
            if (spd >= moveKmh && spd <= 220) moving += dt;
            const chip = seg[i].speed_mps != null ? seg[i].speed_mps * 3.6 : null;
            const v = chip != null ? chip : (dt >= 3 ? spd : 0);
            if (v < 220) maxSpd = Math.max(maxSpd, v);
            const fromStart = haversineMeters(start.lat, start.lng, seg[i].lat, seg[i].lng);
            if (fromStart > maxFromStart) {
                maxFromStart = fromStart;
                furthest = { lat: seg[i].lat, lng: seg[i].lng, distM: Math.round(fromStart) };
            }
        }
        const end = seg[seg.length - 1];
        const durMin = (end.ts - start.ts) / 60000;
        const movingMin = moving / 60;
        if (dist / 1000 >= minTripKm && durMin >= 2 && (movingMin >= 0.5 || dist / 1000 >= 1.2)) {
            trips.push({
                start_ts: start.ts, end_ts: end.ts,
                start_lat: start.lat, start_lng: start.lng, end_lat: end.lat, end_lng: end.lng,
                furthest,
                distance_km: round(dist / 1000, 2),
                duration_min: round(durMin, 1),
                moving_min: round(moving / 60, 1),
                max_speed_kmh: round(maxSpd, 1),
                avg_speed_kmh: durMin > 0 ? round((dist / 1000) / (durMin / 60), 1) : null,
                points: seg.length,
                path: seg.map((p) => [round(p.lat, 6), round(p.lng, 6), p.ts, p.speed_mps != null ? round(p.speed_mps * 3.6, 1) : null]),
            });
        }
        cur = null;
    };
    for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const p = pts[i];
        const d = haversineMeters(prev.lat, prev.lng, p.lat, p.lng);
        const dt = Math.max(0.001, (p.ts - prev.ts) / 1000);
        const noise = Math.max(40, ((prev.accuracy_m || 20) + (p.accuracy_m || 20)) * 0.8);
        const chipMoving = p.speed_mps != null && p.speed_mps * 3.6 >= moveKmh;
        const moved = (d > noise && (d / dt) * 3.6 >= moveKmh * 0.5) || (chipMoving && d > 15);
        if (!cur) {
            if (moved && dt <= 3 * 3600) cur = { points: [prev, p], lastMoveIdx: 1 };
            continue;
        }
        if (dt > 3 * 3600 || (dt > gapMin * 60 && d < 500)) {
            close(cur.lastMoveIdx);
            if (moved && dt <= 3 * 3600) cur = { points: [prev, p], lastMoveIdx: 1 };
            continue;
        }
        cur.points.push(p);
        if (moved) {
            cur.lastMoveIdx = cur.points.length - 1;
        } else {
            const lastMove = cur.points[cur.lastMoveIdx];
            if (p.ts - lastMove.ts >= stopDwellMin * 60000 && haversineMeters(lastMove.lat, lastMove.lng, p.lat, p.lng) < 300) {
                close(cur.lastMoveIdx);
            }
        }
    }
    if (cur) {
        const lastMove = cur.points[cur.lastMoveIdx];
        if (nowMs - lastMove.ts >= stopDwellMin * 60000 + 5 * 60000) close(cur.lastMoveIdx);
        else ongoing = { start_ts: cur.points[0].ts, points: cur.points.map((q) => [q.lat, q.lng, q.ts, q.speed_mps != null ? round(q.speed_mps * 3.6, 1) : null]) };
    }
    return { trips, ongoing };
}

function furthestPointFromStart(startLat, startLng, pathPts = []) {
    let best = null;
    let maxD = 0;
    for (const pt of pathPts) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const d = haversineMeters(startLat, startLng, pt[0], pt[1]);
        if (d > maxD) {
            maxD = d;
            best = { lat: pt[0], lng: pt[1], distM: Math.round(d) };
        }
    }
    return best;
}

let tripBuildRunning = false;
async function rebuildTrips({ full = false, resolveLabels = true, withOsrm = true, repairLoops = true, fetchImpl = null, nowMs = Date.now() } = {}) {
    if (tripBuildRunning) return { ok: false, error: 'busy' };
    tripBuildRunning = true;
    try {
        const d = db();
        if (full) d.exec('DELETE FROM map_trips');
        const lastEnd = (d.prepare('SELECT MAX(end_ts) AS t FROM map_trips').get() || {}).t || 0;
        const since = Math.max(lastEnd ? lastEnd - 60000 : 0, nowMs - 90 * 86400 * 1000);
        const rows = d.prepare(`SELECT ts, lat, lng, accuracy_m, speed_mps FROM phone_telemetry
            WHERE lat IS NOT NULL AND lng IS NOT NULL AND ts >= ? ORDER BY ts ASC`).all(since);
        const { trips, ongoing } = segmentTrips(rows, { nowMs });
        let inserted = 0;
        let repaired = 0;
        let osrmCalls = 0;
        let geoCalls = 0;
        for (const t of trips) {
            if (t.start_ts <= lastEnd) continue;
            const isLoop = haversineMeters(t.start_lat, t.start_lng, t.end_lat, t.end_lng) < 500
                && t.furthest && t.furthest.distM >= 400;
            if (resolveLabels && geoCalls < 6) {
                const coordsToGeo = [[t.start_lat, t.start_lng], [t.end_lat, t.end_lng]];
                if (isLoop && t.furthest) coordsToGeo.push([t.furthest.lat, t.furthest.lng]);
                for (const [la, ln] of coordsToGeo) {
                    if (!matchSavedPlace(la, ln) && !getCachedGeocode(la, ln)) {
                        geoCalls += 1;
                        await reverseGeocode(la, ln).catch(() => null);
                    }
                }
            }
            const sL = placeLabel(t.start_lat, t.start_lng);
            const eL = placeLabel(t.end_lat, t.end_lng);
            const viaLabel = isLoop && t.furthest ? placeLabel(t.furthest.lat, t.furthest.lng).label : '';
            let osrmMin = null;
            let osrmKm = null;
            if (withOsrm && t.distance_km >= 2 && osrmCalls < 5) {
                osrmCalls += 1;
                try {
                    const waypoints = isLoop && t.furthest
                        ? [{ lat: t.start_lat, lng: t.start_lng }, { lat: t.furthest.lat, lng: t.furthest.lng }, { lat: t.end_lat, lng: t.end_lng }]
                        : [{ lat: t.start_lat, lng: t.start_lng }, { lat: t.end_lat, lng: t.end_lng }];
                    const r = await osrmRoute(waypoints, { overview: false, fetchImpl });
                    osrmMin = round(r.duration / 60, 1);
                    osrmKm = round(r.distance / 1000, 2);
                } catch (_) {}
            }
            const alerts = (d.prepare('SELECT COUNT(*) AS n FROM map_alert_log WHERE ts BETWEEN ? AND ?').get(t.start_ts, t.end_ts) || {}).n || 0;
            const info = d.prepare(`INSERT OR IGNORE INTO map_trips (start_ts, end_ts, start_lat, start_lng, end_lat, end_lng,
                start_label, end_label, start_place_id, end_place_id, distance_km, duration_min, moving_min, max_speed_kmh,
                avg_speed_kmh, points, polyline_json, osrm_duration_min, osrm_distance_km, alerts_count, via_label, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .run(t.start_ts, t.end_ts, t.start_lat, t.start_lng, t.end_lat, t.end_lng, sL.label, eL.label, sL.placeId, eL.placeId,
                    t.distance_km, t.duration_min, t.moving_min, t.max_speed_kmh, t.avg_speed_kmh, t.points,
                    JSON.stringify(simplifyPath(t.path, 8).slice(0, 4000)), osrmMin, osrmKm, alerts, viaLabel, Date.now());
            inserted += Number(info.changes || 0);
        }

        // Repair previously recorded loop trips where OSRM was 0.0 min or severely undercounted because start ~= end
        if (repairLoops && withOsrm && osrmCalls < 6) {
            const broken = d.prepare(`SELECT id, start_lat, start_lng, end_lat, end_lng, distance_km, polyline_json, via_label
                FROM map_trips WHERE distance_km >= 2 AND (
                    osrm_duration_min IS NULL OR osrm_duration_min < 1.0
                    OR (osrm_distance_km IS NOT NULL AND osrm_distance_km < distance_km * 0.55)
                )
                ORDER BY start_ts DESC LIMIT 6`).all();
            for (const b of broken) {
                if (osrmCalls >= 6) break;
                const pathPts = parseJson(b.polyline_json, []);
                const far = furthestPointFromStart(b.start_lat, b.start_lng, pathPts);
                if (!far || far.distM < 350) continue;
                osrmCalls += 1;
                const isLoop = haversineMeters(b.start_lat, b.start_lng, b.end_lat, b.end_lng) < 900;
                const waypoints = isLoop
                    ? [{ lat: b.start_lat, lng: b.start_lng }, { lat: far.lat, lng: far.lng }, { lat: b.end_lat, lng: b.end_lng }]
                    : [{ lat: b.start_lat, lng: b.start_lng }, { lat: b.end_lat, lng: b.end_lng }];
                const via = b.via_label || (isLoop ? placeLabel(far.lat, far.lng).label : '');
                try {
                    const r = await osrmRoute(waypoints, { overview: false, fetchImpl });
                    const oMin = round(r.duration / 60, 1);
                    const oKm = round(r.distance / 1000, 2);
                    d.prepare('UPDATE map_trips SET osrm_duration_min = ?, osrm_distance_km = ?, via_label = ? WHERE id = ?')
                        .run(oMin, oKm, via, b.id);
                    repaired += 1;
                } catch (_) {
                    if (via && !b.via_label) {
                        d.prepare('UPDATE map_trips SET via_label = ? WHERE id = ?').run(via, b.id);
                    }
                }
            }
        }
        kvSet('trips_built_at', nowMs);
        return { ok: true, scanned: rows.length, found: trips.length, inserted, repaired, ongoing: ongoing ? { start_ts: ongoing.start_ts, points: ongoing.points.length } : null };
    } finally {
        tripBuildRunning = false;
    }
}

function tripRow(r, withPath = false) {
    if (!r) return null;
    const out = { ...r };
    delete out.polyline_json;
    out.tags = parseJson(r.tags_json, []);
    delete out.tags_json;
    out.date = bkkDateLabel(r.start_ts);
    out.start_hhmm = bkkHHMM(r.start_ts);
    out.end_hhmm = bkkHHMM(r.end_ts);
    out.est_fuel_thb = r.fuel_cost_thb != null ? round(r.fuel_cost_thb, 0) : Math.round((Number(r.distance_km) || 0) * FUEL_BAHT_PER_KM);
    if (withPath) out.path = parseJson(r.polyline_json, []);
    return out;
}

function listTrips({ days = 30, limit = 200, withPath = false, category = '', query = '' } = {}) {
    const since = Date.now() - clamp(num(days) || 30, 1, 3650) * 86400000;
    const rows = db().prepare('SELECT * FROM map_trips WHERE start_ts >= ? ORDER BY start_ts DESC LIMIT ?')
        .all(since, clamp(num(limit) || 200, 1, 2000)).map((r) => tripRow(r, withPath));
    const cat = String(category || '').trim();
    const q = String(query || '').trim().toLowerCase();
    return rows.filter((t) => {
        if (cat && t.category !== cat) return false;
        if (q) {
            const hay = `${t.title || ''} ${t.start_label || ''} ${t.via_label || ''} ${t.end_label || ''} ${t.notes || ''} ${(t.tags || []).join(' ')}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}
function getTrip(id) { return tripRow(db().prepare('SELECT * FROM map_trips WHERE id = ?').get(Number(id)), true); }
function updateTrip(id, patch = {}) {
    const d = db();
    const tid = Number(id);
    const ex = d.prepare('SELECT * FROM map_trips WHERE id = ?').get(tid);
    if (!ex) return null;
    const title = patch.title !== undefined ? String(patch.title || '').trim().slice(0, 120) : (ex.title || '');
    const rawCat = patch.category !== undefined ? String(patch.category || '').trim() : (ex.category || '');
    const category = (!rawCat || TRIP_CATEGORIES[rawCat]) ? rawCat : (ex.category || '');
    const notes = patch.notes !== undefined ? String(patch.notes || '').trim().slice(0, 1000) : (ex.notes || '');
    const ai_summary = patch.ai_summary !== undefined ? String(patch.ai_summary || '').trim().slice(0, 500) : (ex.ai_summary || '');
    const via_label = patch.via_label !== undefined ? String(patch.via_label || '').trim().slice(0, 120) : (ex.via_label || '');
    let tags = parseJson(ex.tags_json, []);
    if (patch.tags !== undefined) {
        const list = Array.isArray(patch.tags) ? patch.tags : String(patch.tags || '').split(',');
        tags = [...new Set(list.map((x) => String(x || '').trim().slice(0, 30)).filter(Boolean))].slice(0, 10);
    }
    let fuel = ex.fuel_cost_thb;
    if (patch.fuel_cost_thb !== undefined) {
        fuel = (patch.fuel_cost_thb === '' || patch.fuel_cost_thb === null) ? null : clamp(num(patch.fuel_cost_thb) || 0, 0, 50000);
    }
    d.prepare('UPDATE map_trips SET title = ?, category = ?, notes = ?, tags_json = ?, fuel_cost_thb = ?, ai_summary = ?, via_label = ? WHERE id = ?')
        .run(title, category, notes, JSON.stringify(tags), fuel, ai_summary, via_label, tid);
    return getTrip(tid);
}
function deleteTrip(id) {
    const info = db().prepare('DELETE FROM map_trips WHERE id = ?').run(Number(id));
    return { ok: true, deleted: Number(info.changes || 0) };
}

function tripAnalytics({ days = 30 } = {}) {
    const dNum = clamp(num(days) || 30, 1, 3650);
    const trips = listTrips({ days: dNum, limit: 1000 });
    let totalKm = 0;
    let totalDurationMin = 0;
    let totalMovingMin = 0;
    let maxSpeedKmh = 0;
    let alertsCount = 0;
    let recordedFuelThb = 0;
    let estFuelThb = 0;
    const byDayMap = new Map();
    const byCatMap = new Map();
    const byPeriod = { morning: 0, afternoon: 0, evening: 0, night: 0 };
    const placeCounts = new Map();

    for (const t of trips) {
        totalKm += Number(t.distance_km) || 0;
        totalDurationMin += Number(t.duration_min) || 0;
        totalMovingMin += Number(t.moving_min) || 0;
        maxSpeedKmh = Math.max(maxSpeedKmh, Number(t.max_speed_kmh) || 0);
        alertsCount += Number(t.alerts_count) || 0;
        if (t.fuel_cost_thb != null) recordedFuelThb += Number(t.fuel_cost_thb) || 0;
        estFuelThb += t.fuel_cost_thb != null ? Number(t.fuel_cost_thb) : (Number(t.distance_km) || 0) * FUEL_BAHT_PER_KM;

        const dayEntry = byDayMap.get(t.date) || { date: t.date, km: 0, trips: 0, durationMin: 0 };
        dayEntry.km = round(dayEntry.km + (Number(t.distance_km) || 0), 2);
        dayEntry.trips += 1;
        dayEntry.durationMin = round(dayEntry.durationMin + (Number(t.duration_min) || 0), 1);
        byDayMap.set(t.date, dayEntry);

        const catKey = t.category || 'other';
        const catEntry = byCatMap.get(catKey) || { category: catKey, ...(TRIP_CATEGORIES[catKey] || TRIP_CATEGORIES.other), trips: 0, km: 0 };
        catEntry.trips += 1;
        catEntry.km = round(catEntry.km + (Number(t.distance_km) || 0), 1);
        byCatMap.set(catKey, catEntry);

        const hr = new Date(t.start_ts + TZ_MS).getUTCHours();
        if (hr >= 5 && hr < 12) byPeriod.morning += 1;
        else if (hr >= 12 && hr < 17) byPeriod.afternoon += 1;
        else if (hr >= 17 && hr < 21) byPeriod.evening += 1;
        else byPeriod.night += 1;

        for (const lbl of [t.via_label, t.end_label]) {
            const clean = String(lbl || '').trim();
            if (clean) placeCounts.set(clean, (placeCounts.get(clean) || 0) + 1);
        }
    }

    const avgSpeedKmh = totalMovingMin > 0 ? round(totalKm / (totalMovingMin / 60), 1) : 0;
    // Driving safety score (100 base, mild penalty for >110 km/h peaks and high alert density)
    let score = 96;
    if (maxSpeedKmh > 110) score -= Math.min(20, Math.round((maxSpeedKmh - 110) * 0.6));
    if (trips.length > 0 && alertsCount / trips.length > 1.5) score -= Math.min(12, Math.round((alertsCount / trips.length - 1.5) * 4));
    const drivingScore = clamp(score, 55, 100);

    return {
        days: dNum,
        tripsCount: trips.length,
        totalKm: round(totalKm, 1),
        totalDurationMin: Math.round(totalDurationMin),
        totalMovingMin: Math.round(totalMovingMin),
        avgSpeedKmh,
        maxSpeedKmh: round(maxSpeedKmh, 1),
        alertsCount,
        estFuelThb: Math.round(estFuelThb),
        recordedFuelThb: Math.round(recordedFuelThb),
        drivingScore,
        pace: personalPaceFactor(),
        byDay: [...byDayMap.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-30),
        byCategory: [...byCatMap.values()].sort((a, b) => b.km - a.km),
        byPeriod,
        topPlaces: [...placeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, visits]) => ({ label, visits })),
    };
}

function exportGpx(trip) {
    const escXml = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const name = trip.title || `${trip.start_label} → ${trip.end_label}`;
    const pts = (trip.path || []).map((p) => {
        const iso = p[2] ? new Date(p[2]).toISOString() : '';
        return `      <trkpt lat="${p[0]}" lon="${p[1]}">${iso ? `<time>${iso}</time>` : ''}</trkpt>`;
    }).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n`
        + `<gpx version="1.1" creator="Homelab Personal Map OS" xmlns="http://www.topografix.com/GPX/1/1">\n`
        + `  <metadata><name>${escXml(name)}</name><time>${new Date(trip.start_ts).toISOString()}</time></metadata>\n`
        + `  <trk><name>${escXml(name)}</name><desc>${escXml(`${trip.distance_km} km, ${Math.round(trip.duration_min)} min`)}</desc><trkseg>\n${pts}\n    </trkseg></trk>\n`
        + `</gpx>\n`;
}

function importMapData(payload = {}) {
    const out = { ok: true, placesAdded: 0, hazardsAdded: 0, skipped: 0 };
    if (Array.isArray(payload.places)) {
        for (const p of payload.places.slice(0, 200)) {
            if (!p || !p.name || num(p.lat) == null || num(p.lng) == null) { out.skipped += 1; continue; }
            try {
                personalDb.upsertSavedPlace({
                    id: p.id || undefined,
                    name: String(p.name).slice(0, 100),
                    category: p.category || 'other',
                    lat: num(p.lat),
                    lng: num(p.lng),
                    radius_m: num(p.radius_m) || 150,
                    notes: String(p.notes || '').slice(0, 500),
                });
                out.placesAdded += 1;
            } catch (_) { out.skipped += 1; }
        }
    }
    if (Array.isArray(payload.hazards)) {
        for (const h of payload.hazards.slice(0, 500)) {
            if (!h || num(h.lat) == null || num(h.lng) == null) { out.skipped += 1; continue; }
            try {
                upsertHazard({
                    id: h.id || undefined,
                    category: h.category || 'speed_camera',
                    name: h.name || '',
                    lat: num(h.lat),
                    lng: num(h.lng),
                    heading_deg: h.heading_deg,
                    maxspeed_kmh: h.maxspeed_kmh,
                    road_ref: h.road_ref || '',
                    severity: h.severity || 2,
                    notes: h.notes || '',
                    source: h.source || 'import',
                });
                out.hazardsAdded += 1;
            } catch (_) { out.skipped += 1; }
        }
    }
    return out;
}

function ongoingTrip(nowMs = Date.now()) {
    const d = db();
    const lastEnd = (d.prepare('SELECT MAX(end_ts) AS t FROM map_trips').get() || {}).t || 0;
    const since = Math.max(lastEnd, nowMs - 12 * 3600 * 1000);
    const rows = d.prepare(`SELECT ts, lat, lng, accuracy_m, speed_mps FROM phone_telemetry
        WHERE lat IS NOT NULL AND lng IS NOT NULL AND ts >= ? ORDER BY ts ASC`).all(since);
    return segmentTrips(rows, { nowMs }).ongoing;
}

// Personal pace factor = how much slower than OSRM the owner actually drives (point-to-point trips)
function personalPaceFactor() {
    const rows = db().prepare(`SELECT duration_min, moving_min, osrm_duration_min, start_label, end_label, distance_km FROM map_trips
        WHERE osrm_duration_min IS NOT NULL AND osrm_duration_min >= 4 ORDER BY start_ts DESC LIMIT 40`).all();
    const ratios = rows
        .filter((r) => !(r.start_label && r.start_label === r.end_label && (r.moving_min || 0) < r.duration_min * 0.7))
        .map((r) => {
            const effMin = (r.moving_min && r.moving_min >= r.osrm_duration_min * 0.6 && r.start_label === r.end_label)
                ? r.moving_min
                : r.duration_min;
            return effMin / r.osrm_duration_min;
        })
        .filter((x) => x > 0.5 && x < 2.8)
        .sort((a, b) => a - b);
    if (ratios.length < 3) return { factor: 1.15, samples: ratios.length, source: 'default' };
    const med = ratios[Math.floor(ratios.length / 2)];
    return { factor: round(clamp(med, 0.85, 1.5), 2), samples: ratios.length, source: 'personal_trips' };
}

function trafficFactor(ts) {
    const d = new Date(ts + TZ_MS);
    const h = d.getUTCHours() + d.getUTCMinutes() / 60;
    const dow = d.getUTCDay();
    if (dow === 5 && h >= 15.5 && h <= 20) return 1.2;
    if (dow >= 1 && dow <= 5 && ((h >= 6.5 && h <= 9) || (h >= 15.5 && h <= 19))) return 1.15;
    return 1;
}

function parseArriveBy(v, nowMs = Date.now()) {
    if (v == null || v === '') return null;
    if (typeof v === 'number' && v > 1e12) return v;
    const s = String(v).trim();
    const hm = s.match(/^(\d{1,2})[:.](\d{2})$/);
    if (hm) {
        const today = bkkDateLabel(nowMs);
        let ts = Date.parse(`${today}T${hm[1].padStart(2, '0')}:${hm[2]}:00+07:00`);
        if (ts <= nowMs) ts += 86400000;
        return ts;
    }
    let iso = s;
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?$/.test(iso)) iso = `${iso.replace(' ', 'T')}+07:00`;
    const ts = Date.parse(iso);
    return Number.isFinite(ts) ? ts : null;
}

async function planDeparture({ from = 'current', to, arriveBy, bufferMin = null, stopMin = 0, fetchImpl = null, nowMs = Date.now() } = {}) {
    const settings = getSettings();
    const arriveTs = parseArriveBy(arriveBy, nowMs);
    if (!arriveTs) return { ok: false, error: 'กรุณาระบุเวลาที่ต้องการไปถึง เช่น "17:30" หรือ "2026-12-21T09:00" ครับ' };
    const scan = await routeScan({ from, to, fetchImpl });
    if (!scan.ok) return scan;
    const leg = scan.legs[0];
    const pace = personalPaceFactor();
    const buffer = bufferMin == null ? settings.departureBufferMin : clamp(num(bufferMin) || 0, 0, 240);
    const stops = clamp(num(stopMin) || 0, 0, 600);
    const checkpoints = leg.hazards.filter((h) => h.group === 'checkpoint');
    const checkpointDelay = checkpoints.reduce((s, h) => s + settings.checkpointDelayMin * (h.severity >= 3 ? 2 : 1), 0);
    let leaveTs = arriveTs - leg.duration_min * 60000;
    let driveMin = leg.duration_min;
    let tf = 1;
    for (let i = 0; i < 3; i++) {
        tf = trafficFactor(leaveTs);
        driveMin = leg.duration_min * pace.factor * tf;
        leaveTs = arriveTs - (driveMin + checkpointDelay + stops + buffer) * 60000;
    }
    leaveTs = Math.floor(leaveTs / 60000) * 60000;
    const totalMin = Math.round((arriveTs - leaveTs) / 60000);
    const late = leaveTs < nowMs;
    const msg = late
        ? `ถ้าต้องการถึง${leg.to.label}ภายใน ${bkkHHMM(arriveTs)} น. ควรออกตั้งแต่ ${bkkHHMM(leaveTs)} น. ซึ่งเลยมาแล้ว — ถ้าออกตอนนี้จะถึงประมาณ ${bkkHHMM(nowMs + (totalMin - buffer) * 60000)} น. ครับ`
        : `ควรออกเดินทางจาก${leg.from.label}เวลา ${bkkHHMM(leaveTs)} น. เพื่อถึง${leg.to.label}ภายใน ${bkkHHMM(arriveTs)} น. (ขับจริงประมาณ ${Math.round(driveMin)} นาที${checkpointDelay ? ` + ด่านตรวจ ${checkpoints.length} จุด ${checkpointDelay} นาที` : ''}${stops ? ` + แวะ ${stops} นาที` : ''} + เผื่อ ${buffer} นาที)`;
    return {
        ok: true,
        leaveAt: bkkIso(leaveTs),
        leaveTs,
        leaveHHMM: bkkHHMM(leaveTs),
        arriveAt: bkkIso(arriveTs),
        arriveTs,
        arriveHHMM: bkkHHMM(arriveTs),
        alreadyLate: late,
        totalMin,
        breakdown: {
            osrmMin: leg.duration_min,
            paceFactor: pace.factor,
            paceSource: pace.source,
            paceSamples: pace.samples,
            trafficFactor: tf,
            driveMin: Math.round(driveMin),
            checkpointDelayMin: checkpointDelay,
            stopMin: stops,
            bufferMin: buffer,
        },
        route: leg,
        message_th: msg,
    };
}

// ── Alert engine ─────────────────────────────────────────────────────────────
function hazardLookahead(h, s, speedKmh = null) {
    if (h.group === 'camera') return s.cameraLookaheadM;
    if (h.group === 'checkpoint') {
        const base = s.checkpointLookaheadM;
        // Speed-adaptive lookahead prevents 2.5-3 km distant highway checkpoints from spamming town/motorcycle rides
        if (s.smartLookahead && speedKmh != null && Number.isFinite(speedKmh)) {
            if (speedKmh < 45) return Math.min(base, 1200);
            if (speedKmh < 70) return Math.min(base, 2000);
        }
        return base;
    }
    return s.hazardLookaheadM;
}

function findHazardsAhead({ lat, lng, bearing, speedKmh = null, settings = getSettings(), hazards = null } = {}) {
    if (lat == null || lng == null || bearing == null) return [];
    const maxLook = Math.max(settings.cameraLookaheadM, settings.checkpointLookaheadM, settings.hazardLookaheadM);
    const dLat = maxLook / 110540 + 0.002;
    const dLng = maxLook / (111320 * Math.cos((lat * Math.PI) / 180)) + 0.002;
    const pool = hazards || db().prepare(`SELECT * FROM map_hazards WHERE active = 1 AND alert = 1
        AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`).all(lat - dLat, lat + dLat, lng - dLng, lng + dLng).map(hazardRow);
    const out = [];
    for (const h of pool) {
        if (!h.active || !h.alert) continue;
        const dist = haversineMeters(lat, lng, h.lat, h.lng);
        if (dist > hazardLookahead(h, settings, speedKmh) || dist < 60) continue;
        const bTo = calculateBearingDeg(lat, lng, h.lat, h.lng);
        if (bTo == null) continue;
        const rel = angleDiff(bTo, bearing);
        if (rel > (dist < 400 ? 60 : 40)) continue;
        if (h.heading_deg != null && angleDiff(bearing, h.heading_deg) > (h.heading_tol || 60)) continue;
        out.push({ ...h, distance_m: Math.round(dist), relative_deg: Math.round(rel) });
    }
    out.sort((a, b) => a.distance_m - b.distance_m);
    return out;
}

function roadRefLabel(h) {
    if (!h.road_ref) return '';
    return /^\d+$/.test(h.road_ref) ? `ทางหลวงหมายเลข ${h.road_ref}` : h.road_ref;
}

function buildAlertText(h, { speedKmh, limitKmh, speeding }) {
    const where = `${h.name ? ` (${h.name})` : ''}${roadRefLabel(h) ? ` บน${roadRefLabel(h)}` : ''}`;
    const dist = fmtKm(h.distance_m);
    const isTeng = personaManager.getActivePersonaId() === 'aiteng';
    if (h.group === 'camera') {
        if (speeding) {
            return {
                title: isTeng ? `🔥 กล้องจับความเร็วข้างหน้า ${dist} — เหยียบเบรกไอ้เวร!` : `📸 กล้องจับความเร็วข้างหน้า ${dist}`,
                text: isTeng
                    ? `เฮ้ยไอ้สัส ข้างหน้าอีก ${dist} มี${h.category_th}${where} จำกัดแค่ ${limitKmh} มึงซิ่งมาตั้ง ${Math.round(speedKmh)} เหยียบเบรกเดี๋ยวนี้เลย เดี๋ยวโดนใบสั่งอีกนะโว้ย!`
                    : `นายท่านครับ อีกประมาณ ${dist}ข้างหน้ามี${h.category_th}${where} จำกัดความเร็ว ${limitKmh} กิโลเมตรต่อชั่วโมง ตอนนี้นายท่านขับ ${Math.round(speedKmh)} กรุณาชะลอความเร็วด้วยครับ`,
            };
        }
        return {
            title: `📸 ${h.category_th}ข้างหน้า ${dist}`,
            text: isTeng
                ? `ข้างหน้า ${dist} มี${h.category_th}${where} จำกัด ${limitKmh} ตอนนี้มึงขับ ${Math.round(speedKmh)} ถือว่ายังรอด อย่าเพิ่งซ่า!`
                : `ข้างหน้า ${dist}มี${h.category_th}${where} จำกัด ${limitKmh} ตอนนี้ ${Math.round(speedKmh)} ยังอยู่ในเกณฑ์ครับ`,
        };
    }
    if (h.group === 'checkpoint') {
        const strict = h.severity >= 3 ? 'เข้มงวด' : '';
        return {
            title: `${h.icon} ${h.category_th}${strict}ข้างหน้า ${dist}`,
            text: isTeng
                ? `เฮ้ย ข้างหน้า ${dist} มี${h.category_th}${strict}${where} ชะลอรถ เตรียมเอกสารให้เรียบร้อยนะมึง!${h.notes ? ` โน้ตไว้ว่า ${h.notes.slice(0, 80)}` : ''}`
                : `ข้างหน้า ${dist}มี${h.category_th}${strict}${where} เตรียมชะลอความเร็ว และเตรียมเอกสารให้พร้อมครับ${h.notes ? ` หมายเหตุ ${h.notes.slice(0, 80)}` : ''}`,
        };
    }
    return {
        title: `⚠️ ${h.name || h.category_th}ข้างหน้า ${dist}`,
        text: isTeng
            ? `ระวังโว้ย ข้างหน้า ${dist} มี${h.name || h.category_th}${roadRefLabel(h) ? ` บน${roadRefLabel(h)}` : ''}${h.notes ? ` ${h.notes.slice(0, 80)}` : ''} ขับดีๆ หน่อยมึง!`
            : `ระวังครับ ข้างหน้า ${dist}มี${h.name || h.category_th}${roadRefLabel(h) ? ` บน${roadRefLabel(h)}` : ''}${h.notes ? ` ${h.notes.slice(0, 80)}` : ''}`,
    };
}

function createPersonalMapManager({ pushManager = null, getVoiceCall = () => null, mobileContext = null, fetchImpl = null, logger = console } = {}) {
    const state = {
        driving: false,
        drivingSince: 0,
        lastMoveTs: 0,
        drivingReason: '',
        lastFix: null,
        lastCallTs: 0,
        lastVoiceAlertTs: 0,
        lastCityKey: kvGet('last_city', null),
        lastPlaceId: kvGet('last_place', null),
        roadCheckCache: new Map(),
        processing: false,
        pendingFix: null,
    };
    let timers = [];
    const share = createMapShare({
        logger,
        onFirstView: (link) => dispatch({
            action: 'notify',
            title: '👀 มีคนเปิดลิงก์แชร์ตำแหน่ง',
            text: `ลิงก์${link.label ? ` "${link.label}"` : ''} ถูกเปิดดูแล้ว (หมดอายุ ${link.expires_th})`,
            category: 'mapShare',
            tag: `map-share-${link.token.slice(0, 8)}`,
            urgency: 'normal',
        }),
    });

    function recentAlert(refId, level, cooldownMin, nowMs) {
        const r = db().prepare('SELECT ts, level FROM map_alert_log WHERE ref_id = ? AND ts >= ? ORDER BY ts DESC LIMIT 5')
            .all(refId, nowMs - cooldownMin * 60000);
        if (!r.length) return null;
        if (level === 'call') return r.find((x) => x.level === 'call') || null;
        return r[0];
    }

    function recentGlobalVoiceAlert(gapSec, nowMs) {
        if (!gapSec || gapSec <= 0) return false;
        const cutoff = nowMs - gapSec * 1000;
        if (state.lastVoiceAlertTs > cutoff) return true;
        const row = db().prepare("SELECT ts FROM map_alert_log WHERE action = 'voice' AND kind IN ('checkpoint','camera','hazard','city_brief') AND ts >= ? ORDER BY ts DESC LIMIT 1")
            .get(cutoff);
        if (row && row.ts) {
            state.lastVoiceAlertTs = Math.max(state.lastVoiceAlertTs, Number(row.ts));
            return true;
        }
        return false;
    }

    function logAlert(entry) {
        const info = db().prepare(`INSERT INTO map_alert_log (ts, kind, level, ref_id, action, distance_m, speed_kmh, limit_kmh, lat, lng, message, result_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
            entry.ts, entry.kind, entry.level || 'soft', entry.refId || '', entry.action || '', entry.distanceM ?? null,
            entry.speedKmh ?? null, entry.limitKmh ?? null, entry.lat ?? null, entry.lng ?? null,
            String(entry.message || '').slice(0, 500), JSON.stringify(entry.result || {}).slice(0, 4000));
        if (Math.random() < 0.02) db().prepare('DELETE FROM map_alert_log WHERE ts < ?').run(Date.now() - 365 * 86400000);
        return Number(info.lastInsertRowid);
    }

    async function dispatch({ action, title, text, category = 'mapAlert', tag = '', urgency = 'critical', extra = {} }) {
        if (action === 'none') return { ok: true, action: 'none' };
        if (action === 'call') {
            const vc = getVoiceCall();
            if (vc && typeof vc.triggerOutboundCall === 'function') {
                const r = await vc.triggerOutboundCall({
                    title,
                    reason: title,
                    summary: text,
                    urgency,
                    category,
                    extra: { mapAlert: true, ...extra },
                });
                if (r && r.ok) return r;
            }
            action = 'voice'; // fall through when calling is unavailable/disabled
        }
        let native = null;
        let web = null;
        const nativeOnline = pushManager && typeof pushManager.getNativeStats === 'function'
            ? (pushManager.getNativeStats().activeClients || 0) > 0 : false;
        if (pushManager && typeof pushManager.emitNativeNotification === 'function') {
            native = pushManager.emitNativeNotification({
                type: 'ai_info',
                title,
                body: text,
                url: '/map',
                tag: tag || `map-${Date.now().toString(36)}`,
                priority: 'high',
                extra: { category, mapAlert: true, ...(action === 'voice' ? { speak: text } : {}), ...extra },
            });
        }
        if (!nativeOnline && pushManager && typeof pushManager.broadcastWebPush === 'function') {
            web = await pushManager.broadcastWebPush({
                title, body: text, url: '/map', tag: tag || 'map-alert', renotify: true,
                icon: '/icons/icon-192.png', badge: '/icons/badge-96.png',
            }, { skipNative: true }).catch((e) => ({ ok: false, error: e.message }));
        }
        return { ok: true, action, native: native ? { id: native.id } : null, web: web ? { ok: web.ok !== false } : null };
    }

    async function confirmOnRoad(fix, h, bearing) {
        const key = `${h.id}:${fix.lat.toFixed(3)},${fix.lng.toFixed(3)}:${Math.round(bearing / 30)}`;
        const c = state.roadCheckCache.get(key);
        if (c && Date.now() - c.at < 5 * 60000) return c.ok;
        let ok = true;
        try {
            const r = await osrmRoute([fix, h], { bearing, overview: false, fetchImpl, timeoutMs: 4500 });
            ok = r.distance <= Math.max(h.distance_m * 1.5, h.distance_m + 500);
        } catch (_) {
            ok = true; // routing outage → prefer warning over silence
        }
        state.roadCheckCache.set(key, { ok, at: Date.now() });
        if (state.roadCheckCache.size > 500) state.roadCheckCache.clear();
        return ok;
    }

    function updateDriving(fix, speedKmh, s) {
        const nowTs = fix.ts;
        const carNames = (s.carBluetooth || []).map((x) => x.toLowerCase());
        const carConnected = carNames.length > 0 && (fix.connectedBt || []).some((n) => carNames.some((c) => String(n).toLowerCase().includes(c)));
        if ((speedKmh != null && speedKmh >= s.drivingSpeedKmh) || carConnected) {
            if (!state.driving) {
                state.driving = true;
                state.drivingSince = nowTs;
            }
            state.lastMoveTs = nowTs;
            state.drivingReason = carConnected ? 'car_bluetooth' : 'speed';
        } else if (state.driving && nowTs - state.lastMoveTs > s.drivingExitMin * 60000) {
            state.driving = false;
            state.drivingReason = '';
        }
    }

    function drivingHint() {
        const s = getSettings();
        const stale = state.lastMoveTs && Date.now() - state.lastMoveTs > (s.drivingExitMin + 2) * 60000;
        if (state.driving && stale) state.driving = false;
        return {
            active: state.driving,
            since: state.drivingSince || null,
            reason: state.drivingReason || '',
            intervalSec: state.driving ? s.drivingIntervalSec : 0,
            speedKmh: s.drivingSpeedKmh,
            exitMin: s.drivingExitMin,
            carBluetooth: s.carBluetooth,
        };
    }

    function deriveMotion(fix) {
        let speedKmh = fix.speedMps != null && fix.speedMps >= 0 ? fix.speedMps * 3.6 : null;
        let bearing = fix.bearing != null ? normalizeBearingDeg(fix.bearing) : null;
        const prev = db().prepare(`SELECT ts, lat, lng FROM phone_telemetry WHERE lat IS NOT NULL AND ts < ? AND ts >= ?
            ORDER BY ts DESC LIMIT 6`).all(fix.ts, fix.ts - 180000);
        const ref = prev.find((p) => haversineMeters(p.lat, p.lng, fix.lat, fix.lng) >= 35);
        if (ref) {
            const d = haversineMeters(ref.lat, ref.lng, fix.lat, fix.lng);
            const dt = (fix.ts - ref.ts) / 1000;
            if (speedKmh == null && dt > 0) speedKmh = (d / dt) * 3.6;
            // Movement bearing is more trustworthy than a jittery chip bearing at low speed
            if (bearing == null || (speedKmh != null && speedKmh < 15)) bearing = calculateBearingDeg(ref.lat, ref.lng, fix.lat, fix.lng);
        }
        if (speedKmh != null && speedKmh > 250) speedKmh = null;
        return { speedKmh: speedKmh == null ? null : round(speedKmh, 1), bearing };
    }

    async function evaluateFix(fix, { dryRun = false, nowMs = Date.now(), force = false } = {}) {
        const s = getSettings();
        const result = { ok: true, driving: null, ahead: [], actions: [] };
        if (!fix || fix.lat == null || fix.lng == null) return { ok: false, error: 'no fix' };
        const motion = fix.simulated
            ? { speedKmh: num(fix.speedKmh), bearing: normalizeBearingDeg(fix.bearing) }
            : deriveMotion(fix);
        result.motion = motion;
        if (!dryRun) {
            updateDriving(fix, motion.speedKmh, s);
            state.lastFix = { ...fix, ...motion };
        }
        result.driving = drivingHint();
        if (!s.alertsEnabled && !force) return result;
        if (!force && nowMs - fix.ts > s.maxFixAgeSec * 1000) return { ...result, skipped: 'stale_fix' };
        const moving = motion.speedKmh != null && motion.speedKmh >= s.minAlertSpeedKmh;

        // 1) Hazards ahead
        const alertStatus = computeAlertStatus(s, nowMs);
        result.alertStatus = alertStatus;
        if (moving && motion.bearing != null) {
            const ahead = findHazardsAhead({ lat: fix.lat, lng: fix.lng, bearing: motion.bearing, speedKmh: motion.speedKmh, settings: s });
            result.ahead = ahead.slice(0, 5).map((h) => ({ id: h.id, category: h.category, name: h.name, distance_m: h.distance_m }));
            let softHandled = 0;
            let callHandled = 0;
            for (const h of ahead) {
                if (softHandled >= 1 && callHandled >= 1) break;
                // Honour per-category quick switches & checkpoint timed snooze
                if (h.group === 'checkpoint' && (!s.checkpointAlertsEnabled || alertStatus.checkpointSnoozed)) continue;
                if (h.group === 'camera' && !s.cameraAlertsEnabled) continue;
                if (h.group === 'hazard' && !s.hazardAlertsEnabled) continue;
                const limit = h.maxspeed_kmh || s.defaultLimitKmh;
                const speeding = h.group === 'camera' && motion.speedKmh > limit + s.speedToleranceKmh;
                let action;
                let level = 'soft';
                if (h.group === 'camera') action = speeding ? s.cameraAction : s.cameraSafeAction;
                else if (h.group === 'checkpoint') action = h.severity >= 3 ? s.strictCheckpointAction : s.checkpointAction;
                else action = s.hazardAction;
                if (action === 'call') level = 'call';
                if (action === 'none') continue;
                if (level === 'call' && callHandled >= 1) continue;
                if (level !== 'call' && softHandled >= 1) continue;
                if (!dryRun && recentAlert(h.id, level, s.cooldownMin, nowMs)) continue;
                if (level === 'call' && !dryRun && nowMs - state.lastCallTs < 90000) {
                    // Another call is already ringing — speak instead, once
                    action = 'voice';
                    level = 'soft';
                    if (softHandled >= 1 || recentAlert(h.id, level, s.cooldownMin, nowMs)) continue;
                }
                // Global earphone/motorcycle anti-spam gap for non-critical spoken alerts
                if (level !== 'call' && action === 'voice' && !dryRun && recentGlobalVoiceAlert(s.voiceMinGapSec, nowMs)) {
                    continue;
                }
                const needRoadCheck = s.useRoadCheck && !dryRun && (
                    h.group === 'camera' || level === 'call' || (h.group === 'checkpoint' && s.checkpointRoadCheck)
                );
                if (needRoadCheck) {
                    const onRoad = await confirmOnRoad(fix, h, motion.bearing);
                    if (!onRoad) continue;
                }
                const msg = buildAlertText(h, { speedKmh: motion.speedKmh, limitKmh: limit, speeding });
                const entry = {
                    ts: nowMs, kind: h.group, level, refId: h.id, action, distanceM: h.distance_m,
                    speedKmh: motion.speedKmh, limitKmh: limit, lat: fix.lat, lng: fix.lng, message: msg.text,
                };
                if (!dryRun) {
                    if (level === 'call') state.lastCallTs = nowMs;
                    if (level !== 'call' && action === 'voice') state.lastVoiceAlertTs = nowMs;
                    entry.result = await dispatch({
                        action,
                        title: msg.title,
                        text: msg.text,
                        category: h.group === 'camera' ? 'speedCamera' : 'mapAlert',
                        tag: `map-hz-${h.id}`,
                        urgency: level === 'call' ? 'critical' : 'important',
                        extra: { hazardId: h.id, distanceM: h.distance_m },
                    }).catch((e) => ({ ok: false, error: e.message }));
                    entry.id = logAlert(entry);
                }
                result.actions.push({ ...entry, title: msg.title, speeding });
                if (level === 'call') callHandled += 1;
                else softHandled += 1;
            }
        }

        // 2) City entry briefing (เข้าเขตเมือง → สรุปด่าน/กล้องในเมือง)
        if (s.cityBriefing && moving) {
            const town = nearestTown(fix.lat, fix.lng, { maxTier: 2, maxKm: 7 });
            const key = town ? `${town.name_th}|${town.province_th || ''}` : null;
            if (key && key !== state.lastCityKey) {
                const prevKey = state.lastCityKey;
                if (!dryRun) { state.lastCityKey = key; kvSet('last_city', key); }
                if (prevKey && (dryRun || (!recentAlert(`city:${key}`, 'soft', 240, nowMs) && !recentGlobalVoiceAlert(Math.min(45, s.voiceMinGapSec || 0), nowMs)))) {
                    const radius = s.cityBriefingRadiusKm * 1000;
                    const near = listHazards({}).filter((h) => {
                        if (!h.alert) return false;
                        if (h.group === 'checkpoint' && !alertStatus.checkpointActive) return false;
                        if (h.group === 'camera' && !alertStatus.cameraActive) return false;
                        if (h.group === 'hazard' && !alertStatus.hazardActive) return false;
                        return haversineMeters(town.lat, town.lng, h.lat, h.lng) <= radius;
                    });
                    if (near.length) {
                        const cams = near.filter((h) => h.group === 'camera').length;
                        const cps = near.filter((h) => h.group === 'checkpoint');
                        const strict = cps.filter((h) => h.severity >= 3).length;
                        const parts = [];
                        if (cps.length) parts.push(`ด่านตรวจ ${cps.length} จุด${strict ? ` (เข้มงวด ${strict})` : ''}`);
                        if (cams) parts.push(`กล้องจับความเร็ว ${cams} จุด`);
                        const others = near.length - cams - cps.length;
                        if (others) parts.push(`จุดอันตราย ${others} จุด`);
                        const isTeng = personaManager.getActivePersonaId() === 'aiteng';
                        const text = isTeng
                            ? `เข้าเขต${town.name_th}แล้วโว้ย ในรัศมี ${s.cityBriefingRadiusKm} กิโลเมตรมี${parts.join(' ')} เดี๋ยวกูคอยเตือนก่อนถึงแต่ละจุดให้!`
                            : `เข้าเขต${town.name_th}แล้วครับ ในรัศมี ${s.cityBriefingRadiusKm} กิโลเมตรมี${parts.join(' ')} บ่าวจะเตือนก่อนถึงแต่ละจุดครับ`;
                        const entry = { ts: nowMs, kind: 'city_brief', level: 'soft', refId: `city:${key}`, action: 'voice', lat: fix.lat, lng: fix.lng, message: text, speedKmh: motion.speedKmh };
                        if (!dryRun) {
                            state.lastVoiceAlertTs = nowMs;
                            entry.result = await dispatch({ action: 'voice', title: `🏙️ เข้าเขต${town.name_th}`, text, tag: `map-city-${town.name_th}` }).catch((e) => ({ ok: false, error: e.message }));
                            entry.id = logAlert(entry);
                        }
                        result.actions.push({ ...entry, title: `🏙️ เข้าเขต${town.name_th}` });
                    }
                }
            }
        }

        // 3) Arrival reminders (ถึงบ้านญาติ/ร้านประจำ → เตือนโน้ตที่จดไว้)
        if (s.arrivalReminders) {
            const place = matchSavedPlace(fix.lat, fix.lng);
            const pid = place ? place.id : null;
            if (pid !== state.lastPlaceId) {
                if (!dryRun) { state.lastPlaceId = pid; kvSet('last_place', pid); }
                if (place && place.notes && (dryRun || !recentAlert(`place:${pid}`, 'soft', 360, nowMs))) {
                    const isTeng = personaManager.getActivePersonaId() === 'aiteng';
                    const cleanName = isTeng ? place.name.replace(/ของนายท่าน$/u, '').trim() || place.name : place.name;
                    const text = isTeng
                        ? `ถึง${cleanName}แล้วโว้ย มึงจดโน้ตไว้ว่า: ${place.notes}`
                        : `ถึง${place.name}แล้วครับ นายท่านจดไว้ว่า: ${place.notes}`;
                    const entry = { ts: nowMs, kind: 'arrival', level: 'soft', refId: `place:${pid}`, action: 'voice', lat: fix.lat, lng: fix.lng, message: text };
                    if (!dryRun) {
                        entry.result = await dispatch({ action: 'voice', title: `${place.icon || '📍'} ถึง${place.name}แล้ว`, text, tag: `map-place-${pid}` }).catch((e) => ({ ok: false, error: e.message }));
                        entry.id = logAlert(entry);
                    }
                    result.actions.push({ ...entry, title: `ถึง${place.name}` });
                }
            }
        }
        return result;
    }

    // Serialised so bursts of driving-mode fixes never run two evaluations at once
    function onFix(fix) {
        if (!fix || fix.lat == null) return;
        state.pendingFix = fix;
        if (state.processing) return;
        state.processing = true;
        (async () => {
            while (state.pendingFix) {
                const f = state.pendingFix;
                state.pendingFix = null;
                try {
                    await evaluateFix(f);
                } catch (err) {
                    logger.error('[PersonalMap] evaluateFix failed:', err.message);
                }
            }
        })().finally(() => { state.processing = false; });
    }

    async function quickAddHere({ category = 'speed_camera', name = '', notes = '', maxspeed_kmh = null, severity = 2, directional = true } = {}) {
        const fx = latestFix();
        if (!fx) return { ok: false, error: 'ยังไม่มีพิกัด GPS ล่าสุดจากมือถือครับ' };
        const ageMin = (Date.now() - fx.ts) / 60000;
        const motion = deriveMotion({ ts: fx.ts, lat: fx.lat, lng: fx.lng, speedMps: fx.speed_mps, bearing: fx.bearing });
        const cat = HAZARD_CATEGORIES[category] ? category : 'hazard';
        const useHeading = directional && cat !== 'checkpoint' && cat !== 'police_check' && motion.bearing != null && (motion.speedKmh || 0) >= 10;
        const hz = upsertHazard({
            category: cat,
            name,
            notes,
            lat: fx.lat,
            lng: fx.lng,
            maxspeed_kmh,
            severity,
            heading_deg: useHeading ? motion.bearing : null,
            source: 'user',
        });
        return {
            ok: true,
            hazard: hz,
            fixAgeMin: round(ageMin, 1),
            message: `ปัก${hz.category_th}${hz.name ? ` "${hz.name}"` : ''} ที่ตำแหน่งปัจจุบันแล้วครับ${useHeading ? ` (เตือนเฉพาะทิศ${bearingToCardinal(hz.heading_deg).th})` : ''}${ageMin > 3 ? ` — หมายเหตุ พิกัดล่าสุดเมื่อ ${Math.round(ageMin)} นาทีก่อน` : ''}`,
        };
    }

    function listAlerts({ limit = 50 } = {}) {
        return db().prepare('SELECT * FROM map_alert_log ORDER BY ts DESC LIMIT ?').all(clamp(num(limit) || 50, 1, 500))
            .map((r) => ({ ...r, result: parseJson(r.result_json, {}), result_json: undefined, hhmm: bkkHHMM(r.ts), date: bkkDateLabel(r.ts) }));
    }

    function stats() {
        const d = db();
        const byCat = d.prepare('SELECT category, source, COUNT(*) AS n FROM map_hazards WHERE active = 1 GROUP BY category, source').all();
        const trips = d.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(distance_km),0) AS km FROM map_trips').get();
        return { hazards: byCat, trips: { count: trips.n, km: round(trips.km || 0, 1) }, osmImport: kvGet('osm_import', null) };
    }

    function liveSnapshot() {
        const fx = latestFix();
        const alertStatus = computeAlertStatus();
        if (!fx) return { ok: true, fix: null, driving: drivingHint(), alertStatus };
        const motion = deriveMotion({ ts: fx.ts, lat: fx.lat, lng: fx.lng, speedMps: fx.speed_mps, bearing: fx.bearing });
        const ahead = motion.bearing != null ? findHazardsAhead({ lat: fx.lat, lng: fx.lng, bearing: motion.bearing, speedKmh: motion.speedKmh }) : [];
        const place = placeLabel(fx.lat, fx.lng);
        return {
            ok: true,
            fix: { ...fx, ageSec: Math.round((Date.now() - fx.ts) / 1000), label: place.label },
            motion: { ...motion, direction_th: motion.bearing != null ? bearingToCardinal(motion.bearing).th : null },
            driving: drivingHint(),
            alertStatus,
            ahead: ahead.slice(0, 6),
            ongoingTrip: ongoingTrip(),
        };
    }

    // Voice-call / chat tool entrypoint
    async function tool(args = {}) {
        const action = String(args.action || '').trim();
        switch (action) {
            case 'hazards_ahead': {
                const live = liveSnapshot();
                if (!live.fix) return { ok: false, error: 'ยังไม่มีพิกัดล่าสุดครับ' };
                const near = live.ahead.map((h) => `${h.category_th}${h.name ? ` ${h.name}` : ''} อีก ${fmtKm(h.distance_m)}`);
                return {
                    ok: true,
                    speedKmh: live.motion.speedKmh,
                    direction: live.motion.direction_th,
                    location: live.fix.label,
                    fixAgeSec: live.fix.ageSec,
                    ahead: live.ahead.map((h) => ({ category: h.category_th, name: h.name, distance_m: h.distance_m, maxspeed_kmh: h.maxspeed_kmh })),
                    summary_th: near.length ? `ข้างหน้ามี ${near.join(', ')}` : 'ข้างหน้าในระยะเตือนยังไม่มีกล้องหรือด่านที่บันทึกไว้ครับ',
                };
            }
            case 'route_hazards': {
                const r = await routeScan({ from: args.from || 'current', to: args.to, roundTrip: !!args.round_trip, fetchImpl });
                if (!r.ok) return r;
                return {
                    ok: true,
                    summary_th: r.summary_th,
                    legs: r.legs.map((l) => ({
                        name: l.name, from: l.from.label, to: l.to.label, distance_km: l.distance_km, duration_min: l.duration_min,
                        hazards: l.hazards.map((h) => ({ category: h.category_th, name: h.label || h.name, km: round(h.along_m / 1000, 1), eta_min: h.eta_min, maxspeed_kmh: h.maxspeed_kmh, strict: h.severity >= 3 })),
                    })),
                };
            }
            case 'plan_departure': {
                const r = await planDeparture({ from: args.from || 'current', to: args.to, arriveBy: args.arrive_by, bufferMin: args.buffer_min, stopMin: args.stop_min, fetchImpl });
                if (!r.ok) return r;
                const out = { ok: true, message_th: r.message_th, leaveHHMM: r.leaveHHMM, arriveHHMM: r.arriveHHMM, alreadyLate: r.alreadyLate, breakdown: r.breakdown, hazards_on_route: r.route.hazards.length };
                if (args.remind && !r.alreadyLate) out.reminder = await scheduleDepartureReminder(r);
                return out;
            }
            case 'add_hazard_here': {
                return quickAddHere({ category: args.category, name: args.name, notes: args.notes, maxspeed_kmh: args.maxspeed_kmh, severity: args.severity });
            }
            case 'save_place_here': {
                const fx = latestFix();
                if (!fx) return { ok: false, error: 'ยังไม่มีพิกัด GPS ล่าสุดครับ' };
                if (!args.name) return { ok: false, error: 'กรุณาบอกชื่อสถานที่ครับ' };
                const place = personalDb.upsertSavedPlace({ name: args.name, category: args.category || 'other', lat: fx.lat, lng: fx.lng, notes: args.notes || '' });
                return { ok: true, place, message: `บันทึก "${place.name}" ไว้ในแผนที่แล้วครับ` };
            }
            case 'recent_trips': {
                const trips = listTrips({ days: num(args.days) || 7, limit: 10 });
                return {
                    ok: true,
                    trips: trips.map((t) => ({ date: t.date, start: t.start_hhmm, end: t.end_hhmm, from: t.start_label, to: t.end_label, km: t.distance_km, min: Math.round(t.duration_min), max_kmh: t.max_speed_kmh })),
                };
            }
            case 'nearby_pins': {
                const at = await resolveLocation(args.near || 'current', { fetchImpl });
                if (!at.ok) return at;
                const radius = (num(args.radius_km) || 15) * 1000;
                const pins = listHazards({}).map((h) => ({ ...h, d: haversineMeters(at.lat, at.lng, h.lat, h.lng) }))
                    .filter((h) => h.d <= radius).sort((a, b) => a.d - b.d).slice(0, 15);
                return {
                    ok: true,
                    near: at.label,
                    pins: pins.map((h) => ({ category: h.category_th, name: h.name, km: round(h.d / 1000, 1), maxspeed_kmh: h.maxspeed_kmh, strict: h.severity >= 3 })),
                };
            }
            case 'share_location': {
                const r = await share.create({ hours: args.hours, minutes: args.minutes, label: args.label || args.name || '', showSpeed: args.show_speed !== false, trailMin: args.trail_min != null ? args.trail_min : 30 });
                const l = r.link;
                if (args.notify !== false) {
                    await dispatch({ action: 'notify', title: '🔗 ลิงก์แชร์ตำแหน่ง (หมดอายุ ' + l.expires_th + ')', text: l.url, category: 'mapShare', tag: `map-share-new-${l.token.slice(0, 8)}`, urgency: 'normal' }).catch(() => null);
                }
                return {
                    ok: true,
                    url: l.url,
                    expires_th: l.expires_th,
                    minutes_left: l.minutes_left,
                    public_ready: r.funnel.public,
                    message: `สร้างลิงก์แชร์ตำแหน่งแล้วครับ หมดอายุ ${l.expires_th} น. ส่งลิงก์นี้ให้คนในครอบครัวได้เลย: ${l.url}`
                        + (r.funnel.public ? '' : ' (⚠️ เปิดช่องทางสาธารณะไม่สำเร็จ คนนอก Tailscale อาจยังเปิดไม่ได้)'),
                };
            }
            case 'list_shares': {
                const links = share.list();
                return { ok: true, count: links.length, links: links.map((l) => ({ token: l.token, label: l.label, url: l.url, expires_th: l.expires_th, minutes_left: l.minutes_left, views: l.views })) };
            }
            case 'revoke_share': {
                const r = await share.revoke(args.token || 'all');
                return { ok: true, revoked: r.revoked, message: r.revoked ? `ยกเลิกลิงก์แชร์ตำแหน่งแล้ว ${r.revoked} ลิงก์ครับ` : 'ไม่มีลิงก์ที่ต้องยกเลิกครับ' };
            }
            case 'set_alerts': {
                const target = String(args.target || 'checkpoint').toLowerCase();
                const patch = {};
                if (args.snooze_min != null && Number(args.snooze_min) > 0) {
                    patch.checkpointSnoozeMin = Number(args.snooze_min);
                } else if (target === 'all') {
                    patch.alertsEnabled = args.enabled !== false;
                } else if (target === 'camera') {
                    patch.cameraAlertsEnabled = args.enabled !== false;
                } else if (target === 'hazard') {
                    patch.hazardAlertsEnabled = args.enabled !== false;
                } else {
                    patch.checkpointAlertsEnabled = args.enabled !== false;
                }
                const out = applyQuickAlertToggle(patch);
                const st = out.alertStatus;
                const isTeng = personaManager.getActivePersonaId() === 'aiteng';
                let msg = '';
                if (patch.checkpointSnoozeMin) {
                    msg = isTeng
                        ? `พักเสียงเตือนด่านตรวจให้แล้ว ${patch.checkpointSnoozeMin} นาที (ถึง ${st.checkpointSnoozeUntilHHMM} น.) ขี่มอเตอร์ไซค์สบายหูได้เลยมึง!`
                        : `พักการแจ้งเตือนด่านตรวจไว้ ${patch.checkpointSnoozeMin} นาที (ถึง ${st.checkpointSnoozeUntilHHMM} น.) แล้วครับ`;
                } else if (target === 'all') {
                    msg = st.alertsEnabled
                        ? (isTeng ? 'เปิดระบบเตือนขับรถทั้งหมดให้แล้วโว้ย!' : 'เปิดระบบแจ้งเตือนขณะขับรถทั้งหมดแล้วครับ')
                        : (isTeng ? 'ปิดระบบเตือนขับรถทั้งหมดให้แล้ว เงียบสนิทแน่นอน!' : 'ปิดระบบแจ้งเตือนขณะขับรถทั้งหมดแล้วครับ');
                } else if (target === 'camera') {
                    msg = st.cameraEnabled
                        ? (isTeng ? 'เปิดเตือนกล้องจับความเร็วให้แล้ว!' : 'เปิดแจ้งเตือนกล้องจับความเร็วแล้วครับ')
                        : (isTeng ? 'ปิดเตือนกล้องจับความเร็วให้แล้ว!' : 'ปิดแจ้งเตือนกล้องจับความเร็วแล้วครับ');
                } else {
                    msg = st.checkpointEnabled
                        ? (isTeng ? 'เปิดแจ้งเตือนด่านตรวจให้แล้วนะมึง!' : 'เปิดการแจ้งเตือนด่านตรวจแล้วครับ')
                        : (isTeng ? 'ปิดแจ้งเตือนด่านตรวจให้แล้ว ขับมอเตอร์ไซค์สบายหูเลยมึง!' : 'ปิดการแจ้งเตือนด่านตรวจแล้วครับ');
                }
                return { ok: true, alertStatus: st, settings: out.settings, message: msg };
            }
            default:
                return { ok: false, error: 'action ต้องเป็น hazards_ahead | route_hazards | plan_departure | add_hazard_here | save_place_here | recent_trips | nearby_pins | share_location | list_shares | revoke_share | set_alerts' };
        }
    }

    async function scheduleDepartureReminder(plan) {
        const vc = getVoiceCall();
        if (!vc || typeof vc.scheduleCall !== 'function') return { ok: false, error: 'ระบบโทรไม่พร้อม' };
        const s = getSettings();
        const remindTs = Math.max(Date.now() + 60000, plan.leaveTs - s.departureReminderLeadMin * 60000);
        const isTeng = personaManager.getActivePersonaId() === 'aiteng';
        const message = isTeng
            ? `เฮ้ย ได้เวลาเตรียมตัวแล้วโว้ย มึงต้องออกเดินทางไป${plan.route.to.label}ตอน ${plan.leaveHHMM} น. ถึงจะทัน ${plan.arriveHHMM} น.${plan.route.hazards.length ? ` ระหว่างทางมีกล้องหรือด่าน ${plan.route.hazards.length} จุดนะมึง` : ''}`
            : `ได้เวลาเตรียมตัวแล้วครับนายท่าน ควรออกเดินทางไป${plan.route.to.label}เวลา ${plan.leaveHHMM} น. เพื่อถึงภายใน ${plan.arriveHHMM} น.${plan.route.hazards.length ? ` ระหว่างทางมีกล้องหรือด่านตรวจ ${plan.route.hazards.length} จุด` : ''} ครับ`;
        return vc.scheduleCall({
            run_at_iso: bkkIso(remindTs),
            title: `เตรียมออกเดินทางไป${plan.route.to.label}`,
            message,
            briefing: false,
            source: 'personal-map',
        });
    }

    function getAiChatHistory(limit = 30) {
        return db().prepare('SELECT id, ts, role, text, action_json FROM map_ai_chat ORDER BY id DESC LIMIT ?')
            .all(clamp(num(limit) || 30, 1, 100))
            .reverse()
            .map((r) => ({ id: r.id, ts: r.ts, hhmm: bkkHHMM(r.ts), role: r.role, text: r.text, mapAction: parseJson(r.action_json, null) }));
    }

    function saveAiChatMessage(role, text, mapAction = null) {
        const d = db();
        d.prepare('INSERT INTO map_ai_chat (ts, role, text, action_json) VALUES (?, ?, ?, ?)')
            .run(Date.now(), String(role || 'user'), String(text || '').slice(0, 4000), mapAction ? JSON.stringify(mapAction).slice(0, 20000) : null);
        // Keep last 80 rows
        d.prepare('DELETE FROM map_ai_chat WHERE id NOT IN (SELECT id FROM map_ai_chat ORDER BY id DESC LIMIT 80)').run();
    }

    function clearAiChatHistory() {
        db().exec('DELETE FROM map_ai_chat');
        return { ok: true };
    }

    function getDiagnostics() {
        const d = db();
        const now = Date.now();
        const lastTel = d.prepare(`SELECT ts, app_version, device_name, android_version, lat, lng, accuracy_m, speed_mps, battery_pct, location_provider
            FROM phone_telemetry WHERE app_version != '' ORDER BY ts DESC LIMIT 1`).get() || null;
        const fx = latestFix();
        const last24 = d.prepare('SELECT ts, accuracy_m FROM phone_telemetry WHERE lat IS NOT NULL AND ts >= ? ORDER BY ts ASC')
            .all(now - 24 * 3600000);
        let highFreq24h = 0;
        for (let i = 1; i < last24.length; i++) {
            if (last24[i].ts - last24[i - 1].ts <= 12000) highFreq24h += 1;
        }
        const geofence = mobileContext && typeof mobileContext.getGeofenceState === 'function'
            ? mobileContext.getGeofenceState()
            : { states: {}, mutedPlaceIds: [], overlaps: [], recentEvents: [] };
        const persona = personaManager.getActivePersona ? personaManager.getActivePersona() : { id: 'wahid', name: 'วาฮิด', emoji: '🎩' };
        const osm = kvGet('osm_import', null);
        const osmAgeDays = osm && osm.at ? round((now - osm.at) / 86400000, 1) : null;
        const appVer = (lastTel && lastTel.app_version) || '';
        const verParts = appVer.split('.').map((x) => parseInt(x, 10) || 0);
        const hasGeofenceFix = verParts.length >= 3 && (verParts[0] > 1 || (verParts[0] === 1 && (verParts[1] > 9 || (verParts[1] === 9 && verParts[2] >= 1))));
        const fixAgeSec = fx ? Math.round((now - fx.ts) / 1000) : null;

        const checks = [];
        checks.push({
            id: 'app_geofence_fix',
            status: hasGeofenceFix ? 'ok' : (appVer ? 'warn' : 'info'),
            title: appVer ? `แอป Homelab Android v${appVer}` : 'ยังไม่พบเวอร์ชันแอป',
            detail: hasGeofenceFix
                ? 'รองรับ setInitialTrigger(0) + โหมดขับรถ + ระบบกันเสียงพูดซ้ำเมื่อเปิดแอปแล้ว'
                : 'แนะนำอัปเดตแอป Homelab Android ≥ v1.9.1 (ล่าสุด v1.10.1)',
        });
        if (geofence.overlaps && geofence.overlaps.length) {
            const ov = geofence.overlaps[0];
            checks.push({
                id: 'place_overlap',
                status: 'warn',
                title: `พบหมุดสถานที่ซ้อนทับ ${geofence.overlaps.length} คู่`,
                detail: `"${ov.a.name}" กับ "${ov.b.name}" ห่างกันแค่ ${ov.distanceM} ม. — เซิร์ฟเวอร์บล็อกการพูดซ้ำ 2 รอบให้แล้ว แต่แนะนำแยกพิกัดหรือปิดเสียงจุดใดจุดหนึ่ง`,
            });
        } else {
            checks.push({
                id: 'place_overlap',
                status: 'ok',
                title: 'หมุดสถานที่ Geofence ไม่ซ้อนทับ',
                detail: 'พิกัดสถานที่แต่ละจุดแยกกันชัดเจน ไม่ยิงเตือนซ้อนกัน',
            });
        }
        checks.push({
            id: 'gps_freshness',
            status: fixAgeSec == null ? 'warn' : (fixAgeSec <= 1800 ? 'ok' : 'warn'),
            title: fixAgeSec == null ? 'ยังไม่มีพิกัด GPS' : `GPS อัปเดตล่าสุด ${fixAgeSec < 90 ? `${fixAgeSec} วิ` : `${Math.round(fixAgeSec / 60)} นาที`}ที่แล้ว`,
            detail: `เก็บพิกัด 24 ชม. ล่าสุด ${last24.length} จุด (โหมดขับรถความถี่สูง ${highFreq24h} จุด) · ความแม่นยำ ±${Math.round((fx && fx.accuracy_m) || 0)} ม.`,
        });
        if (lastTel && lastTel.battery_pct != null && lastTel.battery_pct <= 15) {
            checks.push({
                id: 'phone_battery',
                status: 'warn',
                title: `แบตมือถือเหลือ ${lastTel.battery_pct}%`,
                detail: 'แบตเหลือน้อย Android อาจจำกัด GPS เบื้องหลังได้ ชาร์จไว้ก่อนออกเดินทาง',
            });
        }

        return {
            ok: true,
            telemetry: {
                appVersion: appVer,
                deviceName: (lastTel && lastTel.device_name) || '',
                androidVersion: (lastTel && lastTel.android_version) || '',
                lastFixTs: fx ? fx.ts : null,
                lastFixAgeSec: fixAgeSec,
                lastAccuracyM: fx && fx.accuracy_m != null ? Math.round(fx.accuracy_m) : null,
                batteryPct: lastTel ? lastTel.battery_pct : null,
                gpsSamples24h: last24.length,
                highFreqSamples24h: highFreq24h,
                hasGeofenceFix,
            },
            driving: drivingHint(),
            geofence,
            osm: { ...(osm || {}), ageDays: osmAgeDays },
            activePersona: { id: persona.id, name: persona.name, emoji: persona.emoji },
            checks,
        };
    }

    const aiCopilot = createMapAiCopilot({
        getDiagnostics,
        getTripAnalytics: tripAnalytics,
        listTrips,
        getTrip,
        updateTrip,
        listPlaces: listSavedPlaces,
        listHazards,
        liveSnapshot,
        routeScan,
        planDeparture,
        applyQuickAlertToggle,
        getAlertStatus: computeAlertStatus,
        getChatHistory: getAiChatHistory,
        saveChatMessage: saveAiChatMessage,
        kvGet,
        kvSet,
        fetchImpl,
    });

    async function handle(req, res, p, url, { sendJson, readJsonBody }) {
        if (!p.startsWith('/api/map/')) return false;
        res.setHeader('Cache-Control', 'no-store');
        try {
            const body = async (max = 64 * 1024) => {
                const b = await readJsonBody(req, max).catch(() => ({}));
                return b && typeof b === 'object' ? b : {};
            };
            if (await share.handle(req, res, p, url, { sendJson, readJsonBody })) return true;
            if (req.method === 'GET' && p === '/api/map/state') {
                const persona = personaManager.getActivePersona ? personaManager.getActivePersona() : { id: 'wahid', name: 'วาฮิด', emoji: '🎩' };
                const s = getSettings();
                sendJson(res, 200, {
                    ok: true,
                    settings: s,
                    alertStatus: computeAlertStatus(s),
                    categories: HAZARD_CATEGORIES,
                    tripCategories: TRIP_CATEGORIES,
                    stats: stats(),
                    driving: drivingHint(),
                    pace: personalPaceFactor(),
                    activePersona: { id: persona.id, name: persona.name, emoji: persona.emoji },
                });
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/alerts/quick') {
                const b = await body();
                sendJson(res, 200, applyQuickAlertToggle(b));
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/diagnostics') {
                sendJson(res, 200, getDiagnostics());
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/geofence') {
                const st = mobileContext && typeof mobileContext.getGeofenceState === 'function'
                    ? mobileContext.getGeofenceState()
                    : { ok: true, states: {}, mutedPlaceIds: [], overlaps: [], recentEvents: [] };
                sendJson(res, 200, st);
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/geofence/mute') {
                if (!mobileContext || typeof mobileContext.setPlaceMute !== 'function') {
                    sendJson(res, 501, { ok: false, error: 'geofence manager unavailable' });
                    return true;
                }
                const b = await body();
                sendJson(res, 200, mobileContext.setPlaceMute(b.placeId, b.muted !== false));
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/pins') {
                const bbox = url.searchParams.get('bbox');
                let bb = null;
                if (bbox) { const [south, west, north, east] = bbox.split(',').map(Number); bb = { south, west, north, east }; }
                const geofenceState = mobileContext && typeof mobileContext.getGeofenceState === 'function'
                    ? mobileContext.getGeofenceState()
                    : { mutedPlaceIds: [], overlaps: [] };
                sendJson(res, 200, {
                    ok: true,
                    hazards: listHazards({ bbox: bb, includeInactive: url.searchParams.get('all') === '1' }),
                    places: listSavedPlaces(),
                    mutedPlaceIds: geofenceState.mutedPlaceIds || [],
                    overlaps: geofenceState.overlaps || [],
                });
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/hazards') {
                sendJson(res, 200, { ok: true, hazard: upsertHazard(await body()) });
                return true;
            }
            if (req.method === 'DELETE' && p === '/api/map/hazards') {
                const out = deleteHazard(url.searchParams.get('id') || (await body()).id);
                sendJson(res, out.ok ? 200 : 404, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/hazards/feedback') {
                const b = await body();
                const out = hazardFeedback(b.id, b.vote);
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/hazards/here') {
                const out = await quickAddHere(await body());
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/osm-import') {
                const b = await body();
                const out = await importOsmHazards({ scope: b.scope || getSettings().osmScope || 'th', fetchImpl });
                sendJson(res, out.ok ? 200 : 502, out);
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/trips/analytics') {
                sendJson(res, 200, { ok: true, ...tripAnalytics({ days: url.searchParams.get('days') }) });
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/trips/rebuild') {
                const b = await body();
                sendJson(res, 200, await rebuildTrips({ full: !!b.full, repairLoops: b.repairLoops !== false, fetchImpl }));
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/trips') {
                sendJson(res, 200, {
                    ok: true,
                    trips: listTrips({
                        days: url.searchParams.get('days'),
                        limit: url.searchParams.get('limit'),
                        category: url.searchParams.get('category') || '',
                        query: url.searchParams.get('q') || '',
                    }),
                    pace: personalPaceFactor(),
                    analytics: tripAnalytics({ days: url.searchParams.get('days') }),
                });
                return true;
            }
            if (req.method === 'GET' && p.startsWith('/api/map/trips/')) {
                const t = getTrip(p.split('/').pop());
                sendJson(res, t ? 200 : 404, t ? { ok: true, trip: t } : { ok: false, error: 'not found' });
                return true;
            }
            if ((req.method === 'PATCH' || req.method === 'PUT' || req.method === 'POST') && p.startsWith('/api/map/trips/')) {
                const tid = p.split('/').pop();
                const updated = updateTrip(tid, await body());
                sendJson(res, updated ? 200 : 404, updated ? { ok: true, trip: updated } : { ok: false, error: 'not found' });
                return true;
            }
            if (req.method === 'DELETE' && p.startsWith('/api/map/trips/')) {
                sendJson(res, 200, deleteTrip(p.split('/').pop()));
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/export') {
                const format = String(url.searchParams.get('format') || 'json').toLowerCase();
                if (format === 'gpx') {
                    const tid = url.searchParams.get('tripId');
                    const trip = tid ? getTrip(tid) : null;
                    if (!trip) { sendJson(res, 404, { ok: false, error: 'trip not found' }); return true; }
                    const xml = exportGpx(trip);
                    res.writeHead(200, {
                        'Content-Type': 'application/gpx+xml; charset=utf-8',
                        'Content-Disposition': `attachment; filename="trip-${trip.id}-${trip.date}.gpx"`,
                    });
                    res.end(xml);
                    return true;
                }
                const data = {
                    exportedAt: new Date().toISOString(),
                    version: 2,
                    places: listSavedPlaces(),
                    hazards: listHazards({ includeInactive: false }).filter((h) => h.source !== 'osm' || h.user_edited),
                    trips: listTrips({ days: 3650, limit: 1000 }),
                };
                if (url.searchParams.get('download') === '1') {
                    res.writeHead(200, {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Content-Disposition': `attachment; filename="homelab-personal-map-${bkkDateLabel(Date.now())}.json"`,
                    });
                    res.end(JSON.stringify(data, null, 2));
                    return true;
                }
                sendJson(res, 200, { ok: true, data });
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/import') {
                const b = await body(2 * 1024 * 1024);
                sendJson(res, 200, importMapData(b.data || b));
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/ai/history') {
                sendJson(res, 200, { ok: true, messages: getAiChatHistory(url.searchParams.get('limit') || 30) });
                return true;
            }
            if (req.method === 'DELETE' && p === '/api/map/ai/history') {
                sendJson(res, 200, clearAiChatHistory());
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/ai/ask') {
                const b = await body();
                sendJson(res, 200, await aiCopilot.ask({ message: b.message || b.q || '' }));
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/ai/insights') {
                const b = await body();
                sendJson(res, 200, await aiCopilot.generateInsights({ days: b.days || 30, force: !!b.force }));
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/ai/route-brief') {
                const b = await body();
                const out = await aiCopilot.briefRoute({ from: b.from, to: b.to, roundTrip: !!b.roundTrip, legs: b.legs });
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/ai/enrich-trip') {
                const b = await body();
                const out = await aiCopilot.enrichTrip(b.tripId || b.id);
                sendJson(res, out.ok ? 200 : 404, out);
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/live') {
                sendJson(res, 200, liveSnapshot());
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/route-scan') {
                const b = await body();
                const out = await routeScan({ from: b.from || 'current', to: b.to, roundTrip: !!b.roundTrip, fetchImpl });
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/navigate') {
                const b = await body();
                const out = await navigateTurnByTurn({ from: b.from || 'current', to: b.to, fetchImpl });
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/3d-buildings') {
                sendJson(res, 200, { ok: true, buildings: list3dBuildings() });
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/3d-buildings') {
                const b = await body();
                const out = upsert3dBuilding(b);
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            const m3dDel = p.match(/^\/api\/map\/3d-buildings\/([^/]+)$/);
            if (req.method === 'DELETE' && m3dDel) {
                sendJson(res, 200, delete3dBuilding(decodeURIComponent(m3dDel[1])));
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/plan-departure') {
                const b = await body();
                const out = await planDeparture({ from: b.from || 'current', to: b.to, arriveBy: b.arriveBy, bufferMin: b.bufferMin, stopMin: b.stopMin, fetchImpl });
                if (out.ok && b.remind && !out.alreadyLate) out.reminder = await scheduleDepartureReminder(out);
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/search') {
                const out = await resolveLocation(url.searchParams.get('q') || '', { fetchImpl });
                sendJson(res, out.ok ? 200 : 404, out);
                return true;
            }
            if (p === '/api/map/settings') {
                if (req.method === 'POST') {
                    const next = updateSettings(await body());
                    sendJson(res, 200, { ok: true, settings: next, alertStatus: computeAlertStatus(next) });
                    return true;
                }
                const cur = getSettings();
                sendJson(res, 200, { ok: true, settings: cur, alertStatus: computeAlertStatus(cur) });
                return true;
            }
            if (req.method === 'GET' && p === '/api/map/alerts') {
                sendJson(res, 200, { ok: true, alerts: listAlerts({ limit: url.searchParams.get('limit') }) });
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/simulate') {
                const b = await body();
                const fix = { ts: Date.now(), lat: num(b.lat), lng: num(b.lng), speedKmh: num(b.speedKmh), bearing: num(b.bearing), simulated: true };
                sendJson(res, 200, await evaluateFix(fix, { dryRun: b.dryRun !== false, force: true }));
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/test-alert') {
                const b = await body();
                const action = ACTIONS.includes(b.action) ? b.action : 'voice';
                const isTeng = personaManager.getActivePersonaId() === 'aiteng';
                const text = action === 'call'
                    ? (isTeng
                        ? 'เฮ้ยทดสอบโทรเตือนโว้ย ข้างหน้าอีก 1.8 กิโลเมตรมีกล้องจับความเร็ว จำกัด 90 อย่าซิ่งเกินเดี๋ยวโดนใบสั่ง!'
                        : 'ทดสอบระบบเตือนครับนายท่าน อีกประมาณ 1.8 กิโลเมตรข้างหน้ามีกล้องจับความเร็ว จำกัด 90 กรุณาชะลอความเร็วด้วยครับ')
                    : (isTeng
                        ? 'ทดสอบเสียงเตือนโว้ย ข้างหน้า 2 กิโลเมตรมีด่านตรวจ เตรียมชะลอรถไว้ด้วยมึง!'
                        : 'ทดสอบเสียงเตือนครับ ข้างหน้า 2 กิโลเมตรมีด่านตรวจ เตรียมชะลอความเร็วครับ');
                const r = await dispatch({ action, title: '🧪 ทดสอบระบบเตือนแผนที่', text, category: action === 'call' ? 'speedCamera' : 'mapAlert', tag: 'map-test' });
                logAlert({ ts: Date.now(), kind: 'test', level: action === 'call' ? 'call' : 'soft', refId: 'test', action, message: text, result: r });
                sendJson(res, 200, { ok: true, result: r });
                return true;
            }
            if (req.method === 'POST' && p === '/api/map/tool') {
                sendJson(res, 200, await tool(await body()));
                return true;
            }
            sendJson(res, 404, { ok: false, error: 'not found' });
        } catch (err) {
            sendJson(res, 400, { ok: false, error: err.message });
        }
        return true;
    }

    function start() {
        stop();
        const tick = async () => {
            try { await rebuildTrips({ fetchImpl }); } catch (err) { logger.error('[PersonalMap] trip build failed:', err.message); }
            try {
                const s = getSettings();
                const last = kvGet('osm_import', null);
                const ageDays = last && last.at ? (Date.now() - last.at) / 86400000 : Infinity;
                if (s.osmScope !== 'off' && s.osmAutoRefreshDays > 0 && ageDays >= s.osmAutoRefreshDays) {
                    const r = await importOsmHazards({ scope: s.osmScope, fetchImpl });
                    if (!r.ok) kvSet('osm_import_error', { at: Date.now(), error: r.error });
                }
            } catch (err) { logger.error('[PersonalMap] OSM refresh failed:', err.message); }
        };
        const first = setTimeout(tick, 45000);
        const every = setInterval(tick, 10 * 60000);
        first.unref && first.unref();
        every.unref && every.unref();
        timers = [first, every];
        share.start();
    }
    function stop() { for (const t of timers) { clearTimeout(t); clearInterval(t); } timers = []; share.stop(); }

    return {
        handle,
        onFix,
        evaluateFix,
        drivingHint,
        tool,
        quickAddHere,
        liveSnapshot,
        listAlerts,
        getDiagnostics,
        aiCopilot,
        scheduleDepartureReminder,
        start,
        stop,
        share,
        _state: state,
    };
}

module.exports = {
    createPersonalMapManager,
    HAZARD_CATEGORIES,
    TRIP_CATEGORIES,
    DEFAULT_SETTINGS,
    getSettings,
    updateSettings,
    sanitizeSettings,
    computeAlertStatus,
    applyQuickAlertToggle,
    listHazards,
    getHazard,
    upsertHazard,
    deleteHazard,
    hazardFeedback,
    importOsmHazards,
    osmElementsToHazards,
    resolveLocation,
    routeScan,
    navigateTurnByTurn,
    list3dBuildings,
    upsert3dBuilding,
    delete3dBuilding,
    planDeparture,
    parseArriveBy,
    trafficFactor,
    personalPaceFactor,
    hazardsAlongRoute,
    findHazardsAhead,
    buildAlertText,
    filterGpsSpikes,
    segmentTrips,
    rebuildTrips,
    listTrips,
    getTrip,
    updateTrip,
    deleteTrip,
    tripAnalytics,
    exportGpx,
    importMapData,
    simplifyPath,
    nearestTown,
};
