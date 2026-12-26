'use strict';

/**
 * Game Auto-Sleep & Auto-Wake Manager (Scale-to-Zero for Homelab Game Servers)
 *
 * - Monitors backend Node.js game servers (valoria-rpg, iron-dominion)
 * - Automatically stops PM2 process when idle (no active player & no Auto-Bot)
 *   for IDLE_TIMEOUT_MS (default 10 min) -> 0 MB RAM while sleeping
 * - Transparently wakes the PM2 process (<500 ms) on first incoming game request
 * - Serves `/api/health` with `{ ok: true, status: 'sleeping' }` WITHOUT waking
 */

const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const PM2_BIN = process.env.PM2_BIN || path.join(os.homedir(), '.local/pm2/node_modules/.bin/pm2');
const DEFAULT_IDLE_TIMEOUT_MS = parseInt(process.env.GAME_IDLE_SLEEP_MS || String(10 * 60 * 1000), 10);
const AUTOBOT_LEASE_MS = 3 * 60 * 1000; // Auto-Bot heartbeat expires if tab closed for >3 min
const CHECK_INTERVAL_MS = 60 * 1000;

const GAME_SERVICES = [
  {
    id: 'valoria-rpg',
    label: 'Valoria Online (2.5D Action RPG)',
    prefix: '/rpg',
    port: 8093,
    pm2Name: 'valoria-rpg',
    ecosystem: '/home/dev/projects/valoria-rpg/ecosystem.config.js',
    idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MS,
  },
  {
    id: 'iron-dominion',
    label: 'Iron Dominion 3D (6 Civs RTS)',
    prefix: '/war',
    port: 8092,
    pm2Name: 'iron-dominion',
    ecosystem: '/home/dev/projects/iron-dominion/ecosystem.config.js',
    idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MS,
  },
];

const states = new Map();
for (const svc of GAME_SERVICES) {
  states.set(svc.id, {
    ...svc,
    lastActivityAt: Date.now(),
    autoBotActive: false,
    autoBotUpdatedAt: 0,
    sleeping: false,
    wakePromise: null,
    sleepPromise: null,
    wakeCount: 0,
    sleepCount: 0,
    lastWakeAt: null,
    lastSleepAt: null,
  });
}

function runPm2(args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      PATH: `${process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'}:${path.dirname(PM2_BIN)}`,
    };
    execFile(PM2_BIN, args, { timeout: timeoutMs, env }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err ? (err.code || 1) : 0,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
      });
    });
  });
}

function probePort(port, timeoutMs = 350) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host: '127.0.0.1', port });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch (_) {}
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => finish(false));
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
  });
}

function sleepMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function ensureAwake(st) {
  if (await probePort(st.port, 300)) {
    st.sleeping = false;
    return true;
  }
  if (st.wakePromise) return st.wakePromise;

  st.wakePromise = (async () => {
    const t0 = Date.now();
    console.log(`[game-sleep] ☀️ Waking ${st.id} (port ${st.port})...`);
    let r = await runPm2(['start', st.pm2Name]);
    if (!r.ok && st.ecosystem) {
      r = await runPm2(['start', st.ecosystem]);
    }
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (await probePort(st.port, 250)) {
        st.sleeping = false;
        st.wakeCount += 1;
        st.lastWakeAt = Date.now();
        st.lastActivityAt = Date.now();
        console.log(`[game-sleep] ✅ ${st.id} awake in ${Date.now() - t0}ms`);
        return true;
      }
      await sleepMs(120);
    }
    console.error(`[game-sleep] ❌ Timed out waking ${st.id}: ${r.stderr || r.stdout}`);
    return false;
  })().finally(() => {
    st.wakePromise = null;
  });

  return st.wakePromise;
}

async function putToSleep(st, reason = 'idle') {
  if (st.sleepPromise) return st.sleepPromise;
  st.sleepPromise = (async () => {
    const alive = await probePort(st.port, 300);
    if (!alive) {
      st.sleeping = true;
      return { ok: true, alreadySleeping: true };
    }
    const r = await runPm2(['stop', st.pm2Name]);
    if (r.ok) {
      st.sleeping = true;
      st.sleepCount += 1;
      st.lastSleepAt = Date.now();
      st.autoBotActive = false;
      console.log(`[game-sleep] 💤 Auto-slept ${st.id} (${reason}) — RAM freed`);
      return { ok: true, slept: true };
    }
    console.error(`[game-sleep] Failed to sleep ${st.id}:`, r.stderr);
    return { ok: false, error: r.stderr || 'pm2 stop failed' };
  })().finally(() => {
    st.sleepPromise = null;
  });

  return st.sleepPromise;
}

function proxyHttp(req, res, port, upstreamPath) {
  return new Promise((resolve) => {
    const headers = { ...req.headers, host: `127.0.0.1:${port}` };
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: upstreamPath,
        method: req.method,
        headers,
        timeout: 30000,
      },
      (proxyRes) => {
        if (!res.headersSent) {
          res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        }
        proxyRes.pipe(res);
        proxyRes.on('end', resolve);
        proxyRes.on('error', resolve);
      }
    );

    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error('UPSTREAM_TIMEOUT'));
    });

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: `Game upstream unavailable: ${err.message}` }));
      } else {
        try { res.end(); } catch (_) {}
      }
      resolve();
    });

    req.pipe(proxyReq);
  });
}

function findServiceByPath(pathname) {
  for (const st of states.values()) {
    if (pathname === st.prefix || pathname.startsWith(st.prefix + '/')) {
      return st;
    }
  }
  return null;
}

async function getStatusList() {
  const now = Date.now();
  const out = [];
  for (const st of states.values()) {
    const alive = await probePort(st.port, 250);
    st.sleeping = !alive;
    const botFresh = st.autoBotActive && (now - st.autoBotUpdatedAt < AUTOBOT_LEASE_MS);
    if (!botFresh) st.autoBotActive = false;
    out.push({
      id: st.id,
      label: st.label,
      prefix: st.prefix,
      port: st.port,
      status: alive ? 'awake' : 'sleeping',
      sleeping: !alive,
      autoBotActive: botFresh,
      idleSec: Math.max(0, Math.round((now - st.lastActivityAt) / 1000)),
      idleTimeoutSec: Math.round(st.idleTimeoutMs / 1000),
      wakeCount: st.wakeCount,
      sleepCount: st.sleepCount,
      lastWakeAt: st.lastWakeAt ? new Date(st.lastWakeAt).toISOString() : null,
      lastSleepAt: st.lastSleepAt ? new Date(st.lastSleepAt).toISOString() : null,
    });
  }
  return out;
}

async function handleRequest(req, res, url, { sendJson, readJsonBody }) {
  const p = url.pathname;

  // Management APIs
  if (req.method === 'GET' && p === '/api/games/sleep-status') {
    const services = await getStatusList();
    sendJson(res, 200, { ok: true, services, idleTimeoutSec: Math.round(DEFAULT_IDLE_TIMEOUT_MS / 1000) });
    return true;
  }

  const ctrlMatch = p.match(/^\/api\/games\/([a-z0-9-]+)\/(sleep|wake)$/);
  if (req.method === 'POST' && ctrlMatch) {
    const [, id, action] = ctrlMatch;
    const st = states.get(id);
    if (!st) {
      sendJson(res, 404, { ok: false, error: 'Unknown game service' });
      return true;
    }
    if (action === 'wake') {
      st.lastActivityAt = Date.now();
      const ok = await ensureAwake(st);
      sendJson(res, ok ? 200 : 503, { ok, id, status: ok ? 'awake' : 'error' });
      return true;
    }
    if (action === 'sleep') {
      let body = {};
      try { body = await readJsonBody(req, 16 * 1024); } catch (_) {}
      const botFresh = st.autoBotActive && (Date.now() - st.autoBotUpdatedAt < AUTOBOT_LEASE_MS);
      if (botFresh && !body.force) {
        sendJson(res, 409, { ok: false, error: 'Auto-Bot is currently active (pass force: true to override)' });
        return true;
      }
      const r = await putToSleep(st, 'manual');
      sendJson(res, r.ok ? 200 : 500, { ...r, id, status: r.ok ? 'sleeping' : 'error' });
      return true;
    }
  }

  // Game Reverse Proxy + Auto-Wake
  const st = findServiceByPath(p);
  if (!st) return false;

  if (p === st.prefix) {
    res.writeHead(302, { Location: `${st.prefix}/${url.search || ''}` });
    res.end();
    return true;
  }

  const stripped = p.slice(st.prefix.length) || '/';

  // 1) Passive health check — never wakes a sleeping game
  if (stripped === '/api/health' && req.method === 'GET') {
    const alive = await probePort(st.port, 250);
    st.sleeping = !alive;
    if (!alive) {
      sendJson(res, 200, {
        ok: true,
        service: st.id,
        status: 'sleeping',
        sleeping: true,
        autoWake: true,
        idleSec: Math.max(0, Math.round((Date.now() - st.lastActivityAt) / 1000)),
      });
      return true;
    }
    await proxyHttp(req, res, st.port, stripped + (url.search || ''));
    return true;
  }

  // 2) Client heartbeat — refreshes idle timer & Auto-Bot lease
  if (stripped === '/api/heartbeat') {
    let body = {};
    if (req.method === 'POST') {
      try { body = await readJsonBody(req, 16 * 1024); } catch (_) {}
    }
    const autoBot = Boolean(body.autoBot || url.searchParams.get('autoBot') === '1');
    const sleepingClient = Boolean(body.sleeping || url.searchParams.get('sleeping') === '1');
    const now = Date.now();
    if (!sleepingClient) {
      st.lastActivityAt = now;
    }
    st.autoBotActive = autoBot;
    if (autoBot) st.autoBotUpdatedAt = now;
    sendJson(res, 200, {
      ok: true,
      service: st.id,
      sleeping: st.sleeping,
      autoBotActive: st.autoBotActive,
    });
    return true;
  }

  // 3) Regular game traffic — mark active, wake on demand, and proxy
  st.lastActivityAt = Date.now();
  const awake = await ensureAwake(st);
  if (!awake) {
    sendJson(res, 503, { ok: false, error: `Failed to wake ${st.id}` });
    return true;
  }

  await proxyHttp(req, res, st.port, stripped + (url.search || ''));
  return true;
}

let watcherTimer = null;

function startWatcher() {
  if (watcherTimer) return;
  watcherTimer = setInterval(async () => {
    const now = Date.now();
    for (const st of states.values()) {
      try {
        if (st.autoBotActive && (now - st.autoBotUpdatedAt >= AUTOBOT_LEASE_MS)) {
          st.autoBotActive = false;
        }
        if (st.autoBotActive) continue;
        const idleMs = now - st.lastActivityAt;
        if (idleMs < st.idleTimeoutMs) continue;
        const alive = await probePort(st.port, 300);
        if (alive) {
          await putToSleep(st, `idle ${Math.round(idleMs / 60000)}m`);
        } else {
          st.sleeping = true;
        }
      } catch (err) {
        console.error(`[game-sleep] watcher error for ${st.id}:`, err.message);
      }
    }
  }, CHECK_INTERVAL_MS);
  if (typeof watcherTimer.unref === 'function') watcherTimer.unref();
}

module.exports = {
  SLEEP_MANAGED_PM2: GAME_SERVICES.map((g) => g.pm2Name),
  handleRequest,
  startWatcher,
  getStatusList,
  ensureAwake,
  putToSleep,
};
