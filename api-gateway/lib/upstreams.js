'use strict';
/**
 * 🔌 Dynamic OpenAI-Compatible Upstream Registry & Auto-Discovery
 *
 * ทำให้ AI Gateway เชื่อมต่อกับผู้ให้บริการ/Proxy ใหม่ๆ ได้แบบ Dynamic 100%
 * โดยไม่ต้องแก้โค้ด (เช่น Gemini Web Proxy, Ollama, OpenRouter, Groq, vLLM, OpenAI, LM Studio ฯลฯ)
 *
 * - ดึง GET <baseUrl>/models อัตโนมัติ (autoDiscover) พร้อม cache ลงดิสก์ (upstreams-cache.json)
 * - รองรับ static models fallback สำหรับ upstream ที่ไม่มี endpoint /models
 * - อ่านความสามารถ vision / tools / pricing จาก response ของ /models อัตโนมัติ
 * - เก็บ API key แบบปลอดภัย (อ่านจาก config หรือ env/.gemini/.env และ mask ก่อนส่งให้ UI เสมอ)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = os.homedir();
const DATA_DIR = process.env.GATEWAY_DATA_DIR || path.join(HOME, '.gemini/api-gateway');
const CACHE_FILE = path.join(DATA_DIR, 'upstreams-cache.json');
const UPSTREAM_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const MODEL_ID_RE = /^[a-z0-9][a-z0-9._:/-]{0,95}$/i;
const DISCOVER_TTL_MS = 2 * 60 * 1000;
const RETRY_TTL_MS = 30 * 1000;

const PRESETS = Object.freeze([
    {
        id: 'gemini-web', name: 'Gemini Web Proxy (Local)',
        baseUrl: 'http://127.0.0.1:8091/v1', apiKeyEnv: 'GEMINI_WEB_PROXY_API_KEY',
        paid: false, autoDiscover: true, prefix: '', vision: 'auto', tools: 'auto',
        includeInAutoCheap: false, priority: 50,
        desc: 'Local Gemini Web Proxy (พอร์ต 8091) รองรับหลายบัญชี Vision + Tool Calling ฟรี'
    },
    {
        id: 'ollama', name: 'Ollama (Local / LAN)',
        baseUrl: 'http://127.0.0.1:11434/v1', apiKeyEnv: '',
        paid: false, autoDiscover: true, prefix: 'ollama-', vision: 'auto', tools: 'auto',
        includeInAutoCheap: true, priority: 40,
        desc: 'โมเดลรันบนเครื่อง Local / LAN ผ่าน Ollama OpenAI API'
    },
    {
        id: 'openrouter', name: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1', apiKeyEnv: 'OPENROUTER_API_KEY',
        paid: true, autoDiscover: true, prefix: 'or-', vision: 'auto', tools: 'auto',
        includeInAutoCheap: false, priority: 80,
        extraHeaders: { 'HTTP-Referer': 'https://homelab.local', 'X-Title': 'Homelab AI Gateway' },
        desc: 'รวมโมเดลทุกค่ายทั่วโลกผ่าน OpenRouter API'
    },
    {
        id: 'groq', name: 'Groq Cloud',
        baseUrl: 'https://api.groq.com/openai/v1', apiKeyEnv: 'GROQ_API_KEY',
        paid: true, autoDiscover: true, prefix: 'groq-', vision: 'auto', tools: 'auto',
        includeInAutoCheap: false, priority: 60,
        desc: 'รัน Llama / Qwen / DeepSeek ความเร็วสูงมากบน Groq LPU'
    },
    {
        id: 'openai', name: 'OpenAI API',
        baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY',
        paid: true, autoDiscover: true, prefix: '', vision: 'auto', tools: 'auto',
        includeInAutoCheap: false, priority: 70,
        desc: 'OpenAI API ทางการ (GPT-4o, o3, GPT-5 ฯลฯ)'
    },
    {
        id: 'google-ai', name: 'Google AI Studio (OpenAI Compat)',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKeyEnv: 'GEMINI_API_KEY',
        paid: true, autoDiscover: true, prefix: 'gai-', vision: 'auto', tools: 'auto',
        includeInAutoCheap: false, priority: 65,
        desc: 'Google Gemini API ผ่าน OpenAI-compatible endpoint'
    }
]);

// อ่าน env จาก process.env หรือ ~/.gemini/.env
let envFileCache = { at: 0, map: {} };
function readDotEnv() {
    if (Date.now() - envFileCache.at < 60 * 1000) return envFileCache.map;
    const map = {};
    for (const fp of [path.join(HOME, '.gemini/.env'), path.join(HOME, 'projects/.env')]) {
        try {
            const raw = fs.readFileSync(fp, 'utf8');
            for (const line of raw.split(/\r?\n/)) {
                const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*$/.exec(line);
                if (!m) continue;
                let v = m[2];
                if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
                if (!(m[1] in map)) map[m[1]] = v;
            }
        } catch (_) { /* optional */ }
    }
    envFileCache = { at: Date.now(), map };
    return map;
}

function resolveApiKey(u) {
    if (!u) return '';
    if (u.apiKey && String(u.apiKey).trim()) return String(u.apiKey).trim();
    if (u.apiKeyEnv) {
        const name = String(u.apiKeyEnv).trim();
        if (process.env[name]) return String(process.env[name]).trim();
        const env = readDotEnv();
        if (env[name]) return env[name];
    }
    return '';
}

function maskSecret(s) {
    if (!s) return '';
    const str = String(s);
    if (str.length <= 8) return '••••';
    return str.slice(0, 4) + '…' + str.slice(-4);
}

function normalizeBaseUrl(raw) {
    const s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s) return '';
    let u;
    try { u = new URL(s); } catch (_) { return ''; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString().replace(/\/+$/, '');
}

function sanitizeUpstream(input = {}, existing = null) {
    const id = String(input.id || (existing && existing.id) || '').trim().toLowerCase();
    if (!UPSTREAM_ID_RE.test(id)) throw Object.assign(new Error('upstream id ต้องเป็น a-z, 0-9, -, _ (ไม่เกิน 32 ตัวอักษร)'), { status: 400 });
    const baseUrl = normalizeBaseUrl('baseUrl' in input ? input.baseUrl : (existing && existing.baseUrl));
    if (!baseUrl) throw Object.assign(new Error('baseUrl ไม่ถูกต้อง (ต้องขึ้นต้นด้วย http:// หรือ https://)'), { status: 400 });
    const name = String(('name' in input ? input.name : (existing && existing.name)) || id).trim().slice(0, 80);
    const enabled = 'enabled' in input ? Boolean(input.enabled) : (existing ? Boolean(existing.enabled) : true);
    const paid = 'paid' in input ? Boolean(input.paid) : (existing ? Boolean(existing.paid) : false);
    const autoDiscover = 'autoDiscover' in input ? Boolean(input.autoDiscover) : (existing ? Boolean(existing.autoDiscover) : true);
    const prefix = String(('prefix' in input ? input.prefix : (existing && existing.prefix)) || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 20);
    const apiKeyEnv = String(('apiKeyEnv' in input ? input.apiKeyEnv : (existing && existing.apiKeyEnv)) || '').trim().replace(/[^A-Za-z0-9_]/g, '').slice(0, 64);
    // apiKey: ถ้าส่งมาเป็นค่าว่างและไม่ได้ตั้ง clearApiKey → คงของเดิมไว้ (กัน UI เผลอทับด้วยค่าว่าง)
    let apiKey = existing ? (existing.apiKey || '') : '';
    if (input.clearApiKey) apiKey = '';
    else if (typeof input.apiKey === 'string' && input.apiKey.trim() && !input.apiKey.includes('…') && input.apiKey !== '••••') {
        apiKey = input.apiKey.trim().slice(0, 512);
    }
    const tri = (v, fb) => (v === true || v === false || v === 'auto' ? v : fb);
    const vision = 'vision' in input ? tri(input.vision, 'auto') : (existing ? existing.vision : 'auto');
    const tools = 'tools' in input ? tri(input.tools, 'auto') : (existing ? existing.tools : 'auto');
    const includeInAutoCheap = 'includeInAutoCheap' in input ? Boolean(input.includeInAutoCheap) : (existing ? Boolean(existing.includeInAutoCheap) : false);
    const priority = Number.isFinite(Number(input.priority)) ? Math.max(0, Math.min(999, Math.round(Number(input.priority)))) : (existing ? existing.priority : 50);
    const listify = (v) => (Array.isArray(v) ? v : String(v || '').split(/[\n,]+/)).map((s) => String(s).trim()).filter(Boolean).slice(0, 100);
    const models = 'models' in input ? listify(input.models) : (existing ? (existing.models || []) : []);
    const excludeModels = 'excludeModels' in input ? listify(input.excludeModels) : (existing ? (existing.excludeModels || []) : []);
    const dp = input.defaultPricing || (existing && existing.defaultPricing) || { in: 0, out: 0 };
    const defaultPricing = { in: Math.max(0, Number(dp.in) || 0), out: Math.max(0, Number(dp.out) || 0) };
    const extraHeaders = {};
    const rawH = 'extraHeaders' in input ? input.extraHeaders : (existing && existing.extraHeaders);
    if (rawH && typeof rawH === 'object' && !Array.isArray(rawH)) {
        for (const [hk, hv] of Object.entries(rawH)) {
            const k = String(hk).trim().slice(0, 64);
            if (k && /^[A-Za-z0-9-]+$/.test(k) && hv != null) extraHeaders[k] = String(hv).slice(0, 256);
        }
    }
    const maxModels = Number.isFinite(Number(input.maxModels)) ? Math.max(1, Math.min(200, Math.round(Number(input.maxModels)))) : (existing && existing.maxModels) || 40;
    return {
        id, name, baseUrl, apiKey, apiKeyEnv, enabled, paid, autoDiscover, prefix,
        vision, tools, includeInAutoCheap, priority, models, excludeModels, defaultPricing, extraHeaders, maxModels
    };
}

function publicView(u, state = null) {
    const resolved = resolveApiKey(u);
    return {
        id: u.id, name: u.name, baseUrl: u.baseUrl,
        apiKeyEnv: u.apiKeyEnv || '',
        hasApiKey: Boolean(resolved),
        apiKeySource: u.apiKey ? 'stored' : (resolved ? `env:${u.apiKeyEnv}` : 'none'),
        apiKeyMasked: u.apiKey ? maskSecret(u.apiKey) : '',
        enabled: Boolean(u.enabled), paid: Boolean(u.paid),
        autoDiscover: Boolean(u.autoDiscover), prefix: u.prefix || '',
        vision: u.vision ?? 'auto', tools: u.tools ?? 'auto',
        includeInAutoCheap: Boolean(u.includeInAutoCheap), priority: u.priority ?? 50,
        models: u.models || [], excludeModels: u.excludeModels || [],
        defaultPricing: u.defaultPricing || { in: 0, out: 0 },
        extraHeaders: u.extraHeaders || {},
        maxModels: u.maxModels || 40,
        runtime: state || null
    };
}

function matchesGlob(str, pattern) {
    if (!pattern) return false;
    const esc = String(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    try { return new RegExp(`^${esc}$`, 'i').test(str); } catch (_) { return false; }
}

function isNonChatModel(id) {
    return /embed|whisper|tts|audio-preview|dall-e|imagen|moderation|rerank|bge-|text-embedding|realtime|transcribe/i.test(id);
}

function inferCapabilities(raw, upstream) {
    const id = String(raw.id || '').toLowerCase();
    let vision = false;
    if (upstream.vision === true) vision = true;
    else if (upstream.vision === false) vision = false;
    else {
        vision = Boolean(
            raw.supports_vision || raw.vision ||
            (raw.capabilities && (raw.capabilities.vision || raw.capabilities.image_input)) ||
            (raw.architecture && Array.isArray(raw.architecture.input_modalities) && raw.architecture.input_modalities.includes('image')) ||
            /vision|gpt-4o|gpt-5|claude-3|claude-4|claude-5|gemini|pixtral|qwen.*vl|llava/i.test(id)
        );
    }
    let tools = false;
    if (upstream.tools === true) tools = true;
    else if (upstream.tools === false) tools = false;
    else {
        if ('supports_tools' in raw) tools = Boolean(raw.supports_tools);
        else if ('tools' in raw) tools = Boolean(raw.tools);
        else if (raw.capabilities && 'tools' in raw.capabilities) tools = Boolean(raw.capabilities.tools);
        else tools = true; // OpenAI-compatible HTTP endpoints ส่วนใหญ่รองรับ function calling
    }
    let pricing = null;
    if (raw.pricing && (raw.pricing.prompt !== undefined || raw.pricing.input !== undefined)) {
        const pin = Number(raw.pricing.prompt ?? raw.pricing.input);
        const pout = Number(raw.pricing.completion ?? raw.pricing.output);
        if (Number.isFinite(pin) && Number.isFinite(pout)) {
            // OpenRouter ส่งราคาต่อ 1 token (เช่น 0.000001) → แปลงเป็นต่อ 1M token ถ้าค่าน้อยกว่า 0.01
            const scale = (pin > 0 && pin < 0.005) ? 1e6 : 1;
            pricing = { in: Math.round(pin * scale * 10000) / 10000, out: Math.round(pout * scale * 10000) / 10000 };
        }
    }
    return { vision, tools, pricing };
}

function toPublicModelId(upstream, rawId) {
    const clean = String(rawId || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._:/-]/g, '');
    if (!clean) return null;
    // แปลง "/" เป็น "-" เช่น "anthropic/claude-sonnet-4" → "<prefix>anthropic-claude-sonnet-4"
    const normalized = clean.replace(/\//g, '-').replace(/:+/g, '-');
    const prefixed = upstream.prefix && !normalized.startsWith(upstream.prefix) ? `${upstream.prefix}${normalized}` : normalized;
    return prefixed.slice(0, 62);
}

// ── Runtime Discovery State ─────────────────────────────
const stateById = new Map(); // id → { ok, error, fetchedAt, checkedAt, latencyMs, models: [{ publicId, upstreamModel, label, ownedBy, vision, tools, pricing }] }
let pendingRefresh = null;

function loadCache() {
    try {
        const j = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
        if (j && j.upstreams && typeof j.upstreams === 'object') {
            for (const [id, st] of Object.entries(j.upstreams)) {
                if (st && Array.isArray(st.models)) stateById.set(id, { ...st, fromCache: true });
            }
        }
    } catch (_) { /* none */ }
}

function saveCache() {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
        const obj = {};
        for (const [id, st] of stateById.entries()) {
            obj[id] = { ok: st.ok, fetchedAt: st.fetchedAt, models: st.models };
        }
        const tmp = `${CACHE_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), upstreams: obj }), { mode: 0o600 });
        fs.renameSync(tmp, CACHE_FILE);
    } catch (_) { /* best effort */ }
}

loadCache();

async function probeUpstream(upstream, timeoutMs = 8000) {
    const t0 = Date.now();
    const apiKey = resolveApiKey(upstream);
    const headers = { accept: 'application/json', ...(upstream.extraHeaders || {}) };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;

    const discovered = [];
    let ok = true;
    let error = null;

    if (upstream.autoDiscover) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const url = `${upstream.baseUrl}/models`;
            const res = await fetch(url, { method: 'GET', headers, signal: ctrl.signal });
            clearTimeout(timer);
            if (!res.ok) {
                ok = false;
                error = `HTTP ${res.status}`;
            } else {
                const j = await res.json();
                const arr = Array.isArray(j && j.data) ? j.data : (Array.isArray(j && j.models) ? j.models : (Array.isArray(j) ? j : []));
                for (const item of arr) {
                    const rawId = typeof item === 'string' ? item : (item && (item.id || item.name));
                    if (!rawId || !MODEL_ID_RE.test(String(rawId))) continue;
                    if (isNonChatModel(String(rawId))) continue;
                    if ((upstream.excludeModels || []).some((p) => matchesGlob(String(rawId), p))) continue;
                    const publicId = toPublicModelId(upstream, rawId);
                    if (!publicId) continue;
                    const caps = inferCapabilities(typeof item === 'object' ? item : { id: rawId }, upstream);
                    discovered.push({
                        publicId,
                        upstreamModel: String(rawId),
                        label: (typeof item === 'object' && (item.name || item.display_name)) || String(rawId),
                        ownedBy: (typeof item === 'object' && item.owned_by) || upstream.id,
                        vision: caps.vision,
                        tools: caps.tools,
                        pricing: caps.pricing || upstream.defaultPricing || { in: 0, out: 0 }
                    });
                    if (discovered.length >= (upstream.maxModels || 40)) break;
                }
            }
        } catch (e) {
            clearTimeout(timer);
            ok = false;
            error = e.name === 'AbortError' ? 'timeout' : String(e.message || 'fetch failed').slice(0, 160);
        }
    }

    // ผนวก static models ที่เจ้าของกำหนดเพิ่มไว้เสมอ
    const seenRaw = new Set(discovered.map((m) => m.upstreamModel));
    for (const rawId of upstream.models || []) {
        if (!rawId || seenRaw.has(rawId)) continue;
        const publicId = toPublicModelId(upstream, rawId);
        if (!publicId) continue;
        const caps = inferCapabilities({ id: rawId }, upstream);
        discovered.push({
            publicId,
            upstreamModel: String(rawId),
            label: String(rawId),
            ownedBy: upstream.id,
            vision: caps.vision,
            tools: caps.tools,
            pricing: upstream.defaultPricing || { in: 0, out: 0 }
        });
    }

    return { ok, error, latencyMs: Date.now() - t0, models: discovered };
}

/** รีเฟรชรายการโมเดลจากทุก custom upstream ที่เปิดอยู่ */
async function refreshAll(upstreams = [], { force = false } = {}) {
    const enabled = (upstreams || []).filter((u) => u && u.enabled);
    const enabledIds = new Set(enabled.map((u) => u.id));
    for (const id of [...stateById.keys()]) {
        if (!enabledIds.has(id)) stateById.delete(id);
    }
    if (!enabled.length) return getRuntimeStates();

    const now = Date.now();
    const due = enabled.filter((u) => {
        if (force) return true;
        const prev = stateById.get(u.id);
        if (!prev || prev.fromCache) return true;
        const ttl = prev.ok ? DISCOVER_TTL_MS : RETRY_TTL_MS;
        return now - (prev.checkedAt || 0) >= ttl;
    });
    if (!due.length) return getRuntimeStates();
    if (pendingRefresh && !force) return pendingRefresh;

    const task = (async () => {
        let changed = false;
        await Promise.all(due.map(async (u) => {
            const prev = stateById.get(u.id);
            const r = await probeUpstream(u);
            const ts = Date.now();
            if (r.ok || !prev || !prev.models || !prev.models.length) {
                stateById.set(u.id, {
                    ok: r.ok, error: r.error, latencyMs: r.latencyMs,
                    checkedAt: ts, fetchedAt: r.ok ? ts : (prev ? prev.fetchedAt : 0),
                    models: r.ok ? r.models : (r.models.length ? r.models : (prev ? prev.models : [])),
                    fromCache: false
                });
            } else {
                // Stale-while-revalidate: ถ้า poll ล้มเหลว เก็บรายการโมเดลเก่าที่เคยรู้จักไว้ก่อน
                stateById.set(u.id, {
                    ...prev, ok: false, error: r.error, latencyMs: r.latencyMs, checkedAt: ts, fromCache: false
                });
            }
            changed = true;
        }));
        if (changed) saveCache();
        return getRuntimeStates();
    })().finally(() => { if (pendingRefresh === task) pendingRefresh = null; });
    pendingRefresh = task;
    return task;
}

function getRuntimeStates() {
    const out = {};
    for (const [id, st] of stateById.entries()) out[id] = st;
    return out;
}

/** แปลง upstreams + discovered models เป็นรายการที่ catalog/registry นำไป merge ได้ทันที */
function buildUpstreamEntries(upstreams = []) {
    const out = [];
    for (const u of upstreams || []) {
        if (!u || !u.enabled) continue;
        const st = stateById.get(u.id);
        let list = st && Array.isArray(st.models) ? st.models : [];
        // ถ้ายังไม่เคย poll เลยแต่มี static models → ใช้ static models ทันที
        if (!list.length && Array.isArray(u.models) && u.models.length) {
            list = u.models.map((rawId) => {
                const caps = inferCapabilities({ id: rawId }, u);
                return {
                    publicId: toPublicModelId(u, rawId),
                    upstreamModel: String(rawId),
                    label: String(rawId),
                    ownedBy: u.id,
                    vision: caps.vision,
                    tools: caps.tools,
                    pricing: u.defaultPricing || { in: 0, out: 0 }
                };
            }).filter((m) => m.publicId);
        }
        for (const m of list) {
            out.push({
                ...m,
                upstream: u,
                online: st ? Boolean(st.ok || (st.models && st.models.length)) : true
            });
        }
    }
    return out;
}

/** คืน secret ทั้งหมดของ upstreams เพื่อนำไป scrub ออกจากคำตอบ AI */
function collectUpstreamSecrets(upstreams = []) {
    const list = [];
    for (const u of upstreams || []) {
        const k = resolveApiKey(u);
        if (k && k.length >= 12) list.push(k);
    }
    return list;
}

module.exports = {
    PRESETS, UPSTREAM_ID_RE, sanitizeUpstream, publicView, resolveApiKey,
    probeUpstream, refreshAll, getRuntimeStates, buildUpstreamEntries,
    collectUpstreamSecrets, toPublicModelId, normalizeBaseUrl
};
