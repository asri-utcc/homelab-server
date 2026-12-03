'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    handleRequest,
    validateActions,
    extractPlanJson,
    setLlmRunner,
} = require('../google-keep-manager');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gkeep-test-'));
const applyCountFile = path.join(tmpDir, 'apply-count.txt');
fs.writeFileSync(applyCountFile, '0', 'utf8');

const fakeCliPath = path.join(tmpDir, 'gkeep-fake');
const fakeCliScript = `#!/usr/bin/env node
'use strict';
const fs = require('fs');
const cmd = process.argv[2];
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
    if (cmd === 'status') {
        console.log(JSON.stringify({ ok: true, configured: true, email: 'test@gmail.com', lastSync: null, version: '0.16.0' }));
        process.exit(0);
    }
    if (cmd === 'list') {
        console.log(JSON.stringify({
            ok: true,
            notes: [
                { id: 'n1', type: 'note', title: 'ประชุมเก่า', text: 'รายละเอียด', items: [], pinned: false, archived: false, trashed: false, color: 'DEFAULT', labels: [], created: '2026-01-01T00:00:00Z', updated: '2026-01-02T00:00:00Z', url: 'https://keep.google.com/#NOTE/n1' },
                { id: 'n2', type: 'list', title: 'ซื้อของ', text: '', items: [{ id: 'i1', text: 'นม', checked: false }], pinned: true, archived: false, trashed: false, color: 'YELLOW', labels: ['home'], created: '2026-01-01T00:00:00Z', updated: '2026-01-03T00:00:00Z', url: 'https://keep.google.com/#LIST/n2' }
            ]
        }));
        process.exit(0);
    }
    if (cmd === 'apply') {
        const count = Number(fs.readFileSync(${JSON.stringify(applyCountFile)}, 'utf8') || '0') + 1;
        fs.writeFileSync(${JSON.stringify(applyCountFile)}, String(count), 'utf8');
        const body = JSON.parse(input || '{}');
        const results = (body.actions || []).map((a) => ({ op: a.op, id: a.id || 'new-1', ok: true }));
        console.log(JSON.stringify({ ok: true, results, notes: [] }));
        process.exit(0);
    }
    console.log(JSON.stringify({ ok: false, error: 'unknown cmd' }));
    process.exit(1);
});
`;
fs.writeFileSync(fakeCliPath, fakeCliScript, { mode: 0o755 });

const fakeNeedsSetupCliPath = path.join(tmpDir, 'gkeep-needs-setup');
const fakeNeedsSetupScript = `#!/usr/bin/env node
'use strict';
console.log(JSON.stringify({ ok: false, needsSetup: true, error: 'ยังไม่ได้ตั้งค่า' }));
process.exit(2);
`;
fs.writeFileSync(fakeNeedsSetupCliPath, fakeNeedsSetupScript, { mode: 0o755 });

function makeHelpers() {
    const resState = { status: null, body: null, staticPath: null };
    const helpers = {
        readJsonBody: async (req) => req._body,
        sendJson: (_res, status, data) => {
            resState.status = status;
            resState.body = data;
        },
        serveStatic: async (_req, _res, filePath) => {
            resState.status = 200;
            resState.staticPath = filePath;
        },
    };
    return { resState, helpers };
}

test('validateActions rejects delete, nuke, missing id, invalid color and accepts create with items', () => {
    assert.equal(validateActions([{ op: 'delete', id: 'n1' }]).ok, false);
    assert.equal(validateActions([{ op: 'nuke', id: 'n1' }]).ok, false);
    assert.equal(validateActions([{ op: 'update', title: 'no id' }]).ok, false);
    assert.equal(validateActions([{ op: 'create', title: 'bad color', color: 'NEON' }]).ok, false);

    const valid = validateActions([
        {
            op: 'create',
            title: 'ซื้อของ',
            items: [{ text: 'นม', checked: false }, { text: 'ไข่' }],
            color: 'YELLOW',
        },
    ]);
    assert.equal(valid.ok, true);
    assert.equal(valid.actions.length, 1);
});

test('validateActions normalizes standard colours and aliases (DEFAULT, white, darkblue, CERULEAN)', () => {
    const res = validateActions([
        { op: 'create', title: 'a', color: 'DEFAULT' },
        { op: 'create', title: 'b', color: 'white' },
        { op: 'create', title: 'c', color: 'darkblue' },
        { op: 'create', title: 'd', color: 'CERULEAN' },
        { op: 'create', title: 'e', color: null },
    ]);
    assert.equal(res.ok, true);
    assert.equal(res.actions[0].color, 'DEFAULT');
    assert.equal(res.actions[1].color, 'DEFAULT');
    assert.equal(res.actions[2].color, 'CERULEAN');
    assert.equal(res.actions[3].color, 'CERULEAN');
    assert.equal('color' in res.actions[4], false);
});

test('extractPlanJson parses both fenced json and bare json', () => {
    const fenced = 'นี่คือแผน:\n```json\n{"reply":"ตกลง","actions":[{"op":"trash","id":"n1"}]}\n```';
    const r1 = extractPlanJson(fenced);
    assert.equal(r1.reply, 'ตกลง');
    assert.equal(r1.actions[0].op, 'trash');

    const bare = 'ข้อความนำหน้า {"reply":"สรุป","actions":[]} ข้อความต่อท้าย';
    const r2 = extractPlanJson(bare);
    assert.equal(r2.reply, 'สรุป');
    assert.deepEqual(r2.actions, []);
});

test('GET /api/keep/notes returns 200 and 2 notes via fake CLI', async () => {
    process.env.GKEEP_BIN = fakeCliPath;
    const { resState, helpers } = makeHelpers();
    const url = new URL('http://localhost/api/keep/notes');
    const handled = await handleRequest({ method: 'GET' }, {}, url, helpers);
    assert.equal(handled, true);
    assert.equal(resState.status, 200);
    assert.equal(resState.body.ok, true);
    assert.equal(resState.body.notes.length, 2);
});

test('POST /api/keep/apply rejects invalid op with 400', async () => {
    process.env.GKEEP_BIN = fakeCliPath;
    const { resState, helpers } = makeHelpers();
    const url = new URL('http://localhost/api/keep/apply');
    const handled = await handleRequest(
        { method: 'POST', _body: { actions: [{ op: 'delete', id: 'n1' }] } },
        {},
        url,
        helpers
    );
    assert.equal(handled, true);
    assert.equal(resState.status, 400);
    assert.equal(resState.body.ok, false);
});

test('fake CLI exit 2 returns 409 needsSetup', async () => {
    process.env.GKEEP_BIN = fakeNeedsSetupCliPath;
    const { resState, helpers } = makeHelpers();
    const url = new URL('http://localhost/api/keep/labels');
    const handled = await handleRequest({ method: 'GET' }, {}, url, helpers);
    assert.equal(handled, true);
    assert.equal(resState.status, 409);
    assert.equal(resState.body.needsSetup, true);
});

test('POST /api/keep/ai/plan returns actions without calling apply', async () => {
    process.env.GKEEP_BIN = fakeCliPath;
    fs.writeFileSync(applyCountFile, '0', 'utf8');
    setLlmRunner(async () => '```json\n{"reply":"จะย้ายโน้ตประชุมเก่าไปถังขยะ","actions":[{"op":"trash","id":"n1"}]}\n```');
    try {
        const { resState, helpers } = makeHelpers();
        const url = new URL('http://localhost/api/keep/ai/plan');
        const handled = await handleRequest(
            { method: 'POST', _body: { instruction: 'ลบโน้ตประชุมเก่า' } },
            {},
            url,
            helpers
        );
        assert.equal(handled, true);
        assert.equal(resState.status, 200);
        assert.equal(resState.body.ok, true);
        assert.equal(resState.body.actions.length, 1);
        assert.equal(resState.body.actions[0].op, 'trash');
        assert.equal(fs.readFileSync(applyCountFile, 'utf8'), '0');
    } finally {
        setLlmRunner(null);
    }
});

test('POST /api/keep/ai/plan runs real runLlm path with async buildWorkerCandidates without calling apply', async () => {
    process.env.GKEEP_BIN = fakeCliPath;
    fs.writeFileSync(applyCountFile, '0', 'utf8');
    setLlmRunner(null);

    const aiRouterPath = require.resolve('../ai-router');
    const ctPath = require.resolve('../cross-team-orchestrator');
    const prevAiRouter = require.cache[aiRouterPath];
    const prevCt = require.cache[ctPath];

    require.cache[aiRouterPath] = {
        id: aiRouterPath,
        filename: aiRouterPath,
        loaded: true,
        exports: {
            buildWorkerCandidates: async () => [{ model: 'x' }],
        },
    };
    require.cache[ctPath] = {
        id: ctPath,
        filename: ctPath,
        loaded: true,
        exports: {
            runWithFailover: async (candidates) => {
                const list = [...candidates];
                assert.equal(list.length, 1);
                return { ok: true, output: '```json\n{"reply":"ok","actions":[]}\n```' };
            },
        },
    };

    try {
        const { resState, helpers } = makeHelpers();
        const url = new URL('http://localhost/api/keep/ai/plan');
        const handled = await handleRequest(
            { method: 'POST', _body: { instruction: 'สรุปโน้ตทั้งหมด' } },
            {},
            url,
            helpers
        );
        assert.equal(handled, true);
        assert.equal(resState.status, 200);
        assert.equal(resState.body.ok, true);
        assert.equal(resState.body.reply, 'ok');
        assert.deepEqual(resState.body.actions, []);
        assert.equal(fs.readFileSync(applyCountFile, 'utf8'), '0');
    } finally {
        if (prevAiRouter) require.cache[aiRouterPath] = prevAiRouter;
        else delete require.cache[aiRouterPath];
        if (prevCt) require.cache[ctPath] = prevCt;
        else delete require.cache[ctPath];
    }
});

test('non-keep paths return false', async () => {
    const { helpers } = makeHelpers();
    const url = new URL('http://localhost/api/other/status');
    const handled = await handleRequest({ method: 'GET' }, {}, url, helpers);
    assert.equal(handled, false);
});
