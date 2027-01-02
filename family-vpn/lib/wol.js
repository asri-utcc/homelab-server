'use strict';
// Wake-on-LAN (WoL) engine for Family VPN (Phase E):
//   - Builds RFC-standard 102-byte Magic Packet (6x 0xFF + 16x MAC)
//   - Sends 3 UDP bursts with broadcast enabled (binds to homelab LAN IP for home broadcast reliability)
//   - Discovers live LAN neighbors from `ip -4 neigh show` for 1-click MAC selection in Admin UI

const dgram = require('dgram');
const { execFile } = require('child_process');

const TARGET_RE = /^[a-z0-9.-]{1,253}$/i;

function normalizeMac(raw) {
    const hex = String(raw || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
    if (hex.length !== 12) return '';
    return hex.match(/.{2}/g).join(':');
}

function buildMagicPacket(mac) {
    const norm = normalizeMac(mac);
    if (!norm) throw new Error('MAC address ไม่ถูกต้อง (ตัวอย่าง AA:BB:CC:DD:EE:FF)');
    const macBytes = Buffer.from(norm.split(':').map((h) => parseInt(h, 16)));
    const packet = Buffer.alloc(6 + 16 * 6);
    packet.fill(0xff, 0, 6);
    for (let i = 0; i < 16; i++) macBytes.copy(packet, 6 + i * 6);
    return packet;
}

function sendUdpOnce(sock, packet, port, target) {
    return new Promise((resolve, reject) => {
        sock.send(packet, 0, packet.length, port, target, (err) => (err ? reject(err) : resolve()));
    });
}

async function sendWol({ mac, target = '192.168.1.255', port = 9, bindIp = '', bursts = 3 }) {
    const norm = normalizeMac(mac);
    if (!norm) throw new Error('MAC address ไม่ถูกต้อง (ตัวอย่าง AA:BB:CC:DD:EE:FF)');
    const dest = String(target || '192.168.1.255').trim() || '192.168.1.255';
    if (!TARGET_RE.test(dest)) throw new Error('ปลายทาง Broadcast/IP ไม่ถูกต้อง');
    const p = Math.max(1, Math.min(65535, Number(port) || 9));
    const packet = buildMagicPacket(norm);

    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const useBind = bindIp && (dest.startsWith('192.168.1.') || dest === '255.255.255.255');
    await new Promise((resolve, reject) => {
        sock.once('error', reject);
        const onReady = () => {
            try { sock.setBroadcast(true); } catch (_) { /* ignore */ }
            resolve();
        };
        if (useBind) sock.bind(0, bindIp, onReady);
        else sock.bind(0, onReady);
    });

    try {
        const count = Math.max(1, Math.min(5, Number(bursts) || 3));
        for (let i = 0; i < count; i++) {
            await sendUdpOnce(sock, packet, p, dest);
            if (i === 0 && p === 9 && dest.endsWith('.255')) {
                await sendUdpOnce(sock, packet, 7, dest).catch(() => {});
            }
            if (i + 1 < count) await new Promise((r) => setTimeout(r, 80));
        }
    } finally {
        try { sock.close(); } catch (_) { /* ignore */ }
    }
    return { mac: norm, target: dest, port: p, bursts: Math.max(1, Math.min(5, Number(bursts) || 3)) };
}

function scanLanNeighbors(iface = 'enp1s0') {
    return new Promise((resolve) => {
        execFile('ip', ['-4', 'neigh', 'show', 'dev', iface], { timeout: 3000 }, (err, stdout) => {
            if (err || !stdout) return resolve([]);
            const out = [];
            for (const line of stdout.trim().split('\n')) {
                const m = line.match(/^(\d{1,3}(?:\.\d{1,3}){3})\s+lladdr\s+([0-9a-f:]{17})\s+(\S+)/i);
                if (!m) continue;
                const state = m[3].toUpperCase();
                if (state === 'FAILED' || state === 'INCOMPLETE') continue;
                out.push({ ip: m[1], mac: m[2].toUpperCase(), state });
            }
            out.sort((a, b) => a.ip.localeCompare(b.ip, 'en', { numeric: true }));
            resolve(out);
        });
    });
}

module.exports = { normalizeMac, buildMagicPacket, sendWol, scanLanNeighbors };
