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
    const a = Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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
    return {
        ok: true,
        cached: true,
        gridKey: row.grid_key,
        label: row.label,
        address: parseJsonSafe(row.address_json, {}),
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
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(la.toFixed(6))}&lon=${encodeURIComponent(ln.toFixed(6))}&zoom=16&addressdetails=1&accept-language=th,en`;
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
        return { ok: true, cached: false, gridKey: geoGridKey(la, ln), label, address: addr };
    } catch (err) {
        return { ok: false, error: err.message, label: '' };
    }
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
        if (pt.speed_kmh != null && pt.speed_kmh > maxSpeedKmh && pt.speed_kmh < 350) {
            maxSpeedKmh = pt.speed_kmh;
        }
        const accurateEnough = pt.accuracy_m == null || pt.accuracy_m <= 1500;
        if (lastValidPt && accurateEnough) {
            const dist = haversineMeters(lastValidPt.lat, lastValidPt.lng, pt.lat, pt.lng);
            const dtSec = Math.max(1, (pt.ts - lastValidPt.ts) / 1000);
            const impliedKmh = (dist / dtSec) * 3.6;
            // Filter GPS jitter (< 25m) and impossible teleports (> 350 km/h unless huge gap like flight)
            if (dist >= 25 && (impliedKmh <= 350 || dist > 50000)) {
                totalDistanceM += dist;
                if (impliedKmh > maxSpeedKmh && impliedKmh <= 300 && dtSec >= 5) {
                    maxSpeedKmh = Math.round(impliedKmh * 10) / 10;
                }
            }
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
            placeName: geo ? geo.label : '',
            isCurrent: dateKey === todayKey && idx === stops.length - 1,
        };
    });

    const totalMovingMin = segments.reduce((acc, seg) => acc + (seg.durationMin || 0), 0);
    const latestOverall = getLatestTelemetry();

    return {
        ok: true,
        date: dateKey,
        isToday: dateKey === todayKey,
        availableDates,
        points,
        stops: formattedStops,
        segments,
        summary: {
            totalDistanceKm: Math.round((totalDistanceM / 1000) * 100) / 100,
            totalStops: formattedStops.length,
            totalMovingMin,
            totalPoints: points.length,
            maxSpeedKmh: Math.round(maxSpeedKmh * 10) / 10,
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
        numOrNull(payload.lat),
        numOrNull(payload.lng),
        numOrNull(payload.accuracyM ?? payload.accuracy_m),
        numOrNull(payload.altitudeM ?? payload.altitude_m),
        numOrNull(payload.speedMps ?? payload.speed_mps),
        numOrNull(payload.bearing),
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

    return { ok: true, id: Number(info.lastInsertRowid), ts: now };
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
        latestGps = db.prepare('SELECT ts, lat, lng, accuracy_m, altitude_m, speed_mps, location_provider FROM phone_telemetry WHERE lat IS NOT NULL AND lng IS NOT NULL ORDER BY ts DESC LIMIT 1').get() || null;
    }
    return {
        ...r,
        is_charging: Boolean(r.is_charging),
        screen_on: r.screen_on === null ? null : Boolean(r.screen_on),
        connected_bt: parseJsonSafe(r.connected_bt_json, []),
        extra: parseJsonSafe(r.extra_json, {}),
        latest_gps: latestGps ? {
            ts: latestGps.ts,
            lat: latestGps.lat,
            lng: latestGps.lng,
            accuracy_m: latestGps.accuracy_m,
            altitude_m: latestGps.altitude_m,
            speed_mps: latestGps.speed_mps,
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
        for (const s of samples.slice(0, 5000)) {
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

function buildOverview() {
    const db = ensureDb();
    const now = Date.now();
    const startOfToday = dayStartMs(now);
    const startOf7Days = startOfToday - 6 * 86400 * 1000;
    const sleepLookback = now - 36 * 3600 * 1000;

    const profile = getProfile();
    const devices = listDevices();
    const latestTelemetry = getLatestTelemetry();

    // Today's totals (use COALESCE(end_ts, ts) so intervals spanning midnight count properly)
    const sumMetricToday = (metric) => {
        const row = db.prepare('SELECT SUM(value) as total, COUNT(*) as cnt FROM health_samples WHERE metric = ? AND COALESCE(end_ts, ts) >= ?').get(metric, startOfToday);
        return { total: row && row.total ? Math.round(row.total * 10) / 10 : 0, count: row ? row.cnt : 0 };
    };

    const stepsToday = sumMetricToday('steps');
    const activeCalToday = sumMetricToday('active_calories');
    const totalCalToday = sumMetricToday('total_calories');
    const distanceToday = sumMetricToday('distance_m');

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
        daysMap[key] = { date: key, steps: 0, sleep_min: 0, hr_sum: 0, hr_cnt: 0, calories: 0 };
    }
    const trendRows = db.prepare(`
        SELECT metric, ts, end_ts, value FROM health_samples
        WHERE ts >= ? AND metric IN ('steps', 'sleep_session', 'heart_rate', 'active_calories')
    `).all(startOf7Days - 12 * 3600 * 1000);

    for (const r of trendRows) {
        const refTs = (r.metric === 'sleep_session' && r.end_ts) ? r.end_ts : r.ts;
        const k = dateKeyBangkok(refTs);
        const bucket = daysMap[k];
        if (!bucket) continue;
        if (r.metric === 'steps') bucket.steps += Number(r.value || 0);
        else if (r.metric === 'sleep_session') bucket.sleep_min += Number(r.value || 0);
        else if (r.metric === 'heart_rate') { bucket.hr_sum += Number(r.value || 0); bucket.hr_cnt += 1; }
        else if (r.metric === 'active_calories') bucket.calories += Number(r.value || 0);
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
        lastHealthSyncAt: db.prepare('SELECT MAX(ingested_at) as m FROM health_samples').get().m || null,
    };

    return {
        ok: true,
        generatedAt: now,
        dbPath: DB_PATH,
        counts,
        profile,
        devices,
        latestTelemetry,
        gpsTrail,
        today: {
            steps: Math.round(stepsToday.total),
            stepGoal: profile ? profile.daily_step_goal : 8000,
            activeCalories: Math.round(activeCalToday.total),
            totalCalories: Math.round(totalCalToday.total),
            distanceMeters: Math.round(distanceToday.total),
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

module.exports = {
    DB_PATH,
    ensureDb,
    getProfile,
    updateProfile,
    listDevices,
    upsertDevice,
    recordTelemetry,
    getTelemetryHistory,
    getLatestTelemetry,
    ingestHealthBatch,
    queryHealthSamples,
    buildOverview,
    getTravelLog,
    reverseGeocode,
};
