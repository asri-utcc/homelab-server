'use strict';

/**
 * weight-coach-manager.js
 * -----------------------------------------------------------------------------
 * Weight Coach — โปรแกรมลดน้ำหนักส่วนตัวของนายท่าน (หน้า /weight)
 *
 *   - Targets: BMR (Mifflin-St Jeor) × activity − deficit → แคลอรี่/โปรตีน/ไขมัน/คาร์บ/น้ำ ต่อวัน
 *     ไม่บวกแคลอรี่ที่นาฬิกาเผาผลาญคืน (นาฬิกาประเมินเกินบ่อย) — ใช้ Adaptive TDEE แทน:
 *     หลังมีข้อมูล ≥ 14 วัน คำนวณ TDEE จริงจากเส้นแนวโน้มน้ำหนัก (EWMA) + แคลอรี่ที่บันทึก
 *   - Meal log: ถ่ายรูป → Gemini Vision ประเมินรายการอาหาร/กรัม/แคล/โปรตีน (รู้จักอาหารไทย),
 *     พิมพ์ข้อความ ("ข้าวมันไก่ 1 จาน") หรือกดซ้ำมื้อที่กินบ่อย
 *   - Weight log + trend + projected goal date; น้ำหนักจาก Health Connect (เครื่องชั่ง) เข้ามาเองอัตโนมัติ
 *   - Exercise: เป้าก้าวเดินที่ค่อยๆ เพิ่มจากค่าเฉลี่ยจริง + โปรแกรมเวทที่บ้าน 12 สัปดาห์ (ข้อเข่าปลอดภัย)
 *   - Coach: แต้ม/สตรีค/เหรียญ milestone + แจ้งเตือนชั่งน้ำหนัก/บันทึกมื้อ/เดิน/ออกกำลังกาย/สรุปเย็น/รายงานสัปดาห์
 *
 * Storage: ~/.gemini/personal-vault.db (ตาราง wl_*) + รูปอาหารที่ ~/.gemini/weight-coach/meals/
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const personalDb = require('./personal-db-manager');

const GEMINI_DIR = process.env.HOMELAB_DATA_DIR
    || (fs.existsSync('/home/dev/.gemini') ? '/home/dev/.gemini' : path.join(require('os').homedir(), '.gemini'));
const PHOTO_DIR = path.join(GEMINI_DIR, 'weight-coach', 'meals');
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const VISION_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.1-flash-lite'];
const KCAL_PER_KG = 7700;
const TZ_OFFSET_MS = 7 * 3600000; // Asia/Bangkok, no DST

const MEAL_TYPES = {
    breakfast: { th: 'มื้อเช้า', icon: '🌅' },
    lunch: { th: 'มื้อกลางวัน', icon: '☀️' },
    dinner: { th: 'มื้อเย็น', icon: '🌙' },
    snack: { th: 'ของว่าง', icon: '🍪' },
    drink: { th: 'เครื่องดื่ม', icon: '🥤' },
};

const ACTIVITY_LEVELS = {
    sedentary: { factor: 1.2, th: 'นั่งทำงานเป็นหลัก (< 5,000 ก้าว)' },
    light: { factor: 1.375, th: 'เดินบ้าง (5,000–9,000 ก้าว)' },
    moderate: { factor: 1.55, th: 'ขยับมาก / ออกกำลัง 3–5 วัน' },
    active: { factor: 1.725, th: 'ใช้แรงทุกวัน' },
};

const PACES = {
    gentle: { deficit: 500, th: 'สบายๆ (~0.5 กก./สัปดาห์)' },
    standard: { deficit: 750, th: 'มาตรฐาน (~0.7 กก./สัปดาห์)' },
    fast: { deficit: 1000, th: 'เร่ง (~0.9 กก./สัปดาห์)' },
    custom: { deficit: 650, th: 'กำหนดขาดดุลเอง (Custom kcal/วัน)' },
};

const DEFAULT_SETTINGS = {
    sex: 'male',
    age: null,
    heightCm: 172,
    startWeightKg: 104,
    startDate: '',
    goalWeightKg: 80,
    activity: 'light',
    pace: 'standard',
    customDeficitKcal: 650,
    proteinPerKgGoal: 1.6,
    fatPct: 28, // % ของแคลอรีรวม (15–45%)
    fiberGoalG: 30,
    minKcal: 1500,
    manualKcalTarget: null,
    waterGoalMode: 'auto', // 'auto' (น้ำหนัก × waterMlPerKg) | 'fixed' (waterGoalMl)
    waterGoalMl: 3000,
    waterMlPerKg: 33,
    stepGoalMode: 'auto', // auto = ค่าเฉลี่ยจริง + stepAutoIncrement/สัปดาห์ จนถึง stepGoalMax
    stepGoal: 9000,
    stepGoalMax: 11000,
    stepAutoIncrement: 500,
    strengthPhaseOverride: 'auto', // 'auto' | 1 | 2 | 3
    workoutRestSec: 60,
    workoutDays: [1, 3, 5], // 0=อาทิตย์ … 6=เสาร์
    workoutTime: '18:00',
    fastingDays: [], // วันถือศีลอด/IF เช่น [1,4] = จันทร์/พฤหัส
    iftarTime: '17:40', // เวลาเตือนก่อนละศีลอด
    remindersEnabled: true,
    reminders: {
        weighIn: '07:00',
        mealNudge: '13:30',
        dinnerNudge: '20:00',
        stepsNudge: '17:30',
        eveningSummary: '21:00',
        weeklyReport: '20:00', // อาทิตย์
        water: true,
        waterTimes: ['11:00', '15:00'],
    },
    voiceReminders: false, // true = ให้มือถืออ่านแจ้งเตือนออกเสียง
};

// ── โปรแกรมเวทที่บ้าน 12 สัปดาห์ (ใช้แค่เก้าอี้/ผนัง/ขวดน้ำ/เป้ใส่ของ, ถนอมข้อเข่าสำหรับน้ำหนักเยอะ) ──
const STRENGTH_PHASES = [
    {
        weeks: [1, 4], name: 'Phase 1 — วางฐาน', sets: 2, rest: '60 วิ', note: 'เน้นท่าถูก ไม่ต้องหนัก เหลือแรงอีก 3 ครั้งก่อนหมดแรง',
        exercises: [
            { name: 'ลุก-นั่งเก้าอี้ (Chair squat)', reps: '10', tip: 'ลงช้า 3 วิ หลังตรง เข่าชี้ตามปลายเท้า' },
            { name: 'วิดพื้นกับผนัง (Wall push-up)', reps: '10', tip: 'ลำตัวตรงเป็นแผ่นไม้' },
            { name: 'ยกสะโพก (Glute bridge)', reps: '12', tip: 'บีบก้นค้าง 2 วิด้านบน' },
            { name: 'ดึงเป้/ขวดน้ำ (Bent-over row)', reps: '10/ข้าง', tip: 'มือหนึ่งยันโต๊ะ ดึงศอกไปหลัง' },
            { name: 'Dead bug', reps: '8/ข้าง', tip: 'หลังล่างแนบพื้นตลอด' },
            { name: 'ถือของเดิน (Farmer carry)', reps: '40 ก้าว', tip: 'ถือถุงน้ำ/ขวดน้ำ 2 ข้าง ยืดอก' },
        ],
    },
    {
        weeks: [5, 8], name: 'Phase 2 — เพิ่มปริมาณ', sets: 3, rest: '60–75 วิ', note: 'ทำได้ครบทุกเซ็ตแล้วค่อยเพิ่ม 2 ครั้ง/ท่า',
        exercises: [
            { name: 'ลุก-นั่งเก้าอี้ ถือขวดน้ำ (Goblet chair squat)', reps: '12', tip: 'ถือขวด 1.5 ลิตรไว้ที่อก' },
            { name: 'วิดพื้นกับโต๊ะ (Incline push-up)', reps: '10', tip: 'ยิ่งมือต่ำยิ่งหนัก' },
            { name: 'ยกสะโพกขาเดียว (Single-leg bridge)', reps: '10/ข้าง', tip: 'สะโพกไม่บิด' },
            { name: 'ดึงเป้ใส่ของ (Backpack row)', reps: '12', tip: 'ใส่น้ำ/หนังสือ 5–8 กก.' },
            { name: 'ก้าวขึ้นขั้นบันได (Step-up)', reps: '10/ข้าง', tip: 'จับราวได้ ใช้ขั้นเตี้ย' },
            { name: 'แพลงก์กับโต๊ะ (Incline plank)', reps: '30 วิ', tip: 'หายใจปกติ' },
        ],
    },
    {
        weeks: [9, 12], name: 'Phase 3 — ความแข็งแรง', sets: 3, rest: '75–90 วิ', note: 'เพิ่มน้ำหนักเป้ทีละ 1–2 กก. ต่อสัปดาห์',
        exercises: [
            { name: 'สควอทเป้ (Backpack squat) ลงต่ำกว่าเก้าอี้', reps: '10', tip: 'แตะเก้าอี้แล้วขึ้น' },
            { name: 'วิดพื้นเข่า/พื้นจริง', reps: '8–12', tip: 'เลือกระดับที่ทำได้ครบ' },
            { name: 'Romanian deadlift ถือเป้', reps: '10', tip: 'ดันก้นไปหลัง หลังตรง' },
            { name: 'ดึงเป้ 1 แขน', reps: '12/ข้าง', tip: 'ค้างบน 1 วิ' },
            { name: 'ก้าวถอยหลัง (Reverse lunge) จับเก้าอี้', reps: '8/ข้าง', tip: 'ถนอมเข่ากว่าก้าวไปหน้า' },
            { name: 'แพลงก์พื้น / Side plank', reps: '30–40 วิ', tip: 'ข้างละ 20 วิ สำหรับ side plank' },
        ],
    },
];

const COACH_TIPS = [
    'กินโปรตีนก่อนข้าวในทุกมื้อ — อิ่มนานขึ้น และช่วยรักษากล้ามเนื้อระหว่างลดน้ำหนัก',
    'ขอ "ข้าวครึ่งเดียว" เวลาสั่งข้าวราดแกง ช่วยลดได้ราว 150 kcal ต่อมื้อโดยแทบไม่รู้สึก',
    'ชาเย็น/กาแฟเย็นหวานหนึ่งแก้ว ≈ 250–350 kcal เท่ากับข้าวหนึ่งจาน เปลี่ยนเป็นหวานน้อยหรือไม่หวาน',
    'เดิน 10–15 นาทีหลังมื้อเย็นช่วยลดน้ำตาลในเลือดหลังอาหารได้ชัดเจน',
    'ชั่งน้ำหนักทุกเช้าหลังเข้าห้องน้ำ ดูเส้นแนวโน้ม ไม่ต้องตกใจกับตัวเลขรายวันที่ขึ้นลงจากน้ำ',
    'หลังหยุดยาลดน้ำหนัก ความหิวจะกลับมา — โปรตีน ผัก และน้ำเปล่า คือกำแพงกั้นน้ำหนักเด้งกลับ',
    'นอนน้อยกว่า 6 ชม. ทำให้หิวและอยากของหวานขึ้น เป้านอน 7 ชม.ขึ้นไปช่วยลดน้ำหนักทางอ้อม',
    'ของทอดเปลี่ยนเป็นต้ม/นึ่ง/ย่าง ตัดน้ำมันไปได้ 100–200 kcal ต่อจาน',
    'ถ่ายรูปก่อนกินทุกครั้ง แม้จะเกินเป้าก็บันทึก — คนที่บันทึกสม่ำเสมอลดน้ำหนักได้มากกว่าเกือบเท่าตัว',
    'ดื่มน้ำ 1 แก้วก่อนมื้ออาหาร ช่วยให้กินน้อยลงโดยไม่ต้องฝืน',
    'ฝึกเวท 2–3 ครั้ง/สัปดาห์ ช่วยให้น้ำหนักที่ลดเป็นไขมัน ไม่ใช่กล้ามเนื้อ',
    'ทุเรียน 1 พู ≈ 150–200 kcal, ข้าวเหนียวมะม่วง 1 จาน ≈ 450 kcal — ของหวานผลไม้ไทยกินได้ แต่นับด้วย',
    'ถ้าวันนี้เกินเป้า ไม่ต้องอดพรุ่งนี้ชดเชย กลับมาที่เป้าปกติ ความสม่ำเสมอชนะความเข้มงวด',
    'เก็บขนม/ของกินเล่นให้พ้นสายตา สิ่งที่มองเห็นคือสิ่งที่ถูกกิน',
];

// ── Date helpers (Asia/Bangkok) ──────────────────────────────────────────────
function bkkDate(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).toISOString().slice(0, 10);
}
function bkkHm(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).toISOString().slice(11, 16);
}
function bkkDow(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).getUTCDay();
}
function dayStartTs(date) {
    return Date.parse(`${date}T00:00:00Z`) - TZ_OFFSET_MS;
}
function addDays(date, n) {
    return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}
function daysBetween(a, b) {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}
const round = (v, d = 0) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10 ** d) / 10 ** d);
const num = (v, def = null) => (v === '' || v == null || !Number.isFinite(Number(v)) ? def : Number(v));

// ── DB ────────────────────────────────────────────────────────────────────────
let schemaReady = false;
function db() {
    const d = personalDb.ensureDb();
    if (!schemaReady) {
        d.exec(`
            CREATE TABLE IF NOT EXISTS wl_weights (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                date TEXT NOT NULL,
                kg REAL NOT NULL,
                waist_cm REAL DEFAULT NULL,
                source TEXT NOT NULL DEFAULT 'manual',
                note TEXT DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_wl_weights_date ON wl_weights(date);
            CREATE TABLE IF NOT EXISTS wl_meals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                date TEXT NOT NULL,
                meal_type TEXT NOT NULL DEFAULT 'snack',
                title TEXT NOT NULL DEFAULT '',
                items_json TEXT NOT NULL DEFAULT '[]',
                kcal REAL NOT NULL DEFAULT 0,
                protein_g REAL NOT NULL DEFAULT 0,
                carb_g REAL NOT NULL DEFAULT 0,
                fat_g REAL NOT NULL DEFAULT 0,
                fiber_g REAL NOT NULL DEFAULT 0,
                photo TEXT DEFAULT '',
                source TEXT NOT NULL DEFAULT 'manual',
                ai_model TEXT DEFAULT '',
                confidence REAL DEFAULT NULL,
                note TEXT DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_wl_meals_date ON wl_meals(date);
            CREATE TABLE IF NOT EXISTS wl_workouts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                date TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT 'strength',
                minutes REAL DEFAULT NULL,
                kcal REAL DEFAULT NULL,
                source TEXT NOT NULL DEFAULT 'manual',
                note TEXT DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_wl_workouts_date ON wl_workouts(date);
            CREATE TABLE IF NOT EXISTS wl_daily (
                date TEXT PRIMARY KEY,
                water_ml INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS wl_kv (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
        `);
        try { d.exec('ALTER TABLE wl_weights ADD COLUMN body_json TEXT DEFAULT NULL'); } catch (_) {}
        schemaReady = true;
    }
    return d;
}

function kvGet(key, def = null) {
    const r = db().prepare('SELECT value FROM wl_kv WHERE key = ?').get(key);
    if (!r) return def;
    try { return JSON.parse(r.value); } catch (_) { return def; }
}
function kvSet(key, value) {
    db().prepare('INSERT INTO wl_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
        .run(key, JSON.stringify(value), Date.now());
}

// ── Settings ─────────────────────────────────────────────────────────────────
function ageFromProfile() {
    try {
        const p = personalDb.getProfile();
        const m = String(p.birth_date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return null;
        const y = Number(m[1]);
        const age = new Date().getFullYear() - (y > 2400 ? y - 543 : y);
        return age >= 15 && age <= 95 ? age : null;
    } catch (_) { return null; }
}

function getSettings() {
    const saved = kvGet('settings', {}) || {};
    const s = { ...DEFAULT_SETTINGS, ...saved, reminders: { ...DEFAULT_SETTINGS.reminders, ...(saved.reminders || {}) } };
    if (!s.startDate) s.startDate = bkkDate();
    if (s.age == null) s.age = ageFromProfile();
    return s;
}

function sanitizeSettings(input = {}, base = getSettings()) {
    const s = { ...base, reminders: { ...base.reminders } };
    const clamp = (v, lo, hi, def) => { const n = num(v, def); return n == null ? def : Math.min(hi, Math.max(lo, n)); };
    const hm = (v, def) => (/^\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : (v === '' || v === false ? '' : def));
    const dows = (v, def) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((x) => x >= 0 && x <= 6))].sort() : def);
    if ('sex' in input) s.sex = input.sex === 'female' ? 'female' : 'male';
    if ('age' in input) s.age = input.age === '' || input.age == null ? null : clamp(input.age, 15, 95, s.age);
    if ('heightCm' in input) s.heightCm = clamp(input.heightCm, 120, 230, s.heightCm);
    if ('startWeightKg' in input) s.startWeightKg = clamp(input.startWeightKg, 30, 300, s.startWeightKg);
    if ('startDate' in input && /^\d{4}-\d{2}-\d{2}$/.test(String(input.startDate))) s.startDate = input.startDate;
    if ('goalWeightKg' in input) s.goalWeightKg = clamp(input.goalWeightKg, 30, 300, s.goalWeightKg);
    if ('activity' in input && ACTIVITY_LEVELS[input.activity]) s.activity = input.activity;
    if ('pace' in input && PACES[input.pace]) s.pace = input.pace;
    if ('customDeficitKcal' in input) s.customDeficitKcal = Math.round(clamp(input.customDeficitKcal, 200, 1200, s.customDeficitKcal || 650));
    if ('proteinPerKgGoal' in input) s.proteinPerKgGoal = round(clamp(input.proteinPerKgGoal, 1.0, 2.4, s.proteinPerKgGoal), 2);
    if ('fatPct' in input) s.fatPct = Math.round(clamp(input.fatPct, 15, 45, s.fatPct || 28));
    if ('fiberGoalG' in input) s.fiberGoalG = Math.round(clamp(input.fiberGoalG, 15, 60, s.fiberGoalG || 30));
    if ('minKcal' in input) s.minKcal = Math.round(clamp(input.minKcal, 1200, 2500, s.minKcal));
    if ('manualKcalTarget' in input) s.manualKcalTarget = input.manualKcalTarget === '' || input.manualKcalTarget == null ? null : Math.round(clamp(input.manualKcalTarget, 1200, 4000, null));
    if ('waterGoalMode' in input) s.waterGoalMode = input.waterGoalMode === 'fixed' ? 'fixed' : 'auto';
    if ('waterGoalMl' in input) s.waterGoalMl = Math.round(clamp(input.waterGoalMl, 1500, 5000, s.waterGoalMl || 3000) / 50) * 50;
    if ('waterMlPerKg' in input) s.waterMlPerKg = Math.round(clamp(input.waterMlPerKg, 25, 45, s.waterMlPerKg || 33));
    if ('stepGoalMode' in input) s.stepGoalMode = input.stepGoalMode === 'fixed' ? 'fixed' : 'auto';
    if ('stepGoal' in input) s.stepGoal = Math.round(clamp(input.stepGoal, 2000, 30000, s.stepGoal));
    if ('stepGoalMax' in input) s.stepGoalMax = Math.round(clamp(input.stepGoalMax, 4000, 30000, s.stepGoalMax));
    if ('stepAutoIncrement' in input) s.stepAutoIncrement = Math.round(clamp(input.stepAutoIncrement, 100, 1500, s.stepAutoIncrement || 500));
    if ('strengthPhaseOverride' in input) {
        const v = input.strengthPhaseOverride;
        s.strengthPhaseOverride = (v === 1 || v === 2 || v === 3 || v === '1' || v === '2' || v === '3') ? Number(v) : 'auto';
    }
    if ('workoutRestSec' in input) s.workoutRestSec = Math.round(clamp(input.workoutRestSec, 20, 180, s.workoutRestSec || 60));
    if ('workoutDays' in input) s.workoutDays = dows(input.workoutDays, s.workoutDays);
    if ('workoutTime' in input) s.workoutTime = hm(input.workoutTime, s.workoutTime);
    if ('fastingDays' in input) s.fastingDays = dows(input.fastingDays, s.fastingDays);
    if ('iftarTime' in input) s.iftarTime = hm(input.iftarTime, s.iftarTime || '17:40') || '17:40';
    if ('remindersEnabled' in input) s.remindersEnabled = !!input.remindersEnabled;
    if ('voiceReminders' in input) s.voiceReminders = !!input.voiceReminders;
    if (input.reminders && typeof input.reminders === 'object') {
        for (const k of ['weighIn', 'mealNudge', 'dinnerNudge', 'stepsNudge', 'eveningSummary', 'weeklyReport']) {
            if (k in input.reminders) s.reminders[k] = hm(input.reminders[k], s.reminders[k]);
        }
        if ('water' in input.reminders) s.reminders.water = !!input.reminders.water;
        if ('waterTimes' in input.reminders && Array.isArray(input.reminders.waterTimes)) {
            const valid = [...new Set(input.reminders.waterTimes.map((x) => String(x || '').trim()).filter((x) => /^\d{2}:\d{2}$/.test(x)))].sort().slice(0, 6);
            s.reminders.waterTimes = valid.length ? valid : ['11:00', '15:00'];
        }
    }
    if (!Array.isArray(s.reminders.waterTimes) || !s.reminders.waterTimes.length) {
        s.reminders.waterTimes = [...DEFAULT_SETTINGS.reminders.waterTimes];
    }
    return s;
}

function updateSettings(input = {}) {
    const s = sanitizeSettings(input);
    kvSet('settings', s);
    try {
        const profPatch = {};
        if (s.heightCm) profPatch.height_cm = s.heightCm;
        if (s.stepGoalMode === 'fixed' && s.stepGoal) profPatch.daily_step_goal = s.stepGoal;
        if (Object.keys(profPatch).length) personalDb.updateProfile(profPatch);
    } catch (_) {}
    return s;
}

function resetSettings() {
    const cur = getSettings();
    const fresh = sanitizeSettings({
        ...DEFAULT_SETTINGS,
        age: cur.age,
        heightCm: cur.heightCm,
        startWeightKg: cur.startWeightKg,
        startDate: cur.startDate || bkkDate(),
        goalWeightKg: cur.goalWeightKg,
    }, DEFAULT_SETTINGS);
    kvSet('settings', fresh);
    return fresh;
}

// ── Weights & trend ──────────────────────────────────────────────────────────
function syncHealthConnectWeights() {
    // เครื่องชั่งอัจฉริยะ (Mi Scale ฯลฯ) → Health Connect → health_samples(metric='weight')
    try {
        const rows = db().prepare("SELECT ts, value FROM health_samples WHERE metric IN ('body_weight_kg','weight','weight_kg') AND value > 20 AND ts >= ? ORDER BY ts")
            .all(Date.now() - 60 * 86400000);
        const ins = db().prepare("INSERT INTO wl_weights (ts, date, kg, source) VALUES (?, ?, ?, 'health_connect')");
        const exists = db().prepare("SELECT 1 FROM wl_weights WHERE source = 'health_connect' AND ts = ?");
        const ignored = new Set(kvGet('hc_ignored') || []);
        let added = 0;
        for (const r of rows) {
            if (ignored.has(r.ts) || exists.get(r.ts)) continue;
            ins.run(r.ts, bkkDate(r.ts), round(r.value, 2));
            added += 1;
        }
        return added;
    } catch (_) { return 0; }
}

function addWeight({ kg, waistCm = null, date = '', note = '', ts = Date.now() } = {}) {
    const w = num(kg);
    if (w == null || w < 30 || w > 300) throw new Error('น้ำหนักไม่ถูกต้อง');
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? date : bkkDate(ts);
    const info = db().prepare('INSERT INTO wl_weights (ts, date, kg, waist_cm, source, note) VALUES (?, ?, ?, ?, ?, ?)')
        .run(ts, d, round(w, 2), num(waistCm), 'manual', String(note || '').slice(0, 200));
    return { id: Number(info.lastInsertRowid), date: d, kg: round(w, 2) };
}

function deleteWeight(id) {
    const row = db().prepare('SELECT ts, source FROM wl_weights WHERE id = ?').get(Number(id));
    if (row && row.source === 'health_connect') {
        // จำไว้ไม่ให้ sync รอบหน้าดึงค่าที่ลบทิ้ง (เช่น คนอื่นขึ้นชั่ง) กลับมาอีก
        kvSet('hc_ignored', [...(kvGet('hc_ignored') || []), row.ts].slice(-200));
    }
    return db().prepare('DELETE FROM wl_weights WHERE id = ?').run(Number(id)).changes > 0;
}

/** สถานะเครื่องชั่ง: ค่าล่าสุดที่มาทาง Health Connect + เวลา sync สุขภาพครั้งล่าสุดจากมือถือ */
function scaleStatus() {
    try {
        const ignored = new Set(kvGet('hc_ignored') || []);
        const last = db().prepare("SELECT ts, value, source_app, source_device FROM health_samples WHERE metric IN ('body_weight_kg','weight','weight_kg') AND value > 20 ORDER BY ts DESC LIMIT 50")
            .all().find((r) => !ignored.has(r.ts));
        const sync = db().prepare('SELECT MAX(ingested_at) AS t FROM health_samples').get();
        const lastSyncTs = sync && sync.t ? (typeof sync.t === 'number' ? sync.t : Date.parse(sync.t)) : null;
        return {
            connected: !!last,
            lastTs: last ? last.ts : null,
            lastKg: last ? round(last.value, 2) : null,
            sourceApp: last ? last.source_app || '' : '',
            sourceDevice: last ? last.source_device || '' : '',
            lastHealthSyncTs: Number.isFinite(lastSyncTs) ? lastSyncTs : null,
        };
    } catch (_) { return { connected: false }; }
}

/** น้ำหนักรายวัน (ค่าต่ำสุดของวัน ≈ ตอนเช้า) + เส้นแนวโน้ม EWMA (Hacker's Diet, α = 0.1/วัน) */
// ── เครื่องชั่ง Xiaomi S400 ผ่านบลูทูธ (ตัวรับบน asridaytrade → POST /api/weight/scale-ble) ──
// ตัวรับส่งแค่ service data ดิบ (MiBeacon v5) มาที่นี่; bindkey อยู่บน homelab เท่านั้น
const SCALE_SECRET_DIR = path.join(GEMINI_DIR, 'secrets');
const SCALE_MAC = 'E8:4A:54:48:4D:FD';
const SCALE_DEVICE_IDS = new Set([0x3bd5, 0x48cf, 0x4fc2]); // MJTZC01YM (S400)
const MIBEACON_UUID = 'fe95';
const scaleSession = { pending: null, lastCounter: null, lastCounterTs: 0 };

function readSecret(name) {
    try { return fs.readFileSync(path.join(SCALE_SECRET_DIR, name), 'utf8').trim(); } catch (_) { return ''; }
}

function scaleTokenOk(req) {
    const want = readSecret('s400_bridge_token.txt');
    const got = String(req.headers['x-scale-token'] || '').trim();
    if (!want || !got || want.length !== got.length) return false;
    return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
}

/** ถอด MiBeacon v4/v5 → { deviceId, counter, objects:[{id, data}] } (ไม่มี object = แพ็กเก็ตว่าง) */
function decodeMiBeacon(hex, mac, keyHex) {
    const data = Buffer.from(String(hex || ''), 'hex');
    if (data.length < 5) throw new Error('advert too short');
    const frctrl = data.readUInt16LE(0);
    const deviceId = data.readUInt16LE(2);
    const counter = data[4];
    const version = frctrl >> 12;
    let i = 5;
    if (frctrl & 0x10) i += 6;
    if (frctrl & 0x20) { i += 1; if (data[i - 1] & 0x20) i += 1; }
    const out = { deviceId, counter, version, objects: [] };
    if (!(frctrl & 0x40)) return out;
    let payload;
    if (frctrl & 0x08) {
        if (version < 4) throw new Error('legacy MiBeacon not supported');
        const key = Buffer.from(String(keyHex || ''), 'hex');
        if (key.length !== 16) throw new Error('bindkey missing');
        if (data.length < i + 11) throw new Error('encrypted advert too short');
        const macRev = Buffer.from(String(mac).split(':').reverse().join(''), 'hex');
        const nonce = Buffer.concat([macRev, data.subarray(2, 5), data.subarray(data.length - 7, data.length - 4)]);
        const decipher = crypto.createDecipheriv('aes-128-ccm', key, nonce, { authTagLength: 4 });
        decipher.setAuthTag(data.subarray(data.length - 4));
        const enc = data.subarray(i, data.length - 7);
        decipher.setAAD(Buffer.from([0x11]), { plaintextLength: enc.length });
        payload = decipher.update(enc);
        decipher.final(); // โยน error ถ้า MIC ไม่ตรง (bindkey ผิด)
    } else {
        payload = data.subarray(i);
    }
    for (let p = 0; payload.length >= p + 3;) {
        const id = payload.readUInt16LE(p);
        const len = payload[p + 2];
        if (payload.length < p + 3 + len) break;
        out.objects.push({ id, data: payload.subarray(p + 3, p + 3 + len) });
        p += 3 + len;
    }
    return out;
}

/** object 0x6E16 ของ S400 → { profileId, kg, heartRate, impedance, stabilized } */
function parseS400Object(buf) {
    if (!buf || buf.length < 9) return null;
    const profileId = buf[0];
    const v = buf.readUInt32LE(1);
    let mass = v & 0x7ff;
    if (mass === 0x7ff) mass = 0;
    const hr = (v >>> 11) & 0x7f;
    const imp = v >>> 18;
    return {
        profileId,
        kg: mass ? mass / 10 : null,
        heartRate: hr > 0 && hr < 127 ? hr + 50 : null,
        impedance: imp ? imp / 10 : null,
        stabilized: mass === 0 && hr === 0 && imp !== 0,
        stepOff: mass === 0 && hr === 0 && imp === 0,
    };
}

// ── องค์ประกอบร่างกายตามสูตรในเฟิร์มแวร์ S400 (bodymiscale "xiaomi_home", Apache-2.0) ──
// z50 = impedance 50 kHz (มากับแพ็กเก็ตน้ำหนัก), z250 = 250 kHz (แพ็กเก็ต "นิ่งแล้ว")
const BC_FAT = { female: [-0.3332, 0.7509, 0.0196, 0.0072, 22.7193], male: [-0.3315, 0.6216, 0.0183, 0.0085, 22.554] };
const BC_WATER = [2935892, 149065, -468183, 589094, -63286091, -778045, 23941529, -29784715, 424044966];
const BC_BONE = [118543, 26106, -45544, 48749, -2271994, -155662, 2151182, -2248649, 12272558];
const BC_SOLIDS = [160696, 28769, -60093, 65412, -3163648, -169504, 2860478, -3043837, 18045896];
const BC_SMM = [2475795, 118673, -457174, 556218, -53616294, -574893, 23989719, -28648257, 352065003];
const BC_VFAT = [-1849883, 424124, 366784, -455322, 39648934, -359012, -20035428, 24213934, -265509571];
const BC_BMI_MID_ADULT = { male: 22.0, female: 21.0 };
const r01 = (x) => (x >= 0 ? Math.floor(x * 10 + 0.5) : Math.ceil(x * 10 - 0.5)) / 10;
const bcClamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const bcReg = (k, h, w, a, b) => (k[0] * h + k[1] * w + k[2] * a + k[3] * b + k[4] * Math.sqrt(h) + k[5] * Math.sqrt(w)
    + k[6] * Math.sqrt(a) + k[7] * Math.sqrt(b) + k[8]) / 1e6;

/** ค่าแบบเดียวกับแอป Xiaomi Home; ไม่มี z250 → ได้แค่ไขมัน/LBM/BMR */
function bodyComposition({ sex = 'male', heightCm: h, kg: w, age, z50, z250 }) {
    if (!h || !w || !z50 || !age) return null;
    const g = sex === 'female' ? 'female' : 'male';
    const c = BC_FAT[g];
    const fatPct = bcClamp(100 * (c[0] * h + c[1] * w + c[2] * age + c[3] * z50 + c[4]) / w, 3, 55);
    const fatKg = r01(r01(fatPct) / 100 * w);
    const lbm = r01(w - fatKg);
    const bmr = Math.trunc(bcClamp(21.6 * lbm + 370, 400, 3500) + 0.5);
    const out = { fatPct: r01(fatPct), fatKg, leanKg: lbm, bmr, bmi: r01(w / (h / 100) ** 2), z50, z250: z250 || null };
    if (!z250) return out;
    const boneRaw = bcReg(BC_BONE, h, w, z50, z250);
    const bone = r01(boneRaw) < 0.3 ? 0 : r01(bcClamp(boneRaw, 0, 5));
    const solids = r01(bcReg(BC_SOLIDS, h, w, z50, z250));
    let water = r01(r01(bcReg(BC_WATER, h, w, z50, z250)) + 3 * w / 100);
    water = r01(bcClamp(r01(water / w * 100), 20, 85) * w / 100);
    const proteinPct = bcClamp((lbm - solids - water) / w * 100, 5, 32);
    const protein = r01(bcClamp(r01(proteinPct), 5, 32) * w / 100);
    const waterKg = r01(lbm - solids - protein);
    const muscle = r01(bcClamp(lbm - bone, 7, 141.5));
    const smm = r01(bcClamp(bcReg(BC_SMM, h, w, z50, z250), 0.45 * muscle, 0.7 * muscle));
    const visceral = bcClamp(Math.trunc(bcReg(BC_VFAT, h, w, z50, z250) + 0.5), 1, 59);
    // อายุร่างกาย (ผู้ใหญ่)
    const bfpMid = g === 'male' ? 15 : 23;
    const stdW = r01(BC_BMI_MID_ADULT[g] * h * h / 10000);
    const refBmr = Math.trunc(21.6 * r01((100 - bfpMid) * stdW / 100) + 370.5);
    const refMusclePct = r01((100 - bfpMid) * 0.944);
    const score = ((w - stdW) * -1.48615435 + (bmr - refBmr) * 0.129089458 + (r01(fatPct) - bfpMid) * 0.591458258
        + (r01(muscle / w * 100) - refMusclePct) * -0.000405611446) / 2.5;
    const shift = score < -10 ? -10 : score >= 2 ? 2 : score >= 0 ? Math.trunc(score) + 1 : Math.trunc(score);
    const bodyAge = bcClamp(Math.trunc(Math.trunc(age) - shift - 4), 18, 100);
    return { ...out, muscleKg: muscle, musclePct: r01(muscle / w * 100), skeletalMuscleKg: smm, boneKg: bone,
        waterKg, waterPct: r01(waterKg / w * 100), proteinKg: protein, proteinPct: r01(proteinPct),
        visceralFat: visceral, bodyAge, idealKg: stdW };
}

function bodyForRow(row, s = getSettings()) {
    let raw = null;
    try { raw = row && row.body_json ? JSON.parse(row.body_json) : null; } catch (_) {}
    if (!raw || !raw.z50) return null;
    const bc = bodyComposition({ sex: s.sex, heightCm: s.heightCm, kg: row.kg, age: s.age || 35, z50: raw.z50, z250: raw.z250 });
    return bc && { ...bc, heartRate: raw.hr || null, ageAssumed: !s.age };
}

function clearScaleLiveState(st) {
    const target = st || (kvGet('scale_ble_status') || {});
    delete target.lastLiveKg;
    delete target.lastLiveTs;
    if (!st) kvSet('scale_ble_status', target);
}

function commitScaleWeight(reason) {
    const p = scaleSession.pending;
    scaleSession.pending = null;
    clearScaleLiveState();
    if (!p || !p.kg || p.kg < 30 || p.kg > 300) return null;
    // กันบันทึกซ้ำ: ขึ้นชั่งรอบเดียวกันส่งหลายแพ็กเก็ต (หน้าต่างสมมาตร ±5 นาที)
    const dup = db().prepare("SELECT id FROM wl_weights WHERE source = 'scale_ble' AND ts BETWEEN ? AND ? AND ABS(kg - ?) < 0.25")
        .get(p.ts - 5 * 60000, p.ts + 5 * 60000, p.kg);
    if (dup) return null;
    const note = [p.heartRate ? `ชีพจร ${p.heartRate}` : '', p.impedance ? `impedance ${p.impedance}Ω` : '', p.z250 ? `z250 ${p.z250}Ω` : '', `profile ${p.profileId}`, reason]
        .filter(Boolean).join(' · ');
    const body = p.impedance ? JSON.stringify({ z50: p.impedance, z250: p.z250 || null, hr: p.heartRate || null }) : null;
    const info = db().prepare("INSERT INTO wl_weights (ts, date, kg, source, note, body_json) VALUES (?, ?, ?, 'scale_ble', ?, ?)")
        .run(p.ts, bkkDate(p.ts), round(p.kg, 2), note.slice(0, 200), body);
    const row = { id: Number(info.lastInsertRowid), ts: p.ts, kg: round(p.kg, 2), note };
    kvSet('scale_ble_last_weight', row);
    return row;
}

/** รับ advert ดิบจากตัวรับบลูทูธ คืนน้ำหนักที่บันทึกใหม่ (ถ้ามี) */
function ingestScaleAdverts(body = {}) {
    const st = kvGet('scale_ble_status') || {};
    const now = Date.now();
    const host = String(body.host || st.bridgeHost || 'unknown').slice(0, 60);
    const version = body.version ? String(body.version).slice(0, 20) : '';
    st.bridgeSeenTs = now;
    if (body.host) st.bridgeHost = host;
    if (version) st.bridgeVersion = version;
    if (!st.receivers || typeof st.receivers !== 'object') st.receivers = {};
    const rec = st.receivers[host] && typeof st.receivers[host] === 'object' ? st.receivers[host] : {};
    rec.host = host;
    rec.seenTs = now;
    if (version) rec.version = version;
    if (body.stats && typeof body.stats === 'object') {
        rec.stats = {
            mode: String(body.stats.mode || '').slice(0, 16),
            totalBleSeen: num(body.stats.totalBleSeen, 0),
            scaleIdleSeen: num(body.stats.scaleIdleSeen, 0),
            scaleDataSeen: num(body.stats.scaleDataSeen, 0),
            scannerRestarts: num(body.stats.scannerRestarts, 0),
            lastAnyBleTs: num(body.stats.lastAnyBleTs, 0) || null,
            silentCycles: num(body.stats.silentCycles, 0),
            degraded: !!body.stats.degraded,
        };
    }
    st.receivers[host] = rec;

    const key = readSecret('s400_bindkey.txt');
    const saved = [];
    let freshLiveKg = null;
    const adverts = Array.isArray(body.adverts) ? body.adverts.slice(0, 200) : [];
    for (const a of adverts) {
        if (String(a.addr || '').toUpperCase() !== SCALE_MAC) continue;
        const sd = a.service_data || {};
        const hex = Object.entries(sd).find(([u]) => String(u).toLowerCase().includes(MIBEACON_UUID));
        if (!hex) continue;
        const rssi = num(a.rssi);
        // ข้าม event หายไปจากระยะของ Windows Bleak (rssi=-127) เพื่อไม่ให้ทับค่าจริง
        if (rssi != null && rssi <= -120) continue;
        const ts = Number.isFinite(Number(a.t)) ? Math.min(now, Math.round(Number(a.t) * 1000)) : now;
        st.scaleSeenTs = ts;
        rec.scaleSeenTs = ts;
        if (rssi != null) {
            st.rssi = rssi;
            rec.rssi = rssi;
        }
        let dec;
        try { dec = decodeMiBeacon(hex[1], SCALE_MAC, key); } catch (err) { st.lastError = err.message; continue; }
        if (!SCALE_DEVICE_IDS.has(dec.deviceId)) continue;

        if (!dec.objects.length) {
            // แพ็กเก็ตว่าง (idle beacon): ถ้าเพิ่งชั่งค้างอยู่ >=15 วิแล้วเครื่องกลับเข้าโหมด idle → บันทึกทันทีไม่ต้องรอ timeout
            if (scaleSession.pending && (ts - scaleSession.pending.ts) >= 15000) {
                const row = commitScaleWeight('idle-end');
                clearScaleLiveState(st);
                if (row) saved.push(row);
            }
            // ตรวจ counter กระโดดข้าม (เช่น 0x0e -> 0x10 โดยไม่ได้ 0x0f) = เครื่องชั่งส่งแพ็กเก็ตน้ำหนักไปแล้วแต่ตัวรับจับไม่ทัน
            if (Number.isInteger(st.lastSeenCounter) && dec.counter !== st.lastSeenCounter) {
                const diff = (dec.counter - st.lastSeenCounter + 256) % 256;
                const hadDataSince = !!(st.lastPacketTs && st.lastSeenCounterTs && st.lastPacketTs >= st.lastSeenCounterTs);
                if (diff >= 2 && diff <= 24 && !hadDataSince) {
                    st.missedWeighIns = (st.missedWeighIns || 0) + Math.floor(diff / 2);
                    st.lastMissedWeighTs = ts;
                }
            }
            st.lastSeenCounter = dec.counter;
            st.lastSeenCounterTs = ts;
            continue;
        }

        // แพ็กเก็ตซ้ำ (counter เดิมภายใน 10 นาที) ข้าม — Windows/Android รายงาน advert เดิมหลายครั้ง
        if (dec.counter === scaleSession.lastCounter && (ts - (scaleSession.lastCounterTs || 0)) < 10 * 60000) continue;
        scaleSession.lastCounter = dec.counter;
        scaleSession.lastCounterTs = ts;
        st.lastSeenCounter = dec.counter;
        st.lastSeenCounterTs = ts;

        for (const o of dec.objects) {
            if (o.id !== 0x6e16) continue;
            const r = parseS400Object(o.data);
            if (!r) continue;
            st.packets = (st.packets || 0) + 1;
            st.lastPacketTs = ts;
            rec.dataPackets = (rec.dataPackets || 0) + 1;
            rec.lastDataTs = ts;
            if (r.kg) {
                scaleSession.pending = { ...(scaleSession.pending || {}), ts, kg: r.kg, profileId: r.profileId,
                    heartRate: r.heartRate || (scaleSession.pending && scaleSession.pending.heartRate) || null,
                    impedance: r.impedance || (scaleSession.pending && scaleSession.pending.impedance) || null };
                st.lastLiveKg = r.kg;
                st.lastLiveTs = ts;
                freshLiveKg = r.kg;
            } else if (r.heartRate && scaleSession.pending) {
                scaleSession.pending.heartRate = r.heartRate;
            }
            // แพ็กเก็ต "นิ่งแล้ว" (ไม่มีน้ำหนัก/ชีพจร) พา impedance 250 kHz มา
            if (r.stabilized && scaleSession.pending) scaleSession.pending.z250 = r.impedance;
            if (r.stabilized || r.stepOff) {
                const row = commitScaleWeight(r.stabilized ? 'stable' : 'step-off');
                clearScaleLiveState(st);
                if (row) saved.push(row);
            }
        }
    }
    if (!scaleSession.pending) clearScaleLiveState(st);
    if (saved.length) {
        if (st.lastError) delete st.lastError;
        st.missedWeighIns = 0;
        delete st.lastMissedWeighTs;
    }
    kvSet('scale_ble_status', st);
    saved._liveKg = freshLiveKg;
    return saved;
}

/** รับ payload แบบมือถือ {mac, serviceData:{fe95:hex}, rssi, ts, source} → แปลงเข้า ingestScaleAdverts */
function ingestScaleBlePayload(body = {}) {
    const mac = String(body.mac || SCALE_MAC).trim().toUpperCase();
    const sdRaw = body.serviceData || body.service_data || {};
    const fe95 = typeof sdRaw === 'string'
        ? sdRaw
        : (sdRaw.fe95 || sdRaw.FE95 || sdRaw['0000fe95-0000-1000-8000-00805f9b34fb'] || '');
    if (!fe95 || typeof fe95 !== 'string') {
        return { ok: false, error: 'missing fe95 serviceData', saved: 0 };
    }
    const tsMs = Number.isFinite(Number(body.ts)) ? Number(body.ts) : Date.now();
    const tSec = tsMs > 1e12 ? tsMs / 1000 : tsMs;
    const saved = ingestScaleAdverts({
        host: String(body.source || 'android').slice(0, 60),
        version: String(body.version || 'mobile').slice(0, 20),
        adverts: [{
            addr: mac,
            rssi: num(body.rssi),
            t: tSec,
            service_data: { [MIBEACON_UUID]: fe95 },
        }],
    });
    const st = kvGet('scale_ble_status') || {};
    const latest = saved.length ? saved[saved.length - 1] : null;
    return {
        ok: true,
        saved: saved.length,
        // ส่ง weight เฉพาะตอนบันทึกน้ำหนักใหม่จริงในคำขอนี้เท่านั้น (กันแอปมือถืออ่านออกเสียงค่าเก่าค้าง)
        weight: latest ? latest.kg : null,
        liveWeight: saved._liveKg ?? null,
        weights: saved,
        lastError: st.lastError || '',
    };
}

/** ถ้าไม่ได้รับแพ็กเก็ต "นิ่งแล้ว" (ใส่ถุงเท้า/สัญญาณหลุด) ให้บันทึกค่าล่าสุดหลังเงียบไป 35 วินาที */
function flushScalePending(now = Date.now()) {
    const p = scaleSession.pending;
    if (p && now - p.ts > 35000) return commitScaleWeight('timeout');
    return null;
}

function latestPhoneScaleScanner() {
    try {
        const row = db().prepare("SELECT ts, app_version, extra_json FROM phone_telemetry ORDER BY ts DESC LIMIT 1").get();
        if (!row) return null;
        const extra = row.extra_json ? JSON.parse(row.extra_json) : null;
        if (!extra || !extra.scaleBle || typeof extra.scaleBle !== 'object') {
            return {
                reportedTs: row.ts,
                appVersion: row.app_version || '',
                legacyApp: true,
            };
        }
        return {
            reportedTs: row.ts,
            appVersion: row.app_version || '',
            legacyApp: false,
            ...extra.scaleBle,
        };
    } catch (_) {
        return null;
    }
}

function scaleBleStatus() {
    const st = kvGet('scale_ble_status') || {};
    const now = Date.now();
    const rawReceivers = st.receivers && typeof st.receivers === 'object' ? Object.values(st.receivers) : [];
    const receivers = rawReceivers.map((r) => {
        const online = !!r.seenTs && (now - r.seenTs) < 3 * 60000;
        const stats = r.stats && typeof r.stats === 'object' ? r.stats : null;
        return {
            host: r.host || '',
            version: r.version || '',
            online,
            seenTs: r.seenTs || null,
            scaleSeenTs: r.scaleSeenTs || null,
            rssi: r.rssi ?? null,
            dataPackets: r.dataPackets || 0,
            lastDataTs: r.lastDataTs || null,
            mode: stats ? stats.mode || '' : '',
            totalBleSeen: stats ? stats.totalBleSeen : null,
            degraded: !!(stats && stats.degraded),
            silentCycles: stats ? stats.silentCycles || 0 : 0,
        };
    }).sort((a, b) => (Number(b.online) - Number(a.online)) || ((b.seenTs || 0) - (a.seenTs || 0)));
    const bridgeDegraded = receivers.some((r) => r.online && r.degraded);
    return {
        bridgeOnline: !!st.bridgeSeenTs && now - st.bridgeSeenTs < 3 * 60000,
        bridgeSeenTs: st.bridgeSeenTs || null,
        bridgeHost: st.bridgeHost || '',
        bridgeVersion: st.bridgeVersion || '',
        bridgeDegraded,
        scaleSeenTs: st.scaleSeenTs || null,
        rssi: st.rssi ?? null,
        lastPacketTs: st.lastPacketTs || null,
        lastWeight: kvGet('scale_ble_last_weight') || null,
        lastError: st.lastError || '',
        missedWeighIns: st.missedWeighIns || 0,
        lastMissedWeighTs: st.lastMissedWeighTs || null,
        receivers,
        phoneScanner: latestPhoneScaleScanner(),
    };
}

function weightSeries({ days = 365 } = {}) {
    const since = addDays(bkkDate(), -days);
    const rows = db().prepare('SELECT date, MIN(kg) AS kg, MAX(waist_cm) AS waist FROM wl_weights WHERE date >= ? GROUP BY date ORDER BY date').all(since);
    const out = [];
    let trend = null;
    let prevDate = null;
    for (const r of rows) {
        if (trend == null) trend = r.kg;
        else {
            const gap = Math.max(1, daysBetween(prevDate, r.date));
            const a = 1 - (0.9 ** gap);
            trend += a * (r.kg - trend);
        }
        prevDate = r.date;
        out.push({ date: r.date, kg: round(r.kg, 2), trend: round(trend, 2), waist: r.waist });
    }
    return out;
}

// ── Meals ────────────────────────────────────────────────────────────────────
function guessMealType(ts = Date.now()) {
    const h = Number(bkkHm(ts).slice(0, 2));
    if (h >= 5 && h < 10) return 'breakfast';
    if (h >= 11 && h < 14) return 'lunch';
    if (h >= 17 && h < 21) return 'dinner';
    return 'snack';
}

function normalizeItems(items) {
    if (!Array.isArray(items)) return [];
    return items.slice(0, 20).map((it) => ({
        name: String(it.name || it.food || '').slice(0, 80) || 'อาหาร',
        portion: String(it.portion || '').slice(0, 60),
        grams: round(num(it.grams, null)),
        kcal: Math.max(0, round(num(it.kcal, 0))),
        protein: Math.max(0, round(num(it.protein ?? it.protein_g, 0), 1)),
        carb: Math.max(0, round(num(it.carb ?? it.carbs ?? it.carb_g, 0), 1)),
        fat: Math.max(0, round(num(it.fat ?? it.fat_g, 0), 1)),
        fiber: Math.max(0, round(num(it.fiber ?? it.fiber_g, 0), 1)),
    }));
}

function sumItems(items) {
    return items.reduce((a, it) => ({
        kcal: a.kcal + it.kcal, protein: a.protein + it.protein, carb: a.carb + it.carb, fat: a.fat + it.fat, fiber: a.fiber + it.fiber,
    }), { kcal: 0, protein: 0, carb: 0, fat: 0, fiber: 0 });
}

function mealRow(r) {
    let items = [];
    try { items = JSON.parse(r.items_json || '[]'); } catch (_) {}
    return {
        id: r.id, ts: r.ts, date: r.date, time: bkkHm(r.ts), mealType: r.meal_type,
        mealTh: (MEAL_TYPES[r.meal_type] || MEAL_TYPES.snack).th, icon: (MEAL_TYPES[r.meal_type] || MEAL_TYPES.snack).icon,
        title: r.title, items, kcal: round(r.kcal), protein: round(r.protein_g, 1), carb: round(r.carb_g, 1),
        fat: round(r.fat_g, 1), fiber: round(r.fiber_g, 1), photoUrl: r.photo ? `/api/weight/photo/${r.id}` : '',
        source: r.source, confidence: r.confidence, note: r.note,
    };
}

function addMeal(input = {}) {
    const ts = num(input.ts, Date.now());
    const items = normalizeItems(input.items);
    const tot = items.length ? sumItems(items) : {
        kcal: num(input.kcal, 0), protein: num(input.protein, 0), carb: num(input.carb, 0), fat: num(input.fat, 0), fiber: num(input.fiber, 0),
    };
    if (!(tot.kcal >= 0 && tot.kcal < 6000)) throw new Error('แคลอรี่ไม่ถูกต้อง');
    const mealType = MEAL_TYPES[input.mealType] ? input.mealType : guessMealType(ts);
    const title = String(input.title || items.map((i) => i.name).join(', ') || 'อาหาร').slice(0, 160);
    const photo = typeof input.photo === 'string' && /^[\w-]+\.jpg$/.test(input.photo) ? input.photo : '';
    const info = db().prepare(`INSERT INTO wl_meals (ts, date, meal_type, title, items_json, kcal, protein_g, carb_g, fat_g, fiber_g, photo, source, ai_model, confidence, note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        ts, bkkDate(ts), mealType, title, JSON.stringify(items), round(tot.kcal), round(tot.protein, 1), round(tot.carb, 1),
        round(tot.fat, 1), round(tot.fiber, 1), photo, String(input.source || 'manual').slice(0, 20),
        String(input.aiModel || '').slice(0, 60), num(input.confidence), String(input.note || '').slice(0, 300));
    return mealRow(db().prepare('SELECT * FROM wl_meals WHERE id = ?').get(Number(info.lastInsertRowid)));
}

function updateMeal(id, input = {}) {
    const cur = db().prepare('SELECT * FROM wl_meals WHERE id = ?').get(Number(id));
    if (!cur) throw new Error('ไม่พบมื้อนี้');
    const items = input.items ? normalizeItems(input.items) : JSON.parse(cur.items_json || '[]');
    const tot = input.items ? sumItems(items) : {
        kcal: num(input.kcal, cur.kcal), protein: num(input.protein, cur.protein_g), carb: num(input.carb, cur.carb_g), fat: num(input.fat, cur.fat_g), fiber: cur.fiber_g,
    };
    const mealType = MEAL_TYPES[input.mealType] ? input.mealType : cur.meal_type;
    db().prepare('UPDATE wl_meals SET meal_type = ?, title = ?, items_json = ?, kcal = ?, protein_g = ?, carb_g = ?, fat_g = ?, fiber_g = ?, note = ? WHERE id = ?')
        .run(mealType, String(input.title ?? cur.title).slice(0, 160), JSON.stringify(items), round(tot.kcal), round(tot.protein, 1),
            round(tot.carb, 1), round(tot.fat, 1), round(tot.fiber, 1), String(input.note ?? cur.note ?? '').slice(0, 300), Number(id));
    return mealRow(db().prepare('SELECT * FROM wl_meals WHERE id = ?').get(Number(id)));
}

function deleteMeal(id) {
    const r = db().prepare('SELECT photo FROM wl_meals WHERE id = ?').get(Number(id));
    if (!r) return false;
    db().prepare('DELETE FROM wl_meals WHERE id = ?').run(Number(id));
    if (r.photo) fsp.unlink(path.join(PHOTO_DIR, r.photo)).catch(() => {});
    return true;
}

function listMeals(date = bkkDate()) {
    return db().prepare('SELECT * FROM wl_meals WHERE date = ? ORDER BY ts').all(date).map(mealRow);
}

/** มื้อที่กินบ่อย 60 วันล่าสุด สำหรับกดบันทึกซ้ำ 1 แตะ */
function frequentMeals(limit = 12) {
    return db().prepare(`SELECT title, COUNT(*) AS n, MAX(id) AS last_id FROM wl_meals
        WHERE date >= ? AND title != '' GROUP BY title ORDER BY n DESC, last_id DESC LIMIT ?`)
        .all(addDays(bkkDate(), -60), limit)
        .map((r) => ({ ...mealRow(db().prepare('SELECT * FROM wl_meals WHERE id = ?').get(r.last_id)), count: r.n }));
}

// ── AI food estimation (Gemini) ──────────────────────────────────────────────
let apiKeyCache = { at: 0, value: '' };
function readGeminiApiKey() {
    if (apiKeyCache.value && Date.now() - apiKeyCache.at < 60000) return apiKeyCache.value;
    const files = [
        ['/home/dev/projects/.tts.env', /^(?:GEMINI_TTS_API_KEY|GEMINI_API_KEY)=["']?([^"'\s#]+)/m],
        [path.join(GEMINI_DIR, '.env'), /^GEMINI_API_KEY=["']?([^"'\s#]+)/m],
    ];
    for (const [file, re] of files) {
        try {
            const m = fs.readFileSync(file, 'utf8').match(re);
            if (m && m[1].length > 10) { apiKeyCache = { at: Date.now(), value: m[1] }; return m[1]; }
        } catch (_) {}
    }
    return process.env.GEMINI_API_KEY || '';
}

function parseJsonLoose(text = '') {
    const t = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(t); } catch (_) {}
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) {} }
    return null;
}

const FOOD_PROMPT = [
    'คุณคือนักกำหนดอาหาร (dietitian) ผู้เชี่ยวชาญอาหารไทย อาหารใต้ อาหารมุสลิม และอาหารร้านสะดวกซื้อในไทย',
    'ประเมินอาหารให้แม่นที่สุด: แยกทุกรายการ (ข้าว กับข้าว น้ำจิ้ม/น้ำแกง น้ำมัน เครื่องดื่ม) ประเมินน้ำหนักเป็นกรัมจากขนาดภาชนะ',
    '(จานข้าวไทยมาตรฐาน ~ 23 ซม., ข้าวสวย 1 ทัพพี ≈ 55 กรัม ≈ 70 kcal, ข้าวราด 1 จาน ≈ 180–250 กรัม)',
    'อย่าลืมน้ำมันที่ใช้ผัด/ทอด และน้ำตาลในเครื่องดื่ม ถ้ามองไม่ชัดให้ประเมินแบบร้านอาหารทั่วไปในไทย',
    'ประเมินระดับความแปรรูป (UPF: whole_food|moderate|ultra_processed), คะแนนความอิ่มนาน satietyScore (1-100 ตามโปรตีน+ใยอาหาร) และลำดับการกิน (foodOrderTip: กินผัก/โปรตีนก่อนข้าวเพื่อลดน้ำตาลพุ่งและกระตุ้น GLP-1 ธรรมชาติ)',
    'ตอบเป็น JSON เท่านั้น:',
    '{"title":"ชื่อมื้อสั้นๆ","items":[{"name":"ชื่ออาหาร","portion":"เช่น 1 จาน / 2 ทัพพี","grams":0,"kcal":0,"protein":0,"carb":0,"fat":0,"fiber":0}],',
    '"confidence":0.0,"isFood":true,"upfLevel":"whole_food|moderate|ultra_processed","satietyScore":70,"foodOrderTip":"ลำดับการกินสั้น 1 ประโยค (ครับ)","tip":"คำแนะนำสั้น 1 ประโยค ภาษาสุภาพผู้ชาย (ครับ) ว่าจะปรับมื้อนี้ให้ลดแคลอรี่/เพิ่มโปรตีนได้อย่างไร"}',
].join('\n');

async function callGemini(parts, { timeoutMs = 40000 } = {}) {
    const key = readGeminiApiKey();
    if (!key) return { ok: false, error: 'ไม่พบ GEMINI_API_KEY' };
    let lastErr = 'AI ไม่ตอบ';
    for (const model of VISION_MODELS) {
        try {
            const res = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
                method: 'POST',
                headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts }],
                    generationConfig: { temperature: 0.2, maxOutputTokens: 2048, responseMimeType: 'application/json' },
                }),
                signal: AbortSignal.timeout(timeoutMs),
            });
            const j = await res.json().catch(() => ({}));
            if (!res.ok) { lastErr = (j.error && j.error.message) || `HTTP ${res.status}`; continue; }
            const cand = j.candidates && j.candidates[0];
            const text = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts.map((p) => p.text || '').join('') : '';
            const parsed = parseJsonLoose(text);
            if (parsed) return { ok: true, model, parsed };
            lastErr = 'AI ตอบไม่เป็น JSON';
        } catch (err) { lastErr = err.message; }
    }
    return { ok: false, error: lastErr };
}

function shapeEstimate(ai, extra = {}) {
    const p = ai.parsed || {};
    const items = normalizeItems(p.items);
    const tot = sumItems(items);
    return {
        ok: true,
        isFood: p.isFood !== false,
        title: String(p.title || items.map((i) => i.name).join(', ')).slice(0, 160),
        items,
        totals: { kcal: round(tot.kcal), protein: round(tot.protein, 1), carb: round(tot.carb, 1), fat: round(tot.fat, 1), fiber: round(tot.fiber, 1) },
        confidence: num(p.confidence),
        upfLevel: ['whole_food', 'moderate', 'ultra_processed'].includes(p.upfLevel) ? p.upfLevel : 'moderate',
        satietyScore: num(p.satietyScore, null),
        foodOrderTip: String(p.foodOrderTip || '').slice(0, 260),
        tip: String(p.tip || '').slice(0, 300),
        model: ai.model,
        ...extra,
    };
}

async function estimateFromPhoto({ image, mimeType = 'image/jpeg', hint = '' } = {}) {
    const b64 = String(image || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!b64) return { ok: false, error: 'ไม่พบรูป' };
    const buf = Buffer.from(b64, 'base64');
    if (buf.length < 1000 || buf.length > 6 * 1024 * 1024) return { ok: false, error: 'ขนาดรูปไม่ถูกต้อง' };
    const isImage = (buf[0] === 0xff && buf[1] === 0xd8) || buf.slice(0, 4).toString('hex') === '89504e47' || buf.slice(8, 12).toString() === 'WEBP';
    if (!isImage) return { ok: false, error: 'ไฟล์นี้ไม่ใช่รูปภาพ' };
    await fsp.mkdir(PHOTO_DIR, { recursive: true });
    const photo = `${bkkDate()}_${crypto.randomBytes(6).toString('hex')}.jpg`;
    await fsp.writeFile(path.join(PHOTO_DIR, photo), buf);
    const ai = await callGemini([
        { text: `${FOOD_PROMPT}${hint ? `\nข้อมูลเพิ่มเติมจากนายท่าน: "${String(hint).slice(0, 300)}"` : ''}` },
        { inlineData: { mimeType: /^image\/(jpeg|png|webp)$/.test(mimeType) ? mimeType : 'image/jpeg', data: b64 } },
    ]);
    if (!ai.ok) {
        await fsp.unlink(path.join(PHOTO_DIR, photo)).catch(() => {});
        return { ok: false, error: ai.error };
    }
    return shapeEstimate(ai, { photo });
}

async function estimateFromText({ text = '' } = {}) {
    const t = String(text || '').trim().slice(0, 600);
    if (!t) return { ok: false, error: 'กรุณาพิมพ์ว่ากินอะไร' };
    const ai = await callGemini([{ text: `${FOOD_PROMPT}\nสิ่งที่นายท่านกิน (ข้อความ): "${t}"` }], { timeoutMs: 30000 });
    if (!ai.ok) return { ok: false, error: ai.error };
    return shapeEstimate(ai);
}

function cleanupOrphanPhotos() {
    // ลบรูปที่ประเมินแล้วแต่ไม่ได้กดบันทึก (เก่ากว่า 2 วัน)
    fsp.readdir(PHOTO_DIR).then(async (names) => {
        const used = new Set(db().prepare("SELECT photo FROM wl_meals WHERE photo != ''").all().map((r) => r.photo));
        for (const n of names) {
            if (used.has(n)) continue;
            const st = await fsp.stat(path.join(PHOTO_DIR, n)).catch(() => null);
            if (st && Date.now() - st.mtimeMs > 2 * 86400000) await fsp.unlink(path.join(PHOTO_DIR, n)).catch(() => {});
        }
    }).catch(() => {});
}

// ── Workouts / water / activity from watch ──────────────────────────────────
function addWorkout({ kind = 'strength', minutes = null, kcal = null, note = '', ts = Date.now() } = {}) {
    const k = ['strength', 'walk', 'cardio', 'sport', 'other'].includes(kind) ? kind : 'other';
    const info = db().prepare('INSERT INTO wl_workouts (ts, date, kind, minutes, kcal, source, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(ts, bkkDate(ts), k, num(minutes), num(kcal), 'manual', String(note || '').slice(0, 200));
    return { id: Number(info.lastInsertRowid), date: bkkDate(ts), kind: k };
}
function deleteWorkout(id) { return db().prepare('DELETE FROM wl_workouts WHERE id = ?').run(Number(id)).changes > 0; }

function addWater(ml = 250, date = bkkDate()) {
    const v = Math.round(num(ml, 250));
    db().prepare('INSERT INTO wl_daily (date, water_ml) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET water_ml = MAX(0, water_ml + excluded.water_ml)').run(date, v);
    return db().prepare('SELECT water_ml FROM wl_daily WHERE date = ?').get(date).water_ml;
}

function watchDaily(days = 30) {
    const activity = personalDb.computeDailyActivityMap({ days: days + 1 });
    const map = {};
    for (const [d, v] of Object.entries(activity.byDate || {})) {
        map[d] = {
            steps: Math.round(v.steps || 0),
            activeKcal: Math.round(v.active_calories || 0),
            distanceM: Math.round(v.distance_m || 0),
            sources: v.sources || [],
            hasOfficialAggregate: !!v.hasOfficialAggregate,
            lastStepTs: v.lastStepTs || null,
        };
    }
    const since = dayStartTs(addDays(bkkDate(), -days));
    let exercise = [];
    try {
        exercise = db().prepare(`SELECT ts, end_ts, value_text, value FROM health_samples WHERE metric = 'exercise_session' AND ts >= ? ORDER BY ts`).all(since);
    } catch (_) {}
    for (const e of exercise) {
        const d = bkkDate(e.ts);
        map[d] = map[d] || { steps: 0, activeKcal: 0 };
        map[d].watchWorkouts = (map[d].watchWorkouts || 0) + 1;
    }
    map._syncMeta = activity.syncMeta;
    return map;
}

// ── Targets ──────────────────────────────────────────────────────────────────
function latestWeight(s = getSettings()) {
    const series = weightSeries({ days: 400 });
    const last = series[series.length - 1];
    return { series, current: last ? last.trend : s.startWeightKg, lastScale: last ? last.kg : null, lastDate: last ? last.date : null };
}

function bmrMifflin({ sex, age, heightCm, kg }) {
    return 10 * kg + 6.25 * heightCm - 5 * (age || 35) + (sex === 'female' ? -161 : 5);
}

/** Adaptive TDEE: กินเฉลี่ยจริง + (ไขมันที่ลดไป × 7,700 kcal) / จำนวนวัน — ใช้เมื่อข้อมูลพอ */
function adaptiveTdee(series, windowDays = 28) {
    if (series.length < 4) return null;
    const end = series[series.length - 1];
    const startDate = addDays(end.date, -windowDays);
    const inWin = series.filter((p) => p.date >= startDate);
    if (inWin.length < 4) return null;
    const first = inWin[0];
    const span = daysBetween(first.date, end.date);
    if (span < 14) return null;
    const rows = db().prepare('SELECT date, SUM(kcal) AS k, COUNT(*) AS n FROM wl_meals WHERE date >= ? AND date <= ? GROUP BY date').all(first.date, end.date);
    const logged = rows.filter((r) => r.n >= 2 && r.k >= 800); // วันที่บันทึกครบพอเชื่อถือได้
    if (logged.length < Math.max(10, span * 0.6)) return null;
    const avgIntake = logged.reduce((a, r) => a + r.k, 0) / logged.length;
    const tdee = avgIntake + ((first.trend - end.trend) * KCAL_PER_KG) / span;
    return { tdee: round(tdee), avgIntake: round(avgIntake), spanDays: span, loggedDays: logged.length, trendDeltaKg: round(end.trend - first.trend, 2) };
}

function computeTargets(s = getSettings(), lw = latestWeight(s)) {
    const kg = lw.current;
    const bmr = bmrMifflin({ sex: s.sex, age: s.age, heightCm: s.heightCm, kg });
    const formulaTdee = bmr * ACTIVITY_LEVELS[s.activity].factor;
    const adapt = adaptiveTdee(lw.series);
    let tdee = formulaTdee;
    let tdeeSource = 'formula';
    if (adapt) {
        const lo = bmr * 1.1;
        const hi = bmr * 2.2;
        const a = Math.min(hi, Math.max(lo, adapt.tdee));
        const w = Math.min(0.8, adapt.loggedDays / 35);
        tdee = formulaTdee * (1 - w) + a * w;
        tdeeSource = 'adaptive';
    }
    const rawDeficit = s.pace === 'custom' ? (Number(s.customDeficitKcal) || 650) : (PACES[s.pace] || PACES.standard).deficit;
    const deficit = Math.min(rawDeficit, tdee * 0.35);
    let kcal = s.manualKcalTarget || Math.max(s.minKcal, tdee - deficit);
    kcal = Math.round(kcal / 10) * 10;
    const protein = Math.round(Math.min(s.goalWeightKg, kg) * s.proteinPerKgGoal);
    const fatRatio = Math.min(0.45, Math.max(0.15, (Number(s.fatPct) || 28) / 100));
    const fat = Math.round((kcal * fatRatio) / 9);
    const carb = Math.max(60, Math.round((kcal - protein * 4 - fat * 9) / 4));
    const mlPerKg = Math.min(45, Math.max(25, Number(s.waterMlPerKg) || 33));
    const waterMl = s.waterGoalMode === 'fixed' && s.waterGoalMl
        ? Math.min(5000, Math.max(1500, Math.round(s.waterGoalMl / 50) * 50))
        : Math.min(4000, Math.max(1800, Math.round((kg * mlPerKg) / 250) * 250));
    const fiber = Math.min(60, Math.max(15, Math.round(Number(s.fiberGoalG) || 30)));
    const expectedWeeklyKg = round(((tdee - kcal) * 7) / KCAL_PER_KG, 2);
    return {
        kcal, protein, fat, carb, fiber, waterMl,
        bmr: round(bmr), tdee: round(tdee), formulaTdee: round(formulaTdee), tdeeSource, adaptive: adapt,
        deficit: round(tdee - kcal), expectedWeeklyKg, weightUsed: round(kg, 1), ageAssumed: s.age == null,
    };
}

function stepGoalFor(s, watch) {
    if (s.stepGoalMode === 'fixed') return s.stepGoal;
    const today = bkkDate();
    const vals = [];
    for (let i = 1; i <= 14; i++) { const d = watch[addDays(today, -i)]; if (d && d.steps > 500) vals.push(d.steps); }
    const base = vals.length >= 5 ? vals.reduce((a, b) => a + b, 0) / vals.length : 7000;
    const inc = Math.max(100, Math.min(1500, Number(s.stepAutoIncrement) || 500));
    const weeks = Math.max(0, Math.floor(daysBetween(s.startDate, today) / 7));
    const goal = Math.min(s.stepGoalMax, Math.max(5500, base) + inc + weeks * inc);
    return Math.round(goal / 500) * 500;
}

function strengthPlanFor(s, date = bkkDate()) {
    const week = Math.max(1, Math.floor(daysBetween(s.startDate, date) / 7) + 1);
    const cycleWeek = ((week - 1) % 12) + 1;
    const forced = (s.strengthPhaseOverride === 1 || s.strengthPhaseOverride === 2 || s.strengthPhaseOverride === 3) ? s.strengthPhaseOverride : null;
    const phase = forced
        ? (STRENGTH_PHASES[forced - 1] || STRENGTH_PHASES[0])
        : (STRENGTH_PHASES.find((p) => cycleWeek >= p.weeks[0] && cycleWeek <= p.weeks[1]) || STRENGTH_PHASES[0]);
    const restSec = Math.max(20, Math.min(180, Number(s.workoutRestSec) || 60));
    return { week, cycleWeek, phaseNumber: forced || (cycleWeek <= 4 ? 1 : cycleWeek <= 8 ? 2 : 3), phaseOverridden: !!forced, restSec, ...phase, isToday: s.workoutDays.includes(bkkDow(dayStartTs(date) + 12 * 3600000)) };
}

// ── Daily scoring & gamification ────────────────────────────────────────────
function dayAggregates(fromDate, toDate) {
    const meals = db().prepare('SELECT date, COUNT(*) AS n, SUM(kcal) AS kcal, SUM(protein_g) AS protein FROM wl_meals WHERE date >= ? AND date <= ? GROUP BY date').all(fromDate, toDate);
    const weights = db().prepare('SELECT DISTINCT date FROM wl_weights WHERE date >= ? AND date <= ?').all(fromDate, toDate);
    const wos = db().prepare('SELECT date, COUNT(*) AS n FROM wl_workouts WHERE date >= ? AND date <= ? GROUP BY date').all(fromDate, toDate);
    const water = db().prepare('SELECT date, water_ml FROM wl_daily WHERE date >= ? AND date <= ?').all(fromDate, toDate);
    const m = {};
    const get = (d) => (m[d] = m[d] || { meals: 0, kcal: 0, protein: 0, weighed: false, workouts: 0, water: 0 });
    for (const r of meals) Object.assign(get(r.date), { meals: r.n, kcal: r.kcal || 0, protein: r.protein || 0 });
    for (const r of weights) get(r.date).weighed = true;
    for (const r of wos) get(r.date).workouts = r.n;
    for (const r of water) get(r.date).water = r.water_ml;
    return m;
}

function scoreDay(d, t, steps, stepGoal) {
    const parts = [];
    if (d.meals >= 1) parts.push(['log', Math.min(3, d.meals) * 5]);
    if (d.weighed) parts.push(['weigh', 10]);
    if (d.meals >= 2 && d.kcal > 0 && d.kcal <= t.kcal + 100 && d.kcal >= t.kcal * 0.7) parts.push(['kcal', 25]);
    if (d.protein >= t.protein * 0.85) parts.push(['protein', 15]);
    if (steps >= stepGoal) parts.push(['steps', 15]);
    if (d.workouts > 0) parts.push(['workout', 20]);
    if (d.water >= t.waterMl * 0.9) parts.push(['water', 5]);
    return { points: parts.reduce((a, p) => a + p[1], 0), parts: parts.map((p) => p[0]) };
}

const LEVELS = [
    [0, 'มือใหม่ตั้งใจ'], [300, 'นักบันทึก'], [800, 'นักคุมแคล'], [1600, 'นักเผาผลาญ'], [3000, 'สายแข็ง'],
    [5000, 'จอมวินัย'], [8000, 'ปรมาจารย์สุขภาพ'], [12000, 'ตำนานวาฮิดรับรอง'],
];

function bmiClass(bmi) {
    // เกณฑ์เอเชีย (WHO Asia-Pacific / กรมอนามัย)
    if (bmi >= 30) return 'อ้วนระดับ 2';
    if (bmi >= 25) return 'อ้วนระดับ 1';
    if (bmi >= 23) return 'น้ำหนักเกิน';
    if (bmi >= 18.5) return 'ปกติ';
    return 'ต่ำกว่าเกณฑ์';
}

function computeProgress(s, lw, t, watch) {
    const today = bkkDate();
    const from = s.startDate < addDays(today, -365) ? addDays(today, -365) : s.startDate;
    const agg = dayAggregates(from, today);
    const sg = stepGoalFor(s, watch);
    let total = 0;
    const history = [];
    for (let d = from; d <= today; d = addDays(d, 1)) {
        const a = agg[d] || { meals: 0, kcal: 0, protein: 0, weighed: false, workouts: 0, water: 0 };
        const w = watch[d] || { steps: 0 };
        if (w.watchWorkouts) a.workouts = Math.max(a.workouts, w.watchWorkouts);
        const sc = scoreDay(a, t, w.steps || 0, sg);
        total += sc.points;
        history.push({ date: d, ...a, steps: w.steps || 0, points: sc.points, parts: sc.parts });
    }
    // สตรีค: วันติดต่อกันที่บันทึกอาหาร ≥ 2 มื้อ (วันนี้ยังไม่จบ ไม่ตัดสตรีค)
    let streak = 0;
    for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].meals >= 2) streak += 1;
        else if (history[i].date === today) continue;
        else break;
    }
    let bestStreak = 0;
    let run = 0;
    for (const h of history) { run = h.meals >= 2 ? run + 1 : 0; bestStreak = Math.max(bestStreak, run); }
    const lvlIdx = LEVELS.reduce((acc, l, i) => (total >= l[0] ? i : acc), 0);
    const next = LEVELS[lvlIdx + 1];

    const startKg = s.startWeightKg;
    const cur = lw.current;
    const lost = round(startKg - cur, 1);
    const toGo = round(cur - s.goalWeightKg, 1);
    const pct = round(((startKg - cur) / Math.max(0.1, startKg - s.goalWeightKg)) * 100, 0);
    const bmi = round(cur / ((s.heightCm / 100) ** 2), 1);

    // อัตราลดจริงจากเส้นแนวโน้ม 21 วันล่าสุด → วันที่คาดว่าถึงเป้า
    let ratePerWeek = null;
    let eta = null;
    const ser = lw.series;
    if (ser.length >= 2) {
        const last = ser[ser.length - 1];
        const ref = [...ser].reverse().find((p) => daysBetween(p.date, last.date) >= 14) || ser[0];
        const span = daysBetween(ref.date, last.date);
        if (span >= 7) ratePerWeek = round(((ref.trend - last.trend) / span) * 7, 2);
    }
    const rateForEta = ratePerWeek && ratePerWeek > 0.1 ? ratePerWeek : t.expectedWeeklyKg;
    if (toGo > 0 && rateForEta > 0) eta = addDays(today, Math.round((toGo / rateForEta) * 7));

    const milestones = [];
    for (let k = 1; k <= Math.floor(Math.max(0, startKg - s.goalWeightKg)); k++) {
        if ([1, 3, 5].includes(k) || k % 5 === 0) milestones.push({ key: `kg${k}`, label: `ลดได้ ${k} กก.`, icon: k >= 10 ? '🏆' : '🥇', reached: lost >= k });
    }
    for (const p of [5, 10, 15, 20]) {
        const k = round(startKg * p / 100, 1);
        if (k <= startKg - s.goalWeightKg + 0.01) milestones.push({ key: `pct${p}`, label: `ลด ${p}% ของน้ำหนักตัว (${k} กก.) — ${p === 5 ? 'ความดัน/น้ำตาลเริ่มดีขึ้น' : p === 10 ? 'ไขมันพอกตับ/ข้อเข่าดีขึ้นชัด' : 'ความเสี่ยงโรคลดลงมาก'}`, icon: '💪', reached: lost >= k });
    }
    for (const [cut, name] of [[35, 'BMI < 35'], [30, 'BMI < 30'], [27.5, 'BMI < 27.5'], [25, 'BMI < 25']]) {
        const kgAt = round(cut * (s.heightCm / 100) ** 2, 1);
        if (kgAt < startKg && kgAt >= s.goalWeightKg - 0.5) milestones.push({ key: `bmi${cut}`, label: `${name} (≤ ${kgAt} กก.)`, icon: '🎯', reached: cur < kgAt });
    }
    for (const n of [7, 14, 30, 60, 100]) milestones.push({ key: `streak${n}`, label: `บันทึกอาหารต่อเนื่อง ${n} วัน`, icon: '🔥', reached: bestStreak >= n });
    milestones.push({ key: 'goal', label: `ถึงเป้า ${s.goalWeightKg} กก.`, icon: '👑', reached: cur <= s.goalWeightKg });

    return {
        startKg, currentKg: round(cur, 1), lastScaleKg: lw.lastScale, lastWeighDate: lw.lastDate, goalKg: s.goalWeightKg,
        lostKg: lost, toGoKg: toGo, pct: Math.max(0, Math.min(100, pct || 0)), bmi, bmiClass: bmiClass(bmi),
        ratePerWeek, eta, points: total, level: { idx: lvlIdx + 1, name: LEVELS[lvlIdx][1], next: next ? { at: next[0], name: next[1] } : null },
        streak, bestStreak, milestones, history: history.slice(-35), stepGoal: sg,
    };
}

// ── Today view ───────────────────────────────────────────────────────────────
function tipOfDay(date = bkkDate()) {
    const n = Number(date.replace(/-/g, '')) % COACH_TIPS.length;
    return COACH_TIPS[n];
}

function buildToday(date = bkkDate()) {
    syncHealthConnectWeights();
    const s = getSettings();
    const lw = latestWeight(s);
    const t = computeTargets(s, lw);
    const watch = watchDaily(30);
    const meals = listMeals(date);
    const eaten = meals.reduce((a, m) => ({ kcal: a.kcal + m.kcal, protein: a.protein + m.protein, carb: a.carb + m.carb, fat: a.fat + m.fat, fiber: a.fiber + (m.fiber || 0) }),
        { kcal: 0, protein: 0, carb: 0, fat: 0, fiber: 0 });
    const progress = computeProgress(s, lw, t, watch);
    const w = watch[date] || { steps: 0, activeKcal: 0 };
    const workouts = db().prepare('SELECT * FROM wl_workouts WHERE date = ? ORDER BY ts').all(date);
    const water = (db().prepare('SELECT water_ml FROM wl_daily WHERE date = ?').get(date) || {}).water_ml || 0;
    const weighedToday = !!db().prepare('SELECT 1 FROM wl_weights WHERE date = ?').get(date);
    const dow = bkkDow(dayStartTs(date) + 12 * 3600000);
    return {
        ok: true,
        date,
        settings: s,
        targets: t,
        eaten: Object.fromEntries(Object.entries(eaten).map(([k, v]) => [k, round(v, k === 'kcal' ? 0 : 1)])),
        remainingKcal: round(t.kcal - eaten.kcal),
        meals,
        water,
        weighedToday,
        scale: { ...scaleStatus(), ble: scaleBleStatus() },
        weightLogs: db().prepare('SELECT id, ts, date, kg, waist_cm, source, body_json FROM wl_weights ORDER BY ts DESC LIMIT 30').all()
            .map(({ body_json, ...w }) => ({ ...w, body: bodyForRow({ ...w, body_json }, s) })),
        steps: w.steps || 0,
        activeKcal: w.activeKcal || 0,
        stepsSync: watch._syncMeta || null,
        stepGoal: progress.stepGoal,
        workouts,
        strength: strengthPlanFor(s, date),
        fastingToday: s.fastingDays.includes(dow),
        progress,
        weights: lw.series.slice(-120),
        frequent: frequentMeals(),
        tip: tipOfDay(date),
        mealTypes: MEAL_TYPES,
        activityLevels: ACTIVITY_LEVELS,
        paces: PACES,
    };
}

function weeklyReport(endDate = bkkDate()) {
    const s = getSettings();
    const lw = latestWeight(s);
    const t = computeTargets(s, lw);
    const watch = watchDaily(21);
    const from = addDays(endDate, -6);
    const agg = dayAggregates(from, endDate);
    let loggedDays = 0; let kcalSum = 0; let onTarget = 0; let proteinHit = 0; let workouts = 0; let steps = 0;
    for (let d = from; d <= endDate; d = addDays(d, 1)) {
        const a = agg[d];
        steps += (watch[d] && watch[d].steps) || 0;
        if (!a) continue;
        workouts += a.workouts;
        if (a.meals >= 2) { loggedDays += 1; kcalSum += a.kcal; }
        if (a.meals >= 2 && a.kcal <= t.kcal + 100) onTarget += 1;
        if (a.protein >= t.protein * 0.85) proteinHit += 1;
    }
    const ser = lw.series;
    const endPt = [...ser].reverse().find((p) => p.date <= endDate);
    const startPt = [...ser].reverse().find((p) => p.date <= addDays(endDate, -7));
    const delta = endPt && startPt ? round(endPt.trend - startPt.trend, 2) : null;
    return {
        from, to: endDate, loggedDays, avgKcal: loggedDays ? round(kcalSum / loggedDays) : null, targetKcal: t.kcal,
        onTargetDays: onTarget, proteinDays: proteinHit, workouts, avgSteps: Math.round(steps / 7), trendDeltaKg: delta,
        currentKg: endPt ? endPt.trend : null,
    };
}

// ── Manager (routes + reminders) ─────────────────────────────────────────────
function createWeightCoachManager({ pushManager = null, phoneBridge = null, getHealthCoach = () => null, logger = console } = {}) {
    let timer = null;
    const fireMealHook = (meal) => {
        try { const hc = getHealthCoach && getHealthCoach(); if (hc && typeof hc.onMealLogged === 'function') hc.onMealLogged(meal); } catch (_) {}
    };
    const fireWeightHook = (w) => {
        try { const hc = getHealthCoach && getHealthCoach(); if (hc && typeof hc.onWeightLogged === 'function') hc.onWeightLogged(w); } catch (_) {}
    };

    function notify({ title, text, tag, speak = false }) {
        const s = getSettings();
        let native = null;
        if (pushManager && typeof pushManager.emitNativeNotification === 'function') {
            native = pushManager.emitNativeNotification({
                type: 'ai_info', title, body: text, url: '/weight', tag, priority: 'high',
                extra: { category: 'weightCoach', ...((speak || s.voiceReminders) ? { speak: text } : {}) },
            });
        }
        const nativeOnline = pushManager && typeof pushManager.getNativeStats === 'function'
            ? (pushManager.getNativeStats().activeClients || 0) > 0 : false;
        if (!nativeOnline && pushManager && typeof pushManager.broadcastWebPush === 'function') {
            pushManager.broadcastWebPush({ title, body: text, url: '/weight', tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png' }, { skipNative: true })
                .catch(() => {});
        }
        return native;
    }

    function once(kind, date, fn) {
        const key = `sent:${kind}:${date}`;
        if (kvGet(key, null)) return;
        kvSet(key, Date.now());
        try { fn(); } catch (err) { logger.error('[WeightCoach] reminder failed:', err.message); }
    }

    const due = (hm, now) => !!hm && now >= hm && now < addMinutes(hm, 45);
    function addMinutes(hm, m) {
        const [h, mi] = hm.split(':').map(Number);
        const t = Math.min(23 * 60 + 59, h * 60 + mi + m);
        return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    }

    function tick() {
        const s = getSettings();
        if (!s.remindersEnabled) return;
        const date = bkkDate();
        const now = bkkHm();
        const dow = bkkDow();
        const r = s.reminders;
        const fasting = s.fastingDays.includes(dow);
        let snap = null;
        const today = () => (snap = snap || buildToday(date));

        if (due(r.weighIn, now)) {
            once('weighIn', date, () => {
                const d = today();
                if (d.weighedToday) return;
                const p = d.progress;
                notify({
                    title: '⚖️ ชั่งน้ำหนักเช้านี้ครับ',
                    text: `หลังเข้าห้องน้ำ ก่อนกินอะไร — ลดมาแล้ว ${p.lostKg > 0 ? p.lostKg : 0} กก. อีก ${Math.max(0, p.toGoKg)} กก. ถึงเป้า${p.streak ? ` 🔥 สตรีค ${p.streak} วัน` : ''}`,
                    tag: 'wl-weigh',
                });
            });
        }
        if (!fasting && due(r.mealNudge, now)) {
            once('mealNudge', date, () => {
                const d = today();
                if (d.meals.length > 0) return;
                notify({ title: '📸 ยังไม่ได้บันทึกมื้อไหนเลยครับ', text: 'ถ่ายรูปก่อนกินทุกครั้ง แค่ 5 วินาที AI คำนวณแคลอรี่ให้เอง', tag: 'wl-meal' });
            });
        }
        if (fasting && due(s.iftarTime || '17:40', now)) {
            once('iftar', date, () => notify({
                title: '🌙 ใกล้เวลาละศีลอดครับ',
                text: 'เริ่มด้วยน้ำ+อินทผลัม 1–3 ผล แล้วกินโปรตีน/ผักก่อนข้าว ระวังน้ำหวานและของทอด อย่าลืมถ่ายรูปมื้อไว้ครับ',
                tag: 'wl-iftar',
            }));
        }
        if (s.workoutDays.includes(dow) && due(s.workoutTime, now)) {
            once('workout', date, () => {
                const d = today();
                if (d.workouts.length) return;
                const p = d.strength;
                notify({
                    title: `🏋️ ถึงเวลาเวท ${p.name.split('—')[0].trim()} (สัปดาห์ ${p.week})`,
                    text: `${p.exercises.length} ท่า × ${p.sets} เซ็ต ราว 25 นาที — เปิดหน้าโปรแกรมแล้วทำตามได้เลยครับ`,
                    tag: 'wl-workout',
                });
            });
        }
        if (due(r.stepsNudge, now)) {
            const key = `sent:steps:${date}`;
            if (!kvGet(key, null)) {
                (async () => {
                    try {
                        let d = buildToday(date);
                        const sync = d.stepsSync || {};
                        const needFresh = (d.steps === 0 || !sync.fresh || (sync.lastHealthSyncAt && Date.now() - sync.lastHealthSyncAt > 20 * 60000));
                        if (needFresh && phoneBridge && typeof phoneBridge.callPhone === 'function') {
                            try {
                                await phoneBridge.callPhone('health.sync', { daysBack: 2 }, {
                                    timeoutMs: 15000,
                                    caller: 'weight_coach',
                                    source: 'health',
                                });
                                d = buildToday(date);
                            } catch (_) {}
                        }
                        if (kvGet(key, null)) return;
                        const s2 = d.stepsSync || {};
                        if (d.steps === 0 && !s2.fresh) {
                            kvSet(key, Date.now());
                            const lastAgo = s2.lastStepSampleTs
                                ? `ข้อมูลก้าวล่าสุดเมื่อ ${bkkDate(s2.lastStepSampleTs)} ${bkkHm(s2.lastStepSampleTs)} น.`
                                : 'ยังไม่เคยได้รับข้อมูลก้าวเดิน';
                            notify({
                                title: '🔄 ก้าวเดินวันนี้ยังไม่อัปเดต',
                                text: `ระบบยังไม่ได้รับข้อมูลก้าวเดินของวันนี้จากมือถือ/Health Connect (${lastAgo}) — เปิดแอป Homelab หรือ Mi Fitness เพื่อซิงก์ก่อนนะครับ`,
                                tag: 'wl-steps-stale',
                            });
                            return;
                        }
                        kvSet(key, Date.now());
                        if (d.steps >= d.stepGoal * 0.6) return;
                        const need = d.stepGoal - d.steps;
                        notify({
                            title: '🚶 ออกไปเดินกันครับ',
                            text: `วันนี้ ${d.steps.toLocaleString()} ก้าว ขาดอีก ${need.toLocaleString()} ก้าว ≈ เดินเร็ว ${Math.ceil(need / 110)} นาที — เดินหลังมื้อเย็นช่วยคุมน้ำตาลด้วยครับ`,
                            tag: 'wl-steps',
                        });
                    } catch (err) {
                        logger.error('[WeightCoach] stepsNudge failed:', err.message);
                    }
                })();
            }
        }
        const waterSlots = Array.isArray(r.waterTimes) && r.waterTimes.length ? r.waterTimes : ['11:00', '15:00'];
        if (r.water) {
            waterSlots.forEach((slotHm, idx) => {
                if (!due(slotHm, now)) return;
                once(`water_${idx}`, date, () => {
                    const d = today();
                    const expect = d.targets.waterMl * ((idx + 1) / (waterSlots.length + 1));
                    if (d.water >= expect) return;
                    notify({ title: '💧 ดื่มน้ำหน่อยครับ', text: `วันนี้ดื่มไป ${d.water} / ${d.targets.waterMl} มล. — ความหิวบางทีคือความกระหายครับ`, tag: 'wl-water' });
                });
            });
        }
        if (due(r.dinnerNudge, now)) {
            once('dinner', date, () => {
                const d = today();
                if (d.meals.length >= 2) return;
                notify({ title: '🍽️ บันทึกมื้ออาหารวันนี้ด้วยครับ', text: `ตอนนี้บันทึกไว้ ${d.meals.length} มื้อ (${d.eaten.kcal} kcal) — ถ้ากินแล้วลืมถ่าย พิมพ์ชื่อเมนูก็ได้ครับ`, tag: 'wl-dinner' });
            });
        }
        if (due(r.eveningSummary, now)) {
            once('summary', date, () => {
                const d = today();
                if (!d.meals.length) return;
                const rem = d.remainingKcal;
                const pLeft = Math.max(0, Math.round(d.targets.protein - d.eaten.protein));
                const verdict = rem >= 0 ? `เหลือ ${rem} kcal ✅ อยู่ในเป้า` : `เกินเป้า ${-rem} kcal — ไม่เป็นไรครับ พรุ่งนี้กลับมาที่เป้าปกติ ไม่ต้องอดชดเชย`;
                notify({
                    title: '📊 สรุปวันนี้',
                    text: `กิน ${d.eaten.kcal}/${d.targets.kcal} kcal · ${verdict} · โปรตีน ${Math.round(d.eaten.protein)} ก.${pLeft ? ` (ขาด ${pLeft} ก. → นมจืด/ไข่ต้ม/อกไก่)` : ' ครบ 👍'} · เดิน ${d.steps.toLocaleString()} ก้าว`,
                    tag: 'wl-summary',
                });
            });
        }
        if (dow === 0 && due(r.weeklyReport, now)) {
            once('weekly', date, () => {
                const w = weeklyReport(date);
                const trend = w.trendDeltaKg == null ? 'ยังไม่มีน้ำหนักพอเทียบ' : (w.trendDeltaKg <= 0 ? `แนวโน้มลง ${Math.abs(w.trendDeltaKg)} กก. 🎉` : `แนวโน้มขึ้น ${w.trendDeltaKg} กก. — มาดูกันว่ามื้อไหนหลุด`);
                notify({
                    title: '🗓️ รายงานประจำสัปดาห์',
                    text: `${trend} · บันทึกอาหาร ${w.loggedDays}/7 วัน · อยู่ในเป้า ${w.onTargetDays} วัน · ออกกำลัง ${w.workouts} ครั้ง · เดินเฉลี่ย ${w.avgSteps.toLocaleString()} ก้าว/วัน`,
                    tag: 'wl-weekly',
                });
            });
        }
        // milestone ใหม่ → แจ้งฉลอง
        try {
            const d = today();
            const seen = new Set(kvGet('milestones_seen', []) || []);
            const fresh = d.progress.milestones.filter((m) => m.reached && !seen.has(m.key));
            if (fresh.length) {
                for (const m of fresh) seen.add(m.key);
                kvSet('milestones_seen', [...seen]);
                if (kvGet('milestones_init', false)) {
                    notify({ title: `${fresh[0].icon} ปลดล็อกเหรียญ: ${fresh[0].label}`, text: `ยอดเยี่ยมมากครับนายท่าน! ตอนนี้ ${d.progress.currentKg} กก. ลดไปแล้ว ${d.progress.lostKg} กก. — ไปต่อครับ`, tag: `wl-ms-${fresh[0].key}`, speak: true });
                }
            }
            if (!kvGet('milestones_init', false)) kvSet('milestones_init', true);
        } catch (_) {}
    }

    async function handle(req, res, p, url, { sendJson, readJsonBody }) {
        try {
            if (req.method === 'GET' && p === '/api/weight/today') {
                res.setHeader('Cache-Control', 'no-store');
                const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : bkkDate();
                sendJson(res, 200, buildToday(date));
                return true;
            }
            if (req.method === 'GET' && p === '/api/weight/settings') { sendJson(res, 200, { ok: true, settings: getSettings() }); return true; }
            if (req.method === 'POST' && p === '/api/weight/settings') {
                const body = await readJsonBody(req, 32 * 1024);
                sendJson(res, 200, { ok: true, settings: updateSettings(body || {}) });
                return true;
            }
            if (req.method === 'POST' && p === '/api/weight/estimate') {
                const body = await readJsonBody(req, 9 * 1024 * 1024);
                const out = body && body.image ? await estimateFromPhoto(body) : await estimateFromText(body || {});
                sendJson(res, out.ok ? 200 : 502, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/weight/meals') {
                const body = await readJsonBody(req, 64 * 1024);
                const meal = addMeal(body || {});
                fireMealHook(meal);
                sendJson(res, 200, { ok: true, meal });
                return true;
            }
            let m = p.match(/^\/api\/weight\/meals\/(\d+)$/);
            if (m && req.method === 'POST') {
                const body = await readJsonBody(req, 64 * 1024);
                sendJson(res, 200, { ok: true, meal: updateMeal(m[1], body || {}) });
                return true;
            }
            if (m && req.method === 'DELETE') { sendJson(res, 200, { ok: deleteMeal(m[1]) }); return true; }
            m = p.match(/^\/api\/weight\/photo\/(\d+)$/);
            if (m && req.method === 'GET') {
                const r = db().prepare('SELECT photo FROM wl_meals WHERE id = ?').get(Number(m[1]));
                if (!r || !r.photo) { sendJson(res, 404, { ok: false }); return true; }
                const buf = await fsp.readFile(path.join(PHOTO_DIR, r.photo)).catch(() => null);
                if (!buf) { sendJson(res, 404, { ok: false }); return true; }
                res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
                res.end(buf);
                return true;
            }
            if (req.method === 'POST' && p === '/api/weight/scale-ble') {
                if (!scaleTokenOk(req)) { sendJson(res, 401, { ok: false, error: 'bad scale token' }); return true; }
                const body = await readJsonBody(req, 256 * 1024);
                const saved = ingestScaleAdverts(body || {});
                for (const w of saved) {
                    notify({ title: `⚖️ เครื่องชั่งบันทึกแล้ว ${w.kg} กก.`, text: `บันทึกน้ำหนัก ${w.kg} กก. จากเครื่องชั่ง Xiaomi S400 อัตโนมัติแล้ว`, tag: 'wl-scale' });
                    fireWeightHook(w);
                }
                sendJson(res, 200, { ok: true, saved: saved.length });
                return true;
            }
            if (req.method === 'POST' && p === '/api/weight/weights') {
                const body = await readJsonBody(req, 8 * 1024);
                const weight = addWeight(body || {});
                fireWeightHook(weight);
                sendJson(res, 200, { ok: true, weight });
                return true;
            }
            m = p.match(/^\/api\/weight\/weights\/(\d+)$/);
            if (m && req.method === 'DELETE') { sendJson(res, 200, { ok: deleteWeight(m[1]) }); return true; }
            if (req.method === 'GET' && p === '/api/weight/weights') {
                sendJson(res, 200, { ok: true, rows: db().prepare('SELECT * FROM wl_weights ORDER BY ts DESC LIMIT 400').all() });
                return true;
            }
            if (req.method === 'POST' && p === '/api/weight/workouts') {
                const body = await readJsonBody(req, 8 * 1024);
                sendJson(res, 200, { ok: true, workout: addWorkout(body || {}) });
                return true;
            }
            m = p.match(/^\/api\/weight\/workouts\/(\d+)$/);
            if (m && req.method === 'DELETE') { sendJson(res, 200, { ok: deleteWorkout(m[1]) }); return true; }
            if (req.method === 'POST' && p === '/api/weight/water') {
                const body = await readJsonBody(req, 4 * 1024);
                sendJson(res, 200, { ok: true, water: addWater(body && body.ml) });
                return true;
            }
            if (req.method === 'GET' && p === '/api/weight/weekly') { sendJson(res, 200, { ok: true, report: weeklyReport() }); return true; }
            if (req.method === 'GET' && p === '/api/weight/plan') {
                const s = getSettings();
                sendJson(res, 200, { ok: true, phases: STRENGTH_PHASES, current: strengthPlanFor(s), tips: COACH_TIPS });
                return true;
            }
            if (req.method === 'POST' && p === '/api/weight/test-notify') {
                notify({ title: '🧪 ทดสอบแจ้งเตือนโค้ชลดน้ำหนัก', text: 'ถ้าเห็นข้อความนี้ การแจ้งเตือนทำงานปกติครับ', tag: 'wl-test' });
                sendJson(res, 200, { ok: true });
                return true;
            }
            sendJson(res, 404, { ok: false, error: 'not found' });
        } catch (err) {
            sendJson(res, 400, { ok: false, error: err.message });
        }
        return true;
    }

    /** สรุปสั้นสำหรับวาฮิด (voice/chat tool) */
    function brief() {
        const d = buildToday();
        return {
            date: d.date, targetKcal: d.targets.kcal, eatenKcal: d.eaten.kcal, remainingKcal: d.remainingKcal,
            proteinTarget: d.targets.protein, proteinEaten: d.eaten.protein, meals: d.meals.map((m) => `${m.time} ${m.title} ${m.kcal}kcal`),
            steps: d.steps, stepGoal: d.stepGoal, water: d.water, currentKg: d.progress.currentKg, lostKg: d.progress.lostKg,
            goalKg: d.progress.goalKg, eta: d.progress.eta, streak: d.progress.streak, workoutToday: d.strength.isToday, workedOut: d.workouts.length > 0,
        };
    }

    /** เครื่องมือเสียง/แชทของวาฮิด: weight_coach */
    async function tool(args = {}) {
        const action = String(args.action || 'status');
        const hc = getHealthCoach && getHealthCoach();
        if (action === 'log_meal') {
            const est = await estimateFromText({ text: args.text || '' });
            if (!est.ok) return { ok: false, error: est.error };
            const meal = addMeal({ title: est.title, items: est.items, mealType: args.meal_type, source: 'voice', aiModel: est.model, confidence: est.confidence });
            fireMealHook(meal);
            const b = brief();
            return { ok: true, saved: `${meal.title} ${meal.kcal} kcal โปรตีน ${meal.protein} ก.`, remainingKcal: b.remainingKcal, proteinLeft: Math.max(0, Math.round(b.proteinTarget - b.proteinEaten)), tip: est.tip };
        }
        if (action === 'log_weight') {
            const w = addWeight({ kg: args.kg });
            fireWeightHook(w);
            const b = brief();
            return { ok: true, saved: `${w.kg} กก.`, trendKg: b.currentKg, lostKg: b.lostKg, goalKg: b.goalKg, eta: b.eta };
        }
        if (action === 'log_water') return { ok: true, waterMl: addWater(args.ml || 250) };
        if (action === 'log_workout') {
            addWorkout({ kind: args.kind || 'strength', minutes: args.minutes });
            return { ok: true, saved: true };
        }
        if (action === 'workout_plan') {
            const p = strengthPlanFor(getSettings());
            return { ok: true, week: p.week, phase: p.name, sets: p.sets, isWorkoutDay: p.isToday, exercises: p.exercises.map((x) => `${x.name} ${p.sets}×${x.reps}`) };
        }
        if (action === 'ai_coach' && hc && typeof hc.buildDashboard === 'function') {
            const dash = hc.buildDashboard();
            return {
                ok: true,
                readinessScore: dash.readiness.score,
                grade: dash.readiness.grade,
                topRisks: dash.risks.slice(0, 3).map((r) => `${r.title}: ${r.metric}`),
                headline: dash.aiAnalysis && dash.aiAnalysis.headline,
                nextActionNow: dash.aiAnalysis && dash.aiAnalysis.nextActionNow,
                toughLoveWarning: dash.aiAnalysis && dash.aiAnalysis.toughLoveWarning,
                sleepAvgBedtime: dash.forensics.sleep.avgBedtimeHm,
                sleepDebtHours7d: dash.forensics.sleep.sleepDebtHours7d,
                ...brief(),
            };
        }
        if (action === 'craving_sos' && hc && typeof hc.cravingSos === 'function') {
            return await hc.cravingSos({ craving: args.craving || args.text || '' });
        }
        if (action === 'habits' && hc && typeof hc.listHabits === 'function') {
            const hs = hc.listHabits();
            return { ok: true, done: hs.filter((x) => x.doneToday).length, total: hs.length, habits: hs.map((x) => ({ key: x.key, title: x.title, done: x.doneToday, streak: x.streak })) };
        }
        if (action === 'log_habit' && hc && typeof hc.toggleHabit === 'function') {
            return hc.toggleHabit({ habitKey: args.habit_key || args.text || '', done: true });
        }
        return { ok: true, ...brief(), tip: tipOfDay() };
    }

    function start() {
        stop();
        const run = () => { try { tick(); } catch (err) { logger.error('[WeightCoach] tick failed:', err.message); } };
        const first = setTimeout(() => { run(); cleanupOrphanPhotos(); }, 60000);
        timer = setInterval(run, 5 * 60000);
        timer._flush = setInterval(() => { try { const w = flushScalePending(); if (w) { notify({ title: `⚖️ เครื่องชั่งบันทึกแล้ว ${w.kg} กก.`, text: `บันทึกน้ำหนัก ${w.kg} กก. จากเครื่องชั่ง Xiaomi S400 อัตโนมัติแล้ว`, tag: 'wl-scale' }); fireWeightHook(w); } } catch (_) {} }, 10000);
        timer._flush.unref && timer._flush.unref();
        first.unref && first.unref();
        timer.unref && timer.unref();
        timer._first = first;
    }
    function stop() {
        if (timer) { clearTimeout(timer._first); clearInterval(timer._flush); clearInterval(timer); }
        timer = null;
    }

    return { handle, start, stop, tick, brief, notify, tool, ingestScaleBlePayload, fireWeightHook, scaleBleStatus };
}

module.exports = {
    createWeightCoachManager,
    DEFAULT_SETTINGS,
    STRENGTH_PHASES,
    ACTIVITY_LEVELS,
    PACES,
    getSettings,
    updateSettings,
    resetSettings,
    sanitizeSettings,
    computeTargets,
    adaptiveTdee,
    bmrMifflin,
    weightSeries,
    addWeight,
    deleteWeight,
    scaleStatus,
    scaleBleStatus,
    decodeMiBeacon,
    parseS400Object,
    bodyComposition,
    ingestScaleAdverts,
    ingestScaleBlePayload,
    flushScalePending,
    addMeal,
    updateMeal,
    deleteMeal,
    listMeals,
    addWorkout,
    addWater,
    buildToday,
    weeklyReport,
    estimateFromPhoto,
    estimateFromText,
    bkkDate,
};
