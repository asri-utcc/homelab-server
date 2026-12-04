'use strict';
// Cost model — ต้นทุนจริงต่องานของแต่ละโมเดล (วัดจาก audit ไม่ใช่แค่ราคาต่อ token)
// ปัญหาเดิม (2026-12-04): router เทียบแค่ราคาต่อ token (Carbon 1.33 vs Hydrogen 1) แต่งานที่ได้ Carbon วิ่ง 20–45 รอบ
// อ่านบริบทหลายล้าน token ต่องาน → Carbon กิน ~72% ของถัง Gemini ทั้งสัปดาห์
//
// ทุกอย่าง dynamic: ราคามาจาก model registry, โมเดลใหม่ที่ยังไม่มีข้อมูลใช้ราคาจาก registry ไปก่อน
// และค่อยๆ เปลี่ยนเป็นค่าที่วัดได้เมื่อมีงานจริงสะสม (shrinkage) — ไม่มีชื่อโมเดลตายตัวในไฟล์นี้

const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const AUDIT_RUNS_DIR = path.join(process.env.AUDIT_DIR || path.join(HOME, '.gemini', 'audit'), 'runs');
const ROUTER_LOG = () => process.env.AI_ROUTER_LOG_FILE || path.join(HOME, '.gemini', 'ai-router-log.jsonl');
const USAGE_LEDGER = () => process.env.USAGE_LEDGER_FILE || path.join(HOME, '.gemini', 'usage-ledger.jsonl');

const LOOKBACK_MS = 14 * 24 * 3600 * 1000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const SHRINK_N = 6;          // ต้องมีงานจริง ~6 งานถึงจะเชื่อค่าที่วัดได้ครึ่งหนึ่ง
const CACHE_READ_FACTOR = 0.25;
const CACHE_WRITE_FACTOR = 1.25;
const BASE_PRICE = { inUsd: 1.5, outUsd: 7.5 }; // ราคาอ้างอิงของ cost index = 1 (ใช้เมื่อ registry ไม่มีราคา)

let cache = null;

function readJsonl(file, filter) {
    const out = [];
    try {
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
            if (!line || (filter && !filter(line))) continue;
            try { out.push(JSON.parse(line)); } catch (_) {}
        }
    } catch (_) {}
    return out;
}

function loadRuns(since) {
    const rows = [];
    let files = [];
    try { files = fs.readdirSync(AUDIT_RUNS_DIR).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort().slice(-2); } catch (_) {}
    for (const f of files) {
        for (const r of readJsonl(path.join(AUDIT_RUNS_DIR, f))) {
            if ((r.startedAt || 0) >= since && r.tokenUsage) rows.push(r);
        }
    }
    // งานที่รัน agy ตรงนอก dashboard (cron, คลิปรายวัน) — บันทึกผ่าน usage-ledger
    for (const r of readJsonl(USAGE_LEDGER())) {
        if ((r.startedAt || 0) >= since && r.tokenUsage) rows.push(r);
    }
    return rows;
}

/** ราคาต่อ 1M token ของโมเดล จาก registry (dynamic) — ไม่มี → ใช้ cost index × ราคาอ้างอิง */
function priceOf(model, registryModels, fallbackCostIndex = 1) {
    const e = registryModels && registryModels[model];
    const p = e && e.research && e.research.pricing;
    if (p && Number(p.inputUsdPer1M) > 0 && Number(p.outputUsdPer1M) > 0) return { inUsd: Number(p.inputUsdPer1M), outUsd: Number(p.outputUsdPer1M) };
    const idx = (e && e.suggested && Number(e.suggested.cost)) || fallbackCostIndex || 1;
    return { inUsd: BASE_PRICE.inUsd * idx, outUsd: BASE_PRICE.outUsd * idx };
}

function usdOf(u, price) {
    return ((u.inputTokens || 0) * price.inUsd
        + (u.cacheReadTokens || 0) * price.inUsd * CACHE_READ_FACTOR
        + (u.cacheWriteTokens || 0) * price.inUsd * CACHE_WRITE_FACTOR
        + (u.outputTokens || 0) * price.outUsd) / 1e6;
}

/** ความยากของงานจาก route log (session เดียวกัน · โมเดลเดียวกัน · ก่อนเริ่มงานไม่เกิน 5 นาที) */
function complexityIndex(since) {
    const bySession = new Map();
    for (const e of readJsonl(ROUTER_LOG(), (l) => l.includes('"route"'))) {
        if (e.event !== 'route' || !e.sessionId || !e.classification) continue;
        const ts = Date.parse(e.ts);
        if (!(ts >= since - 3600e3)) continue;
        const list = bySession.get(e.sessionId) || [];
        list.push({ ts, model: e.chosen && e.chosen.model, complexity: Number(e.classification.complexity) || null });
        bySession.set(e.sessionId, list);
    }
    return (run) => {
        const list = bySession.get(run.sessionId);
        if (!list) return null;
        const t = run.startedAt || 0;
        const hit = list.filter((x) => x.ts <= t + 10e3 && x.ts >= t - 300e3 && (!x.model || x.model === run.model))
            .sort((a, b) => b.ts - a.ts)[0];
        return hit ? hit.complexity : null;
    };
}

/**
 * สถิติต่อโมเดล: n, ต้นทุน $ ต่องาน (ค่ากลาง หลังปรับตามความยาก), บริบทต่อการเรียก (ค่ากลาง)
 * ใช้เฉพาะงานโมเดลเดียว (แชทเดี่ยว / งานอัตโนมัติ) — ด่านของ Cross-Team ได้สเปกที่ถูกย่อยมาแล้ว ทำให้เทียบไม่ได้
 */
function computeStats({ now = Date.now(), registryModels = null } = {}) {
    const since = now - LOOKBACK_MS;
    const cx = complexityIndex(since);
    const per = new Map();
    for (const r of loadRuns(since)) {
        const u = r.tokenUsage;
        if (!u || u.stages || !r.model || r.model === 'cross-team' || r.model === 'auto') continue;
        const usd = usdOf(u, priceOf(r.model, registryModels));
        if (!(usd > 0)) continue;
        const c = cx(r);
        const norm = c ? usd / (0.5 + c / 50) : usd / 1.5; // ความยาก 50 → หาร 1.5 (ค่ากลาง)
        const calls = Math.max(1, u.calls || 1);
        const ctxPerCall = ((u.inputTokens || 0) + (u.cacheReadTokens || 0) + (u.cacheWriteTokens || 0)) / calls;
        const s = per.get(r.model) || { n: 0, norm: [], ctx: [], usd: 0 };
        s.n++; s.norm.push(norm); s.ctx.push(ctxPerCall); s.usd += usd;
        per.set(r.model, s);
    }
    const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
    const out = {};
    for (const [model, s] of per) out[model] = { n: s.n, medianJobUsd: median(s.norm), medianCtxPerCall: Math.round(median(s.ctx)), totalUsd: Number(s.usd.toFixed(2)) };
    return out;
}

function getStats(opts = {}) {
    const now = Date.now();
    if (!opts.fresh && cache && now - cache.at < CACHE_TTL_MS) return cache.stats;
    let registryModels = opts.registryModels || null;
    if (!registryModels) {
        try { registryModels = (require('./model-registry').loadRegistry() || {}).models || null; } catch (_) { registryModels = null; }
    }
    const stats = computeStats({ now, registryModels });
    cache = { at: now, stats };
    return stats;
}

function familyMatch(family, model) {
    if (!family || !model) return false;
    if (family.model) return model === family.model;
    return Boolean(family.prefix) && model.startsWith(family.prefix);
}

/**
 * cost index ที่ใช้ให้คะแนน = ราคา registry ปรับด้วย "ความเปลืองต่องานที่วัดได้" ของตระกูลนั้น
 * เทียบกับค่าเฉลี่ยทุกตระกูลที่มีข้อมูล · ข้อมูลน้อย → ใกล้ราคา registry · จำกัด 0.6×–3× ของราคา registry
 */
function effectiveCost(family, families, stats = getStats()) {
    const base = Number(family && family.cost) || 1;
    const famStat = (f) => {
        const rows = Object.entries(stats).filter(([m]) => familyMatch(f, m)).map(([, s]) => s);
        const n = rows.reduce((a, s) => a + s.n, 0);
        if (!n) return null;
        const usd = rows.reduce((a, s) => a + s.medianJobUsd * s.n, 0) / n;
        return { n, usd, perIndex: usd / (Number(f.cost) || 1) };
    };
    const mine = famStat(family);
    if (!mine) return { cost: base, measured: null, n: 0 };
    const others = (families || []).map(famStat).filter(Boolean);
    const refPerIndex = others.length ? others.reduce((a, s) => a + s.perIndex * s.n, 0) / others.reduce((a, s) => a + s.n, 0) : mine.perIndex;
    const ratio = refPerIndex > 0 ? mine.perIndex / refPerIndex : 1; // >1 = งานของตระกูลนี้เปลือง token กว่าค่าเฉลี่ย
    const w = mine.n / (mine.n + SHRINK_N);
    const adjusted = base * (1 + w * (ratio - 1));
    return {
        cost: Number(Math.max(base * 0.6, Math.min(base * 3, adjusted)).toFixed(3)),
        measured: Number((base * ratio).toFixed(3)),
        n: mine.n
    };
}

function _resetForTests() { cache = null; }

module.exports = { LOOKBACK_MS, priceOf, usdOf, computeStats, getStats, effectiveCost, familyMatch, _resetForTests };
