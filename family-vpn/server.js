'use strict';
/**
 * family-vpn — self-hosted "Tailscale-lite" control plane on top of wg-easy.
 *
 *  - Sign-in: email one-time code (any email) + Google OIDC (when a client id is configured)
 *  - Users need admin approval (or an invite link); admins are config.adminEmails
 *  - Self-service devices: QR / .conf, device expiry + renew, per-device live stats
 *  - ACL profiles (apps / iot / full) enforced in lab-wireguard via iptables (lib/acl.js)
 *  - "Exit node" = internet grant, requested per device and approved separately (time-boxed)
 *  - Extra services (e.g. Home Assistant) requested per user and approved separately
 *  - Split DNS for VPN clients (lib/dns.js), audit log, Telegram + email notifications
 *
 * Public entry: Tailscale Funnel https://<host>:10000/vpn/  (Caddy /vpn/ inside the LAN/VPN)
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const QRCode = require('qrcode');

const { Store } = require('./lib/store');
const { WgEasy, buildClientConfig, buildEsp32Header, readEnvFile } = require('./lib/wg');
const { PROFILES, DNS_POLICIES, IPV4_RE, effectiveAccess, internetActive, activeP2pRules, buildRules, buildApplyScript } = require('./lib/acl');
const { SplitDns } = require('./lib/dns');
const { DnsFilter, normalizeDomain } = require('./lib/dns-filter');
const { Metrics, bkkParts } = require('./lib/metrics');
const { HealthMonitor } = require('./lib/health');
const { WsUdpRelay, buildRelayClientPy } = require('./lib/relay');
const { normalizeMac, sendWol, scanLanNeighbors } = require('./lib/wol');
const { sendMail, telegram, esc } = require('./lib/notify');

const CONF_DIR = process.env.FV_CONF_DIR || path.join(os.homedir(), '.config', 'family-vpn');
const CONFIG_FILE = path.join(CONF_DIR, 'config.json');
const DAY = 86400000;

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ── config ───────────────────────────────────────────────────────────────────
function loadConfig() {
    const defaults = {
        port: 8112,
        listen: '127.0.0.1',
        publicUrl: 'https://homelab.tail285279.ts.net:10000/vpn',
        adminUrl: 'https://homelab.tail285279.ts.net:8443/vpn/#admin',
        adminPort: 8113,
        adminFunnelPort: 8443,
        basePath: '/vpn',
        adminEmails: [],
        secret: '',
        google: { clientId: '', clientSecret: '' },
        labEnvFile: path.join(os.homedir(), 'projects', 'lab-stack', '.env'),
        vip: '10.10.10.1',
        vpnCidr: '10.10.10.0/24',
        hostIp: '192.168.1.123',
        lanCidr: '192.168.1.0/24',
        familyCidr: '10.10.10.128/25',
        familyFirst: 129,
        familyLast: 254,
        dnsBind: '172.19.0.1',
        dnsPort: 5454,
        dnsZone: 'fam',
        upstreamDns: ['1.1.1.1', '8.8.8.8'],
        dohEnabled: true,
        dnsCacheEnabled: true,
        wolBroadcast: '192.168.1.255',
        homeCountry: 'TH',
        // Single VPN VIP DNS so OS resolvers cannot bypass split-DNS (.fam / ad-block / SafeSearch) via public secondary DNS
        clientDns: ['10.10.10.1'],
        dnsOverrides: {
            'homelab.tail285279.ts.net': '10.10.10.1',
            'homelab.fam': '10.10.10.1',
            'home.fam': '10.10.10.1',
            'vpn.fam': '10.10.10.1',
            'pos.fam': '10.10.10.1',
            'english.fam': '10.10.10.1',
            'iot.fam': '10.10.10.1',
            'files.fam': '10.10.10.1',
            'ha.fam': '10.10.10.1',
        },
        deviceLimit: 5,
        deviceTtlDays: 180,
        iotTtlDays: 3650,
        sessionDays: 30,
        apps: [],
        services: [],
    };
    let cfg = {};
    try { cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const merged = { ...defaults, ...cfg, google: { ...defaults.google, ...(cfg.google || {}) } };
    if (!merged.secret) {
        merged.secret = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(CONF_DIR, { recursive: true, mode: 0o700 });
        fs.writeFileSync(CONFIG_FILE, JSON.stringify({ ...cfg, secret: merged.secret }, null, 2), { mode: 0o600 });
    }
    merged.adminEmails = merged.adminEmails.map((e) => e.toLowerCase());
    return merged;
}

const cfg = loadConfig();
const store = new Store(path.join(CONF_DIR, 'state.json'));
const metrics = new Metrics(path.join(CONF_DIR, 'metrics.json'));
const wg = new WgEasy({ envFile: cfg.labEnvFile });
const S = store.data;
S.p2pRules = S.p2pRules || {};
S.magicLinks = S.magicLinks || {};
S.wolHosts = S.wolHosts || {};
S.dnsFilter = S.dnsFilter || { allow: [], block: [] };

const FAM_SHORTCUTS = [
    { host: 'pos.fam', name: 'Mizan POS', icon: '🧾', url: 'http://pos.fam' },
    { host: 'english.fam', name: 'BrightSpeak', icon: '🗣️', url: 'http://english.fam' },
    { host: 'iot.fam', name: 'IoT Dashboard (ต้องมีสิทธิ์ 8095)', icon: '💡', url: 'http://iot.fam' },
    { host: 'files.fam', name: 'ไฟล์ของบ้าน', icon: '📁', url: 'http://files.fam' },
    { host: 'ha.fam', name: 'Home Assistant (ต้องมีสิทธิ์ 8123)', icon: '🏡', url: 'http://ha.fam' },
    { host: 'vpn.fam', name: 'Family VPN Portal', icon: '🛡️', url: 'http://vpn.fam' },
];
const INDEX_HTML = path.join(__dirname, 'public', 'index.html');
const GUIDE_HTML = path.join(__dirname, 'public', 'guide.html');
const GUIDE_ASSETS_DIR = path.join(__dirname, 'public', 'guide');
const PUBLIC_DIR = path.join(__dirname, 'public');

let fwStatus = { ok: null, at: 0, error: '' };
let lastStats = {};

// ── small helpers ────────────────────────────────────────────────────────────
const hmac = (s) => crypto.createHmac('sha256', cfg.secret).update(s).digest('hex');
const isEmail = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i.test(e);
const slug = (s, n = 12, fb = 'x') => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, n) || fb;
const isAdmin = (u) => !!u && u.role === 'admin' && u.status === 'active';
const link = (hash = '') => `${cfg.publicUrl}/${hash}`;
const adminLink = () => cfg.adminUrl || link('#admin');
const reqHost = (req) => String(req.headers.host || '').toLowerCase();
const isAdminPort = (req) => !!cfg.adminPort && reqHost(req).endsWith(`:${cfg.adminPort}`);
const isAdminFunnelPort = (req) => !!cfg.adminFunnelPort && reqHost(req).endsWith(`:${cfg.adminFunnelPort}`);
const isAdminOrigin = (req) => isAdminPort(req) || isAdminFunnelPort(req);
const publicOriginHost = (() => { try { return new URL(cfg.publicUrl).host.toLowerCase(); } catch (_) { return ''; } })();
const isPublicGoogleOrigin = (req) => !publicOriginHost || reqHost(req) === publicOriginHost;

function send(res, code, obj, headers = {}) {
    const body = typeof obj === 'string' ? obj : JSON.stringify(obj);
    res.writeHead(code, {
        'Content-Type': typeof obj === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
    });
    res.end(body);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (c) => {
            size += c.length;
            if (size > 64 * 1024) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => {
            if (!chunks.length) return resolve({});
            try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (_) { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
        });
        req.on('error', reject);
    });
}

function cookies(req) {
    const out = {};
    for (const part of (req.headers.cookie || '').split(';')) {
        const i = part.indexOf('=');
        if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
    return out;
}

function cookie(name, value, maxAgeSec) {
    return `${name}=${encodeURIComponent(value)}; Path=${cfg.basePath}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

function isTrustedProxyRemote(remote) {
    const r = String(remote || '').replace(/^::ffff:/, '');
    if (r === '127.0.0.1' || r === '::1') return true;
    // Docker bridge subnets (172.16.0.0/12) used by lab-caddy
    const m = r.match(/^172\.(\d+)\.\d+\.\d+$/);
    return !!(m && Number(m[1]) >= 16 && Number(m[1]) <= 31);
}

function clientIp(req) {
    const remote = req.socket.remoteAddress || '';
    if (isTrustedProxyRemote(remote)) {
        // Use the LAST X-Forwarded-For hop added by our trusted proxy (Tailscale/Caddy) so attackers cannot spoof the first entry to bypass rate limits
        const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
        if (xff.length) return xff[xff.length - 1];
    }
    return remote;
}

function safeEqualStr(a, b) {
    const ba = Buffer.from(String(a || ''), 'utf8');
    const bb = Buffer.from(String(b || ''), 'utf8');
    return ba.length > 0 && ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function isDangerousP2pIp(ip, containerIp = '') {
    if (!IPV4_RE.test(ip)) return true;
    if (ip === cfg.vip || (containerIp && ip === containerIp)) return true;
    const o = ip.split('.').map(Number);
    if (o[0] === 0 || o[0] === 127 || o[0] >= 224) return true;
    if (o[0] === 169 && o[1] === 254) return true;
    return false;
}

// Sliding-window rate limiter.
const hits = new Map();
function limited(key, max, windowMs) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) { hits.set(key, arr); return true; }
    arr.push(now);
    hits.set(key, arr);
    return false;
}
setInterval(() => {
    const now = Date.now();
    for (const [k, arr] of hits) if (!arr.some((t) => now - t < 3600000)) hits.delete(k);
}, 600000).unref();

class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

// ── sessions & users ─────────────────────────────────────────────────────────
let envSecretCache = { mtimeMs: -1, secret: '' };
function labSessionSecret() {
    try {
        const st = fs.statSync(cfg.labEnvFile);
        if (st.mtimeMs !== envSecretCache.mtimeMs) {
            envSecretCache = { mtimeMs: st.mtimeMs, secret: String(readEnvFile(cfg.labEnvFile).SESSION_SECRET || '') };
        }
        return envSecretCache.secret;
    } catch (_) {
        return '';
    }
}

function verifyLabAdminSession(token) {
    if (!token || typeof token !== 'string') return false;
    const secret = labSessionSecret();
    if (!secret || secret.length < 16) return false;
    const parts = token.split('.');
    if (parts.length !== 4 && parts.length !== 5) return false;
    const hasRole = parts.length === 5;
    const role = hasRole && String(parts[3]).toLowerCase() === 'family' ? 'family' : 'admin';
    if (role !== 'admin') return false;
    const payload = hasRole ? `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}` : `${parts[0]}.${parts[1]}.${parts[2]}`;
    const sigPart = hasRole ? parts[4] : parts[3];
    const want = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const got = Buffer.from(String(sigPart), 'utf8');
    const exp = Buffer.from(want, 'utf8');
    if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return false;
    const until = Number(parts[1]);
    return Number.isFinite(until) && until > Date.now();
}

function dashboardAdminUser(req) {
    // Trust lab-dashboard's HMAC-signed admin lab_session ONLY on non-Funnel internal origins (e.g. Homelab app / :443 / LAN)
    const host = reqHost(req);
    if (host.endsWith(':10000') || isAdminFunnelPort(req) || req.headers['tailscale-funnel-request']) return null;
    const tok = cookies(req).lab_session;
    if (!verifyLabAdminSession(tok)) return null;
    for (const email of cfg.adminEmails) {
        const u = S.users[email];
        if (u && u.role === 'admin' && u.status === 'active') return u;
    }
    return null;
}

function tailscaleAdminUser(req) {
    // Only trust Tailscale-User-Login on loopback Tailnet-only admin port (never AllowFunnel, never behind Caddy)
    const remote = req.socket.remoteAddress || '';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return null;
    if (req.headers['via']) return null;
    if (!isAdminPort(req)) return null;
    const tsLogin = String(req.headers['tailscale-user-login'] || '').trim().toLowerCase();
    if (!tsLogin || !cfg.adminEmails.includes(tsLogin)) return null;
    const u = S.users[tsLogin];
    return (u && u.role === 'admin' && u.status === 'active') ? u : null;
}

function currentUser(req) {
    const tok = cookies(req).fv_sess;
    if (tok) {
        const sess = S.sessions[hmac(tok)];
        if (sess && sess.expiresAt >= Date.now()) {
            const u = S.users[sess.email];
            if (u) return u;
        }
    }
    return tailscaleAdminUser(req) || dashboardAdminUser(req);
}

// Single-use 3-minute Telegram admin login tokens (in-memory only, burned on POST)
const tgLoginTokens = new Map();
function mintTgLoginToken(email) {
    const now = Date.now();
    for (const [k, v] of tgLoginTokens) if (v.expiresAt <= now) tgLoginTokens.delete(k);
    while (tgLoginTokens.size >= 10) {
        const oldest = tgLoginTokens.keys().next().value;
        if (oldest) tgLoginTokens.delete(oldest); else break;
    }
    const raw = crypto.randomBytes(24).toString('base64url');
    tgLoginTokens.set(hmac(`tglogin:${raw}`), { email, createdAt: now, expiresAt: now + 3 * 60000 });
    return raw;
}

function readRawBody(req, maxBytes = 4096) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (c) => {
            size += c.length;
            if (size > maxBytes) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function startSession(res, email, extraHeaders = []) {
    const tok = crypto.randomBytes(32).toString('base64url');
    S.sessions[hmac(tok)] = { email, createdAt: Date.now(), expiresAt: Date.now() + cfg.sessionDays * DAY };
    const now = Date.now();
    for (const [k, v] of Object.entries(S.sessions)) if (v.expiresAt < now) delete S.sessions[k];
    store.save();
    return [...extraHeaders, cookie('fv_sess', tok, cfg.sessionDays * 86400)];
}

function findInvite(code) {
    if (!code || typeof code !== 'string') return null;
    const inv = S.invites[code];
    if (!inv || inv.revoked || inv.expiresAt < Date.now() || inv.used >= inv.maxUses) return null;
    return inv;
}

// Called after an email address is proven (OTP or Google). Creates/updates the user.
async function signIn(email, name, via, inviteCode, ip) {
    email = email.toLowerCase();
    let u = S.users[email];
    const inv = findInvite(inviteCode);
    const invOk = inv && (!inv.email || inv.email === email);
    if (!u) {
        const admin = cfg.adminEmails.includes(email);
        u = {
            email,
            name: (name || email.split('@')[0]).slice(0, 60),
            role: admin ? 'admin' : 'member',
            status: admin || invOk ? 'active' : 'pending',
            createdAt: Date.now(),
            approvedAt: admin || invOk ? Date.now() : null,
            extraPorts: [],
            deviceLimit: cfg.deviceLimit,
            via,
        };
        S.users[email] = u;
        store.audit(email, 'user.signup', { via, invite: invOk ? inviteCode : null, ip });
        if (u.status === 'pending') {
            const id = store.newId('req');
            const reqObj = { id, type: 'user', email, status: 'pending', createdAt: Date.now(), reason: '' };
            S.requests[id] = reqObj;
            if (!limited('tg:signup', 20, 3600000)) {
                telegram(`🔐 <b>Family VPN</b> มีคนขอเข้าวง\n👤 ${esc(u.name)} &lt;${esc(email)}&gt;\nผ่าน: ${esc(via)} · IP ${esc(ip)}\n\nกดตัดสินจากด้านล่างได้เลย:`, requestButtons(reqObj));
            }
        }
    }
    if (invOk && u.status === 'pending') {
        u.status = 'active';
        u.approvedAt = Date.now();
        for (const r of Object.values(S.requests)) if (r.type === 'user' && r.email === email && r.status === 'pending') Object.assign(r, { status: 'approved', decidedAt: Date.now(), decidedBy: 'invite' });
    }
    if (invOk) {
        inv.used += 1;
        inv.usedBy = [...(inv.usedBy || []), email];
        if (inv.extraPorts && inv.extraPorts.length) u.extraPorts = [...new Set([...(u.extraPorts || []), ...inv.extraPorts])];
        store.audit(email, 'invite.used', { code: inviteCode });
    }
    u.lastLoginAt = Date.now();
    store.audit(email, 'login', { via, ip });
    store.save();
    return u;
}

// ── devices ──────────────────────────────────────────────────────────────────
function userDevices(email) {
    return Object.values(S.devices).filter((d) => d.owner === email && d.status !== 'removed');
}

function deviceDnsName(d) {
    return `${slug(d.name, 20, d.kind)}-${d.id.slice(-4)}.${cfg.dnsZone}`;
}

function deviceView(d, withAdmin = false) {
    const st = lastStats[d.publicKey] || {};
    const todayBytes = metrics.todayDeviceBytes(d.id);
    const acc = effectiveAccess(d, S.users[d.owner], Date.now(), todayBytes);
    const v = {
        id: d.id, name: d.name, kind: d.kind, owner: d.owner, address: d.address, dnsName: deviceDnsName(d),
        profile: d.profile, status: d.status, createdAt: d.createdAt, expiresAt: d.expiresAt, rotatedAt: d.rotatedAt || 0,
        internetUntil: d.internetUntil || null, internet: acc.internet, internetBlockedReason: acc.internetBlockedReason || '',
        allowed: acc.allowed, blocked: acc.blocked, ports: acc.ports,
        dnsPolicy: acc.dnsPolicy, speedMbps: acc.speedMbps,
        dailyQuotaGb: Number(d.dailyQuotaGb) || 0, quotaAction: d.quotaAction || 'block_internet', todayBytes, quotaHit: acc.quotaHit,
        schedule: d.schedule || null, curfewHit: acc.curfewHit,
        watchOffline: !!d.watchOffline, watchHours: d.watchHours || '24/7', offlineMin: Number(d.offlineMin) || 15,
        watchAnomaly: d.watchAnomaly !== false,
        wolMac: d.wolMac || '', wolTarget: d.wolTarget || '', wolPort: Number(d.wolPort) || 9, lastWolAt: d.lastWolAt || 0,
        online: !!st.online, latestHandshake: st.latestHandshake || 0, rx: st.rx || 0, tx: st.tx || 0,
    };
    if (withAdmin) {
        v.endpoint = st.endpoint || '';
        v.lastEndpointIp = d.lastEndpointIp || '';
        v.lastEndpointCountry = d.lastEndpointCountry || '';
        v.lastEndpointCountryName = d.lastEndpointCountryName || '';
        v.lastEndpointCity = d.lastEndpointCity || '';
        v.lastEndpointIsp = d.lastEndpointIsp || '';
        v.lastAnomaly = d.lastAnomaly || null;
        v.knownIpsCount = Array.isArray(d.knownIps) ? d.knownIps.length : 0;
    }
    return v;
}

async function allocateAddress() {
    const used = new Set((await wg.listClients()).map((c) => c.address));
    const base = cfg.vip.split('.').slice(0, 3).join('.');
    for (let i = cfg.familyFirst; i <= cfg.familyLast; i++) {
        const ip = `${base}.${i}`;
        if (!used.has(ip)) return ip;
    }
    throw new HttpError(507, 'ที่อยู่ในวง family เต็มแล้ว');
}

let createChain = Promise.resolve();
function createDevice(owner, name, kind) {
    // serialise: address allocation + wg-easy create must not race
    const job = createChain.then(async () => {
        const u = S.users[owner];
        const address = await allocateAddress();
        const wgName = `fv-${slug(owner.split('@')[0], 10)}-${slug(name, 10)}-${crypto.randomBytes(2).toString('hex')}`;
        const c = await wg.createClient(wgName);
        try {
            await wg.setAddress(c.id, address);
        } catch (e) {
            await wg.remove(c.id).catch(() => {});
            throw e;
        }
        const id = store.newId('dev');
        const d = {
            id, owner, name: name.slice(0, 40), kind, wgClientId: c.id, wgName, publicKey: c.publicKey, address,
            profile: kind === 'iot' ? 'iot' : 'apps', status: 'active', createdAt: Date.now(),
            expiresAt: Date.now() + (kind === 'iot' ? cfg.iotTtlDays : cfg.deviceTtlDays) * DAY,
            internetUntil: null, extraPorts: [],
            dnsPolicy: kind === 'iot' ? 'off' : (u && DNS_POLICIES[u.defaultDnsPolicy] ? u.defaultDnsPolicy : (isAdmin(u) ? 'off' : 'ads')),
            speedMbps: 0, dailyQuotaGb: 0, quotaAction: 'block_internet',
            schedule: null, watchOffline: kind === 'iot', watchHours: '24/7', offlineMin: 15,
            watchAnomaly: true, wolMac: '', wolTarget: '', wolPort: 9,
        };
        S.devices[id] = d;
        store.audit(owner, 'device.create', { id, name: d.name, kind, address });
        store.save();
        await reconcile('device.create');
        if (!fwStatus.ok) {
            await wg.disable(c.id).catch(() => {});
            throw new HttpError(500, `สร้างเครื่องได้แต่ตั้งไฟร์วอลล์ไม่สำเร็จ เลยปิดไว้ก่อน: ${fwStatus.error}`);
        }
        if (!isAdmin(u)) telegram(`📱 <b>Family VPN</b> ${esc(u.name)} เพิ่มเครื่อง <b>${esc(d.name)}</b> (${esc(kind)}) → ${esc(address)}`);
        return d;
    });
    createChain = job.catch(() => {});
    return job;
}

async function removeDevice(d, who) {
    relay.disconnectDevice(d.id);
    await wg.remove(d.wgClientId).catch((e) => log('wg remove failed (continuing):', e.message));
    d.status = 'removed';
    d.removedAt = Date.now();
    store.audit(who, 'device.remove', { id: d.id, name: d.name, owner: d.owner });
    store.save();
    await reconcile('device.remove');
}

function rotateDevice(d, who) {
    const job = createChain.then(async () => {
        const oldWgId = d.wgClientId;
        const oldAddress = d.address;
        const wgName = `fv-${slug(d.owner.split('@')[0], 10)}-${slug(d.name, 10)}-${crypto.randomBytes(2).toString('hex')}`;
        // Create replacement client first so a wg-easy failure never leaves the device deleted
        const c = await wg.createClient(wgName);
        try {
            await wg.remove(oldWgId).catch((e) => log('rotate remove old failed (continuing):', e.message));
            await wg.setAddress(c.id, oldAddress);
        } catch (e) {
            await wg.remove(c.id).catch(() => {});
            throw e;
        }
        d.wgClientId = c.id;
        d.wgName = wgName;
        d.publicKey = c.publicKey;
        d.rotatedAt = Date.now();
        relay.disconnectDevice(d.id);
        store.audit(who, 'device.rotate', { id: d.id, name: d.name, address: oldAddress });
        store.save();
        await reconcile('device.rotate');
        return d;
    });
    createChain = job.catch(() => {});
    return job;
}

function relayToken(d) {
    return hmac(`relay:${d.id}:${d.publicKey || ''}`).slice(0, 32);
}

async function deviceConfig(d, variant) {
    const raw = await wg.rawConfig(d.wgClientId);
    const isTcp = variant === 'apps-tcp' || variant === 'internet-tcp';
    const baseVariant = variant.startsWith('internet') ? 'internet' : 'apps';
    const extraAllowedIps = [];
    if (baseVariant === 'apps') {
        if (d.profile === 'full') {
            extraAllowedIps.push(cfg.vpnCidr, cfg.lanCidr);
        } else {
            for (const pr of activeP2pRules(S.p2pRules, S.devices, Date.now())) {
                if (pr.fromIp === d.address && pr.toIp) extraAllowedIps.push(`${pr.toIp}/32`);
            }
        }
    }
    return buildClientConfig(raw, {
        variant: baseVariant,
        vip: cfg.vip,
        dns: cfg.clientDns,
        endpointOverride: isTcp ? '127.0.0.1:51820' : '',
        extraAllowedIps,
    });
}

// ── reconcile: wg-easy state + expiry + firewall ─────────────────────────────
let reconciling = null;
let reconcileAgain = false;
let lastFwAlert = 0;

function reconcile(reason) {
    if (reconciling) { reconcileAgain = true; return reconciling; }
    reconciling = (async () => {
        try {
            await reconcileOnce(reason);
        } catch (e) {
            fwStatus = { ok: false, at: Date.now(), error: e.message };
            log('reconcile failed:', e.message);
        }
    })().finally(() => {
        reconciling = null;
        if (reconcileAgain) { reconcileAgain = false; reconcile('again'); }
    });
    return reconciling;
}

async function reconcileOnce(reason) {
    const now = Date.now();
    const clients = await wg.listClients();
    const byId = new Map(clients.map((c) => [c.id, c]));
    lastStats = await wg.dump();
    metrics.record({ devices: S.devices, stats: lastStats, dnsStats: dns.stats, now });
    const todayKey = bkkParts(now).day;

    for (const r of Object.values(S.p2pRules || {})) {
        if (!r.revoked && r.expiresAt && r.expiresAt <= now) {
            r.revoked = true;
            r.expiredAuto = true;
            store.audit('system', 'p2p.expired', { id: r.id, note: r.note || '' });
        }
    }
    for (const [k, ml] of Object.entries(S.magicLinks || {})) {
        if (ml.expiresAt + DAY < now) delete S.magicLinks[k];
    }
    for (const [email, rec] of Object.entries(S.otps || {})) {
        if (!rec || rec.expiresAt + 60000 < now) delete S.otps[email];
    }

    for (const d of Object.values(S.devices)) {
        if (d.status === 'removed') continue;
        const c = byId.get(d.wgClientId);
        if (!c) {
            d.status = 'removed';
            d.removedAt = now;
            store.audit('system', 'device.vanished', { id: d.id, name: d.name, owner: d.owner });
            continue;
        }
        d.publicKey = c.publicKey;
        const owner = S.users[d.owner];
        if (d.status === 'active' && d.expiresAt && d.expiresAt <= now) {
            d.status = 'expired';
            store.audit('system', 'device.expired', { id: d.id, name: d.name, owner: d.owner });
            if (owner) sendMail(owner.email, 'เครื่องของคุณหมดอายุใน Family VPN', `<p>เครื่อง <b>${esc(d.name)}</b> หมดอายุแล้ว เข้า <a href="${esc(link())}">${esc(link())}</a> แล้วกด "ต่ออายุ" เพื่อใช้ต่อ</p>`);
        }
        if (typeof d.internetUntil === 'number' && d.internetUntil <= now) {
            d.internetUntil = null;
            store.audit('system', 'internet.expired', { id: d.id, name: d.name, owner: d.owner });
            if (owner) sendMail(owner.email, 'สิทธิ์ออกเน็ตผ่านบ้านหมดแล้ว', `<p>สิทธิ์ออกเน็ตของเครื่อง <b>${esc(d.name)}</b> หมดแล้ว ในแอป WireGuard ให้สลับกลับไปใช้ tunnel <b>บ้าน-แอป</b> (ถ้ายังเปิด tunnel ออกเน็ตไว้ เน็ตจะใช้ไม่ได้)</p>`);
        }
        if (c.address !== d.address) {
            log(`device ${d.id} address drifted ${c.address} -> restoring ${d.address}`);
            await wg.setAddress(c.id, d.address);
        }
        const todayBytes = metrics.todayDeviceBytes(d.id, now);
        const acc = effectiveAccess(d, owner, now, todayBytes);
        if (acc.quotaHit && d.quotaNotifiedDay !== todayKey) {
            d.quotaNotifiedDay = todayKey;
            store.audit('system', 'quota.exceeded', { id: d.id, name: d.name, gb: d.dailyQuotaGb, action: d.quotaAction || 'block_internet' });
            telegram(`📊 <b>Family VPN โควต้าวันนี้เต็มแล้ว</b>\n🖥️ <b>${esc(d.name)}</b> (${esc(owner ? owner.name : d.owner)}) ใช้ครบ ${esc(d.dailyQuotaGb)} GB\nมาตรการ: ${d.quotaAction === 'block_all' ? 'ปิดเครื่องจนถึงเที่ยงคืน' : 'ตัดเฉพาะออกเน็ต (แอปในบ้านยังใช้ได้)'}`);
        }
        const want = acc.allowed;
        if (c.enabled !== want) await (want ? wg.enable(c.id) : wg.disable(c.id));
    }
    store.save();
    relay.pruneUnauthorized();

    const mqttIp = await wg.resolveContainerIp('lab-emqx');
    const rules = buildRules({
        devices: S.devices,
        users: S.users,
        p2pRules: S.p2pRules,
        cfg,
        now,
        getTodayBytes: (id) => metrics.todayDeviceBytes(id, now),
        mqttIp,
    });
    const script = buildApplyScript(rules);
    const r = await wg.execScript(script);
    if (r.code === 0 && r.out.includes('FV_OK')) {
        if (fwStatus.ok === false) log('firewall recovered');
        fwStatus = { ok: true, at: now, error: '', reason, tcLimited: rules.tcLimits.length, mqttTarget: rules.mqttTarget, masquerade: true };
    } else {
        fwStatus = { ok: false, at: now, error: (r.err || r.out || `exit ${r.code}`).slice(-300), reason, tcLimited: 0, mqttTarget: rules.mqttTarget, masquerade: false };
        log('firewall apply failed:', fwStatus.error);
        if (now - lastFwAlert > 3600000) {
            lastFwAlert = now;
            telegram(`⚠️ <b>Family VPN</b> ตั้ง iptables ใน lab-wireguard ไม่สำเร็จ: <code>${esc(fwStatus.error)}</code>`);
        }
    }
    health.checkExpiryWarnings(now);
    health.checkOfflineWatch(now);
    health.checkEndpointAnomalies(now).catch(() => {});
}

// Re-apply immediately when lab-wireguard (re)starts — its iptables live in the container netns.
function watchDockerEvents() {
    const p = spawn('docker', ['events', '--filter', 'container=lab-wireguard', '--filter', 'event=start', '--format', '{{.Action}}'], { stdio: ['ignore', 'pipe', 'ignore'] });
    p.stdout.on('data', () => { log('lab-wireguard started -> reconcile'); setTimeout(() => reconcile('container.start'), 4000); });
    p.on('close', () => setTimeout(watchDockerEvents, 10000));
    p.on('error', () => {});
}

// ── DNS + Filter + Health + Relay ────────────────────────────────────────────
const dnsFilter = new DnsFilter({
    cacheDir: path.join(CONF_DIR, 'blocklists'),
    getCustom: () => S.dnsFilter || { allow: [], block: [] },
    log,
});
function dnsOverrides() {
    const m = new Map(Object.entries(cfg.dnsOverrides).map(([k, v]) => [k.toLowerCase(), v]));
    for (const d of Object.values(S.devices)) {
        if (d.status === 'active' && d.address) m.set(deviceDnsName(d), d.address);
    }
    return m;
}
const dns = new SplitDns({
    bind: cfg.dnsBind,
    port: cfg.dnsPort,
    upstream: cfg.upstreamDns,
    dohEnabled: cfg.dohEnabled !== false,
    cacheEnabled: cfg.dnsCacheEnabled !== false,
    zone: cfg.dnsZone,
    overrides: dnsOverrides,
    filter: dnsFilter,
    log,
});
const health = new HealthMonitor({
    getWgHost: () => readEnvFile(cfg.labEnvFile).WG_HOST || '',
    getState: () => S,
    getStats: () => lastStats,
    telegram,
    sendMail,
    link,
    adminLink,
    esc,
    log,
    save: () => store.save(),
    homeCountry: cfg.homeCountry || 'TH',
});
const relay = new WsUdpRelay({
    basePath: cfg.basePath,
    wgHost: '127.0.0.1',
    wgPort: 51820,
    authorize: (devId, token) => {
        const d = S.devices[devId];
        if (!d || d.status !== 'active') return { ok: false };
        const acc = effectiveAccess(d, S.users[d.owner], Date.now(), metrics.todayDeviceBytes(d.id));
        if (!acc.allowed) return { ok: false };
        const want = relayToken(d);
        if (!token || token.length !== want.length) return { ok: false };
        return { ok: crypto.timingSafeEqual(Buffer.from(token), Buffer.from(want)) };
    },
    log,
});

// ── Google OIDC ──────────────────────────────────────────────────────────────
const googleEnabled = () => !!(cfg.google.clientId && cfg.google.clientSecret);
const googleRedirect = () => `${cfg.publicUrl}/auth/google/callback`;

function postForm(url, form) {
    return new Promise((resolve, reject) => {
        const body = new URLSearchParams(form).toString();
        const req = https.request(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }, timeout: 15000 }, (res) => {
            let data = '';
            res.on('data', (c) => { data += c; });
            res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(data) }); } catch (e) { reject(e); } });
        });
        req.on('timeout', () => req.destroy(new Error('google token timeout')));
        req.on('error', reject);
        req.end(body);
    });
}

// ── API ──────────────────────────────────────────────────────────────────────
function publicInfo(req = null) {
    const allowGoogle = googleEnabled() && (!req || isPublicGoogleOrigin(req));
    return {
        googleEnabled: allowGoogle,
        adminOrigin: !!(req && isAdminOrigin(req)),
        apps: cfg.apps,
        famShortcuts: FAM_SHORTCUTS,
        services: cfg.services.map(({ id, name, desc, port, url }) => ({ id, name, desc, port, url })),
        profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, v]) => [k, { label: v.label, desc: v.desc }])),
        dnsPolicies: Object.fromEntries(Object.entries(DNS_POLICIES).map(([k, v]) => [k, { label: v.label, desc: v.desc }])),
        vip: cfg.vip,
        dnsZone: cfg.dnsZone,
    };
}

function meView(u) {
    return {
        user: { email: u.email, name: u.name, role: u.role, status: u.status, extraPorts: u.extraPorts || [], deviceLimit: u.deviceLimit, createdAt: u.createdAt },
        devices: userDevices(u.email).map((d) => deviceView(d)),
        requests: Object.values(S.requests).filter((r) => r.email === u.email).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30),
    };
}

function getDeviceFor(u, id) {
    const d = S.devices[id];
    if (!d || d.status === 'removed') throw new HttpError(404, 'ไม่พบเครื่องนี้');
    if (d.owner !== u.email && !isAdmin(u)) throw new HttpError(403, 'ไม่ใช่เครื่องของคุณ');
    return d;
}

function notifyUser(email, subject, html) {
    if (S.users[email]) sendMail(email, subject, `${html}<p><a href="${esc(link())}">${esc(link())}</a></p>`);
}

function requestButtons(r) {
    if (r.type === 'user') {
        return [
            [
                { text: '✅ อนุมัติ (🛡️ กันโฆษณา)', callback_data: `fva_ads:${r.id}` },
                { text: '✅ อนุมัติ (👨‍👩‍👧 เด็ก)', callback_data: `fva_fam:${r.id}` },
            ],
            [
                { text: '✅ อนุมัติ (🔓 ไม่กรอง)', callback_data: `fva_off:${r.id}` },
                { text: '❌ ไม่อนุมัติ', callback_data: `fvd:${r.id}` },
            ],
            [
                { text: '⏸️ ข้ามไว้ก่อน', callback_data: `fvs:${r.id}` },
                { text: '🔗 เปิดหน้าแอดมิน', url: adminLink() },
            ],
        ];
    }
    const approveLabel = r.type === 'internet'
        ? `✅ อนุมัติ (${r.days ? `${r.days} วัน` : 'ถาวร'})`
        : '✅ อนุมัติสิทธิ์';
    return [
        [
            { text: approveLabel, callback_data: `fva:${r.id}` },
            { text: '❌ ไม่อนุมัติ', callback_data: `fvd:${r.id}` },
        ],
        [
            { text: '⏸️ ข้ามไว้ก่อน', callback_data: `fvs:${r.id}` },
            { text: '🔗 เปิดหน้าแอดมิน', url: adminLink() },
        ],
    ];
}

function isLoopbackInternal(req) {
    const remote = req.socket.remoteAddress || '';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return false;
    if (req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.headers['forwarded'] || req.headers['tailscale-user-login']) return false;
    const got = String(req.headers['x-fv-internal'] || '');
    const want = hmac('fv-tg-internal');
    if (got.length !== want.length) return false;
    return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function decideRequest(r, approve, admin, body) {
    if (r.status !== 'pending') throw new HttpError(409, 'คำขอนี้ถูกตัดสินไปแล้ว');
    r.status = approve ? 'approved' : 'denied';
    r.decidedAt = Date.now();
    r.decidedBy = admin.email;
    r.note = String(body.note || '').slice(0, 300);
    const u = S.users[r.email];
    if (r.type === 'user' && u) {
        if (approve) {
            u.status = 'active';
            u.approvedAt = Date.now();
            if (body.dnsPolicy && DNS_POLICIES[body.dnsPolicy]) {
                u.defaultDnsPolicy = body.dnsPolicy;
                r.grantedDnsPolicy = body.dnsPolicy;
            }
            notifyUser(u.email, 'อนุมัติเข้าวง Family VPN แล้ว', '<p>แอดมินอนุมัติแล้ว เข้าไปเพิ่มเครื่องและสแกน QR ได้เลย</p>');
        } else {
            u.status = 'suspended';
            notifyUser(u.email, 'คำขอเข้าวง Family VPN ไม่ได้รับอนุมัติ', `<p>${esc(r.note)}</p>`);
        }
    } else if (r.type === 'internet') {
        const d = S.devices[r.deviceId];
        if (approve && d && d.status !== 'removed') {
            const days = body.days !== undefined ? Number(body.days) : r.days;
            d.internetUntil = days > 0 ? Date.now() + days * DAY : 'forever';
            r.grantedDays = days;
            notifyUser(r.email, 'อนุมัติออกเน็ตผ่านบ้านแล้ว', `<p>เครื่อง <b>${esc(d.name)}</b> ออกเน็ตผ่านบ้านได้${days > 0 ? ` ${days} วัน` : 'แบบไม่หมดอายุ'} เข้าพอร์ทัลแล้วสแกน QR <b>"บ้าน-ออกเน็ต"</b> เพิ่มอีก tunnel</p>`);
        } else if (!approve) {
            notifyUser(r.email, 'คำขอออกเน็ตผ่านบ้านไม่ได้รับอนุมัติ', `<p>${esc(r.note)}</p>`);
        }
    } else if (r.type === 'service' && u) {
        const svc = cfg.services.find((s) => s.id === r.serviceId);
        if (approve && svc) {
            u.extraPorts = [...new Set([...(u.extraPorts || []), svc.port])];
            notifyUser(u.email, `อนุมัติสิทธิ์ ${svc.name} แล้ว`, `<p>ใช้งานได้ที่ ${esc(svc.url || '')}</p>`);
        } else if (!approve) {
            notifyUser(r.email, 'คำขอสิทธิ์เพิ่มไม่ได้รับอนุมัติ', `<p>${esc(r.note)}</p>`);
        }
    }
    store.audit(admin.email, `request.${r.status}`, { id: r.id, type: r.type, email: r.email, deviceId: r.deviceId, serviceId: r.serviceId });
    store.save();
}

async function handleApi(req, res, p, u, ip) {
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const body = method === 'GET' ? {} : await readBody(req);

    // --- auth ---
    if (method === 'POST' && p === '/api/auth/email/start') {
        const email = String(body.email || '').trim().toLowerCase();
        if (!isEmail(email)) throw new HttpError(400, 'อีเมลไม่ถูกต้อง');
        if (limited(`otp-ip:${ip}`, 10, 3600000) || limited(`otp-email:${email}`, 5, 3600000) || limited(`otp-1m:${email}`, 1, 60000)) {
            throw new HttpError(429, 'ขอรหัสถี่เกินไป รอสักครู่แล้วลองใหม่');
        }
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        S.otps = S.otps || {};
        S.otps[email] = { hash: hmac(`${email}:${code}`), expiresAt: Date.now() + 10 * 60000, attempts: 0 };
        store.save();
        const r = await sendMail(email, `รหัสเข้าสู่ระบบ Family VPN: ${code}`,
            `<p>รหัสเข้าสู่ระบบ Family VPN ของบ้าน:</p><h1 style="letter-spacing:6px">${code}</h1><p>หมดอายุใน 10 นาที ถ้าไม่ได้ขอเอง ไม่ต้องทำอะไร</p>`);
        if (!r.ok) { log('otp mail failed:', r.out); throw new HttpError(502, 'ส่งอีเมลไม่สำเร็จ ลองใหม่อีกครั้ง'); }
        store.audit(email, 'otp.sent', { ip });
        return send(res, 200, { ok: true });
    }
    if (method === 'POST' && p === '/api/auth/email/verify') {
        const email = String(body.email || '').trim().toLowerCase();
        const code = String(body.code || '').replace(/\D/g, '');
        const rec = (S.otps || {})[email];
        if (limited(`verify-ip:${ip}`, 30, 3600000)) throw new HttpError(429, 'ลองผิดบ่อยเกินไป');
        if (!rec || rec.expiresAt < Date.now() || rec.attempts >= 5) throw new HttpError(400, 'รหัสหมดอายุ ขอรหัสใหม่');
        rec.attempts += 1;
        const ok = crypto.timingSafeEqual(Buffer.from(rec.hash), Buffer.from(hmac(`${email}:${code}`)));
        if (!ok) { store.save(); throw new HttpError(400, `รหัสไม่ถูกต้อง (เหลือ ${5 - rec.attempts} ครั้ง)`); }
        delete S.otps[email];
        const user = await signIn(email, body.name, 'email', body.invite, ip);
        return send(res, 200, { ok: true, status: user.status }, { 'Set-Cookie': startSession(res, email) });
    }
    if (method === 'POST' && p === '/api/auth/logout') {
        const tok = cookies(req).fv_sess;
        if (tok) { delete S.sessions[hmac(tok)]; store.save(); }
        return send(res, 200, { ok: true }, { 'Set-Cookie': cookie('fv_sess', '', 0) });
    }
    if (method === 'GET' && p === '/api/info') return send(res, 200, publicInfo(req));

    if (!u) throw new HttpError(401, 'ต้องเข้าสู่ระบบก่อน');

    // --- member ---
    if (method === 'GET' && p === '/api/me') {
        // Sliding 30-day session renewal so active admin/member browsers stay logged in seamlessly
        const hdrs = {};
        const tok = cookies(req).fv_sess;
        if (tok) {
            const sess = S.sessions[hmac(tok)];
            if (sess && sess.expiresAt - Date.now() < Math.max(1, cfg.sessionDays - 10) * DAY) {
                sess.expiresAt = Date.now() + cfg.sessionDays * DAY;
                store.save();
                hdrs['Set-Cookie'] = cookie('fv_sess', tok, cfg.sessionDays * 86400);
            }
        }
        return send(res, 200, { ...publicInfo(req), ...meView(u), isAdmin: isAdmin(u) }, hdrs);
    }

    if (method === 'POST' && p === '/api/me') {
        if (body.name) u.name = String(body.name).trim().slice(0, 60) || u.name;
        store.save();
        return send(res, 200, { ok: true });
    }

    if (u.status !== 'active') throw new HttpError(403, 'บัญชีรออนุมัติจากแอดมิน');

    if (method === 'POST' && p === '/api/devices') {
        const name = String(body.name || '').trim();
        const kind = ['phone', 'pc', 'tablet', 'iot', 'other'].includes(body.kind) ? body.kind : 'phone';
        if (!name) throw new HttpError(400, 'ตั้งชื่อเครื่องก่อน');
        if (kind === 'iot' && !isAdmin(u)) throw new HttpError(403, 'อุปกรณ์ IoT ให้แอดมินเพิ่ม');
        const limit = isAdmin(u) ? 100 : (u.deviceLimit || cfg.deviceLimit);
        if (userDevices(u.email).length >= limit) throw new HttpError(409, `เพิ่มได้สูงสุด ${limit} เครื่อง ลบเครื่องเก่าก่อน`);
        if (limited(`dev-create:${u.email}`, 10, 3600000)) throw new HttpError(429, 'เพิ่มเครื่องถี่เกินไป');
        const d = await createDevice(u.email, name, kind);
        return send(res, 200, { ok: true, device: deviceView(d) });
    }

    let m = p.match(/^\/api\/devices\/([\w]+)\/(config|qr)$/);
    if (method === 'GET' && m) {
        const d = getDeviceFor(u, m[1]);
        const rawVar = new URL(req.url, 'http://x').searchParams.get('variant') || 'apps';
        const variant = ['apps', 'internet', 'apps-tcp', 'internet-tcp'].includes(rawVar) ? rawVar : 'apps';
        const acc = effectiveAccess(d, S.users[d.owner], Date.now(), metrics.todayDeviceBytes(d.id));
        if (!acc.allowed) throw new HttpError(403, 'เครื่องนี้ถูกปิด/หมดอายุ');
        if (variant.startsWith('internet') && !acc.internet) throw new HttpError(403, 'ยังไม่ได้รับอนุมัติออกเน็ต');
        const conf = await deviceConfig(d, variant);
        store.audit(u.email, 'device.config', { id: d.id, variant, format: m[2] });
        const tunnel = { apps: 'home-apps', internet: 'home-internet', 'apps-tcp': 'home-apps-tcp', 'internet-tcp': 'home-internet-tcp' }[variant];
        if (m[2] === 'qr') {
            const svg = await QRCode.toString(conf, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, width: 360 });
            return send(res, 200, svg, { 'Content-Type': 'image/svg+xml' });
        }
        return send(res, 200, conf, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${tunnel}.conf"` });
    }

    m = p.match(/^\/api\/devices\/([\w]+)\/relay-script$/);
    if (method === 'GET' && m) {
        const d = getDeviceFor(u, m[1]);
        const acc = effectiveAccess(d, S.users[d.owner], Date.now(), metrics.todayDeviceBytes(d.id));
        if (!acc.allowed) throw new HttpError(403, 'เครื่องนี้ถูกปิด/หมดอายุ');
        const wssUrl = `${cfg.publicUrl.replace(/^http/, 'ws')}/relay?d=${encodeURIComponent(d.id)}&t=${encodeURIComponent(relayToken(d))}`;
        const py = buildRelayClientPy({ wssUrl, deviceName: d.name, localPort: 51820 });
        store.audit(u.email, 'device.relay_script', { id: d.id });
        return send(res, 200, py, { 'Content-Type': 'text/x-python; charset=utf-8', 'Content-Disposition': `attachment; filename="fv-relay-${slug(d.name, 16, 'dev')}.py"` });
    }

    m = p.match(/^\/api\/devices\/([\w]+)\/esp32-header$/);
    if (method === 'GET' && m) {
        const d = getDeviceFor(u, m[1]);
        if (d.kind !== 'iot' && !isAdmin(u)) throw new HttpError(403, 'เฉพาะอุปกรณ์ IoT หรือแอดมิน');
        const acc = effectiveAccess(d, S.users[d.owner], Date.now(), metrics.todayDeviceBytes(d.id));
        if (!acc.allowed) throw new HttpError(403, 'เครื่องนี้ถูกปิด/หมดอายุ');
        const raw = await wg.rawConfig(d.wgClientId);
        const hdr = buildEsp32Header(raw, { device: d, vip: cfg.vip, wgHost: readEnvFile(cfg.labEnvFile).WG_HOST || '' });
        store.audit(u.email, 'device.esp32_header', { id: d.id });
        return send(res, 200, hdr, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="wg_config_${slug(d.name, 16, 'esp32')}.h"` });
    }

    m = p.match(/^\/api\/devices\/([\w]+)\/rotate$/);
    if (method === 'POST' && m) {
        const d = getDeviceFor(u, m[1]);
        if (limited(`rotate:${d.id}`, 5, 3600000)) throw new HttpError(429, 'หมุนคีย์ถี่เกินไป รอสักครู่');
        await rotateDevice(d, u.email);
        return send(res, 200, { ok: true, device: deviceView(d, isAdmin(u)) });
    }

    m = p.match(/^\/api\/devices\/([\w]+)\/renew$/);
    if (method === 'POST' && m) {
        const d = getDeviceFor(u, m[1]);
        if (!['active', 'expired'].includes(d.status)) throw new HttpError(409, 'เครื่องนี้ถูกแอดมินปิดไว้');
        d.status = 'active';
        d.expiresAt = Date.now() + (d.kind === 'iot' ? cfg.iotTtlDays : cfg.deviceTtlDays) * DAY;
        store.audit(u.email, 'device.renew', { id: d.id });
        await reconcile('device.renew');
        return send(res, 200, { ok: true, device: deviceView(d) });
    }

    m = p.match(/^\/api\/devices\/([\w]+)$/);
    if (method === 'DELETE' && m) {
        const d = getDeviceFor(u, m[1]);
        await removeDevice(d, u.email);
        return send(res, 200, { ok: true });
    }
    if (method === 'POST' && m) {
        const d = getDeviceFor(u, m[1]);
        if (body.name) d.name = String(body.name).trim().slice(0, 40) || d.name;
        store.save();
        return send(res, 200, { ok: true, device: deviceView(d) });
    }

    if (method === 'POST' && p === '/api/requests') {
        if (limited(`req:${u.email}`, 10, DAY)) throw new HttpError(429, 'ส่งคำขอถี่เกินไป');
        const reason = String(body.reason || '').trim().slice(0, 300);
        const pend = Object.values(S.requests).filter((r) => r.email === u.email && r.status === 'pending');
        const id = store.newId('req');
        let r;
        if (body.type === 'internet') {
            const d = getDeviceFor(u, body.deviceId);
            if (pend.some((x) => x.type === 'internet' && x.deviceId === d.id)) throw new HttpError(409, 'มีคำขอค้างอยู่แล้ว');
            if (internetActive(d)) throw new HttpError(409, 'เครื่องนี้ออกเน็ตได้อยู่แล้ว');
            const days = [1, 3, 7, 30, 0].includes(Number(body.days)) ? Number(body.days) : 7;
            r = { id, type: 'internet', email: u.email, deviceId: d.id, deviceName: d.name, days, reason, status: 'pending', createdAt: Date.now() };
        } else if (body.type === 'service') {
            const svc = cfg.services.find((s) => s.id === body.serviceId);
            if (!svc) throw new HttpError(400, 'ไม่รู้จักบริการนี้');
            if ((u.extraPorts || []).includes(svc.port)) throw new HttpError(409, 'มีสิทธิ์อยู่แล้ว');
            if (pend.some((x) => x.type === 'service' && x.serviceId === svc.id)) throw new HttpError(409, 'มีคำขอค้างอยู่แล้ว');
            r = { id, type: 'service', email: u.email, serviceId: svc.id, serviceName: svc.name, reason, status: 'pending', createdAt: Date.now() };
        } else {
            throw new HttpError(400, 'ชนิดคำขอไม่ถูกต้อง');
        }
        S.requests[id] = r;
        store.audit(u.email, 'request.create', { id, type: r.type, deviceId: r.deviceId, serviceId: r.serviceId });
        const what = r.type === 'internet' ? `🌐 ขอออกเน็ตผ่านบ้าน เครื่อง <b>${esc(r.deviceName)}</b> (${r.days ? `${r.days} วัน` : 'ถาวร'})` : `🧩 ขอสิทธิ์ <b>${esc(r.serviceName)}</b>`;
        telegram(`🔔 <b>Family VPN</b> ${esc(u.name)} &lt;${esc(u.email)}&gt;\n${what}\nเหตุผล: ${esc(reason || '-')}\n\nกดตัดสินจากด้านล่างได้เลย:`, requestButtons(r));
        return send(res, 200, { ok: true, request: r });
    }

    m = p.match(/^\/api\/requests\/([\w]+)\/cancel$/);
    if (method === 'POST' && m) {
        const r = S.requests[m[1]];
        if (!r || r.email !== u.email) throw new HttpError(404, 'ไม่พบคำขอ');
        if (r.status !== 'pending') throw new HttpError(409, 'คำขอนี้ตัดสินไปแล้ว');
        r.status = 'cancelled';
        store.save();
        return send(res, 200, { ok: true });
    }

    // --- admin ---
    if (!p.startsWith('/api/admin/')) throw new HttpError(404, 'not found');
    if (!isAdmin(u)) throw new HttpError(403, 'เฉพาะแอดมิน');

    if (method === 'GET' && p === '/api/admin/overview') {
        const clients = await wg.listClients().catch(() => []);
        const familyIds = new Set(Object.values(S.devices).filter((d) => d.status !== 'removed').map((d) => d.wgClientId));
        const legacy = clients.filter((c) => !familyIds.has(c.id)).map((c) => {
            const st = lastStats[c.publicKey] || {};
            return { name: c.name, address: c.address, enabled: c.enabled, online: !!st.online, latestHandshake: st.latestHandshake || 0, rx: st.rx || 0, tx: st.tx || 0, endpoint: st.endpoint || '' };
        });
        return send(res, 200, {
            users: Object.values(S.users).sort((a, b) => a.createdAt - b.createdAt).map((x) => ({ ...x, devices: userDevices(x.email).length })),
            devices: Object.values(S.devices).filter((d) => d.status !== 'removed').map((d) => deviceView(d, true)),
            requests: Object.values(S.requests).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
            invites: Object.entries(S.invites).map(([code, v]) => ({ code, link: link(`?invite=${code}`), ...v })).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50),
            audit: S.audit.slice(-200).reverse(),
            p2pRules: Object.values(S.p2pRules || {}).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50),
            magicLinks: Object.values(S.magicLinks || {}).filter((ml) => !ml.revoked && ml.expiresAt > Date.now()).map(({ id, deviceId, deviceName, variant, createdAt, expiresAt, views, maxViews }) => ({ id, deviceId, deviceName, variant, createdAt, expiresAt, views, maxViews })),
            wolHosts: Object.values(S.wolHosts || {}).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'th')),
            dnsFilter: dnsFilter.status(),
            health: health.status(),
            metrics: metrics.summary(),
            relay: relay.status(),
            legacy,
            firewall: fwStatus,
            dns: { ...dns.status(), bind: `${cfg.dnsBind}:${cfg.dnsPort}-${cfg.dnsPort + 2}` },
            server: { endpoint: readEnvFile(cfg.labEnvFile).WG_HOST || '', familyCidr: cfg.familyCidr, vip: cfg.vip, googleEnabled: googleEnabled(), googleRedirect: googleRedirect() },
        });
    }

    m = p.match(/^\/api\/admin\/requests\/([\w]+)\/decide$/);
    if (method === 'POST' && m) {
        const r = S.requests[m[1]];
        if (!r) throw new HttpError(404, 'ไม่พบคำขอ');
        decideRequest(r, !!body.approve, u, body);
        await reconcile('request.decide');
        return send(res, 200, { ok: true, request: r });
    }

    m = p.match(/^\/api\/admin\/users\/(.+)$/);
    if (m) {
        const email = decodeURIComponent(m[1]).toLowerCase();
        const x = S.users[email];
        if (!x) throw new HttpError(404, 'ไม่พบผู้ใช้');
        if (method === 'DELETE') {
            if (email === u.email) throw new HttpError(400, 'ลบตัวเองไม่ได้');
            for (const d of userDevices(email)) await removeDevice(d, u.email);
            delete S.users[email];
            for (const [k, v] of Object.entries(S.sessions)) if (v.email === email) delete S.sessions[k];
            store.audit(u.email, 'user.delete', { email });
            return send(res, 200, { ok: true });
        }
        if (method === 'POST') {
            if (body.status && ['active', 'suspended'].includes(body.status)) {
                if (email === u.email && body.status !== 'active') throw new HttpError(400, 'ระงับตัวเองไม่ได้');
                if (body.status === 'active' && !x.approvedAt) x.approvedAt = Date.now();
                x.status = body.status;
                for (const r of Object.values(S.requests)) if (r.type === 'user' && r.email === email && r.status === 'pending') Object.assign(r, { status: body.status === 'active' ? 'approved' : 'denied', decidedAt: Date.now(), decidedBy: u.email });
                if (body.status === 'suspended') for (const [k, v] of Object.entries(S.sessions)) if (v.email === email) delete S.sessions[k];
            }
            if (body.role && ['admin', 'member'].includes(body.role) && email !== u.email) x.role = body.role;
            if (Array.isArray(body.extraPorts)) x.extraPorts = body.extraPorts.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
            if (body.deviceLimit !== undefined) x.deviceLimit = Math.max(0, Math.min(50, Number(body.deviceLimit) || 0));
            if (body.name) x.name = String(body.name).slice(0, 60);
            store.audit(u.email, 'user.update', { email, status: body.status, role: body.role, extraPorts: body.extraPorts, deviceLimit: body.deviceLimit });
            await reconcile('user.update');
            return send(res, 200, { ok: true });
        }
    }

    m = p.match(/^\/api\/admin\/devices\/([\w]+)$/);
    if (method === 'POST' && m) {
        const d = S.devices[m[1]];
        if (!d || d.status === 'removed') throw new HttpError(404, 'ไม่พบเครื่อง');
        if (body.profile && PROFILES[body.profile]) d.profile = body.profile;
        if (body.dnsPolicy && DNS_POLICIES[body.dnsPolicy]) d.dnsPolicy = body.dnsPolicy;
        if (body.internetDays !== undefined) {
            const n = Number(body.internetDays);
            d.internetUntil = body.internetDays === null || n < 0 ? null : n === 0 ? 'forever' : Date.now() + n * DAY;
        }
        if (body.status && ['active', 'disabled'].includes(body.status)) d.status = body.status;
        if (body.extendDays) {
            d.expiresAt = Math.max(Date.now(), d.expiresAt || 0) + Number(body.extendDays) * DAY;
            if (d.status === 'expired') d.status = 'active';
        }
        if (body.speedMbps !== undefined) d.speedMbps = Math.max(0, Math.min(1000, Number(body.speedMbps) || 0));
        if (body.dailyQuotaGb !== undefined) d.dailyQuotaGb = Math.max(0, Math.min(1000, Number(body.dailyQuotaGb) || 0));
        if (body.quotaAction && ['block_internet', 'block_all'].includes(body.quotaAction)) d.quotaAction = body.quotaAction;
        if (body.schedule !== undefined) {
            if (!body.schedule || !body.schedule.enabled) {
                d.schedule = null;
            } else {
                const start = /^\d{1,2}:\d{2}$/.test(String(body.schedule.start || '')) ? String(body.schedule.start) : '07:00';
                const end = /^\d{1,2}:\d{2}$/.test(String(body.schedule.end || '')) ? String(body.schedule.end) : '22:00';
                const scope = body.schedule.scope === 'all' ? 'all' : 'internet';
                const days = Array.isArray(body.schedule.days) ? body.schedule.days.map(Number).filter((x) => x >= 0 && x <= 6) : [0, 1, 2, 3, 4, 5, 6];
                d.schedule = { enabled: true, start, end, scope, days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] };
            }
        }
        if (body.watchOffline !== undefined) d.watchOffline = !!body.watchOffline;
        if (body.watchHours !== undefined) d.watchHours = String(body.watchHours || '24/7').trim().slice(0, 20) || '24/7';
        if (body.offlineMin !== undefined) d.offlineMin = Math.max(5, Math.min(1440, Number(body.offlineMin) || 15));
        if (body.watchAnomaly !== undefined) d.watchAnomaly = !!body.watchAnomaly;
        if (body.trustEndpoint) {
            d.knownIps = Array.isArray(d.knownIps) ? d.knownIps : [];
            if (d.lastEndpointIp && !d.knownIps.includes(d.lastEndpointIp)) d.knownIps.push(d.lastEndpointIp);
            if (d.knownIps.length > 20) d.knownIps.splice(0, d.knownIps.length - 20);
            d.lastAnomaly = null;
            d.lastAnomalyKey = '';
        }
        if (body.wolMac !== undefined) {
            const rawMac = String(body.wolMac || '').trim();
            if (!rawMac) {
                d.wolMac = '';
            } else {
                const nm = normalizeMac(rawMac);
                if (!nm) throw new HttpError(400, 'MAC address ไม่ถูกต้อง (ตัวอย่าง AA:BB:CC:DD:EE:FF)');
                d.wolMac = nm;
            }
        }
        if (body.wolTarget !== undefined) d.wolTarget = String(body.wolTarget || '').trim().slice(0, 120);
        if (body.wolPort !== undefined) d.wolPort = Math.max(1, Math.min(65535, Number(body.wolPort) || 9));
        if (Array.isArray(body.extraPorts)) d.extraPorts = body.extraPorts.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
        const auditPatch = {};
        for (const k of ['profile', 'dnsPolicy', 'internetDays', 'status', 'extendDays', 'speedMbps', 'dailyQuotaGb', 'quotaAction', 'schedule', 'watchOffline', 'watchHours', 'offlineMin', 'watchAnomaly', 'trustEndpoint', 'wolMac', 'wolTarget', 'wolPort', 'extraPorts']) {
            if (body[k] !== undefined) auditPatch[k] = body[k];
        }
        store.audit(u.email, 'device.update', { id: d.id, name: d.name, ...auditPatch });
        if (d.status !== 'active') relay.disconnectDevice(d.id);
        await reconcile('device.update');
        return send(res, 200, { ok: true, device: deviceView(d, true) });
    }

    m = p.match(/^\/api\/admin\/devices\/([\w]+)\/wake$/);
    if (method === 'POST' && m) {
        const d = S.devices[m[1]];
        if (!d || d.status === 'removed') throw new HttpError(404, 'ไม่พบเครื่อง');
        if (!d.wolMac) throw new HttpError(400, 'เครื่องนี้ยังไม่ได้ตั้งค่า MAC Address สำหรับ Wake-on-LAN');
        const resWol = await sendWol({ mac: d.wolMac, target: d.wolTarget || cfg.wolBroadcast || '192.168.1.255', port: d.wolPort || 9, bindIp: cfg.hostIp });
        d.lastWolAt = Date.now();
        store.audit(u.email, 'wol.send', { id: d.id, name: d.name, ...resWol });
        store.save();
        return send(res, 200, { ok: true, ...resWol, name: d.name, lastWolAt: d.lastWolAt });
    }

    if (method === 'GET' && p === '/api/admin/wol/lan') {
        const neighbors = await scanLanNeighbors();
        return send(res, 200, { ok: true, neighbors });
    }

    if (method === 'POST' && p === '/api/admin/wol') {
        const name = String(body.name || '').trim().slice(0, 60);
        const mac = normalizeMac(body.mac);
        if (!name) throw new HttpError(400, 'ระบุชื่อเครื่องก่อน');
        if (!mac) throw new HttpError(400, 'MAC address ไม่ถูกต้อง (ตัวอย่าง AA:BB:CC:DD:EE:FF)');
        const target = String(body.target || cfg.wolBroadcast || '192.168.1.255').trim().slice(0, 120) || '192.168.1.255';
        const port = Math.max(1, Math.min(65535, Number(body.port) || 9));
        const id = (body.id && S.wolHosts[body.id]) ? body.id : store.newId('wol');
        S.wolHosts[id] = {
            id, name, mac, target, port,
            note: String(body.note || '').trim().slice(0, 100),
            lastWolAt: (S.wolHosts[id] && S.wolHosts[id].lastWolAt) || 0,
            createdAt: (S.wolHosts[id] && S.wolHosts[id].createdAt) || Date.now(),
        };
        store.audit(u.email, 'wol.host.save', { id, name, mac, target, port });
        store.save();
        return send(res, 200, { ok: true, host: S.wolHosts[id] });
    }

    m = p.match(/^\/api\/admin\/wol\/([\w]+)\/wake$/);
    if (method === 'POST' && m) {
        const h = S.wolHosts[m[1]];
        if (!h) throw new HttpError(404, 'ไม่พบเครื่อง Wake-on-LAN นี้');
        const resWol = await sendWol({ mac: h.mac, target: h.target || cfg.wolBroadcast || '192.168.1.255', port: h.port || 9, bindIp: cfg.hostIp });
        h.lastWolAt = Date.now();
        store.audit(u.email, 'wol.send', { id: h.id, name: h.name, ...resWol });
        store.save();
        return send(res, 200, { ok: true, ...resWol, name: h.name, lastWolAt: h.lastWolAt });
    }

    m = p.match(/^\/api\/admin\/wol\/([\w]+)$/);
    if (method === 'DELETE' && m) {
        const h = S.wolHosts[m[1]];
        if (h) {
            delete S.wolHosts[m[1]];
            store.audit(u.email, 'wol.host.delete', { id: h.id, name: h.name });
            store.save();
        }
        return send(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/api/admin/dns-cache/clear') {
        const cleared = dns.clearCache();
        store.audit(u.email, 'dns.cache_clear', { cleared });
        return send(res, 200, { ok: true, cleared, dns: dns.status() });
    }

    m = p.match(/^\/api\/admin\/devices\/([\w]+)\/magic-link$/);
    if (method === 'POST' && m) {
        const d = S.devices[m[1]];
        if (!d || d.status !== 'active') throw new HttpError(404, 'ไม่พบเครื่องที่ใช้งานอยู่');
        const acc = effectiveAccess(d, S.users[d.owner], Date.now(), metrics.todayDeviceBytes(d.id));
        if (!acc.allowed) throw new HttpError(409, 'เครื่องนี้ถูกปิด/หมดอายุอยู่');
        const variant = body.variant === 'internet' ? 'internet' : 'apps';
        if (variant === 'internet' && !acc.internet) throw new HttpError(400, 'เครื่องนี้ยังไม่ได้รับสิทธิ์ออกเน็ต เปิดสิทธิ์ออกเน็ตก่อน');
        const mins = Math.max(5, Math.min(60, Number(body.minutes) || 15));
        const rawTok = crypto.randomBytes(24).toString('base64url');
        const tokHash = hmac(`ml:${rawTok}`);
        const id = store.newId('ml');
        S.magicLinks[tokHash] = {
            id, deviceId: d.id, deviceName: d.name, variant, createdBy: u.email,
            createdAt: Date.now(), expiresAt: Date.now() + mins * 60000, views: 0, maxViews: 6, revoked: false,
        };
        store.audit(u.email, 'magic_link.create', { id, deviceId: d.id, variant, mins });
        store.save();
        return send(res, 200, { ok: true, id, link: `${cfg.publicUrl}/setup/${rawTok}`, expiresAt: S.magicLinks[tokHash].expiresAt });
    }

    m = p.match(/^\/api\/admin\/magic-links\/([\w]+)$/);
    if (method === 'DELETE' && m) {
        for (const ml of Object.values(S.magicLinks || {})) if (ml.id === m[1]) ml.revoked = true;
        store.audit(u.email, 'magic_link.revoke', { id: m[1] });
        store.save();
        return send(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/api/admin/p2p') {
        const fromDev = S.devices[body.fromDeviceId];
        if (!fromDev || fromDev.status !== 'active') throw new HttpError(400, 'ไม่พบเครื่องต้นทาง');
        let toDeviceId = '';
        let toIp = '';
        let toLabel = '';
        if (body.toDeviceId) {
            const toDev = S.devices[body.toDeviceId];
            if (!toDev || toDev.status !== 'active') throw new HttpError(400, 'ไม่พบเครื่องปลายทาง');
            if (toDev.id === fromDev.id) throw new HttpError(400, 'ต้นทางกับปลายทางต้องคนละเครื่อง');
            toDeviceId = toDev.id;
            toIp = toDev.address;
            toLabel = `${toDev.name} (${toDev.address})`;
        } else if (body.toIp && IPV4_RE.test(String(body.toIp).trim())) {
            toIp = String(body.toIp).trim();
            if (isDangerousP2pIp(toIp, '172.19.0.8')) throw new HttpError(400, 'ไม่อนุญาตให้ตั้งปลายทาง P2P เป็น IP ระบบนี้');
            toLabel = toIp;
        } else {
            throw new HttpError(400, 'ระบุเครื่องปลายทางหรือ IPv4 ปลายทางให้ถูกต้อง');
        }
        const ports = String(body.ports || '').split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
        if (!ports.length) throw new HttpError(400, 'ระบุพอร์ตอย่างน้อย 1 พอร์ต เช่น 445, 9100, 3389');
        const proto = ['tcp', 'udp', 'both'].includes(body.proto) ? body.proto : 'tcp';
        const hours = Number(body.hours) || 0;
        const id = store.newId('p2p');
        S.p2pRules[id] = {
            id, fromDeviceId: fromDev.id, fromLabel: `${fromDev.name} (${fromDev.address})`,
            toDeviceId, toIp, toLabel, ports, proto,
            note: String(body.note || '').trim().slice(0, 100),
            createdBy: u.email, createdAt: Date.now(),
            expiresAt: hours > 0 ? Date.now() + Math.min(hours, 24 * 365) * 3600000 : null,
            revoked: false,
        };
        store.audit(u.email, 'p2p.create', { id, from: fromDev.name, to: toLabel, ports, proto, hours });
        await reconcile('p2p.create');
        return send(res, 200, { ok: true, rule: S.p2pRules[id] });
    }

    m = p.match(/^\/api\/admin\/p2p\/([\w]+)$/);
    if (method === 'DELETE' && m) {
        const r = S.p2pRules[m[1]];
        if (r) { r.revoked = true; store.audit(u.email, 'p2p.revoke', { id: r.id }); await reconcile('p2p.revoke'); }
        return send(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/api/admin/dns-filter') {
        if (Array.isArray(body.allow)) S.dnsFilter.allow = [...new Set(body.allow.map(normalizeDomain).filter(Boolean))].slice(0, 200);
        if (Array.isArray(body.block)) S.dnsFilter.block = [...new Set(body.block.map(normalizeDomain).filter(Boolean))].slice(0, 200);
        store.audit(u.email, 'dns_filter.update', { allow: S.dnsFilter.allow.length, block: S.dnsFilter.block.length, refresh: !!body.refresh });
        store.save();
        if (body.refresh) await dnsFilter.refresh(true);
        dns.clearCache();
        return send(res, 200, { ok: true, dnsFilter: dnsFilter.status(), dns: dns.status() });
    }

    if (method === 'POST' && p === '/api/admin/ddns-check') {
        const d = await health.checkDdns(true);
        return send(res, 200, { ok: true, ddns: d });
    }

    if (method === 'POST' && p === '/api/admin/invites') {
        const code = crypto.randomBytes(9).toString('base64url');
        const email = body.email ? String(body.email).trim().toLowerCase() : '';
        if (email && !isEmail(email)) throw new HttpError(400, 'อีเมลไม่ถูกต้อง');
        const svcPorts = (Array.isArray(body.services) ? body.services : []).map((id) => (cfg.services.find((s) => s.id === id) || {}).port).filter(Boolean);
        S.invites[code] = {
            email, note: String(body.note || '').slice(0, 100), createdAt: Date.now(), createdBy: u.email,
            expiresAt: Date.now() + Math.max(1, Math.min(30, Number(body.days) || 7)) * DAY,
            maxUses: Math.max(1, Math.min(20, Number(body.maxUses) || 1)), used: 0, extraPorts: svcPorts,
        };
        store.audit(u.email, 'invite.create', { code, email });
        if (email && body.sendEmail) {
            sendMail(email, 'คำเชิญเข้าวง Family VPN ของบ้าน', `<p>${esc(u.name)} เชิญคุณเข้าวง VPN ของบ้าน</p><p><a href="${esc(link(`?invite=${code}`))}">กดที่นี่เพื่อเข้าร่วม</a></p><p>ลิงก์หมดอายุใน ${Math.round((S.invites[code].expiresAt - Date.now()) / DAY)} วัน</p>`);
        }
        return send(res, 200, { ok: true, code, link: link(`?invite=${code}`) });
    }
    m = p.match(/^\/api\/admin\/invites\/([\w-]+)$/);
    if (method === 'DELETE' && m) {
        if (S.invites[m[1]]) { S.invites[m[1]].revoked = true; store.audit(u.email, 'invite.revoke', { code: m[1] }); }
        return send(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/api/admin/reconcile') {
        await reconcile('manual');
        return send(res, 200, { ok: true, firewall: fwStatus });
    }

    throw new HttpError(404, 'not found');
}

async function handle(req, res) {
    const url = new URL(req.url, 'http://local');
    let p = url.pathname;
    if (p === '/' && isAdminPort(req)) { res.writeHead(302, { Location: `${cfg.basePath}/${url.search}#admin` }); return res.end(); }
    if (p === cfg.basePath) { res.writeHead(302, { Location: `${cfg.basePath}/${url.search}` }); return res.end(); }
    if (p.startsWith(`${cfg.basePath}/`)) p = p.slice(cfg.basePath.length);
    const ip = clientIp(req);
    const u = currentUser(req);

    try {
        if (p === '/healthz') return send(res, 200, { ok: true, firewall: fwStatus.ok, masquerade: !!fwStatus.masquerade, mqttTarget: fwStatus.mqttTarget || '', dns: !!dns.listening, doh: !!dns.dohEnabled, dnsCacheSize: dns.cache.size, ddnsMatch: health.ddns.match, relaySessions: relay.stats.activeSessions });

        // One-time Magic Setup Link (Phase C):
        //   - GET renders a safe landing page WITHOUT PrivateKey/QR (so LINE/Messenger/Telegram preview bots can never leak keys or burn views)
        //   - POST (human button click) reveals the QR code or downloads .conf and increments views
        const mlMatch = p.match(/^\/setup\/([A-Za-z0-9_-]{16,80})(?:\/(config))?$/);
        if ((req.method === 'GET' || req.method === 'POST') && mlMatch) {
            const tokHash = hmac(`ml:${mlMatch[1]}`);
            const ml = (S.magicLinks || {})[tokHash];
            const d = ml ? S.devices[ml.deviceId] : null;
            const acc = d ? effectiveAccess(d, S.users[d.owner], Date.now(), metrics.todayDeviceBytes(d.id)) : null;
            if (!ml || ml.revoked || ml.expiresAt <= Date.now() || ml.views >= ml.maxViews || !d || !acc || !acc.allowed) {
                const errHtml = '<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ลิงก์หมดอายุ · Family VPN</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d1117;color:#e6edf3;font:15px/1.6 system-ui,sans-serif;padding:20px}.box{max-width:420px;background:#161b22;border:1px solid #30363d;border-radius:14px;padding:24px;text-align:center}</style></head><body><div class="box"><h2>⏳ ลิงก์ตั้งค่าหมดอายุแล้ว</h2><p>ลิงก์นี้ถูกใช้ครบหรือหมดเวลาแล้ว ขอให้แอดมินส่งลิงก์ใหม่ให้ได้เลย</p></div></body></html>';
                res.writeHead(410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
                return res.end(errHtml);
            }
            if (ml.variant === 'internet' && !acc.internet) throw new HttpError(403, 'เครื่องนี้ยังไม่ได้รับสิทธิ์ออกเน็ต');
            const minsLeft = Math.max(1, Math.round((ml.expiresAt - Date.now()) / 60000));
            const title = ml.variant === 'internet' ? '🌐 บ้าน-ออกเน็ต' : '🏠 บ้าน-แอป';
            if (req.method === 'GET' && !mlMatch[2]) {
                const gateHtml = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ตั้งค่า Family VPN · ${esc(d.name)}</title><style>body{margin:0;min-height:100vh;background:#0d1117;color:#e6edf3;font:15px/1.6 "Noto Sans Thai",system-ui,sans-serif;padding:18px;display:flex;align-items:center;justify-content:center}.box{max-width:440px;width:100%;background:#161b22;border:1px solid #30363d;border-radius:16px;padding:24px;text-align:center}button{background:#2f81f7;color:#fff;border:0;font:inherit;font-weight:600;padding:12px 22px;border-radius:10px;cursor:pointer;margin-top:10px;width:100%}.mut{color:#8b949e;font-size:13px}</style></head><body><div class="box"><h2>🛡️ ตั้งค่า Family VPN</h2><p>เครื่อง: <b>${esc(d.name)}</b> · โปรไฟล์: <b>${title}</b></p><p class="mut">หมดอายุใน ~${minsLeft} นาที · เหลือเปิดได้อีก ${Math.max(0, ml.maxViews - ml.views)} ครั้ง</p><form method="POST" action="${cfg.basePath}/setup/${encodeURIComponent(mlMatch[1])}"><button type="submit">🔓 แสดง QR และไฟล์ตั้งค่า WireGuard</button></form><p class="mut" style="margin-top:12px">กดปุ่มด้านบนเฉพาะบนเครื่องที่ต้องการติดตั้ง (กันบอทพรีวิวลิงก์แอบอ่านกุญแจส่วนตัว)</p></div></body></html>`;
                res.writeHead(200, {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Cache-Control': 'no-store',
                    'X-Frame-Options': 'DENY',
                    'Referrer-Policy': 'no-referrer',
                    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
                });
                return res.end(gateHtml);
            }
            if (req.method === 'GET' && mlMatch[2] === 'config') {
                // Redirect GET /config back to the POST confirmation landing page so link crawlers never fetch raw PrivateKey
                res.writeHead(302, { Location: `${cfg.basePath}/setup/${encodeURIComponent(mlMatch[1])}`, 'Cache-Control': 'no-store' });
                return res.end();
            }
            if (limited(`ml:${ip}`, 20, 3600000)) throw new HttpError(429, 'เปิดลิงก์ถี่เกินไป รอสักครู่');
            const conf = await deviceConfig(d, ml.variant);
            ml.views += 1;
            store.audit('magic-link', 'magic_link.use', { id: ml.id, deviceId: d.id, part: mlMatch[2] || 'page', views: ml.views, ip });
            store.save();
            if (mlMatch[2] === 'config') {
                const fname = ml.variant === 'internet' ? 'home-internet.conf' : 'home-apps.conf';
                return send(res, 200, conf, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${fname}"`, 'Referrer-Policy': 'no-referrer' });
            }
            const svg = await QRCode.toString(conf, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, width: 320 });
            const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ตั้งค่า Family VPN · ${esc(d.name)}</title><style>body{margin:0;background:#0d1117;color:#e6edf3;font:15px/1.6 "Noto Sans Thai",system-ui,sans-serif;padding:18px;display:flex;justify-content:center}.box{max-width:460px;width:100%;background:#161b22;border:1px solid #30363d;border-radius:16px;padding:22px;text-align:center}.qr{background:#fff;border-radius:12px;padding:10px;display:inline-block;margin:10px 0}.qr svg{width:280px;height:280px;max-width:74vw;height:auto;display:block}.btn{display:inline-block;background:#2f81f7;color:#fff;border:0;font:inherit;text-decoration:none;font-weight:600;padding:11px 18px;border-radius:10px;margin:6px 4px;cursor:pointer}.mut{color:#8b949e;font-size:13px}ol{text-align:left;padding-left:20px;font-size:14px}a{color:#79c0ff}</style></head><body><div class="box"><h2>🛡️ Family VPN · ${esc(d.name)}</h2><p class="mut">โปรไฟล์: <b>${title}</b> · ลิงก์นี้หมดอายุใน ~${minsLeft} นาที (เหลือเปิดได้อีก ${Math.max(0, ml.maxViews - ml.views)} ครั้ง)</p><div class="qr">${svg}</div><form method="POST" action="${cfg.basePath}/setup/${encodeURIComponent(mlMatch[1])}/config"><button class="btn" type="submit">⬇️ ดาวน์โหลดไฟล์ .conf</button></form><ol><li>ลงแอป <b>WireGuard</b> (<a href="https://play.google.com/store/apps/details?id=com.wireguard.android">Android</a> · <a href="https://apps.apple.com/app/wireguard/id1441195209">iPhone</a>)</li><li>เปิด WireGuard กด <b>+</b> → สแกน QR ด้านบน หรือนำเข้าไฟล์ <code>.conf</code></li><li>เปิดสวิตช์ แล้วพิมพ์ <code>pos.fam</code> / <code>english.fam</code> / <code>iot.fam</code> ได้เลย</li></ol><p class="mut">⚠️ อย่าส่งต่อหน้านี้ให้คนอื่น (มีกุญแจส่วนตัวของเครื่อง)</p></div></body></html>`;
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Frame-Options': 'DENY',
                'Referrer-Policy': 'no-referrer',
                'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
            });
            return res.end(html);
        }

        if (p.startsWith('/internal/telegram/')) {
            if (!isLoopbackInternal(req)) throw new HttpError(403, 'forbidden');
            if (req.method === 'POST' && p === '/internal/telegram/admin-login-link') {
                const adminEmail = cfg.adminEmails[0];
                const adminUser = adminEmail && S.users[adminEmail];
                if (!adminUser || !isAdmin(adminUser)) throw new HttpError(500, 'ไม่พบบัญชีแอดมิน');
                const rawTok = mintTgLoginToken(adminUser.email);
                const adminBase = adminLink().replace(/#.*$/, '').replace(/\/+$/, '');
                store.audit(adminUser.email, 'telegram.admin_login_link.create', {});
                return send(res, 200, { ok: true, url: `${adminBase}/auth/tg/${rawTok}`, expiresInSec: 180, adminUrl: adminLink() });
            }
            if (req.method === 'GET' && p === '/internal/telegram/status') {
                const devs = Object.values(S.devices).filter((d) => d.status !== 'removed').map((d) => deviceView(d, true));
                const online = devs.filter((d) => d.online).length;
                const pending = Object.values(S.requests).filter((r) => r.status === 'pending').length;
                const wolCount = Object.keys(S.wolHosts || {}).length + devs.filter((d) => !!d.wolMac).length;
                return send(res, 200, {
                    ok: true,
                    firewall: fwStatus,
                    dns: dns.status(),
                    dnsFilter: { adsCount: dnsFilter.adsSet.size, familyCount: dnsFilter.familySet.size, blockedTotal: dnsFilter.blockedTotal },
                    ddns: health.ddns,
                    relay: relay.status(),
                    counts: { users: Object.keys(S.users).length, devices: devs.length, online, pending, wolCount },
                    adminUrl: adminLink(),
                });
            }
            if (req.method === 'GET' && p === '/internal/telegram/devices') {
                const devs = Object.values(S.devices)
                    .filter((d) => d.status !== 'removed')
                    .sort((a, b) => a.address.localeCompare(b.address, 'en', { numeric: true }))
                    .map((d) => ({ ...deviceView(d, true), ownerName: (S.users[d.owner] && S.users[d.owner].name) || d.owner }));
                return send(res, 200, { ok: true, devices: devs, adminUrl: adminLink() });
            }
            const actm = p.match(/^\/internal\/telegram\/devices\/([\w]+)\/action$/);
            if (req.method === 'POST' && actm) {
                const d = S.devices[actm[1]];
                if (!d || d.status === 'removed') throw new HttpError(404, 'ไม่พบเครื่อง');
                const body = await readBody(req);
                const action = String(body.action || '');
                const adminEmail = cfg.adminEmails[0] || 'telegram-admin';
                if (action === 'disable') { d.status = 'disabled'; relay.disconnectDevice(d.id); }
                else if (action === 'enable') d.status = 'active';
                else if (action === 'revoke_internet') d.internetUntil = null;
                else if (action === 'watch_on') d.watchOffline = true;
                else if (action === 'watch_off') d.watchOffline = false;
                else if (action === 'dns_off') d.dnsPolicy = 'off';
                else if (action === 'dns_ads') d.dnsPolicy = 'ads';
                else if (action === 'dns_family') d.dnsPolicy = 'family';
                else if (action === 'rotate_and_disable') {
                    await rotateDevice(d, adminEmail);
                    d.status = 'disabled';
                    d.lastAnomaly = null;
                    relay.disconnectDevice(d.id);
                } else if (action === 'trust_endpoint') {
                    d.knownIps = Array.isArray(d.knownIps) ? d.knownIps : [];
                    if (d.lastEndpointIp && !d.knownIps.includes(d.lastEndpointIp)) d.knownIps.push(d.lastEndpointIp);
                    if (d.knownIps.length > 20) d.knownIps.splice(0, d.knownIps.length - 20);
                    d.lastAnomaly = null;
                    d.lastAnomalyKey = '';
                } else if (action === 'wake') {
                    if (!d.wolMac) throw new HttpError(400, 'เครื่องนี้ยังไม่ได้ตั้งค่า MAC Address');
                    const resWol = await sendWol({ mac: d.wolMac, target: d.wolTarget || cfg.wolBroadcast || '192.168.1.255', port: d.wolPort || 9, bindIp: cfg.hostIp });
                    d.lastWolAt = Date.now();
                    store.audit(adminEmail, 'telegram.wol.send', { id: d.id, name: d.name, ...resWol });
                    store.save();
                    return send(res, 200, { ok: true, wol: resWol, device: { ...deviceView(d, true), ownerName: (S.users[d.owner] && S.users[d.owner].name) || d.owner }, adminUrl: adminLink() });
                } else throw new HttpError(400, 'action ไม่ถูกต้อง');
                store.audit(adminEmail, `telegram.device.${action}`, { id: d.id, name: d.name });
                store.save();
                await reconcile(`telegram.${action}`);
                return send(res, 200, { ok: true, device: { ...deviceView(d, true), ownerName: (S.users[d.owner] && S.users[d.owner].name) || d.owner }, adminUrl: adminLink() });
            }
            const mlm = p.match(/^\/internal\/telegram\/devices\/([\w]+)\/magic-link$/);
            if (req.method === 'POST' && mlm) {
                const d = S.devices[mlm[1]];
                if (!d || d.status !== 'active') throw new HttpError(404, 'ไม่พบเครื่องที่ใช้งานอยู่');
                const acc = effectiveAccess(d, S.users[d.owner], Date.now(), metrics.todayDeviceBytes(d.id));
                if (!acc.allowed) throw new HttpError(409, 'เครื่องนี้ถูกปิด/หมดอายุอยู่');
                const body = await readBody(req);
                const variant = body.variant === 'internet' && acc.internet ? 'internet' : 'apps';
                const mins = Math.max(5, Math.min(60, Number(body.minutes) || 15));
                const rawTok = crypto.randomBytes(24).toString('base64url');
                const tokHash = hmac(`ml:${rawTok}`);
                const id = store.newId('ml');
                const adminEmail = cfg.adminEmails[0] || 'telegram-admin';
                S.magicLinks[tokHash] = {
                    id, deviceId: d.id, deviceName: d.name, variant, createdBy: adminEmail,
                    createdAt: Date.now(), expiresAt: Date.now() + mins * 60000, views: 0, maxViews: 6, revoked: false,
                };
                store.audit(adminEmail, 'telegram.magic_link.create', { id, deviceId: d.id, variant, mins });
                store.save();
                return send(res, 200, { ok: true, id, deviceName: d.name, variant, minutes: mins, link: `${cfg.publicUrl}/setup/${rawTok}`, expiresAt: S.magicLinks[tokHash].expiresAt });
            }
            if (req.method === 'GET' && p === '/internal/telegram/wol') {
                const targets = [];
                for (const h of Object.values(S.wolHosts || {})) {
                    targets.push({ id: h.id, kind: 'host', name: h.name, mac: h.mac, target: h.target || cfg.wolBroadcast || '192.168.1.255', port: h.port || 9, note: h.note || '', lastWolAt: h.lastWolAt || 0 });
                }
                for (const d of Object.values(S.devices)) {
                    if (d.status !== 'removed' && d.wolMac) {
                        targets.push({ id: d.id, kind: 'device', name: `${d.name} (${d.address})`, mac: d.wolMac, target: d.wolTarget || cfg.wolBroadcast || '192.168.1.255', port: d.wolPort || 9, online: !!(lastStats[d.publicKey] && lastStats[d.publicKey].online), lastWolAt: d.lastWolAt || 0 });
                    }
                }
                return send(res, 200, { ok: true, targets, adminUrl: adminLink() });
            }
            const wolm = p.match(/^\/internal\/telegram\/wol\/([\w]+)\/wake$/);
            if (req.method === 'POST' && wolm) {
                const id = wolm[1];
                const adminEmail = cfg.adminEmails[0] || 'telegram-admin';
                const h = S.wolHosts[id];
                const d = !h ? S.devices[id] : null;
                if (!h && (!d || d.status === 'removed' || !d.wolMac)) throw new HttpError(404, 'ไม่พบเครื่อง Wake-on-LAN');
                const mac = h ? h.mac : d.wolMac;
                const target = (h ? h.target : d.wolTarget) || cfg.wolBroadcast || '192.168.1.255';
                const port = (h ? h.port : d.wolPort) || 9;
                const name = h ? h.name : d.name;
                const resWol = await sendWol({ mac, target, port, bindIp: cfg.hostIp });
                if (h) h.lastWolAt = Date.now();
                if (d) d.lastWolAt = Date.now();
                store.audit(adminEmail, 'telegram.wol.send', { id, name, ...resWol });
                store.save();
                return send(res, 200, { ok: true, name, ...resWol });
            }
            if (req.method === 'GET' && p === '/internal/telegram/requests') {
                const pending = Object.values(S.requests)
                    .filter((r) => r.status === 'pending')
                    .sort((a, b) => a.createdAt - b.createdAt)
                    .map((r) => {
                        const usr = S.users[r.email];
                        return { ...r, userName: usr ? usr.name : r.email, userVia: usr ? (usr.via || '') : '' };
                    });
                return send(res, 200, { ok: true, requests: pending, adminUrl: adminLink() });
            }
            const dm = p.match(/^\/internal\/telegram\/requests\/([\w]+)\/decide$/);
            if (req.method === 'POST' && dm) {
                const r = S.requests[dm[1]];
                if (!r) throw new HttpError(404, 'ไม่พบคำขอ');
                if (r.status !== 'pending') {
                    return send(res, 409, { ok: false, error: 'คำขอนี้ถูกตัดสินไปแล้ว', status: r.status, decidedBy: r.decidedBy || '', decidedAt: r.decidedAt || 0 });
                }
                const body = await readBody(req);
                const adminEmail = cfg.adminEmails[0] || 'telegram-admin';
                decideRequest(r, !!body.approve, { email: adminEmail }, { note: body.note || '', days: body.days, dnsPolicy: body.dnsPolicy });
                await reconcile('request.decide.telegram');
                const usr = S.users[r.email];
                return send(res, 200, { ok: true, request: r, userName: usr ? usr.name : r.email, adminUrl: adminLink() });
            }
            throw new HttpError(404, 'not found');
        }

        if (p === '/manifest.webmanifest') {
            const adminApp = isAdminOrigin(req);
            const manifest = {
                name: adminApp ? 'Family VPN Admin' : 'Family VPN',
                short_name: adminApp ? 'VPN Admin' : 'Family VPN',
                description: 'ควบคุม Family VPN ส่วนตัวของบ้าน (WireGuard + Split DNS + ACL)',
                lang: 'th',
                id: adminApp ? `${cfg.basePath}/#admin` : `${cfg.basePath}/`,
                start_url: adminApp ? `${cfg.basePath}/#admin` : `${cfg.basePath}/`,
                scope: `${cfg.basePath}/`,
                display: 'standalone',
                background_color: '#0d1117',
                theme_color: '#0d1117',
                icons: [
                    { src: `${cfg.basePath}/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
                    { src: `${cfg.basePath}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
                    { src: `${cfg.basePath}/icon.svg`, sizes: 'any', type: 'image/svg+xml' },
                ],
            };
            return send(res, 200, manifest, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' });
        }

        if (p === '/icon.svg' || p === '/icon-192.png' || p === '/icon-512.png') {
            const full = path.join(PUBLIC_DIR, p.slice(1));
            if (!full.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(full)) throw new HttpError(404, 'not found');
            res.writeHead(200, {
                'Content-Type': p.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
                'Cache-Control': 'public, max-age=86400',
                'X-Content-Type-Options': 'nosniff',
            });
            return fs.createReadStream(full).pipe(res);
        }

        if (p === '/' || p === '/index.html') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Frame-Options': 'DENY',
                'Referrer-Policy': 'same-origin',
                'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://accounts.google.com",
            });
            return fs.createReadStream(INDEX_HTML).pipe(res);
        }

        if (p === '/admin/guide' || p === '/admin/guide/') {
            if (!isAdmin(u)) {
                const msg = !u
                    ? 'กรุณาเข้าสู่ระบบด้วยบัญชีแอดมินก่อนเปิดคู่มือนี้'
                    : 'หน้านี้สำหรับแอดมินเท่านั้น';
                const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ต้องเข้าสู่ระบบแอดมิน · Family VPN</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d1117;color:#e6edf3;font:15px/1.6 "Noto Sans Thai",system-ui,sans-serif;padding:20px}.box{max-width:440px;background:#161b22;border:1px solid #30363d;border-radius:14px;padding:24px;text-align:center}a{display:inline-block;margin-top:14px;background:#2f81f7;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:10px}p{color:#8b949e}</style></head><body><div class="box"><h2>🔐 คู่มือแอดมิน Family VPN</h2><p>${esc(msg)}</p><a href="${cfg.basePath}/#admin">ไปหน้าเข้าสู่ระบบแอดมิน</a></div></body></html>`;
                res.writeHead(u ? 403 : 401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
                return res.end(html);
            }
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Frame-Options': 'DENY',
                'Referrer-Policy': 'same-origin',
                'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'",
            });
            return fs.createReadStream(GUIDE_HTML).pipe(res);
        }

        const assetMatch = p.match(/^\/admin\/guide-assets\/([a-z0-9_-]+\.png)$/i);
        if (assetMatch) {
            if (!isAdmin(u)) throw new HttpError(u ? 403 : 401, 'เฉพาะแอดมิน');
            const full = path.join(GUIDE_ASSETS_DIR, assetMatch[1]);
            if (!full.startsWith(GUIDE_ASSETS_DIR + path.sep) || !fs.existsSync(full)) throw new HttpError(404, 'not found');
            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Cache-Control': 'private, max-age=300',
                'X-Content-Type-Options': 'nosniff',
            });
            return fs.createReadStream(full).pipe(res);
        }

        if (p === '/auth/google/start') {
            if (!googleEnabled()) throw new HttpError(404, 'ยังไม่ได้เปิด Google login');
            // Always initiate Google OAuth on the exact publicUrl origin so the fv_oauth state cookie matches the callback origin
            if (!isPublicGoogleOrigin(req)) {
                res.writeHead(302, { Location: `${cfg.publicUrl}/auth/google/start${url.search}`, 'Cache-Control': 'no-store' });
                return res.end();
            }
            const state = crypto.randomBytes(16).toString('hex');
            const invite = (url.searchParams.get('invite') || '').slice(0, 40);
            const blob = `${state}.${invite}`;
            const q = new URLSearchParams({
                client_id: cfg.google.clientId, redirect_uri: googleRedirect(), response_type: 'code',
                scope: 'openid email profile', state, prompt: 'select_account',
            });
            res.writeHead(302, { Location: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, 'Set-Cookie': cookie('fv_oauth', `${blob}.${hmac(blob)}`, 600) });
            return res.end();
        }
        if (p === '/auth/google/callback') {
            const raw = cookies(req).fv_oauth || '';
            const parts = raw.split('.');
            const sig = parts.pop();
            const blob = parts.join('.');
            const [state, invite] = [parts[0], parts.slice(1).join('.')];
            if (!sig || !safeEqualStr(hmac(blob), sig) || !safeEqualStr(url.searchParams.get('state') || '', state)) {
                throw new HttpError(400, 'state ไม่ตรง ลองเข้าสู่ระบบใหม่');
            }
            const tok = await postForm('https://oauth2.googleapis.com/token', {
                code: url.searchParams.get('code') || '', client_id: cfg.google.clientId, client_secret: cfg.google.clientSecret,
                redirect_uri: googleRedirect(), grant_type: 'authorization_code',
            });
            if (tok.status !== 200 || !tok.json.id_token) throw new HttpError(400, 'Google ปฏิเสธการเข้าสู่ระบบ');
            // id_token came straight from Google's token endpoint over TLS, so claims are trusted (OIDC core 3.1.3.7)
            const claims = JSON.parse(Buffer.from(tok.json.id_token.split('.')[1], 'base64url').toString('utf8'));
            const issOk = ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss);
            if (!issOk || claims.aud !== cfg.google.clientId || !claims.email || claims.email_verified !== true || claims.exp * 1000 < Date.now()) {
                throw new HttpError(400, 'ยืนยันอีเมลกับ Google ไม่ผ่าน');
            }
            await signIn(claims.email, claims.name, 'google', invite, ip);
            res.writeHead(302, { Location: `${cfg.basePath}/`, 'Set-Cookie': [...startSession(res, claims.email.toLowerCase()), cookie('fv_oauth', '', 0)] });
            return res.end();
        }

        // Single-use 3-minute Telegram admin login: GET renders auto-POST page (so preview bots never burn token), POST consumes token & sets cookie
        const tgMatch = p.match(/^\/auth\/tg\/([A-Za-z0-9_-]{20,80})$/);
        if (req.method === 'GET' && tgMatch) {
            const rec = tgLoginTokens.get(hmac(`tglogin:${tgMatch[1]}`));
            if (!rec || rec.expiresAt <= Date.now()) {
                const errHtml = '<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ลิงก์หมดอายุ · Family VPN</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d1117;color:#e6edf3;font:15px/1.6 system-ui,sans-serif;padding:20px}.box{max-width:420px;background:#161b22;border:1px solid #30363d;border-radius:14px;padding:24px;text-align:center}a{color:#58a6ff}</style></head><body><div class="box"><h2>⏳ ลิงก์ล็อกอินด่วนหมดอายุแล้ว</h2><p>พิมพ์ <code>/vpnlogin</code> ใน Telegram เพื่อรับลิงก์ใหม่ (ใช้ได้ครั้งเดียวภายใน 3 นาที) หรือ<a href="/vpn/#admin">เข้าด้วยอีเมล OTP</a></p></div></body></html>';
                res.writeHead(410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
                return res.end(errHtml);
            }
            const formHtml = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>กำลังเข้าสู่หน้าแอดมิน · Family VPN</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d1117;color:#e6edf3;font:15px/1.6 system-ui,sans-serif;padding:20px}.box{max-width:400px;background:#161b22;border:1px solid #30363d;border-radius:14px;padding:24px;text-align:center}button{background:#2f81f7;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer;margin-top:12px}</style></head><body><div class="box"><h2>🔓 กำลังเข้าสู่หน้าแอดมิน...</h2><form id="f" method="POST" action="${cfg.basePath}/auth/tg"><input type="hidden" name="t" value="${esc(tgMatch[1])}"><button type="submit">เข้าสู่หน้าแอดมิน Family VPN</button></form></div><script>setTimeout(function(){document.getElementById('f').submit();},40);</script></body></html>`;
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Frame-Options': 'DENY',
                'Referrer-Policy': 'no-referrer',
                'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
            });
            return res.end(formHtml);
        }
        if (req.method === 'POST' && p === '/auth/tg') {
            if (limited(`tg-login:${ip}`, 15, 3600000)) throw new HttpError(429, 'ลองบ่อยเกินไป รอสักครู่');
            const rawBody = await readRawBody(req, 4096);
            const rawTok = new URLSearchParams(rawBody).get('t') || '';
            const key = hmac(`tglogin:${rawTok}`);
            const rec = tgLoginTokens.get(key);
            tgLoginTokens.delete(key);
            if (!rec || rec.expiresAt <= Date.now()) {
                res.writeHead(410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
                return res.end('<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="background:#0d1117;color:#e6edf3;font:15px system-ui;padding:30px;text-align:center"><h2>⏳ ลิงก์ถูกใช้แล้วหรือหมดอายุ</h2><p>พิมพ์ <code>/vpnlogin</code> ใน Telegram เพื่อขอลิงก์ใหม่</p></body></html>');
            }
            const adminUser = S.users[rec.email];
            if (!adminUser || !isAdmin(adminUser)) throw new HttpError(403, 'ไม่มีสิทธิ์แอดมิน');
            adminUser.lastLoginAt = Date.now();
            store.audit(adminUser.email, 'login', { via: 'telegram-1tap', ip });
            store.save();
            res.writeHead(302, { Location: `${cfg.basePath}/#admin`, 'Set-Cookie': startSession(res, adminUser.email), 'Cache-Control': 'no-store' });
            return res.end();
        }

        if (p.startsWith('/api/')) {
            // CSRF: state-changing calls must carry a header a cross-site form cannot send
            if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-fv'] !== '1') throw new HttpError(403, 'missing X-FV header');
            return await handleApi(req, res, p, u, ip);
        }
        throw new HttpError(404, 'not found');
    } catch (e) {
        const status = e.status || 500;
        if (status >= 500) log('error', req.method, p, e.stack || e.message);
        if (!res.headersSent) send(res, status, { ok: false, error: e.message });
        else res.end();
    }
}

// ── boot ─────────────────────────────────────────────────────────────────────
const server = http.createServer(handle);
relay.attach(server);
server.listen(cfg.port, cfg.listen, () => log(`family-vpn listening on ${cfg.listen}:${cfg.port} (public ${cfg.publicUrl})`));
dns.start();
reconcile('boot');
health.checkDdns(true).catch(() => {});
dnsFilter.refresh(false).catch(() => {});
setInterval(() => reconcile('interval'), 30000).unref();
setInterval(() => health.checkDdns(false).catch(() => {}), 5 * 60000).unref();
setInterval(() => dnsFilter.refresh(false).catch(() => {}), 12 * 3600000).unref();
watchDockerEvents();

function shutdown() {
    try { store.flush(); } catch (_) { /* best effort */ }
    try { metrics.flush(); } catch (_) { /* best effort */ }
    process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
