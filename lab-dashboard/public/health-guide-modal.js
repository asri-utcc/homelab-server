/**
 * Wahid Bio-OS v4 — Adaptive Portrait / Landscape Guide Video Modal
 * Shared between /health (Desktop Full Hub) and /weight (Mobile Coach).
 * Features:
 * - Automatic orientation & device detection:
 *     • Portrait (mobile phones, tablets/iPad held vertically) -> 9:16 Mobile Guide Video
 *     • Landscape (PC, laptops, iPad/mobile held horizontally) -> 16:9 Widescreen Guide Video
 * - Live seamless switching on device rotation / viewport resize (preserves playback timestamp & state)
 * - Manual mode switcher pill (อัตโนมัติ / แนวตั้ง / แนวนอน) inside modal
 * - Zero eager video download (src loaded only when modal opens)
 * - 9 clickable chapter jump pills synced to shared audio timeline
 * - Playback speed switcher (1× / 1.25× / 1.5× / 2×) + 720p/1080p HD downloads
 */
(function () {
  'use strict';

  const VARIANTS = {
    portrait: {
      key: 'portrait',
      src: '/media/wahid-bioos-v4-guide-mobile.mp4',
      poster: '/media/wahid-bioos-v4-poster-mobile.jpg',
      hdUrl:
        '/api/gemini/local-file?path=' +
        encodeURIComponent('/home/dev/.gemini/outputs/videos/wahid-bioos-v4-guide-mobile.mp4') +
        '&download=1',
      dl720Name: 'wahid-bioos-v4-guide-mobile-720p.mp4',
      dl1080Name: 'wahid-bioos-v4-guide-mobile-1080p.mp4',
      badge: '📱 แนวตั้ง 9:16',
      footNote: 'โหมดแนวตั้งสำหรับมือถือ/แท็บเล็ต · หมุนจอแนวนอนเพื่อสลับเป็นเวอร์ชัน PC อัตโนมัติ',
    },
    landscape: {
      key: 'landscape',
      src: '/media/wahid-bioos-v4-guide.mp4',
      poster: '/media/wahid-bioos-v4-poster.png',
      hdUrl:
        '/api/gemini/local-file?path=' +
        encodeURIComponent('/home/dev/.gemini/outputs/videos/wahid-bioos-v4-guide.mp4') +
        '&download=1',
      dl720Name: 'wahid-bioos-v4-guide-desktop-720p.mp4',
      dl1080Name: 'wahid-bioos-v4-guide-desktop-1080p.mp4',
      badge: '🖥️ แนวนอน 16:9',
      footNote: 'โหมดแนวนอนสำหรับ PC / แท็บเล็ตแนวนอน · หมุนแนวตั้งเพื่อสลับเป็นเวอร์ชันมือถืออัตโนมัติ',
    },
  };

  const CHAPTERS = [
    { sec: 0, label: 'ภาพรวมระบบ', tag: '0:00' },
    { sec: 24.24, label: 'อวาตาร์ 3D & RPG', tag: '0:24' },
    { sec: 55.98, label: 'ศูนย์ AI & หิวดึก SOS', tag: '0:56' },
    { sec: 87.66, label: 'อาหาร & น้ำดื่ม', tag: '1:28' },
    { sec: 119.43, label: 'IF / ศีลอด & สรุป 7 วัน', tag: '1:59' },
    { sec: 157.42, label: 'ท่าเวท 3D 18 ท่า', tag: '2:37' },
    { sec: 191.49, label: 'S400 & WHtR', tag: '3:11' },
    { sec: 225.42, label: 'มือถือ & แถบชั้นเดียว', tag: '3:45' },
    { sec: 251.77, label: 'Export CSV & แพทย์', tag: '4:12' },
  ];

  const SPEEDS = [1, 1.25, 1.5, 2];

  let overlay = null;
  let dialogEl = null;
  let videoEl = null;
  let modeBtn = null;
  let footNoteEl = null;
  let dl720El = null;
  let dl1080El = null;
  let chapBtns = [];
  let speedBtns = [];
  let lastFocused = null;
  let mounted = false;

  // null = auto by viewport orientation; 'portrait' | 'landscape' = manual override for current modal session
  let manualOverride = null;
  let activeVariantKey = null;
  let resizeTimer = null;

  function detectAutoVariant() {
    const w = window.innerWidth || document.documentElement.clientWidth || 1024;
    const h = window.innerHeight || document.documentElement.clientHeight || 768;
    if (h > w) return 'portrait';
    if (w > h) return 'landscape';
    return window.matchMedia && window.matchMedia('(orientation: portrait)').matches
      ? 'portrait'
      : 'landscape';
  }

  function resolveVariantKey() {
    return manualOverride || detectAutoVariant();
  }

  function injectStyles() {
    if (document.getElementById('wgv-styles')) return;
    const style = document.createElement('style');
    style.id = 'wgv-styles';
    style.textContent = `
      .wgv-overlay {
        position: fixed; inset: 0; z-index: 9999;
        display: none; align-items: center; justify-content: center;
        padding: 14px;
        background: rgba(3, 6, 12, 0.88);
        backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
      }
      .wgv-overlay.open { display: flex; animation: wgvFade .18s ease-out; }
      @keyframes wgvFade { from { opacity: 0; } to { opacity: 1; } }
      .wgv-dialog {
        width: min(920px, 100%);
        max-height: calc(100vh - 24px);
        max-height: calc(100dvh - 24px);
        overflow-y: auto;
        border-radius: 20px;
        background: linear-gradient(160deg, #0D1522 0%, #09101B 100%);
        border: 1px solid rgba(16, 217, 152, 0.36);
        box-shadow: 0 28px 72px rgba(0, 0, 0, 0.72);
        color: #F4F2EC;
        font-family: "IBM Plex Sans Thai", "Noto Sans Thai", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        -webkit-overflow-scrolling: touch;
      }
      .wgv-dialog.is-portrait {
        width: min(440px, 100%);
        border-radius: 18px;
      }
      .wgv-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 11px 14px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      }
      .wgv-title-wrap { min-width: 0; flex: 1; }
      .wgv-title {
        margin: 0; font-size: 15px; font-weight: 800; line-height: 1.3;
        display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      }
      .wgv-badge {
        font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
        background: rgba(16, 217, 152, 0.15); color: #6EE7B7;
        border: 1px solid rgba(16, 217, 152, 0.36); white-space: nowrap;
      }
      .wgv-head-right { display: flex; align-items: center; gap: 6px; flex: none; }
      .wgv-mode-btn {
        height: 32px; padding: 0 10px; border-radius: 999px;
        border: 1px solid rgba(56, 189, 248, 0.42);
        background: rgba(56, 189, 248, 0.14); color: #7DD3FC;
        font-size: 11px; font-weight: 700; cursor: pointer; font-family: inherit;
        white-space: nowrap;
      }
      .wgv-mode-btn:hover { background: rgba(56, 189, 248, 0.24); }
      .wgv-close {
        flex: none; width: 32px; height: 32px; border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(24, 36, 56, 0.85); color: #E2E8F0;
        font-size: 15px; line-height: 1; cursor: pointer;
        display: grid; place-items: center;
      }
      .wgv-close:hover { background: rgba(244, 79, 109, 0.22); border-color: rgba(244, 79, 109, 0.55); color: #FDA4AF; }

      .wgv-stage {
        position: relative; width: 100%;
        background: #02050A;
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
        display: flex; align-items: center; justify-content: center;
      }
      .wgv-dialog.is-landscape .wgv-stage {
        aspect-ratio: 16 / 9;
        max-height: 70vh;
        max-height: 70dvh;
      }
      .wgv-dialog.is-portrait .wgv-stage {
        aspect-ratio: 9 / 16;
        max-height: 73vh;
        max-height: 73dvh;
      }
      .wgv-stage video {
        width: 100%; height: 100%; display: block; object-fit: contain; background: #02050A;
      }

      .wgv-body { padding: 11px 14px 14px; display: flex; flex-direction: column; gap: 10px; }
      .wgv-chapters-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        font-size: 12px; color: #92A0B5; font-weight: 600;
      }
      .wgv-speeds { display: inline-flex; gap: 4px; align-items: center; }
      .wgv-speed {
        padding: 3px 8px; border-radius: 8px; font-size: 11.5px; font-weight: 700;
        border: 1px solid rgba(148, 163, 184, 0.22); background: rgba(18, 27, 43, 0.9);
        color: #92A0B5; cursor: pointer; font-family: inherit;
      }
      .wgv-speed.active {
        background: rgba(56, 189, 248, 0.18); color: #7DD3FC;
        border-color: rgba(56, 189, 248, 0.48);
      }
      .wgv-chapters {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px;
      }
      .wgv-dialog.is-portrait .wgv-chapters {
        grid-template-columns: 1fr 1fr; gap: 5px;
      }
      .wgv-dialog.is-portrait .wgv-chap:last-child:nth-child(odd) {
        grid-column: 1 / -1;
      }
      .wgv-chap {
        display: flex; align-items: center; gap: 7px; text-align: left;
        padding: 7px 9px; border-radius: 10px; cursor: pointer; font-family: inherit;
        border: 1px solid rgba(148, 163, 184, 0.18); background: rgba(18, 27, 43, 0.85);
        color: #CBD5E1; font-size: 12px; font-weight: 600; line-height: 1.25;
        transition: border-color .15s, background .15s, color .15s;
      }
      .wgv-chap:hover { border-color: rgba(16, 217, 152, 0.45); color: #F4F2EC; }
      .wgv-chap.active {
        background: rgba(16, 217, 152, 0.15); border-color: rgba(16, 217, 152, 0.55);
        color: #6EE7B7; font-weight: 700;
      }
      .wgv-chap-time {
        flex: none; font-size: 10.5px; font-weight: 800; padding: 2px 6px; border-radius: 6px;
        background: rgba(148, 163, 184, 0.14); color: #7DD3FC;
        font-variant-numeric: tabular-nums;
      }
      .wgv-chap.active .wgv-chap-time { background: rgba(16, 217, 152, 0.25); color: #A7F3D0; }
      .wgv-foot {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding-top: 8px; border-top: 1px solid rgba(148, 163, 184, 0.12);
        font-size: 11.5px; color: #92A0B5;
      }
      .wgv-links { display: flex; gap: 6px; flex-wrap: wrap; }
      .wgv-dl {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 5px 10px; border-radius: 9px; text-decoration: none;
        font-size: 11.5px; font-weight: 700;
        border: 1px solid rgba(148, 163, 184, 0.26);
        background: rgba(18, 27, 43, 0.9); color: #CBD5E1;
      }
      .wgv-dl:hover { border-color: rgba(56, 189, 248, 0.5); color: #7DD3FC; }
      .wgv-dl--hd {
        border-color: rgba(16, 217, 152, 0.36); color: #6EE7B7;
        background: rgba(16, 217, 152, 0.1);
      }
      @media (max-width: 600px) {
        .wgv-overlay { padding: 6px; }
        .wgv-dialog { border-radius: 16px; max-height: calc(100dvh - 12px); }
        .wgv-head { padding: 9px 11px; }
        .wgv-title { font-size: 13.5px; }
        .wgv-body { padding: 9px 11px 12px; gap: 8px; }
        .wgv-chap { padding: 6px 8px; font-size: 11.3px; }
      }
    `;
    document.head.appendChild(style);
  }

  function buildModal() {
    if (mounted) return;
    mounted = true;
    injectStyles();

    overlay = document.createElement('div');
    overlay.className = 'wgv-overlay';
    overlay.id = 'wahidGuideModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'wgvTitle');

    const chapHtml = CHAPTERS.map(
      (c, idx) =>
        `<button type="button" class="wgv-chap${idx === 0 ? ' active' : ''}" data-wgv-sec="${c.sec}">` +
        `<span class="wgv-chap-time">${c.tag}</span>` +
        `<span>${idx + 1}. ${c.label}</span>` +
        `</button>`
    ).join('');

    const speedHtml = SPEEDS.map(
      (s) =>
        `<button type="button" class="wgv-speed${s === 1 ? ' active' : ''}" data-wgv-speed="${s}">${s}×</button>`
    ).join('');

    overlay.innerHTML = `
      <div class="wgv-dialog is-landscape" id="wgvDialog">
        <div class="wgv-head">
          <div class="wgv-title-wrap">
            <h2 class="wgv-title" id="wgvTitle">🎬 คู่มือ Bio-OS <span class="wgv-badge">9 บท · 4:47</span></h2>
          </div>
          <div class="wgv-head-right">
            <button type="button" class="wgv-mode-btn" id="wgvModeBtn" title="แตะเพื่อสลับเวอร์ชันแนวตั้ง (มือถือ) / แนวนอน (PC)">📱 แนวตั้ง</button>
            <button type="button" class="wgv-close" id="wgvCloseBtn" aria-label="ปิดวิดีโอคู่มือ" title="ปิด (Esc)">✕</button>
          </div>
        </div>
        <div class="wgv-stage">
          <video id="wgvVideo" controls playsinline preload="none"></video>
        </div>
        <div class="wgv-body">
          <div class="wgv-chapters-head">
            <span>📑 สารบัญ 9 บท (แตะข้ามช่วง)</span>
            <div class="wgv-speeds">
              <span>ความเร็ว:</span>
              ${speedHtml}
            </div>
          </div>
          <div class="wgv-chapters">${chapHtml}</div>
          <div class="wgv-foot">
            <span id="wgvFootNote"></span>
            <div class="wgv-links">
              <a class="wgv-dl" id="wgvDl720" href="#" download>⬇️ 720p</a>
              <a class="wgv-dl wgv-dl--hd" id="wgvDl1080" href="#" download>📥 1080p HD</a>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    dialogEl = overlay.querySelector('#wgvDialog');
    videoEl = overlay.querySelector('#wgvVideo');
    modeBtn = overlay.querySelector('#wgvModeBtn');
    footNoteEl = overlay.querySelector('#wgvFootNote');
    dl720El = overlay.querySelector('#wgvDl720');
    dl1080El = overlay.querySelector('#wgvDl1080');
    chapBtns = Array.from(overlay.querySelectorAll('.wgv-chap'));
    speedBtns = Array.from(overlay.querySelectorAll('.wgv-speed'));

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    overlay.querySelector('#wgvCloseBtn').addEventListener('click', close);

    modeBtn.addEventListener('click', () => {
      const cur = activeVariantKey || resolveVariantKey();
      manualOverride = cur === 'portrait' ? 'landscape' : 'portrait';
      applyVariant(manualOverride, { preserveTime: true });
    });

    chapBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = Number(btn.getAttribute('data-wgv-sec')) || 0;
        seekTo(sec);
      });
    });

    speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const spd = Number(btn.getAttribute('data-wgv-speed')) || 1;
        setSpeed(spd);
      });
    });

    videoEl.addEventListener('timeupdate', syncActiveChapter);
    videoEl.addEventListener('seeked', syncActiveChapter);
    videoEl.addEventListener('loadedmetadata', syncActiveChapter);
    videoEl.addEventListener('play', () => window.WahidWakeLock?.acquire('guide_video', 'วิดีโอคู่มือ Bio-OS'));
    videoEl.addEventListener('playing', () => window.WahidWakeLock?.acquire('guide_video', 'วิดีโอคู่มือ Bio-OS'));
    videoEl.addEventListener('pause', () => window.WahidWakeLock?.release('guide_video'));
    videoEl.addEventListener('ended', () => window.WahidWakeLock?.release('guide_video'));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay && overlay.classList.contains('open')) {
        close();
      }
    });

    const onViewportChange = () => {
      if (!overlay || !overlay.classList.contains('open')) return;
      if (manualOverride) return; // keep explicit user selection while open
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const desired = detectAutoVariant();
        if (desired !== activeVariantKey) {
          applyVariant(desired, { preserveTime: true });
        }
      }, 150);
    };
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
  }

  function applyVariant(variantKey, opts = {}) {
    const v = VARIANTS[variantKey] || VARIANTS.landscape;
    const isSame = activeVariantKey === v.key && videoEl && videoEl.getAttribute('src') === v.src;

    dialogEl.classList.toggle('is-portrait', v.key === 'portrait');
    dialogEl.classList.toggle('is-landscape', v.key !== 'portrait');
    dialogEl.setAttribute('data-variant', v.key);

    if (modeBtn) {
      const autoTag = manualOverride ? '' : ' · อัตโนมัติ';
      modeBtn.textContent = `${v.badge}${autoTag}`;
      modeBtn.title =
        v.key === 'portrait'
          ? 'กำลังเล่นเวอร์ชันแนวตั้ง 9:16 — แตะเพื่อสลับเป็นแนวนอน 16:9 (PC)'
          : 'กำลังเล่นเวอร์ชันแนวนอน 16:9 — แตะเพื่อสลับเป็นแนวตั้ง 9:16 (มือถือ)';
    }
    if (footNoteEl) footNoteEl.textContent = v.footNote;
    if (dl720El) {
      dl720El.href = v.src;
      dl720El.setAttribute('download', v.dl720Name);
    }
    if (dl1080El) {
      dl1080El.href = v.hdUrl;
      dl1080El.setAttribute('download', v.dl1080Name);
    }

    if (isSame) return;

    const prevTime = opts.preserveTime && videoEl ? videoEl.currentTime || 0 : 0;
    const wasPlaying = opts.preserveTime && videoEl ? !videoEl.paused : false;
    const prevRate = videoEl ? videoEl.playbackRate || 1 : 1;

    activeVariantKey = v.key;
    videoEl.setAttribute('poster', v.poster);
    videoEl.setAttribute('src', v.src);
    videoEl.load();
    videoEl.playbackRate = prevRate;

    if (opts.preserveTime && prevTime > 0.2) {
      const restore = () => {
        try {
          videoEl.currentTime = prevTime;
          videoEl.playbackRate = prevRate;
        } catch (_) { /* ignore */ }
        syncActiveChapter();
        if (wasPlaying) {
          const p = videoEl.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      };
      videoEl.addEventListener('loadedmetadata', restore, { once: true });
    } else if (wasPlaying || opts.autoplay) {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  function syncActiveChapter() {
    if (!videoEl || !chapBtns.length) return;
    const t = videoEl.currentTime || 0;
    let activeIdx = 0;
    for (let i = 0; i < CHAPTERS.length; i++) {
      if (t >= CHAPTERS[i].sec - 0.3) activeIdx = i;
    }
    chapBtns.forEach((btn, idx) => {
      btn.classList.toggle('active', idx === activeIdx);
    });
  }

  function seekTo(sec) {
    if (!videoEl) return;
    if (!activeVariantKey) applyVariant(resolveVariantKey(), { autoplay: false });
    const doSeek = () => {
      try {
        videoEl.currentTime = Math.max(0, sec);
      } catch (_) { /* ignore before ready */ }
      syncActiveChapter();
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    };
    if (videoEl.readyState >= 1) {
      doSeek();
    } else {
      videoEl.addEventListener('loadedmetadata', doSeek, { once: true });
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  function setSpeed(spd) {
    if (videoEl) videoEl.playbackRate = spd;
    speedBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.getAttribute('data-wgv-speed')) === spd);
    });
  }

  function open(startSec) {
    buildModal();
    manualOverride = null; // re-evaluate current device orientation every time modal opens
    lastFocused = document.activeElement;
    const desired = resolveVariantKey();
    const shouldAutoplay = !(typeof startSec === 'number' && Number.isFinite(startSec) && startSec >= 0);
    applyVariant(desired, { autoplay: shouldAutoplay, preserveTime: false });
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (!shouldAutoplay) {
      seekTo(startSec);
    }
    const closeBtn = overlay.querySelector('#wgvCloseBtn');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function close() {
    if (!overlay) return;
    overlay.classList.remove('open');
    document.body.style.overflow = '';
    window.WahidWakeLock?.release('guide_video');
    if (videoEl) {
      try { videoEl.pause(); } catch (_) { /* ignore */ }
    }
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
    }
  }

  function bindTriggers() {
    document.addEventListener('click', (e) => {
      const trig = e.target && e.target.closest ? e.target.closest('[data-open-guide-video]') : null;
      if (!trig) return;
      e.preventDefault();
      const raw = trig.getAttribute('data-guide-sec');
      const sec = raw !== null && raw !== '' ? Number(raw) : undefined;
      open(Number.isFinite(sec) ? sec : undefined);
    });
  }

  window.WahidGuideVideo = {
    open,
    close,
    seekTo,
    detectAutoVariant,
    getActiveVariant: () => activeVariantKey,
    chapters: CHAPTERS,
  };
  bindTriggers();
})();
