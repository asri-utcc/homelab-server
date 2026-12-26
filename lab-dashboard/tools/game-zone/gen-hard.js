// Parallel hill-climbing generator for hard Rush Hour (6x6) puzzles.
// Each worker thread mutates layouts, keeps the farthest-from-solved state of
// each component, and reports every distinct puzzle with optimal >= MIN_KEEP.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');
const fs = require('fs');
const path = require('path');

const S = 6;
const MIN_KEEP = 14;

function analyse(vehs) {
  // vehs: [{len, horiz, fixed, pos}] with vehs[0] = A
  const n = vehs.length;
  const P = new Float64Array(n);
  for (let i = 0; i < n; i++) P[i] = Math.pow(8, i);
  const enc = (st) => { let k = 0; for (let i = 0; i < n; i++) k += st[i] * P[i]; return k; };
  const start = vehs.map((v) => v.pos);
  const all = new Map();
  all.set(enc(start), start);
  const occ = new Int8Array(36);
  const fillOcc = (st) => {
    occ.fill(-1);
    for (let i = 0; i < n; i++) {
      const v = vehs[i];
      for (let k = 0; k < v.len; k++) occ[v.horiz ? v.fixed * 6 + st[i] + k : (st[i] + k) * 6 + v.fixed] = i;
    }
  };
  const nbrs = (st, cb) => {
    fillOcc(st);
    for (let i = 0; i < n; i++) {
      const v = vehs[i];
      const at = v.horiz ? (p) => v.fixed * 6 + p : (p) => p * 6 + v.fixed;
      for (let p = st[i] - 1; p >= 0 && occ[at(p)] === -1; p--) { const ns = st.slice(); ns[i] = p; cb(ns); }
      for (let p = st[i] + 1; p + v.len - 1 < 6 && occ[at(p + v.len - 1)] === -1; p++) { const ns = st.slice(); ns[i] = p; cb(ns); }
    }
  };
  let frontier = [start];
  while (frontier.length) {
    const nx = [];
    for (const s of frontier) nbrs(s, (ns) => { const k = enc(ns); if (!all.has(k)) { all.set(k, ns); nx.push(ns); } });
    if (all.size > 220000) return null;
    frontier = nx;
  }
  const goal = 6 - vehs[0].len;
  const dist = new Map();
  let q = [];
  all.forEach((s, k) => { if (s[0] === goal) { dist.set(k, 0); q.push(s); } });
  if (!q.length) return null;
  let d = 0;
  let far = q;
  while (q.length) {
    const nq = [];
    for (const s of q) nbrs(s, (ns) => { const k = enc(ns); if (!dist.has(k)) { dist.set(k, d + 1); nq.push(ns); } });
    if (nq.length) { d++; far = nq; }
    q = nq;
  }
  far.sort((a, b) => a[0] - b[0]);
  return { maxDist: d, state: far[0], comp: all.size };
}

function boardOf(vehs, state) {
  const g = new Array(36).fill('.');
  vehs.forEach((v, i) => {
    const ch = i === 0 ? 'A' : String.fromCharCode(65 + i);
    for (let k = 0; k < v.len; k++) g[v.horiz ? v.fixed * 6 + state[i] + k : (state[i] + k) * 6 + v.fixed] = ch;
  });
  // relabel in reading order
  const map = { A: 'A', '.': '.' };
  let next = 66;
  return g.map((ch) => { if (!(ch in map)) map[ch] = String.fromCharCode(next++); return map[ch]; }).join('');
}

function runWorker({ seed, seconds }) {
  let s = seed >>> 0;
  const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ri = (k) => Math.floor(rand() * k);
  const occOf = (vehs) => {
    const o = new Int8Array(36).fill(-1);
    vehs.forEach((v, i) => { for (let k = 0; k < v.len; k++) o[v.horiz ? v.fixed * 6 + v.pos + k : (v.pos + k) * 6 + v.fixed] = i; });
    return o;
  };
  const tryAdd = (vehs) => {
    const o = occOf(vehs);
    for (let t = 0; t < 40; t++) {
      const len = rand() < 0.7 ? 2 : 3;
      const horiz = rand() < 0.5;
      const fixed = ri(6);
      const pos = ri(6 - len + 1);
      if (horiz && fixed === vehs[0].fixed) continue;
      let ok = true;
      for (let k = 0; k < len; k++) if (o[horiz ? fixed * 6 + pos + k : (pos + k) * 6 + fixed] !== -1) { ok = false; break; }
      if (!ok) continue;
      vehs.push({ len, horiz, fixed, pos });
      return true;
    }
    return false;
  };
  const randomLayout = () => {
    const vehs = [{ len: 2, horiz: true, fixed: 2, pos: ri(4) }];
    const n = 8 + ri(6);
    for (let i = 0; i < n; i++) tryAdd(vehs);
    return vehs;
  };
  const mutate = (base) => {
    const vehs = base.map((v) => ({ ...v }));
    const op = rand();
    if (op < 0.3 && vehs.length > 4) vehs.splice(1 + ri(vehs.length - 1), 1);
    else if (op < 0.6) tryAdd(vehs);
    else {
      const i = 1 + ri(vehs.length - 1);
      if (i < vehs.length) { vehs.splice(i, 1); tryAdd(vehs); }
    }
    if (rand() < 0.25) tryAdd(vehs);
    return vehs;
  };
  const results = new Map();
  const deadline = Date.now() + seconds * 1000;
  let evals = 0;
  while (Date.now() < deadline) {
    let cur = randomLayout();
    let res = analyse(cur);
    evals++;
    if (!res) continue;
    let curScore = res.maxDist;
    cur = cur.map((v, i) => ({ ...v, pos: res.state[i] }));
    let stale = 0;
    while (stale < 350 && Date.now() < deadline) {
      const cand = mutate(cur);
      const r = analyse(cand);
      evals++;
      if (!r) { stale++; continue; }
      if (r.maxDist >= MIN_KEEP) {
        const placed = cand.map((v, i) => ({ ...v, pos: r.state[i] }));
        const b = boardOf(placed, r.state);
        if (!results.has(b)) results.set(b, { b, m: r.maxDist, n: cand.length, comp: r.comp });
      }
      if (r.maxDist >= curScore) {
        if (r.maxDist > curScore) stale = 0; else stale++;
        curScore = r.maxDist;
        cur = cand.map((v, i) => ({ ...v, pos: r.state[i] }));
      } else stale++;
    }
  }
  parentPort.postMessage({ results: Array.from(results.values()), evals });
}

if (!isMainThread) {
  runWorker(workerData);
} else {
  const seconds = Number(process.env.GEN_SECONDS || 300);
  const threads = Math.max(1, Math.min(10, os.cpus().length - 2));
  const outDir = process.env.LAB_OUT_DIR || '.';
  console.log(`LAB_PROGRESS 5 starting ${threads} threads for ${seconds}s`);
  let done = 0;
  const merged = new Map();
  let evals = 0;
  const t0 = Date.now();
  const tick = setInterval(() => {
    const pct = Math.min(95, 5 + Math.round(((Date.now() - t0) / 1000 / seconds) * 90));
    console.log(`LAB_PROGRESS ${pct} searching...`);
  }, 15000);
  for (let i = 0; i < threads; i++) {
    const w = new Worker(__filename, { workerData: { seed: 0x9e3779b9 * (i + 1) + 20261227, seconds } });
    w.on('message', (msg) => {
      evals += msg.evals;
      msg.results.forEach((r) => { if (!merged.has(r.b) || merged.get(r.b).m < r.m) merged.set(r.b, r); });
    });
    w.on('error', (e) => console.error('worker error', e));
    w.on('exit', () => {
      done++;
      if (done === threads) {
        clearInterval(tick);
        const arr = Array.from(merged.values()).sort((a, b) => b.m - a.m);
        const hist = {};
        arr.forEach((r) => { hist[r.m] = (hist[r.m] || 0) + 1; });
        console.log('evals', evals, 'distinct', arr.length, 'hist', JSON.stringify(hist));
        fs.writeFileSync(path.join(outDir, 'hard-candidates.json'), JSON.stringify(arr));
        console.log('LAB_PROGRESS 100 done');
      }
    });
  }
}
