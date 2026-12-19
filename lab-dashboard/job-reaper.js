'use strict';
// เก็บกวาดโปรเซสของงานแชท AI (claude / agy) ไม่ให้ห้องค้างเพราะโปรเซสลูก
//  - โปรเซสลูกที่ติดสถานะ T (ถูก TTY สั่งหยุด เช่น `timeout .. claude auth status`) → SIGKILL
//  - งานจบแล้ว (exit / result) แต่ลูกหลานยังถือท่อ stdout ค้าง → ปิดท่อ + ฆ่าทั้งกลุ่ม
//  - abort ต้องฆ่าทั้งกลุ่มโปรเซส ไม่ใช่แค่ตัวแม่
const fs = require('fs');

const SWEEP_MS = 4000;
const STOPPED_GRACE_MS = 6000;
const POST_EXIT_PIPE_MS = 3000;
const POST_RESULT_GRACE_MS = 20000;

// อ่านตารางโปรเซสจาก /proc → Map<pid, {pid, ppid, pgid, state}>
function readProcTable() {
    const table = new Map();
    let names = [];
    try { names = fs.readdirSync('/proc'); } catch (_) { return table; }
    for (const n of names) {
        if (!/^\d+$/.test(n)) continue;
        try {
            const raw = fs.readFileSync(`/proc/${n}/stat`, 'utf8');
            const close = raw.lastIndexOf(')');
            if (close < 0) continue;
            const f = raw.slice(close + 2).split(' ');
            table.set(Number(n), { pid: Number(n), ppid: Number(f[1]), pgid: Number(f[2]), state: f[0] });
        } catch (_) {}
    }
    return table;
}

// ลูกหลานทั้งหมดของ rootPid + สมาชิกกลุ่มโปรเซส pgid (กันตัวที่ถูก reparent ไป init หลุดจากต้นไม้)
function collectTree(table, rootPid, { includeGroup = true } = {}) {
    const out = new Map();
    const kids = new Map();
    for (const p of table.values()) {
        if (!kids.has(p.ppid)) kids.set(p.ppid, []);
        kids.get(p.ppid).push(p);
    }
    const stack = [rootPid];
    while (stack.length) {
        const pid = stack.pop();
        for (const k of kids.get(pid) || []) {
            if (out.has(k.pid)) continue;
            out.set(k.pid, k);
            stack.push(k.pid);
        }
    }
    if (includeGroup) {
        for (const p of table.values()) {
            if (p.pgid === rootPid && p.pid !== rootPid) out.set(p.pid, p);
        }
    }
    // zombie/dead ฆ่าซ้ำไม่ได้ผล แต่ kill() ยัง "สำเร็จ" → ห้ามนับเป็นลูกหลานที่ยังมีชีวิต
    for (const [pid, p] of out) if (isDead(p)) out.delete(pid);
    out.delete(rootPid);
    return [...out.values()];
}

function isDead(p) {
    return p.state === 'Z' || p.state === 'X' || p.state === 'x';
}

function isStopped(p) {
    return p.state === 'T' || p.state === 't';
}

function safeKill(kill, pid, sig) {
    try { kill(pid, sig); return true; } catch (_) { return false; }
}

// ฆ่าทั้งต้นไม้ (ลูกก่อน แม่ทีหลัง) + ทั้งกลุ่มถ้าแม่เป็น group leader (spawn detached)
function killTree(rootPid, sig = 'SIGTERM', { table = readProcTable, kill = process.kill.bind(process) } = {}) {
    if (!rootPid || rootPid <= 1) return [];
    const t = table();
    const victims = collectTree(t, rootPid);
    const killed = [];
    for (const p of victims.reverse()) if (safeKill(kill, p.pid, sig)) killed.push(p.pid);
    const root = t.get(rootPid);
    if (root && !isDead(root)) {
        if (root.pgid === rootPid) safeKill(kill, -rootPid, sig);
        if (safeKill(kill, rootPid, sig)) killed.push(rootPid);
    }
    // ตัวที่ถูกหยุดอยู่ไม่รับ SIGTERM จนกว่าจะ continue
    if (sig !== 'SIGKILL') for (const p of victims) if (isStopped(p)) safeKill(kill, p.pid, 'SIGCONT');
    return killed;
}

// กวาดหา "ลูกหลานที่ค้างสถานะ T" ของ rootPid; firstSeen เก็บเวลาที่เห็นครั้งแรกเพื่อรอ grace
function sweepStopped(rootPid, firstSeen, { now = Date.now(), graceMs = STOPPED_GRACE_MS, table = readProcTable, kill = process.kill.bind(process) } = {}) {
    const victims = collectTree(table(), rootPid);
    const alive = new Set();
    const killed = [];
    for (const p of victims) {
        if (!isStopped(p)) { firstSeen.delete(p.pid); continue; }
        alive.add(p.pid);
        if (!firstSeen.has(p.pid)) { firstSeen.set(p.pid, now); continue; }
        if (now - firstSeen.get(p.pid) >= graceMs) {
            if (safeKill(kill, p.pid, 'SIGKILL')) killed.push(p.pid);
            firstSeen.delete(p.pid);
        }
    }
    for (const pid of [...firstSeen.keys()]) if (!alive.has(pid)) firstSeen.delete(pid);
    return killed;
}

// ผูกกับ child ที่ spawn มา: คืน { turnFinished(), stop() }
//  onReap(info) ถูกเรียกเมื่อมีการฆ่า เพื่อ log/ใส่ timeline
function watchJob(child, { label = 'job', onReap = () => {}, resultGraceMs = POST_RESULT_GRACE_MS } = {}) {
    const firstSeen = new Map();
    let finished = false;
    let resultTimer = null;
    const pid = child.pid;

    const sweep = setInterval(() => {
        if (finished || !pid) return;
        try {
            const killed = sweepStopped(pid, firstSeen);
            if (killed.length) onReap({ reason: 'stopped-child', pids: killed, label });
        } catch (_) {}
    }, SWEEP_MS);
    sweep.unref();

    const cleanup = () => {
        finished = true;
        clearInterval(sweep);
        if (resultTimer) clearTimeout(resultTimer);
    };

    // process จบแล้ว: ฆ่าลูกหลานที่เหลือ แล้วปิดท่อที่ลูกหลานถืออยู่เพื่อให้ 'close' ยิง
    let postExitTimer = null;
    child.once('exit', () => {
        cleanup();
        const left = pid ? killTree(pid, 'SIGTERM') : [];
        if (left.length) onReap({ reason: 'orphans-after-exit', pids: left, label });
        postExitTimer = setTimeout(() => {
            postExitTimer = null;
            if (pid) killTree(pid, 'SIGKILL');
            for (const s of [child.stdout, child.stderr]) {
                try { if (s && !s.destroyed) s.destroy(); } catch (_) {}
            }
        }, POST_EXIT_PIPE_MS);
        postExitTimer.unref();
    });
    child.once('close', () => {
        cleanup();
        // ปิดปกติและไม่เหลือลูกหลาน → ไม่ต้องยิง SIGKILL ซ้ำ; ถ้ายังเหลือ (ไม่ถือท่อ) ให้ timer ทำงานต่อ
        if (postExitTimer && (!pid || collectTree(readProcTable(), pid).length === 0)) {
            clearTimeout(postExitTimer);
            postExitTimer = null;
        }
    });

    return {
        // claude ส่ง event `result` แล้วแต่ยังไม่ exit → รอ grace แล้วปิดทั้งกลุ่ม
        turnFinished() {
            if (finished || resultTimer || !pid) return;
            resultTimer = setTimeout(() => {
                if (finished) return;
                const killed = killTree(pid, 'SIGTERM');
                onReap({ reason: 'hung-after-result', pids: killed, label });
                setTimeout(() => { if (!finished) killTree(pid, 'SIGKILL'); }, 3000).unref();
            }, resultGraceMs);
            resultTimer.unref();
        },
        stop: cleanup
    };
}

module.exports = {
    readProcTable,
    collectTree,
    isStopped,
    killTree,
    sweepStopped,
    watchJob,
    SWEEP_MS,
    STOPPED_GRACE_MS
};
