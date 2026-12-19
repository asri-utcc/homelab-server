'use strict';
// ทดสอบตัวเก็บกวาดโปรเซสงานแชท (ใช้โปรเซสจริง ไม่เรียก AI):  node --test test/job-reaper.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const reaper = require('../job-reaper');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };
const stateOf = (pid) => { const e = reaper.readProcTable().get(pid); return e ? e.state : null; };

test('collectTree: เจอลูกหลานและสมาชิกกลุ่มที่ถูก reparent', async () => {
    const child = spawn('bash', ['-c', 'sleep 30 & sleep 30 & wait'], { detached: true, stdio: 'ignore' });
    await sleep(300);
    const tree = reaper.collectTree(reaper.readProcTable(), child.pid);
    assert.ok(tree.length >= 2, `expected >=2 descendants, got ${tree.length}`);
    reaper.killTree(child.pid, 'SIGKILL');
    await sleep(300);
    assert.equal(alive(child.pid), false);
    assert.equal(reaper.collectTree(reaper.readProcTable(), child.pid).length, 0);
});

test('sweepStopped: ฆ่าลูกที่ค้างสถานะ T หลังพ้น grace เท่านั้น', async () => {
    // ลูกที่ตัวเองสั่งหยุดตัวเอง (เหมือน claude โดน SIGTTIN)
    const child = spawn('bash', ['-c', 'sh -c "kill -STOP \\$\\$" & wait'], { detached: true, stdio: 'ignore' });
    await sleep(500);
    const stopped = reaper.collectTree(reaper.readProcTable(), child.pid).filter(reaper.isStopped);
    assert.equal(stopped.length, 1, 'ต้องมีลูกที่ถูกหยุด 1 ตัว');
    const victim = stopped[0].pid;
    const seen = new Map();
    let t = 1000;
    assert.deepEqual(reaper.sweepStopped(child.pid, seen, { now: t, graceMs: 6000 }), [], 'ครั้งแรกแค่จดเวลา');
    assert.deepEqual(reaper.sweepStopped(child.pid, seen, { now: t + 3000, graceMs: 6000 }), [], 'ยังไม่พ้น grace');
    assert.deepEqual(reaper.sweepStopped(child.pid, seen, { now: t + 6500, graceMs: 6000 }), [victim]);
    await sleep(300);
    assert.equal(alive(victim) && stateOf(victim) !== 'Z', false);
    reaper.killTree(child.pid, 'SIGKILL');
});

test('sweepStopped: ลูกที่ทำงานปกติไม่ถูกแตะ', async () => {
    const child = spawn('bash', ['-c', 'sleep 30 & wait'], { detached: true, stdio: 'ignore' });
    await sleep(300);
    const seen = new Map();
    for (const t of [0, 7000, 14000]) assert.deepEqual(reaper.sweepStopped(child.pid, seen, { now: t, graceMs: 6000 }), []);
    reaper.killTree(child.pid, 'SIGKILL');
});

test('watchJob: แม่ exit แต่ลูกถือท่อค้าง → close ยิงเองและลูกถูกเก็บ', async () => {
    const child = spawn('bash', ['-c', 'sleep 60 & echo started'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.resume(); child.stderr.resume();
    const reaps = [];
    reaper.watchJob(child, { label: 't', onReap: (i) => reaps.push(i.reason) });
    const t0 = Date.now();
    await new Promise((resolve, reject) => {
        child.once('close', resolve);
        setTimeout(() => reject(new Error('close ไม่ยิง')), 8000).unref();
    });
    assert.ok(Date.now() - t0 < 6000, 'ต้องปิดภายใน ~3 วินาทีหลัง exit');
    assert.ok(reaps.includes('orphans-after-exit'));
    await sleep(300);
    assert.equal(reaper.collectTree(reaper.readProcTable(), child.pid).length, 0, 'ไม่เหลือ sleep กำพร้า');
});

test('watchJob.turnFinished: ส่งผลลัพธ์แล้วแต่ไม่ exit → ถูกปิดหลัง grace', async () => {
    const child = spawn('bash', ['-c', 'sleep 60 & wait'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.resume(); child.stderr.resume();
    const reaps = [];
    const w = reaper.watchJob(child, { label: 't', resultGraceMs: 400, onReap: (i) => reaps.push(i.reason) });
    await sleep(200);
    w.turnFinished();
    await new Promise((resolve, reject) => {
        child.once('close', resolve);
        setTimeout(() => reject(new Error('ไม่ถูกปิด')), 8000).unref();
    });
    assert.ok(reaps.includes('hung-after-result'));
});

test('killTree: root pid <=1 ไม่ทำอะไร', () => {
    assert.deepEqual(reaper.killTree(0), []);
    assert.deepEqual(reaper.killTree(1), []);
});

test('watchJob (e2e): แม่รอลูกที่ถูกหยุด → ลูกถูกฆ่า แม่จบเอง close ยิง', { timeout: 30000 }, async () => {
    // เหมือน agy ที่รอ `timeout .. claude auth status` ซึ่งติด T ค้าง
    const child = spawn('bash', ['-c', 'sh -c "kill -STOP \\$\\$" ; echo done'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.resume(); child.stderr.resume();
    const reaps = [];
    reaper.watchJob(child, { label: 'e2e', onReap: (i) => reaps.push(i.reason) });
    const t0 = Date.now();
    await new Promise((resolve, reject) => {
        child.once('close', resolve);
        setTimeout(() => reject(new Error('ห้องไม่จบ')), 25000).unref();
    });
    assert.ok(reaps.includes('stopped-child'));
    assert.ok(Date.now() - t0 < 20000, 'ต้องจบภายใน ~10-14 วินาที');
});

test('collectTree/killTree: ข้าม zombie (Z) และ dead (X) ไม่นับเป็นโปรเซสที่ถูกฆ่า', () => {
    const table = new Map([
        [100, { pid: 100, ppid: 1, pgid: 100, state: 'S' }],
        [101, { pid: 101, ppid: 100, pgid: 100, state: 'Z' }],
        [102, { pid: 102, ppid: 100, pgid: 100, state: 'S' }],
        [103, { pid: 103, ppid: 1, pgid: 100, state: 'X' }],
        [104, { pid: 104, ppid: 102, pgid: 100, state: 'T' }]
    ]);
    const pids = reaper.collectTree(table, 100).map((p) => p.pid).sort();
    assert.deepEqual(pids, [102, 104]);
    const sent = [];
    const killed = reaper.killTree(100, 'SIGTERM', { table: () => table, kill: (pid, sig) => { sent.push([pid, sig]); } });
    assert.deepEqual(killed.sort(), [100, 102, 104]);
    assert.ok(!sent.some(([pid]) => pid === 101 || pid === 103), 'ห้ามส่งสัญญาณให้ zombie/dead');
    // root เป็น zombie → ไม่ถูกนับ
    table.get(100).state = 'Z';
    assert.ok(!reaper.killTree(100, 'SIGTERM', { table: () => table, kill: () => {} }).includes(100));
});

test('watchJob: งานจบปกติไม่กวาดซ้ำ (timer หลัง exit ถูกยกเลิกตอน close)', { timeout: 15000 }, async () => {
    const fs = require('node:fs');
    const child = spawn('bash', ['-c', 'echo hi'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.resume(); child.stderr.resume();
    let scans = 0;
    const origReaddir = fs.readdirSync;
    fs.readdirSync = function (dir, ...rest) { if (dir === '/proc') scans++; return origReaddir.call(fs, dir, ...rest); };
    try {
        reaper.watchJob(child, { label: 'normal' });
        await new Promise((resolve) => child.once('close', resolve));
        await sleep(300);
        const afterClose = scans;
        await sleep(3500); // เลย POST_EXIT_PIPE_MS (3s) ไปแล้ว
        assert.equal(scans, afterClose, 'ห้ามมีการกวาด/ฆ่าซ้ำหลัง close');
    } finally {
        fs.readdirSync = origReaddir;
    }
});
