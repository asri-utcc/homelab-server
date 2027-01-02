/**
 * Homelab Portal — Service Worker (PWA) v88
 * High-speed Android PWA caching + Native Web Push Notifications
 * - Lean precache (fast SW install & update)
 * - Never intercepts API routes (root or sub-app /api/), /downloads/, binary files, or proxied sub-apps
 * - Cache-First for versioned (?v=...) JS/CSS assets (0ms instant paint on Android PWA)
 * - Stale-While-Revalidate for unversioned static assets & icons only
 * - Network-First with fast 1.8s fallback timeout for HTML navigations (fresh yet never hangs)
 * - Rich Push Notification handler with smart deep-link routing to /gemini?session=...
 */

const CACHE_NAME = 'homelab-pwa-v97';
const PRECACHE_ASSETS = [
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/badge-96.png',
];

const BYPASS_PREFIXES = [
  '/api',
  '/auth',
  '/login',
  '/downloads',
  '/terminal',
  '/os',
  '/brightspeak',
  '/iot',
  '/rpg',
  '/gateway',
  '/obsidian',
  '/files',
  '/mongo',
  '/portainer',
  '/vpn',
  '/khaidee',
];

const BINARY_DOWNLOAD_RE = /\.(apk|ipa|zip|tar|gz|tgz|7z|rar|exe|msi|dmg|deb|rpm|bin|mp4|mkv|webm|mov|mp3|wav|ogg|flac|pdf|glb|gltf)$/i;

function shouldBypassPath(pathname) {
  if (pathname === '/sw.js') return true;
  if (pathname.includes('/api/')) return true;
  if (BINARY_DOWNLOAD_RE.test(pathname)) return true;
  for (const prefix of BYPASS_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

function isCacheableResponse(res) {
  if (!res || res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
  const cc = (res.headers.get('cache-control') || '').toLowerCase();
  if (cc.includes('no-store') || cc.includes('private')) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/event-stream')) return false;
  return true;
}

// Install Event — precache lightweight core icons & manifest immediately
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('[SW] Pre-cache partial fail:', err);
      });
    })
  );
});

// Activate Event — cleanup old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) return caches.delete(key);
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event — optimized for instant Android PWA startup
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.cache === 'no-store') return;
  if (req.headers.has('range')) return;

  const url = new URL(req.url);
  // Only handle same-origin Lab Dashboard requests; never intercept APIs, SSE, auth, or proxied sub-apps
  if (url.origin !== self.location.origin) return;
  if (shouldBypassPath(url.pathname)) return;

  const isHtmlNav = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  const isAsset = /\.(js|css|png|jpg|jpeg|webp|svg|ico|woff2?|json)$/i.test(url.pathname);
  const isVersionedAsset = isAsset && url.searchParams.has('v');

  // 1. Versioned JS/CSS (?v=...) -> Cache-First (0ms instant load; version bump updates automatically)
  if (isVersionedAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((netRes) => {
            if (isCacheableResponse(netRes)) {
              cache.put(req, netRes.clone()).catch(() => {});
            }
            return netRes;
          });
        })
      )
    );
    return;
  }

  // 2. HTML Navigations -> Fast Network-First with 1.8s cache race so slow mobile networks never hang
  if (isHtmlNav) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => {
        const netPromise = fetch(req).then((netRes) => {
          if (isCacheableResponse(netRes)) {
            cache.put(req, netRes.clone()).catch(() => {});
          }
          return netRes;
        });

        return cache.match(req).then((cached) => {
          if (!cached) {
            return netPromise.catch(() => caches.match('/index.html'));
          }
          // Race network against 1.8s timeout: fast Wi-Fi gets fresh HTML, slow 4G paints cached shell immediately
          let timerId;
          const timeoutFallback = new Promise((resolve) => {
            timerId = setTimeout(() => resolve(cached), 1800);
          });
          return Promise.race([
            netPromise.then((res) => { clearTimeout(timerId); return res; }).catch(() => cached),
            timeoutFallback,
          ]);
        });
      })
    );
    return;
  }

  // 3. Other Static Assets ONLY -> Stale-While-Revalidate (never cache arbitrary non-asset endpoints)
  if (!isAsset) return;
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cachedResponse) => {
        const fetchPromise = fetch(req)
          .then((networkResponse) => {
            if (isCacheableResponse(networkResponse)) {
              cache.put(req, networkResponse.clone()).catch(() => {});
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      })
    )
  );
});

// ── Native Web Push Notification Receiver (Android PWA / Desktop) ────────────
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { title: 'Homelab Alert', body: event.data ? event.data.text() : 'มีการแจ้งเตือนจาก Homelab' };
  }

  const title = data.title || 'Homelab Control Panel';
  const options = {
    body: data.body || 'แตะเพื่อเปิดดูรายละเอียด',
    icon: data.icon || '/icons/icon-192.png',
    badge: data.badge || '/icons/badge-96.png',
    tag: data.tag || 'homelab-general',
    renotify: data.renotify !== false,
    vibrate: data.vibrate || [120, 60, 120],
    requireInteraction: data.requireInteraction === true,
    timestamp: Date.now(),
    data: {
      url: data.url || '/',
    },
    actions: Array.isArray(data.actions) && data.actions.length
      ? data.actions
      : [{ action: 'open', title: 'เปิดดู' }],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  const fullTargetUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      // Prefer focusing an existing tab on the exact target path (e.g. /gemini)
      const targetPath = new URL(fullTargetUrl).pathname;
      const exactClient = clientList.find((c) => {
        try { return new URL(c.url).pathname === targetPath; } catch (_) { return false; }
      });
      const candidate = exactClient || clientList.find((c) => c.url && c.url.startsWith(self.location.origin));
      if (candidate) {
        try {
          if (candidate.url !== fullTargetUrl && 'navigate' in candidate) {
            await candidate.navigate(fullTargetUrl);
          }
          if ('focus' in candidate) return await candidate.focus();
        } catch (_) {}
      }
      if (clients.openWindow) {
        return clients.openWindow(fullTargetUrl);
      }
    })
  );
});
