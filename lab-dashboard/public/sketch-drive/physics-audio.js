import * as THREE from 'three';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Pure WebAudio synthesized cartoon sound engine (zero external audio files).
 * Call unlock() on the first user gesture before expecting audio output.
 */
export class SoundFX {
  constructor() {
    this._ctx = null;
    this._masterGain = null;
    this._muted = false;
    this._engine = null;
    this._noiseBuffer = null;
  }

  unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      if (!this._ctx) {
        this._ctx = new AudioCtx();
        this._masterGain = this._ctx.createGain();
        this._masterGain.gain.value = this._muted ? 0 : 0.72;
        this._masterGain.connect(this._ctx.destination);
        this._buildNoiseBuffer();
        this._buildEngineGraph();
      }
      if (this._ctx.state === 'suspended') {
        this._ctx.resume().catch(() => {});
      }
      return true;
    } catch (_err) {
      return false;
    }
  }

  setMuted(muted) {
    this._muted = Boolean(muted);
    if (this._masterGain && this._ctx) {
      const now = this._ctx.currentTime;
      this._masterGain.gain.setTargetAtTime(this._muted ? 0 : 0.72, now, 0.03);
    }
    if (this._muted && this._engine && this._ctx) {
      this._engine.gain.gain.setTargetAtTime(0, this._ctx.currentTime, 0.03);
    }
  }

  isMuted() {
    return this._muted;
  }

  _ready() {
    return Boolean(this._ctx && this._masterGain && !this._muted && this._ctx.state === 'running');
  }

  _buildNoiseBuffer() {
    const sr = this._ctx.sampleRate;
    const len = Math.floor(sr * 0.4);
    const buf = this._ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buf;
  }

  _buildEngineGraph() {
    const ctx = this._ctx;
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = 54;

    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.value = 27;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    filter.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    saw.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(gain);
    gain.connect(this._masterGain);

    saw.start();
    sub.start();

    this._engine = { saw, sub, filter, gain };
  }

  /**
   * Playful cartoon pop + ascending shimmer when summoning a 3D car.
   */
  playPop() {
    if (!this._ready()) return;
    const ctx = this._ctx;
    const t = ctx.currentTime;

    // Bubble pop body.
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(190, t);
    popOsc.frequency.exponentialRampToValueAtTime(620, t + 0.065);
    popOsc.frequency.exponentialRampToValueAtTime(240, t + 0.14);

    popGain.gain.setValueAtTime(0.001, t);
    popGain.gain.linearRampToValueAtTime(0.42, t + 0.015);
    popGain.gain.exponentialRampToValueAtTime(0.001, t + 0.17);

    popOsc.connect(popGain);
    popGain.connect(this._masterGain);
    popOsc.start(t);
    popOsc.stop(t + 0.18);

    // Shimmer chime triad.
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const start = t + 0.055 + i * 0.042;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(g);
      g.connect(this._masterGain);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  /**
   * Soft crisp chime when a drawn circle snaps into a 3D wheel.
   */
  playWheelSnap() {
    if (!this._ready()) return;
    const ctx = this._ctx;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(1320, t + 0.05);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);

    osc.connect(g);
    g.connect(this._masterGain);
    osc.start(t);
    osc.stop(t + 0.21);
  }

  /**
   * Bright two-note arcade chime (star pickup); pitch climbs with the combo.
   */
  playCoin(combo = 1) {
    if (!this._ready()) return;
    const ctx = this._ctx;
    const t = ctx.currentTime;
    const base = 988 * Math.pow(1.06, Math.min(combo - 1, 8));
    [base, base * 1.335].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, t + i * 0.07);
      g.gain.setValueAtTime(0.001, t + i * 0.07);
      g.gain.linearRampToValueAtTime(0.09, t + i * 0.07 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.16);
      osc.connect(g);
      g.connect(this._masterGain);
      osc.start(t + i * 0.07);
      osc.stop(t + i * 0.07 + 0.18);
    });
  }

  /**
   * Ascending fanfare arpeggio for lap complete / new record.
   */
  playFanfare(record = false) {
    if (!this._ready()) return;
    const ctx = this._ctx;
    const t = ctx.currentTime;
    const notes = record ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.085;
      osc.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime(0.2, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.26);
      osc.connect(g);
      g.connect(this._masterGain);
      osc.start(st);
      osc.stop(st + 0.28);
    });
  }

  /**
   * Bouncy cartoon spring jump sweep.
   */
  playJump() {
    if (!this._ready()) return;
    const ctx = this._ctx;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const g = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, t);
    osc.frequency.exponentialRampToValueAtTime(590, t + 0.16);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.29);

    lfo.type = 'sine';
    lfo.frequency.value = 26;
    lfoGain.gain.value = 18;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

    osc.connect(g);
    g.connect(this._masterGain);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + 0.34);
    lfo.stop(t + 0.34);
  }

  /**
   * Cheerful dual-tone cartoon car horn ("beep-beep!").
   */
  playHorn() {
    if (!this._ready()) return;
    const ctx = this._ctx;
    const t = ctx.currentTime;

    const beep = (start, dur) => {
      const freqs = [440, 554.37]; // Bright major third
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1650;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.18, start + 0.015);
      g.gain.setValueAtTime(0.16, start + dur - 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur + 0.02);

      filter.connect(g);
      g.connect(this._masterGain);

      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.connect(filter);
        osc.start(start);
        osc.stop(start + dur + 0.03);
      }
    };

    beep(t, 0.11);
    beep(t + 0.15, 0.16);
  }

  /**
   * Light thud + filtered puff when bumping an obstacle or boundary.
   */
  playBump() {
    if (!this._ready()) return;
    const ctx = this._ctx;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.12);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    osc.connect(g);
    g.connect(this._masterGain);
    osc.start(t);
    osc.stop(t + 0.16);

    if (this._noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this._noiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 520;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.12, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      noise.connect(filt);
      filt.connect(ng);
      ng.connect(this._masterGain);
      noise.start(t);
      noise.stop(t + 0.09);
    }
  }

  /**
   * Continuously modulate the soft synthesized engine hum.
   */
  updateEngine(speedRatio = 0, boosting = false, braking = false, active = false) {
    if (!this._engine || !this._ctx) return;
    const now = this._ctx.currentTime;

    if (!active || this._muted || this._ctx.state !== 'running') {
      this._engine.gain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const r = clamp(Math.abs(speedRatio), 0, 1.5);
    const boostPitch = boosting ? 32 : 0;
    const brakeDrop = braking ? -8 : 0;
    const baseFreq = clamp(48 + r * 92 + boostPitch + brakeDrop, 38, 190);
    const cutoff = clamp(180 + r * 420 + (boosting ? 320 : 0), 150, 980);
    const targetVol = 0.045 + Math.min(1, r) * 0.07 + (boosting ? 0.045 : 0);

    this._engine.saw.frequency.setTargetAtTime(baseFreq, now, 0.055);
    this._engine.sub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.055);
    this._engine.filter.frequency.setTargetAtTime(cutoff, now, 0.06);
    this._engine.gain.gain.setTargetAtTime(targetVol, now, 0.065);
  }
}

/**
 * Low-GC physics controller, suspension rig, auto-cruise AI, obstacle interaction,
 * and pooled particle emitter (dust + nitro flames) for a vehicle rig.
 *
 * Coordinate convention (matches vehicle-builder.js):
 * - Forward nose at yaw = 0 points along +X: (Math.cos(yaw), 0, -Math.sin(yaw)).
 * - steer > 0 turns LEFT (+rotation.y / +yaw), steer < 0 turns RIGHT (-rotation.y / -yaw).
 * - Wheel roll around Z is negative when moving forward: spinMesh.rotation.z = -distance / radius.
 */
export class VehicleController {
  constructor(vehicleRig, scene, options = {}) {
    this.rig = vehicleRig;
    this.scene = scene;
    this.sound = options.sound || null;

    const b = options.bounds || {};
    this.bounds = {
      x: Number.isFinite(b.x) ? Math.max(1.2, b.x) : 4.5,
      z: Number.isFinite(b.z) ? Math.max(1.2, b.z) : 3.5,
    };

    const dims = vehicleRig?.dimensions || {};
    this.length = dims.length || 1.78;
    this.wheelRadius = dims.wheelRadius || 0.31;
    this.chassisBaseY = dims.chassisBaseY ?? this.wheelRadius + 0.08;

    // Input state.
    this.input = { throttle: 0, steer: 0, brake: false, boost: false, jump: false };
    this._prevJumpInput = false;

    // Kinematic state.
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
    this.speed = 0;
    this.knockVx = 0;
    this.knockVz = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;

    // Vertical / jump state.
    this.airY = 0;
    this.vy = 0;
    this.grounded = true;
    this.groundY = 0;

    // Spring suspension oscillators.
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.bounce = 0;
    this.bounceVel = 0;
    this.squash = 0;
    this.squashVel = 0;

    // Driving feel tuning.
    this.maxSpeed = 6.2;
    this.maxReverseSpeed = 3.0;
    this.boostSpeed = 9.4;
    this.accel = 9.8;
    this.boostAccel = 16.5;
    this.brakeDecel = 16.0;
    this.drag = 3.4;
    this.maxSteer = 0.52;
    this.turnRate = 2.65;
    this.gravity = 21.0;
    this.jumpSpeed = 7.4;

    // Auto-cruise demo mode (graceful figure-8 inside bounds).
    this.autoCruise = false;
    this._cruiseTime = 0;
    this._cruiseJumpTimer = 5.5;

    // Drawn-road autopilot (pure pursuit along a finger-drawn path on the table).
    this.path = null;
    this.pathLoop = false;
    this._pathIdx = 0;
    this._pathSegLen = [];

    // Airtime + gameplay events drained by the app every frame (score, haptics, popups).
    this.events = [];
    this._airborne = false;
    this._airStart = 0;
    this._airPeak = 0;

    // Timers / cooldowns.
    this._elapsed = 0;
    this._bumpSoundCooldown = 0;
    this._dustAccum = 0;
    this._flameAccum = 0;
    this.isBoosting = false;
    this.speedRatio = 0;

    // Scratch math objects (zero allocations per frame).
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();

    // Initialize low-GC recycled particle pool (28 dust + 16 flame = 44 meshes).
    this._initParticles();

    // Apply initial rig transform.
    this._syncRigTransforms(0);
  }

  _initParticles() {
    this._particleGroup = new THREE.Group();
    this._particleGroup.name = 'sketch-drive-particles';

    this._particleGeo = new THREE.IcosahedronGeometry(0.115, 0);
    this._dustMat = new THREE.MeshToonMaterial({ color: 0xf1f5f9 });
    this._flameOrangeMat = new THREE.MeshBasicMaterial({ color: 0xfb923c });
    this._flameYellowMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });

    this._particles = [];
    const totalDust = 28;
    const totalFlame = 16;

    for (let i = 0; i < totalDust; i++) {
      const mesh = new THREE.Mesh(this._particleGeo, this._dustMat);
      mesh.visible = false;
      this._particleGroup.add(mesh);
      this._particles.push({
        kind: 'dust',
        mesh,
        active: false,
        life: 0,
        maxLife: 0.45,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        baseScale: 1,
      });
    }

    for (let i = 0; i < totalFlame; i++) {
      const mat = i % 2 === 0 ? this._flameOrangeMat : this._flameYellowMat;
      const mesh = new THREE.Mesh(this._particleGeo, mat);
      mesh.visible = false;
      this._particleGroup.add(mesh);
      this._particles.push({
        kind: 'flame',
        mesh,
        active: false,
        life: 0,
        maxLife: 0.24,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        baseScale: 1,
      });
    }

    if (this.scene) {
      this.scene.add(this._particleGroup);
    }
  }

  _spawnParticle(kind, x, y, z, vx, vy, vz, scale, maxLife) {
    for (let i = 0; i < this._particles.length; i++) {
      const p = this._particles[i];
      if (p.kind === kind && !p.active) {
        p.active = true;
        p.life = 0;
        p.maxLife = maxLife;
        p.x = x; p.y = y; p.z = z;
        p.vx = vx; p.vy = vy; p.vz = vz;
        p.baseScale = scale;
        p.mesh.visible = true;
        p.mesh.position.set(x, y, z);
        p.mesh.scale.setScalar(scale);
        p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        return;
      }
    }
  }

  _spawnDustBurst(cx, cy, cz, count, strength = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 1.4) * strength;
      this._spawnParticle(
        'dust',
        cx + (Math.random() - 0.5) * 0.35,
        Math.max(0.05, cy),
        cz + (Math.random() - 0.5) * 0.35,
        Math.cos(a) * spd,
        0.7 + Math.random() * 1.1 * strength,
        Math.sin(a) * spd,
        0.65 + Math.random() * 0.55,
        0.38 + Math.random() * 0.22
      );
    }
  }

  _updateParticles(dt) {
    for (let i = 0; i < this._particles.length; i++) {
      const p = this._particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const u = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= Math.exp(-3.2 * dt);
      p.vz *= Math.exp(-3.2 * dt);
      if (p.kind === 'dust') {
        p.vy += 0.65 * dt;
        const pop = u < 0.22 ? 0.5 + (u / 0.22) * 0.9 : 1.4 * (1 - (u - 0.22) / 0.78);
        p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * pop));
      } else {
        p.vy += 1.6 * dt;
        const shrink = (1 - u) * (1 + u * 0.4);
        p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * shrink));
      }
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.x += dt * 4.5;
      p.mesh.rotation.y += dt * 3.8;
    }
  }

  setInput(nextInput = {}) {
    if ('throttle' in nextInput) this.input.throttle = clamp(Number(nextInput.throttle) || 0, -1, 1);
    if ('steer' in nextInput) this.input.steer = clamp(Number(nextInput.steer) || 0, -1, 1);
    if ('brake' in nextInput) this.input.brake = Boolean(nextInput.brake);
    if ('boost' in nextInput) this.input.boost = Boolean(nextInput.boost);
    if ('jump' in nextInput) {
      const wantJump = Boolean(nextInput.jump);
      if (wantJump && !this._prevJumpInput) {
        this.triggerJump();
      }
      this.input.jump = wantJump;
      this._prevJumpInput = wantJump;
    }
  }

  setAutoCruise(enabled) {
    this.autoCruise = Boolean(enabled);
    if (this.autoCruise) {
      this._cruiseJumpTimer = 4.5;
      this.path = null;
    }
  }

  /**
   * Follow a drawn road: points in world-local XZ, loop=true for closed race tracks.
   */
  setPath(points, loop = false) {
    if (!Array.isArray(points) || points.length < 2) {
      this.path = null;
      return;
    }
    this.path = points.map((p) => ({ x: p.x, z: p.z }));
    this.pathLoop = Boolean(loop);
    this.autoCruise = false;
    const n = this.path.length;
    this._pathSegLen = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const a = this.path[i];
      const b = this.path[(i + 1) % n];
      this._pathSegLen[i] = Math.hypot(b.x - a.x, b.z - a.z);
    }
    // Start from the nearest point so the car joins the road smoothly.
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const d = (this.path[i].x - this.x) ** 2 + (this.path[i].z - this.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    this._pathIdx = this.pathLoop ? best : Math.min(best, n - 2);
  }

  clearPath() {
    this.path = null;
  }

  drainEvents() {
    if (!this.events.length) return this.events;
    const out = this.events;
    this.events = [];
    return out;
  }

  isFollowingPath() {
    return Boolean(this.path);
  }

  _computePathInput() {
    const P = this.path;
    const n = P.length;

    // Advance the nearest-point index inside a forward window (never jumps backwards).
    let best = this._pathIdx;
    let bestD = Infinity;
    for (let k = 0; k < 16; k++) {
      let i = this._pathIdx + k;
      if (i >= n) {
        if (!this.pathLoop) break;
        i -= n;
      }
      const d = (P[i].x - this.x) ** 2 + (P[i].z - this.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (this.pathLoop && best < this._pathIdx && this._pathIdx - best > n * 0.5) {
      this.events.push({ type: 'lap' });
    }
    this._pathIdx = best;

    // Pure-pursuit look-ahead grows with speed.
    const lookAhead = clamp(0.75 + Math.abs(this.speed) * 0.16, 0.75, 1.9);
    let acc = 0;
    let i = best;
    let target = P[best];
    for (let guard = 0; guard < n && acc < lookAhead; guard++) {
      let j = i + 1;
      if (j >= n) {
        if (!this.pathLoop) {
          target = P[n - 1];
          break;
        }
        j = 0;
      }
      acc += this._pathSegLen[i];
      i = j;
      target = P[j];
    }

    // Peek further ahead to slow down before hairpins.
    let far = target;
    let k = i;
    for (let guard = 0, a2 = 0; guard < n && a2 < 1.4; guard++) {
      let j = k + 1;
      if (j >= n) {
        if (!this.pathLoop) break;
        j = 0;
      }
      a2 += this._pathSegLen[k];
      k = j;
      far = P[j];
    }

    const desiredYaw = Math.atan2(-(target.z - this.z), target.x - this.x);
    const err = wrapAngle(desiredYaw - this.yaw);
    const farYaw = Math.atan2(-(far.z - target.z), far.x - target.x);
    const bend = Math.abs(wrapAngle(farYaw - desiredYaw));

    const steer = clamp(err * 2.3, -1, 1);
    let throttle = 1;
    if (Math.abs(err) > 1.1) throttle = 0.42;
    else if (Math.abs(err) > 0.55 || bend > 1.0) throttle = 0.62;
    else if (bend > 0.55) throttle = 0.8;
    const boost = Math.abs(err) < 0.12 && bend < 0.25 && this.speed > 3.5;
    let brake = false;

    if (!this.pathLoop) {
      const end = P[n - 1];
      const dEnd = Math.hypot(end.x - this.x, end.z - this.z);
      if (best >= n - 3 && dEnd < 0.45) {
        this.path = null;
        this.events.push({ type: 'pathDone' });
        return { throttle: 0, steer: 0, brake: true, boost: false };
      }
      if (best >= n - 6 && dEnd < 1.6) {
        throttle = Math.min(throttle, 0.35);
        if (this.speed > 2.6) brake = true;
      }
    }
    if (bend > 1.6 && this.speed > 4.2) brake = true;

    return { throttle: brake ? -0.2 : throttle, steer, brake, boost };
  }

  triggerJump() {
    if (this.grounded) {
      this.grounded = false;
      this.vy = this.jumpSpeed;
      this.squashVel += 4.6;
      this.pitchVel += 2.2;
      this._spawnDustBurst(this.x, this.groundY + 0.08, this.z, 6, 0.9);
      this.sound?.playJump();
    }
  }

  resetPosition(x = 0, z = 0, yaw = 0) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.speed = 0;
    this.knockVx = 0;
    this.knockVz = 0;
    this.steerAngle = 0;
    this.airY = 0;
    this.vy = 0;
    this.groundY = 0;
    this.grounded = true;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.bounce = 0;
    this.bounceVel = 0;
    this.squash = 0;
    this.squashVel = 0;
    this._airborne = false;
    this._syncRigTransforms(0);
  }

  setBounds(bx, bz) {
    if (Number.isFinite(bx)) this.bounds.x = Math.max(1.2, bx);
    if (Number.isFinite(bz)) this.bounds.z = Math.max(1.2, bz);
  }

  get position() {
    return this.rig.root.position;
  }

  _computeAutoCruiseInput(dt) {
    this._cruiseTime += dt;
    const rx = Math.max(1.0, this.bounds.x * 0.68);
    const rz = Math.max(0.9, this.bounds.z * 0.62);
    const omega = 0.56;
    const phase = this._cruiseTime * omega;

    // Look slightly ahead on a smooth figure-8 curve.
    const lookAhead = 0.34;
    const targetX = rx * Math.sin(phase + lookAhead);
    const targetZ = rz * Math.sin((phase + lookAhead) * 2) * 0.55;

    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    // In Three.js (+X forward, rotation.y = yaw), forward = (cos(yaw), 0, -sin(yaw))
    // so targetYaw = atan2(-dz, dx).
    const desiredYaw = Math.atan2(-dz, dx);
    const err = wrapAngle(desiredYaw - this.yaw);

    const steer = clamp(err * 1.9, -1, 1);
    const turnHardness = Math.abs(err);
    const throttle = turnHardness > 1.2 ? 0.55 : 0.85;
    const boost = turnHardness < 0.2 && Math.cos(phase * 2) > 0.72;
    const brake = false;

    this._cruiseJumpTimer -= dt;
    if (this._cruiseJumpTimer <= 0 && turnHardness < 0.35 && this.grounded) {
      this._cruiseJumpTimer = 5.5 + Math.random() * 3.5;
      this.triggerJump();
    }

    return { throttle, steer, brake, boost };
  }

  _playBumpSafe() {
    if (this._bumpSoundCooldown <= 0) {
      this.sound?.playBump();
      this._bumpSoundCooldown = 0.18;
    }
  }

  _handleObstacles(dt, obstacles) {
    let rampHeight = 0;
    const carHalfSpan = this.length * 0.26;
    const carRad = Math.max(0.36, (this.rig.dimensions?.width || 0.9) * 0.48);

    const fwdX = Math.cos(this.yaw);
    const fwdZ = -Math.sin(this.yaw);

    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!obs || !Number.isFinite(obs.x) || !Number.isFinite(obs.z)) continue;

      const obsRad = Number.isFinite(obs.radius) ? obs.radius : 0.4;
      const obsType = obs.type || 'cone';

      if (obsType === 'ramp') {
        // Check local ramp coordinates (default ramp climbs along +X of obs.yaw).
        const rYaw = Number.isFinite(obs.yaw) ? obs.yaw : 0;
        const rCos = Math.cos(-rYaw);
        const rSin = Math.sin(-rYaw);
        const dx = this.x - obs.x;
        const dz = this.z - obs.z;
        const lx = dx * rCos - dz * rSin;
        const lz = dx * rSin + dz * rCos;

        const rLen = Number.isFinite(obs.length) ? obs.length : obsRad * 2.4;
        const rWid = Number.isFinite(obs.width) ? obs.width : obsRad * 1.6;
        const rHeight = Number.isFinite(obs.height) ? obs.height : 0.72;

        if (Math.abs(lx) <= rLen * 0.52 && Math.abs(lz) <= rWid * 0.55) {
          const t = clamp((lx + rLen * 0.5) / rLen, 0, 1);
          const h = t * rHeight;
          if (h > rampHeight) rampHeight = h;

          // Launch smoothly upward when exiting the high lip of the ramp at speed!
          if (t > 0.86 && this.airY <= h + 0.14 && Math.abs(this.speed) > 2.2) {
            const rampFwdDot = fwdX * Math.cos(rYaw) + fwdZ * -Math.sin(rYaw);
            if (rampFwdDot * this.speed > 1.8 && this.vy < 2.2) {
              this.grounded = false;
              this.vy = clamp(Math.abs(this.speed) * 0.92, 4.2, 8.2);
              this.pitchVel += 2.6;
              this.sound?.playJump();
            }
          }
        }
        continue;
      }

      // Dynamic cone/block velocity integration & gentle friction.
      if (!Number.isFinite(obs.vx)) obs.vx = 0;
      if (!Number.isFinite(obs.vz)) obs.vz = 0;

      // Test front & rear bumper circles for accurate car-length hits.
      let hit = false;
      let hitNx = 0;
      let hitNz = 0;
      let maxPen = 0;

      for (const offsetSign of [-1, 1]) {
        const cx = this.x + fwdX * carHalfSpan * offsetSign;
        const cz = this.z + fwdZ * carHalfSpan * offsetSign;
        const dx = obs.x - cx;
        const dz = obs.z - cz;
        const dSq = dx * dx + dz * dz;
        const minDist = carRad + obsRad;
        if (dSq < minDist * minDist) {
          const d = Math.sqrt(dSq) || 0.001;
          const pen = minDist - d;
          if (pen > maxPen) {
            maxPen = pen;
            hitNx = dx / d;
            hitNz = dz / d;
            hit = true;
          }
        }
      }

      if (hit && this.airY < (obs.height || 0.85)) {
        if (obsType === 'static' || obs.fixed) {
          this.x -= hitNx * maxPen;
          this.z -= hitNz * maxPen;
          const vn = fwdX * this.speed * hitNx + fwdZ * this.speed * hitNz;
          if (vn > 0) {
            this.knockVx -= hitNx * vn * 0.65;
            this.knockVz -= hitNz * vn * 0.65;
            this.speed *= 0.62;
            this.bounceVel -= 1.6;
            this._playBumpSafe();
            this._spawnDustBurst(this.x + hitNx * 0.5, this.airY + 0.15, this.z + hitNz * 0.5, 4, 0.7);
          }
        } else {
          // Knock the dynamic cone/block flying!
          const impactSpeed = Math.max(2.0, Math.abs(this.speed) * 0.95 + 0.95);
          obs.x += hitNx * maxPen * 0.85;
          obs.z += hitNz * maxPen * 0.85;
          obs.vx += hitNx * impactSpeed;
          obs.vz += hitNz * impactSpeed;
          this.x -= hitNx * maxPen * 0.15;
          this.z -= hitNz * maxPen * 0.15;
          this.speed *= 0.90;
          this.pitchVel -= 0.95;
          this.bounceVel += 0.9;
          this._playBumpSafe();
          this._spawnDustBurst(obs.x, 0.12, obs.z, 5, 0.75);
        }
      }

      if (obsType !== 'static' && !obs.fixed && (Math.abs(obs.vx) > 0.01 || Math.abs(obs.vz) > 0.01)) {
        obs.x += obs.vx * dt;
        obs.z += obs.vz * dt;
        const obsDrag = Math.exp(-3.8 * dt);
        obs.vx *= obsDrag;
        obs.vz *= obsDrag;

        // Bounce loose props gently inside the studio/table bounds.
        const bx = this.bounds.x - obsRad;
        const bz = this.bounds.z - obsRad;
        if (obs.x > bx) { obs.x = bx; obs.vx = -Math.abs(obs.vx) * 0.55; }
        else if (obs.x < -bx) { obs.x = -bx; obs.vx = Math.abs(obs.vx) * 0.55; }
        if (obs.z > bz) { obs.z = bz; obs.vz = -Math.abs(obs.vz) * 0.55; }
        else if (obs.z < -bz) { obs.z = -bz; obs.vz = Math.abs(obs.vz) * 0.55; }

        if (obs.mesh) {
          obs.mesh.position.x = obs.x;
          obs.mesh.position.z = obs.z;
          // Playful wobble proportional to slide speed.
          obs.mesh.rotation.z = clamp(-obs.vx * 0.08, -0.35, 0.35);
          obs.mesh.rotation.x = clamp(obs.vz * 0.08, -0.35, 0.35);
        }
      }
    }

    return rampHeight;
  }

  _updateLights(braking, reversing, boosting) {
    const brakes = this.rig.brakeLights || [];
    const brakeGlow = braking ? 3.6 : reversing ? 2.4 : 0.42;
    for (let i = 0; i < brakes.length; i++) {
      const m = brakes[i]?.material;
      if (m && 'emissiveIntensity' in m) {
        m.emissiveIntensity = brakeGlow;
      }
    }

    const heads = this.rig.headLights || [];
    const headGlow = boosting ? 2.4 : 1.0;
    for (let i = 0; i < heads.length; i++) {
      const m = heads[i]?.material;
      if (m && 'emissiveIntensity' in m) {
        m.emissiveIntensity = headGlow;
      }
    }
  }

  _syncRigTransforms(dt) {
    const root = this.rig.root;
    const chassis = this.rig.chassisGroup;

    root.position.set(this.x, this.airY, this.z);
    root.rotation.set(0, this.yaw, 0);

    // Subtle alive idle engine vibration when parked/driving.
    const idleHz = 26 + Math.abs(this.speed) * 4.5 + (this.isBoosting ? 14 : 0);
    const idleAmp = this.isBoosting ? 0.011 : 0.0048;
    const idleVib = Math.sin(this._elapsed * idleHz) * idleAmp;

    // Squash & stretch volume preservation on jump/landing, combined cleanly with 2D->3D inflation pop.
    const inflZ = Number.isFinite(root.userData?.inflateZ) ? root.userData.inflateZ : 1;
    const inflY = Number.isFinite(root.userData?.inflateY) ? root.userData.inflateY : 1;
    const inflBounce = Number.isFinite(root.userData?.inflateBounce) ? root.userData.inflateBounce : 0;

    const sy = clamp(1 - this.squash * 0.16, 0.80, 1.24);
    const sxz = clamp(1 / Math.sqrt(sy), 0.86, 1.14);

    chassis.position.y = this.chassisBaseY + this.bounce + idleVib + inflBounce;
    chassis.rotation.set(this.roll, 0, this.pitch);
    chassis.scale.set(sxz, sy * inflY, sxz * inflZ);

    // Wheel steering, rolling spin, and shock suspension response.
    const wheels = this.rig.wheels || [];
    const maxBounceComp = Math.max(-0.08, Math.min(0.14, -this.bounce * 0.72));
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      if (!w || !w.pivot) continue;
      if (w.isFront) {
        w.pivot.rotation.y = this.steerAngle;
      }
      w.pivot.position.y = w.baseY + (this.grounded ? 0 : Math.max(-0.06, -this.vy * 0.006));
      if (w.spinMesh) {
        w.spinMesh.rotation.z = this.wheelSpin;
      }
      if (w.shockMesh && w.shockBaseHeight > 0) {
        const dynH = Math.max(0.12, w.shockBaseHeight + this.bounce + maxBounceComp * 0.25);
        w.shockMesh.scale.y = dynH / w.shockBaseHeight;
      }
    }

    // Keep dust/nitro emitters aligned after transforms update.
    if (dt > 0) {
      root.updateMatrixWorld(true);
    }
  }

  update(rawDt, obstacles = []) {
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0.016, 0.001, 0.05);
    this._elapsed += dt;
    if (this._bumpSoundCooldown > 0) this._bumpSoundCooldown -= dt;

    // 1) Choose active controls (auto-cruise AI vs user input).
    let throttle = this.input.throttle;
    let steer = this.input.steer;
    let brake = this.input.brake;
    let boost = this.input.boost;

    if (this.autoCruise) {
      const ai = this._computeAutoCruiseInput(dt);
      throttle = ai.throttle;
      steer = ai.steer;
      brake = ai.brake;
      boost = ai.boost;
    } else if (this.path) {
      const ai = this._computePathInput();
      throttle = ai.throttle;
      steer = ai.steer;
      brake = ai.brake;
      // Nitro button still works on the drawn road as a manual boost.
      boost = ai.boost || this.input.boost;
    }

    const prevSpeed = this.speed;
    this.isBoosting = Boolean(boost && (throttle >= 0 || Math.abs(this.speed) > 0.25));

    // 2) Longitudinal acceleration, braking, reverse, boost & drag.
    if (brake && throttle < -0.01) {
      // Combined brake/reverse control: brake sharply when rolling forward, then reverse smoothly.
      if (this.speed > 0.32) {
        this.speed = Math.max(0, this.speed - this.brakeDecel * dt);
      } else {
        this.speed += this.accel * 0.72 * throttle * dt;
        this.speed = Math.max(-this.maxReverseSpeed, this.speed);
      }
    } else if (brake) {
      if (this.speed > 0.15) {
        this.speed = Math.max(0, this.speed - this.brakeDecel * dt);
      } else if (this.speed < -0.15) {
        this.speed = Math.min(0, this.speed + this.brakeDecel * dt);
      } else {
        this.speed = 0;
      }
    } else if (this.isBoosting) {
      this.speed += this.boostAccel * dt;
      if (this.speed > this.boostSpeed) {
        this.speed += (this.boostSpeed - this.speed) * Math.min(1, dt * 8);
      }
    } else if (throttle > 0.01) {
      this.speed += this.accel * throttle * dt;
      if (this.speed > this.maxSpeed) {
        this.speed += (this.maxSpeed - this.speed) * Math.min(1, dt * 5);
      }
    } else if (throttle < -0.01) {
      if (this.speed > 0.4) {
        // Active reverse acts as snappy braking first!
        this.speed = Math.max(0, this.speed - this.brakeDecel * 0.9 * dt);
      } else {
        this.speed += this.accel * 0.72 * throttle * dt;
        this.speed = Math.max(-this.maxReverseSpeed, this.speed);
      }
    } else {
      const decay = Math.exp(-this.drag * dt);
      this.speed *= decay;
      if (Math.abs(this.speed) < 0.03) this.speed = 0;
    }

    // 3) Steering & yaw kinematics (+X forward => (cos(yaw), 0, -sin(yaw))).
    const targetSteer = steer * this.maxSteer;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 12);

    const steerFactor = clamp(Math.abs(this.speed) / 2.2, 0, 1);
    const reverseFlip = this.speed >= -0.02 ? 1 : -1;
    // Small pivot-assist when steering while nearly stationary gives joyful RC feel.
    const yawRate = steer * this.turnRate * (steerFactor * 0.88 + (Math.abs(this.speed) > 0.15 ? 0.12 : 0)) * reverseFlip;
    this.yaw = wrapAngle(this.yaw + yawRate * dt);

    const fwdX = Math.cos(this.yaw);
    const fwdZ = -Math.sin(this.yaw);

    // 4) Integrate planar position + impulse knockback decay.
    this.x += (fwdX * this.speed + this.knockVx) * dt;
    this.z += (fwdZ * this.speed + this.knockVz) * dt;
    const knockDrag = Math.exp(-6.5 * dt);
    this.knockVx *= knockDrag;
    this.knockVz *= knockDrag;

    // Roll wheels negatively around Z when travelling toward +X.
    const travel = this.speed * dt;
    this.wheelSpin -= travel / Math.max(0.12, this.wheelRadius);

    // 5) Obstacles & ramps collision.
    const rampHeight = Array.isArray(obstacles) && obstacles.length
      ? this._handleObstacles(dt, obstacles)
      : 0;
    this.groundY = rampHeight;

    // 6) Boundary bounce so the vehicle never escapes desk/AR surface.
    const margin = Math.max(0.45, this.length * 0.34);
    const bx = Math.max(0.5, this.bounds.x - margin);
    const bz = Math.max(0.5, this.bounds.z - margin);
    let bouncedWall = false;

    if (this.x > bx) {
      this.x = bx;
      if (fwdX * this.speed > 0.4) {
        this.speed = -this.speed * 0.42;
        this.knockVx -= 1.2;
        bouncedWall = true;
      }
    } else if (this.x < -bx) {
      this.x = -bx;
      if (fwdX * this.speed < -0.4) {
        this.speed = -this.speed * 0.42;
        this.knockVx += 1.2;
        bouncedWall = true;
      }
    }

    if (this.z > bz) {
      this.z = bz;
      if (fwdZ * this.speed > 0.4) {
        this.speed = -this.speed * 0.42;
        this.knockVz -= 1.2;
        bouncedWall = true;
      }
    } else if (this.z < -bz) {
      this.z = -bz;
      if (fwdZ * this.speed < -0.4) {
        this.speed = -this.speed * 0.42;
        this.knockVz += 1.2;
        bouncedWall = true;
      }
    }

    if (bouncedWall) {
      this.events.push({ type: 'wall', speed: Math.abs(prevSpeed) });
      this.bounceVel -= 1.8;
      this.pitchVel -= 1.4;
      this._playBumpSafe();
      this._spawnDustBurst(this.x, this.airY + 0.1, this.z, 5, 0.72);
    }

    // 7) Vertical jump / gravity / landing squash.
    if (!this.grounded || this.airY > this.groundY + 0.005) {
      this.vy -= this.gravity * dt;
      this.airY += this.vy * dt;
      if (this.airY <= this.groundY) {
        const impact = Math.abs(this.vy);
        this.airY = this.groundY;
        this.vy = 0;
        this.grounded = true;
        // Landing bounce & squash!
        const landStrength = clamp(impact / 7.5, 0.25, 1.3);
        this.bounceVel -= 2.4 * landStrength;
        this.squashVel += 5.4 * landStrength;
        this._spawnDustBurst(this.x, this.groundY + 0.06, this.z, 8, landStrength);
        if (impact > 3.2) this._playBumpSafe();
      }
    } else {
      this.airY = this.groundY;
    }

    // Airtime tracking for stunt scoring.
    const airGap = this.airY - this.groundY;
    if (!this._airborne && airGap > 0.06) {
      this._airborne = true;
      this._airStart = this._elapsed;
      this._airPeak = airGap;
    } else if (this._airborne) {
      this._airPeak = Math.max(this._airPeak, airGap);
      if (airGap <= 0.005 && this.grounded) {
        this._airborne = false;
        const airtime = this._elapsed - this._airStart;
        this.events.push({ type: 'land', airtime, height: this._airPeak, x: this.x, z: this.z });
      }
    }

    // 8) Damped harmonic spring suspension (pitch, roll, bounce, squash).
    const longAccel = (this.speed - prevSpeed) / dt;
    // +pitch = +rotation.z => lifts +X nose up on acceleration, dives nose down on braking.
    const targetPitch = clamp(longAccel * 0.017 + (this.isBoosting ? 0.085 : 0) + (brake ? -0.09 : 0), -0.22, 0.24);
    // Turning left (+steer, +speed) shifts body outward to right (+Z => +rotation.x).
    const targetRoll = clamp(steer * clamp(this.speed / 4.2, -1, 1) * 0.14, -0.20, 0.20);

    const kPitch = 42, cPitch = 6.5;
    this.pitchVel += ((targetPitch - this.pitch) * kPitch - this.pitchVel * cPitch) * dt;
    this.pitch += this.pitchVel * dt;

    const kRoll = 46, cRoll = 7.2;
    this.rollVel += ((targetRoll - this.roll) * kRoll - this.rollVel * cRoll) * dt;
    this.roll += this.rollVel * dt;

    const kBounce = 72, cBounce = 8.4;
    this.bounceVel += (-this.bounce * kBounce - this.bounceVel * cBounce) * dt;
    this.bounce = clamp(this.bounce + this.bounceVel * dt, -0.18, 0.20);

    const kSquash = 96, cSquash = 10.2;
    this.squashVel += (-this.squash * kSquash - this.squashVel * cSquash) * dt;
    this.squash = clamp(this.squash + this.squashVel * dt, -0.9, 1.1);

    // 9) Update lights & sync Three.js transforms before reading exhaust world positions.
    const isBrakingNow = Boolean(brake || (throttle < -0.1 && this.speed > 0.35));
    const isReversingNow = this.speed < -0.15;
    this._updateLights(isBrakingNow, isReversingNow, this.isBoosting);
    this._syncRigTransforms(dt);

    // 10) Emit pooled dust & nitro flame particles.
    if (this.grounded && Math.abs(this.speed) > 1.2) {
      const rate = clamp(Math.abs(this.speed) * 4.2 + (Math.abs(steer) > 0.4 ? 10 : 0), 4, 28);
      this._dustAccum += rate * dt;
      while (this._dustAccum >= 1) {
        this._dustAccum -= 1;
        const wheels = this.rig.wheels || [];
        // Emit behind rear wheels alternately.
        const rearWheel = wheels.length >= 2 ? wheels[Math.random() < 0.5 ? 0 : 1] : null;
        if (rearWheel && rearWheel.pivot) {
          rearWheel.pivot.getWorldPosition(this._tmpVecA);
          this._spawnParticle(
            'dust',
            this._tmpVecA.x - fwdX * 0.2 + (Math.random() - 0.5) * 0.14,
            Math.max(0.05, this.airY + 0.06),
            this._tmpVecA.z - fwdZ * 0.2 + (Math.random() - 0.5) * 0.14,
            -fwdX * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.4,
            0.35 + Math.random() * 0.65,
            -fwdZ * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.4,
            0.65 + Math.random() * 0.48,
            0.36 + Math.random() * 0.2
          );
        }
      }
    }

    if (this.isBoosting) {
      this._flameAccum += 46 * dt;
      const exhausts = this.rig.exhaustPoints || [];
      while (this._flameAccum >= 1 && exhausts.length > 0) {
        this._flameAccum -= 1;
        const tip = exhausts[Math.floor(Math.random() * exhausts.length)];
        tip.getWorldPosition(this._tmpVecB);
        this._spawnParticle(
          'flame',
          this._tmpVecB.x,
          this._tmpVecB.y,
          this._tmpVecB.z,
          -fwdX * (2.6 + Math.random() * 2.2) + (Math.random() - 0.5) * 0.5,
          0.15 + Math.random() * 0.55,
          -fwdZ * (2.6 + Math.random() * 2.2) + (Math.random() - 0.5) * 0.5,
          0.85 + Math.random() * 0.55,
          0.18 + Math.random() * 0.12
        );
      }
    } else {
      this._flameAccum = 0;
    }

    this._updateParticles(dt);

    // 11) Update synthesized engine sound & return telemetry snapshot.
    this.speedRatio = clamp(Math.abs(this.speed) / this.maxSpeed, 0, 1.5);
    const engineActive = this.autoCruise || Math.abs(this.speed) > 0.08 || Math.abs(throttle) > 0.05 || this.isBoosting;
    this.sound?.updateEngine(this.speedRatio, this.isBoosting, isBrakingNow, engineActive);

    // Lateral slip (for ink skid marks): hard steer at speed, or nitro launch.
    const slip = this.grounded
      ? clamp(Math.abs(this.steerAngle) * Math.abs(this.speed) * 0.42 - 0.35, 0, 1) + (brake && Math.abs(this.speed) > 2.5 ? 0.6 : 0)
      : 0;

    return {
      speed: this.speed,
      speedRatio: this.speedRatio,
      slip,
      steerAngle: this.steerAngle,
      following: Boolean(this.path),
      x: this.x,
      y: this.airY,
      z: this.z,
      yaw: this.yaw,
      grounded: this.grounded,
      boosting: this.isBoosting,
      braking: isBrakingNow,
    };
  }

  dispose() {
    this.sound?.updateEngine(0, false, false, false);
    if (this._particleGroup && this._particleGroup.parent) {
      this._particleGroup.parent.remove(this._particleGroup);
    }
    this._particleGeo?.dispose();
    this._dustMat?.dispose();
    this._flameOrangeMat?.dispose();
    this._flameYellowMat?.dispose();
    this._particles.length = 0;
  }
}
