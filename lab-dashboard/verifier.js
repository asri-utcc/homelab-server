'use strict';
// Verifier (เฟส 3) — Reviewer ต้อง "พิสูจน์" ไม่ใช่แค่อ่านโค้ด (แนวคิดจาก verificationAgent ของ Claude Code)
//   1. กติกาหลักฐาน: ทุกเช็กต้องมีคำสั่งที่รันจริง + output จริง + ผล และต้องมีอย่างน้อย 1 probe ที่พยายามทำให้พัง
//   2. หลักฐานอยู่ใน <evidence>…</evidence> → ระบบตัดออกจากคำตอบถึงผู้ใช้ เก็บเป็นไฟล์แยก
//   3. สุ่มรันซ้ำ 1 คำสั่งที่ปลอดภัย (อ่านอย่างเดียว) แล้วเทียบกับที่รายงาน — จับรายงานที่ไม่ได้รันจริง
// ใช้ได้กับทุกเจ้า: ตรวจจากข้อความที่ Reviewer ตอบ ไม่พึ่ง hook ของ CLI

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const EVIDENCE_DIR = process.env.VERIFY_EVIDENCE_DIR || path.join(os.homedir(), '.gemini', 'outputs', 'verify');
const SPOT_TIMEOUT_MS = 60000;
const VERDICT_TAG_RE = /\[\[VERDICT\s*:\s*(PASS|REWORK)\]\]/gi;

function evidenceRules({ maxChecks = 8, light = false } = {}) {
    return [
        '=== กติกาการพิสูจน์ (บังคับ) ===',
        'หน้าที่ของคุณไม่ใช่ยืนยันว่างานใช้ได้ แต่คือ "พยายามทำให้มันพัง" — การอ่านโค้ดไม่ใช่การตรวจ ต้องรันจริง',
        'ข้อแก้ตัวที่ห้ามใช้: "โค้ดดูถูกต้อง" (ให้รัน) · "เทสต์ของผู้ทำผ่านแล้ว" (ผู้ทำก็เป็น LLM ให้ตรวจเอง) · "น่าจะโอเค" (น่าจะ ≠ ตรวจแล้ว)',
        'ผล Verify Gate (syntax/secret) รันให้แล้ว ไม่ต้องรันซ้ำ ให้ใช้เวลากับพฤติกรรมจริงและเกณฑ์ผ่านงาน',
        light
            ? `ใส่หลักฐาน 1–${maxChecks} เช็กในบล็อก <evidence> … </evidence> (ระบบจะตัดออกจากคำตอบถึงผู้ใช้):`
            : `ใส่หลักฐาน 2–${maxChecks} เช็กในบล็อก <evidence> … </evidence> (ระบบจะตัดออกจากคำตอบถึงผู้ใช้):`,
        '<evidence>',
        '### Check: <สิ่งที่ตรวจ>',
        'Command: `<คำสั่งที่รันจริง บรรทัดเดียว คัดลอกไปรันซ้ำได้ทันที ห้ามย่อด้วย … หรือใส่ตัวแทน <...>>`',
        'Output: <output จริงที่เห็น ตัดย่อได้ ห้ามแต่งเอง>',
        'Result: PASS หรือ FAIL',
        '### Probe: <ลองทำให้พัง เช่น input ว่าง/ผิดรูป/ค่าขอบ/เรียกซ้ำ/ID ที่ไม่มี>',
        'Command: `...`',
        'Output: ...',
        'Result: PASS หรือ FAIL',
        '</evidence>',
        'เช็กที่ไม่มี Command ถือว่า "ข้าม" ไม่ใช่ PASS · ต้องมี Probe อย่างน้อย 1 ข้อ · ระบบจะสุ่มรันคำสั่งของคุณซ้ำ ถ้าผลไม่ตรงกับที่รายงาน รายงานจะถูกตีว่าไม่น่าเชื่อถือ',
        'ใช้คำสั่งที่อ่านอย่างเดียวและจบในไม่กี่วินาที (เช่น node --check, node --test, go test, curl -s GET, grep) ห้ามแก้ไฟล์/restart บริการ/ติดตั้งแพ็กเกจ'
    ].join('\n');
}

/** ดึงเช็กจากบล็อก <evidence> (ถ้าไม่มีบล็อก ลองหา ### Check ในข้อความทั้งหมด) */
function extractEvidence(text) {
    const src = String(text || '');
    const blocks = [...src.matchAll(/<evidence>([\s\S]*?)<\/evidence>/gi)].map((m) => m[1]);
    const body = blocks.length ? blocks.join('\n') : src;
    const checks = [];
    const parts = body.split(/^\s*#{2,4}\s*(Check|Probe)\s*:\s*/im);
    for (let i = 1; i + 1 < parts.length; i += 2) {
        const kind = parts[i].toLowerCase();
        const chunk = parts[i + 1];
        const title = chunk.split('\n')[0].trim();
        const cmdM = chunk.match(/^\s*\**Command\**\s*:\s*`([^`]+)`/im) || chunk.match(/^\s*\**Command\**\s*:\s*(.+)$/im);
        const outM = chunk.match(/^\s*\**Output\**\s*:\s*([\s\S]*?)(?=^\s*\**Result\**\s*:|$(?![\s\S]))/im);
        const resM = chunk.match(/^\s*\**Result\**\s*:\s*\**\s*(PASS|FAIL)/im);
        checks.push({
            kind,
            title: title.slice(0, 200),
            command: cmdM ? cmdM[1].trim() : '',
            output: outM ? outM[1].trim().replace(/^```\w*\n?|```$/g, '').trim().slice(0, 2000) : '',
            result: resM ? resM[1].toUpperCase() : null
        });
    }
    return { checks, hadBlock: blocks.length > 0 };
}

/** ข้อความถึงผู้ใช้: ตัดทุกอย่างก่อนแท็ก VERDICT ตัวสุดท้าย (ข้อความระหว่างทำงานหลุดมา) และตัดบล็อกหลักฐานออก */
function cleanAnswer(text) {
    let s = String(text || '');
    let last = -1;
    let m;
    VERDICT_TAG_RE.lastIndex = 0;
    while ((m = VERDICT_TAG_RE.exec(s))) last = m.index + m[0].length;
    if (last >= 0) s = s.slice(last);
    s = s.replace(/<evidence>[\s\S]*?<\/evidence>/gi, '');
    return s.replace(/\n{3,}/g, '\n\n').trim();
}

function assessEvidence(checks) {
    const run = checks.filter((c) => c.command);
    return {
        checks: checks.length,
        withCommand: run.length,
        probes: run.filter((c) => c.kind === 'probe').length,
        fails: run.filter((c) => c.result === 'FAIL').length,
        skipped: checks.length - run.length,
        unreproducible: run.filter((c) => PLACEHOLDER.test(c.command)).length,
        proven: run.length > 0 && run.some((c) => c.kind === 'probe')
    };
}

// คำสั่งที่ระบบยอมรันซ้ำเอง: อ่านอย่างเดียว สั้น ไม่มี redirect/pipe เข้า shell/การแก้ระบบ
const SAFE_HEADS = /^!?\s*(cd\s+[\w./~-]+$|echo\s|true$|sed\s+-n|awk|cmp|diff\s+-q|git\s+rev-parse|node\s+--check|node\s+--test|go\s+(test|vet|build\s+-o\s+\/dev\/null)|gofmt\s+-l|python3?\s+-m\s+(py_compile|pytest)|pytest|bash\s+-n|grep|rg|ls|cat|head|tail|wc|test|stat|jq|git\s+(status|diff|log|show)|curl\s+(-[sSfLI]+\s+)*["']?https?:\/\/(127\.0\.0\.1|localhost|172\.17\.0\.1))/;
// คำสั่งที่เขียนย่อ (…) หรือมีตัวแทน <...> รันซ้ำไม่ได้ — นับเป็น "ทำซ้ำไม่ได้"
const PLACEHOLDER = /…|\.\.\.\/|<[^<>\s][^<>]*>/;
const UNSAFE = /system\s*\(|print\s*>|(^|[^<])>|>>|\btee\b|\brm\b|\bmv\b|\bcp\b|sed\s+-i|\bchmod\b|\bchown\b|\bkill\b|\bpm2\b|systemctl|\bsudo\b|\bdocker\b|git\s+(push|commit|reset|checkout|add|clean)|npm\s+(i|install)|pip\s+install|-X\s*(POST|PUT|PATCH|DELETE)|--data|\s-d\s|wget|\bdd\b|mkfs|\|\s*(ba)?sh\b|\$\(|`|&&\s*(rm|mv)|;\s*(rm|mv)/i;

function isSafeToRerun(cmd) {
    const c = String(cmd || '').trim();
    if (!c || c.length > 400 || c.includes('\n')) return false;
    if (UNSAFE.test(c) || PLACEHOLDER.test(c)) return false;
    const segs = c.split(/\s*(?:&&|\|\||\|)\s*/).map((x) => x.trim()).filter(Boolean);
    // ต้องมีคำสั่งตรวจจริงอย่างน้อย 1 ท่อน (ไม่นับ cd/echo/true ล้วนๆ)
    return segs.every((seg) => SAFE_HEADS.test(seg)) && segs.some((seg) => !/^!?\s*(cd|echo|true)\b/.test(seg));
}

function runShell(cmd, cwd, timeoutMs = SPOT_TIMEOUT_MS) {
    return new Promise((resolve) => {
        const env = { ...process.env };
        delete env.NODE_TEST_CONTEXT; // ให้ node --test ที่รันซ้ำทำงานแบบปกติ ไม่ใช่โหมดลูกของ test runner
        execFile('nice', ['-n', '15', 'bash', '-c', cmd], { cwd, timeout: timeoutMs, maxBuffer: 1024 * 1024, env }, (err, stdout, stderr) => {
            resolve({ code: err ? (typeof err.code === 'number' ? err.code : 124) : 0, out: `${stdout || ''}${stderr || ''}` });
        });
    });
}

/** บรรทัดที่ "เป็นเอกลักษณ์" จาก output ที่รายงาน ใช้เทียบกับผลรันซ้ำ */
function salientLine(output) {
    return String(output || '').split('\n').map((l) => l.trim().replace(/^[>$#]\s*/, ''))
        .filter((l) => l.length >= 6 && !/^\(|^\.\.\.|^…|ตัด|truncat/i.test(l))
        .sort((a, b) => b.length - a.length)
        .find((l) => !/\d{4}-\d{2}-\d{2}T|\d+(\.\d+)?\s*m?s\b|duration/i.test(l)) || '';
}

/** ท่อนข้อความที่ Reviewer อ้างว่าเห็น: เอาส่วนใน backtick ถ้ามี ไม่งั้นใช้บรรทัดเด่น แล้วแตกตาม | · ; */
function claimedFragments(output) {
    const src = String(output || '');
    const ticks = [...src.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const base = ticks.length ? ticks.join(' | ') : salientLine(src);
    return base.split(/\s*[|·;]\s*/).map((x) => x.trim()).filter((x) => x.length >= 4 && !/^\(|ตัด|truncat/i.test(x)).slice(0, 8);
}

/** สุ่มรันซ้ำ 1 คำสั่ง (เลือกเช็ก PASS ที่ปลอดภัยและมี output ให้เทียบ) */
async function spotCheck(checks, cwd, { runner = runShell } = {}) {
    const candidates = checks.filter((c) => c.command && c.result === 'PASS' && isSafeToRerun(c.command));
    if (!candidates.length) return { ran: false, reason: 'no-safe-command' };
    const pick = candidates.find((c) => claimedFragments(c.output).length) || candidates[0];
    const res = await runner(pick.command, cwd);
    const want = claimedFragments(pick.output);
    const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
    const actual = norm(res.out);
    const hits = want.filter((f) => actual.includes(norm(f)));
    // Reviewer มักสรุปหลายบรรทัดเป็นบรรทัดเดียว (เช่น "tests 33 | pass 33 | fail 0") → เทียบทีละท่อน ผ่านเมื่อตรง ≥ 60%
    const agree = want.length ? hits.length / want.length >= 0.6 : res.code === 0;
    return { ran: true, command: pick.command, exitCode: res.code, expected: want.join(' | '), matched: `${hits.length}/${want.length}`, agree, actual: res.out.slice(-800) };
}

function saveEvidence({ label = 'review', checks, spot, assessment }) {
    try {
        fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const file = path.join(EVIDENCE_DIR, `${stamp}-${String(label).replace(/[^\w-]/g, '').slice(0, 30) || 'review'}.md`);
        const lines = [`# หลักฐานการตรวจ (${label})`, '', `สรุป: รันจริง ${assessment.withCommand}/${assessment.checks} เช็ก · probe ${assessment.probes} · FAIL ${assessment.fails}`, ''];
        for (const c of checks) {
            lines.push(`## ${c.kind === 'probe' ? 'Probe' : 'Check'}: ${c.title}`, `Command: \`${c.command || '(ไม่ได้รัน)'}\``, 'Output:', '```', c.output || '', '```', `Result: ${c.result || '-'}`, '');
        }
        if (spot && spot.ran) {
            lines.push('## สุ่มรันซ้ำโดยระบบ', `Command: \`${spot.command}\` → exit ${spot.exitCode} · ${spot.agree ? 'ตรงกับรายงาน' : 'ไม่ตรงกับรายงาน'}`, `คาดหวัง: ${spot.expected || '(exit 0)'}`, '```', spot.actual, '```');
        }
        fs.writeFileSync(file, lines.join('\n'));
        return file;
    } catch (_) {
        return null;
    }
}

/** ตรวจหลักฐานครบวงจร: ดึงเช็ก → ประเมิน → สุ่มรันซ้ำ → เก็บไฟล์ · คืนบรรทัดสรุปสำหรับแชท */
async function verifyReview(rawOutput, { cwd, label, runner } = {}) {
    const { checks } = extractEvidence(rawOutput);
    const assessment = assessEvidence(checks);
    const spot = checks.length ? await spotCheck(checks, cwd, runner ? { runner } : {}) : { ran: false, reason: 'no-evidence' };
    const file = checks.length ? saveEvidence({ label, checks, spot, assessment }) : null;
    let summary;
    if (!assessment.withCommand) {
        summary = '⚠️ **Reviewer ไม่แนบหลักฐานการรันจริง** — ผลตรวจรอบนี้ยังไม่ได้พิสูจน์';
    } else {
        const spotTxt = spot.ran ? (spot.agree ? 'สุ่มรันซ้ำตรงกับรายงาน ✅' : `⚠️ สุ่มรันซ้ำไม่ตรงกับรายงาน (\`${spot.command.slice(0, 60)}\`)`) : 'ไม่มีคำสั่งที่ปลอดภัยให้สุ่มรันซ้ำ';
        summary = `🧾 **หลักฐานการตรวจ** — รันจริง ${assessment.withCommand} เช็ก · probe ${assessment.probes}${assessment.fails ? ` · FAIL ${assessment.fails}` : ''}${assessment.unreproducible ? ` · คำสั่งย่อ/รันซ้ำไม่ได้ ${assessment.unreproducible}` : ''} · ${spotTxt}${assessment.probes ? '' : ' · ⚠️ ไม่มี probe'}${file ? ` · [ดูหลักฐาน](file://${file})` : ''}`;
    }
    return { checks, assessment, spot, file, summary };
}

module.exports = {
    EVIDENCE_DIR,
    evidenceRules,
    extractEvidence,
    cleanAnswer,
    assessEvidence,
    isSafeToRerun,
    claimedFragments,
    salientLine,
    spotCheck,
    saveEvidence,
    verifyReview
};
