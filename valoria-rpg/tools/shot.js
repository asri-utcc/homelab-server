// Usage: node tools/shot.js <url> <out.png> [WxH] [dpr] [waitMs] [actionsJson]
const { chromium } = require('/home/dev/.local/share/lab-browser/node_modules/playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, vp = '1400x900', dpr = '1', wait = '800', actions = '[]'] = process.argv.slice(2);
  const [w, h] = vp.split('x').map(Number);
  const exe = fs.readdirSync('/home/dev/.cache/ms-playwright').filter((d) => d.startsWith('chromium-')).sort().pop();
  const browser = await chromium.launch({ executablePath: `/home/dev/.cache/ms-playwright/${exe}/chrome-linux64/chrome` });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: Number(dpr), isMobile: w < 900 && h < 900 && Number(dpr) > 1, hasTouch: w < 900 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => errs.push(`[pageerror] ${e.message}\n${e.stack}`));
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  for (const a of JSON.parse(actions)) {
    if (a.eval) { const r = await page.evaluate(a.eval); if (r !== undefined) console.log('eval:', JSON.stringify(r).slice(0, 2000)); }
    if (a.click) await page.click(a.click, { timeout: 5000 }).catch((e) => errs.push('click fail ' + a.click + ' ' + e.message));
    if (a.key) await page.keyboard.press(a.key);
    if (a.down) await page.keyboard.down(a.down);
    if (a.up) await page.keyboard.up(a.up);
    if (a.wait) await page.waitForTimeout(a.wait);
    if (a.shot) await page.screenshot({ path: a.shot });
  }
  await page.waitForTimeout(Number(wait));
  await page.screenshot({ path: out, fullPage: false });
  console.log(JSON.stringify({ title: await page.title(), errors: errs.slice(0, 30) }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
