'use strict';
// Thin client for the wg-easy v14 HTTP API + `docker exec` helpers for lab-wireguard.
// wg-easy stays the WireGuard engine (keys, wg0.conf, syncconf); family-vpn only drives it.

const http = require('http');
const fs = require('fs');
const { execFile, spawn } = require('child_process');

const CONTAINER = 'lab-wireguard';

function readEnvFile(file) {
    const out = {};
    try {
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
            const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
            if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
        }
    } catch (_) { /* missing env file */ }
    return out;
}

class WgEasy {
    constructor({ envFile, apiPort = 51821 }) {
        this.envFile = envFile;
        this.apiPort = apiPort;
    }

    get password() { return readEnvFile(this.envFile).DASH_AUTH_PASS || ''; }

    request(method, apiPath, body = null) {
        return new Promise((resolve, reject) => {
            const payload = body ? JSON.stringify(body) : null;
            const headers = { Authorization: this.password };
            if (payload) {
                headers['Content-Type'] = 'application/json';
                headers['Content-Length'] = Buffer.byteLength(payload);
            }
            const req = http.request({ host: '127.0.0.1', port: this.apiPort, path: apiPath, method, headers, timeout: 10000 }, (res) => {
                let data = '';
                res.on('data', (c) => { data += c; });
                res.on('end', () => {
                    if (res.statusCode >= 400) return reject(new Error(`wg-easy ${method} ${apiPath} -> ${res.statusCode} ${data.slice(0, 200)}`));
                    resolve(data);
                });
            });
            req.on('timeout', () => req.destroy(new Error('wg-easy request timed out')));
            req.on('error', reject);
            if (payload) req.write(payload);
            req.end();
        });
    }

    async listClients() { return JSON.parse(await this.request('GET', '/api/wireguard/client')); }

    async createClient(name) {
        await this.request('POST', '/api/wireguard/client', { name });
        const created = (await this.listClients()).find((c) => c.name === name);
        if (!created) throw new Error('wg-easy created the client but it was not found by name');
        return created;
    }

    setAddress(id, address) { return this.request('PUT', `/api/wireguard/client/${encodeURIComponent(id)}/address`, { address }); }
    enable(id) { return this.request('POST', `/api/wireguard/client/${encodeURIComponent(id)}/enable`); }
    disable(id) { return this.request('POST', `/api/wireguard/client/${encodeURIComponent(id)}/disable`); }
    remove(id) { return this.request('DELETE', `/api/wireguard/client/${encodeURIComponent(id)}`); }
    rawConfig(id) { return this.request('GET', `/api/wireguard/client/${encodeURIComponent(id)}/configuration`); }

    // Per-peer live stats keyed by public key, from `wg show all dump`.
    dump() {
        return new Promise((resolve) => {
            execFile('docker', ['exec', CONTAINER, 'wg', 'show', 'all', 'dump'], { timeout: 8000 }, (err, stdout) => {
                const stats = {};
                if (err) return resolve(stats);
                const now = Math.floor(Date.now() / 1000);
                for (const line of stdout.trim().split('\n')) {
                    const p = line.split('\t');
                    if (p.length < 9) continue; // interface line has fewer fields
                    const hs = parseInt(p[5], 10) || 0;
                    stats[p[1]] = {
                        endpoint: p[3] === '(none)' ? '' : p[3],
                        latestHandshake: hs * 1000,
                        online: hs > 0 && now - hs <= 180,
                        rx: parseInt(p[6], 10) || 0,
                        tx: parseInt(p[7], 10) || 0,
                    };
                }
                resolve(stats);
            });
        });
    }

    // Runs a shell script inside the container via stdin (keeps rules out of argv/ps).
    execScript(script) {
        return new Promise((resolve) => {
            const child = spawn('docker', ['exec', '-i', CONTAINER, 'sh', '-s'], { stdio: ['pipe', 'pipe', 'pipe'] });
            let out = '';
            let err = '';
            const timer = setTimeout(() => child.kill('SIGKILL'), 15000);
            child.stdout.on('data', (c) => { out += c; });
            child.stderr.on('data', (c) => { err += c; });
            child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: e.message }); });
            child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
            child.stdin.end(script);
        });
    }

    // Resolves a sibling Docker container hostname on lab_lab network (e.g. lab-emqx -> 172.19.0.6).
    resolveContainerIp(hostname) {
        return new Promise((resolve) => {
            execFile('docker', ['exec', CONTAINER, 'getent', 'hosts', hostname], { timeout: 4000 }, (err, stdout) => {
                if (err || !stdout) return resolve('');
                const ip = stdout.trim().split(/\s+/)[0] || '';
                resolve(/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) ? ip : '');
            });
        });
    }
}

// Parses wg-easy raw configuration into key-value sections.
function parseRawConfig(raw) {
    const out = { interface: {}, peer: {} };
    let sec = null;
    for (const line of String(raw || '').split('\n')) {
        const t = line.trim();
        if (!t || t.startsWith('#')) continue;
        if (t === '[Interface]') { sec = 'interface'; continue; }
        if (t === '[Peer]') { sec = 'peer'; continue; }
        const eq = t.indexOf('=');
        if (sec && eq > 0) out[sec][t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
    return out;
}

// Rewrites wg-easy's client config for a given tunnel variant.
//   apps     -> homelab VIP (10.10.10.1/32) + any extraAllowedIps (P2P targets or LAN for full profile)
//   internet -> everything goes through home (full tunnel / exit node)
//   endpointOverride -> optional '127.0.0.1:51820' for TCP/TLS fallback relay
function buildClientConfig(raw, { variant, vip, dns, endpointOverride = '', extraAllowedIps = [] }) {
    const splitList = [...new Set([`${vip}/32`, ...(Array.isArray(extraAllowedIps) ? extraAllowedIps : []).filter(Boolean)])];
    const allowed = variant === 'internet' ? '0.0.0.0/0, ::/0' : splitList.join(', ');
    const out = [];
    for (const line of raw.trim().split('\n')) {
        if (/^DNS\s*=/.test(line)) continue;
        if (/^Address\s*=/.test(line)) {
            out.push(line.replace(/\/\d+\s*$/, '/32'), `DNS = ${dns.join(', ')}`);
        } else if (/^AllowedIPs\s*=/.test(line)) {
            out.push(`AllowedIPs = ${allowed}`);
        } else if (endpointOverride && /^Endpoint\s*=/.test(line)) {
            out.push(`Endpoint = ${endpointOverride}`);
        } else {
            out.push(line);
        }
    }
    return out.join('\n') + '\n';
}

// Phase D: generates ready-to-flash Arduino / ESP-IDF WireGuard C header (wg_config.h).
function buildEsp32Header(raw, { device, vip, wgHost, mqttPort = 1883 }) {
    const p = parseRawConfig(raw);
    const localIp = (p.interface.Address || device.address || '').split('/')[0].trim();
    const ep = (p.peer.Endpoint || `${wgHost}:51820`).trim();
    const [epHost, epPortStr] = ep.split(':');
    const epPort = Number(epPortStr) || 51820;
    const ipParts = localIp.split('.').map((n) => Number(n) || 0);
    const safeName = String(device.name || device.id).replace(/[^a-zA-Z0-9 _.-]/g, '_');
    return `// Auto-generated by Homelab Family VPN for "${safeName}" (${device.id})
// Compatible with WireGuard-ESP32-Arduino (ciniml/WireGuard-ESP32-Arduino) & ESP-IDF esp_wireguard.
// KEEP SECRET: contains the device's WireGuard PrivateKey!
#pragma once

#define WG_DEVICE_NAME       "${safeName}"
#define WG_LOCAL_IP_STR      "${localIp}"
#define WG_LOCAL_IP_BYTES    ${ipParts[0] || 10}, ${ipParts[1] || 10}, ${ipParts[2] || 10}, ${ipParts[3] || 129}
#define WG_PRIVATE_KEY       "${p.interface.PrivateKey || ''}"

#define WG_PEER_PUBLIC_KEY   "${p.peer.PublicKey || ''}"
#define WG_PRESHARED_KEY     "${p.peer.PresharedKey || ''}"
#define WG_ENDPOINT_ADDRESS  "${epHost || wgHost}"
#define WG_ENDPOINT_PORT     ${epPort}

// Homelab MQTT broker reachable over WireGuard VIP (profile: iot allows TCP 1883/8883 only)
#define WG_MQTT_HOST         "${vip}"
#define WG_MQTT_PORT         ${mqttPort}
#define WG_MQTT_TLS_PORT     8883

/* Example (Arduino / WireGuard-ESP32):
   #include <WireGuard-ESP32.h>
   #include "wg_config.h"
   static WireGuard wg;
   IPAddress local_ip(WG_LOCAL_IP_BYTES);
   // After WiFi connected & configTime(7 * 3600, 0, "pool.ntp.org"):
   wg.begin(local_ip, WG_PRIVATE_KEY, WG_ENDPOINT_ADDRESS, WG_PEER_PUBLIC_KEY, WG_ENDPOINT_PORT);
*/
`;
}

module.exports = { WgEasy, parseRawConfig, buildClientConfig, buildEsp32Header, readEnvFile };
