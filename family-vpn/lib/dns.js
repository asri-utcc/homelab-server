'use strict';
// Minimal split-horizon DNS for VPN clients ("MagicDNS-lite").
// Clients use 10.10.10.1:53, which lab-wireguard DNATs to <dnsBind>:<dnsPort> here.
//   - names in `overrides()` (homelab.tail…ts.net, *.fam device names) are answered locally
//   - everything else is relayed verbatim to public resolvers (UDP, TCP on truncation/TCP queries)

const dgram = require('dgram');
const net = require('net');

const TYPE_A = 1;

function parseQuestion(msg) {
    if (msg.length < 17) return null;
    const qd = msg.readUInt16BE(4);
    if (qd !== 1) return null;
    const labels = [];
    let off = 12;
    while (off < msg.length) {
        const len = msg[off];
        if (len === 0) { off += 1; break; }
        if (len > 63 || off + 1 + len > msg.length) return null;
        labels.push(msg.toString('latin1', off + 1, off + 1 + len));
        off += 1 + len;
    }
    if (off + 4 > msg.length) return null;
    return {
        name: labels.join('.').toLowerCase(),
        type: msg.readUInt16BE(off),
        qclass: msg.readUInt16BE(off + 2),
        end: off + 4,
    };
}

function buildAnswer(query, q, ip, rcode = 0) {
    const question = query.subarray(12, q.end);
    const answers = [];
    if (ip && q.type === TYPE_A && rcode === 0) {
        const rr = Buffer.alloc(16);
        rr.writeUInt16BE(0xc00c, 0); // pointer to the question name
        rr.writeUInt16BE(TYPE_A, 2);
        rr.writeUInt16BE(1, 4);
        rr.writeUInt32BE(60, 6);
        rr.writeUInt16BE(4, 10);
        ip.split('.').forEach((o, i) => rr.writeUInt8(parseInt(o, 10), 12 + i));
        answers.push(rr);
    }
    const hdr = Buffer.alloc(12);
    query.copy(hdr, 0, 0, 2); // id
    const rd = query[2] & 0x01;
    hdr[2] = 0x80 | 0x04 | rd; // QR, AA, RD copied
    hdr[3] = 0x80 | (rcode & 0x0f); // RA + rcode
    hdr.writeUInt16BE(1, 4);
    hdr.writeUInt16BE(answers.length, 6);
    return Buffer.concat([hdr, question, ...answers]);
}

class SplitDns {
    constructor({ bind, port, upstream, zone, overrides, log }) {
        this.bind = bind;
        this.port = port;
        this.upstream = upstream;
        this.zone = zone; // e.g. "fam" -> unknown *.fam names get NXDOMAIN instead of leaking upstream
        this.overrides = overrides; // () => Map(name -> ipv4)
        this.log = log || (() => {});
        this.stats = { local: 0, forwarded: 0, failed: 0 };
    }

    localAnswer(msg) {
        const q = parseQuestion(msg);
        if (!q) return null;
        const map = this.overrides();
        if (map.has(q.name)) {
            this.stats.local += 1;
            return buildAnswer(msg, q, map.get(q.name)); // AAAA etc. -> empty NOERROR (no v6 leak)
        }
        if (this.zone && (q.name === this.zone || q.name.endsWith(`.${this.zone}`))) {
            this.stats.local += 1;
            return buildAnswer(msg, q, null, 3); // NXDOMAIN
        }
        return null;
    }

    forwardUdp(msg, idx = 0) {
        return new Promise((resolve) => {
            if (idx >= this.upstream.length) { this.stats.failed += 1; return resolve(null); }
            const sock = dgram.createSocket('udp4');
            const timer = setTimeout(() => { sock.close(); resolve(this.forwardUdp(msg, idx + 1)); }, 2500);
            sock.on('message', (reply) => { clearTimeout(timer); sock.close(); this.stats.forwarded += 1; resolve(reply); });
            sock.on('error', () => { clearTimeout(timer); sock.close(); resolve(this.forwardUdp(msg, idx + 1)); });
            sock.send(msg, 53, this.upstream[idx]);
        });
    }

    forwardTcp(msg) {
        return new Promise((resolve) => {
            const s = net.connect(53, this.upstream[0]);
            let buf = Buffer.alloc(0);
            const done = (v) => { s.destroy(); resolve(v); };
            s.setTimeout(4000, () => done(null));
            s.on('error', () => done(null));
            s.on('connect', () => {
                const len = Buffer.alloc(2);
                len.writeUInt16BE(msg.length);
                s.write(Buffer.concat([len, msg]));
            });
            s.on('data', (c) => {
                buf = Buffer.concat([buf, c]);
                if (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) done(buf.subarray(2, 2 + buf.readUInt16BE(0)));
            });
        });
    }

    start() {
        this.udp = dgram.createSocket('udp4');
        this.udp.on('message', async (msg, rinfo) => {
            const reply = this.localAnswer(msg) || await this.forwardUdp(msg);
            if (reply) this.udp.send(reply, rinfo.port, rinfo.address);
        });
        this.udp.on('error', (e) => this.retry(`udp ${e.message}`));
        this.udp.bind(this.port, this.bind);

        this.tcp = net.createServer((sock) => {
            let buf = Buffer.alloc(0);
            sock.setTimeout(8000, () => sock.destroy());
            sock.on('error', () => {});
            sock.on('data', async (c) => {
                buf = Buffer.concat([buf, c]);
                while (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
                    const msg = buf.subarray(2, 2 + buf.readUInt16BE(0));
                    buf = buf.subarray(2 + msg.length);
                    const reply = this.localAnswer(msg) || await this.forwardTcp(msg);
                    if (!reply) { sock.destroy(); return; }
                    const len = Buffer.alloc(2);
                    len.writeUInt16BE(reply.length);
                    sock.write(Buffer.concat([len, reply]));
                }
            });
        });
        this.tcp.on('error', (e) => this.retry(`tcp ${e.message}`));
        this.tcp.on('listening', () => { this.listening = true; this.log(`split DNS listening on ${this.bind}:${this.port} (udp+tcp)`); });
        this.tcp.listen(this.port, this.bind);
    }

    // The docker bridge IP can vanish while the lab network is recreated; keep retrying.
    retry(reason) {
        if (this.retrying) return;
        this.retrying = true;
        this.listening = false;
        this.log('dns error, retrying in 30s:', reason);
        this.stop();
        setTimeout(() => { this.retrying = false; this.start(); }, 30000);
    }

    stop() {
        try { this.udp.close(); } catch (_) { /* already closed */ }
        try { this.tcp.close(); } catch (_) { /* already closed */ }
    }
}

module.exports = { SplitDns, parseQuestion, buildAnswer };
