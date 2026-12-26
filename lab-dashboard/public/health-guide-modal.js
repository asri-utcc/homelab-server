/**
 * Wahid Bio-OS v4 — Interactive Guide Video Modal
 * Shared between /health (Desktop Full Hub) and /weight (Mobile Coach).
 * Features:
 * - Zero eager video download (src/preload loaded only when modal opens)
 * - 9 clickable chapter jump pills synced to actual video timeline
 * - Playback speed switcher (1× / 1.25× / 1.5× / 2×)
 * - 720p stream (/media/wahid-bioos-v4-guide.mp4) + optional 1080p HD download
 * - Accessible dialog (Esc / backdrop click / close button)
 */
(function () {
  'use strict';

  const VIDEO_SRC = '/media/wahid-bioos-v4-guide.mp4';
  const POSTER_SRC = '/media/wahid-bioos-v4-poster.png';
  const HD_DOWNLOAD_URL =
    '/api/gemini/local-file?path=' +
    encodeURIComponent('/home/dev/.gemini/outputs/videos/wahid-bioos-v4-guide.mp4') +
    '&download=1';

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
  let videoEl = null;
  let chapBtns = [];
  let speedBtns = [];
  let lastFocused = null;
  let mounted = false;

  function injectStyles() {
    if (document.getElementById('wgv-styles')) return;
    const style = document.createElement('style');
    style.id = 'wgv-styles';
    style.textContent = `
      .wgv-overlay {
        position: fixed; inset: 0; z-index: 1200;
        display: none; align-items: center; justify-content: center;
        padding: 16px;
        background: rgba(3, 6, 12, 0.82);
        backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
      }
      .wgv-overlay.open { display: flex; animation: wgvFade .18s ease-out; }
      @keyframes wgvFade { from { opacity: 0; } to { opacity: 1; } }
      .wgv-dialog {
        width: min(920px, 100%);
        max-height: calc(100vh - 28px);
        max-height: calc(100dvh - 28px);
        overflow-y: auto;
        border-radius: 20px;
        background: linear-gradient(160deg, #0D1522 0%, #09101B 100%);
        border: 1px solid rgba(16, 217, 152, 0.34);
        box-shadow: 0 28px 72px rgba(0, 0, 0, 0.68);
        color: #F4F2EC;
        font-family: "IBM Plex Sans Thai", "Noto Sans Thai", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .wgv-head {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 13px 16px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      }
      .wgv-title-wrap { min-width: 0; }
      .wgv-title {
        margin: 0; font-size: 15.5px; font-weight: 800; line-height: 1.3;
        display: flex; align-items: center; gap: 7px; flex-wrap: wrap;
      }
      .wgv-badge {
        font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
        background: rgba(16, 217, 152, 0.15); color: #6EE7B7;
        border: 1px solid rgba(16, 217, 152, 0.36); white-space: nowrap;
      }
      .wgv-sub { margin: 2px 0 0; font-size: 12px; color: #92A0B5; }
      .wgv-close {
        flex: none; width: 34px; height: 34px; border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(24, 36, 56, 0.85); color: #E2E8F0;
        font-size: 16px; line-height: 1; cursor: pointer;
        display: grid; place-items: center;
      }
      .wgv-close:hover { background: rgba(244, 79, 109, 0.22); border-color: rgba(244, 79, 109, 0.55); color: #FDA4AF; }
      .wgv-stage {
        position: relative; width: 100%; aspect-ratio: 16 / 9;
        background: #02050A;
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      }
      .wgv-stage video {
        width: 100%; height: 100%; display: block; object-fit: contain; background: #02050A;
      }
      .wgv-body { padding: 12px 16px 15px; display: flex; flex-direction: column; gap: 11px; }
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
      .wgv-chap {
        display: flex; align-items: center; gap: 7px; text-align: left;
        padding: 7px 10px; border-radius: 10px; cursor: pointer; font-family: inherit;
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
        .wgv-overlay { padding: 8px; align-items: center; }
        .wgv-dialog { border-radius: 16px; max-height: calc(100dvh - 16px); }
        .wgv-head { padding: 11px 13px; }
        .wgv-title { font-size: 14px; }
        .wgv-body { padding: 10px 12px 13px; gap: 9px; }
        .wgv-chapters { grid-template-columns: 1fr 1fr; gap: 5px; }
        .wgv-chap:last-child:nth-child(odd) { grid-column: 1 / -1; }
        .wgv-chap { padding: 6px 8px; font-size: 11.2px; }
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
      <div class="wgv-dialog">
        <div class="wgv-head">
          <div class="wgv-title-wrap">
            <h2 class="wgv-title" id="wgvTitle">🎬 วิดีโอคู่มือ Wahid Bio-OS <span class="wgv-badge">9 บท · 4:47 นาที</span></h2>
            <p class="wgv-sub">แตะชื่อบทด้านล่างเพื่อข้ามไปยังส่วนที่ต้องการดูได้ทันทีครับนายท่าน</p>
          </div>
          <button type="button" class="wgv-close" id="wgvCloseBtn" aria-label="ปิดวิดีโอคู่มือ" title="ปิด (Esc)">✕</button>
        </div>
        <div class="wgv-stage">
          <video id="wgvVideo" controls playsinline preload="none" poster="${POSTER_SRC}"></video>
        </div>
        <div class="wgv-body">
          <div class="wgv-chapters-head">
            <span>📑 สารบัญบทเรียน (คลิกเพื่อข้ามช่วง)</span>
            <div class="wgv-speeds">
              <span>ความเร็ว:</span>
              ${speedHtml}
            </div>
          </div>
          <div class="wgv-chapters">${chapHtml}</div>
          <div class="wgv-foot">
            <span>720p สตรีมไว · รองรับทั้งคอมพิวเตอร์และแอป Homelab Android</span>
            <div class="wgv-links">
              <a class="wgv-dl" href="${VIDEO_SRC}" download="wahid-bioos-v4-guide-720p.mp4">⬇️ 720p (9 MB)</a>
              <a class="wgv-dl wgv-dl--hd" href="${HD_DOWNLOAD_URL}" download="wahid-bioos-v4-guide-1080p.mp4">📥 1080p HD</a>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    videoEl = overlay.querySelector('#wgvVideo');
    chapBtns = Array.from(overlay.querySelectorAll('.wgv-chap'));
    speedBtns = Array.from(overlay.querySelectorAll('.wgv-speed'));

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    overlay.querySelector('#wgvCloseBtn').addEventListener('click', close);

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

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay && overlay.classList.contains('open')) {
        close();
      }
    });
  }

  function ensureVideoLoaded() {
    if (!videoEl) return;
    if (!videoEl.getAttribute('src')) {
      videoEl.setAttribute('src', VIDEO_SRC);
      videoEl.load();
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
    ensureVideoLoaded();
    if (!videoEl) return;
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
    lastFocused = document.activeElement;
    ensureVideoLoaded();
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (typeof startSec === 'number' && Number.isFinite(startSec) && startSec >= 0) {
      seekTo(startSec);
    } else {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    const closeBtn = overlay.querySelector('#wgvCloseBtn');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function close() {
    if (!overlay) return;
    overlay.classList.remove('open');
    document.body.style.overflow = '';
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

  window.WahidGuideVideo = { open, close, seekTo, chapters: CHAPTERS };
  bindTriggers();
})();
