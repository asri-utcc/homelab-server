'use strict';

/**
 * health-ai-coach.js
 * -----------------------------------------------------------------------------
 * Wahid Bio-Coach OS — AI Health, Metabolic & Weight-Loss Behavioral Engine
 *
 * รวมข้อมูลสุขภาพทั้งหมดของนายท่านจากทุกแหล่งใน personal-vault.db:
 *   - REDMI Watch 6 / Health Connect (ก้าวเดิน, ระยะทาง, การนอน+ช่วงหลับ, ชีพจร, แคลอรี, SpO2, HRV)
 *   - Xiaomi S400 Smart Scale BLE (น้ำหนัก, แนวโน้ม EWMA, 12 ค่าองค์ประกอบร่างกาย)
 *   - Weight Coach (มื้ออาหาร, แคลอรี, มาโคร, น้ำดื่ม, โปรแกรมเวท 12 สัปดาห์, สตรีค)
 *   - GPS / Saved Places / Driving State (ป้องกันการโทรกวนขณะขับรถ, รู้ว่าอยู่บ้านหรือข้างนอก)
 *   - Proactive Intervention & Call Engine (Push / Voice TTS / Telegram / โทรหานายท่านผ่าน voiceCall)
 *   - Gemini 2.5 Flash AI Behavioral Coach (วิเคราะห์รากพฤติกรรม, แผนอาหารฮาลาลไทย-ใต้, โหมด SOS หิวดึก)
 */

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const personalDb = require('./personal-db-manager');
const weightCoachMod = require('./weight-coach-manager');
const healthScience = require('./health-science-engine');
const { createHealthAvatarGamify } = require('./health-avatar-gamify');
const personaManager = require('./persona-manager');

const GEMINI_DIR = process.env.HOMELAB_DATA_DIR
    || (fs.existsSync('/home/dev/.gemini') ? '/home/dev/.gemini' : path.join(require('os').homedir(), '.gemini'));
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const AI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.1-flash-lite'];
const TELEGRAM_SCRIPT = '/home/dev/projects/notify-telegram.py';
const TZ_OFFSET_MS = 7 * 3600000;
const KCAL_PER_KG = 7700;

// ── Time helpers (Asia/Bangkok) ──────────────────────────────────────────────
function bkkDate(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).toISOString().slice(0, 10);
}
function bkkHm(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).toISOString().slice(11, 16);
}
function bkkDow(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).getUTCDay();
}
function addDays(date, n) {
    return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}
function dayStartTs(date) {
    return Date.parse(`${date}T00:00:00Z`) - TZ_OFFSET_MS;
}
function addMinutesHm(hm, add) {
    if (!/^\d{2}:\d{2}$/.test(String(hm || ''))) return '';
    const [h, m] = hm.split(':').map(Number);
    const total = ((h * 60 + m + add) % 1440 + 1440) % 1440;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
function isHmInWindow(nowHm, targetHm, windowMin = 45) {
    if (!/^\d{2}:\d{2}$/.test(String(targetHm || ''))) return false;
    const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
    const n = toMin(nowHm);
    const t = toMin(targetHm);
    const diff = (n - t + 1440) % 1440;
    return diff >= 0 && diff < windowMin;
}
function round(v, d = 0) {
    if (v == null || !Number.isFinite(Number(v))) return null;
    return Math.round(Number(v) * (10 ** d)) / (10 ** d);
}
function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Convert timestamp to Bangkok hour-of-day (0..24) and shifted circadian hour (18:00 -> 18, 01:30 -> 25.5, 04:00 -> 28)
function bkkHourFloat(ts) {
    const d = new Date(ts + TZ_OFFSET_MS);
    return d.getUTCHours() + d.getUTCMinutes() / 60;
}
function toCircadianHour(ts) {
    const h = bkkHourFloat(ts);
    return h < 14 ? h + 24 : h;
}
function formatCircadianHm(shiftedHour) {
    if (shiftedHour == null || !Number.isFinite(shiftedHour)) return null;
    const h24 = ((shiftedHour % 24) + 24) % 24;
    const h = Math.floor(h24);
    const m = Math.round((h24 - h) * 60) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ── Default Habit Contracts (Tailored to real weight-loss bottlenecks) ───────
const DEFAULT_HABITS = [
    {
        key: 'sleep_before_0030',
        title: 'เข้านอนก่อน 00:30 น. (คุมฮอร์โมนหิว Ghrelin)',
        icon: '🌙',
        category: 'sleep',
        trigger_cue: 'เวลา 23:30 น. หลังวาฮิดเตือน',
        replacement: 'วางมือถือห่างเตียง หรี่ไฟ หายใจช้าๆ แทนการไถหน้าจอจนตี 2–4',
        target_time: '23:30',
        points: 20,
        sort_order: 1,
    },
    {
        key: 'water_before_meal',
        title: 'ดื่มน้ำเปล่า 1 แก้ว (300 มล.) ก่อนอาหารทุกมื้อ',
        icon: '💧',
        category: 'hydration',
        trigger_cue: 'ก่อนตักอาหารคำแรก',
        replacement: 'ดื่มน้ำเปล่าเต็มแก้วรอ 3 นาที ช่วยลดปริมาณข้าวได้ 15–20%',
        target_time: '12:00',
        points: 10,
        sort_order: 2,
    },
    {
        key: 'protein_first',
        title: 'กินโปรตีนและผักก่อนข้าวทุกมื้อ',
        icon: '🥩',
        category: 'nutrition',
        trigger_cue: 'เมื่ออาหารวางตรงหน้า',
        replacement: 'เริ่มจากเนื้อสัตว์/ไก่/ปลา/ไข่และผักก่อน ลดน้ำตาลพุ่งและอิ่มนานกว่าเดิม',
        target_time: '12:30',
        points: 15,
        sort_order: 3,
    },
    {
        key: 'photo_every_meal',
        title: 'ถ่ายรูปหรือบันทึกอาหารก่อนกินทุกมื้อ',
        icon: '📸',
        category: 'tracking',
        trigger_cue: 'ทุกครั้งที่จะเริ่มกินหรือดื่มของหวาน',
        replacement: 'หยิบมือถือถ่ายรูปก่อนกินเสมอ (5 วินาที) เพื่อให้เห็นแคลอรีจริงก่อนกลืน',
        target_time: '13:00',
        points: 15,
        sort_order: 4,
    },
    {
        key: 'walk_after_dinner',
        title: 'เดินย่อยเบาๆ หลังมื้อเย็นอย่างน้อย 15 นาที',
        icon: '🚶',
        category: 'movement',
        trigger_cue: 'หลังกินมื้อเย็นเสร็จ',
        replacement: 'ลุกเดินทันทีแทนการนั่งแช่หรือเอนนอน ช่วยดึงน้ำตาลเข้ากล้ามเนื้อ',
        target_time: '19:30',
        points: 15,
        sort_order: 5,
    },
    {
        key: 'kitchen_closed_2030',
        title: 'ปิดครัวหลัง 20:30 น. (ดื่มได้เฉพาะน้ำเปล่า/ชาไม่หวาน)',
        icon: '🚫',
        category: 'fasting',
        trigger_cue: 'เมื่อรู้สึกหิวดึกหรืออยากของหวานหลัง 20:30 น.',
        replacement: 'เปิดโหมด Craving SOS หายใจ 60 วินาที + ดื่มน้ำเปล่า เปิดโหมดเผาผลาญไขมันตอนหลับ',
        target_time: '20:30',
        points: 20,
        sort_order: 6,
    },
];

// ── Complete Animated Exercise Catalog (Phases 1–3, 18 Knee-Safe Exercises) ─
const EXERCISE_GUIDES = [
    // Phase 1 (Weeks 1–4)
    { animKey: 'chair_squat', phase: 1, idx: 0, name: 'ลุก-นั่งเก้าอี้ (Chair Squat)', reps: '10 ครั้ง', sets: 2, restSec: 60, tempo: 'ลงช้า 3 วิ · แตะเบาๆ · ขึ้น 1 วิ', muscles: ['ต้นขาด้านหน้า', 'สะโพก', 'แกนกลาง'], kneeSafe: 'เก้าอี้ช่วยจำกัดมุมงอเข่าและรับน้ำหนัก ป้องกันแรงกระแทกข้อเข่า', breath: 'หายใจเข้าตอนนั่งลง · เป่าออกตอนดันตัวขึ้น', kcalPerSet: 14, mistake: 'ห้ามทิ้งก้นกระแทกเก้าอี้ และอย่าปล่อยเข่าหุบเข้าหากัน' },
    { animKey: 'wall_pushup', phase: 1, idx: 1, name: 'วิดพื้นกับผนัง (Wall Push-up)', reps: '10 ครั้ง', sets: 2, restSec: 60, tempo: 'ลง 2 วิ · ค้าง 1 วิ · ดันออก 1 วิ', muscles: ['หน้าอก', 'หัวไหล่', 'หลังแขน'], kneeSafe: 'ยืนตัวตรง ลดภาระข้อมือและข้อเข่า 100% เหมาะสำหรับช่วงเริ่มต้น', breath: 'หายใจเข้าตอนโน้มอกเข้าผนัง · เป่าออกตอนดันกลับ', kcalPerSet: 10, mistake: 'อย่าแอ่นหลังล่าง เกร็งหน้าท้องให้ลำตัวตรงเป็นแผ่นไม้' },
    { animKey: 'glute_bridge', phase: 1, idx: 2, name: 'ยกสะโพก (Glute Bridge)', reps: '12 ครั้ง', sets: 2, restSec: 60, tempo: 'ยก 1 วิ · บีบก้นค้าง 2 วิ · ลง 2 วิ', muscles: ['สะโพก (Glutes)', 'ต้นขาหลัง', 'หลังล่าง'], kneeSafe: 'นอนหงายไร้แรงกดข้อเข่า ช่วยสร้างกล้ามสะโพกพยุงเข่าเวลาเดิน', breath: 'เป่าออกตอนยกสะโพกขึ้น · หายใจเข้าตอนวางลง', kcalPerSet: 12, mistake: 'อย่ายกสูงจนหลังล่างแอ่น ให้ดันด้วยส้นเท้าและบีบก้น' },
    { animKey: 'bent_row', phase: 1, idx: 3, name: 'ดึงเป้/ขวดน้ำ (Bent-over Row)', reps: '10 ครั้ง/ข้าง', sets: 2, restSec: 60, tempo: 'ดึงขึ้น 1 วิ · บีบสะบัก 1 วิ · ลง 2 วิ', muscles: ['หลังบน', 'สะบัก', 'หน้าแขน'], kneeSafe: 'มืออีกข้างยันโต๊ะพยุงน้ำหนักตัว ไม่ปวดหลังล่าง', breath: 'เป่าออกตอนดึงศอกขึ้นข้างลำตัว · หายใจเข้าตอนปล่อยลง', kcalPerSet: 13, mistake: 'อย่ากระชากด้วยไหล่ ให้ดึงศอกเฉียงไปทางสะโพก' },
    { animKey: 'dead_bug', phase: 1, idx: 4, name: 'Dead Bug (สร้างแกนกลาง)', reps: '8 ครั้ง/ข้าง', sets: 2, restSec: 60, tempo: 'เหยียดช้า 3 วิ · กลับช้า 2 วิ', muscles: ['หน้าท้องชั้นลึก', 'แกนกลางลำตัว'], kneeSafe: 'นอนหงาย ปลอดภัยต่อหลังล่างและเข่ากว่าการซิทอัพมาก', breath: 'เป่าลมออกยาวๆ ระหว่างเหยียดแขน-ขาตรงข้ามกัน', kcalPerSet: 10, mistake: 'หลังล่างต้องแนบพื้นตลอดเวลา ถ้าหลังลอยให้เหยียดขาสั้นลง' },
    { animKey: 'farmer_carry', phase: 1, idx: 5, name: 'ถือของเดิน (Farmer Carry)', reps: '40 ก้าว', sets: 2, restSec: 60, tempo: 'เดินมั่นคง ยืดอก ไหล่ไม่ห่อ', muscles: ['แกนกลาง', 'แขน-มือ', 'ขาและหัวใจ'], kneeSafe: 'เดินราบสม่ำเสมอ เพิ่มการเผาผลาญทั้งตัวแบบแรงกระแทกต่ำ', breath: 'หายใจสม่ำเสมอ ไม่กลั้นหายใจขณะเดิน', kcalPerSet: 18, mistake: 'อย่าเอนตัวไปข้างใดข้างหนึ่ง ถือน้ำหนักสองข้างให้สมดุล' },

    // Phase 2 (Weeks 5–8)
    { animKey: 'goblet_squat', phase: 2, idx: 0, name: 'ลุก-นั่งเก้าอี้ถือขวดน้ำ (Goblet Chair Squat)', reps: '12 ครั้ง', sets: 3, restSec: 70, tempo: 'ลง 3 วิ · ขึ้น 1 วิ', muscles: ['ต้นขาหน้า', 'สะโพก', 'หลังบน'], kneeSafe: 'ถือขวดน้ำชิดอกช่วยถ่วงสมดุลให้หลังตั้งตรงและลดแรงเฉือนเข่า', breath: 'หายใจเข้าลง · เป่าออกขึ้น', kcalPerSet: 18, mistake: 'อย่าปล่อยให้ขวดน้ำห่างอกจนตัวโน้มไปด้านหน้า' },
    { animKey: 'incline_pushup', phase: 2, idx: 1, name: 'วิดพื้นกับโต๊ะ (Incline Push-up)', reps: '10 ครั้ง', sets: 3, restSec: 70, tempo: 'ลง 2 วิ · ขึ้น 1 วิ', muscles: ['อกล่าง-กลาง', 'หัวไหล่', 'หลังแขน', 'แกนกลาง'], kneeSafe: 'มุมเอียงช่วยเพิ่มความท้าทายโดยไม่หนักเกินไปต่อข้อมือและไหล่', breath: 'หายใจเข้าลง · เป่าออกดันขึ้น', kcalPerSet: 14, mistake: 'เลือกโต๊ะที่มั่นคงไม่เลื่อน และกางศอกทำมุม 45° ไม่กาง 90°' },
    { animKey: 'single_leg_bridge', phase: 2, idx: 2, name: 'ยกสะโพกขาเดียว (Single-leg Bridge)', reps: '10 ครั้ง/ข้าง', sets: 3, restSec: 70, tempo: 'ยก 1 วิ · ค้าง 2 วิ · ลง 2 วิ', muscles: ['สะโพกเน้นทีละข้าง', 'ต้นขาหลัง', 'แกนกลาง'], kneeSafe: 'แก้สมดุลขาซ้าย-ขวาโดยไม่มีแรงกระแทกข้อเข่า', breath: 'เป่าออกตอนยกสะโพกขึ้น', kcalPerSet: 15, mistake: 'อย่าให้สะโพกข้างที่ลอยเอียงตก รักษาระดับให้ขนานพื้น' },
    { animKey: 'backpack_row', phase: 2, idx: 3, name: 'ดึงเป้ใส่ของ (Backpack Row)', reps: '12 ครั้ง', sets: 3, restSec: 70, tempo: 'ดึง 1 วิ · ค้าง 1 วิ · ลง 2 วิ', muscles: ['หลังกลาง', 'ปีกหลัง', 'แขน'], kneeSafe: 'ปรับน้ำหนักในเป้เพิ่มได้ทีละ 1 กก. ตามความแข็งแรง', breath: 'เป่าออกตอนดึงเป้ชิดลำตัว', kcalPerSet: 16, mistake: 'ห้ามโก่งหลัง พับสะโพกและเชิดอกไว้เสมอ' },
    { animKey: 'step_up', phase: 2, idx: 4, name: 'ก้าวขึ้นขั้นบันได (Step-up)', reps: '10 ครั้ง/ข้าง', sets: 3, restSec: 70, tempo: 'ก้าวขึ้นคุมจังหวะ · ลงช้า 2 วิ', muscles: ['ต้นขา', 'สะโพก', 'น่อง', 'ระบบหัวใจ'], kneeSafe: 'ใช้ขั้นเตี้ย (15–20 ซม.) จับราวช่วยทรงตัวได้ ถนอมเข่า', breath: 'เป่าออกตอนดันตัวขึ้นด้วยส้นเท้าหน้า', kcalPerSet: 20, mistake: 'อย่าใช้ขาหลังดีดส่งแรง ให้ขาบนเป็นตัวออกแรงดึงขึ้น' },
    { animKey: 'incline_plank', phase: 2, idx: 5, name: 'แพลงก์กับโต๊ะ (Incline Plank)', reps: '30 วินาที', sets: 3, restSec: 60, tempo: 'ค้างนิ่ง เกร็งหน้าท้องและก้น', muscles: ['แกนกลางรอบตัว', 'ไหล่', 'หลัง'], kneeSafe: 'ลดแรงกดหลังล่างกว่าแพลงก์พื้น เหมาะกับช่วงลดพุง', breath: 'หายใจลึกสม่ำเสมอ ห้ามกลั้นหายใจ', kcalPerSet: 12, mistake: 'อย่าปล่อยสะโพกห้อยตกหรือโด่งสูงเกินไป' },

    // Phase 3 (Weeks 9–12)
    { animKey: 'backpack_squat', phase: 3, idx: 0, name: 'สควอทเป้ลงต่ำ (Backpack Squat)', reps: '10 ครั้ง', sets: 3, restSec: 80, tempo: 'ลง 3 วิ · แตะเก้าอี้ · ขึ้น 1 วิ', muscles: ['ต้นขาทั้งหมด', 'สะโพก', 'แกนกลาง'], kneeSafe: 'วางเก้าอี้ไว้ด้านหลังเป็นตัวเช็กความลึกและกันพลาด', breath: 'หายใจเข้าลง · เป่าออกดันขึ้น', kcalPerSet: 24, mistake: 'รักษาน้ำหนักลงกลางเท้าและส้นเท้า อย่าเขย่งปลายเท้า' },
    { animKey: 'floor_pushup', phase: 3, idx: 1, name: 'วิดพื้นเข่า/พื้นจริง (Knee/Floor Push-up)', reps: '8–12 ครั้ง', sets: 3, restSec: 80, tempo: 'ลง 2 วิ · ขึ้น 1 วิ', muscles: ['หน้าอก', 'ไหล่', 'หลังแขน', 'แกนกลาง'], kneeSafe: 'รองเข่าด้วยผ้าขนหนูพับหนาถ้ารู้สึกเจ็บหัวเข่า', breath: 'หายใจเข้าลง · เป่าออกขึ้น', kcalPerSet: 18, mistake: 'ลำตัวจากหัวถึงเข่า/เท้าต้องเป็นเส้นตรงเดียว' },
    { animKey: 'rdl', phase: 3, idx: 2, name: 'Romanian Deadlift ถือเป้', reps: '10 ครั้ง', sets: 3, restSec: 80, tempo: 'พับสะโพกลง 3 วิ · ดันสะโพกขึ้น 1 วิ', muscles: ['ต้นขาหลัง (Hamstrings)', 'สะโพก', 'หลังล่าง'], kneeSafe: 'งอเข่าเล็กน้อยคงที่ เน้นพับข้อสะโพก แรงกระแทกเข่าต่ำมาก', breath: 'หายใจเข้าตอนพับลง · เป่าออกตอนดันสะโพกตรง', kcalPerSet: 20, mistake: 'ถือเป้ชิดหน้าขาตลอด อย่าหลังงอ' },
    { animKey: 'one_arm_row', phase: 3, idx: 3, name: 'ดึงเป้ 1 แขน (One-Arm Row)', reps: '12 ครั้ง/ข้าง', sets: 3, restSec: 75, tempo: 'ดึง 1 วิ · ค้าง 1 วิ · ลง 2 วิ', muscles: ['ปีกหลัง', 'สะบัก', 'แกนกลางต้านการบิด'], kneeSafe: 'วางมือข้างว่างบนเก้าอี้มั่นคงช่วยประคองหลัง', breath: 'เป่าออกตอนดึงเป้ขึ้น', kcalPerSet: 18, mistake: 'อย่าบิดลำตัวตามแรงดึง ให้ไหล่ขนานพื้น' },
    { animKey: 'reverse_lunge', phase: 3, idx: 4, name: 'ก้าวถอยหลังจับเก้าอี้ (Reverse Lunge)', reps: '8 ครั้ง/ข้าง', sets: 3, restSec: 80, tempo: 'ก้าวถอยลงช้า 2 วิ · ดันขึ้น 1 วิ', muscles: ['ต้นขา', 'สะโพก', 'การทรงตัว'], kneeSafe: 'ก้าวถอยหลังลดแรงเฉือนหัวเข่าหน้าได้ดีกว่าก้าวไปข้างหน้าชัดเจน', breath: 'หายใจเข้าลง · เป่าออกดันขึ้นด้วยขาหน้า', kcalPerSet: 22, mistake: 'อย่าให้เข่าหลังกระแทกพื้น จับพนักเก้าอี้ช่วยทรงตัวได้' },
    { animKey: 'side_plank', phase: 3, idx: 5, name: 'แพลงก์พื้น / Side Plank', reps: '30–40 วิ', sets: 3, restSec: 75, tempo: 'เกร็งเอว-ลำตัวตรง ค้างนิ่ง', muscles: ['เอวข้าง (Obliques)', 'แกนกลาง', 'ไหล่'], kneeSafe: 'งอเข่าล่างได้ถ้ายังหนักเกินไป ลดแรงกดไหล่และสะโพก', breath: 'หายใจเป็นจังหวะปกติ', kcalPerSet: 15, mistake: 'อย่าปล่อยสะโพกตกชิดพื้น ดันเอวขึ้นเป็นเส้นตรง' },
];

// ── Curated Halal Thai / Southern-Thai Low-Cal High-Protein Craving Swaps ───
const HALAL_SWAPS = [
    { category: 'sweet', cravingMatch: /ทุเรียน|เค้ก|ขนม|หวาน|ไอติม|ชานม|ชาเย็น|กาแฟ|โรตี|บัวลอย/i, name: 'โยเกิร์ตกรีกไม่หวาน + ฝรั่ง/แอปเปิลครึ่งลูก + อบเชย', kcal: 145, protein: 13, savesKcal: 360, why: 'ได้ความหวานธรรมชาติและโปรตีนสูง แทนน้ำตาล+กะทิที่พุ่งอินซูลิน' },
    { category: 'sweet', cravingMatch: /ชา|กาแฟ|น้ำอัดลม|โกโก้|เครื่องดื่ม/i, name: 'ชาชัก/อเมริกาโน่เย็น ไม่ใส่น้ำตาล + นมโปรตีนสูตรไม่หวาน', kcal: 90, protein: 12, savesKcal: 260, why: 'ตัดน้ำตาลข้นหวาน ~40 กรัมทิ้งทันที แต่ยังได้ความหอมมันและคาเฟอีน' },
    { category: 'savory', cravingMatch: /ข้าวหมก|ทอด|ไก่ทอด|ปาท่องโก๋|ข้าวเหนียว|คั่ว|ผัด|มัน|มาม่า/i, name: 'อกไก่ย่างขมิ้น/ไข่ต้ม 2 ฟอง + แตงกวา/ผักสด + ข้าวครึ่งทัพพี', kcal: 240, protein: 28, savesKcal: 520, why: 'โปรตีนแน่นอิ่มนาน 4 ชั่วโมง ตัดน้ำมันทอดและแป้งเกินออกเกินครึ่ง' },
    { category: 'late', cravingMatch: /หิวดึก|ดึก|กลางคืน|หิวมาก|อยากเคี้ยว/i, name: 'ไข่ต้ม 2 ฟอง (หรือไข่ขาว 3 ฟอง) + น้ำอุ่น/ชาคาโมมายล์ไม่หวาน', kcal: 140, protein: 13, savesKcal: 400, why: 'ย่อยง่าย ไม่รบกวนการหลั่ง Growth Hormone และไม่สะสมเป็นไขมันหน้าท้องตอนหลับ' },
    { category: 'general', cravingMatch: /.*/, name: 'นมถั่วเหลืองไม่หวาน/เวย์โปรตีน 1 แก้ว หรือ ปลาทูน่าในน้ำแร่ + ผักสด', kcal: 130, protein: 22, savesKcal: 350, why: 'ปิดความหิวด้วยโปรตีนล้วน คุมแคลอรีให้อยู่ในกรอบขาดดุลวันนี้ได้ทันที' },
];

const DIETARY_STYLES = {
    halal_southern: {
        label: 'ฮาลาลไทย-ใต้ 100% (ไม่มีหมู)',
        promptNote: 'มุสลิม ภาคใต้ (จ.นราธิวาส) — ต้องแนะนำอาหารฮาลาล 100% (ไก่ ปลา เนื้อ ไข่ ถั่ว ผัก อาหารใต้ฮาลาล) ห้ามมีหมูหรือแอลกอฮอล์เด็ดขาด',
    },
    halal_thai: {
        label: 'ฮาลาลไทยทั่วไป 100% (ไม่มีหมู)',
        promptNote: 'อาหารฮาลาลไทย 100% (ไก่ ปลา เนื้อ ไข่ เต้าหู้ ผัก) ห้ามมีหมูหรือแอลกอฮอล์เด็ดขาด',
    },
    low_carb_halal: {
        label: 'ฮาลาลคาร์บต่ำ / เน้นโปรตีนและผัก',
        promptNote: 'อาหารฮาลาลคาร์บต่ำ (Low-Carb Halal, ไม่มีหมู) ลดข้าวและน้ำตาล เน้นโปรตีนลีน ปลา ไก่ ไข่ ผักใบเขียว และไขมันดี',
    },
    high_protein_halal: {
        label: 'ฮาลาลโปรตีนสูง (สร้างกล้ามลดไขมัน)',
        promptNote: 'อาหารฮาลาลโปรตีนสูง (High-Protein Halal, ไม่มีหมู) เน้นอกไก่ ปลา เนื้อไม่ติดมัน ไข่ โยเกิร์ตกรีก นมโปรตีน',
    },
    general_thai: {
        label: 'อาหารไทยสุขภาพทั่วไป (ตามข้อจำกัด)',
        promptNote: 'อาหารไทยสุขภาพสมดุล เน้นต้ม นึ่ง ย่าง ลดทอด-หวาน-มัน',
    },
};

const SOS_BREATHING_PROTOCOLS = {
    '4-7-8': { key: '4-7-8', label: '4-7-8 ลดหิวดึก & หลับง่าย', inhaleSec: 4, holdSec: 7, exhaleSec: 8, hold2Sec: 0, rounds: 3 },
    'physiological-sigh': { key: 'physiological-sigh', label: 'Physiological Sigh (Stanford · ตัดความเครียดเร็วสุด)', inhaleSec: 3, holdSec: 1, exhaleSec: 6, hold2Sec: 0, doubleInhale: true, rounds: 5 },
    '4-4-4-4': { key: '4-4-4-4', label: '4-4-4-4 Box Breathing คุมสติ', inhaleSec: 4, holdSec: 4, exhaleSec: 4, hold2Sec: 4, rounds: 4 },
    '4-2-6': { key: '4-2-6', label: '4-2-6 ผ่อนคลายเร็ว (หายใจสบาย)', inhaleSec: 4, holdSec: 2, exhaleSec: 6, hold2Sec: 0, rounds: 4 },
};

const DEFAULT_COACH_SETTINGS = {
    enabled: true,
    callsEnabled: true,
    telegramEnabled: true,
    mirrorCallToTelegram: true,
    tone: 'firm_butler', // 'gentle' | 'firm_butler' | 'strict_coach'
    quietStart: '23:30',
    quietEnd: '06:30',
    bedtimeTarget: '23:30',
    lateBedtimeHm: '00:30',
    shortSleepMin: 360,
    minCallCooldownMin: 90,
    drivingGuard: true,
    drivingSpeedKmh: 20,
    activeDays: [0, 1, 2, 3, 4, 5, 6],
    pauseUntil: null,
    pauseReason: '',
    readinessWeights: {
        sleep: 25,
        circadian: 20,
        nutrition: 25,
        movement: 18,
        hydration: 12,
    },
    aiPreferences: {
        model: 'auto',
        dietaryStyle: 'halal_southern',
        avoidFoods: 'หมู, แอลกอฮอล์',
        favoriteFoods: 'อกไก่ย่างขมิ้น, ปลากะพงนึ่งมะนาว, ไข่ต้ม, ต้มยำปลา',
        healthConditions: 'ถนอมข้อเข่า',
        customInstruction: '',
    },
    uiPreferences: {
        animationMode: 'full',
        workoutSound: true,
        sosBreathing: '4-7-8',
        defaultTab: 'command',
        autoRefreshSec: 45,
    },
    triggers: {
        bedtimeGuard: { enabled: true, time: '23:30', channel: 'call', allowQuiet: true },
        morningAccountability: { enabled: true, time: '08:30', channel: 'call', shortSleepMin: 330 },
        mealLogRescue: { enabled: true, time: '14:30', channel: 'call' },
        stepRescue: { enabled: true, time: '17:45', channel: 'call', minStepPct: 50 },
        workoutCall: { enabled: true, offsetMin: 30, channel: 'call' },
        lateNightEatGuard: { enabled: true, afterHm: '21:00', channel: 'telegram' },
        calorieOverrun: { enabled: true, thresholdPct: 105, channel: 'push' },
        hydrationWatch: { enabled: true, times: ['10:30', '14:00', '16:30'], channel: 'push' },
        nightlyDigest: { enabled: true, time: '21:30', channel: 'telegram' },
    },
};

const COACH_PRESETS = [
    {
        id: 'discipline_cut',
        icon: '🔥',
        name: 'คุมเข้มลดน้ำหนักจริงจัง',
        summary: 'ขาดดุล 750 kcal · โปรตีนสูง 1.7 ก./กก. · วาฮิดโทรตามครบทุกจุดสำคัญ',
        weightPatch: { pace: 'standard', proteinPerKgGoal: 1.7, fatPct: 26, workoutDays: [1, 3, 5], remindersEnabled: true },
        coachPatch: {
            enabled: true, callsEnabled: true, telegramEnabled: true, pauseUntil: null, pauseReason: '',
            tone: 'strict_coach', minCallCooldownMin: 60, bedtimeTarget: '23:15',
            readinessWeights: { sleep: 22, circadian: 18, nutrition: 30, movement: 20, hydration: 10 },
            triggers: {
                bedtimeGuard: { enabled: true, time: '23:15', channel: 'call', allowQuiet: true },
                morningAccountability: { enabled: true, time: '08:30', channel: 'call', shortSleepMin: 360 },
                mealLogRescue: { enabled: true, time: '14:00', channel: 'call' },
                stepRescue: { enabled: true, time: '17:30', channel: 'call', minStepPct: 55 },
                workoutCall: { enabled: true, offsetMin: 20, channel: 'call' },
                lateNightEatGuard: { enabled: true, afterHm: '20:30', channel: 'call' },
                calorieOverrun: { enabled: true, thresholdPct: 102, channel: 'telegram' },
                hydrationWatch: { enabled: true, times: ['10:00', '13:30', '16:00', '18:30'], channel: 'push' },
                nightlyDigest: { enabled: true, time: '21:30', channel: 'telegram' },
            },
        },
    },
    {
        id: 'sleep_repair',
        icon: '🌙',
        name: 'แก้นอนดึก & คุมฮอร์โมนหิว',
        summary: 'เน้นดึงเวลานอนกลับก่อน 23:30 น. · ปิดครัว 20:00 น. · ถ่วงน้ำหนักการนอน 55%',
        weightPatch: { pace: 'gentle', proteinPerKgGoal: 1.6, fatPct: 28, remindersEnabled: true },
        coachPatch: {
            enabled: true, callsEnabled: true, telegramEnabled: true, pauseUntil: null, pauseReason: '',
            tone: 'firm_butler', bedtimeTarget: '23:00', quietStart: '23:00', quietEnd: '06:30', lateBedtimeHm: '00:00',
            readinessWeights: { sleep: 30, circadian: 25, nutrition: 22, movement: 13, hydration: 10 },
            triggers: {
                bedtimeGuard: { enabled: true, time: '23:00', channel: 'call', allowQuiet: true },
                morningAccountability: { enabled: true, time: '08:30', channel: 'telegram', shortSleepMin: 390 },
                mealLogRescue: { enabled: true, time: '14:30', channel: 'push' },
                stepRescue: { enabled: true, time: '17:45', channel: 'push', minStepPct: 45 },
                workoutCall: { enabled: true, offsetMin: 30, channel: 'push' },
                lateNightEatGuard: { enabled: true, afterHm: '20:00', channel: 'telegram' },
                calorieOverrun: { enabled: true, thresholdPct: 108, channel: 'push' },
                hydrationWatch: { enabled: true, times: ['10:30', '14:00', '16:30'], channel: 'push' },
                nightlyDigest: { enabled: true, time: '21:00', channel: 'telegram' },
            },
        },
    },
    {
        id: 'sustainable',
        icon: '🌱',
        name: 'สมดุลยั่งยืน (ไม่กดดัน)',
        summary: 'ขาดดุลสบายๆ 500 kcal · เน้น Push/Telegram โทรเฉพาะเตือนเข้านอน · โทนอบอุ่น',
        weightPatch: { pace: 'gentle', proteinPerKgGoal: 1.5, fatPct: 30, remindersEnabled: true },
        coachPatch: {
            enabled: true, callsEnabled: true, telegramEnabled: true, pauseUntil: null, pauseReason: '',
            tone: 'gentle', minCallCooldownMin: 180, bedtimeTarget: '23:30',
            readinessWeights: { sleep: 25, circadian: 20, nutrition: 25, movement: 18, hydration: 12 },
            triggers: {
                bedtimeGuard: { enabled: true, time: '23:30', channel: 'call', allowQuiet: true },
                morningAccountability: { enabled: true, time: '09:00', channel: 'push', shortSleepMin: 330 },
                mealLogRescue: { enabled: true, time: '15:00', channel: 'push' },
                stepRescue: { enabled: true, time: '18:00', channel: 'push', minStepPct: 45 },
                workoutCall: { enabled: true, offsetMin: 45, channel: 'push' },
                lateNightEatGuard: { enabled: true, afterHm: '21:30', channel: 'push' },
                calorieOverrun: { enabled: true, thresholdPct: 112, channel: 'push' },
                hydrationWatch: { enabled: true, times: ['11:00', '15:30'], channel: 'push' },
                nightlyDigest: { enabled: true, time: '21:30', channel: 'telegram' },
            },
        },
    },
    {
        id: 'fasting_mode',
        icon: '🕌',
        name: 'โหมดถือศีลอด / IF (จันทร์-พฤหัส)',
        summary: 'ปรับเวลาเตือนมื้อและน้ำให้เหมาะกับวันถือศีลอด · เปิดเตือนก่อนละศีลอด',
        weightPatch: { fastingDays: [1, 4], iftarTime: '17:40', pace: 'gentle', proteinPerKgGoal: 1.6, remindersEnabled: true },
        coachPatch: {
            enabled: true, callsEnabled: true, telegramEnabled: true, pauseUntil: null, pauseReason: '',
            tone: 'firm_butler',
            triggers: {
                bedtimeGuard: { enabled: true, time: '23:30', channel: 'call', allowQuiet: true },
                morningAccountability: { enabled: true, time: '09:00', channel: 'push', shortSleepMin: 330 },
                mealLogRescue: { enabled: false, time: '14:30', channel: 'off' },
                stepRescue: { enabled: true, time: '17:00', channel: 'push', minStepPct: 40 },
                workoutCall: { enabled: true, offsetMin: 30, channel: 'push' },
                lateNightEatGuard: { enabled: true, afterHm: '22:00', channel: 'push' },
                calorieOverrun: { enabled: true, thresholdPct: 108, channel: 'telegram' },
                hydrationWatch: { enabled: true, times: ['18:30', '20:30', '22:00'], channel: 'push' },
                nightlyDigest: { enabled: true, time: '22:00', channel: 'telegram' },
            },
        },
    },
    {
        id: 'vacation_pause',
        icon: '✈️',
        name: 'พักผ่อน / เดินทาง (พักเตือน 48 ชม.)',
        summary: 'งดโทรและแจ้งเตือนอัตโนมัติชั่วคราว 48 ชม. และกลับมาเปิดเองอัตโนมัติ',
        weightPatch: {},
        coachPatch: {
            pauseHours: 48,
            pauseReason: 'travel',
        },
    },
];

// ── SQLite Schema ────────────────────────────────────────────────────────────
let schemaReady = false;
function db() {
    const d = personalDb.ensureDb();
    if (!schemaReady) {
        d.exec(`
            CREATE TABLE IF NOT EXISTS hc_habits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT UNIQUE,
                title TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT '✅',
                category TEXT NOT NULL DEFAULT 'general',
                trigger_cue TEXT DEFAULT '',
                replacement TEXT DEFAULT '',
                target_time TEXT DEFAULT '',
                points INTEGER NOT NULL DEFAULT 15,
                active INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 10,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS hc_habit_logs (
                date TEXT NOT NULL,
                habit_id INTEGER NOT NULL,
                done INTEGER NOT NULL DEFAULT 1,
                ts INTEGER NOT NULL,
                note TEXT DEFAULT '',
                PRIMARY KEY (date, habit_id)
            );
            CREATE INDEX IF NOT EXISTS idx_hc_habit_logs_date ON hc_habit_logs(date);
            CREATE TABLE IF NOT EXISTS hc_ai_analyses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT NOT NULL,
                ts INTEGER NOT NULL,
                model TEXT NOT NULL DEFAULT '',
                readiness_score INTEGER DEFAULT NULL,
                grade TEXT DEFAULT '',
                summary_json TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_hc_ai_date ON hc_ai_analyses(date, ts DESC);
            CREATE TABLE IF NOT EXISTS hc_interventions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                date TEXT NOT NULL,
                trigger_key TEXT NOT NULL,
                tier TEXT NOT NULL DEFAULT 'nudge',
                channel TEXT NOT NULL DEFAULT 'push',
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                call_id TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'sent',
                meta_json TEXT DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_hc_int_ts ON hc_interventions(ts DESC);
            CREATE TABLE IF NOT EXISTS hc_chat_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                meta_json TEXT DEFAULT '{}'
            );
            CREATE TABLE IF NOT EXISTS hc_kv (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS hc_if_then_plans (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT UNIQUE,
                category TEXT NOT NULL DEFAULT 'general',
                icon TEXT NOT NULL DEFAULT '🛡️',
                if_trigger TEXT NOT NULL,
                then_action TEXT NOT NULL,
                wins_count INTEGER NOT NULL DEFAULT 0,
                last_win_date TEXT DEFAULT '',
                active INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL
            );
        `);
        const cnt = d.prepare('SELECT COUNT(*) AS c FROM hc_habits').get().c;
        if (cnt === 0) {
            const ins = d.prepare(`INSERT OR IGNORE INTO hc_habits
                (key, title, icon, category, trigger_cue, replacement, target_time, points, active, sort_order, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`);
            const now = Date.now();
            for (const h of DEFAULT_HABITS) {
                ins.run(h.key, h.title, h.icon, h.category, h.trigger_cue, h.replacement, h.target_time, h.points, h.sort_order, now);
            }
        }
        const ifCnt = d.prepare('SELECT COUNT(*) AS c FROM hc_if_then_plans').get().c;
        if (ifCnt === 0) {
            const insIf = d.prepare(`INSERT OR IGNORE INTO hc_if_then_plans
                (key, category, icon, if_trigger, then_action, wins_count, last_win_date, active, created_at)
                VALUES (?, ?, ?, ?, ?, 0, '', 1, ?)`);
            const now = Date.now();
            for (const p of healthScience.DEFAULT_IF_THEN_PLANS) {
                insIf.run(p.key, p.category, p.icon, p.if_trigger, p.then_action, now);
            }
        }
        schemaReady = true;
    }
    return d;
}

function listIfThenPlans() {
    const today = bkkDate();
    return db().prepare('SELECT * FROM hc_if_then_plans WHERE active = 1 ORDER BY id ASC').all().map((r) => ({
        id: r.id,
        key: r.key,
        category: r.category,
        icon: r.icon,
        ifTrigger: r.if_trigger,
        thenAction: r.then_action,
        winsCount: r.wins_count || 0,
        wonToday: r.last_win_date === today,
        lastWinDate: r.last_win_date || '',
    }));
}

function addIfThenPlan({ ifTrigger, thenAction, category = 'general', icon = '🛡️' } = {}) {
    const trig = String(ifTrigger || '').trim().slice(0, 200);
    const act = String(thenAction || '').trim().slice(0, 260);
    if (!trig || !act) throw new Error('กรุณากรอกทั้งเงื่อนไข "ถ้า..." และแผนรับมือ "แล้วจะ..." ครับ');
    const key = `custom_ifthen_${Date.now().toString(36)}`;
    const info = db().prepare(`INSERT INTO hc_if_then_plans
        (key, category, icon, if_trigger, then_action, wins_count, last_win_date, active, created_at)
        VALUES (?, ?, ?, ?, ?, 0, '', 1, ?)`)
        .run(key, String(category || 'general').slice(0, 24), String(icon || '🛡️').slice(0, 8), trig, act, Date.now());
    return { ok: true, id: Number(info.lastInsertRowid), plans: listIfThenPlans() };
}

function winIfThenPlan(id) {
    const row = db().prepare('SELECT * FROM hc_if_then_plans WHERE id = ? AND active = 1').get(Number(id));
    if (!row) throw new Error('ไม่พบแผน If-Then นี้ครับ');
    const today = bkkDate();
    db().prepare('UPDATE hc_if_then_plans SET wins_count = wins_count + 1, last_win_date = ? WHERE id = ?').run(today, row.id);
    return { ok: true, id: row.id, winsCount: (row.wins_count || 0) + 1, plans: listIfThenPlans() };
}

function deleteIfThenPlan(id) {
    const info = db().prepare('UPDATE hc_if_then_plans SET active = 0 WHERE id = ?').run(Number(id));
    return info.changes > 0;
}

function kvGet(key, def = null) {
    const r = db().prepare('SELECT value FROM hc_kv WHERE key = ?').get(key);
    if (!r) return def;
    try { return JSON.parse(r.value); } catch (_) { return def; }
}
function kvSet(key, value) {
    db().prepare('INSERT INTO hc_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
        .run(key, JSON.stringify(value), Date.now());
}

// ── Coach Settings ───────────────────────────────────────────────────────────
function hmToCircadianHour(hm, def = 24.5) {
    if (!/^\d{2}:\d{2}$/.test(String(hm || ''))) return def;
    const [h, m] = String(hm).split(':').map(Number);
    const f = h + m / 60;
    return f < 14 ? f + 24 : f;
}

function getCoachSettings() {
    const saved = kvGet('coach_settings', {}) || {};
    const triggers = {};
    for (const [k, defVal] of Object.entries(DEFAULT_COACH_SETTINGS.triggers)) {
        triggers[k] = { ...defVal, ...((saved.triggers && saved.triggers[k]) || {}) };
    }
    const readinessWeights = { ...DEFAULT_COACH_SETTINGS.readinessWeights, ...(saved.readinessWeights || {}) };
    const aiPreferences = { ...DEFAULT_COACH_SETTINGS.aiPreferences, ...(saved.aiPreferences || {}) };
    const uiPreferences = { ...DEFAULT_COACH_SETTINGS.uiPreferences, ...(saved.uiPreferences || {}) };
    const activeDays = Array.isArray(saved.activeDays)
        ? [...new Set(saved.activeDays.map(Number).filter((x) => x >= 0 && x <= 6))].sort()
        : [...DEFAULT_COACH_SETTINGS.activeDays];
    return {
        ...DEFAULT_COACH_SETTINGS,
        ...saved,
        activeDays,
        readinessWeights,
        aiPreferences,
        uiPreferences,
        triggers,
    };
}

function isPausedNow(settings = getCoachSettings(), nowMs = Date.now()) {
    const until = Number(settings && settings.pauseUntil);
    return Number.isFinite(until) && until > nowMs;
}

function updateCoachSettings(patch = {}) {
    const cur = getCoachSettings();
    const next = {
        ...cur,
        activeDays: [...cur.activeDays],
        readinessWeights: { ...cur.readinessWeights },
        aiPreferences: { ...cur.aiPreferences },
        uiPreferences: { ...cur.uiPreferences },
        triggers: { ...cur.triggers },
    };
    const hmOk = (v, def) => (/^\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : def);
    const chanOk = (v, def) => (['push', 'telegram', 'call', 'off'].includes(v) ? v : def);
    const clampInt = (v, lo, hi, def) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : def;
    };

    if ('enabled' in patch) next.enabled = !!patch.enabled;
    if ('callsEnabled' in patch) next.callsEnabled = !!patch.callsEnabled;
    if ('telegramEnabled' in patch) next.telegramEnabled = !!patch.telegramEnabled;
    if ('mirrorCallToTelegram' in patch) next.mirrorCallToTelegram = !!patch.mirrorCallToTelegram;
    if ('drivingGuard' in patch) next.drivingGuard = !!patch.drivingGuard;
    if ('drivingSpeedKmh' in patch) next.drivingSpeedKmh = clampInt(patch.drivingSpeedKmh, 10, 80, next.drivingSpeedKmh);
    if ('tone' in patch && ['gentle', 'firm_butler', 'strict_coach'].includes(patch.tone)) next.tone = patch.tone;
    if ('quietStart' in patch) next.quietStart = hmOk(patch.quietStart, next.quietStart);
    if ('quietEnd' in patch) next.quietEnd = hmOk(patch.quietEnd, next.quietEnd);
    if ('bedtimeTarget' in patch) next.bedtimeTarget = hmOk(patch.bedtimeTarget, next.bedtimeTarget);
    if ('lateBedtimeHm' in patch) next.lateBedtimeHm = hmOk(patch.lateBedtimeHm, next.lateBedtimeHm);
    if ('shortSleepMin' in patch) next.shortSleepMin = clampInt(patch.shortSleepMin, 240, 540, next.shortSleepMin);
    if ('minCallCooldownMin' in patch) next.minCallCooldownMin = clampInt(patch.minCallCooldownMin, 15, 480, next.minCallCooldownMin);
    if ('activeDays' in patch && Array.isArray(patch.activeDays)) {
        next.activeDays = [...new Set(patch.activeDays.map(Number).filter((x) => x >= 0 && x <= 6))].sort();
    }
    if ('pauseHours' in patch && Number(patch.pauseHours) > 0) {
        next.pauseUntil = Date.now() + Math.min(30 * 24, Number(patch.pauseHours)) * 3600000;
    } else if ('pauseUntil' in patch) {
        if (patch.pauseUntil === null || patch.pauseUntil === '' || patch.pauseUntil === false) {
            next.pauseUntil = null;
        } else {
            const ts = typeof patch.pauseUntil === 'number' ? patch.pauseUntil : Date.parse(String(patch.pauseUntil));
            next.pauseUntil = Number.isFinite(ts) ? ts : next.pauseUntil;
        }
    }
    if ('pauseReason' in patch) next.pauseReason = String(patch.pauseReason || '').slice(0, 60);
    if (!next.pauseUntil) next.pauseReason = '';

    if (patch.readinessWeights && typeof patch.readinessWeights === 'object') {
        for (const k of ['sleep', 'circadian', 'nutrition', 'movement', 'hydration']) {
            if (k in patch.readinessWeights) {
                next.readinessWeights[k] = clampInt(patch.readinessWeights[k], 0, 100, next.readinessWeights[k]);
            }
        }
        const sumW = Object.values(next.readinessWeights).reduce((a, b) => a + b, 0);
        if (sumW <= 0) next.readinessWeights = { ...DEFAULT_COACH_SETTINGS.readinessWeights };
    }

    if (patch.aiPreferences && typeof patch.aiPreferences === 'object') {
        const ap = patch.aiPreferences;
        if ('model' in ap && (ap.model === 'auto' || AI_MODELS.includes(ap.model))) next.aiPreferences.model = ap.model;
        if ('dietaryStyle' in ap && DIETARY_STYLES[ap.dietaryStyle]) next.aiPreferences.dietaryStyle = ap.dietaryStyle;
        if ('avoidFoods' in ap) next.aiPreferences.avoidFoods = String(ap.avoidFoods || '').slice(0, 240);
        if ('favoriteFoods' in ap) next.aiPreferences.favoriteFoods = String(ap.favoriteFoods || '').slice(0, 240);
        if ('healthConditions' in ap) next.aiPreferences.healthConditions = String(ap.healthConditions || '').slice(0, 240);
        if ('customInstruction' in ap) next.aiPreferences.customInstruction = String(ap.customInstruction || '').slice(0, 500);
    }

    if (patch.uiPreferences && typeof patch.uiPreferences === 'object') {
        const up = patch.uiPreferences;
        if ('animationMode' in up && ['full', 'subtle', 'reduced'].includes(up.animationMode)) next.uiPreferences.animationMode = up.animationMode;
        if ('workoutSound' in up) next.uiPreferences.workoutSound = !!up.workoutSound;
        if ('sosBreathing' in up && SOS_BREATHING_PROTOCOLS[up.sosBreathing]) next.uiPreferences.sosBreathing = up.sosBreathing;
        if ('defaultTab' in up && ['command', 'studio', 'body', 'calls', 'settings', 'vault'].includes(up.defaultTab)) next.uiPreferences.defaultTab = up.defaultTab;
        if ('autoRefreshSec' in up) {
            const n = Number(up.autoRefreshSec);
            next.uiPreferences.autoRefreshSec = n === 0 ? 0 : clampInt(n, 15, 300, next.uiPreferences.autoRefreshSec);
        }
    }

    if (patch.triggers && typeof patch.triggers === 'object') {
        for (const [k, defVal] of Object.entries(DEFAULT_COACH_SETTINGS.triggers)) {
            const p = patch.triggers[k];
            if (!p || typeof p !== 'object') continue;
            const t = { ...next.triggers[k] };
            if ('enabled' in p) t.enabled = !!p.enabled;
            if ('channel' in p) t.channel = chanOk(p.channel, t.channel);
            if ('time' in p && 'time' in defVal) t.time = hmOk(p.time, t.time);
            if ('afterHm' in p && 'afterHm' in defVal) t.afterHm = hmOk(p.afterHm, t.afterHm);
            if ('allowQuiet' in p && 'allowQuiet' in defVal) t.allowQuiet = !!p.allowQuiet;
            if ('offsetMin' in p && 'offsetMin' in defVal) t.offsetMin = clampInt(p.offsetMin, 5, 180, t.offsetMin);
            if ('thresholdPct' in p && 'thresholdPct' in defVal) t.thresholdPct = clampInt(p.thresholdPct, 90, 160, t.thresholdPct);
            if ('shortSleepMin' in p && 'shortSleepMin' in defVal) t.shortSleepMin = clampInt(p.shortSleepMin, 180, 480, t.shortSleepMin);
            if ('minStepPct' in p && 'minStepPct' in defVal) t.minStepPct = clampInt(p.minStepPct, 15, 95, t.minStepPct);
            if ('times' in p && Array.isArray(p.times) && 'times' in defVal) {
                t.times = [...new Set(p.times.map((x) => String(x || '').trim()).filter((x) => /^\d{2}:\d{2}$/.test(x)))].sort().slice(0, 6);
            }
            next.triggers[k] = t;
        }
    }
    kvSet('coach_settings', next);
    return next;
}

function resetCoachSettings() {
    kvSet('coach_settings', JSON.parse(JSON.stringify(DEFAULT_COACH_SETTINGS)));
    return getCoachSettings();
}

// ── Habits CRUD ──────────────────────────────────────────────────────────────
function listHabits(date = bkkDate()) {
    const d = db();
    const habits = d.prepare('SELECT * FROM hc_habits WHERE active = 1 ORDER BY sort_order ASC, id ASC').all();
    const todayLogs = new Map(
        d.prepare('SELECT habit_id, done, ts, note FROM hc_habit_logs WHERE date = ?').all(date)
            .map((r) => [r.habit_id, r])
    );
    const since30 = addDays(date, -30);
    const recentLogs = d.prepare('SELECT date, habit_id, done FROM hc_habit_logs WHERE date >= ? AND date <= ? AND done = 1 ORDER BY date DESC')
        .all(since30, date);
    const byHabit = new Map();
    for (const r of recentLogs) {
        if (!byHabit.has(r.habit_id)) byHabit.set(r.habit_id, new Set());
        byHabit.get(r.habit_id).add(r.date);
    }

    return habits.map((h) => {
        const doneDates = byHabit.get(h.id) || new Set();
        let streak = 0;
        for (let i = 0; i < 30; i++) {
            const checkDate = addDays(date, -i);
            if (doneDates.has(checkDate)) streak += 1;
            else if (i === 0) continue; // today not over yet
            else break;
        }
        const log = todayLogs.get(h.id);
        return {
            id: h.id,
            key: h.key,
            title: h.title,
            icon: h.icon,
            category: h.category,
            triggerCue: h.trigger_cue,
            replacement: h.replacement,
            targetTime: h.target_time,
            points: h.points,
            doneToday: !!(log && log.done),
            doneAt: log ? log.ts : null,
            streak,
            doneCount14d: [...doneDates].filter((dt) => dt >= addDays(date, -13)).length,
        };
    });
}

function toggleHabit({ habitId, habitKey, date = bkkDate(), done = null, note = '' } = {}) {
    const d = db();
    const h = habitId
        ? d.prepare('SELECT * FROM hc_habits WHERE id = ?').get(Number(habitId))
        : (habitKey ? d.prepare('SELECT * FROM hc_habits WHERE key = ?').get(String(habitKey)) : null);
    if (!h) throw new Error('ไม่พบนิสัยนี้ในระบบครับ');
    const cur = d.prepare('SELECT done FROM hc_habit_logs WHERE date = ? AND habit_id = ?').get(date, h.id);
    const nextDone = done === null ? !(cur && cur.done) : !!done;
    d.prepare(`INSERT INTO hc_habit_logs (date, habit_id, done, ts, note)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(date, habit_id) DO UPDATE SET done = excluded.done, ts = excluded.ts, note = excluded.note`)
        .run(date, h.id, nextDone ? 1 : 0, Date.now(), String(note || '').slice(0, 200));
    return { ok: true, habitId: h.id, key: h.key, title: h.title, date, done: nextDone, habits: listHabits(date) };
}

function addHabit({ title, icon = '✨', category = 'custom', triggerCue = '', replacement = '', targetTime = '', points = 15 } = {}) {
    const clean = String(title || '').trim().slice(0, 120);
    if (!clean) throw new Error('กรุณาระบุชื่อนิสัยที่ต้องการสร้างครับ');
    const key = `custom_${Date.now().toString(36)}`;
    const info = db().prepare(`INSERT INTO hc_habits
        (key, title, icon, category, trigger_cue, replacement, target_time, points, active, sort_order, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 50, ?)`)
        .run(key, clean, String(icon || '✨').slice(0, 8), String(category || 'custom').slice(0, 24),
            String(triggerCue || '').slice(0, 180), String(replacement || '').slice(0, 240),
            /^\d{2}:\d{2}$/.test(String(targetTime || '')) ? String(targetTime) : '',
            Math.max(5, Math.min(50, Number(points) || 15)), Date.now());
    return { ok: true, id: Number(info.lastInsertRowid), key, habits: listHabits() };
}

function deleteHabit(id) {
    const info = db().prepare('UPDATE hc_habits SET active = 0 WHERE id = ?').run(Number(id));
    return info.changes > 0;
}

function updateHabit(id, patch = {}) {
    const d = db();
    const cur = d.prepare('SELECT * FROM hc_habits WHERE id = ?').get(Number(id));
    if (!cur) throw new Error('ไม่พบนิสัยนี้ในระบบครับ');
    const title = 'title' in patch ? String(patch.title || '').trim().slice(0, 120) : cur.title;
    if (!title) throw new Error('ชื่อนิสัยต้องไม่ว่างครับ');
    const icon = 'icon' in patch ? String(patch.icon || '✅').slice(0, 8) : cur.icon;
    const category = 'category' in patch ? String(patch.category || 'general').slice(0, 24) : cur.category;
    const triggerCue = 'triggerCue' in patch ? String(patch.triggerCue || '').slice(0, 180) : cur.trigger_cue;
    const replacement = 'replacement' in patch ? String(patch.replacement || '').slice(0, 240) : cur.replacement;
    const targetTime = 'targetTime' in patch
        ? (/^\d{2}:\d{2}$/.test(String(patch.targetTime || '')) ? String(patch.targetTime) : '')
        : cur.target_time;
    const points = 'points' in patch ? Math.max(5, Math.min(50, Number(patch.points) || cur.points)) : cur.points;
    const sortOrder = 'sortOrder' in patch ? Math.max(1, Math.min(999, Number(patch.sortOrder) || cur.sort_order)) : cur.sort_order;
    const active = 'active' in patch ? (patch.active ? 1 : 0) : cur.active;

    d.prepare(`UPDATE hc_habits
        SET title = ?, icon = ?, category = ?, trigger_cue = ?, replacement = ?, target_time = ?, points = ?, sort_order = ?, active = ?
        WHERE id = ?`)
        .run(title, icon, category, triggerCue, replacement, targetTime, points, sortOrder, active, cur.id);
    return { ok: true, id: cur.id, habits: listHabits() };
}

function resetDefaultHabits() {
    const d = db();
    const now = Date.now();
    const upsert = d.prepare(`INSERT INTO hc_habits
        (key, title, icon, category, trigger_cue, replacement, target_time, points, active, sort_order, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
            title = excluded.title, icon = excluded.icon, category = excluded.category,
            trigger_cue = excluded.trigger_cue, replacement = excluded.replacement,
            target_time = excluded.target_time, points = excluded.points,
            active = 1, sort_order = excluded.sort_order`);
    for (const h of DEFAULT_HABITS) {
        upsert.run(h.key, h.title, h.icon, h.category, h.trigger_cue, h.replacement, h.target_time, h.points, h.sort_order, now);
    }
    return { ok: true, habits: listHabits() };
}

// ── 14-Day Forensic Analytics (Sleep, Circadian, Food, Activity, Sensors) ────
function analyzeForensics(date = bkkDate(), overview = null, weightData = null) {
    const d = db();
    const now = Date.now();
    const since14Ts = dayStartTs(addDays(date, -13));
    const since14Date = addDays(date, -13);
    const ov = overview || personalDb.buildOverview();
    const wd = weightData || weightCoachMod.buildToday(date);
    const sleepGoalMin = (ov.profile && ov.profile.sleep_goal_min) || 450;

    // 1. Sleep & Circadian Forensics
    const sleepRows = d.prepare(`
        SELECT ts, end_ts, value, metadata_json, source_app
        FROM health_samples
        WHERE metric = 'sleep_session' AND ts >= ?
        ORDER BY ts DESC
    `).all(since14Ts - 12 * 3600000);

    // Group sleep sessions by wake date (or start date if no end_ts), separating main sleep vs naps
    const nightsMap = new Map();
    for (const r of sleepRows) {
        const dur = Math.round(Number(r.value || 0));
        if (dur <= 0) continue;
        const endTs = r.end_ts || (r.ts + dur * 60000);
        const wakeDate = bkkDate(endTs);
        let stages = {};
        try { stages = (JSON.parse(r.metadata_json || '{}').stages) || {}; } catch (_) {}
        const rec = {
            ts: r.ts,
            endTs,
            date: wakeDate,
            durationMin: dur,
            bedtimeHm: bkkHm(r.ts),
            wakeHm: bkkHm(endTs),
            bedtimeHour24: round(bkkHourFloat(r.ts), 2),
            wakeHour24: round(bkkHourFloat(endTs), 2),
            circadianBed: round(toCircadianHour(r.ts), 2),
            stages,
        };
        if (!nightsMap.has(wakeDate)) {
            nightsMap.set(wakeDate, { date: wakeDate, main: rec, naps: [], totalMin: dur, deepMin: stages.deep_min || 0, remMin: stages.rem_min || 0, lightMin: stages.light_min || 0, awakeMin: stages.awake_min || 0 });
        } else {
            const b = nightsMap.get(wakeDate);
            b.totalMin += dur;
            b.deepMin += stages.deep_min || 0;
            b.remMin += stages.rem_min || 0;
            b.lightMin += stages.light_min || 0;
            b.awakeMin += stages.awake_min || 0;
            if (dur > b.main.durationMin) {
                b.naps.push(b.main);
                b.main = rec;
            } else {
                b.naps.push(rec);
            }
        }
    }

    const nightsAll = [...nightsMap.values()].sort((a, b) => b.date.localeCompare(a.date));
    const cs = getCoachSettings();
    const lateCut = hmToCircadianHour(cs.lateBedtimeHm || '00:30', 24.5);
    const veryLateCut = lateCut + 1.5;
    const shortCutMin = Math.max(240, Math.min(540, Number(cs.shortSleepMin) || 360));
    const nights7d = nightsAll.slice(0, 7).map((n) => {
        const isLate = n.main.circadianBed >= lateCut;
        const isVeryLate = n.main.circadianBed >= veryLateCut;
        const isShort = n.main.durationMin < shortCutMin;
        return {
            date: n.date,
            bedtimeHm: n.main.bedtimeHm,
            wakeHm: n.main.wakeHm,
            bedtimeHour24: n.main.bedtimeHour24,
            wakeHour24: n.main.wakeHour24,
            circadianBed: n.main.circadianBed,
            mainMin: n.main.durationMin,
            totalMin: n.totalMin,
            napMin: n.totalMin - n.main.durationMin,
            deepMin: n.deepMin,
            remMin: n.remMin,
            lightMin: n.lightMin,
            awakeMin: n.awakeMin,
            isLate,
            isVeryLate,
            isShort,
        };
    });

    const avgMainSleepMin = nights7d.length ? Math.round(nights7d.reduce((a, n) => a + n.mainMin, 0) / nights7d.length) : null;
    const avgTotalSleepMin = nights7d.length ? Math.round(nights7d.reduce((a, n) => a + n.totalMin, 0) / nights7d.length) : null;
    const avgCircadianBed = nights7d.length ? round(nights7d.reduce((a, n) => a + n.circadianBed, 0) / nights7d.length, 2) : null;
    const avgBedtimeHm = formatCircadianHm(avgCircadianBed);
    const lateNights7d = nights7d.filter((n) => n.isLate).length;
    const veryLateNights7d = nights7d.filter((n) => n.isVeryLate).length;
    const shortNights7d = nights7d.filter((n) => n.isShort).length;
    const sleepDebtHours7d = round(nights7d.reduce((a, n) => a + Math.max(0, sleepGoalMin - n.totalMin) / 60, 0), 1);
    const latestNight = nights7d[0] || null;
    // Evidence-based hunger surge estimation from short sleep & circadian delay
    let ghrelinRiskPct = 0;
    if (avgTotalSleepMin != null) {
        if (avgTotalSleepMin < 330) ghrelinRiskPct += 24;
        else if (avgTotalSleepMin < 390) ghrelinRiskPct += 15;
        else if (avgTotalSleepMin < 420) ghrelinRiskPct += 7;
    }
    if (avgCircadianBed != null && avgCircadianBed >= 25.0) ghrelinRiskPct += 12;
    else if (avgCircadianBed != null && avgCircadianBed >= 24.0) ghrelinRiskPct += 6;
    if (latestNight && latestNight.mainMin < 300) ghrelinRiskPct += 8;
    ghrelinRiskPct = Math.min(40, ghrelinRiskPct);

    // 2. Nutrition Forensics (14 days)
    const meals14d = d.prepare('SELECT * FROM wl_meals WHERE date >= ? AND date <= ? ORDER BY ts DESC').all(since14Date, date);
    const mealByDay = new Map();
    const lateMeals = [];
    const highCalMeals = [];
    for (const m of meals14d) {
        const hm = bkkHm(m.ts);
        if (!mealByDay.has(m.date)) mealByDay.set(m.date, { date: m.date, count: 0, kcal: 0, protein: 0, carb: 0, fat: 0 });
        const b = mealByDay.get(m.date);
        b.count += 1;
        b.kcal += Number(m.kcal || 0);
        b.protein += Number(m.protein_g || 0);
        b.carb += Number(m.carb_g || 0);
        b.fat += Number(m.fat_g || 0);
        if (hm >= '20:30' || hm < '04:00') lateMeals.push({ id: m.id, date: m.date, time: hm, title: m.title, kcal: round(m.kcal) });
        if (Number(m.kcal || 0) >= 650) highCalMeals.push({ id: m.id, date: m.date, time: hm, title: m.title, kcal: round(m.kcal), protein: round(m.protein_g, 1), fat: round(m.fat_g, 1) });
    }
    const daySummaries = [...mealByDay.values()];
    const fullLoggedDays = daySummaries.filter((x) => x.count >= 2);
    const avgKcalLogged = fullLoggedDays.length ? Math.round(fullLoggedDays.reduce((a, x) => a + x.kcal, 0) / fullLoggedDays.length) : null;
    const avgProteinLogged = fullLoggedDays.length ? Math.round(fullLoggedDays.reduce((a, x) => a + x.protein, 0) / fullLoggedDays.length) : null;
    const overTargetDays = fullLoggedDays.filter((x) => x.kcal > wd.targets.kcal + 100).length;
    const yesterday = addDays(date, -1);
    const yestMeals = mealByDay.get(yesterday) || { count: 0, kcal: 0 };
    const waterDays7d = d.prepare('SELECT COUNT(*) AS c, COALESCE(AVG(water_ml), 0) AS avg_ml FROM wl_daily WHERE date >= ? AND water_ml > 0').get(addDays(date, -6));

    // 3. Movement & Step Forensics (14 days, deduplicated across phone + watch sources)
    const activity15 = personalDb.computeDailyActivityMap({ days: 15, nowMs: now });
    const stepMap = new Map(Object.entries(activity15.byDate || {}).map(([dKey, v]) => [dKey, Math.round(v.steps || 0)]));
    const recentVals = [];
    const priorVals = [];
    for (let i = 1; i <= 7; i++) {
        const v = stepMap.get(addDays(date, -i));
        if (v > 0) recentVals.push(v);
    }
    for (let i = 8; i <= 14; i++) {
        const v = stepMap.get(addDays(date, -i));
        if (v > 0) priorVals.push(v);
    }
    const recent7dAvgSteps = recentVals.length ? Math.round(recentVals.reduce((a, b) => a + b, 0) / recentVals.length) : 0;
    const prior7dAvgSteps = priorVals.length ? Math.round(priorVals.reduce((a, b) => a + b, 0) / priorVals.length) : 0;
    const stepTrendPct = prior7dAvgSteps > 0 ? Math.round(((recent7dAvgSteps - prior7dAvgSteps) / prior7dAvgSteps) * 100) : null;
    const workouts7d = d.prepare('SELECT COUNT(*) AS c FROM wl_workouts WHERE date >= ?').get(addDays(date, -6)).c;

    // 4. Sensor Sync Health Forensics
    const hrLast = d.prepare("SELECT MAX(ts) AS t, AVG(value) AS avg_v FROM health_samples WHERE metric = 'heart_rate'").get();
    const stepsLast = d.prepare("SELECT MAX(COALESCE(end_ts, ts)) AS t FROM health_samples WHERE metric IN ('steps', 'steps_daily_agg')").get();
    const hrStaleHours = hrLast && hrLast.t ? Math.round((now - hrLast.t) / 3600000) : null;
    const stepsStaleHours = stepsLast && stepsLast.t ? Math.round((now - stepsLast.t) / 3600000) : null;
    const stepsSync = activity15.syncMeta || null;
    const scaleBle = (wd.scale && wd.scale.ble) || {};
    const latestWeightRow = (wd.weightLogs || [])[0] || null;
    const scaleMissingZ250 = !!(latestWeightRow && latestWeightRow.body && !latestWeightRow.body.z250);

    return {
        sleep: {
            goalMin: sleepGoalMin,
            nights7d,
            latestNight,
            avgMainSleepMin,
            avgTotalSleepMin,
            avgBedtimeHm,
            avgCircadianBed,
            lateNights7d,
            veryLateNights7d,
            shortNights7d,
            sleepDebtHours7d,
            ghrelinRiskPct,
        },
        nutrition: {
            mealsCount14d: meals14d.length,
            loggedDays14d: daySummaries.length,
            fullLoggedDays14d: fullLoggedDays.length,
            avgKcalLogged,
            avgProteinLogged,
            overTargetDays14d: overTargetDays,
            lateMeals: lateMeals.slice(0, 6),
            highCalMeals: highCalMeals.slice(0, 6),
            yesterdayMealsCount: yestMeals.count,
            yesterdayKcal: round(yestMeals.kcal),
            waterLoggedDays7d: waterDays7d.c || 0,
            avgWaterMl7d: Math.round(waterDays7d.avg_ml || 0),
        },
        movement: {
            todaySteps: wd.steps || 0,
            stepGoal: wd.stepGoal || 8000,
            recent7dAvgSteps,
            prior7dAvgSteps,
            stepTrendPct,
            workouts7d,
            watchWorkouts7d: (ov.workouts || []).length,
        },
        sensors: {
            hrLastTs: hrLast ? hrLast.t : null,
            hrStaleHours,
            hrHistoricalAvg: hrLast && hrLast.avg_v ? Math.round(hrLast.avg_v) : null,
            stepsLastTs: stepsLast ? stepsLast.t : null,
            stepsStaleHours,
            stepsSync,
            scaleBridgeOnline: !!scaleBle.bridgeOnline,
            scaleRssi: scaleBle.rssi ?? null,
            scaleWeakSignal: scaleBle.rssi != null && scaleBle.rssi < -90,
            scaleMissingZ250,
            watchConnected: (ov.devices || []).some((dev) => dev.device_type === 'watch' && dev.connected),
        },
    };
}

// ── Metabolic Readiness Score + Behavioral Risk Radar + Trajectory ───────────
function computeReadinessAndRisks(date, overview, weightData, forensics, habits) {
    const sl = forensics.sleep;
    const nu = forensics.nutrition;
    const mv = forensics.movement;
    const se = forensics.sensors;
    const nowHm = bkkHm();
    const hourNow = Number(nowHm.slice(0, 2));

    // Sub-scores (0–100)
    let sleepScore = 65;
    if (sl.latestNight) {
        const ratio = Math.min(1.1, sl.latestNight.totalMin / Math.max(300, sl.goalMin));
        sleepScore = Math.round(Math.max(15, Math.min(100, ratio * 95)));
        if (sl.latestNight.mainMin < 300) sleepScore = Math.min(sleepScore, 45);
    } else if (sl.avgTotalSleepMin) {
        sleepScore = Math.round(Math.max(20, Math.min(100, (sl.avgTotalSleepMin / sl.goalMin) * 95)));
    }

    let circadianScore = 70;
    if (sl.avgCircadianBed != null) {
        // 22.5 (22:30) -> 100, 23.5 -> 85, 24.5 (00:30) -> 60, 26.0 (02:00) -> 35, 28.0 (04:00) -> 15
        circadianScore = Math.round(Math.max(10, Math.min(100, 100 - Math.max(0, sl.avgCircadianBed - 22.5) * 18)));
    }

    let nutritionScore = 70;
    if (weightData.eaten.kcal > 0) {
        const pct = weightData.eaten.kcal / Math.max(1, weightData.targets.kcal);
        const protPct = weightData.eaten.protein / Math.max(1, weightData.targets.protein);
        if (pct > 1.15) nutritionScore = 38;
        else if (pct > 1.0) nutritionScore = 58;
        else nutritionScore = Math.min(100, Math.round(68 + protPct * 32));
    } else if (hourNow >= 14) {
        nutritionScore = 40; // still zero meals logged past 2pm
    } else if (nu.yesterdayMealsCount < 2) {
        nutritionScore = 52;
    }

    const stepRatio = mv.todaySteps / Math.max(1, mv.stepGoal);
    const expectedStepRatio = hourNow < 8 ? 0.05 : hourNow < 13 ? 0.35 : hourNow < 18 ? 0.7 : 1.0;
    let movementScore = Math.round(Math.max(15, Math.min(100, (stepRatio / Math.max(0.1, expectedStepRatio)) * 70 + (mv.workouts7d > 0 ? 25 : 0))));
    if (mv.todaySteps === 0 && mv.recent7dAvgSteps > 0 && hourNow < 10) {
        movementScore = Math.round(Math.min(85, (mv.recent7dAvgSteps / mv.stepGoal) * 80));
    }

    const waterRatio = (weightData.water || 0) / Math.max(1, weightData.targets.waterMl);
    const habitRatio = habits.length ? habits.filter((h) => h.doneToday).length / habits.length : 0;
    const hydrationScore = Math.round(Math.max(10, Math.min(100,
        (hourNow < 9 ? 50 : 15) + waterRatio * 60 + habitRatio * 30)));

    const cs = getCoachSettings();
    const rw = cs.readinessWeights || DEFAULT_COACH_SETTINGS.readinessWeights;
    const wSum = Math.max(1, (rw.sleep || 0) + (rw.circadian || 0) + (rw.nutrition || 0) + (rw.movement || 0) + (rw.hydration || 0));
    const overall = Math.round(
        (sleepScore * (rw.sleep || 0) +
        circadianScore * (rw.circadian || 0) +
        nutritionScore * (rw.nutrition || 0) +
        movementScore * (rw.movement || 0) +
        hydrationScore * (rw.hydration || 0)) / wSum
    );
    const grade = overall >= 85 ? 'S' : overall >= 72 ? 'A' : overall >= 58 ? 'B' : overall >= 44 ? 'C' : 'D';
    const status = overall >= 72 ? 'optimal' : overall >= 52 ? 'caution' : 'alert';

    // Live Behavioral Risk Radars
    const risks = [];

    if (sl.lateNights7d >= 3 || (sl.latestNight && sl.latestNight.mainMin < 330)) {
        risks.push({
            id: 'circadian_sleep_trap',
            severity: (sl.veryLateNights7d >= 3 || (sl.latestNight && sl.latestNight.mainMin < 270)) ? 'critical' : 'warn',
            icon: '🌙',
            title: 'กับดักนอนดึก & หนี้การนอน (ตัวการหิวและไขมันหน้าท้อง)',
            metric: `เข้านอนเฉลี่ย ${sl.avgBedtimeHm || '—'} น. · ล่าสุด ${sl.latestNight ? (sl.latestNight.mainMin / 60).toFixed(1) : '—'} ชม. · หนี้นอน ${sl.sleepDebtHours7d} ชม.`,
            why: `นอนดึกและหลับสั้นกระตุ้นฮอร์โมนหิว Ghrelin พุ่ง ~+${sl.ghrelinRiskPct}% และ Cortisol กักเก็บไขมันช่องท้อง`,
            actionLabel: 'ตั้งโทรเตือนเข้านอน 23:30 น.',
            actionType: 'open_calls',
        });
    }

    if (nu.highCalMeals.length > 0 || weightData.remainingKcal < 0) {
        const top = nu.highCalMeals[0];
        risks.push({
            id: 'calorie_spike',
            severity: weightData.remainingKcal < -250 ? 'critical' : 'warn',
            icon: '🍛',
            title: weightData.remainingKcal < 0 ? 'แคลอรีวันนี้เกินเป้าแล้ว' : 'พบมื้อแคลอรีสูง/แป้ง-ไขมันเด่นในสัปดาห์นี้',
            metric: weightData.remainingKcal < 0
                ? `เกินเป้า ${Math.abs(weightData.remainingKcal)} kcal (กิน ${weightData.eaten.kcal}/${weightData.targets.kcal})`
                : `สูงสุด: ${top.title} (${top.kcal} kcal · ไขมัน ${top.fat} ก.)`,
            why: 'มื้อเดี่ยว >700 kcal ที่มีข้าว+น้ำมัน/กะทิสูง ทำให้ขาดดุลพลังงานทั้งวันพังง่าย',
            actionLabel: 'ดูเมนูฮาลาลทดแทน / โหมด SOS',
            actionType: 'open_sos',
        });
    }

    if ((mv.stepTrendPct != null && mv.stepTrendPct <= -25) || (hourNow >= 16 && mv.todaySteps < mv.stepGoal * 0.45)) {
        risks.push({
            id: 'step_drop',
            severity: (mv.stepTrendPct != null && mv.stepTrendPct <= -40) ? 'critical' : 'warn',
            icon: '📉',
            title: 'ก้าวเดินตกฮวบจากสัปดาห์ก่อน',
            metric: mv.stepTrendPct != null
                ? `เฉลี่ย 7 วัน ${mv.recent7dAvgSteps.toLocaleString()} ก้าว (${mv.stepTrendPct}% จาก ${mv.prior7dAvgSteps.toLocaleString()})`
                : `วันนี้ ${mv.todaySteps.toLocaleString()} / ${mv.stepGoal.toLocaleString()} ก้าว`,
            why: 'NEAT (การขยับตัวระหว่างวัน) ลดลงทำให้ TDEE ลดลงวันละ 250–450 kcal โดยไม่รู้ตัว',
            actionLabel: 'เริ่มเดิน/ออกกำลังกายวันนี้',
            actionType: 'open_studio',
        });
    }

    if (mv.workouts7d === 0) {
        risks.push({
            id: 'muscle_loss_risk',
            severity: 'warn',
            icon: '🏋️',
            title: 'ยังไม่มีการฝึกเวทใน 7 วันล่าสุด',
            metric: `0 / ${weightData.settings.workoutDays.length} ครั้งต่อสัปดาห์`,
            why: 'ลดน้ำหนักโดยไม่เล่นเวท ร่างกายอาจสลายกล้ามเนื้อแทนไขมัน ทำให้ระบบเผาผลาญ (BMR) ลดต่ำลง',
            actionLabel: 'เปิดสตูดิโอท่าเวทแอนิเมชัน (ถนอมเข่า)',
            actionType: 'open_studio',
        });
    }

    if ((weightData.water === 0 && hourNow >= 10) || nu.waterLoggedDays7d === 0) {
        risks.push({
            id: 'hydration_blindspot',
            severity: 'warn',
            icon: '💧',
            title: 'ยังไม่ได้บันทึกการดื่มน้ำเลย',
            metric: `วันนี้ ${weightData.water} / ${weightData.targets.waterMl} มล. (7 วันบันทึก ${nu.waterLoggedDays7d} วัน)`,
            why: 'สมองมักแปลความกระหายน้ำเป็นความหิวของหวาน ดื่มน้ำ 1 แก้วก่อนมื้อลดแคลอรีได้จริง',
            actionLabel: 'ดื่มน้ำ +250 มล. ตอนนี้',
            actionType: 'add_water',
        });
    }

    if ((hourNow >= 14 && weightData.meals.length === 0) || nu.yesterdayMealsCount < 2) {
        risks.push({
            id: 'logging_dropoff',
            severity: 'warn',
            icon: '📸',
            title: 'สัญญาณบันทึกอาหารขาดช่วง',
            metric: `วันนี้ ${weightData.meals.length} มื้อ · เมื่อวาน ${nu.yesterdayMealsCount} มื้อ (${nu.yesterdayKcal} kcal)`,
            why: 'งานวิจัยชี้ว่าการหยุดบันทึกอาหารเกิน 2 วันเป็นสาเหตุอันดับ 1 ที่ทำให้น้ำหนักเด้งกลับ',
            actionLabel: 'ถ่ายรูปหรือพิมพ์มื้ออาหารทันที',
            actionType: 'open_meal',
        });
    }

    if ((se.hrStaleHours != null && se.hrStaleHours > 48) || se.scaleWeakSignal || se.scaleMissingZ250) {
        const issues = [];
        if (se.hrStaleHours != null && se.hrStaleHours > 48) issues.push(`ชีพจรไม่อัปเดต ${Math.round(se.hrStaleHours / 24)} วัน`);
        if (se.scaleWeakSignal) issues.push(`สัญญาณเครื่องชั่ง S400 อ่อน (${se.scaleRssi} dBm)`);
        if (se.scaleMissingZ250) issues.push('เครื่องชั่งได้เฉพาะค่า z50 (ยืนนิ่งอีก 5 วิให้ครบ 12 ค่า)');
        risks.push({
            id: 'sensor_sync_gap',
            severity: 'info',
            icon: '📡',
            title: 'ตรวจพบช่องว่างการซิงก์เซ็นเซอร์',
            metric: issues.join(' · '),
            why: 'ข้อมูลชีพจรและค่าความต้านทาน 250 kHz ช่วยให้ AI ประเมินไขมันช่องท้องและการฟื้นตัวได้แม่นยำขึ้น',
            actionLabel: 'ตรวจอุปกรณ์ & เครื่องชั่ง',
            actionType: 'open_body',
        });
    }

    if (!risks.length) {
        risks.push({
            id: 'all_green',
            severity: 'ok',
            icon: '🛡️',
            title: 'พฤติกรรมวันนี้ยอดเยี่ยม อยู่ในกรอบเป้าหมายทั้งหมด',
            metric: `คะแนนความพร้อม ${overall}/100`,
            why: 'รักษาจังหวะนี้ต่อเนื่อง ไขมันจะลดลงอย่างเสถียรโดยไม่เสียกล้ามเนื้อ',
            actionLabel: 'ดูความคืบหน้า',
            actionType: 'open_body',
        });
    }

    // Fat-Loss Trajectory Simulation
    const curKg = weightData.progress.currentKg || weightData.settings.startWeightKg;
    const goalKg = weightData.settings.goalWeightKg;
    const toGo = Math.max(0, round(curKg - goalKg, 1));
    const targetWeeklyKg = weightData.targets.expectedWeeklyKg || 0.68;
    const actualWeeklyKg = weightData.progress.ratePerWeek && weightData.progress.ratePerWeek > 0 ? weightData.progress.ratePerWeek : null;
    const simKgAt = (days, weeklyRate) => round(Math.max(goalKg, curKg - (weeklyRate / 7) * days), 1);

    const trajectory = {
        currentKg: curKg,
        goalKg,
        toGoKg: toGo,
        targetWeeklyKg,
        actualWeeklyKg,
        daysToGoalOptimal: targetWeeklyKg > 0 ? Math.ceil((toGo / targetWeeklyKg) * 7) : null,
        etaOptimal: targetWeeklyKg > 0 ? addDays(date, Math.ceil((toGo / targetWeeklyKg) * 7)) : null,
        milestonesSim: [30, 60, 90, 180].map((d) => ({
            days: d,
            date: addDays(date, d),
            optimalKg: simKgAt(d, targetWeeklyKg),
            gentleKg: simKgAt(d, 0.45),
        })),
    };

    return {
        readiness: {
            score: overall,
            grade,
            status,
            subScores: {
                sleep: sleepScore,
                circadian: circadianScore,
                nutrition: nutritionScore,
                movement: movementScore,
                hydration: hydrationScore,
            },
        },
        risks,
        trajectory,
    };
}

// ── Gemini API Caller ────────────────────────────────────────────────────────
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

async function callGeminiJson(prompt, { timeoutMs = 40000, temperature = 0.3, preferredModel = '' } = {}) {
    if (process.env.HEALTH_AI_OFFLINE === '1') return { ok: false, error: 'offline_test_mode' };
    const key = readGeminiApiKey();
    if (!key) return { ok: false, error: 'ไม่พบ GEMINI_API_KEY' };
    const pref = preferredModel || (getCoachSettings().aiPreferences || {}).model || 'auto';
    const models = (pref && pref !== 'auto' && AI_MODELS.includes(pref))
        ? [pref, ...AI_MODELS.filter((m) => m !== pref)]
        : AI_MODELS;
    let lastErr = 'AI ไม่ตอบ';
    for (const model of models) {
        try {
            const res = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
                method: 'POST',
                headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: { temperature, maxOutputTokens: 2800, responseMimeType: 'application/json' },
                }),
                signal: AbortSignal.timeout(timeoutMs),
            });
            const j = await res.json().catch(() => ({}));
            if (!res.ok) { lastErr = (j.error && j.error.message) || `HTTP ${res.status}`; continue; }
            const cand = j.candidates && j.candidates[0];
            const text = cand && cand.content && Array.isArray(cand.content.parts)
                ? cand.content.parts.map((p) => p.text || '').join('') : '';
            const parsed = parseJsonLoose(text);
            if (parsed) return { ok: true, model, parsed };
            lastErr = 'AI ตอบไม่เป็น JSON';
        } catch (err) {
            lastErr = err.message;
        }
    }
    return { ok: false, error: lastErr };
}

// ── Fallback Deterministic Analysis (Always available even offline) ──────────
function buildFallbackAnalysis(state) {
    const { weight, forensics, readiness, risks } = state;
    const sl = forensics.sleep;
    const nu = forensics.nutrition;
    const mv = forensics.movement;
    const remKcal = Math.max(0, weight.remainingKcal);
    const protLeft = Math.max(0, Math.round(weight.targets.protein - weight.eaten.protein));

    const rootCauses = [];
    if (sl.lateNights7d >= 2 || (sl.latestNight && sl.latestNight.mainMin < 360)) {
        rootCauses.push({
            title: 'นอนดึกและหลับไม่พอทำให้ฮอร์โมนหิวพุ่ง',
            evidence: `7 วันที่ผ่านมาเข้านอนเฉลี่ย ${sl.avgBedtimeHm || 'ดึก'} น. และคืนล่าสุดหลับเพียง ${sl.latestNight ? (sl.latestNight.mainMin / 60).toFixed(1) : '—'} ชม. (หนี้การนอนสะสม ${sl.sleepDebtHours7d} ชม.)`,
            fix: 'เริ่มปิดจอ 23:00 น. และเปิดโหมดให้วาฮิดโทรเตือนเข้านอนเวลา 23:30 น. เพื่อตัดวงจรหิวดึกครับ',
        });
    }
    if (nu.highCalMeals.length > 0 || weight.remainingKcal < 0) {
        const ex = nu.highCalMeals[0];
        rootCauses.push({
            title: 'มื้อแป้ง-น้ำมัน-ของหวานหนาแน่นเกินงบ',
            evidence: ex ? `พบมื้อ "${ex.title}" สูงถึง ${ex.kcal} kcal (ไขมัน ${ex.fat} ก.)` : `วันนี้กินเกินเป้าไป ${Math.abs(weight.remainingKcal)} kcal`,
            fix: 'เปลี่ยนสูตรสั่งอาหารเป็น "ข้าวครึ่งเดียว + เพิ่มโปรตีนต้ม/ย่าง/นึ่ง" และงดเครื่องดื่มหวาน/กะทิครับ',
        });
    }
    if (mv.workouts7d === 0 || (mv.stepTrendPct != null && mv.stepTrendPct < -20)) {
        rootCauses.push({
            title: 'ก้าวเดินลดลงและยังไม่ได้เริ่มเวทรักษากล้ามเนื้อ',
            evidence: `ก้าวเดินเฉลี่ย 7 วันอยู่ที่ ${mv.recent7dAvgSteps.toLocaleString()} ก้าว และเวทสัปดาห์นี้ ${mv.workouts7d} ครั้ง`,
            fix: 'เปิดสตูดิโอแอนิเมชันด้านล่างแล้วทำท่าเวทถนอมเข่า Phase 1 เพียง 15–20 นาที พร้อมเดินหลังมื้อเย็น 15 นาทีครับ',
        });
    }
    if (!rootCauses.length) {
        rootCauses.push({
            title: 'รักษาวินัยการบันทึกและการดื่มน้ำให้ต่อเนื่อง',
            evidence: `น้ำหนักปัจจุบัน ${weight.progress.currentKg} กก. เป้าหมาย ${weight.progress.goalKg} กก. (เหลือ ${weight.progress.toGoKg} กก.)`,
            fix: 'ถ่ายรูปอาหารทุกมื้อ ดื่มน้ำก่อนกิน 1 แก้ว และชั่งน้ำหนัก S400 ทุกเช้าหลังตื่นครับ',
        });
    }

    const nextAction = weight.water === 0
        ? { title: 'ดื่มน้ำเปล่า 1–2 แก้วทันที', detail: 'เติมน้ำ 300–500 มล. ก่อนทำอย่างอื่น เพื่อลดความอยากอาหารหลอกและกระตุ้นระบบเผาผลาญครับ', durationMin: 2, visualKind: 'hydration' }
        : (mv.workouts7d === 0 && weight.strength.isToday)
            ? { title: 'เริ่มเวทถนอมเข่า Phase 1 (6 ท่า)', detail: 'ทำตามแอนิเมชันทีละท่า แค่ 2 เซ็ต ใช้เวลา ~20 นาทีเพื่อรักษามวลกล้ามเนื้อครับ', durationMin: 20, visualKind: 'workout' }
            : (sl.latestNight && sl.latestNight.mainMin < 330)
                ? { title: 'ล็อกเป้าเข้านอนคืนนี้ก่อน 23:30 น.', detail: 'เมื่อคืนนอนน้อยมาก วันนี้เลี่ยงคาเฟอีนหลังบ่าย 2 และเน้นโปรตีนสูงทุกมื้อครับ', durationMin: 5, visualKind: 'sleep' }
                : { title: 'เดินเร็ว 15–20 นาทีหลังมื้ออาหาร', detail: `วันนี้เดินไปแล้ว ${mv.todaySteps.toLocaleString()} ก้าว การเดินสั้นๆ ช่วยลดน้ำตาลพุ่งและเร่งเผาผลาญไขมันครับ`, durationMin: 15, visualKind: 'walk' };

    const mealPlanToday = [
        { slot: 'มื้อหลักโปรตีนสูง (ฮาลาล)', menu: 'อกไก่ย่างขมิ้น/ปลากะพงนึ่งมะนาว + ผักต้ม/สลัด + ข้าวสวยครึ่งทัพพี', kcal: Math.min(480, Math.max(320, Math.round(remKcal * 0.55))), protein: 38, why: 'โปรตีนสูง ไขมันต่ำ อิ่มท้องนานและช่วยเติมเป้าโปรตีนวันนี้ครับ' },
        { slot: 'มื้อเบา/มื้อเย็นก่อน 20:00 น.', menu: 'เกาเหลาไก่ตุ๋นไม่เจียวกาก หรือ ต้มยำปลาน้ำใส + ไข่ต้ม 2 ฟอง', kcal: Math.min(360, Math.max(250, Math.round(remKcal * 0.4))), protein: 32, why: 'ย่อยง่าย แคลอรีเบา เปิดโหมดเผาผลาญไขมันตอนหลับได้เต็มที่ครับ' },
        { slot: 'ของว่างกันหิว (ถ้าจำเป็น)', menu: 'นมโปรตีนไม่หวาน หรือ ฝรั่งครึ่งลูก + ไข่ต้ม 1 ฟอง', kcal: 140, protein: 16, why: 'ป้องกันอาการตบะแตกยามบ่ายหรือดึกโดยไม่ทำให้งบแคลอรีพังครับ' },
    ];

    return {
        headline: readiness.score >= 70
            ? `ระบบเผาผลาญพร้อมลุยครับนายท่าน คะแนนวันนี้ ${readiness.score}/100 เดินหน้าสู่ ${weight.progress.goalKg} กก. ต่อได้เลยขอรับ`
            : `ตรวจพบ ${risks.filter((r) => r.severity !== 'ok').length} จุดรั่วพฤติกรรมที่กำลังฉุดน้ำหนักของนายท่าน — บ่าวจัดแผนแก้ตรงจุดให้แล้วขอรับ`,
        metabolicGrade: readiness.grade,
        readinessVerdict: `คะแนนความพร้อม ${readiness.score}/100 · งบแคลอรีวันนี้เหลือ ${remKcal} kcal · ขาดโปรตีนอีก ${protLeft} ก.`,
        rootCauses: rootCauses.slice(0, 3),
        nextActionNow: nextAction,
        mealPlanToday,
        toughLoveWarning: sl.lateNights7d >= 2
            ? `ขออนุญาตเรียนเตือนตรงๆ ครับนายท่าน — การเข้านอนตี ${sl.avgBedtimeHm || '2–4'} ทุกคืนทำให้ร่างกายเครียดและหิวแป้งหนักกว่าปกติ ~${sl.ghrelinRiskPct}% ต่อให้คุมข้าวดีแค่ไหนก็ลดช้ามาก คืนนี้บ่าวขออนุญาตโทรเตือนตอน ${getCoachSettings().bedtimeTarget} น. เพื่อพากลับเข้าเวลานอนนะครับ`
            : `ขออนุญาตเรียนเตือนอย่างห่วงใยครับนายท่าน — เป้าหมาย ${weight.progress.currentKg} → ${weight.progress.goalKg} กก. ทำได้จริง 100% ขอเพียง 3 ข้อที่ไม่ยอมถอย: ถ่ายรูปทุกมื้อ, ดื่มน้ำก่อนกิน, และไม่ปล่อยให้วันไหนหลุดบันทึกครับ`,
        spokenVoiceBrief: `เรียนนายท่านครับ บ่าววาฮิดรายงานสุขภาพวันนี้ น้ำหนักแนวโน้ม ${weight.progress.currentKg} กิโลกรัม เหลืองบวันนี้ ${remKcal} แคลอรี ขาดโปรตีน ${protLeft} กรัม จุดสำคัญที่สุดตอนนี้คือ ${nextAction.title} ขอรับ`,
        isFallback: true,
    };
}

// ── Build AI Prompt from Full Context ────────────────────────────────────────
function buildAiDiagnosisPrompt(state, { focus = '' } = {}) {
    const { profile, weight, forensics, readiness, habits, coachSettings } = state;
    const aiPref = (coachSettings && coachSettings.aiPreferences) || DEFAULT_COACH_SETTINGS.aiPreferences;
    const dietInfo = DIETARY_STYLES[aiPref.dietaryStyle] || DIETARY_STYLES.halal_southern;
    const toneGuide = coachSettings.tone === 'strict_coach'
        ? 'น้ำเสียงเข้มงวด ตรงไปตรงมา กระตุ้นวินัยชัดเจน แต่ยังคงความนอบน้อมแบบพ่อบ้านชาย'
        : coachSettings.tone === 'gentle'
            ? 'น้ำเสียงอบอุ่น ให้กำลังใจ เน้นก้าวเล็กๆ ที่ทำได้ทันที'
            : 'น้ำเสียงพ่อบ้านชายสุขุม เยือกเย็น ห่วงใยจริงใจ กล้าตักเตือนตรงจุดด้วยตัวเลขจริง';

    const compactData = {
        now: `${state.date} ${bkkHm()} (Asia/Bangkok)`,
        user: {
            name: profile.display_name || 'นายท่าน',
            age: weight.settings.age || 34,
            heightCm: weight.settings.heightCm,
            currentWeightKg: weight.progress.currentKg,
            startWeightKg: weight.progress.startKg,
            goalWeightKg: weight.progress.goalKg,
            toGoKg: weight.progress.toGoKg,
            bmi: weight.progress.bmi,
            bmiClass: weight.progress.bmiClass,
            dietaryNote: dietInfo.promptNote,
            avoidFoods: aiPref.avoidFoods || '',
            favoriteFoods: aiPref.favoriteFoods || '',
            healthConditions: aiPref.healthConditions || '',
        },
        bodyComp: (weight.weightLogs && weight.weightLogs[0] && weight.weightLogs[0].body) || null,
        today: {
            kcalEaten: weight.eaten.kcal,
            kcalTarget: weight.targets.kcal,
            kcalRemaining: weight.remainingKcal,
            proteinEaten: weight.eaten.protein,
            proteinTarget: weight.targets.protein,
            carbEaten: weight.eaten.carb,
            fatEaten: weight.eaten.fat,
            waterMl: weight.water,
            waterTargetMl: weight.targets.waterMl,
            steps: weight.steps,
            stepGoal: weight.stepGoal,
            weighedToday: weight.weighedToday,
            mealsToday: weight.meals.map((m) => `${m.time} ${m.title} (${m.kcal}kcal P${m.protein} C${m.carb} F${m.fat})`),
            workoutsToday: weight.workouts.length,
            isWorkoutDay: weight.strength.isToday,
            strengthPhase: weight.strength.name,
            fastingToday: weight.fastingToday,
        },
        forensics14d: {
            sleep: {
                avgBedtimeHm: forensics.sleep.avgBedtimeHm,
                avgMainSleepMin: forensics.sleep.avgMainSleepMin,
                lateNights7d: forensics.sleep.lateNights7d,
                shortNights7d: forensics.sleep.shortNights7d,
                sleepDebtHours7d: forensics.sleep.sleepDebtHours7d,
                ghrelinRiskPct: forensics.sleep.ghrelinRiskPct,
                latestNight: forensics.sleep.latestNight,
            },
            nutrition: {
                mealsCount14d: forensics.nutrition.mealsCount14d,
                avgKcalLogged: forensics.nutrition.avgKcalLogged,
                avgProteinLogged: forensics.nutrition.avgProteinLogged,
                highCalMeals: forensics.nutrition.highCalMeals,
                lateMeals: forensics.nutrition.lateMeals,
                yesterdayMealsCount: forensics.nutrition.yesterdayMealsCount,
                yesterdayKcal: forensics.nutrition.yesterdayKcal,
                waterLoggedDays7d: forensics.nutrition.waterLoggedDays7d,
            },
            movement: forensics.movement,
            sensors: forensics.sensors,
        },
        readiness: readiness,
        habitsToday: habits.map((h) => ({ title: h.title, done: h.doneToday, streak: h.streak })),
        scienceEngines: state.science ? {
            glp1Score: state.science.glp1?.score,
            upfCountToday: state.science.glp1?.upfCountToday,
            circadianPhase: state.science.circadian?.phaseTitle,
            kitchenCloseHm: state.science.circadian?.windows?.kitchenCloseHm,
            socialJetlagHours: state.science.circadian?.socialJetlagHours,
            hallAdaptiveKcal: state.science.hallModel?.adaptiveThermogenesisKcal,
            plateauStatus: state.science.hallModel?.plateauStatus,
            dietBreakRecommended: state.science.hallModel?.dietBreak?.recommendedNow,
            kneeReliefPerStepKg: state.science.hallModel?.kneeRelief?.totalAtGoalPerStepKg,
            zone2Bpm: state.science.zone2Neat?.zone2BpmRange,
            hiddenNeatLossKcalDay: state.science.zone2Neat?.hiddenNeatLossKcalDay,
            highestRisk12h: state.science.riskForecast?.highestRisk,
        } : null,
        ifThenPlans: (state.ifThenPlans || []).map((p) => ({ if: p.ifTrigger, then: p.thenAction, wins: p.winsCount })),
    };

    const activeP = personaManager.getActivePersona();
    const isTeng = activeP.id === 'aiteng';
    const personaRuleLine = isTeng
        ? 'กฎเหล็กตัวตน: พูด "กู-มึง" ปากร้ายกวนตีนแต่เป็นห่วงเพื่อนจริง ห้ามใช้ "ครับ/ขอรับ/ค่ะ/คะ/นายท่าน/บ่าว" เด็ดขาด'
        : (activeP.id === 'wahid'
            ? 'กฎเหล็กตัวตน: เรียกผู้ใช้ว่า "นายท่าน" แทนตัวเองว่า "บ่าว" ใช้คำลงท้ายชายสุภาพ "ครับ / ขอรับ" เท่านั้น ห้ามใช้ "ค่ะ/คะ/นะคะ" เด็ดขาด'
            : `กฎเหล็กตัวตน: เรียกผู้ใช้ว่า "${activeP.userTitle}" แทนตัวเองว่า "${activeP.selfPronoun}" ตามบุคลิกของ "${activeP.name}"`);
    const warningFieldDesc = isTeng
        ? 'คำด่า/จิกกัดเตือนสติแบบเพื่อนสนิทปากร้ายที่ห่วงสุขภาพเพื่อนจริงๆ (2-3 ประโยค พูดมึง-กู ห้ามสุภาพ)'
        : `คำตักเตือนแบบ${activeP.shortTitle}ที่ห่วงใย${activeP.userTitle}จริงๆ (2-3 ประโยค ไม่อ้อมค้อม)`;
    const spokenBriefDesc = isTeng
        ? 'บทพูดสั้น 2-3 ประโยคภาษาเพื่อนซี้ปากร้ายสำหรับไอ้เท่งโทรไปจิกเพื่อนฟัง (พูดมึง-กู ห้าม markdown หรือสัญลักษณ์)'
        : `บทพูดสั้น 2-3 ประโยคภาษาธรรมชาติสำหรับ${activeP.name}โทรไปพูดให้${activeP.userTitle}ฟัง (ห้ามมี markdown หรือสัญลักษณ์)`;

    return [
        `${personaManager.buildCoachPersonaHeader(activeP)} — โค้ชวิทยาศาสตร์การกีฬา/โภชนาการคลินิก/พฤติกรรมศาสตร์ส่วนตัว (Bio-OS v3.0)`,
        personaRuleLine,
        `สไตล์การสื่อสาร: ${toneGuide}`,
        `กฎอาหาร: ${dietInfo.promptNote}${aiPref.avoidFoods ? ` · ห้าม/เลี่ยง: ${aiPref.avoidFoods}` : ''}${aiPref.favoriteFoods ? ` · เมนูที่ชอบ: ${aiPref.favoriteFoods}` : ''}`,
        aiPref.healthConditions ? `ข้อจำกัดสุขภาพ: ${aiPref.healthConditions}` : '',
        aiPref.customInstruction ? `คำสั่งพิเศษจาก${activeP.userTitle}: ${aiPref.customInstruction}` : '',
        'หลักฐานวิทยาศาสตร์ระดับโลกที่ต้องนำมาประยุกต์จริง: (1) Hall/NIDDK Dynamic Energy Balance & MATADOR Diet Break, (2) Chrononutrition & eTRE ลด Ghrelin, (3) Natural GLP-1 + Food Order (น้ำ 500มล. -> ผัก -> โปรตีน -> ข้าวทีหลัง + เดิน 10-15 น. เปิด GLUT4) + เลี่ยง UPF (Hall NIH RCT), (4) CBT-OB (If-Then, Urge Surfing, แยก Lapse จาก Relapse ไม่อดลงโทษ), (5) BMJ 2025 Resistance Training + Zone 2 Talk Test + ถนอมเข่า',
        `ภารกิจ: วิเคราะห์ข้อมูลจริงด้านล่างอย่างเฉียบคม อ้างอิงตัวเลขจริง (เวลานอน เมนูที่กินจริง ก้าวเดิน น้ำดื่ม คะแนน GLP-1 ความเสี่ยง 12 ชม. ข้างหน้า) เพื่อชี้รากปัญหาพฤติกรรม ตักเตือนอย่างตรงจุด และให้แผนปฏิบัติการลดน้ำหนักที่ทำได้จริงทันที`,
        focus ? `ประเด็นที่อยากให้โฟกัสเป็นพิเศษ: ${String(focus).slice(0, 300)}` : '',
        `ข้อมูลสุขภาพจริง:\n${JSON.stringify(compactData)}`,
        'ตอบเป็น JSON ตามโครงสร้างนี้เท่านั้น:',
        JSON.stringify({
            headline: 'พาดหัวสรุปสถานการณ์สั้นคม 1 ประโยค',
            metabolicGrade: 'S|A|B|C|D',
            readinessVerdict: 'สรุปความพร้อมร่างกาย 1-2 ประโยคพร้อมตัวเลขจริง',
            rootCauses: [{ title: 'รากปัญหาพฤติกรรม', evidence: 'หลักฐานตัวเลขจริงจากข้อมูล', fix: 'วิธีแก้พฤติกรรมแบบรูปธรรม' }],
            nextActionNow: { title: 'สิ่งที่ควรทำใน 30 นาทีนี้', detail: 'รายละเอียดสั้นชัดเจน', durationMin: 15, visualKind: 'hydration|sleep|workout|walk|meal|breathing' },
            mealPlanToday: [{ slot: 'มื้อ', menu: 'ชื่อเมนูฮาลาลไทย/ใต้', kcal: 400, protein: 35, why: 'เหตุผลสั้น' }],
            toughLoveWarning: warningFieldDesc,
            spokenVoiceBrief: spokenBriefDesc,
        }),
    ].filter(Boolean).join('\n');
}

// ── Manager Factory ──────────────────────────────────────────────────────────
function createHealthAiCoach({
    pushManager = null,
    phoneBridge = null,
    weightCoach = null,
    getVoiceCall = () => null,
    personalMap = null,
    telegramSender = null,
    logger = console,
} = {}) {
    let timer = null;
    const avatarGamify = createHealthAvatarGamify({ logger });

    function sendTelegramHtml(html) {
        if (typeof telegramSender === 'function') {
            return Promise.resolve(telegramSender(html));
        }
        if (process.env.HEALTH_AI_OFFLINE === '1' || process.env.VOICE_CALL_TEST === '1') {
            return Promise.resolve({ ok: true, skipped: 'test_mode' });
        }
        return new Promise((resolve) => {
            execFile('python3', [TELEGRAM_SCRIPT, html], { timeout: 15000 }, (err, stdout, stderr) => {
                if (err) {
                    logger.error('[HealthAiCoach] Telegram failed:', err.message, stderr);
                    resolve({ ok: false, error: err.message });
                } else {
                    resolve({ ok: true, stdout: String(stdout || '').trim() });
                }
            });
        });
    }

    function isUserDrivingNow() {
        try {
            const minKmh = Math.max(10, Number(getCoachSettings().drivingSpeedKmh) || 20);
            if (personalMap && typeof personalMap.drivingHint === 'function') {
                const hint = personalMap.drivingHint();
                if (hint && hint.driving) return true;
            }
            const spd = personalDb.getRealtimeGpsSpeed({ staleSec: 180 });
            if (spd && spd.ok && spd.speedKmh >= minKmh) return true;
        } catch (_) {}
        return false;
    }

    function isQuietNow(settings, nowHm = bkkHm()) {
        const s = settings.quietStart || '23:30';
        const e = settings.quietEnd || '06:30';
        if (s > e) return nowHm >= s || nowHm < e;
        return nowHm >= s && nowHm < e;
    }

    function logIntervention({ triggerKey, tier = 'nudge', channel = 'push', title, message, callId = '', status = 'sent', meta = {} }) {
        const ts = Date.now();
        const info = db().prepare(`INSERT INTO hc_interventions
            (ts, date, trigger_key, tier, channel, title, message, call_id, status, meta_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(ts, bkkDate(ts), String(triggerKey), String(tier), String(channel),
                String(title).slice(0, 140), String(message).slice(0, 800),
                String(callId || ''), String(status), JSON.stringify(meta || {}));
        return { id: Number(info.lastInsertRowid), ts, date: bkkDate(ts), triggerKey, tier, channel, title, message, callId, status };
    }

    function listInterventions(limit = 30) {
        return db().prepare('SELECT * FROM hc_interventions ORDER BY ts DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 30)))
            .map((r) => {
                let meta = {};
                try { meta = JSON.parse(r.meta_json || '{}'); } catch (_) {}
                return {
                    id: r.id, ts: r.ts, date: r.date, time: bkkHm(r.ts),
                    triggerKey: r.trigger_key, tier: r.tier, channel: r.channel,
                    title: r.title, message: r.message, callId: r.call_id, status: r.status, meta,
                };
            });
    }

    function latestAnalysis(date = null) {
        const row = date
            ? db().prepare('SELECT * FROM hc_ai_analyses WHERE date = ? ORDER BY ts DESC LIMIT 1').get(date)
            : db().prepare('SELECT * FROM hc_ai_analyses ORDER BY ts DESC LIMIT 1').get();
        if (!row) return null;
        try {
            return {
                id: row.id,
                date: row.date,
                ts: row.ts,
                model: row.model,
                readinessScore: row.readiness_score,
                grade: row.grade,
                ...JSON.parse(row.summary_json),
            };
        } catch (_) { return null; }
    }

    function listChatMessages(limit = 30) {
        return db().prepare('SELECT * FROM hc_chat_messages ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(60, Number(limit) || 30)))
            .reverse()
            .map((r) => {
                let meta = {};
                try { meta = JSON.parse(r.meta_json || '{}'); } catch (_) {}
                return { id: r.id, ts: r.ts, time: bkkHm(r.ts), role: r.role, content: r.content, meta };
            });
    }

    function buildDashboard(date = bkkDate()) {
        const overview = personalDb.buildOverview();
        const weight = weightCoachMod.buildToday(date);
        const habits = listHabits(date);
        const ifThenPlans = listIfThenPlans();
        const forensics = analyzeForensics(date, overview, weight);
        const { readiness, risks, trajectory } = computeReadinessAndRisks(date, overview, weight, forensics, habits);
        const coachSettings = getCoachSettings();
        const science = healthScience.buildScienceBundle({
            date,
            nowTs: Date.now(),
            weight,
            forensics,
            readiness,
            habits,
            coachSettings,
        });
        const cachedAi = latestAnalysis(date) || latestAnalysis();
        const fallbackAi = buildFallbackAnalysis({ date, profile: overview.profile || {}, weight, forensics, readiness, risks, habits, coachSettings, science, ifThenPlans });

        // Enrich current phase exercises with animation guide metadata
        const phaseNum = weight.strength.phaseNumber || (weight.strength.cycleWeek <= 4 ? 1 : weight.strength.cycleWeek <= 8 ? 2 : 3);
        const restOverride = Number(weight.settings.workoutRestSec) || null;
        const allGuides = EXERCISE_GUIDES.map((g) => (restOverride ? { ...g, restSec: restOverride } : g));
        const currentExercises = allGuides.filter((g) => g.phase === phaseNum);
        const gamify = avatarGamify.buildGamifyState({ weight, habits, forensics }, date);
        const avatar = avatarGamify.getAvatarProfile();
        const weeklyReport = typeof weightCoachMod.weeklyReport === 'function' ? weightCoachMod.weeklyReport(date) : null;
        const fasting = getFastingState(Date.now(), weight);
        const bodyMetrics = computeBodyMetrics(overview.profile || {}, weight);

        return {
            ok: true,
            version: '4.0',
            date,
            generatedAt: Date.now(),
            profile: overview.profile,
            overview,
            weight,
            forensics,
            readiness,
            risks,
            trajectory,
            science,
            habits,
            ifThenPlans,
            avatar,
            gamify,
            weeklyReport,
            fasting,
            bodyMetrics,
            aiAnalysis: cachedAi || fallbackAi,
            aiAnalysisIsFreshToday: !!(cachedAi && cachedAi.date === date && !cachedAi.isFallback),
            exerciseGuides: {
                currentPhase: phaseNum,
                current: currentExercises,
                all: allGuides,
            },
            coachSettings,
            pausedNow: isPausedNow(coachSettings),
            presets: COACH_PRESETS,
            dietaryStyles: DIETARY_STYLES,
            sosProtocols: SOS_BREATHING_PROTOCOLS,
            interventions: listInterventions(20),
            chatHistory: listChatMessages(20),
            drivingNow: isUserDrivingNow(),
            voiceCallReady: !!(getVoiceCall && getVoiceCall()),
        };
    }

    async function runAiProtocol({ mode = 'meal_architect', note = '', date = bkkDate() } = {}) {
        const validModes = ['lapse_recovery', 'plateau_breaker', 'meal_architect', 'sleep_reset', 'full_clinical'];
        const chosen = validModes.includes(mode) ? mode : 'meal_architect';
        const state = buildDashboard(date);
        const sc = state.science;
        const w = state.weight;
        const sl = state.forensics.sleep;
        const aiPref = (state.coachSettings && state.coachSettings.aiPreferences) || DEFAULT_COACH_SETTINGS.aiPreferences;
        const dietInfo = DIETARY_STYLES[aiPref.dietaryStyle] || DIETARY_STYLES.halal_southern;

        if (chosen === 'full_clinical') {
            const out = await runAiAnalysis({ date, focus: note, force: true });
            return { ok: true, mode: chosen, ...out };
        }

        const modeSpecs = {
            lapse_recovery: {
                title: '🛡️ กู้สถานการณ์หลังหลุดกินเกิน (CBT-OB 72 ชม.)',
                goal: 'ป้องกัน Abstinence Violation Effect (ไม่โทษตัวเอง ไม่อดอาหารลงโทษ) จัดแผนปรับสมดุลนุ่มนวล 3 วัน (ลดคาร์บเบาๆ + ดันโปรตีนสูง + เดิน GLUT4 15 นาทีหลังมื้อ)',
                fallback: {
                    title: '🛡️ แผนกู้คืนสมดุล 72 ชม. แบบไร้อาการตบะแตก (CBT-OB)',
                    verdict: 'มื้อเดียวที่เกินงบเป็นเพียง "Lapse ชั่วคราว" ไม่ใช่ความล้มเหลวครับนายท่าน ห้ามอดข้าวพรุ่งนี้เด็ดขาดเพราะจะยิ่งกระตุ้นความหิวซ้ำ',
                    scienceNote: 'งานวิจัย CBT-OB ชี้ว่าการลงโทษตัวเองด้วยการอดอาหารเพิ่มโอกาสหลุดกินซ้ำ 2.4 เท่า การเกลี่ยพลังงานเบาๆ 3 วัน + เดินเปิดประตู GLUT4 ได้ผลดีกว่ามากครับ',
                    steps: [
                        'ทันทีตอนนี้: ดื่มน้ำเปล่า 500 มล. + ลุกเดินสบายๆ 15 นาทีเพื่อดึงกลูโคสเข้ากล้ามเนื้อ',
                        'วันพรุ่งนี้: กลับมากินตามงบปกติ (ลดข้าวลงเพียง ~150 kcal จากปกติ แต่คงโปรตีนสูงเท่าเดิม ~' + w.targets.protein + ' ก.)',
                        '48 ชม. ถัดไป: งดขึ้นชั่งหากกลัวน้ำหนักน้ำบวม (เกลือ/ไกลโคเจนจะสลายออกเองใน 2–3 วัน) และเข้านอนก่อน ' + (sc.circadian?.windows?.targetBedHm || '23:30') + ' น.',
                    ],
                    halalRescueMenu: 'อกไก่ย่างขมิ้นหรือปลากะพงนึ่งมะนาว + ผักสดเยอะๆ + ข้าวครึ่งทัพพี + น้ำเปล่า 500 มล. ก่อนกิน',
                },
            },
            plateau_breaker: {
                title: '🔬 แผนทะลุจุดตัน & พักไดเอต (NIDDK / MATADOR)',
                goal: 'วินิจฉัยภาวะน้ำหนักนิ่ง (แยกน้ำบวมออกจาก Metabolic Adaptation) ประเมิน NEAT ที่ตก และให้สูตร MATADOR Diet-Break 7 วันหรือปรับ Deficit',
                fallback: {
                    title: '🔬 แผนประเมินจุดตันและระบบเผาผลาญ (Hall/MATADOR)',
                    verdict: sc.hallModel.plateauMessage,
                    scienceNote: `แบบจำลอง Hall ประเมินการปรับตัวของระบบเผาผลาญราว −${sc.hallModel.adaptiveThermogenesisKcal} kcal/วัน และก้าวเดินที่ลดลงทำให้เสีย NEAT ~${sc.zone2Neat.hiddenNeatLossKcalDay} kcal/วัน`,
                    steps: [
                        `กู้ NEAT ที่หายไป: ดันก้าวเดินกลับขึ้นสู่ ${w.stepGoal.toLocaleString()} ก้าว/วัน (ได้พลังงานเผาผลาญเพิ่ม ~${sc.zone2Neat.goalStepKcal} kcal/วัน)`,
                        `เช็กแคลอรีล่องหน 3 วัน: น้ำมันผัด/ทอด กะทิ และเครื่องดื่มหวาน (มักแฝง +250–450 kcal/วัน)`,
                        `วางแผน MATADOR Diet Break: ทุก 6–8 สัปดาห์ให้กินเท่าค่าบำรุง ~${sc.hallModel.dietBreak.maintenanceKcal} kcal/วัน เป็นเวลา 7 วัน (โปรตีนสูงเท่าเดิม) เพื่อฟื้นฮอร์โมน Leptin และ BMR`,
                    ],
                    halalRescueMenu: 'ช่วงฟื้นระบบเผาผลาญ: เพิ่มคาร์บเชิงซ้อน (ข้าวไรซ์เบอร์รี/มันหวาน) + โปรตีนลีนฮาลาลให้ถึง ' + sc.hallModel.dietBreak.maintenanceKcal + ' kcal/วัน',
                },
            },
            meal_architect: {
                title: '🥗 สถาปนิกมื้ออาหารฮาลาล GLP-1 ธรรมชาติ',
                goal: 'ออกแบบมื้อถัดไปตามงบแคลอรีและโปรตีนที่เหลือจริงวันนี้ ใช้ลำดับการกิน (น้ำ 500มล. -> ผัก -> โปรตีน -> ข้าว) และอาหารไม่แปรรูป (Anti-UPF) ฮาลาลไทย-ใต้ 100%',
                fallback: {
                    title: `🥗 แผนมื้อฮาลาลกระตุ้น GLP-1 ธรรมชาติ (งบเหลือ ${Math.max(0, w.remainingKcal)} kcal)`,
                    verdict: `วันนี้ขาดโปรตีนอีก ${Math.max(0, Math.round(w.targets.protein - w.eaten.protein))} ก. · คะแนน GLP-1 ธรรมชาติตอนนี้ ${sc.glp1.score}/100 · ปิดครัว ${sc.circadian.windows.kitchenCloseHm} น.`,
                    scienceNote: 'สูตร Food Sequencing (น้ำ 500 มล. → ผัก → โปรตีน ≥35 ก. → ข้าวทีหลัง) ช่วยลดน้ำตาลพุ่งหลังมื้อได้ 20–35% และทำให้อิ่มยาวกว่าเดิมโดยไม่ใช้ยาครับ',
                    steps: [
                        'ก่อนกิน 20 นาที: ดื่มน้ำเปล่า 300–500 มล. (Davy RCT)',
                        'จานหลักฮาลาล: ปลากะพงนึ่งมะนาว / อกไก่ย่างขมิ้น / ต้มยำปลาน้ำใส + ไข่ต้ม 2 ฟอง + ผักลวก/แตงกวา (โปรตีน ~40 ก.)',
                        'คาร์บปิดท้าย: ข้าวสวยครึ่งทัพพี (กินหลังโปรตีนและผัก) แล้วเดินย่อย 15 นาทีหลังมื้อทันที',
                    ],
                    halalRescueMenu: 'มื้อเย็นก่อน ' + sc.circadian.windows.kitchenCloseHm + ' น.: เกาเหลาไก่ตุ๋นไม่เจียวกาก + ไข่ต้ม 2 ฟอง + ฝรั่งครึ่งลูก (~380 kcal · โปรตีน 38 ก.)',
                },
            },
            sleep_reset: {
                title: '🌙 โปรแกรมรีเซ็ตนาฬิกาชีวภาพ 7 วัน (Phase-Advance)',
                goal: 'วางแผนขยับเวลานอนดึกกลับมาเข้าโซนเผาผลาญไขมัน (22:30–23:30) ทีละ 30 นาที พร้อมจุดตัดคาเฟอีน แสงแดดเช้า และเวลาปิดครัว',
                fallback: {
                    title: `🌙 แผนรีเซ็ตเวลานอน 7 วัน (จาก ${sl.avgBedtimeHm || 'ดึก'} น. → ${sc.circadian.windows.targetBedHm} น.)`,
                    verdict: `หนี้การนอนสะสม ${sl.sleepDebtHours7d || 0} ชม. กำลังดันฮอร์โมนหิว Ghrelin พุ่ง +${sl.ghrelinRiskPct || 0}% — การดึงเวลานอนกลับคือคันโยกลดน้ำหนักที่แรงที่สุดของนายท่านครับ`,
                    scienceNote: 'นาฬิกาชีวภาพ (SCN) ขยับเร็วขึ้นได้อย่างเสถียรทีละ ~30 นาทีทุก 2 คืนเมื่อใช้แสงแดดเช้า + จุดตัดคาเฟอีน 9 ชม.ก่อนนอน + ปิดครัวก่อนนอน 3 ชม.',
                    steps: [
                        `รับแสงแดดธรรมชาติภายใน 30 นาทีหลังตื่นนอนอย่างน้อย 10 นาที (ตั้งเวลาหลั่งเมลาโทนินคืนนี้)`,
                        `หยุดคาเฟอีนหลัง ${sc.circadian.windows.caffeineCutoffHm} น. และปิดครัวอาหารหลัง ${sc.circadian.windows.kitchenCloseHm} น.`,
                        `คืนที่ 1–2 ขยับนอนเร็วขึ้น 30 น., คืนที่ 3–4 เร็วขึ้นอีก 30 น. พร้อมเปิดสายโทรเตือนเข้านอนจากวาฮิดเวลา ${sc.circadian.windows.targetBedHm} น.`,
                    ],
                    halalRescueMenu: 'ก่อนนอนถ้าหิวมาก: น้ำอุ่นหรือชาคาโมมายล์ไม่หวาน + หายใจ Physiological Sigh 5 รอบครับ',
                },
            },
        };

        const spec = modeSpecs[chosen];
        let result = spec.fallback;
        let model = 'science-fallback';

        if (process.env.HEALTH_AI_OFFLINE !== '1') {
            const activeP = personaManager.getActivePersona();
            const protoRuleLine = activeP.id === 'aiteng'
                ? 'กฎเหล็ก: พูด "กู-มึง" ปากร้ายกวนตีนแต่เป็นห่วงเพื่อนจริง ห้ามใช้ "ครับ/ขอรับ/ค่ะ/คะ/นายท่าน/บ่าว" เด็ดขาด'
                : (activeP.id === 'wahid'
                    ? 'กฎเหล็ก: เรียก "นายท่าน" แทนตัว "บ่าว" ลงท้าย "ครับ / ขอรับ" เท่านั้น ห้ามใช้ "ค่ะ/คะ/นะคะ" เด็ดขาด'
                    : `กฎเหล็ก: เรียก "${activeP.userTitle}" แทนตัว "${activeP.selfPronoun}" ตามบุคลิกของ "${activeP.name}"`);
            const prompt = [
                `${personaManager.buildCoachPersonaHeader(activeP)} — ผู้เชี่ยวชาญเวชศาสตร์การลดน้ำหนัก (Bio-OS v3.0)`,
                protoRuleLine,
                `กฎอาหาร: ${dietInfo.promptNote}${aiPref.avoidFoods ? ` · ห้าม/เลี่ยง: ${aiPref.avoidFoods}` : ''}`,
                `โหมดปฏิบัติการ: ${spec.title} — ${spec.goal}`,
                note ? `ข้อมูลเพิ่มเติมจาก${activeP.userTitle}: "${String(note).slice(0, 300)}"` : '',
                `ตัวเลขสดวันนี้: น้ำหนัก ${w.progress.currentKg}→${w.progress.goalKg} กก., กินแล้ว ${w.eaten.kcal}/${w.targets.kcal} kcal (เหลือ ${w.remainingKcal}), โปรตีน ${w.eaten.protein}/${w.targets.protein} ก., น้ำ ${w.water}/${w.targets.waterMl} มล., ก้าว ${w.steps}/${w.stepGoal}, เวท 7 วัน ${state.forensics.movement.workouts7d} ครั้ง, เฉลี่ยนอน ${sl.avgBedtimeHm || '—'} น. (หนี้นอน ${sl.sleepDebtHours7d} ชม., Ghrelin +${sl.ghrelinRiskPct}%), GLP-1 score ${sc.glp1.score}/100, ปิดครัว ${sc.circadian.windows.kitchenCloseHm} น., TDEE บำรุง ${sc.hallModel.effectiveTdeeNow} kcal`,
                'ตอบเป็น JSON เท่านั้น:',
                '{"title":"หัวข้อแผนสั้นคม","verdict":"สรุปสถานการณ์จากตัวเลขจริง 1-2 ประโยค","scienceNote":"อ้างอิงกลไกวิทยาศาสตร์สั้นๆ 1-2 ประโยค","steps":["ขั้นตอนที่ 1 ทำได้ทันที","ขั้นตอนที่ 2","ขั้นตอนที่ 3"],"halalRescueMenu":"เมนูฮาลาลไทย/ใต้แนะนำ 1 ประโยคพร้อมแคล/โปรตีน"}',
            ].filter(Boolean).join('\n');

            const ai = await callGeminiJson(prompt, { timeoutMs: 28000, temperature: 0.3 });
            if (ai.ok && ai.parsed && ai.parsed.title) {
                const p = ai.parsed;
                result = {
                    title: String(p.title).slice(0, 140),
                    verdict: String(p.verdict || '').slice(0, 340),
                    scienceNote: String(p.scienceNote || '').slice(0, 340),
                    steps: Array.isArray(p.steps) && p.steps.length ? p.steps.slice(0, 4).map((x) => String(x).slice(0, 260)) : spec.fallback.steps,
                    halalRescueMenu: String(p.halalRescueMenu || spec.fallback.halalRescueMenu).slice(0, 260),
                };
                model = ai.model;
            }
        }

        return { ok: true, mode: chosen, model, ts: Date.now(), protocol: result };
    }

    async function runAiAnalysis({ date = bkkDate(), focus = '', force = false } = {}) {
        const state = buildDashboard(date);
        if (!force && state.aiAnalysisIsFreshToday && Date.now() - state.aiAnalysis.ts < 30 * 60000 && !focus) {
            return { ok: true, cached: true, analysis: state.aiAnalysis, readiness: state.readiness };
        }
        const prompt = buildAiDiagnosisPrompt(state, { focus });
        const ai = await callGeminiJson(prompt);
        let result;
        let model = 'deterministic-fallback';
        if (ai.ok && ai.parsed) {
            const p = ai.parsed;
            result = {
                headline: String(p.headline || '').slice(0, 260) || state.aiAnalysis.headline,
                metabolicGrade: ['S', 'A', 'B', 'C', 'D'].includes(p.metabolicGrade) ? p.metabolicGrade : state.readiness.grade,
                readinessVerdict: String(p.readinessVerdict || '').slice(0, 320),
                rootCauses: Array.isArray(p.rootCauses) ? p.rootCauses.slice(0, 4).map((x) => ({
                    title: String(x.title || '').slice(0, 120),
                    evidence: String(x.evidence || '').slice(0, 220),
                    fix: String(x.fix || '').slice(0, 240),
                })) : [],
                nextActionNow: p.nextActionNow && typeof p.nextActionNow === 'object' ? {
                    title: String(p.nextActionNow.title || '').slice(0, 120),
                    detail: String(p.nextActionNow.detail || '').slice(0, 260),
                    durationMin: Math.max(1, Math.min(90, Number(p.nextActionNow.durationMin) || 15)),
                    visualKind: String(p.nextActionNow.visualKind || 'walk'),
                } : state.aiAnalysis.nextActionNow,
                mealPlanToday: Array.isArray(p.mealPlanToday) ? p.mealPlanToday.slice(0, 4).map((m) => ({
                    slot: String(m.slot || '').slice(0, 60),
                    menu: String(m.menu || '').slice(0, 140),
                    kcal: Math.max(0, Number(m.kcal) || 0),
                    protein: Math.max(0, Number(m.protein) || 0),
                    why: String(m.why || '').slice(0, 180),
                })) : [],
                toughLoveWarning: String(p.toughLoveWarning || '').slice(0, 400),
                spokenVoiceBrief: String(p.spokenVoiceBrief || '').slice(0, 380),
                isFallback: false,
            };
            model = ai.model;
        } else {
            result = buildFallbackAnalysis(state);
        }

        const ts = Date.now();
        const info = db().prepare(`INSERT INTO hc_ai_analyses (date, ts, model, readiness_score, grade, summary_json)
            VALUES (?, ?, ?, ?, ?, ?)`)
            .run(date, ts, model, state.readiness.score, result.metabolicGrade, JSON.stringify(result));
        return {
            ok: true,
            cached: false,
            model,
            analysis: { id: Number(info.lastInsertRowid), date, ts, model, readinessScore: state.readiness.score, ...result },
            readiness: state.readiness,
        };
    }

    async function chatWithCoach({ message = '', date = bkkDate() } = {}) {
        const text = String(message || '').trim().slice(0, 800);
        if (!text) return { ok: false, error: 'กรุณาพิมพ์คำถามถึงวาฮิดครับ' };
        const state = buildDashboard(date);
        const now = Date.now();
        db().prepare('INSERT INTO hc_chat_messages (ts, role, content, meta_json) VALUES (?, ?, ?, ?)')
            .run(now, 'user', text, '{}');

        const activeP = personaManager.getActivePersona();
        const history = listChatMessages(8).map((m) => `${m.role === 'user' ? activeP.userTitle : activeP.name}: ${m.content}`).join('\n');
        const aiPref = (state.coachSettings && state.coachSettings.aiPreferences) || DEFAULT_COACH_SETTINGS.aiPreferences;
        const dietInfo = DIETARY_STYLES[aiPref.dietaryStyle] || DIETARY_STYLES.halal_southern;
        const prompt = [
            `${personaManager.buildCoachPersonaHeader()} (โค้ชลดน้ำหนักและสุขภาพ)`,
            activeP.id === 'aiteng'
                ? 'กฎเหล็ก: พูด "กู-มึง" ปากร้ายกวนตีนแต่เป็นห่วงเพื่อนจริง ห้ามใช้ "ครับ/ขอรับ/ค่ะ/คะ/นายท่าน/บ่าว" เด็ดขาด'
                : `กฎเหล็ก: เรียก "${activeP.userTitle}" แทนตัว "${activeP.selfPronoun}" ${activeP.id === 'wahid' ? 'ลงท้าย "ครับ / ขอรับ" เท่านั้น ห้าม "ค่ะ/คะ/นะคะ" เด็ดขาด' : ''}`,
            `กฎอาหาร: ${dietInfo.promptNote}${aiPref.avoidFoods ? ` · ห้าม/เลี่ยง: ${aiPref.avoidFoods}` : ''}`,
            aiPref.customInstruction ? `คำสั่งพิเศษจากนายท่าน: ${aiPref.customInstruction}` : '',
            `บริบทสดวันนี้ (${date} ${bkkHm()}):`,
            `- น้ำหนักแนวโน้ม: ${state.weight.progress.currentKg} กก. → เป้า ${state.weight.progress.goalKg} กก. (เหลือ ${state.weight.progress.toGoKg} กก.)`,
            `- แคลอรีวันนี้: กินแล้ว ${state.weight.eaten.kcal} / ${state.weight.targets.kcal} kcal (เหลือ ${state.weight.remainingKcal} kcal), โปรตีน ${state.weight.eaten.protein}/${state.weight.targets.protein} ก.`,
            `- น้ำดื่ม: ${state.weight.water}/${state.weight.targets.waterMl} มล., ก้าวเดิน: ${state.weight.steps}/${state.weight.stepGoal} ก้าว`,
            `- การนอน: ล่าสุด ${state.forensics.sleep.latestNight ? (state.forensics.sleep.latestNight.mainMin / 60).toFixed(1) + ' ชม. (เข้านอน ' + state.forensics.sleep.latestNight.bedtimeHm + ')' : 'ไม่มีข้อมูล'}, เฉลี่ยเข้านอน ${state.forensics.sleep.avgBedtimeHm || '—'} น.`,
            `- คะแนนความพร้อม: ${state.readiness.score}/100, ความเสี่ยงเด่น: ${state.risks.slice(0, 3).map((r) => r.title).join(', ')}`,
            state.science ? `- วิทยาศาสตร์ Bio-OS v3.0: คะแนน GLP-1 ธรรมชาติ ${state.science.glp1.score}/100, ช่วงชีวภาพตอนนี้ "${state.science.circadian.phaseTitle}" (ปิดครัว ${state.science.circadian.windows.kitchenCloseHm} น.), Zone 2 ${state.science.zone2Neat.zone2BpmRange}, NEAT ที่หายไป ${state.science.zone2Neat.hiddenNeatLossKcalDay} kcal/วัน, แรงกดเข่าที่จะเบาลงเมื่อถึงเป้า ${state.science.hallModel.kneeRelief.totalAtGoalPerStepKg} กก./ก้าว, ความเสี่ยง 12 ชม. สูงสุด: ${state.science.riskForecast.highestRisk.title} (${state.science.riskForecast.highestRisk.probabilityPct}%)` : '',
            `บทสนทนาล่าสุด:\n${history}`,
            `ตอบคำถาม${activeP.userTitle}แบบกระชับ ชัดเจน นำไปทำตามได้ทันที พร้อมระบุแนะนำ action ถ้าเหมาะสม ตอบเป็น JSON เท่านั้น:`,
            JSON.stringify({
                reply: activeP.id === 'aiteng'
                    ? 'คำตอบภาษาไทยแบบไอ้เท่งเพื่อนซี้ปากร้ายพูดมึง-กู (กระชับ 2-5 ประโยค ห้ามพูดครับ/นายท่าน)'
                    : `คำตอบภาษาไทยตามสไตล์ของ${activeP.name} (กระชับ 2-5 ประโยค)`,
                suggestedAction: 'none|add_water|open_sos|open_studio|call_now|log_meal',
                quickReplies: ['คำถามต่อ 1', 'คำถามต่อ 2'],
            }),
        ].join('\n');

        const ai = await callGeminiJson(prompt, { timeoutMs: 30000, temperature: 0.35 });
        let reply;
        let suggestedAction = 'none';
        let quickReplies = ['จัดมื้อเย็นไม่เกินเป้า', 'คืนนี้นอนยังไงให้หลับไว', 'หิวดึกทำไงดี'];
        let model = 'fallback';
        if (ai.ok && ai.parsed && ai.parsed.reply) {
            reply = String(ai.parsed.reply).slice(0, 1200);
            suggestedAction = String(ai.parsed.suggestedAction || 'none');
            if (Array.isArray(ai.parsed.quickReplies) && ai.parsed.quickReplies.length) {
                quickReplies = ai.parsed.quickReplies.slice(0, 3).map((x) => String(x).slice(0, 60));
            }
            model = ai.model;
        } else {
            const rem = Math.max(0, state.weight.remainingKcal);
            const prot = Math.max(0, Math.round(state.weight.targets.protein - state.weight.eaten.protein));
            reply = activeP.id === 'aiteng'
                ? `เออๆ ฟังนะไอ้เวร ตอนนี้งบแคลอรีวันนี้เหลือ ${rem} kcal ขาดโปรตีนอีกตั้ง ${prot} ก. ไปแดกน้ำก่อน 1 แก้ว แล้วหาอะไรฮาลาลโปรตีนสูงกินอย่างอกไก่ย่าง/ปลานึ่ง/ไข่ต้มกับข้าวครึ่งทัพพี เสร็จแล้วไปเดินย่อย 15 นาทีด้วย อย่าขี้เกียจ!`
                : `รับทราบครับนายท่าน ตอนนี้งบแคลอรีวันนี้เหลือ ${rem} kcal และยังขาดโปรตีน ${prot} ก. บ่าวแนะนำดื่มน้ำ 1 แก้วก่อน แล้วเลือกมื้อฮาลาลโปรตีนสูง เช่น อกไก่ย่าง/ปลานึ่ง/ไข่ต้มกับข้าวครึ่งทัพพี พร้อมเดินย่อย 15 นาทีหลังมื้อครับ`;
        }

        const ts2 = Date.now();
        db().prepare('INSERT INTO hc_chat_messages (ts, role, content, meta_json) VALUES (?, ?, ?, ?)')
            .run(ts2, 'assistant', reply, JSON.stringify({ model, suggestedAction, quickReplies }));
        return {
            ok: true,
            reply,
            suggestedAction,
            quickReplies,
            model,
            messages: listChatMessages(20),
        };
    }

    async function cravingSos({ craving = '', mood = 'hungry', date = bkkDate() } = {}) {
        const state = buildDashboard(date);
        const rem = state.weight.remainingKcal;
        const protLeft = Math.max(0, Math.round(state.weight.targets.protein - state.weight.eaten.protein));
        const crText = String(craving || '').trim().slice(0, 160);
        const matched = HALAL_SWAPS.filter((s) => !crText || s.cravingMatch.test(crText));
        const swaps = (matched.length ? matched : HALAL_SWAPS).slice(0, 3);

        let aiPepTalk = `ใจเย็นๆ ก่อนครับนายท่าน ความอยากอาหารส่วนใหญ่จะพีคอยู่แค่ 3–5 นาทีแล้วค่อยๆ ลดลง ลองดื่มน้ำเย็น 1 แก้ว หายใจตามวงแหวน 4-7-8 สัก 3 รอบก่อนนะครับ (ตอนนี้งบวันนี้${rem >= 0 ? `เหลือ ${rem} kcal` : `เกินเป้า ${-rem} kcal`}, ขาดโปรตีน ${protLeft} ก.)`;
        if (crText && process.env.HEALTH_AI_OFFLINE !== '1') {
            const prompt = [
                `${personaManager.buildCoachPersonaHeader()} (ฮาลาล 100% ห้ามหมู)`,
                `นายท่านกำลังอยากกิน: "${crText}" (อารมณ์: ${mood})`,
                `สถานะวันนี้: เหลืองบ ${rem} kcal, ขาดโปรตีน ${protLeft} ก., เวลา ${bkkHm()} น.`,
                'ตอบเป็น JSON เท่านั้น: {"pepTalk":"คำปลอบและช่วยเบรกสั้นๆ 2 ประโยค","customSwap":{"name":"เมนูฮาลาลทดแทนที่ฟินใกล้เคียง","kcal":180,"protein":18,"savesKcal":350,"why":"เหตุผลสั้น"}}',
            ].join('\n');
            const ai = await callGeminiJson(prompt, { timeoutMs: 18000, temperature: 0.35 });
            if (ai.ok && ai.parsed) {
                if (ai.parsed.pepTalk) aiPepTalk = String(ai.parsed.pepTalk).slice(0, 320);
                if (ai.parsed.customSwap && ai.parsed.customSwap.name) {
                    swaps.unshift({
                        category: 'ai',
                        name: String(ai.parsed.customSwap.name).slice(0, 120),
                        kcal: Number(ai.parsed.customSwap.kcal) || 180,
                        protein: Number(ai.parsed.customSwap.protein) || 15,
                        savesKcal: Number(ai.parsed.customSwap.savesKcal) || 300,
                        why: String(ai.parsed.customSwap.why || '').slice(0, 180),
                    });
                }
            }
        }

        logIntervention({
            triggerKey: 'craving_sos',
            tier: 'sos',
            channel: 'in_app',
            title: '🆘 เปิดโหมดหยุดหิวดึก/อยากของหวาน',
            message: crText ? `อยากกิน: ${crText}` : 'เปิดโหมดหายใจ Urge-Surfing',
            status: 'active',
        });

        const sosKey = (state.coachSettings && state.coachSettings.uiPreferences && state.coachSettings.uiPreferences.sosBreathing) || '4-7-8';
        const breathingProtocol = SOS_BREATHING_PROTOCOLS[sosKey] || SOS_BREATHING_PROTOCOLS['4-7-8'];

        return {
            ok: true,
            remainingKcal: rem,
            proteinLeft: protLeft,
            waterToday: state.weight.water,
            pepTalk: aiPepTalk,
            swaps: swaps.slice(0, 4),
            breathingProtocol,
        };
    }

    // ── Outbound Intervention Dispatch (Push / Telegram / Voice Call) ────────
    async function dispatchIntervention({
        triggerKey,
        tier = 'nudge',
        channel = 'push',
        title,
        message,
        voiceSummary = '',
        urgency = 'important',
        bypassQuietHours = false,
        respectDriving = true,
        manual = false,
    }) {
        const settings = getCoachSettings();
        if (!manual && !settings.enabled) {
            return { ok: false, status: 'disabled', reason: 'coach_disabled' };
        }
        if (!manual && isPausedNow(settings)) {
            return { ok: false, status: 'paused', reason: settings.pauseReason || 'paused', pauseUntil: settings.pauseUntil };
        }
        if (!manual && Array.isArray(settings.activeDays) && settings.activeDays.length && !settings.activeDays.includes(bkkDow())) {
            return { ok: false, status: 'inactive_day' };
        }
        if (channel === 'off') {
            return { ok: false, status: 'off' };
        }
        if (!manual && !bypassQuietHours && isQuietNow(settings)) {
            const rec = logIntervention({ triggerKey, tier, channel: 'quiet_suppressed', title, message, status: 'deferred_quiet' });
            return { ok: true, status: 'deferred_quiet', record: rec };
        }

        // Driving safety check for automatic phone calls
        if (!manual && respectDriving && settings.drivingGuard && channel === 'call' && isUserDrivingNow()) {
            const rec = logIntervention({ triggerKey, tier, channel: 'push', title, message, status: 'deferred_driving' });
            return { ok: true, status: 'deferred_driving', record: rec };
        }

        // Global call cooldown check for automatic calls
        if (!manual && channel === 'call') {
            const lastCallTs = kvGet('last_auto_call_ts', 0) || 0;
            const cooldownMs = (settings.minCallCooldownMin || 90) * 60000;
            if (Date.now() - lastCallTs < cooldownMs) {
                channel = settings.telegramEnabled ? 'telegram' : 'push';
            }
        }

        // Phone Call via voiceCall.triggerOutboundCall
        if (channel === 'call') {
            const vc = getVoiceCall && getVoiceCall();
            if (vc && typeof vc.triggerOutboundCall === 'function' && (manual || settings.callsEnabled)) {
                const spoken = voiceSummary || message;
                const callRes = await vc.triggerOutboundCall({
                    title,
                    reason: `health_coach:${triggerKey}`,
                    summary: spoken,
                    urgency,
                    category: 'healthAnomaly',
                    bypassQuietHours,
                    extra: {
                        source: 'health_ai_coach',
                        triggerKey,
                        url: '/health',
                    },
                });
                if (!manual && callRes && callRes.action === 'incoming_call') {
                    kvSet('last_auto_call_ts', Date.now());
                }
                const rec = logIntervention({
                    triggerKey,
                    tier: 'call',
                    channel: 'call',
                    title,
                    message: spoken,
                    callId: (callRes && callRes.callId) || '',
                    status: (callRes && callRes.action) || 'sent',
                    meta: { urgency, bypassQuietHours, quietHours: callRes && callRes.quietHours },
                });
                // Also mirror to Telegram if enabled so user sees summary even if missed call
                if (settings.telegramEnabled && settings.mirrorCallToTelegram !== false) {
                    sendTelegramHtml(`📞 <b>${escHtml(title)}</b>\n${escHtml(message)}\n\n🔗 <a href="https://homelab.tail285279.ts.net/health">เปิดศูนย์สุขภาพวาฮิด</a>`).catch(() => {});
                }
                return { ok: true, channel: 'call', callRes, record: rec };
            }
            // Fallback to Telegram or Push if voiceCall not wired/enabled
            channel = settings.telegramEnabled ? 'telegram' : 'push';
        }

        if (channel === 'telegram' && (manual || settings.telegramEnabled)) {
            const tg = await sendTelegramHtml(`🩺 <b>${escHtml(title)}</b>\n${escHtml(message)}\n\n🔗 <a href="https://homelab.tail285279.ts.net/health">เปิดศูนย์สุขภาพวาฮิด</a> · <a href="https://homelab.tail285279.ts.net/weight">ถ่ายรูปอาหาร</a>`);
            if (pushManager && typeof pushManager.emitNativeNotification === 'function') {
                pushManager.emitNativeNotification({
                    type: 'ai_info', title, body: message, url: '/health', tag: `hc-${triggerKey}`, priority: 'high',
                    extra: { category: 'healthCoach', triggerKey },
                });
            }
            const rec = logIntervention({ triggerKey, tier, channel: 'telegram', title, message, status: tg && tg.ok ? 'sent' : 'failed' });
            return { ok: true, channel: 'telegram', telegram: tg, record: rec };
        }

        // Default Push Notification
        if (pushManager && typeof pushManager.emitNativeNotification === 'function') {
            pushManager.emitNativeNotification({
                type: 'ai_info', title, body: message, url: '/health', tag: `hc-${triggerKey}`, priority: 'high',
                extra: { category: 'healthCoach', triggerKey },
            });
        }
        const rec = logIntervention({ triggerKey, tier, channel: 'push', title, message, status: 'sent' });
        return { ok: true, channel: 'push', record: rec };
    }

    async function callUserNow({ reason = 'coaching', customMessage = '' } = {}) {
        const state = buildDashboard();
        const rem = state.weight.remainingKcal;
        const protLeft = Math.max(0, Math.round(state.weight.targets.protein - state.weight.eaten.protein));
        const sl = state.forensics.sleep;
        const activeP = personaManager.getActivePersona();
        const isTeng = activeP.id === 'aiteng';
        const pname = activeP.name;

        const presets = isTeng ? {
            coaching: {
                title: `🔥 ${pname}โทรจิกเรื่องสุขภาพ & ลดน้ำหนัก`,
                message: customMessage || `เฮ้ยไอ้เวร คะแนนความพร้อมวันนี้ ${state.readiness.score}/100 เหลืองบกินอีก ${Math.max(0, rem)} แคลอรี ขาดโปรตีนตั้ง ${protLeft} กรัม เดินไปแค่ ${state.weight.steps} ก้าว กูโทรมาจิกให้วางแผนมื้อหน้า อย่าแอบแดกเละเทะนะโว้ย!`,
            },
            craving_sos: {
                title: `🔥 ${pname}โทรด่าเบรกหิวดึก!`,
                message: customMessage || `ไอ้สัส หิวดึกอีกแล้วใช่ไหม! งบวันนี้${rem >= 0 ? `เหลือแค่ ${rem} แคลอรี` : `เกินไปแล้วตั้ง ${-rem} แคลอรี`} มึงวางของกินลงแล้วไปแดกน้ำเปล่า 1 แก้วเดี๋ยวนี้ คุยกับกูก่อน 1 นาทีอย่าเพิ่งตามใจปาก!`,
            },
            bedtime: {
                title: `🔥 ${pname}โทรด่าไล่ไปนอน!`,
                message: customMessage || `เฮ้ยไอ้เวร ดึกแล้วโว้ย มัวไถมือถือหาพ่อมึงอยู่เหรอ! 7 วันมานี้นอนเฉลี่ย ${sl.avgBedtimeHm || 'โคตรดึก'} เดี๋ยวก็หิวกลางดึกอ้วนอีก วางมือถือแล้วไปนอนเดี๋ยวนี้!`,
            },
            workout: {
                title: `🔥 ${pname}โทรจิกไปเล่นเวท 20 นาที`,
                message: customMessage || `ไอ้ขี้เกียจ วันนี้คิวเวทถนอมเข่า ${state.weight.strength.name} แค่ 6 ท่า 20 นาทีเองมึง ลุกไปเปิดหน้าสุขภาพแล้วทำเดี๋ยวนี้ อย่าอ้าง!`,
            },
            morning: {
                title: `🔥 ${pname}โทรปลุกเช็กอินเช้า & ชั่งน้ำหนัก`,
                message: customMessage || `ตื่นได้แล้วโว้ยไอ้เวร! ${sl.latestNight ? `เมื่อคืนนอนไป ${(sl.latestNight.mainMin / 60).toFixed(1)} ชั่วโมง` : ''} รีบขึ้นชั่งเครื่อง S400 แล้วแดกน้ำ 2 แก้ว เป้าวันนี้ ${state.weight.targets.kcal} แคลอรี โปรตีน ${state.weight.targets.protein} กรัม ห้ามเบี้ยว!`,
            },
        } : {
            coaching: {
                title: `📞 ${pname}โทรโค้ชสุขภาพ & ลดน้ำหนัก`,
                message: customMessage || (state.aiAnalysis && state.aiAnalysis.spokenVoiceBrief)
                    || `เรียนนายท่านครับ คะแนนความพร้อมวันนี้ ${state.readiness.score}/100 เหลืองบ ${Math.max(0, rem)} แคลอรี ขาดโปรตีน ${protLeft} กรัม เดินไปแล้ว ${state.weight.steps} ก้าว บ่าวโทรมาติดตามและช่วยวางแผนมื้อถัดไปครับ`,
            },
            craving_sos: {
                title: `🆘 ${pname}โทรช่วยเบรกความหิว!`,
                message: customMessage || `ใจเย็นๆ ครับนายท่าน บ่าว${pname}โทรมาอยู่เป็นเพื่อนช่วยเบรกความอยากอาหาร ตอนนี้งบวันนี้${rem >= 0 ? `เหลือ ${rem} แคลอรี` : `เกินเป้า ${-rem} แคลอรี`} ลองดื่มน้ำ 1 แก้วแล้วคุยกับบ่าวสัก 1 นาทีก่อนตัดสินใจกินนะครับ`,
            },
            bedtime: {
                title: `🌙 ${pname}โทรเตือนเข้านอนแก้พฤติกรรมนอนดึก`,
                message: customMessage || `เรียนนายท่านครับ ได้เวลาเข้านอนแล้วขอรับ 7 วันที่ผ่านมาเข้านอนเฉลี่ย ${sl.avgBedtimeHm || 'ดึกมาก'} ทำให้ฮอร์โมนหิวพุ่งและลดน้ำหนักช้า คืนนี้วางมือถือแล้วพักผ่อนให้เต็มที่เพื่อการเผาผลาญไขมันที่ดีขึ้นนะครับ`,
            },
            workout: {
                title: `🏋️ ${pname}โทรชวนเวท 20 นาที`,
                message: customMessage || `เรียนนายท่านครับ วันนี้ถึงคิวเวทถนอมเข่า ${state.weight.strength.name} แค่ 6 ท่า 20 นาที เปิดแอนิเมชันบนหน้า /health แล้วเริ่มไปพร้อมบ่าวเลยขอรับ`,
            },
            morning: {
                title: `☀️ ${pname}โทรเช็กอินเช้า & แผนลดน้ำหนัก`,
                message: customMessage || `อรุณสวัสดิ์ครับนายท่าน ${sl.latestNight ? `เมื่อคืนนอนไป ${(sl.latestNight.mainMin / 60).toFixed(1)} ชั่วโมง` : ''} อย่าลืมขึ้นชั่งเครื่อง S400 และดื่มน้ำ 2 แก้ว เป้าวันนี้ ${state.weight.targets.kcal} แคลอรี โปรตีน ${state.weight.targets.protein} กรัมครับ`,
            },
        };
        const chosen = presets[reason] || presets.coaching;
        return dispatchIntervention({
            triggerKey: `manual_${reason}`,
            tier: 'call',
            channel: 'call',
            title: chosen.title,
            message: chosen.message,
            voiceSummary: chosen.message,
            urgency: 'important',
            bypassQuietHours: true,
            respectDriving: false,
            manual: true,
        });
    }

    async function sendTelegramDigest(date = bkkDate()) {
        const state = buildDashboard(date);
        const { weight, forensics, readiness, risks, habits } = state;
        const doneHabits = habits.filter((h) => h.doneToday).length;
        const sl = forensics.sleep;
        const topRisk = risks.find((r) => r.severity === 'critical' || r.severity === 'warn');

        const lines = [
            `🧬 <b>รายงานสุขภาพ &amp; ลดน้ำหนักประจำวัน (${date})</b>`,
            `📊 <b>Metabolic Readiness:</b> ${readiness.score}/100 (เกรด ${readiness.grade})`,
            `⚖️ <b>น้ำหนักแนวโน้ม:</b> ${weight.progress.currentKg} กก. → เป้า ${weight.progress.goalKg} กก. (เหลือ ${Math.max(0, weight.progress.toGoKg)} กก.)`,
            `🍽️ <b>โภชนาการ:</b> ${weight.eaten.kcal} / ${weight.targets.kcal} kcal (${weight.remainingKcal >= 0 ? `เหลือ ${weight.remainingKcal}` : `เกิน ${-weight.remainingKcal}`}) · โปรตีน ${weight.eaten.protein}/${weight.targets.protein} ก.`,
            `💧 <b>น้ำดื่ม:</b> ${weight.water} / ${weight.targets.waterMl} มล. · 🚶 <b>ก้าวเดิน:</b> ${weight.steps.toLocaleString()} / ${weight.stepGoal.toLocaleString()}`,
            `🌙 <b>การนอน:</b> ${sl.latestNight ? `${(sl.latestNight.mainMin / 60).toFixed(1)} ชม. (เข้านอน ${sl.latestNight.bedtimeHm} น.)` : 'รอซิงก์'} · เฉลี่ยเข้านอน ${sl.avgBedtimeHm || '—'} น.`,
            `✅ <b>พันธสัญญานิสัยวันนี้:</b> ${doneHabits}/${habits.length} ข้อ`,
        ];
        if (topRisk) {
            lines.push(`\n⚠️ <b>จุดต้องแก้ด่วน:</b> ${escHtml(topRisk.title)}\n<i>${escHtml(topRisk.metric)}</i>`);
        }
        if (state.aiAnalysis && state.aiAnalysis.nextActionNow) {
            lines.push(`\n🎯 <b>ภารกิจถัดไป:</b> ${escHtml(state.aiAnalysis.nextActionNow.title)}`);
        }
        lines.push(`\n🔗 <a href="https://homelab.tail285279.ts.net/health">เปิดศูนย์บัญชาการสุขภาพ</a> · <a href="https://homelab.tail285279.ts.net/weight">ถ่ายรูปอาหาร</a>`);

        const tg = await sendTelegramHtml(lines.join('\n'));
        const rec = logIntervention({
            triggerKey: 'telegram_digest',
            tier: 'digest',
            channel: 'telegram',
            title: '📊 สรุปสุขภาพรายวันเข้า Telegram',
            message: `Readiness ${readiness.score}/100 · ${weight.eaten.kcal}/${weight.targets.kcal} kcal · ${weight.steps} ก้าว`,
            status: tg && tg.ok ? 'sent' : 'failed',
        });
        return { ok: !!(tg && tg.ok), telegram: tg, record: rec };
    }

    // ── Immediate Behavioral Hooks (called when meal or weight is logged) ────
    async function onMealLogged(meal) {
        try {
            const settings = getCoachSettings();
            if (!settings.enabled) return;
            const date = bkkDate();
            const d = weightCoachMod.buildToday(date);
            const mealHm = meal && meal.time ? meal.time : bkkHm();

            // 1. Late-night eating guard
            const lateCfg = settings.triggers.lateNightEatGuard;
            if (lateCfg && lateCfg.enabled && (mealHm >= (lateCfg.afterHm || '21:00') || mealHm < '04:00')) {
                const onceKey = `hc_sent:late_eat:${date}`;
                if (!kvGet(onceKey, null)) {
                    kvSet(onceKey, Date.now());
                    await dispatchIntervention({
                        triggerKey: 'lateNightEatGuard',
                        tier: 'warning',
                        channel: lateCfg.channel || 'telegram',
                        title: '🌙 เตือนมื้อดึก — ป้องกันไขมันสะสมตอนหลับ',
                        message: `นายท่านบันทึก "${meal.title}" (${meal.kcal} kcal) เวลา ${mealHm} น. บ่าวแนะนำเดินย่อยในบ้าน 10–15 นาที + ดื่มน้ำอุ่น 1 แก้ว และเว้นอย่างน้อย 2 ชม. ก่อนนอนครับ`,
                        urgency: 'important',
                        bypassQuietHours: false,
                    });
                }
            }

            // 2. Calorie overrun guard
            const overCfg = settings.triggers.calorieOverrun;
            const pct = (d.eaten.kcal / Math.max(1, d.targets.kcal)) * 100;
            if (overCfg && overCfg.enabled && pct >= (overCfg.thresholdPct || 105)) {
                const onceKey = `hc_sent:overrun:${date}`;
                if (!kvGet(onceKey, null)) {
                    kvSet(onceKey, Date.now());
                    const over = Math.round(d.eaten.kcal - d.targets.kcal);
                    await dispatchIntervention({
                        triggerKey: 'calorieOverrun',
                        tier: 'warning',
                        channel: overCfg.channel || 'push',
                        title: `⚠️ แคลอรีวันนี้เกินเป้าแล้ว (+${over} kcal)`,
                        message: `กินไปแล้ว ${d.eaten.kcal}/${d.targets.kcal} kcal ครับนายท่าน ไม่ต้องเครียดหรืออดพรุ่งนี้ — แค่ปิดครัวมื้อที่เหลือด้วยน้ำเปล่าและเดินเพิ่ม 15–20 นาทีช่วยคุมสมดุลได้ครับ`,
                        urgency: 'important',
                    });
                }
            }
        } catch (err) {
            logger.error('[HealthAiCoach] onMealLogged hook error:', err.message);
        }
    }

    async function onWeightLogged(weightRow) {
        try {
            const settings = getCoachSettings();
            if (!settings.enabled || !weightRow) return;
            const d = weightCoachMod.buildToday();
            const trend = d.progress.currentKg;
            const lost = d.progress.lostKg;
            const title = `⚖️ บันทึกน้ำหนัก ${weightRow.kg} กก. แล้วครับ`;
            const message = lost > 0
                ? `ยอดเยี่ยมครับนายท่าน แนวโน้มจริงอยู่ที่ ${trend} กก. (ลดไปแล้ว ${lost} กก. เหลืออีก ${Math.max(0, d.progress.toGoKg)} กก. ถึงเป้า ${d.progress.goalKg} กก.)`
                : `บันทึก ${weightRow.kg} กก. เรียบร้อยครับ แนวโน้มอยู่ที่ ${trend} กก. — โฟกัสคุมโปรตีนและเข้านอนไวขึ้นวันนี้ครับ`;
            if (settings.telegramEnabled) {
                sendTelegramHtml(`<b>${escHtml(title)}</b>\n${escHtml(message)}`).catch(() => {});
            }
        } catch (_) {}
    }

    // ── Scheduled Proactive Accountability Loop (Every 5 min) ────────────────
    async function tickInterventions(nowMs = Date.now()) {
        const settings = getCoachSettings();
        if (!settings.enabled) return { skipped: 'disabled' };
        if (isPausedNow(settings, nowMs)) return { skipped: 'paused', pauseUntil: settings.pauseUntil };
        const date = bkkDate(nowMs);
        const nowHm = bkkHm(nowMs);
        const dow = bkkDow(nowMs);
        if (Array.isArray(settings.activeDays) && settings.activeDays.length && !settings.activeDays.includes(dow)) {
            return { skipped: 'inactive_day', dow };
        }
        const tr = settings.triggers;
        const fired = [];

        const runOnce = async (key, fn) => {
            const k = `hc_sent:${key}:${date}`;
            if (kvGet(k, null)) return;
            kvSet(k, nowMs);
            const r = await fn();
            fired.push({ key, res: r });
        };

        let cachedState = null;
        const getState = () => (cachedState = cachedState || buildDashboard(date));

        // 1. Bedtime Guard Call (stops 01:30–04:15 AM chronic late sleep!)
        if (tr.bedtimeGuard && tr.bedtimeGuard.enabled && isHmInWindow(nowHm, tr.bedtimeGuard.time, 35)) {
            await runOnce('bedtimeGuard', async () => {
                const st = getState();
                // Check if phone telemetry shows recent wakefulness (or no sleep session started tonight)
                const sl = st.forensics.sleep;
                return dispatchIntervention({
                    triggerKey: 'bedtimeGuard',
                    tier: 'call',
                    channel: tr.bedtimeGuard.channel || 'call',
                    title: '🌙 ได้เวลาเข้านอนแล้วครับนายท่าน!',
                    message: `7 วันที่ผ่านมานายท่านเข้านอนเฉลี่ย ${sl.avgBedtimeHm || 'ดึกมาก'} น. ทำให้ฮอร์โมนหิวพุ่ง +${sl.ghrelinRiskPct}% คืนนี้วางมือถือและเข้านอนก่อนเที่ยงคืนเพื่อเร่งเผาผลาญไขมันครับ`,
                    urgency: 'important',
                    bypassQuietHours: !!tr.bedtimeGuard.allowQuiet,
                });
            });
        }

        // 2. Morning Accountability Call (if not weighed OR slept < threshold)
        if (tr.morningAccountability && tr.morningAccountability.enabled && isHmInWindow(nowHm, tr.morningAccountability.time, 45)) {
            const st = getState();
            const minSleep = Number(tr.morningAccountability.shortSleepMin) || 330;
            const shortSleep = st.forensics.sleep.latestNight && st.forensics.sleep.latestNight.mainMin < minSleep;
            if (!st.weight.weighedToday || shortSleep) {
                await runOnce('morningAccountability', async () => {
                    const msg = shortSleep
                        ? `เมื่อคืนนายท่านนอนไปเพียง ${(st.forensics.sleep.latestNight.mainMin / 60).toFixed(1)} ชม. วันนี้ฮอร์โมนหิวจะพุ่งสูงกว่าปกติ บ่าวแนะนำดื่มน้ำ 2 แก้ว เริ่มมื้อแรกด้วยโปรตีนสูง${!st.weight.weighedToday ? ' และอย่าลืมขึ้นชั่ง S400 นะครับ' : ' ครับ'}`
                        : `เช้านี้ยังไม่ได้ขึ้นชั่งเครื่อง S400 ครับนายท่าน ชั่งทุกเช้าช่วยคุมวินัยลดน้ำหนักได้ผลขึ้นเกือบ 2 เท่า พร้อมดื่มน้ำ 1 แก้วก่อนมื้อเช้าครับ`;
                    return dispatchIntervention({
                        triggerKey: 'morningAccountability',
                        tier: 'call',
                        channel: tr.morningAccountability.channel || 'call',
                        title: shortSleep ? '☀️ เตือนเช้านอนน้อย + แผนคุมหิววันนี้' : '⚖️ เช็กอินชั่งน้ำหนักเช้ากับวาฮิด',
                        message: msg,
                        urgency: 'important',
                    });
                });
            }
        }

        // 3. Meal Logging Drop-off Rescue Call
        if (tr.mealLogRescue && tr.mealLogRescue.enabled && isHmInWindow(nowHm, tr.mealLogRescue.time, 45)) {
            const st = getState();
            if (!st.weight.fastingToday && st.weight.meals.length === 0) {
                await runOnce('mealLogRescue', async () => dispatchIntervention({
                    triggerKey: 'mealLogRescue',
                    tier: 'call',
                    channel: tr.mealLogRescue.channel || 'call',
                    title: '📸 วันนี้ยังไม่มีบันทึกอาหารเลยครับนายท่าน',
                    message: `บ่าย ${nowHm} น. แล้วยังไม่มีบันทึกมื้ออาหารเลย บ่าวโทรมาช่วยบันทึกให้ทางเสียงตอนนี้เลยก็ได้ครับ แค่บอกบ่าวว่ามื้อเที่ยงทานอะไรไป`,
                    urgency: 'important',
                }));
            }
        }

        // 4. Sedentary / Evening Step Rescue Call (with on-demand live sync + stale-data guard)
        if (tr.stepRescue && tr.stepRescue.enabled && isHmInWindow(nowHm, tr.stepRescue.time, 45)) {
            const sentKey = `hc_sent:stepRescue:${date}`;
            if (!kvGet(sentKey, null)) {
                let st = getState();
                const minStepRatio = Math.max(0.15, Math.min(0.95, (Number(tr.stepRescue.minStepPct) || 50) / 100));
                const syncInfo = (st.weight && st.weight.stepsSync) || (st.forensics && st.forensics.sensors && st.forensics.sensors.stepsSync) || {};
                const syncAgeMs = syncInfo.lastHealthSyncAt ? (nowMs - syncInfo.lastHealthSyncAt) : Infinity;

                // Try pulling fresh steps from the phone before judging or calling!
                if (
                    (st.weight.steps < st.weight.stepGoal * minStepRatio)
                    && (st.weight.steps === 0 || !syncInfo.fresh || syncAgeMs > 20 * 60000)
                    && phoneBridge
                    && typeof phoneBridge.callPhone === 'function'
                ) {
                    try {
                        await phoneBridge.callPhone('health.sync', { daysBack: 2 }, {
                            timeoutMs: 18000,
                            caller: 'health_coach',
                            source: 'health',
                        });
                        cachedState = null;
                        st = getState();
                    } catch (_) {}
                }

                const freshSync = (st.weight && st.weight.stepsSync) || (st.forensics && st.forensics.sensors && st.forensics.sensors.stepsSync) || {};
                if (st.weight.steps < st.weight.stepGoal * minStepRatio) {
                    if (st.weight.steps === 0 && !freshSync.fresh) {
                        // NEVER call & claim "0 steps" when today's Health Connect data hasn't synced yet!
                        const staleKey = `hc_sent:stepSyncStale:${date}`;
                        if (!kvGet(staleKey, null)) {
                            kvSet(staleKey, nowMs);
                            const lastLabel = freshSync.lastStepSampleTs
                                ? `${bkkDate(freshSync.lastStepSampleTs)} ${bkkHm(freshSync.lastStepSampleTs)} น.`
                                : 'ยังไม่มีข้อมูล';
                            const r = await dispatchIntervention({
                                triggerKey: 'stepSyncStale',
                                tier: 'nudge',
                                channel: 'push',
                                title: '🔄 ข้อมูลก้าวเดินวันนี้ยังไม่ซิงก์',
                                message: `ระบบยังไม่ได้รับข้อมูลก้าวเดินของวันนี้จาก Health Connect (ข้อมูลก้าวล่าสุดเมื่อ ${lastLabel}) จึงยังไม่โทรเตือนก้าวเดิน — ลองเปิดแอป Homelab / Mi Fitness เพื่อซิงก์ครับ`,
                                urgency: 'info',
                            });
                            fired.push({ key: 'stepSyncStale', res: r });
                        }
                    } else {
                        const need = st.weight.stepGoal - st.weight.steps;
                        await runOnce('stepRescue', async () => dispatchIntervention({
                            triggerKey: 'stepRescue',
                            tier: 'call',
                            channel: tr.stepRescue.channel || 'call',
                            title: '🚶 ก้าวเดินวันนี้ยังน้อยกว่าครึ่งเป้าครับ',
                            message: `ตอนนี้เดินไป ${st.weight.steps.toLocaleString()} ก้าว ขาดอีก ${need.toLocaleString()} ก้าว ออกไปเดินเร็ว 20 นาทีช่วงเย็นนี้ช่วยเผาผลาญและทำให้นอนหลับลึกขึ้นคืนนี้ด้วยครับ`,
                            urgency: 'important',
                        }));
                    }
                }
            }
        }

        // 5. Strength Workout Accountability Call
        if (tr.workoutCall && tr.workoutCall.enabled) {
            const wSettings = weightCoachMod.getSettings();
            if (wSettings.workoutDays.includes(dow) && wSettings.workoutTime) {
                const fireHm = addMinutesHm(wSettings.workoutTime, tr.workoutCall.offsetMin || 30);
                if (isHmInWindow(nowHm, fireHm, 45)) {
                    const st = getState();
                    if (st.weight.workouts.length === 0) {
                        await runOnce('workoutCall', async () => dispatchIntervention({
                            triggerKey: 'workoutCall',
                            tier: 'call',
                            channel: tr.workoutCall.channel || 'call',
                            title: `🏋️ ถึงเวลาเวท ${st.weight.strength.name.split('—')[0].trim()} แล้วครับ`,
                            message: `เลยเวลานัดเวทมา ${tr.workoutCall.offsetMin || 30} นาทีแล้วครับนายท่าน แค่ 6 ท่าถนอมเข่า 20 นาที เปิดสตูดิโอแอนิเมชันบน /health แล้วทำตามได้เลยครับ`,
                            urgency: 'important',
                        }));
                    }
                }
            }
        }

        // 6. Hydration Watchdog
        if (tr.hydrationWatch && tr.hydrationWatch.enabled && Array.isArray(tr.hydrationWatch.times)) {
            for (let i = 0; i < tr.hydrationWatch.times.length; i++) {
                const slotHm = tr.hydrationWatch.times[i];
                if (isHmInWindow(nowHm, slotHm, 35)) {
                    const st = getState();
                    const expect = st.weight.targets.waterMl * ((i + 1) / (tr.hydrationWatch.times.length + 1));
                    if (st.weight.water < expect) {
                        await runOnce(`hydration_${i}`, async () => dispatchIntervention({
                            triggerKey: 'hydrationWatch',
                            tier: 'nudge',
                            channel: tr.hydrationWatch.channel || 'push',
                            title: '💧 เติมน้ำหน่อยครับนายท่าน',
                            message: `วันนี้ดื่มน้ำไป ${st.weight.water} / ${st.weight.targets.waterMl} มล. — ลุกไปดื่มน้ำ 1 แก้วตอนนี้ช่วยลดความอยากของหวานช่วงบ่ายได้ชัดเจนครับ`,
                            urgency: 'info',
                        }));
                    }
                }
            }
        }

        // 7. Nightly Telegram Scorecard Digest
        if (tr.nightlyDigest && tr.nightlyDigest.enabled && isHmInWindow(nowHm, tr.nightlyDigest.time, 45)) {
            await runOnce('nightlyDigest', async () => sendTelegramDigest(date));
        }

        return { ok: true, checkedAt: nowMs, fired };
    }

    // ── Unified All-in-One Settings Bundle + Presets + Reset + Trigger Test ──
    function getAllSettingsBundle() {
        const profile = personalDb.getProfile();
        const weightSettings = weightCoachMod.getSettings();
        const coachSettings = getCoachSettings();
        const today = weightCoachMod.buildToday();
        return {
            ok: true,
            profile,
            weightSettings,
            coachSettings,
            habits: listHabits(),
            targets: today.targets,
            stepGoal: today.stepGoal,
            strength: today.strength,
            pausedNow: isPausedNow(coachSettings),
            presets: COACH_PRESETS,
            dietaryStyles: DIETARY_STYLES,
            sosProtocols: SOS_BREATHING_PROTOCOLS,
            activityLevels: weightCoachMod.ACTIVITY_LEVELS,
            paces: weightCoachMod.PACES,
        };
    }

    function updateAllSettingsBundle(payload = {}) {
        const p = payload && typeof payload === 'object' ? payload : {};
        if (p.profile && typeof p.profile === 'object') {
            personalDb.updateProfile(p.profile);
        }
        const wPatch = p.weightSettings && typeof p.weightSettings === 'object' ? { ...p.weightSettings } : null;
        const cPatch = p.coachSettings && typeof p.coachSettings === 'object' ? { ...p.coachSettings } : null;

        if (wPatch) {
            if (p.profile && p.profile.height_cm && !('heightCm' in wPatch)) {
                wPatch.heightCm = Number(p.profile.height_cm);
            }
            weightCoachMod.updateSettings(wPatch);
        }
        if (cPatch) {
            if ('bedtimeTarget' in cPatch && (!cPatch.triggers || !cPatch.triggers.bedtimeGuard || !('time' in cPatch.triggers.bedtimeGuard))) {
                cPatch.triggers = { ...(cPatch.triggers || {}), bedtimeGuard: { ...((cPatch.triggers && cPatch.triggers.bedtimeGuard) || {}), time: cPatch.bedtimeTarget } };
            }
            updateCoachSettings(cPatch);
        }
        if (p.sleepGoalMin != null) {
            const sm = Math.max(240, Math.min(720, Math.round(Number(p.sleepGoalMin) || 450)));
            personalDb.updateProfile({ sleep_goal_min: sm });
        }
        return getAllSettingsBundle();
    }

    function applyPreset(presetId) {
        const preset = COACH_PRESETS.find((x) => x.id === String(presetId || ''));
        if (!preset) throw new Error('ไม่พบ Preset ที่เลือกครับ');
        if (preset.weightPatch && Object.keys(preset.weightPatch).length) {
            weightCoachMod.updateSettings(preset.weightPatch);
        }
        if (preset.coachPatch && Object.keys(preset.coachPatch).length) {
            updateCoachSettings(preset.coachPatch);
        }
        return {
            ...getAllSettingsBundle(),
            appliedPreset: { id: preset.id, name: preset.name, icon: preset.icon },
        };
    }

    function resetAllSettings(scope = 'all') {
        const sc = String(scope || 'all');
        if (sc === 'coach' || sc === 'all') resetCoachSettings();
        if (sc === 'weight' || sc === 'all') weightCoachMod.resetSettings();
        if (sc === 'habits' || sc === 'all') resetDefaultHabits();
        return { ...getAllSettingsBundle(), resetScope: sc };
    }

    function setPause({ hours = 0, until = null, reason = '' } = {}) {
        if (hours > 0) {
            updateCoachSettings({ pauseHours: Number(hours), pauseReason: reason || 'rest' });
        } else if (until) {
            updateCoachSettings({ pauseUntil: until, pauseReason: reason || 'custom' });
        } else {
            updateCoachSettings({ pauseUntil: null, pauseReason: '' });
        }
        return getAllSettingsBundle();
    }

    async function testTrigger(triggerKey) {
        const settings = getCoachSettings();
        const cfg = settings.triggers && settings.triggers[triggerKey];
        if (!cfg) throw new Error('ไม่พบกฎแจ้งเตือนนี้ครับ');
        const labels = {
            bedtimeGuard: ['🌙 ทดสอบ: เตือนเข้านอน', 'ได้เวลาวางมือถือและเข้านอนแล้วครับนายท่าน เพื่อให้ร่างกายเผาผลาญไขมันเต็มที่'],
            morningAccountability: ['☀️ ทดสอบ: เช็กอินเช้า', 'อรุณสวัสดิ์ครับนายท่าน อย่าลืมขึ้นชั่ง S400 และดื่มน้ำ 2 แก้วนะครับ'],
            mealLogRescue: ['📸 ทดสอบ: กู้บันทึกอาหาร', 'วันนี้ยังไม่มีบันทึกอาหารเลยครับ แตะเพื่อถ่ายรูปหรือพิมพ์มื้อล่าสุด'],
            stepRescue: ['🚶 ทดสอบ: กู้ก้าวเดินตอนเย็น', 'ก้าวเดินวันนี้ยังต่ำกว่าเป้า ออกไปเดินเร็ว 15–20 นาทีช่วงเย็นกันครับ'],
            workoutCall: ['🏋️ ทดสอบ: ชวนเล่นเวท', 'ถึงเวลาฝึกเวทถนอมเข่า 20 นาทีแล้วครับ เปิดสตูดิโอแอนิเมชันได้เลย'],
            lateNightEatGuard: ['🚫 ทดสอบ: เตือนกินดึก', 'มื้อหลังเวลาปิดครัว แนะนำเดินย่อย 15 นาทีและดื่มน้ำอุ่นครับ'],
            calorieOverrun: ['⚠️ ทดสอบ: แคลอรีเกินเป้า', 'แคลอรีวันนี้แตะเกณฑ์เตือนแล้ว ปิดครัวมื้อที่เหลือด้วยน้ำเปล่าและเดินเพิ่มครับ'],
            hydrationWatch: ['💧 ทดสอบ: เตือนดื่มน้ำ', 'พักจิบน้ำเปล่า 1 แก้วตอนนี้ช่วยลดความอยากของหวานได้ดีมากครับ'],
            nightlyDigest: ['📊 ทดสอบ: สรุปรายวัน', 'สรุปคะแนนสุขภาพประจำวันจากพ่อบ้านวาฮิด'],
        };
        if (triggerKey === 'nightlyDigest') {
            return sendTelegramDigest();
        }
        const [title, message] = labels[triggerKey] || ['🧪 ทดสอบกฎเตือนวาฮิด', `ทดสอบเงื่อนไข ${triggerKey} สำเร็จครับนายท่าน`];
        const ch = cfg.channel === 'off' ? 'push' : cfg.channel;
        return dispatchIntervention({
            triggerKey: `test_${triggerKey}`,
            tier: ch === 'call' ? 'call' : 'nudge',
            channel: ch,
            title,
            message,
            urgency: 'important',
            bypassQuietHours: true,
            respectDriving: false,
            manual: true,
        });
    }

    // ── Live Intermittent Fasting Tracker (hc_kv) ───────────────────────────
    const FASTING_PRESETS = [
        { hours: 12, label: 'IF 12:12 · เริ่มต้น' },
        { hours: 14, label: 'IF 14:10 · สมดุล' },
        { hours: 16, label: 'IF 16:8 · มาตรฐาน' },
        { hours: 18, label: 'IF 18:6 · เข้มข้น' },
        { hours: 13.5, label: '🌙 ถือศีลอดซุนนะฮ์' },
    ];

    function fastingPhaseFor(elapsedHours) {
        if (elapsedHours < 4) return { key: 'fed', icon: '🍽️', title: 'ย่อยอาหาร & ดูดซึม', desc: 'อินซูลินกำลังจัดการน้ำตาลจากมื้อล่าสุด จิบน้ำเปล่าได้เรื่อยๆ ครับ', color: '#38BDF8' };
        if (elapsedHours < 8) return { key: 'post', icon: '📉', title: 'น้ำตาลเลือดเริ่มลดลง', desc: 'อินซูลินเริ่มกลับสู่ระดับปกติ อาการหิวปลอมอาจแวะมา — ดื่มน้ำแก้หิวครับ', color: '#818CF8' };
        if (elapsedHours < 12) return { key: 'glycogen', icon: '🔋', title: 'ดึงพลังงานสำรอง (ไกลโคเจน)', desc: 'ร่างกายเริ่มเปลี่ยนมาดึงไกลโคเจนในตับ เหมาะกับการเดินเบาๆ Zone 2 ครับ', color: '#F5A623' };
        if (elapsedHours < 16) return { key: 'fatburn', icon: '🔥', title: 'โหมดเผาผลาญไขมัน (Lipolysis)', desc: 'สวิตช์เผาผลาญไขมันเริ่มทำงานชัดเจนแล้วครับนายท่าน!', color: '#10D998' };
        if (elapsedHours < 20) return { key: 'deepburn', icon: '✨', title: 'เผาไขมันลึก & รีไซเคิลเซลล์', desc: 'กระตุ้น Autophagy และลดการอักเสบ อย่าลืมเกลือแร่และเตรียมโปรตีนมื้อแรกครับ', color: '#A78BFA' };
        return { key: 'extended', icon: '🌙', title: 'อดอาหารยาว (>20 ชม.)', desc: 'ควรจบมื้ออย่างนุ่มนวลด้วยน้ำเปล่า ซุป และโปรตีนย่อยง่าย ห้ามทานของหวานกระชากน้ำตาลครับ', color: '#FB7185' };
    }

    function getFastingState(nowTs = Date.now(), weightObj = null) {
        const raw = kvGet('if_fasting_state', {}) || {};
        const active = !!(raw.active && raw.startedAt && Number(raw.startedAt) > 0);
        const targetHours = Math.max(8, Math.min(36, Number(raw.targetHours) || 16));
        const startedAt = active ? Number(raw.startedAt) : null;
        const elapsedSec = active ? Math.max(0, Math.floor((nowTs - startedAt) / 1000)) : 0;
        const targetSec = Math.round(targetHours * 3600);
        const remainingSec = active ? Math.max(0, targetSec - elapsedSec) : targetSec;
        const pct = active ? Math.min(100, Math.round((elapsedSec / Math.max(1, targetSec)) * 100)) : 0;
        const elapsedHours = elapsedSec / 3600;
        const history = Array.isArray(raw.history) ? raw.history.slice(0, 12) : [];
        const completedCount = history.filter((h) => h.completed).length;
        const lastCompleted = history[0] || null;
        const kitchenCloseHm = (weightObj && weightObj.settings && weightObj.settings.iftarTime) ? String(weightObj.settings.iftarTime) : null;
        return {
            active,
            startedAt,
            endsAt: active ? startedAt + targetSec * 1000 : null,
            targetHours,
            label: String(raw.label || `IF ${targetHours}:${Math.max(0, 24 - Math.round(targetHours))}`),
            elapsedSec,
            elapsedHours: Math.round(elapsedHours * 100) / 100,
            remainingSec,
            targetReached: active && elapsedSec >= targetSec,
            pct,
            phase: active ? fastingPhaseFor(elapsedHours) : { key: 'eating', icon: '🥗', title: 'ช่วงเวลารับประทาน', desc: 'กดเริ่มจับเวลาเมื่อรับประทานมื้อสุดท้ายเสร็จ ระบบจะซิงก์ระหว่างคอมพิวเตอร์กับมือถืออัตโนมัติครับ', color: '#94A3B8' },
            history,
            completedCount,
            lastCompleted,
            presets: FASTING_PRESETS,
            kitchenCloseHm,
        };
    }

    function updateFastingState(body = {}) {
        const now = Date.now();
        const cur = kvGet('if_fasting_state', {}) || {};
        const action = String(body.action || 'start').toLowerCase();
        const history = Array.isArray(cur.history) ? [...cur.history] : [];

        if (action === 'start') {
            const targetHours = Math.max(8, Math.min(36, Number(body.targetHours) || Number(cur.targetHours) || 16));
            const preset = FASTING_PRESETS.find((p) => p.hours === targetHours);
            const startedAt = Number(body.startedAt) > 0 && Number(body.startedAt) <= now
                ? Number(body.startedAt)
                : now;
            const label = String(body.label || (preset ? preset.label : `IF ${targetHours}:${Math.max(0, 24 - Math.round(targetHours))}`)).slice(0, 60);
            kvSet('if_fasting_state', { active: true, startedAt, targetHours, label, history: history.slice(0, 12) });
            return { ok: true, action: 'start', fasting: getFastingState(now) };
        }
        if (action === 'stop' || action === 'finish') {
            if (cur.active && cur.startedAt) {
                const durSec = Math.max(0, Math.floor((now - Number(cur.startedAt)) / 1000));
                const durHours = Math.round((durSec / 3600) * 100) / 100;
                const tgt = Number(cur.targetHours) || 16;
                const completed = durHours >= tgt * 0.9;
                if (durSec >= 600) {
                    history.unshift({
                        startedAt: Number(cur.startedAt),
                        endedAt: now,
                        date: bkkDate(),
                        targetHours: tgt,
                        actualHours: durHours,
                        label: cur.label || `IF ${tgt}:${Math.max(0, 24 - Math.round(tgt))}`,
                        completed,
                    });
                    if (completed) {
                        try {
                            avatarGamify.recordGamifyEvent('fast_complete', `จบ IF ${durHours.toFixed(1)} ชม.`, 45, 110, { actualHours: durHours, targetHours: tgt });
                        } catch (_) {}
                    }
                }
            }
            kvSet('if_fasting_state', { active: false, startedAt: null, targetHours: Number(cur.targetHours) || 16, label: cur.label || 'IF 16:8 · มาตรฐาน', history: history.slice(0, 12) });
            return { ok: true, action: 'stop', fasting: getFastingState(now) };
        }
        if (action === 'cancel') {
            kvSet('if_fasting_state', { active: false, startedAt: null, targetHours: Number(cur.targetHours) || 16, label: cur.label || 'IF 16:8 · มาตรฐาน', history: history.slice(0, 12) });
            return { ok: true, action: 'cancel', fasting: getFastingState(now) };
        }
        if (action === 'target') {
            const targetHours = Math.max(8, Math.min(36, Number(body.targetHours) || 16));
            const preset = FASTING_PRESETS.find((p) => p.hours === targetHours);
            const label = String(body.label || (preset ? preset.label : `IF ${targetHours}:${Math.max(0, 24 - Math.round(targetHours))}`)).slice(0, 60);
            kvSet('if_fasting_state', { ...cur, targetHours, label, history: history.slice(0, 12) });
            return { ok: true, action: 'target', fasting: getFastingState(now) };
        }
        throw new Error('unknown fasting action');
    }

    // ── Waist-to-Height Ratio (WHtR) Clinical Body Metrics ──────────────────
    function computeBodyMetrics(profile = {}, weight = null) {
        const heightCm = Number(profile.height_cm || weight?.settings?.heightCm || 172);
        const targetWaistCm = Math.round(heightCm * 0.49 * 10) / 10;
        const logs = Array.isArray(weight?.weightLogs) ? weight.weightLogs : [];
        const withWaist = logs.filter((r) => Number(r.waist_cm) > 30);
        const latest = withWaist[0] || null;
        const earliest = withWaist.length > 1 ? withWaist[withWaist.length - 1] : null;
        if (!latest) {
            return {
                hasWaist: false,
                heightCm,
                targetWaistCm,
                latestWaistCm: null,
                latestWaistDate: null,
                startWaistCm: null,
                lostWaistCm: null,
                whtr: null,
                toTargetWaistCm: null,
                riskKey: 'unknown',
                riskLabel: 'ยังไม่มีข้อมูลรอบเอว',
                riskColor: '#94A3B8',
                advice: `แนะนำวัดรอบเอวระดับสะดือแล้วบันทึกควบคู่กับน้ำหนักครับ — เป้าหมายเพื่อสุขภาพคือต่ำกว่า ${targetWaistCm} ซม. (WHtR < 0.50)`,
            };
        }
        const waist = Number(latest.waist_cm);
        const whtr = Math.round((waist / Math.max(100, heightCm)) * 1000) / 1000;
        const lostWaistCm = earliest ? Math.round((Number(earliest.waist_cm) - waist) * 10) / 10 : 0;
        const toTargetWaistCm = Math.round((waist - targetWaistCm) * 10) / 10;
        let riskKey = 'healthy', riskLabel = 'ดีมาก (ความเสี่ยงไขมันช่องท้องต่ำ)', riskColor = '#10D998';
        let advice = 'รักษารอบเอวให้ต่ำกว่าครึ่งหนึ่งของส่วนสูงไว้นะครับนายท่าน ยอดเยี่ยมมากครับ!';
        if (whtr >= 0.6) {
            riskKey = 'high';
            riskLabel = 'เสี่ยงสูง (ไขมันช่องท้องสะสมมาก)';
            riskColor = '#F2546B';
            advice = `รอบเอว ${waist} ซม. สูงกว่าเกณฑ์ปลอดภัย (เป้า < ${targetWaistCm} ซม.) — ลดไขมันช่องท้องด้วยการคุมหวาน นอนก่อนเที่ยงคืน และเดินหลังอาหาร 15 น. จะลดรอบเอวได้ไวกว่าดูแต่น้ำหนักครับ`;
        } else if (whtr >= 0.5) {
            riskKey = 'caution';
            riskLabel = 'เฝ้าระวัง (เริ่มเกินเกณฑ์กลาง)';
            riskColor = '#F5A623';
            advice = `อีก ${Math.max(0, toTargetWaistCm).toFixed(1)} ซม. จะเข้าสู่โซนสุขภาพดี (WHtR < 0.50) สู้ต่อครับนายท่าน!`;
        }
        return {
            hasWaist: true,
            heightCm,
            targetWaistCm,
            latestWaistCm: waist,
            latestWaistDate: latest.date || null,
            startWaistCm: earliest ? Number(earliest.waist_cm) : waist,
            lostWaistCm,
            whtr,
            toTargetWaistCm,
            riskKey,
            riskLabel,
            riskColor,
            advice,
        };
    }

    // ── CSV Export & Clinical Summary Report ────────────────────────────────
    function csvCell(v) {
        const s = v == null ? '' : String(v);
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }

    function buildHealthCsv(kind = 'weights') {
        const d = db();
        const dateTag = bkkDate();
        if (kind === 'meals') {
            const rows = d.prepare('SELECT id, date, ts, meal_type, title, kcal, protein_g, carb_g, fat_g, fiber_g, source, note FROM wl_meals ORDER BY ts DESC LIMIT 5000').all();
            const header = ['ID', 'วันที่', 'เวลา', 'มื้อ', 'เมนู', 'kcal', 'โปรตีน(g)', 'คาร์บ(g)', 'ไขมัน(g)', 'ไฟเบอร์(g)', 'แหล่งบันทึก', 'หมายเหตุ'];
            const lines = [header.map(csvCell).join(',')];
            for (const r of rows) {
                const tm = new Date(r.ts).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
                lines.push([r.id, r.date, tm, r.meal_type, r.title, r.kcal, r.protein_g, r.carb_g, r.fat_g, r.fiber_g, r.source, r.note].map(csvCell).join(','));
            }
            return { filename: `meals-${dateTag}.csv`, csv: lines.join('\r\n') };
        }
        if (kind === 'workouts') {
            const rows = d.prepare('SELECT id, date, ts, kind, minutes, kcal, source, note FROM wl_workouts ORDER BY ts DESC LIMIT 2000').all();
            const header = ['ID', 'วันที่', 'เวลา', 'ประเภท', 'นาที', 'kcal', 'แหล่งบันทึก', 'หมายเหตุ'];
            const lines = [header.map(csvCell).join(',')];
            for (const r of rows) {
                const tm = new Date(r.ts).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
                lines.push([r.id, r.date, tm, r.kind, r.minutes, r.kcal, r.source, r.note].map(csvCell).join(','));
            }
            return { filename: `workouts-${dateTag}.csv`, csv: lines.join('\r\n') };
        }
        if (kind === 'habits') {
            const rows = d.prepare(`
                SELECT l.date, h.title, h.category, l.done, l.note
                FROM hc_habit_logs l LEFT JOIN hc_habits h ON h.id = l.habit_id
                ORDER BY l.date DESC, h.sort_order ASC LIMIT 5000
            `).all();
            const header = ['วันที่', 'นิสัย', 'หมวดหมู่', 'ทำสำเร็จ', 'หมายเหตุ'];
            const lines = [header.map(csvCell).join(',')];
            for (const r of rows) {
                lines.push([r.date, r.title || '—', r.category || '—', r.done ? 'สำเร็จ' : 'ยังไม่ทำ', r.note].map(csvCell).join(','));
            }
            return { filename: `habits-${dateTag}.csv`, csv: lines.join('\r\n') };
        }
        // Default: weights
        const rows = d.prepare('SELECT id, date, ts, kg, waist_cm, source, note, body_json FROM wl_weights ORDER BY ts DESC LIMIT 2000').all();
        const header = ['ID', 'วันที่', 'เวลา', 'น้ำหนัก(kg)', 'รอบเอว(cm)', 'ไขมัน(%)', 'กล้ามเนื้อ(kg)', 'ไขมันช่องท้อง', 'แหล่งบันทึก', 'หมายเหตุ'];
        const lines = [header.map(csvCell).join(',')];
        for (const r of rows) {
            const tm = new Date(r.ts).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
            let b = {};
            try { b = r.body_json ? JSON.parse(r.body_json) : {}; } catch (_) {}
            lines.push([r.id, r.date, tm, r.kg, r.waist_cm ?? '', b.fatPct ?? '', b.muscleKg ?? '', b.visceralFat ?? '', r.source, r.note].map(csvCell).join(','));
        }
        return { filename: `weights-${dateTag}.csv`, csv: lines.join('\r\n') };
    }

    function buildClinicalSummaryReport() {
        const dash = buildDashboard(bkkDate());
        const w = dash.weight || {};
        const p = w.progress || {};
        const sl = dash.forensics?.sleep || {};
        const mv = dash.forensics?.movement || {};
        const hm = dash.science?.hallModel || {};
        return {
            ok: true,
            generatedAt: new Date().toISOString(),
            date: dash.date,
            patient: {
                name: dash.profile?.display_name || '—',
                birthDate: dash.profile?.birth_date || '—',
                bloodType: dash.profile?.blood_type || '—',
                heightCm: dash.profile?.height_cm || 172,
            },
            anthropometrics: {
                currentKg: p.currentKg,
                startKg: p.startKg,
                goalKg: p.goalKg,
                lostKg: p.lostKg,
                bmi: p.bmi,
                bmiClass: p.bmiClass,
                ratePerWeekKg: p.ratePerWeek,
                etaDate: p.eta,
                bodyMetrics: dash.bodyMetrics,
            },
            metabolicModel: {
                effectiveTdeeNow: hm.effectiveTdeeNow,
                goalMaintenanceKcal: hm.goalMaintenanceKcal,
                adaptiveDropKcal: hm.adaptiveThermogenesisKcal,
                plateauStatus: hm.plateauStatus,
                targetKcal: w.targets?.kcal,
                targetProteinG: w.targets?.protein,
                targetWaterMl: w.targets?.waterMl,
            },
            weeklyReport: dash.weeklyReport,
            readiness: dash.readiness,
            sleep7d: {
                avgBedtimeHm: sl.avgBedtimeHm,
                avgMainSleepMin: sl.avgMainSleepMin,
                lateNights7d: sl.lateNights7d,
                shortNights7d: sl.shortNights7d,
                sleepDebtHours7d: sl.sleepDebtHours7d,
                ghrelinRiskPct: sl.ghrelinRiskPct,
            },
            movement7d: {
                workouts7d: mv.workouts7d,
                avgSteps7d: mv.avgSteps7d,
                todaySteps: w.steps,
                stepGoal: w.stepGoal,
            },
            fasting: dash.fasting,
            topRisks: (dash.risks || []).slice(0, 6).map((r) => ({ title: r.title, severity: r.severity, metric: r.metric, why: r.why })),
            activeHabits: (dash.habits || []).map((h) => ({ title: h.title, doneToday: !!h.doneToday, streak: h.streak || 0 })),
        };
    }

    // ── HTTP Routes (/api/health-ai/*) ───────────────────────────────────────
    async function handle(req, res, p, url, { sendJson, readJsonBody }) {
        try {
            if (p.startsWith('/api/health-ai/avatar') || p.startsWith('/api/health-ai/gamify')) {
                const handled = await avatarGamify.handle(req, res, p, url, {
                    sendJson,
                    readJsonBody,
                    getDashboardSummary: () => {
                        const ov = personalDb.buildOverview();
                        const w = weightCoachMod.buildToday(bkkDate());
                        const hb = listHabits(bkkDate());
                        const fr = analyzeForensics(bkkDate(), ov, w);
                        return { weight: w, habits: hb, forensics: fr };
                    },
                });
                if (handled) return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/dashboard') {
                res.setHeader('Cache-Control', 'no-store');
                const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : bkkDate();
                sendJson(res, 200, buildDashboard(date));
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/all-settings') {
                res.setHeader('Cache-Control', 'no-store');
                sendJson(res, 200, getAllSettingsBundle());
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/all-settings') {
                const body = await readJsonBody(req, 64 * 1024);
                sendJson(res, 200, updateAllSettingsBundle(body || {}));
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/presets/apply') {
                const body = await readJsonBody(req, 16 * 1024);
                sendJson(res, 200, applyPreset(body && body.presetId));
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/settings/reset') {
                const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
                sendJson(res, 200, resetAllSettings((body && body.scope) || 'all'));
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/pause') {
                const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
                sendJson(res, 200, setPause(body || {}));
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/triggers/test') {
                const body = await readJsonBody(req, 16 * 1024);
                const out = await testTrigger(body && body.triggerKey);
                sendJson(res, 200, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/analyze') {
                const body = await readJsonBody(req, 32 * 1024).catch(() => ({}));
                const out = await runAiAnalysis({
                    date: /^\d{4}-\d{2}-\d{2}$/.test((body && body.date) || '') ? body.date : bkkDate(),
                    focus: (body && body.focus) || '',
                    force: !!(body && body.force),
                });
                sendJson(res, 200, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/ai-protocol') {
                const body = await readJsonBody(req, 32 * 1024).catch(() => ({}));
                const out = await runAiProtocol({
                    mode: (body && body.mode) || 'meal_architect',
                    note: (body && body.note) || '',
                    date: /^\d{4}-\d{2}-\d{2}$/.test((body && body.date) || '') ? body.date : bkkDate(),
                });
                sendJson(res, 200, out);
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/science') {
                res.setHeader('Cache-Control', 'no-store');
                const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : bkkDate();
                const d = buildDashboard(date);
                sendJson(res, 200, { ok: true, date, science: d.science, ifThenPlans: d.ifThenPlans });
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/if-then') {
                sendJson(res, 200, { ok: true, plans: listIfThenPlans() });
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/if-then') {
                const body = await readJsonBody(req, 16 * 1024);
                sendJson(res, 200, addIfThenPlan(body || {}));
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/if-then/win') {
                const body = await readJsonBody(req, 16 * 1024);
                sendJson(res, 200, winIfThenPlan(body && body.id));
                return true;
            }
            let mIf = p.match(/^\/api\/health-ai\/if-then\/(\d+)$/);
            if (mIf && req.method === 'DELETE') {
                sendJson(res, 200, { ok: deleteIfThenPlan(mIf[1]), plans: listIfThenPlans() });
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/chat') {
                const body = await readJsonBody(req, 32 * 1024);
                const out = await chatWithCoach({ message: body && body.message });
                sendJson(res, out.ok ? 200 : 400, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/craving-sos') {
                const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
                const out = await cravingSos(body || {});
                sendJson(res, 200, out);
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/habits') {
                const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : bkkDate();
                sendJson(res, 200, { ok: true, date, habits: listHabits(date) });
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/habits') {
                const body = await readJsonBody(req, 16 * 1024);
                sendJson(res, 200, addHabit(body || {}));
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/habits/toggle') {
                const body = await readJsonBody(req, 16 * 1024);
                sendJson(res, 200, toggleHabit(body || {}));
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/habits/reset-defaults') {
                sendJson(res, 200, resetDefaultHabits());
                return true;
            }
            let m = p.match(/^\/api\/health-ai\/habits\/(\d+)$/);
            if (m && req.method === 'POST') {
                const body = await readJsonBody(req, 16 * 1024);
                sendJson(res, 200, updateHabit(m[1], body || {}));
                return true;
            }
            if (m && req.method === 'DELETE') {
                sendJson(res, 200, { ok: deleteHabit(m[1]), habits: listHabits() });
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/interventions') {
                const limit = Number(url.searchParams.get('limit') || 30);
                sendJson(res, 200, { ok: true, settings: getCoachSettings(), items: listInterventions(limit) });
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/settings') {
                sendJson(res, 200, { ok: true, settings: getCoachSettings() });
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/settings') {
                const body = await readJsonBody(req, 32 * 1024);
                sendJson(res, 200, { ok: true, settings: updateCoachSettings(body || {}) });
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/call-now') {
                const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
                const out = await callUserNow({ reason: body && body.reason, customMessage: body && body.message });
                sendJson(res, 200, out);
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/telegram-digest') {
                const out = await sendTelegramDigest();
                sendJson(res, 200, out);
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/exercise-guides') {
                sendJson(res, 200, { ok: true, exercises: EXERCISE_GUIDES });
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/fasting') {
                res.setHeader('Cache-Control', 'no-store');
                sendJson(res, 200, { ok: true, fasting: getFastingState() });
                return true;
            }
            if (req.method === 'POST' && p === '/api/health-ai/fasting') {
                const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
                sendJson(res, 200, updateFastingState(body || {}));
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/export/csv') {
                const kind = String(url.searchParams.get('kind') || 'weights').toLowerCase();
                const out = buildHealthCsv(kind);
                res.writeHead(200, {
                    'Content-Type': 'text/csv; charset=utf-8',
                    'Content-Disposition': `attachment; filename="wahid-${out.filename}"`,
                    'Cache-Control': 'no-store',
                });
                res.end('\uFEFF' + out.csv);
                return true;
            }
            if (req.method === 'GET' && p === '/api/health-ai/export/summary') {
                res.setHeader('Cache-Control', 'no-store');
                sendJson(res, 200, buildClinicalSummaryReport());
                return true;
            }
            sendJson(res, 404, { ok: false, error: 'not found' });
        } catch (err) {
            sendJson(res, 400, { ok: false, error: err.message });
        }
        return true;
    }

    function start() {
        stop();
        const run = () => { tickInterventions().catch((e) => logger.error('[HealthAiCoach] tick failed:', e.message)); };
        const first = setTimeout(run, 90000);
        timer = setInterval(run, 5 * 60000);
        first.unref && first.unref();
        timer.unref && timer.unref();
        timer._first = first;
    }
    function stop() {
        if (timer) { clearTimeout(timer._first); clearInterval(timer); }
        timer = null;
    }

    return {
        handle,
        start,
        stop,
        buildDashboard,
        runAiAnalysis,
        runAiProtocol,
        chatWithCoach,
        cravingSos,
        listHabits,
        toggleHabit,
        addHabit,
        updateHabit,
        deleteHabit,
        resetDefaultHabits,
        listIfThenPlans,
        addIfThenPlan,
        winIfThenPlan,
        deleteIfThenPlan,
        getCoachSettings,
        updateCoachSettings,
        resetCoachSettings,
        getAllSettingsBundle,
        updateAllSettingsBundle,
        applyPreset,
        resetAllSettings,
        setPause,
        testTrigger,
        listInterventions,
        dispatchIntervention,
        callUserNow,
        sendTelegramDigest,
        onMealLogged,
        onWeightLogged,
        tickInterventions,
        avatarGamify,
    };
}

module.exports = {
    createHealthAiCoach,
    EXERCISE_GUIDES,
    DEFAULT_HABITS,
    DEFAULT_COACH_SETTINGS,
    COACH_PRESETS,
    DIETARY_STYLES,
    SOS_BREATHING_PROTOCOLS,
    HALAL_SWAPS,
    analyzeForensics,
    computeReadinessAndRisks,
    toCircadianHour,
    formatCircadianHm,
    hmToCircadianHour,
    isHmInWindow,
    isPausedNow,
    isQuietNow: (settings, nowHm) => {
        const s = (settings && settings.quietStart) || '23:30';
        const e = (settings && settings.quietEnd) || '06:30';
        return s > e ? (nowHm >= s || nowHm < e) : (nowHm >= s && nowHm < e);
    },
};
