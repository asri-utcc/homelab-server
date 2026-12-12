'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = parseInt(process.env.PORT || '8093', 10);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const SAVES_DIR = path.join(__dirname, 'data', 'saves');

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

function readJsonBody(req, limitBytes = 1024 * 1024) {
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
      } catch (err) {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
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
  for (const slot of ['0', '1', '2', '3']) {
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

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'valoria-rpg', uptime: process.uptime() });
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
        const tmpPath = `${filePath}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(record), 'utf8');
        fs.renameSync(tmpPath, filePath);
        return sendJson(res, 200, { ok: true, slot, savedAt: record.savedAt, summary: record.summary });
      }

      if (req.method === 'DELETE') {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        return sendJson(res, 200, { ok: true, deleted: slot });
      }
    }

    // Static file serving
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
    console.error('[valoria-rpg] request error:', err);
    sendJson(res, 500, { ok: false, error: 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[valoria-rpg] listening on http://${HOST}:${PORT}`);
});
