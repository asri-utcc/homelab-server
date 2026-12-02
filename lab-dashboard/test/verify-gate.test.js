'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-gate-'));
process.env.VERIFY_GATE_JUNK_DIR = path.join(tmpRoot, 'junk-archive');
const gate = require('../verify-gate');

function workspace(name) {
    const dir = path.join(tmpRoot, name);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

const FAKE_TG = '123456789:AA' + 'x'.repeat(33);

test('passes valid edits and fails broken JS with the real node error', async () => {
    const cwd = workspace('syntax');
    const good = path.join(cwd, 'good.js');
    const bad = path.join(cwd, 'bad.js');
    fs.writeFileSync(good, 'module.exports = 1;\n');
    fs.writeFileSync(bad, 'module.exports = 1;\n');
    const baseline = gate.captureGateBaseline([good, bad]);
    baseline.startedAt -= 5000;
    fs.writeFileSync(good, 'module.exports = 2;\n');
    fs.writeFileSync(bad, 'function (\n');

    const r = await gate.runVerifyGate({ cwd, targetFiles: [good, bad], baseline });
    assert.strictEqual(r.ok, false);
    const byFile = Object.fromEntries(r.checks.map((c) => [path.basename(c.file), c]));
    assert.strictEqual(byFile['good.js'].ok, true);
    assert.strictEqual(byFile['bad.js'].ok, false);
    assert.match(byFile['bad.js'].output, /SyntaxError/);
});

test('checks python and json syntax', async () => {
    const cwd = workspace('pyjson');
    const py = path.join(cwd, 'x.py');
    const js = path.join(cwd, 'x.json');
    const baseline = gate.captureGateBaseline([py, js]);
    baseline.startedAt -= 5000;
    fs.writeFileSync(py, 'def f(:\n');
    fs.writeFileSync(js, '{"a": 1,}');
    const r = await gate.runVerifyGate({ cwd, targetFiles: [py, js], baseline });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.checks.filter((c) => !c.ok).length, 2);
});

test('flags only secrets added during the job, not pre-existing ones', async () => {
    const cwd = workspace('secrets');
    const f = path.join(cwd, 'cfg.js');
    fs.writeFileSync(f, `const t = '${FAKE_TG}';\nconst token = process.env.TOKEN;\n`);
    const baseline = gate.captureGateBaseline([f]);
    baseline.startedAt -= 5000;

    fs.appendFileSync(f, '// edited\n');
    let r = await gate.runVerifyGate({ cwd, targetFiles: [f], baseline });
    assert.strictEqual(r.newSecrets.length, 0, 'existing secret and `token =` code must not fail');
    assert.strictEqual(r.ok, true);

    fs.appendFileSync(f, `const k = 'AIza${'B'.repeat(35)}';\n`);
    r = await gate.runVerifyGate({ cwd, targetFiles: [f], baseline });
    assert.strictEqual(r.ok, false);
    assert.deepStrictEqual(r.newSecrets.map((s) => s.kind), ['google-api-key']);
});

test('archives backup files created during the job without failing the gate', async () => {
    const cwd = workspace('junk');
    const f = path.join(cwd, 'app.js');
    const oldBak = path.join(cwd, 'app.js.bak-old');
    fs.writeFileSync(f, 'module.exports = 1;\n');
    fs.writeFileSync(oldBak, 'old');
    const past = (Date.now() - 3600_000) / 1000;
    fs.utimesSync(oldBak, past, past);
    const baseline = gate.captureGateBaseline([f]);
    baseline.startedAt -= 5000;

    const newBak = path.join(cwd, 'app.js.bak-20261203-3d');
    fs.writeFileSync(newBak, 'module.exports = 1;\n');
    fs.writeFileSync(f, 'module.exports = 2;\n');

    const r = await gate.runVerifyGate({ cwd, targetFiles: [f], baseline });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.junkArchived.length, 1);
    assert.strictEqual(fs.existsSync(newBak), false);
    assert.strictEqual(fs.existsSync(r.junkArchived[0].to), true);
    assert.strictEqual(fs.existsSync(oldBak), true, 'pre-existing backups are left alone');
});

test('builds targeted rework tasks and a readable report', async () => {
    const report = {
        ok: false,
        files: ['/x/a.js'],
        checks: [{ check: 'syntax', file: '/x/a.js', command: 'node --check /x/a.js', ok: false, output: 'SyntaxError: Unexpected token' }],
        newSecrets: [],
        junkArchived: []
    };
    const tasks = gate.buildGateReworkTasks(report);
    assert.strictEqual(tasks.length, 1);
    assert.deepStrictEqual(tasks[0].files, ['/x/a.js']);
    assert.match(tasks[0].instructions, /node --check/);
    assert.match(gate.formatGateReport(report), /Verify Gate: FAIL/);
});

test.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

test('checks Go syntax with gofmt', async () => {
    const cwd = workspace('golang');
    const good = path.join(cwd, 'good.go');
    const bad = path.join(cwd, 'bad.go');
    const baseline = gate.captureGateBaseline([good, bad]);
    baseline.startedAt -= 5000;
    fs.writeFileSync(good, 'package main\n\nfunc main() {}\n');
    fs.writeFileSync(bad, 'package main\n\nfunc main( {\n');
    const r = await gate.runVerifyGate({ cwd, targetFiles: [good, bad], baseline });
    const byFile = Object.fromEntries(r.checks.map((c) => [path.basename(c.file), c]));
    assert.strictEqual(byFile['good.go'].ok, true);
    assert.strictEqual(byFile['bad.go'].ok, false);
    assert.strictEqual(r.ok, false);
});
