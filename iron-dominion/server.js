'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = parseInt(process.env.PORT || '8092', 10);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const SAVES_DIR = path.join(DATA_DIR, 'saves');
const PROFILE_FILE = path.join(DATA_DIR, 'profile.json');

fs.mkdirSync(SAVES_DIR, { recursive: true });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function atomicWriteJson(filePath, obj) {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(obj), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function sanitizeSlot(slot) {
  const s = String(slot || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,24}$/.test(s)) return null;
  return s;
}

function getSlotPath(slot) {
  return path.join(SAVES_DIR, `slot_${slot}.json`);
}

function listSaves() {
  const result = {};
  for (const slot of ['auto', '1', '2', '3']) {
    const filePath = getSlotPath(slot);
    if (fs.existsSync(filePath)) {
      try {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        result[slot] = {
          slot,
          savedAt: data.savedAt || null,
          summary: data.summary || null
        };
      } catch {
        result[slot] = null;
      }
    } else {
      result[slot] = null;
    }
  }
  return result;
}

function defaultProfile() {
  return {
    commanderName: 'จอมทัพผู้พิชิต',
    unlockedMissions: 1,
    completedMissions: [],
    bestDefenseWave: 0,
    stats: {
      wins: 0,
      losses: 0,
      unitsDestroyed: 0,
      buildingsDestroyed: 0,
      superweaponsFired: 0,
      totalPlaySeconds: 0
    },
    records: []
  };
}

function loadProfile() {
  if (!fs.existsSync(PROFILE_FILE)) return defaultProfile();
  try {
    return Object.assign(defaultProfile(), JSON.parse(fs.readFileSync(PROFILE_FILE, 'utf8')));
  } catch {
    return defaultProfile();
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'iron-dominion', uptime: process.uptime() });
    }

    if (pathname === '/api/profile') {
      if (req.method === 'GET') {
        return sendJson(res, 200, { ok: true, profile: loadProfile() });
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const body = await readJsonBody(req);
        const current = loadProfile();
        const merged = {
          ...current,
          commanderName: typeof body.commanderName === 'string' ? body.commanderName.slice(0, 32) : current.commanderName,
          unlockedMissions: Math.max(current.unlockedMissions, Number(body.unlockedMissions) || 1),
          completedMissions: Array.isArray(body.completedMissions)
            ? Array.from(new Set([...current.completedMissions, ...body.completedMissions]))
            : current.completedMissions,
          bestDefenseWave: Math.max(current.bestDefenseWave, Number(body.bestDefenseWave) || 0),
          stats: { ...current.stats, ...(body.stats || {}) },
          records: Array.isArray(body.records) ? body.records.slice(0, 20) : current.records,
          updatedAt: new Date().toISOString()
        };
        atomicWriteJson(PROFILE_FILE, merged);
        return sendJson(res, 200, { ok: true, profile: merged });
      }
    }

    if (pathname === '/api/saves' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, saves: listSaves() });
    }

    const slotMatch = pathname.match(/^\/api\/saves\/([^/]+)$/);
    if (slotMatch) {
      const slot = sanitizeSlot(slotMatch[1]);
      if (!slot) return sendJson(res, 400, { ok: false, error: 'Invalid slot id' });
      const filePath = getSlotPath(slot);

      if (req.method === 'GET') {
        if (!fs.existsSync(filePath)) {
          return sendJson(res, 404, { ok: false, error: 'Save slot not found' });
        }
        const raw = fs.readFileSync(filePath, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(raw);
      }

      if (req.method === 'PUT' || req.method === 'POST') {
        const payload = await readJsonBody(req);
        if (!payload || typeof payload !== 'object' || !payload.state) {
          return sendJson(res, 400, { ok: false, error: 'Missing save state' });
        }
        const record = {
          ok: true,
          slot,
          savedAt: new Date().toISOString(),
          summary: payload.summary || {},
          state: payload.state
        };
        atomicWriteJson(filePath, record);
        return sendJson(res, 200, { ok: true, slot, savedAt: record.savedAt, summary: record.summary });
      }

      if (req.method === 'DELETE') {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        return sendJson(res, 200, { ok: true, deleted: slot });
      }
    }

    // Static files
    let relPath = pathname === '/' ? '/index.html' : pathname;
    const resolved = path.normalize(path.join(PUBLIC_DIR, relPath));
    if (!resolved.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    let targetFile = resolved;
    if (fs.existsSync(targetFile) && fs.statSync(targetFile).isDirectory()) {
      targetFile = path.join(targetFile, 'index.html');
    }

    if (!fs.existsSync(targetFile)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }

    const ext = path.extname(targetFile).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const stat = fs.statSync(targetFile);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=60'
    });
    fs.createReadStream(targetFile).pipe(res);
  } catch (err) {
    if (err && err.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { ok: false, error: 'Payload too large' });
    }
    if (err && err.message === 'INVALID_JSON') {
      return sendJson(res, 400, { ok: false, error: 'Invalid JSON' });
    }
    console.error('[iron-dominion] request error:', err);
    sendJson(res, 500, { ok: false, error: 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[iron-dominion] listening on http://${HOST}:${PORT}`);
});
