'use strict';

/**
 * ai-router.js
 * -----------------------------------------------------------------------------
 * 🧠 AI Router (สมองกลาง) — เลือกโมเดล/บัญชีให้อัตโนมัติ
 * Design: docs/ai-router.md
 *
 *  1. classifyTask()    : Flash Low → {type, complexity 0–100, risk, parallelizable, subtasks} → tier ต่ำ/กลาง/สูง/สูงมาก
 *  2. MODEL_FAMILIES    : คะแนนความเก่งต่อประเภทงาน + ต้นทุนโควตา ของแต่ละโมเดล
 *  3. buildCandidates() : ให้คะแนนทุก (โมเดล × บัญชี × effort) ด้วย pace 5h/weekly, load balance, stickiness
 *                         (subscription เรียงตามคะแนน, DeepSeek ต่อท้ายเสมอ)
 *  4. planSubagents()   : งานที่แบ่งขนานได้ → แนบคำสั่งให้ agy/Claude Code แตก subagent เอง
 *
 * Used by gemini-manager.js (chat 'auto' model) and server.js (/api/ai-router/* for cron).
 */

const { execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const est = require('./difficulty-estimator');
const quality = require('./router-quality');
const costModel = require('./cost-model');

const HOME_DIR = os.homedir();
const AGY_BIN = process.env.AGY_BIN || path.join(HOME_DIR, '.local/bin/agy');
const PROFILES_DIR = path.join(HOME_DIR, '.agy-profiles');
const TOKEN_REL = '.gemini/antigravity-cli/antigravity-oauth-token';
// node --test ตั้ง NODE_TEST_CONTEXT ให้ทุกไฟล์เทสต์ → ไม่ให้เทสต์เขียนปน log จริงที่ใช้ทำสถิติ
const LOG_FILE = process.env.AI_ROUTER_LOG_FILE
    || (process.env.NODE_TEST_CONTEXT ? path.join(os.tmpdir(), `ai-router-log-test-${process.pid}.jsonl`) : path.join(HOME_DIR, '.gemini/ai-router-log.jsonl'));
const CLASSIFY_CWD = path.join(HOME_DIR, '.gemini/router-tmp');
// ตัวคัดงานเริ่มต้น (แบบ Dynamic ผ่าน getClassifierModel() — เลือก Google workhorse ที่เร็วและคุ้มที่สุดอัตโนมัติ)
const CLASSIFIER_MODEL_OVERRIDE = process.env.AI_ROUTER_CLASSIFIER_MODEL || '';
const CLASSIFIER_MODEL = CLASSIFIER_MODEL_OVERRIDE || 'gemini-helium-low';
const OUTCOMES_FILE = process.env.AI_ROUTER_OUTCOMES_FILE || path.join(HOME_DIR, '.gemini/ai-router-outcomes.jsonl');
const CONFIG_FILE = process.env.AI_ROUTER_CONFIG_FILE || path.join(HOME_DIR, '.gemini/ai-router-config.json');

const DEFAULT_CONFIG = Object.freeze({
    // Cross-Team Orchestrator
    crossTeamEnabled: true,
    crossTeamMinComplexity: 85,          // 40..100 (default 85)
    crossTeamMaxWorkers: 3,              // 1..6 (default 3)
    crossTeamWorkerDefaultModel: 'helium', // dynamic workhorse: 'helium' | 'hydrogen' | 'neon' | 'carbon' | ...
    crossTeamAllowNeonWorkers: false,    // false = reserve Neon for Architect & xhigh/#สูงมาก
    crossTeamMaxReworkRounds: 1,         // 0..2
    crossTeamMinWorkerQuotaPct: 20,      // 5..60 (%)
    crossTeamMinSubtasks: 3,             // 2..6 ทีมเปิดเองเฉพาะงานที่ตัวคัดงานบอกว่าแบ่งได้อิสระอย่างน้อยกี่ส่วน
    teamEstCostPct: 25,                  // 5..60 (%) ต้นทุนงานทีม 1 งานโดยประมาณ (% ของรอบ 5 ชม.) — จากเหตุการณ์ 2026-11-27
    // เดี่ยว + ตรวจ (Solo + Review) และการไต่ระดับ
    soloReviewEnabled: true,             // งานโค้ดระดับสูง: ผู้ลงมือคนเดียว + ผู้ตรวจ 1 รอบ (แทนการแตกทีม)
    soloReviewMinComplexity: 65,         // 40..95 (ย้อนจำลอง log จริง: 65 ครอบคลุมงานที่เคยแตกทีม 57/73 โดยเพิ่มค่าตรวจให้งานเดี่ยวเดิมแค่ 15 งาน)
    executorStepDown: true,              // เมื่อมีผู้ตรวจ → ให้ผู้ลงมือเริ่มต่ำกว่าระดับงาน 1 ขั้น (ผู้ตรวจ/รอบแก้ไขใช้ระดับเต็ม)
    qualityLearning: true,               // ใช้สัญญาณ 👍/👎 และ "ยังไม่ได้/แก้ใหม่" ยกระดับห้องนั้น + หักคะแนนโมเดลที่พลาดบ่อย
    // Quota & Gemini Weekly
    geminiUseWeeklyLimit: true,          // include Gemini weekly alongside 5h
    geminiWeeklySoftGate: true,          // suppress auto cross-team if Gemini weekly behind pace
    fiveHourConservePct: 15,             // 5..40 (%)
    fiveHourCriticalPct: 8,              // 2..25 (%)
    // Cost Tiering & Continuation
    economyMode: 'balanced',             // 'economy' | 'balanced' | 'performance' | 'smart-ladder' (ไต่ระดับตามช่วงความยาก — ดู LADDER_BANDS)
    taskTiers: {},                       // { 'video.script': 'xhigh', ... } ทับระดับงานของ TASK_PROFILES (ปรับจากหน้า Settings ได้)
    claudeCodeEffort: 'auto',            // 'auto' = ให้สมองกลางเลือกตามระดับงาน | low|medium|high|xhigh|max = บังคับ effort ของ Claude Code ทุกบทบาท (แชท/cron/ทีมข้ามค่าย)
    continuationMaxComplexity: 74,       // 40..100 (caps short follow-ups like "ทำต่อเลย")
    // Gemini Web (acc1 / acc2) — Smart Split: แบ่งโหลดงานเบา–กลาง (ไม่ใช่โค้ดหนัก) ไปใช้โควตาเว็บเพิ่มอีก 2 ถัง
    geminiWebAutoEnabled: true,          // เปิดให้โหมด auto ดึง gemini-web (acc1/acc2) มาช่วยรับโหลดงานเบา–กลาง
    geminiWebMaxComplexity: 55,          // 20..80 (default 55): งานที่ซับซ้อนเกินนี้ล็อกอยู่กับ Native Engine
    geminiWebAllowCode: false,           // false = ล็อกงาน type=code ให้อยู่กับ Native Engine (agy/claude-code) เสมอ
    // Quota Burn-Rate Alert (Telegram)
    burnAlertEnabled: true,
    burnAlertDropPct: 30,                // 10..80 (% drop)
    burnAlertWindowMin: 60               // 15..240 (minutes)
});

const VALID_WORKER_MODELS = new Set(['helium', 'hydrogen', 'flash', 'neon', 'carbon', 'argon']);
function isValidWorkerModel(key) {
    if (!key) return false;
    if (VALID_WORKER_MODELS.has(key)) return true;
    try {
        return activeFamilies().some((f) => f.engine === 'agy' && !f.requires && f.id.replace(/^gemini-/, '') === key);
    } catch (_) {
        return false;
    }
}
const VALID_ECONOMY_MODES = new Set(['economy', 'balanced', 'performance', 'smart-ladder']);
const VALID_CLAUDE_EFFORT_CFG = new Set(['auto', 'low', 'medium', 'high', 'xhigh', 'max']);

// งานเฉพาะทางของระบบอัตโนมัติ (โรงงานวิดีโอ, cron, คลิปรายวัน ...) → ประเภท + ระดับ โดยไม่ต้องเรียกตัวคัดงาน
// ระดับเลือกจากความสำคัญของผลลัพธ์: เขียนบท/ค้นข่าว = สูง · อื่นๆ = กลาง (ข้อความไทยที่คนเห็นจริงไม่ใช้ระดับต่ำ)
const TASK_PROFILES = Object.freeze({
    'video.research.news': { type: 'analysis', tier: 'high', label: 'โรงงานวิดีโอ · ค้นข่าวจริง' },
    'video.research': { type: 'analysis', tier: 'medium', label: 'โรงงานวิดีโอ · ค้นข้อมูลหัวข้อ' },
    'video.script': { type: 'chat', tier: 'high', label: 'โรงงานวิดีโอ · เขียนบท/แบ่งซีน' },
    'video.script.repair': { type: 'code', tier: 'medium', label: 'โรงงานวิดีโอ · ซ่อม JSON บท' },
    'video.shorten': { type: 'chat', tier: 'medium', label: 'โรงงานวิดีโอ · ย่อบทหลังพากย์' },   // บทพากย์ภาษาไทยที่คนฟังจริง → ไม่ใช้ระดับต่ำ (เลี่ยง GPT-OSS)
    'video.vector-spec': { type: 'code', tier: 'medium', label: 'โรงงานวิดีโอ · ออกแบบภาพเวกเตอร์' },
    'video.scene-art-spec': { type: 'code', tier: 'medium', label: 'โรงงานวิดีโอ · สเปกฉาก 3D' },
    'video.style-learn': { type: 'analysis', tier: 'medium', label: 'โรงงานวิดีโอ · เรียนรู้สไตล์' },
    'video.revision': { type: 'chat', tier: 'medium', label: 'โรงงานวิดีโอ · แก้บทตามคำสั่ง' },
    'social.captions': { type: 'chat', tier: 'medium', label: 'โพสต์โซเชียล · แคปชัน/แฮชแท็ก' },   // ข้อความสาธารณะภาษาไทย
    // thrift: งานเบื้องหลังที่คนไม่ได้อ่านผลละเอียด → เลือกโมเดลที่ "ต้นทุนจริงต่องาน" ถูกสุดที่คุณภาพพอ (dynamic ตามโมเดลที่มีตอนนั้น)
    'content.topics': { type: 'chat', tier: 'low', thrift: true, label: 'คลิปรายวัน · คิดหัวข้อ' },
    'content.research': { type: 'analysis', tier: 'medium', label: 'คลิปรายวัน · ตรวจข้อมูลหัวข้อ' },
    'youtube.tuner': { type: 'analysis', tier: 'medium', thrift: true, label: 'YouTube Analytics · ปรับกลยุทธ์' },
    'cron.health': { type: 'analysis', tier: 'low', thrift: true, label: 'Cron · สืบสวนเหตุผิดปกติของเซิร์ฟเวอร์ (แจ้งเตือนจริง = สูง)' },
    'cron.default': { type: 'analysis', tier: 'low', thrift: true, label: 'งานอัตโนมัติทั่วไป' }
});
const TASK_TIER_COMPLEXITY = { low: 25, medium: 50, high: 70, xhigh: 88 };

function sanitizeTaskTiers(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
        const tier = String(v || '').trim().toLowerCase();
        if (TASK_PROFILES[k] && ['low', 'medium', 'high', 'xhigh'].includes(tier)) out[k] = tier;
    }
    return out;
}

function clampConfigInt(val, min, max, fallback) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function sanitizeConfig(raw, base = DEFAULT_CONFIG) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const b = { ...DEFAULT_CONFIG, ...(base && typeof base === 'object' ? base : {}) };
    const fiveHourConservePct = clampConfigInt(src.fiveHourConservePct !== undefined ? src.fiveHourConservePct : b.fiveHourConservePct, 5, 40, DEFAULT_CONFIG.fiveHourConservePct);
    const maxCritical = Math.min(25, Math.max(2, fiveHourConservePct - 2));
    const fiveHourCriticalPct = clampConfigInt(src.fiveHourCriticalPct !== undefined ? src.fiveHourCriticalPct : b.fiveHourCriticalPct, 2, maxCritical, Math.min(DEFAULT_CONFIG.fiveHourCriticalPct, maxCritical));
    const rawWorker = String(src.crossTeamWorkerDefaultModel !== undefined ? src.crossTeamWorkerDefaultModel : b.crossTeamWorkerDefaultModel).trim().toLowerCase();
    const rawEcon = String(src.economyMode !== undefined ? src.economyMode : b.economyMode).trim().toLowerCase();
    const rawClaudeEffort = String(src.claudeCodeEffort !== undefined ? src.claudeCodeEffort : b.claudeCodeEffort).trim().toLowerCase();
    return {
        crossTeamEnabled: src.crossTeamEnabled !== undefined ? Boolean(src.crossTeamEnabled) : Boolean(b.crossTeamEnabled),
        crossTeamMinComplexity: clampConfigInt(src.crossTeamMinComplexity !== undefined ? src.crossTeamMinComplexity : b.crossTeamMinComplexity, 40, 100, DEFAULT_CONFIG.crossTeamMinComplexity),
        crossTeamMaxWorkers: clampConfigInt(src.crossTeamMaxWorkers !== undefined ? src.crossTeamMaxWorkers : b.crossTeamMaxWorkers, 1, 6, DEFAULT_CONFIG.crossTeamMaxWorkers),
        crossTeamWorkerDefaultModel: isValidWorkerModel(rawWorker) ? rawWorker : DEFAULT_CONFIG.crossTeamWorkerDefaultModel,
        crossTeamAllowNeonWorkers: src.crossTeamAllowNeonWorkers !== undefined ? Boolean(src.crossTeamAllowNeonWorkers) : Boolean(b.crossTeamAllowNeonWorkers),
        crossTeamMaxReworkRounds: clampConfigInt(src.crossTeamMaxReworkRounds !== undefined ? src.crossTeamMaxReworkRounds : b.crossTeamMaxReworkRounds, 0, 2, DEFAULT_CONFIG.crossTeamMaxReworkRounds),
        crossTeamMinWorkerQuotaPct: clampConfigInt(src.crossTeamMinWorkerQuotaPct !== undefined ? src.crossTeamMinWorkerQuotaPct : b.crossTeamMinWorkerQuotaPct, 5, 60, DEFAULT_CONFIG.crossTeamMinWorkerQuotaPct),
        crossTeamMinSubtasks: clampConfigInt(src.crossTeamMinSubtasks !== undefined ? src.crossTeamMinSubtasks : b.crossTeamMinSubtasks, 2, 6, DEFAULT_CONFIG.crossTeamMinSubtasks),
        teamEstCostPct: clampConfigInt(src.teamEstCostPct !== undefined ? src.teamEstCostPct : b.teamEstCostPct, 5, 60, DEFAULT_CONFIG.teamEstCostPct),
        soloReviewEnabled: src.soloReviewEnabled !== undefined ? Boolean(src.soloReviewEnabled) : Boolean(b.soloReviewEnabled),
        soloReviewMinComplexity: clampConfigInt(src.soloReviewMinComplexity !== undefined ? src.soloReviewMinComplexity : b.soloReviewMinComplexity, 40, 95, DEFAULT_CONFIG.soloReviewMinComplexity),
        executorStepDown: src.executorStepDown !== undefined ? Boolean(src.executorStepDown) : Boolean(b.executorStepDown),
        qualityLearning: src.qualityLearning !== undefined ? Boolean(src.qualityLearning) : Boolean(b.qualityLearning),
        geminiUseWeeklyLimit: src.geminiUseWeeklyLimit !== undefined ? Boolean(src.geminiUseWeeklyLimit) : Boolean(b.geminiUseWeeklyLimit),
        geminiWeeklySoftGate: src.geminiWeeklySoftGate !== undefined ? Boolean(src.geminiWeeklySoftGate) : Boolean(b.geminiWeeklySoftGate),
        fiveHourConservePct,
        fiveHourCriticalPct,
        economyMode: VALID_ECONOMY_MODES.has(rawEcon) ? rawEcon : DEFAULT_CONFIG.economyMode,
        claudeCodeEffort: VALID_CLAUDE_EFFORT_CFG.has(rawClaudeEffort) ? rawClaudeEffort : DEFAULT_CONFIG.claudeCodeEffort,
        taskTiers: sanitizeTaskTiers(src.taskTiers !== undefined ? src.taskTiers : b.taskTiers),
        continuationMaxComplexity: clampConfigInt(src.continuationMaxComplexity !== undefined ? src.continuationMaxComplexity : b.continuationMaxComplexity, 40, 100, DEFAULT_CONFIG.continuationMaxComplexity),
        geminiWebAutoEnabled: src.geminiWebAutoEnabled !== undefined ? Boolean(src.geminiWebAutoEnabled) : Boolean(b.geminiWebAutoEnabled),
        geminiWebMaxComplexity: clampConfigInt(src.geminiWebMaxComplexity !== undefined ? src.geminiWebMaxComplexity : b.geminiWebMaxComplexity, 20, 80, DEFAULT_CONFIG.geminiWebMaxComplexity),
        geminiWebAllowCode: src.geminiWebAllowCode !== undefined ? Boolean(src.geminiWebAllowCode) : Boolean(b.geminiWebAllowCode),
        burnAlertEnabled: src.burnAlertEnabled !== undefined ? Boolean(src.burnAlertEnabled) : Boolean(b.burnAlertEnabled),
        burnAlertDropPct: clampConfigInt(src.burnAlertDropPct !== undefined ? src.burnAlertDropPct : b.burnAlertDropPct, 10, 80, DEFAULT_CONFIG.burnAlertDropPct),
        burnAlertWindowMin: clampConfigInt(src.burnAlertWindowMin !== undefined ? src.burnAlertWindowMin : b.burnAlertWindowMin, 15, 240, DEFAULT_CONFIG.burnAlertWindowMin)
    };
}

let _cfgCache = null;
let _cfgMtimeMs = -1;

function getConfig() {
    const filePath = process.env.AI_ROUTER_CONFIG_FILE || CONFIG_FILE;
    try {
        const st = fs.statSync(filePath);
        if (_cfgCache && st.mtimeMs === _cfgMtimeMs) return _cfgCache;
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        _cfgCache = sanitizeConfig(parsed, DEFAULT_CONFIG);
        _cfgMtimeMs = st.mtimeMs;
        return _cfgCache;
    } catch (_) {
        _cfgCache = { ...DEFAULT_CONFIG };
        _cfgMtimeMs = -1;
        return _cfgCache;
    }
}

function writeConfigAtomic(nextCfg) {
    const filePath = process.env.AI_ROUTER_CONFIG_FILE || CONFIG_FILE;
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp.${process.pid}.${Date.now()}`);
    fs.writeFileSync(tmpPath, JSON.stringify(nextCfg, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, filePath);
    try {
        _cfgMtimeMs = fs.statSync(filePath).mtimeMs;
    } catch (_) {
        _cfgMtimeMs = Date.now();
    }
    _cfgCache = nextCfg;
    return nextCfg;
}

function updateConfig(patch = {}) {
    const prev = getConfig();
    const next = sanitizeConfig(patch, prev);
    writeConfigAtomic(next);
    if (prev.geminiUseWeeklyLimit !== next.geminiUseWeeklyLimit) {
        quotaCache.clear();
    }
    return next;
}

function resetConfig() {
    const prev = getConfig();
    const next = { ...DEFAULT_CONFIG };
    writeConfigAtomic(next);
    if (prev.geminiUseWeeklyLimit !== next.geminiUseWeeklyLimit) {
        quotaCache.clear();
    }
    return next;
}

const AUTO_MODEL_ID = 'auto';
const PRIMARY_THRESHOLD = 20;   // % ที่ต้องเหลือเพื่อเป็นตัวเลือกแรก
const MIN_THRESHOLD = 5;        // ต่ำกว่านี้ถือว่าหมด
const UNKNOWN_QUOTA_PCT = 50;   // อ่านโควตาไม่ได้ → ถือว่าเหลือครึ่ง
const QUOTA_TTL_MS = 90 * 1000;
const CLASSIFY_TTL_MS = 2 * 60 * 60 * 1000;
const DEEPSEEK_MIN_BALANCE = 0.1;

// ── ② แคตตาล็อกโมเดล (v3): คะแนนความเก่งต่อประเภทงาน + ต้นทุนโควตา ─────────────
// q = คุณภาพที่ effort "medium" (0–100)
// cost = ราคา output ต่อ 1M token ÷ $7.50 (Hydrogen = 1.0) — Google: "Quota is consumed proportionally
//        to the cost of the tokens" ดังนั้นราคา = อัตรากินโควตาจริง (ตารางราคาที่บังยีให้มา 2026-11-21)
// Router ให้คะแนนทุก (โมเดล × บัญชี × effort) แล้วเรียงเอง ไม่ใช้ตารางลำดับตายตัวแล้ว
// Claude Code CLI รองรับ --effort low|medium|high|xhigh|max (ทดสอบแล้วกับ Opus/Sonnet/Haiku)
// Router เลือกเองได้ 4 ขั้น (ตรงกับ TIERS) · "max" เลือกได้เฉพาะผู้ใช้ (เมนูโมเดล / แท็ก / ตั้งค่าสมองกลาง)
const CLAUDE_CODE_ROUTE_EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const CLAUDE_CODE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CLAUDE_CODE_MODEL_RE = /^claude-code-([a-z0-9.]+?)(?:-(low|medium|high|xhigh|max))?$/i;

/** แยก id แบบ claude-code-opus-high → { base:'claude-code-opus', cli:'opus', effort:'high' } (effort=null ถ้าไม่ระบุ) */
function parseClaudeCodeModel(id) {
    const raw = String(id || '').trim();
    const m = CLAUDE_CODE_MODEL_RE.exec(raw);
    if (!m) return { base: raw, cli: raw.replace(/^claude-code-/, '').trim() || null, effort: null };
    return { base: `claude-code-${m[1].toLowerCase()}`, cli: m[1].toLowerCase(), effort: m[2] ? m[2].toLowerCase() : null };
}

const MODEL_FAMILIES = [
    { id: 'claude-opus', engine: 'agy', label: 'Claude Opus 5.5', variants: ['low', 'medium', 'high'], prefix: 'claude-opus-5-5-', q: { code: 97, analysis: 95, chat: 90 }, cost: 2.67 },
    { id: 'claude-sonnet', engine: 'agy', label: 'Claude Sonnet 5.5', variants: ['low', 'medium', 'high'], prefix: 'claude-sonnet-5-5-', q: { code: 90, analysis: 87, chat: 89 }, cost: 1.33 },
    // GPT-OSS 120B: อยู่ pool "Claude & GPT" เดียวกับ Claude บน agy (pool เล็ก) · ราคาตลาด ~$0.15/$0.60 (ประมาณการ
    // ไม่ได้อยู่ในตารางของบังยี) → กินโควตา pool นี้น้อยมาก เหมาะกับงานเบาที่อยากใช้ pool Claude & GPT แบบประหยัด
    { id: 'gpt-oss', engine: 'agy', label: 'GPT-OSS 120B', variants: ['medium'], prefix: 'gpt-oss-120b-', q: { code: 76, analysis: 78, chat: 80 }, cost: 0.08 },
    // ── Gemini (Antigravity 2026-12: Neon, Carbon, Helium, Hydrogen + Dynamic Registry Sync) ──
    // Neon: ตัวหลักที่ฉลาดและคุ้มค่าที่สุด · โค้ดซับซ้อนใกล้รุ่นท็อป · หลอนต่ำสุด · ปรับตามคำสั่งกลางทางได้ดี · pool Gemini
    { id: 'gemini-neon', engine: 'agy', label: 'Gemini 4 Neon', variants: ['low', 'medium', 'high', 'xhigh'], prefix: 'gemini-4-neon-', q: { code: 96, analysis: 96, chat: 92 }, cost: 2 },
    // Carbon: รุ่น deep verification ($4/$20) · ต้นทุนสูงกว่า Neon → Pareto จัดเป็นสำรองเมื่อมี Neon
    { id: 'gemini-carbon', engine: 'agy', label: 'Gemini 4 Carbon', variants: ['low', 'medium', 'high'], prefix: 'gemini-4-carbon-', q: { code: 92, analysis: 92, chat: 90 }, cost: 2.667 },
    // Orchestrator (Neon): Neon วางแผน + โมเดลเร็วลงมือ ในแชทเดียว · ใช้เฉพาะงานใหญ่ที่แบ่งได้ (requires: parallel)
    { id: 'gemini-orchestrator', engine: 'agy', label: 'Orchestrator (Neon)', variants: [null], model: 'gemini-pro-orchestrator-neon', q: { code: 98, analysis: 98, chat: 90 }, cost: 2.4, requires: 'parallel', nativeTeam: true },
    // Helium (2026-12-18): ม้างานประจำวันตัวใหม่แทน Hydrogen · AA Index 55 (vs Hydrogen 50) · ประหยัด output token >40% · เร็วขึ้น 2x
    // ราคาตลาด $1.50/$7.50 (=1.0) × efficiency ~0.74 → effective cost ~0.74 (อัปเดตสดจาก registry ได้ตลอด)
    { id: 'gemini-helium', engine: 'agy', label: 'Gemini Helium', variants: ['low', 'medium', 'high', 'xhigh'], prefix: 'gemini-helium-', q: { code: 91, analysis: 91, chat: 90 }, cost: 0.74 },
    // Hydrogen: ม้างานรุ่นก่อนหน้า · ราคา $1.50/$7.50 (=1.0) · ถูก Helium กลบใน Pareto (เก็บเป็นสำรองอัตโนมัติ)
    { id: 'gemini-hydrogen', engine: 'agy', label: 'Gemini 4 Hydrogen', variants: ['low', 'medium', 'high', 'xhigh'], prefix: 'gemini-4-hydrogen-', q: { code: 87, analysis: 88, chat: 88 }, cost: 1 },
    // Argon: รุ่นก่อนหน้า (legacy) ราคาเท่า Neon แต่ด้อยกว่า · ประโยชน์เดียวคือ pool แยก (weekly อย่างเดียว) ไว้ระบายโควตาที่จะหมดอายุ
    { id: 'gemini-argon', engine: 'agy', label: 'Gemini 4 Argon', variants: ['low', 'medium', 'high'], prefix: 'gemini-4-argon-', q: { code: 82, analysis: 84, chat: 84 }, cost: 2 },
    // Flash 3.8: สายประหยัด · ช้ากว่า Hydrogen 2–2.5× ในงานซับซ้อน · agentic/terminal ต่ำกว่าตระกูล 4
    { id: 'gemini-flash', engine: 'agy', label: 'Gemini 3.8 Flash', variants: ['low', 'medium', 'high'], prefix: 'gemini-3.8-flash-', q: { code: 70, analysis: 72, chat: 80 }, cost: 0.5 },
    // Claude Code CLI: effort ส่งผ่าน `--effort` (ชื่อโมเดล claude-code-<รุ่น>-<effort>) · id เดิมไม่มี suffix = ใช้ค่าเริ่มต้นของ CLI
    { id: 'claude-code-opus', engine: 'claude-code', label: 'Claude Code · Opus', variants: [...CLAUDE_CODE_ROUTE_EFFORTS], prefix: 'claude-code-opus-', q: { code: 98, analysis: 95, chat: 90 }, cost: 2.67 },
    { id: 'claude-code-sonnet', engine: 'claude-code', label: 'Claude Code · Sonnet', variants: [...CLAUDE_CODE_ROUTE_EFFORTS], prefix: 'claude-code-sonnet-', q: { code: 91, analysis: 87, chat: 89 }, cost: 1.33 },
    { id: 'claude-code-haiku', engine: 'claude-code', label: 'Claude Code · Haiku', variants: [...CLAUDE_CODE_ROUTE_EFFORTS], prefix: 'claude-code-haiku-', q: { code: 68, analysis: 66, chat: 78 }, cost: 0.15 }
];
const DEEPSEEK_MODELS = [
    { model: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', q: 86, vision: false },
    { model: 'deepseek-flash', label: 'DeepSeek V4.1 Flash', q: 74, vision: true }
];
// Gemini Web (Prompt-based tool calling ผ่าน gemini-web-proxy): แยกจาก MODEL_FAMILIES เพื่อไม่กระทบ Pareto/cost ของ agy
// ใช้เฉพาะงานเบา–กลาง (Smart Split) เพื่อประหยัดโควตา Native Engine และบาลานซ์ระหว่าง acc1/acc2
const GEMINI_WEB_FAMILIES = [
    { id: 'gemini-web-auto', slug: 'auto', engine: 'gemini-web', label: 'Gemini Web · Auto', variants: [null], q: { code: 70, analysis: 76, chat: 80 }, cost: 0.4 },
    { id: 'gemini-web-helium', slug: 'helium', engine: 'gemini-web', label: 'Gemini Web · Helium', variants: [null], q: { code: 80, analysis: 86, chat: 88 }, cost: 0.55 },
    { id: 'gemini-web-hydrogen', slug: 'hydrogen', engine: 'gemini-web', label: 'Gemini Web · 4 Hydrogen', variants: [null], q: { code: 76, analysis: 84, chat: 86 }, cost: 0.65 },
    { id: 'gemini-web-neon', slug: 'neon', engine: 'gemini-web', label: 'Gemini Web · Neon', variants: [null], q: { code: 80, analysis: 88, chat: 88 }, cost: 0.9 }
];
const ROUTES = {
    families: MODEL_FAMILIES.map(({ id, engine, label, variants, q, cost }) => ({ id, engine, label, variants, q, cost })),
    paid: DEEPSEEK_MODELS.map(({ model, q }) => ({ model, q }))
};
const TYPES = ['code', 'analysis', 'chat', 'quick'];

// ระดับความสำคัญ/ความพยายาม 4 ขั้น
const TIERS = ['low', 'medium', 'high', 'xhigh'];
const TIER_TH = { low: 'ต่ำ', medium: 'กลาง', high: 'สูง', xhigh: 'สูงมาก' };
const TIER_TARGET_Q = { low: 72, medium: 84, high: 91, xhigh: 96 };
const EFFORT_Q = { low: -6, medium: 0, high: 4, xhigh: 7, max: 9 };
const EFFORT_COST = { low: 0.6, medium: 1, high: 1.5, xhigh: 2.2, max: 3.2 };

const MODEL_LABELS = {};
for (const f of MODEL_FAMILIES) {
    for (const v of f.variants) {
        const id = f.model || `${f.prefix}${v}`;
        MODEL_LABELS[id] = v ? `${f.label} (${v === 'xhigh' ? 'XHigh' : v[0].toUpperCase() + v.slice(1)})` : f.label;
    }
}
for (const f of MODEL_FAMILIES) {
    if (f.engine !== 'claude-code') continue;
    MODEL_LABELS[f.id] = f.label;                 // id เดิม (ไม่ระบุ effort = ค่าเริ่มต้นของ CLI)
    MODEL_LABELS[`${f.prefix}max`] = `${f.label} (Max)`;
}
for (const d of DEEPSEEK_MODELS) MODEL_LABELS[d.model] = d.label;

let registry = null;
try {
    registry = require('./model-registry');
} catch (_) {
    registry = null;
}

let registryInitialized = false;
function ensureRegistryInit() {
    if (!registry || registryInitialized) return;
    registryInitialized = true;
    try {
        registry.init({
            families: MODEL_FAMILIES,
            deepseekModels: DEEPSEEK_MODELS.map((d) => ({ id: d.model, name: d.label, q: d.q })),
            claudeCodeModels: MODEL_FAMILIES.filter((f) => f.engine === 'claude-code').map((f) => ({ id: f.id, name: f.label })),
            listAccounts: listAgyAccounts,
            agyBin: AGY_BIN,
            healBinaryCache,
            isBinaryCrash,
            poolOf: agyPoolId
        });
    } catch (_) {}
}

// Orchestrator ทุกตัว (รวมที่ registry ค้นเจอเอง เช่น -argon / Carbon) แตกทีมในตัว → ใช้ได้เฉพาะงานที่แบ่งได้จริง
const ORCHESTRATOR_RE = /orchestrator/i;
// ราคา/ความเก่งของ Orchestrator ขึ้นกับ "สมอง" ที่ใช้วางแผน (เมนูในแอป: Neon / Carbon / Opus …)
// ราคาต่อ token = ราคาสมอง × 1.2 (ค่าแตกทีม) · ความเก่ง = สมอง +2 (ยึดตัว Neon เดิม: 2 × 1.2 = 2.4, 96 → 98)
// agy CLI ไม่รองรับ --effort กับ orchestrator (ทดสอบ 2026-12-02) → เลือกได้แค่สมอง ไม่ได้เลือกระดับ
const ORCHESTRATOR_BRAINS = [
    { re: /neon/i, family: 'gemini-neon' },
    { re: /argon/i, cost: 2, q: { code: 82, analysis: 84, chat: 84 } },   // Argon เดี่ยวถูกถอดแล้ว เหลือแค่ในโหมด Orchestrator
    { re: /opus/i, family: 'claude-opus' },
    { re: /^gemini-pro-orchestrator$|carbon/i, family: 'gemini-carbon', fallbackCost: 2.667, fallbackQ: { code: 92, analysis: 92, chat: 90 } }
];
function orchestratorEconomics(modelId, families) {
    const brain = ORCHESTRATOR_BRAINS.find((b) => b.re.test(modelId));
    if (!brain) return null;
    const base = brain.family ? families.find((x) => x.id === brain.family) : null;
    const cost = base ? base.cost : (brain.cost ?? brain.fallbackCost);
    const q = base ? base.q : (brain.q || brain.fallbackQ);
    if (!Number.isFinite(cost) || !q) return null;
    const up = (v) => Math.min(99, v + 2);
    return { cost: Number((cost * 1.2).toFixed(2)), q: { code: up(q.code), analysis: up(q.analysis), chat: up(q.chat) } };
}

function normalizeFamily(f, families = MODEL_FAMILIES) {
    if (!f || !ORCHESTRATOR_RE.test(`${f.id || ''} ${f.model || ''} ${f.prefix || ''}`)) return f;
    const eco = orchestratorEconomics(f.model || f.id, families);
    return { ...f, requires: 'parallel', nativeTeam: true, ...(eco || {}) };
}

function activeFamilies() {
    try {
        ensureRegistryInit();
        const fams = registry ? registry.getEffectiveFamilies(MODEL_FAMILIES) : MODEL_FAMILIES;
        return fams.map((f) => normalizeFamily(f, fams));
    } catch (_) {
        return MODEL_FAMILIES;
    }
}

function modelUsable(id) {
    try {
        ensureRegistryInit();
        return !registry || registry.isModelUsable(id);
    } catch (_) {
        return true;
    }
}

/** โมเดลที่ถูกกลบ (Pareto) สำหรับงานประเภทนี้ → ใช้เฉพาะตอน fallback */
function standbyIds(qType) {
    try {
        ensureRegistryInit();
        return registry && typeof registry.getStandbyIds === 'function' ? registry.getStandbyIds(qType) : new Set();
    } catch (_) {
        return new Set();
    }
}

/**
 * จัดบทบาทโมเดลแบบ Dynamic จาก activeFamilies() + Pareto + ต้นทุนจริง + ความฉลาด (q)
 * ไม่มีชื่อโมเดลตายตัว: เมื่อมีรุ่นใหม่ (เช่น Helium หรือรุ่นในอนาคต) ที่ฉลาดกว่า/คุ้มกว่า สมองกลางสลับให้อัตโนมัติทันที
 */
function avgFamilyQ(f) {
    const q = (f && f.q) || {};
    return ((Number(q.code) || 75) * 0.45 + (Number(q.analysis) || 75) * 0.35 + (Number(q.chat) || 75) * 0.20);
}

function isFamilyStandby(f, standbySet) {
    if (!f || !standbySet || standbySet.size === 0) return false;
    const variants = Array.isArray(f.variants) && f.variants.length ? f.variants : [null];
    return variants.every((v) => standbySet.has(f.model || `${f.prefix || ''}${v}`));
}

function resolveDynamicRoles(fams = null) {
    const families = Array.isArray(fams) ? fams : activeFamilies();
    const standbyCode = standbyIds('code');

    const googleSingles = families.filter((f) => f && f.engine === 'agy' && !f.requires
        && agyPoolId(f.model || `${f.prefix || ''}${(f.variants || [])[0] || ''}`) === 'gemini');

    const claudeSingles = families.filter((f) => f && !f.requires
        && (f.engine === 'claude-code' || (f.engine === 'agy' && /^claude/i.test(f.id || f.prefix || ''))));

    const maxGoogleQ = googleSingles.reduce((m, f) => Math.max(m, avgFamilyQ(f)), 0);
    // Google Flagship: ความฉลาดสูงสุดก่อน → non-standby (Pareto frontier) → คุ้มกว่าก่อน
    const googleFlagship = [...googleSingles]
        .sort((a, b) =>
            (Number(avgFamilyQ(b) >= maxGoogleQ - 1.5) - Number(avgFamilyQ(a) >= maxGoogleQ - 1.5))
            || (Number(!isFamilyStandby(b, standbyCode)) - Number(!isFamilyStandby(a, standbyCode)))
            || (avgFamilyQ(b) - avgFamilyQ(a))
            || (familyCost(a) - familyCost(b)))
        .map((f) => f.id);

    // Google Workhorse: รุ่นคุ้มค่า/ประหยัด (ต้นทุน ≤ 1.4 หรือไม่ใช่ตัวแพงสุด) → non-standby ก่อน → value (q/cost) → q
    const flagshipId = googleFlagship[0] || null;
    const googleWorkhorsePool = googleSingles.filter((f) => f.id !== flagshipId && familyCost(f) <= 1.5);
    const workhorseSrc = googleWorkhorsePool.length ? googleWorkhorsePool : googleSingles;
    const googleWorkhorse = [...workhorseSrc]
        .sort((a, b) =>
            (Number(!isFamilyStandby(b, standbyCode)) - Number(!isFamilyStandby(a, standbyCode)))
            || ((avgFamilyQ(b) / Math.max(0.25, familyCost(b))) - (avgFamilyQ(a) / Math.max(0.25, familyCost(a))))
            || (avgFamilyQ(b) - avgFamilyQ(a))
            || (familyCost(a) - familyCost(b)))
        .map((f) => f.id);

    // Claude Flagship (Opus-class) vs Workhorse (Sonnet-class)
    const maxClaudeQ = claudeSingles.reduce((m, f) => Math.max(m, avgFamilyQ(f)), 0);
    const claudeFlagship = claudeSingles
        .filter((f) => avgFamilyQ(f) >= maxClaudeQ - 2)
        .sort((a, b) => (Number(b.engine === 'claude-code') - Number(a.engine === 'claude-code')) || (avgFamilyQ(b) - avgFamilyQ(a)))
        .map((f) => f.id);
    const claudeWorkhorse = claudeSingles
        .filter((f) => !claudeFlagship.includes(f.id) && avgFamilyQ(f) >= 80)
        .sort((a, b) => (Number(b.engine === 'claude-code') - Number(a.engine === 'claude-code')) || (avgFamilyQ(b) - avgFamilyQ(a)))
        .map((f) => f.id);

    return {
        googleWorkhorse: googleWorkhorse.length ? googleWorkhorse : ['gemini-helium', 'gemini-hydrogen'],
        googleFlagship: googleFlagship.length ? googleFlagship : ['gemini-neon'],
        claudeWorkhorse: claudeWorkhorse.length ? claudeWorkhorse : ['claude-code-sonnet', 'claude-sonnet'],
        claudeFlagship: claudeFlagship.length ? claudeFlagship : ['claude-code-opus', 'claude-opus']
    };
}

/** เลือกโมเดล Google Workhorse ที่ดีที่สุดในขณะนี้สำหรับ effort ที่ระบุ (เช่น 'low' สำหรับตัวคัดงาน/handoff) */
function getBestWorkhorseModel(effort = 'low', fams = null) {
    const families = Array.isArray(fams) ? fams : activeFamilies();
    const roles = resolveDynamicRoles(families);
    const order = [...roles.googleWorkhorse, ...roles.googleFlagship];
    for (const fid of order) {
        const fam = families.find((f) => f.id === fid);
        if (!fam) continue;
        if (fam.model && modelUsable(fam.model)) return fam.model;
        if (fam.prefix && Array.isArray(fam.variants) && fam.variants.length) {
            const eff = fam.variants.includes(effort) ? effort : fam.variants[0];
            const id = `${fam.prefix}${eff}`;
            if (modelUsable(id)) return id;
        }
    }
    return `gemini-4-hydrogen-${effort}`;
}

function getClassifierModel() {
    if (CLASSIFIER_MODEL_OVERRIDE) return CLASSIFIER_MODEL_OVERRIDE;
    return getBestWorkhorseModel('low');
}

function getRoutes() {
    const fams = activeFamilies();
    return {
        families: fams.map(({ id, engine, label, variants, q, cost }) => ({ id, engine, label, variants, q, cost })),
        paid: DEEPSEEK_MODELS.filter((d) => modelUsable(d.model)).map(({ model, q }) => ({ model, q }))
    };
}

const CODE_HINT_RE = /code|โค้ด|bug|บั๊ก|แก้|fix|script|สคริปต์|deploy|config|\.js|\.py|function|error|api|sql|docker|pm2|git/i;
// Go / Bun runtime crash before the CLI even finishes starting — on this host that means a RAM bit flip in the
// page-cached binary (see homelab RAM notes). Evicting the file from page cache reloads it from disk.
const CRASH_RE = /unexpected fault address|fatal error: (fault|unexpected signal)|SIGSEGV|SIGBUS|SIGILL|segmentation (fault|violation)|illegal instruction|oh no: Bun has crashed|panic\(main thread\)|Segmentation fault at address|bun\.report\/\d+\.\d+|={20,}\r?\nBun v\d+\.\d+/i;
const AUTH_OR_BILLING_RE = /\b401\b|\b402\b|\b403\b|invalid_grant|please sign in|not logged in|run \/login|unauthori[sz]ed|forbidden|invalid.?api.?key|insufficient.?balance|payment.?required|subscription|upgrade|ineligible|credit balance|คุกกี้.*หมดอายุ|__Secure-1PSID|re-?authenticate|needs_login/i;
const QUOTA_OR_LIMIT_RE = /\b429\b|quota|resource[_ ]?exhausted|exhausted|rate.?limit|too many requests|hit your limit|usage limit|limit reached|session limit|5-?hour\s+limit|out of (?:extra )?usage|resets?\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|โควตา/i;
const RETRYABLE_ERR_RE = /\b429\b|\b402\b|\b403\b|\b401\b|\b502\b|\b503\b|\b504\b|quota|resource[_ ]?exhausted|exhausted|rate.?limit|too many requests|overloaded|capacity|insufficient.?balance|payment.?required|credit|please sign in|not logged in|run \/login|unauthori[sz]ed|forbidden|invalid.?api.?key|invalid_grant|subscription|upgrade|hit your limit|usage limit|limit reached|session limit|5-?hour\s+limit|out of (?:extra )?usage|expired|model.?not.?found|not.?available|ineligible|โควตา|คุกกี้.*หมดอายุ|ECONNREFUSED|ETIMEDOUT|fetch failed|socket hang up|gemini-web-proxy/i;

const AUTH_COOLDOWN_MS = 15 * 60 * 1000;
const INVALID_MODEL_RE = /invalid model selection|not recognized as a known model|unknown model|model .* not found/i;
const QUOTA_COOLDOWN_MS = 3 * 60 * 1000;
const TRANSIENT_COOLDOWN_MS = 90 * 1000;
const failureCooldowns = new Map(); // groupKey -> { until, kind, reason }

function isBinaryCrash(text) {
    return CRASH_RE.test(String(text || ''));
}

function summarizeCrashError(stderrText, engine = 'cli', fallback = '') {
    const raw = String(stderrText || '');
    const panicLine = raw.match(/panic\([^)]+\):[^\r\n]+/i)
        || raw.match(/(?:Segmentation fault|fatal error:|unexpected fault address|SIGSEGV|SIGBUS|SIGILL)[^\r\n]*/i);
    const detail = panicLine ? panicLine[0].trim() : (String(fallback || '').replace(/=+/g, '').trim() || 'SIGSEGV / RAM page-cache');
    return `${engine} crashed (${detail.slice(0, 100)})`;
}

let lastHealAt = 0;
/** Drop a binary from page cache (posix_fadvise DONTNEED) so the next exec re-reads it from disk. */
function healBinaryCache(file = AGY_BIN) {
    lastHealAt = Date.now();
    return new Promise((resolve) => {
        const code = 'import os,sys\np=os.path.realpath(sys.argv[1])\nfd=os.open(p,os.O_RDONLY)\nos.posix_fadvise(fd,0,0,os.POSIX_FADV_DONTNEED)\nos.close(fd)';
        execFile('python3', ['-c', code, file], { timeout: 15000 }, (err) => {
            logDecision({ source: 'heal', prompt: file, decision: null, event: 'heal', extra: { ok: !err, error: err ? err.message : undefined } });
            resolve(!err);
        });
    });
}

/** Failures in the same group share a cause, so failover skips the rest of that group. */
function failureGroup(candidate, crashed) {
    if (candidate.engine === 'gemini-web') return `gemini-web@${candidate.account || 'acc1'}`;
    if (candidate.engine !== 'agy') return candidate.engine;
    return crashed ? `agy@${candidate.account}` : `agy@${candidate.account}:${agyPoolId(candidate.model)}`;
}

function recordFailure(candidate, { crashed = false, errorText = '', outputText = '', stderrText = '' } = {}) {
    if (!candidate) return;
    const combined = [errorText, outputText, stderrText].filter(Boolean).join('\n');
    let kind = 'transient';
    let ttl = TRANSIENT_COOLDOWN_MS;
    if (AUTH_OR_BILLING_RE.test(combined)) {
        kind = 'auth';
        ttl = AUTH_COOLDOWN_MS;
    } else if (QUOTA_OR_LIMIT_RE.test(combined)) {
        kind = 'quota';
        ttl = QUOTA_COOLDOWN_MS;
    }
    const key = failureGroup(candidate, crashed);
    failureCooldowns.set(key, { until: Date.now() + ttl, kind, reason: combined.slice(0, 160) });
    if (candidate.engine === 'agy' && candidate.account) {
        quotaCache.delete(candidate.account);
    } else if (candidate.engine === 'claude-code' || candidate.engine === 'deepseek' || candidate.engine === 'gemini-web') {
        providerQuotaCache = null;
        quotaCache.delete('g1');
        if (candidate.engine === 'gemini-web') {
            try { require('./gemini-web-agent').clearQuotaCache(); } catch (_) {}
        }
    }
}

function isInCooldown(candidate) {
    if (!candidate) return false;
    const now = Date.now();
    for (const key of [failureGroup(candidate, false), failureGroup(candidate, true)]) {
        const rec = failureCooldowns.get(key);
        if (!rec) continue;
        if (rec.until > now) return true;
        failureCooldowns.delete(key);
    }
    return false;
}

function clearCooldowns() {
    failureCooldowns.clear();
    quotaCache.clear();
    providerQuotaCache = null;
}

function getCooldowns() {
    const now = Date.now();
    const out = {};
    for (const [k, rec] of failureCooldowns.entries()) {
        if (rec.until > now) out[k] = { ...rec, remainingSec: Math.ceil((rec.until - now) / 1000) };
        else failureCooldowns.delete(k);
    }
    return out;
}

function engineOf(model) {
    if (model.startsWith('claude-code-')) return 'claude-code';
    if (model.startsWith('deepseek-')) return 'deepseek';
    if (model.startsWith('gemini-web-')) return 'gemini-web';
    return 'agy';
}

function modelLabel(model) {
    if (MODEL_LABELS[model]) return MODEL_LABELS[model];
    if (typeof model === 'string' && model.startsWith('gemini-web-')) {
        try {
            return require('./gemini-web-agent').modelLabel(model);
        } catch (_) {}
    }
    try {
        for (const f of activeFamilies()) {
            if (f.model && f.model === model) return f.label || model;
            if (f.prefix && model && model.startsWith(f.prefix)) {
                const v = model.slice(f.prefix.length);
                if (v) {
                    const pretty = v === 'xhigh' ? 'XHigh' : v[0].toUpperCase() + v.slice(1);
                    return `${f.label} (${pretty})`;
                }
                return f.label || model;
            }
        }
        if (registry) {
            ensureRegistryInit();
            const snap = registry.getSnapshot();
            const entry = snap && Array.isArray(snap.models) && snap.models.find((m) => m && m.id === model);
            if (entry && entry.name) return entry.name;
        }
    } catch (_) {}
    return model;
}

// ── บัญชี Google Antigravity ──────────────────────────────────────────────────
function readTokenEmail(home) {
    try {
        const raw = JSON.parse(fs.readFileSync(path.join(home, TOKEN_REL), 'utf8'));
        return raw.id_token_email || null;
    } catch (_) {
        return null;
    }
}

/** บัญชีหลัก ($HOME) + ทุกโฟลเดอร์ใน ~/.agy-profiles/ ที่ล็อกอินแล้ว เรียงตามชื่อ */
function listAgyAccounts() {
    const accounts = [{ id: 'g1', label: 'Google#1', home: HOME_DIR }];
    try {
        const dirs = fs.readdirSync(PROFILES_DIR, { withFileTypes: true })
            .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
            .map((d) => d.name)
            .sort();
        for (const name of dirs) {
            const n = accounts.length + 1;
            accounts.push({ id: `g${n}`, label: `Google#${n}`, home: path.join(PROFILES_DIR, name), profile: name });
        }
    } catch (_) {}
    return accounts.map((a) => {
        const ready = fs.existsSync(path.join(a.home, TOKEN_REL));
        return { ...a, ready, email: ready ? readTokenEmail(a.home) : null };
    });
}

function getAgyAccountExact(id) {
    const all = listAgyAccounts();
    return all.find((a) => a.id === id) || all[0];
}

function getAgyAccount(id) {
    const all = listAgyAccounts();
    return all.find((a) => a.id === id && a.ready)
        || all.find((a) => a.ready)
        || all.find((a) => a.id === id)
        || all[0];
}

function agyTokenFile(account) {
    return path.join(account.home, TOKEN_REL);
}

function agyBrainDir(account) {
    return path.join(account.home, '.gemini/antigravity-cli/brain');
}

// ── ③ โควตา ───────────────────────────────────────────────────────────────────
let quotaProvider = null;         // injected: async ({ accountId }) => getQuotaSummary result
let providerQuotaProvider = null; // injected: async () => ({ deepseek, claudeWeb }) independent of g1
const quotaCache = new Map();     // accountId -> { at, data }
let providerQuotaCache = null;    // { at, data }

function setQuotaProvider(fn) {
    quotaProvider = fn;
    quotaCache.clear(); // provider ใหม่ → ทิ้งผลเก่า (กันค่า null ที่แคชไว้ก่อนฉีด provider)
}

function setProviderQuotaProvider(fn) {
    providerQuotaProvider = fn;
}

function hasQuotaProvider() {
    return Boolean(quotaProvider);
}

// ── Quota Burn-Rate Tracker & Telegram Alert ─────────────────────────────────
const quotaSnapshots = new Map();  // key -> [{ ts, pct }]
const burnAlertLastAt = new Map(); // key -> ts
let telegramNotifier = null;

function setTelegramNotifier(fn) {
    telegramNotifier = typeof fn === 'function' ? fn : null;
}

function sendBurnRateTelegram(htmlMsg) {
    if (telegramNotifier) {
        try { Promise.resolve(telegramNotifier(htmlMsg)).catch(() => {}); } catch (_) {}
        return;
    }
    execFile('/usr/bin/python3', ['/home/dev/projects/notify-telegram.py', htmlMsg], { timeout: 15000 }, () => {});
}

function recordQuotaSnapshot(accountId, quotaData, now = Date.now()) {
    if (!quotaData || !quotaData.ok || !Array.isArray(quotaData.pools)) return;
    const cfg = getConfig();
    const windowMs = cfg.burnAlertWindowMin * 60 * 1000;
    const accLabel = quotaData.accountLabel || String(accountId || 'g1').toUpperCase();

    const checkEntry = (poolId, poolName, winName, winObj) => {
        if (!winObj || typeof winObj.remainingPct !== 'number') return;
        const pct = Math.max(0, Math.min(100, Math.round(winObj.remainingPct)));
        const key = `${accountId}:${poolId}:${winName}`;
        const list = (quotaSnapshots.get(key) || []).filter((s) => now - s.ts <= windowMs);
        list.push({ ts: now, pct });
        quotaSnapshots.set(key, list);

        let maxPct = pct;
        for (const s of list) {
            if (s.pct > maxPct) maxPct = s.pct;
        }
        const dropPct = maxPct - pct;
        if (!cfg.burnAlertEnabled || dropPct < cfg.burnAlertDropPct) return;
        // กันแจ้งเตือนมั่ว: ต้องลดจริงและค้างอยู่ (ไม่ใช่ค่ากระโดดชั่วคราว) — snapshot ก่อนหน้าต้องต่ำใกล้เคียงกันและห่างกัน ≥ 2 นาที
        const prev = list.length >= 2 ? list[list.length - 2] : null;
        // หาจุดเริ่มของช่วงต่ำ "ต่อเนื่องล่าสุด" (วนย้อนจากท้าย list) กันค่าแกว่ง 60%->90%->60%
        let lowStartTs = now;
        for (let i = list.length - 1; i >= 0 && list[i].pct <= pct + 3; i--) lowStartTs = list[i].ts;
        if (!prev || prev.pct > pct + 3 || (now - lowStartTs) < 120000) return;
        // กัน spam: dedupe ตาม label+pool+window (ข้ามบัญชีที่ใช้ pool ร่วมกัน) และ cooldown อย่างน้อย 3 ชม.
        const dedupeKey = `${accLabel}:${poolId}:${winName}`;
        const cooldownMs = Math.max(windowMs, 3 * 3600 * 1000);
        const lastAlert = Math.max(burnAlertLastAt.get(key) || 0, burnAlertLastAt.get(dedupeKey) || 0);
        if (now - lastAlert < cooldownMs) return;

        burnAlertLastAt.set(key, now);
        burnAlertLastAt.set(dedupeKey, now);
        logDecision({
            source: 'burn-alert',
            prompt: `${accLabel} ${poolId} (${winName})`,
            decision: null,
            event: 'burn-alert',
            extra: { account: accountId, pool: poolId, window: winName, fromPct: maxPct, toPct: pct, dropPct, windowMin: cfg.burnAlertWindowMin }
        });
        const resetTxt = winObj.resetTime ? ` · รีเซ็ต ${winObj.resetTime}` : '';
        const msg = `⚠️ <b>โควตา AI ลดลงเร็ว (ยืนยันแล้ว)</b>\n`
            + `• บัญชี: <b>${accLabel}</b> · กลุ่ม <b>${poolName || poolId}</b> (${winName})\n`
            + `• ลดลง: <b>-${dropPct}%</b> ภายใน ${cfg.burnAlertWindowMin} นาที (${maxPct}% → <b>${pct}%</b>)${resetTxt}`
            + `\n<i>แจ้งซ้ำไม่เกินทุก 3 ชม. ต่อกลุ่ม</i>`;
        sendBurnRateTelegram(msg);
    };

    for (const pool of quotaData.pools) {
        if (!pool || !pool.id) continue;
        if (pool.fiveHour) checkEntry(pool.id, pool.name, '5h', pool.fiveHour);
        else if (typeof pool.remainingPct === 'number') checkEntry(pool.id, pool.name, '5h', { remainingPct: pool.remainingPct, resetTime: pool.resetTime });
        if (pool.weekly) checkEntry(pool.id, pool.name, 'weekly', pool.weekly);
    }
    if (quotaData.claudeWeb && quotaData.claudeWeb.ok) {
        if (quotaData.claudeWeb.fiveHour) checkEntry('claude-pro', 'Claude Pro', '5h', quotaData.claudeWeb.fiveHour);
        if (quotaData.claudeWeb.weekly) checkEntry('claude-pro', 'Claude Pro', 'weekly', quotaData.claudeWeb.weekly);
    }
    if (quotaData.geminiWeb) {
        const gwAccounts = Array.isArray(quotaData.geminiWeb.accounts) && quotaData.geminiWeb.accounts.length
            ? quotaData.geminiWeb.accounts
            : (quotaData.geminiWeb.ok ? [{ id: 'acc1', label: 'Web #1', ...quotaData.geminiWeb }] : []);
        for (const gwAcc of gwAccounts) {
            if (!gwAcc || !gwAcc.ok) continue;
            const poolId = `gemini-web-${gwAcc.id || 'acc1'}`;
            const poolLbl = `Gemini ${gwAcc.label || 'Web Pro'}`;
            if (gwAcc.fiveHour) checkEntry(poolId, poolLbl, '5h', gwAcc.fiveHour);
            if (gwAcc.weekly) checkEntry(poolId, poolLbl, 'weekly', gwAcc.weekly);
        }
    }
}

function getBurnRateStatus(now = Date.now()) {
    const cfg = getConfig();
    const windowMs = cfg.burnAlertWindowMin * 60 * 1000;
    const items = [];
    for (const [key, list] of quotaSnapshots.entries()) {
        const recent = list.filter((s) => now - s.ts <= windowMs);
        if (!recent.length) continue;
        const currentPct = recent[recent.length - 1].pct;
        const maxPctInWindow = recent.reduce((m, s) => (s.pct > m ? s.pct : m), currentPct);
        items.push({
            key,
            currentPct,
            maxPctInWindow,
            dropPct: maxPctInWindow - currentPct,
            samples: recent.length,
            windowMin: cfg.burnAlertWindowMin,
            lastAlertAt: burnAlertLastAt.get(key) || null
        });
    }
    return items.sort((a, b) => b.dropPct - a.dropPct);
}

async function getAccountQuota(accountId) {
    const hit = quotaCache.get(accountId);
    if (hit && Date.now() - hit.at < QUOTA_TTL_MS) return hit.data;
    let data = null;
    try {
        data = quotaProvider ? await quotaProvider({ accountId }) : null;
    } catch (err) {
        data = { ok: false, error: err.message };
    }
    quotaCache.set(accountId, { at: Date.now(), data });
    if (data && data.ok) recordQuotaSnapshot(accountId, data);
    return data;
}

async function getFreshAccountQuota(accountId, maxAgeMs = 25000) {
    const hit = quotaCache.get(accountId);
    if (hit && Date.now() - hit.at < maxAgeMs) return hit.data;
    quotaCache.delete(accountId);
    return getAccountQuota(accountId);
}

async function getProviderQuotas(primaryAccountQuota = null) {
    if (providerQuotaCache && Date.now() - providerQuotaCache.at < QUOTA_TTL_MS) {
        return providerQuotaCache.data;
    }
    let data = null;
    if (providerQuotaProvider) {
        try {
            data = await providerQuotaProvider();
        } catch (_) {
            data = null;
        }
    }
    if (!data && primaryAccountQuota && (primaryAccountQuota.deepseek !== undefined || primaryAccountQuota.claudeWeb !== undefined || primaryAccountQuota.geminiWeb !== undefined)) {
        data = {
            deepseek: primaryAccountQuota.deepseek || null,
            claudeWeb: primaryAccountQuota.claudeWeb || null,
            geminiWeb: primaryAccountQuota.geminiWeb || null
        };
    }
    if (!data) {
        const g1q = await getAccountQuota('g1');
        data = {
            deepseek: (g1q && g1q.deepseek) || null,
            claudeWeb: (g1q && g1q.claudeWeb) || null,
            geminiWeb: (g1q && g1q.geminiWeb) || null
        };
    }
    providerQuotaCache = { at: Date.now(), data };
    return data;
}

function agyPoolId(model) {
    if (/argon/i.test(model)) return 'argon';
    if (/^(claude|gpt)/i.test(model)) return 'claude';
    return 'gemini';
}

const FALLBACK_UNKNOWN_PCT = 15; // ใช้เป็นตัวสำรอง tier 2 ไม่แซงหน้าบัญชีที่โควตาดี > 20%

/** % ที่เหลือของโมเดล agy ในบัญชีนี้; null = โมเดล/บัญชีนี้ใช้ไม่ได้ (ควรถูกข้าม) */
function agyRemainingPct(quota, model) {
    if (!quota || !quota.ok) {
        if (quota && quota.authError) return null;
        return FALLBACK_UNKNOWN_PCT;
    }
    const poolId = agyPoolId(model);
    const pool = (quota.pools || []).find((p) => p.id === poolId);
    if (pool) return pool.remainingPct;
    if ((quota.unavailablePools || []).some((p) => p.id === poolId)) return null;
    return FALLBACK_UNKNOWN_PCT;
}

/** % ที่เหลือของ Claude Pro (Claude Code CLI); null = ไม่ได้สมัคร / หมดสิทธิ์ / ยังไม่ได้ตั้งค่า */
function claudeProRemainingPct(cw) {
    if (!cw) return null;
    if (!cw.ok) {
        if (cw.configured === false || cw.unsubscribed || cw.authError) return null;
        if (cw.configured && cw.transient) return FALLBACK_UNKNOWN_PCT;
        return null;
    }
    if (cw.plan && /^(free|none)$/i.test(String(cw.plan).trim())) return null;
    const vals = [cw.fiveHour, cw.weekly].filter(Boolean).map((w) => w.remainingPct);
    return vals.length ? Math.min(...vals) : FALLBACK_UNKNOWN_PCT;
}

function deepseekUsable(ds) {
    if (!ds || !ds.ok) return false;
    return Boolean(ds.isAvailable) && parseFloat(ds.totalBalance || '0') > DEEPSEEK_MIN_BALANCE;
}

// ── ③ Budget & Pace Engine ────────────────────────────────────────────────────
// surplus = (% ที่เหลือ) − (% เวลาที่เหลือก่อนรีเซ็ต)
//   > 0 → ใช้ช้ากว่างบ (เหลือเฟือ) · < 0 → ใช้เร็วเกินงบ ต้องถนอม
// ใช้หน้าต่างที่ "ตึงที่สุด" (surplus ต่ำสุด) เป็นตัวตัดสิน
const WINDOW_MS = { '5h': 5 * 3600 * 1000, weekly: 7 * 24 * 3600 * 1000 };
const BOOST_SURPLUS = 0.2;
const CONSERVE_SURPLUS = -0.15;
const NEAR_RESET_FRAC = 0.2;
const NEAR_RESET_MIN_PCT = 20;
const EXPIRING_WINDOW_FRAC = 0.35; // โบนัส "ใช้หรือทิ้ง" เฉพาะช่วง 35% สุดท้ายของรอบรายสัปดาห์ (~2.5 วัน)
const FIVE_HOUR_CONSERVE_PCT = 15; // รอบ 5 ชม. ทำให้ถนอมเฉพาะตอนเหลือน้อยกว่านี้
const BUDGET_TH = { surge: '🟣 ใช้เต็มที่ (ใกล้รีเซ็ต)', boost: '🟢 ฟุ่มเฟือยได้', normal: '🔵 ปกติ', conserve: '🟡 ถนอม', critical: '🔴 ประหยัดสุด', unknown: '⚪ ไม่ทราบโควตา' };
// ลำดับความเข้มงวด: ตัวที่เข้มกว่าชนะเสมอ (มีหน้าต่างไหนวิกฤต → ทั้ง pool วิกฤต)
const MODE_RANK = { critical: 0, conserve: 1, normal: 2, boost: 3, surge: 4 };
const CRITICAL_SURPLUS = -0.35;
const FIVE_HOUR_CRITICAL_PCT = 8;
const SURGE_TIME_FRAC = 0.1;     // เหลือเวลา < 10% ของรอบ
const SURGE_MIN_PCT = 40;        // แต่ยังเหลือโควตา ≥ 40% → ใช้ให้หมดก่อนทิ้ง
const WEEKLY_PACE_CONSERVE = 1.3; // ใช้รอบรายสัปดาห์เร็วกว่าเวลา 1.3 เท่า → ถนอม
const WEEKLY_PACE_CRITICAL = 1.7; // เร็วกว่า 1.7 เท่า (และใช้ไปแล้ว ≥ 40%) → ประหยัดสุด

function windowPace(name, w) {
    if (!w || typeof w.remainingPct !== 'number') return null;
    const R = w.remainingPct;
    const resetMs = w.resetTime ? Date.parse(w.resetTime) : NaN;
    // รอบที่ยังไม่เริ่มนับ (ไม่มีเวลารีเซ็ต + เต็ม) ไม่ใช่ข้อจำกัด
    if (Number.isNaN(resetMs) && R >= 99) return null;
    const len = WINDOW_MS[name] || WINDOW_MS['5h'];
    const timeLeftFrac = Number.isNaN(resetMs) ? 0.5 : Math.max(0, Math.min(1, (resetMs - Date.now()) / len));
    return {
        name,
        remainingPct: R,
        timeLeftFrac: Number(timeLeftFrac.toFixed(3)),
        hoursLeft: Number.isNaN(resetMs) ? null : Number(((resetMs - Date.now()) / 3600000).toFixed(1)),
        surplus: Number((R / 100 - timeLeftFrac).toFixed(3))
    };
}

function assessBudget(windows, cfg = getConfig()) {
    const paces = windows.map(([n, w]) => windowPace(n, w)).filter(Boolean);
    if (!paces.length) return { mode: 'normal', surplus: 0, remainingPct: 100, windows: [] };
    const remainingPct = Math.min(...paces.map((p) => p.remainingPct));
    const conservePct = Number.isFinite(cfg && cfg.fiveHourConservePct) ? cfg.fiveHourConservePct : FIVE_HOUR_CONSERVE_PCT;
    const criticalPct = Number.isFinite(cfg && cfg.fiveHourCriticalPct) ? cfg.fiveHourCriticalPct : FIVE_HOUR_CRITICAL_PCT;
    // รอบ 5 ชม. สั้นและรีเซ็ตเร็ว: ถ้าใช้เร็วกว่างบแต่ยังเหลือ ≥ conservePct ไม่นับเป็นข้อจำกัด
    // (ให้รอบรายสัปดาห์เป็นตัวตัดสิน) — ถนอมเพราะ 5 ชม. เฉพาะตอนเหลือ < conservePct จริงๆ
    const relaxed = (p) => p.name === '5h' && p.remainingPct >= conservePct && p.surplus < 0;
    const modeOf = (p) => {
        if (p.name === '5h' && p.remainingPct < criticalPct) return 'critical';
        if (p.name === '5h' && p.remainingPct < conservePct) return 'conserve';
        if (relaxed(p)) return 'normal';
        if (p.surplus < CRITICAL_SURPLUS || p.remainingPct < criticalPct) return 'critical';
        if (p.surplus < CONSERVE_SURPLUS) return 'conserve';
        if (p.timeLeftFrac < SURGE_TIME_FRAC && p.remainingPct >= SURGE_MIN_PCT) return 'surge';
        if (p.surplus >= BOOST_SURPLUS) return 'boost';
        if (p.timeLeftFrac < NEAR_RESET_FRAC && p.remainingPct >= NEAR_RESET_MIN_PCT) return 'boost';
        return 'normal';
    };
    const modes = paces.map(modeOf);
    // อัตราการใช้รอบรายสัปดาห์: ใช้ไป / เวลาที่ผ่านไป — ใช้เร็วกว่าเวลาเกินเกณฑ์ → บังคับถนอม/ประหยัดสุด
    // (เดิมดูแค่ surplus: เหลือ 23% ตอนผ่านไป 43% ของรอบ ได้แค่ "ถนอม" แล้วยังเลือก Carbon อยู่)
    paces.forEach((p, i) => {
        if (p.name !== 'weekly') return;
        const used = 1 - p.remainingPct / 100;
        const elapsed = Math.max(0.05, 1 - p.timeLeftFrac);
        p.pace = Number((used / elapsed).toFixed(2));
        const paceCritical = Number.isFinite(cfg && cfg.weeklyPaceCritical) ? cfg.weeklyPaceCritical : WEEKLY_PACE_CRITICAL;
        const paceConserve = Number.isFinite(cfg && cfg.weeklyPaceConserve) ? cfg.weeklyPaceConserve : WEEKLY_PACE_CONSERVE;
        if (used >= 0.4 && p.pace >= paceCritical) modes[i] = 'critical';
        else if (used >= 0.25 && p.pace >= paceConserve && MODE_RANK[modes[i]] > MODE_RANK.conserve) modes[i] = 'conserve';
    });
    // หน้าต่างที่เข้มงวดสุดเป็นตัวกำหนด ยกเว้นไม่มีใครเข้มงวด → ใช้หน้าต่างที่ใจกว้างสุด (boost/surge)
    let mode = modes.reduce((a, b) => (MODE_RANK[b] < MODE_RANK[a] ? b : a), 'normal');
    if (mode === 'normal') mode = modes.reduce((a, b) => (MODE_RANK[b] > MODE_RANK[a] ? b : a), 'normal');
    // surplus ที่ใช้ให้คะแนน: ไม่นับรอบ 5 ชม. ที่ผ่อนปรน (ถ้ายังมีหน้าต่างอื่นให้ดู)
    const scored = paces.filter((p) => !relaxed(p));
    const pool = scored.length ? scored : paces.map((p) => (relaxed(p) ? { ...p, surplus: 0 } : p));
    const binding = pool.reduce((a, b) => (b.surplus < a.surplus ? b : a));
    const boostWin = paces.find((p, i) => modes[i] === mode && (mode === 'boost' || mode === 'surge'));
    const surplus = (mode === 'boost' || mode === 'surge') && boostWin ? Math.max(binding.surplus, Math.min(boostWin.surplus, BOOST_SURPLUS)) : binding.surplus;
    // "ใช้หรือทิ้ง": โควตารายสัปดาห์ที่จะหายไปเปล่าๆ ถ้าไม่ใช้ก่อนรีเซ็ต (ทุกโหมดยกเว้นถนอม/ประหยัดสุด)
    // = %เหลือ × สัดส่วนของรอบที่ผ่านไปแล้ว → ยิ่งเหลือเยอะและยิ่งใกล้รีเซ็ต ยิ่งควรรีบใช้
    let expiring = 0;
    if (mode !== 'conserve' && mode !== 'critical') {
        for (const p of paces) {
            if (p.name !== 'weekly' || p.timeLeftFrac >= EXPIRING_WINDOW_FRAC) continue;
            expiring = Math.max(expiring, (p.remainingPct / 100) * (1 - p.timeLeftFrac));
        }
    }
    return { mode, surplus: Number(surplus.toFixed(3)), expiring: Number(expiring.toFixed(3)), remainingPct, binding: binding.name, windows: paces };
}

/** งบของ pool agy (gemini / claude / argon) ในบัญชีหนึ่ง; null = ใช้ไม่ได้ */
function agyPoolBudget(quota, model) {
    if (!quota || !quota.ok) {
        if (quota && quota.authError) return null;
        return { mode: 'unknown', surplus: -0.1, remainingPct: FALLBACK_UNKNOWN_PCT, windows: [] };
    }
    const poolId = agyPoolId(model);
    const pool = (quota.pools || []).find((p) => p.id === poolId);
    if (!pool) {
        if ((quota.unavailablePools || []).some((p) => p.id === poolId)) return null;
        return { mode: 'unknown', surplus: -0.1, remainingPct: FALLBACK_UNKNOWN_PCT, windows: [] };
    }
    const cfg = getConfig();
    const skipGeminiWeekly = poolId === 'gemini' && !cfg.geminiUseWeeklyLimit;
    const windows = (pool.fiveHour || pool.weekly)
        ? [['5h', pool.fiveHour], ...(skipGeminiWeekly ? [] : [['weekly', pool.weekly]])]
        : [['5h', { remainingPct: pool.remainingPct, resetTime: pool.resetTime }]];
    return assessBudget(windows, cfg);
}

function claudeProBudget(cw) {
    const pct = claudeProRemainingPct(cw);
    if (pct === null) return null;
    if (!cw || !cw.ok) return { mode: 'unknown', surplus: -0.1, remainingPct: pct, windows: [] };
    return assessBudget([['5h', cw.fiveHour], ['weekly', cw.weekly]]);
}

/** งบของบัญชี Gemini Web หนึ่งบัญชี (acc1 / acc2); null = คุกกี้เสีย/ยังไม่ได้ล็อกอิน/ไม่พร้อมใช้ */
function geminiWebAccountBudget(acc, cfg = getConfig()) {
    if (!acc || !acc.ok || acc.available === false || acc.authError || acc.needsLogin) return null;
    const windows = [];
    if (acc.fiveHour && typeof acc.fiveHour.remainingPct === 'number') windows.push(['5h', acc.fiveHour]);
    if (acc.weekly && typeof acc.weekly.remainingPct === 'number') windows.push(['weekly', acc.weekly]);
    if (windows.length) return assessBudget(windows, cfg);
    const pct = typeof acc.remainingPct === 'number' ? acc.remainingPct : FALLBACK_UNKNOWN_PCT;
    return { mode: 'unknown', surplus: -0.1, remainingPct: pct, windows: [] };
}

/** ตรวจว่างานนี้เหมาะกับ Gemini Web (Smart Split: งานเบา–กลาง ไม่ใช่โค้ดหนัก/งานขนาน) */
function isGeminiWebEligibleTask(cls, cfg = getConfig(), bigParallel = false) {
    if (!cfg || !cfg.geminiWebAutoEnabled) return false;
    if (bigParallel) return false;
    // Smart Ladder: ช่วงเบา (1–29, ต่ำกว่า LADDER_BANDS[1].min=30) ให้ Gemini Web รับก่อนทุกประเภทงาน รวมงานแก้ไฟล์ (มี tool calling ≤ GEMINI_WEB_MAX_STEPS ขั้น)
    if (cfg.economyMode === 'smart-ladder') return Number((cls && cls.complexity) ?? 50) < LADDER_BANDS[1].min;
    const tier = (cls && cls.tier) || 'medium';
    if (tier !== 'low' && tier !== 'medium') return false;
    const complexity = Number((cls && cls.complexity) ?? 50);
    if (complexity > cfg.geminiWebMaxComplexity) return false;
    const taskType = (cls && cls.type) || 'chat';
    if (taskType === 'code' && !cfg.geminiWebAllowCode) return false;
    return true;
}

// ── Load balancer: งานที่เพิ่งส่งไปแต่ละ pool ใน 30 นาทีล่าสุด ────────────────────
const RECENT_WINDOW_MS = 30 * 60 * 1000;
const recentPicks = new Map(); // poolKey -> [ts]

function poolKey(c) {
    if (c.engine === 'agy') return `agy@${c.account}:${agyPoolId(c.model)}`;
    if (c.engine === 'gemini-web') return `gemini-web@${c.account || 'acc1'}`;
    return c.engine;
}

function recentLoad(key) {
    const now = Date.now();
    const list = (recentPicks.get(key) || []).filter((t) => now - t < RECENT_WINDOW_MS);
    recentPicks.set(key, list);
    return list.length;
}

function notePick(c) {
    if (!c || c.paid) return;
    const key = poolKey(c);
    recentLoad(key);
    recentPicks.get(key).push(Date.now());
}

// ── Scoring ───────────────────────────────────────────────────────────────────
const MODE_THRIFT = { surge: 0.1, boost: 0.25, normal: 1, conserve: 2.2, critical: 4, unknown: 1.3 };
const MODE_EFFORT_SHIFT = { surge: 2, boost: 1, normal: 0, conserve: -1, critical: -2, unknown: 0 };
const EXPIRING_WEIGHT = 40; // คะแนนพิเศษต่อสัดส่วนโควตาที่กำลังจะหมดอายุ
const MODE_SCORE_BONUS = { surge: 8, boost: 0, normal: 0, conserve: 0, critical: -10, unknown: 0 };
const ECONOMY_PROFILES = {
    economy:     { thriftMult: 1.75, costPenalty: 3.5, lowTarget: 68, maxBoostShift: 0 },
    balanced:    { thriftMult: 1.35, costPenalty: 2.0, lowTarget: 70, maxBoostShift: 0 },
    performance: { thriftMult: 0.9,  costPenalty: 0,   lowTarget: 72, maxBoostShift: 1 },
    // Smart Ladder: ลำดับหลักมาจาก LADDER_BANDS — คะแนนใช้แค่เรียงตัวสำรองที่อยู่นอกช่วง จึงใช้น้ำหนักแบบสมดุล
    'smart-ladder': { thriftMult: 1.35, costPenalty: 2.0, lowTarget: 70, maxBoostShift: 0 }
};

function getEconomyProfile(cfg = getConfig()) {
    return ECONOMY_PROFILES[cfg.economyMode] || ECONOMY_PROFILES.balanced;
}

function pickEffort(family, tier, mode) {
    if (family.variants.length === 1) return family.variants[0];
    const cfg = getConfig();
    const profile = getEconomyProfile(cfg);
    let shift = MODE_EFFORT_SHIFT[mode] || 0;
    if (mode === 'boost' && shift > 0) shift = Math.min(shift, profile.maxBoostShift);
    if (mode === 'surge' && shift > 0 && cfg.economyMode === 'economy') shift = Math.min(shift, 1);
    const want = Math.max(0, Math.min(TIERS.length - 1, TIERS.indexOf(tier) + shift));
    // เลือก variant ที่ใกล้ระดับที่ต้องการที่สุด (ไม่เกินที่มี)
    let best = family.variants[0];
    for (const v of family.variants) {
        if (TIERS.indexOf(v) <= want) best = v;
    }
    return best;
}

// โหมดประหยัด "ลดความคาดหวัง" แทนการบังคับลด effort — เดิมบังคับ effort ต่ำแต่ไม่ลดเป้า
// ทำให้ตระกูลถูก (Hydrogen-low) โดนโทษ "อ่อนเกินงาน" แล้ว Carbon ชนะทุกครั้งตอนที่ควรประหยัด
const MODE_TARGET_RELAX = { surge: 0, boost: 0, normal: 0, conserve: 4, critical: 8, unknown: 2 };
const PREMIUM_COST_RATIO = 1.6;     // ตระกูลที่ต้นทุนจริงต่องานแพงกว่าตัวถูกสุดที่ใช้ได้ ≥ 1.6 เท่า = premium
const PREMIUM_MIN_COMPLEXITY = 70;  // premium ใช้ได้เต็มที่เฉพาะงานยาก ≥ 70 หรือระดับ xhigh
const PREMIUM_PENALTY = 25;

function familyCost(family) {
    try {
        return costModel.effectiveCost(family, activeFamilies()).cost;
    } catch (_) {
        return family.cost;
    }
}

function scoreCandidate({ family, effort, budget, qType, tier, sticky, load, premium = false, complexity = null, quotaGap = 0 }) {
    const profile = getEconomyProfile();
    const q = family.q[qType] + (effort ? (EFFORT_Q[effort] ?? 0) : 0);
    const target = (tier === 'low' ? profile.lowTarget : TIER_TARGET_Q[tier]) - (MODE_TARGET_RELAX[budget.mode] || 0);
    const under = Math.max(0, target - q) * 4;                       // อ่อนเกินงาน → โทษหนัก
    const costW = familyCost(family) * (effort ? (EFFORT_COST[effort] ?? 1) : 1);
    const over = Math.max(0, q - target) * 0.6 * costW * (MODE_THRIFT[budget.mode] || 1) * profile.thriftMult; // เกินงาน → เปลืองโควตา
    const costPenalty = costW * profile.costPenalty * (budget.mode === 'surge' ? 0.25 : 1);
    const budgetScore = budget.surplus * 30 + (budget.remainingPct < PRIMARY_THRESHOLD ? -15 : 0) + (MODE_SCORE_BONUS[budget.mode] || 0)
        + (budget.expiring || 0) * EXPIRING_WEIGHT;
    const balanceScore = quotaGap > 0 ? -0.35 * quotaGap : 0; // บาลานซ์โควตาข้ามบัญชี: บัญชีที่เหลือน้อยกว่าบัญชีอื่นจะถูกลดคะแนน
    const loadScore = -4 * Math.min(4, load);
    // sticky ช่วยรักษาบริบทเดิมเมื่อโควตาใกล้เคียงกัน แต่ถ้าบัญชีนี้ตามหลังบัญชีอื่น ≥5–10% หรือต่ำกว่าเกณฑ์ ให้ปล่อยสลับไปบัญชีที่เหลือเยอะกว่า
    let stickyScore = 0;
    if (sticky) {
        if (budget.remainingPct < PRIMARY_THRESHOLD || quotaGap >= 10) stickyScore = 0;
        else if (quotaGap >= 5) stickyScore = 2;
        else stickyScore = 6;
    }
    // premium (แพงกว่าตัวถูกสุดหลายเท่า) ใช้กับงานยากจริงเท่านั้น — งานทั่วไปโดนหักคะแนน (ยังเป็นตัวสำรองได้)
    const premiumOk = tier === 'xhigh' || (Number(complexity) || 0) >= PREMIUM_MIN_COMPLEXITY;
    const premiumPenalty = premium && !premiumOk ? PREMIUM_PENALTY * (budget.mode === 'critical' ? 2 : 1) : 0;
    const total = q * 0.5 + budgetScore + balanceScore + loadScore + stickyScore - under - over - costPenalty - premiumPenalty;
    return {
        total: Number(total.toFixed(1)),
        parts: { q, under: Number(under.toFixed(1)), over: Number(over.toFixed(1)), costPenalty: Number(costPenalty.toFixed(1)), budget: Number(budgetScore.toFixed(1)), ...(balanceScore ? { balance: Number(balanceScore.toFixed(1)) } : {}), load: loadScore, sticky: stickyScore, ...(premiumPenalty ? { premium: -premiumPenalty } : {}) }
    };
}

/**
 * ตระกูล premium (dynamic): ต้นทุนจริงต่องาน ≥ PREMIUM_COST_RATIO เท่าของตระกูลที่ถูกสุดในถังเดียวกัน
 * ที่คุณภาพพอใช้ (q ≥ 80 สำหรับงานประเภทนี้) — Google เพิ่ม/ลดโมเดลเมื่อไรก็คำนวณใหม่เอง
 */
function premiumFamilies(qType) {
    const fams = activeFamilies().filter((f) => !f.requires);
    const byEngine = new Map();
    for (const f of fams) {
        const key = f.engine === 'agy' ? `agy:${agyPoolId(f.model || `${f.prefix}${(f.variants || [])[0] || ''}`)}` : f.engine;
        const list = byEngine.get(key) || [];
        list.push({ f, cost: familyCost(f), q: (f.q && f.q[qType]) || 0 });
        byEngine.set(key, list);
    }
    const out = new Set();
    for (const list of byEngine.values()) {
        const capable = list.filter((x) => x.q >= 80);
        if (capable.length < 2) continue;
        const cheapest = Math.min(...capable.map((x) => x.cost));
        for (const x of list) if (x.cost >= cheapest * PREMIUM_COST_RATIO) out.add(x.f.id);
    }
    return out;
}

/**
 * ผู้สมัครทุกตัว (โมเดล × บัญชี × effort) เรียงตามคะแนน · DeepSeek ต่อท้ายเสมอ
 */
async function buildCandidates(cls, { hasImages = false, sessionAccount = null, modeOverride = null } = {}) {
    const tier = cls.tier || 'medium';
    const qType = cls.type === 'quick' ? 'chat' : cls.type;
    const accounts = listAgyAccounts().filter((a) => a.ready);
    const quotas = {};
    const [, provQuotas] = await Promise.all([
        Promise.all(accounts.map(async (a) => { quotas[a.id] = await getAccountQuota(a.id); })),
        getProviderQuotas()
    ]);
    const deepseekInfo = (quotas.g1 && quotas.g1.deepseek) || (provQuotas && provQuotas.deepseek) || null;
    const claudeWebInfo = (quotas.g1 && quotas.g1.claudeWeb) || (provQuotas && provQuotas.claudeWeb) || null;
    const geminiWebInfo = (quotas.g1 && quotas.g1.geminiWeb) || (provQuotas && provQuotas.geminiWeb) || null;

    const cfg = getConfig();
    const orchestratorCostPct = quality.estimateCostPct('orchestrator', { teamRefPct: cfg.teamEstCostPct });
    // คำนวณโควตาสูงสุดของแต่ละ pool ในบัญชีที่พร้อมใช้งาน เพื่อใช้บาลานซ์ระหว่างบัญชี (เช่น Google#1 vs Google#2)
    const maxPoolPct = new Map();
    for (const family of activeFamilies()) {
        if (family.engine !== 'agy' || family.requires === 'parallel') continue;
        const probeModel = family.model || `${family.prefix}${family.variants[0]}`;
        const pid = agyPoolId(probeModel);
        for (const acc of accounts) {
            const b = agyPoolBudget(quotas[acc.id], probeModel);
            if (!b || b.remainingPct <= MIN_THRESHOLD) continue;
            const prev = maxPoolPct.get(pid) ?? 0;
            if (b.remainingPct > prev) maxPoolPct.set(pid, b.remainingPct);
        }
    }
    const subs = [];
    const consider = (family, base, budget) => {
        if (!budget || budget.remainingPct <= MIN_THRESHOLD) return;
        // Orchestrator แตกทีมในตัว (กิน ~20% ของรอบ 5 ชม.) → ต้องมีโควตาเหลือพอหลังหักต้นทุนงานนี้
        if (family.requires === 'parallel' && budget.remainingPct - orchestratorCostPct < cfg.crossTeamMinWorkerQuotaPct) return;
        if (modeOverride) budget = { ...budget, mode: modeOverride };
        const poolId = family.engine === 'agy' ? agyPoolId(family.model || `${family.prefix}${(family.variants || [])[0] || ''}`) : null;
        const quotaGap = poolId && maxPoolPct.has(poolId) ? Math.max(0, maxPoolPct.get(poolId) - budget.remainingPct) : 0;
        // ลองทุก effort ที่ตระกูลนี้มี แล้วเก็บตัวที่คะแนนดีสุด (เดิมบังคับ effort ตามโหมด → ตระกูลถูกแพ้เพราะอ่อนเกินเป้า)
        // Claude Code: effort ผูกกับระดับงาน/แท็ก (#ต่ำ→low … #สูงมาก→xhigh) ตามสัญญาเดิม → ไม่ค้นหา effort
        const efforts = family.model ? [null]
            : (family.engine === 'agy' && family.variants && family.variants.length ? family.variants : [pickEffort(family, tier, budget.mode)]);
        let best = null;
        // ข้าม effort ที่ registry จัดเป็น standby (มีตัวถูกกว่า+ฉลาดกว่า) ถ้ายังมี effort อื่นให้เลือก
        const nonStandby = efforts.filter((eff) => !standbySet.has(family.model || `${family.prefix}${eff}`));
        for (const eff of (nonStandby.length ? nonStandby : efforts)) {
            const m = family.model || `${family.prefix}${eff}`;
            if (!modelUsable(m)) continue;
            const c = { ...base, model: m, engine: family.engine };
            if (isInCooldown(c)) continue;
            const sc = scoreCandidate({
                family, effort: eff, budget, qType, tier,
                sticky: family.engine === 'agy' && sessionAccount && base.account === sessionAccount,
                load: recentLoad(poolKey(c)),
                premium: premiumIds.has(family.id),
                complexity: cls.complexity,
                quotaGap
            });
            if (!best || sc.total > best.score.total) best = { effort: eff, model: m, cand: c, score: sc };
        }
        if (!best) return;
        const { effort, model, cand, score } = best;
        // เรียนรู้จากผลจริง: ตระกูลที่ล้ม/โดน 👎 บ่อยเกินเกณฑ์ → หักคะแนน
        const qPenalty = cfg.qualityLearning ? quality.penaltyFor(model) : 0;
        const total = Number((score.total - qPenalty).toFixed(1));
        subs.push({ ...cand, family: family.id, nativeTeam: Boolean(family.nativeTeam), effort, remainingPct: budget.remainingPct, budget, score: total, scoreParts: qPenalty ? { ...score.parts, quality: -qPenalty } : score.parts });
    };

    // งานใหญ่ที่แบ่งได้จริง (ตัวคัดงานบอกว่าแยกอิสระได้ ≥ crossTeamMinSubtasks ส่วน) และไม่ใช่แค่ข้อความยืนยันสั้นๆ
    const bigParallel = isTeamShaped(cls, cfg) && (cls.complexity || 0) >= 70;
    const premiumIds = premiumFamilies(qType);
    const standbySet = standbyIds(qType);
    for (const family of activeFamilies()) {
        if (family.requires === 'parallel' && !bigParallel) continue;
        if (family.engine === 'agy') {
            for (const acc of accounts) {
                const probeModel = family.model || `${family.prefix}${family.variants[0]}`;
                consider(family, { account: acc.id, accountLabel: acc.label, home: acc.home }, agyPoolBudget(quotas[acc.id], probeModel));
            }
        } else {
            consider(family, { account: 'claude-pro', accountLabel: 'Claude Pro' }, claudeProBudget(claudeWebInfo));
        }
    }

    // Gemini Web (acc1 / acc2) — Smart Split: เพิ่มเป็นผู้สมัครเฉพาะงานเบา–กลางที่ไม่ใช่โค้ดหนัก เพื่อช่วยแบกโหลดและบาลานซ์โควตา 2 ถัง
    if (isGeminiWebEligibleTask(cls, cfg, bigParallel) && geminiWebInfo) {
        const rawWebAccounts = Array.isArray(geminiWebInfo.accounts) && geminiWebInfo.accounts.length
            ? geminiWebInfo.accounts
            : (geminiWebInfo.ok ? [{ ...geminiWebInfo, id: geminiWebInfo.id || 'acc1', label: geminiWebInfo.label || 'Web #1' }] : []);
        const readyWeb = rawWebAccounts
            .map((acc) => ({ acc, budget: geminiWebAccountBudget(acc, cfg) }))
            .filter(({ budget }) => budget && budget.remainingPct > MIN_THRESHOLD);
        const maxWebPct = readyWeb.reduce((m, x) => Math.max(m, x.budget.remainingPct), 0);
        for (const { acc, budget: rawBudget } of readyWeb) {
            const accId = acc.id || 'acc1';
            const accLabel = `Gemini ${acc.label || (accId === 'acc2' ? 'Web #2' : 'Web #1')}`;
            const prefix = accId === 'acc1' ? 'gemini-web-' : `gemini-web-${accId}-`;
            const availSlugs = Array.isArray(acc.models) && acc.models.length
                ? new Set(acc.models.map((m) => String(m.slug || '').toLowerCase()).filter(Boolean))
                : null;
            const budget = modeOverride ? { ...rawBudget, mode: modeOverride } : rawBudget;
            const quotaGap = Math.max(0, maxWebPct - budget.remainingPct);
            for (const fam of GEMINI_WEB_FAMILIES) {
                if (availSlugs && !availSlugs.has(fam.slug)) continue;
                const modelId = `${prefix}${fam.slug}`;
                const cand = { model: modelId, engine: 'gemini-web', account: accId, accountLabel: accLabel };
                if (isInCooldown(cand)) continue;
                const sc = scoreCandidate({
                    family: fam,
                    effort: null,
                    budget,
                    qType,
                    tier,
                    sticky: false,
                    load: recentLoad(poolKey(cand)),
                    premium: false,
                    complexity: cls.complexity,
                    quotaGap
                });
                const qPenalty = cfg.qualityLearning ? quality.penaltyFor(modelId) : 0;
                const total = Number((sc.total - qPenalty).toFixed(1));
                subs.push({
                    ...cand,
                    family: fam.id,
                    nativeTeam: false,
                    effort: null,
                    remainingPct: budget.remainingPct,
                    budget,
                    score: total,
                    scoreParts: qPenalty ? { ...sc.parts, quality: -qPenalty } : sc.parts
                });
            }
        }
    }
    subs.sort((a, b) => b.score - a.score);
    // Pareto: ตัวที่มีโมเดลถูกกว่า+ฉลาดกว่าในถังเดียวกัน → ย้ายไปท้ายคิว (ยังเป็น fallback ก่อน DeepSeek)
    const standby = standbyIds(qType);
    const primary = subs.filter((c) => !standby.has(c.model));
    const reserve = subs.filter((c) => standby.has(c.model)).map((c) => ({ ...c, standby: true }));
    const out = primary.length ? [...primary, ...reserve] : [...subs];

    if (!out.some((c) => c.engine === 'agy')) {
        const fallbackAcc = accounts[0] || { id: 'g1', label: 'Google #1', home: HOME_DIR };
        const fallbackFams = MODEL_FAMILIES
            .filter((f) => f.engine === 'agy' && !f.requires)
            .sort((a, b) => familyCost(a) - familyCost(b));
        const added = [];
        for (const family of fallbackFams) {
            const eff = family.model ? null : pickEffort(family, tier, 'normal');
            const modelId = family.model || `${family.prefix}${eff}`;
            const cand = {
                model: modelId,
                engine: 'agy',
                account: fallbackAcc.id,
                accountLabel: fallbackAcc.label,
                home: fallbackAcc.home
            };
            if (isInCooldown(cand)) continue;
            added.push({
                ...cand,
                family: family.id,
                nativeTeam: Boolean(family.nativeTeam),
                effort: eff,
                remainingPct: FALLBACK_UNKNOWN_PCT,
                budget: { mode: 'unknown', surplus: -0.1, remainingPct: FALLBACK_UNKNOWN_PCT, windows: [] },
                score: 0,
                paid: false
            });
        }
        if (added.length) {
            console.warn('[ai-router] agy safety-net fallback');
            out.push(...added);
        }
    }

    if (deepseekUsable(deepseekInfo)) {
        const order = hasImages
            ? DEEPSEEK_MODELS.filter((d) => d.vision)
            : (TIERS.indexOf(tier) >= 2 ? DEEPSEEK_MODELS : [...DEEPSEEK_MODELS].reverse());
        for (const d of order) {
            if (!modelUsable(d.model)) continue;
            const dsCand = { model: d.model, engine: 'deepseek', account: 'deepseek', accountLabel: 'DeepSeek (จ่ายตามใช้)', balance: deepseekInfo.totalBalance, paid: true };
            if (isInCooldown(dsCand)) continue;
            out.push(dsCand);
        }
    }
    return out.map((c) => ({ ...c, label: modelLabel(c.model) }));
}

// ── ① คัดงาน (v4): rubric แยกมิติ + ตัวช่วยตรวจ + บริบทแชท + วงจรป้อนกลับ ───────────────
// รายละเอียด: difficulty-estimator.js และ docs/ai-router.md หัวข้อ "ตัวประเมินความยาก v4"
const classifyCache = new Map(); // hash -> { at, rubric }  (เก็บผลดิบของ AI; คะแนนสุดท้ายคำนวณใหม่ทุกครั้งจากตัวช่วยตรวจ+บริบท)
const GREETING_RE = /^(สวัสดี|หวัดดี|hello|hi|hey|ขอบคุณ|thanks?|thank you|ok|โอเค|ครับ|ค่ะ|ดีมาก|เยี่ยม)/i;
const TIER_TAG_RE = /#(สูงมาก|สูง|กลาง|ต่ำ|xhigh|high|medium|low)(?![\p{L}\p{M}\p{N}_])/iu;
const MODE_TAG_RE = /#(ประหยัดสุด|ประหยัด|ถนอม|เต็มที่|ฟุ่มเฟือย|critical|conserve|boost|surge)(?![\p{L}\p{M}\p{N}_])/iu;
const TEAM_TAG_RE = /#(ทีมข้ามค่าย|ข้ามค่าย|cross-team|team)(?![\p{L}\p{M}\p{N}_])/iu;
// #effort-max / #effort:high / #เอฟฟอร์ด-สูงสุด → บังคับ effort ของ Claude Code (ทับค่าที่สมองกลางเลือก)
const EFFORT_TAG_RE = /#(?:effort|เอฟฟอร์ด|เอฟเฟิร์ต)[-:=_]?(max|xhigh|high|medium|low|สูงสุด|สูงมาก|สูง|กลาง|ต่ำ)(?![\p{L}\p{M}\p{N}_])/iu;
const EFFORT_FROM_TAG = { max: 'max', 'สูงสุด': 'max', xhigh: 'xhigh', 'สูงมาก': 'xhigh', high: 'high', 'สูง': 'high', medium: 'medium', 'กลาง': 'medium', low: 'low', 'ต่ำ': 'low' };
const SINGLE_TAG_RE = /#(เดี่ยว|single)(?![\p{L}\p{M}\p{N}_])/iu;
const TIER_FROM_TAG = { 'สูงมาก': 'xhigh', 'สูง': 'high', 'กลาง': 'medium', 'ต่ำ': 'low', xhigh: 'xhigh', high: 'high', medium: 'medium', low: 'low' };
const MODE_FROM_TAG = { 'ประหยัดสุด': 'critical', critical: 'critical', 'ประหยัด': 'conserve', 'ถนอม': 'conserve', conserve: 'conserve', 'ฟุ่มเฟือย': 'boost', boost: 'boost', 'เต็มที่': 'surge', surge: 'surge' };

const levelFromComplexity = est.levelFromComplexity;
const tierFromScores = est.tierFromScores;

/** ใช้กับทางลัด (quick) — รูปแบบเดิมที่ให้ complexity/risk ตรงๆ */
function normalizeClassification(obj) {
    const rubric = est.normalizeRubric(obj);
    if (!rubric) return null;
    const complexity = rubric.legacyComplexity !== undefined ? rubric.legacyComplexity : est.scoreRubric(rubric).llm;
    const risk = rubric.legacyRisk !== undefined ? rubric.legacyRisk : rubric.risk * 25;
    const parallelizable = rubric.parallel >= 2 && rubric.type !== 'quick';
    return {
        type: rubric.type,
        complexity: rubric.type === 'quick' ? Math.min(complexity, 20) : complexity,
        risk,
        level: rubric.type === 'quick' ? 1 : levelFromComplexity(complexity),
        needs_tools: rubric.needsTools,
        parallelizable,
        subtasks: parallelizable ? Math.max(2, Math.min(6, rubric.parallel)) : 0,
        tier: tierFromScores(rubric.type, complexity, risk, rubric.needsTools),
        reason: rubric.reason,
        estimator: est.RUBRIC_VERSION
    };
}

function runClassifierOnce(prompt, account, contextBlock = '', classifierModel = getClassifierModel()) {
    return new Promise((resolve) => {
        try { fs.mkdirSync(CLASSIFY_CWD, { recursive: true }); } catch (_) {}
        const args = ['-p', est.buildRubricPrompt(prompt, contextBlock), '--model', classifierModel, '--disable-slash-commands', '--print-timeout', '40s'];
        execFile(AGY_BIN, args, {
            cwd: CLASSIFY_CWD,
            timeout: 50000,
            env: { ...process.env, HOME: account.home, FORCE_COLOR: '0' }
        }, (err, stdout, stderr) => {
            if (err) {
                const errText = String(stderr || err.message || '');
                console.error(`[AiRouter] classifier (${classifierModel}) failed on ${account.label}: ${errText.slice(0, 200)}`);
                return resolve({ result: null, crashed: isBinaryCrash(stderr), errorText: errText });
            }
            resolve({ result: est.parseRubric(stdout), crashed: false, errorText: '' });
        });
    });
}

async function runClassifier(prompt, account, contextBlock = '', classifierModel = getClassifierModel()) {
    let attempt = await runClassifierOnce(prompt, account, contextBlock, classifierModel);
    if (attempt.crashed) {
        await healBinaryCache(AGY_BIN);
        attempt = await runClassifierOnce(prompt, account, contextBlock, classifierModel);
    }
    // ชื่อโมเดลตัวคัดงานใช้ไม่ได้ (ถูกถอด/เปลี่ยนชื่อ) = ปัญหาของโมเดลนั้น ไม่ใช่ของบัญชี → ห้ามพักทั้ง pool ของบัญชี
    // (2026-12-02: Flash ถูกถอด → ตัวคัดงานล้มแล้วพัก Gemini ทั้ง 2 บัญชี จนงานยาก 33 ไปตกที่ Claude Sonnet)
    if (!attempt.result && attempt.errorText && !INVALID_MODEL_RE.test(attempt.errorText)) {
        recordFailure({ engine: 'agy', account: account.id, model: classifierModel }, {
            crashed: attempt.crashed,
            errorText: attempt.errorText
        });
    }
    return attempt.result;
}

/** prior ของห้องแชท: หน่วยความจำก่อน ไม่มีค่อยอ่านย้อนจาก log (รอดการรีสตาร์ต dashboard) */
function getSessionPrior(sessionId) {
    if (!sessionId) return null;
    let prior = est.getPrior(sessionId);
    if (prior) return prior;
    try {
        const stat = fs.statSync(LOG_FILE);
        const fd = fs.openSync(LOG_FILE, 'r');
        const size = Math.min(stat.size, 400 * 1024);
        const buf = Buffer.alloc(size);
        fs.readSync(fd, buf, 0, size, stat.size - size);
        fs.closeSync(fd);
        const now = Date.now();
        const records = [];
        for (const line of buf.toString('utf8').split('\n').reverse()) {
            if (!line.includes(sessionId)) continue;
            let e;
            try { e = JSON.parse(line); } catch (_) { continue; }
            if (e.event !== 'route' || e.sessionId !== sessionId || !e.classification || typeof e.classification.complexity !== 'number') continue;
            const at = Date.parse(e.ts);
            if (!(now - at < est.constants.SESSION_TTL_MS)) break;
            records.push({ at, complexity: e.classification.complexity, risk: e.classification.risk || 0, type: e.classification.type, effective: e.classification.complexity, observed: null });
            if (records.length >= 3) break;
        }
        if (records.length) {
            est.seedPrior(sessionId, records);
            prior = est.getPrior(sessionId);
        }
    } catch (_) {}
    return prior;
}

/**
 * ข้อความที่ตัดสินได้เลยโดยไม่เรียกตัวคัดงาน
 * - คำทักทาย/ขอบคุณสั้นๆ: เสมอ
 * - ข้อความสั้น ≤20 ตัวอักษร: เฉพาะเมื่อห้องแชทยังไม่มีประวัติ — ถ้ามีประวัติ ข้อความสั้นมักตอบ/เลือกต่อจากข้อเสนอก่อนหน้า
 *   ("เอาแบบที่ 2 เลยครับ" = งานที่ใหญ่ที่สุดของข้อเสนอ) ต้องดูบริบทก่อน (พบจากชุดทดสอบ holdout2 ข้อ h08)
 */
function isShortcutText(text, hasHistory = false) {
    const t = String(text || '').trim();
    if (CODE_HINT_RE.test(t)) return false;
    if (t.length <= 40 && GREETING_RE.test(t)) return true;
    return t.length <= 20 && !hasHistory;
}

/**
 * @param {string} prompt
 * @param {object} [opts]
 * @param {Array}  [opts.history]    ข้อความก่อนหน้าในห้องแชท [{role, content}]
 * @param {string} [opts.sessionId]  ใช้หา prior (ความยากของงานก่อนหน้า) สำหรับข้อความต่อเนื่อง
 * @param {boolean} [opts.hasImages]
 * @param {boolean} [opts.noCache]   ข้าม cache (ใช้ตอนวัดผล)
 */
async function classifyTask(prompt, opts = {}) {
    const text = String(prompt || '').trim();
    const { history = [], sessionId = null, hasImages = false, noCache = false } = opts;
    const heur = est.heuristics(text, { hasImages });
    const prior = getSessionPrior(sessionId);

    const cfg = getConfig();

    // 0. "ทำต่อเลย" ล้วนๆ → สืบทอดความยากจากงานก่อนหน้า (ไม่เรียก AI ไม่เสียโควตา ไม่เสียเวลา)
    //    แต่จำกัดเพดานตาม continuationMaxComplexity เพื่อไม่ให้คำสั่งสั้นเปิดทีมข้ามค่ายโดยไม่จำเป็น
    if (prior && prior.complexity >= 30 && est.isPureContinuation(text)) {
        const inh = est.inheritedClassification(prior, heur);
        const cap = cfg.continuationMaxComplexity;
        if (inh.complexity > cap) {
            return {
                ...inh,
                complexity: cap,
                level: levelFromComplexity(cap),
                tier: tierFromScores(inh.type, cap, inh.risk, inh.needs_tools, inh.quality_bar || 0),
                continuation: { ...inh.continuation, cappedFrom: inh.complexity },
                source: 'continuation'
            };
        }
        return { ...inh, source: 'continuation' };
    }

    // 1. ทางลัด: ข้อความสั้น/ทักทาย
    if (isShortcutText(text, history.length > 0)) {
        return { ...normalizeClassification({ type: 'quick', complexity: 5, risk: 0 }), reason: 'ข้อความสั้น/ทักทาย (ทางลัด ไม่เรียกตัวคัดงาน)', source: 'shortcut' };
    }

    // 2. ตัวคัดงาน: ข้อความสั้น (≤300 ตัวอักษร) ส่งบริบทแชทไปด้วย; ข้อความยาวอธิบายตัวเองครบแล้ว
    const classifierModel = getClassifierModel();
    const contextBlock = (history.length > 0 && text.length <= 300) ? est.buildContextBlock(history, prior) : '';
    const hash = crypto.createHash('sha1').update(`${est.RUBRIC_VERSION}|${classifierModel}|${text}|${contextBlock}`).digest('hex');
    const hit = !noCache && classifyCache.get(hash);
    let rubric = null;
    let source = 'classifier';
    if (hit && Date.now() - hit.at < CLASSIFY_TTL_MS) {
        rubric = hit.rubric;
        source = 'cache';
    } else {
        // ใช้บัญชี Google ที่ pool gemini เหลือมากสุดก่อน (กระจายโหลดด้วย)
        const accs = listAgyAccounts().filter((a) => a.ready);
        const ranked = [];
        for (const acc of accs) {
            if (isInCooldown({ engine: 'agy', account: acc.id, model: classifierModel })) continue;
            const pct = agyRemainingPct(await getAccountQuota(acc.id), classifierModel);
            if (pct === null || pct <= MIN_THRESHOLD) continue;
            ranked.push({ acc, pct });
        }
        ranked.sort((a, b) => b.pct - a.pct);
        for (const { acc } of ranked) {
            rubric = await runClassifier(text, acc, contextBlock, classifierModel);
            if (rubric) break;
        }
        if (rubric && !noCache) {
            classifyCache.set(hash, { at: Date.now(), rubric });
            if (classifyCache.size > 300) classifyCache.delete(classifyCache.keys().next().value);
        }
    }
    if (!rubric) source = 'fallback';
    const cls = est.finalize({ rubric, heur, prior, fallbackType: CODE_HINT_RE.test(text) ? 'code' : 'chat' });
    if (cls.continuation && cls.continuation.applied && text.length <= 80 && heur.floor < 50 && cls.complexity > cfg.continuationMaxComplexity) {
        const cap = cfg.continuationMaxComplexity;
        cls.continuation.cappedFrom = cls.complexity;
        cls.complexity = cap;
        cls.level = levelFromComplexity(cap);
        cls.tier = tierFromScores(cls.type, cap, cls.risk, cls.needs_tools, cls.quality_bar || 0);
    }
    return { ...cls, source };
}

// ── ④ แผนแบ่ง Subagent (แนวทางที่ 1: ให้ agy / Claude Code แตกทีมเองภายในงานเดียว) ──
const SUBAGENT_MAX = { surge: 5, boost: 4, normal: 3, conserve: 2, critical: 0, unknown: 2 };

function planSubagents(cls, chosen) {
    if (!chosen || chosen.paid || chosen.engine === 'gemini-web' || !cls.parallelizable) return null;
    if (cls.type === 'quick' || cls.type === 'chat') return null;
    const mode = (chosen.budget && chosen.budget.mode) || 'normal';
    // Orchestrator แตกทีมเองอยู่แล้ว — ไม่ต้องแนบคำสั่ง
    if (chosen.nativeTeam) return { native: true, engine: chosen.engine, mode };
    if (cls.complexity < 40 && (cls.subtasks || 0) < 3) return null;
    const max = SUBAGENT_MAX[mode] === undefined ? 2 : SUBAGENT_MAX[mode];
    if (max < 2) return null;
    const count = Math.max(2, Math.min(max, cls.subtasks || 2));
    let model = 'flash';
    if (mode === 'conserve') model = 'flash_lite';
    else if (mode === 'surge' && cls.complexity >= 60) model = 'pro';
    else if (mode === 'boost' && cls.complexity >= 80) model = 'pro';
    return { count, model, engine: chosen.engine, mode };
}

function buildSubagentDirective(plan) {
    if (!plan || plan.native) return '';
    if (plan.engine === 'agy') {
        return [
            '[คำสั่งจากสมองกลาง (AI Router) — แบ่งงานให้ subagent]',
            `งานนี้แบ่งเป็นส่วนอิสระได้ ให้ใช้เครื่องมือ invoke_subagent แตกงานส่วนที่ไม่ขึ้นต่อกันให้ทำพร้อมกัน ไม่เกิน ${plan.count} ตัว`,
            `- ตั้งค่า Model ของ subagent เป็น "${plan.model}" (ผู้ใช้ขอเพื่อคุมโควตา)${plan.model === 'pro' ? '' : ' — ถ้าส่วนไหนต้องคิดลึกจริงๆ ให้ทำเองแทน'}`,
            '- subagent ทำงานอ่าน/ค้น/ตรวจสอบ/วิเคราะห์ ถ้าต้องให้ subagent แก้ไฟล์ ต้องแบ่งคนละไฟล์ ห้ามแก้ไฟล์เดียวกัน',
            '- ตัวหลักเป็นผู้ประสานงาน: รวมผล ตรวจทาน แก้ไขขั้นสุดท้าย แล้วสรุปตอบผู้ใช้',
            '- ข้อความทุกส่วนที่ผู้ใช้เห็น (รวมถึงสถานะระหว่างรอ subagent) เขียนเป็นภาษาไทย',
            '- ถ้างานจริงไม่ได้แบ่งได้อย่างที่คิด ให้ทำเองตามปกติ ไม่ต้องฝืนแตก subagent',
            '[จบคำสั่งสมองกลาง]'
        ].join('\n');
    }
    if (plan.engine === 'claude-code') {
        return [
            '[คำสั่งจากสมองกลาง (AI Router) — แบ่งงานให้ subagent]',
            `งานนี้แบ่งเป็นส่วนอิสระได้ ให้ใช้ Agent/Task tool รัน subagent ขนานกันไม่เกิน ${plan.count} ตัว สำหรับส่วนที่อ่าน/ค้น/ตรวจสอบได้อิสระ`,
            `- ให้ subagent ใช้ model "${plan.model === 'pro' ? 'sonnet' : 'haiku'}" (ผู้ใช้ขอเพื่อคุมโควตา — Haiku ถูกที่สุด เหมาะกับค้นไฟล์/สรุปโค้ด)`,
            '- การแก้ไฟล์ให้ตัวหลักทำเอง หรือแบ่งคนละไฟล์ ห้ามแก้ไฟล์เดียวกันพร้อมกัน',
            '- รวมผลแล้วสรุปตอบผู้ใช้เป็นภาษาไทย ถ้างานแบ่งไม่ได้จริงให้ทำเองตามปกติ',
            '[จบคำสั่งสมองกลาง]'
        ].join('\n');
    }
    return '';
}

// ── ⑤ แผนทีมข้ามค่าย (Architect: Claude Opus → Workers: Gemini G1/G2 → Reviewer: Claude Opus) ──
// Fallback หลักเมื่อ Claude Opus ไม่พร้อม/โควตาวิกฤติ: เปลี่ยนเป็น Gemini 4 Neon (ไม่ใช่ Hydrogen)
const WORKER_FAMILY_CHAINS = {
    helium: ['gemini-helium', 'gemini-hydrogen', 'gemini-neon', 'gemini-carbon', 'claude-sonnet', 'claude-code-sonnet'],
    neon: ['gemini-neon', 'gemini-helium', 'gemini-hydrogen', 'gemini-carbon', 'gemini-argon', 'claude-sonnet', 'claude-code-sonnet'],
    carbon: ['gemini-carbon', 'gemini-neon', 'gemini-helium', 'gemini-hydrogen', 'claude-sonnet', 'claude-code-sonnet'],
    hydrogen: ['gemini-hydrogen', 'gemini-helium', 'gemini-neon', 'gemini-flash', 'gemini-argon', 'claude-sonnet', 'claude-code-sonnet'],
    flash: ['gemini-flash', 'gemini-helium', 'gemini-hydrogen', 'gemini-neon', 'claude-code-haiku'],
    argon: ['gemini-argon', 'gemini-neon', 'gemini-helium', 'gemini-hydrogen', 'gemini-flash']
};
const WORKER_DEFAULT_TIER = { flash: 'low', helium: 'medium', hydrogen: 'medium', argon: 'medium', carbon: 'high', neon: 'high' };

function getDynamicDefaultWorkerKey(fams = null) {
    const roles = resolveDynamicRoles(fams);
    const top = roles.googleWorkhorse[0] || roles.googleFlagship[0] || 'gemini-helium';
    return top.replace(/^gemini-/, '');
}

function normalizeWorkerFamily(raw, fallback = null) {
    const cfg = getConfig();
    const dflt = (fallback && isValidWorkerModel(fallback))
        ? fallback
        : (cfg.crossTeamWorkerDefaultModel && isValidWorkerModel(cfg.crossTeamWorkerDefaultModel)
            ? cfg.crossTeamWorkerDefaultModel
            : getDynamicDefaultWorkerKey());
    const s = String(raw || '').trim().toLowerCase().replace(/^gemini-(?:4-)?/, '').replace(/-(?:low|medium|high|xhigh|max)$/, '');
    if (!s) return dflt;
    if (/helium/.test(s)) return 'helium';
    if (/neon/.test(s)) return 'neon';
    if (/carbon/.test(s)) return 'carbon';
    if (/hydrogen/.test(s)) return 'hydrogen';
    if (/flash/.test(s)) return 'flash';
    if (/argon/.test(s)) return 'argon';
    if (isValidWorkerModel(s)) return s;
    return dflt;
}

function buildDynamicWorkerChain(reqKey, families) {
    const roles = resolveDynamicRoles(families);
    const primary = `gemini-${reqKey}`;
    const base = WORKER_FAMILY_CHAINS[reqKey]
        ? WORKER_FAMILY_CHAINS[reqKey]
        : [primary, ...roles.googleWorkhorse, ...roles.googleFlagship, ...roles.claudeWorkhorse];
    // เติมตระกูลใหม่ใดๆ ที่ active เข้าท้ายคิวกันตกหล่น + ลบซ้ำ
    const seen = new Set();
    const out = [];
    for (const id of [...base, ...roles.googleWorkhorse, ...roles.googleFlagship, ...roles.claudeWorkhorse]) {
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
    }
    return out;
}

function upgradeNeonRoleCandidate(cand, tier = 'high') {
    if (!cand || cand.family !== 'gemini-neon') return cand;
    const mode = (cand.budget && cand.budget.mode) || 'normal';
    const econ = getConfig().economyMode;
    let targetEffort = cand.effort || 'high';
    if (mode === 'critical') {
        targetEffort = targetEffort === 'low' ? 'medium' : targetEffort;
    } else if (mode === 'conserve') {
        targetEffort = TIERS.indexOf(targetEffort) < TIERS.indexOf('medium') ? 'medium' : targetEffort;
    } else if (econ === 'economy') {
        const minEffort = tier === 'xhigh' ? 'high' : 'medium';
        if (TIERS.indexOf(targetEffort) < TIERS.indexOf(minEffort)) targetEffort = minEffort;
    } else if (econ === 'balanced' || econ === 'smart-ladder') {
        const minEffort = tier === 'xhigh' ? 'xhigh' : 'high';
        if (TIERS.indexOf(targetEffort) < TIERS.indexOf(minEffort)) targetEffort = minEffort;
    } else {
        const minEffort = (tier === 'xhigh' || mode === 'surge' || mode === 'boost') ? 'xhigh' : 'high';
        if (TIERS.indexOf(targetEffort) < TIERS.indexOf(minEffort)) targetEffort = minEffort;
    }
    const model = `gemini-4-neon-${targetEffort}`;
    if (model === cand.model) return cand;
    if (!modelUsable(model)) return cand;
    return { ...cand, effort: targetEffort, model, label: modelLabel(model) };
}

/**
 * จัดลำดับผู้สมัครสำหรับบทบาท Architect / Reviewer:
 *   1. Claude Opus (Claude Code หรือ Antigravity) ที่ไม่ติด critical
 *   2. Fallback หลัก: Gemini 4 Neon (High/XHigh) ที่ไม่ติด critical (ตามที่บังยีระบุ)
 *   3. Claude Sonnet / Gemini Hydrogen ที่ไม่ติด critical
 *   4. Claude Opus / Gemini 4 Neon ที่ติด critical (ยังคงลำดับ Opus → Neon)
 *   5. อื่นๆ (ไม่รวม paid) → DeepSeek เป็นอันดับสุดท้าย
 */
function pickCrossRoleQueue(candidates, { tier = 'high' } = {}) {
    const list = (candidates || []).filter((c) => !c.nativeTeam);
    const isOpus = (c) => c.family === 'claude-code-opus' || c.family === 'claude-opus' || /opus/i.test(c.model || '');
    const isNeon = (c) => c.family === 'gemini-neon' || /neon/i.test(c.model || '');
    const isCritical = (c) => (c.budget && c.budget.mode === 'critical') || (typeof c.remainingPct === 'number' && c.remainingPct < 10);

    const tierOf = (c) => {
        if (c.paid) return 7;
        if (isOpus(c) && !isCritical(c)) return 1;
        if (isNeon(c) && !isCritical(c)) return 2;
        if ((c.family === 'claude-code-sonnet' || c.family === 'claude-sonnet' || c.family === 'gemini-helium' || c.family === 'gemini-hydrogen' || c.family === 'gemini-carbon') && !isCritical(c)) return 3;
        if (isOpus(c)) return 4;
        if (isNeon(c)) return 5;
        return 6;
    };

    return list
        .map((c, idx) => {
            const adj = isNeon(c) ? upgradeNeonRoleCandidate(c, tier) : c;
            return { c: adj, tier: tierOf(adj), idx };
        })
        .sort((a, b) => (a.tier - b.tier) || ((b.c.score || 0) - (a.c.score || 0)) || (a.idx - b.idx))
        .map((x) => x.c);
}

/** งานที่ "แบ่งงานกันทำได้จริง" ตามตัวคัดงาน — ใช้ตัดสินทั้งทีมข้ามค่ายและ Orchestrator */
function isTeamShaped(cls, cfg = getConfig()) {
    if (!cls || cls.confirmationOnly) return false;
    return Boolean(cls.parallelizable) && (cls.subtasks || 0) >= (cfg.crossTeamMinSubtasks || 3);
}

/**
 * สร้างแผนทีมข้ามค่าย: เปิดใช้เมื่อเป็นงานซับซ้อน >= crossTeamMinComplexity (ค่าเริ่มต้น 85)
 * และผ่านเกณฑ์โควตา/Weekly Gate หรือเมื่อบังยีระบุแท็ก #ทีมข้ามค่าย (และปิดเมื่อระบุ #เดี่ยว)
 */
function planTeamPipeline(cls, candidates, overrides = {}, source = 'chat') {
    const cfg = getConfig();
    const hasSub = (candidates || []).some((c) => !c.paid);
    if (!hasSub || overrides.single) {
        return { enabled: false, reason: overrides.single ? 'ผู้ใช้ระบุ #เดี่ยว' : 'ไม่มีบัญชีรายเดือนพร้อมใช้', architects: [], reviewers: [], workerAccounts: [], maxParallelWorkers: 1 };
    }
    const tier = (overrides && overrides.tier) || cls.tier || 'medium';
    const roleQueue = pickCrossRoleQueue(candidates, { tier });
    // บัญชี Google ที่ pool gemini พร้อมใช้ เรียงตาม score สูงสุด (ใช้กระจายโหลด Worker G1/G2)
    const workerAccounts = [];
    const seenAcc = new Set();
    for (const c of (candidates || [])) {
        if (c.engine !== 'agy' || c.nativeTeam || agyPoolId(c.model) !== 'gemini' || seenAcc.has(c.account)) continue;
        seenAcc.add(c.account);
        workerAccounts.push({ account: c.account, accountLabel: c.accountLabel, home: c.home, remainingPct: c.remainingPct, budget: c.budget, score: c.score });
    }
    if (!cfg.crossTeamEnabled && !overrides.team) {
        return { enabled: false, reason: 'ระบบทีมข้ามค่ายอัตโนมัติถูกปิดในการตั้งค่าสมองกลาง', architects: [], reviewers: [], workerAccounts, maxParallelWorkers: 1 };
    }

    const hasQuotaForTeam = workerAccounts.some((w) => (w.remainingPct ?? 0) >= cfg.crossTeamMinWorkerQuotaPct && (!w.budget || w.budget.mode !== 'critical'));
    const weeklyBlocked = Boolean(
        cfg.geminiUseWeeklyLimit
        && cfg.geminiWeeklySoftGate
        && !overrides.team
        && workerAccounts.length > 0
        && workerAccounts.every((w) => {
            const wkWin = w.budget && Array.isArray(w.budget.windows) && w.budget.windows.find((win) => win.name === 'weekly');
            return (wkWin && wkWin.surplus < 0) || (w.budget && (w.budget.mode === 'conserve' || w.budget.mode === 'critical'));
        })
    );

    const isDeepWork = cls.type === 'code' || cls.type === 'analysis';
    // ด่านต้นทุน: งานทีม 1 งานกินโควตา ~teamEstCostPct% → บัญชี Worker ที่ดีที่สุดต้องเหลือพอหลังหักแล้วยังไม่ต่ำกว่าเกณฑ์
    const teamCostPct = cfg.teamEstCostPct;
    const bestWorkerPct = workerAccounts.reduce((m, w) => Math.max(m, w.remainingPct ?? 0), 0);
    const affordable = bestWorkerPct - teamCostPct >= cfg.crossTeamMinWorkerQuotaPct;
    const teamShaped = isTeamShaped(cls, cfg);
    const autoEligible = source === 'chat'
        && cfg.crossTeamEnabled
        && isDeepWork
        && (cfg.economyMode === 'smart-ladder' || !['low', 'medium'].includes(tier))
        && overrides.mode !== 'critical'
        && workerAccounts.length > 0
        && hasQuotaForTeam
        && !weeklyBlocked
        && teamShaped
        && affordable
        && (cls.complexity || 0) >= cfg.crossTeamMinComplexity;

    const enabled = Boolean((overrides.team || autoEligible) && roleQueue.length > 0);
    if (!enabled) {
        let reason = `งานไม่ถึงเกณฑ์ทีมข้ามค่าย (${cls.complexity || 0}/${cfg.crossTeamMinComplexity}) รันตัวเดียวเพื่อความเร็ว`;
        const bigEnough = (cls.complexity || 0) >= cfg.crossTeamMinComplexity;
        if (weeklyBlocked) reason = 'Gemini Weekly ต่ำกว่าแผน — งดทีมข้ามค่ายอัตโนมัติเพื่อถนอมโควตา';
        else if (!hasQuotaForTeam && workerAccounts.length > 0) reason = `โควตา Worker เหลือต่ำกว่า ${cfg.crossTeamMinWorkerQuotaPct}% — รันตัวเดียวเพื่อประหยัดโควตา`;
        else if (bigEnough && cls.confirmationOnly) reason = 'เป็นคำสั่งยืนยัน/ทำต่อสั้นๆ — ไม่แตกทีมใหม่ (ใช้เดี่ยว+ตรวจแทน)';
        else if (bigEnough && !teamShaped) reason = `งานไม่ได้แบ่งเป็นส่วนอิสระ ≥${cfg.crossTeamMinSubtasks} ส่วน — ทำคนเดียวคุ้มกว่า`;
        else if (bigEnough && workerAccounts.length > 0 && !affordable) reason = `โควตา Worker สูงสุด ${bestWorkerPct}% ไม่พอค่างานทีม ~${teamCostPct}% (+สำรอง ${cfg.crossTeamMinWorkerQuotaPct}%) — รันตัวเดียว`;
        return { enabled: false, reason, architects: [], reviewers: [], workerAccounts, maxParallelWorkers: 1 };
    }

    const maxWorkers = (overrides.tier === 'xhigh' || cls.tier === 'xhigh')
        ? Math.min(6, cfg.crossTeamMaxWorkers + 1)
        : cfg.crossTeamMaxWorkers;

    return {
        enabled: true,
        reason: overrides.team ? 'เปิดใช้ตามแท็ก #ทีมข้ามค่าย' : `งานซับซ้อนที่แบ่งได้ ${cls.subtasks || '?'} ส่วน (${cls.complexity}/100 · เกณฑ์ ≥${cfg.crossTeamMinComplexity} · ${TIER_TH[tier] || tier} · ต้นทุน ~${teamCostPct}% ของ 5 ชม.)`,
        estCostPct: teamCostPct,
        architects: roleQueue,
        reviewers: roleQueue,
        workerAccounts,
        maxParallelWorkers: Math.min(2, Math.max(1, workerAccounts.length)),
        maxWorkers,
        defaultWorkerModel: cfg.crossTeamWorkerDefaultModel,
        allowNeonWorkers: Boolean(cfg.crossTeamAllowNeonWorkers || overrides.tier === 'xhigh' || cls.tier === 'xhigh' || overrides.team),
        minWorkerQuotaPct: cfg.crossTeamMinWorkerQuotaPct,
        maxReworkRounds: cfg.crossTeamMaxReworkRounds
    };
}

/**
 * จัดลำดับผู้สมัครสำหรับ Worker ย่อยใน Stage 2 (Hydrogen / Flash / Neon / Argon)
 * เรียงตามลำดับตระกูลที่ Architect ร้องขอก่อน (รุ่นที่ขอไม่โดนคะแนนรุ่นอื่นแซง)
 * ภายในตระกูลเดียวกันกระจายไปยัง preferredAccount (G1/G2) ที่ไม่ติด critical ก่อน
 */
async function buildWorkerCandidates(requestedFamily = null, { preferredAccount = null, tier = null, qType = 'code', hasImages = false, modeOverride = null } = {}) {
    const cfg = getConfig();
    const reqKey = normalizeWorkerFamily(requestedFamily, cfg.crossTeamWorkerDefaultModel);
    const defaultTier = reqKey === 'neon' && cfg.economyMode === 'economy' ? 'medium' : (WORKER_DEFAULT_TIER[reqKey] || 'medium');
    const effTier = tier || defaultTier;
    const families = activeFamilies();
    const chain = buildDynamicWorkerChain(reqKey, families);
    const accounts = listAgyAccounts().filter((a) => a.ready);
    const quotas = {};
    const [, provQuotas] = await Promise.all([
        Promise.all(accounts.map(async (a) => { quotas[a.id] = await getAccountQuota(a.id); })),
        getProviderQuotas()
    ]);
    const deepseekInfo = (quotas.g1 && quotas.g1.deepseek) || (provQuotas && provQuotas.deepseek) || null;
    const claudeWebInfo = (quotas.g1 && quotas.g1.claudeWeb) || (provQuotas && provQuotas.claudeWeb) || null;
    const geminiWebInfo = (quotas.g1 && quotas.g1.geminiWeb) || (provQuotas && provQuotas.geminiWeb) || null;

    const subs = [];
    for (let rank = 0; rank < chain.length; rank++) {
        const family = families.find((f) => f.id === chain[rank]);
        if (!family) continue;
        if (family.engine === 'agy') {
            for (const acc of accounts) {
                const probeModel = family.model || `${family.prefix}${family.variants[0]}`;
                let budget = agyPoolBudget(quotas[acc.id], probeModel);
                if (!budget || budget.remainingPct <= MIN_THRESHOLD) continue;
                if (modeOverride) budget = { ...budget, mode: modeOverride };
                const effort = pickEffort(family, effTier, budget.mode);
                const model = family.model || `${family.prefix}${effort}`;
                if (!modelUsable(model)) continue;
                const cand = { model, engine: family.engine, account: acc.id, accountLabel: acc.label, home: acc.home };
                if (isInCooldown(cand)) continue;
                const sc = scoreCandidate({
                    family, effort, budget, qType, tier: effTier,
                    sticky: Boolean(preferredAccount && acc.id === preferredAccount),
                    load: recentLoad(poolKey(cand))
                });
                const isCrit = budget.mode === 'critical' || budget.remainingPct < 10;
                const prefMatch = Boolean(preferredAccount && acc.id === preferredAccount && !isCrit);
                subs.push({
                    ...cand,
                    family: family.id,
                    effort,
                    remainingPct: budget.remainingPct,
                    budget,
                    score: sc.total,
                    _crit: isCrit ? 1 : 0,
                    _rank: rank,
                    _pref: prefMatch ? 0 : 1
                });
            }
        } else {
            let budget = claudeProBudget(claudeWebInfo);
            if (!budget || budget.remainingPct <= MIN_THRESHOLD) continue;
            if (modeOverride) budget = { ...budget, mode: modeOverride };
            const effort = pickEffort(family, effTier, budget.mode);
            const model = family.model || `${family.prefix}${effort}`;
            if (!modelUsable(model)) continue;
            const cand = { model, engine: family.engine, account: 'claude-pro', accountLabel: 'Claude Pro' };
            if (isInCooldown(cand)) continue;
            const sc = scoreCandidate({ family, effort, budget, qType, tier: effTier, sticky: false, load: recentLoad(poolKey(cand)) });
            const isCrit = budget.mode === 'critical' || budget.remainingPct < 10;
            subs.push({
                ...cand,
                family: family.id,
                effort,
                remainingPct: budget.remainingPct,
                budget,
                score: sc.total,
                _crit: isCrit ? 1 : 0,
                _rank: rank,
                _pref: 1
            });
        }
    }

    // เรียง: ไม่ critical ก่อน → ตระกูลที่ Architect ขอมาก่อน → บัญชีที่จัดสรร (G1/G2) → คะแนนรวม
    subs.sort((a, b) => (a._crit - b._crit) || (a._rank - b._rank) || (a._pref - b._pref) || (b.score - a.score));
    const out = subs.map(({ _crit, _rank, _pref, ...rest }) => rest);

    if (deepseekUsable(deepseekInfo)) {
        const order = hasImages ? DEEPSEEK_MODELS.filter((d) => d.vision) : DEEPSEEK_MODELS;
        for (const d of order) {
            if (!modelUsable(d.model)) continue;
            const dsCand = { model: d.model, engine: 'deepseek', account: 'deepseek', accountLabel: 'DeepSeek (จ่ายตามใช้)', balance: deepseekInfo.totalBalance, paid: true };
            if (!isInCooldown(dsCand)) out.push(dsCand);
        }
    }
    return applyClaudeEffort(out, resolveClaudeEffortOverride('')).map((c) => ({ ...c, label: modelLabel(c.model) }));
}

// ── รวมทุกขั้น ────────────────────────────────────────────────────────────────
/**
 * บังคับ effort ของผู้สมัครที่เป็น Claude Code (engine 'claude-code') ให้ตรงกับที่ผู้ใช้เลือก
 * (แท็ก #effort-xxx หรือค่า claudeCodeEffort ในตั้งค่าสมองกลาง) · ผู้สมัครอื่นไม่แตะ
 */
function applyClaudeEffort(cands, effort) {
    if (!effort || !CLAUDE_CODE_EFFORTS.includes(effort) || !Array.isArray(cands)) return cands;
    return cands.map((c) => {
        if (!c || c.engine !== 'claude-code') return c;
        const model = `${parseClaudeCodeModel(c.model).base}-${effort}`;
        return { ...c, model, effort, label: modelLabel(model) };
    });
}

function resolveClaudeEffortOverride(text, cfg = getConfig()) {
    const tag = String(text || '').match(EFFORT_TAG_RE);
    if (tag) return EFFORT_FROM_TAG[tag[1].toLowerCase()] || null;
    return CLAUDE_CODE_EFFORTS.includes(cfg.claudeCodeEffort) ? cfg.claudeCodeEffort : null;
}

// ── ⑥ งานเฉพาะทาง (Task Profiles): ให้ระบบอัตโนมัติใช้สมองกลางแทนการเขียนชื่อโมเดลตายตัว ────────────
/**
 * ผู้สมัครเรียงตามคะแนนสำหรับงานที่รู้ประเภทอยู่แล้ว (ไม่เรียกตัวคัดงาน → ไม่เสียโควตาเพิ่ม)
 * @param {string} task   ชื่องานใน TASK_PROFILES (ไม่รู้จัก → cron.default)
 * @param {object} [opts] engines: ['agy'] (ค่าเริ่มต้น เพราะสคริปต์ส่วนใหญ่เรียก agy CLI) · tier: ทับระดับชั่วคราว
 */
async function taskCandidates(task, { engines = ['agy'], tier = null, allowPaid = false, hasImages = false } = {}) {
    const cfg = getConfig();
    const name = TASK_PROFILES[task] ? task : 'cron.default';
    const prof = TASK_PROFILES[name];
    const useTier = TIERS.includes(tier) ? tier : ((cfg.taskTiers && cfg.taskTiers[name]) || prof.tier);
    const cls = {
        type: prof.type, tier: useTier, complexity: TASK_TIER_COMPLEXITY[useTier], level: levelFromComplexity(TASK_TIER_COMPLEXITY[useTier]),
        risk: 0, parallelizable: false, subtasks: 0, source: 'task-profile', task: name, reason: prof.label
    };
    const all = applyClaudeEffort(await buildCandidates(cls, { hasImages }), resolveClaudeEffortOverride(''));
    const allowed = Array.isArray(engines) && engines.length ? engines : ['agy'];
    let candidates = all.filter((c) => !c.nativeTeam && (allowPaid || !c.paid) && allowed.includes(c.engine));
    // งาน thrift (ไม่ได้ถูกยกระดับเป็น high/xhigh): เรียงตามต้นทุนจริงต่องาน ถูกสุดก่อน ในกลุ่มที่คุณภาพถึงเกณฑ์ขั้นต่ำ
    if (prof.thrift && (useTier === 'low' || useTier === 'medium')) {
        candidates = sortByRealCost(candidates, cls.type === 'quick' ? 'chat' : cls.type, getEconomyProfile(cfg).lowTarget - 4);
    }
    if (candidates[0]) notePick(candidates[0]);
    logDecision({
        source: `task:${name}`,
        prompt: prof.label,
        event: 'task-route',
        decision: { routeKey: `${cls.type}:${useTier}`, classification: cls, chosen: candidates[0] || null, candidates }
    });
    return { task: name, label: prof.label, type: cls.type, tier: useTier, candidates };
}

/** เรียงผู้สมัครตามต้นทุนจริงต่องาน (cost model × effort) · ตัวที่คุณภาพต่ำกว่า minQ ไปท้ายคิว · ผู้สมัครแบบจ่ายเงินคงท้ายสุด */
function sortByRealCost(cands, qType, minQ) {
    const fams = new Map(activeFamilies().map((f) => [f.id, f]));
    const costOf = (c) => {
        const f = fams.get(c.family);
        if (!f) return Infinity;
        return familyCost(f) * (c.effort ? (EFFORT_COST[c.effort] ?? 1) : 1);
    };
    const qOf = (c) => {
        const f = fams.get(c.family);
        return f && f.q ? (f.q[qType] || 0) + (c.effort ? (EFFORT_Q[c.effort] ?? 0) : 0) : 0;
    };
    return [...cands].sort((a, b) =>
        (Number(Boolean(a.paid)) - Number(Boolean(b.paid)))
        || (Number(qOf(a) < minQ) - Number(qOf(b) < minQ))
        || (Number((a.budget && a.budget.mode) === 'critical') - Number((b.budget && b.budget.mode) === 'critical'))
        || (costOf(a) - costOf(b))
        || ((b.score || 0) - (a.score || 0)));
}

/** รันงานข้อความล้วนผ่าน agy ตามลำดับผู้สมัครของงานนั้น (ใช้ในฝั่ง Node เช่น แก้บทวิดีโอ, แคปชันโซเชียล) */
async function runTaskText({ task, prompt, timeoutMs = 120000, maxAttempts = 4 } = {}) {
    const { candidates } = await taskCandidates(task, { engines: ['agy'] });
    const errors = [];
    try { fs.mkdirSync(CLASSIFY_CWD, { recursive: true }); } catch (_) {}
    for (const c of candidates.slice(0, maxAttempts)) {
        const res = await new Promise((resolve) => {
            execFile(AGY_BIN, ['-p', String(prompt || ''), '--model', c.model, '--disable-slash-commands', '--print-timeout', `${Math.ceil(timeoutMs / 1000)}s`], {
                cwd: CLASSIFY_CWD,
                timeout: timeoutMs + 15000,
                maxBuffer: 8 * 1024 * 1024,
                env: { ...process.env, HOME: c.home || HOME_DIR, FORCE_COLOR: '0' }
            }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
        });
        if (!res.err && res.stdout.trim()) return { ok: true, text: res.stdout.trim(), model: c.model, account: c.account, label: c.label };
        const crashed = isBinaryCrash(res.stderr);
        recordFailure(c, { crashed, errorText: res.err ? res.err.message : 'empty output', stderrText: res.stderr });
        if (crashed) await healBinaryCache(AGY_BIN);
        errors.push(`${c.model}@${c.account}: ${String(res.stderr || (res.err && res.err.message) || 'empty').trim().slice(0, 120)}`);
    }
    return { ok: false, error: errors.join(' | ') || 'ไม่มีโมเดลที่พร้อมใช้' };
}

/** ดึง JSON object ก้อนแรกจากข้อความ AI (รองรับ ```json fences) */
function extractFirstJsonObject(text) {
    const clean = String(text || '').replace(/```(?:json)?/gi, '').trim();
    const start = clean.indexOf('{');
    if (start < 0) return null;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < clean.length; i++) {
        const ch = clean[i];
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) {
            try { return JSON.parse(clean.slice(start, i + 1)); } catch (_) { return null; }
        }
    }
    return null;
}

async function runTaskJson(opts = {}) {
    const r = await runTaskText(opts);
    if (!r.ok) return { ok: false, error: r.error };
    const data = extractFirstJsonObject(r.text);
    return data ? { ok: true, data, model: r.model, account: r.account } : { ok: false, error: `${r.model}: ตอบไม่เป็น JSON`, raw: r.text.slice(0, 300) };
}

// ── 🎯 Smart Ladder (economyMode 'smart-ladder'): ไต่ระดับตามช่วงความยาก + สลับค่ายตามโควตา (Dynamic Roles) ─
//   0–29  : Gemini Web ก่อน (ทุกประเภทงาน) → Google Workhorse (Helium/…) | Claude Workhorse (Sonnet) · เดี่ยว
//   30–64 : Google Workhorse | Claude Workhorse       + Google Flagship (Neon low–medium) ตรวจ       · ตรวจเฉพาะงานโค้ด
//   65–84 : Google Flagship (Neon) | Claude Flagship (Opus) + ตรวจไขว้ค่าย (high)
//   85+   : แบ่งได้ ≥ crossTeamMinSubtasks ส่วน → ทีมข้ามค่าย (planTeamPipeline)
//           แบ่งไม่ได้ → Google Flagship | Claude Flagship + ตรวจไขว้ค่าย (xhigh)
// ทุกช่วงใช้ resolveDynamicRoles() จาก activeFamilies() + Pareto + cost/q จริง (ไม่ล็อกชื่อโมเดลตายตัว)
const LADDER_BANDS = [
    {
        id: 'light', min: 0, label: '1–29 เดี่ยว (Gemini Web ก่อน)', fiveHourMin: 15, web: true,
        google: { role: 'googleWorkhorse', steps: [[25, 'low'], [Infinity, 'medium']] },
        claude: { role: 'claudeWorkhorse', steps: [[25, 'low'], [Infinity, 'medium']] },
        review: null
    },
    {
        id: 'mid', min: 30, label: '30–64 ม้างาน+Flagship ตรวจ', fiveHourMin: 15,
        google: { role: 'googleWorkhorse', steps: [[40, 'low'], [55, 'medium'], [Infinity, 'high']] },
        claude: { role: 'claudeWorkhorse', steps: [[40, 'low'], [55, 'medium'], [Infinity, 'high']] },
        review: { camp: 'google', role: 'googleFlagship', steps: [[55, 'low'], [Infinity, 'medium']] }
    },
    {
        id: 'high', min: 65, label: '65–84 Flagship + ตรวจไขว้', fiveHourMin: 20,
        google: { role: 'googleFlagship', steps: [[72, 'low'], [79, 'medium'], [Infinity, 'high']] },
        claude: { role: 'claudeFlagship', steps: [[75, 'low'], [Infinity, 'medium']] },
        review: { camp: 'cross', effort: 'high' }
    },
    {
        id: 'top', min: 85, label: '85+ ทีมข้ามค่าย | เดี่ยว+ตรวจไขว้ xhigh', fiveHourMin: 20,
        google: { role: 'googleFlagship', steps: [[90, 'medium'], [95, 'high'], [Infinity, 'xhigh']] },
        claude: { role: 'claudeFlagship', steps: [[93, 'medium'], [Infinity, 'high']] },
        review: { camp: 'cross', effort: 'xhigh' }
    }
];
const LADDER_WEB_SLUG_ORDER = ['helium', 'hydrogen', 'auto', 'neon'];
const LADDER_MODE_SHIFT = { surge: 1, boost: 1, normal: 0, unknown: 0, conserve: -1, critical: -9 };

function resolveLadderFamilies(spec, roles) {
    if (!spec) return [];
    if (Array.isArray(spec.families) && spec.families.length) return spec.families;
    if (spec.role && roles && Array.isArray(roles[spec.role])) return roles[spec.role];
    return [];
}

function shortFamilyName(famId, families) {
    const f = (families || []).find((x) => x.id === famId);
    const label = (f && f.label) || String(famId || '');
    return label.replace(/^(?:Gemini(?:\s+\d+(?:\.\d+)?)?|Claude(?:\s+Code)?(?:\s*·)?)\s+/i, '').trim() || label;
}

function ladderBand(complexity) {
    const cx = Number(complexity) || 0;
    let band = LADDER_BANDS[0];
    for (const b of LADDER_BANDS) if (cx >= b.min) band = b;
    return band;
}

/** % ที่เหลือของรอบ (5h / weekly) ของผู้สมัคร · รอบที่ยังไม่เริ่มนับหรือไม่มีข้อมูล → ใช้ % รวมของผู้สมัคร */
function ladderWindowPct(c, name) {
    const wins = c && c.budget && Array.isArray(c.budget.windows) ? c.budget.windows : [];
    const w = wins.find((x) => x.name === name);
    if (w && typeof w.remainingPct === 'number') return w.remainingPct;
    return typeof (c && c.remainingPct) === 'number' ? c.remainingPct : 0;
}

function ladderCampOf(c) {
    if (!c) return null;
    if (c.engine === 'claude-code') return 'claude';
    if (c.engine === 'agy') return agyPoolId(c.model) === 'claude' ? 'claude' : 'google';
    if (c.engine === 'gemini-web') return 'google';
    return null;
}

/** เรียง: รอบ 5 ชม. ผ่านเกณฑ์ก่อน → Weekly เหลือมากกว่า → คะแนนเดิม */
function ladderSort(list, fiveHourMin) {
    return [...list].sort((a, b) =>
        (Number(ladderWindowPct(b, '5h') >= fiveHourMin) - Number(ladderWindowPct(a, '5h') >= fiveHourMin))
        || (ladderWindowPct(b, 'weekly') - ladderWindowPct(a, 'weekly'))
        || ((b.score || 0) - (a.score || 0)));
}

/** เปลี่ยน effort ของผู้สมัคร agy / claude-code (เลือก variant ที่มีจริงที่ใกล้ที่สุดแต่ไม่เกิน) — ใช้ไม่ได้ → คืนตัวเดิม */
function ladderWithEffort(c, effort) {
    if (!c || !effort || c.paid || c.nativeTeam || (c.engine !== 'agy' && c.engine !== 'claude-code')) return c;
    const fam = activeFamilies().find((f) => f.id === c.family);
    if (!fam || fam.model || !Array.isArray(fam.variants) || !fam.prefix) return c;
    const want = TIERS.indexOf(effort);
    let eff = fam.variants[0];
    for (const v of fam.variants) if (TIERS.indexOf(v) <= want) eff = v;
    const model = `${fam.prefix}${eff}`;
    if (model === c.model || !modelUsable(model)) return c;
    return { ...c, model, effort: eff, label: modelLabel(model) };
}

/** effort ตามตำแหน่งความยากในช่วง แล้วขยับตามโหมดงบ (surge/boost +1 · ถนอม −1 · วิกฤต = ต่ำสุดของช่วง) */
function ladderEffort(steps, complexity, mode) {
    const cx = Number(complexity) || 0;
    let idx = steps.findIndex(([below]) => cx < below);
    if (idx < 0) idx = steps.length - 1;
    idx = Math.max(0, Math.min(steps.length - 1, idx + (LADDER_MODE_SHIFT[mode] || 0)));
    return steps[idx][1];
}

/**
 * จัดคิวผู้สมัครตาม Smart Ladder (คืนลำดับใหม่ + ข้อมูลช่วง/ค่ายสำหรับ banner และ log)
 * คิว: Gemini Web (ช่วงเบา) → ค่ายที่ชนะ → อีกค่าย → ตัวที่ 5 ชม. ไม่ผ่านเกณฑ์ → ผู้สมัครอื่นตามคะแนนเดิม → DeepSeek
 */
function applySmartLadder(cls, cands) {
    if (!Array.isArray(cands) || !cands.length) return { candidates: cands || [], ladder: null };
    const cx = Number(cls && cls.complexity) || 0;
    const band = ladderBand(cx);
    const min5 = band.fiveHourMin;
    const ok5 = (c) => ladderWindowPct(c, '5h') >= min5;
    const subs = cands.filter((c) => !c.paid);
    const paid = cands.filter((c) => c.paid);
    const families = activeFamilies();
    const roles = resolveDynamicRoles(families);
    // ภายในค่ายเดียวกัน: ให้น้ำหนักลำดับ role (เช่น Pareto frontier workhorse ตัวแรกมาก่อน standby) ก่อนแล้วค่อยเทียบโควตา
    const pick = (spec) => {
        const famList = resolveLadderFamilies(spec, roles);
        const famRank = (fId) => {
            const i = famList.indexOf(fId);
            return i >= 0 ? i : 999;
        };
        const matched = subs.filter((c) => !c.nativeTeam && famList.includes(c.family));
        return [...matched].sort((a, b) =>
            (Number(ladderWindowPct(b, '5h') >= min5) - Number(ladderWindowPct(a, '5h') >= min5))
            || (famRank(a.family) - famRank(b.family))
            || (ladderWindowPct(b, 'weekly') - ladderWindowPct(a, 'weekly'))
            || ((b.score || 0) - (a.score || 0)))
            .map((c) => ladderWithEffort(c, ladderEffort(spec.steps, cx, c.budget && c.budget.mode)));
    };
    const camps = { google: pick(band.google), claude: pick(band.claude) };
    const g = camps.google[0];
    const k = camps.claude[0];
    let first = g ? 'google' : 'claude';
    if (g && k) {
        if (ok5(g) !== ok5(k)) first = ok5(g) ? 'google' : 'claude';
        else first = ladderWindowPct(k, 'weekly') > ladderWindowPct(g, 'weekly') ? 'claude' : 'google';
    }
    const second = first === 'google' ? 'claude' : 'google';
    const slugRank = (c) => {
        const i = LADDER_WEB_SLUG_ORDER.indexOf(String(c.model).split('-').pop());
        return i >= 0 ? i : 999;
    };
    const web = band.web
        ? subs.filter((c) => c.engine === 'gemini-web').sort((a, b) =>
            (Number(ok5(b)) - Number(ok5(a)))
            || (ladderWindowPct(b, 'weekly') - ladderWindowPct(a, 'weekly'))
            || (slugRank(a) - slugRank(b))
            || ((b.score || 0) - (a.score || 0)))
        : [];
    const ordered = [
        ...web.filter(ok5),
        ...camps[first].filter(ok5),
        ...camps[second].filter(ok5),
        ...camps[first].filter((c) => !ok5(c)),
        ...camps[second].filter((c) => !ok5(c)),
        ...web.filter((c) => !ok5(c))
    ];
    const seen = new Set(ordered.map((c) => `${c.family}@${c.account}`));
    const rest = subs.filter((c) => !seen.has(`${c.family}@${c.account}`));
    const top = camps[first][0];
    const lead = ordered[0];
    const gWorkName = shortFamilyName(roles.googleWorkhorse[0], families);
    const gFlagName = shortFamilyName(roles.googleFlagship[0], families);
    const campTh = { google: `Google (${gWorkName}/${gFlagName})`, claude: 'Claude (Sonnet/Opus)' };
    const quotaTxt = (c) => `wk ${ladderWindowPct(c, 'weekly')}% · 5h ${ladderWindowPct(c, '5h')}%${ok5(c) ? '' : ` (< ${min5}%)`}`;
    let why = 'ไม่มีผู้สมัครในค่ายของช่วงนี้';
    if (lead && lead.engine === 'gemini-web') why = `${lead.accountLabel} ${quotaTxt(lead)}${top ? ` · สำรอง ${campTh[first]}` : ''}`;
    else if (top) why = `${campTh[first]} ${quotaTxt(top)}`;
    return {
        candidates: [...ordered, ...rest, ...paid],
        ladder: { band: band.id, label: band.label, camp: top ? first : null, fiveHourMin: min5, web: web.length > 0, reason: why, roles }
    };
}

/** ผู้ตรวจของ Smart Ladder: ช่วงกลาง = Google Flagship (low–medium) · ช่วงสูง/สูงสุด = ค่ายตรงข้ามผู้ลงมือ (Flagship ↔ Flagship) → สำรองตามคิวเดิม */
function ladderReviewers(cls, fullCandidates, executor, claudeEffortOverride = null) {
    const band = ladderBand(cls && cls.complexity);
    if (!band.review) return [];
    const cx = Number(cls.complexity) || 0;
    const isCritical = (c) => (c.budget && c.budget.mode === 'critical') || (typeof c.remainingPct === 'number' && c.remainingPct < 10);
    const pool = (fullCandidates || []).filter((c) => !c.paid && !c.nativeTeam && !isCritical(c));
    const roles = resolveDynamicRoles();
    const topByCamp = { google: roles.googleFlagship, claude: roles.claudeFlagship };
    const execCamp = ladderCampOf(executor) || 'google';
    const camp = band.review.camp === 'cross' ? (execCamp === 'google' ? 'claude' : 'google') : band.review.camp;
    const families = resolveLadderFamilies(band.review, roles).length ? resolveLadderFamilies(band.review, roles) : topByCamp[camp];
    const effortOf = (c) => band.review.effort || ladderEffort(band.review.steps, cx, c.budget && c.budget.mode);
    const setEffort = (c) => (c.engine === 'claude-code' && claudeEffortOverride ? c : ladderWithEffort(c, effortOf(c)));
    const famRank = (fId) => { const i = families.indexOf(fId); return i >= 0 ? i : 999; };
    const preferred = [...pool.filter((c) => families.includes(c.family))]
        .sort((a, b) =>
            (Number(ladderWindowPct(b, '5h') >= band.fiveHourMin) - Number(ladderWindowPct(a, '5h') >= band.fiveHourMin))
            || (famRank(a.family) - famRank(b.family))
            || (ladderWindowPct(b, 'weekly') - ladderWindowPct(a, 'weekly'))
            || ((b.score || 0) - (a.score || 0)))
        .map(setEffort);
    // ค่ายตรงข้ามใช้ไม่ได้ (เช่น Claude หมด weekly) → ตัวเก่งของค่ายผู้ลงมือ แล้วค่อยคิวผู้ตรวจเดิม
    const sameCampTop = band.review.camp === 'cross'
        ? ladderSort(pool.filter((c) => (topByCamp[execCamp] || []).includes(c.family)), band.fiveHourMin).map(setEffort)
        : [];
    const seen = new Set();
    const out = [];
    for (const c of [...preferred, ...sameCampTop, ...pickCrossRoleQueue(pool, { tier: cls.tier })]) {
        const key = `${c.model}@${c.account}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(c);
    }
    return out.slice(0, 4);
}

/**
 * แผน "เดี่ยว + ตรวจ" (Solo + Review)
 * ข้อมูลจริง 20–29 พ.ย.: งานทีมใช้ token ใหม่ ~36 เท่าของงานเดี่ยว แต่สำเร็จพอๆ กัน (97% vs 98%)
 * → งานโค้ดยากที่แบ่งไม่ได้จริง ให้คนเดียวทำ แล้วให้ตัวเก่ง (Opus/Neon) ตรวจ diff ครั้งเดียว
 *    ผู้ลงมือเริ่มต่ำกว่าระดับงาน 1 ขั้น (ผู้ตรวจเป็นตาข่ายนิรภัย) · ถ้าต้องแก้ → รอบแก้ไขใช้ผู้สมัครระดับเต็ม (ไต่ระดับ)
 */
async function planSoloReview(cls, fullCandidates, overrides = {}, source = 'chat', { hasImages = false, sessionAccount = null, claudeEffortOverride = null } = {}) {
    const cfg = getConfig();
    const tierIdx = TIERS.indexOf(cls.tier);
    if (!cfg.soloReviewEnabled) return { enabled: false, reason: 'ปิดโหมดเดี่ยว+ตรวจในตั้งค่า' };
    if (source !== 'chat') return { enabled: false, reason: 'ใช้เฉพาะแชท' };
    if (overrides.single) return { enabled: false, reason: 'ผู้ใช้ระบุ #เดี่ยว' };
    if (cls.type !== 'code') return { enabled: false, reason: 'ไม่ใช่งานแก้โค้ด' };
    const ladder = cfg.economyMode === 'smart-ladder';
    // Smart Ladder: ช่วงความยากใน LADDER_BANDS เป็นตัวตัดสิน (ไม่ดูระดับ/soloReviewMinComplexity) · ผู้ลงมือ/effort มาจากช่วงแล้ว จึงไม่ลดขั้นซ้ำ
    if (ladder ? !ladderBand(cls.complexity).review : (tierIdx < 2 || (cls.complexity || 0) < cfg.soloReviewMinComplexity)) return { enabled: false, reason: 'งานไม่ยากพอให้คุ้มค่าตรวจ' };
    const top = fullCandidates[0];
    if (!top || top.paid || top.nativeTeam) return { enabled: false, reason: 'ผู้สมัครอันดับแรกไม่เหมาะ' };
    if (ladder) {
        const band = ladderBand(cls.complexity);
        const reviewers = ladderReviewers(cls, fullCandidates, top, claudeEffortOverride);
        if (!reviewers.length) return { enabled: false, reason: 'ไม่มีผู้ตรวจที่โควตาพอ' };
        // รอบแก้ไข = ไต่ effort ขึ้น 1 ขั้นจากผู้ลงมือ
        const reworkCandidates = fullCandidates.filter((c) => !c.paid && !c.nativeTeam).slice(0, 4).map((c) => {
            const up = TIERS[Math.min(TIERS.length - 1, TIERS.indexOf(c.effort || 'medium') + 1)];
            return c.engine === 'claude-code' && claudeEffortOverride ? c : ladderWithEffort(c, up);
        });
        const cross = band.review.camp === 'cross' && ladderCampOf(reviewers[0]) !== ladderCampOf(top);
        return {
            enabled: true,
            reason: `Smart Ladder ${band.label} · งานโค้ด ${cls.complexity}/100 → ${top.label} ทำ + ${reviewers[0].label} ตรวจ${cross ? 'ไขว้ค่าย' : ''}`,
            tier: cls.tier,
            executorTier: cls.tier,
            executorCandidates: null,
            reviewers,
            reworkCandidates,
            ladder: band.id,
            estCostPct: quality.estimateCostPct('review', { teamRefPct: cfg.teamEstCostPct })
        };
    }

    const isCritical = (c) => (c.budget && c.budget.mode === 'critical') || (typeof c.remainingPct === 'number' && c.remainingPct < 10);
    const reviewers = pickCrossRoleQueue(fullCandidates, { tier: cls.tier })
        .filter((c) => !c.paid && !isCritical(c))
        .map((c) => {
            // ผู้ตรวจอ่าน diff + รันเช็ก ไม่ต้องคิดหนักเท่าผู้ลงมือ → Claude Code ใช้ medium (สูงมาก → high) เว้นผู้ใช้บังคับเอง
            if (c.engine !== 'claude-code' || claudeEffortOverride) return c;
            const eff = cls.tier === 'xhigh' ? 'high' : 'medium';
            const model = `${parseClaudeCodeModel(c.model).base}-${eff}`;
            return { ...c, model, effort: eff, label: modelLabel(model) };
        })
        .slice(0, 4);
    if (!reviewers.length) return { enabled: false, reason: 'ไม่มีผู้ตรวจที่โควตาพอ' };

    let executorCandidates = null;
    let executorTier = cls.tier;
    if (cfg.executorStepDown && !overrides.escalated && !overrides.tier) {
        executorTier = TIERS[Math.max(1, tierIdx - 1)];
        if (executorTier !== cls.tier) {
            executorCandidates = applyClaudeEffort(await buildCandidates({ ...cls, tier: executorTier }, { hasImages, sessionAccount, modeOverride: overrides.mode || null }), claudeEffortOverride);
        }
    }
    const reworkCandidates = fullCandidates.filter((c) => !c.paid && !c.nativeTeam).slice(0, 4);
    return {
        enabled: true,
        reason: `งานโค้ด${TIER_TH[cls.tier] || cls.tier} ${cls.complexity}/100 ที่ไม่แตกทีม → ทำคนเดียว + ตรวจ 1 รอบ`,
        tier: cls.tier,
        executorTier,
        executorCandidates,
        reviewers,
        reworkCandidates,
        estCostPct: quality.estimateCostPct('review', { teamRefPct: cfg.teamEstCostPct })
    };
}

/**
 * @param {object} opts
 * @param {string} opts.prompt
 * @param {boolean} [opts.hasImages]
 * @param {string} [opts.source]  'chat' | 'cron' | ...
 * @param {number} [opts.minLevel] บังคับระดับความยากขั้นต่ำ (เช่น cron alert จริง)
 * @param {string} [opts.sessionAccount] บัญชี Google ที่ห้องแชทนี้ใช้อยู่ (ลดการสลับบัญชีกลางบทสนทนา)
 */
async function routeTask({ prompt, hasImages = false, source = 'chat', minLevel = 1, sessionAccount = null, history = [], sessionId = null } = {}) {
    const startedAt = Date.now();
    const text = String(prompt || '');
    let cls = await classifyTask(text, { history, sessionId, hasImages });

    // minLevel (cron alert) → ดันความยากขั้นต่ำ
    const minLv = Math.min(3, minLevel || 1);
    if (minLv > cls.level) {
        const complexity = Math.max(cls.complexity, { 2: 50, 3: 75 }[minLv]);
        const type = cls.type === 'quick' ? 'chat' : cls.type;
        cls = { ...cls, type, complexity, level: levelFromComplexity(complexity), tier: tierFromScores(type, complexity, cls.risk, cls.needs_tools, cls.quality_bar || 0) };
    }
    // แท็กกำหนดเองในข้อความ เช่น #สูงมาก #ประหยัด #ทีมข้ามค่าย #เดี่ยว
    const tierTag = text.match(TIER_TAG_RE);
    const modeTag = text.match(MODE_TAG_RE);
    const teamTag = text.match(TEAM_TAG_RE);
    const singleTag = text.match(SINGLE_TAG_RE);
    const overrides = {};
    if (tierTag) {
        overrides.tier = TIER_FROM_TAG[tierTag[1].toLowerCase()];
        cls = { ...cls, tier: overrides.tier, type: cls.type === 'quick' ? 'chat' : cls.type };
    }
    if (modeTag) overrides.mode = MODE_FROM_TAG[modeTag[1].toLowerCase()];
    if (teamTag) overrides.team = true;
    if (singleTag) overrides.single = true;

    const cfg = getConfig();
    // ข้อความยืนยัน/ทำต่อสั้นๆ ("ทำเลย", "ต่อเลย", "เลือกแบบ C") รับประเภท+ความยากจากรอบก่อนได้ แต่ไม่รับสิทธิ์แตกทีมใหม่
    if (cls.continuation && (cls.continuation.inherited || (cls.continuation.applied && text.trim().length <= 120))) {
        cls = { ...cls, confirmationOnly: true };
    }

    // วงจรป้อนกลับ: ข้อความนี้บอกว่างานก่อนหน้า "ยังไม่ได้ / แก้ใหม่" หรือ "ได้แล้ว ขอบคุณ" → บันทึก + ยกระดับห้องนี้
    if (source === 'chat' && sessionId && cfg.qualityLearning) {
        const fb = quality.detectFeedback(text);
        if (fb) quality.recordQuality({ sessionId, quality: fb, source: 'implicit' });
        const level = quality.getEscalation(sessionId);
        if (level > 0 && !tierTag) {
            const idx = Math.max(0, TIERS.indexOf(cls.tier));
            const up = TIERS[Math.min(TIERS.length - 1, idx + level)];
            overrides.escalated = level;
            if (up !== cls.tier) cls = { ...cls, tier: up, type: cls.type === 'quick' ? 'chat' : cls.type, escalatedFrom: cls.tier };
        }
    }

    const claudeEffortOverride = resolveClaudeEffortOverride(text);
    if (claudeEffortOverride) overrides.claudeEffort = claudeEffortOverride;
    let baseCandidates = await buildCandidates(cls, { hasImages, sessionAccount, modeOverride: overrides.mode || null });
    let ladder = null;
    if (cfg.economyMode === 'smart-ladder' && source === 'chat') {
        ({ candidates: baseCandidates, ladder } = applySmartLadder(cls, baseCandidates));
    }
    const fullCandidates = applyClaudeEffort(baseCandidates, claudeEffortOverride);
    const teamPlan = planTeamPipeline(cls, fullCandidates, overrides, source);

    // เดี่ยว + ตรวจ: งานโค้ดระดับสูงที่ไม่แตกทีม → ผู้ลงมือคนเดียว (เริ่มต่ำกว่าระดับงาน 1 ขั้น) + ผู้ตรวจ 1 รอบ + แก้ 1 รอบด้วยระดับเต็ม
    let candidates = fullCandidates;
    const reviewPlan = teamPlan.enabled ? { enabled: false } : await planSoloReview(cls, fullCandidates, overrides, source, { hasImages, sessionAccount, claudeEffortOverride });
    if (reviewPlan.enabled && reviewPlan.executorCandidates && reviewPlan.executorCandidates.length) {
        candidates = reviewPlan.executorCandidates;
    }
    const chosen = candidates[0] || null;
    const subagents = teamPlan.enabled ? null : planSubagents(cls, chosen);
    if (!teamPlan.enabled) notePick(chosen);
    const decision = {
        ok: candidates.length > 0,
        routeKey: `${cls.type}:${cls.tier}`,
        classification: cls,
        overrides,
        candidates,
        chosen,
        subagents,
        teamPlan,
        reviewPlan: reviewPlan.enabled ? { ...reviewPlan, executorCandidates: undefined } : { enabled: false, reason: reviewPlan.reason },
        ...(ladder ? { ladder } : {}),
        promptSnippet: text.slice(0, 120),
        tookMs: Date.now() - startedAt
    };
    // จำงานนี้ไว้เป็น prior ของข้อความถัดไปในห้องเดียวกัน (ใช้ความยากสุดท้ายหลังแท็ก/เกณฑ์ขั้นต่ำ)
    if (sessionId && cls.type !== 'quick') est.noteRouted(sessionId, cls);
    logDecision({ source, prompt, decision, extra: sessionId ? { sessionId } : {} });
    return decision;
}

/** คำสั่งแนบหน้าพรอมต์ของผู้สมัครตัวนี้ (ไม่ถูกบันทึกลงประวัติแชท) */
function directiveFor(decision, candidate) {
    if (!decision || !decision.subagents || !candidate || candidate.paid) return '';
    const plan = candidate === decision.chosen
        ? decision.subagents
        : planSubagents(decision.classification, candidate);
    return buildSubagentDirective(plan);
}

function formatBudget(c) {
    if (c.paid) return `มีค่าใช้จ่าย · ยอด $${c.balance}`;
    const b = c.budget || {};
    const ws = (b.windows || []).map((w) => `${w.name === 'weekly' ? 'wk' : '5h'} ${w.remainingPct}%${w.hoursLeft !== null && w.hoursLeft !== undefined ? ` รีเซ็ตอีก ${w.hoursLeft >= 24 ? (w.hoursLeft / 24).toFixed(1) + ' วัน' : w.hoursLeft + ' ชม.'}` : ''}`);
    const head = ws.length ? ws.join(' · ') : `เหลือ ${c.remainingPct}%`;
    return `${head} · ${BUDGET_TH[b.mode] || BUDGET_TH.normal}`;
}

function formatBanner(decision, chosen, note = '') {
    const c = chosen || decision.chosen;
    if (!c) return '';
    const cls = decision.classification || {};
    const prefix = note ? `↪️ ${note} → ` : '🧠 Auto → ';
    const plan = c === decision.chosen ? decision.subagents : planSubagents(cls, c);
    const team = !plan ? '' : (plan.native
        ? ' · 🤝 Orchestrator วางแผน+แตกทีมเอง'
        : ` · 🤝 แตก subagent ≤${plan.count} ตัว${plan.engine === 'agy' ? ` (${plan.model})` : ''}`);
    const tags = [];
    if (decision.overrides && decision.overrides.tier) tags.push(`#${TIER_TH[decision.overrides.tier]}`);
    if (decision.overrides && decision.overrides.mode) tags.push({ surge: '#เต็มที่', boost: '#ฟุ่มเฟือย', conserve: '#ประหยัด', critical: '#ประหยัดสุด' }[decision.overrides.mode] || '');
    if (decision.overrides && decision.overrides.claudeEffort) tags.push(`#effort-${decision.overrides.claudeEffort}`);
    if (decision.overrides && decision.overrides.escalated) tags.push(`⤴️ ยกระดับ +${decision.overrides.escalated} (งานก่อนหน้ายังไม่ผ่าน)`);
    if (decision.ladder) tags.push(`🎯 Ladder ${decision.ladder.label} · ${decision.ladder.reason}`);
    if (decision.reviewPlan && decision.reviewPlan.enabled) {
        const rv = decision.reviewPlan.reviewers && decision.reviewPlan.reviewers[0];
        tags.push(`🔍 เดี่ยว+ตรวจ${rv ? ` (ผู้ตรวจ ${rv.label})` : ''}`);
    }
    const why = cls.reason ? `: ${cls.reason}` : '';
    const hm = est.formatMinutes(cls.humanMinutes);
    const diff = `ยาก ${cls.complexity}/100${hm ? ` (≈${hm})` : ''}${cls.continuation && (cls.continuation.inherited || cls.continuation.applied) ? ' ↩ต่อเนื่อง' : ''}`;
    return `> ${prefix}**${c.label}** · ${c.accountLabel} (${formatBudget(c)}) — ${cls.type} · ${diff} · ระดับ ${TIER_TH[cls.tier] || cls.tier}${team}${tags.length ? ' · ' + tags.join(' ') : ''}${why}\n\n`;
}

function isRetryableFailure(errorText, outputText, stderrText = '') {
    const out = String(outputText || '').trim();
    const err = String(errorText || '');
    const stderr = String(stderrText || '');
    if (out.length > 400) return false;
    return RETRYABLE_ERR_RE.test(err) || RETRYABLE_ERR_RE.test(out) || RETRYABLE_ERR_RE.test(stderr) || (!out && !!(err || stderr));
}

function isQuotaOrLimitError(errorText, outputText = '', stderrText = '') {
    const err = String(errorText || '');
    const stderr = String(stderrText || '');
    const outTail = String(outputText || '').slice(-1500);
    return QUOTA_OR_LIMIT_RE.test(err) || QUOTA_OR_LIMIT_RE.test(stderr) || QUOTA_OR_LIMIT_RE.test(outTail);
}

/**
 * Pick ranked healthy alternative models for manual/auto handoff when a model stops mid-task.
 */
async function pickAlternativeCandidates({
    prompt = '',
    hasImages = false,
    excludeEngine = null,
    excludeModel = null,
    excludeAccount = null,
    sessionId = null,
    history = []
} = {}) {
    let cls;
    try {
        cls = await classifyTask(String(prompt || ''), { history, sessionId, hasImages });
    } catch (_) {
        cls = { type: CODE_HINT_RE.test(String(prompt || '')) ? 'code' : 'chat', complexity: 60, level: 2, tier: 'high' };
    }
    const candidates = applyClaudeEffort(await buildCandidates(cls, { hasImages }), resolveClaudeEffortOverride(String(prompt || '')));
    const exEng = excludeEngine || (excludeModel ? engineOf(excludeModel) : null);
    const exGroup = (exEng === 'agy' && excludeModel && excludeAccount)
        ? `agy@${excludeAccount}:${agyPoolId(excludeModel)}`
        : null;

    const filtered = candidates.filter((c) => {
        if (exEng === 'claude-code' && c.engine === 'claude-code') return false;
        if (exEng === 'deepseek' && c.engine === 'deepseek') return false;
        if (exEng === 'gemini-web' && c.engine === 'gemini-web') {
            const normExAcc = String(excludeAccount || '').replace(/^gemini-web-/, '');
            if (!normExAcc || c.account === normExAcc) return false;
        }
        if (exGroup && c.engine === 'agy' && `agy@${c.account}:${agyPoolId(c.model)}` === exGroup) return false;
        if (excludeModel && c.model === excludeModel && (!excludeAccount || c.account === excludeAccount)) return false;
        return true;
    });

    return {
        ok: filtered.length > 0,
        classification: cls,
        candidates: filtered.map((c) => ({
            model: c.model,
            engine: c.engine,
            account: c.account,
            accountLabel: c.accountLabel,
            label: c.label,
            remainingPct: c.remainingPct ?? null,
            budget: c.budget || null,
            paid: Boolean(c.paid),
            balance: c.balance ?? null,
            budgetText: formatBudget(c)
        }))
    };
}

function formatTeamBanner(decision, { architect, workersLabel, reviewer } = {}) {
    const cls = (decision && decision.classification) || {};
    const tp = (decision && decision.teamPlan) || {};
    const arch = architect || (tp.architects && tp.architects[0]) || decision.chosen;
    const rev = reviewer || (tp.reviewers && tp.reviewers[0]) || arch;
    const archTxt = arch ? `**${arch.label}** (${arch.accountLabel})` : 'Claude Opus';
    const revTxt = rev ? `**${rev.label}** (${rev.accountLabel})` : archTxt;
    const workTxt = workersLabel || 'Gemini Neon / Hydrogen / Flash (G1+G2)';
    const tags = [];
    if (decision && decision.overrides) {
        if (decision.overrides.tier) tags.push(`#${TIER_TH[decision.overrides.tier]}`);
        if (decision.overrides.mode) tags.push({ surge: '#เต็มที่', boost: '#ฟุ่มเฟือย', conserve: '#ประหยัด', critical: '#ประหยัดสุด' }[decision.overrides.mode] || '');
        if (decision.overrides.claudeEffort) tags.push(`#effort-${decision.overrides.claudeEffort}`);
        if (decision.overrides.team) tags.push('#ทีมข้ามค่าย');
    }
    const why = cls.reason ? `: ${cls.reason}` : '';
    return `> 🧠 Auto [Cross-Team] → 🏗️ วางแผน: ${archTxt} · ⚡ ทำ: **${workTxt}** · 🔍 ตรวจ: ${revTxt} — ${cls.type || 'code'} · ยาก ${cls.complexity || 75}/100 · ระดับ ${TIER_TH[cls.tier] || cls.tier || 'สูง'}${tags.filter(Boolean).length ? ' · ' + tags.filter(Boolean).join(' ') : ''}${why}\n\n`;
}

function logDecision({ source, prompt, decision, event = 'route', extra = {} }) {
    const tp = decision && decision.teamPlan;
    const entry = {
        ts: new Date().toISOString(),
        event,
        source,
        prompt: String(prompt || '').slice(0, 200),
        routeKey: decision && decision.routeKey,
        classification: decision && decision.classification,
        chosen: decision && decision.chosen ? { model: decision.chosen.model, account: decision.chosen.account, remainingPct: decision.chosen.remainingPct, budget: decision.chosen.budget && decision.chosen.budget.mode, score: decision.chosen.score } : null,
        candidates: decision && Array.isArray(decision.candidates) ? decision.candidates.slice(0, 8).map((c) => `${c.model}@${c.account}${c.score !== undefined ? '=' + c.score : ''}`) : undefined,
        subagents: decision && decision.subagents ? decision.subagents : undefined,
        teamPlan: tp && tp.enabled ? { enabled: true, reason: tp.reason, estCostPct: tp.estCostPct, architect: tp.architects[0] && `${tp.architects[0].model}@${tp.architects[0].account}`, reviewer: tp.reviewers[0] && `${tp.reviewers[0].model}@${tp.reviewers[0].account}` } : (tp && tp.reason ? { enabled: false, reason: tp.reason } : undefined),
        reviewPlan: decision && decision.reviewPlan && decision.reviewPlan.enabled
            ? { enabled: true, executorTier: decision.reviewPlan.executorTier, tier: decision.reviewPlan.tier, reviewer: decision.reviewPlan.reviewers[0] && `${decision.reviewPlan.reviewers[0].model}@${decision.reviewPlan.reviewers[0].account}`, rework: decision.reviewPlan.reworkCandidates[0] && decision.reviewPlan.reworkCandidates[0].model }
            : undefined,
        overrides: decision && decision.overrides && Object.keys(decision.overrides).length ? decision.overrides : undefined,
        tookMs: decision && decision.tookMs,
        ...extra
    };
    fsp.appendFile(LOG_FILE, JSON.stringify(entry) + '\n').catch(() => {});
}

async function readLog(limit = 100) {
    try {
        const raw = await fsp.readFile(LOG_FILE, 'utf8');
        return raw.trim().split('\n').slice(-limit).map((l) => {
            try { return JSON.parse(l); } catch (_) { return null; }
        }).filter(Boolean).reverse();
    } catch (_) {
        return [];
    }
}

// ── ④ วงจรป้อนกลับ: บันทึกผลจริงเทียบกับที่ทำนาย ───────────────────────────────────────
/**
 * เรียกตอนงานจบ (gemini-manager.finish)
 * @param {object} o  { sessionId, decision, steps, durationMs, ok, aborted, model, account, team }
 */
function noteOutcome({ sessionId = null, decision = null, steps = 0, durationMs = 0, ok = true, aborted = false, model = null, account = null, team = false, mode = null, review = null } = {}) {
    if (!decision || !decision.classification) return null;
    const cls = decision.classification;
    // ไม่นับงานที่ถูกยกเลิก/พังทันที (ไม่ได้ทำงานจริง) เป็นความยากที่สังเกตได้
    const meaningful = !aborted && (steps > 0 || durationMs >= 15000);
    const obs = meaningful ? est.observedComplexity(steps, durationMs) : null;
    if (sessionId && meaningful) est.noteObserved(sessionId, { steps, durationMs });
    const entry = {
        ts: new Date().toISOString(),
        sessionId,
        source: 'chat',
        prompt: String(decision.promptSnippet || '').slice(0, 120),
        predicted: {
            type: cls.type, tier: cls.tier, complexity: cls.complexity, risk: cls.risk,
            humanMinutes: cls.humanMinutes || null, llm: cls.llmComplexity === undefined ? null : cls.llmComplexity,
            heuristic: cls.heuristic ? cls.heuristic.score : null, continuation: Boolean(cls.continuation && (cls.continuation.inherited || cls.continuation.applied)),
            classifier: cls.source
        },
        observed: { steps, durationMs, complexity: obs, counted: meaningful },
        ok: Boolean(ok), aborted: Boolean(aborted), team: Boolean(team), model, account,
        mode: mode || (team ? 'team' : 'single'),
        review: review || undefined
    };
    fsp.appendFile(OUTCOMES_FILE, JSON.stringify(entry) + '\n').catch(() => {});
    if (sessionId) quality.noteLastOutcome(sessionId, entry);
    return entry;
}

/** สรุปความแม่นของการทำนาย: ต่อระดับที่ทำนาย → ค่าที่สังเกตได้จริง (ใช้ปรับเกณฑ์ด้วยมือ ไม่ปรับอัตโนมัติ) */
async function calibrationReport(limit = 2000) {
    let rows = [];
    try {
        const raw = await fsp.readFile(OUTCOMES_FILE, 'utf8');
        rows = raw.trim().split('\n').slice(-limit).map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
    } catch (_) {}
    const counted = rows.filter((r) => r.observed && r.observed.counted && r.observed.complexity !== null);
    const median = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); const m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : Math.round((b[m - 1] + b[m]) / 2); };
    const mean = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
    const byTier = {};
    for (const tier of ['low', 'medium', 'high', 'xhigh']) {
        const g = counted.filter((r) => r.predicted.tier === tier);
        byTier[tier] = {
            n: g.length,
            medianSteps: median(g.map((r) => r.observed.steps)),
            medianMinutes: g.length ? Number((median(g.map((r) => r.observed.durationMs)) / 60000).toFixed(1)) : null,
            meanObservedComplexity: mean(g.map((r) => r.observed.complexity)),
            meanPredictedComplexity: mean(g.map((r) => r.predicted.complexity))
        };
    }
    const under = counted.filter((r) => r.observed.complexity >= 70 && r.predicted.complexity < 50);
    const over = counted.filter((r) => r.observed.complexity <= 30 && r.predicted.complexity >= 70);
    const bySource = {};
    for (const r of counted) {
        const k = r.predicted.classifier || 'unknown';
        (bySource[k] = bySource[k] || []).push(r.observed.complexity - r.predicted.complexity);
    }
    return {
        ok: true,
        outcomes: rows.length,
        counted: counted.length,
        byTier,
        underEstimated: { n: under.length, rate: counted.length ? Number((under.length / counted.length).toFixed(3)) : null, examples: under.slice(-5).map((r) => ({ prompt: r.prompt, predicted: r.predicted.complexity, observed: r.observed.complexity })) },
        overEstimated: { n: over.length, rate: counted.length ? Number((over.length / counted.length).toFixed(3)) : null, examples: over.slice(-5).map((r) => ({ prompt: r.prompt, predicted: r.predicted.complexity, observed: r.observed.complexity })) },
        meanErrorBySource: Object.fromEntries(Object.entries(bySource).map(([k, v]) => [k, { n: v.length, meanObservedMinusPredicted: mean(v) }])),
        note: 'observed complexity ประมาณจากจำนวนขั้นตอน+เวลา (ไม่ใช่ความยากจริง) — ใช้เป็นแนวโน้ม ต้องมีตัวอย่างหลักสิบขึ้นไปจึงน่าเชื่อถือ'
    };
}

/**
 * ข้อมูล metadata แบบไดนามิกสำหรับหน้า Settings ของสมองกลาง
 */
function getRouterUiMeta() {
    const fams = activeFamilies();
    const accounts = listAgyAccounts().map(({ id, label, email, ready, profile }) => ({ id, label, email, ready, profile }));
    const workerModels = fams
        .filter((f) => f.engine === 'agy' && !f.requires && f.id.startsWith('gemini-'))
        .map((f) => {
            const id = f.id.replace(/^gemini-/, '');
            const cost = Number(familyCost(f).toFixed(2));
            return { id, familyId: f.id, label: f.label, cost };
        });
    const effortLabels = {
        auto: '🧠 อัตโนมัติ (สมองกลางเลือกตามระดับงาน)',
        low: 'Low · เร็ว/ประหยัด',
        medium: 'Medium · สมดุล',
        high: 'High · คิดลึก',
        xhigh: 'XHigh · คิดลึกมาก',
        max: 'Max · สูงสุด (กินโควตาสุด)'
    };
    const claudeEfforts = ['auto', ...CLAUDE_CODE_EFFORTS].map((id) => ({ id, label: effortLabels[id] || id }));
    const econDescriptions = {
        economy: '🍃 ประหยัดเข้ม (เน้นโมเดลต้นทุนต่ำ)',
        balanced: '⚖️ สมดุล (แนะนำ — ใช้ของแพงเฉพาะงานยากจริง)',
        performance: '🚀 เน้นความฉลาด (พร้อมใช้รุ่นท็อปเร็วขึ้น)',
        'smart-ladder': '🎯 Smart Ladder (ไต่ระดับตามความยาก · สลับค่ายตาม Weekly → 5 ชม.)'
    };
    const economyModes = Object.keys(ECONOMY_PROFILES).map((id) => ({ id, label: econDescriptions[id] || id }));
    const dynamicDefaultWorker = getDynamicDefaultWorkerKey(fams);
    const defaultWorker = workerModels.some((w) => w.id === dynamicDefaultWorker)
        ? dynamicDefaultWorker
        : (workerModels[0] ? workerModels[0].id : 'helium');
    const perfWorker = workerModels.some((w) => w.id === 'neon') ? 'neon' : defaultWorker;
    const presets = {
        economy: { ...DEFAULT_CONFIG, crossTeamMinComplexity: 90, crossTeamMaxWorkers: 2, crossTeamWorkerDefaultModel: defaultWorker, crossTeamMinSubtasks: 3, soloReviewMinComplexity: 70, executorStepDown: true, crossTeamAllowNeonWorkers: false, crossTeamMinWorkerQuotaPct: 25, fiveHourConservePct: 20, fiveHourCriticalPct: 10, economyMode: 'economy', continuationMaxComplexity: 65, burnAlertDropPct: 25 },
        balanced: { ...DEFAULT_CONFIG, crossTeamWorkerDefaultModel: defaultWorker },
        // Smart Ladder (Dynamic Roles): 1–29 Web/Workhorse|Sonnet · 30–64 ม้างาน+Flagship ตรวจ · 65–84 Flagship +ตรวจไขว้ · 85+ ทีม (≥3 ส่วน) หรือเดี่ยว+ตรวจไขว้ xhigh
        'smart-ladder': { ...DEFAULT_CONFIG, crossTeamMinComplexity: 85, crossTeamMaxWorkers: 3, crossTeamWorkerDefaultModel: defaultWorker, crossTeamMinSubtasks: 3, soloReviewEnabled: true, soloReviewMinComplexity: 40, executorStepDown: false, crossTeamAllowNeonWorkers: false, crossTeamMinWorkerQuotaPct: 20, geminiUseWeeklyLimit: true, geminiWeeklySoftGate: true, fiveHourConservePct: 15, fiveHourCriticalPct: 8, economyMode: 'smart-ladder', continuationMaxComplexity: 74, geminiWebAutoEnabled: true },
        performance: { ...DEFAULT_CONFIG, crossTeamMinComplexity: 75, crossTeamMaxWorkers: 4, crossTeamWorkerDefaultModel: perfWorker, crossTeamMinSubtasks: 2, soloReviewMinComplexity: 60, executorStepDown: false, crossTeamAllowNeonWorkers: true, crossTeamMinWorkerQuotaPct: 10, geminiWeeklySoftGate: false, fiveHourConservePct: 12, fiveHourCriticalPct: 5, economyMode: 'performance', continuationMaxComplexity: 85, burnAlertDropPct: 40 }
    };
    return {
        accounts,
        workerModels,
        claudeEfforts,
        economyModes,
        presets,
        dynamicRoles: resolveDynamicRoles(fams),
        classifierModel: getClassifierModel(),
        activeFamilies: fams.map((f) => ({ id: f.id, engine: f.engine, label: f.label, cost: Number(familyCost(f).toFixed(2)), q: f.q || null, requires: f.requires || null }))
    };
}

module.exports = {
    AUTO_MODEL_ID,
    TASK_PROFILES,
    taskCandidates,
    premiumFamilies,
    resolveDynamicRoles,
    getBestWorkhorseModel,
    getClassifierModel,
    getDynamicDefaultWorkerKey,
    sortByRealCost,
    runTaskText,
    runTaskJson,
    extractFirstJsonObject,
    planSoloReview,
    applySmartLadder,
    ladderBand,
    ladderReviewers,
    LADDER_BANDS,
    isTeamShaped,
    quality,
    recordFeedback: (opts) => quality.recordQuality({ ...(opts || {}), source: 'explicit' }),
    qualityReport: () => ({ stats: quality.qualityStats(), cost: quality.auditCostMedians(), estCostPct: { team: quality.estimateCostPct('team', { teamRefPct: getConfig().teamEstCostPct }), orchestrator: quality.estimateCostPct('orchestrator', { teamRefPct: getConfig().teamEstCostPct }), review: quality.estimateCostPct('review', { teamRefPct: getConfig().teamEstCostPct }), single: quality.estimateCostPct('single', { teamRefPct: getConfig().teamEstCostPct }) } }),
    CLAUDE_CODE_EFFORTS,
    parseClaudeCodeModel,
    applyClaudeEffort,
    get CROSS_TEAM_MIN_COMPLEXITY() { return getConfig().crossTeamMinComplexity; },
    DEFAULT_CONFIG,
    getConfig,
    updateConfig,
    resetConfig,
    sanitizeConfig,
    get ROUTES() { return getRoutes(); },
    getRoutes,
    activeFamilies,
    modelUsable,
    MODEL_FAMILIES,
    DEEPSEEK_MODELS,
    GEMINI_WEB_FAMILIES,
    geminiWebAccountBudget,
    isGeminiWebEligibleTask,
    modelRegistry: registry,
    routeTask,
    classifyTask,
    isShortcutText,
    buildCandidates,
    buildWorkerCandidates,
    normalizeWorkerFamily,
    planTeamPipeline,
    pickCrossRoleQueue,
    notePick,
    agyPoolId,
    agyRemainingPct,
    formatBanner,
    formatTeamBanner,
    directiveFor,
    TIER_TH,
    QUOTA_OR_LIMIT_RE,
    isRetryableFailure,
    isQuotaOrLimitError,
    pickAlternativeCandidates,
    isBinaryCrash,
    summarizeCrashError,
    healBinaryCache,
    failureGroup,
    assessBudget,
    agyPoolBudget,
    AGY_BIN,
    logDecision,
    noteOutcome,
    calibrationReport,
    readLog,
    listAgyAccounts,
    getAgyAccount,
    getAgyAccountExact,
    agyTokenFile,
    agyBrainDir,
    setQuotaProvider,
    setProviderQuotaProvider,
    hasQuotaProvider,
    getFreshAccountQuota,
    recordQuotaSnapshot,
    getBurnRateStatus,
    setTelegramNotifier,
    recordFailure,
    isInCooldown,
    clearCooldowns,
    getCooldowns,
    modelLabel,
    getRouterUiMeta
};
