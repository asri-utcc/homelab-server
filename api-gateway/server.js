'use strict';
/**
 * 🔑 Homelab AI Gateway v2 — Dynamic & Resilient Multi-Provider AI Gateway
 *
 * Public API  (127.0.0.1 + 172.17.0.1 : 8097) — ต้องมี API key
 *   GET  /v1/models · GET /v1/models/:id · POST /v1/chat/completions (OpenAI) · POST /v1/messages (Anthropic)
 *   GET  /v1/usage · GET /v1/catalog (public) · GET /health · GET /ready
 * Admin       (127.0.0.1 + 172.17.0.1 : 8098) — ผ่าน Caddy /gateway/ + ตรวจ session ของ lab-dashboard ซ้ำเอง
 *   หน้า UI + /admin/api/* (Keys, Models, Dynamic Upstreams, Aliases, Pricing, Playground, Circuit Breakers, Logs)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const store = require('./lib/store');
const catalog = require('./lib/catalog');
const engines = require('./lib/engines');
const exposure = require('./lib/exposure');
const upstreamsLib = require('./lib/upstreams');
const health = require('./lib/health');

const PORT = parseInt(process.env.GATEWAY_PORT || '8097', 10);
const ADMIN_PORT = parseInt(process.env.GATEWAY_ADMIN_PORT || '8098', 10);
const HOSTS = (process.env.GATEWAY_HOSTS || '127.0.0.1,172.17.0.1').split(',').map((s) => s.trim()).filter(Boolean);
const DASHBOARD = catalog.DASHBOARD;
const PUBLIC_DIR = path.join(__dirname, 'public');
const NOTIFY = process.env.GATEWAY_NOTIFY || '/home/dev/projects/notify-telegram.py';
const MAX_BODY = 10 * 1024 * 1024;
const STARTED_AT = Date.now();

store.open();

// ── utils ───────────────────────────────────────────────
function sendJson(res, status, obj, extra = {}) {
    if (res.headersSent) { try { res.end(); } catch (_) { /* ignore */ } return; }
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
    res.end(body);
}

function apiError(res, status, message, type = 'invalid_request_error', code = null, extra = {}) {
    sendJson(res, status, { error: { message, type, code } }, extra);
}

function makeReqId() {
    return 'req_' + crypto.randomBytes(8).toString('hex');
}

function readBody(req, limit = MAX_BODY) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (c) => {
            size += c.length;
            if (size > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            if (!raw) return resolve({});
            try { resolve(JSON.parse(raw)); } catch (_) { reject(Object.assign(new Error('invalid JSON body'), { status: 400 })); }
        });
        req.on('error', reject);
    });
}

function clientIp(req) {
    const remote = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim().replace(/^::ffff:/, '');
    if ((remote === '127.0.0.1' || remote === '::1') && xff) return xff;
    return remote;
}

function ipv4ToInt(ip) {
    const p = ip.split('.').map(Number);
    if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
    return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
function inCidr(ip, cidr) {
    const [base, bitsStr] = cidr.split('/');
    if (!bitsStr) return ip === base;
    const a = ipv4ToInt(ip);
    const b = ipv4ToInt(base);
    if (a === null || b === null) return false;
    const bits = parseInt(bitsStr, 10);
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (a & mask) === (b & mask);
}
const PRIVATE_NETS = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10'];
function isPrivateIp(ip) {
    if (ip === '::1') return true;
    if (/^fd7a:115c:a1e0:/i.test(ip)) return true; // Tailscale IPv6
    return PRIVATE_NETS.some((c) => inCidr(ip, c));
}

function notify(html) {
    execFile('/usr/bin/python3', [NOTIFY, html], { timeout: 20000 }, () => {});
}
const alertedToday = new Map();
function alertOnce(id, html) {
    const day = new Date().toDateString();
    if (alertedToday.get(id) === day) return;
    if (alertedToday.size > 500) {
        for (const [k, v] of alertedToday.entries()) if (v !== day) alertedToday.delete(k);
    }
    alertedToday.set(id, day);
    notify(html);
}
function esc(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

// ── brute-force guard (bounded memory) ──────────────────
const authFails = new Map(); // ip → { n, first, bannedUntil }
const MAX_AUTH_FAIL_ENTRIES = 5000;
function isBanned(ip) {
    const f = authFails.get(ip);
    return Boolean(f && f.bannedUntil && f.bannedUntil > Date.now());
}
function noteAuthFail(ip) {
    const now = Date.now();
    if (authFails.size >= MAX_AUTH_FAIL_ENTRIES) {
        for (const [k, v] of authFails.entries()) {
            if ((!v.bannedUntil || v.bannedUntil <= now) && now - v.first > 60000) authFails.delete(k);
        }
        if (authFails.size >= MAX_AUTH_FAIL_ENTRIES) {
            const oldest = authFails.keys().next().value;
            if (oldest) authFails.delete(oldest);
        }
    }
    let f = authFails.get(ip);
    if (!f || now - f.first > 60000) f = { n: 0, first: now, bannedUntil: 0 };
    f.n += 1;
    if (f.n >= 10) {
        f.bannedUntil = now + 15 * 60000;
        alertOnce(`ban:${ip}`, `🚫 <b>AI Gateway</b>: แบน IP <code>${esc(ip)}</code> 15 นาที (ใส่ API key ผิด ${f.n} ครั้งใน 1 นาที)`);
    }
    authFails.set(ip, f);
}

// ── rate limit / concurrency ────────────────────────────
const rpmWindows = new Map(); // keyId → [ts...]
const keyActive = new Map();
function checkRpm(key) {
    const now = Date.now();
    const arr = (rpmWindows.get(key.id) || []).filter((t) => now - t < 60000);
    if (key.limits.rpm > 0 && arr.length >= key.limits.rpm) {
        rpmWindows.set(key.id, arr);
        return Math.ceil((60000 - (now - arr[0])) / 1000);
    }
    arr.push(now);
    rpmWindows.set(key.id, arr);
    return 0;
}

class Semaphore {
    constructor(getMax) { this.getMax = getMax; this.active = 0; this.queue = []; }
    acquire(timeoutMs, signal) {
        return new Promise((resolve, reject) => {
            const tryTake = () => {
                if (this.active < this.getMax()) { this.active += 1; resolve(() => this.release()); return true; }
                return false;
            };
            if (tryTake()) return;
            const entry = { tryTake, timer: null };
            entry.timer = setTimeout(() => {
                this.queue = this.queue.filter((e) => e !== entry);
                reject(Object.assign(new Error('server busy (queue timeout)'), { status: 503 }));
            }, timeoutMs);
            if (signal) signal.addEventListener('abort', () => {
                clearTimeout(entry.timer);
                this.queue = this.queue.filter((e) => e !== entry);
                reject(Object.assign(new Error('client aborted'), { status: 499 }));
            }, { once: true });
            this.queue.push(entry);
        });
    }
    release() {
        this.active = Math.max(0, this.active - 1);
        while (this.queue.length) {
            const e = this.queue[0];
            if (!e.tryTake()) break;
            clearTimeout(e.timer);
            this.queue.shift();
        }
    }
    get waiting() { return this.queue.length; }
}

let cfgCache = { at: 0, ver: -1, v: store.getConfig() };
function cfg() {
    const ver = store.getConfigVersion();
    if (ver !== cfgCache.ver || Date.now() - cfgCache.at > 5000) cfgCache = { at: Date.now(), ver, v: store.getConfig() };
    return cfgCache.v;
}
const cliSem = new Semaphore(() => cfg().maxConcurrentCli);
const paidSem = new Semaphore(() => cfg().maxConcurrentPaid);
const upstreamSem = new Semaphore(() => cfg().maxConcurrentUpstream || 8);

function semaphoreFor(cand) {
    if (cand.engine === 'deepseek') return paidSem;
    if (cand.engine === 'openai-compat') return upstreamSem;
    return cliSem;
}

// ── auth ────────────────────────────────────────────────
function extractSecret(req) {
    const auth = String(req.headers.authorization || '');
    const m = /^Bearer\s+(\S+)/i.exec(auth);
    if (m) return m[1];
    if (req.headers['x-api-key']) return String(req.headers['x-api-key']).trim();
    return null;
}

function authenticate(req, res, ip, anthropic = false) {
    const fail = (status, msg, code) => {
        if (anthropic) sendJson(res, status, { type: 'error', error: { type: code || 'authentication_error', message: msg } });
        else apiError(res, status, msg, status === 401 ? 'authentication_error' : 'permission_error', code);
        return null;
    };
    if (isBanned(ip)) return fail(429, 'Too many failed attempts. Try again later.', 'ip_banned');
    const secret = extractSecret(req);
    const key = secret ? store.findKeyBySecret(secret) : null;
    if (!key) { noteAuthFail(ip); return fail(401, 'Invalid API key', 'invalid_api_key'); }
    if (!key.enabled) return fail(403, 'API key is disabled', 'key_disabled');
    if (key.expiresAt && key.expiresAt < Date.now()) return fail(403, `API key expired at ${key.expiresAtThai} (Thailand time)`, 'key_expired');
    if (key.network === 'tailnet' && !isPrivateIp(ip)) return fail(403, 'This key only works inside the private network / Tailscale', 'network_denied');
    if (key.ipAllowlist.length && !key.ipAllowlist.some((c) => inCidr(ip, c))) return fail(403, `IP ${ip} is not allowed for this key`, 'ip_denied');
    return { key };
}

// ── candidate selection ─────────────────────────────────
function lastUserText(messages) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].role === 'user') return engines.contentToText(messages[i].content);
    }
    return '';
}

const EFFORT_ALIASES = { minimal: 'low', none: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'xhigh' };
function requestEffort(body) {
    const raw = body && (body.reasoning_effort || body.effort || (body.output_config && body.output_config.effort) || (body.reasoning && body.reasoning.effort));
    return raw ? EFFORT_ALIASES[String(raw).toLowerCase()] || null : null;
}

async function syncModels() {
    const c = cfg();
    catalog.setOverrides(c.modelOverrides);
    catalog.setUpstreams(c.customUpstreams);
    engines.setExtraSecrets(upstreamsLib.collectUpstreamSecrets(c.customUpstreams));
    await catalog.ensureModels();
}

function alternativesFor(key, id) {
    const group = (catalog.MODEL_INFO[id] || {}).group;
    const same = catalog.visibleModels(key).filter((m) => m !== id && !catalog.VIRTUAL[m] && (catalog.MODEL_INFO[m] || {}).group === group);
    const alt = same.length ? same : catalog.visibleModels(key).filter((m) => !catalog.VIRTUAL[m]);
    return alt.slice(0, 3);
}

async function selectCandidates(key, modelName, messages, hasImages, bodyEffort = null, hasTools = false) {
    await syncModels();
    const c = cfg();
    const resolved = catalog.resolveModelName(modelName || 'auto', {
        aliases: c.modelAliases || {},
        smartFallback: c.smartModelFallback !== false
    });
    const id = resolved.id;
    const effort = resolved.effort || bodyEffort;
    if (!catalog.MODELS[id] && !catalog.VIRTUAL[id] && !catalog.OFFLINE[id]) {
        return { error: [404, `Model '${modelName}' not found. See GET /v1/models`, 'model_not_found'] };
    }
    if (!catalog.keyAllows(key, id)) return { error: [403, `This API key is not allowed to use '${id}'`, 'model_not_allowed'] };
    if (catalog.OFFLINE[id]) {
        const alt = alternativesFor(key, id);
        return { error: [503, `Model '${id}' is currently offline (${catalog.OFFLINE[id].reasonText}).${alt.length ? ` Try: ${alt.join(', ')}.` : ''} See GET /v1/models`, 'model_offline'] };
    }
    const totals = store.keyTotals(key.id);
    const paidOk = key.allowPaid && (key.limits.paidThbPerMonth <= 0 || totals.paidThbMonth < key.limits.paidThbPerMonth);
    const quota = await catalog.getQuota();
    let maxEffort = key.maxEffort;
    if (catalog.VIRTUAL[id] && effort && catalog.EFFORT_ORDER.indexOf(effort) < catalog.EFFORT_ORDER.indexOf(maxEffort)) maxEffort = effort;
    const opts = {
        effort, maxEffort, quota,
        reservePct: key.reservePct === null || key.reservePct === undefined ? c.reservePct : key.reservePct,
        minBalanceUsd: c.deepseekMinBalanceUsd, isOwner: key.audience === 'owner'
    };
    let list = [];
    let blocked = [];
    let classification = null;
    if (id === 'auto') {
        const r = await catalog.routerCandidates(lastUserText(messages), { key, ...opts, hasImages });
        list = r.candidates;
        classification = r.classification;
        if (!list.length) list = catalog.autoCheapCandidates(key, opts);
    } else if (id === 'auto-cheap') {
        list = catalog.autoCheapCandidates(key, opts);
    } else {
        const r = catalog.candidatesForPublic(id, opts);
        list = r.usable;
        blocked = r.blocked;
    }
    if (!paidOk) list = list.filter((x) => !x.paid);
    if (hasImages) list = list.filter((x) => x.vision);
    // ถ้ามีการส่ง tools มาและเป็น auto/auto-cheap → ดันตัวที่รองรับ tools ขึ้นก่อน (ไม่ตัดทิ้งกรณีระบุรุ่นเองที่รองรับข้อความปกติ)
    if (hasTools && catalog.VIRTUAL[id]) {
        const withTools = list.filter((x) => x.tools);
        if (withTools.length) list = [...withTools, ...list.filter((x) => !x.tools)];
    }

    // กรองผ่าน Smart Circuit Breaker (ข้าม target ที่กำลัง OPEN / cooldown)
    const ranked = health.filterAndRank(list);
    let finalList = ranked.ready;
    if (!finalList.length && ranked.skipped.length) {
        // ทุกตัวติด circuit OPEN → คืน 503 พร้อม retry-after สั้นสุด
        const minRetrySec = Math.max(1, Math.ceil(Math.min(...ranked.skipped.map((s) => s.retryAfterMs || 30000)) / 1000));
        return { error: [503, `All targets for '${id}' are temporarily cooling down due to upstream errors. Retry in ~${minRetrySec}s.`, 'circuit_open', minRetrySec] };
    }
    if (!finalList.length) {
        if (hasImages) return { error: [400, `No vision-capable model available for '${id}'`, 'vision_unsupported'] };
        const reserved = blocked.some((b) => b.why === 'reserved');
        const msg = reserved
            ? `Quota for '${id}' is reserved for the owner (remaining below ${opts.reservePct}%). Try another model or later.`
            : (key.allowPaid && !paidOk ? 'Monthly paid-model budget for this key is exhausted' : `No capacity available for '${id}' right now (quota exhausted).`);
        return { error: [429, msg, reserved ? 'quota_reserved' : 'quota_exhausted'] };
    }
    return { list: finalList, publicId: id, resolvedFrom: resolved.resolvedFrom, resolvedVia: resolved.via, classification };
}

function costThb(cand, usage) {
    if (!cand.paid && cand.engine !== 'deepseek') return 0;
    const c = cfg();
    const known = Object.values(c.prices || {});
    const fallback = known.length ? known.reduce((a, b) => (b.in + b.out > a.in + a.out ? b : a)) : { in: 0, out: 0 };
    const p = (c.prices && (c.prices[cand.model] || c.prices[cand.publicId]))
        || (cand.pricing && (cand.pricing.in > 0 || cand.pricing.out > 0) ? cand.pricing : null)
        || catalog.DISCOVERED_PRICING[cand.publicId]
        || fallback;
    return ((usage.in * p.in + usage.out * p.out) / 1e6) * c.usdThb;
}

function checkKeyLimits(key) {
    const t = store.keyTotals(key.id);
    const L = key.limits;
    if (L.reqPerDay > 0 && t.reqToday >= L.reqPerDay) return [429, `Daily request limit reached (${L.reqPerDay})`, 'daily_requests_exceeded'];
    if (L.tokensPerDay > 0 && t.tokensToday >= L.tokensPerDay) return [429, `Daily token limit reached (${L.tokensPerDay})`, 'daily_tokens_exceeded'];
    const warn = (metric, used, lim) => {
        if (lim > 0 && used >= lim * 0.8) alertOnce(`warn:${key.id}:${metric}`, `⚠️ <b>AI Gateway</b>: key <b>${esc(key.name)}</b> ใช้ ${metric} ไปแล้ว ${Math.round(used)}/${lim} (≥80%)`);
    };
    warn('requests วันนี้', t.reqToday, L.reqPerDay);
    warn('tokens วันนี้', t.tokensToday, L.tokensPerDay);
    warn('งบโมเดลจ่ายเงินเดือนนี้ (฿)', t.paidThbMonth, L.paidThbPerMonth);
    return null;
}

// ── Warm Classroom Session Map (agy conversation continuity) ──
const agySessions = new Map();
const AGY_SESSION_TTL_MS = 45 * 60 * 1000;
function getAgySession(keyId, sessionId) {
    if (!sessionId) return null;
    const k = `${keyId}:${sessionId}`;
    const s = agySessions.get(k);
    if (!s) return null;
    if (Date.now() - s.updatedAt > AGY_SESSION_TTL_MS) { agySessions.delete(k); return null; }
    return s;
}
function saveAgySession(keyId, sessionId, data) {
    if (!sessionId || !data || !data.conversationId) return;
    if (agySessions.size > 200) {
        const now = Date.now();
        for (const [k, v] of agySessions.entries()) if (now - v.updatedAt > AGY_SESSION_TTL_MS) agySessions.delete(k);
    }
    agySessions.set(`${keyId}:${sessionId}`, { ...data, updatedAt: Date.now() });
}

/**
 * แกนกลาง: รันคำขอกับ candidate ตามลำดับ + circuit breaker + failover (ก่อนเริ่มส่งข้อความ)
 */
async function execute(key, sel, reqBody, ip, hooks, signal) {
    const c = cfg();
    const started = Date.now();
    let lastErr = null;
    let startedStream = false;
    const tried = [];
    const sessionId = reqBody._sessionId || null;
    const existingSess = sessionId ? getAgySession(key.id, sessionId) : null;
    const ordered = sel.list.slice(0, 6);
    if (existingSess) {
        const idx = ordered.findIndex((x) => x.engine === 'agy' && x.account === existingSess.account && x.model === existingSess.model);
        if (idx > 0) ordered.unshift(ordered.splice(idx, 1)[0]);
    }
    for (const cand of ordered) {
        tried.push(`${cand.engine}:${cand.model}@${cand.account}`);
        const sem = semaphoreFor(cand);
        let release;
        try {
            release = await sem.acquire(c.queueTimeoutSec * 1000, signal);
        } catch (e) {
            lastErr = e;
            break;
        }
        const t0 = Date.now();
        const reuseConvId = (existingSess && cand.engine === 'agy' && cand.account === existingSess.account && cand.model === existingSess.model)
            ? existingSess.conversationId
            : null;
        health.markProbeStart(cand, c.jobTimeoutSec * 1000);
        // ตัด tools เฉพาะเมื่อ candidate นี้ไม่รองรับ tools
        const bodyForCand = (reqBody.tools && !cand.tools)
            ? (() => { const b = { ...reqBody }; delete b.tools; delete b.tool_choice; delete b.parallel_tool_calls; return b; })()
            : reqBody;
        try {
            const result = await engines.run(cand, bodyForCand, {
                signal, timeoutMs: c.jobTimeoutSec * 1000,
                agyConversationId: reuseConvId,
                onDelta: (d) => {
                    if (!startedStream) { startedStream = true; hooks.onStart && hooks.onStart(cand); }
                    hooks.onDelta && hooks.onDelta(d);
                },
                onRawChunk: (chunk) => {
                    if (!startedStream) { startedStream = true; hooks.onStart && hooks.onStart(cand); }
                    hooks.onRaw && hooks.onRaw(chunk);
                }
            });
            const durMs = Date.now() - t0;
            health.recordSuccess(cand, durMs);
            if (cand.engine === 'agy' && sessionId && result.conversationId) {
                saveAgySession(key.id, sessionId, { conversationId: result.conversationId, account: cand.account, model: cand.model });
            }
            if (cand.engine === 'agy') {
                const chars = reqBody.messages.reduce((n, m) => n + engines.contentToText(m.content).length, 0);
                result.usage = { in: Math.max(1, Math.ceil(chars / 4)), out: result.usage.out, engineIn: result.usage.in };
            }
            const cost = costThb(cand, result.usage);
            if (key.id !== '__playground__') {
                store.recordUsage({ keyId: key.id, model: sel.publicId, target: cand.model, engine: cand.engine, account: cand.account, status: 'ok', http: 200, inTok: result.usage.in, outTok: result.usage.out, costThb: cost, ms: durMs, ip });
            }
            if (cand.engine === 'agy' || cand.engine === 'claude') catalog.invalidateQuota();
            return { ok: true, cand, result, ms: Date.now() - started, tried, failovers: tried.length - 1, sessionReused: Boolean(reuseConvId) };
        } catch (e) {
            const durMs = Date.now() - t0;
            lastErr = e;
            health.recordFailure(cand, e, c.circuitBreaker);
            if (reuseConvId) agySessions.delete(`${key.id}:${sessionId}`);
            if (key.id !== '__playground__') {
                store.recordUsage({ keyId: key.id, model: sel.publicId, target: cand.model, engine: cand.engine, account: cand.account, status: e.status === 499 ? 'aborted' : 'error', http: e.status || 502, ms: durMs, ip, error: e.message });
            }
            if (e.status === 499 || startedStream || !e.retryable) break;
        } finally {
            release();
        }
    }
    return { ok: false, error: lastErr, startedStream, tried, failovers: Math.max(0, tried.length - 1) };
}

// ── OpenAI-compatible handlers ──────────────────────────
function normalizeMessages(messages) {
    if (!Array.isArray(messages) || !messages.length) return null;
    const out = [];
    for (const m of messages.slice(-100)) {
        if (!m || typeof m !== 'object') return null;
        const role = ['system', 'developer', 'user', 'assistant', 'tool'].includes(m.role) ? m.role : 'user';
        const msg = { role, content: m.content == null ? '' : m.content };
        if (m.name) msg.name = String(m.name).slice(0, 64);
        if (m.tool_calls) msg.tool_calls = m.tool_calls;
        if (m.tool_call_id) msg.tool_call_id = m.tool_call_id;
        out.push(msg);
    }
    return out;
}

function hasImageParts(messages) {
    return messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p && (p.type === 'image_url' || p.type === 'image')));
}

async function handleChatCompletions(req, res, key, ip, reqId) {
    let body;
    try { body = await readBody(req); } catch (e) { return apiError(res, e.status || 400, e.message); }
    const messages = normalizeMessages(body.messages);
    if (!messages) return apiError(res, 400, "'messages' must be a non-empty array");
    const lim = checkKeyLimits(key);
    if (lim) return apiError(res, lim[0], lim[1], 'rate_limit_error', lim[2]);
    const hasImages = hasImageParts(messages);
    const hasTools = Boolean(Array.isArray(body.tools) && body.tools.length);
    const sel = await selectCandidates(key, body.model, messages, hasImages, requestEffort(body), hasTools);
    if (sel.error) {
        const extra = sel.error[3] ? { 'retry-after': String(sel.error[3]) } : {};
        return apiError(res, sel.error[0], sel.error[1], sel.error[0] === 429 ? 'rate_limit_error' : sel.error[0] === 503 ? 'api_error' : 'invalid_request_error', sel.error[2], extra);
    }
    const ctrl = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
    const id = 'chatcmpl-' + crypto.randomBytes(12).toString('hex');
    const created = Math.floor(Date.now() / 1000);
    const sessionRaw = body.session_id || req.headers['x-gateway-session'] || null;
    const _sessionId = sessionRaw ? String(sessionRaw).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) : null;
    const reqBody = { ...body, messages, _sessionId };
    const stream = Boolean(body.stream);
    const includeUsage = Boolean(body.stream_options && body.stream_options.include_usage);
    store.touchKey(key.id);
    if (stream) {
        let ping = null;
        const headers = {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache',
            connection: 'keep-alive',
            'x-accel-buffering': 'no',
            'x-request-id': reqId
        };
        if (sel.resolvedFrom) headers['x-gateway-resolved-model'] = sel.publicId;
        res.writeHead(200, headers);
        res.write(': connected\n\n');
        ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) { /* closed */ } }, 15000);
        const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: sel.publicId, choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
        const out = await execute(key, sel, reqBody, ip, {
            onStart: (cand) => res.write(chunk({ role: 'assistant', content: '' }, null, { system_fingerprint: `${cand.engine}:${cand.model}` })),
            onDelta: (d) => res.write(chunk({ content: d })),
            onRaw: (raw) => res.write(chunk(raw))
        }, ctrl.signal);
        clearInterval(ping);
        if (out.ok) {
            const finish = out.result.toolCalls && out.result.toolCalls.length ? 'tool_calls' : out.result.finish || 'stop';
            res.write(chunk({}, finish));
            if (includeUsage) res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: sel.publicId, choices: [], usage: { prompt_tokens: out.result.usage.in, completion_tokens: out.result.usage.out, total_tokens: out.result.usage.in + out.result.usage.out } })}\n\n`);
        } else {
            const e = out.error || {};
            res.write(`data: ${JSON.stringify({ error: { message: e.message || 'upstream error', type: 'api_error', code: e.status === 503 ? 'server_busy' : 'upstream_error' } })}\n\n`);
        }
        res.write('data: [DONE]\n\n');
        res.end();
        return;
    }
    const out = await execute(key, sel, reqBody, ip, {}, ctrl.signal);
    if (!out.ok) {
        const e = out.error || {};
        const status = e.status === 503 ? 503 : e.status === 504 ? 504 : e.status === 400 ? 400 : 502;
        return apiError(res, status, e.message || 'upstream error', 'api_error', status === 503 ? 'server_busy' : 'upstream_error', { 'x-request-id': reqId });
    }
    const msg = { role: 'assistant', content: out.result.text };
    if (out.result.reasoning) msg.reasoning_content = out.result.reasoning;
    let finish = out.result.finish || 'stop';
    if (out.result.toolCalls && out.result.toolCalls.length) { msg.tool_calls = out.result.toolCalls; finish = 'tool_calls'; }
    const respHeaders = {
        'x-request-id': reqId,
        'x-gateway-target': `${out.cand.engine}/${out.cand.model}`,
        'x-gateway-effort': out.cand.effort || 'n/a',
        'x-gateway-ms': String(out.ms),
        'x-gateway-failovers': String(out.failovers || 0),
        'x-gateway-session-reused': out.sessionReused ? '1' : '0'
    };
    if (sel.resolvedFrom) respHeaders['x-gateway-resolved-model'] = sel.publicId;
    sendJson(res, 200, {
        id, object: 'chat.completion', created, model: sel.publicId,
        system_fingerprint: `${out.cand.engine}:${out.cand.model}`,
        choices: [{ index: 0, message: msg, finish_reason: finish }],
        usage: { prompt_tokens: out.result.usage.in, completion_tokens: out.result.usage.out, total_tokens: out.result.usage.in + out.result.usage.out }
    }, respHeaders);
}

// ── Anthropic Messages API (รองรับ Tool Calling + Session ID ครบ) ──
function anthropicToOpenAI(body) {
    const messages = [];
    if (body.system) {
        const sys = Array.isArray(body.system) ? body.system.map((b) => b.text || '').join('\n') : String(body.system);
        if (sys.trim()) messages.push({ role: 'system', content: sys });
    }
    for (const m of Array.isArray(body.messages) ? body.messages : []) {
        if (typeof m.content === 'string') { messages.push({ role: m.role, content: m.content }); continue; }
        const parts = [];
        const toolCalls = [];
        const toolResults = [];
        for (const b of m.content || []) {
            if (!b) continue;
            if (b.type === 'text') parts.push({ type: 'text', text: b.text || '' });
            else if (b.type === 'image' && b.source && b.source.type === 'base64') {
                parts.push({ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } });
            } else if (b.type === 'tool_use' && m.role === 'assistant') {
                toolCalls.push({
                    id: b.id || ('call_' + crypto.randomBytes(6).toString('hex')),
                    type: 'function',
                    function: { name: b.name || '', arguments: typeof b.input === 'string' ? b.input : JSON.stringify(b.input || {}) }
                });
            } else if (b.type === 'tool_result') {
                toolResults.push({
                    role: 'tool',
                    tool_call_id: b.tool_use_id || 'call_0',
                    content: engines.contentToText(b.content)
                });
            }
        }
        if (toolResults.length) {
            for (const tr of toolResults) messages.push(tr);
            if (parts.length) messages.push({ role: m.role, content: parts });
        } else {
            const msg = { role: m.role, content: parts.length ? parts : '' };
            if (toolCalls.length) msg.tool_calls = toolCalls;
            messages.push(msg);
        }
    }
    const out = {
        model: body.model,
        messages,
        max_tokens: body.max_tokens,
        temperature: body.temperature,
        top_p: body.top_p,
        stop: body.stop_sequences,
        session_id: body.session_id
    };
    if (Array.isArray(body.tools) && body.tools.length) {
        out.tools = body.tools.map((t) => ({
            type: 'function',
            function: { name: t.name, description: t.description || '', parameters: t.input_schema || { type: 'object', properties: {} } }
        }));
    }
    if (body.tool_choice && typeof body.tool_choice === 'object') {
        if (body.tool_choice.type === 'auto') out.tool_choice = 'auto';
        else if (body.tool_choice.type === 'any') out.tool_choice = 'required';
        else if (body.tool_choice.type === 'none') out.tool_choice = 'none';
        else if (body.tool_choice.type === 'tool' && body.tool_choice.name) out.tool_choice = { type: 'function', function: { name: body.tool_choice.name } };
    }
    return out;
}

function safeJsonParse(str) {
    if (str && typeof str === 'object') return str;
    try { return JSON.parse(String(str || '{}')); } catch (_) { return { raw: String(str || '') }; }
}

async function handleAnthropicMessages(req, res, key, ip, reqId) {
    const aErr = (status, message, type = 'invalid_request_error', extra = {}) => sendJson(res, status, { type: 'error', error: { type, message } }, { 'x-request-id': reqId, ...extra });
    let raw;
    try { raw = await readBody(req); } catch (e) { return aErr(e.status || 400, e.message); }
    const body = anthropicToOpenAI(raw);
    const messages = normalizeMessages(body.messages);
    if (!messages) return aErr(400, "'messages' must be a non-empty array");
    const lim = checkKeyLimits(key);
    if (lim) return aErr(lim[0], lim[1], 'rate_limit_error');
    const hasTools = Boolean(Array.isArray(body.tools) && body.tools.length);
    const sel = await selectCandidates(key, body.model, messages, hasImageParts(messages), requestEffort(raw), hasTools);
    if (sel.error) {
        const extra = sel.error[3] ? { 'retry-after': String(sel.error[3]) } : {};
        return aErr(sel.error[0], sel.error[1], sel.error[0] === 429 ? 'rate_limit_error' : sel.error[0] === 404 ? 'not_found_error' : sel.error[0] === 503 ? 'overloaded_error' : 'invalid_request_error', extra);
    }
    const ctrl = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
    const id = 'msg_' + crypto.randomBytes(12).toString('hex');
    const sessionRaw = body.session_id || req.headers['x-gateway-session'] || null;
    const _sessionId = sessionRaw ? String(sessionRaw).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) : null;
    const reqBody = { ...body, messages, _sessionId };
    store.touchKey(key.id);
    const stopMap = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use' };
    if (raw.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-request-id': reqId });
        const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        const ping = setInterval(() => { try { ev('ping', {}); } catch (_) { /* closed */ } }, 15000);
        let textBlockStarted = false;
        let msgStarted = false;
        const ensureMsgStart = () => {
            if (msgStarted) return;
            msgStarted = true;
            ev('message_start', { message: { id, type: 'message', role: 'assistant', model: sel.publicId, content: [], stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 } } });
        };
        const out = await execute(key, sel, reqBody, ip, {
            onStart: () => { ensureMsgStart(); },
            onDelta: (d) => {
                ensureMsgStart();
                if (!textBlockStarted) { textBlockStarted = true; ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }); }
                ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: d } });
            }
        }, ctrl.signal);
        clearInterval(ping);
        if (out.ok) {
            ensureMsgStart();
            let blockIdx = 0;
            if (textBlockStarted) { ev('content_block_stop', { index: 0 }); blockIdx = 1; }
            const tcs = (out.result.toolCalls || []).filter(Boolean);
            for (const tc of tcs) {
                const tcId = tc.id || ('toolu_' + crypto.randomBytes(6).toString('hex'));
                const name = (tc.function && tc.function.name) || '';
                const argsStr = (tc.function && tc.function.arguments) || '{}';
                ev('content_block_start', { index: blockIdx, content_block: { type: 'tool_use', id: tcId, name, input: {} } });
                ev('content_block_delta', { index: blockIdx, delta: { type: 'input_json_delta', partial_json: argsStr } });
                ev('content_block_stop', { index: blockIdx });
                blockIdx += 1;
            }
            const sr = tcs.length ? 'tool_use' : (stopMap[out.result.finish] || 'end_turn');
            ev('message_delta', { delta: { stop_reason: sr }, usage: { input_tokens: out.result.usage.in, output_tokens: out.result.usage.out } });
            ev('message_stop', {});
        } else {
            ev('error', { error: { type: 'api_error', message: (out.error && out.error.message) || 'upstream error' } });
        }
        res.end();
        return;
    }
    const out = await execute(key, sel, reqBody, ip, {}, ctrl.signal);
    if (!out.ok) return aErr((out.error && out.error.status === 503) ? 529 : 502, (out.error && out.error.message) || 'upstream error', 'api_error');
    const content = [];
    if (out.result.text) content.push({ type: 'text', text: out.result.text });
    const tcs = (out.result.toolCalls || []).filter(Boolean);
    for (const tc of tcs) {
        content.push({
            type: 'tool_use',
            id: tc.id || ('toolu_' + crypto.randomBytes(6).toString('hex')),
            name: (tc.function && tc.function.name) || '',
            input: safeJsonParse(tc.function && tc.function.arguments)
        });
    }
    if (!content.length) content.push({ type: 'text', text: '' });
    sendJson(res, 200, {
        id, type: 'message', role: 'assistant', model: sel.publicId,
        content,
        stop_reason: tcs.length ? 'tool_use' : (stopMap[out.result.finish] || 'end_turn'),
        stop_sequence: null,
        usage: { input_tokens: out.result.usage.in, output_tokens: out.result.usage.out }
    }, { 'x-request-id': reqId, 'x-gateway-target': `${out.cand.engine}/${out.cand.model}`, 'x-gateway-ms': String(out.ms) });
}

// ── public server ───────────────────────────────────────
const PUBLIC_HTML_SECURITY_HEADERS = Object.freeze({
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'cross-origin-opener-policy': 'same-origin',
    'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'"
});

function corsHeaders(req) {
    return {
        'access-control-allow-origin': req.headers.origin || '*',
        'access-control-allow-headers': 'authorization, content-type, x-api-key, anthropic-version, x-gateway-session, x-request-id',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-max-age': '86400'
    };
}

function servePublicHtml(req, res, filename) {
    res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
        ...PUBLIC_HTML_SECURITY_HEADERS
    });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(path.join(PUBLIC_DIR, filename)).pipe(res);
}

function formatOpenAIModel(m, key) {
    return {
        id: m.id, object: 'model', created: 1795900000, owned_by: m.provider,
        name: m.label, group: m.group, efforts: m.efforts, default_effort: m.defaultEffort,
        max_effort_for_key: key.maxEffort, vision: m.vision, function_calling: m.tools,
        paid: m.paid, discovered: m.discovered, upstream: m.upstream, description: m.desc
    };
}

async function handlePublic(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const ip = clientIp(req);
    const reqId = String(req.headers['x-request-id'] || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) || makeReqId();
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-request-id', reqId);

    if (p === '/' && (req.method === 'GET' || req.method === 'HEAD')) return servePublicHtml(req, res, 'landing.html');
    if (p === '/docs.html' && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(301, { location: '/docs' }); return res.end(); }
    if (p === '/docs' && (req.method === 'GET' || req.method === 'HEAD')) return servePublicHtml(req, res, 'docs.html');
    if (p === '/favicon.ico' && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(204, { 'cache-control': 'public, max-age=86400' }); return res.end(); }
    if (p === '/robots.txt' && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' });
        return res.end('User-agent: *\nDisallow: /v1/\n');
    }
    for (const [k, v] of Object.entries(corsHeaders(req))) res.setHeader(k, v);
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    if (p === '/v1/catalog' && req.method === 'GET') {
        const c = cfg();
        await syncModels();
        const quota = await catalog.getQuota();
        const includeOffline = url.searchParams.get('include_offline') === '1';
        return sendJson(res, 200, {
            object: 'catalog', updatedAt: new Date().toISOString(), timezone: 'Asia/Bangkok',
            groups: catalog.GROUPS, efforts: catalog.EFFORT_INFO,
            aliases: Object.keys(c.modelAliases || {}),
            models: catalog.describeModels({ quota, reservePct: c.reservePct, minBalanceUsd: c.deepseekMinBalanceUsd, includeOffline }).map(({ via, ...m }) => m)
        }, { 'cache-control': 'public, max-age=60' });
    }
    if (p === '/health' || p === '/ready') {
        const hc = health.snapshot();
        return sendJson(res, 200, {
            ok: true, service: 'homelab-ai-gateway', version: 2,
            uptimeSec: Math.floor((Date.now() - STARTED_AT) / 1000),
            docs: 'OpenAI-compatible: POST /v1/chat/completions · Anthropic-compatible: POST /v1/messages',
            models: Object.keys(catalog.MODELS).length,
            openCircuits: hc.openCount,
            queue: { cli: cliSem.active, cliWaiting: cliSem.waiting, paid: paidSem.active, upstream: upstreamSem.active, upstreamWaiting: upstreamSem.waiting }
        });
    }
    if (!p.startsWith('/v1/')) {
        return apiError(res, 404, `Not found: ${p}`, 'invalid_request_error', 'not_found');
    }
    const anthropic = p === '/v1/messages';
    const auth = authenticate(req, res, ip, anthropic);
    if (!auth) return;
    const { key } = auth;

    if (p === '/v1/models' && req.method === 'GET') {
        await syncModels();
        const allowed = new Set(catalog.visibleModels(key));
        const data = catalog.describeModels()
            .filter((m) => allowed.has(m.id) && !catalog.OFFLINE[m.id])
            .map((m) => formatOpenAIModel(m, key));
        return sendJson(res, 200, { object: 'list', data });
    }
    const singleModelMatch = /^\/v1\/models\/([^/]+)$/.exec(p);
    if (singleModelMatch && req.method === 'GET') {
        await syncModels();
        const requested = decodeURIComponent(singleModelMatch[1]);
        const c = cfg();
        const resolved = catalog.resolveModelName(requested, { aliases: c.modelAliases || {}, smartFallback: c.smartModelFallback !== false });
        const m = catalog.describeModels().find((x) => x.id === resolved.id && !catalog.OFFLINE[x.id]);
        if (!m || !catalog.keyAllows(key, m.id)) return apiError(res, 404, `Model '${requested}' not found`, 'invalid_request_error', 'model_not_found');
        return sendJson(res, 200, formatOpenAIModel(m, key));
    }
    if (p === '/v1/usage' && req.method === 'GET') {
        await syncModels();
        const t = store.keyTotals(key.id);
        return sendJson(res, 200, { key: { id: key.id, name: key.name, prefix: key.prefix, expiresAt: key.expiresAt, expiresAtThai: key.expiresAtThai, timezone: 'Asia/Bangkok' }, limits: key.limits, usage: t, models: catalog.visibleModels(key) });
    }
    if (req.method !== 'POST' || (p !== '/v1/chat/completions' && p !== '/v1/messages')) {
        return apiError(res, 404, `Unknown endpoint ${req.method} ${p}`, 'invalid_request_error', 'not_found');
    }
    const wait = checkRpm(key);
    if (wait) return apiError(res, 429, `Rate limit: ${key.limits.rpm} requests/minute`, 'rate_limit_error', 'rpm_exceeded', { 'retry-after': String(wait) });
    const active = keyActive.get(key.id) || 0;
    if (key.limits.maxConcurrent > 0 && active >= key.limits.maxConcurrent) {
        return apiError(res, 429, `Too many concurrent requests for this key (max ${key.limits.maxConcurrent})`, 'rate_limit_error', 'concurrency_exceeded');
    }
    keyActive.set(key.id, active + 1);
    try {
        if (anthropic) await handleAnthropicMessages(req, res, key, ip, reqId);
        else await handleChatCompletions(req, res, key, ip, reqId);
    } finally {
        keyActive.set(key.id, Math.max(0, (keyActive.get(key.id) || 1) - 1));
    }
}

// ── admin server ────────────────────────────────────────
async function adminAuthorized(req) {
    const remote = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    if (process.env.GATEWAY_ADMIN_LOCAL_TRUST === '1' && (remote === '127.0.0.1' || remote === '::1') && !req.headers['x-forwarded-for']) return { user: 'local' };
    const cookie = req.headers.cookie;
    if (!cookie) return null;
    const sess = await new Promise((resolve) => {
        const r = http.get(`${DASHBOARD}/api/session`, { headers: { cookie }, timeout: 5000 }, (resp) => {
            let b = '';
            resp.on('data', (c) => { b += c; });
            resp.on('end', () => { try { resolve(JSON.parse(b)); } catch (_) { resolve(null); } });
        });
        r.on('timeout', () => r.destroy());
        r.on('error', () => resolve(null));
    });
    if (!sess || !sess.authenticated || sess.role === 'family') return null;
    return { user: sess.user || 'admin' };
}

function publicKeyView(k) {
    return { ...k, usage: store.keyTotals(k.id), subscriptionWarning: k.audience === 'shared' && (k.models.includes('*') || k.models.some((m) => (catalog.MODELS[m] && !catalog.MODELS[m].paid) || (catalog.OFFLINE[m] && !catalog.OFFLINE[m].paid) || catalog.VIRTUAL[m])) };
}

function safeConfigForAdmin(c) {
    const upStates = upstreamsLib.getRuntimeStates();
    return {
        ...c,
        customUpstreams: (c.customUpstreams || []).map((u) => upstreamsLib.publicView(u, upStates[u.id] || null))
    };
}

function adminHealthSnapshot() {
    const mem = process.memoryUsage();
    return {
        uptimeSec: Math.floor((Date.now() - STARTED_AT) / 1000),
        memoryMb: { rss: Math.round(mem.rss / 1048576), heapUsed: Math.round(mem.heapUsed / 1048576), heapTotal: Math.round(mem.heapTotal / 1048576) },
        activeChildren: engines.activeChildren.size,
        activeSessions: agySessions.size,
        bannedIps: [...authFails.values()].filter((f) => f.bannedUntil > Date.now()).length,
        queue: { cli: cliSem.active, cliWaiting: cliSem.waiting, paid: paidSem.active, paidWaiting: paidSem.waiting, upstream: upstreamSem.active, upstreamWaiting: upstreamSem.waiting },
        ...health.snapshot()
    };
}

async function adminState() {
    await syncModels();
    const c = store.getConfig();
    const quota = await catalog.getQuota();
    return {
        ok: true,
        config: safeConfigForAdmin(c),
        exposure: await exposure.status(),
        keys: store.listKeys().map(publicKeyView),
        models: catalog.describeModels({ quota, reservePct: c.reservePct, minBalanceUsd: c.deepseekMinBalanceUsd }),
        groups: catalog.GROUPS,
        registry: catalog.modelStatus(),
        upstreamPresets: upstreamsLib.PRESETS,
        effortInfo: catalog.EFFORT_INFO,
        discoveredPricing: catalog.DISCOVERED_PRICING,
        quota,
        health: adminHealthSnapshot(),
        queue: { cli: cliSem.active, cliWaiting: cliSem.waiting, paid: paidSem.active, paidWaiting: paidSem.waiting, upstream: upstreamSem.active, upstreamWaiting: upstreamSem.waiting },
        defaults: store.DEFAULT_LIMITS
    };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

async function handleAdmin(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const who = await adminAuthorized(req);
    if (!who) {
        if (p.startsWith('/admin/api/')) return sendJson(res, 401, { ok: false, error: 'login required' });
        res.writeHead(302, { location: '/login?rd=' + encodeURIComponent('/gateway/') });
        return res.end();
    }
    if (!p.startsWith('/admin/api/')) {
        const file = p === '/' ? 'index.html' : path.basename(p);
        const fp = path.join(PUBLIC_DIR, file);
        if (!fp.startsWith(PUBLIC_DIR) || !fs.existsSync(fp)) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream', 'cache-control': 'no-cache' });
        return fs.createReadStream(fp).pipe(res);
    }
    if (req.method !== 'GET' && req.headers['x-gateway-admin'] !== '1') return sendJson(res, 403, { ok: false, error: 'missing x-gateway-admin header' });
    let body = {};
    if (req.method === 'POST' || req.method === 'PATCH') {
        try { body = await readBody(req, 256 * 1024); } catch (e) { return sendJson(res, e.status || 400, { ok: false, error: e.message }); }
    }
    const keyMatch = /^\/admin\/api\/keys\/([\w-]+)(\/rotate)?$/.exec(p);
    const upMatch = /^\/admin\/api\/upstreams\/([a-z0-9_-]+)(\/test)?$/.exec(p);
    try {
        if (p === '/admin/api/state' && req.method === 'GET') return sendJson(res, 200, await adminState());
        if (p === '/admin/api/health' && req.method === 'GET') return sendJson(res, 200, { ok: true, ...adminHealthSnapshot() });
        if (p === '/admin/api/circuits/reset' && req.method === 'POST') {
            const cleared = health.reset(body.key || '*');
            return sendJson(res, 200, { ok: true, cleared, health: adminHealthSnapshot() });
        }
        if (p === '/admin/api/quota/refresh' && req.method === 'POST') { await catalog.getQuota({ force: true }); return sendJson(res, 200, await adminState()); }
        if (p === '/admin/api/models/override' && req.method === 'POST') {
            const id = String(body.id || '').toLowerCase();
            const mode = String(body.mode || '');
            if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(id) || !['on', 'off', 'auto'].includes(mode)) return sendJson(res, 400, { ok: false, error: 'invalid id/mode (mode = on | off | auto)' });
            const next = { ...store.getConfig().modelOverrides };
            if (mode === 'auto') delete next[id]; else next[id] = mode;
            store.setConfig({ modelOverrides: next });
            cfgCache.at = 0;
            catalog.setOverrides(next);
            notify(`🧭 <b>AI Gateway</b>: ${mode === 'on' ? 'บังคับปล่อย' : mode === 'off' ? 'ปิดไม่ปล่อย' : 'คืนค่าอัตโนมัติ'} โมเดล <code>${esc(id)}</code> · โดย ${esc(who.user)}`);
            return sendJson(res, 200, await adminState());
        }
        if (p === '/admin/api/models/refresh' && req.method === 'POST') {
            let scan = null;
            if (body.scan) scan = await catalog.postJson(`${DASHBOARD}/api/model-registry/scan`, {}, 120000);
            catalog.setUpstreams(store.getConfig().customUpstreams);
            await catalog.refreshModels({ force: true });
            await catalog.refreshUpstreams({ force: true });
            await catalog.getQuota({ force: true });
            return sendJson(res, 200, { ...(await adminState()), scanned: Boolean(scan && scan.ok) });
        }
        // ── Dynamic Upstreams CRUD + Test ──
        if (p === '/admin/api/upstreams' && req.method === 'GET') {
            const c = store.getConfig();
            const states = upstreamsLib.getRuntimeStates();
            return sendJson(res, 200, { ok: true, presets: upstreamsLib.PRESETS, upstreams: (c.customUpstreams || []).map((u) => upstreamsLib.publicView(u, states[u.id] || null)) });
        }
        if (p === '/admin/api/upstreams' && req.method === 'POST') {
            const c = store.getConfig();
            const cur = c.customUpstreams || [];
            const id = String(body.id || '').trim().toLowerCase();
            const existing = cur.find((u) => u.id === id) || null;
            const san = upstreamsLib.sanitizeUpstream(body, existing);
            const next = existing ? cur.map((u) => (u.id === id ? san : u)) : [...cur, san];
            store.setConfig({ customUpstreams: next });
            cfgCache.at = 0;
            catalog.setUpstreams(next);
            engines.setExtraSecrets(upstreamsLib.collectUpstreamSecrets(next));
            if (san.enabled) await catalog.refreshUpstreams({ force: true });
            notify(`🔌 <b>AI Gateway</b>: ${existing ? 'อัปเดต' : 'เพิ่ม'} Dynamic Upstream <b>${esc(san.name)}</b> (<code>${esc(san.id)}</code> → <code>${esc(san.baseUrl)}</code>) · โดย ${esc(who.user)}`);
            return sendJson(res, 200, await adminState());
        }
        if (upMatch && upMatch[2] && req.method === 'POST') {
            const id = upMatch[1];
            const c = store.getConfig();
            const u = (c.customUpstreams || []).find((x) => x.id === id);
            if (!u) return sendJson(res, 404, { ok: false, error: 'upstream not found' });
            const probe = await upstreamsLib.probeUpstream(u, 10000);
            if (probe.ok && u.enabled) await catalog.refreshUpstreams({ force: true });
            return sendJson(res, 200, { ok: probe.ok, latencyMs: probe.latencyMs, error: probe.error, modelCount: probe.models.length, models: probe.models.map((m) => m.publicId) });
        }
        if (upMatch && !upMatch[2] && req.method === 'PATCH') {
            const id = upMatch[1];
            const c = store.getConfig();
            const cur = c.customUpstreams || [];
            const existing = cur.find((u) => u.id === id);
            if (!existing) return sendJson(res, 404, { ok: false, error: 'upstream not found' });
            const san = upstreamsLib.sanitizeUpstream({ ...body, id }, existing);
            const next = cur.map((u) => (u.id === id ? san : u));
            store.setConfig({ customUpstreams: next });
            cfgCache.at = 0;
            catalog.setUpstreams(next);
            engines.setExtraSecrets(upstreamsLib.collectUpstreamSecrets(next));
            await catalog.refreshUpstreams({ force: true });
            return sendJson(res, 200, await adminState());
        }
        if (upMatch && !upMatch[2] && req.method === 'DELETE') {
            const id = upMatch[1];
            const c = store.getConfig();
            const next = (c.customUpstreams || []).filter((u) => u.id !== id);
            store.setConfig({ customUpstreams: next });
            cfgCache.at = 0;
            catalog.setUpstreams(next);
            engines.setExtraSecrets(upstreamsLib.collectUpstreamSecrets(next));
            await catalog.refreshUpstreams({ force: true });
            return sendJson(res, 200, await adminState());
        }
        // ── Dynamic Aliases ──
        if (p === '/admin/api/aliases' && req.method === 'POST') {
            const cur = { ...(store.getConfig().modelAliases || {}) };
            if (body.replace && body.aliases && typeof body.aliases === 'object') {
                store.setConfig({ modelAliases: body.aliases });
            } else {
                const alias = String(body.alias || '').trim().toLowerCase();
                const target = String(body.target || '').trim().toLowerCase();
                if (!alias) return sendJson(res, 400, { ok: false, error: 'missing alias' });
                if (!target || body.delete) delete cur[alias];
                else cur[alias] = target;
                store.setConfig({ modelAliases: cur });
            }
            cfgCache.at = 0;
            return sendJson(res, 200, await adminState());
        }
        // ── Dynamic Pricing ──
        if (p === '/admin/api/prices' && req.method === 'POST') {
            const model = String(body.model || '').trim();
            if (!model) return sendJson(res, 400, { ok: false, error: 'missing model' });
            const patch = body.delete ? { [model]: null } : { [model]: { in: Number(body.in) || 0, out: Number(body.out) || 0 } };
            store.setConfig({ prices: patch });
            cfgCache.at = 0;
            return sendJson(res, 200, await adminState());
        }
        // ── Admin Playground (ทดสอบยิงโมเดลสดๆ จากหน้า Admin) ──
        if (p === '/admin/api/playground' && req.method === 'POST') {
            const prompt = String(body.prompt || '').trim();
            if (!prompt) return sendJson(res, 400, { ok: false, error: 'กรุณาใส่ข้อความทดสอบ' });
            const modelName = String(body.model || 'auto').trim();
            const effort = body.effort ? (EFFORT_ALIASES[String(body.effort).toLowerCase()] || null) : null;
            const fakeOwnerKey = {
                id: '__playground__', name: 'Admin Playground', audience: 'owner',
                models: ['*'], allowPaid: true, maxEffort: 'xhigh', reservePct: 0,
                limits: { rpm: 0, reqPerDay: 0, tokensPerDay: 0, paidThbPerMonth: 0, maxConcurrent: 0 }
            };
            const messages = [];
            if (body.system && String(body.system).trim()) messages.push({ role: 'system', content: String(body.system).trim() });
            messages.push({ role: 'user', content: prompt });
            const sel = await selectCandidates(fakeOwnerKey, modelName, messages, false, effort, false);
            if (sel.error) return sendJson(res, sel.error[0], { ok: false, error: sel.error[1], code: sel.error[2] });
            const ctrl = new AbortController();
            res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
            const out = await execute(fakeOwnerKey, sel, { model: modelName, messages, max_tokens: body.max_tokens || 512 }, 'admin-playground', {}, ctrl.signal);
            if (!out.ok) return sendJson(res, 502, { ok: false, error: (out.error && out.error.message) || 'upstream error', tried: out.tried });
            return sendJson(res, 200, {
                ok: true,
                text: out.result.text,
                reasoning: out.result.reasoning || null,
                publicId: sel.publicId,
                resolvedFrom: sel.resolvedFrom || null,
                target: `${out.cand.engine}/${out.cand.model}`,
                account: out.cand.account,
                effort: out.cand.effort || null,
                ms: out.ms,
                failovers: out.failovers || 0,
                tried: out.tried,
                usage: out.result.usage,
                costThb: Math.round(costThb(out.cand, out.result.usage) * 10000) / 10000
            });
        }
        // ── Keys CRUD ──
        if (p === '/admin/api/keys' && req.method === 'POST') {
            const { key, secret } = store.createKey(body);
            notify(`🔑 <b>AI Gateway</b>: สร้าง API key ใหม่ <b>${esc(key.name)}</b> (${key.audience === 'shared' ? 'ให้คนภายนอก' : 'ของเจ้าของ'}) · โมเดล: ${esc(key.models.join(', '))}${key.allowPaid ? ' · อนุญาตจ่ายเงิน' : ''} · โดย ${esc(who.user)}`);
            return sendJson(res, 200, { ok: true, key: publicKeyView(key), secret });
        }
        if (keyMatch && keyMatch[2] && req.method === 'POST') {
            const r = store.rotateKey(keyMatch[1]);
            if (!r) return sendJson(res, 404, { ok: false, error: 'key not found' });
            return sendJson(res, 200, { ok: true, key: publicKeyView(r.key), secret: r.secret });
        }
        if (keyMatch && !keyMatch[2] && req.method === 'PATCH') {
            const k = store.updateKey(keyMatch[1], body);
            return k ? sendJson(res, 200, { ok: true, key: publicKeyView(k) }) : sendJson(res, 404, { ok: false, error: 'key not found' });
        }
        if (keyMatch && !keyMatch[2] && req.method === 'DELETE') return sendJson(res, 200, { ok: store.deleteKey(keyMatch[1]) });
        if (p === '/admin/api/usage' && req.method === 'GET') return sendJson(res, 200, { ok: true, ...store.usageSummary(parseInt(url.searchParams.get('days'), 10) || 7) });
        if (p === '/admin/api/logs' && req.method === 'GET') {
            const entries = store.recentUsage({
                limit: parseInt(url.searchParams.get('limit'), 10) || 100,
                keyId: url.searchParams.get('keyId') || undefined,
                status: url.searchParams.get('status') || undefined,
                model: url.searchParams.get('model') || undefined,
                engine: url.searchParams.get('engine') || undefined,
                q: url.searchParams.get('q') || undefined
            });
            return sendJson(res, 200, { ok: true, entries });
        }
        if (p === '/admin/api/config' && req.method === 'POST') {
            const c = store.setConfig(body);
            cfgCache.at = 0;
            catalog.setOverrides(c.modelOverrides);
            catalog.setUpstreams(c.customUpstreams);
            return sendJson(res, 200, { ok: true, config: safeConfigForAdmin(c) });
        }
        if (p === '/admin/api/exposure' && req.method === 'POST') {
            const r = await exposure.setMode(String(body.mode || ''));
            if (r.ok) store.setConfig({ exposure: r.mode });
            if (r.ok) notify(`🌐 <b>AI Gateway</b>: เปลี่ยนการเข้าถึงเป็น <b>${r.mode}</b>${r.url && r.mode !== 'off' ? ` → <code>${esc(r.url)}</code>` : ''} · โดย ${esc(who.user)}`);
            return sendJson(res, r.ok ? 200 : 500, r);
        }
    } catch (e) {
        return sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return sendJson(res, 404, { ok: false, error: 'not found' });
}

// ── start & graceful shutdown ───────────────────────────
const servers = [];

function wrap(handler) {
    return (req, res) => {
        handler(req, res).catch((e) => {
            console.error('[gateway] handler error', e);
            if (!res.headersSent) apiError(res, 500, 'internal error', 'api_error');
            else try { res.end(); } catch (_) { /* ignore */ }
        });
    };
}

function listenAll(handler, port, label) {
    for (const host of HOSTS) {
        const srv = http.createServer(wrap(handler));
        srv.requestTimeout = 0;
        srv.headersTimeout = 30000;
        srv.on('error', (e) => console.error(`[gateway] ${label} ${host}:${port} listen error: ${e.message}`));
        srv.listen(port, host, () => console.log(`[gateway] ${label} listening on http://${host}:${port}`));
        servers.push(srv);
    }
}

function sweepMemoryMaps() {
    const now = Date.now();
    for (const [ip, f] of authFails.entries()) {
        if ((!f.bannedUntil || f.bannedUntil <= now) && now - f.first > 120000) authFails.delete(ip);
    }
    for (const [k, arr] of rpmWindows.entries()) {
        const fresh = arr.filter((t) => now - t < 60000);
        if (fresh.length) rpmWindows.set(k, fresh); else rpmWindows.delete(k);
    }
    for (const [k, s] of agySessions.entries()) {
        if (now - s.updatedAt > AGY_SESSION_TTL_MS) agySessions.delete(k);
    }
}

let shuttingDown = false;
function gracefulShutdown(sig) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[gateway] received ${sig}, shutting down gracefully...`);
    for (const srv of servers) {
        try { srv.close(); } catch (_) { /* ignore */ }
    }
    const deadline = setTimeout(() => {
        const killed = engines.killAllChildren();
        if (killed) console.log(`[gateway] force-killed ${killed} active sandbox child(ren)`);
        store.close();
        process.exit(0);
    }, 4000);
    deadline.unref();
    // รอให้ in-flight จบถ้าไม่มีอะไรค้างอยู่แล้วก็ออกทันที
    const check = setInterval(() => {
        const busy = cliSem.active + paidSem.active + upstreamSem.active;
        if (busy === 0) {
            clearInterval(check);
            clearTimeout(deadline);
            store.close();
            process.exit(0);
        }
    }, 200);
}

if (require.main === module) {
    const initCfg = cfg();
    catalog.setOverrides(initCfg.modelOverrides);
    catalog.setUpstreams(initCfg.customUpstreams);
    engines.setExtraSecrets(upstreamsLib.collectUpstreamSecrets(initCfg.customUpstreams));
    catalog.setOnChange(({ added, removed }) => {
        const lines = [];
        if (added.length) lines.push(`🆕 พร้อมปล่อยเพิ่ม: ${added.map((m) => `<code>${esc(m.id)}</code>${m.discovered ? ' (ค้นพบใหม่)' : ''}`).join(', ')}`);
        if (removed.length) lines.push(`⛔ ถอดออก (ใช้ไม่ได้): ${removed.map((m) => `<code>${esc(m.id)}</code>${m.reason ? ` — ${esc(m.reason)}` : ''}`).join(', ')}`);
        notify(`🧭 <b>AI Gateway</b>: รายการโมเดลเปลี่ยน\n${lines.join('\n')}\nรายละเอียด: หน้า /gateway/ แท็บ “โมเดล & Upstreams”`);
    });
    catalog.refreshModels().catch(() => {});
    setInterval(() => {
        const c = cfg();
        catalog.setOverrides(c.modelOverrides);
        catalog.setUpstreams(c.customUpstreams);
        catalog.refreshModels().catch(() => {});
    }, 5 * 60 * 1000).unref();
    listenAll(handlePublic, PORT, 'api');
    listenAll(handleAdmin, ADMIN_PORT, 'admin');
    setInterval(() => { engines.cleanupSandbox().catch(() => {}); }, 15 * 60 * 1000).unref();
    setInterval(() => { sweepMemoryMaps(); }, 5 * 60 * 1000).unref();
    setInterval(() => { try { store.pruneUsage(120); } catch (_) { /* ignore */ } }, 6 * 3600 * 1000).unref();
    setInterval(async () => {
        const q = await catalog.getQuota();
        if (q && q.deepseekUsd !== null && q.deepseekUsd < cfg().deepseekMinBalanceUsd * 2) {
            alertOnce('ds-balance', `💸 <b>AI Gateway</b>: ยอดเงิน DeepSeek เหลือ $${q.deepseekUsd} (ต่ำกว่า $${cfg().deepseekMinBalanceUsd} key ภายนอกจะใช้ DeepSeek ไม่ได้)`);
        }
    }, 30 * 60 * 1000).unref();
    engines.cleanupSandbox().catch(() => {});
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

module.exports = { handlePublic, handleAdmin, isPrivateIp, inCidr, selectCandidates, anthropicToOpenAI, Semaphore, costThb };
