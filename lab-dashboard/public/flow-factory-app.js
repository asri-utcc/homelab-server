'use strict';

(function () {
  const state = {
    characters: [],
    products: [],
    projects: [],
    ports: [],
    credits: null,
    activeJob: null,
    charFilter: 'all',
    selectedDur: 20,
    inspectCharId: null,
    selectedCharForStudio: '',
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

    const banner = $('#active-job-banner');
    if (state.activeJob) {
      banner.classList.remove('hidden');
      $('#active-job-text').textContent = state.activeJob.label;
    } else {
      banner.classList.add('hidden');
    }

    renderCharacters();
    renderProducts();
    renderStudioSelectors();
    renderProjects();
    renderPorts();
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

  async function triggerGenerateSheets(charId, which) {
    try {
      toast('เริ่มเจนแผ่นล็อกหน้าด้วย Nano Banana 3 (ฟรี 0 เครดิต) รอประมาณ 30–60 วิ...');
      const r = await api(`/api/flow-factory/characters/${encodeURIComponent(charId)}/generate-sheets`, {
        method: 'POST',
        body: JSON.stringify({ which }),
      });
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
  function renderStudioSelectors() {
    const charSel = $('#proj-char');
    const prodSel = $('#proj-prod');
    const prevChar = state.selectedCharForStudio || charSel.value;
    const prevProd = state.selectedProdForStudio || prodSel.value;

    charSel.innerHTML = '<option value="">-- ไม่ล็อกตัวละคร (ใช้ตาม Prompt) --</option>' +
      state.characters.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.categoryLabel)})${c.ready ? ' ✓ พร้อมใช้' : ''}</option>`).join('');
    if (prevChar) charSel.value = prevChar;

    prodSel.innerHTML = '<option value="">-- ไม่แนบรูปสินค้า --</option>' +
      state.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.cleanRefUrl ? ' ✓ คลีนแล้ว' : ''}</option>`).join('');
    if (prevProd) prodSel.value = prevProd;
  }

  function renderProjects() {
    const wrap = $('#proj-list');
    if (!state.projects.length) {
      wrap.innerHTML = '<div class="card" style="color:var(--text-muted);">ยังไม่มีโปรเจกต์คลิป Flow — เลือกตัวละครและสินค้าทางซ้ายแล้วกดสร้างโปรเจกต์ได้เลย</div>';
      return;
    }

    wrap.innerHTML = state.projects.map((p) => {
      const dryCost = p.dryRun && p.dryRun.liveCost != null ? p.dryRun.liveCost : null;
      const canGen = !!(p.dryRun && p.dryRun.ok);
      const nextExtSec = p.extendPlan && p.extendPlan[p.extendStepDone || 0];
      const extDryCost = p.extendDryRun && p.extendDryRun.liveCost != null ? p.extendDryRun.liveCost : null;

      return `
        <div class="proj-card">
          <div class="proj-head">
            <div>
              <div style="font-size:15px;font-weight:700;">${esc(p.title)}</div>
              <div style="font-size:12px;color:var(--text-muted);">
                ตัวละคร: <b>${esc(p.characterName || '-')}</b> · สินค้า: <b>${esc(p.productName || '-')}</b> · เป้าหมาย <span class="mono">${p.durationSec}s</span> · ใช้ไปแล้ว <span class="mono" style="color:var(--gold);">${p.creditsSpent || 0} cr</span>
              </div>
            </div>
            <span class="proj-badge ${p.rawVideoUrl ? 'ok' : (canGen ? 'warn' : '')}">${esc(p.status)}</span>
          </div>

          <div class="field" style="margin-bottom:8px;">
            <label>Flow Video Prompt (English)</label>
            <textarea class="textarea mono" rows="3" style="font-size:11.5px;" data-proj-prompt="${esc(p.id)}">${esc(p.basePrompt)}</textarea>
          </div>

          ${p.dryRun ? `
            <div style="font-size:12px;padding:8px 10px;border-radius:6px;background:var(--gold-soft);color:#fde68a;margin-bottom:8px;">
              Dry-Run ล่าสุด: <b>${esc(p.dryRun.settingsChip || `${p.baseSec}s ${p.resolution}`)}</b> · แนบ Ref: <b>${p.dryRun.refsAttached}</b> · ราคาจริง: <b class="mono">${dryCost} เครดิต</b>
            </div>
          ` : ''}

          <div class="proj-pipeline">
            <button type="button" class="btn btn-sm" data-save-proj="${esc(p.id)}">บันทึก Prompt</button>
            <button type="button" class="btn btn-sm btn-gold" data-dry-run="${esc(p.id)}">1) Dry-Run เช็กราคา (ฟรี)</button>
            <button type="button" class="btn btn-sm btn-coral" data-gen-proj="${esc(p.id)}" data-cost="${dryCost || ''}" ${canGen ? '' : 'disabled'}>
              2) ยืนยันเจนจริง${dryCost != null ? ` (${dryCost} cr)` : ''}
            </button>
            ${p.flowProjectUrl && nextExtSec ? `
              <button type="button" class="btn btn-sm" data-ext-dry="${esc(p.id)}" data-sec="${nextExtSec}">3) Dry-Run Extend +${nextExtSec}วิ</button>
              ${extDryCost != null ? `<button type="button" class="btn btn-sm btn-emerald" data-ext-run="${esc(p.id)}" data-sec="${nextExtSec}" data-cost="${extDryCost}">ยืนยัน Extend +${nextExtSec}วิ (${extDryCost} cr)</button>` : ''}
            ` : ''}
            ${p.rawVideoUrl ? `<button type="button" class="btn btn-sm btn-emerald" data-go-publish="${esc(p.id)}">ส่งออก TikTok / Shopee →</button>` : ''}
          </div>

          ${(p.preflightUrl || p.rawVideoUrl) ? `
            <div class="proj-media-row">
              ${p.rawVideoUrl ? `
                <div class="proj-video-wrap">
                  <video controls playsinline src="${esc(p.rawVideoUrl)}"></video>
                  <div style="margin-top:6px;display:flex;gap:8px;">
                    <a class="btn btn-sm" href="${esc(p.rawVideoUrl)}?download=1">ดาวน์โหลด MP4</a>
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

  $('#btn-refresh-credits').addEventListener('click', async () => {
    try {
      toast('กำลังเช็กยอดเครดิต Google Flow ล่าสุด (ฟรี)...');
      const r = await api('/api/flow-factory/credits/refresh', { method: 'POST', body: '{}' });
      state.credits = r.credits;
      renderAll();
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
  $('#mi-regen-both').addEventListener('click', () => state.inspectCharId && triggerGenerateSheets(state.inspectCharId, 'both'));
  $('#mi-regen-face').addEventListener('click', () => state.inspectCharId && triggerGenerateSheets(state.inspectCharId, 'face'));
  $('#mi-regen-body').addEventListener('click', () => state.inspectCharId && triggerGenerateSheets(state.inspectCharId, 'body'));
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
        toast('กำลังคลีนพื้นหลังขาวด้วย Nano Banana 3 (ฟรี 0 เครดิต)...');
        await api(`/api/flow-factory/products/${encodeURIComponent(cleanBtn.dataset.cleanProd)}/clean-ref`, { method: 'POST', body: '{}' });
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

  // Duration selector
  $('#proj-dur-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.dur-opt');
    if (!btn) return;
    state.selectedDur = Number(btn.dataset.dur);
    $$('#proj-dur-grid .dur-opt').forEach((b) => b.classList.toggle('is-active', b === btn));
  });

  // Create Project
  $('#btn-create-project').addEventListener('click', async () => {
    try {
      const r = await api('/api/flow-factory/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: $('#proj-title').value,
          characterId: $('#proj-char').value || null,
          productId: $('#proj-prod').value || null,
          durationSec: state.selectedDur,
          sceneSetting: $('#proj-setting').value,
          hookIdea: $('#proj-hook').value,
        }),
      });
      $('#proj-title').value = '';
      toast(`สร้างโปรเจกต์ "${r.project.title}" แล้ว — กด Dry-Run เพื่อเช็กราคาจริงได้เลย`);
      await loadAll();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Project List actions
  $('#proj-list').addEventListener('click', async (e) => {
    const saveBtn = e.target.closest('[data-save-proj]');
    if (saveBtn) {
      const id = saveBtn.dataset.saveProj;
      const ta = document.querySelector(`[data-proj-prompt="${id}"]`);
      try {
        await api(`/api/flow-factory/projects/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ basePrompt: ta ? ta.value : '' }),
        });
        toast('บันทึก Prompt เรียบร้อย');
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const dryBtn = e.target.closest('[data-dry-run]');
    if (dryBtn) {
      try {
        toast('กำลังรัน Dry-Run ตรวจราคาและภาพบน Google Flow (ฟรี 0 เครดิต)...');
        await api(`/api/flow-factory/projects/${encodeURIComponent(dryBtn.dataset.dryRun)}/dry-run`, { method: 'POST', body: '{}' });
        toast('Dry-Run ผ่านแล้ว! ตรวจสอบภาพและราคาจริงก่อนกดยืนยันเจน');
        await loadAll();
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const genBtn = e.target.closest('[data-gen-proj]');
    if (genBtn) {
      const cost = Number(genBtn.dataset.cost);
      if (!confirm(`ยืนยันสั่งเจนวิดีโอ Google Flow จริง? เพดานสูงสุด ${cost} เครดิต`)) return;
      try {
        toast(`กำลังสั่งเจนวิดีโอ Google Flow (เพดาน ${cost} เครดิต · ใช้เวลา ~2–5 นาที)...`);
        await api(`/api/flow-factory/projects/${encodeURIComponent(genBtn.dataset.genProj)}/generate`, {
          method: 'POST',
          body: JSON.stringify({ confirmedMaxCredits: cost }),
        });
        toast('เจนวิดีโอ Google Flow เสร็จสมบูรณ์!');
        await loadAll();
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const extDry = e.target.closest('[data-ext-dry]');
    if (extDry) {
      try {
        toast('กำลังรัน Dry-Run Extend (ฟรี)...');
        await api(`/api/flow-factory/projects/${encodeURIComponent(extDry.dataset.extDry)}/extend-dry-run`, {
          method: 'POST',
          body: JSON.stringify({ durationSec: Number(extDry.dataset.sec) }),
        });
        toast('Dry-Run Extend ผ่านแล้ว!');
        await loadAll();
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const extRun = e.target.closest('[data-ext-run]');
    if (extRun) {
      const cost = Number(extRun.dataset.cost);
      if (!confirm(`ยืนยันสั่ง Extend +${extRun.dataset.sec} วินาที? เพดานสูงสุด ${cost} เครดิต`)) return;
      try {
        toast('กำลังต่อ Extend วิดีโอ...');
        await api(`/api/flow-factory/projects/${encodeURIComponent(extRun.dataset.extRun)}/extend`, {
          method: 'POST',
          body: JSON.stringify({ durationSec: Number(extRun.dataset.sec), confirmedMaxCredits: cost }),
        });
        toast('ต่อ Extend เสร็จสมบูรณ์!');
        await loadAll();
      } catch (err) { toast(err.message, 'err'); }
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

  // Boot
  loadAll();
  setInterval(() => {
    if (state.activeJob) loadAll();
  }, 6000);
})();
