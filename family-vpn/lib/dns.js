'use strict';
// Multi-policy split-horizon DNS for VPN clients (Phase B):
//   - Port dnsPort     (5454) -> policy 'off'    (split DNS only, raw upstream)
//   - Port dnsPort + 1 (5455) -> policy 'ads'    (ad-block + trackers + malware)
//   - Port dnsPort + 2 (5456) -> policy 'family' (ads + adult/gambling + SafeSearch)
// Clients always query 10.10.10.1:53; lab-wireguard FV_DNAT routes each device IP to its policy port.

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

function buildAnswer(query, q, ip, rcode = 0, ttl = 60) {
    const question = query.subarray(12, q.end);
    const answers = [];
    if (ip && q.type === TYPE_A && rcode === 0) {
        const rr = Buffer.alloc(16);
        rr.writeUInt16BE(0xc00c, 0); // pointer to the question name
        rr.writeUInt16BE(TYPE_A, 2);
        rr.writeUInt16BE(1, 4);
        rr.writeUInt32BE(ttl, 6);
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
    constructor({ bind, port, upstream, zone, overrides, filter, log }) {
        this.bind = bind;
        this.port = port;
        this.policyPorts = [
            { policy: 'off', port: port },
            { policy: 'ads', port: port + 1 },
            { policy: 'family', port: port + 2 },
        ];
        this.upstream = upstream;
        this.zone = zone; // e.g. "fam" -> unknown *.fam names get NXDOMAIN instead of leaking upstream
        this.overrides = overrides; // () => Map(name -> ipv4)
        this.filter = filter || null;
        this.log = log || (() => {});
        this.stats = { local: 0, forwarded: 0, blocked: 0, safesearch: 0, failed: 0 };
        this.sockets = [];
        this.readyListeners = new Set();
        this.listening = false;
    }

    localAnswer(msg, policy = 'off') {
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
        if (this.filter && policy && policy !== 'off') {
            const verdict = this.filter.check(q.name, policy);
            if (verdict.action === 'block') {
                this.stats.blocked += 1;
                return buildAnswer(msg, q, q.type === TYPE_A ? '0.0.0.0' : null, 0, 60);
            }
            if (verdict.action === 'rewrite' && verdict.ip) {
                this.stats.safesearch += 1;
                return buildAnswer(msg, q, verdict.ip, 0, 300); // AAAA -> empty NOERROR so IPv6 cannot bypass SafeSearch
            }
        }
        return null;
    }

    forwardUdp(msg, idx = 0) {
        return new Promise((resolve) => {
            if (idx >= this.upstream.length) { this.stats.failed += 1; return resolve(null); }
            const sock = dgram.createSocket('udp4');
            const timer = setTimeout(() => { try { sock.close(); } catch (_) {} resolve(this.forwardUdp(msg, idx + 1)); }, 2500);
            sock.on('message', (reply) => { clearTimeout(timer); try { sock.close(); } catch (_) {} this.stats.forwarded += 1; resolve(reply); });
            sock.on('error', () => { clearTimeout(timer); try { sock.close(); } catch (_) {} resolve(this.forwardUdp(msg, idx + 1)); });
            sock.send(msg, 53, this.upstream[idx]);
        });
    }

    servfail(msg) {
        const q = parseQuestion(msg);
        return q ? buildAnswer(msg, q, null, 2, 0) : null;
    }

    forwardTcp(msg, idx = 0) {
        return new Promise((resolve) => {
            if (idx >= this.upstream.length) { this.stats.failed += 1; return resolve(null); }
            const s = net.connect(53, this.upstream[idx]);
            let buf = Buffer.alloc(0);
            let settled = false;
            const done = (v) => {
                if (settled) return;
                settled = true;
                s.destroy();
                if (v) return resolve(v);
                resolve(this.forwardTcp(msg, idx + 1));
            };
            s.setTimeout(3500, () => done(null));
            s.on('error', () => done(null));
            s.on('connect', () => {
                const len = Buffer.alloc(2);
                len.writeUInt16BE(msg.length);
                s.write(Buffer.concat([len, msg]));
            });
            s.on('data', (c) => {
                buf = Buffer.concat([buf, c]);
                if (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
                    this.stats.forwarded += 1;
                    done(buf.subarray(2, 2 + buf.readUInt16BE(0)));
                }
            });
        });
    }

    markReady(key) {
        this.readyListeners.add(key);
        const need = this.policyPorts.length * 2;
        if (!this.listening && this.readyListeners.size >= need) {
            this.listening = true;
            this.log(`split DNS listening on ${this.bind}:${this.port}-${this.port + 2} (off/ads/family udp+tcp)`);
        }
    }

    startPolicy({ policy, port }) {
        const udp = dgram.createSocket('udp4');
        udp.on('message', async (msg, rinfo) => {
            const reply = this.localAnswer(msg, policy) || await this.forwardUdp(msg) || this.servfail(msg);
            if (reply) udp.send(reply, rinfo.port, rinfo.address);
        });
        udp.on('error', (e) => this.retry(`udp:${port} ${e.message}`));
        udp.on('listening', () => this.markReady(`udp:${port}`));
        udp.bind(port, this.bind);

        const tcp = net.createServer((sock) => {
            let buf = Buffer.alloc(0);
            let chain = Promise.resolve();
            sock.setTimeout(8000, () => sock.destroy());
            sock.on('error', () => {});
            sock.on('data', (c) => {
                buf = Buffer.concat([buf, c]);
                if (buf.length > 65536) { sock.destroy(); return; }
                while (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
                    const msg = Buffer.from(buf.subarray(2, 2 + buf.readUInt16BE(0)));
                    buf = buf.subarray(2 + msg.length);
                    chain = chain.then(async () => {
                        if (sock.destroyed) return;
                        const reply = this.localAnswer(msg, policy) || await this.forwardTcp(msg) || this.servfail(msg);
                        if (!reply || sock.destroyed) { sock.destroy(); return; }
                        const len = Buffer.alloc(2);
                        len.writeUInt16BE(reply.length);
                        sock.write(Buffer.concat([len, reply]));
                    }).catch(() => { try { sock.destroy(); } catch (_) {} });
                }
            });
        });
        tcp.on('error', (e) => this.retry(`tcp:${port} ${e.message}`));
        tcp.on('listening', () => this.markReady(`tcp:${port}`));
        tcp.listen(port, this.bind);
        this.sockets.push(udp, tcp);
    }

    start() {
        this.stop();
        for (const entry of this.policyPorts) this.startPolicy(entry);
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
        this.listening = false;
        this.readyListeners.clear();
        for (const s of this.sockets) {
            try { s.close(); } catch (_) { /* already closed */ }
        }
        this.sockets = [];
    }
}

module.exports = { SplitDns, parseQuestion, buildAnswer };
