
// รอฟอนต์พู่กันจีน/ไทยก่อนวาดป้าย (ไม่เกิน 3 วิ)
await Promise.race([Promise.all(['64px "Ma Shan Zheng"', '64px "Charmonman"', '600 48px "Noto Serif Thai"', '48px "Noto Serif Thai"'].map((f) => document.fonts.load(f, '江湖ยุทธ').catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]);

// ════════════════════════════════════════════════════════════════
//  ผังหุบเขา (ตำแหน่งสำนักต่างๆ)
// ════════════════════════════════════════════════════════════════
const SITES = {
  hero: { x: 0, z: 0, r: 16, h: 3.2 },
  studio: { x: 25, z: -24, r: 9, h: 1.6 },
  bank: { x: 35, z: 6, r: 8, h: 1.2 },
  home: { x: 20, z: 33, r: 10, h: 0.9 },
  power: { x: -13, z: -36, r: 6.5, h: 0.6 },
  observ: { x: -2, z: -48, r: 7, h: 6.5 },
  radio: { x: 45, z: -31, r: 6, h: 2.5 },
  storage: { x: 54, z: -6, r: 9, h: 2 },
  docker: { x: -25, z: 57, r: 6.5, h: 0.4 },
  school: { x: -5, z: 37, r: 9, h: 0.8 },
  castle: { x: 14, z: -68, r: 12, h: 7 },
  lighthouse: { x: -67, z: 45, r: 5, h: 1.2 },
  gate: { x: 46, z: 50, r: 4, h: 0.6 },
};
const NODE_SITES = [[62, -40], [66, 24], [44, -60], [58, 46], [70, -12]];
for (const s of Object.values(SITES)) LOTS.push(s);
for (const [x, z] of NODE_SITES) LOTS.push({ x, z, r: 7, h: groundH(x, z) * 0.5 + 1.5 });
for (const [k, s] of Object.entries(SITES)) if (k !== 'hero') PATHS.push([[0, 0], [s.x, s.z]]);
for (const [x, z] of NODE_SITES) PATHS.push([[SITES.storage.x, SITES.storage.z], [x, z]]);
const FACE = (x, z) => Math.atan2(HOME_CAM.x - x, HOME_CAM.z - z);

// ── พื้นดิน ─────────────────────────────────────────────────────
{
  const seg = Q === 0 ? 110 : 150, SZ = 330;
  const geo = new THREE.PlaneGeometry(SZ, SZ, seg, seg); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundH(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const n = geo.attributes.normal, col = new Float32Array(p.count * 3);
  const cG = new THREE.Color(0x86ad6c), cG2 = new THREE.Color(0x5f8d5a), cR = new THREE.Color(0x8d9187), cS = new THREE.Color(0xd2c39c), cP = new THREE.Color(0xd9caa3), cL = new THREE.Color(0xcfc6b0), cM = new THREE.Color(0x5d7a6a), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), slope = 1 - n.getY(i);
    c.copy(cG).lerp(cG2, fbm(x * 0.08, z * 0.08));
    c.lerp(cM, smooth(10, 40, y) * 0.8);
    c.lerp(cR, smooth(0.18, 0.45, slope));
    c.lerp(cS, 1 - smooth(-0.6, 0.1, y));
    const pd = pathDist(x, z); c.lerp(cP, (1 - smooth(1.2, 2.4, pd)) * (y > -0.5 ? 1 : 0));
    for (const L of LOTS) { const d = Math.hypot(x - L.x, z - L.z); if (d < L.r + 1) c.lerp(cL, 1 - smooth(L.r - 1, L.r + 1, d)); }
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = QP.shadows;
  scene.add(ground);
}

// ── ผิวน้ำ (shader: ระลอก + สะท้อนฟ้า + ประกายแดด/จันทร์) ─────
const waterU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSky: { value: new THREE.Color() }, uDeep: { value: new THREE.Color(0x2f6670) }, uLight: { value: new THREE.Vector3(0, 1, 0) }, uGlint: { value: new THREE.Color() } }]);
waterU.uT = TIME;
const water = new THREE.Mesh(new THREE.CircleGeometry(170, 64), new THREE.ShaderMaterial({
  uniforms: waterU, fog: true,
  vertexShader: `#include <fog_pars_vertex>
    varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: `#include <fog_pars_fragment>
    uniform float uT; uniform vec3 uSky, uDeep, uLight, uGlint; varying vec3 vW;
    void main(){
      float a = sin(vW.x * 0.33 + uT * 0.8) * sin(vW.z * 0.41 - uT * 0.6);
      float b = sin((vW.x + vW.z) * 0.9 + uT * 1.6) * 0.45 + sin((vW.x - vW.z * 1.3) * 1.7 - uT * 2.1) * 0.25;
      vec3 N = normalize(vec3((a + b) * 0.09, 1.0, (a - b) * 0.07));
      vec3 V = normalize(cameraPosition - vW);
      float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      vec3 col = mix(uDeep, uSky, 0.25 + 0.65 * fres);
      vec3 R = reflect(-V, N);
      col += uGlint * pow(max(dot(R, normalize(uLight)), 0.0), 140.0) * 1.6;
      col += (a + b) * 0.018;
      gl_FragColor = vec4(col, 1.0);
      #include <fog_fragment>
    }`,
}));
water.rotation.x = -Math.PI / 2; water.position.y = WATER_Y;
scene.add(water);

// ── น้ำตก ต้นแม่น้ำ ─────────────────────────────────────────────
{
  const fx = -7.5, fz = -97, top = Math.max(6, rawH(fx, fz - 6) - 0.5), hgt = top - WATER_Y;
  const wf = new THREE.Mesh(new THREE.PlaneGeometry(7, hgt, 1, 1), new THREE.ShaderMaterial({
    uniforms: { uT: TIME, uNight: NIGHT }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uT, uNight; varying vec2 vUv;
      float h(float n){ return fract(sin(n) * 43758.5); }
      void main(){
        float col = floor(vUv.x * 28.0);
        float s = fract(vUv.y * 3.0 + uT * (0.9 + h(col) * 0.6) + h(col * 3.1));
        float streak = smoothstep(0.0, 0.5, s) * smoothstep(1.0, 0.6, s);
        float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        vec3 c = mix(vec3(0.62, 0.8, 0.86), vec3(0.97), streak) * (1.0 - uNight * 0.55);
        gl_FragColor = vec4(c, (0.55 + streak * 0.4) * edge);
      }`,
  }));
  wf.position.set(fx, WATER_Y + hgt / 2, fz); wf.rotation.y = 0.08;
  scene.add(wf);
  const mist = emitter({ n: 26, c1: 0xffffff, c2: 0xdde8ee, size: 30, rise: 7, spread: 9, life: 5, alpha: 0.45, drift: 4 });
  mist.position.set(fx, WATER_Y, fz + 2); scene.add(mist);
}

// ── ภูเขาหมึกซ้อนชั้น (วงแหวน 4 ชั้นด้วย shader ราคาถูก) ───────
const MOUNTAIN_LAYERS = [];
{
  const defs = [{ r: 200, h: 62, f: 9, k: 1.0 }, { r: 265, h: 100, f: 6, k: 0.72 }, { r: 350, h: 150, f: 4.5, k: 0.5 }, { r: 470, h: 210, f: 3.2, k: 0.32 }];
  defs.forEach((d, li) => {
    const N = 220, pos = [], ak = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, n1 = fbm(Math.cos(a) * d.f + li * 9, Math.sin(a) * d.f + li * 4);
      const peak = Math.pow(n1, 2.1) * 2.6, top = d.h * (0.18 + peak);
      for (const [k, y] of [[0, -30], [0.45, top * 0.55], [1, top]]) { pos.push(Math.cos(a) * d.r, y, Math.sin(a) * d.r); ak.push(k); }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j, b = a + 3; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(ak, 1));
    g.setIndex(idx);
    const u = { uMist: { value: new THREE.Color() }, uInk: { value: new THREE.Color() }, uK: { value: d.k } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: u, side: THREE.DoubleSide, depthWrite: true, fog: false,
      vertexShader: `attribute float aK; varying float vK; varying float vY; void main(){ vK = aK; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uMist, uInk; uniform float uK; varying float vK; varying float vY;
        void main(){ float t = pow(vK, 1.4) * uK; vec3 c = mix(uMist, uInk, t); gl_FragColor = vec4(c, 1.0); }`,
    }));
    m.renderOrder = -5 + li; m.frustumCulled = false;
    scene.add(m); MOUNTAIN_LAYERS.push(u);
  });
}
// ยอดเขาหินปูนใกล้ๆ (แบบกุ้ยหลิน) — ถูกหมอกกลืนตามระยะ
{
  const K = kit(), rockM = lam(0x6e8676);
  M.karst = rockM;
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2, r = 112 + rnd() * 70, hh = 38 + rnd() * 60, rad = 8 + rnd() * 10;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x + 7) < 16 && z < -80) continue;   // เว้นช่องน้ำตก
    { let da = Math.abs(a - CAM_AZ); if (da > Math.PI) da = 2 * Math.PI - da; if (da < 1.25) continue; }   // เว้นช่องกล้อง
    const g = new THREE.CylinderGeometry(rad * 0.25, rad, hh, 9, 6);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k), s = 1 + (vnoise(p.getX(k) * 0.3 + i, y * 0.15) - 0.5) * 0.55; p.setX(k, p.getX(k) * s); p.setZ(k, p.getZ(k) * s); }
    g.computeVertexNormals();
    K.add('karst', g, x, rawH(x, z) + hh / 2 - 6, z, rnd() * 3);
  }
  K.build(scene);
}

// ── ทะเลเมฆ + หมอกในหุบ ─────────────────────────────────────────
const cloudTex = canvasTex(256, 128, (g, w, h) => {
  for (let i = 0; i < 26; i++) {
    const x = 30 + rnd() * (w - 60), y = 50 + rnd() * 40, r = 18 + rnd() * 34;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
});
const clouds = new THREE.Group(); scene.add(clouds);
const CLOUD_MATS = [];
for (let i = 0; i < 16; i++) {
  const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.7 });
  const s = new THREE.Sprite(m); const a = rnd() * Math.PI * 2, r = 120 + rnd() * 150;
  s.position.set(Math.cos(a) * r, 14 + rnd() * 36, Math.sin(a) * r); const w = 90 + rnd() * 120; s.scale.set(w, w * 0.32, 1);
  clouds.add(s); CLOUD_MATS.push(m);
}
const mistTex = canvasTex(256, 256, (g, w, h) => {
  for (let i = 0; i < 60; i++) {
    const x = rnd() * w, y = rnd() * h, r = 20 + rnd() * 50;
    for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}, { repeat: true });
const MISTS = [];
for (const [y, rep] of (Q === 0 ? [[3, 2]] : [[2.2, 2], [6.5, 3]])) {
  const t = mistTex.clone(); t.needsUpdate = true; t.repeat.set(rep, rep);
  const m = new THREE.Mesh(new THREE.CircleGeometry(115, 40), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.4, fog: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = 5; scene.add(m); MISTS.push(m);
}

// ════════════════════════════════════════════════════════════════
//  พืชพรรณ: สน (หวงซาน) ไผ่ เหมย เมเปิลแดง หญ้า — instanced + ลมบน GPU
// ════════════════════════════════════════════════════════════════
const PETAL_SRC = [];
M.leafPine = leafPine; M.leafPlum = leafPlum; M.leafMaple = leafMaple; M.bambooStalk = bambooStalk; M.bambooLeaf = bambooLeaf;
function okSpot(x, z, pad = 2) {
  if (groundH(x, z) < -0.2 || riverDist(x, z) < 7) return false;
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 3) return false;
  for (const L of LOTS) if (Math.hypot(x - L.x, z - L.z) < L.r + pad) return false;
  return pathDist(x, z) > 3;
}
function instanced(parts, spots) {   // parts: [{geo, mat}] ใช้เมทริกซ์เดียวกัน
  const ms = parts.map(({ geo, mat }) => { const m = new THREE.InstancedMesh(geo, mat, spots.length); m.castShadow = QP.shadows; m.receiveShadow = QP.shadows; return m; });
  spots.forEach((s, i) => {
    _o.position.set(s.x, s.y, s.z); _o.rotation.set(0, s.ry || 0, 0); _o.scale.setScalar(s.s || 1); _o.updateMatrix();
    for (const m of ms) m.setMatrixAt(i, _o.matrix);
  });
  for (const m of ms) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); scene.add(m); }
  return ms;
}
const mergeT = (list) => mergeGeometries(list.map(([g, x, y, z, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1]) => { _o.position.set(x, y, z); _o.rotation.set(rx, 0, rz); _o.scale.set(sx, sy, sz); _o.updateMatrix(); const c = (g.index ? g.toNonIndexed() : g.clone()); c.applyMatrix4(_o.matrix); return c; }), false);
function scatter(n, area, pad, tries = 40) {
  const out = [];
  for (let i = 0; i < n * tries && out.length < n; i++) {
    const [x, z] = area(); if (!okSpot(x, z, pad)) continue;
    out.push({ x, y: groundH(x, z) - 0.2, z, ry: rnd() * 6.28, s: 0.8 + rnd() * 0.5 });
  }
  return out;
}
const ring = (r0, r1) => () => { const a = rnd() * Math.PI * 2, r = r0 + rnd() * (r1 - r0); return [Math.cos(a) * r, Math.sin(a) * r]; };
const near = (cx, cz, rr) => () => { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * rr; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; };
{
  // สนหวงซาน: ลำต้นเอียง + พุ่มแบนซ้อนเป็นชั้นเหมือนก้อนเมฆ
  const trunk = mergeT([[new THREE.CylinderGeometry(0.22, 0.42, 4, 6), 0.3, 2, 0, 0, -0.18], [new THREE.CylinderGeometry(0.14, 0.24, 3.4, 6), 0.4, 5.2, 0, 0, 0.35], [new THREE.CylinderGeometry(0.08, 0.14, 2.4, 5), 1.2, 4.6, 0.3, 0.4, -1.1]]);
  const pads = mergeT([[new THREE.CylinderGeometry(2.6, 2.9, 0.8, 9), 0.6, 6.4, 0, 0, 0, 1, 1, 0.8], [new THREE.CylinderGeometry(2.0, 2.3, 0.7, 9), 2.4, 5.0, 0.8, 0, 0, 1, 1, 0.8], [new THREE.CylinderGeometry(1.8, 2.0, 0.7, 9), -1.2, 7.3, -0.5], [new THREE.CylinderGeometry(1.2, 1.4, 0.6, 8), 0.2, 8.1, 0.3]]);
  instanced([{ geo: trunk, mat: M.woodD }, { geo: pads, mat: leafPine }], scatter(Q === 0 ? 22 : 34, ring(48, 96), 3));
  // เหมย (ดอกชมพู) + เมเปิลแดง ใกล้สำนัก
  const twig = mergeT([[new THREE.CylinderGeometry(0.16, 0.3, 3, 6), 0, 1.5, 0], [new THREE.CylinderGeometry(0.08, 0.14, 2.2, 5), 0.7, 3.4, 0, 0, -0.6], [new THREE.CylinderGeometry(0.08, 0.14, 2.2, 5), -0.6, 3.5, 0.2, 0.2, 0.7]]);
  const bloom = mergeT([[new THREE.IcosahedronGeometry(1.4, 1), 0, 4.4, 0, 0, 0, 1.3, 0.85, 1.2], [new THREE.IcosahedronGeometry(1.1, 1), 1.5, 4.5, 0.3], [new THREE.IcosahedronGeometry(1.0, 1), -1.4, 4.7, -0.2], [new THREE.IcosahedronGeometry(0.9, 1), 0.2, 5.6, 0.6], [new THREE.IcosahedronGeometry(0.8, 1), 0.4, 3.6, -1.1]]);
  const plums = [...scatter(8, near(0, 0, 30), 1.5), ...scatter(5, near(20, 33, 18), 1), ...scatter(4, near(-5, 37, 16), 1)];
  const maples = [...scatter(6, near(25, -24, 20), 1.5), ...scatter(5, near(14, -60, 22), 2), ...scatter(4, near(-60, 40, 16), 1)];
  instanced([{ geo: twig, mat: M.woodD }, { geo: bloom, mat: leafPlum }], plums);
  instanced([{ geo: twig, mat: M.woodD }, { geo: bloom, mat: leafMaple }], maples);
  PETAL_SRC.push(...plums.map((p) => [p.x, p.z]));
  // ป่าไผ่ 3 ดง
  const stalk = new THREE.CylinderGeometry(0.09, 0.12, 9, 5, 4); stalk.translate(0, 4.5, 0);
  const leaves = mergeT([[new THREE.IcosahedronGeometry(1, 0), 0.4, 8.6, 0, 0, 0, 1.5, 0.45, 1.1], [new THREE.IcosahedronGeometry(0.8, 0), -0.5, 7.4, 0.3, 0, 0, 1.3, 0.4, 1.2], [new THREE.IcosahedronGeometry(0.6, 0), 0.2, 6.2, -0.4, 0, 0, 1.2, 0.4, 1]]);
  const bam = [];
  for (const [cx, cz, n] of [[-30, 8, 38], [8, 20, 18], [32, 52, 26], [-40, -58, 30], [36, -46, 22]]) {
    for (let i = 0; i < n * 8 && bam.filter((b) => b.g === cx).length < n * (Q === 0 ? 0.55 : 1); i++) {
      const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 7, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!okSpot(x, z, 1)) continue;
      bam.push({ g: cx, x, y: groundH(x, z) - 0.3, z, ry: rnd() * 6.28, s: 0.75 + rnd() * 0.45 });
    }
  }
  instanced([{ geo: stalk, mat: bambooStalk }, { geo: leaves, mat: bambooLeaf }], bam);
  // หญ้าไหวตามลม + ดอกไม้ป่าแซม
  const blade = new THREE.PlaneGeometry(0.2, 1, 1, 3); blade.translate(0, 0.5, 0);
  { const p = blade.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) * 0.9)); }
  const tuft = mergeGeometries([blade.clone(), blade.clone().rotateY(1.05), blade.clone().rotateY(2.1)], false);
  const grassM = windify(lam(0xffffff, { side: THREE.DoubleSide }), 0.55, 1, 'grass');
  const gm = new THREE.InstancedMesh(tuft, grassM, QP.grass);
  const gc = new THREE.Color(); let gi = 0;
  for (let i = 0; i < QP.grass * 6 && gi < QP.grass; i++) {
    const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 88, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!okSpot(x, z, 0.5)) continue;
    const y = groundH(x, z); if (y > 14) continue;
    _o.position.set(x, y - 0.05, z); _o.rotation.set(0, 0, 0); const sc = 0.7 + rnd() * 0.9; _o.scale.set(1.2, sc, 1.2); _o.updateMatrix();
    gm.setMatrixAt(gi, _o.matrix);
    const f = rnd();
    gc.setHex(f < 0.035 ? 0xd8322a : f < 0.06 ? 0xf4efe0 : f < 0.075 ? 0xe9b43c : 0x7aa35c).lerp(new THREE.Color(0x9cba6a), f > 0.075 ? rnd() * 0.6 : 0);
    gm.setColorAt(gi, gc); gi++;
  }
  gm.count = gi; gm.instanceMatrix.needsUpdate = true; gm.instanceColor.needsUpdate = true; gm.computeBoundingSphere();
  scene.add(gm);
}

// ════════════════════════════════════════════════════════════════
//  อนุภาคทั้งเมือง (GPU ล้วน)
// ════════════════════════════════════════════════════════════════
// กลีบดอกไม้ / ใบไม้ปลิว
{
  const n = QP.petals, pos = new Float32Array(n * 3), seed = new Float32Array(n), col = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const src = PETAL_SRC.length && rnd() < 0.55 ? PETAL_SRC[Math.floor(rnd() * PETAL_SRC.length)] : [(rnd() - 0.5) * 150, (rnd() - 0.5) * 150];
    pos.set([src[0] + (rnd() - 0.5) * 16, 0, src[1] + (rnd() - 0.5) * 16], i * 3); seed[i] = rnd();
    c.setHex([0xf6b6c8, 0xf39ab4, 0xfbe3ea, 0xe0763c, 0xf2c14e, 0xf6b6c8][Math.floor(rnd() * 6)]); col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const u = { uT: TIME, uWind: WIND, uNight: NIGHT, uPx: { value: renderer.getPixelRatio() } }; PIXEL_U.push(u.uPx);
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, vertexColors: true,
    vertexShader: `${PARTICLE_HEAD} uniform float uPx; varying vec3 vC; varying float vR;
      void main(){
        float H = 16.0, t = uT * (0.25 + aSeed * 0.2) + aSeed * 40.0;
        float y = H - mod(t * 1.6, H);
        float fall = H - y;
        vec3 p = position + vec3(fall * uWind * 2.2 + sin(t * 1.3 + aSeed * 9.0) * 1.2, y + 0.3, cos(t * 1.1 + aSeed * 5.0) * 1.2 + fall * uWind * 0.6);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = (5.0 + aSeed * 4.0) * uPx * (90.0 / -mv.z);
        vA = smoothstep(0.0, 2.0, y) * smoothstep(H, H - 2.0, y); vC = color; vR = t * 2.0 + aSeed * 6.28;
      }`,
    fragmentShader: `uniform float uNight; varying float vA; varying vec3 vC; varying float vR;
      void main(){ vec2 q = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); q = mat2(c, -s, s, c) * q; q.x *= 2.2;
        if (length(q) > 0.5) discard; gl_FragColor = vec4(vC * (1.0 - uNight * 0.6), vA * 0.95); }`,
  }));
  pts.frustumCulled = false; scene.add(pts);
}
// หิ่งห้อย (กลางคืน)
function glowSystem(list, { night = true, add = true } = {}) {
  const n = list.length, pos = new Float32Array(n * 3), seed = new Float32Array(n), col = new Float32Array(n * 3), sz = new Float32Array(n), c = new THREE.Color();
  list.forEach((l, i) => { pos.set([l.p.x, l.p.y, l.p.z], i * 3); seed[i] = l.seed ?? rnd(); c.setHex(l.c); col.set([c.r, c.g, c.b], i * 3); sz[i] = l.s; });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aS', new THREE.BufferAttribute(sz, 1));
  const u = { uT: TIME, uWind: WIND, uNight: NIGHT, uPx: { value: renderer.getPixelRatio() }, uMode: { value: night ? 1 : 0 } }; PIXEL_U.push(u.uPx);
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, vertexColors: true,
    vertexShader: `${PARTICLE_HEAD} uniform float uPx, uNight, uMode; attribute float aS; varying vec3 vC;
      void main(){
        vec3 p = position;
        if (aS < 0.0) { p += vec3(sin(uT * 0.7 + aSeed * 30.0) * 2.0, sin(uT * 1.3 + aSeed * 17.0) * 0.6, cos(uT * 0.6 + aSeed * 21.0) * 2.0); }
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        float s = abs(aS);
        gl_PointSize = s * uPx * (300.0 / -mv.z);
        float flick = aS < 0.0 ? 0.5 + 0.5 * sin(uT * 3.0 + aSeed * 50.0) : 0.9 + 0.1 * sin(uT * 7.0 + aSeed * 40.0);
        vA = mix(1.0, uNight, uMode) * flick; vC = color;
      }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = pow(1.0 - d * 2.0, 2.2); gl_FragColor = vec4(vC * (0.6 + a), a * vA); }`,
  }));
  p.frustumCulled = false; scene.add(p);
  return p;
}
{
  const ff = [];
  for (let i = 0; i < (Q === 0 ? 60 : 140); i++) { const a = rnd() * 6.28, r = 8 + rnd() * 70, x = Math.cos(a) * r, z = Math.sin(a) * r; if (groundH(x, z) < -0.5) continue; ff.push({ p: new THREE.Vector3(x, groundH(x, z) + 0.8 + rnd() * 2.5, z), c: 0xd8ff7a, s: -0.9 }); }
  glowSystem(ff);
}
// ริ้วลม (เอกลักษณ์แบบ Where Winds Meet) — ความถี่/ความชัดตาม CPU
const STREAKS = [];
for (let i = 0; i < (Q === 0 ? 4 : 9); i++) {
  const u = { uT: TIME, uWind: WIND, uSeed: { value: rnd() }, uNight: NIGHT };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 64, 1), new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `uniform float uT, uWind, uSeed; varying float vS; varying float vPh;
      void main(){
        float s = position.x + 0.5;
        float ph = fract(uT * (0.05 + uSeed * 0.04) * (0.6 + uWind) + uSeed * 9.0);
        float ang = 0.55 + uSeed * 0.5;
        vec3 dir = vec3(cos(ang), 0.0, sin(ang) * 0.6);
        vec3 start = vec3(-90.0 + uSeed * 30.0, 4.0 + uSeed * 14.0, -50.0 + fract(uSeed * 7.3) * 100.0);
        vec3 p = start + dir * (s * 34.0 + ph * 170.0);
        p.y += sin(s * 6.0 + uSeed * 20.0 + uT * 0.8) * 1.4 + sin(s * 2.0 + ph * 9.0) * 2.0;
        p.z += cos(s * 4.0 + uSeed * 13.0) * 3.0;
        p.y += position.y * (0.18 + 0.12 * sin(s * 3.14));
        vS = s; vPh = ph;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform float uWind, uNight; varying float vS; varying float vPh;
      void main(){
        float a = smoothstep(0.0, 0.35, vS) * smoothstep(1.0, 0.75, vS) * smoothstep(0.0, 0.15, vPh) * smoothstep(1.0, 0.7, vPh);
        a *= clamp(uWind * 0.55, 0.12, 0.6);
        gl_FragColor = vec4(mix(vec3(1.0), vec3(0.75, 0.82, 1.0), uNight), a);
      }`,
  }));
  m.frustumCulled = false; scene.add(m); STREAKS.push(m);
}
// ฝน (ตาม RAM)
const rainU = { uT: TIME, uWind: WIND, uRain: { value: 0 } };
{
  const n = Q === 0 ? 500 : 1300, pos = new Float32Array(n * 6), seed = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const x = (rnd() - 0.5) * 180, z = (rnd() - 0.5) * 180, s = rnd(); pos.set([x, 0, z, x, 1, z], i * 6); seed[i * 2] = seed[i * 2 + 1] = s; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const r = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms: rainU, transparent: true, depthWrite: false,
    vertexShader: `uniform float uT, uWind, uRain; attribute float aSeed; varying float vA;
      void main(){ float y = 60.0 - mod(uT * (38.0 + aSeed * 14.0) + aSeed * 60.0, 60.0);
        vec3 p = vec3(position.x + (60.0 - y) * uWind * 0.25, y + position.y * 1.6, position.z);
        p.x += position.y * uWind * 0.4;
        vA = step(aSeed, uRain) * 0.35; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.8, 0.85, 0.95, vA); }`,
  }));
  r.frustumCulled = false; scene.add(r);
}

// ════════════════════════════════════════════════════════════════
//  สำนักต่างๆ (อาคาร)
// ════════════════════════════════════════════════════════════════
const buildings = {};
const hitMeshes = [];
function place(id, g) {
  const s = SITES[id] || g.userData.site;
  g.position.set(s.x, groundH(s.x, s.z), s.z);
  g.rotation.y = g.userData.ry ?? FACE(s.x, s.z);
  scene.add(g); g.updateMatrixWorld(true);
  return g;
}
function register(id, g, meta) {
  const b = { id, g, status: 'ok', why: '', ...meta };
  g.traverse((o) => { if (o.isMesh) { o.userData.bid = id; hitMeshes.push(o); } });
  const el = document.createElement('div');
  el.className = 'lbl' + (meta.hero ? ' hero' : '');
  el.innerHTML = `<span class="zh">${esc(meta.zh)}</span><span class="dot"></span><span class="nm">${esc(meta.title)}</span><span class="m"></span>`;
  el.onclick = () => selectBuilding(id, false, true);
  $('labels').appendChild(el);
  b.label = el; b.metricEl = el.querySelector('.m');
  b.anchor = new THREE.Vector3(0, meta.anchorY || 10, 0);
  buildings[id] = b;
  return b;
}
const worldOf = (g, x, y, z) => g.localToWorld(new THREE.Vector3(x, y, z));

// ── 1. หอเทียนจี (天机阁) ศูนย์บัญชาการ AI — ตึกเด่นที่สุด ──────
const hero = new THREE.Group();
{
  const K = kit(), g = hero;
  K.box('stone', 30, 1.2, 30, 0, 0.6, 0); K.box('stoneD', 30.6, 0.22, 30.6, 0, 1.18, 0);
  K.box('stone', 21, 1.2, 21, 0, 1.8, 0); K.box('stoneD', 21.5, 0.22, 21.5, 0, 2.38, 0);
  for (let i = 0; i < 6; i++) K.box('stone', 5.5, (i + 1) * 0.4, 1.2, 0, (i + 1) * 0.2, 17.6 - i * 1.25);
  for (let i = -7; i <= 7; i++) for (const s of [-1, 1]) {
    if (!(Math.abs(i) <= 1 && s === 1)) K.box('white', 0.3, 0.95, 0.3, i * 2, 1.7, s * 14.6);
    K.box('white', 0.3, 0.95, 0.3, s * 14.6, 1.7, i * 2);
  }
  for (const s of [-1, 1]) { K.box('white', 12, 0.16, 0.16, s * 8.6, 2.0, 14.6); K.box('white', 0.16, 0.16, 29, s * 14.6, 2.0, 0); }
  K.box('white', 29, 0.16, 0.16, 0, 2.0, -14.6);
  for (const a of [-1, 1]) for (const b of [-1, 1]) { K.box('stone', 0.8, 1.8, 0.8, a * 13.4, 2.3, b * 13.4); K.box('paper', 0.9, 0.8, 0.9, a * 13.4, 3.5, b * 13.4); K.add('roofDark', new THREE.ConeGeometry(0.9, 0.6, 4), a * 13.4, 4.2, b * 13.4, Math.PI / 4); }
  let y = 2.4; const S = [10.5, 8.8, 7.4, 6.2, 5.0];
  S.forEach((s, i) => { y = tier(K, g, { s, h: i ? 3.1 : 4.6, y, roof: i === 4 ? 'roofGold' : 'roofJade', curl: 1.35, ov: 1.9 - i * 0.1, next: S[i + 1] || 0, balcony: i > 0 }); });
  K.cyl('gold', 0.22, 0.42, 4.4, 0, y + 2.2, 0, 8);
  for (let k = 0; k < 5; k++) K.add('gold', new THREE.TorusGeometry(0.62 - k * 0.08, 0.1, 6, 16), 0, y + 0.9 + k * 0.7, 0, 0, Math.PI / 2);
  // กระถางธูปสามขา (鼎) + ควันธูป
  K.cyl('bronze', 1.3, 1.0, 1.4, 0, 3.3, 9.2, 14); K.cyl('bronze', 1.45, 1.45, 0.2, 0, 4.0, 9.2, 14);
  for (let k = 0; k < 3; k++) { const a = k * 2.09; K.cyl('bronze', 0.12, 0.12, 0.9, Math.cos(a) * 0.8, 2.85, 9.2 + Math.sin(a) * 0.8, 6); }
  for (const s of [-1, 1]) K.box('bronze', 0.16, 0.7, 0.6, s * 1.3, 4.3, 9.2);
  const smoke = emitter({ n: 20, c1: 0xf3efe6, c2: 0xc9c3b8, size: 9, rise: 9, spread: 1.6, life: 6, alpha: 0.35, drift: 6 });
  smoke.position.set(0, 4.1, 9.2); g.add(smoke);
  K.build(g);
  const pl = plaque('天机阁', { w: 4.6, h: 1.4 }); pl.position.set(0, 2.4 + 4.6 - 0.8, 5.25 + 0.36); g.add(pl);
  const b1 = banner('江湖', { len: 3.2 }), b2 = banner('瓦希德', { len: 3.2, bg: '#1d3a5f' });
  for (const [b, x] of [[b1, -10.6], [b2, 10.6]]) { const K2 = kit(); K2.cyl('woodD', 0.12, 0.16, 11, x, 2.4 + 5.5, 11.2, 6); K2.add('gold', new THREE.SphereGeometry(0.24, 8, 6), x, 2.4 + 11.1, 11.2); K2.build(g); b.position.set(x, 2.4 + 9.6, 11.2); g.add(b); }
  // ไข่มุกปราณ (AI) + วงแหวนทอง หมุนเร็วขึ้นเมื่อ AI กำลังคิด
  const orbY = y + 5.4;
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1.0, 24, 16), new THREE.MeshBasicMaterial({ color: 0xbff6ff }));
  orb.position.y = orbY; g.add(orb);
  const rings = [0, 1, 2].map((i) => { const r = new THREE.Mesh(new THREE.TorusGeometry(1.7 + i * 0.35, 0.05, 6, 48), new THREE.MeshBasicMaterial({ color: 0xffd36e, transparent: true, opacity: 0.85 })); r.position.y = orbY; r.rotation.set(i * 0.9, i * 0.6, 0); g.add(r); return r; });
  g.userData = { orb, rings, orbY, top: y };
  place('hero', g);
  GLOWS.push({ p: worldOf(g, 0, orbY, 0), c: 0x9fe9ff, s: 9, seed: 0.5, day: true });
  for (const a of [-1, 1]) for (const b of [-1, 1]) GLOWS.push({ p: worldOf(g, a * 13.4, 3.5, b * 13.4), c: 0xffc070, s: 3.2 });
}
register('hero', hero, { title: 'หอเทียนจี · ศูนย์บัญชาการ AI', zh: '天机阁', icon: '🎩', hero: true, anchorY: hero.userData.orbY + 3, pm2: 'lab-dashboard', link: '/gemini', linkLabel: 'เปิดห้องแชท AI' });

// ── 2. โรงงิ้ว (戏台) สตูดิโอคลิป ───────────────────────────────
const studio = new THREE.Group();
{
  const K = kit(), g = studio;
  K.box('stone', 12.5, 2.2, 9.5, 0, 1.1, 0); K.box('wood', 11.8, 0.22, 8.8, 0, 2.3, 0);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) K.box('stone', 2.4, 0.55 * (i + 1), 0.8, s * 7.5, 0.275 * (i + 1), 2.6 - i * 0.8);
  K.box('redD', 11.4, 4.8, 0.4, 0, 4.8, -4.0);
  for (const x of [-5.4, -1.9, 1.9, 5.4]) K.cyl('red', 0.24, 0.26, 4.8, x, 4.8, 4.0, 8);
  for (const x of [-5.4, 5.4]) K.cyl('red', 0.24, 0.26, 4.8, x, 4.8, 0, 8);
  K.box('red', 12.2, 0.5, 9.2, 0, 7.4, 0); K.box('gold', 12.3, 0.1, 9.3, 0, 7.1, 0); K.box('jade', 11.8, 0.35, 8.8, 0, 7.8, 0);
  for (const s of [-1, 1]) K.box('red', 1.6, 0.35, 0.3, s * 4.4, 6.8, 4.15);   // ค้ำยันโค้ง
  K.add('roofDark', roofGeo(15.8, 12.2, 3.3, 1.9), 0, 7.95, 0);
  K.box('black', 4.0, 0.45, 0.45, 0, 11.35, 0);
  for (const s of [-1, 1]) K.add('black', new THREE.ConeGeometry(0.3, 1.4, 6), s * 2.2, 11.8, 0, 0, 0, -s * 0.4);
  K.build(g);
  // ม่านฉากหลัง = จอผ้าแสดงชื่อคลิปล่าสุด (เลื่อนด้วย texture offset)
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 3.9), new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45 }));
  scr.position.set(0, 4.75, -3.78); g.add(scr);
  const pl = plaque('戏台', { w: 3.2, h: 1.1 }); pl.position.set(0, 6.5, 4.6); g.add(pl);
  const drums = [-1, 1].map((s) => { const d = new THREE.Group(); const K2 = kit(); K2.add('red', new THREE.CylinderGeometry(0.85, 0.85, 1.0, 16), 0, 0, 0, 0, Math.PI / 2); K2.add('white', new THREE.CylinderGeometry(0.8, 0.8, 1.04, 16), 0, 0, 0, 0, Math.PI / 2); K2.cyl('woodD', 0.06, 0.06, 1.4, 0, -0.9, 0, 5); K2.build(d); d.position.set(s * 4.3, 3.9, 2.6); g.add(d); return d; });
  g.userData = { cv, tex, drums, text: '', sub: '', rendering: 0 };
  place('studio', g);
}
register('studio', studio, { title: 'โรงงิ้ว · สตูดิโอคลิป', zh: '戏台', icon: '🎬', anchorY: 13, link: '/video-studio', linkLabel: 'เปิด Video Studio' });
function drawStudioScreen() {
  const u = studio.userData, g = u.cv.getContext('2d'), w = 1024, h = 256;
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#5c1410'); gr.addColorStop(1, '#2b0806'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#d9a83c'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = '#f6dc98'; g.textBaseline = 'middle'; g.font = '600 64px "Noto Serif Thai"';
  g.fillText(u.text || 'HOMELAB STUDIOS', 30, 104);
  g.font = '40px "Noto Serif Thai"'; g.fillStyle = u.rendering ? '#ff8a7a' : '#e6c27a'; g.fillText(u.sub || '', 30, 196);
  u.tex.needsUpdate = true;
}

// ── 3. โรงตั๋วเงิน (钱庄) OnePercentBot ──────────────────────────
const bank = new THREE.Group();
{
  const K = kit(), g = bank;
  hall(K, g, { w: 10, d: 7, h: 3.4, roofH: 1.0, curl: 0.55, ov: 1.0, ridge: false, lanterns: true });
  const y2 = 0.9 + 3.4 + 0.9;
  K.add('wall', wallGeo(8.4, 3, 5.6), 0, y2 + 1.5, 0);
  for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('red', 0.2, 0.2, 3, a * 4.4, y2 + 1.5, b * 3.0, 8);
  K.box('red', 9.2, 0.35, 6.4, 0, y2 + 3, 0); K.box('jade', 9.0, 0.28, 6.2, 0, y2 + 3.3, 0);
  K.add('roofDark', roofGeo(12.4, 9.4, 2.5, 1.25), 0, y2 + 3.45, 0);
  K.box('black', 3.4, 0.4, 0.4, 0, y2 + 6.05, 0);
  for (const s of [-1, 1]) K.add('black', new THREE.ConeGeometry(0.26, 1.2, 6), s * 1.9, y2 + 6.4, 0, 0, 0, -s * 0.4);
  K.cyl('woodD', 0.1, 0.12, 5, 6.6, 2.5 + 0.9, 3.6, 6); K.box('woodD', 1.6, 0.12, 0.12, 5.9, 5.6, 3.6);
  K.build(g);
  const pl = plaque('钱庄', { w: 3, h: 1.0 }); pl.position.set(0, y2 + 1.9, 2.82); g.add(pl);
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  const tick = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 0.75), new THREE.MeshBasicMaterial({ map: tex }));
  tick.position.set(0, 0.9 + 3.4 - 0.55, 3.84); g.add(tick);
  const f = banner('钱', { len: 2.4, hgt: 1.0 }); f.rotation.z = -Math.PI / 2; f.position.set(5.2, 5.5, 3.6); g.add(f);
  const coin = new THREE.Group(); const K2 = kit();
  K2.add('gold', new THREE.CylinderGeometry(1.5, 1.5, 0.22, 28), 0, 0, 0, 0, Math.PI / 2); K2.box('black', 0.7, 0.7, 0.26, 0, 0, 0); K2.build(coin);
  coin.position.set(0, y2 + 8.4, 0); g.add(coin);
  g.userData = { cv, tex, coin, text: '' };
  place('bank', g);
}
register('bank', bank, { title: 'โรงตั๋วเงิน · OnePercentBot', zh: '钱庄', icon: '💹', anchorY: 17, pm2: 'onepercentbot', link: 'https://homelab.tail285279.ts.net:6015/', linkLabel: 'เปิดหน้าบอท', ext: true });
function drawBankTicker() {
  const u = bank.userData, g = u.cv.getContext('2d');
  g.fillStyle = '#1a120c'; g.fillRect(0, 0, 1024, 96); g.fillStyle = '#ffcf6e'; g.font = '600 46px "Noto Serif Thai"'; g.textBaseline = 'middle';
  g.fillText(u.text || 'ONEPERCENT TRADING BOT', 16, 50); u.tex.needsUpdate = true;
}

// ── 4. เรือนสวน (四合院) บ้านอัจฉริยะ IoT ───────────────────────
const home = new THREE.Group();
{
  const K = kit(), g = home;
  const W = 17, D = 15, wh = 2.5;
  const wall = (len, x, z, ry) => { K.add('plaster', new THREE.BoxGeometry(len, wh, 0.5), x, wh / 2, z, ry); K.add('roofDark', new THREE.BoxGeometry(len + 0.3, 0.35, 1.1), x, wh + 0.15, z, ry); };
  wall(W, 0, -D / 2, 0); wall(D, -W / 2, 0, Math.PI / 2); wall(D, W / 2, 0, Math.PI / 2);
  wall(W / 2 - 1.8, -(W / 4 + 0.9), D / 2, 0); wall(W / 2 - 1.8, W / 4 + 0.9, D / 2, 0);
  for (const s of [-1, 1]) K.cyl('red', 0.22, 0.22, 3.4, s * 1.6, 1.7, D / 2, 8);
  K.box('red', 3.8, 0.4, 0.8, 0, 3.4, D / 2); K.add('roofDark', roofGeo(5.0, 2.6, 1.0, 0.7), 0, 3.6, D / 2);
  hall(K, g, { w: 10, d: 4.6, h: 3.0, x: 0, z: -4.2, base: 0.6, curl: 1.0 });
  for (const s of [-1, 1]) hall(K, g, { w: 4.2, d: 3.6, h: 2.5, x: s * 5.6, z: 1.6, base: 0.4, roofH: 1.4, curl: 0.7, ridge: false, steps: false, lanterns: false });
  K.add('water2', new THREE.CylinderGeometry(2.0, 2.0, 0.1, 24), 0, 0.08, 3.8); K.add('stone', new THREE.TorusGeometry(2.05, 0.18, 6, 24), 0, 0.1, 3.8, 0, Math.PI / 2);
  for (let i = 0; i < 6; i++) K.add('leafPlum', new THREE.SphereGeometry(0.22, 6, 4), Math.cos(i) * 1.2, 0.2, 3.8 + Math.sin(i * 1.7) * 1.1);
  K.build(g);
  const pl = plaque('四合院', { w: 2.6, h: 0.8 }); pl.position.set(0, 3.0, D / 2 + 0.42); g.add(pl);
  place('home', g);
  for (const s of [-1, 1]) lanternAt(g, s * 1.6, 3.0, D / 2 + 0.5);
}
register('home', home, { title: 'เรือนสวน · บ้านอัจฉริยะ IoT', zh: '四合院', icon: '🏡', anchorY: 9.5, pm2: 'iot-dashboard', link: 'https://homelab.tail285279.ts.net:8124/', linkLabel: 'เปิด Home Assistant', ext: true, link2: '/energy', link2Label: 'หน้าพลังงาน' });

// ── 5. โรงหลอมกังหันน้ำ (水车坊) พลังงาน PZEM ─────────────────────
const power = new THREE.Group();
let wheel, forgeM;
{
  const K = kit(), g = power;
  hall(K, g, { w: 7.5, d: 5, h: 3.0, roof: 'roofDark', curl: 0.8 });
  K.box('stoneD', 1.4, 8, 1.4, 3.0, 4.0, -1.4);
  K.build(g);
  forgeM = lam(0x2a0c00, { emissive: 0xff5a10, emissiveIntensity: 1 });
  const forge = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.4), forgeM); forge.position.set(-1.6, 0.9 + 0.9, 2.82); g.add(forge);
  const sm = emitter({ n: 22, c1: 0x9a958c, c2: 0x5a5750, size: 10, rise: 12, spread: 1.4, life: 5, alpha: 0.4, drift: 7 });
  sm.position.set(3.0, 8.1, -1.4); g.add(sm);
  const sp = emitter({ n: 26, c1: 0xffd070, c2: 0xff4a10, size: 2.2, rise: 5, spread: 2.4, life: 1.4, additive: true, alpha: 1 });
  sp.position.set(3.0, 8.1, -1.4); g.add(sp);
  g.userData = { smoke: sm, sparks: sp };
  place('power', g);
  // กังหันน้ำริมแม่น้ำ
  wheel = new THREE.Group(); const spin = new THREE.Group(); wheel.add(spin);
  const K2 = kit();
  for (const z of [-0.7, 0.7]) K2.add('wood', new THREE.TorusGeometry(3.2, 0.14, 6, 30), 0, 0, z);
  for (let i = 0; i < 8; i++) K2.add('wood', new THREE.BoxGeometry(6.4, 0.16, 0.16), 0, 0, 0, 0, 0, i * Math.PI / 8);
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; K2.add('woodD', new THREE.BoxGeometry(0.9, 0.12, 1.6), Math.cos(a) * 3.3, Math.sin(a) * 3.3, 0, 0, 0, a); }
  K2.add('woodD', new THREE.CylinderGeometry(0.25, 0.25, 2.4, 8), 0, 0, 0, 0, Math.PI / 2);
  K2.build(spin);
  const K3 = kit(); for (const z of [-1.3, 1.3]) K3.box('woodD', 0.3, 4.6, 0.3, 0, -0.9, z); K3.build(wheel);
  wheel.position.set(-24.6, 1.4, -36); wheel.rotation.y = Math.atan2(0.95, 0.32);
  wheel.userData.spin = spin; scene.add(wheel);
  const splash = emitter({ n: 18, c1: 0xffffff, c2: 0xd8eef2, size: 7, rise: 1.6, spread: 3, life: 1.6, alpha: 0.5, drift: 0 });
  splash.position.set(-24.6, WATER_Y, -36); scene.add(splash);
}
register('power', power, { title: 'โรงหลอมกังหันน้ำ · ไฟฟ้า PZEM', zh: '水车坊', icon: '⚡', anchorY: 11, link: '/energy', linkLabel: 'เปิดหน้าพลังงาน' });

// ── 6. หอดูดาว (观星台) AI Router ────────────────────────────────
const observ = new THREE.Group();
{
  const K = kit(), g = observ;
  K.add('stone', new THREE.CylinderGeometry(5.6, 6.2, 2.6, 20), 0, 1.3, 0);
  K.add('stoneD', new THREE.CylinderGeometry(5.9, 5.9, 0.2, 20), 0, 2.62, 0);
  for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; if (Math.abs(a - Math.PI / 2) < 0.3) continue; K.box('white', 0.25, 0.8, 0.25, Math.cos(a) * 5.5, 3.1, Math.sin(a) * 5.5); }
  for (let i = 0; i < 5; i++) K.box('stone', 2.4, 0.52 * (i + 1), 0.8, 0, 0.26 * (i + 1), 8.6 - i * 0.8);
  K.add('bronze', new THREE.CylinderGeometry(0.5, 0.9, 1.6, 8), 0, 3.5, 0);
  K.build(g);
  const arm = new THREE.Group(); arm.position.y = 6.4; g.add(arm);
  const rings = [2.3, 1.95, 1.6].map((r, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 6, 48), M.gold); m.rotation.set(i === 0 ? Math.PI / 2 : 0, i * 0.8, i === 2 ? 0.5 : 0); arm.add(m); return m; });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), lam(0x3c6188, { emissive: 0x2244aa, emissiveIntensity: 0.4 })); arm.add(globe);
  g.userData = { arm, rings };
  place('observ', g);
}
register('observ', observ, { title: 'หอดูดาว · AI Router', zh: '观星台', icon: '🔭', anchorY: 10.5, pm2: 'ai-gateway', link: '/quota', linkLabel: 'เปิดหน้าโควตา AI' });

// ── 7. หอพิราบสื่อสาร (飞鸽楼) VPN · MQTT ────────────────────────
const radio = new THREE.Group();
{
  const K = kit(), g = radio;
  K.box('stone', 7, 1, 7, 0, 0.5, 0);
  let y = 1; const S = [4.6, 3.8, 3.1];
  S.forEach((s, i) => { y = tier(K, g, { s, h: i ? 2.6 : 3.6, y, roof: 'roofBlue', curl: 1.0, ov: 1.3, next: S[i + 1] || 0, balcony: i > 0, lanterns: i === 0 }); });
  K.cyl('bronze', 0.9, 0.5, 0.8, 0, y + 0.6, 0, 10); K.cyl('stoneD', 0.25, 0.3, 1.4, 0, y - 0.1, 0, 6);
  K.build(g);
  const fire = emitter({ n: 22, c1: 0xffe08a, c2: 0xff5a1a, size: 5, rise: 2.4, spread: 0.9, life: 1.1, additive: true, alpha: 0.9 });
  fire.position.set(0, y + 1.0, 0); g.add(fire);
  // นกพิราบบินวน (จำนวนตามความเร็วเครือข่ายจริง)
  const n = 30, pos = new Float32Array(n * 3), sd = new Float32Array(n);
  for (let i = 0; i < n; i++) sd[i] = (i + 0.5) / n;
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const pu = { uT: TIME, uWind: WIND, uRate: { value: 0.2 }, uPx: { value: renderer.getPixelRatio() }, uNight: NIGHT }; PIXEL_U.push(pu.uPx);
  const birds = new THREE.Points(pg, new THREE.ShaderMaterial({
    uniforms: pu, transparent: true, depthWrite: false,
    vertexShader: `${PARTICLE_HEAD} uniform float uRate, uPx;
      void main(){ float a = uT * (0.5 + h1(aSeed) * 0.5) + aSeed * 40.0; float r = 6.0 + h1(aSeed * 3.0) * 14.0;
        vec3 p = vec3(cos(a) * r, 10.0 + sin(a * 2.0 + aSeed * 9.0) * 3.0 + h1(aSeed * 5.0) * 8.0, sin(a) * r * 0.8);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = step(aSeed, uRate) * 6.0 * uPx * (120.0 / -mv.z); vA = 1.0; vK = sin(uT * 14.0 + aSeed * 30.0); }`,
    fragmentShader: `uniform float uNight; varying float vA; varying float vK; void main(){ vec2 q = gl_PointCoord - 0.5; float w = abs(q.y + abs(q.x) * (0.6 * vK)) < 0.08 ? 1.0 : 0.0; if (w < 0.5 || abs(q.x) > 0.45) discard; gl_FragColor = vec4(mix(vec3(0.97), vec3(0.6, 0.65, 0.8), uNight), 0.95); }`,
  }));
  birds.frustumCulled = false; g.add(birds);
  g.userData = { birds: pu, fireTop: y + 1 };
  place('radio', g);
  GLOWS.push({ p: worldOf(g, 0, y + 1.6, 0), c: 0xffa040, s: 5 });
}
register('radio', radio, { title: 'หอพิราบสื่อสาร · VPN · MQTT', zh: '飞鸽楼', icon: '🕊️', anchorY: 19, link: 'https://homelab.tail285279.ts.net:51821/', linkLabel: 'WireGuard', ext: true, link2: 'https://homelab.tail285279.ts.net:18083/', link2Label: 'EMQX', ext2: true });

// ── 8. ยุ้งฉาง (粮仓) ดิสก์ ──────────────────────────────────────
const storage = new THREE.Group();
{
  const g = storage; g.userData.silos = [];
  for (let i = 0; i < 4; i++) {
    const sg = new THREE.Group(), K = kit();
    K.add('plaster', new THREE.CylinderGeometry(2.1, 2.25, 3.8, 16), 0, 1.9, 0);
    K.add('wood', new THREE.CylinderGeometry(2.28, 2.28, 0.25, 16), 0, 0.4, 0); K.add('wood', new THREE.CylinderGeometry(2.18, 2.18, 0.2, 16), 0, 3.5, 0);
    K.add('thatch', new THREE.ConeGeometry(3.0, 2.6, 16), 0, 5.1, 0); K.add('woodD', new THREE.SphereGeometry(0.3, 8, 6), 0, 6.45, 0);
    K.box('woodD', 1.0, 4.4, 0.16, 0, 2.6, 2.65); K.box('woodD', 0.9, 0.5, 0.16, 0, 0.25, 2.65);
    K.build(sg);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1, 0.12), lam(0x3f8f5a, { emissive: 0x3f8f5a, emissiveIntensity: 0.25 }));
    bar.geometry.translate(0, 0.5, 0); bar.position.set(0, 0.5, 2.75); bar.scale.y = 0.01; sg.add(bar);
    sg.position.x = (i - 1.5) * 5.4; g.add(sg);
    g.userData.silos.push({ g: sg, bar, cur: 0, target: 0, mount: '' });
  }
  place('storage', g);
}
register('storage', storage, { title: 'ยุ้งฉาง · ดิสก์', zh: '粮仓', icon: '🗄️', anchorY: 9.5, link: 'https://homelab.tail285279.ts.net/files/', linkLabel: 'เปิด File Browser', ext: true });

// ── 9. ท่าเรือ (码头) Docker ─────────────────────────────────────
const harbor = new THREE.Group();
let crates, boats = [];
{
  const g = harbor, K = kit();
  g.userData.ry = Math.atan2(LAKE.x - SITES.docker.x, LAKE.z - SITES.docker.z);
  K.box('wood', 4.2, 0.3, 17, 0, 0.6, 9.5);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) K.cyl('woodD', 0.18, 0.18, 4.2, s * 1.9, -1.4, 2 + i * 3, 6);
  hall(K, g, { w: 8, d: 4.5, h: 2.8, z: -3.6, base: 0.5, roof: 'roofDark', curl: 0.7 });
  K.box('woodD', 0.4, 7, 0.4, 2.6, 3.5, 6);
  K.build(g);
  const boom = new THREE.Group(); boom.position.set(2.6, 6.6, 6); g.add(boom);
  const K2 = kit(); K2.box('wood', 0.25, 0.25, 6, 0, 0, 2.6); K2.cyl('woodD', 0.02, 0.02, 2.6, 0, -1.3, 5.4, 4); K2.box('red', 1.1, 0.8, 1.1, 0, -2.8, 5.4); K2.build(boom);
  crates = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 1.0, 1.2), lam(0xffffff), 30); crates.count = 0; g.add(crates);
  g.userData.boom = boom;
  place('docker', g);
  // เรือสำเภา 2 ลำ แล่นวนในทะเลสาบ
  const sailTex = canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#c9773c'; c.fillRect(0, 0, w, h); c.fillStyle = '#6b3a1c'; for (let y = 6; y < h; y += 12) c.fillRect(0, y, w, 3); });
  for (let i = 0; i < 2; i++) {
    const bt = new THREE.Group(), K3 = kit();
    K3.box('woodD', 1.8, 0.8, 5.2, 0, 0.2, 0); K3.box('woodD', 1.6, 0.6, 1.4, 0, 0.7, -2.4); K3.add('woodD', new THREE.ConeGeometry(0.9, 1.4, 4), 0, 0.3, 3.2, Math.PI / 4, Math.PI / 2);
    K3.cyl('wood', 0.08, 0.1, 5.4, 0, 3.0, 0.4, 5);
    K3.build(bt);
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 3.8), new THREE.MeshLambertMaterial({ map: sailTex, side: THREE.DoubleSide }));
    sail.position.set(0, 3.4, 0.5); sail.rotation.y = Math.PI / 2; bt.add(sail);
    scene.add(bt); boats.push({ g: bt, ph: i * Math.PI, r: 9 + i * 4, sp: 0.03 + i * 0.012 });
  }
}
register('docker', harbor, { title: 'ท่าเรือ · Docker', zh: '码头', icon: '🐳', anchorY: 9, link: 'https://homelab.tail285279.ts.net/portainer/', linkLabel: 'เปิด Portainer', ext: true });

// ── 10. สำนักศึกษา (书院) BrightSpeak ────────────────────────────
const school = new THREE.Group();
{
  const K = kit(), g = school;
  hall(K, g, { w: 11, d: 6, h: 3.4, roof: 'roofDark', curl: 1.0 });
  for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('red', 0.16, 0.16, 3, 8 + a * 1.5, 1.5, 2 + b * 1.5, 8);
  K.add('roofDark', roofGeo(4.6, 4.6, 1.6, 0.8, 0), 8, 3.1, 2);
  K.build(g);
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.75, 1.4, 14), M.bronze); bell.geometry.translate(0, -0.7, 0); bell.position.set(8, 2.9, 2); g.add(bell);
  const pl = plaque('书院', { w: 2.6, h: 0.9 }); pl.position.set(0, 0.9 + 3.4 - 0.7, 3.32); g.add(pl);
  g.userData = { bell };
  place('school', g);
}
register('school', school, { title: 'สำนักศึกษา · BrightSpeak', zh: '书院', icon: '🎓', anchorY: 9.5, pm2: 'brightspeak-academy', link: '/brightspeak/', linkLabel: 'เปิด BrightSpeak' });

// ── 11. ป้อมประตูเมือง (城楼) Valoria ─────────────────────────────
const castle = new THREE.Group();
{
  const K = kit(), g = castle;
  K.box('stoneD', 24, 6.5, 5.5, 0, 3.25, 0);
  for (let i = -11; i <= 11; i += 2) for (const s of [-1, 1]) K.box('stoneD', 1.1, 0.9, 0.5, i, 6.95, s * 2.5);
  K.box('black', 3.4, 4.2, 5.7, 0, 2.1, 0); K.add('black', new THREE.CylinderGeometry(1.7, 1.7, 5.7, 14, 1, false, Math.PI / 2, Math.PI), 0, 4.2, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) { K.box('stoneD', 4, 8, 6.5, s * 13.5, 4, 0); K.add('roofDark', roofGeo(5.6, 7.8, 1.6, 0.6), s * 13.5, 8, 0); }
  hall(K, g, { w: 12, d: 4, h: 3, y: 6.5, base: 0.35, steps: false, roof: 'roofDark', curl: 1.4, roofH: 2.2 });
  K.build(g);
  const pl = plaque('城楼', { w: 2.6, h: 0.9 }); pl.position.set(0, 5.6, 2.8); g.add(pl);
  for (const x of [-7, 7]) { const b = banner('瓦', { len: 2.2, hgt: 1.0 }); b.rotation.z = -Math.PI / 2; b.position.set(x, 6.3, 2.85); g.add(b); }
  place('castle', g);
  for (const s of [-1, 1]) GLOWS.push({ p: worldOf(g, s * 2.6, 4.6, 3.0), c: 0xff9a3a, s: 4 });
  for (const s of [-1, 1]) lanternAt(g, s * 2.6, 4.4, 3.0);
}
register('castle', castle, { title: 'ป้อมประตูเมือง · Valoria', zh: '城楼', icon: '🏰', anchorY: 15, pm2: 'valoria-rpg', link: '/rpg/', linkLabel: 'เข้าเกม Valoria' });

// ── 12. หอไฟสัญญาณ (烽火台) Uptime Kuma ──────────────────────────
const kumaT = new THREE.Group();
{
  const K = kit(), g = kumaT;
  K.add('stoneD', new THREE.CylinderGeometry(2.4, 3.4, 10, 4), 0, 5, 0, Math.PI / 4);
  K.box('stone', 5.2, 0.5, 5.2, 0, 10.2, 0);
  for (const a of [-1, 1]) for (let i = -2; i <= 2; i += 2) { K.box('stone', 0.6, 0.8, 0.5, i, 10.8, a * 2.4); K.box('stone', 0.5, 0.8, 0.6, a * 2.4, 10.8, i); }
  K.cyl('bronze', 1.0, 0.6, 0.8, 0, 10.85, 0, 10);
  K.build(g);
  const calm = emitter({ n: 20, c1: 0xffe08a, c2: 0xff7a2a, size: 5, rise: 2.2, spread: 0.9, life: 1, additive: true, alpha: 0.9 });
  calm.position.set(0, 11.2, 0); g.add(calm);
  const alarmSmoke = emitter({ n: 40, c1: 0x3a3030, c2: 0x8a7a70, size: 26, rise: 40, spread: 4, life: 7, alpha: 0.7, drift: 14 });
  alarmSmoke.position.set(0, 11.5, 0); alarmSmoke.visible = false; g.add(alarmSmoke);
  const KF = kit(); const fb = flagPole(KF, g, '烽', 2.6, 2.6, 10.4, { h: 3, len: 1.6, bg: '#1d3a5f' }); KF.build(g);
  g.userData = { calm, alarmSmoke, flag: fb };
  place('lighthouse', g);
  GLOWS.push({ p: worldOf(g, 0, 11.8, 0), c: 0xffb050, s: 7, day: true });
}
register('lighthouse', kumaT, { title: 'หอไฟสัญญาณ · Uptime Kuma', zh: '烽火台', icon: '🔥', anchorY: 14, link: 'https://homelab.tail285279.ts.net:3001/', linkLabel: 'เปิด Uptime Kuma', ext: true });

// ── ประตูป่ายฟาง (牌坊) หน้าหุบเขา — ของตกแต่ง ────────────────────
{
  const g = new THREE.Group(), K = kit();
  for (const x of [-5, -1.8, 1.8, 5]) { K.cyl('red', 0.32, 0.36, Math.abs(x) > 3 ? 5.5 : 7, x, Math.abs(x) > 3 ? 2.75 : 3.5, 0, 8); K.box('stone', 1, 1, 1, x, 0.5, 0); }
  K.box('red', 4.4, 0.5, 0.6, 0, 6.2, 0); K.add('roofDark', roofGeo(5.6, 1.8, 0.9, 0.9), 0, 7.0, 0);
  for (const s of [-1, 1]) { K.box('red', 3.8, 0.45, 0.55, s * 3.4, 4.9, 0); K.add('roofDark', roofGeo(4.4, 1.6, 0.7, 0.7), s * 3.4, 5.6, 0); }
  K.build(g);
  const pl = plaque('ยุทธภพโฮมแล็บ', { w: 3.4, h: 0.85, font: 'Charmonman' }); pl.position.set(0, 5.5, 0.34); g.add(pl);
  place('gate', g);
}

// ── สะพานโค้งข้ามแม่น้ำ (ทางไปหอไฟสัญญาณ) — ของตกแต่ง ────────────
{
  const g = new THREE.Group(), K = kit(), L = 16;
  for (let i = 0; i <= 12; i++) { const t = i / 12, x = (t - 0.5) * L, y = Math.sin(t * Math.PI) * 2.6; K.add('stone', new THREE.BoxGeometry(L / 12 + 0.12, 0.4, 3.2), x, y + 0.3, 0, 0, 0, Math.cos(t * Math.PI) * 0.5); if (i % 2 === 0) for (const s of [-1, 1]) K.box('white', 0.25, 0.8, 0.25, x, y + 0.8, s * 1.5); }
  K.build(g);
  const bx = -43, bz = 30; g.position.set(bx, 0.3, bz); g.rotation.y = -Math.atan2(46, -66) ; scene.add(g);
}

// ── โคมแดงทั้งเมือง (InstancedMesh เดียว) + แสงเรือง ────────────
let lanternMesh, glowPts;
function finalizeLanterns() {
  const geo = new THREE.SphereGeometry(0.34, 10, 8); geo.scale(1, 1.25, 1);
  lanternMesh = new THREE.InstancedMesh(geo, M.lanternR, LANTERNS.length);
  LANTERNS.forEach((l, i) => { l.g.updateMatrixWorld(true); const w = l.g.localToWorld(l.v.clone()); _o.position.copy(w); _o.rotation.set(0, 0, 0); _o.scale.setScalar(l.s); _o.updateMatrix(); lanternMesh.setMatrixAt(i, _o.matrix); GLOWS.push({ p: w, c: 0xff6a3a, s: 2.6 }); });
  lanternMesh.instanceMatrix.needsUpdate = true; lanternMesh.computeBoundingSphere(); scene.add(lanternMesh);
  // ตะเกียงหินตามทางเดิน
  const K = kit();
  for (const [a, b] of PATHS) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
    for (let d = 20; d < L - 10; d += 16) {
      const t = d / L, x = lerp(a[0], b[0], t) + nx * 2.4, z = lerp(a[1], b[1], t) + nz * 2.4;
      if (groundH(x, z) < -0.3 || riverDist(x, z) < 5) continue;
      const y = groundH(x, z);
      K.box('stone', 0.4, 1.2, 0.4, x, y + 0.6, z); K.box('paper', 0.6, 0.5, 0.6, x, y + 1.45, z); K.add('roofDark', new THREE.ConeGeometry(0.62, 0.4, 4), x, y + 1.9, z, Math.PI / 4);
      GLOWS.push({ p: new THREE.Vector3(x, y + 1.45, z), c: 0xffc070, s: 2.4 });
    }
  }
  K.build(scene);
  const day = GLOWS.filter((x) => x.day), nightOnly = GLOWS.filter((x) => !x.day);
  glowPts = glowSystem(nightOnly);
  glowSystem(day, { night: false });
}

// ════════════════════════════════════════════════════════════════
//  จอมยุทธ: วาฮิด (ผู้คุมหุบเขา) + ศิษย์ส่งงาน (job.run) — วิชาตัวเบา
// ════════════════════════════════════════════════════════════════
function makeFigure({ robe = 0xf3efe6, outer = 0x1f3a5f, hat = false, sword = true, scale = 1.25 } = {}) {
  const g = new THREE.Group(), K = kit();
  const rM = lam(robe), oM = lam(outer); M['r' + robe] = rM; M['o' + outer] = oM;
  K.add('r' + robe, new THREE.ConeGeometry(0.62, 1.55, 10, 1, true), 0, 0.78, 0);
  K.add('o' + outer, new THREE.CylinderGeometry(0.26, 0.4, 0.75, 8), 0, 1.55, 0);
  K.add('o' + outer, new THREE.BoxGeometry(0.62, 0.12, 0.42), 0, 1.25, 0);
  K.add('plaster', new THREE.SphereGeometry(0.22, 10, 8), 0, 2.08, 0);
  if (hat) K.add('thatch', new THREE.ConeGeometry(0.62, 0.3, 12), 0, 2.32, 0);
  else { K.add('black', new THREE.SphereGeometry(0.23, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 2.12, -0.02); K.add('black', new THREE.SphereGeometry(0.1, 6, 6), 0, 2.36, -0.05); }
  if (sword) { K.add('gold', new THREE.BoxGeometry(0.06, 1.3, 0.08), 0.18, 1.55, -0.3, 0, 0, 0.6); K.add('black', new THREE.BoxGeometry(0.24, 0.06, 0.1), 0.48, 2.05, -0.3, 0, 0, 0.6); }
  K.build(g); g.scale.setScalar(scale);
  return g;
}
// ริบบิ้นผ้าคาดเอวลู่ลม (อัปเดตเฉพาะตอนเคลื่อนที่)
function makeTrail(color = 0xc0281f, n = 22) {
  const pos = new Float32Array(n * 2 * 3), idx = [];
  for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  const al = new Float32Array(n * 2); for (let i = 0; i < n; i++) al[i * 2] = al[i * 2 + 1] = 1 - i / (n - 1);
  g.setAttribute('aA', new THREE.BufferAttribute(al, 1));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(color) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uC; varying float vA; void main(){ gl_FragColor = vec4(uC, vA * 0.85); }` }));
  m.frustumCulled = false; m.visible = false; scene.add(m);
  return { m, pts: Array.from({ length: n }, () => new THREE.Vector3()), n, init: false };
}
function stepTrail(tr, head) {
  if (!tr.init) { tr.pts.forEach((p) => p.copy(head)); tr.init = true; }
  for (let i = tr.n - 1; i > 0; i--) tr.pts[i].lerp(tr.pts[i - 1], 0.55);
  tr.pts[0].copy(head);
  const a = tr.m.geometry.attributes.position;
  for (let i = 0; i < tr.n; i++) { const p = tr.pts[i], w = 0.28 * (1 - i / tr.n); a.setXYZ(i * 2, p.x, p.y + w, p.z); a.setXYZ(i * 2 + 1, p.x, p.y - w, p.z); }
  a.needsUpdate = true;
}
const RINGS = [];
function shock(p, color = 0xfff1c9) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.position.copy(p).y += 0.15; scene.add(m); RINGS.push({ m, t: 0 });
}
// การกระโดดแบบวิชาตัวเบา: โค้งพาราโบลา + หมุนตัวกลางอากาศ
function leap(fig, to, { h = null, dur = null, onLand } = {}) {
  const from = fig.g.position.clone(), d = from.distanceTo(to);
  fig.leap = { from, to: to.clone(), t: 0, dur: dur ?? clamp(1.1 + d / 34, 1.2, 3.4), h: h ?? clamp(d * 0.32, 4, 26), onLand };
  fig.trail.init = false; fig.trail.m.visible = true;
}
function updateFigure(f, dt) {
  if (!f.leap) { if (f.trail.m.visible) { f.trail.m.visible = false; } return; }
  const L = f.leap; L.t += dt / L.dur;
  const t = Math.min(1, L.t), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const p = f.g.position.lerpVectors(L.from, L.to, e); p.y += Math.sin(Math.PI * t) * L.h;
  const dir = Math.atan2(L.to.x - L.from.x, L.to.z - L.from.z); f.g.rotation.set(Math.sin(Math.PI * t) * 0.5, dir, 0, 'YXZ');
  f.body.rotation.y = t > 0.3 && t < 0.7 ? (t - 0.3) / 0.4 * Math.PI * 2 : 0;
  stepTrail(f.trail, new THREE.Vector3(p.x, p.y + 1.9, p.z));
  if (t >= 1) { f.leap = null; f.g.rotation.set(0, dir, 0); shock(p); L.onLand?.(); }
}
function newFigure(opts, trailColor) { const g = new THREE.Group(), body = makeFigure(opts); g.add(body); scene.add(g); return { g, body, trail: makeTrail(trailColor), leap: null }; }
const master = newFigure({ robe: 0xf4f1ea, outer: 0x1d3a5f, scale: 1.45 }, 0xc0281f);
const MASTER_HOME = () => worldOf(hero, 0, 2.4, 12.6);
const couriers = [];  // ศิษย์ส่งงานไปสาขา
