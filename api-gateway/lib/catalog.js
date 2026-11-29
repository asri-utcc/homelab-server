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

const HOME = os.homedir();
const PROFILES_DIR = path.join(HOME, '.agy-profiles');
const TOKEN_REL = '.gemini/antigravity-cli/antigravity-oauth-token';
const DASHBOARD = process.env.GATEWAY_DASHBOARD_URL || 'http://172.17.0.1:8090';
const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh'];

const MODELS = {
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
for (const id of ['claude-opus', 'claude-sonnet']) MODELS[id].targets[1].vision = true;

// ── ข้อมูลอธิบายโมเดล (ใช้ในหน้าคู่มือสาธารณะ + หน้า admin) ──
const GROUPS = [
    { id: 'auto', label: '🧠 อัตโนมัติ', via: 'AI Router ของ Homelab เลือกโมเดลให้ตามความยากของงาน', billing: 'ใช้โควตาที่เหลือ (ฟรีก่อน)' },
    { id: 'gemini', label: '🔷 Google Gemini', via: 'Google Antigravity subscription (หลายบัญชี สลับให้อัตโนมัติ)', billing: 'subscription · โควตารอบ 5 ชม.' },
    { id: 'claude', label: '🟠 Anthropic Claude', via: 'pool "Claude & GPT" ใน Google Antigravity → สำรองด้วย Claude Pro subscription', billing: 'subscription · โควตารอบ 5 ชม. + รายสัปดาห์' },
    { id: 'openai', label: '⚪ OpenAI (open-weight)', via: 'pool "Claude & GPT" ใน Google Antigravity', billing: 'subscription' },
    { id: 'deepseek', label: '🐋 DeepSeek', via: 'DeepSeek API (จ่ายเงินตามการใช้จริง)', billing: '💲 จ่ายตามใช้ · key ต้องเปิดสิทธิ์ "โมเดลจ่ายเงิน"' }
];
const MODEL_INFO = {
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
        if (!quota) return 'unknown';
        if (VIRTUAL[id]) return 'ok';
        const r = candidatesForPublic(id, { quota, reservePct, minBalanceUsd, maxEffort: 'xhigh', isOwner: false });
        if (r.usable.length) return 'ok';
        if (r.blocked.some((b) => b.why === 'reserved')) return 'limited';
        return 'unavailable';
    };
    return allModelIds().map((id) => {
        const def = MODELS[id];
        const info = MODEL_INFO[id] || {};
        const efforts = def ? [...new Set(def.targets.flatMap((t) => t.efforts || []))] : [];
        return {
            id,
            label: def ? def.label : VIRTUAL[id].label,
            group: info.group || 'auto',
            provider: def ? def.owned_by : 'homelab',
            via: def ? def.targets.map((t) => (t.engine === 'agy' ? `Google Antigravity (pool ${t.pool})` : t.engine === 'claude' ? 'Claude Pro (Claude Code)' : 'DeepSeek API')).join(' → ') : 'AI Router',
            paid: Boolean(def && def.paid),
            vision: Boolean(def && def.targets.some((t) => t.vision)),
            tools: Boolean(def && def.targets.every((t) => t.engine === 'deepseek')),
            efforts: def ? efforts : EFFORT_ORDER.slice(),
            defaultEffort: def && def.targets[0].dflt ? def.targets[0].dflt : null,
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
const AUTO_CHEAP_ORDER = ['gemini-flash:low', 'gemini-hydrogen:low', 'gpt-oss', 'claude-haiku:low', 'deepseek-flash'];

// ตระกูลใน ai-router.js → public id
const FAMILY_TO_PUBLIC = {
    'claude-opus': 'claude-opus', 'claude-sonnet': 'claude-sonnet', 'gpt-oss': 'gpt-oss',
    'gemini-neon': 'gemini-neon', 'gemini-hydrogen': 'gemini-hydrogen', 'gemini-argon': 'gemini-argon', 'gemini-flash': 'gemini-flash',
    'claude-code-opus': 'claude-opus', 'claude-code-sonnet': 'claude-sonnet', 'claude-code-haiku': 'claude-haiku'
};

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
    if (m.includes('*')) return MODELS[publicId] ? (!MODELS[publicId].paid || key.allowPaid) : true;
    if (VIRTUAL[publicId]) return m.includes(publicId);
    if (!MODELS[publicId]) return false;
    if (MODELS[publicId].paid && !key.allowPaid) return false;
    return m.includes(publicId);
}

/** โมเดลจริงที่ "auto" ของ key นี้เลือกได้ */
function autoPoolFor(key) {
    const m = key.models || [];
    const concrete = m.filter((x) => MODELS[x]);
    const ids = (m.includes('*') || !concrete.length) ? Object.keys(MODELS) : concrete;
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
        const model = target.model || `${target.prefix}${eff}`;
        for (const acc of listAgyAccounts().filter((a) => a.ready)) {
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
    MODELS, VIRTUAL, EFFORT_ORDER, FAMILY_TO_PUBLIC, AUTO_CHEAP_ORDER, DASHBOARD,
    allModelIds, parseModelName, clampEffort, keyAllows, autoPoolFor, visibleModels,
    listAgyAccounts, getQuota, invalidateQuota, poolPct, expandTarget, candidatesForPublic, routerCandidates, autoCheapCandidates,
    getJson, postJson
};
