import * as THREE from 'three';

// SketchDrive v2 game layer: finger-drawn ink roads, collectible stars,
// drift skid marks and comic "POW!" popups. All objects live in the
// worldGroup local space (table top = y 0) so they ride along in Camera AR.

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// ==================== DRAWN INK ROAD ====================

function resample(points, spacing) {
  if (points.length < 2) return points.slice();
  const out = [{ x: points[0].x, z: points[0].z }];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    let t = spacing - carry;
    while (t <= seg) {
      const k = t / seg;
      out.push({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k });
      t += spacing;
    }
    carry = seg - (t - spacing);
  }
  const last = points[points.length - 1];
  if (Math.hypot(last.x - out[out.length - 1].x, last.z - out[out.length - 1].z) > spacing * 0.35) {
    out.push({ x: last.x, z: last.z });
  }
  return out;
}

function chaikin(points, loop, iterations = 2) {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    const n = pts.length;
    if (n < 3) return pts;
    const next = loop ? [] : [pts[0]];
    const segs = loop ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      next.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    if (!loop) next.push(pts[n - 1]);
    pts = next;
  }
  return pts;
}

function makeRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3A3D46';
  ctx.fillRect(0, 0, 128, 64);
  // Comic halftone grit
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 4; y < 64; y += 9) {
    for (let x = (y % 2) * 4; x < 128; x += 9) {
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Dashed yellow centre line (u runs along the road length)
  ctx.fillStyle = '#FFC81E';
  ctx.fillRect(10, 28, 64, 8);
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 28, 64, 8);
  // Paper-white kerb edges
  ctx.fillStyle = '#FFFDF5';
  ctx.fillRect(0, 0, 128, 5);
  ctx.fillRect(0, 59, 128, 5);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCheckerTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 16;
  const ctx = c.getContext('2d');
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 2; y++) {
      ctx.fillStyle = (x + y) % 2 ? '#141414' : '#FFFDF5';
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

/** Build a flat ribbon along a polyline (XZ), u = distance along road. */
function buildRibbon(points, halfWidth, y, loop, uScale) {
  const n = points.length;
  const pos = new Float32Array(n * 2 * 3 + (loop ? 6 : 0));
  const uv = new Float32Array(n * 2 * 2 + (loop ? 4 : 0));
  const idx = [];
  let dist = 0;
  const count = loop ? n + 1 : n;
  for (let k = 0; k < count; k++) {
    const i = k % n;
    const p = points[i];
    const prev = points[loop ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = points[loop ? (i + 1) % n : Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const nx = -tz;
    const nz = tx;
    if (k > 0) {
      const q = points[(k - 1) % n];
      dist += Math.hypot(p.x - q.x, p.z - q.z);
    }
    const o = k * 6;
    pos[o] = p.x + nx * halfWidth;
    pos[o + 1] = y;
    pos[o + 2] = p.z + nz * halfWidth;
    pos[o + 3] = p.x - nx * halfWidth;
    pos[o + 4] = y;
    pos[o + 5] = p.z - nz * halfWidth;
    const u = dist * uScale;
    uv[k * 4] = u;
    uv[k * 4 + 1] = 1;
    uv[k * 4 + 2] = u;
    uv[k * 4 + 3] = 0;
    if (k > 0) {
      const a = (k - 1) * 2;
      const b = k * 2;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export class DrawnRoad {
  constructor(parent, bounds) {
    this.parent = parent;
    this.bounds = bounds;
    this.group = new THREE.Group();
    this.group.name = 'drawn-road';
    parent.add(this.group);

    this.roadTex = makeRoadTexture();
    this.checkerTex = makeCheckerTexture();
    this.inkMat = new THREE.MeshBasicMaterial({
      color: 0x141414,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.roadMat = new THREE.MeshBasicMaterial({
      map: this.roadTex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.checkerMat = new THREE.MeshBasicMaterial({
      map: this.checkerTex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.rawPoints = [];
    this.points = null;
    this.loop = false;
    this.drawing = false;
    this._meshes = [];
    this._dirty = false;
  }

  _clamp(p) {
    const bx = this.bounds.x - 0.55;
    const bz = this.bounds.z - 0.55;
    return { x: clamp(p.x, -bx, bx), z: clamp(p.z, -bz, bz) };
  }

  begin(p) {
    this.clear();
    this.drawing = true;
    this.rawPoints = [this._clamp(p)];
  }

  add(p) {
    if (!this.drawing) return;
    const q = this._clamp(p);
    const last = this.rawPoints[this.rawPoints.length - 1];
    if (Math.hypot(q.x - last.x, q.z - last.z) < 0.08) return;
    this.rawPoints.push(q);
    this._dirty = true;
  }

  /** Finalize the stroke. Returns { points, loop, length } or null when too short. */
  finish() {
    this.drawing = false;
    const raw = this.rawPoints;
    let len = 0;
    for (let i = 1; i < raw.length; i++) len += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z);
    if (raw.length < 3 || len < 1.2) {
      this.clear();
      return null;
    }
    const first = raw[0];
    const last = raw[raw.length - 1];
    const loop = len > 4 && Math.hypot(first.x - last.x, first.z - last.z) < Math.max(0.9, len * 0.08);
    let pts = resample(raw, 0.22);
    if (loop && pts.length > 3) pts.pop();
    pts = chaikin(pts, loop, 2);
    pts = resample(loop ? pts.concat([pts[0]]) : pts, 0.2);
    if (loop && pts.length > 3) pts.pop();
    this.points = pts;
    this.loop = loop;
    this._rebuild(pts, loop, true);
    return { points: pts, loop, length: len };
  }

  clear() {
    for (const m of this._meshes) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this._meshes = [];
    this.points = null;
    this.loop = false;
    this.rawPoints = [];
    this.drawing = false;
  }

  hasRoad() {
    return Boolean(this.points && this.points.length > 1);
  }

  _rebuild(pts, loop, final) {
    for (const m of this._meshes) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this._meshes = [];
    if (pts.length < 2) return;
    const ink = new THREE.Mesh(buildRibbon(pts, 0.36, 0.006, loop, 1), this.inkMat);
    const road = new THREE.Mesh(buildRibbon(pts, 0.29, 0.01, loop, 1.6), this.roadMat);
    ink.receiveShadow = true;
    road.receiveShadow = true;
    ink.renderOrder = 1;
    road.renderOrder = 2;
    this._meshes.push(ink, road);

    if (final) {
      // Start / finish line: a short checker strip across the road at point 0.
      const a = pts[0];
      const b = pts[1];
      const dir = Math.atan2(-(b.z - a.z), b.x - a.x);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.6), this.checkerMat);
      strip.rotation.x = -Math.PI / 2;
      strip.rotation.z = dir;
      strip.position.set(a.x, 0.014, a.z);
      strip.renderOrder = 3;
      this._meshes.push(strip);
      if (!loop) {
        const z = pts[pts.length - 1];
        const y = pts[pts.length - 2];
        const end = strip.clone();
        end.geometry = new THREE.PlaneGeometry(0.18, 0.6);
        end.rotation.z = Math.atan2(-(z.z - y.z), z.x - y.x);
        end.position.set(z.x, 0.014, z.z);
        this._meshes.push(end);
      }
    }
    for (const m of this._meshes) this.group.add(m);
  }

  /** Live preview while the finger is still drawing (throttled by caller frame). */
  update() {
    if (this.drawing && this._dirty) {
      this._dirty = false;
      this._rebuild(this.rawPoints, false, false);
    }
  }

  dispose() {
    this.clear();
    this.parent.remove(this.group);
    this.roadTex.dispose();
    this.checkerTex.dispose();
    this.inkMat.dispose();
    this.roadMat.dispose();
    this.checkerMat.dispose();
  }
}

// ==================== COLLECTIBLE STARS ====================

function makeStarGeometry() {
  const shape = new THREE.Shape();
  const spikes = 5;
  for (let i = 0; i <= spikes * 2; i++) {
    const r = i % 2 === 0 ? 0.2 : 0.09;
    const a = (i / (spikes * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

export class StarField {
  constructor(parent, bounds) {
    this.parent = parent;
    this.bounds = bounds;
    this.group = new THREE.Group();
    this.group.name = 'star-field';
    parent.add(this.group);
    this.geo = makeStarGeometry();
    this.mat = new THREE.MeshToonMaterial({ color: 0xFFC81E, emissive: 0x6B4A00, emissiveIntensity: 0.35 });
    this.inkMat = new THREE.MeshBasicMaterial({ color: 0x141414, side: THREE.BackSide });
    this.stars = [];
    this.active = false;
    this._time = 0;
    this._respawnQueue = [];
  }

  _makeStar() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(this.geo, this.mat);
    body.castShadow = true;
    const ink = new THREE.Mesh(this.geo, this.inkMat);
    ink.scale.setScalar(1.14);
    g.add(body, ink);
    this.group.add(g);
    return { mesh: g, x: 0, z: 0, alive: false, pop: 0, phase: Math.random() * 6 };
  }

  _place(star, x, z) {
    star.x = x;
    star.z = z;
    star.alive = true;
    star.pop = 0;
    star.mesh.visible = true;
    star.mesh.scale.setScalar(0.01);
    star.mesh.position.set(x, 0.42, z);
  }

  _randomSpot(avoidX, avoidZ) {
    const bx = this.bounds.x - 0.8;
    const bz = this.bounds.z - 0.8;
    for (let tries = 0; tries < 12; tries++) {
      const x = (Math.random() * 2 - 1) * bx;
      const z = (Math.random() * 2 - 1) * bz;
      if (Math.hypot(x - avoidX, z - avoidZ) > 1.6) return { x, z };
    }
    return { x: (Math.random() * 2 - 1) * bx, z: (Math.random() * 2 - 1) * bz };
  }

  /** Scatter stars around the table, or along a drawn road when points are given. */
  start(count = 8, roadPoints = null, carX = 0, carZ = 0) {
    this.active = true;
    this._respawnQueue = [];
    while (this.stars.length < count) this.stars.push(this._makeStar());
    this.stars.forEach((s, i) => {
      if (i >= count) {
        s.alive = false;
        s.mesh.visible = false;
        return;
      }
      let spot;
      if (roadPoints && roadPoints.length > count) {
        const p = roadPoints[Math.floor(((i + 0.5) / count) * roadPoints.length)];
        spot = { x: p.x, z: p.z };
      } else {
        spot = this._randomSpot(carX, carZ);
      }
      this._place(s, spot.x, spot.z);
      s.pop = -i * 0.06; // staggered pop-in
    });
  }

  stop() {
    this.active = false;
    for (const s of this.stars) {
      s.alive = false;
      s.mesh.visible = false;
    }
    this._respawnQueue = [];
  }

  /** Returns an array of collected stars [{x,z}] this frame. */
  update(dt, carX, carY, carZ, roadPoints = null) {
    if (!this.active) return [];
    this._time += dt;
    const got = [];
    for (const s of this.stars) {
      if (!s.alive) continue;
      s.pop = Math.min(1, s.pop + dt * 3.2);
      const appear = s.pop <= 0 ? 0.01 : 1 + Math.sin(Math.min(1, s.pop) * Math.PI) * 0.35;
      s.mesh.scale.setScalar(Math.max(0.01, s.pop > 0 ? appear * Math.min(1, s.pop * 2) : 0.01));
      s.mesh.rotation.y += dt * 2.6;
      s.mesh.position.y = 0.42 + Math.sin(this._time * 3 + s.phase) * 0.07;
      const d = Math.hypot(s.x - carX, s.z - carZ);
      if (s.pop > 0.3 && d < 0.62 && carY < 1.4) {
        s.alive = false;
        s.mesh.visible = false;
        got.push({ x: s.x, z: s.z });
        this._respawnQueue.push({ star: s, t: 1.6 + Math.random() * 1.4 });
      }
    }
    for (let i = this._respawnQueue.length - 1; i >= 0; i--) {
      const q = this._respawnQueue[i];
      q.t -= dt;
      if (q.t <= 0) {
        let spot;
        if (roadPoints && roadPoints.length > 4) {
          const p = roadPoints[Math.floor(Math.random() * roadPoints.length)];
          spot = Math.hypot(p.x - carX, p.z - carZ) > 1.4 ? p : this._randomSpot(carX, carZ);
        } else {
          spot = this._randomSpot(carX, carZ);
        }
        this._place(q.star, spot.x, spot.z);
        this._respawnQueue.splice(i, 1);
      }
    }
    return got;
  }

  dispose() {
    this.stop();
    this.parent.remove(this.group);
    this.geo.dispose();
    this.mat.dispose();
    this.inkMat.dispose();
  }
}

// ==================== INK SKID MARKS ====================

export class SkidMarks {
  constructor(parent, capacity = 260) {
    this.parent = parent;
    this.capacity = capacity;
    this.geo = new THREE.PlaneGeometry(0.2, 0.11);
    this.geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({
      color: 0x141414,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.count = 0;
    parent.add(this.mesh);
    this.marks = [];
    this._cursor = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._last = new Map();
  }

  /** Lay a mark at local (x,z) facing yaw; key = wheel id to bridge gaps between marks. */
  emit(key, x, z, yaw, strength = 1) {
    const prev = this._last.get(key);
    if (prev && Math.hypot(prev.x - x, prev.z - z) < 0.09) return;
    this._last.set(key, { x, z });
    const i = this._cursor;
    this._cursor = (this._cursor + 1) % this.capacity;
    this.marks[i] = { x, z, yaw, life: 0, max: 4.5, w: clamp(strength, 0.4, 1.2) };
    this.mesh.count = Math.max(this.mesh.count, i + 1);
  }

  breakTrail() {
    this._last.clear();
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.marks.length; i++) {
      const m = this.marks[i];
      if (!m) continue;
      m.life += dt;
      const fade = clamp(1 - (m.life - (m.max - 1.2)) / 1.2, 0, 1);
      this._q.setFromAxisAngle(this._up, m.yaw);
      this._s.set(1, 1, m.w * fade + 0.0001);
      this._p.set(m.x, 0.012, m.z);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
      if (m.life >= m.max) this.marks[i] = null;
      any = true;
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.marks = [];
    this.mesh.count = 0;
    this._cursor = 0;
    this._last.clear();
  }
}

// ==================== COMIC POPUPS (DOM) ====================

export class ComicPopups {
  constructor(container, camera, canvas) {
    this.container = container;
    this.camera = camera;
    this.canvas = canvas;
    this._v = new THREE.Vector3();
  }

  pop(text, worldPos, variant = '') {
    const rect = this.canvas.getBoundingClientRect();
    let x = rect.width * 0.5;
    let y = rect.height * 0.4;
    if (worldPos) {
      this._v.copy(worldPos).project(this.camera);
      if (this._v.z < 1) {
        x = (this._v.x * 0.5 + 0.5) * rect.width;
        y = (-this._v.y * 0.5 + 0.5) * rect.height;
      }
    }
    const el = document.createElement('div');
    el.className = 'comic-pop' + (variant ? ' ' + variant : '');
    el.textContent = text;
    el.style.left = `${clamp(x, 60, rect.width - 60)}px`;
    el.style.top = `${clamp(y - 40, 90, rect.height - 160)}px`;
    el.style.setProperty('--tilt', `${(Math.random() * 14 - 7).toFixed(1)}deg`);
    this.container.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }
}
