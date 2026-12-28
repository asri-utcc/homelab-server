#!/usr/bin/env node
/**
 * lab-dashboard — แดชบอร์ดควบคุม home-lab แบบรวมศูนย์
 * ---------------------------------------------------------------
 * รวมข้อมูลจากทุกบริการมาไว้ในหน้าเดียว (ไม่ต้องกดลิ้งค์ไป login ทีละเว็บ)
 *
 *   Host    : /proc, /sys  (CPU, RAM, disk, temp, net, load, uptime)
 *   Docker  : Docker API ผ่าน unix socket + `docker stats --no-stream`
 *   PM2     : `pm2 jlist`
 *   Kuma    : อ่าน kuma.db (SQLite) ผ่าน `docker exec`
 *   MongoDB : `mongosh` ผ่าน `docker exec` (ใช้ env ของคอนเทนเนอร์)
 *   Health  : HTTP/TCP probe ทุก service
 *
 * ควบคุมได้: start / stop / restart ของ container และ process ของ PM2
 *   (จำกัดเฉพาะรายการใน allowlist)
 *
 * ไม่มี npm dependency — ใช้ Node built-in ทั้งหมด
 */
'use strict';

const http = require('http');
const https = require('https');
const net = require('net');
const fs = require('fs');
const fsp = require('fs/promises');
const cronManager = require('./cron-manager');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { URL } = require('url');
const crypto = require('crypto');
const wgManager = require('./wireguard-manager');
const geminiManager = require('./gemini-manager');
const personaManager = require('./persona-manager');
const audit = require('./audit-logger');
const aiRouter = require('./ai-router');
const { createVoiceCallManager } = require('./voice-call-manager');
const modelRegistry = require('./model-registry');
const bgRemoveManager = require('./bg-remove-manager');
const assetVaultManager = require('./asset-vault-manager');
const videoStudioManager = require('./video-studio-manager');
const videoFactoryManager = require('./video-factory-manager');
const flowFactoryManager = require('./flow-factory-manager');
const socialPublishManager = require('./social-publish-manager');
const agentHubManager = require('./agent-hub-manager');
const doctorManager = require('./doctor-manager');
const googleKeepManager = require('./google-keep-manager');
const skillsManager = require('./skills-manager');
const colabVideoManager = require('./colab-video-manager');
const novelStudioManager = require('./novel-studio-manager');
const gameSleepManager = require('./game-sleep-manager');
const pushManager = require('./push-manager');
const personalDb = require('./personal-db-manager');
const { createPhoneBridgeManager } = require('./phone-bridge-manager');
const phoneBridge = createPhoneBridgeManager({ pushManager, personalDb });
const { createPersonalMapManager } = require('./personal-map-manager');
const { createMobileContextManager } = require('./mobile-context-manager');
const mobileContext = createMobileContextManager({
    listPlaces: () => personalDb.listSavedPlaces(),
    getPersona: () => personaManager.getActivePersona(),
    hasLeftPlaceSince: (place, sinceTs, untilTs) => {
        try {
            const d = personalDb.ensureDb();
            const rows = d.prepare(`SELECT lat, lng, accuracy_m FROM phone_telemetry
                WHERE lat IS NOT NULL AND lng IS NOT NULL AND ts > ? AND ts < ?
                AND (accuracy_m IS NULL OR accuracy_m <= 80)
                ORDER BY ts ASC LIMIT 600`).all(sinceTs, untilTs);
            const leaveM = Math.max(150, Number(place.radius_m) || 150) + 120;
            return rows.some((r) => personalDb.haversineMeters(place.lat, place.lng, r.lat, r.lng) >= leaveM);
        } catch (_) {
            return false;
        }
    },
});
const pdfStudio = require('./pdf-studio-manager');
const tailscaleCleanup = require('./tailscale-cleanup');
// Personal Map OS: hazards/places/trips/route-scan + live speed-camera alerts (calls via voiceCall lazily)
let voiceCall = null;
let healthAiCoach = null;
const personalMap = createPersonalMapManager({ pushManager, getVoiceCall: () => voiceCall, mobileContext });
const { createWeightCoachManager } = require('./weight-coach-manager');
const { createHealthAiCoach } = require('./health-ai-coach');
const weightCoach = createWeightCoachManager({ pushManager, phoneBridge, getHealthCoach: () => healthAiCoach });
healthAiCoach = createHealthAiCoach({ pushManager, phoneBridge, weightCoach, getVoiceCall: () => voiceCall, personalMap });
voiceCall = createVoiceCallManager({ geminiManager, pushManager, personalDb, phoneBridge, agentHubManager, personalMap, weightCoach, healthAiCoach, autoModelId: aiRouter.AUTO_MODEL_ID });
const { createOverviewManager } = require('./overview-manager');
const {
    createDashboardHubManager,
    checkFamilyPassword,
    isFamilyAllowedRequest,
    resolveRole,
    upsertEnvText,
    validateFamilyPin,
    generateFamilyPin,
} = require('./dashboard-hub-manager');
let browserVisionBridge = null;
try {
    browserVisionBridge = require('./browser-vision-bridge');
} catch (err) {
    console.error('[lab-dashboard] browser-vision-bridge unavailable:', err.message);
}

// ── config ────────────────────────────────────────────────────────────────────
const PORT = parseInt(process.env.DASHBOARD_PORT || '8090', 10);
const HOST = process.env.DASHBOARD_HOST || '0.0.0.0';
const LAB_DIR = process.env.LAB_DIR || path.join(os.homedir(), 'projects', 'lab-stack');
const ENV_FILE = path.join(LAB_DIR, '.env');
const PM2_BIN = process.env.PM2_BIN || path.join(os.homedir(), '.local/pm2/node_modules/.bin/pm2');
const DOCKER_SOCK = process.env.DOCKER_SOCK || '/var/run/docker.sock';
const PUBLIC_DIR = path.join(__dirname, 'public');
const TAIL_HOST = process.env.TAIL_HOST || 'homelab.tail285279.ts.net';
const ALLOWED_CONTAINERS = (process.env.ALLOWED_CONTAINERS || 'lab-').split(',').filter(Boolean);
const ALLOWED_PM2 = (process.env.ALLOWED_PM2 || 'pm2-ui,onepercentbot,lab-dashboard').split(',').filter(Boolean);

// ── helpers ───────────────────────────────────────────────────────────────────
const log = (...a) => console.log(new Date().toISOString(), ...a);

function execAsync(cmd, args = [], opts = {}) {
    return new Promise((resolve) => {
        execFile(cmd, args, { timeout: opts.timeout || 15000, maxBuffer: 8 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
            resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), err });
        });
    });
}

async function sh(cmd, args, opts) {
    const r = await execAsync(cmd, args, opts);
    if (r.code !== 0) throw new Error(`${cmd} ${args.join(' ')} → ${r.stderr.trim() || r.code}`);
    return r.stdout;
}

const cache = new Map();
const inflight = new Map();                     // รวม request ที่มาพร้อมกันให้รันคำสั่งครั้งเดียว
function cached(key, ttlMs, producer, opts = {}) {
    const hit = cache.get(key);
    const now = Date.now();
    if (hit && now - hit.at < ttlMs) return Promise.resolve(hit.value);
    const allowSwr = opts.swr !== false;
    const staleMaxMs = Number(opts.staleMaxMs) || Math.max(ttlMs * 8, 10 * 60 * 1000);
    if (!inflight.has(key)) {
        inflight.set(key, refreshCached(key, ttlMs, producer, hit).finally(() => inflight.delete(key)));
    }
    // Stale-While-Revalidate: return warm snapshot immediately (<1ms) while refreshing in background
    if (allowSwr && hit && now - hit.at < staleMaxMs) {
        return Promise.resolve(hit.value);
    }
    return inflight.get(key);
}
function peekCached(key, fallback = {}) {
    const hit = cache.get(key);
    return hit ? hit.value : fallback;
}
async function refreshCached(key, ttlMs, producer, hit) {
    const now = Date.now();
    try {
        const value = await producer();
        cache.set(key, { at: now, value });
        return value;
    } catch (e) {
        if (hit) {
            cache.set(key, { at: now - Math.floor(ttlMs / 2), value: hit.value });
            return hit.value;              // ใช้ค่าเก่าแทนถ้าดึงใหม่ไม่ได้
        }
        cache.set(key, { at: now - ttlMs / 2, value: { error: String(e.message || e) } });
        return { error: String(e.message || e) };
    }
}

// ── Docker API (unix socket) ─────────────────────────────────────────────────
function dockerReq(method, apiPath, body) {
    return new Promise((resolve, reject) => {
        const payload = body === undefined ? null : JSON.stringify(body);
        const req = http.request({
            socketPath: DOCKER_SOCK,
            path: apiPath,
            method,
            headers: Object.assign(
                { 'Content-Type': 'application/json' },
                payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}
            ),
            timeout: 10000,
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString();
                let data = text;
                try { data = text ? JSON.parse(text) : null; } catch (_) { /* keep text */ }
                resolve({ status: res.statusCode, data });
            });
        });
        req.on('timeout', () => req.destroy(new Error('docker timeout')));
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

// ── host metrics ─────────────────────────────────────────────────────────────
let lastCpu = null;

function readCpuTimes() {
    const text = fs.readFileSync('/proc/stat', 'utf8');
    const cores = [];
    let total = null;
    for (const line of text.split('\n')) {
        if (!line.startsWith('cpu')) continue;
        const parts = line.trim().split(/\s+/);
        const label = parts[0];
        const nums = parts.slice(1).map(Number);
        const t = nums.reduce((a, b) => a + b, 0);
        const idle = (nums[3] || 0) + (nums[4] || 0);   // idle + iowait
        if (label === 'cpu') total = { t, idle };
        else cores.push({ t, idle });
    }
    return { total, cores };
}

function cpuUsage(prev, cur) {
    if (!prev || !cur) return null;
    const dt = cur.t - prev.t;
    const di = cur.idle - prev.idle;
    if (dt <= 0) return null;
    return Math.max(0, Math.min(100, ((dt - di) / dt) * 100));
}

async function hostMetrics() {
    const { total, cores } = readCpuTimes();
    const cpuPct = cpuUsage(lastCpu && lastCpu.total, total);
    const corePct = cores.map((c, i) => cpuUsage(lastCpu && lastCpu.cores[i], c));
    lastCpu = { total, cores, at: Date.now() };

    const meminfo = Object.fromEntries(
        fs.readFileSync('/proc/meminfo', 'utf8')
            .split('\n').filter(Boolean)
            .map((l) => { const [k, v] = l.split(':'); return [k.trim(), parseInt(v, 10) * 1024]; })
    );
    const memTotal = meminfo.MemTotal || 0;
    const memAvail = meminfo.MemAvailable || meminfo.MemFree || 0;
    const memUsed = memTotal - memAvail;

    const mountDevs = {};
    try {
        for (const line of fs.readFileSync('/proc/mounts', 'utf8').split('\n')) {
            const [dev, mnt] = line.trim().split(/\s+/);
            if (dev && mnt && dev.startsWith('/dev/')) mountDevs[mnt] = dev.replace(/^\/dev\//, '');
        }
    } catch (_) { /* ignore */ }

    const diskIo = {};
    try {
        for (const line of fs.readFileSync('/proc/diskstats', 'utf8').split('\n')) {
            const p = line.trim().split(/\s+/);
            if (p.length >= 10) {
                diskIo[p[2]] = {
                    readBytes: (Number(p[5]) || 0) * 512,
                    writeBytes: (Number(p[9]) || 0) * 512,
                };
            }
        }
    } catch (_) { /* ignore */ }

    const disks = ['/', '/var', '/home'].map((mount, idx) => {
        try {
            const st = fs.statfsSync(mount);
            const size = st.blocks * st.bsize;
            const avail = st.bavail * st.bsize;
            const used = size - st.bfree * st.bsize;
            const device = mountDevs[mount] || `disk${idx + 1}`;
            const io = diskIo[device] || { readBytes: 0, writeBytes: 0 };
            return {
                mount, device, size, used, avail,
                usedPct: size ? +(used / size * 100).toFixed(1) : 0,
                fstype: st.type === 61267 ? 'ext4' : String(st.type),
                readBytes: io.readBytes,
                writeBytes: io.writeBytes,
            };
        } catch (e) { return { mount, error: String(e.message) }; }
    });

    const temps = [];
    try {
        for (const hw of fs.readdirSync('/sys/class/hwmon')) {
            const base = `/sys/class/hwmon/${hw}`;
            const chip = (() => { try { return fs.readFileSync(`${base}/name`, 'utf8').trim(); } catch (_) { return hw; } })();
            for (const f of fs.readdirSync(base)) {
                if (!/^temp\d+_input$/.test(f)) continue;
                const labelFile = `${base}/${f.replace('_input', '_label')}`;
                let label = `${chip} ${f.match(/\d+/)[0]}`;
                try { label = fs.readFileSync(labelFile, 'utf8').trim(); } catch (_) { /* default */ }
                const raw = parseInt(fs.readFileSync(`${base}/${f}`, 'utf8'), 10);
                if (Number.isFinite(raw)) temps.push({ label, celsius: +(raw / 1000).toFixed(1) });
            }
        }
    } catch (_) { /* no hwmon */ }
    try {
        for (const zone of fs.readdirSync('/sys/class/thermal')) {
            if (!zone.startsWith('thermal_zone')) continue;
            const p = `/sys/class/thermal/${zone}/temp`;
            if (!fs.existsSync(p)) continue;
            const raw = parseInt(fs.readFileSync(p, 'utf8'), 10);
            if (Number.isFinite(raw) && raw > 1000) {
                let type = zone;
                try { type = fs.readFileSync(`/sys/class/thermal/${zone}/type`, 'utf8').trim(); } catch (_) { /* default */ }
                temps.push({ label: type, celsius: +(raw / 1000).toFixed(1) });
            }
        }
    } catch (_) { /* no thermal */ }

    const net = { rx: 0, tx: 0, iface: {} };
    try {
        const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2);
        for (const line of lines) {
            const m = line.match(/^\s*([^:]+):\s*(.*)$/);
            if (!m) continue;
            const iface = m[1].trim();
            if (iface === 'lo') continue;
            const nums = m[2].trim().split(/\s+/).map(Number);
            net.iface[iface] = { rx: nums[0] || 0, tx: nums[8] || 0 };
            net.rx += nums[0] || 0;
            net.tx += nums[8] || 0;
        }
    } catch (_) { /* no net */ }

    const load = fs.readFileSync('/proc/loadavg', 'utf8').split(/\s+/).map(Number);
    const upSec = parseFloat(fs.readFileSync('/proc/uptime', 'utf8').split(/\s+/)[0]);
    const failed = (await execAsync('systemctl', ['--failed', '--no-legend', '--plain'])).stdout
        .split('\n').map((l) => l.trim()).filter(Boolean);

    return {
        hostname: os.hostname(),
        kernel: os.release(),
        platform: `${os.type()} ${os.release()}`,
        uptimeSec: Math.round(upSec),
        load: [load[0], load[1], load[2]],
        cpu: { pct: cpuPct === null ? 0 : +cpuPct.toFixed(1), cores: corePct.map((c) => (c === null ? 0 : +c.toFixed(1))), count: cores.length || os.cpus().length },
        mem: { total: memTotal, used: memUsed, avail: memAvail, pct: memTotal ? +(memUsed / memTotal * 100).toFixed(1) : 0 },
        disks,
        temps,
        net,
        failedUnits: failed,
    };
}

// ── docker ───────────────────────────────────────────────────────────────────
async function dockerContainers() {
    const list = await dockerReq('GET', '/containers/json?all=1');
    const items = Array.isArray(list.data) ? list.data : [];
    const statsRaw = await sh('docker', ['stats', '--no-stream', '--format', '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}']);
    const stats = {};
    for (const line of statsRaw.split('\n')) {
        const [name, cpu, mem, memPct] = line.split('|');
        if (!name) continue;
        stats[name] = {
            cpu: parseFloat(String(cpu || '0').replace('%', '')) || 0,
            mem: String(mem || '').trim(),
            memPct: parseFloat(String(memPct || '0').replace('%', '')) || 0,
        };
    }
    return items.map((c) => {
        const name = (c.Names && c.Names[0] || '').replace(/^\//, '');
        const st = stats[name] || {};
        return {
            id: c.Id.slice(0, 12),
            name,
            image: c.Image,
            state: c.State || 'unknown',
            status: c.Status || '',
            created: c.Created ? Math.round((Date.now() - c.Created * 1000) / 1000) : null,
            ports: (c.Ports || []).filter((p) => p.PublicPort).map((p) => `${p.IP || ''}:${p.PublicPort}→${p.PrivatePort}/${p.Type}`),
            cpu: st.cpu || 0,
            mem: st.mem || '',
            memPct: st.memPct || 0,
        };
    });
}

async function dockerAction(name, action) {
    if (!ALLOWED_CONTAINERS.some((p) => name.startsWith(p))) throw new Error('Container not in allowlist');
    if (!['start', 'stop', 'restart'].includes(action)) throw new Error('Unsupported action');
    const list = await dockerReq('GET', '/containers/json?all=1');
    const found = (list.data || []).find((c) => (c.Names || []).some((n) => n.replace(/^\//, '') === name));
    if (!found) throw new Error('Container not found');
    const r = await dockerReq('POST', `/containers/${found.Id}/${action}`, {});
    if (r.status >= 400) throw new Error(`docker ${action} → ${r.status} ${JSON.stringify(r.data)}`);
    return { ok: true, name, action };
}

// ── pm2 ──────────────────────────────────────────────────────────────────────
async function pm2Processes() {
    const raw = await sh(PM2_BIN, ['jlist'], { timeout: 20000 });
    const list = JSON.parse(raw || '[]');
    return list.map((p) => ({
        name: p.name,
        pid: p.pid,
        status: p.pm2_env.status,
        uptimeSec: p.pm2_env.pm_uptime ? Math.round((Date.now() - p.pm2_env.pm_uptime) / 1000) : null,
        cpu: p.monit ? p.monit.cpu : 0,
        mem: p.monit ? p.monit.memory : 0,
        restarts: p.pm2_env.restart_time,
        script: p.pm2_env.pm_exec_path,
        // เกมที่ scale-to-zero: stopped = หลับตามปกติ (ตื่นเองเมื่อมีคนเข้า) ไม่ใช่ปัญหา
        sleeping: p.pm2_env.status === 'stopped' && gameSleepManager.SLEEP_MANAGED_PM2.includes(p.name),
    }));
}

async function pm2Action(name, action) {
    if (!ALLOWED_PM2.includes(name)) throw new Error('Process not in allowlist');
    if (!['start', 'stop', 'restart', 'restart ecosystem'].includes(action)) throw new Error('Unsupported action');
    const args = action === 'restart ecosystem' ? ['restart', 'ecosystem.config.js', '--update-env'] : [action, name];
    const r = await execAsync(PM2_BIN, args, { cwd: LAB_DIR, timeout: 30000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || `pm2 ${action} failed`);
    return { ok: true, name, action };
}

// ── uptime kuma (อ่าน SQLite ผ่านคอนเทนเนอร์) ────────────────────────────────
async function kumaMonitors() {
    const script = `
      const sqlite3 = require('/app/node_modules/@louislam/sqlite3');
      const db = new sqlite3.Database('/app/data/kuma.db', sqlite3.OPEN_READONLY);
      db.all("select id,name,type,url,hostname,port,docker_container,interval from monitor", (e, mons) => {
        if (e) { console.log(JSON.stringify({error:String(e)})); db.close(); return; }
        db.all("select monitor_id,time,status,msg,ping from heartbeat order by time desc limit 400", (e2, hbs) => {
          if (e2) { console.log(JSON.stringify({error:String(e2)})); db.close(); return; }
          console.log(JSON.stringify({monitors:mons, heartbeats:hbs}));
          db.close();
        });
      });
    `;
    const out = await sh('docker', ['exec', 'lab-uptime-kuma', 'node', '-e', script], { timeout: 20000 });
    const data = JSON.parse(out.trim().split('\n').pop());
    if (data.error) throw new Error(data.error);
    const byMonitor = new Map();
    for (const hb of data.heartbeats || []) {
        if (!byMonitor.has(hb.monitor_id)) byMonitor.set(hb.monitor_id, []);
        byMonitor.get(hb.monitor_id).push(hb);
    }
    return (data.monitors || []).map((m) => {
        const list = byMonitor.get(m.id) || [];
        const up = list.filter((h) => h.status === 1).length;
        const pings = list.map((h) => h.ping).filter((p) => Number.isFinite(p) && p > 0);
        return {
            id: m.id,
            name: m.name,
            type: m.type,
            target: m.url || (m.docker_container ? `docker://${m.docker_container}` : '') || (m.hostname ? (m.port ? `${m.hostname}:${m.port}` : m.hostname) : ''),
            interval: m.interval,
            status: list.length ? (list[0].status === 1 ? 'up' : 'down') : 'unknown',
            uptime: list.length ? +((up / list.length) * 100).toFixed(1) : null,
            avgPing: pings.length ? Math.round(pings.reduce((a, b) => a + b, 0) / pings.length) : null,
            lastCheck: list.length ? (list[0].time ? (String(list[0].time).includes('T') ? String(list[0].time) : String(list[0].time).replace(' ', 'T') + 'Z') : null) : null,
            lastMsg: list.length ? (list[0].msg || '') : '',
        };
    });
}

// ── mongodb ──────────────────────────────────────────────────────────────────
async function mongoStats() {
    const script = `const s=db.stats();print(JSON.stringify({collections:db.getCollectionNames().length,objects:String(s.objects),dataSize:String(s.dataSize),storageSize:String(s.storageSize),indexSize:String(s.indexSize),names:db.getCollectionNames()}))`;
    const out = await sh('docker', ['exec', 'lab-mongodb', 'sh', '-c',
        `mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --quiet --eval '${script}'`],
        { timeout: 20000 });
    const line = out.trim().split('\n').pop();
    const d = JSON.parse(line);
    return {
        collections: d.collections,
        objects: Number(d.objects),
        dataSize: Number(d.dataSize),
        storageSize: Number(d.storageSize),
        indexSize: Number(d.indexSize),
        names: d.names || [],
    };
}

// ── service health probes ────────────────────────────────────────────────────
const SERVICE_TARGETS = [
    { id: 'caddy', name: 'Caddy (Reverse Proxy)', url: `https://${TAIL_HOST}/`, probe: { host: '127.0.0.1', port: 8080, path: '/', hostHeader: TAIL_HOST, ok: [200, 301, 302, 307, 308, 401] } },
    { id: 'cockpit', name: 'Cockpit & Terminal', url: `https://${TAIL_HOST}/os/`, probe: { host: '127.0.0.1', port: 9090, path: '/os/', tls: true, ok: [200, 302] } },
    { id: 'wireguard', name: 'WireGuard VPN UI', url: `https://${TAIL_HOST}:51821/`, probe: { host: '127.0.0.1', port: 51821, path: '/', ok: [200, 302] } },
    { id: 'emqx', name: 'EMQX Dashboard', url: `https://${TAIL_HOST}:18083/`, probe: { host: '127.0.0.1', port: 18083, path: '/', ok: [200, 302] } },
    { id: 'emqx-mqtt', name: 'EMQX MQTT Broker', url: `https://${TAIL_HOST}:18083/`, probe: { tcp: 1883, ok: [0] } },
    { id: 'portainer', name: 'Portainer', url: `https://${TAIL_HOST}/portainer/`, probe: { host: '127.0.0.1', port: 9000, path: '/api/system/status', ok: [200] } },
    { id: 'mongo-express', name: 'Mongo Express', url: `https://${TAIL_HOST}/mongo/`, probe: { host: '127.0.0.1', port: 8081, path: '/mongo/', ok: [200, 401, 302] } },
    { id: 'mongodb', name: 'MongoDB', url: 'mongodb://127.0.0.1:27017', probe: { tcp: 27017, ok: [0] } },
    { id: 'uptime-kuma', name: 'Uptime Kuma', url: `https://${TAIL_HOST}:3001/`, probe: { host: '127.0.0.1', port: 3001, path: '/', ok: [200, 302] } },
    { id: 'pm2-ui', name: 'PM2 Web UI', url: `https://${TAIL_HOST}:8082/`, probe: { host: '172.17.0.1', port: 8082, path: '/', ok: [200, 302] } },
    { id: 'filebrowser', name: 'File Browser (Web)', url: `https://${TAIL_HOST}/files/`, probe: { host: '127.0.0.1', port: 8088, path: '/files/', ok: [200, 301, 302] } },
    { id: 'obsidian', name: 'Obsidian (Second Brain)', url: `https://${TAIL_HOST}/obsidian/`, probe: { host: '127.0.0.1', port: 3010, path: '/obsidian/', ok: [200, 301, 302] } },
    { id: 'samba', name: 'Samba SMB (Storage)', url: `\\\\192.168.1.123\\Homelab-Storage`, probe: { tcp: 445, ok: [0] } },
    { id: 'homeassistant', name: 'Home Assistant', url: `https://${TAIL_HOST}:8124/`, probe: { host: '127.0.0.1', port: 8123, path: '/', ok: [200, 301, 302, 405] } },
    { id: 'zigbee2mqtt', name: 'Zigbee2MQTT (Zigbee Hub)', url: `https://${TAIL_HOST}:8099/`, probe: { host: '127.0.0.1', port: 8099, path: '/', ok: [200, 301, 302] } },
    { id: 'onepercentbot', name: 'OnePercent Trading Bot', url: `https://${TAIL_HOST}/tradebot/`, probe: { host: '127.0.0.1', port: 6015, path: '/health', ok: [200, 301, 302] } },
];

function probe(target) {
    return new Promise((resolve) => {
        const started = Date.now();
        const done = (up, detail) => resolve({ up, detail, latencyMs: Date.now() - started });
        if (!target) return done(false, 'no target');
        try {
            if (target.tcp) {
                const sock = net.connect(target.tcp, target.host || '127.0.0.1');
                sock.setTimeout(3000);
                sock.on('connect', () => { sock.destroy(); done(true, 'open'); });
                sock.on('timeout', () => { sock.destroy(); done(false, 'timeout'); });
                sock.on('error', (e) => done(false, e.code || e.message));
                return;
            }
            const mod = target.tls ? https : http;
            const req = mod.request({
                host: target.host || '127.0.0.1', port: target.port, path: target.path,
                method: 'GET', timeout: 4000,
                rejectUnauthorized: false,
                headers: target.hostHeader ? { Host: target.hostHeader } : {},
            }, (res) => {
                res.resume();
                const ok = Array.isArray(target.ok) ? target.ok.includes(res.statusCode) : res.statusCode < 500;
                done(ok, `HTTP ${res.statusCode}`);
            });
            req.on('timeout', () => { req.destroy(); done(false, 'timeout'); });
            req.on('error', (e) => done(false, e.code || e.message));
            req.end();
        } catch (e) {
            done(false, String(e.message || e));
        }
    });
}

// ── tailscale serve & funnel manager ─────────────────────────────────────────
const PROTECTED_TS_PORTS = [443, 3001, 8082, 51821, 18083];
const FUNNEL_ALLOWED_PORTS = [443, 8443, 10000];

const KNOWN_LOCAL_PORTS = {
    22: { label: 'OpenSSH Server', system: true, category: 'system' },
    80: { label: 'Caddy HTTP Redirect', system: true, category: 'core' },
    443: { label: 'Caddy HTTPS Reverse Proxy', system: true, category: 'core' },
    1883: { label: 'EMQX — MQTT over TCP', system: false, category: 'emqx' },
    8883: { label: 'EMQX — MQTT over SSL/TLS', system: false, category: 'emqx' },
    8084: { label: 'EMQX — MQTT over WSS', system: false, category: 'emqx' },
    8085: { label: 'EMQX — MQTT over WebSocket (WS)', system: false, category: 'emqx' },
    18083: { label: 'EMQX Dashboard Web UI', system: true, category: 'emqx' },
    51820: { label: 'WireGuard VPN (UDP Tunnel)', system: false, category: 'wireguard' },
    51821: { label: 'WireGuard Web UI (wg-easy)', system: true, category: 'wireguard' },
    8080: { label: 'Caddy (Reverse Proxy / Dashboard)', system: true, category: 'core' },
    8083: { label: 'Caddy Auth Proxy (PM2 Web UI)', system: true, category: 'core' },
    8090: { label: 'lab-dashboard (Direct HTTP)', system: true, category: 'core' },
    8082: { label: 'pm2-ui (Direct Unauthenticated)', system: true, category: 'core' },
    3001: { label: 'Uptime Kuma', system: true, category: 'core' },
    9000: { label: 'Portainer (HTTP)', system: true, category: 'core' },
    8081: { label: 'Mongo Express', system: true, category: 'core' },
    9090: { label: 'Cockpit & Web Terminal (HTTPS)', system: true, category: 'core' },
    27017: { label: 'MongoDB Database', system: true, category: 'core' },
    41641: { label: 'Tailscale WireGuard Engine (UDP)', system: true, category: 'system' },
};

function normalizeTargetUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) throw new Error('Target is required');
    if (/^\d{1,5}$/.test(s)) {
        const p = parseInt(s, 10);
        if (p < 1 || p > 65535) throw new Error('Invalid port number');
        return `http://127.0.0.1:${p}`;
    }
    if (/^(127\.0\.0\.1|localhost|172\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+):\d{1,5}(\/.*)?$/.test(s)) {
        return `http://${s}`;
    }
    if (/^https?(\+insecure)?:\/\/(127\.0\.0\.1|localhost|172\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d{1,5})?(\/.*)?$/.test(s)) {
        return s;
    }
    throw new Error('Target must be a local port (e.g. 4000) or local URL (e.g. http://127.0.0.1:4000)');
}

async function probeProxyTarget(targetStr) {
    try {
        const clean = String(targetStr || '').replace(/^https\+insecure:\/\//, 'https://');
        const u = new URL(clean.startsWith('http') ? clean : `http://127.0.0.1:${clean}`);
        const port = parseInt(u.port || (u.protocol === 'https:' ? '443' : '80'), 10);
        return await probe({
            host: u.hostname || '127.0.0.1',
            port,
            path: u.pathname || '/',
            tls: u.protocol === 'https:',
            ok: [200, 201, 204, 301, 302, 303, 307, 308, 401, 403, 404],
        });
    } catch (e) {
        return { up: false, detail: String(e.message || e), latencyMs: 0 };
    }
}

async function discoverLocalPorts() {
    const res = await execAsync('ss', ['-tlnH']);
    const seen = new Map();
    for (const line of res.stdout.split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 4) continue;
        const local = parts[3];
        if (local.includes('%tailscale0')) continue;
        const m = local.match(/^(.*):(\d+)$/);
        if (!m) continue;
        let addr = m[1].replace(/^\[|\]$/g, '');
        const port = parseInt(m[2], 10);
        if (!port || port === 22 || port === 27017 || port === 80 || port === 443) continue;
        const connectHost = (addr === '0.0.0.0' || addr === '*' || addr === '::') ? '127.0.0.1' : addr;
        const key = `${connectHost}:${port}`;
        if (seen.has(key)) continue;
        const known = KNOWN_LOCAL_PORTS[port];
        const proto = port === 9090 ? 'https+insecure' : 'http';
        seen.set(key, {
            address: connectHost,
            port,
            targetUrl: `${proto}://${connectHost}:${port}`,
            label: known ? known.label : `Local App (${connectHost}:${port})`,
            system: Boolean(known && known.system),
        });
    }
    return Array.from(seen.values()).sort((a, b) => Number(a.system) - Number(b.system) || a.port - b.port);
}

async function tailscaleStatus() {
    const [stRes, serveRes, localPorts] = await Promise.all([
        execAsync('tailscale', ['status', '--json'], { timeout: 8000 }),
        execAsync('tailscale', ['serve', 'status', '--json'], { timeout: 8000 }),
        discoverLocalPorts(),
    ]);

    const st = stRes.code === 0 ? JSON.parse(stRes.stdout || '{}') : {};
    const srv = serveRes.code === 0 ? JSON.parse(serveRes.stdout || '{}') : {};

    const self = st.Self || {};
    const dnsName = String(self.DNSName || TAIL_HOST).replace(/\.$/, '');
    const caps = Array.isArray(self.Capabilities) ? self.Capabilities : [];
    const capMap = self.CapMap || {};
    const canFunnel = caps.includes('funnel') || ('funnel' in capMap);

    const web = srv.Web || {};
    const allowFunnel = srv.AllowFunnel || {};
    const routeItems = [];

    for (const [hostPort, cfg] of Object.entries(web)) {
        const portMatch = hostPort.match(/:(\d+)$/);
        const extPort = portMatch ? parseInt(portMatch[1], 10) : 443;
        const isFunnel = Boolean(allowFunnel[hostPort]);
        const isProtected = PROTECTED_TS_PORTS.includes(extPort);
        const canToggleFunnel = FUNNEL_ALLOWED_PORTS.includes(extPort);
        const handlers = (cfg && cfg.Handlers) || {};

        for (const [mountPath, h] of Object.entries(handlers)) {
            const target = h.Proxy || h.Path || h.Text || '';
            const targetPortMatch = String(target).match(/:(\d+)(\/|$)/);
            const targetPort = targetPortMatch ? parseInt(targetPortMatch[1], 10) : null;
            const known = targetPort && KNOWN_LOCAL_PORTS[targetPort];
            const health = await probeProxyTarget(target);
            const extBase = extPort === 443 ? `https://${dnsName}` : `https://${dnsName}:${extPort}`;
            const externalUrl = `${extBase}${mountPath === '/' ? '/' : mountPath}`;

            routeItems.push({
                id: `${extPort}:${mountPath}`,
                hostPort,
                port: extPort,
                path: mountPath,
                mode: isFunnel ? 'funnel' : 'serve',
                funnel: isFunnel,
                protected: isProtected,
                canToggleFunnel,
                externalUrl,
                target,
                targetPort,
                serviceLabel: known ? known.label : 'Custom Project / Service',
                targetUp: health.up,
                targetDetail: health.detail,
                latencyMs: health.latencyMs,
            });
        }
    }

    routeItems.sort((a, b) => Number(b.funnel) - Number(a.funnel) || a.port - b.port);

    const funnelCount = routeItems.filter((r) => r.funnel).length;
    const serveCount = routeItems.length - funnelCount;

    return {
        version: st.Version || '',
        backendState: st.BackendState || 'Unknown',
        online: Boolean(self.Online),
        dnsName,
        tailscaleIPs: self.TailscaleIPs || [],
        relay: self.Relay || '',
        canFunnel,
        funnelAllowedPorts: FUNNEL_ALLOWED_PORTS,
        protectedPorts: PROTECTED_TS_PORTS,
        totalRoutes: routeItems.length,
        funnelCount,
        serveCount,
        routes: routeItems,
        localPorts,
    };
}

async function tailscaleAction(body = {}) {
    const action = String(body.action || '');
    const unlockSystem = Boolean(body.unlockSystem);

    if (action === 'panic-off') {
        const serveRes = await execAsync('tailscale', ['serve', 'status', '--json'], { timeout: 8000 });
        const srv = serveRes.code === 0 ? JSON.parse(serveRes.stdout || '{}') : {};
        const allowFunnel = srv.AllowFunnel || {};
        const web = srv.Web || {};
        const turnedOff = [];

        for (const [hostPort, enabled] of Object.entries(allowFunnel)) {
            if (!enabled) continue;
            const m = hostPort.match(/:(\d+)$/);
            const port = m ? parseInt(m[1], 10) : 443;
            const handlers = (web[hostPort] && web[hostPort].Handlers) || {};
            await execAsync('tailscale', ['funnel', `--https=${port}`, 'off'], { timeout: 10000 });
            for (const [mountPath, h] of Object.entries(handlers)) {
                if (h.Proxy) {
                    const args = ['serve', '--bg', `--https=${port}`, '--yes'];
                    if (mountPath && mountPath !== '/') args.push(`--set-path=${mountPath}`);
                    args.push(h.Proxy);
                    await execAsync('tailscale', args, { timeout: 10000 });
                }
            }
            turnedOff.push(port);
        }
        cache.delete('tailscale');
        return { ok: true, action, turnedOff };
    }

    const port = parseInt(body.port, 10);
    if (!Number.isFinite(port) || port < 1 || port > 65535) {
        throw new Error('Invalid HTTPS port (must be 1–65535)');
    }
    if (PROTECTED_TS_PORTS.includes(port) && !unlockSystem) {
        throw new Error(`Port ${port} is protected by System Safety Lock. Unlock system ports first if you really want to modify it.`);
    }

    const mountPath = String(body.path || '/').trim() || '/';
    if (!mountPath.startsWith('/') || /\s/.test(mountPath)) {
        throw new Error('Mount path must start with "/" and contain no spaces');
    }

    if (action === 'remove') {
        await execAsync('tailscale', ['funnel', `--https=${port}`, 'off'], { timeout: 10000 });
        await execAsync('tailscale', ['serve', `--https=${port}`, 'off'], { timeout: 10000 });
        if (mountPath !== '/') {
            await execAsync('tailscale', ['serve', `--https=${port}`, `--set-path=${mountPath}`, 'off'], { timeout: 10000 });
        }
        cache.delete('tailscale');
        return { ok: true, action: 'remove', port, path: mountPath };
    }

    if (action === 'deploy' || action === 'set-mode') {
        const mode = body.mode === 'funnel' ? 'funnel' : 'serve';
        if (mode === 'funnel' && !FUNNEL_ALLOWED_PORTS.includes(port)) {
            throw new Error(`Tailscale Funnel only supports HTTPS ports ${FUNNEL_ALLOWED_PORTS.join(', ')}. Use 8443 or 10000 for public access, or choose Tailnet Only mode.`);
        }
        const target = normalizeTargetUrl(body.target);

        if (action === 'set-mode' && mode === 'serve') {
            await execAsync('tailscale', ['funnel', `--https=${port}`, 'off'], { timeout: 10000 });
        }

        const args = [mode, '--bg', `--https=${port}`, '--yes'];
        if (mountPath !== '/') args.push(`--set-path=${mountPath}`);
        args.push(target);

        const r = await execAsync('tailscale', args, { timeout: 15000 });
        if (r.code !== 0) {
            throw new Error(r.stderr.trim() || r.stdout.trim() || `tailscale ${mode} failed`);
        }
        cache.delete('tailscale');
        return { ok: true, action, mode, port, path: mountPath, target };
    }

    throw new Error(`Unsupported tailscale action: ${action}`);
}

async function readTailscaleCreds() {
    const merged = { ...(await readEnv()) };
    try {
        const localEnv = parseEnvText(await fsp.readFile(path.join(__dirname, '.env'), 'utf8')) || {};
        for (const [k, v] of Object.entries(localEnv)) if (!merged[k]) merged[k] = v;
    } catch (_) { /* ไม่มีไฟล์ .env ฝั่ง lab-dashboard */ }
    const pick = (k) => String(merged[k] || process.env[k] || '').trim();
    return {
        apiKey: pick('TAILSCALE_API_KEY'),
        clientId: pick('TAILSCALE_OAUTH_CLIENT_ID'),
        clientSecret: pick('TAILSCALE_OAUTH_CLIENT_SECRET'),
        autoCleanup: pick('TAILSCALE_AUTO_CLEANUP') || 'on',
    };
}

async function hasTailscaleCreds() {
    const c = await readTailscaleCreds();
    return Boolean(c.apiKey || (c.clientId && c.clientSecret));
}

// Bearer token for the Tailscale API: OAuth client (never expires) preferred,
// else a plain TAILSCALE_API_KEY. Empty string when nothing is configured.
async function getTailscaleApiKey() {
    return tailscaleCleanup.getBearerToken(await readTailscaleCreds());
}

const tailscaleAutoState = { lastRunAt: null, lastResult: null, lastError: null };

async function runTailscaleAutoCleanup({ reason = 'timer' } = {}) {
    const creds = await readTailscaleCreds();
    if (!/^(on|1|true|yes)$/i.test(creds.autoCleanup)) return { skipped: 'disabled' };
    if (!creds.apiKey && !(creds.clientId && creds.clientSecret)) return { skipped: 'no-credentials' };
    tailscaleAutoState.lastRunAt = new Date().toISOString();
    try {
        const token = await tailscaleCleanup.getBearerToken(creds);
        const groups = await fetchTailscaleDuplicateGroups();
        const plan = tailscaleCleanup.planAutoCleanup(groups);
        const deleted = plan.delete.length
            ? await tailscaleCleanup.deleteDevices(plan.delete.map((d) => d.id), { apiKey: token })
            : [];
        const okDeleted = new Set(deleted.filter((r) => r.ok).map((r) => r.id));
        const renamed = [];
        for (const r of plan.rename) {
            // Only reclaim the original name once every stale copy in that group is gone.
            const blockers = plan.delete.filter((d) => d.name.toLowerCase() === r.to && !okDeleted.has(d.id));
            if (blockers.length) continue;
            try {
                renamed.push({ ...r, ...(await tailscaleCleanup.renameDevice(r.id, r.to, { apiKey: token })) });
            } catch (err) {
                renamed.push({ ...r, ok: false, error: err.message });
            }
        }
        if (deleted.length || renamed.length) cache.delete('tailscale');
        const result = { reason, deleted, renamed, plan };
        tailscaleAutoState.lastResult = result;
        tailscaleAutoState.lastError = null;
        const nDel = okDeleted.size;
        const nRen = renamed.filter((r) => r.ok).length;
        if (nDel || nRen) {
            const names = plan.delete.filter((d) => okDeleted.has(d.id)).map((d) => d.name);
            const ren = renamed.filter((r) => r.ok).map((r) => `${r.from} → ${r.to}`);
            log(`[tailscale-auto] deleted ${nDel} (${names.join(', ')}), renamed ${nRen} (${ren.join(', ')})`);
            const msg = `🧹 <b>Tailscale เก็บกวาดอัตโนมัติ</b>\n`
                + (nDel ? `ลบเครื่องซ้ำที่ออฟไลน์: ${names.join(', ')}\n` : '')
                + (nRen ? `คืนชื่อเดิม: ${ren.join(', ')}` : '');
            execFile('/usr/bin/python3', ['/home/dev/projects/notify-telegram.py', msg], { timeout: 15000 }, () => {});
        }
        const failed = deleted.filter((r) => !r.ok).concat(renamed.filter((r) => !r.ok));
        if (failed.length) log(`[tailscale-auto] failures: ${failed.map((f) => `${f.id}: ${f.error || f.status}`).join('; ')}`);
        return result;
    } catch (err) {
        tailscaleAutoState.lastError = err.message;
        log(`[tailscale-auto] error: ${err.message}`);
        return { error: err.message };
    }
}

setTimeout(() => { runTailscaleAutoCleanup({ reason: 'startup' }).catch(() => {}); }, 2 * 60 * 1000).unref();
setInterval(() => { runTailscaleAutoCleanup().catch(() => {}); }, 10 * 60 * 1000).unref();

async function fetchTailscaleDuplicateGroups() {
    const stRes = await execAsync('tailscale', ['status', '--json'], { timeout: 8000 });
    if (stRes.code !== 0) {
        throw new Error(stRes.stderr.trim() || stRes.stdout.trim() || 'tailscale status failed');
    }
    const statusJson = JSON.parse(stRes.stdout || '{}');
    return tailscaleCleanup.findDuplicateDevices(statusJson);
}

// ── WireGuard & EMQX telemetry ──────────────────────────────────────────────
async function wireguardStats() {
    const [dumpRes, cfgRes] = await Promise.all([
        execAsync('docker', ['exec', 'lab-wireguard', 'wg', 'show', 'all', 'dump'], { timeout: 6000 }),
        execAsync('docker', ['exec', 'lab-wireguard', 'cat', '/etc/wireguard/wg0.json'], { timeout: 5000 }),
    ]);
    let clientMeta = {};
    if (cfgRes.code === 0 && cfgRes.stdout.trim()) {
        try {
            const parsed = JSON.parse(cfgRes.stdout);
            const clients = parsed.clients || {};
            for (const c of Object.values(clients)) {
                if (c && c.publicKey) clientMeta[c.publicKey] = c;
            }
        } catch (_) { /* ignore */ }
    }

    if (dumpRes.code !== 0) {
        return {
            up: false,
            interface: 'wg0',
            listenPort: 51820,
            subnet: '10.10.10.0/24',
            uiUrl: `https://${TAIL_HOST}:51821/`,
            lanEndpoint: '192.168.1.123:51820',
            tailscaleEndpoint: '100.93.214.79:51820',
            peers: [],
            totalPeers: Object.keys(clientMeta).length,
            activePeers: 0,
            rxBytes: 0,
            txBytes: 0,
        };
    }

    let pubKey = '';
    let listenPort = 51820;
    const peers = [];
    let totalRx = 0;
    let totalTx = 0;
    const nowSec = Math.floor(Date.now() / 1000);

    for (const line of dumpRes.stdout.trim().split('\n')) {
        if (!line.trim()) continue;
        const parts = line.split('\t');
        if (parts.length === 5) {
            pubKey = parts[2] || '';
            listenPort = parseInt(parts[3], 10) || 51820;
        } else if (parts.length >= 9) {
            const pKey = parts[1];
            const endpoint = parts[3] === '(none)' ? '' : parts[3];
            const allowedIps = parts[4];
            const latestHandshake = parseInt(parts[5], 10) || 0;
            const rx = parseInt(parts[6], 10) || 0;
            const tx = parseInt(parts[7], 10) || 0;
            totalRx += rx;
            totalTx += tx;
            const ageSec = latestHandshake > 0 ? Math.max(0, nowSec - latestHandshake) : null;
            const meta = clientMeta[pKey] || {};
            peers.push({
                name: meta.name || `Peer ${pKey.slice(0, 6)}`,
                publicKey: pKey,
                address: meta.address || allowedIps,
                allowedIps,
                endpoint,
                latestHandshake,
                handshakeAgeSec: ageSec,
                online: ageSec !== null && ageSec <= 180,
                rxBytes: rx,
                txBytes: tx,
            });
        }
    }

    let clientsData = { clients: [], policies: {}, presets: wgManager.PRESETS };
    try {
        const env = await readEnv();
        clientsData = await wgManager.listClientsWithPolicies(env.DASH_AUTH_PASS || '');
    } catch (_) { /* ignore */ }

    return {
        up: true,
        interface: 'wg0',
        publicKey: pubKey,
        listenPort,
        subnet: '10.10.10.0/24',
        uiUrl: `https://${TAIL_HOST}:51821/`,
        lanEndpoint: `192.168.1.123:${listenPort}`,
        ddnsEndpoint: `asri-minipc.thaiddns.com:${listenPort}`,
        tailscaleEndpoint: `100.93.214.79:${listenPort}`,
        peers,
        clients: clientsData.clients || [],
        policies: clientsData.policies || {},
        presets: clientsData.presets || wgManager.PRESETS,
        totalPeers: Math.max(peers.length, Object.keys(clientMeta).length, (clientsData.clients || []).length),
        activePeers: (clientsData.clients || []).filter((p) => p.online).length,
        rxBytes: totalRx,
        txBytes: totalTx,
    };
}

async function emqxStats() {
    const [stRes, statsRes] = await Promise.all([
        execAsync('docker', ['exec', 'lab-emqx', 'emqx', 'ctl', 'status'], { timeout: 8000 }),
        execAsync('docker', ['exec', 'lab-emqx', 'emqx', 'ctl', 'broker', 'stats'], { timeout: 8000 }),
    ]);

    const statusLine = (stRes.stdout || '').trim().split('\n')[0] || '';
    const running = stRes.code === 0 && /is started/i.test(statusLine);
    const kv = {};
    for (const line of (statsRes.stdout || '').split('\n')) {
        const m = line.match(/^([a-z0-9_.]+)\s*:\s*(\d+)/i);
        if (m) kv[m[1]] = parseInt(m[2], 10);
    }

    return {
        up: running,
        statusText: statusLine || (running ? 'Running' : 'Offline'),
        uiUrl: `https://${TAIL_HOST}:18083/`,
        connections: kv['connections.count'] || 0,
        connectionsMax: kv['connections.max'] || 0,
        liveConnections: kv['live_connections.count'] || 0,
        topics: kv['topics.count'] || 0,
        subscriptions: kv['subscriptions.count'] || 0,
        retained: kv['retained.count'] || 0,
        sessions: kv['sessions.count'] || 0,
        endpoints: [
            { label: 'MQTT TCP (LAN)', url: 'mqtt://192.168.1.123:1883', port: 1883, proto: 'tcp' },
            { label: 'MQTT TCP (Tailscale)', url: 'mqtt://100.93.214.79:1883', port: 1883, proto: 'tcp' },
            { label: 'MQTT TCP (WireGuard)', url: 'mqtt://10.10.10.1:1883', port: 1883, proto: 'tcp' },
            { label: 'MQTT SSL/TLS', url: 'mqtts://192.168.1.123:8883', port: 8883, proto: 'tcp' },
            { label: 'MQTT WebSocket (WS)', url: 'ws://192.168.1.123:8085/mqtt', port: 8085, proto: 'tcp' },
            { label: 'MQTT Secure WS (WSS)', url: 'wss://192.168.1.123:8084/mqtt', port: 8084, proto: 'tcp' },
        ],
    };
}

// ── Server Port & Firewall Management (ss + ufw) ─────────────────────────────
const PROTECTED_FIREWALL_PORTS = [22, 80, 443, 8080, 8082, 8083, 8090, 9090, 41641];

const PORT_SERVICE_CATALOG = {
    '22/tcp': { name: 'OpenSSH Server', category: 'system', protected: true, desc: 'Remote SSH administration' },
    '80/tcp': { name: 'Caddy HTTP', category: 'core', protected: true, desc: 'HTTP ingress & redirect' },
    '443/tcp': { name: 'Caddy HTTPS', category: 'core', protected: true, desc: 'Primary HTTPS reverse proxy' },
    '1883/tcp': { name: 'EMQX MQTT (TCP)', category: 'emqx', protected: false, desc: 'Standard MQTT broker port for IoT/apps' },
    '8883/tcp': { name: 'EMQX MQTTS (SSL/TLS)', category: 'emqx', protected: false, desc: 'Encrypted MQTT over TLS' },
    '8085/tcp': { name: 'EMQX MQTT WebSocket (WS)', category: 'emqx', protected: false, desc: 'MQTT over WebSocket (mapped from 8083)' },
    '8084/tcp': { name: 'EMQX MQTT WSS', category: 'emqx', protected: false, desc: 'Encrypted MQTT over WebSocket' },
    '18083/tcp': { name: 'EMQX Dashboard Web UI', category: 'emqx', protected: true, desc: 'EMQX management console (Tailscale :18083)' },
    '51820/udp': { name: 'WireGuard VPN Tunnel', category: 'wireguard', protected: false, desc: 'Encrypted UDP VPN tunnel (10.10.10.0/24)' },
    '51821/tcp': { name: 'WireGuard Web UI (wg-easy)', category: 'wireguard', protected: true, desc: 'WireGuard client & QR manager (Tailscale :51821)' },
    '3001/tcp': { name: 'Uptime Kuma', category: 'core', protected: true, desc: 'Service uptime monitoring' },
    '8080/tcp': { name: 'Caddy Internal HTTP', category: 'core', protected: true, desc: 'Loopback target for Tailscale Serve' },
    '8081/tcp': { name: 'Mongo Express', category: 'core', protected: true, desc: 'MongoDB web admin UI' },
    '8082/tcp': { name: 'PM2 Web UI', category: 'core', protected: true, desc: 'Node.js process manager UI' },
    '8083/tcp': { name: 'Caddy Auth Proxy (PM2)', category: 'core', protected: true, desc: 'Session auth gateway for PM2 Web UI' },
    '8090/tcp': { name: 'Home-lab Dashboard', category: 'core', protected: true, desc: 'Central control panel backend' },
    '9000/tcp': { name: 'Portainer CE', category: 'core', protected: true, desc: 'Docker container management UI' },
    '9090/tcp': { name: 'Cockpit & Web Terminal', category: 'core', protected: true, desc: 'Linux OS & PTY terminal service' },
    '27017/tcp': { name: 'MongoDB Server', category: 'core', protected: true, desc: 'Document database engine' },
    '41641/udp': { name: 'Tailscale WireGuard Engine', category: 'system', protected: true, desc: 'Tailscale mesh tunnel port' },
};

function parseUfwNumbered(raw) {
    const active = /Status:\s*active/i.test(raw);
    const rules = [];
    for (const line of String(raw || '').split('\n')) {
        const m = line.match(/^\[\s*(\d+)\]\s+(.+?)\s+(ALLOW IN|DENY IN|REJECT IN|LIMIT IN|ALLOW OUT|DENY OUT)\s+(.+?)(?:\s+#\s*(.*))?$/);
        if (!m) continue;
        const num = parseInt(m[1], 10);
        const to = m[2].trim();
        const action = m[3].trim();
        const from = m[4].trim();
        const comment = (m[5] || '').trim();
        const v6 = to.includes('(v6)') || from.includes('(v6)');
        const cleanTo = to.replace(/\s*\(v6\)/g, '').trim();
        const portMatch = cleanTo.match(/^(\d+)(?:\/(tcp|udp))?$/i);
        const port = portMatch ? parseInt(portMatch[1], 10) : null;
        const proto = portMatch && portMatch[2] ? portMatch[2].toLowerCase() : 'any';
        const isProtected = cleanTo.includes('tailscale0') ||
            from.includes('172.16.0.0/12') ||
            (port !== null && PROTECTED_FIREWALL_PORTS.includes(port));

        rules.push({
            num,
            to: cleanTo,
            rawTo: to,
            port,
            proto,
            action,
            from: from.replace(/\s*\(v6\)/g, '').trim(),
            comment,
            v6,
            protected: isProtected,
        });
    }
    return { active, rules };
}

async function portManagerStatus() {
    const [ssRes, estRes, ufwRes] = await Promise.all([
        execAsync('sudo', ['-n', 'ss', '-tulpnH'], { timeout: 6000 }),
        execAsync('sudo', ['-n', 'ss', '-tanH', 'state', 'established'], { timeout: 5000 }),
        execAsync('sudo', ['-n', 'ufw', 'status', 'numbered'], { timeout: 6000 }),
    ]);

    const { active: ufwActive, rules: ufwRules } = parseUfwNumbered(ufwRes.stdout);

    // Count active TCP connections per local port
    const connCounts = {};
    for (const line of (estRes.stdout || '').split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 4) continue;
        const m = parts[2].match(/:(\d+)$/);
        if (m) {
            const p = parseInt(m[1], 10);
            connCounts[p] = (connCounts[p] || 0) + 1;
        }
    }

    // Parse listening TCP/UDP sockets
    const byPortProto = new Map();
    for (const line of (ssRes.stdout || '').split('\n')) {
        if (!line.trim()) continue;
        const parts = line.trim().split(/\s+/);
        if (parts.length < 5) continue;
        const proto = parts[0].toLowerCase();
        if (proto !== 'tcp' && proto !== 'udp') continue;
        const local = parts[4];
        const m = local.match(/^(.*):(\d+)$/);
        if (!m) continue;
        const rawAddr = m[1];
        const port = parseInt(m[2], 10);
        if (!port || port === 68 || port === 546) continue; // skip DHCP client ports

        const isTailscaleBind = rawAddr.includes('%tailscale0') || rawAddr.startsWith('100.') || rawAddr.startsWith('[fd7a:');
        if (isTailscaleBind && port > 32768) continue; // skip ephemeral tailscale ports

        let addr = rawAddr.replace(/%.*$/, '').replace(/^\[|\]$/g, '');
        if (addr === '*' || addr === '::') addr = '0.0.0.0';
        if (addr === '::1') addr = '127.0.0.1';

        const procMatch = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
        const procName = procMatch ? procMatch[1] : 'kernel/system';
        const pid = procMatch ? parseInt(procMatch[2], 10) : null;

        const key = `${port}/${proto}`;
        const existing = byPortProto.get(key);
        const scopeRank = (a) => (a === '0.0.0.0' ? 4 : a.startsWith('192.168.') ? 3 : a.startsWith('100.') ? 2 : a.startsWith('172.') ? 1 : 0);

        if (!existing || scopeRank(addr) > scopeRank(existing.bindAddr)) {
            const catEntry = PORT_SERVICE_CATALOG[key] || {};
            const knownLocal = KNOWN_LOCAL_PORTS[port] || {};
            let scope = 'local';
            if (addr === '0.0.0.0') scope = 'public';
            else if (addr.startsWith('192.168.')) scope = 'lan';
            else if (addr.startsWith('100.')) scope = 'tailscale';
            else if (addr.startsWith('172.')) scope = 'docker';

            // Match UFW rule for this port/proto
            const matchingRules = ufwRules.filter((r) => !r.v6 && r.port === port && (r.proto === proto || r.proto === 'any'));
            let firewallState = 'BLOCKED';
            let firewallSource = 'Default Deny';
            if (scope === 'local') {
                firewallState = 'LOOPBACK';
                firewallSource = '127.0.0.1 Only';
            } else if (scope === 'tailscale') {
                firewallState = 'TAILNET';
                firewallSource = 'tailscale0';
            } else if (matchingRules.length > 0) {
                const top = matchingRules[0];
                if (top.action.startsWith('ALLOW')) firewallState = 'ALLOW';
                else if (top.action.startsWith('LIMIT')) firewallState = 'LIMIT';
                else firewallState = 'DENY';
                firewallSource = top.from;
            }

            byPortProto.set(key, {
                key,
                port,
                proto,
                bindAddr: addr,
                scope,
                serviceName: catEntry.name || knownLocal.label || `Service (${procName})`,
                category: catEntry.category || knownLocal.category || 'custom',
                description: catEntry.desc || `Process: ${procName}`,
                process: procName,
                pid,
                connections: connCounts[port] || 0,
                firewallState,
                firewallSource,
                protected: Boolean(catEntry.protected || PROTECTED_FIREWALL_PORTS.includes(port)),
            });
        }
    }

    const listeners = Array.from(byPortProto.values()).sort((a, b) => {
        const catOrder = { wireguard: 0, emqx: 1, core: 2, system: 3, custom: 4 };
        return (catOrder[a.category] ?? 9) - (catOrder[b.category] ?? 9) || a.port - b.port;
    });

    // Quick preset cards for WireGuard & EMQX
    const presetDefs = [
        { id: 'wg-51820', port: 51820, proto: 'udp', title: 'WireGuard VPN Tunnel', subtitle: 'UDP :51820 · VPN 10.10.10.0/24', category: 'wireguard' },
        { id: 'emqx-1883', port: 1883, proto: 'tcp', title: 'EMQX — MQTT TCP', subtitle: 'TCP :1883 · Standard IoT Broker', category: 'emqx' },
        { id: 'emqx-8883', port: 8883, proto: 'tcp', title: 'EMQX — MQTTS (TLS)', subtitle: 'TCP :8883 · Encrypted MQTT', category: 'emqx' },
        { id: 'emqx-8085', port: 8085, proto: 'tcp', title: 'EMQX — WebSocket (WS)', subtitle: 'TCP :8085 · Browser / Web MQTT', category: 'emqx' },
        { id: 'emqx-8084', port: 8084, proto: 'tcp', title: 'EMQX — Secure WS (WSS)', subtitle: 'TCP :8084 · Encrypted Web MQTT', category: 'emqx' },
    ];

    const presets = presetDefs.map((p) => {
        const rule = ufwRules.find((r) => !r.v6 && r.port === p.port && (r.proto === p.proto || r.proto === 'any'));
        const isOpen = Boolean(rule && (rule.action.startsWith('ALLOW') || rule.action.startsWith('LIMIT')));
        const scopeLabel = !rule ? 'Closed (Blocked)' : rule.from === 'Anywhere' ? 'Open (All Interfaces)' : `Restricted (${rule.from})`;
        return {
            ...p,
            open: isOpen,
            action: rule ? rule.action : 'DENY IN',
            from: rule ? rule.from : 'None',
            scopeLabel,
        };
    });

    return {
        ufwActive,
        totalListeners: listeners.length,
        openFirewallPorts: listeners.filter((l) => l.firewallState === 'ALLOW' || l.firewallState === 'LIMIT').length,
        presets,
        listeners,
        rules: ufwRules.filter((r) => !r.v6), // show IPv4 rules cleanly (UFW manages v6 in tandem)
        allRulesCount: ufwRules.length,
    };
}

async function deleteUfwRulesForPort(port, proto) {
    const ufwRes = await execAsync('sudo', ['-n', 'ufw', 'status', 'numbered'], { timeout: 6000 });
    const { rules } = parseUfwNumbered(ufwRes.stdout);
    const matching = rules
        .filter((r) => r.port === port && (r.proto === proto || r.proto === 'any'))
        .sort((a, b) => b.num - a.num); // delete from highest number down so indices don't shift
    for (const r of matching) {
        await execAsync('sudo', ['-n', 'ufw', '--force', 'delete', String(r.num)], { timeout: 8000 });
    }
}

async function portManagerAction(body = {}) {
    const action = String(body.action || '');
    const unlockSystem = Boolean(body.unlockSystem);

    if (action === 'test-port') {
        const host = String(body.host || '127.0.0.1').trim();
        const port = parseInt(body.port, 10);
        const proto = String(body.proto || 'tcp').toLowerCase();
        if (!port || port < 1 || port > 65535) throw new Error('Invalid port number (1–65535)');
        if (!/^(127\.0\.0\.1|localhost|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|100\.\d+\.\d+\.\d+|172\.\d+\.\d+\.\d+)$/.test(host)) {
            throw new Error('Host must be a local, LAN, or VPN IP address');
        }
        if (proto === 'udp') {
            const ssRes = await execAsync('sudo', ['-n', 'ss', '-ulpnH', `sport = :${port}`], { timeout: 5000 });
            const up = Boolean(ssRes.stdout && ssRes.stdout.trim());
            return { ok: true, up, latencyMs: 1, detail: up ? `UDP :${port} listener active` : `No UDP listener on :${port}` };
        }
        const r = await probe({ host, port, tcp: port });
        return { ok: true, ...r };
    }

    if (action === 'set-port-mode') {
        const port = parseInt(body.port, 10);
        const proto = String(body.proto || 'tcp').toLowerCase();
        const mode = String(body.mode || 'allow-any'); // 'allow-any' | 'allow-lan' | 'allow-wg' | 'limit' | 'close'
        const comment = String(body.comment || (PORT_SERVICE_CATALOG[`${port}/${proto}`]?.name) || `Port ${port}/${proto}`).slice(0, 48);

        if (!port || port < 1 || port > 65535) throw new Error('Invalid port number');
        if (!['tcp', 'udp'].includes(proto)) throw new Error('Protocol must be tcp or udp');
        if (port === 22 || port === 41641) {
            throw new Error(`Port ${port} (SSH / Tailscale) is permanently protected to prevent remote lockout.`);
        }
        if (PROTECTED_FIREWALL_PORTS.includes(port) && !unlockSystem) {
            throw new Error(`Port ${port} is protected by System Safety Lock. Unlock system ports first if you want to modify it.`);
        }

        await deleteUfwRulesForPort(port, proto);

        if (mode === 'allow-any') {
            await sh('sudo', ['-n', 'ufw', 'allow', `${port}/${proto}`, 'comment', comment]);
        } else if (mode === 'allow-lan') {
            await sh('sudo', ['-n', 'ufw', 'allow', 'from', '192.168.1.0/24', 'to', 'any', 'port', String(port), 'proto', proto, 'comment', `${comment} (LAN)`]);
            await sh('sudo', ['-n', 'ufw', 'allow', 'from', '10.10.10.0/24', 'to', 'any', 'port', String(port), 'proto', proto, 'comment', `${comment} (WireGuard)`]);
        } else if (mode === 'limit') {
            await sh('sudo', ['-n', 'ufw', 'limit', `${port}/${proto}`, 'comment', comment]);
        } else if (mode === 'deny') {
            await sh('sudo', ['-n', 'ufw', 'deny', `${port}/${proto}`, 'comment', `${comment} (Blocked)`]);
        }
        // mode === 'close' simply leaves the port without an allow rule (blocked by default deny incoming)
        cache.delete('ports');
        return { ok: true, port, proto, mode };
    }

    if (action === 'batch-emqx') {
        const mode = String(body.mode || 'allow-any'); // 'allow-any' | 'allow-lan' | 'close'
        const emqxPorts = [
            { port: 1883, proto: 'tcp', comment: 'EMQX MQTT TCP' },
            { port: 8883, proto: 'tcp', comment: 'EMQX MQTT SSL/TLS' },
            { port: 8085, proto: 'tcp', comment: 'EMQX MQTT WebSocket' },
            { port: 8084, proto: 'tcp', comment: 'EMQX MQTT WSS' },
        ];
        for (const item of emqxPorts) {
            await portManagerAction({ action: 'set-port-mode', port: item.port, proto: item.proto, mode, comment: item.comment, unlockSystem: true });
        }
        cache.delete('ports');
        return { ok: true, action: 'batch-emqx', mode };
    }

    if (action === 'delete-rule') {
        const num = parseInt(body.num, 10);
        if (!num || num < 1) throw new Error('Invalid UFW rule number');
        const ufwRes = await execAsync('sudo', ['-n', 'ufw', 'status', 'numbered'], { timeout: 6000 });
        const { rules } = parseUfwNumbered(ufwRes.stdout);
        const targetRule = rules.find((r) => r.num === num);
        if (!targetRule) throw new Error(`Rule #${num} not found`);
        if (targetRule.port === 22 || targetRule.to.includes('tailscale0')) {
            throw new Error('Cannot delete SSH or Tailscale rule — protected against lockout.');
        }
        if (targetRule.protected && !unlockSystem) {
            throw new Error(`Rule #${num} (${targetRule.to}) is protected by System Safety Lock.`);
        }
        await sh('sudo', ['-n', 'ufw', '--force', 'delete', String(num)]);
        cache.delete('ports');
        return { ok: true, deleted: num };
    }

    throw new Error(`Unsupported port action: ${action}`);
}

// ── Web Terminal Instant Command Runner ──────────────────────────────────────
const TERMINAL_MACROS = {
    'wg-status': { label: 'WireGuard Status', cmd: 'docker exec lab-wireguard wg show' },
    'emqx-status': { label: 'EMQX Broker Status', cmd: 'docker exec lab-emqx emqx ctl status && docker exec lab-emqx emqx ctl broker stats' },
    'ufw-status': { label: 'UFW Firewall Rules', cmd: 'sudo -n ufw status numbered' },
    'ss-ports': { label: 'Listening Ports (ss)', cmd: 'sudo -n ss -tulpn' },
    'docker-ps': { label: 'Docker Containers', cmd: 'docker ps --format "table {{.Names}}\\t{{.Image}}\\t{{.Status}}\\t{{.Ports}}"' },
    'ts-status': { label: 'Tailscale Status', cmd: 'tailscale status && echo "---" && tailscale serve status' },
    'pm2-list': { label: 'PM2 Processes', cmd: '/home/dev/.local/pm2/node_modules/.bin/pm2 list' },
    'net-addr': { label: 'Network Interfaces & Routes', cmd: 'ip -br addr && echo "--- ROUTES ---" && ip route' },
    'sys-res': { label: 'Memory & Disk Usage', cmd: 'free -h && echo "--- DISK ---" && df -h / /var /home' },
    'sys-failed': { label: 'Systemd Failed Units', cmd: 'systemctl --failed --no-pager' },
};

async function terminalExec(body = {}) {
    const macroId = String(body.macro || '').trim();
    const rawCmd = macroId && TERMINAL_MACROS[macroId] ? TERMINAL_MACROS[macroId].cmd : String(body.command || '').trim();
    if (!rawCmd) throw new Error('Command is empty');
    let cwd = String(body.cwd || os.homedir()).trim() || os.homedir();
    if (!fs.existsSync(cwd)) cwd = os.homedir();
    const started = Date.now();
    // Wrap command to capture ending working directory
    const wrappedCmd = rawCmd + '\n__AGY_CWD__=$PWD\necho "__AGY_CWD_START__${__AGY_CWD__}__AGY_CWD_END__"';
    const res = await execAsync('bash', ['-c', wrappedCmd], {
        cwd,
        timeout: 25000,
        env: { ...process.env, PATH: `${process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'}:/home/dev/.local/pm2/node_modules/.bin`, TERM: 'xterm-256color' },
    });
    let stdout = res.stdout;
    let nextCwd = cwd;
    const cwdMatch = stdout.match(/__AGY_CWD_START__(.*?)__AGY_CWD_END__/);
    if (cwdMatch) {
        if (cwdMatch[1] && fs.existsSync(cwdMatch[1])) {
            nextCwd = cwdMatch[1];
        }
        stdout = stdout.replace(/__AGY_CWD_START__.*?__AGY_CWD_END__\r?\n?/, '');
    }
    return {
        ok: true,
        command: rawCmd,
        code: res.code,
        stdout: stdout.slice(0, 64000),
        stderr: res.stderr.slice(0, 32000),
        cwd: nextCwd,
        homeDir: os.homedir(),
        durationMs: Date.now() - started,
        ranAt: new Date().toISOString(),
    };
}

// ── summary assembly ─────────────────────────────────────────────────────────
const LINKS = [
    { id: 'terminal', label: 'Web Terminal (Cockpit)', icon: 'terminal', url: '/terminal' },
    { id: 'agent-hub', label: 'Homelab Agent Hub (ศูนย์ควบคุม PC)', icon: 'server', url: '/agent-hub' },
    { id: 'city', label: 'Homelab City (เมืองจำลอง 3D)', icon: 'box', url: '/city.html' },
    { id: 'wuxia', label: 'ยุทธภพโฮมแล็บ (จอมยุทธ 3D)', icon: 'box', url: '/wuxia.html' },
    { id: 'bg-remove', label: 'BG Studio (ลบพื้นหลัง)', icon: 'auto', url: '/bg-remove' },
    { id: '3d-vault', label: '3D Vault (คลังโมเดล 3D)', icon: 'box', url: '/3d-vault' },
    { id: 'video-studio', label: 'Video Studio (สร้างวิดีโอ AI)', icon: 'auto', url: '/video-studio' },
    { id: 'lab-browser', label: 'Lab Browser (เบราว์เซอร์เต็มรูปแบบ)', icon: 'globe', url: '/lab-browser' },
    { id: 'google-keep', label: 'Google Keep (โน้ต)', icon: 'book', url: '/keep' },
    { id: 'game-zone', label: 'Game Zone (โซนเกมผ่อนคลาย)', icon: 'auto', url: '/games' },
    { id: 'chat', label: 'AI Chat (แชท)', icon: 'auto', url: '/gemini' },
    { id: 'energy', label: 'Energy (ค่าไฟ)', icon: 'activity', url: '#energy' },
    { id: 'cron', label: 'Cron อัตโนมัติ', icon: 'activity', url: '/cron' },
    { id: 'quota', label: 'AI Quota', icon: 'activity', url: '/quota' },
    { id: 'ai-gateway', label: 'AI Gateway (API Keys · เกตเวย์)', icon: 'shield', url: '/gateway/' },
    { id: 'ports', label: 'Port & Firewall Manager', icon: 'shield', url: '#sec-ports' },
    { id: 'wireguard', label: 'WireGuard VPN UI', icon: 'shield', url: `https://${TAIL_HOST}:51821/` },
    { id: 'emqx', label: 'EMQX Dashboard', icon: 'activity', url: `https://${TAIL_HOST}:18083/` },
    { id: 'cockpit', label: 'Cockpit OS', icon: 'server', url: `https://${TAIL_HOST}/os/` },
    { id: 'portainer', label: 'Portainer', icon: 'box', url: `https://${TAIL_HOST}/portainer/` },
    { id: 'mongo', label: 'Mongo Express', icon: 'db', url: `https://${TAIL_HOST}/mongo/` },
    { id: 'kuma', label: 'Uptime Kuma', icon: 'activity', url: `https://${TAIL_HOST}:3001/` },
    { id: 'pm2', label: 'PM2 Web UI', icon: 'activity', url: `https://${TAIL_HOST}:8082/` },
    { id: 'filebrowser', label: 'File Browser (Web)', icon: 'folder', url: `https://${TAIL_HOST}/files/` },
    { id: 'obsidian', label: 'Obsidian Vault', icon: 'book', url: `https://${TAIL_HOST}/obsidian/` },
    { id: 'samba', label: 'Samba Storage (SMB)', icon: 'hard-drive', url: `\\\\192.168.1.123\\Homelab-Storage` },
    { id: 'homeassistant', label: 'Home Assistant', icon: 'home', url: `https://${TAIL_HOST}:8124/` },
    { id: 'zigbee2mqtt', label: 'Zigbee2MQTT', icon: 'box', url: `https://${TAIL_HOST}:8099/` },
    { id: 'onepercentbot', label: 'OnePercent Bot (Spot)', icon: 'trending-up', url: `https://${TAIL_HOST}/tradebot/` },
];

const LAUNCHER_FILE = path.join(__dirname, 'launcher-config.json');
const DEFAULT_PINNED = ['agent-hub', 'video-studio', 'chat', 'energy', 'terminal'];

async function energyMetrics() {
    try {
        const out = await sh('python3', ['/home/dev/projects/get-energy.py', '--json'], { timeout: 3500 });
        return JSON.parse(out);
    } catch (e) {
        return { error: String(e.message || e) };
    }
}

const ENERGY_RANGES = ['24h', '48h', '7d', '30d', '90d'];
async function energyHistoryCmd(args) {
    try {
        const out = await sh('python3', [path.join(__dirname, 'energy-history.py'), ...args], { timeout: 8000 });
        return JSON.parse(out);
    } catch (e) {
        return { ok: false, error: String(e.message || e) };
    }
}

async function buildSummary(opts = {}) {
    const view = String((opts && opts.view) || '').toLowerCase();
    const isPorts = view === 'ports';
    const isServices = view === 'services';
    const isLite = Boolean(opts && opts.lite) || view === 'overview' || view === 'energy';

    const corePromises = [
        cached('host', 2000, hostMetrics),
        cached('containers', 15000, dockerContainers),
        cached('pm2', 15000, pm2Processes),
        cached('kuma', 15000, kumaMonitors),
        cached('probes', 10000, async () => {
            const list = await Promise.all(SERVICE_TARGETS.map(async (t) => {
                const r = await probe(t.probe);
                return { id: t.id, name: t.name, url: t.url, up: r.up, detail: r.detail, latencyMs: r.latencyMs };
            }));
            return list;
        }),
        cached('energy', 8000, energyMetrics),
    ];

    // Heavy collectors (mongosh, tailscale, wg, emqx ctl, sudo ss/ufw) are only fetched when viewing Services/Ports
    const heavyPromises = isLite
        ? [
            Promise.resolve(peekCached('mongo', {})),
            Promise.resolve(peekCached('tailscale', {})),
            Promise.resolve(peekCached('wireguard', {})),
            Promise.resolve(peekCached('emqx', {})),
            Promise.resolve(peekCached('ports', {})),
        ]
        : [
            cached('mongo', isServices ? 60000 : 300000, mongoStats),
            cached('tailscale', isPorts ? 15000 : 120000, tailscaleStatus),
            cached('wireguard', isPorts ? 15000 : 120000, wireguardStats),
            cached('emqx', isPorts ? 30000 : 300000, emqxStats),
            cached('ports', isPorts ? 30000 : 600000, portManagerStatus),
        ];

    const [
        host, containers, pm2, kuma, probes, energy,
        mongo, tailscale, wireguard, emqx, ports,
    ] = await Promise.all([...corePromises, ...heavyPromises]);

    const safeProbes = Array.isArray(probes) ? probes : [];
    const safeContainers = Array.isArray(containers) ? containers : [];
    const safePm2 = Array.isArray(pm2) ? pm2 : [];
    const safeKuma = Array.isArray(kuma) ? kuma : [];

    const upCount = safeProbes.filter((s) => s && s.up).length;
    const running = safeContainers.filter((c) => c && c.state === 'running').length;
    const kumaUp = safeKuma.filter((m) => m && m.status === 'up').length;

    return {
        generatedAt: new Date().toISOString(),
        links: LINKS,
        host,
        docker: {
            total: safeContainers.length,
            running,
            stopped: safeContainers.length - running,
            items: safeContainers,
        },
        pm2: {
            total: safePm2.length,
            online: safePm2.filter((p) => p && p.status === 'online').length,
            items: safePm2,
        },
        kuma: {
            total: safeKuma.length,
            up: kumaUp,
            down: safeKuma.length - kumaUp,
            items: safeKuma,
        },
        mongo: mongo || {},
        services: { total: safeProbes.length, up: upCount, down: safeProbes.length - upCount, items: safeProbes },
        tailscale: tailscale || {},
        wireguard: wireguard || {},
        emqx: emqx || {},
        ports: ports || {},
        energy: energy || {},
    };
}

const overviewManager = createOverviewManager({
    buildSummary,
    geminiManager,
    audit,
    videoStudioManager,
    agentHubManager,
});

const dashboardHubManager = createDashboardHubManager({
    launcherFile: LAUNCHER_FILE,
    links: LINKS,
    defaultPinned: DEFAULT_PINNED,
    tailHost: TAIL_HOST,
    dockerSock: DOCKER_SOCK,
    buildSummary,
    agentHubManager,
    geminiManager,
    audit,
    videoStudioManager,
});

// ═════════════════════════════════════════════════════════════════════════════
// ระบบล็อกอิน — แทน HTTP Basic Auth (dialog ของเบราว์เซอร์ ซึ่งแต่งสไตล์ไม่ได้)
// ═════════════════════════════════════════════════════════════════════════════
//   · หน้า login ธีม Tactical ที่ /login  (public/login.html)
//   · session cookie แบบลงลายเซ็นด้วย HMAC-SHA256 — stateless ไม่ต้องมี DB
//   · Caddy เรียก /auth ผ่าน forward_auth ก่อนส่งต่อ request ไปยังปลายทาง
//   · รหัสผ่านเทียบกับ DASH_AUTH_PASS ใน .env (ไฟล์เดียวกับที่ compose ใช้)
const SESSION_COOKIE = 'lab_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;          // 12 ชั่วโมง
const SESSION_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000; // 30 วัน (ติ๊ก "remember me")
const LOGIN_MAX_FAILS = 5;                            // ล้มเหลวกี่ครั้งแล้วล็อก
const LOGIN_BLOCK_MS = 5 * 60 * 1000;                 // ล็อกนานเท่าไร
const LOGIN_BODY_LIMIT = 8 * 1024;

// ── อ่าน .env ────────────────────────────────────────────────────────────────
function parseEnvText(text) {
    const out = {};
    for (const raw of String(text).split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const i = line.indexOf('=');
        if (i < 1) continue;
        const key = line.slice(0, i).trim();
        let val = line.slice(i + 1).trim();
        if (val.length >= 2 && ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))) {
            val = val.slice(1, -1);
        }
        out[key] = val;
    }
    return out;
}

let envCache = { mtimeMs: -1, data: null };

async function readEnv() {
    try {
        const st = await fsp.stat(ENV_FILE);
        if (!envCache.data || st.mtimeMs !== envCache.mtimeMs) {
            envCache.data = parseEnvText(await fsp.readFile(ENV_FILE, 'utf8'));
            envCache.mtimeMs = st.mtimeMs;
        }
    } catch (_) { /* ไม่มีไฟล์ .env — ใช้ค่าที่แคชไว้หรือค่าว่าง */ }
    return envCache.data || {};
}

let envWriteQueue = Promise.resolve();

async function writeEnvUpdates(updates, auditMeta = {}) {
    const task = envWriteQueue.then(async () => {
        let original;
        try {
            original = await fsp.readFile(ENV_FILE, 'utf8');
        } catch (_) {
            const err = new Error('ไม่พบไฟล์ .env ของระบบ ไม่สามารถบันทึกการตั้งค่าได้');
            err.statusCode = 500;
            throw err;
        }
        const nextText = upsertEnvText(original, updates);
        const bakFile = `${ENV_FILE}.bak-family`;
        await fsp.writeFile(bakFile, original, { mode: 0o600 });
        await fsp.chmod(bakFile, 0o600).catch(() => {});

        const tmpFile = `${ENV_FILE}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        try {
            await fsp.writeFile(tmpFile, nextText, { mode: 0o600 });
            await fsp.chmod(tmpFile, 0o600).catch(() => {});
            await fsp.rename(tmpFile, ENV_FILE);
        } catch (err) {
            await fsp.unlink(tmpFile).catch(() => {});
            throw err;
        }
        envCache = { mtimeMs: -1, data: null };
        const changedKeys = Object.keys(updates || {}).filter((k) => updates[k] !== undefined);
        log('[family-settings] updated .env keys:', changedKeys.join(', '), auditMeta.action || '');
        return { ok: true, keys: changedKeys };
    });
    envWriteQueue = task.catch(() => {});
    return task;
}

let secretPromise = null;

async function sessionSecret() {
    const env = await readEnv();
    if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) return env.SESSION_SECRET;
    if (secretPromise) return secretPromise;
    secretPromise = (async () => {
        const secret = crypto.randomBytes(32).toString('base64url');
        try {
            await fsp.appendFile(ENV_FILE, `\nSESSION_SECRET=${secret}\n`, { mode: 0o600 });
            envCache = { mtimeMs: -1, data: null };
            log('สร้าง SESSION_SECRET ใหม่ที่', ENV_FILE);
        } catch (e) {
            log('บันทึก SESSION_SECRET ไม่สำเร็จ (จะใช้ค่าชั่วคราว):', e.message);
        }
        return secret;
    })();
    return secretPromise;
}

// ── token ────────────────────────────────────────────────────────────────────
function signToken(payload, secret) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function makeSession(user, ttlMs, secret, role = 'admin', ver = null) {
    const exp = Date.now() + ttlMs;
    const normRole = String(role || 'admin').toLowerCase() === 'family' ? 'family' : 'admin';
    const rand = crypto.randomBytes(9).toString('base64url');
    const verStr = ver != null && String(ver).trim() !== '' ? String(ver).trim() : null;
    const nonce = (normRole === 'family' && verStr !== null) ? `${rand}~${verStr}` : rand;
    const fields = [
        Buffer.from(String(user), 'utf8').toString('base64url'),
        String(exp),
        nonce,
    ];
    if (normRole !== 'admin') fields.push(normRole);
    const payload = fields.join('.');
    return { token: `${payload}.${signToken(payload, secret)}`, exp, role: normRole };
}

function verifySession(token, secret) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 4 && parts.length !== 5) return null;
    const hasRole = parts.length === 5;
    const payload = hasRole
        ? `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}`
        : `${parts[0]}.${parts[1]}.${parts[2]}`;
    const sigPart = hasRole ? parts[4] : parts[3];
    const want = signToken(payload, secret);
    const got = Buffer.from(String(sigPart), 'utf8');
    const exp = Buffer.from(want, 'utf8');
    if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return null;
    const until = Number(parts[1]);
    if (!Number.isFinite(until) || until <= Date.now()) return null;
    let user = '';
    try { user = Buffer.from(parts[0], 'base64url').toString('utf8'); } catch (_) { return null; }
    const role = hasRole && String(parts[3]).toLowerCase() === 'family' ? 'family' : 'admin';
    const noncePart = String(parts[2] || '');
    const tildeIdx = noncePart.indexOf('~');
    const ver = role === 'family'
        ? (tildeIdx >= 0 ? (noncePart.slice(tildeIdx + 1) || '0') : '0')
        : null;
    return { user, exp: until, role, ver };
}

// ── cookie ───────────────────────────────────────────────────────────────────
function parseCookies(req) {
    const out = {};
    const raw = req.headers.cookie;
    if (!raw) return out;
    for (const part of String(raw).split(';')) {
        const i = part.indexOf('=');
        if (i < 0) continue;
        const k = part.slice(0, i).trim();
        if (k) {
            try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { out[k] = part.slice(i + 1).trim(); }
        }
    }
    return out;
}

function isSecureReq(req) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (proto) return proto === 'https';
    return Boolean(req.socket && req.socket.encrypted);
}

function sessionCookie(token, ttlMs, secure) {
    const bits = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(ttlMs / 1000)}`];
    if (secure) bits.push('Secure');
    return bits.join('; ');
}

function clearCookie() {
    return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

// ── รหัสผ่าน ─────────────────────────────────────────────────────────────────
async function checkPassword(candidate) {
    if (typeof candidate !== 'string' || !candidate) return false;
    const env = await readEnv();
    const expected = env.DASH_AUTH_PASS || '';
    if (!expected) return false;
    // เทียบผ่าน sha256 เพื่อให้ความยาวเท่ากันเสมอ (ไม่รั่วความยาวรหัส)
    const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
    const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
    return crypto.timingSafeEqual(a, b);
}

// ── จำกัดความถี่การล้มเหลว ────────────────────────────────────────────────────
const loginFails = new Map();

function clientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
    return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function loginBlockedMs(ip) {
    const rec = loginFails.get(ip);
    if (!rec) return 0;
    if (rec.until > Date.now()) return rec.until - Date.now();
    if (rec.until) loginFails.delete(ip);
    return 0;
}

function noteLoginFail(ip) {
    const rec = loginFails.get(ip) || { n: 0, until: 0 };
    rec.n += 1;
    if (rec.n >= LOGIN_MAX_FAILS) {
        rec.n = 0;
        rec.until = Date.now() + LOGIN_BLOCK_MS;
        log(`ล็อกการล็อกอินชั่วคราว ${LOGIN_BLOCK_MS / 60000} นาที (IP ${ip})`);
    }
    loginFails.set(ip, rec);
}

setInterval(() => {
    const now = Date.now();
    for (const [ip, rec] of loginFails) if (rec.until && rec.until <= now) loginFails.delete(ip);
}, 5 * 60 * 1000).unref();

// ── ตัวช่วย ──────────────────────────────────────────────────────────────────
function safeRedirect(target) {
    const s = String(target || '');
    if (!s || !s.startsWith('/')) return '/';
    if (s.startsWith('//')) return '/';            // กัน open redirect
    if (/[\r\n\t]/.test(s)) return '/';
    return s;
}

function readBody(req, limit = LOGIN_BODY_LIMIT) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (c) => {
            size += c.length;
            if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function wantsJson(req) {
    const accept = String(req.headers.accept || '');
    return accept.includes('application/json') || req.headers['x-requested-with'] === 'fetch';
}

async function currentSession(req) {
    const secret = await sessionSecret();
    if (!secret) return null;
    const sess = verifySession(parseCookies(req)[SESSION_COOKIE], secret);
    if (!sess) return null;
    if (resolveRole(sess) === 'family') {
        const env = await readEnv();
        const roleCfg = dashboardHubManager.getRoleConfig(env);
        if (!roleCfg.familyEnabled) return null;
        const tokVer = String(sess.ver || '0');
        if (tokVer !== String(roleCfg.familyVer || '0')) return null;
    }
    return sess;
}

async function requireAdminSession(req, res) {
    const sess = await currentSession(req);
    if (!sess || resolveRole(sess) !== 'admin') {
        sendJson(res, 403, { ok: false, error: 'ไม่มีสิทธิ์เข้าถึงการตั้งค่าบัญชีคนในบ้าน (เฉพาะผู้ดูแลระบบเท่านั้น)' });
        return null;
    }
    return sess;
}

async function isAuthorized(req) {
    return Boolean(await currentSession(req));
}

// ── endpoint ของระบบล็อกอิน ───────────────────────────────────────────────────
async function serveLoginPage(req, res, url) {
    const rd = safeRedirect(url.searchParams.get('rd') || '/');
    const sess = await currentSession(req);
    if (sess) {                       // มี session อยู่แล้ว → ไปที่ปลายทางเลย
        res.writeHead(302, { Location: rd, 'Cache-Control': 'no-store' });
        res.end();
        return;
    }
    try {
        const html = await fsp.readFile(path.join(PUBLIC_DIR, 'login.html'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN' });
        res.end(html);
    } catch (_) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('login page not found');
    }
}

async function handleLogin(req, res, url) {
    if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('method not allowed');
        return;
    }
    const form = new URLSearchParams(await readBody(req));
    const password = form.get('password') || '';
    const remember = form.get('remember') === '1' || form.get('remember') === 'on';
    const rd = safeRedirect(form.get('rd') || url.searchParams.get('rd') || '/');
    const asJson = wantsJson(req);
    const ip = clientIp(req);

    const blocked = loginBlockedMs(ip);
    if (blocked > 0) {
        const secs = Math.ceil(blocked / 1000);
        if (asJson) return sendJson(res, 429, { error: `Too many attempts. Try again in ${secs} seconds.` });
        res.writeHead(302, { Location: `/login?err=blocked&rd=${encodeURIComponent(rd)}`, 'Cache-Control': 'no-store' });
        res.end();
        return;
    }

    const env = await readEnv();
    const isAdmin = await checkPassword(password);
    const isFamily = !isAdmin && checkFamilyPassword(password, env);
    if (!isAdmin && !isFamily) {
        noteLoginFail(ip);
        await new Promise((r) => setTimeout(r, 350));   // หน่วงช้าอัตโนมัติ
        if (asJson) return sendJson(res, 401, { error: 'Invalid access key.' });
        res.writeHead(302, { Location: `/login?err=1&rd=${encodeURIComponent(rd)}`, 'Cache-Control': 'no-store' });
        res.end();
        return;
    }

    loginFails.delete(ip);
    const roleCfg = dashboardHubManager.getRoleConfig(env);
    const role = isAdmin ? 'admin' : 'family';
    const user = isAdmin ? (env.DASH_AUTH_USER || 'admin') : roleCfg.familyUser;
    const secret = await sessionSecret();
    const ttl = remember ? SESSION_REMEMBER_MS : SESSION_TTL_MS;
    const { token } = makeSession(user, ttl, secret, role, role === 'family' ? roleCfg.familyVer : null);
    const cookie = sessionCookie(token, ttl, isSecureReq(req));

    if (asJson) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': cookie, 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, user, role, redirect: rd, expiresAt: new Date(Date.now() + ttl).toISOString() }));
        return;
    }
    res.writeHead(302, { Location: rd, 'Set-Cookie': cookie, 'Cache-Control': 'no-store' });
    res.end();
}

function handleLogout(req, res) {
    res.writeHead(302, { Location: '/login', 'Set-Cookie': clearCookie(), 'Cache-Control': 'no-store' });
    res.end();
}

// ปลายทางของ forward_auth — ตัดสินว่าให้ผ่านไหม
async function handleAuthCheck(req, res) {
    const uri = safeRedirect(req.headers['x-forwarded-uri'] || '/');
    // Allow PWA assets and favicon publicly so Android/Chrome PWA install scanner can fetch them
    // ตัวรับบลูทูธเครื่องชั่ง (asridaytrade) — handler ตรวจ X-Scale-Token เอง
    if (uri === '/api/weight/scale-ble' && req.headers['x-scale-token']) {
        res.writeHead(200, { 'X-Auth-User': 'scale-bridge', 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('ok');
        return;
    }
    if (uri === '/manifest.json' || uri === '/sw.js' || uri.startsWith('/icons/') || uri === '/favicon.ico') {
        res.writeHead(200, {
            'X-Auth-User': 'public',
            'Cache-Control': 'no-store',
            'Content-Type': 'text/plain; charset=utf-8',
        });
        res.end('ok');
        return;
    }
    // Allow Worker Agent heartbeats, long-polls, and binary downloads through Caddy forward_auth
    if (agentHubManager && agentHubManager.isPublicOrAgentAuthorized(req, uri)) {
        res.writeHead(200, {
            'X-Auth-User': 'agent-hub',
            'Cache-Control': 'no-store',
            'Content-Type': 'text/plain; charset=utf-8',
        });
        res.end('ok');
        return;
    }
    const sess = await currentSession(req);
    if (!sess) {
        const uri = safeRedirect(req.headers['x-forwarded-uri'] || '/');
        res.writeHead(302, {
            Location: `/login?rd=${encodeURIComponent(uri)}`,
            'Cache-Control': 'no-store',
            'Content-Type': 'text/plain; charset=utf-8',
        });
        res.end('redirecting to sign-in');
        return;
    }
    const role = resolveRole(sess);
    if (role === 'family') {
        const origMethod = req.headers['x-forwarded-method'] || req.method || 'GET';
        if (!isFamilyAllowedRequest(origMethod, uri)) {
            res.writeHead(403, {
                'X-Auth-User': sess.user,
                'X-Auth-Role': role,
                'Cache-Control': 'no-store',
                'Content-Type': 'text/plain; charset=utf-8',
            });
            res.end('Forbidden: family/guest role does not have access to this resource');
            return;
        }
    }
    res.writeHead(200, {
        'X-Auth-User': sess.user,
        'X-Auth-Role': role,
        'X-Auth-Expires': new Date(sess.exp).toISOString(),
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8',
    });
    res.end('ok');
}

async function sessionInfo(req) {
    const sess = await currentSession(req);
    const env = await readEnv();
    const roleCfg = dashboardHubManager.getRoleConfig(env);
    return {
        authenticated: !!sess,
        user: sess ? sess.user : null,
        role: sess ? resolveRole(sess) : null,
        familyEnabled: roleCfg.familyEnabled,
        expiresAt: sess ? new Date(sess.exp).toISOString() : null,
        site: TAIL_HOST,
    };
}

// ── HTTP layer ───────────────────────────────────────────────────────────────
const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.webmanifest': 'application/manifest+json',
    '.apk': 'application/vnd.android.package-archive',
    '.zip': 'application/zip',
    '.pdf': 'application/pdf',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.glb': 'model/gltf-binary',
    '.mjs': 'text/javascript; charset=utf-8',
    '.wasm': 'application/wasm',
    '.gz': 'application/gzip',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.bcmap': 'application/octet-stream',
    '.pfb': 'application/octet-stream',
};

function sendJson(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
    return new Promise((resolve, reject) => {
        let raw = '';
        req.on('data', (chunk) => {
            raw += chunk;
            if (raw.length > maxBytes) {
                req.destroy();
                reject(new Error('Request body too large'));
            }
        });
        req.on('end', () => {
            if (!raw.trim()) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch (_) {
                reject(new Error('Invalid JSON payload'));
            }
        });
        req.on('error', reject);
    });
}

// ── Static asset cache with ETag / 304 Not Modified & Range streaming ─────────
const staticAssetCache = new Map(); // file -> { mtimeMs, size, etag, data }

function isIfRangeValid(ifRange, etag, mtimeMs) {
    if (!ifRange) return true;
    const trimmed = String(ifRange).trim();
    if (trimmed.startsWith('W/"') || trimmed.startsWith('"')) {
        return trimmed === etag;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && Math.floor(mtimeMs / 1000) <= Math.floor(parsed / 1000);
}

function streamStaticFile(req, res, file, st, headers, etag) {
    const size = st.size;
    const rangeHdr = req.headers.range;
    const useRange = Boolean(rangeHdr && isIfRangeValid(req.headers['if-range'], etag, st.mtimeMs));

    if (useRange) {
        const m = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHdr).trim());
        if (!m || (!m[1] && !m[2])) {
            res.writeHead(416, { 'Content-Range': `bytes */${size}` });
            res.end();
            return;
        }
        let start;
        let end;
        if (!m[1]) {
            const suffixLen = parseInt(m[2], 10);
            start = Math.max(0, size - suffixLen);
            end = size - 1;
        } else {
            start = parseInt(m[1], 10);
            end = m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1;
        }
        if (size <= 0 || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end >= size) {
            res.writeHead(416, { 'Content-Range': `bytes */${size}` });
            res.end();
            return;
        }
        res.writeHead(206, {
            ...headers,
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Content-Length': (end - start) + 1,
        });
        if (req.method === 'HEAD') { res.end(); return; }
        const stream = fs.createReadStream(file, { start, end });
        res.on('close', () => { if (!stream.destroyed) stream.destroy(); });
        stream.on('error', () => { if (!res.writableEnded) res.destroy(); });
        stream.pipe(res);
        return;
    }

    res.writeHead(200, { ...headers, 'Content-Length': size });
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(file);
    res.on('close', () => { if (!stream.destroyed) stream.destroy(); });
    stream.on('error', () => { if (!res.writableEnded) res.destroy(); });
    stream.pipe(res);
}

async function serveStatic(req, res, pathname, urlObj = null) {
    let rel = pathname === '/' ? '/index.html' : pathname;
    try { rel = decodeURIComponent(rel); } catch (_) {}
    const file = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[\\/])+/, ''));
    if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) { res.writeHead(403); res.end('forbidden'); return; }
    try {
        const st = await fsp.stat(file);
        if (!st.isFile()) { res.writeHead(404); res.end('not found'); return; }
        const ext = path.extname(file).toLowerCase();
        const mtimeMs = Math.round(st.mtimeMs);
        const isDownload = rel.startsWith('/downloads/') || ext === '.apk';
        const hasVersionParam = Boolean(urlObj && urlObj.searchParams && urlObj.searchParams.has('v'));

        let cacheControl = 'no-cache';
        if (rel === '/sw.js') {
            cacheControl = 'no-cache, no-store, must-revalidate';
        } else if (isDownload) {
            cacheControl = 'no-cache, no-transform';
        } else if (hasVersionParam && (ext === '.js' || ext === '.css')) {
            cacheControl = 'public, max-age=31536000, immutable';
        } else if (ext === '.png' || ext === '.ico' || ext === '.webp' || ext === '.svg' || ext === '.gif') {
            cacheControl = 'public, max-age=86400';
        } else if (ext === '.js' || ext === '.css') {
            cacheControl = 'public, max-age=300, stale-while-revalidate=86400';
        }

        const baseHeaders = {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Cache-Control': cacheControl,
            'Last-Modified': st.mtime.toUTCString(),
        };
        if (rel === '/sw.js') {
            baseHeaders['Service-Worker-Allowed'] = '/';
        }
        if (isDownload) {
            baseHeaders['Accept-Ranges'] = 'bytes';
            baseHeaders['X-Content-Type-Options'] = 'nosniff';
            if (!urlObj || urlObj.searchParams.get('inline') !== '1') {
                const safeName = path.basename(file).replace(/["\r\n]/g, '');
                baseHeaders['Content-Disposition'] = `attachment; filename="${safeName}"`;
            }
        }

        // Stream large files (>1 MB) or downloads directly from disk with Content-Length & Range support
        if (isDownload || st.size > 1024 * 1024) {
            const etag = `W/"${st.size.toString(16)}-${mtimeMs.toString(16)}"`;
            baseHeaders.ETag = etag;
            baseHeaders['Accept-Ranges'] = 'bytes';
            const inm = req.headers['if-none-match'];
            if (inm && inm.trim() === etag) {
                res.writeHead(304, baseHeaders);
                res.end();
                return;
            }
            streamStaticFile(req, res, file, st, baseHeaders, etag);
            return;
        }

        let entry = staticAssetCache.get(file);
        if (!entry || entry.mtimeMs !== mtimeMs || entry.size !== st.size) {
            let data = await fsp.readFile(file);
            if (ext === '.html' && rel !== '/login.html') {
                let html = data.toString('utf8');
                if (!html.includes('/launcher-bar.js')) {
                    const tags = (!html.includes('/launcher-bar.css') ? '<link rel="stylesheet" href="/launcher-bar.css?v=20261205-ss1">\n' : '')
                        + '<script src="/launcher-bar.js?v=20261205-ss1" defer></script>\n';
                    if (html.includes('</body>')) {
                        html = html.replace('</body>', `${tags}</body>`);
                    } else if (html.includes('</html>')) {
                        html = html.replace('</html>', `${tags}</html>`);
                    } else {
                        html += `\n${tags}`;
                    }
                    data = Buffer.from(html, 'utf8');
                }
            }
            const etag = `W/"${data.length.toString(16)}-${mtimeMs.toString(16)}"`;
            entry = { mtimeMs, size: st.size, etag, data };
            if (staticAssetCache.size > 80) staticAssetCache.clear();
            staticAssetCache.set(file, entry);
        }

        baseHeaders.ETag = entry.etag;
        const inm = req.headers['if-none-match'];
        if (rel !== '/sw.js' && inm && inm.trim() === entry.etag) {
            res.writeHead(304, baseHeaders);
            res.end();
            return;
        }

        res.writeHead(200, { ...baseHeaders, 'Content-Length': entry.data.length });
        if (req.method === 'HEAD') { res.end(); return; }
        res.end(entry.data);
    } catch (_) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('not found');
    }
}

// ── Real-Time Telemetry SSE Stream (/api/stream/realtime) ────────────────────
const realtimeClients = new Set();
const MAX_REALTIME_CLIENTS = 30;
let realtimeTicker = null;
let realtimeHeartbeat = null;

async function buildRealtimePulse() {
    const [host, energy] = await Promise.all([
        cached('host', 2000, hostMetrics),
        cached('energy', 8000, energyMetrics),
    ]);
    let aiRunning = 0;
    let aiUnread = 0;
    let aiRunningList = [];
    try {
        const sessData = geminiManager.listSessions();
        aiRunning = Array.isArray(sessData.runningSessionIds) ? sessData.runningSessionIds.length : 0;
        aiUnread = Array.isArray(sessData.unreadSessionIds) ? sessData.unreadSessionIds.length : 0;
        if (aiRunning > 0 && Array.isArray(sessData.sessions)) {
            aiRunningList = sessData.sessions.filter((s) => s && s.running).slice(0, 4).map((s) => ({
                id: s.id,
                title: String(s.title || 'AI Chat').slice(0, 60),
                model: s.model || 'auto',
            }));
        }
    } catch (_) {}

    let agentsOnline = 0;
    let agentsTotal = 0;
    let agentActiveJobs = 0;
    try {
        if (agentHubManager && typeof agentHubManager.getHubStatus === 'function') {
            const st = await agentHubManager.getHubStatus();
            const nodes = Array.isArray(st && st.nodes) ? st.nodes : [];
            agentsTotal = nodes.length;
            agentsOnline = nodes.filter((n) => n && n.online).length;
            agentActiveJobs = nodes.reduce((acc, n) => acc + (Number(n && n.activeJobs) || 0), 0);
        }
    } catch (_) {}

    const temps = Array.isArray(host && host.temps) ? host.temps : [];
    const peakTempC = temps.reduce((mx, t) => {
        const v = Number(t && t.celsius);
        return Number.isFinite(v) && v > mx ? v : mx;
    }, -Infinity);

    return {
        ts: Date.now(),
        host: {
            cpuPct: Number(host && host.cpu && host.cpu.pct) || 0,
            memPct: Number(host && host.mem && host.mem.pct) || 0,
            memUsed: Number(host && host.mem && host.mem.used) || 0,
            memTotal: Number(host && host.mem && host.mem.total) || 0,
            load: Array.isArray(host && host.load) ? host.load : [0, 0, 0],
            peakTempC: peakTempC > -Infinity ? peakTempC : null,
            net: (host && host.net) || { rx: 0, tx: 0, iface: {} },
            uptimeSec: Number(host && host.uptimeSec) || 0,
        },
        energy: energy && !energy.error ? {
            realtime: energy.realtime || null,
            today: energy.today || null,
            this_month: energy.this_month || null,
        } : null,
        ai: {
            runningCount: aiRunning,
            unreadCount: aiUnread,
            running: aiRunningList,
        },
        agents: {
            onlineNodes: agentsOnline,
            totalNodes: agentsTotal,
            activeJobCount: agentActiveJobs,
        },
    };
}

function broadcastRealtimePulse(payload) {
    if (!realtimeClients.size) return;
    const msg = `event: pulse\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of [...realtimeClients]) {
        try {
            res.write(msg);
        } catch (_) {
            realtimeClients.delete(res);
        }
    }
}

function ensureRealtimeLoops() {
    if (realtimeClients.size === 0) {
        if (realtimeTicker) { clearInterval(realtimeTicker); realtimeTicker = null; }
        if (realtimeHeartbeat) { clearInterval(realtimeHeartbeat); realtimeHeartbeat = null; }
        return;
    }
    if (!realtimeTicker) {
        realtimeTicker = setInterval(async () => {
            if (!realtimeClients.size) { ensureRealtimeLoops(); return; }
            try {
                const pulse = await buildRealtimePulse();
                broadcastRealtimePulse(pulse);
            } catch (_) {}
        }, 2500);
        if (typeof realtimeTicker.unref === 'function') realtimeTicker.unref();
    }
    if (!realtimeHeartbeat) {
        realtimeHeartbeat = setInterval(() => {
            if (!realtimeClients.size) { ensureRealtimeLoops(); return; }
            for (const res of [...realtimeClients]) {
                try { res.write(': ping\n\n'); } catch (_) { realtimeClients.delete(res); }
            }
        }, 20000);
        if (typeof realtimeHeartbeat.unref === 'function') realtimeHeartbeat.unref();
    }
}

async function handleRealtimeStream(req, res) {
    if (realtimeClients.size >= MAX_REALTIME_CLIENTS) {
        // Evict oldest idle connection
        const oldest = realtimeClients.values().next().value;
        if (oldest) {
            realtimeClients.delete(oldest);
            try { oldest.end(); } catch (_) {}
        }
    }
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    realtimeClients.add(res);
    ensureRealtimeLoops();

    const cleanup = () => {
        realtimeClients.delete(res);
        ensureRealtimeLoops();
    };
    req.on('close', cleanup);
    res.on('error', cleanup);

    try {
        const pulse = await buildRealtimePulse();
        if (realtimeClients.has(res)) {
            res.write(`event: pulse\ndata: ${JSON.stringify(pulse)}\n\n`);
        }
    } catch (_) {}
}

function compactFactoryState(state) {
    if (!state || typeof state !== 'object') return state;
    const rawJobs = Array.isArray(state.jobs) ? state.jobs : [];
    const kept = [];
    let qcCount = 0;
    let recentOther = 0;
    for (const j of rawJobs) {
        if (!j) continue;
        const col = String(j.factoryCol || '').toLowerCase();
        const isLive = Boolean(j.alive) || col === 'running' || col === 'queued' || col === 'revising';
        if (!isLive) {
            if (col === 'qc') {
                if (qcCount >= 12) continue;
                qcCount += 1;
            } else {
                if (recentOther >= 6) continue;
                recentOther += 1;
            }
        }
        const versions = Array.isArray(j.versions) ? j.versions : [];
        const latest = versions.length ? versions[versions.length - 1] : null;
        kept.push({
            id: j.id,
            topic: j.topic,
            title: j.title,
            styleId: j.styleId,
            durationSec: j.durationSec,
            mode: j.mode,
            status: j.status,
            stage: j.stage,
            progress: j.progress,
            message: j.message,
            error: j.error,
            alive: j.alive,
            factoryCol: j.factoryCol,
            qcStatus: j.qcStatus,
            lineName: j.lineName,
            renderNode: j.renderNode,
            createdAt: j.createdAt,
            updatedAt: j.updatedAt,
            versions: latest ? [{
                version: latest.version,
                videoPath: latest.videoPath,
                storyboardOutPath: latest.storyboardOutPath,
                gifOutPath: latest.gifOutPath,
                watchUrl: latest.watchUrl,
                downloadUrl: latest.downloadUrl,
                durationSec: latest.durationSec,
                sizeBytes: latest.sizeBytes,
                costThb: latest.costThb,
                renderNode: latest.renderNode,
                createdAt: latest.createdAt,
            }] : [],
        });
    }
    return {
        ...state,
        jobs: kept,
        totalJobsCount: rawJobs.length,
        compact: true,
    };
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const p = url.pathname;

    try {
        // ── ระบบล็อกอิน (session cookie) — ต้องอยู่ก่อน catch-all ของ /api/* ──
        if (p === '/login') return await serveLoginPage(req, res, url);
        if (p === '/api/login') return await handleLogin(req, res, url);
        if (p === '/api/logout') return handleLogout(req, res);
        if (p === '/auth') return await handleAuthCheck(req, res);
        if (p === '/api/session') {
            const info = await sessionInfo(req);
            // Sliding 30-day session renewal on active PWA usage so Android users rarely need to re-login
            if (info.authenticated) {
                try {
                    const sess = await currentSession(req);
                    const remainingMs = sess ? (sess.exp - Date.now()) : 0;
                    if (sess && remainingMs > 0 && remainingMs < 20 * 24 * 60 * 60 * 1000) {
                        const env = await readEnv();
                        const roleCfg = dashboardHubManager.getRoleConfig(env);
                        const role = resolveRole(sess);
                        const secret = await sessionSecret();
                        const { token } = makeSession(sess.user, SESSION_REMEMBER_MS, secret, role, role === 'family' ? roleCfg.familyVer : null);
                        const cookie = sessionCookie(token, SESSION_REMEMBER_MS, isSecureReq(req));
                        info.expiresAt = new Date(Date.now() + SESSION_REMEMBER_MS).toISOString();
                        res.writeHead(200, {
                            'Content-Type': 'application/json; charset=utf-8',
                            'Cache-Control': 'no-store',
                            'Set-Cookie': cookie,
                        });
                        res.end(JSON.stringify(info));
                        return;
                    }
                } catch (_) {}
            }
            return sendJson(res, 200, info);
        }

        // ── On-Demand Game Auto-Sleep & Auto-Wake Proxy (/rpg/*, /war/*, /api/games/*) ──
        if (
            p === '/rpg' || p.startsWith('/rpg/') ||
            p === '/war' || p.startsWith('/war/') ||
            p === '/api/games/sleep-status' ||
            /^\/api\/games\/[a-z0-9-]+\/(sleep|wake)$/.test(p)
        ) {
            if (await gameSleepManager.handleRequest(req, res, url, { sendJson, readJsonBody })) return;
        }

        // ── Family / Guest Role Guard (opt-in: only restricts authenticated family sessions) ──
        if (p.startsWith('/api/')) {
            const reqSess = await currentSession(req);
            if (reqSess && resolveRole(reqSess) === 'family' && !isFamilyAllowedRequest(req.method, p)) {
                return sendJson(res, 403, { ok: false, error: 'Forbidden: family/guest role is read-only', role: 'family' });
            }
        }

        // ── AI Persona Manager (/api/personas/*) — multi-persona switcher ────
        if (p === '/api/personas' && req.method === 'GET') {
            return sendJson(res, 200, {
                ok: true,
                activeId: personaManager.getActivePersonaId(),
                active: personaManager.getActivePersona(),
                personas: personaManager.listPersonas(),
                voices: personaManager.getVoicesCatalog(),
            });
        }
        if (p === '/api/personas/active' && req.method === 'POST') {
            try {
                const body = await readJsonBody(req, 16 * 1024) || {};
                const idOrQuery = body.id || body.persona || body.name || '';
                const out = await personaManager.setActivePersona(idOrQuery, {
                    syncVoice: body.syncVoice !== false,
                    syncAgents: body.syncAgents !== false,
                    source: body.source || 'api',
                });
                return sendJson(res, 200, {
                    ok: true,
                    activeId: out.persona.id,
                    active: out.persona,
                    previousId: out.previousId,
                    personas: personaManager.listPersonas(),
                });
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (p === '/api/personas' && req.method === 'POST') {
            try {
                const body = await readJsonBody(req, 64 * 1024) || {};
                const saved = await personaManager.savePersona(body);
                return sendJson(res, 200, {
                    ok: true,
                    persona: saved,
                    activeId: personaManager.getActivePersonaId(),
                    active: personaManager.getActivePersona(),
                    personas: personaManager.listPersonas(),
                });
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        const personaResetMatch = p.match(/^\/api\/personas\/([a-zA-Z0-9_-]+)\/reset$/);
        if (personaResetMatch && req.method === 'POST') {
            try {
                const fresh = await personaManager.resetBuiltinPersona(personaResetMatch[1]);
                return sendJson(res, 200, {
                    ok: true,
                    persona: fresh,
                    activeId: personaManager.getActivePersonaId(),
                    active: personaManager.getActivePersona(),
                    personas: personaManager.listPersonas(),
                });
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        const personaItemMatch = p.match(/^\/api\/personas\/([a-zA-Z0-9_-]+)$/);
        if (personaItemMatch && req.method === 'DELETE') {
            try {
                const out = await personaManager.deletePersona(personaItemMatch[1]);
                return sendJson(res, 200, {
                    ...out,
                    active: personaManager.getActivePersona(),
                    personas: personaManager.listPersonas(),
                });
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }

        // ── AI Call: โทร/วิดีโอคอลสั่งงาน AI ด้วยเสียง (voice-call-manager.js) ──
        if (p.startsWith('/api/voice/') && await voiceCall.handle(req, res, p, url, { sendJson, readJsonBody })) return;
        // ── Personal Map OS: แผนที่ส่วนตัว (หมุด/กล้อง/ด่าน/ทริป/สแกนเส้นทาง/วางแผนออกเดินทาง) ──
        if (p.startsWith('/api/map/') && await personalMap.handle(req, res, p, url, { sendJson, readJsonBody })) return;
        if (p.startsWith('/api/pdf-studio/') && await pdfStudio.handle(req, res, p, url, { sendJson, readJsonBody, agentHub: agentHubManager })) return;
        // ── Weight Coach & Wahid Bio-Coach AI Engine ──
        if (p.startsWith('/api/health-ai/') && await healthAiCoach.handle(req, res, p, url, { sendJson, readJsonBody })) return;
        if (p.startsWith('/api/weight/') && await weightCoach.handle(req, res, p, url, { sendJson, readJsonBody })) return;
        if (p === '/weight' || p === '/weight/') return await serveStatic(req, res, '/weight.html');
        if (p === '/map' || p === '/map/') return await serveStatic(req, res, '/map.html');
        if (p === '/pdf' || p === '/pdf/' || p === '/pdf-studio' || p === '/pdf-studio/') return await serveStatic(req, res, '/pdf-studio.html');
        if (p === '/city' || p === '/city/') return await serveStatic(req, res, '/city.html');
        if (p === '/wuxia' || p === '/wuxia/') return await serveStatic(req, res, '/wuxia.html');
        if (p === '/call' || p === '/call/') return await serveStatic(req, res, '/call.html');
        if (req.method === 'GET' && p === '/api/stream/realtime') {
            return await handleRealtimeStream(req, res);
        }
        // ── Mobile Push & AI Chat Completion Notification API ─────────────────
        if (req.method === 'GET' && p === '/api/push/vapid-public-key') {
            return sendJson(res, 200, { ok: true, publicKey: pushManager.getVapidPublicKey() });
        }
        if (req.method === 'GET' && p === '/api/push/config') {
            return sendJson(res, 200, {
                ok: true,
                config: pushManager.getConfig(),
                vapidPublicKey: pushManager.getVapidPublicKey(),
                subscriptions: pushManager.listSubscriptionsSummary(),
                native: pushManager.getNativeStats(),
            });
        }
        if (req.method === 'POST' && p === '/api/push/config') {
            const body = await readJsonBody(req, 16 * 1024);
            const config = await pushManager.updateConfig(body || {});
            return sendJson(res, 200, { ok: true, config });
        }
        if (req.method === 'POST' && p === '/api/push/subscribe') {
            const body = await readJsonBody(req, 16 * 1024);
            const sub = body && body.subscription ? body.subscription : body;
            const resSub = await pushManager.subscribe(sub, {
                label: body && body.label,
                ua: req.headers['user-agent'],
            });
            return sendJson(res, 200, { ...resSub, subscriptions: pushManager.listSubscriptionsSummary() });
        }
        if (req.method === 'POST' && p === '/api/push/unsubscribe') {
            const body = await readJsonBody(req, 16 * 1024);
            const resUnsub = await pushManager.unsubscribe(body && body.endpoint);
            return sendJson(res, 200, { ...resUnsub, subscriptions: pushManager.listSubscriptionsSummary() });
        }
        if (req.method === 'POST' && p === '/api/push/test') {
            const body = await readJsonBody(req, 8 * 1024).catch(() => ({}));
            return sendJson(res, 200, await pushManager.sendTestNotification({ channel: (body && body.channel) || 'all' }));
        }
        // ── Native Android Notification Stream & Personal Health/Telemetry DB ─
        if (req.method === 'GET' && p === '/api/mobile/notifications/stream') {
            const since = Number(url.searchParams.get('since') || 0);
            const device = url.searchParams.get('device') || '';
            const hbSec = Number(url.searchParams.get('hb') || 0);
            return pushManager.handleNativeNotificationStream(req, res, { since, device, hbSec });
        }
        if (req.method === 'GET' && p === '/api/mobile/notifications') {
            const since = Number(url.searchParams.get('since') || 0);
            const limit = Number(url.searchParams.get('limit') || 30);
            return sendJson(res, 200, pushManager.listNativeNotifications({ since, limit }));
        }
        if (req.method === 'POST' && p === '/api/mobile/telemetry') {
            const body = await readJsonBody(req, 256 * 1024);
            const out = personalDb.recordTelemetry(body || {});
            if (out && out.fix) personalMap.onFix(out.fix);
            return sendJson(res, 200, { ...out, driving: personalMap.drivingHint() });
        }
        if (req.method === 'POST' && p === '/api/mobile/location') {
            // Driving Mode fast path: small batches of GPS fixes every few seconds
            const body = await readJsonBody(req, 128 * 1024);
            const out = personalDb.recordLocationFixes(body || {});
            if (out && out.fix) personalMap.onFix(out.fix);
            return sendJson(res, 200, { ...out, driving: personalMap.drivingHint() });
        }
        if (req.method === 'POST' && p === '/api/mobile/health/sync') {
            const body = await readJsonBody(req, 12 * 1024 * 1024);
            const samples = Array.isArray(body) ? body : (body && Array.isArray(body.samples) ? body.samples : []);
            return sendJson(res, 200, personalDb.ingestHealthBatch(samples));
        }
        if (req.method === 'POST' && p === '/api/mobile/bridge/reply') {
            const body = await readJsonBody(req, 16 * 1024 * 1024);
            return sendJson(res, 200, phoneBridge.handleBridgeReply(body || {}));
        }
        if (req.method === 'POST' && p === '/api/mobile/photos/sync') {
            const body = await readJsonBody(req, 8 * 1024 * 1024);
            return sendJson(res, 200, await phoneBridge.handlePhotoSyncBatch(body || {}));
        }
        if ((req.method === 'POST' || req.method === 'GET') && p === '/api/mobile/geofence/places') {
            if (req.method === 'POST') await readJsonBody(req, 64 * 1024);
            return sendJson(res, 200, { ok: true, places: mobileContext.listGeofencePlaces() });
        }
        if (req.method === 'POST' && p === '/api/mobile/geofence/event') {
            const body = await readJsonBody(req, 64 * 1024);
            const out = await mobileContext.recordGeofenceEvent(body || {});
            return sendJson(res, out.ok ? 200 : 400, out);
        }
        if (req.method === 'GET' && p === '/api/mobile/geofence/rules') {
            return sendJson(res, 200, { ok: true, rules: mobileContext.getGeofenceRules() });
        }
        if (req.method === 'PUT' && p === '/api/mobile/geofence/rules') {
            const body = await readJsonBody(req, 64 * 1024);
            const rules = Array.isArray(body) ? body : (body && Array.isArray(body.rules) ? body.rules : null);
            try {
                return sendJson(res, 200, mobileContext.setGeofenceRules(rules));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p === '/api/mobile/geofence/state') {
            return sendJson(res, 200, mobileContext.getGeofenceState());
        }
        if (req.method === 'GET' && p === '/api/mobile/geofence/events') {
            const limit = Number(url.searchParams.get('limit') || 50);
            return sendJson(res, 200, mobileContext.listGeofenceEvents({ limit }));
        }
        if (req.method === 'POST' && p === '/api/mobile/geofence/mute') {
            const body = await readJsonBody(req, 16 * 1024);
            try {
                return sendJson(res, 200, mobileContext.setPlaceMute(body && body.placeId, body && body.muted !== false));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/mobile/phone-notifications') {
            const body = await readJsonBody(req, 512 * 1024);
            return sendJson(res, 200, mobileContext.ingestPhoneNotifications(body || {}));
        }
        if (req.method === 'GET' && p === '/api/mobile/phone-notifications') {
            const limit = Number(url.searchParams.get('limit') || 50);
            const since = Number(url.searchParams.get('since') || 0);
            return sendJson(res, 200, mobileContext.listPhoneNotifications({ limit, since }));
        }
        if (req.method === 'POST' && p === '/api/mobile/share') {
            const body = await readJsonBody(req, 20 * 1024 * 1024);
            const out = mobileContext.saveShare(body || {});
            return sendJson(res, out.ok ? 200 : 400, out);
        }
        if (req.method === 'GET' && p.startsWith('/api/mobile/share/')) {
            let shareId = '';
            try {
                shareId = decodeURIComponent(p.slice('/api/mobile/share/'.length));
            } catch (_) {
                return sendJson(res, 400, { ok: false, error: 'Invalid share id' });
            }
            const out = mobileContext.getShare(shareId);
            return sendJson(res, out.ok ? 200 : 404, out);
        }
        if (req.method === 'POST' && p === '/api/mobile/scale-ble') {
            const body = await readJsonBody(req, 64 * 1024);
            const out = weightCoach.ingestScaleBlePayload(body || {});
            if (out && Array.isArray(out.weights)) {
                for (const w of out.weights) {
                    weightCoach.notify({ title: `⚖️ เครื่องชั่งบันทึกแล้ว ${w.kg} กก.`, text: `บันทึกน้ำหนัก ${w.kg} กก. จากเครื่องชั่ง Xiaomi S400 ผ่านมือถืออัตโนมัติแล้ว`, tag: 'wl-scale' });
                    if (typeof weightCoach.fireWeightHook === 'function') weightCoach.fireWeightHook(w);
                }
            }
            return sendJson(res, out && out.ok ? 200 : 400, out);
        }
        if (req.method === 'GET' && p === '/api/mobile/app-update') {
            const dlDir = path.join(PUBLIC_DIR, 'downloads');
            const items = [];
            try {
                const entries = await fsp.readdir(dlDir);
                for (const name of entries) {
                    const m = name.match(/^Homelab-v(\d+)\.(\d+)\.(\d+)\.apk$/i);
                    if (!m) continue;
                    const full = path.join(dlDir, name);
                    const st = await fsp.stat(full).catch(() => null);
                    if (!st || !st.isFile() || st.size < 1024 * 1024) continue;
                    const major = Number(m[1]);
                    const minor = Number(m[2]);
                    const patch = Number(m[3]);
                    items.push({
                        version: `${major}.${minor}.${patch}`,
                        major,
                        minor,
                        patch,
                        fileName: name,
                        downloadPath: `/downloads/${encodeURIComponent(name)}`,
                        sizeBytes: st.size,
                        updatedAt: st.mtime.toISOString(),
                    });
                }
            } catch (_) {}
            items.sort((a, b) => (b.major - a.major) || (b.minor - a.minor) || (b.patch - a.patch));
            const latest = items[0] || null;
            return sendJson(res, 200, {
                ok: true,
                latestVersion: latest ? latest.version : null,
                fileName: latest ? latest.fileName : null,
                downloadPath: latest ? latest.downloadPath : null,
                sizeBytes: latest ? latest.sizeBytes : 0,
                updatedAt: latest ? latest.updatedAt : null,
                versions: items.map(({ version, fileName, downloadPath, sizeBytes, updatedAt }) => ({
                    version,
                    fileName,
                    downloadPath,
                    sizeBytes,
                    updatedAt,
                })),
            });
        }
        if (p === '/health' || p === '/health/') {
            return await serveStatic(req, res, '/health.html');
        }
        if (req.method === 'GET' && p === '/api/personal/overview') {
            res.setHeader('Cache-Control', 'no-store');
            return sendJson(res, 200, {
                ...personalDb.buildOverview(),
                nativePush: pushManager.getNativeStats(),
                phoneBridge: phoneBridge.getStatus(),
            });
        }
        if (req.method === 'GET' && p === '/api/personal/profile') {
            return sendJson(res, 200, { ok: true, profile: personalDb.getProfile() });
        }
        if (req.method === 'POST' && p === '/api/personal/profile') {
            const body = await readJsonBody(req, 32 * 1024);
            return sendJson(res, 200, { ok: true, profile: personalDb.updateProfile(body || {}) });
        }
        if (req.method === 'GET' && p === '/api/personal/telemetry') {
            const hours = Number(url.searchParams.get('hours') || 24);
            const limit = Number(url.searchParams.get('limit') || 200);
            return sendJson(res, 200, { ok: true, rows: personalDb.getTelemetryHistory({ hours, limit }) });
        }
        if (req.method === 'GET' && p === '/api/personal/speed') {
            res.setHeader('Cache-Control', 'no-store');
            const limit = Number(url.searchParams.get('limit') || 25);
            const maxAccuracyM = Number(url.searchParams.get('maxAccuracyM') || 150);
            const staleSec = Number(url.searchParams.get('staleSec') || 300);
            const filterJitter = url.searchParams.get('raw') !== '1';
            const includeGeocode = url.searchParams.get('geocode') === '1';
            const spd = personalDb.getRealtimeGpsSpeed({ limit, maxAccuracyM, staleSec, filterJitter });
            if (spd && spd.ok && spd.toPoint && typeof personalDb.enrichLocationContext === 'function') {
                const ctx = await personalDb.enrichLocationContext({
                    lat: spd.toPoint.lat,
                    lng: spd.toPoint.lng,
                    bearingDeg: spd.bearingDeg,
                    speedKmh: spd.speedKmh,
                    includeGeocode,
                }).catch(() => ({}));
                Object.assign(spd, ctx);
            }
            return sendJson(res, 200, spd);
        }
        if (req.method === 'GET' && p === '/api/personal/travel') {
            res.setHeader('Cache-Control', 'no-store');
            const date = url.searchParams.get('date') || '';
            return sendJson(res, 200, personalDb.getTravelLog({ date }));
        }
        if (req.method === 'GET' && p === '/api/personal/geocode') {
            const lat = Number(url.searchParams.get('lat'));
            const lng = Number(url.searchParams.get('lng'));
            const out = await personalDb.reverseGeocode(lat, lng);
            return sendJson(res, out.ok ? 200 : 400, out);
        }
        if (req.method === 'GET' && p === '/api/personal/health') {
            const metric = url.searchParams.get('metric') || '';
            const days = Number(url.searchParams.get('days') || 7);
            const limit = Number(url.searchParams.get('limit') || 500);
            return sendJson(res, 200, { ok: true, rows: personalDb.queryHealthSamples({ metric, days, limit }) });
        }
        if (req.method === 'GET' && p === '/api/personal/devices') {
            return sendJson(res, 200, { ok: true, devices: personalDb.listDevices() });
        }
        if (req.method === 'POST' && p === '/api/personal/devices') {
            const body = await readJsonBody(req, 32 * 1024);
            return sendJson(res, 200, { ok: true, device: personalDb.upsertDevice(body || {}) });
        }
        // ── Saved Places (Geofencing / Named Places) ─────────────────────────
        if (req.method === 'GET' && p === '/api/personal/places') {
            return sendJson(res, 200, { ok: true, places: personalDb.listSavedPlaces() });
        }
        if (req.method === 'POST' && p === '/api/personal/places') {
            try {
                const body = await readJsonBody(req, 32 * 1024);
                const place = personalDb.upsertSavedPlace(body || {});
                return sendJson(res, 200, { ok: true, place, places: personalDb.listSavedPlaces() });
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'DELETE' && p === '/api/personal/places') {
            const id = url.searchParams.get('id') || '';
            let targetId = id;
            if (!targetId) {
                const body = await readJsonBody(req, 8 * 1024).catch(() => ({}));
                targetId = (body && body.id) || '';
            }
            const out = personalDb.deleteSavedPlace(targetId);
            return sendJson(res, out.ok ? 200 : 400, { ...out, places: personalDb.listSavedPlaces() });
        }
        // ── Phone Bridge, Photo Memory Index & Backup Status ─────────────────
        if (req.method === 'GET' && p === '/api/personal/phone/status') {
            res.setHeader('Cache-Control', 'no-store');
            return sendJson(res, 200, phoneBridge.getStatus());
        }
        if (req.method === 'POST' && p === '/api/personal/phone/battery-diag') {
            // Live charger diagnostics from the Android app (real W, negotiated V×A, plug flapping, sysfs)
            const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
            const rawSec = Number(body && body.seconds);
            const seconds = Number.isFinite(rawSec) && rawSec > 0 ? Math.min(Math.max(rawSec, 2), 90) : 20;
            const out = await phoneBridge.callPhone('battery.diag', { seconds, sysfs: !(body && body.sysfs === false) }, {
                timeoutMs: (seconds + 20) * 1000,
                caller: (body && body.caller) || 'web',
                source: 'battery',
            });
            return sendJson(res, out && out.ok ? 200 : 502, out);
        }
        if (req.method === 'POST' && p === '/api/personal/health/sync-now') {
            // Trigger live Health Connect sync on the connected Homelab Android app (v1.10.1+)
            const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
            const rawDays = Number(body && body.daysBack);
            const daysBack = Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(Math.round(rawDays), 14) : 2;
            const out = await phoneBridge.callPhone('health.sync', { daysBack }, {
                timeoutMs: 28000,
                caller: (body && body.caller) || 'web',
                source: 'health',
            });
            const overview = personalDb.buildOverview();
            const needsAppUpdate = !!(out && !out.ok && /ไม่รู้จักคำสั่ง\s+health\.sync/i.test(String(out.error || '')));
            return sendJson(res, out && out.ok ? 200 : (needsAppUpdate ? 426 : 502), {
                ok: !!(out && out.ok),
                needsAppUpdate,
                phone: out,
                today: overview.today,
                error: needsAppUpdate
                    ? 'แอป Homelab บนมือถือยังเป็นรุ่นเก่า — กรุณาอัปเดตเป็น v1.10.1 ขึ้นไปเพื่อรองรับการซิงก์ก้าวเดินสดและแก้บั๊ก 1,000 แถว'
                    : (out && !out.ok ? out.error : undefined),
            });
        }
        if (req.method === 'POST' && p === '/api/personal/scale/boost') {
            // Trigger 60s high-sensitivity BLE scan on the connected Homelab Android app (v1.11.2+)
            const body = await readJsonBody(req, 8 * 1024).catch(() => ({}));
            const rawSec = Number(body && body.seconds);
            const seconds = Number.isFinite(rawSec) && rawSec >= 10 ? Math.min(Math.round(rawSec), 180) : 60;
            const out = await phoneBridge.callPhone('scale.boost', { seconds }, {
                timeoutMs: 15000,
                caller: (body && body.caller) || 'web',
                source: 'scale',
            });
            const needsAppUpdate = !!(out && !out.ok && /ไม่รู้จักคำสั่ง\s+scale\.boost/i.test(String(out.error || '')));
            return sendJson(res, out && out.ok ? 200 : (needsAppUpdate ? 426 : 502), {
                ok: !!(out && out.ok),
                needsAppUpdate,
                phone: out,
                ble: weightCoach.scaleBleStatus ? weightCoach.scaleBleStatus() : null,
                error: needsAppUpdate
                    ? 'แอป Homelab บนมือถือยังเป็นรุ่นเก่า — กรุณาอัปเดตเป็น v1.11.2 ขึ้นไปเพื่อเปิดสแกนเครื่องชั่ง S400 แบบไม่หลับ + ปุ่มเร่งสแกนสด'
                    : (out && !out.ok ? out.error : undefined),
            });
        }
        if (req.method === 'GET' && p === '/api/personal/phone/audit') {
            const limit = Number(url.searchParams.get('limit') || 40);
            return sendJson(res, 200, { ok: true, items: personalDb.listPhoneAccessAudit({ limit }) });
        }
        if (req.method === 'GET' && p === '/api/personal/phone/photos/index') {
            const items = personalDb.searchIndexedPhotos({
                query: url.searchParams.get('q') || '',
                dateFrom: url.searchParams.get('dateFrom') || '',
                dateTo: url.searchParams.get('dateTo') || '',
                bucket: url.searchParams.get('bucket') || '',
                hasPhone: url.searchParams.get('hasPhone') === '1',
                limit: Number(url.searchParams.get('limit') || 30),
            });
            return sendJson(res, 200, { ok: true, stats: personalDb.getPhotoIndexStats(), items });
        }
        if (req.method === 'POST' && p === '/api/personal/phone/photos/search') {
            const body = await readJsonBody(req, 64 * 1024).catch(() => ({}));
            return sendJson(res, 200, await phoneBridge.smartSearchPhotos({ ...(body || {}), caller: (body && body.caller) || 'web' }));
        }
        if (req.method === 'POST' && p === '/api/personal/phone/photos/inspect') {
            const body = await readJsonBody(req, 64 * 1024).catch(() => ({}));
            const out = await phoneBridge.inspectPhoto((body && body.mediaId) || '', {
                question: (body && body.question) || '',
                caller: (body && body.caller) || 'web',
            });
            return sendJson(res, out.ok ? 200 : 400, out);
        }
        if (req.method === 'POST' && p === '/api/personal/phone/search') {
            const body = await readJsonBody(req, 64 * 1024).catch(() => ({}));
            return sendJson(res, 200, await phoneBridge.searchPhoneData({ ...(body || {}), caller: (body && body.caller) || 'web' }));
        }
        if (req.method === 'GET' && p === '/api/personal/backup/status') {
            return sendJson(res, 200, phoneBridge.getBackupStatus());
        }
        if (p === '/api/summary') {
            return sendJson(res, 200, await buildSummary({ view: url.searchParams.get('view') || '' }));
        }
        if (req.method === 'GET' && p === '/api/overview') {
            res.setHeader('Cache-Control', 'no-store');
            return sendJson(res, 200, await overviewManager.getOverview({ force: url.searchParams.get('force') === '1' }));
        }
        if (req.method === 'POST' && p === '/api/overview/seen') {
            let body;
            try {
                body = await readJsonBody(req, 64 * 1024);
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message || 'Invalid JSON payload' });
            }
            try {
                return sendJson(res, 200, await overviewManager.markVideoSeen(body));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (p === '/api/energy') {
            return sendJson(res, 200, await cached('energy', 6000, energyMetrics));
        }
        if (p === '/api/energy/live') {
            return sendJson(res, 200, await cached('energy-live', 4000, () => energyHistoryCmd(['live'])));
        }
        if (p === '/api/energy/history') {
            const rng = ENERGY_RANGES.includes(url.searchParams.get('range')) ? url.searchParams.get('range') : '24h';
            const args = ['history', '--range', rng];
            const st = parseInt(url.searchParams.get('start'), 10), en = parseInt(url.searchParams.get('end'), 10);
            if (st > 0 && en > st && en - st <= 120 * 86400) args.push('--start', String(st), '--end', String(en));
            return sendJson(res, 200, await cached('energy-hist:' + args.join(' '), 60000, () => energyHistoryCmd(args)));
        }
        if (p === '/energy' || p === '/energy/') {
            return await serveStatic(req, res, '/energy.html');
        }
        if (p === '/api/health') {
            return sendJson(res, 200, { ok: true, uptimeSec: Math.round(process.uptime()) });
        }
        if (p === '/api/doctor/status' && req.method === 'GET') {
            const sess = await currentSession(req);
            const remote = req.socket && req.socket.remoteAddress;
            const isLocalDirect = !req.headers['x-forwarded-for'] && ['127.0.0.1', '::1', '::ffff:127.0.0.1', '172.17.0.1', '::ffff:172.17.0.1'].includes(remote);
            if (!isLocalDirect && (!sess || resolveRole(sess) !== 'admin')) {
                return sendJson(res, 403, { ok: false, error: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
            }
            res.setHeader('Cache-Control', 'no-store');
            return sendJson(res, 200, await doctorManager.getStatus());
        }
        if (p === '/api/doctor/run' && req.method === 'POST') {
            const sess = await currentSession(req);
            const remote = req.socket && req.socket.remoteAddress;
            const isLocalDirect = !req.headers['x-forwarded-for'] && ['127.0.0.1', '::1', '::ffff:127.0.0.1', '172.17.0.1', '::ffff:172.17.0.1'].includes(remote);
            if (!isLocalDirect && (!sess || resolveRole(sess) !== 'admin')) {
                return sendJson(res, 403, { ok: false, error: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
            }
            let body = {};
            try {
                body = (await readJsonBody(req, 32 * 1024)) || {};
            } catch (_) {
                body = {};
            }
            const result = await doctorManager.runDoctor({
                dryRun: Boolean(body.dryRun),
                aiAlways: Boolean(body.aiAlways),
                noAi: Boolean(body.noAi),
                notify: body.notify !== false,
                notifyAlways: Boolean(body.notifyAlways),
            }, () => {
                cache.clear();
            });
            return sendJson(res, 200, result);
        }
        if (req.method === 'POST' && p.startsWith('/api/containers/')) {
            const [, , , name, action] = p.split('/');
            return sendJson(res, 200, await dockerAction(decodeURIComponent(name), action));
        }
        if (req.method === 'POST' && p.startsWith('/api/pm2/')) {
            const [, , , name, action] = p.split('/');
            return sendJson(res, 200, await pm2Action(decodeURIComponent(name), action));
        }
        if (req.method === 'POST' && p === '/api/tailscale/action') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, await tailscaleAction(body));
        }
        if (req.method === 'GET' && p === '/api/tailscale/duplicates') {
            const [groups, hasKey, creds] = await Promise.all([
                fetchTailscaleDuplicateGroups(),
                hasTailscaleCreds(),
                readTailscaleCreds(),
            ]);
            return sendJson(res, 200, {
                ok: true,
                groups,
                hasApiKey: hasKey,
                autoCleanup: {
                    enabled: /^(on|1|true|yes)$/i.test(creds.autoCleanup),
                    plan: tailscaleCleanup.planAutoCleanup(groups),
                    ...tailscaleAutoState,
                },
            });
        }
        if (req.method === 'POST' && p === '/api/tailscale/auto-cleanup') {
            return sendJson(res, 200, { ok: true, ...(await runTailscaleAutoCleanup({ reason: 'manual' })) });
        }
        if (req.method === 'POST' && p === '/api/tailscale/cleanup') {
            let body;
            try {
                body = (await readJsonBody(req)) || {};
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message || 'Invalid JSON payload' });
            }
            if (body.ids !== undefined && !Array.isArray(body.ids)) {
                return sendJson(res, 400, { ok: false, error: 'ids ต้องเป็น array' });
            }
            const inputIds = Array.isArray(body.ids) ? body.ids : [];
            const dryRun = body.dryRun !== false;

            const groups = await fetchTailscaleDuplicateGroups();
            const candidateSet = new Set();
            for (const g of groups) {
                for (const c of (g.candidates || [])) {
                    candidateSet.add(c.id);
                }
            }

            const validIds = [];
            const seenIds = new Set();
            const invalidIds = [];
            for (const rawId of inputIds) {
                if (typeof rawId !== 'string' || !rawId.trim()) {
                    invalidIds.push(String(rawId));
                    continue;
                }
                const id = rawId.trim();
                if (!candidateSet.has(id)) {
                    invalidIds.push(id);
                    continue;
                }
                if (!seenIds.has(id)) {
                    seenIds.add(id);
                    validIds.push(id);
                }
            }

            if (invalidIds.length > 0) {
                return sendJson(res, 400, {
                    ok: false,
                    error: `พบอุปกรณ์ที่ไม่อยู่ในรายการ candidate ที่ลบได้: ${invalidIds.join(', ')}`,
                    invalidIds,
                });
            }

            const wouldDelete = validIds.filter((id) => candidateSet.has(id));
            if (dryRun) {
                return sendJson(res, 200, { ok: true, dryRun: true, wouldDelete });
            }

            const apiKey = await getTailscaleApiKey();
            if (!apiKey) {
                return sendJson(res, 400, { ok: false, error: 'ยังไม่ได้ตั้ง TAILSCALE_OAUTH_CLIENT_ID/SECRET หรือ TAILSCALE_API_KEY ใน .env' });
            }

            const results = await tailscaleCleanup.deleteDevices(wouldDelete, { apiKey });
            cache.delete('tailscale');
            const deletedCount = results.filter((r) => r.ok).length;
            log(`[tailscale-cleanup] deleted ${deletedCount}/${results.length} duplicate device(s)`);
            const failed = results.filter((r) => !r.ok);
            return sendJson(res, 200, {
                ok: failed.length === 0,
                dryRun: false,
                deletedCount,
                results,
                ...(failed.length > 0 ? { error: failed.map((r) => `${r.id}: ${r.error || r.status}`).join('; ') } : {}),
            });
        }
        if (req.method === 'POST' && p === '/api/tailscale/test-target') {
            const body = await readJsonBody(req);
            const normalizedTarget = normalizeTargetUrl(body.target);
            const r = await probeProxyTarget(normalizedTarget);
            return sendJson(res, 200, { ok: true, normalizedTarget, ...r });
        }
        if (p === '/api/ports') {
            return sendJson(res, 200, await cached('ports', 15000, portManagerStatus));
        }
        if (req.method === 'POST' && p === '/api/ports/action') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, await portManagerAction(body));
        }
        if (req.method === 'POST' && p === '/api/terminal/exec') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, await terminalExec(body));
        }
        if (p === '/terminal' || p === '/terminal/') {
            return await serveStatic(req, res, '/terminal.html');
        }
        if (p === '/quota' || p === '/quota/') {
            return await serveStatic(req, res, '/quota.html');
        }
        if (p === '/cron' || p === '/cron/') {
            return await serveStatic(req, res, '/cron.html');
        }
        if (p === '/applications' || p === '/applications/') {
            return await serveStatic(req, res, '/applications.html');
        }
        if (p === '/settings' || p === '/settings/') {
            return await serveStatic(req, res, '/settings.html');
        }
        if (await assetVaultManager.handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic })) {
            return;
        }
        if (await googleKeepManager.handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic })) {
            return;
        }
        if (await skillsManager.handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic })) {
            return;
        }
        if (await colabVideoManager.handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic })) {
            return;
        }
        // ── Novel Studio: นิยายอังกฤษ → แปลไทยแบบเอาอรรถรส → นิยายเสียง → YouTube (novel-studio-manager.js) ──
        if (await novelStudioManager.handleRequest(req, res, url, { readJsonBody, sendJson, serveStatic })) {
            return;
        }
        if (p === '/lab-browser' || p === '/lab-browser/') {
            return await serveStatic(req, res, '/lab-browser.html');
        }
        if (p === '/games' || p === '/games/') {
            return await serveStatic(req, res, '/games.html');
        }
        if (p === '/bg-remove' || p === '/bg-remove/') {
            return await serveStatic(req, res, '/bg-remove.html');
        }
        if (req.method === 'GET' && p === '/api/bg-remove/status') {
            return sendJson(res, 200, await bgRemoveManager.getStatus());
        }
        if (req.method === 'POST' && p === '/api/bg-remove/upload') {
            const body = await readJsonBody(req, 24 * 1024 * 1024);
            try {
                const r = await bgRemoveManager.saveUpload(body.dataUrl, body.filename);
                return sendJson(res, 200, r);
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/bg-remove/process') {
            const body = await readJsonBody(req, 256 * 1024);
            try {
                const r = await bgRemoveManager.runJob(body);
                return sendJson(res, 200, r);
            } catch (err) {
                const status = err.statusCode || 400;
                return sendJson(res, status, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/bg-remove/abort') {
            return sendJson(res, 200, bgRemoveManager.abortActive());
        }
        if (req.method === 'GET' && p.startsWith('/api/bg-remove/file/')) {
            const rel = p.slice('/api/bg-remove/file/'.length);
            const info = await bgRemoveManager.resolveSafeFile(rel);
            if (!info) return sendJson(res, 404, { error: 'File not found' });
            const data = await fsp.readFile(info.filePath);
            const headers = {
                'Content-Type': info.mime,
                'Cache-Control': 'private, max-age=3600',
            };
            if (url.searchParams.get('download') === '1') {
                headers['Content-Disposition'] = `attachment; filename="${info.filename.replace(/"/g, '')}"`;
            }
            res.writeHead(200, headers);
            res.end(data);
            return;
        }
        if (p === '/video-studio' || p === '/video-studio/') {
            return await serveStatic(req, res, '/video-studio.html');
        }
        // ── Google Flow Video Factory (/flow-factory & /api/flow-factory/*) ──
        if (p === '/flow-factory' || p === '/flow-factory/') {
            return await serveStatic(req, res, '/flow-factory.html');
        }
        if (p.startsWith('/api/flow-factory/')) {
            const sub = p.slice('/api/flow-factory/'.length);
            try {
                if (req.method === 'GET' && sub === 'status') {
                    return sendJson(res, 200, await flowFactoryManager.getStatus());
                }
                if (req.method === 'POST' && sub === 'jobs/cancel') {
                    return sendJson(res, 200, flowFactoryManager.cancelActiveJob());
                }
                if (req.method === 'POST' && sub === 'credits/refresh') {
                    return sendJson(res, 200, await flowFactoryManager.refreshCredits());
                }
                if (req.method === 'GET' && sub === 'characters') {
                    return sendJson(res, 200, { ok: true, characters: await flowFactoryManager.listCharacters() });
                }
                if (req.method === 'POST' && sub === 'characters') {
                    const body = await readJsonBody(req, 24 * 1024 * 1024);
                    return sendJson(res, 200, { ok: true, character: await flowFactoryManager.createCharacter(body) });
                }
                if (sub.startsWith('characters/')) {
                    const rest = sub.slice('characters/'.length);
                    if (req.method === 'POST' && rest.endsWith('/generate-sheets')) {
                        const cid = rest.slice(0, -'/generate-sheets'.length);
                        const body = await readJsonBody(req, 256 * 1024);
                        return sendJson(res, 200, await flowFactoryManager.generateCharacterSheets(cid, body));
                    }
                    if (req.method === 'PATCH' && !rest.includes('/')) {
                        const body = await readJsonBody(req, 24 * 1024 * 1024);
                        return sendJson(res, 200, { ok: true, character: await flowFactoryManager.updateCharacter(rest, body) });
                    }
                    if (req.method === 'DELETE' && !rest.includes('/')) {
                        return sendJson(res, 200, await flowFactoryManager.deleteCharacter(rest));
                    }
                }
                if (req.method === 'GET' && sub === 'products') {
                    return sendJson(res, 200, { ok: true, products: await flowFactoryManager.listProducts() });
                }
                if (req.method === 'POST' && sub === 'products') {
                    const body = await readJsonBody(req, 24 * 1024 * 1024);
                    return sendJson(res, 200, { ok: true, product: await flowFactoryManager.createProduct(body) });
                }
                if (sub.startsWith('products/')) {
                    const rest = sub.slice('products/'.length);
                    if (req.method === 'POST' && rest.endsWith('/clean-ref')) {
                        const pid = rest.slice(0, -'/clean-ref'.length);
                        return sendJson(res, 200, await flowFactoryManager.cleanProductRef(pid));
                    }
                    if (req.method === 'PATCH' && !rest.includes('/')) {
                        const body = await readJsonBody(req, 24 * 1024 * 1024);
                        return sendJson(res, 200, { ok: true, product: await flowFactoryManager.updateProduct(rest, body) });
                    }
                    if (req.method === 'DELETE' && !rest.includes('/')) {
                        return sendJson(res, 200, await flowFactoryManager.deleteProduct(rest));
                    }
                }
                if (req.method === 'GET' && sub === 'projects') {
                    return sendJson(res, 200, { ok: true, projects: await flowFactoryManager.listProjects() });
                }
                if (req.method === 'POST' && sub === 'projects') {
                    const body = await readJsonBody(req, 2 * 1024 * 1024);
                    return sendJson(res, 200, { ok: true, project: await flowFactoryManager.createProject(body) });
                }
                if (sub.startsWith('projects/')) {
                    const rest = sub.slice('projects/'.length);
                    if (req.method === 'POST' && rest.endsWith('/run-all')) {
                        const jid = rest.slice(0, -'/run-all'.length);
                        const body = await readJsonBody(req, 2 * 1024 * 1024);
                        return sendJson(res, 200, await flowFactoryManager.startProjectFullPipeline(jid, body));
                    }
                    if (req.method === 'POST' && rest.endsWith('/dry-run')) {
                        const jid = rest.slice(0, -'/dry-run'.length);
                        return sendJson(res, 200, await flowFactoryManager.runProjectDryRun(jid));
                    }
                    if (req.method === 'POST' && rest.endsWith('/generate')) {
                        const jid = rest.slice(0, -'/generate'.length);
                        const body = await readJsonBody(req, 256 * 1024);
                        return sendJson(res, 200, await flowFactoryManager.runProjectGenerate(jid, body));
                    }
                    if (req.method === 'POST' && rest.endsWith('/extend-dry-run')) {
                        const jid = rest.slice(0, -'/extend-dry-run'.length);
                        const body = await readJsonBody(req, 256 * 1024);
                        return sendJson(res, 200, await flowFactoryManager.runProjectExtend(jid, body, true));
                    }
                    if (req.method === 'POST' && rest.endsWith('/extend')) {
                        const jid = rest.slice(0, -'/extend'.length);
                        const body = await readJsonBody(req, 256 * 1024);
                        return sendJson(res, 200, await flowFactoryManager.runProjectExtend(jid, body, false));
                    }
                    if (req.method === 'POST' && rest.endsWith('/post-produce')) {
                        const jid = rest.slice(0, -'/post-produce'.length);
                        const body = await readJsonBody(req, 512 * 1024);
                        return sendJson(res, 200, await flowFactoryManager.postProduceProject(jid, body));
                    }
                    if (req.method === 'PATCH' && !rest.includes('/')) {
                        const body = await readJsonBody(req, 2 * 1024 * 1024);
                        return sendJson(res, 200, { ok: true, project: await flowFactoryManager.updateProject(rest, body) });
                    }
                    if (req.method === 'DELETE' && !rest.includes('/')) {
                        return sendJson(res, 200, await flowFactoryManager.deleteProject(rest));
                    }
                }
                if (req.method === 'GET' && sub === 'ports') {
                    return sendJson(res, 200, { ok: true, ports: await flowFactoryManager.listPorts() });
                }
                if (req.method === 'POST' && sub === 'ports') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, { ok: true, port: await flowFactoryManager.savePort(body) });
                }
                if (req.method === 'POST' && sub === 'publish/caption') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, await flowFactoryManager.generateCommerceCaption(body));
                }
                if (req.method === 'POST' && sub === 'publish/dispatch') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, await flowFactoryManager.dispatchPublish(body));
                }
                if ((req.method === 'GET' || req.method === 'HEAD') && sub.startsWith('file/')) {
                    const rel = sub.slice('file/'.length);
                    const info = await flowFactoryManager.resolveSafeFile(rel);
                    if (!info) return sendJson(res, 404, { ok: false, error: 'File not found' });
                    const range = req.headers.range;
                    const baseHeaders = {
                        'Content-Type': info.mime,
                        'Accept-Ranges': 'bytes',
                        'Cache-Control': 'private, max-age=300',
                    };
                    if (url.searchParams.get('download') === '1') {
                        baseHeaders['Content-Disposition'] = `attachment; filename="${info.filename.replace(/"/g, '')}"`;
                    }
                    if (range && info.size > 0) {
                        const m = /bytes=(\d*)-(\d*)/.exec(range);
                        const start = m && m[1] ? parseInt(m[1], 10) : 0;
                        const end = m && m[2] ? Math.min(parseInt(m[2], 10), info.size - 1) : info.size - 1;
                        if (start > end || start >= info.size) {
                            res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
                            res.end();
                            return;
                        }
                        res.writeHead(206, {
                            ...baseHeaders,
                            'Content-Range': `bytes ${start}-${end}/${info.size}`,
                            'Content-Length': (end - start) + 1,
                        });
                        if (req.method === 'HEAD') { res.end(); return; }
                        fs.createReadStream(info.filePath, { start, end }).pipe(res);
                        return;
                    }
                    res.writeHead(200, { ...baseHeaders, 'Content-Length': info.size });
                    if (req.method === 'HEAD') { res.end(); return; }
                    fs.createReadStream(info.filePath).pipe(res);
                    return;
                }
                return sendJson(res, 404, { ok: false, error: 'Flow Factory endpoint not found' });
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
            }
        }
        if (p === '/video-studio-legacy' || p === '/video-studio-legacy/') {
            return await serveStatic(req, res, '/video-studio-legacy.html');
        }
        // ── Video Factory OS (/api/video-studio/factory/*) ────────────────────
        if (p.startsWith('/api/video-studio/factory/')) {
            const sub = p.slice('/api/video-studio/factory/'.length);
            const parts = sub.split('/').filter(Boolean);
            if (req.method !== 'GET') cache.delete('video-factory-state');
            try {
                if (req.method === 'GET' && sub === 'state') {
                    const isCompact = url.searchParams.get('compact') === '1';
                    const fullState = await cached('video-factory-state', 4000, async () => {
                        const geminiCredit = await geminiManager.getGeminiCredit().catch(() => null);
                        return videoFactoryManager.getFactoryState({
                            agentHubManager,
                            socialPublishManager,
                            geminiCredit,
                        });
                    });
                    return sendJson(res, 200, isCompact ? compactFactoryState(fullState) : fullState);
                }
                if (req.method === 'GET' && sub === 'workers') {
                    return sendJson(res, 200, await videoFactoryManager.getWorkersSummary(agentHubManager));
                }
                if (req.method === 'GET' && sub === 'analytics') {
                    const geminiCredit = await geminiManager.getGeminiCredit().catch(() => null);
                    return sendJson(res, 200, await videoFactoryManager.getAnalytics({
                        socialPublishManager,
                        geminiCredit,
                    }));
                }
                if (req.method === 'GET' && sub === 'prefs') {
                    return sendJson(res, 200, { ok: true, prefs: await videoFactoryManager.getPrefs() });
                }
                if (req.method === 'PUT' && sub === 'prefs') {
                    const body = await readJsonBody(req, 64 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.updatePrefs(body || {}));
                }
                if (req.method === 'POST' && sub === 'favorites/toggle') {
                    const body = await readJsonBody(req, 16 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.toggleFavoriteStyle(body?.styleId));
                }
                if (req.method === 'POST' && sub === 'orders') {
                    const body = await readJsonBody(req, 512 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.submitOrder(body || {}));
                }
                if (req.method === 'POST' && sub === 'pump') {
                    return sendJson(res, 200, await videoFactoryManager.pumpQueue());
                }
                if (req.method === 'GET' && sub === 'lines') {
                    return sendJson(res, 200, await videoFactoryManager.listLines());
                }
                if (req.method === 'POST' && sub === 'lines') {
                    const body = await readJsonBody(req, 64 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.saveLine(body || {}));
                }
                if (parts[0] === 'lines' && parts.length === 3 && parts[2] === 'toggle' && req.method === 'POST') {
                    return sendJson(res, 200, await videoFactoryManager.toggleLine(parts[1]));
                }
                if (parts[0] === 'lines' && parts.length === 3 && parts[2] === 'run' && req.method === 'POST') {
                    const body = await readJsonBody(req, 64 * 1024).catch(() => ({}));
                    return sendJson(res, 200, await videoFactoryManager.triggerLine(parts[1], body || {}));
                }
                if (parts[0] === 'lines' && parts.length === 2 && req.method === 'DELETE') {
                    return sendJson(res, 200, await videoFactoryManager.deleteLine(parts[1]));
                }
                if (parts[0] === 'jobs' && parts.length === 3 && parts[2] === 'qc' && req.method === 'POST') {
                    const body = await readJsonBody(req, 32 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.setJobQC(parts[1], body || {}));
                }
                if (parts[0] === 'jobs' && parts.length === 3 && parts[2] === 'revise' && req.method === 'POST') {
                    const body = await readJsonBody(req, 64 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.reviseJobWithAI(parts[1], body || {}));
                }
                if (req.method === 'GET' && sub === 'topics') {
                    return sendJson(res, 200, await videoFactoryManager.getTopicQueue());
                }
                if (req.method === 'POST' && sub === 'topics/add') {
                    const body = await readJsonBody(req, 64 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.addManualTopic(body?.slot, body || {}));
                }
                if (req.method === 'POST' && sub === 'topics/refill') {
                    const body = await readJsonBody(req, 32 * 1024).catch(() => ({}));
                    return sendJson(res, 200, await videoFactoryManager.refillTopics(body?.slot || 'all', { useAi: body?.useAi !== false }));
                }
                if (parts[0] === 'topics' && parts[1] === 'restore' && parts.length === 3 && req.method === 'POST') {
                    return sendJson(res, 200, await videoFactoryManager.restoreRejectedTopic(parts[2]));
                }
                if (parts[0] === 'topics' && parts.length === 4 && parts[3] === 'reject' && req.method === 'POST') {
                    const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
                    return sendJson(res, 200, await videoFactoryManager.rejectTopic(parts[1], parts[2], body?.reason || ''));
                }
                if (parts[0] === 'topics' && parts.length === 4 && parts[3] === 'promote' && req.method === 'POST') {
                    return sendJson(res, 200, await videoFactoryManager.promoteTopic(parts[1], parts[2]));
                }
                if (parts[0] === 'topics' && parts.length === 4 && parts[3] === 'move' && req.method === 'POST') {
                    const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
                    return sendJson(res, 200, await videoFactoryManager.moveTopic(parts[1], parts[2], body?.direction || 'up'));
                }
                if (parts[0] === 'topics' && parts.length === 3 && req.method === 'PUT') {
                    const body = await readJsonBody(req, 64 * 1024);
                    return sendJson(res, 200, await videoFactoryManager.updateTopic(parts[1], parts[2], body || {}));
                }
                return sendJson(res, 404, { ok: false, error: 'Video Factory route not found' });
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        // ── Social Publish Hub Option C (/api/video-studio/social/*) ──────────
        if (p.startsWith('/api/video-studio/social/')) {
            const sub = p.slice('/api/video-studio/social/'.length);
            const parts = sub.split('/').filter(Boolean);
            try {
                if (req.method === 'GET' && sub === 'adapters') {
                    return sendJson(res, 200, await socialPublishManager.listAdapters());
                }
                if (req.method === 'GET' && sub === 'queue') {
                    const jobId = url.searchParams.get('jobId') || null;
                    const limit = url.searchParams.get('limit') || 100;
                    return sendJson(res, 200, await socialPublishManager.listQueue({ jobId, limit }));
                }
                if (req.method === 'GET' && sub === 'calendar') {
                    const days = url.searchParams.get('days') || 7;
                    return sendJson(res, 200, await socialPublishManager.getCalendar(days));
                }
                if (req.method === 'POST' && sub === 'caption-pack') {
                    const body = await readJsonBody(req, 64 * 1024);
                    return sendJson(res, 200, await socialPublishManager.generateCaptionPack(body?.jobId, body || {}));
                }
                if (req.method === 'POST' && sub === 'export-kit') {
                    const body = await readJsonBody(req, 128 * 1024);
                    return sendJson(res, 200, await socialPublishManager.buildExportKit(body?.jobId, body || {}));
                }
                if (req.method === 'POST' && sub === 'dispatch') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, await socialPublishManager.enqueuePost(body || {}));
                }
                if (req.method === 'POST' && sub === 'browser-launch') {
                    const body = await readJsonBody(req, 32 * 1024);
                    return sendJson(res, 200, await socialPublishManager.launchBrowserSemiAuto(body?.platform, body?.jobId));
                }
                if (parts[0] === 'queue' && parts.length === 3 && parts[2] === 'retry' && req.method === 'POST') {
                    return sendJson(res, 200, await socialPublishManager.retryQueueItem(parts[1]));
                }
                if (parts[0] === 'queue' && parts.length === 2 && req.method === 'DELETE') {
                    return sendJson(res, 200, await socialPublishManager.cancelQueueItem(parts[1]));
                }
                return sendJson(res, 404, { ok: false, error: 'Social Publish route not found' });
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p === '/api/video-studio/styles') {
            try {
                return sendJson(res, 200, await videoStudioManager.listStyles());
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p === '/api/video-studio/status') {
            try {
                const [status, geminiCredit] = await Promise.all([
                    videoStudioManager.getStatus(),
                    geminiManager.getGeminiCredit().catch(() => null)
                ]);
                return sendJson(res, 200, { ...status, geminiCredit });
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p === '/api/video-studio/credit') {
            try {
                const credit = await geminiManager.getGeminiCredit();
                return sendJson(res, 200, credit || { ok: false, error: 'ยังไม่ได้ตั้งค่า gemini-credit.json' });
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p === '/api/video-studio/jobs') {
            try {
                return sendJson(res, 200, await videoStudioManager.listJobs(50));
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/video-studio/jobs') {
            try {
                const body = await readJsonBody(req, 256 * 1024);
                return sendJson(res, 200, await videoStudioManager.createJob(body));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/video-studio/upload-raw') {
            try {
                const rawName = url.searchParams.get('filename') || req.headers['x-filename'] || 'reference.mp4';
                let decodedName = 'reference.mp4';
                try {
                    decodedName = decodeURIComponent(String(rawName));
                } catch (_) {
                    decodedName = String(rawName);
                }
                return sendJson(res, 200, await videoStudioManager.saveUploadStream(req, decodedName));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/video-studio/upload') {
            try {
                const body = await readJsonBody(req, 64 * 1024 * 1024);
                return sendJson(res, 200, await videoStudioManager.saveUpload(body.dataUrl, body.filename));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/video-studio/styles/learn') {
            try {
                const body = await readJsonBody(req, 256 * 1024);
                return sendJson(res, 200, await videoStudioManager.learnStyle(body));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p.startsWith('/api/video-studio/styles/learn/')) {
            const learnId = p.slice('/api/video-studio/styles/learn/'.length);
            try {
                return sendJson(res, 200, await videoStudioManager.getLearn(learnId));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'DELETE' && p.startsWith('/api/video-studio/styles/custom/')) {
            const styleId = p.slice('/api/video-studio/styles/custom/'.length);
            try {
                return sendJson(res, 200, await videoStudioManager.deleteCustomStyle(styleId));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (p.startsWith('/api/video-studio/jobs/')) {
            const rest = p.slice('/api/video-studio/jobs/'.length);
            const parts = rest.split('/').filter(Boolean);
            const jobId = parts[0] || '';
            const action = parts[1] || '';
            try {
                if (parts.length === 1 && req.method === 'GET') {
                    return sendJson(res, 200, await videoStudioManager.getJob(jobId));
                }
                if (parts.length === 1 && req.method === 'DELETE') {
                    return sendJson(res, 200, await videoStudioManager.deleteJob(jobId));
                }
                if (parts.length === 2 && action === 'script' && req.method === 'PUT') {
                    const body = await readJsonBody(req, 256 * 1024);
                    const scriptPayload = body && body.script !== undefined ? body.script : body;
                    return sendJson(res, 200, await videoStudioManager.saveScript(jobId, scriptPayload));
                }
                if (parts.length === 2 && action === 'build' && req.method === 'POST') {
                    return sendJson(res, 200, await videoStudioManager.buildJob(jobId));
                }
                if (parts.length === 2 && action === 'resume' && req.method === 'POST') {
                    return sendJson(res, 200, await videoStudioManager.resumeJob(jobId));
                }
                if (parts.length === 2 && action === 'edit-scene' && req.method === 'POST') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, await videoStudioManager.editScene(jobId, body.sceneId || body.scene));
                }
                if (parts.length === 2 && action === 'trim' && req.method === 'POST') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, await videoStudioManager.trimJob(jobId, body.start, body.end));
                }
                if (parts.length === 2 && action === 'cut' && req.method === 'POST') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, await videoStudioManager.cutJob(jobId, body.from, body.to));
                }
                if (parts.length === 2 && action === 'abort' && req.method === 'POST') {
                    return sendJson(res, 200, await videoStudioManager.abortJob(jobId));
                }
                if (parts.length === 2 && action === 'timeline' && req.method === 'GET') {
                    return sendJson(res, 200, await videoStudioManager.getTimeline(jobId));
                }
                if (parts.length === 2 && action === 'rebuild' && req.method === 'POST') {
                    const body = await readJsonBody(req, 256 * 1024);
                    return sendJson(res, 200, await videoStudioManager.rebuildJob(jobId, body && body.script));
                }
                if (parts.length === 2 && action === 'remix' && req.method === 'POST') {
                    const body = await readJsonBody(req, 16 * 1024);
                    return sendJson(res, 200, await videoStudioManager.remixJob(jobId, body || {}));
                }
                if (parts.length === 2 && action === 'project' && req.method === 'GET') {
                    return sendJson(res, 200, await videoStudioManager.getEditorProject(jobId));
                }
                if (parts.length === 2 && action === 'project' && req.method === 'PUT') {
                    const body = await readJsonBody(req, 1024 * 1024);
                    const proj = body && body.project !== undefined ? body.project : body;
                    return sendJson(res, 200, await videoStudioManager.saveEditorProject(jobId, proj));
                }
                if (parts.length === 3 && action === 'project' && parts[2] === 'reset' && req.method === 'POST') {
                    return sendJson(res, 200, await videoStudioManager.resetEditorProject(jobId));
                }
                if (parts.length === 2 && action === 'export' && req.method === 'POST') {
                    const body = await readJsonBody(req, 1024 * 1024).catch(() => ({}));
                    return sendJson(res, 200, await videoStudioManager.exportEditorProject(jobId, body && body.project));
                }
                return sendJson(res, 404, { ok: false, error: 'Video Studio route not found' });
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        const streamFileWithRange = (info) => {
            const isDownload = url.searchParams.get('download') === '1';
            const safeName = info.filename.replace(/["\r\n]/g, '');
            const headers = {
                'Content-Type': info.mime,
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'private, max-age=3600',
            };
            if (isDownload) {
                headers['Content-Disposition'] = `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(info.filename)}`;
                headers['X-Content-Type-Options'] = 'nosniff';
            }

            const rangeHeader = req.headers.range;
            if (info.size > 0 && rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
                const [rawStart, rawEnd] = rangeHeader.trim().slice(6).split('-');
                let start = rawStart === '' ? 0 : parseInt(rawStart, 10);
                let end = rawEnd === '' ? info.size - 1 : parseInt(rawEnd, 10);
                if (rawStart === '' && rawEnd !== '') {
                    const suffix = parseInt(rawEnd, 10);
                    start = Math.max(0, info.size - suffix);
                    end = info.size - 1;
                }
                if (Number.isNaN(start) || Number.isNaN(end) || start > end || start < 0 || end >= info.size) {
                    res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
                    res.end();
                    return;
                }
                res.writeHead(206, {
                    ...headers,
                    'Content-Range': `bytes ${start}-${end}/${info.size}`,
                    'Content-Length': String(end - start + 1),
                });
                if (req.method === 'HEAD') { res.end(); return; }
                const stream = fs.createReadStream(info.filePath, { start, end });
                res.on('close', () => stream.destroy());
                stream.on('error', () => { if (!res.writableEnded) res.end(); });
                stream.pipe(res);
                return;
            }

            res.writeHead(200, {
                ...headers,
                'Content-Length': String(info.size),
            });
            if (req.method === 'HEAD') { res.end(); return; }
            const stream = fs.createReadStream(info.filePath);
            res.on('close', () => stream.destroy());
            stream.on('error', () => { if (!res.writableEnded) res.end(); });
            stream.pipe(res);
        };
        if (req.method === 'GET' && p === '/api/video-studio/editor-assets') {
            try {
                const jobId = url.searchParams.get('job') || '';
                return sendJson(res, 200, await videoStudioManager.listEditorAssets(jobId));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/api/video-studio/media/')) {
            const rel = p.slice('/api/video-studio/media/'.length);
            const slashIdx = rel.indexOf('/');
            if (slashIdx <= 0) return sendJson(res, 404, { ok: false, error: 'Media not found' });
            const mediaType = rel.slice(0, slashIdx);
            const mediaName = decodeURIComponent(rel.slice(slashIdx + 1));
            const jobId = url.searchParams.get('job') || '';
            try {
                const info = await videoStudioManager.resolveEditorMedia(jobId, mediaType, mediaName);
                if (!info) return sendJson(res, 404, { ok: false, error: 'Media not found' });
                return streamFileWithRange(info);
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/api/video-studio/file/')) {
            const rel = p.slice('/api/video-studio/file/'.length);
            const slashIdx = rel.indexOf('/');
            if (slashIdx <= 0) return sendJson(res, 404, { ok: false, error: 'File not found' });
            const jobId = rel.slice(0, slashIdx);
            const subPath = rel.slice(slashIdx + 1);
            const info = await videoStudioManager.resolveSafeFile(jobId, subPath);
            if (!info) return sendJson(res, 404, { ok: false, error: 'File not found' });
            return streamFileWithRange(info);
        }
        if (req.method === 'GET' && p === '/api/settings/family') {
            if (!(await requireAdminSession(req, res))) return;
            try {
                const env = await readEnv();
                const roleCfg = dashboardHubManager.getRoleConfig(env);
                const pin = String(env.DASH_FAMILY_PASS || env.FAMILY_AUTH_PASS || '').trim();
                const pinMasked = pin ? '•'.repeat(Math.min(pin.length, 12)) + ' (ตั้งไว้แล้ว กรอกใหม่เพื่อเปลี่ยน)' : null;
                const reveal = url.searchParams.get('reveal') === '1';
                const launcher = await dashboardHubManager.getLauncher({ role: 'admin', includeBadges: false });
                const apps = (launcher.apps || []).map((a) => ({
                    id: a.id,
                    label: a.label,
                    emoji: a.emoji,
                    group: a.group,
                    source: a.source,
                    family: Boolean(a.family),
                }));
                const payload = {
                    ok: true,
                    enabled: roleCfg.familyEnabled,
                    user: roleCfg.familyUser,
                    hasPin: roleCfg.familyEnabled,
                    pinMasked,
                    familyVer: roleCfg.familyVer,
                    loginUrl: `https://${TAIL_HOST}/login`,
                    apps,
                };
                if (reveal) {
                    payload.pinPlain = pin || '';
                }
                return sendJson(res, 200, payload);
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message || 'ไม่สามารถอ่านการตั้งค่าบัญชีคนในบ้านได้' });
            }
        }
        if (req.method === 'POST' && p === '/api/settings/family') {
            if (!(await requireAdminSession(req, res))) return;
            let body;
            try {
                body = await readJsonBody(req, 64 * 1024);
            } catch (_) {
                return sendJson(res, 400, { ok: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' });
            }
            try {
                const env = await readEnv();
                const roleCfg = dashboardHubManager.getRoleConfig(env);
                const enabled = body.enabled !== undefined ? Boolean(body.enabled) : roleCfg.familyEnabled;

                let nextUser = roleCfg.familyUser || 'family';
                if (body.user !== undefined) {
                    const trimmed = String(body.user || '').trim();
                    if (!trimmed || trimmed.length > 32 || !/^[\p{L}\p{N}_ .-]+$/u.test(trimmed)) {
                        return sendJson(res, 400, { ok: false, error: 'ชื่อผู้ใช้ต้องยาว 1–32 ตัวอักษร (รองรับภาษาไทย อังกฤษ ตัวเลข ช่องว่าง _ . -)' });
                    }
                    nextUser = trimmed;
                }

                const curVerNum = Math.max(0, parseInt(roleCfg.familyVer, 10) || 0);

                if (!enabled) {
                    const nextVer = String(curVerNum + 1);
                    const updates = {
                        DASH_FAMILY_PASS: null,
                        FAMILY_AUTH_PASS: null,
                        DASH_FAMILY_VER: nextVer,
                    };
                    if (body.user !== undefined) updates.DASH_FAMILY_USER = nextUser;
                    await writeEnvUpdates(updates, { action: 'disable' });
                    return sendJson(res, 200, {
                        ok: true,
                        enabled: false,
                        user: nextUser,
                        pin: null,
                        familyVer: nextVer,
                    });
                }

                const existingPin = String(env.DASH_FAMILY_PASS || env.FAMILY_AUTH_PASS || '').trim();
                const wantGenerate = Boolean(body.generate);
                const providedPin = (typeof body.pin === 'string' && body.pin.length > 0) ? body.pin : null;

                let targetPin;
                let exposePin = false;
                if (wantGenerate) {
                    targetPin = generateFamilyPin(6);
                    if (env.DASH_AUTH_PASS && targetPin === env.DASH_AUTH_PASS) {
                        targetPin = generateFamilyPin(6);
                    }
                    exposePin = true;
                } else if (providedPin !== null) {
                    targetPin = providedPin;
                    exposePin = true;
                } else if (!existingPin) {
                    targetPin = generateFamilyPin(6);
                    if (env.DASH_AUTH_PASS && targetPin === env.DASH_AUTH_PASS) {
                        targetPin = generateFamilyPin(6);
                    }
                    exposePin = true;
                } else {
                    targetPin = existingPin;
                    exposePin = false;
                }

                const v = validateFamilyPin(targetPin, env);
                if (!v.ok) {
                    return sendJson(res, 400, { ok: false, error: v.error });
                }

                const pinChanged = !existingPin || targetPin !== existingPin;
                const nextVer = pinChanged ? String(curVerNum + 1) : String(curVerNum);
                const updates = { DASH_FAMILY_USER: nextUser };
                if (pinChanged) {
                    updates.DASH_FAMILY_PASS = targetPin;
                    updates.FAMILY_AUTH_PASS = null;
                    updates.DASH_FAMILY_VER = nextVer;
                }
                await writeEnvUpdates(updates, { action: pinChanged ? 'enable_or_pin_change' : 'update_user' });
                return sendJson(res, 200, {
                    ok: true,
                    enabled: true,
                    user: nextUser,
                    pin: exposePin ? targetPin : null,
                    familyVer: nextVer,
                });
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message || 'บันทึกการตั้งค่าบัญชีคนในบ้านไม่สำเร็จ' });
            }
        }
        if (req.method === 'POST' && p === '/api/settings/family/revoke') {
            if (!(await requireAdminSession(req, res))) return;
            try {
                const env = await readEnv();
                const roleCfg = dashboardHubManager.getRoleConfig(env);
                const curVerNum = Math.max(0, parseInt(roleCfg.familyVer, 10) || 0);
                const nextVer = String(curVerNum + 1);
                await writeEnvUpdates({ DASH_FAMILY_VER: nextVer }, { action: 'revoke' });
                return sendJson(res, 200, { ok: true, familyVer: nextVer });
            } catch (err) {
                return sendJson(res, err.statusCode || 500, { ok: false, error: err.message || 'ไม่สามารถยกเลิกเซสชันคนในบ้านได้' });
            }
        }
        if (req.method === 'POST' && p === '/api/settings/family/apps') {
            if (!(await requireAdminSession(req, res))) return;
            let body;
            try {
                body = await readJsonBody(req, 64 * 1024);
            } catch (_) {
                return sendJson(res, 400, { ok: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' });
            }
            if (!body || !body.apps || typeof body.apps !== 'object' || Array.isArray(body.apps)) {
                return sendJson(res, 400, { ok: false, error: 'กรุณาส่งรายการแอปในฟิลด์ apps' });
            }
            try {
                const result = await dashboardHubManager.setFamilyApps(body.apps);
                return sendJson(res, 200, result);
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message || 'บันทึกรายการแอปคนในบ้านไม่สำเร็จ' });
            }
        }
        if (req.method === 'POST' && p === '/api/settings/telegram-test') {
            return new Promise((resolve) => {
                execFile('/usr/bin/python3', ['/home/dev/projects/notify-telegram.py', '🔔 ทดสอบการแจ้งเตือนจากหน้า Settings — Homelab Server พร้อมใช้งาน!'], { timeout: 15000 }, (err, stdout, stderr) => {
                    if (err) {
                        sendJson(res, 500, { ok: false, error: (stderr || err.message || '').trim() });
                    } else {
                        sendJson(res, 200, { ok: true, output: (stdout || '').trim() });
                    }
                    resolve();
                });
            });
        }
        if (p === '/api/cron') {
            if (req.method === 'GET') {
                return sendJson(res, 200, { ok: true, jobs: await cronManager.listJobs() });
            }
            if (req.method === 'POST') {
                const body = await readJsonBody(req);
                try {
                    return sendJson(res, 200, await cronManager.addOrUpdateJob(body));
                } catch (err) {
                    return sendJson(res, 400, { ok: false, error: err.message });
                }
            }
        }
        if (req.method === 'POST' && p === '/api/cron/toggle') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, await cronManager.toggleJob(body.id));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/cron/delete') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, await cronManager.deleteJob(body.id));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/cron/run') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, await cronManager.runJobNow(body.id));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p === '/api/stt/health') {
            return new Promise((resolve) => {
                const proxyReq = http.get('http://127.0.0.1:8096/health', { timeout: 2500 }, (pRes) => {
                    let data = '';
                    pRes.on('data', (c) => { data += c; });
                    pRes.on('end', () => {
                        try {
                            sendJson(res, pRes.statusCode || 200, JSON.parse(data));
                        } catch {
                            sendJson(res, 502, { ok: false, error: 'Invalid STT response' });
                        }
                        resolve();
                    });
                });
                proxyReq.on('error', (err) => {
                    if (!res.headersSent) sendJson(res, 503, { ok: false, error: err.message });
                    else { try { res.end(); } catch (_) {} }
                    resolve();
                });
            });
        }
        if (req.method === 'POST' && p === '/api/stt/transcribe') {
            const chunks = [];
            let totalBytes = 0;
            const MAX_STT_BYTES = 25 * 1024 * 1024;
            for await (const chunk of req) {
                totalBytes += chunk.length;
                if (totalBytes > MAX_STT_BYTES) {
                    return sendJson(res, 413, { ok: false, error: 'Audio payload too large' });
                }
                chunks.push(chunk);
            }
            const audioBuf = Buffer.concat(chunks);
            const lang = encodeURIComponent((url.searchParams.get('lang') || 'th').trim());
            return new Promise((resolve) => {
                const proxyReq = http.request(
                    `http://127.0.0.1:8096/transcribe?lang=${lang}`,
                    {
                        method: 'POST',
                        headers: {
                            'Content-Type': req.headers['content-type'] || 'audio/webm',
                            'Content-Length': String(audioBuf.length)
                        },
                        timeout: 60000
                    },
                    (pRes) => {
                        const resChunks = [];
                        pRes.on('data', (c) => resChunks.push(c));
                        pRes.on('end', () => {
                            const raw = Buffer.concat(resChunks).toString('utf8');
                            try {
                                sendJson(res, pRes.statusCode || 200, JSON.parse(raw));
                            } catch {
                                sendJson(res, 502, { ok: false, error: raw || 'Invalid STT response' });
                            }
                            resolve();
                        });
                    }
                );
                proxyReq.on('error', (err) => {
                    if (!res.headersSent) sendJson(res, 503, { ok: false, error: `STT service unavailable: ${err.message}` });
                    else { try { res.end(); } catch (_) {} }
                    resolve();
                });
                proxyReq.on('timeout', () => {
                    proxyReq.destroy(new Error('STT request timeout'));
                });
                proxyReq.end(audioBuf);
            });
        }
        if (req.method === 'GET' && p === '/api/tts/voices') {
            return new Promise((resolve) => {
                const proxyReq = http.get('http://127.0.0.1:8096/tts/voices', { timeout: 5000 }, (pRes) => {
                    const chunks = [];
                    pRes.on('data', (c) => chunks.push(c));
                    pRes.on('end', () => {
                        try {
                            sendJson(res, pRes.statusCode || 200, JSON.parse(Buffer.concat(chunks).toString('utf8')));
                        } catch {
                            sendJson(res, 502, { ok: false, error: 'Invalid TTS voices response' });
                        }
                        resolve();
                    });
                });
                proxyReq.on('error', (err) => {
                    if (!res.headersSent) sendJson(res, 503, { ok: false, error: err.message });
                    else { try { res.end(); } catch (_) {} }
                    resolve();
                });
            });
        }
        if (req.method === 'POST' && p === '/api/tts') {
            const body = await readJsonBody(req);
            // อ่านออกเสียงต้องเป็นตัวตนที่ active อยู่ตอนนี้ (สรุปเสียง/สไตล์/คำลงท้าย) ไม่ใช่ฮาร์ดโค้ด
            const ttsBody = Object.assign({}, body || {});
            try {
                const ap = personaManager.getActivePersona();
                if (ap) {
                    ttsBody.persona = {
                        id: ap.id, name: ap.name, englishName: ap.englishName, shortTitle: ap.shortTitle,
                        tagline: ap.tagline, selfPronoun: ap.selfPronoun, userTitle: ap.userTitle,
                        gender: ap.gender, chatPrompt: String(ap.chatPrompt || '').slice(0, 900)
                    };
                }
            } catch (_) {}
            const payload = JSON.stringify(ttsBody);
            return new Promise((resolve) => {
                const proxyReq = http.request(
                    'http://127.0.0.1:8096/tts',
                    {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Content-Length': String(Buffer.byteLength(payload))
                        },
                        timeout: 30000
                    },
                    (pRes) => {
                        if (pRes.statusCode !== 200) {
                            const chunks = [];
                            pRes.on('data', (c) => chunks.push(c));
                            pRes.on('end', () => {
                                sendJson(res, pRes.statusCode || 502, { ok: false, error: Buffer.concat(chunks).toString('utf8') });
                                resolve();
                            });
                            return;
                        }
                        res.writeHead(200, {
                            'Content-Type': pRes.headers['content-type'] || 'audio/mpeg',
                            'Cache-Control': 'no-store'
                        });
                        pRes.pipe(res);
                        pRes.on('end', resolve);
                    }
                );
                proxyReq.on('error', (err) => {
                    if (!res.headersSent) sendJson(res, 503, { ok: false, error: `TTS service unavailable: ${err.message}` });
                    else { try { res.end(); } catch (_) {} }
                    resolve();
                });
                proxyReq.on('timeout', () => {
                    proxyReq.destroy(new Error('TTS request timeout'));
                });
                proxyReq.end(payload);
            });
        }
        if (p === '/api/gemini/quota') {
            return sendJson(res, 200, await geminiManager.getQuotaSummary({
                accountId: url.searchParams.get('account') || 'g1',
                force: url.searchParams.get('force') === '1'
            }));
        }
        if (req.method === 'POST' && p === '/api/gemini/web-refresh') {
            const rawBody = await readJsonBody(req).catch(() => ({}));
            const body = (rawBody && typeof rawBody === 'object') ? rawBody : {};
            return sendJson(res, 200, await geminiManager.refreshGeminiWebCookies({
                force: body.force !== false,
                reason: String(body.reason || 'dashboard-api').slice(0, 40),
                account: String(body.account || 'all').slice(0, 20)
            }));
        }
        // ── 🧠 AI Router (สมองกลาง) — used by chat 'auto' + cron-ai-runner.py ──
        if (req.method === 'POST' && p === '/api/ai-router/route') {
            const body = await readJsonBody(req);
            if (!String(body.prompt || '').trim()) {
                return sendJson(res, 400, { ok: false, error: 'missing prompt' });
            }
            return sendJson(res, 200, await aiRouter.routeTask({
                prompt: String(body.prompt),
                hasImages: Boolean(body.hasImages),
                source: String(body.source || 'api').slice(0, 40),
                minLevel: parseInt(body.minLevel, 10) || 1,
                sessionId: body.sessionId ? String(body.sessionId).slice(0, 80) : null,
                history: Array.isArray(body.history) ? body.history.slice(-6).map((m) => ({ role: m && m.role, content: String((m && m.content) || '').slice(0, 4000) })) : []
            }));
        }
        // 👍/👎 จากหน้าแชท → ผูกกับงานล่าสุดของห้อง (ใช้ยกระดับห้อง + หักคะแนนโมเดลที่พลาดบ่อย)
        if (req.method === 'POST' && p === '/api/ai-router/feedback') {
            const body = await readJsonBody(req);
            const rating = String(body.rating || '').toLowerCase();
            if (!body.sessionId || !['good', 'bad'].includes(rating)) {
                return sendJson(res, 400, { ok: false, error: 'need sessionId and rating good|bad' });
            }
            const rec = aiRouter.recordFeedback({ sessionId: String(body.sessionId).slice(0, 80), quality: rating, jobId: body.jobId ? String(body.jobId).slice(0, 80) : null, refTs: body.timestamp || null });
            return sendJson(res, rec ? 200 : 404, rec ? { ok: true, record: rec } : { ok: false, error: 'ไม่พบงานล่าสุดของห้องนี้ให้ผูกคะแนน' });
        }
        // งานเฉพาะทาง (โรงงานวิดีโอ / คลิปรายวัน / cron) ขอผู้สมัครตามประเภทงาน — ไม่เรียกตัวคัดงาน
        if (req.method === 'POST' && p === '/api/ai-router/task-candidates') {
            const body = await readJsonBody(req);
            const engines = Array.isArray(body.engines) ? body.engines.map((e) => String(e)).filter((e) => ['agy', 'claude-code', 'deepseek'].includes(e)) : ['agy'];
            const r = await aiRouter.taskCandidates(String(body.task || 'cron.default').slice(0, 60), { engines, tier: body.tier ? String(body.tier) : null, allowPaid: Boolean(body.allowPaid) });
            return sendJson(res, 200, {
                ok: r.candidates.length > 0,
                ...r,
                candidates: r.candidates.map((c) => ({ model: c.model, engine: c.engine, account: c.account, accountLabel: c.accountLabel, home: c.home || null, label: c.label, effort: c.effort || null, score: c.score, remainingPct: c.remainingPct }))
            });
        }
        if (req.method === 'GET' && p === '/api/ai-router/tasks') {
            const cfg = aiRouter.getConfig();
            return sendJson(res, 200, { ok: true, tasks: Object.entries(aiRouter.TASK_PROFILES).map(([id, t]) => ({ id, ...t, effectiveTier: (cfg.taskTiers && cfg.taskTiers[id]) || t.tier })) });
        }
        if (p === '/api/ai-router/quality') {
            return sendJson(res, 200, { ok: true, ...aiRouter.qualityReport() });
        }
        if (p === '/api/ai-router/calibration') {
            return sendJson(res, 200, await aiRouter.calibrationReport(parseInt(url.searchParams.get('limit'), 10) || 2000));
        }
        if (p === '/api/ai-router/log') {
            const limit = Math.min(500, parseInt(url.searchParams.get('limit'), 10) || 100);
            return sendJson(res, 200, { ok: true, entries: await aiRouter.readLog(limit) });
        }
        if (p === '/api/ai-router/accounts') {
            return sendJson(res, 200, {
                ok: true,
                accounts: aiRouter.listAgyAccounts().map(({ id, label, email, ready, profile }) => ({ id, label, email, ready, profile })),
                routes: aiRouter.ROUTES
            });
        }
        if (req.method === 'GET' && p === '/api/ai-router/config') {
            return sendJson(res, 200, {
                ok: true,
                config: aiRouter.getConfig(),
                defaults: aiRouter.DEFAULT_CONFIG,
                burnStatus: aiRouter.getBurnRateStatus(),
                meta: aiRouter.getRouterUiMeta()
            });
        }
        if (req.method === 'POST' && p === '/api/ai-router/config') {
            if (!(await requireAdminSession(req, res))) return;
            let body;
            try {
                body = await readJsonBody(req, 32 * 1024);
            } catch (_) {
                return sendJson(res, 400, { ok: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' });
            }
            const config = aiRouter.updateConfig(body || {});
            return sendJson(res, 200, { ok: true, config });
        }
        if (req.method === 'POST' && p === '/api/ai-router/config/reset') {
            if (!(await requireAdminSession(req, res))) return;
            const config = aiRouter.resetConfig();
            return sendJson(res, 200, { ok: true, config });
        }
        // ── 🧭 Model Registry & Watchdog ─────────────────────────────
        if (p === '/api/model-registry' && req.method === 'GET') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const reg = modelRegistry.loadRegistry();
                const models = Object.values((reg && reg.models) || {});
                const pendingCount = models.filter((m) => m && m.status === 'pending').length;
                return sendJson(res, 200, {
                    ok: true,
                    lastScanAt: (reg && reg.lastScanAt) || null,
                    lastScanOk: Boolean(reg && reg.lastScanOk),
                    lastResearchAt: (reg && reg.lastResearchAt) || null,
                    lastResearchSummary: (reg && reg.lastResearchSummary) || null,
                    models,
                    customFamilies: (reg && reg.customFamilies) || [],
                    pendingCount,
                    pareto: modelRegistry.getPareto()
                });
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/scan' && req.method === 'POST') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const result = await modelRegistry.scan();
                return sendJson(res, 200, { ok: true, ...result });
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/approve' && req.method === 'POST') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const body = await readJsonBody(req);
                const modelId = body && body.modelId;
                if (typeof modelId !== 'string' || !/^[a-z0-9.\-_]{1,80}$/i.test(modelId)) {
                    return sendJson(res, 400, { ok: false, error: 'invalid modelId' });
                }
                const result = await modelRegistry.approve(modelId, { q: body.q, cost: body.cost });
                return sendJson(res, 200, { ok: true, ...result });
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/reject' && req.method === 'POST') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const body = await readJsonBody(req);
                const modelId = body && body.modelId;
                if (typeof modelId !== 'string' || !/^[a-z0-9.\-_]{1,80}$/i.test(modelId)) {
                    return sendJson(res, 400, { ok: false, error: 'invalid modelId' });
                }
                const result = await modelRegistry.reject(modelId);
                return sendJson(res, 200, { ok: true, ...result });
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/toggle' && req.method === 'POST') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const body = await readJsonBody(req);
                const modelId = body && body.modelId;
                if (typeof modelId !== 'string' || !/^[a-z0-9.\-_]{1,80}$/i.test(modelId)) {
                    return sendJson(res, 400, { ok: false, error: 'invalid modelId' });
                }
                const result = await modelRegistry.toggle(modelId, Boolean(body.enabled));
                return sendJson(res, 200, { ok: true, ...result });
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/alerts' && req.method === 'GET') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const unackedParam = url.searchParams.get('unacked');
                const unacked = unackedParam === '1' || unackedParam === 'true';
                const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 50));
                const alerts = await modelRegistry.listAlerts({ unacked, limit });
                return sendJson(res, 200, { ok: true, alerts });
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/alerts/ack' && req.method === 'POST') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const body = await readJsonBody(req);
                const ids = body && body.ids === 'all' ? 'all' : (Array.isArray(body && body.ids) ? body.ids : []);
                const result = await modelRegistry.ackAlerts(ids);
                return sendJson(res, 200, { ok: true, ...result });
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/research' && req.method === 'POST') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const body = await readJsonBody(req);
                const skipCache = Boolean(body && body.skipCache);
                const useGemini = Boolean(body && body.useGemini);
                const sortBy = typeof (body && body.sortBy) === 'string' ? body.sortBy : 'composite';
                if (body && body.modelId) {
                    const modelId = body.modelId;
                    if (typeof modelId !== 'string' || !/^[a-z0-9.\-_]{1,80}$/i.test(modelId)) {
                        return sendJson(res, 400, { ok: false, error: 'invalid modelId' });
                    }
                    const result = await modelRegistry.researchModel(modelId, { skipCache });
                    return sendJson(res, result && result.ok ? 200 : 404, result);
                }
                const result = await modelRegistry.researchAll({ skipCache, useGemini, sortBy, allowAgyCli: useGemini });
                return sendJson(res, 200, result);
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (p === '/api/model-registry/ranking' && req.method === 'GET') {
            try {
                if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
                const allowed = new Set(['composite', 'confidence', 'intelligence', 'value', 'cost']);
                const reqSort = url.searchParams.get('sortBy') || 'composite';
                const sortBy = allowed.has(reqSort) ? reqSort : 'composite';
                const result = modelRegistry.getResearchRanking({ sortBy });
                return sendJson(res, 200, result);
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/claude-key') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, await geminiManager.setClaudeSessionKey(body.sessionKey || ''));
        }
        // ── Gemini AI Assistant Endpoints ────────────────────────────
        if (p === '/api/gemini/default-model') {
            if (req.method === 'POST') {
                const body = await readJsonBody(req);
                const r = geminiManager.setDefaultModel(body.model);
                return sendJson(res, r.ok ? 200 : 400, r);
            }
            return sendJson(res, 200, { ok: true, defaultModel: geminiManager.getDefaultModel() });
        }
        if (p === '/api/gemini/prefs') {
            if (req.method === 'POST') {
                const body = await readJsonBody(req);
                const r = await geminiManager.updateClientPrefs(body);
                return sendJson(res, r.ok ? 200 : 400, r);
            }
            return sendJson(res, 200, { ok: true, prefs: geminiManager.getClientPrefs() });
        }
        if (p.startsWith('/api/audit/')) {
            if (p === '/api/audit/live' && req.method === 'GET') return sendJson(res, 200, { runs: audit.liveRuns() });
            if (p === '/api/audit/stats' && req.method === 'GET') return sendJson(res, 200, audit.stats());
            if (p === '/api/audit/runs' && req.method === 'GET') {
                const sp = url.searchParams;
                return sendJson(res, 200, audit.queryRuns({
                    q: sp.get('q') || '', file: sp.get('file') || '', source: sp.get('source') || 'all',
                    status: sp.get('status') || 'all', unreported: sp.get('unreported') === '1',
                    from: sp.get('from') || '', to: sp.get('to') || '',
                    limit: sp.get('limit'), offset: sp.get('offset')
                }));
            }
            const m = p.match(/^\/api\/audit\/runs\/([A-Za-z0-9_.-]+)$/);
            if (m && req.method === 'GET') {
                const r = audit.getRun(m[1]);
                return r ? sendJson(res, 200, r) : sendJson(res, 404, { error: 'not found' });
            }
            if (p === '/api/audit/ingest' && req.method === 'POST') {
                // Localhost-only: direct loopback socket and NOT via the reverse proxy
                const ra = (req.socket && req.socket.remoteAddress) || '';
                const raClean = ra.replace(/^::ffff:/, '');
                const selfAddrs = new Set(Object.values(os.networkInterfaces()).flat().map((i) => i.address));
                const direct = (raClean === '127.0.0.1' || raClean === '::1' || selfAddrs.has(raClean)) && !req.headers['x-forwarded-for'];
                if (!direct) return sendJson(res, 403, { error: 'localhost only' });
                const body = await readJsonBody(req, 256 * 1024);
                if (!audit.shouldAuditCron(body)) return sendJson(res, 200, { ok: true, skipped: true });
                const id = audit.startRun({
                    source: body.source === 'agent-hub' ? 'agent-hub' : 'cron', prompt: body.command || body.name || '',
                    cwd: null, mode: body.mode || null, model: body.model || null, startedAt: body.startedAt
                });
                if (id) audit.recordEvent(id, 'status', body.outputTail || body.name || '', { cron: body.name || null });
                const sum = id && audit.finishRun(id, {
                    status: body.error || (body.exitCode != null && body.exitCode !== 0) || body.timedOut ? 'error' : 'completed',
                    exitCode: body.exitCode, error: body.error || null, answer: body.outputTail || ''
                });
                return sendJson(res, 200, { ok: true, jobId: id, summary: sum });
            }
            return sendJson(res, 404, { error: 'unknown audit endpoint' });
        }
        if (p === '/api/gemini/status') {
            return sendJson(res, 200, await geminiManager.getStatus());
        }
        if (req.method === 'POST' && p === '/api/gemini/config') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, await geminiManager.setApiKey(body.apiKey));
        }
        if (p === '/api/gemini/sessions') {
            if (req.method === 'GET') {
                return sendJson(res, 200, geminiManager.listSessions());
            }
            if (req.method === 'POST') {
                const body = await readJsonBody(req);
                return sendJson(res, 200, geminiManager.createSession(body || {}));
            }
        }
        if (req.method === 'GET' && p === '/api/gemini/search') {
            const q = url.searchParams.get('q') || '';
            const limit = Math.min(30, Math.max(1, parseInt(url.searchParams.get('limit') || '12', 10) || 12));
            return sendJson(res, 200, await geminiManager.searchSessions(q, { limit }));
        }
        if (req.method === 'GET' && p === '/api/gemini/session') {
            const sid = url.searchParams.get('id') || null;
            return sendJson(res, 200, geminiManager.getSession(sid));
        }
        if (req.method === 'POST' && p === '/api/gemini/sessions/handoff') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, await geminiManager.createHandoffSession(body && body.id));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/sessions/rename') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, geminiManager.renameSession(body.id, body.title));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/sessions/autotitle') {
            const body = await readJsonBody(req);
            try {
                const sid = body && body.id;
                const sess = geminiManager.getSession(sid);
                if (!sess || !sess.ok) return sendJson(res, 404, { ok: false, error: 'Session not found' });
                const msgs = sess.messages || [];
                const firstUser = msgs.find(m => m && m.role === 'user' && m.content);
                if (firstUser) {
                    geminiManager.scheduleAutoTitling(sid, firstUser.content);
                }
                return sendJson(res, 200, { ok: true, message: 'Auto-titling scheduled' });
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/sessions/pin') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, geminiManager.togglePinSession(body.id, body.pinned));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/sessions/read') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, geminiManager.markSessionRead(body.id, body.unread !== true));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/sessions/read-all') {
            try {
                return sendJson(res, 200, geminiManager.markAllSessionsRead());
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/sessions/delete') {
            const body = await readJsonBody(req);
            try {
                return sendJson(res, 200, geminiManager.deleteSession(body.id));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (p === '/api/gemini/history') {
            if (req.method === 'GET') {
                const sid = url.searchParams.get('sessionId') || null;
                return sendJson(res, 200, await geminiManager.loadHistory(sid));
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/history') {
            const body = await readJsonBody(req);
            await geminiManager.saveHistory(body.messages || [], body.sessionId || null);
            return sendJson(res, 200, { ok: true });
        }
        if (req.method === 'POST' && p === '/api/gemini/clear-history') {
            const body = await readJsonBody(req).catch(() => ({}));
            return sendJson(res, 200, await geminiManager.clearHistory((body && body.sessionId) || null));
        }
        if (p === '/api/gemini/memory') {
            return sendJson(res, 200, await geminiManager.getMemory());
        }
        if (req.method === 'POST' && p === '/api/gemini/memory') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, await geminiManager.saveMemory(body.memory));
        }
        if (req.method === 'POST' && p === '/api/gemini/memory/add') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, await geminiManager.appendMemory(body.fact || ''));
        }
        // ── Autonomous Task Queue Endpoints ─────────────────────────
        if (p === '/api/gemini/queue') {
            if (req.method === 'GET') {
                return sendJson(res, 200, { queue: geminiManager.getQueue(url.searchParams.get('sessionId') || null) });
            }
            if (req.method === 'POST') {
                const body = await readJsonBody(req);
                try {
                    const result = await geminiManager.enqueueTask(body);
                    return sendJson(res, 200, result);
                } catch (err) {
                    return sendJson(res, 400, { error: err.message });
                }
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/queue/update') {
            const body = await readJsonBody(req);
            try {
                const result = await geminiManager.updateQueueTask(body.id, body);
                return sendJson(res, 200, result);
            } catch (err) {
                return sendJson(res, 400, { error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/queue/remove') {
            const body = await readJsonBody(req);
            try {
                const result = await geminiManager.removeQueueTask(body.id);
                return sendJson(res, 200, result);
            } catch (err) {
                return sendJson(res, 400, { error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/queue/reorder') {
            const body = await readJsonBody(req);
            const result = await geminiManager.reorderQueue(body.id, body.direction);
            return sendJson(res, 200, result);
        }
        if (req.method === 'POST' && p === '/api/gemini/queue/clear') {
            const body = await readJsonBody(req).catch(() => ({}));
            const result = await geminiManager.clearQueue((body && body.sessionId) || null);
            return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && p === '/api/gemini/upload-image') {
            const body = await readJsonBody(req, 36 * 1024 * 1024);
            try {
                const result = await geminiManager.saveUploadedFile(body.dataUrl, body.filename);
                return sendJson(res, 200, result);
            } catch (err) {
                return sendJson(res, 400, { error: err.message });
            }
        }
        if (req.method === 'GET' && p.startsWith('/api/gemini/uploads/')) {
            const fname = path.basename(decodeURIComponent(p.slice('/api/gemini/uploads/'.length)));
            const filePath = path.join(geminiManager.UPLOADS_DIR, fname);
            try {
                const data = await fsp.readFile(filePath);
                const ext = path.extname(fname).toLowerCase();
                const mime = ext === '.png' ? 'image/png'
                    : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg'
                    : ext === '.webp' ? 'image/webp'
                    : ext === '.gif' ? 'image/gif' : 'application/octet-stream';
                const isImg = mime !== 'application/octet-stream';
                res.writeHead(200, {
                    'Content-Type': mime,
                    'Cache-Control': 'public, max-age=86400',
                    'X-Content-Type-Options': 'nosniff',
                    ...(isImg ? {} : { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fname)}` })
                });
                res.end(data);
                return;
            } catch (_) {
                return sendJson(res, 404, { error: 'File not found' });
            }
        }

        const LOCAL_IMAGE_EXTS = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.webp': 'image/webp',
            '.gif': 'image/gif',
            '.svg': 'image/svg+xml',
        };
        const LOCAL_FILE_EXTS = {
            ...LOCAL_IMAGE_EXTS,
            '.mp4': 'video/mp4',
            '.m4v': 'video/mp4',
            '.webm': 'video/webm',
            '.mov': 'video/quicktime',
            '.wav': 'audio/wav',
            '.mp3': 'audio/mpeg',
            '.m4a': 'audio/mp4',
            '.ogg': 'audio/ogg',
            '.html': 'text/html; charset=utf-8',
            '.pdf': 'application/pdf',
            '.srt': 'text/plain; charset=utf-8',
            '.vtt': 'text/vtt; charset=utf-8',
            '.txt': 'text/plain; charset=utf-8',
            '.md': 'text/markdown; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.csv': 'text/csv; charset=utf-8',
            '.zip': 'application/zip',
            '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            '.doc': 'application/msword',
            '.ppt': 'application/vnd.ms-powerpoint',
            '.xls': 'application/vnd.ms-excel',
            '.ris': 'application/x-research-info-systems; charset=utf-8',
            '.bib': 'application/x-bibtex; charset=utf-8',
            '.rtf': 'application/rtf',
            '.epub': 'application/epub+zip',
            '.odt': 'application/vnd.oasis.opendocument.text',
            '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
            '.odp': 'application/vnd.oasis.opendocument.presentation',
            '.glb': 'model/gltf-binary',
            '.gltf': 'model/gltf+json',
            '.stl': 'model/stl',
            '.obj': 'text/plain; charset=utf-8',
            '.fbx': 'application/octet-stream',
            '.blend': 'application/octet-stream',
            '.ply': 'application/octet-stream',
            '.apk': 'application/vnd.android.package-archive',
        };
        async function resolveAllowedLocalFile(rawPath, allowedExts, maxBytes, label = 'File') {
            const clean = String(rawPath || '').replace(/^file:\/\//i, '').trim();
            if (!clean) return { status: 400, error: 'Missing path' };
            const resolved = path.resolve(clean);
            // Motion-studio masters live on Google Drive; ~/.gemini/outputs/videos is a symlink into it
            const allowedRoots = ['/home/dev/projects', '/home/dev/.gemini', '/tmp', '/mnt/gdrive/Homelab-Videos'];
            const inAllowed = (target) => allowedRoots.some((root) => target === root || target.startsWith(root + '/'));
            if (!inAllowed(resolved)) return { status: 403, error: `Forbidden ${label.toLowerCase()} path` };
            const base = path.basename(resolved);
            if (base.startsWith('.') || /^caddy-credentials/i.test(base) || /\/(?:\.ssh|\.git)\//i.test(resolved)) {
                return { status: 403, error: `Forbidden ${label.toLowerCase()} path` };
            }
            const ext = path.extname(resolved).toLowerCase();
            const mime = allowedExts[ext];
            if (!mime) return { status: 403, error: `Forbidden ${label.toLowerCase()} path` };
            let real;
            try {
                real = await fsp.realpath(resolved);
            } catch (_) {
                return { status: 404, error: `${label} not found` };
            }
            if (!inAllowed(real)) return { status: 403, error: `Forbidden ${label.toLowerCase()} path` };
            try {
                const st = await fsp.stat(real);
                if (!st.isFile() || st.size > maxBytes) {
                    return { status: 404, error: `${label} not available` };
                }
                return { ok: true, filePath: real, filename: path.basename(real), mime, size: st.size };
            } catch (_) {
                return { status: 404, error: `${label} not found` };
            }
        }

        if (req.method === 'GET' && p === '/api/gemini/local-image') {
            const info = await resolveAllowedLocalFile(url.searchParams.get('path'), LOCAL_IMAGE_EXTS, 25 * 1024 * 1024, 'Image');
            if (!info.ok) return sendJson(res, info.status, { error: info.error });
            try {
                const data = await fsp.readFile(info.filePath);
                res.writeHead(200, { 'Content-Type': info.mime, 'Cache-Control': 'public, max-age=3600' });
                res.end(data);
                return;
            } catch (_) {
                return sendJson(res, 404, { error: 'Image not found' });
            }
        }

        if ((req.method === 'GET' || req.method === 'HEAD') && p === '/api/gemini/local-file') {
            const info = await resolveAllowedLocalFile(url.searchParams.get('path'), LOCAL_FILE_EXTS, 2 * 1024 * 1024 * 1024, 'File');
            if (!info.ok) return sendJson(res, info.status, { error: info.error });
            const isDownload = url.searchParams.get('download') === '1';
            const safeName = info.filename.replace(/["\r\n]/g, '');
            const headers = {
                'Content-Type': info.mime,
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'private, max-age=3600',
            };
            if (isDownload) {
                headers['Content-Disposition'] = `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(info.filename)}`;
                headers['X-Content-Type-Options'] = 'nosniff';
            }
            const rangeHeader = req.headers.range;
            if (info.size > 0 && rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
                const [rawStart, rawEnd] = rangeHeader.trim().slice(6).split('-');
                let start = rawStart === '' ? 0 : parseInt(rawStart, 10);
                let end = rawEnd === '' ? info.size - 1 : parseInt(rawEnd, 10);
                if (rawStart === '' && rawEnd !== '') {
                    const suffix = parseInt(rawEnd, 10);
                    start = Math.max(0, info.size - suffix);
                    end = info.size - 1;
                }
                if (Number.isNaN(start) || Number.isNaN(end) || start > end || start < 0 || end >= info.size) {
                    res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
                    res.end();
                    return;
                }
                res.writeHead(206, {
                    ...headers,
                    'Content-Range': `bytes ${start}-${end}/${info.size}`,
                    'Content-Length': String(end - start + 1),
                });
                if (req.method === 'HEAD') { res.end(); return; }
                const stream = fs.createReadStream(info.filePath, { start, end });
                res.on('close', () => stream.destroy());
                stream.on('error', () => { if (!res.writableEnded) res.end(); });
                stream.pipe(res);
                return;
            }
            res.writeHead(200, {
                ...headers,
                'Content-Length': String(info.size),
            });
            if (req.method === 'HEAD') { res.end(); return; }
            const stream = fs.createReadStream(info.filePath);
            res.on('close', () => stream.destroy());
            stream.on('error', () => { if (!res.writableEnded) res.end(); });
            stream.pipe(res);
            return;
        }

        if (req.method === 'POST' && p === '/api/gemini/abort') {
            const body = await readJsonBody(req).catch(() => ({}));
            return sendJson(res, 200, geminiManager.abortActive((body && body.sessionId) || null));
        }
        if (req.method === 'POST' && p === '/api/gemini/abort-if-stalled') {
            const body = await readJsonBody(req).catch(() => ({}));
            const minSilent = Math.max(15, Number(body && body.minSilentSec) || 45);
            return sendJson(res, 200, geminiManager.abortIfStalled((body && body.sessionId) || null, minSilent));
        }
        if (p === '/api/gemini/job') {
            const sid = url.searchParams.get('sessionId') || null;
            return sendJson(res, 200, geminiManager.getActiveJob(sid));
        }
        if (req.method === 'GET' && p === '/api/gemini/handoff-options') {
            const sid = url.searchParams.get('sessionId') || null;
            return sendJson(res, 200, await geminiManager.getHandoffOptions(sid));
        }
        if (req.method === 'POST' && p === '/api/gemini/auto-resume/cancel') {
            const body = await readJsonBody(req).catch(() => ({}));
            return sendJson(res, 200, geminiManager.cancelAutoResume((body && body.sessionId) || null));
        }
        if (req.method === 'POST' && p === '/api/gemini/auto-resume/arm') {
            const body = await readJsonBody(req).catch(() => ({}));
            try {
                return sendJson(res, 200, await geminiManager.armAutoResume((body && body.sessionId) || null));
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'POST' && p === '/api/gemini/recovery/dismiss') {
            const body = await readJsonBody(req).catch(() => ({}));
            return sendJson(res, 200, geminiManager.dismissRecovery((body && body.sessionId) || null));
        }

        async function runGeminiSse(res, sessionId, startFn) {
            res.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                'Connection': 'keep-alive',
                'X-Accel-Buffering': 'no',
            });
            const keepaliveTimer = setInterval(() => {
                if (res.writableEnded || res.destroyed) {
                    clearInterval(keepaliveTimer);
                    return;
                }
                try { res.write(': keepalive\n\n'); } catch (_) { clearInterval(keepaliveTimer); }
            }, 8000);
            const sendEvent = (type, data) => {
                if (res.writableEnded) return;
                res.write(`data: ${JSON.stringify(data)}\n\n`);
            };
            const cleanup = () => { clearInterval(keepaliveTimer); };
            res.on('close', cleanup);
            res.on('finish', cleanup);
            try {
                await startFn(
                    (type, text) => sendEvent('chunk', { type, text }),
                    (exitCode, error) => {
                        cleanup();
                        const recovery = geminiManager.getRecoveryState(sessionId || null);
                        const latestJob = sessionId ? geminiManager.getActiveJob(sessionId) : null;
                        sendEvent('done', {
                            exitCode,
                            error,
                            recovery,
                            modelInfo: (latestJob && latestJob.modelInfo) || null,
                            tokenUsage: (latestJob && latestJob.tokenUsage) || null
                        });
                        res.end();
                    }
                );
            } catch (err) {
                cleanup();
                sendEvent('error', { error: err.message });
                res.end();
            }
        }

        if (req.method === 'POST' && p === '/api/gemini/handoff') {
            const body = await readJsonBody(req).catch(() => ({}));
            await runGeminiSse(res, body.sessionId || null, (onChunk, onDone) =>
                geminiManager.handoffToAnotherModel(
                    {
                        sessionId: body.sessionId || null,
                        jobId: body.jobId,
                        targetModel: body.targetModel || 'best',
                        targetAccount: /^g\d{1,2}$/.test(String(body.targetAccount || '')) ? String(body.targetAccount) : null,
                        browserVision: body.browserVision === true
                    },
                    onChunk,
                    onDone
                )
            );
            return;
        }
        if (req.method === 'POST' && p === '/api/gemini/chat') {
            const body = await readJsonBody(req);
            const images = Array.isArray(body.images) ? body.images : [];
            const prompt = (body.prompt || '').trim() || (images.length > 0 ? 'ช่วยดูและวิเคราะห์รูปภาพที่แนบมานี้หน่อย' : '');
            if (!prompt) {
                return sendJson(res, 400, { error: 'Prompt cannot be empty' });
            }

            // Instant chat persona switch / list command interception
            const personaCmd = images.length === 0 ? personaManager.detectChatPersonaSwitch(prompt) : null;
            if (personaCmd && personaCmd.matched) {
                if (personaCmd.action === 'list') {
                    const replyText = personaManager.formatPersonaListMarkdown();
                    geminiManager.recordInstantTurn(body.sessionId || null, prompt, replyText);
                    await runGeminiSse(res, body.sessionId || null, (onChunk, onDone) => {
                        onChunk('persona', personaManager.getActivePersona());
                        onChunk('stdout', replyText);
                        onDone(0, null);
                    });
                    return;
                }
                if (personaCmd.action === 'not_found') {
                    const replyText = `ไม่พบตัวตน **"${personaCmd.query}"** ในระบบ\n\n${personaManager.formatPersonaListMarkdown()}`;
                    geminiManager.recordInstantTurn(body.sessionId || null, prompt, replyText);
                    await runGeminiSse(res, body.sessionId || null, (onChunk, onDone) => {
                        onChunk('stdout', replyText);
                        onDone(0, null);
                    });
                    return;
                }
                if (personaCmd.action === 'switch' && personaCmd.persona) {
                    const switched = await personaManager.setActivePersona(personaCmd.persona.id, {
                        syncVoice: true,
                        syncAgents: true,
                        source: 'chat',
                    });
                    const newP = switched.persona;
                    if (!personaCmd.remainder) {
                        const replyText = newP.switchAckChat || `${newP.emoji} สลับตัวตนเป็น **${newP.name}** เรียบร้อยแล้ว`;
                        geminiManager.recordInstantTurn(body.sessionId || null, prompt, replyText);
                        await runGeminiSse(res, body.sessionId || null, (onChunk, onDone) => {
                            onChunk('persona', newP);
                            onChunk('stdout', replyText);
                            onDone(0, null);
                        });
                        return;
                    }
                    // Switched AND user included a follow-up instruction in the same message
                    const switchBanner = `> ${newP.emoji} **สลับตัวตนเป็น "${newP.name}" (${newP.shortTitle}) แล้ว**\n\n`;
                    await runGeminiSse(res, body.sessionId || null, (onChunk, onDone) => {
                        onChunk('persona', newP);
                        return geminiManager.executePrompt(
                            {
                                sessionId: body.sessionId || null,
                                jobId: body.jobId,
                                prompt: personaCmd.remainder,
                                images,
                                mode: body.mode || 'chat',
                                cwd: body.cwd,
                                model: body.model,
                                agyAccount: /^g\d{1,2}$/.test(String(body.agyAccount || '')) ? String(body.agyAccount) : null,
                                resetSession: Boolean(body.resetSession),
                                browserVision: body.browserVision === true,
                                routeBanner: switchBanner,
                            },
                            onChunk,
                            onDone
                        );
                    });
                    return;
                }
            }

            await runGeminiSse(res, body.sessionId || null, (onChunk, onDone) =>
                geminiManager.executePrompt(
                    {
                        sessionId: body.sessionId || null,
                        jobId: body.jobId,
                        prompt,
                        images,
                        mode: body.mode || 'chat',
                        cwd: body.cwd,
                        model: body.model,
                        agyAccount: /^g\d{1,2}$/.test(String(body.agyAccount || '')) ? String(body.agyAccount) : null,
                        resetSession: Boolean(body.resetSession),
                        browserVision: body.browserVision === true
                    },
                    onChunk,
                    onDone
                )
            );
            return;
        }
        if (p === '/gemini' || p === '/gemini/') {
            return await serveStatic(req, res, '/gemini.html');
        }
        // ── WireGuard Client & Policy Management Endpoints ───────────
        if (p === '/api/wireguard/clients') {
            const env = await readEnv();
            const data = await wgManager.listClientsWithPolicies(env.DASH_AUTH_PASS || '');
            return sendJson(res, 200, data);
        }
        if (req.method === 'POST' && p === '/api/wireguard/client') {
            const body = await readJsonBody(req);
            const env = await readEnv();
            const authPass = env.DASH_AUTH_PASS || '';
            const r = await wgManager.callWgEasyApi('/api/wireguard/client', 'POST', { name: body.name }, authPass);
            if (r.status === 200) {
                try {
                    const cd = await wgManager.listClientsWithPolicies(authPass);
                    const target = (cd.clients || []).find((c) => c.name === body.name);
                    if (target) {
                        const policies = await wgManager.loadPolicies();
                        policies.clients = policies.clients || {};
                        const presetKey = body.preset || 'admin';
                        policies.clients[target.publicKey] = {
                            ...(wgManager.PRESETS[presetKey] || wgManager.PRESETS.admin),
                            name: target.name,
                            ip: target.address,
                            updatedAt: new Date().toISOString(),
                        };
                        await wgManager.savePolicies(policies);
                        await wgManager.syncIptablesPolicies(policies, cd.clients);
                    }
                } catch (_) { /* ignore */ }
            }
            cache.clear();
            let parsed = {};
            try { parsed = JSON.parse(r.data || '{}'); } catch (_) { parsed = { raw: r.data }; }
            return sendJson(res, r.status, parsed);
        }
        if (req.method === 'DELETE' && p.startsWith('/api/wireguard/client/')) {
            const clientId = p.split('/')[4];
            const env = await readEnv();
            const authPass = env.DASH_AUTH_PASS || '';
            const r = await wgManager.callWgEasyApi(`/api/wireguard/client/${clientId}`, 'DELETE', null, authPass);
            const cd = await wgManager.listClientsWithPolicies(authPass);
            const policies = await wgManager.loadPolicies();
            await wgManager.syncIptablesPolicies(policies, cd.clients);
            cache.clear();
            let parsed = {};
            try { parsed = JSON.parse(r.data || '{}'); } catch (_) { parsed = { raw: r.data }; }
            return sendJson(res, r.status, parsed);
        }
        if (req.method === 'POST' && p.includes('/toggle')) {
            const parts = p.split('/');
            const clientId = parts[4];
            const body = await readJsonBody(req);
            const env = await readEnv();
            const authPass = env.DASH_AUTH_PASS || '';
            const act = body.enabled ? 'enable' : 'disable';
            const r = await wgManager.callWgEasyApi(`/api/wireguard/client/${clientId}/${act}`, 'POST', null, authPass);
            const cd = await wgManager.listClientsWithPolicies(authPass);
            const policies = await wgManager.loadPolicies();
            await wgManager.syncIptablesPolicies(policies, cd.clients);
            cache.clear();
            let parsed = {};
            try { parsed = JSON.parse(r.data || '{}'); } catch (_) { parsed = { raw: r.data }; }
            return sendJson(res, r.status, parsed);
        }
        if (req.method === 'POST' && p === '/api/wireguard/policy') {
            const body = await readJsonBody(req);
            const env = await readEnv();
            const authPass = env.DASH_AUTH_PASS || '';
            const policies = await wgManager.loadPolicies();
            policies.clients = policies.clients || {};
            policies.clients[body.publicKey] = {
                preset: body.preset || 'custom',
                allowInternet: Boolean(body.allowInternet),
                allowLan: Boolean(body.allowLan),
                allowP2P: Boolean(body.allowP2P),
                homelabOnly: Boolean(body.homelabOnly),
                name: body.name || '',
                ip: body.address || '',
                updatedAt: new Date().toISOString(),
            };
            await wgManager.savePolicies(policies);
            const cd = await wgManager.listClientsWithPolicies(authPass);
            await wgManager.syncIptablesPolicies(policies, cd.clients);
            cache.clear();
            return sendJson(res, 200, { ok: true, policies });
        }
        if (p.startsWith('/api/wireguard/client/') && p.endsWith('/qrcode.svg')) {
            const clientId = p.split('/')[4];
            const env = await readEnv();
            const r = await wgManager.callWgEasyApi(`/api/wireguard/client/${clientId}/qrcode.svg`, 'GET', null, env.DASH_AUTH_PASS || '');
            res.writeHead(r.status, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
            res.end(r.data);
            return;
        }
        if (p.startsWith('/api/wireguard/client/') && p.endsWith('/configuration')) {
            const clientId = p.split('/')[4];
            const env = await readEnv();
            const r = await wgManager.callWgEasyApi(`/api/wireguard/client/${clientId}/configuration`, 'GET', null, env.DASH_AUTH_PASS || '');
            res.writeHead(r.status, {
                'Content-Type': 'text/plain',
                'Content-Disposition': `attachment; filename="wg-${clientId.slice(0, 8)}.conf"`,
                'Cache-Control': 'no-store',
            });
            res.end(r.data);
            return;
        }

        if (req.method === 'GET' && p === '/api/launcher') {
            const sess = await currentSession(req);
            const includeBadges = url.searchParams.get('badges') !== '0';
            return sendJson(res, 200, await dashboardHubManager.getLauncher({ session: sess, includeBadges }));
        }
        if ((req.method === 'PUT' || req.method === 'POST') && p === '/api/launcher') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message || 'Invalid JSON payload' });
            }
            if (!body || typeof body !== 'object' || Array.isArray(body)) {
                return sendJson(res, 400, { ok: false, error: 'Invalid request body' });
            }
            try {
                const result = await dashboardHubManager.setPinned(body.pinned, { reset: body.reset === true });
                return sendJson(res, 200, result);
            } catch (err) {
                if (err && err.statusCode === 400) {
                    return sendJson(res, 400, { ok: false, error: err.message });
                }
                throw err;
            }
        }
        if (req.method === 'GET' && p === '/api/launcher/badges') {
            const sess = await currentSession(req);
            const force = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
            const badgeRes = await dashboardHubManager.getBadges({ force });
            if (resolveRole(sess) === 'family') {
                const launcherRes = await dashboardHubManager.getLauncher({ session: sess, includeBadges: false });
                const allowedIds = new Set((launcherRes.apps || []).map((a) => a.id));
                const filtered = Object.fromEntries(
                    Object.entries(badgeRes.badges || {}).filter(([k]) => allowedIds.has(k))
                );
                return sendJson(res, 200, { ...badgeRes, badges: filtered });
            }
            return sendJson(res, 200, badgeRes);
        }
        if (req.method === 'GET' && p === '/api/launcher/discovered') {
            const force = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
            const items = await dashboardHubManager.discoverDockerApps({ force });
            return sendJson(res, 200, { ok: true, items, count: items.length });
        }
        if (req.method === 'GET' && p === '/api/apps') {
            const sess = await currentSession(req);
            const refresh = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
            return sendJson(res, 200, await dashboardHubManager.getApplicationsCatalog({ session: sess, refresh }));
        }
        if (req.method === 'POST' && p === '/api/apps/register') {
            let body;
            try {
                body = await readJsonBody(req, 256 * 1024);
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message || 'Invalid JSON payload' });
            }
            try {
                const result = await dashboardHubManager.registerApp(body);
                return sendJson(res, result.created ? 201 : 200, result);
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'DELETE' && p.startsWith('/api/apps/')) {
            const appId = decodeURIComponent(p.slice('/api/apps/'.length)).replace(/\/+$/, '');
            try {
                return sendJson(res, 200, await dashboardHubManager.unregisterApp(appId));
            } catch (err) {
                return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
            }
        }
        if (req.method === 'GET' && p === '/api/bookmarks') {
            const sess = await currentSession(req);
            return sendJson(res, 200, await dashboardHubManager.listBookmarks({ session: sess }));
        }
        if (req.method === 'POST' && p === '/api/bookmarks') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message || 'Invalid JSON payload' });
            }
            try {
                return sendJson(res, 201, await dashboardHubManager.createBookmark(body));
            } catch (err) {
                if (err && err.statusCode) {
                    return sendJson(res, err.statusCode, { ok: false, error: err.message });
                }
                throw err;
            }
        }
        if ((req.method === 'PUT' || req.method === 'PATCH') && p.startsWith('/api/bookmarks/')) {
            const bmId = decodeURIComponent(p.slice('/api/bookmarks/'.length));
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                return sendJson(res, 400, { ok: false, error: err.message || 'Invalid JSON payload' });
            }
            try {
                return sendJson(res, 200, await dashboardHubManager.updateBookmark(bmId, body));
            } catch (err) {
                if (err && err.statusCode) {
                    return sendJson(res, err.statusCode, { ok: false, error: err.message });
                }
                throw err;
            }
        }
        if (req.method === 'DELETE' && p.startsWith('/api/bookmarks/')) {
            const bmId = decodeURIComponent(p.slice('/api/bookmarks/'.length));
            try {
                return sendJson(res, 200, await dashboardHubManager.deleteBookmark(bmId));
            } catch (err) {
                if (err && err.statusCode) {
                    return sendJson(res, err.statusCode, { ok: false, error: err.message });
                }
                throw err;
            }
        }
        if (req.method === 'GET' && p === '/api/weather') {
            const force = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
            return sendJson(res, 200, await dashboardHubManager.getWeather({ force }));
        }
        if (req.method === 'POST' && p === '/api/refresh') {
            cache.clear();
            dashboardHubManager.resetCache();
            return sendJson(res, 200, { ok: true });
        }
        if (p === '/agent-hub' || p === '/agent-hub/') {
            return await serveStatic(req, res, '/agent-hub.html');
        }
        if (p.startsWith('/api/agent-hub/')) {
            if (await agentHubManager.handleApi(req, res, url, { sendJson, readJsonBody, clientIp })) return;
        }
        if (p.startsWith('/api/browser-vision/')) {
            if (!browserVisionBridge) return sendJson(res, 503, { ok: false, error: 'Browser Vision bridge unavailable' });
            if (await browserVisionBridge.handleApi(req, res, url, { sendJson, readJsonBody, isAuthorized })) return;
        }
        if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });
        return await serveStatic(req, res, p, url);
    } catch (e) {
        return sendJson(res, 500, { error: String(e.message || e) });
    }
});

if (browserVisionBridge && typeof browserVisionBridge.attachUpgrade === 'function') {
    browserVisionBridge.attachUpgrade(server, { isAuthorized, log });
}

// Allow long-running Google Flow CLI & worker offload requests (>5m Node 24 default)
server.requestTimeout = 900000;

server.listen(PORT, HOST, () => {
    log(`lab-dashboard listening on ${HOST}:${PORT}`);
    try {
        if (typeof aiRouter.activeFamilies === 'function') aiRouter.activeFamilies();
        modelRegistry.startWatchdog();
    } catch (e) {
        log('Notice: modelRegistry watchdog skipped:', e.message);
    }
    try {
        if (videoFactoryManager && typeof videoFactoryManager.startQueuePump === 'function') {
            videoFactoryManager.startQueuePump();
        }
        if (socialPublishManager && typeof socialPublishManager.startScheduler === 'function') {
            socialPublishManager.startScheduler();
        }
        if (voiceCall && typeof voiceCall.startScheduler === 'function') {
            voiceCall.startScheduler();
        }
        if (personalMap && typeof personalMap.start === 'function') {
            personalMap.start();
        }
        if (weightCoach && typeof weightCoach.start === 'function') {
            weightCoach.start();
        }
        if (healthAiCoach && typeof healthAiCoach.start === 'function') {
            healthAiCoach.start();
        }
        if (gameSleepManager && typeof gameSleepManager.startWatcher === 'function') {
            gameSleepManager.startWatcher();
        }
    } catch (e) {
        log('Notice: Video Factory pump/scheduler startup skipped:', e.message);
    }
    // Pre-warm core telemetry caches on boot so the very first Android PWA load is instant (<50ms)
    setTimeout(() => {
        Promise.allSettled([
            overviewManager.getOverview(),
            geminiManager.getStatus(),
            geminiManager.getQuotaSummary({ accountId: 'g1', force: false }),
        ]).catch(() => {});
    }, 800).unref();
    // Sync initial WireGuard client policies with iptables
    (async () => {
        try {
            const env = await readEnv();
            const cd = await wgManager.listClientsWithPolicies(env.DASH_AUTH_PASS || '');
            if (cd && cd.clients && cd.clients.length) {
                await wgManager.syncIptablesPolicies(cd.policies, cd.clients);
                log('Initial WireGuard client policies successfully synced with iptables');
            }
        } catch (e) {
            log('Notice: Initial WireGuard policy sync skipped:', e.message);
        }
    })();
});
function gracefulExit() {
    try { if (realtimeTicker) clearInterval(realtimeTicker); } catch (_) {}
    try { if (realtimeHeartbeat) clearInterval(realtimeHeartbeat); } catch (_) {}
    for (const c of realtimeClients) { try { c.end(); } catch (_) {} }
    realtimeClients.clear();
    try { videoFactoryManager.stopQueuePump(); } catch (_) {}
    try { socialPublishManager.stopScheduler(); } catch (_) {}
    const timer = setTimeout(() => process.exit(0), 800);
    timer.unref();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    server.close(() => process.exit(0));
}
process.on('SIGTERM', gracefulExit);
process.on('SIGINT', gracefulExit);
// ไม่ให้ error ประเภทไหนทำให้แดชบอร์ดล่ม (pm2 จะ restart อยู่ดี แต่ผู้ใช้จะเห็นหน้าจอว่าง)
process.on('uncaughtException', (e) => log('uncaughtException:', e && e.stack ? e.stack : e));
process.on('unhandledRejection', (e) => log('unhandledRejection:', e && e.stack ? e.stack : e));
