'use strict';
// Rolling traffic & DNS metrics + monotonic per-device daily byte accumulator (Asia/Bangkok).
// Survives lab-wireguard restarts (where wg counters reset to 0) without losing daily quota usage.

const fs = require('fs');
const path = require('path');

const DAY_KEEP = 30;
const HOUR_KEEP = 24;

function bkkParts(ts = Date.now()) {
    const d = new Date(ts + 7 * 3600 * 1000); // Asia/Bangkok UTC+7 (no DST)
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    return { day: `${yyyy}-${mm}-${dd}`, hour: `${yyyy}-${mm}-${dd}T${hh}`, hh: d.getUTCHours(), min: d.getUTCMinutes(), dow: d.getUTCDay() };
}

class Metrics {
    constructor(file) {
        this.file = file;
        this.timer = null;
        this.data = { daily: {}, hourly: {}, lastRaw: {}, lastDns: { local: 0, forwarded: 0, blocked: 0 } };
        try {
            const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
            this.data = { ...this.data, ...parsed, daily: parsed.daily || {}, hourly: parsed.hourly || {}, lastRaw: parsed.lastRaw || {} };
        } catch (e) {
            if (e.code !== 'ENOENT') console.error('metrics load error:', e.message);
        }
    }

    save() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 1000);
    }

    flush() {
        try {
            const tmp = `${this.file}.${process.pid}.tmp`;
            fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
            fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
            fs.renameSync(tmp, this.file);
        } catch (e) {
            console.error('metrics flush error:', e.message);
        }
    }

    record({ devices, stats, dnsStats, now = Date.now() }) {
        const { day, hour } = bkkParts(now);
        const dBucket = this.data.daily[day] || (this.data.daily[day] = { rx: 0, tx: 0, dnsLocal: 0, dnsFwd: 0, dnsBlocked: 0, byDevice: {} });
        const hBucket = this.data.hourly[hour] || (this.data.hourly[hour] = { rx: 0, tx: 0, dnsBlocked: 0 });

        for (const dev of Object.values(devices)) {
            if (dev.status === 'removed' || !dev.publicKey) continue;
            const st = stats[dev.publicKey];
            if (!st) continue;
            const rx = Number(st.rx) || 0;
            const tx = Number(st.tx) || 0;
            const prev = this.data.lastRaw[dev.id];
            let drx = 0;
            let dtx = 0;
            if (prev) {
                drx = rx >= prev.rx ? rx - prev.rx : rx; // handle wg0 restart counter reset
                dtx = tx >= prev.tx ? tx - prev.tx : tx;
            }
            this.data.lastRaw[dev.id] = { rx, tx, at: now };
            if (drx > 0 || dtx > 0) {
                dBucket.rx += drx;
                dBucket.tx += dtx;
                hBucket.rx += drx;
                hBucket.tx += dtx;
                const db = dBucket.byDevice[dev.id] || (dBucket.byDevice[dev.id] = { rx: 0, tx: 0 });
                db.rx += drx;
                db.tx += dtx;
            }
        }

        if (dnsStats) {
            const prev = this.data.lastDns || { local: 0, forwarded: 0, blocked: 0 };
            const cur = { local: dnsStats.local || 0, forwarded: dnsStats.forwarded || 0, blocked: dnsStats.blocked || 0 };
            const dl = cur.local >= prev.local ? cur.local - prev.local : cur.local;
            const df = cur.forwarded >= prev.forwarded ? cur.forwarded - prev.forwarded : cur.forwarded;
            const db = cur.blocked >= prev.blocked ? cur.blocked - prev.blocked : cur.blocked;
            this.data.lastDns = cur;
            dBucket.dnsLocal += dl;
            dBucket.dnsFwd += df;
            dBucket.dnsBlocked += db;
            hBucket.dnsBlocked += db;
        }

        // Prune old buckets
        const days = Object.keys(this.data.daily).sort();
        while (days.length > DAY_KEEP) delete this.data.daily[days.shift()];
        const hours = Object.keys(this.data.hourly).sort();
        while (hours.length > HOUR_KEEP) delete this.data.hourly[hours.shift()];
        this.save();
    }

    todayDeviceBytes(devId, now = Date.now()) {
        const { day } = bkkParts(now);
        const rec = this.data.daily[day] && this.data.daily[day].byDevice && this.data.daily[day].byDevice[devId];
        return rec ? (rec.rx || 0) + (rec.tx || 0) : 0;
    }

    summary(now = Date.now()) {
        const days = [];
        for (let i = 6; i >= 0; i--) {
            const k = bkkParts(now - i * 86400000).day;
            const b = this.data.daily[k] || { rx: 0, tx: 0, dnsLocal: 0, dnsFwd: 0, dnsBlocked: 0, byDevice: {} };
            days.push({ day: k, rx: b.rx || 0, tx: b.tx || 0, total: (b.rx || 0) + (b.tx || 0), dnsLocal: b.dnsLocal || 0, dnsFwd: b.dnsFwd || 0, dnsBlocked: b.dnsBlocked || 0 });
        }
        const hours = [];
        for (let i = 23; i >= 0; i--) {
            const k = bkkParts(now - i * 3600000).hour;
            const b = this.data.hourly[k] || { rx: 0, tx: 0, dnsBlocked: 0 };
            hours.push({ hour: k.slice(11) + ':00', rx: b.rx || 0, tx: b.tx || 0, total: (b.rx || 0) + (b.tx || 0), dnsBlocked: b.dnsBlocked || 0 });
        }
        const todayKey = bkkParts(now).day;
        const todayByDevice = (this.data.daily[todayKey] && this.data.daily[todayKey].byDevice) || {};
        return { todayKey, days, hours, todayByDevice };
    }
}

module.exports = { Metrics, bkkParts };
