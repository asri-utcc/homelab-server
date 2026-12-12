'use strict';

window.BrightSpeakGameCatalog = (function () {
  const LS_CHECKED = 'bs_admin_checked_games_v1';

  let catalogData = null;
  let state = {
    subject: 'all',     // 'all' | 'english' | 'math'
    category: 'all',
    level: 'all',
    checkedFilter: 'all', // 'all' | 'unchecked' | 'checked'
    query: '',
    viewMode: 'cards',  // 'cards' | 'table'
    activeInspectorId: null,
    activeInspectorPhase: 'main',
    sandboxGame: null,
    sandboxLevel: null,
    sandboxLang: 'th',
    checkedSet: loadCheckedSet()
  };

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  async function api(url, opts = {}) {
    const res = await fetch(`${apiBase()}${url}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function loadCheckedSet() {
    try {
      const raw = localStorage.getItem(LS_CHECKED);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (_) {
      return new Set();
    }
  }

  function saveCheckedSet() {
    try {
      localStorage.setItem(LS_CHECKED, JSON.stringify([...state.checkedSet]));
    } catch (_) {}
  }

  function toggleChecked(gameId) {
    if (state.checkedSet.has(gameId)) state.checkedSet.delete(gameId);
    else state.checkedSet.add(gameId);
    saveCheckedSet();
  }

  function notifyToast(msg) {
    if (window.BrightSpeakApp && typeof window.BrightSpeakApp.toast === 'function') {
      window.BrightSpeakApp.toast(msg);
    }
  }

  function filteredGames() {
    if (!catalogData) return [];
    const q = state.query.trim().toLowerCase();
    return catalogData.games.filter((g) => {
      if (state.subject !== 'all' && g.subject !== state.subject) return false;
      if (state.category !== 'all') {
        const matchCat = g.subject === 'english'
          ? g.categoryTh === state.category
          : g.category === state.category || g.categoryTh.includes(state.category);
        if (!matchCat) return false;
      }
      if (state.level !== 'all') {
        const lv = Number(state.level);
        if (g.subject === 'math') {
          const hasLv = g.skills.some((s) => s.level === lv);
          if (!hasLv && !(lv >= g.minLevel && lv <= g.maxLevel)) return false;
        } else if (!(lv >= g.minLevel && lv <= g.maxLevel)) {
          return false;
        }
      }
      if (state.checkedFilter === 'checked' && !state.checkedSet.has(g.id)) return false;
      if (state.checkedFilter === 'unchecked' && state.checkedSet.has(g.id)) return false;
      if (q) {
        const hay = [
          g.id, g.name, g.nameTh, g.skill, g.category, g.categoryTh,
          g.summaryTh, g.studentSeesTh, g.mechanic, g.levelRangeLabel,
          ...(g.skills || []).map((s) => `${s.levelCode} ${s.grade} ${s.titleTh} ${s.std}`)
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderLevelOptions() {
    if (!catalogData) return '<option value="all">ทุกระดับชั้น</option>';
    const opts = ['<option value="all">🎯 ทุกระดับชั้น</option>'];
    if (state.subject === 'english') {
      const en = catalogData.subjects.find((s) => s.id === 'english');
      (en ? en.levels : []).forEach((lv) => {
        opts.push(`<option value="${lv.level}" ${String(state.level) === String(lv.level) ? 'selected' : ''}>Lv.${lv.level} · ${esc(lv.code)} (${esc(lv.thaiGrade)})</option>`);
      });
    } else if (state.subject === 'math') {
      const ma = catalogData.subjects.find((s) => s.id === 'math');
      (ma ? ma.levels : []).forEach((lv) => {
        opts.push(`<option value="${lv.level}" ${String(state.level) === String(lv.level) ? 'selected' : ''}>${esc(lv.code)} · ${esc(lv.grade)} (${esc(lv.ages)} ปี)</option>`);
      });
    }
    return opts.join('');
  }

  function renderCategoryChips() {
    if (!catalogData || state.subject === 'all') return '';
    const sub = catalogData.subjects.find((s) => s.id === state.subject);
    if (!sub || !sub.categories.length) return '';
    const chips = [
      `<button type="button" class="gcat-chip ${state.category === 'all' ? 'active' : ''}" data-gcat-cat="all">ทั้งหมด (${sub.totalGames})</button>`
    ];
    sub.categories.forEach((c) => {
      chips.push(`<button type="button" class="gcat-chip ${state.category === c.label ? 'active' : ''}" data-gcat-cat="${esc(c.label)}">${esc(c.label)} <span>${c.count}</span></button>`);
    });
    return `<div class="gcat-cat-strip">${chips.join('')}</div>`;
  }

  function renderSubjectAtlas() {
    const en = catalogData.subjects.find((s) => s.id === 'english');
    const ma = catalogData.subjects.find((s) => s.id === 'math');
    const total = catalogData.totalGames;
    const checkedTotal = catalogData.games.filter((g) => state.checkedSet.has(g.id)).length;
    const checkedEn = catalogData.games.filter((g) => g.subject === 'english' && state.checkedSet.has(g.id)).length;
    const checkedMa = catalogData.games.filter((g) => g.subject === 'math' && state.checkedSet.has(g.id)).length;

    return `
      <div class="gcat-atlas">
        <button type="button" class="gcat-subject-card ${state.subject === 'all' ? 'active' : ''}" data-gcat-sub="all">
          <div class="gcat-sub-top">
            <span class="gcat-sub-ico">📚</span>
            <span class="gcat-sub-count">${total} เกม</span>
          </div>
          <div class="gcat-sub-title">ทุกวิชาใน BrightSpeak</div>
          <div class="gcat-sub-meta">2 วิชาหลัก · ตรวจแล้ว ${checkedTotal}/${total}</div>
        </button>

        <button type="button" class="gcat-subject-card english ${state.subject === 'english' ? 'active' : ''}" data-gcat-sub="english">
          <div class="gcat-sub-top">
            <span class="gcat-sub-ico">🗣️</span>
            <span class="gcat-sub-count">${en.totalGames} รูปแบบ</span>
          </div>
          <div class="gcat-sub-title">ภาษาอังกฤษ (English)</div>
          <div class="gcat-sub-meta">${en.interactiveGames} เกมโต้ตอบ + คาราโอเกะ + วิดีโอ · ${en.contentStats.objects}+ คำศัพท์ · ตรวจแล้ว ${checkedEn}/${en.totalGames}</div>
        </button>

        <button type="button" class="gcat-subject-card math ${state.subject === 'math' ? 'active' : ''}" data-gcat-sub="math">
          <div class="gcat-sub-top">
            <span class="gcat-sub-ico">🔢</span>
            <span class="gcat-sub-count">${ma.totalGames} รูปแบบ</span>
          </div>
          <div class="gcat-sub-title">คณิตศาสตร์ (Math สสวท.)</div>
          <div class="gcat-sub-meta">ครอบคลุม ${ma.totalSkills} ทักษะ (M0–M8 อ.1–ป.6) · ตรวจแล้ว ${checkedMa}/${ma.totalGames}</div>
        </button>
      </div>
    `;
  }

  function renderGameCard(g) {
    const isChecked = state.checkedSet.has(g.id);
    const imgSrc = g.screenshotUrl ? `${apiBase()}/${g.screenshotUrl}?v=25` : '';
    const quizSrc = g.screenshotQuizUrl ? `${apiBase()}/${g.screenshotQuizUrl}?v=25` : '';
    const subCls = g.subject === 'math' ? 'math' : 'english';
    const stepsPreview = (g.howToPlayTh || []).slice(0, 2).map((s, i) => `<li>${i + 1}. ${esc(s)}</li>`).join('');

    return `
      <article class="gcat-card ${isChecked ? 'is-checked' : ''}" data-game-card="${esc(g.id)}">
        <div class="gcat-card-topbar">
          <div class="gcat-card-topbar-left">
            <span class="gcat-pill ${subCls}">${esc(g.subjectEmoji)} ${esc(g.subjectLabelTh)} #${String(g.order).padStart(2, '0')}</span>
            <span class="gcat-pill neutral">${esc(g.categoryTh)}</span>
          </div>
          <span class="gcat-pill level">${esc(g.levelRangeLabel)}</span>
        </div>
        <div class="gcat-shot-wrap">
          ${imgSrc
            ? `<img class="gcat-shot-img" src="${esc(imgSrc)}" data-main-src="${esc(imgSrc)}" ${quizSrc ? `data-quiz-src="${esc(quizSrc)}"` : ''} alt="ตัวอย่างหน้าจอเกม ${esc(g.nameTh)}" loading="lazy" data-open-inspector="${esc(g.id)}" />`
            : `<div class="gcat-shot-empty" data-open-inspector="${esc(g.id)}"><span>${esc(g.emoji)}</span><small>ยังไม่มีภาพตัวอย่าง</small></div>`}
          ${quizSrc ? `
            <div class="gcat-phase-switch" role="group" aria-label="สลับภาพระยะสอนและสุ่มถาม">
              <button type="button" class="gcat-phase-btn active" data-card-phase="main" data-card-id="${esc(g.id)}">1. สอนคำศัพท์</button>
              <button type="button" class="gcat-phase-btn" data-card-phase="quiz" data-card-id="${esc(g.id)}">2. สุ่มถาม</button>
            </div>
          ` : ''}
        </div>

        <div class="gcat-card-body">
          <div class="gcat-card-head">
            <div class="gcat-card-title-row">
              <span class="gcat-card-emoji">${esc(g.emoji)}</span>
              <div style="min-width:0">
                <h3 class="gcat-card-title">${esc(g.nameTh)}</h3>
                <div class="gcat-card-en">${esc(g.name)} · <code>${esc(g.id)}</code></div>
              </div>
            </div>
          </div>

          <div class="gcat-mech-row">
            <span class="gcat-mech-tag">🧩 ${esc(g.mechanic)}</span>
            ${g.subject === 'math' && g.skills.length ? `<span class="gcat-mech-tag math">📚 ${g.skills.length} ทักษะย่อย</span>` : ''}
          </div>

          <p class="gcat-summary">${esc(g.summaryTh)}</p>

          <div class="gcat-info-box">
            <div class="gcat-info-lbl">👀 หน้าตาที่นักเรียนจะเจอ</div>
            <div class="gcat-info-txt">${esc(g.studentSeesTh)}</div>
          </div>

          ${stepsPreview ? `
            <div class="gcat-steps-preview">
              <div class="gcat-info-lbl">🕹️ วิธีเล่นย่อ</div>
              <ul>${stepsPreview}</ul>
            </div>
          ` : ''}

          <div class="gcat-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-open-inspector="${esc(g.id)}">📖 วิธีเล่น &amp; จุดตรวจ</button>
            <button type="button" class="btn btn-gold btn-sm" data-open-sandbox="${esc(g.id)}">▶️ ทดลองเล่นจริง</button>
            <button type="button" class="gcat-check-btn ${isChecked ? 'checked' : ''}" data-toggle-check="${esc(g.id)}" title="ทำเครื่องหมายว่าแอดมินตรวจเกมนี้แล้ว">
              ${isChecked ? '✅ ตรวจแล้ว' : '☐ ตรวจแล้ว'}
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function renderTableView(games) {
    if (!games.length) {
      return '<div class="card gcat-empty">ไม่พบเกมที่ตรงกับตัวกรอง ลองล้างคำค้นหาหรือเปลี่ยนวิชาดูนะคะ</div>';
    }
    const rows = games.map((g) => {
      const isChecked = state.checkedSet.has(g.id);
      const thumb = g.screenshotUrl
        ? `<img class="gcat-tbl-thumb" src="${esc(apiBase() + '/' + g.screenshotUrl + '?v=25')}" alt="" loading="lazy" data-open-inspector="${esc(g.id)}" />`
        : `<span class="gcat-tbl-emo">${esc(g.emoji)}</span>`;
      return `
        <tr class="${isChecked ? 'is-checked' : ''}">
          <td class="gcat-tbl-check">
            <button type="button" class="gcat-check-btn compact ${isChecked ? 'checked' : ''}" data-toggle-check="${esc(g.id)}">${isChecked ? '✅' : '☐'}</button>
          </td>
          <td>${thumb}</td>
          <td>
            <div class="gcat-tbl-name"><b>${esc(g.emoji)} ${esc(g.nameTh)}</b></div>
            <div class="muted text-xs">${esc(g.name)} · <code>${esc(g.id)}</code></div>
          </td>
          <td><span class="gcat-pill ${g.subject === 'math' ? 'math' : 'english'}">${esc(g.subjectLabelTh)}</span></td>
          <td><span class="gcat-pill neutral">${esc(g.categoryTh)}</span></td>
          <td><span class="gcat-pill level">${esc(g.levelRangeLabel)}</span></td>
          <td class="text-xs">${esc(g.mechanic)}</td>
          <td class="gcat-tbl-actions">
            <button type="button" class="btn btn-secondary btn-xs" data-open-inspector="${esc(g.id)}">📖 คู่มือ</button>
            <button type="button" class="btn btn-gold btn-xs" data-open-sandbox="${esc(g.id)}">▶️ เล่น</button>
          </td>
        </tr>
      `;
    }).join('');

    return `
      <div class="card gcat-table-card">
        <div class="gcat-table-scroll">
          <table class="gcat-table">
            <thead>
              <tr>
                <th>ตรวจ</th>
                <th>ภาพ</th>
                <th>ชื่อเกม</th>
                <th>วิชา</th>
                <th>หมวดหมู่</th>
                <th>ระดับชั้น</th>
                <th>รูปแบบการเล่น</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderMain() {
    const root = document.getElementById('games-catalog-root');
    if (!root || !catalogData) return;

    const games = filteredGames();
    const totalChecked = catalogData.games.filter((g) => state.checkedSet.has(g.id)).length;
    const pctChecked = catalogData.totalGames ? Math.round((totalChecked / catalogData.totalGames) * 100) : 0;

    root.innerHTML = `
      <div class="gcat-header-card card">
        <div class="gcat-header-top">
          <div>
            <h2 class="portal-sec-title">🎮 คลังเกมการเรียนรู้ &amp; คู่มือตรวจสอบสำหรับแอดมิน</h2>
            <p class="muted text-sm mt-xs">ดูภาพแคปหน้าจอจริงของทุกเกมที่นักเรียนเจอ พร้อมขั้นตอนการเล่น บทบาทครู AI และกดทดลองเล่นจริงได้ทันที</p>
          </div>
          <div class="gcat-qa-box">
            <div class="gcat-qa-row">
              <span>ความคืบหน้าการตรวจงาน</span>
              <b>${totalChecked} / ${catalogData.totalGames} เกม (${pctChecked}%)</b>
            </div>
            <div class="gcat-qa-track"><div class="gcat-qa-fill" style="width:${pctChecked}%"></div></div>
          </div>
        </div>
        ${renderSubjectAtlas()}
      </div>

      <div class="gcat-toolbar card">
        <div class="gcat-toolbar-row">
          <div class="gcat-search-wrap">
            <input id="gcat-search-inp" type="search" value="${esc(state.query)}" placeholder="ค้นหาชื่อเกม, คำศัพท์, ทักษะ เช่น โฟนิกส์, เศษส่วน, บิงโก..." autocomplete="off" data-lpignore="true" readonly class="inp inp-sm" />
          </div>
          ${state.subject !== 'all' ? `
            <select id="gcat-level-sel" class="inp inp-sm gcat-sel">${renderLevelOptions()}</select>
          ` : ''}
          <select id="gcat-checked-sel" class="inp inp-sm gcat-sel">
            <option value="all" ${state.checkedFilter === 'all' ? 'selected' : ''}>📋 สถานะตรวจ: ทั้งหมด</option>
            <option value="unchecked" ${state.checkedFilter === 'unchecked' ? 'selected' : ''}>☐ ยังไม่ตรวจ</option>
            <option value="checked" ${state.checkedFilter === 'checked' ? 'selected' : ''}>✅ ตรวจแล้ว</option>
          </select>
          <div class="seg-toggle" role="tablist">
            <button type="button" class="seg-btn ${state.viewMode === 'cards' ? 'active' : ''}" data-gcat-view="cards">🖼️ การ์ดพร้อมภาพ</button>
            <button type="button" class="seg-btn ${state.viewMode === 'table' ? 'active' : ''}" data-gcat-view="table">📋 ตารางสรุป</button>
          </div>
        </div>
        ${renderCategoryChips()}
        <div class="gcat-result-bar">
          <span>แสดง <b>${games.length}</b> จากทั้งหมด ${catalogData.totalGames} เกม</span>
          ${(state.subject !== 'all' || state.category !== 'all' || state.level !== 'all' || state.checkedFilter !== 'all' || state.query)
            ? '<button type="button" id="gcat-reset-filters" class="link-btn text-xs">↺ ล้างตัวกรองทั้งหมด</button>'
            : ''}
        </div>
      </div>

      ${state.viewMode === 'table'
        ? renderTableView(games)
        : (games.length
          ? `<div class="gcat-grid">${games.map(renderGameCard).join('')}</div>`
          : '<div class="card gcat-empty">ไม่พบเกมที่ตรงกับตัวกรอง ลองล้างคำค้นหาหรือเปลี่ยนวิชาดูนะคะ</div>')}
    `;

    bindMainEvents(root);
  }

  function bindMainEvents(root) {
    // Subject atlas switcher
    root.querySelectorAll('[data-gcat-sub]').forEach((btn) => {
      btn.onclick = () => {
        state.subject = btn.dataset.gcatSub;
        state.category = 'all';
        state.level = 'all';
        renderMain();
      };
    });

    // Category filter chips
    root.querySelectorAll('[data-gcat-cat]').forEach((btn) => {
      btn.onclick = () => {
        state.category = btn.dataset.gcatCat;
        renderMain();
      };
    });

    // View mode switch
    root.querySelectorAll('[data-gcat-view]').forEach((btn) => {
      btn.onclick = () => {
        state.viewMode = btn.dataset.gcatView;
        renderMain();
      };
    });

    // Search input (anti-autofill: readonly until focus)
    const searchInp = root.querySelector('#gcat-search-inp');
    if (searchInp) {
      searchInp.addEventListener('focus', () => searchInp.removeAttribute('readonly'), { once: true });
      searchInp.addEventListener('input', () => {
        state.query = searchInp.value;
        const pos = searchInp.selectionStart;
        renderMain();
        const nextInp = document.getElementById('gcat-search-inp');
        if (nextInp) {
          nextInp.removeAttribute('readonly');
          nextInp.focus();
          try { nextInp.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    const levelSel = root.querySelector('#gcat-level-sel');
    if (levelSel) {
      levelSel.onchange = () => {
        state.level = levelSel.value;
        renderMain();
      };
    }

    const chkSel = root.querySelector('#gcat-checked-sel');
    if (chkSel) {
      chkSel.onchange = () => {
        state.checkedFilter = chkSel.value;
        renderMain();
      };
    }

    const resetBtn = root.querySelector('#gcat-reset-filters');
    if (resetBtn) {
      resetBtn.onclick = () => {
        state.subject = 'all';
        state.category = 'all';
        state.level = 'all';
        state.checkedFilter = 'all';
        state.query = '';
        renderMain();
      };
    }

    // 2-phase screenshot toggle right on the card
    root.querySelectorAll('[data-card-phase]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.cardId;
        const phase = btn.dataset.cardPhase;
        const card = root.querySelector(`[data-game-card="${id}"]`);
        if (!card) return;
        const img = card.querySelector('.gcat-shot-img');
        if (img) img.src = phase === 'quiz' ? img.dataset.quizSrc : img.dataset.mainSrc;
        card.querySelectorAll('[data-card-phase]').forEach((b) => b.classList.toggle('active', b === btn));
      };
    });

    // Open inspector
    root.querySelectorAll('[data-open-inspector]').forEach((el) => {
      el.onclick = () => openInspector(el.dataset.openInspector);
    });

    // Open live sandbox
    root.querySelectorAll('[data-open-sandbox]').forEach((el) => {
      el.onclick = () => openSandbox(el.dataset.openSandbox);
    });

    // Toggle checked QA status
    root.querySelectorAll('[data-toggle-check]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        toggleChecked(btn.dataset.toggleCheck);
        renderMain();
      };
    });
  }

  // ==================== INSPECTOR MODAL (FULL GUIDE + SCREENSHOTS + SKILLS) ====================
  function openInspector(gameId) {
    if (!catalogData) return;
    const list = filteredGames();
    const g = catalogData.games.find((x) => x.id === gameId);
    if (!g) return;
    state.activeInspectorId = g.id;
    state.activeInspectorPhase = 'main';

    const idx = list.findIndex((x) => x.id === g.id);
    const prevGame = idx > 0 ? list[idx - 1] : null;
    const nextGame = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
    const isChecked = state.checkedSet.has(g.id);

    const titleEl = document.getElementById('ginsp-title');
    const subEl = document.getElementById('ginsp-sub');
    const bodyEl = document.getElementById('ginsp-body');
    if (!bodyEl) return;

    if (titleEl) titleEl.textContent = `${g.emoji} ${g.nameTh}`;
    if (subEl) subEl.textContent = `${g.name} · ${g.subjectLabelTh} · ${g.levelRangeLabel} · รหัส: ${g.id}`;

    const imgMain = g.screenshotUrl ? `${apiBase()}/${g.screenshotUrl}?v=25` : '';
    const imgQuiz = g.screenshotQuizUrl ? `${apiBase()}/${g.screenshotQuizUrl}?v=25` : '';

    const skillsHtml = g.skills && g.skills.length ? `
      <div class="ginsp-section">
        <h4>📚 ทักษะตามหลักสูตร สสวท. ที่เกมนี้ครอบคลุม (${g.skills.length} ทักษะ)</h4>
        <div class="gcat-table-scroll">
          <table class="gcat-table compact">
            <thead>
              <tr><th>ระดับ</th><th>ชั้นเรียน</th><th>ทักษะที่ฝึก</th><th>สาระ</th><th>ตัวชี้วัด</th></tr>
            </thead>
            <tbody>
              ${g.skills.map((s) => `
                <tr>
                  <td><span class="gcat-pill level">${esc(s.levelCode)}</span></td>
                  <td>${esc(s.grade)}</td>
                  <td><b>${esc(s.titleTh)}</b> <span class="muted text-xs">(${esc(s.titleEn)})</span></td>
                  <td class="text-xs">${esc(s.strandTh)}</td>
                  <td class="text-xs muted">${esc(s.std)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : '';

    bodyEl.innerHTML = `
      <div class="ginsp-hero-shot">
        ${imgQuiz ? `
          <div class="ginsp-phase-tabs">
            <button type="button" class="ginsp-phase-tab active" data-insp-phase="main">📸 ระยะที่ 1: สอนคำศัพท์ก่อน</button>
            <button type="button" class="ginsp-phase-tab" data-insp-phase="quiz">🎲 ระยะที่ 2: สุ่มสลับตำแหน่งถาม</button>
          </div>
        ` : ''}
        ${imgMain
          ? `<a href="${esc(imgMain)}" target="_blank" rel="noopener" id="ginsp-img-link" title="คลิกเพื่อเปิดภาพขนาดเต็มในแท็บใหม่"><img id="ginsp-main-img" class="ginsp-shot" src="${esc(imgMain)}" alt="${esc(g.nameTh)}" /></a>`
          : '<div class="gcat-shot-empty">ยังไม่มีภาพตัวอย่าง</div>'}
        <div class="ginsp-meta-strip">
          <span class="gcat-pill ${g.subject === 'math' ? 'math' : 'english'}">${esc(g.subjectEmoji)} ${esc(g.subjectLabelTh)}</span>
          <span class="gcat-pill neutral">${esc(g.categoryTh)}</span>
          <span class="gcat-pill level">${esc(g.levelRangeLabel)}</span>
          <span class="gcat-mech-tag">🧩 ${esc(g.mechanic)}</span>
        </div>
      </div>

      <div class="ginsp-grid">
        <div class="ginsp-section">
          <h4>👀 หน้าตาที่นักเรียนจะเจอในห้องเรียน</h4>
          <p>${esc(g.studentSeesTh)}</p>
          <p class="muted text-xs mt-xs">เป้าหมายทักษะ: ${esc(g.skill)}</p>
        </div>

        <div class="ginsp-section">
          <h4>🕹️ วิธีการเล่นทีละขั้นตอน</h4>
          <ol class="ginsp-steps">
            ${(g.howToPlayTh || []).map((st) => `<li>${esc(st)}</li>`).join('')}
          </ol>
        </div>

        <div class="ginsp-section teacher">
          <h4>👩‍🏫 บทบาทของคุณครู AI ในเกมนี้</h4>
          <p>${esc(g.teacherRoleTh)}</p>
        </div>

        <div class="ginsp-section admin-qa">
          <h4>✅ จุดที่แอดมินควรตรวจสอบ</h4>
          <ul class="ginsp-checks">
            ${(g.adminCheckpointsTh || []).map((c) => `<li>${esc(c)}</li>`).join('')}
          </ul>
        </div>
      </div>

      ${skillsHtml}

      <div class="ginsp-footer">
        <div class="row gap-xs">
          <button type="button" class="btn btn-ghost btn-sm" id="ginsp-prev" ${prevGame ? '' : 'disabled'}>◀ เกมก่อนหน้า</button>
          <button type="button" class="btn btn-ghost btn-sm" id="ginsp-next" ${nextGame ? '' : 'disabled'}>เกมถัดไป ▶</button>
        </div>
        <div class="row gap-xs">
          <button type="button" class="gcat-check-btn ${isChecked ? 'checked' : ''}" id="ginsp-check-btn">
            ${isChecked ? '✅ ตรวจเกมนี้แล้ว' : '☐ ทำเครื่องหมายว่าตรวจแล้ว'}
          </button>
          <button type="button" class="btn btn-gold" id="ginsp-play-btn">▶️ ทดลองเล่นจริงบนกระดาน</button>
        </div>
      </div>
    `;

    bodyEl.querySelectorAll('[data-insp-phase]').forEach((btn) => {
      btn.onclick = () => {
        const ph = btn.dataset.inspPhase;
        const src = ph === 'quiz' ? imgQuiz : imgMain;
        const imgEl = document.getElementById('ginsp-main-img');
        const linkEl = document.getElementById('ginsp-img-link');
        if (imgEl && src) imgEl.src = src;
        if (linkEl && src) linkEl.href = src;
        bodyEl.querySelectorAll('[data-insp-phase]').forEach((b) => b.classList.toggle('active', b === btn));
      };
    });

    const prevBtn = document.getElementById('ginsp-prev');
    if (prevBtn && prevGame) prevBtn.onclick = () => openInspector(prevGame.id);
    const nextBtn = document.getElementById('ginsp-next');
    if (nextBtn && nextGame) nextBtn.onclick = () => openInspector(nextGame.id);

    const chkBtn = document.getElementById('ginsp-check-btn');
    if (chkBtn) {
      chkBtn.onclick = () => {
        toggleChecked(g.id);
        renderMain();
        openInspector(g.id);
      };
    }

    const playBtn = document.getElementById('ginsp-play-btn');
    if (playBtn) {
      playBtn.onclick = () => {
        closeModalById('modal-game-inspector');
        openSandbox(g.id);
      };
    }

    openModalById('modal-game-inspector');
  }

  // ==================== LIVE INTERACTIVE SANDBOX MODAL ====================
  async function openSandbox(gameId, opts = {}) {
    if (!catalogData) return;
    const g = catalogData.games.find((x) => x.id === gameId);
    if (!g) return;
    state.sandboxGame = g;
    const level = opts.level !== undefined ? opts.level : (g.subject === 'math' ? g.minLevel : Math.max(g.minLevel, Math.min(g.maxLevel, 2)));
    const lang = opts.lang || state.sandboxLang || 'th';
    state.sandboxLevel = level;
    state.sandboxLang = lang;

    const titleEl = document.getElementById('gsbox-title');
    const subEl = document.getElementById('gsbox-sub');
    const bodyEl = document.getElementById('gsbox-body');
    if (!bodyEl) return;

    if (titleEl) titleEl.textContent = `▶️ ทดลองเล่นจริง: ${g.emoji} ${g.nameTh}`;
    if (subEl) subEl.textContent = `โหมดทดสอบแอดมิน (ไม่กระทบข้อมูลดาวหรือประวัติคำศัพท์ของนักเรียนจริง)`;

    bodyEl.innerHTML = '<div class="muted" style="padding:28px;text-align:center">กำลังเตรียมกระดานเกมจริง...</div>';
    openModalById('modal-game-sandbox');

    try {
      const data = await api('/api/admin/game-catalog/preview', {
        method: 'POST',
        body: JSON.stringify({ gameId: g.id, level, lang, seed: Date.now() })
      });

      const levelOpts = (data.availableLevels || []).map((lv) => (
        `<option value="${lv.level}" ${Number(lv.level) === Number(data.levelUsed) ? 'selected' : ''}>${esc(lv.label)}</option>`
      )).join('');

      bodyEl.innerHTML = `
        <div class="gsbox-controls">
          <div class="row center gap-xs" style="flex-wrap:wrap">
            <label class="gsbox-ctrl-lbl">ระดับทดสอบ:
              <select id="gsbox-level-sel" class="inp inp-sm">${levelOpts}</select>
            </label>
            ${g.subject === 'math' ? `
              <label class="gsbox-ctrl-lbl">ภาษาโจทย์:
                <select id="gsbox-lang-sel" class="inp inp-sm">
                  <option value="th" ${lang === 'th' ? 'selected' : ''}>🇹🇭 ไทยล้วน</option>
                  <option value="bilingual" ${lang === 'bilingual' ? 'selected' : ''}>🤝 ไทย + อังกฤษ</option>
                  <option value="en" ${lang === 'en' ? 'selected' : ''}>🇬🇧 อังกฤษ (EP)</option>
                </select>
              </label>
            ` : ''}
            <button type="button" id="gsbox-reroll" class="btn btn-secondary btn-sm">🔀 สุ่มโจทย์ใหม่</button>
            ${g.hasQuizPhase ? '<button type="button" id="gsbox-to-quiz" class="btn btn-primary btn-sm">🎲 ข้ามไประยะสุ่มถาม</button>' : ''}
          </div>
          <button type="button" id="gsbox-open-guide" class="btn btn-ghost btn-sm">📖 ดูคู่มือเกมนี้</button>
        </div>

        <div class="gsbox-prompt-bar">
          <span class="gsbox-prompt-badge">คำสั่งบนกระดาน</span>
          <span id="gsbox-live-prompt">กำลังโหลด...</span>
        </div>

        <div class="gsbox-stage">
          <div id="gsbox-game-canvas" class="game-canvas"></div>
        </div>

        <div class="gsbox-event-bar">
          <span class="muted text-xs">📡 สถานะเอนจินเกม:</span>
          <span id="gsbox-event-log" class="text-xs">พร้อมทดลองแตะเล่นบนกระดานได้เลยค่ะ</span>
        </div>
      `;

      const canvas = document.getElementById('gsbox-game-canvas');
      const livePromptEl = document.getElementById('gsbox-live-prompt');
      const eventLogEl = document.getElementById('gsbox-event-log');

      const syncPrompt = () => {
        if (!window.BrightSpeakGames || !livePromptEl) return;
        const st = window.BrightSpeakGames.getBoardState();
        const domPrompt = document.getElementById('board-game-prompt');
        const txt = (domPrompt && domPrompt.textContent) || (st && st.boardPrompt) || g.summaryTh;
        livePromptEl.textContent = txt;
      };

      if (window.BrightSpeakGames) {
        window.BrightSpeakGames.stopAll();
        window.BrightSpeakGames.render(canvas, data.gameDef, {
          payload: data.payload,
          stepKey: `admin-sandbox-${g.id}-${Date.now()}`,
          forceReset: true,
          hideStudentBoardControls: false,
          victoryDisplaySec: 0,
          onEvent: (evt) => {
            if (eventLogEl && evt) {
              const icon = evt.correct === false ? '❌' : evt.isGameComplete ? '🏆' : '✅';
              const detail = evt.chosen ? `เลือก "${evt.chosen}"` : (evt.action || 'event');
              const exp = evt.expected ? ` (เป้าหมาย: ${evt.expected})` : '';
              eventLogEl.textContent = `${icon} ${detail}${exp}`;
            }
            setTimeout(syncPrompt, 60);
          },
          onRequestReplay: () => openSandbox(g.id, { level: data.levelUsed, lang }),
          onRequestNextStep: () => notifyToast('🎉 ทดสอบจบเกมนี้เรียบร้อยแล้วค่ะ! กด "สุ่มโจทย์ใหม่" หรือเลือกเกมอื่นต่อได้เลย')
        });
        syncPrompt();
      }

      const lvSel = document.getElementById('gsbox-level-sel');
      if (lvSel) lvSel.onchange = () => openSandbox(g.id, { level: Number(lvSel.value), lang: state.sandboxLang });

      const langSel = document.getElementById('gsbox-lang-sel');
      if (langSel) langSel.onchange = () => openSandbox(g.id, { level: data.levelUsed, lang: langSel.value });

      const rerollBtn = document.getElementById('gsbox-reroll');
      if (rerollBtn) rerollBtn.onclick = () => openSandbox(g.id, { level: data.levelUsed, lang: state.sandboxLang });

      const toQuizBtn = document.getElementById('gsbox-to-quiz');
      if (toQuizBtn) {
        toQuizBtn.onclick = () => {
          if (window.BrightSpeakGames) {
            window.BrightSpeakGames.shuffleToQuiz();
            setTimeout(syncPrompt, 60);
            if (eventLogEl) eventLogEl.textContent = '🎲 สลับตำแหน่งการ์ดและเข้าสู่ระยะที่ 2 (สุ่มถาม) แล้วค่ะ';
          }
        };
      }

      const guideBtn = document.getElementById('gsbox-open-guide');
      if (guideBtn) {
        guideBtn.onclick = () => {
          stopSandbox();
          closeModalById('modal-game-sandbox');
          openInspector(g.id);
        };
      }
    } catch (err) {
      bodyEl.innerHTML = `<div class="err-msg" style="padding:20px;text-align:center">โหลดกระดานเกมไม่สำเร็จ: ${esc(err.message)}</div>`;
    }
  }

  function stopSandbox() {
    if (window.BrightSpeakGames) {
      try { window.BrightSpeakGames.stopAll(); } catch (_) {}
    }
  }

  function openModalById(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  function closeModalById(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  }

  async function load(force = false) {
    const root = document.getElementById('games-catalog-root');
    if (!root) return;
    if (!catalogData || force) {
      root.innerHTML = '<div class="card" style="padding:32px;text-align:center"><div class="muted">กำลังโหลดคลังเกมการเรียนรู้ทั้ง 42 รูปแบบ...</div></div>';
      try {
        catalogData = await api('/api/admin/game-catalog');
      } catch (err) {
        root.innerHTML = `<div class="card err-msg">โหลดคลังเกมไม่สำเร็จ: ${esc(err.message)}</div>`;
        return;
      }
    }
    renderMain();
  }

  // Stop sandbox engine whenever modal-game-sandbox is closed
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-modal="modal-game-sandbox"]');
    if (closeBtn || e.target.id === 'modal-game-sandbox') {
      stopSandbox();
    }
  });

  return { load, openInspector, openSandbox, stopSandbox };
})();
