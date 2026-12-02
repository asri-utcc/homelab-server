'use strict';
// Handoff Packet (เฟส 2): แผนที่โค้ด · คุณภาพสเปก · รายงาน Worker · prompt ส่วนต้นที่ใช้ cache ร่วมได้
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-'));
process.env.AI_ROUTER_CONFIG_FILE = path.join(tmp, 'router-config.json');
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(tmp, 'outcomes.jsonl');
const handoff = require('../handoff');
const ct = require('../cross-team-orchestrator');

const write = (name, body) => { const f = path.join(tmp, name); fs.writeFileSync(f, body); return f; };

const JS = write('app.js', [
    "'use strict';",                       // 1
    'const LIMITS = [',                     // 2
    '  1, 2,',                              // 3
    '];',                                   // 4
    'function outer(a) {',                  // 5
    '  const inner = () => { return a; };', // 6
    "  if (a) { return '}'; }",             // 7
    '  return inner();',                    // 8
    '}',                                    // 9
    'class Store {',                        // 10
    '  load(id) {',                         // 11
    '    return id;',                       // 12
    '  }',                                  // 13
    '}',                                    // 14
    'module.exports = { outer, Store };'    // 15
].join('\n'));

test('mapFile: outermost symbols with brace-matched ranges, class methods kept', () => {
    const m = handoff.mapFile(JS);
    const by = Object.fromEntries(m.symbols.map((s) => [s.name, `${s.start}-${s.end}`]));
    assert.equal(by.LIMITS, '2-4');
    assert.equal(by.outer, '5-9', 'brace inside a string must not end the block');
    assert.equal(by.inner, undefined, 'nested helpers are not navigation targets');
    assert.equal(by.Store, '10-14');
    assert.equal(by['Store.load'], '11-13');
});

test('mapFile: Go and Python ranges', () => {
    const go = handoff.mapFile(write('m.go', 'package main\n\ntype Job struct {\n\tID string\n}\n\nfunc (j *Job) Run() error {\n\treturn nil\n}\n'));
    assert.deepEqual(go.symbols.map((s) => `${s.name}:${s.start}-${s.end}`), ['Job:3-5', 'Run:7-9']);
    const py = handoff.mapFile(write('m.py', 'def a():\n    x = 1\n\n    return x\n\ndef b():\n    pass\n'));
    assert.deepEqual(py.symbols.map((s) => `${s.name}:${s.start}-${s.end}`), ['a:1-4', 'b:6-7']);
});

test('buildCodeMap pins target symbols to line ranges and reports misses', () => {
    const cm = handoff.buildCodeMap({ files: [JS], targets: [{ file: JS, symbol: 'Store.load', why: 'add cache' }, { file: JS, symbol: 'missing' }] });
    assert.match(cm.text, new RegExp(`${JS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:11-13 \`Store\\.load\` — add cache`));
    assert.match(cm.text, /grep -n "missing"/);
    assert.equal(cm.resolved, 1);
    assert.deepEqual(cm.unresolved, [`${JS}#missing`]);
});

test('scoreSpec flags write tasks without targets, missing verify and vague specs', () => {
    const q = handoff.scoreSpec([
        { id: 't1', access: 'write', targets: [{ file: JS, symbol: 'outer' }], verify_cmd: 'node --check app.js', instructions: 'x' },
        { id: 't2', access: 'write', targets: [], verify_cmd: '', instructions: 'ทำตามที่พบ' },
        { id: 't3', access: 'read', targets: [], verify_cmd: 'ls', instructions: 'อ่าน' }
    ]);
    assert.equal(q.writeTasks, 2);
    assert.equal(q.withTargets, 1);
    assert.equal(q.withVerify, 2);
    assert.deepEqual(q.vague, ['t2']);
    assert.equal(q.complete, false);
});

test('parseWorkerReport reads the labelled format and rejects free text', () => {
    const r = handoff.parseWorkerReport('Scope: แก้ outer\n**Result:** แก้ app.js:5-9\nบรรทัดสอง\nFiles changed: app.js\nVerify: node --check app.js → exit 0\nIssues: ไม่มี');
    assert.equal(r.result, 'แก้ app.js:5-9\nบรรทัดสอง');
    assert.equal(r.verify, 'node --check app.js → exit 0');
    assert.equal(handoff.parseWorkerReport('ทำเสร็จแล้วค่ะ ทุกอย่างเรียบร้อย'), null);
});

test('sanitizeTasks keeps handoff fields and adds target files to the conflict scope', () => {
    const [t] = ct.sanitizeTasks([{ id: 't1', title: 'x', access: 'write', files: [], targets: [{ file: JS, symbol: 'outer' }], instructions: 'แก้ outer', done_when: 'ok', verify_cmd: 'node --check app.js' }], { cwd: tmp, mode: 'exec' });
    assert.deepEqual(t.files, [JS]);
    assert.equal(t.targets[0].symbol, 'outer');
    assert.equal(t.verify_cmd, 'node --check app.js');
    assert.equal(t.done_when, 'ok');
});

test('buildWorkerPrompt: identical shared prefix across tasks, task part carries code map + verify', () => {
    const plan = { summary: 'แผน', architecture_notes: 'โน้ต', acceptance_criteria: ['a'] };
    const mk = (id, symbol) => ct.sanitizeTasks([{ id, title: id, access: 'write', targets: [{ file: JS, symbol }], instructions: `แก้ ${symbol}`, verify_cmd: 'node --check app.js' }], { cwd: tmp, mode: 'exec' })[0];
    const p1 = ct.buildWorkerPrompt({ task: mk('t1', 'outer'), plan, originalPrompt: 'งาน', cwd: tmp, depResults: [] });
    const p2 = ct.buildWorkerPrompt({ task: mk('t2', 'Store.load'), plan, originalPrompt: 'งาน', cwd: tmp, depResults: [] });
    const cut = p1.indexOf('=== งานย่อยของคุณ');
    assert.ok(cut > 200);
    assert.equal(p1.slice(0, cut), p2.slice(0, cut), 'prefix before the task section must be byte-identical');
    assert.match(p1, /app\.js:5-9 `outer`/);
    assert.match(p2, /app\.js:11-13 `Store\.load`/);
    assert.match(p1, /คำสั่งตรวจก่อนรายงาน.*node --check app\.js/);
});

test('buildReviewerPrompt compacts structured worker reports', () => {
    const noise = 'x'.repeat(5000);
    const out = ct.buildReviewerPrompt({
        originalPrompt: 'งาน', history: [], plan: { summary: 's', acceptance_criteria: [] }, cwd: tmp, mode: 'exec', reworkRound: 0, changesSummary: '-',
        workerResults: [{ ok: true, task: { id: 't1', title: 't', access: 'write', files: [] }, output: `Scope: s\nResult: r\nFiles changed: f\nVerify: v\nIssues: none\n${noise}` }]
    });
    assert.match(out, /Verify: v/);
    assert.ok(out.length < 4000, 'structured report must not drag along free text');
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
