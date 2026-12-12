import { MONSTER_LIST } from '../js/data/monsters.js';
import { getMonsterSprite } from '../js/engine/art-monsters.js';

export default async function renderMonsters(c, ctx, Z) {
  // Show 1 representative per shape + all bosses/minibosses (first 36)
  const picks = [];
  const seen = new Set();
  for (const m of MONSTER_LIST) {
    const key = `${m.shape}_${m.tier === 'boss' ? 'b' : 'n'}`;
    if (!seen.has(key) || m.tier === 'boss') {
      seen.add(key);
      picks.push(m);
    }
  }
  const cols = 6;
  const cellW = 140;
  const cellH = 140;
  const rows = Math.ceil(picks.length / cols);
  c.width = cols * cellW;
  c.height = rows * cellH;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#2d4636';
  ctx.fillRect(0, 0, c.width, c.height);

  picks.forEach((m, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ox = col * cellW;
    const oy = row * cellH;
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.strokeRect(ox + 0.5, oy + 0.5, cellW - 1, cellH - 1);
    const sp = getMonsterSprite(m);
    const fr = sp.frames[0];
    const sc = Math.min((cellW - 16) / fr.width, (cellH - 34) / fr.height, 2);
    const dw = Math.round(fr.width * sc);
    const dh = Math.round(fr.height * sc);
    ctx.drawImage(fr, ox + Math.round((cellW - dw) / 2), oy + cellH - 24 - dh, dw, dh);
    ctx.fillStyle = m.tier === 'boss' ? '#ffe066' : '#ffffff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`#${m.num} ${m.name.slice(0, 18)}`, ox + cellW / 2, oy + cellH - 7);
  });
}
