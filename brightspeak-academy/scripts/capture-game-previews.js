#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || '/home/dev/.cache/ms-playwright';

const { chromium } = require('/home/dev/.local/share/lab-browser/node_modules/playwright-core');
const dbMod = require('../lib/db');
const authMod = require('../lib/auth');
const { buildGameCatalog, buildPreviewPayload, PREVIEW_DIR } = require('../lib/game-catalog');

const BASE_URL = process.env.BRIGHTSPEAK_URL || 'http://127.0.0.1:8094';

// Best representative level for each Math board so every screenshot shows rich CPA visuals!
const MATH_CAPTURE_LEVEL = {
  'math-count-garden': 1,
  'math-more-less': 1,
  'math-pattern-train': 1,
  'math-shape-safari': 1,
  'math-ten-frame': 2,
  'math-story-sums': 2,
  'math-block-builder': 3,
  'math-array-garden': 4,
  'math-pizza-fractions': 5,
  'math-clock': 4,
  'math-baht-shop': 5,
  'math-measure-lab': 3,
  'math-graph-detective': 3,
  'math-rocket-sprint': 6
};

const ENGLISH_CAPTURE_LEVEL = {
  'safari-ispy': 1,
  'feed-bobo': 1,
  'claw-machine': 1,
  'whack-a-word': 1,
  'boba-chef': 2,
  'dress-up-mali': 1,
  'balloon-pop': 1,
  'magic-room': 1,
  'memory-flip': 2,
  'baamboozle-boxes': 2,
  'magic-wheel': 2,
  'mini-roleplay': 1,
  'choose-story': 2,
  'phonics-detective': 2,
  'word-bingo': 2,
  'odd-one-out': 2,
  'category-sorter': 2,
  'big-bigger-biggest': 2,
  'sentence-train': 2,
  'spelling-bees': 3,
  'boss-quiz': 2,
  'sing-along': 2,
  'video-theater': 2,
  'story-theater': 2,
  'phonics-blender': 1
};

async function main() {
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  const conn = dbMod.getDb();
  const catalog = buildGameCatalog();
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });

  let captured = 0;
  let failed = 0;

  try {
    const context = await browser.newContext({
      viewport: { width: 960, height: 640 },
      deviceScaleFactor: 1
    });
    // Attach a signed superadmin cookie so authenticated assets (like /api/video-lessons/:id/stream) load cleanly
    const adminRow = conn.prepare("SELECT id, family_id FROM users WHERE role = 'superadmin' LIMIT 1").get();
    if (adminRow) {
      const tok = authMod.signPayload({ role: 'superadmin', userId: adminRow.id, familyId: adminRow.family_id });
      const u = new URL(BASE_URL);
      await context.addCookies([{
        name: authMod.COOKIE_NAME,
        value: encodeURIComponent(tok),
        domain: u.hostname,
        path: '/'
      }]);
    }
    const page = await context.newPage();

    const onlyArg = process.argv.find((a) => a.startsWith('--only='));
    const onlySet = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean)) : null;

    // Prevent Google Fonts network stalls from delaying screenshots if slow
    await page.route('https://fonts.googleapis.com/**', (route) => route.continue().catch(() => route.abort()));
    await page.route('https://fonts.gstatic.com/**', (route) => route.continue().catch(() => route.abort()));

    await page.goto(`${BASE_URL}/game-preview-stage.html`, { waitUntil: 'networkidle', timeout: 25000 });
    await page.waitForFunction(() => typeof window.__renderPreview === 'function', { timeout: 10000 });

    for (const g of catalog.games) {
      if (onlySet && !onlySet.has(g.id)) continue;
      try {
        const level = g.subject === 'math'
          ? (MATH_CAPTURE_LEVEL[g.id] ?? g.minLevel)
          : (ENGLISH_CAPTURE_LEVEL[g.id] ?? Math.max(g.minLevel, 2));

        const preview = buildPreviewPayload(g.id, { level, lang: 'th', seed: 20261213 + g.order * 97 }, conn);
        if (!preview) throw new Error('No preview payload');

        const badgeText = g.subject === 'math'
          ? `คณิตศาสตร์ · ${preview.levelLabel}`
          : (g.hasQuizPhase ? `ระยะที่ 1: สอนคำศัพท์ · ${preview.levelLabel}` : `ภาษาอังกฤษ · ${preview.levelLabel}`);

        await page.evaluate(({ gameDef, payload, opts }) => {
          window.__renderPreview(gameDef, payload, opts);
        }, {
          gameDef: preview.gameDef,
          payload: preview.payload,
          opts: {
            badgeText,
            startSong: g.id === 'sing-along'
          }
        });

        // Game-specific visual polish so the captured screenshot shows the game in action!
        if (g.id === 'memory-flip') {
          await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('#game-canvas .flip-card, #game-canvas button[data-word]'));
            if (btns[0]) btns[0].click();
          });
        } else if (g.id === 'baamboozle-boxes') {
          await page.evaluate(() => {
            const box = document.querySelector('#game-canvas .mystery-box');
            if (box) box.click();
          });
        } else if (g.id === 'boba-chef') {
          await page.evaluate((ord) => {
            const step0 = ord && ord.steps && ord.steps[0];
            const exp = step0 && step0.expected && step0.expected.word;
            if (!exp) return;
            const btn = Array.from(document.querySelectorAll('#game-canvas button[data-word]')).find((b) => b.dataset.word === exp);
            if (btn) btn.click();
          }, preview.payload && preview.payload.orders && preview.payload.orders[0]);
        } else if (g.id === 'video-theater') {
          await page.evaluate(async () => {
            const vid = document.querySelector('#game-canvas video');
            if (!vid) return;
            vid.muted = true;
            await new Promise((resolve) => {
              const done = () => resolve();
              vid.addEventListener('seeked', done, { once: true });
              vid.addEventListener('error', done, { once: true });
              setTimeout(done, 4000);
              const seek = () => { try { vid.currentTime = 5.0; } catch (_) { done(); } };
              if (vid.readyState >= 1) seek();
              else vid.addEventListener('loadedmetadata', seek, { once: true });
            });
            // Trigger the real Pause & Explain overlay so admin sees both the video frame + Teacher Explain card!
            const pauseBtn = Array.from(document.querySelectorAll('#game-canvas button')).find((b) => /Pause & Teacher Explain/i.test(b.textContent || ''));
            if (pauseBtn) pauseBtn.click();
          });
        }

        await page.waitForTimeout(260);
        const stage = page.locator('#stage-root');
        const outPath = path.join(PREVIEW_DIR, `${g.id}.png`);
        await stage.screenshot({ path: outPath, type: 'png' });
        captured += 1;
        process.stdout.write(`  [OK] ${g.id}.png (${g.subject})\n`);

        // For 2-phase English games, also capture Phase 2 (Shuffled Random Quiz)
        if (g.hasQuizPhase) {
          await page.evaluate(({ gameDef, payload, opts }) => {
            window.__renderPreview(gameDef, payload, opts);
          }, {
            gameDef: preview.gameDef,
            payload: preview.payload,
            opts: {
              badgeText: `ระยะที่ 2: สุ่มถาม · ${preview.levelLabel}`,
              shuffleToQuiz: true
            }
          });
          await page.waitForTimeout(260);
          const quizOutPath = path.join(PREVIEW_DIR, `${g.id}-quiz.png`);
          await stage.screenshot({ path: quizOutPath, type: 'png' });
          captured += 1;
          process.stdout.write(`  [OK] ${g.id}-quiz.png (phase 2)\n`);
        }
      } catch (err) {
        failed += 1;
        console.error(`  [FAIL] ${g.id}:`, err.message);
      }
    }
  } finally {
    await browser.close();
  }

  console.log(`\nDone! Captured ${captured} screenshots into ${PREVIEW_DIR} (${failed} failed).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
