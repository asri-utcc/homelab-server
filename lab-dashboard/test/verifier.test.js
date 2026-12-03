'use strict';
// เฟส 3: Reviewer ต้องแนบหลักฐานการรันจริง · ระบบสุ่มรันซ้ำ · คำตอบถึงผู้ใช้ต้องสะอาด
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verifier-'));
process.env.VERIFY_EVIDENCE_DIR = path.join(tmp, 'evidence');
process.env.AI_ROUTER_CONFIG_FILE = path.join(tmp, 'router-config.json');
process.env.AI_ROUTER_OUTCOMES_FILE = path.join(tmp, 'outcomes.jsonl');
const v = require('../verifier');
const ct = require('../cross-team-orchestrator');

const REVIEW = [
    'Now the web page.เกือบเสร็จแล้วค่ะ เหลือเช็กไอคอนอีกนิด[[VERDICT:PASS]]',
    '<evidence>',
    '### Check: syntax ของ app.js',
    'Command: `node --check app.js`',
    'Output: (no output)',
    'Result: PASS',
    '### Probe: สร้างโน้ตด้วยสี DEFAULT',
    'Command: `curl -s http://127.0.0.1:8090/api/keep/x`',
    'Output: {"error":"invalid color"}',
    'Result: FAIL',
    '### Check: อ่านอย่างเดียว ไม่มีคำสั่ง',
    'Result: PASS',
    '</evidence>',
    '',
    'บังยีคะ งานเสร็จแล้วค่ะ'
].join('\n');

test('cleanAnswer drops interim chatter before the last VERDICT tag and the evidence block', () => {
    assert.equal(v.cleanAnswer(REVIEW), 'บังยีคะ งานเสร็จแล้วค่ะ');
    const parsed = ct.parseReviewerVerdict(REVIEW, { cwd: tmp, mode: 'exec', allowRework: false });
    assert.equal(parsed.finalAnswer, 'บังยีคะ งานเสร็จแล้วค่ะ', 'regression: Google Keep job leaked "Now the web page." into the answer');
    assert.equal(ct.parseSoloVerdict(REVIEW, { allowRework: false }).notes, 'บังยีคะ งานเสร็จแล้วค่ะ');
});

test('extractEvidence + assessEvidence count real commands, probes, fails and skips', () => {
    const { checks, hadBlock } = v.extractEvidence(REVIEW);
    assert.equal(hadBlock, true);
    assert.equal(checks.length, 3);
    assert.deepEqual(checks.map((c) => c.kind), ['check', 'probe', 'check']);
    assert.equal(checks[0].command, 'node --check app.js');
    assert.equal(checks[1].output, '{"error":"invalid color"}');
    const a = v.assessEvidence(checks);
    assert.deepEqual(a, { checks: 3, withCommand: 2, probes: 1, fails: 1, skipped: 1, unreproducible: 0, proven: true });
});

test('isSafeToRerun allows read-only checks and refuses anything that writes or restarts', () => {
    for (const ok of ['node --check a.js', 'node --test test/x.test.js', 'go test ./...', 'grep -n foo a.js | head', 'curl -s http://127.0.0.1:8090/api/summary', 'git diff --stat', 'python3 -m py_compile x.py']) {
        assert.equal(v.isSafeToRerun(ok), true, ok);
    }
    for (const bad of ['rm -rf x', 'node a.js > out.txt', 'pm2 restart lab-dashboard', 'curl -s -X POST http://127.0.0.1:8090/api/x', 'curl -s https://example.com', 'echo $(cat /etc/passwd)', 'npm install', 'git push', 'cat a | bash', 'sudo ls', 'node script.js']) {
        assert.equal(v.isSafeToRerun(bad), false, bad);
    }
});

test('spotCheck agrees when the rerun shows the reported output, flags a fabricated report', async () => {
    const checks = [{ kind: 'check', command: 'grep -c foo a.txt', output: 'matched lines: 42 total', result: 'PASS' }];
    const honest = await v.spotCheck(checks, tmp, { runner: async () => ({ code: 0, out: 'matched lines: 42 total\n' }) });
    assert.equal(honest.agree, true);
    const fake = await v.spotCheck(checks, tmp, { runner: async () => ({ code: 0, out: 'matched lines: 0 total\n' }) });
    assert.equal(fake.agree, false);
    const none = await v.spotCheck([{ kind: 'check', command: 'pm2 restart x', output: 'ok', result: 'PASS' }], tmp);
    assert.deepEqual(none, { ran: false, reason: 'no-safe-command' });
});

test('spotCheck really reruns a safe command', async () => {
    const f = path.join(tmp, 'ok.js');
    fs.writeFileSync(f, 'module.exports = 1;\n');
    const r = await v.spotCheck([{ kind: 'check', command: `node --check ${f}`, output: '', result: 'PASS' }], tmp);
    assert.equal(r.ran, true);
    assert.equal(r.exitCode, 0);
    assert.equal(r.agree, true);
});

test('verifyReview summarises evidence, saves a file, and warns when nothing was run', async () => {
    const ev = await v.verifyReview(REVIEW, { cwd: tmp, label: 'unit', runner: async () => ({ code: 0, out: '' }) });
    assert.match(ev.summary, /รันจริง 2 เช็ก · probe 1 · FAIL 1/);
    assert.ok(ev.file && fs.existsSync(ev.file));
    assert.match(fs.readFileSync(ev.file, 'utf8'), /node --check app\.js/);
    const bare = await v.verifyReview('[[VERDICT:PASS]]\nโค้ดดูถูกต้องค่ะ', { cwd: tmp });
    assert.match(bare.summary, /ไม่แนบหลักฐาน/);
    assert.equal(bare.file, null);
});

test('reviewer prompts carry the evidence rules', () => {
    const p = ct.buildReviewerPrompt({ originalPrompt: 'งาน', history: [], plan: { summary: 's', acceptance_criteria: [] }, cwd: tmp, mode: 'exec', reworkRound: 0, changesSummary: '-', workerResults: [] });
    assert.match(p, /<evidence>/);
    assert.match(p, /### Probe:/);
    const s = ct.buildSoloReviewPrompt({ originalPrompt: 'งาน', executorOutput: 'x', changedFiles: [], cwd: tmp, allowRework: true });
    assert.match(s, /<evidence>/);
});

test('spotCheck: one-line summary of multi-line output still agrees (snooker job false mismatch)', async () => {
    const out = '`ℹ tests 33 | ℹ pass 33 | ℹ fail 0` (14 tests snooker-engine + 19 tests dashboard-hub ผ่านครบ)';
    const r = await v.spotCheck([{ kind: 'check', command: 'node --test test/a.test.js', output: out, result: 'PASS' }], tmp, { runner: async () => ({ code: 0, out: '✔ a\nℹ tests 33\nℹ pass 33\nℹ fail 0\n' }) });
    assert.equal(r.agree, true);
    assert.equal(r.matched, '3/3');
    const lie = await v.spotCheck([{ kind: 'check', command: 'node --test test/a.test.js', output: out, result: 'PASS' }], tmp, { runner: async () => ({ code: 1, out: 'ℹ tests 33\nℹ pass 30\nℹ fail 3\n' }) });
    assert.equal(lie.agree, false);
});

test('abbreviated or placeholder commands are not rerun and are counted', () => {
    assert.equal(v.isSafeToRerun('cmp …/a.html …/b.html'), false);
    assert.equal(v.isSafeToRerun("node -e '<ดึง switchView มารัน>'"), false);
    assert.equal(v.isSafeToRerun('sed -n 3965,3980p gemini.html'), true);
    assert.equal(v.isSafeToRerun('awk \'{system("rm x")}\' f'), false);
    const a = v.assessEvidence([{ kind: 'check', command: 'cmp …/a …/b', result: 'PASS' }, { kind: 'probe', command: 'grep -c x f', result: 'PASS' }]);
    assert.equal(a.unreproducible, 1);
});

test('verifier commands prefixed with cd / ! are rerunnable, cd-only or writes are not (phase 4 jobs never spot-checked)', () => {
    assert.equal(v.isSafeToRerun('cd /home/dev/projects/lab-dashboard && node --test test/a.test.js'), true);
    assert.equal(v.isSafeToRerun('cd /home/dev/projects && ! grep -q "typeof cb a==" x.html && grep -n f y'), true);
    assert.equal(v.isSafeToRerun('cd /repo && git log -1 --oneline && git rev-parse HEAD origin/main'), true);
    assert.equal(v.isSafeToRerun('cd /x && cmp -s a b && echo "CMP_OK"'), true);
    assert.equal(v.isSafeToRerun('cd /x && echo hi'), false, 'needs at least one real check');
    assert.equal(v.isSafeToRerun('cd /x && rm -rf y'), false);
    assert.equal(v.isSafeToRerun('cd $(pwd) && ls'), false);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
