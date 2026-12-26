/**
 * BrightSpeak Academy — Standalone Service Worker (PWA)
 * Scoped strictly to /brightspeak/ (completely isolated from Homelab root PWA).
 * - Never intercepts /api/*, WebSockets, Range requests, or audio/video media streams (iPadOS safe).
 * - Only cleans up caches prefixed with "brightspeak-pwa-" so other same-origin PWAs are untouched.
 * - Network-First for HTML navigations with a kid-friendly Tailscale/Wi-Fi reconnect fallback.
 * - Cache-First for versioned (?v=...) CSS/JS & icons for instant iPad startup.
 */

const CACHE_PREFIX = 'brightspeak-pwa-';
const CACHE_NAME = `${CACHE_PREFIX}v4`;

const PRECACHE_REL = [
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'assets/sprites/avatar-lion.png',
];

const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>BrightSpeak Academy — กำลังรอการเชื่อมต่อ</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; min-height: 100dvh;
      font-family: -apple-system, BlinkMacSystemFont, 'Noto Sans Thai', system-ui, sans-serif;
      background: linear-gradient(145deg, #0f172a 0%, #312e81 60%, #4338ca 100%);
      color: #fff; display: flex; align-items: center; justify-content: center;
      padding: max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom));
    }
    .box {
      max-width: 420px; width: 100%; text-align: center;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid rgba(255, 255, 255, 0.22);
      backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
      border-radius: 28px; padding: 32px 24px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
    }
    .icon { font-size: 4rem; line-height: 1; margin-bottom: 12px; }
    h1 { font-size: 1.4rem; margin: 0 0 10px; }
    p { font-size: 0.98rem; line-height: 1.6; color: #e2e8f0; margin: 0 0 22px; }
    .tip {
      background: rgba(15, 23, 42, 0.38); border-radius: 16px;
      padding: 12px 14px; font-size: 0.88rem; color: #fde68a;
      margin-bottom: 22px; text-align: left; line-height: 1.55;
    }
    button {
      width: 100%; border: none; border-radius: 16px; padding: 14px 20px;
      font-size: 1.05rem; font-weight: 700; font-family: inherit; cursor: pointer;
      background: linear-gradient(135deg, #f59e0b, #fbbf24); color: #1e1b4b;
      box-shadow: 0 8px 24px rgba(245, 158, 11, 0.38);
    }
    button:active { transform: scale(0.97); }
  </style>
</head>
<body>
  <div class="box">
    <div class="icon">🦁</div>
    <h1>เชื่อมต่อห้องเรียนไม่ได้ชั่วคราว</h1>
    <p>น้องๆ หรือผู้ปกครองลองเช็กอินเทอร์เน็ตสักครู่นะครับ แล้วกดปุ่มด้านล่างเพื่อเข้าห้องเรียนใหม่ได้เลย</p>
    <div class="tip">
      💡 <strong>เช็ก 2 อย่างบน iPad:</strong><br/>
      1. เชื่อมต่อ Wi-Fi หรืออินเทอร์เน็ตอยู่<br/>
      2. เปิดสวิตช์ <strong>Tailscale</strong> (VPN) เป็นสีเขียวไว้แล้ว
    </div>
    <button type="button" onclick="window.location.reload()">🔄 ลองเชื่อมต่อใหม่</button>
  </div>
</body>
</html>`;

function scopePathPrefix() {
  try {
    const u = new URL(self.registration.scope);
    return u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    return '/';
  }
}

function isCacheable(res) {
  if (!res || res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
  const cc = (res.headers.get('cache-control') || '').toLowerCase();
  if (cc.includes('no-store') || cc.includes('private')) return false;
  return true;
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  const base = scopePathPrefix();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(PRECACHE_REL.map((rel) => cache.add(`${base}${rel}`)))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.cache === 'no-store') return;
  // iPadOS Safari breaks media playback if a SW intercepts Range requests
  if (req.headers && req.headers.has('range')) return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const prefix = scopePathPrefix();
  if (!url.pathname.startsWith(prefix)) return;

  const rel = url.pathname.slice(prefix.length);
  // Never intercept API calls, service worker itself, manifest, or audio/video streams
  if (
    rel.startsWith('api/') ||
    rel === 'sw.js' ||
    rel === 'manifest.webmanifest' ||
    /\.(mp4|webm|mp3|wav|m4a|ogg)$/i.test(rel)
  ) {
    return;
  }

  const isNav = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  if (isNav) {
    event.respondWith(
      fetch(req).catch(() =>
        new Response(OFFLINE_HTML, {
          status: 503,
          headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
        })
      )
    );
    return;
  }

  const isStaticAsset = /\.(js|css|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(rel);
  if (!isStaticAsset) return;

  const isVersioned = url.searchParams.has('v');
  if (isVersioned) {
    // Versioned JS/CSS (?v=...) -> Cache-First (instant paint on iPad PWA)
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (isCacheable(res)) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // Icons, sprites, scenes -> Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cached) => {
        const net = fetch(req)
          .then((res) => {
            if (isCacheable(res)) cache.put(req, res.clone());
            return res;
          })
          .catch(() => cached);
        return cached || net;
      })
    )
  );
});
