// Procedural High-Resolution PBR Textures, Golden-Hour HDR Environment Map & 6-Civilization Material Vault
import * as THREE from '../../vendor/three/three.module.min.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hash(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm(x, y, oct = 4) {
  let v = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < oct; i++) {
    v += valueNoise(x * freq, y * freq) * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return v;
}

// ── Golden-Hour Equirectangular Sky Environment for Realistic Metallic PBR Reflections ──
export function createGoldenHourEnvTexture(theme = 'temperate') {
  const w = 512, h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (theme === 'desert') {
    g.addColorStop(0.0, '#2a6bb3');
    g.addColorStop(0.38, '#9ed0f0');
    g.addColorStop(0.50, '#ffe4ad');
    g.addColorStop(0.56, '#d9ab73');
    g.addColorStop(1.0, '#785a3a');
  } else if (theme === 'autumn') {
    g.addColorStop(0.0, '#2c5b8c');
    g.addColorStop(0.36, '#9cbcd6');
    g.addColorStop(0.49, '#ffdca8');
    g.addColorStop(0.55, '#a87d52');
    g.addColorStop(1.0, '#4f3a28');
  } else if (theme === 'tundra') {
    g.addColorStop(0.0, '#2d5885');
    g.addColorStop(0.40, '#a6cce6');
    g.addColorStop(0.50, '#eef7ff');
    g.addColorStop(0.56, '#9eb0bd');
    g.addColorStop(1.0, '#4d5c66');
  } else {
    // Rich vibrant sunlit golden-afternoon sky (Age of Empires IV / Total War vibe)
    g.addColorStop(0.0, '#2466ab');
    g.addColorStop(0.34, '#7cc0eb');
    g.addColorStop(0.48, '#fff1cf');
    g.addColorStop(0.54, '#92ab6c');
    g.addColorStop(1.0, '#3e5432');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Glowing golden sun disc reflection hotspot so armor, gold spires & water gleam!
  const sunG = ctx.createRadialGradient(w * 0.25, h * 0.36, 4, w * 0.25, h * 0.36, 95);
  sunG.addColorStop(0.0, 'rgba(255, 252, 232, 1.0)');
  sunG.addColorStop(0.22, 'rgba(255, 232, 175, 0.85)');
  sunG.addColorStop(0.6, 'rgba(255, 200, 120, 0.22)');
  sunG.addColorStop(1.0, 'rgba(255, 190, 100, 0)');
  ctx.fillStyle = sunG;
  ctx.fillRect(0, 0, w, h);

  // Soft sunlit cumulus clouds band
  for (let i = 0; i < 24; i++) {
    const cx = hash(i, 7) * w;
    const cy = h * (0.26 + hash(i, 13) * 0.2);
    const rx = 28 + hash(i, 19) * 58;
    const ry = 8 + hash(i, 29) * 14;
    const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    cg.addColorStop(0, 'rgba(255, 250, 240, 0.45)');
    cg.addColorStop(1, 'rgba(255, 250, 240, 0)');
    ctx.save();
    ctx.scale(1, ry / rx);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy * (rx / ry), rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStoneTexture(base = [128, 122, 112], mortar = '#4a453e', variance = 32) {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 32;
    for (let col = -1; col < 5; col++) {
      const bx = col * 64 + offset;
      const by = r * rh;
      const delta = (hash(col + 10, r + 5) - 0.5) * variance;
      const rr = Math.max(0, Math.min(255, Math.round(base[0] + delta)));
      const gg = Math.max(0, Math.min(255, Math.round(base[1] + delta)));
      const bb = Math.max(0, Math.min(255, Math.round(base[2] + delta)));
      ctx.fillStyle = `rgb(${rr}, ${gg}, ${bb})`;
      ctx.fillRect(bx + 2, by + 2, 60, rh - 4);
      ctx.fillStyle = 'rgba(255,250,235,0.22)';
      ctx.fillRect(bx + 2, by + 2, 60, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(bx + 2, by + rh - 5, 60, 3);
    }
  }
  for (let i = 0; i < 1200; i++) {
    const x = Math.floor(hash(i, 1) * 256);
    const y = Math.floor(hash(i, 2) * 256);
    ctx.fillStyle = hash(i, 3) > 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,248,225,0.09)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMarbleTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efeae0';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle warm gold/grey marble veins
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 256; x += 2) {
      const n = fbm(x * 0.025, y * 0.025, 3);
      const vein = Math.abs(Math.sin((x * 0.03 + y * 0.02 + n * 4.5) * Math.PI));
      if (vein < 0.14) {
        ctx.fillStyle = `rgba(166, 152, 130, ${(0.14 - vein) * 2.1})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  // Ashlar marble block lines
  ctx.strokeStyle = 'rgba(130, 120, 104, 0.25)';
  ctx.lineWidth = 1.5;
  for (let y = 0; y < 256; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRoofTileTexture(baseHex = '#2a333d', accentHex = '#3e4c59', goldTrim = false) {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  const cols = 22;
  const cw = 256 / cols;
  for (let i = 0; i < cols; i++) {
    const x = i * cw;
    const g = ctx.createLinearGradient(x, 0, x + cw, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.34)');
    g.addColorStop(0.4, accentHex);
    g.addColorStop(0.72, baseHex);
    g.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, cw, 256);
  }
  for (let y = 0; y < 256; y += 14) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = goldTrim ? 'rgba(255,215,120,0.16)' : 'rgba(255,245,220,0.1)';
    ctx.fillRect(0, y + 2, 256, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTurquoiseDomeTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#3be0e8');
  g.addColorStop(0.5, '#1399a8');
  g.addColorStop(1, '#0c6875');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // Ribbed golden arabesque lines
  ctx.strokeStyle = 'rgba(245, 210, 110, 0.55)';
  ctx.lineWidth = 3;
  for (let x = 0; x < 256; x += 24) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 224, 130, 0.42)';
  ctx.lineWidth = 2;
  for (let y = 24; y < 256; y += 44) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWaterNormalTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const nx = x / 256;
      const ny = y / 256;
      const h1 = Math.sin(nx * Math.PI * 10 + Math.cos(ny * Math.PI * 8)) * 0.5;
      const h2 = Math.cos(ny * Math.PI * 12 - Math.sin(nx * Math.PI * 10)) * 0.5;
      const n = fbm(nx * 12, ny * 12, 3);
      const r = Math.floor(128 + (h1 + (n - 0.5) * 0.7) * 78);
      const g = Math.floor(128 + (h2 + (n - 0.5) * 0.7) * 78);
      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.max(0, Math.min(255, r));
      img.data[idx + 1] = Math.max(0, Math.min(255, g));
      img.data[idx + 2] = 242;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  return tex;
}

export function createSoftGlowTexture(inner = 'rgba(255,245,205,1)', mid = 'rgba(255,175,65,0.48)', outer = 'rgba(0,0,0,0)') {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.42, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCloudMistTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 18; i++) {
    const cx = 64 + hash(i, 11) * 128;
    const cy = 64 + hash(i, 23) * 128;
    const rad = 36 + hash(i, 37) * 56;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    g.addColorStop(0, 'rgba(255, 252, 244, 0.24)');
    g.addColorStop(0.55, 'rgba(240, 245, 242, 0.10)');
    g.addColorStop(1, 'rgba(240, 245, 242, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTargetRingTexture(colorHex = '#49e083', dashed = true) {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 128);

  const g = ctx.createRadialGradient(0, 0, 78, 0, 0, 122);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.68, colorHex + '28');
  g.addColorStop(0.86, colorHex + '98');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 122, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 6;
  if (dashed) ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(0, 0, 96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -112);
    ctx.lineTo(0, -86);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── Sunlit Photorealistic Terrain Albedo (Vibrant AoE4 / Total War Palette + Cobblestone Plazas & Foam Shores!) ──
export function createTerrainAlbedoTexture(mapData, themeName = 'temperate', tileScale = 18) {
  const PALETTES = {
    temperate: {
      grassA: [82, 114, 54], grassB: [58, 86, 42], grassC: [116, 136, 66],
      highA: [128, 136, 82], highB: [98, 106, 64],
      road: [152, 134, 102], roadEdge: [108, 96, 72],
      water: [28, 92, 112], shore: [172, 156, 116], foam: [220, 232, 228],
      cliff: [112, 106, 98], forestFloor: [48, 76, 38]
    },
    autumn: {
      grassA: [146, 128, 72], grassB: [116, 96, 56], grassC: [178, 134, 74],
      highA: [168, 138, 92], highB: [134, 106, 70],
      road: [168, 142, 108], roadEdge: [118, 98, 74],
      water: [36, 98, 116], shore: [196, 168, 124], foam: [232, 232, 224],
      cliff: [138, 106, 88], forestFloor: [102, 74, 48]
    },
    desert: {
      grassA: [198, 168, 118], grassB: [172, 144, 98], grassC: [218, 192, 138],
      highA: [208, 174, 124], highB: [174, 142, 98],
      road: [162, 140, 108], roadEdge: [126, 108, 84],
      water: [32, 128, 144], shore: [222, 198, 148], foam: [238, 242, 236],
      cliff: [158, 130, 102], forestFloor: [124, 128, 76]
    },
    tundra: {
      grassA: [128, 148, 146], grassB: [102, 122, 124], grassC: [176, 188, 190],
      highA: [202, 212, 218], highB: [162, 174, 180],
      road: [136, 140, 144], roadEdge: [98, 104, 110],
      water: [34, 88, 124], shore: [162, 174, 178], foam: [232, 240, 246],
      cliff: [120, 130, 140], forestFloor: [84, 108, 102]
    }
  };

  const pal = PALETTES[themeName] || PALETTES.temperate;
  const cols = mapData.cols;
  const rows = mapData.rows;
  const scale = Math.max(8, Math.min(24, Number(tileScale) || 18)); // PC=20 High-Def, Mobile=10 Lite
  const w = cols * scale;
  const h = rows * scale;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);

  const sampleTile = (tx, ty) => {
    const cx = Math.max(0, Math.min(cols - 1, tx));
    const cy = Math.max(0, Math.min(rows - 1, ty));
    return mapData.grid[cy][cx];
  };

  const pStart = mapData.def.playerStart;
  const eStart = mapData.def.enemyStart;

  for (let py = 0; py < h; py++) {
    const fy = py / scale;
    for (let px = 0; px < w; px++) {
      const fx = px / scale;
      const warpX = (fbm(fx * 0.48 + 3.1, fy * 0.48 + 7.4, 2) - 0.5) * 0.52;
      const warpY = (fbm(fx * 0.48 + 19.7, fy * 0.48 + 2.3, 2) - 0.5) * 0.52;
      const rawTx = Math.floor(fx);
      const rawTy = Math.floor(fy);
      const rawT = sampleTile(rawTx, rawTy);
      const tx = (rawT === 4 || rawT === 6) ? rawTx : Math.floor(fx + warpX);
      const ty = (rawT === 4 || rawT === 6) ? rawTy : Math.floor(fy + warpY);
      const t = (rawT === 4 || rawT === 6) ? rawT : sampleTile(tx, ty);

      const n1 = fbm(fx * 0.2, fy * 0.2, 4);
      const n2 = fbm(fx * 1.35 + 17.3, fy * 1.35 + 9.1, 3);
      const n3 = fbm(fx * 3.2 + 5.2, fy * 3.2 + 11.7, 2);
      const micro = (hash(px, py) - 0.5) * 14;

      let rgb;
      if (t === 3) {
        rgb = [pal.water[0] + n2 * 18, pal.water[1] + n2 * 26, pal.water[2] + n2 * 24];
      } else if (t === 4) {
        rgb = pal.water;
      } else if (t === 1) {
        const isEdge = sampleTile(tx + 1, ty) !== 1 || sampleTile(tx - 1, ty) !== 1 ||
                       sampleTile(tx, ty + 1) !== 1 || sampleTile(tx, ty - 1) !== 1;
        rgb = [
          pal.highA[0] * n1 + pal.highB[0] * (1 - n1),
          pal.highA[1] * n1 + pal.highB[1] * (1 - n1),
          pal.highA[2] * n1 + pal.highB[2] * (1 - n1)
        ];
        if (isEdge) {
          const rockBlend = 0.5 * (0.55 + n3 * 0.45);
          rgb = [
            rgb[0] * (1 - rockBlend) + pal.cliff[0] * rockBlend,
            rgb[1] * (1 - rockBlend) + pal.cliff[1] * rockBlend,
            rgb[2] * (1 - rockBlend) + pal.cliff[2] * rockBlend
          ];
        }
      } else if (t === 6) {
        const edge = Math.min(fx - rawTx, 1 - (fx - rawTx), fy - rawTy, 1 - (fy - rawTy));
        const mix = Math.min(1, edge * 3.2);
        const cobble = ((px % 6 === 0) || (py % 6 === 0)) ? -11 : 6;
        rgb = [
          pal.road[0] * mix + pal.roadEdge[0] * (1 - mix) + cobble,
          pal.road[1] * mix + pal.roadEdge[1] * (1 - mix) + cobble,
          pal.road[2] * mix + pal.roadEdge[2] * (1 - mix) + cobble
        ];
      } else if (t === 5) {
        rgb = [
          pal.cliff[0] * (0.76 + n2 * 0.46),
          pal.cliff[1] * (0.76 + n2 * 0.46),
          pal.cliff[2] * (0.76 + n2 * 0.46)
        ];
      } else if (t === 2) {
        rgb = [
          pal.forestFloor[0] * (0.82 + n1 * 0.36),
          pal.forestFloor[1] * (0.82 + n1 * 0.36),
          pal.forestFloor[2] * (0.82 + n1 * 0.36)
        ];
      } else {
        const patch = Math.max(0, Math.min(1, (n1 - 0.3) * 2.4));
        rgb = [
          pal.grassB[0] * (1 - n1) + pal.grassA[0] * n1 + (pal.grassC[0] - pal.grassA[0]) * patch * 0.72,
          pal.grassB[1] * (1 - n1) + pal.grassA[1] * n1 + (pal.grassC[1] - pal.grassA[1]) * patch * 0.72,
          pal.grassB[2] * (1 - n1) + pal.grassA[2] * n1 + (pal.grassC[2] - pal.grassA[2]) * patch * 0.72
        ];
        // Subtle sunlit meadow wildflowers
        if (themeName === 'temperate' && hash(px * 3, py * 5) > 0.994) {
          rgb = [235, 224, 155];
        }
      }

      // Organic Packed-Earth & Flagstone Citadel Courtyard around HQ starts (zero boxy grid!)
      const dP = Math.hypot(fx - pStart.tx, fy - pStart.ty);
      const dE = eStart ? Math.hypot(fx - eStart.tx, fy - eStart.ty) : 99;
      const plazaDist = Math.min(dP, dE) + (n2 - 0.5) * 1.1;
      if (plazaDist < 4.6 && t !== 3 && t !== 4 && t !== 5) {
        const pMix = Math.max(0, Math.min(0.68, (4.6 - plazaDist) * 0.36)) * (0.72 + n3 * 0.28);
        const stoneNoise = (n3 - 0.5) * 22;
        rgb = [
          rgb[0] * (1 - pMix) + (pal.road[0] + stoneNoise) * pMix,
          rgb[1] * (1 - pMix) + (pal.road[1] + stoneNoise) * pMix,
          rgb[2] * (1 - pMix) + (pal.road[2] + stoneNoise * 0.8) * pMix
        ];
      }

      // Soft sunlit sandy riverbank + crisp white shore edge
      if (t !== 3 && t !== 4) {
        const adjWater = sampleTile(tx - 1, ty) === 3 || sampleTile(tx + 1, ty) === 3 ||
                         sampleTile(tx, ty - 1) === 3 || sampleTile(tx, ty + 1) === 3;
        if (adjWater) {
          const blend = 0.62 * (0.6 + n2 * 0.4);
          rgb = [
            rgb[0] * (1 - blend) + pal.shore[0] * blend,
            rgb[1] * (1 - blend) + pal.shore[1] * blend,
            rgb[2] * (1 - blend) + pal.shore[2] * blend
          ];
        }
      } else if (t === 3) {
        const adjLand = sampleTile(tx - 1, ty) !== 3 || sampleTile(tx + 1, ty) !== 3 ||
                        sampleTile(tx, ty - 1) !== 3 || sampleTile(tx, ty + 1) !== 3;
        if (adjLand) {
          const fBlend = 0.34 * (0.5 + n3 * 0.5);
          rgb = [
            rgb[0] * (1 - fBlend) + pal.foam[0] * fBlend,
            rgb[1] * (1 - fBlend) + pal.foam[1] * fBlend,
            rgb[2] * (1 - fBlend) + pal.foam[2] * fBlend
          ];
        }
      }

      const detail = (n2 - 0.5) * 26 + (n3 - 0.5) * 14 + micro;
      const idx = (py * w + px) * 4;
      img.data[idx] = Math.max(0, Math.min(255, rgb[0] + detail));
      img.data[idx + 1] = Math.max(0, Math.min(255, rgb[1] + detail));
      img.data[idx + 2] = Math.max(0, Math.min(255, rgb[2] + detail));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  // Asynchronously upgrade terrain canvas with real photorealistic seamless PBR ground textures!
  _blendPhotorealisticGround(c, ctx, tex, mapData, themeName, scale);

  return { canvas: c, ctx, texture: tex, scale };
}

const _groundImgCache = new Map();
function _loadImgCached(url) {
  if (_groundImgCache.has(url)) return _groundImgCache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  _groundImgCache.set(url, p);
  return p;
}

function _sampleImagePixels(img, size = 256) {
  if (!img) return null;
  const oc = makeCanvas(size, size);
  const octx = oc.getContext('2d');
  octx.drawImage(img, 0, 0, size, size);
  return { data: octx.getImageData(0, 0, size, size).data, size };
}

async function _blendPhotorealisticGround(canvas, ctx, tex, mapData, themeName, scale) {
  const [grassImg, dirtImg, rockImg, sandImg] = await Promise.all([
    _loadImgCached('assets/terrain/tex_grass_albedo.webp'),
    _loadImgCached('assets/terrain/tex_dirt_albedo.webp'),
    _loadImgCached('assets/terrain/tex_rock_albedo.webp'),
    _loadImgCached('assets/terrain/tex_sand_albedo.webp')
  ]);
  const gPix = _sampleImagePixels(grassImg, 256);
  const dPix = _sampleImagePixels(dirtImg, 256);
  const rPix = _sampleImagePixels(rockImg, 256);
  const sPix = _sampleImagePixels(sandImg, 256);
  if (!gPix && !dPix && !rPix && !sPix) return;

  const w = canvas.width;
  const h = canvas.height;
  const cols = mapData.cols;
  const rows = mapData.rows;
  const imgData = ctx.getImageData(0, 0, w, h);
  const out = imgData.data;

  const sampleTile = (tx, ty) => {
    const cx = Math.max(0, Math.min(cols - 1, tx));
    const cy = Math.max(0, Math.min(rows - 1, ty));
    return mapData.grid[cy][cx];
  };
  const pStart = mapData.def.playerStart;
  const eStart = mapData.def.enemyStart;

  for (let py = 0; py < h; py++) {
    const fy = py / scale;
    const rawTy = Math.floor(fy);
    const tyWrap = (py * 2) & 255;
    for (let px = 0; px < w; px++) {
      const fx = px / scale;
      const rawTx = Math.floor(fx);
      const t = sampleTile(rawTx, rawTy);
      if (t === 3 || t === 4) continue; // Keep water & bridges untouched

      const txWrap = (px * 2) & 255;
      const tidx = (tyWrap * 256 + txWrap) * 4;

      let src = gPix;
      let strength = 0.62;
      if (t === 6) {
        src = dPix || rPix;
        strength = 0.72;
      } else if (t === 5) {
        src = rPix || dPix;
        strength = 0.74;
      } else if (t === 1) {
        src = (themeName === 'desert') ? (sPix || rPix) : (rPix && ((px + py) & 1) ? gPix : gPix);
        src = themeName === 'desert' ? (sPix || gPix) : (gPix || rPix);
        strength = 0.56;
      } else if (themeName === 'desert') {
        src = sPix || dPix;
        strength = 0.68;
      } else if (t === 2) {
        src = gPix;
        strength = 0.50;
      }

      // Cobblestone plaza blending around HQs
      const dP = Math.hypot(fx - pStart.tx, fy - pStart.ty);
      const dE = eStart ? Math.hypot(fx - eStart.tx, fy - eStart.ty) : 99;
      if (Math.min(dP, dE) < 4.4 && dPix) {
        src = dPix;
        strength = 0.64;
      }

      if (!src) continue;
      const idx = (py * w + px) * 4;
      // Soft overlay-tinted blend preserves biome lighting & river shoreline while adding real photographic micro-detail!
      const sr = src.data[tidx];
      const sg = src.data[tidx + 1];
      const sb = src.data[tidx + 2];
      out[idx]     = Math.max(0, Math.min(255, out[idx]     * (1 - strength) + sr * strength));
      out[idx + 1] = Math.max(0, Math.min(255, out[idx + 1] * (1 - strength) + sg * strength));
      out[idx + 2] = Math.max(0, Math.min(255, out[idx + 2] * (1 - strength) + sb * strength));
    }
  }
  ctx.putImageData(imgData, 0, 0);
  tex.needsUpdate = true;
}

export class MaterialVault {
  constructor() {
    this.stoneTex = createStoneTexture([148, 142, 132], '#5e584e', 30);
    this.gothicStoneTex = createStoneTexture([112, 114, 120], '#3e4248', 28);
    this.sandstoneTex = createStoneTexture([218, 188, 142], '#a68558', 24);
    this.marbleTex = createMarbleTexture();
    this.turquoiseTex = createTurquoiseDomeTexture();

    this.roofDarkTex = createRoofTileTexture('#2b3c52', '#4a668a', false);
    this.roofCrimsonTex = createRoofTileTexture('#732622', '#b33d35', false);
    this.roofJadeTex = createRoofTileTexture('#1f6149', '#3aa37c', true);
    this.roofSiamTex = createRoofTileTexture('#99241b', '#d94826', true);
    this.roofShogunTex = createRoofTileTexture('#2d333d', '#495261', true);
    this.roofSultanTex = createRoofTileTexture('#168a99', '#32c5d4', true);

    this.waterNormalTex = createWaterNormalTexture();
    this.glowTex = createSoftGlowTexture();
    this.fireGlowTex = createSoftGlowTexture('rgba(255,250,210,1)', 'rgba(255,120,25,0.68)', 'rgba(180,20,0,0)');
    this.mistTex = createCloudMistTexture();
    this.marchRingTex = createTargetRingTexture('#49e083', true);
    this.clashRingTex = createTargetRingTexture('#ff5238', false);
    this.selectRingTex = createTargetRingTexture('#f4d78d', false);

    // ── Architectural PBR Materials (Rich, Bright & Sunlit with Environment Reflections!) ──
    this.stone = new THREE.MeshStandardMaterial({ map: this.stoneTex, roughness: 0.78, metalness: 0.08 });
    this.stoneDark = new THREE.MeshStandardMaterial({ map: this.stoneTex, color: 0x999286, roughness: 0.84, metalness: 0.1 });
    this.stoneGothic = new THREE.MeshStandardMaterial({ map: this.gothicStoneTex, roughness: 0.8, metalness: 0.14 });
    this.sandstone = new THREE.MeshStandardMaterial({ map: this.sandstoneTex, roughness: 0.78, metalness: 0.06 });
    this.marble = new THREE.MeshStandardMaterial({ map: this.marbleTex, color: 0xebe4d6, roughness: 0.42, metalness: 0.1 });
    this.stuccoWhite = new THREE.MeshStandardMaterial({ map: this.marbleTex, color: 0xe6dfd0, roughness: 0.76, metalness: 0.04 });
    this.plasterJP = new THREE.MeshStandardMaterial({ map: this.marbleTex, color: 0xe8e2d5, roughness: 0.78, metalness: 0.05 });
    this.turquoiseDome = new THREE.MeshStandardMaterial({ map: this.turquoiseTex, roughness: 0.28, metalness: 0.34 });

    this.wood = new THREE.MeshStandardMaterial({ color: 0x613820, roughness: 0.82, metalness: 0.04 });
    this.woodLight = new THREE.MeshStandardMaterial({ color: 0x875632, roughness: 0.78, metalness: 0.05 });
    this.lacquerRed = new THREE.MeshStandardMaterial({ color: 0x99201a, roughness: 0.38, metalness: 0.16 });
    this.siamSilk = new THREE.MeshStandardMaterial({ color: 0x9e1b20, roughness: 0.52, metalness: 0.18, side: THREE.DoubleSide });
    this.sakuraPink = new THREE.MeshStandardMaterial({ color: 0xf09db8, roughness: 0.78, metalness: 0.02 });
    this.palmGreen = new THREE.MeshStandardMaterial({ color: 0x356e2b, roughness: 0.78, metalness: 0.04 });

    // Burnished Imperial Metals (realistic hammered gold & dark-tempered steel, zero toy yellow!)
    this.gold = new THREE.MeshStandardMaterial({ color: 0xd49c33, roughness: 0.3, metalness: 0.84 });
    this.goldLeaf = new THREE.MeshStandardMaterial({ color: 0xe0aa38, roughness: 0.26, metalness: 0.88 });
    this.bronze = new THREE.MeshStandardMaterial({ color: 0x9c723c, roughness: 0.4, metalness: 0.74 });
    this.steel = new THREE.MeshStandardMaterial({ color: 0x85909c, roughness: 0.32, metalness: 0.8 });
    this.steelBright = new THREE.MeshStandardMaterial({ color: 0xc2ccd6, roughness: 0.22, metalness: 0.88 });
    this.steelDark = new THREE.MeshStandardMaterial({ color: 0x303640, roughness: 0.46, metalness: 0.7 });

    // ── Living Organic Materials: Human Skin, Horses, War Elephants, Leather, Cloth ──
    this.skinWarm = new THREE.MeshStandardMaterial({ color: 0xdca87e, roughness: 0.64, metalness: 0.02 });
    this.skinTan = new THREE.MeshStandardMaterial({ color: 0xc28a5e, roughness: 0.64, metalness: 0.02 });
    this.leather = new THREE.MeshStandardMaterial({ color: 0x4a2a16, roughness: 0.68, metalness: 0.08 });
    this.clothWhite = new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.8, metalness: 0.02, side: THREE.DoubleSide });
    this.clothCrimson = new THREE.MeshStandardMaterial({ color: 0xa81f22, roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide });

    this.horseCoats = {
      bay:      new THREE.MeshStandardMaterial({ color: 0x6b3216, roughness: 0.48, metalness: 0.08 }),
      chestnut: new THREE.MeshStandardMaterial({ color: 0x873f1c, roughness: 0.46, metalness: 0.08 }),
      darkBay:  new THREE.MeshStandardMaterial({ color: 0x3d1e0f, roughness: 0.46, metalness: 0.10 }),
      black:    new THREE.MeshStandardMaterial({ color: 0x1d1b20, roughness: 0.4, metalness: 0.14 }),
      white:    new THREE.MeshStandardMaterial({ color: 0xe0dcd4, roughness: 0.5, metalness: 0.05 }),
      dapple:   new THREE.MeshStandardMaterial({ color: 0xa8a49c, roughness: 0.5, metalness: 0.06 }),
      palomino: new THREE.MeshStandardMaterial({ color: 0xb88946, roughness: 0.48, metalness: 0.08 })
    };
    this.horseManeDark = new THREE.MeshStandardMaterial({ color: 0x1c1512, roughness: 0.76, metalness: 0.04 });
    this.horseManeLight = new THREE.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 0.72, metalness: 0.04 });
    this.hoof = new THREE.MeshStandardMaterial({ color: 0x1e1a18, roughness: 0.4, metalness: 0.15 });
    this.eyeDark = new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.12, metalness: 0.3 });

    this.elephantSkin = new THREE.MeshStandardMaterial({ color: 0x75706b, roughness: 0.84, metalness: 0.04 });
    this.elephantEar = new THREE.MeshStandardMaterial({ color: 0x8a7d76, roughness: 0.82, metalness: 0.03 });
    this.ivory = new THREE.MeshStandardMaterial({ color: 0xf7efd8, roughness: 0.25, metalness: 0.08 });

    // Glowing Energy & Fire Materials
    this.glowGold = new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffa629, emissiveIntensity: 1.5, roughness: 0.18 });
    this.glowCyan = new THREE.MeshStandardMaterial({ color: 0xa6f6ff, emissive: 0x2fd6ff, emissiveIntensity: 1.6, roughness: 0.15 });
    this.glowCrimson = new THREE.MeshStandardMaterial({ color: 0xff8a70, emissive: 0xff3b1f, emissiveIntensity: 1.6, roughness: 0.2 });
    this.glowEmerald = new THREE.MeshStandardMaterial({ color: 0x8dffbe, emissive: 0x22d97b, emissiveIntensity: 1.4, roughness: 0.2 });
    this.glowPink = new THREE.MeshStandardMaterial({ color: 0xffb8d2, emissive: 0xff4d88, emissiveIntensity: 1.4, roughness: 0.2 });

    this.roofs = {
      jade:    new THREE.MeshStandardMaterial({ map: this.roofJadeTex, roughness: 0.42, metalness: 0.28 }),
      siam:    new THREE.MeshStandardMaterial({ map: this.roofSiamTex, roughness: 0.38, metalness: 0.34 }),
      solar:   new THREE.MeshStandardMaterial({ map: this.roofDarkTex, roughness: 0.44, metalness: 0.26 }),
      crimson: new THREE.MeshStandardMaterial({ map: this.roofCrimsonTex, roughness: 0.46, metalness: 0.24 }),
      shogun:  new THREE.MeshStandardMaterial({ map: this.roofShogunTex, roughness: 0.44, metalness: 0.26 }),
      sultan:  new THREE.MeshStandardMaterial({ map: this.roofSultanTex, roughness: 0.3, metalness: 0.34 }),
      neutral: new THREE.MeshStandardMaterial({ map: this.roofDarkTex, color: 0x999999, roughness: 0.62, metalness: 0.15 })
    };

    this._factionMats = new Map();
  }

  getFactionMat(hexColor, metalness = 0.32, roughness = 0.42) {
    const key = `${hexColor}_${metalness}_${roughness}`;
    if (!this._factionMats.has(key)) {
      this._factionMats.set(key, new THREE.MeshStandardMaterial({
        color: new THREE.Color(hexColor),
        metalness,
        roughness
      }));
    }
    return this._factionMats.get(key);
  }

  getBannerMat(hexColor) {
    const key = `banner_${hexColor}`;
    if (!this._factionMats.has(key)) {
      this._factionMats.set(key, new THREE.MeshStandardMaterial({
        color: new THREE.Color(hexColor),
        emissive: new THREE.Color(hexColor),
        emissiveIntensity: 0.16,
        roughness: 0.56,
        side: THREE.DoubleSide
      }));
    }
    return this._factionMats.get(key);
  }
}
