'use strict';

(function () {
  const state = {
    characters: [],
    products: [],
    projects: [],
    ports: [],
    storyGenres: [],
    storyPresets: [],
    voiceOptions: [],
    bgmOptions: [],
    credits: null,
    activeJob: null,
    pendingJob: null,
    charFilter: 'all',
    studioMode: 'ad',
    selectedDur: 20,
    inspectCharId: null,
    selectedCharForStudio: '',
    selectedCoCharForStudio: '',
    selectedProdForStudio: '',
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg, kind = 'ok') {
    const wrap = $('#toast-wrap');
    const el = document.createElement('div');
    el.className = `ff-toast ${kind}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  function switchTab(tabName) {
    $$('.ff-tab').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tabName));
    $$('.ff-panel').forEach((p) => p.classList.toggle('is-active', p.id === `panel-${tabName}`));
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('is-open');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('is-open');
  }

  function getEffectiveJob() {
    return state.activeJob || state.pendingJob || null;
  }

  function formatElapsed(startedAt) {
    if (!startedAt) return '';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function updateActiveBanner() {
    const job = getEffectiveJob();
    const banner = $('#active-job-banner');
    if (job) {
      banner.classList.remove('hidden');
      $('#active-job-text').textContent = job.label || 'กำลังทำงาน...';
      const elSpan = $('#active-job-elapsed');
      if (elSpan) elSpan.textContent = job.startedAt ? `(${formatElapsed(job.startedAt)})` : '';
    } else {
      banner.classList.add('hidden');
    }
    updateBusySlots(job);
  }

  function updateBusySlots(job) {
    $$('[data-busy-slot]').forEach((slot) => {
      const pid = slot.getAttribute('data-busy-slot');
      if (job && job.targetId === pid) {
        const elapsed = job.startedAt ? ` (${formatElapsed(job.startedAt)})` : '';
        slot.innerHTML = `<div class="proj-busy-bar"><span class="ff-spinner"></span><span>${esc(job.label)}${esc(elapsed)}</span></div>`;
      } else {
        slot.innerHTML = '';
      }
    });
  }

  function setLockButtonsBusy(busy) {
    const sel = '[data-run-all], [data-dry-run], [data-gen-proj], [data-ext-dry], [data-ext-run], [data-post-proj], [data-clean-prod], #btn-create-and-run, #btn-refresh-credits, #mi-regen-both, #mi-regen-face, #mi-regen-body';
    $$(sel).forEach((b) => {
      if (busy) {
        if (!b.disabled) {
          b.dataset.busyLocked = '1';
          b.disabled = true;
        }
      } else if (b.dataset.busyLocked === '1') {
        delete b.dataset.busyLocked;
        b.disabled = false;
      }
    });
  }

  async function runBusyAction({ kind, targetId, label, btn, busyText }, fn) {
    if (getEffectiveJob()) {
      toast(`กำลังทำงาน "${getEffectiveJob().label}" อยู่ กรุณารอสักครู่ (หรือกด "ยกเลิกงาน" ด้านบน)`, 'err');
      return null;
    }
    const origHtml = btn ? btn.innerHTML : null;
    state.pendingJob = { kind, targetId, label, startedAt: new Date().toISOString() };
    updateActiveBanner();
    setLockButtonsBusy(true);
    if (btn && busyText) {
      btn.textContent = busyText;
    }
    try {
      const res = await fn();
      return res;
    } finally {
      state.pendingJob = null;
      setLockButtonsBusy(false);
      if (btn && origHtml != null && document.body.contains(btn)) {
        btn.innerHTML = origHtml;
      }
      updateActiveBanner();
    }
  }

  let pollingInFlight = false;
  async function pollStatus() {
    if (pollingInFlight) return;
    pollingInFlight = true;
    try {
      const st = await api('/api/flow-factory/status');
      const hadJob = !!state.activeJob;
      state.credits = st.credits || state.credits;
      state.activeJob = st.activeJob || null;
      updateActiveBanner();
      if (hadJob && !state.activeJob && !state.pendingJob) {
        if (st.lastCompletedJob) {
          if (st.lastCompletedJob.ok) {
            toast(st.lastCompletedJob.label || 'ทำงานเสร็จสมบูรณ์!');
          } else if (st.lastCompletedJob.error) {
            toast(st.lastCompletedJob.error, 'err');
          }
        }
        await loadAll();
      }
    } catch (_) {
      // Ignore transient poll errors
    } finally {
      pollingInFlight = false;
    }
  }

  // ── Load All ──────────────────────────────────────────────────────────────
  async function loadAll() {
    try {
      const [st, ch, pr, pj, pt] = await Promise.all([
        api('/api/flow-factory/status'),
        api('/api/flow-factory/characters'),
        api('/api/flow-factory/products'),
        api('/api/flow-factory/projects'),
        api('/api/flow-factory/ports'),
      ]);
      state.credits = st.credits || null;
      state.activeJob = st.activeJob || null;
      state.storyGenres = st.storyGenres || [];
      state.storyPresets = st.storyPresets || [];
      state.voiceOptions = st.voiceOptions || [];
      state.bgmOptions = st.bgmOptions || [];
      state.characters = ch.characters || [];
      state.products = pr.products || [];
      state.projects = pj.projects || [];
      state.ports = pt.ports || [];
      renderAll();
    } catch (err) {
      toast(`โหลดข้อมูลไม่สำเร็จ: ${err.message}`, 'err');
    }
  }

  function renderAll() {
    $('#cnt-chars').textContent = state.characters.length;
    $('#cnt-prods').textContent = state.products.length;
    $('#cnt-projs').textContent = state.projects.length;
    $('#cnt-ports').textContent = state.ports.filter((p) => p.enabled).length;

    const credVal = state.credits && state.credits.balance != null ? `${state.credits.balance} cr` : 'กด ↻ เพื่อเช็ก';
    $('#credits-val').textContent = credVal;

    updateActiveBanner();

    renderCharacters();
    renderProducts();
    renderStudioSelectors();
    renderProjects();
    renderPorts();
    setLockButtonsBusy(!!getEffectiveJob());
  }

  // ── Tab 1: Characters ─────────────────────────────────────────────────────
  function renderCharacters() {
    const grid = $('#char-grid');
    const list = state.charFilter === 'all'
      ? state.characters
      : state.characters.filter((c) => c.category === state.charFilter);

    if (!list.length) {
      grid.innerHTML = '<div class="card">ยังไม่มีตัวละครในหมวดนี้</div>';
      return;
    }

    grid.innerHTML = list.map((c) => {
      const thumb = c.faceSheetUrl || c.bodySheetUrl;
      const badgeCls = c.ready ? 'ready' : 'pending';
      const badgeTxt = c.ready
        ? 'ล็อกหน้า 6 มุมพร้อมใช้'
        : (c.hasFaceSheet || c.hasBodySheet ? 'มีแล้ว 1 แผ่น' : 'ยังไม่เจนแผ่นล็อกหน้า');
      return `
        <article class="char-card ${state.selectedCharForStudio === c.id ? 'is-selected' : ''}">
          <div class="char-media" data-inspect-char="${esc(c.id)}">
            ${thumb
              ? `<img src="${esc(thumb)}?t=${encodeURIComponent(c.updatedAt || '')}" alt="${esc(c.name)}" loading="lazy" />`
              : `<div class="char-media-empty"><span>🎭</span><span>กดเพื่อเจนแผ่น 6 มุม (ฟรี 0 เครดิต)</span></div>`}
            <span class="char-status-badge ${badgeCls}">${badgeTxt}</span>
          </div>
          <div class="char-body">
            <div class="char-head">
              <div class="char-name">${esc(c.name)}</div>
              <span class="char-cat">${esc(c.categoryLabel || c.category)}</span>
            </div>
            <div class="char-meta">${esc(c.styleTag || '')} · ${esc(c.ageRange || '')}</div>
            <div class="char-meta">เหมาะกับ: ${esc(c.recommendedFor || '-')}</div>
            <div class="char-actions">
              <button type="button" class="btn btn-sm" data-inspect-char="${esc(c.id)}">ดูครบ 6 มุม</button>
              <button type="button" class="btn btn-sm btn-gold" data-pick-char="${esc(c.id)}">ใช้สร้างคลิป</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function openCharInspector(charId) {
    const c = state.characters.find((x) => x.id === charId);
    if (!c) return;
    state.inspectCharId = c.id;
    $('#mi-title').textContent = c.name;
    $('#mi-sub').textContent = `${c.categoryLabel} · ${c.ethnicity} · ${c.styleTag}`;
    $('#mi-dna').value = c.identityPrompt || '';

    const ts = encodeURIComponent(c.updatedAt || '');
    $('#mi-sheets').innerHTML = `
      <div class="sheet-box">
        <div style="font-size:12px;font-weight:600;margin-bottom:6px;color:var(--gold);">แผ่นที่ 1: ใบหน้าและศีรษะ 3 มุม (หน้าตรง · หน้าข้าง 90° · ด้านหลังศีรษะ)</div>
        ${c.faceSheetUrl
          ? `<img src="${esc(c.faceSheetUrl)}?t=${ts}" alt="Face Turnaround" />`
          : `<div style="padding:28px;text-align:center;color:var(--text-dim);">ยังไม่มีภาพ — กดปุ่ม "เจนใหม่ทั้ง 2 แผ่น (ฟรี 0 เครดิต)" ด้านล่าง</div>`}
      </div>
      <div class="sheet-box">
        <div style="font-size:12px;font-weight:600;margin-bottom:6px;color:var(--gold);">แผ่นที่ 2: ลำตัวเต็มตัว 3 มุม (หน้าตรง · ด้านข้าง · ด้านหลัง) — ล็อกหน้าจากแผ่นที่ 1</div>
        ${c.bodySheetUrl
          ? `<img src="${esc(c.bodySheetUrl)}?t=${ts}" alt="Body Turnaround" />`
          : `<div style="padding:28px;text-align:center;color:var(--text-dim);">ยังไม่มีภาพ — กดปุ่ม "เจนใหม่ทั้ง 2 แผ่น (ฟรี 0 เครดิต)" ด้านล่าง</div>`}
      </div>
    `;
    openModal('modal-char-inspect');
  }

  async function triggerGenerateSheets(charId, which, btn) {
    try {
      const r = await runBusyAction({
        kind: 'character-sheets',
        targetId: charId,
        label: 'สร้างแผ่นล็อกหน้าตัวละคร (ฟรี 0 เครดิต) — ปกติใช้เวลา ~30–60 วิ',
        btn,
        busyText: '⏳ กำลังเจนภาพ...',
      }, () => {
        toast('เริ่มเจนแผ่นล็อกหน้าด้วย Nano Banana 3 (ฟรี 0 เครดิต) รอประมาณ 30–60 วิ...');
        return api(`/api/flow-factory/characters/${encodeURIComponent(charId)}/generate-sheets`, {
          method: 'POST',
          body: JSON.stringify({ which }),
        });
      });
      if (!r) return;
      toast(`สร้างแผ่นตัวละคร ${r.character.name} เสร็จแล้ว!`);
      await loadAll();
      if (state.inspectCharId === charId) openCharInspector(charId);
    } catch (err) {
      toast(`สร้างแผ่นตัวละครไม่สำเร็จ: ${err.message}`, 'err');
    }
  }

  // ── Tab 2: Products ───────────────────────────────────────────────────────
  function renderProducts() {
    const grid = $('#prod-grid');
    if (!state.products.length) {
      grid.innerHTML = '<div class="card">ยังไม่มีสินค้าในคลัง — กดปุ่ม "+ เพิ่มสินค้าใหม่" ด้านบนเพื่อเริ่มต้น</div>';
      return;
    }
    grid.innerHTML = state.products.map((p) => `
      <article class="prod-card">
        <div class="prod-thumbs">
          <div class="prod-thumb-box">
            ${p.rawImageUrl ? `<img src="${esc(p.rawImageUrl)}" alt="raw" />` : '<span style="color:var(--text-dim);font-size:12px;">ไม่มีรูปต้นฉบับ</span>'}
            <span class="prod-thumb-tag">ต้นฉบับ</span>
          </div>
          <div class="prod-thumb-box is-clean">
            ${p.cleanRefUrl ? `<img src="${esc(p.cleanRefUrl)}" alt="clean" />` : '<span style="color:#64748b;font-size:12px;">ยังไม่คลีน</span>'}
            <span class="prod-thumb-tag">คลีนขาว (Ref)</span>
          </div>
        </div>
        <div class="char-body">
          <div class="char-head">
            <div class="char-name">${esc(p.name)}</div>
            ${p.priceText ? `<span class="char-cat">${esc(p.priceText)}</span>` : ''}
          </div>
          <div class="char-meta">${esc(p.sellingPoints || p.visualTraits || '-')}</div>
          <div class="char-meta">
            ${p.tiktokUrl ? '🛒 TikTok ' : ''}${p.shopeeUrl ? '🧡 Shopee' : ''}
          </div>
          <div class="char-actions">
            <button type="button" class="btn btn-sm" data-clean-prod="${esc(p.id)}" ${p.rawImageUrl ? '' : 'disabled'}>คลีนพื้นหลังขาว (ฟรี)</button>
            <button type="button" class="btn btn-sm btn-gold" data-pick-prod="${esc(p.id)}">ใช้สร้างคลิป</button>
          </div>
        </div>
      </article>
    `).join('');
  }

  // ── Tab 3: Studio & Projects ──────────────────────────────────────────────
  const DUR_CREDITS = { 15: 60, 20: 60, 25: 75, 30: 90 };

  function updateCreateButtonLabel() {
    const btn = $('#btn-create-and-run');
    if (!btn) return;
    const dur = state.selectedDur || 20;
    const est = DUR_CREDITS[dur] || 60;
    btn.textContent = `🚀 สร้างและเจนคลิป ${dur} วิ รวดเดียวจนจบ (~${est} cr)`;
  }

  function setDurationUI(dur) {
    state.selectedDur = Number(dur) || 20;
    $$('#proj-dur-grid .dur-opt').forEach((b) => {
      b.classList.toggle('is-active', Number(b.dataset.dur) === state.selectedDur);
    });
    updateCreateButtonLabel();
  }

  function setStudioMode(mode) {
    state.studioMode = mode === 'story' ? 'story' : 'ad';
    const isStory = state.studioMode === 'story';
    $$('#proj-mode-switch .mode-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === state.studioMode));

    $('#story-preset-wrap').classList.toggle('hidden', !isStory);
    $('#story-only-fields').classList.toggle('hidden', !isStory);
    $('#field-cochar').classList.toggle('hidden', !isStory);
    $('#field-plot').classList.toggle('hidden', !isStory);
    $('#field-prod').classList.toggle('hidden', isStory);
    $('#field-hook').classList.toggle('hidden', isStory);

    $('#lbl-proj-char').textContent = isStory
      ? 'เลือกตัวละครหลัก (Main Character)'
      : 'เลือกตัวละครล็อกหน้า (Character Lock)';
    $('#proj-title').placeholder = isStory
      ? 'เช่น น้องลีโอ คนอ้วน ลดน้ำหนัก 30 วัน'
      : 'เช่น รีวิวไม้ถูพื้นปั่นแห้ง × พี่เพลง';
    $('#proj-setting').placeholder = isStory
      ? 'เช่น 3D Pixar-style home & morning park running track'
      : 'เช่น Bright modern Bangkok condo living room, natural daylight';

    setDurationUI(isStory ? 30 : 20);
    if ($('#proj-voice').options.length) {
      $('#proj-voice').value = isStory ? 'gemini:Puck' : 'gemini:Zephyr';
    }
    if ($('#proj-bgm').options.length) {
      $('#proj-bgm').value = isStory ? 'story_cinematic' : 'auto_flow';
    }
  }

  function applyStoryPreset(presetId) {
    const pr = state.storyPresets.find((x) => x.id === presetId);
    if (!pr) return;
    if (state.studioMode !== 'story') setStudioMode('story');
    $('#proj-title').value = pr.title || '';
    if (pr.storyGenre) $('#proj-story-genre').value = pr.storyGenre;
    if (pr.lockScope) $('#proj-lock-scope').value = pr.lockScope;
    state.selectedCharForStudio = pr.characterId || '';
    state.selectedCoCharForStudio = pr.coCharacterId || '';
    $('#proj-char').value = state.selectedCharForStudio;
    $('#proj-cochar').value = state.selectedCoCharForStudio;
    setDurationUI(pr.durationSec || 30);
    $('#proj-setting').value = pr.sceneSetting || '';
    $('#proj-plot').value = pr.storyPlot || '';
    $('#proj-script').value = pr.thaiScript || '';
    if (pr.voice) $('#proj-voice').value = pr.voice;
    if (pr.bgmPreset) $('#proj-bgm').value = pr.bgmPreset;
    toast(`เติมบท "${pr.label}" แล้ว — กด "สร้างและเจนคลิปรวดเดียวจนจบ" ได้เลย!`);
  }

  function renderStudioSelectors() {
    const charSel = $('#proj-char');
    const coCharSel = $('#proj-cochar');
    const prodSel = $('#proj-prod');
    const genreSel = $('#proj-story-genre');
    const voiceSel = $('#proj-voice');
    const bgmSel = $('#proj-bgm');
    const presetsWrap = $('#story-presets');

    const prevChar = state.selectedCharForStudio || charSel.value;
    const prevCoChar = state.selectedCoCharForStudio || coCharSel.value;
    const prevProd = state.selectedProdForStudio || prodSel.value;

    const charOptions = state.characters.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.categoryLabel)})${c.ready ? ' ✓ พร้อมใช้' : ''}</option>`).join('');
    charSel.innerHTML = '<option value="">-- ไม่ล็อกตัวละคร (ใช้ตาม Prompt) --</option>' + charOptions;
    if (prevChar) charSel.value = prevChar;

    coCharSel.innerHTML = '<option value="">-- ไม่มีตัวละครร่วม (1 ตัวละคร) --</option>' + charOptions;
    if (prevCoChar) coCharSel.value = prevCoChar;

    prodSel.innerHTML = '<option value="">-- ไม่แนบรูปสินค้า --</option>' +
      state.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.cleanRefUrl ? ' ✓ คลีนแล้ว' : ''}</option>`).join('');
    if (prevProd) prodSel.value = prevProd;

    if (state.storyGenres.length && !genreSel.options.length) {
      genreSel.innerHTML = state.storyGenres.map((g) => `<option value="${esc(g.key)}">${esc(g.label)}</option>`).join('');
    }
    if (state.voiceOptions.length && !voiceSel.options.length) {
      voiceSel.innerHTML = state.voiceOptions.map((v) => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('');
      voiceSel.value = state.studioMode === 'story' ? 'gemini:Puck' : 'gemini:Zephyr';
    }
    if (state.bgmOptions.length && !bgmSel.options.length) {
      bgmSel.innerHTML = state.bgmOptions.map((b) => `<option value="${esc(b.id)}">${esc(b.label)}</option>`).join('');
      bgmSel.value = state.studioMode === 'story' ? 'story_cinematic' : 'auto_flow';
    }
    if (state.storyPresets.length) {
      presetsWrap.innerHTML = state.storyPresets.map((pr) =>
        `<button type="button" class="preset-chip" data-story-preset="${esc(pr.id)}">${esc(pr.label)}</button>`
      ).join('');
    }
  }

  function calcStepBudgetClient(sec, resolution, isExtend) {
    const s = Math.max(3, Number(sec) || 10);
    const c720 = isExtend ? s * 3 : (s <= 10 ? s * 3 : 30 + (s - 10) * 6);
    return resolution === '360p' ? Math.max(1, Math.ceil(c720 / 3)) : c720;
  }

  function calcRemainingPlanClient(p) {
    const res = p.resolution || '720p';
    const hasBase = !!(p.flowProjectUrl && p.rawVideoUrl);
    const extPlan = Array.isArray(p.extendPlan) ? p.extendPlan : [];
    const doneExt = Math.max(0, Number(p.extendStepDone) || 0);
    const remExt = extPlan.slice(doneExt);
    const wantPost = p.autoPostProduce !== false && !!String(p.thaiScript || '').trim();
    const needPost = wantPost && (!hasBase || remExt.length > 0 || !p.finalVideoUrl);
    let maxCredits = 0;
    if (!hasBase) {
      maxCredits += (p.dryRun && p.dryRun.ok && Number(p.dryRun.liveCost) > 0)
        ? Number(p.dryRun.liveCost)
        : calcStepBudgetClient(p.baseSec || 10, res, false);
    }
    remExt.forEach((sec) => {
      maxCredits += calcStepBudgetClient(sec, res, true);
    });
    const remSec = (!hasBase ? (p.baseSec || 10) : 0) + remExt.reduce((a, b) => a + Number(b || 10), 0);
    return { hasBase, doneExt, extPlan, remExt, needPost, maxCredits, remSec };
  }

  function renderProjects() {
    const wrap = $('#proj-list');
    if (!state.projects.length) {
      wrap.innerHTML = '<div class="card" style="color:var(--text-muted);">ยังไม่มีโปรเจกต์คลิป Flow — สลับโหมด รีวิวสินค้า หรือ ละคร/การ์ตูนเล่าเรื่อง ทางซ้ายแล้วกด "สร้างและเจนคลิป" ได้เลย</div>';
      return;
    }

    const voices = state.voiceOptions.length ? state.voiceOptions : [{ id: 'gemini:Puck', label: 'Gemini · Puck' }];
    const bgms = state.bgmOptions.length ? state.bgmOptions : [{ id: 'auto_flow', label: 'เสียงเดิมจาก Flow' }];

    wrap.innerHTML = state.projects.map((p) => {
      const dryCost = p.dryRun && p.dryRun.liveCost != null ? p.dryRun.liveCost : null;
      const canGen = !!(p.dryRun && p.dryRun.ok);
      const nextExtSec = p.extendPlan && p.extendPlan[p.extendStepDone || 0];
      const extDryCost = p.extendDryRun && p.extendDryRun.liveCost != null ? p.extendDryRun.liveCost : null;
      const isStory = p.mode === 'story';
      const hasAnyVideo = !!(p.finalVideoUrl || p.rawVideoUrl);
      const effJob = getEffectiveJob();
      const isThisBusy = !!(effJob && effJob.targetId === p.id);
      const rem = calcRemainingPlanClient(p);

      let runAllLabel = '';
      if (!rem.hasBase) {
        runAllLabel = `🚀 เจนคลิป ${p.durationSec} วิ รวดเดียวจนจบ (เพดาน ${rem.maxCredits} cr)`;
      } else if (rem.remExt.length > 0) {
        runAllLabel = `🚀 เจนต่ออีก ${rem.remSec} วิ จนครบ ${p.durationSec} วิ (เพดาน ${rem.maxCredits} cr)`;
      } else if (rem.needPost) {
        runAllLabel = '🎙️ พากย์เสียงไทย + ฝังซับไตเติลให้จบ';
      }

      const stepPills = [];
      stepPills.push(`<span class="proj-step-pill ${rem.hasBase ? 'is-done' : (isThisBusy ? 'is-active' : '')}">${rem.hasBase ? '✓ ' : ''}ช่วงแรก ${p.baseSec}s</span>`);
      (p.extendPlan || []).forEach((sec, idx) => {
        const done = idx < rem.doneExt;
        stepPills.push(`<span class="proj-step-pill ${done ? 'is-done' : ''}">${done ? '✓ ' : ''}ต่อ #${idx + 1} (+${sec}s)</span>`);
      });
      if (p.autoPostProduce !== false) {
        const postDone = !!p.finalVideoUrl;
        stepPills.push(`<span class="proj-step-pill ${postDone ? 'is-done' : ''}">${postDone ? '✓ ' : ''}พากย์ไทย+ซับ</span>`);
      }

      return `
        <div class="proj-card">
          <div class="proj-head">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                <span class="proj-badge ${isStory ? 'story' : 'ad'}">${isStory ? '🎭 ละคร/เล่าเรื่อง' : '🛒 รีวิวสินค้า'}</span>
                ${p.lockScope === 'face_only' ? '<span class="proj-badge warn">ล็อกเฉพาะใบหน้า</span>' : ''}
                <div style="font-size:15px;font-weight:700;">${esc(p.title)}</div>
              </div>
              <div style="font-size:12px;color:var(--text-muted);">
                ตัวละคร: <b>${esc(p.characterName || '-')}</b>
                ${p.coCharacterName ? ` · ร่วมแสดง: <b>${esc(p.coCharacterName)}</b>` : ''}
                ${!isStory || p.productName ? ` · สินค้า: <b>${esc(p.productName || '-')}</b>` : ''}
                · เป้าหมาย <span class="mono">${p.durationSec}s</span> · ใช้ไปแล้ว <span class="mono" style="color:var(--gold);">${p.creditsSpent || 0} cr</span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="proj-badge ${hasAnyVideo ? 'ok' : (canGen ? 'warn' : '')}">${esc(p.status)}</span>
              <button type="button" class="btn btn-sm btn-ghost" data-del-proj="${esc(p.id)}" title="ลบโปรเจกต์">🗑</button>
            </div>
          </div>

          <div class="proj-step-strip">${stepPills.join('')}</div>

          <div data-busy-slot="${esc(p.id)}">${isThisBusy ? `
            <div class="proj-busy-bar">
              <span class="ff-spinner"></span>
              <span>${esc(effJob.label)}</span>
            </div>
          ` : ''}</div>

          ${p.lastError ? `<div class="proj-err-bar">⚠️ รอบล่าสุดหยุดกลางคัน: ${esc(p.lastError)} — กดปุ่มรันต่อเนื่องด้านล่างเพื่อทำต่อจากช่วงที่ค้างได้เลย (ไม่เสียเครดิตช่วงที่เสร็จแล้วซ้ำ)</div>` : ''}

          <div class="proj-pipeline">
            ${runAllLabel ? `
              <button type="button" class="btn btn-gold" data-run-all="${esc(p.id)}" data-max-credits="${rem.maxCredits}" data-rem-sec="${rem.remSec}">
                ${esc(runAllLabel)}
              </button>
            ` : ''}
            ${hasAnyVideo ? `<button type="button" class="btn btn-emerald" data-go-publish="${esc(p.id)}">ส่งออกโซเชียล →</button>` : ''}
          </div>

          <div class="proj-post-box">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:12.5px;color:var(--sky);">🎙️ บทพากย์ไทย &amp; ซับไตเติล (Offload Worker)</strong>
              ${p.postProduceInfo ? `<span style="font-size:11px;color:var(--emerald);">เรนเดอร์ล่าสุดบน ${esc(p.postProduceInfo.workerNode || 'worker')} · ${esc(p.postProduceInfo.voice || '')}</span>` : ''}
            </div>
            <div class="field" style="margin-bottom:8px;">
              <textarea class="textarea" rows="3" style="font-size:12.5px;" data-proj-script="${esc(p.id)}" placeholder="บทพากย์ภาษาไทย (ขึ้นบรรทัดใหม่เพื่อแบ่งจังหวะเล่าเรื่อง)">${esc(p.thaiScript || '')}</textarea>
            </div>
            <div class="proj-post-grid">
              <div>
                <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:3px;">เสียงพากย์</label>
                <select class="select" data-proj-voice="${esc(p.id)}">
                  ${voices.map((v) => `<option value="${esc(v.id)}" ${p.voice === v.id ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:3px;">ดนตรีประกอบ</label>
                <select class="select" data-proj-bgm="${esc(p.id)}">
                  ${bgms.map((b) => `<option value="${esc(b.id)}" ${(p.bgmPreset || 'auto_flow') === b.id ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
              <input type="text" class="input" style="flex:1;min-width:180px;" data-proj-cta="${esc(p.id)}" value="${esc(p.ctaText || '')}" placeholder="${isStory ? 'ป้ายหัวเรื่องบนคลิป (เว้นว่างได้ เช่น EP.1)' : 'ข้อความ CTA ล่างคลิป'}" />
              <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap;">
                <input type="checkbox" data-proj-burnsub="${esc(p.id)}" ${p.burnSubtitles !== false ? 'checked' : ''} /> ฝังซับไทย
              </label>
              <button type="button" class="btn btn-sm" data-post-proj="${esc(p.id)}" ${p.rawVideoUrl ? '' : 'disabled'}>
                เรนเดอร์พากย์ไทย+ซับใหม่
              </button>
            </div>
          </div>

          <details class="proj-adv-details">
            <summary>🛠️ แก้ไข Prompt ภาษาอังกฤษ / รันทีละขั้น / Dry-Run ฟรี</summary>
            <div style="margin-top:10px;">
              <div class="field" style="margin-bottom:8px;">
                <label>Flow Video Prompt — ช่วงแรก ${p.baseSec}s (English)</label>
                <textarea class="textarea mono" rows="3" style="font-size:11.5px;" data-proj-prompt="${esc(p.id)}">${esc(p.basePrompt)}</textarea>
              </div>

              ${(p.extendPrompts && p.extendPrompts.length) ? `
                <div style="margin-bottom:8px;display:flex;flex-direction:column;gap:8px;">
                  ${p.extendPrompts.map((ep, idx) => `
                    <div>
                      <div style="font-size:11px;color:var(--text-dim);margin-bottom:3px;">ช่วงต่อ #${idx + 1} (+${(p.extendPlan && p.extendPlan[idx]) || 10}วิ) ${idx < (p.extendStepDone || 0) ? '✓ เสร็จแล้ว' : ''}</div>
                      <textarea class="textarea mono" rows="2" style="font-size:11px;" data-proj-ext="${esc(p.id)}" data-ext-idx="${idx}">${esc(ep)}</textarea>
                    </div>
                  `).join('')}
                </div>
              ` : ''}

              ${p.dryRun ? `
                <div style="font-size:12px;padding:8px 10px;border-radius:6px;background:var(--gold-soft);color:#fde68a;margin-bottom:8px;">
                  Dry-Run ล่าสุด: <b>${esc(p.dryRun.settingsChip || `${p.baseSec}s ${p.resolution}`)}</b> · แนบ Ref: <b>${p.dryRun.refsAttached}</b> · ราคาจริง: <b class="mono">${dryCost} เครดิต</b>
                </div>
              ` : ''}

              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <button type="button" class="btn btn-sm" data-save-proj="${esc(p.id)}">บันทึก Prompt &amp; บท</button>
                <button type="button" class="btn btn-sm btn-gold" data-dry-run="${esc(p.id)}">Dry-Run ช่วงแรก (ฟรี)</button>
                <button type="button" class="btn btn-sm btn-coral" data-gen-proj="${esc(p.id)}" data-cost="${dryCost || ''}" ${canGen ? '' : 'disabled'}>
                  เจนเฉพาะช่วงแรก${dryCost != null ? ` (${dryCost} cr)` : ''}
                </button>
                ${p.flowProjectUrl && nextExtSec ? `
                  <button type="button" class="btn btn-sm" data-ext-dry="${esc(p.id)}" data-sec="${nextExtSec}">Dry-Run Extend +${nextExtSec}วิ</button>
                  ${extDryCost != null ? `<button type="button" class="btn btn-sm btn-emerald" data-ext-run="${esc(p.id)}" data-sec="${nextExtSec}" data-cost="${extDryCost}">Extend +${nextExtSec}วิ (${extDryCost} cr)</button>` : ''}
                ` : ''}
              </div>
            </div>
          </details>

          ${(p.finalVideoUrl || p.rawVideoUrl || p.preflightUrl) ? `
            <div class="proj-media-row">
              ${p.finalVideoUrl ? `
                <div class="proj-video-wrap">
                  <div style="font-size:11px;color:var(--emerald);font-weight:700;margin-bottom:4px;">คลิปสมบูรณ์ (พากย์ไทย + ซับ)</div>
                  <video controls playsinline src="${esc(p.finalVideoUrl)}?t=${encodeURIComponent(p.updatedAt || '')}"></video>
                  <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;">
                    <a class="btn btn-sm btn-emerald" href="${esc(p.finalVideoUrl)}?download=1">ดาวน์โหลด Final MP4</a>
                    ${p.srtUrl ? `<a class="btn btn-sm" href="${esc(p.srtUrl)}?download=1">ดาวน์โหลด .SRT</a>` : ''}
                  </div>
                </div>
              ` : ''}
              ${p.rawVideoUrl ? `
                <div class="proj-video-wrap">
                  <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px;">วิดีโอต้นฉบับจาก Google Flow (Raw)</div>
                  <video controls playsinline src="${esc(p.rawVideoUrl)}?t=${encodeURIComponent(p.updatedAt || '')}"></video>
                  <div style="margin-top:6px;display:flex;gap:8px;">
                    <a class="btn btn-sm" href="${esc(p.rawVideoUrl)}?download=1">ดาวน์โหลด Raw MP4</a>
                  </div>
                </div>
              ` : ''}
              ${p.preflightUrl ? `
                <div class="proj-shot-wrap">
                  <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px;">ภาพยืนยัน Dry-Run Preflight</div>
                  <img src="${esc(p.preflightUrl)}" alt="Preflight" />
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  // ── Tab 4: Publish Ports ──────────────────────────────────────────────────
  function renderPorts() {
    const projSel = $('#pub-proj');
    const platSel = $('#pub-platform');
    const prevProj = projSel.value;
    const prevPlat = platSel.value;

    projSel.innerHTML = state.projects.length
      ? state.projects.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}${p.rawVideoUrl ? ' ✓ มีวิดีโอ' : ' (ร่าง)'}</option>`).join('')
      : '<option value="">-- ยังไม่มีโปรเจกต์ --</option>';
    if (prevProj) projSel.value = prevProj;

    platSel.innerHTML = state.ports.map((pt) => `<option value="${esc(pt.key)}">${esc(pt.name)}</option>`).join('');
    if (prevPlat) platSel.value = prevPlat;

    $('#ports-config-list').innerHTML = state.ports.map((pt) => `
      <div class="port-item">
        <div class="port-item-head">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="port-tag" style="background:${esc(pt.color || '#64748b')};">${esc(pt.short)}</span>
            <strong>${esc(pt.name)}</strong>
          </div>
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;">
            <input type="checkbox" data-port-enabled="${esc(pt.key)}" ${pt.enabled ? 'checked' : ''} /> เปิดใช้งาน
          </label>
        </div>
        <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">${esc(pt.notes || '')}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
          <input type="text" class="input" data-port-handle="${esc(pt.key)}" value="${esc(pt.accountHandle || '')}" placeholder="ชื่อช่อง / ร้านค้า" />
          <input type="text" class="input" data-port-tags="${esc(pt.key)}" value="${esc(pt.defaultHashtags || '')}" placeholder="แฮชแท็กเริ่มต้น" />
        </div>
        ${pt.key === 'webhook' ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <input type="url" class="input" data-port-whurl="${esc(pt.key)}" value="${esc(pt.webhookUrl || '')}" placeholder="https://n8n.example.com/webhook/..." />
            <input type="password" class="input" data-port-whsec="${esc(pt.key)}" placeholder="${pt.webhookSecretSet ? '•••••••• (ตั้งค่าแล้ว)' : 'API Key / Secret (ถ้ามี)'}" />
          </div>
        ` : ''}
        <button type="button" class="btn btn-sm" data-save-port="${esc(pt.key)}">บันทึกพอร์ตนี้</button>
      </div>
    `).join('');
  }

  // ── Event Wiring ──────────────────────────────────────────────────────────
  $$('.ff-tab').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  $$('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  $('#char-filters').addEventListener('click', (e) => {
    const chip = e.target.closest('.ff-chip');
    if (!chip) return;
    state.charFilter = chip.dataset.cat;
    $$('#char-filters .ff-chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    renderCharacters();
  });

  $('#btn-refresh-credits').addEventListener('click', async (e) => {
    try {
      const r = await runBusyAction({
        kind: 'credits',
        targetId: 'credits',
        label: 'ตรวจสอบยอดเครดิต Google Flow ล่าสุด (ฟรี)',
        btn: e.currentTarget,
        busyText: '⏳',
      }, () => {
        toast('กำลังเช็กยอดเครดิต Google Flow ล่าสุด (ฟรี)...');
        return api('/api/flow-factory/credits/refresh', { method: 'POST', body: '{}' });
      });
      if (!r) return;
      state.credits = r.credits;
      await loadAll();
      toast(`ยอดเครดิตคงเหลือ: ${r.credits.balance ?? '--'} เครดิต`);
    } catch (err) {
      toast(`เช็กเครดิตไม่สำเร็จ: ${err.message}`, 'err');
    }
  });

  $('#btn-reload-all').addEventListener('click', loadAll);
  $('#btn-open-new-char').addEventListener('click', () => openModal('modal-new-char'));
  $('#btn-open-new-prod').addEventListener('click', () => openModal('modal-new-prod'));

  // Character Grid clicks
  $('#char-grid').addEventListener('click', (e) => {
    const inspectBtn = e.target.closest('[data-inspect-char]');
    if (inspectBtn) return openCharInspector(inspectBtn.dataset.inspectChar);
    const pickBtn = e.target.closest('[data-pick-char]');
    if (pickBtn) {
      state.selectedCharForStudio = pickBtn.dataset.pickChar;
      renderStudioSelectors();
      switchTab('studio');
      toast('เลือกตัวละครเข้าสู่หน้าสร้างคลิปแล้ว');
    }
  });

  // Character Inspector actions
  $('#mi-save-dna').addEventListener('click', async () => {
    if (!state.inspectCharId) return;
    try {
      await api(`/api/flow-factory/characters/${encodeURIComponent(state.inspectCharId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ identityPrompt: $('#mi-dna').value }),
      });
      toast('บันทึก Identity DNA เรียบร้อย');
      await loadAll();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  $('#mi-regen-both').addEventListener('click', (e) => state.inspectCharId && triggerGenerateSheets(state.inspectCharId, 'both', e.currentTarget));
  $('#mi-regen-face').addEventListener('click', (e) => state.inspectCharId && triggerGenerateSheets(state.inspectCharId, 'face', e.currentTarget));
  $('#mi-regen-body').addEventListener('click', (e) => state.inspectCharId && triggerGenerateSheets(state.inspectCharId, 'body', e.currentTarget));
  $('#mi-use-char').addEventListener('click', () => {
    if (!state.inspectCharId) return;
    state.selectedCharForStudio = state.inspectCharId;
    closeModal('modal-char-inspect');
    renderStudioSelectors();
    switchTab('studio');
  });

  // New Character Save
  $('#btn-save-new-char').addEventListener('click', async () => {
    try {
      const r = await api('/api/flow-factory/characters', {
        method: 'POST',
        body: JSON.stringify({
          name: $('#nc-name').value,
          category: $('#nc-cat').value,
          identityPrompt: $('#nc-dna').value,
        }),
      });
      closeModal('modal-new-char');
      $('#nc-name').value = '';
      $('#nc-dna').value = '';
      toast(`เพิ่มตัวละคร ${r.character.name} แล้ว — เปิดดูเพื่อกดเจนแผ่น 6 มุมฟรีได้เลย`);
      await loadAll();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // New Product Save
  $('#btn-save-new-prod').addEventListener('click', async () => {
    try {
      const file = $('#np-file').files && $('#np-file').files[0];
      const imageDataUrl = file ? await fileToDataUrl(file) : null;
      const r = await api('/api/flow-factory/products', {
        method: 'POST',
        body: JSON.stringify({
          name: $('#np-name').value,
          visualTraits: $('#np-traits').value,
          sellingPoints: $('#np-selling').value,
          priceText: $('#np-price').value,
          tiktokUrl: $('#np-tiktok').value,
          shopeeUrl: $('#np-shopee').value,
          imageDataUrl,
        }),
      });
      closeModal('modal-new-prod');
      ['#np-name', '#np-traits', '#np-selling', '#np-price', '#np-tiktok', '#np-shopee'].forEach((s) => { $(s).value = ''; });
      $('#np-file').value = '';
      toast(`บันทึกสินค้า ${r.product.name} เรียบร้อย`);
      await loadAll();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Product Grid clicks
  $('#prod-grid').addEventListener('click', async (e) => {
    const cleanBtn = e.target.closest('[data-clean-prod]');
    if (cleanBtn) {
      try {
        const r = await runBusyAction({
          kind: 'clean-product',
          targetId: cleanBtn.dataset.cleanProd,
          label: 'คลีนพื้นหลังขาวสินค้าด้วย Nano Banana 3 (ฟรี 0 เครดิต)',
          btn: cleanBtn,
          busyText: '⏳ กำลังคลีน...',
        }, () => {
          toast('กำลังคลีนพื้นหลังขาวด้วย Nano Banana 3 (ฟรี 0 เครดิต)...');
          return api(`/api/flow-factory/products/${encodeURIComponent(cleanBtn.dataset.cleanProd)}/clean-ref`, { method: 'POST', body: '{}' });
        });
        if (!r) return;
        toast('คลีนรูปสินค้าพื้นหลังขาวเรียบร้อย!');
        await loadAll();
      } catch (err) {
        toast(err.message, 'err');
      }
      return;
    }
    const pickBtn = e.target.closest('[data-pick-prod]');
    if (pickBtn) {
      state.selectedProdForStudio = pickBtn.dataset.pickProd;
      renderStudioSelectors();
      switchTab('studio');
      toast('เลือกสินค้าเข้าสู่หน้าสร้างคลิปแล้ว');
    }
  });

  // Mode switcher & Story Presets
  $('#proj-mode-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
    setStudioMode(btn.dataset.mode);
  });

  $('#story-presets').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-story-preset]');
    if (!chip) return;
    applyStoryPreset(chip.dataset.storyPreset);
  });

  $('#proj-story-genre').addEventListener('change', (e) => {
    const g = state.storyGenres.find((x) => x.key === e.target.value);
    if (g && g.defaultLockScope) {
      $('#proj-lock-scope').value = g.defaultLockScope;
    }
    if (g && g.bgmPreset && $('#proj-bgm').options.length) {
      $('#proj-bgm').value = g.bgmPreset;
    }
  });

  // Duration selector
  $('#proj-dur-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.dur-opt');
    if (!btn) return;
    setDurationUI(Number(btn.dataset.dur));
  });

  function buildProjectPayloadFromForm() {
    const isStory = state.studioMode === 'story';
    return {
      mode: state.studioMode,
      title: $('#proj-title').value,
      characterId: $('#proj-char').value || null,
      coCharacterId: isStory ? ($('#proj-cochar').value || null) : null,
      productId: isStory ? null : ($('#proj-prod').value || null),
      storyGenre: isStory ? $('#proj-story-genre').value : null,
      lockScope: isStory ? $('#proj-lock-scope').value : 'face_body',
      durationSec: state.selectedDur,
      sceneSetting: $('#proj-setting').value,
      hookIdea: isStory ? '' : $('#proj-hook').value,
      storyPlot: isStory ? $('#proj-plot').value : '',
      thaiScript: $('#proj-script').value || undefined,
      voice: $('#proj-voice').value || undefined,
      bgmPreset: $('#proj-bgm').value || undefined,
      autoPostProduce: $('#proj-auto-post') ? $('#proj-auto-post').checked : true,
    };
  }

  function clearProjectForm() {
    $('#proj-title').value = '';
    $('#proj-plot').value = '';
    $('#proj-script').value = '';
  }

  function collectProjInlinePayload(id) {
    const ta = document.querySelector(`[data-proj-prompt="${id}"]`);
    const extEls = Array.from(document.querySelectorAll(`[data-proj-ext="${id}"]`));
    const scriptEl = document.querySelector(`[data-proj-script="${id}"]`);
    const voiceEl = document.querySelector(`[data-proj-voice="${id}"]`);
    const bgmEl = document.querySelector(`[data-proj-bgm="${id}"]`);
    const ctaEl = document.querySelector(`[data-proj-cta="${id}"]`);
    const burnEl = document.querySelector(`[data-proj-burnsub="${id}"]`);
    return {
      basePrompt: ta ? ta.value : undefined,
      extendPrompts: extEls.length ? extEls.map((el) => el.value) : undefined,
      thaiScript: scriptEl ? scriptEl.value : undefined,
      voice: voiceEl ? voiceEl.value : undefined,
      bgmPreset: bgmEl ? bgmEl.value : undefined,
      ctaText: ctaEl ? ctaEl.value : undefined,
      burnSubtitles: burnEl ? burnEl.checked : undefined,
    };
  }

  // Create Project & Immediately Run Full Pipeline (1-Click)
  $('#btn-create-and-run').addEventListener('click', async () => {
    if (getEffectiveJob()) {
      toast(`กำลังทำงาน "${getEffectiveJob().label}" อยู่ กรุณารอสักครู่`, 'err');
      return;
    }
    const dur = state.selectedDur || 20;
    const est = DUR_CREDITS[dur] || 60;
    const wantPost = $('#proj-auto-post') ? $('#proj-auto-post').checked : true;
    const postTxt = wantPost ? ' + พากย์ไทย+ซับอัตโนมัติ' : '';
    if (!confirm(`ยืนยันสร้างและเจนคลิปต่อเนื่อง ${dur} วินาที${postTxt} รวดเดียวจนจบ?\nเพดานเครดิตรวมสูงสุด ${est} เครดิต (ระบบจะเช็กราคาทีละช่วงและหยุดทันทีถ้าราคาเกิน)`)) {
      return;
    }
    try {
      const payload = buildProjectPayloadFromForm();
      const created = await api('/api/flow-factory/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      clearProjectForm();
      const started = await api(`/api/flow-factory/projects/${encodeURIComponent(created.project.id)}/run-all`, {
        method: 'POST',
        body: JSON.stringify({ confirmedMaxCredits: est, autoPostProduce: wantPost }),
      });
      state.activeJob = started.activeJob || null;
      toast(`เริ่มเจนคลิป ${dur} วิ ต่อเนื่องรวดเดียวแล้ว — ดูความคืบหน้าสดทางขวาได้เลย`);
      await loadAll();
    } catch (err) {
      toast(err.message, 'err');
      await loadAll();
    }
  });

  // Create Draft Project (0 credits)
  $('#btn-create-project').addEventListener('click', async () => {
    try {
      const r = await api('/api/flow-factory/projects', {
        method: 'POST',
        body: JSON.stringify(buildProjectPayloadFromForm()),
      });
      clearProjectForm();
      toast(`บันทึกร่าง "${r.project.title}" แล้ว — กด "🚀 เจนคลิป..." ในการ์ดเมื่อพร้อมได้เลย`);
      await loadAll();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Project List actions
  $('#proj-list').addEventListener('click', async (e) => {
    const runAllBtn = e.target.closest('[data-run-all]');
    if (runAllBtn) {
      if (getEffectiveJob()) {
        toast(`กำลังทำงาน "${getEffectiveJob().label}" อยู่ กรุณารอสักครู่`, 'err');
        return;
      }
      const id = runAllBtn.dataset.runAll;
      const maxCredits = Number(runAllBtn.dataset.maxCredits) || 0;
      const remSec = Number(runAllBtn.dataset.remSec) || 0;
      const msg = maxCredits > 0
        ? `ยืนยันเจนคลิปต่อเนื่อง ${remSec} วินาทีรวดเดียวจนจบ?\nเพดานเครดิตรวมสูงสุด ${maxCredits} เครดิต`
        : 'ยืนยันพากย์เสียงไทย + ฝังซับไตเติลให้เสร็จสมบูรณ์?';
      if (!confirm(msg)) return;
      try {
        const inline = collectProjInlinePayload(id);
        const r = await api(`/api/flow-factory/projects/${encodeURIComponent(id)}/run-all`, {
          method: 'POST',
          body: JSON.stringify({ ...inline, confirmedMaxCredits: maxCredits }),
        });
        if (r.alreadyDone) {
          toast('โปรเจกต์นี้เสร็จครบทุกขั้นตอนแล้ว!');
        } else {
          state.activeJob = r.activeJob || null;
          toast('เริ่มรันสายพานต่อเนื่องแล้ว — ดูความคืบหน้าสดที่แถบด้านบน');
        }
        await loadAll();
      } catch (err) {
        toast(err.message, 'err');
        await loadAll();
      }
      return;
    }
    const delBtn = e.target.closest('[data-del-proj]');
    if (delBtn) {
      if (!confirm('ลบโปรเจกต์นี้ออกจากรายการ?')) return;
      try {
        await api(`/api/flow-factory/projects/${encodeURIComponent(delBtn.dataset.delProj)}`, { method: 'DELETE' });
        toast('ลบโปรเจกต์เรียบร้อย');
        await loadAll();
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const saveBtn = e.target.closest('[data-save-proj]');
    if (saveBtn) {
      const id = saveBtn.dataset.saveProj;
      try {
        await api(`/api/flow-factory/projects/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(collectProjInlinePayload(id)),
        });
        toast('บันทึก Prompt และบทพากย์เรียบร้อย');
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const postBtn = e.target.closest('[data-post-proj]');
    if (postBtn) {
      const id = postBtn.dataset.postProj;
      const inline = collectProjInlinePayload(id);
      const payload = {
        thaiScript: inline.thaiScript,
        voice: inline.voice,
        bgmPreset: inline.bgmPreset,
        ctaText: inline.ctaText,
        burnSubtitles: inline.burnSubtitles !== undefined ? inline.burnSubtitles : true,
      };
      try {
        const r = await runBusyAction({
          kind: 'post-produce',
          targetId: id,
          label: 'กำลังพากย์เสียงไทย + ส่งเครื่องลูกข่ายมิกซ์เสียงและฝังซับไตเติล...',
          btn: postBtn,
          busyText: '⏳ กำลังพากย์ & เรนเดอร์...',
        }, () => {
          toast('กำลังพากย์เสียงไทย + ส่งเครื่องลูกข่ายมิกซ์เสียงและฝังซับไตเติล...');
          return api(`/api/flow-factory/projects/${encodeURIComponent(id)}/post-produce`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
        });
        if (!r) return;
        toast(`พากย์เสียงและฝังซับเสร็จสมบูรณ์! (ประมวลผลบน ${r.workerNode || 'worker'})`);
        await loadAll();
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const dryBtn = e.target.closest('[data-dry-run]');
    if (dryBtn) {
      const id = dryBtn.dataset.dryRun;
      try {
        const r = await runBusyAction({
          kind: 'dry-run',
          targetId: id,
          label: 'กำลังรัน Dry-Run ตรวจราคาและภาพบน Google Flow (ฟรี 0 เครดิต · ปกติ ~30–120 วิ)...',
          btn: dryBtn,
          busyText: '⏳ กำลัง Dry-Run...',
        }, () => {
          toast('กำลังรัน Dry-Run ตรวจราคาและภาพบน Google Flow (ฟรี 0 เครดิต) รอประมาณ 30–120 วิ...');
          return api(`/api/flow-factory/projects/${encodeURIComponent(id)}/dry-run`, { method: 'POST', body: '{}' });
        });
        if (!r) return;
        toast('Dry-Run ผ่านแล้ว! ตรวจสอบภาพและราคาจริงก่อนกดยืนยันเจน');
        await loadAll();
      } catch (err) {
        toast(err.message, 'err');
        await loadAll();
      }
      return;
    }
    const genBtn = e.target.closest('[data-gen-proj]');
    if (genBtn) {
      const id = genBtn.dataset.genProj;
      const cost = Number(genBtn.dataset.cost);
      if (!confirm(`ยืนยันสั่งเจนวิดีโอ Google Flow จริง? เพดานสูงสุด ${cost} เครดิต`)) return;
      try {
        const r = await runBusyAction({
          kind: 'generate',
          targetId: id,
          label: `กำลังเจนวิดีโอ Google Flow (เพดาน ${cost} เครดิต · ใช้เวลา ~2–5 นาที)...`,
          btn: genBtn,
          busyText: '⏳ กำลังเจนวิดีโอ...',
        }, () => {
          toast(`กำลังสั่งเจนวิดีโอ Google Flow (เพดาน ${cost} เครดิต · ใช้เวลา ~2–5 นาที)...`);
          return api(`/api/flow-factory/projects/${encodeURIComponent(id)}/generate`, {
            method: 'POST',
            body: JSON.stringify({ confirmedMaxCredits: cost }),
          });
        });
        if (!r) return;
        toast('เจนวิดีโอ Google Flow เสร็จสมบูรณ์!');
        await loadAll();
      } catch (err) {
        toast(err.message, 'err');
        await loadAll();
      }
      return;
    }
    const extDry = e.target.closest('[data-ext-dry]');
    if (extDry) {
      const id = extDry.dataset.extDry;
      const sec = Number(extDry.dataset.sec);
      try {
        const r = await runBusyAction({
          kind: 'extend-dry-run',
          targetId: id,
          label: `กำลังรัน Dry-Run Extend +${sec} วิ (ฟรี)...`,
          btn: extDry,
          busyText: '⏳ กำลัง Dry-Run Extend...',
        }, () => {
          toast('กำลังรัน Dry-Run Extend (ฟรี)...');
          return api(`/api/flow-factory/projects/${encodeURIComponent(id)}/extend-dry-run`, {
            method: 'POST',
            body: JSON.stringify({ durationSec: sec }),
          });
        });
        if (!r) return;
        toast('Dry-Run Extend ผ่านแล้ว!');
        await loadAll();
      } catch (err) {
        toast(err.message, 'err');
        await loadAll();
      }
      return;
    }
    const extRun = e.target.closest('[data-ext-run]');
    if (extRun) {
      const id = extRun.dataset.extRun;
      const sec = Number(extRun.dataset.sec);
      const cost = Number(extRun.dataset.cost);
      if (!confirm(`ยืนยันสั่ง Extend +${sec} วินาที? เพดานสูงสุด ${cost} เครดิต`)) return;
      try {
        const r = await runBusyAction({
          kind: 'extend',
          targetId: id,
          label: `กำลังต่อ Extend +${sec} วิ (เพดาน ${cost} เครดิต)...`,
          btn: extRun,
          busyText: '⏳ กำลังต่อ Extend...',
        }, () => {
          toast('กำลังต่อ Extend วิดีโอ...');
          return api(`/api/flow-factory/projects/${encodeURIComponent(id)}/extend`, {
            method: 'POST',
            body: JSON.stringify({ durationSec: sec, confirmedMaxCredits: cost }),
          });
        });
        if (!r) return;
        toast('ต่อ Extend เสร็จสมบูรณ์!');
        await loadAll();
      } catch (err) {
        toast(err.message, 'err');
        await loadAll();
      }
      return;
    }
    const pubBtn = e.target.closest('[data-go-publish]');
    if (pubBtn) {
      $('#pub-proj').value = pubBtn.dataset.goPublish;
      switchTab('ports');
    }
  });

  // Publish Ports actions
  $('#btn-gen-caption').addEventListener('click', async () => {
    try {
      const r = await api('/api/flow-factory/publish/caption', {
        method: 'POST',
        body: JSON.stringify({ projectId: $('#pub-proj').value, platform: $('#pub-platform').value }),
      });
      $('#pub-caption').value = r.caption;
      toast('สร้างแคปชันและแฮชแท็กเรียบร้อย');
    } catch (err) { toast(err.message, 'err'); }
  });

  async function doDispatch(mode) {
    try {
      const r = await api('/api/flow-factory/publish/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          projectId: $('#pub-proj').value,
          platform: $('#pub-platform').value,
          mode,
          caption: $('#pub-caption').value,
        }),
      });
      if (r.caption && navigator.clipboard) {
        navigator.clipboard.writeText(r.caption).catch(() => {});
      }
      $('#pub-result').innerHTML = `
        <div class="port-item" style="border-color:var(--emerald);">
          <div style="font-weight:700;color:#6ee7b7;">${esc(r.message || 'ดำเนินการเรียบร้อย')}</div>
          ${r.downloadUrl ? `<div style="margin-top:6px;"><a class="btn btn-sm btn-gold" href="${esc(r.downloadUrl)}">ดาวน์โหลดไฟล์ MP4</a> ${r.uploadUrl ? `<a class="btn btn-sm" href="${esc(r.uploadUrl)}" target="_blank">เปิดหน้าอัปโหลด ↗</a>` : ''}</div>` : ''}
        </div>
      `;
      toast(r.message || 'ส่งออกเรียบร้อย');
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  $('#btn-dispatch-kit').addEventListener('click', () => doDispatch('export_kit'));
  $('#btn-dispatch-bv').addEventListener('click', () => doDispatch('browser_vision'));
  $('#btn-dispatch-direct').addEventListener('click', () => doDispatch($('#pub-platform').value === 'webhook' ? 'webhook' : 'direct_api'));

  $('#ports-config-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-save-port]');
    if (!btn) return;
    const key = btn.dataset.savePort;
    const enabled = !!document.querySelector(`[data-port-enabled="${key}"]`)?.checked;
    const accountHandle = document.querySelector(`[data-port-handle="${key}"]`)?.value || '';
    const defaultHashtags = document.querySelector(`[data-port-tags="${key}"]`)?.value || '';
    const webhookUrl = document.querySelector(`[data-port-whurl="${key}"]`)?.value;
    const webhookSecret = document.querySelector(`[data-port-whsec="${key}"]`)?.value;
    try {
      await api('/api/flow-factory/ports', {
        method: 'POST',
        body: JSON.stringify({ key, enabled, accountHandle, defaultHashtags, webhookUrl, webhookSecret }),
      });
      toast(`บันทึกพอร์ต ${key} เรียบร้อย`);
      await loadAll();
    } catch (err) { toast(err.message, 'err'); }
  });

  const cancelBtn = $('#btn-cancel-job');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', async () => {
      const job = getEffectiveJob();
      if (!job) return;
      if ((job.kind === 'generate' || job.kind === 'extend') && !confirm('งานนี้กำลังสั่งเจนวิดีโออยู่ หากกดส่งคำสั่งไปแล้ว Google Flow อาจหักเครดิตไปแล้ว ต้องการยกเลิกการรอในหน้านี้หรือไม่?')) {
        return;
      }
      try {
        await api('/api/flow-factory/jobs/cancel', { method: 'POST', body: '{}' });
        state.pendingJob = null;
        state.activeJob = null;
        toast('ยกเลิกงานที่ค้างแล้ว — สามารถกดใช้งานต่อได้เลย');
        await loadAll();
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  }

  // Boot
  loadAll();
  setInterval(() => {
    if (getEffectiveJob()) pollStatus();
  }, 2500);
  setInterval(() => {
    if (getEffectiveJob()) updateActiveBanner();
  }, 1000);
})();
