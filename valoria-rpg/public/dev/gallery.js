import { getCharacterSheet, lookForClass, FW, FH } from '../js/engine/art-chars.js';
const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'chars';
const Z = Number(params.get('z') || 3);
const c = document.getElementById('c');
const ctx = c.getContext('2d');
async function run() {
  if (mode === 'chars') {
    const classes = ['swordsman','mage','ranger','assassin','cleric','spellblade'];
    const pals = {
      swordsman: { cloak: '#c43232', armor: '#96a2b4', trim: '#ebc055', hair: '#4a3220', skin: '#f2caa2' },
      mage: { cloak: '#2c5ec4', armor: '#25213d', trim: '#78dbff', hair: '#dce3f5', skin: '#f5d6bc' },
      ranger: { cloak: '#2c7a47', armor: '#61462c', trim: '#c7e06c', hair: '#754c29', skin: '#f0caa2' },
      assassin: { cloak: '#452363', armor: '#1c1a29', trim: '#e65588', hair: '#1d1b29', skin: '#ecc8aa' },
      cleric: { cloak: '#ebe3cf', armor: '#d4ac54', trim: '#5ebeff', hair: '#edd082', skin: '#f7d9be' },
      spellblade: { cloak: '#1d7585', armor: '#3b4c5e', trim: '#f7c952', hair: '#2e4559', skin: '#f1cba6' }
    };
    const cols = 14;
    c.width = cols * FW * Z; c.height = classes.length * 3 * FH * Z;
    ctx.imageSmoothingEnabled = false;
    classes.forEach((cid, row) => {
      const sheet = getCharacterSheet(lookForClass(cid, pals[cid]));
      ['down','side','up'].forEach((dir, di) => {
        sheet.frames[dir].forEach((fr, i) => {
          ctx.drawImage(fr, i * FW * Z, (row * 3 + di) * FH * Z, FW * Z, FH * Z);
        });
      });
    });
  } else if (window.galleryModes && window.galleryModes[mode]) {
    await window.galleryModes[mode](c, ctx, Z, params);
  } else {
    const mod = await import(`./gallery-${mode}.js?v=${Date.now()}`);
    await mod.default(c, ctx, Z, params);
  }
  document.title = 'ready';
}
run().catch((e) => { document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88">${e.stack}</pre>`); document.title = 'error'; console.error(e); });
