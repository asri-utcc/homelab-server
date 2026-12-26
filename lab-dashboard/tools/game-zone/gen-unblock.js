const U = require('/home/dev/projects/lab-dashboard/public/games/unblock-core.js');
const S = 6;
const BANDS = [
  { id: 'easy', lo: 3, hi: 8, want: 30 },
  { id: 'medium', lo: 9, hi: 15, want: 30 },
  { id: 'hard', lo: 16, hi: 24, want: 30 },
  { id: 'expert', lo: 25, hi: 99, want: 30 },
];
const found = { easy: [], medium: [], hard: [], expert: [] };
const seenBoards = new Set();
let seed = Number(process.argv[2] || 12345) >>> 0;
const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (n) => Math.floor(rand() * n);

function randomBoard() {
  const g = new Array(36).fill('.');
  const ac = ri(4);
  g[2 * 6 + ac] = 'A'; g[2 * 6 + ac + 1] = 'A';
  const n = 6 + ri(8); // 6..13 extra vehicles
  let letter = 66; // 'B'
  for (let k = 0; k < n && letter <= 90; k++) {
    for (let t = 0; t < 40; t++) {
      const len = rand() < 0.72 ? 2 : 3;
      const horiz = rand() < 0.5;
      const r = horiz ? ri(6) : ri(6 - len + 1);
      const c = horiz ? ri(6 - len + 1) : ri(6);
      if (horiz && r === 2) continue;
      let ok = true;
      const cells = [];
      for (let i = 0; i < len; i++) {
        const idx = horiz ? r * 6 + c + i : (r + i) * 6 + c;
        if (g[idx] !== '.') { ok = false; break; }
        cells.push(idx);
      }
      if (!ok) continue;
      const ch = String.fromCharCode(letter++);
      cells.forEach((i) => { g[i] = ch; });
      break;
    }
  }
  return g.join('');
}

function relabel(board) {
  // A stays; others renamed B.. in reading order for stable colors
  const map = { A: 'A', '.': '.', x: 'x' };
  let next = 66;
  return Array.from(board).map((ch) => {
    if (!(ch in map)) map[ch] = String.fromCharCode(next++);
    return map[ch];
  }).join('');
}

function analyse(board) {
  const pz = U.parse(board);
  const all = new Map();
  const startKey = U.key(pz.start);
  all.set(startKey, pz.start);
  let frontier = [pz.start];
  while (frontier.length) {
    const nxt = [];
    for (const s of frontier) for (const nb of U.neighbors(pz, s)) {
      const k = U.key(nb.state);
      if (all.has(k)) continue;
      all.set(k, nb.state);
      if (all.size > 150000) return null;
      nxt.push(nb.state);
    }
    frontier = nxt;
  }
  const dist = new Map();
  let q = [];
  all.forEach((s, k) => { if (U.isSolved(pz, s)) { dist.set(k, 0); q.push(s); } });
  if (!q.length) return null;
  let d = 0;
  let far = q;
  while (q.length) {
    const nq = [];
    for (const s of q) for (const nb of U.neighbors(pz, s)) {
      const k = U.key(nb.state);
      if (dist.has(k)) continue;
      dist.set(k, d + 1);
      nq.push(nb.state);
    }
    if (nq.length) { d++; far = nq; }
    q = nq;
  }
  // among farthest states prefer the one where A is furthest left (looks harder)
  far.sort((a, b) => a[0] - b[0]);
  return { pz, maxDist: d, state: far[0], comp: all.size };
}

const t0 = Date.now();
const budget = Number(process.argv[3] || 170) * 1000;
let tries = 0;
const hist = {};
while (Date.now() - t0 < budget) {
  if (BANDS.every((b) => found[b.id].length >= b.want)) break;
  tries++;
  const res = analyse(randomBoard());
  if (!res || res.maxDist < 3) continue;
  hist[res.maxDist] = (hist[res.maxDist] || 0) + 1;
  const band = BANDS.find((b) => res.maxDist >= b.lo && res.maxDist <= b.hi);
  if (!band || found[band.id].length >= band.want) continue;
  const board = relabel(U.serialize(res.pz, res.state));
  if (seenBoards.has(board)) continue;
  // verify optimal with forward BFS from the puzzle itself
  const pz2 = U.parse(board);
  const sol = U.solve(pz2, pz2.start);
  if (!sol || sol.length !== res.maxDist) { console.error('mismatch', board, sol && sol.length, res.maxDist); continue; }
  seenBoards.add(board);
  found[band.id].push({ b: board, m: res.maxDist, n: pz2.vehicles.length });
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log('tries', tries, 'time', secs + 's');
console.log('maxDist histogram', JSON.stringify(hist));
for (const b of BANDS) {
  found[b.id].sort((x, y) => x.m - y.m || x.n - y.n);
  console.log(b.id, found[b.id].length, 'levels, moves:', found[b.id].map((x) => x.m).join(','));
}
require('fs').writeFileSync('/tmp/gz-tools/unblock-levels.json', JSON.stringify(found));
