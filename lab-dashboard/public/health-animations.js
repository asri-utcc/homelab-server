/* health-animations.js — Wahid Bio-OS v3.0 Photorealistic 60fps Canvas & Biomechanical Animation Engine
 * 100% offline, HiDPI Retina Canvas 2D, auto-pauses when offscreen or hidden (zero CPU leak),
 * respects prefers-reduced-motion & user animationMode ('full' | 'subtle' | 'reduced').
 * Shared across /health (Bio-OS Command Center) and /weight (Mobile Companion).
 */
(function (global) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (t) => {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  };

  // Active animation lifecycle cleanup registry per DOM element (prevents any RAF leak on re-render!)
  const activeCleanups = new WeakMap();
  function registerCleanup(el, fn) {
    if (!el) return;
    const prev = activeCleanups.get(el);
    if (typeof prev === 'function') { try { prev(); } catch (_) {} }
    activeCleanups.set(el, fn);
  }
  function cleanupElement(el) {
    if (!el) return;
    const prev = activeCleanups.get(el);
    if (typeof prev === 'function') { try { prev(); } catch (_) {} activeCleanups.delete(el); }
  }

  let currentAnimMode = 'full';
  function isReducedMotion() {
    if (currentAnimMode === 'reduced') return true;
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return false;
  }

  // Managed visibility-aware RAF loop (auto-pauses when off-screen, tab hidden, or disconnected from DOM)
  function startCanvasLoop(hostEl, canvas, drawFn) {
    let rafId = null;
    let visible = true;
    let stopped = false;
    let t0 = performance.now();
    let lastDraw = 0;

    let io = null;
    if (typeof IntersectionObserver !== 'undefined' && hostEl) {
      io = new IntersectionObserver((entries) => {
        visible = entries.some((e) => e.isIntersecting);
        if (visible && !stopped && !rafId && !isReducedMotion()) {
          rafId = requestAnimationFrame(frame);
        }
      }, { threshold: 0.02 });
      io.observe(hostEl);
    }

    function sizeCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(60, Math.round(rect.width || Number(canvas.dataset.w) || 320));
      const cssH = Math.max(60, Math.round(rect.height || Number(canvas.dataset.h) || 240));
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, w: cssW, h: cssH };
    }

    function renderOnce(now) {
      const { ctx, w, h } = sizeCanvas();
      const elapsed = (now - t0) / 1000;
      drawFn(ctx, w, h, elapsed);
    }

    function frame(now) {
      rafId = null;
      if (stopped || !canvas.isConnected) { cleanup(); return; }
      if (document.hidden || !visible) return;
      const minGap = currentAnimMode === 'subtle' ? 33 : 16;
      if (now - lastDraw >= minGap) {
        lastDraw = now;
        renderOnce(now);
      }
      if (!isReducedMotion() && !stopped) {
        rafId = requestAnimationFrame(frame);
      }
    }

    function onVis() {
      if (!document.hidden && visible && !stopped && !rafId && !isReducedMotion()) {
        rafId = requestAnimationFrame(frame);
      }
    }
    document.addEventListener('visibilitychange', onVis);

    // Draw initial frame immediately so screenshots and reduced-motion look crisp!
    renderOnce(performance.now());
    if (!isReducedMotion()) {
      rafId = requestAnimationFrame(frame);
    }

    function cleanup() {
      stopped = true;
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      if (io) { io.disconnect(); io = null; }
      document.removeEventListener('visibilitychange', onVis);
    }

    return {
      stop: cleanup,
      redraw: () => renderOnce(performance.now()),
    };
  }

  let stylesInjected = false;
  function injectStyles() {
    if (stylesInjected || typeof document === 'undefined') return;
    stylesInjected = true;
    const css = `
      .wb-twin-shell { display: flex; flex-direction: column; gap: 10px; position: relative; }
      .wb-twin-canvas-wrap {
        position: relative; width: 100%; border-radius: 18px; overflow: hidden;
        background: radial-gradient(ellipse 85% 65% at 50% 42%, rgba(16, 217, 152, 0.08), rgba(6, 9, 15, 0.96) 74%);
        border: 1px solid rgba(148, 163, 184, 0.14);
      }
      .wb-twin-canvas { display: block; width: 100%; height: 356px; cursor: crosshair; touch-action: manipulation; }
      .wb-twin-hotspots {
        display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; padding: 8px 10px;
        border-top: 1px solid rgba(148, 163, 184, 0.10); background: rgba(8, 13, 22, 0.85);
      }
      @media (max-width: 440px) { .wb-twin-hotspots { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .wb-hs-pill {
        border: 1px solid rgba(148, 163, 184, 0.18); background: rgba(18, 27, 43, 0.72);
        color: #92A0B5; border-radius: 999px; padding: 6px 6px; font-size: 11px; font-weight: 600;
        cursor: pointer; font-family: inherit; transition: all .16s ease; text-align: center; white-space: nowrap;
      }
      .wb-hs-pill:hover { color: #F4F2EC; border-color: rgba(16, 217, 152, 0.4); }
      .wb-hs-pill.active { background: rgba(16, 217, 152, 0.16); border-color: rgba(16, 217, 152, 0.55); color: #6EE7B7; }
      .wb-hs-detail {
        padding: 9px 12px; font-size: 12px; line-height: 1.5; color: #CBD5E1;
        background: rgba(12, 18, 29, 0.92); border-top: 1px solid rgba(148, 163, 184, 0.10);
      }
      .wb-hs-detail b { color: #F4F2EC; }
      .wb-twin-controls {
        width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 12px 14px;
        border-radius: 14px; background: rgba(12, 18, 29, 0.86); border: 1px solid rgba(148, 163, 184, 0.14);
      }
      .wb-twin-slider {
        width: 100%; height: 6px; accent-color: #10D998; cursor: pointer;
        background: transparent; border: 0; padding: 0;
      }
      .wb-twin-meta {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        font-size: 12px; color: #92A0B5; font-variant-numeric: tabular-nums;
      }
      .wb-twin-meta strong { color: #F4F2EC; font-size: 13.5px; font-weight: 700; }
      .wb-sim-btn {
        border: 1px solid rgba(16, 217, 152, 0.45); background: rgba(16, 217, 152, 0.14);
        color: #6EE7B7; border-radius: 10px; padding: 6px 12px; font-size: 12px; font-weight: 700;
        cursor: pointer; font-family: inherit; transition: background .15s, transform .1s;
      }
      .wb-sim-btn:hover { background: rgba(16, 217, 152, 0.24); }
      .wb-sim-btn:active { transform: scale(0.97); }

      /* Biomechanical Exercise Stage */
      .wb-ex-stage {
        position: relative; width: 100%; aspect-ratio: 16 / 10; border-radius: 16px; overflow: hidden;
        background: radial-gradient(ellipse 90% 70% at 50% 25%, rgba(16, 217, 152, 0.10), rgba(6, 9, 15, 0.96) 76%);
        border: 1px solid rgba(148, 163, 184, 0.16); display: block;
      }
      .wb-ex-stage canvas { display: block; width: 100%; height: 100%; }
      .wb-ex-badge {
        position: absolute; left: 10px; top: 10px; padding: 4px 10px; border-radius: 999px;
        font-size: 11px; font-weight: 700; background: rgba(6, 9, 15, 0.84); backdrop-filter: blur(8px);
        color: #6EE7B7; border: 1px solid rgba(16, 217, 152, 0.35); pointer-events: none;
      }
      .wb-ex-tempo {
        position: absolute; right: 10px; bottom: 10px; padding: 4px 10px; border-radius: 9px;
        font-size: 11px; font-weight: 600; background: rgba(6, 9, 15, 0.84); backdrop-filter: blur(8px);
        color: #CBD5E1; border: 1px solid rgba(148, 163, 184, 0.2); pointer-events: none;
        max-width: 48%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      @media (max-width: 520px) { .wb-ex-tempo { display: none; } }
      .wb-ex-ctrl-bar {
        position: absolute; right: 10px; top: 10px; display: flex; gap: 4px; z-index: 4;
      }
      .wb-ex-ctrl-btn {
        border: 1px solid rgba(148, 163, 184, 0.24); background: rgba(6, 9, 15, 0.82); color: #CBD5E1;
        border-radius: 8px; padding: 3px 8px; font-size: 11px; font-weight: 700; cursor: pointer; font-family: inherit;
      }
      .wb-ex-ctrl-btn.on { border-color: rgba(16, 217, 152, 0.55); background: rgba(16, 217, 152, 0.18); color: #6EE7B7; }

      /* Circadian + Hormone Dual Layout */
      .wb-circ-grid { display: grid; grid-template-columns: 224px minmax(0, 1fr); gap: 14px; align-items: center; }
      @media (max-width: 640px) { .wb-circ-grid { grid-template-columns: 1fr; justify-items: center; } }
      .wb-hormone-box { width: 100%; display: flex; flex-direction: column; gap: 8px; }
      .wb-hormone-canvas { width: 100%; height: 138px; display: block; border-radius: 12px; background: rgba(6, 9, 15, 0.65); border: 1px solid rgba(148, 163, 184, 0.12); }
      .wb-legend-row { display: flex; flex-wrap: wrap; gap: 10px; font-size: 11px; color: #92A0B5; }
      .wb-legend-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }

      /* Craving SOS Tabs */
      .wb-sos-tabs { display: flex; gap: 6px; justify-content: center; margin-bottom: 8px; }
      .wb-sos-tab {
        border: 1px solid rgba(148, 163, 184, 0.22); background: rgba(18, 27, 43, 0.7); color: #92A0B5;
        border-radius: 999px; padding: 5px 12px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit;
      }
      .wb-sos-tab.active { border-color: rgba(16, 217, 152, 0.55); background: rgba(16, 217, 152, 0.16); color: #6EE7B7; }

      /* Trajectory Canvas */
      .wb-traj-canvas { width: 100%; height: 230px; display: block; border-radius: 14px; background: rgba(6, 9, 15, 0.55); border: 1px solid rgba(148, 163, 184, 0.12); }

      @media (prefers-reduced-motion: reduce) {
        .wb-anim, .wb-anim * { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important; }
      }
      html.wb-anim-reduced .wb-anim, html.wb-anim-reduced .wb-anim * {
        animation-play-state: paused !important; transition-duration: 0.001ms !important;
      }
    `;
    const style = document.createElement('style');
    style.id = 'wahid-bio-anim-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. WAHID AI CORE ORB (HiDPI Canvas Luminous Neural Core)
  // ═══════════════════════════════════════════════════════════════════════════
  function renderWahidOrb(el, { status = 'caution', thinking = false, size = 54 } = {}) {
    injectStyles();
    if (!el) return;
    cleanupElement(el);

    const palette = status === 'optimal'
      ? { a: '#10D998', b: '#38BDF8', c: '#6EE7B7' }
      : status === 'alert'
        ? { a: '#F44F6D', b: '#F5B041', c: '#FDA4AF' }
        : { a: '#F5B041', b: '#10D998', c: '#FDE68A' };

    el.innerHTML = `<canvas class="wb-anim" data-w="${size}" data-h="${size}" style="width:${size}px;height:${size}px;display:block;" aria-hidden="true"></canvas>`;
    const canvas = el.querySelector('canvas');
    const spd = thinking ? 2.6 : 1.0;

    const loop = startCanvasLoop(el, canvas, (ctx, w, h, t) => {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.42;

      // Ambient volumetric halo
      const halo = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.18);
      halo.addColorStop(0, palette.a + '99');
      halo.addColorStop(0.55, palette.b + '33');
      halo.addColorStop(1, 'rgba(6,9,15,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.18, 0, Math.PI * 2);
      ctx.fill();

      // Rotating precision telemetry ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.55 * spd);
      ctx.strokeStyle = palette.a + '88';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([r * 0.65, r * 0.35, r * 0.2, r * 0.35]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Counter-rotating inner orbital arc
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-t * 0.38 * spd);
      ctx.strokeStyle = palette.b + '70';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.76, 0.2, Math.PI * 1.45);
      ctx.stroke();
      ctx.restore();

      // Breathing glass core
      const breath = 1 + Math.sin(t * 2.2 * spd) * 0.05;
      const coreGrad = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.2, r * 0.05, cx, cy, r * 0.65 * breath);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.28, palette.c);
      coreGrad.addColorStop(0.75, palette.a);
      coreGrad.addColorStop(1, '#06090F');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.58 * breath, 0, Math.PI * 2);
      ctx.fill();

      // Live audio/neural equalizer inside core
      ctx.fillStyle = 'rgba(6, 9, 15, 0.78)';
      const bars = 5;
      const barW = Math.max(2, r * 0.11);
      const gap = barW * 1.65;
      for (let i = 0; i < bars; i++) {
        const bx = cx + (i - 2) * gap - barW / 2;
        const amp = (0.35 + 0.65 * Math.abs(Math.sin(t * 3.1 * spd + i * 0.75))) * (i === 2 ? 1.0 : (i === 1 || i === 3 ? 0.78 : 0.52));
        const bh = r * 0.56 * amp;
        ctx.beginPath();
        ctx.roundRect(bx, cy - bh / 2, barW, bh, barW / 2);
        ctx.fill();
      }
    });

    registerCleanup(el, () => loop.stop());
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. VOLUMETRIC HOLOGRAPHIC ANATOMICAL BIO-TWIN + LIVE ECG + HOTSPOTS
  // ═══════════════════════════════════════════════════════════════════════════
  function renderBioTwin(el, opts = {}) {
    injectStyles();
    if (!el) return;
    cleanupElement(el);

    const currentKg = Number(opts.currentKg) || 103.2;
    const goalKg = Number(opts.goalKg) || 80.0;
    const startKg = Number(opts.startKg) || Math.max(currentKg, 104);
    const heightCm = Number(opts.heightCm) || 172;
    const baseFatPct = opts.fatPct != null ? Number(opts.fatPct) : clamp((currentKg / ((heightCm / 100) ** 2)) * 1.05 - 3.5, 16, 44);
    const muscleKg = opts.muscleKg != null ? Number(opts.muscleKg) : round1(currentKg * (1 - baseFatPct / 100) * 0.72);
    const visceralBase = opts.visceralFat != null ? Number(opts.visceralFat) : Math.round(clamp((currentKg - goalKg) * 0.42 + 7, 5, 22));
    const hr = Number(opts.heartRate) || 76;
    const weeklyRate = Number(opts.targetWeeklyKg) || 0.68;
    const science = opts.science || null;
    const sleep = opts.sleep || {};

    const minSlider = Math.min(goalKg, currentKg - 1);
    const maxSlider = Math.max(currentKg, startKg);
    const uid = 'bt_' + Math.random().toString(36).slice(2, 7);

    let simKg = currentKg;
    let activeSpot = 'core';
    let tiltX = 0;
    let simAnimRaf = null;

    function round1(v) { return Math.round(v * 10) / 10; }

    function spotInfoHtml(spot, kg) {
      const lostFromNow = Math.max(0, currentKg - kg);
      const bmi = kg / ((heightCm / 100) ** 2);
      const estFat = Math.max(12, baseFatPct - lostFromNow * 0.58);
      const estVisc = Math.max(4, Math.round(visceralBase - lostFromNow * 0.35));
      const kneePerStep = round1(Math.max(0, startKg - kg) * 4);
      const z2 = science?.zone2Neat?.zone2BpmRange || '118–136 bpm';
      if (spot === 'brain') {
        return `<b>🧠 สมอง &amp; นาฬิกาชีวภาพ:</b> นอนเฉลี่ย <b>${esc(sleep.avgBedtimeHm || '—')} น.</b> · หนี้การนอน <b>${sleep.sleepDebtHours7d ?? 0} ชม.</b> · ฮอร์โมนหิว Ghrelin <b>+${sleep.ghrelinRiskPct ?? 0}%</b> — เข้านอนก่อน 23:30 น. ลดอยากหวานได้ชัดเจน`;
      }
      if (spot === 'heart') {
        return `<b>❤️ หัวใจ &amp; เผาผลาญ Zone 2:</b> ชีพจร <b>${hr} bpm</b> · โซนเผาไขมัน Zone 2 อยู่ที่ <b>${esc(z2)}</b> (เดินเร็วพูดเป็นประโยคได้ไม่หอบ) · BMR ~<b>${science?.hallModel?.baselineBmr || 1900} kcal/วัน</b>`;
      }
      if (spot === 'knees') {
        return `<b>🦵 กล้ามเนื้อ &amp; ข้อเข่า (กฎ 4 เท่า):</b> มวลกล้ามเนื้อ ~<b>${muscleKg} กก.</b> · ลดน้ำหนักถึง ${kg.toFixed(1)} กก. ช่วยถอดแรงกดข้อเข่าออกได้ <b>−${kneePerStep} กก./ก้าว</b> (ลดทุก 1 กก. เข่าเบาลง 4 กก./ก้าว)`;
      }
      return `<b>🔥 แกนกลาง &amp; ไขมันช่องท้อง:</b> น้ำหนัก <b>${kg.toFixed(1)} กก.</b> (BMI ${bmi.toFixed(1)}) · ไขมัน ~<b>${estFat.toFixed(1)}%</b> · ไขมันช่องท้องระดับ <b>Lv.${estVisc}</b> · คะแนน GLP-1 อิ่มธรรมชาติ <b>${science?.glp1?.score ?? '—'}/100</b>`;
    }

    el.innerHTML = `
      <div class="wb-twin-shell wb-anim">
        <div class="wb-twin-canvas-wrap">
          <canvas class="wb-twin-canvas" id="${uid}_cv" data-w="360" data-h="356" role="img" aria-label="หุ่นจำลองร่างกายกายวิภาค Bio-Twin พร้อมคลื่นหัวใจ ECG สด"></canvas>
          <div class="wb-twin-hotspots" id="${uid}_spots">
            <button type="button" class="wb-hs-pill" data-spot="brain">🧠 สมอง/นอน</button>
            <button type="button" class="wb-hs-pill" data-spot="heart">❤️ หัวใจ/Z2</button>
            <button type="button" class="wb-hs-pill active" data-spot="core">🔥 พุง/ไขมัน</button>
            <button type="button" class="wb-hs-pill" data-spot="knees">🦵 กล้าม/เข่า</button>
          </div>
          <div class="wb-hs-detail" id="${uid}_detail">${spotInfoHtml(activeSpot, simKg)}</div>
        </div>

        <div class="wb-twin-controls">
          <div class="wb-twin-meta">
            <span>จำลองรูปร่าง: <strong id="${uid}_readout">${currentKg.toFixed(1)} กก.</strong></span>
            <button type="button" class="wb-sim-btn" id="${uid}_play">▶ จำลองสู่เป้า ${goalKg} กก.</button>
          </div>
          <input type="range" class="wb-twin-slider" id="${uid}_slider" min="${minSlider}" max="${maxSlider}" step="0.5" value="${currentKg}">
          <div class="wb-twin-meta">
            <span style="color:#10D998;font-weight:700;">🏆 เป้า ${goalKg} กก.</span>
            <span id="${uid}_delta">ลดแรงกดเข่าได้อีก −${round1(Math.max(0, currentKg - goalKg) * 4)} กก./ก้าว</span>
            <span>เริ่ม ${maxSlider.toFixed(1)} กก.</span>
          </div>
        </div>
      </div>`;

    const canvas = el.querySelector(`#${uid}_cv`);
    const slider = el.querySelector(`#${uid}_slider`);
    const playBtn = el.querySelector(`#${uid}_play`);
    const readout = el.querySelector(`#${uid}_readout`);
    const deltaEl = el.querySelector(`#${uid}_delta`);
    const detailEl = el.querySelector(`#${uid}_detail`);

    // Subtle interactive tilt + direct canvas hotspot hit-testing
    canvas.addEventListener('mousemove', (ev) => {
      const r = canvas.getBoundingClientRect();
      tiltX = clamp(((ev.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2, -1, 1);
    });
    canvas.addEventListener('mouseleave', () => { tiltX = 0; });
    canvas.addEventListener('click', (ev) => {
      const r = canvas.getBoundingClientRect();
      const yPct = (ev.clientY - r.top) / Math.max(1, r.height);
      const next = yPct < 0.24 ? 'brain' : yPct < 0.42 ? 'heart' : yPct < 0.62 ? 'core' : 'knees';
      selectSpot(next);
    });

    function selectSpot(spot) {
      activeSpot = spot;
      el.querySelectorAll(`#${uid}_spots .wb-hs-pill`).forEach((b) => b.classList.toggle('active', b.dataset.spot === spot));
      if (detailEl) detailEl.innerHTML = spotInfoHtml(activeSpot, simKg);
    }
    el.querySelectorAll(`#${uid}_spots .wb-hs-pill`).forEach((b) => b.addEventListener('click', () => selectSpot(b.dataset.spot)));

    function syncReadout() {
      const bmi = simKg / ((heightCm / 100) ** 2);
      const remKnee = round1(Math.max(0, simKg - goalKg) * 4);
      const savedNow = round1(Math.max(0, currentKg - simKg) * 4);
      if (readout) readout.textContent = `${simKg.toFixed(1)} กก. · BMI ${bmi.toFixed(1)}`;
      if (deltaEl) {
        deltaEl.textContent = simKg <= goalKg + 0.25
          ? `🎉 ถึงเป้า! เข่าเบาลง −${round1(Math.max(0, startKg - goalKg) * 4)} กก./ก้าว`
          : (savedNow > 0 ? `ลดแล้ว −${(currentKg - simKg).toFixed(1)} กก. (เข่าเบา −${savedNow} กก./ก้าว)` : `อีก ${(simKg - goalKg).toFixed(1)} กก. (เข่าเบา −${remKnee} กก./ก้าว)`);
      }
      if (detailEl) detailEl.innerHTML = spotInfoHtml(activeSpot, simKg);
    }

    // Realistic PQRST ECG waveform generator
    function ecgSample(phase) {
      // phase in [0, 1)
      let y = 0;
      y += 0.16 * Math.exp(-(((phase - 0.16) / 0.032) ** 2)); // P wave
      y -= 0.18 * Math.exp(-(((phase - 0.27) / 0.012) ** 2)); // Q dip
      y += 1.00 * Math.exp(-(((phase - 0.30) / 0.014) ** 2)); // R spike
      y -= 0.30 * Math.exp(-(((phase - 0.335) / 0.014) ** 2)); // S dip
      y += 0.26 * Math.exp(-(((phase - 0.50) / 0.048) ** 2)); // T wave
      return y;
    }

    // Draw sculpted volumetric anatomical silhouette on HiDPI Canvas
    const loop = startCanvasLoop(el, canvas, (ctx, w, h, t) => {
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5 + tiltX * 4;
      const topPad = 16;
      const figH = h - 78; // reserve bottom strip for live ECG waveform
      const sc = figH / 255;

      const span = Math.max(1, maxSlider - goalKg);
      const fatT = clamp((simKg - goalKg) / span, 0, 1); // 1 = heavier, 0 = lean goal
      const leanT = 1 - fatT;

      // Subtle physiological chest breath
      const breath = Math.sin(t * 1.4) * 1.4;
      // Realistic cardiac cycle synced to HR BPM
      const beatPeriod = 60 / clamp(hr, 48, 138);
      const beatPhase = (t % beatPeriod) / beatPeriod;
      const lub = Math.exp(-(((beatPhase - 0.12) / 0.045) ** 2));
      const dub = 0.65 * Math.exp(-(((beatPhase - 0.28) / 0.055) ** 2));
      const heartPulse = lub + dub;

      // Subtle holographic grid floor perspective
      const floorY = topPad + 244 * sc;
      ctx.save();
      const floorGlow = ctx.createRadialGradient(cx, floorY, 6, cx, floorY, 84 * sc);
      floorGlow.addColorStop(0, 'rgba(16, 217, 152, 0.24)');
      floorGlow.addColorStop(0.6, 'rgba(56, 189, 248, 0.07)');
      floorGlow.addColorStop(1, 'rgba(6, 9, 15, 0)');
      ctx.fillStyle = floorGlow;
      ctx.beginPath();
      ctx.ellipse(cx, floorY, 86 * sc, 16 * sc, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(16, 217, 152, 0.34)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, floorY, 72 * sc, 11 * sc, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
      ctx.setLineDash([5, 6]);
      ctx.lineDashOffset = -t * 14;
      ctx.beginPath();
      ctx.ellipse(cx, floorY, 48 * sc, 7 * sc, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Anatomical Body Path Helper (mirrored smooth sculpted human contours)
      const pt = (dx, dy) => [cx + dx * sc, topPad + dy * sc];

      const shoulderW = 34 + fatT * 6 + breath * 0.4;
      const chestW = 30 + fatT * 8 + breath * 0.6;
      const waistW = 20 + fatT * 17;
      const bellyW = 21 + fatT * 20;
      const hipW = 25 + fatT * 11;
      const thighW = 14 + fatT * 5;
      const kneeW = 9.5 + fatT * 1.8;
      const calfW = 10.5 + fatT * 2.2;
      const armW = 8.5 + fatT * 3.0;

      // Volumetric metallic/glass body shader gradient
      const bodyGrad = ctx.createLinearGradient(cx - 56 * sc, topPad, cx + 56 * sc, floorY);
      bodyGrad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
      bodyGrad.addColorStop(0.35, 'rgba(16, 217, 152, 0.16)');
      bodyGrad.addColorStop(0.68, 'rgba(14, 24, 40, 0.72)');
      bodyGrad.addColorStop(1, 'rgba(139, 133, 255, 0.26)');

      const rimStroke = 'rgba(110, 231, 183, 0.72)';

      // Draw symmetric sculpted limbs + torso + head
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 1. Arms (anatomical deltoid -> bicep -> forearm -> hand)
      for (const side of [-1, 1]) {
        const sX = side * shoulderW;
        const eX = side * (shoulderW + 13 + fatT * 4);
        const wX = side * (waistW + 20 + fatT * 3);
        ctx.beginPath();
        ctx.moveTo(...pt(sX - side * 4, 58));
        ctx.bezierCurveTo(...pt(sX + side * 8, 60), ...pt(eX + side * (armW * 0.7), 86), ...pt(eX + side * (armW * 0.45), 104));
        ctx.bezierCurveTo(...pt(wX + side * (armW * 0.55), 124), ...pt(wX + side * 4, 142), ...pt(wX + side * 1, 150));
        ctx.bezierCurveTo(...pt(wX - side * 5, 149), ...pt(wX - side * 6, 138), ...pt(eX - side * (armW * 0.45), 105));
        ctx.bezierCurveTo(...pt(sX - side * 3, 86), ...pt(sX - side * 6, 72), ...pt(sX - side * 4, 58));
        ctx.closePath();
        ctx.fillStyle = bodyGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(110, 231, 183, 0.42)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // 2. Legs (sculpted quads, knees, calves, ankles, feet)
      for (const side of [-1, 1]) {
        const topOut = side * hipW;
        const topIn = side * 2.5;
        const midOut = side * (hipW * 0.72 + thighW * 0.3);
        const midIn = side * 4.5;
        const knOut = side * (12 + kneeW * 0.65);
        const knIn = side * (12 - kneeW * 0.52);
        const cfOut = side * (13 + calfW * 0.68);
        const cfIn = side * (13 - calfW * 0.48);
        const ankOut = side * 17.5;
        const ankIn = side * 10.5;
        ctx.beginPath();
        ctx.moveTo(...pt(topOut, 146));
        ctx.bezierCurveTo(...pt(midOut + side * 2, 168), ...pt(knOut + side * 1, 186), ...pt(knOut, 195));
        ctx.bezierCurveTo(...pt(cfOut + side * 2, 208), ...pt(cfOut, 224), ...pt(ankOut, 238));
        ctx.lineTo(...pt(ankOut + side * 5, 245));
        ctx.lineTo(...pt(ankIn - side * 1, 245));
        ctx.lineTo(...pt(ankIn, 238));
        ctx.bezierCurveTo(...pt(cfIn, 222), ...pt(cfIn - side * 1, 208), ...pt(knIn, 195));
        ctx.bezierCurveTo(...pt(midIn, 178), ...pt(topIn + side * 2, 160), ...pt(topIn, 152));
        ctx.closePath();
        ctx.fillStyle = bodyGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(110, 231, 183, 0.48)';
        ctx.lineWidth = 1.15;
        ctx.stroke();

        // Active quad/muscle definition lines (sharper as leanT rises)
        ctx.strokeStyle = `rgba(16, 217, 152, ${(0.22 + leanT * 0.42).toFixed(2)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(...pt(side * 15, 160));
        ctx.quadraticCurveTo(...pt(side * 16.5, 176), ...pt(side * 13.5, 190));
        ctx.stroke();

        // Knee joint safety ring (highlights when 'knees' hotspot is active)
        if (activeSpot === 'knees') {
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(...pt(side * 13.5, 195), (6.5 + Math.sin(t * 4) * 1.2) * sc, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 3. Sculpted Torso (trapezius -> deltoid cap -> lats/chest -> waist/abdomen -> pelvis)
      ctx.beginPath();
      ctx.moveTo(...pt(-9, 44));
      ctx.quadraticCurveTo(...pt(-22, 50), ...pt(-shoulderW, 57));
      ctx.bezierCurveTo(...pt(-chestW - 3, 74), ...pt(-bellyW, 102), ...pt(-waistW, 122));
      ctx.bezierCurveTo(...pt(-hipW - 1, 134), ...pt(-hipW, 146), ...pt(-hipW + 4, 154));
      ctx.quadraticCurveTo(...pt(0, 161), ...pt(hipW - 4, 154));
      ctx.bezierCurveTo(...pt(hipW, 146), ...pt(hipW + 1, 134), ...pt(waistW, 122));
      ctx.bezierCurveTo(...pt(bellyW, 102), ...pt(chestW + 3, 74), ...pt(shoulderW, 57));
      ctx.quadraticCurveTo(...pt(22, 50), ...pt(9, 44));
      ctx.closePath();
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.strokeStyle = rimStroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Subtle anatomical musculature lines (pectorals, linea alba, obliques — sharpen when losing weight!)
      ctx.strokeStyle = `rgba(110, 231, 183, ${(0.18 + leanT * 0.45).toFixed(2)})`;
      ctx.lineWidth = 1.1;
      // Pecs
      ctx.beginPath();
      ctx.moveTo(...pt(-22, 76)); ctx.quadraticCurveTo(...pt(-10, 84), ...pt(-2, 78));
      ctx.moveTo(...pt(22, 76)); ctx.quadraticCurveTo(...pt(10, 84), ...pt(2, 78));
      ctx.stroke();
      // Center spine / core energy axis
      ctx.beginPath();
      ctx.setLineDash([3, 4]);
      ctx.moveTo(...pt(0, 52)); ctx.lineTo(...pt(0, 144));
      ctx.stroke();
      ctx.setLineDash([]);

      // 4. Head & Neck (sculpted jawline + cranium)
      ctx.beginPath();
      ctx.moveTo(...pt(-7.5, 45)); ctx.lineTo(...pt(-7, 36));
      ctx.lineTo(...pt(7, 36)); ctx.lineTo(...pt(7.5, 45));
      ctx.closePath();
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(...pt(0, 22), 13.5 * sc, 16.5 * sc, 0, 0, Math.PI * 2);
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.strokeStyle = rimStroke;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Brain circadian glow inside cranium
      const brainCol = (sleep.ghrelinRiskPct || 0) >= 20 ? 'rgba(244, 79, 109,' : 'rgba(139, 133, 255,';
      const brGrad = ctx.createRadialGradient(...pt(0, 18), 1, ...pt(0, 18), 12 * sc);
      brGrad.addColorStop(0, brainCol + (activeSpot === 'brain' ? '0.88)' : '0.45)'));
      brGrad.addColorStop(1, brainCol + '0)');
      ctx.fillStyle = brGrad;
      ctx.beginPath();
      ctx.arc(...pt(0, 18), 12 * sc, 0, Math.PI * 2);
      ctx.fill();

      // 5. Visceral Adipose Thermal Core (morphs from fiery crimson/amber to calm jade!)
      const viscRx = (10 + fatT * 19) * sc;
      const viscRy = (9 + fatT * 15) * sc;
      const [vx, vy] = pt(0, 114);
      const vR = Math.round(lerp(16, 244, fatT));
      const vG = Math.round(lerp(217, 79, fatT));
      const vB = Math.round(lerp(152, 109, fatT));
      const vPulse = 0.85 + Math.sin(t * 2.4) * 0.15;
      const vGrad = ctx.createRadialGradient(vx, vy, 2, vx, vy, Math.max(viscRx, viscRy) * 1.25);
      vGrad.addColorStop(0, `rgba(${vR},${vG},${vB},${(0.72 * vPulse).toFixed(2)})`);
      vGrad.addColorStop(0.55, `rgba(${vR},${vG},${vB},${(0.24 * vPulse).toFixed(2)})`);
      vGrad.addColorStop(1, `rgba(${vR},${vG},${vB},0)`);
      ctx.fillStyle = vGrad;
      ctx.beginPath();
      ctx.ellipse(vx, vy, viscRx * 1.2, viscRy * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();

      // 6. Anatomical Beating Heart + Vascular Pulse Ripple
      const [hx, hy] = pt(7.5, 76);
      const hScale = 1 + heartPulse * 0.24;
      const hGlow = ctx.createRadialGradient(hx, hy, 1, hx, hy, 16 * sc * hScale);
      hGlow.addColorStop(0, `rgba(244, 79, 109, ${(0.62 + heartPulse * 0.35).toFixed(2)})`);
      hGlow.addColorStop(1, 'rgba(244, 79, 109, 0)');
      ctx.fillStyle = hGlow;
      ctx.beginPath();
      ctx.arc(hx, hy, 16 * sc * hScale, 0, Math.PI * 2);
      ctx.fill();

      // Expanding pulse ring on each R-spike
      if (beatPhase < 0.55) {
        const ringP = beatPhase / 0.55;
        ctx.strokeStyle = `rgba(244, 79, 109, ${((1 - ringP) * 0.65).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(hx, hy, (6 + ringP * 22) * sc, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Crisp heart glyph
      ctx.save();
      ctx.translate(hx, hy);
      ctx.scale(hScale * sc * 0.95, hScale * sc * 0.95);
      ctx.fillStyle = '#F44F6D';
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.bezierCurveTo(-7, -1, -7, -7, -3, -7);
      ctx.bezierCurveTo(-1, -7, 0, -5, 0, -4);
      ctx.bezierCurveTo(0, -5, 1, -7, 3, -7);
      ctx.bezierCurveTo(7, -7, 7, -1, 0, 4);
      ctx.fill();
      ctx.restore();

      // 7. Sweeping Volumetric Biometric Laser Scanner Beam
      const scanP = (Math.sin(t * 1.15 - Math.PI / 2) + 1) / 2;
      const scanY = topPad + (14 + scanP * 224) * sc;
      const scanGrad = ctx.createLinearGradient(cx - 72 * sc, scanY, cx + 72 * sc, scanY);
      scanGrad.addColorStop(0, 'rgba(16, 217, 152, 0)');
      scanGrad.addColorStop(0.5, 'rgba(16, 217, 152, 0.85)');
      scanGrad.addColorStop(1, 'rgba(16, 217, 152, 0)');
      ctx.fillStyle = scanGrad;
      ctx.fillRect(cx - 72 * sc, scanY - 1, 144 * sc, 2);
      const scanTrail = ctx.createLinearGradient(0, scanY - 16, 0, scanY);
      scanTrail.addColorStop(0, 'rgba(16, 217, 152, 0)');
      scanTrail.addColorStop(1, 'rgba(16, 217, 152, 0.12)');
      ctx.fillStyle = scanTrail;
      ctx.fillRect(cx - 58 * sc, scanY - 16, 116 * sc, 16);

      ctx.restore();

      // 8. Telemetry HUD Callouts (Clean Swiss-Instrument Alignment)
      const bmi = simKg / ((heightCm / 100) ** 2);
      const estFat = Math.max(12, baseFatPct - (currentKg - simKg) * 0.58);
      const estVisc = Math.max(4, Math.round(visceralBase - (currentKg - simKg) * 0.35));
      const lost = currentKg - simKg;
      const weeks = lost > 0.2 ? Math.ceil(lost / Math.max(0.25, weeklyRate)) : 0;

      ctx.save();
      ctx.font = '700 11.5px "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif';
      // Left top: HR & BMI
      ctx.textAlign = 'left';
      ctx.fillStyle = '#F44F6D';
      ctx.fillText(`♥ ${hr} BPM`, 12, 34);
      ctx.fillStyle = '#92A0B5';
      ctx.font = '600 10.5px "IBM Plex Sans Thai", sans-serif';
      ctx.fillText(`BMI ${bmi.toFixed(1)}`, 12, 49);

      // Left mid: Visceral & Fat %
      ctx.font = '700 11.5px "IBM Plex Sans Thai", sans-serif';
      ctx.fillStyle = estVisc >= 13 ? '#F44F6D' : estVisc >= 10 ? '#F5B041' : '#10D998';
      ctx.fillText(`ไขมันพุง Lv.${estVisc}`, 12, 134);
      ctx.fillStyle = '#92A0B5';
      ctx.font = '600 10.5px "IBM Plex Sans Thai", sans-serif';
      ctx.fillText(`ไขมัน ~${estFat.toFixed(1)}%`, 12, 149);

      // Right top: Weight & status
      ctx.textAlign = 'right';
      ctx.font = '800 15px "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif';
      ctx.fillStyle = '#10D998';
      ctx.fillText(`${simKg.toFixed(1)} กก.`, w - 12, 36);
      ctx.font = '600 10.5px "IBM Plex Sans Thai", sans-serif';
      ctx.fillStyle = '#92A0B5';
      ctx.fillText(Math.abs(simKg - currentKg) < 0.3 ? 'น้ำหนักปัจจุบัน' : (simKg <= goalKg + 0.3 ? '🏆 ถึงเป้าหมาย' : `ลด −${lost.toFixed(1)} กก.`), w - 12, 51);

      // Right bottom: Muscle & ETA
      ctx.font = '700 11.5px "IBM Plex Sans Thai", sans-serif';
      ctx.fillStyle = '#38BDF8';
      ctx.fillText(`กล้ามเนื้อ ${muscleKg} กก.`, w - 12, 200);
      ctx.fillStyle = '#92A0B5';
      ctx.font = '600 10.5px "IBM Plex Sans Thai", sans-serif';
      ctx.fillText(weeks > 0 ? `ราว ${weeks} สัปดาห์` : `เป้า ${goalKg} กก.`, w - 12, 215);

      // 9. Live Scrolling PQRST ECG Oscilloscope Strip at bottom
      const ecgTop = h - 54;
      const ecgH = 42;
      const ecgMid = ecgTop + ecgH * 0.62;
      ctx.fillStyle = 'rgba(6, 9, 15, 0.72)';
      ctx.beginPath();
      ctx.roundRect(10, ecgTop, w - 20, ecgH, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Faint grid baseline
      ctx.strokeStyle = 'rgba(16, 217, 152, 0.10)';
      ctx.beginPath();
      ctx.moveTo(16, ecgMid); ctx.lineTo(w - 16, ecgMid);
      ctx.stroke();

      // Scrolling PQRST trace with phosphor fade
      const padX = 18, traceW = w - 36;
      const beatsVisible = 2.4;
      const gradEcg = ctx.createLinearGradient(padX, 0, padX + traceW, 0);
      gradEcg.addColorStop(0, 'rgba(16, 217, 152, 0.12)');
      gradEcg.addColorStop(0.7, 'rgba(16, 217, 152, 0.85)');
      gradEcg.addColorStop(1, '#6EE7B7');
      ctx.strokeStyle = gradEcg;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      const steps = 120;
      let lastX = padX, lastY = ecgMid;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = padX + u * traceW;
        const ph = (((t / beatPeriod) - (1 - u) * beatsVisible) % 1 + 1) % 1;
        const y = ecgMid - ecgSample(ph) * (ecgH * 0.46);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        lastX = x; lastY = y;
      }
      ctx.stroke();

      // Leading phosphor dot
      ctx.fillStyle = '#6EE7B7';
      ctx.beginPath();
      ctx.arc(lastX, lastY, 2.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(146, 160, 181, 0.75)';
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`LIVE ECG · ${hr} BPM`, 18, ecgTop + 13);
      ctx.restore();
    });

    slider.addEventListener('input', () => {
      simKg = Number(slider.value);
      syncReadout();
      if (isReducedMotion()) loop.redraw();
    });

    playBtn.addEventListener('click', () => {
      if (simAnimRaf) {
        cancelAnimationFrame(simAnimRaf);
        simAnimRaf = null;
        playBtn.textContent = `▶ จำลองสู่เป้า ${goalKg} กก.`;
        return;
      }
      if (simKg <= goalKg + 0.5) {
        simKg = currentKg;
        slider.value = currentKg;
        syncReadout();
        playBtn.textContent = `▶ จำลองสู่เป้า ${goalKg} กก.`;
        if (isReducedMotion()) loop.redraw();
        return;
      }
      const from = simKg;
      const to = goalKg;
      const startTs = performance.now();
      const dur = 2800;
      playBtn.textContent = '⏸ กำลังจำลอง…';
      function step(now) {
        const p = Math.min(1, (now - startTs) / dur);
        const eased = 1 - ((1 - p) ** 3);
        simKg = from + (to - from) * eased;
        slider.value = simKg.toFixed(1);
        syncReadout();
        if (isReducedMotion()) loop.redraw();
        if (p < 1) simAnimRaf = requestAnimationFrame(step);
        else { simAnimRaf = null; playBtn.textContent = `↺ กลับค่าปัจจุบัน (${currentKg.toFixed(1)} กก.)`; }
      }
      simAnimRaf = requestAnimationFrame(step);
    });

    registerCleanup(el, () => {
      if (simAnimRaf) cancelAnimationFrame(simAnimRaf);
      loop.stop();
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. CIRCADIAN BIOLOGICAL CLOCK + LIVE 24H HORMONE CURVES
  // ═══════════════════════════════════════════════════════════════════════════
  function renderCircadianDial(el, sleep = {}, circadian = null) {
    injectStyles();
    if (!el) return;
    cleanupElement(el);

    const uid = 'circ_' + Math.random().toString(36).slice(2, 7);
    const curves = (circadian && Array.isArray(circadian.curves24h) && circadian.curves24h.length === 24)
      ? circadian.curves24h
      : Array.from({ length: 24 }, (_, h) => {
          const melD = Math.min(Math.abs(h - 2.5), 24 - Math.abs(h - 2.5));
          const insD = Math.min(Math.abs(h - 11), 24 - Math.abs(h - 11));
          const mel = Math.round(clamp(100 * Math.exp(-(melD * melD) / 14), 5, 96));
          const ins = Math.round(clamp(22 + 74 * Math.exp(-(insD * insD) / 28) - (mel > 40 ? 18 : 0), 14, 95));
          const ghr = Math.round(clamp(20 + 46 * Math.exp(-((h - 19) ** 2) / 10) + ((h >= 21 || h <= 3) ? (sleep.ghrelinRiskPct || 15) : 0), 14, 98));
          const fat = Math.round(clamp(28 + 64 * Math.exp(-((Math.min(Math.abs(h - 5), 24 - Math.abs(h - 5))) ** 2) / 22), 20, 95));
          return { hour: h, melatonin: mel, insulinSensitivity: ins, ghrelin: ghr, fatOxidation: fat };
        });

    const phaseTitle = circadian?.phaseTitle || 'วงจรนาฬิกาชีวภาพ 24 ชม.';
    const phaseAdvice = circadian?.phaseAdvice || 'เข้านอนก่อน 23:30 น. และปิดครัวก่อนนอน 3 ชม. ช่วยลดฮอร์โมนหิว Ghrelin และเร่งเผาไขมันช่องท้องครับ';
    const phaseCol = circadian?.phaseColor || '#10D998';
    const kitchenClose = circadian?.windows?.kitchenCloseHm || '20:30';
    const targetBed = circadian?.windows?.targetBedHm || '23:30';
    const eatStart = circadian?.windows?.firstMealHm || '10:30';

    el.innerHTML = `
      <div class="wb-circ-grid wb-anim">
        <canvas id="${uid}_dial" data-w="220" data-h="220" style="width:220px;height:220px;display:block;" role="img" aria-label="นาฬิกาชีวภาพ 24 ชั่วโมง"></canvas>
        <div class="wb-hormone-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span style="font-size:12.5px;font-weight:700;color:${phaseCol};">● ${esc(phaseTitle)}</span>
            <span style="font-size:11px;color:#92A0B5;">ปิดครัว ${esc(kitchenClose)} · นอน ${esc(targetBed)}</span>
          </div>
          <div style="font-size:12px;color:#CBD5E1;line-height:1.5;">${esc(phaseAdvice)}</div>
          <canvas id="${uid}_wave" class="wb-hormone-canvas" data-w="340" data-h="138" role="img" aria-label="กราฟฮอร์โมนเผาผลาญและความหิว 24 ชั่วโมง"></canvas>
          <div class="wb-legend-row">
            <span><i class="wb-legend-dot" style="background:#10D998;"></i>ความไวอินซูลิน</span>
            <span><i class="wb-legend-dot" style="background:#F44F6D;"></i>ฮอร์โมนหิว Ghrelin (+${sleep.ghrelinRiskPct ?? 0}%)</span>
            <span><i class="wb-legend-dot" style="background:#8B85FF;"></i>เมลาโทนิน</span>
            <span><i class="wb-legend-dot" style="background:#38BDF8;"></i>เผาผลาญไขมัน</span>
          </div>
          <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:11.5px;color:#92A0B5;padding:7px 10px;border-radius:10px;background:rgba(6,9,15,0.58);border:1px solid rgba(148,163,184,0.12);">
            <span>หนี้นอน 7 วัน: <b style="color:${(sleep.sleepDebtHours7d || 0) > 8 ? '#F44F6D' : '#F5B041'}">${sleep.sleepDebtHours7d ?? 0} ชม.</b></span>
            <span>คืนล่าสุด: <b style="color:#F4F2EC">${sleep.latestNight ? `${(sleep.latestNight.mainMin / 60).toFixed(1)} ชม. (${sleep.latestNight.bedtimeHm}–${sleep.latestNight.wakeHm})` : 'รอซิงก์'}</b></span>
          </div>
        </div>
      </div>`;

    const dialCv = el.querySelector(`#${uid}_dial`);
    const waveCv = el.querySelector(`#${uid}_wave`);

    const hmToH = (hm, def) => {
      const m = String(hm || '').match(/^(\d{2}):(\d{2})$/);
      return m ? Number(m[1]) + Number(m[2]) / 60 : def;
    };
    const eatStartH = hmToH(eatStart, 10.5);
    const eatEndH = hmToH(kitchenClose, 20.5);
    const bedStartH = hmToH(targetBed, 23.0);
    const nights = (sleep.nights7d || []).slice(0, 6);

    const dialLoop = startCanvasLoop(el, dialCv, (ctx, w, h, t) => {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      const toRad = (hour24) => ((hour24 / 24) * Math.PI * 2) - Math.PI / 2;

      // Subtle glass face
      const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, 98);
      bg.addColorStop(0, 'rgba(18, 27, 43, 0.92)');
      bg.addColorStop(1, 'rgba(6, 9, 15, 0.96)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx, cy, 94, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Optimal Fat-Burn Sleep Zone (22:30 - 06:30)
      ctx.strokeStyle = 'rgba(139, 133, 255, 0.34)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, 88, toRad(22.5), toRad(6.5));
      ctx.stroke();

      // Optimal eTRE Eating Window arc
      ctx.strokeStyle = 'rgba(16, 217, 152, 0.34)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 88, toRad(eatStartH), toRad(eatEndH));
      ctx.stroke();

      // Real 7-night sleep arcs
      nights.forEach((n, i) => {
        const r = 76 - i * 6.8;
        const col = n.isVeryLate ? '#F44F6D' : n.isLate ? '#F5B041' : '#8B85FF';
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.92 - i * 0.11;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, toRad(n.bedtimeHour24), toRad(n.wakeHour24));
        ctx.stroke();
      });
      ctx.globalAlpha = 1;

      // Hour ticks + sun/moon labels
      ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let hr = 0; hr < 24; hr += 3) {
        const a = toRad(hr);
        ctx.fillStyle = hr % 6 === 0 ? '#92A0B5' : 'rgba(146,160,181,0.4)';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * 95, cy + Math.sin(a) * 95, hr % 6 === 0 ? 1.8 : 1.1, 0, Math.PI * 2);
        ctx.fill();
        if (hr === 0 || hr === 6 || hr === 12 || hr === 18) {
          ctx.fillStyle = hr === 12 ? '#F5B041' : hr === 0 ? '#8B85FF' : '#92A0B5';
          const lbl = hr === 0 ? '00' : hr === 6 ? '06' : hr === 12 ? '12' : '18';
          ctx.fillText(lbl, cx + Math.cos(a) * 104, cy + Math.sin(a) * 104);
        }
      }

      // Live Bangkok current time hand + pulsing beacon
      const nowBkk = new Date(Date.now() + 7 * 3600000);
      const nowH = nowBkk.getUTCHours() + nowBkk.getUTCMinutes() / 60;
      const na = toRad(nowH);
      const nx = cx + Math.cos(na) * 88;
      const ny = cy + Math.sin(na) * 88;

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy); ctx.lineTo(nx, ny);
      ctx.stroke();
      ctx.setLineDash([]);

      const pulse = 4.2 + Math.sin(t * 3.2) * 1.4;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.beginPath();
      ctx.arc(nx, ny, pulse + 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(nx, ny, 4, 0, Math.PI * 2);
      ctx.fill();

      // Center precision readout
      ctx.fillStyle = '#0C121D';
      ctx.beginPath();
      ctx.arc(cx, cy, 31, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#92A0B5';
      ctx.font = '600 9px "IBM Plex Sans Thai", sans-serif';
      ctx.fillText('นอนเฉลี่ย', cx, cy - 11);
      ctx.fillStyle = (sleep.ghrelinRiskPct || 0) >= 20 ? '#F44F6D' : (sleep.ghrelinRiskPct || 0) >= 10 ? '#F5B041' : '#10D998';
      ctx.font = '800 14.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(sleep.avgBedtimeHm || '—', cx, cy + 3);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '600 9px "IBM Plex Sans Thai", sans-serif';
      ctx.fillText(`หิว +${sleep.ghrelinRiskPct ?? 0}%`, cx, cy + 16);
    });

    const waveLoop = startCanvasLoop(el, waveCv, (ctx, w, h, t) => {
      ctx.clearRect(0, 0, w, h);
      const padL = 20, padR = 20, padT = 14, padB = 22;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;
      const xOf = (hr) => padL + (hr / 23) * plotW;
      const yOf = (val) => padT + (1 - clamp(val, 0, 100) / 100) * plotH;

      // Subtle eating window tint
      ctx.fillStyle = 'rgba(16, 217, 152, 0.06)';
      ctx.fillRect(xOf(eatStartH), padT, Math.max(4, xOf(eatEndH) - xOf(eatStartH)), plotH);

      // Subtle grid lines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
      ctx.lineWidth = 1;
      for (const hr of [0, 6, 12, 18, 23]) {
        const x = xOf(hr);
        ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
      }

      // Draw smooth hormone splines
      const series = [
        ['fatOxidation', '#38BDF8', 1.4, 0.55],
        ['melatonin', '#8B85FF', 1.6, 0.72],
        ['insulinSensitivity', '#10D998', 2.0, 0.92],
        ['ghrelin', '#F44F6D', 2.0, 0.90],
      ];
      for (const [key, col, lw, alpha] of series) {
        ctx.save();
        ctx.strokeStyle = col;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = lw;
        ctx.beginPath();
        curves.forEach((c, i) => {
          const x = xOf(c.hour);
          const waveAnim = Math.sin(t * 1.4 + i * 0.45) * 0.9;
          const y = yOf(c[key] + waveAnim);
          if (i === 0) ctx.moveTo(x, y);
          else {
            const px = xOf(curves[i - 1].hour);
            const py = yOf(curves[i - 1][key] + Math.sin(t * 1.4 + (i - 1) * 0.45) * 0.9);
            ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          }
        });
        ctx.stroke();
        ctx.restore();
      }

      // Live NOW cursor
      const nowBkk = new Date(Date.now() + 7 * 3600000);
      const nowH = clamp(nowBkk.getUTCHours() + nowBkk.getUTCMinutes() / 60, 0, 23);
      const nx = xOf(nowH);
      ctx.strokeStyle = 'rgba(244, 242, 236, 0.78)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(nx, padT); ctx.lineTo(nx, padT + plotH); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#F4F2EC';
      ctx.beginPath(); ctx.arc(nx, padT + 4, 3, 0, Math.PI * 2); ctx.fill();

      // X-axis hour labels
      ctx.fillStyle = '#92A0B5';
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      for (const hr of [0, 6, 12, 18, 23]) {
        ctx.fillText(hr === 23 ? '24:00' : `${String(hr).padStart(2, '0')}:00`, xOf(hr), h - 7);
      }
    });

    registerCleanup(el, () => { dialLoop.stop(); waveLoop.stop(); });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. REAL-TIME 2D SPRING-WAVE FLUID PHYSICS HYDRATION VESSEL
  // ═══════════════════════════════════════════════════════════════════════════
  function renderLiquidWater(el, { ml = 0, targetMl = 3000, compact = false, onSplash = null } = {}) {
    injectStyles();
    if (!el) return;
    cleanupElement(el);

    const pct = clamp(Math.round((ml / Math.max(1, targetMl)) * 100), 0, 100);
    const w = compact ? 84 : 112;
    const h = compact ? 114 : 148;
    el.innerHTML = `<canvas class="wb-anim" data-w="${w}" data-h="${h}" style="width:${w}px;height:${h}px;display:block;cursor:pointer;" role="img" aria-label="แก้วน้ำดื่ม ${pct}%" title="แตะที่แก้วเพื่อทดสอบคลื่นน้ำ"></canvas>`;
    const canvas = el.querySelector('canvas');

    // 20-column spring wave simulation + rising bubbles + splash droplets
    const COLS = 20;
    const heights = new Float32Array(COLS);
    const velocities = new Float32Array(COLS);
    const bubbles = Array.from({ length: 10 }, (_, i) => ({
      x: 0.24 + Math.random() * 0.52,
      y: Math.random(),
      r: 1.1 + Math.random() * 1.8,
      spd: 0.16 + Math.random() * 0.22,
      ph: i * 1.3,
    }));
    const drops = [];

    function triggerSplash(strength = 8) {
      const mid = Math.floor(COLS / 2);
      for (let i = mid - 3; i <= mid + 3; i++) {
        if (i >= 0 && i < COLS) velocities[i] -= strength * (1 - Math.abs(i - mid) / 4);
      }
      for (let k = 0; k < 6; k++) {
        drops.push({
          x: w * (0.35 + Math.random() * 0.3),
          y: h * (0.86 - (pct / 100) * 0.72),
          vx: (Math.random() - 0.5) * 2.2,
          vy: -2.2 - Math.random() * 2.2,
          life: 1,
        });
      }
    }

    if (pct > 0) triggerSplash(4.5);
    canvas.addEventListener('click', () => {
      triggerSplash(9);
      if (typeof onSplash === 'function') onSplash();
    });

    const loop = startCanvasLoop(el, canvas, (ctx, cw, ch, t) => {
      ctx.clearRect(0, 0, cw, ch);

      // Update spring physics
      const k = 0.045, damp = 0.93;
      for (let i = 0; i < COLS; i++) {
        velocities[i] += -k * heights[i];
        velocities[i] *= damp;
        heights[i] += velocities[i];
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < COLS; i++) {
          if (i > 0) velocities[i - 1] += 0.14 * (heights[i] - heights[i - 1]);
          if (i < COLS - 1) velocities[i + 1] += 0.14 * (heights[i] - heights[i + 1]);
        }
      }

      // Vessel geometry
      const topL = cw * 0.14, topR = cw * 0.86, topY = ch * 0.08;
      const botL = cw * 0.22, botR = cw * 0.78, botY = ch * 0.91;

      function glassPath() {
        ctx.beginPath();
        ctx.moveTo(topL, topY);
        ctx.lineTo(topR, topY);
        ctx.lineTo(botR + 2, botY - 6);
        ctx.quadraticCurveTo(botR + 1, botY, botR - 6, botY);
        ctx.lineTo(botL + 6, botY);
        ctx.quadraticCurveTo(botL - 1, botY, botL - 2, botY - 6);
        ctx.closePath();
      }

      // Dark tinted glass interior
      glassPath();
      ctx.fillStyle = 'rgba(12, 20, 34, 0.82)';
      ctx.fill();

      // Clip fluid inside glass
      ctx.save();
      glassPath();
      ctx.clip();

      const fluidH = (botY - topY - 10) * (pct / 100);
      const baseSurfY = botY - fluidH;

      if (pct > 0) {
        // Back translucent wave layer
        ctx.beginPath();
        ctx.moveTo(0, ch);
        for (let i = 0; i < COLS; i++) {
          const u = i / (COLS - 1);
          const x = u * cw;
          const y = baseSurfY - 2 + Math.sin(t * 2.1 + u * 5.2 + 1.4) * 2.5 + heights[i] * 0.5;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(cw, ch);
        ctx.closePath();
        ctx.fillStyle = 'rgba(14, 165, 233, 0.42)';
        ctx.fill();

        // Front main luminous fluid layer
        const grad = ctx.createLinearGradient(0, baseSurfY - 6, 0, botY);
        grad.addColorStop(0, 'rgba(56, 189, 248, 0.94)');
        grad.addColorStop(0.45, 'rgba(14, 165, 233, 0.88)');
        grad.addColorStop(1, 'rgba(3, 105, 161, 0.94)');
        ctx.beginPath();
        ctx.moveTo(0, ch);
        for (let i = 0; i < COLS; i++) {
          const u = i / (COLS - 1);
          const x = u * cw;
          const y = baseSurfY + Math.sin(t * 2.8 - u * 4.8) * 2.4 + heights[i];
          ctx.lineTo(x, y);
        }
        ctx.lineTo(cw, ch);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        // Bright meniscus specular edge on top of water
        ctx.beginPath();
        for (let i = 0; i < COLS; i++) {
          const u = i / (COLS - 1);
          const x = u * cw;
          const y = baseSurfY + Math.sin(t * 2.8 - u * 4.8) * 2.4 + heights[i];
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Buoyant micro-bubbles
        for (const b of bubbles) {
          b.y -= b.spd * 0.016;
          if (b.y < 0) b.y = 1;
          const by = baseSurfY + 4 + b.y * Math.max(4, fluidH - 8);
          const bx = b.x * cw + Math.sin(t * 3 + b.ph) * 2.4;
          if (by > baseSurfY + 3 && by < botY - 3) {
            ctx.fillStyle = 'rgba(224, 242, 254, 0.55)';
            ctx.beginPath();
            ctx.arc(bx, by, b.r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Splash droplets
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.x += d.vx; d.y += d.vy; d.vy += 0.16; d.life -= 0.04;
        if (d.life <= 0) { drops.splice(i, 1); continue; }
        ctx.fillStyle = `rgba(186, 230, 253, ${d.life.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Glass outline + specular refraction highlight + graduation ticks
      glassPath();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(topL + 8, topY + 12);
      ctx.lineTo(botL + 6, botY - 14);
      ctx.stroke();

      // Measurement ticks (25%, 50%, 75%)
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 1.1;
      for (const f of [0.25, 0.5, 0.75]) {
        const ty = botY - (botY - topY - 10) * f;
        const rx = lerp(botR, topR, f) - 2;
        ctx.beginPath();
        ctx.moveTo(rx - 6, ty); ctx.lineTo(rx, ty);
        ctx.stroke();
      }

      // Crisp centered percentage
      ctx.fillStyle = '#F4F2EC';
      ctx.font = `800 ${compact ? 15 : 18}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 6;
      ctx.fillText(`${pct}%`, cw / 2, ch * 0.54);
      ctx.shadowBlur = 0;
    });

    registerCleanup(el, () => loop.stop());
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. ANIMATED FAT-LOSS JOURNEY TRACK (With 4x Knee-Relief Milestone)
  // ═══════════════════════════════════════════════════════════════════════════
  function renderJourneyTrack(el, { startKg = 104, currentKg = 103.2, goalKg = 80 } = {}) {
    injectStyles();
    if (!el) return;
    cleanupElement(el);

    const pct = clamp((startKg - currentKg) / Math.max(0.5, startKg - goalKg), 0, 1);
    el.innerHTML = `<canvas class="wb-anim" data-w="540" data-h="96" style="width:100%;height:96px;display:block;" role="img" aria-label="เส้นทางลดน้ำหนักสู่เป้าหมาย ${goalKg} กก."></canvas>`;
    const canvas = el.querySelector('canvas');

    const loop = startCanvasLoop(el, canvas, (ctx, w, h, t) => {
      ctx.clearRect(0, 0, w, h);
      const x0 = 36, x1 = w - 36, yTrack = 56;
      const posX = x0 + pct * (x1 - x0);

      // Base track
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(x0, yTrack); ctx.lineTo(x1, yTrack); ctx.stroke();

      // Active gradient progress track
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, '#10D998');
      g.addColorStop(1, '#38BDF8');
      ctx.strokeStyle = g;
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(x0, yTrack); ctx.lineTo(Math.max(x0 + 2, posX), yTrack); ctx.stroke();

      // Milestones
      const stops = [0, 0.25, 0.5, 0.75, 1];
      ctx.font = '700 11px "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif';
      ctx.textAlign = 'center';
      stops.forEach((p) => {
        const x = x0 + p * (x1 - x0);
        const kg = (startKg - p * (startKg - goalKg)).toFixed(0);
        const done = pct >= p - 0.01;
        const isGoal = p === 1;
        ctx.fillStyle = done ? '#10D998' : '#121B2B';
        ctx.strokeStyle = isGoal ? '#F5B041' : (done ? '#6EE7B7' : '#64748B');
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, yTrack, isGoal ? 7.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isGoal ? '#F5B041' : (done ? '#F4F2EC' : '#92A0B5');
        ctx.fillText(`${isGoal ? '🏆 ' : ''}${kg} กก.`, x, yTrack + 22);
      });

      // Pulsing current position beacon + smooth pill
      const bob = Math.sin(t * 3.2) * 2.2;
      const haloR = 11 + Math.sin(t * 2.8) * 3;
      ctx.fillStyle = 'rgba(16, 217, 152, 0.25)';
      ctx.beginPath(); ctx.arc(posX, yTrack, haloR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#10D998';
      ctx.beginPath(); ctx.arc(posX, yTrack, 6, 0, Math.PI * 2); ctx.fill();

      const tagX = clamp(posX, 42, w - 42);
      const tagY = yTrack - 32 + bob;
      ctx.fillStyle = '#10D998';
      ctx.beginPath();
      ctx.roundRect(tagX - 30, tagY - 11, 60, 21, 10);
      ctx.fill();
      ctx.fillStyle = '#031A12';
      ctx.font = '800 11px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`${currentKg.toFixed(1)} กก.`, tagX, tagY + 3.5);
    });

    registerCleanup(el, () => loop.stop());
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. REALISTIC ARTICULATED BIOMECHANICAL EXERCISE STUDIO (18 KNEE-SAFE MOVES)
  // ═══════════════════════════════════════════════════════════════════════════
  // Smooth anatomical tapered limb painter with joint caps and studio shading
  function drawLimb(ctx, x1, y1, x2, y2, r1, r2, color, highlight = true) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const nx = -dy / len, ny = dx / len;

    ctx.save();
    const grad = ctx.createLinearGradient(x1 + nx * r1, y1 + ny * r1, x1 - nx * r1, y1 - ny * r1);
    grad.addColorStop(0, highlight ? '#FFFFFF33' : color);
    grad.addColorStop(0.32, color);
    grad.addColorStop(1, '#08101C');

    ctx.beginPath();
    ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
    ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
    ctx.arc(x2, y2, r2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
    ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
    ctx.arc(x1, y1, r1, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (highlight) {
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.42;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMuscleGlow(ctx, x, y, rx, ry, angle, intensity) {
    if (intensity <= 0.05) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, Math.max(rx, ry));
    g.addColorStop(0, `rgba(16, 217, 152, ${(0.72 * intensity).toFixed(2)})`);
    g.addColorStop(0.55, `rgba(56, 189, 248, ${(0.28 * intensity).toFixed(2)})`);
    g.addColorStop(1, 'rgba(16, 217, 152, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Forward-kinematics articulated human rig painter in 320x200 virtual studio coords
  function drawArticulatedExercise(ctx, w, h, animKey, t, { showBreathHud = true } = {}) {
    ctx.clearRect(0, 0, w, h);
    const sx = w / 320, sy = h / 200;
    const sc = Math.min(sx, sy);
    const ox = (w - 320 * sc) / 2;
    const oy = (h - 200 * sc) / 2;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Subtle studio floor perspective grid & ground plane
    const floorY = 172;
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, 200);
    floorGrad.addColorStop(0, 'rgba(30, 41, 59, 0.55)');
    floorGrad.addColorStop(1, 'rgba(6, 9, 15, 0.95)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, floorY, 320, 28);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(18, floorY); ctx.lineTo(302, floorY); ctx.stroke();

    // Normalized kinematic rep phase p in [0, 1] with realistic slow eccentric -> brief hold -> crisp concentric
    const cycleDur = animKey === 'farmer_carry' ? 1.4 : (animKey === 'incline_plank' || animKey === 'side_plank' ? 3.0 : 3.8);
    const cyc = (t % cycleDur) / cycleDur;
    let p; // 0 = start/up, 1 = bottom/peak contraction
    let phaseTxt = 'เตรียมท่า';
    let breathTxt = 'หายใจเข้า';
    if (animKey === 'incline_plank' || animKey === 'side_plank') {
      p = 0.5 + 0.5 * Math.sin(t * 2.2);
      phaseTxt = 'เกร็งแกนกลางนิ่ง';
      breathTxt = Math.sin(t * 1.6) > 0 ? 'หายใจเข้าลึก' : 'เป่าออกช้าๆ';
    } else if (animKey === 'farmer_carry') {
      p = cyc;
      phaseTxt = 'เดินมั่นคง ยืดอก';
      breathTxt = 'หายใจสม่ำเสมอ';
    } else {
      if (cyc < 0.44) {
        p = smoothstep(cyc / 0.44);
        phaseTxt = 'ลงช้าคุมจังหวะ';
        breathTxt = 'หายใจเข้า';
      } else if (cyc < 0.58) {
        p = 1;
        phaseTxt = 'ค้างเกร็งกล้ามเนื้อ';
        breathTxt = 'คุมแกนกลาง';
      } else if (cyc < 0.88) {
        p = 1 - smoothstep((cyc - 0.58) / 0.30);
        phaseTxt = 'ออกแรงดันขึ้น';
        breathTxt = 'เป่าลมออก';
      } else {
        p = 0;
        phaseTxt = 'ยืนตรงตั้งหลัก';
        breathTxt = 'เตรียมรอบถัดไป';
      }
    }

    // Palette for realistic athletic figure (distinct near/far limbs for 3D depth)
    const C_SKIN = '#E6EEF8';
    const C_TORSO = '#DCE8F5';
    const C_NEAR = '#10D998';
    const C_FAR = '#566C8A';
    const C_SHIN = '#94A3B8';
    const C_SHOE = '#38BDF8';
    const C_PROP = '#1E293B';
    const C_PROP_EDGE = '#64748B';

    function drawHead(x, y, ang = 0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      const hg = ctx.createRadialGradient(-3, -4, 2, 0, 0, 12);
      hg.addColorStop(0, '#FFFFFF');
      hg.addColorStop(0.7, '#CBD5E1');
      hg.addColorStop(1, '#64748B');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.ellipse(0, 0, 9.5, 11, 0, 0, Math.PI * 2); ctx.fill();
      // Subtle visor/eye line indicating facing direction
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(4, -2); ctx.lineTo(9, -2); ctx.stroke();
      ctx.restore();
    }

    function drawShadow(cx, rx) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath(); ctx.ellipse(cx, floorY + 2, rx, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    }

    function drawMat() {
      ctx.fillStyle = '#152236';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(44, floorY - 5, 232, 6, 3); ctx.fill(); ctx.stroke();
    }

    function drawJoint(x, y, col = '#6EE7B7') {
      ctx.fillStyle = '#06090F';
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.stroke();
    }

    function drawPropPack(x, y, ang = 0) {
      ctx.save();
      ctx.translate(x, y); ctx.rotate(ang);
      ctx.fillStyle = '#F5B041';
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-10, -14, 20, 28, 6); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#78350F';
      ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(6, -4); ctx.stroke();
      ctx.restore();
    }

    // ── Per-Exercise Articulated Kinematics ──
    switch (animKey) {
      case 'chair_squat':
      case 'goblet_squat':
      case 'backpack_squat': {
        const hasBottle = animKey === 'goblet_squat';
        const hasPack = animKey === 'backpack_squat';
        // Sturdy chair behind athlete
        ctx.fillStyle = C_PROP; ctx.strokeStyle = C_PROP_EDGE; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.roundRect(78, 118, 48, 8, 3); ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(82, 126); ctx.lineTo(82, floorY);
        ctx.moveTo(122, 126); ctx.lineTo(122, floorY);
        ctx.moveTo(82, 118); ctx.lineTo(78, 68);
        ctx.stroke();

        // Kinematics: ankle fixed, knee tracks safely slightly forward, hip drops back toward chair!
        const ankle = [174, floorY - 4];
        const knee = [lerp(172, 182, p), lerp(132, 134, p)];
        const hip = [lerp(168, 124, p), lerp(96, 118, p)];
        const sh = [lerp(170, 144, p), lerp(52, 74, p)];
        const head = [sh[0] + 4, sh[1] - 16];
        const elbow = hasBottle ? [sh[0] + 18, sh[1] + 18] : [lerp(sh[0] + 6, sh[0] + 24, p), lerp(sh[1] + 22, sh[1] + 8, p)];
        const wrist = hasBottle ? [sh[0] + 28, sh[1] + 8] : [lerp(sh[0] + 10, sh[0] + 48, p), lerp(sh[1] + 42, sh[1] + 6, p)];

        drawShadow(168, 34);
        // Far leg
        drawLimb(ctx, hip[0] - 5, hip[1], knee[0] - 5, knee[1], 7.5, 5.5, C_FAR, false);
        drawLimb(ctx, knee[0] - 5, knee[1], ankle[0] - 6, ankle[1], 5.2, 4, C_FAR, false);
        // Active Muscle Glow (Quads & Glutes)
        drawMuscleGlow(ctx, (hip[0] + knee[0]) / 2, (hip[1] + knee[1]) / 2, 24, 14, Math.atan2(knee[1] - hip[1], knee[0] - hip[0]), 0.35 + p * 0.65);
        // Near leg
        drawLimb(ctx, knee[0], knee[1], ankle[0], ankle[1], 6, 4.2, C_SHIN);
        drawLimb(ctx, ankle[0] - 2, ankle[1], ankle[0] + 15, ankle[1], 4.2, 3.4, C_SHOE);
        drawLimb(ctx, hip[0], hip[1], knee[0], knee[1], 8.5, 6.2, C_NEAR);
        // Backpack on back if Phase 3
        if (hasPack) drawPropPack(sh[0] - 16, sh[1] + 18, Math.atan2(hip[1] - sh[1], hip[0] - sh[0]) - Math.PI / 2);
        // Torso & Head
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 10, 11.5, C_TORSO);
        drawHead(head[0], head[1], lerp(0, 0.16, p));
        // Near arm
        drawLimb(ctx, sh[0], sh[1] + 3, elbow[0], elbow[1], 5.5, 4.5, C_NEAR);
        drawLimb(ctx, elbow[0], elbow[1], wrist[0], wrist[1], 4.5, 3.6, C_SKIN);
        if (hasBottle) {
          ctx.fillStyle = '#38BDF8'; ctx.strokeStyle = '#BAE6FD'; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.roundRect(wrist[0] - 6, wrist[1] - 12, 12, 22, 4); ctx.fill(); ctx.stroke();
        }
        // Safe knee alignment vertical guide
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)'; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(ankle[0] + 14, 112); ctx.lineTo(ankle[0] + 14, floorY); ctx.stroke();
        ctx.setLineDash([]);
        drawJoint(knee[0], knee[1], '#38BDF8');
        break;
      }

      case 'wall_pushup': {
        // Textured wall
        ctx.fillStyle = '#1E293B'; ctx.strokeStyle = '#64748B'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.roundRect(236, 22, 18, floorY - 22, 4); ctx.fill(); ctx.stroke();

        const foot = [126, floorY - 4];
        const ang = lerp(-1.20, -0.94, p);
        const knee = [foot[0] + Math.cos(ang) * 44, foot[1] + Math.sin(ang) * 44];
        const hip = [foot[0] + Math.cos(ang) * 86, foot[1] + Math.sin(ang) * 86];
        const sh = [foot[0] + Math.cos(ang) * 134, foot[1] + Math.sin(ang) * 134];
        const head = [sh[0] + Math.cos(ang) * 18, sh[1] + Math.sin(ang) * 18];
        const hand = [235, 68];
        const elbow = [lerp((sh[0] + hand[0]) / 2, sh[0] + 12, p), lerp((sh[1] + hand[1]) / 2 + 5, sh[1] + 22, p)];

        drawShadow(146, 34);
        drawMuscleGlow(ctx, sh[0] + 8, sh[1] + 6, 22, 16, 0.3, 0.3 + p * 0.7);
        drawLimb(ctx, foot[0], foot[1], knee[0], knee[1], 5, 6.2, C_SHIN);
        drawLimb(ctx, knee[0], knee[1], hip[0], hip[1], 6.4, 8, C_FAR);
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 9.5, 11, C_TORSO);
        drawHead(head[0], head[1], ang + Math.PI / 2);
        drawLimb(ctx, sh[0], sh[1] + 3, elbow[0], elbow[1], 5.6, 4.6, C_NEAR);
        drawLimb(ctx, elbow[0], elbow[1], hand[0], hand[1], 4.6, 3.8, C_SKIN);
        drawJoint(elbow[0], elbow[1]);
        break;
      }

      case 'incline_pushup':
      case 'floor_pushup': {
        const isFloor = animKey === 'floor_pushup';
        if (!isFloor) {
          ctx.fillStyle = C_PROP; ctx.strokeStyle = C_PROP_EDGE; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.roundRect(216, 108, 60, floorY - 108, 6); ctx.fill(); ctx.stroke();
        } else {
          drawMat();
        }
        const foot = [72, floorY - 6];
        const ang = isFloor ? lerp(-0.34, -0.10, p) : lerp(-0.62, -0.36, p);
        const knee = [foot[0] + Math.cos(ang) * 48, foot[1] + Math.sin(ang) * 48];
        const hip = [foot[0] + Math.cos(ang) * 96, foot[1] + Math.sin(ang) * 96];
        const sh = [foot[0] + Math.cos(ang) * 148, foot[1] + Math.sin(ang) * 148];
        const head = [sh[0] + Math.cos(ang) * 18, sh[1] + Math.sin(ang) * 18];
        const hand = isFloor ? [216, floorY - 6] : [228, 108];
        const elbow = [lerp((sh[0] + hand[0]) / 2 - 4, sh[0] - 18, p), lerp((sh[1] + hand[1]) / 2, sh[1] + 12, p)];

        drawShadow(152, 68);
        drawMuscleGlow(ctx, sh[0] - 6, sh[1] + 8, 24, 16, ang, 0.35 + p * 0.65);
        drawLimb(ctx, foot[0], foot[1], knee[0], knee[1], 4.8, 6, C_SHIN);
        drawLimb(ctx, knee[0], knee[1], hip[0], hip[1], 6.4, 8.2, C_FAR);
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 9.5, 11, C_TORSO);
        drawHead(head[0], head[1], ang);
        drawLimb(ctx, sh[0], sh[1] + 4, elbow[0], elbow[1], 5.8, 4.8, C_NEAR);
        drawLimb(ctx, elbow[0], elbow[1], hand[0], hand[1], 4.8, 3.8, C_SKIN);
        drawJoint(elbow[0], elbow[1]);
        break;
      }

      case 'glute_bridge':
      case 'single_leg_bridge': {
        const single = animKey === 'single_leg_bridge';
        drawMat();
        const head = [72, floorY - 14];
        const sh = [96, floorY - 12];
        const hip = [lerp(156, 158, p), lerp(floorY - 12, floorY - 46, p)];
        const knee = [lerp(196, 200, p), lerp(floorY - 46, floorY - 58, p)];
        const foot = [214, floorY - 6];

        drawShadow(145, 76);
        drawMuscleGlow(ctx, hip[0], hip[1], 24, 18, -0.2, 0.25 + p * 0.75);
        // Extended elevated leg for Single-Leg Bridge
        if (single) {
          const extFoot = [hip[0] + 74, hip[1] - 40];
          drawLimb(ctx, hip[0], hip[1], (hip[0] + extFoot[0]) / 2, (hip[1] + extFoot[1]) / 2, 7.2, 5.5, '#38BDF8');
          drawLimb(ctx, (hip[0] + extFoot[0]) / 2, (hip[1] + extFoot[1]) / 2, extFoot[0], extFoot[1], 5.2, 4, '#38BDF8');
        }
        drawLimb(ctx, sh[0], sh[1], hip[0], hip[1], 10.5, 9.5, C_TORSO);
        drawHead(head[0], head[1], -0.15);
        drawLimb(ctx, hip[0], hip[1], knee[0], knee[1], 8.5, 6.2, C_NEAR);
        drawLimb(ctx, knee[0], knee[1], foot[0], foot[1], 6, 4.4, C_SHIN);
        drawLimb(ctx, foot[0] - 2, foot[1], foot[0] + 14, foot[1], 4.2, 3.4, C_SHOE);
        // Stabilizing arm flat on mat
        drawLimb(ctx, sh[0] + 6, sh[1] + 2, sh[0] + 54, floorY - 8, 5, 3.8, C_FAR);
        drawJoint(hip[0], hip[1], '#10D998');
        break;
      }

      case 'bent_row':
      case 'backpack_row':
      case 'one_arm_row': {
        // Support table
        ctx.fillStyle = C_PROP; ctx.strokeStyle = C_PROP_EDGE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(212, 108, 54, floorY - 108, 6); ctx.fill(); ctx.stroke();

        const footA = [108, floorY - 4], footB = [140, floorY - 4];
        const kneeA = [118, 134], kneeB = [148, 136];
        const hip = [126, 98];
        const sh = [184, 72];
        const head = [202, 62];
        // Bracing arm on table
        const braceHand = [224, 108];
        // Pulling arm + weight
        const elbow = [lerp(178, 152, p), lerp(108, 66, p)];
        const hand = [lerp(176, 166, p), lerp(136, 96, p)];

        drawShadow(128, 38);
        drawMuscleGlow(ctx, (hip[0] + sh[0]) / 2 + 8, (hip[1] + sh[1]) / 2 - 4, 24, 15, -0.42, 0.28 + p * 0.72);
        // Far leg + bracing arm
        drawLimb(ctx, hip[0] + 6, hip[1], kneeB[0], kneeB[1], 7.5, 5.5, C_FAR, false);
        drawLimb(ctx, kneeB[0], kneeB[1], footB[0], footB[1], 5.5, 4.2, C_FAR, false);
        drawLimb(ctx, sh[0], sh[1] + 4, braceHand[0], braceHand[1], 5.2, 4, C_FAR, false);
        // Near leg + torso + head
        drawLimb(ctx, hip[0], hip[1], kneeA[0], kneeA[1], 8.2, 6, C_SHIN);
        drawLimb(ctx, kneeA[0], kneeA[1], footA[0], footA[1], 5.8, 4.2, C_SHIN);
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 10, 11.2, C_TORSO);
        drawHead(head[0], head[1], 0.35);
        // Pulling arm & Backpack
        drawPropPack(hand[0], hand[1] + 14, 0.08);
        drawLimb(ctx, sh[0] - 4, sh[1] + 4, elbow[0], elbow[1], 5.8, 4.8, C_NEAR);
        drawLimb(ctx, elbow[0], elbow[1], hand[0], hand[1], 4.8, 3.8, C_SKIN);
        drawJoint(elbow[0], elbow[1]);
        break;
      }

      case 'dead_bug': {
        drawMat();
        const head = [76, floorY - 14];
        const sh = [104, floorY - 12];
        const hip = [174, floorY - 12];

        // Opposite arm extends overhead while opposite leg extends long
        const armAng = lerp(-Math.PI / 2, -Math.PI + 0.22, p);
        const elbow = [sh[0] + Math.cos(armAng) * 26, sh[1] + Math.sin(armAng) * 26];
        const hand = [elbow[0] + Math.cos(armAng) * 24, elbow[1] + Math.sin(armAng) * 24];

        const thighAng = lerp(-Math.PI / 2, -0.22, p);
        const knee = [hip[0] + Math.cos(thighAng) * 38, hip[1] + Math.sin(thighAng) * 38];
        const shinAng = lerp(0, -0.18, p);
        const foot = [knee[0] + Math.cos(shinAng) * 36, knee[1] + Math.sin(shinAng) * 36];

        drawShadow(146, 70);
        drawMuscleGlow(ctx, (sh[0] + hip[0]) / 2, floorY - 18, 30, 15, 0, 0.4 + p * 0.6);
        // Static opposite limbs at 90/90 tabletop
        drawLimb(ctx, sh[0], sh[1], sh[0], sh[1] - 42, 5, 3.8, C_FAR, false);
        drawLimb(ctx, hip[0], hip[1], hip[0], hip[1] - 36, 7.5, 5.8, C_FAR, false);
        drawLimb(ctx, hip[0], hip[1] - 36, hip[0] + 34, hip[1] - 36, 5.5, 4.2, C_FAR, false);
        // Torso & Head
        drawLimb(ctx, sh[0], sh[1], hip[0], hip[1], 10.5, 9.8, C_TORSO);
        drawHead(head[0], head[1], -0.15);
        // Active extending arm & leg
        drawLimb(ctx, sh[0], sh[1], elbow[0], elbow[1], 5.6, 4.6, C_NEAR);
        drawLimb(ctx, elbow[0], elbow[1], hand[0], hand[1], 4.6, 3.6, C_SKIN);
        drawLimb(ctx, hip[0], hip[1], knee[0], knee[1], 8.2, 6, '#38BDF8');
        drawLimb(ctx, knee[0], knee[1], foot[0], foot[1], 5.8, 4.2, '#38BDF8');
        break;
      }

      case 'farmer_carry': {
        const sw = Math.sin(p * Math.PI * 2);
        const bob = Math.abs(Math.cos(p * Math.PI * 2)) * -3.5;
        const hip = [160, 102 + bob];
        const sh = [160, 56 + bob];
        const head = [160, 38 + bob];

        const legA = [hip[0] + sw * 22, floorY - 4 - Math.max(0, -sw) * 5];
        const legB = [hip[0] - sw * 22, floorY - 4 - Math.max(0, sw) * 5];
        const kneeA = [(hip[0] + legA[0]) / 2 + 5, (hip[1] + legA[1]) / 2];
        const kneeB = [(hip[0] + legB[0]) / 2 + 5, (hip[1] + legB[1]) / 2];

        drawShadow(160, 32);
        drawMuscleGlow(ctx, 160, 82 + bob, 20, 26, 0, 0.55);
        // Far leg
        drawLimb(ctx, hip[0], hip[1], kneeB[0], kneeB[1], 7.5, 5.8, C_FAR, false);
        drawLimb(ctx, kneeB[0], kneeB[1], legB[0], legB[1], 5.6, 4.2, C_FAR, false);
        // Near leg
        drawLimb(ctx, hip[0], hip[1], kneeA[0], kneeA[1], 8.2, 6.2, C_NEAR);
        drawLimb(ctx, kneeA[0], kneeA[1], legA[0], legA[1], 6, 4.2, C_SHIN);
        drawLimb(ctx, legA[0] - 2, legA[1], legA[0] + 13, legA[1], 4, 3.2, C_SHOE);
        // Upright torso & head
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 10.5, 12, C_TORSO);
        drawHead(head[0], head[1], 0);
        // Loaded arms holding heavy water jugs
        drawLimb(ctx, sh[0] + 2, sh[1] + 4, sh[0] + 2, sh[1] + 54, 5.6, 4.4, C_NEAR);
        ctx.fillStyle = '#38BDF8'; ctx.strokeStyle = '#BAE6FD'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.roundRect(sh[0] - 7, sh[1] + 52, 18, 26, 5); ctx.fill(); ctx.stroke();
        break;
      }

      case 'step_up': {
        // Low knee-safe step platform (18cm)
        ctx.fillStyle = C_PROP; ctx.strokeStyle = C_PROP_EDGE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(166, 138, 76, floorY - 138, 5); ctx.fill(); ctx.stroke();

        const leadFoot = [194, 136];
        const trailFoot = [lerp(130, 182, p), lerp(floorY - 4, 136, p)];
        const hip = [lerp(144, 188, p), lerp(100, 68, p)];
        const sh = [hip[0] + lerp(10, 2, p), hip[1] - 44];
        const head = [sh[0] + 3, sh[1] - 16];
        const leadKnee = [lerp(186, 192, p), lerp(104, 102, p)];
        const trailKnee = [(hip[0] + trailFoot[0]) / 2 + 6, (hip[1] + trailFoot[1]) / 2];

        drawShadow(144, 30);
        drawMuscleGlow(ctx, (hip[0] + leadKnee[0]) / 2, (hip[1] + leadKnee[1]) / 2, 22, 14, 0.3, 0.35 + p * 0.65);
        drawLimb(ctx, hip[0], hip[1], trailKnee[0], trailKnee[1], 7.4, 5.6, C_FAR, false);
        drawLimb(ctx, trailKnee[0], trailKnee[1], trailFoot[0], trailFoot[1], 5.4, 4, C_FAR, false);
        drawLimb(ctx, hip[0], hip[1], leadKnee[0], leadKnee[1], 8.4, 6.2, C_NEAR);
        drawLimb(ctx, leadKnee[0], leadKnee[1], leadFoot[0], leadFoot[1], 6, 4.2, C_SHIN);
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 10, 11.2, C_TORSO);
        drawHead(head[0], head[1], lerp(0.14, 0, p));
        drawLimb(ctx, sh[0], sh[1] + 4, sh[0] + 10, sh[1] + 32, 5.4, 4.2, C_SKIN);
        drawJoint(leadKnee[0], leadKnee[1], '#38BDF8');
        break;
      }

      case 'incline_plank':
      case 'side_plank': {
        const isSide = animKey === 'side_plank';
        if (!isSide) {
          ctx.fillStyle = C_PROP; ctx.strokeStyle = C_PROP_EDGE; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.roundRect(216, 104, 58, floorY - 104, 6); ctx.fill(); ctx.stroke();
        } else {
          drawMat();
        }
        const foot = [72, floorY - 7];
        const sh = isSide ? [204, floorY - 52] : [206, 90];
        const hip = [(foot[0] + sh[0]) / 2, (foot[1] + sh[1]) / 2 - 2 + Math.sin(t * 2) * 1.2];
        const head = [sh[0] + 18, sh[1] - 9];
        const hand = isSide ? [200, floorY - 8] : [224, 106];

        drawShadow(146, 68);
        drawMuscleGlow(ctx, hip[0] + 8, hip[1] - 2, 34, 16, Math.atan2(sh[1] - foot[1], sh[0] - foot[0]), 0.45 + p * 0.55);
        drawLimb(ctx, foot[0], foot[1], hip[0], hip[1], 5.6, 8.2, C_SHIN);
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 9.5, 11, C_TORSO);
        drawHead(head[0], head[1], -0.22);
        drawLimb(ctx, sh[0], sh[1] + 3, hand[0], hand[1], 5.8, 4.4, C_NEAR);
        if (isSide) {
          drawLimb(ctx, sh[0] - 4, sh[1] - 4, sh[0] - 12, sh[1] - 40, 5, 3.8, '#38BDF8');
        }
        break;
      }

      case 'rdl': {
        const foot = [154, floorY - 4];
        const knee = [158, 134];
        const hip = [lerp(156, 134, p), lerp(96, 98, p)];
        const hingeAng = lerp(-Math.PI / 2, -0.14, p);
        const sh = [hip[0] + Math.cos(hingeAng) * 48, hip[1] + Math.sin(hingeAng) * 48];
        const head = [sh[0] + Math.cos(hingeAng) * 16, sh[1] + Math.sin(hingeAng) * 16];
        const hand = [sh[0] + lerp(4, 2, p), sh[1] + 44];

        drawShadow(154, 30);
        // Active Hamstrings & Glutes glow!
        drawMuscleGlow(ctx, (hip[0] + knee[0]) / 2 - 4, (hip[1] + knee[1]) / 2, 22, 14, 1.3, 0.3 + p * 0.7);
        drawLimb(ctx, foot[0], foot[1], knee[0], knee[1], 4.6, 6, C_SHIN);
        drawLimb(ctx, knee[0], knee[1], hip[0], hip[1], 6.4, 8.5, C_NEAR);
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 10, 11.2, C_TORSO);
        drawHead(head[0], head[1], hingeAng + Math.PI / 2);
        drawPropPack(hand[0], hand[1] + 10, 0);
        drawLimb(ctx, sh[0], sh[1] + 3, hand[0], hand[1], 5.6, 4.2, C_SKIN);
        drawJoint(hip[0], hip[1], '#F5B041');
        break;
      }

      case 'reverse_lunge': {
        // Chair for balance support on right
        ctx.strokeStyle = C_PROP_EDGE; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(222, floorY); ctx.lineTo(222, 86);
        ctx.moveTo(222, 122); ctx.lineTo(250, 122); ctx.lineTo(250, floorY);
        ctx.stroke();

        const frontFoot = [174, floorY - 4];
        const backFoot = [lerp(160, 102, p), floorY - 4];
        const hip = [lerp(166, 146, p), lerp(96, 122, p)];
        const sh = [hip[0] + 4, hip[1] - 46];
        const head = [sh[0] + 2, sh[1] - 16];
        const frontKnee = [lerp(170, 176, p), lerp(134, 134, p)];
        const backKnee = [lerp(160, 128, p), lerp(134, 160, p)];
        const balanceHand = [222, 92];

        drawShadow(156, 44);
        drawMuscleGlow(ctx, (hip[0] + frontKnee[0]) / 2, (hip[1] + frontKnee[1]) / 2, 22, 14, 0.4, 0.35 + p * 0.65);
        // Back leg stepping back
        drawLimb(ctx, hip[0], hip[1], backKnee[0], backKnee[1], 7.4, 5.8, '#38BDF8', false);
        drawLimb(ctx, backKnee[0], backKnee[1], backFoot[0], backFoot[1], 5.6, 4, '#38BDF8', false);
        // Front stabilizing leg
        drawLimb(ctx, hip[0], hip[1], frontKnee[0], frontKnee[1], 8.4, 6.2, C_NEAR);
        drawLimb(ctx, frontKnee[0], frontKnee[1], frontFoot[0], frontFoot[1], 6, 4.2, C_SHIN);
        drawLimb(ctx, frontFoot[0] - 2, frontFoot[1], frontFoot[0] + 14, frontFoot[1], 4, 3.2, C_SHOE);
        // Upright torso & support arm
        drawLimb(ctx, hip[0], hip[1], sh[0], sh[1], 10, 11.2, C_TORSO);
        drawHead(head[0], head[1], 0);
        drawLimb(ctx, sh[0] + 3, sh[1] + 4, balanceHand[0], balanceHand[1], 5.2, 4, C_SKIN);
        drawJoint(frontKnee[0], frontKnee[1], '#38BDF8');
        break;
      }

      default: {
        ctx.fillStyle = 'rgba(16, 217, 152, 0.25)';
        ctx.beginPath(); ctx.arc(160, 100, 26 + p * 8, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Live Breathing Phase Ring & Cue HUD (bottom-left of hero stage)
    if (showBreathHud) {
      const bx = 26, by = 184;
      const bCol = breathTxt.includes('เป่า') ? '#38BDF8' : '#10D998';
      ctx.fillStyle = 'rgba(6, 9, 15, 0.78)';
      ctx.beginPath(); ctx.roundRect(10, 174, 146, 20, 10); ctx.fill();
      ctx.fillStyle = bCol;
      ctx.beginPath(); ctx.arc(22, 184, 3.5 + p * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 9.5px "IBM Plex Sans Thai", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${breathTxt} · ${phaseTxt}`, 31, 184.5);
    }

    ctx.restore();
  }

  // Mount full interactive Canvas exercise stage (with 0.5x / 1x / Pause controls)
  function mountExerciseStage(el, animKey, { badge = '', tempo = '', interactive = true, showBreathHud = true } = {}) {
    injectStyles();
    if (!el) return;
    cleanupElement(el);

    const uid = 'ex_' + Math.random().toString(36).slice(2, 7);
    let speed = 1.0;
    let paused = false;
    let accumT = 0;
    let lastRealT = 0;

    el.innerHTML = `
      <div class="wb-ex-stage wb-anim">
        ${badge ? `<span class="wb-ex-badge">${esc(badge)}</span>` : ''}
        ${interactive ? `
          <div class="wb-ex-ctrl-bar">
            <button type="button" class="wb-ex-ctrl-btn" data-spd="0.5">0.5×</button>
            <button type="button" class="wb-ex-ctrl-btn on" data-spd="1">1×</button>
            <button type="button" class="wb-ex-ctrl-btn" data-pause>⏸</button>
          </div>` : ''}
        <canvas id="${uid}_cv" data-w="360" data-h="225" aria-label="แอนิเมชันสาธิตท่าออกกำลังกาย"></canvas>
        ${tempo ? `<span class="wb-ex-tempo">⏱ ${esc(tempo)}</span>` : ''}
      </div>`;

    const canvas = el.querySelector(`#${uid}_cv`);
    const loop = startCanvasLoop(el, canvas, (ctx, w, h, elapsed) => {
      const dt = Math.min(0.1, Math.max(0, elapsed - lastRealT));
      lastRealT = elapsed;
      if (!paused) accumT += dt * speed;
      drawArticulatedExercise(ctx, w, h, animKey, accumT, { showBreathHud });
    });

    if (interactive) {
      el.querySelectorAll('[data-spd]').forEach((b) => b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        speed = Number(b.dataset.spd) || 1;
        paused = false;
        el.querySelectorAll('[data-spd]').forEach((x) => x.classList.toggle('on', x === b));
        const pb = el.querySelector('[data-pause]');
        if (pb) { pb.textContent = '⏸'; pb.classList.remove('on'); }
      }));
      const pb = el.querySelector('[data-pause]');
      pb?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        paused = !paused;
        pb.textContent = paused ? '▶' : '⏸';
        pb.classList.toggle('on', paused);
      });
    }

    registerCleanup(el, () => loop.stop());
  }

  // Backward-compatible string API: returns container markup and auto-hydrates canvases via microtask!
  function renderExerciseSvg(animKey, { badge = '', tempo = '', interactive = false } = {}) {
    injectStyles();
    const uid = 'exm_' + Math.random().toString(36).slice(2, 8);
    setTimeout(() => {
      const host = document.getElementById(uid);
      if (host) mountExerciseStage(host, animKey, { badge, tempo, interactive, showBreathHud: interactive });
    }, 0);
    return `<div id="${uid}" class="wb-ex-auto-host" data-ex-key="${esc(animKey)}"></div>`;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 7. CRAVING SOS: FLUID AURORA BREATHING + CBT-OB URGE-SURFING OCEAN WAVE
  // ═══════════════════════════════════════════════════════════════════════════
  function mountCravingBreathing(el, { onComplete = null, protocol = null } = {}) {
    injectStyles();
    if (!el) return () => {};
    cleanupElement(el);

    const pr = protocol || { key: '4-7-8', inhaleSec: 4, holdSec: 7, exhaleSec: 8, hold2Sec: 0, rounds: 3 };
    const INH = Math.max(2, Number(pr.inhaleSec) || 4);
    const HLD = Math.max(0, Number(pr.holdSec) || 0);
    const EXH = Math.max(2, Number(pr.exhaleSec) || 6);
    const HLD2 = Math.max(0, Number(pr.hold2Sec) || 0);
    const DOUBLE_INH = !!pr.doubleInhale;
    const CYCLE = INH + HLD + EXH + HLD2;
    const TOTAL_ROUNDS = Math.max(1, Math.min(8, Number(pr.rounds) || 3));
    const protoLabel = pr.key || `${INH}-${HLD}-${EXH}${HLD2 ? '-' + HLD2 : ''}`;
    const totalSec = CYCLE * TOTAL_ROUNDS;

    let mode = 'breath'; // 'breath' | 'urge_surf'
    let running = false;
    let startTs = 0;

    // Keep screen awake automatically while SOS breathing / Urge Surfing is open
    global.WahidWakeLock?.acquire('sos_breathing', 'หิวดึก SOS หายใจตาม');

    const awakePillHtml = global.WahidWakeLock
      ? global.WahidWakeLock.renderPillHtml({ label: '☀️ จอเปิดค้างอัตโนมัติ (ไม่ดับระหว่างหายใจ)' })
      : '';

    el.innerHTML = `
      <div class="wb-anim" style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:4px 0;">
        <div class="wb-sos-tabs">
          <button type="button" class="wb-sos-tab active" data-sos-mode="breath">🫧 หายใจบำบัด (${esc(protoLabel)})</button>
          <button type="button" class="wb-sos-tab" data-sos-mode="urge_surf">🌊 Urge Surfing (โต้คลื่นหิว)</button>
        </div>
        <div style="position:relative;width:230px;height:210px;display:grid;place-items:center;border-radius:22px;overflow:hidden;">
          <canvas data-w="230" data-h="210" style="width:230px;height:210px;display:block;border-radius:22px;"></canvas>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;pointer-events:none;padding:12px;">
            <b data-phase style="font-size:16px;color:#F4F2EC;text-shadow:0 2px 8px rgba(0,0,0,0.8);">พร้อมเริ่มเบรกหิว</b>
            <span data-count style="font-size:32px;font-weight:800;color:#10D998;font-variant-numeric:tabular-nums;text-shadow:0 2px 10px rgba(0,0,0,0.8);">${INH}</span>
            <small data-round style="font-size:11.5px;color:#CBD5E1;max-width:170px;">รอบ 1 / ${TOTAL_ROUNDS}</small>
          </div>
        </div>
        <button type="button" data-toggle class="wb-sim-btn" style="padding:8px 18px;font-size:13px;">▶ เริ่มหายใจ ${totalSec} วินาที</button>
        ${awakePillHtml}
      </div>`;

    const canvas = el.querySelector('canvas');
    const phaseEl = el.querySelector('[data-phase]');
    const countEl = el.querySelector('[data-count]');
    const roundEl = el.querySelector('[data-round]');
    const btn = el.querySelector('[data-toggle]');

    // Ambient orbital particles
    const motes = Array.from({ length: 28 }, (_, i) => ({
      ang: (i / 28) * Math.PI * 2,
      rad: 0.72 + (i % 5) * 0.08,
      spd: 0.25 + (i % 4) * 0.12,
      sz: 1.4 + (i % 3) * 0.8,
    }));

    function drawBreathScene(ctx, w, h, elapsed, scale, phaseColor) {
      const cx = w / 2, cy = h / 2;
      const baseR = 36 + scale * 46;

      // Soft multi-layer aurora halo
      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.2, cx, cy, baseR * 1.45);
      halo.addColorStop(0, phaseColor + '55');
      halo.addColorStop(0.55, phaseColor + '1A');
      halo.addColorStop(1, 'rgba(6, 9, 15, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(cx, cy, baseR * 1.45, 0, Math.PI * 2); ctx.fill();

      // Organic breathing fluid petal rings
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(elapsed * 0.16);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.ellipse(0, -baseR * 0.34, baseR * 0.36, baseR * 0.56, 0, 0, Math.PI * 2);
        ctx.fillStyle = phaseColor + '16';
        ctx.strokeStyle = phaseColor + '66';
        ctx.lineWidth = 1.4;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Floating luminous motes expanding/contracting with breath
      for (const m of motes) {
        const a = m.ang + elapsed * m.spd;
        const r = baseR * m.rad * 1.18;
        ctx.fillStyle = phaseColor + 'AA';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, m.sz, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp inner obsidian core
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(40, baseR * 0.68), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(6, 9, 15, 0.74)';
      ctx.fill();
      ctx.strokeStyle = phaseColor;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    function drawUrgeWaveScene(ctx, w, h, elapsed, progress) {
      // Craving wave curve: rises 0..0.35, crests 0.35..0.55, gently subsides 0.55..1.0
      const intensity = progress < 0.38
        ? smoothstep(progress / 0.38)
        : progress < 0.55
          ? 1.0
          : 1.0 - smoothstep((progress - 0.55) / 0.45) * 0.82;
      const amp = 14 + intensity * 38;
      const midY = h * 0.64;

      // Translucent moonlit sky glow
      const sky = ctx.createRadialGradient(w * 0.5, h * 0.35, 10, w * 0.5, h * 0.35, 100);
      sky.addColorStop(0, intensity > 0.7 ? 'rgba(245, 176, 65, 0.25)' : 'rgba(56, 189, 248, 0.24)');
      sky.addColorStop(1, 'rgba(6, 9, 15, 0)');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // 3 layered rolling ocean waves
      const layers = [
        { col: 'rgba(139, 133, 255, 0.22)', spd: 1.3, freq: 0.025, dy: -8 },
        { col: 'rgba(56, 189, 248, 0.34)', spd: 1.9, freq: 0.032, dy: 0 },
        { col: 'rgba(16, 217, 152, 0.44)', spd: 2.5, freq: 0.038, dy: 10 },
      ];
      layers.forEach((L) => {
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 6) {
          const env = Math.sin((x / w) * Math.PI);
          const y = midY + L.dy - Math.sin(x * L.freq - elapsed * L.spd) * amp * (0.45 + 0.55 * env);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = L.col;
        ctx.fill();
      });

      // Rounded frame mask
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(4, 4, w - 8, h - 8, 22); ctx.stroke();
    }

    const loop = startCanvasLoop(el, canvas, (ctx, w, h, animT) => {
      ctx.clearRect(0, 0, w, h);
      if (mode === 'urge_surf') {
        const SURF_DUR = 90;
        const elapsed = running ? (performance.now() - startTs) / 1000 : 0;
        const p = clamp(elapsed / SURF_DUR, 0, 1);
        drawUrgeWaveScene(ctx, w, h, animT, running ? p : 0.32);
        if (running) {
          const rem = Math.max(0, Math.ceil(SURF_DUR - elapsed));
          countEl.textContent = `${rem}s`;
          if (p < 0.35) {
            phaseEl.textContent = 'คลื่นความอยากกำลังขึ้น';
            roundEl.textContent = 'แค่สังเกตความรู้สึก ไม่ต้องสู้ ไม่ต้องรีบกิน';
            countEl.style.color = '#F5B041';
          } else if (p < 0.6) {
            phaseEl.textContent = 'ยอดคลื่น — อีกนิดจะลงแล้ว';
            roundEl.textContent = 'หายใจช้าๆ ปล่อยให้คลื่นความอยากผ่านไป';
            countEl.style.color = '#38BDF8';
          } else if (p < 1) {
            phaseEl.textContent = 'คลื่นกำลังจางลงแล้ว';
            roundEl.textContent = 'นายท่านชนะสมองส่วนอยากได้แล้วครับ!';
            countEl.style.color = '#10D998';
          } else {
            running = false;
            phaseEl.textContent = 'ชนะคลื่นความอยากสำเร็จ!';
            countEl.textContent = '✓';
            roundEl.textContent = 'ดื่มน้ำเปล่า 1 แก้วเพื่อปิดเกมครับ';
            btn.textContent = '↺ โต้คลื่นอีกรอบ';
            try { navigator.vibrate?.([28, 40, 28]); } catch (_) {}
            if (typeof onComplete === 'function') onComplete();
          }
        }
        return;
      }

      // Breath mode
      if (!running) {
        drawBreathScene(ctx, w, h, animT, 0.36 + Math.sin(animT * 1.4) * 0.08, '#10D998');
        return;
      }
      const elapsed = (performance.now() - startTs) / 1000;
      const roundIdx = Math.floor(elapsed / CYCLE) + 1;
      if (roundIdx > TOTAL_ROUNDS) {
        running = false;
        phaseEl.textContent = 'สงบลงแล้วครับ!';
        countEl.textContent = '✓';
        countEl.style.color = '#10D998';
        roundEl.textContent = 'ความหิวลดลงแล้ว — ดื่มน้ำ 1 แก้วครับ';
        btn.textContent = '↺ หายใจอีกรอบ';
        drawBreathScene(ctx, w, h, animT, 0.55, '#10D998');
        try { navigator.vibrate?.([28, 40, 28]); } catch (_) {}
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      const inCycle = elapsed % CYCLE;
      let scale = 0.25, col = '#10D998', label = 'สูดเข้าช้าๆ', rem = INH;
      if (inCycle < INH) {
        const p = inCycle / INH;
        scale = DOUBLE_INH
          ? (p < 0.65 ? 0.15 + (p / 0.65) * 0.65 : 0.80 + ((p - 0.65) / 0.35) * 0.22)
          : 0.15 + smoothstep(p) * 0.85;
        col = '#10D998';
        label = DOUBLE_INH ? (p < 0.65 ? 'สูดเข้าครั้งที่ 1' : 'สูดเติมอีกนิด!') : 'สูดเข้าช้าๆ';
        rem = Math.ceil(INH - inCycle);
      } else if (inCycle < INH + HLD) {
        scale = 1.0 + Math.sin(inCycle * 3.5) * 0.025;
        col = '#8B85FF';
        label = 'กลั้นนิ่งไว้';
        rem = Math.ceil(INH + HLD - inCycle);
      } else if (inCycle < INH + HLD + EXH) {
        const p = (inCycle - INH - HLD) / EXH;
        scale = 1.0 - smoothstep(p) * 0.85;
        col = '#38BDF8';
        label = 'ผ่อนออกยาวๆ';
        rem = Math.ceil(INH + HLD + EXH - inCycle);
      } else {
        scale = 0.15;
        col = '#F5B041';
        label = 'พักว่างนิ่งๆ';
        rem = Math.ceil(CYCLE - inCycle);
      }

      phaseEl.textContent = label;
      countEl.textContent = String(Math.max(1, rem));
      countEl.style.color = col;
      roundEl.textContent = `รอบ ${roundIdx} / ${TOTAL_ROUNDS} · ${protoLabel}`;
      drawBreathScene(ctx, w, h, animT, scale, col);
    });

    el.querySelectorAll('[data-sos-mode]').forEach((tBtn) => tBtn.addEventListener('click', () => {
      mode = tBtn.dataset.sosMode;
      running = false;
      el.querySelectorAll('[data-sos-mode]').forEach((x) => x.classList.toggle('active', x === tBtn));
      if (mode === 'urge_surf') {
        phaseEl.textContent = 'พร้อมโต้คลื่นความอยาก';
        countEl.textContent = '90s';
        countEl.style.color = '#38BDF8';
        roundEl.textContent = 'ความอยากจะพีคแล้วลดลงเองใน 90 วิ';
        btn.textContent = '▶ เริ่มโต้คลื่น 90 วินาที';
      } else {
        phaseEl.textContent = 'พร้อมเริ่มเบรกหิว';
        countEl.textContent = String(INH);
        countEl.style.color = '#10D998';
        roundEl.textContent = `รอบ 1 / ${TOTAL_ROUNDS}`;
        btn.textContent = `▶ เริ่มหายใจ ${totalSec} วินาที`;
      }
    }));

    btn.addEventListener('click', () => {
      if (running) {
        running = false;
        btn.textContent = mode === 'urge_surf' ? '▶ เริ่มโต้คลื่น 90 วินาที' : `▶ เริ่มหายใจ ${totalSec} วินาที`;
        return;
      }
      running = true;
      startTs = performance.now();
      global.WahidWakeLock?.acquire('sos_breathing', 'หิวดึก SOS หายใจตาม');
      btn.textContent = '⏹ หยุดชั่วคราว';
    });

    const stopFn = () => {
      running = false;
      loop.stop();
      global.WahidWakeLock?.release('sos_breathing');
    };
    registerCleanup(el, stopFn);
    return stopFn;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 8. NIDDK / HALL DYNAMIC WEIGHT TRAJECTORY & MATADOR FORECAST CANVAS
  // ═══════════════════════════════════════════════════════════════════════════
  function renderHallTrajectoryCanvas(el, { weights = [], hallModel = null, goalKg = 80 } = {}) {
    injectStyles();
    if (!el) return;
    cleanupElement(el);

    const cont = hallModel?.projections?.continuousCurve || [];
    const mat = hallModel?.projections?.matadorCurve || [];
    if (!weights.length && !cont.length) {
      el.innerHTML = '<div class="muted" style="font-size:12.5px;">บันทึกน้ำหนักอย่างน้อย 1 ครั้งเพื่อเริ่มแบบจำลอง NIDDK/Hall ครับ</div>';
      return;
    }

    el.innerHTML = `<canvas class="wb-traj-canvas wb-anim" data-w="560" data-h="230" role="img" aria-label="กราฟน้ำหนักจริงเทียบแบบจำลอง NIDDK Hall และ MATADOR"></canvas>`;
    const canvas = el.querySelector('canvas');

    const loop = startCanvasLoop(el, canvas, (ctx, w, h, t) => {
      ctx.clearRect(0, 0, w, h);
      const padL = 44, padR = 16, padT = 18, padB = 28;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      // Combine timeline: past real weights + future projections (up to 24 weeks forward for crisp view)
      const past = (weights || []).slice(-30);
      const futCont = cont.slice(0, 16);
      const futMat = mat.slice(0, 16);

      const allDates = [
        ...past.map((p) => Date.parse(p.date)),
        ...futCont.map((p) => Date.parse(p.date)),
      ].filter(Number.isFinite);
      const tMin = Math.min(...allDates);
      const tMax = Math.max(tMin + 7 * 86400000, ...allDates);

      const allKgs = [
        ...past.flatMap((p) => [p.kg, p.trend]),
        ...futCont.map((p) => p.kg),
        ...futMat.map((p) => p.kg),
        goalKg,
      ].filter(Number.isFinite);
      const yLo = Math.floor(Math.min(...allKgs) - 1.5);
      const yHi = Math.ceil(Math.max(...allKgs) + 1.5);

      const xOf = (dStr) => padL + ((Date.parse(dStr) - tMin) / Math.max(1, tMax - tMin)) * plotW;
      const yOf = (kg) => padT + (1 - (kg - yLo) / Math.max(1, yHi - yLo)) * plotH;

      // Horizontal grid + Y labels
      const step = Math.max(2, Math.round((yHi - yLo) / 5));
      ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let v = Math.ceil(yLo); v <= yHi; v += step) {
        const y = yOf(v);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillStyle = '#64748B';
        ctx.fillText(`${v}`, padL - 7, y);
      }

      // Goal line
      if (goalKg >= yLo && goalKg <= yHi) {
        const gy = yOf(goalKg);
        ctx.strokeStyle = 'rgba(245, 176, 65, 0.7)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#F5B041';
        ctx.textAlign = 'right';
        ctx.fillText(`🏆 เป้า ${goalKg} กก.`, w - padR - 2, gy - 9);
      }

      // Shaded ±0.8kg physiological water/glycogen fluctuation band on past EWMA
      if (past.length >= 2) {
        ctx.fillStyle = 'rgba(16, 217, 152, 0.11)';
        ctx.beginPath();
        past.forEach((p, i) => {
          const x = xOf(p.date), y = yOf(p.trend + 0.8);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        for (let i = past.length - 1; i >= 0; i--) {
          ctx.lineTo(xOf(past[i].date), yOf(past[i].trend - 0.8));
        }
        ctx.closePath();
        ctx.fill();
      }

      // Future Projection 1: Hall Continuous Deficit (cyan dashed)
      if (futCont.length >= 2) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.82)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        futCont.forEach((p, i) => {
          const x = xOf(p.date), y = yOf(p.kg);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Future Projection 2: MATADOR Diet-Break Path (amber dotted)
      if (futMat.length >= 2) {
        ctx.strokeStyle = 'rgba(245, 176, 65, 0.78)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        futMat.forEach((p, i) => {
          const x = xOf(p.date), y = yOf(p.kg);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Past 7-day EWMA True Weight Line (luminous emerald)
      if (past.length >= 1) {
        if (past.length >= 2) {
          ctx.strokeStyle = '#10D998';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          past.forEach((p, i) => {
            const x = xOf(p.date), y = yOf(p.trend);
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
        // Scale dots
        past.forEach((p) => {
          const x = xOf(p.date), y = yOf(p.kg);
          ctx.fillStyle = p.kg > p.trend + 0.2 ? '#F44F6D' : '#10D998';
          ctx.beginPath(); ctx.arc(x, y, 3.6, 0, Math.PI * 2); ctx.fill();
        });
        // Pulsing latest point
        const last = past[past.length - 1];
        const lx = xOf(last.date), ly = yOf(last.trend);
        ctx.fillStyle = `rgba(16, 217, 152, ${(0.28 + Math.sin(t * 3) * 0.14).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(lx, ly, 8.5, 0, Math.PI * 2); ctx.fill();
      }

      // Bottom legend
      ctx.textAlign = 'left';
      ctx.font = '600 9.5px "IBM Plex Sans Thai", sans-serif';
      ctx.fillStyle = '#10D998'; ctx.fillText('● แนวโน้มจริง 7 วัน (EWMA)', padL, h - 9);
      ctx.fillStyle = '#38BDF8'; ctx.fillText('--- พยากรณ์ Hall Dynamic', padL + 150, h - 9);
      ctx.fillStyle = '#F5B041'; ctx.fillText('··· แผนพักไดเอต MATADOR', padL + 292, h - 9);
    });

    registerCleanup(el, () => loop.stop());
  }

  function setAnimationMode(mode = 'full') {
    if (typeof document === 'undefined') return;
    currentAnimMode = ['full', 'subtle', 'reduced'].includes(mode) ? mode : 'full';
    const root = document.documentElement;
    root.classList.remove('wb-anim-subtle', 'wb-anim-reduced');
    if (currentAnimMode === 'subtle') root.classList.add('wb-anim-subtle');
    if (currentAnimMode === 'reduced') root.classList.add('wb-anim-reduced');
  }

  global.WahidBioAnim = {
    version: '3.0',
    renderWahidOrb,
    renderBioTwin,
    renderCircadianDial,
    renderLiquidWater,
    renderJourneyTrack,
    mountExerciseStage,
    renderExerciseSvg,
    mountCravingBreathing,
    renderHallTrajectoryCanvas,
    setAnimationMode,
    cleanupElement,
  };
})(window);
