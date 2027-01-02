'use strict';

// Google Flow video generation (standard prompt box, Agent OFF) + shared helpers
// for prompt-box settings, reference uploads, credit readout and video download.
//
// Credit safety model (video costs real monthly credits):
//   1. Everything is configured first, then the live "การสร้างจะใช้ N เครดิต" readout
//      and the settings chip label are read back and verified against the request.
//   2. Real generation requires --max-credits; readout > max (or unreadable) aborts
//      with exit 4 BEFORE clicking generate. --dry-run stops right there on purpose.
//   3. A lock file prevents two concurrent generations; nothing ever auto-retries.
//   4. Download is a separate step (video-download) so a download failure never
//      forces a paid re-generation.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const sel = require('./flow-selectors');

const DEFAULT_VIDEO_DIR = '/home/dev/.gemini/outputs/google-flow/videos';
const DEFAULT_VIDEO_TIMEOUT_MS = 15 * 60 * 1000;
const LOCK_PATH = path.join(os.tmpdir(), 'google-flow-video.lock');
const LOCK_STALE_MS = 40 * 60 * 1000;
const EXIT_GUARD = 4;

const VS = {
  agentPanelClose: [
    'button[aria-label="ปิด"]:has-text("right_panel_close")',
    'button[aria-label="Close"]:has-text("right_panel_close")',
  ],
  agentToggle: [
    'button[aria-label="Agent จาก Flow"]',
    'button[aria-label*="Agent from Flow" i]',
    'button[aria-label*="Agent" i]:has-text("spark")',
  ],
  settingsTrigger: [
    'button[aria-label="ทริกเกอร์การตั้งค่า"]',
    'button[aria-label*="Settings trigger" i]',
    'button.settings-trigger-button',
  ],
  addToPrompt: [
    'button[aria-label="เพิ่มองค์ประกอบลงในช่องพรอมต์"]',
    'button[aria-label*="Add to prompt" i]',
    'button[aria-label*="add ingredient" i]',
  ],
  uploadMedia: [
    '.cdk-overlay-container button:has-text("อัปโหลดสื่อ")',
    '.cdk-overlay-container button:has-text("Upload media")',
    '.cdk-overlay-container button:has-text("Upload")',
  ],
  assetOption: '.cdk-overlay-container [role="option"]',
  generate: [
    'button[aria-label="เริ่มสร้าง"]',
    'button[aria-label="Generate" i]',
    'button[aria-label="Create" i]',
  ],
  durationSlider: [
    '.cdk-overlay-container input[type="range"][aria-label="ความยาว"]',
    '.cdk-overlay-container input[type="range"][aria-label*="Length" i]',
    '.cdk-overlay-container input[type="range"]',
  ],
  modelDropdown: [
    '.cdk-overlay-container button[aria-label="เลือกกลุ่มผลิตภัณฑ์โมเดล"]',
    '.cdk-overlay-container button[aria-label*="model" i]',
  ],
  startFrameChip: ['.empty-chip:has-text("เริ่ม")', '.empty-chip:has-text("Start")'],
  endFrameChip: ['.empty-chip:has-text("สิ้นสุด")', '.empty-chip:has-text("End")'],
  addClip: ['button[aria-label="เพิ่มคลิป"]', 'button[aria-label*="Add clip" i]'],
  extendMenuItem: [
    '.cdk-overlay-container button:has-text("ขยาย")',
    '.cdk-overlay-container [role="menuitem"]:has-text("ขยาย")',
    '.cdk-overlay-container button:has-text("Extend")',
    '.cdk-overlay-container [role="menuitem"]:has-text("Extend")',
  ],
  extendSlider: [
    '.cdk-overlay-container input[type="range"][aria-label="ขยายความยาว"]',
    '.cdk-overlay-container input[type="range"][aria-label*="Extend" i]',
    '.cdk-overlay-container input[type="range"]',
  ],
  doneEditing: [
    'button[aria-label="แก้ไขฉากเสร็จแล้ว"]',
    'button[aria-label*="Done editing" i]',
    'button:has-text("เสร็จสิ้น")',
    'button:has-text("Done")',
  ],
  accountButton: ['.header-user-button', '[aria-label="รายละเอียดบัญชี"]', '[aria-label*="Account details" i]'],
  accountClose: ['button[aria-label="ปิดแผงบัญชี"]', 'button[aria-label*="Close account" i]'],
};

const LABELS = {
  image: ['รูปภาพ', 'Image'],
  video: ['วิดีโอ', 'Video'],
  frames: ['เฟรม', 'Frames'],
  ingredients: ['องค์ประกอบ', 'Ingredients'],
};

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

function parseCreditCost(text) {
  const m = String(text || '').replace(/\s+/g, ' ').match(/([\d][\d,]*)\s*(?:เครดิต|credits?)/i);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

function parseCreditBalance(text) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const m = t.match(/(?:เครดิต Google Flow|Google Flow credits?)\s*:?\s*([\d][\d,]*)/i) ||
    t.match(/([\d][\d,]*)\s*(?:เครดิต|credits)/i);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

// "วิดีโอ · 720p · 15 วินาที crop_9_16 x1" -> { kind, resolution, seconds, aspect, count }
function parseSettingsChip(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const res = t.match(/(\d{3,4}p)/i);
  const secs = t.match(/(\d+)\s*(?:วินาที|s\b|sec)/i);
  const aspect = t.match(/crop_(\d+)_(\d+)/) || t.match(/\b(\d+):(\d+)\b/);
  const count = t.match(/x(\d)\b/);
  return {
    raw: t,
    kind: /วิดีโอ|video/i.test(t) ? 'video' : 'image',
    resolution: res ? res[1].toLowerCase() : null,
    seconds: secs ? Number(secs[1]) : null,
    aspect: aspect ? `${aspect[1]}:${aspect[2]}` : null,
    count: count ? Number(count[1]) : null,
  };
}

// Omni Flash 1.2 published rates (support.google.com/flow/answer/16526234), per output.
// Used only as a cross-check of the live readout — the live readout is authoritative.
function estimateOmniCredits({ seconds, resolution = '720p', count = 1 }) {
  const rate = resolution === '360p' ? 1 : 3;
  const base = Math.min(seconds, 10) * rate;
  const extra = Math.max(0, seconds - 10) * rate * 2;
  return (base + extra) * count;
}

// Omni Extend rate: 3 cr/s at 720p (1 cr/s at 360p), 3..10s per extend step.
function estimateExtendCredits({ seconds, resolution = '720p' }) {
  const rate = resolution === '360p' ? 1 : 3;
  return seconds * rate;
}

// Parse player duration text like "00:15:00" (MM:SS:FF) or "00:15" -> seconds.
function parsePlayerDurationSec(text) {
  const matches = String(text || '').match(/\b(\d{2}):(\d{2})(?::(\d{2}))?\b/g);
  if (!matches || !matches.length) return null;
  let best = 0;
  for (const m of matches) {
    const parts = m.split(':').map(Number);
    const sec = parts[0] * 60 + parts[1];
    if (sec > best) best = sec;
  }
  return best || null;
}

function verifyVideoSettings(chip, want) {
  const problems = [];
  if (chip.kind !== 'video') problems.push(`mode is "${chip.kind}" not video`);
  if (want.resolution && chip.resolution !== want.resolution) problems.push(`resolution ${chip.resolution} != ${want.resolution}`);
  if (want.duration && chip.seconds !== want.duration) problems.push(`duration ${chip.seconds}s != ${want.duration}s`);
  if (want.aspect && chip.aspect !== want.aspect) problems.push(`aspect ${chip.aspect} != ${want.aspect}`);
  if (want.count && chip.count !== want.count) problems.push(`outputs x${chip.count} != x${want.count}`);
  return problems;
}

function isMp4Buffer(buf) {
  return Buffer.isBuffer(buf) && buf.length > 1024 && buf.slice(4, 8).toString('ascii') === 'ftyp';
}

function buildVideoOutputPath(outArg, prompt, index = 0, total = 1, ts = sel.formatTimestamp()) {
  const suffix = total > 1 ? `-${index + 1}` : '';
  if (outArg) {
    const resolved = path.resolve(outArg);
    if (/\.mp4$/i.test(resolved)) {
      const p = total > 1 ? resolved.replace(/\.mp4$/i, `${suffix}.mp4`) : resolved;
      return sel.validateSafeOutputPath(p);
    }
    return sel.validateSafeOutputPath(path.join(resolved, `flow-video-${ts}-${sel.slugifyPrompt(prompt)}${suffix}.mp4`));
  }
  return sel.validateSafeOutputPath(path.join(DEFAULT_VIDEO_DIR, `flow-video-${ts}-${sel.slugifyPrompt(prompt)}${suffix}.mp4`));
}

function acquireLock(lockPath = LOCK_PATH) {
  try {
    const st = fs.statSync(lockPath);
    if (Date.now() - st.mtimeMs > LOCK_STALE_MS) fs.unlinkSync(lockPath);
  } catch (_) { /* no lock */ }
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    fs.closeSync(fd);
    return () => { try { fs.unlinkSync(lockPath); } catch (_) {} };
  } catch (_) {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

async function firstVisible(scope, selectors, timeoutEach = 1500) {
  for (const s of selectors) {
    const loc = scope.locator(s).first();
    if (await loc.isVisible({ timeout: timeoutEach }).catch(() => false)) return loc;
  }
  return null;
}

async function overlayButtonByLabel(page, labels) {
  for (const label of labels) {
    const loc = page.locator(`.cdk-overlay-container button:has-text("${label}")`).first();
    if (await loc.isVisible({ timeout: 800 }).catch(() => false)) return loc;
  }
  return null;
}

async function overlayText(page) {
  return page.evaluate(() => {
    const o = document.querySelector('.cdk-overlay-container');
    return o ? o.innerText.replace(/\s+/g, ' ').trim() : '';
  }).then((t) => (typeof t === 'string' ? t : '')).catch(() => '');
}

async function closeOverlays(page) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(400);
}

// The right-side Agent chat panel hides the standard prompt box; the Agent toggle
// must be OFF ("spark_off") so the prompt goes straight to the model, not to chat.
async function ensureStandardPromptBox(page) {
  const closeBtn = await firstVisible(page, VS.agentPanelClose, 1500);
  if (closeBtn) {
    await closeBtn.click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(1200);
  }
  const toggle = await firstVisible(page, VS.agentToggle, 3000);
  if (!toggle) throw new Error('Agent toggle not found — Flow UI changed (run: google-flow inspect)');
  const txt = ((await toggle.innerText().catch(() => '')) || '').trim();
  if (txt === 'spark') {
    await toggle.click({ timeout: 4000 });
    await page.waitForTimeout(1000);
  }
  const after = ((await toggle.innerText().catch(() => '')) || '').trim();
  if (after !== 'spark_off') throw new Error(`Could not switch Flow Agent off (toggle shows "${after}")`);
}

async function openSettings(page) {
  const trig = await firstVisible(page, VS.settingsTrigger, 2500);
  if (!trig) throw new Error('Prompt settings trigger not found — Flow UI changed (run: google-flow inspect)');
  if (!(await overlayText(page)).match(/เครดิต|credit/i)) {
    await trig.click({ timeout: 5000 });
    await page.waitForTimeout(800);
  }
  return trig;
}

async function clickOverlayLabel(page, key, required = true) {
  const btn = await overlayButtonByLabel(page, LABELS[key] || [key]);
  if (!btn) {
    if (required) throw new Error(`Setting "${key}" not found in prompt settings panel`);
    return false;
  }
  await btn.click({ timeout: 4000 });
  await page.waitForTimeout(450);
  return true;
}

async function readSettingsChip(page) {
  const trig = await firstVisible(page, VS.settingsTrigger, 2000);
  return parseSettingsChip(trig ? await trig.innerText().catch(() => '') : '');
}

async function readCreditCost(page) {
  const txt = await page.evaluate(() => {
    const el = document.querySelector('flow-credit-cost-label, .credit-cost-label, .settings-credit-cost');
    return el ? el.innerText : '';
  }).catch(() => '');
  return parseCreditCost(typeof txt === 'string' ? txt : '');
}

async function setDuration(page, seconds) {
  const slider = await firstVisible(page, VS.durationSlider, 1500);
  if (!slider) throw new Error('Duration slider not found in video settings');
  const readSecs = async () => {
    const m = (await overlayText(page)).match(/(?:ความยาว|Length)\s*(\d+)\s*(?:วินาที|s)/i);
    return m ? Number(m[1]) : null;
  };
  await slider.focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(250);
  for (let i = 0; i < 30; i++) {
    const cur = await readSecs();
    if (cur === seconds) return cur;
    if (cur !== null && cur > seconds) break;
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
  }
  const final = await readSecs();
  if (final !== seconds) throw new Error(`Could not set duration to ${seconds}s (slider shows ${final}s; model may not support it)`);
  return final;
}

async function selectModel(page, model) {
  if (!model) return;
  const dd = await firstVisible(page, VS.modelDropdown, 1500);
  if (!dd) throw new Error('Model dropdown not found');
  const current = (await dd.innerText().catch(() => '')).toLowerCase();
  if (current.includes(model.toLowerCase())) return;
  await dd.click({ timeout: 4000 });
  await page.waitForTimeout(600);
  const opt = page.locator(`.cdk-overlay-container [role="option"]:has-text("${model}"), .cdk-overlay-container [role="menuitem"]:has-text("${model}"), .cdk-overlay-container [role="menuitemradio"]:has-text("${model}")`).first();
  if (!(await opt.isVisible({ timeout: 2000 }).catch(() => false))) {
    await closeOverlays(page);
    throw new Error(`Model "${model}" not offered in Flow`);
  }
  await opt.click({ timeout: 4000 });
  await page.waitForTimeout(600);
  const dd2 = await firstVisible(page, VS.modelDropdown, 1500);
  if (!dd2) await openSettings(page);
}

// Image mode shows aspect as a dropdown ("สัดส่วนภาพ: 9:16") whose menu items read
// "16:9 จอกว้าง"; video mode uses plain toggle buttons instead.
async function selectImageAspect(page, aspect) {
  const dd = await firstVisible(page, ['.cdk-overlay-container button[aria-label^="สัดส่วนภาพ"]', '.cdk-overlay-container button[aria-label^="Aspect" i]'], 1500);
  if (!dd) return clickOverlayLabel(page, aspect, false);
  const label = (await dd.getAttribute('aria-label').catch(() => '')) || '';
  if (label.trim().endsWith(` ${aspect}`)) return true;
  await dd.click({ timeout: 4000 });
  await page.waitForTimeout(600);
  const item = page.locator('.cdk-overlay-container [role="menuitemradio"], .cdk-overlay-container [role="menuitem"], .cdk-overlay-container [role="option"]')
    .filter({ hasText: new RegExp(`^\\s*${aspect.replace(':', '\\:')}(\\s|$)`) }).first();
  if (!(await item.isVisible({ timeout: 1500 }).catch(() => false))) {
    await closeOverlays(page);
    throw new Error(`Image aspect "${aspect}" not offered in Flow`);
  }
  await item.click({ timeout: 4000 });
  await page.waitForTimeout(600);
  return true;
}

// Configure image mode (used by image generate so a leftover video mode can never
// silently spend credits). Returns the live cost readout.
async function ensureImageMode(page, aspect) {
  await ensureStandardPromptBox(page);
  await openSettings(page);
  await clickOverlayLabel(page, 'image');
  if (aspect) await selectImageAspect(page, String(aspect).trim());
  const cost = await readCreditCost(page);
  await closeOverlays(page);
  const chip = await readSettingsChip(page);
  return { cost, chip };
}

async function configureVideo(page, want) {
  await ensureStandardPromptBox(page);
  await openSettings(page);
  await clickOverlayLabel(page, 'video');
  await clickOverlayLabel(page, want.mode === 'frames' ? 'frames' : 'ingredients');
  await clickOverlayLabel(page, want.aspect);
  await selectModel(page, want.model);
  await clickOverlayLabel(page, want.resolution);
  await setDuration(page, want.duration);
  await clickOverlayLabel(page, `x${want.count}`);
  await page.waitForTimeout(500);
  const cost = await readCreditCost(page);
  const panel = await overlayText(page);
  await closeOverlays(page);
  const chip = await readSettingsChip(page);
  return { cost, chip, panel };
}

// Copy refs to unique names so the asset picker match is unambiguous.
function stageUploads(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-upload-'));
  const stamp = Date.now().toString(36);
  return files.map((f, i) => {
    const src = path.resolve(f);
    if (!fs.existsSync(src)) throw new Error(`Reference file not found: ${f}`);
    const ext = path.extname(src).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) throw new Error(`Reference must be png/jpg/webp: ${f}`);
    const name = `ref-${stamp}-${i + 1}-${path.basename(src, ext).replace(/[^\w-]+/g, '_').slice(0, 30)}${ext}`;
    const dest = path.join(dir, name);
    fs.copyFileSync(src, dest);
    return { src, dest, name };
  });
}

async function promptBoxImageCount(page) {
  return page.evaluate(() => {
    const tb = document.querySelector('div.ProseMirror[role="textbox"], [role="textbox"][contenteditable="true"]');
    let box = tb;
    for (let i = 0; i < 8 && box; i++) {
      if (box.querySelector('button[aria-label="เริ่มสร้าง"], button[aria-label="Generate"]')) break;
      box = box.parentElement;
    }
    return box ? box.querySelectorAll('img').length : 0;
  }).catch(() => 0);
}

// A fresh account's first upload shows a one-time "rights to use this image" notice
// (สิทธิ์ในการใช้รูปภาพนี้ → ฉันยอมรับ). Our refs are our own Flow/AI-generated images.
async function acceptUploadRightsNotice(page) {
  const dlg = page.locator('mat-dialog-container, [role="dialog"], [role="alertdialog"]')
    .filter({ hasText: /สิทธิ์ในการใช้รูปภาพนี้|rights to use this image/i }).last();
  if (!(await dlg.isVisible().catch(() => false))) return false;
  const btn = dlg.getByRole('button', { name: /^\s*(ฉันยอมรับ|I agree)\s*$/i }).first();
  if (!(await btn.isVisible().catch(() => false))) return false;
  await btn.click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(1000);
  return true;
}

// Upload one file via the asset picker opened by `opener`, then click it to attach.
async function uploadAndPick(page, staged, openerSelectors) {
  const opener = await firstVisible(page, openerSelectors, 2000);
  if (!opener) throw new Error('Reference/frame picker button not found');
  await opener.click({ timeout: 5000 });
  await page.waitForTimeout(1000);
  const upBtn = await firstVisible(page, VS.uploadMedia, 2500);
  if (!upBtn) throw new Error('"Upload media" button not found in asset picker');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    upBtn.click({ timeout: 5000 }),
  ]);
  await chooser.setFiles(staged.dest);

  const deadline = Date.now() + 120000;
  let option = null;
  while (Date.now() < deadline) {
    await page.waitForTimeout(1500);
    await acceptUploadRightsNotice(page);
    const opts = page.locator(VS.assetOption).filter({ hasText: staged.name });
    if (await opts.count()) {
      const txt = await opts.first().innerText().catch(() => '');
      if (!/กำลังอัปโหลด|Uploading/i.test(txt)) { option = opts.first(); break; }
    }
  }
  if (!option) {
    // Say what is on screen (e.g. a first-upload consent dialog on a fresh account).
    const shot = path.join(os.tmpdir(), `google-flow-upload-timeout-${Date.now()}.png`);
    await page.screenshot({ path: shot }).catch(() => {});
    const seen = (await overlayText(page)).replace(/\s+/g, ' ').slice(0, 300);
    throw new Error(`Upload of ${staged.name} did not finish within 120s (overlay: "${seen}", screenshot: ${shot})`);
  }
  await option.click({ timeout: 5000 });
  await page.waitForTimeout(1200);
  if (/อัปโหลดสื่อ|Upload media/.test(await overlayText(page))) {
    const addBtn = await overlayButtonByLabel(page, ['เพิ่มไปยังพรอมต์', 'Add to prompt']);
    if (addBtn) { await addBtn.click({ timeout: 4000 }); await page.waitForTimeout(800); }
  }
  await closeOverlays(page);
}

async function attachReferences(page, files) {
  if (!files || !files.length) return 0;
  const staged = stageUploads(files);
  const before = await promptBoxImageCount(page);
  for (const s of staged) await uploadAndPick(page, s, VS.addToPrompt);
  const after = await promptBoxImageCount(page);
  if (after - before < staged.length) {
    throw new Error(`Only ${after - before}/${staged.length} reference image(s) attached to the prompt`);
  }
  return staged.length;
}

async function attachFrames(page, firstFrame, lastFrame) {
  let n = 0;
  if (firstFrame) { await uploadAndPick(page, stageUploads([firstFrame])[0], VS.startFrameChip); n++; }
  if (lastFrame) { await uploadAndPick(page, stageUploads([lastFrame])[0], VS.endFrameChip); n++; }
  return n;
}

async function typePrompt(page, prompt) {
  const box = await firstVisible(page, sel.SELECTORS.promptTextbox, 3000);
  if (!box) throw new Error('Prompt textbox not found');
  await box.click({ timeout: 5000 });
  await page.keyboard.press('Control+A').catch(() => {});
  await page.keyboard.press('Backspace').catch(() => {});
  await page.keyboard.insertText(String(prompt));
  await page.waitForTimeout(500);
  const typed = await box.innerText().catch(() => '');
  if (typed.replace(/\s+/g, ' ').trim().length < Math.min(40, String(prompt).trim().length) * 0.8) {
    throw new Error('Prompt text did not land in the textbox');
  }
}

async function readAccountCredits(page) {
  const btn = await firstVisible(page, VS.accountButton, 2000);
  if (!btn) return null;
  await btn.click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const txt = await overlayText(page);
  const bal = parseCreditBalance(txt);
  const reset = (txt.match(/รีเซ็ตในวันที่\s*([^อ]+?)(?=\s*อัปเกรด|$)/) || txt.match(/Resets? (?:on )?([^·]+?)(?=Upgrade|$)/i) || [])[1] || null;
  const plan = (txt.match(/\b(PRO|ULTRA|PLUS)\b/) || [])[1] || null;
  const closeBtn = await firstVisible(page, VS.accountClose, 1000);
  if (closeBtn) await closeBtn.click({ timeout: 3000 }).catch(() => {});
  else await closeOverlays(page);
  await page.waitForTimeout(500);
  return { balance: bal, plan, resetsAt: reset ? reset.trim() : null };
}

// Video tiles (Dec 2026 DOM): <flow-video-tile> shows only <img class="thumbnail">;
// the <video src="https://flow.google.com/asb/..."> element is created on hover.
// Tiles are keyed by thumbnail src; a tile still generating shows a "NN%" badge.
const EVAL_COLLECT_VIDEOS = `() => {
  const tiles = Array.from(document.querySelectorAll('flow-video-tile'));
  const errText = (document.body.innerText || '').match(/(ไม่สามารถสร้าง[^\\n]{0,80}|การสร้างไม่สำเร็จ[^\\n]{0,80}|ล้มเหลว[^\\n]{0,60}|Something went wrong[^\\n]{0,60}|violat[^\\n]{0,80})/i);
  return {
    tiles: tiles.map((t, i) => {
      const img = t.querySelector('img.thumbnail, img');
      const v = t.querySelector('video');
      const pct = (t.innerText || '').match(/\\b(\\d{1,3})%/);
      const label = t.closest('flow-grid-tile-container');
      return {
        i,
        key: img ? (img.currentSrc || img.src || '') : '',
        src: v ? (v.currentSrc || v.src || '') : '',
        pct: pct ? Number(pct[1]) : null,
        ready: Boolean(img && img.complete && img.naturalWidth > 0) && !pct,
        title: label ? ((label.querySelector('button[aria-label]:not([aria-label=""])') || {}).ariaLabel || '') : '',
      };
    }),
    errText: errText ? errText[0] : null,
  };
}`;

async function collectVideos(page) {
  return page.evaluate(eval(EVAL_COLLECT_VIDEOS)).catch(() => ({ tiles: [], errText: null }));
}

// Hover a tile so Flow mounts its <video>, then read the src.
async function resolveTileVideoSrc(page, index) {
  const tile = page.locator('flow-video-tile').nth(index);
  await tile.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  for (let attempt = 0; attempt < 3; attempt++) {
    await tile.hover({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(2000 + attempt * 1000);
    const src = await tile.evaluate((t) => {
      const v = t.querySelector('video');
      return v ? (v.currentSrc || v.src || '') : '';
    }).catch(() => '');
    if (src) return src;
  }
  return '';
}

async function fetchVideoBuffer(page, context, src, networkCaptures) {
  if (/^https?:/i.test(src) && context && context.request) {
    try {
      const res = await context.request.get(src, { timeout: 120000 });
      if (res.ok()) {
        const buf = Buffer.from(await res.body());
        if (isMp4Buffer(buf)) return { buf, method: 'context_request' };
      }
    } catch (_) { /* next tier */ }
  }
  const base = src.split('?')[0];
  for (const [url, buf] of networkCaptures || []) {
    if (url.split('?')[0] === base && isMp4Buffer(buf)) return { buf, method: 'network_capture' };
  }
  try {
    const b64 = await page.evaluate(async (u) => {
      const r = await fetch(u, { credentials: 'include' });
      if (!r.ok) return null;
      const ab = await r.arrayBuffer();
      let s = ''; const bytes = new Uint8Array(ab);
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, src);
    if (b64) {
      const buf = Buffer.from(b64, 'base64');
      if (isMp4Buffer(buf)) return { buf, method: 'page_fetch' };
    }
  } catch (_) { /* fall through */ }
  return null;
}

function probeVideo(file) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,codec_name',
      '-of', 'json', file], { encoding: 'utf8', timeout: 20000 });
    const j = JSON.parse(out);
    const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
    const a = (j.streams || []).find((s) => s.codec_type === 'audio');
    return {
      durationSec: j.format ? Number(Number(j.format.duration).toFixed(2)) : null,
      width: v.width || null, height: v.height || null, videoCodec: v.codec_name || null,
      hasAudio: Boolean(a), audioCodec: a ? a.codec_name : null,
    };
  } catch (_) {
    return null;
  }
}

function attachNetworkCapture(page, captures, isArmed) {
  page.on('response', async (res) => {
    try {
      if (!isArmed()) return;
      const ct = String((res.headers() || {})['content-type'] || '');
      if (!/video\/mp4|video\/|octet-stream/i.test(ct)) return;
      if (res.status() !== 200) return;
      const buf = await res.body().catch(() => null);
      if (buf && isMp4Buffer(buf)) {
        if (captures.size > 12) captures.delete(captures.keys().next().value);
        captures.set(res.url(), buf);
      }
    } catch (_) { /* ignore */ }
  });
}

async function saveVideos(page, context, list, opts, prompt, captures) {
  const ts = sel.formatTimestamp();
  const saved = [];
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    const src = v.src || await resolveTileVideoSrc(page, v.i);
    if (!src) { saved.push({ ok: false, tile: v.i, error: 'video src not found on hover' }); continue; }
    const got = await fetchVideoBuffer(page, context, src, captures);
    if (!got) { saved.push({ ok: false, src: src.slice(0, 160), error: 'download failed' }); continue; }
    const outPath = buildVideoOutputPath(opts.out, prompt, i, list.length, ts);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, got.buf);
    saved.push({
      ok: true, path: outPath, bytes: got.buf.length, method: got.method,
      probe: probeVideo(outPath), ...sel.buildDashboardUrls(outPath),
    });
  }
  return saved;
}

async function gotoFlow(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const text = await page.evaluate(() => (document.body.innerText || '').slice(0, 4000)).catch(() => '');
  const gate = sel.detectAuthOrGate(page.url(), text, { hasWorkspaceControls: true });
  return gate;
}

async function openProject(page, projectUrl, { reuseExisting = false } = {}) {
  if (projectUrl) {
    if (!sel.isFlowProjectUrl(projectUrl)) throw new Error(`Not a Flow project URL: ${projectUrl}`);
    return gotoFlow(page, projectUrl);
  }
  const gate = await gotoFlow(page, sel.FLOW_PRIMARY_URL);
  if (gate.blocked) return gate;

  // Dec 2026+ Flow homepage defaults to the "Quick Flow" (โฟลว์ด่วน) tab and puts
  // existing projects + "New project" (projects-grid-new-project-button) under the
  // "Projects" (โปรเจ็กต์) tab pill.
  const ensureProjectsTab = async () => {
    const tab = await firstVisible(page, sel.SELECTORS.projectsTabButton, 2500);
    if (tab) {
      await tab.click({ timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(1800);
      return true;
    }
    return false;
  };

  if (reuseExisting) {
    let href = await page.evaluate(() => {
      const a = document.querySelector('a[href*="/project/"]');
      return a ? a.href : null;
    }).catch(() => null);
    if (!href) {
      await ensureProjectsTab();
      href = await page.evaluate(() => {
        const a = document.querySelector('a[href*="/project/"]');
        return a ? a.href : null;
      }).catch(() => null);
    }
    if (href) return gotoFlow(page, href);
  }

  let btn = await firstVisible(page, sel.SELECTORS.newProjectButton, 1500);
  if (!btn) {
    await ensureProjectsTab();
    btn = await firstVisible(page, sel.SELECTORS.newProjectButton, 4000);
  }
  if (!btn) throw new Error('New project button not found — Flow UI changed (run: google-flow inspect)');
  await btn.click({ timeout: 8000 });
  await page.waitForURL(/\/project\//i, { timeout: 20000 });
  await page.waitForTimeout(2500);
  return gate;
}

function writeSidecar(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  } catch (_) { /* audit log is best-effort */ }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function normalizeVideoOpts(opts) {
  const want = {
    mode: opts.firstFrame || opts.lastFrame ? 'frames' : 'ingredients',
    aspect: opts.aspect || '9:16',
    resolution: (opts.resolution || '720p').toLowerCase(),
    duration: Number(opts.duration) || 8,
    count: Number(opts.count) || 1,
    model: opts.model || 'Omni 1.2 Flash',
  };
  if (!['16:9', '9:16'].includes(want.aspect)) throw new Error('Video --aspect must be 16:9 or 9:16');
  if (!['360p', '720p'].includes(want.resolution)) throw new Error('--resolution must be 360p or 720p');
  if (!Number.isInteger(want.duration) || want.duration < 3 || want.duration > 15) throw new Error('--duration must be 3..15 seconds');
  if (want.count < 1 || want.count > 4) throw new Error('--count must be 1..4 for video');
  if (want.mode === 'frames' && opts.refs && opts.refs.length) throw new Error('Use either --ref (ingredients) or --first-frame/--last-frame, not both');
  return want;
}

async function generateVideo(prompt, opts = {}, deps = {}) {
  const mods = deps.mods;
  const want = normalizeVideoOpts(opts);
  const dryRun = Boolean(opts.dryRun);
  const maxCredits = opts.maxCredits === undefined ? null : Number(opts.maxCredits);
  if (!dryRun && (maxCredits === null || !Number.isFinite(maxCredits))) {
    return { ok: false, exitCode: EXIT_GUARD, error: 'Real video generation requires --max-credits <n> (run with --dry-run first to see the cost)' };
  }
  const estimate = estimateOmniCredits({ seconds: want.duration, resolution: want.resolution, count: want.count });

  const release = dryRun ? () => {} : acquireLock();
  if (!release) return { ok: false, exitCode: EXIT_GUARD, error: `Another google-flow video generation is running (lock ${LOCK_PATH})` };

  const started = Date.now();
  const sess = await mods.browserCore.openBrowserSession({ authProfile: sel.authProfile(), viewport: '1440x900' });
  const captures = new Map();
  let armed = false;
  const result = { ok: false, mode: 'standalone', prompt, settings: want, estimateCredits: estimate, dryRun };
  const sidecarBase = path.join(opts.out && !/\.mp4$/i.test(opts.out) ? path.resolve(opts.out) : DEFAULT_VIDEO_DIR,
    `flow-video-${sel.formatTimestamp()}-${sel.slugifyPrompt(prompt)}`);
  try {
    const page = sess.page;
    attachNetworkCapture(page, captures, () => armed);

    const gate = await openProject(page, opts.projectUrl);
    if (gate.blocked) return { ...result, exitCode: 2, needsLogin: gate.needsLogin, blocked: true, gateKind: gate.kind, message: gate.message };
    result.projectUrl = page.url();

    const dismiss = await firstVisible(page, sel.SELECTORS.onboardingDismissButtons, 800);
    if (dismiss) await dismiss.click({ timeout: 3000 }).catch(() => {});

    result.creditsBefore = await readAccountCredits(page);

    const cfg = await configureVideo(page, want);
    result.settingsChip = cfg.chip.raw;
    result.liveCost = cfg.cost;

    if (want.mode === 'frames') result.framesAttached = await attachFrames(page, opts.firstFrame, opts.lastFrame);
    else result.refsAttached = await attachReferences(page, opts.refs || []);

    await typePrompt(page, prompt);

    // Final verification right before the (only) paid click.
    const chip = await readSettingsChip(page);
    await openSettings(page);
    const cost = await readCreditCost(page);
    await closeOverlays(page);
    result.liveCost = cost;
    result.settingsChip = chip.raw;
    const problems = verifyVideoSettings(chip, want);
    if (cost === null) problems.push('could not read live credit cost');
    if (cost !== null && cost !== estimate) result.costNote = `live cost ${cost} differs from published-rate estimate ${estimate}`;

    const shotPath = `${sidecarBase}-preflight.png`;
    fs.mkdirSync(path.dirname(shotPath), { recursive: true });
    await page.screenshot({ path: shotPath }).catch(() => {});
    result.preflightScreenshot = shotPath;

    if (problems.length) {
      return { ...result, exitCode: EXIT_GUARD, error: `Pre-flight verification failed: ${problems.join('; ')}` };
    }
    if (dryRun) {
      return { ...result, ok: true, exitCode: 0, message: `DRY RUN — nothing generated. Would spend ${cost} credits.` };
    }
    if (cost > maxCredits) {
      return { ...result, exitCode: EXIT_GUARD, error: `Live cost ${cost} credits exceeds --max-credits ${maxCredits}; not generating` };
    }

    const before = await collectVideos(page);
    const knownKeys = new Set(before.tiles.map((t) => t.key).filter(Boolean));
    const genBtn = await firstVisible(page, VS.generate, 3000);
    if (!genBtn || await genBtn.isDisabled().catch(() => false)) throw new Error('Generate button missing or disabled');

    armed = true;
    result.generateClickedAt = new Date().toISOString();
    await genBtn.click({ timeout: 8000 });
    writeSidecar(`${sidecarBase}.json`, { ...result, status: 'submitted' });

    const timeoutMs = Number(opts.timeoutMs) || DEFAULT_VIDEO_TIMEOUT_MS;
    const deadline = Date.now() + timeoutMs;
    let fresh = [];
    let lastShot = 0;
    let lastPct = null;
    let sawPending = false;
    let firstPoll = true;
    while (Date.now() < deadline) {
      await page.waitForTimeout(5000);
      const snap = await collectVideos(page);
      // A new clip can't be finished 5 s after the click: anything "ready" but unseen on the first poll is an
      // older tile whose thumbnail loaded late (it used to be downloaded as the new clip, one clip behind).
      if (firstPoll) {
        for (const t of snap.tiles) if (t.ready && t.key) knownKeys.add(t.key);
        firstPoll = false;
        continue;
      }
      // Finished tiles with an unseen thumbnail are ours; unfinished ones show "NN%".
      const pending = snap.tiles.filter((t) => !t.ready && !knownKeys.has(t.key));
      if (pending.length) { sawPending = true; lastPct = pending[0].pct; }
      fresh = snap.tiles.filter((t) => t.ready && t.key && !knownKeys.has(t.key));
      if (fresh.length >= want.count && (sawPending || !pending.length)) break;
      if (snap.errText && !pending.length && sawPending) { result.flowError = snap.errText; break; }
      if (Date.now() - lastShot > 60000) {
        await page.screenshot({ path: `${sidecarBase}-progress.png` }).catch(() => {});
        lastShot = Date.now();
      }
      if (sel.detectAuthOrGate(page.url(), '', {}).blocked) break;
    }
    await page.screenshot({ path: `${sidecarBase}-final.png` }).catch(() => {});
    result.finalScreenshot = `${sidecarBase}-final.png`;
    result.creditsAfter = await readAccountCredits(page);
    if (result.creditsBefore && result.creditsAfter && result.creditsBefore.balance !== null && result.creditsAfter.balance !== null) {
      result.creditsSpent = result.creditsBefore.balance - result.creditsAfter.balance;
    }

    if (!fresh.length) {
      result.error = result.flowError
        ? `Flow reported: ${result.flowError}`
        : `No new video appeared within ${Math.round(timeoutMs / 1000)}s (last progress ${lastPct ?? '?'}%). It may still finish — run: google-flow video-download --project-url ${result.projectUrl}`;
      writeSidecar(`${sidecarBase}.json`, { ...result, status: 'no-output' });
      return { ...result, exitCode: 1 };
    }

    result.videos = await saveVideos(page, sess.context, fresh.slice(0, want.count), opts, prompt, captures);
    result.ok = result.videos.some((v) => v.ok);
    result.elapsedMs = Date.now() - started;
    if (!result.ok) result.error = `Generated but download failed — retry (no credits) with: google-flow video-download --project-url ${result.projectUrl}`;
    writeSidecar(`${sidecarBase}.json`, { ...result, status: result.ok ? 'done' : 'download-failed' });
    return { ...result, exitCode: result.ok ? 0 : 1 };
  } finally {
    try {
      const init = sess.initialAuthState || {};
      const st = await sess.context.storageState();
      mods.authStore.sync(sess.authProfile, {
        cookies: st.cookies || [], origins: st.origins || [],
        knownKeys: init.syncedKeys || [], knownFingerprints: init.syncedFingerprints || {},
        lastVersion: typeof init.version === 'number' ? init.version : null,
      });
    } catch (_) { /* non-fatal */ }
    await sess.close();
    release();
  }
}

// Download existing videos from a project — never generates, never spends credits.
async function downloadVideos(opts = {}, deps = {}) {
  const mods = deps.mods;
  if (!opts.projectUrl) return { ok: false, exitCode: 1, error: 'video-download requires --project-url' };
  const sess = await mods.browserCore.openBrowserSession({ authProfile: sel.authProfile(), viewport: '1440x900' });
  const captures = new Map();
  try {
    const page = sess.page;
    attachNetworkCapture(page, captures, () => true);
    const gate = await openProject(page, opts.projectUrl);
    if (gate.blocked) return { ok: false, exitCode: 2, needsLogin: gate.needsLogin, gateKind: gate.kind };
    await page.waitForTimeout(3000);
    const snap = await collectVideos(page);
    const all = snap.tiles.filter((t) => t.ready);
    if (!all.length) return { ok: false, exitCode: 1, projectUrl: page.url(), error: 'No finished videos found in project', flowError: snap.errText };
    const index = Number(opts.index) || 0;
    const n = opts.all ? all.length : Math.max(1, Number(opts.count) || 1);
    const pick = all.slice(index, index + n);
    const videos = await saveVideos(page, sess.context, pick, opts, opts.name || 'download', captures);
    return { ok: videos.some((v) => v.ok), exitCode: videos.some((v) => v.ok) ? 0 : 1, projectUrl: page.url(), found: all.length, videos };
  } finally {
    await sess.close();
  }
}

async function checkCredits(opts = {}, deps = {}) {
  const mods = deps.mods;
  const sess = await mods.browserCore.openBrowserSession({ authProfile: sel.authProfile(), viewport: '1440x900' });
  try {
    const page = sess.page;
    const gate = await openProject(page, opts.projectUrl || null, { reuseExisting: true });
    if (gate.blocked) return { ok: false, exitCode: 2, needsLogin: gate.needsLogin, gateKind: gate.kind };
    const credits = await readAccountCredits(page);
    return { ok: Boolean(credits && credits.balance !== null), exitCode: 0, projectUrl: page.url(), ...credits };
  } finally {
    await sess.close();
  }
}

async function setExtendDuration(page, seconds) {
  const slider = await firstVisible(page, VS.extendSlider, 2000);
  if (!slider) throw new Error('Extend duration slider not found');
  const readSecs = async () => {
    const ov = await overlayText(page);
    const m = ov.match(/(\d+)\s*(?:วินาที|s\b|sec)/i);
    if (m) return Number(m[1]);
    const v = await slider.inputValue().catch(() => '');
    return v ? Number(v) : null;
  };
  await slider.focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(250);
  for (let i = 0; i < 15; i++) {
    const cur = await readSecs();
    if (cur === seconds) return cur;
    if (cur !== null && cur > seconds) break;
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
  }
  const final = await readSecs();
  if (final !== seconds) throw new Error(`Could not set extend duration to ${seconds}s (slider shows ${final}s)`);
  return final;
}

async function readPlayerDuration(page) {
  const txt = await page.evaluate(() => (document.body.innerText || '').slice(0, 4000)).catch(() => '');
  return parsePlayerDurationSec(txt);
}

// Extend an existing video clip inside a Flow project by 3..10 seconds (Omni Extend).
async function extendVideo(prompt, opts = {}, deps = {}) {
  const mods = deps.mods;
  if (!opts.projectUrl) return { ok: false, exitCode: 1, error: 'extend requires --project-url <url>' };
  const duration = Number(opts.duration) || 10;
  if (!Number.isInteger(duration) || duration < 3 || duration > 10) {
    throw new Error('Extend --duration must be 3..10 seconds');
  }
  const dryRun = Boolean(opts.dryRun);
  const maxCredits = opts.maxCredits === undefined ? null : Number(opts.maxCredits);
  if (!dryRun && (maxCredits === null || !Number.isFinite(maxCredits))) {
    return { ok: false, exitCode: EXIT_GUARD, error: 'Real video extend requires --max-credits <n> (run with --dry-run first to see the cost)' };
  }
  const resolution = (opts.resolution || '720p').toLowerCase();
  const estimate = estimateExtendCredits({ seconds: duration, resolution });
  const tileIndex = Math.max(0, Number(opts.index) || 0);

  const release = dryRun ? () => {} : acquireLock();
  if (!release) return { ok: false, exitCode: EXIT_GUARD, error: `Another google-flow video generation is running (lock ${LOCK_PATH})` };

  const started = Date.now();
  const sess = await mods.browserCore.openBrowserSession({ authProfile: sel.authProfile(), viewport: '1440x900' });
  const captures = new Map();
  let armed = false;
  const result = {
    ok: false, mode: 'extend', prompt, projectUrl: opts.projectUrl,
    settings: { duration, resolution, tileIndex }, estimateCredits: estimate, dryRun,
  };
  const sidecarBase = path.join(opts.out && !/\.mp4$/i.test(opts.out) ? path.resolve(opts.out) : DEFAULT_VIDEO_DIR,
    `flow-extend-${sel.formatTimestamp()}-${sel.slugifyPrompt(prompt)}`);
  try {
    const page = sess.page;
    attachNetworkCapture(page, captures, () => armed);

    const gate = await openProject(page, opts.projectUrl);
    if (gate.blocked) return { ...result, exitCode: 2, needsLogin: gate.needsLogin, blocked: true, gateKind: gate.kind, message: gate.message };
    result.projectUrl = page.url();

    const closeAgent = await firstVisible(page, VS.agentPanelClose, 1000);
    if (closeAgent) { await closeAgent.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(800); }

    result.creditsBefore = await readAccountCredits(page);

    // Open target video tile in timeline editor
    const tiles = page.locator('flow-video-tile');
    const tileCount = await tiles.count();
    if (tileIndex >= tileCount) {
      throw new Error(`Video tile index ${tileIndex} not found (project has ${tileCount} video tile(s))`);
    }
    await tiles.nth(tileIndex).click({ timeout: 8000 });
    await page.waitForTimeout(3000);

    const beforeDur = await readPlayerDuration(page);
    result.durationBeforeSec = beforeDur;

    // Click "+" at end of timeline -> "ขยาย" / "Extend"
    const addClip = await firstVisible(page, VS.addClip, 4000);
    if (!addClip) throw new Error('Timeline "+ Add clip" button not found in video editor');
    await addClip.click({ timeout: 5000 });
    await page.waitForTimeout(1200);

    const extItem = await firstVisible(page, VS.extendMenuItem, 3000);
    if (!extItem) throw new Error('"Extend" / "ขยาย" option not found in timeline menu');
    await extItem.click({ timeout: 5000 });
    await page.waitForTimeout(1200);

    // Configure extend duration & read live cost
    await openSettings(page);
    await setExtendDuration(page, duration);
    await page.waitForTimeout(400);
    const liveOverlay = await overlayText(page);
    const liveCost = parseCreditCost(liveOverlay);
    await closeOverlays(page);

    if (opts.refs && opts.refs.length) {
      result.refsAttached = await attachReferences(page, opts.refs);
    }
    await typePrompt(page, prompt);

    // Final verification right before clicking generate
    const chip = await readSettingsChip(page);
    await openSettings(page);
    const finalOverlay = await overlayText(page);
    const cost = parseCreditCost(finalOverlay) ?? liveCost;
    await closeOverlays(page);
    result.settingsChip = chip.raw;
    result.liveCost = cost;

    const problems = [];
    if (chip.seconds !== duration) problems.push(`extend duration chip shows ${chip.seconds}s != ${duration}s`);
    if (cost === null) problems.push('could not read live extend credit cost');

    const shotPath = `${sidecarBase}-preflight.png`;
    fs.mkdirSync(path.dirname(shotPath), { recursive: true });
    await page.screenshot({ path: shotPath }).catch(() => {});
    result.preflightScreenshot = shotPath;

    if (problems.length) {
      return { ...result, exitCode: EXIT_GUARD, error: `Pre-flight verification failed: ${problems.join('; ')}` };
    }
    if (dryRun) {
      return { ...result, ok: true, exitCode: 0, message: `DRY RUN — nothing extended. Would spend ${cost} credits (+${duration}s).` };
    }
    if (cost > maxCredits) {
      return { ...result, exitCode: EXIT_GUARD, error: `Live extend cost ${cost} credits exceeds --max-credits ${maxCredits}; not extending` };
    }

    const genBtn = await firstVisible(page, VS.generate, 3000);
    if (!genBtn || await genBtn.isDisabled().catch(() => false)) throw new Error('Generate button missing or disabled in extend mode');

    armed = true;
    result.generateClickedAt = new Date().toISOString();
    await genBtn.click({ timeout: 8000 });
    writeSidecar(`${sidecarBase}.json`, { ...result, status: 'submitted' });

    const targetDur = (beforeDur || 0) + duration;
    const timeoutMs = Number(opts.timeoutMs) || DEFAULT_VIDEO_TIMEOUT_MS;
    const deadline = Date.now() + timeoutMs;
    let lastShot = 0;
    let extended = false;
    let lastDur = beforeDur;
    while (Date.now() < deadline) {
      await page.waitForTimeout(5000);
      const snap = await page.evaluate(() => {
        const body = document.body.innerText || '';
        const pct = body.match(/\b(\d{1,3})%/);
        const err = body.match(/(ไม่สามารถสร้าง[^\n]{0,80}|การสร้างไม่สำเร็จ[^\n]{0,80}|ล้มเหลว[^\n]{0,60}|Something went wrong[^\n]{0,60}|violat[^\n]{0,80})/i);
        return { text: body.slice(0, 4000), pct: pct ? Number(pct[1]) : null, err: err ? err[0] : null };
      }).catch(() => ({ text: '', pct: null, err: null }));

      const curDur = parsePlayerDurationSec(snap.text);
      if (curDur) lastDur = curDur;
      if (curDur && curDur >= targetDur - 1 && !snap.pct) {
        // Wait briefly to confirm timeline settled
        await page.waitForTimeout(4000);
        extended = true;
        break;
      }
      if (snap.err && !snap.pct) {
        result.flowError = snap.err;
        break;
      }
      if (Date.now() - lastShot > 60000) {
        await page.screenshot({ path: `${sidecarBase}-progress.png` }).catch(() => {});
        lastShot = Date.now();
      }
      if (sel.detectAuthOrGate(page.url(), '', {}).blocked) break;
    }

    result.durationAfterSec = lastDur;
    await page.screenshot({ path: `${sidecarBase}-final.png` }).catch(() => {});
    result.finalScreenshot = `${sidecarBase}-final.png`;

    if (!extended) {
      result.error = result.flowError
        ? `Flow reported: ${result.flowError}`
        : `Extended clip did not reach ~${targetDur}s within ${Math.round(timeoutMs / 1000)}s (last duration ${lastDur ?? '?'}s). Check project: ${result.projectUrl}`;
      writeSidecar(`${sidecarBase}.json`, { ...result, status: 'no-output' });
      return { ...result, exitCode: 1 };
    }

    // Try grabbing video directly from editor or after clicking Done ("เสร็จสิ้น")
    const doneBtn = await firstVisible(page, VS.doneEditing, 3000);
    if (doneBtn) {
      await doneBtn.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(3500);
    }

    result.creditsAfter = await readAccountCredits(page);
    if (result.creditsBefore && result.creditsAfter && result.creditsBefore.balance !== null && result.creditsAfter.balance !== null) {
      result.creditsSpent = result.creditsBefore.balance - result.creditsAfter.balance;
    }

    const grid = await collectVideos(page);
    const readyTiles = grid.tiles.filter((t) => t.ready);
    if (readyTiles.length) {
      result.videos = await saveVideos(page, sess.context, [readyTiles[0]], opts, prompt, captures);
      result.ok = result.videos.some((v) => v.ok);
    }
    result.elapsedMs = Date.now() - started;
    if (!result.ok) {
      result.error = `Extended to ~${lastDur}s, but download failed — retry (0 credits) with: google-flow video-download --project-url ${result.projectUrl}`;
    }
    writeSidecar(`${sidecarBase}.json`, { ...result, status: result.ok ? 'done' : 'download-failed' });
    return { ...result, exitCode: result.ok ? 0 : 1 };
  } finally {
    try {
      const init = sess.initialAuthState || {};
      const st = await sess.context.storageState();
      mods.authStore.sync(sess.authProfile, {
        cookies: st.cookies || [], origins: st.origins || [],
        knownKeys: init.syncedKeys || [], knownFingerprints: init.syncedFingerprints || {},
        lastVersion: typeof init.version === 'number' ? init.version : null,
      });
    } catch (_) { /* non-fatal */ }
    await sess.close();
    release();
  }
}

module.exports = {
  DEFAULT_VIDEO_DIR,
  EXIT_GUARD,
  LOCK_PATH,
  parseCreditCost,
  parseCreditBalance,
  parseSettingsChip,
  parsePlayerDurationSec,
  estimateOmniCredits,
  estimateExtendCredits,
  verifyVideoSettings,
  isMp4Buffer,
  buildVideoOutputPath,
  acquireLock,
  normalizeVideoOpts,
  ensureImageMode,
  attachReferences,
  readCreditCost,
  generateVideo,
  extendVideo,
  downloadVideos,
  checkCredits,
};
