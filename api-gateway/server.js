'use strict';
/**
 * 🔑 Homelab AI Gateway — แจก API key ให้อุปกรณ์/โปรแกรมภายนอกใช้โมเดลของ homelab
 *
 * Public API  (127.0.0.1 + 172.17.0.1 : 8097) — ต้องมี API key
 *   GET  /v1/models · POST /v1/chat/completions (OpenAI) · POST /v1/messages (Anthropic) · GET /v1/usage · GET /health
 * Admin       (127.0.0.1 + 172.17.0.1 : 8098) — ผ่าน Caddy /gateway/ + ตรวจ session ของ lab-dashboard ซ้ำเอง
 *   หน้า UI + /admin/api/*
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

const PORT = parseInt(process.env.GATEWAY_PORT || '8097', 10);
const ADMIN_PORT = parseInt(process.env.GATEWAY_ADMIN_PORT || '8098', 10);
const HOSTS = (process.env.GATEWAY_HOSTS || '127.0.0.1,172.17.0.1').split(',').map((s) => s.trim()).filter(Boolean);
const DASHBOARD = catalog.DASHBOARD;
const PUBLIC_DIR = path.join(__dirname, 'public');
const NOTIFY = process.env.GATEWAY_NOTIFY || '/home/dev/projects/notify-telegram.py';
const MAX_BODY = 10 * 1024 * 1024;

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
    // เชื่อ X-Forwarded-For เฉพาะเมื่อมาจาก loopback (tailscale serve / funnel)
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
    alertedToday.set(id, day);
    notify(html);
}
function esc(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

// ── brute-force guard ───────────────────────────────────
const authFails = new Map(); // ip → { n, first, bannedUntil }
function isBanned(ip) {
    const f = authFails.get(ip);
    return Boolean(f && f.bannedUntil && f.bannedUntil > Date.now());
}
function noteAuthFail(ip) {
    const now = Date.now();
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
let cfgCache = { at: 0, v: store.getConfig() };
function cfg() {
    if (Date.now() - cfgCache.at > 5000) cfgCache = { at: Date.now(), v: store.getConfig() };
    return cfgCache.v;
}
const cliSem = new Semaphore(() => cfg().maxConcurrentCli);
const paidSem = new Semaphore(() => cfg().maxConcurrentPaid);

// ── auth ────────────────────────────────────────────────
function extractSecret(req) {
    const auth = String(req.headers.authorization || '');
    const m = /^Bearer\s+(\S+)/i.exec(auth);
    if (m) return m[1];
    if (req.headers['x-api-key']) return String(req.headers['x-api-key']).trim();
    return null;
}

/** คืน { key } หรือส่ง error แล้วคืน null */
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
/** effort จากคำขอ: ชื่อโมเดล "x:high" มาก่อน → reasoning_effort (OpenAI) → effort / output_config.effort (Anthropic) */
function requestEffort(body) {
    const raw = body && (body.reasoning_effort || body.effort || (body.output_config && body.output_config.effort) || (body.reasoning && body.reasoning.effort));
    return raw ? EFFORT_ALIASES[String(raw).toLowerCase()] || null : null;
}

/** รายการโมเดลเป็น dynamic: ตามสถานะล่าสุดใน Model Registry + override ของเจ้าของ (มีข้อมูลเดิมแล้วจะไม่รอ) */
async function syncModels() {
    catalog.setOverrides(cfg().modelOverrides);
    await catalog.ensureModels();
}

/** โมเดลอื่นที่ key นี้ใช้ได้ในกลุ่มเดียวกัน ไว้แนะนำเมื่อรุ่นที่ขอใช้ไม่ได้ */
function alternativesFor(key, id) {
    const group = (catalog.MODEL_INFO[id] || {}).group;
    const same = catalog.visibleModels(key).filter((m) => m !== id && !catalog.VIRTUAL[m] && (catalog.MODEL_INFO[m] || {}).group === group);
    const alt = same.length ? same : catalog.visibleModels(key).filter((m) => !catalog.VIRTUAL[m]);
    return alt.slice(0, 3);
}

async function selectCandidates(key, modelName, messages, hasImages, bodyEffort = null) {
    await syncModels();
    const parsed = catalog.parseModelName(modelName || 'auto');
    const id = parsed.id;
    const effort = parsed.effort || bodyEffort;
    if (!catalog.MODELS[id] && !catalog.VIRTUAL[id] && !catalog.OFFLINE[id]) return { error: [404, `Model '${modelName}' not found. See GET /v1/models`, 'model_not_found'] };
    if (!catalog.keyAllows(key, id)) return { error: [403, `This API key is not allowed to use '${id}'`, 'model_not_allowed'] };
    if (catalog.OFFLINE[id]) {
        const alt = alternativesFor(key, id);
        return { error: [503, `Model '${id}' is currently offline (${catalog.OFFLINE[id].reasonText}).${alt.length ? ` Try: ${alt.join(', ')}.` : ''} See GET /v1/models`, 'model_offline'] };
    }
    const c = cfg();
    const totals = store.keyTotals(key.id);
    const paidOk = key.allowPaid && (key.limits.paidThbPerMonth <= 0 || totals.paidThbMonth < key.limits.paidThbPerMonth);
    const quota = await catalog.getQuota();
    // auto / auto-cheap: effort ที่ขอ = เพดาน (ไม่ให้ router เลือกสูงกว่านี้)
    let maxEffort = key.maxEffort;
    if (catalog.VIRTUAL[id] && effort && catalog.EFFORT_ORDER.indexOf(effort) < catalog.EFFORT_ORDER.indexOf(maxEffort)) maxEffort = effort;
    const opts = {
        effort, maxEffort, quota,
        reservePct: key.reservePct === null ? c.reservePct : key.reservePct,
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
    if (!list.length) {
        if (hasImages) return { error: [400, `No vision-capable model available for '${id}' (images supported by claude-* and deepseek-flash)`, 'vision_unsupported'] };
        const reserved = blocked.some((b) => b.why === 'reserved');
        const msg = reserved
            ? `Quota for '${id}' is reserved for the owner (remaining below ${opts.reservePct}%). Try another model or later.`
            : (key.allowPaid && !paidOk ? 'Monthly paid-model budget for this key is exhausted' : `No capacity available for '${id}' right now (quota exhausted).`);
        return { error: [429, msg, reserved ? 'quota_reserved' : 'quota_exhausted'] };
    }
    return { list, publicId: id, classification };
}

function costThb(cand, usage) {
    if (cand.engine !== 'deepseek') return 0;
    const c = cfg();
    // โมเดลจ่ายเงินที่เพิ่งค้นพบและยังไม่มีราคา → คิดตามราคาสูงสุดที่ตั้งไว้ (กันงบ key รั่วเพราะคิดเป็น 0)
    const known = Object.values(c.prices);
    const fallback = known.length ? known.reduce((a, b) => (b.in + b.out > a.in + a.out ? b : a)) : { in: 0, out: 0 };
    const p = c.prices[cand.model] || fallback;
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
    warn('งบ DeepSeek เดือนนี้ (฿)', t.paidThbMonth, L.paidThbPerMonth);
    return null;
}

// ── Warm Classroom Session Map (agy conversation continuity) ──
const agySessions = new Map(); // `${keyId}:${sessionId}` → { conversationId, account, model, updatedAt }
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
 * แกนกลาง: รันคำขอกับ candidate ตามลำดับ + failover (เฉพาะก่อนเริ่มส่งข้อความ)
 * hooks.onStart(cand) เรียกครั้งเดียวก่อน delta แรก · hooks.onDelta(text)
 */
async function execute(key, sel, reqBody, ip, hooks, signal) {
    const c = cfg();
    const started = Date.now();
    let lastErr = null;
    let startedStream = false;
    const tried = [];
    const sessionId = reqBody._sessionId || null;
    const existingSess = sessionId ? getAgySession(key.id, sessionId) : null;
    // ถ้ามี session เดิมอยู่กับบัญชี/โมเดลไหน ให้ดันตัวนั้นขึ้นอันดับแรกเพื่อความต่อเนื่อง
    const ordered = sel.list.slice(0, 4);
    if (existingSess) {
        const idx = ordered.findIndex((x) => x.engine === 'agy' && x.account === existingSess.account && x.model === existingSess.model);
        if (idx > 0) ordered.unshift(ordered.splice(idx, 1)[0]);
    }
    for (const cand of ordered) {
        tried.push(`${cand.engine}:${cand.model}@${cand.account}`);
        const sem = cand.engine === 'deepseek' ? paidSem : cliSem;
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
        try {
            const result = await engines.run(cand, reqBody, {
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
            if (cand.engine === 'agy' && sessionId && result.conversationId) {
                saveAgySession(key.id, sessionId, { conversationId: result.conversationId, account: cand.account, model: cand.model });
            }
            if (cand.engine === 'agy') {
                // agy นับ system prompt ภายใน (~10k token) ด้วย → คิดเฉพาะส่วนที่ผู้ใช้ส่งมา (ประมาณ 4 ตัวอักษร/token)
                const chars = reqBody.messages.reduce((n, m) => n + engines.contentToText(m.content).length, 0);
                result.usage = { in: Math.max(1, Math.ceil(chars / 4)), out: result.usage.out, engineIn: result.usage.in };
            }
            const cost = costThb(cand, result.usage);
            store.recordUsage({ keyId: key.id, model: sel.publicId, target: cand.model, engine: cand.engine, account: cand.account, status: 'ok', http: 200, inTok: result.usage.in, outTok: result.usage.out, costThb: cost, ms: Date.now() - t0, ip });
            if (cand.engine !== 'deepseek') catalog.invalidateQuota();
            return { ok: true, cand, result, ms: Date.now() - started, tried, sessionReused: Boolean(reuseConvId) };
        } catch (e) {
            lastErr = e;
            if (reuseConvId) agySessions.delete(`${key.id}:${sessionId}`);
            store.recordUsage({ keyId: key.id, model: sel.publicId, target: cand.model, engine: cand.engine, account: cand.account, status: e.status === 499 ? 'aborted' : 'error', http: e.status || 502, ms: Date.now() - t0, ip, error: e.message });
            if (e.status === 499 || startedStream || !e.retryable) break;
        } finally {
            release();
        }
    }
    return { ok: false, error: lastErr, startedStream, tried };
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

async function handleChatCompletions(req, res, key, ip) {
    let body;
    try { body = await readBody(req); } catch (e) { return apiError(res, e.status || 400, e.message); }
    const messages = normalizeMessages(body.messages);
    if (!messages) return apiError(res, 400, "'messages' must be a non-empty array");
    const lim = checkKeyLimits(key);
    if (lim) return apiError(res, lim[0], lim[1], 'rate_limit_error', lim[2]);
    const hasImages = hasImageParts(messages);
    const sel = await selectCandidates(key, body.model, messages, hasImages, requestEffort(body));
    if (sel.error) return apiError(res, sel.error[0], sel.error[1], sel.error[0] === 429 ? 'rate_limit_error' : sel.error[0] === 503 ? 'api_error' : 'invalid_request_error', sel.error[2]);
    if (body.tools && !sel.list.every((x) => x.engine === 'deepseek')) {
        // function calling รองรับเฉพาะ DeepSeek · CLI engine ตัด tools ทิ้ง
        delete body.tools; delete body.tool_choice;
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
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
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
        return apiError(res, status, e.message || 'upstream error', 'api_error', status === 503 ? 'server_busy' : 'upstream_error');
    }
    const msg = { role: 'assistant', content: out.result.text };
    let finish = out.result.finish || 'stop';
    if (out.result.toolCalls && out.result.toolCalls.length) { msg.tool_calls = out.result.toolCalls; finish = 'tool_calls'; }
    sendJson(res, 200, {
        id, object: 'chat.completion', created, model: sel.publicId,
        system_fingerprint: `${out.cand.engine}:${out.cand.model}`,
        choices: [{ index: 0, message: msg, finish_reason: finish }],
        usage: { prompt_tokens: out.result.usage.in, completion_tokens: out.result.usage.out, total_tokens: out.result.usage.in + out.result.usage.out }
    }, { 'x-gateway-target': `${out.cand.engine}/${out.cand.model}`, 'x-gateway-effort': out.cand.effort || 'n/a', 'x-gateway-ms': String(out.ms), 'x-gateway-session-reused': out.sessionReused ? '1' : '0' });
}

// ── Anthropic Messages API ──────────────────────────────
function anthropicToOpenAI(body) {
    const messages = [];
    if (body.system) {
        const sys = Array.isArray(body.system) ? body.system.map((b) => b.text || '').join('\n') : String(body.system);
        if (sys.trim()) messages.push({ role: 'system', content: sys });
    }
    for (const m of Array.isArray(body.messages) ? body.messages : []) {
        if (typeof m.content === 'string') { messages.push({ role: m.role, content: m.content }); continue; }
        const parts = [];
        for (const b of m.content || []) {
            if (b.type === 'text') parts.push({ type: 'text', text: b.text });
            else if (b.type === 'image' && b.source && b.source.type === 'base64') parts.push({ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } });
            else if (b.type === 'tool_result') parts.push({ type: 'text', text: engines.contentToText(b.content) });
        }
        messages.push({ role: m.role, content: parts });
    }
    return { model: body.model, messages, max_tokens: body.max_tokens, temperature: body.temperature, top_p: body.top_p, stop: body.stop_sequences };
}

async function handleAnthropicMessages(req, res, key, ip) {
    const aErr = (status, message, type = 'invalid_request_error') => sendJson(res, status, { type: 'error', error: { type, message } });
    let raw;
    try { raw = await readBody(req); } catch (e) { return aErr(e.status || 400, e.message); }
    const body = anthropicToOpenAI(raw);
    const messages = normalizeMessages(body.messages);
    if (!messages) return aErr(400, "'messages' must be a non-empty array");
    const lim = checkKeyLimits(key);
    if (lim) return aErr(lim[0], lim[1], 'rate_limit_error');
    const sel = await selectCandidates(key, body.model, messages, hasImageParts(messages), requestEffort(raw));
    if (sel.error) return aErr(sel.error[0], sel.error[1], sel.error[0] === 429 ? 'rate_limit_error' : sel.error[0] === 404 ? 'not_found_error' : 'invalid_request_error');
    const ctrl = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
    const id = 'msg_' + crypto.randomBytes(12).toString('hex');
    const sessionRaw = body.session_id || req.headers['x-gateway-session'] || null;
    const _sessionId = sessionRaw ? String(sessionRaw).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) : null;
    const reqBody = { ...body, messages, _sessionId };
    store.touchKey(key.id);
    const stopMap = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use' };
    if (raw.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
        const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        const ping = setInterval(() => { try { ev('ping', {}); } catch (_) { /* closed */ } }, 15000);
        const out = await execute(key, sel, reqBody, ip, {
            onStart: () => {
                ev('message_start', { message: { id, type: 'message', role: 'assistant', model: sel.publicId, content: [], stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 } } });
                ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
            },
            onDelta: (d) => ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: d } })
        }, ctrl.signal);
        clearInterval(ping);
        if (out.ok) {
            ev('content_block_stop', { index: 0 });
            ev('message_delta', { delta: { stop_reason: stopMap[out.result.finish] || 'end_turn' }, usage: { input_tokens: out.result.usage.in, output_tokens: out.result.usage.out } });
            ev('message_stop', {});
        } else {
            ev('error', { error: { type: 'api_error', message: (out.error && out.error.message) || 'upstream error' } });
        }
        res.end();
        return;
    }
    const out = await execute(key, sel, reqBody, ip, {}, ctrl.signal);
    if (!out.ok) return aErr((out.error && out.error.status === 503) ? 529 : 502, (out.error && out.error.message) || 'upstream error', 'api_error');
    sendJson(res, 200, {
        id, type: 'message', role: 'assistant', model: sel.publicId,
        content: [{ type: 'text', text: out.result.text }],
        stop_reason: stopMap[out.result.finish] || 'end_turn', stop_sequence: null,
        usage: { input_tokens: out.result.usage.in, output_tokens: out.result.usage.out }
    });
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
        'access-control-allow-headers': 'authorization, content-type, x-api-key, anthropic-version, x-gateway-session',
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

async function handlePublic(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const ip = clientIp(req);
    res.setHeader('x-content-type-options', 'nosniff');
    if (p === '/' && (req.method === 'GET' || req.method === 'HEAD')) {
        return servePublicHtml(req, res, 'landing.html');
    }
    if (p === '/docs.html' && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(301, { location: '/docs' });
        return res.end();
    }
    if (p === '/docs' && (req.method === 'GET' || req.method === 'HEAD')) {
        return servePublicHtml(req, res, 'docs.html');
    }
    if (p === '/favicon.ico' && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(204, { 'cache-control': 'public, max-age=86400' });
        return res.end();
    }
    if (p === '/robots.txt' && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' });
        return res.end('User-agent: *\nDisallow: /v1/\n');
    }
    for (const [k, v] of Object.entries(corsHeaders(req))) res.setHeader(k, v);
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    if (p === '/v1/catalog' && req.method === 'GET') {
        // สาธารณะ (ไม่ต้องใช้ key): รายชื่อโมเดล + สถานะพร้อมใช้แบบหยาบ ไม่เปิดเผยบัญชี/ตัวเลขโควตา
        const c = cfg();
        await syncModels();
        const quota = await catalog.getQuota();
        const includeOffline = url.searchParams.get('include_offline') === '1';
        return sendJson(res, 200, {
            object: 'catalog', updatedAt: new Date().toISOString(), timezone: 'Asia/Bangkok',
            groups: catalog.GROUPS, efforts: catalog.EFFORT_INFO,
            models: catalog.describeModels({ quota, reservePct: c.reservePct, minBalanceUsd: c.deepseekMinBalanceUsd, includeOffline }).map(({ via, ...m }) => m)
        }, { 'cache-control': 'public, max-age=60' });
    }
    if (p === '/health') {
        return sendJson(res, 200, { ok: true, service: 'homelab-ai-gateway', docs: 'OpenAI-compatible: POST /v1/chat/completions · Anthropic-compatible: POST /v1/messages', queue: { cli: cliSem.active, cliWaiting: cliSem.waiting, paid: paidSem.active } });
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
        const data = catalog.describeModels().filter((m) => allowed.has(m.id)).map((m) => ({
            id: m.id, object: 'model', created: 1795900000, owned_by: m.provider,
            name: m.label, group: m.group, efforts: m.efforts, default_effort: m.defaultEffort,
            max_effort_for_key: key.maxEffort, vision: m.vision, function_calling: m.tools, paid: m.paid, discovered: m.discovered, description: m.desc
        }));
        return sendJson(res, 200, { object: 'list', data: data.filter((m) => !catalog.OFFLINE[m.id]) });
    }
    if (p === '/v1/usage' && req.method === 'GET') {
        const t = store.keyTotals(key.id);
        return sendJson(res, 200, { key: { id: key.id, name: key.name, prefix: key.prefix, expiresAt: key.expiresAt, expiresAtThai: key.expiresAtThai, timezone: 'Asia/Bangkok' }, limits: key.limits, usage: t, models: catalog.visibleModels(key) });
    }
    if (req.method !== 'POST' || (p !== '/v1/chat/completions' && p !== '/v1/messages')) return apiError(res, 404, `Unknown endpoint ${req.method} ${p}`, 'invalid_request_error', 'not_found');
    const wait = checkRpm(key);
    if (wait) return apiError(res, 429, `Rate limit: ${key.limits.rpm} requests/minute`, 'rate_limit_error', 'rpm_exceeded', { 'retry-after': String(wait) });
    const active = keyActive.get(key.id) || 0;
    if (key.limits.maxConcurrent > 0 && active >= key.limits.maxConcurrent) return apiError(res, 429, `Too many concurrent requests for this key (max ${key.limits.maxConcurrent})`, 'rate_limit_error', 'concurrency_exceeded');
    keyActive.set(key.id, active + 1);
    try {
        if (anthropic) await handleAnthropicMessages(req, res, key, ip);
        else await handleChatCompletions(req, res, key, ip);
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

async function adminState() {
    await syncModels();
    const quota = await catalog.getQuota();
    return {
        ok: true,
        config: store.getConfig(),
        exposure: await exposure.status(),
        keys: store.listKeys().map(publicKeyView),
        models: catalog.describeModels({ quota, reservePct: store.getConfig().reservePct, minBalanceUsd: store.getConfig().deepseekMinBalanceUsd }),
        groups: catalog.GROUPS,
        registry: catalog.modelStatus(),
        effortInfo: catalog.EFFORT_INFO,
        quota,
        queue: { cli: cliSem.active, cliWaiting: cliSem.waiting, paid: paidSem.active, paidWaiting: paidSem.waiting },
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
    // CSRF: ทุกคำสั่งเขียนต้องมี header นี้ (cross-site form ส่งไม่ได้ / fetch ข้ามโดเมนจะติด preflight)
    if (req.method !== 'GET' && req.headers['x-gateway-admin'] !== '1') return sendJson(res, 403, { ok: false, error: 'missing x-gateway-admin header' });
    let body = {};
    if (req.method === 'POST' || req.method === 'PATCH') {
        try { body = await readBody(req, 256 * 1024); } catch (e) { return sendJson(res, e.status || 400, { ok: false, error: e.message }); }
    }
    const m = /^\/admin\/api\/keys\/([\w-]+)(\/rotate)?$/.exec(p);
    try {
        if (p === '/admin/api/state' && req.method === 'GET') return sendJson(res, 200, await adminState());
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
            // scan=true → สั่ง lab-dashboard สแกน `agy models` ใหม่ก่อน (ปกติสแกนเองทุก 6 ชม.)
            let scan = null;
            if (body.scan) scan = await catalog.postJson(`${DASHBOARD}/api/model-registry/scan`, {}, 120000);
            await catalog.refreshModels({ force: true });
            await catalog.getQuota({ force: true });
            return sendJson(res, 200, { ...(await adminState()), scanned: Boolean(scan && scan.ok) });
        }
        if (p === '/admin/api/keys' && req.method === 'POST') {
            const { key, secret } = store.createKey(body);
            notify(`🔑 <b>AI Gateway</b>: สร้าง API key ใหม่ <b>${esc(key.name)}</b> (${key.audience === 'shared' ? 'ให้คนภายนอก' : 'ของเจ้าของ'}) · โมเดล: ${esc(key.models.join(', '))}${key.allowPaid ? ' · อนุญาต DeepSeek' : ''} · โดย ${esc(who.user)}`);
            return sendJson(res, 200, { ok: true, key: publicKeyView(key), secret });
        }
        if (m && m[2] && req.method === 'POST') {
            const r = store.rotateKey(m[1]);
            if (!r) return sendJson(res, 404, { ok: false, error: 'key not found' });
            return sendJson(res, 200, { ok: true, key: publicKeyView(r.key), secret: r.secret });
        }
        if (m && !m[2] && req.method === 'PATCH') {
            const k = store.updateKey(m[1], body);
            return k ? sendJson(res, 200, { ok: true, key: publicKeyView(k) }) : sendJson(res, 404, { ok: false, error: 'key not found' });
        }
        if (m && !m[2] && req.method === 'DELETE') return sendJson(res, 200, { ok: store.deleteKey(m[1]) });
        if (p === '/admin/api/usage' && req.method === 'GET') return sendJson(res, 200, { ok: true, ...store.usageSummary(parseInt(url.searchParams.get('days'), 10) || 7) });
        if (p === '/admin/api/logs' && req.method === 'GET') return sendJson(res, 200, { ok: true, entries: store.recentUsage(parseInt(url.searchParams.get('limit'), 10) || 100) });
        if (p === '/admin/api/config' && req.method === 'POST') { const c = store.setConfig(body); cfgCache.at = 0; return sendJson(res, 200, { ok: true, config: c }); }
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

// ── start ───────────────────────────────────────────────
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
    }
}

if (require.main === module) {
    catalog.setOverrides(cfg().modelOverrides);
    catalog.setOnChange(({ added, removed }) => {
        const lines = [];
        if (added.length) lines.push(`🆕 พร้อมปล่อยเพิ่ม: ${added.map((m) => `<code>${esc(m.id)}</code>${m.discovered ? ' (ค้นพบใหม่)' : ''}`).join(', ')}`);
        if (removed.length) lines.push(`⛔ ถอดออก (ใช้ไม่ได้): ${removed.map((m) => `<code>${esc(m.id)}</code>${m.reason ? ` — ${esc(m.reason)}` : ''}`).join(', ')}`);
        notify(`🧭 <b>AI Gateway</b>: รายการโมเดลเปลี่ยน\n${lines.join('\n')}\nรายละเอียด: หน้า /gateway/ การ์ด “โมเดลในระบบ”`);
    });
    catalog.refreshModels().catch(() => {});
    setInterval(() => { catalog.setOverrides(cfg().modelOverrides); catalog.refreshModels().catch(() => {}); }, 5 * 60 * 1000).unref();
    listenAll(handlePublic, PORT, 'api');
    listenAll(handleAdmin, ADMIN_PORT, 'admin');
    setInterval(() => { engines.cleanupSandbox().catch(() => {}); }, 15 * 60 * 1000).unref();
    setInterval(() => { try { store.pruneUsage(120); } catch (_) { /* ignore */ } }, 6 * 3600 * 1000).unref();
    setInterval(async () => {
        const q = await catalog.getQuota();
        if (q && q.deepseekUsd !== null && q.deepseekUsd < cfg().deepseekMinBalanceUsd * 2) {
            alertOnce('ds-balance', `💸 <b>AI Gateway</b>: ยอดเงิน DeepSeek เหลือ $${q.deepseekUsd} (ต่ำกว่า $${cfg().deepseekMinBalanceUsd} key ภายนอกจะใช้ DeepSeek ไม่ได้)`);
        }
    }, 30 * 60 * 1000).unref();
    engines.cleanupSandbox().catch(() => {});
}

module.exports = { handlePublic, handleAdmin, isPrivateIp, inCidr, selectCandidates, anthropicToOpenAI, Semaphore };
