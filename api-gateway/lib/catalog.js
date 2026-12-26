'use strict';
/**
 * แคตตาล็อกโมเดลที่เปิดผ่าน API + ตรวจโควตา/สำรองโควตา + Smart Alias Resolution + Resilient Quota Cache
 *
 * public id (ที่ลูกค้าเรียก) → รายการ target ตามลำดับ (ตัวแรกที่ผ่านโควตา & circuit breaker จะถูกใช้ ตัวถัดไปเป็น fallback)
 *   engine 'agy'           : Google Antigravity CLI (บัญชี g1, g2, ...) · pool gemini / claude / argon
 *   engine 'claude'        : Claude Code CLI (Claude Pro)
 *   engine 'deepseek'      : DeepSeek API (จ่ายตามใช้ → ต้องเปิด allowPaid)
 *   engine 'openai-compat' : Dynamic OpenAI-Compatible Upstreams (Gemini Web Proxy, Ollama, OpenRouter, Groq, OpenAI ฯลฯ)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const registryLib = require('./registry');
const upstreamsLib = require('./upstreams');
const health = require('./health');

const HOME = os.homedir();
const PROFILES_DIR = path.join(HOME, '.agy-profiles');
const TOKEN_REL = '.gemini/antigravity-cli/antigravity-oauth-token';
const DASHBOARD = process.env.GATEWAY_DASHBOARD_URL || 'http://172.17.0.1:8090';
const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh'];
const DATA_DIR = process.env.GATEWAY_DATA_DIR || path.join(HOME, '.gemini/api-gateway');
const REGISTRY_CACHE_FILE = path.join(DATA_DIR, 'registry-cache.json');
const QUOTA_CACHE_FILE = path.join(DATA_DIR, 'quota-cache.json');

// ── แม่แบบโมเดล (เขียนมือ) — เป็นแค่ "ค่าเริ่มต้น/คำอธิบาย/ลำดับ fallback" ──
// รายการโมเดลจริงที่ปล่อยได้ ณ ตอนนี้ถูกคำนวณใหม่จาก Model Registry + Dynamic Upstreams ไม่ใช่ตัว fix ตามนี้
const BASE_MODELS = {
    'gemini-neon':     { label: 'Gemini 4 Neon',     owned_by: 'google',    targets: [{ engine: 'agy', prefix: 'gemini-4-neon-', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'medium', pool: 'gemini' }] },
    'gemini-hydrogen': { label: 'Gemini 4 Hydrogen', owned_by: 'google',    targets: [{ engine: 'agy', prefix: 'gemini-4-hydrogen-', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'low', pool: 'gemini' }] },
    'gemini-carbon':   { label: 'Gemini 4 Carbon',   owned_by: 'google',    targets: [{ engine: 'agy', prefix: 'gemini-4-carbon-', efforts: ['low', 'medium', 'high'], dflt: 'low', pool: 'gemini' }] },
    'claude-opus':     { label: 'Claude Opus 5.5',   owned_by: 'anthropic', targets: [
        { engine: 'agy', prefix: 'claude-opus-5-5-', efforts: ['low', 'medium', 'high'], dflt: 'medium', pool: 'claude' },
        { engine: 'claude', cliModel: 'opus', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'medium', pool: 'claude-pro' }] },
    'claude-sonnet':   { label: 'Claude Sonnet 5.5', owned_by: 'anthropic', targets: [
        { engine: 'agy', prefix: 'claude-sonnet-5-5-', efforts: ['low', 'medium', 'high'], dflt: 'medium', pool: 'claude' },
        { engine: 'claude', cliModel: 'sonnet', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'medium', pool: 'claude-pro' }] },
    'claude-haiku':    { label: 'Claude Haiku 5.5',  owned_by: 'anthropic', targets: [{ engine: 'claude', cliModel: 'haiku', efforts: ['low', 'medium', 'high'], dflt: 'low', pool: 'claude-pro', vision: true }] },
    'deepseek-v4-pro': { label: 'DeepSeek V4 Pro',   owned_by: 'deepseek',  paid: true, targets: [{ engine: 'deepseek', model: 'deepseek-v4-pro', pool: 'deepseek', tools: true }] },
    'deepseek-flash':  { label: 'DeepSeek V4.1 Flash', owned_by: 'deepseek', paid: true, targets: [{ engine: 'deepseek', model: 'deepseek-flash', pool: 'deepseek', vision: true, tools: true }] }
};
for (const id of ['claude-opus', 'claude-sonnet']) BASE_MODELS[id].targets[1].vision = true;

// ── ข้อมูลอธิบายโมเดล ──
const GROUPS = [
    { id: 'auto', label: '🧠 อัตโนมัติ', via: 'AI Router ของ Homelab เลือกโมเดลให้ตามความยากของงาน', billing: 'ใช้โควตาที่เหลือ (ฟรีก่อน)' },
    { id: 'gemini', label: '🔷 Google Gemini', via: 'Google Antigravity subscription (หลายบัญชี สลับให้อัตโนมัติ)', billing: 'subscription · โควตารอบ 5 ชม.' },
    { id: 'claude', label: '🟠 Anthropic Claude', via: 'pool "Claude & GPT" ใน Google Antigravity → สำรองด้วย Claude Pro subscription', billing: 'subscription · โควตารอบ 5 ชม. + รายสัปดาห์' },
    { id: 'openai', label: '⚪ OpenAI (open-weight)', via: 'pool "Claude & GPT" ใน Google Antigravity', billing: 'subscription' },
    { id: 'deepseek', label: '🐋 DeepSeek', via: 'DeepSeek API (จ่ายเงินตามการใช้จริง)', billing: '💲 จ่ายตามใช้ · key ต้องเปิดสิทธิ์ "โมเดลจ่ายเงิน"' },
    { id: 'upstream', label: '🔌 Dynamic Upstreams', via: 'ผู้ให้บริการ OpenAI-compatible ที่เชื่อมต่อแบบ Dynamic (Gemini Web Proxy / Ollama / OpenRouter ฯลฯ)', billing: 'ตามการตั้งค่าของแต่ละ Upstream' },
    { id: 'other', label: '🧩 โมเดลอื่น (ค้นพบอัตโนมัติ)', via: 'โมเดลใหม่ที่ Model Registry ค้นพบและอนุมัติแล้ว', billing: 'ตามผู้ให้บริการต้นทาง' }
];
const BASE_INFO = {
    auto:              { group: 'auto', desc: 'ให้ระบบประเมินความยากแล้วเลือกโมเดลที่คุ้มที่สุด งานง่ายได้โมเดลเร็ว งานยากได้โมเดลเก่ง', bestFor: 'ใช้ทั่วไป ไม่รู้จะเลือกอะไร', speed: 'ช้ากว่าเล็กน้อย (+~6 วิ ประเมินงาน)' },
    'auto-cheap':      { group: 'auto', desc: 'วนใช้โมเดล Subscription ประหยัดตามลำดับ: Gemini Hydrogen → Gemini Carbon → Claude Haiku → DeepSeek Flash', bestFor: 'บอท, ห้องเรียน AI, งานซ้ำๆ จำนวนมาก', speed: 'เร็ว' },
    'gemini-neon':     { group: 'gemini', desc: 'รุ่นท็อปของ Gemini 4 · ฉลาดที่สุดในกลุ่ม หลอนน้อย เขียนโค้ดซับซ้อนได้ดี', bestFor: 'โค้ดยาก, วิเคราะห์ลึก, งานเขียนยาว', speed: 'ปานกลาง' },
    'gemini-hydrogen': { group: 'gemini', desc: 'Gemini 4 Hydrogen (Subscription หลัก) · เร็ว คุ้ม หลอนน้อย รองรับ Session ต่อเนื่อง', bestFor: 'แชททั่วไป, ห้องเรียน AI, สอนภาษา, สรุป', speed: 'เร็ว' },
    'gemini-carbon':   { group: 'gemini', desc: 'Gemini 4 Carbon (Subscription) · สมดุลระหว่างความเร็วและความละเอียด', bestFor: 'วางแผนบทเรียน, เขียนนิทาน, วิเคราะห์', speed: 'เร็ว-ปานกลาง' },
    'claude-opus':     { group: 'claude', desc: 'Claude Opus 5.5 · เก่งที่สุดด้านโค้ดและการให้เหตุผล', bestFor: 'โค้ดซับซ้อน, งานที่ต้องรอบคอบ', speed: 'ช้า' },
    'claude-sonnet':   { group: 'claude', desc: 'Claude Sonnet 5.5 · สมดุลระหว่างความเก่งและความเร็ว', bestFor: 'โค้ด, งานเขียน, วิเคราะห์เอกสาร', speed: 'ปานกลาง' },
    'claude-haiku':    { group: 'claude', desc: 'Claude Haiku 5.5 · เร็วและประหยัด (ผ่าน Claude Pro)', bestFor: 'แชทเร็ว, จัดหมวด, ดึงข้อมูล', speed: 'เร็วมาก' },
    'deepseek-v4-pro': { group: 'deepseek', desc: 'DeepSeek V4 Pro · เก่งคณิต/โค้ด รองรับ function calling', bestFor: 'agent/tool calling, คณิต, โค้ด', speed: 'ปานกลาง' },
    'deepseek-flash':  { group: 'deepseek', desc: 'DeepSeek V4.1 Flash · ถูกมาก รับรูปภาพได้ รองรับ function calling', bestFor: 'งานจำนวนมากราคาถูก, tool calling', speed: 'เร็ว' }
};
const EFFORT_INFO = {
    low: 'คิดน้อย ตอบเร็ว ประหยัดโควตา',
    medium: 'สมดุล (ค่าปกติของหลายรุ่น)',
    high: 'คิดละเอียดขึ้น ช้าลง ใช้โควตามากขึ้น',
    xhigh: 'คิดลึกที่สุด สำหรับงานยากจริงๆ (ช้าและใช้โควตามาก)'
};

function targetToolsSupported(t) {
    if (!t) return false;
    if (t.engine === 'deepseek') return true;
    if (t.engine === 'openai-compat') return Boolean(t.tools);
    return false;
}

function targetViaLabel(t) {
    if (t.engine === 'agy') return `Google Antigravity (pool ${t.pool})`;
    if (t.engine === 'claude') return 'Claude Pro (Claude Code)';
    if (t.engine === 'deepseek') return 'DeepSeek API';
    if (t.engine === 'openai-compat') return `Upstream: ${t.upstreamName || t.upstreamId}`;
    return t.engine;
}

/** รายละเอียดโมเดลทั้งหมด + สถานะพร้อมใช้ (ไม่เปิดเผยชื่อบัญชี/อีเมล/ตัวเลขโควตาจริง) */
function describeModels({ quota = null, reservePct = 30, minBalanceUsd = 1, includeOffline = false } = {}) {
    const status = (id) => {
        if (OFFLINE[id]) return 'unavailable';
        if (VIRTUAL[id]) return 'ok';
        const def = MODELS[id];
        if (!def) return 'unknown';
        // ถ้าเป็น upstream ล้วน → เช็ก circuit breaker แทน quota
        if (def.targets.every((t) => t.engine === 'openai-compat')) {
            const cands = candidatesForPublic(id, { quota, reservePct, minBalanceUsd, maxEffort: 'xhigh', isOwner: false }).usable;
            return health.filterAndRank(cands).ready.length ? 'ok' : 'limited';
        }
        if (!quota) return 'unknown';
        const r = candidatesForPublic(id, { quota, reservePct, minBalanceUsd, maxEffort: 'xhigh', isOwner: false });
        if (r.usable.length) return 'ok';
        if (r.blocked.some((b) => b.why === 'reserved')) return 'limited';
        return 'unavailable';
    };
    const offlineIds = includeOffline
        ? Object.keys(OFFLINE)
        : Object.keys(OFFLINE).filter((id) => OFFLINE[id] && OFFLINE[id].reason !== 'missing');
    return [...allModelIds(), ...offlineIds].map((id) => {
        const off = OFFLINE[id] || null;
        const def = MODELS[id] || off;
        const info = MODEL_INFO[id] || {};
        const targets = def ? def.targets : [];
        const efforts = def ? [...new Set(targets.flatMap((t) => t.efforts || []))] : [];
        return {
            id,
            label: def ? def.label : VIRTUAL[id].label,
            group: info.group || 'auto',
            provider: def ? def.owned_by : 'homelab',
            via: def ? (targets.length ? targets.map(targetViaLabel).join(' → ') : 'ไม่มีเส้นทางที่ใช้ได้') : 'AI Router',
            paid: Boolean(def && def.paid),
            vision: Boolean(def && targets.some((t) => t.vision)),
            tools: Boolean(def && targets.some(targetToolsSupported)),
            efforts: def ? efforts : EFFORT_ORDER.slice(),
            defaultEffort: def && targets[0] && targets[0].dflt ? targets[0].dflt : null,
            discovered: Boolean(def && def.discovered),
            upstream: Boolean(def && def.upstream),
            offline: Boolean(off),
            reason: off ? off.reasonText : null,
            desc: info.desc || '',
            bestFor: info.bestFor || '',
            speed: info.speed || '',
            status: status(id)
        };
    });
}

const VIRTUAL = {
    auto: { label: 'Auto (AI Router เลือกให้ · ประหยัดสุดก่อน)' },
    'auto-cheap': { label: 'Auto Cheap (Hydrogen / Carbon / Haiku)' }
};
const AUTO_CHEAP_BASE = ['gemini-hydrogen:low', 'gemini-carbon:low', 'claude-haiku:low', 'deepseek-flash'];
const BASE_FAMILY_TO_PUBLIC = {
    'claude-opus': 'claude-opus', 'claude-sonnet': 'claude-sonnet',
    'gemini-neon': 'gemini-neon', 'gemini-hydrogen': 'gemini-hydrogen', 'gemini-carbon': 'gemini-carbon',
    'claude-code-opus': 'claude-opus', 'claude-code-sonnet': 'claude-sonnet', 'claude-code-haiku': 'claude-haiku'
};

// ── สถานะสด (แก้ใน place) ──
const MODELS = {};
const MODEL_INFO = {};
const OFFLINE = {};
const AUTO_CHEAP_ORDER = [];
const FAMILY_TO_PUBLIC = {};
const RAW_MODEL_TO_PUBLIC = {};
const DISCOVERED_PRICING = {};

function replaceContents(target, source) {
    if (Array.isArray(target)) { target.length = 0; target.push(...source); return; }
    for (const k of Object.keys(target)) delete target[k];
    Object.assign(target, source);
}

const live = {
    registry: null, overrides: {}, upstreams: [], source: 'base', ok: false, error: null,
    fetchedAt: 0, checkedAt: 0, pending: null, inventory: [], onChange: null, notifyReady: false
};

function nameToId(n) { return String(n).split(':')[0]; }

function rebuild({ silent = false } = {}) {
    const upstreamModels = upstreamsLib.buildUpstreamEntries(live.upstreams);
    const b = registryLib.buildModels({
        baseModels: BASE_MODELS, baseInfo: BASE_INFO, registry: live.registry,
        upstreamModels, overrides: live.overrides, baseCheapOrder: AUTO_CHEAP_BASE
    });
    const before = new Set(Object.keys(MODELS));
    const hadBefore = before.size > 0;
    const info = { auto: BASE_INFO.auto, 'auto-cheap': { ...BASE_INFO['auto-cheap'] }, ...b.info };
    const cheapIds = b.cheapOrder.map(nameToId);
    info['auto-cheap'].desc = `วนใช้โมเดลประหยัดตามลำดับ: ${cheapIds.map((id) => (b.models[id] ? b.models[id].label : id)).join(' → ') || '—'}`;
    VIRTUAL['auto-cheap'].label = `Auto Cheap (${cheapIds.join(' / ') || 'ไม่มีโมเดลที่ใช้ได้'})`;
    replaceContents(MODELS, b.models);
    replaceContents(MODEL_INFO, info);
    replaceContents(OFFLINE, b.offline);
    replaceContents(AUTO_CHEAP_ORDER, b.cheapOrder);
    replaceContents(FAMILY_TO_PUBLIC, { ...BASE_FAMILY_TO_PUBLIC, ...b.familyToPublic });
    replaceContents(RAW_MODEL_TO_PUBLIC, b.rawModelToPublic);
    replaceContents(DISCOVERED_PRICING, b.discoveredPricing);
    live.inventory = b.inventory;
    const after = new Set(Object.keys(MODELS));
    const added = [...after].filter((x) => !before.has(x));
    const removed = [...before].filter((x) => !after.has(x));
    if (!silent && live.notifyReady && hadBefore && (added.length || removed.length) && typeof live.onChange === 'function') {
        try {
            live.onChange({
                added: added.map((id) => ({ id, label: MODELS[id].label, discovered: Boolean(MODELS[id].discovered) })),
                removed: removed.map((id) => ({ id, reason: OFFLINE[id] ? OFFLINE[id].reasonText : (live.inventory.find((x) => x.id === id) || {}).reasonText || null }))
            });
        } catch (_) { /* ignore callback errors */ }
    }
}

function readRegistryCache() {
    try {
        const c = JSON.parse(fs.readFileSync(REGISTRY_CACHE_FILE, 'utf8'));
        return c && c.registry && c.registry.models ? c : null;
    } catch (_) { return null; }
}
function writeRegistryCache(registry) {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
        const tmp = `${REGISTRY_CACHE_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), registry }), { mode: 0o600 });
        fs.renameSync(tmp, REGISTRY_CACHE_FILE);
    } catch (_) { /* best effort */ }
}

function readQuotaCache() {
    try {
        const c = JSON.parse(fs.readFileSync(QUOTA_CACHE_FILE, 'utf8'));
        if (c && c.data && c.savedAt && Date.now() - c.savedAt < 30 * 60 * 1000) return c;
    } catch (_) { /* ignore */ }
    return null;
}
function writeQuotaCache(data) {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
        const tmp = `${QUOTA_CACHE_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), data }), { mode: 0o600 });
        fs.renameSync(tmp, QUOTA_CACHE_FILE);
    } catch (_) { /* best effort */ }
}

const REGISTRY_TTL_MS = 60 * 1000;
const REGISTRY_RETRY_MS = 15 * 1000;
const REGISTRY_STALE_MS = 48 * 3600 * 1000;

function sanitizeOverrides(o) {
    const out = {};
    for (const [k, v] of Object.entries(o || {})) if (v === 'on' || v === 'off') out[k] = v;
    return out;
}

function setOverrides(overrides) {
    const next = sanitizeOverrides(overrides);
    if (JSON.stringify(next) === JSON.stringify(live.overrides)) return;
    live.overrides = next;
    rebuild({ silent: true });
}

function setUpstreams(upstreams) {
    const next = Array.isArray(upstreams) ? upstreams : [];
    const same = JSON.stringify(next) === JSON.stringify(live.upstreams);
    live.upstreams = next;
    if (!same) rebuild({ silent: true });
}

async function refreshUpstreams({ force = false } = {}) {
    await upstreamsLib.refreshAll(live.upstreams, { force });
    rebuild({ silent: !live.notifyReady });
    return upstreamsLib.getRuntimeStates();
}

/** ดึง Model Registry จาก lab-dashboard + Dynamic Upstreams แล้วคำนวณ "โมเดลที่ปล่อยได้" ใหม่ */
async function refreshModels({ force = false } = {}) {
    const ttl = live.ok ? REGISTRY_TTL_MS : REGISTRY_RETRY_MS;
    if (!force && live.checkedAt && Date.now() - live.checkedAt < ttl) {
        if (live.upstreams.some((u) => u.enabled)) {
            upstreamsLib.refreshAll(live.upstreams, { force: false }).then(() => rebuild({ silent: true })).catch(() => {});
        }
        return modelStatus();
    }
    if (live.pending) return live.pending;
    live.pending = (async () => {
        const [r] = await Promise.all([
            getJson(`${DASHBOARD}/api/model-registry`, 15000),
            live.upstreams.some((u) => u.enabled) ? upstreamsLib.refreshAll(live.upstreams, { force }).catch(() => {}) : Promise.resolve()
        ]);
        live.checkedAt = Date.now();
        if (r && r.ok && r.models && Object.keys(r.models).length) {
            live.registry = { models: r.models, customFamilies: r.customFamilies || [], lastScanAt: r.lastScanAt || null, lastScanOk: Boolean(r.lastScanOk) };
            live.ok = true; live.source = 'registry'; live.error = null; live.fetchedAt = Date.now();
            rebuild();
            live.notifyReady = true;
            writeRegistryCache(live.registry);
        } else {
            live.ok = false;
            live.error = 'ติดต่อ Model Registry ของ lab-dashboard ไม่ได้';
            if (!live.registry) {
                const c = readRegistryCache();
                if (c) { live.registry = c.registry; live.source = 'cache'; live.fetchedAt = c.savedAt || 0; live.notifyReady = true; }
            }
            rebuild({ silent: true });
        }
        return modelStatus();
    })().finally(() => { live.pending = null; });
    return live.pending;
}

async function ensureModels() {
    const p = refreshModels();
    if (live.checkedAt) return;
    await p;
}

function modelStatus() {
    const inv = live.inventory;
    const lastScanAt = live.registry && live.registry.lastScanAt;
    return {
        source: live.source, ok: live.ok, error: live.error,
        fetchedAt: live.fetchedAt || null, checkedAt: live.checkedAt || null,
        lastScanAt: lastScanAt || null, lastScanOk: live.registry ? live.registry.lastScanOk : null,
        stale: Boolean(lastScanAt && Date.now() - Date.parse(lastScanAt) > REGISTRY_STALE_MS),
        counts: {
            exposed: inv.filter((x) => x.state === 'exposed').length,
            offline: inv.filter((x) => x.state === 'offline').length,
            hidden: inv.filter((x) => x.state === 'hidden').length,
            upstream: inv.filter((x) => x.upstream && x.state === 'exposed').length
        },
        inventory: inv
    };
}

function setOnChange(fn) { live.onChange = fn; }

rebuild({ silent: true });

function allModelIds() {
    return [...Object.keys(VIRTUAL), ...Object.keys(MODELS)];
}

/** "gemini-neon:high" → { id, effort } */
function parseModelName(name) {
    const raw = String(name || '').trim().toLowerCase();
    const idx = raw.lastIndexOf(':');
    if (idx > 0) {
        const maybeEff = raw.slice(idx + 1);
        if (EFFORT_ORDER.includes(maybeEff)) return { id: raw.slice(0, idx), effort: maybeEff };
    }
    return { id: raw, effort: null };
}

/**
 * Smart Model Resolution (Dynamic Alias + Raw Target + Industry Name Normalization):
 *   1. Exact match ใน MODELS / VIRTUAL / OFFLINE
 *   2. User-configured alias ใน config.modelAliases (เช่น "gpt-4o" → "auto")
 *   3. Raw upstream model id (เช่น "gemini-4-neon-high" → "gemini-neon:high")
 *   4. Smart normalization (ถ้าเปิด smartFallback):
 *      - claude-*-opus* → claude-opus, claude-*-sonnet* → claude-sonnet, claude-*-haiku* → claude-haiku
 *      - deepseek-chat → deepseek-flash, deepseek-reasoner → deepseek-v4-pro
 *      - gemini-*-pro* → gemini-neon, gemini-*-flash* → gemini-hydrogen
 */
function resolveModelName(rawName, { aliases = {}, smartFallback = true } = {}) {
    const parsed = parseModelName(rawName || 'auto');
    const id = parsed.id || 'auto';
    let effort = parsed.effort;
    const exists = (m) => Boolean(MODELS[m] || VIRTUAL[m] || OFFLINE[m]);

    // 1. Exact
    if (exists(id)) return { id, effort, resolvedFrom: null, via: 'exact' };

    // 2. User-configured alias (รองรับ chain สูงสุด 3 ขั้นกันลูป)
    let cur = id;
    let hopped = false;
    for (let i = 0; i < 3; i += 1) {
        const target = aliases && (aliases[cur] || aliases[`${cur}:${effort || ''}`]);
        if (!target) break;
        const p2 = parseModelName(target);
        cur = p2.id;
        if (!effort && p2.effort) effort = p2.effort;
        hopped = true;
        if (exists(cur)) return { id: cur, effort, resolvedFrom: id, via: 'alias' };
    }
    if (hopped && exists(cur)) return { id: cur, effort, resolvedFrom: id, via: 'alias' };

    // 3. Raw upstream target id (เช่น "gemini-4-neon-high")
    const rawMatch = RAW_MODEL_TO_PUBLIC[id];
    if (rawMatch && exists(rawMatch.id)) {
        return { id: rawMatch.id, effort: effort || rawMatch.effort || null, resolvedFrom: id, via: 'raw-target' };
    }

    // 4. Smart normalization สำหรับชื่อรุ่นมาตรฐานจาก SDK/แอปภายนอก
    if (smartFallback) {
        const rules = [
            [/^claude[-._0-9a-z]*opus/i, 'claude-opus'],
            [/^claude[-._0-9a-z]*sonnet/i, 'claude-sonnet'],
            [/^claude[-._0-9a-z]*haiku/i, 'claude-haiku'],
            [/^deepseek-chat$/i, 'deepseek-flash'],
            [/^deepseek-reasoner$/i, 'deepseek-v4-pro'],
            [/^gemini-[0-9.]+-pro/i, 'gemini-neon'],
            [/^gemini-[0-9.]+-flash/i, 'gemini-hydrogen']
        ];
        for (const [re, target] of rules) {
            if (re.test(id) && MODELS[target]) {
                return { id: target, effort, resolvedFrom: id, via: 'smart-fallback' };
            }
        }
    }

    return { id, effort, resolvedFrom: null, via: 'unresolved' };
}

function clampEffort(target, wanted, maxEffort) {
    if (!target.efforts) return null;
    const e = wanted && target.efforts.includes(wanted) ? wanted : target.dflt;
    const maxIdx = EFFORT_ORDER.indexOf(maxEffort || 'medium');
    if (EFFORT_ORDER.indexOf(e) <= maxIdx) return e;
    const lower = target.efforts.filter((x) => EFFORT_ORDER.indexOf(x) <= maxIdx);
    return lower.length ? lower[lower.length - 1] : target.efforts[0];
}

// ── key policy ──────────────────────────────────────────
function keyAllows(key, publicId) {
    const m = key.models || [];
    const def = MODELS[publicId] || OFFLINE[publicId];
    if (m.includes('*')) return def ? (!def.paid || key.allowPaid) : true;
    if (VIRTUAL[publicId]) return m.includes(publicId);
    if (!def) return false;
    if (def.paid && !key.allowPaid) return false;
    return m.includes(publicId);
}

/** โมเดลจริงที่ "auto" ของ key นี้เลือกได้ */
function autoPoolFor(key) {
    const m = key.models || [];
    const known = m.filter((x) => MODELS[x] || OFFLINE[x]);
    const ids = (m.includes('*') || !known.length) ? Object.keys(MODELS) : known.filter((x) => MODELS[x]);
    return new Set(ids.filter((id) => !MODELS[id].paid || key.allowPaid));
}

function visibleModels(key) {
    return allModelIds().filter((id) => keyAllows(key, id));
}

// ── accounts ────────────────────────────────────────────
function listAgyAccounts() {
    const accounts = [{ id: 'g1', label: 'Google#1', home: HOME }];
    try {
        const dirs = fs.readdirSync(PROFILES_DIR, { withFileTypes: true })
            .filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort();
        for (const name of dirs) {
            const n = accounts.length + 1;
            accounts.push({ id: `g${n}`, label: `Google#${n}`, home: path.join(PROFILES_DIR, name), profile: name });
        }
    } catch (_) { /* no profiles */ }
    return accounts.map((a) => ({ ...a, tokenFile: path.join(a.home, TOKEN_REL), ready: fs.existsSync(path.join(a.home, TOKEN_REL)) }));
}

// ── quota (จาก lab-dashboard พร้อม Stale-While-Revalidate + Disk Cache) ──
function getJson(url, timeoutMs = 45000) {
    return new Promise((resolve) => {
        const req = http.get(url, { timeout: timeoutMs }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { body += c; });
            res.on('end', () => { try { resolve(JSON.parse(body)); } catch (_) { resolve(null); } });
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve(null));
    });
}

function postJson(url, payload, timeoutMs = 60000) {
    return new Promise((resolve) => {
        const data = Buffer.from(JSON.stringify(payload));
        const u = new URL(url);
        const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', timeout: timeoutMs,
            headers: { 'content-type': 'application/json', 'content-length': data.length } }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { body += c; });
            res.on('end', () => { try { resolve(JSON.parse(body)); } catch (_) { resolve(null); } });
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve(null));
        req.end(data);
    });
}

const QUOTA_TTL_MS = 90 * 1000;
const QUOTA_STALE_MAX_MS = 30 * 60 * 1000;
let quotaCache = { at: 0, data: null, pending: null };

// โหลด quota snapshot ล่าสุดจากดิสก์ (ถ้ามีและยังไม่เก่าเกิน 30 นาที) เพื่อให้บูต/รีสตาร์ทพร้อมใช้ทันที
const initialQuota = readQuotaCache();
if (initialQuota && initialQuota.data) {
    quotaCache = { at: 0, data: { ...initialQuota.data, stale: true }, pending: null };
}

function poolPct(pool) {
    if (!pool) return null;
    const five = pool.fiveHour && Number.isFinite(pool.fiveHour.remainingPct) ? pool.fiveHour.remainingPct : null;
    const week = pool.weekly && Number.isFinite(pool.weekly.remainingPct) ? pool.weekly.remainingPct : null;
    if (pool.id === 'gemini') {
        if (week !== null && week <= 1) return 0;
        return five !== null ? five : (Number.isFinite(pool.remainingPct) ? pool.remainingPct : null);
    }
    const vals = [five, week].filter((v) => v !== null);
    if (vals.length) return Math.min(...vals);
    return Number.isFinite(pool.remainingPct) ? pool.remainingPct : null;
}

async function fetchQuota() {
    const accounts = listAgyAccounts().filter((a) => a.ready);
    const out = { at: Date.now(), agy: {}, claudePro: null, claudeProDetail: null, deepseekUsd: null, stale: false };
    const results = await Promise.all(accounts.map((a) => getJson(`${DASHBOARD}/api/gemini/quota?account=${a.id}`, 15000)));
    let anyOk = false;
    accounts.forEach((a, i) => {
        const q = results[i];
        const pools = {};
        const poolDetails = {};
        if (q && q.ok) {
            anyOk = true;
            for (const p of q.pools || []) {
                pools[p.id] = poolPct(p);
                poolDetails[p.id] = {
                    remainingPct: Number.isFinite(p.remainingPct) ? p.remainingPct : null,
                    usedPct: Number.isFinite(p.usedPct) ? p.usedPct : null,
                    resetTime: p.resetTime || null,
                    fiveHour: p.fiveHour || null,
                    weekly: p.weekly || null,
                };
            }
            for (const u of q.unavailablePools || []) {
                pools[u.id] = 0;
                poolDetails[u.id] = { unavailable: true, reason: u.reason || null };
            }
            if (!out.claudePro && q.claudeWeb && q.claudeWeb.ok) {
                const c = q.claudeWeb;
                const vals = [c.fiveHour && c.fiveHour.remainingPct, c.weekly && c.weekly.remainingPct].filter(Number.isFinite);
                out.claudePro = vals.length ? Math.min(...vals) : null;
                out.claudeProDetail = { fiveHour: c.fiveHour || null, weekly: c.weekly || null };
            }
            if (out.deepseekUsd === null && q.deepseek && q.deepseek.ok) out.deepseekUsd = Number(q.deepseek.totalBalance);
        }
        out.agy[a.id] = { label: a.label, ok: Boolean(q && q.ok), pools, poolDetails };
    });
    return { data: out, anyOk };
}

async function getQuota({ force = false } = {}) {
    if (!force && quotaCache.data && !quotaCache.data.stale && Date.now() - quotaCache.at < QUOTA_TTL_MS) return quotaCache.data;
    if (quotaCache.pending) return quotaCache.pending;
    quotaCache.pending = fetchQuota().then(({ data, anyOk }) => {
        if (anyOk) {
            quotaCache = { at: Date.now(), data, pending: null };
            writeQuotaCache(data);
            return data;
        }
        // Stale-While-Revalidate: ถ้า lab-dashboard ตอบไม่ได้ชั่วคราว คงโควตาล่าสุดที่เคยดึงได้ไว้ (ไม่เกิน 30 นาที) แทนที่จะทำให้ Gateway ล่มตาม!
        const prev = quotaCache.data;
        if (prev && prev.at && Date.now() - prev.at < QUOTA_STALE_MAX_MS) {
            const staleData = { ...prev, stale: true };
            quotaCache = { at: Date.now() - QUOTA_TTL_MS + 15000, data: staleData, pending: null };
            return staleData;
        }
        quotaCache = { at: Date.now() - QUOTA_TTL_MS + 15000, data, pending: null };
        return data;
    }).catch(() => { quotaCache.pending = null; return quotaCache.data; });
    return quotaCache.pending;
}

function invalidateQuota() { quotaCache.at = 0; }

/**
 * แตก target → รายการ "ตัวเลือกที่รันได้จริง" พร้อม % ที่เหลือ
 * คืน { usable: [...], blocked: [...] }
 */
function expandTarget(publicId, target, { effort, maxEffort, quota, reservePct, minBalanceUsd, isOwner }) {
    const usable = [];
    const blocked = [];
    const eff = clampEffort(target, effort, maxEffort);
    const reserve = reservePct || 0;
    const optimisticOwner = Boolean(isOwner && reserve === 0);

    if (target.engine === 'agy') {
        const model = target.model || (target.variants && target.variants[eff]) || `${target.prefix}${eff}`;
        const have = target.accountsByModel && target.accountsByModel[model];
        for (const acc of listAgyAccounts().filter((a) => a.ready)) {
            if (have && have.length && !have.includes(acc.id)) continue;
            const q = quota && quota.agy && quota.agy[acc.id];
            const pct = q && q.ok ? (q.pools[target.pool] ?? null) : null;
            const cand = { publicId, engine: 'agy', model, effort: eff, account: acc.id, accountHome: acc.home, tokenFile: acc.tokenFile, pool: target.pool, remainingPct: pct, vision: false, tools: false };
            if (pct === null) {
                if (optimisticOwner) usable.push({ ...cand, remainingPct: 50, optimistic: true });
                else blocked.push({ ...cand, why: 'quota-unknown' });
            } else if (pct <= 0) blocked.push({ ...cand, why: 'quota-empty' });
            else if (pct < reserve) blocked.push({ ...cand, why: 'reserved' });
            else usable.push(cand);
        }
        usable.sort((a, b) => (b.remainingPct ?? 0) - (a.remainingPct ?? 0));
    } else if (target.engine === 'claude') {
        const pct = quota ? quota.claudePro : null;
        const cand = { publicId, engine: 'claude', model: target.cliModel, effort: eff, account: 'claude-pro', pool: 'claude-pro', remainingPct: pct, vision: true, tools: false };
        if (pct === null || pct === undefined) {
            if (optimisticOwner) usable.push({ ...cand, remainingPct: 50, optimistic: true });
            else blocked.push({ ...cand, why: 'quota-unknown' });
        } else if (pct <= 0) blocked.push({ ...cand, why: 'quota-empty' });
        else if (pct < reserve) blocked.push({ ...cand, why: 'reserved' });
        else usable.push(cand);
    } else if (target.engine === 'deepseek') {
        const bal = quota ? quota.deepseekUsd : null;
        const cand = { publicId, engine: 'deepseek', model: target.model, effort: null, account: 'deepseek', pool: 'deepseek', remainingPct: null, balanceUsd: bal, vision: Boolean(target.vision), tools: true, paid: true, pricing: target.pricing || null };
        if (bal !== null && bal <= (isOwner ? 0 : minBalanceUsd)) blocked.push({ ...cand, why: 'balance-low' });
        else usable.push(cand);
    } else if (target.engine === 'openai-compat') {
        const up = live.upstreams.find((u) => u.id === target.upstreamId);
        const apiKey = up ? upstreamsLib.resolveApiKey(up) : '';
        const cand = {
            publicId, engine: 'openai-compat',
            upstreamId: target.upstreamId, upstreamName: target.upstreamName,
            baseUrl: target.baseUrl, apiKey, extraHeaders: target.extraHeaders || {},
            model: target.model, effort: null, account: target.upstreamId, pool: target.pool,
            remainingPct: null, vision: Boolean(target.vision), tools: Boolean(target.tools),
            paid: Boolean(target.paid), pricing: target.pricing || null
        };
        usable.push(cand);
    }
    return { usable, blocked };
}

function candidatesForPublic(publicId, opts) {
    const def = MODELS[publicId];
    const usable = [];
    const blocked = [];
    if (!def) return { usable, blocked };
    for (const t of def.targets) {
        const r = expandTarget(publicId, t, opts);
        usable.push(...r.usable);
        blocked.push(...r.blocked);
    }
    return { usable, blocked };
}

/** ถาม AI Router ของ lab-dashboard แล้วแปลง candidate → ตัวเลือกของ gateway */
async function routerCandidates(prompt, { key, quota, maxEffort, reservePct, minBalanceUsd, isOwner, hasImages }) {
    const r = await postJson(`${DASHBOARD}/api/ai-router/route`, { prompt: String(prompt).slice(0, 4000), hasImages, source: 'api-gateway' }, 20000);
    const pool = autoPoolFor(key);
    const out = [];
    const seen = new Set();
    const list = (r && r.ok && Array.isArray(r.candidates)) ? r.candidates : [];
    for (const c of list) {
        if (c.nativeTeam) continue;
        let publicId = null;
        if (c.engine === 'deepseek') publicId = c.model;
        else publicId = FAMILY_TO_PUBLIC[c.family] || null;
        if (!publicId || !pool.has(publicId)) continue;
        const def = MODELS[publicId];
        const effort = c.effort || null;
        const targets = def.targets.filter((t) => (c.engine === 'claude-code' ? t.engine === 'claude' : c.engine === 'deepseek' ? t.engine === 'deepseek' : t.engine === 'agy'));
        for (const t of targets) {
            const { usable } = expandTarget(publicId, t, { effort, maxEffort, quota, reservePct, minBalanceUsd, isOwner });
            for (const u of usable) {
                if (c.account && u.engine === 'agy' && c.account !== u.account) continue;
                const sig = `${u.engine}|${u.model}|${u.account}`;
                if (seen.has(sig)) continue;
                seen.add(sig);
                out.push(u);
            }
        }
    }
    return { candidates: out, classification: r && r.classification ? { tier: r.classification.tier, complexity: r.classification.complexity, type: r.classification.type } : null };
}

function autoCheapCandidates(key, opts) {
    const pool = autoPoolFor(key);
    const out = [];
    for (const name of AUTO_CHEAP_ORDER) {
        const { id, effort } = parseModelName(name);
        if (!pool.has(id)) continue;
        out.push(...candidatesForPublic(id, { ...opts, effort }).usable);
    }
    return out;
}

module.exports = {
    GROUPS, MODEL_INFO, EFFORT_INFO, describeModels,
    MODELS, OFFLINE, BASE_MODELS, VIRTUAL, EFFORT_ORDER, FAMILY_TO_PUBLIC, RAW_MODEL_TO_PUBLIC, DISCOVERED_PRICING, AUTO_CHEAP_ORDER, DASHBOARD,
    refreshModels, refreshUpstreams, ensureModels, modelStatus, setOverrides, setUpstreams, setOnChange, rebuildModels: rebuild,
    allModelIds, parseModelName, resolveModelName, clampEffort, keyAllows, autoPoolFor, visibleModels,
    listAgyAccounts, getQuota, invalidateQuota, poolPct, expandTarget, candidatesForPublic, routerCandidates, autoCheapCandidates,
    getJson, postJson
};
