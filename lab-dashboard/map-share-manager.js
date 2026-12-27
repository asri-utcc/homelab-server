'use strict';

/**
 * map-share-manager.js
 * -----------------------------------------------------------------------------
 * ลิงก์แชร์ตำแหน่งชั่วคราว (หมดอายุเอง) สำหรับส่งให้คนในครอบครัวดูตำแหน่งสดของนายท่าน
 *
 *   - ตาราง map_share_links (token สุ่ม 144-bit, หมดอายุ, ยกเลิกได้, นับยอดเปิด)
 *   - Public server แยกต่างหาก (127.0.0.1:MAP_SHARE_PORT) ที่รู้จักแค่ /share/<token>
 *     → ไม่มีเส้นทางใดเข้าถึง API/หน้าอื่นของ lab-dashboard ได้เลย
 *   - Tailscale Funnel พอร์ต 10000 → public server  (แยกจาก dashboard :443 และ AI Gateway :8443)
 *     เปิด funnel เฉพาะตอนมีลิงก์ที่ยังไม่หมดอายุ และปิดเองเมื่อไม่มีลิงก์เหลือ
 *   - ผู้ดูเห็นแค่ตำแหน่งล่าสุด (+ เส้นทางย้อนหลังสั้นๆ ถ้าเปิด) ชื่อพื้นที่ระดับตำบล/เมือง
 *     ไม่เห็นหมุดกล้อง/ด่าน/บ้าน/ทริป/ข้อมูลอื่นใด
 */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const personalDb = require('./personal-db-manager');

const { ensureDb, haversineMeters, calculateBearingDeg, getCachedGeocode, loadThaiPlaces, bearingToCardinal } = personalDb;

const SHARE_PORT = parseInt(process.env.MAP_SHARE_PORT || '8191', 10);
const FUNNEL_PORT = parseInt(process.env.MAP_SHARE_FUNNEL_PORT || '10000', 10);
const PUBLIC_HOST = process.env.MAP_SHARE_HOST || 'homelab.tail285279.ts.net';
const PAGE_FILE = path.join(__dirname, 'share-page.html');
const LEAFLET_DIR = path.join(__dirname, 'public', 'vendor', 'leaflet');
const TOKEN_RE = /^[A-Za-z0-9_-]{20,40}$/;
const MIN_HOURS = 0.25;
const MAX_HOURS = 72;

let tableReady = false;
function db() {
    const d = ensureDb();
    if (!tableReady) {
        d.exec(`
            CREATE TABLE IF NOT EXISTS map_share_links (
                token TEXT PRIMARY KEY,
                label TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL,
                revoked_at INTEGER DEFAULT NULL,
                show_speed INTEGER NOT NULL DEFAULT 1,
                trail_min INTEGER NOT NULL DEFAULT 30,
                views INTEGER NOT NULL DEFAULT 0,
                first_view_at INTEGER NOT NULL DEFAULT 0,
                last_view_at INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_map_share_exp ON map_share_links(expires_at);
        `);
        tableReady = true;
    }
    return d;
}

function round(v, d = 1) { const f = 10 ** d; return Math.round(v * f) / f; }
function shareUrl(token) {
    const port = FUNNEL_PORT === 443 ? '' : `:${FUNNEL_PORT}`;
    return `https://${PUBLIC_HOST}${port}/share/${token}`;
}
function bkkTime(ts) {
    return new Date(ts).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
}

function linkRow(r, nowMs = Date.now()) {
    if (!r) return null;
    const active = !r.revoked_at && r.expires_at > nowMs;
    return {
        token: r.token,
        url: shareUrl(r.token),
        label: r.label,
        created_at: r.created_at,
        expires_at: r.expires_at,
        expires_th: bkkTime(r.expires_at),
        revoked_at: r.revoked_at || null,
        active,
        status: r.revoked_at ? 'revoked' : active ? 'active' : 'expired',
        minutes_left: active ? Math.ceil((r.expires_at - nowMs) / 60000) : 0,
        show_speed: !!r.show_speed,
        trail_min: r.trail_min,
        views: r.views,
        first_view_at: r.first_view_at || null,
        last_view_at: r.last_view_at || null,
    };
}

function parseDuration({ hours = null, minutes = null } = {}) {
    let h = Number(hours);
    if (minutes != null && Number.isFinite(Number(minutes))) h = Number(minutes) / 60;
    if (!Number.isFinite(h) || h <= 0) h = 2;
    return Math.min(MAX_HOURS, Math.max(MIN_HOURS, h));
}

function createLink({ hours = null, minutes = null, label = '', showSpeed = true, trailMin = 30, nowMs = Date.now() } = {}) {
    const h = parseDuration({ hours, minutes });
    const token = crypto.randomBytes(18).toString('base64url');
    const trail = Math.min(180, Math.max(0, Math.round(Number(trailMin) || 0)));
    db().prepare(`INSERT INTO map_share_links (token, label, created_at, expires_at, show_speed, trail_min)
        VALUES (?, ?, ?, ?, ?, ?)`).run(token, String(label || '').trim().slice(0, 60), nowMs, nowMs + Math.round(h * 3600000), showSpeed ? 1 : 0, trail);
    return linkRow(db().prepare('SELECT * FROM map_share_links WHERE token = ?').get(token), nowMs);
}

function getLink(token, nowMs = Date.now()) {
    if (!TOKEN_RE.test(String(token || ''))) return null;
    return linkRow(db().prepare('SELECT * FROM map_share_links WHERE token = ?').get(token), nowMs);
}

function listLinks({ includeInactive = false, limit = 50, nowMs = Date.now() } = {}) {
    const rows = includeInactive
        ? db().prepare('SELECT * FROM map_share_links ORDER BY created_at DESC LIMIT ?').all(Math.min(200, Number(limit) || 50))
        : db().prepare('SELECT * FROM map_share_links WHERE revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC').all(nowMs);
    return rows.map((r) => linkRow(r, nowMs));
}

function activeCount(nowMs = Date.now()) {
    return db().prepare('SELECT COUNT(*) AS n FROM map_share_links WHERE revoked_at IS NULL AND expires_at > ?').get(nowMs).n;
}

function revokeLink(token, nowMs = Date.now()) {
    if (token === 'all') {
        const r = db().prepare('UPDATE map_share_links SET revoked_at = ? WHERE revoked_at IS NULL AND expires_at > ?').run(nowMs, nowMs);
        return { ok: true, revoked: r.changes };
    }
    if (!TOKEN_RE.test(String(token || ''))) throw new Error('token ไม่ถูกต้องครับ');
    const r = db().prepare('UPDATE map_share_links SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL').run(nowMs, token);
    return { ok: true, revoked: r.changes };
}

function extendLink(token, { hours = null, minutes = null, nowMs = Date.now() } = {}) {
    const link = getLink(token, nowMs);
    if (!link) throw new Error('ไม่พบลิงก์ครับ');
    if (link.revoked_at) throw new Error('ลิงก์นี้ถูกยกเลิกแล้วครับ');
    const add = parseDuration({ hours, minutes }) * 3600000;
    const exp = Math.min(Math.max(link.expires_at, nowMs) + add, nowMs + MAX_HOURS * 3600000);
    db().prepare('UPDATE map_share_links SET expires_at = ? WHERE token = ?').run(exp, token);
    return getLink(token, nowMs);
}

function prune(nowMs = Date.now()) {
    // เก็บประวัติไว้ 30 วันแล้วลบทิ้ง
    db().prepare('DELETE FROM map_share_links WHERE expires_at < ? AND (revoked_at IS NULL OR revoked_at < ?)').run(nowMs - 30 * 86400000, nowMs - 30 * 86400000);
}

// พื้นที่แบบหยาบ (ตำบล/อำเภอ/เมือง) — ไม่ใช้ชื่อหมุดส่วนตัว (บ้าน/บ้านญาติ) เพื่อความเป็นส่วนตัว
function areaLabel(lat, lng) {
    const geo = getCachedGeocode(lat, lng);
    if (geo && geo.label) return geo.label;
    let best = null;
    for (const t of loadThaiPlaces()) {
        const d = haversineMeters(lat, lng, t.lat, t.lng);
        if (d <= 30000 && (!best || d < best.d)) best = { name: t.name_th, d };
    }
    if (best) return best.d < 3000 ? best.name : `ใกล้${best.name}`;
    return '';
}

function downsample(points, max) {
    if (points.length <= max) return points;
    const step = (points.length - 1) / (max - 1);
    return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

/** ข้อมูลที่ผู้ถือลิงก์เห็นได้ — null ถ้าลิงก์ไม่ถูกต้อง/หมดอายุ/ถูกยกเลิก */
function publicView(token, { nowMs = Date.now(), countView = false } = {}) {
    const link = getLink(token, nowMs);
    if (!link || !link.active) return { ok: false, status: link ? link.status : 'not_found' };
    if (countView) {
        db().prepare(`UPDATE map_share_links SET views = views + 1, last_view_at = ?,
            first_view_at = CASE WHEN first_view_at = 0 THEN ? ELSE first_view_at END WHERE token = ?`).run(nowMs, nowMs, token);
    }
    const fx = db().prepare(`SELECT ts, lat, lng, accuracy_m, speed_mps, bearing FROM phone_telemetry
        WHERE lat IS NOT NULL AND lng IS NOT NULL ORDER BY ts DESC LIMIT 1`).get();
    const out = {
        ok: true,
        label: link.label,
        expires_at: link.expires_at,
        now: nowMs,
        fix: null,
        trail: [],
    };
    if (!fx) return out;
    const ageSec = Math.max(0, Math.round((nowMs - fx.ts) / 1000));
    let speedKmh = fx.speed_mps != null && fx.speed_mps >= 0 ? fx.speed_mps * 3.6 : null;
    let bearing = fx.bearing != null ? fx.bearing : null;
    if (speedKmh == null || bearing == null) {
        const prev = db().prepare(`SELECT ts, lat, lng FROM phone_telemetry WHERE lat IS NOT NULL AND ts < ? AND ts >= ?
            ORDER BY ts DESC LIMIT 1`).get(fx.ts, fx.ts - 5 * 60000);
        if (prev) {
            const distM = haversineMeters(prev.lat, prev.lng, fx.lat, fx.lng);
            const dt = (fx.ts - prev.ts) / 1000;
            if (speedKmh == null && dt > 0) speedKmh = (distM / dt) * 3.6;
            if (bearing == null && distM >= 15) bearing = calculateBearingDeg(prev.lat, prev.lng, fx.lat, fx.lng);
        }
    }
    if (ageSec > 600) speedKmh = null; // พิกัดเก่า ความเร็วไม่มีความหมาย
    out.fix = {
        lat: round(fx.lat, 5),
        lng: round(fx.lng, 5),
        ts: fx.ts,
        ageSec,
        accuracy_m: fx.accuracy_m != null ? Math.round(fx.accuracy_m) : null,
        moving: speedKmh != null ? speedKmh >= 5 : null,
        speedKmh: link.show_speed && speedKmh != null ? Math.round(speedKmh) : null,
        bearing: link.show_speed && bearing != null ? Math.round(bearing) : null,
        direction_th: link.show_speed && bearing != null && speedKmh != null && speedKmh >= 5 ? bearingToCardinal(bearing).th : null,
        area: areaLabel(fx.lat, fx.lng),
    };
    if (link.trail_min > 0) {
        // เส้นทางย้อนหลังไม่เกินจุดที่สร้างลิงก์ลบ trail_min (ไม่เปิดเผยประวัติเก่ากว่านั้น)
        const since = Math.max(nowMs - link.trail_min * 60000, link.created_at - link.trail_min * 60000);
        const rows = db().prepare(`SELECT lat, lng FROM phone_telemetry WHERE lat IS NOT NULL AND ts >= ?
            AND (accuracy_m IS NULL OR accuracy_m <= 200) ORDER BY ts ASC LIMIT 5000`).all(since);
        out.trail = downsample(rows.map((r) => [round(r.lat, 5), round(r.lng, 5)]), 300);
    }
    return out;
}

// ── Tailscale Funnel (เปิดเฉพาะตอนมีลิงก์ใช้งาน) ─────────────────────────────
function ts(args, timeout = 20000) {
    const run = (cmd, a) => new Promise((resolve) => {
        execFile(cmd, a, { timeout }, (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || (err && err.message) || '') }));
    });
    return run('tailscale', args).then((r) => {
        if (r.ok || !/access denied|permission|operator|root/i.test(r.stderr)) return r;
        return run('sudo', ['-n', 'tailscale', ...args]);
    });
}

const SHARE_PREFIX = '/share';

function isShareProxyTarget(handler) {
    const proxy = String((handler && handler.Proxy) || '');
    return proxy.includes(`127.0.0.1:${SHARE_PORT}`) || proxy.includes(`localhost:${SHARE_PORT}`);
}

async function funnelStatus() {
    const r = await ts(['serve', 'status', '--json']);
    let j = {};
    try { j = JSON.parse(r.stdout || '{}'); } catch (_) { /* empty */ }
    const key = `${PUBLIC_HOST}:${FUNNEL_PORT}`;
    const handlers = (j.Web && j.Web[key] && j.Web[key].Handlers) || {};
    const shareHandler = handlers[SHARE_PREFIX] || (isShareProxyTarget(handlers['/']) ? handlers['/'] : null);
    const hasSharePath = Boolean(handlers[SHARE_PREFIX] && isShareProxyTarget(handlers[SHARE_PREFIX]));
    const hasLegacyRoot = Boolean(handlers['/'] && isShareProxyTarget(handlers['/']));
    const hasOtherHandlers = Object.entries(handlers).some(([p, h]) => !(p === SHARE_PREFIX && isShareProxyTarget(h)) && !(p === '/' && isShareProxyTarget(h)));
    const funnelAllowed = Boolean(j.AllowFunnel && j.AllowFunnel[key]);
    return {
        ok: r.ok,
        served: Boolean(shareHandler),
        public: Boolean(shareHandler && funnelAllowed),
        port: FUNNEL_PORT,
        hasSharePath,
        hasLegacyRoot,
        hasOtherHandlers,
    };
}

async function setFunnel(on) {
    if (process.env.MAP_SHARE_NO_FUNNEL === '1') return { ok: true, skipped: true, public: on };
    if (on) {
        // Mount ONLY /share so co-hosted services on / (e.g. khaidee on :10000) are never overwritten.
        const r = await ts(['funnel', '--bg', `--https=${FUNNEL_PORT}`, `--set-path=${SHARE_PREFIX}`, `http://127.0.0.1:${SHARE_PORT}${SHARE_PREFIX}`]);
        const st = await funnelStatus();
        return { ok: r.ok && st.public, ...st, error: r.ok ? null : r.stderr.slice(0, 300) };
    }
    const before = await funnelStatus();
    if (before.hasSharePath) {
        await ts(['serve', `--https=${FUNNEL_PORT}`, `--set-path=${SHARE_PREFIX}`, 'off']);
    }
    if (before.hasLegacyRoot) {
        await ts(['serve', `--https=${FUNNEL_PORT}`, '--set-path=/', 'off']);
    }
    // Never disable the port-level Funnel if another service (e.g. khaidee) is mounted on this port.
    if (!before.hasOtherHandlers && (before.hasSharePath || before.hasLegacyRoot)) {
        await ts(['funnel', `--https=${FUNNEL_PORT}`, 'off']);
    }
    return { ok: true, ...(await funnelStatus()) };
}

// ── Public HTTP server ───────────────────────────────────────────────────────
function clientKey(req) {
    const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return xf || req.socket.remoteAddress || 'anon';
}

function createMapShare({ logger = console, onFirstView = null } = {}) {
    let server = null;
    let timer = null;
    let funnelOn = null; // null = ยังไม่รู้
    let syncing = null;
    const hits = new Map(); // ip -> { n, bad, reset }

    function limited(key, bad = false) {
        const now = Date.now();
        let h = hits.get(key);
        if (!h || h.reset < now) { h = { n: 0, bad: 0, reset: now + 60000 }; hits.set(key, h); }
        h.n += 1;
        if (bad) h.bad += 1;
        if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
        return h.n > 120 || h.bad > 15;
    }

    async function syncFunnel({ force = false } = {}) {
        if (syncing) return syncing;
        syncing = (async () => {
            try {
                const want = activeCount() > 0;
                if (!force && funnelOn === want) return { ok: true, public: want, unchanged: true };
                const r = await setFunnel(want);
                funnelOn = r.ok ? want : null;
                if (!r.ok) logger.error('[MapShare] funnel', want ? 'on' : 'off', 'failed:', r.error);
                return r;
            } catch (err) {
                funnelOn = null;
                logger.error('[MapShare] funnel sync failed:', err.message);
                return { ok: false, error: err.message };
            } finally { syncing = null; }
        })();
        return syncing;
    }

    function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
        res.writeHead(status, {
            'Content-Type': type,
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            ...extra,
        });
        res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    }

    function goneHtml(status) {
        const msg = status === 'expired' ? 'ลิงก์นี้หมดอายุแล้ว' : status === 'revoked' ? 'เจ้าของยกเลิกการแชร์ตำแหน่งแล้ว' : 'ไม่พบลิงก์นี้';
        return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>แชร์ตำแหน่ง</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e2e8f0;font-family:system-ui,sans-serif;text-align:center}div{padding:24px}b{font-size:40px;display:block;margin-bottom:8px}</style></head>
<body><div><b>⏱️</b>${msg}<br><small style="color:#94a3b8">ขอให้เจ้าของส่งลิงก์ใหม่ครับ</small></div></body></html>`;
    }

    async function handlePublic(req, res) {
        const key = clientKey(req);
        const url = new URL(req.url, 'http://share.local');
        const p = url.pathname;
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false });
        if (p === '/share/_/leaflet.js' || p === '/share/_/leaflet.css') {
            const f = path.join(LEAFLET_DIR, p.endsWith('.js') ? 'leaflet.js' : 'leaflet.css');
            return send(res, 200, fs.readFileSync(f), p.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/css; charset=utf-8', { 'Cache-Control': 'public, max-age=86400' });
        }
        const m = p.match(/^\/share\/([A-Za-z0-9_-]{20,40})(\/data)?\/?$/);
        if (!m) { limited(key, true); return send(res, 404, 'not found', 'text/plain; charset=utf-8'); }
        const [, token, isData] = m;
        const link = getLink(token);
        if (limited(key, !link)) return send(res, 429, { ok: false, error: 'too many requests' });
        if (!link || !link.active) {
            const status = link ? link.status : 'not_found';
            return isData ? send(res, 410, { ok: false, status }) : send(res, 410, goneHtml(status), 'text/html; charset=utf-8');
        }
        if (isData) return send(res, 200, publicView(token));
        const firstView = !link.first_view_at;
        publicView(token, { countView: true });
        if (firstView && typeof onFirstView === 'function') {
            Promise.resolve().then(() => onFirstView(link)).catch(() => {});
        }
        const nonce = crypto.randomBytes(12).toString('base64');
        const html = fs.readFileSync(PAGE_FILE, 'utf8').replace(/__NONCE__/g, nonce);
        return send(res, 200, html, 'text/html; charset=utf-8', {
            'Content-Security-Policy': [
                "default-src 'none'",
                `script-src 'self' 'nonce-${nonce}'`,
                "style-src 'self' 'unsafe-inline'",
                "img-src 'self' data: https://tile.openstreetmap.org https://server.arcgisonline.com",
                "connect-src 'self'",
                "base-uri 'none'",
                "form-action 'none'",
                "frame-ancestors 'none'",
            ].join('; '),
        });
    }

    function start() {
        stop();
        server = http.createServer((req, res) => {
            handlePublic(req, res).catch((err) => {
                logger.error('[MapShare] request failed:', err.message);
                try { send(res, 500, { ok: false }); } catch (_) { /* already sent */ }
            });
        });
        server.on('error', (err) => logger.error('[MapShare] public server error:', err.message));
        server.listen(SHARE_PORT, '127.0.0.1');
        const tick = () => { try { prune(); } catch (_) { /* ignore */ } syncFunnel(); };
        const first = setTimeout(() => syncFunnel({ force: true }), 5000);
        timer = setInterval(tick, 60000);
        first.unref && first.unref();
        timer.unref && timer.unref();
        timer._first = first;
    }

    function stop() {
        if (timer) { clearTimeout(timer._first); clearInterval(timer); timer = null; }
        if (server) { server.close(); server = null; }
    }

    async function create(opts = {}) {
        const link = createLink(opts);
        const f = await syncFunnel();
        return { ok: true, link, funnel: { ok: f.ok !== false, public: f.public !== false, error: f.error || null } };
    }

    async function revoke(token) {
        const r = revokeLink(token);
        await syncFunnel();
        return r;
    }

    async function handle(req, res, p, url, { sendJson, readJsonBody }) {
        if (p !== '/api/map/share') return false;
        const body = async () => {
            const b = await readJsonBody(req, 16 * 1024).catch(() => ({}));
            return b && typeof b === 'object' ? b : {};
        };
        if (req.method === 'GET') {
            sendJson(res, 200, { ok: true, links: listLinks({ includeInactive: url.searchParams.get('all') === '1' }), funnel: await funnelStatus().catch(() => null) });
            return true;
        }
        if (req.method === 'POST') {
            const b = await body();
            if (b.extend) { sendJson(res, 200, { ok: true, link: extendLink(b.token, { hours: b.hours, minutes: b.minutes }) }); return true; }
            sendJson(res, 200, await create({ hours: b.hours, minutes: b.minutes, label: b.label, showSpeed: b.showSpeed !== false, trailMin: b.trailMin != null ? b.trailMin : 30 }));
            return true;
        }
        if (req.method === 'DELETE') {
            const token = url.searchParams.get('token') || (await body()).token;
            sendJson(res, 200, await revoke(token));
            return true;
        }
        sendJson(res, 405, { ok: false, error: 'method not allowed' });
        return true;
    }

    return { start, stop, handle, create, revoke, extend: extendLink, list: listLinks, syncFunnel, _handlePublic: handlePublic };
}

module.exports = {
    createMapShare,
    createLink,
    getLink,
    listLinks,
    revokeLink,
    extendLink,
    publicView,
    activeCount,
    shareUrl,
    SHARE_PORT,
    FUNNEL_PORT,
};
