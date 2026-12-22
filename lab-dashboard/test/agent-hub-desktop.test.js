'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

function readJsonBody(req, maxBytes = 64 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        req.on('data', (chunk) => {
            total += chunk.length;
            if (total > maxBytes) {
                if (typeof req.pause === 'function') req.pause();
                reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            if (!raw.trim()) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch (_) {
                reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
            }
        });
        req.on('error', reject);
    });
}

function sendJson(res, statusCode, obj) {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(payload.length),
    });
    res.end(payload);
}

function httpRequest(baseUrl, method, urlPath, { headers = {}, body = null } = {}) {
    return new Promise((resolve, reject) => {
        const target = new URL(urlPath, baseUrl);
        const reqHeaders = { ...headers };
        let bodyBuf = null;
        if (body !== null && body !== undefined) {
            bodyBuf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
            if (!Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
                reqHeaders['Content-Length'] = String(bodyBuf.length);
            }
        }
        const req = http.request(target, { method, headers: reqHeaders }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const buf = Buffer.concat(chunks);
                let json = null;
                try {
                    json = JSON.parse(buf.toString('utf8'));
                } catch (_) {}
                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    body: buf,
                    json,
                });
            });
            res.on('error', reject);
        });
        req.on('error', reject);
        if (bodyBuf) req.write(bodyBuf);
        req.end();
    });
}

function createIsolatedHub() {
    const mgrPath = require.resolve('../agent-hub-manager');
    delete require.cache[mgrPath];
    const mgr = require('../agent-hub-manager');
    const server = http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url || '/', 'http://127.0.0.1');
            const handled = await mgr.handleApi(req, res, url, {
                sendJson,
                readJsonBody,
                clientIp: () => '127.0.0.1',
            });
            if (!handled && !res.writableEnded) {
                sendJson(res, 404, { ok: false, error: 'Not found' });
            }
        } catch (err) {
            if (!res.writableEnded) {
                sendJson(res, 500, { ok: false, error: err.message });
            }
        }
    });
    return { mgr, server };
}

async function startServer(server) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    return `http://127.0.0.1:${addr.port}`;
}

async function stopServer(server) {
    if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
    }
    await new Promise((resolve) => server.close(resolve));
}

test('Homelab for Windows v1.4.0 desktop backend endpoints', async (t) => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'agent-hub-desktop-test-'));
    const prevRoot = process.env.AGENT_HUB_ROOT;
    const prevSkip = process.env.AGENT_HUB_SKIP_SIDE_EFFECTS;

    process.env.AGENT_HUB_ROOT = tmpRoot;
    process.env.AGENT_HUB_SKIP_SIDE_EFFECTS = '1';

    let { mgr, server } = createIsolatedHub();
    let baseUrl = await startServer(server);

    t.after(async () => {
        if (server) {
            await stopServer(server).catch(() => {});
        }
        if (prevRoot === undefined) delete process.env.AGENT_HUB_ROOT;
        else process.env.AGENT_HUB_ROOT = prevRoot;
        if (prevSkip === undefined) delete process.env.AGENT_HUB_SKIP_SIDE_EFFECTS;
        else process.env.AGENT_HUB_SKIP_SIDE_EFFECTS = prevSkip;
        await fsp.rm(tmpRoot, { recursive: true, force: true });
    });

    // 1. agentVersion === '1.4.3'
    const status = await mgr.getHubStatus();
    assert.equal(status.agentVersion, '1.4.3');
    const authHeaders = { 'X-Agent-Token': status.token };
    assert.equal(fs.existsSync(path.join(tmpRoot, 'inbox')), true);

    // 2. Inbox auth (401 without token)
    const unauthInbox = await httpRequest(baseUrl, 'POST', '/api/agent-hub/agent/inbox?nodeId=winpc&filename=a.txt', {
        body: Buffer.from('hello'),
    });
    assert.equal(unauthInbox.status, 401);

    // 3. Reject empty body (0 bytes) with 400
    const emptyInbox = await httpRequest(baseUrl, 'POST', '/api/agent-hub/agent/inbox?nodeId=winpc&filename=empty.txt', {
        headers: authHeaders,
        body: Buffer.alloc(0),
    });
    assert.equal(emptyInbox.status, 400);
    assert.equal(emptyInbox.json.ok, false);

    // 4. Reject oversized Content-Length (>250 MB) with 413 without allocating 250 MB
    const oversizedStatus = await new Promise((resolve, reject) => {
        const target = new URL('/api/agent-hub/agent/inbox?nodeId=winpc&filename=huge.bin', baseUrl);
        const req = http.request(target, {
            method: 'POST',
            headers: {
                ...authHeaders,
                'Content-Length': String(250 * 1024 * 1024 + 1),
            },
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
                req.destroy();
            });
        });
        req.on('error', (err) => {
            if (err.code === 'ECONNRESET') return;
            reject(err);
        });
        req.write(Buffer.from('x'));
    });
    assert.equal(oversizedStatus.status, 413);
    assert.equal(oversizedStatus.json.ok, false);

    // 5. Upload raw bytes with traversal filename sanitization (../../evil.txt -> evil.txt inside INBOX_DIR)
    const sampleBytes = crypto.randomBytes(4096);
    const expectedSha = crypto.createHash('sha256').update(sampleBytes).digest('hex');
    const uploadRes = await httpRequest(
        baseUrl,
        'POST',
        `/api/agent-hub/agent/inbox?nodeId=${encodeURIComponent('Win-PC/../01')}&filename=${encodeURIComponent('../../evil.txt')}`,
        { headers: authHeaders, body: sampleBytes }
    );
    assert.equal(uploadRes.status, 200);
    assert.equal(uploadRes.json.ok, true);
    const item = uploadRes.json.item;
    assert.match(item.id, /^inb_[a-z0-9_]+$/);
    assert.equal(item.filename, 'evil.txt');
    assert.equal(item.nodeId, 'win-pc01');
    assert.equal(item.size, sampleBytes.length);
    assert.equal(item.sha256, expectedSha);
    assert.equal(item.downloadUrl, `/api/agent-hub/inbox/${item.id}/download`);
    const inboxRoot = path.resolve(tmpRoot, 'inbox') + path.sep;
    assert.equal(path.resolve(item.savedPath).startsWith(inboxRoot), true);
    assert.equal(fs.existsSync(item.savedPath), true);
    assert.equal(fs.existsSync(path.join(tmpRoot, 'inbox.json')), true);

    // 6. Upload multipart file with Windows-style traversal and header fallbacks
    const mpBytes = Buffer.from('multipart payload content 123', 'utf8');
    const boundary = '----HomelabTestBoundary999';
    const mpBody = Buffer.concat([
        Buffer.from(
            `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="file"; filename="..\\..\\win_note.txt"\r\n` +
            `Content-Type: application/octet-stream\r\n\r\n`
        ),
        mpBytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const mpRes = await httpRequest(baseUrl, 'POST', '/api/agent-hub/agent/inbox', {
        headers: {
            ...authHeaders,
            'X-Agent-Node': 'laptop_2',
            'Content-Type': `multipart/form-data; boundary="${boundary}"`,
        },
        body: mpBody,
    });
    assert.equal(mpRes.status, 200);
    assert.equal(mpRes.json.item.nodeId, 'laptop_2');
    assert.equal(mpRes.json.item.filename, 'win_note.txt');
    assert.equal(mpRes.json.item.size, mpBytes.length);
    const mpItemId = mpRes.json.item.id;

    // 7. List inbox items
    const listRes = await httpRequest(baseUrl, 'GET', '/api/agent-hub/inbox');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.ok, true);
    assert.equal(listRes.json.total, 2);
    assert.equal(listRes.json.items.length, 2);
    assert.equal(listRes.json.items[0].id, mpItemId);
    assert.equal(listRes.json.items[1].id, item.id);

    // 8. Download HEAD and GET exact bytes
    const headRes = await httpRequest(baseUrl, 'HEAD', item.downloadUrl);
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers['content-type'], 'application/octet-stream');
    assert.equal(headRes.headers['content-length'], String(sampleBytes.length));
    assert.equal(headRes.headers['content-disposition'], 'attachment; filename="evil.txt"');

    const dlRes = await httpRequest(baseUrl, 'GET', item.downloadUrl);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers['content-type'], 'application/octet-stream');
    assert.equal(dlRes.headers['content-length'], String(sampleBytes.length));
    assert.equal(dlRes.headers['content-disposition'], 'attachment; filename="evil.txt"');
    assert.deepEqual(dlRes.body, sampleBytes);

    // 9. Reject invalid inbox id
    const badDl = await httpRequest(baseUrl, 'GET', '/api/agent-hub/inbox/invalid-id/download');
    assert.equal(badDl.status, 400);
    const badDel = await httpRequest(baseUrl, 'DELETE', '/api/agent-hub/inbox/invalid-id');
    assert.equal(badDel.status, 400);

    // 10. Clipboard initial GET returns null
    const clip0 = await httpRequest(baseUrl, 'GET', '/api/agent-hub/agent/clipboard', { headers: authHeaders });
    assert.equal(clip0.status, 200);
    assert.deepEqual(clip0.json, { ok: true, clipboard: null });

    const dashClip0 = await httpRequest(baseUrl, 'GET', '/api/agent-hub/clipboard');
    assert.equal(dashClip0.status, 200);
    assert.deepEqual(dashClip0.json, { ok: true, clipboard: null });

    // 11. Clipboard auth check
    const unauthClip = await httpRequest(baseUrl, 'GET', '/api/agent-hub/agent/clipboard');
    assert.equal(unauthClip.status, 401);

    // 12. Clipboard POST non-string text rejected with 400
    const badClip = await httpRequest(baseUrl, 'POST', '/api/agent-hub/agent/clipboard', {
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 12345, sourceNode: 'winpc' }),
    });
    assert.equal(badClip.status, 400);
    assert.equal(badClip.json.ok, false);

    // 13. Clipboard POST oversized (>256KB) rejected with 413
    const hugeText = 'a'.repeat(256 * 1024 + 1);
    const hugeClip = await httpRequest(baseUrl, 'POST', '/api/agent-hub/agent/clipboard', {
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: hugeText, sourceNode: 'winpc' }),
    });
    assert.equal(hugeClip.status, 413);
    assert.equal(hugeClip.json.ok, false);

    // 14. Clipboard POST valid text increments seq & persists
    const clip1 = await httpRequest(baseUrl, 'POST', '/api/agent-hub/agent/clipboard', {
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'สวัสดีจาก Windows', sourceNode: 'Win-PC/01' }),
    });
    assert.equal(clip1.status, 200);
    assert.equal(clip1.json.ok, true);
    assert.equal(clip1.json.clipboard.seq, 1);
    assert.equal(clip1.json.clipboard.text, 'สวัสดีจาก Windows');
    assert.equal(clip1.json.clipboard.sourceNode, 'win-pc01');
    assert.equal(clip1.json.clipboard.size, Buffer.byteLength('สวัสดีจาก Windows', 'utf8'));
    assert.equal(fs.existsSync(path.join(tmpRoot, 'clipboard.json')), true);

    // 15. Dashboard clipboard read/write increments seq to 2
    const dashRead = await httpRequest(baseUrl, 'GET', '/api/agent-hub/clipboard');
    assert.equal(dashRead.status, 200);
    assert.equal(dashRead.json.clipboard.seq, 1);
    assert.equal(dashRead.json.clipboard.text, 'สวัสดีจาก Windows');

    const dashWrite = await httpRequest(baseUrl, 'POST', '/api/agent-hub/clipboard', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'from dashboard', sourceNode: 'homelab-ui' }),
    });
    assert.equal(dashWrite.status, 200);
    assert.equal(dashWrite.json.clipboard.seq, 2);
    assert.equal(dashWrite.json.clipboard.text, 'from dashboard');
    assert.equal(dashWrite.json.clipboard.sourceNode, 'homelab-ui');

    const agentRead2 = await httpRequest(baseUrl, 'GET', '/api/agent-hub/agent/clipboard', { headers: authHeaders });
    assert.equal(agentRead2.status, 200);
    assert.equal(agentRead2.json.clipboard.seq, 2);
    assert.equal(agentRead2.json.clipboard.text, 'from dashboard');

    // 16. Persistence check across module reload
    await stopServer(server);
    ({ mgr, server } = createIsolatedHub());
    baseUrl = await startServer(server);

    const listReloaded = await httpRequest(baseUrl, 'GET', '/api/agent-hub/inbox');
    assert.equal(listReloaded.status, 200);
    assert.equal(listReloaded.json.total, 2);

    const clipReloaded = await httpRequest(baseUrl, 'GET', '/api/agent-hub/clipboard');
    assert.equal(clipReloaded.status, 200);
    assert.equal(clipReloaded.json.clipboard.seq, 2);
    assert.equal(clipReloaded.json.clipboard.text, 'from dashboard');

    // 17. Delete inbox items
    const delRes = await httpRequest(baseUrl, 'DELETE', `/api/agent-hub/inbox/${item.id}`);
    assert.equal(delRes.status, 200);
    assert.deepEqual(delRes.json, { ok: true, deleted: true, id: item.id });
    assert.equal(fs.existsSync(item.savedPath), false);

    const dlAfterDel = await httpRequest(baseUrl, 'GET', item.downloadUrl);
    assert.equal(dlAfterDel.status, 404);

    const delRes2 = await httpRequest(baseUrl, 'DELETE', `/api/agent-hub/inbox/${mpItemId}`);
    assert.equal(delRes2.status, 200);
    assert.equal(delRes2.json.deleted, true);

    const listAfterDel = await httpRequest(baseUrl, 'GET', '/api/agent-hub/inbox');
    assert.equal(listAfterDel.json.total, 0);

    // 18. Notifications endpoint & auth
    const unauthNotif = await httpRequest(baseUrl, 'GET', '/api/agent-hub/agent/notifications');
    assert.equal(unauthNotif.status, 401);

    const notifRes = await httpRequest(baseUrl, 'GET', '/api/agent-hub/agent/notifications?since=0&limit=999', {
        headers: authHeaders,
    });
    assert.equal(notifRes.status, 200);
    assert.equal(notifRes.json.ok, true);
    assert.equal(Array.isArray(notifRes.json.events), true);

    // 19. Notifications SSE stream emits hello frame and closes cleanly
    const sseChunk = await new Promise((resolve, reject) => {
        const target = new URL('/api/agent-hub/agent/notifications/stream?nodeId=winpc&since=0', baseUrl);
        const req = http.request(target, { method: 'GET', headers: authHeaders }, (res) => {
            assert.equal(res.statusCode, 200);
            assert.match(String(res.headers['content-type'] || ''), /text\/event-stream/i);
            let text = '';
            res.on('data', (chunk) => {
                text += chunk.toString('utf8');
                if (text.includes('event: hello')) {
                    req.destroy();
                    resolve(text);
                }
            });
            res.on('error', () => {});
        });
        req.on('error', (err) => {
            if (err.code === 'ECONNRESET') return;
            reject(err);
        });
        req.end();
    });
    assert.match(sseChunk, /event: hello/);
});
