'use strict';
/**
 * novel-studio-manager.js
 * -----------------------------------------------------------------------------
 * Novel Studio (หน้า /novel) — นิยายภาษาอังกฤษ → แปลไทยแบบเอาอรรถรส → ตรวจแก้ → นิยายเสียง → (เลือกได้) YouTube
 *
 *   1. Import: วางข้อความ / อัปโหลด PDF·EPUB·TXT·HTML / ใส่ URL (หลายตอนบรรทัดละลิงก์)
 *      → novel-studio/novel_extract.py (uv: pypdf + trafilatura + ebooklib) ดึงเฉพาะเนื้อเรื่องและแบ่งตอน
 *   2. Translate: ต่อตอน = (a) สกัดชื่อเฉพาะ/ศัพท์ → glossary ของเรื่อง (b) แปลทีละช่วง ~4.5k ตัวอักษร
 *      พร้อมสไตล์ + glossary + สรุปตอนก่อนหน้า + ท้ายคำแปลช่วงก่อน (c) สรุปตอนไว้ใช้ต่อตอนถัดไป
 *      engine: agy (โควตา subscription, ไม่เสียเงินเพิ่ม) หรือ Gemini API (จ่ายตาม token, บันทึกลง gemini-tts-ledger)
 *   3. Review: ผู้ใช้แก้คำแปลแล้วกดอนุมัติ — ทำเสียงได้เฉพาะตอนที่อนุมัติแล้ว
 *   4. Voice: `motion-studio tts` (Gemini TTS 30 เสียง / Edge-TTS / VachanaTTS) → mp3
 *   5. Video: ปก (PNG จากเบราว์เซอร์) + mp3 → mp4 ด้วย ffmpeg บนเครื่องลูกข่าย (agent-ctl run; exit 3 → local nice)
 *   6. YouTube: `yt-upload upload` (ช่องตาม token ใน ~/.config/lab-social) — ต้องกดเองหรือเปิด autoPublish
 *
 * Storage: ~/.gemini/novel-studio/projects/<pid>/{project.json, ch/, tts/, audio/, video/, cover/}
 * Queue:   ~/.gemini/novel-studio/queue.json — 2 lanes (ai: แปล, media: เสียง/วิดีโอ/อัปโหลด) ทำทีละงานต่อ lane
 */

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const dns = require('dns');
const net = require('net');

const HOME = os.homedir();
const DATA_DIR = process.env.NOVEL_STUDIO_DIR || path.join(HOME, '.gemini', 'novel-studio');
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const QUEUE_FILE = path.join(DATA_DIR, 'queue.json');
const VOICE_TEST_DIR = path.join(DATA_DIR, 'voice-tests');
const TMP_DIR = path.join(DATA_DIR, 'tmp');
const EXTRACT_SCRIPT = path.join(__dirname, 'novel-studio', 'novel_extract.py');

const BIN = path.join(HOME, '.local', 'bin');
const UV = path.join(BIN, 'uv');
const AGY = process.env.AGY_BIN || path.join(BIN, 'agy');
const MOTION_STUDIO = path.join(BIN, 'motion-studio');
const YT_UPLOAD = path.join(BIN, 'yt-upload');
const AGENT_CTL = path.join(BIN, 'agent-ctl');
const NOTIFY_TELEGRAM = '/home/dev/projects/notify-telegram.py';
const LAB_SOCIAL_DIR = path.join(HOME, '.config', 'lab-social');
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_LEDGER = path.join(HOME, '.gemini', 'gemini-tts-ledger.jsonl');
const CHILD_PATH = [BIN, '/usr/local/bin', '/usr/bin', '/bin', process.env.PATH || ''].join(':');

const MAX_IMPORT_BODY = 90 * 1024 * 1024;
const SEGMENT_CHARS = 4500;
const MAX_CHAPTER_CHARS = 40000;   // ไฟล์ที่ไม่มีหัว Chapter → ตอนเดียวยาวเป็นแสนตัว: หั่นเป็นส่วนละ ~PART_CHARS
const PART_CHARS = 20000;
const OK_LICENSES = ['public-domain', 'own', 'licensed'];
const AGY_MAX_PROMPT_BYTES = 110 * 1024; // argv ตัวเดียวห้ามเกิน 128KB (MAX_ARG_STRLEN)

let aiRouter = null;
try { aiRouter = require('./ai-router'); } catch (_) { /* tests / standalone */ }

// ── Catalogs ────────────────────────────────────────────────────────────────
const BASE_RULES = [
    'แปลแบบ "เอาอรรถรส" เหมือนนักแปลนิยายมืออาชีพที่หนังสือขายดีในไทย ไม่แปลตรงตัวคำต่อคำ ไม่ห้วน ไม่แข็ง',
    'เก็บเนื้อหาให้ครบทุกฉาก ทุกบทพูด ทุกความคิด ห้ามสรุป ห้ามข้าม ห้ามแต่งเนื้อเรื่องเพิ่ม (เติมได้เฉพาะสำนวน คำอุทาน คำเลียนเสียง ที่ทำให้มีชีวิตชีวา)',
    'ใส่อารมณ์ความรู้สึกให้ถึง: ตื่นเต้นให้ลุ้น ตลกให้ฮา (เลือกคำ/จังหวะแบบคนไทยขำ ไม่ต้องอธิบายมุก) เศร้าให้ซึ้ง น่ากลัวให้ขนลุก',
    'ตัวละครแต่ละตัวต้องมีน้ำเสียงต่างกันตามนิสัย อายุ ฐานะ เลือกสรรพนาม/คำลงท้ายให้เข้ากับความสัมพันธ์และยุคสมัยของเรื่อง',
    'บทพูดใช้เครื่องหมาย “ ” ความคิดในใจใช้ ‘ ’ แบ่งย่อหน้าให้อ่านง่าย',
    'เขียนให้เหมาะกับ "การอ่านออกเสียงเป็นหนังสือเสียง": ประโยคไหลลื่น ไม่ยาวยืดจนหายใจไม่ทัน หลีกเลี่ยงวงเล็บ เชิงอรรถ สัญลักษณ์ และตัวย่อ',
    'ตัดสิ่งที่ไม่ใช่เนื้อเรื่องทิ้ง: เมนูเว็บ ลิงก์ตอนก่อน/ถัดไป โฆษณา ข้อความขอบคุณผู้สนับสนุน หมายเหตุผู้แปลภาษาอังกฤษ ลายน้ำเว็บไซต์',
    'ชื่อเฉพาะและศัพท์ในอภิธานศัพท์ (glossary) ต้องใช้ตามที่กำหนดเป๊ะทุกครั้ง',
    'ตอบกลับเป็นคำแปลภาษาไทยล้วนเท่านั้น ห้ามมีหัวข้อ คำอธิบาย หมายเหตุ markdown หรือข้อความภาษาอังกฤษต้นฉบับ',
];

const STYLE_PRESETS = {
    'xianxia-comedy': {
        label: 'เซียน/กำลังภายใน สายฮา (แนว 1 ความคิดนิรันดร์)',
        guide: 'นิยายบำเพ็ญเซียนจีนสายตลก: ใช้ภาษาแบบนิยายจีนแปลไทยที่คนอ่านคุ้น (ข้า/เจ้า/ท่าน, ศิษย์พี่/ศิษย์น้อง, ผู้อาวุโส, สำนัก, ลมปราณ, ยาเม็ด, ขั้นการบำเพ็ญ) แต่จังหวะเล่าต้องกวน ทะเล้น ขี้ขลาดแบบน่ารัก มุกต้องตบให้ขำ ใช้คำอุทานและคำเลียนเสียงสนุกๆ ฉากต่อสู้ให้มันส์ อลังการ',
    },
    'system-genius': {
        label: 'อัจฉริยะ/ระบบ/เมืองยุคใหม่ (แนวอัจฉริยะสมองเพชร)',
        guide: 'นิยายยุคปัจจุบัน ตัวเอกอัจฉริยะ/มีระบบ: ภาษาร่วมสมัย อ่านง่าย คมคาย ความคิดตัวเอกเฉียบและกวนนิดๆ ฉากตบหน้าคนดูถูก (face-slapping) ต้องสะใจ ข้อความระบบ/หน้าต่างสถานะให้อ่านออกเสียงได้ลื่น (เช่น "ติ๊ง! ระบบแจ้งเตือน...")',
    },
    'wuxia-epic': {
        label: 'กำลังภายใน/เซียน จริงจัง มหากาพย์',
        guide: 'นิยายจีนกำลังภายใน/เซียนแนวจริงจัง: ภาษางามแบบจีนโบราณ ขลัง มีพลัง ฉากต่อสู้ยิ่งใหญ่ บรรยายบรรยากาศให้เห็นภาพ',
    },
    'western-fantasy': {
        label: 'แฟนตาซีตะวันตก/ผจญภัย',
        guide: 'แฟนตาซีตะวันตก: ภาษาไทยร่วมสมัยแบบนิยายแปลแฟนตาซี (ฉัน/ผม/เธอ/นาย หรือ ข้า/เจ้า ตามระดับความเป็นยุคกลาง) บรรยากาศผจญภัยน่าตื่นเต้น ศัพท์เวทมนตร์ให้เสียงไพเราะ',
    },
    romance: {
        label: 'โรแมนซ์/ดราม่า',
        guide: 'นิยายรัก/ดราม่า: ภาษาละมุน อารมณ์ละเอียด ความรู้สึกในใจตัวละครต้องชัด ฉากหวานให้เขิน ฉากเศร้าให้ซึ้ง',
    },
    thriller: {
        label: 'สืบสวน/ระทึกขวัญ/สยองขวัญ',
        guide: 'สืบสวน/ระทึก/สยอง: ประโยคกระชับ เร้าความลุ้น ปล่อยความเงียบและจังหวะให้ขนลุก รายละเอียดเบาะแสต้องครบ',
    },
    classic: {
        label: 'วรรณกรรมคลาสสิก/นิทาน/เด็ก',
        guide: 'วรรณกรรมคลาสสิกหรือหนังสือเด็ก: ภาษาไทยสวยงาม อบอุ่น อ่านให้ฟังแล้วเพลิน คงเสน่ห์และมุกเล่นคำของต้นฉบับด้วยการหาคำไทยที่ให้ความรู้สึกเดียวกัน',
    },
};

// AI ที่ใช้แปล — agy = ใช้โควตา subscription ที่จ่ายรายเดือนอยู่แล้ว; gemini-api = เสียเงินตาม token จากเครดิต Gemini
const TRANSLATORS = {
    'agy:auto-medium': { label: 'Gemini Workhorse (โควตา subscription · ฟรี) — แนะนำ', engine: 'agy', model: () => workhorse('medium') },
    'agy:auto-high': { label: 'Gemini Workhorse คิดลึก (subscription · ฟรี · ช้ากว่า)', engine: 'agy', model: () => workhorse('high') },
    'agy:claude-sonnet': { label: 'Claude Sonnet ผ่าน agy (subscription · ฟรี)', engine: 'agy', model: () => 'claude-sonnet-medium' },
    'gemini-api:gemini-2.5-flash': { label: 'Gemini 2.5 Flash API (จ่ายเงิน ~0.5–1 บาท/ตอน)', engine: 'gemini-api', model: () => 'gemini-2.5-flash' },
    'gemini-api:gemini-2.5-pro': { label: 'Gemini 2.5 Pro API (จ่ายเงิน ~3–5 บาท/ตอน · ภาษาดีสุด)', engine: 'gemini-api', model: () => 'gemini-2.5-pro' },
};
const PAID_PRICES = { 'gemini-2.5-flash': { input: 0.30, output: 2.50 }, 'gemini-2.5-pro': { input: 1.25, output: 10.0 } };

function workhorse(effort) {
    try { if (aiRouter && aiRouter.getBestWorkhorseModel) return aiRouter.getBestWorkhorseModel(effort); } catch (_) {}
    return `gemini-helium-${effort}`;
}

const GEMINI_VOICES = [
    ['Charon', 'ชาย', 'ทุ้ม นุ่ม น่าเชื่อถือ — เล่าเรื่องดี'], ['Fenrir', 'ชาย', 'มีพลัง ตื่นเต้น'], ['Orus', 'ชาย', 'หนักแน่น'],
    ['Puck', 'ชาย', 'สดใส ขี้เล่น — เหมาะสายฮา'], ['Enceladus', 'ชาย', 'นุ่ม มีลมหายใจ'], ['Algenib', 'ชาย', 'แหบเสน่ห์'],
    ['Alnilam', 'ชาย', 'หนักแน่น จริงจัง'], ['Iapetus', 'ชาย', 'ชัดเจน'], ['Umbriel', 'ชาย', 'สบายๆ'], ['Algieba', 'ชาย', 'นุ่มลื่น'],
    ['Rasalgethi', 'ชาย', 'ให้ข้อมูล'], ['Schedar', 'ชาย', 'เรียบ สม่ำเสมอ'], ['Achird', 'ชาย', 'เป็นมิตร'], ['Zubenelgenubi', 'ชาย', 'ชิลๆ กันเอง'],
    ['Sadachbia', 'ชาย', 'มีชีวิตชีวา'], ['Sadaltager', 'ชาย', 'รอบรู้'], ['Gacrux', 'หญิง', 'เป็นผู้ใหญ่'],
    ['Aoede', 'หญิง', 'อบอุ่น เป็นธรรมชาติ'], ['Sulafat', 'หญิง', 'อ่อนโยน อบอุ่น'], ['Kore', 'หญิง', 'ชัด มั่นใจ'], ['Leda', 'หญิง', 'สาว สดใส'],
    ['Zephyr', 'หญิง', 'สดใส'], ['Vindemiatrix', 'หญิง', 'สุภาพ อ่อนโยน'], ['Callirrhoe', 'หญิง', 'สบายๆ'], ['Autonoe', 'หญิง', 'สดใส'],
    ['Despina', 'หญิง', 'นุ่มลื่น'], ['Erinome', 'หญิง', 'ชัดเจน'], ['Laomedeia', 'หญิง', 'ร่าเริง'], ['Achernar', 'หญิง', 'นุ่ม'],
    ['Pulcherrima', 'หญิง', 'ตรงไปตรงมา'],
];

function voiceCatalog() {
    return [
        ...GEMINI_VOICES.map(([name, gender, desc]) => ({
            id: `gemini:${name}`, engine: 'gemini', name, gender, desc,
            cost: 'จ่ายเงิน ~15 บาท/เสียง 30 นาที · โควตา ~100 ครั้ง/วัน', quality: 5,
        })),
        { id: 'th-TH-NiwatNeural', engine: 'edge', name: 'Niwat (Microsoft Edge)', gender: 'ชาย', desc: 'ชัด เป็นทางการ อ่านข่าว', cost: 'ฟรี', quality: 3 },
        { id: 'th-TH-PremwadeeNeural', engine: 'edge', name: 'Premwadee (Microsoft Edge)', gender: 'หญิง', desc: 'นุ่ม ชัด — ⚠️ ช่วงนี้ฝั่ง Microsoft ไม่ยอมอ่านบางคำ (เช่น "ประหลาด") ทำให้ทั้งตอนล้ม แนะนำ Niwat แทน', cost: 'ฟรี', quality: 3 },
        { id: 'vachana:th_m_1', engine: 'vachana', name: 'Vachana ชาย 1 (ออฟไลน์)', gender: 'ชาย', desc: 'รันในเครื่อง กิน CPU homelab', cost: 'ฟรี', quality: 2 },
        { id: 'vachana:th_m_2', engine: 'vachana', name: 'Vachana ชาย 2 (ออฟไลน์)', gender: 'ชาย', desc: 'รันในเครื่อง กิน CPU homelab', cost: 'ฟรี', quality: 2 },
        { id: 'vachana:th_f_1', engine: 'vachana', name: 'Vachana หญิง 1 (ออฟไลน์)', gender: 'หญิง', desc: 'รันในเครื่อง กิน CPU homelab', cost: 'ฟรี', quality: 2 },
        { id: 'vachana:th_f_2', engine: 'vachana', name: 'Vachana หญิง 2 (ออฟไลน์)', gender: 'หญิง', desc: 'รันในเครื่อง กิน CPU homelab', cost: 'ฟรี', quality: 2 },
    ];
}
const VOICE_IDS = new Set(voiceCatalog().map((v) => v.id));
const GEMINI_TTS_MODELS = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
const TTS_STYLES = ['storytelling', 'warm', 'documentary', 'gravitas', 'explainer', 'spiritual', 'religious'];
const NOVEL_NARRATOR_PROMPT = 'You are a top Thai audiobook narrator reading a novel. Read in natural, fluent Thai with full emotion: '
    + 'lively and playful for comedy, tense for action, soft for sad moments. Give dialogue a slightly different tone per character, '
    + 'pause naturally between paragraphs, and never sound like a news anchor.';

function engineOf(voice) {
    if (String(voice).startsWith('gemini:')) return 'gemini';
    if (String(voice).startsWith('vachana:')) return 'vachana';
    return 'edge';
}
const SCENE_MAX_CHARS = { gemini: 800, edge: 2200, vachana: 900 };

const DEFAULT_SETTINGS = {
    style: 'xianxia-comedy',
    styleNotes: '',
    translator: 'agy:auto-medium',
    voice: 'gemini:Charon',
    ttsModel: 'gemini-2.5-flash-preview-tts',
    ttsStyle: 'storytelling',
    ttsPrompt: '',
    speed: 1.0,
    introTemplate: '{novel} ตอนที่ {n} {title}',
    outroText: '',
    ytChannel: 'default',
    ytPrivacy: 'private',
    ytTitleTemplate: '{novel} ตอนที่ {n} {title} | นิยายเสียง',
    ytTags: 'นิยายเสียง,นิยายแปล,audiobook',
    ytDescription: '',
    coverColor: '#f5c46a',
    coverBadge: 'นิยายเสียง',
    autoApprove: false,   // ข้ามขั้นตรวจ: แปลเสร็จแล้วถือว่าอนุมัติทันที (ปิดไว้เป็นค่าเริ่มต้น — การตรวจคำแปลสำคัญ)
    autoVoice: false,     // แปลเสร็จ ≠ อนุมัติ — autoVoice ทำงานหลังกดอนุมัติเท่านั้น
    autoVideo: false,
    autoUpload: false,
};
const LICENSES = {
    unknown: 'ยังไม่ระบุสิทธิ์',
    'public-domain': 'สาธารณสมบัติ (หมดลิขสิทธิ์)',
    own: 'ผลงานของเราเอง',
    licensed: 'ได้รับอนุญาตจากเจ้าของสิทธิ์แล้ว',
    personal: 'ฟังส่วนตัว (ไม่เผยแพร่)',
};

// ── Small utils ─────────────────────────────────────────────────────────────
const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const newId = (p) => `${p}${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const ID_RE = /^[a-z0-9]{6,40}$/;
const clampNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const nowIso = () => new Date().toISOString();

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

function loadJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}
// เขียนแบบ atomic + ต่อคิวต่อไฟล์ (save พร้อมกันหลายครั้งต้องไม่ชนกัน และห้าม throw จนทำ dashboard ล่ม)
const writeChains = new Map();
function saveJson(file, data) {
    const body = JSON.stringify(data, null, 2);
    const prev = writeChains.get(file) || Promise.resolve();
    const next = prev.then(async () => {
        await fsp.mkdir(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fsp.writeFile(tmp, body, { mode: 0o600 });
        await fsp.rename(tmp, file);
    }).catch((e) => console.error(`[novel] save ${path.basename(file)}: ${e.message}`));
    writeChains.set(file, next);
    return next;
}

function parseJsonLoose(text = '') {
    const t = String(text || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(t); } catch (_) {}
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) {} }
    return null;
}

const stripAnsi = (s) => String(s || '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

function cleanModelText(text) {
    let t = String(text || '').replace(/\r/g, '');
    t = t.replace(/^\s*```[a-z]*\s*\n?/i, '').replace(/\n?```\s*$/, '');
    return t.replace(/\n{3,}/g, '\n\n').trim();
}

/** Run a child process; resolves {code, stdout, stderr}. onLine gets each stderr/stdout line. */
function run(cmd, args, { timeoutMs = 600000, cwd = TMP_DIR, env = {}, onLine = null, job = null, nice = false, input = null } = {}) {
    return new Promise((resolve) => {
        const fullCmd = nice ? '/usr/bin/nice' : cmd;
        const fullArgs = nice ? ['-n', '15', cmd, ...args] : args;
        const child = spawn(fullCmd, fullArgs, {
            cwd, detached: true, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'],
            env: { ...process.env, PATH: CHILD_PATH, FORCE_COLOR: '0', PYTHONUNBUFFERED: '1', ...env },
        });
        if (job) runningChildren.set(job.id, child);
        let stdout = '';
        let stderr = '';
        let buf = '';
        const feed = (chunk, isErr) => {
            const s = chunk.toString();
            if (isErr) stderr = (stderr + s).slice(-64000); else stdout += s;
            if (onLine) {
                buf += s;
                let i;
                while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { onLine(line); } catch (_) {} }
            }
        };
        child.stdout.on('data', (c) => feed(c, false));
        child.stderr.on('data', (c) => feed(c, true));
        if (input != null) { child.stdin.end(input); }
        const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch (_) {} }, timeoutMs);
        child.on('error', (err) => { clearTimeout(timer); if (job) runningChildren.delete(job.id); resolve({ code: -1, stdout, stderr: `${stderr}\n${err.message}` }); });
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            if (job) runningChildren.delete(job.id);
            resolve({ code: code == null ? (signal ? 137 : -1) : code, stdout, stderr: stripAnsi(stderr), signal });
        });
    });
}

// ── Projects store ──────────────────────────────────────────────────────────
const projects = new Map(); // pid -> project (metadata only; texts live in files)

const pdir = (pid) => path.join(PROJECTS_DIR, pid);
const chFile = (pid, cid, kind) => path.join(pdir(pid), 'ch', `${cid}.${kind}.txt`);

function saveProject(p) {
    if (!projects.has(p.id)) return Promise.resolve(); // ถูกลบไปแล้ว — อย่าเขียนโฟลเดอร์กลับขึ้นมา
    p.updatedAt = nowIso();
    return saveJson(path.join(pdir(p.id), 'project.json'), p);
}

function getProject(pid) {
    const p = projects.get(String(pid || ''));
    if (!p) throw httpError(404, 'ไม่พบเรื่องนี้');
    return p;
}
/** งานที่ทำค้างอยู่ตอนผู้ใช้ลบเรื่อง/ตอน — ห้ามเขียนไฟล์กลับลงไปให้โฟลเดอร์โผล่ขึ้นมาใหม่ */
function assertAlive(p, c) {
    if (projects.get(p.id) !== p) throw new Error('เรื่องนี้ถูกลบไปแล้ว');
    if (c && !p.chapters.includes(c)) throw new Error('ตอนนี้ถูกลบไปแล้ว');
}
function getChapter(p, cid) {
    const c = p.chapters.find((x) => x.id === cid);
    if (!c) throw httpError(404, 'ไม่พบตอนนี้');
    return c;
}

async function readText(file) { try { return await fsp.readFile(file, 'utf8'); } catch (_) { return ''; } }
async function writeText(file, text) {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, text, { mode: 0o600 });
}

function sanitizeSettings(input = {}, base = DEFAULT_SETTINGS) {
    const s = { ...base };
    const str = (v, max) => String(v == null ? '' : v).slice(0, max);
    if (input.style !== undefined && (STYLE_PRESETS[input.style] || input.style === 'custom')) s.style = input.style;
    if (input.styleNotes !== undefined) s.styleNotes = str(input.styleNotes, 3000);
    if (input.translator !== undefined && TRANSLATORS[input.translator]) s.translator = input.translator;
    if (input.voice !== undefined && VOICE_IDS.has(input.voice)) s.voice = input.voice;
    if (input.ttsModel !== undefined && GEMINI_TTS_MODELS.includes(input.ttsModel)) s.ttsModel = input.ttsModel;
    if (input.ttsStyle !== undefined && TTS_STYLES.includes(input.ttsStyle)) s.ttsStyle = input.ttsStyle;
    if (input.ttsPrompt !== undefined) s.ttsPrompt = str(input.ttsPrompt, 1500);
    if (input.speed !== undefined) s.speed = clampNum(input.speed, 0.8, 1.4, 1.0);
    if (input.introTemplate !== undefined) s.introTemplate = str(input.introTemplate, 300);
    if (input.outroText !== undefined) s.outroText = str(input.outroText, 1000);
    if (input.ytChannel !== undefined) s.ytChannel = str(input.ytChannel, 40).replace(/[^\w-]/g, '') || 'default';
    if (input.ytPrivacy !== undefined && ['private', 'unlisted', 'public'].includes(input.ytPrivacy)) s.ytPrivacy = input.ytPrivacy;
    if (input.ytTitleTemplate !== undefined) s.ytTitleTemplate = str(input.ytTitleTemplate, 200);
    if (input.ytTags !== undefined) s.ytTags = str(input.ytTags, 400);
    if (input.ytDescription !== undefined) s.ytDescription = str(input.ytDescription, 4500);
    if (input.coverColor !== undefined && /^#[0-9a-f]{6}$/i.test(String(input.coverColor))) s.coverColor = String(input.coverColor);
    if (input.coverBadge !== undefined) s.coverBadge = str(input.coverBadge, 40);
    for (const k of ['autoApprove', 'autoVoice', 'autoVideo', 'autoUpload']) if (input[k] !== undefined) s[k] = Boolean(input[k]);
    return s;
}

function publicChapter(c) {
    const { recap, ...rest } = c;
    return { ...rest, hasRecap: Boolean(recap), jobs: jobsFor(c.id) };
}
function publicProject(p, { full = false } = {}) {
    const counts = { total: p.chapters.length, translated: 0, approved: 0, voiced: 0, video: 0, uploaded: 0 };
    for (const c of p.chapters) {
        if (c.thChars) counts.translated++;
        if (c.approved) counts.approved++;
        if (c.audio) counts.voiced++;
        if (c.video) counts.video++;
        if (c.youtube) counts.uploaded++;
    }
    const base = {
        id: p.id, title: p.title, titleTh: p.titleTh, author: p.author, license: p.license, source: p.source,
        createdAt: p.createdAt, updatedAt: p.updatedAt, counts, hasCover: Boolean(p.coverFile),
    };
    if (!full) return base;
    return { ...base, synopsis: p.synopsis, settings: p.settings, glossary: p.glossary, chapters: p.chapters.map(publicChapter) };
}

/** ตอนที่ยาวเกิน MAX_CHAPTER_CHARS (เช่น PDF ไม่มีหัวตอน) → หั่นที่ย่อหน้าเป็น "ส่วนที่ k" ไม่ให้ทำเสียงทีเดียวหลายชั่วโมง */
function splitLongChapters(chapters) {
    const out = [];
    for (const ch of chapters) {
        const text = String(ch.text || '').trim();
        if (text.length <= MAX_CHAPTER_CHARS) { out.push(ch); continue; }
        const parts = [];
        let cur = '';
        for (const para of text.split(/\n+/)) {
            if (cur && cur.length + para.length + 1 > PART_CHARS) { parts.push(cur); cur = ''; }
            cur = cur ? `${cur}\n${para}` : para;
        }
        if (cur.trim()) parts.push(cur);
        const base = String(ch.title || '').trim();
        parts.forEach((t, k) => out.push({ title: `${base || 'ตอน'} (ส่วนที่ ${k + 1}/${parts.length})`, text: t }));
    }
    return out;
}

async function addChapters(p, chapters) {
    let idx = p.chapters.reduce((m, c) => Math.max(m, c.idx), 0);
    const added = [];
    for (const ch of splitLongChapters(chapters)) {
        const text = String(ch.text || '').trim();
        if (text.length < 20) continue;
        idx += 1;
        const c = {
            id: newId('c'), idx, title: String(ch.title || `ตอนที่ ${idx}`).slice(0, 160), titleTh: '',
            srcChars: text.length, thChars: 0, approved: false, createdAt: nowIso(),
            translatedAt: null, translator: null, audio: null, video: null, youtube: null, error: null,
        };
        await writeText(chFile(p.id, c.id, 'src'), text);
        p.chapters.push(c);
        added.push(c);
    }
    return added;
}

async function runExtractor(args) {
    const r = await run(UV, ['run', '-q', '--with', 'pypdf', '--with', 'trafilatura', '--with', 'ebooklib',
        'python', '-I', EXTRACT_SCRIPT, ...args], { timeoutMs: 180000 });
    const lines = r.stdout.trim().split('\n').filter((l) => l.trim().startsWith('{'));
    const out = parseJsonLoose(lines[lines.length - 1] || '');
    if (!out) throw httpError(422, `ดึงเนื้อหาไม่สำเร็จ: ${(r.stderr || '').trim().split('\n').slice(-3).join(' ').slice(0, 300) || 'ไม่ทราบสาเหตุ'}`);
    if (!out.ok) throw httpError(422, out.error || 'ดึงเนื้อหาไม่สำเร็จ');
    return out;
}

// กันการใช้ช่อง "ลิงก์เว็บ" ยิงเข้าบริการภายใน (127.0.0.1 / LAN / Tailscale / Docker) — ดึงได้เฉพาะเว็บสาธารณะ
function isPrivateIp(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
    }
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}
async function assertPublicUrl(u) {
    let host;
    try { host = new URL(u).hostname.replace(/^\[|\]$/g, ''); } catch (_) { throw new Error('ลิงก์ไม่ถูกต้อง'); }
    if (/^localhost$|\.local$|\.internal$|\.ts\.net$/i.test(host)) throw new Error('ไม่อนุญาตลิงก์ภายในเครือข่าย');
    const addrs = net.isIP(host) ? [{ address: host }] : await dns.promises.lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new Error('หาโดเมนนี้ไม่เจอ');
    if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('ไม่อนุญาตลิงก์ภายในเครือข่าย');
}

/** body: {title?, author?, license?, text?, urls?: string|string[], file?: {name, dataBase64}, split?: bool} */
async function extractFromBody(body) {
    const split = body.split !== false;
    const chapters = [];
    let detectedTitle = '';
    let source = '';
    if (body.file && body.file.dataBase64) {
        const name = String(body.file.name || 'upload.txt');
        const ext = (name.split('.').pop() || 'txt').toLowerCase();
        if (!['pdf', 'epub', 'txt', 'html', 'htm', 'md'].includes(ext)) throw httpError(400, 'รองรับ PDF / EPUB / TXT / HTML เท่านั้น');
        const buf = Buffer.from(String(body.file.dataBase64).replace(/^data:[^,]*,/, ''), 'base64');
        if (!buf.length) throw httpError(400, 'ไฟล์ว่าง');
        const tmp = path.join(TMP_DIR, `${newId('up')}.${ext === 'md' ? 'txt' : ext}`);
        await fsp.mkdir(TMP_DIR, { recursive: true });
        await fsp.writeFile(tmp, buf, { mode: 0o600 });
        try {
            const out = await runExtractor(['--file', tmp, ...(split ? [] : ['--no-split'])]);
            chapters.push(...out.chapters);
            detectedTitle = out.title || name.replace(/\.[^.]+$/, '');
            source = `${ext}:${name}`;
        } finally { fsp.unlink(tmp).catch(() => {}); }
    } else if (body.urls && String(body.urls).trim()) {
        const urls = (Array.isArray(body.urls) ? body.urls : String(body.urls).split(/\s+/))
            .map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)).slice(0, 60);
        if (!urls.length) throw httpError(400, 'ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://');
        const errors = [];
        for (const u of urls) {
            try {
                await assertPublicUrl(u);
                const out = await runExtractor(['--url', u, ...(split && urls.length === 1 ? [] : ['--no-split'])]);
                chapters.push(...out.chapters.map((c) => ({ ...c, title: c.title || out.title })));
                if (!detectedTitle) detectedTitle = out.title;
            } catch (e) { errors.push(`${u}: ${e.message}`); }
        }
        if (!chapters.length) throw httpError(422, errors.join('\n') || 'ดึงเนื้อหาไม่ได้');
        source = urls.length === 1 ? urls[0] : `${urls.length} ลิงก์`;
        if (errors.length) chapters.errors = errors;
    } else if (body.text && String(body.text).trim()) {
        const tmp = path.join(TMP_DIR, `${newId('tx')}.txt`);
        await fsp.mkdir(TMP_DIR, { recursive: true });
        await fsp.writeFile(tmp, String(body.text), { mode: 0o600 });
        try {
            const out = await runExtractor(['--file', tmp, '--kind', 'txt', ...(split ? [] : ['--no-split'])]);
            chapters.push(...out.chapters);
        } finally { fsp.unlink(tmp).catch(() => {}); }
        source = 'วางข้อความ';
    } else {
        throw httpError(400, 'ใส่ข้อความ ไฟล์ หรือ URL อย่างน้อยหนึ่งอย่าง');
    }
    return { chapters, detectedTitle, source, errors: chapters.errors || [] };
}

async function createProject(body) {
    const ex = await extractFromBody(body);
    const p = {
        id: newId('n'),
        title: String(body.title || ex.detectedTitle || 'นิยายเรื่องใหม่').slice(0, 160),
        titleTh: String(body.titleTh || '').slice(0, 160),
        author: String(body.author || '').slice(0, 160),
        license: LICENSES[body.license] ? body.license : 'unknown',
        source: ex.source,
        synopsis: String(body.synopsis || '').slice(0, 4000),
        settings: sanitizeSettings(body.settings || {}),
        glossary: [],
        chapters: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
    };
    await fsp.mkdir(pdir(p.id), { recursive: true, mode: 0o700 });
    await addChapters(p, ex.chapters);
    if (!p.chapters.length) throw httpError(422, 'ไม่พบเนื้อหาที่ยาวพอจะเป็นนิยาย');
    projects.set(p.id, p);
    await saveProject(p);
    return { project: publicProject(p, { full: true }), errors: ex.errors };
}

// ── LLM calls ───────────────────────────────────────────────────────────────
let geminiKeyCache = { at: 0, value: '' };
function readGeminiApiKey() {
    if (geminiKeyCache.value && Date.now() - geminiKeyCache.at < 60000) return geminiKeyCache.value;
    const files = [
        ['/home/dev/projects/.tts.env', /^(?:GEMINI_TTS_API_KEY|GEMINI_API_KEY)=["']?([^"'\s#]+)/m],
        [path.join(HOME, '.gemini', '.env'), /^GEMINI_API_KEY=["']?([^"'\s#]+)/m],
    ];
    for (const [file, re] of files) {
        try {
            const m = fs.readFileSync(file, 'utf8').match(re);
            if (m && m[1].length > 10) { geminiKeyCache = { at: Date.now(), value: m[1] }; return m[1]; }
        } catch (_) {}
    }
    return process.env.GEMINI_API_KEY || '';
}

async function callGeminiApi(model, prompt, { json = false, temperature = 0.85, timeoutMs = 300000 } = {}) {
    const key = readGeminiApiKey();
    if (!key) throw new Error('ไม่พบ GEMINI_API_KEY');
    let lastErr = '';
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const res = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
                method: 'POST',
                headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: { temperature, maxOutputTokens: 32768, ...(json ? { responseMimeType: 'application/json' } : {}) },
                }),
                signal: AbortSignal.timeout(timeoutMs),
            });
            const j = await res.json().catch(() => ({}));
            if (!res.ok) {
                lastErr = (j.error && j.error.message) || `HTTP ${res.status}`;
                if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue; }
                throw new Error(lastErr);
            }
            const um = j.usageMetadata || {};
            fsp.appendFile(GEMINI_LEDGER, `${JSON.stringify({
                ts: nowIso(), model, promptTokens: um.promptTokenCount || 0, outputTokens: um.candidatesTokenCount || 0,
                thoughtsTokens: um.thoughtsTokenCount || 0, app: 'novel-studio',
            })}\n`).catch(() => {});
            const cand = j.candidates && j.candidates[0];
            const text = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts.map((x) => x.text || '').join('') : '';
            if (!text.trim()) { lastErr = `โมเดลไม่ตอบ (${cand && cand.finishReason || 'empty'})`; continue; }
            const price = PAID_PRICES[model] || { input: 0, output: 0 };
            const usd = ((um.promptTokenCount || 0) * price.input + ((um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0)) * price.output) / 1e6;
            return { text, usd };
        } catch (e) {
            lastErr = e.message;
            if (/abort|timeout/i.test(lastErr)) continue;
            if (attempt === 2) break;
        }
    }
    throw new Error(`Gemini API: ${lastErr}`);
}

function agyAccounts() {
    try { return aiRouter ? aiRouter.listAgyAccounts().filter((a) => a.ready) : [{ id: 'g1', home: HOME }]; } catch (_) { return [{ id: 'g1', home: HOME }]; }
}

async function callAgy(model, prompt, { job = null, timeoutMs = 420000 } = {}) {
    if (Buffer.byteLength(prompt) > AGY_MAX_PROMPT_BYTES) throw new Error('prompt ยาวเกิน (ลดขนาดช่วงแปล)');
    const accs = agyAccounts();
    if (!accs.length) throw new Error('ไม่มีบัญชี agy ที่ล็อกอินอยู่');
    let lastErr = '';
    for (const acc of accs) {
        for (let attempt = 0; attempt < 2; attempt++) {
            const r = await run(AGY, ['-p', prompt, '--model', model, '--disable-slash-commands', '--print-timeout', `${Math.floor(timeoutMs / 1000) - 15}s`],
                { timeoutMs, cwd: os.tmpdir(), env: { HOME: acc.home }, job });
            if (job && job.cancelled) throw new Error('ยกเลิกแล้ว');
            const out = cleanModelText(r.stdout);
            if (r.code === 0 && out.length > 20) return { text: out, usd: 0, account: acc.id };
            lastErr = (r.stderr || r.stdout || '').trim().split('\n').slice(-2).join(' ').slice(0, 300) || `exit ${r.code}`;
            if (/quota|exhaust|429|rate/i.test(lastErr)) break; // บัญชีนี้หมดโควตา → ลองบัญชีถัดไป
        }
    }
    throw new Error(`agy (${model}): ${lastErr}`);
}

async function callTranslator(settings, prompt, { json = false, job = null } = {}) {
    const t = TRANSLATORS[settings.translator] || TRANSLATORS['agy:auto-medium'];
    const model = t.model();
    if (t.engine === 'gemini-api') {
        const r = await callGeminiApi(model, prompt, { json, temperature: json ? 0.2 : 0.85 });
        return { ...r, model };
    }
    const r = await callAgy(model, prompt, { job });
    return { ...r, model };
}

// ── Translation pipeline ────────────────────────────────────────────────────
function splitSegments(text, maxChars = SEGMENT_CHARS) {
    const paras = String(text).split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    let cur = '';
    for (const para of paras) {
        if (para.length > maxChars) {
            if (cur) { out.push(cur); cur = ''; }
            const sentences = para.match(/[^.!?。]+[.!?。]+["”’']*\s*|[^.!?。]+$/g) || [para];
            for (const s of sentences) {
                if ((cur + s).length > maxChars && cur) { out.push(cur.trim()); cur = ''; }
                cur += s;
            }
            continue;
        }
        if (cur && cur.length + para.length + 1 > maxChars) { out.push(cur); cur = ''; }
        cur = cur ? `${cur}\n${para}` : para;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

function styleGuide(p) {
    const s = p.settings;
    const preset = STYLE_PRESETS[s.style];
    return [preset ? preset.guide : '', s.styleNotes ? `คำสั่งเพิ่มเติมจากเจ้าของช่อง: ${s.styleNotes}` : ''].filter(Boolean).join('\n');
}

function glossaryFor(p, text) {
    const lower = String(text).toLowerCase();
    return p.glossary.filter((g) => g.en && g.th && lower.includes(g.en.toLowerCase())).slice(0, 150);
}

function storyContext(p, c) {
    const prev = p.chapters.filter((x) => x.idx < c.idx && x.recap).sort((a, b) => b.idx - a.idx).slice(0, 2).reverse();
    const parts = [];
    if (p.synopsis) parts.push(`เรื่องย่อ: ${p.synopsis.slice(0, 1500)}`);
    for (const x of prev) parts.push(`สรุปตอนที่ ${x.idx}: ${x.recap}`);
    return parts.join('\n');
}

async function extractGlossary(p, c, src, job) {
    const existing = p.glossary.slice(0, 300).map((g) => `${g.en} = ${g.th}`).join('\n');
    const prompt = [
        'คุณคือบรรณาธิการนิยายแปล หน้าที่: อ่านตอนนิยายภาษาอังกฤษด้านล่าง แล้วทำ 2 อย่าง',
        `1) แปลชื่อตอน "${c.title}" เป็นภาษาไทยที่น่าสนใจ ชวนฟัง (ไม่ต้องใส่คำว่า "ตอนที่" หรือเลขตอน)`,
        '2) ลิสต์ชื่อเฉพาะและศัพท์เฉพาะของเรื่อง (ชื่อคน ฉายา สถานที่ สำนัก/องค์กร วิชา/สกิล อาวุธ/ของวิเศษ ยศ/ขั้นพลัง) ที่ "ยังไม่มี" ในอภิธานศัพท์เดิม',
        '   แล้วตั้งชื่อไทยที่ฟังดี อ่านออกเสียงง่าย สอดคล้องกับแนวเรื่อง (ชื่อจีนใช้การทับศัพท์แบบนิยายจีนแปลไทย, ชื่อตะวันตกทับศัพท์ตามเสียง, ศัพท์ที่มีความหมายให้แปลความหมายให้ไพเราะ)',
        `แนวเรื่อง: ${styleGuide(p) || 'ทั่วไป'}`,
        existing ? `อภิธานศัพท์เดิม (ห้ามซ้ำ ห้ามเปลี่ยน):\n${existing}` : '',
        'ตอบเป็น JSON อย่างเดียว: {"titleTh":"...","terms":[{"en":"คำอังกฤษตามต้นฉบับ","th":"ชื่อไทย","type":"person|place|org|skill|item|rank|other","note":"สั้นๆ"}]}',
        'ถ้าไม่มีศัพท์ใหม่ให้ terms เป็น [] · ไม่เกิน 40 รายการ',
        '--- ตอนนิยาย ---',
        src.slice(0, 60000),
    ].filter(Boolean).join('\n');
    try {
        const r = await callTranslator(p.settings, prompt, { json: true, job });
        const j = parseJsonLoose(r.text) || {};
        const known = new Set(p.glossary.map((g) => g.en.toLowerCase()));
        let added = 0;
        for (const t of Array.isArray(j.terms) ? j.terms : []) {
            const en = String(t.en || '').trim().slice(0, 80);
            const th = String(t.th || '').trim().slice(0, 80);
            if (!en || !th || known.has(en.toLowerCase())) continue;
            known.add(en.toLowerCase());
            p.glossary.push({ en, th, type: String(t.type || 'other').slice(0, 12), note: String(t.note || '').slice(0, 120), auto: true, fromChapter: c.idx });
            added++;
        }
        return { titleTh: String(j.titleTh || '').trim().slice(0, 160), added, usd: r.usd || 0 };
    } catch (e) {
        return { titleTh: '', added: 0, usd: 0, error: e.message };
    }
}

function translatePrompt(p, c, seg, { i, n, prevTail, glossary, context }) {
    return [
        'คุณคือนักแปลนิยายภาษาอังกฤษเป็นภาษาไทยระดับมืออาชีพ งานนี้จะถูกนำไปอ่านเป็นนิยายเสียงลง YouTube',
        'กฎการแปล:',
        ...BASE_RULES.map((r, k) => `${k + 1}. ${r}`),
        `แนวเรื่องและน้ำเสียง: ${styleGuide(p) || 'ทั่วไป อ่านสนุก'}`,
        glossary.length ? `อภิธานศัพท์ (ใช้ตามนี้เป๊ะ):\n${glossary.map((g) => `- ${g.en} → ${g.th}`).join('\n')}` : '',
        context ? `บริบทเรื่องที่ผ่านมา (ไว้เข้าใจเรื่อง ห้ามแปลซ้ำ):\n${context}` : '',
        prevTail ? `ท้ายคำแปลช่วงก่อนหน้า (ไว้ต่อเนื้อความให้ลื่น ห้ามแปลซ้ำ):\n…${prevTail}` : '',
        `นี่คือช่วงที่ ${i + 1}/${n} ของตอน "${c.title}"${i === 0 ? '' : ' (ไม่ต้องใส่ชื่อตอนซ้ำ)'} — แปลช่วงนี้ทั้งหมด:`,
        '--- ต้นฉบับ ---',
        seg,
        '--- จบต้นฉบับ ---',
        'คำแปลภาษาไทย:',
    ].filter(Boolean).join('\n\n');
}

async function translateChapter(job) {
    const p = getProject(job.pid);
    const c = getChapter(p, job.cid);
    const src = await readText(chFile(p.id, c.id, 'src'));
    if (!src.trim()) throw new Error('ไม่มีต้นฉบับ');
    const segs = splitSegments(src);
    // checkpoint ต่อช่วง: แปลล้มกลางตอน (agy timeout / โควตา / รีสตาร์ท) → รอบหน้าทำต่อจากช่วงที่ค้าง ไม่เริ่มใหม่ทั้งตอน
    const ckFile = path.join(pdir(p.id), 'ch', `${c.id}.parts.json`);
    const ckKey = sha(JSON.stringify([src, p.settings.translator, p.settings.style, p.settings.styleNotes, p.synopsis]));
    const ck = (!job.opts || !job.opts.fresh) ? loadJson(ckFile, null) : null;
    const resume = ck && ck.key === ckKey && Array.isArray(ck.parts) ? ck : null;
    let usd = resume ? Number(resume.usd) || 0 : 0;
    let glossaryAdded = 0;
    if (!resume) {
        setProgress(job, 3, 'สกัดชื่อเฉพาะ/ศัพท์ของตอน…');
        const g = await extractGlossary(p, c, src, job);
        usd += g.usd;
        glossaryAdded = g.added;
        if (g.titleTh) c.titleTh = g.titleTh;
        assertAlive(p, c);
        if (g.added || g.titleTh) await saveProject(p);
    }
    const context = storyContext(p, c);
    const outParts = resume ? resume.parts.slice(0, segs.length) : [];
    let model = (resume && resume.model) || '';
    for (let i = outParts.length; i < segs.length; i++) {
        if (job.cancelled) throw new Error('ยกเลิกแล้ว');
        setProgress(job, 8 + Math.round((i / segs.length) * 84), `แปลช่วง ${i + 1}/${segs.length}${resume && i === resume.parts.length ? ' (ทำต่อจากที่ค้าง)' : ''}…`);
        const prevTail = outParts.length ? outParts[outParts.length - 1].slice(-700) : '';
        const prompt = translatePrompt(p, c, segs[i], { i, n: segs.length, prevTail, glossary: glossaryFor(p, segs[i]), context });
        let th = '';
        for (let attempt = 0; attempt < 2 && !th; attempt++) {
            try {
                const r = await callTranslator(p.settings, prompt, { job });
                model = r.model;
                usd += r.usd || 0;
                const t = cleanModelText(r.text).replace(/^คำแปล(?:ภาษาไทย)?\s*[:：]\s*/, '');
                if (t.length < Math.min(80, segs[i].length * 0.2)) throw new Error(`คำแปลช่วง ${i + 1} สั้นผิดปกติ`);
                if (!/[฀-๿]/.test(t)) throw new Error(`คำแปลช่วง ${i + 1} ไม่มีภาษาไทย`);
                th = t;
            } catch (e) {
                if (job.cancelled || attempt === 1) throw e;
                setProgress(job, job.progress, `ช่วง ${i + 1} ล้ม (${String(e.message).slice(0, 60)}) — ลองใหม่…`);
                await new Promise((r) => setTimeout(r, 8000));
            }
        }
        outParts.push(th);
        assertAlive(p, c);
        await saveJson(ckFile, { key: ckKey, parts: outParts, model, usd, at: nowIso() });
    }
    const thText = outParts.join('\n\n');
    assertAlive(p, c);
    await writeText(chFile(p.id, c.id, 'th'), thText);
    setProgress(job, 94, 'สรุปตอนไว้ต่อเนื่องตอนถัดไป…');
    try {
        const r = await callTranslator(p.settings, [
            'สรุปเหตุการณ์สำคัญของตอนนิยายนี้เป็นภาษาไทย 3-5 ประโยค ระบุชื่อตัวละครหลัก ความสัมพันธ์ และสถานะล่าสุด (เช่นขั้นพลัง/สถานที่) เพื่อใช้เป็นบริบทแปลตอนถัดไป',
            'ตอบเป็นข้อความสรุปอย่างเดียว',
            '---',
            thText.slice(0, 20000),
        ].join('\n'), { job });
        c.recap = cleanModelText(r.text).slice(0, 1500);
        usd += r.usd || 0;
    } catch (_) { /* สรุปไม่ได้ไม่เป็นไร */ }
    assertAlive(p, c);
    const autoApprove = Boolean(p.settings.autoApprove);
    Object.assign(c, {
        thChars: thText.length, thHash: sha(thText), translatedAt: nowIso(), translator: model,
        approved: autoApprove, approvedAt: autoApprove ? nowIso() : null, error: null,
        costUsd: Number(((c.costUsd || 0) + usd).toFixed(5)),
    });
    await saveProject(p);
    fsp.unlink(ckFile).catch(() => {});
    job.result = { segments: segs.length, chars: thText.length, glossaryAdded, usd: Number(usd.toFixed(4)), model, resumed: Boolean(resume), autoApproved: autoApprove };
}

// ── Voice (TTS) ─────────────────────────────────────────────────────────────
function fillTemplate(tpl, p, c, { multiline = false } = {}) {
    const t = String(tpl || '')
        .replace(/\{novel\}/g, () => p.titleTh || p.title)
        .replace(/\{n\}/g, String(c.idx))
        .replace(/\{title\}/g, () => c.titleTh || c.title);
    // คำอธิบายคลิปต้องเก็บบรรทัดไว้ — ยุบเฉพาะช่องว่างในบรรทัด
    return multiline ? t.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : t.replace(/\s+/g, ' ').trim();
}

/** Thai prose → scenes ≤ maxChars at paragraph/space boundaries (Thai has no full stop; spaces mark clauses). */
function splitScenes(text, maxChars) {
    const paras = String(text).split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    let cur = '';
    const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
    for (const para of paras) {
        if (para.length > maxChars) {
            push();
            let rest = para;
            while (rest.length > maxChars) {
                let cut = rest.lastIndexOf(' ', maxChars);
                if (cut < maxChars * 0.5) cut = maxChars;
                out.push(rest.slice(0, cut).trim());
                rest = rest.slice(cut).trim();
            }
            cur = rest;
            continue;
        }
        if (cur && cur.length + para.length + 1 > maxChars) push();
        cur = cur ? `${cur}\n${para}` : para;
    }
    push();
    return out;
}

function spokenClean(text) {
    return String(text)
        .replace(/[*_#`>|~]/g, '')
        .replace(/\[(?:[^\]]{0,40})\]/g, (m) => m.slice(1, -1))
        .replace(/[ \t]+/g, ' ')
        .trim();
}

async function ffprobeDuration(file) {
    const r = await run('/usr/bin/ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeoutMs: 30000 });
    return Number(parseFloat(r.stdout)) || 0;
}

async function synthToMp3({ scenes, voice, settings, workDir, outMp3, job = null, onProgress = null }) {
    await fsp.mkdir(workDir, { recursive: true });
    const script = { voice, scenes: scenes.map((t, i) => ({ id: `s${String(i + 1).padStart(3, '0')}`, narration: t })) };
    const scriptFile = path.join(workDir, 'script.json');
    await fsp.writeFile(scriptFile, JSON.stringify(script, null, 1));
    const args = ['tts', scriptFile, '-o', workDir, '--voice', voice, '--no-fallback'];
    const eng = engineOf(voice);
    if (eng === 'gemini') {
        args.push('--model', settings.ttsModel || GEMINI_TTS_MODELS[0]);
        if (settings.ttsPrompt) args.push('--prompt', settings.ttsPrompt);
        else if (settings.ttsStyle === 'storytelling') args.push('--prompt', NOVEL_NARRATOR_PROMPT);
        else args.push('--style', settings.ttsStyle || 'storytelling');
    } else if (eng === 'vachana') {
        args.push('--style', settings.ttsStyle || 'storytelling');
    }
    if (Number(settings.speed) && Math.abs(settings.speed - 1) > 0.009) args.push('--speed', String(settings.speed));
    let costThb = 0;
    const sceneDir = path.join(workDir, 'scenes_audio');
    const poll = onProgress ? setInterval(async () => {
        try {
            const done = (await fsp.readdir(sceneDir)).filter((f) => /^\d+_s\d+\.wav$/.test(f) && !f.includes('.raw.')).length;
            onProgress(done, scenes.length);
        } catch (_) {}
    }, 4000) : null;
    const r = await run(MOTION_STUDIO, args, { timeoutMs: Math.max(600000, scenes.length * 120000), cwd: workDir, job });
    if (poll) clearInterval(poll);
    if (job && job.cancelled) throw new Error('ยกเลิกแล้ว');
    const full = path.join(workDir, 'narration_full.wav');
    if (r.code !== 0 || !fs.existsSync(full)) {
        const tail = (r.stderr || '').trim().split('\n').filter((l) => !/^\s*$/.test(l)).slice(-4).join(' | ');
        if (/daily quota|all models hit/i.test(tail)) {
            const e = new Error('โควตา Gemini TTS ของวันนี้หมดแล้ว (รีเซ็ตประมาณ 15:00 น.) — ช่วงที่ทำเสร็จแล้วถูกเก็บไว้ กดทำเสียงอีกครั้งหลังรีเซ็ตจะทำต่อจากที่ค้าง หรือเปลี่ยนไปใช้เสียง Edge ที่ฟรี');
            e.noRetry = true;
            throw e;
        }
        throw new Error(`สร้างเสียงไม่สำเร็จ: ${tail.slice(0, 500) || `exit ${r.code}`}`);
    }
    // summary ของ tts_pipeline พิมพ์เป็น JSON หลายบรรทัด (indent=2) → อ่านค่าใช้จ่ายจาก timeline.json แทน
    const tl = loadJson(path.join(workDir, 'timeline.json'), {});
    const tc = tl.ttsCost || {};
    costThb = Number(tc.clipTotalThb || 0) || 0;
    await fsp.mkdir(path.dirname(outMp3), { recursive: true });
    const enc = await run('/usr/bin/ffmpeg', ['-y', '-v', 'error', '-i', full, '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k', '-threads', '2', outMp3],
        { timeoutMs: 600000, nice: true, job });
    if (enc.code !== 0) throw new Error(`แปลงเป็น mp3 ไม่สำเร็จ: ${enc.stderr.slice(-300)}`);
    return { durationSec: Math.round(await ffprobeDuration(outMp3)), costThb, apiCalls: Number(tc.apiCalls || 0) };
}

async function voiceChapter(job) {
    const p = getProject(job.pid);
    const c = getChapter(p, job.cid);
    if (!c.approved) throw new Error('ต้องกดอนุมัติคำแปลก่อนทำเสียง');
    const th = await readText(chFile(p.id, c.id, 'th'));
    if (!th.trim()) throw new Error('ยังไม่มีคำแปล');
    const thHash = sha(th); // hash ของข้อความที่อ่านจริง (ผู้ใช้อาจแก้คำแปลระหว่างทำเสียง)
    const s = p.settings;
    const voice = job.opts && VOICE_IDS.has(job.opts.voice) ? job.opts.voice : s.voice;
    const maxChars = SCENE_MAX_CHARS[engineOf(voice)];
    const scenes = [];
    const intro = fillTemplate(s.introTemplate, p, c);
    if (intro) scenes.push(intro);
    scenes.push(...splitScenes(spokenClean(th), maxChars));
    if (s.outroText && s.outroText.trim()) scenes.push(spokenClean(s.outroText));
    setProgress(job, 2, `เตรียม ${scenes.length} ช่วงเสียง (${voice})…`);
    const workDir = path.join(pdir(p.id), 'tts', c.id);
    const outMp3 = path.join(pdir(p.id), 'audio', `${String(c.idx).padStart(4, '0')}-${c.id}.mp3`);
    // Edge-TTS ฝั่ง Microsoft ล้มเป็นพักๆ ("No audio was received") → ลองซ้ำอัตโนมัติ; ช่วงที่ทำเสร็จแล้วมี cache ไม่เสียซ้ำ
    let r;
    for (let attempt = 1; ; attempt++) {
        try {
            r = await synthToMp3({
                scenes, voice, settings: s, workDir, outMp3, job,
                onProgress: (done, total) => setProgress(job, 3 + Math.round((done / total) * 90), `สร้างเสียง ${done}/${total} ช่วง…${attempt > 1 ? ` (รอบ ${attempt})` : ''}`),
            });
            break;
        } catch (e) {
            if (job.cancelled || e.noRetry || attempt >= 3) throw e;
            setProgress(job, job.progress, `บางช่วงล้ม — ลองใหม่รอบ ${attempt + 1}/3…`);
            await new Promise((ok) => setTimeout(ok, 15000 * attempt));
        }
    }
    assertAlive(p, c);
    if (c.audio && c.audio.file && c.audio.file !== outMp3) fsp.unlink(c.audio.file).catch(() => {});
    c.audio = { file: outMp3, durationSec: r.durationSec, voice, thHash, chars: th.length, speed: Number(s.speed) || 1, costThb: r.costThb, at: nowIso() };
    if (c.video && c.video.file) fsp.unlink(c.video.file).catch(() => {});
    c.video = null; // เสียงใหม่ → วิดีโอเก่าใช้ไม่ได้
    await saveProject(p);
    fsp.rm(workDir, { recursive: true, force: true }).catch(() => {}); // wav ช่วงละหลาย MB — เก็บเฉพาะ mp3
    job.result = { durationSec: r.durationSec, scenes: scenes.length, costThb: r.costThb, geminiCalls: r.apiCalls };
}

async function voiceTest(body) {
    const voice = String(body.voice || '');
    if (!VOICE_IDS.has(voice)) throw httpError(400, 'ไม่รู้จักเสียงนี้');
    const text = spokenClean(String(body.text || '').slice(0, 900));
    if (text.length < 5) throw httpError(400, 'ใส่ข้อความทดสอบก่อน');
    const settings = sanitizeSettings(body.settings || {});
    const key = sha(JSON.stringify([voice, text, settings.ttsModel, settings.ttsStyle, settings.ttsPrompt, settings.speed])).slice(0, 16);
    const out = path.join(VOICE_TEST_DIR, `${key}.mp3`);
    if (!fs.existsSync(out)) {
        await synthToMp3({ scenes: [text], voice, settings, workDir: path.join(VOICE_TEST_DIR, `w-${key}`), outMp3: out });
        fsp.rm(path.join(VOICE_TEST_DIR, `w-${key}`), { recursive: true, force: true }).catch(() => {});
    }
    return { url: `/api/novel/voice-test/${key}.mp3`, voice };
}

// ── Video & YouTube ─────────────────────────────────────────────────────────
function decodePng(dataUrl) {
    const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);
    if (!m) return null;
    const buf = Buffer.from(m[2], 'base64');
    return buf.length > 100 && buf.length < 15 * 1024 * 1024 ? { buf, ext: m[1] === 'jpeg' ? 'jpg' : m[1] } : null;
}

async function videoChapter(job) {
    const p = getProject(job.pid);
    const c = getChapter(p, job.cid);
    if (!c.audio || !fs.existsSync(c.audio.file)) throw new Error('ยังไม่มีไฟล์เสียง');
    const chapterCover = path.join(pdir(p.id), 'cover', `${c.id}.png`);
    const cover = fs.existsSync(chapterCover) ? chapterCover : p.coverFile;
    if (!cover || !fs.existsSync(cover)) throw new Error('ยังไม่มีภาพปก — ไปที่แท็บ ⚙️ ตั้งค่า → ปกคลิป แล้วกดบันทึกปกก่อน');
    const stage = path.join(TMP_DIR, `vid-${job.id}`);
    await fsp.mkdir(stage, { recursive: true });
    try { await encodeVideo(job, p, c, cover, stage); } finally { await fsp.rm(stage, { recursive: true, force: true }).catch(() => {}); }
}

async function encodeVideo(job, p, c, cover, stage) {
    const inCover = path.join(stage, 'cover.png');
    const inAudio = path.join(stage, 'audio.mp3');
    await fsp.copyFile(cover, inCover);
    await fsp.copyFile(c.audio.file, inAudio);
    const outDir = path.join(stage, 'out');
    // -shortest เกินเสียงไปหลายวินาทีเมื่อวนภาพนิ่ง → ใช้ -t ตามความยาวเสียงจริง
    const dur = (await ffprobeDuration(inAudio)).toFixed(3);
    const ff = (i, a, o) => `ffmpeg -y -v error -loop 1 -framerate 2 -i ${i} -i ${a} -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p" -c:v libx264 -preset veryfast -tune stillimage -r 2 -c:a aac -b:a 128k -t ${dur} -movflags +faststart ${o}`;
    setProgress(job, 10, 'ส่งงานเข้ารหัสวิดีโอไปเครื่องลูกข่าย…');
    const r = await run(AGENT_CTL, ['run', '--name', `novel-video-${c.idx}`, '--requires', 'ffmpeg', '--input', inCover, '--input', inAudio,
        '--cmd-win', ff('"%LAB_IN_DIR%\\cover.png"', '"%LAB_IN_DIR%\\audio.mp3"', '"%LAB_OUT_DIR%\\video.mp4"'),
        '--cmd-posix', ff('"$LAB_IN_DIR/cover.png"', '"$LAB_IN_DIR/audio.mp3"', '"$LAB_OUT_DIR/video.mp4"'),
        '--timeout', '3600', '--out-dir', outDir, '--json'], {
        timeoutMs: 3700000, job,
        onLine: (l) => { const m = l.match(/(\d{1,3})%/); if (m) setProgress(job, 10 + Math.round(Number(m[1]) * 0.8), 'เครื่องลูกข่ายกำลังเข้ารหัส…'); },
    });
    if (job.cancelled) throw new Error('ยกเลิกแล้ว');
    let produced = '';
    if (r.code === 3) {
        // ไม่มีเครื่องลูกข่ายออนไลน์ → ข้อยกเว้นเดียวที่ทำบน homelab (nice + 2 threads)
        setProgress(job, 30, 'ไม่มีเครื่องลูกข่าย — เข้ารหัสบน homelab แบบประหยัด CPU…');
        produced = path.join(stage, 'video.mp4');
        const loc = await run('/usr/bin/ffmpeg', ['-y', '-v', 'error', '-loop', '1', '-framerate', '2', '-i', inCover, '-i', inAudio,
            '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
            '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-r', '2', '-threads', '2',
            '-c:a', 'aac', '-b:a', '128k', '-t', dur, '-movflags', '+faststart', produced], { timeoutMs: 3600000, nice: true, job });
        if (loc.code !== 0) throw new Error(`เข้ารหัสวิดีโอไม่สำเร็จ: ${loc.stderr.slice(-300)}`);
    } else {
        const summary = parseJsonLoose(r.stdout.trim().split('\n').filter((l) => l.trim().startsWith('{')).pop() || '') || {};
        const files = [];
        const walk = async (d) => { for (const e of await fsp.readdir(d, { withFileTypes: true }).catch(() => [])) { const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else files.push(f); } };
        await walk(outDir);
        produced = files.find((f) => f.endsWith('video.mp4')) || '';
        if (r.code !== 0 || !produced) throw new Error(`เครื่องลูกข่ายเข้ารหัสไม่สำเร็จ: ${summary.error || (r.stderr || '').slice(-300) || `exit ${r.code}`}`);
        job.result = { node: summary.node || '' };
    }
    const outMp4 = path.join(pdir(p.id), 'video', `${String(c.idx).padStart(4, '0')}-${c.id}.mp4`);
    await fsp.mkdir(path.dirname(outMp4), { recursive: true });
    assertAlive(p, c);
    await fsp.copyFile(produced, outMp4);
    if (c.video && c.video.file && c.video.file !== outMp4) fsp.unlink(c.video.file).catch(() => {});
    c.video = { file: outMp4, at: nowIso(), sizeMb: Number(((await fsp.stat(outMp4)).size / 1048576).toFixed(1)) };
    await saveProject(p);
    job.result = { ...(job.result || {}), sizeMb: c.video.sizeMb };
}

function youtubeChannels() {
    const out = [];
    try {
        for (const f of fs.readdirSync(LAB_SOCIAL_DIR)) {
            const m = f.match(/^youtube_token(?:_([\w-]+))?\.json$/);
            if (m) out.push(m[1] || 'default');
        }
    } catch (_) {}
    const names = { default: 'ย่อโลกมายำ (@yaolokmayam)', islamic: 'ใจที่สงบเมื่อรำลึก (@jaisangobth)' };
    return out.sort().map((id) => ({ id, label: names[id] || id }));
}

async function uploadChapter(job) {
    const p = getProject(job.pid);
    const c = getChapter(p, job.cid);
    if (!c.video || !fs.existsSync(c.video.file)) throw new Error('ยังไม่มีวิดีโอ');
    if (c.youtube && c.youtube.id) throw new Error('ตอนนี้อัปโหลดไปแล้ว');
    if (!OK_LICENSES.includes(p.license) && !(job.opts && job.opts.ackLicense)) {
        throw new Error('ยังไม่ได้ยืนยันสิทธิ์เผยแพร่ของเรื่องนี้');
    }
    const s = p.settings;
    // YouTube ปฏิเสธชื่อคลิปที่มี < > และยาวเกิน 100 ตัวอักษร
    const title = fillTemplate(s.ytTitleTemplate, p, c).replace(/[<>]/g, '').slice(0, 100).trim() || `${p.titleTh || p.title} ตอนที่ ${c.idx}`;
    const desc = [
        s.ytDescription ? fillTemplate(s.ytDescription, p, c, { multiline: true }) : '',
        `${p.titleTh || p.title} — ตอนที่ ${c.idx} ${c.titleTh || c.title}`,
        p.author ? `ผู้แต่งต้นฉบับ: ${p.author}` : '',
        'แปลไทยและบรรยายเสียงด้วย AI (ตรวจทานโดยผู้จัดทำ)',
    ].filter(Boolean).join('\n\n').replace(/[<>]/g, '').slice(0, 4900);
    const tags = s.ytTags.split(',').map((t) => t.trim().replace(/[<>"]/g, '')).filter(Boolean).join(',');
    const args = ['upload', c.video.file, '--title', title, '--description', desc, '--tags', tags, '--category', '24',
        '--privacy', (job.opts && job.opts.privacy) || s.ytPrivacy, '--synthetic'];
    if (s.ytChannel && s.ytChannel !== 'default') args.push('--channel', s.ytChannel);
    setProgress(job, 5, `อัปโหลดขึ้นช่อง ${s.ytChannel}…`);
    const r = await run(YT_UPLOAD, args, {
        timeoutMs: 3600000, job,
        onLine: (l) => { const m = l.match(/(\d{1,3})%/); if (m) setProgress(job, 5 + Math.round(Number(m[1]) * 0.93), `อัปโหลด ${m[1]}%`); },
    });
    const out = parseJsonLoose(r.stdout.trim().split('\n').filter((l) => l.trim().startsWith('{')).pop() || '');
    if (r.code !== 0 || !out || !out.id) {
        const err = (r.stderr || '').trim().split('\n').slice(-3).join(' ').slice(0, 400);
        if (/uploadLimitExceeded/i.test(err)) throw new Error('YouTube จำกัดจำนวนอัปโหลดต่อวันของช่อง — ลองใหม่พรุ่งนี้');
        if (/expired|revoked|invalid_grant/i.test(err)) throw new Error(`token ช่อง ${s.ytChannel} หมดอายุ — รัน: yt-upload auth${s.ytChannel !== 'default' ? ` --channel ${s.ytChannel}` : ''}`);
        throw new Error(`อัปโหลดไม่สำเร็จ: ${err || `exit ${r.code}`}`);
    }
    c.youtube = { id: out.id, url: out.url, privacy: out.privacy, channel: s.ytChannel, at: nowIso(), title };
    await saveProject(p);
    job.result = { url: out.url };
}

// ── Job queue ───────────────────────────────────────────────────────────────
const KINDS = {
    translate: { lane: 'ai', label: 'แปล', fn: translateChapter },
    voice: { lane: 'media', label: 'ทำเสียง', fn: voiceChapter },
    video: { lane: 'media', label: 'ทำวิดีโอ', fn: videoChapter },
    upload: { lane: 'media', label: 'อัปโหลด YouTube', fn: uploadChapter },
};
let queue = [];
const runningChildren = new Map();
const laneBusy = { ai: false, media: false };
let batchStats = { started: 0, done: 0, failed: 0, kinds: {} };

const saveQueue = () => saveJson(QUEUE_FILE, queue.filter((j) => j.status !== 'done' || Date.now() - Date.parse(j.endedAt || 0) < 3 * 86400000).slice(-400));

function jobsFor(cid) {
    return queue.filter((j) => j.cid === cid && ['queued', 'running'].includes(j.status)).map((j) => ({ id: j.id, kind: j.kind, status: j.status, progress: j.progress, msg: j.msg }));
}
function publicJob(j) {
    const { opts, cancelled, ...rest } = j;
    return rest;
}
function setProgress(job, pct, msg) {
    job.progress = Math.max(0, Math.min(100, Math.round(pct)));
    if (msg) job.msg = msg;
}

const ACTIVE = (j) => j.status === 'queued' || j.status === 'running';
function enqueue(pid, cid, kind, opts = {}) {
    const existing = queue.find((j) => j.cid === cid && j.kind === kind && ACTIVE(j));
    if (existing) return existing;
    const p = getProject(pid);
    const c = getChapter(p, cid);
    // งานต่างสายทำพร้อมกันได้ → กันไม่ให้ทำเสียง/วิดีโอจากข้อความที่กำลังถูกแปลใหม่ทับอยู่
    if (kind !== 'translate' && queue.some((j) => j.cid === cid && j.kind === 'translate' && ACTIVE(j))) {
        throw httpError(409, `ตอนที่ ${c.idx} กำลังแปลอยู่ — รอแปลเสร็จก่อน`);
    }
    const job = {
        id: newId('j'), pid, cid, kind, chapterIdx: c.idx, novel: p.titleTh || p.title,
        status: 'queued', progress: 0, msg: 'รอคิว', createdAt: nowIso(), startedAt: null, endedAt: null, error: null, result: null, opts,
    };
    queue.push(job);
    batchStats.started++;
    saveQueue();
    setImmediate(pump);
    return job;
}

function pump() {
    for (const lane of ['ai', 'media']) {
        if (laneBusy[lane]) continue;
        const job = queue.find((j) => j.status === 'queued' && KINDS[j.kind].lane === lane);
        if (!job) continue;
        laneBusy[lane] = true;
        runJob(job).finally(() => { laneBusy[lane] = false; setImmediate(pump); maybeNotifyIdle(); });
    }
}

async function runJob(job) {
    job.status = 'running';
    job.startedAt = nowIso();
    job.msg = 'เริ่มทำงาน…';
    await saveQueue();
    try {
        await KINDS[job.kind].fn(job);
        job.status = 'done';
        job.progress = 100;
        job.msg = 'เสร็จแล้ว';
        batchStats.done++;
        batchStats.kinds[job.kind] = (batchStats.kinds[job.kind] || 0) + 1;
        try { const pj = getProject(job.pid); const c = getChapter(pj, job.cid); if (c.error) { c.error = null; await saveProject(pj); } } catch (_) {}
        chainNext(job);
    } catch (e) {
        job.status = job.cancelled ? 'cancelled' : 'error';
        job.error = String(e.message || e).slice(0, 600);
        job.msg = job.cancelled ? 'ยกเลิกแล้ว' : 'ผิดพลาด';
        if (!job.cancelled) batchStats.failed++;
        try { const c = getChapter(getProject(job.pid), job.cid); c.error = `${KINDS[job.kind].label}: ${job.error}`; await saveProject(getProject(job.pid)); } catch (_) {}
        console.error(`[novel] ${job.kind} ${job.cid} failed: ${job.error}`);
    }
    job.endedAt = nowIso();
    await saveQueue();
}

function chainNext(job) {
    let p;
    try { p = getProject(job.pid); } catch (_) { return; }
    const s = p.settings;
    try {
        const c = getChapter(p, job.cid);
        if (job.kind === 'translate' && c.approved && s.autoVoice) enqueue(p.id, job.cid, 'voice');
        if (job.kind === 'voice' && s.autoVideo) {
            const hasCover = fs.existsSync(path.join(pdir(p.id), 'cover', `${c.id}.png`)) || (p.coverFile && fs.existsSync(p.coverFile));
            if (hasCover) enqueue(p.id, job.cid, 'video');
            else { c.error = 'ทำวิดีโออัตโนมัติไม่ได้: ยังไม่มีภาพปก — ตั้งปกในแท็บ ⚙️ ก่อน'; saveProject(p); }
        }
        if (job.kind === 'video' && s.autoUpload && OK_LICENSES.includes(p.license)) enqueue(p.id, job.cid, 'upload');
    } catch (_) {}
}

function maybeNotifyIdle() {
    if (queue.some((j) => ['queued', 'running'].includes(j.status))) return;
    if (!batchStats.started) return;
    const k = batchStats.kinds;
    const parts = [k.translate && `แปล ${k.translate} ตอน`, k.voice && `ทำเสียง ${k.voice} ตอน`, k.video && `ทำวิดีโอ ${k.video} ตอน`, k.upload && `อัปโหลด ${k.upload} ตอน`].filter(Boolean);
    const msg = `📚 <b>Novel Studio</b> — คิวงานเสร็จหมดแล้ว\n${parts.join(' · ') || 'ไม่มีงานสำเร็จ'}${batchStats.failed ? `\n⚠️ ผิดพลาด ${batchStats.failed} งาน` : ''}\nhttps://homelab.tail285279.ts.net/novel`;
    batchStats = { started: 0, done: 0, failed: 0, kinds: {} };
    if (process.env.NODE_TEST_CONTEXT || process.env.NOVEL_STUDIO_NO_NOTIFY) return;
    run('/usr/bin/python3', [NOTIFY_TELEGRAM, msg], { timeoutMs: 30000 }).catch(() => {});
}

function retryJob(id) {
    const job = queue.find((j) => j.id === id);
    if (!job) throw httpError(404, 'ไม่พบงาน');
    if (ACTIVE(job)) return job;
    return enqueue(job.pid, job.cid, job.kind, job.opts || {});
}

function cancelJob(id) {
    const job = queue.find((j) => j.id === id);
    if (!job) throw httpError(404, 'ไม่พบงาน');
    if (job.status === 'queued') { job.status = 'cancelled'; job.msg = 'ยกเลิกแล้ว'; job.endedAt = nowIso(); }
    else if (job.status === 'running') {
        job.cancelled = true;
        const child = runningChildren.get(job.id);
        if (child) { try { process.kill(-child.pid, 'SIGTERM'); } catch (_) {} }
    }
    saveQueue();
    return job;
}

// ── HTTP ────────────────────────────────────────────────────────────────────
const PRIVACY = new Set(['private', 'unlisted', 'public']);
const MIME = { '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.png': 'image/png' };

async function streamFile(req, res, file, { download = false, name = '' } = {}) {
    let st;
    try { st = await fsp.stat(file); } catch (_) { throw httpError(404, 'ไม่พบไฟล์'); }
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=60' };
    if (download) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(name || path.basename(file))}`;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
        const start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
        const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
        if (start >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
        fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
        return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

function catalog() {
    return {
        styles: Object.entries(STYLE_PRESETS).map(([id, v]) => ({ id, label: v.label, guide: v.guide })),
        translators: Object.entries(TRANSLATORS).map(([id, v]) => ({ id, label: v.label, engine: v.engine })),
        voices: voiceCatalog(),
        ttsModels: GEMINI_TTS_MODELS,
        ttsStyles: TTS_STYLES,
        licenses: Object.entries(LICENSES).map(([id, label]) => ({ id, label })),
        channels: youtubeChannels(),
        defaults: DEFAULT_SETTINGS,
    };
}

async function handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic }) {
    const p = url.pathname;
    if (p === '/novel' || p === '/novel/' || p === '/novel-studio' || p === '/novel-studio/') {
        await serveStatic(req, res, '/novel-studio.html');
        return true;
    }
    if (!p.startsWith('/api/novel/')) return false;
    const route = p.slice('/api/novel/'.length);
    const seg = route.split('/');
    const M = req.method;
    try {
        if (M === 'GET' && route === 'catalog') return sendJson(res, 200, catalog()), true;
        if (M === 'GET' && route === 'status') {
            return sendJson(res, 200, {
                projects: [...projects.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).map((x) => publicProject(x)),
                jobs: queue.slice(-120).reverse().map(publicJob),
            }), true;
        }
        if (M === 'GET' && route === 'jobs') return sendJson(res, 200, { jobs: queue.slice(-200).reverse().map(publicJob) }), true;
        if (M === 'POST' && seg[0] === 'jobs' && seg[2] === 'cancel' && ID_RE.test(seg[1] || '')) return sendJson(res, 200, { job: publicJob(cancelJob(seg[1])) }), true;
        if (M === 'POST' && seg[0] === 'jobs' && seg[2] === 'retry' && ID_RE.test(seg[1] || '')) return sendJson(res, 202, { job: publicJob(retryJob(seg[1])) }), true;
        if (M === 'POST' && route === 'jobs/clear') {
            queue = queue.filter((j) => ['queued', 'running'].includes(j.status));
            await saveQueue();
            return sendJson(res, 200, { ok: true }), true;
        }
        if (M === 'POST' && route === 'voice-test') return sendJson(res, 200, await voiceTest(await readJsonBody(req, 64 * 1024))), true;
        if (M === 'GET' && seg[0] === 'voice-test' && /^[a-f0-9]{16}\.mp3$/.test(seg[1] || '')) {
            await streamFile(req, res, path.join(VOICE_TEST_DIR, seg[1]));
            return true;
        }
        if (M === 'POST' && route === 'projects') {
            const out = await createProject(await readJsonBody(req, MAX_IMPORT_BODY));
            return sendJson(res, 201, out), true;
        }
        if (seg[0] !== 'projects' || !ID_RE.test(seg[1] || '')) return sendJson(res, 404, { error: 'not found' }), true;

        const proj = getProject(seg[1]);
        const rest = seg.slice(2);
        if (!rest.length) {
            if (M === 'GET') return sendJson(res, 200, { project: publicProject(proj, { full: true }) }), true;
            if (M === 'PATCH') {
                const b = await readJsonBody(req, 512 * 1024);
                for (const k of ['title', 'titleTh', 'author']) if (b[k] !== undefined) proj[k] = String(b[k]).slice(0, 160);
                if (b.synopsis !== undefined) proj.synopsis = String(b.synopsis).slice(0, 4000);
                if (b.license !== undefined && LICENSES[b.license]) proj.license = b.license;
                if (b.settings) proj.settings = sanitizeSettings(b.settings, proj.settings);
                if (Array.isArray(b.glossary)) {
                    proj.glossary = b.glossary.slice(0, 2000).map((g) => ({
                        en: String(g.en || '').trim().slice(0, 80), th: String(g.th || '').trim().slice(0, 80),
                        type: String(g.type || 'other').slice(0, 12), note: String(g.note || '').slice(0, 120), auto: Boolean(g.auto), fromChapter: g.fromChapter || null,
                    })).filter((g) => g.en && g.th);
                }
                await saveProject(proj);
                return sendJson(res, 200, { project: publicProject(proj, { full: true }) }), true;
            }
            if (M === 'DELETE') {
                for (const j of queue) if (j.pid === proj.id && ['queued', 'running'].includes(j.status)) cancelJob(j.id);
                projects.delete(proj.id);
                await fsp.rm(pdir(proj.id), { recursive: true, force: true });
                return sendJson(res, 200, { ok: true }), true;
            }
        }
        if (M === 'POST' && rest[0] === 'import') {
            const ex = await extractFromBody(await readJsonBody(req, MAX_IMPORT_BODY));
            const added = await addChapters(proj, ex.chapters);
            await saveProject(proj);
            return sendJson(res, 200, { added: added.length, errors: ex.errors, project: publicProject(proj, { full: true }) }), true;
        }
        if (rest[0] === 'cover') {
            if (M === 'POST') {
                const b = await readJsonBody(req, 20 * 1024 * 1024);
                const img = decodePng(b.dataUrl);
                if (!img) throw httpError(400, 'ภาพปกไม่ถูกต้อง (PNG/JPEG ≤ 15MB)');
                const file = b.chapterId
                    ? (getChapter(proj, b.chapterId), path.join(pdir(proj.id), 'cover', `${b.chapterId}.png`))
                    : path.join(pdir(proj.id), 'cover', 'main.png');
                await fsp.mkdir(path.dirname(file), { recursive: true });
                await fsp.writeFile(file, img.buf, { mode: 0o600 });
                if (b.baseDataUrl) {
                    const base = decodePng(b.baseDataUrl);
                    if (base) await fsp.writeFile(path.join(pdir(proj.id), 'cover', 'background.png'), base.buf, { mode: 0o600 });
                }
                if (!b.chapterId) { proj.coverFile = file; await saveProject(proj); }
                return sendJson(res, 200, { ok: true }), true;
            }
            if (M === 'GET') {
                const which = url.searchParams.get('kind') === 'background' ? 'background.png' : 'main.png';
                await streamFile(req, res, path.join(pdir(proj.id), 'cover', which));
                return true;
            }
        }
        if (M === 'POST' && rest[0] === 'batch') {
            const b = await readJsonBody(req);
            const kind = String(b.kind || '');
            if (!KINDS[kind]) throw httpError(400, 'kind ไม่ถูกต้อง');
            const ids = Array.isArray(b.chapterIds) && b.chapterIds.length ? new Set(b.chapterIds) : null;
            const from = Number(b.from) || 0;
            const to = Number(b.to) || Infinity;
            const translating = new Set(queue.filter((j) => j.kind === 'translate' && ACTIVE(j)).map((j) => j.cid));
            const eligible = proj.chapters.filter((c) => (!ids || ids.has(c.id)) && c.idx >= from && c.idx <= to
                && (kind === 'translate' || !translating.has(c.id)) && (
                kind === 'translate' ? (b.force || !c.thChars)
                    : kind === 'voice' ? (c.approved && (b.force || !c.audio || c.audio.thHash !== c.thHash))
                        : kind === 'video' ? (c.audio && (b.force || !c.video))
                            : (c.video && !c.youtube)));
            if (kind === 'upload' && eligible.length && !OK_LICENSES.includes(proj.license) && !b.ackLicense) {
                throw httpError(409, 'ยังไม่ได้ยืนยันสิทธิ์เผยแพร่ของเรื่องนี้');
            }
            const jobs = eligible.sort((a, c2) => a.idx - c2.idx).map((c) => enqueue(proj.id, c.id, kind, { ackLicense: Boolean(b.ackLicense), privacy: PRIVACY.has(b.privacy) ? b.privacy : undefined, fresh: Boolean(b.force) }));
            return sendJson(res, 202, { queued: jobs.length, jobs: jobs.map(publicJob) }), true;
        }
        if (M === 'POST' && rest[0] === 'replace') {
            // แก้ชื่อตัวละคร/ศัพท์ในคำแปลที่มีอยู่ทุกตอน โดยไม่ต้องแปลใหม่ (เช่นเปลี่ยนชื่อในอภิธานศัพท์)
            const b = await readJsonBody(req);
            const from = String(b.from || '').trim();
            const to = String(b.to == null ? '' : b.to).trim();
            if (from.length < 2 || from.length > 120 || to.length > 120) throw httpError(400, 'คำที่จะแทนต้องยาว 2–120 ตัวอักษร');
            if (from === to) throw httpError(400, 'คำเดิมกับคำใหม่เหมือนกัน');
            const busy = new Set(queue.filter((j) => j.pid === proj.id && j.kind === 'translate' && ACTIVE(j)).map((j) => j.cid));
            const ids = Array.isArray(b.chapterIds) && b.chapterIds.length ? new Set(b.chapterIds) : null;
            let chapters = 0;
            let hits = 0;
            for (const c of proj.chapters) {
                if (!c.thChars || busy.has(c.id) || (ids && !ids.has(c.id))) continue;
                const file = chFile(proj.id, c.id, 'th');
                const th = await readText(file);
                const n = th.split(from).length - 1;
                if (!n) continue;
                if (b.dryRun) { chapters++; hits += n; continue; }
                const out = th.split(from).join(to);
                await writeText(file, out);
                Object.assign(c, { thChars: out.trim().length, thHash: sha(out), editedAt: nowIso() });
                if (c.titleTh) c.titleTh = c.titleTh.split(from).join(to);
                chapters++;
                hits += n;
            }
            if (!b.dryRun && chapters) await saveProject(proj);
            return sendJson(res, 200, { chapters, hits, dryRun: Boolean(b.dryRun), project: b.dryRun ? undefined : publicProject(proj, { full: true }) }), true;
        }
        if (rest[0] === 'chapters' && ID_RE.test(rest[1] || '')) {
            const c = getChapter(proj, rest[1]);
            const act = rest[2] || '';
            if (M === 'GET' && !act) {
                return sendJson(res, 200, {
                    chapter: publicChapter(c),
                    src: await readText(chFile(proj.id, c.id, 'src')),
                    th: await readText(chFile(proj.id, c.id, 'th')),
                }), true;
            }
            if (M === 'PATCH' && !act) {
                const b = await readJsonBody(req, 4 * 1024 * 1024);
                if (b.title !== undefined) c.title = String(b.title).slice(0, 160);
                if (b.titleTh !== undefined) c.titleTh = String(b.titleTh).slice(0, 160);
                if (b.src !== undefined) { const t = String(b.src); await writeText(chFile(proj.id, c.id, 'src'), t); c.srcChars = t.length; }
                if (b.th !== undefined) {
                    const t = String(b.th).replace(/\r/g, '');
                    await writeText(chFile(proj.id, c.id, 'th'), t);
                    c.thChars = t.trim().length;
                    c.thHash = sha(t);
                    if (!c.translatedAt) c.translatedAt = nowIso();
                    c.editedAt = nowIso();
                }
                if (b.approved !== undefined) {
                    if (b.approved && !c.thChars) throw httpError(400, 'ยังไม่มีคำแปลให้อนุมัติ');
                    c.approved = Boolean(b.approved);
                    c.approvedAt = c.approved ? nowIso() : null;
                }
                c.error = null;
                await saveProject(proj);
                if (c.approved && b.approved && proj.settings.autoVoice && (!c.audio || c.audio.thHash !== c.thHash)) {
                    try { enqueue(proj.id, c.id, 'voice'); } catch (_) { /* กำลังแปลใหม่อยู่ — ไม่ต้องทำเสียง */ }
                }
                return sendJson(res, 200, { chapter: publicChapter(c) }), true;
            }
            if (M === 'DELETE' && !act) {
                for (const j of queue) if (j.cid === c.id && ['queued', 'running'].includes(j.status)) cancelJob(j.id);
                proj.chapters = proj.chapters.filter((x) => x.id !== c.id);
                for (const f of [chFile(proj.id, c.id, 'src'), chFile(proj.id, c.id, 'th'), c.audio && c.audio.file, c.video && c.video.file]) if (f) fsp.unlink(f).catch(() => {});
                await saveProject(proj);
                return sendJson(res, 200, { ok: true }), true;
            }
            if (M === 'POST' && KINDS[act]) {
                const b = await readJsonBody(req);
                if (act === 'upload' && !OK_LICENSES.includes(proj.license) && !b.ackLicense) throw httpError(409, 'ยังไม่ได้ยืนยันสิทธิ์เผยแพร่ของเรื่องนี้');
                if (act === 'voice' && !c.approved) throw httpError(400, 'อนุมัติคำแปลก่อนทำเสียง');
                const job = enqueue(proj.id, c.id, act, { voice: b.voice, ackLicense: Boolean(b.ackLicense), privacy: PRIVACY.has(b.privacy) ? b.privacy : undefined, fresh: Boolean(b.fresh) });
                return sendJson(res, 202, { job: publicJob(job) }), true;
            }
            if (M === 'GET' && (act === 'audio' || act === 'video')) {
                const f = c[act] && c[act].file;
                if (!f) throw httpError(404, 'ยังไม่มีไฟล์');
                const name = `${proj.titleTh || proj.title} ตอนที่ ${c.idx}${path.extname(f)}`.replace(/[\\/:*?"<>|]/g, '_');
                await streamFile(req, res, f, { download: url.searchParams.get('download') === '1', name });
                return true;
            }
            if (M === 'GET' && act === 'text') {
                const th = await readText(chFile(proj.id, c.id, 'th'));
                res.writeHead(200, {
                    'Content-Type': 'text/plain; charset=utf-8',
                    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${proj.titleTh || proj.title} ตอนที่ ${c.idx}.txt`)}`,
                });
                res.end(`${c.titleTh || c.title}\n\n${th}`);
                return true;
            }
        }
        sendJson(res, 404, { error: 'not found' });
    } catch (e) {
        const status = e.status && e.status >= 400 && e.status < 600 ? e.status : /too large/i.test(e.message) ? 413 : /Invalid JSON/i.test(e.message) ? 400 : 500;
        if (!res.headersSent) sendJson(res, status, { error: status === 413 ? 'ไฟล์/ข้อความใหญ่เกินไป' : e.message });
    }
    return true;
}

function init() {
    fs.mkdirSync(PROJECTS_DIR, { recursive: true, mode: 0o700 });
    fs.mkdirSync(VOICE_TEST_DIR, { recursive: true });
    fs.mkdirSync(TMP_DIR, { recursive: true });
    for (const d of fs.readdirSync(PROJECTS_DIR)) {
        const p = loadJson(path.join(PROJECTS_DIR, d, 'project.json'), null);
        if (p && p.id) { p.settings = sanitizeSettings(p.settings || {}); projects.set(p.id, p); }
    }
    queue = loadJson(QUEUE_FILE, []);
    let resumed = 0;
    for (const j of queue) {
        if (j.status !== 'running') continue;
        if (j.kind === 'upload') {
            // อัปค้างตอนรีสตาร์ท: YouTube อาจรับคลิปไปแล้ว → ห้ามอัปซ้ำอัตโนมัติ (จะได้คลิปซ้ำ 2 อัน)
            j.status = 'error'; j.msg = 'ผิดพลาด'; j.endedAt = nowIso();
            j.error = 'อัปโหลดถูกขัดจังหวะเพราะระบบรีสตาร์ท — เช็ค YouTube Studio ก่อนว่าคลิปขึ้นไปแล้วหรือยัง แล้วค่อยกดอัปใหม่';
            const p = projects.get(j.pid);
            const c = p && p.chapters.find((x) => x.id === j.cid);
            if (c) { c.error = `อัปโหลด YouTube: ${j.error}`; saveProject(p); }
            continue;
        }
        j.status = 'queued'; j.msg = 'ทำต่อหลังรีสตาร์ท'; resumed++;
    }
    batchStats.started = queue.filter((j) => j.status === 'queued').length;
    if (queue.some((j) => j.status === 'queued')) setTimeout(pump, 5000);
    if (resumed) saveQueue();
    // ไฟล์ทดลองเสียง / ไฟล์ชั่วคราวเก่าเกิน 14 วัน → ลบ
    const cutoff = Date.now() - 14 * 86400000;
    for (const d of [VOICE_TEST_DIR, TMP_DIR]) {
        for (const f of fs.readdirSync(d)) {
            const fp = path.join(d, f);
            try { if (fs.statSync(fp).mtimeMs < cutoff) fs.rmSync(fp, { recursive: true, force: true }); } catch (_) {}
        }
    }
    if (resumed) console.log(`[novel] resumed ${resumed} job(s) after restart`);
}

init();

module.exports = {
    handleRequest,
    _test: { splitLongChapters, isPrivateIp, assertPublicUrl, retryJob, splitSegments, splitScenes, sanitizeSettings, fillTemplate, spokenClean, parseJsonLoose, translatePrompt, voiceCatalog, extractFromBody, createProject, enqueue, projects, queue: () => queue },
};
