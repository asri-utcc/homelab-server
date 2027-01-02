'use strict';
// Lightweight DNS filter for Family VPN (Phase B):
//   - Policy 'off'    : passthrough (admin / raw)
//   - Policy 'ads'    : ad-block + trackers + malware/phishing (OISD small + baseline)
//   - Policy 'family' : 'ads' + adult/gambling block + SafeSearch enforcement (Google/Bing/YouTube/DDG)
// Memory-conscious: capped Sets + cached on disk under ~/.config/family-vpn/blocklists/.

const fs = require('fs');
const path = require('path');
const https = require('https');

const SOURCES = {
    ads: [
        'https://small.oisd.nl/domainswild2',
        'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt',
    ],
    family: [
        'https://nsfw-small.oisd.nl/domainswild2',
        'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/nsfw-onlydomains.txt',
    ],
    gambling: [
        'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/gambling-onlydomains.txt',
    ],
};

// Always-active baseline (works even offline / before first download)
const BASELINE_ADS = [
    'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com',
    'pagead2.googlesyndication.com', 'ads.facebook.com', 'an.facebook.com', 'ads.tiktok.com',
    'analytics.tiktok.com', 'ads-api.twitter.com', 'taboola.com', 'outbrain.com', 'adnxs.com',
    'criteo.com', 'pubmatic.com', 'rubiconproject.com', 'openx.net', 'scorecardresearch.com',
    'moatads.com', 'serving-sys.com', 'popads.net', 'propellerads.com', 'exoclick.com',
];

const BASELINE_FAMILY = [
    'pornhub.com', 'xvideos.com', 'xnxx.com', 'xhamster.com', 'redtube.com', 'youporn.com',
    'onlyfans.com', 'chaturbate.com', 'stripchat.com', 'bet365.com', '1xbet.com', 'ufabet.com',
];

// Official SafeSearch VIPs (IPv4; AAAA returns empty NOERROR so IPv6 cannot bypass SafeSearch)
const SAFESEARCH_MAP = new Map([
    ['google.com', '216.239.38.120'],
    ['www.google.com', '216.239.38.120'],
    ['google.co.th', '216.239.38.120'],
    ['www.google.co.th', '216.239.38.120'],
    ['bing.com', '204.79.197.220'],
    ['www.bing.com', '204.79.197.220'],
    ['youtube.com', '216.239.38.120'],
    ['www.youtube.com', '216.239.38.120'],
    ['m.youtube.com', '216.239.38.120'],
    ['youtubei.googleapis.com', '216.239.38.120'],
    ['duckduckgo.com', '52.142.124.215'],
    ['www.duckduckgo.com', '52.142.124.215'],
]);

const MAX_ADS = 120000;
const MAX_FAMILY = 90000;

function normalizeDomain(raw) {
    let s = String(raw || '').trim().toLowerCase();
    if (!s || s.startsWith('#') || s.startsWith('!')) return '';
    if (s.startsWith('*.')) s = s.slice(2);
    if (s.startsWith('||') && s.endsWith('^')) s = s.slice(2, -1);
    const parts = s.split(/\s+/);
    if (parts.length >= 2 && (parts[0] === '0.0.0.0' || parts[0] === '127.0.0.1')) s = parts[1];
    s = s.replace(/\.+$/, '');
    if (!s || s.length > 253 || !s.includes('.') || /[^a-z0-9._-]/.test(s)) return '';
    return s;
}

function downloadToFile(url, dest, maxBytes = 8 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: 20000, headers: { 'User-Agent': 'family-vpn-dnsfilter/1.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                return downloadToFile(res.headers.location, dest, maxBytes).then(resolve, reject);
            }
            if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
            const tmp = `${dest}.${process.pid}.tmp`;
            const ws = fs.createWriteStream(tmp, { mode: 0o600 });
            let got = 0;
            let truncated = false;
            res.on('data', (chunk) => {
                if (truncated) return;
                got += chunk.length;
                if (got > maxBytes) {
                    truncated = true;
                    ws.end();
                    res.destroy();
                } else {
                    ws.write(chunk);
                }
            });
            res.on('end', () => { if (!truncated) ws.end(); });
            ws.on('finish', () => {
                try {
                    if (truncated) {
                        // Drop trailing partial line so truncated blocklists never produce malformed domains
                        const buf = fs.readFileSync(tmp);
                        const lastNl = buf.lastIndexOf(0x0a);
                        if (lastNl > 0) fs.writeFileSync(tmp, buf.subarray(0, lastNl + 1), { mode: 0o600 });
                    }
                    fs.renameSync(tmp, dest);
                    resolve({ bytes: got, truncated });
                } catch (e) { reject(e); }
            });
            ws.on('error', (e) => { try { fs.unlinkSync(tmp); } catch (_) {} reject(e); });
            res.on('error', (e) => { if (!truncated) { ws.destroy(); try { fs.unlinkSync(tmp); } catch (_) {} reject(e); } });
        });
        req.on('timeout', () => req.destroy(new Error('download timeout')));
        req.on('error', reject);
    });
}

function matchSet(set, domain) {
    if (!set || set.size === 0) return false;
    if (set.has(domain)) return true;
    let idx = domain.indexOf('.');
    while (idx > 0) {
        const parent = domain.slice(idx + 1);
        if (set.has(parent)) return true;
        idx = domain.indexOf('.', idx + 1);
    }
    return false;
}

class DnsFilter {
    constructor({ cacheDir, getCustom, log }) {
        this.cacheDir = cacheDir;
        this.getCustom = getCustom || (() => ({ allow: [], block: [] }));
        this.log = log || (() => {});
        this.adsSet = new Set(BASELINE_ADS);
        this.familySet = new Set(BASELINE_FAMILY);
        this.updatedAt = 0;
        this.updating = false;
        this.lastError = '';
        this.blockedTotal = 0;
        this.topBlocked = new Map();
        this.recentBlocked = [];
        this._customAllowRef = null;
        this._customBlockRef = null;
        this._customAllowSet = new Set();
        this._customBlockSet = new Set();
        this.loadFromDisk();
    }

    getCustomSets() {
        const custom = this.getCustom() || { allow: [], block: [] };
        const allowArr = Array.isArray(custom.allow) ? custom.allow : [];
        const blockArr = Array.isArray(custom.block) ? custom.block : [];
        if (allowArr !== this._customAllowRef) {
            this._customAllowRef = allowArr;
            this._customAllowSet = new Set(allowArr.map(normalizeDomain).filter(Boolean));
        }
        if (blockArr !== this._customBlockRef) {
            this._customBlockRef = blockArr;
            this._customBlockSet = new Set(blockArr.map(normalizeDomain).filter(Boolean));
        }
        return { allowSet: this._customAllowSet, blockSet: this._customBlockSet };
    }

    loadFileInto(file, target, maxCount) {
        if (!fs.existsSync(file)) return 0;
        let added = 0;
        const lines = fs.readFileSync(file, 'utf8').split('\n');
        for (const line of lines) {
            if (target.size >= maxCount) break;
            const d = normalizeDomain(line);
            if (d && !target.has(d)) { target.add(d); added += 1; }
        }
        return added;
    }

    loadFromDisk() {
        try {
            fs.mkdirSync(this.cacheDir, { recursive: true, mode: 0o700 });
            const ads = new Set(BASELINE_ADS);
            const fam = new Set(BASELINE_FAMILY);
            const adsFile = path.join(this.cacheDir, 'ads.txt');
            const famFile = path.join(this.cacheDir, 'family.txt');
            const gamFile = path.join(this.cacheDir, 'gambling.txt');
            this.loadFileInto(adsFile, ads, MAX_ADS);
            this.loadFileInto(famFile, fam, Math.floor(MAX_FAMILY * 0.65));
            this.loadFileInto(gamFile, fam, MAX_FAMILY);
            this.adsSet = ads;
            this.familySet = fam;
            if (fs.existsSync(adsFile)) this.updatedAt = Math.max(this.updatedAt, fs.statSync(adsFile).mtimeMs);
            if (fs.existsSync(famFile)) this.updatedAt = Math.max(this.updatedAt, fs.statSync(famFile).mtimeMs);
        } catch (e) {
            this.lastError = e.message;
        }
    }

    async refresh(force = false) {
        if (this.updating) return this.status();
        const ageMs = Date.now() - this.updatedAt;
        if (!force && this.updatedAt > 0 && ageMs < 24 * 3600000 && this.adsSet.size > 1000) return this.status();
        this.updating = true;
        this.lastError = '';
        try {
            fs.mkdirSync(this.cacheDir, { recursive: true, mode: 0o700 });
            const fetchGroup = async (urls, filename, maxBytes) => {
                const dest = path.join(this.cacheDir, filename);
                for (const u of urls) {
                    try {
                        await downloadToFile(u, dest, maxBytes);
                        return true;
                    } catch (e) {
                        this.log(`blocklist ${filename} (${u}) failed: ${e.message}`);
                    }
                }
                return false;
            };
            await fetchGroup(SOURCES.ads, 'ads.txt', 3 * 1024 * 1024);
            await fetchGroup(SOURCES.family, 'family.txt', 3 * 1024 * 1024);
            await fetchGroup(SOURCES.gambling, 'gambling.txt', 2 * 1024 * 1024);
            this.loadFromDisk();
            this.updatedAt = Date.now();
            this.log(`dns-filter loaded: ads=${this.adsSet.size}, family=${this.familySet.size}`);
        } catch (e) {
            this.lastError = e.message;
        } finally {
            this.updating = false;
        }
        return this.status();
    }

    recordBlock(domain, policy, reason) {
        this.blockedTotal += 1;
        this.topBlocked.set(domain, (this.topBlocked.get(domain) || 0) + 1);
        if (this.topBlocked.size > 500) {
            // Trim lowest-count entries
            const sorted = [...this.topBlocked.entries()].sort((a, b) => b[1] - a[1]).slice(0, 250);
            this.topBlocked = new Map(sorted);
        }
        this.recentBlocked.unshift({ t: Date.now(), domain, policy, reason });
        if (this.recentBlocked.length > 40) this.recentBlocked.length = 40;
    }

    check(rawName, policy = 'off') {
        if (!policy || policy === 'off') return { action: 'pass' };
        const name = String(rawName || '').toLowerCase().replace(/\.+$/, '');
        if (!name) return { action: 'pass' };

        const { allowSet, blockSet } = this.getCustomSets();
        if (matchSet(allowSet, name)) return { action: 'pass' };

        if (policy === 'family' && SAFESEARCH_MAP.has(name)) {
            return { action: 'rewrite', ip: SAFESEARCH_MAP.get(name), reason: 'safesearch' };
        }

        if (matchSet(blockSet, name)) {
            this.recordBlock(name, policy, 'custom');
            return { action: 'block', reason: 'custom' };
        }
        if (matchSet(this.adsSet, name)) {
            this.recordBlock(name, policy, 'ads');
            return { action: 'block', reason: 'ads' };
        }
        if (policy === 'family' && matchSet(this.familySet, name)) {
            this.recordBlock(name, policy, 'family');
            return { action: 'block', reason: 'family' };
        }
        return { action: 'pass' };
    }

    status() {
        const custom = this.getCustom() || { allow: [], block: [] };
        const top = [...this.topBlocked.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([domain, hits]) => ({ domain, hits }));
        return {
            adsCount: this.adsSet.size,
            familyCount: this.familySet.size,
            customAllow: custom.allow || [],
            customBlock: custom.block || [],
            blockedTotal: this.blockedTotal,
            updatedAt: this.updatedAt,
            updating: this.updating,
            lastError: this.lastError,
            topBlocked: top,
            recentBlocked: this.recentBlocked.slice(0, 20),
        };
    }
}

module.exports = { DnsFilter, normalizeDomain, SAFESEARCH_MAP };
