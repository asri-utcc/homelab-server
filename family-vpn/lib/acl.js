'use strict';
// ACL engine: turns users/devices/grants into iptables rules inside lab-wireguard.
//
// Family devices live in FAMILY_CIDR (10.10.10.128/25) and are default-deny.
// Three chains are owned by family-vpn and rebuilt atomically with iptables-restore:
//   filter/FV_FWD  (FORWARD -i wg0, position 1)  what a device may reach
//   filter/FV_IN   (INPUT   -i wg0, position 1)  blocks the container itself (wg-easy UI etc.)
//   nat/FV_DNAT    (PREROUTING -i wg0, pos 1)    VIP 10.10.10.1:<port> -> homelab host / DNS
// Admin/legacy peers outside FAMILY_CIDR fall through to lab-dashboard's WG_CLIENT_POLICIES.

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

const PRIVATE_NETS = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '169.254.0.0/16', '224.0.0.0/4'];

function internetActive(device, now = Date.now()) {
    if (device.internetUntil === 'forever') return true;
    return typeof device.internetUntil === 'number' && device.internetUntil > now;
}

function effectiveAccess(device, user, now = Date.now()) {
    const profile = PROFILES[device.profile] ? device.profile : 'apps';
    let blocked = '';
    if (!user || user.status !== 'active') blocked = 'user-not-active';
    else if (device.status !== 'active') blocked = `device-${device.status}`;
    else if (device.expiresAt && device.expiresAt <= now) blocked = 'device-expired';
    const ports = new Set([...(PROFILES[profile].hostPorts || []), ...((user && user.extraPorts) || []), ...(device.extraPorts || [])]);
    return {
        allowed: !blocked,
        blocked,
        profile,
        full: !!PROFILES[profile].all,
        internet: !!PROFILES[profile].all || internetActive(device, now),
        ports: [...ports].filter((p) => Number.isInteger(p) && p > 0 && p < 65536).sort((a, b) => a - b),
    };
}

function chunk(arr, n) {
    const out = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
}

function buildRules({ devices, users, cfg, now = Date.now() }) {
    const rej = '-j REJECT --reject-with icmp-admin-prohibited';
    const fwd = [];
    const inp = [];
    const dnatPorts = new Set([80, 443, 1883, 8883]);
    const list = Object.values(devices)
        .filter((d) => d.address && d.status !== 'removed')
        .sort((a, b) => a.address.localeCompare(b.address, 'en', { numeric: true }));

    for (const d of list) {
        const ip = `${d.address}/32`;
        const acc = effectiveAccess(d, users[d.owner], now);
        if (!acc.allowed) {
            fwd.push(`-A FV_FWD -s ${ip} ${rej}`);
            inp.push(`-A FV_IN -s ${ip} ${rej}`);
            continue;
        }
        if (acc.full) {
            fwd.push(`-A FV_FWD -s ${ip} -j ACCEPT`);
            inp.push(`-A FV_IN -s ${ip} -j ACCEPT`);
            continue;
        }
        fwd.push(`-A FV_FWD -s ${ip} -d ${cfg.dnsBind}/32 -p udp --dport ${cfg.dnsPort} -j ACCEPT`);
        fwd.push(`-A FV_FWD -s ${ip} -d ${cfg.dnsBind}/32 -p tcp --dport ${cfg.dnsPort} -j ACCEPT`);
        for (const group of chunk(acc.ports, 15)) {
            fwd.push(`-A FV_FWD -s ${ip} -d ${cfg.hostIp}/32 -p tcp -m multiport --dports ${group.join(',')} -j ACCEPT`);
            group.forEach((p) => dnatPorts.add(p));
        }
        if (acc.internet) {
            for (const net of PRIVATE_NETS) fwd.push(`-A FV_FWD -s ${ip} -d ${net} ${rej}`);
            fwd.push(`-A FV_FWD -s ${ip} -j ACCEPT`);
        }
        fwd.push(`-A FV_FWD -s ${ip} ${rej}`);
        inp.push(`-A FV_IN -s ${ip} -p icmp -j ACCEPT`);
        inp.push(`-A FV_IN -s ${ip} ${rej}`);
    }
    // Anything in the family range we don't know about is denied.
    fwd.push(`-A FV_FWD -s ${cfg.familyCidr} ${rej}`);
    inp.push(`-A FV_IN -s ${cfg.familyCidr} ${rej}`);

    const nat = [
        `-A FV_DNAT -d ${cfg.vip}/32 -p udp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${cfg.dnsPort}`,
        `-A FV_DNAT -d ${cfg.vip}/32 -p tcp --dport 53 -j DNAT --to-destination ${cfg.dnsBind}:${cfg.dnsPort}`,
        ...[...dnatPorts].sort((a, b) => a - b).map((p) => `-A FV_DNAT -d ${cfg.vip}/32 -p tcp --dport ${p} -j DNAT --to-destination ${cfg.hostIp}:${p}`),
    ];

    const restore = ['*filter', ':FV_FWD - [0:0]', ':FV_IN - [0:0]', ...fwd, ...inp, 'COMMIT', '*nat', ':FV_DNAT - [0:0]', ...nat, 'COMMIT', ''].join('\n');
    return restore;
}

function buildApplyScript(restore) {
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
echo FV_OK
`;
}

module.exports = { PROFILES, PRIVATE_NETS, internetActive, effectiveAccess, buildRules, buildApplyScript };
