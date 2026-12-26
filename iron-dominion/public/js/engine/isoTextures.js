// Procedural canvas textures for the grounded isometric renderer:
// glows, smoke, flames, ground rings, contact shadows, grass tufts, crates, team banners, bridge planks.
import * as THREE from '../../vendor/three/three.module.min.js';

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(c, { srgb = false, repeat = false, mips = true } = {}) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = mips;
  tex.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeGlowTexture() {
  const c = canvas(64);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return toTexture(c);
}

export function makeSmokeTexture() {
  const c = canvas(128);
  const g = c.getContext('2d');
  const r = rng(77);
  for (let i = 0; i < 26; i++) {
    const x = 34 + r() * 60;
    const y = 34 + r() * 60;
    const rad = 14 + r() * 26;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    const v = 200 + Math.floor(r() * 55);
    grd.addColorStop(0, `rgba(${v},${v},${v},0.32)`);
    grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  return toTexture(c);
}

export function makeFlameTexture() {
  const c = canvas(64, 128);
  const g = c.getContext('2d');
  const layers = [
    ['rgba(255,90,20,0.55)', 30, 120],
    ['rgba(255,150,40,0.75)', 22, 100],
    ['rgba(255,225,130,0.9)', 12, 70]
  ];
  for (const [col, w, h] of layers) {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(32, 128 - h);
    g.bezierCurveTo(32 + w * 0.2, 128 - h * 0.62, 32 + w, 128 - h * 0.35, 32 + w * 0.62, 124);
    g.quadraticCurveTo(32, 130, 32 - w * 0.62, 124);
    g.bezierCurveTo(32 - w, 128 - h * 0.35, 32 - w * 0.2, 128 - h * 0.62, 32, 128 - h);
    g.fill();
  }
  // soften
  const tmp = canvas(64, 128);
  const t = tmp.getContext('2d');
  t.filter = 'blur(2px)';
  t.drawImage(c, 0, 0);
  return toTexture(tmp);
}

// Thin luminous ring (selection / march target / clash). Drawn white; tinted per instance.
export function makeRingTexture(thickness = 0.1, glow = 0.16) {
  const c = canvas(128);
  const g = c.getContext('2d');
  const R = 60;
  const grd = g.createRadialGradient(64, 64, R * (1 - thickness - glow), 64, 64, R);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(glow / (thickness + glow) * 0.9, 'rgba(255,255,255,0.35)');
  grd.addColorStop(0.86, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(64, 64, R, 0, Math.PI * 2);
  g.fill();
  return toTexture(c);
}

// Dashed rotating ring for build/range zones
export function makeDashRingTexture() {
  const c = canvas(256);
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 5;
  const n = 36;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    g.beginPath();
    g.arc(128, 128, 120, a0, a0 + (Math.PI * 2 / n) * 0.55);
    g.stroke();
  }
  return toTexture(c);
}

// Soft contact shadow: round blob (units/trees) or rounded square (building footprints)
export function makeBlobTexture(square = false) {
  const c = canvas(128);
  const g = c.getContext('2d');
  if (!square) {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 62);
    grd.addColorStop(0, 'rgba(0,0,0,0.85)');
    grd.addColorStop(0.5, 'rgba(0,0,0,0.55)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  } else {
    g.filter = 'blur(10px)';
    g.fillStyle = 'rgba(0,0,0,0.9)';
    g.beginPath();
    g.roundRect(22, 22, 84, 84, 18);
    g.fill();
  }
  return toTexture(c);
}

export function makeFootprintTexture() {
  const c = canvas(128);
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.fillRect(6, 6, 116, 116);
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 6;
  g.strokeRect(6, 6, 116, 116);
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    g.beginPath(); g.moveTo(6 + i * 29, 6); g.lineTo(6 + i * 29, 122); g.stroke();
    g.beginPath(); g.moveTo(6, 6 + i * 29); g.lineTo(122, 6 + i * 29); g.stroke();
  }
  return toTexture(c);
}

// Grass tufts & wildflowers (anchored at the base centre). variant: 0 lush, 1 dry seed-heads, 2 flowers
export function makeTuftTexture(variant = 0, theme = 'temperate') {
  const c = canvas(64);
  const g = c.getContext('2d');
  const r = rng(1000 + variant * 31 + theme.length);
  const palettes = {
    temperate: [['#22361a', '#3f5a26', '#66803c'], ['#3a4220', '#5f6634', '#8c8a58'], ['#22361a', '#3c5624', '#5e7a38']],
    autumn: [['#3e3418', '#6e5828', '#9a7c40'], ['#4a3820', '#7a5a30', '#a8844c'], ['#3a3418', '#605428', '#8a7438']],
    desert: [['#4e4626', '#7a6c44', '#a89870'], ['#5a4e2c', '#86744a', '#b4a274'], ['#464626', '#6c6a3c', '#94905e']],
    tundra: [['#38443e', '#66746c', '#a8b4b2'], ['#44443c', '#74746a', '#b0b0a6'], ['#38443e', '#66786c', '#a2b0aa']]
  };
  const [dark, mid, light] = (palettes[theme] || palettes.temperate)[variant];
  const blades = variant === 1 ? 22 : 30;
  for (let i = 0; i < blades; i++) {
    const bx = 32 + (r() - 0.5) * 30;
    const h = 22 + r() * (variant === 1 ? 36 : 28);
    const lean = (r() - 0.5) * 26;
    const grd = g.createLinearGradient(0, 64, 0, 64 - h);
    grd.addColorStop(0, dark);
    grd.addColorStop(0.55, mid);
    grd.addColorStop(1, light);
    g.strokeStyle = grd;
    g.lineWidth = 1.4 + r() * 1.6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(bx, 63);
    g.quadraticCurveTo(bx + lean * 0.3, 63 - h * 0.6, bx + lean, 63 - h);
    g.stroke();
    if (variant === 1 && r() < 0.45) {
      g.fillStyle = light;
      g.beginPath();
      g.ellipse(bx + lean, 63 - h, 1.6, 4, lean * 0.02, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (variant === 2) {
    const flowerCols = theme === 'tundra' ? ['#dfe4ee', '#b8c4da'] : ['#d8c85a', '#e6e2d0', '#c4687e'];
    for (let i = 0; i < 6; i++) {
      g.fillStyle = flowerCols[Math.floor(r() * flowerCols.length)];
      g.beginPath();
      g.arc(32 + (r() - 0.5) * 30, 30 + r() * 22, 1.6 + r() * 1.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  return toTexture(c);
}

export function makeCrateTexture() {
  const c = canvas(96);
  const g = c.getContext('2d');
  // iso box: top diamond + left/right faces
  const cx = 48, top = 18, w = 34, h = 17, depth = 34;
  const face = (pts, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    g.fill();
    g.strokeStyle = '#3a2410';
    g.lineWidth = 2;
    g.stroke();
  };
  face([[cx, top], [cx + w, top + h], [cx, top + 2 * h], [cx - w, top + h]], '#c08a4a');
  face([[cx - w, top + h], [cx, top + 2 * h], [cx, top + 2 * h + depth], [cx - w, top + h + depth]], '#9a6630');
  face([[cx + w, top + h], [cx, top + 2 * h], [cx, top + 2 * h + depth], [cx + w, top + h + depth]], '#7a4e22');
  g.strokeStyle = '#f0c65a';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(cx - w, top + h + depth * 0.5); g.lineTo(cx, top + 2 * h + depth * 0.5); g.lineTo(cx + w, top + h + depth * 0.5);
  g.stroke();
  g.fillStyle = '#ffe9a0';
  g.font = 'bold 18px serif';
  g.textAlign = 'center';
  g.fillText('★', cx, top + h + 6);
  return toTexture(c);
}

// Waving team banner on a lacquered pole (anchored at pole base)
export function makeBannerTexture(hex = '#c0392b', accent = '#f4d78d') {
  const c = canvas(64, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#3b2716';
  g.fillRect(14, 8, 4, 118);
  g.fillStyle = accent;
  g.beginPath();
  g.arc(16, 8, 4, 0, Math.PI * 2);
  g.fill();
  // cloth with a gentle wave
  g.fillStyle = hex;
  g.beginPath();
  g.moveTo(18, 14);
  for (let x = 18; x <= 58; x += 4) g.lineTo(x, 14 + Math.sin((x - 18) * 0.16) * 4);
  for (let x = 58; x >= 18; x -= 4) g.lineTo(x, 52 + Math.sin((x - 18) * 0.16) * 4 + (x > 46 ? (x - 46) * 0.6 : 0));
  g.closePath();
  g.fill();
  const shade = g.createLinearGradient(18, 0, 58, 0);
  shade.addColorStop(0, 'rgba(0,0,0,0.25)');
  shade.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  shade.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = shade;
  g.fill();
  g.strokeStyle = accent;
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = accent;
  g.beginPath();
  g.arc(38, 34, 6, 0, Math.PI * 2);
  g.fill();
  return toTexture(c, { srgb: false });
}

export function makePlankTexture() {
  const c = canvas(256);
  const g = c.getContext('2d');
  const r = rng(9);
  for (let i = 0; i < 16; i++) {
    const y = i * 16;
    const base = 92 + Math.floor(r() * 46);
    g.fillStyle = `rgb(${base + 34},${base + 2},${base - 36})`;
    g.fillRect(0, y, 256, 14);
    g.fillStyle = 'rgba(255,230,190,0.12)';
    g.fillRect(0, y, 256, 2);
    g.fillStyle = 'rgba(28,16,6,0.95)';
    g.fillRect(0, y + 14, 256, 2);
    for (let k = 0; k < 10; k++) {
      g.fillStyle = `rgba(60,36,16,${0.08 + r() * 0.12})`;
      g.fillRect(r() * 256, y + r() * 14, 20 + r() * 60, 1);
    }
    g.fillStyle = 'rgba(30,20,10,0.7)';
    g.fillRect(8 + r() * 8, y + 6, 3, 3);
    g.fillRect(240 - r() * 8, y + 6, 3, 3);
  }
  return toTexture(c, { repeat: true });
}

// Horizontal soft beam profile for ribbons (lasers, lightning, tracers)
export function makeBeamTexture() {
  const c = canvas(8, 64);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 64);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  grd.addColorStop(0.5, 'rgba(255,255,255,1)');
  grd.addColorStop(0.65, 'rgba(255,255,255,0.5)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 8, 64);
  return toTexture(c, { mips: false });
}
