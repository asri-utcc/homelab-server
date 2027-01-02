'use strict';
// Multi-policy split-horizon DNS for VPN clients (Phase B + Phase E DoH/Cache):
//   - Port dnsPort     (5454) -> policy 'off'    (split DNS only, DoH + TTL cache)
//   - Port dnsPort + 1 (5455) -> policy 'ads'    (ad-block + trackers + malware)
//   - Port dnsPort + 2 (5456) -> policy 'family' (ads + adult/gambling + SafeSearch)
// Clients always query 10.10.10.1:53; lab-wireguard FV_DNAT routes each device IP to its policy port.

const dgram = require('dgram');
const net = require('net');
const https = require('https');

const TYPE_A = 1;
const CACHE_MAX = 4096;
const DEFAULT_DOH_UPSTREAMS = [
    { host: '1.1.1.1', port: 443, path: '/dns-query', servername: 'cloudflare-dns.com', label: 'Cloudflare DoH' },
    { host: '8.8.8.8', port: 443, path: '/dns-query', servername: 'dns.google', label: 'Google DoH' },
];

function parseQuestion(msg) {
    if (!Buffer.isBuffer(msg) || msg.length < 17) return null;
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

function skipDnsName(buf, start) {
    let off = start;
    let steps = 0;
    while (off < buf.length && steps++ < 128) {
        const len = buf[off];
        if (len === 0) return off + 1;
        if ((len & 0xc0) === 0xc0) {
            return off + 2 <= buf.length ? off + 2 : -1;
        }
        if ((len & 0xc0) !== 0) return -1;
        off += 1 + len;
    }
    return -1;
}

// Inspects a DNS wire-format reply to decide whether it is cacheable and compute its cache TTL.
function inspectReplyTtl(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return { cacheable: false, ttl: 0, rcode: -1 };
    const qr = (buf[2] & 0x80) !== 0;
    const tc = (buf[2] & 0x02) !== 0;
    const rcode = buf[3] & 0x0f;
    if (!qr || tc) return { cacheable: false, ttl: 0, rcode };
    // Never cache SERVFAIL (2), NOTIMP (4), REFUSED (5), etc. Cache NOERROR (0) and NXDOMAIN (3).
    if (rcode !== 0 && rcode !== 3) return { cacheable: false, ttl: 0, rcode };

    const qd = buf.readUInt16BE(4);
    const an = buf.readUInt16BE(6);
    const ns = buf.readUInt16BE(8);
    let off = 12;
    for (let i = 0; i < qd; i++) {
        off = skipDnsName(buf, off);
        if (off < 0 || off + 4 > buf.length) return { cacheable: false, ttl: 0, rcode };
        off += 4;
    }

    let minAnTtl = Infinity;
    for (let i = 0; i < an; i++) {
        off = skipDnsName(buf, off);
        if (off < 0 || off + 10 > buf.length) return { cacheable: false, ttl: 0, rcode };
        const ttl = buf.readUInt32BE(off + 4);
        const rdlen = buf.readUInt16BE(off + 8);
        off += 10 + rdlen;
        if (off > buf.length) return { cacheable: false, ttl: 0, rcode };
        if (ttl < minAnTtl) minAnTtl = ttl;
    }

    let minNsTtl = Infinity;
    for (let i = 0; i < ns; i++) {
        off = skipDnsName(buf, off);
        if (off < 0 || off + 10 > buf.length) break;
        const ttl = buf.readUInt32BE(off + 4);
        const rdlen = buf.readUInt16BE(off + 8);
        off += 10 + rdlen;
        if (off > buf.length) break;
        if (ttl < minNsTtl) minNsTtl = ttl;
    }

    if (an > 0 && Number.isFinite(minAnTtl)) {
        return { cacheable: true, ttl: Math.max(30, Math.min(3600, minAnTtl)), rcode };
    }
    // Negative caching (NXDOMAIN or empty NOERROR / NODATA)
    const neg = Number.isFinite(minNsTtl) ? Math.min(120, minNsTtl) : 60;
    return { cacheable: true, ttl: Math.max(15, neg), rcode };
}

// Clones cached DNS response, rewrites Transaction ID and decrements Answer/Authority TTLs by elapsedSec.
function cloneCachedReply(cachedBuf, queryMsg, elapsedSec) {
    const out = Buffer.from(cachedBuf);
    queryMsg.copy(out, 0, 0, 2);
    const dec = Math.max(0, Math.floor(elapsedSec || 0));
    if (dec <= 0) return out;
    const qd = out.readUInt16BE(4);
    const an = out.readUInt16BE(6);
    const ns = out.readUInt16BE(8);
    let off = 12;
    for (let i = 0; i < qd; i++) {
        off = skipDnsName(out, off);
        if (off < 0 || off + 4 > out.length) return out;
        off += 4;
    }
    for (let i = 0; i < an + ns; i++) {
        off = skipDnsName(out, off);
        if (off < 0 || off + 10 > out.length) return out;
        const curTtl = out.readUInt32BE(off + 4);
        const nextTtl = Math.max(1, curTtl - dec);
        out.writeUInt32BE(nextTtl, off + 4);
        const rdlen = out.readUInt16BE(off + 8);
        off += 10 + rdlen;
        if (off > out.length) return out;
    }
    return out;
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
    constructor({ bind, port, upstream, dohUpstreams, dohEnabled = true, cacheEnabled = true, cacheMax = CACHE_MAX, zone, overrides, filter, log }) {
        this.bind = bind;
        this.port = port;
        this.policyPorts = [
            { policy: 'off', port: port },
            { policy: 'ads', port: port + 1 },
            { policy: 'family', port: port + 2 },
        ];
        this.upstream = upstream;
        this.dohUpstreams = Array.isArray(dohUpstreams) && dohUpstreams.length ? dohUpstreams : DEFAULT_DOH_UPSTREAMS;
        this.dohEnabled = dohEnabled !== false;
        this.cacheEnabled = cacheEnabled !== false;
        this.cacheMax = Math.max(128, Number(cacheMax) || CACHE_MAX);
        this.zone = zone; // e.g. "fam" -> unknown *.fam names get NXDOMAIN instead of leaking upstream
        this.overrides = overrides; // () => Map(name -> ipv4)
        this.filter = filter || null;
        this.log = log || (() => {});
        this.stats = {
            local: 0,
            forwarded: 0,
            blocked: 0,
            safesearch: 0,
            failed: 0,
            cacheHits: 0,
            cacheMisses: 0,
            dohHits: 0,
            udpFallback: 0,
        };
        this.cache = new Map(); // key -> { buf, storedAt, expiresAt }
        this.inflight = new Map(); // key -> Promise<Buffer|null>
        this.dohAgent = new https.Agent({ keepAlive: true, maxSockets: 16, keepAliveMsecs: 30000 });
        this.sockets = [];
        this.readyListeners = new Set();
        this.listening = false;
    }

    cacheKey(policy, q) {
        return `${policy || 'off'}|${q.name}|${q.type}|${q.qclass}`;
    }

    cacheGet(key, msg) {
        if (!this.cacheEnabled) return null;
        const entry = this.cache.get(key);
        if (!entry) return null;
        const now = Date.now();
        if (entry.expiresAt <= now) {
            this.cache.delete(key);
            return null;
        }
        // Refresh LRU position
        this.cache.delete(key);
        this.cache.set(key, entry);
        this.stats.cacheHits += 1;
        return cloneCachedReply(entry.buf, msg, (now - entry.storedAt) / 1000);
    }

    cacheSet(key, reply) {
        if (!this.cacheEnabled || !reply) return;
        const info = inspectReplyTtl(reply);
        if (!info.cacheable || info.ttl <= 0) return;
        const now = Date.now();
        if (this.cache.has(key)) this.cache.delete(key);
        this.cache.set(key, {
            buf: Buffer.from(reply),
            storedAt: now,
            expiresAt: now + info.ttl * 1000,
        });
        while (this.cache.size > this.cacheMax) {
            const oldest = this.cache.keys().next().value;
            if (oldest !== undefined) this.cache.delete(oldest);
            else break;
        }
    }

    clearCache() {
        const cleared = this.cache.size;
        this.cache.clear();
        return cleared;
    }

    status() {
        const lookups = this.stats.cacheHits + this.stats.cacheMisses;
        const hitRate = lookups > 0 ? Math.round((this.stats.cacheHits / lookups) * 100) : 0;
        return {
            listening: !!this.listening,
            ...this.stats,
            dohEnabled: this.dohEnabled,
            dohUpstreams: this.dohUpstreams.map((u) => u.label || u.servername || u.host),
            cacheEnabled: this.cacheEnabled,
            cacheSize: this.cache.size,
            cacheMax: this.cacheMax,
            cacheHitRate: hitRate,
        };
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

    forwardDohOne(msg, ep) {
        return new Promise((resolve) => {
            const req = https.request({
                host: ep.host,
                port: ep.port || 443,
                path: ep.path || '/dns-query',
                method: 'POST',
                servername: ep.servername || ep.host,
                agent: this.dohAgent,
                timeout: 2500,
                headers: {
                    Host: ep.servername || ep.host,
                    'Content-Type': 'application/dns-message',
                    Accept: 'application/dns-message',
                    'Content-Length': msg.length,
                },
            }, (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    return resolve(null);
                }
                const chunks = [];
                let total = 0;
                res.on('data', (c) => {
                    total += c.length;
                    if (total > 65535) { req.destroy(); return; }
                    chunks.push(c);
                });
                res.on('end', () => {
                    const out = Buffer.concat(chunks);
                    if (out.length < 12) return resolve(null);
                    // Ensure TXID matches caller
                    msg.copy(out, 0, 0, 2);
                    resolve(out);
                });
            });
            req.on('timeout', () => { req.destroy(); resolve(null); });
            req.on('error', () => resolve(null));
            req.end(msg);
        });
    }

    async forwardDoh(msg) {
        for (const ep of this.dohUpstreams) {
            const reply = await this.forwardDohOne(msg, ep);
            if (reply) {
                this.stats.dohHits += 1;
                this.stats.forwarded += 1;
                return reply;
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

    async resolveQuery(msg, policy, transport = 'udp') {
        const local = this.localAnswer(msg, policy);
        if (local) return local;

        const q = parseQuestion(msg);
        const isStdQuery = q && (msg[2] & 0x78) === 0;
        const key = isStdQuery ? this.cacheKey(policy, q) : '';

        if (key) {
            const hit = this.cacheGet(key, msg);
            if (hit) return hit;
            this.stats.cacheMisses += 1;
            const pending = this.inflight.get(key);
            if (pending) {
                const shared = await pending;
                if (shared) return cloneCachedReply(shared, msg, 0);
            }
        }

        const work = (async () => {
            let reply = null;
            if (this.dohEnabled) {
                reply = await this.forwardDoh(msg);
                if (!reply) {
                    this.stats.udpFallback += 1;
                    reply = transport === 'tcp' ? await this.forwardTcp(msg) : await this.forwardUdp(msg);
                }
            } else {
                reply = transport === 'tcp' ? await this.forwardTcp(msg) : await this.forwardUdp(msg);
            }
            if (reply && key) this.cacheSet(key, reply);
            return reply;
        })();

        if (key) this.inflight.set(key, work);
        try {
            const reply = await work;
            return reply || this.servfail(msg);
        } finally {
            if (key && this.inflight.get(key) === work) this.inflight.delete(key);
        }
    }

    markReady(key) {
        this.readyListeners.add(key);
        const need = this.policyPorts.length * 2;
        if (!this.listening && this.readyListeners.size >= need) {
            this.listening = true;
            this.log(`split DNS listening on ${this.bind}:${this.port}-${this.port + 2} (off/ads/family udp+tcp, doh=${this.dohEnabled}, cache=${this.cacheEnabled})`);
        }
    }

    startPolicy({ policy, port }) {
        const udp = dgram.createSocket('udp4');
        udp.on('message', async (msg, rinfo) => {
            const reply = await this.resolveQuery(msg, policy, 'udp');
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
                        const reply = await this.resolveQuery(msg, policy, 'tcp');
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

module.exports = { SplitDns, parseQuestion, buildAnswer, inspectReplyTtl, cloneCachedReply };
