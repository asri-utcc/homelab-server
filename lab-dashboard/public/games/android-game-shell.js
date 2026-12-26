/* android-game-shell.js — Homelab Game Zone Native Android & FX Shell
 * รองรับ Homelab Android WebView + PWA + Mobile Touch + Haptics + Canvas FX
 */
(function () {
  'use strict';
  if (window.GameShell) return;

  const ua = navigator.userAgent || '';
  const isAndroidApp = Boolean(window.HomelabAndroid) || /HomelabAndroid/i.test(ua);
  const isTouch = 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0;

  // Tag document root immediately for Android App & touch CSS hooks
  const root = document.documentElement;
  if (isAndroidApp) root.classList.add('in-homelab-android');
  if (isTouch) root.classList.add('is-touch-device');

  // Opt out of lab-ux.js Pull-to-Refresh on game pages so swipes never reload
  const applyNoPtr = () => {
    if (document.body) {
      document.body.setAttribute('data-lux-noptr', '1');
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyNoPtr, { once: true });
  } else {
    applyNoPtr();
  }

  // Activate keep-awake & strict overscroll lock only on individual game pages (not the scrollable /games hub)
  const isGamePage = /\/games\/.+\.html/i.test(window.location.pathname);

  // Inject shared Android-friendly CSS (safe areas, no text selection, crisp touch, glass polish)
  const SHELL_CSS = `
    html, body {
      -webkit-tap-highlight-color: transparent;
      -webkit-touch-callout: none;
    }
    ${isGamePage ? `
    html, body {
      overscroll-behavior: none;
      user-select: none;
      -webkit-user-select: none;
    }
    ` : `
    html, body {
      overscroll-behavior-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    `}
    input, textarea, select {
      user-select: auto;
      -webkit-user-select: auto;
    }
    .topbar, .gz-topbar {
      padding-top: max(10px, env(safe-area-inset-top, 0px)) !important;
      padding-left: max(14px, env(safe-area-inset-left, 0px)) !important;
      padding-right: max(14px, env(safe-area-inset-right, 0px)) !important;
    }
    body {
      padding-bottom: env(safe-area-inset-bottom, 0px);
    }
    html.in-homelab-android .hide-in-android-app {
      display: none !important;
    }
    #gz-fx-canvas {
      position: fixed;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 9998;
    }
    .gz-android-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      background: rgba(52, 211, 153, 0.16);
      color: #6ee7b7;
      border: 1px solid rgba(52, 211, 153, 0.35);
      letter-spacing: 0.2px;
    }
    @media (max-width: 640px) {
      button, .btn, .gz-btn {
        min-height: 38px;
      }
    }
  `;
  const styleEl = document.createElement('style');
  styleEl.id = 'gz-android-shell-css';
  styleEl.textContent = SHELL_CSS;
  (document.head || root).appendChild(styleEl);

  // Keep screen awake inside Homelab Android App while playing
  let wakeLockSentinel = null;
  function setKeepAwake(on) {
    try {
      window.HomelabAndroid?.setKeepScreenOn?.(Boolean(on));
    } catch (_) {}
    if (on && 'wakeLock' in navigator && !wakeLockSentinel) {
      navigator.wakeLock.request('screen').then((s) => {
        wakeLockSentinel = s;
        s.addEventListener('release', () => { wakeLockSentinel = null; });
      }).catch(() => {});
    } else if (!on && wakeLockSentinel) {
      wakeLockSentinel.release().catch(() => {});
      wakeLockSentinel = null;
    }
  }

  if (isGamePage) {
    setKeepAwake(true);
    document.addEventListener('visibilitychange', () => {
      setKeepAwake(document.visibilityState === 'visible');
    });
    window.addEventListener('pagehide', () => setKeepAwake(false));
  }

  // Haptic feedback engine (Android WebView + Chrome support navigator.vibrate)
  const HAPTIC_KEY = 'homelab_games_haptic_v1';
  let hapticEnabled = true;
  try {
    const saved = localStorage.getItem(HAPTIC_KEY);
    if (saved !== null) hapticEnabled = saved === '1';
  } catch (_) {}

  const HAPTIC_PATTERNS = {
    tap: 10,
    soft: 16,
    place: 22,
    combo: [18, 28, 32],
    success: [20, 40, 28],
    error: [35, 30, 35],
    win: [24, 45, 24, 45, 60],
  };

  function haptic(type = 'tap') {
    if (!hapticEnabled) return;
    const pat = HAPTIC_PATTERNS[type] || 12;
    try {
      if (typeof navigator.vibrate === 'function') {
        navigator.vibrate(pat);
      }
    } catch (_) {}
  }

  function setHapticEnabled(on) {
    hapticEnabled = Boolean(on);
    try { localStorage.setItem(HAPTIC_KEY, hapticEnabled ? '1' : '0'); } catch (_) {}
    if (hapticEnabled) haptic('tap');
    return hapticEnabled;
  }

  // Lightweight 60fps Canvas Particle & Celebration Overlay
  let fxCanvas = null;
  let fxCtx = null;
  let particles = [];
  let rings = [];
  let rafId = 0;

  function ensureFxCanvas() {
    if (fxCanvas && fxCanvas.isConnected) return fxCtx;
    if (!document.body) return null;
    fxCanvas = document.createElement('canvas');
    fxCanvas.id = 'gz-fx-canvas';
    fxCanvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(fxCanvas);
    fxCtx = fxCanvas.getContext('2d');
    const resize = () => {
      if (!fxCanvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      fxCanvas.width = Math.round(window.innerWidth * dpr);
      fxCanvas.height = Math.round(window.innerHeight * dpr);
      if (fxCtx) fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });
    return fxCtx;
  }

  function tickFx() {
    if (!fxCtx || (!particles.length && !rings.length)) {
      if (fxCtx && fxCanvas) fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      rafId = 0;
      return;
    }
    fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.radius += (r.maxRadius - r.radius) * 0.16;
      r.alpha *= 0.89;
      if (r.alpha < 0.02) {
        rings.splice(i, 1);
        continue;
      }
      fxCtx.save();
      fxCtx.beginPath();
      fxCtx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      fxCtx.strokeStyle = r.color;
      fxCtx.globalAlpha = r.alpha;
      fxCtx.lineWidth = r.width;
      fxCtx.stroke();
      fxCtx.restore();
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= 0.985;
      p.rot += p.vrot;
      p.life -= p.decay;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      fxCtx.save();
      fxCtx.translate(p.x, p.y);
      fxCtx.rotate(p.rot);
      fxCtx.globalAlpha = Math.max(0, p.life);
      fxCtx.fillStyle = p.color;
      if (p.shape === 'rect') {
        fxCtx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      } else {
        fxCtx.beginPath();
        fxCtx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
        fxCtx.fill();
      }
      fxCtx.restore();
    }

    rafId = requestAnimationFrame(tickFx);
  }

  const DEFAULT_COLORS = ['#f5c451', '#34d399', '#38bdf8', '#f472b6', '#a78bfa', '#fef08a'];

  function burst(x, y, opts = {}) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = ensureFxCanvas();
    if (!ctx) return;
    const count = Math.min(opts.count || 18, 80);
    const colors = opts.colors || DEFAULT_COLORS;
    const speed = opts.speed || 5.2;
    const gravity = opts.gravity !== undefined ? opts.gravity : 0.14;
    const shape = opts.shape || 'circle';

    if (opts.ring !== false) {
      rings.push({
        x, y,
        radius: 6,
        maxRadius: opts.ringRadius || 64,
        alpha: 0.7,
        width: 2.5,
        color: colors[0],
      });
    }

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.45 + Math.random() * 0.85);
      particles.push({
        x, y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - (opts.lift || 1.2),
        gravity,
        size: (opts.size || 6) * (0.65 + Math.random() * 0.7),
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
        life: 1,
        decay: 0.018 + Math.random() * 0.016,
        color: colors[i % colors.length],
        shape,
      });
    }
    if (!rafId) rafId = requestAnimationFrame(tickFx);
  }

  function celebrate() {
    haptic('win');
    const w = window.innerWidth;
    const h = window.innerHeight;
    burst(w * 0.28, h * 0.34, { count: 28, speed: 6.8, shape: 'rect', size: 8, ringRadius: 90 });
    setTimeout(() => {
      burst(w * 0.72, h * 0.32, { count: 28, speed: 6.8, shape: 'rect', size: 8, ringRadius: 90 });
    }, 160);
    setTimeout(() => {
      burst(w * 0.5, h * 0.25, { count: 34, speed: 7.5, shape: 'rect', size: 9, ringRadius: 110 });
    }, 340);
  }

  function burstElement(el, opts = {}) {
    if (!el || !el.getBoundingClientRect) return;
    const r = el.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, opts);
  }

  // Shared Auto-Sleep / Idle Power-Saver for all Game Zone games
  const IDLE_SLEEP_MS = 3 * 60 * 1000;
  const sleepHandlers = [];
  let shellSleeping = false;
  let lastShellActivity = Date.now();
  let sleepOverlayEl = null;

  function ensureShellSleepOverlay() {
    if (sleepOverlayEl && sleepOverlayEl.isConnected) return sleepOverlayEl;
    if (!document.body) return null;
    sleepOverlayEl = document.createElement('div');
    sleepOverlayEl.id = 'gz-sleep-overlay';
    sleepOverlayEl.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:99999', 'display:none',
      'align-items:center', 'justify-content:center', 'flex-direction:column',
      'gap:12px', 'background:rgba(8,12,24,0.84)', 'backdrop-filter:blur(8px)',
      'color:#f1f5f9', 'font-family:system-ui,-apple-system,sans-serif',
      'text-align:center', 'padding:24px', 'cursor:pointer'
    ].join(';');
    sleepOverlayEl.innerHTML = `
      <div style="font-size:44px;line-height:1;">💤</div>
      <div style="font-size:19px;font-weight:700;color:#38bdf8;">โหมดพักประหยัดพลังงาน (Sleep Mode)</div>
      <div style="font-size:13px;color:#cbd5e1;max-width:340px;line-height:1.5;">
        หยุดการทำงานชั่วคราวเพื่อประหยัด RAM และแบตเตอรี่
      </div>
      <button type="button" style="margin-top:4px;padding:9px 20px;border-radius:999px;border:1px solid rgba(56,189,248,0.5);background:rgba(56,189,248,0.18);color:#bae6fd;font-size:14px;font-weight:700;cursor:pointer;">
        ▶ แตะหรือกดปุ่มใดก็ได้เพื่อเล่นต่อ
      </button>
    `;
    sleepOverlayEl.addEventListener('click', () => wakeShell());
    document.body.appendChild(sleepOverlayEl);
    return sleepOverlayEl;
  }

  function anyAutoBotActive() {
    return sleepHandlers.some((h) => {
      try { return Boolean(h.isAutoBot && h.isAutoBot()); } catch (_) { return false; }
    });
  }

  function enterShellSleep() {
    if (shellSleeping || anyAutoBotActive()) return;
    shellSleeping = true;
    setKeepAwake(false);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    sleepHandlers.forEach((h) => { try { h.onSleep && h.onSleep(); } catch (_) {} });
    if (sleepHandlers.length > 0) {
      const ov = ensureShellSleepOverlay();
      if (ov) ov.style.display = 'flex';
    }
  }

  function wakeShell() {
    lastShellActivity = Date.now();
    if (!shellSleeping) return;
    shellSleeping = false;
    if (isGamePage && document.visibilityState === 'visible') setKeepAwake(true);
    if (sleepOverlayEl) sleepOverlayEl.style.display = 'none';
    sleepHandlers.forEach((h) => { try { h.onWake && h.onWake(); } catch (_) {} });
    if (!rafId && (particles.length || rings.length)) {
      rafId = requestAnimationFrame(tickFx);
    }
  }

  function registerSleepHandler(handler) {
    if (handler && typeof handler === 'object') {
      sleepHandlers.push(handler);
    }
  }

  const markShellActivity = () => {
    lastShellActivity = Date.now();
    if (shellSleeping && !document.hidden) wakeShell();
  };
  let lastShellMove = 0;
  window.addEventListener('pointerdown', markShellActivity, { passive: true });
  window.addEventListener('touchstart', markShellActivity, { passive: true });
  window.addEventListener('keydown', markShellActivity, { passive: true });
  window.addEventListener('mousemove', () => {
    const n = Date.now();
    if (n - lastShellMove > 2000) {
      lastShellMove = n;
      lastShellActivity = n;
    }
  }, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      enterShellSleep();
    } else if (shellSleeping) {
      wakeShell();
    } else {
      lastShellActivity = Date.now();
    }
  });

  setInterval(() => {
    if (!shellSleeping && !document.hidden && (Date.now() - lastShellActivity >= IDLE_SLEEP_MS)) {
      enterShellSleep();
    }
  }, 15000);

  window.GameShell = {
    isAndroidApp,
    isTouch,
    setKeepAwake,
    haptic,
    isHapticEnabled: () => hapticEnabled,
    setHapticEnabled,
    burst,
    burstElement,
    celebrate,
    registerSleepHandler,
    isSleeping: () => shellSleeping,
  };
})();
