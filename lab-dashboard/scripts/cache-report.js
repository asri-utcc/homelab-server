#!/usr/bin/env node
'use strict';
// รายงาน prompt-cache hit rate จาก audit runs (~/.gemini/audit/runs/YYYY-MM.jsonl)
// ใช้เป็น baseline ก่อน/หลังปรับ Handoff Packet และ Shared Prefix
//
//   node scripts/cache-report.js            # 2 เดือนล่าสุด
//   node scripts/cache-report.js --days 7   # 7 วันล่าสุด
//   node scripts/cache-report.js --json

const fs = require('fs');
const path = require('path');
const os = require('os');

const RUNS_DIR = path.join(process.env.AUDIT_DIR || path.join(os.homedir(), '.gemini', 'audit'), 'runs');

function parseArgs(argv) {
    const out = { days: null, json: false };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--days') out.days = Number(argv[++i]) || null;
        else if (argv[i] === '--json') out.json = true;
    }
    return out;
}

function loadRuns(days) {
    const files = fs.readdirSync(RUNS_DIR).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort();
    const picked = days ? files.slice(-Math.max(2, Math.ceil(days / 28) + 1)) : files.slice(-2);
    const since = days ? Date.now() - days * 86400000 : 0;
    const rows = [];
    for (const f of picked) {
        for (const line of fs.readFileSync(path.join(RUNS_DIR, f), 'utf8').split('\n')) {
            if (!line) continue;
            let r;
            try { r = JSON.parse(line); } catch (_) { continue; }
            if (!r.tokenUsage) continue;
            const rawT = r.startedAt || r.finishedAt || 0;
            const t = typeof rawT === 'number' ? rawT : (Date.parse(rawT) || 0);
            if (t && t < since) continue;
            rows.push(r);
        }
    }
    // งานที่รัน agy ตรงนอก dashboard (cron / คลิปรายวัน) — บันทึกโดย scripts/record-agy-usage.js
    const ledger = process.env.USAGE_LEDGER_FILE || path.join(os.homedir(), '.gemini', 'usage-ledger.jsonl');
    try {
        for (const line of fs.readFileSync(ledger, 'utf8').split('\n')) {
            if (!line) continue;
            let r;
            try { r = JSON.parse(line); } catch (_) { continue; }
            if (!r.tokenUsage || (days && r.startedAt < since)) continue;
            rows.push({ ...r, tokenUsage: { ...r.tokenUsage, source: `ledger:${r.source || 'script'}` } });
        }
    } catch (_) {}
    return rows;
}

function bucket() {
    return { n: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, costUsd: 0 };
}

function add(b, u) {
    b.n++;
    b.inputTokens += u.inputTokens || 0;
    b.cacheReadTokens += u.cacheReadTokens || 0;
    b.cacheWriteTokens += u.cacheWriteTokens || 0;
    b.outputTokens += u.outputTokens || 0;
    b.costUsd += u.costUsd || 0;
}

function hitPct(b) {
    const tot = b.inputTokens + b.cacheReadTokens + b.cacheWriteTokens;
    return tot ? (b.cacheReadTokens / tot) * 100 : 0;
}

function summarize(rows) {
    const byEngine = {};
    const byStage = {};
    let teamWithStages = 0;
    for (const r of rows) {
        const u = r.tokenUsage;
        const key = `${u.source || '?'} / ${r.isTeam ? 'team' : (r.mode || 'single')}`;
        add(byEngine[key] = byEngine[key] || bucket(), u);
        if (Array.isArray(u.stages) && u.stages.length) {
            teamWithStages++;
            for (const s of u.stages) {
                const sk = `${s.stage} / ${s.engine || '?'}`;
                add(byStage[sk] = byStage[sk] || bucket(), s);
            }
        }
    }
    return { runs: rows.length, teamWithStages, byEngine, byStage };
}

function fmt(n) { return Math.round(n).toLocaleString('en-US'); }

function printTable(title, groups) {
    console.log(`\n${title}`);
    console.log(`${'group'.padEnd(30)}${'runs'.padStart(6)}${'fresh-in/run'.padStart(14)}${'cacheRead/run'.padStart(15)}${'cacheWrite/run'.padStart(16)}${'out/run'.padStart(10)}${'hit%'.padStart(7)}`);
    const entries = Object.entries(groups).sort((a, b) => b[1].n - a[1].n);
    for (const [k, b] of entries) {
        const per = (v) => fmt(v / b.n);
        console.log(`${k.slice(0, 29).padEnd(30)}${String(b.n).padStart(6)}${per(b.inputTokens).padStart(14)}${per(b.cacheReadTokens).padStart(15)}${per(b.cacheWriteTokens).padStart(16)}${per(b.outputTokens).padStart(10)}${hitPct(b).toFixed(1).padStart(7)}`);
    }
}

function specQuality(days) {
    const file = process.env.AI_ROUTER_LOG_FILE || path.join(os.homedir(), '.gemini', 'ai-router-log.jsonl');
    const since = days ? Date.now() - days * 86400000 : 0;
    const rows = [];
    try {
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
            if (!line.includes('"spec-quality"')) continue;
            let r;
            try { r = JSON.parse(line); } catch (_) { continue; }
            if (r.event !== 'spec-quality' || Date.parse(r.ts) < since) continue;
            rows.push(r);
        }
    } catch (_) {}
    return rows;
}

function printSpecQuality(rows) {
    console.log(`\nHandoff spec quality (เฟส 2 · ${rows.length} งาน)`);
    if (!rows.length) { console.log('  ยังไม่มีข้อมูล (เริ่มเก็บตั้งแต่ 2026-12-03)'); return; }
    for (const r of rows.slice(-10)) {
        const q = r.extra || r;
        console.log(`  ${String(r.ts).slice(0, 16)}  จุดแก้ ${q.withTargets}/${q.writeTasks} · คำสั่งตรวจ ${q.withVerify}/${q.tasks}${q.vague && q.vague.length ? ` · กำกวม ${q.vague.join(',')}` : ''}${q.complete ? ' ✅' : ''}`);
    }
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    const s = summarize(loadRuns(args.days));
    if (args.json) {
        for (const g of [s.byEngine, s.byStage]) for (const b of Object.values(g)) b.hitPct = Number(hitPct(b).toFixed(2));
        console.log(JSON.stringify(s, null, 2));
        return;
    }
    console.log(`Prompt cache report · ${s.runs} runs with token usage${args.days ? ` · last ${args.days} days` : ''}`);
    printTable('By engine / mode', s.byEngine);
    if (s.teamWithStages) printTable(`Cross-team by stage (${s.teamWithStages} runs)`, s.byStage);
    else console.log('\nCross-team by stage: ยังไม่มีข้อมูล (เริ่มเก็บตั้งแต่ 2026-12-03)');
    printSpecQuality(specQuality(args.days));
}

if (require.main === module) main();

module.exports = { summarize, hitPct };
