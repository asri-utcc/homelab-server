'use strict';
// Phase A + Phase E reliability & anomaly detection engine:
//   1. DDNS vs Public IP monitor (alerts Telegram when WG_HOST drifts from real home IP)
//   2. Expiry pre-warnings (7d & 1d before device expiry, 24h before internet exit expiry)
//   3. Critical device offline monitor (dead-man alert during configurable Asia/Bangkok hours)
//   4. New Endpoint / Foreign Country / Multi-IP Sharing anomaly alerts with 1-tap Telegram response

const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const { bkkParts } = require('./metrics');

const DAY = 86400000;
const GEO_TTL_MS = 24 * 3600000;
const ANOMALY_COOLDOWN_MS = 6 * 3600000;

function fetchText(url, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        const mod = url.startsWith('https:') ? https : http;
        const req = mod.get(url, { timeout: timeoutMs, headers: { 'User-Agent': 'family-vpn-health/1.0' } }, (res) => {
            if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
            let d = '';
            res.on('data', (c) => { d += c; });
            res.on('end', () => resolve(d.trim()));
        });
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', reject);
    });
}

async function getPublicIp() {
    for (const url of ['https://api.ipify.org', 'https://ifconfig.me/ip', 'https://icanhazip.com']) {
        try {
            const ip = (await fetchText(url)).trim();
            if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip;
        } catch (_) { /* try fallback */ }
    }
    return '';
}

function inWatchWindow(hoursStr, now = Date.now()) {
    if (!hoursStr || hoursStr === '24/7' || hoursStr === '00:00-24:00') return true;
    const m = String(hoursStr).trim().match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
    if (!m) return true;
    const start = Number(m[1]) * 60 + Number(m[2]);
    const end = Number(m[3]) * 60 + Number(m[4]);
    const { hh, min } = bkkParts(now);
    const cur = hh * 60 + min;
    if (start === end) return true;
    return start < end ? (cur >= start && cur < end) : (cur >= start || cur < end);
}

function extractEndpointIp(endpoint) {
    const s = String(endpoint || '').trim();
    if (!s || s === '(none)') return '';
    if (s.startsWith('[')) {
        const end = s.indexOf(']');
        return end > 1 ? s.slice(1, end) : '';
    }
    const idx = s.lastIndexOf(':');
    return idx > 0 ? s.slice(0, idx) : s;
}

function isPrivateIp(ip) {
    if (!ip) return true;
    if (ip.includes(':')) {
        const low = ip.toLowerCase();
        return low === '::1' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd');
    }
    const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (!m) return true;
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0 || a >= 224) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    return false;
}

function sameSlash24(ip, list) {
    const parts = String(ip || '').split('.');
    if (parts.length !== 4) return false;
    const prefix = `${parts[0]}.${parts[1]}.${parts[2]}.`;
    return (list || []).some((x) => String(x || '').startsWith(prefix));
}

function flagEmoji(code) {
    const cc = String(code || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '🌐';
    return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

class HealthMonitor {
    constructor({ getWgHost, getState, getStats, telegram, sendMail, link, adminLink, esc, log, save, homeCountry = 'TH' }) {
        this.getWgHost = getWgHost;
        this.getState = getState;
        this.getStats = getStats;
        this.telegram = telegram;
        this.sendMail = sendMail;
        this.link = link;
        this.adminLink = adminLink || (() => link('#admin'));
        this.esc = esc;
        this.log = log || (() => {});
        this.save = save || (() => {});
        this.homeCountry = homeCountry;
        this.ddns = { host: '', publicIp: '', dnsIp: '', match: null, checkedAt: 0, mismatchStreak: 0, lastAlertAt: 0, error: '' };
        this.offlineState = new Map(); // devId -> { alertedAt, lastOnlineAt }
        this.geoCache = new Map(); // ip -> { country, countryCode, city, isp, at }
        this.checkingAnomalies = false;
        this.startedAt = Date.now();
    }

    async lookupGeo(ip) {
        if (!ip || isPrivateIp(ip)) return { country: 'LAN', countryCode: 'LAN', city: '', isp: 'Local Network' };
        const cached = this.geoCache.get(ip);
        if (cached && Date.now() - cached.at < GEO_TTL_MS) return cached;

        let res = null;
        try {
            const j = JSON.parse(await fetchText(`https://ipwho.is/${encodeURIComponent(ip)}`, 4000));
            if (j && j.success !== false && j.country_code) {
                res = {
                    country: String(j.country || ''),
                    countryCode: String(j.country_code || '').toUpperCase(),
                    city: String(j.city || ''),
                    isp: String((j.connection && (j.connection.isp || j.connection.org)) || ''),
                    at: Date.now(),
                };
            }
        } catch (_) { /* fallback below */ }

        if (!res) {
            try {
                const j = JSON.parse(await fetchText(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,city,isp`, 4000));
                if (j && j.status === 'success') {
                    res = {
                        country: String(j.country || ''),
                        countryCode: String(j.countryCode || '').toUpperCase(),
                        city: String(j.city || ''),
                        isp: String(j.isp || ''),
                        at: Date.now(),
                    };
                }
            } catch (_) { /* ignore geo failure */ }
        }

        if (res) {
            this.geoCache.set(ip, res);
            if (this.geoCache.size > 500) {
                const oldest = this.geoCache.keys().next().value;
                if (oldest) this.geoCache.delete(oldest);
            }
            return res;
        }
        return { country: '', countryCode: '', city: '', isp: '' };
    }

    async checkDdns(force = false) {
        const host = this.getWgHost();
        const now = Date.now();
        if (!force && now - this.ddns.checkedAt < 4 * 60000) return this.ddns;
        this.ddns.host = host;
        if (!host) {
            this.ddns = { ...this.ddns, match: null, checkedAt: now, error: 'WG_HOST ว่าง' };
            return this.ddns;
        }
        try {
            const [pub, ips] = await Promise.all([
                getPublicIp(),
                /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? Promise.resolve([host]) : dns.resolve4(host).catch(() => []),
            ]);
            const dnsIp = ips[0] || '';
            const prevMatch = this.ddns.match;
            const match = !!(pub && dnsIp && pub === dnsIp);
            this.ddns.publicIp = pub;
            this.ddns.dnsIp = dnsIp;
            this.ddns.checkedAt = now;
            this.ddns.error = !pub ? 'เช็ก IP บ้านไม่ได้' : !dnsIp ? `resolve ${host} ไม่เจอ` : '';
            if (match) {
                if (prevMatch === false && this.ddns.lastAlertAt > 0) {
                    this.telegram(`🟢 <b>Family VPN DDNS กลับมาตรงแล้ว</b>\n🌐 ${this.esc(host)} → <code>${this.esc(dnsIp)}</code>`);
                    this.ddns.lastAlertAt = 0;
                }
                this.ddns.match = true;
                this.ddns.mismatchStreak = 0;
            } else if (pub && dnsIp) {
                this.ddns.match = false;
                this.ddns.mismatchStreak += 1;
                if (this.ddns.mismatchStreak >= 2 && now - this.ddns.lastAlertAt > 6 * 3600000) {
                    this.ddns.lastAlertAt = now;
                    this.telegram(
                        `🚨 <b>Family VPN DDNS ไม่ตรง IP บ้าน!</b>\n` +
                        `• Host: <code>${this.esc(host)}</code>\n` +
                        `• DNS ชี้ไป: <code>${this.esc(dnsIp)}</code>\n` +
                        `• IP บ้านจริง: <code>${this.esc(pub)}</code>\n` +
                        `⚠️ เครื่องนอกบ้านจะต่อ VPN ไม่ติดจนกว่า DDNS จะอัปเดต`
                    );
                }
            } else {
                this.ddns.match = null;
            }
        } catch (e) {
            this.ddns.error = e.message;
            this.ddns.checkedAt = now;
        }
        return this.ddns;
    }

    checkExpiryWarnings(now = Date.now()) {
        const S = this.getState();
        let dirty = false;
        for (const d of Object.values(S.devices)) {
            if (d.status !== 'active') continue;
            const owner = S.users[d.owner];
            if (!owner || owner.status !== 'active') continue;

            // Device 7-day & 1-day warnings
            if (d.expiresAt && d.expiresAt > now) {
                const rem = d.expiresAt - now;
                if (rem <= DAY && (!d.warned1d || d.warned1d < d.expiresAt - 2 * DAY)) {
                    d.warned1d = now;
                    dirty = true;
                    this.sendMail(owner.email, `เครื่อง "${d.name}" จะหมดอายุใน Family VPN พรุ่งนี้`,
                        `<p>เครื่อง <b>${this.esc(d.name)}</b> จะหมดอายุภายใน 24 ชั่วโมง เข้า <a href="${this.esc(this.link())}">${this.esc(this.link())}</a> แล้วกดปุ่ม <b>ต่ออายุ</b> เพื่อใช้งานต่อไม่สะดุด</p>`);
                    this.telegram(`⏰ <b>Family VPN</b> เครื่อง <b>${this.esc(d.name)}</b> (${this.esc(owner.name)}) จะหมดอายุใน &lt;24 ชม.`);
                } else if (rem <= 7 * DAY && rem > DAY && (!d.warned7d || d.warned7d < d.expiresAt - 10 * DAY)) {
                    d.warned7d = now;
                    dirty = true;
                    this.sendMail(owner.email, `เตือนล่วงหน้า: เครื่อง "${d.name}" จะหมดอายุใน 7 วัน`,
                        `<p>เครื่อง <b>${this.esc(d.name)}</b> จะหมดอายุในอีกไม่กี่วัน เข้า <a href="${this.esc(this.link())}">${this.esc(this.link())}</a> กดต่ออายุล่วงหน้าได้เลย</p>`);
                }
            }

            // Internet exit 24-hour warning
            if (typeof d.internetUntil === 'number' && d.internetUntil > now) {
                const rem = d.internetUntil - now;
                if (rem <= DAY && rem > 60000 && (!d.warnedNet || d.warnedNet < d.internetUntil - 2 * DAY)) {
                    d.warnedNet = now;
                    dirty = true;
                    this.sendMail(owner.email, `สิทธิ์ออกเน็ตผ่านบ้านของ "${d.name}" เหลือไม่ถึง 24 ชม.`,
                        `<p>สิทธิ์ออกเน็ตของเครื่อง <b>${this.esc(d.name)}</b> ใกล้หมดแล้ว พอหมดเวลาให้สลับกลับไปใช้ tunnel <b>บ้าน-แอป</b> หรือขอต่ออายุในพอร์ทัล</p>`);
                }
            }
        }
        if (dirty) this.save();
    }

    checkOfflineWatch(now = Date.now()) {
        const S = this.getState();
        const stats = this.getStats();
        let dirty = false;
        for (const d of Object.values(S.devices)) {
            if (!d.watchOffline || d.status !== 'active') {
                this.offlineState.delete(d.id);
                continue;
            }
            const st = stats[d.publicKey] || {};
            const rec = this.offlineState.get(d.id) || { alertedAt: d.offlineAlertedAt || 0, lastOnlineAt: st.latestHandshake || 0 };
            const hs = st.latestHandshake || 0;
            const thresholdMin = Math.max(5, Number(d.offlineMin) || 15);
            const onlineNow = !!st.online || (hs > 0 && now - hs < thresholdMin * 60000);

            if (onlineNow) {
                if (rec.alertedAt > 0) {
                    const owner = S.users[d.owner];
                    const downMin = Math.max(1, Math.round((now - rec.alertedAt) / 60000));
                    this.telegram(`🟢 <b>Family VPN กลับมาออนไลน์แล้ว</b>\n🖥️ <b>${this.esc(d.name)}</b> (${this.esc(owner ? owner.name : d.owner)} · ${this.esc(d.address)})\nหายไปประมาณ ${downMin} นาที`);
                    rec.alertedAt = 0;
                    if (d.offlineAlertedAt) { d.offlineAlertedAt = 0; dirty = true; }
                }
                rec.lastOnlineAt = Math.max(rec.lastOnlineAt, hs || now);
                this.offlineState.set(d.id, rec);
                continue;
            }

            // Avoid alert burst right after family-vpn restarts before first wg dump settles
            if (now - this.startedAt < 90000) {
                this.offlineState.set(d.id, rec);
                continue;
            }

            // Only alert if device was seen online before (or created > threshold ago) AND inside watchHours
            if (!inWatchWindow(d.watchHours || '24/7', now)) {
                this.offlineState.set(d.id, rec);
                continue;
            }
            const refTime = rec.lastOnlineAt || hs || d.createdAt;
            if (now - refTime >= thresholdMin * 60000 && (!rec.alertedAt || now - rec.alertedAt > 4 * 3600000)) {
                rec.alertedAt = now;
                d.offlineAlertedAt = now;
                dirty = true;
                const owner = S.users[d.owner];
                const minsAgo = hs ? Math.round((now - hs) / 60000) : null;
                this.telegram(
                    `🔴 <b>Family VPN เครื่องสำคัญออฟไลน์!</b>\n` +
                    `🖥️ <b>${this.esc(d.name)}</b> (${this.esc(owner ? owner.name : d.owner)} · ${this.esc(d.address)})\n` +
                    `⏱️ ขาดการติดต่อ${minsAgo !== null ? `มาแล้ว ${minsAgo} นาที` : ' (ยังไม่เคยต่อ)'} · เกณฑ์ ${thresholdMin} นาที\n` +
                    `🕒 ช่วงเฝ้าดู: ${this.esc(d.watchHours || '24/7')}`
                );
            }
            this.offlineState.set(d.id, rec);
        }
        if (dirty) this.save();
    }

    async checkEndpointAnomalies(now = Date.now()) {
        if (this.checkingAnomalies) return;
        this.checkingAnomalies = true;
        try {
            const S = this.getState();
            const stats = this.getStats();
            let dirty = false;

            for (const d of Object.values(S.devices)) {
                if (d.status !== 'active') continue;
                const st = stats[d.publicKey] || {};
                const hs = st.latestHandshake || 0;
                if (!st.online && (!hs || now - hs > 15 * 60000)) continue;

                const ip = extractEndpointIp(st.endpoint);
                if (!ip || isPrivateIp(ip)) continue;

                const prevIp = d.lastEndpointIp || '';
                const prevCountry = d.lastEndpointCountry || '';
                const prevIsp = d.lastEndpointIsp || '';
                const needGeo = ip !== prevIp || !d.lastEndpointCountry || (now - (d.lastGeoAt || 0) > GEO_TTL_MS);
                const geo = needGeo
                    ? await this.lookupGeo(ip)
                    : { country: d.lastEndpointCountryName || '', countryCode: d.lastEndpointCountry || '', city: d.lastEndpointCity || '', isp: d.lastEndpointIsp || '' };

                d.knownIps = Array.isArray(d.knownIps) ? d.knownIps : [];
                d.endpointHistory = Array.isArray(d.endpointHistory) ? d.endpointHistory : [];

                if (ip !== prevIp || needGeo) {
                    d.lastEndpointIp = ip;
                    d.lastEndpointAt = now;
                    d.lastGeoAt = now;
                    if (geo.countryCode) d.lastEndpointCountry = geo.countryCode;
                    if (geo.country) d.lastEndpointCountryName = geo.country;
                    if (geo.city !== undefined) d.lastEndpointCity = geo.city;
                    if (geo.isp) d.lastEndpointIsp = geo.isp;
                    dirty = true;
                }

                const lastHist = d.endpointHistory[d.endpointHistory.length - 1];
                if (!lastHist || lastHist.ip !== ip) {
                    d.endpointHistory.push({ ip, at: now, country: geo.countryCode || '', isp: geo.isp || '' });
                    if (d.endpointHistory.length > 12) d.endpointHistory.splice(0, d.endpointHistory.length - 12);
                    dirty = true;
                }

                // Skip alerts if admin disabled anomaly alerts on this device
                if (d.watchAnomaly === false) continue;

                const isForeign = !!(geo.countryCode && geo.countryCode !== this.homeCountry && geo.countryCode !== 'LAN');

                // First public IP ever observed for this device -> seed baseline (still alert immediately if foreign!)
                if (d.knownIps.length === 0) {
                    if (!isForeign) {
                        d.knownIps.push(ip);
                        dirty = true;
                        continue;
                    }
                }

                // 1) Multi-IP rapid hopping (3+ distinct public IPs in 15 min -> strong key-sharing indicator)
                const recentIps = new Set(d.endpointHistory.filter((h) => now - h.at <= 15 * 60000).map((h) => h.ip));
                let anomaly = null;
                if (recentIps.size >= 3) {
                    anomaly = {
                        code: 'multi-ip',
                        key: `multi:${[...recentIps].sort().join(',')}`,
                        title: `สลับ IP ผิดปกติ (${recentIps.size} IP ใน 15 นาที · สงสัยถูกก๊อปไฟล์ .conf!)`,
                    };
                } else if (isForeign && !d.knownIps.includes(ip)) {
                    anomaly = {
                        code: 'foreign-country',
                        key: `foreign:${ip}`,
                        title: `เชื่อมต่อจากต่างประเทศ (${flagEmoji(geo.countryCode)} ${geo.country || geo.countryCode})`,
                    };
                } else if (!d.knownIps.includes(ip)) {
                    const ispChanged = !!(prevIsp && geo.isp && geo.isp !== prevIsp);
                    const watchedMoved = !!(d.watchOffline && !sameSlash24(ip, d.knownIps));
                    if (ispChanged || watchedMoved) {
                        anomaly = {
                            code: ispChanged ? 'new-isp' : 'new-endpoint',
                            key: `ep:${ip}`,
                            title: ispChanged ? `เปลี่ยนผู้ให้บริการเน็ต (ISP ใหม่: ${geo.isp})` : 'เชื่อมต่อจาก IP แปลกหน้า (นอกวงเดิม)',
                        };
                    } else if (!d.watchOffline && sameSlash24(ip, d.knownIps)) {
                        // Routine home/mobile dynamic IP renewal within same ISP /24 -> trust quietly
                        d.knownIps.push(ip);
                        if (d.knownIps.length > 20) d.knownIps.splice(0, d.knownIps.length - 20);
                        dirty = true;
                    }
                }

                if (!anomaly) continue;
                if (d.lastAnomalyKey === anomaly.key && now - (d.lastAnomalyAt || 0) < ANOMALY_COOLDOWN_MS) continue;

                d.lastAnomalyKey = anomaly.key;
                d.lastAnomalyAt = now;
                d.lastAnomaly = {
                    at: now,
                    code: anomaly.code,
                    title: anomaly.title,
                    ip,
                    country: geo.countryCode || '',
                    countryName: geo.country || '',
                    city: geo.city || '',
                    isp: geo.isp || '',
                };
                dirty = true;

                const owner = S.users[d.owner];
                const loc = [flagEmoji(geo.countryCode), geo.city, geo.country || geo.countryCode].filter(Boolean).join(' ');
                const msg =
                    `🚨 <b>Family VPN พบการเชื่อมต่อผิดปกติ!</b>\n` +
                    `🖥️ <b>${this.esc(d.name)}</b> (${this.esc(owner ? owner.name : d.owner)} · <code>${this.esc(d.address)}</code>)\n` +
                    `⚠️ <b>สาเหตุ:</b> ${this.esc(anomaly.title)}\n` +
                    `🌍 <b>IP ใหม่:</b> <code>${this.esc(ip)}</code> (${this.esc(loc || '-')})\n` +
                    `📡 <b>ISP:</b> ${this.esc(geo.isp || '-')}` +
                    (prevIp && prevIp !== ip ? `\n↩️ ก่อนหน้า: <code>${this.esc(prevIp)}</code> (${this.esc(prevIsp || prevCountry || '-')})` : '') +
                    `\n\nกดจัดการด่วนด้านล่างได้เลย:`;
                const buttons = [
                    [
                        { text: '🔄 หมุนคีย์ + ระงับทันที', callback_data: `fva_lock:${d.id}` },
                        { text: '✅ ปกติ (อนุญาต IP นี้)', callback_data: `fva_trust:${d.id}` },
                    ],
                    [
                        { text: '⛔ ระงับอย่างเดียว', callback_data: `fvd_off:${d.id}` },
                        { text: '🔗 เปิดหน้าแอดมิน', url: this.adminLink() },
                    ],
                ];
                this.telegram(msg, buttons);
            }
            if (dirty) this.save();
        } catch (e) {
            this.log('anomaly check failed:', e.message);
        } finally {
            this.checkingAnomalies = false;
        }
    }

    status() {
        return { ddns: { ...this.ddns }, watchedCount: this.offlineState.size, geoCacheSize: this.geoCache.size };
    }
}

module.exports = { HealthMonitor, inWatchWindow, extractEndpointIp, isPrivateIp, flagEmoji };
