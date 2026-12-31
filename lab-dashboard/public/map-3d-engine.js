/* Personal Map OS — Integrated 3D City, City Builder & Turn-by-Turn Navigation Engine
 * Combines MapLibre GL + Three.js Real Architectural City (2,584 Rueso buildings with pitched roofs,
 * textured facades, night lights, trees, Blender GLB Hero Landmarks & 3D SUV) + Turn-by-Turn Thai Nav.
 */
window.initPersonalMap3D = function initPersonalMap3D(ctx) {
  const {
    map2d,
    getTileKey,
    getHazards,
    getPlaces,
    isPrivacyHidden,
    getLayerOn,
    isFollow,
    setFollow,
    isAddMode,
    onAddClick,
    onNavigateTo,
    toast
  } = ctx;

  const HOME = { lng: 101.516157, lat: 6.386208 };
  const GPS_HOME = { lng: 101.5161127, lat: 6.38614 };
  const WORK = { lng: 101.517558, lat: 6.393277 };
  const STATION = { lng: 101.515155, lat: 6.394175 };

  const LANDMARKS = [
    { id: 'home', label: '🏠 บ้านของมึง (ตึกบ้านนก 3 ชั้น + หลังคาแดง + โรงรถ)', lng: 101.516157, lat: 6.386208, zoom: 19.6, pitch: 68, bearing: 58 },
    { id: 'mosque', label: '🕌 มัสยิดยุมอียะห์ (3D Dome)', lng: 101.517933, lat: 6.395828, zoom: 18.1, pitch: 64, bearing: -25 },
    { id: 'station', label: '🚂 สถานีรถไฟรือเสาะ (3D)', lng: 101.515111, lat: 6.394152, zoom: 17.9, pitch: 62, bearing: 35 },
    { id: 'market', label: '🛒 ตลาดสดรือเสาะ (3D)', lng: 101.51784, lat: 6.392403, zoom: 18.0, pitch: 64, bearing: -40 },
    { id: 'hospital', label: '🏥 รพ.รือเสาะ (3D)', lng: 101.509404, lat: 6.377004, zoom: 17.9, pitch: 62, bearing: 15 },
    { id: 'town', label: '🏙️ ภาพรวมเมืองรือเสาะ', lng: 101.5168, lat: 6.3920, zoom: 16.2, pitch: 60, bearing: 12 },
    { id: 'yala', label: '🌆 ตัวเมืองยะลา (เฟส 4 ภาคใต้)', lng: 101.2810, lat: 6.5415, zoom: 16.6, pitch: 62, bearing: 15 },
    { id: 'narathiwat', label: '🌆 ตัวเมืองนราธิวาส (เฟส 4 ภาคใต้)', lng: 101.8240, lat: 6.4255, zoom: 16.6, pitch: 62, bearing: -20 },
    { id: 'pattani', label: '🌆 ตัวเมืองปัตตานี (เฟส 4 ภาคใต้)', lng: 101.2505, lat: 6.8685, zoom: 16.6, pitch: 62, bearing: 10 },
    { id: 'kolok', label: '🌆 สุไหงโก-ลก (เฟส 4 ภาคใต้)', lng: 101.9665, lat: 6.0295, zoom: 16.6, pitch: 62, bearing: 20 },
    { id: 'hatyai', label: '🌆 ตัวเมืองหาดใหญ่ (เฟส 4 ภาคใต้)', lng: 100.4745, lat: 7.0085, zoom: 16.6, pitch: 64, bearing: 10 }
  ];

  const WALL_SWATCHES = ['', '#f4efe6', '#efe5d8', '#e6edf2', '#f2e8df', '#fef3c7', '#dbeafe', '#d1fae5', '#cbd5e1'];
  const ROOF_SWATCHES = ['', '#b84a32', '#3c5a7a', '#0e8a62', '#7c4b37', '#2563eb', '#f59e0b', '#dc2626', '#334155'];
  const OVERRIDE_KEY = 'rueso_3d_building_overrides_v2';

  let overrides = {};
  try {
    overrides = JSON.parse(localStorage.getItem(OVERRIDE_KEY) || localStorage.getItem('rueso_3d_building_overrides_v1') || '{}') || {};
  } catch (_) {}

  let active = false;
  let m3d = null;
  let styleReady = false;
  let currentMode = 'sat'; // 'dark' | 'street' | 'sat'
  let realCityOn = true;   // True = Three.js Real Architecture + GLBs; False = MapLibre Flat Blocks
  let roadsOn = true;      // True = Crisp true-width vector road corridors below 3D city
  let terrainOn = false;   // Default flat ground so 3D town streets/buildings align razor-sharp; toggleable anytime
  let radiusOn = false;
  let orbiting = false;
  let orbitRaf = null;
  let demoActive = false;
  let demoRaf = null;
  let placeBuildingMode = false;
  let carMarker = null;
  let lastLive = { lng: GPS_HOME.lng, lat: GPS_HOME.lat, speed: 0, bearing: 0 };

  let city3d = null;
  let cityModulePromise = null;
  let buildingsGeo = null;
  let roadsGeo = null;
  let regionalRoadsGeo = { type: 'FeatureCollection', features: [] };
  let poisData = null;
  let dataLoading = false;
  let selectedFeature = null;
  let selectedWallColor = '';
  let selectedRoofColor = '';
  let routeLines = []; // [{ coords: [[lng,lat],...], color }]
  let vaultModelsList = [];

  // ── Turn-by-Turn Navigation State ─────────────────────────────────────────
  let navState = null; // { destLng, destLat, destLabel, coords, steps, stepIdx, totalDistM, totalDurS, hazards, spokenSteps, voiceOn, lastRerouteAt }
  let navVoiceOn = true;
  let wakeLockSentinel = null;

  const $ = (id) => document.getElementById(id);

  function haversineM(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calcBearing(a, b) {
    const rad = Math.PI / 180;
    const y = Math.sin((b[0] - a[0]) * rad) * Math.cos(b[1] * rad);
    const x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad) -
              Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[0] - a[0]) * rad);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function formatDistTh(m) {
    if (m >= 1000) return `${(m / 1000).toFixed(1)} กม.`;
    if (m >= 100) return `${Math.round(m / 10) * 10} ม.`;
    return `${Math.max(5, Math.round(m / 5) * 5)} ม.`;
  }

  function maneuverToThai(step) {
    const m = step.maneuver || {};
    const type = m.type || 'continue';
    const mod = m.modifier || '';
    const road = step.name && step.name.trim() ? `เข้าสู่ ${step.name.trim()}` : '';
    if (type === 'arrive') return { icon: '🏁', text: `ถึงปลายทาง${mod === 'left' ? 'ด้านซ้าย' : mod === 'right' ? 'ด้านขวา' : ''}` };
    if (type === 'depart') return { icon: '🚗', text: `ออกเดินทาง${road ? ' ' + road : ''}` };
    if (type === 'roundabout' || type === 'rotary') {
      const ex = m.exit ? `ออกทางออกที่ ${m.exit}` : 'วนตามวงเวียน';
      return { icon: '🔄', text: `เข้าวงเวียน ${ex}${road ? ' ' + road : ''}` };
    }
    if (mod === 'uturn') return { icon: '↺', text: `กลับรถ${road ? ' ' + road : ''}` };
    if (mod === 'sharp left') return { icon: '↰', text: `เลี้ยวซ้ายหักศอก${road ? ' ' + road : ''}` };
    if (mod === 'left') return { icon: '↰', text: `เลี้ยวซ้าย${road ? ' ' + road : ''}` };
    if (mod === 'slight left') return { icon: '↖️', text: `เบี่ยงซ้าย${road ? ' ' + road : ''}` };
    if (mod === 'sharp right') return { icon: '↱', text: `เลี้ยวขวาหักศอก${road ? ' ' + road : ''}` };
    if (mod === 'right') return { icon: '↱', text: `เลี้ยวขวา${road ? ' ' + road : ''}` };
    if (mod === 'slight right') return { icon: '↗️', text: `เบี่ยงขวา${road ? ' ' + road : ''}` };
    return { icon: '⬆️', text: `ขับตรงไป${road ? 'ตาม ' + step.name.trim() : ''}` };
  }

  function speakThai(text) {
    if (!navVoiceOn || !text || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'th-TH';
      u.rate = 1.06;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
      }
    } catch (_) {}
  }

  function releaseWakeLock() {
    try { if (wakeLockSentinel) { wakeLockSentinel.release(); wakeLockSentinel = null; } } catch (_) {}
  }

  function makeCircleGeoJSON(centerLng, centerLat, radiusM, steps = 72) {
    const pts = [];
    const cosLat = Math.cos(centerLat * Math.PI / 180);
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const dLat = (radiusM / 110540) * Math.sin(a);
      const dLng = (radiusM / (111320 * cosLat)) * Math.cos(a);
      pts.push([centerLng + dLng, centerLat + dLat]);
    }
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: {} }]
    };
  }

  function buildStyleObject(mode) {
    const vSat = mode === 'sat' ? 'visible' : 'none';
    const vDay = mode === 'street' ? 'visible' : 'none';
    const vDark = mode === 'dark' ? 'visible' : 'none';
    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {
        esri: {
          type: 'raster',
          tiles: ['https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'],
          tileSize: 256,
          maxzoom: 20,
          attribution: 'Satellite 2026 · Overture · Rueso & South 3D'
        },
        labels: {
          type: 'raster',
          tiles: ['https://mt1.google.com/vt/lyrs=h&x={x}&y={y}&z={z}'],
          tileSize: 256,
          maxzoom: 19
        },
        osm: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 18
        },
        dark: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 16
        },
        roads: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 17
        }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': mode === 'street' ? '#e2e8f0' : '#070b12' } },
        { id: 'esri-sat', type: 'raster', source: 'esri', layout: { visibility: vSat } },
        { id: 'esri-labels', type: 'raster', source: 'labels', layout: { visibility: vSat }, paint: { 'raster-opacity': 0.80 } },
        { id: 'osm-day', type: 'raster', source: 'osm', layout: { visibility: vDay } },
        { id: 'esri-dark', type: 'raster', source: 'dark', layout: { visibility: vDark }, paint: { 'raster-brightness-max': 0.82, 'raster-contrast': 0.15 } },
        { id: 'esri-roads', type: 'raster', source: 'roads', layout: { visibility: vDark }, paint: { 'raster-opacity': 0.78 } }
      ]
    };
  }

  function makeRectRing(centerLng, centerLat, wM, dM, rotDeg) {
    const cosLat = Math.cos(centerLat * Math.PI / 180);
    const rad = (rotDeg || 0) * Math.PI / 180;
    const ux = Math.cos(rad), uy = Math.sin(rad);
    const vx = -uy, vy = ux;
    const hl = (wM || 12) * 0.5, hw = (dM || 9) * 0.5;
    return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw], [-hl, -hw]].map(([u, v]) => [
      +(centerLng + (u * ux + v * vx) / (111320 * cosLat)).toFixed(6),
      +(centerLat + (u * uy + v * vy) / 110540).toFixed(6)
    ]);
  }

  function applyOverrides(geo) {
    if (!geo) return geo;
    // Remove previously injected custom buildings before re-injecting from overrides
    geo.features = geo.features.filter((f) => !f.properties._isCustom);
    const existingIds = new Set();
    for (const f of geo.features) {
      const p = f.properties;
      existingIds.add(p.id);
      if (p._origH === undefined) p._origH = p.h;
      if (p._origN === undefined) p._origN = p.n || '';
      if (p._origT === undefined) p._origT = p.t || 'house';
      const ov = overrides[p.id];
      if (ov) {
        if (ov.h !== undefined) p.h = Number(ov.h);
        if (ov.n !== undefined) p.n = ov.n;
        if (ov.type) p.t = ov.type;
        if (ov.wallColor || ov.c) p.customColor = ov.wallColor || ov.c;
        else delete p.customColor;
      } else {
        p.h = p._origH;
        p.n = p._origN;
        p.t = p._origT;
        delete p.customColor;
      }
    }
    // Inject custom user-placed 3D buildings (City Builder "สร้างตึกใหม่")
    for (const [id, ov] of Object.entries(overrides)) {
      if (!ov || !ov.customGeom || existingIds.has(id)) continue;
      const g = ov.customGeom;
      const ring = makeRectRing(g.lng, g.lat, g.w || 12, g.d || 9, g.rot || 0);
      geo.features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties: {
          id,
          _isCustom: true,
          n: ov.n || 'อาคารสร้างใหม่',
          t: ov.type || 'house',
          h: Number(ov.h || 6.5),
          a: Math.round((g.w || 12) * (g.d || 9)),
          d: Math.round(haversineM(GPS_HOME.lat, GPS_HOME.lng, g.lat, g.lng)),
          c: [g.lng, g.lat],
          rc: ov.roofColor || '#b84232',
          ...(ov.wallColor ? { customColor: ov.wallColor } : {})
        }
      });
    }
    return geo;
  }

  function getBuildingColorExpr(mode) {
    const isDay = mode === 'street';
    const isSat = mode === 'sat';
    return [
      'case',
      ['has', 'customColor'], ['get', 'customColor'],
      ['==', ['get', 't'], 'home'], '#f59e0b',
      ['==', ['get', 't'], 'work'], '#38bdf8',
      ['==', ['get', 't'], 'mosque'], '#10b981',
      ['==', ['get', 't'], 'civic'], isDay ? '#6366f1' : (isSat ? '#93c5fd' : '#60a5fa'),
      ['==', ['get', 't'], 'shophouse'], isDay ? '#64748b' : (isSat ? '#e2e8f0' : '#475569'),
      ['==', ['get', 't'], 'house'], isDay ? '#94a3b8' : (isSat ? '#cbd5e1' : '#334155'),
      isDay ? '#cbd5e1' : (isSat ? '#94a3b8' : '#1e293b')
    ];
  }

  function buildHazardsGeo() {
    const layerOn = getLayerOn();
    const list = (getHazards() || []).filter((h) => h.lat && h.lng && layerOn[h.group] !== false);
    return {
      type: 'FeatureCollection',
      features: list.map((h) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [h.lng, h.lat] },
        properties: { name: h.name || h.category_th || '', group: h.group || 'checkpoint', icon: h.icon || '⚠️' }
      }))
    };
  }

  function buildPlacesGeo() {
    const layerOn = getLayerOn();
    if (!layerOn.places) return { type: 'FeatureCollection', features: [] };
    const list = (getPlaces() || []).filter((p) => p.lat && p.lng && !isPrivacyHidden(p));
    return {
      type: 'FeatureCollection',
      features: list.map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        properties: { name: `${p.icon || '📍'} ${p.name}` }
      }))
    };
  }

  function buildRoutesGeo() {
    return {
      type: 'FeatureCollection',
      features: routeLines.map((r) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: r.coords },
        properties: { color: r.color || '#00d4b8' }
      }))
    };
  }

  function ensureTerrain() {
    if (!m3d || !styleReady) return;
    if (!m3d.getSource('terrain-dem')) {
      m3d.addSource('terrain-dem', {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 14
      });
    }
    m3d.setTerrain(terrainOn ? { source: 'terrain-dem', exaggeration: 1.25 } : null);
    if (city3d) {
      city3d.setTerrainEnabled(terrainOn);
      if (terrainOn) {
        setTimeout(() => city3d && city3d.setTerrainEnabled(true), 1200);
      }
    }
  }

  function updateCountBadge() {
    const badge = $('b3d-count-badge');
    if (!badge) return;
    const st = city3d && city3d.getStats ? city3d.getStats() : null;
    const core = buildingsGeo ? buildingsGeo.features.length : 0;
    const reg = st ? st.regionalLoaded : 0;
    const hero = st ? st.heroCount : 0;
    if (reg > 0) {
      badge.textContent = `🏘️ ${(core + reg).toLocaleString()} ตึก · เฟส 4 (${st.activeTiles} โซน)`;
    } else if (st && st.totalRegionalCatalog > 0) {
      badge.textContent = `🏘️ ${core.toLocaleString()} ตึก + ${(st.totalRegionalCatalog / 1000).toFixed(0)}k ภาคใต้ · ${hero} โมเดล`;
    } else {
      badge.textContent = `🏘️ ${core.toLocaleString()} ตึก${hero ? ` · ${hero} โมเดล` : ''}`;
    }
  }

  async function ensureCityLayerAttached() {
    if (!m3d || !styleReady) return;
    if (!cityModulePromise) {
      cityModulePromise = import('/map-3d-city.js?v=20261231-10').catch((e) => {
        console.warn('[map-3d-engine] Three.js city layer failed to import:', e);
        cityModulePromise = null;
        return null;
      });
    }
    const mod = await cityModulePromise;
    if (!mod || !m3d || !styleReady) return;
    if (!city3d) {
      city3d = mod.createRuesoCity3DLayer({
        map: m3d,
        onModelsStatus: ({ carLoaded }) => {
          updateCountBadge();
          if (carLoaded && carMarker) {
            carMarker.getElement().style.opacity = realCityOn ? '0' : '1';
          }
        },
        onRegionalUpdate: () => updateCountBadge(),
        onRegionalRoadsChanged: (geo) => {
          regionalRoadsGeo = geo || { type: 'FeatureCollection', features: [] };
          if (m3d && styleReady && m3d.getSource('regional-roads')) {
            m3d.getSource('regional-roads').setData(regionalRoadsGeo);
          }
        }
      });
    }
    if (!m3d.getLayer('rueso-city-3d-layer')) {
      // Insert real 3D architectural city below POI labels so Thai place labels stay readable!
      const beforeId = m3d.getLayer('rueso-pois-label') ? 'rueso-pois-label' : undefined;
      m3d.addLayer(city3d.layer, beforeId);
    }
    city3d.setVisible(realCityOn);
    city3d.applyLighting(currentMode);
    city3d.setTerrainEnabled(terrainOn);
    if (roadsGeo && city3d.setRoadsData) city3d.setRoadsData(roadsGeo);
    if (buildingsGeo) {
      city3d.rebuildCity(buildingsGeo, poisData, overrides);
    }
    if (city3d.setRouteCoords) city3d.setRouteCoords(routeLines);
    city3d.updateCar(lastLive.lng, lastLive.lat, lastLive.bearing);
    updateFlatBoxOpacity();
  }

  function updateFlatBoxOpacity() {
    if (!m3d || !styleReady) return;
    if (m3d.getLayer('rueso-buildings-3d')) {
      const flatOp = realCityOn ? 0.005 : (currentMode === 'sat' ? 0.78 : (currentMode === 'street' ? 0.90 : 0.94));
      m3d.setPaintProperty('rueso-buildings-3d', 'fill-extrusion-opacity', flatOp);
      // Flatten invisible click-proxy layer to 0.1m when Real 3D City is active so it NEVER occludes 3D roofs/GLBs even with 3D terrain enabled!
      m3d.setPaintProperty('rueso-buildings-3d', 'fill-extrusion-height', realCityOn ? 0.1 : ['get', 'h']);
    }
    if (m3d.getLayer('rueso-building-selected')) {
      m3d.setPaintProperty('rueso-building-selected', 'fill-extrusion-opacity', realCityOn ? 0.0 : 0.96);
    }
    if (carMarker && city3d && city3d.hasCarModel()) {
      carMarker.getElement().style.opacity = realCityOn ? '0' : '1';
    }
  }

  function getRoadPaint(mode) {
    const isSat = mode === 'sat';
    const isDay = mode === 'street';
    return {
      casingColor: isDay ? '#94a3b8' : (isSat ? '#cbd5e1' : '#334155'),
      casingOp: isSat ? 0.62 : 0.88,
      surfColor: [
        'match', ['get', 'c'],
        'motorway', isDay ? '#475569' : '#1e293b',
        'trunk', isDay ? '#475569' : '#1e293b',
        'primary', isDay ? '#526072' : '#243041',
        'secondary', isDay ? '#64748b' : '#2c394b',
        'tertiary', isDay ? '#738296' : '#334155',
        isDay ? '#94a3b8' : '#3b4859'
      ],
      surfOp: isSat ? 0.56 : (isDay ? 0.78 : 0.90),
      dashColor: isSat ? '#f8fafc' : (isDay ? '#ffffff' : '#fbbf24'),
      dashOp: isSat ? 0.72 : 0.82
    };
  }

  function addRoadLayersFor(sourceId, prefix) {
    const rp = getRoadPaint(currentMode);
    const vis = roadsOn ? 'visible' : 'none';
    const beforeId = m3d.getLayer('nav-routes-glow')
      ? 'nav-routes-glow'
      : (m3d.getLayer('rueso-buildings-3d')
        ? 'rueso-buildings-3d'
        : (m3d.getLayer('rueso-city-3d-layer') ? 'rueso-city-3d-layer' : undefined));
    const roadWidthExpr = (scale) => [
      'interpolate', ['exponential', 2], ['zoom'],
      13, ['*', ['coalesce', ['get', 'w'], 5.2], 0.14 * scale],
      16, ['*', ['coalesce', ['get', 'w'], 5.2], 0.92 * scale],
      18, ['*', ['coalesce', ['get', 'w'], 5.2], 3.45 * scale],
      20, ['*', ['coalesce', ['get', 'w'], 5.2], 12.8 * scale]
    ];
    if (!m3d.getLayer(`${prefix}-casing`)) {
      m3d.addLayer({
        id: `${prefix}-casing`,
        type: 'line',
        source: sourceId,
        filter: ['!=', ['get', 'c'], 'rail'],
        layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
        paint: {
          'line-color': rp.casingColor,
          'line-width': roadWidthExpr(1.22),
          'line-opacity': rp.casingOp
        }
      }, beforeId);
    }
    if (!m3d.getLayer(`${prefix}-surface`)) {
      m3d.addLayer({
        id: `${prefix}-surface`,
        type: 'line',
        source: sourceId,
        filter: ['!=', ['get', 'c'], 'rail'],
        layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
        paint: {
          'line-color': rp.surfColor,
          'line-width': roadWidthExpr(0.96),
          'line-opacity': rp.surfOp
        }
      }, beforeId);
    }
    if (!m3d.getLayer(`${prefix}-centerline`)) {
      m3d.addLayer({
        id: `${prefix}-centerline`,
        type: 'line',
        source: sourceId,
        filter: ['in', ['get', 'c'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']]],
        minzoom: 14.5,
        layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: vis },
        paint: {
          'line-color': rp.dashColor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14.5, 0.8, 18, 1.8],
          'line-dasharray': [3, 3],
          'line-opacity': rp.dashOp
        }
      }, beforeId);
    }
    if (!m3d.getLayer(`${prefix}-rail`)) {
      m3d.addLayer({
        id: `${prefix}-rail`,
        type: 'line',
        source: sourceId,
        filter: ['==', ['get', 'c'], 'rail'],
        layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: vis },
        paint: {
          'line-color': '#cbd5e1',
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.5, 18, 4.2],
          'line-dasharray': [2, 2],
          'line-opacity': 0.85
        }
      }, beforeId);
    }
  }

  function updateRoadLayerStyles() {
    if (!m3d || !styleReady) return;
    const rp = getRoadPaint(currentMode);
    const vis = roadsOn ? 'visible' : 'none';
    for (const prefix of ['rueso-roads', 'regional-roads']) {
      for (const suf of ['casing', 'surface', 'centerline', 'rail']) {
        const lid = `${prefix}-${suf}`;
        if (m3d.getLayer(lid)) m3d.setLayoutProperty(lid, 'visibility', vis);
      }
      if (m3d.getLayer(`${prefix}-casing`)) {
        m3d.setPaintProperty(`${prefix}-casing`, 'line-color', rp.casingColor);
        m3d.setPaintProperty(`${prefix}-casing`, 'line-opacity', rp.casingOp);
      }
      if (m3d.getLayer(`${prefix}-surface`)) {
        m3d.setPaintProperty(`${prefix}-surface`, 'line-color', rp.surfColor);
        m3d.setPaintProperty(`${prefix}-surface`, 'line-opacity', rp.surfOp);
      }
      if (m3d.getLayer(`${prefix}-centerline`)) {
        m3d.setPaintProperty(`${prefix}-centerline`, 'line-color', rp.dashColor);
        m3d.setPaintProperty(`${prefix}-centerline`, 'line-opacity', rp.dashOp);
      }
    }
  }

  function addCustomLayers() {
    if (!m3d || !styleReady) return;
    ensureTerrain();

    // Crisp true-width vector road corridors rendered BELOW 3D buildings so roads & lots NEVER blur together!
    if (roadsGeo && !m3d.getSource('rueso-roads')) {
      m3d.addSource('rueso-roads', { type: 'geojson', data: roadsGeo });
      addRoadLayersFor('rueso-roads', 'rueso-roads');
    }
    if (!m3d.getSource('regional-roads')) {
      m3d.addSource('regional-roads', { type: 'geojson', data: regionalRoadsGeo });
      addRoadLayersFor('regional-roads', 'regional-roads');
    }

    if (!m3d.getSource('radius-3km')) {
      m3d.addSource('radius-3km', { type: 'geojson', data: makeCircleGeoJSON(HOME.lng, HOME.lat, 3000) });
      m3d.addLayer({
        id: 'radius-3km-line',
        type: 'line',
        source: 'radius-3km',
        layout: { visibility: radiusOn ? 'visible' : 'none' },
        paint: { 'line-color': '#00d4b8', 'line-width': 2, 'line-dasharray': [4, 3], 'line-opacity': 0.8 }
      });
    }

    if (!m3d.getSource('nav-routes')) {
      m3d.addSource('nav-routes', { type: 'geojson', data: buildRoutesGeo() });
      m3d.addLayer({
        id: 'nav-routes-glow',
        type: 'line',
        source: 'nav-routes',
        paint: { 'line-color': ['get', 'color'], 'line-width': 13, 'line-blur': 7, 'line-opacity': 0.55 }
      });
      m3d.addLayer({
        id: 'nav-routes-core',
        type: 'line',
        source: 'nav-routes',
        paint: { 'line-color': '#ecfeff', 'line-width': 4.5, 'line-opacity': 0.98 }
      });
    }

    if (buildingsGeo && !m3d.getSource('rueso-buildings')) {
      m3d.addSource('rueso-buildings', { type: 'geojson', data: applyOverrides(buildingsGeo) });
      const opacity = realCityOn ? 0.01 : (currentMode === 'sat' ? 0.78 : (currentMode === 'street' ? 0.90 : 0.94));
      m3d.addLayer({
        id: 'rueso-buildings-3d',
        type: 'fill-extrusion',
        source: 'rueso-buildings',
        paint: {
          'fill-extrusion-color': getBuildingColorExpr(currentMode),
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': opacity,
          'fill-extrusion-vertical-gradient': true
        }
      });
      m3d.addLayer({
        id: 'rueso-building-selected',
        type: 'fill-extrusion',
        source: 'rueso-buildings',
        filter: ['==', ['get', 'id'], selectedFeature ? selectedFeature.properties.id : ''],
        paint: {
          'fill-extrusion-color': '#fde047',
          'fill-extrusion-height': ['+', ['get', 'h'], 0.45],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': realCityOn ? 0.25 : 0.96
        }
      });
    }

    if (poisData && !m3d.getSource('rueso-pois')) {
      const feats = (poisData.pois || []).map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        properties: { name: p.name, cat: p.cat }
      }));
      m3d.addSource('rueso-pois', { type: 'geojson', data: { type: 'FeatureCollection', features: feats } });
      m3d.addLayer({
        id: 'rueso-pois-dot',
        type: 'circle',
        source: 'rueso-pois',
        minzoom: 13.5,
        paint: {
          'circle-radius': 3.5,
          'circle-color': ['match', ['get', 'cat'], 'mosque', '#10b981', 'hospital', '#f43f5e', 'station', '#f59e0b', '#38bdf8'],
          'circle-stroke-color': '#070b12',
          'circle-stroke-width': 1.4
        }
      });
      m3d.addLayer({
        id: 'rueso-pois-label',
        type: 'symbol',
        source: 'rueso-pois',
        minzoom: 14.3,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, 1.0],
          'text-anchor': 'top',
          'text-max-width': 10
        },
        paint: {
          'text-color': currentMode === 'street' ? '#0f172a' : '#f1f5f9',
          'text-halo-color': currentMode === 'street' ? '#ffffff' : '#070b12',
          'text-halo-width': 1.5
        }
      });
    }

    if (!m3d.getSource('map-hazards')) {
      m3d.addSource('map-hazards', { type: 'geojson', data: buildHazardsGeo() });
      m3d.addLayer({
        id: 'map-hazards-glow',
        type: 'circle',
        source: 'map-hazards',
        paint: {
          'circle-radius': 11,
          'circle-color': ['match', ['get', 'group'], 'camera', '#f43f5e', 'checkpoint', '#f5a524', '#38bdf8'],
          'circle-opacity': 0.28
        }
      });
      m3d.addLayer({
        id: 'map-hazards-dot',
        type: 'circle',
        source: 'map-hazards',
        paint: {
          'circle-radius': 5.5,
          'circle-color': ['match', ['get', 'group'], 'camera', '#f43f5e', 'checkpoint', '#f5a524', '#38bdf8'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.8
        }
      });
    }

    if (!m3d.getSource('map-places')) {
      m3d.addSource('map-places', { type: 'geojson', data: buildPlacesGeo() });
      m3d.addLayer({
        id: 'map-places-dot',
        type: 'circle',
        source: 'map-places',
        paint: {
          'circle-radius': 6.5,
          'circle-color': '#818cf8',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2
        }
      });
      m3d.addLayer({
        id: 'map-places-label',
        type: 'symbol',
        source: 'map-places',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11.5,
          'text-offset': [0, -1.2],
          'text-anchor': 'bottom'
        },
        paint: {
          'text-color': '#fde68a',
          'text-halo-color': '#070b12',
          'text-halo-width': 1.8
        }
      });
    }

    m3d.off('click', 'rueso-buildings-3d', onBuildingClick);
    m3d.on('click', 'rueso-buildings-3d', onBuildingClick);
    m3d.on('mouseenter', 'rueso-buildings-3d', () => { if (!isAddMode()) m3d.getCanvas().style.cursor = 'pointer'; });
    m3d.on('mouseleave', 'rueso-buildings-3d', () => { m3d.getCanvas().style.cursor = ''; });

    ensureCityLayerAttached();
  }

  function typeLabel(t) {
    return ({
      home: '🏠 บ้านของมึง',
      work: '💼 ที่ทำงาน',
      mosque: '🕌 มัสยิด',
      hospital: '🏥 โรงพยาบาล',
      market: '🛒 ตลาด/โรงเรือน',
      civic: '🏛️ อาคารสาธารณะ/สถาบัน',
      shophouse: '🏪 ตึกแถว/พาณิชย์',
      house: '🏡 บ้านพักอาศัย',
      small: '🏠 สิ่งปลูกสร้างขนาดเล็ก'
    })[t] || '🏢 อาคาร';
  }

  function onBuildingClick(e) {
    if (isAddMode()) return;
    if (!e.features || !e.features.length) return;
    const f = e.features[0];
    selectedFeature = f;
    if (m3d && m3d.getLayer('rueso-building-selected')) {
      m3d.setFilter('rueso-building-selected', ['==', ['get', 'id'], f.properties.id]);
    }
    if (city3d) city3d.updateSelectionHighlight(f.properties.id);
    openInspector(f);
  }

  function renderSwatches(wrapId, list, currentVal, onPick) {
    const wrap = $(wrapId);
    if (!wrap) return;
    wrap.innerHTML = '';
    list.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'b3d-swatch' + (currentVal === c ? ' active' : '');
      btn.style.background = c || 'repeating-linear-gradient(45deg,#334155,#334155 4px,#64748b 4px,#64748b 8px)';
      btn.title = c || 'สีอัตโนมัติ';
      btn.onclick = () => onPick(c);
      wrap.appendChild(btn);
    });
  }

  async function loadVaultModelsForPicker() {
    const defaults = [
      { label: '— ใช้ตึกสถาปัตยกรรม 3D อัตโนมัติ —', url: '' },
      { label: '🏠 บ้าน 2 ชั้น (Home Villa GLB)', url: '/data/models/rueso_home_villa.glb' },
      { label: '🕌 มัสยิดโดมเขียว (Mosque GLB)', url: '/data/models/rueso_mosque_jamiyah.glb' },
      { label: '🚂 สถานีรถไฟไทย (Station GLB)', url: '/data/models/rueso_railway_station.glb' },
      { label: '🏥 โรงพยาบาล (Hospital GLB)', url: '/data/models/rueso_hospital.glb' },
      { label: '🛒 ตลาดสดหลังคา 2 ชั้น (Market GLB)', url: '/data/models/rueso_fresh_market.glb' }
    ];
    vaultModelsList = defaults.slice();
    try {
      const r = await fetch('/api/3d-vault/assets?limit=30');
      if (r.ok) {
        const j = await r.json();
        const items = Array.isArray(j.assets) ? j.assets : (Array.isArray(j) ? j : []);
        for (const a of items) {
          const url = `/api/3d-vault/assets/${encodeURIComponent(a.id)}/model.glb`;
          if (!vaultModelsList.some((x) => x.label.includes(a.name))) {
            vaultModelsList.push({ label: `📦 Vault: ${a.name || a.id}`, url });
          }
        }
      }
    } catch (_) {}
    const sel = $('b3d-edit-model');
    if (sel) {
      sel.innerHTML = vaultModelsList.map((m) => `<option value="${m.url}">${m.label}</option>`).join('');
    }
  }

  function openInspector(f) {
    const p = f.properties;
    let center = [HOME.lng, HOME.lat];
    try { center = typeof p.c === 'string' ? JSON.parse(p.c) : p.c; } catch (_) {}
    const lng = center[0], lat = center[1];
    const ov = overrides[p.id] || {};
    const name = ov.n || p.n || `อาคาร #${String(p.id).replace('b_', '')}`;
    const h = Number(ov.h !== undefined ? ov.h : p.h).toFixed(1);
    const floors = Math.max(1, Math.round(Number(h) / 3.2));

    $('b3d-name').textContent = name;
    $('b3d-meta').textContent = `${typeLabel(ov.type || p.t)} · ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    $('b3d-h').textContent = h;
    $('b3d-a').textContent = String(p.a || '—');
    $('b3d-d').textContent = p.d !== undefined ? String(p.d) : '—';
    $('b3d-sv').href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
    $('b3d-nav').onclick = () => {
      closeInspector();
      startNavigation(lng, lat, name);
    };
    if ($('b3d-scan-btn')) {
      $('b3d-scan-btn').onclick = () => {
        closeInspector();
        if (onNavigateTo) onNavigateTo(lat, lng, name);
      };
    }

    $('b3d-edit-name').value = ov.n || p.n || '';
    $('b3d-edit-h').value = h;
    $('b3d-edit-h-lbl').textContent = `${h} ม. (~${floors} ชั้น)`;
    if ($('b3d-edit-type')) $('b3d-edit-type').value = ov.type || p.t || 'house';
    if ($('b3d-edit-roof')) $('b3d-edit-roof').value = ov.roof || '';
    if ($('b3d-edit-model')) $('b3d-edit-model').value = ov.modelUrl || '';

    selectedWallColor = ov.wallColor || ov.c || '';
    selectedRoofColor = ov.roofColor || '';
    const redrawSwatches = () => {
      renderSwatches('b3d-wall-swatches', WALL_SWATCHES, selectedWallColor, (c) => { selectedWallColor = c; redrawSwatches(); });
      renderSwatches('b3d-roof-swatches', ROOF_SWATCHES, selectedRoofColor, (c) => { selectedRoofColor = c; redrawSwatches(); });
    };
    redrawSwatches();
    $('b3d-inspector').classList.add('open');
  }

  function closeInspector() {
    $('b3d-inspector').classList.remove('open');
    selectedFeature = null;
    if (m3d && m3d.getLayer('rueso-building-selected')) {
      m3d.setFilter('rueso-building-selected', ['==', ['get', 'id'], '']);
    }
    if (city3d) city3d.updateSelectionHighlight('');
  }

  async function syncServerOverrides() {
    try {
      const r = await fetch('/api/map/3d-buildings');
      if (!r.ok) return;
      const j = await r.json();
      if (j && j.ok && j.buildings && typeof j.buildings === 'object') {
        overrides = { ...overrides, ...j.buildings };
        localStorage.setItem(OVERRIDE_KEY, JSON.stringify(overrides));
        if (buildingsGeo) {
          applyOverrides(buildingsGeo);
          if (m3d && m3d.getSource('rueso-buildings')) m3d.getSource('rueso-buildings').setData(buildingsGeo);
          if (city3d) city3d.rebuildCity(buildingsGeo, poisData, overrides);
        }
      }
    } catch (_) {}
  }

  async function persistBuildingOverride(id, ov) {
    overrides[id] = ov;
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify(overrides));
    try {
      await fetch('/api/map/3d-buildings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...ov })
      });
    } catch (_) {}
  }

  async function deleteBuildingOverride(id) {
    delete overrides[id];
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify(overrides));
    try {
      await fetch(`/api/map/3d-buildings/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (_) {}
  }

  async function ensureDataLoaded() {
    if (buildingsGeo || dataLoading) return;
    dataLoading = true;
    try {
      const [bRes, pRes, rRes] = await Promise.all([
        fetch('/data/rueso-3d-buildings.json?v=5'),
        fetch('/data/rueso-3d-pois.json?v=4'),
        fetch('/data/rueso-3d-roads.json?v=2').catch(() => null)
      ]);
      buildingsGeo = await bRes.json();
      poisData = await pRes.json();
      if (rRes && rRes.ok) {
        roadsGeo = await rRes.json();
      }
      updateCountBadge();
      if (m3d && styleReady) addCustomLayers();
      syncServerOverrides();
      loadVaultModelsForPicker();
    } catch (e) {
      toast('โหลดตึก 3D ไม่สำเร็จ: ' + e.message, 3500);
    } finally {
      dataLoading = false;
    }
  }

  function ensureCarMarker(lng, lat, bearing) {
    if (!m3d) return;
    if (city3d) city3d.updateCar(lng, lat, bearing);
    if (!carMarker) {
      const el = document.createElement('div');
      el.className = 'b3d-car';
      if (city3d && city3d.hasCarModel() && realCityOn) el.style.opacity = '0';
      carMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map' })
        .setLngLat([lng, lat])
        .addTo(m3d);
    } else {
      carMarker.setLngLat([lng, lat]);
    }
    if (bearing != null && Number.isFinite(bearing)) carMarker.setRotation(bearing);
  }

  function ensureMapCreated() {
    if (m3d) return;
    currentMode = getTileKey() || 'sat';
    const c = map2d.getCenter();
    const z = Math.max(15.6, Math.min(18.2, map2d.getZoom() + 1.2));
    m3d = new maplibregl.Map({
      container: 'map3d',
      style: buildStyleObject(currentMode),
      center: [c.lng, c.lat],
      zoom: z,
      pitch: 64,
      bearing: 16,
      maxPitch: 78,
      antialias: true,
      attributionControl: false
    });
    m3d.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    m3d.on('style.load', () => {
      styleReady = true;
      addCustomLayers();
    });
    m3d.on('dragstart', () => {
      stopOrbit();
      if (isFollow()) setFollow(false);
    });
    m3d.on('moveend', () => {
      if (city3d && city3d.updateRegionalTiles) city3d.updateRegionalTiles();
    });
    m3d.on('click', async (e) => {
      if (placeBuildingMode) {
        placeBuildingMode = false;
        const pb = $('b3d-place-new');
        if (pb) pb.classList.remove('active');
        m3d.getCanvas().style.cursor = '';
        const id = 'custom_' + Date.now().toString(36);
        const ov = {
          n: 'บ้าน/อาคารสร้างใหม่',
          type: 'house',
          roof: 'hip',
          h: 6.5,
          wallColor: '#f6f2ea',
          roofColor: '#b83932',
          customGeom: { lng: +e.lngLat.lng.toFixed(6), lat: +e.lngLat.lat.toFixed(6), w: 12, d: 9, rot: 0 }
        };
        await persistBuildingOverride(id, ov);
        if (buildingsGeo) {
          applyOverrides(buildingsGeo);
          if (m3d.getSource('rueso-buildings')) m3d.getSource('rueso-buildings').setData(buildingsGeo);
          if (city3d) city3d.rebuildCity(buildingsGeo, poisData, overrides);
          const created = buildingsGeo.features.find((f) => f.properties.id === id);
          if (created) {
            selectedFeature = created;
            if (city3d) city3d.updateSelectionHighlight(id);
            openInspector(created);
          }
        }
        toast('🏗️ วางตึก 3D ใหม่แล้ว! ปรับชื่อ/ความสูง/สีหลังคาได้เลย', 2800);
        return;
      }
      if (isAddMode() && onAddClick) {
        onAddClick(e.lngLat.lat, e.lngLat.lng);
      }
    });
    ensureDataLoaded();
  }

  // ── Turn-by-Turn 3D Navigation Core ───────────────────────────────────────
  function renderNavBanner() {
    const el = $('nav3d-banner');
    if (!el) return;
    if (!navState) {
      el.classList.remove('open');
      return;
    }
    const step = navState.steps[Math.min(navState.stepIdx, navState.steps.length - 1)] || {};
    const distToTurn = navState.distToNextM != null ? navState.distToNextM : (step.distance || 0);
    const remM = navState.remainingM != null ? navState.remainingM : navState.totalDistM;
    const remMin = Math.max(1, Math.round((remM / Math.max(1, navState.totalDistM)) * (navState.totalDurS / 60)));
    const eta = new Date(Date.now() + remMin * 60000);
    const etaStr = `${String(eta.getHours()).padStart(2, '0')}:${String(eta.getMinutes()).padStart(2, '0')}`;

    $('nav3d-ico').textContent = step.icon || '⬆️';
    $('nav3d-dist').textContent = step.type === 'arrive' ? 'ใกล้ถึงแล้ว' : `อีก ${formatDistTh(distToTurn)}`;
    $('nav3d-inst').textContent = step.instruction_th || `มุ่งหน้าไป ${navState.destLabel}`;
    const hzCount = (navState.hazards || []).length;
    $('nav3d-meta').textContent = `ปลายทาง: ${navState.destLabel} · เหลือ ${formatDistTh(remM)} (~${remMin} นาที · ถึง ${etaStr})${hzCount ? ` · ⚠️ ${hzCount} ด่าน/กล้อง` : ''}`;
    const vBtn = $('nav3d-voice');
    if (vBtn) vBtn.textContent = navVoiceOn ? '🔊' : '🔇';
    el.classList.add('open');
  }

  async function fetchTurnByTurnRoute(fromLng, fromLat, toLng, toLat, destLabel) {
    // 1. Try Homelab backend /api/map/navigate first (includes Thai steps + camera/checkpoint scan)
    try {
      const r = await fetch('/api/map/navigate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: { lng: fromLng, lat: fromLat }, to: { lng: toLng, lat: toLat, label: destLabel } })
      });
      if (r.ok) {
        const j = await r.json();
        if (j && j.ok && Array.isArray(j.coords) && j.coords.length >= 2) return j;
      }
    } catch (_) {}

    // 2. Graceful direct OSRM fallback (steps=true) so Turn-by-Turn ALWAYS works
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng.toFixed(6)},${fromLat.toFixed(6)};${toLng.toFixed(6)},${toLat.toFixed(6)}?overview=full&geometries=geojson&steps=true`;
    const r = await fetch(url);
    const d = await r.json();
    if (!d || !d.routes || !d.routes.length) throw new Error('ไม่พบเส้นทางถนนไปยังจุดนี้');
    const rt = d.routes[0];
    const rawSteps = (rt.legs || []).flatMap((leg) => leg.steps || []);
    const steps = rawSteps.map((s) => {
      const th = maneuverToThai(s);
      return {
        type: s.maneuver?.type || 'continue',
        modifier: s.maneuver?.modifier || '',
        location: s.maneuver?.location || rt.geometry.coordinates[0],
        distance: s.distance || 0,
        duration: s.duration || 0,
        name: s.name || '',
        icon: th.icon,
        instruction_th: th.text
      };
    });
    return {
      ok: true,
      coords: rt.geometry.coordinates,
      distance_m: rt.distance,
      duration_s: rt.duration,
      steps,
      hazards: []
    };
  }

  async function startNavigation(destLng, destLat, destLabel = 'ปลายทาง', opts = {}) {
    if (!active) setActive(true);
    ensureMapCreated();
    stopOrbit();
    stopDemoDrive();

    const startLng = opts.fromLng ?? lastLive.lng ?? HOME.lng;
    const startLat = opts.fromLat ?? lastLive.lat ?? HOME.lat;
    toast(`🧭 กำลังคำนวณเส้นทางนำทาง 3D ไป ${destLabel}…`, 2200);

    try {
      const data = await fetchTurnByTurnRoute(startLng, startLat, destLng, destLat, destLabel);
      routeLines = [{ coords: data.coords, color: '#00d4b8' }];
      syncRoutes();

      const steps = data.steps && data.steps.length ? data.steps : [{
        type: 'arrive', location: [destLng, destLat], distance: data.distance_m,
        icon: '🏁', instruction_th: `มุ่งหน้าไป ${destLabel}`
      }];
      navState = {
        destLng, destLat, destLabel,
        coords: data.coords,
        steps,
        stepIdx: steps.length > 1 ? 1 : 0,
        totalDistM: data.distance_m || 100,
        totalDurS: data.duration_s || 60,
        remainingM: data.distance_m || 100,
        distToNextM: steps[0]?.distance || data.distance_m,
        hazards: data.hazards || [],
        spokenSteps: new Set(),
        lastRerouteAt: Date.now()
      };

      renderNavBanner();
      requestWakeLock();
      setFollow(true);

      const firstBrg = data.coords.length >= 2 ? calcBearing(data.coords[0], data.coords[1]) : 0;
      ensureCarMarker(startLng, startLat, firstBrg);
      m3d.flyTo({ center: [startLng, startLat], zoom: 17.8, pitch: 66, bearing: firstBrg, duration: 950 });

      const firstStep = steps[navState.stepIdx] || steps[0];
      const hzNote = navState.hazards.length ? ` ระวังบนเส้นทางมีด่านหรือกล้อง ${navState.hazards.length} จุด` : '';
      speakThai(`เริ่มนำทางไป${destLabel} ระยะทาง ${formatDistTh(navState.totalDistM)}${hzNote} ${firstStep.instruction_th || ''}`);
    } catch (e) {
      toast('เริ่มนำทาง 3D ไม่ได้: ' + e.message, 3600);
    }
  }

  function stopNavigation(silent = false) {
    stopDemoDrive();
    navState = null;
    releaseWakeLock();
    renderNavBanner();
    if (!silent) toast('⏹️ จบการนำทาง 3D แล้ว', 1800);
  }

  function updateNavProgress(lng, lat) {
    if (!navState) return;
    // Compute remaining distance to destination & next maneuver
    const steps = navState.steps;
    let idx = navState.stepIdx;
    while (idx < steps.length - 1) {
      const loc = steps[idx].location;
      const d = haversineM(lat, lng, loc[1], loc[0]);
      if (d < 28) {
        idx++;
      } else {
        break;
      }
    }
    navState.stepIdx = idx;
    const curStep = steps[idx];
    const dNext = curStep && curStep.location ? haversineM(lat, lng, curStep.location[1], curStep.location[0]) : 0;
    navState.distToNextM = dNext;

    let rem = dNext;
    for (let k = idx + 1; k < steps.length; k++) rem += (steps[k].distance || 0);
    navState.remainingM = rem;

    // Voice guidance triggers
    const keyFar = `${idx}:far`, keyNear = `${idx}:near`;
    if (dNext <= 260 && dNext > 90 && !navState.spokenSteps.has(keyFar)) {
      navState.spokenSteps.add(keyFar);
      speakThai(`อีก ${formatDistTh(dNext)} ${curStep.instruction_th}`);
    } else if (dNext <= 75 && !navState.spokenSteps.has(keyNear)) {
      navState.spokenSteps.add(keyNear);
      speakThai(curStep.instruction_th);
    }

    // Arrival check
    const distDest = haversineM(lat, lng, navState.destLat, navState.destLng);
    if (distDest < 28 && !demoActive) {
      speakThai(`ถึง${navState.destLabel}แล้วครับ`);
      toast(`🏁 ถึงปลายทาง ${navState.destLabel} แล้ว!`, 3500);
      stopNavigation(true);
      return;
    }

    // Off-route auto-reroute (real GPS only, throttled to 15s)
    if (!demoActive && Date.now() - navState.lastRerouteAt > 15000) {
      let minRouteD = Infinity;
      for (let i = 0; i < navState.coords.length; i += 2) {
        const pt = navState.coords[i];
        const d = haversineM(lat, lng, pt[1], pt[0]);
        if (d < minRouteD) minRouteD = d;
      }
      if (minRouteD > 95) {
        navState.lastRerouteAt = Date.now();
        toast('🔄 ออกนอกเส้นทาง กำลังคำนวณเส้นใหม่…', 2000);
        startNavigation(navState.destLng, navState.destLat, navState.destLabel, { fromLng: lng, fromLat: lat });
        return;
      }
    }

    renderNavBanner();
  }

  function stopOrbit() {
    orbiting = false;
    cancelAnimationFrame(orbitRaf);
    const b = $('b3d-orbit');
    if (b) b.classList.remove('active');
  }

  function toggleOrbit() {
    if (!m3d) return;
    if (orbiting) { stopOrbit(); return; }
    stopDemoDrive();
    orbiting = true;
    $('b3d-orbit').classList.add('active');
    let last = performance.now();
    function spin(now) {
      if (!orbiting || !active) { stopOrbit(); return; }
      const dt = (now - last) / 1000;
      last = now;
      m3d.setBearing((m3d.getBearing() + dt * 11) % 360);
      orbitRaf = requestAnimationFrame(spin);
    }
    orbitRaf = requestAnimationFrame(spin);
  }

  function stopDemoDrive() {
    demoActive = false;
    cancelAnimationFrame(demoRaf);
    const b = $('b3d-demo');
    if (b) { b.classList.remove('active'); b.textContent = '🚗 ขับจำลอง'; }
    const nb = $('nav3d-sim');
    if (nb) nb.textContent = '🚗 จำลองวิ่ง';
  }

  async function toggleDemoDrive() {
    if (!m3d) return;
    if (demoActive) { stopDemoDrive(); toast('หยุดขับจำลอง 3D แล้ว', 1800); return; }
    stopOrbit();
    setFollow(false);

    // If no active route yet, build a scenic Turn-by-Turn route through Rueso landmarks!
    if (!navState && !(routeLines.length && routeLines[0].coords.length > 2)) {
      await startNavigation(STATION.lng, STATION.lat, 'สถานีรถไฟรือเสาะ (ผ่านตลาดสด & มัสยิด)', {
        fromLng: HOME.lng, fromLat: HOME.lat
      });
    }

    const coords = (navState && navState.coords) || (routeLines[0] && routeLines[0].coords);
    if (!coords || coords.length < 2) return;

    const segs = [];
    let totalM = 0;
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i], b = coords[i + 1];
      const d = Math.hypot((b[1] - a[1]) * 110540, (b[0] - a[0]) * 111320 * Math.cos(a[1] * Math.PI / 180));
      if (d < 0.2) continue;
      segs.push({ a, b, start: totalM, len: d, brg: calcBearing(a, b) });
      totalM += d;
    }
    if (!segs.length) return;

    demoActive = true;
    const btn = $('b3d-demo');
    if (btn) { btn.classList.add('active'); btn.textContent = '⏹️ หยุดขับ'; }
    const nb = $('nav3d-sim');
    if (nb) nb.textContent = '⏹️ หยุดจำลอง';

    let dist = 0;
    let lastT = performance.now();
    let smoothBrg = segs[0].brg;

    function step(now) {
      if (!demoActive || !active) { stopDemoDrive(); return; }
      const dt = Math.min(0.1, (now - lastT) / 1000);
      lastT = now;
      const speedMs = 14.5; // ~52 km/h scenic city drive
      dist += speedMs * dt;
      if (dist >= totalM) {
        stopDemoDrive();
        toast('🏁 ถึงปลายทางจำลอง 3D แล้ว', 2400);
        return;
      }
      const s = segs.find((x) => dist >= x.start && dist <= x.start + x.len) || segs[segs.length - 1];
      const t = Math.max(0, Math.min(1, (dist - s.start) / s.len));
      const lng = s.a[0] + (s.b[0] - s.a[0]) * t;
      const lat = s.a[1] + (s.b[1] - s.a[1]) * t;
      let diff = ((s.brg - smoothBrg + 540) % 360) - 180;
      smoothBrg = (smoothBrg + diff * Math.min(1, dt * 4.5) + 360) % 360;

      ensureCarMarker(lng, lat, smoothBrg);
      m3d.jumpTo({ center: [lng, lat], bearing: smoothBrg, pitch: 68, zoom: 18.0 });
      $('hud-spd').textContent = String(Math.round(speedMs * 3.6));
      if (navState) updateNavProgress(lng, lat);
      demoRaf = requestAnimationFrame(step);
    }
    demoRaf = requestAnimationFrame(step);
  }

  function setActive(on, opts = {}) {
    const next = !!on;
    if (next === active) return;
    active = next;
    document.body.classList.toggle('mode-3d', active);
    const dBtn = $('dock-3d');
    const hBtn = $('head-3d-btn');
    if (dBtn) dBtn.classList.toggle('active', active);
    if (hBtn) {
      hBtn.classList.toggle('active', active);
      hBtn.textContent = active ? '🗺️ 2D' : '🏙️ 3D';
    }

    if (active) {
      ensureMapCreated();
      syncStyle(getTileKey());
      const c = map2d.getCenter();
      const targetLng = opts.focusRueso ? HOME.lng : c.lng;
      const targetLat = opts.focusRueso ? HOME.lat : c.lat;
      const targetZoom = opts.focusRueso ? 17.4 : Math.max(15.6, Math.min(18.2, map2d.getZoom() + 1.0));
      m3d.resize();
      m3d.jumpTo({ center: [targetLng, targetLat], zoom: targetZoom, pitch: 64, bearing: 18 });
      syncPins();
      syncRoutes();
      ensureCarMarker(lastLive.lng, lastLive.lat, lastLive.bearing);
      setTimeout(() => m3d && m3d.resize(), 220);
      toast('🏘️ เมือง 3D รือเสาะพร้อมแล้ว! (2,584 ตึกสถาปัตยกรรม + โมเดล GLB จริง · แตะตึกเพื่อแต่งเมือง)', 3200);
    } else {
      stopOrbit();
      stopDemoDrive();
      closeInspector();
      if (m3d) {
        const c = m3d.getCenter();
        map2d.setView([c.lat, c.lng], Math.max(10, Math.min(18, Math.round(m3d.getZoom()))));
      }
      setTimeout(() => map2d.invalidateSize(), 80);
      toast('🗺️ กลับโหมดแผนที่ 2D แล้ว', 1800);
    }
  }

  function syncStyle(tileKey) {
    const mode = tileKey || 'sat';
    if (mode === currentMode) return;
    currentMode = mode;
    if (city3d) city3d.applyLighting(currentMode);
    if (!m3d || !styleReady) return;
    const setVis = (id, on) => { if (m3d.getLayer(id)) m3d.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
    setVis('esri-sat', currentMode === 'sat');
    setVis('esri-labels', currentMode === 'sat');
    setVis('osm-day', currentMode === 'street');
    setVis('esri-dark', currentMode === 'dark');
    setVis('esri-roads', currentMode === 'dark');
    if (m3d.getLayer('bg')) m3d.setPaintProperty('bg', 'background-color', currentMode === 'street' ? '#e2e8f0' : '#070b12');
    if (m3d.getLayer('rueso-buildings-3d')) m3d.setPaintProperty('rueso-buildings-3d', 'fill-extrusion-color', getBuildingColorExpr(currentMode));
    if (m3d.getLayer('rueso-pois-label')) {
      m3d.setPaintProperty('rueso-pois-label', 'text-color', currentMode === 'street' ? '#0f172a' : '#f1f5f9');
      m3d.setPaintProperty('rueso-pois-label', 'text-halo-color', currentMode === 'street' ? '#ffffff' : '#070b12');
    }
    updateRoadLayerStyles();
    updateFlatBoxOpacity();
  }

  function syncPins() {
    if (!m3d || !styleReady) return;
    if (m3d.getSource('map-hazards')) m3d.getSource('map-hazards').setData(buildHazardsGeo());
    if (m3d.getSource('map-places')) m3d.getSource('map-places').setData(buildPlacesGeo());
  }

  function syncRoutes() {
    if (city3d && city3d.setRouteCoords) city3d.setRouteCoords(routeLines);
    if (!m3d || !styleReady) return;
    if (m3d.getSource('nav-routes')) m3d.getSource('nav-routes').setData(buildRoutesGeo());
  }

  function syncLive(lat, lng, speedKmh, bearing, shouldFollow) {
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    lastLive = { lat, lng, speed: speedKmh || 0, bearing: bearing || 0 };
    if (!m3d || demoActive) return;
    ensureCarMarker(lng, lat, bearing);
    if (navState) updateNavProgress(lng, lat);
    if (active && shouldFollow) {
      m3d.easeTo({
        center: [lng, lat],
        bearing: (speedKmh || 0) > 4 && bearing != null ? bearing : m3d.getBearing(),
        pitch: navState ? 67 : 64,
        zoom: Math.max(m3d.getZoom(), navState ? 17.8 : 17.2),
        duration: 900
      });
    }
  }

  function flyTo(lat, lng, zoom) {
    if (!active || !m3d) return;
    stopOrbit();
    stopDemoDrive();
    m3d.flyTo({ center: [lng, lat], zoom: Math.max(16.0, zoom || 17.4), pitch: 64, duration: 900 });
  }

  function fitPoints(latLngs) {
    if (!active || !m3d || !latLngs || !latLngs.length) return;
    stopOrbit();
    stopDemoDrive();
    const bounds = latLngs.reduce((b, pt) => b.extend([pt[1], pt[0]]), new maplibregl.LngLatBounds([latLngs[0][1], latLngs[0][0]], [latLngs[0][1], latLngs[0][0]]));
    m3d.fitBounds(bounds, { padding: 60, pitch: 58, duration: 900 });
  }

  function setRoutes(list) {
    routeLines = (list || []).map((r) => ({
      color: r.color || '#00d4b8',
      coords: (r.geometry || []).map((p) => [p[1], p[0]])
    }));
    syncRoutes();
  }

  function appendRoute(geometry, color) {
    if (!geometry || !geometry.length) return;
    routeLines.push({ color: color || '#00d4b8', coords: geometry.map((p) => [p[1], p[0]]) });
    syncRoutes();
  }

  function clearRoutes() {
    routeLines = [];
    stopNavigation(true);
    syncRoutes();
  }

  function resize() {
    if (m3d && active) m3d.resize();
  }

  // Bind 3D Toolbar, Landmark Jumper, Turn-by-Turn Banner & City Builder Inspector
  const bindControls = () => {
    const cityBtn = $('b3d-city-mode');
    if (cityBtn) {
      cityBtn.onclick = () => {
        realCityOn = !realCityOn;
        cityBtn.classList.toggle('active', realCityOn);
        cityBtn.textContent = realCityOn ? '🏘️ เมืองจริง' : '📦 บล็อก';
        if (city3d) city3d.setVisible(realCityOn);
        updateFlatBoxOpacity();
        toast(realCityOn ? '🏘️ เปิดโหมดเมืองสถาปัตยกรรม 3D + โมเดล GLB จริง' : '📦 สลับเป็นโหมดบล็อกเบา (ประหยัดแบต)', 2000);
      };
    }

    const roadsBtn = $('b3d-roads-toggle');
    if (roadsBtn) {
      roadsBtn.classList.toggle('active', roadsOn);
      roadsBtn.onclick = () => {
        roadsOn = !roadsOn;
        roadsBtn.classList.toggle('active', roadsOn);
        updateRoadLayerStyles();
        toast(roadsOn ? '🛣️ เปิดแนวถนนจริง 3D ชัดเจน' : 'ปิดเส้นแนวถนน 3D (โชว์ภาพดาวเทียมล้วน)', 1800);
      };
    }

    const lmSel = $('b3d-landmarks');
    if (lmSel) {
      lmSel.innerHTML = `<option value="">📍 บินไปแลนด์มาร์ก 3D…</option>` +
        LANDMARKS.map((l) => `<option value="${l.id}">${l.label}</option>`).join('');
      lmSel.onchange = () => {
        const lm = LANDMARKS.find((x) => x.id === lmSel.value);
        lmSel.value = '';
        if (!lm || !m3d) return;
        stopOrbit(); stopDemoDrive(); setFollow(false);
        m3d.flyTo({ center: [lm.lng, lm.lat], zoom: lm.zoom, pitch: lm.pitch, bearing: lm.bearing, duration: 1100 });
        toast(`✈️ บินไป ${lm.label}`, 2000);
      };
    }

    $('b3d-terrain').classList.toggle('active', terrainOn);
    $('b3d-terrain').onclick = () => {
      terrainOn = !terrainOn;
      $('b3d-terrain').classList.toggle('active', terrainOn);
      ensureTerrain();
      toast(terrainOn ? '🏔️ เปิดภูเขา 3D แล้ว' : 'ปิดภูเขา 3D (พื้นถนนเรียบเป๊ะ)', 1800);
    };
    $('b3d-pitch').onclick = () => {
      if (!m3d) return;
      const p = m3d.getPitch();
      m3d.easeTo({ pitch: p < 45 ? 64 : (p < 72 ? 75 : 0), duration: 400 });
    };
    $('b3d-orbit').onclick = toggleOrbit;
    $('b3d-radius').onclick = () => {
      radiusOn = !radiusOn;
      $('b3d-radius').classList.toggle('active', radiusOn);
      if (m3d && m3d.getLayer('radius-3km-line')) {
        m3d.setLayoutProperty('radius-3km-line', 'visibility', radiusOn ? 'visible' : 'none');
      }
    };
    $('b3d-rueso').onclick = () => {
      if (!m3d) return;
      stopOrbit(); stopDemoDrive(); setFollow(false);
      m3d.flyTo({ center: [HOME.lng, HOME.lat], zoom: 19.6, pitch: 68, bearing: 58, duration: 950 });
    };
    const placeBtn = $('b3d-place-new');
    if (placeBtn) {
      placeBtn.onclick = () => {
        placeBuildingMode = !placeBuildingMode;
        placeBtn.classList.toggle('active', placeBuildingMode);
        if (m3d) m3d.getCanvas().style.cursor = placeBuildingMode ? 'crosshair' : '';
        toast(placeBuildingMode ? '🏗️ แตะจุดว่างบนแผนที่ 3D เพื่อสร้างบ้าน/ตึกใหม่ได้เลย!' : 'ยกเลิกโหมดสร้างตึกใหม่', 2600);
      };
    }
    $('b3d-demo').onclick = toggleDemoDrive;
    $('b3d-close').onclick = closeInspector;

    // Turn-by-Turn Banner Controls
    if ($('nav3d-voice')) {
      $('nav3d-voice').onclick = () => {
        navVoiceOn = !navVoiceOn;
        $('nav3d-voice').textContent = navVoiceOn ? '🔊' : '🔇';
        toast(navVoiceOn ? '🔊 เปิดเสียงนำทางภาษาไทย' : '🔇 ปิดเสียงนำทาง', 1600);
      };
    }
    if ($('nav3d-sim')) $('nav3d-sim').onclick = toggleDemoDrive;
    if ($('nav3d-stop')) $('nav3d-stop').onclick = () => stopNavigation(false);

    // City Builder Architect Editor Controls
    $('b3d-edit-h').addEventListener('input', (e) => {
      const hv = Number(e.target.value);
      const fl = Math.max(1, Math.round(hv / 3.2));
      $('b3d-edit-h-lbl').textContent = `${hv.toFixed(1)} ม. (~${fl} ชั้น)`;
    });

    $('b3d-save').onclick = async () => {
      if (!selectedFeature) return;
      const id = selectedFeature.properties.id;
      const n = $('b3d-edit-name').value.trim();
      const h = parseFloat($('b3d-edit-h').value);
      const type = $('b3d-edit-type') ? $('b3d-edit-type').value : selectedFeature.properties.t;
      const roof = $('b3d-edit-roof') ? $('b3d-edit-roof').value : '';
      const modelUrl = $('b3d-edit-model') ? $('b3d-edit-model').value : '';
      const existingOv = overrides[id] || {};
      const ov = {
        h,
        ...(n ? { n } : {}),
        ...(type ? { type } : {}),
        ...(roof ? { roof } : {}),
        ...(selectedWallColor ? { wallColor: selectedWallColor, c: selectedWallColor } : {}),
        ...(selectedRoofColor ? { roofColor: selectedRoofColor } : {}),
        ...(modelUrl ? { modelUrl } : {}),
        ...(existingOv.customGeom ? { customGeom: existingOv.customGeom } : {})
      };
      await persistBuildingOverride(id, ov);
      applyOverrides(buildingsGeo);
      if (m3d && m3d.getSource('rueso-buildings')) m3d.getSource('rueso-buildings').setData(buildingsGeo);
      if (city3d) city3d.rebuildCity(buildingsGeo, poisData, overrides);
      $('b3d-name').textContent = n || `อาคาร #${String(id).replace('b_', '')}`;
      $('b3d-h').textContent = h.toFixed(1);
      $('b3d-meta').textContent = `${typeLabel(type)} · อัปเดต 3D แล้ว`;
      toast(`🏗️ สร้าง/อัปเดตตึก 3D (${h.toFixed(1)} ม.) ซิงก์ขึ้นระบบแล้ว!`, 2400);
    };

    $('b3d-reset').onclick = async () => {
      if (!selectedFeature) return;
      const id = selectedFeature.properties.id;
      await deleteBuildingOverride(id);
      applyOverrides(buildingsGeo);
      if (m3d && m3d.getSource('rueso-buildings')) m3d.getSource('rueso-buildings').setData(buildingsGeo);
      if (city3d) city3d.rebuildCity(buildingsGeo, poisData, overrides);
      const orig = buildingsGeo.features.find((x) => x.properties.id === id);
      if (orig) openInspector(orig);
      toast('รีเซ็ตตึกนี้กลับค่าเดิมแล้ว', 1800);
    };
  };
  bindControls();

  return {
    isActive: () => active,
    getMap: () => m3d,
    toggle: () => setActive(!active),
    setActive,
    syncStyle,
    syncPins,
    syncLive,
    flyTo,
    fitPoints,
    setRoutes,
    appendRoute,
    clearRoutes,
    startNavigation,
    stopNavigation,
    resize
  };
};
