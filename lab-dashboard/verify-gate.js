'use strict';
// Verify Gate — ตรวจผลงานแบบ deterministic (ไม่ใช้ token) ก่อนส่งให้ Reviewer
// ใช้ได้กับทุกเจ้า (agy / claude / deepseek) เพราะตรวจไฟล์บนดิสก์ ไม่ได้พึ่ง hook ของ CLI
//   1. syntax: .js/.cjs/.mjs (node --check) · .py (ast.parse) · .json · .go (gofmt -e) · .sh (bash -n)
//   2. secret ใหม่ที่ไม่มีอยู่ก่อนงานเริ่ม (เทียบกับ baseline)
//   3. ไฟล์ขยะที่สร้างระหว่างงาน (.bak / .orig / .rej / ~ / .swp) → ย้ายไป archive ไม่ลบทิ้ง

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const JUNK_RE = /(\.bak([-_.].*)?|\.orig|\.rej|\.swp|~)$/i;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const GOFMT_BIN = fs.existsSync('/home/dev/.local/go/bin/gofmt') ? '/home/dev/.local/go/bin/gofmt' : 'gofmt';
const MAX_SCAN_ENTRIES = 400;
const JUNK_ARCHIVE_DIR = process.env.VERIFY_GATE_JUNK_DIR || path.join(os.homedir(), '.gemini', 'outputs', 'junk-archive');

// ค่าลับจริง (ไม่ใช่ชื่อตัวแปร) — regex ของ CLAUDE.md จับ `token =` ในโค้ดปกติด้วย จึงไม่ใช้ตรงนี้
const SECRET_PATTERNS = [
    { name: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
    { name: 'telegram-bot-token', re: /\b\d{8,10}:AA[0-9A-Za-z_-]{33}\b/g },
    { name: 'openai-key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g },
    { name: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{32,}\b/g },
    { name: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
    { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
    { name: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
    { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/g }
];

function execFileSafe(bin, args, opts = {}) {
    return new Promise((resolve) => {
        execFile(bin, args, { timeout: 20000, maxBuffer: 1024 * 1024, ...opts }, (err, stdout, stderr) => {
            resolve({ ok: !err, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
        });
    });
}

function readTextSafe(file) {
    try {
        const st = fs.statSync(file);
        if (!st.isFile() || st.size > MAX_FILE_BYTES) return null;
        const buf = fs.readFileSync(file);
        if (buf.includes(0)) return null; // binary
        return buf.toString('utf8');
    } catch (_) {
        return null;
    }
}

function secretHits(text) {
    const hits = {};
    if (!text) return hits;
    for (const { name, re } of SECRET_PATTERNS) {
        re.lastIndex = 0;
        const m = text.match(re);
        if (m && m.length) hits[name] = m.length;
    }
    return hits;
}

/** เก็บ baseline ของไฟล์เป้าหมายก่อน worker เริ่ม เพื่อให้รายงานเฉพาะ secret ที่ "เพิ่มใหม่" */
function captureGateBaseline(files = []) {
    const secrets = new Map();
    for (const f of files) secrets.set(f, secretHits(readTextSafe(f)));
    return { startedAt: Date.now(), secrets };
}

function parsePorcelain(cwd, out) {
    const files = [];
    for (const line of out.split('\n')) {
        if (!line.trim()) continue;
        const status = line.slice(0, 2);
        let p = line.slice(3).trim();
        if (p.includes(' -> ')) p = p.split(' -> ').pop();
        p = p.replace(/^"|"$/g, '');
        if (status.includes('D')) continue;
        files.push(path.resolve(cwd, p));
    }
    return files;
}

/**
 * รายชื่อไฟล์ที่ถูกสร้าง/แก้ระหว่างงาน
 * git repo → git status · นอก git → ไฟล์เป้าหมายที่ mtime เปลี่ยน + ไฟล์ใหม่ในโฟลเดอร์เดียวกัน (ไม่ recursive)
 */
async function listChangedFiles({ cwd, targetFiles = [], sinceMs = 0, gitStatusBefore = '' } = {}) {
    const changed = new Set();
    const git = await execFileSafe('git', ['-C', cwd, 'status', '--porcelain', '--untracked-files=all']);
    if (git.ok && git.stdout.trim()) {
        const before = new Set(parsePorcelain(cwd, gitStatusBefore || ''));
        for (const f of parsePorcelain(cwd, git.stdout)) {
            if (!before.has(f) || mtimeSince(f, sinceMs)) changed.add(f);
        }
    }
    for (const f of targetFiles) if (mtimeSince(f, sinceMs)) changed.add(f);

    const dirs = new Set([cwd, ...targetFiles.map((f) => path.dirname(f))]);
    for (const dir of dirs) {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, MAX_SCAN_ENTRIES); } catch (_) { continue; }
        for (const e of entries) {
            if (!e.isFile()) continue;
            const f = path.join(dir, e.name);
            if (mtimeSince(f, sinceMs) && (JUNK_RE.test(e.name) || targetFiles.includes(f))) changed.add(f);
        }
    }
    return [...changed].filter((f) => fs.existsSync(f));
}

function mtimeSince(file, sinceMs) {
    if (!sinceMs) return false;
    try { return fs.statSync(file).mtimeMs >= sinceMs - 1000; } catch (_) { return false; }
}

async function checkSyntax(file) {
    const ext = path.extname(file).toLowerCase();
    if (['.js', '.cjs', '.mjs'].includes(ext)) {
        const r = await execFileSafe(process.execPath, ['--check', file]);
        return { check: 'syntax', file, command: `node --check ${file}`, ok: r.ok, output: (r.stderr || r.stdout).trim().slice(0, 800) };
    }
    if (ext === '.py') {
        const r = await execFileSafe('python3', ['-I', '-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read(), sys.argv[1])', file]);
        return { check: 'syntax', file, command: `python3 ast.parse ${file}`, ok: r.ok, output: (r.stderr || r.stdout).trim().slice(-800) };
    }
    if (ext === '.json') {
        const text = readTextSafe(file);
        if (text === null) return null;
        try { JSON.parse(text); return { check: 'syntax', file, command: `JSON.parse ${file}`, ok: true, output: '' }; } catch (e) {
            return { check: 'syntax', file, command: `JSON.parse ${file}`, ok: false, output: String(e.message).slice(0, 400) };
        }
    }
    if (ext === '.go') {
        const r = await execFileSafe(GOFMT_BIN, ['-e', '-l', file]);
        return { check: 'syntax', file, command: `gofmt -e -l ${file}`, ok: r.ok, output: (r.stderr || r.stdout).trim().slice(0, 800) };
    }
    if (ext === '.sh') {
        const r = await execFileSafe('bash', ['-n', file]);
        return { check: 'syntax', file, command: `bash -n ${file}`, ok: r.ok, output: (r.stderr || r.stdout).trim().slice(0, 800) };
    }
    return null;
}

function archiveJunk(files, now = new Date()) {
    const moved = [];
    if (!files.length) return moved;
    const stamp = now.toISOString().slice(0, 10);
    const dest = path.join(JUNK_ARCHIVE_DIR, stamp);
    try { fs.mkdirSync(dest, { recursive: true }); } catch (_) { return moved; }
    for (const f of files) {
        const target = path.join(dest, `${f.replace(/[\\/]/g, '__')}`);
        try {
            fs.renameSync(f, target);
            moved.push({ from: f, to: target });
        } catch (_) {
            try { fs.copyFileSync(f, target); fs.unlinkSync(f); moved.push({ from: f, to: target }); } catch (__) {}
        }
    }
    return moved;
}

/**
 * รัน gate ทั้งหมด · คืน { ok, checks[], newSecrets[], junkArchived[], files[] }
 * ok=false เฉพาะ syntax พัง หรือมี secret ใหม่ (ไฟล์ขยะถูกย้ายออกให้เองโดยไม่นับเป็น fail)
 */
async function runVerifyGate({ cwd, targetFiles = [], baseline = null, gitStatusBefore = '', archive = true } = {}) {
    const sinceMs = baseline ? baseline.startedAt : 0;
    const files = await listChangedFiles({ cwd, targetFiles, sinceMs, gitStatusBefore });
    const junk = files.filter((f) => JUNK_RE.test(path.basename(f)));
    const real = files.filter((f) => !junk.includes(f));

    const checks = (await Promise.all(real.map(checkSyntax))).filter(Boolean);

    const newSecrets = [];
    for (const f of real) {
        const now = secretHits(readTextSafe(f));
        const before = (baseline && baseline.secrets.get(f)) || {};
        for (const [name, count] of Object.entries(now)) {
            if (count > (before[name] || 0)) newSecrets.push({ file: f, kind: name, added: count - (before[name] || 0) });
        }
    }

    const junkArchived = archive ? archiveJunk(junk) : junk.map((f) => ({ from: f, to: null }));
    const ok = checks.every((c) => c.ok) && newSecrets.length === 0;
    return { ok, files: real, checks, newSecrets, junkArchived };
}

function formatGateReport(gate) {
    if (!gate) return '(ไม่ได้รัน Verify Gate)';
    const lines = [`Verify Gate: ${gate.ok ? 'PASS' : 'FAIL'} · ไฟล์ที่เปลี่ยน ${gate.files.length} ไฟล์`];
    for (const c of gate.checks) {
        lines.push(`- [${c.ok ? 'PASS' : 'FAIL'}] ${c.command}${c.ok ? '' : `\n    ${c.output.replace(/\n/g, '\n    ')}`}`);
    }
    for (const s of gate.newSecrets) lines.push(`- [FAIL] พบ secret ใหม่ (${s.kind} ×${s.added}) ใน ${s.file} — ห้ามเขียนค่าลับลงไฟล์ ให้ย้ายไป .env หรือไฟล์ที่ถูก ignore`);
    for (const j of gate.junkArchived) lines.push(`- [CLEAN] ย้ายไฟล์ขยะ ${j.from}${j.to ? ` → ${j.to}` : ''}`);
    if (!gate.checks.length && !gate.newSecrets.length) lines.push('- ไม่มีไฟล์ที่ตรวจ syntax ได้');
    return lines.join('\n');
}

/** สร้างงานแก้ไขจากผล gate ที่ fail (ไม่ต้องเรียก LLM วางแผน) */
function buildGateReworkTasks(gate, { model = 'hydrogen' } = {}) {
    const byFile = new Map();
    for (const c of gate.checks.filter((x) => !x.ok)) {
        byFile.set(c.file, [...(byFile.get(c.file) || []), `คำสั่ง \`${c.command}\` ล้มเหลว:\n${c.output}`]);
    }
    for (const s of gate.newSecrets) {
        byFile.set(s.file, [...(byFile.get(s.file) || []), `พบค่าลับประเภท ${s.kind} ที่เพิ่งเขียนลงไฟล์ ให้ลบออกและอ่านจาก environment/.env แทน`]);
    }
    let i = 0;
    return [...byFile.entries()].map(([file, problems]) => ({
        id: `gate${++i}`,
        title: `แก้ปัญหาที่ Verify Gate ตรวจพบใน ${path.basename(file)}`,
        model,
        access: 'write',
        files: [file],
        depends_on: [],
        instructions: [
            `Verify Gate (ตรวจอัตโนมัติ) พบปัญหาในไฟล์ ${file}:`,
            ...problems,
            'แก้เฉพาะจุดที่ผิด ห้ามแก้ส่วนอื่น ห้ามสร้างไฟล์ .bak',
            `ก่อนรายงานให้รันคำสั่งตรวจเดิมซ้ำจนผ่าน แล้วรายงานผลลัพธ์จริงของคำสั่ง`
        ].join('\n')
    }));
}

module.exports = {
    JUNK_RE,
    SECRET_PATTERNS,
    secretHits,
    captureGateBaseline,
    listChangedFiles,
    checkSyntax,
    archiveJunk,
    runVerifyGate,
    formatGateReport,
    buildGateReworkTasks
};
