'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const env = require('./env');
const { getDb, getAllSettings, genId, DATA_DIR } = require('./db');
const { getTeacher, getOutfit } = require('./teachers');

const TTS_CACHE_DIR = path.join(DATA_DIR, 'tts');
fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });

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
    snapshotIntervalSec: settings.snapshotIntervalSec,
    pushToTalkDefault: settings.pushToTalkDefault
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

  // Monthly budget auto-fallback guard
  const monthPrefix = new Date().toISOString().slice(0, 7);
  const spentRow = conn.prepare('SELECT COALESCE(SUM(cost_thb), 0) AS spent FROM telemetry_logs WHERE created_at LIKE ?').get(`${monthPrefix}%`);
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
  // Gemini 2.5 Flash pricing estimate (~$0.30/1M in, $2.50/1M out * 35 THB/USD)
  const costThb = (((usage.promptTokenCount || 300) * 0.30 + (usage.candidatesTokenCount || 80) * 2.50) / 1e6) * 35;

  return {
    rawText: content,
    parsed: safeParseJson(content),
    ttftMs: elapsed,
    totalMs: elapsed,
    costThb: Number(costThb.toFixed(4)),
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

async function synthesizeEdgeTts(text, teacherId) {
  const teacher = getTeacher(teacherId);
  const v = teacher.voices.edge;
  const hash = crypto.createHash('sha1').update(`edge|${v.voice}|${v.rate}|${v.pitch}|${text}`).digest('hex');
  const outPath = path.join(TTS_CACHE_DIR, `${hash}.mp3`);
  if (fs.existsSync(outPath)) {
    return { audioBase64: fs.readFileSync(outPath).toString('base64'), mimeType: 'audio/mpeg', costThb: 0, cached: true };
  }

  await new Promise((resolve, reject) => {
    execFile(env.EDGE_TTS_BIN, [
      '--voice', v.voice,
      `--rate=${v.rate}`,
      `--pitch=${v.pitch}`,
      '--text', text,
      '--write-media', outPath
    ], { timeout: 15000 }, (err, _so, se) => {
      if (err) reject(new Error(`edge-tts failed: ${se || err.message}`));
      else resolve();
    });
  });

  const buf = fs.readFileSync(outPath);
  return { audioBase64: buf.toString('base64'), mimeType: 'audio/mpeg', costThb: 0, cached: false };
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
  const estCostThb = Number(((text.length / 1000) * 0.45).toFixed(4));
  return { audioBase64: finalBuf.toString('base64'), mimeType: finalMime, costThb: estCostThb, cached: false };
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
 * Records Latency & Cost Telemetry for the Benchmark Dashboard
 */
function recordTelemetry({
  bookingId = null, studentId = null, familyId = null,
  engineMode, brainProvider, ttsProvider, avatarProvider, cameraMode,
  ttftMs = 0, totalMs = 0, costThb = 0, durationSec = 0
}, conn = getDb()) {
  conn.prepare(`
    INSERT INTO telemetry_logs (
      id, booking_id, student_id, family_id, engine_mode, brain_provider,
      tts_provider, avatar_provider, camera_mode, ttft_ms, total_ms, cost_thb, duration_sec, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    genId('tel_'), bookingId, studentId, familyId,
    engineMode || 'unknown', brainProvider || 'unknown',
    ttsProvider || 'unknown', avatarProvider || 'unknown', cameraMode || 'local',
    Math.round(ttftMs || 0), Math.round(totalMs || 0), Number(costThb) || 0, Number(durationSec) || 0,
    new Date().toISOString()
  );
}

/**
 * Summarizes real measured latency & cost grouped by engine mode (for Super Admin Benchmark view)
 */
function getBenchmarkSummary(conn = getDb()) {
  const byMode = conn.prepare(`
    SELECT
      engine_mode,
      brain_provider,
      tts_provider,
      COUNT(*) AS turns,
      ROUND(AVG(ttft_ms)) AS avg_ttft_ms,
      ROUND(AVG(total_ms)) AS avg_total_ms,
      ROUND(SUM(cost_thb), 4) AS total_cost_thb
    FROM telemetry_logs
    GROUP BY engine_mode, brain_provider, tts_provider
    ORDER BY avg_total_ms ASC
  `).all();

  const monthPrefix = new Date().toISOString().slice(0, 7);
  const monthCost = conn.prepare('SELECT COALESCE(SUM(cost_thb), 0) AS total FROM telemetry_logs WHERE created_at LIKE ?').get(`${monthPrefix}%`);
  const recent = conn.prepare('SELECT * FROM telemetry_logs ORDER BY created_at DESC LIMIT 20').all();

  return {
    month: monthPrefix,
    monthCostThb: Number((monthCost && monthCost.total) || 0).toFixed(2),
    byMode,
    recent
  };
}

module.exports = {
  resolveEngineConfig,
  getGeminiApiKey,
  getSimliApiKey,
  callGatewayBrain,
  callGeminiDirectBrain,
  synthesizeTeacherSpeech,
  createSimliSession,
  recordTelemetry,
  getBenchmarkSummary
};
