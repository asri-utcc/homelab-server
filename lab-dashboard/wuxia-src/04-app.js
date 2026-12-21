
finalizeLanterns();
master.g.position.copy(MASTER_HOME());
master.g.rotation.y = 0;

// ── สำนักสาขา (分舵) = เครื่องลูกข่าย Agent Hub (วางตรงแนวบล็อกในเมือง) ─
const branches = {};
function buildBranch(node, i) {
  const [x, z, ry] = NODE_SITES[i % NODE_SITES.length];
  const g = new THREE.Group(), K = kit(), gpu = !!node.hasNvenc;
  hall(K, g, { w: 7.0, d: 4.4, h: 2.8, z: -0.8, roof: gpu ? 'roofGold' : 'roofBlue', curl: 1.0, ov: 1.2 });
  for (const s of [-1, 1]) K.cyl('red', 0.2, 0.22, 3.8, s * 2.1, 1.9, 4.4, 8);
  K.box('red', 4.8, 0.36, 0.44, 0, 3.65, 4.4); K.add(gpu ? 'roofGold' : 'roofBlue', roofGeo(5.8, 1.4, 0.65, 0.55), 0, 3.9, 4.4);
  K.box('stoneD', 1.0, 6.2, 1.0, -3.0, 3.1, -2.2);
  const bn = flagPole(K, g, (node.displayName || node.nodeId).slice(0, 12), 4.5, 3.5, 0, { h: 7.4, len: 3.1, bg: gpu ? '#8a5a12' : '#1d3a5f' });
  K.build(g);
  const pl = plaque('分舵', { w: 1.9, h: 0.65 }); pl.position.set(0, 3.05, 4.65); g.add(pl);
  const sm = emitter({ n: 22, c1: 0xb8b2a8, c2: 0x6a665e, size: 9, rise: 11, spread: 1.4, life: 5, alpha: 0.4, drift: 7 });
  sm.position.set(-3.0, 6.3, -2.2); g.add(sm);
  g.userData = { site: { x, z, ry: ry || 0 }, smoke: sm, banner: bn };
  place(null, g);
  const id = 'node:' + node.nodeId;
  register(id, g, { title: node.displayName || node.nodeId, zh: '分舵', icon: gpu ? '🏯⚡' : '🏯', anchorY: 10, link: '/agent-hub', linkLabel: 'เปิด Agent Hub', nodeId: node.nodeId });
  buildings[id].wp = worldOf(g, 0, 10, 0);
  registerBranchDoor(id, x, z);
  branches[node.nodeId] = { g, node, b: buildings[id] };
  updateDir(true);
  return branches[node.nodeId];
}
for (const b of Object.values(buildings)) b.wp = worldOf(b.g, 0, b.anchor.y, 0);

// ════════════════════════════════════════════════════════════════
//  เวลา / ดวงอาทิตย์จริง / สีฟ้าแบบภาพวาดหมึก
// ════════════════════════════════════════════════════════════════
let timeOverride = null;
if (/^\d{1,2}:\d{2}$/.test(PARAMS.get('t') || '')) { const [h, m] = PARAMS.get('t').split(':').map(Number); timeOverride = clamp(h * 60 + m, 0, 1439); }
function bkkOf(d) { return new Date(d.getTime() + (d.getTimezoneOffset() + 420) * 60000); }
function bkkNow() { return bkkOf(new Date()); }
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function sunElevation(date, minutesOfDay) {
  const start = new Date(date.getFullYear(), 0, 0), doy = Math.floor((date - start) / 86400000);
  const decl = -23.44 * Math.cos((2 * Math.PI / 365) * (doy + 10)) * Math.PI / 180;
  const B = 2 * Math.PI * (doy - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const H = ((minutesOfDay + 4 * (LON - 105) + eot) / 4 - 180) * Math.PI / 180, lat = LAT * Math.PI / 180;
  const el = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
  return { el: el * 180 / Math.PI, az };
}
function sunTimes(date) {
  let rise = null, set = null, prev = sunElevation(date, 0).el;
  for (let m = 1; m < 1440; m++) { const e = sunElevation(date, m).el; if (prev < -0.83 && e >= -0.83) rise = m; if (prev >= -0.83 && e < -0.83) set = m; prev = e; }
  return { rise, set };
}
const fmtMin = (m) => m == null ? '—' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
const SKY_KEYS = [
  { el: -18, top: 0x0a0f24, bot: 0x1e2748, fog: 0x1b2342, ink: 0x080b1a, sun: 0x000000, sunI: 0, hemi: 0.62, glint: 0x8090c0 },
  { el: -8, top: 0x18214c, bot: 0x45467a, fog: 0x363a66, ink: 0x121836, sun: 0x000000, sunI: 0, hemi: 0.66, glint: 0x8a90c8 },
  { el: -2, top: 0x4b5590, bot: 0xf09a78, fog: 0xc99a8e, ink: 0x3a2f4a, sun: 0xff8a50, sunI: 0.5, hemi: 0.72, glint: 0xffa070 },
  { el: 4, top: 0x8eaed6, bot: 0xf6d3a6, fog: 0xe6d4bc, ink: 0x5a5662, sun: 0xffb878, sunI: 1.4, hemi: 0.85, glint: 0xffd0a0 },
  { el: 14, top: 0x9cc4e4, bot: 0xeef0e6, fog: 0xdfe5dc, ink: 0x587079, sun: 0xfff0dc, sunI: 2.1, hemi: 0.95, glint: 0xffffff },
  { el: 45, top: 0x8cbfe8, bot: 0xf1f3ea, fog: 0xe4eae3, ink: 0x4f6b78, sun: 0xffffff, sunI: 2.5, hemi: 1.05, glint: 0xffffff },
];
const cA = new THREE.Color(), cB = new THREE.Color();
function seg(el) { let i = 0; while (i < SKY_KEYS.length - 2 && el > SKY_KEYS[i + 1].el) i++; const a = SKY_KEYS[i], b = SKY_KEYS[i + 1]; return [a, b, smooth(a.el, b.el, el)]; }
function mixKey(el, k, out = new THREE.Color()) { const [a, b, t] = seg(el); return out.copy(cA.setHex(a[k])).lerp(cB.setHex(b[k]), t); }
function mixNum(el, k) { const [a, b, t] = seg(el); return lerp(a[k], b[k], t); }
const SHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const SHI_TH = ['จื่อ · หนู', 'โฉ่ว · วัว', 'อิ๋น · เสือ', 'เหม่า · กระต่าย', 'เฉิน · มังกร', 'ซื่อ · งู', 'อู่ · ม้า', 'เว่ย · แพะ', 'เซิน · ลิง', 'โหย่ว · ไก่', 'ซวี · สุนัข', 'ไฮ่ · หมู'];
const shiIdx = (min) => Math.floor(((min / 60 + 1) % 24) / 2);

const S = { ov: null, live: null, hist: null, seenJobs: new Set(), firstLoad: true, ai: 0, cpu: 0, ram: 0, watts: 0, feed: [], series: [], net: null, netRate: null, activeNodes: new Map(), mist: 0 };
const fogC = new THREE.Color(), tmpC = new THREE.Color(), sunV = new THREE.Vector3(), moonV = new THREE.Vector3();
function applyTime() {
  const now = bkkNow(), mins = timeOverride ?? (now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60);
  const { el, az } = sunElevation(now, mins);
  const er = el * Math.PI / 180;
  sunV.set(-Math.sin(az) * Math.cos(er), Math.sin(er), Math.cos(az) * Math.cos(er)).normalize();
  moonV.set(-sunV.x, Math.max(0.35, -sunV.y), -sunV.z).normalize();
  const night = smooth(4, -8, el); NIGHT.value = night;
  // ดึก (22:30–04:30): บ้านชาวบ้านบางหลังทยอยดับไฟนอน
  const lateK = mins >= 1350 ? smooth(1350, 1440, mins) : mins < 280 ? 1 - smooth(210, 280, mins) : 0;
  LATE.value = clamp(lateK * night, 0, 1);
  mixKey(el, 'top', skyU.uTop.value); mixKey(el, 'bot', skyU.uBot.value); mixKey(el, 'sun', skyU.uSunCol.value);
  skyU.uSunDir.value.copy(sunV); skyU.uMoonDir.value.copy(moonV);
  // หมอก: ยามเช้า/เย็น + RAM สูง (>74% จึงเริ่มมีหมอกหนา เพื่อให้กลางวันปกติภาพคมชัด)
  const dawn = smooth(-8, 0, el) * smooth(14, 3, el) * 0.45;
  const mist = clamp(Math.max(dawn, smooth(74, 94, S.ram) * 0.82), 0, 1); S.mist = lerp(S.mist, mist, 0.05);
  mixKey(el, 'fog', fogC); scene.fog.color.copy(fogC);
  scene.fog.near = lerp(110, 28, S.mist); scene.fog.far = lerp(520, 230, S.mist);
  renderer.setClearColor(fogC);
  for (const [i, u] of MOUNTAIN_LAYERS.entries()) { u.uMist.value.copy(fogC); mixKey(el, 'ink', u.uInk.value).lerp(fogC, i * 0.12 + S.mist * 0.3); }
  for (const m of CLOUD_MATS) { m.color.copy(fogC).lerp(tmpC.setHex(0xffffff), 0.5 - night * 0.35); m.opacity = 0.5 + S.mist * 0.4; }
  for (const m of MISTS) { m.material.color.copy(fogC).lerp(tmpC.setHex(0xffffff), 0.4 - night * 0.3); m.material.opacity = 0.12 + S.mist * 0.55; }
  const sI = mixNum(el, 'sunI'), mI = 0.65 * night;
  sun.position.copy(sunV).multiplyScalar(sI).add(tmpV.copy(moonV).multiplyScalar(mI)).normalize().multiplyScalar(160);
  sun.color.copy(mixKey(el, 'sun', tmpC)).lerp(cB.setHex(0x9fb4ff), clamp(mI / (sI + mI + 1e-3), 0, 1));
  sun.intensity = sI + mI;
  hemi.intensity = mixNum(el, 'hemi') * (1 - S.mist * 0.15); hemi.color.setHex(0xffffff).lerp(tmpC.setHex(0x8ea0d8), night * 0.8); hemi.groundColor.setHex(0x6b7a5a).lerp(tmpC.setHex(0x2a3050), night);
  if (S.flash > 0) { hemi.intensity += S.flash * 3; S.flash -= 0.08; }
  waterU.uSky.value.copy(skyU.uBot.value).lerp(skyU.uTop.value, 0.4); waterU.uDeep.value.setHex(0x2f6670).lerp(tmpC.setHex(0x0d1a2c), night);
  waterU.uLight.value.copy(el > -2 ? sunV : moonV); mixKey(el, 'glint', waterU.uGlint.value);
  // หน้าต่างกระดาษ/โคม ค่อยๆ สว่าง ไม่ใช่สลับทีเดียว
  M.wall.emissiveIntensity = night * 0.95; M.paper.emissiveIntensity = 0.1 + night * 1.3; M.lanternR.emissiveIntensity = 0.3 + night * 1.6;
  document.body.classList.toggle('night', night > 0.5);
  renderer.toneMappingExposure = 1.05 + night * 0.25;
  S.el = el; S.mins = mins;
  return { el, mins };
}
const tmpV = new THREE.Vector3();
function fmtHms(d) { const b = bkkOf(d); return `${String(b.getHours()).padStart(2, '0')}:${String(b.getMinutes()).padStart(2, '0')}:${String(b.getSeconds()).padStart(2, '0')}`; }
function uiClock() {
  const now = bkkNow(), mins = timeOverride ?? (now.getHours() * 60 + now.getMinutes());
  const clk = fmtMin(mins) + (timeOverride != null ? ' (ทดลอง)' : '');
  $('clock').textContent = clk;
  const i = shiIdx(mins); $('shichen').innerHTML = `<span class="seal">${SHI[i]}时</span> ยาม${SHI_TH[i]}`;
  if ($('tlMiniClock')) $('tlMiniClock').textContent = clk;
  if ($('tlMiniShi')) $('tlMiniShi').innerHTML = `<span class="zh">${SHI[i]}时</span> · ยาม${SHI_TH[i].split(' · ')[0]}`;
  if ($('tl-reset')) $('tl-reset').classList.toggle('show', timeOverride != null);
  const w = S.cpu < 30 ? '🍃 ลมสงบ' : S.cpu < 60 ? '🍃 ลมพัดเอื่อย' : S.cpu < 85 ? '🌬️ ลมแรง' : '🌪️ พายุลม';
  const r = S.ram < 60 ? (S.el > 0 ? '☀️ ฟ้าใส' : '🌙 ฟ้าโปร่ง') : S.ram < 85 ? '🌫️ หมอกลง' : S.ram < 92 ? '🌧️ ฝนโปรย' : '⛈️ ฝนฟ้าคะนอง';
  $('weather').textContent = `${w} · ${r}`; $('weather').title = `ลมตาม CPU ${num(S.cpu)}% · ฟ้าตาม RAM ${num(S.ram)}%`;
  if (_npcCrowdSummary && $('crowdInfo')) $('crowdInfo').textContent = _npcCrowdSummary;
}

// ── คำนวณความคึกคักของแต่ละสำนักจากโหลดจริง (คุมจำนวนชาวบ้าน & จอมยุทธที่เข้าออก) ──
function computeServiceBusy() {
  const ov = S.ov || {}, inf = ov.infra || {}, dk = inf.docker || {};
  const pm2Cpu = (name) => { const p = pm2Of(name); return p && p.status === 'online' ? (p.cpu || 0) : -1; };
  // หอเทียนจี = ตึกแชท AI: ยิ่งเปิดแชททำงานหลาย session จอมยุทธและชาวบ้านยิ่งเข้าออกหนาแน่น!
  const aiSessions = S.ai || 0;
  SERVICE_BUSY.hero = aiSessions > 0 ? clamp(0.48 + aiSessions * 0.22, 0.55, 1.0) : clamp(0.14 + (S.cpu / 100) * 0.35 + ((ov.ai?.unreadCount || 0) > 0 ? 0.12 : 0), 0.12, 0.55);
  SERVICE_BUSY.studio = (ov.videos?.activeCount || 0) > 0 ? 1.0 : (ov.videos?.unseenCount || 0) > 0 ? 0.24 : 0.04;
  const bCpu = pm2Cpu('onepercentbot'); SERVICE_BUSY.bank = bCpu < 0 ? 0 : clamp(0.12 + bCpu / 25, 0.12, 0.85);
  SERVICE_BUSY.power = clamp((S.watts - 250) / 2200, 0.08, 1.0);
  const gCpu = pm2Cpu('ai-gateway'); SERVICE_BUSY.observ = gCpu < 0 ? 0 : clamp(0.08 + gCpu / 30 + aiSessions * 0.22, 0.08, 0.95);
  const nRate = S.netRate ? S.netRate.rx + S.netRate.tx : 0;
  SERVICE_BUSY.radio = nRate > 0 ? clamp(0.08 + Math.log10(1 + nRate / 1000) / 3.6, 0.08, 0.88) : 0.12;
  SERVICE_BUSY.docker = (dk.running || 0) > 0 ? clamp(0.10 + (dk.running / 20) * 0.65, 0.10, 0.78) : 0.02;
  SERVICE_BUSY.home = pm2Cpu('iot-dashboard') < 0 ? 0.02 : 0.24;
  const hr = (S.mins ?? 720) / 60;
  const scCpu = pm2Cpu('brightspeak-academy');
  SERVICE_BUSY.school = scCpu < 0 ? 0 : clamp((hr >= 7.5 && hr <= 16.5 ? 0.32 : 0.07) + scCpu / 30, 0.05, 0.72);
  const csCpu = pm2Cpu('valoria-rpg');
  SERVICE_BUSY.castle = csCpu < 0 ? 0 : clamp(0.15 + csCpu / 25, 0.12, 0.75);
  const disks = ov.host?.disks || [];
  const maxD = disks.length ? Math.max(...disks.map((d) => d.usedPct || 0)) : 20;
  SERVICE_BUSY.storage = clamp(maxD / 150, 0.06, 0.55);
  for (const [nid, br] of Object.entries(branches)) {
    const n = br.node || {};
    SERVICE_BUSY['node:' + nid] = !n.online ? 0 : n.currentJob ? 1.0 : clamp((n.cpuPct || 0) / 85, 0.05, 0.8);
  }
}

// ════════════════════════════════════════════════════════════════
//  ข้อมูลจริง
// ════════════════════════════════════════════════════════════════
async function getJson(url) { const r = await fetch(url, { cache: 'no-store', credentials: 'same-origin' }); if (r.status === 401) { location.href = '/login?next=/wuxia.html'; throw new Error('auth'); } return r.json(); }
const pm2Of = (name) => (S.ov?.infra?.pm2?.items || []).find((p) => p.name === name) || null;
const svc = (re) => (S.ov?.infra?.services?.items || []).filter((s) => re.test(s.id + ' ' + s.name));
const fmtB = (b) => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(0) + ' MB';
const fmtUp = (s) => s > 86400 ? (s / 86400).toFixed(1) + ' วัน' : s > 3600 ? (s / 3600).toFixed(1) + ' ชม.' : Math.round(s / 60) + ' นาที';
const fmtRate = (b) => b == null ? '—' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB/s' : b > 1e3 ? (b / 1e3).toFixed(0) + ' kB/s' : Math.round(b) + ' B/s';

function setStatus(id, status, why) {
  const b = buildings[id]; if (!b) return;
  if (b.status !== status && !S.firstLoad) {
    if (status === 'down') { pushFeed(`🔥 ${b.title} มีปัญหา: ${why || ''}`); toast(`🔥 <b>${esc(b.title)}</b> มีปัญหา — ${esc(why || '')}`, 'bad'); masterGo(b, `ไปดู${b.zh}ขอรับ!`); }
    if (b.status === 'down' && status !== 'down') { pushFeed(`✅ ${b.title} กลับมาปกติ`); toast(`✅ <b>${esc(b.title)}</b> กลับมาปกติแล้ว`, 'ok'); }
  }
  b.status = status; b.why = why || '';
  setFire(b, status === 'down' || b.drill);
  b.label.querySelector('.dot').className = 'dot ' + status;
  b.label.classList.toggle('alert', status === 'down' || !!b.drill);
}
function setFire(b, on) {
  if (on && !b.fire) {
    const f = emitter({ n: 40, c1: 0xffe07a, c2: 0xff3a10, size: 11, rise: 6, spread: 4, life: 1.3, additive: true, alpha: 1 });
    const s = emitter({ n: 34, c1: 0x2a2424, c2: 0x6a625c, size: 26, rise: 22, spread: 5, life: 5, alpha: 0.55, drift: 10 });
    const y = Math.max(3, b.anchor.y - 4); f.position.set(0, y, 0); s.position.set(0, y + 2, 0);
    b.g.add(f, s); b.fire = [f, s];
  } else if (!on && b.fire) { for (const p of b.fire) { b.g.remove(p); p.geometry.dispose(); p.material.dispose(); } b.fire = null; }
}
function pushFeed(t) {
  const n = bkkNow(); S.feed.unshift(`${fmtMin(n.getHours() * 60 + n.getMinutes())} ${t}`); S.feed = S.feed.slice(0, 8);
  $('feed').innerHTML = S.feed.map((x) => `<span>${esc(x)}</span>`).join('');
}
function toast(html, kind = 'ok') {
  const el = document.createElement('div'); el.className = `toast scroll ${kind}`; el.innerHTML = html;
  $('toasts').prepend(el); setTimeout(() => { el.style.transition = 'opacity .6s'; el.style.opacity = 0; setTimeout(() => el.remove(), 700); }, 7000);
  while ($('toasts').children.length > 4) $('toasts').lastChild.remove();
}

async function refreshOverview(forceCard = false) {
  try {
    const ov = await getJson('/api/overview'); if (!ov || !ov.ok) return;
    S.ov = ov; S.lastFetchText = fmtHms(new Date()); const h = ov.host || {};
    S.cpu = h.cpu?.pct || 0; S.ram = h.mem?.pct || 0;
    S.series.push({ t: Date.now(), cpu: S.cpu, ram: S.ram }); if (S.series.length > 360) S.series.shift();
    if (h.net && S.net) { const dt = (Date.now() - S.net.t) / 1000; if (dt > 1) S.netRate = { rx: Math.max(0, (h.net.rx - S.net.rx) / dt), tx: Math.max(0, (h.net.tx - S.net.tx) / dt) }; }
    if (h.net) S.net = { t: Date.now(), rx: h.net.rx, tx: h.net.tx };
    const kv = (id, v, cls = '') => { const e = $(id); e.textContent = v; if (cls !== null) e.className = 'v ' + cls; };
    kv('k-cpu', num(S.cpu) + '%', S.cpu > 85 ? 'bad' : S.cpu > 60 ? 'warn' : ''); $('b-cpu').style.width = S.cpu + '%'; $('b-cpu').style.background = S.cpu > 85 ? 'var(--bad)' : S.cpu > 60 ? 'var(--warn)' : 'var(--gold)';
    kv('k-ram', num(S.ram) + '%', S.ram > 85 ? 'bad' : S.ram > 70 ? 'warn' : ''); $('b-ram').style.width = S.ram + '%'; $('b-ram').style.background = S.ram > 85 ? 'var(--bad)' : S.ram > 70 ? 'var(--warn)' : 'var(--gold)';
    const ag = ov.agents || {}, inf = ov.infra || {}, dk = inf.docker || {}, en = inf.energy || {};
    $('k-ag').textContent = `${ag.onlineNodes || 0}/${ag.totalNodes || 0}`; $('k-ag2').textContent = `กำลังทำงาน ${ag.activeJobCount || 0}`;
    if (S.netRate) { $('k-net').textContent = '↓' + fmtRate(S.netRate.rx).replace('/s', ''); $('k-net2').textContent = '↑ ' + fmtRate(S.netRate.tx); } else { $('k-net2').textContent = 'กำลังวัด…'; }
    if (en.today) { $('k-thb').textContent = '฿' + num(en.today.cost_thb, 2); $('k-thb2').textContent = `${num(en.today.energy_kwh, 1)} kWh · เดือนนี้ ฿${num(en.this_month?.cost_thb)}`; }
    if (!S.live && en.realtime) S.watts = en.realtime.power_watts || 0;
    // สำนักสาขา
    (ag.nodes || []).forEach((n, i) => {
      const br = branches[n.nodeId] || buildBranch(n, Object.keys(branches).length);
      br.node = n;
      setStatus('node:' + n.nodeId, n.online ? (n.cpuPct > 92 ? 'warn' : 'ok') : 'down', n.online ? (n.cpuPct > 92 ? 'CPU สูง' : '') : 'ลูกข่ายออฟไลน์');
      const u = br.g.userData.smoke.userData.u; u.uRate.value = n.online ? 0.15 + clamp(n.cpuPct / 100, 0, 1) * 0.85 : 0;
    });
    // ศิษย์ส่งงาน
    S.activeNodes = new Map();
    for (const j of (ag.activeJobs || [])) { const nid = j.nodeId || Object.values(branches).find((b) => (b.node.displayName || '').toLowerCase() === String(j.nodeName || '').toLowerCase())?.node.nodeId; if (nid) S.activeNodes.set(nid, j.name); }
    for (const n of (ag.nodes || [])) if (n.currentJob && !S.activeNodes.has(n.nodeId)) S.activeNodes.set(n.nodeId, n.currentJob.name);
    for (const j of [...(ag.activeJobs || []), ...(ag.recentJobs || [])]) {
      if (S.seenJobs.has(j.jobId)) continue; S.seenJobs.add(j.jobId);
      if (!S.firstLoad) pushFeed(`🏇 ศิษย์รับงาน "${j.name}" ไปสาขา ${j.nodeName || ''}`);
    }
    // สถานะสำนักจาก PM2
    for (const b of Object.values(buildings)) {
      if (!b.pm2 || b.id === 'home') continue;
      const p = pm2Of(b.pm2); if (p) setStatus(b.id, p.status === 'online' ? 'ok' : 'down', p.status !== 'online' ? `PM2 ${p.status}` : '');
    }
    const dn = (re) => svc(re).filter((x) => !x.up);
    const rD = dn(/wireguard|emqx|mqtt/i); setStatus('radio', rD.length ? 'down' : 'ok', rD.map((x) => x.name).join(', ') + ' ไม่ตอบ');
    const hD = dn(/homeassistant|home assistant|zigbee/i), iot = pm2Of('iot-dashboard');
    const why = [...(iot && iot.status !== 'online' ? [`IoT dashboard ${iot.status}`] : []), ...hD.map((x) => x.name + ' ไม่ตอบ')];
    setStatus('home', why.length ? 'down' : 'ok', why.join(', '));
    setStatus('docker', (dk.stopped || 0) > 0 ? 'warn' : 'ok', `${dk.stopped} container หยุดอยู่`);
    const sig = (dk.items || []).map((i) => i.name + i.state).join();
    if (harbor.userData.sig !== sig) { harbor.userData.sig = sig; rebuildCrates(dk.items || []); }
    const kuma = inf.kuma || {}; setStatus('lighthouse', (kuma.down || 0) > 0 ? 'warn' : 'ok', `${kuma.down} monitor ล่ม`);
    kumaT.userData.alarmSmoke.visible = (kuma.down || 0) > 0 || buildings.lighthouse.status === 'down';
    const disks = (h.disks || []).filter((d) => d.mount).slice(0, 4);
    storage.userData.silos.forEach((s, i) => { const d = disks[i]; s.g.visible = !!d || i === 0; s.target = d ? d.usedPct || 0 : 0; s.mount = d?.mount || ''; s.g.position.x = (i - (Math.max(1, disks.length) - 1) / 2) * 5.4; });
    const maxD = Math.max(0, ...disks.map((d) => d.usedPct || 0));
    setStatus('storage', maxD > 95 ? 'down' : maxD > 85 ? 'warn' : 'ok', `ดิสก์ใช้ไป ${num(maxD)}%`);
    setStatus('power', en.today || S.live ? 'ok' : 'warn', 'ยังไม่ได้ข้อมูล PZEM');
    const ai = ov.ai || {};
    if ((ai.runningCount || 0) > S.ai && !S.firstLoad) pushFeed(`🏮 AI เริ่มคิด: ${(ai.running?.[0]?.title || '').slice(0, 40)} (ปล่อยโคมลอย)`);
    S.ai = ai.runningCount || 0;
    skyLanternU.uCount.value = FEST.value > 0.5 ? 0.95 : (S.ai ? clamp(0.3 + S.ai * 0.25, 0, 1) : 0.08);
    computeServiceBusy();
    const v = ov.videos || {}, act = v.activeJobs?.[0];
    studio.userData.rendering = (v.activeCount || 0) + (ov.attention?.rendersActive || 0);
    if (act) { studio.userData.text = `● กำลังเรนเดอร์ · ${act.topic || act.title || act.id || ''}`; studio.userData.sub = `RENDERING ${v.activeCount} งาน`; }
    else { const l = v.unseen?.[0] || v.recent?.[0]; studio.userData.text = l ? `แสดงอยู่ · ${l.title}` : 'HOMELAB STUDIOS'; studio.userData.sub = `${v.unseenCount || 0} คลิปใหม่รอนายท่านดู`; }
    drawStudioScreen();
    const bot = pm2Of('onepercentbot');
    bank.userData.text = bot ? `ONEPERCENT ● ${bot.status.toUpperCase()} ● ออนไลน์ ${fmtUp(bot.uptimeSec || 0)} ● RAM ${fmtB(bot.mem || 0)} ● รีสตาร์ท ${bot.restarts ?? 0} ครั้ง ●` : 'ONEPERCENT TRADING BOT';
    drawBankTicker();
    radio.userData.birds.uRate.value = S.netRate ? clamp(0.15 + Math.log10(1 + (S.netRate.rx + S.netRate.tx) / 1000) / 4, 0.15, 1) : 0.3;
    updateHealth(); updateDir(); buildTimeline();
    if (S.selected && (forceCard || !S.cardHover)) selectBuilding(S.selected, true);
    if (S.firstLoad) setTimeout(() => $('loading').style.opacity = 0, 300), setTimeout(() => $('loading').remove(), 1600);
    S.firstLoad = false;
  } catch (e) { if (e.message !== 'auth') console.warn('overview', e); }
}
async function refreshLive(forceCard = false) {
  try {
    const d = await getJson('/api/energy/live'); if (!d.ok) return;
    S.live = d; S.lastFetchText = fmtHms(new Date()); S.watts = d.power?.load?.watts ?? d.power?.grid?.watts ?? S.watts;
    $('k-w').textContent = Math.round(S.watts).toLocaleString() + ' W';
    $('k-w2').textContent = `${num(d.meter?.voltage)} V · ${num(d.meter?.current, 2)} A`;
    computeServiceBusy();
    if (forceCard && S.selected) selectBuilding(S.selected, true);
  } catch (e) { if (e.message !== 'auth') console.warn('live', e); }
}
async function refreshHistory() { try { const d = await getJson('/api/energy/history?range=24h'); if (d && d.ok) { S.hist = d; buildTimeline(); } } catch (e) { if (e.message !== 'auth') console.warn('hist', e); } }
function updateHealth() {
  const bs = Object.values(buildings), bad = bs.filter((b) => b.status === 'down'), warn = bs.filter((b) => b.status === 'warn');
  const el = $('k-health'); el.className = 'v' + (bad.length ? ' bad' : warn.length ? ' warn' : '');
  el.textContent = bad.length ? `🔥 ${bad.length} จุด` : warn.length ? `⚠️ ${warn.length} จุด` : 'สงบสุข';
  $('k-health2').textContent = bad.length ? bad.map((b) => b.zh).join(' ') : warn.length ? warn.map((b) => b.zh).join(' ') + ' ควรดู' : `${bs.length} สำนักทำงานครบ`;
  document.title = (bad.length ? `🔥(${bad.length}) ` : '') + '江湖 · ยุทธภพโฮมแล็บ';
}
// ตู้สินค้า = container จริง (หยุด = สีเทา เอียง)
function rebuildCrates(items) {
  const n = Math.min(items.length, 30); crates.count = n; const c = new THREE.Color();
  items.slice(0, n).forEach((it, i) => {
    const row = Math.floor(i / 8), col = i % 8, run = it.state === 'running';
    _o.position.set((row % 2 ? 0.72 : -0.72), 1.05 + Math.floor(row / 2) * 0.92, 1.8 + col * 1.2); _o.rotation.set(0, run ? 0 : 0.4, run ? 0 : 0.35); _o.scale.setScalar(1); _o.updateMatrix();
    crates.setMatrixAt(i, _o.matrix);
    let hsh = 0; for (const ch of it.name) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
    crates.setColorAt(i, run ? c.setHSL((hsh % 360) / 360, 0.45, 0.5) : c.setHex(0x8a8a8a));
  });
  crates.instanceMatrix.needsUpdate = true; if (crates.instanceColor) crates.instanceColor.needsUpdate = true;
}

// ── โคมลอย (孔明灯) ขึ้นจากหอเทียนจีเมื่อ AI กำลังคิด ─────────────
const skyLanternU = { uT: TIME, uWind: WIND, uNight: NIGHT, uCount: { value: 0.08 }, uPx: { value: renderer.getPixelRatio() } };
PIXEL_U.push(skyLanternU.uPx);
{
  const n = 48, pos = new Float32Array(n * 3), sd = Float32Array.from({ length: n }, (_, i) => (i + 0.5) / n);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: skyLanternU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${PARTICLE_HEAD} uniform float uCount, uPx, uNight;
      void main(){ float t = fract(uT / 70.0 + h1(aSeed) ); float a = aSeed * 40.0;
        vec3 p = vec3(sin(a) * (3.0 + t * 30.0) + uWind * t * 40.0, ${(hero.userData.top + 4).toFixed(1)} + t * 130.0, cos(a) * (3.0 + t * 30.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = step(aSeed, uCount) * 2.6 * uPx * (300.0 / -mv.z);
        vA = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.6, t) * (0.35 + 0.65 * uNight) * (0.85 + 0.15 * sin(uT * 5.0 + a)); }`,
    fragmentShader: `varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float body = step(abs(q.x), 0.16) * step(abs(q.y), 0.22); float glow = pow(max(0.0, 1.0 - length(q) * 2.0), 2.0);
      vec3 c = vec3(1.0, 0.62, 0.25) * glow * 0.9 + vec3(1.0, 0.85, 0.5) * body; float a = max(body, glow * 0.8) * vA; if (a < 0.01) discard; gl_FragColor = vec4(c, a); }`,
  }));
  p.position.set(hero.position.x, 0, hero.position.z); p.frustumCulled = false; scene.add(p);
}

// ── วาฮิดออกโรง / ศิษย์ส่งงาน ─────────────────────────────────────
const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.style.display = 'none'; $('labels').appendChild(bubble);
let bubbleUntil = 0, masterBackAt = 0;
function frontOf(b, dist = 9) { const p = b.g.position, d = tmpV.set(Math.sin(b.g.rotation.y), 0, Math.cos(b.g.rotation.y)); const x = p.x + d.x * dist, z = p.z + d.z * dist; return new THREE.Vector3(x, Math.max(groundH(x, z), WATER_Y + 0.2) + (b.id === 'hero' ? 0 : 0), z); }
function masterGo(b, say) {
  leap(master, frontOf(b, (b.radius || 9) + 2), { h: 18, onLand: () => { master.g.rotation.y = Math.atan2(b.g.position.x - master.g.position.x, b.g.position.z - master.g.position.z); } });
  if (say) { bubble.textContent = '❗ ' + say; bubble.style.display = ''; bubbleUntil = performance.now() + 9000; }
  masterBackAt = performance.now() + 40000;
}
function tickCouriers(now) {
  for (const [nid, name] of S.activeNodes) {
    const br = branches[nid]; if (!br) continue;
    const c = br.courier ||= { f: newFigure({ robe: 0x3d4a5a, outer: 0x8a2b20, hat: true, scale: 1.2 }, 0xe8dcc0), phase: 'idle', t: 0 };
    if (c.phase === 'idle' && now > c.t) {
      c.f.g.visible = true; c.f.g.position.copy(MASTER_HOME()).add(tmpV.set(2, 0, -1));
      c.phase = 'go'; leap(c.f, frontOf(br.b, 9), { onLand: () => { c.phase = 'stay'; c.t = now + 1e9; c.landAt = performance.now(); } });
    }
  }
  for (const br of Object.values(branches)) {
    const c = br.courier; if (!c) continue;
    if (c.phase === 'stay' && performance.now() - c.landAt > 6000) { c.phase = 'back'; leap(c.f, MASTER_HOME().add(tmpV.set(2, 0, -1)), { onLand: () => { c.phase = 'idle'; c.f.g.visible = false; c.t = performance.now() + 8000; } }); }
  }
}

// ════════════════════════════════════════════════════════════════
//  ป้ายลอย + ทำเนียบสำนัก
// ════════════════════════════════════════════════════════════════
function metricOf(id) {
  const ov = S.ov || {}, inf = ov.infra || {}, b = buildings[id];
  if (b.drill) return '🔥 ซ้อมดับไฟ';
  if (b.status === 'down') return b.why ? '🔥 ' + b.why.slice(0, 22) : '🔥 มีปัญหา';
  switch (id) {
    case 'hero': return `🏮 AI ${S.ai} ห้อง · CPU ${num(S.cpu)}%`;
    case 'studio': return ov.videos?.activeCount ? `● เรนเดอร์ ${ov.videos.activeCount}` : `ใหม่ ${ov.videos?.unseenCount ?? 0} คลิป`;
    case 'bank': { const p = pm2Of('onepercentbot'); return p ? (p.status === 'online' ? `ออนไลน์ ${fmtUp(p.uptimeSec || 0)}` : p.status) : ''; }
    case 'power': return `⚡ ${Math.round(S.watts).toLocaleString()} W`;
    case 'observ': { const p = pm2Of('ai-gateway'); return p ? `${num(p.cpu)}% · ${fmtB(p.mem || 0)}` : ''; }
    case 'radio': { const s = svc(/wireguard|emqx/i); return s.length ? `${s.filter((x) => x.up).length}/${s.length} ✓ · ${fmtRate(S.netRate ? S.netRate.rx + S.netRate.tx : null)}` : ''; }
    case 'home': { const s = svc(/homeassistant|home assistant|zigbee/i); return s.length ? `HA ${s.filter((x) => x.up).length}/${s.length} ✓` : ''; }
    case 'storage': { const d = ov.host?.disks || []; return d.length ? `สูงสุด ${num(Math.max(...d.map((x) => x.usedPct || 0)))}%` : ''; }
    case 'school': case 'castle': { const p = pm2Of(b.pm2); return p ? (p.status === 'online' ? 'ออนไลน์' : p.status) : ''; }
    case 'docker': { const d = inf.docker || {}; return `📦 ${d.running ?? 0}/${d.total ?? 0}`; }
    case 'lighthouse': { const k = inf.kuma || {}; return `${k.up ?? 0}/${k.total ?? 0} ✓`; }
    default: if (b.nodeId) { const n = branches[b.nodeId]?.node || {}; return !n.online ? 'ออฟไลน์' : n.currentJob ? `🏇 ${n.currentJob.progress != null ? num(n.currentJob.progress) + '%' : n.currentJob.name}` : `CPU ${num(n.cpuPct)}%`; }
  }
  return '';
}
const ORDER = ['hero', 'studio', 'power', 'bank', 'home', 'observ', 'radio', 'storage', 'docker', 'school', 'castle', 'lighthouse'];
const orderIds = () => [...ORDER, ...Object.keys(buildings).filter((k) => k.startsWith('node:'))].filter((k) => buildings[k]);
function updateDir(rebuild) {
  const ids = orderIds();
  const rank = (b) => b.status === 'down' || b.drill ? 0 : b.status === 'warn' ? 1 : 2;
  const sorted = [...ids].sort((a, b) => rank(buildings[a]) - rank(buildings[b]) || ids.indexOf(a) - ids.indexOf(b));
  $('dirList').innerHTML = sorted.map((id) => { const b = buildings[id], k = ids.indexOf(id) + 1; return `<div class="it${S.selected === id ? ' sel' : ''}" data-id="${esc(id)}" title="กด ${k <= 10 ? k % 10 : ''}"><span class="zh">${esc(b.zh)}</span><span class="dot ${b.drill ? 'down' : b.status}"></span><span class="nm">${esc(b.title)}</span><span class="mt">${esc(metricOf(id))}</span></div>`; }).join('');
  for (const b of Object.values(buildings)) b.metricEl.textContent = metricOf(b.id);
}
$('dirList').addEventListener('click', (e) => { const it = e.target.closest('.it'); if (it) selectBuilding(it.dataset.id, false, true); });
const pv = new THREE.Vector3();
function updateLabels() {
  const W = innerWidth, H = innerHeight;
  for (const b of Object.values(buildings)) {
    pv.copy(b.wp).project(camera);
    const vis = pv.z < 1 && pv.x > -1.2 && pv.x < 1.2 && pv.y > -1.2 && pv.y < 1.2;
    b.label.style.display = vis ? '' : 'none';
    if (vis) {
      const d = camera.position.distanceTo(b.wp);
      b.label.classList.toggle('hov', S.hovered === b.id);
      b.label.classList.toggle('near', d < 72);
      b.label.style.transform = `translate(${((pv.x + 1) / 2 * W).toFixed(0)}px,${((1 - pv.y) / 2 * H).toFixed(0)}px) translate(-50%,-100%) scale(${clamp(140 / d, 0.65, 1.1).toFixed(2)})`;
      b.label.style.zIndex = String(1000 - Math.round(d));
    }
  }
  if (bubble.style.display !== 'none') {
    if (performance.now() > bubbleUntil) bubble.style.display = 'none';
    pv.copy(master.g.position); pv.y += 4.6; pv.project(camera);
    bubble.style.transform = `translate(${((pv.x + 1) / 2 * W).toFixed(0)}px,${((1 - pv.y) / 2 * H).toFixed(0)}px) translate(-50%,-100%)`;
  }
}

// ════════════════════════════════════════════════════════════════
//  การ์ดม้วนคัมภีร์ (คลิกสำนัก)
// ════════════════════════════════════════════════════════════════
const row = (a, b) => `<div class="row"><span>${a}</span><span>${b}</span></div>`;
const meterRow = (label, pct, extra = '') => { const c = pct > 90 ? 'var(--bad)' : pct > 75 ? 'var(--warn)' : 'var(--ok)'; return `<div style="display:flex;align-items:center;gap:8px;font-size:12px;padding:4px 0"><span style="width:64px">${label}</span><span class="meter"><i style="width:${clamp(pct, 0, 100)}%;background:${c}"></i></span><span style="width:90px;text-align:right">${num(pct)}% ${extra}</span></div>`; };
function spark(vals, { color = '#b3261e', max = null, w = 300, h = 46 } = {}) {
  if (!vals || vals.length < 2) return '<div class="sub">กำลังเก็บข้อมูล… (เปิดหน้านี้ค้างไว้สักครู่)</div>';
  const mx = max ?? (Math.max(...vals) * 1.12 || 1);
  const p = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - 2 - v / mx * (h - 6)).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none"><polygon points="0,${h} ${p} ${w},${h}" fill="${color}" opacity=".15"/><polyline points="${p}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
const pm2Rows = (p) => p ? row('สถานะ PM2', p.status === 'online' ? '🟢 ออนไลน์' : '🔴 ' + p.status) + row('ออนไลน์มาแล้ว', fmtUp(p.uptimeSec || 0)) + row('CPU · RAM', `${num(p.cpu)}% · ${fmtB(p.mem || 0)}`) + row('รีสตาร์ท', `${p.restarts ?? 0} ครั้ง`) : row('PM2', 'ไม่พบข้อมูล');
function cardBody(id) {
  const ov = S.ov || {}, inf = ov.infra || {}, b = buildings[id];
  let h = '';
  switch (id) {
    case 'hero': {
      h += row('🏮 ห้องแชท AI ที่กำลังคิด', `${S.ai} ห้อง`) + row('ข้อความยังไม่อ่าน', `${ov.ai?.unreadCount ?? 0}`) + row('ห้องทั้งหมด', num(ov.ai?.totalSessions));
      for (const r of (ov.ai?.running || []).slice(0, 3)) h += `<div class="sub">▶ ${esc(r.title || r.id)}</div>`;
      h += `<div class="sub">CPU (แดง) · RAM (ทอง) ล่าสุด</div>` + spark(S.series.map((s) => s.cpu), { max: 100 }) + spark(S.series.map((s) => s.ram), { max: 100, color: '#b88a2e' });
      h += pm2Rows(pm2Of('lab-dashboard'));
      h += `<div class="note">หอเทียนจีคือตึกแชท AI และป้อมบัญชาการวาฮิด · เมื่อมีหลายห้องแชททำงานพร้อมกัน ทั้งจอมยุทธและชาวบ้านจะเดินเข้าออกคึกคัก มีองครักษ์ป้อมวาฮิดเฝ้าหน้าบันไดและลานหิน</div>`;
      break;
    }
    case 'studio': {
      const v = ov.videos || {};
      h += row('กำลังเรนเดอร์', `${v.activeCount || 0} งาน`) + row('คลิปใหม่รอดู', `${v.unseenCount || 0}`);
      for (const j of (v.activeJobs || []).slice(0, 3)) h += `<div class="sub">● ${esc(j.topic || j.title || j.id)}</div>`;
      for (const r of (v.unseen?.length ? v.unseen : v.recent || []).slice(0, 4)) h += `<div class="sub">🎞️ ${esc(r.title)}</div>`;
      h += `<div class="note">ม่านเวทีแสดงชื่อคลิปล่าสุด · กลองสองข้างเวทีตีเมื่อกำลังเรนเดอร์</div>`;
      break;
    }
    case 'power': {
      const en = inf.energy || {}, d = S.live || {};
      h += row('⚡ โหลดตอนนี้', `${Math.round(S.watts).toLocaleString()} W`) + row('แรงดัน · กระแส', `${num(d.meter?.voltage)} V · ${num(d.meter?.current, 2)} A`);
      if (en.today) h += row('วันนี้', `${num(en.today.energy_kwh, 2)} kWh · ฿${num(en.today.cost_thb, 2)}`);
      if (en.this_month) h += row('เดือนนี้', `${num(en.this_month.energy_kwh, 1)} kWh · ฿${num(en.this_month.cost_thb, 2)}`);
      const pts = (S.hist?.points || []).map((p) => p.load).filter((x) => x != null);
      h += `<div class="sub">การใช้ไฟ 24 ชม.</div>` + spark(pts, { color: '#c98a12' });
      h += `<div class="note">กังหันน้ำหมุนเร็วตามวัตต์จริง · เตาหลอมและประกายไฟสว่างตามโหลด</div>`;
      break;
    }
    case 'bank': h += pm2Rows(pm2Of('onepercentbot')) + `<div class="note">ป้ายไฟวิ่งเป็นสถานะจริงจาก PM2 · เหรียญทองแดงบนหลังคาเป็นของตกแต่ง ไม่ใช่ราคาจริง</div>`; break;
    case 'observ': h += pm2Rows(pm2Of('ai-gateway')) + `<div class="note">ทรงกลมดาราหมุนเร็วตาม CPU ของ AI Gateway</div>`; break;
    case 'school': case 'castle': h += pm2Rows(pm2Of(b.pm2)); break;
    case 'radio': {
      for (const s of svc(/wireguard|emqx|mqtt/i)) h += row(esc(s.name), s.up ? '🟢 ตอบ' : '🔴 ไม่ตอบ');
      h += row('เครือข่าย ↓ / ↑', S.netRate ? `${fmtRate(S.netRate.rx)} / ${fmtRate(S.netRate.tx)}` : 'กำลังวัด…');
      h += `<div class="note">จำนวนนกพิราบที่บินวนเพิ่มตามปริมาณข้อมูลเข้าออกจริง</div>`;
      break;
    }
    case 'home': {
      const p = pm2Of('iot-dashboard'); h += row('IoT Dashboard', p ? (p.status === 'online' ? '🟢 ออนไลน์' : '🔴 ' + p.status) : '—');
      for (const s of svc(/homeassistant|home assistant|zigbee/i)) h += row(esc(s.name), s.up ? '🟢 ตอบ' : '🔴 ไม่ตอบ');
      break;
    }
    case 'storage': for (const d of (ov.host?.disks || [])) h += meterRow(esc(d.mount), d.usedPct || 0, `· ${fmtB(d.avail || 0)} ว่าง`); h += `<div class="note">แท่งทองหน้ายุ้งฉางแต่ละหลัง = % ดิสก์ที่ใช้ไปจริง</div>`; break;
    case 'docker': {
      const d = inf.docker || {}; h += row('ทำงาน / ทั้งหมด', `${d.running ?? 0} / ${d.total ?? 0}`);
      for (const c of (d.items || [])) h += `<div class="row"><span>${c.state === 'running' ? '📦' : '⬛'} ${esc(c.name)}</span><span>${esc(c.status || c.state)} ${/^lab-/.test(c.name) ? `<button data-restart="${esc(c.name)}" style="all:unset;cursor:pointer;margin-left:6px" title="รีสตาร์ท">↻</button>` : ''}</span></div>`;
      h += `<div class="note">หีบสินค้าบนท่า 1 ใบ = 1 container (สีเทาเอียง = หยุดอยู่) · ปุ่ม ↻ ใช้ได้เฉพาะ lab-* และถามยืนยันก่อนเสมอ</div>`;
      break;
    }
    case 'lighthouse': { const k = inf.kuma || {}; h += row('ปกติ / ทั้งหมด', `${k.up ?? 0} / ${k.total ?? 0}`) + row('ล่ม', `${k.down ?? 0}`) + `<div class="note">ปกติไฟบนหอจะสงบ ถ้ามี monitor ล่มจะจุดควันไฟสัญญาณ (烽火) พวยพุ่ง</div>`; break; }
    default: if (b.nodeId) {
      const n = branches[b.nodeId]?.node || {};
      h += row('สถานะ', n.online ? '🟢 ออนไลน์' : '🔴 ออฟไลน์') + row('ระบบ', `${esc(n.os || '')} · ${n.cpuThreads || '?'} threads`);
      h += meterRow('CPU', n.cpuPct || 0) + meterRow('RAM', n.memPct || 0, n.memTotal ? `· ${fmtB(n.memTotal)}` : '');
      if (n.gpuModel) h += row('GPU', `${esc(n.gpuModel)} · ${n.gpuUtilPct ?? '?'}% · ${n.gpuTempC ?? '?'}°C`);
      if (n.currentJob) h += row('🏇 งานที่ทำอยู่', `${esc(n.currentJob.name)} ${n.currentJob.progress != null ? num(n.currentJob.progress) + '%' : ''}`) + (n.currentJob.message ? `<div class="sub">${esc(n.currentJob.message)}</div>` : '');
      h += `<div class="note">ควันจากปล่องมากน้อยตาม CPU · ศิษย์สวมงอบจะเหาะไปกลับระหว่างหอเทียนจีกับสาขาตลอดที่มีงาน job.run</div>`;
    }
  }
  const busy = SERVICE_BUSY[id];
  if (busy != null) {
    const bl = busy >= 0.65 ? '🔥 พลุกพล่าน (โหลดงานสูง)' : busy >= 0.25 ? '👥 ปานกลาง (มีคนเข้าออก)' : '🍃 เบาบาง (เงียบสงบ)';
    h = row('ความคึกคักหน้าสำนัก', bl) + h;
  }
  if (b.status !== 'ok' && b.why) h = `<div class="row" style="color:var(--bad)"><span>⚠️ ปัญหา</span><span>${esc(b.why)}</span></div>` + h;
  return h;
}
function selectBuilding(id, refresh = false, flyMode = false) {
  const b = buildings[id]; if (!b) return;
  const alreadySelected = !refresh && S.selected === id;
  const keepScroll = refresh && S.selected === id ? $('card').scrollTop : 0;
  S.selected = id;
  for (const x of Object.values(buildings)) x.label.classList.toggle('hl', x.id === id);
  const st = b.drill ? '🔥 ซ้อมดับไฟ' : b.status === 'down' ? '🔴 มีปัญหา' : b.status === 'warn' ? '🟡 ควรดู' : '🟢 สงบดี';
  const link = (u, l, ext, alt) => u ? `<a class="${alt ? 'alt' : ''}" href="${esc(u)}" ${ext ? 'target="_blank" rel="noopener"' : ''}>${esc(l)}</a>` : '';
  const acts = `<div class="card-acts">` +
    `<button data-act="zoom" title="ซูมเข้าไปดูใกล้อาคารนี้">🔍 ซูมใกล้</button>` +
    `<button data-act="orbit" class="${controls.autoRotate ? 'on' : ''}" title="หมุนกล้องชมรอบอาคาร">🔄 รอบอาคาร</button>` +
    `<button data-act="refresh" title="ดึงข้อมูลสดจากเซิร์ฟเวอร์ทันที">↻ ดึงข้อมูล</button>` +
    `<span class="ts" id="cardTs">${S.lastFetchText ? 'อัปเดต ' + esc(S.lastFetchText) : ''}</span>` +
    `</div>`;
  $('card').innerHTML = `<div class="hd"><div class="zh">${esc(b.zh)}</div><div class="tt">${b.icon || ''} ${esc(b.title)}<div class="st">${st}</div></div><button class="x" title="ปิด (Esc)">✕</button></div>${acts}${cardBody(id)}<div class="links">${link(b.link, b.linkLabel, b.ext)}${link(b.link2, b.link2Label, b.ext2, true)}</div>`;
  $('card').classList.add('show');
  if (keepScroll) $('card').scrollTop = keepScroll;
  if (flyMode) flyTo(id, { mode: (flyMode === 'close' || alreadySelected) ? 'close' : 'smart' });
  if (!refresh) updateDir();
}
$('card').addEventListener('click', async (e) => {
  if (e.target.closest('.x')) { closeCard(); return; }
  const act = e.target.closest('[data-act]');
  if (act && S.selected) {
    const k = act.dataset.act;
    if (k === 'zoom') {
      stopAuto(); flyTo(S.selected, { mode: 'close', dur: 0.72 });
    } else if (k === 'orbit') {
      const on = !controls.autoRotate;
      controls.autoRotate = on; $('t-rot').classList.toggle('on', on);
      act.classList.toggle('on', on);
      if (on && S.selected) flyTo(S.selected, { mode: 'smart', dur: 0.75 });
      boostInput(1200);
    } else if (k === 'refresh') {
      act.classList.add('busy'); act.textContent = '⏳ กำลังดึง…';
      await Promise.all([refreshOverview(true), refreshLive(true)]);
      const ts = $('cardTs'); if (ts) ts.textContent = `✓ อัปเดต ${S.lastFetchText || ''}`;
    }
    return;
  }
  const rb = e.target.closest('[data-restart]'); if (!rb) return;
  const name = rb.dataset.restart;
  if (!confirm(`รีสตาร์ท container "${name}" ใช่ไหม?`)) return;
  try { const r = await fetch(`/api/containers/${encodeURIComponent(name)}/restart`, { method: 'POST', credentials: 'same-origin' }); const j = await r.json().catch(() => ({})); toast(j.ok ? `✅ รีสตาร์ท <b>${esc(name)}</b> แล้ว` : `❌ รีสตาร์ท ${esc(name)} ไม่สำเร็จ: ${esc(j.error || r.status)}`, j.ok ? 'ok' : 'bad'); }
  catch (err) { toast(`❌ ${esc(err.message)}`, 'bad'); }
});
$('card').addEventListener('mouseenter', () => S.cardHover = true); $('card').addEventListener('mouseleave', () => S.cardHover = false);
function closeCard() { $('card').classList.remove('show'); S.selected = null; for (const x of Object.values(buildings)) x.label.classList.remove('hl'); updateDir(); }

// ════════════════════════════════════════════════════════════════
//  ไทม์ไลน์ 12 ยาม (พับเก็บได้ + คลิก/ลากเลื่อนเวลาได้ทันที)
// ════════════════════════════════════════════════════════════════
const SCHEDULE = [
  { m: 3 * 60 + 30, i: '💾', t: '03:30 สำรองข้อมูล (homelab-backup)' },
  { m: 7 * 60 + 30, i: '📰', t: '07:30 คลิปข่าวเช้า' },
  { m: 14 * 60 + 40, i: '🎙️', t: '14:40 รอบคลิป (โควตา TTS รีเซ็ต 15:00)' },
];
let tlCollapsed = PARAMS.get('tl') === '0' ? true : PARAMS.get('tl') === '1' ? false : localStorage.getItem('wuxia.tlCollapsed') === '1';
function setTimelineCollapsed(on, save = true) {
  tlCollapsed = !!on;
  $('timeline').classList.toggle('collapsed', tlCollapsed);
  document.body.classList.toggle('tl-collapsed', tlCollapsed);
  if (save) localStorage.setItem('wuxia.tlCollapsed', tlCollapsed ? '1' : '0');
}
$('tl-toggle').addEventListener('click', (e) => { e.stopPropagation(); setTimelineCollapsed(true); });
$('tl-mini').addEventListener('click', () => setTimelineCollapsed(false));
$('tl-reset').addEventListener('click', (e) => { e.stopPropagation(); timeOverride = null; $('tsv').textContent = 'เวลาจริง'; uiClock(); applyTime(); boostInput(600); });
setTimelineCollapsed(tlCollapsed, false);

function buildTimeline() {
  const now = bkkNow(), st = sunTimes(now), today = dayKey(now);
  const stops = []; for (let m = 0; m <= 1440; m += 60) stops.push(`#${mixKey(sunElevation(now, m).el, 'top').getHexString()} ${(m / 1440 * 100).toFixed(1)}%`);
  $('trackSky').style.background = `linear-gradient(90deg, ${stops.join(',')})`;
  const sunTxt = `🌅 ขึ้น ${fmtMin(st.rise)} · 🌇 ตก ${fmtMin(st.set)}`;
  $('sunline').textContent = sunTxt;
  if ($('tlMiniSun')) $('tlMiniSun').textContent = sunTxt;
  const pts = (S.hist?.points || []).map((p) => { const b = bkkOf(new Date(p.t * 1000)); return dayKey(b) === today && p.load != null ? [b.getHours() * 60 + b.getMinutes(), p.load] : null; }).filter(Boolean);
  if (pts.length > 1) {
    const mx = Math.max(...pts.map((p) => p[1])) * 1.1 || 1, y = (w) => (36 - w / mx * 30).toFixed(1), line = pts.map(([m, w]) => `${m},${y(w)}`).join(' ');
    $('trackPow').innerHTML = `<polygon points="${pts[0][0]},40 ${line} ${pts[pts.length - 1][0]},40" fill="rgba(255,255,255,.18)"/><polyline points="${line}" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>`;
  }
  const tr = $('track'); tr.querySelectorAll('.mk,.sh').forEach((e) => e.remove());
  for (let i = 0; i < 12; i++) { const m = ((i * 2 - 1) + 24) % 24 * 60; const e = document.createElement('div'); e.className = 'sh'; e.style.left = (m / 1440 * 100) + '%'; e.textContent = SHI[i]; tr.appendChild(e); }
  const marks = [...SCHEDULE];
  if (st.rise) marks.push({ m: st.rise, i: '🌅', t: 'พระอาทิตย์ขึ้น ' + fmtMin(st.rise) });
  if (st.set) marks.push({ m: st.set, i: '🌇', t: 'พระอาทิตย์ตก ' + fmtMin(st.set) });
  if (S.hist?.peak?.t) { const b = bkkOf(new Date(S.hist.peak.t * 1000)); if (dayKey(b) === today) marks.push({ m: b.getHours() * 60 + b.getMinutes(), i: '🔺', t: `ใช้ไฟสูงสุด ${Math.round(S.hist.peak.watts)} W` }); }
  for (const j of (S.ov?.agents?.recentJobs || []).slice(0, 12)) {
    const b = bkkOf(new Date(j.updatedAt)); if (dayKey(b) !== today) continue;
    const m = b.getHours() * 60 + b.getMinutes(); marks.push({ m, i: j.status === 'completed' ? '🏇' : j.status === 'failed' ? '⚠️' : '⏳', t: `${fmtMin(m)} ${j.name} @ ${j.nodeName}` });
  }
  for (const m of marks) { const e = document.createElement('div'); e.className = 'mk'; e.style.left = (m.m / 1440 * 100) + '%'; e.textContent = m.i; e.dataset.t = m.t; tr.appendChild(e); }
  if (!tr.querySelector('.now')) { const n = document.createElement('div'); n.className = 'now'; tr.appendChild(n); }
}
{
  let scrubbing = false;
  const scrubAt = (clientX) => {
    const r = $('track').getBoundingClientRect();
    timeOverride = Math.round(clamp((clientX - r.left) / r.width, 0, 1) * 1439);
    $('tsr').value = timeOverride; $('tsv').textContent = fmtMin(timeOverride);
    uiClock(); applyTime(); boostInput(800);
  };
  $('track').addEventListener('pointerdown', (e) => { if (e.button !== 0) return; scrubbing = true; $('track').setPointerCapture?.(e.pointerId); scrubAt(e.clientX); });
  $('track').addEventListener('pointermove', (e) => { if (scrubbing) scrubAt(e.clientX); });
  $('track').addEventListener('pointerup', () => { scrubbing = false; });
  $('track').addEventListener('pointercancel', () => { scrubbing = false; });
}

// ════════════════════════════════════════════════════════════════
//  กล้อง: มั่นคง ยืดหยุ่น ควบคุมได้ 100% (กันจมดิน/หลุดแมป + ซูมจุดเมาส์ + โหมดลาก)
// ════════════════════════════════════════════════════════════════
let fly = null, tour = null, activeInputUntil = 0, holdZoom = 0, idleSince = performance.now();
function boostInput(ms = 1200) { activeInputUntil = Math.max(activeInputUntil, performance.now() + ms); idleSince = performance.now(); }
function flushControls() {
  const prev = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = prev;
}
function clampCamera() {
  const t = controls.target, c = camera.position;
  t.x = clamp(t.x, -165, 165);
  t.z = clamp(t.z, -165, 165);
  const minTY = Math.max(groundH(t.x, t.z), WATER_Y) + 0.3;
  t.y = clamp(t.y, minTY, 38);
  const minCY = Math.max(groundH(c.x, c.z), WATER_Y) + 1.4;
  if (c.y < minCY) c.y = minCY;
  const off = tmpV.copy(c).sub(t), dist = off.length();
  if (dist < controls.minDistance) {
    if (dist < 1e-3) off.set(0.6, 0.5, 0.6).normalize(); else off.multiplyScalar(1 / dist);
    c.copy(t).addScaledVector(off, controls.minDistance);
    if (c.y < minCY) c.y = minCY;
  } else if (dist > controls.maxDistance) {
    c.copy(t).addScaledVector(off, controls.maxDistance / dist);
  }
}
function startFly(p1, t1, dur = 0.85) {
  flushControls();
  const safeT = t1.clone();
  safeT.x = clamp(safeT.x, -165, 165); safeT.z = clamp(safeT.z, -165, 165);
  safeT.y = clamp(safeT.y, Math.max(groundH(safeT.x, safeT.z), WATER_Y) + 0.3, 38);
  const safeP = p1.clone();
  const minPY = Math.max(groundH(safeP.x, safeP.z), WATER_Y) + 2.2;
  if (safeP.y < minPY) safeP.y = minPY;
  fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: safeP, t1: safeT, k: 0, dur };
  boostInput(Math.round(dur * 1000) + 500);
}
function flatDir() {
  const d = camera.position.clone().sub(controls.target).setY(0);
  if (d.lengthSq() < 1e-4) d.set(HOME_CAM.x - HOME_TGT.x, 0, HOME_CAM.z - HOME_TGT.z);
  return d.normalize();
}
function flyTo(id, opts = {}) {
  const b = buildings[id]; if (!b) return;
  const dur = typeof opts === 'number' ? opts : (opts.dur ?? 0.85);
  const mode = typeof opts === 'object' ? (opts.mode || 'smart') : 'smart';
  const tgt = new THREE.Vector3(b.g.position.x, b.g.position.y + Math.min((b.anchor?.y || 10) * 0.42, 6.2), b.g.position.z);
  const ideal = id === 'hero' ? 48 : 30;
  const close = id === 'hero' ? 27 : 16;
  const curD = camera.position.distanceTo(controls.target);
  const dist = mode === 'close' ? close : (curD < ideal ? clamp(curD, close, ideal) : ideal);
  const elev = mode === 'close' ? 0.42 : 0.54;
  const dir = flatDir();
  const want = tgt.clone().addScaledVector(dir, dist).setY(tgt.y + dist * elev);
  startFly(want, tgt, dur);
}
function flyHome() { startFly(HOME_CAM.clone(), HOME_TGT.clone(), 0.9); }
function zoomBy(factor) {
  stopAuto();
  const off = camera.position.clone().sub(controls.target);
  const nd = clamp(off.length() * factor, controls.minDistance, controls.maxDistance);
  off.setLength(nd);
  const want = controls.target.clone().add(off);
  startFly(want, controls.target.clone(), 0.28);
}
function setTour(on) {
  tour = on ? { i: -1, next: 0 } : null; $('t-tour').classList.toggle('on', !!on);
  if (!on && !document.body.classList.contains('kiosk')) closeCard();
}
function tickTour(now) {
  if (!tour || now < tour.next) return;
  const ids = orderIds(); tour.i = (tour.i + 1) % ids.length;
  selectBuilding(ids[tour.i], false, false); flyTo(ids[tour.i], { mode: 'smart', dur: 1.8 });
  controls.autoRotate = true; tour.next = now + 8000;
}
const stopAuto = () => {
  if (tour && !document.body.classList.contains('kiosk')) { setTour(false); controls.autoRotate = $('t-rot').classList.contains('on'); }
  if (fly) { fly = null; flushControls(); }
};
renderer.domElement.addEventListener('pointerdown', () => { stopAuto(); boostInput(1500); });
renderer.domElement.addEventListener('wheel', () => { stopAuto(); boostInput(1200); }, { passive: true });
controls.addEventListener('change', () => { if (!fly) boostInput(400); });

// ── โหมดลาก (หมุนมุม ↔ เลื่อนแผนที่) + กด Space ค้างเพื่อเลื่อน ────
let panMode = localStorage.getItem('wuxia.panMode') === '1', spaceHeld = false;
function syncMouseButtons() {
  const panLeft = panMode || spaceHeld;
  controls.mouseButtons = panLeft
    ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
    : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  document.body.classList.toggle('pan-mode', panLeft);
  if ($('c-mode')) {
    $('c-mode').textContent = panMode ? '✋ เลื่อน' : '🔄 หมุน';
    $('c-mode').classList.toggle('on', panMode);
  }
}
syncMouseButtons();

// ── วงแหวนไฮไลต์อาคารบนพื้น (ชี้เมาส์ + กำลังเลือก) ────────────
const hoverRing = new THREE.Mesh(
  new THREE.RingGeometry(0.92, 1.0, 40),
  new THREE.MeshBasicMaterial({ color: 0xe2bd6a, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false })
);
hoverRing.rotation.x = -Math.PI / 2; hoverRing.visible = false; hoverRing.renderOrder = 4; scene.add(hoverRing);
const selectRing = new THREE.Mesh(
  new THREE.RingGeometry(0.9, 1.04, 48),
  new THREE.MeshBasicMaterial({ color: 0xd93829, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false })
);
selectRing.rotation.x = -Math.PI / 2; selectRing.visible = false; selectRing.renderOrder = 5; scene.add(selectRing);
function ringRadiusOf(id) { return id === 'hero' ? 15.5 : (id === 'docker' || id === 'power' || id === 'home' || id === 'studio') ? 9.5 : 7.5; }
function updateRings(t) {
  if (S.selected && buildings[S.selected]) {
    const b = buildings[S.selected], r = ringRadiusOf(b.id) * (1 + Math.sin(t * 3.2) * 0.03);
    selectRing.visible = true; selectRing.scale.setScalar(r);
    selectRing.position.set(b.g.position.x, b.g.position.y + 0.28, b.g.position.z);
  } else selectRing.visible = false;
  if (S.hovered && S.hovered !== S.selected && buildings[S.hovered]) {
    const b = buildings[S.hovered];
    hoverRing.visible = true; hoverRing.scale.setScalar(ringRadiusOf(b.id));
    hoverRing.position.set(b.g.position.x, b.g.position.y + 0.25, b.g.position.z);
  } else hoverRing.visible = false;
}

// คลิกเลือกสำนักในฉาก (เฉพาะคลิกซ้ายที่ไม่ใช่การลาก — คลิกขวาไม่ปิดการ์ด!)
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -CITY_Y);
let downAt = null, downBtn = -1;
renderer.domElement.addEventListener('pointerdown', (e) => {
  downAt = [e.clientX, e.clientY]; downBtn = e.button;
  if (e.button === 2 || (e.button === 0 && (panMode || spaceHeld))) document.body.classList.add('panning');
});
addEventListener('pointerup', () => document.body.classList.remove('panning'));
renderer.domElement.addEventListener('pointerup', (e) => {
  const okClick = downAt && downBtn === 0 && e.button === 0 && !spaceHeld && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) <= 6;
  downAt = null; downBtn = -1;
  if (!okClick) return;
  mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(hitMeshes, false)[0];
  if (hit) selectBuilding(hit.object.userData.bid, false, 'smart'); else closeCard();
});
// ดับเบิลคลิกที่อาคารหรือพื้นถนน/หลังคา → บินโฟกัสและซูมเข้าไปดูใกล้ๆ ทันที
renderer.domElement.addEventListener('dblclick', (e) => {
  if (e.button !== 0) return;
  stopAuto();
  mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(hitMeshes, false)[0];
  if (hit) { selectBuilding(hit.object.userData.bid, false, 'close'); return; }
  const pt = new THREE.Vector3();
  if (ray.ray.intersectPlane(groundPlane, pt)) {
    pt.x = clamp(pt.x, -155, 155); pt.z = clamp(pt.z, -155, 155);
    pt.y = Math.max(groundH(pt.x, pt.z), WATER_Y) + 0.6;
    const curD = camera.position.distanceTo(controls.target);
    const nextD = clamp(curD * 0.52, 12, 42);
    const dir = flatDir();
    const want = pt.clone().addScaledVector(dir, nextD).setY(pt.y + nextD * 0.48);
    startFly(want, pt, 0.72);
  }
});
let hoverT = 0;
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.buttons) { boostInput(900); return; }
  const now = performance.now(); if (now - hoverT < 90) return; hoverT = now;
  mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(hitMeshes, false)[0];
  S.hovered = hit ? hit.object.userData.bid : null;
  renderer.domElement.style.cursor = S.hovered ? 'pointer' : '';
});

// ── แผงควบคุมกล้อง (#camPad) + คีย์บอร์ดลูกศรนุ่มนวล ────────────
const tg = (id, fn) => $(id).addEventListener('click', fn);
tg('c-mode', () => { panMode = !panMode; localStorage.setItem('wuxia.panMode', panMode ? '1' : '0'); syncMouseButtons(); toast(panMode ? '✋ <b>โหมดลากเลื่อนแผนที่</b> — คลิกซ้ายลากเพื่อเลื่อน · คลิกขวาเพื่อหมุนมุม' : '🔄 <b>โหมดลากหมุนมุม</b> — คลิกซ้ายลากเพื่อหมุน · คลิกขวาหรือ Space เพื่อเลื่อน', 'ok'); });
{
  const bindHoldZoom = (id, dir, stepFactor) => {
    const el = $(id); let tmr = null, held = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      held = false; stopAuto(); boostInput(1200);
      tmr = setTimeout(() => { held = true; holdZoom = dir; }, 170);
    });
    const end = () => {
      if (tmr) { clearTimeout(tmr); tmr = null; }
      if (!held && holdZoom === 0) zoomBy(stepFactor);
      holdZoom = 0; held = false;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointerleave', () => { if (tmr) { clearTimeout(tmr); tmr = null; } holdZoom = 0; held = false; });
    el.addEventListener('pointercancel', () => { if (tmr) { clearTimeout(tmr); tmr = null; } holdZoom = 0; held = false; });
  };
  bindHoldZoom('c-zin', -1, 0.76);
  bindHoldZoom('c-zout', 1, 1.32);
}
tg('c-compass', () => {
  stopAuto();
  const off = camera.position.clone().sub(controls.target);
  const horiz = Math.max(4, Math.hypot(off.x, off.z));
  const want = new THREE.Vector3(controls.target.x, camera.position.y, controls.target.z + horiz);
  startFly(want, controls.target.clone(), 0.65);
});
tg('c-top', () => {
  stopAuto();
  const d = clamp(camera.position.distanceTo(controls.target), 85, 165);
  const t = controls.target.clone();
  startFly(new THREE.Vector3(t.x, t.y + d, t.z + d * 0.14), t, 0.75);
});
tg('c-street', () => {
  stopAuto();
  const t = controls.target.clone();
  t.y = Math.max(groundH(t.x, t.z), WATER_Y) + 1.5;
  const dir = flatDir();
  const want = t.clone().addScaledVector(dir, 17).setY(t.y + 6.8);
  startFly(want, t, 0.75);
});
tg('c-home', () => { stopAuto(); flyHome(); closeCard(); });

const navKeys = new Set();
const navKeyActive = () => navKeys.size > 0;
function applyKeyCam(dt) {
  if (!navKeys.size && holdZoom === 0) return;
  stopAuto(); boostInput(800);
  const off = camera.position.clone().sub(controls.target);
  const dist = off.length();
  // เลื่อนกล้องด้วยปุ่มลูกศร (ความเร็วแปรผันตามระยะซูม เพื่อความแม่นยำทุกระดับ)
  if (!navKeys.has('Shift')) {
    const fwd = tmpV.set(-off.x, 0, -off.z); if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const spd = clamp(dist * 0.85, 12, 130) * dt;
    let mx = 0, mz = 0;
    if (navKeys.has('ArrowUp')) { mx += fwd.x; mz += fwd.z; }
    if (navKeys.has('ArrowDown')) { mx -= fwd.x; mz -= fwd.z; }
    if (navKeys.has('ArrowRight')) { mx += right.x; mz += right.z; }
    if (navKeys.has('ArrowLeft')) { mx -= right.x; mz -= right.z; }
    const ml = Math.hypot(mx, mz);
    if (ml > 0) {
      mx = mx / ml * spd; mz = mz / ml * spd;
      camera.position.x += mx; camera.position.z += mz;
      controls.target.x += mx; controls.target.z += mz;
    }
  } else {
    // Shift + ลูกศรซ้าย/ขวา = หมุนรอบจุดโฟกัสอย่างนุ่มนวล
    const rot = (navKeys.has('ArrowRight') ? 1 : 0) - (navKeys.has('ArrowLeft') ? 1 : 0);
    if (rot) {
      const ang = rot * 1.4 * dt, ca = Math.cos(ang), sa = Math.sin(ang);
      const nx = off.x * ca - off.z * sa, nz = off.x * sa + off.z * ca;
      camera.position.x = controls.target.x + nx; camera.position.z = controls.target.z + nz;
    }
  }
  const zDir = holdZoom || ((navKeys.has('-') || navKeys.has('_')) ? 1 : (navKeys.has('+') || navKeys.has('=')) ? -1 : 0);
  if (zDir) {
    const cur = camera.position.clone().sub(controls.target);
    const nd = clamp(cur.length() * Math.pow(1.9, zDir * dt), controls.minDistance, controls.maxDistance);
    cur.setLength(nd); camera.position.copy(controls.target).add(cur);
  }
  clampCamera();
}

// ── แถบเครื่องมือ / คีย์ลัด ─────────────────────────────────────
tg('t-dir', () => { $('dir').classList.toggle('hide'); $('t-dir').classList.toggle('on', !$('dir').classList.contains('hide')); });
tg('t-tour', () => setTour(!tour));
tg('t-home', () => { stopAuto(); flyHome(); closeCard(); });
tg('t-rot', () => { const on = !$('t-rot').classList.contains('on'); $('t-rot').classList.toggle('on', on); controls.autoRotate = on; if (S.selected) selectBuilding(S.selected, true); });
tg('t-time', () => { const on = !$('timeslider').classList.contains('show'); $('timeslider').classList.toggle('show', on); $('t-time').classList.toggle('on', on); if (on) { const n = bkkNow(); $('tsr').value = timeOverride ?? n.getHours() * 60 + n.getMinutes(); $('tsv').textContent = timeOverride != null ? fmtMin(timeOverride) : 'เวลาจริง'; } });
$('tsr').addEventListener('input', () => { timeOverride = Number($('tsr').value); $('tsv').textContent = fmtMin(timeOverride); uiClock(); applyTime(); boostInput(600); });
tg('tsx', () => { timeOverride = null; $('tsv').textContent = 'เวลาจริง'; uiClock(); applyTime(); boostInput(600); });
let festManual = PARAMS.get('fest') === '1';
function setFest(on) {
  festManual = !!on; FEST.value = festManual ? 1 : 0;
  $('t-fest').classList.toggle('on', festManual);
  skyLanternU.uCount.value = festManual ? 0.95 : (S.ai ? clamp(0.3 + S.ai * 0.25, 0, 1) : 0.08);
  if (festManual) toast('🏮 <b>เปิดงานเทศกาลโคมไฟ!</b> สายโคมข้ามถนน รถเข็นทุกสาย และฝูงชนออกมาคึกคักทั้งเมือง', 'ok');
}
tg('t-fest', () => setFest(!festManual));
if (festManual) setFest(true);
let lblMode = 0; // 0 = อัจฉริยะ (ชี้/ซูม/แจ้งเตือน), 1 = แสดงทั้งหมด, 2 = ซ่อน
tg('t-lbl', () => {
  lblMode = (lblMode + 1) % 3;
  document.body.classList.toggle('smartlabels', lblMode === 0);
  document.body.classList.toggle('nolabels', lblMode === 2);
  $('t-lbl').classList.toggle('on', lblMode !== 2);
});
tg('t-drill', () => {
  const ids = orderIds().filter((i) => i !== 'hero'), b = buildings[ids[Math.floor(Math.random() * ids.length)]];
  b.drill = true; setStatus(b.id, b.status, b.why); masterGo(b, `ซ้อมดับไฟที่${b.zh}ขอรับ!`); toast(`🔥 ซ้อมเหตุไฟไหม้ที่ <b>${esc(b.title)}</b> (จำลอง ไม่แตะระบบจริง)`, 'bad'); updateDir(); updateHealth();
  setTimeout(() => { b.drill = false; setStatus(b.id, b.status, b.why); updateDir(); toast(`✅ ซ้อมเสร็จ ${esc(b.title)} ดับไฟแล้ว`, 'ok'); }, 20000);
});
function setKiosk(on) {
  document.body.classList.toggle('kiosk', on); $('t-kiosk').classList.toggle('on', on);
  if (on) { document.documentElement.requestFullscreen?.().catch(() => {}); setTour(true); } else { if (document.fullscreenElement) document.exitFullscreen?.(); setTour(false); }
}
tg('t-kiosk', () => setKiosk(!document.body.classList.contains('kiosk')));
tg('t-q', () => { localStorage.setItem('wuxia.q', String((Q + 1) % 3)); const u = new URL(location.href); u.searchParams.delete('q'); location.href = u.toString(); });
tg('t-help', () => $('help').classList.toggle('show'));
tg('t-city', () => location.href = '/city.html');
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input,textarea')) return;
  if (e.code === 'Space') { e.preventDefault(); if (!spaceHeld) { spaceHeld = true; syncMouseButtons(); } return; }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '=', '-', '_', 'Shift'].includes(e.key)) {
    if (e.key.startsWith('Arrow')) e.preventDefault();
    navKeys.add(e.key); boostInput(1000); return;
  }
  const k = e.key.toLowerCase();
  if (k === 'escape') { closeCard(); $('help').classList.remove('show'); if (document.body.classList.contains('kiosk')) setKiosk(false); }
  else if (k === 'b') setTimelineCollapsed(!tlCollapsed);
  else if (k === 'm') $('c-mode').click();
  else if (k === 't') setTour(!tour); else if (k === 'f') setKiosk(!document.body.classList.contains('kiosk'));
  else if (k === 'h') $('t-home').click(); else if (k === 'r') $('t-rot').click(); else if (k === 'd') $('t-dir').click(); else if (k === 'l') $('t-lbl').click();
  else if (k === 'g') $('t-fest').click();
  else if (k === 'q') $('t-q').click(); else if (k === '?' || k === '/') $('t-help').click();
  else if (/^[0-9]$/.test(k)) { const ids = orderIds(), i = k === '0' ? 9 : Number(k) - 1; if (ids[i]) { stopAuto(); selectBuilding(ids[i], false, 'smart'); } }
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space') { spaceHeld = false; syncMouseButtons(); }
  navKeys.delete(e.key);
});
addEventListener('blur', () => { spaceHeld = false; navKeys.clear(); holdZoom = 0; syncMouseButtons(); document.body.classList.remove('panning'); });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// ════════════════════════════════════════════════════════════════
//  ลูปหลัก: ลื่นเต็ม 60 fps ขณะลาก/ซูม + ประหยัด CPU ตอนนิ่ง + พักภาพอัตโนมัติ
// ════════════════════════════════════════════════════════════════
let last = 0, frames = 0, fpsT = performance.now(), fps = 0, lowWin = 0, labelT = 0, slowT = 0, shadowT = 0;
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(ev, () => { idleSince = performance.now(); }, { passive: true });
const clock = new THREE.Clock();
function frame(now) {
  requestAnimationFrame(frame);
  const idle = !tour && !document.body.classList.contains('kiosk') && now - idleSince > 180000;
  const interacting = !!fly || now < activeInputUntil || navKeyActive() || holdZoom !== 0;
  const target = interacting ? 60 : (idle ? 12 : QP.fps);
  if (now - last < 1000 / target - 2) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  TIME.value = clock.getElapsedTime();
  WIND.value = lerp(WIND.value, 0.35 + clamp(S.cpu / 100, 0, 1) * 1.6, 0.02);
  rainU.uRain.value = lerp(rainU.uRain.value, smooth(84, 95, S.ram), 0.02);
  if (S.ram > 92 && Math.random() < 0.004) S.flash = 1;
  if (now - slowT > 1000 / 6) { slowT = now; applyTime(); }
  // หอเทียนจี: ไข่มุก AI
  const hu = hero.userData, sp = 0.4 + S.ai * 0.9;
  hu.rings.forEach((r, i) => { r.rotation.y += dt * sp * (1 + i * 0.4); r.rotation.x += dt * sp * 0.3 * (i - 1); });
  hu.orb.scale.setScalar(1 + Math.sin(TIME.value * (1.5 + S.ai)) * 0.06 * (1 + S.ai));
  // กังหันน้ำตามวัตต์จริง + เตาหลอม
  const wk = clamp(S.watts / 1500, 0.08, 2.2);
  wheel.userData.spin.rotation.z -= dt * 0.6 * wk;
  forgeM.emissiveIntensity = 0.6 + wk * 0.9 + Math.sin(TIME.value * 9) * 0.1;
  power.userData.sparks.userData.u.uRate.value = clamp(wk * 0.5, 0.1, 1); power.userData.smoke.userData.u.uRate.value = clamp(0.3 + wk * 0.35, 0.2, 1);
  // หอดูดาว: หมุนตาม CPU ของ ai-gateway
  const gw = pm2Of('ai-gateway'); const ok = observ.userData; ok.rings.forEach((r, i) => { r.rotation.z += dt * (0.25 + (gw?.cpu || 0) / 40) * (i % 2 ? -1 : 1); }); ok.arm.rotation.y += dt * 0.15;
  // โรงงิ้ว: ม่านเลื่อน กลองเต้นตอนเรนเดอร์
  const su = studio.userData; su.tex.offset.x = (su.tex.offset.x + dt * 0.035) % 1;
  su.drums.forEach((d, i) => d.scale.setScalar(su.rendering ? 1 + Math.max(0, Math.sin(TIME.value * 6 + i * 3)) * 0.12 : 1));
  bank.userData.tex.offset.x = (bank.userData.tex.offset.x + dt * 0.05) % 1; bank.userData.coin.rotation.y += dt * 0.8;
  harbor.userData.boom.rotation.y = Math.sin(TIME.value * 0.25) * 0.9;
  for (const b of boats) { b.ph += dt * b.sp; const x = LAKE.x + Math.cos(b.ph) * b.r, z = LAKE.z + Math.sin(b.ph) * b.r; b.g.position.set(x, WATER_Y + 0.1 + Math.sin(TIME.value * 1.3 + b.r) * 0.08, z); b.g.rotation.y = -b.ph; b.g.rotation.z = Math.sin(TIME.value + b.r) * 0.04; }
  for (const b of canalBoats) { b.x += b.dir * b.sp * dt; if (b.x > 54) { b.x = 54; b.dir = -1; } if (b.x < -54) { b.x = -54; b.dir = 1; } b.g.position.set(b.x, WATER_Y + 0.08 + Math.sin(TIME.value * 1.6 + b.x * 0.2) * 0.04, b.z); b.g.rotation.y = b.dir > 0 ? 0 : Math.PI; }
  updateLivingCity(dt, TIME.value);
  const mm = shiIdx(S.mins || 0); school.userData.bell.rotation.z = (bkkNow().getMinutes() < 1 ? Math.sin(TIME.value * 4) * 0.3 : 0);
  for (const s of storage.userData.silos) { s.cur = lerp(s.cur, s.target, 0.05); s.bar.scale.y = Math.max(0.01, s.cur / 100 * 4.2); s.bar.material.color.setHex(s.cur > 95 ? 0xc0281f : s.cur > 85 ? 0xc98a12 : 0xd8a845); s.bar.material.emissive.copy(s.bar.material.color); }
  // จอมยุทธ
  updateFigure(master, dt);
  for (const br of Object.values(branches)) if (br.courier) updateFigure(br.courier.f, dt);
  if (!master.leap) master.body.position.y = Math.sin(TIME.value * 1.6) * 0.04;
  if (masterBackAt && now > masterBackAt && !Object.values(buildings).some((b) => b.status === 'down' || b.drill)) { masterBackAt = 0; leap(master, MASTER_HOME(), { h: 18, onLand: () => master.g.rotation.y = 0 }); }
  tickCouriers(now);
  for (let i = RINGS.length - 1; i >= 0; i--) { const r = RINGS[i]; r.t += dt; r.m.scale.setScalar(1 + r.t * 9); r.m.material.opacity = Math.max(0, 0.9 - r.t * 1.6); if (r.t > 0.6) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); RINGS.splice(i, 1); } }
  // กล้อง: แยกการบินออกจากการคำนวณแรงเฉื่อยของ OrbitControls เพื่อความนิ่งสนิท
  if (fly) {
    fly.k = Math.min(1, fly.k + dt / fly.dur);
    const e = 1 - Math.pow(1 - fly.k, 3);
    camera.position.lerpVectors(fly.p0, fly.p1, e);
    controls.target.lerpVectors(fly.t0, fly.t1, e);
    camera.lookAt(controls.target);
    if (fly.k >= 1) { fly = null; flushControls(); }
  } else {
    applyKeyCam(dt);
    controls.update(dt);
    clampCamera();
  }
  tickTour(now);
  updateRings(TIME.value);
  if ($('c-needle')) {
    const az = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
    $('c-needle').style.transform = `rotate(${(az * 180 / Math.PI).toFixed(0)}deg)`;
  }
  clouds.rotation.y += dt * 0.004;
  for (const [i, m] of MISTS.entries()) { m.material.map.offset.x = (TIME.value * 0.004 * (i + 1)) % 1; m.material.map.offset.y = (TIME.value * 0.0025) % 1; }
  if (QP.shadows && now - shadowT > 3000) { shadowT = now; renderer.shadowMap.needsUpdate = true; }
  renderer.render(scene, camera);
  if (now - labelT > (interacting ? 45 : 90)) { labelT = now; updateLabels(); }
  // วัด FPS และลดความละเอียดเองถ้าเครื่องไม่ไหว
  frames++;
  if (now - fpsT > 4000) {
    fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now;
    if (!idle && fps < QP.fps * 0.7 && dprNow > 0.75) { if (++lowWin >= 2) { lowWin = 0; dprNow = Math.max(0.75, dprNow - 0.25); renderer.setPixelRatio(dprNow); for (const u of PIXEL_U) u.value = dprNow; } } else lowWin = 0;
    $('perf').innerHTML = `${idle ? '💤 พักภาพ · ' : ''}${fps.toFixed(0)} fps · <span style="font-family:var(--brush);font-size:14px;color:var(--seal)">${QN[Q]}</span> · ${dprNow.toFixed(2)}x`;
  }
  const n = bkkNow(); const tm = timeOverride ?? n.getHours() * 60 + n.getMinutes(); const nowEl = document.querySelector('#track .now'); if (nowEl) nowEl.style.left = (tm / 1440 * 100) + '%';
}

// ── เริ่ม ────────────────────────────────────────────────────────
computeServiceBusy();
drawStudioScreen(); drawBankTicker(); updateDir(true); applyTime(); buildTimeline(); uiClock();
if (QP.shadows) renderer.shadowMap.needsUpdate = true;
requestAnimationFrame(frame);
refreshOverview(); refreshLive(); refreshHistory();
setInterval(refreshOverview, 10000); setInterval(refreshLive, 5000); setInterval(refreshHistory, 300000); setInterval(uiClock, 5000);
setTimeout(() => { if ($('loading')) { $('loading').style.opacity = 0; setTimeout(() => $('loading')?.remove(), 1600); } }, 6000);
if (PARAMS.get('kiosk') === '1') setKiosk(true);
