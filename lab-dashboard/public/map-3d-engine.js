/* Personal Map OS — Integrated 3D Engine (MapLibre GL + Rueso 2,584 Real Buildings)
 * Runs seamlessly inside /map alongside Leaflet 2D, sharing all HUDs, pins, routes, live GPS & bottom sheet.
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

  const HOME = { lng: 101.5161127, lat: 6.38614 };
  const WORK = { lng: 101.517558,  lat: 6.393277 };
  const STATION = { lng: 101.5194, lat: 6.3949 };
  const SWATCH_COLORS = ['#f59e0b', '#38bdf8', '#10b981', '#818cf8', '#f43f5e', '#e2e8f0', '#fb923c', '#94a3b8'];
  const OVERRIDE_KEY = 'rueso_3d_building_overrides_v1';

  let overrides = {};
  try { overrides = JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}') || {}; } catch (_) {}

  let active = false;
  let m3d = null;
  let styleReady = false;
  let currentMode = 'sat'; // 'dark' | 'street' | 'sat'
  let terrainOn = true;
  let radiusOn = false;
  let orbiting = false;
  let orbitRaf = null;
  let demoActive = false;
  let demoRaf = null;
  let carMarker = null;
  let lastLive = { lng: HOME.lng, lat: HOME.lat, speed: 0, bearing: 0 };

  let buildingsGeo = null;
  let poisData = null;
  let dataLoading = false;
  let selectedFeature = null;
  let selectedColor = '';
  let routeLines = []; // [{ coords: [[lng,lat],...], color }]

  const $ = (id) => document.getElementById(id);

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
    if (mode === 'sat') {
      return {
        version: 8,
        glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
        sources: {
          esri: {
            type: 'raster',
            tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
            tileSize: 256,
            maxzoom: 19,
            attribution: 'Esri Satellite · MS Buildings'
          },
          labels: {
            type: 'raster',
            tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
            tileSize: 256,
            maxzoom: 19
          }
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#060c16' } },
          { id: 'esri-sat', type: 'raster', source: 'esri' },
          { id: 'esri-labels', type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.82 } }
        ]
      };
    }
    if (mode === 'street') {
      return {
        version: 8,
        glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 19,
            attribution: 'OpenStreetMap · MS Buildings'
          }
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#e2e8f0' } },
          { id: 'osm-day', type: 'raster', source: 'osm' }
        ]
      };
    }
    // dark
    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {
        dark: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 16,
          attribution: 'Esri Dark · OSM · MS Buildings'
        },
        roads: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 19
        }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#070b12' } },
        { id: 'esri-dark', type: 'raster', source: 'dark', paint: { 'raster-brightness-max': 0.82, 'raster-contrast': 0.15 } },
        { id: 'esri-roads', type: 'raster', source: 'roads', paint: { 'raster-opacity': 0.72 } }
      ]
    };
  }

  function applyOverrides(geo) {
    if (!geo) return geo;
    for (const f of geo.features) {
      const p = f.properties;
      if (p._origH === undefined) p._origH = p.h;
      if (p._origN === undefined) p._origN = p.n || '';
      const ov = overrides[p.id];
      if (ov) {
        if (ov.h !== undefined) p.h = ov.h;
        if (ov.n !== undefined) p.n = ov.n;
        if (ov.c) p.customColor = ov.c;
        else delete p.customColor;
      } else {
        p.h = p._origH;
        p.n = p._origN;
        delete p.customColor;
      }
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
    m3d.setTerrain(terrainOn ? { source: 'terrain-dem', exaggeration: 1.35 } : null);
  }

  function addCustomLayers() {
    if (!m3d || !styleReady) return;
    ensureTerrain();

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
        paint: { 'line-color': ['get', 'color'], 'line-width': 11, 'line-blur': 7, 'line-opacity': 0.5 }
      });
      m3d.addLayer({
        id: 'nav-routes-core',
        type: 'line',
        source: 'nav-routes',
        paint: { 'line-color': '#ecfeff', 'line-width': 4, 'line-opacity': 0.96 }
      });
    }

    if (buildingsGeo && !m3d.getSource('rueso-buildings')) {
      m3d.addSource('rueso-buildings', { type: 'geojson', data: applyOverrides(buildingsGeo) });
      const opacity = currentMode === 'sat' ? 0.78 : (currentMode === 'street' ? 0.90 : 0.94);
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
          'fill-extrusion-opacity': 0.96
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
  }

  function typeLabel(t) {
    return ({
      home: '🏠 บ้านของมึง',
      work: '💼 ที่ทำงาน',
      mosque: '🕌 มัสยิด',
      civic: '🏛️ อาคารสาธารณะ/สถาบัน',
      shophouse: '🏪 ตึกแถว/พาณิชย์',
      house: '🏡 บ้านพักอาศัย',
      small: '🏠 สิ่งปลูกสร้างขนาดเล็ก'
    })[t] || '🏢 อาคาร';
  }

  function onBuildingClick(e) {
    if (isAddMode()) return; // handled by general map click for pinning
    if (!e.features || !e.features.length) return;
    const f = e.features[0];
    selectedFeature = f;
    if (m3d && m3d.getLayer('rueso-building-selected')) {
      m3d.setFilter('rueso-building-selected', ['==', ['get', 'id'], f.properties.id]);
    }
    openInspector(f);
  }

  function renderSwatches() {
    const wrap = $('b3d-swatches');
    if (!wrap) return;
    wrap.innerHTML = '';
    SWATCH_COLORS.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'b3d-swatch' + (selectedColor === c ? ' active' : '');
      btn.style.background = c;
      btn.title = c;
      btn.onclick = () => {
        selectedColor = selectedColor === c ? '' : c;
        renderSwatches();
      };
      wrap.appendChild(btn);
    });
  }

  function openInspector(f) {
    const p = f.properties;
    let center = [HOME.lng, HOME.lat];
    try { center = typeof p.c === 'string' ? JSON.parse(p.c) : p.c; } catch (_) {}
    const lng = center[0], lat = center[1];
    const ov = overrides[p.id] || {};
    const name = ov.n || p.n || `อาคาร #${String(p.id).replace('b_', '')}`;
    const h = Number(ov.h !== undefined ? ov.h : p.h).toFixed(1);

    $('b3d-name').textContent = name;
    $('b3d-meta').textContent = `${typeLabel(p.t)} · ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    $('b3d-h').textContent = h;
    $('b3d-a').textContent = String(p.a || '—');
    $('b3d-d').textContent = p.d !== undefined ? String(p.d) : '—';
    $('b3d-sv').href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
    $('b3d-nav').onclick = () => {
      closeInspector();
      if (onNavigateTo) onNavigateTo(lat, lng, name);
    };
    $('b3d-edit-name').value = ov.n || p.n || '';
    $('b3d-edit-h').value = h;
    $('b3d-edit-h-lbl').textContent = `${h} ม.`;
    selectedColor = ov.c || '';
    renderSwatches();
    $('b3d-inspector').classList.add('open');
  }

  function closeInspector() {
    $('b3d-inspector').classList.remove('open');
    selectedFeature = null;
    if (m3d && m3d.getLayer('rueso-building-selected')) {
      m3d.setFilter('rueso-building-selected', ['==', ['get', 'id'], '']);
    }
  }

  async function ensureDataLoaded() {
    if (buildingsGeo || dataLoading) return;
    dataLoading = true;
    try {
      const [bRes, pRes] = await Promise.all([
        fetch('/data/rueso-3d-buildings.json'),
        fetch('/data/rueso-3d-pois.json')
      ]);
      buildingsGeo = await bRes.json();
      poisData = await pRes.json();
      const badge = $('b3d-count-badge');
      if (badge) badge.textContent = `${buildingsGeo.features.length.toLocaleString()} ตึก`;
      if (m3d && styleReady) addCustomLayers();
    } catch (e) {
      toast('โหลดตึก 3D ไม่สำเร็จ: ' + e.message, 3500);
    } finally {
      dataLoading = false;
    }
  }

  function ensureCarMarker(lng, lat, bearing) {
    if (!m3d) return;
    if (!carMarker) {
      const el = document.createElement('div');
      el.className = 'b3d-car';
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
    currentMode = getTileKey() || 'dark';
    const c = map2d.getCenter();
    const z = Math.max(15.2, Math.min(18, map2d.getZoom() + 1.2));
    m3d = new maplibregl.Map({
      container: 'map3d',
      style: buildStyleObject(currentMode),
      center: [c.lng, c.lat],
      zoom: z,
      pitch: 62,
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
    m3d.on('click', (e) => {
      if (isAddMode() && onAddClick) {
        onAddClick(e.lngLat.lat, e.lngLat.lng);
      }
    });
    ensureDataLoaded();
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
      m3d.setBearing((m3d.getBearing() + dt * 10) % 360);
      orbitRaf = requestAnimationFrame(spin);
    }
    orbitRaf = requestAnimationFrame(spin);
  }

  function calcBearing(a, b) {
    const rad = Math.PI / 180;
    const y = Math.sin((b[0] - a[0]) * rad) * Math.cos(b[1] * rad);
    const x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad) -
              Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[0] - a[0]) * rad);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function stopDemoDrive() {
    demoActive = false;
    cancelAnimationFrame(demoRaf);
    const b = $('b3d-demo');
    if (b) { b.classList.remove('active'); b.textContent = '🚗 ขับจำลอง'; }
  }

  async function toggleDemoDrive() {
    if (!m3d) return;
    if (demoActive) { stopDemoDrive(); toast('หยุดขับจำลอง 3D แล้ว', 1800); return; }
    stopOrbit();
    setFollow(false);
    let coords = routeLines.length && routeLines[0].coords.length > 2 ? routeLines[0].coords : null;
    if (!coords) {
      toast('กำลังดึงเส้นทางถนนจริงในรือเสาะ (บ้าน → ที่ทำงาน → สถานีรถไฟ)…', 2400);
      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${HOME.lng},${HOME.lat};${WORK.lng},${WORK.lat};${STATION.lng},${STATION.lat}?overview=full&geometries=geojson`;
        const r = await fetch(url);
        const d = await r.json();
        if (!d.routes || !d.routes.length) throw new Error('ไม่พบเส้นทางถนน');
        coords = d.routes[0].geometry.coordinates;
        routeLines = [{ coords, color: '#00d4b8' }];
        if (m3d.getSource('nav-routes')) m3d.getSource('nav-routes').setData(buildRoutesGeo());
      } catch (e) {
        toast('เริ่มขับจำลองไม่ได้: ' + e.message, 3200);
        return;
      }
    }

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
    btn.classList.add('active');
    btn.textContent = '⏹️ หยุดขับ';

    let dist = 0;
    let lastT = performance.now();
    let smoothBrg = segs[0].brg;

    function step(now) {
      if (!demoActive || !active) { stopDemoDrive(); return; }
      const dt = Math.min(0.1, (now - lastT) / 1000);
      lastT = now;
      const speedMs = 15.5; // ~56 km/h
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
      smoothBrg = (smoothBrg + diff * Math.min(1, dt * 4.2) + 360) % 360;

      ensureCarMarker(lng, lat, smoothBrg);
      m3d.jumpTo({ center: [lng, lat], bearing: smoothBrg, pitch: 66, zoom: 17.8 });
      $('hud-spd').textContent = String(Math.round(speedMs * 3.6));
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
      // If user is far outside Rueso and toggled 3D for the first time via URL param, or near Rueso, keep current view
      const targetLng = opts.focusRueso ? HOME.lng : c.lng;
      const targetLat = opts.focusRueso ? HOME.lat : c.lat;
      const targetZoom = opts.focusRueso ? 16.6 : Math.max(15.2, Math.min(18, map2d.getZoom() + 1.0));
      m3d.resize();
      m3d.jumpTo({ center: [targetLng, targetLat], zoom: targetZoom, pitch: 62 });
      syncPins();
      syncRoutes();
      ensureCarMarker(lastLive.lng, lastLive.lat, lastLive.bearing);
      setTimeout(() => m3d && m3d.resize(), 220);
      toast('🏙️ เปิดโหมด 3D แล้ว (รือเสาะ 2,584 ตึกจริง · แตะตึกเพื่อดู/แต่ง 3D)', 2800);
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
    const mode = tileKey || 'dark';
    if (mode === currentMode) return;
    currentMode = mode;
    if (!m3d) return;
    styleReady = false;
    m3d.setStyle(buildStyleObject(currentMode));
  }

  function syncPins() {
    if (!m3d || !styleReady) return;
    if (m3d.getSource('map-hazards')) m3d.getSource('map-hazards').setData(buildHazardsGeo());
    if (m3d.getSource('map-places')) m3d.getSource('map-places').setData(buildPlacesGeo());
  }

  function syncRoutes() {
    if (!m3d || !styleReady) return;
    if (m3d.getSource('nav-routes')) m3d.getSource('nav-routes').setData(buildRoutesGeo());
  }

  function syncLive(lat, lng, speedKmh, bearing, shouldFollow) {
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    lastLive = { lat, lng, speed: speedKmh || 0, bearing: bearing || 0 };
    if (!m3d || demoActive) return;
    ensureCarMarker(lng, lat, bearing);
    if (active && shouldFollow) {
      m3d.easeTo({
        center: [lng, lat],
        bearing: (speedKmh || 0) > 4 && bearing != null ? bearing : m3d.getBearing(),
        pitch: 64,
        zoom: Math.max(m3d.getZoom(), 17.2),
        duration: 900
      });
    }
  }

  function flyTo(lat, lng, zoom) {
    if (!active || !m3d) return;
    stopOrbit();
    stopDemoDrive();
    m3d.flyTo({ center: [lng, lat], zoom: Math.max(15.5, zoom || 16.8), pitch: 62, duration: 900 });
  }

  function fitPoints(latLngs) {
    if (!active || !m3d || !latLngs || !latLngs.length) return;
    stopOrbit();
    stopDemoDrive();
    const bounds = latLngs.reduce((b, pt) => b.extend([pt[1], pt[0]]), new maplibregl.LngLatBounds([latLngs[0][1], latLngs[0][0]], [latLngs[0][1], latLngs[0][0]]));
    m3d.fitBounds(bounds, { padding: 60, pitch: 56, duration: 900 });
  }

  function setRoutes(list) {
    routeLines = (list || []).map((r) => ({
      color: r.color || '#00d4b8',
      coords: (r.geometry || []).map((p) => [p[1], p[0]]) // Leaflet [lat,lng] -> GeoJSON [lng,lat]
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
    syncRoutes();
  }

  function resize() {
    if (m3d && active) m3d.resize();
  }

  // Bind 3D mini toolbar & building inspector controls
  const bindControls = () => {
    $('b3d-terrain').onclick = () => {
      terrainOn = !terrainOn;
      $('b3d-terrain').classList.toggle('active', terrainOn);
      ensureTerrain();
      toast(terrainOn ? '🏔️ เปิดภูเขา 3D แล้ว' : 'ปิดภูเขา 3D (พื้นเรียบ)', 1800);
    };
    $('b3d-pitch').onclick = () => {
      if (!m3d) return;
      const p = m3d.getPitch();
      m3d.easeTo({ pitch: p < 45 ? 62 : (p < 70 ? 74 : 0), duration: 400 });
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
      m3d.flyTo({ center: [HOME.lng, HOME.lat], zoom: 16.8, pitch: 62, bearing: 18, duration: 950 });
    };
    $('b3d-demo').onclick = toggleDemoDrive;
    $('b3d-close').onclick = closeInspector;
    $('b3d-edit-h').addEventListener('input', (e) => {
      $('b3d-edit-h-lbl').textContent = `${Number(e.target.value).toFixed(1)} ม.`;
    });
    $('b3d-save').onclick = () => {
      if (!selectedFeature) return;
      const id = selectedFeature.properties.id;
      const n = $('b3d-edit-name').value.trim();
      const h = parseFloat($('b3d-edit-h').value);
      overrides[id] = { h, ...(n ? { n } : {}), ...(selectedColor ? { c: selectedColor } : {}) };
      localStorage.setItem(OVERRIDE_KEY, JSON.stringify(overrides));
      applyOverrides(buildingsGeo);
      if (m3d && m3d.getSource('rueso-buildings')) m3d.getSource('rueso-buildings').setData(buildingsGeo);
      $('b3d-name').textContent = n || `อาคาร #${String(id).replace('b_', '')}`;
      $('b3d-h').textContent = h.toFixed(1);
      toast(`✅ บันทึกทรงตึก 3D (${h.toFixed(1)} ม.) แล้ว`, 2000);
    };
    $('b3d-reset').onclick = () => {
      if (!selectedFeature) return;
      const id = selectedFeature.properties.id;
      delete overrides[id];
      localStorage.setItem(OVERRIDE_KEY, JSON.stringify(overrides));
      applyOverrides(buildingsGeo);
      if (m3d && m3d.getSource('rueso-buildings')) m3d.getSource('rueso-buildings').setData(buildingsGeo);
      const orig = buildingsGeo.features.find((x) => x.properties.id === id);
      if (orig) openInspector(orig);
      toast('รีเซ็ตตึกนี้กลับค่าเดิมแล้ว', 1800);
    };
  };
  bindControls();

  return {
    isActive: () => active,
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
    resize
  };
};
