'use strict';
/**
 * 🩺 Smart Health Tracker & Circuit Breaker (per target & per pool)
 *
 * ป้องกันการยิงซ้ำเข้าบัญชี/upstream ที่กำลังล่มหรือติด rate-limit:
 *   - CLOSED    : ปกติ อนุญาตให้ใช้งาน
 *   - OPEN      : ล้มเหลวติดกันครบเกณฑ์ หรือโดน quota/429 → ข้ามทันทีจนครบ cooldown
 *   - HALF_OPEN : ครบ cooldown แล้ว → อนุญาตให้ทดลองยิง 1 คำขอ (ผ่าน → CLOSED, พัง → OPEN + backoff)
 *
 * เก็บ rolling latency (p50/p95) และอัตราสำเร็จไว้จัดอันดับ candidate และแสดงในหน้า Admin
 */

const DEFAULT_OPTS = {
    failureThreshold: 3,
    cooldownSec: 120,
    quotaCooldownSec: 180,
    maxCooldownSec: 900,
    probeTimeoutSec: 120
};

const MAX_KEYS = 500;
const LATENCY_WINDOW = 40;

const circuits = new Map(); // key → { state, fails, openUntil, cooldownMs, lastError, lastErrAt, lastOkAt, okCount, errCount, latencies[], halfOpenProbe, halfOpenAt, halfOpenTimeoutMs }

function targetKey(cand) {
    if (!cand) return 'unknown';
    if (cand.engine === 'openai-compat') return `upstream:${cand.upstreamId || cand.account}:${cand.model}`;
    return `${cand.engine}:${cand.account}:${cand.model}`;
}

function poolKey(cand) {
    if (!cand) return null;
    if (cand.engine === 'agy') return `pool:agy:${cand.account}:${cand.pool || 'default'}`;
    if (cand.engine === 'claude') return 'pool:claude-pro';
    if (cand.engine === 'deepseek') return 'pool:deepseek';
    if (cand.engine === 'openai-compat') return `pool:upstream:${cand.upstreamId || cand.account}`;
    return null;
}

function getOrCreate(k) {
    let c = circuits.get(k);
    if (!c) {
        if (circuits.size >= MAX_KEYS) {
            const oldest = circuits.keys().next().value;
            if (oldest) circuits.delete(oldest);
        }
        c = {
            key: k, state: 'CLOSED', fails: 0, openUntil: 0, cooldownMs: 0,
            lastError: null, lastErrAt: 0, lastOkAt: 0,
            okCount: 0, errCount: 0, latencies: [],
            halfOpenProbe: false, halfOpenAt: 0, halfOpenTimeoutMs: DEFAULT_OPTS.probeTimeoutSec * 1000
        };
        circuits.set(k, c);
    }
    return c;
}

function percentile(arr, p) {
    if (!arr.length) return null;
    const sorted = arr.slice().sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[idx];
}

function checkKey(k, now = Date.now()) {
    const c = circuits.get(k);
    if (!c || c.state === 'CLOSED') return { allowed: true, state: 'CLOSED' };
    if (c.state === 'OPEN') {
        if (now >= c.openUntil) {
            c.state = 'HALF_OPEN';
            c.halfOpenProbe = false;
            c.halfOpenAt = 0;
            return { allowed: true, state: 'HALF_OPEN' };
        }
        return { allowed: false, state: 'OPEN', retryAfterMs: c.openUntil - now, reason: c.lastError };
    }
    // HALF_OPEN: ปล่อยให้ลองทีละ 1 probe พร้อม stale guard ปลดล็อกอัตโนมัติถ้า probe ค้างเกิน timeout
    if (c.halfOpenProbe) {
        const timeoutMs = c.halfOpenTimeoutMs || (DEFAULT_OPTS.probeTimeoutSec * 1000);
        if (c.halfOpenAt && now - c.halfOpenAt > timeoutMs) {
            c.halfOpenProbe = false;
            c.halfOpenAt = 0;
            return { allowed: true, state: 'HALF_OPEN' };
        }
        return { allowed: false, state: 'HALF_OPEN', retryAfterMs: 3000, reason: 'probing' };
    }
    return { allowed: true, state: 'HALF_OPEN' };
}

/** ตรวจว่า candidate นี้พร้อมให้ลองรันหรือไม่ (เช็กทั้งระดับ target และ pool) */
function isAvailable(cand, now = Date.now()) {
    const pk = poolKey(cand);
    if (pk) {
        const pr = checkKey(pk, now);
        if (!pr.allowed) return { ...pr, scope: pk };
    }
    const tk = targetKey(cand);
    const tr = checkKey(tk, now);
    if (!tr.allowed) return { ...tr, scope: tk };
    return { allowed: true, state: tr.state === 'HALF_OPEN' || (pk && checkKey(pk, now).state === 'HALF_OPEN') ? 'HALF_OPEN' : 'CLOSED' };
}

/** จองสิทธิ์ half-open probe ก่อนยิงจริง */
function markProbeStart(cand, probeTimeoutMs = DEFAULT_OPTS.probeTimeoutSec * 1000, now = Date.now()) {
    const timeoutMs = Number.isFinite(Number(probeTimeoutMs)) && Number(probeTimeoutMs) > 0
        ? Number(probeTimeoutMs)
        : DEFAULT_OPTS.probeTimeoutSec * 1000;
    for (const k of [poolKey(cand), targetKey(cand)]) {
        if (!k) continue;
        const c = circuits.get(k);
        if (c && c.state === 'HALF_OPEN') {
            c.halfOpenProbe = true;
            c.halfOpenAt = now;
            c.halfOpenTimeoutMs = timeoutMs;
        }
    }
}

/** คืนสิทธิ์ half-open probe บนทั้ง pool และ target */
function releaseProbe(cand) {
    for (const k of [poolKey(cand), targetKey(cand)]) {
        if (!k) continue;
        const c = circuits.get(k);
        if (c) {
            c.halfOpenProbe = false;
            c.halfOpenAt = 0;
        }
    }
}

function recordSuccess(cand, ms = 0) {
    const now = Date.now();
    for (const k of [targetKey(cand), poolKey(cand)]) {
        if (!k) continue;
        const c = getOrCreate(k);
        c.state = 'CLOSED';
        c.fails = 0;
        c.openUntil = 0;
        c.cooldownMs = 0;
        c.halfOpenProbe = false;
        c.halfOpenAt = 0;
        c.lastOkAt = now;
        c.okCount += 1;
        if (Number.isFinite(ms) && ms > 0) {
            c.latencies.push(Math.round(ms));
            if (c.latencies.length > LATENCY_WINDOW) c.latencies.shift();
        }
    }
}

function recordFailure(cand, err, cfgOpts = {}, now = Date.now()) {
    const opts = { ...DEFAULT_OPTS, ...(cfgOpts || {}) };
    const isQuota = Boolean(err && err.quota);
    const status = err && err.status;
    // คืนสิทธิ์ HALF_OPEN probe เสมอก่อนตัดสินใจ (รวมเคส 499/400 และ non-quota ที่อาจไม่ได้เรียก apply บน poolKey)
    releaseProbe(cand);
    // client abort (499) หรือ bad request จากฝั่งลูกค้า (400) ไม่ถือว่า upstream พัง
    if (status === 499 || status === 400) return;

    const msg = String((err && err.message) || 'error').slice(0, 240);
    const apply = (k, immediateOpen, baseSec) => {
        if (!k) return;
        const c = getOrCreate(k);
        c.halfOpenProbe = false;
        c.halfOpenAt = 0;
        c.errCount += 1;
        c.fails += 1;
        c.lastError = msg;
        c.lastErrAt = now;
        // ถ้ากำลัง OPEN อยู่แล้วและยังไม่หมด cooldown (เช่น request ที่วิ่งขนานมาพังทีหลัง) → นับสถิติอย่างเดียว ไม่เบิ้ล cooldown
        if (c.state === 'OPEN' && now < c.openUntil) return;
        const wasHalfOpen = c.state === 'HALF_OPEN' || (c.state === 'OPEN' && now >= c.openUntil);
        if (immediateOpen || c.fails >= opts.failureThreshold || wasHalfOpen) {
            const prev = wasHalfOpen ? (c.cooldownMs || 0) : 0;
            const nextMs = prev ? Math.min(opts.maxCooldownSec * 1000, prev * 2) : baseSec * 1000;
            c.state = 'OPEN';
            c.cooldownMs = nextMs;
            c.openUntil = now + nextMs;
        }
    };

    if (isQuota) {
        // quota/429 → เปิด circuit ระดับ pool ทันทีเพื่อสลับไปบัญชี/pool อื่นโดยไม่เสียเวลา
        apply(poolKey(cand), true, opts.quotaCooldownSec);
        apply(targetKey(cand), true, opts.quotaCooldownSec);
    } else {
        apply(targetKey(cand), false, opts.cooldownSec);
        // ถ้า upstream เดียวพังติดกันระดับ pool (เช่น network down) ก็เปิด circuit ระดับ upstream ด้วย
        if (cand && cand.engine === 'openai-compat') {
            apply(poolKey(cand), false, opts.cooldownSec);
        }
    }
}

/**
 * กรองและจัดลำดับ candidates ตามสุขภาพ circuit breaker:
 *   - CLOSED ขึ้นก่อน → HALF_OPEN ตามมา → OPEN ถูกข้าม (แต่คืนรายการ skipped ไว้ให้ caller รู้เหตุผล)
 */
function filterAndRank(candidates, now = Date.now()) {
    const healthy = [];
    const halfOpen = [];
    const skipped = [];
    for (const cand of candidates) {
        const st = isAvailable(cand, now);
        if (!st.allowed) {
            skipped.push({ cand, state: st.state, retryAfterMs: st.retryAfterMs, reason: st.reason });
            continue;
        }
        if (st.state === 'HALF_OPEN') halfOpen.push(cand);
        else healthy.push(cand);
    }
    return { ready: [...healthy, ...halfOpen], skipped };
}

function reset(key = null) {
    if (!key || key === '*') {
        const n = circuits.size;
        circuits.clear();
        return n;
    }
    return circuits.delete(key) ? 1 : 0;
}

function snapshot(now = Date.now()) {
    const items = [];
    let openCount = 0;
    for (const c of circuits.values()) {
        // อัปเดตสถานะแสดงผลถ้าหมดเวลา cooldown แล้ว
        const effectiveState = (c.state === 'OPEN' && now >= c.openUntil) ? 'HALF_OPEN' : c.state;
        if (effectiveState === 'OPEN') openCount += 1;
        items.push({
            key: c.key,
            state: effectiveState,
            fails: c.fails,
            openUntil: effectiveState === 'OPEN' ? c.openUntil : null,
            retryAfterSec: effectiveState === 'OPEN' ? Math.max(0, Math.ceil((c.openUntil - now) / 1000)) : 0,
            okCount: c.okCount,
            errCount: c.errCount,
            p50Ms: percentile(c.latencies, 50),
            p95Ms: percentile(c.latencies, 95),
            lastOkAt: c.lastOkAt || null,
            lastErrAt: c.lastErrAt || null,
            lastError: c.lastError
        });
    }
    items.sort((a, b) => ({ OPEN: 0, HALF_OPEN: 1, CLOSED: 2 }[a.state] - { OPEN: 0, HALF_OPEN: 1, CLOSED: 2 }[b.state]) || b.errCount - a.errCount);
    return { openCount, total: items.length, circuits: items };
}

module.exports = {
    DEFAULT_OPTS, targetKey, poolKey, isAvailable, markProbeStart, releaseProbe,
    recordSuccess, recordFailure, filterAndRank, reset, snapshot
};
