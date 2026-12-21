
// รอฟอนต์พู่กันจีน/ไทยก่อนวาดป้าย (ไม่เกิน 3 วิ)
await Promise.race([Promise.all(['64px "Ma Shan Zheng"', '64px "Charmonman"', '600 48px "Noto Serif Thai"', '48px "Noto Serif Thai"'].map((f) => document.fonts.load(f, '江湖ยุทธ').catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]);

// ════════════════════════════════════════════════════════════════
//  ผังเมือง (แบบเมืองหลวงราชวงศ์ซ่ง — เปี้ยนจิง / Where Winds Meet)
//  ถนนหลวงสองสายตัดกันที่ลานหอเทียนจี ถนนรองแบ่งเป็นตาราง ซอยแบ่งย่าน
//  คลองขุดตัดฝั่งเหนือ กำแพงอิฐ + หอคอยมุม + 4 ประตูเมือง + คูเมืองล้อมรอบ
// ════════════════════════════════════════════════════════════════
const RING = 57.5;                                   // ถนนเลียบกำแพงด้านใน
const XP = [[4, 16.8], [19.2, 33.5], [38.5, 55.5]];  // ช่วงบล็อกฝั่ง x+ (ถนนหลวง / ซอย / ถนนรอง)
const XN = XP.map(([a, b]) => [-b, -a]);
const ZP = XP;                                       // ใต้ (z+)
const ZN = [[-16.8, -4], [-30, -19.2], [-55.5, -42]]; // เหนือ (z−) — เว้นช่วงคลองขุดที่ z = -36
const CELLS = {};
for (const [sx, XS] of [['+', XP], ['-', XN]]) for (const [sz, ZS] of [['+', ZP], ['-', ZN]]) {
  XS.forEach(([x0, x1], i) => ZS.forEach(([z0, z1], j) => {
    if (i === 0 && j === 0) return;   // ลานกลางเมืองรอบหอเทียนจี
    CELLS[sx + sz + i + j] = { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
  }));
}
const cellAt = (k, o = {}) => ({ x: CELLS[k].cx + (o.dx || 0), z: CELLS[k].cz + (o.dz || 0), ry: o.ry ?? 0, sc: o.sc });

// สำนักที่ผูกกับระบบจริง (วางเรียงตามผังเมือง ry = 0 หันหน้าใต้ +z)
const SITES = {
  hero: { x: 0, z: 0, ry: 0 },
  bank: cellAt('+-10'),
  radio: cellAt('+-20'),
  storage: cellAt('+-22', { sc: 0.78 }),
  studio: cellAt('++21', { sc: 0.94 }),
  home: cellAt('-+11', { sc: 0.78 }),
  school: cellAt('--10', { dx: -0.9, sc: 0.78 }),
  observ: cellAt('--20', { dz: -1.0, sc: 0.80 }),
  docker: cellAt('--12', { dz: 0.5 }),
  power: cellAt('--22', { dz: 1.5 }),
  castle: { x: 0, z: -WALL, ry: 0 },
  lighthouse: { x: -86, z: -88, ry: Math.atan2(86, 88) },
};
const NODE_SITES = ['+-11', '+-21', '+-12', '+-02', '++20'].map((k) => { const c = CELLS[k]; return [c.cx, c.cz, 0]; });
const BRANCH_CELLS = new Set(['+-11', '+-21', '+-12']);
const SPECIAL = {
  '+-10': 'bank', '+-20': 'radio', '+-22': 'storage', '++21': 'studio',
  '++22': 'market', '--01': 'inn', '-+01': 'teahouse', '-+11': 'home',
  '-+22': 'temple', '--10': 'school', '--20': 'observ', '--12': 'docker',
  '--22': 'power', '--21': 'garden', '+-02': 'martial',
};
LOTS.push({ x: -86, z: -88, r: 8, h: Math.max(CITY_Y + 6.5, rawH(-86, -88)) });
// ถนนดินนอกเมืองจากประตูทั้งสี่
PATHS.push([[0, 74], [0, 152]], [[74, 0], [152, 6]], [[-74, 0], [-152, -4]], [[0, -74], [-4, -130]]);
const FACE = (x, z) => Math.atan2(HOME_CAM.x - x, HOME_CAM.z - z);
const WORLD = new THREE.Group(); scene.add(WORLD);

// ── พื้นดิน: ในเมืองเป็นดินอัด นอกเมืองเป็นนาข้าวขั้นบันได ─────────
{
  const seg = Q === 0 ? 130 : 170, SZ = 330;
  const geo = new THREE.PlaneGeometry(SZ, SZ, seg, seg); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundH(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const n = geo.attributes.normal, col = new Float32Array(p.count * 3);
  const cG = new THREE.Color(0x83a76a), cG2 = new THREE.Color(0x5c8656), cR = new THREE.Color(0x888d83), cS = new THREE.Color(0xc5b793), cP = new THREE.Color(0xd0bf96), cM = new THREE.Color(0x5b7668);
  const cE = new THREE.Color(0xc3b592), cE2 = new THREE.Color(0xa99b78), c = new THREE.Color(), cf = new THREE.Color();
  const FIELDS = [0x92b45d, 0x7ca252, 0xacba64, 0xcab56a, 0x6f9852, 0x9dbe6e].map((h) => new THREE.Color(h));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), slope = 1 - n.getY(i), cd = cityD(x, z), r = Math.hypot(x, z);
    c.copy(cG).lerp(cG2, fbm(x * 0.08, z * 0.08));
    // นาข้าว/ไร่ผักเป็นแปลงสี่เหลี่ยมมีคันนา
    const fk = smooth(76, 80, cd) * (1 - smooth(112, 126, r)) * (1 - smooth(3, 7, y));
    if (fk > 0) {
      const fx = x / 11, fz = z / 8, k = Math.floor(hash2(Math.floor(fx), Math.floor(fz)) * FIELDS.length);
      cf.copy(FIELDS[k]); const bund = Math.min(fx - Math.floor(fx), fz - Math.floor(fz)) < 0.09 ? 1 : 0;
      cf.lerp(cR, bund * 0.35); c.lerp(cf, fk);
    }
    c.lerp(cM, smooth(10, 40, y) * 0.8);
    c.lerp(cR, smooth(0.18, 0.45, slope));
    c.lerp(cS, 1 - smooth(-0.6, 0.2, y));
    c.lerp(cP, (1 - smooth(1.4, 2.7, pathDist(x, z))) * (y > -0.5 ? 1 : 0) * smooth(70, 74, cd));
    if (cd < 74.5) c.copy(cE).lerp(cE2, fbm(x * 0.12, z * 0.12)).lerp(cS, 1 - smooth(-0.6, 0.3, y));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = QP.shadows;
  scene.add(ground);
}

// ── ผิวน้ำ (คูเมือง + คลองในเมือง + แม่น้ำ + ทะเลสาบ) ───────────
const waterU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSky: { value: new THREE.Color() }, uDeep: { value: new THREE.Color(0x2d646e) }, uLight: { value: new THREE.Vector3(0, 1, 0) }, uGlint: { value: new THREE.Color() } }]);
waterU.uT = TIME;
const water = new THREE.Mesh(new THREE.CircleGeometry(175, 64), new THREE.ShaderMaterial({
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

// น้ำตกหลังเขาเหนือ (ไหลลงคูเมือง)
{
  const wf = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 36), new THREE.ShaderMaterial({
    uniforms: { uT: TIME }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uT; varying vec2 vUv;
      void main(){
        float f = sin(vUv.x * 26.0) * 0.15 + sin((vUv.y * 12.0 + uT * 4.5) * 3.14) * 0.25 + 0.65;
        float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
        float foam = smoothstep(0.22, 0.0, vUv.y) * 0.5;
        gl_FragColor = vec4(mix(vec3(0.82, 0.92, 0.94), vec3(1.0), clamp(f * 0.5 + foam, 0.0, 1.0)), edge * (0.65 + foam));
      }`,
  }));
  wf.position.set(-33, 17, -135); wf.rotation.x = -0.14; scene.add(wf);
  const mist = emitter({ n: 22, c1: 0xffffff, c2: 0xdceef0, size: 18, rise: 6, spread: 8, life: 3.4, alpha: 0.35, drift: 2 });
  mist.position.set(-33, WATER_Y + 0.5, -132); scene.add(mist);
}

// ── ภูเขาหมึกซ้อนชั้น (วงแหวน 4 ชั้น) + ยอดเขาหินปูน + เมฆ/หมอก ──
const MOUNTAIN_LAYERS = [];
{
  const defs = [{ r: 205, h: 64, f: 9, k: 1.0 }, { r: 270, h: 102, f: 6, k: 0.72 }, { r: 355, h: 152, f: 4.5, k: 0.5 }, { r: 475, h: 215, f: 3.2, k: 0.32 }];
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
      vertexShader: `attribute float aK; varying float vK; void main(){ vK = aK; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uMist, uInk; uniform float uK; varying float vK;
        void main(){ float t = pow(vK, 1.4) * uK; gl_FragColor = vec4(mix(uMist, uInk, t), 1.0); }`,
    }));
    m.renderOrder = -5 + li; m.frustumCulled = false;
    scene.add(m); MOUNTAIN_LAYERS.push(u);
  });
}
{
  const K = kit(); M.karst = lam(0x6c8474);
  for (let i = 0; i < 16; i++) {
    const a = rnd() * Math.PI * 2, r = 122 + rnd() * 68, hh = 36 + rnd() * 58, rad = 8 + rnd() * 10;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x + 33) < 18 && z < -90) continue;
    let da = Math.abs(a - CAM_AZ); if (da > Math.PI) da = 2 * Math.PI - da; if (da < 1.2) continue;
    const g = new THREE.CylinderGeometry(rad * 0.25, rad, hh, 9, 6);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k), s = 1 + (vnoise(p.getX(k) * 0.3 + i, y * 0.15) - 0.5) * 0.55; p.setX(k, p.getX(k) * s); p.setZ(k, p.getZ(k) * s); }
    g.computeVertexNormals();
    K.add('karst', g, x, rawH(x, z) + hh / 2 - 6, z, rnd() * 3);
  }
  K.build(scene);
}
const cloudTex = canvasTex(256, 128, (g, w, h) => {
  for (let i = 0; i < 24; i++) {
    const x = 30 + rnd() * (w - 60), y = 50 + rnd() * 40, r = 18 + rnd() * 34;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.52)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
});
const clouds = new THREE.Group(); scene.add(clouds);
const CLOUD_MATS = [];
for (let i = 0; i < 14; i++) {
  const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.65 });
  const s = new THREE.Sprite(m); const a = rnd() * Math.PI * 2, r = 135 + rnd() * 145;
  s.position.set(Math.cos(a) * r, 18 + rnd() * 36, Math.sin(a) * r); const w = 90 + rnd() * 120; s.scale.set(w, w * 0.32, 1);
  clouds.add(s); CLOUD_MATS.push(m);
}
const mistTex = canvasTex(256, 256, (g, w, h) => {
  for (let i = 0; i < 54; i++) {
    const x = rnd() * w, y = rnd() * h, r = 20 + rnd() * 48;
    for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(255,255,255,.2)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}, { repeat: true });
const MISTS = [];
for (const [y, rep] of (Q === 0 ? [[3.2, 2]] : [[2.4, 2], [7.0, 3]])) {
  const t = mistTex.clone(); t.needsUpdate = true; t.repeat.set(rep, rep);
  const m = new THREE.Mesh(new THREE.CircleGeometry(130, 40), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.35, fog: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = 5; scene.add(m); MISTS.push(m);
}

// ════════════════════════════════════════════════════════════════
//  โครงสร้างผังเมือง: ถนนหินปู ลานกลางเมือง กำแพงเมือง หอคอยมุม ประตู สะพาน
// ════════════════════════════════════════════════════════════════
{
  const K = kit(), y0 = CITY_Y;
  const pave = (x, z, w, d, mk = 'pave', dy = 0.04) => K.add(mk, boxTiled(w, 0.08, d, mk === 'pave' ? 3.2 : 2.2), x, y0 + dy, z);

  // ลานหินกลางเมืองรอบหอเทียนจี (33.6 × 33.6) + กรอบหิน
  pave(0, 0, 33.8, 33.8, 'pave', 0.05);
  for (const s of [-1, 1]) {
    K.box('stoneD', 34.4, 0.16, 0.35, 0, y0 + 0.08, s * 17.0);
    K.box('stoneD', 0.35, 0.16, 34.4, s * 17.0, y0 + 0.08, 0);
  }
  // ถนนหลวงสายเหนือ-ใต้ (แบ่งช่วงข้ามคลองที่ z=-36)
  pave(0, 39.5, 7.6, 45.5);        // ใต้ลานถึงประตูใต้
  pave(0, -23.6, 7.6, 15.2);       // เหนือลานถึงคลอง
  pave(0, -51.4, 7.6, 21.6);       // เหนือคลองถึงประตูเหนือ
  // ถนนหลวงสายตะวันออก-ตะวันตก
  pave(39.5, 0, 45.5, 7.6);
  pave(-39.5, 0, 45.5, 7.6);
  // ถนนรองแนวตั้ง (x = ±36) และแนวนอน (z = +36, เลียบคลอง z = -30.9 / -41.1)
  for (const s of [-1, 1]) {
    pave(s * 36, 13.5, 4.6, 89.0, 'pave', 0.03);
    pave(s * 36, -50.2, 4.6, 18.6, 'pave', 0.03);
    pave(s * 30.5, 36, 53.0, 4.6, 'pave', 0.03);
  }
  pave(0, -30.8, 118, 2.2, 'pave', 0.03);
  pave(0, -41.2, 118, 2.2, 'pave', 0.03);
  // ถนนวงแหวนด้านในเลียบกำแพงเมือง (RING = 57.5)
  for (const s of [-1, 1]) {
    pave(0, s * RING, 118, 3.8, 'lane', 0.02);
    pave(s * RING, 14, 3.8, 86, 'lane', 0.02);
    pave(s * RING, -49.5, 3.8, 18.5, 'lane', 0.02);
  }
  // ซอยแยกย่าน (x = ±18, z = ±18)
  for (const s of [-1, 1]) {
    pave(s * 18, 37.5, 2.2, 40.5, 'lane', 0.02);
    pave(s * 18, -24.5, 2.2, 13.0, 'lane', 0.02);
    pave(s * 18, -48.5, 2.2, 15.0, 'lane', 0.02);
    pave(s * 37.5, 18, 40.5, 2.2, 'lane', 0.02);
    pave(s * 37.5, -18, 40.5, 2.2, 'lane', 0.02);
  }

  // เขื่อนหินเลียบคลองในเมือง (z = -31.8 และ -40.2) + ขอบคูเมืองด้านใน
  for (const z of [-31.8, -40.2]) {
    K.add('stoneD', boxTiled(120, 2.4, 0.7, 2), 0, y0 - 1.15, z);
    K.box('stone', 120, 0.22, 0.88, 0, y0 + 0.08, z);
  }
  for (const s of [-1, 1]) {
    K.add('stoneD', boxTiled(133, 2.2, 0.8, 2.5), 0, y0 - 1.05, s * 66.2);
    K.add('stoneD', boxTiled(0.8, 2.2, 133, 2.5), s * 66.2, y0 - 1.05, 0);
  }

  // ── กำแพงเมืองอิฐ 4 ด้าน + เชิงเทิน (女墙) + ช่องประตู + ช่องน้ำคลอง ──
  const wallSeg = (x, z, len, horiz) => {
    const w = horiz ? len : WALL_T, d = horiz ? WALL_T : len;
    K.add('cityWall', boxTiled(w, WALL_H, d, 3.2), x, y0 + WALL_H / 2, z);
    K.box('stoneD', w + 0.3, 0.28, d + 0.3, x, y0 + WALL_H + 0.1, z);
    // เชิงเทินด้านนอก
    const nC = Math.max(2, Math.floor(len / 2.2));
    for (let i = 0; i < nC; i++) {
      const o = -len / 2 + 1.1 + i * (len / nC);
      if (horiz) {
        const out = z > 0 ? 1 : -1;
        K.box('stoneD', 1.15, 0.85, 0.45, x + o, y0 + WALL_H + 0.6, z + out * (WALL_T / 2 - 0.25));
        K.box('stone', len / nC, 0.45, 0.3, x + o, y0 + WALL_H + 0.4, z - out * (WALL_T / 2 - 0.2));
      } else {
        const out = x > 0 ? 1 : -1;
        K.box('stoneD', 0.45, 0.85, 1.15, x + out * (WALL_T / 2 - 0.25), y0 + WALL_H + 0.6, z + o);
        K.box('stone', 0.3, 0.45, len / nC, x - out * (WALL_T / 2 - 0.2), y0 + WALL_H + 0.4, z + o);
      }
    }
  };
  // ทิศเหนือ (เว้นช่องให้ป้อมประตู Valoria ตรงกลาง x = -15.5..15.5)
  wallSeg(-38.75, -WALL, 46.5, true);
  wallSeg(38.75, -WALL, 46.5, true);
  // ทิศใต้ (เว้นช่องประตูใต้ x = -6..6)
  wallSeg(-34, WALL, 56, true);
  wallSeg(34, WALL, 56, true);
  // ทิศตะวันออก/ตก (เว้นช่องประตูกลาง z = -5..5 และช่องคลอง z = -40..-32)
  for (const sx of [-1, 1]) {
    wallSeg(sx * WALL, 33.5, 57, false);       // z = +5..+62
    wallSeg(sx * WALL, -18.5, 27, false);      // z = -32..-5
    wallSeg(sx * WALL, -51, 22, false);        // z = -62..-40
    // ซุ้มประตูน้ำข้ามคลอง (Water Gate)
    K.add('cityWall', boxTiled(WALL_T, 3.2, 9.2, 3), sx * WALL, y0 + WALL_H - 1.6, CANAL_Z);
    K.box('stoneD', WALL_T + 0.3, 0.28, 9.2, sx * WALL, y0 + WALL_H + 0.1, CANAL_Z);
    for (let k = -3; k <= 3; k += 1.2) K.cyl('black', 0.08, 0.08, 4.0, sx * WALL, y0 + 1.1, CANAL_Z + k, 5);
  }

  // ── หอคอยมุมกำแพง 4 มุม (角楼) ────────────────────────────────
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cx = sx * WALL, cz = sz * WALL;
    K.add('cityWall', boxTiled(7.6, WALL_H + 0.6, 7.6, 3.0), cx, y0 + (WALL_H + 0.6) / 2, cz);
    K.box('stoneD', 8.0, 0.3, 8.0, cx, y0 + WALL_H + 0.7, cz);
    const y1 = y0 + WALL_H + 0.85;
    K.add('wall', wallGeo(4.8, 2.6, 4.8), cx, y1 + 1.3, cz);
    for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('red', 0.18, 0.2, 2.6, cx + a * 2.55, y1 + 1.3, cz + b * 2.55, 6);
    K.box('red', 5.3, 0.3, 5.3, cx, y1 + 2.6, cz);
    K.add('roofDark', roofGeo(7.6, 7.6, 1.4, 0.85, 0, 8, 4), cx, y1 + 2.75, cz);
    const y2 = y1 + 3.6;
    K.add('wall', wallGeo(3.2, 2.0, 3.2), cx, y2 + 1.0, cz);
    K.add('roofDark', roofGeo(5.8, 5.8, 1.6, 1.0, 0, 8, 4), cx, y2 + 2.05, cz);
    K.cyl('gold', 0.12, 0.2, 1.4, cx, y2 + 4.2, cz, 6);
    lanternAt(WORLD, cx + sx * 3.3, y1 + 2.9, cz + sz * 3.3, 1.1);
  }

  // ── ประตูเมือง 3 ด้าน (ใต้ 东 西 — ส่วนเหนือคือป้อม Valoria) ──────
  function cityGate(x, z, ry, label, big = false) {
    const g = new THREE.Group(), KG = kit();
    const W = big ? 18 : 14, D = 5.4, H = WALL_H;
    KG.add('cityWall', boxTiled(W, H, D, 3.2), 0, H / 2, 0);
    KG.box('stoneD', W + 0.4, 0.3, D + 0.4, 0, H + 0.1, 0);
    // ช่องประตูโค้ง
    const aw = big ? 4.4 : 3.6;
    KG.box('black', aw, 3.9, D + 0.2, 0, 1.95, 0);
    KG.add('black', new THREE.CylinderGeometry(aw / 2, aw / 2, D + 0.2, 12, 1, false, Math.PI / 2, Math.PI), 0, 3.9, 0, 0, Math.PI / 2);
    for (let i = -Math.floor(W / 2) + 1; i <= Math.floor(W / 2) - 1; i += 2) KG.box('stoneD', 1.1, 0.85, 0.45, i, H + 0.6, D / 2 - 0.25);
    // หอประตูบนกำแพง
    const tw = big ? 11.4 : 8.8, td = 4.0;
    hall(KG, g, { w: tw, d: td, h: big ? 3.2 : 2.7, y: H + 0.2, base: 0.3, steps: false, roof: big ? 'roofJade' : 'roofDark', curl: 1.35, roofH: big ? 2.4 : 1.9 });
    KG.build(g);
    const pl = plaque(label, { w: big ? 3.2 : 2.4, h: 0.95 }); pl.position.set(0, H - 0.65, D / 2 + 0.16); g.add(pl);
    if (big) {
      for (const s of [-1, 1]) {
        const b = banner('江湖', { len: 2.2, hgt: 0.9 }); b.rotation.z = -Math.PI / 2; b.position.set(s * 6.2, H + 0.1, D / 2 + 0.2); g.add(b);
      }
    }
    g.position.set(x, y0, z); g.rotation.y = ry; scene.add(g); g.updateMatrixWorld(true);
    for (const s of [-1, 1]) lanternAt(g, s * (aw / 2 + 0.8), 4.1, D / 2 + 0.35, 1.1);
  }
  cityGate(0, WALL, 0, '南门', true);
  cityGate(WALL, 0, Math.PI / 2, '东门', false);
  cityGate(-WALL, 0, -Math.PI / 2, '西门', false);

  // ── สะพานหินโค้งแบบชิงหมิงซ่างเหอถู (3 สะพานคลอง + 4 สะพานคูเมือง) ─
  function stoneBridge(x, z, ry, len, wid, arch = 1.65) {
    const g = new THREE.Group(), KB = kit(), N = 12;
    for (let i = 0; i <= N; i++) {
      const t = i / N, zz = (t - 0.5) * len, yy = Math.sin(t * Math.PI) * arch;
      const slope = Math.cos(t * Math.PI) * (arch * Math.PI / len);
      KB.add('stone', new THREE.BoxGeometry(wid, 0.38, len / N + 0.18), 0, yy + 0.12, zz, 0, -Math.atan(slope), 0);
      if (i % 2 === 0) {
        for (const s of [-1, 1]) {
          KB.box('white', 0.24, 0.85, 0.24, s * (wid / 2 - 0.18), yy + 0.62, zz);
          if (i === 0 || i === N) lanternAt(g, s * (wid / 2 - 0.18), yy + 1.25, zz, 0.85);
        }
      }
      if (i < N) {
        const t2 = (i + 0.5) / N, z2 = (t2 - 0.5) * len, y2 = Math.sin(t2 * Math.PI) * arch;
        for (const s of [-1, 1]) KB.box('white', 0.14, 0.28, len / N + 0.1, s * (wid / 2 - 0.18), y2 + 0.72, z2);
      }
    }
    // ตอม่อสะพาน 2 ข้าง
    for (const s of [-1, 1]) KB.box('stoneD', wid + 0.3, 2.2, 1.4, 0, -0.8, s * (len / 2 - 0.4));
    KB.build(g);
    g.position.set(x, y0, z); g.rotation.y = ry; scene.add(g); g.updateMatrixWorld(true);
  }
  // 3 สะพานข้ามคลองในเมือง
  stoneBridge(0, CANAL_Z, 0, 10.6, 6.4, 1.75);
  stoneBridge(-36, CANAL_Z, 0, 10.4, 4.4, 1.45);
  stoneBridge(36, CANAL_Z, 0, 10.4, 4.4, 1.45);
  // 4 สะพานข้ามคูเมืองหน้าประตูทั้ง 4 ด้าน
  stoneBridge(0, MOAT, 0, 11.4, 6.2, 1.5);
  stoneBridge(0, -MOAT, 0, 11.4, 5.4, 1.4);
  stoneBridge(MOAT, 0, Math.PI / 2, 11.4, 5.4, 1.4);
  stoneBridge(-MOAT, 0, Math.PI / 2, 11.4, 5.4, 1.4);

  // ── ซุ้มประตูป่ายฟาง (牌坊) ต้อนรับหน้าประตูใต้ + ซุ้มถนนหลวง 4 ทิศ ──
  function paifang(x, z, ry, text, sc = 1) {
    const g = new THREE.Group(), KP = kit();
    for (const px of [-4.6, -1.7, 1.7, 4.6]) {
      const ph = Math.abs(px) > 3 ? 4.8 : 6.2;
      KP.cyl('red', 0.26, 0.3, ph, px, ph / 2, 0, 8);
      KP.box('stone', 0.9, 0.8, 0.9, px, 0.4, 0);
    }
    KP.box('red', 4.0, 0.46, 0.5, 0, 5.5, 0); KP.add('roofDark', roofGeo(5.2, 1.7, 0.85, 0.8, 2.4, 8, 4), 0, 6.2, 0);
    for (const s of [-1, 1]) {
      KP.box('red', 3.4, 0.4, 0.46, s * 3.15, 4.3, 0);
      KP.add('roofDark', roofGeo(4.1, 1.5, 0.65, 0.6, 1.8, 6, 3), s * 3.15, 4.95, 0);
    }
    KP.build(g);
    if (text) {
      const pl = plaque(text, { w: 3.1, h: 0.78, font: text.length > 4 ? 'Charmonman' : 'Ma Shan Zheng' });
      pl.position.set(0, 4.85, 0.28); g.add(pl);
    }
    g.position.set(x, y0, z); g.rotation.y = ry; g.scale.setScalar(sc); scene.add(g); g.updateMatrixWorld(true);
    for (const s of [-1, 1]) lanternAt(g, s * 1.7, 4.4, 0.45, 0.9);
  }
  paifang(0, 79.5, 0, 'ยุทธภพโฮมแล็บ', 1.05);
  paifang(0, 17.5, 0, '天机坊', 0.75);
  paifang(0, -17.5, 0, '玄武街', 0.75);
  paifang(17.5, 0, Math.PI / 2, '青龙街', 0.75);
  paifang(-17.5, 0, Math.PI / 2, '白虎街', 0.75);

  // เสาโคมแดงเรียงตามถนนหลวง 4 สาย (เส้นไฟเมืองยามค่ำคืน)
  const addStreetLamp = (x, z) => {
    K.cyl('woodD', 0.08, 0.11, 3.6, x, y0 + 1.8, z, 6);
    K.box('stone', 0.42, 0.42, 0.42, x, y0 + 0.21, z);
    K.box('woodD', 0.7, 0.08, 0.08, x + 0.28, y0 + 3.5, z);
    lanternAt(WORLD, x + 0.55, y0 + 3.1, z, 0.85);
  };
  for (const d of [23, 35, 47, 55]) {
    for (const s of [-1, 1]) {
      addStreetLamp(s * 4.35, d);
      addStreetLamp(d, s * 4.35);
      addStreetLamp(-d, s * 4.35);
    }
  }
  for (const d of [-23, -46, -54]) for (const s of [-1, 1]) addStreetLamp(s * 4.35, d);

  K.build(scene);
}

// ════════════════════════════════════════════════════════════════
//  ย่านบ้านชาวบ้านเล็กๆ แน่นชิดเป็นระเบียบ + ร้านค้าริมถนน + รถเข็น + สิ่งแวดล้อม
//  รวม geometry ด้วย kit(true) — บ้าน 300+ หลัง ใช้แค่ ~14 draw calls!
// ════════════════════════════════════════════════════════════════
const ROOFTOPS = [];       // พิกัดหลังคาจริงทุกหลังสำหรับจอมยุทธปีนป่ายและไล่ล่า { x, z, y, w, d, kind }
const STREET_CARTS = [];   // รถเข็น/แผงขายของข้างทาง เปิด-ปิดตามช่วงเวลาและเทศกาล
const FEST_GROUPS = [];    // กลุ่มของประดับพิเศษช่วงงานเทศกาล (สายโคมไฟ/ธงเฉลิมฉลอง)
{
  const K = kit(true), y0 = CITY_Y;
  const AWNINGS = ['clothR', 'clothB', 'clothY', 'clothW', 'clothG', 'clothO', 'clothP'];
  const ROOFS = ['roofDark', 'roofBrown', 'roofSlate', 'roofClay'];

  // บ้านชาวบ้าน/ร้านค้าขนาดเล็ก (ชิดกันแน่นแบบเปี้ยนจิง มีปล่องไฟ ป้ายร้าน และบันทึกพิกัดหลังคา)
  function smallHouse(x, z, w, d, h, ry = 0, { twoStory = false, shop = false, awning = null, roof = null, ridge = true, sign = false } = {}) {
    K.lit = 0.05 + rnd() * 0.86;
    const mk = shop ? 'shopf' : 'hwall';
    const rmk = roof || ROOFS[Math.floor(rnd() * ROOFS.length)];
    K.add('stoneD', new THREE.BoxGeometry(w + 0.22, 0.24, d + 0.22), x, y0 + 0.12, z, ry);
    K.add(mk, new THREE.BoxGeometry(w, h, d), x, y0 + 0.24 + h / 2, z, ry);
    const sx = Math.sin(ry), cz = Math.cos(ry);
    if (awning) {
      const aw = w * 0.88, ad = 1.05;
      const ax = x + sx * (d / 2 + ad * 0.42), az = z + cz * (d / 2 + ad * 0.42);
      K.add(awning, new THREE.BoxGeometry(aw, 0.08, ad), ax, y0 + h * 0.78, az, ry, 0.32, 0);
      for (const s of [-1, 1]) {
        const px = x + sx * (d / 2 + ad * 0.78) + cz * (s * aw * 0.45);
        const pz = z + cz * (d / 2 + ad * 0.78) - sx * (s * aw * 0.45);
        K.cyl('woodD', 0.038, 0.038, h * 0.72, px, y0 + h * 0.36, pz, 4);
      }
    }
    // ป้ายผ้าร้านค้ายื่นออกริมถนน (招牌)
    if (sign && shop) {
      const flx = x + sx * (d / 2 + 0.72) + cz * (w * 0.34);
      const flz = z + cz * (d / 2 + 0.72) - sx * (w * 0.34);
      K.add('woodD', new THREE.BoxGeometry(0.06, 0.06, 0.95), flx, y0 + h + 0.2, flz, ry);
      K.add(AWNINGS[Math.floor(rnd() * AWNINGS.length)], new THREE.BoxGeometry(0.05, 1.05, 0.46), flx + sx * 0.26, y0 + h - 0.35, flz + cz * 0.26, ry);
    }
    const rh1 = clamp(Math.min(w, d) * 0.34, 0.70, 1.32);
    const rw = w + 0.76, rd = d + 0.76;
    let topY;
    if (twoStory) {
      K.add(rmk, roofGeo(rw, rd, 0.52, 0.16, Math.max(0, rw - rd) * 0.8, 6, 2), x, y0 + 0.24 + h, z, ry);
      const w2 = w * 0.86, d2 = d * 0.84, h2 = h * 0.82, y2 = y0 + 0.24 + h + 0.35;
      K.add('hwall', new THREE.BoxGeometry(w2, h2, d2), x, y2 + h2 / 2, z, ry);
      const rw2 = w2 + 0.85, rd2 = d2 + 0.85, rh2 = clamp(Math.min(w2, d2) * 0.38, 0.78, 1.35);
      K.add(rmk, roofGeo(rw2, rd2, rh2, 0.32, Math.max(0, rw2 - rd2) * 0.85, 6, 3), x, y2 + h2, z, ry);
      topY = y2 + h2 + rh2;
      if (ridge && rw2 > rd2 + 0.25) K.add('black', new THREE.BoxGeometry(rw2 - rd2 + 0.25, 0.17, 0.17), x, topY + 0.05, z, ry);
    } else {
      K.add(rmk, roofGeo(rw, rd, rh1, 0.26, Math.max(0, rw - rd) * 0.85, 6, 3), x, y0 + 0.24 + h, z, ry);
      topY = y0 + 0.24 + h + rh1;
      if (ridge && rw > rd + 0.25) K.add('black', new THREE.BoxGeometry(rw - rd + 0.25, 0.15, 0.15), x, topY + 0.04, z, ry);
    }
    // ปล่องไฟบ้านชาวบ้านบางหลัง
    if (rnd() < 0.26) K.box('stoneD', 0.36, 0.75, 0.36, x + cz * (w * 0.26), topY + 0.1, z - sx * (w * 0.26));
    // บันทึกหลังคาให้จอมยุทธปีนป่ายและกระโดดข้ามได้ตรงเป๊ะ
    if (Math.abs(x) < WALL - 2 && Math.abs(z) < WALL - 2) {
      ROOFTOPS.push({ x, z, y: topY + 0.08, w, d, kind: twoStory ? 'high' : 'house' });
    }
  }
  // กำแพงรั้วบ้านชาวบ้าน
  function yardWall(x, z, len, horiz, h = 1.35) {
    const w = horiz ? len : 0.28, d = horiz ? 0.28 : len;
    K.box('plaster', w, h, d, x, y0 + h / 2, z);
    K.box('roofDark', w + 0.18, 0.16, d + 0.18, x, y0 + h + 0.06, z);
  }
  // สิงโตหินหน้าประตู (石狮子)
  function stoneLion(x, z, ry = 0, sc = 1) {
    K.add('stoneD', new THREE.BoxGeometry(0.85 * sc, 0.65 * sc, 1.05 * sc), x, y0 + 0.32 * sc, z, ry);
    K.add('stone', new THREE.BoxGeometry(0.55 * sc, 0.68 * sc, 0.72 * sc), x, y0 + 0.92 * sc, z, ry);
    K.add('stone', new THREE.SphereGeometry(0.28 * sc, 7, 6), x + Math.sin(ry) * 0.22 * sc, y0 + 1.32 * sc, z + Math.cos(ry) * 0.22 * sc);
  }
  // ป้ายประกาศราชการ / หมายจับจอมยุทธ (官府告示栏)
  function noticeBoard(x, z, ry = 0) {
    const sx = Math.sin(ry), cz = Math.cos(ry);
    for (const s of [-1, 1]) K.cyl('woodD', 0.07, 0.08, 2.2, x + cz * s * 1.05, y0 + 1.1, z - sx * s * 1.05, 5);
    K.add('wood', new THREE.BoxGeometry(2.1, 1.15, 0.12), x, y0 + 1.45, z, ry);
    // ใบประกาศหมายจับกระดาษเหลือง
    for (const o of [-0.62, 0, 0.62]) K.add('paper', new THREE.BoxGeometry(0.46, 0.66, 0.15), x + cz * o, y0 + 1.46, z - sx * o, ry);
    K.add('roofDark', roofGeo(2.6, 0.9, 0.42, 0.22, 1.6, 6, 2), x, y0 + 2.15, z, ry);
    lanternAt(WORLD, x + sx * 0.45, y0 + 2.05, z + cz * 0.45, 0.6);
  }
  // ป้อมยาม & ราวหอกองครักษ์ป้อมวาฮิด (瓦希德卫哨)
  function guardPost(x, z, ry = 0) {
    K.add('stone', new THREE.BoxGeometry(1.9, 0.22, 1.9), x, y0 + 0.11, z, ry);
    for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('red', 0.07, 0.08, 2.5, x + a * 0.72, y0 + 1.35, z + b * 0.72, 5);
    K.add('roofDark', roofGeo(2.3, 2.3, 0.65, 0.35, 0, 6, 3), x, y0 + 2.55, z, ry);
    K.add('bronze', new THREE.CylinderGeometry(0.28, 0.18, 0.45, 8), x + Math.sin(ry) * 1.25, y0 + 0.85, z + Math.cos(ry) * 1.25);
    K.add('ember', new THREE.SphereGeometry(0.18, 6, 5), x + Math.sin(ry) * 1.25, y0 + 1.12, z + Math.cos(ry) * 1.25);
    lanternAt(WORLD, x, y0 + 2.35, z, 0.72);
  }

  // เพิ่มสันกำแพงเมือง + หอประตูเป็นพิกัดให้จอมยุทธวิ่ง/กระโดดเลียบกำแพงได้ด้วย
  for (let p = -54; p <= 54; p += 10) {
    if (Math.abs(p) > 8) {
      ROOFTOPS.push({ x: p, z: WALL, y: y0 + WALL_H + 0.25, w: 8, d: 3, kind: 'wall' });
      ROOFTOPS.push({ x: p, z: -WALL, y: y0 + WALL_H + 0.25, w: 8, d: 3, kind: 'wall' });
    }
    if (Math.abs(p) > 7 && Math.abs(p - CANAL_Z) > 6) {
      ROOFTOPS.push({ x: WALL, z: p, y: y0 + WALL_H + 0.25, w: 3, d: 8, kind: 'wall' });
      ROOFTOPS.push({ x: -WALL, z: p, y: y0 + WALL_H + 0.25, w: 3, d: 8, kind: 'wall' });
    }
  }

  // ── 1. เติมบ้านชาวบ้าน + ร้านค้าแน่นชิดลงทุกบล็อกที่ไม่ได้เป็นสำนักพิเศษ ──
  for (const [key, C] of Object.entries(CELLS)) {
    if (SPECIAL[key]) continue;
    // บล็อกสำนักสาขา (Agent Hub): ทำรั้วลานไว้สวยงามเป็นระเบียบ
    if (BRANCH_CELLS.has(key)) {
      const pw = C.w - 1.0, pd = C.d - 1.0;
      K.add('pave', boxTiled(pw, 0.06, pd, 3), C.cx, y0 + 0.03, C.cz);
      yardWall(C.cx, C.z0 + 0.5, pw, true, 1.5);
      yardWall(C.cx - pw / 2, C.cz, pd, false, 1.5);
      yardWall(C.cx + pw / 2, C.cz, pd, false, 1.5);
      yardWall(C.cx - pw * 0.34, C.z1 - 0.5, pw * 0.32, true, 1.5);
      yardWall(C.cx + pw * 0.34, C.z1 - 0.5, pw * 0.32, true, 1.5);
      continue;
    }

    const nearNS = Math.abs(C.x0) < 5 || Math.abs(C.x1) < 5;
    const nearEW = Math.abs(C.z0) < 5 || Math.abs(C.z1) < 5;
    const pad = 0.32;
    let ix0 = C.x0 + pad, ix1 = C.x1 - pad, iz0 = C.z0 + pad, iz1 = C.z1 - pad;

    // ร้านค้า 2 ชั้นเรียงชิดตลอดริมถนนหลวง N-S (x = ±4)
    if (nearNS) {
      const onPos = C.x0 > 0;
      const sx = onPos ? C.x0 + 1.65 : C.x1 - 1.65;
      const ry = onPos ? -Math.PI / 2 : Math.PI / 2;
      const count = Math.max(3, Math.floor((iz1 - iz0) / 2.55));
      const step = (iz1 - iz0) / count;
      for (let i = 0; i < count; i++) {
        const sz = iz0 + step * (i + 0.5);
        smallHouse(sx, sz, step - 0.14, 2.75, 2.25 + (rnd() - 0.5) * 0.3, ry, {
          twoStory: rnd() < 0.78, shop: true, sign: i % 2 === 0,
          awning: AWNINGS[Math.floor(rnd() * AWNINGS.length)],
        });
        if (i % 2 === 0) lanternAt(WORLD, sx + (onPos ? -1.55 : 1.55), y0 + 2.45, sz, 0.72);
      }
      if (onPos) ix0 += 3.25; else ix1 -= 3.25;
    }
    // ร้านค้า 2 ชั้นเรียงชิดตลอดริมถนนหลวง E-W (z = ±4)
    if (nearEW) {
      const onPos = C.z0 > 0;
      const sz = onPos ? C.z0 + 1.65 : C.z1 - 1.65;
      const ry = onPos ? Math.PI : 0;
      const count = Math.max(3, Math.floor((ix1 - ix0) / 2.55));
      const step = (ix1 - ix0) / count;
      for (let i = 0; i < count; i++) {
        const sx = ix0 + step * (i + 0.5);
        smallHouse(sx, sz, step - 0.14, 2.75, 2.25 + (rnd() - 0.5) * 0.3, ry, {
          twoStory: rnd() < 0.76, shop: true, sign: i % 2 === 1,
          awning: AWNINGS[Math.floor(rnd() * AWNINGS.length)],
        });
        if (i % 2 === 0) lanternAt(WORLD, sx, y0 + 2.45, sz + (onPos ? -1.55 : 1.55), 0.72);
      }
      if (onPos) iz0 += 3.25; else iz1 -= 3.25;
    }

    // บ้านชาวบ้านหลังเล็กๆ แน่นชิดเป็นแถวตรอกซอยแบบเมืองโบราณ (胡同 / 里坊)
    const rw = ix1 - ix0, rd = iz1 - iz0;
    if (rw < 2.8 || rd < 2.8) continue;
    const cols = Math.max(2, Math.round(rw / 2.85));
    const rows = Math.max(2, Math.round(rd / 2.70));
    const cw = rw / cols, cd = rd / rows;
    yardWall((ix0 + ix1) / 2, iz0 - 0.12, rw, true, 1.05);
    yardWall((ix0 + ix1) / 2, iz1 + 0.12, rw, true, 1.05);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = ix0 + cw * (c + 0.5), cz = iz0 + cd * (r + 0.5);
        // เว้นบ่อน้ำกลางลานแค่บางบล็อกใหญ่
        if (cols >= 4 && rows >= 4 && r === Math.floor(rows / 2) && c === Math.floor(cols / 2) && rnd() < 0.48) {
          K.cyl('well', 0.58, 0.66, 0.72, cx, y0 + 0.36, cz, 8);
          K.cyl('water2', 0.44, 0.44, 0.1, cx, y0 + 0.65, cz, 8);
          continue;
        }
        const horiz = (r % 2 === 0) || (cols > rows);
        const hw = clamp((horiz ? cw : cd) * (0.85 + rnd() * 0.11), 2.15, 3.6);
        const hd = clamp((horiz ? cd : cw) * (0.76 + rnd() * 0.14), 1.85, 2.75);
        const hh = 1.65 + rnd() * 0.72;
        const ry = horiz ? (r % 2 === 0 ? 0 : Math.PI) : (c % 2 === 0 ? Math.PI / 2 : -Math.PI / 2);
        const edge = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
        const isShop = edge && rnd() < 0.35;
        smallHouse(cx + (rnd() - 0.5) * 0.18, cz + (rnd() - 0.5) * 0.18, hw, hd, hh, ry, {
          twoStory: rnd() < (edge ? 0.38 : 0.22), shop: isShop, sign: isShop && rnd() < 0.4,
          awning: isShop ? AWNINGS[Math.floor(rnd() * AWNINGS.length)] : null,
        });
      }
    }
  }

  // ── 1b. สิ่งแวดล้อมเสริมให้เมืองสมบูรณ์แบบ (สิงโตหิน, ป้อมยามวาฮิด, หมายจับ, ลัง/ไหเหล้า, ท่าไม้ริมคลอง) ─
  // สิงโตหินหน้าหอเทียนจี (ป้อมวาฮิด) + ประตูใต้ + โรงตั๋วเงิน
  for (const s of [-1, 1]) {
    stoneLion(s * 3.6, 16.5, 0, 1.15);
    stoneLion(s * 3.8, WALL + 3.4, 0, 1.0);
    guardPost(s * 11.8, 16.0, 0);              // ป้อมยามองครักษ์หน้าหอเทียนจี
    guardPost(s * 6.5, WALL - 3.6, Math.PI);  // ป้อมยามประตูใต้ด้านใน
    guardPost(s * 7.8, -WALL + 4.0, 0);       // ป้อมยามประตูเหนือ (Valoria)
  }
  guardPost(WALL - 3.6, 5.4, -Math.PI / 2);
  guardPost(-WALL + 3.6, -5.4, Math.PI / 2);
  // ป้ายประกาศหมายจับจอมยุทธ (หน้าประตูใต้, ขอบตลาด, ริมลานกลาง)
  noticeBoard(5.8, 53.5, -Math.PI / 2);
  noticeBoard(38.0, 41.2, 0);
  noticeBoard(-5.6, 20.5, Math.PI / 2);
  // ท่าไม้เล็กๆ เรียงริมคลอง + ลังไม้/ไหเหล้า/กระสอบข้าว
  for (const x of [-22, -8, 16, 28, 46]) {
    K.box('wood', 2.8, 0.18, 2.2, x, y0 - 0.4, -32.9);
    for (const s of [-1, 1]) K.cyl('woodD', 0.08, 0.08, 1.8, x + s * 1.1, y0 - 1.1, -33.7, 5);
    K.box('wood', 0.72, 0.62, 0.72, x - 0.6, y0 + 0.35, -31.1);
    K.cyl('roofClay', 0.26, 0.32, 0.62, x + 0.55, y0 + 0.34, -31.0, 7);
    K.cyl('roofClay', 0.24, 0.28, 0.55, x + 1.05, y0 + 0.30, -31.1, 7);
  }
  // ไหเหล้าหน้าโรงเตี๊ยม + ถังไม้หน้าโรงงิ้ว + กระสอบข้าวนอกยุ้งฉาง
  const innC = CELLS['--01'], mktC = CELLS['++22'];
  for (let i = 0; i < 4; i++) K.cyl('roofClay', 0.26, 0.34, 0.68, innC.x1 - 0.8, y0 + 0.35, innC.cz - 2.5 + i * 0.9, 7);
  for (let i = 0; i < 5; i++) K.box('thatch', 0.9, 0.45, 0.6, mktC.x0 + 1.4 + i * 1.1, y0 + 0.25, mktC.z0 + 1.2, (i % 2) * 0.2);

  // ── 1c. รถเข็นขายของและแผงลอยข้างทาง (เปิด-ปิดตามช่วงเวลาจริง & เทศกาล) ─
  function buildCart({ x, z, ry = 0, slot = 'day', color = 'clothR', steam = false, lantern = false, kind = 'cart' }) {
    const cg = new THREE.Group(), KC = kit();
    if (kind === 'cart') {
      // ตัวรถเข็นไม้ 2 ล้อ + ด้ามเข็น + ร่ม/หลังคาผ้า + สินค้า
      KC.box('wood', 1.55, 0.58, 0.95, 0, 0.62, 0);
      KC.box('woodD', 1.65, 0.10, 1.05, 0, 0.92, 0);
      for (const s of [-1, 1]) {
        KC.add('woodD', new THREE.CylinderGeometry(0.36, 0.36, 0.1, 10), s * 0.32, 0.36, 0.54, 0, Math.PI / 2);
        KC.add('woodD', new THREE.CylinderGeometry(0.36, 0.36, 0.1, 10), s * 0.32, 0.36, -0.54, 0, Math.PI / 2);
        KC.box('woodD', 0.72, 0.07, 0.07, -1.05, 0.68, s * 0.34);
      }
      KC.cyl('woodD', 0.045, 0.05, 2.05, 0.15, 1.45, 0, 5);
      KC.add(color, new THREE.ConeGeometry(1.18, 0.42, 8), 0.15, 2.45, 0);
      // หม้อนึ่ง/ลังผัก/ขวดโหลบนรถเข็น
      if (steam) {
        KC.cyl('thatch', 0.28, 0.28, 0.36, -0.25, 1.12, 0, 8);
        KC.cyl('stoneD', 0.30, 0.26, 0.28, 0.32, 1.08, 0, 8);
      } else {
        for (let k = -1; k <= 1; k++) KC.add(k === 0 ? 'veg' : 'clothY', new THREE.SphereGeometry(0.22, 6, 5), k * 0.42, 1.08, 0);
      }
    } else {
      // แผงลอยโต๊ะไม้ + กันสาดผ้า + โคม (ร้านก๋วยเตี๋ยว/โคมไฟกลางคืน)
      KC.box('wood', 1.9, 0.74, 0.9, 0, 0.37, 0);
      for (const a of [-1, 1]) for (const b of [-1, 1]) KC.cyl('woodD', 0.04, 0.04, 2.0, a * 0.88, 1.0, b * 0.4, 4);
      KC.add(color, new THREE.BoxGeometry(2.15, 0.09, 1.35), 0, 2.02, 0, 0, 0.12, 0);
      for (let k = -1; k <= 1; k++) KC.cyl(k === 0 ? 'plaster' : 'roofClay', 0.2, 0.16, 0.24, k * 0.52, 0.86, 0, 7);
    }
    KC.build(cg);
    let sm = null, lMesh = null;
    if (steam) {
      sm = emitter({ n: 8, c1: 0xffffff, c2: 0xe6e2d8, size: 3.4, rise: 2.2, spread: 0.4, life: 2.1, alpha: 0.38, drift: 0.8 });
      sm.position.set(-0.2, 1.35, 0); cg.add(sm);
    }
    if (lantern) {
      lMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 7, 5), M.lanternR);
      lMesh.scale.set(1, 1.25, 1); lMesh.position.set(0.75, 1.82, 0.45); cg.add(lMesh);
    }
    cg.position.set(x, y0 + 0.06, z); cg.rotation.y = ry;
    scene.add(cg);
    const vx = x - Math.sin(ry) * 0.95, vz = z - Math.cos(ry) * 0.95;
    const bx = x + Math.sin(ry) * 1.35, bz = z + Math.cos(ry) * 1.35;
    STREET_CARTS.push({ g: cg, slot, x, z, vx, vz, bx, bz, ry, steam: sm, isOpen: true });
  }
  const CART_DEFS = [
    // รถเข็นเช้า (ซาลาเปา โจ๊ก ผักสด)
    { x: 3.1, z: 24.5, ry: -Math.PI / 2, slot: 'morning', color: 'clothW', steam: true, kind: 'cart' },
    { x: -3.1, z: 31.0, ry: Math.PI / 2, slot: 'morning', color: 'clothG', steam: true, kind: 'cart' },
    { x: 25.0, z: 3.1, ry: Math.PI, slot: 'morning', color: 'clothY', steam: true, kind: 'cart' },
    { x: -24.0, z: -3.1, ry: 0, slot: 'morning', color: 'clothW', steam: false, kind: 'cart' },
    { x: 34.2, z: 46.5, ry: -Math.PI / 2, slot: 'morning', color: 'clothG', steam: false, kind: 'cart' },
    { x: -3.1, z: -22.5, ry: Math.PI / 2, slot: 'morning', color: 'clothO', steam: true, kind: 'cart' },
    // รถเข็นกลางวัน (หาบเร่ ผ้าไหม ชา ของเล่น ตำรา)
    { x: 3.1, z: 42.0, ry: -Math.PI / 2, slot: 'day', color: 'clothB', kind: 'cart' },
    { x: -3.1, z: 48.0, ry: Math.PI / 2, slot: 'day', color: 'clothR', kind: 'cart' },
    { x: 42.5, z: -3.1, ry: 0, slot: 'day', color: 'clothP', kind: 'cart' },
    { x: -41.0, z: 3.1, ry: Math.PI, slot: 'day', color: 'clothY', kind: 'cart' },
    { x: 14.5, z: 16.5, ry: 0, slot: 'day', color: 'clothB', kind: 'stall' },
    { x: -14.5, z: 16.5, ry: 0, slot: 'day', color: 'clothO', kind: 'stall' },
    { x: 24.0, z: 34.4, ry: 0, slot: 'day', color: 'clothG', kind: 'cart' },
    // รถเข็น/แผงตลาดค่ำ & เทศกาล (บะหมี่ร้อน ปิ้งย่าง โคมกระดาษ ขนม)
    { x: 3.1, z: 28.5, ry: -Math.PI / 2, slot: 'night', color: 'clothR', steam: true, lantern: true, kind: 'stall' },
    { x: -3.1, z: 39.0, ry: Math.PI / 2, slot: 'night', color: 'clothO', steam: true, lantern: true, kind: 'stall' },
    { x: 3.1, z: 50.5, ry: -Math.PI / 2, slot: 'night', color: 'clothY', steam: false, lantern: true, kind: 'cart' },
    { x: 29.0, z: 3.1, ry: Math.PI, slot: 'night', color: 'clothR', steam: true, lantern: true, kind: 'stall' },
    { x: -29.0, z: 3.1, ry: Math.PI, slot: 'night', color: 'clothP', steam: false, lantern: true, kind: 'cart' },
    { x: 34.2, z: 30.0, ry: -Math.PI / 2, slot: 'night', color: 'clothR', steam: true, lantern: true, kind: 'stall' },
    { x: 11.5, z: -16.5, ry: Math.PI, slot: 'night', color: 'clothO', steam: true, lantern: true, kind: 'cart' },
  ];
  for (const cd of CART_DEFS) buildCart(cd);

  // ── 1d. สายโคมไฟเทศกาลข้ามถนนหลวง (เปิดโชว์ช่วงงานเทศกาล) ───────
  {
    const fg = new THREE.Group(), KF = kit();
    const span = (x, z, horiz) => {
      const len = 8.4;
      KF.add('woodD', new THREE.BoxGeometry(horiz ? len : 0.05, 0.05, horiz ? 0.05 : len), x, y0 + 5.6, z);
      for (let i = -3; i <= 3; i++) {
        const o = i * 1.15, sag = (1 - (i / 3) * (i / 3)) * 0.42;
        const lx = horiz ? x + o : x, lz = horiz ? z : z + o;
        KF.add(i % 2 === 0 ? 'lanternR' : 'clothY', new THREE.SphereGeometry(0.28, 7, 5), lx, y0 + 5.25 - sag, lz);
      }
    };
    for (const d of [22, 31, 40, 49]) { span(0, d, true); span(d, 0, false); span(-d, 0, false); }
    for (const d of [-22, -46]) span(0, d, true);
    KF.build(fg); fg.visible = false; scene.add(fg); FEST_GROUPS.push(fg);
  }

  // ── 2. ตลาดใหญ่ (市集) ที่บล็อก ++22 ────────────────────────────
  {
    const C = CELLS['++22'];
    K.add('pave', boxTiled(C.w - 0.4, 0.08, C.d - 0.4, 2.6), C.cx, y0 + 0.04, C.cz);
    // แผงตลาด 3 แถว หลังคาผ้าหลากสี + ผักผลไม้ + ลังสินค้า
    for (let row = -1; row <= 1; row++) {
      for (let col = -2; col <= 2; col++) {
        if (row === 0 && col === 0) continue; // เว้นกลางไว้ทำบ่อน้ำกลางตลาด
        const sx = C.cx + col * 3.0, sz = C.cz + row * 4.4;
        const aw = AWNINGS[(Math.abs(row * 3 + col * 5)) % AWNINGS.length];
        K.box('wood', 2.2, 0.72, 1.3, sx, y0 + 0.36, sz);
        for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('woodD', 0.05, 0.05, 2.0, sx + a * 1.0, y0 + 1.0, sz + b * 0.55, 4);
        K.add(aw, new THREE.BoxGeometry(2.45, 0.1, 1.75), sx, y0 + 2.02, sz, 0, 0.14, 0);
        // ตะกร้าผัก/สินค้าบนแผง
        for (let k = -1; k <= 1; k++) K.add(k === 0 ? 'veg' : 'thatch', new THREE.CylinderGeometry(0.28, 0.22, 0.26, 7), sx + k * 0.6, y0 + 0.85, sz);
        if ((row + col) % 2 === 0) lanternAt(WORLD, sx, y0 + 1.85, sz + 0.75, 0.65);
      }
    }
    // บ่อน้ำกลางตลาด + หลังคาไม้
    K.cyl('well', 0.9, 1.0, 0.9, C.cx, y0 + 0.45, C.cz, 10);
    K.cyl('water2', 0.72, 0.72, 0.1, C.cx, y0 + 0.82, C.cz, 10);
    for (const s of [-1, 1]) K.cyl('woodD', 0.08, 0.08, 2.4, C.cx + s * 1.05, y0 + 1.2, C.cz, 5);
    K.add('roofBrown', roofGeo(2.8, 1.8, 0.65, 0.25, 1.0, 6, 3), C.cx, y0 + 2.35, C.cz);
    // ซุ้มป้ายตลาด
    const mg = new THREE.Group();
    const pl = plaque('市集', { w: 2.4, h: 0.8 }); pl.position.set(C.cx, y0 + 3.8, C.z0 + 0.5); mg.add(pl);
    for (const s of [-1, 1]) K.cyl('red', 0.16, 0.18, 4.4, C.cx + s * 1.8, y0 + 2.2, C.z0 + 0.5, 6);
    K.add('roofDark', roofGeo(4.8, 1.4, 0.7, 0.5, 3.0, 6, 3), C.cx, y0 + 4.35, C.z0 + 0.5);
    scene.add(mg);
  }

  // ── 3. โรงเตี๊ยมใหญ่ (悦来客栈) ที่บล็อก --01 (หันหาถนนหลวงเหนือ) ──
  {
    const C = CELLS['--01'], g = new THREE.Group(), KI = kit();
    KI.add('pave', boxTiled(C.w - 0.6, 0.08, C.d - 0.6, 2.8), 0, 0.04, 0);
    hall(KI, g, { w: 8.6, d: 5.4, h: 3.0, roofH: 0.9, curl: 0.55, ov: 1.0, ridge: false, lanterns: true, base: 0.55 });
    const y2 = 0.55 + 3.0 + 0.85;
    KI.add('wall', wallGeo(7.6, 2.7, 4.6), 0, y2 + 1.35, 0);
    KI.box('wood', 8.8, 0.18, 5.8, 0, y2 + 0.09, 0);
    for (const a of [-1, 1]) for (const b of [-1, 1]) KI.cyl('red', 0.16, 0.18, 2.7, a * 4.0, y2 + 1.35, b * 2.5, 6);
    KI.add('roofBrown', roofGeo(10.8, 7.6, 2.1, 1.0, 3.2, 10, 5), 0, y2 + 2.75, 0);
    KI.cyl('woodD', 0.09, 0.11, 5.4, 5.2, 2.7, 3.2, 5);
    KI.build(g);
    const pl = plaque('悦来客栈', { w: 2.8, h: 0.82 }); pl.position.set(0, y2 + 1.8, 2.34); g.add(pl);
    const fl = banner('酒', { len: 1.9, hgt: 0.85, bg: '#9e261c' }); fl.rotation.z = -Math.PI / 2; fl.position.set(5.2, 5.2, 3.2); g.add(fl);
    g.position.set(C.cx, y0, C.cz); g.rotation.y = Math.PI / 2; scene.add(g); g.updateMatrixWorld(true);
    ROOFTOPS.push({ x: C.cx, z: C.cz, y: y0 + y2 + 4.85, w: 6, d: 8, kind: 'landmark' });
  }

  // ── 4. โรงน้ำชา (茶楼) ที่บล็อก -+01 (หันหาถนนหลวงใต้) ─────────
  {
    const C = CELLS['-+01'], g = new THREE.Group(), KT = kit();
    KT.add('pave', boxTiled(C.w - 0.6, 0.08, C.d - 0.6, 2.8), 0, 0.04, 0);
    hall(KT, g, { w: 7.8, d: 5.2, h: 2.8, roof: 'roofJade', roofH: 0.85, curl: 0.65, ov: 1.0, ridge: false, lanterns: true, base: 0.5 });
    const y2 = 0.5 + 2.8 + 0.8;
    KT.add('wall', wallGeo(6.4, 2.5, 4.2), 0, y2 + 1.25, 0);
    KT.add('roofJade', roofGeo(9.6, 7.2, 2.0, 1.1, 2.4, 10, 5), 0, y2 + 2.55, 0);
    KT.cyl('woodD', 0.09, 0.1, 5.0, -4.8, 2.5, 2.8, 5);
    KT.build(g);
    const pl = plaque('听风茶楼', { w: 2.8, h: 0.8, bg: '#1c3b36' }); pl.position.set(0, y2 + 1.6, 2.15); g.add(pl);
    const fl = banner('茶', { len: 1.8, hgt: 0.8, bg: '#2c5a4b' }); fl.rotation.z = -Math.PI / 2; fl.position.set(-4.8, 4.8, 2.8); g.add(fl);
    g.position.set(C.cx, y0, C.cz); g.rotation.y = Math.PI / 2; scene.add(g); g.updateMatrixWorld(true);
    ROOFTOPS.push({ x: C.cx, z: C.cz, y: y0 + y2 + 4.55, w: 6, d: 7, kind: 'landmark' });
  }

  // ── 5. ศาลเจ้าเมือง (城隍庙) ที่บล็อก -+22 ───────────────────────
  {
    const C = CELLS['-+22'], g = new THREE.Group(), KM = kit();
    const pw = C.w - 1.2, pd = C.d - 1.2;
    KM.add('pave', boxTiled(pw, 0.08, pd, 3.0), 0, 0.04, 0);
    // กำแพงสีแดงล้อมศาลเจ้า
    KM.box('redD', pw, 2.0, 0.4, 0, 1.0, -pd / 2);
    KM.box('redD', 0.4, 2.0, pd, -pw / 2, 1.0, 0);
    KM.box('redD', 0.4, 2.0, pd, pw / 2, 1.0, 0);
    KM.box('redD', pw * 0.36, 2.0, 0.4, -pw * 0.32, 1.0, pd / 2);
    KM.box('redD', pw * 0.36, 2.0, 0.4, pw * 0.32, 1.0, pd / 2);
    hall(KM, g, { w: 9.2, d: 5.0, h: 3.1, z: -2.6, base: 0.75, roof: 'roofGold', curl: 1.15 });
    KM.cyl('bronze', 0.9, 0.7, 1.1, 0, 0.7, 2.8, 10);
    KM.build(g);
    const pl = plaque('城隍庙', { w: 2.4, h: 0.8 }); pl.position.set(0, 3.3, 0.25); g.add(pl);
    g.position.set(C.cx, y0, C.cz); scene.add(g); g.updateMatrixWorld(true);
  }

  // ── 6. สวนบัณฑิต (静心园) ที่บล็อก --21 ─────────────────────────
  {
    const C = CELLS['--21'], g = new THREE.Group(), KG = kit();
    const pw = C.w - 1.2, pd = C.d - 1.0;
    // กำแพงขาวหลังคากระเบื้องดำแบบสวนซูโจว
    KG.box('plaster', pw, 1.8, 0.35, 0, 0.9, -pd / 2); KG.box('roofDark', pw + 0.2, 0.2, 0.6, 0, 1.85, -pd / 2);
    KG.box('plaster', 0.35, 1.8, pd, -pw / 2, 0.9, 0); KG.box('roofDark', 0.6, 0.2, pd + 0.2, -pw / 2, 1.85, 0);
    KG.box('plaster', 0.35, 1.8, pd, pw / 2, 0.9, 0); KG.box('roofDark', 0.6, 0.2, pd + 0.2, pw / 2, 1.85, 0);
    KG.box('plaster', pw * 0.38, 1.8, 0.35, -pw * 0.31, 0.9, pd / 2);
    KG.box('plaster', pw * 0.38, 1.8, 0.35, pw * 0.31, 0.9, pd / 2);
    // สระบัว + ศาลาแปดเหลี่ยม + สะพานซิกแซก + โขดหินไท่หู
    KG.add('water2', new THREE.CylinderGeometry(3.8, 3.8, 0.12, 20), 0, 0.08, 0.2);
    KG.add('stone', new THREE.TorusGeometry(3.85, 0.22, 6, 24), 0, 0.14, 0.2, 0, Math.PI / 2);
    KG.box('wood', 1.1, 0.14, 4.2, -1.6, 0.22, 1.8, 0.25);
    KG.box('wood', 1.1, 0.14, 3.6, 1.1, 0.22, 2.2, -0.35);
    KG.box('stone', 3.2, 0.45, 3.2, 0, 0.3, -1.0);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; KG.cyl('red', 0.11, 0.12, 2.4, Math.cos(a) * 1.4, 1.7, -1.0 + Math.sin(a) * 1.4, 6); }
    KG.add('roofJade', roofGeo(4.2, 4.2, 1.4, 0.95, 0, 8, 4), 0, 2.9, -1.0);
    KG.add('stoneD', new THREE.DodecahedronGeometry(1.1, 0), 4.6, 0.85, -1.8);
    KG.add('stoneD', new THREE.DodecahedronGeometry(0.8, 0), -5.0, 0.65, -2.0);
    KG.build(g);
    g.position.set(C.cx, y0, C.cz); scene.add(g); g.updateMatrixWorld(true);
    lanternAt(g, 0, 2.6, -1.0, 0.75);
  }

  // ── 7. ลานฝึกยุทธ (演武场) ที่บล็อก +-02 + ลานปูหินใต้หอพิราบ/ยุ้งฉาง ──
  {
    const C = CELLS['+-02'];
    const pw = C.w - 1.0, pd = C.d - 1.0;
    K.add('pave', boxTiled(pw, 0.08, pd, 3.0), C.cx, y0 + 0.04, C.cz);
    yardWall(C.cx, C.z0 + 0.5, pw, true, 1.4);
    yardWall(C.cx - pw / 2, C.cz, pd, false, 1.4);
    yardWall(C.cx + pw / 2, C.cz, pd, false, 1.4);
    yardWall(C.cx - pw * 0.34, C.z1 - 0.5, pw * 0.32, true, 1.4);
    yardWall(C.cx + pw * 0.34, C.z1 - 0.5, pw * 0.32, true, 1.4);
    // แท่นประลองยุทธกลางลาน + ราวอาวุธ
    K.box('stone', 6.4, 0.55, 6.4, C.cx, y0 + 0.28, C.cz);
    K.box('stoneD', 6.7, 0.14, 6.7, C.cx, y0 + 0.56, C.cz);
    for (const s of [-1, 1]) {
      K.cyl('red', 0.09, 0.1, 3.6, C.cx + s * 3.1, y0 + 2.1, C.cz - 3.1, 6);
      lanternAt(WORLD, C.cx + s * 3.1, y0 + 3.7, C.cz - 3.1, 0.7);
      K.box('woodD', 2.4, 1.2, 0.2, C.cx + s * 4.4, y0 + 0.65, C.cz + 1.5);
    }
    // ปูพื้นลานและรั้วเตี้ยให้บล็อกหอพิราบ (+-20), ยุ้งฉาง (+-22), โรงงิ้ว (++21)
    for (const bk of ['+-20', '+-22', '++21']) {
      const B = CELLS[bk];
      K.add('pave', boxTiled(B.w - 0.6, 0.06, B.d - 0.6, 3.0), B.cx, y0 + 0.03, B.cz);
      yardWall(B.cx, B.z0 + 0.4, B.w - 0.8, true, 1.25);
      yardWall(B.cx - B.w / 2 + 0.4, B.cz, B.d - 0.8, false, 1.25);
      yardWall(B.cx + B.w / 2 - 0.4, B.cz, B.d - 0.8, false, 1.25);
    }
    // ม้านั่งคนดูหน้าโรงงิ้ว (++21)
    const S2 = CELLS['++21'];
    for (let r = 0; r < 2; r++) for (const sx of [-3.4, 0, 3.4]) K.box('wood', 2.4, 0.45, 0.55, S2.cx + sx, y0 + 0.24, S2.z1 - 1.3 - r * 1.15);
  }

  // ── 8. หมู่บ้านชานเมืองหน้าประตูใต้ ตะวันออก และตะวันตก + กองฟางท้องนา ──
  const subSpots = [
    [-7.5, 83], [-12.0, 84], [-16.2, 86], [-8.5, 89], [-13.4, 90.5], [-17.8, 93], [-9.2, 95], [-14.2, 97], [-8.5, 102], [-13.5, 104],
    [7.5, 83], [12.0, 84.5], [16.5, 86.5], [8.8, 89.5], [13.6, 91], [18.0, 93.5], [9.6, 95.5], [14.5, 97.5], [8.8, 102.5], [13.8, 105],
    [82, -7.5], [86, -11.5], [83, 8.0], [87, 12.0], [92, 6.5],
    [-82, -7.5], [-86, -12.0], [-83, 8.5], [-88, 12.5],
  ];
  for (const [sx, sz] of subSpots) {
    const sy = groundH(sx, sz) - y0;
    K.lit = 0.08 + rnd() * 0.84;
    const hw = 2.9 + rnd() * 1.1, hd = 2.2 + rnd() * 0.7, hh = 1.75 + rnd() * 0.45;
    const ry = Math.abs(sx) > 74 ? (sz < 0 ? 0 : Math.PI) : (sx < 0 ? Math.PI / 2 : -Math.PI / 2);
    K.add('hwall', new THREE.BoxGeometry(hw, hh, hd), sx, y0 + sy + hh / 2, sz, ry);
    K.add(rnd() < 0.42 ? 'thatch' : 'roofBrown', roofGeo(hw + 0.75, hd + 0.75, 0.95, 0.2, Math.max(0, hw - hd) * 0.8, 6, 3), sx, y0 + sy + hh, sz, ry);
  }
  // กองฟางในนาข้าวรอบเมือง
  for (const [fx, fz] of [[-26, 92], [-31, 96], [28, 90], [34, 98], [86, 32], [92, -32], [-88, -28], [-25, -92]]) {
    const fy = groundH(fx, fz);
    K.add('thatch', new THREE.ConeGeometry(1.15, 1.5, 8), fx, fy + 0.75, fz);
  }

  K.build(scene);
}

// ════════════════════════════════════════════════════════════════
//  ต้นไม้เฉพาะจุดที่จำเป็น (ไม่รก ไม่กระจายมั่ว — รวมทั้งแผนที่ ~28 ต้น)
// ════════════════════════════════════════════════════════════════
{
  const KT = kit();
  function pine(x, z, sc = 1) {
    const y = groundH(x, z);
    KT.cyl('woodD', 0.18 * sc, 0.30 * sc, 3.8 * sc, x, y + 1.9 * sc, z, 6);
    for (let i = 0; i < 3; i++) {
      KT.add('leafPine', new THREE.ConeGeometry((2.1 - i * 0.45) * sc, 1.55 * sc, 7), x, y + (3.2 + i * 1.1) * sc, z, i * 0.7);
    }
  }
  function accentTree(x, z, mk = 'leafPlum', sc = 0.85) {
    const y = groundH(x, z);
    KT.cyl('woodD', 0.14 * sc, 0.22 * sc, 2.6 * sc, x, y + 1.3 * sc, z, 6);
    for (const [ox, oy, oz, r] of [[0, 3.0, 0, 1.4], [0.9, 2.5, 0.5, 1.0], [-0.8, 2.6, -0.4, 1.05]]) {
      KT.add(mk, new THREE.DodecahedronGeometry(r * sc, 0), x + ox * sc, y + oy * sc, z + oz * sc);
    }
  }
  M.leafPine = leafPine; M.leafPlum = leafPlum; M.leafMaple = leafMaple;

  // ต้นหลิว/สนริมคลองในเมืองเรียงเป็นแถวสวยงาม (10 ต้น)
  for (const x of [-52, -31, -12, 12, 31, 52]) pine(x, -30.2, 0.62);
  for (const x of [-54, -14, 14, 54]) pine(x, -41.9, 0.62);
  // ต้นไม้ประดับในสวนบัณฑิต (--21), ศาลเจ้า (-+22) และเรือนสวน (-+11) (6 ต้น)
  const gC = CELLS['--21'], tC = CELLS['-+22'], hC = CELLS['-+11'];
  accentTree(gC.cx - 4.8, gC.cz + 2.2, 'leafPlum', 0.75);
  accentTree(gC.cx + 4.8, gC.cz + 2.0, 'leafMaple', 0.72);
  pine(gC.cx + 4.5, gC.cz - 3.2, 0.68);
  pine(tC.cx - 5.2, tC.cz + 3.6, 0.72);
  pine(tC.cx + 5.2, tC.cz + 3.6, 0.72);
  accentTree(hC.cx - 4.8, hC.cz + 4.5, 'leafPlum', 0.68);
  // ต้นสนนอกกำแพงเมืองฝั่งน้ำตก หอไฟสัญญาณ และริมทะเลสาบ (12 ต้น)
  for (const [x, z, sc] of [
    [-78, -82, 1.1], [-94, -84, 1.0], [-82, -96, 1.15],
    [-42, -118, 1.2], [-22, -115, 1.15], [-40, -96, 1.0],
    [-86, 66, 0.95], [-92, 94, 1.05], [-118, 68, 1.1],
    [82, -80, 1.0], [88, 76, 0.95], [-78, 36, 0.95],
  ]) pine(x, z, sc);

  KT.build(scene);
}

// ════════════════════════════════════════════════════════════════
//  สำนักหลักทั้ง 12 แห่ง (ผูกกับข้อมูลจริง Homelab — วางตรงแนวถนนเมือง)
// ════════════════════════════════════════════════════════════════
const buildings = {};
const hitMeshes = [];
function place(id, g) {
  const s = SITES[id] || g.userData.site;
  g.position.set(s.x, groundH(s.x, s.z), s.z);
  g.rotation.y = s.ry ?? g.userData.ry ?? 0;
  if (s.sc) g.scale.setScalar(s.sc);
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

// ── 1. หอเทียนจี (天机阁) ศูนย์บัญชาการ AI — ใจกลางลานหลวง ────────
const hero = new THREE.Group();
{
  const K = kit(), g = hero;
  K.box('stone', 25.5, 1.15, 25.5, 0, 0.58, 0); K.box('stoneD', 26.1, 0.22, 26.1, 0, 1.12, 0);
  K.box('stone', 18.6, 1.15, 18.6, 0, 1.72, 0); K.box('stoneD', 19.1, 0.22, 19.1, 0, 2.28, 0);
  for (let i = 0; i < 5; i++) K.box('stone', 5.2, (i + 1) * 0.44, 1.1, 0, (i + 1) * 0.22, 15.2 - i * 1.15);
  for (let i = -6; i <= 6; i++) for (const s of [-1, 1]) {
    if (!(Math.abs(i) <= 1 && s === 1)) K.box('white', 0.28, 0.9, 0.28, i * 2, 1.65, s * 12.4);
    K.box('white', 0.28, 0.9, 0.28, s * 12.4, 1.65, i * 2);
  }
  for (const s of [-1, 1]) { K.box('white', 9.6, 0.16, 0.16, s * 7.6, 1.95, 12.4); K.box('white', 0.16, 0.16, 24.8, s * 12.4, 1.95, 0); }
  K.box('white', 24.8, 0.16, 0.16, 0, 1.95, -12.4);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    K.box('stone', 0.75, 1.7, 0.75, a * 11.4, 2.2, b * 11.4);
    K.box('paper', 0.85, 0.75, 0.85, a * 11.4, 3.35, b * 11.4);
    K.add('roofDark', new THREE.ConeGeometry(0.85, 0.55, 4), a * 11.4, 4.0, b * 11.4, Math.PI / 4);
  }
  let y = 2.35; const S = [10.2, 8.6, 7.2, 6.0, 4.8];
  S.forEach((s, i) => { y = tier(K, g, { s, h: i ? 3.05 : 4.5, y, roof: i === 4 ? 'roofGold' : 'roofJade', curl: 1.35, ov: 1.85 - i * 0.1, next: S[i + 1] || 0, balcony: i > 0 }); });
  K.cyl('gold', 0.22, 0.42, 4.3, 0, y + 2.15, 0, 8);
  for (let k = 0; k < 5; k++) K.add('gold', new THREE.TorusGeometry(0.62 - k * 0.08, 0.1, 6, 16), 0, y + 0.9 + k * 0.68, 0, 0, Math.PI / 2);
  // กระถางธูปสามขา (鼎) + ควันธูป
  K.cyl('bronze', 1.25, 0.95, 1.35, 0, 3.25, 8.2, 14); K.cyl('bronze', 1.4, 1.4, 0.2, 0, 3.9, 8.2, 14);
  for (let k = 0; k < 3; k++) { const a = k * 2.09; K.cyl('bronze', 0.12, 0.12, 0.85, Math.cos(a) * 0.75, 2.8, 8.2 + Math.sin(a) * 0.75, 6); }
  for (const s of [-1, 1]) K.box('bronze', 0.16, 0.65, 0.55, s * 1.25, 4.2, 8.2);
  const smoke = emitter({ n: 20, c1: 0xf3efe6, c2: 0xc9c3b8, size: 9, rise: 9, spread: 1.6, life: 6, alpha: 0.35, drift: 6 });
  smoke.position.set(0, 4.0, 8.2); g.add(smoke);
  K.build(g);
  const pl = plaque('天机阁', { w: 4.5, h: 1.35 }); pl.position.set(0, 2.35 + 4.5 - 0.8, 5.1 + 0.36); g.add(pl);
  const b1 = banner('江湖', { len: 3.1 }), b2 = banner('瓦希德', { len: 3.1, bg: '#1d3a5f' });
  for (const [b, x] of [[b1, -9.4], [b2, 9.4]]) { const K2 = kit(); K2.cyl('woodD', 0.12, 0.16, 10.6, x, 2.35 + 5.3, 9.8, 6); K2.add('gold', new THREE.SphereGeometry(0.22, 8, 6), x, 2.35 + 10.7, 9.8); K2.build(g); b.position.set(x, 2.35 + 9.2, 9.8); g.add(b); }
  const orbY = y + 5.3;
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1.0, 24, 16), new THREE.MeshBasicMaterial({ color: 0xbff6ff }));
  orb.position.y = orbY; g.add(orb);
  const rings = [0, 1, 2].map((i) => { const r = new THREE.Mesh(new THREE.TorusGeometry(1.7 + i * 0.35, 0.05, 6, 48), new THREE.MeshBasicMaterial({ color: 0xffd36e, transparent: true, opacity: 0.85 })); r.position.y = orbY; r.rotation.set(i * 0.9, i * 0.6, 0); g.add(r); return r; });
  g.userData = { orb, rings, orbY, top: y };
  place('hero', g);
  GLOWS.push({ p: worldOf(g, 0, orbY, 0), c: 0x9fe9ff, s: 8.5, seed: 0.5, day: true });
  for (const a of [-1, 1]) for (const b of [-1, 1]) GLOWS.push({ p: worldOf(g, a * 11.4, 3.35, b * 11.4), c: 0xffc070, s: 2.8 });
}
register('hero', hero, { title: 'หอเทียนจี · ตึกแชท AI & ป้อมวาฮิด', zh: '天机阁', icon: '🎩', hero: true, anchorY: hero.userData.orbY + 3, pm2: 'lab-dashboard', link: '/gemini', linkLabel: 'เปิดห้องแชท AI' });

// ── 2. โรงงิ้ว (戏台) สตูดิโอคลิป ───────────────────────────────
const studio = new THREE.Group();
{
  const K = kit(), g = studio;
  K.box('stone', 12.5, 2.2, 9.5, 0, 1.1, 0); K.box('wood', 11.8, 0.22, 8.8, 0, 2.3, 0);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) K.box('stone', 2.2, 0.55 * (i + 1), 0.75, s * 7.2, 0.275 * (i + 1), 2.5 - i * 0.75);
  K.box('redD', 11.4, 4.8, 0.4, 0, 4.8, -4.0);
  for (const x of [-5.4, -1.9, 1.9, 5.4]) K.cyl('red', 0.24, 0.26, 4.8, x, 4.8, 4.0, 8);
  for (const x of [-5.4, 5.4]) K.cyl('red', 0.24, 0.26, 4.8, x, 4.8, 0, 8);
  K.box('red', 12.2, 0.5, 9.2, 0, 7.4, 0); K.box('gold', 12.3, 0.1, 9.3, 0, 7.1, 0); K.box('jade', 11.8, 0.35, 8.8, 0, 7.8, 0);
  for (const s of [-1, 1]) K.box('red', 1.6, 0.35, 0.3, s * 4.4, 6.8, 4.15);
  K.add('roofDark', roofGeo(15.6, 12.0, 3.3, 1.9), 0, 7.95, 0);
  K.box('black', 4.0, 0.45, 0.45, 0, 11.35, 0);
  for (const s of [-1, 1]) K.add('black', new THREE.ConeGeometry(0.3, 1.4, 6), s * 2.2, 11.8, 0, 0, 0, -s * 0.4);
  K.build(g);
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
  hall(K, g, { w: 9.8, d: 6.8, h: 3.4, roofH: 1.0, curl: 0.55, ov: 1.0, ridge: false, lanterns: true });
  const y2 = 0.9 + 3.4 + 0.9;
  K.add('wall', wallGeo(8.2, 3, 5.4), 0, y2 + 1.5, 0);
  for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('red', 0.2, 0.2, 3, a * 4.3, y2 + 1.5, b * 2.9, 8);
  K.box('red', 9.0, 0.35, 6.2, 0, y2 + 3, 0); K.box('jade', 8.8, 0.28, 6.0, 0, y2 + 3.3, 0);
  K.add('roofDark', roofGeo(12.2, 9.2, 2.5, 1.25), 0, y2 + 3.45, 0);
  K.box('black', 3.4, 0.4, 0.4, 0, y2 + 6.05, 0);
  for (const s of [-1, 1]) K.add('black', new THREE.ConeGeometry(0.26, 1.2, 6), s * 1.9, y2 + 6.4, 0, 0, 0, -s * 0.4);
  K.cyl('woodD', 0.1, 0.12, 5, 6.3, 2.5 + 0.9, 3.4, 6); K.box('woodD', 1.6, 0.12, 0.12, 5.6, 5.6, 3.4);
  K.build(g);
  const pl = plaque('钱庄', { w: 3, h: 1.0 }); pl.position.set(0, y2 + 1.9, 2.74); g.add(pl);
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  const tick = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 0.75), new THREE.MeshBasicMaterial({ map: tex }));
  tick.position.set(0, 0.9 + 3.4 - 0.55, 3.74); g.add(tick);
  const f = banner('钱', { len: 2.3, hgt: 1.0 }); f.rotation.z = -Math.PI / 2; f.position.set(4.9, 5.5, 3.4); g.add(f);
  const coin = new THREE.Group(); const K2 = kit();
  K2.add('gold', new THREE.CylinderGeometry(1.45, 1.45, 0.22, 28), 0, 0, 0, 0, Math.PI / 2); K2.box('black', 0.68, 0.68, 0.26, 0, 0, 0); K2.build(coin);
  coin.position.set(0, y2 + 8.3, 0); g.add(coin);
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

// ── 5. โรงหลอมกังหันน้ำ (水车坊) พลังงาน PZEM — ริมคลองเมือง ──────
const power = new THREE.Group();
let wheel, forgeM;
{
  const K = kit(), g = power;
  hall(K, g, { w: 8.4, d: 5.4, h: 3.1, roof: 'roofDark', curl: 0.85 });
  K.box('stoneD', 1.4, 8.2, 1.4, 3.4, 4.1, -1.5);
  K.build(g);
  forgeM = lam(0x2a0c00, { emissive: 0xff5a10, emissiveIntensity: 1 });
  const forge = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.45), forgeM); forge.position.set(-1.7, 0.9 + 0.9, 3.02); g.add(forge);
  const sm = emitter({ n: 22, c1: 0x9a958c, c2: 0x5a5750, size: 10, rise: 12, spread: 1.4, life: 5, alpha: 0.4, drift: 7 });
  sm.position.set(3.4, 8.3, -1.5); g.add(sm);
  const sp = emitter({ n: 26, c1: 0xffd070, c2: 0xff4a10, size: 2.2, rise: 5, spread: 2.4, life: 1.4, additive: true, alpha: 1 });
  sp.position.set(3.4, 8.3, -1.5); g.add(sp);
  g.userData = { smoke: sm, sparks: sp };
  place('power', g);
  // กังหันน้ำวางติดริมคลองหน้าโรงหลอมพอดี (x = -47, z = -39.4)
  wheel = new THREE.Group(); const spin = new THREE.Group(); wheel.add(spin);
  const K2 = kit();
  for (const z of [-0.65, 0.65]) K2.add('wood', new THREE.TorusGeometry(2.9, 0.14, 6, 28), 0, 0, z);
  for (let i = 0; i < 8; i++) K2.add('wood', new THREE.BoxGeometry(5.8, 0.15, 0.15), 0, 0, 0, 0, 0, i * Math.PI / 8);
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; K2.add('woodD', new THREE.BoxGeometry(0.85, 0.12, 1.5), Math.cos(a) * 3.0, Math.sin(a) * 3.0, 0, 0, 0, a); }
  K2.add('woodD', new THREE.CylinderGeometry(0.24, 0.24, 2.2, 8), 0, 0, 0, 0, Math.PI / 2);
  K2.build(spin);
  const K3 = kit(); for (const z of [-1.2, 1.2]) K3.box('woodD', 0.28, 4.4, 0.28, 0, -0.9, z); K3.build(wheel);
  wheel.position.set(SITES.power.x, 1.25, -39.2);
  wheel.userData.spin = spin; scene.add(wheel);
  const splash = emitter({ n: 18, c1: 0xffffff, c2: 0xd8eef2, size: 6.5, rise: 1.5, spread: 2.8, life: 1.6, alpha: 0.45, drift: 0 });
  splash.position.set(SITES.power.x, WATER_Y, -39.2); scene.add(splash);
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
  K.box('stone', 7.4, 1, 7.4, 0, 0.5, 0);
  let y = 1; const S = [4.6, 3.8, 3.1];
  S.forEach((s, i) => { y = tier(K, g, { s, h: i ? 2.6 : 3.6, y, roof: 'roofBlue', curl: 1.0, ov: 1.3, next: S[i + 1] || 0, balcony: i > 0, lanterns: i === 0 }); });
  K.cyl('bronze', 0.9, 0.5, 0.8, 0, y + 0.6, 0, 10); K.cyl('stoneD', 0.25, 0.3, 1.4, 0, y - 0.1, 0, 6);
  K.build(g);
  const fire = emitter({ n: 22, c1: 0xffe08a, c2: 0xff5a1a, size: 5, rise: 2.4, spread: 0.9, life: 1.1, additive: true, alpha: 0.9 });
  fire.position.set(0, y + 1.0, 0); g.add(fire);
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
  GLOWS.push({ p: worldOf(g, 0, y + 1.6, 0), c: 0xffa040, s: 4.8 });
}
register('radio', radio, { title: 'หอพิราบสื่อสาร · VPN · MQTT', zh: '飞鸽楼', icon: '🕊️', anchorY: 19, link: 'https://homelab.tail285279.ts.net:51821/', linkLabel: 'WireGuard', ext: true, link2: 'https://homelab.tail285279.ts.net:18083/', link2Label: 'EMQX', ext2: true });

// ── 8. ยุ้งฉาง (粮仓) ดิสก์ ──────────────────────────────────────
const storage = new THREE.Group();
{
  const g = storage; g.userData.silos = [];
  for (let i = 0; i < 4; i++) {
    const sg = new THREE.Group(), K = kit();
    K.add('plaster', new THREE.CylinderGeometry(2.0, 2.15, 3.8, 16), 0, 1.9, 0);
    K.add('wood', new THREE.CylinderGeometry(2.18, 2.18, 0.25, 16), 0, 0.4, 0); K.add('wood', new THREE.CylinderGeometry(2.08, 2.08, 0.2, 16), 0, 3.5, 0);
    K.add('thatch', new THREE.ConeGeometry(2.85, 2.5, 16), 0, 5.05, 0); K.add('woodD', new THREE.SphereGeometry(0.28, 8, 6), 0, 6.35, 0);
    K.box('woodD', 0.95, 4.4, 0.16, 0, 2.6, 2.55); K.box('woodD', 0.85, 0.5, 0.16, 0, 0.25, 2.55);
    K.build(sg);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1, 0.12), lam(0x3f8f5a, { emissive: 0x3f8f5a, emissiveIntensity: 0.25 }));
    bar.geometry.translate(0, 0.5, 0); bar.position.set(0, 0.5, 2.65); bar.scale.y = 0.01; sg.add(bar);
    sg.position.x = (i - 1.5) * 4.8; g.add(sg);
    g.userData.silos.push({ g: sg, bar, cur: 0, target: 0, mount: '' });
  }
  place('storage', g);
}
register('storage', storage, { title: 'ยุ้งฉาง · ดิสก์', zh: '粮仓', icon: '🗄️', anchorY: 9.5, link: 'https://homelab.tail285279.ts.net/files/', linkLabel: 'เปิด File Browser', ext: true });

// ── 9. ท่าเรือคลองหลวง (码头) Docker — ยื่นลงคลองในเมืองพอดี ────
const harbor = new THREE.Group();
let crates, boats = [], canalBoats = [];
{
  const g = harbor, K = kit();
  // ท่าไม้ยื่นลงคลองทางทิศใต้ (+z local) ยาวพอดีริมคลอง
  K.box('wood', 4.6, 0.3, 12.2, 0, 0.45, 6.4);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) K.cyl('woodD', 0.16, 0.16, 3.6, s * 2.0, -1.2, 1.4 + i * 2.6, 6);
  hall(K, g, { w: 8.4, d: 4.6, h: 2.8, z: -2.6, base: 0.5, roof: 'roofDark', curl: 0.75 });
  K.box('woodD', 0.38, 6.4, 0.38, 2.7, 3.2, 7.6);
  K.build(g);
  const boom = new THREE.Group(); boom.position.set(2.7, 6.0, 7.6); g.add(boom);
  const K2 = kit(); K2.box('wood', 0.24, 0.24, 5.2, 0, 0, 2.2); K2.cyl('woodD', 0.02, 0.02, 2.4, 0, -1.2, 4.6, 4); K2.box('red', 1.0, 0.75, 1.0, 0, -2.55, 4.6); K2.build(boom);
  crates = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.9, 1.1), lam(0xffffff), 30); crates.count = 0; g.add(crates);
  g.userData.boom = boom;
  place('docker', g);

  // เรือสำเภา 2 ลำในทะเลสาบตะวันตกเฉียงใต้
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
  // เรือพายมีประทุน 3 ลำ ล่องไปมาในคลองขุดกลางเมือง (z = -36)
  for (let i = 0; i < 3; i++) {
    const sb = new THREE.Group(), KS = kit();
    KS.box('woodD', 3.4, 0.45, 1.15, 0, 0.15, 0);
    KS.add('thatch', new THREE.CylinderGeometry(0.62, 0.62, 1.4, 8, 1, false, 0, Math.PI), -0.1, 0.42, 0, 0, 0, Math.PI / 2);
    KS.build(sb);
    scene.add(sb);
    canalBoats.push({ g: sb, x: -45 + i * 38, z: CANAL_Z + (i % 2 ? 1.4 : -1.4), dir: i % 2 ? 1 : -1, sp: 1.4 + i * 0.25 });
  }
}
register('docker', harbor, { title: 'ท่าเรือ · Docker', zh: '码头', icon: '🐳', anchorY: 9, link: 'https://homelab.tail285279.ts.net/portainer/', linkLabel: 'เปิด Portainer', ext: true });

// ── 10. สำนักศึกษา (书院) BrightSpeak ────────────────────────────
const school = new THREE.Group();
{
  const K = kit(), g = school;
  hall(K, g, { w: 10.6, d: 5.8, h: 3.3, roof: 'roofDark', curl: 1.0 });
  for (const a of [-1, 1]) for (const b of [-1, 1]) K.cyl('red', 0.16, 0.16, 3, 7.6 + a * 1.4, 1.5, 1.8 + b * 1.4, 8);
  K.add('roofDark', roofGeo(4.4, 4.4, 1.5, 0.8, 0), 7.6, 3.1, 1.8);
  K.build(g);
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 1.35, 14), M.bronze); bell.geometry.translate(0, -0.68, 0); bell.position.set(7.6, 2.9, 1.8); g.add(bell);
  const pl = plaque('书院', { w: 2.6, h: 0.9 }); pl.position.set(0, 0.9 + 3.3 - 0.7, 3.22); g.add(pl);
  g.userData = { bell };
  place('school', g);
}
register('school', school, { title: 'สำนักศึกษา · BrightSpeak', zh: '书院', icon: '🎓', anchorY: 9.5, pm2: 'brightspeak-academy', link: '/brightspeak/', linkLabel: 'เปิด BrightSpeak' });

// ── 11. ป้อมประตูเมืองเหนือ (城楼) Valoria — เชื่อมกับกำแพงเมืองพอดี ─
const castle = new THREE.Group();
{
  const K = kit(), g = castle;
  K.add('cityWall', boxTiled(26, WALL_H, 5.5, 3.2), 0, WALL_H / 2, 0);
  for (let i = -12; i <= 12; i += 2) for (const s of [-1, 1]) K.box('stoneD', 1.1, 0.9, 0.5, i, WALL_H + 0.45, s * 2.5);
  K.box('black', 4.0, 4.2, 5.7, 0, 2.1, 0); K.add('black', new THREE.CylinderGeometry(2.0, 2.0, 5.7, 14, 1, false, Math.PI / 2, Math.PI), 0, 4.2, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) { K.add('cityWall', boxTiled(4.4, 8.2, 6.4, 3.0), s * 14.2, 4.1, 0); K.add('roofDark', roofGeo(6.0, 7.8, 1.6, 0.65), s * 14.2, 8.2, 0); }
  hall(K, g, { w: 12.6, d: 4.2, h: 3.1, y: WALL_H, base: 0.35, steps: false, roof: 'roofDark', curl: 1.4, roofH: 2.3 });
  K.build(g);
  const pl = plaque('城楼', { w: 2.6, h: 0.9 }); pl.position.set(0, 5.7, 2.82); g.add(pl);
  for (const x of [-7.5, 7.5]) { const b = banner('瓦', { len: 2.2, hgt: 1.0 }); b.rotation.z = -Math.PI / 2; b.position.set(x, 6.4, 2.85); g.add(b); }
  place('castle', g);
  for (const s of [-1, 1]) GLOWS.push({ p: worldOf(g, s * 2.8, 4.6, 3.0), c: 0xff9a3a, s: 3.4 });
  for (const s of [-1, 1]) lanternAt(g, s * 2.8, 4.4, 3.0);
}
register('castle', castle, { title: 'ป้อมประตูเมือง · Valoria', zh: '城楼', icon: '🏰', anchorY: 15, pm2: 'valoria-rpg', link: '/rpg/', linkLabel: 'เข้าเกม Valoria' });

// ── 12. หอไฟสัญญาณ (烽火台) Uptime Kuma — บนเนินเขานอกเมืองตะวันตกเฉียงเหนือ ─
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
  GLOWS.push({ p: worldOf(g, 0, 11.8, 0), c: 0xffb050, s: 6.5, day: true });
}
register('lighthouse', kumaT, { title: 'หอไฟสัญญาณ · Uptime Kuma', zh: '烽火台', icon: '🔥', anchorY: 14, link: 'https://homelab.tail285279.ts.net:3001/', linkLabel: 'เปิด Uptime Kuma', ext: true });

// (ระบบ NPC สมจริงแบบมีชีวิตแยกอยู่ในไฟล์ 03b-npcs.js)

// ── กลีบดอกไม้และใบไผ่ปลิวตามสายลม (GPU shader เบาเครื่องมาก) ────
{
  const n = QP.petals, pos = new Float32Array(n * 3), sd = new Float32Array(n), col = new Float32Array(n * 3);
  const pal = [0xf7c2d0, 0xffe4ea, 0xd8754a, 0xe8b86a, 0x86ad5e].map((h) => new THREE.Color(h));
  for (let i = 0; i < n; i++) {
    pos.set([(rnd() - 0.5) * 140, 2 + rnd() * 24, (rnd() - 0.5) * 140], i * 3);
    sd[i] = rnd();
    const c = pal[i % pal.length]; col.set([c.r, c.g, c.b], i * 3);
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pg.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pu = { uT: TIME, uWind: WIND, uNight: NIGHT, uPx: { value: renderer.getPixelRatio() } }; PIXEL_U.push(pu.uPx);
  const petals = new THREE.Points(pg, new THREE.ShaderMaterial({
    uniforms: pu, transparent: true, depthWrite: false, vertexColors: true,
    vertexShader: `${PARTICLE_HEAD} uniform float uPx; varying vec3 vC;
      void main(){
        float t = fract(uT * (0.035 + h1(aSeed) * 0.03) * (0.6 + uWind * 0.6) + aSeed * 11.3);
        vec3 p = position;
        p.x = mod(p.x + t * 140.0 * (0.5 + uWind * 0.6) + 70.0, 140.0) - 70.0;
        p.y = 26.0 * (1.0 - t) + 1.0 + sin(uT * 2.4 + aSeed * 30.0) * 1.1;
        p.z += cos(uT * 1.5 + aSeed * 23.0) * 2.2;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = (2.6 + h1(aSeed * 3.0) * 2.2) * uPx * (140.0 / -mv.z);
        vA = smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.85, t) * 0.8; vC = color;
      }`,
    fragmentShader: `uniform float uNight; varying float vA; varying vec3 vC;
      void main(){ vec2 q = gl_PointCoord - 0.5; if (length(q * vec2(1.0, 1.8)) > 0.45) discard; gl_FragColor = vec4(vC * (1.0 - uNight * 0.45), vA); }`,
  }));
  petals.frustumCulled = false; scene.add(petals);
}

// ════════════════════════════════════════════════════════════════
//  เอฟเฟกต์บน GPU: โคมแดง + แสงเรือง + ริ้วลม (Where Winds Meet) + ฝน
// ════════════════════════════════════════════════════════════════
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
        gl_PointSize = s * uPx * (280.0 / -mv.z);
        float flick = aS < 0.0 ? 0.5 + 0.5 * sin(uT * 3.0 + aSeed * 50.0) : 0.9 + 0.1 * sin(uT * 7.0 + aSeed * 40.0);
        vA = mix(1.0, uNight, uMode) * flick; vC = color;
      }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = pow(1.0 - d * 2.0, 2.2); gl_FragColor = vec4(vC * (0.55 + a), a * vA); }`,
  }));
  p.frustumCulled = false; scene.add(p);
  return p;
}

let lanternMesh, glowPts;
function finalizeLanterns() {
  const geo = new THREE.SphereGeometry(0.30, 8, 6); geo.scale(1, 1.25, 1);
  lanternMesh = new THREE.InstancedMesh(geo, M.lanternR, LANTERNS.length);
  LANTERNS.forEach((l, i) => {
    l.g.updateMatrixWorld(true);
    const w = l.g.localToWorld(l.v.clone());
    _o.position.copy(w); _o.rotation.set(0, 0, 0); _o.scale.setScalar(l.s); _o.updateMatrix();
    lanternMesh.setMatrixAt(i, _o.matrix);
    GLOWS.push({ p: w, c: 0xff7038, s: 2.1 * l.s });
  });
  lanternMesh.instanceMatrix.needsUpdate = true; lanternMesh.computeBoundingSphere(); scene.add(lanternMesh);
  // หิ่งห้อยริมคลองและสวนตอนกลางคืน
  for (let i = 0; i < (Q === 0 ? 18 : 34); i++) {
    const x = (rnd() - 0.5) * 110, z = CANAL_Z + (rnd() - 0.5) * 12;
    GLOWS.push({ p: new THREE.Vector3(x, CITY_Y + 0.6 + rnd() * 2.5, z), c: 0xd8ff90, s: -1.1 });
  }
  const day = GLOWS.filter((x) => x.day), nightOnly = GLOWS.filter((x) => !x.day);
  glowPts = glowSystem(nightOnly);
  glowSystem(day, { night: false });
}

// ริ้วลม (เอกลักษณ์ Where Winds Meet) — แรงขึ้นตาม CPU
const STREAKS = [];
for (let i = 0; i < (Q === 0 ? 4 : 8); i++) {
  const u = { uT: TIME, uWind: WIND, uSeed: { value: rnd() }, uNight: NIGHT };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 56, 1), new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `uniform float uT, uWind, uSeed; varying float vS; varying float vPh;
      void main(){
        float s = position.x + 0.5;
        float ph = fract(uT * (0.05 + uSeed * 0.04) * (0.6 + uWind) + uSeed * 9.0);
        float ang = 0.55 + uSeed * 0.5;
        vec3 dir = vec3(cos(ang), 0.0, sin(ang) * 0.6);
        vec3 start = vec3(-95.0 + uSeed * 30.0, 6.0 + uSeed * 16.0, -55.0 + fract(uSeed * 7.3) * 110.0);
        vec3 p = start + dir * (s * 34.0 + ph * 180.0);
        p.y += sin(s * 6.0 + uSeed * 20.0 + uT * 0.8) * 1.4 + sin(s * 2.0 + ph * 9.0) * 2.0;
        p.z += cos(s * 4.0 + uSeed * 13.0) * 3.0;
        p.y += position.y * (0.18 + 0.12 * sin(s * 3.14));
        vS = s; vPh = ph;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform float uWind, uNight; varying float vS; varying float vPh;
      void main(){
        float a = smoothstep(0.0, 0.35, vS) * smoothstep(1.0, 0.75, vS) * smoothstep(0.0, 0.15, vPh) * smoothstep(1.0, 0.7, vPh);
        a *= clamp(uWind * 0.52, 0.12, 0.55);
        gl_FragColor = vec4(mix(vec3(1.0), vec3(0.75, 0.82, 1.0), uNight), a);
      }`,
  }));
  m.frustumCulled = false; scene.add(m); STREAKS.push(m);
}
// ฝน (ตาม RAM)
const rainU = { uT: TIME, uWind: WIND, uRain: { value: 0 } };
{
  const n = Q === 0 ? 500 : 1200, pos = new Float32Array(n * 6), seed = new Float32Array(n * 2);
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
//  จอมยุทธหลัก: วาฮิด (ผู้คุมเมือง) + ศิษย์ส่งงาน (job.run) — สัดส่วนคนสมจริง
// ════════════════════════════════════════════════════════════════
function makeFigure({ robe = 0xf3efe6, outer = 0x1f3a5f, hat = false, sword = true, scale = 1.15 } = {}) {
  const g = new THREE.Group(), K = kit();
  const rM = lam(robe), oM = lam(outer), skinM = lam(0xf2d6ba);
  M['r' + robe] = rM; M['o' + outer] = oM; M.figSkin = skinM;
  // ขา + รองเท้าบู๊ต + ชายเสื้อคลุมแยกส่วน
  for (const s of [-1, 1]) {
    K.add('black', new THREE.BoxGeometry(0.16, 0.22, 0.26), s * 0.13, 0.11, 0.03);
    K.add('r' + robe, new THREE.CylinderGeometry(0.11, 0.12, 0.72, 7), s * 0.13, 0.54, 0);
  }
  K.add('r' + robe, new THREE.CylinderGeometry(0.24, 0.36, 0.78, 9), 0, 0.76, 0);
  // ลำตัวเสื้อคลุมจอมยุทธ + คอปก + ผ้าคาดเอวทอง
  K.add('o' + outer, new THREE.BoxGeometry(0.46, 0.68, 0.28), 0, 1.38, 0);
  K.add('black', new THREE.BoxGeometry(0.48, 0.11, 0.30), 0, 1.07, 0);
  K.add('gold', new THREE.BoxGeometry(0.14, 0.13, 0.32), 0, 1.07, 0);
  // แขนเสื้อฮั่นฝู 2 ข้าง + มือ
  for (const s of [-1, 1]) {
    K.add('o' + outer, new THREE.CylinderGeometry(0.09, 0.15, 0.62, 7), s * 0.31, 1.34, 0.02, 0, 0, s * 0.14);
    K.add('figSkin', new THREE.SphereGeometry(0.065, 6, 5), s * 0.35, 1.01, 0.04);
  }
  // ผ้าคลุมไหล่ (披风) ด้านหลัง
  K.add('o' + outer, new THREE.BoxGeometry(0.44, 1.15, 0.05), 0, 1.12, -0.18, 0, 0.16, 0);
  // คอ + ศีรษะ + ใบหน้า + ทรงผม/หมวกงอบ
  K.add('figSkin', new THREE.CylinderGeometry(0.08, 0.09, 0.14, 6), 0, 1.78, 0);
  K.add('figSkin', new THREE.SphereGeometry(0.19, 10, 8), 0, 1.98, 0, 0, 0, 0, 0.92, 1.08, 0.95);
  K.add('black', new THREE.BoxGeometry(0.05, 0.03, 0.04), -0.065, 2.00, 0.165);
  K.add('black', new THREE.BoxGeometry(0.05, 0.03, 0.04), 0.065, 2.00, 0.165);
  if (hat) K.add('thatch', new THREE.ConeGeometry(0.62, 0.28, 12), 0, 2.22, 0);
  else {
    K.add('black', new THREE.SphereGeometry(0.20, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.56), 0, 2.02, -0.02);
    K.add('black', new THREE.CylinderGeometry(0.07, 0.08, 0.16, 7), 0, 2.24, -0.04);
    K.add('gold', new THREE.BoxGeometry(0.22, 0.03, 0.03), 0, 2.24, -0.04);
  }
  if (sword) { K.add('gold', new THREE.BoxGeometry(0.06, 1.32, 0.07), 0.18, 1.50, -0.25, 0, 0, 0.55); K.add('black', new THREE.BoxGeometry(0.26, 0.06, 0.1), 0.46, 1.98, -0.25, 0, 0, 0.55); }
  K.build(g); g.scale.setScalar(scale);
  return g;
}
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
const MASTER_HOME = () => worldOf(hero, 0, 2.35, 10.6);
