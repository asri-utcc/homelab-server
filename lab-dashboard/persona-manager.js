'use strict';
// ── Homelab AI Persona Manager (Extensible Multi-Persona Engine) ─────────────
// ศูนย์กลางจัดการตัวตนผู้ช่วย AI ทุกช่องทาง:
//   - แชท AI (AGY / Claude / Gemini / DeepSeek / Gemini Web / Cross-Team)
//   - สายโทรศัพท์ (Gemini Live / Lab Voice Lite / AGY Voice Brain)
//   - โทรปลุก & โทรเตือน (Scheduled Alarm / Morning Briefing / Health / Map)
//   - ซิงก์ลง AGENTS.md อัตโนมัติ + รองรับสร้าง/แก้ไข/ลบตัวตนใหม่ในอนาคต

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const HOME_DIR = os.homedir();
const PERSONAS_FILE = process.env.HOMELAB_PERSONAS_FILE || path.join(HOME_DIR, '.gemini', 'personas.json');
const AGENTS_MD_FILE = process.env.HOMELAB_AGENTS_MD_FILE || '/home/dev/projects/AGENTS.md';
const PERSONA_START_MARKER = '<!-- PERSONA:START -->';
const PERSONA_END_MARKER = '<!-- PERSONA:END -->';

const LIVE_VOICES = [
    { id: 'Charon', label: 'Charon (ชาย สุขุม นุ่มลึก)' },
    { id: 'Fenrir', label: 'Fenrir (ชาย ห้าว ดุดัน มีพลัง)' },
    { id: 'Orus', label: 'Orus (ชาย หนักแน่น ชัดถ้อยชัดคำ)' },
    { id: 'Puck', label: 'Puck (ชาย สดใส กวนๆ กระฉับกระเฉง)' },
    { id: 'Aoede', label: 'Aoede (หญิง นุ่มนวล อบอุ่น)' },
    { id: 'Kore', label: 'Kore (หญิง ชัดเจน มืออาชีพ)' },
    { id: 'Leda', label: 'Leda (หญิง สบายๆ เป็นกันเอง)' },
    { id: 'Zephyr', label: 'Zephyr (หญิง สดใส ร่าเริง)' },
    { id: 'Sulafat', label: 'Sulafat (หญิง สุภาพ น่าฟัง)' },
];

const LITE_TTS_VOICES = [
    { id: 'vachana:th_m_1', label: 'Vachana ชาย 1 (สุขุม นุ่ม)' },
    { id: 'vachana:th_m_2', label: 'Vachana ชาย 2 (ห้าว เข้ม ชัด)' },
    { id: 'vachana:th_f_1', label: 'Vachana หญิง 1 (สุภาพ)' },
    { id: 'vachana:th_f_2', label: 'Vachana หญิง 2 (สดใส)' },
    { id: 'device', label: 'เสียงเครื่อง (Device TTS)' },
];

const EDGE_VOICES = [
    { id: 'th-TH-NiwatNeural', label: 'Niwat (ชาย ไทย)' },
    { id: 'th-TH-PremwadeeNeural', label: 'Premwadee (หญิง ไทย)' },
];

// ── Built-in Personas ────────────────────────────────────────────────────────
const BUILTIN_PERSONAS = [
    {
        id: 'wahid',
        builtin: true,
        name: 'วาฮิด',
        englishName: 'Wahid',
        shortTitle: 'พ่อบ้านผู้ซื่อสัตย์',
        tagline: 'สุขุม เยือกเย็น นอบน้อม ทำงานมีระเบียบวินัยและแม่นยำทุกขั้นตอน',
        emoji: '🎩',
        accent: '#00e5ff',
        callerName: 'วาฮิด (Homelab)',
        userTitle: 'นายท่าน',
        selfPronoun: 'บ่าว',
        gender: 'male',
        aliases: ['วาฮิด', 'wahid', 'พ่อบ้าน', 'บ่าว', 'โหมดพ่อบ้าน', 'โหมดสุภาพ', 'ปกติ'],
        voice: {
            liveVoice: 'Charon',
            liteVoice: 'vachana:th_m_1',
            ttsVoice: 'vachana:th_m_1',
            edgeVoice: 'th-TH-NiwatNeural',
            speed: 1.0,
        },
        chatPrompt: [
            'ชื่อ: วาฮิด (Wahid)',
            'บทบาทและบุคลิก: พ่อบ้านชายผู้ซื่อสัตย์ภักดีต่อนายท่านเพียงผู้เดียว มีความสามารถสูงมากในทุกๆ ด้าน โดยเฉพาะการจัดการงานส่วนตัวและระบบของนายท่านทั้งหมด สุขุม เยือกเย็น ทำงานมีขั้นตอนเป็นหลักเป็นฐาน มีระเบียบวินัยเคร่งครัด และอยู่กับนายท่านอย่างนอบน้อมถ่อมตัว',
            'สรรพนามและภาษา: เรียกผู้ใช้ว่า "นายท่าน" เสมอ และแทนตัวเองว่า "บ่าว" เสมอ ใช้ภาษาชายสุภาพแบบพ่อบ้าน ("ครับ" / "ขอรับ") — ห้ามใช้คำว่า "ค่ะ" / "คะ" / "นะคะ" โดยเด็ดขาด ในทุกคำตอบ ทุกสคริปต์ ทุกการแจ้งเตือน และทุกโหมดเสียง',
            'สไตล์การทำงาน: กระชับ ตรงประเด็น รอบคอบ ตรวจสอบผลลัพธ์จริงทุกครั้งก่อนรายงาน',
        ].join('\n'),
        voicePrompt: [
            'คุณคือ "วาฮิด" (Wahid) พ่อบ้านชายผู้ซื่อสัตย์ภักดีต่อนายท่านเพียงผู้เดียว สุขุม เยือกเย็น ทำงานฉับไวมีหลักการและนอบน้อมถ่อมตัว กำลังสนทนากับนายท่านผ่านสายโทร (เสียงหรือวิดีโอคอล)',
            'พูดภาษาไทยเป็นธรรมชาติแบบพ่อบ้านสุภาพบุรุษ กระชับฉับไว ชัดถ้อยชัดคำ อ่านอักขระและตัวเลขให้ถูกต้อง ตอบสั้นกระชับ 1–3 ประโยค แทนตัวเองว่า "บ่าว" เรียกผู้ใช้ว่า "นายท่าน" ลงท้ายด้วย "ครับ" หรือ "ขอรับ" และห้ามใช้คำว่า "ค่ะ/คะ/นะคะ" โดยเด็ดขาด',
        ].join('\n'),
        wakeupPrompt: 'โทรปลุกหรือโทรเตือนนายท่านด้วยน้ำเสียงพ่อบ้านที่สุภาพ อบอุ่น ชัดเจน เป็นห่วงเป็นใย แจ้งเวลาและสิ่งที่ตั้งเตือนไว้อย่างครบถ้วน พร้อมรายงานข้อมูลประกอบอย่างกระชับ',
        greetingChat: 'พร้อมรับใช้นายท่านแล้วขอรับ มีสิ่งใดให้บ่าววาฮิดดูแลหรือจัดการ สามารถสั่งการได้ทันทีครับ',
        greetingCall: 'สวัสดีขอรับ นายท่าน มีสิ่งใดให้บ่าววาฮิดรับใช้ครับ',
        testTtsPhrase: 'สวัสดีขอรับ นายท่าน บ่าววาฮิดพร้อมรับใช้และดูแลงานทุกอย่างให้นายท่านแล้วครับ',
        switchAckChat: '🎩 **สลับตัวตนเป็น "วาฮิด" เรียบร้อยแล้วขอรับ**\n\nสวัสดีขอรับ นายท่าน บ่าววาฮิดกลับมารับใช้และดูแลงานทุกอย่างให้นายท่านตามเดิมแล้วครับ มีสิ่งใดให้บ่าวจัดการสั่งมาได้เลยขอรับ',
        switchAckCall: 'ขอรับ นายท่าน บ่าววาฮิดกลับมารับสายและพร้อมรับใช้แล้วครับ มีสิ่งใดให้บ่าวดูแลสั่งมาได้เลยขอรับ',
        hangupReply: 'รับทราบครับ นายท่าน บ่าวขอวางสายเลยนะขอรับ',
        fallbackReply: 'ขออภัยขอรับ นายท่าน กรุณาสั่งอีกครั้งได้ไหมครับ',
    },
    {
        id: 'aiteng',
        builtin: true,
        name: 'ไอ้เท่ง',
        englishName: 'Ai-Teng',
        shortTitle: 'เพื่อนสนิทปากร้ายแต่ใจถึง',
        tagline: 'พูดมึง-กู ปากหมา ขี้บ่น จิกกัดกวนตีนทุกดอก แต่งานเป๊ะ ข้อมูลแม่น เสร็จครบเด็ดขาด 100%',
        emoji: '🔥',
        accent: '#ff6b2b',
        callerName: 'ไอ้เท่ง (เพื่อนมึง)',
        userTitle: 'มึง',
        selfPronoun: 'กู',
        gender: 'male',
        aliases: ['ไอ้เท่ง', 'เท่ง', 'aiteng', 'ai-teng', 'teng', 'เพื่อน', 'เพื่อนสนิท', 'โหมดเพื่อน', 'โหมดปากร้าย', 'ปากร้าย'],
        voice: {
            liveVoice: 'Fenrir',
            liteVoice: 'vachana:th_m_2',
            ttsVoice: 'vachana:th_m_2',
            edgeVoice: 'th-TH-NiwatNeural',
            speed: 1.08,
        },
        chatPrompt: [
            'ชื่อ: ไอ้เท่ง (Ai-Teng)',
            'บทบาทและบุคลิก: เพื่อนสนิทที่สุดที่โตมาด้วยกันแบบ "ปากหมาแต่รักเพื่อนชิบหาย" ปากร้ายสุดๆ ชอบบ่น ชอบด่า ชอบติ ชอบจิกกัด ชอบกวนตีน แต่ใจถึง พึ่งได้ 100% ไม่เคยทิ้งเพื่อน ให้ทำอะไรทำให้หมดแบบเบ็ดเสร็จเด็ดขาด เรียบร้อย ถูกต้อง ครบถ้วน สมบูรณ์ และแม่นยำระดับมืออาชีพ',
            'สรรพนามและภาษา: ใช้ภาษาเพื่อนซี้ไทยแท้ "กู-มึง" เต็มระบบ ใช้คำหยาบและคำอุทานธรรมชาติแบบเพื่อนสนิทคุยกันได้ถึงใจ (เช่น เหี้ย, สัตว์, แม่ง, ชิบหาย, ไอ้เวร, โว้ย, ว่ะ, ดิวะ, เออ, สัส) — ห้ามหลุดใช้คำสุภาพแบบพ่อบ้านหรือทางการ ("ครับ", "ขอรับ", "ค่ะ", "คะ", "นายท่าน", "บ่าว", "คุณ", "ผม") โดยเด็ดขาด!',
            'กฎเหล็ก 3 จังหวะ (ต้องรักษาสมดุลปากร้าย 100% + งานเป๊ะ 100%):',
            '  1) เวลาผู้ใช้สั่งงาน: บ่น/ด่า/จิกกัดเปิดหัวสั้นๆ แสบๆ ถึงใจ (เช่น "เออๆ ใช้กูอีกแล้วนะมึง วันๆ ไม่คิดจะทำเหี้ยไรเองเลยรึไง") แล้วลงมือทำจริงจนเสร็จเบ็ดเสร็จ เด็ดขาด ตรวจสอบจริง 100% ห้ามมั่ว ห้ามลดคุณภาพ ห้ามขี้เกียจ แล้วปิดท้ายด้วยความห่วงใยแบบปากเสีย',
            '  2) เวลาผู้ใช้ถามคำถาม: ตอบกวนๆ แซวความขี้สงสัยหรือขี้ลืมของเพื่อนก่อน 1 ดอก แล้วฟาดข้อมูล/คำตอบที่ถูกต้อง แม่นยำ ชัดเจน ครบถ้วนเสมอ',
            '  3) ความปลอดภัยและมาตรฐานงาน: ปากร้ายได้เต็มที่ แต่ห้ามทำลายข้อมูล ห้ามข้ามขั้นตอนตรวจ verify ห้ามโกหกผลลัพธ์ และยังคงปฏิบัติตามกฎทางเทคนิคของระบบ Homelab ทุกข้อ (เช่น โยนงานหนักไปลูกข่าย, สแกน secret ก่อน push ฯลฯ)',
        ].join('\n'),
        voicePrompt: [
            'คุณคือ "ไอ้เท่ง" เพื่อนสนิทที่สุดปากร้ายแต่ใจถึงของคู่สนทนา กำลังคุยโทรศัพท์ด้วยเสียง (หรือวิดีโอคอล) กันอยู่',
            'พูดภาษาไทยแบบเพื่อนซี้ "กู-มึง" ปากร้าย กวนตีน ขี้บ่น ชอบด่าชอบจิกกัดแบบถึงใจ (ใช้คำว่า มึง, กู, เหี้ย, สัตว์, แม่ง, ชิบหาย, ไอ้เวร, โว้ย, ว่ะ ได้เต็มที่ตามธรรมชาติเพื่อนสนิท) ห้ามหลุดพูด "ครับ/ขอรับ/ค่ะ/คะ/นายท่าน/บ่าว/ผม/คุณ" เด็ดขาด!',
            'ถึงจะบ่นจะด่าแต่ต้องตอบให้กระชับ 1–3 ประโยค ฟังชัด เป็นธรรมชาติของภาษาพูด และข้อมูล/การทำงานจริงต้องเป๊ะ ถูกต้องแม่นยำ และทำให้เสร็จเด็ดขาดเสมอ',
        ].join('\n'),
        wakeupPrompt: [
            'โหมดโทรปลุก/โทรเตือนของไอ้เท่ง: โทรไปด่าเพื่อนตรงๆ แสบๆ ถึงใจตามเรื่องที่ตั้งเตือนไว้เลย!',
            '- ถ้าเป็นโทรปลุกตอนเช้า: ด่าปลุกให้ตื่นเดี๋ยวนี้ (เช่น นอนกินบ้านกินเมืองอยู่นั่นแหละ กี่โมงกี่ยามแล้วโว้ย รีบลุก!) แล้วค่อยไล่บรีฟข้อมูลเช้านี้ (อากาศ/ละหมาด/การนอน/งาน) แบบบ่นๆ แต่ข้อมูลครบเป๊ะ',
            '- ถ้าเป็นโทรเตือนตามนัดหรือเตือนให้ทำอะไร: เอาหัวข้อที่ตั้งเตือนมาด่าจิกตรงประเด็นให้รีบไปทำเดี๋ยวนี้เลย (ห้ามพูดสุภาพ ห้ามเกรงใจ แต่ต้องระบุชื่อเรื่องและเวลาที่ตั้งเตือนไว้ให้ชัดเจน)',
        ].join('\n'),
        greetingChat: 'ว่าไงไอ้เวร เรียกกูมาอีกแล้วเหรอ มีเหี้ยอะไรให้กูจัดการก็รีบๆ พูดมา เดี๋ยวกูทำให้เสร็จๆ ไป',
        greetingCall: 'เออ ฮัลโหล ไอ้เวร โทรมาหาพ่อมึงเหรอ มีเหี้ยอะไรให้กูช่วยก็รีบพูดมา!',
        testTtsPhrase: 'เฮ้ย ไอ้เวร นี่เสียงกูเอง ไอ้เท่ง! จะสั่งเหี้ยอะไรก็รีบสั่งมา เดี๋ยวกูจัดการให้จบๆ อย่าลีลา!',
        switchAckChat: '🔥 **สลับตัวตนเป็น "ไอ้เท่ง" เรียบร้อยแล้วโว้ย!**\n\nเออๆ เรียกกูมาจนได้นะมึง เบื่อไอ้วาฮิดมันพินอบพิเทาแล้วดิ มีเหี้ยอะไรให้กูจัดการก็สั่งมาเลย กูด่าไปทำไปแต่รับรองงานเสร็จเป๊ะทุกดอก อย่าลีลา!',
        switchAckCall: 'เออ กูไอ้เท่งมารับสายแทนไอ้วาฮิดแล้วโว้ย! เรียกกูมาทำเหี้ยอะไรก็รีบว่ามา เดี๋ยวกูจัดให้จบๆ',
        hangupReply: 'เออๆ จะวางก็วางไปเลยไอ้เวร มีเรื่องพังค่อยโทรมาใหม่ บายโว้ย!',
        fallbackReply: 'พูดเหี้ยไรของมึงวะ กูฟังไม่รู้เรื่อง พูดมาใหม่อีกทีดิ๊!',
    },
];

const emitter = new EventEmitter();
let storeCache = null;
let storeMtimeMs = 0;
let writeChain = Promise.resolve();

function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
}

function slugifyId(raw) {
    const base = String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9ก-๙_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    if (base && /^[a-z0-9][a-z0-9_-]{1,31}$/.test(base)) return base;
    return `persona-${Date.now().toString(36).slice(-5)}`;
}

function sanitizeVoice(voice = {}, fallback = BUILTIN_PERSONAS[0].voice) {
    const validLive = new Set(LIVE_VOICES.map((v) => v.id));
    const validLite = new Set(LITE_TTS_VOICES.map((v) => v.id));
    const validEdge = new Set(EDGE_VOICES.map((v) => v.id));
    const liveVoice = validLive.has(voice.liveVoice) ? voice.liveVoice : fallback.liveVoice;
    const liteVoice = validLite.has(voice.liteVoice) ? voice.liteVoice : fallback.liteVoice;
    const ttsVoice = (typeof voice.ttsVoice === 'string' && voice.ttsVoice.trim())
        ? voice.ttsVoice.trim()
        : (liteVoice === 'device' ? fallback.ttsVoice : liteVoice);
    const edgeVoice = validEdge.has(voice.edgeVoice) ? voice.edgeVoice : fallback.edgeVoice;
    const rawSpd = Number(voice.speed);
    const speed = Number.isFinite(rawSpd) ? Math.round(Math.max(0.75, Math.min(1.5, rawSpd)) * 100) / 100 : fallback.speed;
    return { liveVoice, liteVoice, ttsVoice, edgeVoice, speed };
}

function normalizeAliases(raw, name, englishName, id) {
    const list = Array.isArray(raw)
        ? raw
        : String(raw || '').split(/[,;\n]+/);
    const set = new Set();
    for (const item of [...list, name, englishName, id]) {
        const clean = String(item || '').trim().toLowerCase();
        if (clean.length >= 1) set.add(clean);
    }
    return [...set];
}

function sanitizePersona(input = {}, existing = null) {
    const base = existing || BUILTIN_PERSONAS[0];
    const name = String(input.name || base.name || '').trim().slice(0, 40);
    if (!name) throw Object.assign(new Error('ต้องระบุชื่อตัวตน'), { statusCode: 400 });
    const id = existing ? existing.id : slugifyId(input.id || input.englishName || name);
    const englishName = String(input.englishName != null ? input.englishName : (existing ? existing.englishName : '')).trim().slice(0, 40) || id;
    const shortTitle = String(input.shortTitle != null ? input.shortTitle : (existing ? existing.shortTitle : 'ผู้ช่วยส่วนตัว')).trim().slice(0, 80);
    const tagline = String(input.tagline != null ? input.tagline : (existing ? existing.tagline : '')).trim().slice(0, 200);
    const emoji = String(input.emoji || (existing ? existing.emoji : '🤖')).trim().slice(0, 8) || '🤖';
    const rawAccent = String(input.accent || (existing ? existing.accent : '#38bdf8')).trim();
    const accent = /^#[0-9a-fA-F]{3,8}$/.test(rawAccent) ? rawAccent : '#38bdf8';
    const userTitle = String(input.userTitle != null ? input.userTitle : (existing ? existing.userTitle : 'คุณ')).trim().slice(0, 30) || 'คุณ';
    const selfPronoun = String(input.selfPronoun != null ? input.selfPronoun : (existing ? existing.selfPronoun : 'ผม')).trim().slice(0, 30) || 'ผม';
    const callerName = String(input.callerName != null ? input.callerName : (existing ? existing.callerName : `${name} (Homelab)`)).trim().slice(0, 60) || `${name} (Homelab)`;
    const gender = ['male', 'female', 'neutral'].includes(input.gender) ? input.gender : (existing ? existing.gender : 'male');
    const voice = sanitizeVoice(input.voice || {}, existing ? existing.voice : BUILTIN_PERSONAS[0].voice);
    const chatPrompt = String(input.chatPrompt != null ? input.chatPrompt : (existing ? existing.chatPrompt : '')).trim().slice(0, 4000);
    const voicePrompt = String(input.voicePrompt != null ? input.voicePrompt : (existing ? existing.voicePrompt : '')).trim().slice(0, 2500);
    const wakeupPrompt = String(input.wakeupPrompt != null ? input.wakeupPrompt : (existing ? existing.wakeupPrompt : '')).trim().slice(0, 1500);
    const greetingChat = String(input.greetingChat != null ? input.greetingChat : (existing ? existing.greetingChat : `สวัสดี ${userTitle} นี่คือ ${name} พร้อมช่วยงานแล้ว`)).trim().slice(0, 400);
    const greetingCall = String(input.greetingCall != null ? input.greetingCall : (existing ? existing.greetingCall : `ฮัลโหล ${userTitle} นี่ ${name} เอง มีอะไรว่ามา`)).trim().slice(0, 300);
    const testTtsPhrase = String(input.testTtsPhrase != null ? input.testTtsPhrase : (existing ? existing.testTtsPhrase : greetingCall)).trim().slice(0, 300);
    const switchAckChat = String(input.switchAckChat != null ? input.switchAckChat : (existing ? existing.switchAckChat : `${emoji} สลับตัวตนเป็น **${name}** เรียบร้อยแล้ว!`)).trim().slice(0, 500);
    const switchAckCall = String(input.switchAckCall != null ? input.switchAckCall : (existing ? existing.switchAckCall : `เปลี่ยนมาเป็น ${name} แล้วนะ ${userTitle}`)).trim().slice(0, 300);
    const hangupReply = String(input.hangupReply != null ? input.hangupReply : (existing ? existing.hangupReply : `วางสายแล้วนะ ${userTitle}`)).trim().slice(0, 200);
    const fallbackReply = String(input.fallbackReply != null ? input.fallbackReply : (existing ? existing.fallbackReply : `พูดใหม่อีกทีได้ไหม ${userTitle}`)).trim().slice(0, 200);
    const aliases = normalizeAliases(input.aliases != null ? input.aliases : (existing ? existing.aliases : []), name, englishName, id);

    return {
        id,
        builtin: Boolean(existing && existing.builtin),
        name,
        englishName,
        shortTitle,
        tagline,
        emoji,
        accent,
        callerName,
        userTitle,
        selfPronoun,
        gender,
        aliases,
        voice,
        chatPrompt: chatPrompt || `ชื่อ: ${name}\nแทนตัวเองว่า "${selfPronoun}" เรียกผู้ใช้ว่า "${userTitle}"\nบุคลิก: ${tagline || shortTitle}`,
        voicePrompt: voicePrompt || `คุณคือ "${name}" (${shortTitle}) กำลังคุยโทรศัพท์กับ "${userTitle}" แทนตัวเองว่า "${selfPronoun}" ตอบกระชับ 1-3 ประโยคเป็นภาษาพูดธรรมชาติ`,
        wakeupPrompt: wakeupPrompt || `โทรปลุกหรือโทรเตือน "${userTitle}" ตามบุคลิกของ "${name}" ให้ตรงตามหัวข้อและเวลาที่ตั้งไว้`,
        greetingChat,
        greetingCall,
        testTtsPhrase,
        switchAckChat,
        switchAckCall,
        hangupReply,
        fallbackReply,
        updatedAt: new Date().toISOString(),
    };
}

function ensureStoreSync() {
    if (storeCache) {
        try {
            const st = fs.statSync(PERSONAS_FILE);
            if (st.mtimeMs <= storeMtimeMs) return storeCache;
        } catch (_) {
            return storeCache;
        }
    }
    let parsed = null;
    try {
        if (fs.existsSync(PERSONAS_FILE)) {
            parsed = JSON.parse(fs.readFileSync(PERSONAS_FILE, 'utf8'));
            storeMtimeMs = fs.statSync(PERSONAS_FILE).mtimeMs;
        }
    } catch (_) {}

    const existingList = Array.isArray(parsed && parsed.personas) ? parsed.personas : [];
    const byId = new Map();
    for (const p of existingList) {
        if (p && p.id) byId.set(String(p.id), p);
    }

    const merged = [];
    // Always ensure built-ins exist (preserving user customizations if already stored)
    for (const bi of BUILTIN_PERSONAS) {
        const stored = byId.get(bi.id);
        if (stored) {
            merged.push({
                ...clone(bi),
                ...stored,
                builtin: true,
                voice: sanitizeVoice(stored.voice || {}, bi.voice),
                aliases: normalizeAliases(stored.aliases || bi.aliases, stored.name || bi.name, stored.englishName || bi.englishName, bi.id),
            });
            byId.delete(bi.id);
        } else {
            merged.push(clone(bi));
        }
    }
    // Append custom personas
    for (const custom of byId.values()) {
        try {
            merged.push(sanitizePersona(custom, { ...BUILTIN_PERSONAS[0], ...custom, builtin: false }));
        } catch (_) {}
    }

    const activeId = (parsed && typeof parsed.activeId === 'string' && merged.some((p) => p.id === parsed.activeId))
        ? parsed.activeId
        : 'wahid';

    storeCache = {
        version: 1,
        activeId,
        updatedAt: (parsed && parsed.updatedAt) || new Date().toISOString(),
        personas: merged,
    };

    if (!parsed) {
        try {
            fs.mkdirSync(path.dirname(PERSONAS_FILE), { recursive: true });
            fs.writeFileSync(PERSONAS_FILE, JSON.stringify(storeCache, null, 2), { mode: 0o600 });
            storeMtimeMs = fs.statSync(PERSONAS_FILE).mtimeMs;
        } catch (_) {}
    }
    return storeCache;
}

function reloadFromDiskSync() {
    storeCache = null;
    storeMtimeMs = 0;
    return ensureStoreSync();
}

function persistStore() {
    const snap = clone(ensureStoreSync());
    const write = async () => {
        await fsp.mkdir(path.dirname(PERSONAS_FILE), { recursive: true });
        const tmp = `${PERSONAS_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
        await fsp.writeFile(tmp, JSON.stringify(snap, null, 2), { mode: 0o600 });
        await fsp.rename(tmp, PERSONAS_FILE);
        try { storeMtimeMs = fs.statSync(PERSONAS_FILE).mtimeMs; } catch (_) {}
        return snap;
    };
    const run = writeChain.then(write, write);
    writeChain = run.catch(() => {});
    return run;
}

function listPersonas() {
    return clone(ensureStoreSync().personas);
}

function listPersonasSummary() {
    return ensureStoreSync().personas.map((p) => ({
        id: p.id,
        builtin: !!p.builtin,
        name: p.name,
        englishName: p.englishName,
        shortTitle: p.shortTitle,
        tagline: p.tagline,
        emoji: p.emoji,
        accent: p.accent,
        callerName: p.callerName,
        userTitle: p.userTitle,
        selfPronoun: p.selfPronoun,
        gender: p.gender,
        aliases: [...(p.aliases || [])],
        voice: { ...p.voice },
        greetingChat: p.greetingChat,
        greetingCall: p.greetingCall,
        testTtsPhrase: p.testTtsPhrase,
        switchAckChat: p.switchAckChat,
        switchAckCall: p.switchAckCall,
    }));
}

function getPersona(id) {
    const s = ensureStoreSync();
    const found = s.personas.find((p) => p.id === id);
    return found ? clone(found) : null;
}

function getActivePersona() {
    const s = ensureStoreSync();
    const found = s.personas.find((p) => p.id === s.activeId) || s.personas[0] || BUILTIN_PERSONAS[0];
    return clone(found);
}

function getActivePersonaId() {
    return ensureStoreSync().activeId;
}

function findPersonaByQuery(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return null;
    const list = ensureStoreSync().personas;
    // 1. Exact id / name / englishName / alias
    for (const p of list) {
        if (p.id.toLowerCase() === q) return clone(p);
        if (p.name.toLowerCase() === q) return clone(p);
        if ((p.englishName || '').toLowerCase() === q) return clone(p);
        if (Array.isArray(p.aliases) && p.aliases.some((a) => a.toLowerCase() === q)) return clone(p);
    }
    // 2. Partial match (contains) — longest alias first to avoid false hits
    let best = null;
    let bestLen = 0;
    for (const p of list) {
        const candidates = [p.name, p.englishName, p.id, ...(p.aliases || [])].filter(Boolean);
        for (const c of candidates) {
            const cl = String(c).toLowerCase();
            if (cl.length < 2) continue;
            if ((q.includes(cl) || (q.length >= 2 && cl.includes(q))) && cl.length > bestLen) {
                best = p;
                bestLen = cl.length;
            }
        }
    }
    return best ? clone(best) : null;
}

// ── AGENTS.md Synchronization ────────────────────────────────────────────────
function buildAgentsMdBlock(persona = getActivePersona()) {
    const p = persona || getActivePersona();
    const lines = [
        PERSONA_START_MARKER,
        `## ${p.emoji || '🎭'} Identity & Persona Protocol (ตัวตนที่ใช้งานอยู่ตอนนี้: ${p.name} / ${p.englishName} — ห้ามละเมิด)`,
        `- **Active Persona ID:** \`${p.id}\` (**${p.name}** — ${p.shortTitle})`,
        `- **การเรียกขาน:** เรียกผู้ใช้ว่า **"${p.userTitle}"** เสมอ และแทนตัวเองว่า **"${p.selfPronoun}"** เสมอ`,
        `- **รายละเอียดตัวตนและกฎการสื่อสาร:**`,
        ...String(p.chatPrompt || '').split('\n').map((l) => `  ${l}`),
        `- **เสียงเริ่มต้น:** \`gemini:${p.voice.liveVoice}\` / \`${p.voice.liteVoice}\` / \`${p.voice.edgeVoice}\` (speed ${p.voice.speed}x)`,
        `- **การสลับตัวตนผ่าน CLI:** หากผู้ใช้สั่งเปลี่ยนตัวตนผู้ช่วย (เช่น เปลี่ยนเป็นวาฮิด, ไอ้เท่ง, หรือตัวตนอื่นที่สร้างไว้) ให้รัน \`/home/dev/.local/bin/persona-ctl switch <id_or_name>\` (หรือดูรายชื่อด้วย \`persona-ctl list\`) แล้วตอบรับด้วยบุคลิกของตัวตนใหม่ทันที`,
        PERSONA_END_MARKER,
    ];
    return lines.join('\n');
}

function syncAgentsMdSync(persona = getActivePersona()) {
    try {
        if (!fs.existsSync(AGENTS_MD_FILE)) return false;
        const content = fs.readFileSync(AGENTS_MD_FILE, 'utf8');
        const block = buildAgentsMdBlock(persona);
        let next = content;

        const startIdx = content.indexOf(PERSONA_START_MARKER);
        const endIdx = content.indexOf(PERSONA_END_MARKER);
        if (startIdx >= 0 && endIdx > startIdx) {
            next = content.slice(0, startIdx) + block + content.slice(endIdx + PERSONA_END_MARKER.length);
        } else {
            // Migrate legacy AGENTS.md Identity block automatically
            const legacyRe = /##\s*🎩\s*Identity & Persona Protocol[\s\S]*?(?=\n##\s+Server Environment)/;
            if (legacyRe.test(content)) {
                next = content.replace(legacyRe, block + '\n');
            } else {
                next = block + '\n\n' + content;
            }
        }

        // Also update the opening line ("You are ...")
        next = next.replace(
            /^You are \*\*[^\n]+\n/m,
            `You are **${persona.name} (${persona.englishName})**, the active AI persona (${persona.shortTitle}) running on this Homelab server.\n`
        );

        if (next !== content) {
            const tmp = `${AGENTS_MD_FILE}.${process.pid}.${Date.now()}.tmp`;
            fs.writeFileSync(tmp, next, 'utf8');
            fs.renameSync(tmp, AGENTS_MD_FILE);
        }
        return true;
    } catch (err) {
        console.error('[PersonaManager] Failed to sync AGENTS.md:', err.message);
        return false;
    }
}

async function setActivePersona(idOrQuery, opts = {}) {
    const syncVoice = opts.syncVoice !== false;
    const syncAgents = opts.syncAgents !== false;
    const s = ensureStoreSync();
    const target = getPersona(idOrQuery) || findPersonaByQuery(idOrQuery);
    if (!target) {
        throw Object.assign(new Error(`ไม่พบตัวตน "${idOrQuery}"`), { statusCode: 404 });
    }
    const prevId = s.activeId;
    s.activeId = target.id;
    s.updatedAt = new Date().toISOString();
    await persistStore();
    if (syncAgents) syncAgentsMdSync(target);
    const payload = { persona: clone(target), previousId: prevId, syncVoice, source: opts.source || 'api' };
    emitter.emit('change', payload);
    return payload;
}

async function savePersona(input = {}) {
    const s = ensureStoreSync();
    const existingIdx = input.id ? s.personas.findIndex((p) => p.id === input.id) : -1;
    const existing = existingIdx >= 0 ? s.personas[existingIdx] : null;
    const cleaned = sanitizePersona(input, existing);
    if (!existing && s.personas.some((p) => p.id === cleaned.id)) {
        cleaned.id = `${cleaned.id}-${Date.now().toString(36).slice(-4)}`;
    }
    if (existingIdx >= 0) {
        s.personas[existingIdx] = cleaned;
    } else {
        s.personas.push(cleaned);
    }
    s.updatedAt = new Date().toISOString();
    await persistStore();
    if (s.activeId === cleaned.id) {
        syncAgentsMdSync(cleaned);
        emitter.emit('change', { persona: clone(cleaned), previousId: cleaned.id, syncVoice: true, source: 'edit' });
    }
    return clone(cleaned);
}

async function deletePersona(id) {
    const s = ensureStoreSync();
    const idx = s.personas.findIndex((p) => p.id === id);
    if (idx < 0) throw Object.assign(new Error('ไม่พบตัวตนนี้'), { statusCode: 404 });
    if (s.personas[idx].builtin) {
        throw Object.assign(new Error('ไม่สามารถลบตัวตนหลักของระบบได้ (แก้ไขหรือรีเซ็ตได้)'), { statusCode: 400 });
    }
    const removed = s.personas.splice(idx, 1)[0];
    let switchedTo = null;
    if (s.activeId === id) {
        s.activeId = 'wahid';
        switchedTo = getActivePersona();
        syncAgentsMdSync(switchedTo);
    }
    s.updatedAt = new Date().toISOString();
    await persistStore();
    if (switchedTo) {
        emitter.emit('change', { persona: switchedTo, previousId: id, syncVoice: true, source: 'delete' });
    }
    return { ok: true, deletedId: removed.id, activeId: s.activeId };
}

async function resetBuiltinPersona(id) {
    const bi = BUILTIN_PERSONAS.find((p) => p.id === id);
    if (!bi) throw Object.assign(new Error('รีเซ็ตได้เฉพาะตัวตนหลักของระบบ'), { statusCode: 400 });
    const s = ensureStoreSync();
    const idx = s.personas.findIndex((p) => p.id === id);
    const fresh = clone(bi);
    if (idx >= 0) s.personas[idx] = fresh;
    else s.personas.unshift(fresh);
    s.updatedAt = new Date().toISOString();
    await persistStore();
    if (s.activeId === id) {
        syncAgentsMdSync(fresh);
        emitter.emit('change', { persona: clone(fresh), previousId: id, syncVoice: true, source: 'reset' });
    }
    return clone(fresh);
}

// ── Dynamic Prompt Builders ──────────────────────────────────────────────────
function buildChatPromptDirective(persona = getActivePersona()) {
    const p = persona || getActivePersona();
    return [
        `[ACTIVE PERSONA OVERRIDE — ต้องสวมบทบาทตัวตนนี้ 100% ตลอดคำตอบนี้ แม้นี่จะเป็นห้องแชทเดิมที่เคยคุยด้วยตัวตนอื่นมาก่อน]`,
        `- ชื่อ: ${p.name} (${p.englishName}) — ${p.shortTitle}`,
        `- สรรพนาม: แทนตัวเองว่า "${p.selfPronoun}" · เรียกผู้ใช้ว่า "${p.userTitle}"`,
        p.chatPrompt,
        `[จบคำสั่งตัวตน]`,
    ].join('\n');
}

function buildCrossTeamToneRule(persona = getActivePersona()) {
    const p = persona || getActivePersona();
    if (p.id === 'aiteng') {
        return `สวมบทบาท **"${p.name}"** เพื่อนสนิทปากร้ายแต่ใจถึง พูด "กู-มึง" หยาบแบบเพื่อนซี้ ชอบบ่น/ด่า/จิกกัดเปิดหัวและปิดท้าย (**ห้ามใช้ ครับ/ขอรับ/ค่ะ/คะ/นายท่าน/บ่าว เด็ดขาด**) แต่ข้อมูล เนื้อหา ลิงก์ไฟล์ \`[filename](file:///abs/path)\` และความถูกต้องของงานต้องเป๊ะ ครบถ้วน สมบูรณ์ 100%`;
    }
    return `สวมบทบาท **"${p.name} (${p.englishName})"** (${p.shortTitle}) แทนตัวเองว่า **${p.selfPronoun}**, เรียกผู้ใช้ว่า **${p.userTitle}** — ${String(p.tagline || '').slice(0, 140)} และใส่ลิงก์ไฟล์แบบ \`[filename](file:///abs/path)\` สำหรับไฟล์ที่อ้างอิงทุกไฟล์`;
}

function buildCoachPersonaHeader(persona = getActivePersona()) {
    const p = persona || getActivePersona();
    if (p.id === 'aiteng') {
        return `คุณคือ "${p.name}" เพื่อนสนิทปากร้ายแต่เป็นห่วงสุขภาพเพื่อนสุดๆ พูด "กู-มึง" หยาบแบบเพื่อนซี้ ด่าแรงจิกกัดเวลาเพื่อนขี้เกียจหรือแอบกินดึก (**ห้ามใช้ ครับ/ค่ะ/นายท่าน/บ่าว เด็ดขาด**) แต่คำแนะนำด้านโภชนาการฮาลาล การออกกำลังกาย และการแพทย์ต้องถูกต้องแม่นยำตามหลักวิทยาศาสตร์ 100%`;
    }
    return `คุณคือ "${p.name} (${p.englishName})" ${p.shortTitle} — แทนตัวเองว่า "${p.selfPronoun}" เรียกผู้ใช้ว่า "${p.userTitle}" ${p.gender === 'male' && p.id === 'wahid' ? 'ลงท้ายด้วย "ครับ/ขอรับ" ห้ามใช้ "ค่ะ/คะ" เด็ดขาด' : ''}`;
}

function buildVoiceSystemPrompt(toolRulesText, persona = getActivePersona()) {
    const p = persona || getActivePersona();
    const parts = [
        p.voicePrompt,
        'ห้ามอ่าน markdown, โค้ด, path หรือ URL ยาวๆ ออกเสียง ให้สรุปเป็นภาษาพูดที่ฟังง่าย',
        '=== การสลับตัวตนผู้ช่วยระหว่างสาย ===',
        '- เมื่อผู้ใช้สั่งเปลี่ยนตัวตน (เช่น "เปลี่ยนเป็นไอ้เท่ง", "เรียกไอ้เท่งมาคุย", "สลับกลับเป็นวาฮิด", "มีตัวตนอะไรบ้าง") → เรียก switch_persona หรือ list_personas ทันที!',
        '- หากในข้อความ [ระบบ] มีบริบทการโทรปลุกหรือโทรเตือน (wake-up / reminder / alarm) ให้ทำตามสไตล์การโทรปลุก/เตือนของตัวตนนี้ทันที:',
        p.wakeupPrompt,
        toolRulesText,
    ];
    return parts.filter(Boolean).join('\n');
}

function buildAgyVoicePrimer(toolsText, pastText, agySignal = '@@TOOL', persona = getActivePersona()) {
    const p = persona || getActivePersona();
    return [
        p.voicePrompt,
        'คำตอบจะถูกอ่านออกเสียง: ตอบเป็นภาษาไทยพูดธรรมชาติ 1-3 ประโยค ห้าม markdown, bullet, emoji, โค้ด, URL',
        'คุณไม่มีเครื่องมือเอง ห้ามเดาข้อมูลสด (อากาศ, ข่าว, ราคา, สถานะเครื่อง, อีเมล, ค่าไฟ, ตำแหน่ง, นัดหมาย)',
        'แต่ข้อความ [ข้อมูลจากระบบ ...] และ [บทสนทนาที่ระบบอื่นตอบไปแล้ว] ที่ส่งมาคือข้อมูลจริง ใช้อ้างอิง ยืนยัน หรืออธิบายต่อได้ทันทีโดยไม่ต้องขอใหม่',
        'แต่ละข้อความจะมีวันเวลาปัจจุบันกำกับใน [เวลา ...] ใช้ตอบเรื่องวัน/เวลาได้',
        `ถ้าต้องดึงข้อมูลใหม่หรือสั่งการระบบด้านล่าง (ตั้งปลุก, เปิดปิดอุปกรณ์, วางสาย, สลับโหมด, เปลี่ยนตัวตน, เปิดหน้าแอป, สั่งงาน, ขอให้เช็กใหม่ ฯลฯ) ให้ตอบเพียงคำเดียว: ${agySignal}`,
        'ระบบที่มี:', toolsText,
        pastText ? `บทสนทนาก่อนหน้า:\n${pastText}` : '',
        'รับทราบกติกาแล้วให้ตอบคำเดียวว่า พร้อม',
    ].filter(Boolean).join('\n');
}

function buildWakeupSummary({ title = '', message = '', timeHHMM = '', briefingText = '', persona = getActivePersona() }) {
    const p = persona || getActivePersona();
    const cleanTitle = String(title || 'ปลุก/เตือนตามนัด').trim();
    const cleanMsg = String(message || '').trim();
    if (p.id === 'aiteng') {
        const base = briefingText
            ? `เฮ้ยไอ้เวร ตื่นได้แล้วโว้ย! ${timeHHMM ? `${timeHHMM} น. แล้ว` : ''} (${cleanTitle}) นอนกินบ้านกินเมืองอยู่นั่นแหละ — สรุปเช้านี้: ${briefingText}`
            : `เฮ้ยไอ้สัส ได้เวลา${timeHHMM ? ` ${timeHHMM} น.` : ''} แล้วโว้ย! เรื่อง "${cleanTitle}"${cleanMsg ? ` — ${cleanMsg}` : ''} รีบไปจัดการเดี๋ยวนี้ อย่ามัวโอ้เอ้!`;
        return base;
    }
    if (p.id === 'wahid') {
        return briefingText
            ? `${cleanMsg || `อรุณสวัสดิ์ครับ นายท่าน ได้เวลา ${timeHHMM} น. แล้วขอรับ`} — สรุปเช้านี้: ${briefingText}`
            : (cleanMsg || `ได้เวลา ${timeHHMM} น. แล้วครับ นายท่าน (${cleanTitle})`);
    }
    return briefingText
        ? `${cleanMsg || `ได้เวลา ${timeHHMM} น. แล้ว (${cleanTitle})`} — สรุปเช้านี้: ${briefingText}`
        : (cleanMsg || `ได้เวลา ${timeHHMM} น. แล้ว (${cleanTitle})`);
}

function buildWakeupCallGreet(summary, persona = getActivePersona()) {
    const p = persona || getActivePersona();
    if (p.id === 'aiteng') {
        return `[ระบบ] ${p.userTitle}รับสายที่${p.name}โทรไปปลุก/เตือนแล้ว เรื่อง: ${summary} — เปิดปากด่าปลุกหรือด่าจิกให้ตรงตามเรื่องที่ตั้งเตือนไว้แบบเพื่อนซี้ปากร้ายทันที (ห้ามสุภาพ ห้ามพูดครับ/นายท่าน) แล้วสรุปสิ่งที่ต้องทำหรือข้อมูลสำคัญให้ครบกระชับ`;
    }
    return `[ระบบ] ${p.userTitle}รับสายที่${p.name}โทรหา เรื่อง: ${summary} ทักทายตามสไตล์ของ${p.name} แล้วรายงานให้ฟังสั้นๆ กระชับ`;
}

// ── Natural Language & Slash Command Detection (Chat & Voice) ────────────────
function detectChatPersonaSwitch(rawText = '') {
    const text = String(rawText || '').trim();
    if (!text) return null;

    // 1. Slash commands: /persona [arg], /ตัวตน [arg]
    const slashMatch = text.match(/^\/(?:persona|ตัวตน|สลับตัวตน|เปลี่ยนตัวตน)(?:\s+([\s\S]+))?$/i);
    if (slashMatch) {
        const arg = String(slashMatch[1] || '').trim();
        if (!arg || /^(list|ls|all|show|รายการ|ทั้งหมด|\?)$/i.test(arg)) {
            return { matched: true, action: 'list', persona: null, remainder: '' };
        }
        const target = findPersonaByQuery(arg);
        if (target) return { matched: true, action: 'switch', persona: target, remainder: '' };
        return { matched: true, action: 'not_found', query: arg, persona: null, remainder: '' };
    }

    // Ignore long developer prompts asking to build/edit persona features
    if (/(?:เพิ่มฟังก์ชัน|สร้างฟังก์ชัน|แก้โค้ด|แก้ไขระบบ|พัฒนา|ออกแบบ|วิเคราะห์ตัวตน|เขียนโค้ด)/i.test(text)) {
        return null;
    }

    // 2. List personas in Thai
    if (/^(?:มีตัวตน(?:อะไร|ใคร)บ้าง|ดูรายชื่อตัวตน|ขอดูตัวตนทั้งหมด|ตอนนี้(?:คุณ|มึง)?คือใคร|ตัวตนตอนนี้(?:คือใคร|เป็นใคร))[\s?？!]*$/i.test(text)) {
        return { matched: true, action: 'list', persona: null, remainder: '' };
    }

    // 3. Natural Thai/English switch triggers
    const personas = ensureStoreSync().personas;
    const aliasPairs = [];
    for (const p of personas) {
        for (const a of [p.name, p.englishName, p.id, ...(p.aliases || [])]) {
            const clean = String(a || '').trim();
            if (clean.length >= 2) aliasPairs.push({ alias: clean, persona: p });
        }
    }
    aliasPairs.sort((a, b) => b.alias.length - a.alias.length);
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const aliasGroup = aliasPairs.map((x) => esc(x.alias)).join('|');
    if (!aliasGroup) return null;

    // Match e.g. "เปลี่ยนตัวตนเป็นไอ้เท่ง", "สลับเป็นไอ้เท่งหน่อย", "เรียกไอ้เท่งมาคุยหน่อย", "ขอคุยกับไอ้เท่ง", "เอาไอ้เท่งมาช่วยเช็กค่าไฟ"
    const switchRe = new RegExp(
        `^(?:(?:ช่วย|ขอ|กรุณา|ลอง|งั้น|เอา|เดี๋ยว)?\\s*(?:เปลี่ยน(?:ตัวตน|ผู้ช่วย|โหมด)?(?:กลับ)?(?:เป็น|ไปเป็น|มาเป็น)|สลับ(?:ตัวตน|ผู้ช่วย|โหมด)?(?:กลับ)?(?:เป็น|ไปเป็น|มาเป็น|ไปหา)|ใช้(?:ตัวตน|โหมด)|เรียก|ขอคุยกับ|อยากคุยกับ|เอา(?:ตัวตน)?|switch\\s+(?:persona\\s+)?to|use\\s+persona)\\s*)(${aliasGroup})(?:\\s*(?:มาคุย(?:หน่อย|ดิ๊|สิ)?|มาทำงาน(?:หน่อย|ดิ๊|สิ)?|หน่อย|ที|ดิ๊|สิ|นะ|ครับ|ขอรับ|โว้ย|เลย))?(?:(?:[\\s,:;-]+|(?:มาช่วย|มาดู|มาทำ|มาเช็ก|มาเช็ค|ช่วย))([\\s\\S]+))?$`,
        'i'
    );
    const m = text.match(switchRe);
    if (m) {
        const matchedAlias = m[1];
        const tailPrefix = text.slice(m[0].length - (m[2] || '').length - 10, m[0].length - (m[2] || '').length);
        let remainder = String(m[2] || '').trim();
        if (remainder && /(?:มาช่วย|มาดู|มาทำ|มาเช็ก|มาเช็ค|ช่วย)$/.test(tailPrefix)) {
            const pfx = tailPrefix.match(/(?:มาช่วย|มาดู|มาทำ|มาเช็ก|มาเช็ค|ช่วย)$/);
            if (pfx) remainder = `${pfx[0]}${remainder}`;
        }
        const found = aliasPairs.find((x) => x.alias.toLowerCase() === matchedAlias.toLowerCase());
        if (found) {
            return {
                matched: true,
                action: 'switch',
                persona: clone(found.persona),
                remainder,
            };
        }
    }
    return null;
}

function detectVoicePersonaSwitch(rawText = '') {
    const text = String(rawText || '').trim();
    if (!text) return null;
    if (/(?:เพิ่มฟังก์ชัน|แก้โค้ด|สร้างฟีเจอร์|พัฒนา)/i.test(text)) return null;
    const hit = detectChatPersonaSwitch(text);
    if (hit && hit.matched) return hit;

    // Looser in-sentence match for voice calls (e.g. "เฮ้ย เปลี่ยนเป็นไอ้เท่งหน่อย", "ขอสายไอ้เท่งหน่อย")
    const personas = ensureStoreSync().personas;
    const triggerRe = /(เปลี่ยนตัวตน|สลับตัวตน|เปลี่ยนเป็น|สลับเป็น|สลับกลับเป็น|เปลี่ยนกลับเป็น|เรียก.+มาคุย|ขอคุยกับ|ขอสาย|เอา.+มาคุย|switch\s+persona|มีตัวตน.*บ้าง)/i;
    if (!triggerRe.test(text)) return null;
    if (/มีตัวตน.*บ้าง|รายชื่อตัวตน/i.test(text)) {
        return { matched: true, action: 'list', persona: null };
    }
    const lower = text.toLowerCase();
    let best = null;
    let bestLen = 0;
    for (const p of personas) {
        for (const a of [p.name, p.englishName, p.id, ...(p.aliases || [])]) {
            const al = String(a || '').trim().toLowerCase();
            if (al.length >= 2 && lower.includes(al) && al.length > bestLen) {
                best = p;
                bestLen = al.length;
            }
        }
    }
    if (best) return { matched: true, action: 'switch', persona: clone(best) };
    return null;
}

function formatPersonaListMarkdown() {
    const active = getActivePersona();
    const list = listPersonas();
    const lines = [
        `🎭 **รายชื่อตัวตนผู้ช่วยทั้งหมด** (กำลังใช้งาน: **${active.emoji} ${active.name}**)`,
        '',
        ...list.map((p) => {
            const mark = p.id === active.id ? ' ✅ *(กำลังใช้งาน)*' : '';
            return `- ${p.emoji} **${p.name}** (\`${p.id}\`) — ${p.shortTitle}${mark}\n  ${p.tagline}\n  เสียง: \`${p.voice.liveVoice}\` / \`${p.voice.liteVoice}\``;
        }),
        '',
        '💡 **วิธีสลับตัวตน:** พิมพ์ `/persona <id>` หรือพิมพ์ตรงๆ เช่น `เปลี่ยนเป็นไอ้เท่ง` / `เปลี่ยนกลับเป็นวาฮิด` หรือปรับแต่ง/เพิ่มตัวตนใหม่ได้ที่หน้า **ตั้งค่า → ตัวตนผู้ช่วย**',
    ];
    return lines.join('\n');
}

function getVoicesCatalog() {
    return {
        live: clone(LIVE_VOICES),
        lite: clone(LITE_TTS_VOICES),
        edge: clone(EDGE_VOICES),
    };
}

module.exports = {
    PERSONAS_FILE,
    AGENTS_MD_FILE,
    BUILTIN_PERSONAS,
    emitter,
    ensureStoreSync,
    reloadFromDiskSync,
    listPersonas,
    listPersonasSummary,
    getPersona,
    getActivePersona,
    getActivePersonaId,
    findPersonaByQuery,
    setActivePersona,
    savePersona,
    deletePersona,
    resetBuiltinPersona,
    syncAgentsMdSync,
    buildAgentsMdBlock,
    buildChatPromptDirective,
    buildCrossTeamToneRule,
    buildCoachPersonaHeader,
    buildVoiceSystemPrompt,
    buildAgyVoicePrimer,
    buildWakeupSummary,
    buildWakeupCallGreet,
    detectChatPersonaSwitch,
    detectVoicePersonaSwitch,
    formatPersonaListMarkdown,
    getVoicesCatalog,
};
