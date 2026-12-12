import { hudIconUrl, itemIconUrl, skillIconUrl, actionIconUrl } from '../js/engine/art-icons.js';
import { ITEM_LIST } from '../js/data/items.js';
import { CLASSES } from '../js/data/classes.js';

export default async function renderIcons(c, ctx) {
  const urls = [];
  for (const k of ['stats','skills','class','contracts','bag','codex','bot','forge','shop','saves']) {
    urls.push({ label: k, url: hudIconUrl(k) });
  }
  for (const k of ['atk','auto','ult','dash','hp','mp','fly','bfly']) {
    urls.push({ label: k, url: actionIconUrl(k) });
  }
  for (const it of ITEM_LIST.slice(0, 24)) {
    urls.push({ label: it.name.slice(0, 12), url: itemIconUrl(it) });
  }
  for (const cls of Object.values(CLASSES)) {
    for (const sk of cls.skills.slice(0, 3)) {
      urls.push({ label: sk.name.slice(0, 12), url: skillIconUrl(sk) });
    }
  }
  const cols = 10;
  const cell = 84;
  c.width = cols * cell;
  c.height = Math.ceil(urls.length / cols) * cell;
  ctx.fillStyle = '#142244';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = false;
  await Promise.all(urls.map((u, i) => new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const col = i % cols, row = Math.floor(i / cols);
      const x = col * cell, y = row * cell;
      ctx.strokeStyle = 'rgba(232,192,104,0.25)';
      ctx.strokeRect(x + 2, y + 2, cell - 4, cell - 4);
      ctx.drawImage(img, x + 14, y + 6, 56, 56);
      ctx.fillStyle = '#fff4d2';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(u.label, x + cell / 2, y + cell - 6);
      res();
    };
    img.src = u.url;
  })));
}
