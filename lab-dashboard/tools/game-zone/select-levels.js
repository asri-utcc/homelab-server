const U = require('/home/dev/projects/lab-dashboard/public/games/unblock-core.js');
const local = require(process.env.EASY_JSON || '/tmp/gz-tools/unblock-levels.json');
const hard = require(process.env.HARD_JSON || '/home/dev/.gemini/outputs/offload/unblock-hard-levels/hard-candidates.json');
const pool = [];
for (const k of Object.keys(local)) local[k].forEach((x) => pool.push({ b: x.b, m: x.m }));
hard.forEach((x) => pool.push({ b: x.b, m: x.m }));
const uniq = new Map();
pool.forEach((p) => { if (!uniq.has(p.b)) uniq.set(p.b, p); });
const all = Array.from(uniq.values());
const ham = (a, b) => { let d = 0; for (let i = 0; i < 36; i++) if (a[i] !== b[i]) d++; return d; };
const TIERS = [
  { id: 'beginner', name: 'มือใหม่', lo: 3, hi: 9, want: 20 },
  { id: 'intermediate', name: 'ฝึกฝน', lo: 10, hi: 16, want: 25 },
  { id: 'advanced', name: 'ยาก', lo: 17, hi: 25, want: 25 },
  { id: 'expert', name: 'เซียน', lo: 26, hi: 33, want: 25 },
  { id: 'legend', name: 'ตำนาน', lo: 34, hi: 99, want: 25 },
];
const out = [];
for (const t of TIERS) {
  const cands = all.filter((p) => p.m >= t.lo && p.m <= t.hi);
  // spread across the band: bucket by move count, round-robin pick with diversity
  const byM = new Map();
  cands.forEach((p) => { if (!byM.has(p.m)) byM.set(p.m, []); byM.get(p.m).push(p); });
  byM.forEach((arr) => arr.sort(() => 0.5 - ((arr.length * 7919) % 13) / 13));
  const ms = Array.from(byM.keys()).sort((a, b) => a - b);
  const chosen = [];
  for (let minHam = 14; minHam >= 4 && chosen.length < t.want; minHam -= 2) {
    let progress = true;
    while (chosen.length < t.want && progress) {
      progress = false;
      for (const m of (t.id === 'legend' ? ms.slice().reverse() : ms)) {
        if (chosen.length >= t.want) break;
        const arr = byM.get(m);
        const idx = arr.findIndex((p) => !chosen.includes(p) && chosen.every((c) => ham(c.b, p.b) >= minHam));
        if (idx >= 0) { chosen.push(arr[idx]); progress = true; }
      }
    }
  }
  // verify optimal moves with forward BFS
  const verified = [];
  for (const p of chosen) {
    const pz = U.parse(p.b);
    const sol = U.solve(pz, pz.start, 600000);
    if (!sol || sol.length !== p.m) { console.error('VERIFY FAIL', t.id, p.b, p.m, sol && sol.length); continue; }
    verified.push([p.b, p.m]);
  }
  verified.sort((a, b) => a[1] - b[1]);
  console.log(t.id.padEnd(13), verified.length, 'levels | moves', verified.map((v) => v[1]).join(','));
  out.push({ id: t.id, name: t.name, levels: verified });
}
const body = '/* unblock-levels.js — Unblock Jam level packs. Every level verified by BFS: the number is the proven minimum move count (slide one vehicle any distance = 1 move). Generated offline (hill-climb search on Agent Hub worker). */\n'
  + 'window.UnblockLevels = ' + JSON.stringify(out) + ';\n';
require('fs').writeFileSync('/home/dev/projects/lab-dashboard/public/games/unblock-levels.js', body);
console.log('total', out.reduce((s, t) => s + t.levels.length, 0));
