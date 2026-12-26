/* health-gamify.js — Wahid Bio-OS v4.0 Interactive RPG Gamification, Workout Game Mode & 3D Avatar Studio
 * Shared cleanly across Desktop (/health) and Mobile (/weight).
 * Zero external dependencies — pure Canvas particles, WebAudio musical synth SFX, Haptics, and API hooks.
 */
(function (global) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('th-TH'));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  let sfxEnabled = true;
  try {
    const saved = localStorage.getItem('wahid_gamify_sfx');
    if (saved === '0') sfxEnabled = false;
  } catch (_) {}

  function setSfxEnabled(v) {
    sfxEnabled = Boolean(v);
    try { localStorage.setItem('wahid_gamify_sfx', sfxEnabled ? '1' : '0'); } catch (_) {}
  }
  function isSfxEnabled() { return sfxEnabled; }

  function haptic(pattern = 18) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (_) {}
  }

  // ── Musical WebAudio Micro-SFX Engine ─────────────────────────────────────
  function playSfx(kind = 'tap') {
    if (!sfxEnabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const now = ac.currentTime;

      const tone = (freq, startOff, dur, type = 'sine', gainPeak = 0.09, endFreq = null) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOff);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOff + dur);
        g.gain.setValueAtTime(0.001, now + startOff);
        g.gain.linearRampToValueAtTime(gainPeak, now + startOff + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + startOff + dur);
        osc.connect(g);
        g.connect(ac.destination);
        osc.start(now + startOff);
        osc.stop(now + startOff + dur + 0.02);
      };

      if (kind === 'water') {
        tone(420, 0, 0.09, 'sine', 0.08, 680);
        tone(560, 0.06, 0.11, 'sine', 0.07, 940);
        tone(780, 0.13, 0.12, 'triangle', 0.06, 1180);
      } else if (kind === 'rep') {
        tone(520, 0, 0.08, 'triangle', 0.09, 660);
      } else if (kind === 'combo') {
        tone(523.25, 0, 0.09, 'triangle', 0.08);
        tone(659.25, 0.06, 0.11, 'triangle', 0.09);
        tone(783.99, 0.12, 0.16, 'sine', 0.09);
      } else if (kind === 'boss_hit') {
        tone(160, 0, 0.14, 'sawtooth', 0.07, 55);
        tone(620, 0.03, 0.12, 'triangle', 0.07, 880);
      } else if (kind === 'quest_claim' || kind === 'level_up') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.075, 0.24, 'triangle', 0.09));
      } else {
        tone(640, 0, 0.07, 'sine', 0.06);
      }
      setTimeout(() => ac.close().catch(() => {}), 700);
    } catch (_) {}
  }

  // ── Floating Combat / XP Popup ────────────────────────────────────────────
  let cssInjected = false;
  function injectStyles() {
    if (cssInjected) return;
    cssInjected = true;
    const s = document.createElement('style');
    s.id = 'wahid-gamify-styles';
    s.textContent = `
      @keyframes wgFloatUp {
        0% { opacity: 0; transform: translate(-50%, 6px) scale(0.84); }
        18% { opacity: 1; transform: translate(-50%, -8px) scale(1.06); }
        100% { opacity: 0; transform: translate(-50%, -58px) scale(0.95); }
      }
      @keyframes wgGoldPulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(245, 176, 65, 0.45); }
        50% { box-shadow: 0 0 0 7px rgba(245, 176, 65, 0); }
      }
      @keyframes wgBossHit {
        0%, 100% { transform: translateX(0); }
        20% { transform: translateX(-4px); }
        45% { transform: translateX(4px); }
        70% { transform: translateX(-2px); }
      }
      .wg-popup {
        position: fixed; z-index: 9999; pointer-events: none;
        font-family: "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif;
        font-weight: 800; font-size: 14px; padding: 5px 12px; border-radius: 999px;
        background: rgba(8, 14, 26, 0.92); border: 1px solid currentColor;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48); white-space: nowrap;
        animation: wgFloatUp 1.25s cubic-bezier(.16,.84,.44,1) forwards;
      }
      .wg-shell {
        display: flex; flex-direction: column; gap: 9px;
      }
      .wg-top-grid {
        display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 9px; align-items: stretch;
      }
      @media (max-width: 980px) {
        .wg-top-grid { grid-template-columns: 1fr; }
      }
      .wg-shell.compact .wg-top-grid { grid-template-columns: 1fr; }
      .wg-rpg-bar {
        display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: center;
        padding: 10px 12px; border-radius: 16px;
        background: linear-gradient(135deg, rgba(14, 24, 40, 0.96), rgba(10, 32, 34, 0.90));
        border: 1px solid rgba(16, 217, 152, 0.28);
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.30);
      }
      .wg-shell.compact .wg-rpg-bar { grid-template-columns: auto 1fr; gap: 8px; }
      .wg-shell.compact .wg-wahid-mood { grid-column: 1 / -1; max-width: none; }
      @media (max-width: 680px) {
        .wg-rpg-bar { grid-template-columns: auto 1fr; }
        .wg-wahid-mood { grid-column: 1 / -1; max-width: none; }
      }
      .wg-flame-box {
        display: flex; align-items: center; gap: 7px; padding: 5px 9px; border-radius: 13px;
        background: rgba(6, 11, 20, 0.65); border: 1px solid rgba(245, 176, 65, 0.32);
      }
      .wg-xp-track {
        height: 8px; border-radius: 999px; background: rgba(148, 163, 184, 0.14);
        overflow: hidden; margin-top: 4px;
      }
      .wg-xp-fill {
        height: 100%; border-radius: 999px;
        background: linear-gradient(90deg, #10D998, #38BDF8, #F5B041);
        transition: width .55s cubic-bezier(.22,1,.36,1);
      }
      .wg-wahid-mood {
        display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 12px;
        background: rgba(16, 217, 152, 0.08); border: 1px solid rgba(16, 217, 152, 0.24);
        max-width: 280px; font-size: 12px; line-height: 1.4; color: #E2E8F0;
      }
      .wg-boss-card {
        padding: 10px 13px; border-radius: 16px; display: flex; flex-direction: column; justify-content: center;
        background: linear-gradient(135deg, rgba(30, 14, 24, 0.88), rgba(14, 21, 35, 0.94));
        border: 1px solid rgba(244, 79, 109, 0.32);
      }
      .wg-boss-card.hit { animation: wgBossHit .35s ease; }
      .wg-boss-hp-track {
        height: 12px; border-radius: 999px; background: rgba(15, 23, 42, 0.9);
        border: 1px solid rgba(244, 79, 109, 0.35); overflow: hidden; margin: 6px 0;
        position: relative;
      }
      .wg-boss-hp-fill {
        height: 100%; border-radius: 999px;
        background: linear-gradient(90deg, #F44F6D, #FB923C, #F5B041);
        transition: width .6s cubic-bezier(.22,1,.36,1);
      }
      .wg-quests-head {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        flex-wrap: wrap; margin-bottom: 6px;
      }
      .wg-quests-grid {
        display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px;
      }
      @media (max-width: 960px) { .wg-quests-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 520px) { .wg-quests-grid { grid-template-columns: 1fr; } }
      .wg-shell.compact .wg-quests-grid { grid-template-columns: 1fr; }
      .wg-quest {
        padding: 9px 11px; border-radius: 13px; display: flex; flex-direction: column; gap: 4px;
        background: rgba(14, 22, 36, 0.9); border: 1px solid rgba(148, 163, 184, 0.16);
        transition: border-color .2s ease, transform .15s ease;
      }
      .wg-quest-top {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
      }
      .wg-quest-title {
        font-size: 12px; color: #F4F2EC; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .wg-quest-xp {
        font-size: 11px; font-weight: 800; color: #6EE7B7; white-space: nowrap; flex: none;
      }
      .wg-quest.ready {
        border-color: rgba(245, 176, 65, 0.65);
        background: linear-gradient(145deg, rgba(38, 28, 10, 0.82), rgba(14, 22, 36, 0.95));
        animation: wgGoldPulse 2.1s infinite;
      }
      .wg-quest.claimed {
        border-color: rgba(16, 217, 152, 0.36); opacity: 0.85;
      }
      .wg-q-bar { height: 6px; border-radius: 999px; background: rgba(148, 163, 184, 0.15); overflow: hidden; }
      .wg-q-bar > i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #38BDF8, #10D998); transition: width .4s ease; }
      .wg-claim-btn {
        border: 0; border-radius: 10px; padding: 7px 10px; font-weight: 800; font-size: 12px;
        cursor: pointer; font-family: inherit;
        background: linear-gradient(135deg, #F5B041, #F97316); color: #0B1120;
      }
      /* Interactive Workout Game Console */
      .wg-game-box {
        padding: 13px 14px; border-radius: 16px; margin-top: 10px;
        background: linear-gradient(145deg, rgba(12, 24, 38, 0.95), rgba(10, 32, 30, 0.88));
        border: 1px solid rgba(16, 217, 152, 0.34);
      }
      .wg-rep-btn {
        width: 100%; min-height: 52px; border: 0; border-radius: 14px; cursor: pointer;
        font-family: inherit; font-size: 15px; font-weight: 800; color: #041310;
        background: linear-gradient(135deg, #10D998, #38BDF8);
        box-shadow: 0 8px 24px rgba(16, 217, 152, 0.32);
        transition: transform .1s ease, filter .15s ease;
      }
      .wg-rep-btn:active { transform: scale(0.97); filter: brightness(1.08); }
      /* 3D Avatar Studio Modal */
      .wg-modal-bg {
        position: fixed; inset: 0; z-index: 9500; background: rgba(4, 7, 13, 0.82);
        backdrop-filter: blur(10px); display: flex; align-items: center; justify-content: center;
        padding: 14px; overflow-y: auto;
      }
      .wg-modal {
        width: min(940px, 100%); max-height: 92vh; overflow-y: auto; border-radius: 22px;
        background: #0B1220; border: 1px solid rgba(16, 217, 152, 0.35);
        box-shadow: 0 28px 80px rgba(0, 0, 0, 0.72); padding: 18px 20px; color: #F4F2EC;
      }
      .wg-studio-grid {
        display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.15fr); gap: 16px; margin-top: 12px;
      }
      @media (max-width: 760px) { .wg-studio-grid { grid-template-columns: 1fr; } }
      .wg-chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
      .wg-chip {
        border: 1px solid rgba(148, 163, 184, 0.25); background: rgba(18, 28, 46, 0.9);
        color: #CBD5E1; border-radius: 10px; padding: 6px 10px; font-size: 12px; font-weight: 700;
        cursor: pointer; font-family: inherit;
      }
      .wg-chip.active {
        border-color: #10D998; background: rgba(16, 217, 152, 0.18); color: #6EE7B7;
      }
      .wg-swatch {
        width: 26px; height: 26px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.22);
        cursor: pointer; transition: transform .12s ease;
      }
      .wg-swatch.active { border-color: #10D998; transform: scale(1.14); box-shadow: 0 0 0 2px rgba(16,217,152,0.35); }
    `;
    document.head.appendChild(s);
  }

  function floatPopup(anchorEl, text, color = '#10D998') {
    injectStyles();
    const el = document.createElement('div');
    el.className = 'wg-popup';
    el.style.color = color;
    el.textContent = text;
    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.35;
    if (anchorEl && anchorEl.getBoundingClientRect) {
      const r = anchorEl.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        x = r.left + r.width / 2;
        y = r.top + 8;
      }
    }
    el.style.left = `${clamp(x, 90, window.innerWidth - 90)}px`;
    el.style.top = `${clamp(y, 50, window.innerHeight - 60)}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1320);
  }

  function burstConfetti(anchorEl = null, { count = 36 } = {}) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = document.createElement('canvas');
    cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9998;';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = window.innerWidth * dpr;
    cv.height = window.innerHeight * dpr;
    document.body.appendChild(cv);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let ox = window.innerWidth / 2, oy = window.innerHeight * 0.35;
    if (anchorEl && anchorEl.getBoundingClientRect) {
      const r = anchorEl.getBoundingClientRect();
      if (r.width > 0) { ox = r.left + r.width / 2; oy = r.top + r.height / 2; }
    }
    const palette = ['#10D998', '#38BDF8', '#F5B041', '#F44F6D', '#A78BFA', '#FDE68A'];
    const parts = Array.from({ length: count }, () => {
      const a = Math.random() * Math.PI * 2;
      const spd = 160 + Math.random() * 340;
      return {
        x: ox, y: oy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 180,
        size: 5 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10,
        col: palette[Math.floor(Math.random() * palette.length)], life: 1,
      };
    });
    let tPrev = performance.now();
    function step(now) {
      const dt = Math.min(0.04, (now - tPrev) / 1000);
      tPrev = now;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      let alive = 0;
      for (const p of parts) {
        p.vy += 680 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.life -= dt * 0.78;
        if (p.life > 0) {
          alive++;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.col;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
          ctx.restore();
        }
      }
      if (alive > 0) requestAnimationFrame(step);
      else cv.remove();
    }
    requestAnimationFrame(step);
  }

  // ── Animated Living Streak Flame Mini-Canvas ──────────────────────────────
  function startStreakFlame(canvas, tier = 'spark') {
    if (!canvas) return;
    if (canvas._stopFlame) { try { canvas._stopFlame(); } catch (_) {} }
    const ctx = canvas.getContext('2d');
    const colors = tier === 'emerald_legend' ? ['#6EE7B7', '#10D998', '#047857']
      : tier === 'crimson' ? ['#FDE68A', '#F97316', '#E11D48']
      : tier === 'amber' ? ['#FEF08A', '#F5B041', '#EA580C']
      : ['#BAE6FD', '#38BDF8', '#0284C7'];
    let stopped = false;
    let raf = null;
    function draw(now) {
      if (stopped || !canvas.isConnected) return;
      const t = now / 1000;
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const sway = Math.sin(t * 5.2) * 2.5;
      const stretch = 1 + Math.sin(t * 7.5) * 0.08;
      // Outer flame
      const g = ctx.createRadialGradient(w / 2, h * 0.72, 2, w / 2, h * 0.55, h * 0.5);
      g.addColorStop(0, colors[0]);
      g.addColorStop(0.5, colors[1]);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w / 2 + sway, h * (0.10 / stretch));
      ctx.bezierCurveTo(w * 0.88, h * 0.42, w * 0.86, h * 0.88, w / 2, h * 0.92);
      ctx.bezierCurveTo(w * 0.14, h * 0.88, w * 0.12, h * 0.42, w / 2 + sway, h * (0.10 / stretch));
      ctx.fill();
      // Bright inner core
      ctx.fillStyle = colors[0];
      ctx.beginPath();
      ctx.ellipse(w / 2 + sway * 0.35, h * 0.68, w * 0.16, h * 0.20 * stretch, 0, 0, Math.PI * 2);
      ctx.fill();
      if (!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        raf = requestAnimationFrame(draw);
      }
    }
    raf = requestAnimationFrame(draw);
    canvas._stopFlame = () => { stopped = true; if (raf) cancelAnimationFrame(raf); };
  }

  // ── Render RPG Gamification Arena (Level + Streak Flame + Boss + Quests) ──
  function renderGamifyArena(containerEl, gamify, opts = {}) {
    injectStyles();
    if (!containerEl || !gamify) return;
    const rank = gamify.rank || { title: 'นักรบสุขภาพ', icon: '🌱', color: '#10D998' };
    const boss = gamify.boss || {};
    const comp = gamify.wahidCompanion || {};
    const quests = gamify.quests || [];
    const uid = 'wg_' + Math.random().toString(36).slice(2, 6);
    const compact = Boolean(opts.compact);

    containerEl.innerHTML = `
      <div class="wg-shell${compact ? ' compact' : ''}">
        <div class="wg-top-grid">
          <div class="wg-rpg-bar">
            <div class="wg-flame-box" title="สตรีคความสม่ำเสมอ">
              <canvas id="${uid}_flame" width="32" height="36" style="width:28px;height:32px;display:block;"></canvas>
              <div>
                <div style="font-size:16px;font-weight:800;line-height:1;color:#FDE68A;white-space:nowrap;">${gamify.streakDays || 0} วัน</div>
                <div style="font-size:10px;color:#94A3B8;font-weight:600;white-space:nowrap;">สตรีคต่อเนื่อง</div>
              </div>
            </div>

            <div style="min-width:0;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;">
                  <span style="font-size:11.5px;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(16,217,152,0.18);border:1px solid rgba(16,217,152,0.45);color:#6EE7B7;white-space:nowrap;">Lv.${gamify.level || 1}</span>
                  <b style="font-size:13px;color:#F4F2EC;white-space:nowrap;">${esc(rank.icon)} ${esc(rank.title)}</b>
                </div>
                <span style="font-size:11px;color:#94A3B8;font-weight:700;white-space:nowrap;">${fmt(gamify.xpIntoLevel)}/${fmt(gamify.xpNeededForNext)} XP · +${fmt(gamify.todayXp)}</span>
              </div>
              <div class="wg-xp-track"><div class="wg-xp-fill" style="width:${gamify.levelPct || 0}%;"></div></div>
            </div>

            <div class="wg-wahid-mood">
              <span style="font-size:18px;line-height:1;flex:none;">🎩</span>
              <div style="flex:1;min-width:0;">${esc(comp.line || 'พร้อมลุยวันนี้ครับนายท่าน!')}</div>
              <button type="button" id="${uid}_sfx" title="เปิด/ปิดเสียงเอฟเฟกต์" style="border:1px solid rgba(148,163,184,0.28);background:rgba(8,14,26,0.7);color:#CBD5E1;border-radius:9px;padding:4px 7px;font-size:12px;cursor:pointer;flex:none;">${sfxEnabled ? '🔊' : '🔇'}</button>
            </div>
          </div>

          <div class="wg-boss-card" id="${uid}_boss">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div style="min-width:0;">
                <span style="font-size:10.5px;font-weight:800;color:#FDA4AF;letter-spacing:.02em;">⚔️ VISCERAL BOSS</span>
                <div style="font-size:13.5px;font-weight:800;color:#FFF1F2;margin-top:1px;">🔥 ${esc(boss.stageTitle || 'พิชิตเป้าหมาย')}</div>
              </div>
              <div style="text-align:right;white-space:nowrap;">
                <div style="font-size:12px;font-weight:800;color:#FDE68A;">⚔️ −${fmt(boss.todayDmg)} DMG</div>
                <div style="font-size:10.5px;color:#CBD5E1;">อีก <b>${boss.stageHpRemainKg ?? '—'} กก.</b> ถึง ${boss.nextGateKg ?? 100} กก.</div>
              </div>
            </div>
            <div class="wg-boss-hp-track">
              <div class="wg-boss-hp-fill" style="width:${boss.stageHpPct ?? 65}%;"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11px;color:#94A3B8;flex-wrap:wrap;gap:6px;">
              <span>ปัจจุบัน <b style="color:#F4F2EC;">${boss.currentKg ?? '—'} กก.</b></span>
              <span>เป้า <b style="color:#6EE7B7;">${boss.goalKg ?? 80} กก.</b> (${boss.overallPct ?? 0}%)</span>
            </div>
          </div>
        </div>

        <div>
          <div class="wg-quests-head">
            <b style="font-size:12.5px;color:#E2E8F0;">🎁 ภารกิจรายวัน (แตะรับ XP + ตีบอส!)</b>
            ${gamify.unclaimedQuests > 0 ? `<span style="font-size:11px;font-weight:800;color:#FDE68A;white-space:nowrap;">✨ มี ${gamify.unclaimedQuests} รางวัลรอรับ!</span>` : `<span style="font-size:10.5px;color:#94A3B8;white-space:nowrap;">อัปเดตสดจากข้อมูลจริง</span>`}
          </div>
          <div class="wg-quests-grid">
            ${quests.map((q) => `
              <div class="wg-quest ${q.completed && !q.claimed ? 'ready' : q.claimed ? 'claimed' : ''}">
                <div class="wg-quest-top">
                  <b class="wg-quest-title">${esc(q.icon)} ${esc(q.title)}</b>
                  <span class="wg-quest-xp">+${q.xp} XP</span>
                </div>
                <div style="font-size:11px;color:#94A3B8;line-height:1.3;">${esc(q.desc)}</div>
                <div class="wg-q-bar"><i style="width:${q.pct}%;"></i></div>
                <div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:#CBD5E1;">
                  <span>${fmt(q.progress)} / ${fmt(q.target)} ${esc(q.unit)}</span>
                  <span>${q.pct}%</span>
                </div>
                ${q.completed && !q.claimed
                  ? `<button type="button" class="wg-claim-btn" data-claim-quest="${esc(q.key)}">🎁 รับรางวัล +${q.xp} XP!</button>`
                  : q.claimed
                    ? `<div style="font-size:11px;font-weight:700;color:#6EE7B7;text-align:center;">✅ รับรางวัลแล้ว</div>`
                    : ''}
              </div>`).join('')}
          </div>
        </div>
      </div>`;

    startStreakFlame(containerEl.querySelector(`#${uid}_flame`), gamify.flameTier);

    containerEl.querySelector(`#${uid}_sfx`)?.addEventListener('click', (e) => {
      setSfxEnabled(!sfxEnabled);
      e.currentTarget.textContent = sfxEnabled ? '🔊' : '🔇';
      if (sfxEnabled) playSfx('tap');
    });

    containerEl.querySelectorAll('[data-claim-quest]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.claimQuest;
        btn.disabled = true;
        btn.textContent = 'กำลังรับรางวัล…';
        try {
          const res = await fetch('/api/health-ai/gamify/claim', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ questKey: key }),
          });
          const j = await res.json();
          if (!j.ok) throw new Error(j.error || 'รับรางวัลไม่สำเร็จ');
          playSfx('quest_claim');
          haptic([24, 40, 48]);
          burstConfetti(btn, { count: 44 });
          floatPopup(btn, `+${j.xp || 70} XP · ⚔️ −${j.bossDmg || 180} DMG!`, '#F5B041');
          const bossEl = containerEl.querySelector(`#${uid}_boss`);
          if (bossEl) { bossEl.classList.add('hit'); setTimeout(() => bossEl.classList.remove('hit'), 400); }
          if (typeof opts.onClaimed === 'function') opts.onClaimed(j);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = '🎁 รับรางวัล';
          if (window.LabUX?.toast) window.LabUX.toast('❌ ' + err.message);
        }
      });
    });
  }

  // ── Interactive Guided 3D Workout Game Console ────────────────────────────
  function mountWorkoutGameBar(containerEl, opts = {}) {
    injectStyles();
    if (!containerEl) return null;
    const exercise = opts.exercise || { name: 'ท่าเวท', reps: '10', sets: 2, restSec: 60 };
    const targetReps = parseInt(String(exercise.reps || '10').match(/\d+/)?.[0] || '10', 10);
    const totalSets = Number(exercise.sets || 2);
    const restSecDefault = Number(exercise.restSec || 60);
    const uid = 'wgg_' + Math.random().toString(36).slice(2, 6);

    const g = {
      setNum: 1,
      repsDone: 0,
      combo: 0,
      autoPace: false,
      autoTimer: null,
      restLeft: 0,
      restTimer: null,
    };

    function isActive() {
      return Boolean(g.autoPace || g.restLeft > 0 || g.repsDone > 0 || g.setNum > 1);
    }

    function isTimerRunning() {
      return Boolean(g.autoPace || g.restLeft > 0);
    }

    function syncWakeLock() {
      if (isTimerRunning()) {
        global.WahidWakeLock?.acquire('workout_game', 'กำลังฝึกเวท / พักเซ็ต');
      } else {
        global.WahidWakeLock?.release('workout_game');
      }
    }

    function clearTimers() {
      if (g.autoTimer) { clearInterval(g.autoTimer); g.autoTimer = null; }
      if (g.restTimer) { clearInterval(g.restTimer); g.restTimer = null; }
      global.WahidWakeLock?.release('workout_game');
    }

    function render() {
      syncWakeLock();
      const pct = Math.min(100, Math.round((g.repsDone / Math.max(1, targetReps)) * 100));
      const inRest = g.restLeft > 0;
      const awakeBadge = global.WahidWakeLock
        ? global.WahidWakeLock.renderPillHtml({ label: '☀️ จอไม่ดับ' })
        : '';
      containerEl.innerHTML = `
        <div class="wg-game-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-size:11px;font-weight:800;color:#6EE7B7;">🎮 โหมดฝึกจริงตามอวาตาร์ 3D</span>
                ${awakeBadge}
              </div>
              <div style="font-size:13.5px;font-weight:800;color:#F4F2EC;">เซ็ต ${g.setNum}/${totalSets} · ทำไปแล้ว ${g.repsDone}/${targetReps} ครั้ง</div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              ${g.combo >= 2 ? `<span style="font-size:12px;font-weight:800;padding:3px 9px;border-radius:999px;background:rgba(245,176,65,0.2);border:1px solid rgba(245,176,65,0.55);color:#FDE68A;">🔥 COMBO ×${g.combo}</span>` : ''}
              <button type="button" id="${uid}_auto" class="wg-chip ${g.autoPace ? 'active' : ''}">${g.autoPace ? '⏱ นับอัตโนมัติ: เปิด' : '⏱ นับอัตโนมัติตาม 3D'}</button>
            </div>
          </div>

          <div style="height:8px;border-radius:999px;background:rgba(148,163,184,0.16);overflow:hidden;margin-bottom:10px;">
            <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#10D998,#38BDF8);transition:width .2s ease;"></div>
          </div>

          ${inRest ? `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:12px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.35);">
              <div>
                <div style="font-size:12px;color:#BAE6FD;font-weight:700;">😮‍💨 พักหายใจฟื้นพลัง — เตรียมเซ็ตที่ ${g.setNum}/${totalSets}</div>
                <div style="font-size:24px;font-weight:800;color:#F5B041;font-variant-numeric:tabular-nums;">${g.restLeft} วินาที</div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" id="${uid}_sip" class="wg-chip" style="border-color:rgba(56,189,248,0.55);color:#BAE6FD;">💧 จิบน้ำ +150 มล.</button>
                <button type="button" id="${uid}_skiprest" class="wg-chip active">ข้ามพัก ลุยต่อ ▶</button>
              </div>
            </div>
          ` : `
            <button type="button" class="wg-rep-btn" id="${uid}_tap">
              ⚡ แตะนับครั้ง (${g.repsDone + 1} / ${targetReps}) — ทำตามจังหวะ 3D!
            </button>
          `}
        </div>`;

      containerEl.querySelector(`#${uid}_tap`)?.addEventListener('click', (e) => countOneRep(e.currentTarget));
      containerEl.querySelector(`#${uid}_auto`)?.addEventListener('click', () => {
        g.autoPace = !g.autoPace;
        if (g.autoTimer) { clearInterval(g.autoTimer); g.autoTimer = null; }
        if (g.autoPace && g.restLeft <= 0) {
          g.autoTimer = setInterval(() => {
            if (!containerEl.isConnected) { clearTimers(); return; }
            if (g.restLeft <= 0) countOneRep(containerEl.querySelector(`#${uid}_tap`));
          }, 3800);
        }
        render();
      });
      containerEl.querySelector(`#${uid}_skiprest`)?.addEventListener('click', () => {
        if (g.restTimer) { clearInterval(g.restTimer); g.restTimer = null; }
        g.restLeft = 0;
        playSfx('combo');
        render();
      });
      containerEl.querySelector(`#${uid}_sip`)?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        playSfx('water');
        haptic(20);
        floatPopup(btn, '💧 +150 มล. · +10 XP!', '#38BDF8');
        try {
          await fetch('/api/weight/water', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ml: 150 }),
          });
          if (typeof opts.onWaterSip === 'function') opts.onWaterSip();
        } catch (_) {}
      });
    }

    async function countOneRep(anchorEl) {
      g.repsDone += 1;
      g.combo += 1;
      haptic(g.repsDone >= targetReps ? [30, 40, 55] : 16);

      if (g.repsDone >= targetReps) {
        // Set Completed!! Celebrate in 3D + Award XP + Boss DMG!
        playSfx('quest_claim');
        burstConfetti(anchorEl || containerEl, { count: 40 });
        if (typeof opts.onCelebrate === 'function') opts.onCelebrate();
        try {
          const r = await fetch('/api/health-ai/gamify/workout-set', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ exerciseName: exercise.name, reps: targetReps, combo: g.combo, setNum: g.setNum }),
          });
          const j = await r.json();
          floatPopup(anchorEl || containerEl, `🏆 จบเซ็ต ${g.setNum}! +${j.xp || 35} XP · −${j.bossDmg || 120} DMG`, '#10D998');
          if (typeof opts.onSetCompleted === 'function') opts.onSetCompleted(j);
        } catch (_) {
          floatPopup(anchorEl || containerEl, `🏆 จบเซ็ต ${g.setNum}! เยี่ยมมากครับนายท่าน`, '#10D998');
        }

        g.repsDone = 0;
        if (g.setNum < totalSets) {
          g.setNum += 1;
          g.restLeft = restSecDefault;
          if (g.restTimer) clearInterval(g.restTimer);
          g.restTimer = setInterval(() => {
            if (!containerEl.isConnected) { clearTimers(); return; }
            g.restLeft -= 1;
            if (g.restLeft <= 3 && g.restLeft > 0) playSfx('rep');
            if (g.restLeft <= 0) {
              clearInterval(g.restTimer);
              g.restTimer = null;
              playSfx('combo');
              haptic([25, 35, 35]);
            }
            render();
          }, 1000);
        } else {
          if (g.autoTimer) { clearInterval(g.autoTimer); g.autoTimer = null; g.autoPace = false; }
          g.setNum = 1;
          if (typeof opts.onExerciseCompleted === 'function') opts.onExerciseCompleted();
        }
      } else {
        playSfx(g.combo % 5 === 0 ? 'combo' : 'rep');
        floatPopup(anchorEl || containerEl, g.combo % 5 === 0 ? `🔥 COMBO ×${g.combo}!` : `+1 (${g.repsDone}/${targetReps})`, '#38BDF8');
      }
      render();
    }

    render();
    return { destroy: clearTimers, isActive, isTimerRunning };
  }

  // ── Personal 3D Avatar Studio Modal (Photo -> AI 3D DNA + Blender + Future 80kg + GLB Import) ──
  function openAvatarStudioModal({ avatarProfile, currentKg = 103.2, goalKg = 80.0, startKg = 104.0, onUpdated } = {}) {
    injectStyles();
    document.getElementById('wahid-avatar-studio-modal')?.remove();

    let prof = JSON.parse(JSON.stringify(avatarProfile || { mode: 'mpfb3d', dna: {} }));
    let dna = { ...(prof.dna || {}) };
    let previewStage = null;
    let pollTimer = null;
    let activeSubTab = 'photo'; // 'photo' | 'future' | 'glb'

    const bg = document.createElement('div');
    bg.id = 'wahid-avatar-studio-modal';
    bg.className = 'wg-modal-bg';

    const skinSwatches = ['#F1D1B5', '#DFB695', '#C89876', '#B07D5C', '#8F6043', '#6A442E'];
    const shirtSwatches = ['#162A3A', '#0F172A', '#064E3B', '#1E3A8A', '#3B1E4A', '#7F1D1D'];
    const accentSwatches = ['#10D998', '#38BDF8', '#F5B041', '#F44F6D', '#A78BFA'];

    bg.innerHTML = `
      <div class="wg-modal">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid rgba(148,163,184,0.16);">
          <div>
            <h2 style="margin:0;font-size:18px;font-weight:800;display:flex;align-items:center;gap:8px;">
              🧬 สตูดิโอสร้างอวาตาร์ 3D ส่วนตัวของนายท่าน
              <span style="font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(16,217,152,0.16);border:1px solid rgba(16,217,152,0.4);color:#6EE7B7;">MPFB2 + Mixamo 3D</span>
            </h2>
            <div style="font-size:12.5px;color:#94A3B8;margin-top:2px;">อัปโหลดรูปถ่ายให้ AI ปรับหุ่น 3D มีโครงกระดูกเล่นท่าเวท 18 ท่า · จำลองร่างฟิต 80 กก. · หรือนำเข้าไฟล์ .GLB หน้าจริง</div>
          </div>
          <button type="button" id="was_close" class="wg-chip" style="padding:7px 12px;">✕ ปิด</button>
        </div>

        <div class="wg-studio-grid">
          <!-- Left: Live Interactive 3D Preview Stage -->
          <div>
            <div id="was_3d_host"></div>
            <div id="was_compliment" style="margin-top:10px;padding:10px 12px;border-radius:12px;background:rgba(16,217,152,0.09);border:1px solid rgba(16,217,152,0.26);font-size:12.5px;line-height:1.5;color:#E2E8F0;">
              🎩 ${esc(dna.wahidCompliment || 'อัปโหลดรูปถ่ายหรือปรับแต่งลุคของนายท่าน แล้วดูผลสดๆ บนหุ่น 3D ได้เลยครับ')}
            </div>
            <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
              <button type="button" class="wg-chip active" data-was-pose="idle">🧍 ยืนเท่ๆ</button>
              <button type="button" class="wg-chip" data-was-pose="chair_squat">🏋️ ลองท่าสควอท</button>
              <button type="button" class="wg-chip" data-was-pose="wall_pushup">💪 วิดพื้นผนัง</button>
              <button type="button" class="wg-chip" data-was-pose="farmer_carry">🚶 เดินถือของ</button>
            </div>
          </div>

          <!-- Right: 3 Clean Tabs -->
          <div>
            <div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap;">
              <button type="button" class="wg-chip active" data-was-tab="photo">📸 จากรูปถ่าย + ปรับแต่ง</button>
              <button type="button" class="wg-chip" data-was-tab="future">✨ ภาพร่างฟิต 80 กก.</button>
              <button type="button" class="wg-chip" data-was-tab="glb">🎭 นำเข้า .GLB หน้าจริง</button>
            </div>

            <!-- TAB 1: Photo Upload + Live DNA Customization -->
            <div id="was_pane_photo">
              <div style="padding:12px;border-radius:14px;background:rgba(18,28,46,0.85);border:1px dashed rgba(56,189,248,0.45);margin-bottom:12px;">
                <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
                  <div id="was_photo_thumb" style="width:64px;height:64px;border-radius:14px;background:#0F172A;border:1px solid rgba(148,163,184,0.25);overflow:hidden;display:flex;align-items:center;justify-content:center;font-size:26px;flex:none;">
                    ${prof.photoUrl ? `<img src="${esc(prof.photoUrl)}" style="width:100%;height:100%;object-fit:cover;">` : '📷'}
                  </div>
                  <div style="flex:1;min-width:170px;">
                    <b style="font-size:13px;">อัปโหลดรูปถ่ายหน้าตรงของนายท่าน</b>
                    <div style="font-size:11.5px;color:#94A3B8;margin:2px 0 8px;">AI (Gemini Vision) จะวิเคราะห์โทนผิว โครงหน้า ทรงผม หนวด แว่น และชุดกีฬาให้ตรงกับตัวจริง</div>
                    <input type="file" id="was_photo_input" accept="image/*" style="display:none;">
                    <div style="display:flex;gap:7px;flex-wrap:wrap;">
                      <button type="button" id="was_pick_photo" class="wg-claim-btn" style="background:linear-gradient(135deg,#10D998,#38BDF8);">📸 เลือกรูปถ่าย / ถ่ายเซลฟี</button>
                      <button type="button" id="was_blender_btn" class="wg-chip" style="border-color:rgba(139,133,255,0.5);color:#C4B5FD;">🧬 ปั้น 3D เฉพาะตัว (Blender)</button>
                    </div>
                  </div>
                </div>
                <div id="was_photo_status" style="font-size:12px;color:#6EE7B7;margin-top:8px;display:none;"></div>
              </div>

              <div style="display:grid;gap:10px;font-size:12.5px;">
                <div>
                  <span style="color:#94A3B8;font-weight:700;">ทรงผม:</span>
                  <div class="wg-chip-row" id="was_hair_row">
                    ${[['short_fade', 'รองทรงสั้น (Fade)'], ['side_part', 'แสกข้างสุภาพ'], ['buzz', 'สกินเฮด/สั้นเกรียน'], ['bald', 'ไม่มีผม']].map(([k, l]) =>
                      `<button type="button" class="wg-chip ${dna.hairStyle === k ? 'active' : ''}" data-dna-hair="${k}">${l}</button>`
                    ).join('')}
                  </div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                  <div>
                    <span style="color:#94A3B8;font-weight:700;">หนวดเครา:</span>
                    <div class="wg-chip-row" id="was_beard_row">
                      ${[['none', 'เกลี้ยง'], ['stubble', 'เคราจาง'], ['short_beard', 'เคราสั้น']].map(([k, l]) =>
                        `<button type="button" class="wg-chip ${dna.facialHair === k ? 'active' : ''}" data-dna-beard="${k}">${l}</button>`
                      ).join('')}
                    </div>
                  </div>
                  <div>
                    <span style="color:#94A3B8;font-weight:700;">แว่นตา:</span>
                    <div class="wg-chip-row" id="was_glasses_row">
                      ${[['none', 'ไม่ใส่'], ['rect', 'ใส่แว่น']].map(([k, l]) =>
                        `<button type="button" class="wg-chip ${dna.glasses === k ? 'active' : ''}" data-dna-glasses="${k}">${l}</button>`
                      ).join('')}
                    </div>
                  </div>
                </div>
                <div>
                  <span style="color:#94A3B8;font-weight:700;">โทนสีผิว:</span>
                  <div class="wg-chip-row" id="was_skin_row">
                    ${skinSwatches.map((hex) => `<button type="button" class="wg-swatch ${(dna.skinToneHex || '').toUpperCase() === hex ? 'active' : ''}" data-dna-skin="${hex}" style="background:${hex};" title="${hex}"></button>`).join('')}
                  </div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                  <div>
                    <span style="color:#94A3B8;font-weight:700;">สีเสื้อกีฬา:</span>
                    <div class="wg-chip-row" id="was_shirt_row">
                      ${shirtSwatches.map((hex) => `<button type="button" class="wg-swatch ${(dna.shirtColorHex || '').toUpperCase() === hex ? 'active' : ''}" data-dna-shirt="${hex}" style="background:${hex};"></button>`).join('')}
                    </div>
                  </div>
                  <div>
                    <span style="color:#94A3B8;font-weight:700;">แถบพลังงาน:</span>
                    <div class="wg-chip-row" id="was_accent_row">
                      ${accentSwatches.map((hex) => `<button type="button" class="wg-swatch ${(dna.accentColorHex || '').toUpperCase() === hex ? 'active' : ''}" data-dna-accent="${hex}" style="background:${hex};"></button>`).join('')}
                    </div>
                  </div>
                </div>
                <div style="display:flex;gap:8px;margin-top:4px;">
                  <button type="button" id="was_save_dna" class="wg-claim-btn" style="flex:1;background:linear-gradient(135deg,#10D998,#059669);color:#041310;">💾 บันทึกรูปลักษณ์ 3D ของผม</button>
                </div>
              </div>
            </div>

            <!-- TAB 2: AI Future Fit 80 kg Portrait -->
            <div id="was_pane_future" style="display:none;">
              <div style="padding:13px;border-radius:14px;background:rgba(18,28,46,0.9);border:1px solid rgba(245,176,65,0.32);">
                <b style="font-size:14px;color:#FDE68A;">✨ กระจกแห่งอนาคต — ดูตัวนายท่านตอนหุ่นฟิต ${goalKg} กก.</b>
                <p style="font-size:12.5px;color:#CBD5E1;margin:6px 0 10px;line-height:1.55;">
                  AI (Gemini Image) จะใช้ใบหน้าจริงจากรูปถ่ายของนายท่าน สร้างภาพพอร์ตเทรตร่างฟิตเป้าหมาย ${goalKg} กก. เพื่อเป็นแรงบันดาลใจทุกครั้งที่เปิดระบบสุขภาพครับ
                </p>
                <div id="was_future_img_wrap" style="border-radius:14px;overflow:hidden;background:#070C16;border:1px solid rgba(148,163,184,0.2);min-height:220px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;">
                  ${prof.futurePortraitUrl
                    ? `<img src="${esc(prof.futurePortraitUrl)}" style="width:100%;max-height:320px;object-fit:contain;display:block;">`
                    : `<div style="color:#94A3B8;font-size:12.5px;padding:24px;text-align:center;">ยังไม่ได้สร้างภาพเป้าหมาย — อัปโหลดรูปถ่ายในแท็บแรก แล้วกดปุ่มด้านล่างได้เลยครับ</div>`}
                </div>
                <button type="button" id="was_gen_future" class="wg-claim-btn" style="width:100%;padding:10px;font-size:13.5px;">✨ สร้างภาพตัวผมตอนหุ่นฟิต ${goalKg} กก. ด้วย AI</button>
                <div id="was_future_status" style="font-size:12px;color:#BAE6FD;margin-top:7px;"></div>
              </div>
            </div>

            <!-- TAB 3: Direct Photorealistic GLB Upload (MetaPerson / Avaturn / Mixamo) -->
            <div id="was_pane_glb" style="display:none;">
              <div style="padding:13px;border-radius:14px;background:rgba(18,28,46,0.9);border:1px solid rgba(56,189,248,0.34);font-size:12.5px;line-height:1.6;">
                <b style="font-size:14px;color:#BAE6FD;">🎭 นำเข้าโมเดล 3D หน้าจริง 100% (.GLB)</b>
                <p style="color:#CBD5E1;margin:6px 0 10px;">
                  หากนายท่านอยากได้ <b>ใบหน้า 3D สมจริงเหมือนถ่ายสแกน 100%</b> สามารถสร้างฟรี 1 ตัวแรกได้ที่ MetaPerson Creator (ใช้เซลฟี 1 รูป ~1 นาที) แล้วดาวน์โหลดเป็นไฟล์ <code>.glb</code> มาโยนเข้าช่องนี้ — ระบบจะสวมโครงกระดูกท่าเวททั้ง 18 ท่าให้อัตโนมัติครับ!
                </p>
                <ol style="margin:0 0 12px 18px;padding:0;color:#CBD5E1;">
                  <li>เปิด <a href="https://metaperson.avatarsdk.com/" target="_blank" rel="noopener" style="color:#38BDF8;font-weight:700;">MetaPerson Creator ↗</a> (สร้างและดาวน์โหลด .GLB ตัวแรกฟรี)</li>
                  <li>อัปโหลดเซลฟี → เลือกชุดกีฬา → กด Export เป็น <b>GLB</b></li>
                  <li>เลือกไฟล์ <code>.glb</code> ด้านล่าง ระบบจะติดตั้งและ animate ทันที</li>
                </ol>
                <input type="file" id="was_glb_input" accept=".glb,model/gltf-binary" style="display:none;">
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <button type="button" id="was_pick_glb" class="wg-claim-btn" style="flex:1;background:linear-gradient(135deg,#38BDF8,#6366F1);color:#fff;">📦 อัปโหลดไฟล์ .GLB ของผม</button>
                  <button type="button" id="was_reset_glb" class="wg-chip" style="border-color:rgba(244,79,109,0.5);color:#FDA4AF;${prof.isCustomGlb ? '' : 'display:none;'}">↩ กลับใช้หุ่นต้นแบบ Bio-Twin</button>
                </div>
                <div id="was_glb_status" style="font-size:12px;color:#6EE7B7;margin-top:8px;">${prof.isCustomGlb ? `✅ กำลังใช้งาน: ${esc(prof.customGlbLabel || 'Custom GLB')}` : ''}</div>
              </div>
            </div>
          </div>
        </div>
      </div>`;

    document.body.appendChild(bg);

    function closeModal() {
      if (pollTimer) clearInterval(pollTimer);
      if (previewStage) previewStage.cleanup();
      global.WahidWakeLock?.release('avatar_build');
      bg.remove();
    }
    bg.querySelector('#was_close').addEventListener('click', closeModal);
    bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(); });

    // Mount live 3D Preview Stage inside Modal
    function initPreview() {
      if (!window.WahidAvatar3D) return;
      previewStage = window.WahidAvatar3D.mountAvatarStage(bg.querySelector('#was_3d_host'), {
        glbUrl: prof.glbUrl,
        dna,
        currentKg,
        goalKg,
        startKg,
        height: 360,
        animKey: 'idle',
        badge: prof.isCustomGlb ? `🎭 ${prof.customGlbLabel || '3D Avatar ส่วนตัว'}` : '🧬 3D Bio-Twin ส่วนตัว',
        autoRotate: false,
      });
    }
    if (window.WahidAvatar3D) initPreview();
    else window.addEventListener('wahid-avatar3d-ready', initPreview, { once: true });

    // Pose quick-test buttons
    bg.querySelectorAll('[data-was-pose]').forEach((b) => {
      b.addEventListener('click', () => {
        bg.querySelectorAll('[data-was-pose]').forEach((x) => x.classList.toggle('active', x === b));
        previewStage?.setExercise(b.dataset.wasPose);
        playSfx('tap');
      });
    });

    // Sub-tab switcher
    bg.querySelectorAll('[data-was-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeSubTab = b.dataset.wasTab;
        bg.querySelectorAll('[data-was-tab]').forEach((x) => x.classList.toggle('active', x === b));
        ['photo', 'future', 'glb'].forEach((k) => {
          const p = bg.querySelector(`#was_pane_${k}`);
          if (p) p.style.display = k === activeSubTab ? 'block' : 'none';
        });
      });
    });

    // Live DNA swatch/chip updates (instant 60fps feedback!)
    bg.querySelectorAll('[data-dna-hair]').forEach((b) => b.addEventListener('click', () => {
      dna.hairStyle = b.dataset.dnaHair;
      bg.querySelectorAll('[data-dna-hair]').forEach((x) => x.classList.toggle('active', x === b));
      previewStage?.applyDna(dna);
    }));
    bg.querySelectorAll('[data-dna-beard]').forEach((b) => b.addEventListener('click', () => {
      dna.facialHair = b.dataset.dnaBeard;
      bg.querySelectorAll('[data-dna-beard]').forEach((x) => x.classList.toggle('active', x === b));
      previewStage?.applyDna(dna);
    }));
    bg.querySelectorAll('[data-dna-glasses]').forEach((b) => b.addEventListener('click', () => {
      dna.glasses = b.dataset.dnaGlasses;
      bg.querySelectorAll('[data-dna-glasses]').forEach((x) => x.classList.toggle('active', x === b));
      previewStage?.applyDna(dna);
    }));
    bg.querySelectorAll('[data-dna-skin]').forEach((b) => b.addEventListener('click', () => {
      dna.skinToneHex = b.dataset.dnaSkin;
      bg.querySelectorAll('[data-dna-skin]').forEach((x) => x.classList.toggle('active', x === b));
      previewStage?.applyDna(dna);
    }));
    bg.querySelectorAll('[data-dna-shirt]').forEach((b) => b.addEventListener('click', () => {
      dna.shirtColorHex = b.dataset.dnaShirt;
      bg.querySelectorAll('[data-dna-shirt]').forEach((x) => x.classList.toggle('active', x === b));
      previewStage?.applyDna(dna);
    }));
    bg.querySelectorAll('[data-dna-accent]').forEach((b) => b.addEventListener('click', () => {
      dna.accentColorHex = b.dataset.dnaAccent;
      bg.querySelectorAll('[data-dna-accent]').forEach((x) => x.classList.toggle('active', x === b));
      previewStage?.applyDna(dna);
    }));

    // Save DNA changes
    bg.querySelector('#was_save_dna').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'กำลังบันทึก…';
      try {
        const res = await fetch('/api/health-ai/avatar/update-dna', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dna }),
        });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || 'บันทึกไม่สำเร็จ');
        prof = j.avatar;
        playSfx('combo');
        previewStage?.triggerCelebration();
        floatPopup(btn, '✅ บันทึกอวาตาร์ 3D เรียบร้อย!', '#10D998');
        if (typeof onUpdated === 'function') onUpdated(prof);
      } catch (err) {
        if (window.LabUX?.toast) window.LabUX.toast('❌ ' + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = '💾 บันทึกรูปลักษณ์ 3D ของผม';
      }
    });

    // Photo Upload -> Gemini Vision -> Live 3D Update!
    const photoInput = bg.querySelector('#was_photo_input');
    bg.querySelector('#was_pick_photo').addEventListener('click', () => photoInput.click());
    photoInput.addEventListener('change', async () => {
      const file = photoInput.files?.[0];
      if (!file) return;
      const stEl = bg.querySelector('#was_photo_status');
      stEl.style.display = 'block';
      stEl.textContent = '🧠 AI กำลังวิเคราะห์รูปถ่าย (โทนผิว โครงหน้า ทรงผม หนวด แว่น)…';

      // Downscale cleanly to max 1024px JPEG so upload is lightning fast on mobile!
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const rd = new FileReader();
          rd.onerror = () => reject(new Error('อ่านรูปไม่สำเร็จ'));
          rd.onload = () => {
            const img = new Image();
            img.onerror = () => resolve(rd.result);
            img.onload = () => {
              const maxSide = 1024;
              const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
              const c = document.createElement('canvas');
              c.width = Math.round(img.width * scale);
              c.height = Math.round(img.height * scale);
              c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
              resolve(c.toDataURL('image/jpeg', 0.88));
            };
            img.src = rd.result;
          };
          rd.readAsDataURL(file);
        });
        bg.querySelector('#was_photo_thumb').innerHTML = `<img src="${dataUrl}" style="width:100%;height:100%;object-fit:cover;">`;

        const res = await fetch('/api/health-ai/avatar/analyze-photo', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageDataUrl: dataUrl }),
        });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || 'วิเคราะห์รูปไม่สำเร็จ');
        prof = j.profile;
        dna = { ...prof.dna };
        previewStage?.applyDna(dna);
        previewStage?.triggerCelebration();
        playSfx('quest_claim');
        burstConfetti(bg.querySelector('#was_pick_photo'), { count: 36 });
        bg.querySelector('#was_compliment').textContent = `🎩 ${dna.wahidCompliment || 'อัปเดตหุ่น 3D ตามรูปถ่ายเรียบร้อยครับ!'}`;
        stEl.textContent = `✅ วิเคราะห์สำเร็จ (${j.model}) +40 XP! ปรับหุ่น 3D ตรงตามตัวนายท่านแล้วครับ`;
        // Sync active chips
        bg.querySelectorAll('[data-dna-hair]').forEach((x) => x.classList.toggle('active', x.dataset.dnaHair === dna.hairStyle));
        bg.querySelectorAll('[data-dna-beard]').forEach((x) => x.classList.toggle('active', x.dataset.dnaBeard === dna.facialHair));
        bg.querySelectorAll('[data-dna-glasses]').forEach((x) => x.classList.toggle('active', x.dataset.dnaGlasses === dna.glasses));
        if (typeof onUpdated === 'function') onUpdated(prof);
      } catch (err) {
        stEl.style.color = '#FCA5A5';
        stEl.textContent = '❌ ' + err.message;
      }
    });

    // Bespoke Blender MPFB2 Worker Rebuild
    bg.querySelector('#was_blender_btn').addEventListener('click', async () => {
      const stEl = bg.querySelector('#was_photo_status');
      stEl.style.display = 'block';
      stEl.style.color = '#C4B5FD';
      stEl.textContent = '🧬 กำลังส่งงานไปเครื่องลูกข่าย Blender (asridaytrade) ปั้นโมเดล 3D เฉพาะตัว…';
      try {
        await fetch('/api/health-ai/avatar/update-dna', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dna }),
        });
        const res = await fetch('/api/health-ai/avatar/rebuild-blender', { method: 'POST', credentials: 'same-origin' });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || 'สั่งงานไม่สำเร็จ');
        if (pollTimer) clearInterval(pollTimer);
        global.WahidWakeLock?.acquire('avatar_build', 'ปั้นอวาตาร์ 3D');
        pollTimer = setInterval(async () => {
          try {
            const pr = await fetch('/api/health-ai/avatar/build-status', { credentials: 'same-origin' });
            const pj = await pr.json();
            const jb = pj.buildJob;
            if (!jb) return;
            stEl.textContent = `🧬 [${jb.progress || 0}%] ${jb.message || 'กำลังปั้นหุ่น 3D…'}`;
            if (jb.status === 'completed') {
              clearInterval(pollTimer); pollTimer = null;
              global.WahidWakeLock?.release('avatar_build');
              stEl.style.color = '#6EE7B7';
              prof = pj.avatar;
              previewStage?.loadModel(prof.glbUrl, '🧬 AI Blender 3D (เฉพาะตัว)');
              previewStage?.triggerCelebration();
              playSfx('level_up');
              burstConfetti(stEl, { count: 48 });
              if (typeof onUpdated === 'function') onUpdated(prof);
            } else if (jb.status === 'failed') {
              clearInterval(pollTimer); pollTimer = null;
              global.WahidWakeLock?.release('avatar_build');
              stEl.style.color = '#FDE68A';
            }
          } catch (_) {}
        }, 2500);
      } catch (err) {
        stEl.style.color = '#FCA5A5';
        stEl.textContent = '❌ ' + err.message;
      }
    });

    // Generate Future Fit 80kg AI Portrait
    bg.querySelector('#was_gen_future').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const stEl = bg.querySelector('#was_future_status');
      btn.disabled = true;
      btn.textContent = '⏳ AI กำลังวาดภาพตัวนายท่านร่างฟิต 80 กก. (ราว 15–25 วิ)…';
      stEl.textContent = '';
      try {
        const res = await fetch('/api/health-ai/avatar/future-portrait', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentKg, goalKg }),
        });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || 'สร้างภาพไม่สำเร็จ');
        prof = j.profile;
        bg.querySelector('#was_future_img_wrap').innerHTML = `<img src="${esc(prof.futurePortraitUrl)}" style="width:100%;max-height:340px;object-fit:contain;display:block;">`;
        stEl.style.color = '#6EE7B7';
        stEl.textContent = `✅ สร้างภาพเป้าหมายร่างฟิต ${goalKg} กก. เรียบร้อย (+50 XP)!`;
        playSfx('quest_claim');
        burstConfetti(btn, { count: 42 });
        if (typeof onUpdated === 'function') onUpdated(prof);
      } catch (err) {
        stEl.style.color = '#FCA5A5';
        stEl.textContent = '❌ ' + err.message;
      } finally {
        btn.disabled = false;
        btn.textContent = `✨ สร้างภาพตัวผมตอนหุ่นฟิต ${goalKg} กก. ด้วย AI`;
      }
    });

    // Upload Custom GLB (MetaPerson / Avaturn / Mixamo)
    const glbInput = bg.querySelector('#was_glb_input');
    bg.querySelector('#was_pick_glb').addEventListener('click', () => glbInput.click());
    glbInput.addEventListener('change', async () => {
      const file = glbInput.files?.[0];
      if (!file) return;
      const stEl = bg.querySelector('#was_glb_status');
      stEl.style.color = '#BAE6FD';
      stEl.textContent = `📦 กำลังอัปโหลด ${file.name} (${(file.size / 1048576).toFixed(1)} MB) และเชื่อมโครงกระดูก 18 ท่า…`;
      try {
        const b64 = await new Promise((resolve, reject) => {
          const rd = new FileReader();
          rd.onerror = () => reject(new Error('อ่านไฟล์ .glb ไม่สำเร็จ'));
          rd.onload = () => resolve(rd.result);
          rd.readAsDataURL(file);
        });
        const res = await fetch('/api/health-ai/avatar/upload-glb', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ glbBase64: b64, filename: file.name }),
        });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || 'อัปโหลด .glb ไม่สำเร็จ');
        prof = j.profile;
        await previewStage?.loadModel(prof.glbUrl, `🎭 ${prof.customGlbLabel}`);
        previewStage?.triggerCelebration();
        playSfx('level_up');
        burstConfetti(stEl, { count: 50 });
        stEl.style.color = '#6EE7B7';
        stEl.textContent = `✅ ติดตั้งโมเดลหน้าจริง (${file.name}) +100 XP เรียบร้อย! ลองกดปุ่มท่าสควอทด้านซ้ายได้เลยครับ`;
        const resetBtn = bg.querySelector('#was_reset_glb');
        if (resetBtn) resetBtn.style.display = '';
        if (typeof onUpdated === 'function') onUpdated(prof);
      } catch (err) {
        stEl.style.color = '#FCA5A5';
        stEl.textContent = '❌ ' + err.message;
      }
    });

    bg.querySelector('#was_reset_glb')?.addEventListener('click', async () => {
      const res = await fetch('/api/health-ai/avatar/reset-base', { method: 'POST', credentials: 'same-origin' });
      const j = await res.json();
      if (j.ok) {
        prof = j.profile;
        await previewStage?.loadModel(prof.glbUrl, '🧬 3D Bio-Twin ส่วนตัว');
        previewStage?.applyDna(dna);
        bg.querySelector('#was_reset_glb').style.display = 'none';
        const stEl = bg.querySelector('#was_glb_status');
        if (stEl) { stEl.style.color = '#6EE7B7'; stEl.textContent = '↩ กลับมาใช้หุ่นต้นแบบ Bio-Twin เรียบร้อยครับ'; }
        if (typeof onUpdated === 'function') onUpdated(prof);
      }
    });
  }

  global.WahidGamify = {
    playSfx,
    haptic,
    setSfxEnabled,
    isSfxEnabled,
    floatPopup,
    burstConfetti,
    renderGamifyArena,
    mountWorkoutGameBar,
    openAvatarStudioModal,
  };
})(window);
