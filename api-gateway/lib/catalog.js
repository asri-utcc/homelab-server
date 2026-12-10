'use strict';
/**
 * แคตตาล็อกโมเดลที่เปิดผ่าน API + ตรวจโควตา/สำรองโควตา
 *
 * public id (ที่ลูกค้าเรียก) → รายการ target ตามลำดับ (ตัวแรกที่ผ่านโควตาจะถูกใช้ ตัวถัดไปเป็น fallback)
 *   engine 'agy'    : Google Antigravity CLI (บัญชี g1, g2, ...) · pool gemini / claude / argon
 *   engine 'claude' : Claude Code CLI (Claude Pro)
 *   engine 'deepseek': DeepSeek API (จ่ายตามใช้ → ต้องเปิด allowPaid)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const registryLib = require('./registry');

function getHomeDir() { return process.env.GATEWAY_HOME || os.homedir(); }
function getProfilesDir() { return process.env.GATEWAY_PROFILES_DIR || path.join(getHomeDir(), '.agy-profiles'); }
const TOKEN_REL = '.gemini/antigravity-cli/antigravity-oauth-token';
const DASHBOARD = process.env.GATEWAY_DASHBOARD_URL || 'http://172.17.0.1:8090';
const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh'];
const DATA_DIR = process.env.GATEWAY_DATA_DIR || path.join(getHomeDir(), '.gemini/api-gateway');
const REGISTRY_CACHE_FILE = path.join(DATA_DIR, 'registry-cache.json');

// ── แม่แบบโมเดล (เขียนมือ) — เป็นแค่ "ค่าเริ่มต้น/คำอธิบาย/ลำดับ fallback" ──
// รายการโมเดลจริงที่ปล่อยได้ ณ ตอนนี้ถูกคำนวณใหม่จาก Model Registry (ดู refreshModels) ไม่ใช่ตัว fix ตามนี้
const BASE_MODELS = {
    'gemini-neon':     { label: 'Gemini 4 Neon',     owned_by: 'google',    targets: [{ engine: 'agy', prefix: 'gemini-4-neon-', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'medium', pool: 'gemini' }] },
    'gemini-hydrogen': { label: 'Gemini 4 Hydrogen', owned_by: 'google',    targets: [{ engine: 'agy', prefix: 'gemini-4-hydrogen-', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'low', pool: 'gemini' }] },
    'gemini-flash':    { label: 'Gemini 3.8 Flash',  owned_by: 'google',    targets: [{ engine: 'agy', prefix: 'gemini-3.8-flash-', efforts: ['low', 'medium', 'high'], dflt: 'low', pool: 'gemini' }] },
    'gemini-argon':    { label: 'Gemini 4 Argon',    owned_by: 'google',    targets: [{ engine: 'agy', prefix: 'gemini-4-argon-', efforts: ['low', 'medium', 'high'], dflt: 'medium', pool: 'argon' }] },
    'claude-opus':     { label: 'Claude Opus 5.5',   owned_by: 'anthropic', targets: [
        { engine: 'agy', prefix: 'claude-opus-5-5-', efforts: ['low', 'medium', 'high'], dflt: 'medium', pool: 'claude' },
        { engine: 'claude', cliModel: 'opus', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'medium', pool: 'claude-pro' }] },
    'claude-sonnet':   { label: 'Claude Sonnet 5.5', owned_by: 'anthropic', targets: [
        { engine: 'agy', prefix: 'claude-sonnet-5-5-', efforts: ['low', 'medium', 'high'], dflt: 'medium', pool: 'claude' },
        { engine: 'claude', cliModel: 'sonnet', efforts: ['low', 'medium', 'high', 'xhigh'], dflt: 'medium', pool: 'claude-pro' }] },
    'claude-haiku':    { label: 'Claude Haiku 5.5',  owned_by: 'anthropic', targets: [{ engine: 'claude', cliModel: 'haiku', efforts: ['low', 'medium', 'high'], dflt: 'low', pool: 'claude-pro', vision: true }] },
    'gpt-oss':         { label: 'GPT-OSS 120B',      owned_by: 'openai',    targets: [{ engine: 'agy', model: 'gpt-oss-120b-medium', efforts: ['medium'], dflt: 'medium', pool: 'claude' }] },
    'deepseek-v4-pro': { label: 'DeepSeek V4 Pro',   owned_by: 'deepseek',  paid: true, targets: [{ engine: 'deepseek', model: 'deepseek-v4-pro', pool: 'deepseek' }] },
    'deepseek-flash':  { label: 'DeepSeek V4.1 Flash', owned_by: 'deepseek', paid: true, targets: [{ engine: 'deepseek', model: 'deepseek-flash', pool: 'deepseek', vision: true }] }
};
// Claude Code รับรูปได้ทุกรุ่น (ผ่าน stream-json input)
for (const id of ['claude-opus', 'claude-sonnet']) BASE_MODELS[id].targets[1].vision = true;

// ── ข้อมูลอธิบายโมเดล (ใช้ในหน้าคู่มือสาธารณะ + หน้า admin) ──
const GROUPS = [
    { id: 'auto', label: '🧠 อัตโนมัติ', via: 'AI Router ของ Homelab เลือกโมเดลให้ตามความยากของงาน', billing: 'ใช้โควตาที่เหลือ (ฟรีก่อน)' },
    { id: 'gemini', label: '🔷 Google Gemini', via: 'Google Antigravity subscription (หลายบัญชี สลับให้อัตโนมัติ)', billing: 'subscription · โควตารอบ 5 ชม.' },
    { id: 'claude', label: '🟠 Anthropic Claude', via: 'pool "Claude & GPT" ใน Google Antigravity → สำรองด้วย Claude Pro subscription', billing: 'subscription · โควตารอบ 5 ชม. + รายสัปดาห์' },
    { id: 'openai', label: '⚪ OpenAI (open-weight)', via: 'pool "Claude & GPT" ใน Google Antigravity', billing: 'subscription' },
    { id: 'deepseek', label: '🐋 DeepSeek', via: 'DeepSeek API (จ่ายเงินตามการใช้จริง)', billing: '💲 จ่ายตามใช้ · key ต้องเปิดสิทธิ์ "โมเดลจ่ายเงิน"' },
    { id: 'other', label: '🧩 โมเดลอื่น (ค้นพบอัตโนมัติ)', via: 'โมเดลใหม่ที่ Model Registry ค้นพบและอนุมัติแล้ว', billing: 'ตามผู้ให้บริการต้นทาง' }
];
const BASE_INFO = {
    auto:              { group: 'auto', desc: 'ให้ระบบประเมินความยากแล้วเลือกโมเดลที่คุ้มที่สุด งานง่ายได้โมเดลเร็ว งานยากได้โมเดลเก่ง', bestFor: 'ใช้ทั่วไป ไม่รู้จะเลือกอะไร', speed: 'ช้ากว่าเล็กน้อย (+~6 วิ ประเมินงาน)' },
    'auto-cheap':      { group: 'auto', desc: 'วนใช้โมเดลประหยัดตามลำดับ: Gemini Flash → Hydrogen → GPT-OSS → Claude Haiku → DeepSeek Flash', bestFor: 'บอท, IoT, งานซ้ำๆ จำนวนมาก', speed: 'เร็ว' },
    'gemini-neon':     { group: 'gemini', desc: 'รุ่นท็อปของ Gemini 4 · ฉลาดที่สุดในกลุ่ม หลอนน้อย เขียนโค้ดซับซ้อนได้ดี', bestFor: 'โค้ดยาก, วิเคราะห์ลึก, งานเขียนยาว', speed: 'ปานกลาง' },
    'gemini-hydrogen': { group: 'gemini', desc: 'Gemini 4 รุ่นใช้งานประจำ · เร็วและคุ้ม หลอนน้อยกว่า Flash', bestFor: 'แชททั่วไป, แก้โค้ด, สรุป', speed: 'เร็ว' },
    'gemini-flash':    { group: 'gemini', desc: 'Gemini 3.8 Flash · ประหยัดที่สุดในกลุ่ม', bestFor: 'ถาม-ตอบสั้น, แปล, จัดรูปแบบข้อความ', speed: 'เร็ว' },
    'gemini-argon':    { group: 'gemini', desc: 'Gemini 4 รุ่นก่อนหน้า (legacy) · ใช้ pool แยก', bestFor: 'สำรองเมื่อรุ่นอื่นโควตาหมด', speed: 'ปานกลาง' },
    'claude-opus':     { group: 'claude', desc: 'Claude Opus 5.5 · เก่งที่สุดด้านโค้ดและการให้เหตุผล', bestFor: 'โค้ดซับซ้อน, งานที่ต้องรอบคอบ', speed: 'ช้า' },
    'claude-sonnet':   { group: 'claude', desc: 'Claude Sonnet 5.5 · สมดุลระหว่างความเก่งและความเร็ว', bestFor: 'โค้ด, งานเขียน, วิเคราะห์เอกสาร', speed: 'ปานกลาง' },
    'claude-haiku':    { group: 'claude', desc: 'Claude Haiku 5.5 · เร็วและประหยัด (ผ่าน Claude Pro)', bestFor: 'แชทเร็ว, จัดหมวด, ดึงข้อมูล', speed: 'เร็วมาก' },
    'gpt-oss':         { group: 'openai', desc: 'GPT-OSS 120B ของ OpenAI (open-weight) · กินโควตาน้อยมาก', bestFor: 'งานเบาทั่วไป', speed: 'เร็ว' },
    'deepseek-v4-pro': { group: 'deepseek', desc: 'DeepSeek V4 Pro · เก่งคณิต/โค้ด รองรับ function calling', bestFor: 'agent/tool calling, คณิต, โค้ด', speed: 'ปานกลาง' },
    'deepseek-flash':  { group: 'deepseek', desc: 'DeepSeek V4.1 Flash · ถูกมาก รับรูปภาพได้ รองรับ function calling', bestFor: 'งานจำนวนมากราคาถูก, tool calling', speed: 'เร็ว' }
};
const EFFORT_INFO = {
    low: 'คิดน้อย ตอบเร็ว ประหยัดโควตา',
    medium: 'สมดุล (ค่าปกติของหลายรุ่น)',
    high: 'คิดละเอียดขึ้น ช้าลง ใช้โควตามากขึ้น',
    xhigh: 'คิดลึกที่สุด สำหรับงานยากจริงๆ (ช้าและใช้โควตามาก)'
};

/** รายละเอียดโมเดลทั้งหมด + สถานะพร้อมใช้ (ไม่เปิดเผยชื่อบัญชี/อีเมล/ตัวเลขโควตาจริง) */
function describeModels({ quota = null, reservePct = 30, minBalanceUsd = 1 } = {}) {
    const status = (id) => {
        if (OFFLINE[id]) return 'unavailable';
        if (!quota) return 'unknown';
        if (VIRTUAL[id]) return 'ok';
        const r = candidatesForPublic(id, { quota, reservePct, minBalanceUsd, maxEffort: 'xhigh', isOwner: false });
        if (r.usable.length) return 'ok';
        if (r.blocked.some((b) => b.why === 'reserved')) return 'limited';
        return 'unavailable';
    };
    return [...allModelIds(), ...Object.keys(OFFLINE)].map((id) => {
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
            via: def ? (targets.length ? targets.map((t) => (t.engine === 'agy' ? `Google Antigravity (pool ${t.pool})` : t.engine === 'claude' ? 'Claude Pro (Claude Code)' : 'DeepSeek API')).join(' → ') : 'ไม่มีเส้นทางที่ใช้ได้') : 'AI Router',
            paid: Boolean(def && def.paid),
            vision: Boolean(def && targets.some((t) => t.vision)),
            tools: Boolean(def && targets.length && targets.every((t) => t.engine === 'deepseek')),
            efforts: def ? efforts : EFFORT_ORDER.slice(),
            defaultEffort: def && targets[0] && targets[0].dflt ? targets[0].dflt : null,
            discovered: Boolean(def && def.discovered),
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
    'auto-cheap': { label: 'Auto Cheap (Flash / Hydrogen low / GPT-OSS / Haiku)' }
};
// ลำดับ auto-cheap ตั้งต้น (ตัวที่ไม่มีในระบบตอนนี้จะถูกข้ามอัตโนมัติ + เติมโมเดลใหม่ที่ถูกให้เอง)
const AUTO_CHEAP_BASE = ['gemini-flash:low', 'gemini-hydrogen:low', 'gpt-oss', 'claude-haiku:low', 'deepseek-flash'];
// ตระกูลใน ai-router.js → public id (ค่าตั้งต้น · จะถูกเติม/แทนที่จาก registry)
const BASE_FAMILY_TO_PUBLIC = {
    'claude-opus': 'claude-opus', 'claude-sonnet': 'claude-sonnet', 'gpt-oss': 'gpt-oss',
    'gemini-neon': 'gemini-neon', 'gemini-hydrogen': 'gemini-hydrogen', 'gemini-argon': 'gemini-argon', 'gemini-flash': 'gemini-flash',
    'claude-code-opus': 'claude-opus', 'claude-code-sonnet': 'claude-sonnet', 'claude-code-haiku': 'claude-haiku'
};

// ── สถานะสด: ถูกแก้ "ใน place" ทุกครั้งที่ registry เปลี่ยน เพื่อให้ require ที่ไหนก็เห็นค่าล่าสุดเสมอ ──
const MODELS = {};           // โมเดลที่ปล่อยได้ตอนนี้ (มี target ที่รันได้)
const MODEL_INFO = {};
const OFFLINE = {};          // โมเดลที่เคยมีแต่ตอนนี้ใช้ไม่ได้ (missing/disabled) — แสดงสถานะ "ใช้ไม่ได้"
const AUTO_CHEAP_ORDER = [];
const FAMILY_TO_PUBLIC = {};

function replaceContents(target, source) {
    if (Array.isArray(target)) { target.length = 0; target.push(...source); return; }
    for (const k of Object.keys(target)) delete target[k];
    Object.assign(target, source);
}

const live = {
    registry: null, overrides: {}, source: 'base', ok: false, error: null,
    fetchedAt: 0, checkedAt: 0, pending: null, inventory: [], onChange: null, notifyReady: false
};

function nameToId(n) { return String(n).split(':')[0]; }

function rebuild({ silent = false } = {}) {
    const b = registryLib.buildModels({
        baseModels: BASE_MODELS, baseInfo: BASE_INFO, registry: live.registry,
        overrides: live.overrides, baseCheapOrder: AUTO_CHEAP_BASE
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

const REGISTRY_TTL_MS = 60 * 1000;
const REGISTRY_RETRY_MS = 15 * 1000;
const REGISTRY_STALE_MS = 48 * 3600 * 1000;

function sanitizeOverrides(o) {
    const out = {};
    for (const [k, v] of Object.entries(o || {})) if (v === 'on' || v === 'off') out[k] = v;
    return out;
}

/** ตั้ง override ของเจ้าของ (on/off) แล้วคำนวณรายการใหม่ทันทีจาก registry ที่มีอยู่ */
function setOverrides(overrides) {
    const next = sanitizeOverrides(overrides);
    if (JSON.stringify(next) === JSON.stringify(live.overrides)) return;
    live.overrides = next;
    rebuild({ silent: true });
}

/** ดึง Model Registry จาก lab-dashboard แล้วคำนวณ "โมเดลที่ปล่อยได้" ใหม่ (ล้มเหลว = ใช้ของเดิม / cache บนดิสก์ / แม่แบบ) */
async function refreshModels({ force = false } = {}) {
    const ttl = live.ok ? REGISTRY_TTL_MS : REGISTRY_RETRY_MS;
    if (!force && live.checkedAt && Date.now() - live.checkedAt < ttl) return modelStatus();
    if (live.pending) return live.pending;
    live.pending = (async () => {
        const r = await getJson(`${DASHBOARD}/api/model-registry`, 15000);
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

/** เรียกก่อนใช้ MODELS ในคำขอจริง: มีข้อมูลเดิมอยู่แล้วจะไม่รอ (refresh เบื้องหลัง) */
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
            hidden: inv.filter((x) => x.state === 'hidden').length
        },
        inventory: inv
    };
}

function setOnChange(fn) { live.onChange = fn; }

rebuild({ silent: true }); // ตั้งต้นจากแม่แบบ ระหว่างรอ registry รอบแรก

function allModelIds() {
    return [...Object.keys(VIRTUAL), ...Object.keys(MODELS)];
}

/** "gemini-neon:high" → { id, effort } */
function parseModelName(name) {
    const raw = String(name || '').trim().toLowerCase();
    const [id, effort] = raw.split(':');
    return { id, effort: EFFORT_ORDER.includes(effort) ? effort : null };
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
    // key ที่ระบุโมเดลเฉพาะ (แม้ตอนนี้บางตัวใช้ไม่ได้) ต้องไม่ขยายสิทธิ์ auto ไปทุกโมเดล
    const known = m.filter((x) => MODELS[x] || OFFLINE[x]);
    const ids = (m.includes('*') || !known.length) ? Object.keys(MODELS) : known.filter((x) => MODELS[x]);
    return new Set(ids.filter((id) => !MODELS[id].paid || key.allowPaid));
}

function visibleModels(key) {
    return allModelIds().filter((id) => keyAllows(key, id));
}

// ── accounts ────────────────────────────────────────────
function listAgyAccounts() {
    const homeDir = getHomeDir();
    const profilesDir = getProfilesDir();
    const accounts = [{ id: 'g1', label: 'Google#1', home: homeDir }];
    try {
        const dirs = fs.readdirSync(profilesDir, { withFileTypes: true })
            .filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort();
        for (const name of dirs) {
            const n = accounts.length + 1;
            accounts.push({ id: `g${n}`, label: `Google#${n}`, home: path.join(profilesDir, name), profile: name });
        }
    } catch (_) { /* no profiles */ }
    return accounts.map((a) => ({ ...a, tokenFile: path.join(a.home, TOKEN_REL), ready: fs.existsSync(path.join(a.home, TOKEN_REL)) }));
}

// ── quota (จาก lab-dashboard) ───────────────────────────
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
let quotaCache = { at: 0, data: null, pending: null };

function poolPct(pool) {
    if (!pool) return null;
    const five = pool.fiveHour && Number.isFinite(pool.fiveHour.remainingPct) ? pool.fiveHour.remainingPct : null;
    const week = pool.weekly && Number.isFinite(pool.weekly.remainingPct) ? pool.weekly.remainingPct : null;
    if (pool.id === 'gemini') {
        // Gemini pool: ดู 5h เป็นหลัก (weekly ใช้แค่กรณีหมดจริง)
        if (week !== null && week <= 1) return 0;
        return five !== null ? five : (Number.isFinite(pool.remainingPct) ? pool.remainingPct : null);
    }
    const vals = [five, week].filter((v) => v !== null);
    if (vals.length) return Math.min(...vals);
    return Number.isFinite(pool.remainingPct) ? pool.remainingPct : null;
}

async function fetchQuota() {
    const accounts = listAgyAccounts().filter((a) => a.ready);
    const out = { at: Date.now(), agy: {}, claudePro: null, claudeProDetail: null, deepseekUsd: null };
    const results = await Promise.all(accounts.map((a) => getJson(`${DASHBOARD}/api/gemini/quota?account=${a.id}`)));
    accounts.forEach((a, i) => {
        const q = results[i];
        const pools = {};
        const poolDetails = {};
        if (q && q.ok) {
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
    return out;
}

async function getQuota({ force = false } = {}) {
    if (!force && quotaCache.data && Date.now() - quotaCache.at < QUOTA_TTL_MS) return quotaCache.data;
    if (quotaCache.pending) return quotaCache.pending;
    quotaCache.pending = fetchQuota().then((d) => {
        quotaCache = { at: Date.now(), data: d, pending: null };
        return d;
    }).catch(() => { quotaCache.pending = null; return quotaCache.data; });
    return quotaCache.pending;
}

/** ลดโควตาใน cache ทันทีหลังใช้ (กันยิงรัวระหว่างรอ refresh) */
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
    if (target.engine === 'agy') {
        const model = target.model || (target.variants && target.variants[eff]) || `${target.prefix}${eff}`;
        const have = target.accountsByModel && target.accountsByModel[model];
        for (const acc of listAgyAccounts().filter((a) => a.ready)) {
            if (have && have.length && !have.includes(acc.id)) continue; // บัญชีนี้ไม่มีโมเดลรุ่นนี้ (ตาม registry)
            const q = quota && quota.agy[acc.id];
            const pct = q && q.ok ? (q.pools[target.pool] ?? null) : null;
            const cand = { publicId, engine: 'agy', model, effort: eff, account: acc.id, accountHome: acc.home, tokenFile: acc.tokenFile, pool: target.pool, remainingPct: pct, vision: false };
            if (pct === null) blocked.push({ ...cand, why: 'quota-unknown' });
            else if (pct <= 0) blocked.push({ ...cand, why: 'quota-empty' });
            else if (pct < reserve) blocked.push({ ...cand, why: 'reserved' });
            else usable.push(cand);
        }
        usable.sort((a, b) => b.remainingPct - a.remainingPct); // กระจายโหลด: บัญชีที่เหลือมากก่อน
    } else if (target.engine === 'claude') {
        const pct = quota ? quota.claudePro : null;
        const cand = { publicId, engine: 'claude', model: target.cliModel, effort: eff, account: 'claude-pro', pool: 'claude-pro', remainingPct: pct, vision: true };
        if (pct === null || pct === undefined) blocked.push({ ...cand, why: 'quota-unknown' });
        else if (pct <= 0) blocked.push({ ...cand, why: 'quota-empty' });
        else if (pct < reserve) blocked.push({ ...cand, why: 'reserved' });
        else usable.push(cand);
    } else if (target.engine === 'deepseek') {
        const bal = quota ? quota.deepseekUsd : null;
        const cand = { publicId, engine: 'deepseek', model: target.model, effort: null, account: 'deepseek', pool: 'deepseek', remainingPct: null, balanceUsd: bal, vision: Boolean(target.vision), paid: true };
        if (bal !== null && bal <= (isOwner ? 0 : minBalanceUsd)) blocked.push({ ...cand, why: 'balance-low' });
        else usable.push(cand);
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
    const r = await postJson(`${DASHBOARD}/api/ai-router/route`, { prompt: String(prompt).slice(0, 4000), hasImages, source: 'api-gateway' }, 60000);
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
                if (c.account && u.engine === 'agy' && c.account !== u.account) continue; // router เลือกบัญชีมาแล้ว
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
    MODELS, OFFLINE, BASE_MODELS, VIRTUAL, EFFORT_ORDER, FAMILY_TO_PUBLIC, AUTO_CHEAP_ORDER, DASHBOARD,
    refreshModels, ensureModels, modelStatus, setOverrides, setOnChange, rebuildModels: rebuild,
    allModelIds, parseModelName, clampEffort, keyAllows, autoPoolFor, visibleModels,
    listAgyAccounts, getQuota, invalidateQuota, poolPct, expandTarget, candidatesForPublic, routerCandidates, autoCheapCandidates,
    getJson, postJson
};
