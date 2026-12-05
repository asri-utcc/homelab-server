'use strict';

/**
 * app-registry.js
 * -----------------------------------------------------------------------------
 * Dynamic Application Registry & Manifest Loader for Lab Dashboard.
 * Supports:
 *   1. File-based auto-discovery from `apps.d/*.json`
 *   2. Self-registration / unregistration via atomic JSON writes
 *   3. Rich catalog metadata (descriptions, entryPoints, functions, health status)
 *      across builtin, manifest, docker, and bookmark apps.
 *
 * Zero npm dependencies — Node.js built-ins only.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_APPS_DIR = path.join(__dirname, 'apps.d');
const APP_ID_RE = /^[a-z0-9][a-z0-9_-]{1,47}$/;

// Rich catalog metadata for built-in Homelab apps
const BUILTIN_CATALOG_META = {
    terminal: {
        description: 'Web Terminal เชื่อมต่อ Shell บน Homelab ผ่านเบราว์เซอร์',
        entryPoints: [{ label: 'Web Terminal', url: '/terminal', type: 'ui' }],
        functions: [
            { name: 'Interactive Shell', description: 'เปิด bash/zsh session บนเซิร์ฟเวอร์', endpoint: '/terminal', method: 'GET' },
        ],
    },
    'agent-hub': {
        description: 'ศูนย์ควบคุมเครื่องลูกข่าย (Worker Nodes), สั่งรันงานหนัก, Remotion, Blender และ STT',
        entryPoints: [
            { label: 'Agent Hub UI', url: '/agent-hub', type: 'ui' },
            { label: 'Nodes API', url: '/api/agent-hub/nodes', type: 'api' },
            { label: 'Jobs API', url: '/api/agent-hub/jobs', type: 'api' },
        ],
        functions: [
            { name: 'Dispatch Generic Job', description: 'ส่งงาน Python/FFmpeg/ML ไปเครื่องลูกข่าย', endpoint: '/api/agent-hub/jobs', method: 'POST' },
            { name: 'Node Health & Telemetry', description: 'ตรวจสถานะ CPU/RAM/GPU ของ Worker', endpoint: '/api/agent-hub/nodes', method: 'GET' },
            { name: 'Remote Blender / Remotion', description: 'เรนเดอร์ 3D และวิดีโอบนเครื่องลูกข่าย', endpoint: '/api/agent-hub/jobs', method: 'POST' },
        ],
    },
    'bg-remove': {
        description: 'ลบและเปลี่ยนพื้นหลังรูปภาพแบบ Offline บน Homelab ด้วย rembg + ONNX',
        entryPoints: [
            { label: 'BG Studio UI', url: '/bg-remove', type: 'ui' },
            { label: 'Status API', url: '/api/bg-remove/status', type: 'api' },
        ],
        functions: [
            { name: 'Remove Background', description: 'ตัดพื้นหลังโปร่งใสหรือเปลี่ยนสีพื้นหลัง', endpoint: '/api/bg-remove/upload', method: 'POST' },
        ],
    },
    '3d-vault': {
        description: 'คลังจัดเก็บ เวอร์ชัน และพรีวิวโมเดล 3D (GLB/OBJ/STL/BLEND)',
        entryPoints: [
            { label: '3D Vault UI', url: '/3d-vault', type: 'ui' },
            { label: 'Assets API', url: '/api/3d-vault/assets', type: 'api' },
        ],
        functions: [
            { name: '3D Model Versioning', description: 'เก็บไฟล์โมเดล สคริปต์ Blender และภาพพรีวิว', endpoint: '/api/3d-vault/assets', method: 'GET' },
            { name: 'AI 3D Assistant', description: 'ช่วยสร้างและปรับแก้โมเดล 3D', endpoint: '/3d-vault', method: 'GET' },
        ],
    },
    'video-studio': {
        description: 'สตูดิโอสร้างวิดีโอ AI, Remotion Motion Graphics, Thai TTS และข่าวประจำวัน',
        entryPoints: [
            { label: 'Video Studio UI', url: '/video-studio', type: 'ui' },
            { label: 'Video Editor UI', url: '/video-editor.html', type: 'ui' },
        ],
        functions: [
            { name: 'AI Video Factory', description: 'สร้างคลิปอัตโนมัติจากสคริปต์ + เสียงพากย์ไทย', endpoint: '/video-studio', method: 'GET' },
            { name: 'Timeline Editor', description: 'ตัดต่อและปรับแต่งซับไตเติล/เสียง', endpoint: '/video-editor.html', method: 'GET' },
        ],
    },
    'lab-browser': {
        description: 'Headless Chromium Browser บนเซิร์ฟเวอร์พร้อม Shared Auth และ Browser Vision',
        entryPoints: [
            { label: 'Lab Browser UI', url: '/lab-browser', type: 'ui' },
        ],
        functions: [
            { name: 'Interactive Session', description: 'ควบคุมเบราว์เซอร์แบบโต้ตอบและถ่ายภาพหน้าจอ', endpoint: '/lab-browser', method: 'GET' },
        ],
    },
    'google-keep': {
        description: 'ซิงก์และจัดการโน้ต เช็กลิสต์ Google Keep จากหน้า Dashboard',
        entryPoints: [
            { label: 'Google Keep UI', url: '/keep', type: 'ui' },
        ],
        functions: [
            { name: 'Notes & Checklists', description: 'อ่าน สร้าง และแก้ไขโน้ต Google Keep', endpoint: '/keep', method: 'GET' },
        ],
    },
    'game-zone': {
        description: 'โซนเกมผ่อนคลาย (Snooker 3D และมินิเกมบนเว็บ)',
        entryPoints: [{ label: 'Game Zone UI', url: '/games', type: 'ui' }],
        functions: [{ name: 'Web Games', description: 'เล่นเกม Snooker และเกมเบาสมอง', endpoint: '/games', method: 'GET' }],
    },
    chat: {
        description: 'ห้องแชท AI Multi-Model พร้อม Browser Vision Co-Pilot และเครื่องมืออัตโนมัติ',
        entryPoints: [
            { label: 'AI Chat UI', url: '/gemini', type: 'ui' },
        ],
        functions: [
            { name: 'AI Assistant Chat', description: 'สนทนา สั่งงานโค้ด และควบคุมระบบ Homelab', endpoint: '/gemini', method: 'GET' },
            { name: 'Browser Vision Co-Pilot', description: 'เปิดดูและโต้ตอบเว็บแบบเรียลไทม์ข้างแชท', endpoint: '/gemini', method: 'GET' },
        ],
    },
    energy: {
        description: 'ติดตามการใช้ไฟฟ้าแบบเรียลไทม์และประวัติรายวัน/เดือนจากมิเตอร์ PZEM-01',
        entryPoints: [
            { label: 'Energy Panel', url: '#energy', type: 'ui' },
            { label: 'Live Energy API', url: '/api/energy/live', type: 'api' },
            { label: 'History API', url: '/api/energy/history', type: 'api' },
        ],
        functions: [
            { name: 'Real-time Load & Cost', description: 'วัดวัตต์ โวลต์ กระแส และคำนวณค่าไฟบาท', endpoint: '/api/energy/live', method: 'GET' },
            { name: 'Usage History', description: 'ดูกราฟย้อนหลัง 24h - 90d', endpoint: '/api/energy/history', method: 'GET' },
        ],
    },
    cron: {
        description: 'จัดการงานตั้งเวลาอัตโนมัติ (Cron Jobs) และดูประวัติการรัน',
        entryPoints: [{ label: 'Cron Manager UI', url: '/cron', type: 'ui' }],
        functions: [{ name: 'Schedule Management', description: 'เปิด/ปิด แก้ไข และสั่งรัน Cron Job', endpoint: '/cron', method: 'GET' }],
    },
    quota: {
        description: 'ติดตามโควตาการใช้งานและค่าใช้จ่าย AI Models',
        entryPoints: [{ label: 'AI Quota UI', url: '/quota', type: 'ui' }],
        functions: [{ name: 'Quota & Cost Monitor', description: 'ตรวจสอบเครดิตและอัตราการใช้งาน', endpoint: '/quota', method: 'GET' }],
    },
    'ai-gateway': {
        description: 'เกตเวย์จัดการ API Keys และ Route โมเดล AI ภายใน Homelab',
        entryPoints: [{ label: 'AI Gateway UI', url: '/gateway/', type: 'ui' }],
        functions: [{ name: 'API Key & Routing', description: 'จัดการคีย์และตรวจสอบทราฟฟิก API', endpoint: '/gateway/', method: 'GET' }],
    },
    ports: {
        description: 'ตรวจสอบ Port ที่เปิดใช้งานและสถานะ Firewall บนเซิร์ฟเวอร์',
        entryPoints: [{ label: 'Ports & Firewall', url: '#sec-ports', type: 'ui' }],
        functions: [{ name: 'Port Audit', description: 'สแกนพอร์ตและโปรเซสที่เปิดรับเชื่อมต่อ', endpoint: '#sec-ports', method: 'GET' }],
    },
    wireguard: {
        description: 'จัดการ VPN Clients และสร้างไฟล์ Config WireGuard',
        entryPoints: [{ label: 'WireGuard UI', url: '/#wireguard', type: 'ui' }],
        functions: [{ name: 'VPN Peer Management', description: 'เพิ่ม/ลบ Client และดาวน์โหลด .conf', endpoint: '/api/wireguard/clients', method: 'GET' }],
    },
    emqx: {
        description: 'MQTT Broker สำหรับอุปกรณ์ IoT และเซ็นเซอร์ภายในบ้าน',
        entryPoints: [{ label: 'EMQX Dashboard', url: ':18083/', type: 'ui' }],
        functions: [{ name: 'MQTT Monitoring', description: 'ดูสถานะ Client, Topic และ Message Rate', endpoint: ':18083/', method: 'GET' }],
    },
    cockpit: {
        description: 'ระบบจัดการ Linux Server ระดับ OS (Storage, Logs, Systemd)',
        entryPoints: [{ label: 'Cockpit OS', url: '/os/', type: 'ui' }],
        functions: [{ name: 'OS Administration', description: 'จัดการ Systemd Services, Disk และ Network', endpoint: '/os/', method: 'GET' }],
    },
    portainer: {
        description: 'จัดการ Docker Containers, Images, Volumes และ Stacks',
        entryPoints: [{ label: 'Portainer UI', url: '/portainer/', type: 'ui' }],
        functions: [{ name: 'Container Orchestration', description: 'Start/Stop/Logs และ Deploy Stack', endpoint: '/portainer/', method: 'GET' }],
    },
    mongo: {
        description: 'หน้าเว็บจัดการฐานข้อมูล MongoDB (Mongo Express)',
        entryPoints: [{ label: 'Mongo Express', url: '/mongo/', type: 'ui' }],
        functions: [{ name: 'Database Browser', description: 'ดูและแก้ไข Collections/Documents', endpoint: '/mongo/', method: 'GET' }],
    },
    kuma: {
        description: 'ระบบเฝ้าระวัง Uptime และแจ้งเตือนเมื่อบริการล่ม',
        entryPoints: [{ label: 'Uptime Kuma', url: ':3001/', type: 'ui' }],
        functions: [{ name: 'Service Health Probes', description: 'ติดตาม Latency และ Uptime %', endpoint: ':3001/', method: 'GET' }],
    },
    pm2: {
        description: 'PM2 Process Manager Web UI สำหรับดูสถานะ Node.js Services',
        entryPoints: [{ label: 'PM2 Web UI', url: ':8082/', type: 'ui' }],
        functions: [{ name: 'Process Telemetry', description: 'ดู CPU/RAM และ Restart Logs', endpoint: ':8082/', method: 'GET' }],
    },
    filebrowser: {
        description: 'ตัวจัดการไฟล์บนเซิร์ฟเวอร์ผ่านเว็บเบราว์เซอร์',
        entryPoints: [{ label: 'File Browser', url: '/files/', type: 'ui' }],
        functions: [{ name: 'File Management', description: 'อัปโหลด ดาวน์โหลด และแชร์ไฟล์', endpoint: '/files/', method: 'GET' }],
    },
    obsidian: {
        description: 'คลังความรู้ Second Brain, Runbooks และบันทึกเหตุการณ์ Homelab',
        entryPoints: [{ label: 'Obsidian Web UI', url: '/obsidian/', type: 'ui' }],
        functions: [{ name: 'Knowledge Vault', description: 'ค้นหาและแก้ไขเอกสาร Markdown', endpoint: '/obsidian/', method: 'GET' }],
    },
    samba: {
        description: 'แชร์ไฟล์เครือข่าย SMB สำหรับ Windows/macOS ในวง LAN/VPN',
        entryPoints: [{ label: 'SMB Share', url: '\\\\192.168.1.123\\Homelab-Storage', type: 'smb' }],
        functions: [{ name: 'Network File Share', description: 'เข้าถึงโฟลเดอร์ Homelab-Storage ผ่าน SMB', endpoint: 'SMB', method: 'SMB' }],
    },
    homeassistant: {
        description: 'ศูนย์ควบคุม Smart Home, Automation และอุปกรณ์ IoT',
        entryPoints: [{ label: 'Home Assistant', url: ':8124/', type: 'ui' }],
        functions: [{ name: 'Smart Home Control', description: 'สั่งเปิด/ปิดอุปกรณ์และดูเซ็นเซอร์', endpoint: ':8124/', method: 'GET' }],
    },
    zigbee2mqtt: {
        description: 'สะพานเชื่อมต่ออุปกรณ์ Zigbee เข้าสู่ MQTT และ Home Assistant',
        entryPoints: [{ label: 'Zigbee2MQTT UI', url: ':8099/', type: 'ui' }],
        functions: [{ name: 'Zigbee Pairing & Map', description: 'จับคู่อุปกรณ์และดูแผนผังสัญญาณ', endpoint: ':8099/', method: 'GET' }],
    },
    onepercentbot: {
        description: 'บอทเทรด Spot Crypto อัตโนมัติ พร้อมหน้าติดตามพอร์ตและสถานะ',
        entryPoints: [{ label: 'OnePercent Bot UI', url: ':6015/', type: 'ui' }],
        functions: [{ name: 'Spot Trading Monitor', description: 'ดูออเดอร์ กำไร/ขาดทุน และสถานะบอท', endpoint: ':6015/', method: 'GET' }],
    },
};

function sanitizeText(input, maxLen = 120) {
    return String(input == null ? '' : input)
        .replace(/[\x00-\x1f\x7f]/g, '')
        .trim()
        .slice(0, maxLen);
}

function slugifyId(input) {
    return String(input || '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
}

function parseBool(val, fallback = false) {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val !== 0;
    if (typeof val === 'string') {
        const s = val.trim().toLowerCase();
        if (['1', 'true', 'yes', 'on'].includes(s)) return true;
        if (['0', 'false', 'no', 'off'].includes(s)) return false;
    }
    return fallback;
}

function sanitizeEntryPoints(rawList, fallbackUrl, sanitizeUrl) {
    const out = [];
    const seen = new Set();
    if (Array.isArray(rawList)) {
        for (const item of rawList) {
            if (!item || typeof item !== 'object') continue;
            const url = sanitizeUrl(item.url);
            if (!url) continue;
            const label = sanitizeText(item.label || 'Open', 60) || 'Open';
            const type = ['ui', 'api', 'cli', 'smb', 'ws'].includes(String(item.type || '').toLowerCase())
                ? String(item.type).toLowerCase()
                : 'ui';
            const key = `${type}:${url}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ label, url, type });
            if (out.length >= 12) break;
        }
    }
    if (!out.length && fallbackUrl) {
        out.push({ label: 'ทางเข้าหลัก', url: fallbackUrl, type: fallbackUrl.startsWith('\\\\') ? 'smb' : 'ui' });
    }
    return out;
}

function sanitizeFunctions(rawList) {
    const out = [];
    if (!Array.isArray(rawList)) return out;
    for (const item of rawList) {
        if (typeof item === 'string') {
            const name = sanitizeText(item, 80);
            if (name) out.push({ name, description: '', endpoint: '', method: '' });
        } else if (item && typeof item === 'object') {
            const name = sanitizeText(item.name || item.title, 80);
            if (!name) continue;
            out.push({
                name,
                description: sanitizeText(item.description || '', 180),
                endpoint: sanitizeText(item.endpoint || item.path || '', 120),
                method: sanitizeText(item.method || '', 12).toUpperCase(),
            });
        }
        if (out.length >= 24) break;
    }
    return out;
}

function normalizeManifest(raw, { sanitizeUrl, fallbackId = '' } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = slugifyId(raw.id || fallbackId);
    if (!id || !APP_ID_RE.test(id)) return null;
    const label = sanitizeText(raw.label || raw.name, 80);
    if (!label) return null;
    const url = sanitizeUrl(raw.url || raw.entryUrl);
    if (!url) return null;

    const emoji = sanitizeText(raw.emoji || '🧩', 8) || '🧩';
    const icon = sanitizeText(raw.icon || 'box', 32) || 'box';
    const group = sanitizeText(raw.group || raw.category || 'Apps', 40) || 'Apps';
    const description = sanitizeText(raw.description || '', 240);
    const version = sanitizeText(raw.version || '1.0.0', 24) || '1.0.0';
    const registeredBy = sanitizeText(raw.registeredBy || 'manifest', 40) || 'manifest';
    const embed = parseBool(raw.embed ?? raw.openInWorkspace, false);
    const family = parseBool(raw.family, false);
    const entryPoints = sanitizeEntryPoints(raw.entryPoints, url, sanitizeUrl);
    const functions = sanitizeFunctions(raw.functions || raw.capabilities);
    const healthUrl = raw.healthCheck && raw.healthCheck.url ? sanitizeUrl(raw.healthCheck.url) : null;

    return {
        id,
        label,
        icon,
        emoji,
        url,
        group,
        description,
        version,
        registeredBy,
        source: 'manifest',
        embed,
        openInWorkspace: embed,
        family,
        entryPoints,
        functions,
        healthCheck: healthUrl ? { url: healthUrl } : null,
        createdAt: raw.createdAt || null,
        updatedAt: raw.updatedAt || null,
    };
}

async function loadManifestApps(appsDir = DEFAULT_APPS_DIR, { sanitizeUrl } = {}) {
    let entries = [];
    try {
        entries = await fsp.readdir(appsDir, { withFileTypes: true });
    } catch (err) {
        if (err && err.code === 'ENOENT') return [];
        throw err;
    }

    const apps = [];
    const seen = new Set();
    const jsonFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.json') && !e.name.startsWith('.'))
        .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of jsonFiles) {
        const fullPath = path.join(appsDir, entry.name);
        try {
            const text = await fsp.readFile(fullPath, 'utf8');
            const parsed = JSON.parse(text);
            const fallbackId = entry.name.slice(0, -5);
            const normalized = normalizeManifest(parsed, { sanitizeUrl, fallbackId });
            if (!normalized || seen.has(normalized.id)) continue;
            seen.add(normalized.id);
            apps.push(normalized);
        } catch (_) {
            // Skip invalid/corrupt manifest files safely without breaking registry
        }
    }
    return apps;
}

async function registerManifestApp(appsDir = DEFAULT_APPS_DIR, payload, { sanitizeUrl, builtinIdSet, nowFn = Date.now } = {}) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        const err = new Error('Invalid app manifest payload');
        err.statusCode = 400;
        throw err;
    }
    const rawId = slugifyId(payload.id || payload.name || payload.label);
    if (!rawId || !APP_ID_RE.test(rawId)) {
        const err = new Error('App id must be 2-48 lowercase alphanumeric characters, hyphens, or underscores');
        err.statusCode = 400;
        throw err;
    }
    if (builtinIdSet && builtinIdSet.has(rawId)) {
        const err = new Error(`Cannot overwrite builtin app "${rawId}"`);
        err.statusCode = 409;
        throw err;
    }

    const existingFile = path.join(appsDir, `${rawId}.json`);
    let existing = null;
    try {
        existing = JSON.parse(await fsp.readFile(existingFile, 'utf8'));
    } catch (_) {
        existing = null;
    }

    const nowIso = new Date(nowFn()).toISOString();
    const mergedInput = {
        ...(existing || {}),
        ...payload,
        id: rawId,
        createdAt: (existing && existing.createdAt) || nowIso,
        updatedAt: nowIso,
    };

    const normalized = normalizeManifest(mergedInput, { sanitizeUrl, fallbackId: rawId });
    if (!normalized) {
        const err = new Error('App label and valid url (http://, https://, /, #, or \\\\) are required');
        err.statusCode = 400;
        throw err;
    }

    await fsp.mkdir(appsDir, { recursive: true });
    const tmpFile = `${existingFile}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
        await fsp.writeFile(tmpFile, JSON.stringify(normalized, null, 2) + '\n', 'utf8');
        await fsp.rename(tmpFile, existingFile);
    } catch (err) {
        await fsp.unlink(tmpFile).catch(() => {});
        throw err;
    }

    return { app: normalized, created: !existing };
}

async function unregisterManifestApp(appsDir = DEFAULT_APPS_DIR, rawId, { builtinIdSet } = {}) {
    const id = slugifyId(rawId);
    if (!id || !APP_ID_RE.test(id)) {
        const err = new Error('Invalid app id');
        err.statusCode = 400;
        throw err;
    }
    if (builtinIdSet && builtinIdSet.has(id)) {
        const err = new Error(`Cannot unregister builtin app "${id}"`);
        err.statusCode = 400;
        throw err;
    }
    const targetFile = path.join(appsDir, `${id}.json`);
    try {
        await fsp.unlink(targetFile);
        return { ok: true, id };
    } catch (err) {
        if (err && err.code === 'ENOENT') {
            const notFound = new Error(`Manifest app "${id}" not found`);
            notFound.statusCode = 404;
            throw notFound;
        }
        throw err;
    }
}

function enrichAppForCatalog(app, { badges = {}, pinnedSet = new Set() } = {}) {
    const id = app.id;
    const builtinMeta = BUILTIN_CATALOG_META[id] || {};
    const badge = badges[id] || null;

    let entryPoints = Array.isArray(app.entryPoints) && app.entryPoints.length
        ? app.entryPoints
        : (Array.isArray(builtinMeta.entryPoints) ? builtinMeta.entryPoints : null);

    if (!entryPoints || !entryPoints.length) {
        entryPoints = [{
            label: app.source === 'docker' ? 'Container Web UI' : 'ทางเข้าหลัก',
            url: app.url,
            type: String(app.url || '').startsWith('\\\\') ? 'smb' : 'ui',
        }];
    }

    let functions = Array.isArray(app.functions) && app.functions.length
        ? app.functions
        : (Array.isArray(builtinMeta.functions) ? builtinMeta.functions : null);

    if (!functions || !functions.length) {
        if (app.source === 'docker') {
            functions = [
                {
                    name: 'Docker Service',
                    description: app.containerName ? `Container: ${app.containerName}` : 'Auto-discovered container service',
                    endpoint: app.url,
                    method: 'GET',
                },
            ];
        } else if (app.source === 'bookmark') {
            functions = [
                {
                    name: 'Quick Bookmark',
                    description: app.description || 'ทางลัดที่ผู้ใช้เพิ่มเอง',
                    endpoint: app.url,
                    method: 'GET',
                },
            ];
        } else {
            functions = [
                {
                    name: 'Web Application',
                    description: app.description || builtinMeta.description || app.label,
                    endpoint: app.url,
                    method: 'GET',
                },
            ];
        }
    }

    let status = 'ready';
    if (badge && badge.tone) {
        if (badge.tone === 'red' || /offline|down|stop|error/i.test(String(badge.text || ''))) {
            status = 'offline';
        } else if (badge.tone === 'green' || badge.tone === 'cyan' || badge.tone === 'amber') {
            status = 'online';
        }
    } else if (app.source === 'docker' && app.state) {
        status = app.state === 'running' ? 'online' : 'offline';
    } else if (app.source === 'builtin' || app.source === 'manifest') {
        status = 'online';
    }

    return {
        ...app,
        description: app.description || builtinMeta.description || '',
        entryPoints,
        functions,
        badge,
        status,
        pinned: pinnedSet.has(id),
        removable: app.source === 'manifest',
    };
}

function summarizeCatalog(apps = []) {
    const bySource = {};
    const byCategory = {};
    let onlineApps = 0;
    let totalEntryPoints = 0;
    let totalFunctions = 0;
    let pinnedCount = 0;

    for (const app of apps) {
        const src = app.source || 'builtin';
        const cat = app.group || 'Other';
        bySource[src] = (bySource[src] || 0) + 1;
        byCategory[cat] = (byCategory[cat] || 0) + 1;
        if (app.status === 'online') onlineApps += 1;
        if (app.pinned) pinnedCount += 1;
        totalEntryPoints += Array.isArray(app.entryPoints) ? app.entryPoints.length : 0;
        totalFunctions += Array.isArray(app.functions) ? app.functions.length : 0;
    }

    return {
        totalApps: apps.length,
        onlineApps,
        totalEntryPoints,
        totalFunctions,
        pinnedCount,
        bySource,
        byCategory,
    };
}

module.exports = {
    DEFAULT_APPS_DIR,
    BUILTIN_CATALOG_META,
    loadManifestApps,
    registerManifestApp,
    unregisterManifestApp,
    enrichAppForCatalog,
    summarizeCatalog,
    slugifyId,
};
