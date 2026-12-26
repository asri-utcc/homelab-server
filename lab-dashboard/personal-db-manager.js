'use strict';

/**
 * personal-db-manager.js
 * -----------------------------------------------------------------------------
 * Unified Personal Profile, Wearable Registry, Device Telemetry & Health Vault
 * powered by Node.js 24 built-in `node:sqlite` (DatabaseSync) — zero npm deps.
 *
 * Database file: ~/.gemini/personal-vault.db (SQLite WAL mode)
 * Designed for:
 *   - User Profile (นายท่าน) + personal goals & health notes
 *   - Wearable Devices (REDMI Watch 6 via Mi Fitness / Health Connect, Phone,
 *     and future Smart Rings / biometric sensors)
 *   - Phone Telemetry (GPS coordinates, battery/temp/voltage, RAM, storage,
 *     Wi-Fi/cell network, connected Bluetooth devices)
 *   - Health Time-Series Samples (Heart Rate, Resting HR, HRV, SpO2, Steps,
 *     Sleep Sessions + stages, Calories, Distance, Workouts, Skin Temp,
 *     Respiratory Rate, Weight, Stress) with idempotent `record_uid` upsert.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { DatabaseSync } = require('node:sqlite');

const GEMINI_DIR = process.env.HOMELAB_DATA_DIR
    || (fs.existsSync('/home/dev/.gemini') ? '/home/dev/.gemini' : path.join(os.homedir(), '.gemini'));
const DB_PATH = path.join(GEMINI_DIR, 'personal-vault.db');

let dbInstance = null;

function ensureDb() {
    if (dbInstance) return dbInstance;
    fs.mkdirSync(GEMINI_DIR, { recursive: true });
    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
    db.exec('PRAGMA foreign_keys = ON;');

    db.exec(`
        CREATE TABLE IF NOT EXISTS user_profile (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            display_name TEXT NOT NULL DEFAULT 'นายท่าน',
            birth_date TEXT DEFAULT '',
            gender TEXT DEFAULT '',
            height_cm REAL DEFAULT NULL,
            weight_kg REAL DEFAULT NULL,
            blood_type TEXT DEFAULT '',
            daily_step_goal INTEGER NOT NULL DEFAULT 8000,
            sleep_goal_min INTEGER NOT NULL DEFAULT 450,
            resting_hr_target INTEGER DEFAULT NULL,
            emergency_contact TEXT DEFAULT '',
            health_notes TEXT DEFAULT '',
            updated_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS wearable_devices (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            mac_address TEXT DEFAULT '',
            device_type TEXT NOT NULL DEFAULT 'watch',
            brand TEXT DEFAULT '',
            ecosystem TEXT DEFAULT 'mi_fitness',
            is_trusted_auth INTEGER NOT NULL DEFAULT 0,
            battery_pct INTEGER DEFAULT NULL,
            connected INTEGER NOT NULL DEFAULT 0,
            last_seen_at INTEGER NOT NULL DEFAULT 0,
            metadata_json TEXT DEFAULT '{}',
            created_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS phone_telemetry (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts INTEGER NOT NULL,
            device_id TEXT NOT NULL DEFAULT 'primary-phone',
            device_name TEXT DEFAULT '',
            android_version TEXT DEFAULT '',
            app_version TEXT DEFAULT '',
            lat REAL DEFAULT NULL,
            lng REAL DEFAULT NULL,
            accuracy_m REAL DEFAULT NULL,
            altitude_m REAL DEFAULT NULL,
            speed_mps REAL DEFAULT NULL,
            bearing REAL DEFAULT NULL,
            location_provider TEXT DEFAULT '',
            battery_pct INTEGER DEFAULT NULL,
            is_charging INTEGER DEFAULT 0,
            charge_type TEXT DEFAULT '',
            battery_temp_c REAL DEFAULT NULL,
            battery_voltage_mv INTEGER DEFAULT NULL,
            network_type TEXT DEFAULT '',
            wifi_ssid TEXT DEFAULT '',
            wifi_rssi INTEGER DEFAULT NULL,
            ram_used_mb INTEGER DEFAULT NULL,
            ram_total_mb INTEGER DEFAULT NULL,
            storage_free_gb REAL DEFAULT NULL,
            storage_total_gb REAL DEFAULT NULL,
            screen_on INTEGER DEFAULT NULL,
            uptime_sec INTEGER DEFAULT NULL,
            connected_bt_json TEXT DEFAULT '[]',
            extra_json TEXT DEFAULT '{}'
        );
        CREATE INDEX IF NOT EXISTS idx_phone_telemetry_ts ON phone_telemetry(ts DESC);
        CREATE INDEX IF NOT EXISTS idx_phone_telemetry_device_ts ON phone_telemetry(device_id, ts DESC);

        CREATE TABLE IF NOT EXISTS health_samples (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            record_uid TEXT NOT NULL UNIQUE,
            ts INTEGER NOT NULL,
            end_ts INTEGER DEFAULT NULL,
            metric TEXT NOT NULL,
            value REAL DEFAULT NULL,
            value_text TEXT DEFAULT '',
            unit TEXT DEFAULT '',
            source_app TEXT DEFAULT '',
            source_device TEXT DEFAULT '',
            metadata_json TEXT DEFAULT '{}',
            ingested_at INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_health_metric_ts ON health_samples(metric, ts DESC);
        CREATE INDEX IF NOT EXISTS idx_health_ts ON health_samples(ts DESC);

        CREATE TABLE IF NOT EXISTS geocode_cache (
            grid_key TEXT PRIMARY KEY,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            label TEXT NOT NULL DEFAULT '',
            address_json TEXT DEFAULT '{}',
            updated_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS saved_places (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'other',
            icon TEXT NOT NULL DEFAULT '📍',
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            radius_m INTEGER NOT NULL DEFAULT 150,
            notes TEXT DEFAULT '',
            created_at INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS phone_photo_index (
            media_id TEXT PRIMARY KEY,
            device_id TEXT NOT NULL DEFAULT 'primary-phone',
            display_name TEXT NOT NULL DEFAULT '',
            bucket_name TEXT NOT NULL DEFAULT '',
            mime_type TEXT DEFAULT 'image/jpeg',
            taken_at INTEGER NOT NULL DEFAULT 0,
            date_ymd TEXT NOT NULL DEFAULT '',
            lat REAL DEFAULT NULL,
            lng REAL DEFAULT NULL,
            place_label TEXT DEFAULT '',
            width INTEGER DEFAULT NULL,
            height INTEGER DEFAULT NULL,
            size_bytes INTEGER DEFAULT NULL,
            ocr_text TEXT NOT NULL DEFAULT '',
            summary_text TEXT NOT NULL DEFAULT '',
            tags_json TEXT NOT NULL DEFAULT '[]',
            phone_numbers_json TEXT NOT NULL DEFAULT '[]',
            ocr_status TEXT NOT NULL DEFAULT 'pending',
            ocr_model TEXT DEFAULT '',
            indexed_at INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_photo_taken ON phone_photo_index(taken_at DESC);
        CREATE INDEX IF NOT EXISTS idx_photo_date ON phone_photo_index(date_ymd DESC);
        CREATE INDEX IF NOT EXISTS idx_photo_bucket ON phone_photo_index(bucket_name, taken_at DESC);
        CREATE INDEX IF NOT EXISTS idx_photo_ocr_status ON phone_photo_index(ocr_status, taken_at DESC);

        CREATE VIRTUAL TABLE IF NOT EXISTS phone_photo_fts USING fts5(
            media_id UNINDEXED,
            display_name,
            bucket_name,
            place_label,
            ocr_text,
            summary_text,
            tags_text,
            phone_numbers,
            tokenize='unicode61'
        );

        CREATE TABLE IF NOT EXISTS phone_access_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts INTEGER NOT NULL,
            source TEXT NOT NULL,
            action TEXT NOT NULL,
            query_json TEXT DEFAULT '{}',
            result_count INTEGER NOT NULL DEFAULT 0,
            caller TEXT NOT NULL DEFAULT 'ai',
            status TEXT NOT NULL DEFAULT 'ok',
            duration_ms INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_phone_audit_ts ON phone_access_audit(ts DESC);
    `);

    // Seed singleton profile row
    const hasProfile = db.prepare('SELECT id FROM user_profile WHERE id = 1').get();
    if (!hasProfile) {
        db.prepare(`
            INSERT INTO user_profile (id, display_name, daily_step_goal, sleep_goal_min, updated_at)
            VALUES (1, 'นายท่าน', 8000, 450, ?)
        `).run(Date.now());
    }

    // Seed REDMI Watch 6 device entry so the registry is pre-configured out of the box
    const hasWatch = db.prepare("SELECT id FROM wearable_devices WHERE id = 'redmi-watch-6'").get();
    if (!hasWatch) {
        db.prepare(`
            INSERT INTO wearable_devices (id, name, mac_address, device_type, brand, ecosystem, is_trusted_auth, connected, last_seen_at, metadata_json, created_at)
            VALUES ('redmi-watch-6', 'REDMI Watch 6', '', 'watch', 'Xiaomi / Redmi', 'mi_fitness', 1, 0, 0, ?, ?)
        `).run(JSON.stringify({ syncPipeline: 'Mi Fitness -> Android Health Connect -> Homelab' }), Date.now());
    }

    dbInstance = db;
    return dbInstance;
}

function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function intOrNull(v) {
    const n = numOrNull(v);
    return n === null ? null : Math.round(n);
}

function safeJson(v, fallback = '{}') {
    if (typeof v === 'string') {
        try { JSON.parse(v); return v; } catch (_) { return fallback; }
    }
    try { return JSON.stringify(v ?? JSON.parse(fallback)); } catch (_) { return fallback; }
}

function parseJsonSafe(str, fallback) {
    if (!str) return fallback;
    try { return JSON.parse(str); } catch (_) { return fallback; }
}

function dayStartMs(ts = Date.now(), tzOffsetMin = 420) {
    // Asia/Bangkok UTC+7 default
    const offsetMs = tzOffsetMin * 60 * 1000;
    const local = new Date(ts + offsetMs);
    local.setUTCHours(0, 0, 0, 0);
    return local.getTime() - offsetMs;
}

function dateKeyBangkok(ts) {
    const offsetMs = 420 * 60 * 1000;
    const d = new Date(Number(ts) + offsetMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function parseBangkokDateRange(dateStr) {
    const now = Date.now();
    const clean = String(dateStr || '').trim();
    const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) {
        const start = dayStartMs(now);
        return { dateKey: dateKeyBangkok(now), startMs: start, endMs: start + 86400 * 1000 };
    }
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const startMs = Date.UTC(y, mo - 1, d, 0, 0, 0, 0) - 420 * 60 * 1000;
    return { dateKey: `${m[1]}-${m[2]}-${m[3]}`, startMs, endMs: startMs + 86400 * 1000 };
}

function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.min(1, Math.max(0,
        Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
    ));
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calculateBearingDeg(lat1, lng1, lat2, lng2) {
    if (Math.abs(lat1 - lat2) < 1e-12 && Math.abs(lng1 - lng2) < 1e-12) return null;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const phi1 = toRad(lat1);
    const phi2 = toRad(lat2);
    const dLambda = toRad(lng2 - lng1);
    const y = Math.sin(dLambda) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
    return Math.round((((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360 * 10) / 10;
}

const CARDINALS_TH = [
    ['เหนือ', 'N'],
    ['ตะวันออกเฉียงเหนือ', 'NE'],
    ['ตะวันออก', 'E'],
    ['ตะวันออกเฉียงใต้', 'SE'],
    ['ใต้', 'S'],
    ['ตะวันตกเฉียงใต้', 'SW'],
    ['ตะวันตก', 'W'],
    ['ตะวันตกเฉียงเหนือ', 'NW'],
];

function normalizeBearingDeg(bearingDeg) {
    if (bearingDeg == null || bearingDeg === '' || typeof bearingDeg === 'boolean') return null;
    const n = Number(bearingDeg);
    if (!Number.isFinite(n)) return null;
    const norm = ((n % 360) + 360) % 360;
    const rounded = Math.round(norm * 10) / 10;
    return rounded >= 360 ? 0 : rounded;
}

function bearingToCardinal(bearingDeg) {
    if (bearingDeg == null || bearingDeg === '' || typeof bearingDeg === 'boolean') {
        return { th: 'อยู่กับที่', en: '-' };
    }
    const n = Number(bearingDeg);
    if (!Number.isFinite(n)) return { th: 'อยู่กับที่', en: '-' };
    const norm = ((n % 360) + 360) % 360;
    const idx = Math.floor((norm + 22.5) / 45) % 8;
    const [th, en] = CARDINALS_TH[idx];
    return { th, en };
}

let thaiPlacesCache = null;
function loadThaiPlaces() {
    if (thaiPlacesCache) return thaiPlacesCache;
    const candidates = [
        path.join(__dirname, 'thai_places.json'),
        '/home/dev/projects/thai_places.json',
    ];
    for (const p of candidates) {
        try {
            if (fs.existsSync(p)) {
                const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
                if (Array.isArray(parsed)) {
                    thaiPlacesCache = parsed;
                    return thaiPlacesCache;
                }
            }
        } catch (_) {}
    }
    thaiPlacesCache = [];
    return thaiPlacesCache;
}

function formatRoadName(roadRaw) {
    const raw = String(roadRaw || '').trim();
    if (!raw) return { th: '', en: '', raw: '' };
    if (/^[0-9]{1,4}[A-Za-z]?$/.test(raw)) {
        return { th: `ทางหลวงหมายเลข ${raw}`, en: `Highway ${raw}`, raw };
    }
    return { th: raw, en: raw, raw };
}

function extractGeoDetails(address = {}) {
    const a = (address && typeof address === 'object') ? address : {};
    const roadRaw = String(a.road || a.highway || a.pedestrian || '').trim();
    const roadFmt = formatRoadName(roadRaw);
    const locality = String(a.town || a.city || a.suburb || a.quarter || a.village || a.municipality || a.hamlet || '').trim();
    const district = String(a.county || a.city_district || a.district || '').trim();
    const province = String(a.province || a.state || '').trim();
    return {
        road: roadFmt.th,
        roadEn: roadFmt.en,
        roadRaw: roadFmt.raw,
        locality,
        district,
        province,
    };
}

function findHeadingTargets(lat, lng, bearingDeg, {
    speedKmh = null,
    savedPlaces = null,
    maxDistanceKm = 180,
    maxAngleDeg = 35,
} = {}) {
    const la = Number(lat);
    const ln = Number(lng);
    const brg = normalizeBearingDeg(bearingDeg);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || brg == null) {
        return { ok: false, primary: null, majorCity: null, nearestTown: null, candidates: [] };
    }

    const pool = [...loadThaiPlaces()];
    let saved = Array.isArray(savedPlaces) ? savedPlaces : null;
    if (!saved && dbInstance) {
        try { saved = listSavedPlaces(); } catch (_) { saved = []; }
    }
    if (Array.isArray(saved)) {
        for (const sp of saved) {
            if (sp && sp.lat != null && sp.lng != null) {
                pool.push({
                    name_th: sp.name,
                    name_en: sp.name,
                    province_th: 'สถานที่ที่บันทึกไว้',
                    tier: 1,
                    lat: Number(sp.lat),
                    lng: Number(sp.lng),
                    is_saved: true,
                });
            }
        }
    }

    const scan = (distLimitKm, angleLimitDeg) => {
        const matches = [];
        for (const p of pool) {
            if (p.lat == null || p.lng == null) continue;
            const distKm = haversineMeters(la, ln, Number(p.lat), Number(p.lng)) / 1000;
            if (!Number.isFinite(distKm) || distKm < 1.2 || distKm > distLimitKm) continue;
            const targetBrg = calculateBearingDeg(la, ln, Number(p.lat), Number(p.lng));
            if (targetBrg == null) continue;
            const angleDiff = Math.abs((((targetBrg - brg) + 540) % 360) - 180);
            if (angleDiff > angleLimitDeg) continue;

            const tier = Number(p.tier || 3);
            const tierWeight = tier === 1 ? 1.0 : (tier === 2 ? 1.45 : 2.2);
            const anglePenalty = 1 + Math.pow(angleDiff / 20, 1.5);
            const score = Math.max(distKm, 5) * tierWeight * anglePenalty;
            const etaMin = (speedKmh != null && Number.isFinite(Number(speedKmh)) && Number(speedKmh) >= 5)
                ? Math.max(1, Math.round((distKm / Number(speedKmh)) * 60))
                : null;

            matches.push({
                nameTh: p.name_th || p.name_en,
                nameEn: p.name_en || p.name_th,
                provinceTh: p.province_th || '',
                tier,
                isSaved: Boolean(p.is_saved),
                distanceKm: Math.round(distKm * 10) / 10,
                bearingDeg: targetBrg,
                angleDiffDeg: Math.round(angleDiff * 10) / 10,
                etaMinutes: etaMin,
                score: Math.round(score * 100) / 100,
            });
        }
        matches.sort((a, b) => a.score - b.score);
        return matches;
    };

    let matches = scan(maxDistanceKm, maxAngleDeg);
    if (!matches.length) matches = scan(300, 48);
    if (!matches.length) {
        return { ok: false, primary: null, majorCity: null, nearestTown: null, candidates: [] };
    }

    const clean = (m) => (m ? {
        nameTh: m.nameTh,
        nameEn: m.nameEn,
        provinceTh: m.provinceTh,
        tier: m.tier,
        isSaved: m.isSaved,
        distanceKm: m.distanceKm,
        bearingDeg: m.bearingDeg,
        angleDiffDeg: m.angleDiffDeg,
        etaMinutes: m.etaMinutes,
        method: 'bearing_fallback',
    } : null);

    const primary = matches[0];
    const majorCity = matches.find((m) => m.tier === 1 && !m.isSaved) || matches.find((m) => m.tier <= 2 && !m.isSaved) || null;
    const tightAligned = matches.filter((m) => m.angleDiffDeg <= 30).sort((a, b) => a.distanceKm - b.distanceKm);
    const nearestTown = tightAligned[0] || matches.slice().sort((a, b) => a.distanceKm - b.distanceKm)[0] || null;

    return {
        ok: true,
        method: 'bearing_fallback',
        primary: clean(primary),
        majorCity: clean(majorCity),
        nearestTown: clean(nearestTown),
        candidates: matches.slice(0, 4).map(clean),
    };
}

const DEFAULT_OSRM_BASE_URL = process.env.HOMELAB_OSRM_URL || 'https://router.project-osrm.org';
const roadRouteCache = new Map();

function angleDiffDeg(a, b) {
    return Math.abs((((Number(a) - Number(b)) + 540) % 360) - 180);
}

function formatStepRoadLabel(step) {
    const ref = String((step && step.ref) || '').trim();
    const nm = String((step && step.name) || '').trim();
    if (ref && nm) return `${ref} ${nm}`;
    return ref || nm;
}

function evaluateOsrmRoute(route, place, airDistKm, travelBearing, originLat, originLng, speedKmh) {
    const legs = (route && Array.isArray(route.legs)) ? route.legs : [];
    const steps = (legs[0] && Array.isArray(legs[0].steps)) ? legs[0].steps : [];
    if (!steps.length) return null;

    const s0 = steps[0];
    const depBrg = s0 && s0.maneuver ? s0.maneuver.bearing_after : null;
    if (depBrg != null && angleDiffDeg(depBrg, travelBearing) > 75) return null;

    // Reject routes that U-turn or sharply reverse direction within the first few km
    let cumM = 0;
    for (let idx = 0; idx < steps.length; idx++) {
        const st = steps[idx];
        const m = st.maneuver || {};
        const typ = String(m.type || '');
        const mod = String(m.modifier || '');
        if (idx > 0 && cumM < 4000 && typ !== 'arrive') {
            if (mod === 'uturn' || typ === 'uturn') return null;
            const ba = m.bearing_after;
            const bb = m.bearing_before;
            if (typ === 'roundabout' || typ === 'rotary' || typ === 'exit roundabout' || typ === 'exit rotary') {
                if (ba != null && angleDiffDeg(ba, travelBearing) > 135 && cumM < 2500) return null;
            } else if (cumM < 1200 && bb != null && ba != null) {
                if (angleDiffDeg(bb, ba) > 125 && angleDiffDeg(ba, travelBearing) > 120) return null;
            }
        }
        cumM += Number(st.distance || 0);
    }

    const firstRef = String(s0.ref || '').trim();
    const firstName = String(s0.name || '').trim();
    let sameRefM = 0;
    let stillSame = true;
    let corridorM = 0;
    let inCorridor = true;
    let majorTurns = 0;
    const roadsSeq = [];

    for (let idx = 0; idx < steps.length; idx++) {
        const st = steps[idx];
        const m = st.maneuver || {};
        const typ = String(m.type || '');
        const mod = String(m.modifier || '');
        const ref = String(st.ref || '').trim();
        const nm = String(st.name || '').trim();
        const lbl = formatStepRoadLabel(st);
        if (lbl && (!roadsSeq.length || roadsSeq[roadsSeq.length - 1] !== lbl)) {
            roadsSeq.push(lbl);
        }
        const stDist = Number(st.distance || 0);
        if (stillSame) {
            if (idx === 0 || (firstRef && ref === firstRef) || (!firstRef && firstName && nm === firstName)) {
                sameRefM += stDist;
            } else {
                stillSame = false;
            }
        }
        const isMajorTurn = (
            idx > 0
            && (typ === 'turn' || typ === 'end of road' || typ === 'off ramp')
            && mod !== 'straight' && mod !== 'slight left' && mod !== 'slight right'
        );
        if (isMajorTurn) majorTurns += 1;
        if (inCorridor) {
            if (idx === 0 || !isMajorTurn) corridorM += stDist;
            else inCorridor = false;
        }
    }

    const roadKm = Number(route.distance || 0) / 1000;
    if (!Number.isFinite(roadKm) || roadKm <= 0.1) return null;
    const roadDurMin = Math.round((Number(route.duration || 0) / 60) * 10) / 10;
    const corridorKm = corridorM / 1000;
    const sameRefKm = sameRefM / 1000;
    const corridorRatio = Math.min(1, corridorKm / Math.max(roadKm, 0.5));
    const sameRefRatio = Math.min(1, sameRefKm / Math.max(roadKm, 0.5));

    const tier = Number(place.tier || 3);
    const tierWeight = tier === 1 ? 1.0 : (tier === 2 ? 1.45 : 2.4);
    const continuity = 1.0 - 0.35 * corridorRatio - 0.15 * sameRefRatio;
    const turnPen = 1.0 + 0.08 * Math.max(0, majorTurns - 1);
    const detourPen = Math.max(1.0, Math.pow(roadKm / Math.max(airDistKm, 0.5), 0.7));
    const score = Math.max(roadKm, 3.0) * tierWeight * continuity * turnPen * detourPen;

    const targetBrg = calculateBearingDeg(originLat, originLng, Number(place.lat), Number(place.lng)) || 0;
    const angDiff = angleDiffDeg(targetBrg, travelBearing);
    const etaMin = (speedKmh != null && Number.isFinite(Number(speedKmh)) && Number(speedKmh) >= 5)
        ? Math.max(1, Math.round((roadKm / Number(speedKmh)) * 60))
        : null;

    return {
        nameTh: place.name_th || place.name_en || '',
        nameEn: place.name_en || place.name_th || '',
        provinceTh: place.province_th || '',
        tier,
        isSaved: Boolean(place.is_saved),
        distanceKm: Math.round(roadKm * 10) / 10,
        roadDistanceKm: Math.round(roadKm * 10) / 10,
        airDistanceKm: Math.round(airDistKm * 10) / 10,
        roadDurationMinutes: roadDurMin,
        bearingDeg: targetBrg,
        angleDiffDeg: Math.round(angDiff * 10) / 10,
        etaMinutes: etaMin,
        viaRoad: roadsSeq.slice(0, 3).join(' -> '),
        sameRoadKm: Math.round(sameRefKm * 10) / 10,
        sameRoadPct: Math.round(100 * sameRefRatio),
        corridorPct: Math.round(100 * corridorRatio),
        majorTurns,
        method: 'road_routing',
        _roadsSeq: roadsSeq,
        _score: score,
    };
}

async function findRoadTargets(lat, lng, bearingDeg, {
    speedKmh = null,
    savedPlaces = null,
    allowNetwork = true,
    osrmBaseUrl = null,
    timeoutMs = 4500,
    fetchImpl = null,
} = {}) {
    const la = Number(lat);
    const ln = Number(lng);
    const brg = normalizeBearingDeg(bearingDeg);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || brg == null) {
        return { ok: false, method: 'bearing_fallback', primary: null, majorCity: null, nearestTown: null, candidates: [] };
    }
    if (!allowNetwork) {
        return findHeadingTargets(la, ln, brg, { speedKmh, savedPlaces });
    }

    const baseUrl = String(osrmBaseUrl || DEFAULT_OSRM_BASE_URL).replace(/\/+$/, '');
    const brgBucket = (Math.round(brg / 15) * 15) % 360;
    const cacheKey = `${baseUrl}|${la.toFixed(3)},${ln.toFixed(3)}|${brgBucket}`;
    const nowMs = Date.now();
    const cached = roadRouteCache.get(cacheKey);
    if (cached && (nowMs - cached.ts) < 120000) {
        const clone = JSON.parse(JSON.stringify(cached.val));
        const refreshEta = (item) => {
            if (!item || !item.roadDistanceKm) return;
            item.etaMinutes = (speedKmh != null && Number.isFinite(Number(speedKmh)) && Number(speedKmh) >= 5)
                ? Math.max(1, Math.round((Number(item.roadDistanceKm) / Number(speedKmh)) * 60))
                : null;
        };
        refreshEta(clone.primary);
        refreshEta(clone.majorCity);
        refreshEta(clone.nearestTown);
        if (Array.isArray(clone.candidates)) clone.candidates.forEach(refreshEta);
        return clone;
    }

    const pool = [...loadThaiPlaces()];
    let saved = Array.isArray(savedPlaces) ? savedPlaces : null;
    if (!saved && dbInstance) {
        try { saved = listSavedPlaces(); } catch (_) { saved = []; }
    }
    if (Array.isArray(saved)) {
        for (const sp of saved) {
            if (sp && sp.lat != null && sp.lng != null) {
                pool.push({
                    name_th: sp.name,
                    name_en: sp.name,
                    province_th: 'สถานที่ที่บันทึกไว้',
                    tier: 1,
                    lat: Number(sp.lat),
                    lng: Number(sp.lng),
                    is_saved: true,
                });
            }
        }
    }

    const scored = [];
    for (const p of pool) {
        if (p.lat == null || p.lng == null) continue;
        const distKm = haversineMeters(la, ln, Number(p.lat), Number(p.lng)) / 1000;
        if (!Number.isFinite(distKm) || distKm < 1.2 || distKm > 160) continue;
        const tBrg = calculateBearingDeg(la, ln, Number(p.lat), Number(p.lng));
        if (tBrg == null) continue;
        scored.push({ distKm, ad: angleDiffDeg(tBrg, brg), p });
    }
    scored.sort((a, b) => a.distKm - b.distKm);

    const picked = [];
    const seen = new Set();
    const addItems = (items, cap) => {
        let cnt = 0;
        for (const item of items) {
            const p = item.p;
            const key = `${p.name_en || p.name_th}|${Number(p.lat).toFixed(4)}|${Number(p.lng).toFixed(4)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            picked.push(item);
            cnt += 1;
            if (cnt >= cap || picked.length >= 10) break;
        }
    };
    addItems(scored.filter((x) => x.distKm <= 75 && x.ad <= 110), 4);
    addItems(scored.filter((x) => x.distKm <= 45), 3);
    addItems(scored.filter((x) => Number(x.p.tier || 3) <= 2 && x.ad <= 125), 4);
    addItems(scored.filter((x) => Number(x.p.tier || 3) === 1), 2);

    if (!picked.length) {
        return findHeadingTargets(la, ln, brg, { speedKmh, savedPlaces });
    }

    const doFetch = fetchImpl || fetch;
    const brgInt = Math.round(brg) % 360;
    const results = await Promise.all(picked.slice(0, 10).map(async ({ distKm, p }) => {
        const url = `${baseUrl}/route/v1/driving/${ln.toFixed(6)},${la.toFixed(6)};${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}?bearings=${brgInt},45;&overview=false&steps=true`;
        try {
            const resp = await doFetch(url, {
                headers: { 'User-Agent': 'HomelabPersonalHealth/1.3' },
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (!resp || !resp.ok) return null;
            const data = await resp.json();
            if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || !data.routes.length) return null;
            return evaluateOsrmRoute(data.routes[0], p, distKm, brg, la, ln, speedKmh);
        } catch (_) {
            return null;
        }
    }));

    const valid = results.filter(Boolean).sort((a, b) => a._score - b._score);
    if (!valid.length) {
        return findHeadingTargets(la, ln, brg, { speedKmh, savedPlaces });
    }

    const strip = (m) => {
        if (!m) return null;
        const copy = { ...m };
        delete copy._roadsSeq;
        delete copy._score;
        return copy;
    };

    const primary = valid[0];
    const majorCity = valid.find((m) => m.tier === 1 && !m.isSaved) || valid.find((m) => m.tier <= 2 && !m.isSaved) || null;
    const nearestTown = valid.slice().sort((a, b) => a.roadDistanceKm - b.roadDistanceKm)[0] || null;
    const corridorSource = (primary.tier === 3 && majorCity && majorCity.corridorPct >= 50) ? majorCity : primary;
    const roadCorridor = (corridorSource._roadsSeq || []).slice(0, 4);

    const finalRes = {
        ok: true,
        method: 'road_routing',
        roadCorridor,
        primary: strip(primary),
        majorCity: strip(majorCity),
        nearestTown: strip(nearestTown),
        candidates: valid.slice(0, 4).map(strip),
    };
    if (roadRouteCache.size > 256) roadRouteCache.clear();
    roadRouteCache.set(cacheKey, { ts: nowMs, val: JSON.parse(JSON.stringify(finalRes)) });
    return finalRes;
}

function classifyMotionState(speedKmh) {
    if (speedKmh < 1.0) return { state: 'stationary', labelTh: 'หยุดนิ่ง' };
    if (speedKmh < 7.0) return { state: 'walking', labelTh: 'เดิน' };
    if (speedKmh < 25.0) return { state: 'cycling', labelTh: 'วิ่ง / จักรยาน / เคลื่อนที่ช้า' };
    if (speedKmh < 120.0) return { state: 'driving', labelTh: 'ขับรถ' };
    return { state: 'fast_transit', labelTh: 'เดินทางความเร็วสูง' };
}

function calculateHaversineSpeed(p1, p2, {
    nowMs = Date.now(),
    staleSec = 300,
    minDtSec = 0.2,
    maxSpeedKmh = 350,
    filterJitter = true,
} = {}) {
    if (!p1 || !p2) return { ok: false, error: 'ต้องมีพิกัด GPS อย่างน้อย 2 จุด' };
    const lat1 = Number(p1.lat);
    const lng1 = Number(p1.lng ?? p1.lon);
    const lat2 = Number(p2.lat);
    const lng2 = Number(p2.lng ?? p2.lon);
    const t1 = Number(p1.ts ?? p1.tsMs ?? p1.fixTimeMs);
    const t2 = Number(p2.ts ?? p2.tsMs ?? p2.fixTimeMs);
    if (![lat1, lng1, lat2, lng2, t1, t2].every(Number.isFinite)) {
        return { ok: false, error: 'ข้อมูลพิกัดหรือเวลาไม่ถูกต้อง' };
    }
    if (Math.abs(lat1) > 90 || Math.abs(lat2) > 90 || Math.abs(lng1) > 180 || Math.abs(lng2) > 180) {
        return { ok: false, error: 'ค่าพิกัด lat/lng อยู่นอกช่วงที่ถูกต้อง' };
    }
    const t1Sec = Math.abs(t1) > 1e12 ? t1 / 1000 : t1;
    const t2Sec = Math.abs(t2) > 1e12 ? t2 / 1000 : t2;
    const nowSec = Math.abs(nowMs) > 1e12 ? nowMs / 1000 : nowMs;
    const dtSec = t2Sec - t1Sec;
    if (dtSec < minDtSec) {
        return { ok: false, error: `ช่วงเวลาสั้นเกินไป (${dtSec.toFixed(2)}s)` };
    }

    const distanceM = haversineMeters(lat1, lng1, lat2, lng2);
    const rawMps = distanceM / dtSec;
    const rawKmh = rawMps * 3.6;

    const acc1 = numOrNull(p1.accuracy_m ?? p1.accuracyM);
    const acc2 = numOrNull(p2.accuracy_m ?? p2.accuracyM);
    let effectiveMps = rawMps;
    let jitterFiltered = false;
    let outlierFiltered = false;

    if (filterJitter) {
        const accs = [acc1, acc2].filter((a) => a != null && a > 0);
        const minAcc = accs.length ? Math.min(...accs) : 20;
        const jitterThresholdM = Math.max(4, Math.min(35, minAcc * 0.35));
        if (distanceM < 1.5 || (distanceM < jitterThresholdM && rawKmh < 3.5)) {
            effectiveMps = 0;
            jitterFiltered = true;
        }
    }

    if (rawKmh > maxSpeedKmh && distanceM < 50000) {
        outlierFiltered = true;
        effectiveMps = 0;
    }

    const speedKmh = effectiveMps * 3.6;
    const bearingDeg = effectiveMps > 0 ? calculateBearingDeg(lat1, lng1, lat2, lng2) : null;
    const cardinal = bearingToCardinal(bearingDeg);
    const motion = classifyMotionState(speedKmh);
    const ageSec = Math.max(0, nowSec - t2Sec);
    const headingTowards = bearingDeg != null
        ? findHeadingTargets(lat2, lng2, bearingDeg, { speedKmh })
        : null;

    return {
        ok: !outlierFiltered,
        method: 'haversine',
        distanceM: Math.round(distanceM * 100) / 100,
        elapsedSec: Math.round(dtSec * 100) / 100,
        speedMps: Math.round(effectiveMps * 1000) / 1000,
        speedKmh: Math.round(speedKmh * 100) / 100,
        speedMph: Math.round(speedKmh * 0.621371 * 100) / 100,
        speedKnots: Math.round(effectiveMps * 1.943844 * 100) / 100,
        rawSpeedKmh: Math.round(rawKmh * 100) / 100,
        bearingDeg,
        directionTh: cardinal.th,
        directionEn: cardinal.en,
        headingTowards: headingTowards && headingTowards.ok ? headingTowards : null,
        motionState: motion.state,
        motionLabelTh: motion.labelTh,
        jitterFiltered,
        outlierFiltered,
        isRealtime: ageSec <= staleSec,
        ageSec: Math.round(ageSec * 10) / 10,
        fromPoint: { lat: lat1, lng: lng1, ts: Math.round(t1Sec * 1000), accuracyM: acc1 },
        toPoint: { lat: lat2, lng: lng2, ts: Math.round(t2Sec * 1000), accuracyM: acc2 },
    };
}

function getRealtimeGpsSpeed({
    limit = 25,
    maxAccuracyM = 150,
    staleSec = 300,
    minDtSec = 0.5,
    filterJitter = true,
    nowMs = Date.now(),
} = {}) {
    const db = ensureDb();
    const safeLimit = Math.max(2, Math.min(200, Number(limit) || 25));
    const rows = db.prepare(`
        SELECT ts, lat, lng, accuracy_m, altitude_m, speed_mps, bearing, location_provider
        FROM phone_telemetry
        WHERE lat IS NOT NULL AND lng IS NOT NULL
        ORDER BY ts DESC
        LIMIT ?
    `).all(safeLimit);

    if (!rows.length) {
        return { ok: false, error: 'ยังไม่มีพิกัด GPS ในฐานข้อมูล', pointsCount: 0 };
    }
    const chronological = rows.slice().reverse();
    if (chronological.length === 1) {
        const p = chronological[0];
        const ageSec = Math.max(0, (nowMs - p.ts) / 1000);
        return {
            ok: true,
            method: 'haversine',
            pointsCount: 1,
            distanceM: 0,
            elapsedSec: 0,
            speedMps: 0,
            speedKmh: 0,
            rawSpeedKmh: 0,
            bearingDeg: null,
            directionTh: 'อยู่กับที่',
            directionEn: '-',
            motionState: 'stationary',
            motionLabelTh: 'รอพิกัดจุดที่ 2',
            jitterFiltered: false,
            outlierFiltered: false,
            isRealtime: ageSec <= staleSec,
            ageSec: Math.round(ageSec * 10) / 10,
            toPoint: { lat: p.lat, lng: p.lng, ts: p.ts, accuracyM: p.accuracy_m },
        };
    }

    const accurate = chronological.filter((r) => r.accuracy_m == null || r.accuracy_m <= maxAccuracyM);
    const pool = accurate.length >= 2 ? accurate : chronological;
    const curr = pool[pool.length - 1];

    for (let i = pool.length - 2; i >= 0; i--) {
        const prev = pool[i];
        const dtSec = (curr.ts - prev.ts) / 1000;
        if (dtSec < minDtSec) continue;
        const calc = calculateHaversineSpeed(prev, curr, {
            nowMs,
            staleSec,
            minDtSec,
            filterJitter,
        });
        if (!calc.outlierFiltered) {
            return { ...calc, pointsCount: rows.length };
        }
    }

    return {
        ok: false,
        error: 'ไม่สามารถคำนวณความเร็วได้ (พิกัดซ้ำเวลาหรือกระโดดผิดปกติ)',
        pointsCount: rows.length,
    };
}

function geoGridKey(lat, lng) {
    // ~110m grid key for reverse-geocode caching
    return `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
}

let lastGeocodeNetAt = 0;
function getCachedGeocode(lat, lng) {
    const db = ensureDb();
    const key = geoGridKey(lat, lng);
    const row = db.prepare('SELECT grid_key, lat, lng, label, address_json, updated_at FROM geocode_cache WHERE grid_key = ?').get(key);
    if (!row || !row.label) return null;
    const address = parseJsonSafe(row.address_json, {});
    return {
        ok: true,
        cached: true,
        gridKey: row.grid_key,
        label: row.label,
        address,
        details: extractGeoDetails(address),
    };
}

function formatNominatimThai(data) {
    if (!data || typeof data !== 'object') return '';
    const a = data.address || {};
    const primary = data.name
        || a.amenity || a.building || a.shop || a.tourism || a.aeroway
        || a.university || a.hospital || a.hotel || a.road || a.neighbourhood || a.suburb || '';
    const area = a.suburb || a.quarter || a.city_district || a.town || a.village || a.district || '';
    const province = a.city || a.state || a.province || '';
    const parts = [];
    for (const part of [primary, area, province]) {
        const s = String(part || '').trim();
        if (s && !parts.some((x) => x.toLowerCase() === s.toLowerCase())) parts.push(s);
    }
    if (parts.length > 0) return parts.slice(0, 3).join(', ');
    return String(data.display_name || '').split(',').slice(0, 3).map((x) => x.trim()).filter(Boolean).join(', ');
}

async function reverseGeocode(lat, lng) {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
        return { ok: false, error: 'พิกัดไม่ถูกต้อง' };
    }
    const cached = getCachedGeocode(la, ln);
    if (cached) return cached;

    // Respect Nominatim rate limit (<= 1 req/sec)
    const now = Date.now();
    const waitMs = Math.max(0, 1100 - (now - lastGeocodeNetAt));
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    lastGeocodeNetAt = Date.now();

    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(la.toFixed(6))}&lon=${encodeURIComponent(ln.toFixed(6))}&zoom=17&addressdetails=1&accept-language=th,en`;
        const resp = await fetch(url, {
            headers: { 'User-Agent': 'HomelabPersonalHealth/1.2 (+https://homelab.tail285279.ts.net)' },
            signal: AbortSignal.timeout(5500),
        });
        if (!resp.ok) return { ok: false, error: `Geocode HTTP ${resp.status}`, label: '' };
        const data = await resp.json();
        const label = formatNominatimThai(data) || `${la.toFixed(4)}, ${ln.toFixed(4)}`;
        const addr = data.address || {};
        const db = ensureDb();
        db.prepare(`
            INSERT INTO geocode_cache (grid_key, lat, lng, label, address_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(grid_key) DO UPDATE SET
                label = excluded.label,
                address_json = excluded.address_json,
                updated_at = excluded.updated_at
        `).run(geoGridKey(la, ln), la, ln, label, JSON.stringify(addr), Date.now());
        return { ok: true, cached: false, gridKey: geoGridKey(la, ln), label, address: addr, details: extractGeoDetails(addr) };
    } catch (err) {
        return { ok: false, error: err.message, label: '' };
    }
}

async function enrichLocationContext({
    lat,
    lng,
    bearingDeg = null,
    speedKmh = null,
    includeGeocode = true,
    includeRoadRouting = includeGeocode,
} = {}) {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return {};

    let savedPlace = null;
    try { savedPlace = matchSavedPlace(la, ln); } catch (_) {}

    let geo = null;
    try {
        geo = includeGeocode ? await reverseGeocode(la, ln) : getCachedGeocode(la, ln);
    } catch (_) {
        geo = null;
    }

    const details = (geo && geo.ok && geo.details) ? geo.details : extractGeoDetails((geo && geo.address) || {});
    const locationLabel = (geo && geo.ok && geo.label)
        ? geo.label
        : (savedPlace ? savedPlace.name : '');

    const brg = normalizeBearingDeg(bearingDeg);
    const cardinal = bearingToCardinal(brg);
    let heading = null;
    if (brg != null) {
        heading = includeRoadRouting
            ? await findRoadTargets(la, ln, brg, { speedKmh, allowNetwork: true })
            : findHeadingTargets(la, ln, brg, { speedKmh });
    }
    const headingTowards = heading && heading.ok ? heading : null;

    const spdNum = speedKmh != null && Number.isFinite(Number(speedKmh)) ? Math.round(Number(speedKmh) * 10) / 10 : null;
    const areaParts = [details.locality, details.district, details.province].filter(Boolean);
    const areaText = areaParts.join(' ');
    const target = headingTowards && headingTowards.primary ? headingTowards.primary : null;
    const major = headingTowards && headingTowards.majorCity ? headingTowards.majorCity : null;
    const isRoadRouted = Boolean(headingTowards && headingTowards.method === 'road_routing');

    const thParts = [];
    if (spdNum != null) thParts.push(`ความเร็ว ${spdNum} กม./ชม.`);
    if (brg != null && cardinal.th !== 'อยู่กับที่') thParts.push(`ทิศ${cardinal.th} (${brg}°)`);
    if (details.road) thParts.push(`บน${details.road}`);
    if (areaText) thParts.push(`บริเวณ${areaText}`);
    else if (locationLabel) thParts.push(`บริเวณ${locationLabel}`);
    if (target) {
        const etaTxt = target.etaMinutes ? ` ~${target.etaMinutes} นาที` : '';
        if (isRoadRouted) {
            if (
                major && major.nameTh && major.nameTh !== target.nameTh
                && (Number(major.roadDistanceKm || major.distanceKm || 999) <= 90
                    || Number(major.sameRoadPct || 0) >= 25
                    || Number(major.corridorPct || 0) >= 50)
            ) {
                const mEta = major.etaMinutes ? ` ~${major.etaMinutes} นาที` : '';
                thParts.push(`เส้นทางถนนเส้นนี้วิ่งผ่าน${target.nameTh} (${target.distanceKm} กม.) ไปโผล่ที่${major.nameTh} (${major.distanceKm} กม.${mEta})`);
            } else {
                let destTxt = `เส้นทางถนนเส้นนี้วิ่งไปโผล่ที่${target.nameTh} (${target.distanceKm} กม.${etaTxt})`;
                if (major && major.nameTh && major.nameTh !== target.nameTh) {
                    destTxt += ` / เมืองหลักถัดไป ${major.nameTh} (${major.distanceKm} กม.)`;
                }
                thParts.push(destTxt);
            }
        } else {
            let destTxt = `กำลังมุ่งหน้าไปทาง${target.nameTh} (${target.distanceKm} กม.${etaTxt})`;
            if (major && major.nameTh !== target.nameTh) {
                destTxt += ` / ทางไป${major.nameTh} (${major.distanceKm} กม.)`;
            }
            thParts.push(destTxt);
        }
    }

    const enParts = [];
    if (spdNum != null) enParts.push(`${spdNum} km/h`);
    if (brg != null && cardinal.en !== '-') enParts.push(`heading ${cardinal.en} (${brg}°)`);
    if (details.roadEn) enParts.push(`on ${details.roadEn}`);
    if (target) {
        if (isRoadRouted) {
            if (major && major.nameEn && major.nameEn !== target.nameEn) {
                enParts.push(`road continues via ${target.nameEn} (${target.distanceKm} km) to ${major.nameEn} (${major.distanceKm} km)`);
            } else {
                enParts.push(`road leads to ${target.nameEn} (${target.distanceKm} km)`);
            }
        } else {
            enParts.push(`towards ${target.nameEn} (${target.distanceKm} km)`);
        }
    }

    return {
        road: details.road,
        roadEn: details.roadEn,
        roadRaw: details.roadRaw,
        locality: details.locality,
        district: details.district,
        province: details.province,
        locationLabel,
        savedPlace: savedPlace || null,
        directionTh: cardinal.th,
        directionEn: cardinal.en,
        headingTowards,
        routeSummaryTh: thParts.join(' '),
        routeSummaryEn: enParts.join(' '),
    };
}

function getTravelLog({ date = '' } = {}) {
    const db = ensureDb();
    const { dateKey, startMs, endMs } = parseBangkokDateRange(date);
    const now = Date.now();
    const todayKey = dateKeyBangkok(now);

    // Available dates with GPS fixes (last 60 days)
    const since60d = now - 60 * 86400 * 1000;
    const allGpsTs = db.prepare(`
        SELECT ts FROM phone_telemetry
        WHERE lat IS NOT NULL AND lng IS NOT NULL AND ts >= ?
        ORDER BY ts DESC
    `).all(since60d);

    const dateCountMap = new Map();
    for (const r of allGpsTs) {
        const k = dateKeyBangkok(r.ts);
        dateCountMap.set(k, (dateCountMap.get(k) || 0) + 1);
    }
    const availableDates = Array.from(dateCountMap.entries())
        .map(([d, count]) => ({ date: d, count }))
        .sort((a, b) => (a.date < b.date ? 1 : -1))
        .slice(0, 30);

    // All GPS points for the requested Bangkok calendar day
    const rawPoints = db.prepare(`
        SELECT id, ts, lat, lng, accuracy_m, altitude_m, speed_mps, bearing,
               location_provider, battery_pct, is_charging, network_type, wifi_ssid
        FROM phone_telemetry
        WHERE lat IS NOT NULL AND lng IS NOT NULL AND ts >= ? AND ts < ?
        ORDER BY ts ASC
        LIMIT 2500
    `).all(startMs, endMs);

    const points = rawPoints.map((r) => ({
        id: r.id,
        ts: r.ts,
        lat: r.lat,
        lng: r.lng,
        accuracy_m: r.accuracy_m,
        altitude_m: r.altitude_m,
        speed_mps: r.speed_mps,
        speed_kmh: r.speed_mps != null && r.speed_mps >= 0 ? Math.round(r.speed_mps * 3.6 * 10) / 10 : null,
        bearing: r.bearing,
        provider: r.location_provider || '',
        battery_pct: r.battery_pct,
        is_charging: Boolean(r.is_charging),
        network_type: r.network_type || '',
        wifi_ssid: r.wifi_ssid || '',
    }));

    // Cluster consecutive nearby points into candidate clusters, then filter pure highway transit points out of stationary stops
    const rawClusters = [];
    let totalDistanceM = 0;
    let maxSpeedKmh = 0;
    let lastValidPt = null;

    for (const pt of points) {
        const accurateEnough = pt.accuracy_m == null || pt.accuracy_m <= 1500;
        if (lastValidPt && accurateEnough) {
            const dist = haversineMeters(lastValidPt.lat, lastValidPt.lng, pt.lat, pt.lng);
            const dtSec = Math.max(0.2, (pt.ts - lastValidPt.ts) / 1000);
            const impliedKmh = (dist / dtSec) * 3.6;
            if (pt.speed_kmh == null && pt.ts > lastValidPt.ts) {
                const segSpeed = calculateHaversineSpeed(lastValidPt, pt, { minDtSec: 0.5, filterJitter: true });
                if (segSpeed.ok) pt.speed_kmh = Math.round(segSpeed.speedKmh * 10) / 10;
            }
            // Filter GPS jitter (< 25m) and impossible teleports (> 350 km/h unless huge gap like flight)
            if (dist >= 25 && (impliedKmh <= 350 || dist > 50000)) {
                totalDistanceM += dist;
                if (impliedKmh > maxSpeedKmh && impliedKmh <= 300 && dtSec >= 5) {
                    maxSpeedKmh = Math.round(impliedKmh * 10) / 10;
                }
            }
        }
        if (pt.speed_kmh != null && pt.speed_kmh > maxSpeedKmh && pt.speed_kmh < 350) {
            maxSpeedKmh = pt.speed_kmh;
        }
        if (accurateEnough) lastValidPt = pt;

        const cur = rawClusters[rawClusters.length - 1];
        if (!cur) {
            rawClusters.push({
                latSum: pt.lat,
                lngSum: pt.lng,
                lat: pt.lat,
                lng: pt.lng,
                arrivedAt: pt.ts,
                departedAt: pt.ts,
                pointCount: 1,
                maxSpeedKmh: pt.speed_kmh || 0,
                wifiCounts: pt.wifi_ssid ? { [pt.wifi_ssid]: 1 } : {},
                networkType: pt.network_type || '',
                batteryStart: pt.battery_pct,
                batteryEnd: pt.battery_pct,
                accuracyMinM: pt.accuracy_m != null ? Math.round(pt.accuracy_m) : null,
            });
            continue;
        }

        const distFromStop = haversineMeters(cur.lat, cur.lng, pt.lat, pt.lng);
        const sameWifi = Boolean(pt.wifi_ssid && cur.wifiCounts[pt.wifi_ssid]);
        const mergeRadius = sameWifi ? 250 : 130;

        if (distFromStop <= mergeRadius) {
            cur.pointCount += 1;
            cur.latSum += pt.lat;
            cur.lngSum += pt.lng;
            cur.lat = cur.latSum / cur.pointCount;
            cur.lng = cur.lngSum / cur.pointCount;
            cur.departedAt = pt.ts;
            if (pt.speed_kmh && pt.speed_kmh > cur.maxSpeedKmh) cur.maxSpeedKmh = pt.speed_kmh;
            if (pt.wifi_ssid) cur.wifiCounts[pt.wifi_ssid] = (cur.wifiCounts[pt.wifi_ssid] || 0) + 1;
            if (pt.network_type) cur.networkType = pt.network_type;
            if (pt.battery_pct != null) cur.batteryEnd = pt.battery_pct;
            if (pt.accuracy_m != null) {
                const acc = Math.round(pt.accuracy_m);
                cur.accuracyMinM = cur.accuracyMinM == null ? acc : Math.min(cur.accuracyMinM, acc);
            }
        } else {
            rawClusters.push({
                latSum: pt.lat,
                lngSum: pt.lng,
                lat: pt.lat,
                lng: pt.lng,
                arrivedAt: pt.ts,
                departedAt: pt.ts,
                pointCount: 1,
                maxSpeedKmh: pt.speed_kmh || 0,
                wifiCounts: pt.wifi_ssid ? { [pt.wifi_ssid]: 1 } : {},
                networkType: pt.network_type || '',
                batteryStart: pt.battery_pct,
                batteryEnd: pt.battery_pct,
                accuracyMinM: pt.accuracy_m != null ? Math.round(pt.accuracy_m) : null,
            });
        }
    }

    // Keep stationary stops (filter out single high-speed transit pings between real stops)
    const stops = rawClusters.filter((c, idx) => {
        if (rawClusters.length <= 2) return true;
        if (idx === 0 || idx === rawClusters.length - 1) return true;
        const isFastTransit = c.pointCount === 1 && c.maxSpeedKmh >= 12 && Object.keys(c.wifiCounts).length === 0;
        return !isFastTransit;
    });

    // Compute travel segments between consecutive stationary stops using actual path points between them
    const segments = [];
    for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i];
        const b = stops[i + 1];
        const pathPts = points.filter((p) => p.ts >= a.departedAt && p.ts <= b.arrivedAt);
        let segDistM = 0;
        if (pathPts.length >= 2) {
            for (let j = 1; j < pathPts.length; j++) {
                segDistM += haversineMeters(pathPts[j - 1].lat, pathPts[j - 1].lng, pathPts[j].lat, pathPts[j].lng);
            }
        }
        if (segDistM < 1) segDistM = haversineMeters(a.lat, a.lng, b.lat, b.lng);
        const segDurMin = Math.max(0, Math.round((b.arrivedAt - a.departedAt) / 60000));
        const segHours = Math.max(1 / 60, (b.arrivedAt - a.departedAt) / 3600000);
        segments.push({
            fromIndex: i + 1,
            toIndex: i + 2,
            fromTs: a.departedAt,
            toTs: b.arrivedAt,
            distanceKm: Math.round((segDistM / 1000) * 100) / 100,
            durationMin: segDurMin,
            avgSpeedKmh: segDistM > 50 ? Math.round(((segDistM / 1000) / segHours) * 10) / 10 : 0,
        });
    }

    const formattedStops = stops.map((s, idx) => {
        const topWifi = Object.entries(s.wifiCounts).sort((a, b) => b[1] - a[1])[0];
        const saved = matchSavedPlace(s.lat, s.lng);
        const geo = getCachedGeocode(s.lat, s.lng);
        const durationMin = Math.max(0, Math.round((s.departedAt - s.arrivedAt) / 60000));
        return {
            index: idx + 1,
            lat: Math.round(s.lat * 1e6) / 1e6,
            lng: Math.round(s.lng * 1e6) / 1e6,
            arrivedAt: s.arrivedAt,
            departedAt: s.departedAt,
            durationMin,
            pointCount: s.pointCount,
            wifiSsid: topWifi ? topWifi[0] : '',
            networkType: s.networkType,
            batteryStart: s.batteryStart,
            batteryEnd: s.batteryEnd,
            accuracyMinM: s.accuracyMinM,
            placeName: saved ? `${saved.icon} ${saved.name}` : (geo ? geo.label : ''),
            geoLabel: geo ? geo.label : '',
            savedPlace: saved || null,
            isCurrent: dateKey === todayKey && idx === stops.length - 1,
        };
    });

    const totalMovingMin = segments.reduce((acc, seg) => acc + (seg.durationMin || 0), 0);
    const latestOverall = getLatestTelemetry();
    const currentSpeed = latestOverall && latestOverall.current_speed ? latestOverall.current_speed : getRealtimeGpsSpeed();

    return {
        ok: true,
        date: dateKey,
        isToday: dateKey === todayKey,
        availableDates,
        savedPlaces: listSavedPlaces(),
        points,
        stops: formattedStops,
        segments,
        summary: {
            totalDistanceKm: Math.round((totalDistanceM / 1000) * 100) / 100,
            totalStops: formattedStops.length,
            totalMovingMin,
            totalPoints: points.length,
            maxSpeedKmh: Math.round(maxSpeedKmh * 10) / 10,
            currentSpeedKmh: currentSpeed && currentSpeed.ok ? currentSpeed.speedKmh : null,
            currentSpeed,
            firstTs: points.length ? points[0].ts : null,
            lastTs: points.length ? points[points.length - 1].ts : null,
            latestPoint: points.length ? points[points.length - 1] : (latestOverall && latestOverall.latest_gps ? latestOverall.latest_gps : null),
        },
    };
}

// ── Profile API ──────────────────────────────────────────────────────────────
function getProfile() {
    const db = ensureDb();
    const row = db.prepare('SELECT * FROM user_profile WHERE id = 1').get();
    if (!row) return null;
    let bmi = null;
    if (row.height_cm && row.weight_kg && row.height_cm > 50) {
        const h = row.height_cm / 100;
        bmi = Math.round((row.weight_kg / (h * h)) * 10) / 10;
    }
    return { ...row, bmi };
}

function updateProfile(patch = {}) {
    const db = ensureDb();
    const cur = getProfile() || {};
    const next = {
        display_name: String(patch.display_name ?? cur.display_name ?? 'นายท่าน').trim().slice(0, 80) || 'นายท่าน',
        birth_date: String(patch.birth_date ?? cur.birth_date ?? '').trim().slice(0, 20),
        gender: String(patch.gender ?? cur.gender ?? '').trim().slice(0, 20),
        height_cm: patch.height_cm !== undefined ? numOrNull(patch.height_cm) : cur.height_cm,
        weight_kg: patch.weight_kg !== undefined ? numOrNull(patch.weight_kg) : cur.weight_kg,
        blood_type: String(patch.blood_type ?? cur.blood_type ?? '').trim().slice(0, 12),
        daily_step_goal: Math.max(1000, Math.min(100000, intOrNull(patch.daily_step_goal) ?? cur.daily_step_goal ?? 8000)),
        sleep_goal_min: Math.max(180, Math.min(900, intOrNull(patch.sleep_goal_min) ?? cur.sleep_goal_min ?? 450)),
        resting_hr_target: patch.resting_hr_target !== undefined ? intOrNull(patch.resting_hr_target) : cur.resting_hr_target,
        emergency_contact: String(patch.emergency_contact ?? cur.emergency_contact ?? '').trim().slice(0, 160),
        health_notes: String(patch.health_notes ?? cur.health_notes ?? '').trim().slice(0, 2000),
        updated_at: Date.now(),
    };
    db.prepare(`
        UPDATE user_profile SET
            display_name = ?, birth_date = ?, gender = ?, height_cm = ?, weight_kg = ?,
            blood_type = ?, daily_step_goal = ?, sleep_goal_min = ?, resting_hr_target = ?,
            emergency_contact = ?, health_notes = ?, updated_at = ?
        WHERE id = 1
    `).run(
        next.display_name, next.birth_date, next.gender, next.height_cm, next.weight_kg,
        next.blood_type, next.daily_step_goal, next.sleep_goal_min, next.resting_hr_target,
        next.emergency_contact, next.health_notes, next.updated_at
    );
    return getProfile();
}

// ── Devices API ──────────────────────────────────────────────────────────────
function listDevices() {
    const db = ensureDb();
    const rows = db.prepare('SELECT * FROM wearable_devices ORDER BY is_trusted_auth DESC, last_seen_at DESC, created_at ASC').all();
    return rows.map((r) => ({
        ...r,
        is_trusted_auth: Boolean(r.is_trusted_auth),
        connected: Boolean(r.connected),
        metadata: parseJsonSafe(r.metadata_json, {}),
    }));
}

function upsertDevice(dev = {}) {
    const db = ensureDb();
    const now = Date.now();
    const rawName = String(dev.name || '').trim().slice(0, 80);
    const mac = String(dev.mac_address || dev.mac || '').trim().toUpperCase().slice(0, 32);
    let id = String(dev.id || '').trim().toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').slice(0, 64);
    if (!id) {
        if (/redmi\s*watch\s*6/i.test(rawName)) id = 'redmi-watch-6';
        else if (mac) id = `bt-${mac.replace(/:/g, '').toLowerCase()}`;
        else id = `dev-${now.toString(36)}`;
    }
    const existing = db.prepare('SELECT * FROM wearable_devices WHERE id = ?').get(id);
    const name = rawName || (existing && existing.name) || 'Unknown Device';
    const deviceType = String(dev.device_type || dev.type || (existing && existing.device_type) || (
        /ring/i.test(name) ? 'ring' : /watch|band|fit/i.test(name) ? 'watch' : 'other'
    )).slice(0, 24);
    const brand = String(dev.brand ?? (existing && existing.brand) ?? (/redmi|xiaomi|mi /i.test(name) ? 'Xiaomi / Redmi' : '')).slice(0, 48);
    const ecosystem = String(dev.ecosystem ?? (existing && existing.ecosystem) ?? (/redmi|xiaomi/i.test(name) ? 'mi_fitness' : 'health_connect')).slice(0, 32);
    const isTrusted = dev.is_trusted_auth !== undefined ? (dev.is_trusted_auth ? 1 : 0) : (existing ? existing.is_trusted_auth : 0);
    const batteryPct = dev.battery_pct !== undefined ? intOrNull(dev.battery_pct) : (existing ? existing.battery_pct : null);
    const connected = dev.connected !== undefined ? (dev.connected ? 1 : 0) : (existing ? existing.connected : 0);
    const lastSeenAt = numOrNull(dev.last_seen_at) ?? (connected ? now : (existing ? existing.last_seen_at : now));
    const mergedMeta = {
        ...parseJsonSafe(existing && existing.metadata_json, {}),
        ...(dev.metadata && typeof dev.metadata === 'object' ? dev.metadata : {}),
    };

    db.prepare(`
        INSERT INTO wearable_devices (id, name, mac_address, device_type, brand, ecosystem, is_trusted_auth, battery_pct, connected, last_seen_at, metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            mac_address = CASE WHEN excluded.mac_address != '' THEN excluded.mac_address ELSE wearable_devices.mac_address END,
            device_type = excluded.device_type,
            brand = CASE WHEN excluded.brand != '' THEN excluded.brand ELSE wearable_devices.brand END,
            ecosystem = excluded.ecosystem,
            is_trusted_auth = excluded.is_trusted_auth,
            battery_pct = COALESCE(excluded.battery_pct, wearable_devices.battery_pct),
            connected = excluded.connected,
            last_seen_at = MAX(wearable_devices.last_seen_at, excluded.last_seen_at),
            metadata_json = excluded.metadata_json
    `).run(id, name, mac || (existing && existing.mac_address) || '', deviceType, brand, ecosystem, isTrusted, batteryPct, connected, lastSeenAt, JSON.stringify(mergedMeta), existing ? existing.created_at : now);

    return listDevices().find((d) => d.id === id);
}

// ── Phone Telemetry Ingestion ────────────────────────────────────────────────
function recordTelemetry(payload = {}) {
    const db = ensureDb();
    const now = numOrNull(payload.ts) || Date.now();
    const deviceId = String(payload.deviceId || payload.device_id || 'primary-phone').trim().slice(0, 64) || 'primary-phone';
    const deviceName = String(payload.deviceName || payload.device_name || '').trim().slice(0, 80);
    const connectedBt = Array.isArray(payload.connectedBluetooth) ? payload.connectedBluetooth : [];
    const lat = numOrNull(payload.lat);
    const lng = numOrNull(payload.lng);
    const accuracyM = numOrNull(payload.accuracyM ?? payload.accuracy_m);
    let speedMps = numOrNull(payload.speedMps ?? payload.speed_mps);
    let bearing = numOrNull(payload.bearing);

    // Derive speed & bearing via Haversine formula when GPS chip / fused provider omits speed_mps
    if (lat != null && lng != null && speedMps == null) {
        try {
            const prevGps = db.prepare(`
                SELECT ts, lat, lng, accuracy_m
                FROM phone_telemetry
                WHERE lat IS NOT NULL AND lng IS NOT NULL AND ts < ?
                ORDER BY ts DESC
                LIMIT 1
            `).get(now);
            if (prevGps) {
                const spd = calculateHaversineSpeed(prevGps, {
                    ts: now,
                    lat,
                    lng,
                    accuracy_m: accuracyM,
                }, { nowMs: now, minDtSec: 0.5, filterJitter: true });
                if (spd.ok && !spd.outlierFiltered) {
                    speedMps = spd.speedMps;
                    if (bearing == null && spd.bearingDeg != null) bearing = spd.bearingDeg;
                }
            }
        } catch (_) {}
    }

    const stmt = db.prepare(`
        INSERT INTO phone_telemetry (
            ts, device_id, device_name, android_version, app_version,
            lat, lng, accuracy_m, altitude_m, speed_mps, bearing, location_provider,
            battery_pct, is_charging, charge_type, battery_temp_c, battery_voltage_mv,
            network_type, wifi_ssid, wifi_rssi,
            ram_used_mb, ram_total_mb, storage_free_gb, storage_total_gb,
            screen_on, uptime_sec, connected_bt_json, extra_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const info = stmt.run(
        now,
        deviceId,
        deviceName,
        String(payload.androidVersion || '').slice(0, 32),
        String(payload.appVersion || '').slice(0, 32),
        lat,
        lng,
        accuracyM,
        numOrNull(payload.altitudeM ?? payload.altitude_m),
        speedMps,
        bearing,
        String(payload.locationProvider || payload.location_provider || '').slice(0, 32),
        intOrNull(payload.batteryPct ?? payload.battery_pct),
        payload.isCharging || payload.is_charging ? 1 : 0,
        String(payload.chargeType || payload.charge_type || '').slice(0, 24),
        numOrNull(payload.batteryTempC ?? payload.battery_temp_c),
        intOrNull(payload.batteryVoltageMv ?? payload.battery_voltage_mv),
        String(payload.networkType || payload.network_type || '').slice(0, 32),
        String(payload.wifiSsid || payload.wifi_ssid || '').slice(0, 64),
        intOrNull(payload.wifiRssi ?? payload.wifi_rssi),
        intOrNull(payload.ramUsedMb ?? payload.ram_used_mb),
        intOrNull(payload.ramTotalMb ?? payload.ram_total_mb),
        numOrNull(payload.storageFreeGb ?? payload.storage_free_gb),
        numOrNull(payload.storageTotalGb ?? payload.storage_total_gb),
        payload.screenOn === undefined && payload.screen_on === undefined ? null : ((payload.screenOn ?? payload.screen_on) ? 1 : 0),
        intOrNull(payload.uptimeSec ?? payload.uptime_sec),
        safeJson(connectedBt, '[]'),
        safeJson(payload.extra || {}, '{}')
    );

    // Keep phone entry updated in wearable_devices
    upsertDevice({
        id: `phone-${deviceId}`,
        name: deviceName || 'Android Phone',
        device_type: 'phone',
        brand: String(payload.manufacturer || '').slice(0, 48),
        ecosystem: 'android',
        battery_pct: intOrNull(payload.batteryPct ?? payload.battery_pct),
        connected: true,
        last_seen_at: now,
        metadata: {
            androidVersion: payload.androidVersion || '',
            appVersion: payload.appVersion || '',
            networkType: payload.networkType || '',
        },
    });

    // Update connected Bluetooth wearables (e.g., REDMI Watch 6 & future rings)
    const connectedMacs = new Set();
    const connectedNames = new Set();
    for (const bt of connectedBt) {
        if (!bt || typeof bt !== 'object') continue;
        const btName = String(bt.name || '').trim();
        const btMac = String(bt.address || bt.mac || '').trim().toUpperCase();
        if (!btName && !btMac) continue;
        if (bt.connected) {
            if (btMac) connectedMacs.add(btMac);
            if (btName) connectedNames.add(btName.toLowerCase());
        }
        const isRedmiWatch6 = /redmi\s*watch\s*6/i.test(btName);
        if (isRedmiWatch6 || bt.trusted || /watch|band|ring|fit|oura|ultrahuman|garmin|amazfit/i.test(btName)) {
            upsertDevice({
                id: isRedmiWatch6 ? 'redmi-watch-6' : undefined,
                name: btName || btMac,
                mac_address: btMac,
                device_type: /ring/i.test(btName) ? 'ring' : 'watch',
                ecosystem: isRedmiWatch6 ? 'mi_fitness' : 'ble_direct',
                is_trusted_auth: bt.trusted !== undefined ? Boolean(bt.trusted) : undefined,
                battery_pct: intOrNull(bt.batteryPct),
                connected: Boolean(bt.connected),
                last_seen_at: bt.connected ? now : undefined,
            });
            if (isRedmiWatch6 && numOrNull(bt.batteryPct) !== null) {
                // Record watch battery into health_samples too (hourly bucket)
                const bucket = Math.floor(now / (30 * 60 * 1000));
                ingestHealthBatch([{
                    recordUid: `watch_battery:redmi-watch-6:${bucket}`,
                    ts: now,
                    metric: 'watch_battery',
                    value: Number(bt.batteryPct),
                    unit: '%',
                    sourceApp: 'homelab-android-bt',
                    sourceDevice: btName || 'REDMI Watch 6',
                }]);
            }
        }
    }

    // Mark trusted wearables not in active list as disconnected if we received a BT snapshot
    if (payload.btPermissionGranted) {
        const allWearables = db.prepare("SELECT id, name, mac_address FROM wearable_devices WHERE device_type IN ('watch','ring')").all();
        for (const w of allWearables) {
            const macMatch = w.mac_address && connectedMacs.has(w.mac_address.toUpperCase());
            const nameMatch = w.name && connectedNames.has(w.name.toLowerCase());
            if (!macMatch && !nameMatch) {
                db.prepare('UPDATE wearable_devices SET connected = 0 WHERE id = ?').run(w.id);
            }
        }
    }

    // Prune very old telemetry (> 90 days) occasionally
    if (Number(info.lastInsertRowid) % 100 === 0) {
        const cutoff = now - 90 * 24 * 60 * 60 * 1000;
        db.prepare('DELETE FROM phone_telemetry WHERE ts < ?').run(cutoff);
    }

    return {
        ok: true,
        id: Number(info.lastInsertRowid),
        ts: now,
        fix: (lat != null && lng != null) ? {
            ts: now,
            lat,
            lng,
            accuracyM,
            speedMps,
            bearing,
            connectedBt: connectedBt.filter((b) => b && b.connected).map((b) => String(b.name || '').trim()).filter(Boolean),
        } : null,
    };
}

// Lightweight high-frequency GPS ingest used by the phone's Driving Mode
// (every few seconds). Device stats are carried over from the latest full
// telemetry row so battery/network views stay populated.
function recordLocationFixes(payload = {}) {
    const db = ensureDb();
    const deviceId = String(payload.deviceId || payload.device_id || 'primary-phone').trim().slice(0, 64) || 'primary-phone';
    const rawFixes = Array.isArray(payload.fixes) ? payload.fixes : [payload];
    const now = Date.now();
    const fixes = rawFixes
        .map((f) => ({
            ts: numOrNull(f && f.ts) || now,
            lat: numOrNull(f && f.lat),
            lng: numOrNull(f && f.lng),
            accuracyM: numOrNull(f && (f.accuracyM ?? f.accuracy_m)),
            altitudeM: numOrNull(f && (f.altitudeM ?? f.altitude_m)),
            speedMps: numOrNull(f && (f.speedMps ?? f.speed_mps)),
            bearing: numOrNull(f && f.bearing),
            provider: String((f && (f.provider || f.locationProvider)) || 'gps').slice(0, 32),
        }))
        .filter((f) => f.lat != null && f.lng != null && Math.abs(f.lat) <= 90 && Math.abs(f.lng) <= 180
            && f.ts > now - 6 * 3600 * 1000 && f.ts < now + 120 * 1000)
        .sort((a, b) => a.ts - b.ts)
        .slice(-60);
    if (!fixes.length) return { ok: true, accepted: 0, fix: null };

    const base = db.prepare(`
        SELECT device_name, android_version, app_version, battery_pct, is_charging, charge_type,
               network_type, wifi_ssid, connected_bt_json
        FROM phone_telemetry WHERE device_id = ? AND (extra_json IS NULL OR extra_json NOT LIKE '%"lite":true%')
        ORDER BY ts DESC LIMIT 1
    `).get(deviceId) || {};
    const lastTs = (db.prepare('SELECT MAX(ts) AS ts FROM phone_telemetry WHERE device_id = ?').get(deviceId) || {}).ts || 0;
    const stmt = db.prepare(`
        INSERT INTO phone_telemetry (
            ts, device_id, device_name, android_version, app_version,
            lat, lng, accuracy_m, altitude_m, speed_mps, bearing, location_provider,
            battery_pct, is_charging, charge_type, network_type, wifi_ssid, connected_bt_json, extra_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const batteryPct = intOrNull(payload.batteryPct);
    let accepted = 0;
    let lastFix = null;
    for (const f of fixes) {
        if (f.ts <= lastTs) continue; // idempotent re-sends of buffered fixes
        stmt.run(
            f.ts, deviceId, base.device_name || '', base.android_version || '', base.app_version || '',
            f.lat, f.lng, f.accuracyM, f.altitudeM, f.speedMps, f.bearing, f.provider,
            batteryPct != null ? batteryPct : (base.battery_pct ?? null), base.is_charging || 0, base.charge_type || '',
            base.network_type || '', base.wifi_ssid || '', base.connected_bt_json || '[]',
            JSON.stringify({ lite: true, drivingMode: true })
        );
        accepted += 1;
        lastFix = f;
    }
    const carBt = Array.isArray(payload.connectedBluetooth) ? payload.connectedBluetooth.map((s) => String(s || '').trim()).filter(Boolean) : null;
    return {
        ok: true,
        accepted,
        fix: lastFix ? {
            ts: lastFix.ts,
            lat: lastFix.lat,
            lng: lastFix.lng,
            accuracyM: lastFix.accuracyM,
            speedMps: lastFix.speedMps,
            bearing: lastFix.bearing,
            connectedBt: carBt || parseJsonSafe(base.connected_bt_json, []).filter((b) => b && b.connected).map((b) => String(b.name || '')),
        } : null,
    };
}

function getTelemetryHistory({ hours = 24, limit = 200 } = {}) {
    const db = ensureDb();
    const safeHours = Math.max(1, Math.min(24 * 90, Number(hours) || 24));
    const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200));
    const since = Date.now() - safeHours * 3600 * 1000;
    const rows = db.prepare(`
        SELECT * FROM phone_telemetry
        WHERE ts >= ?
        ORDER BY ts DESC
        LIMIT ?
    `).all(since, safeLimit);

    return rows.map((r) => ({
        ...r,
        is_charging: Boolean(r.is_charging),
        screen_on: r.screen_on === null ? null : Boolean(r.screen_on),
        connected_bt: parseJsonSafe(r.connected_bt_json, []),
        extra: parseJsonSafe(r.extra_json, {}),
    }));
}

function getLatestTelemetry() {
    const db = ensureDb();
    const r = db.prepare('SELECT * FROM phone_telemetry ORDER BY ts DESC LIMIT 1').get();
    if (!r) return null;
    // Also fetch latest non-null GPS fix if latest row didn't have GPS
    let latestGps = (r.lat !== null && r.lng !== null) ? r : null;
    if (!latestGps) {
        latestGps = db.prepare('SELECT ts, lat, lng, accuracy_m, altitude_m, speed_mps, bearing, location_provider FROM phone_telemetry WHERE lat IS NOT NULL AND lng IS NOT NULL ORDER BY ts DESC LIMIT 1').get() || null;
    }
    const currentSpeed = latestGps ? getRealtimeGpsSpeed() : null;
    const chipSpeedKmh = (latestGps && latestGps.speed_mps != null && latestGps.speed_mps >= 0)
        ? Math.round(latestGps.speed_mps * 3.6 * 100) / 100
        : null;
    return {
        ...r,
        is_charging: Boolean(r.is_charging),
        screen_on: r.screen_on === null ? null : Boolean(r.screen_on),
        connected_bt: parseJsonSafe(r.connected_bt_json, []),
        extra: parseJsonSafe(r.extra_json, {}),
        current_speed: currentSpeed,
        latest_gps: latestGps ? {
            ts: latestGps.ts,
            lat: latestGps.lat,
            lng: latestGps.lng,
            accuracy_m: latestGps.accuracy_m,
            altitude_m: latestGps.altitude_m,
            speed_mps: latestGps.speed_mps != null ? latestGps.speed_mps : (currentSpeed && currentSpeed.ok ? currentSpeed.speedMps : null),
            speed_kmh: chipSpeedKmh != null ? chipSpeedKmh : (currentSpeed && currentSpeed.ok ? currentSpeed.speedKmh : null),
            bearing: latestGps.bearing != null ? latestGps.bearing : (currentSpeed && currentSpeed.ok ? currentSpeed.bearingDeg : null),
            provider: latestGps.location_provider,
        } : null,
    };
}

// ── Health Data Ingestion & Queries ──────────────────────────────────────────
function ingestHealthBatch(samples = []) {
    const db = ensureDb();
    if (!Array.isArray(samples) || !samples.length) {
        return { ok: true, accepted: 0 };
    }
    const now = Date.now();
    const stmt = db.prepare(`
        INSERT INTO health_samples (
            record_uid, ts, end_ts, metric, value, value_text, unit,
            source_app, source_device, metadata_json, ingested_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(record_uid) DO UPDATE SET
            ts = excluded.ts,
            end_ts = excluded.end_ts,
            value = excluded.value,
            value_text = excluded.value_text,
            unit = excluded.unit,
            source_app = excluded.source_app,
            source_device = excluded.source_device,
            metadata_json = excluded.metadata_json,
            ingested_at = excluded.ingested_at
    `);

    let accepted = 0;
    let latestWeight = null;
    db.exec('BEGIN IMMEDIATE');
    try {
        for (const s of samples.slice(0, 25000)) {
            if (!s || typeof s !== 'object') continue;
            const metric = String(s.metric || '').trim().toLowerCase().slice(0, 48);
            const ts = numOrNull(s.ts);
            if (!metric || !ts) continue;
            const endTs = numOrNull(s.endTs ?? s.end_ts);
            const val = numOrNull(s.value);
            const valText = String(s.valueText ?? s.value_text ?? '').slice(0, 240);
            const unit = String(s.unit || '').slice(0, 24);
            const sourceApp = String(s.sourceApp ?? s.source_app ?? '').slice(0, 100);
            const sourceDevice = String(s.sourceDevice ?? s.source_device ?? '').slice(0, 100);
            const uid = String(s.recordUid ?? s.record_uid ?? `${metric}:${Math.round(ts)}:${endTs || 0}:${sourceApp}`).slice(0, 180);
            const meta = safeJson(s.metadata ?? s.metadata_json ?? {}, '{}');

            stmt.run(uid, Math.round(ts), endTs ? Math.round(endTs) : null, metric, val, valText, unit, sourceApp, sourceDevice, meta, now);
            accepted += 1;

            if (metric === 'body_weight_kg' && val && val > 20 && val < 300) {
                if (!latestWeight || ts > latestWeight.ts) latestWeight = { ts, val };
            }
        }
        db.exec('COMMIT');
    } catch (err) {
        try { db.exec('ROLLBACK'); } catch (_) {}
        throw err;
    }

    if (latestWeight) {
        try {
            db.prepare('UPDATE user_profile SET weight_kg = ?, updated_at = ? WHERE id = 1').run(latestWeight.val, now);
        } catch (_) {}
    }

    return { ok: true, accepted, ingestedAt: now };
}

function queryHealthSamples({ metric = '', days = 7, limit = 500 } = {}) {
    const db = ensureDb();
    const safeDays = Math.max(1, Math.min(365, Number(days) || 7));
    const safeLimit = Math.max(1, Math.min(2000, Number(limit) || 500));
    const since = Date.now() - safeDays * 86400 * 1000;
    const rows = metric
        ? db.prepare('SELECT * FROM health_samples WHERE metric = ? AND ts >= ? ORDER BY ts DESC LIMIT ?').all(String(metric), since, safeLimit)
        : db.prepare('SELECT * FROM health_samples WHERE ts >= ? ORDER BY ts DESC LIMIT ?').all(since, safeLimit);

    return rows.map((r) => ({
        ...r,
        metadata: parseJsonSafe(r.metadata_json, {}),
    }));
}

function normalizeActivitySource(sourceApp = '') {
    const raw = String(sourceApp || '').trim().toLowerCase();
    if (!raw) return 'unknown';
    if (raw.startsWith('com.android.healthconnect.phone')) return 'android_phone';
    if (raw.startsWith('com.google.android.apps.fitness')) return 'google_fit';
    if (raw.startsWith('com.xiaomi.wearable') || raw.startsWith('com.mi.health')) return 'xiaomi_wearable';
    return raw;
}

const AGG_METRIC_MAP = {
    steps_daily_agg: 'steps',
    active_calories_daily_agg: 'active_calories',
    distance_daily_agg: 'distance_m',
    total_calories_daily_agg: 'total_calories',
};

/**
 * Deduplicated daily totals for cumulative activity metrics (steps, active_calories, distance_m, total_calories).
 *
 * Why:
 * 1) Android 16 phone sensor (`com.android.healthconnect.phone.*`) and Mi Fitness (`com.xiaomi.wearable`)
 *    both write overlapping records for the exact same walking intervals into Health Connect.
 *    Naive SUM(value) double-counts every day (~2x).
 * 2) When the Android app (v1.10.1+) sends Health Connect's official deduplicated daily aggregate
 *    (`steps_daily_agg`, etc. from `aggregateGroupByPeriod`), we prefer it whenever fresh; otherwise
 *    we deduplicate raw records across sources in 30-minute time buckets (max per bucket across sources)
 *    so carrying phone+watch never double-counts while wearing only one still counts!
 */
function computeDailyActivityMap({ days = 30, nowMs = Date.now() } = {}) {
    const db = ensureDb();
    const safeDays = Math.max(1, Math.min(365, Number(days) || 30));
    const startOfToday = dayStartMs(nowMs);
    const todayKey = dateKeyBangkok(nowMs);
    const sinceMs = startOfToday - (safeDays - 1) * 86400 * 1000;

    const rows = db.prepare(`
        SELECT ts, end_ts, metric, value, source_app, ingested_at
        FROM health_samples
        WHERE metric IN (
            'steps', 'active_calories', 'distance_m', 'total_calories',
            'steps_daily_agg', 'active_calories_daily_agg', 'distance_daily_agg', 'total_calories_daily_agg'
        )
        AND ts >= ?
        ORDER BY ts ASC
    `).all(sinceMs);

    // Structure per day -> per metric
    // { buckets: Map<bucketKey, Map<sourceGroup, sum>>, longBySource: Map<sourceGroup, sum>, sources: Set, maxRawTs, maxRawIng, aggVal, aggEndTs, aggIng }
    const acc = new Map();
    const getSlot = (dKey, baseMetric) => {
        let dayObj = acc.get(dKey);
        if (!dayObj) {
            dayObj = {};
            acc.set(dKey, dayObj);
        }
        if (!dayObj[baseMetric]) {
            dayObj[baseMetric] = {
                buckets: new Map(),
                longBySource: new Map(),
                sources: new Set(),
                maxRawTs: 0,
                maxRawIng: 0,
                aggVal: null,
                aggEndTs: 0,
                aggIng: 0,
            };
        }
        return dayObj[baseMetric];
    };

    for (const r of rows) {
        const val = Number(r.value || 0);
        if (!Number.isFinite(val) || val < 0) continue;
        const dKey = dateKeyBangkok(r.ts);
        const mappedAgg = AGG_METRIC_MAP[r.metric];
        if (mappedAgg) {
            const slot = getSlot(dKey, mappedAgg);
            const ing = Number(r.ingested_at || 0);
            const endTs = Number(r.end_ts || r.ts || 0);
            if (slot.aggVal === null || ing >= slot.aggIng) {
                slot.aggVal = val;
                slot.aggEndTs = endTs;
                slot.aggIng = ing;
            }
            slot.sources.add('health_connect_aggregate');
            continue;
        }

        if (val <= 0) continue;
        const slot = getSlot(dKey, r.metric);
        const src = normalizeActivitySource(r.source_app);
        slot.sources.add(src);
        const endTs = Number(r.end_ts || r.ts);
        if (endTs > slot.maxRawTs) slot.maxRawTs = endTs;
        const ing = Number(r.ingested_at || 0);
        if (ing > slot.maxRawIng) slot.maxRawIng = ing;

        const durMs = r.end_ts && r.end_ts > r.ts ? (r.end_ts - r.ts) : 0;
        if (durMs > 40 * 60 * 1000) {
            // Coarse / multi-hour summary record: track per source separately from 30-min buckets
            slot.longBySource.set(src, (slot.longBySource.get(src) || 0) + val);
        } else {
            const bIdx = Math.floor((Number(r.ts) + 420 * 60 * 1000) / (30 * 60 * 1000));
            let bySrc = slot.buckets.get(bIdx);
            if (!bySrc) {
                bySrc = new Map();
                slot.buckets.set(bIdx, bySrc);
            }
            bySrc.set(src, (bySrc.get(src) || 0) + val);
        }
    }

    const byDate = {};
    for (const [dKey, metricsObj] of acc.entries()) {
        const out = {
            steps: 0,
            active_calories: 0,
            distance_m: 0,
            total_calories: 0,
            sources: [],
            hasOfficialAggregate: false,
            lastStepTs: null,
        };
        const sourceUnion = new Set();
        for (const baseMetric of ['steps', 'active_calories', 'distance_m', 'total_calories']) {
            const slot = metricsObj[baseMetric];
            if (!slot) continue;
            for (const s of slot.sources) sourceUnion.add(s);

            let bucketSum = 0;
            for (const bySrc of slot.buckets.values()) {
                let bMax = 0;
                for (const v of bySrc.values()) if (v > bMax) bMax = v;
                bucketSum += bMax;
            }
            let longMax = 0;
            for (const v of slot.longBySource.values()) if (v > longMax) longMax = v;
            const rawDedup = Math.max(bucketSum, longMax);

            let finalVal = rawDedup;
            if (slot.aggVal !== null) {
                if (baseMetric === 'steps') out.hasOfficialAggregate = true;
                // Prefer Google Health Connect's official cross-source aggregate;
                // if today already has newer raw intervals after aggEndTs, don't under-report.
                if (dKey === todayKey && slot.maxRawTs > slot.aggEndTs + 5 * 60 * 1000) {
                    finalVal = Math.max(slot.aggVal, rawDedup);
                } else {
                    finalVal = slot.aggVal;
                }
            }

            out[baseMetric] = Math.round(finalVal * 10) / 10;
            if (baseMetric === 'steps') {
                const latestTs = Math.min(Math.max(slot.maxRawTs || 0, slot.aggEndTs || 0), nowMs);
                out.lastStepTs = latestTs > 0 ? latestTs : null;
            }
        }
        out.steps = Math.round(out.steps);
        out.active_calories = Math.round(out.active_calories);
        out.total_calories = Math.round(out.total_calories);
        out.distance_m = Math.round(out.distance_m);
        out.sources = [...sourceUnion];
        byDate[dKey] = out;
    }

    const lastHealthSyncRow = db.prepare('SELECT MAX(ingested_at) AS m FROM health_samples').get();
    const lastStepRow = db.prepare(`
        SELECT MAX(COALESCE(end_ts, ts)) AS max_ts, MAX(ingested_at) AS max_ing
        FROM health_samples
        WHERE metric IN ('steps', 'steps_daily_agg')
    `).get();
    const lastStepTodayRow = db.prepare(`
        SELECT MAX(ingested_at) AS max_ing, MAX(COALESCE(end_ts, ts)) AS max_ts
        FROM health_samples
        WHERE metric = 'steps' AND ts >= ?
    `).get(startOfToday);
    const lastStepAggToday = db.prepare(`
        SELECT MAX(ingested_at) AS max_ing, MAX(COALESCE(end_ts, ts)) AS max_ts
        FROM health_samples
        WHERE metric = 'steps_daily_agg' AND ts >= ?
    `).get(startOfToday);

    const lastHealthSyncAt = (lastHealthSyncRow && lastHealthSyncRow.m) || null;
    const rawStepSampleTs = (lastStepRow && lastStepRow.max_ts) || null;
    const lastStepSampleTs = rawStepSampleTs ? Math.min(rawStepSampleTs, nowMs) : null;
    const lastStepIngestedAt = (lastStepRow && lastStepRow.max_ing) || null;
    const lastStepTodayIngestedAt = Math.max(
        Number((lastStepTodayRow && lastStepTodayRow.max_ing) || 0),
        Number((lastStepAggToday && lastStepAggToday.max_ing) || 0)
    ) || null;
    const todayData = byDate[todayKey] || {
        steps: 0,
        active_calories: 0,
        distance_m: 0,
        total_calories: 0,
        sources: [],
        hasOfficialAggregate: false,
        lastStepTs: null,
    };

    const hasAggToday = Boolean(lastStepAggToday && lastStepAggToday.max_ing);
    const hasStepToday = Boolean(todayData.lastStepTs && todayData.lastStepTs >= startOfToday);
    // Fresh ONLY when today's own aggregate or today's own step rows were actually ingested recently
    const aggFresh = hasAggToday && (nowMs - lastStepAggToday.max_ing) <= 3 * 3600 * 1000;
    const rawFresh = hasStepToday && lastStepTodayIngestedAt && (nowMs - lastStepTodayIngestedAt) <= 3 * 3600 * 1000;
    // Detect old-app 1000-record truncation signature: sync ran recently, yet today's steps weren't updated
    const truncatedSyncSuspected = Boolean(
        !hasAggToday
        && lastHealthSyncAt
        && lastHealthSyncAt >= startOfToday
        && (!lastStepTodayIngestedAt || (lastHealthSyncAt - lastStepTodayIngestedAt) > 60 * 1000)
        && (!lastStepSampleTs || (lastHealthSyncAt - lastStepSampleTs) > 4 * 3600 * 1000)
    );

    const syncMeta = {
        todayKey,
        lastHealthSyncAt,
        lastStepSampleTs,
        lastStepIngestedAt,
        lastStepTodayIngestedAt,
        hasOfficialAggregateToday: hasAggToday,
        syncedToday: Boolean(lastHealthSyncAt && lastHealthSyncAt >= startOfToday),
        hasStepDataToday: hasStepToday || hasAggToday,
        fresh: Boolean(aggFresh || rawFresh),
        truncatedSyncSuspected,
        sourcesToday: todayData.sources,
    };

    return { byDate, today: todayData, syncMeta };
}

function buildOverview() {
    const db = ensureDb();
    const now = Date.now();
    const startOfToday = dayStartMs(now);
    const startOf7Days = startOfToday - 6 * 86400 * 1000;
    const sleepLookback = now - 36 * 3600 * 1000;

    const profile = getProfile();
    const devices = listDevices();
    const latestTelemetry = getLatestTelemetry();

    // Deduplicated today's & 7-day activity totals (prevents phone+watch double counting)
    const activity = computeDailyActivityMap({ days: 7, nowMs: now });
    const todayAct = activity.today;

    // Today's HR stats + latest HR
    const hrStats = db.prepare(`
        SELECT AVG(value) as avg_val, MIN(value) as min_val, MAX(value) as max_val, COUNT(*) as cnt
        FROM health_samples WHERE metric = 'heart_rate' AND ts >= ?
    `).get(startOfToday);
    const latestHr = db.prepare(`
        SELECT value, ts, source_app, source_device FROM health_samples
        WHERE metric = 'heart_rate' ORDER BY ts DESC LIMIT 1
    `).get() || null;
    const latestRestingHr = db.prepare(`
        SELECT value, ts, source_app FROM health_samples
        WHERE metric = 'resting_heart_rate' ORDER BY ts DESC LIMIT 1
    `).get() || null;
    const latestSpo2 = db.prepare(`
        SELECT value, ts, source_app FROM health_samples
        WHERE metric = 'spo2' ORDER BY ts DESC LIMIT 1
    `).get() || null;
    const latestHrv = db.prepare(`
        SELECT value, ts, source_app FROM health_samples
        WHERE metric = 'hrv_rmssd' ORDER BY ts DESC LIMIT 1
    `).get() || null;
    const latestSkinTemp = db.prepare(`
        SELECT value, ts, source_app FROM health_samples
        WHERE metric = 'skin_temp_c' ORDER BY ts DESC LIMIT 1
    `).get() || null;

    // Latest sleep session (within last 36h, or overall latest)
    const latestSleepRow = db.prepare(`
        SELECT * FROM health_samples
        WHERE metric = 'sleep_session' AND COALESCE(end_ts, ts) >= ?
        ORDER BY COALESCE(end_ts, ts) DESC LIMIT 1
    `).get(sleepLookback) || db.prepare(`
        SELECT * FROM health_samples WHERE metric = 'sleep_session' ORDER BY ts DESC LIMIT 1
    `).get() || null;

    const latestSleep = latestSleepRow ? {
        ts: latestSleepRow.ts,
        end_ts: latestSleepRow.end_ts,
        duration_min: Math.round(latestSleepRow.value || 0),
        source_app: latestSleepRow.source_app,
        source_device: latestSleepRow.source_device,
        stages: parseJsonSafe(latestSleepRow.metadata_json, {}).stages || {},
    } : null;

    // Recent workouts (last 7 days)
    const workouts = db.prepare(`
        SELECT ts, end_ts, value, value_text, unit, source_app, metadata_json
        FROM health_samples WHERE metric = 'exercise_session' AND ts >= ?
        ORDER BY ts DESC LIMIT 15
    `).all(startOf7Days).map((w) => ({
        ts: w.ts,
        end_ts: w.end_ts,
        duration_min: Math.round(w.value || 0),
        title: w.value_text || 'Workout',
        source_app: w.source_app,
        metadata: parseJsonSafe(w.metadata_json, {}),
    }));

    // 7-day trend buckets
    const daysMap = {};
    for (let i = 6; i >= 0; i--) {
        const key = dateKeyBangkok(startOfToday - i * 86400 * 1000);
        const dayAct = activity.byDate[key] || { steps: 0, active_calories: 0 };
        daysMap[key] = {
            date: key,
            steps: Math.round(dayAct.steps || 0),
            sleep_min: 0,
            hr_sum: 0,
            hr_cnt: 0,
            calories: Math.round(dayAct.active_calories || 0),
        };
    }
    const trendRows = db.prepare(`
        SELECT metric, ts, end_ts, value FROM health_samples
        WHERE ts >= ? AND metric IN ('sleep_session', 'heart_rate')
    `).all(startOf7Days - 12 * 3600 * 1000);

    for (const r of trendRows) {
        const refTs = (r.metric === 'sleep_session' && r.end_ts) ? r.end_ts : r.ts;
        const k = dateKeyBangkok(refTs);
        const bucket = daysMap[k];
        if (!bucket) continue;
        if (r.metric === 'sleep_session') bucket.sleep_min += Number(r.value || 0);
        else if (r.metric === 'heart_rate') { bucket.hr_sum += Number(r.value || 0); bucket.hr_cnt += 1; }
    }

    const trends7d = Object.values(daysMap).map((b) => ({
        date: b.date,
        steps: Math.round(b.steps),
        sleep_min: Math.round(b.sleep_min),
        avg_hr: b.hr_cnt > 0 ? Math.round(b.hr_sum / b.hr_cnt) : null,
        calories: Math.round(b.calories),
    }));

    // Recent GPS points (last 24h)
    const gpsTrail = db.prepare(`
        SELECT ts, lat, lng, accuracy_m, battery_pct, network_type
        FROM phone_telemetry
        WHERE lat IS NOT NULL AND lng IS NOT NULL AND ts >= ?
        ORDER BY ts DESC LIMIT 30
    `).all(now - 24 * 3600 * 1000);

    // Totals in DB
    const counts = {
        telemetryRows: db.prepare('SELECT COUNT(*) as c FROM phone_telemetry').get().c,
        healthRows: db.prepare('SELECT COUNT(*) as c FROM health_samples').get().c,
        savedPlaces: db.prepare('SELECT COUNT(*) as c FROM saved_places').get().c,
        indexedPhotos: db.prepare("SELECT COUNT(*) as c FROM phone_photo_index WHERE ocr_status = 'indexed'").get().c,
        totalPhotos: db.prepare('SELECT COUNT(*) as c FROM phone_photo_index').get().c,
        lastHealthSyncAt: activity.syncMeta.lastHealthSyncAt,
    };

    const currentSavedPlace = (latestTelemetry && latestTelemetry.latest_gps)
        ? matchSavedPlace(latestTelemetry.latest_gps.lat, latestTelemetry.latest_gps.lng)
        : null;

    return {
        ok: true,
        generatedAt: now,
        dbPath: DB_PATH,
        counts,
        profile,
        devices,
        latestTelemetry,
        currentSavedPlace,
        savedPlaces: listSavedPlaces(),
        gpsTrail,
        today: {
            steps: Math.round(todayAct.steps || 0),
            stepGoal: profile ? profile.daily_step_goal : 8000,
            activeCalories: Math.round(todayAct.active_calories || 0),
            totalCalories: Math.round(todayAct.total_calories || 0),
            distanceMeters: Math.round(todayAct.distance_m || 0),
            stepsSync: activity.syncMeta,
            heartRate: {
                latest: latestHr ? Math.round(latestHr.value) : null,
                latestTs: latestHr ? latestHr.ts : null,
                avg: hrStats && hrStats.avg_val ? Math.round(hrStats.avg_val) : null,
                min: hrStats && hrStats.min_val ? Math.round(hrStats.min_val) : null,
                max: hrStats && hrStats.max_val ? Math.round(hrStats.max_val) : null,
                samples: hrStats ? hrStats.cnt : 0,
            },
            restingHr: latestRestingHr ? { value: Math.round(latestRestingHr.value), ts: latestRestingHr.ts } : null,
            spo2: latestSpo2 ? { value: Math.round(latestSpo2.value * 10) / 10, ts: latestSpo2.ts } : null,
            hrvRmssd: latestHrv ? { value: Math.round(latestHrv.value * 10) / 10, ts: latestHrv.ts } : null,
            skinTempC: latestSkinTemp ? { value: Math.round(latestSkinTemp.value * 100) / 100, ts: latestSkinTemp.ts } : null,
            sleep: latestSleep,
            sleepGoalMin: profile ? profile.sleep_goal_min : 450,
        },
        workouts,
        trends7d,
    };
}

// ── Saved Places (Geofencing / Named Places) ─────────────────────────────────
const PLACE_CATEGORY_ICONS = {
    home: '🏠',
    work: '🏢',
    mosque: '🕌',
    airport: '✈️',
    cafe: '☕',
    shop: '🛍️',
    family: '👨‍👩‍👧',
    hospital: '🏥',
    parking: '🅿️',
    other: '📍',
};

function listSavedPlaces() {
    const db = ensureDb();
    return db.prepare('SELECT * FROM saved_places ORDER BY created_at ASC, name ASC').all();
}

function upsertSavedPlace(place = {}) {
    const db = ensureDb();
    const name = String(place.name || '').trim().slice(0, 80);
    const lat = numOrNull(place.lat);
    const lng = numOrNull(place.lng);
    if (!name) throw new Error('กรุณาระบุชื่อสถานที่ครับ');
    if (lat == null || lng == null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new Error('พิกัด lat/lng ไม่ถูกต้องครับ');
    }
    const category = PLACE_CATEGORY_ICONS[place.category] ? place.category : 'other';
    const icon = String(place.icon || PLACE_CATEGORY_ICONS[category] || '📍').trim().slice(0, 8) || '📍';
    const radiusM = Math.max(30, Math.min(5000, intOrNull(place.radius_m ?? place.radiusM) || 150));
    const notes = String(place.notes || '').trim().slice(0, 300);
    const now = Date.now();
    const id = String(place.id || '').trim() || `pl_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = db.prepare('SELECT created_at FROM saved_places WHERE id = ?').get(id);
    db.prepare(`
        INSERT INTO saved_places (id, name, category, icon, lat, lng, radius_m, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            category = excluded.category,
            icon = excluded.icon,
            lat = excluded.lat,
            lng = excluded.lng,
            radius_m = excluded.radius_m,
            notes = excluded.notes,
            updated_at = excluded.updated_at
    `).run(id, name, category, icon, lat, lng, radiusM, notes, existing ? existing.created_at : now, now);
    return db.prepare('SELECT * FROM saved_places WHERE id = ?').get(id);
}

function deleteSavedPlace(id) {
    const db = ensureDb();
    const cleanId = String(id || '').trim();
    if (!cleanId) return { ok: false, error: 'missing id' };
    const info = db.prepare('DELETE FROM saved_places WHERE id = ?').run(cleanId);
    return { ok: true, deleted: Number(info.changes || 0) };
}

function matchSavedPlace(lat, lng) {
    if (lat == null || lng == null) return null;
    const places = listSavedPlaces();
    let best = null;
    let bestDist = Infinity;
    for (const p of places) {
        const d = haversineMeters(lat, lng, p.lat, p.lng);
        const rad = Number(p.radius_m) || 150;
        if (d <= rad && d < bestDist) {
            bestDist = d;
            best = { ...p, distance_m: Math.round(d) };
        }
    }
    return best;
}

// ── Phone Photo Memory Index (SQLite + FTS5) ─────────────────────────────────
function syncPhotoFtsRow(db, row) {
    if (!row || !row.media_id) return;
    db.prepare('DELETE FROM phone_photo_fts WHERE media_id = ?').run(row.media_id);
    const tagsArr = parseJsonSafe(row.tags_json, []);
    const phonesArr = parseJsonSafe(row.phone_numbers_json, []);
    const tagsText = Array.isArray(tagsArr) ? tagsArr.join(' ') : '';
    const phonesText = Array.isArray(phonesArr) ? phonesArr.join(' ') : '';
    db.prepare(`
        INSERT INTO phone_photo_fts (media_id, display_name, bucket_name, place_label, ocr_text, summary_text, tags_text, phone_numbers)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        String(row.media_id),
        String(row.display_name || ''),
        String(row.bucket_name || ''),
        String(row.place_label || ''),
        String(row.ocr_text || ''),
        String(row.summary_text || ''),
        tagsText,
        phonesText
    );
}

function formatPhotoRow(r) {
    if (!r) return null;
    return {
        mediaId: r.media_id,
        deviceId: r.device_id,
        displayName: r.display_name,
        bucketName: r.bucket_name,
        mimeType: r.mime_type,
        takenAt: r.taken_at,
        dateYmd: r.date_ymd,
        lat: r.lat,
        lng: r.lng,
        placeLabel: r.place_label || '',
        width: r.width,
        height: r.height,
        sizeBytes: r.size_bytes,
        ocrText: r.ocr_text || '',
        summaryText: r.summary_text || '',
        tags: parseJsonSafe(r.tags_json, []),
        phoneNumbers: parseJsonSafe(r.phone_numbers_json, []),
        ocrStatus: r.ocr_status,
        ocrModel: r.ocr_model || '',
        indexedAt: r.indexed_at,
        updatedAt: r.updated_at,
    };
}

function upsertPhonePhotosMetadata(items = [], deviceId = 'primary-phone') {
    const db = ensureDb();
    if (!Array.isArray(items) || !items.length) return { ok: true, upserted: 0, newlyAdded: 0 };
    const now = Date.now();
    let upserted = 0;
    let newlyAdded = 0;

    const selectExisting = db.prepare('SELECT media_id, ocr_status FROM phone_photo_index WHERE media_id = ?');
    const upsertStmt = db.prepare(`
        INSERT INTO phone_photo_index (
            media_id, device_id, display_name, bucket_name, mime_type,
            taken_at, date_ymd, lat, lng, place_label, width, height, size_bytes,
            ocr_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
        ON CONFLICT(media_id) DO UPDATE SET
            display_name = excluded.display_name,
            bucket_name = excluded.bucket_name,
            mime_type = excluded.mime_type,
            taken_at = CASE WHEN excluded.taken_at > 0 THEN excluded.taken_at ELSE phone_photo_index.taken_at END,
            date_ymd = CASE WHEN excluded.date_ymd != '' THEN excluded.date_ymd ELSE phone_photo_index.date_ymd END,
            lat = COALESCE(excluded.lat, phone_photo_index.lat),
            lng = COALESCE(excluded.lng, phone_photo_index.lng),
            place_label = CASE WHEN excluded.place_label != '' THEN excluded.place_label ELSE phone_photo_index.place_label END,
            width = COALESCE(excluded.width, phone_photo_index.width),
            height = COALESCE(excluded.height, phone_photo_index.height),
            size_bytes = COALESCE(excluded.size_bytes, phone_photo_index.size_bytes),
            updated_at = excluded.updated_at
    `);
    const fetchRow = db.prepare('SELECT * FROM phone_photo_index WHERE media_id = ?');

    for (const raw of items.slice(0, 1000)) {
        const mediaId = String(raw.mediaId ?? raw.media_id ?? raw.id ?? '').trim();
        if (!mediaId) continue;
        const takenAt = intOrNull(raw.takenAt ?? raw.taken_at ?? raw.dateTaken) || 0;
        const dateYmd = takenAt > 0 ? dateKeyBangkok(takenAt) : String(raw.dateYmd || raw.date_ymd || '');
        const lat = numOrNull(raw.lat);
        const lng = numOrNull(raw.lng);
        let placeLabel = String(raw.placeLabel || raw.place_label || '').trim();
        if (!placeLabel && lat != null && lng != null) {
            const saved = matchSavedPlace(lat, lng);
            if (saved) placeLabel = `${saved.icon} ${saved.name}`;
            else {
                const geo = getCachedGeocode(lat, lng);
                if (geo && geo.label) placeLabel = geo.label;
            }
        }
        const existed = selectExisting.get(mediaId);
        if (!existed) newlyAdded++;
        upsertStmt.run(
            mediaId,
            String(raw.deviceId || deviceId || 'primary-phone').slice(0, 80),
            String(raw.displayName || raw.display_name || '').slice(0, 200),
            String(raw.bucketName || raw.bucket_name || '').slice(0, 120),
            String(raw.mimeType || raw.mime_type || 'image/jpeg').slice(0, 60),
            takenAt,
            dateYmd,
            lat,
            lng,
            placeLabel.slice(0, 200),
            intOrNull(raw.width),
            intOrNull(raw.height),
            intOrNull(raw.sizeBytes ?? raw.size_bytes),
            now
        );
        const row = fetchRow.get(mediaId);
        syncPhotoFtsRow(db, row);
        upserted++;
    }
    return { ok: true, upserted, newlyAdded };
}

function savePhotoOcrResult(mediaId, {
    ocrText = '',
    summaryText = '',
    tags = [],
    phoneNumbers = [],
    placeLabel = '',
    ocrStatus = 'indexed',
    ocrModel = '',
    metadata = null,
} = {}) {
    const db = ensureDb();
    const id = String(mediaId || '').trim();
    if (!id) throw new Error('missing mediaId');
    const existing = db.prepare('SELECT * FROM phone_photo_index WHERE media_id = ?').get(id);
    if (!existing && metadata) {
        upsertPhonePhotosMetadata([{ ...metadata, mediaId: id }]);
    } else if (!existing) {
        upsertPhonePhotosMetadata([{ mediaId: id }]);
    }
    const now = Date.now();
    const cleanTags = Array.isArray(tags) ? tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 20) : [];
    const cleanPhones = Array.isArray(phoneNumbers) ? phoneNumbers.map((p) => String(p || '').trim()).filter(Boolean).slice(0, 20) : [];
    const status = ['indexed', 'pending', 'skipped', 'failed'].includes(ocrStatus) ? ocrStatus : 'indexed';

    db.prepare(`
        UPDATE phone_photo_index SET
            ocr_text = ?,
            summary_text = ?,
            tags_json = ?,
            phone_numbers_json = ?,
            place_label = CASE WHEN ? != '' THEN ? ELSE place_label END,
            ocr_status = ?,
            ocr_model = ?,
            indexed_at = ?,
            updated_at = ?
        WHERE media_id = ?
    `).run(
        String(ocrText || '').slice(0, 12000),
        String(summaryText || '').slice(0, 1500),
        JSON.stringify(cleanTags),
        JSON.stringify(cleanPhones),
        String(placeLabel || '').slice(0, 200),
        String(placeLabel || '').slice(0, 200),
        status,
        String(ocrModel || '').slice(0, 80),
        now,
        now,
        id
    );
    const updated = db.prepare('SELECT * FROM phone_photo_index WHERE media_id = ?').get(id);
    syncPhotoFtsRow(db, updated);
    return formatPhotoRow(updated);
}

function searchIndexedPhotos({
    query = '',
    dateFrom = '',
    dateTo = '',
    bucket = '',
    hasPhone = false,
    lat = null,
    lng = null,
    radiusKm = null,
    limit = 25,
} = {}) {
    const db = ensureDb();
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 25));
    const q = String(query || '').trim();
    const where = [];
    const params = [];

    if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
        where.push('p.date_ymd >= ?');
        params.push(dateFrom);
    }
    if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
        where.push('p.date_ymd <= ?');
        params.push(dateTo);
    }
    if (bucket) {
        where.push('LOWER(p.bucket_name) LIKE ?');
        params.push(`%${String(bucket).toLowerCase()}%`);
    }
    if (hasPhone) {
        where.push("p.phone_numbers_json != '[]' AND p.phone_numbers_json != ''");
    }

    let rows = [];
    if (q) {
        // 1) Try FTS5 token search first
        const tokens = q.split(/\s+/).map((t) => t.replace(/["'*^(){}[\]:]/g, '').trim()).filter(Boolean);
        let ftsIds = [];
        if (tokens.length > 0) {
            try {
                const ftsQuery = tokens.map((t) => `"${t}"*`).join(' OR ');
                const ftsRows = db.prepare('SELECT media_id FROM phone_photo_fts WHERE phone_photo_fts MATCH ? LIMIT 200').all(ftsQuery);
                ftsIds = ftsRows.map((r) => r.media_id);
            } catch (_) {}
        }
        // 2) Hybrid LIKE search for unsegmented Thai phrases & phone digits
        const likeClauses = [];
        const likeParams = [];
        const searchTerms = tokens.length > 0 ? tokens.slice(0, 6) : [q];
        for (const term of searchTerms) {
            const pat = `%${term}%`;
            likeClauses.push('(p.ocr_text LIKE ? OR p.summary_text LIKE ? OR p.tags_json LIKE ? OR p.phone_numbers_json LIKE ? OR p.place_label LIKE ? OR p.display_name LIKE ? OR p.bucket_name LIKE ?)');
            likeParams.push(pat, pat, pat, pat, pat, pat, pat);
        }
        const combinedCond = ftsIds.length > 0
            ? `(p.media_id IN (${ftsIds.map(() => '?').join(',')}) OR (${likeClauses.join(' OR ')}))`
            : `(${likeClauses.join(' OR ')})`;
        const allWhere = [...where, combinedCond];
        const allParams = [...params, ...ftsIds, ...likeParams];
        rows = db.prepare(`
            SELECT p.* FROM phone_photo_index p
            WHERE ${allWhere.join(' AND ')}
            ORDER BY p.taken_at DESC
            LIMIT ?
        `).all(...allParams, safeLimit * 3);

        // Score relevance so multi-token & exact matches float to top
        const qLower = q.toLowerCase();
        const scored = rows.map((r) => {
            const hay = `${r.summary_text} ${r.ocr_text} ${r.tags_json} ${r.phone_numbers_json} ${r.place_label} ${r.display_name}`.toLowerCase();
            let score = 0;
            if (hay.includes(qLower)) score += 10;
            for (const t of searchTerms) {
                if (hay.includes(t.toLowerCase())) score += 3;
            }
            if (r.ocr_status === 'indexed') score += 2;
            if (r.phone_numbers_json && r.phone_numbers_json !== '[]') score += 1;
            return { r, score };
        });
        scored.sort((a, b) => (b.score - a.score) || ((b.r.taken_at || 0) - (a.r.taken_at || 0)));
        rows = scored.map((x) => x.r);
    } else {
        const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
        rows = db.prepare(`
            SELECT p.* FROM phone_photo_index p
            ${whereSql}
            ORDER BY p.taken_at DESC
            LIMIT ?
        `).all(...params, safeLimit * 2);
    }

    const latN = numOrNull(lat);
    const lngN = numOrNull(lng);
    const radM = numOrNull(radiusKm) ? Number(radiusKm) * 1000 : null;
    if (latN != null && lngN != null && radM != null) {
        rows = rows.filter((r) => r.lat != null && r.lng != null && haversineMeters(latN, lngN, r.lat, r.lng) <= radM);
    }

    return rows.slice(0, safeLimit).map(formatPhotoRow);
}

function getPendingOcrPhotos({ limit = 15, buckets = [] } = {}) {
    const db = ensureDb();
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 15));
    if (Array.isArray(buckets) && buckets.length > 0) {
        const placeholders = buckets.map(() => '?').join(',');
        return db.prepare(`
            SELECT * FROM phone_photo_index
            WHERE ocr_status = 'pending' AND bucket_name IN (${placeholders})
            ORDER BY taken_at DESC LIMIT ?
        `).all(...buckets, safeLimit).map(formatPhotoRow);
    }
    return db.prepare(`
        SELECT * FROM phone_photo_index
        WHERE ocr_status = 'pending'
        ORDER BY taken_at DESC LIMIT ?
    `).all(safeLimit).map(formatPhotoRow);
}

function getPhotoIndexStats() {
    const db = ensureDb();
    const total = db.prepare('SELECT COUNT(*) as c FROM phone_photo_index').get().c;
    const indexed = db.prepare("SELECT COUNT(*) as c FROM phone_photo_index WHERE ocr_status = 'indexed'").get().c;
    const pending = db.prepare("SELECT COUNT(*) as c FROM phone_photo_index WHERE ocr_status = 'pending'").get().c;
    const failed = db.prepare("SELECT COUNT(*) as c FROM phone_photo_index WHERE ocr_status = 'failed'").get().c;
    const withPhones = db.prepare("SELECT COUNT(*) as c FROM phone_photo_index WHERE phone_numbers_json != '[]' AND phone_numbers_json != ''").get().c;
    const latestRow = db.prepare('SELECT MAX(taken_at) as latestTaken, MAX(indexed_at) as latestIndexed FROM phone_photo_index').get();
    const buckets = db.prepare(`
        SELECT bucket_name as bucket, COUNT(*) as total,
               SUM(CASE WHEN ocr_status = 'indexed' THEN 1 ELSE 0 END) as indexed
        FROM phone_photo_index
        GROUP BY bucket_name
        ORDER BY total DESC
        LIMIT 25
    `).all();
    return {
        total,
        indexed,
        pending,
        failed,
        withPhones,
        latestTakenAt: latestRow ? latestRow.latestTaken : null,
        latestIndexedAt: latestRow ? latestRow.latestIndexed : null,
        buckets,
    };
}

// ── Phone Access Audit Log ───────────────────────────────────────────────────
function logPhoneAccess({
    source = 'photos',
    action = 'search',
    query = {},
    resultCount = 0,
    caller = 'ai',
    status = 'ok',
    durationMs = 0,
} = {}) {
    try {
        const db = ensureDb();
        db.prepare(`
            INSERT INTO phone_access_audit (ts, source, action, query_json, result_count, caller, status, duration_ms)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            Date.now(),
            String(source || 'photos').slice(0, 40),
            String(action || 'search').slice(0, 60),
            safeJson(query, '{}').slice(0, 1000),
            intOrNull(resultCount) || 0,
            String(caller || 'ai').slice(0, 40),
            String(status || 'ok').slice(0, 40),
            intOrNull(durationMs) || 0
        );
    } catch (_) {}
}

function listPhoneAccessAudit({ limit = 40 } = {}) {
    const db = ensureDb();
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 40));
    return db.prepare('SELECT * FROM phone_access_audit ORDER BY ts DESC LIMIT ?').all(safeLimit).map((r) => ({
        id: r.id,
        ts: r.ts,
        source: r.source,
        action: r.action,
        query: parseJsonSafe(r.query_json, {}),
        resultCount: r.result_count,
        caller: r.caller,
        status: r.status,
        durationMs: r.duration_ms,
    }));
}

module.exports = {
    DB_PATH,
    ensureDb,
    haversineMeters,
    calculateBearingDeg,
    normalizeBearingDeg,
    bearingToCardinal,
    calculateHaversineSpeed,
    getRealtimeGpsSpeed,
    findHeadingTargets,
    findRoadTargets,
    enrichLocationContext,
    extractGeoDetails,
    formatRoadName,
    getProfile,
    updateProfile,
    listDevices,
    upsertDevice,
    recordTelemetry,
    recordLocationFixes,
    loadThaiPlaces,
    getCachedGeocode,
    getTelemetryHistory,
    getLatestTelemetry,
    ingestHealthBatch,
    queryHealthSamples,
    computeDailyActivityMap,
    buildOverview,
    getTravelLog,
    reverseGeocode,
    listSavedPlaces,
    upsertSavedPlace,
    deleteSavedPlace,
    matchSavedPlace,
    upsertPhonePhotosMetadata,
    savePhotoOcrResult,
    searchIndexedPhotos,
    getPendingOcrPhotos,
    getPhotoIndexStats,
    logPhoneAccess,
    listPhoneAccessAudit,
};
