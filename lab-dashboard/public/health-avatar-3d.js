/* health-avatar-3d.js — Wahid Bio-OS v4.0 Real-Time Three.js 3D Personal Avatar & 18-Exercise Skeletal Engine
 * 100% offline local Three.js 0.170.0 ESM — works on Desktop (/health) and Mobile Android (/weight).
 * Features:
 *   - Loads MPFB2 Mixamo-rigged anatomical GLB (with live WeightHeavy/MuscleTone/Face morph targets)
 *     OR any custom uploaded humanoid GLB (MetaPerson / Avaturn / Mixamo universal retargeter!)
 *   - Self-calibrating character-space skeletal pose solver (works across A-pose & T-pose rigs)
 *   - All 18 Knee-Safe Exercises with anatomically accurate 3D kinematics, dynamic 3D gym props,
 *     live muscle-activation biometric halos, breathing motion, and automatic foot grounding
 *   - Interactive 360° OrbitControls, camera presets, slow-mo 0.5x/1x/1.5x, live Weight Time-Machine,
 *     instant DNA appearance customization, and 3D celebration particle bursts!
 */

import * as THREE from '/vendor/three/three.module.js';
import { OrbitControls } from '/vendor/three/addons/controls/OrbitControls.js';
import { GLTFLoader } from '/vendor/three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from '/vendor/three/addons/environments/RoomEnvironment.js';

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

// Canonical character-space axes (character facing +Z, up +Y, character's left +X)
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

function eulerChar(rxDeg = 0, ryDeg = 0, rzDeg = 0) {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rxDeg * DEG, ryDeg * DEG, rzDeg * DEG, 'YXZ')
  );
}

// ── Universal Humanoid Bone Matcher (MPFB2 Mixamo, MetaPerson, Avaturn, VRM, Mixamo) ──
const BONE_PATTERNS = {
  hips: /^(?:mixamorig[:_]?)?(?:hips|pelvis|root_hips)$/i,
  spine: /^(?:mixamorig[:_]?)?(?:spine|spine_01|spine0)$/i,
  spine1: /^(?:mixamorig[:_]?)?(?:spine1|spine_02|chest)$/i,
  spine2: /^(?:mixamorig[:_]?)?(?:spine2|spine_03|upperchest|upper_chest)$/i,
  neck: /^(?:mixamorig[:_]?)?(?:neck|neck_01)$/i,
  head: /^(?:mixamorig[:_]?)?(?:head)$/i,
  leftShoulder: /^(?:mixamorig[:_]?)?(?:leftshoulder|shoulder_l|clavicle_l|l_clavicle)$/i,
  leftArm: /^(?:mixamorig[:_]?)?(?:leftarm|upperarm_l|leftupperarm|l_upperarm)$/i,
  leftForeArm: /^(?:mixamorig[:_]?)?(?:leftforearm|lowerarm_l|leftlowerarm|l_forearm)$/i,
  leftHand: /^(?:mixamorig[:_]?)?(?:lefthand|hand_l|l_hand)$/i,
  rightShoulder: /^(?:mixamorig[:_]?)?(?:rightshoulder|shoulder_r|clavicle_r|r_clavicle)$/i,
  rightArm: /^(?:mixamorig[:_]?)?(?:rightarm|upperarm_r|rightupperarm|r_upperarm)$/i,
  rightForeArm: /^(?:mixamorig[:_]?)?(?:rightforearm|lowerarm_r|rightlowerarm|r_forearm)$/i,
  rightHand: /^(?:mixamorig[:_]?)?(?:righthand|hand_r|r_hand)$/i,
  leftUpLeg: /^(?:mixamorig[:_]?)?(?:leftupleg|thigh_l|leftthigh|l_thigh)$/i,
  leftLeg: /^(?:mixamorig[:_]?)?(?:leftleg|calf_l|shin_l|leftlowerleg|l_calf)$/i,
  leftFoot: /^(?:mixamorig[:_]?)?(?:leftfoot|foot_l|l_foot)$/i,
  rightUpLeg: /^(?:mixamorig[:_]?)?(?:rightupleg|thigh_r|rightthigh|r_thigh)$/i,
  rightLeg: /^(?:mixamorig[:_]?)?(?:rightleg|calf_r|shin_r|rightlowerleg|r_calf)$/i,
  rightFoot: /^(?:mixamorig[:_]?)?(?:rightfoot|foot_r|r_foot)$/i,
};

// Shared GLB cache so switching tabs / desktop <-> mobile is instant (zero re-download)
const gltfLoader = new GLTFLoader();
const glbCache = new Map();

function loadGlbBuffer(url) {
  if (!url) return Promise.reject(new Error('No GLB URL'));
  if (glbCache.has(url)) return glbCache.get(url);
  const prom = fetch(url, { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .catch((e) => {
      glbCache.delete(url);
      throw e;
    });
  glbCache.set(url, prom);
  return prom;
}

function parseGlbFresh(url) {
  return loadGlbBuffer(url).then((buf) => new Promise((resolve, reject) => {
    gltfLoader.parse(buf.slice(0), '', (gltf) => resolve(gltf), (err) => reject(err));
  }));
}

// ── Self-Calibrating Rig Wrapper ──────────────────────────────────────────────
function calibrateRig(modelRoot, targetHeightM = 1.72) {
  // Normalize scale to the owner's real height (DNA heightCm) and face +Z
  const targetH = clamp(Number(targetHeightM) || 1.72, 1.45, 2.1);
  modelRoot.updateMatrixWorld(true);
  const box0 = new THREE.Box3().setFromObject(modelRoot);
  const size0 = box0.getSize(new THREE.Vector3());
  if (size0.y > 0.01) {
    modelRoot.scale.multiplyScalar(targetH / size0.y);
    modelRoot.updateMatrixWorld(true);
  }

  // Find bones
  const bones = {};
  const skinnedMeshes = [];
  const namedObjects = {};
  const materialsByName = {};

  modelRoot.traverse((obj) => {
    if (obj.name) namedObjects[obj.name] = obj;
    if (obj.isBone) {
      for (const [key, re] of Object.entries(BONE_PATTERNS)) {
        if (!bones[key] && re.test(obj.name)) {
          bones[key] = obj;
        }
      }
    }
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) skinnedMeshes.push(obj);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && m.name) materialsByName[m.name] = m;
      }
    }
  });

  // Detect facing direction using nose/foot vector or hip-to-toe Z
  modelRoot.updateMatrixWorld(true);
  if (bones.leftArm && bones.rightArm) {
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();
    bones.leftArm.getWorldPosition(pL);
    bones.rightArm.getWorldPosition(pR);
    // When facing +Z, character's LeftArm should have +X > RightArm X
    if (pL.x < pR.x) {
      modelRoot.rotation.y += Math.PI;
      modelRoot.updateMatrixWorld(true);
    }
  }

  // Align feet to Y = 0 and center X/Z
  const box1 = new THREE.Box3().setFromObject(modelRoot);
  const center1 = box1.getCenter(new THREE.Vector3());
  modelRoot.position.x -= center1.x;
  modelRoot.position.z -= center1.z;
  modelRoot.position.y -= box1.min.y;
  modelRoot.updateMatrixWorld(true);

  const rootBasePos = modelRoot.position.clone();
  const rootBaseQuat = modelRoot.quaternion.clone();

  // Capture rest transforms for each matched bone
  const rest = {};
  for (const [key, b] of Object.entries(bones)) {
    const pwq = new THREE.Quaternion();
    if (b.parent) b.parent.getWorldQuaternion(pwq);
    rest[key] = {
      localQuat: b.quaternion.clone(),
      localPos: b.position.clone(),
      parentWorldQuat: pwq,
      parentWorldQuatInv: pwq.clone().invert(),
    };
  }

  // Measure rest upper-arm abduction angle from straight-down (-Y) so T-pose & A-pose behave identically!
  let restArmAngleL = 42; // degrees outward from straight down
  let restArmAngleR = 42;
  if (bones.leftArm && bones.leftForeArm) {
    const a = new THREE.Vector3(), f = new THREE.Vector3();
    bones.leftArm.getWorldPosition(a);
    bones.leftForeArm.getWorldPosition(f);
    const v = f.sub(a).normalize();
    restArmAngleL = Math.atan2(v.x, -v.y) / DEG;
  }
  if (bones.rightArm && bones.rightForeArm) {
    const a = new THREE.Vector3(), f = new THREE.Vector3();
    bones.rightArm.getWorldPosition(a);
    bones.rightForeArm.getWorldPosition(f);
    const v = f.sub(a).normalize();
    restArmAngleR = Math.atan2(-v.x, -v.y) / DEG;
  }

  // Limb lengths & shoulder width for the world-space IK solver
  const dist = (a, b) => (a && b ? a.getWorldPosition(new THREE.Vector3()).distanceTo(b.getWorldPosition(new THREE.Vector3())) : 0);
  const armLen = {
    L: { upper: dist(bones.leftArm, bones.leftForeArm), fore: dist(bones.leftForeArm, bones.leftHand) },
    R: { upper: dist(bones.rightArm, bones.rightForeArm), fore: dist(bones.rightForeArm, bones.rightHand) },
  };
  const shoulderHalf = dist(bones.leftArm, bones.rightArm) / 2 || 0.17;

  let hipsRestY = 0.96;
  if (bones.hips) {
    const hp = new THREE.Vector3();
    bones.hips.getWorldPosition(hp);
    hipsRestY = hp.y;
  }

  return {
    root: modelRoot,
    rootBasePos,
    rootBaseQuat,
    rootBaseQuatInv: rootBaseQuat.clone().invert(),
    hScale: targetH / 1.72,
    armLen,
    shoulderHalf,
    bones,
    rest,
    skinnedMeshes,
    namedObjects,
    materialsByName,
    restArmAngleL,
    restArmAngleR,
    hipsRestY,
    hasWeightMorph: skinnedMeshes.some((m) => m.morphTargetDictionary && 'WeightHeavy' in m.morphTargetDictionary),
  };
}

// Apply anatomical character-space delta rotation onto a bone (independent of rig rest roll!)
const _tmpQ1 = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion();
function setBoneCharRot(rig, key, rxDeg = 0, ryDeg = 0, rzDeg = 0) {
  const b = rig.bones[key];
  const r = rig.rest[key];
  if (!b || !r) return;
  _tmpQ1.copy(eulerChar(rxDeg, ryDeg, rzDeg));
  // localNew = (P0^-1 * R_char * P0) * L0
  _tmpQ2.copy(r.parentWorldQuatInv).multiply(_tmpQ1).multiply(r.parentWorldQuat).multiply(r.localQuat);
  b.quaternion.copy(_tmpQ2);
}

function resetRigPose(rig) {
  rig.root.position.copy(rig.rootBasePos);
  rig.root.quaternion.copy(rig.rootBaseQuat);
  for (const [key, b] of Object.entries(rig.bones)) {
    const r = rig.rest[key];
    b.quaternion.copy(r.localQuat);
    b.position.copy(r.localPos);
  }
}

// Whole-body orientation in character space (keeps the model's own facing fix applied)
function setRootCharRot(rig, rxDeg = 0, ryDeg = 0, rzDeg = 0) {
  rig.root.quaternion.copy(eulerChar(rxDeg, ryDeg, rzDeg)).multiply(rig.rootBaseQuat);
}

// ── World-space limb solver (aim + 2-bone IK) ────────────────────────────────
// Rest-pose-independent: works for A-pose / T-pose / bent-elbow rest rigs alike.
const _sv = Array.from({ length: 10 }, () => new THREE.Vector3());
const _sq = Array.from({ length: 4 }, () => new THREE.Quaternion());

// Character-space direction (+X = character's left, +Y up, +Z forward), mirrored per side
function sideDir(side, out, up, fwd) {
  return new THREE.Vector3(side === 'L' ? out : -out, up, fwd);
}

function charToWorldDir(rig, v) {
  _sq[3].copy(rig.root.quaternion).multiply(rig.rootBaseQuatInv);
  return v.applyQuaternion(_sq[3]).normalize();
}

function rotateBoneWorld(b, qDelta) {
  const qw = b.getWorldQuaternion(_sq[0]);
  const qp = b.parent.getWorldQuaternion(_sq[1]);
  qw.premultiply(qDelta);
  b.quaternion.copy(qp.invert().multiply(qw));
  b.updateMatrixWorld(true);
}

function aimBone(b, child, dirW) {
  const from = child.getWorldPosition(_sv[0]).sub(b.getWorldPosition(_sv[1])).normalize();
  _sq[2].setFromUnitVectors(from, _sv[2].copy(dirW).normalize());
  rotateBoneWorld(b, _sq[2]);
}

function armBones(rig, side) {
  const L = side === 'L';
  return {
    up: rig.bones[L ? 'leftArm' : 'rightArm'],
    fo: rig.bones[L ? 'leftForeArm' : 'rightForeArm'],
    ha: rig.bones[L ? 'leftHand' : 'rightHand'],
    len: rig.armLen[L ? 'L' : 'R'],
  };
}

// Point upper arm & forearm along world directions; twists the humerus so the elbow
// always flexes in its natural hinge plane (no candy-wrapper elbows, no reverse bends).
function aimArmWorld(rig, side, upperW, foreW) {
  const { up, fo, ha } = armBones(rig, side);
  if (!up || !fo || !ha) return;
  aimBone(up, fo, upperW);
  const u = _sv[3].copy(upperW).normalize();
  const fCur = ha.getWorldPosition(_sv[4]).sub(fo.getWorldPosition(_sv[5])).normalize();
  const fT = _sv[6].copy(foreW).normalize();
  const nCur = _sv[7].crossVectors(u, fCur);
  const nDes = _sv[8].crossVectors(u, fT);
  const lc = nCur.length();
  const ld = nDes.length();
  if (lc > 0.05 && ld > 1e-3) {
    nCur.divideScalar(lc);
    nDes.divideScalar(ld);
    let ang = Math.acos(clamp(nCur.dot(nDes), -1, 1));
    if (_sv[9].crossVectors(nCur, nDes).dot(u) < 0) ang = -ang;
    const bendW = smoothstep(Math.asin(clamp(ld, 0, 1)) / (14 * DEG));
    _sq[2].setFromAxisAngle(u, ang * bendW);
    rotateBoneWorld(up, _sq[2]);
  }
  aimBone(fo, ha, fT);
}

function aimArm(rig, side, upperChar, foreChar) {
  aimArmWorld(rig, side, charToWorldDir(rig, upperChar), charToWorldDir(rig, foreChar));
}

// Analytic 2-bone IK: put the wrist on a world target, elbow bending toward poleChar
function reachArm(rig, side, targetW, poleChar) {
  const { up, fo, ha, len } = armBones(rig, side);
  if (!up || !fo || !ha || !len) return;
  const S = up.getWorldPosition(new THREE.Vector3());
  const toT = targetW.clone().sub(S);
  const a = len.upper;
  const b = len.fore;
  const d = clamp(toT.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  const u = toT.normalize();
  const pole = charToWorldDir(rig, poleChar.clone());
  const w = pole.sub(u.clone().multiplyScalar(pole.dot(u)));
  if (w.lengthSq() < 1e-6) w.set(0, -1, 0);
  w.normalize();
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const E = S.clone().addScaledVector(u, a * cosA).addScaledVector(w, a * sinA);
  const T = S.clone().addScaledVector(u, d);
  aimArmWorld(rig, side, E.clone().sub(S), T.sub(E));
}

function boneWorld(rig, key) {
  const b = rig.bones[key];
  return b ? b.getWorldPosition(new THREE.Vector3()) : null;
}

function shoulderMid(rig) {
  const l = boneWorld(rig, 'leftArm');
  const r = boneWorld(rig, 'rightArm');
  return l && r ? l.add(r).multiplyScalar(0.5) : null;
}

// Rigid whole-body contact solver: rotate the root about a world axis so contact
// points A and B sit at heights yA / yB, then pin A at (pin.x, yA, pin.z).
function settleContacts(rig, axis, keyA, yA, keyB, yB, pin = {}) {
  rig.root.updateMatrixWorld(true);
  const A = boneWorld(rig, keyA);
  const B = boneWorld(rig, keyB);
  if (!A || !B) return;
  const v = B.clone().sub(A);
  const dy = yB - yA;
  if (axis === 'x') {
    const r = Math.hypot(v.y, v.z);
    const psi = Math.atan2(v.y, v.z);
    const psiD = Math.atan2(dy, Math.sign(v.z || 1) * Math.sqrt(Math.max(0, r * r - dy * dy)));
    rig.root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(AXIS_X, psi - psiD));
  } else {
    const r = Math.hypot(v.x, v.y);
    const psi = Math.atan2(v.y, v.x);
    const psiD = Math.atan2(dy, Math.sign(v.x || 1) * Math.sqrt(Math.max(0, r * r - dy * dy)));
    rig.root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(AXIS_Z, psiD - psi));
  }
  rig.root.updateMatrixWorld(true);
  const A2 = boneWorld(rig, keyA);
  rig.root.position.x += (pin.x ?? A.x) - A2.x;
  rig.root.position.y += yA - A2.y;
  rig.root.position.z += (pin.z ?? A.z) - A2.z;
  rig.root.updateMatrixWorld(true);
}

// Slide the body along Z so the shoulders sit `reach` away from a hand support line
function placeShouldersForSupport(rig, handY, handZ, reach) {
  rig.root.updateMatrixWorld(true);
  const S = shoulderMid(rig);
  if (!S) return;
  const dy = S.y - handY;
  const dz = Math.sqrt(Math.max(0, reach * reach - dy * dy));
  rig.root.position.z += (handZ - dz) - S.z;
  rig.root.updateMatrixWorld(true);
}

function groundStandingFeet(rig, clearance) {
  rig.root.updateMatrixWorld(true);
  let minFootY = Infinity;
  for (const k of ['leftFoot', 'rightFoot']) {
    const p = boneWorld(rig, k);
    if (p && p.y < minFootY) minFootY = p.y;
  }
  if (isFinite(minFootY)) {
    rig.root.position.y += clearance - minFootY;
    rig.root.updateMatrixWorld(true);
  }
}

// ── All 18 Knee-Safe Exercise 3D Kinematics + Props + Active Muscle Map ──────
const EXERCISE_SPECS = {
  idle: { prop: null, muscles: ['core'], cycle: 3.6, camera: 'front34' },
  chair_squat: { prop: 'chair', muscles: ['leftUpLeg', 'rightUpLeg', 'hips'], cycle: 3.8, camera: 'front34' },
  goblet_squat: { prop: 'chair_bottle', muscles: ['leftUpLeg', 'rightUpLeg', 'hips', 'spine1'], cycle: 3.8, camera: 'front34' },
  backpack_squat: { prop: 'chair_backpack', muscles: ['leftUpLeg', 'rightUpLeg', 'hips'], cycle: 4.0, camera: 'front34' },
  wall_pushup: { prop: 'wall', muscles: ['spine2', 'leftArm', 'rightArm'], cycle: 3.4, camera: 'side34' },
  incline_pushup: { prop: 'table', muscles: ['spine2', 'leftArm', 'rightArm', 'spine'], cycle: 3.4, camera: 'side34' },
  floor_pushup: { prop: 'mat', muscles: ['spine2', 'leftArm', 'rightArm', 'spine'], cycle: 3.6, camera: 'side34' },
  glute_bridge: { prop: 'mat', muscles: ['hips', 'leftUpLeg', 'rightUpLeg'], cycle: 3.6, camera: 'sideFloor' },
  single_leg_bridge: { prop: 'mat', muscles: ['hips', 'leftUpLeg'], cycle: 3.8, camera: 'sideFloor' },
  bent_row: { prop: 'table_bottle', muscles: ['spine2', 'rightArm', 'rightForeArm'], cycle: 3.4, camera: 'side34' },
  backpack_row: { prop: 'backpack_hold', muscles: ['spine2', 'leftArm', 'rightArm'], cycle: 3.4, camera: 'side34' },
  one_arm_row: { prop: 'table_backpack', muscles: ['spine2', 'rightArm', 'spine1'], cycle: 3.4, camera: 'side34' },
  dead_bug: { prop: 'mat', muscles: ['spine', 'spine1', 'hips'], cycle: 4.0, camera: 'sideFloor' },
  farmer_carry: { prop: 'jugs', muscles: ['spine', 'leftForeArm', 'rightForeArm', 'leftUpLeg'], cycle: 1.5, camera: 'front34' },
  step_up: { prop: 'stepbox', muscles: ['leftUpLeg', 'rightUpLeg', 'hips'], cycle: 3.6, camera: 'side34' },
  incline_plank: { prop: 'table', muscles: ['spine', 'spine1', 'hips'], cycle: 3.0, camera: 'side34' },
  rdl: { prop: 'backpack_hold', muscles: ['hips', 'leftUpLeg', 'rightUpLeg', 'spine'], cycle: 3.8, camera: 'side34' },
  reverse_lunge: { prop: 'chair_side', muscles: ['leftUpLeg', 'rightUpLeg', 'hips'], cycle: 3.8, camera: 'side34' },
  side_plank: { prop: 'mat', muscles: ['spine', 'spine1', 'leftArm'], cycle: 3.0, camera: 'frontFloor' },
};

function computeExercisePhase(animKey, t) {
  const spec = EXERCISE_SPECS[animKey] || EXERCISE_SPECS.idle;
  const dur = spec.cycle;
  const cyc = ((t % dur) + dur) % dur / dur;
  if (animKey === 'idle') {
    return { p: 0.5 + 0.5 * Math.sin(t * 1.5), breath: Math.sin(t * 1.5), phaseTxt: 'ยืนผ่อนคลาย · หายใจลึก', breathTxt: 'หายใจสม่ำเสมอ', glow: 0.25 };
  }
  if (animKey === 'incline_plank' || animKey === 'side_plank') {
    const b = Math.sin(t * 2.1);
    return { p: 0.5 + 0.5 * b, breath: b, phaseTxt: 'เกร็งแกนกลางลำตัวตรง', breathTxt: b > 0 ? 'หายใจเข้าลึก' : 'เป่าลมออกช้าๆ', glow: 0.72 + 0.2 * Math.abs(b) };
  }
  if (animKey === 'farmer_carry') {
    return { p: cyc, breath: Math.sin(t * 2.4), phaseTxt: 'เดินมั่นคง ยืดอก ไหล่ตรง', breathTxt: 'หายใจสม่ำเสมอ', glow: 0.58 };
  }
  // Tempo 3-1-2: slow eccentric -> isometric pause -> crisp concentric
  if (cyc < 0.44) {
    const p = smoothstep(cyc / 0.44);
    return { p, breath: 1, phaseTxt: 'ลงช้า 3 วิ คุมจังหวะ', breathTxt: 'หายใจเข้า', glow: 0.3 + p * 0.4 };
  }
  if (cyc < 0.58) {
    return { p: 1, breath: 0, phaseTxt: 'ค้างเกร็งกล้ามเนื้อ 1 วิ', breathTxt: 'เกร็งแกนกลาง', glow: 1.0 };
  }
  if (cyc < 0.88) {
    const p = 1 - smoothstep((cyc - 0.58) / 0.30);
    return { p, breath: -1, phaseTxt: 'ออกแรงดันขึ้น!', breathTxt: 'เป่าลมออก', glow: 0.95 - (1 - p) * 0.3 };
  }
  return { p: 0, breath: 0.3, phaseTxt: 'เตรียมรอบถัดไป', breathTxt: 'คลายไหล่', glow: 0.2 };
}

function applyExerciseKinematics(rig, animKey, t, { celebrateT = 0, smileVal = 0 } = {}) {
  resetRigPose(rig);
  const st = computeExercisePhase(animKey, t);
  const p = st.p;
  const breathe = Math.sin(t * 1.8) * 1.6;
  const H = rig.hScale || 1;
  const armLen = rig.armLen ? (rig.armLen.L.upper + rig.armLen.L.fore) : 0.5 * H;
  const sh = rig.shoulderHalf || 0.17 * H;
  // Pass 1 poses torso + legs (+ whole-body placement); pass 2 solves arms in world space.
  let arms = null;
  let ground = 'stand';

  if (celebrateT > 0) {
    // Joyful victory "V" pump
    const bounce = Math.abs(Math.sin(celebrateT * Math.PI * 3));
    setBoneCharRot(rig, 'spine1', -6 * bounce, 0, 0);
    setBoneCharRot(rig, 'head', -8 * bounce, Math.sin(celebrateT * 8) * 6, 0);
    rig.root.position.y = rig.rootBasePos.y + bounce * 0.08;
    ground = 'none';
    arms = () => {
      for (const s of ['L', 'R']) aimArm(rig, s, sideDir(s, 0.55, 0.8 + 0.1 * bounce, 0.12), sideDir(s, 0.3, 0.95, 0.1 - 0.2 * bounce));
    };
  } else if (animKey === 'idle') {
    // Natural athletic breathing stance with subtle weight shift & head micro-life
    const sway = Math.sin(t * 0.9) * 1.8;
    setBoneCharRot(rig, 'spine', breathe * 0.6, sway * 0.4, 0);
    setBoneCharRot(rig, 'spine1', -1.5 + breathe * 0.8, sway * 0.5, 0);
    setBoneCharRot(rig, 'head', Math.sin(t * 0.7) * 2.2, Math.sin(t * 0.55) * 4.5, 0);
    setBoneCharRot(rig, 'leftUpLeg', -2, 0, 4);
    setBoneCharRot(rig, 'rightUpLeg', -2, 0, -4);
    setBoneCharRot(rig, 'leftLeg', 4, 0, 0);
    setBoneCharRot(rig, 'rightLeg', 4, 0, 0);
    const swing = Math.sin(t * 1.1) * 0.03;
    arms = () => {
      aimArm(rig, 'L', sideDir('L', 0.17, -1, 0.04 + swing), sideDir('L', 0.08, -1, 0.34));
      aimArm(rig, 'R', sideDir('R', 0.17, -1, 0.04 - swing), sideDir('R', 0.08, -1, 0.34));
    };
  } else if (animKey === 'chair_squat' || animKey === 'goblet_squat' || animKey === 'backpack_squat') {
    const deep = animKey === 'backpack_squat' ? 1.08 : 0.96;
    const hipFlex = 82 * p * deep;
    const kneeFlex = 86 * p * deep;
    const torsoLean = (animKey === 'goblet_squat' ? 18 : 26) * p;
    setBoneCharRot(rig, 'spine', torsoLean * 0.55, 0, 0);
    setBoneCharRot(rig, 'spine1', torsoLean * 0.45 + breathe * 0.4, 0, 0);
    setBoneCharRot(rig, 'head', -torsoLean * 0.55, 0, 0);
    setBoneCharRot(rig, 'leftUpLeg', -hipFlex, 4, 7);
    setBoneCharRot(rig, 'rightUpLeg', -hipFlex, -4, -7);
    setBoneCharRot(rig, 'leftLeg', kneeFlex, 0, 0);
    setBoneCharRot(rig, 'rightLeg', kneeFlex, 0, 0);
    setBoneCharRot(rig, 'leftFoot', -(kneeFlex - hipFlex) * 0.8, 0, 0);
    setBoneCharRot(rig, 'rightFoot', -(kneeFlex - hipFlex) * 0.8, 0, 0);
    rig.root.position.z = rig.rootBasePos.z - 0.14 * p;
    arms = () => {
      if (animKey === 'goblet_squat') {
        // Bottle hugged at the sternum, elbows tucked down
        const chest = boneWorld(rig, 'spine2');
        if (!chest) return;
        for (const s of ['L', 'R']) {
          const tgt = chest.clone()
            .add(charToWorldDir(rig, new THREE.Vector3(0, 0, 1)).multiplyScalar(0.24 * H))
            .add(charToWorldDir(rig, new THREE.Vector3(0, -1, 0)).multiplyScalar(0.02 * H))
            .add(charToWorldDir(rig, sideDir(s, 1, 0, 0)).multiplyScalar(0.06 * H));
          reachArm(rig, s, tgt, sideDir(s, 0.45, -1, -0.15));
        }
      } else if (animKey === 'backpack_squat') {
        // Hands hold the backpack straps at chest height
        const chest = boneWorld(rig, 'spine2');
        if (!chest) return;
        for (const s of ['L', 'R']) {
          const tgt = chest.clone()
            .add(charToWorldDir(rig, new THREE.Vector3(0, 0, 1)).multiplyScalar(0.17 * H))
            .add(charToWorldDir(rig, new THREE.Vector3(0, -1, 0)).multiplyScalar(0.07 * H))
            .add(charToWorldDir(rig, sideDir(s, 1, 0, 0)).multiplyScalar(0.11 * H));
          reachArm(rig, s, tgt, sideDir(s, 0.5, -1, -0.3));
        }
      } else {
        // Arms reach forward as a counter-balance while sitting back
        const e = (14 + 70 * p) * DEG;
        for (const s of ['L', 'R']) {
          aimArm(rig, s, sideDir(s, 0.12, -Math.cos(e), Math.sin(e)), sideDir(s, 0.05, -Math.cos(e + 0.12), Math.sin(e + 0.12)));
        }
      }
    };
  } else if (animKey === 'wall_pushup' || animKey === 'incline_pushup' || animKey === 'incline_plank') {
    // Straight plank line pivoting at the hips; hands planted on wall / table edge
    const isWall = animKey === 'wall_pushup';
    const isPlank = animKey === 'incline_plank';
    const lean = isWall ? 16 + 12 * p : isPlank ? 40 + Math.sin(t * 2.2) * 0.8 : 38 + 10 * p;
    setBoneCharRot(rig, 'hips', lean, 0, 0);
    setBoneCharRot(rig, 'head', -lean * (isWall ? 0.55 : 0.4), 0, 0);
    setBoneCharRot(rig, 'leftFoot', -lean * 0.75, 0, 0);
    setBoneCharRot(rig, 'rightFoot', -lean * 0.75, 0, 0);
    ground = 'stand';
    const handY = isWall ? null : 0.71 + 0.035 * H;
    const handZ = isWall ? 0.60 - 0.035 * H : 0.40;
    const reach = armLen * (isPlank ? 0.97 : 0.97 - 0.42 * p);
    arms = () => {
      const S = shoulderMid(rig);
      if (!S) return;
      const hy = isWall ? S.y - 0.03 * H : handY;
      placeShouldersForSupport(rig, hy, handZ, reach);
      for (const s of ['L', 'R']) {
        const Sx = boneWorld(rig, s === 'L' ? 'leftArm' : 'rightArm').x;
        const tgt = new THREE.Vector3(Sx + (s === 'L' ? 1 : -1) * 0.06 * H, hy, handZ);
        reachArm(rig, s, tgt, sideDir(s, 0.75, -0.65, 0));
      }
    };
  } else if (animKey === 'floor_pushup') {
    // Knee push-up: knees on the mat, shins up, straight line knees→shoulders
    ground = 'none';
    setRootCharRot(rig, 70, 0, 0);
    setBoneCharRot(rig, 'head', -30, 0, 0);
    setBoneCharRot(rig, 'leftUpLeg', -8, 0, 3);
    setBoneCharRot(rig, 'rightUpLeg', -8, 0, -3);
    setBoneCharRot(rig, 'leftLeg', 95, 0, 0);
    setBoneCharRot(rig, 'rightLeg', 95, 0, 0);
    const handY = 0.03 * H + 0.024;
    const reach = armLen * (0.96 - 0.45 * p);
    rig.root.position.set(0, 0.5, 0);
    rig.root.updateMatrixWorld(true);
    settleContacts(rig, 'x', 'leftLeg', 0.075 * H, 'leftArm', handY + reach * 0.96, { z: -0.42 });
    arms = () => {
      for (const s of ['L', 'R']) {
        const Sw = boneWorld(rig, s === 'L' ? 'leftArm' : 'rightArm');
        const tgt = new THREE.Vector3(Sw.x + (s === 'L' ? 1 : -1) * 0.1 * H, handY, Sw.z + 0.06 * H);
        reachArm(rig, s, tgt, sideDir(s, 0.7, -0.7, 0));
      }
    };
  } else if (animKey === 'glute_bridge' || animKey === 'single_leg_bridge') {
    // Supine on the mat; shoulders & planted foot stay down, pelvis rises
    ground = 'none';
    const lift = 30 * p;
    setRootCharRot(rig, -90, 0, 0);
    setBoneCharRot(rig, 'spine', -lift * 0.2, 0, 0);
    setBoneCharRot(rig, 'head', 10, 0, 0);
    setBoneCharRot(rig, 'rightUpLeg', -70 + lift * 2.2, 0, -5);
    setBoneCharRot(rig, 'rightLeg', 100 - lift * 0.3, 0, 0);
    setBoneCharRot(rig, 'rightFoot', -20 + lift * 0.3, 0, 0);
    if (animKey === 'single_leg_bridge') {
      setBoneCharRot(rig, 'leftUpLeg', -70 + lift * 2.2, 0, 5);
      setBoneCharRot(rig, 'leftLeg', 8, 0, 0);
    } else {
      setBoneCharRot(rig, 'leftUpLeg', -70 + lift * 2.2, 0, 5);
      setBoneCharRot(rig, 'leftLeg', 100 - lift * 0.3, 0, 0);
      setBoneCharRot(rig, 'leftFoot', -20 + lift * 0.3, 0, 0);
    }
    rig.root.position.set(0, 0.3, 0);
    rig.root.updateMatrixWorld(true);
    settleContacts(rig, 'x', 'leftArm', 0.075 * H, 'rightFoot', 0.08 * H, { x: sh, z: -0.5 });
    arms = () => {
      // Arms long on the mat beside the body, palms pressing down
      for (const s of ['L', 'R']) {
        const o = s === 'L' ? 1 : -1;
        aimArmWorld(rig, s, new THREE.Vector3(0.3 * o, -0.1, 1), new THREE.Vector3(0.12 * o, -0.04, 1));
      }
    };
  } else if (animKey === 'dead_bug') {
    ground = 'none';
    // Alternating left arm + right leg extension vs right arm + left leg
    const s = Math.sin(t * 1.8);
    const extA = clamp(s, 0, 1);
    const extB = clamp(-s, 0, 1);
    setRootCharRot(rig, -90, 0, 0);
    setBoneCharRot(rig, 'head', 10, 0, 0);
    setBoneCharRot(rig, 'rightUpLeg', -90 + 62 * extA, 0, -4);
    setBoneCharRot(rig, 'rightLeg', 90 - 78 * extA, 0, 0);
    setBoneCharRot(rig, 'leftUpLeg', -90 + 62 * extB, 0, 4);
    setBoneCharRot(rig, 'leftLeg', 90 - 78 * extB, 0, 0);
    rig.root.position.set(0, 0.3, 0);
    rig.root.updateMatrixWorld(true);
    settleContacts(rig, 'x', 'leftArm', 0.075 * H, 'hips', 0.1 * H, { x: sh, z: -0.42 });
    arms = () => {
      // Arms point to the ceiling, then reach overhead just above the floor
      const eL = 72 * extA * DEG;
      const eR = 72 * extB * DEG;
      aimArm(rig, 'L', sideDir('L', 0.08, Math.sin(eL), Math.cos(eL)), sideDir('L', 0.06, Math.sin(eL), Math.cos(eL)));
      aimArm(rig, 'R', sideDir('R', 0.08, Math.sin(eR), Math.cos(eR)), sideDir('R', 0.06, Math.sin(eR), Math.cos(eR)));
    };
  } else if (animKey === 'side_plank') {
    // Knee-safe side plank on the right forearm, knees bent, top arm to the sky
    ground = 'none';
    const hold = Math.sin(t * 2.1);
    setRootCharRot(rig, 0, 0, 72);
    setBoneCharRot(rig, 'leftUpLeg', -18, 0, 0);
    setBoneCharRot(rig, 'rightUpLeg', -18, 0, 0);
    setBoneCharRot(rig, 'leftLeg', 70, 0, 0);
    setBoneCharRot(rig, 'rightLeg', 70, 0, 0);
    setBoneCharRot(rig, 'head', 0, 0, 8);
    arms = () => {
      // Support arm: upper arm straight down to the mat, forearm flat pointing forward
      rig.root.position.set(0, 0.6, 0);
      for (let i = 0; i < 2; i++) {
        aimArmWorld(rig, 'R', new THREE.Vector3(0, -1, 0.02), new THREE.Vector3(0.12, -0.04, 1));
        settleContacts(rig, 'z', 'rightForeArm', 0.05 * H, 'rightFoot', (0.06 + 0.01 * hold) * H, { x: -0.38, z: 0 });
      }
      aimArmWorld(rig, 'R', new THREE.Vector3(0, -1, 0.02), new THREE.Vector3(0.12, -0.04, 1));
      aimArmWorld(rig, 'L', new THREE.Vector3(0.05, 1, 0.08), new THREE.Vector3(0.04, 1, 0.12));
    };
  } else if (animKey === 'bent_row' || animKey === 'one_arm_row') {
    setBoneCharRot(rig, 'spine', 26, 0, 0);
    setBoneCharRot(rig, 'spine1', 26, -6 * p, 0);
    setBoneCharRot(rig, 'head', -30, 0, 0);
    setBoneCharRot(rig, 'leftUpLeg', -26, 0, 5);
    setBoneCharRot(rig, 'leftLeg', 26, 0, 0);
    setBoneCharRot(rig, 'rightUpLeg', 14, 0, -5);
    setBoneCharRot(rig, 'rightLeg', 18, 0, 0);
    arms = () => {
      // Left hand braced on the bench; right elbow drives back past the ribs
      const handY = 0.71 + 0.035 * H;
      placeShouldersForSupport(rig, handY, 0.42, armLen * 0.92);
      const Sl = boneWorld(rig, 'leftArm');
      reachArm(rig, 'L', new THREE.Vector3(Sl.x + 0.03, handY, 0.42), sideDir('L', 0.6, -0.4, -0.6));
      const up = new THREE.Vector3(0, -1, 0.06).lerp(new THREE.Vector3(-0.1, -0.3, -0.95), p);
      aimArmWorld(rig, 'R', up, new THREE.Vector3(0, -1, 0.05 - 0.15 * p));
    };
  } else if (animKey === 'backpack_row') {
    setBoneCharRot(rig, 'spine', 25, 0, 0);
    setBoneCharRot(rig, 'spine1', 24, 0, 0);
    setBoneCharRot(rig, 'head', -28, 0, 0);
    setBoneCharRot(rig, 'leftUpLeg', -24, 0, 5);
    setBoneCharRot(rig, 'rightUpLeg', -24, 0, -5);
    setBoneCharRot(rig, 'leftLeg', 24, 0, 0);
    setBoneCharRot(rig, 'rightLeg', 24, 0, 0);
    arms = () => {
      for (const s of ['L', 'R']) {
        const o = s === 'L' ? 1 : -1;
        const up = new THREE.Vector3(0.05 * o, -1, 0.08).lerp(new THREE.Vector3(0.18 * o, -0.3, -0.92), p);
        aimArmWorld(rig, s, up, new THREE.Vector3(-0.02 * o, -1, 0.06 - 0.12 * p));
      }
    };
  } else if (animKey === 'rdl') {
    const hinge = 58 * p;
    setBoneCharRot(rig, 'spine', hinge * 0.55, 0, 0);
    setBoneCharRot(rig, 'spine1', hinge * 0.45, 0, 0);
    setBoneCharRot(rig, 'head', -hinge * 0.5, 0, 0);
    setBoneCharRot(rig, 'leftUpLeg', -16 - 14 * p, 0, 5);
    setBoneCharRot(rig, 'rightUpLeg', -16 - 14 * p, 0, -5);
    setBoneCharRot(rig, 'leftLeg', 18 + 10 * p, 0, 0);
    setBoneCharRot(rig, 'rightLeg', 18 + 10 * p, 0, 0);
    arms = () => {
      // Arms hang plumb, backpack sliding down the thighs
      for (const s of ['L', 'R']) {
        const o = s === 'L' ? 1 : -1;
        aimArmWorld(rig, s, new THREE.Vector3(-0.06 * o, -1, 0.1 + 0.1 * p), new THREE.Vector3(-0.08 * o, -1, 0.06));
      }
    };
  } else if (animKey === 'farmer_carry') {
    const stride = Math.sin(p * Math.PI * 2);
    const bounce = Math.abs(Math.cos(p * Math.PI * 2));
    setBoneCharRot(rig, 'spine', 2, stride * 5, 0);
    setBoneCharRot(rig, 'spine1', -2, -stride * 4, 0);
    setBoneCharRot(rig, 'leftUpLeg', -stride * 24 - 4, 0, 3);
    setBoneCharRot(rig, 'rightUpLeg', stride * 24 - 4, 0, -3);
    setBoneCharRot(rig, 'leftLeg', Math.max(4, stride * 28 + 10), 0, 0);
    setBoneCharRot(rig, 'rightLeg', Math.max(4, -stride * 28 + 10), 0, 0);
    rig.root.position.y = rig.rootBasePos.y + bounce * 0.025;
    arms = () => {
      // Heavy jugs: arms long and steady at the sides
      for (const s of ['L', 'R']) aimArm(rig, s, sideDir(s, 0.2, -1, 0.02 * stride * (s === 'L' ? 1 : -1)), sideDir(s, 0.16, -1, 0.04));
    };
  } else if (animKey === 'step_up') {
    // Left foot climbs onto the step box (0.21 m) and stands tall
    const climb = p;
    setBoneCharRot(rig, 'spine', 10 * (1 - climb * 0.5), 0, 0);
    setBoneCharRot(rig, 'leftUpLeg', -52 * (1 - climb) - 8 * climb, 0, 4);
    setBoneCharRot(rig, 'leftLeg', 56 * (1 - climb) + 6 * climb, 0, 0);
    setBoneCharRot(rig, 'rightUpLeg', 8 * (1 - climb) - 24 * climb, 0, -4);
    setBoneCharRot(rig, 'rightLeg', 10 * (1 - climb) + 32 * climb, 0, 0);
    rig.root.position.y = rig.rootBasePos.y + 0.21 * climb;
    rig.root.position.z = rig.rootBasePos.z - 0.16 + 0.26 * climb;
    ground = 'none';
    arms = () => {
      const sw = 0.35 * (climb - 0.5);
      aimArm(rig, 'L', sideDir('L', 0.14, -1, 0.12 + sw), sideDir('L', 0.08, -0.7, 0.75 + sw));
      aimArm(rig, 'R', sideDir('R', 0.14, -1, 0.12 - sw), sideDir('R', 0.08, -0.7, 0.75 - sw));
    };
  } else if (animKey === 'reverse_lunge') {
    setBoneCharRot(rig, 'spine', 6 * p, 0, 0);
    // Left leg stays front, right leg steps back and drops the knee
    setBoneCharRot(rig, 'leftUpLeg', -62 * p, 0, 4);
    setBoneCharRot(rig, 'leftLeg', 66 * p, 0, 0);
    setBoneCharRot(rig, 'rightUpLeg', 26 * p, 0, -4);
    setBoneCharRot(rig, 'rightLeg', 68 * p, 0, 0);
    arms = () => {
      // Left hand steadies on the chair back, right arm relaxed for balance
      reachArm(rig, 'L', new THREE.Vector3(0.40, 0.9 + 0.035 * H, 0.08), sideDir('L', 0.5, -1, -0.3));
      aimArm(rig, 'R', sideDir('R', 0.16, -1, 0.06), sideDir('R', 0.08, -1, 0.32));
    };
  }

  // Smooth ground foot-locking for standing moves so shoes sit firmly on floor Y = 0
  if (ground === 'stand') groundStandingFeet(rig, 0.085 * H);
  rig.root.updateMatrixWorld(true);
  if (arms) arms();

  // Apply celebratory smile morph if available
  const targetSmile = celebrateT > 0 ? 0.95 : smileVal;
  for (const m of rig.skinnedMeshes) {
    if (m.morphTargetDictionary && 'Smile' in m.morphTargetDictionary) {
      const idx = m.morphTargetDictionary.Smile;
      m.morphTargetInfluences[idx] = lerp(m.morphTargetInfluences[idx] || 0, targetSmile, 0.2);
    }
  }

  return st;
}

// ── Build Sleek 3D Gym Props & Biometric Stage ────────────────────────────────
function buildStudioProps(scene) {
  const props = new THREE.Group();
  scene.add(props);

  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.65 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72, metalness: 0.1 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x10d998, emissive: 0x065f46, emissiveIntensity: 0.45, roughness: 0.3 });
  const glassWallMat = new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.16, roughness: 0.15, metalness: 0.1 });
  const bottleMat = new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75, roughness: 0.15 });
  const packMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 });

  // 1. Modern Studio Chair
  const chair = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.44), padMat);
  seat.position.set(0, 0.46, -0.42);
  seat.castShadow = true;
  chair.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.04), padMat);
  back.position.set(0, 0.68, -0.62);
  chair.add(back);
  for (const [lx, lz] of [[-0.2, -0.22], [0.2, -0.22], [-0.2, -0.60], [0.2, -0.60]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.46, 10), darkMetal);
    leg.position.set(lx, 0.23, lz);
    chair.add(leg);
  }
  props.add(chair);

  // 2. Side Chair (for Reverse Lunge balance)
  const chairSide = chair.clone();
  chairSide.position.set(1.0, 0, 0.08);
  chairSide.rotation.y = Math.PI / 2; // backrest faces the athlete, within arm's reach
  props.add(chairSide);

  // 3. Glass Training Wall (Wall Push-up)
  const wall = new THREE.Group();
  const pane = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.0, 0.04), glassWallMat);
  pane.position.set(0, 1.0, 0.62);
  wall.add(pane);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.03, 0.05), accentMat);
  rim.position.set(0, 0.02, 0.62);
  wall.add(rim);
  props.add(wall);

  // 4. Training Table / Bench (Incline Push-up, Plank, Bent Row)
  const table = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.48), padMat);
  top.position.set(0, 0.68, 0.56);
  top.castShadow = true;
  table.add(top);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.015, 0.49), accentMat);
  trim.position.set(0, 0.645, 0.56);
  table.add(trim);
  for (const [lx, lz] of [[-0.38, 0.36], [0.38, 0.36], [-0.38, 0.76], [0.38, 0.76]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.66, 10), darkMetal);
    leg.position.set(lx, 0.33, lz);
    table.add(leg);
  }
  props.add(table);

  // 5. Exercise Yoga Mat
  const mat = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.024, 1.95), new THREE.MeshStandardMaterial({ color: 0x0d2b35, roughness: 0.85 }));
  mat.position.set(0, 0.012, 0);
  mat.receiveShadow = true;
  props.add(mat);

  // 6. Plyo Step Box (Step-up)
  const stepbox = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.21, 0.42), padMat);
  box.position.set(0, 0.105, 0.22);
  box.castShadow = true;
  box.receiveShadow = true;
  stepbox.add(box);
  const boxRim = new THREE.Mesh(new THREE.BoxGeometry(0.69, 0.02, 0.43), accentMat);
  boxRim.position.set(0, 0.20, 0.22);
  stepbox.add(boxRim);
  props.add(stepbox);

  // 7. Hand-tracked Dynamic Objects (Water Bottle, Backpack, Water Jugs)
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.26, 16), bottleMat);
  props.add(bottle);

  const backpack = new THREE.Group();
  const bpBody = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.38, 0.14), packMat);
  const bpStripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.145), accentMat);
  bpStripe.position.y = 0.06;
  backpack.add(bpBody, bpStripe);
  props.add(backpack);

  const jugL = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.24, 14), bottleMat);
  const jugR = jugL.clone();
  props.add(jugL, jugR);

  const map = { chair, chairSide, wall, table, mat, stepbox, bottle, backpack, jugL, jugR };
  for (const o of Object.values(map)) o.visible = false;
  return map;
}

function updateStudioProps(propMap, propKey, rig) {
  for (const o of Object.values(propMap)) o.visible = false;
  if (!propKey) return;
  if (propKey === 'chair' || propKey === 'chair_bottle' || propKey === 'chair_backpack') propMap.chair.visible = true;
  if (propKey === 'chair_side') propMap.chairSide.visible = true;
  if (propKey === 'wall') propMap.wall.visible = true;
  if (propKey === 'table' || propKey === 'table_bottle' || propKey === 'table_backpack') propMap.table.visible = true;
  if (propKey === 'mat') propMap.mat.visible = true;
  if (propKey === 'stepbox') propMap.stepbox.visible = true;

  if (!rig) return;
  const pL = new THREE.Vector3();
  const pR = new THREE.Vector3();
  const pSpine = new THREE.Vector3();
  rig.bones.leftHand?.getWorldPosition(pL);
  rig.bones.rightHand?.getWorldPosition(pR);
  rig.bones.spine2?.getWorldPosition(pSpine);

  if (propKey === 'chair_bottle' && rig.bones.leftHand && rig.bones.rightHand) {
    propMap.bottle.visible = true;
    propMap.bottle.position.copy(pL).lerp(pR, 0.5).add(new THREE.Vector3(0, 0, 0.06));
    propMap.bottle.rotation.set(0, 0, 0);
  } else if (propKey === 'table_bottle' && rig.bones.rightHand) {
    propMap.bottle.visible = true;
    propMap.bottle.position.copy(pR).add(new THREE.Vector3(0, -0.06, 0));
    propMap.bottle.rotation.set(Math.PI / 2, 0, 0);
  } else if (propKey === 'chair_backpack' && rig.bones.spine2) {
    propMap.backpack.visible = true;
    propMap.backpack.position.copy(pSpine).add(new THREE.Vector3(0, -0.02, -0.17));
    propMap.backpack.rotation.set(0.18, 0, 0);
  } else if (propKey === 'backpack_hold' && rig.bones.leftHand && rig.bones.rightHand) {
    propMap.backpack.visible = true;
    propMap.backpack.position.copy(pL).lerp(pR, 0.5).add(new THREE.Vector3(0, -0.12, 0.04));
    propMap.backpack.rotation.set(0, 0, 0);
  } else if (propKey === 'table_backpack' && rig.bones.rightHand) {
    propMap.backpack.visible = true;
    propMap.backpack.position.copy(pR).add(new THREE.Vector3(0, -0.16, 0));
    propMap.backpack.rotation.set(0, Math.PI / 2, 0);
  } else if (propKey === 'jugs' && rig.bones.leftHand && rig.bones.rightHand) {
    propMap.jugL.visible = true;
    propMap.jugR.visible = true;
    propMap.jugL.position.copy(pL).add(new THREE.Vector3(0.03, -0.12, 0));
    propMap.jugR.position.copy(pR).add(new THREE.Vector3(-0.03, -0.12, 0));
  }
}

// ── Camera Presets ────────────────────────────────────────────────────────────
const CAM_PRESETS = {
  front: { pos: [0, 1.2, 2.85], target: [0, 1.0, 0] },
  front34: { pos: [1.4, 1.28, 2.55], target: [0, 0.98, 0] },
  side34: { pos: [2.2, 1.22, 1.6], target: [0, 0.92, 0.08] },
  side: { pos: [2.75, 1.12, 0.05], target: [0, 0.95, 0] },
  sideFloor: { pos: [2.10, 0.88, 1.05], target: [0, 0.38, 0] },
  frontFloor: { pos: [0.35, 0.85, 2.25], target: [0, 0.36, 0] },
  closeup: { pos: [0.36, 1.66, 1.1], target: [0, 1.6, 0] },
};

// ── Main Interactive 3D Viewport Instance ─────────────────────────────────────
function mountAvatarStage(containerEl, opts = {}) {
  if (!containerEl) return null;

  // Cleanup previous instance on same container cleanly
  if (containerEl._wahid3dCleanup) {
    try { containerEl._wahid3dCleanup(); } catch (_) {}
  }

  const heightPx = Number(opts.height || 370);
  const uid = 'av3d_' + Math.random().toString(36).slice(2, 7);
  const showControls = opts.showControls !== false;
  const compact = Boolean(opts.compact);

  containerEl.innerHTML = `
    <div class="av3d-shell" id="${uid}_shell" style="position:relative;width:100%;height:${heightPx}px;border-radius:18px;overflow:hidden;background:radial-gradient(circle at 50% 24%, rgba(16,217,152,0.14), rgba(10,16,28,0.97) 68%);border:1px solid rgba(16,217,152,0.26);box-shadow:inset 0 0 36px rgba(0,0,0,0.55);">
      <canvas id="${uid}_cv" style="width:100%;height:100%;display:block;touch-action:none;"></canvas>
      <div id="${uid}_loading" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(6,9,15,0.72);backdrop-filter:blur(6px);z-index:5;transition:opacity .25s ease;">
        <div style="width:34px;height:34px;border:3px solid rgba(16,217,152,0.25);border-top-color:#10D998;border-radius:50%;animation:av3dSpin .85s linear infinite;"></div>
        <div style="font-size:12.5px;color:#CBD5E1;font-weight:600;">กำลังปลุกอวาตาร์ 3D Bio-Twin…</div>
      </div>
      <div id="${uid}_hud_top" style="position:absolute;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;pointer-events:none;z-index:4;">
        <div style="display:flex;flex-wrap:wrap;gap:5px;pointer-events:auto;min-width:0;max-width:${compact ? '56%' : '62%'};">
          <span id="${uid}_badge" style="font-size:11px;font-weight:700;padding:4px 9px;border-radius:999px;background:rgba(8,14,26,0.82);border:1px solid rgba(16,217,152,0.42);color:#6EE7B7;backdrop-filter:blur(8px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">🧬 3D Bio-Twin</span>
          <span id="${uid}_phase_pill" style="display:none;font-size:11px;font-weight:600;padding:4px 9px;border-radius:999px;background:rgba(8,14,26,0.78);border:1px solid rgba(56,189,248,0.38);color:#BAE6FD;backdrop-filter:blur(8px);white-space:nowrap;"></span>
        </div>
        ${showControls ? `
        <div style="display:flex;gap:4px;pointer-events:auto;">
          <button type="button" data-av-cam="front34" title="มุม 3/4" style="border:1px solid rgba(148,163,184,0.28);background:rgba(8,14,26,0.76);color:#E2E8F0;border-radius:9px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;backdrop-filter:blur(8px);">3/4</button>
          <button type="button" data-av-cam="side" title="มุมด้านข้างเช็กท่า" style="border:1px solid rgba(148,163,184,0.28);background:rgba(8,14,26,0.76);color:#E2E8F0;border-radius:9px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;backdrop-filter:blur(8px);">ข้าง</button>
          <button type="button" data-av-cam="closeup" title="ซูมใบหน้า" style="border:1px solid rgba(148,163,184,0.28);background:rgba(8,14,26,0.76);color:#E2E8F0;border-radius:9px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;backdrop-filter:blur(8px);">หน้า</button>
          <button type="button" data-av-auto="1" title="หมุน 360° อัตโนมัติ" style="border:1px solid rgba(148,163,184,0.28);background:rgba(8,14,26,0.76);color:#E2E8F0;border-radius:9px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;backdrop-filter:blur(8px);">360°</button>
        </div>` : ''}
      </div>
      <div id="${uid}_hud_bot" style="position:absolute;bottom:8px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;pointer-events:none;z-index:4;">
        <div id="${uid}_breath" style="font-size:10.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:rgba(8,14,26,0.68);border:1px solid rgba(148,163,184,0.2);color:#CBD5E1;backdrop-filter:blur(6px);white-space:nowrap;">หมุน 360° · ซูมได้</div>
        ${showControls && !compact ? `
        <div style="display:flex;gap:4px;pointer-events:auto;">
          <button type="button" data-av-spd="0.5" style="border:1px solid rgba(148,163,184,0.26);background:rgba(8,14,26,0.76);color:#CBD5E1;border-radius:8px;padding:3px 7px;font-size:11px;font-weight:700;cursor:pointer;">0.5×</button>
          <button type="button" data-av-spd="1" style="border:1px solid rgba(16,217,152,0.5);background:rgba(16,217,152,0.18);color:#6EE7B7;border-radius:8px;padding:3px 7px;font-size:11px;font-weight:700;cursor:pointer;">1×</button>
          <button type="button" data-av-spd="1.5" style="border:1px solid rgba(148,163,184,0.26);background:rgba(8,14,26,0.76);color:#CBD5E1;border-radius:8px;padding:3px 7px;font-size:11px;font-weight:700;cursor:pointer;">1.5×</button>
          <button type="button" data-av-pause="1" style="border:1px solid rgba(148,163,184,0.26);background:rgba(8,14,26,0.76);color:#CBD5E1;border-radius:8px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer;">⏸</button>
        </div>` : ''}
      </div>
    </div>`;

  if (!document.getElementById('av3d-spin-style')) {
    const st = document.createElement('style');
    st.id = 'av3d-spin-style';
    st.textContent = '@keyframes av3dSpin { to { transform: rotate(360deg); } }';
    document.head.appendChild(st);
  }

  const shell = containerEl.querySelector(`#${uid}_shell`);
  const canvas = containerEl.querySelector(`#${uid}_cv`);
  const loadingEl = containerEl.querySelector(`#${uid}_loading`);
  const badgeEl = containerEl.querySelector(`#${uid}_badge`);
  const phasePill = containerEl.querySelector(`#${uid}_phase_pill`);
  const breathEl = containerEl.querySelector(`#${uid}_breath`);

  // Check WebGL availability cleanly (graceful fallback if unsupported)
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (err) {
    loadingEl.innerHTML = `<div style="font-size:12.5px;color:#FCA5A5;text-align:center;padding:16px;">อุปกรณ์ไม่รองรับ WebGL 3D (${err.message})</div>`;
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  // Studio IBL environment for lifelike PBR skin, eyes & fabric sheen!
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.52;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
  camera.position.set(1.35, 1.20, 2.45);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.92, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 0.75;
  controls.maxDistance = 4.6;
  controls.maxPolarAngle = Math.PI * 0.51;
  controls.minPolarAngle = 0.25;
  controls.autoRotate = Boolean(opts.autoRotate);
  controls.autoRotateSpeed = 1.1;

  // 3-Point Athletic Studio Lighting
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.85);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.1);
  keyLight.position.set(2.2, 3.6, 2.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 12;
  keyLight.shadow.camera.left = -2.0;
  keyLight.shadow.camera.right = 2.0;
  keyLight.shadow.camera.top = 2.5;
  keyLight.shadow.camera.bottom = -0.5;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimJade = new THREE.DirectionalLight(0x10d998, 1.45);
  rimJade.position.set(-2.4, 2.2, -2.2);
  scene.add(rimJade);

  const fillCyan = new THREE.DirectionalLight(0x38bdf8, 0.75);
  fillCyan.position.set(-2.0, 1.5, 1.8);
  scene.add(fillCyan);

  // Bio-Gym Pedestal Floor with Glowing Telemetry Ring
  const floorGeo = new THREE.CircleGeometry(1.45, 64);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b1322, roughness: 0.42, metalness: 0.25 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x10d998, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const ringOuter = new THREE.Mesh(new THREE.RingGeometry(0.92, 0.955, 64), ringMat);
  ringOuter.rotation.x = -Math.PI / 2;
  ringOuter.position.y = 0.003;
  scene.add(ringOuter);

  const ringInner = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.635, 64),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
  );
  ringInner.rotation.x = -Math.PI / 2;
  ringInner.position.y = 0.004;
  scene.add(ringInner);

  // Studio Props
  const propMap = buildStudioProps(scene);

  // Muscle Activation Volumetric Halo Spheres (pool of 4)
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x10d998, transparent: true, opacity: 0.0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const halos = Array.from({ length: 4 }, () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), haloMat.clone());
    m.visible = false;
    scene.add(m);
    return m;
  });

  // Celebration 3D Spark Particles
  const sparkCount = 48;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkVel = Array.from({ length: sparkCount }, () => new THREE.Vector3());
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({ color: 0xf5b041, size: 0.045, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  scene.add(sparks);

  // Stage State
  const state = {
    rig: null,
    currentGlbUrl: '',
    animKey: opts.animKey || 'idle',
    speed: 1.0,
    paused: false,
    dna: opts.dna || {},
    weightKg: Number(opts.currentKg || 103.2),
    goalKg: Number(opts.goalKg || 80.0),
    startKg: Number(opts.startKg || 104.0),
    celebrateT: 0,
    simTime: 0,
    lastNow: performance.now(),
    stopped: false,
    visible: true,
    camTargetPos: null,
    camTargetLook: null,
    lastPhaseTxt: '',
  };

  function setCameraPreset(presetName, instant = false) {
    const p = CAM_PRESETS[presetName] || CAM_PRESETS.front34;
    if (instant) {
      camera.position.set(...p.pos);
      controls.target.set(...p.target);
      controls.update();
      state.camTargetPos = null;
      state.camTargetLook = null;
    } else {
      state.camTargetPos = new THREE.Vector3(...p.pos);
      state.camTargetLook = new THREE.Vector3(...p.target);
    }
  }

  function applyWeightMorphs() {
    const rig = state.rig;
    if (!rig) return;
    const span = Math.max(4, state.startKg - state.goalKg);
    const heavyT = clamp((state.weightKg - state.goalKg) / span, 0, 1.05);
    const muscleT = clamp(1 - heavyT * 0.72, 0.15, 0.95);

    if (rig.hasWeightMorph) {
      for (const m of rig.skinnedMeshes) {
        if (!m.morphTargetDictionary || !m.morphTargetInfluences) continue;
        if ('WeightHeavy' in m.morphTargetDictionary) {
          m.morphTargetInfluences[m.morphTargetDictionary.WeightHeavy] = heavyT;
        }
        if ('MuscleTone' in m.morphTargetDictionary) {
          m.morphTargetInfluences[m.morphTargetDictionary.MuscleTone] = muscleT;
        }
      }
    } else {
      // Graceful subtle body-proportion scaling for external custom GLBs (MetaPerson/Mixamo)
      const girth = 0.94 + heavyT * 0.15;
      rig.root.scale.set(girth, 1.0, girth);
    }
    // Update floor ring color from warm amber (heavy) -> vibrant emerald (near goal!)
    const ringCol = new THREE.Color().setHex(0x10d998).lerp(new THREE.Color().setHex(0xf5b041), clamp(heavyT * 0.75, 0, 0.75));
    ringMat.color.copy(ringCol);
  }

  function applyDna(dna) {
    if (!dna) return;
    state.dna = dna;
    const rig = state.rig;
    if (!rig) return;

    const setMatColor = (name, hex, tintScale = 1.0) => {
      const m = rig.materialsByName[name];
      if (!m || !hex) return;
      const c = new THREE.Color(hex);
      if (tintScale !== 1.0) c.multiplyScalar(tintScale);
      if (m.color) m.color.copy(c);
    };

    // Only override materials on our parametric MPFB2 Bio-Twin (keep custom MetaPerson photoreal textures intact!)
    if (rig.materialsByName.Mat_Skin) {
      setMatColor('Mat_Skin', dna.skinToneHex || '#C89876');
      setMatColor('Mat_Lips', dna.skinToneHex || '#C89876', 0.78);
    }
    if (rig.materialsByName.Mat_Hair) setMatColor('Mat_Hair', dna.hairColorHex || '#1C1A19');
    if (rig.materialsByName.Mat_Beard) setMatColor('Mat_Beard', dna.hairColorHex || '#1C1A19');
    if (rig.materialsByName.Mat_Shirt) setMatColor('Mat_Shirt', dna.shirtColorHex || '#162A3A');
    if (rig.materialsByName.Mat_Shorts) setMatColor('Mat_Shorts', dna.shortsColorHex || '#111827');
    if (rig.materialsByName.Mat_Shoes) setMatColor('Mat_Shoes', dna.shoeColorHex || '#1E293B');
    if (rig.materialsByName.Mat_Accent) {
      setMatColor('Mat_Accent', dna.accentColorHex || '#10D998');
      if (rig.materialsByName.Mat_Accent.emissive) {
        rig.materialsByName.Mat_Accent.emissive.set(dna.accentColorHex || '#10D998');
      }
    }

    // Modular hairstyles, beard & glasses visibility
    const hairMap = {
      short_fade: 'Hair_ShortFade',
      side_part: 'Hair_SidePart',
      buzz: 'Hair_Buzz',
      bald: '',
    };
    const activeHair = hairMap[dna.hairStyle] ?? 'Hair_ShortFade';
    for (const hName of ['Hair_ShortFade', 'Hair_SidePart', 'Hair_Buzz']) {
      if (rig.namedObjects[hName]) {
        rig.namedObjects[hName].visible = (hName === activeHair);
      }
    }
    if (rig.namedObjects.Beard_Short) {
      rig.namedObjects.Beard_Short.visible = (dna.facialHair === 'short_beard' || dna.facialHair === 'stubble');
      const bm = rig.materialsByName.Mat_Beard;
      if (bm) {
        bm.transparent = dna.facialHair === 'stubble';
        bm.opacity = dna.facialHair === 'stubble' ? 0.45 : 0.95;
      }
    }
    if (rig.namedObjects.Glasses_Rect) {
      rig.namedObjects.Glasses_Rect.visible = (dna.glasses === 'rect');
    }

    // Facial shape morph targets
    for (const m of rig.skinnedMeshes) {
      if (!m.morphTargetDictionary || !m.morphTargetInfluences) continue;
      if ('FaceRound' in m.morphTargetDictionary && dna.faceRoundness != null) {
        m.morphTargetInfluences[m.morphTargetDictionary.FaceRound] = clamp(dna.faceRoundness, 0, 1);
      }
      if ('JawStrong' in m.morphTargetDictionary && dna.jawStrength != null) {
        m.morphTargetInfluences[m.morphTargetDictionary.JawStrong] = clamp(dna.jawStrength, 0, 1);
      }
    }
  }

  async function loadModel(glbUrl, label = '') {
    const url = glbUrl || '/models/wahid-biotwin-base.glb?v=5';
    if (state.currentGlbUrl === url && state.rig) {
      applyDna(state.dna);
      applyWeightMorphs();
      return;
    }
    loadingEl.style.opacity = '1';
    loadingEl.style.display = 'flex';
    try {
      const gltf = await parseGlbFresh(url);
      if (state.stopped) return;
      if (state.rig) {
        scene.remove(state.rig.root);
      }
      const root = gltf.scene;
      scene.add(root);
      state.rig = calibrateRig(root, (Number(state.dna?.heightCm) || 172) / 100);
      state.currentGlbUrl = url;
      applyDna(state.dna);
      applyWeightMorphs();
      const spec = EXERCISE_SPECS[state.animKey] || EXERCISE_SPECS.idle;
      setCameraPreset(opts.camera || spec.camera || 'front34', true);
      if (badgeEl) {
        badgeEl.textContent = label || (opts.badge || '🧬 3D Bio-Twin');
      }
      loadingEl.style.opacity = '0';
      setTimeout(() => { if (loadingEl) loadingEl.style.display = 'none'; }, 260);
    } catch (err) {
      console.error('[WahidAvatar3D] Load failed:', err);
      if (loadingEl) {
        loadingEl.innerHTML = `<div style="font-size:12px;color:#FDE68A;text-align:center;padding:12px;">⚠️ โหลดโมเดล 3D ไม่สำเร็จ (${err.message})</div>`;
      }
    }
  }

  function setExercise(animKey, badgeText = '') {
    state.animKey = EXERCISE_SPECS[animKey] ? animKey : 'idle';
    const spec = EXERCISE_SPECS[state.animKey];
    setCameraPreset(spec.camera || 'front34', false);
    if (badgeText && badgeEl) badgeEl.textContent = badgeText;
    if (phasePill) phasePill.style.display = state.animKey === 'idle' ? 'none' : 'inline-block';
  }

  function setWeightKg(kg, goalKg = state.goalKg, startKg = state.startKg) {
    state.weightKg = Number(kg) || state.weightKg;
    state.goalKg = Number(goalKg) || state.goalKg;
    state.startKg = Number(startKg) || state.startKg;
    applyWeightMorphs();
  }

  function triggerCelebration() {
    state.celebrateT = 1.6;
    const arr = sparkGeo.attributes.position.array;
    for (let i = 0; i < sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 1.3;
      arr[i * 3] = (Math.random() - 0.5) * 0.25;
      arr[i * 3 + 1] = 1.15 + Math.random() * 0.35;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 0.25;
      sparkVel[i].set(Math.cos(a) * spd, 1.2 + Math.random() * 1.4, Math.sin(a) * spd);
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkMat.opacity = 1.0;
  }

  // Bind HUD buttons
  shell.querySelectorAll('[data-av-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      controls.autoRotate = false;
      setCameraPreset(btn.dataset.avCam, false);
    });
  });
  shell.querySelector('[data-av-auto]')?.addEventListener('click', (e) => {
    controls.autoRotate = !controls.autoRotate;
    e.currentTarget.style.borderColor = controls.autoRotate ? 'rgba(16,217,152,0.75)' : 'rgba(148,163,184,0.28)';
    e.currentTarget.style.color = controls.autoRotate ? '#6EE7B7' : '#E2E8F0';
  });
  shell.querySelectorAll('[data-av-spd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.speed = Number(btn.dataset.avSpd) || 1.0;
      shell.querySelectorAll('[data-av-spd]').forEach((b) => {
        const active = b === btn;
        b.style.borderColor = active ? 'rgba(16,217,152,0.55)' : 'rgba(148,163,184,0.26)';
        b.style.background = active ? 'rgba(16,217,152,0.18)' : 'rgba(8,14,26,0.76)';
        b.style.color = active ? '#6EE7B7' : '#CBD5E1';
      });
    });
  });
  shell.querySelector('[data-av-pause]')?.addEventListener('click', (e) => {
    state.paused = !state.paused;
    e.currentTarget.textContent = state.paused ? '▶' : '⏸';
  });

  // Resize & visibility observer (auto-pause when hidden/offscreen!)
  function syncSize() {
    const rect = shell.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(120, Math.round(rect.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  syncSize();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
  if (ro) ro.observe(shell);

  let rafId = null;
  const io = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver((entries) => {
      state.visible = entries.some((e) => e.isIntersecting);
      if (state.visible && !state.stopped && !rafId) {
        state.lastNow = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    }, { threshold: 0.02 })
    : null;
  if (io) io.observe(shell);

  function tick(now) {
    rafId = null;
    if (state.stopped || !canvas.isConnected) { cleanup(); return; }
    if (document.hidden || !state.visible) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - state.lastNow) / 1000));
    state.lastNow = now;

    if (!state.paused) {
      state.simTime += dt * state.speed;
    }

    // Smooth camera preset transition
    if (state.camTargetPos && state.camTargetLook) {
      camera.position.lerp(state.camTargetPos, 0.11);
      controls.target.lerp(state.camTargetLook, 0.11);
      if (camera.position.distanceTo(state.camTargetPos) < 0.015) {
        state.camTargetPos = null;
        state.camTargetLook = null;
      }
    }
    controls.update();

    // Update skeleton, props & biometric muscle activation halos
    if (state.rig) {
      if (state.celebrateT > 0) state.celebrateT = Math.max(0, state.celebrateT - dt);
      const st = applyExerciseKinematics(state.rig, state.animKey, state.simTime, {
        celebrateT: state.celebrateT,
        smileVal: state.animKey === 'idle' ? 0.18 : 0.05,
      });
      const spec = EXERCISE_SPECS[state.animKey] || EXERCISE_SPECS.idle;
      updateStudioProps(propMap, spec.prop, state.rig);

      // Update muscle glow halos
      const showHalos = state.animKey !== 'idle' && state.celebrateT <= 0;
      const wp = new THREE.Vector3();
      for (let i = 0; i < halos.length; i++) {
        const bKey = spec.muscles[i];
        const bObj = bKey ? state.rig.bones[bKey] : null;
        if (showHalos && bObj) {
          bObj.getWorldPosition(wp);
          halos[i].position.copy(wp);
          halos[i].visible = true;
          const sc = 0.85 + st.glow * 0.55;
          halos[i].scale.setScalar(sc);
          halos[i].material.opacity = st.glow * 0.32;
        } else {
          halos[i].visible = false;
        }
      }

      // Update HUD text cleanly without DOM thrash
      if (st.phaseTxt !== state.lastPhaseTxt) {
        state.lastPhaseTxt = st.phaseTxt;
        if (phasePill && state.animKey !== 'idle') {
          phasePill.style.display = 'inline-block';
          phasePill.textContent = `${st.phaseTxt}`;
        }
        if (breathEl) {
          breathEl.textContent = state.animKey === 'idle'
            ? 'หมุน 360° · ซูมได้'
            : `🌬️ ${st.breathTxt} · ${st.phaseTxt}`;
        }
      }
    }

    // Update celebration sparks
    if (sparkMat.opacity > 0.01) {
      const arr = sparkGeo.attributes.position.array;
      for (let i = 0; i < sparkCount; i++) {
        sparkVel[i].y -= 2.6 * dt;
        arr[i * 3] += sparkVel[i].x * dt;
        arr[i * 3 + 1] += sparkVel[i].y * dt;
        arr[i * 3 + 2] += sparkVel[i].z * dt;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkMat.opacity = Math.max(0, sparkMat.opacity - dt * 0.72);
    }

    // Subtle platform pulse
    ringInner.rotation.z = state.simTime * 0.35;
    renderer.render(scene, camera);

    if (!state.stopped) rafId = requestAnimationFrame(tick);
  }

  function cleanup() {
    state.stopped = true;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (ro) ro.disconnect();
    if (io) io.disconnect();
    controls.dispose();
    pmrem.dispose();
    renderer.dispose();
    if (containerEl._wahid3dCleanup === cleanup) delete containerEl._wahid3dCleanup;
  }
  containerEl._wahid3dCleanup = cleanup;

  // Boot load
  loadModel(opts.glbUrl, opts.badge);
  rafId = requestAnimationFrame(tick);

  return {
    loadModel,
    setExercise,
    setWeightKg,
    applyDna,
    setCameraPreset,
    triggerCelebration,
    setPaused: (v) => { state.paused = Boolean(v); },
    setSpeed: (s) => { state.speed = Number(s) || 1.0; },
    getRig: () => state.rig,
    setSimTime: (t) => { state.simTime = Number(t) || 0; },
    // QA hook: pose the rig synchronously at time t (used by automated pose checks)
    poseAt: (key, t) => (state.rig ? applyExerciseKinematics(state.rig, key, Number(t) || 0) : null),
    cleanup,
  };
}

// Expose global API cleanly for non-module scripts (health-bio-os.js & weight.html)
window.WahidAvatar3D = {
  mountAvatarStage,
  EXERCISE_SPECS,
  CAM_PRESETS,
};
window.dispatchEvent(new CustomEvent('wahid-avatar3d-ready'));
