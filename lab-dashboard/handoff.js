'use strict';
// Handoff Packet — ข้อมูลส่งต่อระหว่างด่านของทีมข้ามค่ายที่ไม่ผูกกับเจ้าใด
//   1. แผนที่โค้ด (code map): รายชื่อฟังก์ชัน/คลาสพร้อมช่วงบรรทัด สร้างด้วยโค้ด ไม่ใช้ token
//      ให้ Worker อ่านเฉพาะช่วงที่ต้องแก้ แทนการอ่านไฟล์ใหญ่ทั้งไฟล์ซ้ำหลายรอบ
//      (งานจริง 2026-12-03: Worker อ่าน pixel-office.js 133KB ซ้ำ 6 ครั้ง · Worker ใช้ fresh input 65–75% ของทั้งทีม)
//   2. ตรวจคุณภาพสเปก: ทุกข้อที่แก้ไฟล์ต้องมีเป้าหมาย (ไฟล์+symbol) และคำสั่งตรวจ
//   3. รูปแบบรายงานกลางของ Worker (Scope / Result / Files changed / Verify / Issues)

const fs = require('fs');
const path = require('path');

const MAX_MAP_BYTES = 3 * 1024 * 1024;
const MAX_SYMBOLS_PER_FILE = 80;
const MAX_MAP_CHARS = 6000;
const BIG_FILE_LINES = 300;
// เพดานต่อหัวข้อในรายงาน Worker (ตัวอักษร) — กันรายงานยาวลากเข้า prompt ของ Reviewer
const FIELD_MAX = { Scope: 300, Result: 1500, 'Files changed': 600, Verify: 800, Issues: 600 };

// regex ต่อภาษา: คืนชื่อ symbol จากบรรทัดที่ประกาศ (จับเฉพาะระดับที่ Worker ใช้นำทางได้จริง)
const SYMBOL_RULES = {
    js: [
        /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/,
        /^\s*(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/,
        /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/,
        /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[{[]\s*$/,
        /^\s+(?:async\s+)?(?:static\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*$/
    ],
    go: [
        /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*[([]/,
        /^type\s+([A-Za-z_]\w*)\s+/
    ],
    py: [
        /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/,
        /^\s*class\s+([A-Za-z_]\w*)/
    ],
    sh: [
        /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{/
    ],
    html: [
        /<(?:section|div|main|nav|template|dialog)\b[^>]*\bid=["']([^"']+)["']/i,
        /<script\b[^>]*\bsrc=["']([^"']+)["']/i
    ],
    css: [
        /^([.#][A-Za-z][\w-]*(?:[\s.#:>-][\w-]*)*)\s*\{/
    ]
};
const JS_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'else', 'do', 'try', 'with']);

const BRACE_LANGS = new Set(['js', 'go', 'css', 'sh']);

/** หาบรรทัดปิดบล็อกด้วยการนับวงเล็บ { } และ [ ] (ตัดสตริง/คอมเมนต์ท้ายบรรทัดออกแบบหยาบๆ) */
function blockEnd(lines, startIdx) {
    let depth = 0;
    let opened = false;
    for (let i = startIdx; i < lines.length && i < startIdx + 20000; i++) {
        const code = lines[i]
            .replace(/\\./g, '')
            .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')
            .replace(/\/\/.*$/, '');
        for (const ch of code) {
            if (ch === '{' || ch === '[') { depth++; opened = true; } else if (ch === '}' || ch === ']') depth--;
        }
        if (opened && depth <= 0) return i + 1;
        if (!opened && i > startIdx + 3) return null;
    }
    return null;
}

function pyBlockEnd(lines, startIdx) {
    const indent = lines[startIdx].match(/^\s*/)[0].length;
    let last = startIdx;
    for (let i = startIdx + 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        if (lines[i].match(/^\s*/)[0].length <= indent) break;
        last = i;
    }
    return last + 1;
}

function langOf(file) {
    const ext = path.extname(file).toLowerCase();
    if (['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx'].includes(ext)) return 'js';
    if (ext === '.go') return 'go';
    if (ext === '.py') return 'py';
    if (ext === '.sh' || ext === '.bash') return 'sh';
    if (ext === '.html' || ext === '.htm') return 'html';
    if (ext === '.css') return 'css';
    return null;
}

function readLines(file) {
    try {
        const st = fs.statSync(file);
        if (!st.isFile() || st.size > MAX_MAP_BYTES) return null;
        const buf = fs.readFileSync(file);
        if (buf.includes(0)) return null;
        return buf.toString('utf8').split('\n');
    } catch (_) {
        return null;
    }
}

/** แผนที่ของไฟล์เดียว: { file, lines, symbols: [{ name, start, end }] } หรือ null ถ้าอ่านไม่ได้ */
function mapFile(file) {
    const lines = readLines(file);
    if (!lines) return null;
    const lang = langOf(file);
    const rules = lang ? SYMBOL_RULES[lang] : [];
    const found = [];
    for (let i = 0; i < lines.length; i++) {
        for (let r = 0; r < rules.length; r++) {
            const m = lines[i].match(rules[r]);
            if (m && m[1] && !(lang === 'js' && JS_KEYWORDS.has(m[1]))) {
                found.push({ name: m[1], start: i + 1, isClass: /^\s*(?:export\s+)?class\s/.test(lines[i]), isMethod: lang === 'js' && r === rules.length - 1 });
                break;
            }
        }
    }
    for (let i = 0; i < found.length; i++) {
        const fallback = i + 1 < found.length ? found[i + 1].start - 1 : lines.length;
        found[i].end = BRACE_LANGS.has(lang) ? (blockEnd(lines, found[i].start - 1) || fallback)
            : lang === 'py' ? pyBlockEnd(lines, found[i].start - 1)
                : fallback;
    }
    // เก็บเฉพาะชั้นนอกสุด (ฟังก์ชันซ้อนในฟังก์ชันไม่ช่วยนำทาง) ยกเว้นเมธอดในคลาส → ชื่อ Class.method
    const symbols = [];
    let outer = null;
    for (const s of found) {
        if (outer && s.start <= outer.end) {
            if (outer.isClass && s.isMethod) symbols.push({ name: `${outer.name}.${s.name}`, start: s.start, end: s.end });
            continue;
        }
        if (s.isMethod) continue;
        symbols.push({ name: s.name, start: s.start, end: s.end });
        outer = s;
    }
    return { file, lines: lines.length, symbols };
}

function normalizeTargets(raw, normalizePath) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const t of raw.slice(0, 12)) {
        if (!t) continue;
        const obj = typeof t === 'string' ? { file: t } : t;
        const file = obj.file ? normalizePath(String(obj.file)) : null;
        if (!file) continue;
        out.push({
            file,
            symbol: obj.symbol ? String(obj.symbol).trim().slice(0, 120) : '',
            why: obj.why ? String(obj.why).trim().slice(0, 300) : ''
        });
    }
    return out;
}

/** หา symbol ในแผนที่: ตรงตัวก่อน แล้วค่อย "ลงท้ายด้วย" (เช่น Class.method → method) */
function findSymbol(map, name) {
    if (!map || !name) return null;
    const short = String(name).split(/[.#:\s]/).filter(Boolean).pop();
    return map.symbols.find((s) => s.name === name)
        || map.symbols.find((s) => s.name === short)
        || map.symbols.find((s) => s.name.toLowerCase() === String(short).toLowerCase())
        || null;
}

/**
 * แผนที่โค้ดสำหรับ Worker หนึ่งข้อ
 * - targets ที่ระบุ symbol → ชี้ช่วงบรรทัดตรงๆ
 * - ไฟล์อื่นใน files → สารบัญ symbol (ตัดเหลือไม่เกิน MAX_SYMBOLS_PER_FILE)
 */
function buildCodeMap(task, { maxChars = MAX_MAP_CHARS } = {}) {
    const files = [...new Set([...(task.targets || []).map((t) => t.file), ...(task.files || [])])];
    if (!files.length) return { text: '', resolved: 0, unresolved: [], bigFiles: [] };
    const maps = new Map(files.map((f) => [f, mapFile(f)]));
    const parts = [];
    const unresolved = [];
    let resolved = 0;
    const bigFiles = [];

    const pinned = (task.targets || []).filter((t) => t.symbol);
    if (pinned.length) {
        parts.push('จุดที่ต้องแก้ (อ่านเฉพาะช่วงบรรทัดนี้ก่อน):');
        for (const t of pinned) {
            const s = findSymbol(maps.get(t.file), t.symbol);
            if (s) {
                resolved++;
                parts.push(`- ${t.file}:${s.start}-${s.end} \`${s.name}\`${t.why ? ` — ${t.why}` : ''}`);
            } else {
                unresolved.push(`${t.file}#${t.symbol}`);
                parts.push(`- ${t.file} \`${t.symbol}\` (ไม่พบในสารบัญ ให้ใช้ grep -n "${String(t.symbol).replace(/"/g, '')}" หาเอง)${t.why ? ` — ${t.why}` : ''}`);
            }
        }
    }

    for (const f of files) {
        const m = maps.get(f);
        if (!m) {
            parts.push(`\n${f}: (ยังไม่มีไฟล์ หรืออ่านไม่ได้ — ถ้าต้องสร้างใหม่ให้สร้างตามสเปก)`);
            continue;
        }
        if (m.lines > BIG_FILE_LINES) bigFiles.push(f);
        const syms = m.symbols.slice(0, MAX_SYMBOLS_PER_FILE).map((s) => `${s.name}:${s.start}-${s.end}`);
        const more = m.symbols.length > MAX_SYMBOLS_PER_FILE ? ` … (+${m.symbols.length - MAX_SYMBOLS_PER_FILE})` : '';
        parts.push(`\n${f} — ${m.lines} บรรทัด${m.lines > BIG_FILE_LINES ? ' (ไฟล์ใหญ่ ห้ามอ่านทั้งไฟล์)' : ''}`);
        if (syms.length) parts.push(`  สารบัญ: ${syms.join(' · ')}${more}`);
    }

    let text = parts.join('\n').trim();
    if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n… (ตัดสารบัญส่วนเกิน — ใช้ grep -n หาเพิ่ม)`;
    return { text, resolved, unresolved, bigFiles };
}

/** คะแนนคุณภาพสเปกจาก Architect — ใช้วัดผลและแจ้งเตือน ไม่บล็อกงาน */
function scoreSpec(tasks = []) {
    const write = tasks.filter((t) => t.access === 'write');
    const withTargets = write.filter((t) => (t.targets || []).some((x) => x.symbol));
    const withVerify = tasks.filter((t) => t.verify_cmd);
    const vague = tasks.filter((t) => /based on (your |the )?findings|ตามที่พบ|ตามผลการสำรวจ|ตามที่ค้นพบ/i.test(t.instructions || ''));
    return {
        tasks: tasks.length,
        writeTasks: write.length,
        withTargets: withTargets.length,
        withVerify: withVerify.length,
        vague: vague.map((t) => t.id),
        complete: write.every((t) => (t.targets || []).some((x) => x.symbol)) && tasks.every((t) => t.verify_cmd) && vague.length === 0
    };
}

const REPORT_FORMAT = [
    'Scope: <ขอบเขตงานของคุณ 1 ประโยค>',
    'Result: <ผลลัพธ์/สิ่งที่แก้ — ระบุ path:บรรทัด หรือชื่อฟังก์ชันจริง>',
    'Files changed: <รายการไฟล์ที่แก้/สร้าง หรือ "ไม่มี">',
    'Verify: <คำสั่งตรวจที่รันจริง → ผลลัพธ์จริงย่อๆ (exit code / pass-fail)>',
    'Issues: <ปัญหาที่ยังค้าง หรือ "ไม่มี">'
];

/** ดึงรายงานแบบมีหัวข้อ ถ้า Worker ไม่ทำตามรูปแบบให้คืน null แล้วใช้ข้อความเดิม */
function parseWorkerReport(text) {
    const src = String(text || '');
    const pick = (label) => {
        const m = src.match(new RegExp(`^\\s*\\**${label}\\**\\s*:\\**\\s*([\\s\\S]*?)(?=^\\s*\\**(?:Scope|Result|Files changed|Verify|Issues)\\**\\s*:${label === 'Issues' ? '|\\n\\s*\\n' : ''}|$(?![\\s\\S]))`, 'im'));
        return m ? m[1].trim().slice(0, FIELD_MAX[label] || 800) : null;
    };
    const report = { scope: pick('Scope'), result: pick('Result'), filesChanged: pick('Files changed'), verify: pick('Verify'), issues: pick('Issues') };
    return report.result ? report : null;
}

function formatWorkerReport(report) {
    return [
        `Scope: ${report.scope || '-'}`,
        `Result: ${report.result || '-'}`,
        `Files changed: ${report.filesChanged || '-'}`,
        `Verify: ${report.verify || '(ไม่ได้รายงานการตรวจ)'}`,
        `Issues: ${report.issues || '-'}`
    ].join('\n');
}

/**
 * ดึงไฟล์และ symbol จากรายงานของ Explorer (รูปแบบ `- /abs/path.js#symbol — เหตุผล` หรือ path เปล่า)
 * คืนเฉพาะไฟล์ที่มีอยู่จริง เพื่อให้ระบบสร้างแผนที่โค้ดให้ Architect ได้โดยไม่ใช้ token
 */
function extractExploreTargets(text, cwd, { maxFiles = 8 } = {}) {
    const src = String(text || '');
    const files = [];
    const targets = [];
    const re = /(?:^|[\s`(\[])((?:\/|\.{1,2}\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z]{1,6})(?:#([\w$.]+))?/gm;
    let m;
    while ((m = re.exec(src))) {
        const raw = m[1];
        if (!raw.includes('/') && !/\.(js|ts|go|py|sh|html|css|json)$/i.test(raw)) continue;
        const abs = path.isAbsolute(raw) ? raw : path.resolve(cwd || '/', raw);
        let ok = false;
        try { ok = fs.statSync(abs).isFile(); } catch (_) { ok = false; }
        if (!ok) continue;
        if (!files.includes(abs)) {
            if (files.length >= maxFiles) continue;
            files.push(abs);
        }
        if (m[2] && !targets.some((t) => t.file === abs && t.symbol === m[2])) targets.push({ file: abs, symbol: m[2], why: '' });
    }
    return { files, targets };
}

module.exports = {
    extractExploreTargets,
    BIG_FILE_LINES,
    REPORT_FORMAT,
    langOf,
    mapFile,
    findSymbol,
    normalizeTargets,
    buildCodeMap,
    scoreSpec,
    parseWorkerReport,
    formatWorkerReport
};
