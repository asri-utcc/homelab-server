'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

async function loadHub(tmpRoot, seedConfig) {
    process.env.AGENT_HUB_ROOT = tmpRoot;
    process.env.AGENT_HUB_SKIP_SIDE_EFFECTS = '1';
    if (seedConfig) await fsp.writeFile(path.join(tmpRoot, 'config.json'), JSON.stringify(seedConfig));
    const mgrPath = require.resolve('../agent-hub-manager');
    delete require.cache[mgrPath];
    return require('../agent-hub-manager');
}

function readConfig(root) {
    return JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
}

function heartbeat(mgr, nodeId) {
    mgr.handleHeartbeat({ specs: { nodeId, os: 'windows' }, metrics: {} }, '127.0.0.1');
}

test('hub generates a random token on first start (no hard-coded default)', async (t) => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'hub-rot-a-'));
    t.after(() => fsp.rm(root, { recursive: true, force: true }));
    const mgr = await loadHub(root);
    const cfg = readConfig(root);
    assert.ok(cfg.token.length >= 40);
    assert.equal(mgr.matchAgentToken(cfg.token), 'current');
    assert.equal(mgr.matchAgentToken(''), null);
    assert.equal(mgr.matchAgentToken('x'.repeat(40)), null);
    assert.equal((fs.statSync(path.join(root, 'config.json')).mode & 0o777), 0o600);
    const src = fs.readFileSync(path.join(__dirname, '..', 'agent-hub-manager.js'), 'utf8');
    assert.ok(!/DEFAULT_TOKEN/.test(src), 'no hard-coded token constant in hub source');
});

test('rotation: previous token valid in grace, new token pushed once, then revoked', async (t) => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'hub-rot-b-'));
    t.after(() => fsp.rm(root, { recursive: true, force: true }));
    const oldTok = 'OLD'.repeat(14);
    const mgr = await loadHub(root, { token: oldTok, hubUrls: ['http://x'], previousTokens: [] });
    assert.equal(mgr.matchAgentToken(oldTok), 'current');
    heartbeat(mgr, 'nodea');
    heartbeat(mgr, 'nodeb');

    const { token: newTok } = mgr.rotateToken();
    assert.notEqual(newTok, oldTok);
    assert.equal(mgr.matchAgentToken(newTok), 'current');
    assert.equal(mgr.matchAgentToken(oldTok), 'previous');
    assert.deepEqual(readConfig(root).token, newTok);
    assert.equal(readConfig(root).previousTokens.length, 1);

    // node on old token + new agent version -> gets exactly one set-token command
    mgr.noteAgentAuth('nodea', 'previous', '1.4.3');
    mgr.noteAgentAuth('nodea', 'previous', '1.4.3');
    // an old agent (1.4.2) cannot handle the command and must not receive it
    mgr.noteAgentAuth('nodeb', 'previous', '1.4.2');
    const cmdsA = mgr.drainPendingCommands('nodea');
    assert.equal(cmdsA.length, 1, 'one set-token command, not one per request');
    assert.equal(cmdsA[0].action, 'agent.set-token');
    assert.equal(cmdsA[0].payload.token, newTok);
    assert.equal(mgr.drainPendingCommands('nodeb').length, 0);

    // nodea switches; nodeb has not -> old token must stay valid
    mgr.noteAgentAuth('nodea', 'current', '1.4.3');
    assert.equal(mgr.matchAgentToken(oldTok), 'previous');
    mgr.noteAgentAuth('nodeb', 'current', '1.4.3');
    assert.equal(mgr.matchAgentToken(oldTok), null, 'old token revoked once all nodes switched');
    assert.equal(readConfig(root).previousTokens.length, 0);
    assert.equal(mgr.matchAgentToken(newTok), 'current');
});

test('rotation: expired previous token is rejected and survives restart', async (t) => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'hub-rot-c-'));
    t.after(() => fsp.rm(root, { recursive: true, force: true }));
    const cur = 'CUR'.repeat(14);
    const prevOk = 'PRV'.repeat(14);
    const prevOld = 'EXP'.repeat(14);
    const mgr = await loadHub(root, {
        token: cur,
        previousTokens: [
            { token: prevOk, expiresAt: new Date(Date.now() + 3600e3).toISOString() },
            { token: prevOld, expiresAt: new Date(Date.now() - 3600e3).toISOString() },
        ],
    });
    assert.equal(mgr.matchAgentToken(prevOk), 'previous');
    assert.equal(mgr.matchAgentToken(prevOld), null);
});

test('set-token payload is redacted from API-visible command history', async (t) => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'hub-rot-d-'));
    t.after(() => fsp.rm(root, { recursive: true, force: true }));
    const mgr = await loadHub(root, { token: 'OLD'.repeat(14), previousTokens: [] });
    heartbeat(mgr, 'nodea');
    const { token: newTok } = mgr.rotateToken();
    mgr.noteAgentAuth('nodea', 'previous', '1.4.3');
    const status = JSON.stringify(mgr.buildSelfStatus('nodea'));
    assert.ok(!status.includes(newTok), 'new token must not appear in self-status');
    const cmds = mgr.drainPendingCommands('nodea');
    assert.equal(cmds[0].payload.token, newTok, 'delivered command still carries the real token');
});
