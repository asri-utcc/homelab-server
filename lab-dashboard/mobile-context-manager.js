'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ALLOWED_TRANSITIONS = new Set(['enter', 'exit', 'dwell']);
// Same place + same transition inside this window = GPS jitter / boundary bounce, not a real trip.
const GEOFENCE_DEDUPE_MS = 10 * 60 * 1000;
// Two overlapping saved places (e.g. home & work pinned at the same spot) firing within this window only speak once.
const OVERLAP_WINDOW_MS = 25 * 1000;
const OVERLAP_DISTANCE_M = 120;
// Without telemetry proof of leaving, a duplicate same-state transition (enter->enter) is suppressed up to this long
// (covers app reopen, FGS restart, phone reboot while still at home).
const SAME_STATE_SUPPRESS_MS = 24 * 60 * 60 * 1000;
const MAX_GEOFENCE_EVENTS = 2000;
const MAX_GEOFENCE_RULES = 200;
const MAX_NOTIFICATIONS = 1000;
const MAX_NOTIF_FIELD_LEN = 500;
const MAX_SHARE_TOTAL_BYTES = 15 * 1024 * 1024;
const SHARE_ID_RE = /^[a-z0-9-]{4,40}$/;

function haversineM(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.min(1, Math.max(0,
        Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2));
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function readJsonl(filePath) {
    try {
        if (!fs.existsSync(filePath)) return [];
        const raw = fs.readFileSync(filePath, 'utf8');
        if (!raw.trim()) return [];
        const lines = raw.split(/\r?\n/);
        const out = [];
        for (const line of lines) {
            if (!line.trim()) continue;
            try { out.push(JSON.parse(line)); } catch (_) {}
        }
        return out;
    } catch (_) {
        return [];
    }
}

function writeJsonl(filePath, rows) {
    const text = rows.length ? rows.map((r) => JSON.stringify(r)).join('\n') + '\n' : '';
    fs.writeFileSync(filePath, text, 'utf8');
}

function sanitizeFilename(name, fallback = 'file.bin') {
    const base = path.basename(String(name || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
    const trimmed = base.replace(/^\.+/, '').slice(0, 80);
    return trimmed || fallback;
}

function extFromMime(mime) {
    const m = String(mime || '').toLowerCase();
    if (m.includes('png')) return '.png';
    if (m.includes('webp')) return '.webp';
    if (m.includes('gif')) return '.gif';
    if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
    return '.bin';
}

function formatDefaultSpoken(placeName, transition, persona = null) {
    const pid = persona && persona.id ? String(persona.id) : 'wahid';
    const rawName = String(placeName || 'สถานที่').trim() || 'สถานที่';
    if (pid === 'aiteng') {
        const clean = rawName.replace(/ของนายท่าน$/u, '').replace(/นายท่าน$/u, '').trim() || rawName;
        if (transition === 'enter') return `ถึง${clean}แล้วโว้ย`;
        if (transition === 'exit') return `ออกจาก${clean}แล้วนะมึง ขับดีๆ ล่ะ`;
        return null;
    }
    if (transition === 'enter') return `ถึง${rawName}แล้วครับ`;
    if (transition === 'exit') return `ออกจาก${rawName}แล้วครับ`;
    return null;
}

function createMobileContextManager({
    dataDir,
    listPlaces,
    fetchImpl,
    getPersona,
    hasLeftPlaceSince,
} = {}) {
    const dir = dataDir || process.env.MOBILE_CONTEXT_DIR || path.join(__dirname, 'data', 'mobile-context');
    const shareRoot = path.join(dir, 'share');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(shareRoot, { recursive: true });

    const eventsPath = path.join(dir, 'geofence-events.jsonl');
    const rulesPath = path.join(dir, 'geofence-rules.json');
    const notifsPath = path.join(dir, 'phone-notifications.jsonl');
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);

    function activePersona() {
        if (typeof getPersona === 'function') {
            try { return getPersona() || null; } catch (_) { return null; }
        }
        return null;
    }

    function listGeofencePlaces() {
        const raw = typeof listPlaces === 'function' ? (listPlaces() || []) : [];
        if (!Array.isArray(raw)) return [];
        return raw
            .map((p) => {
                if (!p || p.lat == null || p.lng == null || p.lat === '' || p.lng === '') return null;
                const lat = Number(p.lat);
                const lng = Number(p.lng);
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
                const radiusRaw = Number(p.radius_m ?? p.radiusM ?? 150);
                const radius_m = Number.isFinite(radiusRaw) && radiusRaw > 0 ? Math.round(radiusRaw) : 150;
                return {
                    id: String(p.id || ''),
                    name: String(p.name || ''),
                    lat,
                    lng,
                    radius_m,
                };
            })
            .filter(Boolean);
    }

    function detectOverlappingPlaces() {
        const places = listGeofencePlaces();
        const overlaps = [];
        for (let i = 0; i < places.length; i += 1) {
            for (let j = i + 1; j < places.length; j += 1) {
                const a = places[i];
                const b = places[j];
                const distM = Math.round(haversineM(a.lat, a.lng, b.lat, b.lng));
                const combinedR = Math.max(a.radius_m, b.radius_m, OVERLAP_DISTANCE_M);
                if (distM < combinedR) {
                    overlaps.push({
                        a: { id: a.id, name: a.name, lat: a.lat, lng: a.lng, radius_m: a.radius_m },
                        b: { id: b.id, name: b.name, lat: b.lat, lng: b.lng, radius_m: b.radius_m },
                        distanceM: distM,
                        severity: distM <= 40 ? 'duplicate' : 'overlap',
                    });
                }
            }
        }
        return overlaps;
    }

    function getGeofenceRules() {
        try {
            if (!fs.existsSync(rulesPath)) return [];
            const parsed = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function setGeofenceRules(arr) {
        if (!Array.isArray(arr)) {
            throw new Error('rules must be an array');
        }
        if (arr.length > MAX_GEOFENCE_RULES) {
            throw new Error(`rules must not exceed ${MAX_GEOFENCE_RULES} items`);
        }
        fs.writeFileSync(rulesPath, JSON.stringify(arr, null, 2), 'utf8');
        return { ok: true, rules: arr };
    }

    function setPlaceMute(placeId, muted = true) {
        const pid = String(placeId || '').trim();
        if (!pid) throw new Error('placeId is required');
        const rules = getGeofenceRules().filter((r) => !(r && r.placeId === pid && r.action === 'mute'));
        if (muted) {
            rules.push({ placeId: pid, transition: '*', action: 'mute' });
        }
        setGeofenceRules(rules);
        return { ok: true, placeId: pid, muted: !!muted, rules };
    }

    function listGeofenceEvents({ limit = 50 } = {}) {
        const lim = Math.max(1, Math.min(MAX_GEOFENCE_EVENTS, Number(limit) || 50));
        const rows = readJsonl(eventsPath);
        return { ok: true, events: rows.slice(-lim).reverse(), total: rows.length };
    }

    function getGeofenceState() {
        const rows = readJsonl(eventsPath);
        const byPlace = {};
        for (const e of rows) {
            if (!e || !e.placeId) continue;
            byPlace[e.placeId] = {
                placeId: e.placeId,
                placeName: e.placeName || e.placeId,
                transition: e.transition,
                ts: e.ts,
                suppressed: !!e.suppressed,
                reason: e.reason || null,
            };
        }
        const rules = getGeofenceRules();
        const mutedPlaceIds = rules
            .filter((r) => r && r.action === 'mute' && r.placeId)
            .map((r) => r.placeId);
        return {
            ok: true,
            states: byPlace,
            mutedPlaceIds,
            overlaps: detectOverlappingPlaces(),
            recentEvents: rows.slice(-20).reverse(),
        };
    }

    async function recordGeofenceEvent(ev = {}) {
        const transition = String(ev.transition || '').toLowerCase();
        if (!ALLOWED_TRANSITIONS.has(transition)) {
            return { ok: false, error: 'invalid transition' };
        }
        const placeId = String(ev.placeId || '').trim();
        const placeName = String(ev.placeName || placeId || 'สถานที่').trim();
        const lat = Number.isFinite(Number(ev.lat)) ? Number(ev.lat) : null;
        const lng = Number.isFinite(Number(ev.lng)) ? Number(ev.lng) : null;
        const ts = Number.isFinite(Number(ev.ts)) ? Number(ev.ts) : Date.now();

        const places = listGeofencePlaces();
        const placeById = new Map(places.map((p) => [p.id, p]));
        const curPlace = placeById.get(placeId) || null;
        const events = readJsonl(eventsPath);

        // 1) Cooldown: exact same place + same transition inside 10 min (even if a quick exit/enter flickered)
        const recentSame = events.some((e) => e && e.placeId === placeId && e.transition === transition
            && !e.suppressed && Math.abs(ts - Number(e.ts || 0)) < GEOFENCE_DEDUPE_MS);
        if (recentSame) {
            return { ok: true, spoken: null, suppressed: true, reason: 'cooldown_10m' };
        }

        // 2) Stateful transition guard: if the last non-suppressed event for this place is ALREADY the same
        //    transition (e.g. enter -> enter without exit because the app reopened or service restarted),
        //    suppress unless GPS telemetry proves the phone genuinely left the geofence in between.
        let lastForPlace = null;
        for (let i = events.length - 1; i >= 0; i -= 1) {
            const e = events[i];
            if (e && e.placeId === placeId && (e.transition === 'enter' || e.transition === 'exit')) {
                lastForPlace = e;
                break;
            }
        }
        if (lastForPlace && lastForPlace.transition === transition && (transition === 'enter' || transition === 'exit')) {
            const elapsed = ts - Number(lastForPlace.ts || 0);
            let verifiedMoved = false;
            if (transition === 'enter' && elapsed >= GEOFENCE_DEDUPE_MS && typeof hasLeftPlaceSince === 'function' && curPlace) {
                try {
                    verifiedMoved = !!hasLeftPlaceSince(curPlace, Number(lastForPlace.ts || 0), ts);
                } catch (_) {
                    verifiedMoved = false;
                }
            }
            if (!verifiedMoved && elapsed < SAME_STATE_SUPPRESS_MS) {
                return { ok: true, spoken: null, suppressed: true, reason: 'already_in_state' };
            }
        }

        // 3) Overlapping-place guard: if another saved place within 120 m just fired the same transition
        //    within 25 s (e.g. Home & Work pinned at the same spot), record it as suppressed so TTS does not double-speak.
        let overlapWith = null;
        const curLat = curPlace ? curPlace.lat : lat;
        const curLng = curPlace ? curPlace.lng : lng;
        if (curLat != null && curLng != null) {
            for (let i = events.length - 1; i >= 0; i -= 1) {
                const e = events[i];
                if (!e || e.suppressed) continue;
                const dt = Math.abs(ts - Number(e.ts || 0));
                if (dt > OVERLAP_WINDOW_MS) {
                    if (ts - Number(e.ts || 0) > OVERLAP_WINDOW_MS) break;
                    continue;
                }
                if (e.placeId === placeId || e.transition !== transition) continue;
                const otherPlace = placeById.get(e.placeId) || null;
                const oLat = otherPlace ? otherPlace.lat : (Number.isFinite(Number(e.lat)) ? Number(e.lat) : null);
                const oLng = otherPlace ? otherPlace.lng : (Number.isFinite(Number(e.lng)) ? Number(e.lng) : null);
                if (oLat != null && oLng != null && haversineM(curLat, curLng, oLat, oLng) <= OVERLAP_DISTANCE_M) {
                    overlapWith = e.placeName || e.placeId;
                    break;
                }
            }
        }

        const rules = getGeofenceRules();
        const matched = rules.filter((r) => {
            if (!r || typeof r !== 'object') return false;
            const pidMatch = !r.placeId || r.placeId === '*' || r.placeId === placeId;
            const trMatch = !r.transition || r.transition === '*' || String(r.transition).toLowerCase() === transition;
            return pidMatch && trMatch;
        });

        const mutedByRule = matched.some((r) => r.action === 'mute' || r.silent === true);

        const entry = {
            placeId,
            placeName,
            transition,
            lat,
            lng,
            ts,
            ...(overlapWith ? { suppressed: true, reason: 'overlap_place', overlapWith } : {}),
            ...(!overlapWith && mutedByRule ? { suppressed: true, reason: 'muted_by_rule' } : {}),
        };
        events.push(entry);
        const trimmed = events.length > MAX_GEOFENCE_EVENTS
            ? events.slice(events.length - MAX_GEOFENCE_EVENTS)
            : events;
        writeJsonl(eventsPath, trimmed);

        if (overlapWith) {
            return { ok: true, spoken: null, suppressed: true, reason: 'overlap_place', overlapWith };
        }

        let spoken = null;
        for (const r of matched) {
            if (!spoken && r.message && !mutedByRule) spoken = String(r.message);
            if (r.action === 'webhook' && typeof r.url === 'string' && /^https?:\/\//i.test(r.url) && doFetch) {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 3000);
                try {
                    await doFetch(r.url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(entry),
                        signal: ctrl.signal,
                    });
                } catch (_) {
                    // swallow webhook errors
                } finally {
                    clearTimeout(timer);
                }
            }
        }

        if (mutedByRule) {
            return { ok: true, spoken: null, suppressed: true, reason: 'muted_by_rule' };
        }

        if (!spoken) {
            spoken = formatDefaultSpoken(placeName, transition, activePersona());
        }

        return { ok: true, spoken };
    }

    function ingestPhoneNotifications({ items } = {}) {
        const list = Array.isArray(items) ? items : [];
        const existing = readJsonl(notifsPath);
        const seen = new Set(existing.map((r) => `${r.key || ''}\0${r.ts || 0}`));
        let added = 0;

        for (const raw of list) {
            if (!raw || typeof raw !== 'object') continue;
            const key = String(raw.key || '');
            const ts = Number.isFinite(Number(raw.ts)) ? Number(raw.ts) : Date.now();
            const dedupeKey = `${key}\0${ts}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            existing.push({
                key,
                pkg: String(raw.pkg || ''),
                app: String(raw.app || ''),
                title: String(raw.title || '').slice(0, MAX_NOTIF_FIELD_LEN),
                text: String(raw.text || '').slice(0, MAX_NOTIF_FIELD_LEN),
                ts,
            });
            added += 1;
        }

        const trimmed = existing.length > MAX_NOTIFICATIONS
            ? existing.slice(existing.length - MAX_NOTIFICATIONS)
            : existing;
        writeJsonl(notifsPath, trimmed);
        return { ok: true, added, total: trimmed.length };
    }

    function listPhoneNotifications({ limit = 50, since = 0 } = {}) {
        const lim = Math.max(1, Math.min(MAX_NOTIFICATIONS, Number(limit) || 50));
        const sinceTs = Number(since) || 0;
        const rows = readJsonl(notifsPath).filter((r) => Number(r.ts || 0) >= sinceTs);
        const sliced = rows.slice(-lim).reverse();
        return { ok: true, items: sliced, total: rows.length };
    }

    function saveShare({ text = '', images = [] } = {}) {
        const textStr = String(text || '');
        const imgs = Array.isArray(images) ? images : [];
        let totalBytes = Buffer.byteLength(textStr, 'utf8');
        const prepared = [];

        for (let i = 0; i < imgs.length; i += 1) {
            const img = imgs[i];
            if (!img || typeof img !== 'object') continue;
            const b64 = String(img.b64 || '');
            if (!b64) continue;
            const buf = Buffer.from(b64, 'base64');
            totalBytes += buf.length;
            if (totalBytes > MAX_SHARE_TOTAL_BYTES) {
                return { ok: false, error: 'share payload exceeds 15MB limit' };
            }
            const rawName = img.name || `image_${i + 1}${extFromMime(img.mime)}`;
            const safeName = `${i + 1}_${sanitizeFilename(rawName, `image_${i + 1}${extFromMime(img.mime)}`)}`;
            prepared.push({ name: safeName, buf });
        }

        if (totalBytes > MAX_SHARE_TOTAL_BYTES) {
            return { ok: false, error: 'share payload exceeds 15MB limit' };
        }

        const id = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
        const itemDir = path.join(shareRoot, id);
        fs.mkdirSync(itemDir, { recursive: true });

        const files = [];
        if (textStr) {
            const textPath = path.join(itemDir, 'text.txt');
            fs.writeFileSync(textPath, textStr, 'utf8');
            files.push(textPath);
        }
        for (const p of prepared) {
            const filePath = path.join(itemDir, p.name);
            fs.writeFileSync(filePath, p.buf);
            files.push(filePath);
        }

        return { ok: true, id, files };
    }

    function getShare(id) {
        const sid = String(id || '');
        if (!SHARE_ID_RE.test(sid)) {
            return { ok: false, error: 'invalid share id' };
        }
        const itemDir = path.join(shareRoot, sid);
        const resolved = path.resolve(itemDir);
        if (!resolved.startsWith(path.resolve(shareRoot) + path.sep)) {
            return { ok: false, error: 'invalid share id' };
        }
        if (!fs.existsSync(resolved)) {
            return { ok: false, error: 'share not found' };
        }
        const entries = fs.readdirSync(resolved).sort();
        let text = '';
        const files = [];
        for (const name of entries) {
            const full = path.join(resolved, name);
            if (name === 'text.txt') {
                try { text = fs.readFileSync(full, 'utf8'); } catch (_) {}
            } else {
                files.push(full);
            }
        }
        return { ok: true, id: sid, text, files };
    }

    return {
        listGeofencePlaces,
        detectOverlappingPlaces,
        recordGeofenceEvent,
        getGeofenceRules,
        setGeofenceRules,
        setPlaceMute,
        listGeofenceEvents,
        getGeofenceState,
        ingestPhoneNotifications,
        listPhoneNotifications,
        saveShare,
        getShare,
    };
}

module.exports = { createMobileContextManager, formatDefaultSpoken };
