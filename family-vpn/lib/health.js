'use strict';
// Phase A reliability engine:
//   1. DDNS vs Public IP monitor (alerts Telegram when WG_HOST drifts from real home IP)
//   2. Expiry pre-warnings (7d & 1d before device expiry, 24h before internet exit expiry)
//   3. Critical device offline monitor (dead-man alert during configurable Asia/Bangkok hours)

const dns = require('dns').promises;
const https = require('https');
const { bkkParts } = require('./metrics');

const DAY = 86400000;

function fetchText(url, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: timeoutMs, headers: { 'User-Agent': 'family-vpn-health/1.0' } }, (res) => {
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

class HealthMonitor {
    constructor({ getWgHost, getState, getStats, telegram, sendMail, link, esc, log, save }) {
        this.getWgHost = getWgHost;
        this.getState = getState;
        this.getStats = getStats;
        this.telegram = telegram;
        this.sendMail = sendMail;
        this.link = link;
        this.esc = esc;
        this.log = log || (() => {});
        this.save = save || (() => {});
        this.ddns = { host: '', publicIp: '', dnsIp: '', match: null, checkedAt: 0, mismatchStreak: 0, lastAlertAt: 0, error: '' };
        this.offlineState = new Map(); // devId -> { alertedAt, lastOnlineAt }
        this.startedAt = Date.now();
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

    status() {
        return { ddns: { ...this.ddns }, watchedCount: this.offlineState.size };
    }
}

module.exports = { HealthMonitor, inWatchWindow };
