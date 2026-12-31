// Generate printable practice items from BrightSpeak's own math skill generators.
// usage: node bs-gen.js <brightspeak-root> '{"M4.time":6,"M3.pattern10":6}' [seed]
const path = require('path');
const root = process.argv[2];
const want = JSON.parse(process.argv[3] || '{}');
const seed = Number(process.argv[4] || Date.now() % 1e9);
const { makeRng } = require(path.join(root, 'lib/subjects/math/kit'));
const { SKILL_MAP } = require(path.join(root, 'lib/subjects/math/skills'));
const out = {};
for (const [id, n] of Object.entries(want)) {
  const s = SKILL_MAP.get(id);
  if (!s) continue;
  const r = makeRng(seed + id.length * 7919);
  const items = []; const seen = new Set();
  for (let i = 0; i < n * 6 && items.length < n; i++) {
    let p; try { p = s.gen(r); } catch (e) { continue; }
    if (!p || seen.has(p.sig)) continue;
    seen.add(p.sig);
    items.push({ th: p.th, expr: p.expr || null, visual: p.visual || null,
      choices: (p.choices || []).map((c) => (typeof c === 'object' ? (c.label ?? c.text ?? c.value ?? JSON.stringify(c)) : c)),
      answer: typeof p.answer === 'object' ? JSON.stringify(p.answer) : p.answer,
      explain: p.explain ? p.explain.th : null });
  }
  out[id] = { title: s.title.th, std: s.std || '', level: s.level, items };
}
process.stdout.write(JSON.stringify(out));
