'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { baseName, findDuplicateDevices, deleteDevices } = require('../tailscale-cleanup');

test('baseName normalizes HostName or DNSName first label and strips trailing -N suffix', () => {
    assert.equal(
        baseName({ HostName: 'Homelab-Android-1', DNSName: 'homelab-android-1.tail285279.ts.net.' }),
        'homelab-android'
    );
    assert.equal(
        baseName({ HostName: '', DNSName: 'MacBook-Air-23.tail285279.ts.net.' }),
        'macbook-air'
    );
    assert.equal(
        baseName({ HostName: 'homelab-android', DNSName: 'homelab-android.tail285279.ts.net.' }),
        'homelab-android'
    );
});

test('(1) homelab-android (offline, old LastSeen) vs homelab-android-1 (online) keeps -1 and marks original as candidate', () => {
    const statusJson = {
        Self: {
            ID: 'self-homelab',
            HostName: 'homelab',
            DNSName: 'homelab.tail285279.ts.net.',
            Online: true,
        },
        Peer: {
            'nodekey:old': {
                ID: 'id-android-old',
                HostName: 'homelab-android',
                DNSName: 'homelab-android.tail285279.ts.net.',
                OS: 'android',
                Online: false,
                LastSeen: '2026-12-10T08:00:00Z',
                TailscaleIPs: ['100.90.0.1'],
            },
            'nodekey:new': {
                ID: 'id-android-1',
                HostName: 'homelab-android-1',
                DNSName: 'homelab-android-1.tail285279.ts.net.',
                OS: 'android',
                Online: true,
                LastSeen: '0001-01-01T00:00:00Z',
                TailscaleIPs: ['100.90.0.2'],
            },
        },
    };

    const groups = findDuplicateDevices(statusJson);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].base, 'homelab-android');
    assert.equal(groups[0].keep.id, 'id-android-1');
    assert.equal(groups[0].keep.name, 'homelab-android-1');
    assert.equal(groups[0].keep.online, true);
    assert.deepEqual(groups[0].keep.ips, ['100.90.0.2']);
    assert.equal(groups[0].candidates.length, 1);
    assert.equal(groups[0].candidates[0].id, 'id-android-old');
    assert.equal(groups[0].candidates[0].name, 'homelab-android');
    assert.equal(groups[0].candidates[0].online, false);
});

test('when all duplicate peers are offline, keeps the peer with the latest LastSeen', () => {
    const statusJson = {
        Peer: {
            p1: {
                ID: 'mac-0',
                HostName: 'MacBook Air',
                DNSName: 'macbook-air.tail285279.ts.net.',
                OS: 'macOS',
                Online: false,
                LastSeen: '2026-05-03T02:54:48Z',
                TailscaleIPs: ['100.88.0.1'],
            },
            p2: {
                ID: 'mac-2',
                HostName: 'MacBook Air',
                DNSName: 'macbook-air-2.tail285279.ts.net.',
                OS: 'macOS',
                Online: false,
                LastSeen: '2026-12-19T18:13:30Z',
                TailscaleIPs: ['100.88.0.3'],
            },
            p3: {
                ID: 'mac-1',
                HostName: 'MacBook Air',
                DNSName: 'macbook-air-1.tail285279.ts.net.',
                OS: 'macOS',
                Online: false,
                LastSeen: '2026-11-21T16:30:42Z',
                TailscaleIPs: ['100.88.0.2'],
            },
        },
    };

    const groups = findDuplicateDevices(statusJson);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].keep.id, 'mac-2');
    assert.deepEqual(
        groups[0].candidates.map((c) => c.id),
        ['mac-1', 'mac-0']
    );
});

test('(2) Self named homelab is never included in results under any circumstance', () => {
    // Case A: Self is homelab and there is one offline peer homelab-1 -> Self excluded, so only 1 peer (no duplicate group)
    const singlePeerStatus = {
        Self: {
            ID: 'self-id',
            PublicKey: 'nodekey:self',
            HostName: 'homelab',
            DNSName: 'homelab.tail285279.ts.net.',
            OS: 'linux',
            Online: true,
            LastSeen: '2026-12-21T00:00:00Z',
        },
        Peer: {
            'nodekey:peer1': {
                ID: 'peer-homelab-1',
                HostName: 'homelab-1',
                DNSName: 'homelab-1.tail285279.ts.net.',
                OS: 'linux',
                Online: false,
                LastSeen: '2026-12-01T00:00:00Z',
            },
            // Even if Self somehow appeared inside Peer map with same ID
            'nodekey:self': {
                ID: 'self-id',
                PublicKey: 'nodekey:self',
                HostName: 'homelab',
                DNSName: 'homelab.tail285279.ts.net.',
                OS: 'linux',
                Online: false,
                LastSeen: '2025-01-01T00:00:00Z',
            },
        },
    };
    assert.deepEqual(findDuplicateDevices(singlePeerStatus), []);

    // Case B: Self is homelab and there are two peers homelab-1 & homelab-2 -> Self still never appears in keep or candidates
    const multiPeerStatus = {
        Self: {
            ID: 'self-id',
            HostName: 'homelab',
            DNSName: 'homelab.tail285279.ts.net.',
            Online: false,
            LastSeen: '2020-01-01T00:00:00Z',
        },
        Peer: {
            p1: {
                ID: 'peer-homelab-1',
                HostName: 'homelab-1',
                DNSName: 'homelab-1.tail285279.ts.net.',
                Online: false,
                LastSeen: '2026-12-01T00:00:00Z',
            },
            p2: {
                ID: 'peer-homelab-2',
                HostName: 'homelab-2',
                DNSName: 'homelab-2.tail285279.ts.net.',
                Online: true,
                LastSeen: '2026-12-20T00:00:00Z',
            },
        },
    };
    const groups = findDuplicateDevices(multiPeerStatus);
    assert.equal(groups.length, 1);
    const allIds = [groups[0].keep.id, ...groups[0].candidates.map((c) => c.id)];
    assert.ok(!allIds.includes('self-id'));
    assert.equal(groups[0].keep.id, 'peer-homelab-2');
    assert.deepEqual(groups[0].candidates.map((c) => c.id), ['peer-homelab-1']);
});

test('(3) online devices are never candidates even if their LastSeen is older', () => {
    const statusJson = {
        Peer: {
            p1: {
                ID: 'online-older',
                HostName: 'workstation',
                DNSName: 'workstation.tail285279.ts.net.',
                Online: true,
                LastSeen: '2026-01-01T00:00:00Z',
            },
            p2: {
                ID: 'online-newer',
                HostName: 'workstation-1',
                DNSName: 'workstation-1.tail285279.ts.net.',
                Online: true,
                LastSeen: '2026-12-21T00:00:00Z',
            },
            p3: {
                ID: 'offline-newest',
                HostName: 'workstation-2',
                DNSName: 'workstation-2.tail285279.ts.net.',
                Online: false,
                LastSeen: '2026-12-22T00:00:00Z',
            },
        },
    };

    const groups = findDuplicateDevices(statusJson);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].keep.id, 'online-newer');
    const candidateIds = groups[0].candidates.map((c) => c.id);
    assert.ok(!candidateIds.includes('online-older'));
    assert.ok(!candidateIds.includes('online-newer'));
    assert.deepEqual(candidateIds, ['offline-newest']);
});

test('(4) deleteDevices calls fake fetch with DELETE, encoded URL, Bearer header, timeout signal, and never leaks apiKey', async () => {
    const calls = [];
    const secretKey = 'tskey-api-SUPERSECRET-12345';

    const fakeFetch = async (url, opts) => {
        calls.push({ url, opts });
        if (url.endsWith('bad%2Fid')) {
            return {
                ok: false,
                status: 403,
                text: async () => JSON.stringify({ message: `invalid token ${secretKey}` }),
            };
        }
        return {
            ok: true,
            status: 200,
            text: async () => '',
        };
    };

    const results = await deleteDevices(['node-123', 'bad/id'], {
        apiKey: secretKey,
        fetchImpl: fakeFetch,
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://api.tailscale.com/api/v2/device/node-123');
    assert.equal(calls[0].opts.method, 'DELETE');
    assert.deepEqual(calls[0].opts.headers, { Authorization: `Bearer ${secretKey}` });
    assert.ok(calls[0].opts.signal instanceof AbortSignal);

    assert.equal(calls[1].url, 'https://api.tailscale.com/api/v2/device/bad%2Fid');
    assert.equal(calls[1].opts.method, 'DELETE');

    assert.equal(results.length, 2);
    assert.deepEqual(results[0], { id: 'node-123', ok: true, status: 200, error: null });
    assert.equal(results[1].id, 'bad/id');
    assert.equal(results[1].ok, false);
    assert.equal(results[1].status, 403);
    assert.ok(!JSON.stringify(results).includes(secretKey), 'apiKey must never appear in results');
});

test('(5) unique device names are not grouped', () => {
    const statusJson = {
        Self: {
            ID: 'self-1',
            HostName: 'homelab',
            DNSName: 'homelab.tail285279.ts.net.',
            Online: true,
        },
        Peer: {
            a: {
                ID: 'id-a',
                HostName: 'servergigi',
                DNSName: 'servergigi.tail285279.ts.net.',
                Online: true,
            },
            b: {
                ID: 'id-b',
                HostName: 'asridaytrade',
                DNSName: 'asridaytrade.tail285279.ts.net.',
                Online: true,
            },
            c: {
                ID: 'id-c',
                HostName: 'poco-f6-pro',
                DNSName: 'poco-f6-pro.tail285279.ts.net.',
                Online: false,
                LastSeen: '2026-12-21T14:40:00Z',
            },
        },
    };

    assert.deepEqual(findDuplicateDevices(statusJson), []);
});

const { planAutoCleanup, getBearerToken, renameDevice } = require('../tailscale-cleanup');

const NOW = Date.parse('2026-12-22T12:00:00Z');
const item = (o) => ({ id: 'x', name: 'n', hostName: 'h', dns: '', os: 'android', online: false, lastSeen: '2026-12-20T00:00:00Z', ips: [], ...o });

test('planAutoCleanup deletes stale same-host copies and reclaims the original name', () => {
    const groups = [{
        base: 'homelab-23113rkc6g',
        keep: item({ id: 'new', name: 'homelab-23113rkc6g-1', hostName: 'homelab-23113rkc6g', online: true }),
        candidates: [item({ id: 'old', name: 'homelab-23113rkc6g', hostName: 'homelab-23113rkc6g' })],
    }];
    const plan = planAutoCleanup(groups, { now: NOW });
    assert.deepEqual(plan.delete.map((d) => d.id), ['old']);
    assert.deepEqual(plan.rename, [{ id: 'new', from: 'homelab-23113rkc6g-1', to: 'homelab-23113rkc6g' }]);
});

test('planAutoCleanup does nothing while the kept device is offline (e.g. all MacBook copies offline)', () => {
    const groups = [{
        base: 'mac',
        keep: item({ id: 'k', name: 'mac-3', hostName: 'Mac', os: 'macOS' }),
        candidates: [item({ id: 'c', name: 'mac', hostName: 'Mac', os: 'macOS' })],
    }];
    assert.deepEqual(planAutoCleanup(groups, { now: NOW }), { delete: [], rename: [] });
});

test('planAutoCleanup skips different HostName/OS, recently-seen copies, and keeps name when still taken', () => {
    const groups = [{
        base: 'node',
        keep: item({ id: 'k', name: 'node-1', hostName: 'node', online: true }),
        candidates: [
            item({ id: 'otheros', name: 'node', hostName: 'node', os: 'windows' }),
            item({ id: 'fresh', name: 'node-2', hostName: 'node', lastSeen: '2026-12-22T11:50:00Z' }),
            item({ id: 'otherhost', name: 'node-3', hostName: 'node-3' }),
        ],
    }];
    const plan = planAutoCleanup(groups, { now: NOW });
    assert.deepEqual(plan.delete, []);
    assert.deepEqual(plan.rename, []);
});

test('getBearerToken prefers OAuth client and caches the token; falls back to API key', async () => {
    let calls = 0;
    const fetchImpl = async (url, opts) => {
        calls++;
        assert.match(url, /oauth\/token$/);
        assert.match(opts.body, /client_id=cid/);
        return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 'tok', expires_in: 3600 }) };
    };
    assert.equal(await getBearerToken({ clientId: 'cid', clientSecret: 'sec', fetchImpl }), 'tok');
    assert.equal(await getBearerToken({ clientId: 'cid', clientSecret: 'sec', fetchImpl }), 'tok');
    assert.equal(calls, 1);
    assert.equal(await getBearerToken({ apiKey: ' k ' }), 'k');
    assert.equal(await getBearerToken({}), '');
});

test('getBearerToken redacts the client secret from errors', async () => {
    const fetchImpl = async () => ({ ok: false, status: 401, text: async () => 'bad secret s3cr3t' });
    await assert.rejects(getBearerToken({ clientId: 'other', clientSecret: 's3cr3t', fetchImpl }), (e) => !e.message.includes('s3cr3t'));
});

test('renameDevice validates name and posts to /name', async () => {
    let seen;
    const fetchImpl = async (url, opts) => { seen = { url, opts }; return { ok: true, status: 200 }; };
    const r = await renameDevice('nABC', 'Homelab-X', { apiKey: 'k', fetchImpl });
    assert.equal(r.ok, true);
    assert.match(seen.url, /device\/nABC\/name$/);
    assert.equal(JSON.parse(seen.opts.body).name, 'homelab-x');
    await assert.rejects(renameDevice('nABC', '../bad', { apiKey: 'k', fetchImpl }));
});
