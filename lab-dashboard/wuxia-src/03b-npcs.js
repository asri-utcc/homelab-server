// ════════════════════════════════════════════════════════════════
//  ระบบผู้คนในยุทธภพแบบสมจริง (Articulated Instanced Humanoids + AI อิสระ)
//  - สัดส่วนคนจริง (หัวพร้อมแผนที่ใบหน้า 8 แบบ, ลำตัวชุดจีน/เกราะ 8 แบบ, แขน-ขาขยับแยก, ทรงผม/หมวก/อาวุธ)
//  - ชาวบ้าน NPC เดินจับจ่าย เที่ยวตลาด อ่านป้ายประกาศ เข้าออกตึกตามโหลดจริงของแต่ละ Service และตึกแชท AI
//  - แม่ค้า/พ่อค้ารถเข็นเปิด-ปิดตามช่วงเวลาและเทศกาล
//  - จอมยุทธพเนจรปีนป่ายหลังคา 8 คน (วิชาตัวเบา + ไต่กำแพง + แวะโรงเตี๊ยม/หอเทียนจี)
//  - จอมยุทธถูกไล่ล่า 2 กลุ่ม (หนี-ไล่ข้ามหลังคาและตรอก + ปะทะดาบมีประกายไฟ)
//  - ทหารเวรยามลาดตระเวน 2 หน่วย + องครักษ์ประจำป้อมวาฮิดและประตูเมือง
// ════════════════════════════════════════════════════════════════

// ── ความสูงพื้นถนน/สะพาน/บันไดหอเทียนจี ─────────────────────────
function streetY(x, z) {
  let y = CITY_Y + 0.06;
  // สะพานคลอง 3 แห่ง (z = -36)
  if (Math.abs(z - CANAL_Z) < 5.4 && (Math.abs(x) < 4.2 || Math.abs(Math.abs(x) - 36) < 3.0)) {
    const t = clamp((z - (CANAL_Z - 5.4)) / 10.8, 0, 1);
    y += Math.sin(t * Math.PI) * (Math.abs(x) < 4.2 ? 1.75 : 1.45);
  }
  // สะพานคูเมือง 4 ด้าน
  if (Math.abs(z - MOAT) < 5.7 && Math.abs(x) < 3.6) y += Math.sin(clamp((z - (MOAT - 5.7)) / 11.4, 0, 1) * Math.PI) * 1.5;
  if (Math.abs(z + MOAT) < 5.7 && Math.abs(x) < 3.6) y += Math.sin(clamp((z - (-MOAT - 5.7)) / 11.4, 0, 1) * Math.PI) * 1.4;
  if (Math.abs(x - MOAT) < 5.7 && Math.abs(z) < 3.6) y += Math.sin(clamp((x - (MOAT - 5.7)) / 11.4, 0, 1) * Math.PI) * 1.4;
  if (Math.abs(x + MOAT) < 5.7 && Math.abs(z) < 3.6) y += Math.sin(clamp((x - (-MOAT - 5.7)) / 11.4, 0, 1) * Math.PI) * 1.4;
  // บันไดและลานยกพื้นของหอเทียนจี (ตึกแชท AI)
  if (Math.abs(x) < 13 && Math.abs(z) < 16) {
    if (Math.abs(x) < 3.2 && z >= 9.4 && z <= 16.0) {
      y += lerp(2.35, 0.05, clamp((z - 9.4) / 6.6, 0, 1));
    } else if (Math.abs(x) < 9.5 && Math.abs(z) < 9.5) {
      y += 2.35;
    } else if (Math.abs(x) < 12.8 && Math.abs(z) < 12.8) {
      y += 1.18;
    }
  }
  if (cityD(x, z) > MOAT + 4) y = Math.max(groundH(x, z), WATER_Y + 0.25);
  return y;
}

// ── โครงข่ายถนนและจุดหมายปลายทางในเมือง ─────────────────────────
const ROAD_GRAPH = [
  // 0..3: สี่มุมลานหอเทียนจี (ให้เดินอ้อมลานกลางอย่างสวยงาม)
  { x: 0, z: 16.5 }, { x: 0, z: -16.5 }, { x: 16.5, z: 0 }, { x: -16.5, z: 0 },
  // 4..7: มุมเชื่อมต่อรอบลานหอเทียนจี
  { x: 16.5, z: 16.5 }, { x: -16.5, z: 16.5 }, { x: 16.5, z: -16.5 }, { x: -16.5, z: -16.5 },
  // 8..11: ถนนหลวงใต้ (z = +26, +36, +48, +57.5)
  { x: 0, z: 26 }, { x: 0, z: 36 }, { x: 0, z: 48 }, { x: 0, z: 57.5 },
  // 12..14: ถนนหลวงเหนือ (ข้ามคลอง z = -26, -44, -57.5)
  { x: 0, z: -26 }, { x: 0, z: -44 }, { x: 0, z: -57.5 },
  // 15..17: ถนนหลวงตะวันออก (x = +26, +36, +57.5)
  { x: 26, z: 0 }, { x: 36, z: 0 }, { x: 57.5, z: 0 },
  // 18..20: ถนนหลวงตะวันตก (x = -26, -36, -57.5)
  { x: -26, z: 0 }, { x: -36, z: 0 }, { x: -57.5, z: 0 },
  // 21..24: ทางแยกถนนรอง (x = ±36, z = ±36/เลียบคลอง)
  { x: 36, z: 36 }, { x: -36, z: 36 }, { x: 36, z: -30.8 }, { x: -36, z: -30.8 },
  // 25..28: ฝั่งเหนือคลอง + ถนนรองด้านบน
  { x: 36, z: -41.2 }, { x: -36, z: -41.2 }, { x: 36, z: -57.5 }, { x: -36, z: -57.5 },
  // 29..32: ถนนรองด้านล่าง + มุมวงแหวน
  { x: 36, z: 57.5 }, { x: -36, z: 57.5 }, { x: 57.5, z: 36 }, { x: -57.5, z: 36 },
  // 33..36: มุมกำแพงวงแหวนและนอกประตูใต้
  { x: 57.5, z: -30.8 }, { x: -57.5, z: -30.8 }, { x: 0, z: 76 }, { x: 0, z: 90 },
  // 37..40: ซอยในย่าน x = ±18
  { x: 18, z: 36 }, { x: -18, z: 36 }, { x: 18, z: -30.8 }, { x: -18, z: -30.8 },
];
const ROAD_EDGES = [
  [0, 4], [0, 5], [1, 6], [1, 7], [2, 4], [2, 6], [3, 5], [3, 7],
  [0, 8], [8, 9], [9, 10], [10, 11], [11, 35], [35, 36],
  [1, 12], [12, 13], [13, 14],
  [2, 15], [15, 16], [16, 17],
  [3, 18], [18, 19], [19, 20],
  [16, 21], [21, 29], [16, 23], [23, 25], [25, 27],
  [19, 22], [22, 30], [19, 24], [24, 26], [26, 28],
  [9, 37], [37, 21], [21, 31], [9, 38], [38, 22], [22, 32],
  [12, 39], [39, 23], [23, 33], [12, 40], [40, 24], [24, 34],
  [4, 37], [5, 38], [6, 39], [7, 40],
  [11, 29], [11, 30], [14, 27], [14, 28], [17, 31], [17, 33], [20, 32], [20, 34],
];
const ROAD_ADJ = ROAD_GRAPH.map(() => []);
for (const [a, b] of ROAD_EDGES) { ROAD_ADJ[a].push(b); ROAD_ADJ[b].push(a); }

function nearestRoadNode(x, z) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < ROAD_GRAPH.length; i++) {
    const n = ROAD_GRAPH[i], d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function findRoadPath(startIdx, goalIdx) {
  if (startIdx === goalIdx) return [startIdx];
  const prev = new Int16Array(ROAD_GRAPH.length).fill(-1);
  const q = [startIdx]; prev[startIdx] = startIdx;
  let head = 0;
  while (head < q.length) {
    const u = q[head++];
    if (u === goalIdx) break;
    for (const v of ROAD_ADJ[u]) {
      if (prev[v] === -1) { prev[v] = u; q.push(v); }
    }
  }
  if (prev[goalIdx] === -1) return [goalIdx];
  const path = [];
  for (let cur = goalIdx; cur !== startIdx; cur = prev[cur]) path.push(cur);
  path.reverse();
  return path;
}

// ── จุดเข้าออกตึกบริการจริง (สำหรับส่งฝูงชนเข้าออกตามโหลดของแต่ละ Service) ──
const SERVICE_BUSY = {};    // id -> 0..1 คำนวณสดจาก /api/overview ใน 04-app.js
const SERVICE_DOORS = {};   // id -> { approach:{x,z}, door:{x,z}, nodeIdx }
function registerDoor(id, doorX, doorZ, appX, appZ) {
  SERVICE_DOORS[id] = { door: { x: doorX, z: doorZ }, approach: { x: appX, z: appZ }, nodeIdx: nearestRoadNode(appX, appZ) };
}
// ตึกแชท AI (หอเทียนจี): เข้าออกทางบันไดใหญ่ด้านใต้!
registerDoor('hero', 0, 8.6, 0, 16.5);
registerDoor('studio', SITES.studio.x, SITES.studio.z + 6.0, 36, SITES.studio.z + 4);
registerDoor('bank', SITES.bank.x, SITES.bank.z + 4.8, SITES.bank.x, -1.5);
registerDoor('power', SITES.power.x, SITES.power.z + 4.2, -36, -41.2);
registerDoor('home', SITES.home.x, SITES.home.z + 7.2, -18, 36);
registerDoor('observ', SITES.observ.x, SITES.observ.z + 6.4, -36, -1.5);
registerDoor('radio', SITES.radio.x, SITES.radio.z + 4.8, 36, -1.5);
registerDoor('storage', SITES.storage.x, SITES.storage.z + 5.2, 36, -41.2);
registerDoor('docker', SITES.docker.x, SITES.docker.z - 5.2, -36, -41.2);
registerDoor('school', SITES.school.x, SITES.school.z + 4.5, -18, -1.5);
registerDoor('castle', 0, -WALL + 3.8, 0, -57.5);
// สถานที่ชีวิตเมือง (ตลาด โรงเตี๊ยม โรงน้ำชา ศาลเจ้า สวน ลานฝึก ป้ายหมายจับ)
const CITY_SPOTS = [
  { id: 'market', x: CELLS['++22'].cx, z: CELLS['++22'].cz, ax: 36, az: 46, kind: 'market' },
  { id: 'inn', x: CELLS['--01'].x1 - 1.5, z: CELLS['--01'].cz, ax: -2.2, az: CELLS['--01'].cz, kind: 'inn' },
  { id: 'teahouse', x: CELLS['-+01'].x1 - 1.5, z: CELLS['-+01'].cz, ax: -2.2, az: CELLS['-+01'].cz, kind: 'tea' },
  { id: 'temple', x: CELLS['-+22'].cx, z: CELLS['-+22'].z1 - 2.2, ax: -36, az: 52, kind: 'temple' },
  { id: 'garden', x: CELLS['--21'].cx, z: CELLS['--21'].z1 - 1.8, ax: -36, az: -24, kind: 'garden' },
  { id: 'martial', x: CELLS['+-02'].cx, z: CELLS['+-02'].z1 - 2.2, ax: 18, az: -41.2, kind: 'martial' },
  { id: 'wanted1', x: 4.5, z: 53.5, ax: 2.2, az: 53.5, kind: 'board' },
  { id: 'wanted2', x: -4.2, z: 20.5, ax: -2.2, az: 20.5, kind: 'board' },
];
CITY_SPOTS.forEach((s) => { s.nodeIdx = nearestRoadNode(s.ax, s.az); });

// เรียกเมื่อสร้างสำนักสาขาใหม่ (Agent Hub worker)
function registerBranchDoor(id, x, z) {
  registerDoor(id, x, z + 5.2, x > 35 ? 36 : 18, z + 6.5);
}

// ════════════════════════════════════════════════════════════════
//  Instanced Articulated Humanoid Rig (17 Draw Calls สำหรับคน 180+ คน!)
// ════════════════════════════════════════════════════════════════
const NUM_CITIZENS = Q === 0 ? 64 : Q === 1 ? 108 : 136;
const NUM_ROOF_WUXIA = Q === 0 ? 6 : 8;
const NUM_CHASE_NPCS = 8;    // 2 กลุ่มไล่ล่า (กลุ่มละ 1 จอมยุทธถูกไล่ + 3 ผู้ไล่ล่า)
const NUM_PATROL = 8;        // ทหารเวรยาม 2 หน่วย × 4 นาย
const NUM_GARRISON = 12;     // องครักษ์ป้อมวาฮิดและประตูเมือง
const NUM_VENDORS = STREET_CARTS.length;
const MAX_NPCS = NUM_CITIZENS + NUM_ROOF_WUXIA + NUM_CHASE_NPCS + NUM_PATROL + NUM_GARRISON + NUM_VENDORS;

function makeHeadGeo() {
  const g = new THREE.SphereGeometry(0.155, 10, 8);
  g.rotateY(-Math.PI / 2); // ให้ u=0.5 (ใบหน้า) หันออกด้านหน้า +Z เป๊ะ
  g.scale(0.92, 1.08, 0.96);
  return g;
}
function makeTorsoGeo() {
  const g = new THREE.CylinderGeometry(0.19, 0.225, 0.56, 8, 1);
  g.rotateY(Math.PI); // ให้ u=0.5 (สาบเสื้อด้านหน้า) หันออกด้านหน้า +Z
  g.scale(1.12, 1.0, 0.72);
  return g;
}
function makeLimbGeo(rt, rb, len) {
  const g = new THREE.CylinderGeometry(rt, rb, len, 6);
  g.translate(0, -len / 2, 0); // จุดหมุนอยู่ที่ไหล่ / สะโพก!
  return g;
}
function makeSkirtGeo() {
  const g = new THREE.CylinderGeometry(0.195, 0.30, 0.48, 8);
  g.scale(1.06, 1.0, 0.78);
  return g;
}
function makeSpearGeo() {
  const K = kit();
  K.cyl('woodD', 0.025, 0.028, 2.25, 0, 0.75, 0, 5);
  K.add('armorSteel', new THREE.ConeGeometry(0.055, 0.34, 5), 0, 1.98, 0);
  K.add('red', new THREE.CylinderGeometry(0.06, 0.03, 0.16, 6), 0, 1.76, 0);
  const g = new THREE.Group(); K.build(g);
  return mergeGeometries(g.children.map((m) => m.geometry), false);
}
function makePoleGeo() {
  const K = kit();
  K.box('wood', 1.45, 0.05, 0.06, 0, 0.02, 0);
  for (const s of [-1, 1]) {
    K.cyl('woodD', 0.015, 0.015, 0.42, s * 0.65, -0.2, 0, 4);
    K.cyl('thatch', 0.22, 0.16, 0.26, s * 0.65, -0.45, 0, 7);
  }
  const g = new THREE.Group(); K.build(g);
  return mergeGeometries(g.children.map((m) => m.geometry), false);
}
function makeHelmetGeo() {
  const K = kit();
  K.add('armorSteel', new THREE.SphereGeometry(0.185, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58), 0, 0.02, 0);
  K.add('armorSteel', new THREE.CylinderGeometry(0.20, 0.22, 0.06, 10), 0, 0.0, 0);
  K.add('red', new THREE.ConeGeometry(0.065, 0.22, 6), 0, 0.27, 0);
  const g = new THREE.Group(); K.build(g);
  return mergeGeometries(g.children.map((m) => m.geometry), false);
}
function makeMaidenHairGeo() {
  const K = kit();
  K.add('black', new THREE.SphereGeometry(0.175, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.54), 0, 0.03, -0.02);
  for (const s of [-1, 1]) K.add('black', new THREE.SphereGeometry(0.08, 6, 5), s * 0.14, 0.16, -0.04);
  const g = new THREE.Group(); K.build(g);
  return mergeGeometries(g.children.map((m) => m.geometry), false);
}
function makeBunGeo() {
  const K = kit();
  K.add('black', new THREE.SphereGeometry(0.17, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.52), 0, 0.03, -0.02);
  K.add('black', new THREE.CylinderGeometry(0.055, 0.065, 0.13, 6), 0, 0.20, -0.03);
  const g = new THREE.Group(); K.build(g);
  return mergeGeometries(g.children.map((m) => m.geometry), false);
}

const headGeo = makeHeadGeo();
const torsoGeo = makeTorsoGeo();
const faceTiles = new Float32Array(MAX_NPCS * 2);
const outfitTiles = new Float32Array(MAX_NPCS * 2);
headGeo.setAttribute('aTile', new THREE.InstancedBufferAttribute(faceTiles, 2));
torsoGeo.setAttribute('aTile', new THREE.InstancedBufferAttribute(outfitTiles, 2));

const IM = {
  head: new THREE.InstancedMesh(headGeo, M.npcHead, MAX_NPCS),
  torso: new THREE.InstancedMesh(torsoGeo, M.npcOutfit, MAX_NPCS),
  skirt: new THREE.InstancedMesh(makeSkirtGeo(), lam(0xffffff), MAX_NPCS),
  legL: new THREE.InstancedMesh(makeLimbGeo(0.075, 0.062, 0.56), lam(0xffffff), MAX_NPCS),
  legR: new THREE.InstancedMesh(makeLimbGeo(0.075, 0.062, 0.56), lam(0xffffff), MAX_NPCS),
  armL: new THREE.InstancedMesh(makeLimbGeo(0.068, 0.088, 0.50), lam(0xffffff), MAX_NPCS),
  armR: new THREE.InstancedMesh(makeLimbGeo(0.068, 0.088, 0.50), lam(0xffffff), MAX_NPCS),
  // ทรงผม & หมวก
  hatDouli: new THREE.InstancedMesh(new THREE.ConeGeometry(0.46, 0.21, 10), M.thatch, MAX_NPCS),
  hatHelmet: new THREE.InstancedMesh(makeHelmetGeo(), lam(0xffffff), MAX_NPCS),
  hatBun: new THREE.InstancedMesh(makeBunGeo(), M.black, MAX_NPCS),
  hatMaiden: new THREE.InstancedMesh(makeMaidenHairGeo(), M.black, MAX_NPCS),
  hatCap: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.175, 0.14, 8), lam(0xffffff), MAX_NPCS),
  // อาวุธ & ของใช้ประกอบฉาก
  sword: new THREE.InstancedMesh(new THREE.BoxGeometry(0.045, 1.12, 0.055), lam(0xd9d4c4, { emissive: 0x262626 }), MAX_NPCS),
  spear: new THREE.InstancedMesh(makeSpearGeo(), lam(0x7c5a38), MAX_NPCS),
  cape: new THREE.InstancedMesh(new THREE.BoxGeometry(0.38, 0.88, 0.04), lam(0xffffff), MAX_NPCS),
  pole: new THREE.InstancedMesh(makePoleGeo(), lam(0x9a784c), MAX_NPCS),
  umbrella: new THREE.InstancedMesh(new THREE.ConeGeometry(0.68, 0.24, 9), lam(0xffffff, { side: THREE.DoubleSide }), MAX_NPCS),
  lantern: new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 6, 5), M.lanternR, MAX_NPCS),
};
for (const m of Object.values(IM)) { m.frustumCulled = false; m.count = MAX_NPCS; scene.add(m); }

// ── ประกายไฟปะทะดาบ (Sword Clash Sparks สำหรับกลุ่มจอมยุทธไล่ล่า) ──
const CLASH_SPARKS = [];
function spawnClashSpark(x, y, z) {
  const m = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.32, 0),
    new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  m.position.set(x, y, z);
  scene.add(m);
  CLASH_SPARKS.push({ m, t: 0, vx: (rnd() - 0.5) * 3, vy: 1.5 + rnd() * 2.5, vz: (rnd() - 0.5) * 3 });
}

// ── ชุดสีดั้งเดิมราชวงศ์ซ่ง (แยกตามบทบาท ให้หลากหลายไม่ซ้ำซาก) ─────
const PAL_CITIZEN = [0x4c6782, 0x8f4338, 0x627c54, 0xb89658, 0x5c5368, 0xd8cdb4, 0x7c5c42, 0x3e6e6c, 0x9e6358, 0x6f7b8a, 0xa88246, 0x8a5262];
const PAL_MAIDEN = [0xd67c7a, 0x7aa89e, 0xe4c27a, 0xa87ca8, 0x8eb4d6, 0xe8d8c0, 0xc95a52];
const PAL_WUXIA = [0x1c222e, 0xebe6da, 0x264b5c, 0x5c2224, 0x2d4234, 0x3b354d, 0x733228, 0x1d354d];
const PAL_SKIN_TINT = [0xffffff, 0xf7e8dc, 0xf0dac4, 0xffeef0, 0xe8cfb8];
const PAL_UMB = [0xb8382c, 0xc89a40, 0x4f7d6e, 0xd8b4a0, 0x526b8c];

const NPCS = [];
const _col = new THREE.Color();
const _mZero = new THREE.Matrix4().makeScale(0, 0, 0);
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _mat = new THREE.Matrix4();

function setTile(arr, idx, tileIdx) {
  arr[idx * 2] = (tileIdx % 4) * 0.25;
  arr[idx * 2 + 1] = tileIdx < 4 ? 0.5 : 0.0; // flipY = true
}

function addNPC(cfg) {
  const id = NPCS.length;
  const npc = {
    id, role: 'citizen', x: 0, y: CITY_Y + 0.06, z: 0, ry: 0,
    scale: 0.92 + rnd() * 0.16,
    face: 0, outfit: 0, color: 0x667788, legColor: 0x3a342e,
    hat: 'bun', skirt: false, cape: false, capeColor: 0x222630,
    sword: false, spear: false, pole: false, umbrella: false,
    nightLantern: false,
    speed: 1.65 + rnd() * 0.85, ph: rnd() * 30,
    state: 'idle', timer: rnd() * 3, path: [], target: null,
    vis: true, stride: 0, pitch: 0, armPose: 'walk',
    drawnSword: false, activeHours: [5.5, 22.5],
    ...cfg,
  };
  NPCS.push(npc);
  setTile(faceTiles, id, npc.face);
  setTile(outfitTiles, id, npc.outfit);
  IM.head.setColorAt(id, _col.setHex(PAL_SKIN_TINT[id % PAL_SKIN_TINT.length]));
  IM.torso.setColorAt(id, _col.setHex(npc.color));
  IM.skirt.setColorAt(id, _col.setHex(npc.skirtColor || npc.color));
  IM.armL.setColorAt(id, _col.setHex(npc.armColor || npc.color));
  IM.armR.setColorAt(id, _col.setHex(npc.armColor || npc.color));
  IM.legL.setColorAt(id, _col.setHex(npc.legColor));
  IM.legR.setColorAt(id, _col.setHex(npc.legColor));
  IM.hatCap.setColorAt(id, _col.setHex(npc.capColor || 0x423830));
  IM.hatHelmet.setColorAt(id, _col.setHex(npc.helmetColor || 0x8e7242));
  IM.cape.setColorAt(id, _col.setHex(npc.capeColor));
  IM.umbrella.setColorAt(id, _col.setHex(PAL_UMB[id % PAL_UMB.length]));
  return npc;
}

// ── 1. สร้างชาวบ้าน NPC หลากหลายอาชีพและบุคลิก ────────────────────
const CIT_LIST = [];
{
  const ARCHS = [
    { sub: 'villager', face: 7, outfit: 2, hat: 'cap', skirt: false, pole: false, umb: 0.1 },
    { sub: 'maiden', face: 4, outfit: 5, hat: 'maiden', skirt: true, pole: false, umb: 0.35 },
    { sub: 'scholar', face: 0, outfit: 1, hat: 'bun', skirt: true, pole: false, umb: 0.25 },
    { sub: 'merchant', face: 5, outfit: 3, hat: 'cap', skirt: true, pole: false, umb: 0.15 },
    { sub: 'elder', face: 1, outfit: 0, hat: 'cap', skirt: true, pole: false, umb: 0.2 },
    { sub: 'porter', face: 7, outfit: 2, hat: 'douli', skirt: false, pole: true, umb: 0 },
    { sub: 'wuxia_guest', face: 3, outfit: 4, hat: 'bun', skirt: false, sword: true, cape: true, umb: 0 },
  ];
  for (let i = 0; i < NUM_CITIZENS; i++) {
    const a = ARCHS[i % ARCHS.length];
    const rn = ROAD_GRAPH[i % ROAD_GRAPH.length];
    const isMaiden = a.sub === 'maiden';
    const isWuxia = a.sub === 'wuxia_guest';
    const col = isMaiden ? PAL_MAIDEN[i % PAL_MAIDEN.length] : isWuxia ? PAL_WUXIA[i % PAL_WUXIA.length] : PAL_CITIZEN[i % PAL_CITIZEN.length];
    const npc = addNPC({
      role: 'citizen', sub: a.sub,
      x: rn.x + (rnd() - 0.5) * 2.2, z: rn.z + (rnd() - 0.5) * 2.2,
      face: a.face, outfit: a.outfit, color: col,
      legColor: isWuxia ? 0x242228 : 0x3f362d,
      hat: isWuxia && i % 2 === 0 ? 'douli' : a.hat,
      skirt: a.skirt, pole: !!a.pole, sword: !!a.sword, cape: !!a.cape,
      capeColor: isWuxia ? (i % 2 ? 0x7c221d : 0x1e2c3a) : col,
      umbrella: rnd() < a.umb,
      nightLantern: rnd() < 0.45,
      scale: isMaiden ? 0.88 + rnd() * 0.08 : 0.94 + rnd() * 0.14,
      speed: a.sub === 'elder' ? 1.15 : isWuxia ? 2.15 + rnd() * 0.5 : 1.55 + rnd() * 0.75,
      // ช่วงเวลาตื่น/ออกมาเดินต่างกัน ทำให้แต่ละช่วงเวลาคนเยอะ-น้อยสมจริง
      wakeTier: i / NUM_CITIZENS,
      curNode: i % ROAD_GRAPH.length,
    });
    CIT_LIST.push(npc);
  }
}

// ── 2. แม่ค้า/พ่อค้ารถเข็นข้างทาง (ผูกกับ STREET_CARTS ทุกคัน) ────
const VENDOR_LIST = [];
STREET_CARTS.forEach((cart, i) => {
  const isLady = i % 3 === 0;
  const v = addNPC({
    role: 'vendor', cart,
    x: cart.vx, z: cart.vz, ry: cart.ry,
    face: isLady ? 4 : 5, outfit: isLady ? 5 : 3,
    color: isLady ? PAL_MAIDEN[i % PAL_MAIDEN.length] : PAL_CITIZEN[(i + 3) % PAL_CITIZEN.length],
    hat: isLady ? 'maiden' : (cart.slot === 'morning' ? 'douli' : 'cap'),
    skirt: isLady, nightLantern: cart.slot === 'night',
  });
  VENDOR_LIST.push(v);
});

// ── 3. จอมยุทธพเนจรปีนป่ายหลังคา 8 คน (Wandering Rooftop Wuxia) ──
const ROOF_WUXIA = [];
function pickNextRoof(cur, minD = 7, maxD = 26) {
  if (!ROOFTOPS.length) return { x: 0, z: 20, y: CITY_Y + 4 };
  const cands = [];
  for (let i = 0; i < ROOFTOPS.length; i++) {
    const r = ROOFTOPS[i];
    const d = Math.hypot(r.x - cur.x, r.z - cur.z);
    if (d >= minD && d <= maxD) cands.push(r);
  }
  return cands.length ? cands[Math.floor(rnd() * cands.length)] : ROOFTOPS[Math.floor(rnd() * ROOFTOPS.length)];
}
for (let i = 0; i < NUM_ROOF_WUXIA; i++) {
  const r0 = ROOFTOPS.length ? ROOFTOPS[Math.floor((i / NUM_ROOF_WUXIA) * ROOFTOPS.length)] : { x: 12, z: 12, y: 5 };
  const isHeroine = i % 3 === 1;
  const col = PAL_WUXIA[i % PAL_WUXIA.length];
  const trailCols = [0xe8e4d8, 0x8cc9c4, 0xd85a4a, 0x98b4d4];
  const w = addNPC({
    role: 'roof_wuxia',
    x: r0.x, y: r0.y, z: r0.z,
    face: isHeroine ? 4 : 3, outfit: isHeroine ? 5 : 4,
    color: col, legColor: 0x1b1a20,
    hat: i % 2 === 0 ? 'douli' : (isHeroine ? 'maiden' : 'bun'),
    skirt: isHeroine, sword: true, cape: true,
    capeColor: i % 2 === 0 ? 0x1e2634 : 0x8e2420,
    scale: isHeroine ? 0.96 : 1.04,
    speed: 3.4 + rnd() * 1.0,
    roof: r0, state: 'perch', timer: 1.5 + rnd() * 4,
    leapData: null,
    trail: makeTrail(trailCols[i % trailCols.length], 16),
  });
  ROOF_WUXIA.push(w);
}

// ── 4. กลุ่มจอมยุทธพเนจรที่ถูกไล่ล่า 2 กลุ่ม (Rooftop & Alley Chase) ──
const CHASE_GROUPS = [];
function buildChaseGroup(gIdx) {
  const isRoofOnly = gIdx === 0;
  const startRoof = ROOFTOPS.length ? ROOFTOPS[Math.floor((0.25 + gIdx * 0.45) * ROOFTOPS.length)] : { x: -16, z: 24, y: 5 };
  const fugitive = addNPC({
    role: 'chase_fugitive', groupIdx: gIdx,
    x: startRoof.x, y: startRoof.y, z: startRoof.z,
    face: gIdx === 0 ? 3 : 4, outfit: 4,
    color: gIdx === 0 ? 0xeef2f5 : 0x3b8a82, legColor: 0x22262e,
    hat: gIdx === 0 ? 'douli' : 'maiden',
    sword: true, cape: true, capeColor: gIdx === 0 ? 0xc0392b : 0xd4a442,
    scale: 1.06,
    trail: makeTrail(gIdx === 0 ? 0x9fe6ff : 0xf4d078, 18),
  });
  const pursuers = [];
  for (let k = 0; k < 3; k++) {
    const p = addNPC({
      role: 'chase_pursuer', groupIdx: gIdx, pursuerIdx: k,
      x: startRoof.x - (k + 1) * 2.2, y: startRoof.y, z: startRoof.z - (k + 1) * 1.4,
      face: 6, // ใบหน้าปิดผ้าดำ (มือสังหาร/นักล่าค่าหัว)
      outfit: 7, color: gIdx === 0 ? 0x22202a : 0x3d2224,
      legColor: 0x16151b, hat: k === 0 ? 'douli' : 'cap', capColor: 0x1c1a22,
      sword: true, cape: true, capeColor: gIdx === 0 ? 0x8e1e1a : 0x2b2836,
      scale: 1.03,
      trail: makeTrail(0xb8241e, 14),
    });
    pursuers.push(p);
  }
  const grp = {
    idx: gIdx, isRoofOnly, fugitive, pursuers,
    curRoof: startRoof, nextRoof: null,
    history: [new THREE.Vector3(startRoof.x, startRoof.y, startRoof.z)],
    state: 'leap', t: 0, dur: 1.3, clashTimer: 0, leapsSinceClash: 0,
    from: new THREE.Vector3(startRoof.x, startRoof.y, startRoof.z),
    to: new THREE.Vector3(startRoof.x, startRoof.y, startRoof.z),
    arcH: 4,
  };
  grp.nextRoof = pickNextRoof(startRoof, 9, 24);
  grp.to.set(grp.nextRoof.x, grp.nextRoof.y, grp.nextRoof.z);
  CHASE_GROUPS.push(grp);
}
buildChaseGroup(0);
buildChaseGroup(1);

// ── 5. ทหารเวรยามเดินตรวจตรา 2 หน่วย (หน่วยละ 4 นาย) ──────────────
const PATROL_SQUADS = [];
const PATROL_ROUTES = [
  // หน่วยที่ 1: ลาดตระเวนถนนหลวง ประตูใต้ ตลาด ถนนรอง กำแพงเหนือ (ป้อม Valoria)
  [11, 10, 9, 37, 21, 16, 23, 25, 27, 14, 13, 12, 1, 7, 3, 18, 19, 22, 38, 9, 10],
  // หน่วยที่ 2: องครักษ์ชั้นในรอบหอเทียนจี (ป้อมวาฮิด) โรงตั๋วเงิน โรงเตี๊ยม โรงน้ำชา คลอง
  [0, 4, 2, 15, 16, 23, 39, 12, 40, 24, 19, 18, 3, 5, 0, 8, 9, 38, 5],
];
for (let s = 0; s < 2; s++) {
  const route = PATROL_ROUTES[s];
  const r0 = ROAD_GRAPH[route[0]];
  const members = [];
  for (let m = 0; m < 4; m++) {
    const isCap = m === 0;
    const g = addNPC({
      role: 'patrol_guard', squadIdx: s, memberIdx: m,
      x: r0.x + (m % 2 ? 0.55 : -0.55), z: r0.z - Math.floor(m / 2) * 1.1,
      face: 2, outfit: 6,
      color: isCap ? 0xc29848 : 0x8e96a0,
      armColor: isCap ? 0x9e2820 : 0x5c6470,
      legColor: 0x2c2826,
      hat: 'helmet', helmetColor: isCap ? 0xd4a442 : 0x6c7480,
      spear: !isCap, sword: isCap, cape: isCap, capeColor: 0x9e241c,
      nightLantern: m % 2 === 1,
      scale: isCap ? 1.08 : 1.02,
      speed: 2.05,
    });
    members.push(g);
  }
  PATROL_SQUADS.push({ idx: s, route, wp: 0, x: r0.x, z: r0.z, ry: 0, pause: 0, members, alertTarget: null });
}

// ── 6. องครักษ์ป้อมวาฮิด & ทหารยามประจำประตูเมือง 12 นาย ──────────
const GARRISON_GUARDS = [];
{
  const POSTS = [
    // 4 องครักษ์หน้าบันไดใหญ่หอเทียนจี (ป้อมวาฮิดกลางเมือง)
    { x: -3.2, z: 15.6, ry: 0, cap: true }, { x: 3.2, z: 15.6, ry: 0, cap: true },
    { x: -11.4, z: 15.5, ry: 0.25 }, { x: 11.4, z: 15.5, ry: -0.25 },
    // 2 องครักษ์เดินตรวจบนลานหินชั้นบนของป้อมวาฮิด
    { x: -8.6, z: 9.8, ry: Math.PI / 2, pace: { x0: -8.6, z0: 9.8, x1: -8.6, z1: -8.6 } },
    { x: 8.6, z: -8.6, ry: -Math.PI / 2, pace: { x0: 8.6, z0: -8.6, x1: 8.6, z1: 9.8 } },
    // 4 ทหารยามเฝ้าประตูเมือง 4 ทิศ (ใต้, เหนือ/Valoria, ตะวันออก, ตะวันตก)
    { x: -4.2, z: WALL - 3.0, ry: 0 }, { x: 4.2, z: WALL - 3.0, ry: 0 },
    { x: -4.5, z: -WALL + 3.4, ry: 0 }, { x: 4.5, z: -WALL + 3.4, ry: 0 },
    // 2 ทหารยามเดินตรวจบนเชิงเทินกำแพงเมือง (ด้านเหนือ & ใต้)
    { x: -24, z: -WALL, ry: Math.PI / 2, y: CITY_Y + WALL_H + 0.25, pace: { x0: -44, z0: -WALL, x1: -18, z1: -WALL } },
    { x: 24, z: WALL, ry: -Math.PI / 2, y: CITY_Y + WALL_H + 0.25, pace: { x0: 14, z0: WALL, x1: 44, z1: WALL } },
  ];
  for (const p of POSTS) {
    const g = addNPC({
      role: 'wahid_guard',
      x: p.x, y: p.y ?? streetY(p.x, p.z), z: p.z, ry: p.ry,
      face: 2, outfit: 6,
      color: p.cap ? 0xc99c46 : 0x86909c,
      armColor: p.cap ? 0xa3261d : 0x565e6b,
      legColor: 0x262220,
      hat: 'helmet', helmetColor: p.cap ? 0xdca840 : 0x6c7582,
      spear: true, cape: !!p.cap, capeColor: 0xa3261d,
      nightLantern: !p.cap,
      scale: p.cap ? 1.09 : 1.03,
      pace: p.pace || null, paceDir: 1, paceT: rnd(),
      fixedY: p.y != null ? p.y : null,
    });
    GARRISON_GUARDS.push(g);
  }
}

// อัปเดต attribute ของ InstancedMesh หลังสร้างครบทุกคน
headGeo.attributes.aTile.needsUpdate = true;
torsoGeo.attributes.aTile.needsUpdate = true;
for (const m of Object.values(IM)) if (m.instanceColor) m.instanceColor.needsUpdate = true;

// ════════════════════════════════════════════════════════════════
//  อัปเดตรถเข็นขายของตามช่วงเวลา & งานเทศกาล
// ════════════════════════════════════════════════════════════════
function updateStreetCarts(mins) {
  const hr = (mins ?? 720) / 60;
  const isFest = FEST.value > 0.5;
  let openCount = 0;
  for (const c of STREET_CARTS) {
    let open = false;
    if (c.slot === 'morning') open = hr >= 5.5 && hr <= 11.5;
    else if (c.slot === 'day') open = (hr >= 8.5 && hr <= 17.5) || isFest;
    else if (c.slot === 'night') open = (hr >= 17.2 || hr <= 0.2) || isFest;
    c.isOpen = open;
    c.g.visible = open;
    if (c.steam) c.steam.visible = open;
    if (open) openCount++;
  }
  for (const fg of FEST_GROUPS) fg.visible = isFest;
  return openCount;
}

// ════════════════════════════════════════════════════════════════
//  สมอง AI ของ NPC แต่ละประเภท (เดินจับจ่าย / เข้าออกตึกตามโหลด / จอมยุทธ / ไล่ล่า / ทหาร)
// ════════════════════════════════════════════════════════════════
function pickCitizenDestination(c, hr, isFest) {
  // 1. เช็กโหลดจริงของทุก Service (รวมถึงตึกแชท AI หอเทียนจี!)
  const weighted = [];
  let totalW = 0;
  for (const [id, door] of Object.entries(SERVICE_DOORS)) {
    const busy = SERVICE_BUSY[id] ?? 0.05;
    if (busy < 0.06) continue;
    // หอเทียนจี (ตึกแชท AI): ยิ่งมีห้องแชททำงานหลายห้อง ยิ่งดึงดูดทั้งจอมยุทธและชาวบ้านหนักขึ้นมาก!
    let w = busy * (id === 'hero' ? (c.sub === 'wuxia_guest' ? 7.5 : 4.2) : 1.8);
    if (id === 'hero' && S.ai >= 2) w *= 1.6;
    if (w > 0.05) { weighted.push({ type: 'service', id, door, w }); totalW += w; }
  }
  // 2. รถเข็นที่กำลังเปิดขายอยู่ในช่วงเวลานี้
  const openCarts = STREET_CARTS.filter((x) => x.isOpen);
  if (openCarts.length && c.sub !== 'wuxia_guest') {
    const cw = (hr >= 6 && hr <= 10 ? 2.2 : hr >= 17.5 && hr <= 22.5 ? 2.6 : 1.4) * (isFest ? 1.8 : 1);
    weighted.push({ type: 'cart', list: openCarts, w: cw }); totalW += cw;
  }
  // 3. สถานที่ชีวิตเมือง (ตลาด โรงเตี๊ยม โรงน้ำชา ศาลเจ้า สวน ป้ายหมายจับ)
  for (const sp of CITY_SPOTS) {
    let w = 0.55;
    if (sp.kind === 'market') w = (hr >= 7 && hr <= 17.5 ? 2.4 : 0.4) * (isFest ? 1.7 : 1);
    else if (sp.kind === 'inn') w = (hr >= 17 || hr <= 2 ? 2.2 : 1.1) * (c.sub === 'wuxia_guest' ? 2.2 : 1);
    else if (sp.kind === 'tea') w = (hr >= 9 && hr <= 19 ? 1.8 : 0.5) * (c.sub === 'scholar' || c.sub === 'wuxia_guest' ? 1.8 : 1);
    else if (sp.kind === 'martial') w = c.sub === 'wuxia_guest' ? 2.4 : 0.35;
    else if (sp.kind === 'board') w = 0.55;
    weighted.push({ type: 'spot', sp, w }); totalW += w;
  }
  // 4. เดินเล่นตามถนนทั่วไป
  weighted.push({ type: 'stroll', w: 1.6 }); totalW += 1.6;

  let r = rnd() * totalW, pick = weighted[weighted.length - 1];
  for (const item of weighted) { r -= item.w; if (r <= 0) { pick = item; break; } }

  if (pick.type === 'service') {
    c.destType = 'service'; c.destId = pick.id; c.destDoor = pick.door;
    c.path = findRoadPath(nearestRoadNode(c.x, c.z), pick.door.nodeIdx);
    c.state = 'walk';
  } else if (pick.type === 'cart') {
    const cart = pick.list[Math.floor(rnd() * pick.list.length)];
    c.destType = 'cart'; c.destPt = { x: cart.bx, z: cart.bz, lookX: cart.x, lookZ: cart.z };
    c.path = findRoadPath(nearestRoadNode(c.x, c.z), nearestRoadNode(cart.bx, cart.bz));
    c.state = 'walk';
  } else if (pick.type === 'spot') {
    c.destType = 'spot'; c.destPt = { x: pick.sp.x + (rnd() - 0.5) * 2.4, z: pick.sp.z + (rnd() - 0.5) * 2.4, lookX: pick.sp.x, lookZ: pick.sp.z };
    c.path = findRoadPath(nearestRoadNode(c.x, c.z), pick.sp.nodeIdx);
    c.state = 'walk';
  } else {
    const ni = Math.floor(rnd() * ROAD_GRAPH.length);
    c.destType = 'stroll'; c.destPt = null;
    c.path = findRoadPath(nearestRoadNode(c.x, c.z), ni);
    c.state = 'walk';
  }
}

function stepTowards(npc, tx, tz, speed, dt) {
  const dx = tx - npc.x, dz = tz - npc.z, d = Math.hypot(dx, dz);
  if (d < 0.25) return true;
  const step = Math.min(d, speed * dt);
  npc.x += (dx / d) * step; npc.z += (dz / d) * step;
  npc.ry = Math.atan2(dx, dz);
  return d - step < 0.25;
}

function updateCitizenAI(dt, hr, isFest) {
  // สัดส่วนชาวบ้านที่ออกมาเดินตามช่วงเวลา + เทศกาล + โหลด AI Chat
  let crowdRatio = 0.85;
  if (hr < 5.2 || hr >= 23.0) crowdRatio = 0.20;
  else if (hr < 7.5) crowdRatio = 0.58;
  else if (hr >= 18.0 && hr < 22.5) crowdRatio = 0.86;
  if (isFest) crowdRatio = 1.0;
  if (S.ai >= 1) crowdRatio = Math.min(1.0, crowdRatio + S.ai * 0.14);

  let activeCit = 0;
  for (const c of CIT_LIST) {
    // ถ้าอยู่นอกช่วงเวลาคึกคัก ให้ชาวบ้านบางส่วนกลับเข้าบ้านนอน (ยกเว้นจอมยุทธและช่วง AI ทำงานหนัก)
    if (c.wakeTier > crowdRatio && c.sub !== 'wuxia_guest') {
      c.vis = false; continue;
    }
    if (c.state === 'inside') {
      c.vis = false; c.timer -= dt;
      if (c.timer <= 0) {
        c.vis = true; c.state = 'exit_door';
      }
      continue;
    }
    c.vis = true; activeCit++;
    c.armPose = 'walk'; c.pitch = 0;

    if (c.state === 'idle' || c.state === 'browse') {
      c.stride = 0; c.timer -= dt;
      if (c.timer <= 0) pickCitizenDestination(c, hr, isFest);
    } else if (c.state === 'walk') {
      c.stride = 1;
      if (c.path.length > 0) {
        const nd = ROAD_GRAPH[c.path[0]];
        const ox = ((c.id % 5) - 2) * 0.42, oz = (((c.id * 3) % 5) - 2) * 0.42;
        if (stepTowards(c, nd.x + ox, nd.z + oz, c.speed, dt)) c.path.shift();
      } else if (c.destType === 'service' && c.destDoor) {
        c.state = 'enter_door';
      } else if (c.destPt) {
        if (stepTowards(c, c.destPt.x, c.destPt.z, c.speed, dt)) {
          if (c.destPt.lookX != null) c.ry = Math.atan2(c.destPt.lookX - c.x, c.destPt.lookZ - c.z);
          c.state = 'browse'; c.timer = 2.5 + rnd() * 5.0; c.stride = 0;
        }
      } else {
        c.state = 'idle'; c.timer = 0.8 + rnd() * 2.5; c.stride = 0;
      }
    } else if (c.state === 'enter_door') {
      c.stride = 1;
      if (stepTowards(c, c.destDoor.door.x, c.destDoor.door.z, c.speed * 1.1, dt)) {
        c.state = 'inside'; c.timer = 2.0 + rnd() * 3.8; c.vis = false;
      }
    } else if (c.state === 'exit_door') {
      c.stride = 1;
      if (!c.destDoor || stepTowards(c, c.destDoor.approach.x, c.destDoor.approach.z, c.speed * 1.05, dt)) {
        pickCitizenDestination(c, hr, isFest);
      }
    }
    c.y = streetY(c.x, c.z);
  }
  return activeCit;
}

// ── จอมยุทธพเนจรปีนป่ายหลังคา 8 คน ──────────────────────────────
function updateRoofWuxia(dt) {
  for (const w of ROOF_WUXIA) {
    w.vis = true; w.drawnSword = false;
    if (w.state === 'perch') {
      w.stride = 0; w.pitch = 0; w.armPose = 'hero'; w.timer -= dt;
      if (w.trail.m.visible) w.trail.m.visible = false;
      // หันมองวิวช้าๆ เหมือนกำลังเฝ้าดูยุทธภพ
      w.ry += Math.sin(TIME.value * 0.5 + w.ph) * dt * 0.25;
      if (w.timer <= 0) {
        // ถ้าตึกแชท AI (หอเทียนจี) กำลังทำงานหลายห้อง มีโอกาสเหาะลงไปเข้าหอเทียนจีด้วย!
        if (S.ai >= 1 && rnd() < clamp(0.12 + S.ai * 0.12, 0.15, 0.5)) {
          const door = SERVICE_DOORS.hero;
          w.state = 'leap_to_ai';
          w.leapData = { from: new THREE.Vector3(w.x, w.y, w.z), to: new THREE.Vector3(door.approach.x + (rnd() - 0.5) * 4, streetY(door.approach.x, door.approach.z), door.approach.z), t: 0, dur: 1.45, h: 9.5 };
          w.trail.init = false; w.trail.m.visible = true;
        } else if (rnd() < 0.22) {
          // ปีนลงถนนแล้วเดินปะปนก่อนจะปีนกำแพงขึ้นหลังคาใหม่
          w.state = 'roof_walk';
          w.walkTarget = { x: w.roof.x + (rnd() - 0.5) * Math.min(w.roof.w * 0.7, 3.2), z: w.roof.z + (rnd() - 0.5) * Math.min(w.roof.d * 0.7, 3.2) };
          w.timer = 2.0;
        } else {
          const next = pickNextRoof(w.roof, 7, 26);
          const dist = Math.hypot(next.x - w.x, next.z - w.z);
          w.roof = next; w.state = 'leap';
          w.leapData = { from: new THREE.Vector3(w.x, w.y, w.z), to: new THREE.Vector3(next.x, next.y, next.z), t: 0, dur: clamp(0.65 + dist / 18, 0.75, 1.85), h: clamp(dist * 0.28, 3.0, 10.5) };
          w.trail.init = false; w.trail.m.visible = true;
        }
      }
    } else if (w.state === 'roof_walk') {
      w.stride = 1; w.armPose = 'walk'; w.timer -= dt;
      if (stepTowards(w, w.walkTarget.x, w.walkTarget.z, 2.2, dt) || w.timer <= 0) {
        w.state = 'perch'; w.timer = 1.2 + rnd() * 3.0;
      }
    } else if (w.state === 'leap' || w.state === 'leap_to_ai') {
      const L = w.leapData; L.t += dt / L.dur;
      const t = Math.min(1, L.t), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      w.x = lerp(L.from.x, L.to.x, e);
      w.z = lerp(L.from.z, L.to.z, e);
      w.y = lerp(L.from.y, L.to.y, e) + Math.sin(Math.PI * t) * L.h;
      w.ry = Math.atan2(L.to.x - L.from.x, L.to.z - L.from.z);
      w.pitch = Math.sin(Math.PI * t) * 0.38;
      w.stride = 0.2; w.armPose = 'leap';
      stepTrail(w.trail, _p.set(w.x, w.y + 1.15, w.z));
      if (t >= 1) {
        w.pitch = 0; w.trail.m.visible = false;
        if (w.state === 'leap_to_ai') {
          w.state = 'enter_ai';
        } else {
          w.state = 'perch'; w.timer = 1.6 + rnd() * 4.2;
        }
      }
    } else if (w.state === 'enter_ai') {
      w.stride = 1; w.armPose = 'walk';
      const door = SERVICE_DOORS.hero.door;
      if (stepTowards(w, door.x, door.z, 2.6, dt)) {
        w.state = 'inside_ai'; w.timer = 2.5 + rnd() * 3.5; w.vis = false;
      }
      w.y = streetY(w.x, w.z);
    } else if (w.state === 'inside_ai') {
      w.vis = false; w.timer -= dt;
      if (w.timer <= 0) {
        w.vis = true;
        const back = pickNextRoof({ x: 0, z: 14 }, 10, 26);
        w.roof = back; w.state = 'leap';
        w.leapData = { from: new THREE.Vector3(w.x, streetY(w.x, w.z), w.z), to: new THREE.Vector3(back.x, back.y, back.z), t: 0, dur: 1.4, h: 10.0 };
        w.trail.init = false; w.trail.m.visible = true;
      }
    }
  }
}

// ── กลุ่มจอมยุทธถูกไล่ล่า 2 กลุ่ม (หนี-ไล่ + ปะทะดาบกลางหลังคา) ───
function updateChaseGroups(dt) {
  for (const grp of CHASE_GROUPS) {
    const f = grp.fugitive;
    if (grp.state === 'clash') {
      grp.clashTimer -= dt;
      f.stride = 0; f.pitch = 0; f.armPose = 'clash'; f.drawnSword = true;
      f.trail.m.visible = false;
      // หันหน้าเข้าหากลุ่มผู้ไล่ล่าและปะทะดาบมีประกายไฟ!
      grp.pursuers.forEach((p, idx) => {
        const ang = (idx - 1) * 1.15 + TIME.value * 1.4;
        const tx = f.x + Math.cos(ang) * 1.45, tz = f.z + Math.sin(ang) * 1.45;
        p.x = lerp(p.x, tx, Math.min(1, dt * 6));
        p.z = lerp(p.z, tz, Math.min(1, dt * 6));
        p.y = lerp(p.y, f.y, Math.min(1, dt * 6));
        p.ry = Math.atan2(f.x - p.x, f.z - p.z);
        p.stride = 0.4; p.pitch = 0.12; p.armPose = 'clash'; p.drawnSword = true;
        p.trail.m.visible = false;
      });
      f.ry = Math.atan2(grp.pursuers[0].x - f.x, grp.pursuers[0].z - f.z);
      if (rnd() < dt * 7.5) spawnClashSpark(f.x + (rnd() - 0.5) * 1.0, f.y + 1.15, f.z + (rnd() - 0.5) * 1.0);
      if (grp.clashTimer <= 0) {
        // จอมยุทธกระโดดหนีต่อ!
        const next = pickNextRoof(grp.curRoof, 11, 25);
        grp.from.set(f.x, f.y, f.z);
        grp.to.set(next.x, next.y, next.z);
        grp.curRoof = next;
        const d = grp.from.distanceTo(grp.to);
        grp.dur = clamp(0.75 + d / 21, 0.8, 1.55);
        grp.arcH = clamp(d * 0.28, 3.8, 10.5);
        grp.t = 0; grp.state = 'leap'; grp.leapsSinceClash = 0;
        f.trail.init = false; f.trail.m.visible = true;
        grp.pursuers.forEach((p) => { p.trail.init = false; p.trail.m.visible = true; });
      }
      continue;
    }

    // โหมดกระโดดหนีข้ามหลังคา (กลุ่มที่ 2 แวะลงตรอกถนนบ้างแล้วไต่ขึ้นหลังคาต่อ!)
    grp.t += dt / grp.dur;
    const t = Math.min(1, grp.t);
    f.x = lerp(grp.from.x, grp.to.x, t);
    f.z = lerp(grp.from.z, grp.to.z, t);
    f.y = lerp(grp.from.y, grp.to.y, t) + Math.sin(Math.PI * t) * grp.arcH;
    f.ry = Math.atan2(grp.to.x - grp.from.x, grp.to.z - grp.from.z);
    f.pitch = Math.sin(Math.PI * t) * 0.45; f.armPose = 'leap'; f.drawnSword = true;
    f.trail.m.visible = true;
    stepTrail(f.trail, _p.set(f.x, f.y + 1.15, f.z));

    // ผู้ไล่ล่า 3 คนกระโดดตามติดเป็นขบวน (lag เล็กน้อยตามลำดับ)
    grp.pursuers.forEach((p, idx) => {
      const lag = (idx + 1) * 0.16;
      const pt = clamp(t - lag, 0, 1);
      const sx = (idx - 1) * 0.9;
      const perpX = -Math.cos(f.ry) * sx, perpZ = Math.sin(f.ry) * sx;
      p.x = lerp(grp.from.x, grp.to.x, pt) + perpX;
      p.z = lerp(grp.from.z, grp.to.z, pt) + perpZ;
      p.y = lerp(grp.from.y, grp.to.y, pt) + Math.sin(Math.PI * pt) * (grp.arcH * 0.92);
      p.ry = f.ry; p.pitch = Math.sin(Math.PI * pt) * 0.42; p.armPose = 'leap'; p.drawnSword = true;
      p.trail.m.visible = pt > 0.04 && pt < 0.98;
      if (p.trail.m.visible) stepTrail(p.trail, _p.set(p.x, p.y + 1.1, p.z));
    });

    if (t >= 1) {
      grp.leapsSinceClash++;
      if (grp.leapsSinceClash >= 3 && rnd() < 0.55) {
        grp.state = 'clash'; grp.clashTimer = 1.6 + rnd() * 1.0;
      } else {
        let next = pickNextRoof(grp.curRoof, 10, 25);
        // กลุ่มที่ 2 สลับลงตรอกถนนบ้างให้ดูเหมือนไล่ล่าทะลุตรอกและหลังคา
        if (!grp.isRoofOnly && grp.leapsSinceClash % 2 === 1 && rnd() < 0.45) {
          const rn = ROAD_GRAPH[nearestRoadNode(f.x, f.z)];
          next = { x: rn.x + (rnd() - 0.5) * 2, z: rn.z + (rnd() - 0.5) * 2, y: streetY(rn.x, rn.z) };
        }
        grp.from.set(f.x, f.y, f.z);
        grp.to.set(next.x, next.y, next.z);
        grp.curRoof = next;
        const d = grp.from.distanceTo(grp.to);
        grp.dur = clamp(0.7 + d / 21, 0.78, 1.55);
        grp.arcH = clamp(d * 0.26, 3.2, 10.0);
        grp.t = 0;
      }
    }
  }
}

// ── ทหารเวรยามลาดตระเวน 2 หน่วย + องครักษ์ป้อมวาฮิด ──────────────
function updateGuards(dt) {
  // 1. หน่วยลาดตระเวน 2 หน่วย (เดินแถวเป็นระเบียบ + ถ้ามีตึกไฟไหม้จะรีบเดินไปตรวจ!)
  const alertB = Object.values(buildings).find((b) => b.status === 'down' || b.drill);
  for (const sq of PATROL_SQUADS) {
    if (sq.pause > 0) {
      sq.pause -= dt;
      sq.members.forEach((m) => { m.stride = 0; m.armPose = 'guard'; });
      continue;
    }
    let tx, tz;
    if (sq.idx === 1 && alertB && SERVICE_DOORS[alertB.id]) {
      tx = SERVICE_DOORS[alertB.id].approach.x; tz = SERVICE_DOORS[alertB.id].approach.z;
    } else {
      const nd = ROAD_GRAPH[sq.route[sq.wp]];
      tx = nd.x; tz = nd.z;
    }
    const dx = tx - sq.x, dz = tz - sq.z, d = Math.hypot(dx, dz);
    const spd = (sq.idx === 1 && alertB) ? 3.2 : 1.95;
    if (d < 0.45) {
      if (!(sq.idx === 1 && alertB)) {
        sq.wp = (sq.wp + 1) % sq.route.length;
        if (sq.wp % 4 === 0) sq.pause = 2.2; // หยุดตรวจการณ์ตามจุดสำคัญ
      } else {
        sq.members.forEach((m) => { m.stride = 0; m.armPose = 'guard'; });
        continue;
      }
    } else {
      sq.x += (dx / d) * Math.min(d, spd * dt);
      sq.z += (dz / d) * Math.min(d, spd * dt);
      sq.ry = Math.atan2(dx, dz);
    }
    const fwdX = Math.sin(sq.ry), fwdZ = Math.cos(sq.ry);
    const sideX = Math.cos(sq.ry), sideZ = -Math.sin(sq.ry);
    // จัดรูปขบวน: หัวหน้าหน่วยนำหน้า 1 คน ตามด้วยทหารหอก 3 นาย
    const form = [[0, 0.7], [-0.55, -0.35], [0.55, -0.35], [0, -1.25]];
    sq.members.forEach((m, i) => {
      const [fx, fz] = form[i];
      m.x = sq.x + sideX * fx + fwdX * fz;
      m.z = sq.z + sideZ * fx + fwdZ * fz;
      m.y = streetY(m.x, m.z);
      m.ry = sq.ry; m.stride = 1; m.armPose = 'guard';
    });
  }

  // 2. องครักษ์ป้อมวาฮิดและทหารยามประตูเมือง
  for (const g of GARRISON_GUARDS) {
    g.armPose = 'guard';
    if (g.pace) {
      g.paceT += g.paceDir * dt * 0.08;
      if (g.paceT >= 1) { g.paceT = 1; g.paceDir = -1; }
      if (g.paceT <= 0) { g.paceT = 0; g.paceDir = 1; }
      const nx = lerp(g.pace.x0, g.pace.x1, g.paceT), nz = lerp(g.pace.z0, g.pace.z1, g.paceT);
      g.ry = Math.atan2((g.pace.x1 - g.pace.x0) * g.paceDir, (g.pace.z1 - g.pace.z0) * g.paceDir);
      g.x = nx; g.z = nz;
      g.y = g.fixedY != null ? g.fixedY : streetY(g.x, g.z);
      g.stride = 0.75;
    } else {
      g.stride = 0;
    }
  }
}

// ════════════════════════════════════════════════════════════════
//  เรนเดอร์เมทริกซ์ชิ้นส่วนร่างกายทั้งหมดของ NPC ลง InstancedMesh
// ════════════════════════════════════════════════════════════════
function composePart(mesh, idx, x, y, z, rx, ry, rz, sx, sy, sz) {
  _p.set(x, y, z);
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  _mat.compose(_p, _q, _s);
  mesh.setMatrixAt(idx, _mat);
}

let _npcCrowdSummary = '';
function updateLivingCity(dt, t) {
  const mins = S.mins ?? 720, hr = mins / 60;
  const isFest = FEST.value > 0.5;
  const isNight = NIGHT.value > 0.35;
  const isRainOrNoon = (rainU.uRain.value > 0.15) || (hr >= 11 && hr <= 14.5);

  const openCarts = updateStreetCarts(mins);
  const activeCit = updateCitizenAI(dt, hr, isFest);
  // แม่ค้า/พ่อค้ารถเข็น แสดงเฉพาะตอนรถเข็นเปิด
  for (const v of VENDOR_LIST) {
    v.vis = v.cart.isOpen;
    v.stride = 0; v.armPose = 'vendor';
    v.y = streetY(v.x, v.z);
  }
  updateRoofWuxia(dt);
  updateChaseGroups(dt);
  updateGuards(dt);

  // อัปเดตประกายไฟปะทะดาบ
  for (let i = CLASH_SPARKS.length - 1; i >= 0; i--) {
    const sp = CLASH_SPARKS[i]; sp.t += dt;
    sp.m.position.x += sp.vx * dt; sp.m.position.y += sp.vy * dt; sp.m.position.z += sp.vz * dt;
    sp.vy -= 9 * dt;
    sp.m.scale.setScalar(Math.max(0.01, 1 - sp.t * 2.4));
    sp.m.material.opacity = Math.max(0, 1 - sp.t * 2.6);
    if (sp.t > 0.4) { scene.remove(sp.m); sp.m.geometry.dispose(); sp.m.material.dispose(); CLASH_SPARKS.splice(i, 1); }
  }

  // เขียน transform ของชิ้นส่วนร่างกายทุกคนลง InstancedMesh
  for (let i = 0; i < NPCS.length; i++) {
    const n = NPCS[i];
    if (!n.vis) {
      IM.head.setMatrixAt(i, _mZero); IM.torso.setMatrixAt(i, _mZero); IM.skirt.setMatrixAt(i, _mZero);
      IM.legL.setMatrixAt(i, _mZero); IM.legR.setMatrixAt(i, _mZero);
      IM.armL.setMatrixAt(i, _mZero); IM.armR.setMatrixAt(i, _mZero);
      IM.hatDouli.setMatrixAt(i, _mZero); IM.hatHelmet.setMatrixAt(i, _mZero); IM.hatBun.setMatrixAt(i, _mZero);
      IM.hatMaiden.setMatrixAt(i, _mZero); IM.hatCap.setMatrixAt(i, _mZero);
      IM.sword.setMatrixAt(i, _mZero); IM.spear.setMatrixAt(i, _mZero); IM.cape.setMatrixAt(i, _mZero);
      IM.pole.setMatrixAt(i, _mZero); IM.umbrella.setMatrixAt(i, _mZero); IM.lantern.setMatrixAt(i, _mZero);
      continue;
    }
    const sc = n.scale;
    const cyc = t * (n.speed * 4.4) + n.ph;
    const sw = n.stride > 0.05 ? Math.sin(cyc) * 0.58 * n.stride : 0;
    const bob = n.stride > 0.05 ? Math.abs(Math.sin(cyc)) * 0.055 * sc : Math.sin(t * 2.2 + n.ph) * 0.012 * sc;
    const sn = Math.sin(n.ry), cs = Math.cos(n.ry);
    const rx = cs, rz = -sn; // เวกเตอร์ด้านขวาของตัวละคร

    const bx = n.x, by = n.y + bob, bz = n.z;
    // ลำตัว & ศีรษะ
    composePart(IM.torso, i, bx, by + 0.84 * sc, bz, n.pitch, n.ry, 0, sc, sc, sc);
    composePart(IM.head, i, bx + sn * n.pitch * 0.25 * sc, by + 1.30 * sc, bz + cs * n.pitch * 0.25 * sc, n.pitch * 0.4, n.ry, 0, sc, sc, sc);
    // กระโปรง/ชายเสื้อยาว (เฉพาะคนใส่ชุดยาว)
    if (n.skirt) composePart(IM.skirt, i, bx, by + 0.42 * sc, bz, n.pitch * 0.5, n.ry, 0, sc, sc, sc);
    else IM.skirt.setMatrixAt(i, _mZero);

    // ขาซ้าย-ขวา (แกว่งสลับจังหวะก้าว หรือหดขากลางอากาศตอนกระโดดวิชาตัวเบา)
    const lLegRx = n.armPose === 'leap' ? -0.55 : sw;
    const rLegRx = n.armPose === 'leap' ? 0.48 : -sw;
    const hipY = by + 0.58 * sc, hipW = 0.105 * sc;
    composePart(IM.legL, i, bx - rx * hipW, hipY, bz - rz * hipW, lLegRx, n.ry, 0, sc, sc, sc);
    composePart(IM.legR, i, bx + rx * hipW, hipY, bz + rz * hipW, rLegRx, n.ry, 0, sc, sc, sc);

    // แขนซ้าย-ขวา (ปรับท่าตามอาชีพ: เดิน / ทหารถือหอก / จอมยุทธกระโดด / ปะทะดาบ / หาบของ / แม่ค้ากวักมือ)
    const shY = by + 1.08 * sc, shW = 0.23 * sc;
    let lArmRx = -sw * 0.85, rArmRx = sw * 0.85, lArmRz = 0.12, rArmRz = -0.12;
    if (n.armPose === 'leap') { lArmRx = -0.4; rArmRx = -0.4; lArmRz = 0.85; rArmRz = -0.85; }
    else if (n.armPose === 'clash') { rArmRx = -1.2 + Math.sin(t * 20 + n.ph) * 0.75; lArmRx = -0.5; rArmRz = -0.35; }
    else if (n.armPose === 'guard') { rArmRx = -0.55; lArmRx = -sw * 0.4; }
    else if (n.armPose === 'vendor') { rArmRx = -0.65 + Math.sin(t * 4.5 + n.ph) * 0.25; lArmRx = -0.25; }
    else if (n.pole) { lArmRx = -0.7; rArmRx = -0.7; lArmRz = 0.35; rArmRz = -0.35; }
    else if (n.armPose === 'hero') { lArmRx = -0.2; rArmRx = -0.35; }
    composePart(IM.armL, i, bx - rx * shW, shY, bz - rz * shW, lArmRx, n.ry, lArmRz, sc, sc, sc);
    composePart(IM.armR, i, bx + rx * shW, shY, bz + rz * shW, rArmRx, n.ry, rArmRz, sc, sc, sc);

    // ทรงผม / หมวก (เลือกแสดงเฉพาะ 1 แบบของคนคนนั้น)
    const hx = bx + sn * n.pitch * 0.25 * sc, hy = by + 1.32 * sc, hz = bz + cs * n.pitch * 0.25 * sc;
    IM.hatDouli.setMatrixAt(i, _mZero); IM.hatHelmet.setMatrixAt(i, _mZero); IM.hatBun.setMatrixAt(i, _mZero);
    IM.hatMaiden.setMatrixAt(i, _mZero); IM.hatCap.setMatrixAt(i, _mZero);
    if (n.hat === 'douli') composePart(IM.hatDouli, i, hx, hy + 0.16 * sc, hz, n.pitch * 0.3, n.ry, 0, sc, sc, sc);
    else if (n.hat === 'helmet') composePart(IM.hatHelmet, i, hx, hy + 0.04 * sc, hz, n.pitch * 0.3, n.ry, 0, sc, sc, sc);
    else if (n.hat === 'bun') composePart(IM.hatBun, i, hx, hy + 0.02 * sc, hz, n.pitch * 0.3, n.ry, 0, sc, sc, sc);
    else if (n.hat === 'maiden') composePart(IM.hatMaiden, i, hx, hy + 0.02 * sc, hz, n.pitch * 0.3, n.ry, 0, sc, sc, sc);
    else composePart(IM.hatCap, i, hx, hy + 0.11 * sc, hz, n.pitch * 0.3, n.ry, 0, sc, sc, sc);

    // อาวุธและอุปกรณ์
    if (n.sword) {
      if (n.drawnSword) {
        const swing = n.armPose === 'clash' ? Math.sin(t * 20 + n.ph) * 0.8 : 0.25;
        composePart(IM.sword, i, bx + rx * 0.32 * sc + sn * 0.42 * sc, by + 0.98 * sc, bz + rz * 0.32 * sc + cs * 0.42 * sc, 1.15 + swing, n.ry, -0.25, sc, sc, sc);
      } else {
        composePart(IM.sword, i, bx - sn * 0.20 * sc, by + 0.96 * sc, bz - cs * 0.20 * sc, n.pitch, n.ry, 0.55, sc, sc, sc);
      }
    } else IM.sword.setMatrixAt(i, _mZero);

    if (n.spear) {
      composePart(IM.spear, i, bx + rx * 0.27 * sc + sn * 0.16 * sc, by + 0.45 * sc, bz + rz * 0.27 * sc + cs * 0.16 * sc, 0.08, n.ry, 0, sc, sc, sc);
    } else IM.spear.setMatrixAt(i, _mZero);

    if (n.cape) {
      const flutter = 0.24 + (n.armPose === 'leap' ? 0.55 : WIND.value * 0.18) + Math.sin(t * 7 + n.ph) * 0.08;
      composePart(IM.cape, i, bx - sn * 0.21 * sc, by + 0.72 * sc, bz - cs * 0.21 * sc, flutter + n.pitch * 0.5, n.ry, 0, sc, sc, sc);
    } else IM.cape.setMatrixAt(i, _mZero);

    if (n.pole) {
      composePart(IM.pole, i, bx, by + 1.14 * sc, bz, 0, n.ry + Math.PI / 2, 0, sc, sc, sc);
    } else IM.pole.setMatrixAt(i, _mZero);

    if (n.umbrella && isRainOrNoon && !isNight) {
      composePart(IM.umbrella, i, bx + rx * 0.16 * sc, by + 1.72 * sc, bz + rz * 0.16 * sc, 0.08, n.ry, -0.06, sc, sc, sc);
    } else IM.umbrella.setMatrixAt(i, _mZero);

    if ((n.nightLantern || isFest) && isNight && !n.pole && n.armPose !== 'leap' && n.armPose !== 'clash') {
      composePart(IM.lantern, i, bx - rx * 0.30 * sc + sn * 0.24 * sc, by + 0.78 * sc, bz - rz * 0.30 * sc + cs * 0.24 * sc, 0, n.ry, 0, sc, sc, sc);
    } else IM.lantern.setMatrixAt(i, _mZero);
  }

  for (const m of Object.values(IM)) m.instanceMatrix.needsUpdate = true;
  const mood = isFest ? '🏮 เทศกาล' : (hr < 5.2 || hr >= 23) ? '🌙 ยามดึก' : (hr >= 17.5) ? '🏮 ตลาดค่ำ' : (hr < 11) ? '🌅 ตลาดเช้า' : '☀️ คึกคัก';
  _npcCrowdSummary = `${mood} · 👥 ${activeCit + openCarts} · ⚔️ ${NUM_ROOF_WUXIA} · 💨 2 กลุ่ม · 🛡️ 20`;
}
