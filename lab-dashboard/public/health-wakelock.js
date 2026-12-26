/* ═══════════════════════════════════════════════════════════════════════════
 * Wahid Bio-OS — Screen Wake Lock & Keep-Screen-On Manager
 * Prevents mobile/tablet/desktop screens from sleeping during hands-free
 * guided activities (Craving SOS breathing / Urge Surfing, 3D/2D workouts,
 * rest timers, video guide playback, camera capture, GPS replay).
 *
 * Triple-layer reliability:
 *   1) Native Homelab Android bridge (`window.HomelabAndroid.setKeepScreenOn`)
 *   2) Standard Screen Wake Lock API (`navigator.wakeLock.request('screen')`)
 *   3) Automatic re-acquisition on `visibilitychange` (returning to the page)
 *      and first user gesture retry when browser blocks initial auto-request,
 *      plus clean release on `pagehide` so battery is never wasted elsewhere.
 * ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  const reasons = new Map(); // key -> label
  const listeners = new Set();

  let sentinel = null;
  let reqSeq = 0;
  let lastNativeOn = null;
  let needsGestureRetry = false;
  let webSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function';
  let stylesInjected = false;

  function hasNativeBridge() {
    return typeof global.HomelabAndroid === 'object' &&
      global.HomelabAndroid !== null &&
      typeof global.HomelabAndroid.setKeepScreenOn === 'function';
  }

  function injectStyles() {
    if (stylesInjected || typeof document === 'undefined') return;
    stylesInjected = true;
    const st = document.createElement('style');
    st.id = 'wahid-wakelock-css';
    st.textContent = `
      .wl-awake-pill {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 3px 9px; border-radius: 999px;
        font-size: 11px; font-weight: 700; line-height: 1.25;
        background: rgba(16, 217, 152, 0.14);
        border: 1px solid rgba(16, 217, 152, 0.38);
        color: #6EE7B7; white-space: nowrap;
        transition: opacity .2s ease, background .2s ease;
      }
      .wl-awake-pill.is-idle {
        background: rgba(148, 163, 184, 0.10);
        border-color: rgba(148, 163, 184, 0.24);
        color: #94A3B8;
      }
      .wl-awake-dot {
        width: 6px; height: 6px; border-radius: 999px;
        background: #10D998; box-shadow: 0 0 6px rgba(16, 217, 152, 0.85);
        flex: none; animation: wlAwakePulse 2.2s ease-in-out infinite;
      }
      .wl-awake-pill.is-idle .wl-awake-dot {
        background: #64748B; box-shadow: none; animation: none;
      }
      @keyframes wlAwakePulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(0.82); }
      }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  function notify() {
    const snap = getStatus();
    for (const fn of listeners) {
      try { fn(snap); } catch (_) {}
    }
    try {
      global.dispatchEvent(new CustomEvent('wahid-wakelock-change', { detail: snap }));
    } catch (_) {}
  }

  function syncNative(on, force = false) {
    if (!hasNativeBridge()) return;
    const next = Boolean(on);
    if (!force && lastNativeOn === next) return;
    lastNativeOn = next;
    try {
      global.HomelabAndroid.setKeepScreenOn(next);
    } catch (_) {}
  }

  async function acquireWebSentinel() {
    if (!webSupported) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (sentinel && !sentinel.released) return;
    const mySeq = ++reqSeq;
    try {
      const s = await navigator.wakeLock.request('screen');
      if (mySeq !== reqSeq || reasons.size === 0 || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) {
        try { await s.release(); } catch (_) {}
        return;
      }
      sentinel = s;
      needsGestureRetry = false;
      s.addEventListener('release', () => {
        if (sentinel === s) sentinel = null;
        // If still visible and reasons remain active, attempt a gentle re-acquire
        if (reasons.size > 0 && typeof document !== 'undefined' && document.visibilityState === 'visible') {
          needsGestureRetry = true;
          notify();
        } else {
          notify();
        }
      });
      notify();
    } catch (err) {
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        needsGestureRetry = true;
      }
    }
  }

  function releaseWebSentinel() {
    reqSeq += 1;
    needsGestureRetry = false;
    const cur = sentinel;
    sentinel = null;
    if (cur) {
      try { cur.release().catch(() => {}); } catch (_) {}
    }
  }

  function sync(forceNative = false) {
    const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
    const wantAwake = reasons.size > 0 && visible;
    syncNative(wantAwake, forceNative);
    if (wantAwake) {
      acquireWebSentinel();
    } else {
      releaseWebSentinel();
    }
    notify();
  }

  function acquire(key, label) {
    const k = String(key || 'default').trim();
    if (!k) return () => {};
    const prevHad = reasons.has(k);
    reasons.set(k, String(label || k));
    if (!prevHad || (!sentinel && webSupported) || !lastNativeOn) {
      sync(false);
    } else {
      notify();
    }
    return () => release(k);
  }

  function release(key) {
    const k = String(key || 'default').trim();
    if (!reasons.has(k)) return;
    reasons.delete(k);
    sync(false);
  }

  function releaseAll() {
    reasons.clear();
    sync(true);
  }

  function has(key) {
    return reasons.has(String(key || ''));
  }

  function isActive() {
    return reasons.size > 0;
  }

  function getReasons() {
    return Array.from(reasons.entries()).map(([key, label]) => ({ key, label }));
  }

  function getStatus() {
    const active = reasons.size > 0;
    const nativeActive = active && hasNativeBridge() && lastNativeOn === true;
    const webActive = active && Boolean(sentinel && !sentinel.released);
    return {
      active,
      locked: nativeActive || webActive,
      nativeBridge: hasNativeBridge(),
      webSupported,
      nativeActive,
      webActive,
      needsGestureRetry: active && needsGestureRetry && !nativeActive && !webActive,
      reasons: getReasons(),
    };
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    try { fn(getStatus()); } catch (_) {}
    return () => listeners.delete(fn);
  }

  function renderPillHtml(opts = {}) {
    injectStyles();
    const label = opts.label || 'จอเปิดค้างอัตโนมัติ';
    const idle = opts.active === false;
    return `<span class="wl-awake-pill${idle ? ' is-idle' : ''}" data-wl-pill><span class="wl-awake-dot"></span><span>${label}</span></span>`;
  }

  // Re-acquire automatically whenever user returns to this tab/app
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (reasons.size > 0) sync(true);
      } else {
        // Turn off while app/tab is backgrounded to save battery, keep reasons so we restore on return
        syncNative(false, false);
        releaseWebSentinel();
        notify();
      }
    });

    // Gesture fallback: if initial auto-request was blocked before user tap, re-request on first interaction
    const onGesture = () => {
      if (reasons.size > 0 && needsGestureRetry && document.visibilityState === 'visible') {
        acquireWebSentinel();
      }
    };
    ['pointerdown', 'touchstart', 'click', 'keydown'].forEach((ev) => {
      document.addEventListener(ev, onGesture, { passive: true, capture: true });
    });
  }

  // Always release native keep-screen-on when navigating away from health pages
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('pagehide', () => {
      syncNative(false, true);
      releaseWebSentinel();
    });
    global.addEventListener('beforeunload', () => {
      syncNative(false, true);
      releaseWebSentinel();
    });
  }

  global.WahidWakeLock = {
    acquire,
    release,
    releaseAll,
    has,
    isActive,
    getReasons,
    getStatus,
    onChange,
    injectStyles,
    renderPillHtml,
    sync,
  };
})(window);
