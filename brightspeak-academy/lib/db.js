'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const env = require('./env');

const DATA_DIR = process.env.BRIGHTSPEAK_DATA_DIR || path.join(env.APP_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'brightspeak.db');

let db = null;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 32);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function genId(prefix = '') {
  return `${prefix}${crypto.randomBytes(8).toString('hex')}`;
}

function genFamilyCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'VIP-';
  for (let i = 0; i < 6; i += 1) out += chars[crypto.randomInt(chars.length)];
  return out;
}

const BKK_OFFSET_MS = 7 * 3600 * 1000;

function bkkMonthRangeIso(year, monthIdx) {
  return [
    new Date(Date.UTC(year, monthIdx, 1) - BKK_OFFSET_MS).toISOString(),
    new Date(Date.UTC(year, monthIdx + 1, 1) - BKK_OFFSET_MS).toISOString()
  ];
}

function bkkCurrentMonthRangeIso(nowMs = Date.now()) {
  const d = new Date(nowMs + BKK_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const [startIso, endIso] = bkkMonthRangeIso(y, m);
  return {
    monthPrefix: `${y}-${String(m + 1).padStart(2, '0')}`,
    startIso,
    endIso
  };
}

function bkkDateKey(nowMs = Date.now()) {
  const ms = typeof nowMs === 'number' ? nowMs : Date.parse(nowMs);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + BKK_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

const DEFAULT_SETTINGS = {
  engineMode: 'gemini-live',          // 'gateway-hydrogen' | 'gemini-direct' | 'gemini-live'
  gatewayModel: 'gemini-hydrogen:low',
  geminiDirectModel: 'gemini-2.5-flash',
  geminiLiveModel: 'gemini-3.1-flash-live-preview',
  ttsProvider: 'edge-tts',            // 'edge-tts' | 'gemini-tts' | 'gemini-live' | 'browser'
  avatarProvider: 'smart-2d',         // 'smart-2d' | 'simli' | 'heygen-slot'
  cameraMode: 'full-1fps',            // 'full-1fps' | 'snapshot' | 'local'
  liveVideoIntervalSec: 4,            // Smart frame interval (sec) for Gemini Live (4s saves ~73% video tokens!)
  contextCompressionEnabled: true,    // Enable Gemini Live slidingWindow compression
  compressionTriggerTokens: 16000,    // Trigger slidingWindow when context hits this size
  compressionTargetTokens: 8000,      // Compress history back down to this token target
  bilingualWarmup: true,
  speechPace: 'gentle',               // 'gentle' | 'natural'
  curriculumDifficultyPreset: 'age',  // 'age' (Cambridge/หลักสูตรแกนกลาง level for the child's age ± per-child adjust) | 'starter' (everyone Lv.0) | 'beginner' | 'auto' (per-student level)
  mathInstructionLang: 'th',          // Math teacher language: 'th' | 'bilingual' (Thai + English math words) | 'en'
  mathShowThaiNumerals: true,         // Show ๑ ๒ ๓ under 1 2 3 on math boards (M0–M4)
  mathAutoLevel: true,                // Move the math level up/down from per-skill mastery
  mathLevelOffset: 0,                 // Global math difficulty shift for every child (-1 easier … +1 harder)
  mathProblemsPerGame: 0,             // 0 = auto (4 for M0–M1, 5 otherwise)
  teacherThaiRatioPct: 15,            // 0 | 15 (recommended: 85% simple EN + 15% TH hint) | 30 | 50
  pronunciationStrictness: 'standard', // English speaking check: 'participation' | 'gentle' | 'standard' | 'strict' (per-child override in students.pronunciation_strictness)
  warmupTalkStyle: 'extended',        // 'quick' | 'normal' | 'extended' (3-4 casual small-talk turns first)
  victoryScreenSec: 8,                // 0 (wait for teacher) | 5 | 8 | 12 seconds on Trophy screen
  showStudentBoardControls: false,    // Hide step tabs / 28-mode picker / next-step from kids by default
  autoLevelUp: false,                 // Let parent/admin control level upgrades unless turned on
  snapshotIntervalSec: 8,
  punctualityGraceMin: 30,
  earlyJoinMin: 10,
  teacherLockHours: 1,
  defaultMonthlyTarget: 16,
  defaultClassDurationMin: 15,
  monthlyBudgetCapThb: 2000,
  autoFallbackOnBudget: true,
  telegramAlertsEnabled: true,
  momentsRetentionDays: 30,
  pushToTalkDefault: false,
  allowStudentBooking: true,
  studentScheduleMode: 'free',        // 'free' (kid picks/reschedules) | 'approval' (reschedules wait for parent) | 'parent_only'
  parentAuthPinEnabled: true,         // Method 1: 4-digit Parent PIN keypad
  parentAuthSsoEnabled: true,         // Method 2: 1-tap Homelab Dashboard Admin SSO
  parentAuthPasskeyEnabled: true,     // Method 3: Face ID / Touch ID (WebAuthn Passkey)
  parentAuthDefaultMethod: 'pin',     // 'pin' | 'sso' | 'passkey' | 'email'
  parentQuickChildPreviewEnabled: true, // 1-tap "👁️ ดูหน้าลูก" without logging out parent
  simliApiKey: '',
  geminiApiKeyOverride: '',
  heygenApiKey: '',
  simliFaceMap: {}                    // { [outfitId or teacherId]: simliFaceId }
};

function openDb(customPath = null) {
  if (db && !customPath) return db;
  const target = customPath || DB_PATH;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const conn = new DatabaseSync(target);
  conn.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  conn.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS families (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      family_code TEXT UNIQUE NOT NULL,
      plan_label TEXT NOT NULL DEFAULT 'VIP 1-on-1 International Pass · Paid',
      moments_enabled INTEGER NOT NULL DEFAULT 1,
      engine_override_json TEXT,
      monthly_budget_thb REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      family_id TEXT REFERENCES families(id) ON DELETE CASCADE,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('superadmin', 'parent')),
      display_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'pending', 'disabled')),
      telegram_chat_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      nickname TEXT NOT NULL,
      age INTEGER NOT NULL DEFAULT 7,
      avatar_emoji TEXT NOT NULL DEFAULT '🦁',
      pin_code TEXT NOT NULL DEFAULT '1234',
      level INTEGER NOT NULL DEFAULT 1,
      difficulty_offset INTEGER NOT NULL DEFAULT 0,
      placement_done INTEGER NOT NULL DEFAULT 0,
      total_stars INTEGER NOT NULL DEFAULT 0,
      streak_days INTEGER NOT NULL DEFAULT 0,
      monthly_target_classes INTEGER NOT NULL DEFAULT 16,
      daily_minutes_cap INTEGER NOT NULL DEFAULT 20,
      engine_override_json TEXT,
      preferred_schedule_json TEXT,
      last_teacher_id TEXT,
      last_outfit_id TEXT,
      last_scene_id TEXT,
      mastered_words_json TEXT NOT NULL DEFAULT '[]',
      weak_words_json TEXT NOT NULL DEFAULT '[]',
      last_lesson_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teacher_memories (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL,
      last_met_at TEXT,
      total_classes_together INTEGER NOT NULL DEFAULT 0,
      rapport_level INTEGER NOT NULL DEFAULT 1,
      personal_notes_json TEXT NOT NULL DEFAULT '[]',
      inside_jokes_json TEXT NOT NULL DEFAULT '[]',
      last_outfit_worn TEXT,
      PRIMARY KEY (student_id, teacher_id)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
      scheduled_start_iso TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 15,
      teacher_id TEXT,
      teacher_locked_by TEXT NOT NULL DEFAULT 'auto',
      outfit_id TEXT,
      scene_id TEXT,
      status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN ('booked', 'in_progress', 'completed', 'missed', 'cancelled')),
      is_auto_scheduled INTEGER NOT NULL DEFAULT 0,
      parent_override_unlocked INTEGER NOT NULL DEFAULT 0,
      lesson_plan_json TEXT,
      stars_earned INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_student_start ON bookings(student_id, scheduled_start_iso);
    CREATE INDEX IF NOT EXISTS idx_bookings_family_start ON bookings(family_id, scheduled_start_iso);

    CREATE TABLE IF NOT EXISTS telemetry_logs (
      id TEXT PRIMARY KEY,
      session_key TEXT,
      booking_id TEXT,
      student_id TEXT,
      family_id TEXT,
      engine_mode TEXT NOT NULL,
      brain_provider TEXT NOT NULL,
      tts_provider TEXT NOT NULL,
      avatar_provider TEXT NOT NULL,
      camera_mode TEXT NOT NULL,
      turns_count INTEGER NOT NULL DEFAULT 1,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      cached_tokens INTEGER NOT NULL DEFAULT 0,
      token_details_json TEXT NOT NULL DEFAULT '{}',
      ttft_ms INTEGER NOT NULL DEFAULT 0,
      total_ms INTEGER NOT NULL DEFAULT 0,
      cost_thb REAL NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS moments (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
      booking_id TEXT,
      teacher_id TEXT,
      tag TEXT NOT NULL DEFAULT 'special',
      caption TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'video/webm',
      duration_sec REAL NOT NULL DEFAULT 15,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
      student_id TEXT,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      sent_telegram INTEGER NOT NULL DEFAULT 0,
      read_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_seen_objects (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      object_id TEXT NOT NULL,
      seen_count INTEGER NOT NULL DEFAULT 1,
      mastery INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT NOT NULL,
      PRIMARY KEY (student_id, object_id)
    );

    CREATE TABLE IF NOT EXISTS student_seen_games (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      game_id TEXT NOT NULL,
      played_count INTEGER NOT NULL DEFAULT 1,
      last_played_at TEXT NOT NULL,
      PRIMARY KEY (student_id, game_id)
    );

    CREATE TABLE IF NOT EXISTS video_lessons (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT 'General',
      description TEXT NOT NULL DEFAULT '',
      min_level INTEGER NOT NULL DEFAULT 1,
      max_level INTEGER NOT NULL DEFAULT 6,
      duration_sec REAL NOT NULL DEFAULT 30,
      file_path TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT 'video/mp4',
      thumbnail_emoji TEXT NOT NULL DEFAULT '🎬',
      source TEXT NOT NULL DEFAULT 'video-factory',
      pause_points_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN ('ready', 'rendering', 'failed')),
      created_at TEXT NOT NULL
    );
  `);

  conn.exec(`
    CREATE TABLE IF NOT EXISTS student_subject_progress (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 0,
      level_source TEXT NOT NULL DEFAULT 'age',
      adjust INTEGER NOT NULL DEFAULT 0,
      classes_count INTEGER NOT NULL DEFAULT 0,
      weak_streak INTEGER NOT NULL DEFAULT 0,
      last_summary TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (student_id, subject_id)
    );

    CREATE TABLE IF NOT EXISTS student_skill_mastery (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      correct INTEGER NOT NULL DEFAULT 0,
      streak INTEGER NOT NULL DEFAULT 0,
      mastery REAL NOT NULL DEFAULT 0,
      last_seen_at TEXT,
      next_review_at TEXT,
      PRIMARY KEY (student_id, subject_id, skill_id)
    );

    CREATE TABLE IF NOT EXISTS student_enrollments (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'enrolled' CHECK(status IN ('enrolled', 'pending', 'paused')),
      schedule_configured INTEGER NOT NULL DEFAULT 0,
      weekly_days_json TEXT NOT NULL DEFAULT '[1,3,5]',
      preferred_hour INTEGER NOT NULL DEFAULT 17,
      preferred_minute INTEGER NOT NULL DEFAULT 30,
      duration_min INTEGER NOT NULL DEFAULT 15,
      monthly_target INTEGER NOT NULL DEFAULT 12,
      enrolled_by TEXT NOT NULL DEFAULT 'parent',
      enrolled_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (student_id, subject_id)
    );

    CREATE TABLE IF NOT EXISTS student_shop_items (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      cost_stars INTEGER NOT NULL DEFAULT 0,
      purchased_at TEXT NOT NULL,
      PRIMARY KEY (student_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS webauthn_credentials (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      credential_id TEXT UNIQUE NOT NULL,
      public_key_spki TEXT NOT NULL,
      alg INTEGER NOT NULL DEFAULT -7,
      sign_count INTEGER NOT NULL DEFAULT 0,
      device_name TEXT NOT NULL DEFAULT 'อุปกรณ์นี้',
      transports_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_webauthn_user ON webauthn_credentials(user_id);

    CREATE TABLE IF NOT EXISTS student_story_progress (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL,
      pages_read INTEGER NOT NULL DEFAULT 0,
      hotspots_found INTEGER NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      best_quiz_score INTEGER NOT NULL DEFAULT 0,
      stars_earned INTEGER NOT NULL DEFAULT 0,
      sticker_unlocked INTEGER NOT NULL DEFAULT 0,
      last_reward_date TEXT NOT NULL DEFAULT '',
      last_read_at TEXT NOT NULL,
      PRIMARY KEY (student_id, story_id)
    );

    CREATE TABLE IF NOT EXISTS student_phonics_progress (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      unit_id TEXT NOT NULL,
      blends_completed INTEGER NOT NULL DEFAULT 0,
      best_score INTEGER NOT NULL DEFAULT 0,
      stars_earned INTEGER NOT NULL DEFAULT 0,
      sticker_unlocked INTEGER NOT NULL DEFAULT 0,
      last_reward_date TEXT NOT NULL DEFAULT '',
      last_played_at TEXT NOT NULL,
      PRIMARY KEY (student_id, unit_id)
    );

    CREATE TABLE IF NOT EXISTS student_sticker_scenes (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      scene_id TEXT NOT NULL,
      placements_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (student_id, scene_id)
    );

    CREATE TABLE IF NOT EXISTS student_daily_quests (
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      date_key TEXT NOT NULL,
      stories_read INTEGER NOT NULL DEFAULT 0,
      phonics_played INTEGER NOT NULL DEFAULT 0,
      hotspots_tapped INTEGER NOT NULL DEFAULT 0,
      pet_fed INTEGER NOT NULL DEFAULT 0,
      pet_interactions INTEGER NOT NULL DEFAULT 0,
      bonus_claimed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (student_id, date_key)
    );

    CREATE TABLE IF NOT EXISTS student_custom_stories (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      title_th TEXT NOT NULL DEFAULT '',
      hero_id TEXT NOT NULL DEFAULT '',
      place_id TEXT NOT NULL DEFAULT '',
      magic_item_id TEXT NOT NULL DEFAULT '',
      weak_words_json TEXT NOT NULL DEFAULT '[]',
      story_json TEXT NOT NULL,
      date_key TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_custom_stories_student ON student_custom_stories(student_id, created_at DESC);
  `);

  // Safe schema migrations for existing databases
  try { conn.exec("ALTER TABLE student_story_progress ADD COLUMN last_reward_date TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE student_phonics_progress ADD COLUMN last_reward_date TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE student_daily_quests ADD COLUMN pet_interactions INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN pet_happiness INTEGER NOT NULL DEFAULT 80"); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN pet_xp INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN pet_last_fed_at TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE bookings ADD COLUMN subject TEXT NOT NULL DEFAULT 'english'"); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN appearance_notes TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN pronunciation_strictness TEXT NOT NULL DEFAULT ''"); } catch (_) {} // '' = global default
  try { conn.exec('ALTER TABLE students ADD COLUMN stars_spent INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN avatar_sprite TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN equipped_frame TEXT NOT NULL DEFAULT 'frame-classic'"); } catch (_) {}
  try { conn.exec("ALTER TABLE students ADD COLUMN equipped_companion TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE bookings ADD COLUMN classroom_events_json TEXT NOT NULL DEFAULT '[]'"); } catch (_) {}
  try { conn.exec("ALTER TABLE families ADD COLUMN student_schedule_mode TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE users ADD COLUMN parent_pin_hash TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec('ALTER TABLE bookings ADD COLUMN reschedule_requested_iso TEXT'); } catch (_) {}
  try { conn.exec("ALTER TABLE bookings ADD COLUMN reschedule_status TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec("ALTER TABLE bookings ADD COLUMN reschedule_note TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  try { conn.exec('ALTER TABLE bookings ADD COLUMN reschedule_requested_at TEXT'); } catch (_) {}
  try { conn.exec('ALTER TABLE telemetry_logs ADD COLUMN session_key TEXT'); } catch (_) {}
  try { conn.exec('ALTER TABLE telemetry_logs ADD COLUMN turns_count INTEGER NOT NULL DEFAULT 1'); } catch (_) {}
  try { conn.exec('ALTER TABLE telemetry_logs ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
  try { conn.exec('ALTER TABLE telemetry_logs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
  try { conn.exec('ALTER TABLE telemetry_logs ADD COLUMN cached_tokens INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
  try { conn.exec("ALTER TABLE telemetry_logs ADD COLUMN token_details_json TEXT NOT NULL DEFAULT '{}'"); } catch (_) {}
  try { conn.exec('ALTER TABLE telemetry_logs ADD COLUMN updated_at TEXT'); } catch (_) {}
  try { conn.exec('DROP INDEX IF EXISTS idx_telemetry_session_key'); } catch (_) {}
  try { conn.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_telemetry_session_key ON telemetry_logs(session_key)'); } catch (_) {}
  // Upgrade legacy default 10-min grace window to 30-min wait window unless explicitly customized > 10
  try {
    const gRow = conn.prepare("SELECT value_json FROM settings WHERE key = 'punctualityGraceMin'").get();
    if (gRow && Number(JSON.parse(gRow.value_json)) === 10) {
      conn.prepare("UPDATE settings SET value_json = '30', updated_at = ? WHERE key = 'punctualityGraceMin'").run(new Date().toISOString());
    }
  } catch (_) {}

  if (!customPath) db = conn;
  seedInitialData(conn);
  // Safe backfill: any existing student with non-cancelled bookings in a subject gets an 'enrolled' record
  // so existing production students stay seamlessly enrolled in subjects they already attend.
  try {
    const nowIso = new Date().toISOString();
    const pairs = conn.prepare(`
      SELECT DISTINCT student_id, COALESCE(NULLIF(subject, ''), 'english') AS subject_id
      FROM bookings WHERE status != 'cancelled'
    `).all();
    const ins = conn.prepare(`
      INSERT OR IGNORE INTO student_enrollments (
        student_id, subject_id, status, schedule_configured, weekly_days_json,
        preferred_hour, preferred_minute, duration_min, monthly_target,
        enrolled_by, enrolled_at, updated_at
      ) VALUES (?, ?, 'enrolled', 1, ?, 17, 30, 15, 12, 'migration', ?, ?)
    `);
    for (const r of pairs) {
      const defDays = r.subject_id === 'math' ? '[2,4,6]' : '[1,3,5]';
      ins.run(r.student_id, r.subject_id, defDays, nowIso, nowIso);
    }
  } catch (_) {}
  return conn;
}

function getAllSettings(conn = db) {
  const rows = conn.prepare('SELECT key, value_json FROM settings').all();
  const merged = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    try { merged[r.key] = JSON.parse(r.value_json); } catch (_) { /* ignore */ }
  }
  return merged;
}

function setSetting(key, value, conn = db) {
  const now = new Date().toISOString();
  conn.prepare(`
    INSERT INTO settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), now);
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function sanitizeSettingValue(key, v) {
  switch (key) {
    case 'engineMode': return ['gateway-hydrogen', 'gemini-direct', 'gemini-live'].includes(v) ? v : DEFAULT_SETTINGS.engineMode;
    case 'ttsProvider': return ['edge-tts', 'gemini-tts', 'gemini-live', 'browser'].includes(v) ? v : DEFAULT_SETTINGS.ttsProvider;
    case 'avatarProvider': return ['smart-2d', 'simli', 'heygen-slot'].includes(v) ? v : DEFAULT_SETTINGS.avatarProvider;
    case 'cameraMode': return ['full-1fps', 'snapshot', 'local'].includes(v) ? v : DEFAULT_SETTINGS.cameraMode;
    case 'speechPace': return ['gentle', 'natural'].includes(v) ? v : DEFAULT_SETTINGS.speechPace;
    case 'curriculumDifficultyPreset': return ['age', 'starter', 'beginner', 'auto'].includes(v) ? v : DEFAULT_SETTINGS.curriculumDifficultyPreset;
    case 'mathInstructionLang': return ['th', 'bilingual', 'en'].includes(v) ? v : DEFAULT_SETTINGS.mathInstructionLang;
    case 'pronunciationStrictness': return ['participation', 'gentle', 'standard', 'strict'].includes(v) ? v : DEFAULT_SETTINGS.pronunciationStrictness;
    case 'warmupTalkStyle': return ['quick', 'normal', 'extended'].includes(v) ? v : DEFAULT_SETTINGS.warmupTalkStyle;
    case 'studentScheduleMode': return ['free', 'approval', 'parent_only'].includes(v) ? v : DEFAULT_SETTINGS.studentScheduleMode;
    case 'parentAuthDefaultMethod': return ['pin', 'sso', 'passkey', 'email'].includes(v) ? v : DEFAULT_SETTINGS.parentAuthDefaultMethod;
    case 'liveVideoIntervalSec': return Math.round(clampNum(v, 1, 15, 4));
    case 'compressionTriggerTokens': return Math.round(clampNum(v, 4000, 100000, 16000));
    case 'compressionTargetTokens': return Math.round(clampNum(v, 2000, 60000, 8000));
    case 'mathLevelOffset': return Math.round(clampNum(v, -2, 2, 0));
    case 'mathProblemsPerGame': return Math.round(clampNum(v, 0, 10, 0));
    case 'teacherThaiRatioPct': return Math.round(clampNum(v, 0, 60, 15));
    case 'victoryScreenSec': return Math.round(clampNum(v, 0, 20, 8));
    case 'snapshotIntervalSec': return Math.round(clampNum(v, 3, 30, 8));
    case 'punctualityGraceMin': return Math.round(clampNum(v, 5, 60, 30));
    case 'earlyJoinMin': return Math.round(clampNum(v, 5, 60, 10));
    case 'teacherLockHours': return Math.round(clampNum(v, 0, 24, 1));
    case 'defaultMonthlyTarget': return Math.round(clampNum(v, 4, 30, 16));
    case 'defaultClassDurationMin': return Math.round(clampNum(v, 10, 25, 15));
    case 'monthlyBudgetCapThb': return Math.round(clampNum(v, 0, 100000, 2000));
    case 'momentsRetentionDays': return Math.round(clampNum(v, 7, 365, 30));
    case 'contextCompressionEnabled':
    case 'bilingualWarmup':
    case 'mathShowThaiNumerals':
    case 'mathAutoLevel':
    case 'showStudentBoardControls':
    case 'autoLevelUp':
    case 'autoFallbackOnBudget':
    case 'telegramAlertsEnabled':
    case 'pushToTalkDefault':
    case 'allowStudentBooking':
    case 'parentAuthPinEnabled':
    case 'parentAuthSsoEnabled':
    case 'parentAuthPasskeyEnabled':
    case 'parentQuickChildPreviewEnabled':
      return Boolean(v);
    default:
      return v;
  }
}

function updateSettings(patch, conn = db) {
  const allowed = new Set(Object.keys(DEFAULT_SETTINGS));
  const p = { ...(patch || {}) };
  // Keep legacy boolean allowStudentBooking and 3-state studentScheduleMode in sync
  if (p.studentScheduleMode !== undefined && p.allowStudentBooking === undefined) {
    const m = sanitizeSettingValue('studentScheduleMode', p.studentScheduleMode);
    p.studentScheduleMode = m;
    p.allowStudentBooking = m !== 'parent_only';
  } else if (p.allowStudentBooking !== undefined && p.studentScheduleMode === undefined) {
    p.allowStudentBooking = Boolean(p.allowStudentBooking);
    p.studentScheduleMode = p.allowStudentBooking ? 'free' : 'parent_only';
  }
  for (const [k, v] of Object.entries(p)) {
    if (allowed.has(k)) setSetting(k, sanitizeSettingValue(k, v), conn);
  }
  return getAllSettings(conn);
}

function seedInitialData(conn) {
  const now = new Date().toISOString();
  // Ensure default settings exist
  const existingKeys = new Set(conn.prepare('SELECT key FROM settings').all().map((r) => r.key));
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (!existingKeys.has(k)) setSetting(k, v, conn);
  }

  // Ensure Super Admin + primary family exist
  const superCount = conn.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'superadmin'").get().n;
  if (superCount === 0) {
    const famId = 'fam_primary';
    conn.prepare(`
      INSERT OR IGNORE INTO families (id, name, family_code, plan_label, moments_enabled, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `).run(famId, 'บ้านบังยี (Primary VIP Family)', 'VIP-HOME01', 'VIP Oxford 1-on-1 Annual Pass · PAID', now);

    const email = env.getEnv('DEFAULT_SUPERADMIN_EMAIL', 'asri.utcc@gmail.com').toLowerCase();
    const initialPass = env.getEnv('DEFAULT_SUPERADMIN_PIN', '2569');
    conn.prepare(`
      INSERT INTO users (id, family_id, email, password_hash, role, display_name, status, created_at)
      VALUES (?, ?, ?, ?, 'superadmin', ?, 'active', ?)
    `).run(genId('usr_'), famId, email, hashPassword(initialPass), 'บังยี (Super Admin)', now);

    // Seed 2 ready-to-test demo student profiles in primary family (parent can rename/edit/delete anytime)
    const s1 = genId('stu_');
    const s2 = genId('stu_');
    conn.prepare(`
      INSERT INTO students (
        id, family_id, name, nickname, age, avatar_emoji, pin_code, level, placement_done,
        total_stars, streak_days, monthly_target_classes, daily_minutes_cap,
        preferred_schedule_json, mastered_words_json, weak_words_json, last_lesson_summary, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      s1, famId, 'น้องภูมิ (ตัวอย่าง 6 ขวบ)', 'Poom', 6, '🦁', '1111', 1, 0,
      18, 3, 16, 15,
      JSON.stringify({ days: [1, 3, 5, 6], hour: 17, minute: 30 }),
      JSON.stringify(['apple', 'cat', 'dog', 'blue', 'jump']),
      JSON.stringify(['elephant', 'giraffe', 'under']),
      'Started Animal Safari basics; excited by lion sounds.', now
    );
    conn.prepare(`
      INSERT INTO students (
        id, family_id, name, nickname, age, avatar_emoji, pin_code, level, placement_done,
        total_stars, streak_days, monthly_target_classes, daily_minutes_cap,
        preferred_schedule_json, mastered_words_json, weak_words_json, last_lesson_summary, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      s2, famId, 'น้องมีนา (ตัวอย่าง 9 ขวบ)', 'Mina', 9, '🦄', '2222', 3, 1,
      64, 7, 18, 20,
      JSON.stringify({ days: [1, 2, 4, 6], hour: 18, minute: 0 }),
      JSON.stringify(['elephant', 'sandwich', 'behind', 'adventure', 'library', 'delicious']),
      JSON.stringify(['pronunciation', 'neighborhood']),
      'Completed Roleplay Cafe with 5/5 stars; ready for Sentence Train Level 3.', now
    );

    // Seed realistic per-teacher relationship memories so teacher individuality shows immediately
    const fiveDaysAgo = new Date(Date.now() - 5 * 86400 * 1000).toISOString();
    const yesterday = new Date(Date.now() - 1 * 86400 * 1000).toISOString();
    conn.prepare(`
      INSERT INTO teacher_memories (student_id, teacher_id, last_met_at, total_classes_together, rapport_level, personal_notes_json, inside_jokes_json, last_outfit_worn)
      VALUES (?, 'maya', ?, 4, 3, ?, ?, 'maya-sky-polo')
    `).run(s2, yesterday, JSON.stringify(['Loves unicorns and strawberry ice cream', 'Speaks loudly when playing Balloon Pop']), JSON.stringify(['Bobo the hungry dragon always steals her donut']), );
    conn.prepare(`
      INSERT INTO teacher_memories (student_id, teacher_id, last_met_at, total_classes_together, rapport_level, personal_notes_json, inside_jokes_json, last_outfit_worn)
      VALUES (?, 'leo', ?, 2, 2, ?, ?, 'leo-safari-vest')
    `).run(s2, fiveDaysAgo, JSON.stringify(['Did awesome lion roar last Saturday', 'Wants to visit Space Station next time']), JSON.stringify(['Leo pretended his rocket ran out of pizza fuel']));

    // Seed a booking right now (within joinable window) so บังยี can test entering class immediately!
    const soonIso = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const tomorrowIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    conn.prepare(`
      INSERT INTO bookings (id, student_id, family_id, scheduled_start_iso, duration_min, teacher_id, teacher_locked_by, outfit_id, scene_id, status, created_at)
      VALUES (?, ?, ?, ?, 15, 'maya', 'student', 'maya-coral-cardigan', 'safari-camp', 'booked', ?)
    `).run(genId('bk_'), s1, famId, soonIso, now);
    conn.prepare(`
      INSERT INTO bookings (id, student_id, family_id, scheduled_start_iso, duration_min, teacher_id, teacher_locked_by, outfit_id, scene_id, status, created_at)
      VALUES (?, ?, ?, ?, 15, 'leo', 'student', 'leo-navy-jacket', 'space-station', 'booked', ?)
    `).run(genId('bk_'), s2, famId, soonIso, now);
    conn.prepare(`
      INSERT INTO bookings (id, student_id, family_id, scheduled_start_iso, duration_min, teacher_id, teacher_locked_by, outfit_id, scene_id, status, created_at)
      VALUES (?, ?, ?, ?, 15, NULL, 'auto', NULL, NULL, 'booked', ?)
    `).run(genId('bk_'), s2, famId, tomorrowIso, now);

    // Seed English enrollment for demo students (matching their seeded English timetable)
    for (const sid of [s1, s2]) {
      conn.prepare(`
        INSERT OR IGNORE INTO student_enrollments (
          student_id, subject_id, status, schedule_configured, weekly_days_json,
          preferred_hour, preferred_minute, duration_min, monthly_target,
          enrolled_by, enrolled_at, updated_at
        ) VALUES (?, 'english', 'enrolled', 1, '[1,3,5,6]', 17, 30, 15, 16, 'superadmin', ?, ?)
      `).run(sid, now, now);
    }
  }
}

module.exports = {
  openDb,
  getDb: () => db || openDb(),
  getAllSettings,
  setSetting,
  updateSettings,
  DEFAULT_SETTINGS,
  hashPassword,
  verifyPassword,
  genId,
  genFamilyCode,
  bkkMonthRangeIso,
  bkkCurrentMonthRangeIso,
  bkkDateKey,
  DATA_DIR,
  DB_PATH
};
