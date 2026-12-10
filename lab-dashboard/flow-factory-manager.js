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

const OUT_ROOT = process.env.FLOW_FACTORY_OUTPUT_DIR || '/home/dev/.gemini/outputs/flow-factory';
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
const THAI_FONT_PATH = '/home/dev/.local/share/motion-studio/public/fonts/NotoSansThai-Bold.ttf';
const AUDIO_ASSETS_DIR = '/home/dev/.local/share/motion-studio/assets/audio';
const OFFLOAD_STAGE_ROOT = process.env.FLOW_FACTORY_OFFLOAD_DIR || '/home/dev/.gemini/outputs/offload';

const MIME_MAP = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.srt': 'text/plain; charset=utf-8',
    '.ass': 'text/plain; charset=utf-8',
};

let activeJob = null;
let activeChild = null;
let lastCompletedJob = null;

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
        let child = null;
        const jobToken = activeJob;
        child = execFile(bin, args, {
            maxBuffer: 16 * 1024 * 1024,
            timeout: opts.timeout || 300000,
            env: {
                ...process.env,
                PATH: `/home/dev/.local/bin:/usr/local/bin:/usr/bin:/bin:${process.env.PATH || ''}`,
            },
        }, (err, stdout, stderr) => {
            if (activeChild === child) activeChild = null;
            const out = String(stdout || '').trim();
            const errText = String(stderr || '').trim();
            if (err) {
                err.stdout = out;
                err.stderr = errText;
                const parsedErr = parseLastJson(out);
                const cleanMsg = (parsedErr && (parsedErr.error || parsedErr.message)) || errText;
                if (jobToken && jobToken.cancelled) {
                    const cancelErr = httpError('ยกเลิกงานที่กำลังทำงานอยู่แล้ว', 499);
                    cancelErr.cancelled = true;
                    return reject(cancelErr);
                }
                if (cleanMsg && (!err.message || err.message.startsWith('Command failed:'))) {
                    err.message = cleanMsg.split('\n').slice(0, 3).join(' ').slice(0, 320);
                }
                return reject(err);
            }
            resolve({ stdout: out, stderr: errText });
        });
        if (activeJob) activeChild = child;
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

function acquireLock(kind, targetId, label, extra = {}) {
    if (activeJob) {
        throw httpError(`กำลังทำงาน "${activeJob.label}" อยู่ กรุณารอสักครู่แล้วลองใหม่`, 409);
    }
    activeJob = {
        id: genId('job'),
        kind,
        targetId,
        label,
        startedAt: new Date().toISOString(),
        ...extra,
    };
    return activeJob;
}

function updateLockProgress(jobToken, patch = {}) {
    if (jobToken && activeJob === jobToken) {
        Object.assign(activeJob, patch);
    }
}

function releaseLock(jobToken) {
    if (!jobToken || activeJob === jobToken) {
        activeJob = null;
        activeChild = null;
    }
}

function cancelActiveJob() {
    if (!activeJob) {
        return { ok: true, cancelled: false, message: 'ไม่มีงานที่กำลังรันอยู่' };
    }
    const prev = { ...activeJob };
    activeJob.cancelled = true;
    const child = activeChild;
    releaseLock(activeJob);
    if (child && !child.killed) {
        try { child.kill('SIGTERM'); } catch (_) {}
        setTimeout(() => {
            try {
                if (!child.killed) child.kill('SIGKILL');
            } catch (_) {}
        }, 1500).unref();
    }
    return { ok: true, cancelled: true, job: prev };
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

    const jobToken = acquireLock('character-sheets', safeId, `สร้างแผ่นล็อกหน้าตัวละคร ${char.name} (ฟรี 0 เครดิต)`);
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
        releaseLock(jobToken);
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

    const jobToken = acquireLock('clean-product', safeId, `คลีนรูปสินค้า ${prod.name} ด้วย Nano Banana 3 (ฟรี 0 เครดิต)`);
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
        releaseLock(jobToken);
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
    const jobToken = acquireLock('credits', 'credits', 'ตรวจสอบยอดเครดิต Google Flow');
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
        releaseLock(jobToken);
    }
}

// -----------------------------------------------------------------------------
// Flow Video Projects, Story Mode & Credit-Guarded Pipeline
// -----------------------------------------------------------------------------
const DURATION_PLANS = {
    15: { label: '15 วินาที (ช็อตเดียว)', baseSec: 15, extends: [], estCredits: 60 },
    20: { label: '20 วินาที (10 + 10 วิ · คุ้มสุด)', baseSec: 10, extends: [10], estCredits: 60 },
    25: { label: '25 วินาที (10 + 10 + 5 วิ)', baseSec: 10, extends: [10, 5], estCredits: 75 },
    30: { label: '30 วินาทีเต็ม (10 + 10 + 10 วิ)', baseSec: 10, extends: [10, 10], estCredits: 90 },
};

const STORY_GENRES = {
    transformation: {
        key: 'transformation',
        label: 'เปลี่ยนแปลงตัวเอง 30 วัน (Before → After)',
        defaultLockScope: 'face_only',
        ttsStyle: 'storytelling',
        bgmPreset: 'story_cinematic',
    },
    drama: {
        key: 'drama',
        label: 'ละครสั้น / ดราม่าชวนติดตาม',
        defaultLockScope: 'face_body',
        ttsStyle: 'storytelling',
        bgmPreset: 'story_cinematic',
    },
    cartoon: {
        key: 'cartoon',
        label: 'การ์ตูน 3D เล่าเรื่อง / นิทาน',
        defaultLockScope: 'face_body',
        ttsStyle: 'storytelling',
        bgmPreset: 'dawn_ambient',
    },
    motivation: {
        key: 'motivation',
        label: 'แรงบันดาลใจ / พลังบวก',
        defaultLockScope: 'face_body',
        ttsStyle: 'warm',
        bgmPreset: 'story_cinematic',
    },
    comedy: {
        key: 'comedy',
        label: 'คอมเมดี้ / สายฮาหักมุม',
        defaultLockScope: 'face_body',
        ttsStyle: 'explainer',
        bgmPreset: 'warm_tech',
    },
};

const STORY_PRESETS = [
    {
        id: 'leo-weight-loss-30d',
        label: 'น้องลีโอ คนอ้วน ลดน้ำหนัก 30 วัน (30 วิ)',
        title: 'น้องลีโอ ภารกิจลดน้ำหนัก 30 วัน (Before → After)',
        characterId: 'char-kid-boy-leo',
        coCharacterId: null,
        storyGenre: 'transformation',
        lockScope: 'face_only',
        durationSec: 30,
        voice: 'gemini:Puck',
        bgmPreset: 'story_cinematic',
        sceneSetting: '3D Pixar-style animated warm suburban home bedroom with snacks and mirror at start, shifting to bright morning park jogging path and sunny healthy kitchen',
        storyPlot: 'Day 1: Chubby overweight version of Leo in his mint-sage zip-up hoodie fitting tightly, exhausted from climbing stairs and surrounded by snacks, looking determined to change. Middle: daily morning jogging in the park, choosing healthy meals, wiping sweat with grit. Day 30: visibly slimmer, fit, healthy, energetic Leo smiling proudly in the exact same hoodie now fitting comfortably.',
        thaiScript: 'วันที่ 1 ของน้องลีโอ จากเด็กติดขนมที่แค่เดินขึ้นบันไดก็เหนื่อยหอบแล้ว\nแต่วันนี้ลีโอตัดสินใจเปลี่ยนตัวเอง เริ่มตื่นเช้าไปวิ่ง เลือกกินของมีประโยชน์ และไม่ยอมแพ้\nครบ 30 วัน ผลลัพธ์เกินคาด ลีโอกลับมาแข็งแรง สดใส และมั่นใจกว่าเดิมเยอะเลย!',
        ctaText: 'EP.1 · ลดน้ำหนัก 30 วัน',
    },
    {
        id: 'mochi-cafe-comedy',
        label: 'น้องโมจิ 3D ป่วนคาเฟ่ (การ์ตูนสายฮา 20 วิ)',
        title: 'น้องโมจิ ชงกาแฟป่วนคาเฟ่',
        characterId: 'char-mascot-mochi',
        coCharacterId: null,
        storyGenre: 'cartoon',
        lockScope: 'face_body',
        durationSec: 20,
        voice: 'gemini:Zephyr',
        bgmPreset: 'dawn_ambient',
        sceneSetting: 'Cozy sunlit 3D stylized pastel café counter with espresso machine and pastry showcase',
        storyPlot: 'Cute round Mochi mascot tries making a giant latte cup, milk foam overflows everywhere with comedic wide-eyed panic, then cleverly turns the spilled foam into an adorable cat-shaped latte art masterpiece.',
        thaiScript: 'เมื่อน้องโมจิอยากโชว์สกิลบาริสต้าครั้งแรกในชีวิต\nฟองนมดันฟูล้นแก้วจนเลอะเต็มเคาน์เตอร์ แต่สุดท้ายพลิกวิกฤตเป็นลาเต้อาร์ตสุดน่ารักเฉยเลย!',
        ctaText: 'การ์ตูนสั้น · น้องโมจิ',
    },
    {
        id: 'pleng-tann-drama',
        label: 'พี่เพลง × พี่แทน ละครสั้นออฟฟิศ (30 วิ)',
        title: 'ละครสั้น: กาแฟแก้วสุดท้ายก่อนพรีเซนต์',
        characterId: 'char-thai-woman-pleng',
        coCharacterId: 'char-thai-man-tann',
        storyGenre: 'drama',
        lockScope: 'face_body',
        durationSec: 30,
        voice: 'gemini:Aoede',
        bgmPreset: 'story_cinematic',
        sceneSetting: 'Modern Bangkok glass office hallway and coffee corner in warm golden afternoon light',
        storyPlot: 'Pleng rushes through the office exhausted before an important client pitch and accidentally bumps into Tann carrying iced coffee; awkward tension melts into warmth as Tann hands her a fresh backup cup and gives an encouraging nod before the meeting.',
        thaiScript: 'ก่อนเข้าห้องประชุมสำคัญแค่ห้านาที พี่เพลงดันรีบจนเดินชนพี่แทนเต็มๆ\nนึกว่าจะโดนดุเรื่องกาแฟหก ที่ไหนได้พี่แทนยื่นแก้วสำรองให้พร้อมคำให้กำลังใจ\nบางทีความใจดีเล็กๆ ก็เปลี่ยนทั้งวันให้กลายเป็นวันที่ดีที่สุดได้นะ',
        ctaText: 'ละครสั้น 30 วิ',
    },
];

const VOICE_OPTIONS = [
    { id: 'gemini:Puck', label: 'Gemini · Puck (ชาย สดใส เล่าเรื่องสนุก)' },
    { id: 'gemini:Zephyr', label: 'Gemini · Zephyr (หญิง สดใส กระฉับกระเฉง)' },
    { id: 'gemini:Aoede', label: 'Gemini · Aoede (หญิง อบอุ่น นุ่มนวล เล่าเรื่อง)' },
    { id: 'gemini:Charon', label: 'Gemini · Charon (ชาย สุขุม นุ่มลึก สารคดี)' },
    { id: 'gemini:Kore', label: 'Gemini · Kore (หญิง ชัดถ้อยชัดคำ)' },
    { id: 'th-TH-PremwadeeNeural', label: 'Edge-TTS · Premwadee (หญิง ฟรี)' },
    { id: 'th-TH-NiwatNeural', label: 'Edge-TTS · Niwat (ชาย ฟรี)' },
];

const BGM_OPTIONS = [
    { id: 'auto_flow', label: 'ใช้เสียง/ดนตรีเดิมจาก Google Flow (ลดเสียงอัตโนมัติเมื่อพูด)' },
    { id: 'story_cinematic', label: 'ดนตรีเล่าเรื่อง / ซีนีมาติก (Story Cinematic)' },
    { id: 'dawn_ambient', label: 'ดนตรีอบอุ่น / การ์ตูนสดใส (Dawn Ambient)' },
    { id: 'warm_tech', label: 'ดนตรีโฆษณา / ทันสมัย (Warm Tech)' },
    { id: 'none', label: 'เฉพาะเสียงพากย์ไทย (ไม่มีดนตรีประกอบ)' },
];

function buildCharacterDirective(character, lockScope, roleLabel = 'Main Character') {
    if (!character) {
        return `${roleLabel}: expressive modern urban character in clean stylized attire.`;
    }
    if (lockScope === 'face_only') {
        return `${roleLabel} (FACE-ONLY LOCK — must keep 100% identical face, eyes, eyebrows, hairstyle, skin tone, and artistic style from the attached face turnaround reference sheet, while allowing body build and fullness to transform naturally across the story): ${character.identityPrompt}`;
    }
    return `${roleLabel} (must match the attached character turnaround reference sheet with 100% identical face, hairstyle, proportions, and outfit in every shot): ${character.identityPrompt}`;
}

function buildStoryVideoPrompt({ character, coCharacter, durationSec, storyGenre, lockScope, sceneSetting, hookIdea, storyPlot }) {
    const plan = DURATION_PLANS[durationSec] || DURATION_PLANS[30];
    const genreInfo = STORY_GENRES[storyGenre] || STORY_GENRES.transformation;
    const baseSec = plan.baseSec;
    const effectiveLock = lockScope || genreInfo.defaultLockScope || 'face_body';

    const mainCharText = buildCharacterDirective(character, effectiveLock, 'Main Character');
    const coCharText = coCharacter
        ? ` ${buildCharacterDirective(coCharacter, 'face_only', 'Co-Star Character (second attached face reference)')}`
        : '';

    const setting = sceneSetting || 'Cinematic warm sunlit modern setting with expressive camera movement, clean storytelling framing, and open lower-third space for Thai subtitles.';
    const plot = storyPlot || hookIdea || (
        genreInfo.key === 'transformation'
            ? '30-day inspiring self-transformation journey from an overweight struggling Day 1 state, through dedicated daily exercise and healthy habits, to a fit, confident, joyful Day 30 reveal.'
            : 'Engaging 3-act visual mini-drama with a clear emotional hook, rising turning point, and heartwarming memorable ending.'
    );

    let basePrompt;
    let extendPrompts;

    if (genreInfo.key === 'transformation') {
        if (plan.extends.length === 0) {
            basePrompt = `${baseSec}-second vertical 9:16 stylized cinematic storytelling montage. ${mainCharText}${coCharText} Setting: ${setting} Story Arc: ${plot} Shot 1 (0-4s) DAY 1 BEFORE — show the character visibly chubby/overweight, tired after climbing stairs or eyeing junk food, then looking into a mirror with quiet determination. Shot 2 (4-10s) EFFORT — quick uplifting montage of morning park jogging, healthy food, and determined sweat. Shot 3 (10-${baseSec}s) DAY 30 AFTER — visibly slimmer, fit, energetic version of the exact same face smiling proudly in warm golden light with clean bottom space for subtitles. Audio: emotional inspiring cinematic music with subtle natural SFX. Strictly NO on-screen text, NO subtitles, NO captions, NO watermarks, NO AI dialogue.`;
            extendPrompts = [];
        } else {
            basePrompt = `${baseSec}-second vertical 9:16 stylized storytelling Act 1 (Opening / Before State). ${mainCharText}${coCharText} Setting: ${setting} Overall Story: ${plot} Act 1 Action (0-${baseSec}s): Introduce the character in their "Before" state — visibly chubby and heavier build in the same signature outfit, feeling winded and sluggish amid snacks, pausing in front of a mirror and making a determined promise to change. Expressive cinematic lighting, smooth camera push-in, open bottom-third space for Thai subtitles. Audio: gentle emotional storytelling music with natural SFX. Strictly NO on-screen text, NO subtitles, NO captions, NO logos, NO AI dialogue.`;
            extendPrompts = plan.extends.map((extSec, i) => {
                if (i === 0 && plan.extends.length === 1) {
                    return `Continue seamlessly for ${extSec} more seconds as Act 2 & Finale (Effort to Day 30 Transformation). Story context: ${plot} Setting: ${setting} Keep the EXACT same character face, hairstyle, and visual style from the reference sheet, gradually transitioning from dedicated morning jogging and healthy eating to the final Day 30 reveal: noticeably slimmer, healthy, athletic build smiling triumphantly in warm golden sunlight with clean lower-third framing for Thai subtitles. Uplifting inspiring cinematic finale BGM, no on-screen text, no logos, no AI dialogue.`;
                }
                if (i === 0) {
                    return `Continue seamlessly for ${extSec} more seconds as Act 2 (Daily Effort & Turning Point). Story context: ${plot} Setting: ${setting} Keep the EXACT same character face, hairstyle, and visual style. Show a dynamic inspiring montage of daily morning jogging in a sunlit park, drinking water, choosing fresh colorful healthy meals, wiping sweat with gritty determination, already looking slightly leaner and more energetic. Uplifting rhythmic BGM, no on-screen text, no logos, no AI dialogue.`;
                }
                return `CUT TO A BRAND-NEW FINALE SCENE — DAY 30 AFTER REVEAL (${extSec}s). Do NOT repeat morning park jogging or eating salad. Place the character in a completely new bright modern rooftop terrace or sunlit studio viewpoint at golden hour, wearing their clean signature outfit, now visibly slim, fit, radiant, and healthy! Keep the EXACT same character face and hairstyle, stretching happily or celebrating their Day 30 transformation with proud confidence and open bottom-third space for Thai subtitles. Joyful inspiring finale BGM, no on-screen text, no logos, no AI dialogue. Setting note: ${setting} Story arc: ${plot}`;
            });
        }
    } else {
        const styleMood = genreInfo.key === 'cartoon'
            ? 'Expressive 3D animated storytelling short film with vibrant lighting and charming character acting'
            : (genreInfo.key === 'comedy'
                ? 'Playful lively vertical short comedy sketch with expressive reactions and comedic timing'
                : 'Cinematic vertical short drama film with warm emotional storytelling and expressive acting');

        if (plan.extends.length === 0) {
            basePrompt = `${baseSec}-second vertical 9:16 ${styleMood}. ${mainCharText}${coCharText} Setting: ${setting} Plot: ${plot} Shot 1 (0-4s) engaging opening hook establishing the character and situation. Shot 2 (4-10s) rising action and surprise turning point. Shot 3 (10-${baseSec}s) heartwarming or memorable resolution with expressive reaction and open bottom space for Thai subtitles. Audio: matching cinematic background music and natural SFX. Strictly NO on-screen text, NO subtitles, NO captions, NO logos, NO AI dialogue.`;
            extendPrompts = [];
        } else {
            basePrompt = `${baseSec}-second vertical 9:16 ${styleMood} — Act 1 (Setup & Hook). ${mainCharText}${coCharText} Setting: ${setting} Story Premise: ${plot} Act 1 (0-${baseSec}s): Establish the scene and characters naturally, hook the viewer immediately with the initial conflict or curiosity, expressive close-up facial acting, smooth stable camera, clean bottom-third framing for subtitles. Matching cinematic BGM and natural SFX. Strictly NO on-screen text, NO subtitles, NO captions, NO logos, NO AI dialogue.`;
            extendPrompts = plan.extends.map((extSec, i) => {
                if (i === 0 && plan.extends.length === 1) {
                    return `Continue seamlessly for ${extSec} more seconds as Act 2 & Resolution following this plot: ${plot} (Setting: ${setting}). Keep the exact same character(s), lighting, and world. Deliver the unexpected turning point and heartwarming/memorable finale, slow push-in on expressive reaction with clean lower-third space for Thai subtitles. Matching cinematic BGM, no on-screen text, no logos, no AI dialogue.`;
                }
                if (i === 0) {
                    return `Continue seamlessly for ${extSec} more seconds as Act 2 (Turning Point / Rising Action) following this plot: ${plot} (Setting: ${setting}). Keep the exact same character(s), outfits, and world. Escalate the story tension or key turning point with natural character interaction and smooth gimbal movement. Matching BGM, no on-screen text, no logos, no AI dialogue.`;
                }
                return `CUT TO A NEW SCENE — Act 3 (${extSec}s Climax & Emotional Resolution). Do NOT repeat the previous shot's action verbatim. Deliver a fresh, decisive payoff shot and warm closing reaction with open bottom-third space for Thai subtitles, keeping the exact same character(s) and world. Emotional finale BGM, no on-screen text, no logos, no AI dialogue. Completing plot: ${plot} (Setting: ${setting}).`;
            });
        }
    }

    const charLabel = character?.name || 'ตัวละครหลัก';
    const thaiScript = genreInfo.key === 'transformation'
        ? [
            `วันที่ 1 ของ${charLabel} จากจุดเริ่มต้นที่เหนื่อยง่ายและเกือบถอดใจ`,
            `แต่ตัดสินใจลุกขึ้นมาเปลี่ยนตัวเองทีละวัน ทั้งออกกำลังกายและดูแลสุขภาพ`,
            `ครบ 30 วัน ผลลัพธ์พิสูจน์แล้วว่าความพยายามไม่เคยทรยศใคร!`,
        ].join('\n')
        : [
            `เรื่องราวเริ่มต้นขึ้นเมื่อ${charLabel}ต้องเจอกับสถานการณ์ไม่คาดคิด`,
            `แต่จุดเปลี่ยนสำคัญก็ทำให้ทุกอย่างพลิกผันไปจากเดิม`,
            `บทสรุปครั้งนี้จะทำให้คุณยิ้มตามไม่รู้ตัวเลยล่ะ`,
        ].join('\n');

    return { basePrompt, extendPrompts, thaiScript, plan, genreInfo, effectiveLock };
}

function buildAutoVideoPrompt({ mode = 'ad', character, coCharacter, product, durationSec, storyGenre, lockScope, sceneSetting, hookIdea, storyPlot }) {
    if (mode === 'story') {
        return buildStoryVideoPrompt({
            character,
            coCharacter,
            durationSec,
            storyGenre,
            lockScope,
            sceneSetting,
            hookIdea,
            storyPlot,
        });
    }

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
    ].join('\n');

    return { basePrompt, extendPrompts, thaiScript, plan, genreInfo: null, effectiveLock: 'face_body' };
}

async function loadProjectsRaw() {
    await ensureDirs();
    const list = await readJsonSafe(PROJS_JSON, []);
    return Array.isArray(list) ? list : [];
}

function hydrateProject(p) {
    return {
        ...p,
        mode: p.mode || 'ad',
        storyGenre: p.storyGenre || null,
        lockScope: p.lockScope || 'face_body',
        bgmPreset: p.bgmPreset || 'auto_flow',
        ttsStyle: p.ttsStyle || (p.mode === 'story' ? 'storytelling' : 'explainer'),
        burnSubtitles: p.burnSubtitles !== false,
        autoPostProduce: p.autoPostProduce !== false,
        lastError: p.lastError || null,
        preflightUrl: p.preflightPath ? toRelFileUrl(p.preflightPath) : null,
        rawVideoUrl: p.rawVideoPath ? toRelFileUrl(p.rawVideoPath) : null,
        finalVideoUrl: p.finalVideoPath ? toRelFileUrl(p.finalVideoPath) : null,
        srtUrl: p.srtPath ? toRelFileUrl(p.srtPath) : null,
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

    const mode = body.mode === 'story' ? 'story' : 'ad';
    const character = body.characterId ? chars.find((c) => c.id === body.characterId) : null;
    const coCharacter = body.coCharacterId ? chars.find((c) => c.id === body.coCharacterId) : null;
    const product = body.productId ? prods.find((p) => p.id === body.productId) : null;
    const defaultDur = mode === 'story' ? 30 : 20;
    const durationSec = [15, 20, 25, 30].includes(Number(body.durationSec)) ? Number(body.durationSec) : defaultDur;
    const storyGenre = mode === 'story' && STORY_GENRES[body.storyGenre] ? body.storyGenre : (mode === 'story' ? 'transformation' : null);
    const lockScope = body.lockScope === 'face_only'
        ? 'face_only'
        : (body.lockScope === 'face_body'
            ? 'face_body'
            : (mode === 'story' && STORY_GENRES[storyGenre]?.defaultLockScope === 'face_only' ? 'face_only' : 'face_body'));

    const auto = buildAutoVideoPrompt({
        mode,
        character,
        coCharacter,
        product,
        durationSec,
        storyGenre,
        lockScope,
        sceneSetting: body.sceneSetting,
        hookIdea: body.hookIdea,
        storyPlot: body.storyPlot,
    });

    const id = genId('flow');
    await fsp.mkdir(path.join(PROJS_DIR, id), { recursive: true });

    const fallbackTitle = mode === 'story'
        ? `${character?.name || 'เรื่องเล่า'} · ${STORY_GENRES[storyGenre]?.label?.split(' ')[0] || 'Story'}`
        : `${product?.name || 'คลิปโฆษณา'} × ${character?.name || 'Flow Ad'}`;

    const proj = {
        id,
        mode,
        storyGenre,
        lockScope,
        title: String(body.title || fallbackTitle).trim(),
        characterId: character ? character.id : null,
        characterName: character ? character.name : null,
        coCharacterId: coCharacter ? coCharacter.id : null,
        coCharacterName: coCharacter ? coCharacter.name : null,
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
        ctaText: body.ctaText !== undefined
            ? String(body.ctaText).trim()
            : (mode === 'story' ? '' : 'กดปัดตะกร้าด้านล่างเลย 🛒'),
        voice: String(body.voice || (mode === 'story' ? 'gemini:Puck' : 'gemini:Zephyr')).trim(),
        ttsStyle: String(body.ttsStyle || auto.genreInfo?.ttsStyle || (mode === 'story' ? 'storytelling' : 'explainer')).trim(),
        bgmPreset: String(body.bgmPreset || auto.genreInfo?.bgmPreset || 'auto_flow').trim(),
        burnSubtitles: body.burnSubtitles !== false,
        autoPostProduce: body.autoPostProduce !== false,
        lastError: null,
        status: 'draft', // draft | dry_run_ok | generated | extended | post_ready
        flowProjectUrl: null,
        dryRun: null,
        extendDryRun: null,
        extendStepDone: 0,
        creditsSpent: 0,
        preflightPath: null,
        rawVideoPath: null,
        finalVideoPath: null,
        srtPath: null,
        ttsCost: null,
        postProduceInfo: null,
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
    const fields = ['title', 'mode', 'storyGenre', 'lockScope', 'basePrompt', 'thaiScript', 'ctaText', 'voice', 'ttsStyle', 'bgmPreset', 'resolution', 'flowProjectUrl'];
    for (const f of fields) {
        if (body[f] !== undefined) cur[f] = String(body[f]).trim();
    }
    if (body.burnSubtitles !== undefined) {
        cur.burnSubtitles = !!body.burnSubtitles;
    }
    if (body.autoPostProduce !== undefined) {
        cur.autoPostProduce = !!body.autoPostProduce;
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
    const chars = await loadCharactersRaw();

    if (proj.characterId) {
        const ch = chars.find((c) => c.id === proj.characterId);
        if (ch) {
            const h = hydrateCharacter(ch);
            if (h.hasFaceSheet) refs.push(ch.faceSheetPath || path.join(CHARS_DIR, ch.id, 'face_sheet.png'));
            if (proj.lockScope !== 'face_only' && h.hasBodySheet) {
                refs.push(ch.bodySheetPath || path.join(CHARS_DIR, ch.id, 'body_sheet.png'));
            }
        }
    }

    if (proj.coCharacterId && refs.length < 3) {
        const co = chars.find((c) => c.id === proj.coCharacterId);
        if (co) {
            const hCo = hydrateCharacter(co);
            if (hCo.hasFaceSheet) refs.push(co.faceSheetPath || path.join(CHARS_DIR, co.id, 'face_sheet.png'));
            if (proj.lockScope !== 'face_only' && refs.length < 3 && hCo.hasBodySheet && !proj.productId) {
                refs.push(co.bodySheetPath || path.join(CHARS_DIR, co.id, 'body_sheet.png'));
            }
        }
    }

    if (proj.productId && refs.length < 3) {
        const prods = await loadProductsRaw();
        const pr = prods.find((p) => p.id === proj.productId);
        if (pr) {
            const h = hydrateProduct(pr);
            if (h.bestRefPath) refs.push(h.bestRefPath);
        }
    }
    return refs.slice(0, 3); // Flow Ingredients supports up to 3 refs cleanly
}

function calcStepMaxCredits(sec, resolution = '720p', isExtend = false) {
    const s = Math.max(3, Number(sec) || 10);
    const cost720 = isExtend ? s * 3 : (s <= 10 ? s * 3 : 30 + (s - 10) * 6);
    return resolution === '360p' ? Math.max(1, Math.ceil(cost720 / 3)) : cost720;
}

function planRemainingSteps(proj, opts = {}) {
    const res = proj.resolution || '720p';
    const hasBase = !!(proj.flowProjectUrl && proj.rawVideoPath && fileExistsSync(proj.rawVideoPath));
    const extendPlan = Array.isArray(proj.extendPlan) ? proj.extendPlan : [];
    const doneExt = Math.max(0, Number(proj.extendStepDone) || 0);
    const remainingExtends = extendPlan.slice(doneExt);
    const scriptText = String(opts.thaiScript !== undefined ? opts.thaiScript : (proj.thaiScript || '')).trim();
    const wantPost = opts.autoPostProduce !== undefined ? !!opts.autoPostProduce : (proj.autoPostProduce !== false);
    const hasFinal = !!(proj.finalVideoPath && fileExistsSync(proj.finalVideoPath));
    const willPostProduce = wantPost && !!scriptText && (!hasBase || remainingExtends.length > 0 || !hasFinal || !!opts.forcePostProduce);

    const steps = [];
    let maxTotalCredits = 0;
    if (!hasBase) {
        const baseSec = proj.baseSec || 10;
        const baseBudget = (proj.dryRun && proj.dryRun.ok && Number(proj.dryRun.liveCost) > 0)
            ? Number(proj.dryRun.liveCost)
            : calcStepMaxCredits(baseSec, res, false);
        steps.push({ kind: 'base', sec: baseSec, maxCredits: baseBudget, label: `เจนช่วงแรก ${baseSec} วิ` });
        maxTotalCredits += baseBudget;
    }
    remainingExtends.forEach((extSec, offset) => {
        const stepIdx = doneExt + offset;
        const extBudget = calcStepMaxCredits(extSec, res, true);
        steps.push({ kind: 'extend', stepIdx, sec: extSec, maxCredits: extBudget, label: `ต่อ Extend #${stepIdx + 1} (+${extSec} วิ)` });
        maxTotalCredits += extBudget;
    });
    if (willPostProduce) {
        steps.push({ kind: 'post', maxCredits: 0, label: 'พากย์เสียงไทย + ฝังซับไตเติล' });
    }
    return {
        steps,
        needsBase: !hasBase,
        remainingExtends,
        willPostProduce,
        maxTotalCredits,
    };
}

async function saveProjectPatch(safeId, mutatorFn) {
    const list = await loadProjectsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const updated = await mutatorFn(list[idx]);
    updated.updatedAt = new Date().toISOString();
    list[idx] = updated;
    await writeJsonAtomic(PROJS_JSON, list);
    return updated;
}

async function generateQaSheet(videoPath, projDir, execFn = execFileAsync) {
    const sheetPath = path.join(projDir, 'qa_sheet.jpg');
    try {
        let fps = 1;
        try {
            const info = await probeMediaInfo(videoPath);
            if (info && info.durationSec > 1) {
                fps = Math.max(0.1, Math.min(2, 9.6 / info.durationSec));
            }
        } catch (_) {
            fps = 1;
        }
        await execFn('nice', [
            '-n', '15', 'ffmpeg', '-y', '-v', 'error', '-threads', '2',
            '-i', videoPath, '-vf', `fps=${fps.toFixed(4)},scale=220:-1,tile=5x2`, '-frames:v', '1', sheetPath,
        ], { timeout: 45000 });
        return fileExistsSync(sheetPath) ? sheetPath : null;
    } catch (_) {
        return null;
    }
}

async function executeBaseGenerate(proj, maxCredits, execFn = execFileAsync) {
    const safeId = proj.id;
    const refs = await collectProjectRefs(proj);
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

    const { stdout } = await execFn(GOOGLE_FLOW_BIN, args, { timeout: 600000 });
    const parsed = parseLastJson(stdout) || {};
    const savedPath = parsed.outputPath || parsed.file || outMp4;
    let rawVideoPath = proj.rawVideoPath || null;
    let qaSheetPath = proj.qaSheetPath || null;
    if (fileExistsSync(savedPath)) {
        if (path.resolve(savedPath) !== path.resolve(outMp4)) {
            await fsp.copyFile(savedPath, outMp4);
        }
        rawVideoPath = outMp4;
        qaSheetPath = (await generateQaSheet(outMp4, projDir, execFn)) || qaSheetPath;
    }

    const updated = await saveProjectPatch(safeId, (cur) => {
        if (parsed.projectUrl) cur.flowProjectUrl = parsed.projectUrl;
        if (rawVideoPath) cur.rawVideoPath = rawVideoPath;
        if (qaSheetPath) cur.qaSheetPath = qaSheetPath;
        cur.creditsSpent = (cur.creditsSpent || 0) + (Number(parsed.liveCost) || maxCredits);
        cur.status = 'generated';
        cur.lastError = null;
        return cur;
    });
    return { project: updated, cli: parsed };
}

async function executeExtendStep(proj, stepIdx, extSec, extPrompt, isDryRun, maxCredits, execFn = execFileAsync) {
    const safeId = proj.id;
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
        args.push('--max-credits', String(maxCredits), '-o', outMp4);
    }

    const { stdout } = await execFn(GOOGLE_FLOW_BIN, args, { timeout: 600000 });
    const parsed = parseLastJson(stdout) || {};

    if (isDryRun) {
        const updated = await saveProjectPatch(safeId, (cur) => {
            cur.extendDryRun = {
                durationSec: extSec,
                liveCost: parsed.liveCost ?? extSec * 3,
                checkedAt: new Date().toISOString(),
                ok: parsed.ok !== false,
            };
            return cur;
        });
        return { project: updated, cli: parsed };
    }

    const savedPath = parsed.outputPath || parsed.file || outMp4;
    let rawVideoPath = proj.rawVideoPath || null;
    let qaSheetPath = proj.qaSheetPath || null;
    if (fileExistsSync(savedPath)) {
        const rawMain = path.join(projDir, 'raw.mp4');
        await fsp.copyFile(savedPath, rawMain);
        rawVideoPath = rawMain;
        qaSheetPath = (await generateQaSheet(rawMain, projDir, execFn)) || qaSheetPath;
    }

    const updated = await saveProjectPatch(safeId, (cur) => {
        if (rawVideoPath) cur.rawVideoPath = rawVideoPath;
        if (qaSheetPath) cur.qaSheetPath = qaSheetPath;
        cur.extendStepDone = stepIdx + 1;
        cur.creditsSpent = (cur.creditsSpent || 0) + (Number(parsed.liveCost) || maxCredits);
        cur.extendDryRun = null;
        cur.status = 'extended';
        cur.lastError = null;
        return cur;
    });
    return { project: updated, cli: parsed };
}

async function runProjectDryRun(id) {
    const safeId = validateId(id, 'Project ID');
    const list = await loadProjectsRaw();
    const idx = list.findIndex((p) => p.id === safeId);
    if (idx === -1) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const proj = list[idx];
    const refs = await collectProjectRefs(proj);

    const jobToken = acquireLock('dry-run', safeId, `Dry-Run เช็กราคาและภาพก่อนเจน (${proj.title})`);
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

        let preflightPath = proj.preflightPath || null;
        if (parsed.preflightScreenshot && fileExistsSync(parsed.preflightScreenshot)) {
            const destShot = path.join(projDir, 'preflight.png');
            await fsp.copyFile(parsed.preflightScreenshot, destShot);
            preflightPath = destShot;
        }

        const updated = await saveProjectPatch(safeId, (cur) => {
            if (preflightPath) cur.preflightPath = preflightPath;
            if (parsed.projectUrl) cur.flowProjectUrl = parsed.projectUrl;
            cur.dryRun = {
                liveCost: parsed.liveCost ?? parsed.cost ?? cur.estCredits,
                settingsChip: parsed.settingsChip || null,
                refsAttached: parsed.refsAttached ?? refs.length,
                checkedAt: new Date().toISOString(),
                ok: parsed.ok !== false,
            };
            cur.status = 'dry_run_ok';
            cur.lastError = null;
            return cur;
        });
        return { ok: true, project: hydrateProject(updated), cli: parsed };
    } finally {
        releaseLock(jobToken);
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

    const jobToken = acquireLock('generate', safeId, `กำลังเจนวิดีโอ Google Flow (${proj.title}) — เพดาน ${maxCredits} เครดิต`);
    try {
        const res = await executeBaseGenerate(proj, maxCredits);
        return { ok: true, project: hydrateProject(res.project), cli: res.cli };
    } finally {
        releaseLock(jobToken);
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

    let maxCredits = 0;
    if (!isDryRun) {
        maxCredits = Number(body.confirmedMaxCredits);
        if (!Number.isFinite(maxCredits) || maxCredits <= 0 || maxCredits > 60) {
            throw httpError('กรุณายืนยันเพดานเครดิต Extend (--max-credits) ก่อนรันจริง', 400);
        }
    }

    const jobToken = acquireLock(isDryRun ? 'extend-dry-run' : 'extend', safeId, `${isDryRun ? 'Dry-Run ' : ''}Extend +${extSec}วิ (${proj.title})`);
    try {
        const res = await executeExtendStep(proj, stepIdx, extSec, extPrompt, isDryRun, maxCredits);
        return { ok: true, project: hydrateProject(res.project), cli: res.cli };
    } finally {
        releaseLock(jobToken);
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

// -----------------------------------------------------------------------------
// Post-Production: Thai TTS + Synced ASS Subtitles + Worker-Offloaded Mix
// -----------------------------------------------------------------------------
function segmentThaiAndWords(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        const seg = new Intl.Segmenter('th', { granularity: 'word' });
        const out = [];
        for (const item of seg.segment(clean)) {
            if (item.segment) out.push(item.segment);
        }
        return out;
    }
    return clean.split(/(?=\s)|(?<=\s)/);
}

function splitTextToSubtitleChunks(text, maxChars = 34) {
    const tokens = segmentThaiAndWords(text);
    if (tokens.length === 0) return [];
    const chunks = [];
    let cur = '';
    for (const tok of tokens) {
        if (!cur) {
            const trimmed = tok.trimStart();
            if (!trimmed) continue;
            if (trimmed.length <= maxChars) {
                cur = trimmed;
            } else {
                const graphemes = Array.from(trimmed);
                for (let i = 0; i < graphemes.length; i += maxChars) {
                    chunks.push(graphemes.slice(i, i + maxChars).join(''));
                }
            }
        } else if ((cur.length + tok.length) <= maxChars) {
            cur += tok;
        } else {
            const flushed = cur.trim();
            if (flushed) chunks.push(flushed);
            const trimmed = tok.trimStart();
            if (!trimmed) {
                cur = '';
            } else if (trimmed.length <= maxChars) {
                cur = trimmed;
            } else {
                cur = '';
                const graphemes = Array.from(trimmed);
                for (let i = 0; i < graphemes.length; i += maxChars) {
                    chunks.push(graphemes.slice(i, i + maxChars).join(''));
                }
            }
        }
    }
    if (cur.trim()) chunks.push(cur.trim());
    return chunks.map((t) => ({ text: t, highlight: '' }));
}

function splitThaiScriptIntoScenes(thaiScript) {
    const rawLines = String(thaiScript || '')
        .split(/\r?\n+/)
        .map((s) => s.trim())
        .filter(Boolean);

    let segments = rawLines;
    if (segments.length === 1 && segments[0].length > 85) {
        const bySpace = segments[0].split(/\s{2,}|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
        if (bySpace.length > 1) segments = bySpace;
    }
    if (segments.length === 0) {
        throw httpError('กรุณากรอกบทพากย์ภาษาไทยก่อนสั่งพากย์เสียง', 400);
    }

    return segments.map((seg, idx) => ({
        id: `beat_${idx + 1}`,
        badge: `0${idx + 1}`,
        title: `ช่วงที่ ${idx + 1}`,
        narration: seg,
        subtitles: splitTextToSubtitleChunks(seg, 34),
        padAfterSec: idx === segments.length - 1 ? 0.35 : 0.25,
    }));
}

function fmtAssTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const whole = Math.floor(rem);
    const cs = Math.min(99, Math.round((rem - whole) * 100));
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text) {
    return String(text || '')
        .replace(/\\/g, '\\\\')
        .replace(/\{/g, '\\{')
        .replace(/\}/g, '\\}')
        .replace(/\r?\n/g, '\\N');
}

function buildAssSubtitles(cues, { videoDur, tempo = 1.0, ctaText = '', mode = 'ad' } = {}) {
    const scale = tempo > 1.001 ? 1.0 / tempo : 1.0;
    const maxDur = Math.max(1.0, Number(videoDur) || 15.0);

    const header = [
        '[Script Info]',
        'ScriptType: v4.00+',
        'PlayResX: 720',
        'PlayResY: 1280',
        'WrapStyle: 2',
        'ScaledBorderAndShadow: yes',
        '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        'Style: Sub,Noto Sans Thai,42,&H00FFFFFF,&H0000D7FF,&H00101218,&H90000000,-1,0,0,0,100,100,0,0,1,3.2,1.2,2,42,42,210,1',
        'Style: Badge,Noto Sans Thai,28,&H0012141A,&H00FFFFFF,&H00E8A838,&H00E8A838,-1,0,0,0,100,100,0,0,3,10,0,8,36,36,64,1',
        'Style: CtaPill,Noto Sans Thai,34,&H0012141A,&H00FFFFFF,&H0038A8E8,&H0038A8E8,-1,0,0,0,100,100,0,0,3,12,0,2,40,40,95,1',
        '',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ];

    const lines = [...header];
    for (const cue of (cues || [])) {
        const start = Math.max(0, Math.min(maxDur - 0.15, (Number(cue.startSec) || 0) * scale));
        const end = Math.max(start + 0.2, Math.min(maxDur, (Number(cue.endSec) || start + 0.8) * scale));
        const txt = escapeAssText(String(cue.text || '').trim());
        if (!txt) continue;
        lines.push(`Dialogue: 0,${fmtAssTime(start)},${fmtAssTime(end)},Sub,,0,0,0,,${txt}`);
    }

    const badge = String(ctaText || '').trim();
    if (badge) {
        const styleName = mode === 'story' ? 'Badge' : 'CtaPill';
        lines.push(`Dialogue: 1,${fmtAssTime(0)},${fmtAssTime(maxDur)},${styleName},,0,0,0,,${escapeAssText(badge)}`);
    }

    return lines.join('\n') + '\n';
}

async function probeMediaInfo(mediaPath) {
    const { stdout } = await execFileAsync('ffprobe', [
        '-v', 'error',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        mediaPath,
    ], { timeout: 30000 });
    const parsed = JSON.parse(stdout || '{}');
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const aStream = streams.find((s) => s.codec_type === 'audio');
    const durationSec = parseFloat(parsed.format?.duration || vStream?.duration || '0') || 0;
    return {
        durationSec,
        width: Number(vStream?.width) || 720,
        height: Number(vStream?.height) || 1280,
        hasAudio: !!aStream,
    };
}

function quoteWinArg(arg) {
    const s = String(arg || '');
    if (!s || /[\s";[\](),'*&|<>^=]/.test(s)) {
        return `"${s.replace(/"/g, '\\"')}"`;
    }
    return s;
}

function quotePosixArg(arg) {
    return `'${String(arg || '').replace(/'/g, "'\\''")}'`;
}

async function executePostProduce(proj, body = {}, execFn = execFileAsync) {
    const safeId = proj.id;
    if (!proj.rawVideoPath || !fileExistsSync(proj.rawVideoPath)) {
        throw httpError('ยังไม่มีไฟล์วิดีโอจาก Google Flow (ต้องเจนวิดีโอก่อนพากย์เสียง)', 400);
    }

    const nextScript = body.thaiScript !== undefined ? String(body.thaiScript).trim() : proj.thaiScript;
    const voice = (body.voice !== undefined ? String(body.voice).trim() : proj.voice) || (proj.mode === 'story' ? 'gemini:Puck' : 'gemini:Zephyr');
    const ttsStyle = (body.ttsStyle !== undefined ? String(body.ttsStyle).trim() : proj.ttsStyle) || (proj.mode === 'story' ? 'storytelling' : 'explainer');
    const bgmPreset = (body.bgmPreset !== undefined ? String(body.bgmPreset).trim() : proj.bgmPreset) || 'auto_flow';
    const ctaText = body.ctaText !== undefined ? String(body.ctaText).trim() : (proj.ctaText || '');
    const burnSubtitles = body.burnSubtitles !== undefined ? !!body.burnSubtitles : (proj.burnSubtitles !== false);
    const scenes = splitThaiScriptIntoScenes(nextScript);

    let stageDir = null;
    let outOffloadDir = null;
    try {
        const projDir = path.join(PROJS_DIR, safeId);
        const ttsDir = path.join(projDir, 'tts_work');
        await fsp.mkdir(ttsDir, { recursive: true });

        const mediaInfo = await probeMediaInfo(proj.rawVideoPath);
        const videoDur = mediaInfo.durationSec > 0.5 ? mediaInfo.durationSec : (proj.durationSec || 15);

        const scriptSpec = {
            title: proj.title,
            fps: 30,
            width: mediaInfo.width || 720,
            height: mediaInfo.height || 1280,
            voice,
            ttsStyle,
            leadInSec: 0.25,
            holdEndSec: 0.35,
            scenes,
        };
        const scriptPath = path.join(ttsDir, 'script.json');
        await writeJsonAtomic(scriptPath, scriptSpec);

        let usedVoice = voice;
        let fallbackFrom = null;
        let ttsStdout = '';
        try {
            const res = await execFn(MOTION_STUDIO_BIN, [
                'tts', scriptPath,
                '-o', ttsDir,
                '--voice', voice,
                '--style', ttsStyle,
            ], { timeout: 360000 });
            ttsStdout = res.stdout;
        } catch (ttsErr) {
            if (voice.startsWith('gemini:')) {
                const isFemale = /Zephyr|Aoede|Kore/i.test(voice);
                const edgeVoice = isFemale ? 'th-TH-PremwadeeNeural' : 'th-TH-NiwatNeural';
                fallbackFrom = voice;
                usedVoice = edgeVoice;
                const fallbackScript = { ...scriptSpec, voice: edgeVoice };
                await writeJsonAtomic(scriptPath, fallbackScript);
                const res = await execFn(MOTION_STUDIO_BIN, [
                    'tts', scriptPath,
                    '-o', ttsDir,
                    '--voice', edgeVoice,
                    '--style', ttsStyle,
                ], { timeout: 120000 });
                ttsStdout = res.stdout;
            } else {
                throw ttsErr;
            }
        }
        const ttsSummary = parseLastJson(ttsStdout) || {};

        const timeline = await readJsonSafe(path.join(ttsDir, 'timeline.json'), null);
        const narrationPath = timeline?.narrationPath || path.join(ttsDir, 'narration_full.wav');
        if (!fileExistsSync(narrationPath)) {
            throw httpError('สร้างไฟล์เสียงพากย์ไม่สำเร็จ (ไม่พบ narration_full.wav)', 500);
        }

        const narrationDur = Number(timeline?.totalSec) || videoDur;
        const targetNarDur = Math.max(1.0, videoDur - 0.15);
        const tempo = narrationDur > targetNarDur ? Math.min(1.30, narrationDur / targetNarDur) : 1.0;

        // Build ASS subtitle file
        const assText = buildAssSubtitles(timeline?.cues || [], {
            videoDur,
            tempo,
            ctaText,
            mode: proj.mode || 'ad',
        });
        const assPath = path.join(ttsDir, 'subtitles.ass');
        await fsp.writeFile(assPath, assText, 'utf8');

        // Prepare staging dir for worker offload
        await fsp.mkdir(OFFLOAD_STAGE_ROOT, { recursive: true });
        const nonce = crypto.randomBytes(4).toString('hex');
        stageDir = path.join(OFFLOAD_STAGE_ROOT, `.stage_ff_${safeId}_${nonce}`);
        outOffloadDir = path.join(OFFLOAD_STAGE_ROOT, `.out_ff_${safeId}_${nonce}`);
        await fsp.mkdir(stageDir, { recursive: true });
        await fsp.mkdir(outOffloadDir, { recursive: true });

        const stagedInputs = [];
        const inVid = path.join(stageDir, 'in_video.mp4');
        await fsp.copyFile(proj.rawVideoPath, inVid);
        stagedInputs.push(inVid);

        const inNar = path.join(stageDir, 'in_narration.wav');
        await fsp.copyFile(narrationPath, inNar);
        stagedInputs.push(inNar);

        let bgmInputName = null;
        if (bgmPreset !== 'auto_flow' && bgmPreset !== 'none') {
            const candidateBgm = path.join(AUDIO_ASSETS_DIR, `bgm_${path.basename(bgmPreset)}.wav`);
            if (fileExistsSync(candidateBgm)) {
                bgmInputName = 'in_bgm.wav';
                const inBgm = path.join(stageDir, bgmInputName);
                await fsp.copyFile(candidateBgm, inBgm);
                stagedInputs.push(inBgm);
            }
        }

        if (burnSubtitles) {
            const inAss = path.join(stageDir, 'subtitles.ass');
            await fsp.copyFile(assPath, inAss);
            stagedInputs.push(inAss);
            if (fileExistsSync(THAI_FONT_PATH)) {
                const inFont = path.join(stageDir, 'NotoSansThai-Bold.ttf');
                await fsp.copyFile(THAI_FONT_PATH, inFont);
                stagedInputs.push(inFont);
            }
        }

        // Build FFmpeg filter_complex script
        const filterParts = [];
        const useOriginalAudio = bgmPreset === 'auto_flow' && mediaInfo.hasAudio;
        const usePresetBgm = !!bgmInputName;
        const hasAnyBgm = useOriginalAudio || usePresetBgm;

        const atempoFilter = tempo > 1.005 ? `,atempo=${tempo.toFixed(4)}` : '';
        const voChain = `[1:a]aformat=sample_rates=44100:channel_layouts=stereo${atempoFilter},apad=whole_dur=${videoDur.toFixed(3)},atrim=0:${videoDur.toFixed(3)},volume=1.10`;

        if (hasAnyBgm) {
            filterParts.push(`${voChain},asplit=2[vo][nkey]`);
            if (useOriginalAudio) {
                filterParts.push(`[0:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:${videoDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=0.32[bgmsrc]`);
            } else {
                const fadeOutStart = Math.max(0, videoDur - 1.8).toFixed(3);
                filterParts.push(`[2:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:${videoDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=0.16,afade=t=in:st=0:d=0.8,afade=t=out:st=${fadeOutStart}:d=1.8[bgmsrc]`);
            }
            filterParts.push('[bgmsrc][nkey]sidechaincompress=threshold=0.03:ratio=5:attack=20:release=350:makeup=1[bgmduck]');
            filterParts.push('[vo][bgmduck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95,loudnorm=I=-14:TP=-1.5:LRA=11[aout]');
        } else {
            filterParts.push(`${voChain},alimiter=limit=0.95,loudnorm=I=-14:TP=-1.5:LRA=11[aout]`);
        }

        if (burnSubtitles) {
            filterParts.push('[0:v]ass=subtitles.ass:fontsdir=.[vout]');
        }

        const fcPath = path.join(stageDir, 'fc.txt');
        await fsp.writeFile(fcPath, filterParts.join(';\n'), 'utf8');
        stagedInputs.push(fcPath);

        const ffArgs = ['-i', 'in_video.mp4', '-i', 'in_narration.wav'];
        if (bgmInputName) ffArgs.push('-stream_loop', '-1', '-i', bgmInputName);
        ffArgs.push('-filter_complex_script', 'fc.txt');
        ffArgs.push('-map', burnSubtitles ? '[vout]' : '0:v:0');
        ffArgs.push('-map', '[aout]');
        if (burnSubtitles) {
            ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p');
        } else {
            ffArgs.push('-c:v', 'copy');
        }
        ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', videoDur.toFixed(3));

        const posixArgs = ffArgs.map(quotePosixArg).join(' ');
        const winArgs = ffArgs.map(quoteWinArg).join(' ');
        const cmdPosix = `cd "$LAB_IN_DIR" && ffmpeg -y -hide_banner -v error ${posixArgs} "$LAB_OUT_DIR/final.mp4"`;
        const cmdWin = `cd /d "%LAB_IN_DIR%" && ffmpeg -y -hide_banner -v error ${winArgs} "%LAB_OUT_DIR%\\final.mp4"`;

        const ctlArgs = ['run', '--name', `flow-post-${safeId}`, '--requires', 'ffmpeg'];
        for (const si of stagedInputs) ctlArgs.push('--input', si);
        ctlArgs.push('--cmd-posix', cmdPosix, '--cmd-win', cmdWin, '--timeout', '360', '--out-dir', outOffloadDir, '--json');

        let offloadedNode = null;
        let renderedPath = path.join(outOffloadDir, 'final.mp4');

        try {
            const { stdout: ctlOut } = await execFn(AGENT_CTL_BIN, ctlArgs, { timeout: 420000 });
            const ctlSummary = parseLastJson(ctlOut) || {};
            offloadedNode = ctlSummary.node || 'worker';
        } catch (err) {
            if (err && err.code === 3) {
                // ONLY fallback when no worker node is online (exit code 3)
                const localFinal = path.join(outOffloadDir, 'final.mp4');
                const localCmd = [
                    '-n', '15', 'ffmpeg', '-y', '-hide_banner', '-v', 'error', '-threads', '2',
                    '-i', 'in_video.mp4', '-i', 'in_narration.wav',
                    ...(bgmInputName ? ['-stream_loop', '-1', '-i', bgmInputName] : []),
                    '-filter_complex_script', 'fc.txt',
                    '-map', burnSubtitles ? '[vout]' : '0:v:0',
                    '-map', '[aout]',
                    ...(burnSubtitles ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'] : ['-c:v', 'copy']),
                    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', videoDur.toFixed(3),
                    localFinal,
                ];
                await new Promise((resolve, reject) => {
                    execFile('nice', localCmd, { cwd: stageDir, timeout: 300000 }, (e) => (e ? reject(e) : resolve()));
                });
                offloadedNode = 'homelab-fallback';
                renderedPath = localFinal;
            } else {
                throw httpError(`Post-produce บนเครื่องลูกข่ายไม่สำเร็จ: ${err.stderr || err.message}`, 500);
            }
        }

        if (!fileExistsSync(renderedPath)) {
            throw httpError('ไม่พบไฟล์ final.mp4 หลังมิกซ์เสียงและฝังซับ', 500);
        }

        const finalDest = path.join(projDir, 'final.mp4');
        await fsp.copyFile(renderedPath, finalDest);
        const srtDest = fileExistsSync(path.join(ttsDir, 'subtitles.srt')) ? path.join(ttsDir, 'subtitles.srt') : null;
        const qaSheet = await generateQaSheet(finalDest, projDir, execFn);

        const updated = await saveProjectPatch(safeId, (cur) => {
            cur.thaiScript = nextScript;
            cur.voice = usedVoice;
            cur.ttsStyle = ttsStyle;
            cur.bgmPreset = bgmPreset;
            cur.ctaText = ctaText;
            cur.burnSubtitles = burnSubtitles;
            cur.finalVideoPath = finalDest;
            if (srtDest) cur.srtPath = srtDest;
            if (qaSheet) cur.qaSheetPath = qaSheet;
            cur.ttsCost = ttsSummary.ttsCost || timeline?.ttsCost || null;
            cur.postProduceInfo = {
                voice: usedVoice,
                fallbackFrom,
                ttsStyle,
                bgmPreset,
                burnSubtitles,
                tempo: Number(tempo.toFixed(3)),
                workerNode: offloadedNode,
                completedAt: new Date().toISOString(),
            };
            cur.status = 'post_ready';
            cur.lastError = null;
            return cur;
        });

        return { ok: true, project: hydrateProject(updated), workerNode: offloadedNode, ttsSummary };
    } finally {
        if (stageDir) await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
        if (outOffloadDir) await fsp.rm(outOffloadDir, { recursive: true, force: true }).catch(() => {});
    }
}

async function postProduceProject(id, body = {}) {
    const safeId = validateId(id, 'Project ID');
    const list = await loadProjectsRaw();
    const proj = list.find((p) => p.id === safeId);
    if (!proj) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    if (!proj.rawVideoPath || !fileExistsSync(proj.rawVideoPath)) {
        throw httpError('ยังไม่มีไฟล์วิดีโอจาก Google Flow (ต้องเจนวิดีโอก่อนพากย์เสียง)', 400);
    }

    const jobToken = acquireLock('post-produce', safeId, `พากย์เสียงไทย + ฝังซับ (${proj.title})`);
    try {
        return await executePostProduce(proj, body);
    } finally {
        releaseLock(jobToken);
    }
}

async function startProjectFullPipeline(id, body = {}, deps = {}) {
    const safeId = validateId(id, 'Project ID');
    const execFn = deps.execFn || execFileAsync;

    // Persist any inline prompt/script edits sent with run-all before planning
    let proj = await saveProjectPatch(safeId, (cur) => {
        if (body.basePrompt !== undefined) cur.basePrompt = String(body.basePrompt).trim();
        if (Array.isArray(body.extendPrompts)) cur.extendPrompts = body.extendPrompts.map((s) => String(s || '').trim());
        if (body.thaiScript !== undefined) cur.thaiScript = String(body.thaiScript).trim();
        if (body.voice !== undefined) cur.voice = String(body.voice).trim() || cur.voice;
        if (body.bgmPreset !== undefined) cur.bgmPreset = String(body.bgmPreset).trim() || cur.bgmPreset;
        if (body.ctaText !== undefined) cur.ctaText = String(body.ctaText).trim();
        if (body.burnSubtitles !== undefined) cur.burnSubtitles = !!body.burnSubtitles;
        if (body.autoPostProduce !== undefined) cur.autoPostProduce = !!body.autoPostProduce;
        cur.lastError = null;
        return cur;
    });

    const plan = planRemainingSteps(proj, body);
    if (plan.steps.length === 0) {
        return { ok: true, alreadyDone: true, project: hydrateProject(proj), plan };
    }
    if (body.confirmedMaxCredits !== undefined) {
        const cap = Number(body.confirmedMaxCredits);
        if (!Number.isFinite(cap) || cap < plan.maxTotalCredits) {
            throw httpError(`เพดานเครดิตที่ยืนยัน (${cap}) ต่ำกว่างบที่ต้องใช้สูงสุด (${plan.maxTotalCredits} เครดิต)`, 400);
        }
    }

    const totalSteps = plan.steps.length;
    const jobToken = acquireLock(
        'run-all',
        safeId,
        `[1/${totalSteps}] กำลังเริ่ม ${plan.steps[0].label} (${proj.title})`,
        { currentStep: 1, totalSteps, maxTotalCredits: plan.maxTotalCredits }
    );
    lastCompletedJob = null;

    const executeSequence = async () => {
        try {
            let curProj = proj;
            for (let i = 0; i < plan.steps.length; i += 1) {
                if (jobToken.cancelled) break;
                const step = plan.steps[i];
                const stepNum = i + 1;
                updateLockProgress(jobToken, {
                    currentStep: stepNum,
                    totalSteps,
                    label: `[${stepNum}/${totalSteps}] ${step.label} (${curProj.title})`,
                });

                if (step.kind === 'base') {
                    const r = await executeBaseGenerate(curProj, step.maxCredits, execFn);
                    curProj = r.project;
                } else if (step.kind === 'extend') {
                    const extPrompt = (curProj.extendPrompts && curProj.extendPrompts[step.stepIdx])
                        || 'Continue seamlessly with the same character, outfit, lighting, and setting.';
                    const r = await executeExtendStep(curProj, step.stepIdx, step.sec, extPrompt, false, step.maxCredits, execFn);
                    curProj = r.project;
                } else if (step.kind === 'post') {
                    const r = await executePostProduce(curProj, body, execFn);
                    curProj = r.project;
                }
            }

            if (!jobToken.cancelled) {
                lastCompletedJob = {
                    ok: true,
                    kind: 'run-all',
                    targetId: safeId,
                    title: curProj.title,
                    label: `เจนคลิปต่อเนื่อง "${curProj.title}" เสร็จครบทุกขั้นตอนแล้ว!`,
                    finishedAt: new Date().toISOString(),
                };
            }
            return curProj;
        } catch (err) {
            const msg = err?.message || 'เกิดข้อผิดพลาดระหว่างรันต่อเนื่อง';
            await saveProjectPatch(safeId, (cur) => {
                cur.lastError = msg;
                return cur;
            }).catch(() => {});
            if (!jobToken.cancelled) {
                lastCompletedJob = {
                    ok: false,
                    kind: 'run-all',
                    targetId: safeId,
                    title: proj.title,
                    error: msg,
                    finishedAt: new Date().toISOString(),
                };
            }
            throw err;
        } finally {
            releaseLock(jobToken);
        }
    };

    if (deps.sync) {
        const finalProj = await executeSequence();
        return { ok: true, started: true, completed: true, project: hydrateProject(finalProj), plan };
    }

    // Fire-and-forget in background so HTTP never times out; UI polls /api/flow-factory/status
    executeSequence().catch(() => {});
    return {
        ok: true,
        started: true,
        project: hydrateProject(proj),
        activeJob: { ...jobToken },
        plan,
    };
}

async function generateCommerceCaption({ projectId, platform }) {
    const projs = await loadProjectsRaw();
    const proj = projs.find((p) => p.id === projectId);
    if (!proj) throw httpError('ไม่พบโปรเจกต์นี้', 404);
    const prods = await loadProductsRaw();
    const prod = proj.productId ? prods.find((p) => p.id === proj.productId) : null;
    const ports = await loadPortsRaw();
    const port = ports.find((p) => p.key === platform) || ports[0];

    if (proj.mode === 'story') {
        const snippet = String(proj.thaiScript || '').replace(/\s+/g, ' ').trim().slice(0, 180);
        const genreTags = proj.storyGenre === 'transformation'
            ? '#เปลี่ยนแปลงตัวเอง #ลดน้ำหนัก #BeforeAfter #แรงบันดาลใจ #เรื่องเล่า30วิ'
            : (proj.storyGenre === 'cartoon'
                ? '#การ์ตูน3D #อนิเมชั่น #นิทานสั้น #เรื่องเล่า #TikTokStories'
                : '#ละครสั้น #ซีรีส์สั้น #เรื่องเล่า #คลิปสั้น #Reels #Shorts');
        const caption = [
            `🎬 ${proj.title}`,
            snippet ? `💬 ${snippet}` : '',
            '✨ กดติดตามไว้ดูตอนต่อไปกันนะ!',
            genreTags,
        ].filter(Boolean).join('\n');

        return {
            ok: true,
            platform,
            caption,
            productLink: '',
            hashtags: genreTags,
        };
    }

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
        lastCompletedJob,
        credits,
        storyGenres: Object.values(STORY_GENRES),
        storyPresets: STORY_PRESETS,
        voiceOptions: VOICE_OPTIONS,
        bgmOptions: BGM_OPTIONS,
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
    STORY_GENRES,
    STORY_PRESETS,
    VOICE_OPTIONS,
    BGM_OPTIONS,
    getStatus,
    cancelActiveJob,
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
    collectProjectRefs,
    buildAutoVideoPrompt,
    buildStoryVideoPrompt,
    splitThaiScriptIntoScenes,
    buildAssSubtitles,
    calcStepMaxCredits,
    planRemainingSteps,
    runProjectDryRun,
    runProjectGenerate,
    runProjectExtend,
    postProduceProject,
    startProjectFullPipeline,
    listPorts,
    savePort,
    generateCommerceCaption,
    dispatchPublish,
    resolveSafeFile,
};
