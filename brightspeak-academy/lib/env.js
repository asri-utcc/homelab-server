'use strict';
const fs = require('fs');
const path = require('path');

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

const APP_DIR = path.resolve(__dirname, '..');
const localEnv = parseEnvFile(path.join(APP_DIR, '.env'));
const ttsEnv = parseEnvFile('/home/dev/projects/.tts.env');

function getEnv(key, fallback = '') {
  if (process.env[key] && String(process.env[key]).trim()) return String(process.env[key]).trim();
  if (localEnv[key] && String(localEnv[key]).trim()) return String(localEnv[key]).trim();
  if ((key === 'GEMINI_API_KEY' || key === 'GEMINI_TTS_API_KEY') && (ttsEnv.GEMINI_API_KEY || ttsEnv.GEMINI_TTS_API_KEY)) {
    return String(ttsEnv.GEMINI_API_KEY || ttsEnv.GEMINI_TTS_API_KEY).trim();
  }
  return fallback;
}

module.exports = {
  APP_DIR,
  getEnv,
  parseEnvFile,
  PORT: parseInt(getEnv('PORT', '8094'), 10),
  HOST: getEnv('HOST', '0.0.0.0'),
  GATEWAY_URL: getEnv('GATEWAY_URL', 'http://127.0.0.1:8097'),
  GATEWAY_API_KEY: getEnv('GATEWAY_API_KEY', ''),
  SESSION_SECRET: getEnv('SESSION_SECRET', 'brightspeak-dev-secret-change-me'),
  EDGE_TTS_BIN: fs.existsSync('/home/dev/.local/share/motion-studio/venv/bin/edge-tts')
    ? '/home/dev/.local/share/motion-studio/venv/bin/edge-tts'
    : 'edge-tts',
  NOTIFY_SCRIPT: '/home/dev/projects/notify-telegram.py'
};
