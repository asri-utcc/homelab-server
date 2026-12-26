'use strict';
/**
 * SQLite store: API keys (เก็บเฉพาะ SHA-256 hash), usage log, config
 * ไฟล์: ~/.gemini/api-gateway/gateway.db
 */
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const upstreamsLib = require('./upstreams');

const DATA_DIR = process.env.GATEWAY_DATA_DIR || path.join(os.homedir(), '.gemini/api-gateway');
const DB_FILE = path.join(DATA_DIR, 'gateway.db');

const DEFAULT_CONFIG = Object.freeze({
    reservePct: 30,            // สำรองโควตา subscription ไว้ให้เจ้าของ (%): ต่ำกว่านี้ key ภายนอกใช้ไม่ได้
    maxConcurrentCli: 2,       // งาน CLI (agy/claude) พร้อมกันสูงสุด — กัน RAM homelab
    maxConcurrentPaid: 6,      // DeepSeek พร้อมกันสูงสุด
    maxConcurrentUpstream: 8,  // Custom HTTP upstreams (Gemini Web Proxy / Ollama / OpenRouter ฯลฯ) พร้อมกันสูงสุด
    queueTimeoutSec: 60,
    jobTimeoutSec: 180,
    deepseekMinBalanceUsd: 1,  // ยอดเงิน DeepSeek ต่ำกว่านี้ → ปิดโมเดลจ่ายเงินสำหรับ key ภายนอก
    usdThb: 33,
    // ราคาโมเดลจ่ายเงิน (USD ต่อ 1M token) — เพิ่ม/แก้/ลบได้แบบ dynamic สำหรับโมเดลใหม่ทุกตัว
    prices: {
        'deepseek-v4-pro': { in: 0.55, out: 2.19 },
        'deepseek-flash': { in: 0.14, out: 0.28 }
    },
    exposure: 'tailnet',       // off | tailnet | public (สถานะล่าสุดที่ตั้งผ่าน gateway-expose)
    logContent: false,
    modelOverrides: {},        // { [publicId]: 'on' | 'off' } — เจ้าของสั่งบังคับปล่อย/ไม่ปล่อยโมเดล
    modelAliases: {},          // { [alias]: targetModelId } — เช่น { "gpt-4o": "auto", "gemini-flash": "gemini-hydrogen" }
    customUpstreams: [],       // Dynamic OpenAI-compatible providers (Ollama, Gemini Web Proxy, OpenRouter, Groq, ฯลฯ)
    smartModelFallback: true,  // แปลงชื่อรุ่นมาตรฐาน/ชื่อเต็มต้นทางอัตโนมัติ (เช่น claude-3-5-sonnet-* → claude-sonnet)
    circuitBreaker: {
        failureThreshold: 3,
        cooldownSec: 120,
        quotaCooldownSec: 180
    }
});

let db = null;
let configVersion = 0;

function getConfigVersion() { return configVersion; }

function open() {
    if (db) return db;
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    db = new DatabaseSync(DB_FILE);
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 3000;
        CREATE TABLE IF NOT EXISTS keys (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            note TEXT DEFAULT '',
            prefix TEXT NOT NULL,
            hash TEXT NOT NULL UNIQUE,
            audience TEXT NOT NULL DEFAULT 'owner',
            models TEXT NOT NULL DEFAULT '["auto"]',
            allow_paid INTEGER NOT NULL DEFAULT 0,
            limits TEXT NOT NULL DEFAULT '{}',
            max_effort TEXT NOT NULL DEFAULT 'medium',
            reserve_pct INTEGER,
            network TEXT NOT NULL DEFAULT 'any',
            ip_allowlist TEXT NOT NULL DEFAULT '[]',
            expires_at INTEGER,
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at INTEGER NOT NULL,
            last_used_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS usage (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts INTEGER NOT NULL,
            key_id TEXT,
            model TEXT,
            target TEXT,
            engine TEXT,
            account TEXT,
            status TEXT,
            http INTEGER,
            in_tok INTEGER DEFAULT 0,
            out_tok INTEGER DEFAULT 0,
            cost_thb REAL DEFAULT 0,
            ms INTEGER DEFAULT 0,
            ip TEXT,
            error TEXT
        );
        CREATE INDEX IF NOT EXISTS usage_key_ts ON usage(key_id, ts);
        CREATE INDEX IF NOT EXISTS usage_ts ON usage(ts);
        CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    `);
    try { fs.chmodSync(DB_FILE, 0o600); } catch (_) { /* ignore */ }
    return db;
}

function close() {
    if (!db) return;
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) { /* ignore */ }
    try { db.close(); } catch (_) { /* ignore */ }
    db = null;
}

// ── config ──────────────────────────────────────────────
function getConfig() {
    const rows = open().prepare('SELECT k, v FROM config').all();
    const cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    for (const r of rows) {
        try {
            const parsed = JSON.parse(r.v);
            if (r.k === 'circuitBreaker' && parsed && typeof parsed === 'object') {
                cfg.circuitBreaker = { ...DEFAULT_CONFIG.circuitBreaker, ...parsed };
            } else {
                cfg[r.k] = parsed;
            }
        } catch (_) { /* ignore bad row */ }
    }
    return cfg;
}

function clampInt(v, lo, hi, dflt) {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return dflt;
    return Math.max(lo, Math.min(hi, n));
}

const ALIAS_KEY_RE = /^[a-z0-9][a-z0-9._:/-]{0,79}$/i;
const MODEL_PRICE_KEY_RE = /^[a-z0-9][a-z0-9._:/-]{0,79}$/i;

function setConfig(patch = {}) {
    const cur = getConfig();
    const next = { ...cur };
    if ('reservePct' in patch) next.reservePct = clampInt(patch.reservePct, 0, 90, cur.reservePct);
    if ('maxConcurrentCli' in patch) next.maxConcurrentCli = clampInt(patch.maxConcurrentCli, 1, 6, cur.maxConcurrentCli);
    if ('maxConcurrentPaid' in patch) next.maxConcurrentPaid = clampInt(patch.maxConcurrentPaid, 1, 20, cur.maxConcurrentPaid);
    if ('maxConcurrentUpstream' in patch) next.maxConcurrentUpstream = clampInt(patch.maxConcurrentUpstream, 1, 30, cur.maxConcurrentUpstream);
    if ('queueTimeoutSec' in patch) next.queueTimeoutSec = clampInt(patch.queueTimeoutSec, 5, 300, cur.queueTimeoutSec);
    if ('jobTimeoutSec' in patch) next.jobTimeoutSec = clampInt(patch.jobTimeoutSec, 30, 900, cur.jobTimeoutSec);
    if ('deepseekMinBalanceUsd' in patch) next.deepseekMinBalanceUsd = Math.max(0, Number(patch.deepseekMinBalanceUsd) || 0);
    if ('usdThb' in patch) next.usdThb = Math.max(1, Number(patch.usdThb) || cur.usdThb);
    if ('exposure' in patch && ['off', 'tailnet', 'public'].includes(patch.exposure)) next.exposure = patch.exposure;
    if ('logContent' in patch) next.logContent = Boolean(patch.logContent);
    if ('smartModelFallback' in patch) next.smartModelFallback = Boolean(patch.smartModelFallback);
    if (patch.circuitBreaker && typeof patch.circuitBreaker === 'object') {
        next.circuitBreaker = {
            failureThreshold: clampInt(patch.circuitBreaker.failureThreshold, 1, 20, cur.circuitBreaker.failureThreshold),
            cooldownSec: clampInt(patch.circuitBreaker.cooldownSec, 15, 1800, cur.circuitBreaker.cooldownSec),
            quotaCooldownSec: clampInt(patch.circuitBreaker.quotaCooldownSec, 30, 3600, cur.circuitBreaker.quotaCooldownSec)
        };
    }
    if (patch.modelOverrides && typeof patch.modelOverrides === 'object') {
        const o = {};
        for (const [id, mode] of Object.entries(patch.modelOverrides)) {
            if (/^[a-z0-9][a-z0-9._-]{0,62}$/.test(id) && (mode === 'on' || mode === 'off')) o[id] = mode;
        }
        next.modelOverrides = o;
    }
    if (patch.modelAliases && typeof patch.modelAliases === 'object') {
        const a = {};
        for (const [alias, target] of Object.entries(patch.modelAliases)) {
            const k = String(alias || '').trim().toLowerCase();
            const v = String(target || '').trim().toLowerCase();
            if (ALIAS_KEY_RE.test(k) && ALIAS_KEY_RE.test(v) && k !== v) a[k] = v;
        }
        next.modelAliases = a;
    }
    if (Array.isArray(patch.customUpstreams)) {
        const byId = new Map((cur.customUpstreams || []).map((u) => [u.id, u]));
        const seen = new Set();
        const cleaned = [];
        for (const item of patch.customUpstreams) {
            if (!item || typeof item !== 'object') continue;
            const prev = item.id ? byId.get(String(item.id).toLowerCase()) : null;
            const san = upstreamsLib.sanitizeUpstream(item, prev);
            if (seen.has(san.id)) continue;
            seen.add(san.id);
            cleaned.push(san);
        }
        next.customUpstreams = cleaned;
    }
    if (patch.prices && typeof patch.prices === 'object') {
        // ปลดล็อก dynamic pricing: เพิ่ม/แก้ราคาโมเดลใหม่ได้ทุกตัว และส่ง null เพื่อลบออกได้
        const prices = { ...(cur.prices || {}) };
        for (const [m, p] of Object.entries(patch.prices)) {
            const key = String(m || '').trim();
            if (!MODEL_PRICE_KEY_RE.test(key)) continue;
            if (p === null) { delete prices[key]; continue; }
            if (typeof p !== 'object') continue;
            prices[key] = { in: Math.max(0, Number(p.in) || 0), out: Math.max(0, Number(p.out) || 0) };
        }
        next.prices = prices;
    }
    const stmt = open().prepare('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
    for (const k of Object.keys(DEFAULT_CONFIG)) stmt.run(k, JSON.stringify(next[k]));
    configVersion += 1;
    return next;
}

// ── keys ────────────────────────────────────────────────
const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const DEFAULT_LIMITS = Object.freeze({ rpm: 20, reqPerDay: 1000, tokensPerDay: 500000, paidThbPerMonth: 100, maxConcurrent: 2 });

// ── เวลาไทย (Asia/Bangkok, UTC+7 ไม่มี DST) ───────────────
const TH_OFFSET_MS = 7 * 3600 * 1000;
function parseThaiDateTime(v) {
    if (v === null || v === undefined || v === '' || v === 0) return null;
    if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : undefined;
    const str = String(v).trim();
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(str);
    if (m) {
        let y = +m[1];
        if (y > 2400) y -= 543;
        const hasTime = m[4] !== undefined;
        const [mo, d, h, mi, se] = [+m[2], +m[3], hasTime ? +m[4] : 23, hasTime ? +m[5] : 59, hasTime ? +(m[6] || 0) : 59];
        if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return undefined;
        const t = Date.UTC(y, mo - 1, d, h, mi, se) - TH_OFFSET_MS;
        if (new Date(t + TH_OFFSET_MS).getUTCDate() !== d) return undefined; // เช่น 31 ก.พ.
        return t;
    }
    if (/(Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
        const t = Date.parse(str);
        return Number.isFinite(t) ? t : undefined;
    }
    return undefined;
}

/** epoch ms → "2026-12-31T18:30:00+07:00" */
function toThaiIso(ts) {
    if (!ts) return null;
    return new Date(ts + TH_OFFSET_MS).toISOString().replace(/\.\d{3}Z$/, '+07:00');
}

function hashKey(plain) {
    return crypto.createHash('sha256').update(String(plain)).digest('hex');
}

function rowToKey(r) {
    if (!r) return null;
    return {
        id: r.id,
        name: r.name,
        note: r.note || '',
        prefix: r.prefix,
        audience: r.audience,
        models: JSON.parse(r.models || '[]'),
        allowPaid: Boolean(r.allow_paid),
        limits: { ...DEFAULT_LIMITS, ...JSON.parse(r.limits || '{}') },
        maxEffort: r.max_effort,
        reservePct: r.reserve_pct === null || r.reserve_pct === undefined ? null : r.reserve_pct,
        network: r.network,
        ipAllowlist: JSON.parse(r.ip_allowlist || '[]'),
        expiresAt: r.expires_at || null,
        expiresAtThai: toThaiIso(r.expires_at),
        enabled: Boolean(r.enabled),
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at || null
    };
}

function sanitizeKeyInput(input = {}, base = {}) {
    const out = { ...base };
    if ('name' in input) out.name = String(input.name || '').trim().slice(0, 80) || 'unnamed';
    if ('note' in input) out.note = String(input.note || '').slice(0, 500);
    if ('audience' in input) out.audience = input.audience === 'shared' ? 'shared' : 'owner';
    if ('models' in input) {
        const list = Array.isArray(input.models) ? input.models : String(input.models || '').split(',');
        out.models = [...new Set(list.map((m) => String(m).trim()).filter(Boolean))].slice(0, 80);
        if (!out.models.length) out.models = ['auto'];
    }
    if ('allowPaid' in input) out.allowPaid = Boolean(input.allowPaid);
    if ('limits' in input && input.limits && typeof input.limits === 'object') {
        const l = { ...DEFAULT_LIMITS, ...(base.limits || {}) };
        for (const k of Object.keys(DEFAULT_LIMITS)) {
            if (k in input.limits) l[k] = Math.max(0, Number(input.limits[k]) || 0);
        }
        out.limits = l;
    }
    if ('maxEffort' in input) out.maxEffort = EFFORTS.includes(input.maxEffort) ? input.maxEffort : 'medium';
    if ('reservePct' in input) {
        out.reservePct = input.reservePct === null || input.reservePct === '' || input.reservePct === undefined
            ? null : clampInt(input.reservePct, 0, 95, null);
    }
    if ('network' in input) out.network = input.network === 'tailnet' ? 'tailnet' : 'any';
    if ('ipAllowlist' in input) {
        const list = Array.isArray(input.ipAllowlist) ? input.ipAllowlist : String(input.ipAllowlist || '').split(/[\s,]+/);
        out.ipAllowlist = list.map((s) => String(s).trim()).filter(Boolean).slice(0, 50);
    }
    if ('expiresAt' in input) {
        const t = parseThaiDateTime(input.expiresAt);
        if (t === undefined) throw Object.assign(new Error('expiresAt ไม่ถูกต้อง — ใช้รูปแบบ YYYY-MM-DD HH:mm (เวลาไทย)'), { status: 400 });
        out.expiresAt = t;
    }
    if ('enabled' in input) out.enabled = Boolean(input.enabled);
    return out;
}

function createKey(input = {}) {
    const k = sanitizeKeyInput({ name: 'unnamed', audience: 'owner', models: ['auto'], allowPaid: false, limits: {}, maxEffort: 'medium', network: 'any', ipAllowlist: [], enabled: true, ...input });
    const id = 'key_' + crypto.randomBytes(6).toString('hex');
    const secret = 'hlab_sk_' + crypto.randomBytes(24).toString('base64url');
    open().prepare(`INSERT INTO keys (id, name, note, prefix, hash, audience, models, allow_paid, limits, max_effort, reserve_pct, network, ip_allowlist, expires_at, enabled, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, k.name, k.note || '', secret.slice(0, 14), hashKey(secret), k.audience, JSON.stringify(k.models), k.allowPaid ? 1 : 0,
        JSON.stringify(k.limits || DEFAULT_LIMITS), k.maxEffort, k.reservePct ?? null, k.network, JSON.stringify(k.ipAllowlist || []),
        k.expiresAt || null, k.enabled ? 1 : 0, Date.now());
    return { key: getKey(id), secret };
}

function getKey(id) {
    return rowToKey(open().prepare('SELECT * FROM keys WHERE id = ?').get(id));
}

function findKeyBySecret(secret) {
    if (!secret || !String(secret).startsWith('hlab_sk_')) return null;
    const h = hashKey(secret);
    const row = open().prepare('SELECT * FROM keys WHERE hash = ?').get(h);
    if (!row) return null;
    const ok = crypto.timingSafeEqual(Buffer.from(row.hash, 'hex'), Buffer.from(h, 'hex'));
    return ok ? rowToKey(row) : null;
}

function listKeys() {
    return open().prepare('SELECT * FROM keys ORDER BY created_at DESC').all().map(rowToKey);
}

function updateKey(id, patch = {}) {
    const cur = getKey(id);
    if (!cur) return null;
    const k = sanitizeKeyInput(patch, cur);
    open().prepare(`UPDATE keys SET name=?, note=?, audience=?, models=?, allow_paid=?, limits=?, max_effort=?, reserve_pct=?, network=?, ip_allowlist=?, expires_at=?, enabled=? WHERE id=?`).run(
        k.name, k.note || '', k.audience, JSON.stringify(k.models), k.allowPaid ? 1 : 0, JSON.stringify(k.limits), k.maxEffort,
        k.reservePct ?? null, k.network, JSON.stringify(k.ipAllowlist || []), k.expiresAt || null, k.enabled ? 1 : 0, id);
    return getKey(id);
}

function rotateKey(id) {
    if (!getKey(id)) return null;
    const secret = 'hlab_sk_' + crypto.randomBytes(24).toString('base64url');
    open().prepare('UPDATE keys SET hash=?, prefix=? WHERE id=?').run(hashKey(secret), secret.slice(0, 14), id);
    return { key: getKey(id), secret };
}

function deleteKey(id) {
    return open().prepare('DELETE FROM keys WHERE id = ?').run(id).changes > 0;
}

function touchKey(id) {
    open().prepare('UPDATE keys SET last_used_at = ? WHERE id = ?').run(Date.now(), id);
}

// ── usage ───────────────────────────────────────────────
function recordUsage(u) {
    open().prepare(`INSERT INTO usage (ts, key_id, model, target, engine, account, status, http, in_tok, out_tok, cost_thb, ms, ip, error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        Date.now(), u.keyId || null, u.model || null, u.target || null, u.engine || null, u.account || null, u.status || 'ok',
        u.http || 200, u.inTok || 0, u.outTok || 0, u.costThb || 0, u.ms || 0, u.ip || null, u.error ? String(u.error).slice(0, 500) : null);
}

function startOfDay(ts = Date.now()) {
    const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime();
}
function startOfMonth(ts = Date.now()) {
    const d = new Date(ts); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime();
}

function keyTotals(keyId) {
    const day = open().prepare(`SELECT COUNT(*) AS req, COALESCE(SUM(in_tok + out_tok), 0) AS tok FROM usage WHERE key_id = ? AND ts >= ? AND status != 'rejected'`).get(keyId, startOfDay());
    const month = open().prepare(`SELECT COALESCE(SUM(cost_thb), 0) AS thb, COUNT(*) AS req, COALESCE(SUM(in_tok + out_tok), 0) AS tok FROM usage WHERE key_id = ? AND ts >= ? AND status != 'rejected'`).get(keyId, startOfMonth());
    return { reqToday: day.req, tokensToday: day.tok, paidThbMonth: Math.round(month.thb * 100) / 100, reqMonth: month.req, tokensMonth: month.tok };
}

function usageSummary(days = 7) {
    const since = startOfDay() - (Math.max(1, days) - 1) * 86400000;
    const byDay = open().prepare(`SELECT strftime('%Y-%m-%d', ts / 1000, 'unixepoch', 'localtime') AS day, key_id, COUNT(*) AS req,
        SUM(in_tok + out_tok) AS tok, SUM(cost_thb) AS thb, SUM(CASE WHEN status = 'ok' THEN 0 ELSE 1 END) AS errors
        FROM usage WHERE ts >= ? GROUP BY day, key_id ORDER BY day`).all(since);
    const byModel = open().prepare(`SELECT COALESCE(target, model) AS target, engine, COUNT(*) AS req,
        SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok_req,
        SUM(CASE WHEN status != 'ok' THEN 1 ELSE 0 END) AS err_req,
        SUM(in_tok + out_tok) AS tok, SUM(cost_thb) AS thb,
        ROUND(AVG(CASE WHEN status = 'ok' AND ms > 0 THEN ms END)) AS avg_ms
        FROM usage WHERE ts >= ? GROUP BY target, engine ORDER BY req DESC`).all(since);
    const overall = open().prepare(`SELECT COUNT(*) AS total,
        SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok_total,
        SUM(in_tok + out_tok) AS tok, SUM(cost_thb) AS thb,
        ROUND(AVG(CASE WHEN status = 'ok' AND ms > 0 THEN ms END)) AS avg_ms
        FROM usage WHERE ts >= ?`).get(since);
    return { since, overall, byDay, byModel };
}

function recentUsage(opts = 100) {
    const o = typeof opts === 'number' ? { limit: opts } : (opts || {});
    const limit = Math.min(1000, Math.max(1, parseInt(o.limit, 10) || 100));
    const where = [];
    const params = [];
    if (o.keyId) { where.push('key_id = ?'); params.push(String(o.keyId)); }
    if (o.status === 'error') { where.push("status != 'ok'"); }
    else if (o.status && o.status !== 'all') { where.push('status = ?'); params.push(String(o.status)); }
    if (o.model) { where.push('(model = ? OR target = ?)'); params.push(String(o.model), String(o.model)); }
    if (o.engine) { where.push('engine = ?'); params.push(String(o.engine)); }
    if (o.q) {
        const like = `%${String(o.q).trim()}%`;
        where.push('(model LIKE ? OR target LIKE ? OR error LIKE ? OR ip LIKE ? OR account LIKE ?)');
        params.push(like, like, like, like, like);
    }
    const sql = `SELECT * FROM usage ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
    params.push(limit);
    return open().prepare(sql).all(...params);
}

function pruneUsage(keepDays = 120) {
    open().prepare('DELETE FROM usage WHERE ts < ?').run(Date.now() - keepDays * 86400000);
}

module.exports = {
    DATA_DIR, DB_FILE, DEFAULT_CONFIG, DEFAULT_LIMITS, EFFORTS,
    open, close, getConfig, setConfig, getConfigVersion,
    parseThaiDateTime, toThaiIso,
    hashKey, createKey, getKey, findKeyBySecret, listKeys, updateKey, rotateKey, deleteKey, touchKey, sanitizeKeyInput,
    recordUsage, keyTotals, usageSummary, recentUsage, pruneUsage, startOfDay, startOfMonth
};
