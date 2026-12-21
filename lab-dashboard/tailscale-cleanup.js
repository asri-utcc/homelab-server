'use strict';

function firstDnsLabel(dnsName) {
    const clean = String(dnsName || '').trim().replace(/\.$/, '');
    if (!clean) return '';
    return clean.split('.')[0] || '';
}

function baseName(peer) {
    if (!peer || typeof peer !== 'object') return '';
    const host = String(peer.HostName || '').trim();
    const raw = host || firstDnsLabel(peer.DNSName);
    return raw.toLowerCase().replace(/-\d+$/, '');
}

function parseLastSeenMs(lastSeen) {
    if (!lastSeen) return -Infinity;
    const s = String(lastSeen).trim();
    if (!s || s.startsWith('0001-01-01')) return -Infinity;
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? ms : -Infinity;
}

function normalizePeerItem(peer, fallbackId = '') {
    const dns = String(peer.DNSName || '').trim().replace(/\.$/, '');
    const id = peer.ID != null && String(peer.ID).trim() !== ''
        ? String(peer.ID).trim()
        : String(fallbackId || '').trim();
    const name = firstDnsLabel(peer.DNSName) || String(peer.HostName || '').trim();
    return {
        id,
        name,
        hostName: String(peer.HostName || '').trim(),
        dns,
        os: String(peer.OS || ''),
        online: Boolean(peer.Online),
        lastSeen: String(peer.LastSeen || ''),
        ips: Array.isArray(peer.TailscaleIPs) ? [...peer.TailscaleIPs] : [],
    };
}

function isInternalIngressPeer(peer) {
    if (peer.ShareeNode === true) return true;
    if (Array.isArray(peer.Tags) && peer.Tags.includes('tag:ingress')) return true;
    return false;
}

function findDuplicateDevices(statusJson) {
    if (!statusJson || typeof statusJson !== 'object') return [];
    const peerMap = statusJson.Peer;
    if (!peerMap || typeof peerMap !== 'object' || Array.isArray(peerMap)) return [];

    const self = statusJson.Self && typeof statusJson.Self === 'object' ? statusJson.Self : null;
    const selfId = self && self.ID != null ? String(self.ID).trim() : '';
    const selfPubKey = self && self.PublicKey ? String(self.PublicKey).trim() : '';

    const byBase = new Map();

    for (const [peerKey, peer] of Object.entries(peerMap)) {
        if (!peer || typeof peer !== 'object') continue;
        if (peer === self) continue;
        const peerId = peer.ID != null ? String(peer.ID).trim() : '';
        if (selfId && peerId && peerId === selfId) continue;
        if (selfPubKey && peer.PublicKey && String(peer.PublicKey).trim() === selfPubKey) continue;
        if (isInternalIngressPeer(peer)) continue;

        const base = baseName(peer);
        if (!base) continue;

        const item = normalizePeerItem(peer, peerKey);
        if (!item.id) continue;

        if (!byBase.has(base)) byBase.set(base, []);
        byBase.get(base).push(item);
    }

    const groups = [];
    for (const [base, items] of byBase.entries()) {
        if (items.length <= 1) continue;

        const sorted = [...items].sort((a, b) => {
            const oa = a.online ? 1 : 0;
            const ob = b.online ? 1 : 0;
            if (ob !== oa) return ob - oa;
            const ta = parseLastSeenMs(a.lastSeen);
            const tb = parseLastSeenMs(b.lastSeen);
            if (tb !== ta) return tb > ta ? 1 : -1;
            return a.id.localeCompare(b.id);
        });

        const keep = sorted[0];
        const candidates = sorted.slice(1).filter((item) => item.online !== true);
        groups.push({ base, keep, candidates });
    }

    groups.sort((a, b) => a.base.localeCompare(b.base));
    return groups;
}

function redactKey(text, apiKey) {
    let out = String(text || '');
    if (apiKey && typeof apiKey === 'string' && apiKey.length > 0) {
        out = out.split(apiKey).join('[REDACTED]');
    }
    return out;
}

async function deleteDevices(ids, { apiKey, fetchImpl = fetch } = {}) {
    const key = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!key) {
        throw new Error('Missing Tailscale API key');
    }
    if (typeof fetchImpl !== 'function') {
        throw new Error('fetch implementation is not available');
    }
    const list = Array.isArray(ids) ? ids : [];
    const results = [];

    for (const rawId of list) {
        const id = String(rawId ?? '').trim();
        if (!id) {
            results.push({ id: '', ok: false, status: 0, error: 'Invalid device id' });
            continue;
        }
        const url = `https://api.tailscale.com/api/v2/device/${encodeURIComponent(id)}`;
        try {
            const res = await fetchImpl(url, {
                method: 'DELETE',
                headers: {
                    Authorization: `Bearer ${key}`,
                },
                signal: AbortSignal.timeout(10000),
            });
            const status = typeof (res && res.status) === 'number'
                ? res.status
                : (res && res.ok ? 200 : 0);
            const isOk = res && typeof res.ok === 'boolean'
                ? res.ok
                : (status >= 200 && status < 300);

            if (isOk) {
                results.push({ id, ok: true, status, error: null });
            } else {
                let errDetail = `HTTP ${status}`;
                try {
                    if (res && typeof res.text === 'function') {
                        const rawText = await res.text();
                        if (rawText) {
                            try {
                                const parsed = JSON.parse(rawText);
                                if (parsed && parsed.message) errDetail = String(parsed.message);
                                else errDetail = rawText.slice(0, 200);
                            } catch (_) {
                                errDetail = rawText.slice(0, 200);
                            }
                        }
                    }
                } catch (_) {}
                results.push({
                    id,
                    ok: false,
                    status,
                    error: redactKey(errDetail, key),
                });
            }
        } catch (err) {
            results.push({
                id,
                ok: false,
                status: 0,
                error: redactKey((err && err.message) || 'Request failed', key),
            });
        }
    }

    return results;
}

// ── Credentials: a long-lived OAuth client (preferred; never expires) or a
// plain API access token (expires in <= 90 days). Returns a bearer token.
let oauthCache = { clientId: '', token: '', expiresAt: 0 };

async function getBearerToken({ apiKey, clientId, clientSecret, fetchImpl = fetch } = {}) {
    const id = String(clientId || '').trim();
    const secret = String(clientSecret || '').trim();
    if (id && secret) {
        if (oauthCache.clientId === id && oauthCache.token && Date.now() < oauthCache.expiresAt - 60000) {
            return oauthCache.token;
        }
        const res = await fetchImpl('https://api.tailscale.com/api/v2/oauth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }).toString(),
            signal: AbortSignal.timeout(10000),
        });
        const text = await res.text().catch(() => '');
        if (!res.ok) throw new Error(redactKey(`OAuth token HTTP ${res.status}: ${text.slice(0, 200)}`, secret));
        const data = JSON.parse(text);
        if (!data.access_token) throw new Error('OAuth token response has no access_token');
        oauthCache = {
            clientId: id,
            token: data.access_token,
            expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        };
        return oauthCache.token;
    }
    const key = String(apiKey || '').trim();
    return key || '';
}

async function renameDevice(id, name, { apiKey, fetchImpl = fetch } = {}) {
    const key = String(apiKey || '').trim();
    const cleanId = String(id || '').trim();
    const cleanName = String(name || '').trim().toLowerCase();
    if (!key) throw new Error('Missing Tailscale API key');
    if (!cleanId) throw new Error('Invalid device id');
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(cleanName)) throw new Error(`Invalid device name: ${cleanName}`);
    const res = await fetchImpl(`https://api.tailscale.com/api/v2/device/${encodeURIComponent(cleanId)}/name`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName }),
        signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        return { id: cleanId, name: cleanName, ok: false, status: res.status, error: redactKey(text.slice(0, 200) || `HTTP ${res.status}`, key) };
    }
    return { id: cleanId, name: cleanName, ok: true, status: res.status, error: null };
}

// Conservative plan for the unattended cleanup: only act on a group when the
// kept device is ONLINE (proof the reinstalled device re-registered), and only
// delete offline siblings that report the exact same HostName and OS. Then give
// the survivor back its original name (drop the "-1" suffix) when that name is
// free once the stale copies are gone.
function planAutoCleanup(groups, { minOfflineMs = 30 * 60 * 1000, now = Date.now() } = {}) {
    const plan = { delete: [], rename: [] };
    for (const g of Array.isArray(groups) ? groups : []) {
        const keep = g && g.keep;
        if (!keep || keep.online !== true) continue;
        const sameDevice = (c) => c.online !== true
            && c.hostName.toLowerCase() === keep.hostName.toLowerCase()
            && c.os === keep.os
            && now - parseLastSeenMs(c.lastSeen) >= minOfflineMs;
        const toDelete = (g.candidates || []).filter(sameDevice);
        const survivors = (g.candidates || []).filter((c) => !toDelete.includes(c));
        for (const c of toDelete) plan.delete.push({ id: c.id, name: c.name, base: g.base });

        const desired = keep.name.toLowerCase().replace(/-\d+$/, '');
        const taken = survivors.some((c) => c.name.toLowerCase() === desired);
        if (desired && desired !== keep.name.toLowerCase() && !taken) {
            plan.rename.push({ id: keep.id, from: keep.name, to: desired });
        }
    }
    return plan;
}

module.exports = {
    baseName,
    findDuplicateDevices,
    deleteDevices,
    getBearerToken,
    renameDevice,
    planAutoCleanup,
};
