'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const env = require('./lib/env');
const dbMod = require('./lib/db');
const auth = require('./lib/auth');
const { TEACHERS, SCENES, getTeacher, getOutfit, getScene } = require('./lib/teachers');
const { GAME_MODES, hydrateGamePayload } = require('./lib/games');
const { OBJECT_BANK, CATEGORIES, getStudentObjectStats } = require('./lib/object-bank');
const { SONGS, getSong } = require('./lib/songs');
const videoLessonsMod = require('./lib/video-lessons');
const memory = require('./lib/memory');
const bookingMod = require('./lib/booking');
const momentsMod = require('./lib/moments');
const aiEngine = require('./lib/ai-engine');
const subjectsMod = require('./lib/subjects');
const mathPrompt = require('./lib/subjects/math/prompt');
const enrollmentMod = require('./lib/enrollment');
const rewardsMod = require('./lib/rewards');
const storyworldMod = require('./lib/storyworld');
const customStoryMod = require('./lib/custom-story');
const homelabSso = require('./lib/homelab-sso');
const webauthnMod = require('./lib/webauthn');
const gameCatalogMod = require('./lib/game-catalog');

const PUBLIC_DIR = path.join(env.APP_DIR, 'public');
const MAX_JSON_BODY = 12 * 1024 * 1024;   // 12 MB (for camera snapshots or base64 uploads)
const MAX_VIDEO_BODY = 25 * 1024 * 1024;  // 25 MB (for 15-25s Special Moment clips)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4'
};

function sendJson(res, status, data, headers = {}) {
  if (res.headersSent) return;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers
  });
  res.end(JSON.stringify(data));
}

function readRawBody(req, limit = MAX_JSON_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readRawBody(req, MAX_JSON_BODY);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch (_) {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400 });
  }
}

function isHttpsRequest(req) {
  return req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket.encrypted);
}

// Names, captions and notes are rendered in parent/admin dashboards — strip markup so a
// self-registered family name can never inject script into the Super Admin page.
function cleanText(v, max = 80) {
  return String(v ?? '').replace(/[<>`]/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function clientIp(req) {
  // Behind Caddy every request arrives from the docker gateway, so trust the first X-Forwarded-For hop
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket.remoteAddress || 'unknown';
}

// In-memory brute-force guard for PIN / password / family-code endpoints.
const authFailures = new Map(); // key -> { count, firstAt }
const AUTH_WINDOW_MS = 15 * 60 * 1000;
function authLocked(key, maxFails) {
  const rec = authFailures.get(key);
  if (!rec) return false;
  if (Date.now() - rec.firstAt > AUTH_WINDOW_MS) { authFailures.delete(key); return false; }
  return rec.count >= maxFails;
}
function noteAuthFailure(key) {
  const rec = authFailures.get(key);
  if (!rec || Date.now() - rec.firstAt > AUTH_WINDOW_MS) authFailures.set(key, { count: 1, firstAt: Date.now() });
  else rec.count += 1;
  if (authFailures.size > 5000) {
    const now = Date.now();
    for (const [k, r] of authFailures) if (now - r.firstAt > AUTH_WINDOW_MS) authFailures.delete(k);
    while (authFailures.size > 5000) {
      const oldestKey = authFailures.keys().next().value;
      if (oldestKey === undefined) break;
      authFailures.delete(oldestKey);
    }
  }
}
function tooManyAttempts(res) {
  return sendJson(res, 429, { ok: false, error: 'ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่ครับ' });
}

// Per-user/IP rate limiter for /api/tts/speak (generous for kids reading stories, blocks scraping/spam)
const ttsRateLimits = new Map(); // key -> { minStart, minCount, hrStart, hrCount }
const TTS_RATE_MIN_LIMIT = 45;
const TTS_RATE_HOUR_LIMIT = 250;
function checkTtsRateLimit(key) {
  const now = Date.now();
  let rec = ttsRateLimits.get(key);
  if (!rec) {
    rec = { minStart: now, minCount: 0, hrStart: now, hrCount: 0 };
    ttsRateLimits.set(key, rec);
  }
  if (now - rec.minStart >= 60 * 1000) { rec.minStart = now; rec.minCount = 0; }
  if (now - rec.hrStart >= 60 * 60 * 1000) { rec.hrStart = now; rec.hrCount = 0; }
  if (rec.minCount >= TTS_RATE_MIN_LIMIT || rec.hrCount >= TTS_RATE_HOUR_LIMIT) {
    return { allowed: false, scope: rec.minCount >= TTS_RATE_MIN_LIMIT ? 'minute' : 'hour' };
  }
  rec.minCount += 1;
  rec.hrCount += 1;
  if (ttsRateLimits.size > 5000) {
    for (const [k, r] of ttsRateLimits) if (now - r.hrStart >= 60 * 60 * 1000) ttsRateLimits.delete(k);
    while (ttsRateLimits.size > 5000) {
      const oldestKey = ttsRateLimits.keys().next().value;
      if (oldestKey === undefined) break;
      ttsRateLimits.delete(oldestKey);
    }
  }
  return { allowed: true };
}

function pipeFileSafely(stream, res) {
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'File unavailable' }));
    } else {
      try { res.destroy(); } catch (_) {}
    }
  });
  stream.pipe(res);
  return stream;
}

function sendFileRange(req, res, fullPath, mimeType) {
  const stat = fs.statSync(fullPath);
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    let start = m && m[1] !== '' ? parseInt(m[1], 10) : NaN;
    let end = m && m[2] !== '' ? parseInt(m[2], 10) : NaN;
    if (Number.isNaN(start) && !Number.isNaN(end)) { start = Math.max(0, stat.size - end); end = stat.size - 1; }
    if (Number.isNaN(start)) start = 0;
    if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;
    if (!m || start > end || start >= stat.size) {
      res.writeHead(416, { 'content-range': `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, {
      'content-range': `bytes ${start}-${end}/${stat.size}`,
      'accept-ranges': 'bytes',
      'content-length': end - start + 1,
      'content-type': mimeType
    });
    return pipeFileSafely(fs.createReadStream(fullPath, { start, end }), res);
  }
  res.writeHead(200, { 'content-length': stat.size, 'accept-ranges': 'bytes', 'content-type': mimeType });
  return pipeFileSafely(fs.createReadStream(fullPath), res);
}

function sanitizeStudent(s, conn = dbMod.getDb()) {
  if (!s) return null;
  let preferredSchedule = null;
  let engineOverride = null;
  let masteredWords = [];
  let weakWords = [];
  try { preferredSchedule = s.preferred_schedule_json ? JSON.parse(s.preferred_schedule_json) : null; } catch (_) {}
  try { engineOverride = s.engine_override_json ? JSON.parse(s.engine_override_json) : null; } catch (_) {}
  try { masteredWords = JSON.parse(s.mastered_words_json || '[]'); } catch (_) {}
  try { weakWords = JSON.parse(s.weak_words_json || '[]'); } catch (_) {}
  const avatarSprite = rewardsMod.resolveAvatarSprite(s);
  const starsSpent = Math.max(0, Number(s.stars_spent) || 0);
  const totalStars = Math.max(0, Number(s.total_stars) || 0);
  const equippedCompanion = (s.equipped_companion && rewardsMod.SHOP_ITEM_MAP.has(s.equipped_companion))
    ? s.equipped_companion : avatarSprite;
  const equippedFrame = rewardsMod.SHOP_ITEM_MAP.has(s.equipped_frame) ? s.equipped_frame : 'frame-classic';
  return {
    id: s.id,
    familyId: s.family_id,
    name: s.name,
    nickname: s.nickname,
    age: s.age,
    avatarEmoji: s.avatar_emoji,
    avatarSprite,
    avatarSpriteUrl: rewardsMod.getSpriteUrl(avatarSprite),
    equippedCompanion,
    equippedCompanionUrl: rewardsMod.getSpriteUrl(equippedCompanion),
    equippedFrame,
    level: s.level,
    difficultyOffset: s.difficulty_offset,
    placementDone: Boolean(s.placement_done),
    totalStars,
    starsSpent,
    availableStars: Math.max(0, totalStars - starsSpent),
    streakDays: s.streak_days,
    monthlyTargetClasses: s.monthly_target_classes,
    dailyMinutesCap: s.daily_minutes_cap,
    pronunciationStrictness: s.pronunciation_strictness || '',
    engineOverride,
    preferredSchedule,
    lastTeacherId: s.last_teacher_id,
    lastOutfitId: s.last_outfit_id,
    lastSceneId: s.last_scene_id,
    masteredWords,
    weakWords,
    lastLessonSummary: s.last_lesson_summary || '',
    appearanceNotes: s.appearance_notes || '',
    subjects: (() => { try { return subjectsMod.describeStudentSubjects(s, conn); } catch (_) { return null; } })(),
    enrollments: (() => { try { return enrollmentMod.getStudentEnrollments(s.id, conn); } catch (_) { return []; } })(),
    createdAt: s.created_at
  };
}

function isFamilyActive(familyId, conn) {
  const row = conn.prepare("SELECT COUNT(*) AS n FROM users WHERE family_id = ? AND status = 'active'").get(familyId);
  return Boolean(row && row.n > 0);
}

function sanitizeSettingsForClient(settings, isSuperAdmin = false) {
  const safe = { ...settings };
  safe.hasSimliKey = Boolean((settings.simliApiKey && settings.simliApiKey.trim()) || env.getEnv('SIMLI_API_KEY', ''));
  safe.hasGeminiKey = Boolean((settings.geminiApiKeyOverride && settings.geminiApiKeyOverride.trim()) || env.getEnv('GEMINI_API_KEY', ''));
  safe.hasGatewayKey = Boolean(env.GATEWAY_API_KEY);
  safe.hasHeygenKey = Boolean(settings.heygenApiKey && settings.heygenApiKey.trim());
  // Never expose raw secrets to browser
  delete safe.simliApiKey;
  delete safe.geminiApiKeyOverride;
  delete safe.heygenApiKey;
  if (!isSuperAdmin) {
    delete safe.simliFaceMap;
  }
  return safe;
}

function enrichBooking(b, conn, costMap = null) {
  const stu = conn.prepare('SELECT nickname, avatar_emoji, age, level FROM students WHERE id = ?').get(b.student_id);
  const teacher = b.teacher_id ? getTeacher(b.teacher_id) : null;
  const outfit = teacher ? getOutfit(teacher.id, b.outfit_id) : null;
  const scene = b.scene_id ? getScene(b.scene_id) : null;
  const settings = dbMod.getAllSettings(conn);
  const minsLeft = bookingMod.minutesUntil(b.scheduled_start_iso);
  const teacherChangeLocked = minsLeft < (Number(settings.teacherLockHours) || 1) * 60;
  const joinCheck = bookingMod.canJoinBooking(b, conn);
  const costInfo = costMap
    ? (costMap.get(b.id) || null)
    : (aiEngine.getBookingCostMap([b.id], conn).get(b.id) || null);
  let actualDurationSec = costInfo && costInfo.durationSec ? Math.round(costInfo.durationSec) : 0;
  if (!actualDurationSec && b.started_at && b.completed_at) {
    const diff = (Date.parse(b.completed_at) - Date.parse(b.started_at)) / 1000;
    if (Number.isFinite(diff) && diff > 0 && diff < 7200) actualDurationSec = Math.round(diff);
  }
  return {
    id: b.id,
    studentId: b.student_id,
    familyId: b.family_id,
    studentNickname: stu ? stu.nickname : '',
    studentEmoji: stu ? stu.avatar_emoji : '🧒',
    studentLevel: stu ? stu.level : 1,
    scheduledStartIso: b.scheduled_start_iso,
    startedAt: b.started_at || null,
    completedAt: b.completed_at || null,
    durationMin: b.duration_min,
    actualDurationSec,
    teacherId: b.teacher_id,
    teacherName: teacher ? teacher.name : 'Auto-Assigned 1h Before Class',
    teacherRole: teacher ? teacher.roleTitle : '',
    teacherLockedBy: b.teacher_locked_by,
    teacherChangeLocked,
    outfitId: outfit ? outfit.id : null,
    outfitLabel: outfit ? outfit.label : null,
    outfitImage: outfit ? outfit.image : null,
    sceneId: scene ? scene.id : null,
    sceneName: scene ? scene.name : null,
    sceneEmoji: scene ? scene.emoji : null,
    status: b.status,
    subject: subjectsMod.normalizeSubject(b.subject),
    subjectLabel: subjectsMod.SUBJECTS[subjectsMod.normalizeSubject(b.subject)].label.th,
    subjectEmoji: subjectsMod.SUBJECTS[subjectsMod.normalizeSubject(b.subject)].emoji,
    isAutoScheduled: Boolean(b.is_auto_scheduled),
    parentOverrideUnlocked: Boolean(b.parent_override_unlocked),
    starsEarned: b.stars_earned,
    summary: b.summary,
    apiCostThb: costInfo ? Number(costInfo.costThb.toFixed(4)) : 0,
    apiInputTokens: costInfo ? costInfo.inputTokens : 0,
    apiOutputTokens: costInfo ? costInfo.outputTokens : 0,
    apiTotalTokens: costInfo ? costInfo.totalTokens : 0,
    apiTurnsCount: costInfo ? costInfo.turnsCount : 0,
    apiPeakContextTokens: costInfo ? costInfo.peakContextTokens : 0,
    apiEngineMode: costInfo ? costInfo.engineMode : '',
    hasExactMeter: Boolean(costInfo && costInfo.hasExactMeter),
    minsUntilStart: Math.round(minsLeft),
    graceMin: joinCheck.graceMin || 30,
    entryDeadlineIso: joinCheck.entryDeadlineIso || null,
    waitRemainingMin: joinCheck.waitRemainingMin ?? null,
    classroomEvents: (() => { try { return JSON.parse(b.classroom_events_json || '[]'); } catch (_) { return []; } })(),
    rescheduleStatus: b.reschedule_status || '',
    rescheduleRequestedIso: b.reschedule_requested_iso || null,
    rescheduleNote: b.reschedule_note || '',
    canReschedule: b.status === 'booked' && minsLeft > 0,
    canJoin: joinCheck.ok,
    joinMessage: joinCheck.message || 'Ready to enter VIP Classroom!',
    createdAt: b.created_at
  };
}

function assertStudentAccess(sess, studentRow) {
  if (!sess) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  if (!studentRow) throw Object.assign(new Error('Student not found'), { status: 404 });
  if (sess.role === 'superadmin') return true;
  if (sess.role === 'parent' && sess.familyId === studentRow.family_id) return true;
  if (sess.role === 'student' && sess.studentId === studentRow.id) return true;
  if (sess.role === 'student') {
    throw Object.assign(
      new Error('บัญชีที่เข้าสู่ระบบไม่ตรงกับหน้าน้องคนนี้ (อาจมีการสลับโปรไฟล์) กำลังรีเฟรชหน้าให้ตรงกันค่ะ'),
      { status: 403, code: 'session_mismatch' }
    );
  }
  throw Object.assign(new Error('Forbidden'), { status: 403 });
}

function assertParentAccess(sess, familyId = null) {
  if (!sess) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  if (sess.role === 'superadmin') return true;
  if (sess.role === 'parent' && (!familyId || sess.familyId === familyId)) return true;
  throw Object.assign(new Error('Parent or Super Admin access required'), { status: 403 });
}

function assertSuperAdmin(sess) {
  if (!sess || sess.role !== 'superadmin') throw Object.assign(new Error('Super Admin access required'), { status: 403 });
}

function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  rel = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');
  let fullPath = path.join(PUBLIC_DIR, rel);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    fullPath = path.join(PUBLIC_DIR, 'index.html');
  }
  const ext = path.extname(fullPath).toLowerCase();
  const baseName = path.basename(fullPath).toLowerCase();
  const noCache = ext === '.html' || ext === '.webmanifest' || baseName === 'sw.js';
  const headers = {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': noCache ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600',
    'x-content-type-options': 'nosniff'
  };
  res.writeHead(200, headers);
  pipeFileSafely(fs.createReadStream(fullPath), res);
}

function createServer(conn = dbMod.openDb(), opts = {}) {
  const verifySsoFn = typeof opts.verifyHomelabSso === 'function'
    ? opts.verifyHomelabSso
    : (req) => homelabSso.verifyHomelabAdminSession(req);
  // Periodic background housekeeping (reconcile missed bookings, clean expired 30-day clips & prune TTS cache)
  const sweepTimer = setInterval(() => {
    try {
      bookingMod.reconcileBookings(null, conn);
      momentsMod.cleanupExpiredMoments(conn);
      aiEngine.pruneTtsCache();
    } catch (_) { /* ignore */ }
  }, 5 * 60 * 1000);
  sweepTimer.unref();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    // Support running either at root `/` or behind Caddy `/brightspeak/`
    const rawPath = url.pathname.replace(/^\/brightspeak(?=\/|$)/, '') || '/';
    const p = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : '/';
    const method = req.method;

    try {
      // ── Health & Public Catalog ─────────────────────────
      if (p === '/api/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, service: 'brightspeak-academy', time: new Date().toISOString() });
      }

      if (p === '/api/catalog' && method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          teachers: TEACHERS.map((t) => ({
            id: t.id, name: t.name, gender: t.gender, age: t.age,
            roleTitle: t.roleTitle, accent: t.accent, personality: t.personality,
            catchphrases: t.catchphrases, accentColor: t.accentColor, badge: t.badge,
            outfits: t.outfits.map((o) => ({ id: o.id, label: o.label, image: o.image, color: o.color }))
          })),
          scenes: SCENES,
          games: GAME_MODES.map((g) => ({
            id: g.id, name: g.name, emoji: g.emoji, minLevel: g.minLevel, maxLevel: g.maxLevel,
            skill: g.skill, category: g.category || 'Core', description: g.description
          })),
          songs: SONGS.map((s) => ({
            id: s.id, title: s.title, emoji: s.emoji, phase: s.phase,
            minLevel: s.minLevel, maxLevel: s.maxLevel, minAge: s.minAge, maxAge: s.maxAge, skill: s.skill
          })),
          objectBank: {
            totalObjects: OBJECT_BANK.length,
            categoriesCount: CATEGORIES.length,
            categories: CATEGORIES
          },
          subjects: subjectsMod.listSubjects().map((sj) => ({ ...sj, sprite: enrollmentMod.SUBJECT_SPRITES[sj.id] || '' })),
          shopItems: rewardsMod.SHOP_ITEMS,
          videoLessons: videoLessonsMod.listVideoLessons(conn),
          storyWorldSummary: {
            storiesCount: storyworldMod.getStoryWorldCatalog().stories.length,
            phonicsUnitsCount: storyworldMod.getStoryWorldCatalog().phonicsUnits.length,
            stickersCount: storyworldMod.getStoryWorldCatalog().stickers.length
          }
        });
      }

      // ── StoryWorld Public Catalog & Free Edge-TTS Story/Phonics Speech ──
      if (p === '/api/storyworld/catalog' && method === 'GET') {
        return sendJson(res, 200, { ok: true, ...storyworldMod.getStoryWorldCatalog() });
      }

      if (p === '/api/tts/speak-sync' && method === 'POST') {
        const sess = auth.getSession(req);
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const body = await readJson(req);
        const text = String(body.text || '').trim();
        if (!text) return sendJson(res, 400, { ok: false, error: 'Missing text' });
        if (text.length > 600) {
          return sendJson(res, 400, { ok: false, error: 'Text too long (max 600 characters)' });
        }
        const rateKey = sess.studentId
          ? `stu:${sess.studentId}`
          : (sess.userId ? `usr:${sess.userId}` : `ip:${clientIp(req)}`);
        const rl = checkTtsRateLimit(rateKey);
        if (!rl.allowed) {
          return sendJson(res, 429, {
            ok: false,
            fallback: 'browser',
            error: rl.scope === 'minute'
              ? 'เรียกเสียงอ่านถี่เกินไป กรุณารอสักครู่ครับ'
              : 'ถึงโควตาเสียงอ่านรายชั่วโมงแล้ว กรุณาลองใหม่ภายหลังครับ'
          });
        }
        try {
          const out = await aiEngine.synthesizeStoryTtsWithTimings({
            text,
            teacherId: body.teacherId || 'maya',
            pace: ['slow', 'bedtime', 'normal'].includes(body.pace) ? body.pace : 'normal'
          });
          return sendJson(res, 200, {
            ok: true,
            hash: out.hash,
            audioUrl: `/api/tts/audio/${out.hash}.mp3`,
            timings: out.timings || [],
            cached: out.cached
          });
        } catch (err) {
          return sendJson(res, err.status || 503, { ok: false, fallback: 'browser', error: err.message });
        }
      }

      const ttsAudioMatch = /^\/api\/tts\/audio\/([a-f0-9]{40})\.mp3$/.exec(p);
      if (ttsAudioMatch && method === 'GET') {
        const sess = auth.getSession(req);
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const full = aiEngine.getCachedStoryTtsPath(ttsAudioMatch[1]);
        if (!full) return sendJson(res, 404, { ok: false, error: 'Audio not found' });
        const buf = await fs.promises.readFile(full);
        res.writeHead(200, {
          'content-type': 'audio/mpeg',
          'content-length': buf.length,
          'accept-ranges': 'bytes',
          'cache-control': 'public, max-age=86400'
        });
        return res.end(buf);
      }

      if (p === '/api/tts/speak' && method === 'POST') {
        const sess = auth.getSession(req);
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const body = await readJson(req);
        const text = String(body.text || '').trim();
        if (!text) return sendJson(res, 400, { ok: false, error: 'Missing text' });
        if (text.length > 600) {
          return sendJson(res, 400, { ok: false, error: 'Text too long (max 600 characters)' });
        }
        const rateKey = sess.studentId
          ? `stu:${sess.studentId}`
          : (sess.userId ? `usr:${sess.userId}` : `ip:${clientIp(req)}`);
        const rl = checkTtsRateLimit(rateKey);
        if (!rl.allowed) {
          return sendJson(res, 429, {
            ok: false,
            fallback: 'browser',
            error: rl.scope === 'minute'
              ? 'เรียกเสียงอ่านถี่เกินไป กรุณารอสักครู่ครับ'
              : 'ถึงโควตาเสียงอ่านรายชั่วโมงแล้ว กรุณาลองใหม่ภายหลังครับ'
          });
        }
        try {
          const out = await aiEngine.synthesizeStoryTts({
            text,
            teacherId: body.teacherId || 'maya',
            pace: ['slow', 'bedtime', 'normal'].includes(body.pace) ? body.pace : 'normal'
          });
          const buf = await fs.promises.readFile(out.filePath);
          res.writeHead(200, {
            'content-type': out.mimeType || 'audio/mpeg',
            'content-length': buf.length,
            'cache-control': 'public, max-age=86400'
          });
          return res.end(buf);
        } catch (err) {
          return sendJson(res, err.status || 503, { ok: false, fallback: 'browser', error: err.message });
        }
      }

      // ── Auth Routes ─────────────────────────────────────
      if (p === '/api/auth/me' && method === 'GET') {
        const sess = auth.getSession(req);
        if (!sess) return sendJson(res, 200, { ok: true, authenticated: false, user: null });
        const settings = dbMod.getAllSettings(conn);

        if (sess.role === 'student') {
          const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(sess.studentId);
          if (!stu || !isFamilyActive(stu.family_id, conn)) return sendJson(res, 200, { ok: true, authenticated: false, user: null });
          const fam = conn.prepare('SELECT id, name, family_code, plan_label, moments_enabled, student_schedule_mode FROM families WHERE id = ?').get(stu.family_id);
          const scheduleMode = bookingMod.resolveScheduleMode(stu.family_id, conn);
          let parentPreview = null;
          if (sess.previewParent && sess.previewParent.userId && settings.parentQuickChildPreviewEnabled !== false) {
            const pUsr = conn.prepare('SELECT id, family_id, role, display_name, status FROM users WHERE id = ?').get(sess.previewParent.userId);
            if (pUsr && pUsr.status === 'active') {
              const siblings = pUsr.role === 'superadmin'
                ? conn.prepare('SELECT id, nickname, avatar_emoji FROM students ORDER BY created_at ASC').all()
                : conn.prepare('SELECT id, nickname, avatar_emoji FROM students WHERE family_id = ? ORDER BY created_at ASC').all(pUsr.family_id);
              parentPreview = {
                active: true,
                role: pUsr.role,
                displayName: pUsr.display_name,
                students: siblings.map((x) => ({ id: x.id, nickname: x.nickname, avatarEmoji: x.avatar_emoji }))
              };
            }
          }
          return sendJson(res, 200, {
            ok: true, authenticated: true, role: 'student',
            family: fam, student: sanitizeStudent(stu, conn),
            scheduleMode,
            parentPreview,
            engineConfig: aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn),
            settings: sanitizeSettingsForClient(settings, false)
          });
        }

        const usr = conn.prepare('SELECT id, family_id, email, role, display_name, status, parent_pin_hash FROM users WHERE id = ?').get(sess.userId);
        if (!usr || usr.status !== 'active') return sendJson(res, 200, { ok: true, authenticated: false, user: null });
        const fam = usr.family_id ? conn.prepare('SELECT * FROM families WHERE id = ?').get(usr.family_id) : null;
        const scheduleMode = bookingMod.resolveScheduleMode(usr.family_id, conn);
        const students = usr.role === 'superadmin'
          ? conn.prepare('SELECT * FROM students ORDER BY created_at ASC').all().map((s) => sanitizeStudent(s, conn))
          : conn.prepare('SELECT * FROM students WHERE family_id = ? ORDER BY created_at ASC').all(usr.family_id).map((s) => sanitizeStudent(s, conn));
        const passkeyCount = conn.prepare('SELECT COUNT(*) AS n FROM webauthn_credentials WHERE user_id = ?').get(usr.id).n;
        return sendJson(res, 200, {
          ok: true, authenticated: true, role: usr.role,
          user: {
            id: usr.id, email: usr.email, displayName: usr.display_name, role: usr.role,
            familyId: usr.family_id, hasCustomPin: Boolean(usr.parent_pin_hash), passkeyCount
          },
          family: fam, scheduleMode, students,
          settings: sanitizeSettingsForClient(settings, usr.role === 'superadmin')
        });
      }

      // Public Auth Options Discovery (PIN / Homelab SSO / Passkey / Email — controlled by Admin)
      if (p === '/api/auth/options' && method === 'GET') {
        const settings = dbMod.getAllSettings(conn);
        const reqFamCode = String(url.searchParams.get('familyCode') || '').trim().toUpperCase();
        let fam = null;
        if (reqFamCode) {
          const fRow = conn.prepare('SELECT id, name, family_code FROM families WHERE UPPER(family_code) = ?').get(reqFamCode);
          if (fRow && isFamilyActive(fRow.id, conn)) fam = fRow;
        }
        const ssoEnabled = settings.parentAuthSsoEnabled !== false;
        const ssoInfo = ssoEnabled ? await verifySsoFn(req) : { available: false, reason: 'disabled' };
        const passkeyEnabled = settings.parentAuthPasskeyEnabled !== false;
        let passkeyCount = 0;
        if (passkeyEnabled) {
          if (fam) {
            passkeyCount = conn.prepare(`
              SELECT COUNT(*) AS n FROM webauthn_credentials c
              JOIN users u ON u.id = c.user_id
              WHERE u.status = 'active' AND (u.family_id = ? OR u.role = 'superadmin')
            `).get(fam.id).n;
          } else {
            passkeyCount = conn.prepare(`
              SELECT COUNT(*) AS n FROM webauthn_credentials c
              JOIN users u ON u.id = c.user_id
              WHERE u.status = 'active'
            `).get().n;
          }
        }
        const rp = webauthnMod.deriveRpContext(req);
        return sendJson(res, 200, {
          ok: true,
          defaultMethod: settings.parentAuthDefaultMethod || 'pin',
          quickChildPreviewEnabled: settings.parentQuickChildPreviewEnabled !== false,
          methods: {
            pin: {
              enabled: settings.parentAuthPinEnabled !== false,
              hasFamily: Boolean(fam),
              familyName: fam ? fam.name : '',
              familyCode: fam ? fam.family_code : ''
            },
            sso: {
              enabled: ssoEnabled,
              ready: Boolean(ssoInfo && ssoInfo.available),
              user: ssoInfo && ssoInfo.available ? ssoInfo.user : null,
              reason: ssoInfo && !ssoInfo.available ? ssoInfo.reason : null
            },
            passkey: {
              enabled: passkeyEnabled,
              registeredCount: passkeyCount,
              rpId: rp.rpId,
              isHttps: isHttpsRequest(req) || rp.rpId === 'localhost' || rp.rpId === '127.0.0.1'
            },
            email: { enabled: true }
          }
        });
      }

      // Method 1: Parent 4-Digit PIN Login (scoped to remembered familyCode)
      if (p === '/api/auth/parent-pin' && method === 'POST') {
        const settings = dbMod.getAllSettings(conn);
        if (settings.parentAuthPinEnabled === false) {
          return sendJson(res, 403, { ok: false, error: 'ผู้ดูแลระบบปิดการเข้าสู่ระบบด้วย PIN ผู้ปกครองไว้ค่ะ' });
        }
        const body = await readJson(req);
        const famCode = String(body.familyCode || '').trim().toUpperCase();
        const pin = String(body.pin || '').trim();
        const ipKey = `parent-pin-ip:${clientIp(req)}`;
        const famKey = `parent-pin-fam:${famCode || 'default'}`;
        if (authLocked(ipKey, 20) || authLocked(famKey, 8)) return tooManyAttempts(res);
        if (!famCode || !/^\d{4}$/.test(pin)) {
          return sendJson(res, 400, { ok: false, error: 'กรุณาระบุรหัสบ้านและรหัส PIN ผู้ปกครอง 4 หลักค่ะ' });
        }
        const fam = conn.prepare('SELECT * FROM families WHERE UPPER(family_code) = ?').get(famCode);
        if (!fam || !isFamilyActive(fam.id, conn)) {
          noteAuthFailure(ipKey);
          noteAuthFailure(famKey);
          return sendJson(res, 401, { ok: false, error: 'รหัสบ้านหรือรหัส PIN ผู้ปกครองไม่ถูกต้องค่ะ' });
        }
        const candidates = conn.prepare("SELECT * FROM users WHERE family_id = ? AND status = 'active' ORDER BY CASE role WHEN 'superadmin' THEN 0 ELSE 1 END, created_at ASC").all(fam.id);
        let matched = null;
        for (const u of candidates) {
          const hashToCheck = u.parent_pin_hash ? u.parent_pin_hash : u.password_hash;
          if (hashToCheck && dbMod.verifyPassword(pin, hashToCheck)) {
            matched = u;
            break;
          }
        }
        if (!matched) {
          noteAuthFailure(ipKey);
          noteAuthFailure(famKey);
          return sendJson(res, 401, { ok: false, error: 'รหัส PIN ผู้ปกครอง 4 หลักไม่ถูกต้องค่ะ' });
        }
        authFailures.delete(famKey);
        const cookie = auth.makeSessionCookie({ role: matched.role, userId: matched.id, familyId: matched.family_id, email: matched.email }, isHttpsRequest(req));
        return sendJson(res, 200, {
          ok: true, role: matched.role, method: 'pin',
          user: { id: matched.id, email: matched.email, displayName: matched.display_name, role: matched.role, familyId: matched.family_id }
        }, { 'set-cookie': cookie });
      }

      // Method 2: Homelab Dashboard Admin SSO (1-tap when lab_session admin cookie is valid)
      if (p === '/api/auth/homelab-sso' && method === 'POST') {
        const settings = dbMod.getAllSettings(conn);
        if (settings.parentAuthSsoEnabled === false) {
          return sendJson(res, 403, { ok: false, error: 'ผู้ดูแลระบบปิดการเข้าสู่ระบบด้วยบัญชี Homelab (SSO) ไว้ค่ะ' });
        }
        const ssoInfo = await verifySsoFn(req);
        if (!ssoInfo || !ssoInfo.available) {
          const msg = ssoInfo && ssoInfo.reason === 'not_admin_role'
            ? 'บัญชี Homelab บนเครื่องนี้ไม่ใช่สิทธิ์ Admin (เป็นบัญชีคนในบ้าน) จึงไม่สามารถใช้ SSO เข้าหน้าแอดมินได้ค่ะ'
            : 'ยังไม่พบการล็อกอินบัญชี Admin ของ Homelab Dashboard บนเบราว์เซอร์นี้ค่ะ';
          return sendJson(res, 401, { ok: false, error: msg, reason: ssoInfo ? ssoInfo.reason : 'unauthenticated' });
        }
        const usr = conn.prepare("SELECT * FROM users WHERE role = 'superadmin' AND status = 'active' ORDER BY created_at ASC LIMIT 1").get();
        if (!usr) return sendJson(res, 404, { ok: false, error: 'ไม่พบบัญชี Super Admin ในระบบ BrightSpeak' });
        const cookie = auth.makeSessionCookie({ role: usr.role, userId: usr.id, familyId: usr.family_id, email: usr.email }, isHttpsRequest(req));
        return sendJson(res, 200, {
          ok: true, role: usr.role, method: 'sso', ssoUser: ssoInfo.user,
          user: { id: usr.id, email: usr.email, displayName: usr.display_name, role: usr.role, familyId: usr.family_id }
        }, { 'set-cookie': cookie });
      }

      // Method 3: Passkey (WebAuthn Face ID / Touch ID) — Login Options & Verify
      if (p === '/api/auth/passkey/login/options' && method === 'POST') {
        const settings = dbMod.getAllSettings(conn);
        if (settings.parentAuthPasskeyEnabled === false) {
          return sendJson(res, 403, { ok: false, error: 'ผู้ดูแลระบบปิดการเข้าสู่ระบบด้วย Passkey (Face ID / Touch ID) ไว้ค่ะ' });
        }
        const body = await readJson(req);
        const famCode = String(body.familyCode || '').trim().toUpperCase();
        let fam = null;
        if (famCode) {
          const fRow = conn.prepare('SELECT id FROM families WHERE UPPER(family_code) = ?').get(famCode);
          if (fRow && isFamilyActive(fRow.id, conn)) fam = fRow;
        }
        const creds = fam
          ? conn.prepare(`
              SELECT c.credential_id, c.transports_json FROM webauthn_credentials c
              JOIN users u ON u.id = c.user_id
              WHERE u.status = 'active' AND (u.family_id = ? OR u.role = 'superadmin')
            `).all(fam.id)
          : conn.prepare(`
              SELECT c.credential_id, c.transports_json FROM webauthn_credentials c
              JOIN users u ON u.id = c.user_id
              WHERE u.status = 'active'
            `).all();
        if (!creds.length) {
          return sendJson(res, 404, { ok: false, error: 'ยังไม่ได้ลงทะเบียน Face ID / Touch ID ในระบบ กรุณาเข้าด้วย PIN หรืออีเมลก่อนแล้วไปลงทะเบียนในตั้งค่าค่ะ' });
        }
        const rp = webauthnMod.deriveRpContext(req);
        const opt = webauthnMod.beginAuthentication({ rpId: rp.rpId, origin: rp.origin, familyId: fam ? fam.id : null, allowCredentials: creds });
        return sendJson(res, 200, { ok: true, ...opt });
      }

      if (p === '/api/auth/passkey/login/verify' && method === 'POST') {
        const settings = dbMod.getAllSettings(conn);
        if (settings.parentAuthPasskeyEnabled === false) {
          return sendJson(res, 403, { ok: false, error: 'ผู้ดูแลระบบปิดการเข้าสู่ระบบด้วย Passkey (Face ID / Touch ID) ไว้ค่ะ' });
        }
        const ipKey = `passkey-ip:${clientIp(req)}`;
        if (authLocked(ipKey, 20)) return tooManyAttempts(res);
        const body = await readJson(req);
        const challengeId = String(body.challengeId || '');
        const credentialId = String(body.credentialId || body.id || '');
        const cred = conn.prepare('SELECT * FROM webauthn_credentials WHERE credential_id = ?').get(credentialId);
        if (!cred) {
          noteAuthFailure(ipKey);
          return sendJson(res, 401, { ok: false, error: 'ไม่พบ Passkey นี้ในระบบค่ะ' });
        }
        const usr = conn.prepare('SELECT * FROM users WHERE id = ?').get(cred.user_id);
        if (!usr || usr.status !== 'active') {
          return sendJson(res, 403, { ok: false, error: 'บัญชีผู้ปกครองนี้ไม่ได้เปิดใช้งานค่ะ' });
        }
        const rp = webauthnMod.deriveRpContext(req);
        try {
          const vr = webauthnMod.verifyAuthentication({
            challengeId,
            response: body.response || {},
            credential: cred,
            expectedOrigin: rp.origin,
            expectedRpId: rp.rpId
          });
          conn.prepare('UPDATE webauthn_credentials SET sign_count = ?, last_used_at = ? WHERE id = ?')
            .run(vr.newSignCount, new Date().toISOString(), cred.id);
        } catch (err) {
          noteAuthFailure(ipKey);
          throw err;
        }
        const cookie = auth.makeSessionCookie({ role: usr.role, userId: usr.id, familyId: usr.family_id, email: usr.email }, isHttpsRequest(req));
        return sendJson(res, 200, {
          ok: true, role: usr.role, method: 'passkey', deviceName: cred.device_name,
          user: { id: usr.id, email: usr.email, displayName: usr.display_name, role: usr.role, familyId: usr.family_id }
        }, { 'set-cookie': cookie });
      }

      if (p === '/api/auth/login' && method === 'POST') {
        const body = await readJson(req);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const ipKey = `login-ip:${clientIp(req)}`;
        const emailKey = `login-email:${email}`;
        if (authLocked(ipKey, 20) || authLocked(emailKey, 8)) return tooManyAttempts(res);
        const usr = conn.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!usr || !dbMod.verifyPassword(password, usr.password_hash)) {
          noteAuthFailure(ipKey);
          noteAuthFailure(emailKey);
          return sendJson(res, 401, { ok: false, error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
        }
        if (usr.status === 'pending') return sendJson(res, 403, { ok: false, error: 'บัญชีผู้ปกครองนี้กำลังรอ Super Admin อนุมัติค่ะ' });
        if (usr.status !== 'active') return sendJson(res, 403, { ok: false, error: 'บัญชีถูกระงับการใช้งาน' });

        const cookie = auth.makeSessionCookie({ role: usr.role, userId: usr.id, familyId: usr.family_id, email: usr.email }, isHttpsRequest(req));
        return sendJson(res, 200, {
          ok: true, role: usr.role,
          user: { id: usr.id, email: usr.email, displayName: usr.display_name, role: usr.role, familyId: usr.family_id }
        }, { 'set-cookie': cookie });
      }

      if (p === '/api/auth/register-parent' && method === 'POST') {
        const body = await readJson(req);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const displayName = cleanText(body.displayName, 60);
        const familyName = cleanText(body.familyName, 80);
        const regKey = `register-ip:${clientIp(req)}`;
        if (authLocked(regKey, 5)) return tooManyAttempts(res);
        noteAuthFailure(regKey); // count every registration attempt — 5 per 15 min per IP is plenty
        if (!email || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || password.length < 4 || !displayName || !familyName) {
          return sendJson(res, 400, { ok: false, error: 'กรุณากรอกชื่อครอบครัว, ชื่อผู้ปกครอง, อีเมล และรหัสผ่านอย่างน้อย 4 ตัวอักษร' });
        }
        const exists = conn.prepare('SELECT id FROM users WHERE email = ?').get(email);
        if (exists) return sendJson(res, 409, { ok: false, error: 'อีเมลนี้ลงทะเบียนไว้แล้วค่ะ' });

        const now = new Date().toISOString();
        const famId = dbMod.genId('fam_');
        const code = dbMod.genFamilyCode();
        conn.prepare('INSERT INTO families (id, name, family_code, created_at) VALUES (?, ?, ?, ?)').run(famId, familyName, code, now);
        conn.prepare(`
          INSERT INTO users (id, family_id, email, password_hash, role, display_name, status, created_at)
          VALUES (?, ?, ?, ?, 'parent', ?, 'pending', ?)
        `).run(dbMod.genId('usr_'), famId, email, dbMod.hashPassword(password), displayName, now);
        return sendJson(res, 201, {
          ok: true, status: 'pending', familyCode: code,
          message: 'ลงทะเบียนบัญชีผู้ปกครองเรียบร้อย! รอ Super Admin (บังยี) กดอนุมัติในหน้าแอดมินค่ะ'
        });
      }

      if (p === '/api/auth/logout' && method === 'POST') {
        return sendJson(res, 200, { ok: true }, { 'set-cookie': auth.makeLogoutCookie() });
      }

      // Family code lookup for Student iPad Kiosk Lobby
      if (p === '/api/auth/family-code' && method === 'POST') {
        const body = await readJson(req);
        const code = String(body.familyCode || '').trim().toUpperCase();
        const famKey = `family-code-ip:${clientIp(req)}`;
        if (authLocked(famKey, 15)) return tooManyAttempts(res);
        const fam = conn.prepare('SELECT id, name, family_code, plan_label, moments_enabled FROM families WHERE UPPER(family_code) = ?').get(code);
        if (!fam) {
          noteAuthFailure(famKey);
          return sendJson(res, 404, { ok: false, error: 'ไม่พบรหัสครอบครัวนี้ค่ะ กรุณาตรวจสอบรหัสจากผู้ปกครอง' });
        }
        if (!isFamilyActive(fam.id, conn)) {
          return sendJson(res, 403, { ok: false, error: 'บัญชีครอบครัวนี้กำลังรอแอดมินอนุมัติหรือถูกระงับการใช้งานค่ะ' });
        }
        const kids = conn.prepare('SELECT id, name, nickname, age, avatar_emoji, avatar_sprite, level, total_stars, streak_days FROM students WHERE family_id = ? ORDER BY created_at ASC').all(fam.id).map((k) => {
          const sp = rewardsMod.resolveAvatarSprite(k);
          const enr = enrollmentMod.getEnrolledSubjectIds(k.id, conn);
          return { ...k, avatar_sprite: sp, avatar_sprite_url: rewardsMod.getSpriteUrl(sp), enrolled_subjects: enr };
        });
        return sendJson(res, 200, { ok: true, family: fam, students: kids });
      }

      // Student PIN login — returns full session directly for instant 1-tap iPad entry!
      if (p === '/api/auth/student-pin' && method === 'POST') {
        const body = await readJson(req);
        const studentId = String(body.studentId || '');
        const pin = String(body.pin || '').trim();
        // 4-digit PINs are only 10,000 combinations — lock a profile after 8 misses and an IP after 25
        const pinIpKey = `pin-ip:${clientIp(req)}`;
        const pinStuKey = `pin-stu:${studentId}`;
        if (authLocked(pinIpKey, 25) || authLocked(pinStuKey, 8)) return tooManyAttempts(res);
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
        if (!stu || stu.pin_code !== pin) {
          noteAuthFailure(pinIpKey);
          noteAuthFailure(pinStuKey);
          return sendJson(res, 401, { ok: false, error: 'รหัส PIN 4 หลักไม่ถูกต้องค่ะ ลองใหม่อีกครั้งนะ!' });
        }
        if (!isFamilyActive(stu.family_id, conn)) {
          return sendJson(res, 403, { ok: false, error: 'บัญชีครอบครัวยังไม่ได้รับอนุมัติหรือถูกระงับการใช้งานค่ะ' });
        }
        authFailures.delete(pinStuKey);
        const fam = conn.prepare('SELECT id, name, family_code, plan_label, moments_enabled, student_schedule_mode FROM families WHERE id = ?').get(stu.family_id);
        const settings = dbMod.getAllSettings(conn);
        const scheduleMode = bookingMod.resolveScheduleMode(stu.family_id, conn);
        const cookie = auth.makeSessionCookie({ role: 'student', studentId: stu.id, familyId: stu.family_id }, isHttpsRequest(req));
        return sendJson(res, 200, {
          ok: true,
          authenticated: true,
          role: 'student',
          family: fam,
          student: sanitizeStudent(stu, conn),
          scheduleMode,
          engineConfig: aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn),
          settings: sanitizeSettingsForClient(settings, false)
        }, { 'set-cookie': cookie });
      }

      // ── Authenticated Routes Below ──────────────────────
      const sess = auth.getSession(req);

      // Parent/Admin: Set or clear 4-digit Parent PIN
      if (p === '/api/auth/parent-pin/set' && method === 'POST') {
        assertParentAccess(sess);
        const body = await readJson(req);
        const rawPin = String(body.pin ?? '').trim();
        if (rawPin === '') {
          conn.prepare("UPDATE users SET parent_pin_hash = '' WHERE id = ?").run(sess.userId);
          return sendJson(res, 200, { ok: true, hasCustomPin: false, message: 'รีเซ็ตให้ใช้รหัสผ่านเดิมเป็น PIN แล้วค่ะ' });
        }
        if (!/^\d{4}$/.test(rawPin)) {
          return sendJson(res, 400, { ok: false, error: 'PIN ผู้ปกครองต้องเป็นตัวเลข 4 หลักเท่านั้นค่ะ (เช่น 2569)' });
        }
        conn.prepare('UPDATE users SET parent_pin_hash = ? WHERE id = ?').run(dbMod.hashPassword(rawPin), sess.userId);
        return sendJson(res, 200, { ok: true, hasCustomPin: true, message: 'บันทึก PIN ผู้ปกครอง 4 หลักเรียบร้อยแล้วค่ะ!' });
      }

      // Parent/Admin: Manage Passkeys (Face ID / Touch ID / Windows Hello)
      if (p === '/api/auth/passkey/list' && method === 'GET') {
        assertParentAccess(sess);
        const rows = conn.prepare(`
          SELECT id, user_id, credential_id, alg, sign_count, device_name, created_at, last_used_at
          FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at DESC
        `).all(sess.userId);
        return sendJson(res, 200, {
          ok: true,
          passkeys: rows.map((r) => ({
            id: r.id,
            deviceName: r.device_name,
            alg: r.alg,
            signCount: r.sign_count,
            createdAt: r.created_at,
            lastUsedAt: r.last_used_at
          }))
        });
      }

      if (p === '/api/auth/passkey/register/options' && method === 'POST') {
        assertParentAccess(sess);
        const usr = conn.prepare('SELECT id, family_id, email, display_name FROM users WHERE id = ?').get(sess.userId);
        if (!usr) return sendJson(res, 404, { ok: false, error: 'User not found' });
        const existing = conn.prepare('SELECT credential_id FROM webauthn_credentials WHERE user_id = ?').all(usr.id).map((r) => r.credential_id);
        const rp = webauthnMod.deriveRpContext(req);
        const opt = webauthnMod.beginRegistration({
          user: usr,
          rpId: rp.rpId,
          rpName: rp.rpName,
          origin: rp.origin,
          existingCredentialIds: existing
        });
        return sendJson(res, 200, { ok: true, ...opt });
      }

      if (p === '/api/auth/passkey/register/verify' && method === 'POST') {
        assertParentAccess(sess);
        const body = await readJson(req);
        const rp = webauthnMod.deriveRpContext(req);
        const verified = webauthnMod.verifyRegistration({
          challengeId: String(body.challengeId || ''),
          response: body.response || {},
          expectedOrigin: rp.origin,
          expectedRpId: rp.rpId
        });
        if (verified.userId !== sess.userId) {
          return sendJson(res, 403, { ok: false, error: 'Session ไม่ตรงกับผู้ใช้ที่ขอลงทะเบียน Passkey' });
        }
        const exists = conn.prepare('SELECT id FROM webauthn_credentials WHERE credential_id = ?').get(verified.credentialId);
        if (exists) {
          return sendJson(res, 409, { ok: false, error: 'อุปกรณ์นี้ลงทะเบียน Passkey ไว้แล้วค่ะ' });
        }
        const id = dbMod.genId('pk_');
        const deviceName = cleanText(body.deviceName || 'อุปกรณ์นี้ (Face ID / Touch ID)', 60) || 'อุปกรณ์นี้';
        const now = new Date().toISOString();
        conn.prepare(`
          INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key_spki, alg, sign_count, device_name, transports_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, sess.userId, verified.credentialId, verified.publicKeySpki, verified.alg, verified.signCount, deviceName, JSON.stringify(verified.transports || []), now);
        return sendJson(res, 201, {
          ok: true,
          passkey: { id, deviceName, alg: verified.alg, signCount: verified.signCount, createdAt: now, lastUsedAt: null }
        });
      }

      const pkDelMatch = /^\/api\/auth\/passkey\/([^/]+)$/.exec(p);
      if (pkDelMatch && method === 'DELETE') {
        assertParentAccess(sess);
        const pk = conn.prepare('SELECT id, user_id FROM webauthn_credentials WHERE id = ?').get(pkDelMatch[1]);
        if (!pk) return sendJson(res, 404, { ok: false, error: 'ไม่พบ Passkey ที่ต้องการลบ' });
        if (sess.role !== 'superadmin' && pk.user_id !== sess.userId) {
          return sendJson(res, 403, { ok: false, error: 'ไม่มีสิทธิ์ลบ Passkey ของผู้อื่น' });
        }
        conn.prepare('DELETE FROM webauthn_credentials WHERE id = ?').run(pk.id);
        return sendJson(res, 200, { ok: true });
      }

      // Parent/Admin Quick Preview Student View (1-tap switch without logging out parent!)
      if (p === '/api/auth/preview-student' && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const settings = dbMod.getAllSettings(conn);
        if (settings.parentQuickChildPreviewEnabled === false) {
          return sendJson(res, 403, { ok: false, error: 'ผู้ดูแลระบบปิดโหมดสลับดูหน้าลูกไว้ค่ะ' });
        }
        const actingParent = (sess.role === 'parent' || sess.role === 'superadmin')
          ? { role: sess.role, userId: sess.userId, familyId: sess.familyId, email: sess.email }
          : (sess.previewParent && sess.previewParent.userId ? sess.previewParent : null);
        if (!actingParent) {
          return sendJson(res, 403, { ok: false, error: 'เฉพาะผู้ปกครองหรือแอดมินเท่านั้นที่ใช้โหมดดูหน้าลูกได้ค่ะ' });
        }
        const pUsr = conn.prepare('SELECT id, family_id, email, role, display_name, status FROM users WHERE id = ?').get(actingParent.userId);
        if (!pUsr || pUsr.status !== 'active') {
          return sendJson(res, 401, { ok: false, error: 'บัญชีผู้ปกครองหมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่ค่ะ' });
        }
        const body = await readJson(req);
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(String(body.studentId || ''));
        if (!stu) return sendJson(res, 404, { ok: false, error: 'ไม่พบโปรไฟล์น้องค่ะ' });
        if (pUsr.role !== 'superadmin' && stu.family_id !== pUsr.family_id) {
          return sendJson(res, 403, { ok: false, error: 'ไม่มีสิทธิ์เข้าดูโปรไฟล์น้องของครอบครัวอื่นค่ะ' });
        }
        const cookie = auth.makeSessionCookie({
          role: 'student',
          studentId: stu.id,
          familyId: stu.family_id,
          previewParent: {
            role: pUsr.role,
            userId: pUsr.id,
            familyId: pUsr.family_id,
            email: pUsr.email
          }
        }, isHttpsRequest(req));
        return sendJson(res, 200, { ok: true, studentId: stu.id, studentNickname: stu.nickname }, { 'set-cookie': cookie });
      }

      // Return directly from Student Preview -> Parent/Admin Portal (1-tap!)
      if (p === '/api/auth/exit-preview' && method === 'POST') {
        if (!sess || !sess.previewParent || !sess.previewParent.userId) {
          return sendJson(res, 403, { ok: false, error: 'ไม่ได้อยู่ในโหมดดูหน้าลูกของผู้ปกครองค่ะ' });
        }
        const pUsr = conn.prepare('SELECT id, family_id, email, role, display_name, status FROM users WHERE id = ?').get(sess.previewParent.userId);
        if (!pUsr || pUsr.status !== 'active') {
          return sendJson(res, 401, { ok: false, error: 'บัญชีผู้ปกครองถูกระงับหรือไม่พบในระบบ' });
        }
        const cookie = auth.makeSessionCookie({
          role: pUsr.role,
          userId: pUsr.id,
          familyId: pUsr.family_id,
          email: pUsr.email
        }, isHttpsRequest(req));
        return sendJson(res, 200, {
          ok: true,
          role: pUsr.role,
          user: { id: pUsr.id, email: pUsr.email, displayName: pUsr.display_name, role: pUsr.role, familyId: pUsr.family_id }
        }, { 'set-cookie': cookie });
      }

      // Students CRUD (Multi-tenant)
      if (p === '/api/students' && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        let rows;
        if (sess.role === 'superadmin') rows = conn.prepare('SELECT * FROM students ORDER BY created_at ASC').all();
        else if (sess.role === 'parent') rows = conn.prepare('SELECT * FROM students WHERE family_id = ? ORDER BY created_at ASC').all(sess.familyId);
        else rows = conn.prepare('SELECT * FROM students WHERE id = ?').all(sess.studentId);
        return sendJson(res, 200, { ok: true, students: rows.map((s) => sanitizeStudent(s, conn)) });
      }

      if (p === '/api/students' && method === 'POST') {
        assertParentAccess(sess);
        const body = await readJson(req);
        const targetFamilyId = sess.role === 'superadmin' && body.familyId ? body.familyId : sess.familyId;
        const name = cleanText(body.name, 60);
        const nickname = cleanText(body.nickname || name, 40);
        if (!name) return sendJson(res, 400, { ok: false, error: 'กรุณาระบุชื่อน้อง' });
        if (sess.role === 'superadmin' && body.familyId && !conn.prepare('SELECT id FROM families WHERE id = ?').get(body.familyId)) {
          return sendJson(res, 404, { ok: false, error: 'Family not found' });
        }
        const id = dbMod.genId('stu_');
        const settings = dbMod.getAllSettings(conn);
        const avatarEmoji = cleanText(body.avatarEmoji || '🦁', 8) || '🦁';
        const avatarSprite = (body.avatarSprite && rewardsMod.SHOP_ITEM_MAP.has(body.avatarSprite))
          ? body.avatarSprite
          : (rewardsMod.EMOJI_TO_SPRITE[avatarEmoji] || 'avatar-lion');
        conn.prepare(`
          INSERT INTO students (
            id, family_id, name, nickname, age, avatar_emoji, avatar_sprite, equipped_companion, pin_code, level,
            monthly_target_classes, daily_minutes_cap, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id, targetFamilyId, name, nickname,
          clampInt(body.age, 3, 14, 7),
          avatarEmoji, avatarSprite, avatarSprite,
          String(body.pinCode || '1234').replace(/\D/g, '').slice(0, 4).padStart(4, '0'),
          Math.max(0, Math.min(6, Number(body.level ?? 0))),
          Math.max(4, Math.min(30, Number(body.monthlyTargetClasses) || settings.defaultMonthlyTarget || 16)),
          Math.max(10, Math.min(60, Number(body.dailyMinutesCap) || 20)),
          new Date().toISOString()
        );
        // Optional explicit subject enrollment right on profile creation (otherwise student must enroll first!)
        if (Array.isArray(body.enrollSubjects)) {
          for (const sj of body.enrollSubjects) {
            if (subjectsMod.SUBJECTS[sj]) {
              enrollmentMod.enrollSubject({ studentId: id, subjectId: sj, status: 'enrolled', actorRole: sess.role }, conn);
            }
          }
        }
        return sendJson(res, 201, { ok: true, student: sanitizeStudent(conn.prepare('SELECT * FROM students WHERE id = ?').get(id), conn) });
      }

      const stuMatch = /^\/api\/students\/([^/]+)$/.exec(p);
      if (stuMatch && method === 'PATCH') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuMatch[1]);
        assertStudentAccess(sess, stu);
        assertParentAccess(sess, stu.family_id);
        const body = await readJson(req);
        // Pronunciation strictness is an admin decision ('' = follow the global default) — validate before changing anything
        let pronLevel = null;
        if (body.pronunciationStrictness !== undefined && body.pronunciationStrictness !== null) {
          if (sess.role !== 'superadmin') return sendJson(res, 403, { ok: false, error: 'Only admin can change pronunciation strictness' });
          pronLevel = String(body.pronunciationStrictness);
          if (!['', 'participation', 'gentle', 'standard', 'strict'].includes(pronLevel)) return sendJson(res, 400, { ok: false, error: 'Invalid pronunciation strictness' });
        }
        const fields = [];
        const vals = [];
        const map = {
          name: 'name', nickname: 'nickname', age: 'age', avatarEmoji: 'avatar_emoji',
          pinCode: 'pin_code', level: 'level', placementDone: 'placement_done',
          monthlyTargetClasses: 'monthly_target_classes', dailyMinutesCap: 'daily_minutes_cap'
        };
        // Validate every field — these values feed the curriculum level, timers and dashboards
        const normalize = {
          name: (v) => cleanText(v, 60) || stu.name,
          nickname: (v) => cleanText(v, 40) || stu.nickname,
          age: (v) => clampInt(v, 3, 14, stu.age),
          avatarEmoji: (v) => cleanText(v, 8) || stu.avatar_emoji,
          pinCode: (v) => String(v).replace(/\D/g, '').slice(0, 4).padStart(4, '0'),
          level: (v) => clampInt(v, 0, 6, stu.level),
          placementDone: (v) => (v ? 1 : 0),
          monthlyTargetClasses: (v) => clampInt(v, 4, 30, stu.monthly_target_classes),
          dailyMinutesCap: (v) => clampInt(v, 10, 60, stu.daily_minutes_cap)
        };
        for (const [k, col] of Object.entries(map)) {
          if (body[k] !== undefined && body[k] !== null) {
            fields.push(`${col} = ?`);
            vals.push(normalize[k](body[k]));
          }
        }
        if (body.englishLevel !== undefined && body.englishLevel !== null) {
          subjectsMod.setEnglishLevel(stu, clampInt(body.englishLevel, 0, 6, 0), conn);
        }
        if (body.mathLevel !== undefined && body.mathLevel !== null) {
          subjectsMod.math.setLevel(stu, clampInt(body.mathLevel, 0, 8, 0), conn, 'manual');
        }
        if (pronLevel !== null) {
          fields.push('pronunciation_strictness = ?');
          vals.push(pronLevel);
        }
        if (body.engineOverride !== undefined && sess.role === 'superadmin') {
          fields.push('engine_override_json = ?');
          vals.push(body.engineOverride ? JSON.stringify(body.engineOverride) : null);
        }
        if (fields.length) {
          vals.push(stu.id);
          conn.prepare(`UPDATE students SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
        }
        return sendJson(res, 200, { ok: true, student: sanitizeStudent(conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id), conn) });
      }

      if (stuMatch && method === 'DELETE') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuMatch[1]);
        assertStudentAccess(sess, stu);
        assertParentAccess(sess, stu.family_id);
        conn.prepare('DELETE FROM students WHERE id = ?').run(stu.id);
        return sendJson(res, 200, { ok: true });
      }

      // ── Course Enrollment & Weekly Timetable Configuration ──
      if (p === '/api/enrollments/pending' && method === 'GET') {
        assertParentAccess(sess);
        const famId = sess.role === 'superadmin' ? null : sess.familyId;
        return sendJson(res, 200, { ok: true, pending: enrollmentMod.getPendingEnrollments(famId, conn) });
      }

      const stuEnrMatch = /^\/api\/students\/([^/]+)\/enrollments$/.exec(p);
      if (stuEnrMatch && method === 'GET') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuEnrMatch[1]);
        assertStudentAccess(sess, stu);
        return sendJson(res, 200, { ok: true, enrollments: enrollmentMod.getStudentEnrollments(stu.id, conn) });
      }
      if (stuEnrMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuEnrMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const subjectId = String(body.subjectId || body.subject || '');
        const isParentOrAdmin = sess.role === 'parent' || sess.role === 'superadmin';
        // Optional initial level setting by parent/admin during enrollment
        if (isParentOrAdmin && subjectId === 'english' && body.level !== undefined && body.level !== null && body.level !== '') {
          subjectsMod.setEnglishLevel(stu, clampInt(body.level, 0, 6, 0), conn);
        }
        if (isParentOrAdmin && subjectId === 'math' && body.level !== undefined && body.level !== null && body.level !== '') {
          subjectsMod.math.setLevel(stu, clampInt(body.level, 0, 8, 0), conn, 'manual');
        }
        const enrollment = enrollmentMod.enrollSubject({
          studentId: stu.id,
          subjectId,
          status: body.status || 'enrolled',
          weeklyDays: body.weeklyDays || body.days || null,
          preferredHour: body.preferredHour ?? body.hour ?? null,
          preferredMinute: body.preferredMinute ?? body.minute ?? null,
          durationMin: body.durationMin ?? null,
          monthlyTarget: body.monthlyTarget ?? body.targetCount ?? null,
          actorRole: sess.role
        }, conn);

        let scheduleResult = null;
        if (isParentOrAdmin && enrollment.isEnrolled && body.autoSchedule) {
          scheduleResult = bookingMod.autoScheduleMonth(stu.id, {
            subject: subjectId,
            days: enrollment.weeklyDays,
            hour: enrollment.preferredHour,
            minute: enrollment.preferredMinute,
            durationMin: enrollment.durationMin,
            targetCount: enrollment.monthlyTarget
          }, conn);
        }
        const freshStu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
        return sendJson(res, 201, {
          ok: true,
          enrollment: enrollmentMod.getStudentEnrollments(stu.id, conn).find((e) => e.subjectId === subjectId),
          enrollments: enrollmentMod.getStudentEnrollments(stu.id, conn),
          scheduleResult,
          student: sanitizeStudent(freshStu, conn)
        });
      }

      const stuEnrItemMatch = /^\/api\/students\/([^/]+)\/enrollments\/([^/]+)$/.exec(p);
      if (stuEnrItemMatch && method === 'PATCH') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuEnrItemMatch[1]);
        assertStudentAccess(sess, stu);
        assertParentAccess(sess, stu.family_id);
        const subjectId = stuEnrItemMatch[2];
        const body = await readJson(req);
        const enrollment = enrollmentMod.enrollSubject({
          studentId: stu.id,
          subjectId,
          status: body.status || 'enrolled',
          weeklyDays: body.weeklyDays || body.days || null,
          preferredHour: body.preferredHour ?? body.hour ?? null,
          preferredMinute: body.preferredMinute ?? body.minute ?? null,
          durationMin: body.durationMin ?? null,
          monthlyTarget: body.monthlyTarget ?? body.targetCount ?? null,
          actorRole: sess.role
        }, conn);
        return sendJson(res, 200, { ok: true, enrollment, enrollments: enrollmentMod.getStudentEnrollments(stu.id, conn) });
      }
      if (stuEnrItemMatch && method === 'DELETE') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuEnrItemMatch[1]);
        assertStudentAccess(sess, stu);
        assertParentAccess(sess, stu.family_id);
        enrollmentMod.unenrollSubject(stu.id, stuEnrItemMatch[2], conn);
        return sendJson(res, 200, { ok: true, enrollments: enrollmentMod.getStudentEnrollments(stu.id, conn) });
      }

      // ── Star Reward Shop, Companions & Achievement Badges ──
      const stuRewardsMatch = /^\/api\/students\/([^/]+)\/rewards$/.exec(p);
      if (stuRewardsMatch && method === 'GET') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuRewardsMatch[1]);
        assertStudentAccess(sess, stu);
        return sendJson(res, 200, { ok: true, rewards: rewardsMod.getStudentRewardsState(stu.id, conn) });
      }
      const stuRewardsBuyMatch = /^\/api\/students\/([^/]+)\/rewards\/buy$/.exec(p);
      if (stuRewardsBuyMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuRewardsBuyMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const result = rewardsMod.buyShopItem(stu.id, body.itemId, conn);
        const freshStu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
        return sendJson(res, 200, { ok: true, ...result, student: sanitizeStudent(freshStu, conn) });
      }
      const stuRewardsEquipMatch = /^\/api\/students\/([^/]+)\/rewards\/equip$/.exec(p);
      if (stuRewardsEquipMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuRewardsEquipMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const state = rewardsMod.equipShopItem(stu.id, body, conn);
        const freshStu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
        return sendJson(res, 200, { ok: true, state, student: sanitizeStudent(freshStu, conn) });
      }

      // ── BrightSpeak StoryWorld (Monkey Stories-Inspired Interactive Books, Phonics Lab, Stickers, Pet & Daily Quests) ──
      const stuStoryWorldMatch = /^\/api\/students\/([^/]+)\/storyworld$/.exec(p);
      if (stuStoryWorldMatch && method === 'GET') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuStoryWorldMatch[1]);
        assertStudentAccess(sess, stu);
        return sendJson(res, 200, { ok: true, storyWorld: storyworldMod.getStudentStoryWorldState(stu.id, conn) });
      }
      const stuStoryCreateMatch = /^\/api\/students\/([^/]+)\/stories\/create$/.exec(p);
      if (stuStoryCreateMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuStoryCreateMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const created = await customStoryMod.createCustomStory(stu, {
          heroId: body.heroId,
          placeId: body.placeId,
          itemId: body.itemId,
          useAi: body.useAi !== false
        }, conn);
        return sendJson(res, 201, {
          ok: true,
          ...created,
          state: storyworldMod.getStudentStoryWorldState(stu.id, conn)
        });
      }
      const stuCustomDelMatch = /^\/api\/students\/([^/]+)\/stories\/custom\/([^/]+)$/.exec(p);
      if (stuCustomDelMatch && method === 'DELETE') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuCustomDelMatch[1]);
        assertStudentAccess(sess, stu);
        const r = customStoryMod.deleteCustomStory(stu.id, stuCustomDelMatch[2], conn);
        return sendJson(res, 200, {
          ok: true,
          ...r,
          state: storyworldMod.getStudentStoryWorldState(stu.id, conn)
        });
      }
      const stuStoryProgMatch = /^\/api\/students\/([^/]+)\/stories\/([^/]+)\/progress$/.exec(p);
      if (stuStoryProgMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuStoryProgMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const result = storyworldMod.recordStoryProgress(stu.id, stuStoryProgMatch[2], body, conn);
        const freshStu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
        return sendJson(res, 200, { ok: true, ...result, student: sanitizeStudent(freshStu, conn) });
      }
      const stuPhonicsMatch = /^\/api\/students\/([^/]+)\/phonics\/([^/]+)\/complete$/.exec(p);
      if (stuPhonicsMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuPhonicsMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const result = storyworldMod.recordPhonicsProgress(stu.id, stuPhonicsMatch[2], body, conn);
        const freshStu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
        return sendJson(res, 200, { ok: true, ...result, student: sanitizeStudent(freshStu, conn) });
      }
      const stuStickerSceneMatch = /^\/api\/students\/([^/]+)\/stickers\/scene$/.exec(p);
      if (stuStickerSceneMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuStickerSceneMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const result = storyworldMod.saveStickerScene(stu.id, String(body.sceneId || ''), body.placements || [], conn);
        return sendJson(res, 200, { ok: true, ...result });
      }
      const stuPetMatch = /^\/api\/students\/([^/]+)\/pet\/interact$/.exec(p);
      if (stuPetMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuPetMatch[1]);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const result = storyworldMod.interactWithPet(stu.id, body.action === 'feed' ? 'feed' : 'pet', conn);
        return sendJson(res, 200, { ok: true, ...result });
      }
      const stuQuestClaimMatch = /^\/api\/students\/([^/]+)\/quests\/claim$/.exec(p);
      if (stuQuestClaimMatch && method === 'POST') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuQuestClaimMatch[1]);
        assertStudentAccess(sess, stu);
        const result = storyworldMod.claimDailyQuestBonus(stu.id, conn);
        const freshStu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
        return sendJson(res, 200, { ok: true, ...result, student: sanitizeStudent(freshStu, conn) });
      }

      // ── Free 0-THB Interactive Flashcard Review Deck (English Vocab + Math Skills) ──
      const stuReviewMatch = /^\/api\/students\/([^/]+)\/review-deck$/.exec(p);
      if (stuReviewMatch && method === 'GET') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuReviewMatch[1]);
        assertStudentAccess(sess, stu);
        let mastered = [];
        let weak = [];
        try { mastered = JSON.parse(stu.mastered_words_json || '[]'); } catch (_) {}
        try { weak = JSON.parse(stu.weak_words_json || '[]'); } catch (_) {}
        const byWord = new Map(OBJECT_BANK.map((o) => [String(o.word || '').toLowerCase(), o]));
        const toCard = (w, status) => {
          const hit = byWord.get(String(w || '').toLowerCase());
          return {
            word: hit ? hit.word : String(w || ''),
            th: hit ? (hit.th || '') : '',
            emoji: hit ? hit.emoji : '✨',
            clue: hit ? (hit.clueEasy || hit.desc || '') : '',
            status
          };
        };
        const cards = [
          ...weak.slice(0, 12).map((w) => toCard(w, 'practice')),
          ...mastered.slice(-18).reverse().map((w) => toCard(w, 'mastered'))
        ];
        // If brand new student, provide 6 starter flashcards at their level so review deck is never empty!
        if (!cards.length) {
          const lv = subjectsMod.resolveEnglishLevel(stu, conn);
          const starter = OBJECT_BANK.filter((o) => o.minLevel <= lv && lv <= o.maxLevel).slice(0, 8);
          for (const o of starter) cards.push({ word: o.word, th: o.th || '', emoji: o.emoji, clue: o.clueEasy || o.desc || '', status: 'preview' });
        }
        const mathReport = subjectsMod.math.getSkillReport(stu, conn);
        const mathFocus = mathReport.skills
          .filter((sk) => sk.level === mathReport.level)
          .slice(0, 6);
        return sendJson(res, 200, { ok: true, cards, mathLevel: mathReport.levelCode, mathFocus });
      }

      const stuMathMatch = /^\/api\/students\/([^/]+)\/math-skills$/.exec(p);
      if (stuMathMatch && method === 'GET') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuMathMatch[1]);
        assertStudentAccess(sess, stu);
        return sendJson(res, 200, { ok: true, report: subjectsMod.math.getSkillReport(stu, conn), levels: subjectsMod.math.LEVELS });
      }

      if (p === '/api/curriculum' && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const { getCurriculumAudit } = require('./lib/object-bank');
        return sendJson(res, 200, {
          ok: true,
          subjects: subjectsMod.listSubjects(),
          english: getCurriculumAudit(),
          math: { levels: subjectsMod.math.LEVELS, skills: subjectsMod.math.SKILLS.map((sk) => ({ id: sk.id, level: sk.level, strand: sk.strand, title: sk.title, std: sk.std, game: sk.game })) }
        });
      }

      const stuMemMatch = /^\/api\/students\/([^/]+)\/memories$/.exec(p);
      if (stuMemMatch && method === 'GET') {
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(stuMemMatch[1]);
        assertStudentAccess(sess, stu);
        const memories = TEACHERS.map((t) => {
          const ctx = memory.getTeacherStudentContext(stu.id, t.id, conn);
          return {
            teacherId: t.id,
            teacherName: t.name,
            badge: t.badge,
            accentColor: t.accentColor,
            ...ctx.relationship
          };
        });
        return sendJson(res, 200, { ok: true, student: sanitizeStudent(stu, conn), memories });
      }

      // ── Bookings, 1-Hr Teacher Lock & Auto-Schedule ─────
      if (p === '/api/bookings' && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const studentId = url.searchParams.get('studentId');
        let rows;
        if (sess.role === 'student') {
          bookingMod.reconcileBookings(sess.studentId, conn);
          rows = conn.prepare('SELECT * FROM bookings WHERE student_id = ? ORDER BY scheduled_start_iso ASC').all(sess.studentId);
        } else if (studentId) {
          const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
          assertStudentAccess(sess, stu);
          bookingMod.reconcileBookings(stu.id, conn);
          rows = conn.prepare('SELECT * FROM bookings WHERE student_id = ? ORDER BY scheduled_start_iso ASC').all(stu.id);
        } else {
          bookingMod.reconcileBookings(null, conn);
          rows = sess.role === 'superadmin'
            ? conn.prepare('SELECT * FROM bookings ORDER BY scheduled_start_iso DESC LIMIT 500').all()
            : conn.prepare('SELECT * FROM bookings WHERE family_id = ? ORDER BY scheduled_start_iso ASC LIMIT 500').all(sess.familyId);
        }
        const costMap = aiEngine.getBookingCostMap(rows.map((r) => r.id), conn);
        return sendJson(res, 200, { ok: true, bookings: rows.map((b) => enrichBooking(b, conn, costMap)) });
      }

      // ── Per-Lesson API Cost Ledger (Easy 1-click view for Parent & Super Admin) ──
      if (p === '/api/costs/lessons' && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const reqStudentId = url.searchParams.get('studentId') || null;
        const reqMonth = url.searchParams.get('month') || null;
        const familyScope = sess.role === 'superadmin'
          ? (url.searchParams.get('familyId') || null)
          : sess.familyId;
        const studentScope = sess.role === 'student' ? sess.studentId : reqStudentId;
        const ledger = aiEngine.getLessonCostLedger({
          familyId: familyScope,
          studentId: studentScope,
          month: reqMonth === 'all' ? null : reqMonth
        }, conn);
        return sendJson(res, 200, { ok: true, ...ledger });
      }

      if (p === '/api/bookings' && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const body = await readJson(req);
        const targetStudentId = sess.role === 'student' ? sess.studentId : body.studentId;
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(targetStudentId);
        assertStudentAccess(sess, stu);
        const bk = bookingMod.createBooking({
          studentId: stu.id,
          scheduledStartIso: body.scheduledStartIso,
          durationMin: body.durationMin || 15,
          teacherId: body.teacherId || null,
          actorRole: sess.role,
          subject: body.subject
        }, conn);
        return sendJson(res, 201, { ok: true, booking: enrichBooking(bk, conn) });
      }

      const bkTeacherMatch = /^\/api\/bookings\/([^/]+)\/teacher$/.exec(p);
      if (bkTeacherMatch && method === 'PATCH') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bkTeacherMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const updated = bookingMod.updateBookingTeacher(b.id, body.teacherId || null, sess.role, conn);
        return sendJson(res, 200, { ok: true, booking: enrichBooking(updated, conn) });
      }

      const bkUnlockMatch = /^\/api\/bookings\/([^/]+)\/unlock$/.exec(p);
      if (bkUnlockMatch && method === 'POST') {
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bkUnlockMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        assertParentAccess(sess, b.family_id);
        const unlocked = bookingMod.parentUnlockBooking(b.id, conn);
        return sendJson(res, 200, { ok: true, booking: enrichBooking(unlocked, conn) });
      }

      if (p === '/api/reschedules/pending' && method === 'GET') {
        assertParentAccess(sess);
        const famId = sess.role === 'superadmin' ? null : sess.familyId;
        return sendJson(res, 200, { ok: true, pending: bookingMod.getPendingReschedules(famId, conn) });
      }

      const bkReschedMatch = /^\/api\/bookings\/([^/]+)\/reschedule$/.exec(p);
      if (bkReschedMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bkReschedMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const result = bookingMod.rescheduleBooking({
          bookingId: b.id,
          newStartIso: body.newStartIso || body.scheduledStartIso,
          note: body.note || '',
          actorRole: sess.role
        }, conn);
        return sendJson(res, 200, { ok: true, mode: result.mode, booking: enrichBooking(result.booking, conn) });
      }
      if (bkReschedMatch && method === 'DELETE') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bkReschedMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        const updated = bookingMod.cancelRescheduleRequest(b.id, conn);
        return sendJson(res, 200, { ok: true, booking: enrichBooking(updated, conn) });
      }

      const bkReschedDecideMatch = /^\/api\/bookings\/([^/]+)\/reschedule\/decide$/.exec(p);
      if (bkReschedDecideMatch && method === 'POST') {
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bkReschedDecideMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        assertParentAccess(sess, b.family_id);
        const body = await readJson(req);
        const result = bookingMod.decideReschedule({ bookingId: b.id, approve: body.approve !== false }, conn);
        return sendJson(res, 200, { ok: true, approved: result.approved, booking: enrichBooking(result.booking, conn) });
      }

      const bkDelMatch = /^\/api\/bookings\/([^/]+)$/.exec(p);
      if (bkDelMatch && method === 'DELETE') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(bkDelMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        if (sess.role === 'student' && bookingMod.resolveScheduleMode(stu.family_id, conn) === 'parent_only') {
          return sendJson(res, 403, { ok: false, error: 'บ้านนี้ให้ผู้ปกครองเป็นผู้ยกเลิกหรือจัดเวลาเรียนเท่านั้นค่ะ' });
        }
        // Finished/live classes are history (stars, costs, calendar) — only upcoming or missed slots can be cancelled
        if (!['booked', 'missed'].includes(b.status)) {
          return sendJson(res, 409, { ok: false, error: 'ยกเลิกได้เฉพาะคิวที่ยังไม่ได้เรียนค่ะ' });
        }
        conn.prepare("UPDATE bookings SET status = 'cancelled', reschedule_requested_iso = NULL, reschedule_status = '' WHERE id = ?").run(b.id);
        return sendJson(res, 200, { ok: true });
      }

      if (p === '/api/bookings/auto-schedule' && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const body = await readJson(req);
        const targetStudentId = sess.role === 'student' ? sess.studentId : body.studentId;
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(targetStudentId);
        assertStudentAccess(sess, stu);
        if (sess.role === 'student' && bookingMod.resolveScheduleMode(stu.family_id, conn) === 'parent_only') {
          return sendJson(res, 403, { ok: false, error: 'บ้านนี้ให้ผู้ปกครองเป็นผู้จัดตารางเรียนเท่านั้นค่ะ' });
        }
        const result = bookingMod.autoScheduleMonth(stu.id, {
          days: Array.isArray(body.days) && body.days.length ? body.days.map(Number) : [1, 3, 5, 6],
          hour: (body.hour !== null && body.hour !== undefined && body.hour !== '' && Number.isFinite(Number(body.hour))) ? Number(body.hour) : 17,
          minute: (body.minute !== null && body.minute !== undefined && body.minute !== '' && Number.isFinite(Number(body.minute))) ? Number(body.minute) : 30,
          durationMin: Number(body.durationMin) || 15,
          targetCount: body.targetCount ? Number(body.targetCount) : null,
          subject: body.subject || 'english'
        }, conn);
        return sendJson(res, 200, {
          ok: true,
          ...result,
          created: result.created.map((b) => enrichBooking(b, conn))
        });
      }

      if (p === '/api/quota-report' && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const famScope = sess.role === 'superadmin' ? (url.searchParams.get('familyId') || null) : sess.familyId;
        const notify = url.searchParams.get('notify') === '1' && sess.role === 'superadmin';
        const report = bookingMod.getMonthlyQuotaReport(famScope, conn, Date.now(), notify);
        const alerts = sess.role === 'superadmin'
          ? conn.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 30').all()
          : conn.prepare('SELECT * FROM alerts WHERE family_id = ? ORDER BY created_at DESC LIMIT 20').all(sess.familyId);
        return sendJson(res, 200, { ok: true, report, alerts });
      }

      // ── Live Classroom Endpoints ────────────────────────
      const clsStartMatch = /^\/api\/classroom\/([^/]+)\/start$/.exec(p);
      if (clsStartMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const rawBk = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(clsStartMatch[1]);
        if (!rawBk) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(rawBk.student_id);
        assertStudentAccess(sess, stu);

        const { booking, lessonPlan } = bookingMod.startClassSession(rawBk.id, conn);
        const ctx = memory.getTeacherStudentContext(stu.id, booking.teacher_id, conn);
        const allSettings = dbMod.getAllSettings(conn);
        const systemPrompt = memory.buildClassroomSystemPrompt(ctx, booking, lessonPlan, allSettings);
        const engineConfig = aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn);
        const fam = conn.prepare('SELECT moments_enabled FROM families WHERE id = ?').get(stu.family_id);
        const teacher = getTeacher(booking.teacher_id);
        const outfit = getOutfit(teacher.id, booking.outfit_id);
        const scene = getScene(booking.scene_id);

        return sendJson(res, 200, {
          ok: true,
          booking: enrichBooking(booking, conn),
          student: sanitizeStudent(stu, conn),
          teacher: {
            id: teacher.id, name: teacher.name, age: teacher.age, gender: teacher.gender,
            roleTitle: teacher.roleTitle, accent: teacher.accent, accentColor: teacher.accentColor,
            badge: teacher.badge, voiceLive: teacher.voices.geminiLive
          },
          outfit,
          scene,
          relationship: ctx.relationship,
          lessonPlan,
          gameDefinitions: GAME_MODES.concat(subjectsMod.math.MATH_GAME_MODES),
          songs: SONGS,
          videoLessons: videoLessonsMod.listVideoLessons(conn).filter((v) => v.status === 'ready' && v.hasFile),
          objectStats: getStudentObjectStats(stu.id, conn),
          engineConfig,
          momentsEnabled: Boolean(fam && fam.moments_enabled),
          systemPrompt
        });
      }

      // Live on-demand hydration when switching to ANY of the 28 games, songs, or video lessons mid-class!
      const clsHydrateMatch = /^\/api\/classroom\/([^/]+)\/hydrate-game$/.exec(p);
      if (clsHydrateMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(clsHydrateMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const gameId = String(body.gameId || 'safari-ispy');
        if (subjectsMod.math.MATH_GAME_IDS.has(gameId)) {
          // Fresh problems for this math board at the child's current math level
          const settings = dbMod.getAllSettings(conn);
          const lvl = subjectsMod.math.effectiveLevel(subjectsMod.math.getProgress(stu, conn), settings);
          const skills = subjectsMod.math.SKILLS.filter((sk) => sk.game === gameId);
          const near = skills.filter((sk) => sk.level <= lvl).sort((a, b2) => b2.level - a.level);
          const useLevel = near.length ? near[0].level : (skills[0] ? skills[0].level : lvl);
          const r = subjectsMod.math.makeRng(Date.now() >>> 0);
          const problems = subjectsMod.math.generateProblems(skills.filter((sk) => sk.level === useLevel).map((sk) => sk.id), 5, r, new Set());
          const info = subjectsMod.math.levelInfo(useLevel);
          return sendJson(res, 200, {
            ok: true, gameId,
            payload: { subject: 'math', level: useLevel, levelCode: info.code, lang: subjectsMod.math.instructionLang(settings), showThaiNumerals: settings.mathShowThaiNumerals !== false && useLevel <= 4, problems }
          });
        }
        const extra = {};
        if (gameId === 'sing-along' && body.songId) extra.song = getSong(body.songId);
        if (gameId === 'sing-along' && body.phase) extra.phase = body.phase;
        if (gameId === 'video-theater' && body.videoId) extra.videoLesson = videoLessonsMod.getVideoLesson(body.videoId, conn);
        const payload = hydrateGamePayload(gameId, stu, conn, extra);
        return sendJson(res, 200, {
          ok: true,
          gameId,
          payload,
          objectStats: getStudentObjectStats(stu.id, conn)
        });
      }

      const clsTurnMatch = /^\/api\/classroom\/([^/]+)\/turn$/.exec(p);
      if (clsTurnMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(clsTurnMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);

        if (b.status !== 'in_progress') return sendJson(res, 409, { ok: false, error: 'Class is not in progress' });
        const body = await readJson(req);
        const engineCfg = aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn);
        // Only the Super Admin may force a different (possibly paid) engine than the configured one
        const modeOverride = (sess.role === 'superadmin' && body.engineModeOverride) || engineCfg.engineMode;
        const ttsOverride = (sess.role === 'superadmin' && body.ttsProviderOverride) || engineCfg.ttsProvider;

        const ctx = memory.getTeacherStudentContext(stu.id, b.teacher_id || 'maya', conn);
        let lessonPlan = null;
        try { lessonPlan = b.lesson_plan_json ? JSON.parse(b.lesson_plan_json) : null; } catch (_) {}
        const turnSettings = dbMod.getAllSettings(conn);
        if (!lessonPlan) {
          lessonPlan = b.subject === 'math'
            ? subjectsMod.math.buildLessonPlan(stu, b.duration_min, conn, { settings: turnSettings, seedKey: b.id })
            : require('./lib/games').buildDailyLessonPlan(stu, b.duration_min, conn);
        }
        const systemPrompt = memory.buildClassroomSystemPrompt(ctx, b, lessonPlan, turnSettings);

        const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
        const userMessage = String(body.userMessage || 'Start the class warmly!').slice(0, 1200);
        const snapshotBase64 = body.snapshotBase64 || null;

        let brainRes;
        const turnStart = Date.now();
        try {
          if (modeOverride === 'gemini-direct' || modeOverride === 'gemini-live' || (snapshotBase64 && aiEngine.getGeminiApiKey(conn))) {
            brainRes = await aiEngine.callGeminiDirectBrain({
              systemPrompt,
              history,
              userMessage,
              snapshotBase64,
              model: engineCfg.geminiDirectModel || 'gemini-2.5-flash',
              conn
            });
          } else {
            const messages = [{ role: 'system', content: systemPrompt }, ...history, { role: 'user', content: userMessage }];
            brainRes = await aiEngine.callGatewayBrain({
              messages,
              sessionId: `bs_${b.id}`,
              model: engineCfg.gatewayModel || 'gemini-hydrogen:low',
              jsonMode: true
            });
          }
        } catch (primaryErr) {
          // Graceful fallback between Direct Gemini & Gateway Hydrogen
          if (modeOverride === 'gemini-direct' && env.GATEWAY_API_KEY) {
            const messages = [{ role: 'system', content: systemPrompt }, ...history, { role: 'user', content: userMessage }];
            brainRes = await aiEngine.callGatewayBrain({ messages, sessionId: `bs_${b.id}`, model: engineCfg.gatewayModel || 'gemini-hydrogen:low', jsonMode: true });
          } else if (aiEngine.getGeminiApiKey(conn)) {
            brainRes = await aiEngine.callGeminiDirectBrain({ systemPrompt, history, userMessage, snapshotBase64, model: engineCfg.geminiDirectModel || 'gemini-2.5-flash', conn });
          } else {
            throw primaryErr;
          }
        }

        const parsed = brainRes.parsed || {};
        const speech = String(parsed.speech || brainRes.rawText || 'Great job! Let us keep playing!').replace(/^["']|["']$/g, '').trim();
        const emotion = parsed.emotion || 'happy';
        const boardAction = parsed.boardAction || null;
        const appearanceNote = cleanText(parsed.appearanceNote || '', 180);
        const classroomEvent = parsed.classroomEvent && parsed.classroomEvent.type
          ? { type: cleanText(parsed.classroomEvent.type, 24), note: cleanText(parsed.classroomEvent.note || '', 160) }
          : null;

        // Save student visual appearance cue if first seen or updated!
        if (appearanceNote && !stu.appearance_notes) {
          try { conn.prepare('UPDATE students SET appearance_notes = ? WHERE id = ?').run(appearanceNote, stu.id); } catch (_) {}
        }
        // Record warm classroom social events (e.g. friends joined on screen / sibling stand-in) without ever blocking class!
        if (classroomEvent) {
          try {
            const evs = JSON.parse(b.classroom_events_json || '[]');
            evs.push({ ...classroomEvent, at: new Date().toISOString() });
            conn.prepare('UPDATE bookings SET classroom_events_json = ? WHERE id = ?').run(JSON.stringify(evs.slice(-10)), b.id);
          } catch (_) {}
        }

        const ttsRes = await aiEngine.synthesizeTeacherSpeech(speech, b.teacher_id || 'maya', ttsOverride, conn);
        const totalMs = Date.now() - turnStart;
        const totalCostThb = Number(((brainRes.costThb || 0) + (ttsRes.costThb || 0)).toFixed(4));

        const turnInTok = (brainRes.inputTokens || 0) + (ttsRes.inputTokens || 0);
        const turnOutTok = (brainRes.outputTokens || 0) + (ttsRes.outputTokens || 0);
        const turnCachedTok = brainRes.cachedTokens || 0;

        aiEngine.recordTelemetry({
          bookingId: b.id, studentId: stu.id, familyId: stu.family_id,
          engineMode: modeOverride,
          brainProvider: brainRes.provider,
          ttsProvider: ttsRes.provider,
          avatarProvider: engineCfg.avatarProvider,
          cameraMode: snapshotBase64 ? 'snapshot' : engineCfg.cameraMode,
          turnsCount: 1,
          inputTokens: turnInTok,
          outputTokens: turnOutTok,
          cachedTokens: turnCachedTok,
          tokenDetails: brainRes.tokenDetails || {},
          ttftMs: brainRes.ttftMs,
          totalMs,
          costThb: totalCostThb
        }, conn);

        return sendJson(res, 200, {
          ok: true,
          speech,
          emotion,
          boardAction,
          classroomEvent,
          audioBase64: ttsRes.audioBase64,
          mimeType: ttsRes.mimeType,
          telemetry: {
            engineMode: modeOverride,
            brainProvider: brainRes.provider,
            ttsProvider: ttsRes.provider,
            brainMs: brainRes.ttftMs,
            ttsMs: ttsRes.ttsMs,
            totalMs,
            costThb: totalCostThb,
            sessionReused: brainRes.sessionReused
          }
        });
      }

      // Mode 3: Gemini Live WebSocket session config (for real-time 1fps video + native audio!)
      const clsLiveMatch = /^\/api\/classroom\/([^/]+)\/live-config$/.exec(p);
      if (clsLiveMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(clsLiveMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);

        // The Live socket URL carries the API key — hand it out only for a class that is actually running
        if (b.status !== 'in_progress') {
          return sendJson(res, 409, { ok: false, error: 'Class is not in progress' });
        }
        const apiKey = aiEngine.getGeminiApiKey(conn);
        if (!apiKey) return sendJson(res, 400, { ok: false, error: 'GEMINI_API_KEY not configured on server' });
        const engineCfg = aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn);
        const teacher = getTeacher(b.teacher_id || 'maya');
        const ctx = memory.getTeacherStudentContext(stu.id, b.teacher_id || 'maya', conn);
        let lessonPlan = null;
        try { lessonPlan = b.lesson_plan_json ? JSON.parse(b.lesson_plan_json) : null; } catch (_) {}
        const allSettings = dbMod.getAllSettings(conn);
        const isMathClass = b.subject === 'math';
        if (!lessonPlan) {
          lessonPlan = isMathClass
            ? subjectsMod.math.buildLessonPlan(stu, b.duration_min, conn, { settings: allSettings, seedKey: b.id })
            : require('./lib/games').buildDailyLessonPlan(stu, b.duration_min, conn);
        }
        const rawPrompt = memory.buildClassroomSystemPrompt(ctx, b, lessonPlan, allSettings);
        const thaiPct = Number.isFinite(Number(allSettings.teacherThaiRatioPct)) ? Number(allSettings.teacherThaiRatioPct) : 15;
        const victorySec = Number.isFinite(Number(allSettings.victoryScreenSec)) ? Number(allSettings.victoryScreenSec) : 8;
        const langSummary = thaiPct <= 5
          ? 'Speak ~100% slow, super-simple English (no Thai sentences).'
          : thaiPct <= 20
            ? `Speak ~${100 - thaiPct}% slow, super-simple English and ONLY tiny 1-3 word Thai helper cues (<= ${thaiPct}% Thai) when genuinely needed! Avoid full Thai sentences.`
            : `Speak ~${100 - thaiPct}% simple English with ~${thaiPct}% friendly Thai support.`;
        const winRule = victorySec > 0
          ? `When a game completes ([GAME_COMPLETE]), cheer warmly and let the Trophy & Stats Victory Screen display for ${victorySec} seconds — DO NOT immediately call board_next_step() or rush past the celebration!`
          : 'When a game completes ([GAME_COMPLETE]), cheer warmly for their Trophy & Stats first, then call board_next_step() once!';
        // Strip HTTP JSON instruction so Live Voice speaks purely naturally!
        const liveSystemPrompt = isMathClass
          ? `${rawPrompt}\n\nLIVE VOICE CALL STYLE: You are speaking LIVE on a video call. Use the board tools silently. ${winRule} If you receive [SYSTEM: CALL_RECONNECTED], just say a tiny "กลับมาแล้วนะ" and continue the SAME problem on the board — never greet again or restart.`
          : rawPrompt.replace(/RESPONSE FORMAT[\s\S]*$/m, '').trim() +
          `\n\nLIVE VOICE CALL STYLE: You are speaking LIVE face-to-face on a video call right now. NEVER read JSON, brackets, tool names, or stage directions aloud. ${langSummary} Keep every turn to 1-2 VERY SHORT sentences, then pause and wait for the child! Use your board_* tools silently to stay 100% synced with the game board: in Phase 1 (Learn), call board_mark_spoken_correct(word, heard) right after the child repeats each word, BEFORE saying "correct" — the board checks the pronunciation and may answer "try again"; then let the board shuffle into Phase 2 (Random Quiz). ${winRule} NEVER call board_next_step() twice in a row or while a game is still being played! Each game has its own rules — always follow "HOW THIS GAME WORKS" in [BOARD_STATE]. For songs: explain first, call board_start_song() only when the child is ready, then sing line by line with them. NEVER say Goodbye unless [SYSTEM: GOODBYE_TIME] or [CLASS_COMPLETE] is sent! If you receive [SYSTEM: CALL_RECONNECTED], just say a tiny "I'm back!" and continue where the board is — never greet again or restart.`;

        const liveTools = isMathClass ? [{ functionDeclarations: mathPrompt.MATH_LIVE_TOOLS }] : [{
          functionDeclarations: [
            {
              name: 'board_show_teach_card',
              description: 'Display a big friendly spotlight teaching card on the board to teach/introduce an English word BEFORE quizzing the child.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  word: { type: 'STRING', description: 'Exact English word from the current board to teach (e.g. Mango)' },
                  thaiHint: { type: 'STRING', description: 'Short Thai meaning (e.g. มะม่วง)' },
                  exampleSentence: { type: 'STRING', description: 'Very short simple English phrase (e.g. Yummy Mango!)' }
                },
                required: ['word']
              }
            },
            {
              name: 'board_hide_teach_card',
              description: 'Close the teaching spotlight card so the child can tap and play the interactive game board.',
              parameters: { type: 'OBJECT', properties: {} }
            },
            {
              name: 'board_highlight_item',
              description: 'Draw an animated glowing circle ring around a specific item card on the game board to point at it or give a helpful hint.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  word: { type: 'STRING', description: 'Exact English word on the current board to circle/highlight' },
                  style: { type: 'STRING', description: 'Visual highlight style: "circle" (animated hand-drawn ring, default) or "glow"' }
                },
                required: ['word']
              }
            },
            {
              name: 'board_set_target',
              description: 'Sync the game board active target to a specific visible word OR pass "random" to pick a fresh random unasked item on the board! ALWAYS call this BEFORE asking about a different/random item so when the child taps it the game counts it CORRECT!',
              parameters: {
                type: 'OBJECT',
                properties: {
                  word: { type: 'STRING', description: 'Exact word on current board (e.g. "Bed", "Umbrella") OR "random" to let the board pick a random unasked item' },
                  mode: { type: 'STRING', description: 'Optional phase switch: "quiz" or "learn"' },
                  circleHint: { type: 'BOOLEAN', description: 'Set true ONLY if you want to circle the item as a hint (keep false during a quiz so the child thinks!)' }
                },
                required: ['word']
              }
            },
            {
              name: 'board_shuffle_quiz',
              description: 'Shuffle the card positions visually on screen and switch immediately to Randomized Quiz mode with a fresh non-repeating question order! Call this right after introducing the words once, or whenever the student/parent asks to randomize!',
              parameters: { type: 'OBJECT', properties: {} }
            },
            {
              name: 'board_mark_spoken_correct',
              description: 'Call this right after the child answers or repeats the current word/line ALOUD — BEFORE you praise it. The board CHECKS the pronunciation against the child\'s own microphone transcript at the admin-set strictness: if it returns ok:false / accepted:false the word was NOT accepted — do not praise it as correct, follow "instruction" (model the word, let the child try again). If it returns effort:true it was accepted only as a good try. Learn phase: ticks the word and moves to the next unlearned word. Quiz/round games: awards a star and advances. Songs: next lyric line. Self-paced boards: ONLY awards a star.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  word: { type: 'STRING', description: 'The target word/line the child was asked to say (the board word)' },
                  heard: { type: 'STRING', description: 'EXACTLY what the child actually said, written in English letters as it sounded — even when wrong (e.g. target "bed" but the child said "bod" → "bod"; said "black" → "black"; mumbled → ""). NEVER just copy the target word if the child said something different.' }
                },
                required: ['word', 'heard']
              }
            },
            {
              name: 'board_next_round',
              description: 'Advance the current game to the next unasked round (finite — transitions Learn -> Shuffled Quiz, and Quiz -> Game Complete without looping forever!).',
              parameters: { type: 'OBJECT', properties: {} }
            },
            {
              name: 'board_next_step',
              description: 'Move smoothly to the NEXT GAME / activity ONLY after the current game is completed and celebrated (never call mid-game or twice in a row!).',
              parameters: {
                type: 'OBJECT',
                properties: {
                  force: { type: 'BOOLEAN', description: 'Set true ONLY if the child explicitly asked to skip the current game' }
                }
              }
            },
            {
              name: 'board_switch_step',
              description: 'Switch the classroom board to a specific step number (1-based) in today lesson plan, and return what is now on screen.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  stepNumber: { type: 'INTEGER', description: '1-based step number (e.g. 1, 2, 3)' }
                },
                required: ['stepNumber']
              }
            },
            {
              name: 'board_award_star',
              description: 'Give the student a golden star with confetti celebration when they speak well or answer correctly!',
              parameters: {
                type: 'OBJECT',
                properties: {
                  reason: { type: 'STRING', description: 'Short praise reason (e.g. Great pronunciation of Mango!)' }
                }
              }
            },
            {
              name: 'board_video_control',
              description: 'Control the classroom video player when on a Video Theater step.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  action: { type: 'STRING', description: 'One of: play, pause, resume' }
                },
                required: ['action']
              }
            },
            {
              name: 'board_start_song',
              description: 'Start the Sing-Along song (line 1 lights up with a short melody). Call it ONLY after you explained the song and the child is ready — the music never starts on its own. Then sing each highlighted line, let the child sing it back, and call board_mark_spoken_correct() to move to the next line.',
              parameters: { type: 'OBJECT', properties: {} }
            },
            {
              name: 'get_current_board',
              description: 'Read the exact current game, phase (learn/quiz/completed), visible items, already-done words, and active target on the student board.',
              parameters: { type: 'OBJECT', properties: {} }
            }
          ]
        }];

        const liveModel = engineCfg.geminiLiveModel || 'gemini-3.1-flash-live-preview';
        const videoIntervalSec = Math.max(1, Math.min(15, Number(engineCfg.liveVideoIntervalSec) || 4));
        const compressionEnabled = engineCfg.contextCompressionEnabled !== false;
        const triggerTokens = Math.max(4000, Math.min(100000, Number(engineCfg.compressionTriggerTokens) || 16000));
        const targetTokens = Math.max(2000, Math.min(triggerTokens - 1000, Number(engineCfg.compressionTargetTokens) || 8000));
        return sendJson(res, 200, {
          ok: true,
          wsUrl: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`,
          model: liveModel.startsWith('models/') ? liveModel : `models/${liveModel}`,
          modelName: liveModel.replace(/^models\//, ''),
          liveSessionKey: `live_${b.id}_${Date.now().toString(36)}`,
          isGemini31: /3\.1|3\.8|4-live/i.test(liveModel),
          voiceName: teacher.voices.geminiLive,
          cameraMode: engineCfg.cameraMode,
          videoIntervalMs: videoIntervalSec * 1000,
          usdToThb: aiEngine.getUsdToThb(),
          contextWindowCompression: compressionEnabled
            ? { triggerTokens, targetTokens }
            : null,
          liveSystemPrompt,
          liveTools
        });
      }

      const clsSimliMatch = /^\/api\/classroom\/([^/]+)\/simli-token$/.exec(p);
      if (clsSimliMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(clsSimliMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        const r = await aiEngine.createSimliSession({ teacherId: b.teacher_id || 'maya', outfitId: b.outfit_id }, conn);
        return sendJson(res, 200, r);
      }

      const clsTelMatch = /^\/api\/classroom\/([^/]+)\/telemetry$/.exec(p);
      if (clsTelMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(clsTelMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);
        const modelName = String(body.modelName || body.brainProvider || 'gemini-3.1-flash-live-preview').replace(/^models\//, '');
        const tokenDetails = (body.tokenDetails && typeof body.tokenDetails === 'object') ? body.tokenDetails : {};
        const inTok = Math.max(0, Math.round(Number(body.inputTokens) || 0));
        const outTok = Math.max(0, Math.round(Number(body.outputTokens) || 0));
        const cachedTok = Math.max(0, Math.round(Number(body.cachedTokens) || 0));

        // Authoritative server-side cost calculation from exact Gemini usageMetadata tokens
        const priced = aiEngine.calculateGeminiLiveCostThb({
          ...tokenDetails,
          inputTokens: inTok,
          outputTokens: outTok
        }, modelName);
        const finalCostThb = (inTok > 0 || outTok > 0) ? priced.thb : (Number(body.costThb) || 0);

        aiEngine.recordTelemetry({
          sessionKey: body.sessionKey || null,
          bookingId: b.id, studentId: stu.id, familyId: stu.family_id,
          engineMode: body.engineMode || 'gemini-live',
          brainProvider: body.brainProvider || `gemini-live:${modelName}`,
          ttsProvider: body.ttsProvider || 'gemini-live-audio',
          avatarProvider: body.avatarProvider || 'smart-2d',
          cameraMode: body.cameraMode || 'full-1fps',
          turnsCount: Math.max(1, Math.round(Number(body.turnsCount) || 1)),
          inputTokens: inTok,
          outputTokens: outTok,
          cachedTokens: cachedTok,
          tokenDetails: {
            ...tokenDetails,
            compressionEnabled: Boolean(body.compressionEnabled),
            lastContextTokens: Math.max(0, Math.round(Number(body.lastContextTokens) || 0)),
            peakContextTokens: Math.max(0, Math.round(Number(body.peakContextTokens) || 0)),
            videoFramesSent: Math.max(0, Math.round(Number(body.videoFramesSent) || 0)),
            usdCost: priced.usd,
            usdToThb: priced.fx
          },
          ttftMs: body.ttftMs || 0,
          totalMs: body.totalMs || 0,
          costThb: finalCostThb,
          durationSec: Number(body.durationSec) || 0
        }, conn);
        const cfgNow = aiEngine.resolveEngineConfig(stu.id, stu.family_id, conn);
        return sendJson(res, 200, {
          ok: true,
          costThb: finalCostThb,
          costUsd: priced.usd,
          spentMonthThb: Number(cfgNow.spentMonthThb.toFixed(2)),
          monthlyBudgetCapThb: cfgNow.monthlyBudgetCapThb,
          budgetFallbackActive: cfgNow.budgetFallbackActive
        });
      }

      const clsDoneMatch = /^\/api\/classroom\/([^/]+)\/complete$/.exec(p);
      if (clsDoneMatch && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const b = conn.prepare('SELECT * FROM bookings WHERE id = ?').get(clsDoneMatch[1]);
        if (!b) return sendJson(res, 404, { ok: false, error: 'Booking not found' });
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(b.student_id);
        assertStudentAccess(sess, stu);
        const body = await readJson(req);

        // Idempotent: a double "end class" (timer + button, retry after network blip) must not
        // add the stars, streak and teacher-rapport twice.
        if (b.status === 'completed') {
          const cur = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
          return sendJson(res, 200, {
            ok: true,
            alreadyCompleted: true,
            outcome: { level: cur.level, difficultyOffset: cur.difficulty_offset },
            summary: b.summary,
            student: sanitizeStudent(cur, conn)
          });
        }
        if (b.status !== 'in_progress') {
          return sendJson(res, 409, { ok: false, error: 'Class was not started' });
        }
        // Claim the completion atomically before any await, so two concurrent calls can't both record it
        const claim = conn.prepare("UPDATE bookings SET status = 'completed', completed_at = ? WHERE id = ? AND status = 'in_progress'")
          .run(new Date().toISOString(), b.id);
        if (!claim.changes) {
          const cur = conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id);
          return sendJson(res, 200, { ok: true, alreadyCompleted: true, outcome: { level: cur.level }, summary: '', student: sanitizeStudent(cur, conn) });
        }
        body.starsEarned = clampInt(body.starsEarned, 0, 300, 0);
        body.accuracyPct = clampInt(body.accuracyPct, 0, 100, 80);

        // Optional: Use Homelab Gateway (0 THB!) to summarize personal note & summary if transcript provided
        let summary = String(body.summary || '').trim();
        let personalNote = String(body.personalNote || '').trim();
        let insideJoke = String(body.insideJoke || '').trim();

        if (!summary && Array.isArray(body.transcript) && body.transcript.length >= 2 && env.GATEWAY_API_KEY) {
          try {
            const sumPrompt = `Summarize this kids ${b.subject === 'math' ? 'math (taught in Thai)' : 'English'} class in strict JSON: {"summary":"1 short sentence of what was learned","personalNote":"1 warm personal fact the teacher should remember next time","insideJoke":"1 funny moment or empty string"}. Transcript:\n${body.transcript.slice(-12).map((m) => `${m.role}: ${m.content}`).join('\n')}`;
            const gw = await aiEngine.callGatewayBrain({
              messages: [{ role: 'user', content: sumPrompt }],
              model: 'gemini-hydrogen:low',
              jsonMode: true
            });
            if (gw.parsed) {
              summary = gw.parsed.summary || summary;
              personalNote = gw.parsed.personalNote || personalNote;
              insideJoke = gw.parsed.insideJoke || insideJoke;
            }
          } catch (_) { /* non-blocking */ }
        }
        if (!summary) summary = `Completed VIP class with ${getTeacher(b.teacher_id || 'maya').name} (${body.starsEarned || 0} stars earned).`;
        summary = cleanText(summary, 300);
        personalNote = cleanText(personalNote, 200);
        insideJoke = cleanText(insideJoke, 200);

        const outcome = memory.recordClassOutcome({
          studentId: stu.id,
          teacherId: b.teacher_id || 'maya',
          outfitId: b.outfit_id,
          sceneId: b.scene_id,
          starsEarned: Number(body.starsEarned) || 0,
          accuracyPct: Number(body.accuracyPct) || 80,
          avgResponseSec: Number(body.avgResponseSec) || 3,
          newMasteredWords: Array.isArray(body.masteredWords) ? body.masteredWords.slice(0, 60).map((w) => cleanText(w, 40)) : [],
          newWeakWords: Array.isArray(body.weakWords) ? body.weakWords.slice(0, 60).map((w) => cleanText(w, 40)) : [],
          summary,
          personalNote,
          insideJoke,
          recommendedLevel: body.recommendedLevel ?? null,
          bookingId: b.id,
          subject: subjectsMod.normalizeSubject(b.subject)
        }, conn);
        if (b.subject === 'math') {
          outcome.math = subjectsMod.math.recordOutcome(stu, Array.isArray(body.mathResults) ? body.mathResults : [], conn, dbMod.getAllSettings(conn));
          if (outcome.math.changed && dbMod.getAllSettings(conn).telegramAlertsEnabled !== false) {
            try { bookingMod.notifyTelegram(`🔢 <b>${cleanText(stu.nickname, 40)}</b> คณิตศาสตร์${outcome.math.changed === 'up' ? 'เลื่อนขึ้น' : 'ปรับลง'}เป็นระดับ <b>${outcome.math.levelCode}</b> (ถูก ${outcome.math.accuracyPct}%)`); } catch (_) {}
          }
          if (outcome.math.problems) summary = cleanText(`🔢 คณิต ${outcome.math.levelCode}: ทำ ${outcome.math.problems} ข้อ ถูก ${outcome.math.accuracyPct}% · ${summary}`, 300);
        }

        conn.prepare('UPDATE bookings SET stars_earned = ?, summary = ? WHERE id = ?')
          .run(Number(body.starsEarned) || 0, summary, b.id);

        return sendJson(res, 200, {
          ok: true,
          outcome,
          summary,
          student: sanitizeStudent(conn.prepare('SELECT * FROM students WHERE id = ?').get(stu.id), conn)
        });
      }

      // ── Video Theater & Homelab Video Factory Integration ──
      if (p === '/api/video-lessons' && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        return sendJson(res, 200, { ok: true, videoLessons: videoLessonsMod.listVideoLessons(conn) });
      }

      const vidStreamMatch = /^\/api\/video-lessons\/([^/]+)\/stream$/.exec(p);
      if (vidStreamMatch && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const found = videoLessonsMod.getVideoLesson(vidStreamMatch[1], conn);
        if (!found || !found.hasFile) return sendJson(res, 404, { ok: false, error: 'Video lesson file not found' });
        return sendFileRange(req, res, found.fullPath, found.mimeType || 'video/mp4');
      }

      if (p === '/api/admin/video-factory/files' && method === 'GET') {
        assertSuperAdmin(sess);
        return sendJson(res, 200, { ok: true, files: videoLessonsMod.listFactoryOutputFiles() });
      }

      if (p === '/api/admin/video-lessons/import' && method === 'POST') {
        assertSuperAdmin(sess);
        const body = await readJson(req);
        const relPath = String(body.relPath || '').replace(/^\/+/, '');
        const fullPath = path.resolve(videoLessonsMod.FACTORY_OUTPUTS_DIR, relPath);
        if (!fullPath.startsWith(path.resolve(videoLessonsMod.FACTORY_OUTPUTS_DIR)) || !fs.existsSync(fullPath)) {
          return sendJson(res, 404, { ok: false, error: 'Factory video file not found' });
        }
        const title = cleanText(body.title || path.basename(fullPath, path.extname(fullPath)), 100);
        const topic = cleanText(body.topic || 'Documentary', 60);
        const minLevel = body.minLevel ?? 1;
        const maxLevel = body.maxLevel ?? 6;
        const durationSec = Number(body.durationSec) || 30;
        let pausePoints = Array.isArray(body.pausePoints) && body.pausePoints.length ? body.pausePoints : [
          { id: 'pp_1', timeSec: Math.max(4, Math.floor(durationSec * 0.3)), title: 'Scene Check #1', teacherExplain: `Pause! Let us look closely at what is happening in "${title}"!`, question: 'What can you see on the screen right now?', expectedAnswer: topic, vocab: [topic] },
          { id: 'pp_2', timeSec: Math.max(8, Math.floor(durationSec * 0.7)), title: 'Big Discovery #2', teacherExplain: `Whoa, pause right there! That is a super interesting part of "${title}"!`, question: 'Can you describe what happened in English?', expectedAnswer: title, vocab: [title] }
        ];
        const saved = videoLessonsMod.saveVideoLesson({
          title, topic, description: `Imported from Homelab Video Factory (${relPath})`,
          minLevel, maxLevel, durationSec, filePath: fullPath,
          mimeType: fullPath.endsWith('.webm') ? 'video/webm' : 'video/mp4',
          thumbnailEmoji: body.thumbnailEmoji || '📽️', source: 'video-factory-import', pausePoints, status: 'ready'
        }, conn);
        return sendJson(res, 201, { ok: true, videoLesson: saved });
      }

      if (p === '/api/admin/video-lessons/generate' && method === 'POST') {
        assertSuperAdmin(sess);
        const body = await readJson(req);
        const title = String(body.title || '').trim();
        if (!title) return sendJson(res, 400, { ok: false, error: 'Video lesson title is required' });
        const created = await videoLessonsMod.generateFactoryLessonVideo({
          title,
          topic: String(body.topic || 'Discovery').trim(),
          minLevel: body.minLevel ?? 1,
          maxLevel: body.maxLevel ?? 4,
          thumbnailEmoji: String(body.thumbnailEmoji || '🎬').slice(0, 8),
          scenes: Array.isArray(body.scenes) ? body.scenes : null
        }, conn);
        return sendJson(res, 201, { ok: true, videoLesson: created });
      }

      const vidDelMatch = /^\/api\/admin\/video-lessons\/([^/]+)$/.exec(p);
      if (vidDelMatch && method === 'DELETE') {
        assertSuperAdmin(sess);
        const ok = videoLessonsMod.deleteVideoLesson(vidDelMatch[1], conn);
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      // ── Special Moments Video Clips ─────────────────────
      if (p === '/api/moments' && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const studentId = url.searchParams.get('studentId');
        if (sess.role === 'student') {
          return sendJson(res, 200, { ok: true, moments: momentsMod.listMoments({ studentId: sess.studentId }, conn) });
        }
        const famId = sess.role === 'superadmin' ? (url.searchParams.get('familyId') || null) : sess.familyId;
        if (studentId) {
          // listMoments filters by student only — make sure the caller may see that student
          assertStudentAccess(sess, conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId));
        }
        return sendJson(res, 200, { ok: true, moments: momentsMod.listMoments({ familyId: famId, studentId }, conn) });
      }

      if (p === '/api/moments' && method === 'POST') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const body = await readJson(req);
        const targetStuId = sess.role === 'student' ? sess.studentId : body.studentId;
        const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(targetStuId);
        assertStudentAccess(sess, stu);
        const fam = conn.prepare('SELECT moments_enabled FROM families WHERE id = ?').get(stu.family_id);
        if (!fam || !fam.moments_enabled) {
          return sendJson(res, 403, { ok: false, error: 'Special Moments recording is disabled for this family' });
        }
        const b64 = String(body.videoBase64 || '').replace(/^data:[^;]+;base64,/, '');
        if (!b64) return sendJson(res, 400, { ok: false, error: 'Missing videoBase64' });
        const buf = Buffer.from(b64, 'base64');
        if (buf.length > MAX_VIDEO_BODY) return sendJson(res, 413, { ok: false, error: 'Clip too large' });

        const saved = momentsMod.saveMoment({
          studentId: stu.id,
          familyId: stu.family_id,
          bookingId: body.bookingId || null,
          teacherId: body.teacherId || null,
          tag: cleanText(body.tag || 'special', 24) || 'special',
          caption: cleanText(body.caption || 'Special classroom moment!', 160),
          buffer: buf,
          mimeType: body.mimeType || 'video/webm',
          durationSec: Number(body.durationSec) || 18
        }, conn);
        return sendJson(res, 201, { ok: true, moment: saved });
      }

      const momVidMatch = /^\/api\/moments\/([^/]+)\/video$/.exec(p);
      if (momVidMatch && method === 'GET') {
        if (!sess) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const found = momentsMod.getMomentFile(momVidMatch[1], conn);
        if (!found) return sendJson(res, 404, { ok: false, error: 'Clip not found' });
        if (sess.role !== 'superadmin' && sess.familyId !== found.row.family_id) {
          return sendJson(res, 403, { ok: false, error: 'Forbidden' });
        }
        return sendFileRange(req, res, found.fullPath, found.row.mime_type || 'video/webm');
      }

      const momDelMatch = /^\/api\/moments\/([^/]+)$/.exec(p);
      if (momDelMatch && method === 'DELETE') {
        const found = momentsMod.getMomentFile(momDelMatch[1], conn);
        if (!found) return sendJson(res, 404, { ok: false, error: 'Clip not found' });
        assertParentAccess(sess, found.row.family_id);
        momentsMod.deleteMoment(found.row.id, conn);
        return sendJson(res, 200, { ok: true });
      }

      // ── Parent Family Preferences ───────────────────────
      if (p === '/api/family/settings' && method === 'PATCH') {
        assertParentAccess(sess);
        const body = await readJson(req);
        const famId = sess.role === 'superadmin' && body.familyId ? body.familyId : sess.familyId;
        if (body.momentsEnabled !== undefined) {
          conn.prepare('UPDATE families SET moments_enabled = ? WHERE id = ?').run(body.momentsEnabled ? 1 : 0, famId);
        }
        if (body.studentScheduleMode !== undefined) {
          const mode = ['free', 'approval', 'parent_only', ''].includes(String(body.studentScheduleMode))
            ? String(body.studentScheduleMode) : 'free';
          conn.prepare('UPDATE families SET student_schedule_mode = ? WHERE id = ?').run(mode, famId);
        }
        if (body.name) {
          conn.prepare('UPDATE families SET name = ? WHERE id = ?').run(cleanText(body.name, 80), famId);
        }
        if (body.planLabel && sess.role === 'superadmin') {
          conn.prepare('UPDATE families SET plan_label = ? WHERE id = ?').run(cleanText(body.planLabel, 120), famId);
        }
        const fam = conn.prepare('SELECT * FROM families WHERE id = ?').get(famId);
        return sendJson(res, 200, { ok: true, family: fam, scheduleMode: bookingMod.resolveScheduleMode(famId, conn) });
      }

      // ── Super Admin Portal Routes ───────────────────────
      if (p === '/api/admin/overview' && method === 'GET') {
        assertSuperAdmin(sess);
        bookingMod.reconcileBookings(null, conn);
        const settings = dbMod.getAllSettings(conn);
        const families = conn.prepare('SELECT * FROM families ORDER BY created_at ASC').all();
        const users = conn.prepare('SELECT id, family_id, email, role, display_name, status, created_at FROM users ORDER BY created_at ASC').all();
        const students = conn.prepare('SELECT * FROM students ORDER BY created_at ASC').all().map((s) => sanitizeStudent(s, conn));
        const benchmark = aiEngine.getBenchmarkSummary(conn);
        const quotaReport = bookingMod.getMonthlyQuotaReport(null, conn, Date.now(), false);
        const videoLessons = videoLessonsMod.listVideoLessons(conn);
        const factoryFiles = videoLessonsMod.listFactoryOutputFiles();
        const passkeys = conn.prepare(`
          SELECT c.id, c.user_id, c.device_name, c.alg, c.sign_count, c.created_at, c.last_used_at, u.display_name, u.email
          FROM webauthn_credentials c
          JOIN users u ON u.id = c.user_id
          ORDER BY c.created_at DESC
        `).all().map((r) => ({
          id: r.id,
          userId: r.user_id,
          ownerName: r.display_name,
          ownerEmail: r.email,
          deviceName: r.device_name,
          alg: r.alg,
          signCount: r.sign_count,
          createdAt: r.created_at,
          lastUsedAt: r.last_used_at
        }));
        const homelabSsoStatus = await verifySsoFn(req);
        const currentAdmin = conn.prepare('SELECT parent_pin_hash FROM users WHERE id = ?').get(sess.userId);
        return sendJson(res, 200, {
          ok: true,
          settings: sanitizeSettingsForClient(settings, true),
          families,
          users,
          students,
          videoLessons,
          factoryFiles,
          passkeys,
          authDiagnostics: {
            homelabSso: homelabSsoStatus,
            hasCustomPin: Boolean(currentAdmin && currentAdmin.parent_pin_hash),
            rp: webauthnMod.deriveRpContext(req),
            isHttps: isHttpsRequest(req)
          },
          objectBankStats: { totalObjects: OBJECT_BANK.length, categoriesCount: CATEGORIES.length, totalGames: GAME_MODES.length, totalSongs: SONGS.length },
          benchmark,
          quotaReport
        });
      }

      if (p === '/api/admin/game-catalog' && method === 'GET') {
        assertSuperAdmin(sess);
        return sendJson(res, 200, { ok: true, ...gameCatalogMod.buildGameCatalog() });
      }

      if (p === '/api/admin/game-catalog/preview' && method === 'POST') {
        assertSuperAdmin(sess);
        const body = await readJson(req);
        const gameId = String(body.gameId || '').trim();
        if (!gameId) return sendJson(res, 400, { ok: false, error: 'กรุณาระบุรหัสเกม' });
        const preview = gameCatalogMod.buildPreviewPayload(gameId, {
          level: body.level,
          lang: body.lang,
          seed: body.seed
        }, conn);
        if (!preview) return sendJson(res, 404, { ok: false, error: 'ไม่พบเกมที่ต้องการ' });
        return sendJson(res, 200, { ok: true, ...preview });
      }

      if (p === '/api/admin/families' && method === 'POST') {
        assertSuperAdmin(sess);
        const body = await readJson(req);
        const familyName = cleanText(body.familyName, 80);
        const email = String(body.parentEmail || '').trim().toLowerCase();
        const password = String(body.parentPassword || '');
        const displayName = cleanText(body.parentName || familyName, 60);
        if (!familyName || !email || password.length < 4) {
          return sendJson(res, 400, { ok: false, error: 'กรุณาระบุชื่อบ้าน, อีเมลผู้ปกครอง และรหัสผ่าน ≥ 4 ตัวอักษร' });
        }
        const exists = conn.prepare('SELECT id FROM users WHERE email = ?').get(email);
        if (exists) return sendJson(res, 409, { ok: false, error: 'อีเมลนี้มีอยู่ในระบบแล้ว' });

        const now = new Date().toISOString();
        const famId = dbMod.genId('fam_');
        const code = dbMod.genFamilyCode();
        conn.prepare('INSERT INTO families (id, name, family_code, plan_label, moments_enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          famId, familyName, code, cleanText(body.planLabel || 'VIP 1-on-1 International Pass · Paid', 120), body.momentsEnabled === false ? 0 : 1, now
        );
        conn.prepare(`
          INSERT INTO users (id, family_id, email, password_hash, role, display_name, status, created_at)
          VALUES (?, ?, ?, ?, 'parent', ?, 'active', ?)
        `).run(dbMod.genId('usr_'), famId, email, dbMod.hashPassword(password), displayName, now);
        return sendJson(res, 201, { ok: true, family: conn.prepare('SELECT * FROM families WHERE id = ?').get(famId) });
      }

      const admFamMatch = /^\/api\/admin\/families\/([^/]+)$/.exec(p);
      if (admFamMatch && method === 'PATCH') {
        assertSuperAdmin(sess);
        const body = await readJson(req);
        const famId = admFamMatch[1];
        if (body.engineOverride !== undefined) {
          conn.prepare('UPDATE families SET engine_override_json = ? WHERE id = ?').run(body.engineOverride ? JSON.stringify(body.engineOverride) : null, famId);
        }
        if (body.momentsEnabled !== undefined) {
          conn.prepare('UPDATE families SET moments_enabled = ? WHERE id = ?').run(body.momentsEnabled ? 1 : 0, famId);
        }
        if (body.monthlyBudgetThb !== undefined) {
          conn.prepare('UPDATE families SET monthly_budget_thb = ? WHERE id = ?').run(Number(body.monthlyBudgetThb) || 0, famId);
        }
        return sendJson(res, 200, { ok: true, family: conn.prepare('SELECT * FROM families WHERE id = ?').get(famId) });
      }

      const admUsrMatch = /^\/api\/admin\/users\/([^/]+)$/.exec(p);
      if (admUsrMatch && method === 'PATCH') {
        assertSuperAdmin(sess);
        const body = await readJson(req);
        if (['active', 'pending', 'disabled'].includes(body.status)) {
          conn.prepare('UPDATE users SET status = ? WHERE id = ?').run(body.status, admUsrMatch[1]);
        }
        return sendJson(res, 200, { ok: true });
      }

      if (p === '/api/admin/settings' && method === 'PATCH') {
        assertSuperAdmin(sess);
        const body = await readJson(req);
        const updated = dbMod.updateSettings(body, conn);
        return sendJson(res, 200, { ok: true, settings: sanitizeSettingsForClient(updated, true) });
      }

      // Live Side-by-Side Latency & Cost Benchmark (for บังยี to compare all modes in 1 click!)
      if (p === '/api/admin/benchmark' && method === 'POST') {
        assertSuperAdmin(sess);
        const prompt = 'You are Teacher Maya. Reply in JSON {"speech":"1 short energetic sentence praising a 7-year-old for finding the elephant","emotion":"excited"}';
        const results = [];

        // 1. Homelab Gateway (gemini-hydrogen:low) + Edge-TTS (0 THB)
        try {
          const t0 = Date.now();
          const gw = await aiEngine.callGatewayBrain({ messages: [{ role: 'user', content: prompt }], model: 'gemini-hydrogen:low', jsonMode: true });
          const tts = await aiEngine.synthesizeTeacherSpeech((gw.parsed && gw.parsed.speech) || 'Awesome elephant!', 'maya', 'edge-tts', conn);
          const totalMs = Date.now() - t0;
          aiEngine.recordTelemetry({ engineMode: 'gateway-hydrogen', brainProvider: gw.provider, ttsProvider: tts.provider, avatarProvider: 'smart-2d', cameraMode: 'local', ttftMs: gw.ttftMs, totalMs, costThb: 0 }, conn);
          results.push({ mode: 'Homelab Gateway (gemini-hydrogen) + Edge-TTS', brainMs: gw.ttftMs, ttsMs: tts.ttsMs, totalMs, costThb: 0, sample: gw.parsed && gw.parsed.speech });
        } catch (e) {
          results.push({ mode: 'Homelab Gateway (gemini-hydrogen) + Edge-TTS', error: e.message });
        }

        // 2. Sweet Spot: Direct Gemini 2.5 Flash + Edge-TTS (Ultra Fast ~2s & ~0.002 THB!)
        if (aiEngine.getGeminiApiKey(conn)) {
          try {
            const t0 = Date.now();
            const gd = await aiEngine.callGeminiDirectBrain({ systemPrompt: prompt, history: [], userMessage: 'Child tapped Elephant!', model: 'gemini-2.5-flash', conn });
            const tts = await aiEngine.synthesizeTeacherSpeech((gd.parsed && gd.parsed.speech) || 'Awesome elephant!', 'maya', 'edge-tts', conn);
            const totalMs = Date.now() - t0;
            const cost = Number((gd.costThb || 0).toFixed(4));
            aiEngine.recordTelemetry({ engineMode: 'gemini-direct', brainProvider: gd.provider, ttsProvider: tts.provider, avatarProvider: 'smart-2d', cameraMode: 'snapshot', ttftMs: gd.ttftMs, totalMs, costThb: cost }, conn);
            results.push({ mode: '⭐ Sweet Spot: Direct Gemini 2.5 Flash + Edge-TTS', brainMs: gd.ttftMs, ttsMs: tts.ttsMs, totalMs, costThb: cost, sample: gd.parsed && gd.parsed.speech });
          } catch (e) {
            results.push({ mode: '⭐ Sweet Spot: Direct Gemini 2.5 Flash + Edge-TTS', error: e.message });
          }
        }

        // 3. Direct Gemini (gemini-2.5-flash) + Gemini TTS
        if (aiEngine.getGeminiApiKey(conn)) {
          try {
            const t0 = Date.now();
            const gd = await aiEngine.callGeminiDirectBrain({ systemPrompt: prompt, history: [], userMessage: 'Child tapped Elephant!', model: 'gemini-2.5-flash', conn });
            const tts = await aiEngine.synthesizeTeacherSpeech((gd.parsed && gd.parsed.speech) || 'Awesome elephant!', 'maya', 'gemini-tts', conn);
            const totalMs = Date.now() - t0;
            const cost = Number(((gd.costThb || 0) + (tts.costThb || 0)).toFixed(4));
            aiEngine.recordTelemetry({ engineMode: 'gemini-direct', brainProvider: gd.provider, ttsProvider: tts.provider, avatarProvider: 'smart-2d', cameraMode: 'snapshot', ttftMs: gd.ttftMs, totalMs, costThb: cost }, conn);
            results.push({ mode: 'Direct Gemini 2.5 Flash + Gemini TTS', brainMs: gd.ttftMs, ttsMs: tts.ttsMs, totalMs, costThb: cost, sample: gd.parsed && gd.parsed.speech });
          } catch (e) {
            results.push({ mode: 'Direct Gemini 2.5 Flash + Gemini TTS', error: e.message });
          }
        } else {
          results.push({ mode: 'Direct Gemini 2.5 Flash + Gemini TTS', error: 'GEMINI_API_KEY not configured' });
        }

        return sendJson(res, 200, { ok: true, results, benchmark: aiEngine.getBenchmarkSummary(conn) });
      }

      // ── Static Frontend ─────────────────────────────────
      if (p.startsWith('/api/')) return sendJson(res, 404, { ok: false, error: `Unknown API route: ${p}` });
      return serveStatic(req, res, p);
    } catch (err) {
      const status = err.status || 500;
      return sendJson(res, status, { ok: false, error: err.message || 'Internal Server Error', code: err.code || null });
    }
  });

  server.on('close', () => { clearInterval(sweepTimer); });
  return server;
}

if (require.main === module) {
  const conn = dbMod.openDb();
  const srv = createServer(conn);
  srv.on('error', (err) => {
    console.error('[BrightSpeak VIP Academy] server error:', err && err.message ? err.message : err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[BrightSpeak VIP Academy] unhandledRejection:', reason);
  });
  const shutdown = (sig) => {
    console.log(`[BrightSpeak VIP Academy] shutting down on ${sig}`);
    srv.close(() => {
      try { conn.close(); } catch (_) {}
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  srv.listen(env.PORT, env.HOST, () => {
    console.log(`[BrightSpeak VIP Academy] running on http://${env.HOST}:${env.PORT}`);
  });
}

module.exports = { createServer };
