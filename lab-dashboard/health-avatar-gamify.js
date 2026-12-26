'use strict';

/**
 * health-avatar-gamify.js
 * -----------------------------------------------------------------------------
 * Wahid Bio-OS v4.0 — Personal 3D Avatar Pipeline & Gamification RPG Engine
 *
 * 1. Personal 3D Avatar Pipeline:
 *    - Analyze user photo via Gemini 2.5 Flash Vision -> exact 3D Avatar DNA
 *      (skin tone, face shape morphs, hair style/color, facial hair, glasses, athletic kit)
 *    - Offload custom MPFB2 + Mixamo anatomical GLB sculpting to Homelab Agent Hub worker
 *      (asridaytrade, Blender 4.3.2) with live progress & automatic 3D Asset Vault archiving
 *    - Generate photorealistic "Future Fit You (80 kg)" motivational portrait via Gemini Image
 *    - Accept direct rigged humanoid .glb uploads (MetaPerson / Avaturn / Mixamo)
 *
 * 2. Persistent RPG Gamification & Interactive Quest Engine (SQLite personal-vault.db):
 *    - Level & Rank titles (Lv.1 -> Lv.20), XP history, Living Streak Flame
 *    - Multi-stage Visceral Fat Boss Battle HP Arena + daily combo damage
 *    - 4 Auto-synced Interactive Daily Quests with Claim Rewards + Workout Combo XP
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const personalDb = require('./personal-db-manager');

const GEMINI_DIR = process.env.HOMELAB_DATA_DIR
    || (fs.existsSync('/home/dev/.gemini') ? '/home/dev/.gemini' : path.join(require('os').homedir(), '.gemini'));
const AVATAR_DIR = path.join(GEMINI_DIR, 'health-avatars');
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const AGENT_CTL = '/home/dev/.local/bin/agent-ctl';
const VAULT3D_BIN = '/home/dev/.local/bin/vault3d';
const BLENDER_BUILDER_SCRIPT = path.join(__dirname, 'scripts', 'build_biotwin_glb.py');
const TZ_OFFSET_MS = 7 * 3600000;

function ensureDir(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
function bkkDate(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).toISOString().slice(0, 10);
}
function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, Number(v) || 0));
}
function round(v, d = 1) {
    if (v == null || !Number.isFinite(Number(v))) return 0;
    return Math.round(Number(v) * (10 ** d)) / (10 ** d);
}
function sanitizeHex(val, fallback) {
    const s = String(val || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : fallback;
}

const DEFAULT_AVATAR_DNA = {
    gender: 'male',
    age: 35,
    heightCm: 172,
    skinToneHex: '#C89876',
    hairColorHex: '#1C1A19',
    hairStyle: 'short_fade', // 'short_fade' | 'side_part' | 'buzz' | 'bald'
    facialHair: 'stubble',   // 'none' | 'stubble' | 'short_beard'
    glasses: 'none',         // 'none' | 'rect'
    shirtColorHex: '#162A3A',
    accentColorHex: '#10D998',
    shortsColorHex: '#111827',
    shoeColorHex: '#1E293B',
    asianWeight: 0.85,
    caucasianWeight: 0.15,
    africanWeight: 0.0,
    faceRoundness: 0.28,
    jawStrength: 0.35,
    noseWidth: 0.05,
    cheekVolume: 0.18,
    wahidCompliment: 'หุ่นต้นแบบ Bio-Twin 3D พร้อมลุยแล้วครับนายท่าน อัปโหลดรูปเพื่อปรับโทนผิว ทรงผม และโครงหน้าให้เหมือนตัวจริงได้เลยครับ',
    analyzedFromPhoto: false,
};

const RANK_TITLES = [
    { lv: 1, title: 'นักรบเริ่มต้น', icon: '🌱', color: '#38BDF8' },
    { lv: 2, title: 'ผู้ปลุกพลังเผาผลาญ', icon: '🔥', color: '#10D998' },
    { lv: 3, title: 'นักสู้คุมแคลอรี', icon: '⚡', color: '#10D998' },
    { lv: 4, title: 'ผู้พิทักษ์การนอน', icon: '🌙', color: '#8B85FF' },
    { lv: 5, title: 'แม่ทัพโซน 2', icon: '🏃', color: '#10D998' },
    { lv: 7, title: 'จอมยุทธ์เวทเทรนนิ่ง', icon: '🏋️', color: '#F5B041' },
    { lv: 10, title: 'ผู้พิชิตไขมันช่องท้อง', icon: '🛡️', color: '#F5B041' },
    { lv: 14, title: 'อัศวินเผาผลาญขั้นเทพ', icon: '💎', color: '#38BDF8' },
    { lv: 18, title: 'ปรมาจารย์สุขภาพ', icon: '👑', color: '#F5B041' },
    { lv: 20, title: 'ตำนานร่างทอง 80 กก.', icon: '🏆', color: '#10D998' },
];

function rankForLevel(lv) {
    let cur = RANK_TITLES[0];
    for (const r of RANK_TITLES) {
        if (lv >= r.lv) cur = r;
    }
    return cur;
}

function levelFromXp(totalXp) {
    // Progressive curve: Lv1->2 needs 250 XP, growing gently by +75 XP/level
    let lv = 1;
    let rem = Math.max(0, Math.floor(totalXp || 0));
    while (lv < 30) {
        const need = 250 + (lv - 1) * 75;
        if (rem < need) {
            return { level: lv, xpIntoLevel: rem, xpNeededForNext: need, pct: Math.min(100, Math.round((rem / need) * 100)) };
        }
        rem -= need;
        lv += 1;
    }
    return { level: 30, xpIntoLevel: rem, xpNeededForNext: 2500, pct: 100 };
}

function getGeminiApiKey() {
    const candidates = [
        ['/home/dev/projects/.tts.env', /^(?:GEMINI_TTS_API_KEY|GEMINI_API_KEY)=["']?([^"'\s#]+)/m],
        [path.join(GEMINI_DIR, '.env'), /^GEMINI_API_KEY=["']?([^"'\s#]+)/m],
    ];
    for (const [f, re] of candidates) {
        try {
            if (fs.existsSync(f)) {
                const m = fs.readFileSync(f, 'utf8').match(re);
                if (m && m[1]) return m[1].trim();
            }
        } catch (_) {}
    }
    return process.env.GEMINI_API_KEY || '';
}

function createHealthAvatarGamify({ logger = console } = {}) {
    ensureDir(AVATAR_DIR);
    let tablesReady = false;
    let activeBuild = null; // { id, status, progress, message, startedAt, finishedAt, error, glbFile, vaultUrl }

    function db() {
        const d = personalDb.ensureDb();
        if (!tablesReady) {
            d.exec(`
                CREATE TABLE IF NOT EXISTS hc_avatar_profile (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    mode TEXT NOT NULL DEFAULT 'mpfb3d',
                    dna_json TEXT NOT NULL DEFAULT '{}',
                    photo_file TEXT DEFAULT '',
                    glb_file TEXT DEFAULT '',
                    custom_glb_label TEXT DEFAULT '',
                    future_portrait_file TEXT DEFAULT '',
                    vault_url TEXT DEFAULT '',
                    updated_at INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS hc_gamify_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts INTEGER NOT NULL,
                    date TEXT NOT NULL,
                    action_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    xp INTEGER NOT NULL DEFAULT 0,
                    boss_dmg INTEGER NOT NULL DEFAULT 0,
                    meta_json TEXT DEFAULT '{}'
                );
                CREATE INDEX IF NOT EXISTS idx_hc_gamify_date ON hc_gamify_events(date);
                CREATE TABLE IF NOT EXISTS hc_quest_claims (
                    date TEXT NOT NULL,
                    quest_key TEXT NOT NULL,
                    claimed_at INTEGER NOT NULL,
                    xp_awarded INTEGER NOT NULL DEFAULT 0,
                    boss_dmg INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (date, quest_key)
                );
            `);
            tablesReady = true;
        }
        return d;
    }

    // ── Avatar Profile Store ─────────────────────────────────────────────────
    function getAvatarProfile() {
        const d = db();
        const row = d.prepare('SELECT * FROM hc_avatar_profile WHERE id = 1').get();
        let dna = { ...DEFAULT_AVATAR_DNA };
        if (row && row.dna_json) {
            try { dna = { ...DEFAULT_AVATAR_DNA, ...JSON.parse(row.dna_json) }; } catch (_) {}
        }
        const photoFile = row?.photo_file && fs.existsSync(path.join(AVATAR_DIR, path.basename(row.photo_file)))
            ? path.basename(row.photo_file) : '';
        const glbFile = row?.glb_file && fs.existsSync(path.join(AVATAR_DIR, path.basename(row.glb_file)))
            ? path.basename(row.glb_file) : '';
        const futureFile = row?.future_portrait_file && fs.existsSync(path.join(AVATAR_DIR, path.basename(row.future_portrait_file)))
            ? path.basename(row.future_portrait_file) : '';

        const hasDefaultBase = fs.existsSync(path.join(__dirname, 'public', 'models', 'wahid-biotwin-base.glb'));
        const glbUrl = glbFile
            ? `/api/health-ai/avatar/file/${encodeURIComponent(glbFile)}?v=${row.updated_at || 1}`
            : (hasDefaultBase ? '/models/wahid-biotwin-base.glb?v=4' : '');

        return {
            mode: row?.mode || 'mpfb3d',
            dna,
            hasPhoto: Boolean(photoFile),
            photoUrl: photoFile ? `/api/health-ai/avatar/file/${encodeURIComponent(photoFile)}?v=${row.updated_at || 1}` : '',
            glbUrl,
            isCustomGlb: Boolean(glbFile),
            customGlbLabel: row?.custom_glb_label || '',
            hasFuturePortrait: Boolean(futureFile),
            futurePortraitUrl: futureFile ? `/api/health-ai/avatar/file/${encodeURIComponent(futureFile)}?v=${row.updated_at || 1}` : '',
            vaultUrl: row?.vault_url || '',
            updatedAt: row?.updated_at || 0,
            buildJob: activeBuild,
        };
    }

    function saveAvatarProfile(patch = {}) {
        const d = db();
        const cur = d.prepare('SELECT * FROM hc_avatar_profile WHERE id = 1').get() || {};
        let curDna = { ...DEFAULT_AVATAR_DNA };
        try { if (cur.dna_json) curDna = { ...DEFAULT_AVATAR_DNA, ...JSON.parse(cur.dna_json) }; } catch (_) {}

        const mergedDna = patch.dna ? sanitizeDna({ ...curDna, ...patch.dna }) : curDna;
        const mode = ['mpfb3d', 'custom_glb', 'canvas2d'].includes(patch.mode) ? patch.mode : (cur.mode || 'mpfb3d');
        const photoFile = patch.photo_file !== undefined ? path.basename(String(patch.photo_file || '')) : (cur.photo_file || '');
        const glbFile = patch.glb_file !== undefined ? path.basename(String(patch.glb_file || '')) : (cur.glb_file || '');
        const customLabel = patch.custom_glb_label !== undefined ? String(patch.custom_glb_label || '').slice(0, 80) : (cur.custom_glb_label || '');
        const futureFile = patch.future_portrait_file !== undefined ? path.basename(String(patch.future_portrait_file || '')) : (cur.future_portrait_file || '');
        const vaultUrl = patch.vault_url !== undefined ? String(patch.vault_url || '').slice(0, 200) : (cur.vault_url || '');
        const now = Date.now();

        d.prepare(`
            INSERT INTO hc_avatar_profile (id, mode, dna_json, photo_file, glb_file, custom_glb_label, future_portrait_file, vault_url, updated_at)
            VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                mode = excluded.mode,
                dna_json = excluded.dna_json,
                photo_file = excluded.photo_file,
                glb_file = excluded.glb_file,
                custom_glb_label = excluded.custom_glb_label,
                future_portrait_file = excluded.future_portrait_file,
                vault_url = excluded.vault_url,
                updated_at = excluded.updated_at
        `).run(mode, JSON.stringify(mergedDna), photoFile, glbFile, customLabel, futureFile, vaultUrl, now);

        return getAvatarProfile();
    }

    function sanitizeDna(raw = {}) {
        const validHairs = ['short_fade', 'side_part', 'buzz', 'bald'];
        const validBeards = ['none', 'stubble', 'short_beard'];
        const validGlasses = ['none', 'rect'];
        return {
            gender: String(raw.gender || 'male').toLowerCase() === 'female' ? 'female' : 'male',
            age: clamp(raw.age ?? 35, 16, 80),
            heightCm: clamp(raw.heightCm ?? 172, 140, 210),
            skinToneHex: sanitizeHex(raw.skinToneHex, '#C89876'),
            hairColorHex: sanitizeHex(raw.hairColorHex, '#1C1A19'),
            hairStyle: validHairs.includes(raw.hairStyle) ? raw.hairStyle : 'short_fade',
            facialHair: validBeards.includes(raw.facialHair) ? raw.facialHair : 'stubble',
            glasses: validGlasses.includes(raw.glasses) ? raw.glasses : 'none',
            shirtColorHex: sanitizeHex(raw.shirtColorHex, '#162A3A'),
            accentColorHex: sanitizeHex(raw.accentColorHex, '#10D998'),
            shortsColorHex: sanitizeHex(raw.shortsColorHex, '#111827'),
            shoeColorHex: sanitizeHex(raw.shoeColorHex, '#1E293B'),
            asianWeight: round(clamp(raw.asianWeight ?? 0.85, 0, 1), 2),
            caucasianWeight: round(clamp(raw.caucasianWeight ?? 0.15, 0, 1), 2),
            africanWeight: round(clamp(raw.africanWeight ?? 0.0, 0, 1), 2),
            faceRoundness: round(clamp(raw.faceRoundness ?? 0.28, 0, 1), 2),
            jawStrength: round(clamp(raw.jawStrength ?? 0.35, 0, 1), 2),
            noseWidth: round(clamp(raw.noseWidth ?? 0.05, -0.5, 0.8), 2),
            cheekVolume: round(clamp(raw.cheekVolume ?? 0.18, 0, 1), 2),
            wahidCompliment: String(raw.wahidCompliment || DEFAULT_AVATAR_DNA.wahidCompliment).slice(0, 320),
            analyzedFromPhoto: Boolean(raw.analyzedFromPhoto),
        };
    }

    function decodeBase64DataUrl(dataUrl, allowedPrefixRe, maxBytes) {
        const s = String(dataUrl || '').trim();
        let mime = 'image/jpeg';
        let b64 = s;
        const m = s.match(/^data:([^;]+);base64,(.+)$/s);
        if (m) {
            mime = m[1].toLowerCase();
            b64 = m[2];
        }
        if (allowedPrefixRe && !allowedPrefixRe.test(mime)) {
            throw new Error(`รูปแบบไฟล์ไม่รองรับ (${mime})`);
        }
        const buf = Buffer.from(b64, 'base64');
        if (!buf.length) throw new Error('ไฟล์ว่างเปล่า');
        if (buf.length > maxBytes) throw new Error(`ไฟล์ใหญ่เกินกำหนด (${(buf.length / 1048576).toFixed(1)} MB)`);
        return { mime, buf, b64: buf.toString('base64') };
    }

    // ── Step 1: Analyze User Photo with Gemini 2.5 Flash Vision ─────────────
    async function analyzePhotoToAvatarDna({ imageDataUrl, heightCm, age }) {
        const { mime, buf, b64 } = decodeBase64DataUrl(imageDataUrl, /^image\/(jpeg|jpg|png|webp)$/i, 10 * 1024 * 1024);
        const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
        const photoFile = `owner-photo.${ext}`;
        fs.writeFileSync(path.join(AVATAR_DIR, photoFile), buf);

        const key = getGeminiApiKey();
        let aiDna = null;
        let modelUsed = 'heuristic';

        if (key && process.env.HEALTH_AI_OFFLINE !== '1') {
            const prompt = [
                'You are a 3D Character Technical Director customizing an anatomical athletic 3D avatar (MakeHuman/MPFB2) from a user photo.',
                'Carefully inspect the person in the image and return ONLY strict JSON (no markdown) matching this exact schema:',
                '{',
                '  "gender": "male" or "female",',
                '  "age": integer 18..75,',
                '  "skinToneHex": "#RRGGBB" (accurate natural warm/neutral skin hex under neutral studio light, never overly dark or pale),',
                '  "hairColorHex": "#RRGGBB" (accurate dark/natural hair color),',
                '  "hairStyle": "short_fade" | "side_part" | "buzz" | "bald",',
                '  "facialHair": "none" | "stubble" | "short_beard",',
                '  "glasses": "none" | "rect",',
                '  "shirtColorHex": "#RRGGBB" (tasteful athletic shirt color complementing the user, default dark slate/navy/emerald if unsure),',
                '  "asianWeight": float 0.0..1.0,',
                '  "caucasianWeight": float 0.0..1.0,',
                '  "africanWeight": float 0.0..1.0,',
                '  "faceRoundness": float 0.0..1.0 (0=angular/oval, 1=full/round),',
                '  "jawStrength": float 0.0..1.0 (0=soft jaw, 1=defined square jaw),',
                '  "cheekVolume": float 0.0..1.0,',
                '  "wahidCompliment": "ประโยคภาษาไทยสุภาพแบบพ่อบ้านชายวาฮิด เรียกนายท่าน แทนตัวเองว่าบ่าว ลงท้ายครับ/ขอรับ (ห้ามใช้ค่ะ/คะ) ชมบุคลิกอย่างจริงใจและสรุปจุดที่ปรับลงหุ่น 3D เช่น สีผิว ทรงผม หนวด/แว่น และให้กำลังใจการออกกำลังกาย (ไม่เกิน 220 ตัวอักษร)"',
                '}',
            ].join('\n');

            for (const model of ['gemini-2.5-flash', 'gemini-2.5-flash-lite']) {
                try {
                    const ac = new AbortController();
                    const tm = setTimeout(() => ac.abort(), 35000);
                    const res = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        signal: ac.signal,
                        body: JSON.stringify({
                            contents: [{
                                role: 'user',
                                parts: [
                                    { text: prompt },
                                    { inlineData: { mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime, data: b64 } },
                                ],
                            }],
                            generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
                        }),
                    });
                    clearTimeout(tm);
                    const j = await res.json();
                    const txt = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                    const cleaned = txt.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
                    const parsed = JSON.parse(cleaned);
                    if (parsed && typeof parsed === 'object') {
                        aiDna = parsed;
                        modelUsed = model;
                        break;
                    }
                } catch (e) {
                    logger.warn(`[HealthAvatar] Vision ${model} failed:`, e.message);
                }
            }
        }

        const dnaPatch = {
            ...(aiDna || {}),
            ...(heightCm ? { heightCm: Number(heightCm) } : {}),
            ...(age ? { age: Number(age) } : {}),
            analyzedFromPhoto: true,
        };
        if (!aiDna) {
            dnaPatch.wahidCompliment = 'บ่าวบันทึกรูปต้นแบบของนายท่านแล้วครับ ปรับแต่งโทนผิว ทรงผม หนวด แว่น และสีชุดกีฬาบนหุ่น 3D ได้ทันที หรือกดสั่ง Blender ปั้นหุ่นเฉพาะตัวได้เลยครับ';
        }

        const profile = saveAvatarProfile({
            mode: 'mpfb3d',
            photo_file: photoFile,
            dna: dnaPatch,
        });
        recordGamifyEvent('avatar_photo', 'อัปโหลดรูปสร้าง Bio-Twin 3D ส่วนตัว', 40, 100);
        return { ok: true, model: modelUsed, profile };
    }

    // ── Step 2: Generate "Future Fit You at 80 kg" Portrait (Gemini Image) ──
    async function generateFutureFitPortrait({ currentKg = 103.2, goalKg = 80.0 } = {}) {
        const cur = getAvatarProfile();
        const row = db().prepare('SELECT photo_file FROM hc_avatar_profile WHERE id = 1').get();
        const photoFile = row?.photo_file ? path.basename(row.photo_file) : '';
        const photoPath = photoFile ? path.join(AVATAR_DIR, photoFile) : '';
        if (!photoPath || !fs.existsSync(photoPath)) {
            return { ok: false, error: 'กรุณาอัปโหลดรูปถ่ายของนายท่านก่อนนะครับ บ่าวจึงจะจำลองภาพเป้าหมายร่างฟิตให้ได้' };
        }
        const key = getGeminiApiKey();
        if (!key || process.env.HEALTH_AI_OFFLINE === '1') {
            return { ok: false, error: 'ไม่พบ GEMINI_API_KEY หรืออยู่ในโหมดออฟไลน์' };
        }

        const ext = path.extname(photoPath).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        const b64 = fs.readFileSync(photoPath).toString('base64');

        const prompt = [
            `Create an inspiring, dignified, photorealistic editorial fitness portrait of THIS EXACT PERSON from the reference photo after achieving a healthy athletic transformation to ${Number(goalKg).toFixed(0)} kg (lean, healthy, strong, confident, natural face likeness preserved faithfully).`,
            'Attire: sleek dark navy/charcoal athletic Dri-FIT training t-shirt with subtle emerald trim, athletic watch on wrist.',
            'Setting: clean modern dark architectural gym studio with soft rim lighting in warm key light and subtle emerald/cyan ambient glow.',
            'Framing: crisp waist-up 3/4 portrait, confident calm smile, completely realistic skin texture and hair matching the person in the reference photo. No text, no watermarks, no exaggerated bodybuilder look — natural fit healthy athletic build.',
        ].join(' ');

        let imgBuf = null;
        let outMime = 'image/png';
        let usedModel = '';
        let lastErr = '';

        for (const model of ['gemini-2.5-flash-image', 'gemini-3.1-flash-image-preview']) {
            try {
                const ac = new AbortController();
                const tm = setTimeout(() => ac.abort(), 75000);
                const res = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: ac.signal,
                    body: JSON.stringify({
                        contents: [{
                            role: 'user',
                            parts: [
                                { text: prompt },
                                { inlineData: { mimeType: mime, data: b64 } },
                            ],
                        }],
                        generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
                    }),
                });
                clearTimeout(tm);
                const j = await res.json();
                const parts = j?.candidates?.[0]?.content?.parts || [];
                const imgPart = parts.find((p) => p.inlineData && p.inlineData.data);
                if (imgPart) {
                    imgBuf = Buffer.from(imgPart.inlineData.data, 'base64');
                    outMime = imgPart.inlineData.mimeType || 'image/png';
                    usedModel = model;
                    break;
                }
                lastErr = j?.error?.message || 'โมเดลไม่ส่งภาพกลับมา';
            } catch (e) {
                lastErr = e.message;
            }
        }

        if (!imgBuf) {
            return { ok: false, error: `ไม่สามารถสร้างภาพเป้าหมายได้ในขณะนี้: ${lastErr}` };
        }

        const outExt = outMime.includes('jpeg') || outMime.includes('jpg') ? 'jpg' : 'png';
        const outFile = `future-fit-${Math.round(goalKg)}kg.${outExt}`;
        fs.writeFileSync(path.join(AVATAR_DIR, outFile), imgBuf);

        const profile = saveAvatarProfile({ future_portrait_file: outFile });
        recordGamifyEvent('future_portrait', `สร้างภาพเป้าหมายร่างฟิต ${goalKg} กก.`, 50, 120);
        return { ok: true, model: usedModel, profile };
    }

    // ── Step 3: Offload Bespoke Blender MPFB2 Build to Worker (asridaytrade) ─
    function startBlenderRebuildJob() {
        if (activeBuild && activeBuild.status === 'running') {
            return { ok: true, alreadyRunning: true, buildJob: activeBuild };
        }
        if (!fs.existsSync(BLENDER_BUILDER_SCRIPT)) {
            return { ok: false, error: 'ไม่พบสคริปต์ build_biotwin_glb.py' };
        }
        const profile = getAvatarProfile();
        const jobId = `biotwin_${Date.now().toString(36)}`;
        const workDir = path.join('/tmp', jobId);
        const outDir = path.join('/home/dev/.gemini/outputs/3d', jobId);
        ensureDir(workDir);
        ensureDir(outDir);

        const dnaPath = path.join(workDir, 'avatar_dna.json');
        fs.writeFileSync(dnaPath, JSON.stringify(profile.dna, null, 2));

        activeBuild = {
            id: jobId,
            status: 'running',
            progress: 8,
            message: 'กำลังส่งโครงสร้าง DNA ไปยังเครื่องลูกข่าย Blender (asridaytrade)...',
            startedAt: Date.now(),
            finishedAt: null,
            error: null,
            glbFile: '',
            vaultUrl: '',
        };

        const args = [
            'run',
            '--node', 'asridaytrade',
            '--name', `wahid-biotwin-${jobId}`,
            '--input', BLENDER_BUILDER_SCRIPT,
            '--input', dnaPath,
            '--cmd-win', '"C:\\Users\\asriu\\AppData\\Local\\Programs\\Blender\\blender-4.3.2-windows-x64\\blender.exe" --background --python-exit-code 1 --python "%LAB_IN_DIR%\\build_biotwin_glb.py"',
            '--out-dir', outDir,
            '--timeout', '300',
            '--json',
        ];

        const child = spawn(AGENT_CTL, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let outBuf = '';
        let errBuf = '';
        child.stdout.on('data', (chunk) => {
            const s = chunk.toString();
            outBuf += s;
            const m = s.match(/LAB_PROGRESS\s+(\d+)\s+(.+)/);
            if (m && activeBuild && activeBuild.id === jobId) {
                activeBuild.progress = Math.min(95, Number(m[1]) || activeBuild.progress);
                activeBuild.message = m[2].trim();
            }
        });
        child.stderr.on('data', (chunk) => { errBuf += chunk.toString(); });

        child.on('close', (code) => {
            const builtGlb = path.join(outDir, 'wahid-biotwin-base.glb');
            const builtPreview = path.join(outDir, 'biotwin_preview.png');
            if (code === 0 && fs.existsSync(builtGlb)) {
                const destName = `custom-biotwin-${Date.now()}.glb`;
                fs.copyFileSync(builtGlb, path.join(AVATAR_DIR, destName));

                // Archive automatically into Homelab 3D Asset Vault (non-blocking)
                const vaultArgs = [
                    'add', builtGlb,
                    '--name', `Wahid Bio-Twin 3D (${bkkDate()})`,
                    '--category', 'other',
                    '--tags', 'biotwin,health,mpfb2,mixamo,rigged',
                    '--source', BLENDER_BUILDER_SCRIPT,
                    '--note', 'หุ่น 3D กายวิภาคปรับแต่งตาม DNA จากรูปถ่ายนายท่าน',
                    '--json',
                ];
                if (fs.existsSync(builtPreview)) vaultArgs.push('--preview', builtPreview);

                execFile(VAULT3D_BIN, vaultArgs, { timeout: 25000 }, (_vErr, vOut) => {
                    let vaultUrl = '';
                    try {
                        const vj = JSON.parse(String(vOut || '').trim());
                        if (vj && vj.asset && vj.asset.id) vaultUrl = `/3d-vault#asset=${vj.asset.id}`;
                    } catch (_) {}
                    saveAvatarProfile({
                        mode: 'mpfb3d',
                        glb_file: destName,
                        custom_glb_label: 'AI Blender MPFB2 (เฉพาะตัว)',
                        vault_url: vaultUrl,
                    });
                    recordGamifyEvent('avatar_blender_build', 'ปั้นหุ่น Bio-Twin 3D เฉพาะตัวด้วย Blender สำเร็จ', 80, 200);
                    activeBuild = {
                        ...activeBuild,
                        status: 'completed',
                        progress: 100,
                        message: 'ปั้นโมเดล 3D เฉพาะตัวเสร็จสมบูรณ์และติดตั้งแล้วครับ!',
                        finishedAt: Date.now(),
                        glbFile: destName,
                        vaultUrl,
                    };
                });
            } else {
                const errMsg = code === 3
                    ? 'เครื่องลูกข่าย Blender ออฟไลน์ — ใช้หุ่น 3D ต้นแบบปรับตาม DNA แบบสดแทนได้ทันทีครับ'
                    : (errBuf.trim() || outBuf.slice(-260) || `exit code ${code}`);
                activeBuild = {
                    ...activeBuild,
                    status: 'failed',
                    progress: 0,
                    message: errMsg,
                    error: errMsg,
                    finishedAt: Date.now(),
                };
            }
        });

        return { ok: true, buildJob: activeBuild };
    }

    // ── Step 4: Upload Direct Rigged Humanoid GLB (MetaPerson / Avaturn / Mixamo) ─
    function uploadCustomGlb({ glbBase64, filename = 'my-avatar.glb' }) {
        const { buf } = decodeBase64DataUrl(glbBase64, null, 28 * 1024 * 1024);
        // Validate glTF binary magic header "glTF" (0x46546C67)
        if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') {
            throw new Error('ไฟล์ไม่ใช่รูปแบบ .GLB (glTF 2.0 Binary) ที่ถูกต้องครับ');
        }
        const safeName = `uploaded-${Date.now()}.glb`;
        fs.writeFileSync(path.join(AVATAR_DIR, safeName), buf);
        const label = path.basename(String(filename || 'Custom 3D Avatar')).slice(0, 64);
        const profile = saveAvatarProfile({
            mode: 'custom_glb',
            glb_file: safeName,
            custom_glb_label: label,
        });
        recordGamifyEvent('avatar_custom_glb', `นำเข้าอวาตาร์ 3D หน้าจริง (${label})`, 100, 250);
        return { ok: true, profile };
    }

    function resetToDefaultBaseGlb() {
        const profile = saveAvatarProfile({
            mode: 'mpfb3d',
            glb_file: '',
            custom_glb_label: '',
        });
        return { ok: true, profile };
    }

    // ── Gamification RPG Engine ──────────────────────────────────────────────
    function recordGamifyEvent(actionType, title, xp = 0, bossDmg = 0, meta = {}, date = bkkDate()) {
        const d = db();
        const ts = Date.now();
        d.prepare(`
            INSERT INTO hc_gamify_events (ts, date, action_type, title, xp, boss_dmg, meta_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(ts, date, String(actionType || 'action'), String(title || '').slice(0, 140), Math.max(0, Math.round(xp)), Math.max(0, Math.round(bossDmg)), JSON.stringify(meta || {}));
        return { ok: true, ts, xp, bossDmg };
    }

    function buildGamifyState(dashSummary = {}, date = bkkDate()) {
        const d = db();
        const w = dashSummary.weight || {};
        const p = w.progress || {};
        const habits = Array.isArray(dashSummary.habits) ? dashSummary.habits : [];
        const sleep = dashSummary.forensics?.sleep || {};

        // Base telemetry XP earned naturally from real database activity (retroactive + live!)
        const waterMl = Number(w.water ?? w.waterMl ?? 0);
        const waterGoal = Number(w.targets?.waterMl ?? w.waterGoalMl ?? 2600);
        const mealsCount = Array.isArray(w.meals) ? w.meals.length : 0;
        const steps = Number(w.steps || 0);
        const stepGoal = Number(w.stepGoal || 8000);
        const workoutsToday = Array.isArray(w.workouts) ? w.workouts.length : 0;
        const habitsDone = habits.filter((h) => h.doneToday || h.done).length;
        const habitsTotal = Math.max(1, habits.length || 6);

        // Claimed quests for today
        const claims = d.prepare('SELECT quest_key, claimed_at, xp_awarded FROM hc_quest_claims WHERE date = ?').all(date);
        const claimedSet = new Set(claims.map((c) => c.quest_key));

        const quests = [
            {
                key: 'quest_water',
                icon: '💧',
                title: 'เติมน้ำปลุกเมตาบอลิซึม',
                desc: `ดื่มน้ำครบ ${Math.min(waterGoal, 1800).toLocaleString('th-TH')} มล. วันนี้`,
                progress: waterMl,
                target: Math.min(waterGoal, 1800),
                unit: 'มล.',
                xp: 60,
                bossDmg: 150,
            },
            {
                key: 'quest_meals',
                icon: '📸',
                title: 'นักสืบแคลอรีไม่พลาดเป้า',
                desc: 'บันทึกมื้ออาหารวันนี้ครบ 2 มื้อขึ้นไป',
                progress: mealsCount,
                target: 2,
                unit: 'มื้อ',
                xp: 70,
                bossDmg: 180,
            },
            {
                key: 'quest_move',
                icon: '🏋️',
                title: 'ขยับเผาผลาญโซน 2 / เวท',
                desc: `เดิน ≥ 6,000 ก้าว หรือ ทำเวท 1 รอบ`,
                progress: workoutsToday > 0 ? 6000 : steps,
                target: 6000,
                unit: workoutsToday > 0 ? 'เวทครบ!' : 'ก้าว',
                xp: 100,
                bossDmg: 260,
            },
            {
                key: 'quest_habits',
                icon: '🛡️',
                title: 'รักษาพันธสัญญานิสัย',
                desc: 'ติ๊กนิสัยแก้พฤติกรรมวันนี้ครบ 3 ข้อขึ้นไป',
                progress: habitsDone,
                target: Math.min(3, habitsTotal),
                unit: 'ข้อ',
                xp: 80,
                bossDmg: 200,
            },
        ].map((q) => {
            const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.target)) * 100));
            const completed = q.progress >= q.target;
            const claimed = claimedSet.has(q.key);
            return { ...q, pct, completed, claimed };
        });

        // Total persisted XP + passive base XP from real weight/workout/habit history
        const evAgg = d.prepare('SELECT COALESCE(SUM(xp), 0) AS txp, COALESCE(SUM(boss_dmg), 0) AS tdmg FROM hc_gamify_events').get() || { txp: 0, tdmg: 0 };
        const todayAgg = d.prepare('SELECT COALESCE(SUM(xp), 0) AS xp, COALESCE(SUM(boss_dmg), 0) AS dmg FROM hc_gamify_events WHERE date = ?').get(date) || { xp: 0, dmg: 0 };
        const habitLogsTotal = (d.prepare('SELECT COUNT(*) AS c FROM hc_habit_logs WHERE done = 1').get() || { c: 0 }).c;

        // Live daily telemetry bonus (doesn't double-count, reflects today's progress smoothly)
        const liveTodayXp = Math.min(80, Math.floor(waterMl / 250) * 10)
            + Math.min(75, mealsCount * 25)
            + Math.min(80, Math.floor(steps / 1000) * 10)
            + (workoutsToday > 0 ? 120 : 0);
        const totalXp = Number(evAgg.txp || 0) + (habitLogsTotal * 20) + liveTodayXp + 120; // start at 120 XP so progress bar feels alive
        const lvInfo = levelFromXp(totalXp);
        const rank = rankForLevel(lvInfo.level);

        // Streak calculation (combine weightCoach streak + active gamify/habit days)
        const streakDays = Math.max(Number(p.streak ?? w.streak ?? 0), (habitsDone > 0 || mealsCount > 0 || workoutsToday > 0 || waterMl > 0) ? 1 : 0);
        const flameTier = streakDays >= 21 ? 'emerald_legend' : streakDays >= 7 ? 'crimson' : streakDays >= 3 ? 'amber' : 'spark';

        // Multi-stage Visceral Fat Boss Battle Arena!
        const startKg = Number(p.startKg || 104.0);
        const currentKg = Number(p.currentKg || 103.2);
        const goalKg = Number(p.goalKg || 80.0);
        const totalLostKg = Math.max(0, round(startKg - currentKg, 1));
        const remainingKg = Math.max(0, round(currentKg - goalKg, 1));
        const overallPct = startKg > goalKg ? clamp(round(((startKg - currentKg) / (startKg - goalKg)) * 100, 1), 0, 100) : 100;

        // Current 5-kg Milestone Boss (e.g., 103.2 -> target Boss Gate 100.0 kg -> 95 -> 90 -> 85 -> 80!)
        const nextGateKg = Math.max(goalKg, Math.floor((currentKg - 0.05) / 5) * 5);
        const stageStartKg = Math.min(startKg, nextGateKg + 5);
        const stageSpan = Math.max(1, stageStartKg - nextGateKg);
        const stageHpRemainKg = Math.max(0, round(currentKg - nextGateKg, 1));
        const stageHpPct = clamp(round((stageHpRemainKg / stageSpan) * 100, 1), 0, 100);
        const stageNames = {
            100: 'ด่านที่ 1: กำแพงร้อยโล (ทะลุต่ำกว่า 100 กก.)',
            95: 'ด่านที่ 2: พิฆาตไขมันช่องท้องระดับ 95',
            90: 'ด่านที่ 3: จอมมารเก้าสิบ (เข่าเบาลง −56 กก./ก้าว)',
            85: 'ด่านที่ 4: สู่เขตนักกีฬา 85 กก.',
            80: 'บอสสุดท้าย: ร่างทอง 80.0 กก.!',
        };
        const stageTitle = stageNames[nextGateKg] || `ด่านพิชิต ${nextGateKg.toFixed(0)} กก.`;
        const todayDmg = Number(todayAgg.dmg || 0) + Math.round(liveTodayXp * 2.4);

        const recentEvents = d.prepare('SELECT id, ts, date, action_type, title, xp, boss_dmg FROM hc_gamify_events ORDER BY ts DESC LIMIT 8').all();

        // Contextual Caring Wahid Mood Line (changes based on time + live progress!)
        const nowBkkHour = new Date(Date.now() + TZ_OFFSET_MS).getUTCHours();
        let wahidMood = 'ready';
        let wahidLine = 'พร้อมลุยภารกิจเผาผลาญวันนี้ด้วยกันครับนายท่าน!';
        if (nowBkkHour >= 23 || nowBkkHour < 5) {
            wahidMood = 'sleep_alert';
            wahidLine = 'ดึกมากแล้วครับนายท่าน! วางมือถือแล้วเข้านอนตอนนี้ = ปิดสวิตช์ฮอร์โมนหิวพรุ่งนี้ (+80 XP ครับ)';
        } else if (workoutsToday > 0) {
            wahidMood = 'celebrate';
            wahidLine = 'สุดยอดครับนายท่าน! วันนี้ออกกำลังกายแล้ว กล้ามเนื้อกำลังเผาผลาญไขมันต่อเนื่องยาวๆ เลยครับ 🔥';
        } else if (waterMl < 500 && nowBkkHour >= 11) {
            wahidMood = 'hydrate';
            wahidLine = 'นายท่านยังดื่มน้ำน้อยอยู่ครับ กดเติมน้ำ +250 มล. สักแก้ว เอา +15 XP และปลุกระบบเผาผลาญกันครับ 💧';
        } else if (quests.some((q) => q.completed && !q.claimed)) {
            wahidMood = 'reward';
            wahidLine = 'มีรางวัลภารกิจรายวันพร้อมให้กดรับแล้วครับนายท่าน! แตะกล่องทองรับ XP + โจมตีบอสได้เลย 🎁';
        }

        return {
            date,
            totalXp,
            todayXp: Number(todayAgg.xp || 0) + liveTodayXp,
            level: lvInfo.level,
            xpIntoLevel: lvInfo.xpIntoLevel,
            xpNeededForNext: lvInfo.xpNeededForNext,
            levelPct: lvInfo.pct,
            rank,
            streakDays,
            flameTier,
            quests,
            unclaimedQuests: quests.filter((q) => q.completed && !q.claimed).length,
            boss: {
                stageTitle,
                nextGateKg,
                stageStartKg: round(stageStartKg, 1),
                currentKg: round(currentKg, 1),
                goalKg: round(goalKg, 1),
                stageHpRemainKg,
                stageHpPct,
                totalLostKg,
                remainingKg,
                overallPct,
                todayDmg,
                totalDmg: Number(evAgg.tdmg || 0) + todayDmg,
            },
            wahidCompanion: {
                mood: wahidMood,
                line: wahidLine,
                sleepDebtHours: sleep.sleepDebtHours7d || 0,
            },
            recentEvents,
        };
    }

    function claimQuest(questKey, dashSummary = {}, date = bkkDate()) {
        const st = buildGamifyState(dashSummary, date);
        const q = st.quests.find((x) => x.key === questKey);
        if (!q) return { ok: false, error: 'ไม่พบภารกิจนี้ครับ' };
        if (!q.completed) return { ok: false, error: 'ภารกิจนี้ยังไม่ครบเป้าหมายครับนายท่าน' };
        if (q.claimed) return { ok: true, alreadyClaimed: true, gamify: st };

        const d = db();
        d.prepare('INSERT OR IGNORE INTO hc_quest_claims (date, quest_key, claimed_at, xp_awarded, boss_dmg) VALUES (?, ?, ?, ?, ?)')
            .run(date, q.key, Date.now(), q.xp, q.bossDmg);
        recordGamifyEvent('quest_claim', `รับรางวัลภารกิจ: ${q.title}`, q.xp, q.bossDmg, { questKey: q.key }, date);
        return { ok: true, xp: q.xp, bossDmg: q.bossDmg, quest: q, gamify: buildGamifyState(dashSummary, date) };
    }

    function logWorkoutGameSet({ exerciseName = 'ท่าเวท 3D', reps = 10, combo = 1, setNum = 1 } = {}, dashSummary = {}) {
        const xp = Math.min(80, 20 + Math.round(reps * 1.2) + Math.min(25, combo * 3));
        const dmg = Math.min(240, 60 + reps * 5 + combo * 10);
        recordGamifyEvent('workout_set', `จบเซ็ต ${setNum}: ${exerciseName} (${reps} ครั้ง · Combo ×${combo})`, xp, dmg, { reps, combo, setNum });
        return { ok: true, xp, bossDmg: dmg, gamify: buildGamifyState(dashSummary) };
    }

    // ── HTTP Router Helper (invoked from health-ai-coach.js) ─────────────────
    async function handle(req, res, p, url, { sendJson, readJsonBody, getDashboardSummary }) {
        // Serve local saved avatar files safely (photo / custom GLB / future portrait)
        const mFile = p.match(/^\/api\/health-ai\/avatar\/file\/([^/?#]+)$/);
        if (mFile && req.method === 'GET') {
            const fname = path.basename(decodeURIComponent(mFile[1]));
            const full = path.join(AVATAR_DIR, fname);
            if (!fs.existsSync(full)) {
                sendJson(res, 404, { ok: false, error: 'file not found' });
                return true;
            }
            const ext = path.extname(fname).toLowerCase();
            const ctype = ext === '.glb' ? 'model/gltf-binary'
                : ext === '.png' ? 'image/png'
                : ext === '.webp' ? 'image/webp'
                : 'image/jpeg';
            res.writeHead(200, { 'Content-Type': ctype, 'Cache-Control': 'private, max-age=300' });
            fs.createReadStream(full).pipe(res);
            return true;
        }

        if (req.method === 'GET' && p === '/api/health-ai/avatar') {
            sendJson(res, 200, { ok: true, avatar: getAvatarProfile() });
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/avatar/analyze-photo') {
            const body = await readJsonBody(req, 15 * 1024 * 1024);
            const out = await analyzePhotoToAvatarDna(body || {});
            sendJson(res, 200, out);
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/avatar/update-dna') {
            const body = await readJsonBody(req, 64 * 1024);
            const profile = saveAvatarProfile({
                mode: body?.mode,
                dna: body?.dna || body || {},
            });
            sendJson(res, 200, { ok: true, avatar: profile });
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/avatar/rebuild-blender') {
            const out = startBlenderRebuildJob();
            sendJson(res, out.ok ? 200 : 400, out);
            return true;
        }
        if (req.method === 'GET' && p === '/api/health-ai/avatar/build-status') {
            sendJson(res, 200, { ok: true, buildJob: activeBuild, avatar: getAvatarProfile() });
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/avatar/future-portrait') {
            const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
            const out = await generateFutureFitPortrait(body || {});
            sendJson(res, out.ok ? 200 : 400, out);
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/avatar/upload-glb') {
            const body = await readJsonBody(req, 40 * 1024 * 1024);
            const out = uploadCustomGlb(body || {});
            sendJson(res, 200, out);
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/avatar/reset-base') {
            const out = resetToDefaultBaseGlb();
            sendJson(res, 200, out);
            return true;
        }

        // Gamification routes
        if (req.method === 'GET' && p === '/api/health-ai/gamify') {
            const summary = typeof getDashboardSummary === 'function' ? getDashboardSummary() : {};
            sendJson(res, 200, { ok: true, gamify: buildGamifyState(summary) });
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/gamify/claim') {
            const body = await readJsonBody(req, 16 * 1024);
            const summary = typeof getDashboardSummary === 'function' ? getDashboardSummary() : {};
            const out = claimQuest(body && body.questKey, summary);
            sendJson(res, out.ok ? 200 : 400, out);
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/gamify/workout-set') {
            const body = await readJsonBody(req, 16 * 1024);
            const summary = typeof getDashboardSummary === 'function' ? getDashboardSummary() : {};
            const out = logWorkoutGameSet(body || {}, summary);
            sendJson(res, 200, out);
            return true;
        }
        if (req.method === 'POST' && p === '/api/health-ai/gamify/event') {
            const body = await readJsonBody(req, 16 * 1024);
            const xp = clamp(body?.xp ?? 15, 0, 150);
            const dmg = clamp(body?.bossDmg ?? 40, 0, 400);
            recordGamifyEvent(body?.actionType || 'bonus', body?.title || 'โบนัสสุขภาพ', xp, dmg, body?.meta || {});
            const summary = typeof getDashboardSummary === 'function' ? getDashboardSummary() : {};
            sendJson(res, 200, { ok: true, gamify: buildGamifyState(summary) });
            return true;
        }

        return false;
    }

    return {
        handle,
        getAvatarProfile,
        saveAvatarProfile,
        analyzePhotoToAvatarDna,
        generateFutureFitPortrait,
        startBlenderRebuildJob,
        uploadCustomGlb,
        resetToDefaultBaseGlb,
        buildGamifyState,
        recordGamifyEvent,
        claimQuest,
        logWorkoutGameSet,
        DEFAULT_AVATAR_DNA,
    };
}

module.exports = { createHealthAvatarGamify, DEFAULT_AVATAR_DNA, RANK_TITLES };
