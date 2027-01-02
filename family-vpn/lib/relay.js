'use strict';
// Phase C: Self-hosted TCP/TLS WebSocket-to-UDP WireGuard fallback relay (DERP alternative).
// Runs directly on family-vpn's HTTP server (/vpn/relay -> proxied over TLS via Tailscale Funnel :10000).
// Pure Node.js RFC 6455 binary WebSocket implementation (zero npm dependencies).
// Security:
//   - Requires signed per-device token (?d=<devId>&t=<hmac>) checked via timingSafeEqual
//   - Verifies device & owner are currently active/allowed
//   - Forwards ONLY to 127.0.0.1:51820 (local lab-wireguard UDP), <= 1600 byte datagrams
//   - Per-device concurrency cap (2), global cap (30), idle timeout (5 min)

const crypto = require('crypto');
const dgram = require('dgram');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PACKET = 1600;
const MAX_PER_DEVICE = 2;
const MAX_TOTAL = 30;
const IDLE_MS = 5 * 60 * 1000;

function encodeFrame(opcode, payload) {
    const len = payload.length;
    let hdr;
    if (len < 126) {
        hdr = Buffer.alloc(2);
        hdr[0] = 0x80 | opcode;
        hdr[1] = len;
    } else if (len < 65536) {
        hdr = Buffer.alloc(4);
        hdr[0] = 0x80 | opcode;
        hdr[1] = 126;
        hdr.writeUInt16BE(len, 2);
    } else {
        hdr = Buffer.alloc(10);
        hdr[0] = 0x80 | opcode;
        hdr[1] = 127;
        hdr.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([hdr, payload]);
}

function rejectUpgrade(socket, code, msg) {
    try { socket.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch (_) {}
}

class WsUdpRelay {
    constructor({ basePath = '/vpn', wgHost = '127.0.0.1', wgPort = 51820, authorize, log }) {
        this.path = `${basePath}/relay`;
        this.wgHost = wgHost;
        this.wgPort = wgPort;
        this.authorize = authorize; // (devId, token) => { ok, reason }
        this.log = log || (() => {});
        this.sessions = new Set();
        this.byDevice = new Map();
        this.stats = { activeSessions: 0, totalSessions: 0, bytesIn: 0, bytesOut: 0, packetsIn: 0, packetsOut: 0 };
    }

    attach(server) {
        server.on('upgrade', (req, socket, head) => {
            const url = new URL(req.url, 'http://local');
            if (url.pathname !== this.path && url.pathname !== '/relay') {
                return rejectUpgrade(socket, 404, 'Not Found');
            }
            const key = req.headers['sec-websocket-key'];
            if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
                return rejectUpgrade(socket, 400, 'Bad Request');
            }
            const devId = url.searchParams.get('d') || '';
            const token = url.searchParams.get('t') || '';
            const auth = this.authorize(devId, token);
            if (!auth || !auth.ok) {
                return rejectUpgrade(socket, 403, 'Forbidden');
            }
            if (this.sessions.size >= MAX_TOTAL) {
                return rejectUpgrade(socket, 503, 'Relay Full');
            }
            const devCount = this.byDevice.get(devId) || 0;
            if (devCount >= MAX_PER_DEVICE) {
                return rejectUpgrade(socket, 429, 'Too Many Sessions');
            }

            const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
            socket.write(
                'HTTP/1.1 101 Switching Protocols\r\n' +
                'Upgrade: websocket\r\n' +
                'Connection: Upgrade\r\n' +
                `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
            );
            socket.setNoDelay(true);
            this.startSession(devId, token, socket, head);
        });
    }

    startSession(devId, token, socket, head) {
        const udp = dgram.createSocket('udp4');
        const sess = { devId, token, socket, udp, closed: false, close: null };
        this.sessions.add(sess);
        this.byDevice.set(devId, (this.byDevice.get(devId) || 0) + 1);
        this.stats.totalSessions += 1;
        this.stats.activeSessions = this.sessions.size;

        let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
        let idle = setTimeout(() => close(), IDLE_MS);
        const touch = () => { clearTimeout(idle); idle = setTimeout(() => close(), IDLE_MS); };

        const close = () => {
            if (sess.closed) return;
            sess.closed = true;
            clearTimeout(idle);
            this.sessions.delete(sess);
            const c = (this.byDevice.get(devId) || 1) - 1;
            if (c <= 0) this.byDevice.delete(devId); else this.byDevice.set(devId, c);
            this.stats.activeSessions = this.sessions.size;
            try { udp.close(); } catch (_) {}
            try { socket.destroy(); } catch (_) {}
        };
        sess.close = close;

        udp.on('message', (msg) => {
            if (sess.closed || msg.length > MAX_PACKET) return;
            // Backpressure guard: drop UDP datagrams if client TCP socket backs up (WireGuard handles loss gracefully)
            if (socket.writableLength > 256 * 1024) return;
            touch();
            this.stats.bytesOut += msg.length;
            this.stats.packetsOut += 1;
            try { socket.write(encodeFrame(0x2, msg)); } catch (_) { close(); }
        });
        udp.on('error', () => close());

        const parseFrames = () => {
            while (buf.length >= 2) {
                const b0 = buf[0];
                const b1 = buf[1];
                const opcode = b0 & 0x0f;
                const masked = (b1 & 0x80) !== 0;
                let len = b1 & 0x7f;
                let off = 2;
                if (len === 126) {
                    if (buf.length < 4) return;
                    len = buf.readUInt16BE(2);
                    off = 4;
                } else if (len === 127) {
                    return close(); // reject jumbo frames (>64KB)
                }
                if (len > MAX_PACKET + 64) return close();
                const need = off + (masked ? 4 : 0) + len;
                if (buf.length < need) return;
                let payload;
                if (masked) {
                    const mask = buf.subarray(off, off + 4);
                    payload = Buffer.allocUnsafe(len);
                    const dataOff = off + 4;
                    for (let i = 0; i < len; i++) payload[i] = buf[dataOff + i] ^ mask[i & 3];
                } else {
                    payload = buf.subarray(off, off + len);
                }
                buf = buf.subarray(need);
                touch();
                if (opcode === 0x8) return close();
                if (opcode === 0x9) { try { socket.write(encodeFrame(0xa, payload)); } catch (_) { close(); } continue; }
                if (opcode === 0x2 && payload.length > 0 && payload.length <= MAX_PACKET) {
                    this.stats.bytesIn += payload.length;
                    this.stats.packetsIn += 1;
                    udp.send(payload, this.wgPort, this.wgHost);
                }
            }
        };

        socket.on('data', (chunk) => {
            buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
            if (buf.length > 65536) return close();
            parseFrames();
        });
        socket.on('close', close);
        socket.on('error', close);
        if (buf.length) parseFrames();
    }

    disconnectDevice(devId) {
        let count = 0;
        for (const sess of [...this.sessions]) {
            if (sess.devId === devId && sess.close) { sess.close(); count += 1; }
        }
        return count;
    }

    pruneUnauthorized() {
        let count = 0;
        for (const sess of [...this.sessions]) {
            const auth = this.authorize(sess.devId, sess.token);
            if ((!auth || !auth.ok) && sess.close) { sess.close(); count += 1; }
        }
        return count;
    }

    status() {
        return { enabled: true, path: this.path, ...this.stats };
    }
}

// Generates a zero-dependency Python 3 client bridge (stdlib only: works on Windows/Mac/Linux).
function buildRelayClientPy({ wssUrl, deviceName, localPort = 51820 }) {
    return `#!/usr/bin/env python3
"""Family VPN TCP/TLS Relay Client (${deviceName})
Use when hotel/school/office Wi-Fi blocks WireGuard UDP 51820.
Zero dependencies — Python 3 stdlib only (Windows / macOS / Linux).

How to use:
  1. Run:  python3 fv-relay.py
  2. Import the matching *-tcp.conf into WireGuard (Endpoint = 127.0.0.1:${localPort})
  3. Toggle the WireGuard tunnel ON. Keep this window open while connected.
"""
import base64, os, select, socket, ssl, struct, sys, time, urllib.parse

WSS_URL = ${JSON.stringify(wssUrl)}
LOCAL_PORT = ${Number(localPort)}

def ws_connect(url):
    u = urllib.parse.urlparse(url)
    host = u.hostname
    port = u.port or (443 if u.scheme == 'wss' else 80)
    path = (u.path or '/') + (('?' + u.query) if u.query else '')
    raw = socket.create_connection((host, port), timeout=15)
    raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    if u.scheme == 'wss':
        ctx = ssl.create_default_context()
        sock = ctx.wrap_socket(raw, server_hostname=host)
    else:
        sock = raw
    key = base64.b64encode(os.urandom(16)).decode()
    host_hdr = f"{host}:{port}" if port not in (80, 443) else host
    req = (
        f"GET {path} HTTP/1.1\\r\\n"
        f"Host: {host_hdr}\\r\\n"
        f"Upgrade: websocket\\r\\n"
        f"Connection: Upgrade\\r\\n"
        f"Sec-WebSocket-Key: {key}\\r\\n"
        f"Sec-WebSocket-Version: 13\\r\\n\\r\\n"
    ).encode()
    sock.sendall(req)
    hdr = b""
    while b"\\r\\n\\r\\n" not in hdr:
        chunk = sock.recv(4096)
        if not chunk:
            raise RuntimeError("closed during handshake")
        hdr += chunk
    status_line = hdr.split(b"\\r\\n", 1)[0].decode(errors="replace")
    if " 101 " not in status_line:
        raise RuntimeError(f"handshake rejected: {status_line}")
    rest = hdr.split(b"\\r\\n\\r\\n", 1)[1]
    sock.settimeout(None)
    return sock, rest

def ws_send(sock, opcode, payload):
    mask = os.urandom(4)
    n = len(payload)
    if n < 126:
        hdr = bytes([0x80 | opcode, 0x80 | n])
    else:
        hdr = struct.pack("!BBH", 0x80 | opcode, 0x80 | 126, n)
    masked = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
    sock.sendall(hdr + mask + masked)

def run():
    udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    udp.bind(("127.0.0.1", LOCAL_PORT))
    print(f"[fv-relay] UDP listening on 127.0.0.1:{LOCAL_PORT} -> {WSS_URL.split('?')[0]}")
    peer = None
    while True:
        try:
            ws, buf = ws_connect(WSS_URL)
            print("[fv-relay] Connected over TLS! Start your WireGuard TCP tunnel now.")
            last_ping = time.time()
            while True:
                rlist, _, _ = select.select([udp, ws], [], [], 15.0)
                if udp in rlist:
                    data, addr = udp.recvfrom(2048)
                    peer = addr
                    ws_send(ws, 0x2, data)
                if ws in rlist:
                    chunk = ws.recv(65536)
                    if not chunk:
                        raise ConnectionError("relay closed")
                    buf += chunk
                    while len(buf) >= 2:
                        op = buf[0] & 0x0F
                        masked = (buf[1] & 0x80) != 0
                        n = buf[1] & 0x7F
                        off = 2
                        if n == 126:
                            if len(buf) < 4: break
                            n = struct.unpack("!H", buf[2:4])[0]
                            off = 4
                        elif n == 127:
                            raise RuntimeError("frame too large")
                        need = off + (4 if masked else 0) + n
                        if len(buf) < need: break
                        payload = buf[off + (4 if masked else 0):need]
                        buf = buf[need:]
                        if op == 0x8:
                            raise ConnectionError("server close")
                        elif op == 0x9:
                            ws_send(ws, 0xA, payload)
                        elif op == 0x2 and peer:
                            udp.sendto(payload, peer)
                if time.time() - last_ping > 25:
                    ws_send(ws, 0x9, b"hb")
                    last_ping = time.time()
        except KeyboardInterrupt:
            print("\\n[fv-relay] Stopped.")
            return
        except Exception as e:
            print(f"[fv-relay] Disconnected ({e}) — retrying in 3s...", file=sys.stderr)
            time.sleep(3)

if __name__ == "__main__":
    run()
`;
}

module.exports = { WsUdpRelay, buildRelayClientPy, encodeFrame };
