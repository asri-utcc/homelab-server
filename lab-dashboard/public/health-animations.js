/* health-animations.js — Wahid Bio-OS Interactive SVG & Canvas Animation Engine
 * 100% offline, GPU-accelerated, respects prefers-reduced-motion.
 * Shared across /health (Bio-OS Command Center) and /weight (Mobile Companion).
 */
(function (global) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let stylesInjected = false;
  function injectStyles() {
    if (stylesInjected || typeof document === 'undefined') return;
    stylesInjected = true;
    const css = `
      @keyframes wbScanBeam { 0%,100% { transform: translateY(14px); opacity: .25; } 50% { transform: translateY(236px); opacity: .88; } }
      @keyframes wbHeartBeat { 0%,100% { transform: scale(1); opacity: .88; } 14% { transform: scale(1.26); opacity: 1; } 28% { transform: scale(1.02); opacity: .9; } 42% { transform: scale(1.18); opacity: 1; } 70% { transform: scale(1); opacity: .85; } }
      @keyframes wbSpinSlow { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      @keyframes wbSpinRev { from { transform: rotate(360deg); } to { transform: rotate(0deg); } }
      @keyframes wbOrbBreath { 0%,100% { transform: scale(0.95); opacity: .82; } 50% { transform: scale(1.06); opacity: 1; } }
      @keyframes wbBarWave { 0%,100% { transform: scaleY(0.35); } 50% { transform: scaleY(1); } }
      @keyframes wbWaveSlideA { from { transform: translateX(0); } to { transform: translateX(-120px); } }
      @keyframes wbWaveSlideB { from { transform: translateX(-120px); } to { transform: translateX(0); } }
      @keyframes wbBubbleRise { 0% { transform: translateY(0) scale(0.8); opacity: 0; } 20% { opacity: .75; } 85% { opacity: .45; } 100% { transform: translateY(-74px) scale(1.15); opacity: 0; } }
      @keyframes wbPulseGlow { 0%,100% { opacity: .35; } 50% { opacity: .95; } }
      @keyframes wbStrideBob { 0%,100% { transform: translateY(0px); } 50% { transform: translateY(-3px); } }

      /* Biomechanical Exercise Kinematics (60fps compositor transforms) */
      @keyframes exSquatBody { 0%,15%,100% { transform: translate(0, 0); } 50%,62% { transform: translate(-12px, 24px); } }
      @keyframes exSquatThigh { 0%,15%,100% { transform: rotate(0deg); } 50%,62% { transform: rotate(-56deg); } }
      @keyframes exSquatArm { 0%,15%,100% { transform: rotate(0deg); } 50%,62% { transform: rotate(-64deg); } }

      @keyframes exWallPush { 0%,15%,100% { transform: rotate(0deg); } 50%,62% { transform: rotate(15deg); } }
      @keyframes exWallElbow { 0%,15%,100% { transform: rotate(0deg); } 50%,62% { transform: rotate(-34deg); } }

      @keyframes exBridgeHip { 0%,15%,100% { transform: rotate(0deg); } 48%,68% { transform: rotate(-22deg); } }
      @keyframes exBridgeLeg { 0%,15%,100% { transform: translateY(0); } 48%,68% { transform: translateY(-16px); } }

      @keyframes exRowPull { 0%,15%,100% { transform: translate(0, 0) rotate(0deg); } 50%,64% { transform: translate(-6px, -24px) rotate(-26deg); } }

      @keyframes exDeadBugArm { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(-72deg); } }
      @keyframes exDeadBugLeg { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(46deg); } }

      @keyframes exCarryWalkA { 0%,100% { transform: rotate(-16deg); } 50% { transform: rotate(16deg); } }
      @keyframes exCarryWalkB { 0%,100% { transform: rotate(16deg); } 50% { transform: rotate(-16deg); } }
      @keyframes exCarryBob { 0%,50%,100% { transform: translateY(0); } 25%,75% { transform: translateY(-3px); } }

      @keyframes exStepUp { 0%,15%,100% { transform: translate(0, 0); } 48%,65% { transform: translate(24px, -26px); } }

      @keyframes exPlankCore { 0%,100% { transform: scale(0.95); opacity: .45; } 50% { transform: scale(1.12); opacity: .95; } }

      @keyframes exRdlHinge { 0%,15%,100% { transform: rotate(0deg); } 52%,66% { transform: rotate(56deg); } }
      @keyframes exLungeDrop { 0%,15%,100% { transform: translate(0, 0); } 50%,64% { transform: translate(-8px, 24px); } }
      @keyframes exPushupFloor { 0%,15%,100% { transform: rotate(0deg); } 50%,62% { transform: rotate(17deg); } }

      @media (prefers-reduced-motion: reduce) {
        .wb-anim, .wb-anim * { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; transition-duration: 0.001ms !important; }
      }
      html.wb-anim-reduced .wb-anim, html.wb-anim-reduced .wb-anim * {
        animation-play-state: paused !important; transition-duration: 0.001ms !important;
      }
      html.wb-anim-subtle .wb-anim * {
        animation-timing-function: ease-in-out !important;
        opacity: 0.94;
      }
      .wb-twin-wrap { display: flex; flex-direction: column; align-items: center; gap: 10px; }
      .wb-twin-controls { width: 100%; display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 12px; background: rgba(7,11,16,0.65); border: 1px solid rgba(148,163,184,0.16); }
      .wb-twin-slider { width: 100%; accent-color: #14D498; cursor: pointer; }
      .wb-twin-meta { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: #8E9BAE; font-variant-numeric: tabular-nums; }
      .wb-twin-meta strong { color: #F1EFEA; font-size: 13px; }
      .wb-sim-btn { border: 1px solid rgba(20,212,152,0.42); background: rgba(20,212,152,0.13); color: #6EE7B7; border-radius: 9px; padding: 5px 10px; font-size: 11.5px; font-weight: 700; cursor: pointer; font-family: inherit; }
      .wb-sim-btn:hover { background: rgba(20,212,152,0.22); }
      .wb-ex-stage { position: relative; width: 100%; aspect-ratio: 16 / 10; border-radius: 14px; overflow: hidden; background: radial-gradient(circle at 50% 25%, rgba(20,212,152,0.10), rgba(7,11,16,0.92) 72%); border: 1px solid rgba(148,163,184,0.16); display: grid; place-items: center; }
      .wb-ex-badge { position: absolute; left: 10px; top: 8px; padding: 3px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 700; background: rgba(14,21,32,0.88); color: #6EE7B7; border: 1px solid rgba(20,212,152,0.35); }
      .wb-ex-tempo { position: absolute; right: 10px; bottom: 8px; padding: 3px 9px; border-radius: 8px; font-size: 10.5px; font-weight: 600; background: rgba(14,21,32,0.88); color: #CBD5E1; border: 1px solid rgba(148,163,184,0.2); }
    `;
    const style = document.createElement('style');
    style.id = 'wahid-bio-anim-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ── 1. Wahid AI Core Orb ────────────────────────────────────────────────────
  function renderWahidOrb(el, { status = 'caution', thinking = false, size = 56 } = {}) {
    injectStyles();
    if (!el) return;
    const palette = status === 'optimal'
      ? { a: '#14D498', b: '#22D3EE', glow: 'rgba(20,212,152,0.35)' }
      : status === 'alert'
        ? { a: '#F2546B', b: '#F5A623', glow: 'rgba(242,84,107,0.35)' }
        : { a: '#F5A623', b: '#14D498', glow: 'rgba(245,166,35,0.32)' };
    const speed = thinking ? '2.4s' : '9s';
    const uid = 'orb_' + Math.random().toString(36).slice(2, 7);
    el.innerHTML = `
      <svg class="wb-anim" width="${size}" height="${size}" viewBox="0 0 80 80" aria-hidden="true">
        <defs>
          <radialGradient id="${uid}" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stop-color="${palette.a}" stop-opacity="0.92"/>
            <stop offset="65%" stop-color="${palette.b}" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="#070B10" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <g style="transform-origin:40px 40px;animation:wbSpinSlow ${speed} linear infinite;">
          <circle cx="40" cy="40" r="35" fill="none" stroke="${palette.a}" stroke-opacity="0.4" stroke-width="1.5" stroke-dasharray="14 8 4 8"/>
        </g>
        <g style="transform-origin:40px 40px;animation:wbSpinRev ${thinking ? '3.5s' : '14s'} linear infinite;">
          <circle cx="40" cy="40" r="28" fill="none" stroke="${palette.b}" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="6 10"/>
        </g>
        <circle cx="40" cy="40" r="23" fill="url(#${uid})" style="transform-origin:40px 40px;animation:wbOrbBreath ${thinking ? '1.1s' : '3.4s'} ease-in-out infinite;"/>
        <g fill="#F1EFEA" opacity="0.92">
          ${[26, 33, 40, 47, 54].map((x, i) => {
            const h = [12, 20, 26, 18, 11][i];
            const d = (i * 0.14).toFixed(2);
            return `<rect x="${x - 1.7}" y="${40 - h / 2}" width="3.4" height="${h}" rx="1.7" style="transform-origin:${x}px 40px;animation:wbBarWave ${thinking ? '0.65s' : '1.9s'} ease-in-out ${d}s infinite;"/>`;
          }).join('')}
        </g>
      </svg>`;
  }

  // ── 2. Interactive Holographic Bio-Twin & Transformation Slider ──────────────
  function renderBioTwin(el, opts = {}) {
    injectStyles();
    if (!el) return;
    const currentKg = Number(opts.currentKg) || 103.2;
    const goalKg = Number(opts.goalKg) || 80.0;
    const startKg = Number(opts.startKg) || Math.max(currentKg, 104);
    const heightCm = Number(opts.heightCm) || 172;
    const baseFatPct = opts.fatPct != null ? Number(opts.fatPct) : Math.max(18, Math.min(44, (currentKg / ((heightCm / 100) ** 2)) * 1.08 - 4));
    const muscleKg = opts.muscleKg != null ? Number(opts.muscleKg) : null;
    const visceralBase = opts.visceralFat != null ? Number(opts.visceralFat) : Math.round(Math.max(5, (currentKg - goalKg) * 0.42 + 7));
    const hr = Number(opts.heartRate) || 76;
    const beatSec = (60 / Math.max(48, Math.min(140, hr))).toFixed(2);
    const weeklyRate = Number(opts.targetWeeklyKg) || 0.68;

    const uid = 'bt_' + Math.random().toString(36).slice(2, 7);
    const minSlider = Math.min(goalKg, currentKg - 1);
    const maxSlider = Math.max(currentKg, startKg);

    el.innerHTML = `
      <div class="wb-twin-wrap wb-anim">
        <svg id="${uid}_svg" viewBox="0 0 320 272" width="100%" style="max-width:330px;overflow:visible;" role="img" aria-label="แบบจำลองร่างกาย Bio-Twin และเครื่องสแกนองค์ประกอบร่างกาย">
          <defs>
            <linearGradient id="${uid}_bodyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#14D498" stop-opacity="0.28"/>
              <stop offset="55%" stop-color="#22D3EE" stop-opacity="0.20"/>
              <stop offset="100%" stop-color="#7C83FD" stop-opacity="0.24"/>
            </linearGradient>
            <radialGradient id="${uid}_viscGrad" cx="50%" cy="50%" r="50%">
              <stop id="${uid}_vStop0" offset="0%" stop-color="#F5A623" stop-opacity="0.88"/>
              <stop id="${uid}_vStop1" offset="70%" stop-color="#F2546B" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="#F2546B" stop-opacity="0"/>
            </radialGradient>
            <linearGradient id="${uid}_scanGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#14D498" stop-opacity="0"/>
              <stop offset="50%" stop-color="#14D498" stop-opacity="0.95"/>
              <stop offset="100%" stop-color="#14D498" stop-opacity="0"/>
            </linearGradient>
          </defs>

          <!-- Floor Holo Ring -->
          <ellipse cx="160" cy="252" rx="76" ry="12" fill="none" stroke="#14D498" stroke-opacity="0.28" stroke-width="1.4"/>
          <ellipse cx="160" cy="252" rx="52" ry="7.5" fill="rgba(20,212,152,0.08)" stroke="#22D3EE" stroke-opacity="0.4" stroke-width="1" stroke-dasharray="5 5"/>

          <!-- Anatomical Silhouette (dynamically morphed by weight slider) -->
          <g id="${uid}_figure">
            <!-- Head & Neck -->
            <circle cx="160" cy="34" r="15" fill="url(#${uid}_bodyGrad)" stroke="#6EE7B7" stroke-width="1.4"/>
            <rect x="154" y="49" width="12" height="10" rx="4" fill="url(#${uid}_bodyGrad)"/>
            <!-- Torso & Waist (dynamic path) -->
            <path id="${uid}_torso" d="" fill="url(#${uid}_bodyGrad)" stroke="#6EE7B7" stroke-width="1.5"/>
            <!-- Arms -->
            <path id="${uid}_armL" d="" fill="none" stroke="#6EE7B7" stroke-width="10" stroke-linecap="round" stroke-opacity="0.34"/>
            <path id="${uid}_armR" d="" fill="none" stroke="#6EE7B7" stroke-width="10" stroke-linecap="round" stroke-opacity="0.34"/>
            <!-- Legs -->
            <path id="${uid}_legL" d="" fill="none" stroke="#6EE7B7" stroke-width="14" stroke-linecap="round" stroke-opacity="0.34"/>
            <path id="${uid}_legR" d="" fill="none" stroke="#6EE7B7" stroke-width="14" stroke-linecap="round" stroke-opacity="0.34"/>

            <!-- Visceral Fat Thermal Core -->
            <ellipse id="${uid}_visc" cx="160" cy="124" rx="22" ry="18" fill="url(#${uid}_viscGrad)" style="animation:wbPulseGlow 2.8s ease-in-out infinite;"/>

            <!-- Live Beating Heart Beacon -->
            <g style="transform-origin:168px 86px;animation:wbHeartBeat ${beatSec}s ease-in-out infinite;">
              <circle cx="168" cy="86" r="10" fill="#F2546B" fill-opacity="0.22"/>
              <path d="M168 91 C168 91 162 87.3 162 84 C162 82.2 163.4 81 165 81 C166.1 81 167.2 81.6 168 82.6 C168.8 81.6 169.9 81 171 81 C172.6 81 174 82.2 174 84 C174 87.3 168 91 168 91 Z" fill="#F2546B"/>
            </g>

            <!-- Muscle Energy Lines (legs) -->
            <line x1="146" y1="168" x2="145" y2="215" stroke="#14D498" stroke-width="1.5" stroke-dasharray="3 4" opacity="0.65"/>
            <line x1="174" y1="168" x2="175" y2="215" stroke="#14D498" stroke-width="1.5" stroke-dasharray="3 4" opacity="0.65"/>
          </g>

          <!-- Sweeping Biometric Scanner Beam -->
          <g style="animation:wbScanBeam 4.6s ease-in-out infinite;">
            <rect x="86" y="0" width="148" height="2.4" rx="1.2" fill="url(#${uid}_scanGrad)"/>
            <rect x="96" y="2" width="128" height="12" fill="url(#${uid}_scanGrad)" opacity="0.12"/>
          </g>

          <!-- Telemetry Callouts Left -->
          <g font-size="10.5" fill="#8E9BAE">
            <line x1="78" y1="78" x2="128" y2="86" stroke="rgba(148,163,184,0.35)" stroke-dasharray="2 3"/>
            <text x="6" y="72" fill="#F2546B" font-weight="700">❤️ ${hr} bpm</text>
            <text x="6" y="85" id="${uid}_lblBmi">BMI —</text>

            <line x1="82" y1="130" x2="136" y2="126" stroke="rgba(245,166,35,0.45)" stroke-dasharray="2 3"/>
            <text x="6" y="124" id="${uid}_lblVisc" fill="#F5A623" font-weight="700">ไขมันช่องท้อง</text>
            <text x="6" y="137" id="${uid}_lblFat">ไขมัน —%</text>
          </g>

          <!-- Telemetry Callouts Right -->
          <g font-size="10.5" fill="#8E9BAE" text-anchor="end">
            <line x1="196" y1="92" x2="242" y2="78" stroke="rgba(20,212,152,0.4)" stroke-dasharray="2 3"/>
            <text x="314" y="72" id="${uid}_lblKg" fill="#14D498" font-weight="800" font-size="13">${currentKg.toFixed(1)} กก.</text>
            <text x="314" y="85" id="${uid}_lblMode">สถานะปัจจุบัน</text>

            <line x1="184" y1="186" x2="238" y2="176" stroke="rgba(34,211,238,0.4)" stroke-dasharray="2 3"/>
            <text x="314" y="171" fill="#67E8F9" font-weight="700">${muscleKg ? `กล้ามเนื้อ ${muscleKg} กก.` : 'รักษากล้ามเนื้อ'}</text>
            <text x="314" y="184" id="${uid}_lblEta">เป้า ${goalKg} กก.</text>
          </g>
        </svg>

        <div class="wb-twin-controls">
          <div class="wb-twin-meta">
            <span>จำลองรูปร่าง: <strong id="${uid}_simReadout">${currentKg.toFixed(1)} กก.</strong></span>
            <button type="button" class="wb-sim-btn" id="${uid}_playBtn">▶ จำลองสู่เป้า ${goalKg} กก.</button>
          </div>
          <input type="range" class="wb-twin-slider" id="${uid}_slider" min="${minSlider}" max="${maxSlider}" step="0.5" value="${currentKg}">
          <div class="wb-twin-meta">
            <span style="color:#14D498;">🏆 เป้า ${goalKg} กก.</span>
            <span id="${uid}_simDelta">ห่างเป้า ${Math.max(0, currentKg - goalKg).toFixed(1)} กก.</span>
            <span>เริ่ม ${maxSlider.toFixed(1)} กก.</span>
          </div>
        </div>
      </div>`;

    const torsoEl = el.querySelector(`#${uid}_torso`);
    const armL = el.querySelector(`#${uid}_armL`);
    const armR = el.querySelector(`#${uid}_armR`);
    const legL = el.querySelector(`#${uid}_legL`);
    const legR = el.querySelector(`#${uid}_legR`);
    const viscEl = el.querySelector(`#${uid}_visc`);
    const vStop0 = el.querySelector(`#${uid}_vStop0`);
    const lblBmi = el.querySelector(`#${uid}_lblBmi`);
    const lblFat = el.querySelector(`#${uid}_lblFat`);
    const lblVisc = el.querySelector(`#${uid}_lblVisc`);
    const lblKg = el.querySelector(`#${uid}_lblKg`);
    const lblMode = el.querySelector(`#${uid}_lblMode`);
    const lblEta = el.querySelector(`#${uid}_lblEta`);
    const simReadout = el.querySelector(`#${uid}_simReadout`);
    const simDelta = el.querySelector(`#${uid}_simDelta`);
    const slider = el.querySelector(`#${uid}_slider`);
    const playBtn = el.querySelector(`#${uid}_playBtn`);

    function updateMorph(kg) {
      const span = Math.max(1, maxSlider - goalKg);
      const t = Math.max(0, Math.min(1, (kg - goalKg) / span)); // 1 = heavy, 0 = goal lean
      const shoulderHalf = 31 + t * 7;
      const waistHalf = 20 + t * 17;
      const hipHalf = 23 + t * 13;
      const bellyBulge = 21 + t * 20;

      torsoEl.setAttribute('d',
        `M ${160 - shoulderHalf} 64 ` +
        `Q 160 56 ${160 + shoulderHalf} 64 ` +
        `C ${160 + shoulderHalf + 3} 90 ${160 + bellyBulge} 118 ${160 + waistHalf} 138 ` +
        `Q ${160 + hipHalf} 152 ${160 + hipHalf - 3} 162 ` +
        `L ${160 - hipHalf + 3} 162 ` +
        `Q ${160 - hipHalf} 152 ${160 - waistHalf} 138 ` +
        `C ${160 - bellyBulge} 118 ${160 - shoulderHalf - 3} 90 ${160 - shoulderHalf} 64 Z`
      );
      armL.setAttribute('d', `M ${160 - shoulderHalf - 2} 70 Q ${160 - shoulderHalf - 16 - t * 4} 106 ${160 - waistHalf - 16 - t * 3} 146`);
      armR.setAttribute('d', `M ${160 + shoulderHalf + 2} 70 Q ${160 + shoulderHalf + 16 + t * 4} 106 ${160 + waistHalf + 16 + t * 3} 146`);
      legL.setAttribute('d', `M ${160 - 13 - t * 3} 162 L ${160 - 15 - t * 2} 242`);
      legR.setAttribute('d', `M ${160 + 13 + t * 3} 162 L ${160 + 15 + t * 2} 242`);

      viscEl.setAttribute('rx', (11 + t * 18).toFixed(1));
      viscEl.setAttribute('ry', (10 + t * 13).toFixed(1));
      vStop0.setAttribute('stop-color', t > 0.55 ? '#F2546B' : t > 0.25 ? '#F5A623' : '#14D498');

      const bmi = kg / ((heightCm / 100) ** 2);
      const estFat = Math.max(12, baseFatPct - (currentKg - kg) * 0.58);
      const estVisc = Math.max(4, Math.round(visceralBase - (currentKg - kg) * 0.35));
      const lostFromNow = currentKg - kg;
      const weeksNeeded = lostFromNow > 0 ? Math.ceil(lostFromNow / Math.max(0.25, weeklyRate)) : 0;

      lblBmi.textContent = `BMI ${bmi.toFixed(1)}`;
      lblFat.textContent = `ไขมัน ~${estFat.toFixed(1)}%`;
      lblVisc.textContent = `ไขมันพุง Lv.${estVisc}`;
      lblVisc.setAttribute('fill', estVisc >= 13 ? '#F2546B' : estVisc >= 10 ? '#F5A623' : '#14D498');
      lblKg.textContent = `${kg.toFixed(1)} กก.`;
      lblMode.textContent = Math.abs(kg - currentKg) < 0.3 ? 'น้ำหนักปัจจุบัน' : (kg <= goalKg + 0.3 ? '🏆 ถึงเป้าหมาย!' : `ลดลง −${lostFromNow.toFixed(1)} กก.`);
      lblEta.textContent = weeksNeeded > 0 ? `ใช้เวลาราว ${weeksNeeded} สัปดาห์` : `เป้า ${goalKg} กก.`;
      simReadout.textContent = `${kg.toFixed(1)} กก. (BMI ${bmi.toFixed(1)})`;
      simDelta.textContent = kg <= goalKg + 0.2 ? '🎉 ถึงเป้าแล้ว!' : `อีก ${(kg - goalKg).toFixed(1)} กก. ถึงเป้า`;
    }

    updateMorph(currentKg);
    slider.addEventListener('input', () => updateMorph(Number(slider.value)));

    let rafId = null;
    playBtn.addEventListener('click', () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; playBtn.textContent = `▶ จำลองสู่เป้า ${goalKg} กก.`; return; }
      const from = currentKg;
      const to = goalKg;
      const startTs = performance.now();
      const dur = 2600;
      playBtn.textContent = '⏸ กำลังจำลอง…';
      function step(now) {
        const p = Math.min(1, (now - startTs) / dur);
        const eased = 1 - ((1 - p) ** 3);
        const val = from + (to - from) * eased;
        slider.value = val.toFixed(1);
        updateMorph(val);
        if (p < 1) rafId = requestAnimationFrame(step);
        else { rafId = null; playBtn.textContent = `↺ กลับค่าปัจจุบัน (${currentKg.toFixed(1)} กก.)`; }
      }
      if (Number(slider.value) <= goalKg + 0.5) {
        slider.value = currentKg;
        updateMorph(currentKg);
        playBtn.textContent = `▶ จำลองสู่เป้า ${goalKg} กก.`;
      } else {
        rafId = requestAnimationFrame(step);
      }
    });
  }

  // ── 3. 24-Hour Circadian Sleep vs Hunger Clock ─────────────────────────────
  function renderCircadianDial(el, sleep = {}) {
    injectStyles();
    if (!el) return;
    const cx = 110, cy = 110;
    const polar = (r, hour24) => {
      const ang = ((hour24 / 24) * 360 - 90) * (Math.PI / 180);
      return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    };
    const arcPath = (r, hStart, hEnd) => {
      let span = (hEnd - hStart + 24) % 24;
      if (span <= 0.1) span = 0.5;
      const [x1, y1] = polar(r, hStart);
      const [x2, y2] = polar(r, hEnd);
      const large = span > 12 ? 1 : 0;
      return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    };

    const nights = (sleep.nights7d || []).slice(0, 6);
    const nowBkk = new Date(Date.now() + 7 * 3600000);
    const nowHour = nowBkk.getUTCHours() + nowBkk.getUTCMinutes() / 60;
    const [nx, ny] = polar(92, nowHour);

    const nightArcs = nights.map((n, i) => {
      const r = 79 - i * 7.5;
      const col = n.isVeryLate ? '#F2546B' : n.isLate ? '#F5A623' : '#7C83FD';
      return `<path d="${arcPath(r, n.bedtimeHour24, n.wakeHour24)}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" opacity="${(0.95 - i * 0.1).toFixed(2)}">
        <title>${esc(n.date)}: นอน ${esc(n.bedtimeHm)} – ตื่น ${esc(n.wakeHm)} (${(n.mainMin / 60).toFixed(1)} ชม.)</title></path>`;
    }).join('');

    const ticks = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => {
      const [tx, ty] = polar(99, h);
      const label = h === 0 ? '00' : h === 6 ? '06' : h === 12 ? '12' : h === 18 ? '18' : '';
      return `<circle cx="${polar(91, h)[0].toFixed(1)}" cy="${polar(91, h)[1].toFixed(1)}" r="${label ? 1.8 : 1}" fill="#64748B"/>` +
        (label ? `<text x="${tx.toFixed(1)}" y="${(ty + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#94A3B8" font-weight="700">${label}</text>` : '');
    }).join('');

    const avgBed = sleep.avgBedtimeHm || '—';
    const ghrelin = sleep.ghrelinRiskPct || 0;

    el.innerHTML = `
      <div class="wb-anim" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;justify-content:center;">
        <svg viewBox="0 0 220 220" width="200" height="200" role="img" aria-label="นาฬิกาวงจรการนอน 24 ชั่วโมง">
          <circle cx="${cx}" cy="${cy}" r="88" fill="rgba(7,11,16,0.75)" stroke="rgba(148,163,184,0.16)" stroke-width="1"/>
          <!-- Optimal Fat-Burn Sleep Zone 22:30 - 06:30 -->
          <path d="${arcPath(88, 22.5, 6.5)}" fill="none" stroke="#14D498" stroke-width="6" stroke-opacity="0.32" stroke-linecap="round"/>
          <!-- Real 7-night sleep arcs -->
          ${nightArcs || `<text x="${cx}" y="${cy + 34}" text-anchor="middle" font-size="10" fill="#64748B">รอซิงก์การนอน</text>`}
          <!-- Ticks & labels -->
          ${ticks}
          <!-- Live current-time hand -->
          <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#22D3EE" stroke-width="1.6" stroke-dasharray="3 3" opacity="0.7"/>
          <circle cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="4" fill="#22D3EE"/>
          <!-- Center readout -->
          <circle cx="${cx}" cy="${cy}" r="32" fill="#0E1520" stroke="rgba(148,163,184,0.2)" stroke-width="1"/>
          <text x="${cx}" y="${cy - 8}" text-anchor="middle" font-size="9" fill="#8E9BAE">นอนเฉลี่ย</text>
          <text x="${cx}" y="${cy + 7}" text-anchor="middle" font-size="14" font-weight="800" fill="${ghrelin >= 20 ? '#F2546B' : ghrelin >= 10 ? '#F5A623' : '#14D498'}">${esc(avgBed)}</text>
          <text x="${cx}" y="${cy + 20}" text-anchor="middle" font-size="9" fill="#CBD5E1">หิว +${ghrelin}%</text>
        </svg>
        <div style="flex:1;min-width:170px;font-size:12px;line-height:1.55;color:#CBD5E1;">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;"><span style="width:10px;height:10px;border-radius:3px;background:rgba(20,212,152,0.55);display:inline-block;"></span> <span>โซนทองเผาผลาญไขมัน (22:30–06:30)</span></div>
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;"><span style="width:10px;height:10px;border-radius:3px;background:#F2546B;display:inline-block;"></span> <span>เข้านอนหลัง 02:00 น. (เสี่ยงฮอร์โมนหิวพุ่ง)</span></div>
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;"><span style="width:10px;height:10px;border-radius:3px;background:#F5A623;display:inline-block;"></span> <span>เข้านอน 00:30–02:00 น.</span></div>
          <div style="padding:8px 10px;border-radius:10px;background:rgba(7,11,16,0.65);border:1px solid rgba(148,163,184,0.16);font-size:11.5px;">
            <div>หนี้การนอน 7 วัน: <b style="color:${(sleep.sleepDebtHours7d || 0) > 8 ? '#F2546B' : '#F5A623'}">${sleep.sleepDebtHours7d ?? 0} ชม.</b></div>
            <div>คืนล่าสุด: <b>${sleep.latestNight ? `${(sleep.latestNight.mainMin / 60).toFixed(1)} ชม. (${sleep.latestNight.bedtimeHm}–${sleep.latestNight.wakeHm})` : 'รอซิงก์'}</b></div>
          </div>
        </div>
      </div>`;
  }

  // ── 4. Animated Liquid Hydration Glass ──────────────────────────────────────
  function renderLiquidWater(el, { ml = 0, targetMl = 3000, compact = false } = {}) {
    injectStyles();
    if (!el) return;
    const pct = Math.max(0, Math.min(100, Math.round((ml / Math.max(1, targetMl)) * 100)));
    const liquidTopY = 122 - (pct / 100) * 102;
    const uid = 'liq_' + Math.random().toString(36).slice(2, 7);
    const w = compact ? 74 : 96;
    const h = compact ? 104 : 132;
    el.innerHTML = `
      <svg class="wb-anim" viewBox="0 0 100 136" width="${w}" height="${h}" role="img" aria-label="แก้วน้ำดื่ม ${pct}%">
        <defs>
          <clipPath id="${uid}_clip">
            <path d="M 16 14 L 84 14 L 77 120 Q 76 126 70 126 L 30 126 Q 24 126 23 120 Z"/>
          </clipPath>
          <linearGradient id="${uid}_water" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#22D3EE" stop-opacity="0.92"/>
            <stop offset="100%" stop-color="#0284C7" stop-opacity="0.88"/>
          </linearGradient>
        </defs>
        <path d="M 16 14 L 84 14 L 77 120 Q 76 126 70 126 L 30 126 Q 24 126 23 120 Z" fill="rgba(15,23,42,0.7)" stroke="rgba(148,163,184,0.34)" stroke-width="2"/>
        <g clip-path="url(#${uid}_clip)">
          <g style="transition: transform .65s cubic-bezier(.22,1,.36,1); transform: translateY(${liquidTopY.toFixed(1)}px);">
            <path d="M 0 6 Q 30 -2 60 6 T 120 6 T 180 6 T 240 6 L 240 140 L 0 140 Z" fill="#0EA5E9" opacity="0.45" style="animation:wbWaveSlideB 5.2s linear infinite;"/>
            <path d="M 0 8 Q 30 15 60 8 T 120 8 T 180 8 T 240 8 L 240 140 L 0 140 Z" fill="url(#${uid}_water)" style="animation:wbWaveSlideA 3.6s linear infinite;"/>
            ${pct > 8 ? `
              <circle cx="34" cy="48" r="2.2" fill="#E0F2FE" style="animation:wbBubbleRise 3.1s ease-in infinite;"/>
              <circle cx="56" cy="64" r="1.7" fill="#E0F2FE" style="animation:wbBubbleRise 2.6s ease-in 0.8s infinite;"/>
              <circle cx="66" cy="52" r="2.5" fill="#E0F2FE" style="animation:wbBubbleRise 3.8s ease-in 1.5s infinite;"/>
            ` : ''}
          </g>
        </g>
        <!-- Glass specular highlight & tick lines -->
        <line x1="25" y1="26" x2="29" y2="112" stroke="rgba(255,255,255,0.22)" stroke-width="2.5" stroke-linecap="round"/>
        <line x1="74" y1="44" x2="80" y2="44" stroke="rgba(148,163,184,0.4)" stroke-width="1.2"/>
        <line x1="73" y1="70" x2="79" y2="70" stroke="rgba(148,163,184,0.4)" stroke-width="1.2"/>
        <line x1="72" y1="96" x2="78" y2="96" stroke="rgba(148,163,184,0.4)" stroke-width="1.2"/>
        <text x="50" y="76" text-anchor="middle" font-size="16" font-weight="800" fill="#F1EFEA" style="text-shadow:0 1px 4px rgba(0,0,0,0.65);">${pct}%</text>
      </svg>`;
  }

  // ── 5. Animated Fat-Loss Journey Track ──────────────────────────────────────
  function renderJourneyTrack(el, { startKg = 104, currentKg = 103.2, goalKg = 80 } = {}) {
    injectStyles();
    if (!el) return;
    const pct = Math.max(0, Math.min(1, (startKg - currentKg) / Math.max(0.5, startKg - goalKg)));
    const xStart = 32, xEnd = 468;
    const posX = xStart + pct * (xEnd - xStart);
    const stops = [0, 0.25, 0.5, 0.75, 1].map((p) => {
      const kg = (startKg - p * (startKg - goalKg)).toFixed(0);
      const x = xStart + p * (xEnd - xStart);
      const done = pct >= p - 0.01;
      return { kg, x, done, isGoal: p === 1 };
    });

    el.innerHTML = `
      <svg class="wb-anim" viewBox="0 -14 500 98" width="100%" role="img" aria-label="เส้นทางลดน้ำหนักสู่เป้าหมาย">
        <defs>
          <linearGradient id="wbTrackGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#14D498"/>
            <stop offset="100%" stop-color="#22D3EE"/>
          </linearGradient>
        </defs>
        <line x1="${xStart}" y1="50" x2="${xEnd}" y2="50" stroke="rgba(148,163,184,0.22)" stroke-width="6" stroke-linecap="round"/>
        <line x1="${xStart}" y1="50" x2="${posX.toFixed(1)}" y2="50" stroke="url(#wbTrackGrad)" stroke-width="6" stroke-linecap="round"/>
        ${stops.map((s) => `
          <circle cx="${s.x.toFixed(1)}" cy="50" r="${s.isGoal ? 8 : 5.5}" fill="${s.done ? '#14D498' : '#151F2E'}" stroke="${s.isGoal ? '#F5A623' : (s.done ? '#6EE7B7' : '#64748B')}" stroke-width="2"/>
          <text x="${s.x.toFixed(1)}" y="72" text-anchor="middle" font-size="10.5" font-weight="700" fill="${s.isGoal ? '#F5A623' : (s.done ? '#F1EFEA' : '#8E9BAE')}">${s.isGoal ? '🏆 ' : ''}${s.kg} กก.</text>
        `).join('')}
        <!-- Animated Striding Marker -->
        <g transform="translate(${posX.toFixed(1)}, 22)" style="animation:wbStrideBob 1.1s ease-in-out infinite;">
          <circle cx="0" cy="-6" r="5" fill="#14D498"/>
          <line x1="0" y1="-1" x2="0" y2="11" stroke="#F1EFEA" stroke-width="3" stroke-linecap="round"/>
          <line x1="0" y1="11" x2="-5" y2="21" stroke="#6EE7B7" stroke-width="2.6" stroke-linecap="round" style="transform-origin:0 11px;animation:exCarryWalkA 0.8s ease-in-out infinite;"/>
          <line x1="0" y1="11" x2="5" y2="21" stroke="#22D3EE" stroke-width="2.6" stroke-linecap="round" style="transform-origin:0 11px;animation:exCarryWalkB 0.8s ease-in-out infinite;"/>
          <rect x="-24" y="-26" width="48" height="16" rx="8" fill="#14D498"/>
          <text x="0" y="-15" text-anchor="middle" font-size="9.5" font-weight="800" fill="#041510">${currentKg.toFixed(1)}</text>
        </g>
      </svg>`;
  }

  // ── 6. 18 Bespoke Animated Anatomical Exercise SVGs ─────────────────────────
  function renderExerciseSvg(animKey, { badge = '', tempo = '' } = {}) {
    injectStyles();
    const floor = '<line x1="20" y1="154" x2="260" y2="154" stroke="rgba(148,163,184,0.28)" stroke-width="2"/>';
    const glow = (cx, cy, r = 14) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#14D498" fill-opacity="0.28" style="animation:wbPulseGlow 2.2s ease-in-out infinite;"/>`;
    let scene = '';

    switch (animKey) {
      case 'chair_squat':
      case 'goblet_squat':
      case 'backpack_squat': {
        const hasBottle = animKey === 'goblet_squat';
        const hasPack = animKey === 'backpack_squat';
        scene = `
          ${floor}
          <!-- Chair behind -->
          <path d="M 76 154 L 76 106 L 116 106 L 116 154 M 76 106 L 76 62" fill="none" stroke="#64748B" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
          <!-- Fixed lower legs & feet -->
          <line x1="158" y1="152" x2="152" y2="112" stroke="#94A3B8" stroke-width="8" stroke-linecap="round"/>
          <line x1="154" y1="152" x2="170" y2="152" stroke="#CBD5E1" stroke-width="5" stroke-linecap="round"/>
          <!-- Articulated upper body squatting -->
          <g style="animation:exSquatBody 3.6s ease-in-out infinite;">
            ${glow(140, 102, 16)}
            <line x1="152" y1="112" x2="138" y2="92" stroke="#14D498" stroke-width="9" stroke-linecap="round"/>
            <line x1="138" y1="92" x2="146" y2="52" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
            ${hasPack ? '<rect x="122" y="54" width="16" height="28" rx="5" fill="#F5A623" stroke="#FDE68A" stroke-width="1.5"/>' : ''}
            <circle cx="150" cy="36" r="11" fill="#F1EFEA"/>
            <g style="transform-origin:146px 58px;animation:exSquatArm 3.6s ease-in-out infinite;">
              <line x1="146" y1="58" x2="176" y2="74" stroke="#6EE7B7" stroke-width="6.5" stroke-linecap="round"/>
              ${hasBottle ? '<rect x="171" y="64" width="10" height="20" rx="3" fill="#22D3EE"/>' : ''}
            </g>
          </g>
          <path d="M 210 64 L 210 104 M 204 96 L 210 104 L 216 96" fill="none" stroke="#14D498" stroke-width="2" stroke-linecap="round" opacity="0.7"/>`;
        break;
      }
      case 'wall_pushup': {
        scene = `
          ${floor}
          <!-- Wall on right -->
          <rect x="210" y="20" width="12" height="134" rx="2" fill="#334155" stroke="#64748B" stroke-width="1.5"/>
          <g style="transform-origin:112px 152px;animation:exWallPush 3.2s ease-in-out infinite;">
            ${glow(155, 76, 15)}
            <line x1="112" y1="152" x2="142" y2="104" stroke="#94A3B8" stroke-width="8.5" stroke-linecap="round"/>
            <line x1="142" y1="104" x2="164" y2="62" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
            <circle cx="172" cy="46" r="11" fill="#F1EFEA"/>
            <line x1="162" y1="68" x2="210" y2="68" stroke="#14D498" stroke-width="7" stroke-linecap="round"/>
          </g>
          <path d="M 188 38 L 204 38 M 198 33 L 204 38 L 198 43" fill="none" stroke="#14D498" stroke-width="2" stroke-linecap="round"/>`;
        break;
      }
      case 'incline_pushup':
      case 'floor_pushup': {
        const isFloor = animKey === 'floor_pushup';
        scene = `
          ${floor}
          ${!isFloor ? '<rect x="192" y="96" width="46" height="58" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="2"/>' : ''}
          <g style="transform-origin:78px 148px;animation:exPushupFloor 3.2s ease-in-out infinite;">
            ${glow(166, isFloor ? 116 : 86, 15)}
            <line x1="78" y1="148" x2="${isFloor ? 174 : 178}" y2="${isFloor ? 120 : 86}" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
            <circle cx="${isFloor ? 190 : 192}" cy="${isFloor ? 114 : 78}" r="10.5" fill="#F1EFEA"/>
            <line x1="${isFloor ? 172 : 178}" y1="${isFloor ? 124 : 90}" x2="${isFloor ? 182 : 204}" y2="${isFloor ? 152 : 98}" stroke="#14D498" stroke-width="7" stroke-linecap="round"/>
          </g>`;
        break;
      }
      case 'glute_bridge':
      case 'single_leg_bridge': {
        const single = animKey === 'single_leg_bridge';
        scene = `
          ${floor}
          <rect x="44" y="148" width="192" height="6" rx="3" fill="#1E293B"/>
          <!-- Head & shoulders fixed on mat -->
          <circle cx="72" cy="138" r="10.5" fill="#F1EFEA"/>
          <!-- Hinged Torso + Hips -->
          <g style="transform-origin:88px 144px;animation:exBridgeHip 3.4s ease-in-out infinite;">
            ${glow(144, 134, 16)}
            <line x1="88" y1="144" x2="148" y2="140" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
            <line x1="148" y1="140" x2="178" y2="112" stroke="#14D498" stroke-width="9" stroke-linecap="round"/>
            <line x1="178" y1="112" x2="190" y2="148" stroke="#94A3B8" stroke-width="8" stroke-linecap="round"/>
            ${single ? '<line x1="148" y1="140" x2="216" y2="96" stroke="#22D3EE" stroke-width="7.5" stroke-linecap="round"/>' : ''}
          </g>
          <path d="M 146 92 L 146 70 M 140 77 L 146 70 L 152 77" fill="none" stroke="#14D498" stroke-width="2" stroke-linecap="round"/>`;
        break;
      }
      case 'bent_row':
      case 'backpack_row':
      case 'one_arm_row': {
        scene = `
          ${floor}
          <!-- Support table / chair -->
          <rect x="184" y="96" width="44" height="58" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="2"/>
          <!-- Standing legs + hinged torso -->
          <line x1="106" y1="152" x2="114" y2="98" stroke="#94A3B8" stroke-width="8.5" stroke-linecap="round"/>
          <line x1="126" y1="152" x2="122" y2="100" stroke="#64748B" stroke-width="8" stroke-linecap="round"/>
          <line x1="116" y1="98" x2="168" y2="74" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
          <circle cx="182" cy="66" r="10.5" fill="#F1EFEA"/>
          <!-- Bracing arm -->
          <line x1="168" y1="76" x2="194" y2="98" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
          <!-- Pulling arm + backpack/weight -->
          ${glow(148, 76, 15)}
          <g style="animation:exRowPull 2.9s ease-in-out infinite;">
            <line x1="158" y1="78" x2="148" y2="120" stroke="#14D498" stroke-width="7.5" stroke-linecap="round"/>
            <rect x="137" y="118" width="22" height="24" rx="5" fill="#F5A623" stroke="#FDE68A" stroke-width="1.5"/>
          </g>`;
        break;
      }
      case 'dead_bug': {
        scene = `
          ${floor}
          <rect x="44" y="148" width="192" height="6" rx="3" fill="#1E293B"/>
          ${glow(132, 138, 16)}
          <circle cx="78" cy="138" r="10.5" fill="#F1EFEA"/>
          <line x1="92" y1="142" x2="156" y2="142" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
          <!-- Moving arm & opposite leg -->
          <g style="transform-origin:102px 138px;animation:exDeadBugArm 3.4s ease-in-out infinite;">
            <line x1="102" y1="138" x2="102" y2="92" stroke="#14D498" stroke-width="7" stroke-linecap="round"/>
          </g>
          <g style="transform-origin:156px 140px;animation:exDeadBugLeg 3.4s ease-in-out infinite;">
            <line x1="156" y1="140" x2="156" y2="102" stroke="#22D3EE" stroke-width="8" stroke-linecap="round"/>
            <line x1="156" y1="102" x2="192" y2="102" stroke="#22D3EE" stroke-width="7.5" stroke-linecap="round"/>
          </g>`;
        break;
      }
      case 'farmer_carry': {
        scene = `
          ${floor}
          <g style="animation:exCarryBob 1.1s ease-in-out infinite;">
            ${glow(140, 86, 15)}
            <circle cx="140" cy="36" r="11" fill="#F1EFEA"/>
            <line x1="140" y1="50" x2="140" y2="96" stroke="#F1EFEA" stroke-width="10.5" stroke-linecap="round"/>
            <!-- Legs striding -->
            <line x1="140" y1="96" x2="124" y2="150" stroke="#94A3B8" stroke-width="8.5" stroke-linecap="round" style="transform-origin:140px 96px;animation:exCarryWalkA 1.1s ease-in-out infinite;"/>
            <line x1="140" y1="96" x2="156" y2="150" stroke="#6EE7B7" stroke-width="8.5" stroke-linecap="round" style="transform-origin:140px 96px;animation:exCarryWalkB 1.1s ease-in-out infinite;"/>
            <!-- Arms holding heavy bottles/bags -->
            <line x1="130" y1="58" x2="122" y2="104" stroke="#14D498" stroke-width="6.5" stroke-linecap="round"/>
            <rect x="114" y="102" width="14" height="22" rx="4" fill="#22D3EE"/>
            <line x1="150" y1="58" x2="158" y2="104" stroke="#14D498" stroke-width="6.5" stroke-linecap="round"/>
            <rect x="152" y="102" width="14" height="22" rx="4" fill="#22D3EE"/>
          </g>`;
        break;
      }
      case 'step_up': {
        scene = `
          ${floor}
          <rect x="148" y="124" width="68" height="30" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="2"/>
          <g style="animation:exStepUp 3.2s ease-in-out infinite;">
            ${glow(128, 108, 15)}
            <circle cx="122" cy="48" r="10.5" fill="#F1EFEA"/>
            <line x1="122" y1="62" x2="122" y2="104" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
            <line x1="122" y1="104" x2="148" y2="124" stroke="#14D498" stroke-width="8.5" stroke-linecap="round"/>
            <line x1="122" y1="104" x2="108" y2="150" stroke="#94A3B8" stroke-width="8" stroke-linecap="round"/>
          </g>`;
        break;
      }
      case 'incline_plank':
      case 'side_plank': {
        const isSide = animKey === 'side_plank';
        scene = `
          ${floor}
          ${!isSide ? '<rect x="190" y="96" width="46" height="58" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="2"/>' : '<rect x="50" y="148" width="180" height="6" rx="3" fill="#1E293B"/>'}
          <line x1="76" y1="148" x2="${isSide ? 186 : 184}" y2="${isSide ? 104 : 84}" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
          <circle cx="${isSide ? 198 : 196}" cy="${isSide ? 98 : 74}" r="10.5" fill="#F1EFEA"/>
          <line x1="${isSide ? 178 : 182}" y1="${isSide ? 108 : 88}" x2="${isSide ? 178 : 204}" y2="${isSide ? 148 : 98}" stroke="#14D498" stroke-width="7.5" stroke-linecap="round"/>
          <!-- Pulsing Core Activation Zone -->
          <ellipse cx="136" cy="${isSide ? 124 : 114}" rx="28" ry="12" fill="#14D498" fill-opacity="0.3" stroke="#14D498" stroke-width="1.5" style="transform-origin:136px ${isSide ? 124 : 114}px;animation:exPlankCore 2.4s ease-in-out infinite;"/>`;
        break;
      }
      case 'rdl': {
        scene = `
          ${floor}
          <line x1="138" y1="152" x2="132" y2="96" stroke="#94A3B8" stroke-width="9" stroke-linecap="round"/>
          ${glow(132, 96, 16)}
          <g style="transform-origin:132px 96px;animation:exRdlHinge 3.6s ease-in-out infinite;">
            <line x1="132" y1="96" x2="136" y2="50" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
            <circle cx="138" cy="36" r="10.5" fill="#F1EFEA"/>
            <line x1="138" y1="58" x2="152" y2="104" stroke="#14D498" stroke-width="7" stroke-linecap="round"/>
            <rect x="142" y="102" width="20" height="22" rx="5" fill="#F5A623"/>
          </g>`;
        break;
      }
      case 'reverse_lunge': {
        scene = `
          ${floor}
          <path d="M 192 154 L 192 78 M 192 108 L 218 108 L 218 154" fill="none" stroke="#64748B" stroke-width="3.5" stroke-linecap="round"/>
          <g style="animation:exLungeDrop 3.4s ease-in-out infinite;">
            ${glow(136, 108, 16)}
            <circle cx="138" cy="38" r="10.5" fill="#F1EFEA"/>
            <line x1="138" y1="52" x2="138" y2="98" stroke="#F1EFEA" stroke-width="10" stroke-linecap="round"/>
            <line x1="138" y1="62" x2="192" y2="86" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
            <line x1="138" y1="98" x2="162" y2="124" stroke="#14D498" stroke-width="8.5" stroke-linecap="round"/>
            <line x1="162" y1="124" x2="162" y2="152" stroke="#14D498" stroke-width="8" stroke-linecap="round"/>
            <line x1="138" y1="98" x2="104" y2="132" stroke="#22D3EE" stroke-width="8" stroke-linecap="round"/>
            <line x1="104" y1="132" x2="88" y2="150" stroke="#22D3EE" stroke-width="7.5" stroke-linecap="round"/>
          </g>`;
        break;
      }
      default: {
        scene = `${floor}<circle cx="140" cy="84" r="24" fill="rgba(20,212,152,0.22)" stroke="#14D498" stroke-width="2"/>`;
      }
    }

    return `
      <div class="wb-ex-stage wb-anim">
        ${badge ? `<span class="wb-ex-badge">${esc(badge)}</span>` : ''}
        <svg viewBox="0 0 280 170" width="100%" height="100%" aria-hidden="true">${scene}</svg>
        ${tempo ? `<span class="wb-ex-tempo">⏱ ${esc(tempo)}</span>` : ''}
      </div>`;
  }

  // ── 7. Craving SOS Configurable Animated Breathing Mandala ──────────────────
  function mountCravingBreathing(el, { onComplete = null, protocol = null } = {}) {
    injectStyles();
    if (!el) return () => {};
    const pr = protocol || { key: '4-7-8', inhaleSec: 4, holdSec: 7, exhaleSec: 8, hold2Sec: 0, rounds: 3 };
    const INH = Math.max(2, Number(pr.inhaleSec) || 4);
    const HLD = Math.max(0, Number(pr.holdSec) || 0);
    const EXH = Math.max(2, Number(pr.exhaleSec) || 6);
    const HLD2 = Math.max(0, Number(pr.hold2Sec) || 0);
    const CYCLE = INH + HLD + EXH + HLD2;
    const TOTAL_ROUNDS = Math.max(1, Math.min(8, Number(pr.rounds) || 3));
    const protoLabel = pr.key || `${INH}-${HLD}-${EXH}${HLD2 ? '-' + HLD2 : ''}`;
    const totalSec = CYCLE * TOTAL_ROUNDS;

    el.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:6px 0;">
        <div style="position:relative;width:190px;height:190px;display:grid;place-items:center;">
          <canvas width="380" height="380" style="width:190px;height:190px;"></canvas>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;pointer-events:none;">
            <b data-phase style="font-size:17px;color:#F1EFEA;">พร้อมหายใจ</b>
            <span data-count style="font-size:28px;font-weight:800;color:#14D498;font-variant-numeric:tabular-nums;">${INH}</span>
            <small data-round style="font-size:11px;color:#8E9BAE;">รอบ 1 / ${TOTAL_ROUNDS} · ${esc(protoLabel)}</small>
          </div>
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" data-toggle style="border:1px solid rgba(20,212,152,0.5);background:rgba(20,212,152,0.16);color:#6EE7B7;border-radius:10px;padding:7px 14px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;">▶ เริ่มหายใจ ${totalSec} วินาที</button>
        </div>
      </div>`;

    const canvas = el.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const phaseEl = el.querySelector('[data-phase]');
    const countEl = el.querySelector('[data-count]');
    const roundEl = el.querySelector('[data-round]');
    const btn = el.querySelector('[data-toggle]');

    let running = false;
    let raf = null;
    let startTs = 0;

    function draw(scale, phaseColor, t) {
      ctx.clearRect(0, 0, 380, 380);
      const cx = 190, cy = 190;
      const baseR = 54 + scale * 86;

      // Soft ambient halo
      const grad = ctx.createRadialGradient(cx, cy, baseR * 0.25, cx, cy, baseR * 1.35);
      grad.addColorStop(0, phaseColor + '44');
      grad.addColorStop(0.65, phaseColor + '16');
      grad.addColorStop(1, 'rgba(7,11,16,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.35, 0, Math.PI * 2);
      ctx.fill();

      // 8-petal breathing lotus
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.18);
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 4);
        ctx.beginPath();
        ctx.ellipse(0, -baseR * 0.42, baseR * 0.26, baseR * 0.46, 0, 0, Math.PI * 2);
        ctx.strokeStyle = phaseColor + '88';
        ctx.lineWidth = 2.2;
        ctx.fillStyle = phaseColor + '18';
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Crisp inner ring
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 0.56, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(7,11,16,0.72)';
      ctx.fill();
      ctx.strokeStyle = phaseColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    draw(0.35, '#14D498', 0);

    function tick(now) {
      if (!running) return;
      const elapsed = (now - startTs) / 1000;
      const roundIdx = Math.floor(elapsed / CYCLE) + 1;
      if (roundIdx > TOTAL_ROUNDS) {
        running = false;
        phaseEl.textContent = 'สำเร็จแล้ว!';
        countEl.textContent = '✓';
        roundEl.textContent = 'ความหิวลดลงแล้ว — ดื่มน้ำ 1 แก้วครับ';
        btn.textContent = '↺ หายใจอีกรอบ';
        draw(0.55, '#14D498', elapsed);
        if (typeof onComplete === 'function') onComplete();
        return;
      }
      const inCycle = elapsed % CYCLE;
      let scale = 0.2, col = '#14D498', label = 'สูดเข้าลึกๆ', rem = INH;
      if (inCycle < INH) {
        scale = 0.15 + (inCycle / INH) * 0.85;
        col = '#14D498';
        label = 'สูดเข้าช้าๆ';
        rem = Math.ceil(INH - inCycle);
      } else if (inCycle < INH + HLD) {
        scale = 1.0 + Math.sin(inCycle * 3) * 0.03;
        col = '#7C83FD';
        label = 'กลั้นนิ่งไว้';
        rem = Math.ceil(INH + HLD - inCycle);
      } else if (inCycle < INH + HLD + EXH) {
        const p = (inCycle - INH - HLD) / EXH;
        scale = 1.0 - p * 0.85;
        col = '#22D3EE';
        label = 'ผ่อนออกยาวๆ';
        rem = Math.ceil(INH + HLD + EXH - inCycle);
      } else {
        scale = 0.16;
        col = '#F5A623';
        label = 'พักนิ่งก่อนรอบใหม่';
        rem = Math.ceil(CYCLE - inCycle);
      }
      phaseEl.textContent = label;
      countEl.textContent = String(rem);
      countEl.style.color = col;
      roundEl.textContent = `รอบ ${roundIdx} / ${TOTAL_ROUNDS} · ${protoLabel}`;
      draw(scale, col, elapsed);
      raf = requestAnimationFrame(tick);
    }

    btn.addEventListener('click', () => {
      if (running) {
        running = false;
        if (raf) cancelAnimationFrame(raf);
        btn.textContent = '▶ เริ่มใหม่';
      } else {
        running = true;
        startTs = performance.now();
        btn.textContent = '⏸ หยุดชั่วคราว';
        raf = requestAnimationFrame(tick);
      }
    });

    // Auto-start gently when opened
    running = true;
    startTs = performance.now();
    btn.textContent = '⏸ หยุดชั่วคราว';
    raf = requestAnimationFrame(tick);

    return () => {
      running = false;
      if (raf) cancelAnimationFrame(raf);
    };
  }

  function setAnimationMode(mode = 'full') {
    if (typeof document === 'undefined') return;
    injectStyles();
    const root = document.documentElement;
    root.classList.remove('wb-anim-subtle', 'wb-anim-reduced');
    if (mode === 'reduced') root.classList.add('wb-anim-reduced');
    else if (mode === 'subtle') root.classList.add('wb-anim-subtle');
  }

  global.WahidBioAnim = {
    injectStyles,
    setAnimationMode,
    renderWahidOrb,
    renderBioTwin,
    renderCircadianDial,
    renderLiquidWater,
    renderJourneyTrack,
    renderExerciseSvg,
    mountCravingBreathing,
  };
})(window);
