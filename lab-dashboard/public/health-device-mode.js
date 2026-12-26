/* health-device-mode.js — Wahid Bio-OS Automatic Mobile / Desktop Mode Detector & Router
 * ตรวจจับอุปกรณ์อัตโนมัติ (Homelab Android App, Mobile UA, Client Hints, Touch Viewport)
 * - เปิด /health บนมือถือ → ปรับเข้าโหมดมือถือ (/weight) ให้อัตโนมัติทันทีแบบ 0ms (ไม่กะพริบ + ไม่ติดลูปปุ่มย้อนกลับ)
 * - รองรับการสลับดูศูนย์เต็ม (/health?view=desktop) และตั้งค่าถาวร (auto / mobile / desktop)
 * - ปลอดภัยกับ Desktop, Tablet และ Iframe embed ของ Launcher Bar
 */
(function (global) {
  'use strict';

  const PREF_KEY = 'wahid_health_view_pref';       // 'auto' | 'mobile' | 'desktop'
  const SESSION_KEY = 'wahid_health_view_session'; // '' | 'desktop' | 'mobile'
  const AUTO_TOAST_KEY = 'wahid_health_auto_toast_shown';
  const VALID_PREFS = ['auto', 'mobile', 'desktop'];

  // Deep-link hash mapping when mobile opens /health#<hash>
  const HASH_TO_MOBILE = {
    '': '',
    command: '#today',
    today: '#today',
    body: '#weight',
    weight: '#weight',
    studio: '#move',
    move: '#move',
    bio: '#bio',
    ai: '#bio',
  };
  // Full-hub exclusive tabs stay on /health in mobile-adaptive layout when accessed directly
  const FULL_HUB_ONLY_HASHES = new Set(['settings', 'calls', 'vault']);

  function safeGet(store, key) {
    try { return store.getItem(key) || ''; } catch (_) { return ''; }
  }
  function safeSet(store, key, val) {
    try {
      if (val == null || val === '') store.removeItem(key);
      else store.setItem(key, String(val));
    } catch (_) {}
  }

  function detectDevice() {
    const ua = (navigator && navigator.userAgent) || '';
    const isNativeAndroid = Boolean(global.HomelabAndroid) || /HomelabAndroid/i.test(ua);
    const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(ua)
      || (/Android/i.test(ua) && !/Mobile/i.test(ua) && !isNativeAndroid)
      || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1 && Math.min(screen.width || 9999, screen.height || 9999) >= 740);
    const uaMobileHint = Boolean(navigator && navigator.userAgentData && navigator.userAgentData.mobile === true);
    const isMobileUA = !isTablet && /Android.*Mobile|iPhone|iPod|IEMobile|Opera Mini|BlackBerry|Mobile/i.test(ua);
    const coarseTouch = Boolean(
      global.matchMedia
      && global.matchMedia('(pointer: coarse)').matches
      && global.matchMedia('(hover: none)').matches
    );
    const screenMin = Math.min(
      global.innerWidth || 9999,
      (global.screen && global.screen.width) || 9999
    );
    const isEmbedded = (() => {
      try { return global.self !== global.top; } catch (_) { return true; }
    })();
    const isPWA = Boolean(
      (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches)
      || (navigator && navigator.standalone === true)
    );

    let reason = 'desktop';
    let isMobile = false;
    if (isNativeAndroid) {
      isMobile = true;
      reason = 'homelab-android';
    } else if (uaMobileHint) {
      isMobile = true;
      reason = 'ua-client-hint';
    } else if (isMobileUA) {
      isMobile = true;
      reason = 'mobile-ua';
    } else if (coarseTouch && !isTablet && !isEmbedded && screenMin <= 820) {
      isMobile = true;
      reason = 'touch-narrow';
    }

    return {
      isMobile,
      isDesktop: !isMobile,
      isTablet,
      isNativeAndroid,
      isPWA,
      isEmbedded,
      reason,
      viewportWidth: global.innerWidth || 0,
    };
  }

  function getPref() {
    const raw = safeGet(localStorage, PREF_KEY);
    return VALID_PREFS.includes(raw) ? raw : 'auto';
  }

  function setPref(pref) {
    const clean = VALID_PREFS.includes(pref) ? pref : 'auto';
    safeSet(localStorage, PREF_KEY, clean);
    // Changing persistent pref resets any temporary session override
    safeSet(sessionStorage, SESSION_KEY, '');
    return clean;
  }

  function getSessionOverride() {
    const raw = safeGet(sessionStorage, SESSION_KEY);
    return raw === 'desktop' || raw === 'mobile' ? raw : '';
  }

  function setSessionOverride(mode) {
    safeSet(sessionStorage, SESSION_KEY, mode === 'desktop' || mode === 'mobile' ? mode : '');
  }

  function applyDocumentClasses(info) {
    const root = document.documentElement;
    if (!root) return;
    root.classList.toggle('is-mobile-device', Boolean(info.isMobile));
    root.classList.toggle('is-desktop-device', !info.isMobile);
    root.classList.toggle('is-native', Boolean(info.isNativeAndroid));
    root.classList.toggle('is-pwa', Boolean(info.isPWA));
    root.dataset.deviceMode = info.isMobile ? 'mobile' : 'desktop';
    root.dataset.devicePref = getPref();
  }

  function cleanUrlParams(paramsToRemove) {
    try {
      const url = new URL(location.href);
      let changed = false;
      for (const k of paramsToRemove) {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k);
          changed = true;
        }
      }
      if (changed) {
        const next = url.pathname + (url.search ? url.search : '') + url.hash;
        history.replaceState(null, '', next);
      }
    } catch (_) {}
  }

  function normalizeExplicitQuery(url) {
    const raw = (url.searchParams.get('view') || url.searchParams.get('mode') || '').toLowerCase().trim();
    if (raw === 'desktop' || raw === 'full') return 'desktop';
    if (raw === 'mobile') return 'mobile';
    if (raw === 'auto') return 'auto';
    if (url.searchParams.get('full') === '1') return 'desktop';
    return '';
  }

  function buildInfo() {
    const d = detectDevice();
    const pref = getPref();
    const sessionOverride = getSessionOverride();
    const effective = sessionOverride || (pref === 'auto' ? (d.isMobile ? 'mobile' : 'desktop') : pref);
    return {
      ...d,
      pref,
      sessionOverride,
      effective,
      autoSwitched: Boolean(global.__WAHID_AUTO_SWITCHED__),
    };
  }

  function runAutoRoute() {
    const info = detectDevice();
    applyDocumentClasses(info);

    let url;
    try { url = new URL(location.href); } catch (_) { return false; }

    const path = url.pathname.replace(/\/+$/, '') || '/';
    const onHealth = path === '/health' || path === '/health.html';
    const onWeight = path === '/weight' || path === '/weight.html';
    if (!onHealth && !onWeight) return false;

    const explicit = normalizeExplicitQuery(url);
    const wasAuto = url.searchParams.get('auto') === '1';

    if (explicit === 'auto') {
      setPref('auto');
      cleanUrlParams(['view', 'mode', 'full']);
    } else if (explicit === 'desktop') {
      // Explicit desktop/full view request — honor for this session (no redirect loop!)
      setSessionOverride('desktop');
      cleanUrlParams(['view', 'mode', 'full']);
      if (onWeight) {
        const dest = '/health' + (url.hash || '');
        location.replace(dest);
        return true;
      }
      return false;
    } else if (explicit === 'mobile') {
      setSessionOverride(getPref() === 'desktop' ? 'mobile' : '');
      cleanUrlParams(['view', 'mode', 'full']);
      if (onHealth) {
        const hashKey = (url.hash || '').replace(/^#/, '').toLowerCase();
        const mappedHash = HASH_TO_MOBILE[hashKey] || '';
        location.replace('/weight' + mappedHash);
        return true;
      }
      return false;
    }

    if (wasAuto) {
      global.__WAHID_AUTO_SWITCHED__ = true;
      cleanUrlParams(['auto']);
    }

    const pref = getPref();
    const sessionOverride = getSessionOverride();

    // ── Route decision when opening /health ──
    if (onHealth) {
      if (sessionOverride === 'desktop' || pref === 'desktop') return false;
      const hashKey = (url.hash || '').replace(/^#/, '').toLowerCase();
      // Keep exclusive full-hub views (#settings, #calls, #vault) on /health in mobile-adaptive UI
      // unless user explicitly pinned persistent preference to 'mobile'
      if (FULL_HUB_ONLY_HASHES.has(hashKey) && pref !== 'mobile') return false;

      const shouldUseMobile = pref === 'mobile' || (pref === 'auto' && info.isMobile);
      if (shouldUseMobile) {
        const mappedHash = HASH_TO_MOBILE[hashKey] || '';
        const target = `/weight?auto=1${mappedHash}`;
        location.replace(target);
        return true;
      }
      return false;
    }

    // ── Route decision when opening /weight ──
    if (onWeight) {
      // Never intercept camera quick-snap shortcut (?snap=1) from Android home widget!
      if (url.searchParams.get('snap') === '1') return false;
      if (pref === 'desktop' && sessionOverride !== 'mobile') {
        location.replace('/health');
        return true;
      }
      return false;
    }

    return false;
  }

  function navigateToMobile(hash = '') {
    setSessionOverride('');
    const h = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
    location.href = `/weight?view=mobile${h}`;
  }

  function navigateToDesktop(hash = '') {
    setSessionOverride('desktop');
    const h = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
    location.href = `/health?view=desktop${h}`;
  }

  function consumeAutoSwitchToast() {
    if (!global.__WAHID_AUTO_SWITCHED__) return false;
    if (safeGet(sessionStorage, AUTO_TOAST_KEY) === '1') return false;
    safeSet(sessionStorage, AUTO_TOAST_KEY, '1');
    return true;
  }

  // Execute synchronously in <head> BEFORE first paint!
  const redirected = runAutoRoute();

  // Keep classes synced on viewport/orientation changes
  global.addEventListener('resize', () => {
    applyDocumentClasses(detectDevice());
  }, { passive: true });

  global.WahidDeviceMode = {
    version: '1.0',
    redirected,
    detect: detectDevice,
    getInfo: buildInfo,
    getPref,
    setPref,
    getSessionOverride,
    setSessionOverride,
    navigateToMobile,
    navigateToDesktop,
    consumeAutoSwitchToast,
    applyDocumentClasses: () => applyDocumentClasses(detectDevice()),
  };
})(window);
