'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const env = require('./env');
const { getDb, getAllSettings, genId, DATA_DIR, bkkMonthRangeIso, bkkCurrentMonthRangeIso } = require('./db');
const { getTeacher, getOutfit } = require('./teachers');

const TTS_CACHE_DIR = path.join(DATA_DIR, 'tts');
fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });

let cachedUsdToThb = null;
let cachedUsdToThbAt = 0;

function getUsdToThb() {
  if (cachedUsdToThb && (Date.now() - cachedUsdToThbAt) < 300000) return cachedUsdToThb;
  try {
    const raw = fs.readFileSync('/home/dev/.gemini/gemini-credit.json', 'utf8');
    const parsed = JSON.parse(raw);
    const fx = Number(parsed.usdToThb);
    if (fx > 20 && fx < 60) {
      cachedUsdToThb = fx;
      cachedUsdToThbAt = Date.now();
      return fx;
    }
  } catch (_) { /* fallback */ }
  cachedUsdToThb = 34.5;
  cachedUsdToThbAt = Date.now();
  return cachedUsdToThb;
}

/**
 * Exact modality-aware cost calculation for Gemini Live API (Official Google AI Pricing):
 * - gemini-3.1-flash-live-preview:
 *   Input:  TEXT $0.75/1M | AUDIO $3.00/1M | IMAGE/VIDEO $1.00/1M
 *   Output: TEXT/THOUGHTS $4.50/1M | AUDIO $12.00/1M
 *   Cached input: 25% of base input rate (75% discount)
 * - gemini-2.5-* live fallback:
 *   Input:  TEXT $0.50/1M | AUDIO $3.00/1M | IMAGE/VIDEO $1.00/1M
 *   Output: TEXT/THOUGHTS $2.00/1M | AUDIO $12.00/1M
 */
function calculateGeminiLiveCostThb(details = {}, model = 'gemini-3.1-flash-live-preview') {
  const is31 = /3\.1|3\.8|4-live/i.test(String(model || ''));
  const rates = is31
    ? { inText: 0.75, inAudio: 3.00, inVideo: 1.00, outText: 4.50, outAudio: 12.00 }
    : { inText: 0.50, inAudio: 3.00, inVideo: 1.00, outText: 2.00, outAudio: 12.00 };

  const inText = Math.max(0, Number(details.inputTextTokens) || 0);
  const inAudio = Math.max(0, Number(details.inputAudioTokens) || 0);
  const inVideo = Math.max(0, (Number(details.inputImageTokens) || 0) + (Number(details.inputVideoTokens) || 0));
  const cachedText = Math.max(0, Number(details.cachedTextTokens) || 0);
  const cachedAudio = Math.max(0, Number(details.cachedAudioTokens) || 0);
  const cachedVideo = Math.max(0, (Number(details.cachedImageTokens) || 0) + (Number(details.cachedVideoTokens) || 0));
  const outText = Math.max(0, (Number(details.outputTextTokens) || 0) + (Number(details.thoughtsTokens) || 0));
  const outAudio = Math.max(0, Number(details.outputAudioTokens) || 0);

  // Non-cached portions (if cached tokens are tracked separately inside promptTokensDetails, subtract safely)
  const billableInText = Math.max(0, inText - cachedText);
  const billableInAudio = Math.max(0, inAudio - cachedAudio);
  const billableInVideo = Math.max(0, inVideo - cachedVideo);

  let usd = (
    billableInText * rates.inText +
    billableInAudio * rates.inAudio +
    billableInVideo * rates.inVideo +
    cachedText * (rates.inText * 0.25) +
    cachedAudio * (rates.inAudio * 0.25) +
    cachedVideo * (rates.inVideo * 0.25) +
    outText * rates.outText +
    outAudio * rates.outAudio
  ) / 1e6;

  // Fallback if caller supplied only aggregate inputTokens/outputTokens without modality split
  if (usd === 0 && ((Number(details.inputTokens) || 0) > 0 || (Number(details.outputTokens) || 0) > 0)) {
    const aggIn = Math.max(0, Number(details.inputTokens) || 0);
    const aggOut = Math.max(0, Number(details.outputTokens) || 0);
    usd = (aggIn * 1.50 + aggOut * 12.00) / 1e6;
  }

  const fx = getUsdToThb();
  return {
    usd: Number(usd.toFixed(6)),
    thb: Number((usd * fx).toFixed(4)),
    fx
  };
}

function safeParseJson(text) {
  if (!text) return null;
  const cleaned = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(cleaned); } catch (_) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (__) { return null; }
    }
    return null;
  }
}

/**
 * Resolves effective engine config for a student (Global -> Family Override -> Student Override)
 * Plus enforces monthly budget cap fallback automatically if configured!
 */
const PRONUNCIATION_LEVELS = new Set(['participation', 'gentle', 'standard', 'strict']);

function resolveEngineConfig(studentId = null, familyId = null, conn = getDb()) {
  const settings = getAllSettings(conn);
  let cfg = {
    engineMode: settings.engineMode,
    gatewayModel: settings.gatewayModel,
    geminiDirectModel: settings.geminiDirectModel,
    geminiLiveModel: settings.geminiLiveModel,
    ttsProvider: settings.ttsProvider,
    avatarProvider: settings.avatarProvider,
    cameraMode: settings.cameraMode,
    liveVideoIntervalSec: Number(settings.liveVideoIntervalSec) || 4,
    contextCompressionEnabled: settings.contextCompressionEnabled !== false,
    compressionTriggerTokens: Number(settings.compressionTriggerTokens) || 16000,
    compressionTargetTokens: Number(settings.compressionTargetTokens) || 8000,
    curriculumDifficultyPreset: settings.curriculumDifficultyPreset || 'age',
    mathInstructionLang: ['th', 'bilingual', 'en'].includes(settings.mathInstructionLang) ? settings.mathInstructionLang : 'th',
    mathShowThaiNumerals: settings.mathShowThaiNumerals !== false,
    allowStudentBooking: settings.allowStudentBooking !== false,
    teacherThaiRatioPct: Number.isFinite(Number(settings.teacherThaiRatioPct)) ? Number(settings.teacherThaiRatioPct) : 15,
    warmupTalkStyle: settings.warmupTalkStyle || 'extended',
    victoryScreenSec: Number.isFinite(Number(settings.victoryScreenSec)) ? Number(settings.victoryScreenSec) : 8,
    showStudentBoardControls: Boolean(settings.showStudentBoardControls),
    autoLevelUp: Boolean(settings.autoLevelUp),
    snapshotIntervalSec: settings.snapshotIntervalSec,
    pushToTalkDefault: settings.pushToTalkDefault,
    pronunciationStrictness: PRONUNCIATION_LEVELS.has(settings.pronunciationStrictness) ? settings.pronunciationStrictness : 'standard'
  };

  if (familyId) {
    const fam = conn.prepare('SELECT engine_override_json FROM families WHERE id = ?').get(familyId);
    if (fam && fam.engine_override_json) {
      try { cfg = { ...cfg, ...JSON.parse(fam.engine_override_json) }; } catch (_) { /* ignore */ }
    }
  }
  if (studentId) {
    const stu = conn.prepare('SELECT engine_override_json FROM students WHERE id = ?').get(studentId);
    if (stu && stu.engine_override_json) {
      try { cfg = { ...cfg, ...JSON.parse(stu.engine_override_json) }; } catch (_) { /* ignore */ }
    }
  }

  // Per-child pronunciation strictness (set by admin) wins over the global default
  if (studentId) {
    const row = conn.prepare('SELECT pronunciation_strictness FROM students WHERE id = ?').get(studentId);
    if (row && PRONUNCIATION_LEVELS.has(row.pronunciation_strictness)) cfg.pronunciationStrictness = row.pronunciation_strictness;
  }

  // Monthly budget auto-fallback guard (Bangkok calendar month!)
  const { startIso: mStart, endIso: mEnd } = bkkCurrentMonthRangeIso();
  const spentRow = conn.prepare('SELECT COALESCE(SUM(cost_thb), 0) AS spent FROM telemetry_logs WHERE created_at >= ? AND created_at < ?').get(mStart, mEnd);
  const spentMonthThb = Number(spentRow && spentRow.spent) || 0;
  const budgetCap = Number(settings.monthlyBudgetCapThb) || 0;
  let budgetFallbackActive = false;
  if (budgetCap > 0 && spentMonthThb >= budgetCap && settings.autoFallbackOnBudget) {
    budgetFallbackActive = true;
    cfg.engineMode = 'gateway-hydrogen';
    cfg.ttsProvider = 'edge-tts';
    cfg.avatarProvider = 'smart-2d';
    cfg.cameraMode = 'local';
  }

  return { ...cfg, spentMonthThb, monthlyBudgetCapThb: budgetCap, budgetFallbackActive };
}

function getGeminiApiKey(conn = getDb()) {
  const settings = getAllSettings(conn);
  return (settings.geminiApiKeyOverride && settings.geminiApiKeyOverride.trim()) || env.getEnv('GEMINI_API_KEY', '');
}

function getSimliApiKey(conn = getDb()) {
  const settings = getAllSettings(conn);
  return (settings.simliApiKey && settings.simliApiKey.trim()) || env.getEnv('SIMLI_API_KEY', '');
}

/**
 * Mode 1: Homelab AI Gateway (gemini-hydrogen:low subscription -> 0 THB extra!)
 * Uses upgraded session_id for conversation continuity!
 */
async function callGatewayBrain({ messages, sessionId, model = 'gemini-hydrogen:low', jsonMode = true }) {
  const t0 = Date.now();
  const body = {
    model,
    messages,
    session_id: sessionId,
    stream: false
  };
  if (jsonMode) body.response_format = { type: 'json_object' };

  const res = await fetch(`${env.GATEWAY_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${env.GATEWAY_API_KEY}`,
      ...(sessionId ? { 'x-gateway-session': sessionId } : {})
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000)
  });

  const elapsed = Date.now() - t0;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gateway error ${res.status}: ${errText.slice(0, 240)}`);
  }
  const data = await res.json();
  const content = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  return {
    rawText: content,
    parsed: safeParseJson(content),
    ttftMs: elapsed,
    totalMs: elapsed,
    costThb: 0, // Subscription model!
    provider: `gateway:${model}`,
    sessionReused: res.headers.get('x-gateway-session-reused') === '1'
  };
}

/**
 * Mode 2: Direct Google Gemini HTTP API (gemini-2.5-flash)
 * Supports optional Camera Snapshot Vision (JPEG base64) + low-latency JSON!
 */
async function callGeminiDirectBrain({ systemPrompt, history, userMessage, snapshotBase64 = null, model = 'gemini-2.5-flash', conn = getDb() }) {
  const apiKey = getGeminiApiKey(conn);
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');

  const t0 = Date.now();
  const contents = [];
  for (const h of (history || []).slice(-12)) {
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(h.content || '') }]
    });
  }
  const userParts = [{ text: String(userMessage || '') }];
  if (snapshotBase64) {
    const cleanB64 = snapshotBase64.replace(/^data:image\/\w+;base64,/, '');
    userParts.push({ inline_data: { mime_type: 'image/jpeg', data: cleanB64 } });
  }
  contents.push({ role: 'user', parts: userParts });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.75,
        maxOutputTokens: 320,
        responseMimeType: 'application/json'
      }
    }),
    signal: AbortSignal.timeout(25000)
  });

  const elapsed = Date.now() - t0;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini Direct ${res.status}: ${errText.slice(0, 240)}`);
  }
  const data = await res.json();
  const cand = data.candidates && data.candidates[0];
  const content = cand && cand.content && cand.content.parts ? cand.content.parts.map((p) => p.text || '').join('') : '';
  const usage = data.usageMetadata || {};
  const promptTok = Number(usage.promptTokenCount) || 0;
  const candTok = Number(usage.candidatesTokenCount) || 0;
  const cachedTok = Number(usage.cachedContentTokenCount) || 0;
  const thoughtsTok = Number(usage.thoughtsTokenCount) || 0;
  const fx = getUsdToThb();
  // Gemini 2.5 Flash pricing (~$0.30/1M in, $0.03/1M cached in, $2.50/1M out incl. thinking)
  const costThb = (
    (Math.max(0, promptTok - cachedTok) * 0.30 +
      cachedTok * 0.03 +
      (candTok + thoughtsTok) * 2.50) / 1e6
  ) * fx;

  return {
    rawText: content,
    parsed: safeParseJson(content),
    ttftMs: elapsed,
    totalMs: elapsed,
    costThb: Number(costThb.toFixed(4)),
    inputTokens: promptTok,
    outputTokens: candTok + thoughtsTok,
    cachedTokens: cachedTok,
    tokenDetails: {
      inputTextTokens: promptTok,
      outputTextTokens: candTok,
      thoughtsTokens: thoughtsTok,
      cachedTextTokens: cachedTok
    },
    provider: `gemini-direct:${model}`,
    sessionReused: false
  };
}

/**
 * Generates Teacher Speech Audio:
 * - edge-tts: FREE, gender/age-matched voices (Ava, Andrew, Sonia, Ryan pitched deep, Natasha)
 * - gemini-tts: Uses user's existing Gemini TTS key (Aoede, Puck, Kore, Charon, Leda)
 */
function buildWavHeader(pcmLength, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const buf = Buffer.alloc(44);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + pcmLength, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * (bitsPerSample / 8), 28);
  buf.writeUInt16LE(channels * (bitsPerSample / 8), 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(pcmLength, 40);
  return buf;
}

// TTS concurrency, in-flight dedup & disk cache bounds
const inFlightTts = new Map();
let activeTtsJobs = 0;
const MAX_CONCURRENT_TTS = 3;
const TTS_CACHE_MAX_FILES = 400;
const TTS_CACHE_MAX_BYTES = 40 * 1024 * 1024; // 40 MB

function pruneTtsCache({ maxFiles = TTS_CACHE_MAX_FILES, maxBytes = TTS_CACHE_MAX_BYTES } = {}) {
  try {
    if (!fs.existsSync(TTS_CACHE_DIR)) return { removed: 0, remaining: 0, bytes: 0 };
    const now = Date.now();
    const files = [];
    for (const name of fs.readdirSync(TTS_CACHE_DIR)) {
      const fullPath = path.join(TTS_CACHE_DIR, name);
      try {
        const st = fs.statSync(fullPath);
        if (!st.isFile()) continue;
        // Clean stale temp files left by aborted runs
        if (name.endsWith('.tmp') && (now - st.mtimeMs) > 60 * 1000) {
          fs.unlinkSync(fullPath);
          continue;
        }
        if (name.endsWith('.timings.json')) {
          const mp3Pair = fullPath.replace(/\.timings\.json$/, '.mp3');
          if (!fs.existsSync(mp3Pair)) {
            try { fs.unlinkSync(fullPath); } catch (_) {}
          }
          continue;
        }
        if (!name.endsWith('.mp3')) continue;
        files.push({ fullPath, size: st.size, mtimeMs: st.mtimeMs });
      } catch (_) {}
    }
    let totalBytes = files.reduce((acc, f) => acc + f.size, 0);
    let removed = 0;
    if (files.length > maxFiles || totalBytes > maxBytes) {
      files.sort((a, b) => a.mtimeMs - b.mtimeMs);
      while (files.length > maxFiles || totalBytes > maxBytes) {
        const oldest = files.shift();
        if (!oldest) break;
        try {
          fs.unlinkSync(oldest.fullPath);
          const timingPair = oldest.fullPath.replace(/\.mp3$/, '.timings.json');
          if (fs.existsSync(timingPair)) fs.unlinkSync(timingPair);
          totalBytes -= oldest.size;
          removed += 1;
        } catch (_) {}
      }
    }
    return { removed, remaining: files.length, bytes: totalBytes };
  } catch (_) {
    return { removed: 0, remaining: 0, bytes: 0 };
  }
}

async function runEdgeTtsAtomic(args, outPath) {
  if (fs.existsSync(outPath)) return { cached: true };
  if (inFlightTts.has(outPath)) {
    await inFlightTts.get(outPath);
    return { cached: true };
  }
  if (activeTtsJobs >= MAX_CONCURRENT_TTS) {
    throw Object.assign(new Error('TTS busy, please retry'), { status: 503 });
  }
  fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
  const tmpPath = `${outPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const job = (async () => {
    activeTtsJobs += 1;
    try {
      await new Promise((resolve, reject) => {
        execFile(env.EDGE_TTS_BIN, [...args, '--write-media', tmpPath], { timeout: 15000 }, (err, _so, se) => {
          if (err) reject(new Error(`edge-tts failed: ${se || err.message}`));
          else resolve();
        });
      });
      const st = fs.statSync(tmpPath);
      if (!st.size) throw new Error('edge-tts produced empty file');
      fs.renameSync(tmpPath, outPath);
      // Opportunistic lightweight prune every ~20 new files
      if (Math.random() < 0.05) pruneTtsCache();
    } catch (err) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
      throw err;
    } finally {
      activeTtsJobs = Math.max(0, activeTtsJobs - 1);
      inFlightTts.delete(outPath);
    }
  })();
  inFlightTts.set(outPath, job);
  await job;
  return { cached: false };
}

async function synthesizeEdgeTts(text, teacherId) {
  const clean = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
  if (!clean) throw Object.assign(new Error('Text is required'), { status: 400 });
  const teacher = getTeacher(teacherId);
  const v = teacher.voices.edge;
  const hash = crypto.createHash('sha1').update(`edge|${v.voice}|${v.rate}|${v.pitch}|${clean}`).digest('hex');
  const outPath = path.join(TTS_CACHE_DIR, `${hash}.mp3`);
  const { cached } = await runEdgeTtsAtomic([
    '--voice', v.voice,
    `--rate=${v.rate}`,
    `--pitch=${v.pitch}`,
    '--text', clean
  ], outPath);
  const buf = await fs.promises.readFile(outPath);
  return { audioBase64: buf.toString('base64'), mimeType: 'audio/mpeg', costThb: 0, cached };
}

/**
 * Generates FREE cached Edge-TTS audio for Interactive Storybooks, Phonics Lab, and Bedtime Audiobooks.
 * Supports pace: 'normal' | 'slow' | 'bedtime' and returns a file path / Buffer for direct HTTP audio streaming!
 */
async function synthesizeStoryTts({ text, teacherId = 'maya', pace = 'normal' } = {}) {
  const clean = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 420);
  if (!clean) throw Object.assign(new Error('Text is required'), { status: 400 });
  const teacher = getTeacher(teacherId || 'maya');
  const baseVoice = (teacher && teacher.voices && teacher.voices.edge) || { voice: 'en-US-AvaNeural', rate: '-10%', pitch: '+2Hz' };
  const rate = pace === 'bedtime' ? '-24%' : (pace === 'slow' ? '-20%' : (baseVoice.rate || '-10%'));
  const pitch = pace === 'bedtime' ? '-4Hz' : (baseVoice.pitch || '+0Hz');
  const hash = crypto.createHash('sha1').update(`story|${baseVoice.voice}|${rate}|${pitch}|${clean}`).digest('hex');
  const outPath = path.join(TTS_CACHE_DIR, `story_${hash}.mp3`);
  const { cached } = await runEdgeTtsAtomic([
    '--voice', baseVoice.voice,
    `--rate=${rate}`,
    `--pitch=${pitch}`,
    '--text', clean
  ], outPath);
  return { filePath: outPath, hash, mimeType: 'audio/mpeg', cached, costThb: 0 };
}

const EDGE_TTS_PYTHON = path.join(path.dirname(env.EDGE_TTS_BIN), 'python');
const EDGE_TTS_SYNC_SCRIPT = path.join(__dirname, 'edge-tts-sync.py');

/**
 * Generates cached Edge-TTS MP3 + exact WordBoundary timestamps JSON in ONE call!
 * Enables true millisecond-accurate karaoke highlighting in StoryWorld.
 */
async function synthesizeStoryTtsWithTimings({ text, teacherId = 'maya', pace = 'normal' } = {}) {
  const clean = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 420);
  if (!clean) throw Object.assign(new Error('Text is required'), { status: 400 });
  const teacher = getTeacher(teacherId || 'maya');
  const baseVoice = (teacher && teacher.voices && teacher.voices.edge) || { voice: 'en-US-AvaNeural', rate: '-10%', pitch: '+2Hz' };
  const rate = pace === 'bedtime' ? '-24%' : (pace === 'slow' ? '-20%' : (baseVoice.rate || '-10%'));
  const pitch = pace === 'bedtime' ? '-4Hz' : (baseVoice.pitch || '+0Hz');
  const hash = crypto.createHash('sha1').update(`storysync|${baseVoice.voice}|${rate}|${pitch}|${clean}`).digest('hex');
  const outMp3 = path.join(TTS_CACHE_DIR, `story_${hash}.mp3`);
  const outTimings = path.join(TTS_CACHE_DIR, `story_${hash}.timings.json`);

  const readTimings = async () => {
    try {
      const raw = await fs.promises.readFile(outTimings, 'utf8');
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  };

  if (fs.existsSync(outMp3) && fs.existsSync(outTimings)) {
    return { hash, filePath: outMp3, timings: await readTimings(), mimeType: 'audio/mpeg', cached: true, costThb: 0 };
  }
  if (inFlightTts.has(outMp3)) {
    await inFlightTts.get(outMp3);
    return { hash, filePath: outMp3, timings: await readTimings(), mimeType: 'audio/mpeg', cached: true, costThb: 0 };
  }
  if (activeTtsJobs >= MAX_CONCURRENT_TTS) {
    throw Object.assign(new Error('TTS busy, please retry'), { status: 503 });
  }

  fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
  const tag = `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  const tmpMp3 = `${outMp3}.${tag}.tmp`;
  const tmpTimings = `${outTimings}.${tag}.tmp`;

  const job = (async () => {
    activeTtsJobs += 1;
    try {
      await new Promise((resolve, reject) => {
        const child = execFile(EDGE_TTS_PYTHON, [EDGE_TTS_SYNC_SCRIPT], { timeout: 18000 }, (err, _so, se) => {
          if (err) reject(new Error(`edge-tts-sync failed: ${se || err.message}`));
          else resolve();
        });
        child.stdin.end(JSON.stringify({
          text: clean,
          voice: baseVoice.voice,
          rate,
          pitch,
          outMp3: tmpMp3,
          outTimings: tmpTimings
        }));
      });
      const st = fs.statSync(tmpMp3);
      if (!st.size) throw new Error('edge-tts-sync produced empty mp3');
      fs.renameSync(tmpMp3, outMp3);
      if (fs.existsSync(tmpTimings)) fs.renameSync(tmpTimings, outTimings);
      if (Math.random() < 0.05) pruneTtsCache();
    } catch (err) {
      try { if (fs.existsSync(tmpMp3)) fs.unlinkSync(tmpMp3); } catch (_) {}
      try { if (fs.existsSync(tmpTimings)) fs.unlinkSync(tmpTimings); } catch (_) {}
      throw err;
    } finally {
      activeTtsJobs = Math.max(0, activeTtsJobs - 1);
      inFlightTts.delete(outMp3);
    }
  })();

  inFlightTts.set(outMp3, job);
  await job;
  return { hash, filePath: outMp3, timings: await readTimings(), mimeType: 'audio/mpeg', cached: false, costThb: 0 };
}

function getCachedStoryTtsPath(hash) {
  const clean = String(hash || '');
  if (!/^[a-f0-9]{40}$/.test(clean)) return null;
  const full = path.join(TTS_CACHE_DIR, `story_${clean}.mp3`);
  return fs.existsSync(full) ? full : null;
}

async function synthesizeGeminiTts(text, teacherId, conn = getDb()) {
  const apiKey = getGeminiApiKey(conn);
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured for Gemini TTS');
  const teacher = getTeacher(teacherId);
  const voiceName = teacher.voices.geminiTts;
  const model = 'gemini-2.5-flash-preview-tts';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `Speak slowly, warmly, and gently as ${teacher.name} (${teacher.accent}) talking face-to-face with a young Thai child (pronounce both Thai and English naturally and clearly): ${text}` }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } }
        }
      }
    }),
    signal: AbortSignal.timeout(20000)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini TTS ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
  const inline = part && (part.inlineData || part.inline_data);
  if (!inline || !inline.data) throw new Error('Gemini TTS returned no audio');

  const rawBuf = Buffer.from(inline.data, 'base64');
  const mime = inline.mimeType || inline.mime_type || 'audio/L16;rate=24000';
  let finalBuf = rawBuf;
  let finalMime = mime;
  if (/L16|pcm/i.test(mime)) {
    finalBuf = Buffer.concat([buildWavHeader(rawBuf.length, 24000, 1, 16), rawBuf]);
    finalMime = 'audio/wav';
  }
  const ttsUsage = data.usageMetadata || {};
  const ttsInTok = Number(ttsUsage.promptTokenCount) || 0;
  const ttsOutTok = Number(ttsUsage.candidatesTokenCount) || 0;
  const fx = getUsdToThb();
  const estCostThb = (ttsInTok || ttsOutTok)
    ? Number((((ttsInTok * 0.50 + ttsOutTok * 12.00) / 1e6) * fx).toFixed(4))
    : Number(((text.length / 1000) * 0.45).toFixed(4));
  return {
    audioBase64: finalBuf.toString('base64'),
    mimeType: finalMime,
    costThb: estCostThb,
    inputTokens: ttsInTok,
    outputTokens: ttsOutTok,
    cached: false
  };
}

async function synthesizeTeacherSpeech(text, teacherId, ttsProvider = 'edge-tts', conn = getDb()) {
  const t0 = Date.now();
  if (!text || !text.trim() || ttsProvider === 'browser') {
    return { audioBase64: null, mimeType: null, provider: 'browser', ttsMs: 0, costThb: 0 };
  }
  try {
    if (ttsProvider === 'gemini-tts') {
      const r = await synthesizeGeminiTts(text, teacherId, conn);
      return { ...r, provider: 'gemini-tts', ttsMs: Date.now() - t0 };
    }
    const r = await synthesizeEdgeTts(text, teacherId);
    return { ...r, provider: 'edge-tts', ttsMs: Date.now() - t0 };
  } catch (e) {
    // Graceful fallback to edge-tts or browser
    if (ttsProvider === 'gemini-tts') {
      try {
        const fb = await synthesizeEdgeTts(text, teacherId);
        return { ...fb, provider: 'edge-tts-fallback', ttsMs: Date.now() - t0, fallbackReason: e.message };
      } catch (_) { /* fall through */ }
    }
    return { audioBase64: null, mimeType: null, provider: 'browser-fallback', ttsMs: Date.now() - t0, costThb: 0, fallbackReason: e.message };
  }
}

/**
 * Generates Simli WebRTC session token (if SIMLI_API_KEY & faceId configured)
 * Falls back cleanly to Smart 2D Avatar if Simli key isn't set yet!
 */
async function createSimliSession({ teacherId, outfitId }, conn = getDb()) {
  const apiKey = getSimliApiKey(conn);
  if (!apiKey) return { ok: false, reason: 'no_simli_key', fallback: 'smart-2d' };
  const settings = getAllSettings(conn);
  const faceMap = settings.simliFaceMap || {};
  const outfit = getOutfit(teacherId, outfitId);
  const faceId = faceMap[outfit.id] || faceMap[teacherId] || outfit.simliFaceId || '';
  if (!faceId) return { ok: false, reason: 'no_face_id', fallback: 'smart-2d', hint: `Map a Simli Face ID for ${teacherId} or ${outfit.id} in Super Admin settings.` };

  const res = await fetch('https://api.simli.ai/startAudioToVideoSession', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      apiKey,
      faceId,
      handleSilence: true,
      maxSessionLength: 1500,
      maxIdleTime: 180
    }),
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, reason: 'simli_api_error', detail: errText.slice(0, 200), fallback: 'smart-2d' };
  }
  const data = await res.json();
  return { ok: true, faceId, sessionToken: data.session_token || data.sessionToken || null, raw: data };
}

/**
 * Records Latency, Exact Token Usage & Cost Telemetry for the Benchmark Dashboard.
 * When sessionKey is provided (e.g. a Gemini Live WebSocket session), upserts in place
 * so periodic flushes and end-of-class beacons update the exact cumulative session totals without double-counting!
 */
function recordTelemetry({
  sessionKey = null,
  bookingId = null, studentId = null, familyId = null,
  engineMode, brainProvider, ttsProvider, avatarProvider, cameraMode,
  turnsCount = 1, inputTokens = 0, outputTokens = 0, cachedTokens = 0, tokenDetails = null,
  ttftMs = 0, totalMs = 0, costThb = 0, durationSec = 0
}, conn = getDb()) {
  const now = new Date().toISOString();
  const detailsJson = typeof tokenDetails === 'string'
    ? tokenDetails
    : JSON.stringify(tokenDetails || {});

  if (sessionKey) {
    const sk = String(sessionKey);
    const existing = conn.prepare('SELECT id FROM telemetry_logs WHERE session_key = ?').get(sk);
    if (existing) {
      conn.prepare(`
        UPDATE telemetry_logs SET
          turns_count = MAX(turns_count, ?),
          input_tokens = MAX(input_tokens, ?),
          output_tokens = MAX(output_tokens, ?),
          cached_tokens = MAX(cached_tokens, ?),
          token_details_json = ?,
          ttft_ms = CASE WHEN ? > 0 THEN ? ELSE ttft_ms END,
          total_ms = MAX(total_ms, ?),
          cost_thb = MAX(cost_thb, ?),
          duration_sec = MAX(duration_sec, ?),
          updated_at = ?
        WHERE id = ?
      `).run(
        Math.max(1, Math.round(turnsCount || 1)),
        Math.max(0, Math.round(inputTokens || 0)),
        Math.max(0, Math.round(outputTokens || 0)),
        Math.max(0, Math.round(cachedTokens || 0)),
        detailsJson,
        Math.round(ttftMs || 0), Math.round(ttftMs || 0),
        Math.round(totalMs || 0),
        Number(costThb) || 0,
        Number(durationSec) || 0,
        now,
        existing.id
      );
      return;
    }
    conn.prepare(`
      INSERT INTO telemetry_logs (
        id, session_key, booking_id, student_id, family_id, engine_mode, brain_provider,
        tts_provider, avatar_provider, camera_mode,
        turns_count, input_tokens, output_tokens, cached_tokens, token_details_json,
        ttft_ms, total_ms, cost_thb, duration_sec, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      genId('tel_'), sk, bookingId, studentId, familyId,
      engineMode || 'gemini-live', brainProvider || 'gemini-live',
      ttsProvider || 'gemini-live', avatarProvider || 'smart-2d', cameraMode || 'full-1fps',
      Math.max(1, Math.round(turnsCount || 1)),
      Math.max(0, Math.round(inputTokens || 0)),
      Math.max(0, Math.round(outputTokens || 0)),
      Math.max(0, Math.round(cachedTokens || 0)),
      detailsJson,
      Math.round(ttftMs || 0), Math.round(totalMs || 0), Number(costThb) || 0, Number(durationSec) || 0,
      now, now
    );
    return;
  }

  conn.prepare(`
    INSERT INTO telemetry_logs (
      id, session_key, booking_id, student_id, family_id, engine_mode, brain_provider,
      tts_provider, avatar_provider, camera_mode,
      turns_count, input_tokens, output_tokens, cached_tokens, token_details_json,
      ttft_ms, total_ms, cost_thb, duration_sec, created_at, updated_at
    ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    genId('tel_'), bookingId, studentId, familyId,
    engineMode || 'unknown', brainProvider || 'unknown',
    ttsProvider || 'unknown', avatarProvider || 'unknown', cameraMode || 'local',
    Math.max(1, Math.round(turnsCount || 1)),
    Math.max(0, Math.round(inputTokens || 0)),
    Math.max(0, Math.round(outputTokens || 0)),
    Math.max(0, Math.round(cachedTokens || 0)),
    detailsJson,
    Math.round(ttftMs || 0), Math.round(totalMs || 0), Number(costThb) || 0, Number(durationSec) || 0,
    now, now
  );
}

/**
 * Summarizes real measured latency, exact tokens & cost grouped by engine mode (for Super Admin Benchmark view)
 */
function getBenchmarkSummary(conn = getDb()) {
  const byMode = conn.prepare(`
    SELECT
      engine_mode,
      brain_provider,
      tts_provider,
      COUNT(*) AS sessions,
      COALESCE(SUM(turns_count), COUNT(*)) AS turns,
      COALESCE(SUM(input_tokens), 0) AS input_tokens,
      COALESCE(SUM(output_tokens), 0) AS output_tokens,
      COALESCE(SUM(cached_tokens), 0) AS cached_tokens,
      ROUND(COALESCE(SUM(duration_sec), 0), 1) AS total_duration_sec,
      ROUND(AVG(CASE WHEN ttft_ms > 0 THEN ttft_ms END)) AS avg_ttft_ms,
      ROUND(AVG(CASE WHEN total_ms > 0 THEN total_ms END)) AS avg_total_ms,
      ROUND(SUM(cost_thb), 4) AS total_cost_thb
    FROM telemetry_logs
    GROUP BY engine_mode, brain_provider, tts_provider
    ORDER BY total_cost_thb DESC, avg_total_ms ASC
  `).all();

  const { monthPrefix, startIso: bmStart, endIso: bmEnd } = bkkCurrentMonthRangeIso();
  const monthAgg = conn.prepare(`
    SELECT
      COALESCE(SUM(cost_thb), 0) AS total_cost,
      COALESCE(SUM(input_tokens), 0) AS input_tokens,
      COALESCE(SUM(output_tokens), 0) AS output_tokens,
      COALESCE(SUM(cached_tokens), 0) AS cached_tokens,
      COALESCE(SUM(duration_sec), 0) AS duration_sec,
      COALESCE(SUM(CASE WHEN brain_provider LIKE 'gemini-live%' THEN cost_thb ELSE 0 END), 0) AS live_cost,
      COALESCE(SUM(CASE WHEN brain_provider LIKE 'gemini-live%' THEN duration_sec ELSE 0 END), 0) AS live_sec
    FROM telemetry_logs
    WHERE created_at >= ? AND created_at < ?
  `).get(bmStart, bmEnd) || {};

  const recent = conn.prepare('SELECT * FROM telemetry_logs ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 20').all();

  return {
    month: monthPrefix,
    usdToThb: getUsdToThb(),
    monthCostThb: Number(monthAgg.total_cost || 0).toFixed(2),
    monthInputTokens: Number(monthAgg.input_tokens || 0),
    monthOutputTokens: Number(monthAgg.output_tokens || 0),
    monthCachedTokens: Number(monthAgg.cached_tokens || 0),
    monthDurationSec: Number(Number(monthAgg.duration_sec || 0).toFixed(1)),
    monthLiveCostThb: Number(monthAgg.live_cost || 0).toFixed(2),
    monthLiveDurationSec: Number(Number(monthAgg.live_sec || 0).toFixed(1)),
    byMode,
    recent
  };
}

/**
 * Aggregates exact API cost, tokens, turns & live duration per booking_id in a single fast SQL query.
 */
function getBookingCostMap(bookingIds = [], conn = getDb()) {
  const map = new Map();
  const ids = [...new Set((bookingIds || []).filter(Boolean))];
  if (!ids.length) return map;

  const placeholders = ids.map(() => '?').join(',');
  const rows = conn.prepare(`
    SELECT
      booking_id,
      COUNT(*) AS session_count,
      COALESCE(SUM(turns_count), COUNT(*)) AS turns_count,
      COALESCE(SUM(input_tokens), 0) AS input_tokens,
      COALESCE(SUM(output_tokens), 0) AS output_tokens,
      COALESCE(SUM(cached_tokens), 0) AS cached_tokens,
      ROUND(COALESCE(SUM(cost_thb), 0), 4) AS cost_thb,
      ROUND(COALESCE(SUM(duration_sec), 0), 1) AS duration_sec,
      MAX(engine_mode) AS engine_mode,
      MAX(brain_provider) AS brain_provider,
      GROUP_CONCAT(token_details_json, '|||') AS details_concat
    FROM telemetry_logs
    WHERE booking_id IN (${placeholders})
    GROUP BY booking_id
  `).all(...ids);

  for (const r of rows) {
    let peakCtx = 0;
    let compEnabled = false;
    if (r.details_concat) {
      for (const part of String(r.details_concat).split('|||')) {
        try {
          const d = JSON.parse(part);
          if (Number(d.peakContextTokens) > peakCtx) peakCtx = Number(d.peakContextTokens);
          if (d.compressionEnabled) compEnabled = true;
        } catch (_) {}
      }
    }
    const inTok = Number(r.input_tokens) || 0;
    const outTok = Number(r.output_tokens) || 0;
    const costThb = Number(r.cost_thb) || 0;
    map.set(r.booking_id, {
      sessionCount: Number(r.session_count) || 0,
      turnsCount: Number(r.turns_count) || 0,
      inputTokens: inTok,
      outputTokens: outTok,
      cachedTokens: Number(r.cached_tokens) || 0,
      totalTokens: inTok + outTok,
      costThb,
      durationSec: Number(r.duration_sec) || 0,
      peakContextTokens: peakCtx,
      compressionEnabled: compEnabled,
      engineMode: r.engine_mode || '',
      brainProvider: r.brain_provider || '',
      hasExactMeter: costThb > 0 || inTok > 0 || outTok > 0
    });
  }
  return map;
}

/**
 * Returns a clean per-lesson API cost ledger (each class = 1 row) + summary KPIs for Parent / Super Admin!
 */
function getLessonCostLedger({ familyId = null, studentId = null, month = null, limit = 120 } = {}, conn = getDb()) {
  const where = ["b.status IN ('completed', 'in_progress')"];
  const params = [];
  if (familyId) {
    where.push('b.family_id = ?');
    params.push(familyId);
  }
  if (studentId) {
    where.push('b.student_id = ?');
    params.push(studentId);
  }
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [my, mm] = month.split('-').map(Number);
    const [msIso, meIso] = bkkMonthRangeIso(my, mm - 1);
    where.push('COALESCE(b.started_at, b.scheduled_start_iso) >= ? AND COALESCE(b.started_at, b.scheduled_start_iso) < ?');
    params.push(msIso, meIso);
  }

  const rows = conn.prepare(`
    SELECT
      b.id, b.student_id, b.family_id, b.teacher_id, b.status, b.subject,
      b.scheduled_start_iso, b.started_at, b.completed_at, b.duration_min,
      b.stars_earned, b.summary,
      s.nickname AS student_nickname, s.avatar_emoji AS student_emoji
    FROM bookings b
    JOIN students s ON s.id = b.student_id
    WHERE ${where.join(' AND ')}
    ORDER BY COALESCE(b.started_at, b.scheduled_start_iso) DESC
    LIMIT ?
  `).all(...params, Math.max(1, Math.min(300, Number(limit) || 120)));

  const costMap = getBookingCostMap(rows.map((r) => r.id), conn);
  const nowBkk = new Date(Date.now() + 7 * 3600 * 1000);
  const todayBkkPrefix = `${nowBkk.getUTCFullYear()}-${String(nowBkk.getUTCMonth() + 1).padStart(2, '0')}-${String(nowBkk.getUTCDate()).padStart(2, '0')}`;
  const activeMonth = (month && /^\d{4}-\d{2}$/.test(month)) ? month : todayBkkPrefix.slice(0, 7);

  let totalCostThb = 0;
  let monthCostThb = 0;
  let todayCostThb = 0;
  let monthTokens = 0;
  let monthDurationSec = 0;
  let classesWithCost = 0;
  let meteredTotalCost = 0;

  const lessons = rows.map((r) => {
    const c = costMap.get(r.id) || {
      sessionCount: 0, turnsCount: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0,
      totalTokens: 0, costThb: 0, durationSec: 0, peakContextTokens: 0, compressionEnabled: false,
      engineMode: '', brainProvider: '', hasExactMeter: false
    };
    const teacher = r.teacher_id ? getTeacher(r.teacher_id) : null;
    let actualSec = c.durationSec;
    if (!actualSec && r.started_at && r.completed_at) {
      const diff = (Date.parse(r.completed_at) - Date.parse(r.started_at)) / 1000;
      if (Number.isFinite(diff) && diff > 0 && diff < 7200) actualSec = Math.round(diff);
    }

    const refIso = r.started_at || r.scheduled_start_iso || '';
    let refBkkDay = '';
    if (refIso) {
      const ms = Date.parse(refIso);
      if (Number.isFinite(ms)) {
        const d = new Date(ms + 7 * 3600 * 1000);
        refBkkDay = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      }
    }

    totalCostThb += c.costThb;
    if (refBkkDay.startsWith(activeMonth)) {
      monthCostThb += c.costThb;
      monthTokens += c.totalTokens;
      monthDurationSec += actualSec;
    }
    if (refBkkDay === todayBkkPrefix) {
      todayCostThb += c.costThb;
    }
    if (c.hasExactMeter) {
      classesWithCost += 1;
      meteredTotalCost += c.costThb;
    }

    return {
      bookingId: r.id,
      studentId: r.student_id,
      studentNickname: r.student_nickname,
      studentEmoji: r.student_emoji || '🧒',
      subject: r.subject || 'english',
      teacherId: r.teacher_id,
      teacherName: teacher ? teacher.name : 'AI Tutor',
      status: r.status,
      scheduledStartIso: r.scheduled_start_iso,
      startedAt: r.started_at,
      completedAt: r.completed_at,
      durationMin: r.duration_min,
      actualDurationSec: Math.round(actualSec),
      starsEarned: Number(r.stars_earned) || 0,
      summary: r.summary || '',
      costThb: Number(c.costThb.toFixed(4)),
      inputTokens: c.inputTokens,
      outputTokens: c.outputTokens,
      cachedTokens: c.cachedTokens,
      totalTokens: c.totalTokens,
      turnsCount: c.turnsCount,
      peakContextTokens: c.peakContextTokens,
      compressionEnabled: c.compressionEnabled,
      engineMode: c.engineMode,
      brainProvider: c.brainProvider,
      hasExactMeter: c.hasExactMeter
    };
  });

  const settings = getAllSettings(conn);
  const avgCostPerClassThb = classesWithCost > 0 ? (meteredTotalCost / classesWithCost) : 0;

  return {
    summary: {
      month: activeMonth,
      today: todayBkkPrefix,
      monthCostThb: Number(monthCostThb.toFixed(2)),
      todayCostThb: Number(todayCostThb.toFixed(2)),
      totalCostThb: Number(totalCostThb.toFixed(2)),
      classesCount: lessons.length,
      classesWithCost,
      avgCostPerClassThb: Number(avgCostPerClassThb.toFixed(2)),
      monthTokens,
      monthDurationSec: Math.round(monthDurationSec),
      budgetCapThb: Number(settings.monthlyBudgetCapThb) || 0,
      usdToThb: getUsdToThb()
    },
    lessons
  };
}

module.exports = {
  getUsdToThb,
  calculateGeminiLiveCostThb,
  resolveEngineConfig,
  getGeminiApiKey,
  getSimliApiKey,
  callGatewayBrain,
  callGeminiDirectBrain,
  synthesizeTeacherSpeech,
  synthesizeStoryTts,
  synthesizeStoryTtsWithTimings,
  getCachedStoryTtsPath,
  pruneTtsCache,
  createSimliSession,
  recordTelemetry,
  getBenchmarkSummary,
  getBookingCostMap,
  getLessonCostLedger
};
