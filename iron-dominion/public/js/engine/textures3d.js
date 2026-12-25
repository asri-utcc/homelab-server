// Procedural High-Resolution PBR Textures & Shared Material Library for 3D Three Kingdoms Tactical Battlefield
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

export function createStoneTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#5c5852';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 32;
    for (let col = -1; col < 5; col++) {
      const bx = col * 64 + offset;
      const by = r * rh;
      const shade = 78 + Math.floor(hash(col + 10, r + 5) * 36);
      ctx.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade - 5})`;
      ctx.fillRect(bx + 2, by + 2, 60, rh - 4);
      // subtle top highlight
      ctx.fillStyle = 'rgba(255,248,230,0.14)';
      ctx.fillRect(bx + 2, by + 2, 60, 3);
      // subtle bottom shadow
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(bx + 2, by + rh - 5, 60, 3);
    }
  }
  // Weathering grain
  for (let i = 0; i < 900; i++) {
    const x = Math.floor(hash(i, 1) * 256);
    const y = Math.floor(hash(i, 2) * 256);
    ctx.fillStyle = hash(i, 3) > 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,245,220,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRoofTileTexture(baseHex = '#2a333d', accentHex = '#3e4c59') {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Classic Chinese curved ceramic roof ridges
  const cols = 12;
  const cw = 256 / cols;
  for (let i = 0; i < cols; i++) {
    const x = i * cw;
    const g = ctx.createLinearGradient(x, 0, x + cw, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.45)');
    g.addColorStop(0.35, accentHex);
    g.addColorStop(0.7, baseHex);
    g.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, cw, 256);
  }
  // Horizontal overlapping tile courses
  for (let y = 0; y < 256; y += 20) {
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(0, y, 256, 3);
    ctx.fillStyle = 'rgba(255,240,210,0.1)';
    ctx.fillRect(0, y + 3, 256, 2);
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
      const h1 = Math.sin(nx * Math.PI * 8 + Math.cos(ny * Math.PI * 6)) * 0.5;
      const h2 = Math.cos(ny * Math.PI * 10 - Math.sin(nx * Math.PI * 8)) * 0.5;
      const n = fbm(nx * 10, ny * 10, 3);
      const r = Math.floor(128 + (h1 + (n - 0.5) * 0.7) * 70);
      const g = Math.floor(128 + (h2 + (n - 0.5) * 0.7) * 70);
      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.max(0, Math.min(255, r));
      img.data[idx + 1] = Math.max(0, Math.min(255, g));
      img.data[idx + 2] = 240;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export function createSoftGlowTexture(inner = 'rgba(255,240,190,1)', mid = 'rgba(255,170,60,0.45)', outer = 'rgba(0,0,0,0)') {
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
    g.addColorStop(0, 'rgba(235, 240, 236, 0.22)');
    g.addColorStop(0.55, 'rgba(220, 230, 226, 0.09)');
    g.addColorStop(1, 'rgba(220, 230, 226, 0)');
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

  // Outer glow ring
  const g = ctx.createRadialGradient(0, 0, 74, 0, 0, 122);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.65, colorHex + '35');
  g.addColorStop(0.84, colorHex + 'aa');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 122, 0, Math.PI * 2);
  ctx.fill();

  // Crisp tactical ring
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 7;
  if (dashed) ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(0, 0, 96, 0, Math.PI * 2);
  ctx.stroke();

  // 4 cardinal notches
  ctx.setLineDash([]);
  ctx.lineWidth = 6;
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -112);
    ctx.lineTo(0, -84);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// High-resolution PBR Albedo + Roughness canvas baked per map so terrain looks like realistic sculpted valley
export function createTerrainAlbedoTexture(mapData, themeName = 'temperate') {
  const PALETTES = {
    temperate: {
      grassA: [66, 98, 52], grassB: [48, 76, 40], grassC: [94, 114, 62],
      highA: [112, 124, 78], highB: [88, 96, 62],
      road: [134, 118, 92], roadEdge: [92, 82, 65],
      water: [28, 74, 86], shore: [148, 134, 96],
      cliff: [92, 90, 84], forestFloor: [40, 66, 36]
    },
    autumn: {
      grassA: [106, 94, 54], grassB: [82, 70, 42], grassC: [136, 102, 56],
      highA: [132, 104, 70], highB: [102, 78, 52],
      road: [132, 108, 82], roadEdge: [90, 72, 56],
      water: [30, 68, 80], shore: [152, 126, 92],
      cliff: [106, 78, 66], forestFloor: [74, 52, 34]
    },
    desert: {
      grassA: [156, 132, 90], grassB: [134, 112, 76], grassC: [176, 152, 106],
      highA: [176, 146, 102], highB: [142, 116, 80],
      road: [128, 110, 86], roadEdge: [96, 82, 64],
      water: [26, 92, 104], shore: [188, 166, 120],
      cliff: [122, 102, 82], forestFloor: [96, 98, 60]
    },
    tundra: {
      grassA: [96, 112, 114], grassB: [76, 92, 96], grassC: [136, 148, 150],
      highA: [164, 174, 178], highB: [128, 140, 144],
      road: [102, 106, 110], roadEdge: [72, 78, 82],
      water: [26, 62, 88], shore: [126, 138, 142],
      cliff: [88, 98, 106], forestFloor: [58, 76, 74]
    }
  };

  const pal = PALETTES[themeName] || PALETTES.temperate;
  const cols = mapData.cols;
  const rows = mapData.rows;
  const scale = 16; // 16px per tile -> 896x640 sharp painted terrain albedo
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

  for (let py = 0; py < h; py++) {
    const fy = py / scale;
    for (let px = 0; px < w; px++) {
      const fx = px / scale;
      // Domain-warp tile lookups slightly for organic natural shorelines, meadows & hillsides!
      const warpX = (fbm(fx * 0.45 + 3.1, fy * 0.45 + 7.4, 2) - 0.5) * 0.55;
      const warpY = (fbm(fx * 0.45 + 19.7, fy * 0.45 + 2.3, 2) - 0.5) * 0.55;
      const rawTx = Math.floor(fx);
      const rawTy = Math.floor(fy);
      const rawT = sampleTile(rawTx, rawTy);
      // Keep roads & bridges crisp; warp natural biomes organically
      const tx = (rawT === 4 || rawT === 6) ? rawTx : Math.floor(fx + warpX);
      const ty = (rawT === 4 || rawT === 6) ? rawTy : Math.floor(fy + warpY);
      const t = (rawT === 4 || rawT === 6) ? rawT : sampleTile(tx, ty);

      const n1 = fbm(fx * 0.22, fy * 0.22, 4);
      const n2 = fbm(fx * 1.25 + 17.3, fy * 1.25 + 9.1, 3);
      const n3 = fbm(fx * 2.8 + 5.2, fy * 2.8 + 11.7, 2);
      const micro = (hash(px, py) - 0.5) * 16;

      let rgb;
      if (t === 3) {
        rgb = [pal.water[0] + n2 * 14, pal.water[1] + n2 * 22, pal.water[2] + n2 * 20];
      } else if (t === 4) {
        rgb = pal.water;
      } else if (t === 1) {
        // Sunlit warm upland grass & rocky strata edges
        const isEdge = sampleTile(tx + 1, ty) !== 1 || sampleTile(tx - 1, ty) !== 1 ||
                       sampleTile(tx, ty + 1) !== 1 || sampleTile(tx, ty - 1) !== 1;
        rgb = [
          pal.highA[0] * n1 + pal.highB[0] * (1 - n1),
          pal.highA[1] * n1 + pal.highB[1] * (1 - n1),
          pal.highA[2] * n1 + pal.highB[2] * (1 - n1)
        ];
        if (isEdge) {
          const rockBlend = 0.48 * (0.55 + n3 * 0.45);
          rgb = [
            rgb[0] * (1 - rockBlend) + pal.cliff[0] * rockBlend,
            rgb[1] * (1 - rockBlend) + pal.cliff[1] * rockBlend,
            rgb[2] * (1 - rockBlend) + pal.cliff[2] * rockBlend
          ];
        }
      } else if (t === 6) {
        // Ancient imperial cobblestone / packed earth war road
        const edge = Math.min(fx - rawTx, 1 - (fx - rawTx), fy - rawTy, 1 - (fy - rawTy));
        const mix = Math.min(1, edge * 3.4);
        const cobble = ((px % 5 === 0) || (py % 5 === 0)) ? -10 : 5;
        rgb = [
          pal.road[0] * mix + pal.roadEdge[0] * (1 - mix) + cobble,
          pal.road[1] * mix + pal.roadEdge[1] * (1 - mix) + cobble,
          pal.road[2] * mix + pal.roadEdge[2] * (1 - mix) + cobble
        ];
      } else if (t === 5) {
        rgb = [
          pal.cliff[0] * (0.72 + n2 * 0.5),
          pal.cliff[1] * (0.72 + n2 * 0.5),
          pal.cliff[2] * (0.72 + n2 * 0.5)
        ];
      } else if (t === 2) {
        rgb = [
          pal.forestFloor[0] * (0.78 + n1 * 0.42),
          pal.forestFloor[1] * (0.78 + n1 * 0.42),
          pal.forestFloor[2] * (0.78 + n1 * 0.42)
        ];
      } else {
        // Lush rich sunlit valley meadow with warm golden-green sunlit variations
        const patch = Math.max(0, Math.min(1, (n1 - 0.32) * 2.4));
        rgb = [
          pal.grassB[0] * (1 - n1) + pal.grassA[0] * n1 + (pal.grassC[0] - pal.grassA[0]) * patch * 0.65,
          pal.grassB[1] * (1 - n1) + pal.grassA[1] * n1 + (pal.grassC[1] - pal.grassA[1]) * patch * 0.65,
          pal.grassB[2] * (1 - n1) + pal.grassA[2] * n1 + (pal.grassC[2] - pal.grassA[2]) * patch * 0.65
        ];
      }

      // Soft natural sandy riverbank + white water foam near water
      if (t !== 3 && t !== 4) {
        let nearWater = false;
        if (sampleTile(tx - 1, ty) === 3 || sampleTile(tx + 1, ty) === 3 ||
            sampleTile(tx, ty - 1) === 3 || sampleTile(tx, ty + 1) === 3) {
          nearWater = true;
        }
        if (nearWater) {
          const blend = 0.52 * (0.55 + n2 * 0.45);
          rgb = [
            rgb[0] * (1 - blend) + pal.shore[0] * blend,
            rgb[1] * (1 - blend) + pal.shore[1] * blend,
            rgb[2] * (1 - blend) + pal.shore[2] * blend
          ];
        }
      }

      const detail = (n2 - 0.5) * 28 + (n3 - 0.5) * 16 + micro;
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
  return { canvas: c, ctx, texture: tex, scale };
}

export class MaterialVault {
  constructor() {
    this.stoneTex = createStoneTexture();
    this.roofDarkTex = createRoofTileTexture('#313e4c', '#506478');
    this.roofCrimsonTex = createRoofTileTexture('#682520', '#9e3a32');
    this.roofJadeTex = createRoofTileTexture('#21523f', '#388567');
    this.roofGoldTex = createRoofTileTexture('#73561f', '#bd9235');
    this.waterNormalTex = createWaterNormalTexture();
    this.glowTex = createSoftGlowTexture();
    this.fireGlowTex = createSoftGlowTexture('rgba(255,250,200,1)', 'rgba(255,110,20,0.65)', 'rgba(180,20,0,0)');
    this.mistTex = createCloudMistTexture();
    this.marchRingTex = createTargetRingTexture('#49e083', true);
    this.clashRingTex = createTargetRingTexture('#ff5238', false);
    this.selectRingTex = createTargetRingTexture('#f4d78d', false);

    // Core shared PBR materials
    this.stone = new THREE.MeshStandardMaterial({ map: this.stoneTex, roughness: 0.86, metalness: 0.08 });
    this.stoneDark = new THREE.MeshStandardMaterial({ map: this.stoneTex, color: 0x6f6a63, roughness: 0.9, metalness: 0.1 });
    this.wood = new THREE.MeshStandardMaterial({ color: 0x5c3622, roughness: 0.82, metalness: 0.05 });
    this.lacquerRed = new THREE.MeshStandardMaterial({ color: 0x8f201b, roughness: 0.42, metalness: 0.18 });
    this.gold = new THREE.MeshStandardMaterial({ color: 0xdcb354, roughness: 0.28, metalness: 0.82 });
    this.bronze = new THREE.MeshStandardMaterial({ color: 0x8f6b3c, roughness: 0.42, metalness: 0.68 });
    this.steel = new THREE.MeshStandardMaterial({ color: 0x545d66, roughness: 0.36, metalness: 0.72 });
    this.steelDark = new THREE.MeshStandardMaterial({ color: 0x262c33, roughness: 0.45, metalness: 0.68 });
    this.glowGold = new THREE.MeshStandardMaterial({ color: 0xffe49e, emissive: 0xffa629, emissiveIntensity: 1.4, roughness: 0.2 });
    this.glowCyan = new THREE.MeshStandardMaterial({ color: 0x9cf3ff, emissive: 0x2fd6ff, emissiveIntensity: 1.5, roughness: 0.15 });
    this.glowCrimson = new THREE.MeshStandardMaterial({ color: 0xff8a70, emissive: 0xff3b1f, emissiveIntensity: 1.6, roughness: 0.2 });
    this.glowEmerald = new THREE.MeshStandardMaterial({ color: 0x8dffbe, emissive: 0x22d97b, emissiveIntensity: 1.4, roughness: 0.2 });

    this.roofs = {
      solar: new THREE.MeshStandardMaterial({ map: this.roofDarkTex, roughness: 0.52, metalness: 0.22 }),
      crimson: new THREE.MeshStandardMaterial({ map: this.roofCrimsonTex, roughness: 0.5, metalness: 0.24 }),
      jade: new THREE.MeshStandardMaterial({ map: this.roofJadeTex, roughness: 0.48, metalness: 0.25 }),
      neutral: new THREE.MeshStandardMaterial({ map: this.roofDarkTex, color: 0x888888, roughness: 0.65, metalness: 0.15 })
    };

    this._factionMats = new Map();
  }

  getFactionMat(hexColor, metalness = 0.35, roughness = 0.45) {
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
        emissiveIntensity: 0.18,
        roughness: 0.6,
        side: THREE.DoubleSide
      }));
    }
    return this._factionMats.get(key);
  }
}
