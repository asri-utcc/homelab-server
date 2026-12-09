'use strict';

/**
 * flow-factory-manager.js
 * -----------------------------------------------------------------------------
 * Standalone Backend Orchestration for Google Flow Video Factory (/flow-factory).
 * Completely isolated from Remotion Video Factory (/video-studio).
 *
 * Responsibilities:
 *  - Character Vault (10 built-in modern urban characters + custom CRUD + 0-credit
 *    Nano Banana 3 Face & Full-Body Turnaround Sheet generator with face-lock)
 *  - Product Vault (upload, 0-credit Nano Banana studio cleanup, TikTok/Shopee cart links)
 *  - Flow Video Composer & Credit-Guarded Pipeline:
 *      credits check -> mandatory --dry-run preflight -> confirmed --max-credits generate
 *      -> step-by-step Extend (+5s / +10s) -> Worker-offloaded Thai VO + Subtitles + CTA
 *  - Hybrid Commerce Publish Ports (TikTok Shop, Shopee Video, Facebook Reels,
 *    YouTube Shorts, Telegram, Custom Webhook/API)
 *
 * Safety Guarantees:
 *  - Pure Node.js built-ins only
 *  - Strict ID validation & path-traversal protection
 *  - Pure argument-array execFile/spawn (zero shell interpolation)
 *  - Sequential Google Flow lock (maxConcurrent = 1)
 *  - Zero secrets returned by any public API
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { execFile } = require('child_process');

const OUT_ROOT = '/home/dev/.gemini/outputs/flow-factory';
const CHARS_DIR = path.join(OUT_ROOT, 'characters');
const PRODS_DIR = path.join(OUT_ROOT, 'products');
const PROJS_DIR = path.join(OUT_ROOT, 'projects');

const CHARS_JSON = path.join(OUT_ROOT, 'characters.json');
const PRODS_JSON = path.join(OUT_ROOT, 'products.json');
const PROJS_JSON = path.join(OUT_ROOT, 'projects.json');
const PORTS_JSON = path.join(OUT_ROOT, 'publish_ports.json');
const CREDITS_JSON = path.join(OUT_ROOT, 'credits_cache.json');

const GOOGLE_FLOW_BIN = '/home/dev/.local/bin/google-flow';
const LAB_BROWSER_BIN = '/home/dev/.local/bin/lab-browser';
const MOTION_STUDIO_BIN = '/home/dev/.local/bin/motion-studio';
const AGENT_CTL_BIN = '/home/dev/.local/bin/agent-ctl';
const SEND_TELEGRAM_SCRIPT = '/home/dev/.local/share/motion-studio/scripts/send_telegram_video.py';

const DASHBOARD_ORIGIN = process.env.DASHBOARD_PUBLIC_ORIGIN || 'https://homelab.tail285279.ts.net';
const ID_RE = /^[a-z0-9][a-z0-9_-]{3,48}$/;

const MIME_MAP = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
};

let activeJob = null;

// -----------------------------------------------------------------------------
// 10 Built-in Modern Urban Characters (Diverse, Polished, Commercial-Ready)
// -----------------------------------------------------------------------------
const BUILTIN_CHARACTERS = [
    {
        id: 'char-kid-girl-mimi',
        name: 'น้องมีมี่ (Mimi)',
        category: 'kid',
        categoryLabel: 'เด็กหญิง',
        ethnicity: 'Thai-Asian (3D Stylized)',
        ageRange: '7–8 ปี (3D Stylized)',
        styleTag: '3D Pixar Urban Kid',
        recommendedFor: 'ของเล่น, ขนม, ของใช้เด็ก, ครอบครัว, อุปกรณ์การเรียน',
        safetyNote: 'ใช้สไตล์ 3D Stylized เพื่อให้เจนวิดีโอบน Google Flow ผ่านปลอดภัยไม่ติด Child-Safety Filter',
        identityPrompt: 'Adorable 3D stylized Pixar-quality animated urban Thai girl around 7 years old named Mimi, big bright expressive dark-brown eyes, neat bob haircut with soft wispy bangs and a small pastel coral hair clip, warm cheerful smile, wearing a crisp white short-sleeve cotton t-shirt under a clean light-blue denim overall dress and white minimalist sneakers.',
        faceStylePrefix: '3D Pixar-style animated character turnaround reference sheet',
        bodyStylePrefix: '3D Pixar-style animated full-body character turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-kid-boy-leo',
        name: 'น้องลีโอ (Leo)',
        category: 'kid',
        categoryLabel: 'เด็กชาย',
        ethnicity: 'Modern Asian-Mixed (3D Stylized)',
        ageRange: '8–9 ปี (3D Stylized)',
        styleTag: '3D Pixar Urban Kid',
        recommendedFor: 'แกดเจ็ตเด็ก, ของเล่นเสริมพัฒนาการ, กีฬา, เครื่องดื่ม',
        safetyNote: 'ใช้สไตล์ 3D Stylized เพื่อให้เจนวิดีโอบน Google Flow ผ่านปลอดภัยไม่ติด Child-Safety Filter',
        identityPrompt: 'Charming 3D stylized Pixar-quality animated modern urban boy around 8 years old named Leo, neat tousled dark-brown hair, bright curious eyes, energetic friendly smile, wearing a clean mint-sage zip-up urban hoodie over a white tee, charcoal jogger shorts, and sleek white-and-navy sneakers.',
        faceStylePrefix: '3D Pixar-style animated character turnaround reference sheet',
        bodyStylePrefix: '3D Pixar-style animated full-body character turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-thai-woman-pleng',
        name: 'พี่เพลง (Pleng)',
        category: 'adult',
        categoryLabel: 'ผู้ใหญ่หญิง (ไทย)',
        ethnicity: 'Thai (Bangkok Urban)',
        ageRange: '27 ปี',
        styleTag: 'Smart Clean Presenter',
        recommendedFor: 'ของใช้ในบ้าน, บิวตี้, สกินแคร์, อาหาร, ไลฟ์สไตล์คอนโด',
        safetyNote: 'สมจริงระดับพรีเซนเตอร์โฆษณา ใช้งานได้ทุกหมวด',
        identityPrompt: 'Photorealistic modern urban Thai woman in her late 20s (27 years old) named Pleng, polished Bangkok lifestyle presenter look, clear glowing skin, natural light makeup, shoulder-length silky dark-brown hair softly layered, warm confident smile, wearing a tailored cream linen button-down shirt tucked into high-waisted taupe tailored trousers, subtle gold stud earrings, clean white leather loafers.',
        faceStylePrefix: 'Photorealistic commercial actor turnaround reference sheet',
        bodyStylePrefix: 'Photorealistic commercial actor full-body turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-thai-man-tann',
        name: 'พี่แทน (Tann)',
        category: 'adult',
        categoryLabel: 'ผู้ใหญ่ชาย (ไทย)',
        ethnicity: 'Thai (Bangkok Urban)',
        ageRange: '30 ปี',
        styleTag: 'Smart Casual Reviewer',
        recommendedFor: 'แกดเจ็ต, อุปกรณ์บ้าน, รถยนต์, กาแฟ, สุขภาพผู้ชาย',
        safetyNote: 'ลุคคนเมืองสมาร์ทแคชชวล น่าเชื่อถือ',
        identityPrompt: 'Photorealistic modern urban Thai man around 30 years old named Tann, sharp clean Bangkok tech-and-lifestyle creator look, neatly styled dark-brown comma-parted short hair, clean-shaven jawline, approachable confident smile, wearing an olive-sand minimalist overshirt over a crisp white crew-neck t-shirt, slim dark charcoal chinos, silver minimalist wristwatch, and clean white leather sneakers.',
        faceStylePrefix: 'Photorealistic commercial actor turnaround reference sheet',
        bodyStylePrefix: 'Photorealistic commercial actor full-body turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-cn-woman-lin',
        name: 'คุณหลิน (Lin)',
        category: 'adult',
        categoryLabel: 'ผู้ใหญ่หญิง (จีน/เอเชีย)',
        ethnicity: 'Chinese / East Asian',
        ageRange: '26 ปี',
        styleTag: 'Chic Minimalist Shanghai/Seoul',
        recommendedFor: 'สกินแคร์พรีเมียม, แฟชั่น, เครื่องสำอาง, ของแต่งบ้านมินิมอล',
        safetyNote: 'ลุคพรีเมียมมินิมอล ชิคสะอาดตา',
        identityPrompt: 'Photorealistic chic modern East Asian Chinese woman around 26 years old named Lin, refined Shanghai-Seoul urban fashion look, porcelain luminous skin, sleek straight jet-black hair past shoulders, poised friendly expression, wearing an ivory cropped knit cardigan over a minimalist silk camisole, tailored light-gray wide-leg trousers, delicate pearl pendant necklace, and beige pointed flats.',
        faceStylePrefix: 'Photorealistic commercial model turnaround reference sheet',
        bodyStylePrefix: 'Photorealistic commercial model full-body turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-intl-man-alex',
        name: 'คุณอเล็กซ์ (Alex)',
        category: 'adult',
        categoryLabel: 'ผู้ใหญ่ชาย (ต่างชาติ)',
        ethnicity: 'European / Western',
        ageRange: '32 ปี',
        styleTag: 'Modern International',
        recommendedFor: 'ฟิตเนส, เทคโนโลยี, สินค้านำเข้า, เครื่องชงกาแฟ, ไลฟ์สไตล์',
        safetyNote: 'ลุคอินเตอร์ เฟรนด์ลี่ โมเดิร์น',
        identityPrompt: 'Photorealistic modern European man around 32 years old named Alex, polished international urban lifestyle look, neatly trimmed short light-brown hair, very light well-groomed stubble, warm blue-gray eyes, genuine friendly smile, wearing a navy tailored cotton zip-jacket over a heather-gray premium t-shirt, dark indigo slim jeans, and clean suede desert sneakers.',
        faceStylePrefix: 'Photorealistic commercial actor turnaround reference sheet',
        bodyStylePrefix: 'Photorealistic commercial actor full-body turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-senior-woman-meilin',
        name: 'คุณแม่เหมยหลิน (Mei-Lin)',
        category: 'senior',
        categoryLabel: 'ผู้สูงอายุหญิง (ไทย-จีน)',
        ethnicity: 'Thai-Chinese Urban Senior',
        ageRange: '62 ปี',
        styleTag: 'Graceful Urban Matriarch',
        recommendedFor: 'อาหารเสริม, สุขภาพ, ของใช้ในครัว, ผลิตภัณฑ์ดูแลผู้ใหญ่',
        safetyNote: 'ลุคคุณแม่คนเมืองภูมิฐาน อบอุ่น สง่างาม',
        identityPrompt: 'Photorealistic graceful modern urban Thai-Chinese woman around 62 years old named Mei-Lin, elegant youthful senior look, neatly styled short silver-streaked dark-brown layered hair, soft radiant skin with warm laugh lines, gentle trustworthy smile, wearing a refined dusty-rose cashmere cardigan over a cream silk blouse, pearl stud earrings, tailored navy ankle trousers, and comfortable cream leather loafers.',
        faceStylePrefix: 'Photorealistic commercial actor turnaround reference sheet',
        bodyStylePrefix: 'Photorealistic commercial actor full-body turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-senior-man-richard',
        name: 'คุณลุงริชาร์ด (Richard)',
        category: 'senior',
        categoryLabel: 'ผู้สูงอายุชาย (ต่างชาติ)',
        ethnicity: 'Western / Mixed Urban Senior',
        ageRange: '65 ปี',
        styleTag: 'Distinguished Gentleman',
        recommendedFor: 'สุขภาพพรีเมียม, เก้าอี้นวด, กาแฟ, อุปกรณ์บ้านระดับไฮเอนด์',
        safetyNote: 'ลุคสุภาพบุรุษคนเมืองสุขุม น่าเชื่อถือ',
        identityPrompt: 'Photorealistic distinguished modern urban gentleman around 65 years old named Richard, neatly groomed salt-and-pepper hair, well-trimmed short silver beard, thin minimalist titanium eyeglasses, warm authoritative smile, wearing a crisp sky-blue Oxford shirt with neatly rolled sleeves, stone-beige tailored chinos, brown leather belt and watch, and polished cognac leather loafers.',
        faceStylePrefix: 'Photorealistic commercial actor turnaround reference sheet',
        bodyStylePrefix: 'Photorealistic commercial actor full-body turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-mascot-mochi',
        name: 'น้องโมจิ (Mochi)',
        category: 'cartoon',
        categoryLabel: 'การ์ตูน 3D มาสคอต',
        ethnicity: 'Designer Toy 3D Mascot',
        ageRange: 'Mascot',
        styleTag: 'Pop Mart / 3D Vinyl Toy',
        recommendedFor: 'คลิปไวรัลปัดตะกร้าทุกหมวด, โปรโมชันแฟลชเซลล์, ขนม, ของน่ารัก',
        safetyNote: 'คาแรกเตอร์ 3D มาสคอตโดดเด่นสะดุดตาในฟีด TikTok/Shopee',
        identityPrompt: 'Ultra-cute 3D designer vinyl toy mascot character named Mochi in Pop Mart / Pixar blind-box style, chubby round pastel-cream marshmallow-like body with tiny rounded arms and legs, big glossy dark-brown kawaii eyes, rosy peach cheeks, wearing sleek mint-green mini wireless headphones around its head and a tiny coral-orange urban café apron with a small front pocket, smooth matte-vinyl subsurface scattering texture.',
        faceStylePrefix: '3D designer toy mascot turnaround reference sheet',
        bodyStylePrefix: '3D designer toy mascot full-body turnaround reference sheet',
        builtin: true,
    },
    {
        id: 'char-pet-latte',
        name: 'น้องลาเต้ (Latte)',
        category: 'pet',
        categoryLabel: 'สัตว์เลี้ยงพรีเมียม',
        ethnicity: 'Scottish Fold Cat',
        ageRange: 'Pet',
        styleTag: 'Photorealistic Urban Pet',
        recommendedFor: 'อาหารสัตว์, ของใช้สัตว์เลี้ยง, เครื่องดูดฝุ่น/ม็อบ, ของแต่งบ้าน',
        safetyNote: 'สัตว์เลี้ยงน่ารักคลีนๆ ดึงหยุดนิ้วบนฟีดได้ดีมาก',
        identityPrompt: 'Photorealistic adorable fluffy cream-and-white Scottish Fold cat named Latte with neat folded ears, huge round amber-hazel eyes, plush immaculate soft coat, wearing a neat minimalist beige woven cotton neckerchief bandana around the neck, charming calm expressive face.',
        faceStylePrefix: 'Photorealistic pet character turnaround reference sheet',
        bodyStylePrefix: 'Photorealistic full-body pet turnaround reference sheet',
        builtin: true,
    },
];

// -----------------------------------------------------------------------------
// Default Hybrid Commerce Publish Ports
// -----------------------------------------------------------------------------
const DEFAULT_PORTS = [
    {
        key: 'tiktok',
        name: 'TikTok Shop (ปัดตะกร้า)',
        short: 'TT',
        color: '#ff2d55',
        uploadUrl: 'https://www.tiktok.com/creator-center/upload',
        supportsExportKit: true,
        supportsBrowserVision: true,
        supportsDirectApi: false,
        supportsWebhook: true,
        enabled: true,
        accountHandle: '',
        defaultHashtags: '#ปัดตะกร้า #TikTokShop #ของดีบอกต่อ #รีวิวของใช้',
        notes: 'รองรับ Export Kit + เปิดหน้า TikTok Creator Center อัตโนมัติผ่าน Browser Vision (Shared Auth)',
    },
    {
        key: 'shopee',
        name: 'Shopee Video (ติดตะกร้าส้ม)',
        short: 'SP',
        color: '#ee4d2d',
        uploadUrl: 'https://creator.shopee.co.th/',
        supportsExportKit: true,
        supportsBrowserVision: true,
        supportsDirectApi: false,
        supportsWebhook: true,
        enabled: true,
        accountHandle: '',
        defaultHashtags: '#ShopeeVideo #ช้อปปี้ถูกชัวร์ #ป้ายยาช้อปปี้ #ของมันต้องมี',
        notes: 'รองรับ Export Kit พร้อมลิงก์สินค้า Shopee + เปิดหน้า Shopee Video Creator อัตโนมัติผ่าน Browser Vision',
    },
    {
        key: 'facebook',
        name: 'Facebook Reels',
        short: 'FB',
        color: '#1877f2',
        uploadUrl: 'https://business.facebook.com/latest/reels_composer',
        supportsExportKit: true,
        supportsBrowserVision: true,
        supportsDirectApi: false,
        supportsWebhook: true,
        enabled: true,
        accountHandle: '',
        defaultHashtags: '#Reels #รีวิวสินค้า #ของใช้ในบ้าน',
        notes: 'เชื่อม Meta Business Suite Reels ผ่าน Browser Vision Semi-Auto + Export Kit',
    },
    {
        key: 'youtube',
        name: 'YouTube Shorts',
        short: 'YT',
        color: '#ff0000',
        uploadUrl: 'https://studio.youtube.com/',
        supportsExportKit: true,
        supportsBrowserVision: true,
        supportsDirectApi: true,
        supportsWebhook: true,
        enabled: true,
        accountHandle: '',
        defaultHashtags: '#Shorts #รีวิว #ป้ายยา',
        notes: 'รองรับ Export Kit, Browser Vision และ YouTube Data API v3',
    },
    {
        key: 'telegram',
        name: 'Telegram (ส่งเข้ามือถือทันที)',
        short: 'TG',
        color: '#229ed9',
        uploadUrl: 'https://web.telegram.org/',
        supportsExportKit: true,
        supportsBrowserVision: false,
        supportsDirectApi: true,
        supportsWebhook: false,
        enabled: true,
        accountHandle: 'Homelab Bot',
        defaultHashtags: '',
        notes: 'ส่งคลิปพร้อมแคปชันและลิงก์สินค้าเข้ามือถือผ่าน Telegram Bot ทันที เพื่อกดลงแอปได้เลย',
    },
    {
        key: 'webhook',
        name: 'Custom API / Webhook Port',
        short: 'API',
        color: '#f59e0b',
        uploadUrl: '',
        supportsExportKit: false,
        supportsBrowserVision: false,
        supportsDirectApi: true,
        supportsWebhook: true,
        enabled: false,
        webhookUrl: '',
        webhookHeaderName: 'X-Flow-Factory-Key',
        webhookSecretSet: false,
        accountHandle: 'n8n / Postiz / Custom API',
        defaultHashtags: '',
        notes: 'ยิง HTTP POST JSON (videoUrl, rawUrl, caption, hashtags, productUrl, characterId) ไปยัง n8n, Postiz หรือ TikTok/Shopee API Bridge',
    },
];

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------
function httpError(message, statusCode = 400) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

function validateId(id, label = 'ID') {
    const s = String(id || '').trim();
    if (!ID_RE.test(s)) {
        throw httpError(`${label} ไม่ถูกต้อง (ใช้ได้เฉพาะ a-z, 0-9, -, _ ความยาว 4–49 ตัวอักษร)`, 400);
    }
    return s;
}

function genId(prefix) {
    const stamp = Date.now().toString(36);
    const rnd = crypto.randomBytes(3).toString('hex');
    return `${prefix}-${stamp}-${rnd}`;
}

async function ensureDirs() {
    await fsp.mkdir(CHARS_DIR, { recursive: true });
    await fsp.mkdir(PRODS_DIR, { recursive: true });
    await fsp.mkdir(PROJS_DIR, { recursive: true });
}

async function readJsonSafe(filePath, fallback) {
    try {
        const raw = await fsp.readFile(filePath, 'utf8');
        return JSON.parse(raw);
    } catch (_) {
        return fallback;
    }
}

async function writeJsonAtomic(filePath, data) {
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fsp.rename(tmp, filePath);
}

function fileExistsSync(p) {
    try {
        return !!(p && fs.existsSync(p) && fs.statSync(p).size > 0);
    } catch (_) {
        return false;
    }
}

function toRelFileUrl(absPath) {
    if (!absPath || !fileExistsSync(absPath)) return null;
    const resolved = path.resolve(absPath);
    const rootResolved = path.resolve(OUT_ROOT);
    if (!resolved.startsWith(rootResolved + path.sep)) return null;
    const rel = path.relative(rootResolved, resolved).split(path.sep).join('/');
    return `/api/flow-factory/file/${encodeURI(rel)}`;
}

function execFileAsync(bin, args, opts = {}) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, {
            maxBuffer: 16 * 1024 * 1024,
            timeout: opts.timeout || 300000,
            env: {
                ...process.env,
                PATH: `/home/dev/.local/bin:/usr/local/bin:/usr/bin:/bin:${process.env.PATH || ''}`,
            },
        }, (err, stdout, stderr) => {
            const out = String(stdout || '').trim();
            const errText = String(stderr || '').trim();
            if (err) {
                err.stdout = out;
                err.stderr = errText;
                return reject(err);
            }
            resolve({ stdout: out, stderr: errText });
        });
    });
}

function parseLastJson(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    try {
        return JSON.parse(s);
    } catch (_) {
        const lines = s.split('\n').reverse();
        for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
                try { return JSON.parse(trimmed); } catch (_) {}
            }
        }
        const firstBrace = s.indexOf('{');
        const lastBrace = s.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            try { return JSON.parse(s.slice(firstBrace, lastBrace + 1)); } catch (_) {}
        }
        return null;
    }
}

async function saveDataUrl(dataUrl, destPathWithoutExt) {
    const m = /^data:(image\/(png|jpeg|jpg|webp));base64,(.+)$/i.exec(String(dataUrl || ''));
    if (!m) throw httpError('ไฟล์รูปไม่ถูกต้อง (รองรับ PNG, JPG, WEBP)', 400);
    const ext = m[2].toLowerCase() === 'jpeg' ? 'jpg' : m[2].toLowerCase();
    const buf = Buffer.from(m[3], 'base64');
    if (buf.length > 20 * 1024 * 1024) throw httpError('ไฟล์รูปใหญ่เกิน 20 MB', 400);
    const outPath = `${destPathWithoutExt}.${ext}`;
    await fsp.mkdir(path.dirname(outPath), { recursive: true });
    await fsp.writeFile(outPath, buf);
    return outPath;
}

function acquireLock(kind, targetId, label) {
    if (activeJob) {
        throw httpError(`กำลังทำงาน "${activeJob.label}" อยู่ กรุณารอสักครู่แล้วลองใหม่`, 409);
    }
    activeJob = {
        kind,
        targetId,
        label,
        startedAt: new Date().toISOString(),
    };
}

function releaseLock() {
    activeJob = null;
}

// -----------------------------------------------------------------------------
// Turnaround Prompt Builders (Face 3-angle + Full-Body 3-angle)
// -----------------------------------------------------------------------------
function buildFaceSheetPrompt(char) {
    const prefix = char.faceStylePrefix || 'Photorealistic commercial character turnaround reference sheet';
    return `${prefix}, clean 3-panel horizontal studio layout on seamless neutral light-gray studio background. Left panel: front-facing head and shoulders portrait looking straight at camera. Center panel: exact 90-degree side profile view of head and shoulders. Right panel: back view of head showing full hairstyle and collar. Subject: ${char.identityPrompt} Identical person across all three views with exact same facial structure, eyes, nose, hairstyle, skin tone, and collar. Soft even commercial studio lighting, ultra-sharp detail, zero text, zero labels, zero borders, zero watermarks.`;
}

function buildBodySheetPrompt(char) {
    const prefix = char.bodyStylePrefix || 'Photorealistic full-body commercial character turnaround reference sheet';
    return `${prefix}, clean 3-panel horizontal studio layout on seamless neutral light-gray studio background. Left panel: full-body front view standing naturally relaxed. Center panel: full-body 90-degree side profile standing view. Right panel: full-body back view standing straight. Subject: ${char.identityPrompt} Maintain the EXACT same face, hairstyle, body proportions, height, and complete outfit head-to-toe including shoes across all three panels, matching the reference face sheet exactly. Full figure visible from head to shoes with comfortable margin, soft even studio lighting, ultra-sharp detail, zero text, zero labels, zero borders, zero watermarks.`;
}

// -----------------------------------------------------------------------------
// Character Vault
// -----------------------------------------------------------------------------
async function loadCharactersRaw() {
    await ensureDirs();
    let list = await readJsonSafe(CHARS_JSON, null);
    if (!Array.isArray(list) || list.length === 0) {
        list = BUILTIN_CHARACTERS.map((c) => ({
            ...c,
            faceSheetPath: path.join(CHARS_DIR, c.id, 'face_sheet.png'),
            bodySheetPath: path.join(CHARS_DIR, c.id, 'body_sheet.png'),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        }));
        await writeJsonAtomic(CHARS_JSON, list);
    } else {
        // Ensure all built-in characters exist
        const existingIds = new Set(list.map((c) => c.id));
        let changed = false;
        for (const bc of BUILTIN_CHARACTERS) {
            if (!existingIds.has(bc.id)) {
                list.push({
                    ...bc,
                    faceSheetPath: path.join(CHARS_DIR, bc.id, 'face_sheet.png'),
                    bodySheetPath: path.join(CHARS_DIR, bc.id, 'body_sheet.png'),
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                });
                changed = true;
            }
        }
        if (changed) await writeJsonAtomic(CHARS_JSON, list);
    }
    return list;
}

function hydrateCharacter(c) {
    const dir = path.join(CHARS_DIR, c.id);
    const facePath = c.faceSheetPath && fileExistsSync(c.faceSheetPath)
        ? c.faceSheetPath
        : (fileExistsSync(path.join(dir, 'face_sheet.png')) ? path.join(dir, 'face_sheet.png') : null);
    const bodyPath = c.bodySheetPath && fileExistsSync(c.bodySheetPath)
        ? c.bodySheetPath
        : (fileExistsSync(path.join(dir, 'body_sheet.png')) ? path.join(dir, 'body_sheet.png') : null);

    return {
        ...c,
        hasFaceSheet: !!facePath,
        hasBodySheet: !!bodyPath,
        ready: !!(facePath && bodyPath),
        faceSheetUrl: facePath ? toRelFileUrl(facePath) : null,
        bodySheetUrl: bodyPath ? toRelFileUrl(bodyPath) : null,
        faceSheetPrompt: c.faceSheetPrompt || buildFaceSheetPrompt(c),
        bodySheetPrompt: c.bodySheetPrompt || buildBodySheetPrompt(c),
    };
}

async function listCharacters() {
    const raw = await loadCharactersRaw();
    return raw.map(hydrateCharacter);
}

async function createCharacter(body) {
    const list = await loadCharactersRaw();
    const name = String(body.name || '').trim();
    if (!name) throw httpError('กรุณาระบุชื่อตัวละคร', 400);
    const id = body.id ? validateId(body.id, 'Character ID') : genId('char');
    if (list.some((c) => c.id === id)) throw httpError('รหัสตัวละครซ้ำ', 409);

    const charDir = path.join(CHARS_DIR, id);
    await fsp.mkdir(charDir, { recursive: true });

    let faceSheetPath = path.join(charDir, 'face_sheet.png');
    let bodySheetPath = path.join(charDir, 'body_sheet.png');
    if (body.faceDataUrl) {
        faceSheetPath = await saveDataUrl(body.faceDataUrl, path.join(charDir, 'face_sheet'));
    }
    if (body.bodyDataUrl) {
        bodySheetPath = await saveDataUrl(body.bodyDataUrl, path.join(charDir, 'body_sheet'));
    }

    const catMap = { kid: 'เด็ก', adult: 'ผู้ใหญ่', senior: 'ผู้สูงอายุ', cartoon: 'การ์ตูน 3D', pet: 'สัตว์เลี้ยง' };
    const category = catMap[body.category] ? body.category : 'adult';
    const item = {
        id,
        name,
        category,
        categoryLabel: String(body.categoryLabel || catMap[category]).trim(),
        ethnicity: String(body.ethnicity || 'Modern Urban').trim(),
        ageRange: String(body.ageRange || '25–35 ปี').trim(),
        styleTag: String(body.styleTag || 'Custom Character').trim(),
        recommendedFor: String(body.recommendedFor || 'โฆษณาสินค้าทั่วไป').trim(),
        safetyNote: String(body.safetyNote || '').trim(),
        identityPrompt: String(body.identityPrompt || `Photorealistic modern urban person named ${name}, clean studio commercial look`).trim(),
        faceStylePrefix: String(body.faceStylePrefix || '').trim() || undefined,
        bodyStylePrefix: String(body.bodyStylePrefix || '').trim() || undefined,
        faceSheetPath,
        bodySheetPath,
        builtin: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };
    list.push(item);
    await writeJsonAtomic(CHARS_JSON, list);
    return hydrateCharacter(item);
}

async function updateCharacter(id, body) {
    const safeId = validateId(id, 'Character ID');
    const list = await loadCharactersRaw();
    const idx = list.findIndex((c) => c.id === safeId);
    if (idx === -1) throw httpError('ไม่พบตัวละครนี้', 404);
    const cur = list[idx];
    const charDir = path.join(CHARS_DIR, safeId);
    await fsp.mkdir(charDir, { recursive: true });

    const fields = ['name', 'category', 'categoryLabel', 'ethnicity', 'ageRange', 'styleTag', 'recommendedFor', 'safetyNote', 'identityPrompt', 'faceSheetPrompt', 'bodySheetPrompt'];
    for (const f of fields) {
        if (body[f] !== undefined) cur[f] = String(body[f]).trim();
    }
    if (body.faceDataUrl) {
        cur.faceSheetPath = await saveDataUrl(body.faceDataUrl, path.join(charDir, 'face_sheet'));
    }
    if (body.bodyDataUrl) {
        cur.bodySheetPath = await saveDataUrl(body.bodyDataUrl, path.join(charDir, 'body_sheet'));
    }
    cur.updatedAt = new Date().toISOString();
    list[idx] = cur;
    await writeJsonAtomic(CHARS_JSON, list);
    return hydrateCharacter(cur);
}

async function deleteCharacter(id) {
    const safeId = validateId(id, 'Character ID');
    const list = await loadCharactersRaw();
    const idx = list.findIndex((c) => c.id === safeId);
    if (idx === -1) throw httpError('ไม่พบตัวละครนี้', 404);
    if (list[idx].builtin) throw httpError('ไม่สามารถลบตัวละครมาตรฐานของระบบได้ (สามารถรีเจนภาพหรือแก้ไขได้)', 400);
    list.splice(idx, 1);
    await writeJsonAtomic(CHARS_JSON, list);
    return { ok: true, id: safeId };
}

async function generateCharacterSheets(id, opts = {}) {
    const safeId = validateId(id, 'Character ID');
    const list = await loadCharactersRaw();
    const idx = list.findIndex((c) => c.id === safeId);
    if (idx === -1) throw httpError('ไม่พบตัวละครนี้', 404);
    const char = list[idx];
    const which = opts.which || 'both'; // 'face' | 'body' | 'both'

    acquireLock('character-sheets', safeId, `สร้างแผ่นล็อกหน้าตัวละคร ${char.name} (ฟรี 0 เครดิต)`);
    try {
        const charDir = path.join(CHARS_DIR, safeId);
        await fsp.mkdir(charDir, { recursive: true });
        const faceOut = path.join(charDir, 'face_sheet.png');
        const bodyOut = path.join(charDir, 'body_sheet.png');
        const results = { face: null, body: null };

        if (which === 'face' || which === 'both') {
            const prompt = char.faceSheetPrompt || buildFaceSheetPrompt(char);
            const args = ['generate', prompt, '--aspect', '16:9', '--count', '1', '-o', faceOut, '--compact'];
            const { stdout } = await execFileAsync(GOOGLE_FLOW_BIN, args, { timeout: 240000 });
            results.face = parseLastJson(stdout) || { ok: fileExistsSync(faceOut) };
            char.faceSheetPath = faceOut;
        }

        if (which === 'body' || which === 'both') {
            const prompt = char.bodySheetPrompt || buildBodySheetPrompt(char);
            const args = ['generate', prompt, '--aspect', '16:9', '--count', '1', '-o', bodyOut, '--compact'];
            if (fileExistsSync(faceOut)) {
                args.push('--ref', faceOut);
            }
            const { stdout } = await execFileAsync(GOOGLE_FLOW_BIN, args, { timeout: 240000 });
            results.body = parseLastJson(stdout) || { ok: fileExistsSync(bodyOut) };
            char.bodySheetPath = bodyOut;
        }

        char.updatedAt = new Date().toISOString();
        list[idx] = char;
        await writeJsonAtomic(CHARS_JSON, list);
        return { ok: true, character: hydrateCharacter(char), results };
    } finally {
        releaseLock();
    }
}

// -----------------------------------------------------------------------------
// Product Vault
// -----------------------------------------------------------------------------
async function loadProductsRaw() {
    await ensureDirs();
    const list = await readJsonSafe(PRODS_JSON, []);
    return Array.isArray(list) ? list : [];
}

function hydrateProduct(p) {
    const rawOk = p.rawImagePath && fileExistsSync(p.rawImagePath);
    const cleanOk = p.cleanRefPath && fileExistsSync(p.cleanRefPath);
    return {
        ...p,
        rawImageUrl: rawOk ? toRelFileUrl(p.rawImagePath) : null,
        cleanRefUrl: cleanOk ? toRelFileUrl(p.cleanRefPath) : null,
        bestRefPath: cleanOk ? p.cleanRefPath : (rawOk ? p.rawImagePath : null),
        bestRefUrl: cleanOk ? toRelFileUrl(p.cleanRefPath) : (rawOk ? toRelFileUrl(p.rawImagePath) : null),
    };
}

async function listProducts() {
    const raw = await loadProductsRaw();
    return raw.map(hydrateProduct);
}

async function createProduct(body) {
    const list = await loadProductsRaw();
    const name = String(body.name || '').trim();
    if (!name) throw httpError('กรุณาระบุชื่อสินค้า', 400);
    const id = genId('prod');
    const prodDir = path.join(PRODS_DIR, id);
    await fsp.mkdir(prodDir, { recursive: true });

    let rawImagePath = null;
    if (body.imageDataUrl) {
        rawImagePath = await saveDataUrl(body.imageDataUrl, path.join(prodDir, 'raw'));
    }

    const item = {
        id,
        name,
        category: String(body.category || 'ของใช้ในบ้าน').trim(),
        priceText: String(body.priceText || '').trim(),
        visualTraits: String(body.visualTraits || '').trim(),
        sellingPoints: String(body.sellingPoints || '').trim(),
        tiktokUrl: String(body.tiktokUrl || '').trim(),
        shopeeUrl: String(body.shopeeUrl || '').trim(),
        rawImagePath,
        cleanRefPath: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };
    list.unshift(item);
    await writeJsonAtomic(PRODS_JSON, list);
    return hydrateProduct(item);
}

async function updateProduct(id, body) {
    const safeId = validateId(id, 'Product ID');
    const list = await loadProductsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบสินค้านี้', 404);
    const cur = list[idx];
    const prodDir = path.join(PRODS_DIR, safeId);

    const fields = ['name', 'category', 'priceText', 'visualTraits', 'sellingPoints', 'tiktokUrl', 'shopeeUrl'];
    for (const f of fields) {
        if (body[f] !== undefined) cur[f] = String(body[f]).trim();
    }
    if (body.imageDataUrl) {
        cur.rawImagePath = await saveDataUrl(body.imageDataUrl, path.join(prodDir, 'raw'));
    }
    cur.updatedAt = new Date().toISOString();
    list[idx] = cur;
    await writeJsonAtomic(PRODS_JSON, list);
    return hydrateProduct(cur);
}

async function deleteProduct(id) {
    const safeId = validateId(id, 'Product ID');
    const list = await loadProductsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบสินค้านี้', 404);
    list.splice(idx, 1);
    await writeJsonAtomic(PRODS_JSON, list);
    return { ok: true, id: safeId };
}

async function cleanProductRef(id) {
    const safeId = validateId(id, 'Product ID');
    const list = await loadProductsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบสินค้านี้', 404);
    const prod = list[idx];
    if (!prod.rawImagePath || !fileExistsSync(prod.rawImagePath)) {
        throw httpError('กรุณาอัปโหลดรูปสินค้าก่อนคลีนพื้นหลัง', 400);
    }

    acquireLock('clean-product', safeId, `คลีนรูปสินค้า ${prod.name} ด้วย Nano Banana 3 (ฟรี 0 เครดิต)`);
    try {
        const cleanOut = path.join(PRODS_DIR, safeId, 'clean_ref.png');
        const traits = prod.visualTraits ? `Key traits: ${prod.visualTraits}. ` : '';
        const prompt = `Professional e-commerce studio product photograph of EXACTLY this ${prod.name} from the reference image. ${traits}Preserve the exact same shape, colors, materials, proportions, and parts. Remove ALL text, price tags, badges, logos, hands, and clutter. Seamless pure white studio background, soft even commercial lighting, whole product centered and fully visible, photorealistic 8k.`;
        const args = ['generate', prompt, '--ref', prod.rawImagePath, '--aspect', '1:1', '--count', '1', '-o', cleanOut, '--compact'];
        const { stdout } = await execFileAsync(GOOGLE_FLOW_BIN, args, { timeout: 240000 });
        prod.cleanRefPath = cleanOut;
        prod.updatedAt = new Date().toISOString();
        list[idx] = prod;
        await writeJsonAtomic(PRODS_JSON, list);
        return { ok: true, product: hydrateProduct(prod), cli: parseLastJson(stdout) };
    } finally {
        releaseLock();
    }
}

// -----------------------------------------------------------------------------
// Flow Credits Check (0 credits)
// -----------------------------------------------------------------------------
async function getCachedCredits() {
    await ensureDirs();
    return await readJsonSafe(CREDITS_JSON, {
        balance: null,
        plan: 'AI Pro',
        resetText: null,
        checkedAt: null,
    });
}

async function refreshCredits() {
    acquireLock('credits', 'credits', 'ตรวจสอบยอดเครดิต Google Flow');
    try {
        const { stdout } = await execFileAsync(GOOGLE_FLOW_BIN, ['credits', '--compact'], { timeout: 90000 });
        const parsed = parseLastJson(stdout) || {};
        const cache = {
            balance: parsed.credits ?? parsed.balance ?? null,
            plan: parsed.plan || 'AI Pro',
            resetText: parsed.resetDate || parsed.resetText || null,
            checkedAt: new Date().toISOString(),
            raw: parsed,
        };
        await writeJsonAtomic(CREDITS_JSON, cache);
        return { ok: true, credits: cache };
    } finally {
        releaseLock();
    }
}

// -----------------------------------------------------------------------------
// Flow Video Projects & Credit-Guarded Pipeline
// -----------------------------------------------------------------------------
const DURATION_PLANS = {
    15: { label: '15 วินาที (ช็อตเดียว)', baseSec: 15, extends: [], estCredits: 60 },
    20: { label: '20 วินาที (10 + 10 วิ · คุ้มสุด)', baseSec: 10, extends: [10], estCredits: 60 },
    25: { label: '25 วินาที (10 + 10 + 5 วิ)', baseSec: 10, extends: [10, 5], estCredits: 75 },
    30: { label: '30 วินาทีเต็ม (10 + 10 + 10 วิ)', baseSec: 10, extends: [10, 10], estCredits: 90 },
};

function buildAutoVideoPrompt({ character, product, durationSec, sceneSetting, hookIdea }) {
    const plan = DURATION_PLANS[durationSec] || DURATION_PLANS[20];
    const baseSec = plan.baseSec;
    const charText = character
        ? `Presenter / Main Character (must match the attached character turnaround reference sheet with 100% identical face, hairstyle, proportions, and outfit in every shot): ${character.identityPrompt}`
        : 'Presenter: friendly modern urban Thai creator in smart-casual attire.';
    const prodText = product
        ? `Product (must match the attached product reference photo exactly in shape, color, and details): ${product.name}${product.visualTraits ? ` (${product.visualTraits})` : ''}.`
        : 'Featured commercial product from reference image.';
    const setting = sceneSetting || 'Bright modern Bangkok luxury condo living space with warm natural daylight, clean minimalist interior, cinematic high-end commercial look, smooth stable camera movement.';
    const hook = hookIdea || 'Hook showing the everyday pain point, then immediately introducing the product solving it effortlessly.';

    const basePrompt = `${baseSec}-second vertical 9:16 TikTok Shop commercial video. ${charText} ${prodText} Setting: ${setting} Action flow: Shot 1 (0-3s) HOOK — ${hook} Shot 2 (3-7s) satisfying close-up demonstration of the product in action held naturally by the presenter. Shot 3 (7-${baseSec}s) impressive immediate result with happy presenter reacting naturally, clean framing with open lower-third space for CTA overlay. Audio: upbeat modern commercial background music with realistic natural sound effects. Strictly NO on-screen text, NO subtitles, NO captions, NO logos, NO AI dialogue.`;

    const extendPrompts = plan.extends.map((extSec, i) => {
        if (i === 0 && plan.extends.length === 1) {
            return `Continue seamlessly for ${extSec} more seconds with the exact same character, outfit, lighting, room, and product. Show a second practical use angle demonstrating effortless convenience, then end on a confident smiling hero shot of the presenter showcasing the product clearly with clean space at the bottom for a TikTok/Shopee cart button. Upbeat commercial BGM, no on-screen text, no logos, no AI dialogue.`;
        }
        if (i === 0) {
            return `Continue seamlessly for ${extSec} more seconds with the exact same character, outfit, lighting, room, and product. Show a close-up practical demonstration highlighting the key selling point (${product?.sellingPoints || 'premium build quality and ease of use'}), smooth gimbal motion, natural reactions. Upbeat BGM, no on-screen text, no logos, no AI dialogue.`;
        }
        return `Final ${extSec}-second seamless continuation with the exact same character, outfit, room, and product. Show the spotless finished result, presenter smiling warmly toward camera while clearly presenting the product, slow cinematic push-in with clean bottom third for CTA overlay. Upbeat cheerful finale BGM, no on-screen text, no logos, no AI dialogue.`;
    });

    const thaiScript = [
        `ใครกำลังเจอปัญหานี้อยู่บ้าง! ลองดูตัวนี้เลย ${product?.name || 'สินค้าตัวเด็ด'}`,
        product?.sellingPoints ? `จุดเด่นคือ ${product.sellingPoints}` : 'ใช้งานง่าย ประหยัดเวลา คุ้มค่าเกินราคาจริงๆ',
        product?.priceText ? `ราคาแค่ ${product.priceText} เท่านั้น` : 'โปรวันนี้คุ้มมาก',
        'อยากได้กดปัดตะกร้าด้านล่างได้เลยนะ ของดีมีจำนวนจำกัด!',
    ].join(' ');

    return { basePrompt, extendPrompts, thaiScript, plan };
}

async function loadProjectsRaw() {
    await ensureDirs();
    const list = await readJsonSafe(PROJS_JSON, []);
    return Array.isArray(list) ? list : [];
}

function hydrateProject(p) {
    return {
        ...p,
        preflightUrl: p.preflightPath ? toRelFileUrl(p.preflightPath) : null,
        rawVideoUrl: p.rawVideoPath ? toRelFileUrl(p.rawVideoPath) : null,
        finalVideoUrl: p.finalVideoPath ? toRelFileUrl(p.finalVideoPath) : null,
        qaSheetUrl: p.qaSheetPath ? toRelFileUrl(p.qaSheetPath) : null,
    };
}

async function listProjects() {
    const raw = await loadProjectsRaw();
    return raw.map(hydrateProject);
}

async function createProject(body) {
    const list = await loadProjectsRaw();
    const chars = await loadCharactersRaw();
    const prods = await loadProductsRaw();

    const character = body.characterId ? chars.find((c) => c.id === body.characterId) : null;
    const product = body.productId ? prods.find((p) => p.id === body.productId) : null;
    const durationSec = [15, 20, 25, 30].includes(Number(body.durationSec)) ? Number(body.durationSec) : 20;

    const auto = buildAutoVideoPrompt({
        character,
        product,
        durationSec,
        sceneSetting: body.sceneSetting,
        hookIdea: body.hookIdea,
    });

    const id = genId('flow');
    await fsp.mkdir(path.join(PROJS_DIR, id), { recursive: true });

    const proj = {
        id,
        title: String(body.title || `${product?.name || 'คลิปโฆษณา'} × ${character?.name || 'Flow Ad'}`).trim(),
        characterId: character ? character.id : null,
        characterName: character ? character.name : null,
        productId: product ? product.id : null,
        productName: product ? product.name : null,
        durationSec,
        baseSec: auto.plan.baseSec,
        extendPlan: auto.plan.extends,
        estCredits: auto.plan.estCredits,
        resolution: body.resolution === '360p' ? '360p' : '720p',
        aspect: '9:16',
        basePrompt: String(body.basePrompt || auto.basePrompt).trim(),
        extendPrompts: Array.isArray(body.extendPrompts) ? body.extendPrompts : auto.extendPrompts,
        thaiScript: String(body.thaiScript || auto.thaiScript).trim(),
        ctaText: String(body.ctaText || 'กดปัดตะกร้าด้านล่างเลย 🛒').trim(),
        voice: String(body.voice || 'gemini:Zephyr').trim(),
        status: 'draft', // draft | dry_run_ok | generated | extended | post_ready
        flowProjectUrl: null,
        dryRun: null,
        extendDryRun: null,
        extendStepDone: 0,
        creditsSpent: 0,
        preflightPath: null,
        rawVideoPath: null,
        finalVideoPath: null,
        qaSheetPath: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };

    list.unshift(proj);
    await writeJsonAtomic(PROJS_JSON, list);
    return hydrateProject(proj);
}

async function updateProject(id, body) {
    const safeId = validateId(id, 'Project ID');
    const list = await loadProjectsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const cur = list[idx];
    const fields = ['title', 'basePrompt', 'thaiScript', 'ctaText', 'voice', 'resolution', 'flowProjectUrl'];
    for (const f of fields) {
        if (body[f] !== undefined) cur[f] = String(body[f]).trim();
    }
    if (Array.isArray(body.extendPrompts)) {
        cur.extendPrompts = body.extendPrompts.map((s) => String(s || '').trim());
    }
    cur.updatedAt = new Date().toISOString();
    list[idx] = cur;
    await writeJsonAtomic(PROJS_JSON, list);
    return hydrateProject(cur);
}

async function deleteProject(id) {
    const safeId = validateId(id, 'Project ID');
    const list = await loadProjectsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    list.splice(idx, 1);
    await writeJsonAtomic(PROJS_JSON, list);
    return { ok: true, id: safeId };
}

async function collectProjectRefs(proj) {
    const refs = [];
    if (proj.characterId) {
        const chars = await loadCharactersRaw();
        const ch = chars.find((c) => c.id === proj.characterId);
        if (ch) {
            const h = hydrateCharacter(ch);
            if (h.hasFaceSheet) refs.push(ch.faceSheetPath || path.join(CHARS_DIR, ch.id, 'face_sheet.png'));
            if (h.hasBodySheet) refs.push(ch.bodySheetPath || path.join(CHARS_DIR, ch.id, 'body_sheet.png'));
        }
    }
    if (proj.productId) {
        const prods = await loadProductsRaw();
        const pr = prods.find((p) => p.id === proj.productId);
        if (pr) {
            const h = hydrateProduct(pr);
            if (h.bestRefPath) refs.push(h.bestRefPath);
        }
    }
    return refs.slice(0, 3); // Flow Ingredients supports up to 3 refs cleanly
}

async function runProjectDryRun(id) {
    const safeId = validateId(id, 'Project ID');
    const list = await loadProjectsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const proj = list[idx];
    const refs = await collectProjectRefs(proj);

    acquireLock('dry-run', safeId, `Dry-Run เช็กราคาและภาพก่อนเจน (${proj.title})`);
    try {
        const args = [
            'video', proj.basePrompt,
            '--duration', String(proj.baseSec || 10),
            '--resolution', proj.resolution || '720p',
            '--aspect', proj.aspect || '9:16',
            '--count', '1',
            '--dry-run',
            '--compact',
        ];
        for (const r of refs) args.push('--ref', r);
        if (proj.flowProjectUrl) args.push('--project-url', proj.flowProjectUrl);

        const { stdout } = await execFileAsync(GOOGLE_FLOW_BIN, args, { timeout: 240000 });
        const parsed = parseLastJson(stdout) || {};
        const projDir = path.join(PROJS_DIR, safeId);
        await fsp.mkdir(projDir, { recursive: true });

        if (parsed.preflightScreenshot && fileExistsSync(parsed.preflightScreenshot)) {
            const destShot = path.join(projDir, 'preflight.png');
            await fsp.copyFile(parsed.preflightScreenshot, destShot);
            proj.preflightPath = destShot;
        }
        if (parsed.projectUrl) proj.flowProjectUrl = parsed.projectUrl;

        proj.dryRun = {
            liveCost: parsed.liveCost ?? parsed.cost ?? proj.estCredits,
            settingsChip: parsed.settingsChip || null,
            refsAttached: parsed.refsAttached ?? refs.length,
            checkedAt: new Date().toISOString(),
            ok: parsed.ok !== false,
        };
        proj.status = 'dry_run_ok';
        proj.updatedAt = new Date().toISOString();
        list[idx] = proj;
        await writeJsonAtomic(PROJS_JSON, list);
        return { ok: true, project: hydrateProject(proj), cli: parsed };
    } finally {
        releaseLock();
    }
}

async function runProjectGenerate(id, body) {
    const safeId = validateId(id, 'Project ID');
    const list = await loadProjectsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const proj = list[idx];

    if (!proj.dryRun || !proj.dryRun.ok) {
        throw httpError('ต้องรัน Dry-Run ตรวจสอบราคาก่อนสั่งเจนจริงทุกครั้ง (Credit Guard)', 400);
    }
    const maxCredits = Number(body.confirmedMaxCredits);
    if (!Number.isFinite(maxCredits) || maxCredits <= 0 || maxCredits > 120) {
        throw httpError('กรุณายืนยันเพดานเครดิต (--max-credits) ที่ถูกต้องก่อนเจนจริง', 400);
    }

    const refs = await collectProjectRefs(proj);
    acquireLock('generate', safeId, `กำลังเจนวิดีโอ Google Flow (${proj.title}) — เพดาน ${maxCredits} เครดิต`);
    try {
        const projDir = path.join(PROJS_DIR, safeId);
        await fsp.mkdir(projDir, { recursive: true });
        const outMp4 = path.join(projDir, 'raw.mp4');

        const args = [
            'video', proj.basePrompt,
            '--duration', String(proj.baseSec || 10),
            '--resolution', proj.resolution || '720p',
            '--aspect', proj.aspect || '9:16',
            '--count', '1',
            '--max-credits', String(maxCredits),
            '-o', outMp4,
            '--compact',
        ];
        for (const r of refs) args.push('--ref', r);
        if (proj.flowProjectUrl) args.push('--project-url', proj.flowProjectUrl);

        const { stdout } = await execFileAsync(GOOGLE_FLOW_BIN, args, { timeout: 600000 });
        const parsed = parseLastJson(stdout) || {};
        if (parsed.projectUrl) proj.flowProjectUrl = parsed.projectUrl;
        const savedPath = parsed.outputPath || parsed.file || outMp4;
        if (fileExistsSync(savedPath)) {
            if (path.resolve(savedPath) !== path.resolve(outMp4)) {
                await fsp.copyFile(savedPath, outMp4);
            }
            proj.rawVideoPath = outMp4;
            // Lightweight QA filmstrip (throttled)
            const sheetPath = path.join(projDir, 'qa_sheet.jpg');
            try {
                await execFileAsync('nice', [
                    '-n', '15', 'ffmpeg', '-y', '-v', 'error', '-threads', '2',
                    '-i', outMp4, '-vf', 'fps=1,scale=220:-1,tile=5x2', '-frames:v', '1', sheetPath,
                ], { timeout: 45000 });
                if (fileExistsSync(sheetPath)) proj.qaSheetPath = sheetPath;
            } catch (_) {}
        }

        proj.creditsSpent = (proj.creditsSpent || 0) + (Number(parsed.liveCost) || maxCredits);
        proj.status = 'generated';
        proj.updatedAt = new Date().toISOString();
        list[idx] = proj;
        await writeJsonAtomic(PROJS_JSON, list);
        return { ok: true, project: hydrateProject(proj), cli: parsed };
    } finally {
        releaseLock();
    }
}

async function runProjectExtend(id, body, isDryRun = true) {
    const safeId = validateId(id, 'Project ID');
    const list = await loadProjectsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const proj = list[idx];
    if (!proj.flowProjectUrl) {
        throw httpError('ยังไม่มีลิงก์โปรเจกต์ Google Flow สำหรับ Extend (ต้องเจนช่วงแรกก่อน)', 400);
    }

    const stepIdx = proj.extendStepDone || 0;
    const extSec = Number(body.durationSec) || (proj.extendPlan && proj.extendPlan[stepIdx]) || 10;
    const extPrompt = String(body.prompt || (proj.extendPrompts && proj.extendPrompts[stepIdx]) || 'Continue seamlessly with the same character, outfit, lighting, and product.').trim();

    if (!isDryRun) {
        const maxCredits = Number(body.confirmedMaxCredits);
        if (!Number.isFinite(maxCredits) || maxCredits <= 0 || maxCredits > 60) {
            throw httpError('กรุณายืนยันเพดานเครดิต Extend (--max-credits) ก่อนรันจริง', 400);
        }
    }

    acquireLock(isDryRun ? 'extend-dry-run' : 'extend', safeId, `${isDryRun ? 'Dry-Run ' : ''}Extend +${extSec}วิ (${proj.title})`);
    try {
        const projDir = path.join(PROJS_DIR, safeId);
        const outMp4 = path.join(projDir, `raw_ext_${stepIdx + 1}.mp4`);
        const args = [
            'extend', extPrompt,
            '--project-url', proj.flowProjectUrl,
            '--duration', String(extSec),
            '--compact',
        ];
        if (isDryRun) {
            args.push('--dry-run');
        } else {
            args.push('--max-credits', String(Number(body.confirmedMaxCredits)), '-o', outMp4);
        }

        const { stdout } = await execFileAsync(GOOGLE_FLOW_BIN, args, { timeout: 600000 });
        const parsed = parseLastJson(stdout) || {};

        if (isDryRun) {
            proj.extendDryRun = {
                durationSec: extSec,
                liveCost: parsed.liveCost ?? extSec * 3,
                checkedAt: new Date().toISOString(),
                ok: parsed.ok !== false,
            };
        } else {
            const savedPath = parsed.outputPath || parsed.file || outMp4;
            if (fileExistsSync(savedPath)) {
                const rawMain = path.join(projDir, 'raw.mp4');
                await fsp.copyFile(savedPath, rawMain);
                proj.rawVideoPath = rawMain;
            }
            proj.extendStepDone = stepIdx + 1;
            proj.creditsSpent = (proj.creditsSpent || 0) + (Number(parsed.liveCost) || Number(body.confirmedMaxCredits));
            proj.extendDryRun = null;
            proj.status = 'extended';
        }

        proj.updatedAt = new Date().toISOString();
        list[idx] = proj;
        await writeJsonAtomic(PROJS_JSON, list);
        return { ok: true, project: hydrateProject(proj), cli: parsed };
    } finally {
        releaseLock();
    }
}

// -----------------------------------------------------------------------------
// Hybrid Commerce Publish Ports (TikTok Shop, Shopee Video, FB, YT, TG, Webhook)
// -----------------------------------------------------------------------------
async function loadPortsRaw() {
    await ensureDirs();
    const saved = await readJsonSafe(PORTS_JSON, null);
    if (!Array.isArray(saved) || saved.length === 0) {
        await writeJsonAtomic(PORTS_JSON, DEFAULT_PORTS);
        return DEFAULT_PORTS;
    }
    // Ensure new default ports are merged
    const map = new Map(saved.map((p) => [p.key, p]));
    let changed = false;
    for (const dp of DEFAULT_PORTS) {
        if (!map.has(dp.key)) {
            saved.push({ ...dp });
            changed = true;
        }
    }
    if (changed) await writeJsonAtomic(PORTS_JSON, saved);
    return saved;
}

function sanitizePort(p) {
    const out = { ...p };
    if (out.webhookSecret) {
        out.webhookSecretSet = true;
        delete out.webhookSecret;
    }
    return out;
}

async function listPorts() {
    const list = await loadPortsRaw();
    return list.map(sanitizePort);
}

async function savePort(body) {
    const key = String(body.key || '').trim();
    const list = await loadPortsRaw();
    const idx = list.findIndex((p) => p.key === key);
    if (idx === -1) throw httpError('ไม่พบพอร์ตเชื่อมต่อนี้', 404);
    const cur = list[idx];

    if (body.enabled !== undefined) cur.enabled = !!body.enabled;
    if (body.accountHandle !== undefined) cur.accountHandle = String(body.accountHandle).trim();
    if (body.defaultHashtags !== undefined) cur.defaultHashtags = String(body.defaultHashtags).trim();
    if (body.uploadUrl !== undefined && key === 'webhook') cur.uploadUrl = String(body.uploadUrl).trim();
    if (body.webhookUrl !== undefined) cur.webhookUrl = String(body.webhookUrl).trim();
    if (body.webhookHeaderName !== undefined) cur.webhookHeaderName = String(body.webhookHeaderName).trim() || 'X-Flow-Factory-Key';
    if (body.webhookSecret && String(body.webhookSecret).trim()) {
        cur.webhookSecret = String(body.webhookSecret).trim();
        cur.webhookSecretSet = true;
    }

    list[idx] = cur;
    await writeJsonAtomic(PORTS_JSON, list);
    return sanitizePort(cur);
}

async function generateCommerceCaption({ projectId, platform }) {
    const projs = await loadProjectsRaw();
    const proj = projs.find((p) => p.id === projectId);
    if (!proj) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const prods = await loadProductsRaw();
    const prod = proj.productId ? prods.find((p) => p.id === proj.productId) : null;
    const ports = await loadPortsRaw();
    const port = ports.find((p) => p.key === platform) || ports[0];

    const productLink = platform === 'shopee'
        ? (prod?.shopeeUrl || prod?.tiktokUrl || '')
        : (prod?.tiktokUrl || prod?.shopeeUrl || '');

    const title = prod?.name || proj.title;
    const priceLine = prod?.priceText ? `💸 ราคาพิเศษ ${prod.priceText}` : '💸 กดดูโปรเด็ดในตะกร้าเลย!';
    const sellLine = prod?.sellingPoints ? `✨ ${prod.sellingPoints}` : '✨ ใช้งานจริงดีมาก คุ้มค่าเกินราคา';
    const cta = platform === 'shopee'
        ? '🧡 กดตะกร้าส้มด้านล่างได้เลย!'
        : (platform === 'tiktok' ? '🛒 กดตะกร้าเหลืองมุมซ้ายล่างได้เลย!' : '🛒 สนใจกดลิงก์สั่งซื้อได้เลยครับ');

    const caption = [
        `🔥 ป้ายยา! ${title}`,
        sellLine,
        priceLine,
        cta,
        productLink ? `🔗 ${productLink}` : '',
        port?.defaultHashtags || '#ปัดตะกร้า #รีวิวของดี',
    ].filter(Boolean).join('\n');

    return {
        ok: true,
        platform,
        caption,
        productLink,
        hashtags: port?.defaultHashtags || '',
    };
}

function postJsonWebhook(targetUrl, payload, headerName, secret) {
    return new Promise((resolve, reject) => {
        const u = new URL(targetUrl);
        if (!['http:', 'https:'].includes(u.protocol)) {
            return reject(httpError('Webhook URL ต้องขึ้นต้นด้วย http:// หรือ https://', 400));
        }
        const data = Buffer.from(JSON.stringify(payload), 'utf8');
        const mod = u.protocol === 'https:' ? https : http;
        const headers = {
            'Content-Type': 'application/json',
            'Content-Length': data.length,
            'User-Agent': 'Homelab-Flow-Factory/1.0',
        };
        if (secret) headers[headerName || 'X-Flow-Factory-Key'] = secret;

        const req = mod.request(u, { method: 'POST', headers, timeout: 15000 }, (res) => {
            let body = '';
            res.on('data', (c) => { body += c; });
            res.on('end', () => resolve({ statusCode: res.statusCode, body: body.slice(0, 500) }));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(new Error('Webhook timeout')); });
        req.write(data);
        req.end();
    });
}

async function dispatchPublish({ projectId, platform, mode, caption }) {
    const projs = await loadProjectsRaw();
    const proj = projs.find((p) => p.id === projectId);
    if (!proj) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const prods = await loadProductsRaw();
    const prod = proj.productId ? prods.find((p) => p.id === proj.productId) : null;
    const ports = await loadPortsRaw();
    const port = ports.find((p) => p.key === platform);
    if (!port) throw httpError('ไม่พบพอร์ตเชื่อมต่อนี้', 404);

    const videoPath = (proj.finalVideoPath && fileExistsSync(proj.finalVideoPath))
        ? proj.finalVideoPath
        : (proj.rawVideoPath && fileExistsSync(proj.rawVideoPath) ? proj.rawVideoPath : null);
    const videoRel = videoPath ? toRelFileUrl(videoPath) : null;
    const publicVideoUrl = videoRel ? `${DASHBOARD_ORIGIN}${videoRel}` : null;
    const finalCaption = String(caption || '').trim() || (await generateCommerceCaption({ projectId, platform })).caption;

    if (platform === 'telegram') {
        if (!videoPath) throw httpError('ยังไม่มีไฟล์วิดีโอสำหรับส่ง Telegram', 400);
        const { stdout } = await execFileAsync('python3', [SEND_TELEGRAM_SCRIPT, videoPath, finalCaption], { timeout: 120000 });
        return { ok: true, platform, mode: 'direct_api', message: 'ส่งคลิปเข้า Telegram เรียบร้อยแล้ว', output: stdout.slice(0, 300) };
    }

    if (platform === 'webhook' || mode === 'webhook') {
        const whPort = ports.find((p) => p.key === 'webhook');
        const targetUrl = whPort?.webhookUrl;
        if (!targetUrl) throw httpError('ยังไม่ได้ตั้งค่า Webhook URL ในพอร์ต Custom API', 400);
        const payload = {
            source: 'homelab-flow-factory',
            platform,
            projectId: proj.id,
            title: proj.title,
            characterId: proj.characterId,
            productId: proj.productId,
            productName: prod?.name || null,
            tiktokUrl: prod?.tiktokUrl || null,
            shopeeUrl: prod?.shopeeUrl || null,
            caption: finalCaption,
            videoUrl: publicVideoUrl,
            downloadUrl: publicVideoUrl ? `${publicVideoUrl}?download=1` : null,
            dispatchedAt: new Date().toISOString(),
        };
        const resp = await postJsonWebhook(targetUrl, payload, whPort.webhookHeaderName, whPort.webhookSecret);
        return { ok: resp.statusCode >= 200 && resp.statusCode < 300, platform, mode: 'webhook', statusCode: resp.statusCode, response: resp.body };
    }

    if (mode === 'browser_vision' && port.uploadUrl) {
        await execFileAsync(LAB_BROWSER_BIN, ['open', port.uploadUrl, '--shared-auth'], { timeout: 30000 }).catch(() => {});
        return {
            ok: true,
            platform,
            mode: 'browser_vision',
            uploadUrl: port.uploadUrl,
            videoUrl: publicVideoUrl,
            downloadUrl: publicVideoUrl ? `${publicVideoUrl}?download=1` : null,
            caption: finalCaption,
            message: `เปิดหน้าอัปโหลด ${port.name} แล้ว — คัดลอกแคปชันและอัปโหลดไฟล์คลิปได้เลย`,
        };
    }

    // Default: Export Kit
    return {
        ok: true,
        platform,
        mode: 'export_kit',
        uploadUrl: port.uploadUrl,
        videoUrl: publicVideoUrl,
        downloadUrl: publicVideoUrl ? `${publicVideoUrl}?download=1` : null,
        caption: finalCaption,
        productLink: platform === 'shopee' ? (prod?.shopeeUrl || '') : (prod?.tiktokUrl || ''),
        message: `สร้างชุด Export Kit สำหรับ ${port.name} เรียบร้อย`,
    };
}

// -----------------------------------------------------------------------------
// Safe File Resolution (with Range streaming support in server.js)
// -----------------------------------------------------------------------------
async function resolveSafeFile(relPath) {
    const cleanRel = decodeURIComponent(String(relPath || '')).replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('..')) return null;
    const rootResolved = path.resolve(OUT_ROOT);
    const full = path.resolve(rootResolved, cleanRel);
    if (!full.startsWith(rootResolved + path.sep)) return null;
    try {
        const st = await fsp.stat(full);
        if (!st.isFile()) return null;
        const ext = path.extname(full).toLowerCase();
        return {
            filePath: full,
            filename: path.basename(full),
            size: st.size,
            mime: MIME_MAP[ext] || 'application/octet-stream',
        };
    } catch (_) {
        return null;
    }
}

async function getStatus() {
    const [characters, products, projects, credits, ports] = await Promise.all([
        listCharacters(),
        listProducts(),
        listProjects(),
        getCachedCredits(),
        listPorts(),
    ]);
    return {
        ok: true,
        activeJob,
        credits,
        stats: {
            totalCharacters: characters.length,
            readyCharacters: characters.filter((c) => c.ready).length,
            totalProducts: products.length,
            totalProjects: projects.length,
            readyProjects: projects.filter((p) => p.rawVideoUrl || p.finalVideoUrl).length,
            enabledPorts: ports.filter((p) => p.enabled).length,
        },
    };
}

module.exports = {
    OUT_ROOT,
    BUILTIN_CHARACTERS,
    DURATION_PLANS,
    getStatus,
    getCachedCredits,
    refreshCredits,
    listCharacters,
    createCharacter,
    updateCharacter,
    deleteCharacter,
    generateCharacterSheets,
    listProducts,
    createProduct,
    updateProduct,
    deleteProduct,
    cleanProductRef,
    listProjects,
    createProject,
    updateProject,
    deleteProject,
    runProjectDryRun,
    runProjectGenerate,
    runProjectExtend,
    listPorts,
    savePort,
    generateCommerceCaption,
    dispatchPublish,
    resolveSafeFile,
};
