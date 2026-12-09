'use strict';
/**
 * 🧭 Dynamic model catalog builder — แปลง Model Registry ของ lab-dashboard (`/api/model-registry`)
 * เป็นรายการโมเดลที่ gateway "ปล่อยได้จริง" ณ ตอนนี้ (pure function ไม่มี I/O → เทสต์ง่าย)
 *
 * แหล่งความจริง = registry ที่ dashboard สแกน `agy models` จากทุกบัญชีเป็นระยะ:
 *   - โมเดลใหม่ที่ค้นพบ + ผ่านเกณฑ์ (status active)  → ปล่อยให้อัตโนมัติ (ชื่อ public id = ชื่อ family)
 *   - โมเดลที่หายจาก agy (missing) / ถูกปิดใน registry (disabled) → ถอดออกจากเส้นทางจริง แสดงเป็น "ใช้ไม่ได้"
 *   - โมเดลรอพิจารณา (pending) / ถูกปฏิเสธ (rejected) → ไม่ปล่อย (ดูได้ในหน้า admin)
 *   - โมเดลที่ไม่ใช่แชท (orchestrator, image, embedding ...) → ไม่ปล่อยโดยค่าเริ่มต้น เจ้าของบังคับเปิดได้ (override = on)
 *   - เจ้าของสั่ง override: on (บังคับปล่อย) / off (ไม่ปล่อย) / auto (ตามระบบ — ค่าเริ่มต้น)
 */

const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh'];
const VARIANT_RE = /-(low|medium|high|xhigh)$/;
const NON_CHAT_RE = /orchestrator|image|imagen|embed|tts|audio|live|veo|sonar/i;
const PUBLIC_ID_RE = /^[a-z0-9][a-z0-9._-]{0,62}$/;
const RESERVED_IDS = new Set(['auto', 'auto-cheap', '*']);

const CHEAP_MAX_COST = 1.0; // โมเดลที่ค้นพบใหม่และราคา (registry cost) ไม่เกินนี้ → เข้า auto-cheap อัตโนมัติ

const REASON_TEXT = {
    missing: 'ไม่พบในระบบต้นทางแล้ว (agy ไม่ได้ให้บริการรุ่นนี้ในตอนนี้)',
    disabled: 'ถูกปิดไว้ใน Model Registry',
    rejected: 'ถูกปฏิเสธใน Model Registry',
    pending: 'ค้นพบใหม่ รอตรวจสอบ/อนุมัติใน Model Registry',
    'non-chat': 'ไม่ใช่โมเดลแชททั่วไป (เช่น orchestrator/image) — ปิดไว้ตามค่าเริ่มต้น',
    'admin-off': 'เจ้าของสั่งปิดไม่ปล่อย',
    'no-account': 'ไม่มีบัญชีที่พร้อมใช้รุ่นนี้'
};

function publicIdOf(entry) {
    if (entry.engine === 'claude-code') return String(entry.family || entry.id).replace(/^claude-code-/, 'claude-');
    if (entry.engine === 'deepseek') return entry.id;
    return entry.family || entry.id;
}

function variantOf(id) {
    const m = VARIANT_RE.exec(String(id));
    return m ? m[1] : null;
}

function sortEfforts(list) {
    return [...new Set(list)].sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b));
}

function pickDefault(efforts, preferred) {
    if (preferred && efforts.includes(preferred)) return preferred;
    if (efforts.includes('medium')) return 'medium';
    return efforts[0] || null;
}

function cleanLabel(name, fallback) {
    const s = String(name || '').replace(/\s*\((low|medium|high|xhigh)\)\s*$/i, '').trim();
    return s || fallback;
}

function inferOwner(id) {
    if (/^(gemini|gemma)/.test(id)) return 'google';
    if (/^claude/.test(id)) return 'anthropic';
    if (/^(gpt|o\d)/.test(id)) return 'openai';
    if (/^deepseek/.test(id)) return 'deepseek';
    return 'unknown';
}

function groupFor(targets, paid) {
    if (paid) return 'deepseek';
    const pool = targets[0] && targets[0].pool;
    if (pool === 'gemini' || pool === 'argon') return 'gemini';
    if (pool === 'claude' || pool === 'claude-pro') return 'claude';
    if (pool === 'deepseek') return 'deepseek';
    return 'other';
}

function bestForFromQ(q) {
    const code = (q && q.code) || 0;
    const chat = (q && q.chat) || 0;
    if (code >= 94) return 'โค้ดยาก, วิเคราะห์ลึก, งานที่ต้องรอบคอบ';
    if (code >= 85) return 'โค้ด, วิเคราะห์เอกสาร, แชททั่วไป';
    if (chat >= 78) return 'แชททั่วไป, ถาม-ตอบ, สรุป';
    return 'งานเบาทั่วไป';
}

/** จัดกลุ่ม entry ของ registry ตาม public id */
function groupEntries(registryModels) {
    const byId = new Map();
    for (const e of Object.values(registryModels || {})) {
        if (!e || !e.id) continue;
        const pid = publicIdOf(e);
        if (!PUBLIC_ID_RE.test(pid) || RESERVED_IDS.has(pid)) continue;
        if (!byId.has(pid)) byId.set(pid, []);
        byId.get(pid).push(e);
    }
    return byId;
}

/** สร้าง targets (agy → claude → deepseek) จาก entry ที่ใช้ได้ โดยยืมค่า preferred จาก base template */
function buildTargets(entries, baseDef) {
    const baseTarget = (engine) => (baseDef && baseDef.targets.find((t) => t.engine === engine)) || {};
    const targets = [];

    const agy = entries.filter((e) => e.engine === 'agy');
    if (agy.length) {
        const bt = baseTarget('agy');
        const variants = {};
        for (const e of agy) { const v = variantOf(e.id); if (v) variants[v] = e.id; }
        const efforts = sortEfforts(Object.keys(variants));
        const accountsByModel = {};
        for (const e of agy) accountsByModel[e.id] = Array.isArray(e.accounts) ? e.accounts.slice() : [];
        const pool = (agy[0].suggested && agy[0].suggested.pool) || bt.pool || 'gemini';
        const t = { engine: 'agy', pool, accountsByModel, vision: Boolean(bt.vision) };
        if (efforts.length) {
            t.variants = variants;
            t.efforts = efforts;
            t.dflt = pickDefault(efforts, bt.dflt);
            const any = variants[efforts[0]];
            t.prefix = any.slice(0, any.length - efforts[0].length);
        } else {
            t.model = agy[0].id;
        }
        targets.push(t);
    }

    const cc = entries.filter((e) => e.engine === 'claude-code');
    if (cc.length) {
        const bt = baseTarget('claude');
        const fam = String(cc[0].family || cc[0].id);
        // ระดับ effort ของ Claude CLI ตรวจจาก registry ไม่ได้แน่นอน → ถ้ามีแม่แบบให้ยึดตามนั้น (กัน haiku ได้ xhigh ที่ใช้ไม่ได้จริง)
        const efforts = sortEfforts(cc.map((e) => variantOf(e.id)).filter(Boolean));
        const effs = bt.efforts || (efforts.length ? efforts : ['low', 'medium', 'high']);
        targets.push({
            engine: 'claude', cliModel: bt.cliModel || fam.replace(/^claude-code-/, ''),
            efforts: effs, dflt: pickDefault(effs, bt.dflt), pool: 'claude-pro', vision: true
        });
    }

    for (const e of entries.filter((x) => x.engine === 'deepseek')) {
        const bt = baseTarget('deepseek');
        targets.push({ engine: 'deepseek', model: e.id, pool: 'deepseek', vision: Boolean(bt.vision) });
    }
    return targets;
}

/**
 * @param {object} p
 * @param {object} p.baseModels  แม่แบบโมเดลที่เขียนมือ (label/desc/ลำดับ fallback)
 * @param {object} p.baseInfo    แม่แบบคำอธิบาย
 * @param {object|null} p.registry  ผลจาก /api/model-registry (null = ยังไม่รู้ → ใช้ base ทั้งหมด)
 * @param {object} p.overrides   { [publicId]: 'on' | 'off' }
 * @param {string[]} p.baseCheapOrder
 */
function buildModels({ baseModels, baseInfo, registry, overrides = {}, baseCheapOrder = [] }) {
    const models = {};
    const info = {};
    const offline = {};
    const inventory = [];
    const familyToPublic = {};
    const hasRegistry = Boolean(registry && registry.models && Object.keys(registry.models).length);

    const grouped = hasRegistry ? groupEntries(registry.models) : new Map();
    const customLabels = {};
    for (const c of (registry && registry.customFamilies) || []) if (c && c.id) customLabels[c.id] = c.label;

    const ids = new Set([...Object.keys(baseModels), ...grouped.keys()]);
    for (const pid of ids) {
        const baseDef = baseModels[pid] || null;
        const entries = grouped.get(pid) || [];
        const ov = overrides[pid] === 'on' || overrides[pid] === 'off' ? overrides[pid] : 'auto';
        const usable = entries.filter((e) => e.status === 'active');
        const statuses = [...new Set(entries.map((e) => e.status))];
        const first = entries.slice().sort((a, b) => String(a.firstSeen || '').localeCompare(String(b.firstSeen || '')))[0] || null;
        const lastSeen = entries.map((e) => e.lastSeen).filter(Boolean).sort().pop() || null;
        const accounts = [...new Set(entries.flatMap((e) => (Array.isArray(e.accounts) ? e.accounts : [])))].sort();
        const ref = usable[0] || entries[0] || null;
        const q = (ref && ref.suggested && ref.suggested.q) || null;
        const costs = entries.map((e) => e.suggested && Number(e.suggested.cost)).filter((n) => Number.isFinite(n) && n > 0);
        const cost = costs.length ? Math.min(...costs) : null;

        // ตัดสินใจว่า "ปล่อยได้ไหม"
        let targets;
        let state; // exposed | offline | hidden
        let reason = null;
        if (!entries.length) {
            // registry ไม่รู้จัก → ไม่บล็อก (เหมือน isModelUsable ของ router) ใช้ base เดิม
            targets = baseDef ? baseDef.targets : [];
            state = targets.length ? 'exposed' : 'hidden';
        } else if (usable.length) {
            targets = buildTargets(usable, baseDef);
            state = targets.length ? 'exposed' : 'hidden';
        } else {
            targets = [];
            if (statuses.includes('pending')) { state = 'hidden'; reason = 'pending'; }
            else if (statuses.includes('disabled')) { state = 'offline'; reason = 'disabled'; }
            else if (statuses.every((s) => s === 'rejected')) { state = 'hidden'; reason = 'rejected'; }
            else { state = 'offline'; reason = 'missing'; }
        }
        const nonChat = !baseDef && NON_CHAT_RE.test(pid);
        if (state === 'exposed' && ov === 'off') { state = 'hidden'; reason = 'admin-off'; }
        else if (state === 'exposed' && nonChat && ov !== 'on') { state = 'hidden'; reason = 'non-chat'; }
        if (state === 'offline' && ov === 'off') { state = 'hidden'; reason = 'admin-off'; }

        const paid = Boolean(baseDef ? baseDef.paid : targets.some((t) => t.engine === 'deepseek'));
        const label = baseDef ? baseDef.label : cleanLabel(customLabels[pid] || (first && first.name), pid);
        const owned_by = baseDef ? baseDef.owned_by : inferOwner(pid);
        const def = { label, owned_by, paid, discovered: !baseDef, targets };
        const bi = baseInfo[pid];
        const meta = bi || {
            group: groupFor(targets.length ? targets : [{ pool: usable[0] && usable[0].suggested && usable[0].suggested.pool }], paid),
            desc: `${label} · โมเดลที่ระบบค้นพบอัตโนมัติจาก Model Registry${q ? ` (คะแนนโค้ด ${q.code} · แชท ${q.chat})` : ''}`,
            bestFor: bestForFromQ(q),
            speed: 'ไม่ทราบ (รุ่นใหม่)'
        };

        if (state === 'exposed') {
            models[pid] = def;
            info[pid] = meta;
            for (const e of usable) if (e.engine !== 'deepseek') familyToPublic[e.family || e.id] = pid;
        } else if (state === 'offline') {
            offline[pid] = { ...def, reason, reasonText: REASON_TEXT[reason], targets: [] };
            info[pid] = meta;
        }

        inventory.push({
            id: pid, label, provider: owned_by, discovered: !baseDef,
            state, reason, reasonText: reason ? REASON_TEXT[reason] : null,
            override: ov, nonChat,
            registryStatus: statuses.length ? statuses : null,
            engines: [...new Set((state === 'exposed' ? targets : entries).map((t) => (t.engine === 'claude-code' ? 'claude' : t.engine)))],
            efforts: sortEfforts(targets.flatMap((t) => t.efforts || [])),
            accounts, paid, group: meta.group,
            q: q || null, cost, firstSeen: first ? first.firstSeen : null, lastSeen
        });
    }

    // ── auto-cheap แบบ dynamic: ตามลำดับ base ที่ยังออนไลน์ + โมเดลใหม่ที่ราคาถูก (ไม่จ่ายเงิน) ก่อนตัวจ่ายเงิน ──
    const nameId = (n) => String(n).split(':')[0];
    const cheap = baseCheapOrder.filter((n) => models[nameId(n)]);
    const seen = new Set(cheap.map(nameId));
    const extras = inventory
        .filter((x) => x.state === 'exposed' && x.discovered && !x.paid && !seen.has(x.id) && x.cost !== null && x.cost <= CHEAP_MAX_COST)
        .sort((a, b) => a.cost - b.cost)
        .map((x) => (models[x.id].targets[0].efforts && models[x.id].targets[0].efforts.includes('low') ? `${x.id}:low` : x.id));
    const freeTail = cheap.filter((n) => !models[nameId(n)].paid);
    const paidTail = cheap.filter((n) => models[nameId(n)].paid);
    const cheapOrder = [...freeTail, ...extras, ...paidTail];

    inventory.sort((a, b) => ({ exposed: 0, offline: 1, hidden: 2 }[a.state] - { exposed: 0, offline: 1, hidden: 2 }[b.state]) || a.id.localeCompare(b.id));
    return { models, info, offline, inventory, familyToPublic, cheapOrder, hasRegistry };
}

module.exports = { buildModels, publicIdOf, variantOf, REASON_TEXT, NON_CHAT_RE, CHEAP_MAX_COST };
