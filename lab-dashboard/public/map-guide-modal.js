/**
 * Personal Map OS — Vertical 9:16 Mobile-First Guide Video Modal
 * Embedded inside /map for instant on-phone viewing.
 * Features:
 * - Zero eager download (src loaded only when user taps "คู่มือ")
 * - 7 clickable chapter jump pills synced to audio timeline
 * - Playback speed switcher (1× / 1.25× / 1.5× / 2×)
 * - Screen Wake Lock while playing (best-effort)
 * - 720p faststart streaming + 1080p HD Master download
 */
(function () {
  'use strict';

  const VIDEO_SRC = '/media/personal-map-guide-mobile.mp4';
  const POSTER_SRC = '/media/personal-map-guide-poster.jpg';
  const HD_URL =
    '/api/gemini/local-file?path=' +
    encodeURIComponent('/home/dev/.gemini/outputs/videos/personal-map-guide-mobile.mp4') +
    '&download=1';

  const CHAPTERS = [
    { sec: 0, label: 'ภาพรวมแผนที่ส่วนตัว', tag: '0:00' },
    { sec: 16.88, label: 'ปุ่มเปิด-ปิด & พักเตือนด่าน', tag: '0:17' },
    { sec: 40.79, label: 'หน้าสด & ตรวจสุขภาพระบบ', tag: '0:41' },
    { sec: 57.56, label: 'AI Map Copilot สั่งงานได้', tag: '0:58' },
    { sec: 79.01, label: 'ปักหมุด ลากแก้ & ปิดเสียงจุด', tag: '1:19' },
    { sec: 100.61, label: 'สแกนเส้นทาง & เวลาออกรถ', tag: '1:41' },
    { sec: 119.17, label: 'ทริปย้อนหลัง & แชร์ตำแหน่งสด', tag: '1:59' },
  ];

  const TOTAL_BADGE = '7 บท · 2:22 · แนวตั้ง 9:16';
  const SPEEDS = [1, 1.25, 1.5, 2];

  let overlay = null;
  let videoEl = null;
  let chapBtns = [];
  let speedBtns = [];
  let lastFocused = null;
  let mounted = false;
  let srcLoaded = false;
  let wakeLock = null;

  async function acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (_) {}
  }
  function releaseWakeLock() {
    try {
      if (wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (_) {}
  }

  function injectStyles() {
    if (document.getElementById('mgv-styles')) return;
    const style = document.createElement('style');
    style.id = 'mgv-styles';
    style.textContent = `
      .mgv-overlay {
        position: fixed; inset: 0; z-index: 9999;
        display: none; align-items: center; justify-content: center;
        padding: 12px;
        background: rgba(3, 6, 12, 0.9);
        backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
      }
      .mgv-overlay.open { display: flex; animation: mgvFade .18s ease-out; }
      @keyframes mgvFade { from { opacity: 0; } to { opacity: 1; } }
      .mgv-dialog {
        width: min(440px, 100%);
        max-height: calc(100vh - 20px);
        max-height: calc(100dvh - 20px);
        overflow-y: auto;
        border-radius: 20px;
        background: linear-gradient(160deg, #0d1522 0%, #09101b 100%);
        border: 1px solid rgba(0, 212, 184, 0.42);
        box-shadow: 0 28px 72px rgba(0, 0, 0, 0.78);
        color: #ecf2f9;
        font-family: "Noto Sans Thai", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        -webkit-overflow-scrolling: touch;
      }
      .mgv-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 11px 14px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      }
      .mgv-title {
        margin: 0; font-size: 14.5px; font-weight: 800; line-height: 1.3;
        display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      }
      .mgv-badge {
        font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
        background: rgba(0, 212, 184, 0.15); color: #5eead4;
        border: 1px solid rgba(0, 212, 184, 0.36); white-space: nowrap;
      }
      .mgv-close {
        flex: none; width: 32px; height: 32px; border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(24, 36, 56, 0.85); color: #e2e8f0;
        font-size: 15px; line-height: 1; cursor: pointer;
        display: grid; place-items: center;
      }
      .mgv-close:hover { background: rgba(244, 63, 94, 0.22); border-color: rgba(244, 63, 94, 0.55); color: #fda4af; }
      .mgv-stage {
        position: relative; width: 100%;
        aspect-ratio: 9 / 16;
        max-height: 68vh; max-height: 68dvh;
        background: #02050a;
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
        display: flex; align-items: center; justify-content: center;
      }
      .mgv-stage video {
        width: 100%; height: 100%; display: block; object-fit: contain; background: #02050a;
      }
      .mgv-body { padding: 11px 13px 14px; display: flex; flex-direction: column; gap: 9px; }
      .mgv-chapters-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        font-size: 11.5px; color: #8fa3bc; font-weight: 600;
      }
      .mgv-speeds { display: inline-flex; gap: 4px; align-items: center; }
      .mgv-speed {
        padding: 3px 8px; border-radius: 8px; font-size: 11px; font-weight: 700;
        border: 1px solid rgba(148, 163, 184, 0.22); background: rgba(18, 27, 43, 0.9);
        color: #8fa3bc; cursor: pointer; font-family: inherit;
      }
      .mgv-speed.active {
        background: rgba(56, 189, 248, 0.18); color: #7dd3fc;
        border-color: rgba(56, 189, 248, 0.48);
      }
      .mgv-chapters { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
      .mgv-chap:last-child:nth-child(odd) { grid-column: 1 / -1; }
      .mgv-chap {
        display: flex; align-items: center; gap: 6px; text-align: left;
        padding: 7px 8px; border-radius: 10px; cursor: pointer; font-family: inherit;
        border: 1px solid rgba(148, 163, 184, 0.18); background: rgba(18, 27, 43, 0.85);
        color: #cbd5e1; font-size: 11.5px; font-weight: 600; line-height: 1.25;
      }
      .mgv-chap:hover { border-color: rgba(0, 212, 184, 0.48); color: #ecf2f9; }
      .mgv-chap.active {
        background: rgba(0, 212, 184, 0.15); border-color: rgba(0, 212, 184, 0.55);
        color: #5eead4; font-weight: 700;
      }
      .mgv-chap-time {
        flex: none; font-size: 10px; font-weight: 800; padding: 2px 5px; border-radius: 6px;
        background: rgba(148, 163, 184, 0.14); color: #7dd3fc; font-variant-numeric: tabular-nums;
      }
      .mgv-chap.active .mgv-chap-time { background: rgba(0, 212, 184, 0.25); color: #99f6e4; }
      .mgv-foot {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding-top: 8px; border-top: 1px solid rgba(148, 163, 184, 0.12);
        font-size: 11px; color: #8fa3bc;
      }
      .mgv-links { display: flex; gap: 6px; flex-wrap: wrap; }
      .mgv-dl {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 5px 9px; border-radius: 9px; text-decoration: none;
        font-size: 11px; font-weight: 700;
        border: 1px solid rgba(148, 163, 184, 0.26);
        background: rgba(18, 27, 43, 0.9); color: #cbd5e1;
      }
      .mgv-dl:hover { border-color: rgba(56, 189, 248, 0.5); color: #7dd3fc; }
      .mgv-dl--hd {
        border-color: rgba(0, 212, 184, 0.36); color: #5eead4;
        background: rgba(0, 212, 184, 0.1);
      }
      @media (max-width: 600px) {
        .mgv-overlay { padding: 6px; }
        .mgv-dialog { border-radius: 16px; max-height: calc(100dvh - 12px); }
      }
    `;
    document.head.appendChild(style);
  }

  function buildModal() {
    if (mounted) return;
    mounted = true;
    injectStyles();

    overlay = document.createElement('div');
    overlay.className = 'mgv-overlay';
    overlay.id = 'personalMapGuideModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'mgvTitle');

    const chapHtml = CHAPTERS.map(
      (c, idx) =>
        `<button type="button" class="mgv-chap${idx === 0 ? ' active' : ''}" data-mgv-sec="${c.sec}">` +
        `<span class="mgv-chap-time">${c.tag}</span>` +
        `<span>${idx + 1}. ${c.label}</span>` +
        `</button>`
    ).join('');

    const speedHtml = SPEEDS.map(
      (s) =>
        `<button type="button" class="mgv-speed${s === 1 ? ' active' : ''}" data-mgv-speed="${s}">${s}×</button>`
    ).join('');

    overlay.innerHTML = `
      <div class="mgv-dialog">
        <div class="mgv-head">
          <h2 class="mgv-title" id="mgvTitle">🎬 คู่มือ Personal Map OS <span class="mgv-badge">${TOTAL_BADGE}</span></h2>
          <button type="button" class="mgv-close" id="mgvCloseBtn" aria-label="ปิดวิดีโอคู่มือ" title="ปิด (Esc)">✕</button>
        </div>
        <div class="mgv-stage">
          <video id="mgvVideo" controls playsinline preload="none" poster="${POSTER_SRC}"></video>
        </div>
        <div class="mgv-body">
          <div class="mgv-chapters-head">
            <span>📑 สารบัญ ${CHAPTERS.length} บท (แตะข้ามช่วง)</span>
            <div class="mgv-speeds">
              <span>ความเร็ว:</span>
              ${speedHtml}
            </div>
          </div>
          <div class="mgv-chapters">${chapHtml}</div>
          <div class="mgv-foot">
            <span>📱 คลิปแนวตั้งออกแบบเฉพาะสำหรับดูบนมือถือ</span>
            <div class="mgv-links">
              <a class="mgv-dl" href="${VIDEO_SRC}" download="personal-map-guide-mobile-720p.mp4">⬇️ 720p</a>
              <a class="mgv-dl mgv-dl--hd" href="${HD_URL}" download="personal-map-guide-mobile-1080p.mp4">📥 1080p HD</a>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    videoEl = overlay.querySelector('#mgvVideo');
    chapBtns = Array.from(overlay.querySelectorAll('.mgv-chap'));
    speedBtns = Array.from(overlay.querySelectorAll('.mgv-speed'));

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('#mgvCloseBtn').addEventListener('click', close);

    chapBtns.forEach((btn) => {
      btn.addEventListener('click', () => seekTo(Number(btn.getAttribute('data-mgv-sec')) || 0));
    });
    speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => setSpeed(Number(btn.getAttribute('data-mgv-speed')) || 1));
    });

    videoEl.addEventListener('timeupdate', syncActiveChapter);
    videoEl.addEventListener('seeked', syncActiveChapter);
    videoEl.addEventListener('loadedmetadata', syncActiveChapter);
    videoEl.addEventListener('play', acquireWakeLock);
    videoEl.addEventListener('pause', releaseWakeLock);
    videoEl.addEventListener('ended', releaseWakeLock);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay && overlay.classList.contains('open')) close();
    });
  }

  function ensureLoaded() {
    if (srcLoaded || !videoEl) return;
    srcLoaded = true;
    videoEl.setAttribute('src', VIDEO_SRC);
    videoEl.load();
  }

  function syncActiveChapter() {
    if (!videoEl || !chapBtns.length) return;
    const t = videoEl.currentTime || 0;
    let activeIdx = 0;
    for (let i = 0; i < CHAPTERS.length; i++) {
      if (t >= CHAPTERS[i].sec - 0.3) activeIdx = i;
    }
    chapBtns.forEach((btn, idx) => btn.classList.toggle('active', idx === activeIdx));
  }

  function seekTo(sec) {
    if (!videoEl) return;
    ensureLoaded();
    const doSeek = () => {
      try { videoEl.currentTime = Math.max(0, sec); } catch (_) {}
      syncActiveChapter();
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    };
    if (videoEl.readyState >= 1) doSeek();
    else {
      videoEl.addEventListener('loadedmetadata', doSeek, { once: true });
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  function setSpeed(spd) {
    if (videoEl) videoEl.playbackRate = spd;
    speedBtns.forEach((btn) => btn.classList.toggle('active', Number(btn.getAttribute('data-mgv-speed')) === spd));
  }

  function open(startSec) {
    buildModal();
    lastFocused = document.activeElement;
    ensureLoaded();
    overlay.classList.add('open');
    if (typeof startSec === 'number' && Number.isFinite(startSec) && startSec >= 0) {
      seekTo(startSec);
    } else {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    const closeBtn = overlay.querySelector('#mgvCloseBtn');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function close() {
    if (!overlay) return;
    overlay.classList.remove('open');
    releaseWakeLock();
    if (videoEl) { try { videoEl.pause(); } catch (_) {} }
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  document.addEventListener('click', (e) => {
    const trig = e.target && e.target.closest ? e.target.closest('[data-open-map-guide]') : null;
    if (!trig) return;
    e.preventDefault();
    const raw = trig.getAttribute('data-guide-sec');
    const sec = raw !== null && raw !== '' ? Number(raw) : undefined;
    open(Number.isFinite(sec) ? sec : undefined);
  });

  window.PersonalMapGuideVideo = { open, close, seekTo, chapters: CHAPTERS };
})();
