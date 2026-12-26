'use strict';

/**
 * push-manager.js
 * -----------------------------------------------------------------------------
 * Zero-dependency Mobile Notification Manager for Lab Dashboard:
 *   1. Native Android/Desktop PWA Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID)
 *      using Node.js built-in crypto — works even when PWA is closed & screen locked!
 *   2. Telegram Bot notification bridge (/home/dev/projects/notify-telegram.py)
 *      for reliable backup delivery to phone.
 *   3. Configurable preferences persisted in ~/.gemini/notify-config.json
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const GEMINI_DIR = path.join(os.homedir(), '.gemini');
const VAPID_FILE = path.join(GEMINI_DIR, 'webpush-vapid.json');
const SUBS_FILE = path.join(GEMINI_DIR, 'webpush-subscriptions.json');
const CONFIG_FILE = path.join(GEMINI_DIR, 'notify-config.json');
const NATIVE_LOG_FILE = path.join(GEMINI_DIR, 'mobile-notifications.jsonl');
const TELEGRAM_SCRIPT = '/home/dev/projects/notify-telegram.py';
const TAIL_HOST = process.env.TAIL_HOST || 'homelab.tail285279.ts.net';

const DEFAULT_CONFIG = {
    webPushEnabled: true,
    nativeAppEnabled: true,
    telegramEnabled: true,
    minDurationSec: 8,
    notifyOnError: true,
    includePreview: true,
};

let vapidCache = null;
let subsCache = null;
let configCache = null;
const recentNotified = new Map(); // dedup key -> ts

// ── Native Android App Real-Time Notification Event Bus (SSE + Catch-up) ─────
const MAX_NATIVE_EVENTS = 150;
const MAX_NATIVE_CLIENTS = 20;
const nativeClients = new Map(); // res -> { device, connectedAt }
let nativeEvents = null;
let nativeSeq = 0;
let nativeHeartbeatTimer = null;

function loadNativeEventsSync() {
    if (nativeEvents) return nativeEvents;
    nativeEvents = [];
    try {
        if (fs.existsSync(NATIVE_LOG_FILE)) {
            const lines = fs.readFileSync(NATIVE_LOG_FILE, 'utf8').split('\n').filter(Boolean);
            for (const line of lines.slice(-MAX_NATIVE_EVENTS)) {
                try {
                    const ev = JSON.parse(line);
                    if (ev && typeof ev.id === 'number') {
                        nativeEvents.push(ev);
                        if (ev.id > nativeSeq) nativeSeq = ev.id;
                    }
                } catch (_) {}
            }
        }
    } catch (_) {}
    if (nativeSeq === 0) nativeSeq = Math.floor(Date.now() / 1000);
    return nativeEvents;
}

function persistNativeEventsTrimmed() {
    try {
        fs.mkdirSync(GEMINI_DIR, { recursive: true });
        const list = loadNativeEventsSync();
        const text = list.map((e) => JSON.stringify(e)).join('\n') + (list.length ? '\n' : '');
        fs.writeFileSync(NATIVE_LOG_FILE, text, { encoding: 'utf8', mode: 0o600 });
    } catch (_) {}
}

const NATIVE_HEARTBEAT_TICK_MS = 20000;

function ensureNativeHeartbeat() {
    if (nativeClients.size === 0) {
        if (nativeHeartbeatTimer) {
            clearInterval(nativeHeartbeatTimer);
            nativeHeartbeatTimer = null;
        }
        return;
    }
    if (!nativeHeartbeatTimer) {
        nativeHeartbeatTimer = setInterval(() => {
            const now = Date.now();
            for (const [res, meta] of Array.from(nativeClients.entries())) {
                // Each client picks its own ping interval (?hb=); every ping wakes the phone's radio
                if (meta && meta.hbMs && now - (meta.lastPingAt || 0) < meta.hbMs - 1000) continue;
                try {
                    res.write(`: ping ${now}\n\n`);
                    if (meta) meta.lastPingAt = now;
                } catch (_) {
                    nativeClients.delete(res);
                }
            }
            if (nativeClients.size === 0) ensureNativeHeartbeat();
        }, NATIVE_HEARTBEAT_TICK_MS);
        if (typeof nativeHeartbeatTimer.unref === 'function') nativeHeartbeatTimer.unref();
    }
}

function emitNativeNotification({
    title = 'Homelab',
    body = '',
    url = '/',
    tag = '',
    type = 'general',
    priority = 'high',
    sessionId = '',
    extra = {},
} = {}) {
    const list = loadNativeEventsSync();
    nativeSeq += 1;
    const ev = {
        id: nativeSeq,
        type: String(type || 'general'),
        title: String(title || 'Homelab').slice(0, 140),
        body: String(body || '').slice(0, 400),
        url: String(url || '/').slice(0, 300),
        tag: String(tag || `hl-${nativeSeq}`).slice(0, 80),
        priority: String(priority || 'high'),
        sessionId: String(sessionId || ''),
        extra: extra && typeof extra === 'object' ? extra : {},
        createdAt: Date.now(),
    };
    list.push(ev);
    if (list.length > MAX_NATIVE_EVENTS) {
        list.splice(0, list.length - MAX_NATIVE_EVENTS);
    }
    persistNativeEventsTrimmed();

    const frame = `id: ${ev.id}\nevent: notification\ndata: ${JSON.stringify(ev)}\n\n`;
    let deliveredLive = 0;
    for (const res of Array.from(nativeClients.keys())) {
        try {
            res.write(frame);
            deliveredLive += 1;
        } catch (_) {
            nativeClients.delete(res);
        }
    }
    return { ok: true, id: ev.id, deliveredLive, activeClients: nativeClients.size };
}

function emitNativeCommand(eventName = 'phone_cmd', payload = {}) {
    const safeEvent = String(eventName || 'phone_cmd').replace(/[^a-zA-Z0-9_-]/g, '');
    const frame = `event: ${safeEvent}\ndata: ${JSON.stringify(payload || {})}\n\n`;
    let deliveredLive = 0;
    for (const res of Array.from(nativeClients.keys())) {
        try {
            res.write(frame);
            deliveredLive += 1;
        } catch (_) {
            nativeClients.delete(res);
        }
    }
    return { ok: deliveredLive > 0, deliveredLive, activeClients: nativeClients.size };
}

function listNativeNotifications({ since = 0, limit = 30 } = {}) {
    const list = loadNativeEventsSync();
    const sinceNum = Number(since) || 0;
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
    const filtered = sinceNum > 0 ? list.filter((e) => e.id > sinceNum) : list;
    return {
        ok: true,
        latestId: nativeSeq,
        activeClients: nativeClients.size,
        events: filtered.slice(-safeLimit),
    };
}

function getNativeStats() {
    loadNativeEventsSync();
    const devices = [];
    for (const info of nativeClients.values()) {
        devices.push({ device: info.device, connectedAt: info.connectedAt });
    }
    return {
        latestId: nativeSeq,
        activeClients: nativeClients.size,
        devices,
    };
}

function handleNativeNotificationStream(req, res, { since = 0, device = '', hbSec = 0 } = {}) {
    loadNativeEventsSync();
    if (nativeClients.size >= MAX_NATIVE_CLIENTS) {
        const oldest = nativeClients.keys().next().value;
        if (oldest) {
            nativeClients.delete(oldest);
            try { oldest.end(); } catch (_) {}
        }
    }

    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.write('retry: 4000\n');
    res.write(`event: hello\ndata: ${JSON.stringify({ ok: true, latestId: nativeSeq, serverTime: Date.now() })}\n\n`);

    const devName = String(device || req.headers['user-agent'] || 'HomelabAndroid').slice(0, 80);
    const hb = Number(hbSec) || 0;
    const hbMs = hb > 0 ? Math.min(Math.max(hb, 15), 300) * 1000 : NATIVE_HEARTBEAT_TICK_MS;
    nativeClients.set(res, { device: devName, connectedAt: Date.now(), hbMs, lastPingAt: Date.now() });
    ensureNativeHeartbeat();

    // Deliver any missed recent events if client passed since > 0 (cap at last 10 to avoid flood)
    const sinceNum = Number(since || req.headers['last-event-id'] || 0) || 0;
    if (sinceNum > 0) {
        const missed = loadNativeEventsSync().filter((e) => e.id > sinceNum).slice(-10);
        for (const ev of missed) {
            try {
                res.write(`id: ${ev.id}\nevent: notification\ndata: ${JSON.stringify(ev)}\n\n`);
            } catch (_) {}
        }
    }

    const cleanup = () => {
        nativeClients.delete(res);
        ensureNativeHeartbeat();
    };
    req.on('close', cleanup);
    res.on('error', cleanup);
}

function b64uToBuf(str) {
    const norm = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
    return Buffer.from(norm + pad, 'base64');
}

function bufToB64u(buf) {
    return Buffer.from(buf).toString('base64url');
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function stripMarkdownPreview(raw, maxLen = 160) {
    const clean = String(raw || '')
        .replace(/```[\s\S]*?```/g, ' [โค้ด] ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [รูปภาพ] ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[#*_`>~]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!clean) return '';
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function formatDurationShort(ms) {
    const sec = Math.max(0, Math.round(Number(ms || 0) / 1000));
    if (sec < 60) return `${sec} วิ`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s > 0 ? `${m} น. ${s} วิ` : `${m} นาที`;
}

// ── Atomic JSON persistence ──────────────────────────────────────────────────
async function writeJsonAtomic(filePath, obj, mode = 0o600) {
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
        await fsp.writeFile(tmp, JSON.stringify(obj, null, 2), { encoding: 'utf8', mode });
        await fsp.rename(tmp, filePath);
    } catch (err) {
        await fsp.unlink(tmp).catch(() => {});
        throw err;
    }
}

function readJsonSyncSafe(filePath, fallback) {
    try {
        if (!fs.existsSync(filePath)) return fallback;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_) {
        return fallback;
    }
}

// ── VAPID Key Management (P-256 / ES256) ─────────────────────────────────────
function ensureVapidKeys() {
    if (vapidCache) return vapidCache;
    const existing = readJsonSyncSafe(VAPID_FILE, null);
    if (existing && existing.publicKey && existing.privateJwk && existing.subject) {
        vapidCache = {
            ...existing,
            privateKeyObj: crypto.createPrivateKey({ key: existing.privateJwk, format: 'jwk' }),
        };
        return vapidCache;
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pubJwk = publicKey.export({ format: 'jwk' });
    const privJwk = privateKey.export({ format: 'jwk' });
    const rawPub = Buffer.concat([
        Buffer.from([0x04]),
        Buffer.from(pubJwk.x, 'base64url'),
        Buffer.from(pubJwk.y, 'base64url'),
    ]);
    const persisted = {
        publicKey: bufToB64u(rawPub),
        privateJwk: privJwk,
        subject: 'mailto:asri.utcc@gmail.com',
        createdAt: new Date().toISOString(),
    };
    try {
        fs.mkdirSync(GEMINI_DIR, { recursive: true });
        fs.writeFileSync(VAPID_FILE, JSON.stringify(persisted, null, 2), { mode: 0o600 });
    } catch (_) {}

    vapidCache = {
        ...persisted,
        privateKeyObj: privateKey,
    };
    return vapidCache;
}

function getVapidPublicKey() {
    return ensureVapidKeys().publicKey;
}

function buildVapidAuthHeader(endpointUrl, vapid) {
    const parsed = new URL(endpointUrl);
    const aud = `${parsed.protocol}//${parsed.host}`;
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    const header = bufToB64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const claims = bufToB64u(Buffer.from(JSON.stringify({ aud, exp, sub: vapid.subject })));
    const signingInput = `${header}.${claims}`;
    const sig = crypto.sign('sha256', Buffer.from(signingInput, 'ascii'), {
        key: vapid.privateKeyObj,
        dsaEncoding: 'ieee-p1363',
    });
    const jwt = `${signingInput}.${bufToB64u(sig)}`;
    return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

// ── RFC 8291 (aes128gcm) Payload Encryption ──────────────────────────────────
function encryptWebPushPayload(payloadBuf, p256dhB64, authB64) {
    const uaPublic = b64uToBuf(p256dhB64);
    const authSecret = b64uToBuf(authB64);
    if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
        throw new Error('Invalid p256dh subscriber public key');
    }
    if (authSecret.length !== 16) {
        throw new Error('Invalid auth secret length');
    }

    const asEcdh = crypto.createECDH('prime256v1');
    asEcdh.generateKeys();
    const asPublic = asEcdh.getPublicKey(); // 65 bytes uncompressed
    const ecdhSecret = asEcdh.computeSecret(uaPublic);

    // RFC 8291 §3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_pub || as_pub, L=32)
    const keyInfo = Buffer.concat([
        Buffer.from('WebPush: info\0', 'ascii'),
        uaPublic,
        asPublic,
    ]);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));

    // RFC 8188 §2.2 & §2.3
    const salt = crypto.randomBytes(16);
    const cek = Buffer.from(
        crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'ascii'), 16)
    );
    const nonce = Buffer.from(
        crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'ascii'), 12)
    );

    // Final record delimiter 0x02 per RFC 8188
    const padded = Buffer.concat([Buffer.from(payloadBuf), Buffer.from([0x02])]);
    const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const encrypted = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

    // RFC 8188 coding header: salt(16) || rs(4) || idlen(1) || keyid(65)
    const header = Buffer.alloc(16 + 4 + 1 + asPublic.length);
    salt.copy(header, 0);
    header.writeUInt32BE(4096, 16);
    header.writeUInt8(asPublic.length, 20);
    asPublic.copy(header, 21);

    return Buffer.concat([header, encrypted]);
}

// ── Subscription & Config Store ──────────────────────────────────────────────
function loadSubscriptionsSync() {
    if (Array.isArray(subsCache)) return subsCache;
    const raw = readJsonSyncSafe(SUBS_FILE, []);
    subsCache = Array.isArray(raw) ? raw.filter((s) => s && s.endpoint && s.keys && s.keys.p256dh && s.keys.auth) : [];
    return subsCache;
}

async function saveSubscriptions(list) {
    subsCache = list.slice(0, 30);
    await writeJsonAtomic(SUBS_FILE, subsCache, 0o600);
    return subsCache;
}

function getConfig() {
    if (configCache) return { ...configCache };
    const stored = readJsonSyncSafe(CONFIG_FILE, {});
    configCache = {
        ...DEFAULT_CONFIG,
        ...(stored && typeof stored === 'object' ? stored : {}),
    };
    configCache.minDurationSec = Math.max(0, Math.min(600, Number(configCache.minDurationSec) || 0));
    configCache.webPushEnabled = configCache.webPushEnabled !== false;
    configCache.nativeAppEnabled = configCache.nativeAppEnabled !== false;
    configCache.telegramEnabled = configCache.telegramEnabled !== false;
    configCache.notifyOnError = configCache.notifyOnError !== false;
    configCache.includePreview = configCache.includePreview !== false;
    return { ...configCache };
}

async function updateConfig(patch = {}) {
    const cur = getConfig();
    const next = { ...cur };
    if (patch.webPushEnabled !== undefined) next.webPushEnabled = Boolean(patch.webPushEnabled);
    if (patch.nativeAppEnabled !== undefined) next.nativeAppEnabled = Boolean(patch.nativeAppEnabled);
    if (patch.telegramEnabled !== undefined) next.telegramEnabled = Boolean(patch.telegramEnabled);
    if (patch.notifyOnError !== undefined) next.notifyOnError = Boolean(patch.notifyOnError);
    if (patch.includePreview !== undefined) next.includePreview = Boolean(patch.includePreview);
    if (patch.minDurationSec !== undefined) {
        const n = Number(patch.minDurationSec);
        if (Number.isFinite(n)) next.minDurationSec = Math.max(0, Math.min(600, Math.round(n)));
    }
    configCache = next;
    await writeJsonAtomic(CONFIG_FILE, next, 0o600);
    return { ...next };
}

async function subscribe(sub, meta = {}) {
    if (!sub || typeof sub !== 'object' || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
        throw new Error('ข้อมูล Push Subscription ไม่ครบถ้วน');
    }
    const endpoint = String(sub.endpoint).trim();
    if (!/^https:\/\//i.test(endpoint)) {
        throw new Error('Push endpoint ต้องเป็น HTTPS');
    }
    // Validate keys upfront
    const p256dh = String(sub.keys.p256dh).trim();
    const auth = String(sub.keys.auth).trim();
    if (b64uToBuf(p256dh).length !== 65 || b64uToBuf(auth).length !== 16) {
        throw new Error('กุญแจเข้ารหัส Push Subscription ไม่ถูกต้อง');
    }

    const list = loadSubscriptionsSync().filter((s) => s.endpoint !== endpoint);
    list.unshift({
        endpoint,
        keys: { p256dh, auth },
        label: String(meta.label || meta.ua || 'Mobile Device').slice(0, 80),
        createdAt: new Date().toISOString(),
        lastUsedAt: new Date().toISOString(),
    });
    await saveSubscriptions(list);
    return { ok: true, count: list.length };
}

async function unsubscribe(endpoint) {
    const ep = String(endpoint || '').trim();
    const list = loadSubscriptionsSync();
    const next = ep ? list.filter((s) => s.endpoint !== ep) : [];
    await saveSubscriptions(next);
    return { ok: true, count: next.length };
}

function listSubscriptionsSummary() {
    const list = loadSubscriptionsSync();
    return list.map((s) => ({
        endpointHash: crypto.createHash('sha256').update(s.endpoint).digest('hex').slice(0, 12),
        host: (() => { try { return new URL(s.endpoint).host; } catch (_) { return 'push'; } })(),
        label: s.label || 'Device',
        createdAt: s.createdAt || null,
        lastUsedAt: s.lastUsedAt || null,
    }));
}

// ── Send Push to Single Subscription ─────────────────────────────────────────
async function sendWebPushToOne(sub, payloadObj, opts = {}) {
    const vapid = ensureVapidKeys();
    const payloadBuf = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const body = encryptWebPushPayload(payloadBuf, sub.keys.p256dh, sub.keys.auth);
    const authHeader = buildVapidAuthHeader(sub.endpoint, vapid);
    const ttl = Math.max(60, Math.min(86400 * 7, Number(opts.ttl) || 86400));
    const urgency = opts.urgency || 'high';

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
        const res = await fetch(sub.endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Encoding': 'aes128gcm',
                TTL: String(ttl),
                Urgency: urgency,
                Authorization: authHeader,
                'Content-Length': String(body.length),
            },
            body,
            signal: ctrl.signal,
        });
        if (res.status >= 200 && res.status < 300) {
            return { ok: true, status: res.status };
        }
        const errText = await res.text().catch(() => '');
        return {
            ok: false,
            status: res.status,
            gone: res.status === 404 || res.status === 410,
            error: `HTTP ${res.status} ${errText.slice(0, 120)}`.trim(),
        };
    } catch (err) {
        return { ok: false, status: 0, gone: false, error: String(err && err.message ? err.message : err) };
    } finally {
        clearTimeout(timer);
    }
}

async function broadcastWebPush(payloadObj, opts = {}) {
    if (!opts.skipNative && payloadObj && payloadObj.title) {
        const cfg = getConfig();
        if (cfg.nativeAppEnabled !== false) {
            emitNativeNotification({
                title: payloadObj.title,
                body: payloadObj.body || '',
                url: payloadObj.url || '/',
                tag: payloadObj.tag || '',
                type: opts.type || 'push',
                priority: opts.urgency || 'high',
            });
        }
    }
    const list = loadSubscriptionsSync();
    if (!list.length) return { ok: true, sent: 0, failed: 0, total: 0 };

    const results = await Promise.all(list.map(async (sub) => {
        const r = await sendWebPushToOne(sub, payloadObj, opts);
        return { sub, res: r };
    }));

    let sent = 0;
    let failed = 0;
    let pruned = 0;
    const kept = [];
    const nowIso = new Date().toISOString();

    for (const { sub, res } of results) {
        if (res.ok) {
            sent += 1;
            sub.lastUsedAt = nowIso;
            kept.push(sub);
        } else if (res.gone) {
            pruned += 1;
            failed += 1;
        } else {
            failed += 1;
            kept.push(sub);
        }
    }
    if (pruned > 0 || sent > 0) {
        await saveSubscriptions(kept).catch(() => {});
    }
    return { ok: sent > 0 || list.length === 0, sent, failed, pruned, total: list.length };
}

// ── Telegram Helper ──────────────────────────────────────────────────────────
function sendTelegramHtml(htmlMsg) {
    return new Promise((resolve) => {
        if (!fs.existsSync(TELEGRAM_SCRIPT)) {
            return resolve({ ok: false, error: 'notify-telegram.py not found' });
        }
        execFile('/usr/bin/python3', [TELEGRAM_SCRIPT, htmlMsg], { timeout: 15000 }, (err, stdout, stderr) => {
            if (err) return resolve({ ok: false, error: String(stderr || err.message || err).trim() });
            resolve({ ok: true, stdout: String(stdout || '').trim() });
        });
    });
}

// ── High-Level AI Chat Completion Notifier ───────────────────────────────────
async function notifyChatCompleted({
    sessionId,
    title = 'AI Chat',
    status = 'completed',
    finishedAt = Date.now(),
    durationMs = 0,
    preview = '',
    model = '',
} = {}) {
    const cfg = getConfig();
    const nativeOn = cfg.nativeAppEnabled !== false;
    if (!cfg.webPushEnabled && !nativeOn && !cfg.telegramEnabled) return { skipped: 'disabled' };

    const isErr = status === 'error' || status === 'failed';
    if (isErr && !cfg.notifyOnError) return { skipped: 'error-muted' };

    // Duration filter (always notify on errors if notifyOnError is on)
    const durSec = Math.max(0, Number(durationMs || 0) / 1000);
    if (!isErr && cfg.minDurationSec > 0 && durSec > 0 && durSec < cfg.minDurationSec) {
        return { skipped: 'below-min-duration', durSec };
    }

    // Deduplicate
    const dedupKey = `${sessionId || 'chat'}:${Math.floor((Number(finishedAt) || Date.now()) / 2000)}`;
    const now = Date.now();
    for (const [k, ts] of recentNotified.entries()) {
        if (now - ts > 60_000) recentNotified.delete(k);
    }
    if (recentNotified.has(dedupKey)) return { skipped: 'duplicate' };
    recentNotified.set(dedupKey, now);

    const safeTitle = String(title || 'แชท AI').trim().slice(0, 72);
    const durLabel = durSec >= 1 ? formatDurationShort(durationMs) : '';
    const cleanPreview = cfg.includePreview ? stripMarkdownPreview(preview, 150) : '';
    const chatPath = sessionId ? `/gemini?session=${encodeURIComponent(sessionId)}` : '/gemini';
    const fullUrl = `https://${TAIL_HOST}${chatPath}`;

    const pushTitle = isErr
        ? `⚠️ AI ทำงานไม่สำเร็จ · ${safeTitle}`
        : `✅ AI ทำงานเสร็จแล้ว · ${safeTitle}`;
    const pushBodyParts = [];
    if (durLabel) pushBodyParts.push(`ใช้เวลา ${durLabel}`);
    if (cleanPreview) pushBodyParts.push(cleanPreview);
    const pushBody = pushBodyParts.join(' — ') || 'แตะเพื่อเปิดดูผลลัพธ์ในแชท';

    const tasks = [];
    let pushRes = null;
    let nativeRes = null;
    let tgRes = null;

    if (nativeOn) {
        nativeRes = emitNativeNotification({
            title: pushTitle,
            body: pushBody,
            url: chatPath,
            tag: `ai-chat-${sessionId || 'default'}`,
            type: isErr ? 'ai_error' : 'ai_done',
            priority: 'high',
            sessionId: sessionId || '',
            extra: { model, durLabel, status },
        });
    }

    if (cfg.webPushEnabled && loadSubscriptionsSync().length > 0) {
        tasks.push(
            broadcastWebPush({
                title: pushTitle,
                body: pushBody,
                url: chatPath,
                tag: `ai-chat-${sessionId || 'default'}`,
                renotify: true,
                icon: '/icons/icon-192.png',
                badge: '/icons/badge-96.png',
                actions: [{ action: 'open', title: 'เปิดแชท AI' }],
            }, { skipNative: true }).then((r) => { pushRes = r; }).catch((e) => { pushRes = { ok: false, error: e.message }; })
        );
    }

    if (cfg.telegramEnabled) {
        const icon = isErr ? '⚠️' : '✅';
        const heading = isErr ? 'AI Chat ทำงานไม่สำเร็จ' : 'AI Chat ทำงานเสร็จแล้ว';
        const lines = [
            `${icon} <b>${heading}</b>`,
            `💬 <b>ห้อง:</b> ${escapeHtml(safeTitle)}`,
        ];
        if (durLabel || model) {
            const metaBits = [];
            if (durLabel) metaBits.push(`⏱ ${escapeHtml(durLabel)}`);
            if (model) metaBits.push(`🤖 ${escapeHtml(String(model).slice(0, 36))}`);
            lines.push(metaBits.join(' · '));
        }
        if (cleanPreview) {
            lines.push(`📝 ${escapeHtml(cleanPreview)}`);
        }
        lines.push(`🔗 <a href="${fullUrl}">เปิดอ่านในแชท AI</a>`);
        tasks.push(
            sendTelegramHtml(lines.join('\n'))
                .then((r) => { tgRes = r; })
                .catch((e) => { tgRes = { ok: false, error: e.message }; })
        );
    }

    if (tasks.length) await Promise.all(tasks);
    return { ok: true, push: pushRes, native: nativeRes, telegram: tgRes };
}

async function sendTestNotification({ channel = 'all' } = {}) {
    const results = {};
    if (channel === 'all' || channel === 'push' || channel === 'native') {
        let pn = null;
        try { pn = require('./persona-manager').getActivePersona(); } catch (_) {}
        const isButler = !pn || pn.id === 'wahid';
        results.native = emitNativeNotification({
            title: `🔔 ${pn ? pn.name : 'วาฮิด'} — ทดสอบแจ้งเตือนแอป Android`,
            body: isButler
                ? 'พร้อมแจ้งเตือนเข้ามือถือทันทีเมื่อบ่าวทำงานเสร็จ แม้อยู่หน้าจอล็อกขอรับ'
                : `พร้อมแจ้งเตือนเข้ามือถือทันทีเมื่อ${pn.selfPronoun}ทำงานเสร็จ แม้อยู่หน้าจอล็อก`,
            url: '/gemini',
            tag: 'homelab-push-test',
            type: 'test',
            priority: 'high',
        });
    }
    if (channel === 'all' || channel === 'push') {
        results.push = await broadcastWebPush({
            title: '🔔 ทดสอบแจ้งเตือน Homelab PWA',
            body: 'พร้อมแจ้งเตือนเข้ามือถือทันทีเมื่อ AI ทำงานเสร็จ (แม้ล็อกหน้าจออยู่!)',
            url: '/gemini',
            tag: 'homelab-push-test',
            renotify: true,
            icon: '/icons/icon-192.png',
            badge: '/icons/badge-96.png',
        }, { skipNative: true });
    }
    if (channel === 'all' || channel === 'telegram') {
        results.telegram = await sendTelegramHtml(
            `🔔 <b>ทดสอบแจ้งเตือน AI Chat เสร็จงาน</b>\nบ่าวพร้อมส่งแจ้งเตือนเข้ามือถือและ Telegram ให้นายท่านแล้วขอรับ\n🔗 <a href="https://${TAIL_HOST}/gemini">เปิดหน้าแชท AI</a>`
        );
    }
    return { ok: true, results };
}

module.exports = {
    getVapidPublicKey,
    encryptWebPushPayload,
    buildVapidAuthHeader,
    ensureVapidKeys,
    getConfig,
    updateConfig,
    subscribe,
    unsubscribe,
    listSubscriptionsSummary,
    broadcastWebPush,
    notifyChatCompleted,
    sendTestNotification,
    emitNativeNotification,
    emitNativeCommand,
    listNativeNotifications,
    getNativeStats,
    handleNativeNotificationStream,
};
