'use strict';
// ACL & Traffic Control engine (Phases B + C):
//   - filter/FV_FWD  (FORWARD -i wg0, pos 1)   per-device ports, P2P/LAN rules, internet, quota & curfew
//   - filter/FV_IN   (INPUT   -i wg0, pos 1)   blocks lab-wireguard container itself
//   - nat/FV_DNAT    (PREROUTING -i wg0, pos 1) per-device DNS policy port (5454 off / 5455 ads / 5456 family) + VIP DNAT
//   - tc HTB on wg0                             optional per-device download speed cap (Mbps)

const { bkkParts } = require('./metrics');

const PROFILES = {
    apps: {
        label: '🏠 แอปในบ้าน',
        desc: 'ใช้แอปของบ้านได้ (เว็บ 80/443) เน็ตปกติยังออกทางเน็ตของตัวเอง',
        hostPorts: [80, 443],
    },
    iot: {
        label: '📡 อุปกรณ์ IoT',
        desc: 'ESP32 / เซนเซอร์ คุยได้แค่ MQTT (1883/8883) กับบ้าน',
        hostPorts: [1883, 8883],
    },
    full: {
        label: '👑 เต็ม (แอดมิน)',
        desc: 'เข้าได้ทุกอย่างรวมวง LAN บ้าน + ออกเน็ต',
        all: true,
    },
};

const DNS_POLICIES = {
    off: { label: '🔓 ไม่กรอง', offset: 0, desc: 'ส่ง DNS ตรง (แอดมิน / เร็วสุด)' },
    ads: { label: '🛡️ กันโฆษณา+เว็บหลอก', offset: 1, desc: 'บล็อกโฆษณา tracker และเว็บฟิชชิ่ง/มัลแวร์' },
    family: { label: '👨‍👩‍👧 โหมดครอบครัว+เด็ก', offset: 2, desc: 'กันโฆษณา + เว็บผู้ใหญ่/พนัน + บังคับ SafeSearch' },
};

const PRIVATE_NETS = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16', '224.0.0.0/4', '240.0.0.0/4'];
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const MQTT_PORTS = new Set([1883, 8883]);

function internetActive(device, now = Date.now()) {
    if (device.internetUntil === 'forever') return true;
    return typeof device.internetUntil === 'number' && device.internetUntil > now;
}

// Evaluates Asia/Bangkok schedule window. Returns true if currently ALLOWED.
function scheduleAllows(schedule, now = Date.now()) {
    if (!schedule || !schedule.enabled) return true;
    const { hh, min, dow } = bkkParts(now);
    if (Array.isArray(schedule.days) && schedule.days.length && !schedule.days.includes(dow)) return false;
    const mStart = String(schedule.start || '00:00').match(/^(\d{1,2}):(\d{2})$/);
    const mEnd = String(schedule.end || '24:00').match(/^(\d{1,2}):(\d{2})$/);
    if (!mStart || !mEnd) return true;
    const start = Number(mStart[1]) * 60 + Number(mStart[2]);
    const end = Number(mEnd[1]) * 60 + Number(mEnd[2]);
    const cur = hh * 60 + min;
    if (start === end) return true;
    return start < end ? (cur >= start && cur < end) : (cur >= start || cur < end);
}

function dnsPolicyOf(device) {
    return DNS_POLICIES[device && device.dnsPolicy] ? device.dnsPolicy : 'off';
}

function effectiveAccess(device, user, now = Date.now(), todayBytes = 0) {
    const profile = PROFILES[device.profile] ? device.profile : 'apps';
    const isFull = !!PROFILES[profile].all;
    let blocked = '';
    if (!user || user.status !== 'active') blocked = 'user-not-active';
    else if (device.status !== 'active') blocked = `device-${device.status}`;
    else if (device.expiresAt && device.expiresAt <= now) blocked = 'device-expired';

    const curfewHit = !blocked && !isFull && !scheduleAllows(device.schedule, now);
    const curfewScope = (device.schedule && device.schedule.scope === 'all') ? 'all' : 'internet';
    if (curfewHit && curfewScope === 'all') blocked = 'schedule-curfew';

    const quotaGb = Number(device.dailyQuotaGb) || 0;
    const quotaHit = !blocked && !isFull && quotaGb > 0 && todayBytes >= quotaGb * 1024 * 1024 * 1024;
    const quotaAction = device.quotaAction === 'block_all' ? 'block_all' : 'block_internet';
    if (quotaHit && quotaAction === 'block_all') blocked = 'quota-exceeded';

    let internet = isFull || internetActive(device, now);
    let internetBlockedReason = '';
    if (internet && !isFull) {
        if (curfewHit && curfewScope === 'internet') { internet = false; internetBlockedReason = 'schedule-curfew'; }
        else if (quotaHit && quotaAction === 'block_internet') { internet = false; internetBlockedReason = 'quota-exceeded'; }
    }

    const ports = new Set([...(PROFILES[profile].hostPorts || []), ...((user && user.extraPorts) || []), ...(device.extraPorts || [])]);
    return {
        allowed: !blocked,
        blocked,
        profile,
        full: isFull,
        internet,
        internetBlockedReason,
        curfewHit,
        quotaHit,
        dnsPolicy: dnsPolicyOf(device),
        speedMbps: Math.max(0, Number(device.speedMbps) || 0),
        ports: [...ports].filter((p) => Number.isInteger(p) && p > 0 && p < 65536).sort((a, b) => a - b),
    };
}

function chunk(arr, n) {
    const out = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
}

function activeP2pRules(p2pRules, devices, now = Date.now()) {
    const out = [];
    for (const r of Object.values(p2pRules || {})) {
        if (!r || r.revoked) continue;
        if (r.expiresAt && r.expiresAt <= now) continue;
        const fromDev = devices[r.fromDeviceId];
        if (!fromDev || fromDev.status !== 'active' || !fromDev.address) continue;
        let toIp = '';
        if (r.toDeviceId) {
            const toDev = devices[r.toDeviceId];
            if (!toDev || toDev.status !== 'active' || !toDev.address) continue;
            toIp = toDev.address;
        } else if (r.toIp && IPV4_RE.test(r.toIp)) {
            toIp = r.toIp;
        }
        if (!toIp) continue;
        const ports = (Array.isArray(r.ports) ? r.ports : []).map(Number).filter((p) => Number.isInteger(p) && p > 0 && p < 65536);
        const proto = ['tcp', 'udp', 'both'].includes(r.proto) ? r.proto : 'tcp';
        out.push({ id: r.id, fromIp: fromDev.address, toIp, ports, proto });
    }
    return out;
}

function buildRules({ devices, users, p2pRules = {}, cfg, now = Date.now(), getTodayBytes = () => 0, mqttIp = '' }) {
    const rej = '-j REJECT --reject-with icmp-admin-prohibited';
    const mqttTarget = (mqttIp && IPV4_RE.test(mqttIp)) ? mqttIp : cfg.hostIp;
    const blockedFwd = [];
    const fwd = [];
    const inp = [];
    const nat = [];
    const post = [
        // Ensure outbound WireGuard traffic leaving eth0 is always MASQUERADEd (fixes missing WG_POST_UP NAT)
        // Scoped to -o eth0 so wg0<->wg0 P2P keeps original source IPs.
        `-A FV_POST -s ${cfg.vpnCidr || '10.10.10.0/24'} -o eth0 -j MASQUERADE`,
    ];
    const dnatPorts = new Set([80, 443, 1883, 8883]);
    const tcLimits = []; // { ip, mbps, classId }

    const list = Object.values(devices)
        .filter((d) => d.address && d.status !== 'removed')
        .sort((a, b) => a.address.localeCompare(b.address, 'en', { numeric: true }));

    const p2p = activeP2pRules(p2pRules, devices, now);
    const p2pByFrom = new Map();
    for (const rule of p2p) {
        if (!p2pByFrom.has(rule.fromIp)) p2pByFrom.set(rule.fromIp, []);
        p2pByFrom.get(rule.fromIp).push(rule);
    }

    let classSeq = 10;
    for (const d of list) {
        const ip = `${d.address}/32`;
        const acc = effectiveAccess(d, users[d.owner], now, getTodayBytes(d.id));
        if (!acc.allowed) {
            // Place blocked devices BEFORE ESTABLISHED,RELATED so suspended/expired/curfew flows break immediately
            blockedFwd.push(`-A FV_FWD -s ${ip} ${rej}`);
            blockedFwd.push(`-A FV_FWD -d ${ip} ${rej}`);
            inp.push(`-A FV_IN -s ${ip} ${rej}`);
            continue;
        }

        // Per-device DNS policy port (5454=off, 5455=ads, 5456=family)
        const dnsPort = cfg.dnsPort + (DNS_POLICIES[acc.dnsPolicy] ? DNS_POLICIES[acc.dnsPolicy].offset : 0);
        if (acc.dnsPolicy !== 'off' && !acc.full) {
            // Transparent DNS enforcement: force ALL outbound port 53 (including hardcoded 8.8.8.8/1.1.1.1) through our filter
            nat.push(`-A FV_DNAT -s ${ip} -p udp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${dnsPort}`);
            nat.push(`-A FV_DNAT -s ${ip} -p tcp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${dnsPort}`);
        } else {
            nat.push(`-A FV_DNAT -s ${ip} -d ${cfg.vip}/32 -p udp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${dnsPort}`);
            nat.push(`-A FV_DNAT -s ${ip} -d ${cfg.vip}/32 -p tcp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${dnsPort}`);
        }

        if (acc.speedMbps > 0 && classSeq < 900) {
            tcLimits.push({ ip: d.address, mbps: acc.speedMbps, classId: classSeq++ });
        }

        if (acc.full) {
            fwd.push(`-A FV_FWD -s ${ip} -j ACCEPT`);
            inp.push(`-A FV_IN -s ${ip} -j ACCEPT`);
            continue;
        }

        fwd.push(`-A FV_FWD -s ${ip} -d ${cfg.dnsBind}/32 -p udp --dport ${dnsPort} -j ACCEPT`);
        fwd.push(`-A FV_FWD -s ${ip} -d ${cfg.dnsBind}/32 -p tcp --dport ${dnsPort} -j ACCEPT`);
        const hostPorts = acc.ports.filter((p) => !MQTT_PORTS.has(p) || mqttTarget === cfg.hostIp);
        const mqttPorts = mqttTarget !== cfg.hostIp ? acc.ports.filter((p) => MQTT_PORTS.has(p)) : [];
        for (const group of chunk(hostPorts, 15)) {
            fwd.push(`-A FV_FWD -s ${ip} -d ${cfg.hostIp}/32 -p tcp -m multiport --dports ${group.join(',')} -j ACCEPT`);
            group.forEach((p) => dnatPorts.add(p));
        }
        for (const group of chunk(mqttPorts, 15)) {
            fwd.push(`-A FV_FWD -s ${ip} -d ${mqttTarget}/32 -p tcp -m multiport --dports ${group.join(',')} -j ACCEPT`);
            group.forEach((p) => dnatPorts.add(p));
        }

        // Scoped Peer-to-Peer / LAN allow rules granted by admin
        for (const pr of (p2pByFrom.get(d.address) || [])) {
            const protos = pr.proto === 'both' ? ['tcp', 'udp'] : [pr.proto];
            for (const proto of protos) {
                if (pr.ports.length) {
                    for (const group of chunk(pr.ports, 15)) {
                        fwd.push(`-A FV_FWD -s ${ip} -d ${pr.toIp}/32 -p ${proto} -m multiport --dports ${group.join(',')} -j ACCEPT`);
                    }
                } else {
                    fwd.push(`-A FV_FWD -s ${ip} -d ${pr.toIp}/32 -p ${proto} -j ACCEPT`);
                }
            }
        }

        if (acc.internet) {
            for (const net of PRIVATE_NETS) fwd.push(`-A FV_FWD -s ${ip} -d ${net} ${rej}`);
            // Prevent DoT (port 853) from bypassing ads/family DNS filters
            if (acc.dnsPolicy !== 'off') {
                fwd.push(`-A FV_FWD -s ${ip} -p tcp --dport 853 ${rej}`);
                fwd.push(`-A FV_FWD -s ${ip} -p udp --dport 853 ${rej}`);
            }
            fwd.push(`-A FV_FWD -s ${ip} -j ACCEPT`);
        }
        fwd.push(`-A FV_FWD -s ${ip} ${rej}`);
        inp.push(`-A FV_IN -s ${ip} -p icmp -j ACCEPT`);
        inp.push(`-A FV_IN -s ${ip} ${rej}`);
    }
    // Anything in the family range we don't know about is denied.
    fwd.push(`-A FV_FWD -s ${cfg.familyCidr} ${rej}`);
    inp.push(`-A FV_IN -s ${cfg.familyCidr} ${rej}`);

    // Only allow REPLY direction for ESTABLISHED,RELATED on -i wg0:
    //   - Peers/host initiating into a wg0 device still get return packets back cleanly.
    //   - Client-initiated flows (ORIGINAL) must re-pass per-device ACL rules every packet, so
    //     revoking internet / curfew / quota / P2P / extraPorts cuts active streams immediately!
    const allFwd = [
        ...blockedFwd,
        '-A FV_FWD -m conntrack --ctstate ESTABLISHED,RELATED --ctdir REPLY -j ACCEPT',
        ...fwd,
    ];

    // Fallback DNS DNAT (for legacy peers or unknown VIP DNS queries -> default unfiltered port)
    nat.push(`-A FV_DNAT -d ${cfg.vip}/32 -p udp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${cfg.dnsPort}`);
    nat.push(`-A FV_DNAT -d ${cfg.vip}/32 -p tcp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${cfg.dnsPort}`);
    for (const p of [...dnatPorts].sort((a, b) => a - b)) {
        const destIp = MQTT_PORTS.has(p) ? mqttTarget : cfg.hostIp;
        nat.push(`-A FV_DNAT -d ${cfg.vip}/32 -p tcp --dport ${p} -j DNAT --to-destination ${destIp}:${p}`);
    }

    const restore = ['*filter', ':FV_FWD - [0:0]', ':FV_IN - [0:0]', ...allFwd, ...inp, 'COMMIT', '*nat', ':FV_DNAT - [0:0]', ':FV_POST - [0:0]', ...nat, ...post, 'COMMIT', ''].join('\n');
    return { restore, tcLimits, mqttTarget };
}

function buildTcBlock(tcLimits = []) {
    if (!tcLimits.length) {
        return 'tc qdisc del dev wg0 root 2>/dev/null || true\n';
    }
    const lines = [
        'tc qdisc del dev wg0 root 2>/dev/null || true',
        'tc qdisc replace dev wg0 root handle 1: htb default 999 r2q 100',
        'tc class add dev wg0 parent 1: classid 1:999 htb rate 1000mbit ceil 1000mbit',
    ];
    for (const lim of tcLimits) {
        const kbps = Math.max(128, Math.round(lim.mbps * 1000));
        lines.push(`tc class add dev wg0 parent 1: classid 1:${lim.classId} htb rate ${kbps}kbit ceil ${kbps}kbit`);
        lines.push(`tc filter add dev wg0 protocol ip parent 1: prio 1 u32 match ip dst ${lim.ip}/32 flowid 1:${lim.classId}`);
    }
    return lines.join('\n') + '\n';
}

function buildApplyScript(rulesOrRestore) {
    const restore = typeof rulesOrRestore === 'string' ? rulesOrRestore : rulesOrRestore.restore;
    const tcLimits = typeof rulesOrRestore === 'string' ? [] : (rulesOrRestore.tcLimits || []);
    return `set -e
iptables-restore --noflush <<'FV_EOF'
${restore}FV_EOF
ensure() {
  first=$(iptables -t "$1" -S "$2" | sed -n 2p)
  if [ "$first" != "-A $2 -i wg0 -j $3" ]; then
    while iptables -t "$1" -D "$2" -i wg0 -j "$3" 2>/dev/null; do :; done
    iptables -t "$1" -I "$2" 1 -i wg0 -j "$3"
  fi
}
ensure filter FORWARD FV_FWD
ensure filter INPUT FV_IN
ensure nat PREROUTING FV_DNAT
first_post=$(iptables -t nat -S POSTROUTING | sed -n 2p)
if [ "$first_post" != "-A POSTROUTING -j FV_POST" ]; then
  while iptables -t nat -D POSTROUTING -j FV_POST 2>/dev/null; do :; done
  iptables -t nat -I POSTROUTING 1 -j FV_POST
fi
if command -v ip6tables >/dev/null 2>&1; then
  ip6tables -C FORWARD -i wg0 -j DROP 2>/dev/null || ip6tables -I FORWARD 1 -i wg0 -j DROP 2>/dev/null || true
  ip6tables -C INPUT -i wg0 -j DROP 2>/dev/null || ip6tables -I INPUT 1 -i wg0 -j DROP 2>/dev/null || true
fi
${buildTcBlock(tcLimits)}echo FV_OK
`;
}

module.exports = {
    PROFILES,
    DNS_POLICIES,
    PRIVATE_NETS,
    IPV4_RE,
    internetActive,
    scheduleAllows,
    dnsPolicyOf,
    effectiveAccess,
    activeP2pRules,
    buildRules,
    buildApplyScript,
};
