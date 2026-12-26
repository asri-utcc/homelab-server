// Instanced quad & ribbon batches for the isometric renderer.
// One draw call per texture: sprites, cast shadows, contact shadows, rings, particles, beams.
import * as THREE from '../../vendor/three/three.module.min.js';

const QUAD_VS = /* glsl */`
attribute vec3 iPos;
attribute vec3 iSize;   // width, height, rotation
attribute vec4 iColor;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec2 uShear;    // x: horizontal shear per unit height, y: vertical squash
uniform vec2 uUvMin;
uniform vec2 uUvMax;
uniform float uTime;
uniform float uSway;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vUv = mix(uUvMin, uUvMax, uv);
  vColor = iColor;
  vec2 l = position.xy * iSize.xy;
  float rot = iSize.z;
  if (uSway > 0.0) {
    float ph = iPos.x * 0.043 + iPos.z * 0.061;
    rot += uSway * (sin(uTime * 1.6 + ph) + 0.35 * sin(uTime * 3.7 + ph * 2.1)) * clamp(position.y * 1.4, 0.0, 1.0);
  }
  float c = cos(rot), s = sin(rot);
  l = vec2(c * l.x - s * l.y, s * l.x + c * l.y);
  l.x += uShear.x * l.y;
  l.y *= uShear.y;
  vec3 p = iPos + uRight * l.x + uUp * l.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const QUAD_FS = /* glsl */`
uniform sampler2D map;
uniform float uAlphaTest;
uniform float uDesat;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vColor.a;
  if (a < uAlphaTest) discard;
  vec3 rgb = t.rgb;
  if (uDesat > 0.0) {
    float l = dot(rgb, vec3(0.299, 0.587, 0.114));
    rgb = mix(rgb, vec3(l), uDesat * (1.0 - clamp((vColor.r - 0.45) * 2.0, 0.0, 1.0)));
  }
  gl_FragColor = vec4(rgb * vColor.rgb, a);
}`;

const BLENDS = {
  normal: THREE.NormalBlending,
  additive: THREE.AdditiveBlending,
  multiply: THREE.MultiplyBlending
};

export class QuadBatch {
  /**
   * @param {object} o
   * @param {THREE.Texture} o.texture
   * @param {number[]} [o.anchor] normalized [x, y-from-bottom] of the quad origin
   * @param {'camera'|'ground'} [o.orient]
   */
  constructor(o) {
    this.capacity = o.capacity || 128;
    this.anchor = o.anchor || [0.5, 0.5];
    this.n = 0;
    this.dirty = true;
    this.uniforms = {
      map: { value: o.texture },
      uRight: { value: new THREE.Vector3(1, 0, 0) },
      uUp: { value: new THREE.Vector3(0, 0, -1) },
      uShear: { value: new THREE.Vector2(o.shear ? o.shear[0] : 0, o.shear ? o.shear[1] : 1) },
      uUvMin: { value: new THREE.Vector2(...(o.uvMin || [0, 0])) },
      uUvMax: { value: new THREE.Vector2(...(o.uvMax || [1, 1])) },
      uAlphaTest: { value: o.alphaTest ?? 0.004 },
      uTime: { value: 0 },
      uSway: { value: o.sway || 0 },
      uDesat: { value: o.desat || 0 }
    };
    this.orient = o.orient || 'camera';
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: QUAD_VS,
      fragmentShader: QUAD_FS,
      transparent: true,
      depthTest: o.depthTest ?? false,
      depthWrite: o.depthWrite ?? false,
      blending: BLENDS[o.blending || 'normal'],
      side: THREE.DoubleSide
    });
    this._alloc(this.capacity);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = o.renderOrder || 0;
  }

  _alloc(cap) {
    const [ax, ay] = this.anchor;
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      -ax, -ay, 0, 1 - ax, -ay, 0, 1 - ax, 1 - ay, 0, -ax, 1 - ay, 0
    ], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    const oldPos = this.iPos, oldSize = this.iSize, oldCol = this.iColor;
    this.iPos = new Float32Array(cap * 3);
    this.iSize = new Float32Array(cap * 3);
    this.iColor = new Float32Array(cap * 4);
    if (oldPos) {
      this.iPos.set(oldPos.subarray(0, Math.min(oldPos.length, this.iPos.length)));
      this.iSize.set(oldSize.subarray(0, Math.min(oldSize.length, this.iSize.length)));
      this.iColor.set(oldCol.subarray(0, Math.min(oldCol.length, this.iColor.length)));
    }
    this.aPos = new THREE.InstancedBufferAttribute(this.iPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.InstancedBufferAttribute(this.iSize, 3).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.InstancedBufferAttribute(this.iColor, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos);
    g.setAttribute('iSize', this.aSize);
    g.setAttribute('iColor', this.aColor);
    g.instanceCount = 0;
    if (this.geometry) {
      this.geometry.dispose();
      if (this.mesh) this.mesh.geometry = g;
    }
    this.geometry = g;
    this.capacity = cap;
  }

  setView(right, up) {
    if (this.orient === 'camera') {
      this.uniforms.uRight.value.copy(right);
      this.uniforms.uUp.value.copy(up);
    }
  }

  reset() {
    this.n = 0;
    this.dirty = true;
  }

  add(x, y, z, w, h, rot = 0, r = 1, g = 1, b = 1, a = 1) {
    if (this.n >= this.capacity) this._alloc(Math.ceil(this.capacity * 1.6) + 16);
    const i = this.n++;
    const p = i * 3;
    this.iPos[p] = x; this.iPos[p + 1] = y; this.iPos[p + 2] = z;
    this.iSize[p] = w; this.iSize[p + 1] = h; this.iSize[p + 2] = rot;
    const c = i * 4;
    this.iColor[c] = r; this.iColor[c + 1] = g; this.iColor[c + 2] = b; this.iColor[c + 3] = a;
    return i;
  }

  setColor(i, r, g, b, a = 1) {
    const c = i * 4;
    this.iColor[c] = r; this.iColor[c + 1] = g; this.iColor[c + 2] = b; this.iColor[c + 3] = a;
    this.aColor.needsUpdate = true;
  }

  commit() {
    this.geometry.instanceCount = this.n;
    if (this.dirty) {
      this.aPos.needsUpdate = true;
      this.aSize.needsUpdate = true;
      this.aColor.needsUpdate = true;
      this.dirty = false;
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

// Camera-facing (or ground-lying) ribbons: beams, lightning, tracers, march lines. One draw call.
export class RibbonBatch {
  constructor(texture, { capacity = 512, blending = 'additive', depthTest = true, renderOrder = 0 } = {}) {
    this.capacity = capacity;
    this.n = 0;
    this.pos = new Float32Array(capacity * 4 * 3);
    this.col = new Float32Array(capacity * 4 * 4);
    this.uv = new Float32Array(capacity * 4 * 2);
    const idx = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) {
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
      this.uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('color', this.aCol);
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    g.setDrawRange(0, 0);
    this.geometry = g;
    this.material = new THREE.MeshBasicMaterial({
      map: texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: BLENDS[blending],
      side: THREE.DoubleSide,
      toneMapped: false
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.viewDir = new THREE.Vector3(0, -1, 0);
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  reset() { this.n = 0; }

  // flat=true lays the ribbon on the ground (side = dir x up)
  add(x1, y1, z1, x2, y2, z2, width, r, g, b, a = 1, flat = false) {
    if (this.n >= this.capacity) return;
    const a3 = this._a.set(x1, y1, z1);
    const b3 = this._b.set(x2, y2, z2);
    const d = this._d.subVectors(b3, a3);
    if (d.lengthSq() < 1e-6) return;
    d.normalize();
    const s = this._s;
    if (flat) s.set(-d.z, 0, d.x);
    else s.crossVectors(d, this.viewDir);
    if (s.lengthSq() < 1e-8) s.set(1, 0, 0);
    s.normalize().multiplyScalar(width * 0.5);
    const i = this.n++;
    const p = i * 12;
    this.pos[p] = a3.x - s.x; this.pos[p + 1] = a3.y - s.y; this.pos[p + 2] = a3.z - s.z;
    this.pos[p + 3] = b3.x - s.x; this.pos[p + 4] = b3.y - s.y; this.pos[p + 5] = b3.z - s.z;
    this.pos[p + 6] = b3.x + s.x; this.pos[p + 7] = b3.y + s.y; this.pos[p + 8] = b3.z + s.z;
    this.pos[p + 9] = a3.x + s.x; this.pos[p + 10] = a3.y + s.y; this.pos[p + 11] = a3.z + s.z;
    const c = i * 16;
    for (let k = 0; k < 4; k++) {
      this.col[c + k * 4] = r; this.col[c + k * 4 + 1] = g; this.col[c + k * 4 + 2] = b; this.col[c + k * 4 + 3] = a;
    }
  }

  commit() {
    this.geometry.setDrawRange(0, this.n * 6);
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
  }
}
