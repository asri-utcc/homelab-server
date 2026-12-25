import * as THREE from 'three';
import { PALETTES, buildVehicleFromSketch } from './vehicle-builder.js?v=20261225-2';
import { VehicleController, SoundFX } from './physics-audio.js?v=20261225-2';
import { SketchPad } from './sketch-pad.js?v=20261225-2';
import { AirHandTracker } from './hand-tracker.js?v=20261225-2';

// ==================== DOM REFS ====================
const stageEl = document.getElementById('stage');
const videoEl = document.getElementById('cameraFeed');
const threeCanvas = document.getElementById('threeCanvas');
const sketchCanvas = document.getElementById('sketchCanvas');

const btnHelp = document.getElementById('btnHelp');
const btnCloseHelp = document.getElementById('btnCloseHelp');
const btnStartNow = document.getElementById('btnStartNow');
const helpModal = document.getElementById('helpModal');

const btnBackDraw = document.getElementById('btnBackDraw');
const btnCameraToggle = document.getElementById('btnCameraToggle');
const cameraIcon = document.getElementById('cameraIcon');
const cameraLabel = document.getElementById('cameraLabel');
const btnFlipCam = document.getElementById('btnFlipCam');
const btnWebXR = document.getElementById('btnWebXR');
const btnAirDraw = document.getElementById('btnAirDraw');
const airDrawLabel = document.getElementById('airDrawLabel');
const btnRecord = document.getElementById('btnRecord');
const btnSnapshot = document.getElementById('btnSnapshot');
const btnSound = document.getElementById('btnSound');

const statusBanner = document.getElementById('statusBanner');
const statusText = document.getElementById('statusText');
const speedBadge = document.getElementById('speedBadge');
const speedVal = document.getElementById('speedVal');
const sketchGuide = document.getElementById('sketchGuide');
const arFloorHint = document.getElementById('arFloorHint');

const dockDraw = document.getElementById('dockDraw');
const swatchRail = document.getElementById('swatchRail');
const btnAutoWheel = document.getElementById('btnAutoWheel');
const btnUndo = document.getElementById('btnUndo');
const btnClear = document.getElementById('btnClear');
const btnSpawn = document.getElementById('btnSpawn');
const btnTemplates = document.getElementById('btnTemplates');
const templatePopover = document.getElementById('templatePopover');

const dockDrive = document.getElementById('dockDrive');
const driveSideTools = document.getElementById('driveSideTools');
const btnCruise = document.getElementById('btnCruise');
const btnGyro = document.getElementById('btnGyro');
const btnCyclePaint = document.getElementById('btnCyclePaint');
const btnHorn = document.getElementById('btnHorn');
const btnResetPos = document.getElementById('btnResetPos');

const padLeft = document.getElementById('padLeft');
const padRight = document.getElementById('padRight');
const padGas = document.getElementById('padGas');
const padBrake = document.getElementById('padBrake');
const padJump = document.getElementById('padJump');
const padNitro = document.getElementById('padNitro');

// ==================== APP STATE ====================
const PALETTE_KEYS = Object.keys(PALETTES);
const state = {
  mode: 'draw', // 'draw' | 'drive'
  world: 'studio', // 'studio' | 'camera' | 'webxr'
  facingMode: 'environment',
  cameraStream: null,
  paletteKey: 'yellow',
  autoWheelSnap: true,
  airDrawActive: false,
  autoCruise: false,
  gyroEnabled: false,
  gyroOffsetYaw: 0,
  gyroOffsetPitch: 0,
  gyroBaseAlpha: null,
  gyroBaseBeta: null,
  // Studio / Camera AR view tuning
  orbitYaw: 0.35,
  orbitPitch: 0.34,
  orbitDist: 5.4,
  arScale: 1.0,
  arFloorY: -0.65,
  arTilt: 0.32,
  // Inflation pop-in animation
  inflateProgress: 1,
  inflating: false,
  // Recording
  isRecording: false,
  mediaRecorder: null,
  recordedChunks: [],
  recordCanvas: null,
  recordCtx: null,
  // Input state
  input: {
    left: false,
    right: false,
    gas: false,
    brake: false,
    boost: false,
  },
  // WebXR
  xrSession: null,
  xrHitTestSource: null,
  xrRefSpace: null,
  xrPlaced: false,
};

function notify(msg, type = 'info') {
  if (window.LabUX && typeof window.LabUX.toast === 'function') {
    window.LabUX.toast(msg, { type });
  } else {
    showBanner(msg, type === 'error' ? 'recording' : '');
    clearTimeout(notify._t);
    notify._t = setTimeout(() => hideBanner(), 2600);
  }
}

function showBanner(text, variant = '') {
  statusText.textContent = text;
  statusBanner.className = 'status-banner visible' + (variant ? ' ' + variant : '');
}

function hideBanner() {
  if (state.isRecording) return;
  if (state.airDrawActive) return;
  statusBanner.classList.remove('visible');
}

// ==================== AUDIO ====================
const sound = new SoundFX();

// ==================== THREE.JS SCENE SETUP ====================
const renderer = new THREE.WebGLRenderer({
  canvas: threeCanvas,
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.05, 80);
camera.position.set(0, 2.3, 5.4);
camera.lookAt(0, 0.35, 0);

// Lights — bright warm studio daylight for crisp cel-shading & strong countertop shadow
const hemiLight = new THREE.HemisphereLight(0xFFFDF5, 0xD4C7B0, 1.15);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xFFFBF0, 1.85);
sunLight.position.set(4.2, 8.5, 5.2);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 26;
sunLight.shadow.camera.left = -7;
sunLight.shadow.camera.right = 7;
sunLight.shadow.camera.top = 7;
sunLight.shadow.camera.bottom = -7;
sunLight.shadow.bias = -0.0008;
scene.add(sunLight);

const rimLight = new THREE.DirectionalLight(0xBAE6FD, 0.55);
rimLight.position.set(-5, 4, -4);
scene.add(rimLight);

// World container (moves/scales in Camera AR & WebXR)
const worldGroup = new THREE.Group();
scene.add(worldGroup);

// 1) Shadow-only ground plane for Camera AR & WebXR
const arShadowPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(24, 24),
  new THREE.ShadowMaterial({ opacity: 0.34 })
);
arShadowPlane.rotation.x = -Math.PI / 2;
arShadowPlane.receiveShadow = true;
arShadowPlane.visible = false;
worldGroup.add(arShadowPlane);

// 2) Illustrated Comic Studio Tabletop (default before camera AR)
const studioGroup = new THREE.Group();
worldGroup.add(studioGroup);
// Interactive obstacles & ramps in Studio Mode
const studioObstacles = [];

function buildStudioTabletop() {
  // Subtle comic countertop texture
  const texCanvas = document.createElement('canvas');
  texCanvas.width = 512;
  texCanvas.height = 512;
  const ctx = texCanvas.getContext('2d');
  ctx.fillStyle = '#FAF5E8';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle warm tile / blueprint lines
  ctx.strokeStyle = 'rgba(20, 20, 20, 0.08)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  // Subtle racing track oval mark
  ctx.strokeStyle = 'rgba(20, 20, 20, 0.14)';
  ctx.lineWidth = 5;
  ctx.setLineDash([14, 10]);
  ctx.strokeRect(24, 24, 464, 464);

  const floorTex = new THREE.CanvasTexture(texCanvas);
  floorTex.wrapS = THREE.RepeatWrapping;
  floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(3, 3);
  floorTex.colorSpace = THREE.SRGBColorSpace;

  const tableMesh = new THREE.Mesh(
    new THREE.BoxGeometry(11.5, 0.36, 8.8),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85, metalness: 0.02 })
  );
  tableMesh.position.y = -0.18;
  tableMesh.receiveShadow = true;
  studioGroup.add(tableMesh);

  // Comic black outline trim around tabletop
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(11.52, 0.38, 8.82)),
    new THREE.LineBasicMaterial({ color: 0x141414 })
  );
  edges.position.y = -0.18;
  studioGroup.add(edges);

  // Comic Jump Ramp
  const rampShape = new THREE.Shape();
  rampShape.moveTo(0, 0);
  rampShape.lineTo(1.7, 0);
  rampShape.lineTo(1.7, 0.55);
  rampShape.closePath();
  const rampGeo = new THREE.ExtrudeGeometry(rampShape, { depth: 1.3, bevelEnabled: false });
  rampGeo.translate(-0.85, 0, -0.65);
  const rampMat = new THREE.MeshToonMaterial({ color: 0xFFC81E });
  const ramp = new THREE.Mesh(rampGeo, rampMat);
  ramp.position.set(2.4, 0, -1.6);
  ramp.castShadow = true;
  ramp.receiveShadow = true;
  const rampLines = new THREE.LineSegments(
    new THREE.EdgesGeometry(rampGeo),
    new THREE.LineBasicMaterial({ color: 0x141414 })
  );
  ramp.add(rampLines);
  studioGroup.add(ramp);

  // Register ramp as interactive physics surface so the car climbs & launches off it!
  studioObstacles.push({
    mesh: ramp,
    homeX: 2.4,
    homeZ: -1.6,
    x: 2.4,
    z: -1.6,
    vx: 0,
    vz: 0,
    tiltX: 0,
    tiltZ: 0,
    length: 1.7,
    width: 1.3,
    height: 0.55,
    yaw: 0,
    radius: 0.9,
    type: 'ramp',
  });
}

// Knockable Comic Cones & Blocks for fun physics collisions in Studio Mode
function buildStudioObstacles() {
  const conePositions = [
    [-2.4, -1.4],
    [-2.0, -1.9],
    [-2.8, -1.9],
    [2.9, 1.5],
    [3.4, 1.2],
  ];
  const coneGeo = new THREE.ConeGeometry(0.18, 0.44, 10);
  const baseGeo = new THREE.BoxGeometry(0.38, 0.06, 0.38);
  const coneMat = new THREE.MeshToonMaterial({ color: 0xFF6B1A });
  const stripeMat = new THREE.MeshToonMaterial({ color: 0xFFFDF5 });
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0x141414, side: THREE.BackSide });

  conePositions.forEach(([x, z]) => {
    const grp = new THREE.Group();
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = 0.25;
    cone.castShadow = true;
    const outline = new THREE.Mesh(coneGeo, outlineMat);
    outline.position.y = 0.25;
    outline.scale.set(1.09, 1.05, 1.09);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.13, 0.1, 10), stripeMat);
    band.position.y = 0.27;
    const base = new THREE.Mesh(baseGeo, coneMat);
    base.position.y = 0.03;
    base.castShadow = true;
    grp.add(cone, outline, band, base);
    grp.position.set(x, 0, z);
    studioGroup.add(grp);
    studioObstacles.push({
      mesh: grp,
      homeX: x,
      homeZ: z,
      x,
      z,
      vx: 0,
      vz: 0,
      tiltX: 0,
      tiltZ: 0,
      radius: 0.28,
      type: 'cone',
    });
  });
}

buildStudioTabletop();
buildStudioObstacles();

// WebXR Reticle Ring (comic yellow & black)
const reticle = new THREE.Group();
const retOuter = new THREE.Mesh(
  new THREE.RingGeometry(0.14, 0.2, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xFFC81E, side: THREE.DoubleSide })
);
const retBorder = new THREE.Mesh(
  new THREE.RingGeometry(0.195, 0.22, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x141414, side: THREE.DoubleSide })
);
reticle.add(retOuter, retBorder);
reticle.matrixAutoUpdate = false;
reticle.visible = false;
scene.add(reticle);

// Active Vehicle Rig & Physics Controller
let vehicleRig = null;
let vehicleCtrl = null;

// Comic Burst Particles for Spawn Transformation!
const spawnBurstGroup = new THREE.Group();
worldGroup.add(spawnBurstGroup);
const burstPieces = [];

function triggerSpawnBurst(origin = new THREE.Vector3(0, 0.55, 0)) {
  // Clear old
  while (spawnBurstGroup.children.length) {
    const c = spawnBurstGroup.children[0];
    spawnBurstGroup.remove(c);
  }
  burstPieces.length = 0;

  const colors = [0xFFC81E, 0xFF3B30, 0x38BDF8, 0xFFFDF5, 0x141414];
  const geo = new THREE.OctahedronGeometry(0.08, 0);
  for (let i = 0; i < 22; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length] });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(origin);
    const angle = (i / 22) * Math.PI * 2 + Math.random() * 0.4;
    const speed = 1.6 + Math.random() * 2.8;
    const vy = 1.5 + Math.random() * 2.4;
    spawnBurstGroup.add(m);
    burstPieces.push({
      mesh: m,
      vx: Math.cos(angle) * speed,
      vy,
      vz: Math.sin(angle) * speed,
      life: 0,
      maxLife: 0.55 + Math.random() * 0.3,
    });
  }
}

function updateSpawnBurst(dt) {
  for (let i = burstPieces.length - 1; i >= 0; i--) {
    const p = burstPieces[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      spawnBurstGroup.remove(p.mesh);
      burstPieces.splice(i, 1);
      continue;
    }
    p.vy -= 6.5 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    p.mesh.rotation.x += 8 * dt;
    p.mesh.rotation.y += 6 * dt;
    const s = Math.max(0.01, 1 - p.life / p.maxLife);
    p.mesh.scale.setScalar(s);
  }
}

// ==================== SKETCH PAD & AIR HAND TRACKER ====================
const sketchPad = new SketchPad(sketchCanvas, {
  autoWheelSnap: state.autoWheelSnap,
  onChange: (stats) => {
    const hasContent = stats.wheelCount > 0 || stats.bodyStrokeCount > 0;
    sketchGuide.classList.toggle('hidden', hasContent || state.mode !== 'draw');
    btnSpawn.classList.toggle('ready', hasContent);
  },
  onWheelSnap: () => {
    sound.unlock();
    sound.playWheelSnap();
  },
});

let wasAirDrawing = false;
const airTracker = new AirHandTracker({
  videoEl,
  onPoint: ({ xNorm, yNorm, drawing, visible, gesture }) => {
    if (state.mode !== 'draw' || !state.airDrawActive) return;
    sketchPad.setAirCursor(xNorm, yNorm, { visible, drawing, gesture });
    if (visible && drawing) {
      if (!wasAirDrawing) {
        sketchPad.beginAirStroke(xNorm, yNorm);
        wasAirDrawing = true;
      } else {
        sketchPad.moveAirStroke(xNorm, yNorm);
      }
    } else if (wasAirDrawing) {
      sketchPad.endAirStroke();
      wasAirDrawing = false;
    }
  },
  onStatus: ({ state: st, message }) => {
    if (st === 'loading') {
      showBanner(message || 'กำลังโหลดระบบจับปลายนิ้ว AI...', 'loading');
    } else if (st === 'ready') {
      showBanner(message || 'ชูนิ้วชี้เดี่ยวเพื่อวาด • แบมือเพื่อยกปากกา', '');
    } else if (st === 'error') {
      state.airDrawActive = false;
      btnAirDraw.classList.remove('active-sky');
      airDrawLabel.textContent = 'วาดกลางอากาศ';
      sketchPad.setAirCursor(0, 0, { visible: false, drawing: false });
      notify(message || 'เปิดโหมดจับมือไม่สำเร็จ ลองใช้นิ้วแตะวาดแทนได้ครับ', 'error');
      hideBanner();
    }
  },
});

// ==================== SWATCHES ====================
function buildSwatches() {
  const divider = swatchRail.querySelector('.rail-divider');
  PALETTE_KEYS.forEach((key) => {
    const pal = PALETTES[key];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn' + (key === state.paletteKey ? ' selected' : '');
    btn.style.background = pal.body;
    btn.title = pal.name;
    btn.setAttribute('aria-label', pal.name);
    btn.addEventListener('click', () => {
      state.paletteKey = key;
      swatchRail.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      if (vehicleRig) {
        vehicleRig.setPalette(key, PALETTES[key].decal);
      }
    });
    swatchRail.insertBefore(btn, divider);
  });
}
buildSwatches();

// ==================== CAMERA AR & WEBXR ====================
async function startCamera(facing = state.facingMode) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    notify('เบราว์เซอร์นี้ยังไม่รองรับกล้องสด (ต้องเปิดผ่าน HTTPS)', 'error');
    return false;
  }
  stopCameraStreamOnly();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    state.cameraStream = stream;
    state.facingMode = facing;
    videoEl.srcObject = stream;
    await videoEl.play();
    const isFront = facing === 'user';
    videoEl.classList.toggle('mirrored', isFront);
    videoEl.classList.add('active');
    airTracker.setMirror(isFront);

    state.world = 'camera';
    studioGroup.visible = false;
    arShadowPlane.visible = true;
    stageEl.classList.remove('studio-draw');
    btnCameraToggle.classList.add('active-mint');
    cameraIcon.textContent = '🏁';
    cameraLabel.textContent = 'โต๊ะสตูดิโอ';
    btnFlipCam.hidden = false;

    if (state.mode === 'drive') {
      flashArHint();
    }
    return true;
  } catch (err) {
    notify('ไม่สามารถเปิดกล้องได้: ' + (err.message || 'ไม่ได้รับอนุญาต'), 'error');
    return false;
  }
}

function stopCameraStreamOnly() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
  }
  videoEl.srcObject = null;
  videoEl.classList.remove('active');
}

function switchToStudio() {
  if (state.airDrawActive) {
    stopAirDraw();
  }
  stopCameraStreamOnly();
  state.world = 'studio';
  studioGroup.visible = true;
  arShadowPlane.visible = false;
  worldGroup.position.set(0, 0, 0);
  worldGroup.scale.setScalar(1);
  stageEl.classList.toggle('studio-draw', state.mode === 'draw');
  btnCameraToggle.classList.remove('active-mint');
  cameraIcon.textContent = '📷';
  cameraLabel.textContent = 'กล้อง AR';
  btnFlipCam.hidden = true;
  arFloorHint.classList.remove('visible');
}

function flashArHint() {
  arFloorHint.classList.add('visible');
  clearTimeout(flashArHint._t);
  flashArHint._t = setTimeout(() => arFloorHint.classList.remove('visible'), 4200);
}

// Check WebXR immersive-ar support (Android Chrome)
async function probeWebXR() {
  if (!navigator.xr) return;
  try {
    const supported = await navigator.xr.isSessionSupported('immersive-ar');
    if (supported) {
      btnWebXR.hidden = false;
    }
  } catch (_) {}
}
probeWebXR();

async function startWebXR() {
  if (!navigator.xr) return;
  if (state.xrSession) {
    await state.xrSession.end();
    return;
  }
  try {
    if (!vehicleRig) {
      spawnVehicleFromCurrentSketch(true);
    }
    stopCameraStreamOnly();
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: document.body },
    });
    state.xrSession = session;
    state.xrPlaced = false;
    state.world = 'webxr';
    studioGroup.visible = false;
    arShadowPlane.visible = true;
    worldGroup.scale.setScalar(0.22); // real tabletop toy truck scale (~35cm)
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);

    const viewerSpace = await session.requestReferenceSpace('viewer');
    state.xrRefSpace = await session.requestReferenceSpace('local');
    state.xrHitTestSource = await session.requestHitTestSource({ space: viewerSpace });

    session.addEventListener('select', () => {
      if (reticle.visible) {
        worldGroup.position.setFromMatrixPosition(reticle.matrix);
        state.xrPlaced = true;
        reticle.visible = false;
        sound.playPop();
        notify('วางรถลงบนพื้นจริงแล้ว! บังคับขับได้เลย', 'success');
      }
    });

    session.addEventListener('end', () => {
      state.xrSession = null;
      state.xrHitTestSource = null;
      state.xrPlaced = false;
      reticle.visible = false;
      renderer.xr.enabled = false;
      worldGroup.position.set(0, 0, 0);
      worldGroup.scale.setScalar(1);
      switchToStudio();
      btnWebXR.classList.remove('active-red');
    });

    btnWebXR.classList.add('active-red');
    showBanner('ส่องกล้องไปที่พื้นโต๊ะ แล้วแตะหน้าจอเพื่อวางรถ 3D', '');
  } catch (err) {
    notify('เปิด WebXR ไม่สำเร็จ: ' + (err.message || ''), 'error');
  }
}

// ==================== AIR HAND TRACKING ====================
async function toggleAirDraw() {
  sound.unlock();
  if (state.airDrawActive) {
    stopAirDraw();
    return;
  }
  if (state.mode !== 'draw') {
    enterDrawMode();
  }
  if (!state.cameraStream) {
    // Air-draw works nicely on rear or front camera; try rear first on mobile, fallback front
    const ok = await startCamera(state.facingMode);
    if (!ok) {
      const okFront = await startCamera('user');
      if (!okFront) return;
    }
  }
  state.airDrawActive = true;
  btnAirDraw.classList.add('active-sky');
  airDrawLabel.textContent = 'ปิดวาดกลางอากาศ';
  await airTracker.start();
}

function stopAirDraw() {
  state.airDrawActive = false;
  wasAirDrawing = false;
  airTracker.stop();
  sketchPad.setAirCursor(0, 0, { visible: false, drawing: false });
  btnAirDraw.classList.remove('active-sky');
  airDrawLabel.textContent = 'วาดกลางอากาศ';
  hideBanner();
}

// ==================== SPAWN 3D VEHICLE & MODE SWITCH ====================
function spawnVehicleFromCurrentSketch(silentAuto = false) {
  sound.unlock();
  if (!sketchPad.hasSketch()) {
    sketchPad.loadTemplate('monster');
    if (!silentAuto) {
      notify('ยังไม่มีเส้นวาด — โหลดแบบรถมอนสเตอร์ให้ทันทีครับ!', 'info');
    }
  }

  const sketchData = sketchPad.getSketchData();
  const pal = PALETTES[state.paletteKey] || PALETTES.yellow;

  // Dispose previous vehicle
  if (vehicleCtrl) {
    vehicleCtrl.dispose();
    vehicleCtrl = null;
  }
  if (vehicleRig) {
    worldGroup.remove(vehicleRig.root);
    vehicleRig.dispose();
    vehicleRig = null;
  }

  vehicleRig = buildVehicleFromSketch(sketchData, {
    palette: state.paletteKey,
    decal: pal.decal,
    depth: 0.72,
  });
  worldGroup.add(vehicleRig.root);

  vehicleCtrl = new VehicleController(vehicleRig, worldGroup, {
    bounds: { x: 4.9, z: 3.6 },
    sound,
  });
  vehicleCtrl.resetPosition(0, 0, 0);
  vehicleCtrl.setAutoCruise(state.autoCruise);

  // Reset studio cones (skip static ramps)
  studioObstacles.forEach((o) => {
    if (o.type === 'ramp') return;
    o.x = o.homeX;
    o.z = o.homeZ;
    o.vx = 0;
    o.vz = 0;
    o.tiltX = 0;
    o.tiltZ = 0;
    o.mesh.position.set(o.x, 0, o.z);
    o.mesh.rotation.set(0, 0, 0);
  });

  // Trigger 2D -> 3D pop inflation animation!
  state.inflateProgress = 0;
  state.inflating = true;
  vehicleRig.setInflation(0.05);
  triggerSpawnBurst(new THREE.Vector3(0, 0.55, 0));
  sound.playPop();

  enterDriveMode();
}

function enterDriveMode() {
  state.mode = 'drive';
  if (state.airDrawActive) {
    stopAirDraw();
  }
  templatePopover.classList.remove('open');
  sketchPad.setEnabled(false);
  sketchCanvas.classList.add('hidden-draw');
  sketchGuide.classList.add('hidden');
  stageEl.classList.remove('studio-draw');

  dockDraw.classList.add('hidden');
  dockDrive.classList.remove('hidden');
  driveSideTools.classList.remove('hidden');
  speedBadge.classList.remove('hidden');

  btnHelp.hidden = true;
  btnBackDraw.hidden = false;
  btnAirDraw.hidden = true;
  btnRecord.hidden = false;
  btnSnapshot.hidden = false;

  if (state.world === 'camera') {
    flashArHint();
  }
}

function enterDrawMode() {
  state.mode = 'draw';
  clearAllDriveInputs();
  if (vehicleCtrl) {
    vehicleCtrl.setAutoCruise(false);
  }
  state.autoCruise = false;
  btnCruise.classList.remove('active');

  sketchPad.setEnabled(true);
  sketchCanvas.classList.remove('hidden-draw');
  const hasContent = sketchPad.hasSketch();
  sketchGuide.classList.toggle('hidden', hasContent);
  stageEl.classList.toggle('studio-draw', state.world === 'studio');

  dockDraw.classList.remove('hidden');
  dockDrive.classList.add('hidden');
  driveSideTools.classList.add('hidden');
  speedBadge.classList.add('hidden');
  arFloorHint.classList.remove('visible');

  btnHelp.hidden = false;
  btnBackDraw.hidden = true;
  btnAirDraw.hidden = false;
  btnRecord.hidden = true;
  btnSnapshot.hidden = true;
  sound.updateEngine(0, false, false, false);
}

// ==================== GYROSCOPE AR PARALLAX ====================
async function toggleGyro() {
  if (state.gyroEnabled) {
    state.gyroEnabled = false;
    state.gyroOffsetYaw = 0;
    state.gyroOffsetPitch = 0;
    btnGyro.classList.remove('active-sky');
    window.removeEventListener('deviceorientation', handleDeviceOrientation);
    notify('ปิดการเอียงตามมือถือแล้ว');
    return;
  }
  if (typeof DeviceOrientationEvent === 'undefined') {
    notify('อุปกรณ์นี้ไม่รองรับเซนเซอร์ไจโรสโคป', 'error');
    return;
  }
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    try {
      const perm = await DeviceOrientationEvent.requestPermission();
      if (perm !== 'granted') {
        notify('ไม่ได้รับสิทธิ์เข้าถึงไจโรสโคป', 'error');
        return;
      }
    } catch (_) {
      notify('ขอสิทธิ์ไจโรสโคปไม่สำเร็จ', 'error');
      return;
    }
  }
  state.gyroBaseAlpha = null;
  state.gyroBaseBeta = null;
  state.gyroEnabled = true;
  btnGyro.classList.add('active-sky');
  window.addEventListener('deviceorientation', handleDeviceOrientation);
  notify('เปิด AR Gyroscope แล้ว — ลองแพนมือถือดูมุมรถได้เลย!', 'success');
}

function handleDeviceOrientation(e) {
  if (!state.gyroEnabled || e.alpha == null || e.beta == null) return;
  if (state.gyroBaseAlpha === null) {
    state.gyroBaseAlpha = e.alpha;
    state.gyroBaseBeta = e.beta;
  }
  let dAlpha = e.alpha - state.gyroBaseAlpha;
  if (dAlpha > 180) dAlpha -= 360;
  if (dAlpha < -180) dAlpha += 360;
  const dBeta = e.beta - state.gyroBaseBeta;
  state.gyroOffsetYaw = THREE.MathUtils.clamp((dAlpha * Math.PI) / 180, -0.75, 0.75);
  state.gyroOffsetPitch = THREE.MathUtils.clamp((dBeta * Math.PI) / 180 * 0.6, -0.35, 0.35);
}

// ==================== COMPOSITE PHOTO & VIDEO RECORDER ====================
function drawCompositeFrame(ctx, w, h) {
  ctx.clearRect(0, 0, w, h);
  if (state.world === 'camera' && videoEl.readyState >= 2) {
    // Match object-fit: cover
    const vw = videoEl.videoWidth || w;
    const vh = videoEl.videoHeight || h;
    const scale = Math.max(w / vw, h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;
    ctx.save();
    if (state.facingMode === 'user') {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, dx, dy, dw, dh);
    ctx.restore();
  } else {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.3, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    grad.addColorStop(0, '#FFFDF8');
    grad.addColorStop(1, '#DFD4BC');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(threeCanvas, 0, 0, w, h);
  // Subtle watermark
  ctx.save();
  ctx.font = '700 16px Prompt, sans-serif';
  ctx.fillStyle = 'rgba(20,20,20,0.65)';
  ctx.fillText('SketchDrive AR', 16, h - 18);
  ctx.restore();
}

function takeSnapshot() {
  const c = document.createElement('canvas');
  c.width = threeCanvas.width;
  c.height = threeCanvas.height;
  const ctx = c.getContext('2d');
  drawCompositeFrame(ctx, c.width, c.height);
  const url = c.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `sketchdrive-${Date.now()}.png`;
  a.click();
  sound.playWheelSnap();
  notify('บันทึกรูปรถ 3D เรียบร้อยแล้ว!', 'success');
}

function toggleRecording() {
  if (state.isRecording) {
    stopRecording();
    return;
  }
  if (typeof MediaRecorder === 'undefined') {
    notify('เบราว์เซอร์นี้ไม่รองรับการอัดวิดีโอ — ใช้ปุ่ม 📸 ถ่ายรูปแทนได้ครับ', 'error');
    return;
  }
  const c = document.createElement('canvas');
  c.width = Math.min(threeCanvas.width, 1080);
  c.height = Math.round(c.width * (threeCanvas.height / Math.max(1, threeCanvas.width)));
  state.recordCanvas = c;
  state.recordCtx = c.getContext('2d');
  state.recordedChunks = [];

  const stream = c.captureStream(30);
  const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  try {
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) state.recordedChunks.push(ev.data);
    };
    rec.onstop = () => {
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(state.recordedChunks, { type: mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sketchdrive-ar-${Date.now()}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      notify('บันทึกคลิปวิดีโอ AR สำเร็จแล้ว!', 'success');
    };
    rec.start(250);
    state.mediaRecorder = rec;
    state.isRecording = true;
    btnRecord.classList.add('active-red');
    showBanner('กำลังอัดคลิป AR... กด 📹 อีกครั้งเพื่อหยุดและบันทึก', 'recording');
  } catch (err) {
    notify('เริ่มอัดคลิปไม่สำเร็จ: ' + (err.message || ''), 'error');
  }
}

function stopRecording() {
  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
    state.mediaRecorder.stop();
  }
  state.isRecording = false;
  btnRecord.classList.remove('active-red');
  statusBanner.classList.remove('visible', 'recording');
}

// ==================== TOUCH ORBIT / AR PINCH-TO-SCALE ====================
const activePointers = new Map();
let lastPinchDist = null;
let lastDragPos = null;

threeCanvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'drive') return;
  threeCanvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 1) {
    lastDragPos = { x: e.clientX, y: e.clientY };
    lastPinchDist = null;
  } else if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    lastDragPos = null;
  }
});

threeCanvas.addEventListener('pointermove', (e) => {
  if (state.mode !== 'drive' || !activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 1 && lastDragPos) {
    const dx = e.clientX - lastDragPos.x;
    const dy = e.clientY - lastDragPos.y;
    lastDragPos = { x: e.clientX, y: e.clientY };
    if (state.world === 'studio') {
      state.orbitYaw -= dx * 0.007;
      state.orbitPitch = THREE.MathUtils.clamp(state.orbitPitch + dy * 0.006, 0.12, 1.18);
    } else if (state.world === 'camera') {
      state.arFloorY = THREE.MathUtils.clamp(state.arFloorY - dy * 0.005, -2.0, 0.8);
      state.orbitYaw -= dx * 0.006;
    }
  } else if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (lastPinchDist) {
      const ratio = dist / lastPinchDist;
      if (state.world === 'studio') {
        state.orbitDist = THREE.MathUtils.clamp(state.orbitDist / ratio, 2.8, 10.5);
      } else if (state.world === 'camera') {
        state.arScale = THREE.MathUtils.clamp(state.arScale * ratio, 0.35, 2.2);
      }
    }
    lastPinchDist = dist;
  }
});

function clearPointer(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) lastPinchDist = null;
  if (activePointers.size === 1) {
    const p = [...activePointers.values()][0];
    lastDragPos = { x: p.x, y: p.y };
  } else {
    lastDragPos = null;
  }
}
threeCanvas.addEventListener('pointerup', clearPointer);
threeCanvas.addEventListener('pointercancel', clearPointer);

threeCanvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'drive') return;
  e.preventDefault();
  if (state.world === 'studio') {
    state.orbitDist = THREE.MathUtils.clamp(state.orbitDist + e.deltaY * 0.004, 2.8, 10.5);
  } else if (state.world === 'camera') {
    state.arScale = THREE.MathUtils.clamp(state.arScale - e.deltaY * 0.001, 0.35, 2.2);
  }
}, { passive: false });

// ==================== CONTROLS BINDING (MOBILE TOUCH + KEYBOARD) ====================
function bindHoldPad(el, keyName) {
  const setDown = (e) => {
    e.preventDefault();
    sound.unlock();
    if (state.autoCruise && (keyName === 'gas' || keyName === 'brake' || keyName === 'left' || keyName === 'right')) {
      state.autoCruise = false;
      btnCruise.classList.remove('active');
      if (vehicleCtrl) vehicleCtrl.setAutoCruise(false);
    }
    state.input[keyName] = true;
    el.classList.add('active');
  };
  const setUp = (e) => {
    if (e) e.preventDefault();
    state.input[keyName] = false;
    el.classList.remove('active');
  };
  el.addEventListener('pointerdown', setDown);
  el.addEventListener('pointerup', setUp);
  el.addEventListener('pointercancel', setUp);
  el.addEventListener('pointerleave', setUp);
}

bindHoldPad(padLeft, 'left');
bindHoldPad(padRight, 'right');
bindHoldPad(padGas, 'gas');
bindHoldPad(padBrake, 'brake');
bindHoldPad(padNitro, 'boost');

padJump.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sound.unlock();
  padJump.classList.add('active');
  if (vehicleCtrl) vehicleCtrl.triggerJump();
});
padJump.addEventListener('pointerup', () => padJump.classList.remove('active'));
padJump.addEventListener('pointercancel', () => padJump.classList.remove('active'));

function clearAllDriveInputs() {
  state.input.left = false;
  state.input.right = false;
  state.input.gas = false;
  state.input.brake = false;
  state.input.boost = false;
  [padLeft, padRight, padGas, padBrake, padNitro, padJump].forEach((b) => b.classList.remove('active'));
}

// Desktop keyboard support
const keyMap = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'gas',
  KeyW: 'gas',
  ArrowDown: 'brake',
  KeyS: 'brake',
  ShiftLeft: 'boost',
  ShiftRight: 'boost',
};

window.addEventListener('keydown', (e) => {
  if (state.mode !== 'drive') return;
  if (e.code === 'Space') {
    e.preventDefault();
    sound.unlock();
    if (vehicleCtrl) vehicleCtrl.triggerJump();
    return;
  }
  if (e.code === 'KeyH') {
    sound.unlock();
    sound.playHorn();
    return;
  }
  const mapped = keyMap[e.code];
  if (mapped) {
    sound.unlock();
    if (state.autoCruise) {
      state.autoCruise = false;
      btnCruise.classList.remove('active');
      if (vehicleCtrl) vehicleCtrl.setAutoCruise(false);
    }
    state.input[mapped] = true;
  }
});

window.addEventListener('keyup', (e) => {
  const mapped = keyMap[e.code];
  if (mapped) state.input[mapped] = false;
});

// ==================== UI BUTTON EVENTS ====================
btnHelp.addEventListener('click', () => helpModal.classList.add('open'));
btnCloseHelp.addEventListener('click', () => helpModal.classList.remove('open'));
btnStartNow.addEventListener('click', () => {
  sound.unlock();
  helpModal.classList.remove('open');
});
helpModal.addEventListener('click', (e) => {
  if (e.target === helpModal) helpModal.classList.remove('open');
});

btnCameraToggle.addEventListener('click', () => {
  sound.unlock();
  if (state.world === 'camera') {
    switchToStudio();
  } else {
    startCamera(state.facingMode);
  }
});

btnFlipCam.addEventListener('click', () => {
  const next = state.facingMode === 'environment' ? 'user' : 'environment';
  startCamera(next);
});

btnWebXR.addEventListener('click', startWebXR);
btnAirDraw.addEventListener('click', toggleAirDraw);

btnSound.addEventListener('click', () => {
  sound.unlock();
  const nextMute = !sound.isMuted();
  sound.setMuted(nextMute);
  btnSound.textContent = nextMute ? '🔇' : '🔊';
});

btnAutoWheel.addEventListener('click', () => {
  state.autoWheelSnap = !state.autoWheelSnap;
  sketchPad.setAutoWheelSnap(state.autoWheelSnap);
  btnAutoWheel.classList.toggle('on', state.autoWheelSnap);
  btnAutoWheel.textContent = state.autoWheelSnap ? '⭕ ล้อออโต้: เปิด' : '⭕ ล้อออโต้: ปิด';
});

btnUndo.addEventListener('click', () => sketchPad.undo());
btnClear.addEventListener('click', () => sketchPad.clear());
btnSpawn.addEventListener('click', () => spawnVehicleFromCurrentSketch(false));
btnBackDraw.addEventListener('click', enterDrawMode);

btnTemplates.addEventListener('click', (e) => {
  e.stopPropagation();
  templatePopover.classList.toggle('open');
});

templatePopover.querySelectorAll('.tpl-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.unlock();
    const tpl = btn.dataset.template;
    sketchPad.loadTemplate(tpl);
    sound.playWheelSnap();
    templatePopover.classList.remove('open');
  });
});

document.addEventListener('pointerdown', (e) => {
  if (templatePopover.classList.contains('open') && !templatePopover.contains(e.target) && e.target !== btnTemplates) {
    templatePopover.classList.remove('open');
  }
});

btnCruise.addEventListener('click', () => {
  sound.unlock();
  state.autoCruise = !state.autoCruise;
  btnCruise.classList.toggle('active', state.autoCruise);
  if (vehicleCtrl) vehicleCtrl.setAutoCruise(state.autoCruise);
  notify(state.autoCruise ? 'เปิดโหมดขับอัตโนมัติโชว์ข้ามโต๊ะ!' : 'ปิดโหมดขับอัตโนมัติ — คุมเองได้เลย');
});

btnGyro.addEventListener('click', toggleGyro);

btnCyclePaint.addEventListener('click', () => {
  sound.unlock();
  const idx = (PALETTE_KEYS.indexOf(state.paletteKey) + 1) % PALETTE_KEYS.length;
  state.paletteKey = PALETTE_KEYS[idx];
  const pal = PALETTES[state.paletteKey];
  if (vehicleRig) vehicleRig.setPalette(state.paletteKey, pal.decal);
  swatchRail.querySelectorAll('.swatch-btn').forEach((b, i) => b.classList.toggle('selected', i === idx));
  sound.playWheelSnap();
  notify(`เปลี่ยนสีเป็น: ${pal.name}`);
});

btnHorn.addEventListener('click', () => {
  sound.unlock();
  sound.playHorn();
});

btnResetPos.addEventListener('click', () => {
  if (vehicleCtrl) vehicleCtrl.resetPosition(0, 0, 0);
  sound.playWheelSnap();
});

btnSnapshot.addEventListener('click', takeSnapshot);
btnRecord.addEventListener('click', toggleRecording);

// ==================== RESIZE ====================
function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  sketchPad.resize();
}
window.addEventListener('resize', handleResize);

// ==================== MAIN ANIMATION LOOP ====================
const clock = new THREE.Clock();
const camTarget = new THREE.Vector3(0, 0.45, 0);
const desiredCamPos = new THREE.Vector3();

renderer.setAnimationLoop((timestamp, xrFrame) => {
  const dt = Math.min(clock.getDelta(), 0.05);

  // 1) WebXR Hit-Test reticle update
  if (state.world === 'webxr' && xrFrame && state.xrHitTestSource && !state.xrPlaced) {
    const hits = xrFrame.getHitTestResults(state.xrHitTestSource);
    if (hits.length > 0) {
      const pose = hits[0].getPose(state.xrRefSpace);
      if (pose) {
        reticle.visible = true;
        reticle.matrix.fromArray(pose.transform.matrix);
      }
    } else {
      reticle.visible = false;
    }
  }

  // 2) Pop-in inflation animation (2D sketch -> 3D vehicle!)
  if (state.inflating && vehicleRig) {
    state.inflateProgress = Math.min(1, state.inflateProgress + dt * 2.15);
    // Elastic overshoot curve for juicy toy-like pop!
    const t = state.inflateProgress;
    const eased = t < 1
      ? 1 - Math.pow(2, -9 * t) * Math.cos(t * Math.PI * 2.2)
      : 1;
    vehicleRig.setInflation(Math.max(0.05, eased));
    if (state.inflateProgress >= 1) {
      state.inflating = false;
      vehicleRig.setInflation(1);
    }
  }

  // 3) Vehicle Physics & Studio Obstacles
  if (vehicleCtrl && state.mode === 'drive') {
    const throttle = (state.input.gas ? 1 : 0) - (state.input.brake ? 1 : 0);
    const steer = (state.input.left ? 1 : 0) - (state.input.right ? 1 : 0);
    vehicleCtrl.setInput({
      throttle,
      steer,
      brake: state.input.brake && !state.input.gas,
      boost: state.input.boost,
    });

    const activeObs = state.world === 'studio' ? studioObstacles : [];
    const telemetry = vehicleCtrl.update(dt, activeObs);
    speedVal.textContent = String(Math.round(Math.abs(telemetry.speed) * 14));
  }

  // Update knocked cones physics smoothly
  if (state.world === 'studio') {
    for (const o of studioObstacles) {
      if (o.type === 'ramp') continue;
      if (Math.abs(o.vx) > 0.01 || Math.abs(o.vz) > 0.01) {
        o.x = THREE.MathUtils.clamp(o.x + o.vx * dt, -5.2, 5.2);
        o.z = THREE.MathUtils.clamp(o.z + o.vz * dt, -3.9, 3.9);
        o.vx *= Math.pow(0.08, dt);
        o.vz *= Math.pow(0.08, dt);
        o.tiltX = THREE.MathUtils.lerp(o.tiltX, o.vz * 0.45, dt * 8);
        o.tiltZ = THREE.MathUtils.lerp(o.tiltZ, -o.vx * 0.45, dt * 8);
        o.mesh.position.set(o.x, 0, o.z);
        o.mesh.rotation.set(o.tiltX, 0, o.tiltZ);
      }
    }
  }

  // 4) Camera framing (Studio follow-orbit vs Camera AR tabletop perspective)
  if (state.world !== 'webxr') {
    const yaw = state.orbitYaw + (state.gyroEnabled ? state.gyroOffsetYaw : 0);
    const pitch = THREE.MathUtils.clamp(
      (state.world === 'camera' ? state.arTilt : state.orbitPitch) + (state.gyroEnabled ? state.gyroOffsetPitch : 0),
      0.1,
      1.2
    );

    if (state.world === 'studio') {
      worldGroup.position.set(0, 0, 0);
      worldGroup.scale.setScalar(1);
      if (vehicleRig && state.mode === 'drive') {
        camTarget.lerp(
          new THREE.Vector3(vehicleRig.root.position.x * 0.48, 0.45 + vehicleRig.root.position.y * 0.25, vehicleRig.root.position.z * 0.48),
          Math.min(1, dt * 5)
        );
      } else {
        camTarget.lerp(new THREE.Vector3(0, 0.35, 0), Math.min(1, dt * 4));
      }
      const dist = state.orbitDist;
      desiredCamPos.set(
        camTarget.x + Math.sin(yaw) * Math.cos(pitch) * dist,
        camTarget.y + Math.sin(pitch) * dist,
        camTarget.z + Math.cos(yaw) * Math.cos(pitch) * dist
      );
      camera.position.lerp(desiredCamPos, Math.min(1, dt * 8));
      camera.lookAt(camTarget);
    } else if (state.world === 'camera') {
      worldGroup.position.set(0, state.arFloorY, 0);
      worldGroup.scale.setScalar(state.arScale);
      const dist = 5.2;
      const targetX = vehicleRig ? vehicleRig.root.position.x * 0.28 * state.arScale : 0;
      const targetZ = vehicleRig ? vehicleRig.root.position.z * 0.28 * state.arScale : 0;
      camTarget.lerp(new THREE.Vector3(targetX, state.arFloorY + 0.35 * state.arScale, targetZ), Math.min(1, dt * 6));
      desiredCamPos.set(
        camTarget.x + Math.sin(yaw) * Math.cos(pitch) * dist,
        camTarget.y + Math.sin(pitch) * dist,
        camTarget.z + Math.cos(yaw) * Math.cos(pitch) * dist
      );
      camera.position.lerp(desiredCamPos, Math.min(1, dt * 8));
      camera.lookAt(camTarget);
    }
  }

  // 5) Spawn burst particles
  updateSpawnBurst(dt);

  // 6) Render Three.js
  renderer.render(scene, camera);

  // 7) Composite frame to MediaRecorder canvas if recording
  if (state.isRecording && state.recordCtx && state.recordCanvas) {
    drawCompositeFrame(state.recordCtx, state.recordCanvas.width, state.recordCanvas.height);
  }
});

// Expose tiny debug hook for automated browser verification
window.__sketchDrive = {
  state,
  sketchPad,
  loadTemplate: (name) => sketchPad.loadTemplate(name),
  spawn: () => spawnVehicleFromCurrentSketch(false),
  enterDraw: () => enterDrawMode(),
  setCruise: (v) => {
    state.autoCruise = !!v;
    btnCruise.classList.toggle('active', state.autoCruise);
    if (vehicleCtrl) vehicleCtrl.setAutoCruise(state.autoCruise);
  },
  getVehicleInfo: () => vehicleRig ? { dimensions: vehicleRig.dimensions, pos: vehicleRig.root.position.toArray() } : null,
};
