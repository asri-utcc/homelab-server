#!/usr/bin/env node
'use strict';
// บันทึก token ของงานที่รัน `agy -p` ตรงนอก dashboard (cron health check, คลิปรายวัน …) ลง ~/.gemini/usage-ledger.jsonl
// ให้ cost-model / cache-report เห็นการใช้ที่เดิม "มองไม่เห็น" (2026-12-04: health check 45 ครั้ง/สัปดาห์ ไม่มีตัวเลขเลย)
//
//   node scripts/record-agy-usage.js --since <ms> --model <id> [--home <HOME ของบัญชี>] [--account g1]
//        [--source cron] [--task cron.health] [--finished <ms>]
//
// เลือกบทสนทนาที่ "สร้างหลังงานเริ่ม" ในโฟลเดอร์ brain ของบัญชีนั้น (กันปนกับแชทอื่นที่รันพร้อมกัน)
// ไม่เจอ/อ่านไม่ได้ → จบเงียบๆ exit 0 (ห้ามทำให้งานหลักล้ม)

const fs = require('fs');
const os = require('os');
const path = require('path');
const tokenUsage = require('../token-usage');

const LEDGER = process.env.USAGE_LEDGER_FILE || path.join(os.homedir(), '.gemini', 'usage-ledger.jsonl');

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        if (!argv[i].startsWith('--')) continue;
        out[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    }
    return out;
}

function newConversations(brainDir, sinceMs) {
    try {
        return fs.readdirSync(brainDir)
            .map((d) => {
                const p = path.join(brainDir, d);
                try {
                    const st = fs.statSync(p);
                    return st.isDirectory() ? { id: d, born: st.birthtimeMs || st.ctimeMs, mtime: st.mtimeMs } : null;
                } catch (_) { return null; }
            })
            .filter((x) => x && x.born >= sinceMs - 2000)
            .sort((a, b) => a.born - b.born);
    } catch (_) {
        return [];
    }
}

/** ชื่อบัญชีแบบเดียวกับ ai-router.listAgyAccounts: HOME หลัก = g1, โปรไฟล์ใน ~/.agy-profiles เรียงชื่อ = g2, g3 … */
function accountIdForHome(home) {
    const main = os.homedir();
    if (!home || path.resolve(home) === path.resolve(main)) return 'g1';
    const profilesDir = path.join(main, '.agy-profiles');
    try {
        const dirs = fs.readdirSync(profilesDir, { withFileTypes: true })
            .filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort();
        const i = dirs.indexOf(path.basename(path.resolve(home)));
        if (i >= 0 && path.resolve(path.join(profilesDir, dirs[i])) === path.resolve(home)) return `g${i + 2}`;
    } catch (_) {}
    return null;
}

function record(args) {
    const since = Number(args.since) || 0;
    if (!since || !args.model) return null;
    const home = args.home || os.homedir();
    const brainDir = path.join(home, '.gemini', 'antigravity-cli', 'brain');
    const convs = newConversations(brainDir, since);
    if (!convs.length) return null;
    // งานเดียวกันอาจเปิดหลายบทสนทนา (retry) → รวมทุกบทสนทนาที่เกิดหลังเริ่มงาน
    let usage = null;
    for (const c of convs) usage = tokenUsage.mergeTokenUsages(usage, tokenUsage.readAgyTurnUsage(since, c.id, brainDir));
    if (!usage || !usage.totalTokens) return null;
    usage.model = args.model;
    const entry = {
        jobId: `ledger_${since}_${Math.random().toString(36).slice(2, 6)}`,
        source: args.source || 'script',
        task: args.task || null,
        model: args.model,
        account: accountIdForHome(home) || args.account || null,
        startedAt: since,
        finishedAt: Number(args.finished) || Date.now(),
        tokenUsage: usage
    };
    fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
    fs.appendFileSync(LEDGER, JSON.stringify(entry) + '\n');
    return entry;
}

if (require.main === module) {
    try {
        const e = record(parseArgs(process.argv.slice(2)));
        if (e && process.env.RECORD_USAGE_VERBOSE) console.log(JSON.stringify(e));
    } catch (_) {}
    process.exit(0);
}

module.exports = { record, newConversations, accountIdForHome };
