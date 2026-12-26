'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ALLOWED_TRANSITIONS = new Set(['enter', 'exit', 'dwell']);
// Same place + same transition inside this window = GPS jitter / geofence re-registration, not a real trip.
const GEOFENCE_DEDUPE_MS = 10 * 60 * 1000;
const MAX_GEOFENCE_EVENTS = 2000;
const MAX_GEOFENCE_RULES = 200;
const MAX_NOTIFICATIONS = 1000;
const MAX_NOTIF_FIELD_LEN = 500;
const MAX_SHARE_TOTAL_BYTES = 15 * 1024 * 1024;
const SHARE_ID_RE = /^[a-z0-9-]{4,40}$/;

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

function createMobileContextManager({ dataDir, listPlaces, fetchImpl } = {}) {
    const dir = dataDir || process.env.MOBILE_CONTEXT_DIR || path.join(__dirname, 'data', 'mobile-context');
    const shareRoot = path.join(dir, 'share');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(shareRoot, { recursive: true });

    const eventsPath = path.join(dir, 'geofence-events.jsonl');
    const rulesPath = path.join(dir, 'geofence-rules.json');
    const notifsPath = path.join(dir, 'phone-notifications.jsonl');
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);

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

        const entry = { placeId, placeName, transition, lat, lng, ts };
        const events = readJsonl(eventsPath);
        const repeat = events.some((e) => e && e.placeId === placeId && e.transition === transition
            && Math.abs(ts - Number(e.ts || 0)) < GEOFENCE_DEDUPE_MS);
        if (repeat) return { ok: true, spoken: null, suppressed: true };
        events.push(entry);
        const trimmed = events.length > MAX_GEOFENCE_EVENTS
            ? events.slice(events.length - MAX_GEOFENCE_EVENTS)
            : events;
        writeJsonl(eventsPath, trimmed);

        const rules = getGeofenceRules();
        const matched = rules.filter((r) => {
            if (!r || typeof r !== 'object') return false;
            const pidMatch = !r.placeId || r.placeId === '*' || r.placeId === placeId;
            const trMatch = !r.transition || r.transition === '*' || String(r.transition).toLowerCase() === transition;
            return pidMatch && trMatch;
        });

        let spoken = null;
        for (const r of matched) {
            if (!spoken && r.message) spoken = String(r.message);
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

        if (!spoken) {
            if (transition === 'enter') spoken = `ถึง${placeName}แล้วครับ`;
            else if (transition === 'exit') spoken = `ออกจาก${placeName}แล้วครับ`;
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
        recordGeofenceEvent,
        getGeofenceRules,
        setGeofenceRules,
        ingestPhoneNotifications,
        listPhoneNotifications,
        saveShare,
        getShare,
    };
}

module.exports = { createMobileContextManager };
