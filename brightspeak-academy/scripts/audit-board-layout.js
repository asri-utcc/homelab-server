#!/usr/bin/env node
'use strict';

process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || '/home/dev/.cache/ms-playwright';

const { chromium } = require('/home/dev/.local/share/lab-browser/node_modules/playwright-core');
const dbMod = require('../lib/db');
const authMod = require('../lib/auth');
const { buildGameCatalog, buildPreviewPayload } = require('../lib/game-catalog');

const BASE_URL = process.env.BRIGHTSPEAK_URL || 'http://127.0.0.1:8094';

const VIEWPORTS = [
  { name: 'iPad-Air-1180x820', width: 1180, height: 820 },
  { name: 'iPad-1024x768', width: 1024, height: 768 },
  { name: 'Laptop-1280x720', width: 1280, height: 720 },
  { name: 'Tight-1024x660', width: 1024, height: 660 }
];

const MATH_AUDIT_LEVELS = {
  'math-count-garden': 0,
  'math-more-less': 0,
  'math-pattern-train': 1,
  'math-shape-safari': 1,
  'math-ten-frame': 2,
  'math-story-sums': 2,
  'math-block-builder': 3,
  'math-array-garden': 4,
  'math-pizza-fractions': 5,
  'math-clock': 4,
  'math-baht-shop': 5,
  'math-measure-lab': 0,
  'math-graph-detective': 3,
  'math-rocket-sprint': 6
};

async function main() {
  const conn = dbMod.getDb();
  const catalog = buildGameCatalog();
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });

  const failures = [];
  let totalChecks = 0;

  try {
    const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
    const adminRow = conn.prepare("SELECT id, family_id FROM users WHERE role = 'superadmin' LIMIT 1").get();
    if (adminRow) {
      const tok = authMod.signPayload({ role: 'superadmin', userId: adminRow.id, familyId: adminRow.family_id });
      const u = new URL(BASE_URL);
      await context.addCookies([{ name: authMod.COOKIE_NAME, value: encodeURIComponent(tok), domain: u.hostname, path: '/' }]);
    }

    const page = await context.newPage();
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.BrightSpeakGames && window.BrightSpeakGames.render), null, { timeout: 15000 });

    // Mount the REAL live classroom shell (exact DOM kids see on iPad!)
    await page.evaluate(() => {
      document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
      const cls = document.getElementById('view-classroom');
      cls.classList.remove('hidden');
      // Hide student toolbar exactly like live kid mode does
      const tb = document.querySelector('.board-toolbar');
      if (tb) tb.classList.add('hidden');
      const nextBtn = document.getElementById('btn-next-step');
      if (nextBtn) nextBtn.classList.add('hidden');
      // Realistic long classroom header text (same as user's iPad screenshot!)
      document.getElementById('cls-title').textContent = '🚀 Starlight Space Lab · 🔢 คณิตศาสตร์ M0';
      document.getElementById('cls-step-pill').textContent = 'ด่าน 2/4';
      document.getElementById('cls-stars').textContent = '7';
      document.getElementById('cls-timer').textContent = '13:36';
      document.getElementById('cls-latency-hud').textContent = '⚡ 1.55s · ฿2.00 (35.1k tok)';
      const tabs = document.getElementById('board-step-tabs');
      tabs.innerHTML = '<button class="step-tab-btn">✓</button><button class="step-tab-btn active">🐊</button><button class="step-tab-btn">3</button><button class="step-tab-btn">4</button>';
    });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);

      const shellMetrics = await page.evaluate(() => {
        const bar = document.querySelector('.cls-bar');
        const canvas = document.getElementById('game-canvas');
        const br = bar.getBoundingClientRect();
        const cr = canvas.getBoundingClientRect();
        return {
          barHeight: Math.round(br.height),
          canvasW: Math.round(cr.width),
          canvasH: Math.round(cr.height)
        };
      });
      console.log(`\n=== Viewport ${vp.name} | cls-bar: ${shellMetrics.barHeight}px | canvas: ${shellMetrics.canvasW}x${shellMetrics.canvasH}px ===`);

      for (const game of catalog.games) {
        const level = game.subject === 'math' ? (MATH_AUDIT_LEVELS[game.id] ?? 1) : 1;
        const lang = game.subject === 'math' ? 'bilingual' : 'th';
        const preview = buildPreviewPayload(game.id, { level, lang, conn });
        if (!preview) continue;

        const phases = game.hasTwoPhases ? ['learn', 'quiz'] : ['default'];
        for (const phase of phases) {
          totalChecks += 1;
          const res = await page.evaluate(({ gameDef, payload, phase }) => {
            const canvas = document.getElementById('game-canvas');
            window.BrightSpeakGames.stopAll();
            window.BrightSpeakGames.render(canvas, gameDef, {
              payload,
              stepKey: `audit-${gameDef.id}-${phase}-${Date.now()}`,
              forceReset: true,
              hideStudentBoardControls: true,
              victoryDisplaySec: 0,
              isTeacherSpeakingFn: () => true
            });
            if (phase === 'quiz') window.BrightSpeakGames.shuffleToQuiz();

            const cr = canvas.getBoundingClientRect();
            const stage = canvas.firstElementChild;
            const sr = stage ? stage.getBoundingClientRect() : cr;

            // Check every interactive element & content block inside the stage
            const issues = [];
            const selectors = 'button, .choice-card, .math-choice, .gs-capsule-btn, .gs-mole-btn, .gs-flip-card, .gs-balloon-btn, .gs-crate-btn, .bingo-cell, .gs-gift-box, .gs-dock, .gs-math-choices, .gs-math-qcard, .gs-math-visual-arena';
            const els = Array.from(canvas.querySelectorAll(selectors)).filter((el) => {
              const st = getComputedStyle(el);
              return st.display !== 'none' && st.visibility !== 'hidden' && el.offsetParent !== null;
            });

            let maxBottomOverflow = 0;
            let maxRightOverflow = 0;
            let worstEl = '';
            for (const el of els) {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              const botOver = r.bottom - cr.bottom;
              const rightOver = r.right - cr.right;
              if (botOver > maxBottomOverflow) {
                maxBottomOverflow = botOver;
                worstEl = `${el.tagName}.${String(el.className || '').split(' ').slice(0, 2).join('.')}`;
              }
              if (rightOver > maxRightOverflow) maxRightOverflow = rightOver;
              // Also check if text inside a button overflows the button itself
              if (el.matches('button.choice-card, button.math-choice')) {
                if (el.scrollHeight > el.clientHeight + 4) {
                  issues.push(`btn-inner-overflow(${el.scrollHeight}>${el.clientHeight}):${(el.textContent || '').trim().slice(0, 20)}`);
                }
              }
            }

            if (maxBottomOverflow > 2) issues.push(`bottom-clip(${Math.round(maxBottomOverflow)}px:${worstEl})`);
            if (maxRightOverflow > 2) issues.push(`right-clip(${Math.round(maxRightOverflow)}px)`);
            if (canvas.scrollHeight > canvas.clientHeight + 3) issues.push(`canvas-scrollH(${canvas.scrollHeight}>${canvas.clientHeight})`);
            if (stage && stage.scrollHeight > stage.clientHeight + 3) issues.push(`stage-scrollH(${stage.scrollHeight}>${stage.clientHeight})`);

            return {
              issues,
              canvasH: Math.round(cr.height),
              stageH: Math.round(sr.height),
              stageScrollH: stage ? stage.scrollHeight : 0,
              maxBottomOverflow: Math.round(maxBottomOverflow)
            };
          }, { gameDef: preview.gameDef, payload: preview.payload, phase });

          if (res.issues.length > 0) {
            failures.push({ vp: vp.name, game: `${game.id}[${phase}]`, ...res });
            console.log(`  ❌ ${game.id}[${phase}]: ${res.issues.join(', ')}`);
          }
        }
      }
    }
  } finally {
    await browser.close();
  }

  console.log(`\nSummary: ${totalChecks - failures.length}/${totalChecks} passed, ${failures.length} failed.`);
  if (failures.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
