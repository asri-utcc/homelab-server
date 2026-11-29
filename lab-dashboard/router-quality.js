'use strict';

/**
 * router-quality.js
 * -----------------------------------------------------------------------------
 * วงจรป้อนกลับของสมองกลาง (AI Router) — ใช้ร่วมกับ ai-router.js
 *
 *  1. สัญญาณคุณภาพ: ผู้ใช้กด 👍/👎 (explicit) หรือข้อความถัดไปในห้องเดิมบอกว่า "ยังไม่ได้ / แก้ใหม่" (implicit)
 *     → บันทึกต่อท้าย ai-router-outcomes.jsonl เป็น { event: 'quality', ... } ผูกกับงานล่าสุดของห้อง
 *  2. ยกระดับ (escalation): ห้องที่เพิ่งได้สัญญาณแย่ → ข้อความถัดไปขยับระดับงานขึ้น 1–2 ขั้นชั่วคราว
 *  3. เรียนรู้: ตระกูลโมเดลที่โดน 👎 / ล้มบ่อยเกินเกณฑ์ → หักคะแนนใน router
 *  4. ต้นทุนต่อโหมด: ค่ากลาง token ใหม่ (input+output) จาก audit log → % ของรอบโควตา 5 ชม. โดยประมาณ
 *
 * ทุกฟังก์ชันห้าม throw ออกนอกโมดูล (router ต้องทำงานต่อได้เสมอ)
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');

const outcomesFile = () => process.env.AI_ROUTER_OUTCOMES_FILE || path.join(os.homedir(), '.gemini/ai-router-outcomes.jsonl');
const auditRunsDir = () => path.join(process.env.AUDIT_DIR || path.join(os.homedir(), '.gemini', 'audit'), 'runs');

// ── ① ตรวจสัญญาณจากข้อความถัดไป ──────────────────────────────────────────────
// ดูเฉพาะต้นข้อความ (คำบ่นมักอยู่ต้นประโยค) เพื่อลดการจับผิดในคำสั่งงานใหม่ยาวๆ
const NEGATIVE_RE = /(แก้ใหม่|ทำใหม่|ยังไม่ได้|ยังไม่หาย|ยังเหมือนเดิม|ยังผิด|ยังพัง|ยัง\s*error|ผิดอีก|ผิดหมด|ไม่ถูกต้อง|ไม่ถูก(?!ใจ)|ไม่ทำงาน|ใช้ไม่ได้|ใช้งานไม่ได้|พังอีก|พังหมด|ไม่ใช่แบบนี้|ไม่เอาแบบนี้|ไม่ตรงกับที่|ไม่ครบ|ไม่เห็นมี|ไม่เห็นเปลี่ยน|ไม่ขึ้นเลย|still\s+(?:broken|not|fails?)|doesn'?t\s+work|not\s+working|wrong\s+again)/i;
const POSITIVE_RE = /^(?:ขอบคุณ|ดีมาก|เยี่ยม|สุดยอด|เจ๋ง|ได้แล้ว|ใช้ได้แล้ว|ทำงานได้แล้ว|เรียบร้อยดี|ถูกต้องแล้ว|perfect|great|thanks?|thank you|works now)/i;
const FEEDBACK_HEAD_CHARS = 160;
const FEEDBACK_WINDOW_MS = 45 * 60 * 1000;   // ข้อความต้องมาภายในเวลานี้หลังงานก่อนหน้าจบ
const ESCALATION_TTL_MS = 60 * 60 * 1000;     // การยกระดับมีผลชั่วคราว

function detectFeedback(text) {
    const head = String(text || '').trim().slice(0, FEEDBACK_HEAD_CHARS);
    if (!head) return null;
    if (NEGATIVE_RE.test(head)) return 'bad';
    if (POSITIVE_RE.test(head)) return 'good';
    return null;
}

// ── ② งานล่าสุดของแต่ละห้อง + สถานะยกระดับ (ในหน่วยความจำ; ฟื้นจากไฟล์เมื่อจำเป็น) ──────
const lastOutcomeBySession = new Map(); // sid -> { ts(ms), model, mode, team, tier, ok }
const escalationBySession = new Map();  // sid -> { level, until }

function noteLastOutcome(sessionId, entry) {
    if (!sessionId || !entry) return;
    lastOutcomeBySession.set(sessionId, {
        ts: Date.parse(entry.ts) || Date.now(),
        model: entry.model || null,
        mode: entry.mode || (entry.team ? 'team' : 'single'),
        team: Boolean(entry.team),
        tier: entry.predicted ? entry.predicted.tier : null,
        ok: entry.ok !== false
    });
}

function readOutcomeRowsSync(limit = 3000) {
    try {
        const raw = fs.readFileSync(outcomesFile(), 'utf8');
        return raw.trim().split('\n').slice(-limit).map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
    } catch (_) {
        return [];
    }
}

function lastOutcomeFor(sessionId) {
    if (!sessionId) return null;
    const mem = lastOutcomeBySession.get(sessionId);
    if (mem) return mem;
    const rows = readOutcomeRowsSync(400);
    for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r.sessionId === sessionId && r.event !== 'quality') {
            noteLastOutcome(sessionId, r);
            return lastOutcomeBySession.get(sessionId);
        }
    }
    return null;
}

/**
 * บันทึกสัญญาณคุณภาพของงานล่าสุดในห้อง
 * @returns {object|null} record ที่บันทึก (null = ไม่มีงานให้ผูก / หมดเวลา)
 */
const REF_MATCH_MS = 15 * 60 * 1000;

/** งานของห้องที่จบใกล้เวลา refTs ที่สุด (ใช้กับปุ่ม 👍/👎 บนข้อความเก่า) */
function outcomeNear(sessionId, refTs) {
    let best = null;
    for (const r of readOutcomeRowsSync(3000)) {
        if (r.sessionId !== sessionId || r.event === 'quality') continue;
        const d = Math.abs((Date.parse(r.ts) || 0) - refTs);
        if (d <= REF_MATCH_MS && (!best || d < best.d)) best = { d, r };
    }
    if (!best) return null;
    const r = best.r;
    return { ts: Date.parse(r.ts) || 0, model: r.model || null, mode: r.mode || (r.team ? 'team' : 'single'), team: Boolean(r.team), tier: r.predicted ? r.predicted.tier : null, ok: r.ok !== false };
}

function recordQuality({ sessionId, quality, source = 'explicit', jobId = null, refTs = null, now = Date.now() } = {}) {
    if (!sessionId || (quality !== 'good' && quality !== 'bad')) return null;
    const latest = lastOutcomeFor(sessionId);
    const refMs = Number(refTs) || (typeof refTs === 'string' ? Date.parse(refTs) : NaN);
    const last = Number.isFinite(refMs) && refMs > 0 ? (outcomeNear(sessionId, refMs) || null) : latest;
    if (!last) return null;
    const isLatest = Boolean(latest && Math.abs(latest.ts - last.ts) < 1000);
    if (source === 'implicit' && now - last.ts > FEEDBACK_WINDOW_MS) return null;
    const rec = {
        event: 'quality',
        ts: new Date(now).toISOString(),
        sessionId,
        quality,
        source,
        jobId: jobId || undefined,
        ref: { ts: new Date(last.ts).toISOString(), model: last.model, mode: last.mode, team: last.team, tier: last.tier }
    };
    try { fs.appendFileSync(outcomesFile(), JSON.stringify(rec) + '\n'); } catch (_) {}
    statsCache = null;
    if (!isLatest) return rec;   // ให้คะแนนข้อความเก่า → เรียนรู้อย่างเดียว ไม่ยกระดับห้อง
    if (quality === 'bad') {
        const prev = escalationBySession.get(sessionId);
        const level = Math.min(2, (prev && prev.until > now ? prev.level : 0) + 1);
        escalationBySession.set(sessionId, { level, until: now + ESCALATION_TTL_MS });
    } else {
        escalationBySession.delete(sessionId);
    }
    return rec;
}

/** 0 = ปกติ · 1–2 = ขยับระดับงานขึ้นกี่ขั้น */
function getEscalation(sessionId, now = Date.now()) {
    const e = sessionId ? escalationBySession.get(sessionId) : null;
    if (!e) return 0;
    if (e.until <= now) { escalationBySession.delete(sessionId); return 0; }
    return e.level;
}

// ── ③ สถิติคุณภาพต่อตระกูลโมเดล → คะแนนหัก ────────────────────────────────────
const EFFORT_SUFFIX_RE = /-(?:low|medium|high|xhigh|max)$/i;
function familyKey(model) {
    return String(model || '').trim().toLowerCase().replace(EFFORT_SUFFIX_RE, '');
}

const STATS_TTL_MS = 10 * 60 * 1000;
const STATS_WINDOW_MS = 30 * 24 * 3600 * 1000;
const MIN_SAMPLES = 6;
const BAD_RATE_FLOOR = 0.15;   // ล้ม/👎 ไม่เกินนี้ถือว่าปกติ
const PENALTY_SCALE = 30;      // badRate 0.45 → หัก 9 คะแนน
let statsCache = null;

function qualityStats(now = Date.now()) {
    if (statsCache && now - statsCache.at < STATS_TTL_MS) return statsCache.data;
    const rows = readOutcomeRowsSync(5000).filter((r) => (Date.parse(r.ts) || 0) >= now - STATS_WINDOW_MS);
    const fam = {};
    const bump = (key, field) => {
        if (!key || key === 'auto') return;
        fam[key] = fam[key] || { runs: 0, failed: 0, good: 0, bad: 0 };
        fam[key][field] += 1;
    };
    for (const r of rows) {
        if (r.event === 'quality') bump(familyKey(r.ref && r.ref.model), r.quality === 'bad' ? 'bad' : 'good');
        else if (!r.aborted) {
            bump(familyKey(r.model), 'runs');
            if (r.ok === false) bump(familyKey(r.model), 'failed');
        }
    }
    for (const k of Object.keys(fam)) {
        const f = fam[k];
        const n = f.runs;
        f.badRate = n ? Number(((f.failed + f.bad) / n).toFixed(3)) : 0;
        f.penalty = n >= MIN_SAMPLES ? Math.round(PENALTY_SCALE * Math.max(0, f.badRate - BAD_RATE_FLOOR)) : 0;
    }
    const data = { families: fam, windowDays: 30, at: new Date(now).toISOString() };
    statsCache = { at: now, data };
    return data;
}

function penaltyFor(model) {
    try {
        const f = qualityStats().families[familyKey(model)];
        return f ? f.penalty : 0;
    } catch (_) {
        return 0;
    }
}

// ── ④ ต้นทุนต่อโหมดจาก audit log ──────────────────────────────────────────────
// เหตุการณ์ 2026-11-27: งานทีม 1 งาน ≈ 25% ของรอบ 5 ชม. → ใช้เป็นจุดอ้างอิง แล้วเทียบโหมดอื่นด้วยอัตราส่วน token
const COST_TTL_MS = 60 * 60 * 1000;
const DEFAULT_COST_PCT = { team: 25, orchestrator: 20, review: 8, single: 1 };
const MIN_RUNS_FOR_RATIO = 5;
let costCache = null;

function modeOfRun(r) {
    const m = String(r.model || '');
    if (m === 'cross-team') return 'team';
    if (m === 'solo-review') return 'review';
    if (m.includes('orchestrator')) return 'orchestrator';
    return 'single';
}

function median(a) {
    if (!a.length) return null;
    const b = [...a].sort((x, y) => x - y);
    const m = Math.floor(b.length / 2);
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

function auditCostMedians(now = Date.now()) {
    if (costCache && now - costCache.at < COST_TTL_MS) return costCache.data;
    const byMode = { team: [], orchestrator: [], review: [], single: [] };
    try {
        const dir = auditRunsDir();
        const files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort().slice(-2);
        for (const f of files) {
            for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
                if (!line) continue;
                let r;
                try { r = JSON.parse(line); } catch (_) { continue; }
                if (r.source !== 'chat' || !r.tokenUsage) continue;
                const fresh = (Number(r.tokenUsage.inputTokens) || 0) + (Number(r.tokenUsage.outputTokens) || 0);
                if (fresh > 0) byMode[modeOfRun(r)].push(fresh);
            }
        }
    } catch (_) {}
    const data = {};
    for (const [k, v] of Object.entries(byMode)) data[k] = { n: v.length, median: median(v) };
    costCache = { at: now, data };
    return data;
}

/** % ของรอบโควตา 5 ชม. ที่งานโหมดนี้น่าจะใช้ (ประมาณการ) */
function estimateCostPct(mode, { teamRefPct = DEFAULT_COST_PCT.team } = {}) {
    const ref = Number.isFinite(Number(teamRefPct)) ? Number(teamRefPct) : DEFAULT_COST_PCT.team;
    if (mode === 'team') return ref;
    const fallback = Math.round(ref * (DEFAULT_COST_PCT[mode] ?? DEFAULT_COST_PCT.single) / DEFAULT_COST_PCT.team * 10) / 10;
    try {
        const med = auditCostMedians();
        const t = med.team;
        const m = med[mode];
        if (!t || !m || t.n < MIN_RUNS_FOR_RATIO || m.n < MIN_RUNS_FOR_RATIO || !t.median) return fallback;
        const pct = ref * (m.median / t.median);
        return Math.max(0.5, Math.min(60, Math.round(pct * 10) / 10));
    } catch (_) {
        return fallback;
    }
}

function _resetForTests() {
    lastOutcomeBySession.clear();
    escalationBySession.clear();
    statsCache = null;
    costCache = null;
}

module.exports = {
    detectFeedback,
    noteLastOutcome,
    lastOutcomeFor,
    recordQuality,
    getEscalation,
    familyKey,
    qualityStats,
    penaltyFor,
    auditCostMedians,
    estimateCostPct,
    FEEDBACK_WINDOW_MS,
    ESCALATION_TTL_MS,
    DEFAULT_COST_PCT,
    _resetForTests
};
