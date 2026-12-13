'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../lib/db');
const { createServer } = require('../server');

let server;
let baseUrl;
let tmpDbPath;
let conn;

test.before(async () => {
  tmpDbPath = path.join(os.tmpdir(), `bs-pwa-test-${Date.now()}.sqlite`);
  conn = openDb(tmpDbPath);
  server = createServer(conn);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (conn) conn.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(`${tmpDbPath}${suffix}`); } catch (_) {}
  }
});

test('BrightSpeak standalone PWA manifest, icons, SW, and Apple meta tags are served properly', async () => {
  // 1. HTML meta tags
  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /rel="manifest"\s+href="manifest\.webmanifest"/);
  assert.match(html, /name="apple-mobile-web-app-capable"\s+content="yes"/);
  assert.match(html, /name="apple-mobile-web-app-title"\s+content="BrightSpeak"/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="apple-touch-icon"[^>]*href="icons\/apple-touch-icon\.png"/);
  assert.match(html, /id="modal-pwa-install"/);

  // 2. Web App Manifest
  const manRes = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(manRes.status, 200);
  assert.match(manRes.headers.get('content-type') || '', /application\/manifest\+json/i);
  assert.match(manRes.headers.get('cache-control') || '', /no-cache/i);
  const manifest = await manRes.json();
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './?source=pwa');
  assert.equal(manifest.short_name, 'BrightSpeak');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);

  // 3. Every declared icon + Apple touch icons exist and return PNG
  for (const ic of manifest.icons) {
    const r = await fetch(`${baseUrl}/${ic.src}`);
    assert.equal(r.status, 200, `Icon missing: ${ic.src}`);
    assert.match(r.headers.get('content-type') || '', /image\/png/i);
  }
  for (const appleIcon of ['icons/apple-touch-icon.png', 'icons/apple-touch-icon-167.png', 'icons/apple-touch-icon-152.png']) {
    const r = await fetch(`${baseUrl}/${appleIcon}`);
    assert.equal(r.status, 200, `Apple icon missing: ${appleIcon}`);
    assert.match(r.headers.get('content-type') || '', /image\/png/i);
  }

  // 4. Scoped Service Worker
  const swRes = await fetch(`${baseUrl}/sw.js`);
  assert.equal(swRes.status, 200);
  assert.match(swRes.headers.get('content-type') || '', /javascript/i);
  assert.match(swRes.headers.get('cache-control') || '', /no-cache/i);
  const swText = await swRes.text();
  assert.match(swText, /CACHE_PREFIX\s*=\s*'brightspeak-pwa-'/);
  assert.match(swText, /has\('range'\)/);
  assert.match(swText, /rel\.startsWith\('api\/'\)/);
});
