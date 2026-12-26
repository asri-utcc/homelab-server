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
  const BAR_PREF_KEY = 'wahid_health_bar_pref';    // 'auto' | 'top' | 'float' | 'bottom' | 'swap'
  const AUTO_TOAST_KEY = 'wahid_health_auto_toast_shown';
  const VALID_PREFS = ['auto', 'mobile', 'desktop'];
  const VALID_BAR_PREFS = ['auto', 'top', 'float', 'bottom', 'swap'];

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

  function hasNativeBarSwap() {
    return Boolean(global.HomelabAndroid && typeof global.HomelabAndroid.setBottomBarHidden === 'function');
  }

  function getBarPref() {
    const raw = safeGet(localStorage, BAR_PREF_KEY);
    return VALID_BAR_PREFS.includes(raw) ? raw : 'auto';
  }

  function resolveEffectiveBarMode(info, barPref) {
    const pref = VALID_BAR_PREFS.includes(barPref) ? barPref : getBarPref();
    const nativeSwap = hasNativeBarSwap();
    if (pref === 'auto') {
      if (info.isNativeAndroid) return nativeSwap ? 'swap' : 'top';
      return 'bottom';
    }
    if (pref === 'swap') {
      return nativeSwap ? 'swap' : 'top';
    }
    return pref;
  }

  function syncNativeBarVisibility(effectiveMode) {
    if (!hasNativeBarSwap()) return;
    try {
      // Only hide native bar in 'swap' mode (single bottom slot controlled by web page)
      global.HomelabAndroid.setBottomBarHidden(effectiveMode === 'swap');
    } catch (_) {}
  }

  function setBarPref(barPref, opts = {}) {
    const clean = VALID_BAR_PREFS.includes(barPref) ? barPref : 'auto';
    safeSet(localStorage, BAR_PREF_KEY, clean);
    const info = detectDevice();
    applyDocumentClasses(info);
    const effective = resolveEffectiveBarMode(info, clean);
    if (!opts.skipNativeSync) syncNativeBarVisibility(effective);
    try {
      global.dispatchEvent(new CustomEvent('wahid-bar-mode-change', {
        detail: { pref: clean, mode: effective, isNativeAndroid: info.isNativeAndroid, nativeSwap: hasNativeBarSwap() },
      }));
    } catch (_) {}
    return { pref: clean, mode: effective };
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
    const barPref = getBarPref();
    const barMode = resolveEffectiveBarMode(info, barPref);
    root.classList.toggle('is-mobile-device', Boolean(info.isMobile));
    root.classList.toggle('is-desktop-device', !info.isMobile);
    root.classList.toggle('is-native', Boolean(info.isNativeAndroid));
    root.classList.toggle('is-pwa', Boolean(info.isPWA));
    root.dataset.deviceMode = info.isMobile ? 'mobile' : 'desktop';
    root.dataset.devicePref = getPref();
    root.dataset.barPref = barPref;
    root.dataset.barMode = barMode;
    root.dataset.nativeBarSwap = hasNativeBarSwap() ? '1' : '0';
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

  function injectBarSwitcherCss() {
    if (document.getElementById('wahid-bar-ui-css')) return;
    const s = document.createElement('style');
    s.id = 'wahid-bar-ui-css';
    s.textContent = `
      .wb-swap-btn {
        flex: 0 0 34px !important; width: 34px !important; max-width: 34px !important; min-width: 34px !important;
        min-height: 36px !important; height: 36px !important; align-self: center;
        border: 1px solid rgba(148,163,184,0.22) !important; background: rgba(18,27,43,0.85) !important;
        color: #94A3B8 !important; border-radius: 11px !important; padding: 0 !important;
        margin-left: 2px; cursor: pointer; display: inline-flex !important; flex-direction: row !important;
        align-items: center !important; justify-content: center !important; font-size: 14px !important;
        font-weight: 800; line-height: 1 !important; transition: border-color .15s, color .15s, background .15s, transform .1s;
        -webkit-tap-highlight-color: transparent;
      }
      .wb-swap-btn:active { transform: scale(0.92); }
      .wb-swap-btn.open, .wb-swap-btn:hover {
        color: #6EE7B7 !important; border-color: rgba(16,217,152,0.52) !important; background: rgba(16,217,152,0.14) !important;
      }
      html[data-bar-mode="float"] .wb-float-pill { display: inline-flex; }
      .wb-float-pill {
        display: none; position: fixed; left: 12px; bottom: calc(12px + env(safe-area-inset-bottom)); z-index: 64;
        align-items: center; gap: 6px; padding: 8px 13px; border-radius: 999px;
        background: rgba(10, 16, 28, 0.90); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
        border: 1px solid rgba(16, 217, 152, 0.42); color: #F4F2EC;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.52), 0 0 0 1px rgba(16,217,152,0.08) inset;
        font: 700 12.5px/1 "IBM Plex Sans Thai", "Noto Sans Thai", system-ui, sans-serif;
        cursor: pointer; -webkit-tap-highlight-color: transparent; transition: transform .12s, border-color .15s;
      }
      .wb-float-pill:active { transform: scale(0.95); }
      .wb-float-pill .wb-fp-ico { font-size: 15px; line-height: 1; }
      .wb-float-pill .wb-fp-chev { font-size: 11px; color: #6EE7B7; opacity: .9; margin-left: 1px; }
      .wb-float-pill .wb-fp-dot { width: 6px; height: 6px; border-radius: 999px; background: #10D998; box-shadow: 0 0 8px #10D998; }

      .wb-pop-bg {
        display: none; position: fixed; inset: 0; z-index: 94;
        background: rgba(2, 6, 14, 0.48); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
      }
      .wb-pop-bg.open { display: block; }
      .wb-pop {
        display: none; position: fixed; left: 12px; right: 12px; max-width: 440px; margin: 0 auto; z-index: 95;
        background: rgba(11, 17, 29, 0.96); backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px);
        border: 1px solid rgba(148, 163, 184, 0.24); border-radius: 20px; padding: 14px;
        box-shadow: 0 22px 60px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(16,217,152,0.08) inset;
        font-family: "IBM Plex Sans Thai", "Noto Sans Thai", system-ui, sans-serif; color: #F4F2EC;
        animation: wbPopIn .16s ease-out;
      }
      .wb-pop.open { display: block; }
      .wb-pop.pos-top { top: calc(56px + env(safe-area-inset-top)); }
      .wb-pop.pos-bottom { bottom: calc(74px + env(safe-area-inset-bottom)); }
      .wb-pop.pos-float { bottom: calc(58px + env(safe-area-inset-bottom)); }
      @keyframes wbPopIn { from { opacity: 0; transform: translateY(6px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
      .wb-pop-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
      .wb-pop-hd b { font-size: 13.5px; font-weight: 800; display: flex; align-items: center; gap: 6px; }
      .wb-pop-badge {
        font-size: 10px; font-weight: 700; padding: 3px 8px; border-radius: 999px;
        background: rgba(16,217,152,0.14); color: #6EE7B7; border: 1px solid rgba(16,217,152,0.34); white-space: nowrap;
      }
      .wb-pop-close {
        width: 28px; height: 28px; border-radius: 9px; border: 1px solid rgba(148,163,184,0.2);
        background: transparent; color: #94A3B8; font-size: 14px; cursor: pointer; display: grid; place-items: center;
      }
      .wb-tab-grid {
        display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px;
        margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px solid rgba(148,163,184,0.14);
      }
      .wb-tab-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
      .wb-tab-chip {
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
        padding: 9px 2px; border-radius: 13px; border: 1px solid rgba(148,163,184,0.16);
        background: rgba(18,27,43,0.78); color: #CBD5E1; font: 700 10.5px/1.15 inherit; cursor: pointer;
        min-height: 52px; white-space: nowrap; transition: border-color .14s, background .14s, color .14s;
      }
      .wb-tab-chip .ico { font-size: 18px; line-height: 1; }
      .wb-tab-chip.active {
        background: rgba(16,217,152,0.16); border-color: rgba(16,217,152,0.55); color: #6EE7B7;
      }
      .wb-mode-list { display: grid; gap: 6px; }
      .wb-mode-opt {
        display: flex; align-items: center; gap: 10px; text-align: left; width: 100%;
        padding: 10px 11px; border-radius: 13px; border: 1px solid rgba(148,163,184,0.16);
        background: rgba(18,27,43,0.72); color: #F4F2EC; font-family: inherit; cursor: pointer;
        transition: border-color .14s, background .14s;
      }
      .wb-mode-opt .mo-ico {
        width: 32px; height: 32px; flex: none; border-radius: 10px; display: grid; place-items: center; font-size: 16px;
        background: rgba(148,163,184,0.12);
      }
      .wb-mode-opt .mo-txt { flex: 1; min-width: 0; }
      .wb-mode-opt .mo-txt b { display: block; font-size: 12.5px; font-weight: 700; line-height: 1.25; }
      .wb-mode-opt .mo-txt small { display: block; font-size: 11px; color: #92A0B5; line-height: 1.3; margin-top: 1px; }
      .wb-mode-opt .mo-chk { font-size: 13px; font-weight: 800; color: #10D998; opacity: 0; }
      .wb-mode-opt.active { border-color: rgba(16,217,152,0.55); background: rgba(16,217,152,0.12); }
      .wb-mode-opt.active .mo-ico { background: rgba(16,217,152,0.18); }
      .wb-mode-opt.active .mo-chk { opacity: 1; }
      .wb-pop-tip {
        margin-top: 10px; padding: 8px 10px; border-radius: 11px; font-size: 11px; line-height: 1.45;
        color: #94A3B8; background: rgba(56,189,248,0.07); border: 1px solid rgba(56,189,248,0.18);
      }
      .wb-pop-tip b { color: #7DD3FC; }
      /* Desktop keeps switcher hidden unless in mobile-device mode */
      html.is-desktop-device.bar-mobile-only .wb-swap-btn,
      html.is-desktop-device.bar-mobile-only .wb-float-pill { display: none !important; }
    `;
    (document.head || document.documentElement).appendChild(s);
  }

  function mountBarSwitcher(opts = {}) {
    const nav = typeof opts.nav === 'string' ? document.querySelector(opts.nav) : opts.nav;
    if (!nav || nav.dataset.wbMounted === '1') return null;
    nav.dataset.wbMounted = '1';
    injectBarSwitcherCss();

    if (opts.mobileOnly) {
      document.documentElement.classList.add('bar-mobile-only');
    }

    const tabSelector = opts.tabSelector || 'button';
    const originalParent = nav.parentNode;
    const originalNext = nav.nextSibling;

    const getTabs = () => Array.from(nav.querySelectorAll(tabSelector)).filter((el) => !el.classList.contains('wb-swap-btn'));

    function extractTabMeta(el) {
      const icoEl = el.querySelector('b, .nav-ico');
      const shortEl = el.querySelector('.nav-short');
      const ico = icoEl ? icoEl.textContent.trim() : '🧭';
      let label = shortEl ? shortEl.textContent.trim() : el.textContent.replace(ico, '').trim();
      if (!label) label = el.textContent.trim();
      return { ico, label, active: el.classList.contains('active'), el };
    }

    function placeNavForMode(mode) {
      if (!opts.topAfter) return;
      const isDesktopOnly = opts.mobileOnly && !document.documentElement.classList.contains('is-mobile-device');
      if (isDesktopOnly) {
        if (nav.parentNode !== originalParent && originalParent) originalParent.insertBefore(nav, originalNext);
        return;
      }
      const anchor = typeof opts.topAfter === 'string' ? document.querySelector(opts.topAfter) : opts.topAfter;
      if (mode === 'top' && anchor && anchor.parentNode) {
        if (anchor.nextSibling !== nav) {
          anchor.parentNode.insertBefore(nav, anchor.nextSibling);
        }
      } else if (originalParent && nav.parentNode !== originalParent) {
        originalParent.insertBefore(nav, originalNext);
      }
    }

    // 1) Compact ⇄ button inside the nav bar
    const swapBtn = document.createElement('button');
    swapBtn.type = 'button';
    swapBtn.className = 'wb-swap-btn';
    swapBtn.setAttribute('aria-label', 'สลับตำแหน่งแถบเมนูสุขภาพ');
    swapBtn.setAttribute('title', 'สลับตำแหน่งแถบเมนู (บน / ปุ่มลอย / ล่าง)');
    swapBtn.textContent = '⇄';
    nav.appendChild(swapBtn);

    // 2) Floating pill (shown in 'float' mode)
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'wb-float-pill';
    pill.setAttribute('aria-label', 'เปิดแถบสลับหมวดสุขภาพ');
    pill.innerHTML = '<span class="wb-fp-dot"></span><span class="wb-fp-ico">🧬</span><span class="wb-fp-lbl">เมนู</span><span class="wb-fp-chev">▴</span>';
    document.body.appendChild(pill);

    // 3) Popover + backdrop
    const bg = document.createElement('div');
    bg.className = 'wb-pop-bg';
    const pop = document.createElement('div');
    pop.className = 'wb-pop';
    pop.setAttribute('role', 'menu');
    document.body.appendChild(bg);
    document.body.appendChild(pop);

    let isOpen = false;

    function syncPillLabel() {
      const tabs = getTabs().map(extractTabMeta);
      const act = tabs.find((t) => t.active) || tabs[0];
      if (!act) return;
      const ico = pill.querySelector('.wb-fp-ico');
      const lbl = pill.querySelector('.wb-fp-lbl');
      if (ico) ico.textContent = act.ico;
      if (lbl) lbl.textContent = act.label;
    }

    function renderPop() {
      const info = detectDevice();
      const nativeSwap = hasNativeBarSwap();
      const curMode = resolveEffectiveBarMode(info, getBarPref());
      const badgeText = info.isNativeAndroid
        ? (nativeSwap ? 'แอป Android · สลับ 1 ชั้น' : 'แอป Android · ชั้นเดียว')
        : (info.isMobile ? 'เบราว์เซอร์มือถือ' : 'พรีวิวมือถือ');

      const tabs = getTabs().map(extractTabMeta);
      const tabGridHtml = tabs.map((t, i) => `
        <button type="button" class="wb-tab-chip ${t.active ? 'active' : ''}" data-wb-tab-idx="${i}">
          <span class="ico">${t.ico}</span><span>${t.label}</span>
        </button>
      `).join('');

      const modes = [
        ...(nativeSwap && info.isNativeAndroid ? [{
          id: 'swap', ico: '⇄', title: 'สลับชั้นเดียว (แถบล่าง)',
          desc: 'ซ่อนแถบแอปล่าง ใช้พื้นที่ล่างชั้นเดียว สลับไปมาได้',
        }] : []),
        {
          id: 'top', ico: '⬆️', title: 'แถบบน (ชั้นเดียว)',
          desc: info.isNativeAndroid ? 'แนะนำ · เหลือบาร์แอปล่างชั้นเดียว หัวข้อเลื่อนซ่อนได้' : 'ปักหมุดแถบสุขภาพไว้ด้านบน จอล่างโล่ง',
        },
        {
          id: 'float', ico: '🫧', title: 'พับเป็นปุ่มลอย',
          desc: 'จอโล่งสุด · แตะปุ่มลอยซ้ายล่างเพื่อสลับแท็บ',
        },
        {
          id: 'bottom', ico: '⬇️', title: 'แถบล่าง (ถนัดนิ้วโป้ง)',
          desc: info.isNativeAndroid ? 'เหมาะตอนกด "โหมดเต็มจอ" ในเมนูแอป' : 'ค่าเริ่มต้นบนเว็บมือถือ · ไม่มีบาร์ซ้อน',
        },
      ];

      const modeHtml = modes.map((m) => `
        <button type="button" class="wb-mode-opt ${curMode === m.id ? 'active' : ''}" data-wb-mode="${m.id}">
          <span class="mo-ico">${m.ico}</span>
          <span class="mo-txt"><b>${m.title}</b><small>${m.desc}</small></span>
          <span class="mo-chk">✓</span>
        </button>
      `).join('');

      const tipHtml = info.isNativeAndroid && !nativeSwap
        ? '<div class="wb-pop-tip">💡 <b>ทิปจอเต็ม 100%:</b> แตะ <b>เมนู</b> มุมขวาล่างของแอป → <b>โหมดเต็มจอ</b> เพื่อซ่อนบาร์แอป แล้วเลือก <b>แถบล่าง</b> หรือ <b>ปุ่มลอย</b> ได้เลยครับ</div>'
        : (nativeSwap && curMode === 'swap'
          ? '<div class="wb-pop-tip">🔄 แตะปุ่มนี้แล้วเลือก <b>แถบบน</b> หรือเปิดปุ่มลอยเพื่อเรียกแถบแอปหลักกลับมาได้ทุกเมื่อครับ</div>'
          : '');

      pop.className = `wb-pop open pos-${curMode === 'top' ? 'top' : (curMode === 'float' ? 'float' : 'bottom')}`;
      pop.innerHTML = `
        <div class="wb-pop-hd">
          <b>🧭 แถบเมนูสุขภาพ</b>
          <span class="wb-pop-badge">${badgeText}</span>
          <button type="button" class="wb-pop-close" aria-label="ปิด">✕</button>
        </div>
        <div class="wb-tab-grid ${tabs.length === 6 ? 'cols-3' : ''}">${tabGridHtml}</div>
        <div class="wb-mode-list">${modeHtml}</div>
        ${tipHtml}
      `;

      pop.querySelector('.wb-pop-close')?.addEventListener('click', close);
      pop.querySelectorAll('[data-wb-tab-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.wbTabIdx);
          const target = tabs[idx] && tabs[idx].el;
          close();
          if (target) target.click();
        });
      });
      pop.querySelectorAll('[data-wb-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextMode = btn.dataset.wbMode;
          setBarPref(nextMode);
          placeNavForMode(resolveEffectiveBarMode(detectDevice(), nextMode));
          close();
          if (typeof opts.onModeChange === 'function') opts.onModeChange(nextMode);
        });
      });
    }

    function open() {
      isOpen = true;
      swapBtn.classList.add('open');
      bg.classList.add('open');
      renderPop();
    }

    function close() {
      isOpen = false;
      swapBtn.classList.remove('open');
      bg.classList.remove('open');
      pop.classList.remove('open');
    }

    swapBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isOpen) close();
      else open();
    });
    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isOpen) close();
      else open();
    });
    bg.addEventListener('click', close);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen) close();
    });

    // Keep floating pill active label in sync
    const obs = new MutationObserver(syncPillLabel);
    obs.observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });

    // Apply initial mode placement & listen for external changes (e.g. Plan settings card)
    const initialMode = resolveEffectiveBarMode(detectDevice(), getBarPref());
    placeNavForMode(initialMode);
    syncNativeBarVisibility(initialMode);
    syncPillLabel();

    global.addEventListener('wahid-bar-mode-change', (ev) => {
      const m = (ev.detail && ev.detail.mode) || resolveEffectiveBarMode(detectDevice(), getBarPref());
      placeNavForMode(m);
      if (isOpen) renderPop();
    });
    global.addEventListener('resize', () => {
      placeNavForMode(resolveEffectiveBarMode(detectDevice(), getBarPref()));
    }, { passive: true });

    return {
      open, close, syncPillLabel,
      refreshPlacement: () => placeNavForMode(resolveEffectiveBarMode(detectDevice(), getBarPref())),
    };
  }

  // Execute synchronously in <head> BEFORE first paint!
  const redirected = runAutoRoute();

  // Keep classes synced on viewport/orientation changes
  global.addEventListener('resize', () => {
    applyDocumentClasses(detectDevice());
  }, { passive: true });

  global.WahidDeviceMode = {
    version: '1.1',
    redirected,
    detect: detectDevice,
    getInfo: buildInfo,
    getPref,
    setPref,
    getBarPref,
    setBarPref,
    getBarMode: () => resolveEffectiveBarMode(detectDevice(), getBarPref()),
    hasNativeBarSwap,
    mountBarSwitcher,
    getSessionOverride,
    setSessionOverride,
    navigateToMobile,
    navigateToDesktop,
    consumeAutoSwitchToast,
    applyDocumentClasses: () => applyDocumentClasses(detectDevice()),
  };
})(window);
