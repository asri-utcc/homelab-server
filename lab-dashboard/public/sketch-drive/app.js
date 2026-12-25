import * as THREE from 'three';
import { PALETTES, buildVehicleFromSketch } from './vehicle-builder.js?v=20261226-1';
import { VehicleController, SoundFX } from './physics-audio.js?v=20261226-1';
import { SketchPad } from './sketch-pad.js?v=20261226-1';
import { AirHandTracker } from './hand-tracker.js?v=20261225-2';
import { DrawnRoad, StarField, SkidMarks, ComicPopups } from './road-game.js?v=20261226-1';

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
const hudStack = document.getElementById('hudStack');
const speedVal = document.getElementById('speedVal');
const scoreBadge = document.getElementById('scoreBadge');
const scoreVal = document.getElementById('scoreVal');
const starCount = document.getElementById('starCount');
const starVal = document.getElementById('starVal');
const lapBadge = document.getElementById('lapBadge');
const lapText = document.getElementById('lapText');
const popLayer = document.getElementById('popLayer');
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
const btnRoad = document.getElementById('btnRoad');
const btnStars = document.getElementById('btnStars');
const btnTilt = document.getElementById('btnTilt');
const btnSaveCar = document.getElementById('btnSaveCar');
const btnOpenGarage = document.getElementById('btnOpenGarage');
const garageModal = document.getElementById('garageModal');
const garageGrid = document.getElementById('garageGrid');
const garageEmpty = document.getElementById('garageEmpty');
const btnCloseGarage = document.getElementById('btnCloseGarage');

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
  // v2 game layer
  roadDrawing: false,
  roadPrevView: null,
  starGame: false,
  score: 0,
  starsGot: 0,
  combo: 0,
  lastStarAt: 0,
  lap: { started: false, count: 0, start: 0, best: 0, last: 0 },
  tiltSteer: false,
  tiltBase: null,
  tiltValue: 0,
  arLock: null, // { baseInv, camPos, camQuat } when gyro world-lock is active in Camera AR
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

// ==================== v2 GAME LAYER: ROAD, STARS, SKIDS, POPUPS ====================
const BOUNDS = { x: 4.9, z: 3.6 };
const road = new DrawnRoad(worldGroup, BOUNDS);
const starField = new StarField(worldGroup, BOUNDS);
const skids = new SkidMarks(worldGroup);
const popups = new ComicPopups(popLayer, camera, threeCanvas);
const tmpWorld = new THREE.Vector3();

function buzz(pattern) {
  if (navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch (_) {}
  }
}

function carWorldPos(lift = 0.9) {
  if (!vehicleRig) return null;
  vehicleRig.root.getWorldPosition(tmpWorld);
  tmpWorld.y += lift * worldGroup.scale.y;
  return tmpWorld;
}

function addScore(pts) {
  state.score += pts;
  scoreVal.textContent = state.score.toLocaleString('en-US');
  scoreBadge.classList.remove('bump');
  void scoreBadge.offsetWidth;
  scoreBadge.classList.add('bump');
}

function resetLap() {
  state.lap = { started: false, count: 0, start: 0, best: state.lap.best, last: 0 };
}

function fmtSec(ms) {
  return (ms / 1000).toFixed(2) + 's';
}

function renderLapHud() {
  if (lapBadge.hidden) return;
  const L = state.lap;
  if (!L.started) {
    lapText.textContent = 'รอข้ามเส้นสตาร์ต';
    return;
  }
  const cur = performance.now() - L.start;
  let html = `LAP ${L.count + 1} • ${fmtSec(cur)}`;
  if (L.best) html += ` • <span class="best">BEST ${fmtSec(L.best)}</span>`;
  lapText.innerHTML = html;
}

function handleVehicleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'land') {
      if (ev.airtime >= 0.35) {
        const pts = Math.round(ev.airtime * 150 + ev.height * 40);
        const mega = ev.airtime >= 0.95;
        addScore(pts);
        popups.pop(`${mega ? 'MEGA AIR' : 'AIR'} ${ev.airtime.toFixed(1)}s +${pts}`, carWorldPos(), mega ? 'mega' : 'sky');
        buzz(mega ? [30, 40, 60] : 35);
      } else {
        buzz(12);
      }
    } else if (ev.type === 'wall') {
      if (ev.speed > 2.6) {
        popups.pop('BONK!', carWorldPos(), 'red');
        buzz(70);
      }
    } else if (ev.type === 'lap') {
      const L = state.lap;
      const now = performance.now();
      if (!L.started) {
        L.started = true;
        L.start = now;
        popups.pop('GO! 🏁', carWorldPos(), 'gold');
        sound.playWheelSnap();
      } else {
        const t = now - L.start;
        L.count += 1;
        L.last = t;
        L.start = now;
        const record = !L.best || t < L.best;
        if (record) L.best = t;
        const pts = 200 + (record ? 300 : 0);
        addScore(pts);
        popups.pop(record ? `NEW BEST ${fmtSec(t)}!` : `LAP ${L.count} • ${fmtSec(t)}`, carWorldPos(1.3), record ? 'mega' : 'gold');
        sound.playFanfare(record);
        buzz(record ? [40, 50, 40, 50, 80] : [30, 40, 30]);
      }
    } else if (ev.type === 'pathDone') {
      popups.pop('ถึงแล้ว! 🏁', carWorldPos(), 'gold');
      sound.playFanfare(false);
      buzz([20, 30, 20]);
    }
  }
}

const rearWheelTmp = new THREE.Vector3();
function emitSkids(telemetry) {
  if (!vehicleRig || telemetry.slip < 0.12) {
    skids.breakTrail();
    return;
  }
  const wheels = vehicleRig.wheels || [];
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i];
    if (!w || w.isFront || !w.pivot) continue;
    w.pivot.getWorldPosition(rearWheelTmp);
    worldGroup.worldToLocal(rearWheelTmp);
    skids.emit(i, rearWheelTmp.x, rearWheelTmp.z, telemetry.yaw, 0.6 + telemetry.slip * 0.6);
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
    state.arLock = null;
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
  state.arLock = null;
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
    bounds: BOUNDS,
    sound,
  });
  vehicleCtrl.resetPosition(0, 0, 0);
  vehicleCtrl.setAutoCruise(state.autoCruise);
  skids.clear();
  resetLap();
  if (vehicleRig.handDrawn) {
    setTimeout(() => popups.pop('ลายมือของคุณ ✍️', carWorldPos(1.1), 'sky'), 650);
  }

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
  hudStack.classList.remove('hidden');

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
  hudStack.classList.add('hidden');
  stopRoadDrawing(true);
  arFloorHint.classList.remove('visible');

  btnHelp.hidden = false;
  btnBackDraw.hidden = true;
  btnAirDraw.hidden = false;
  btnRecord.hidden = true;
  btnSnapshot.hidden = true;
  sound.updateEngine(0, false, false, false);
}

// ==================== GYROSCOPE: WORLD-LOCKED AR + TILT STEERING ====================
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const devEuler = new THREE.Euler();
const devQ = new THREE.Quaternion();
const devQScreen = new THREE.Quaternion();
const devQCam = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // device looks out the back
const devZee = new THREE.Vector3(0, 0, 1);
const lockDelta = new THREE.Quaternion();
const DEG = Math.PI / 180;

function screenAngle() {
  const a = (screen.orientation && typeof screen.orientation.angle === 'number')
    ? screen.orientation.angle
    : (typeof window.orientation === 'number' ? window.orientation : 0);
  return a || 0;
}

// Same math as three.js DeviceOrientationControls: device attitude -> camera quaternion.
function deviceQuaternion(out, e) {
  devEuler.set(e.beta * DEG, e.alpha * DEG, -e.gamma * DEG, 'YXZ');
  out.setFromEuler(devEuler);
  out.multiply(devQCam);
  out.multiply(devQScreen.setFromAxisAngle(devZee, -screenAngle() * DEG));
  return out;
}

async function requestSensorPermission(Klass) {
  if (typeof Klass === 'undefined') return false;
  if (typeof Klass.requestPermission === 'function') {
    try {
      return (await Klass.requestPermission()) === 'granted';
    } catch (_) {
      return false;
    }
  }
  return true;
}

async function toggleGyro() {
  if (state.gyroEnabled) {
    state.gyroEnabled = false;
    state.gyroOffsetYaw = 0;
    state.gyroOffsetPitch = 0;
    state.arLock = null;
    btnGyro.classList.remove('active-sky');
    window.removeEventListener('deviceorientation', handleDeviceOrientation);
    notify('ปิด AR ไจโรแล้ว');
    return;
  }
  if (!(await requestSensorPermission(window.DeviceOrientationEvent))) {
    notify('อุปกรณ์นี้ไม่รองรับหรือไม่ได้รับสิทธิ์ไจโรสโคป', 'error');
    return;
  }
  state.gyroBaseAlpha = null;
  state.gyroBaseBeta = null;
  state.arLock = null;
  state.gyroEnabled = true;
  btnGyro.classList.add('active-sky');
  window.addEventListener('deviceorientation', handleDeviceOrientation);
  notify(state.world === 'camera'
    ? 'AR ล็อกโลกแล้ว — แพนมือถือไปรอบๆ รถจะอยู่ที่เดิมบนโต๊ะ!'
    : 'เปิด Gyro Parallax แล้ว — เอียงมือถือดูมุมรถได้เลย (เปิดกล้อง AR เพื่อล็อกโลก)', 'success');
}

function handleDeviceOrientation(e) {
  if (!state.gyroEnabled || e.alpha == null || e.beta == null) return;
  if (state.world === 'camera') {
    deviceQuaternion(devQ, e);
    if (!state.arLock) {
      // Freeze the current virtual camera pose as the anchor; from now on the
      // phone's real rotation drives the virtual camera (3DoF world lock).
      state.arLock = {
        baseInv: devQ.clone().invert(),
        camPos: camera.position.clone(),
        camQuat: camera.quaternion.clone(),
        q: devQ.clone(),
      };
    } else {
      state.arLock.q.copy(devQ);
    }
    return;
  }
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

async function toggleTilt() {
  sound.unlock();
  if (state.tiltSteer) {
    state.tiltSteer = false;
    state.tiltValue = 0;
    btnTilt.classList.remove('active-sky');
    window.removeEventListener('devicemotion', handleDeviceMotion);
    notify('ปิดเอียงเลี้ยวแล้ว — ใช้ปุ่มซ้าย/ขวาตามเดิม');
    return;
  }
  if (!('DeviceMotionEvent' in window) || !(await requestSensorPermission(window.DeviceMotionEvent))) {
    notify('อุปกรณ์นี้ไม่รองรับเซนเซอร์เอียง (ใช้บนมือถือนะครับ)', 'error');
    return;
  }
  state.tiltSteer = true;
  state.tiltBase = null;
  btnTilt.classList.add('active-sky');
  window.addEventListener('devicemotion', handleDeviceMotion);
  notify('เอียงเลี้ยวเปิดแล้ว — ถือมือถือท่าที่ถนัด แล้วเอียงซ้าย/ขวาเพื่อเลี้ยว', 'success');
}

function handleDeviceMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!state.tiltSteer || !g || g.x == null || g.y == null) return;
  const a = screenAngle() * DEG;
  // Gravity along the screen's horizontal axis (iOS reports the opposite sign).
  let sx = g.x * Math.cos(a) - g.y * Math.sin(a);
  if (IS_IOS) sx = -sx;
  if (state.tiltBase === null) state.tiltBase = sx;
  let v = (sx - state.tiltBase) / 4.2;
  if (Math.abs(v) < 0.07) v = 0;
  state.tiltValue = THREE.MathUtils.clamp(v, -1, 1);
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

const IS_TOUCH = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

// On phones open the native share sheet (LINE / Facebook / save to Photos); else download.
async function shareOrDownload(blob, filename, title) {
  if (IS_TOUCH && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return 'shared';
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return 'aborted';
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

function takeSnapshot() {
  const c = document.createElement('canvas');
  c.width = threeCanvas.width;
  c.height = threeCanvas.height;
  const ctx = c.getContext('2d');
  drawCompositeFrame(ctx, c.width, c.height);
  sound.playWheelSnap();
  c.toBlob(async (blob) => {
    if (!blob) return;
    const res = await shareOrDownload(blob, `sketchdrive-${Date.now()}.png`, 'SketchDrive AR');
    if (res !== 'aborted') notify(res === 'shared' ? 'แชร์รูปรถ 3D แล้ว!' : 'บันทึกรูปรถ 3D เรียบร้อยแล้ว!', 'success');
  }, 'image/png');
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
  const mimeCandidates = IS_TOUCH
    ? ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  try {
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) state.recordedChunks.push(ev.data);
    };
    rec.onstop = async () => {
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(state.recordedChunks, { type: (mimeType || 'video/webm').split(';')[0] });
      const res = await shareOrDownload(blob, `sketchdrive-ar-${Date.now()}.${ext}`, 'SketchDrive AR');
      if (res !== 'aborted') notify(res === 'shared' ? 'แชร์คลิป AR แล้ว!' : 'บันทึกคลิปวิดีโอ AR สำเร็จแล้ว!', 'success');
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

// ---- Draw-a-Road: raycast the finger onto the table plane ----
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tablePlane = new THREE.Plane();
const planeHit = new THREE.Vector3();
const upVec = new THREE.Vector3(0, 1, 0);
let roadPointerId = null;

function screenToTable(clientX, clientY) {
  const rect = threeCanvas.getBoundingClientRect();
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(ndc, camera);
  worldGroup.updateMatrixWorld();
  tablePlane.setFromNormalAndCoplanarPoint(upVec, worldGroup.position);
  if (!raycaster.ray.intersectPlane(tablePlane, planeHit)) return null;
  worldGroup.worldToLocal(planeHit);
  return { x: planeHit.x, z: planeHit.z };
}

function startRoadDrawing() {
  if (!vehicleCtrl || state.world === 'webxr') return;
  state.roadDrawing = true;
  document.body.classList.add('road-drawing');
  btnRoad.classList.add('active-sky');
  clearAllDriveInputs();
  if (state.autoCruise) {
    state.autoCruise = false;
    btnCruise.classList.remove('active');
    vehicleCtrl.setAutoCruise(false);
  }
  vehicleCtrl.clearPath();
  if (state.world === 'studio') {
    // Swing up to a near top-down view so drawing on the table is easy.
    state.roadPrevView = { yaw: state.orbitYaw, pitch: state.orbitPitch, dist: state.orbitDist };
    // Fit ~8 table units across the screen (portrait phones need a much taller camera).
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    state.orbitPitch = 1.12;
    state.orbitDist = THREE.MathUtils.clamp(8 / (2 * Math.tan(hHalf)), 8.4, 24);
  }
  arFloorHint.classList.remove('visible');
  showBanner('ลากนิ้วบนโต๊ะเพื่อวาดถนน • วนกลับจุดเริ่ม = สนามแข่ง!', 'loading');
}

function stopRoadDrawing(silent = false) {
  if (!state.roadDrawing) return;
  state.roadDrawing = false;
  roadPointerId = null;
  document.body.classList.remove('road-drawing');
  btnRoad.classList.remove('active-sky');
  if (state.roadPrevView) {
    state.orbitPitch = state.roadPrevView.pitch;
    state.orbitDist = state.roadPrevView.dist;
    state.roadPrevView = null;
  }
  if (road.drawing) road.clear();
  statusBanner.classList.remove('visible', 'loading');
  if (!silent) hideBanner();
}

function finishRoad() {
  const res = road.finish();
  stopRoadDrawing();
  if (!res) {
    lapBadge.hidden = true;
    notify('ลบถนนแล้ว (ลากยาวขึ้นอีกนิดเพื่อวาดถนนใหม่)');
    return;
  }
  sound.playPop();
  buzz(25);
  vehicleCtrl.setPath(res.points, res.loop);
  resetLap();
  lapBadge.hidden = !res.loop;
  renderLapHud();
  const mid = res.points[Math.floor(res.points.length / 2)];
  const at = worldGroup.localToWorld(new THREE.Vector3(mid.x, 0.4, mid.z));
  popups.pop(res.loop ? 'สนามแข่ง! 🏁' : 'ถนนพร้อม! GO!', at, 'gold');
  if (state.starGame) starField.start(8, res.points, vehicleCtrl.x, vehicleCtrl.z);
}

function cancelPathFollow() {
  if (vehicleCtrl && vehicleCtrl.isFollowingPath()) {
    vehicleCtrl.clearPath();
    notify('คุมเองแล้ว — กด 🤖 ให้รถกลับไปวิ่งตามถนน');
  }
}

threeCanvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'drive') return;
  if (state.roadDrawing) {
    if (roadPointerId !== null) return;
    const p = screenToTable(e.clientX, e.clientY);
    if (!p) return;
    try {
      threeCanvas.setPointerCapture(e.pointerId);
    } catch (_) {}
    roadPointerId = e.pointerId;
    road.begin(p);
    return;
  }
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
  if (state.roadDrawing) {
    if (e.pointerId !== roadPointerId) return;
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ce of evs.length ? evs : [e]) {
      const p = screenToTable(ce.clientX, ce.clientY);
      if (p) road.add(p);
    }
    return;
  }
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
  if (state.roadDrawing && e.pointerId === roadPointerId) {
    roadPointerId = null;
    finishRoad();
    return;
  }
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
    if (keyName === 'gas' || keyName === 'brake' || keyName === 'left' || keyName === 'right') {
      if (state.autoCruise) {
        state.autoCruise = false;
        btnCruise.classList.remove('active');
        if (vehicleCtrl) vehicleCtrl.setAutoCruise(false);
      }
      cancelPathFollow();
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
  [padLeft, padRight, padGas, padBrake, padNitro, padJump, btnHorn].forEach((b) => b.classList.remove('active'));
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
  if (e.code === 'KeyR') {
    if (state.roadDrawing) stopRoadDrawing();
    else startRoadDrawing();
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
    if (mapped !== 'boost') cancelPathFollow();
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

templatePopover.querySelectorAll('.tpl-btn[data-template]').forEach((btn) => {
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
  if (road.hasRoad() && vehicleCtrl) {
    if (vehicleCtrl.isFollowingPath()) {
      vehicleCtrl.clearPath();
      notify('หยุดวิ่งตามถนน — คุมเองได้เลย');
    } else {
      state.autoCruise = false;
      btnCruise.classList.remove('active');
      vehicleCtrl.setPath(road.points, road.loop);
      notify(road.loop ? 'กลับเข้าสนามแข่ง! 🏁' : 'วิ่งตามถนนที่วาดไว้!');
    }
    return;
  }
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

btnRoad.addEventListener('click', () => {
  sound.unlock();
  if (state.roadDrawing) {
    stopRoadDrawing();
    return;
  }
  if (state.world === 'webxr') {
    notify('โหมด WebXR ยังวาดถนนไม่ได้ ลองใช้กล้อง AR หรือโต๊ะสตูดิโอครับ', 'error');
    return;
  }
  startRoadDrawing();
});

btnStars.addEventListener('click', () => {
  sound.unlock();
  state.starGame = !state.starGame;
  btnStars.classList.toggle('active', state.starGame);
  starCount.hidden = !state.starGame;
  if (state.starGame) {
    state.starsGot = 0;
    state.combo = 0;
    starVal.textContent = '0';
    starField.start(8, road.points, vehicleCtrl ? vehicleCtrl.x : 0, vehicleCtrl ? vehicleCtrl.z : 0);
    notify('เกมเก็บดาวเริ่ม! เก็บต่อเนื่องได้คอมโบ ⭐', 'success');
  } else {
    starField.stop();
  }
});

btnTilt.addEventListener('click', toggleTilt);

// ---- Garage (localStorage) ----
const GARAGE_KEY = 'sketchdrive.garage.v1';
const GARAGE_MAX = 24;

function loadGarage() {
  try {
    const arr = JSON.parse(localStorage.getItem(GARAGE_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

function storeGarage(list) {
  try {
    localStorage.setItem(GARAGE_KEY, JSON.stringify(list.slice(0, GARAGE_MAX)));
    return true;
  } catch (_) {
    return false;
  }
}

// Crop a box around the car from the composited frame (camera feed + 3D).
function makeCarThumbnail() {
  try {
    const w = 360;
    const h = Math.round(w * (threeCanvas.height / Math.max(1, threeCanvas.width)));
    const full = document.createElement('canvas');
    full.width = w;
    full.height = h;
    drawCompositeFrame(full.getContext('2d'), w, h);
    const p = carWorldPos(0.4);
    const v = p ? p.clone().project(camera) : new THREE.Vector3();
    const cx = (v.x * 0.5 + 0.5) * w;
    const cy = (-v.y * 0.5 + 0.5) * h;
    // Measure ~3 car-units across the screen at the car's depth for a roomy crop.
    let size = w * 0.8;
    if (p) {
      camera.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(1.5 * worldGroup.scale.x);
      const a = p.clone().add(right).project(camera);
      const b = p.clone().sub(right).project(camera);
      size = THREE.MathUtils.clamp(Math.abs(a.x - b.x) * 0.5 * w, 90, w);
    }
    const out = document.createElement('canvas');
    out.width = 224;
    out.height = 140;
    const octx = out.getContext('2d');
    const sw = size;
    const sh = size * (140 / 224);
    octx.drawImage(full, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, 224, 140);
    return out.toDataURL('image/jpeg', 0.78);
  } catch (_) {
    return sketchPad.makeThumbnail(224);
  }
}

btnSaveCar.addEventListener('click', () => {
  sound.unlock();
  if (!sketchPad.hasSketch()) return;
  const list = loadGarage();
  const entry = {
    id: Date.now().toString(36),
    name: `รถคันที่ ${list.length + 1}`,
    ts: Date.now(),
    palette: state.paletteKey,
    sketch: sketchPad.exportStrokes(),
    thumb: makeCarThumbnail(),
  };
  list.unshift(entry);
  if (!storeGarage(list)) {
    entry.thumb = sketchPad.makeThumbnail(160);
    if (!storeGarage(list)) {
      notify('พื้นที่เก็บเต็ม ลบรถเก่าในโรงรถก่อนครับ', 'error');
      return;
    }
  }
  sound.playCoin(3);
  popups.pop('เก็บเข้าโรงรถแล้ว! 🏠', carWorldPos(), 'gold');
});

function renderGarage() {
  const list = loadGarage();
  garageGrid.innerHTML = '';
  garageEmpty.hidden = list.length > 0;
  for (const car of list) {
    const card = document.createElement('div');
    card.className = 'garage-card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    const img = document.createElement('img');
    img.src = car.thumb || '';
    img.alt = car.name;
    const name = document.createElement('div');
    name.className = 'garage-name';
    name.textContent = car.name;
    const meta = document.createElement('div');
    meta.className = 'garage-meta';
    const dot = document.createElement('span');
    dot.className = 'garage-dot';
    dot.style.background = (PALETTES[car.palette] || PALETTES.yellow).body;
    const date = document.createElement('span');
    date.textContent = new Date(car.ts).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
    meta.append(dot, date);
    const del = document.createElement('button');
    del.className = 'garage-del';
    del.type = 'button';
    del.textContent = '✕';
    del.setAttribute('aria-label', 'ลบ ' + car.name);
    del.addEventListener('click', (ev) => {
      ev.stopPropagation();
      storeGarage(loadGarage().filter((c) => c.id !== car.id));
      renderGarage();
    });
    card.append(img, name, meta, del);
    card.addEventListener('click', () => {
      sound.unlock();
      if (state.mode !== 'draw') enterDrawMode();
      if (sketchPad.importStrokes(car.sketch)) {
        const pal = PALETTES[car.palette] ? car.palette : state.paletteKey;
        state.paletteKey = pal;
        swatchRail.querySelectorAll('.swatch-btn').forEach((b, i) => b.classList.toggle('selected', PALETTE_KEYS[i] === pal));
        sound.playWheelSnap();
        notify(`เรียก ${car.name} ออกจากโรงรถแล้ว — กดเสกได้เลย!`, 'success');
      }
      garageModal.classList.remove('open');
    });
    garageGrid.appendChild(card);
  }
}

btnOpenGarage.addEventListener('click', (e) => {
  e.stopPropagation();
  templatePopover.classList.remove('open');
  renderGarage();
  garageModal.classList.add('open');
});
btnCloseGarage.addEventListener('click', () => garageModal.classList.remove('open'));
garageModal.addEventListener('click', (e) => {
  if (e.target === garageModal) garageModal.classList.remove('open');
});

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
    let steer = (state.input.left ? 1 : 0) - (state.input.right ? 1 : 0);
    if (steer === 0 && state.tiltSteer) steer = state.tiltValue;
    vehicleCtrl.setInput({
      throttle,
      steer,
      brake: state.input.brake && !state.input.gas,
      boost: state.input.boost,
    });

    const activeObs = state.world === 'studio' ? studioObstacles : [];
    const telemetry = vehicleCtrl.update(dt, activeObs);
    speedVal.textContent = String(Math.round(Math.abs(telemetry.speed) * 14));

    handleVehicleEvents(vehicleCtrl.drainEvents());
    emitSkids(telemetry);
    btnCruise.classList.toggle('active', state.autoCruise || telemetry.following);

    if (state.starGame) {
      const got = starField.update(dt, telemetry.x, telemetry.y, telemetry.z, road.points);
      for (const g of got) {
        const now = performance.now();
        state.combo = now - state.lastStarAt < 2600 ? state.combo + 1 : 1;
        state.lastStarAt = now;
        state.starsGot += 1;
        starVal.textContent = String(state.starsGot);
        const pts = 50 * state.combo;
        addScore(pts);
        const at = worldGroup.localToWorld(new THREE.Vector3(g.x, 0.6, g.z));
        popups.pop(state.combo > 1 ? `+${pts} COMBO x${state.combo}` : `+${pts} ⭐`, at, state.combo >= 4 ? 'mega' : 'gold');
        sound.playCoin(state.combo);
        buzz(18);
      }
    }
    renderLapHud();
  }
  road.update();
  skids.update(dt);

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
    const parallax = state.gyroEnabled && state.world === 'studio';
    const yaw = state.orbitYaw + (parallax ? state.gyroOffsetYaw : 0);
    const pitch = THREE.MathUtils.clamp(
      (state.world === 'camera' ? state.arTilt : state.orbitPitch) + (parallax ? state.gyroOffsetPitch : 0),
      0.1,
      1.2
    );

    if (state.world === 'studio') {
      worldGroup.position.set(0, 0, 0);
      worldGroup.scale.setScalar(1);
      if (state.roadDrawing) {
        camTarget.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dt * 4));
      } else if (vehicleRig && state.mode === 'drive') {
        // Track the car tighter on a drawn road so the whole track stays readable.
        const follow = road.hasRoad() ? 0.8 : 0.48;
        camTarget.lerp(
          new THREE.Vector3(vehicleRig.root.position.x * follow, 0.45 + vehicleRig.root.position.y * 0.25, vehicleRig.root.position.z * follow),
          Math.min(1, dt * 5)
        );
      } else {
        camTarget.lerp(new THREE.Vector3(0, 0.35, 0), Math.min(1, dt * 4));
      }
      const racing = road.hasRoad() && state.mode === 'drive' && !state.roadDrawing;
      const dist = racing
        ? (state.orbitDist + 2.2) * Math.sqrt(Math.max(1, 0.8 / camera.aspect))
        : state.orbitDist;
      desiredCamPos.set(
        camTarget.x + Math.sin(yaw) * Math.cos(pitch) * dist,
        camTarget.y + Math.sin(pitch) * dist,
        camTarget.z + Math.cos(yaw) * Math.cos(pitch) * dist
      );
      camera.position.lerp(desiredCamPos, Math.min(1, dt * 8));
      camera.lookAt(camTarget);
    } else if (state.world === 'camera' && state.gyroEnabled && state.arLock) {
      // 3DoF world-locked AR: real phone rotation drives the virtual camera.
      worldGroup.position.set(0, state.arFloorY, 0);
      worldGroup.scale.setScalar(state.arScale);
      lockDelta.copy(state.arLock.baseInv).multiply(state.arLock.q);
      camera.position.copy(state.arLock.camPos);
      camera.quaternion.copy(state.arLock.camQuat).multiply(lockDelta);
    } else if (state.world === 'camera' && state.roadDrawing) {
      // Hold the camera still while the finger paints the road.
      worldGroup.position.set(0, state.arFloorY, 0);
      worldGroup.scale.setScalar(state.arScale);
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
  getVehicleInfo: () => vehicleRig ? { dimensions: vehicleRig.dimensions, pos: vehicleRig.root.position.toArray(), handDrawn: vehicleRig.handDrawn } : null,
  road,
  starField,
  // Test helper mimicking a finger stroke: pts = [[x,z],...] in table units.
  drawRoad: (pts) => {
    startRoadDrawing();
    road.begin({ x: pts[0][0], z: pts[0][1] });
    pts.slice(1).forEach(([x, z]) => road.add({ x, z }));
    finishRoad();
    return { loop: road.loop, n: road.points ? road.points.length : 0 };
  },
  screenToTable,
  toggleStars: () => btnStars.click(),
};
