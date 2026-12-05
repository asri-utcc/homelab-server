(() => {
  'use strict';

  const state = {
    apps: [],
    pinned: [],
    categories: [],
    summary: null,
    role: 'admin',
    search: '',
    category: 'all',
    source: 'all',
    view: 'grid',
    selectedApp: null,
  };

  const els = {
    statTotalApps: document.getElementById('statTotalApps'),
    statOnlineApps: document.getElementById('statOnlineApps'),
    statEntryPoints: document.getElementById('statEntryPoints'),
    statFunctions: document.getElementById('statFunctions'),
    statPinned: document.getElementById('statPinned'),
    searchInput: document.getElementById('appSearchInput'),
    sourceFilter: document.getElementById('sourceFilter'),
    categoryPills: document.getElementById('categoryPills'),
    appsGrid: document.getElementById('appsGrid'),
    rescanBtn: document.getElementById('rescanBtn'),
    openRegisterBtn: document.getElementById('openRegisterBtn'),
    inspectorModal: document.getElementById('inspectorModal'),
    inspectorTitle: document.getElementById('inspectorTitle'),
    inspectorBadges: document.getElementById('inspectorBadges'),
    inspectorDesc: document.getElementById('inspectorDesc'),
    inspectorEntries: document.getElementById('inspectorEntries'),
    inspectorFunctions: document.getElementById('inspectorFunctions'),
    inspectorOpenBtn: document.getElementById('inspectorOpenBtn'),
    inspectorPinBtn: document.getElementById('inspectorPinBtn'),
    inspectorDeleteBtn: document.getElementById('inspectorDeleteBtn'),
    closeInspectorBtn: document.getElementById('closeInspectorBtn'),
    registerModal: document.getElementById('registerModal'),
    closeRegisterBtn: document.getElementById('closeRegisterBtn'),
    cancelRegisterBtn: document.getElementById('cancelRegisterBtn'),
    registerForm: document.getElementById('registerForm'),
    registerGuide: document.getElementById('registerGuide'),
    toast: document.getElementById('appsToast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('is-show'), 2800);
  }

  function resolveAppUrl(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return '#';
    if (u.startsWith(':')) {
      return `${window.location.protocol}//${window.location.hostname}${u}`;
    }
    return u;
  }

  function sourceLabel(src) {
    if (src === 'manifest') return 'Manifest';
    if (src === 'docker') return 'Docker';
    if (src === 'bookmark') return 'Bookmark';
    return 'Builtin';
  }

  function makePill(text, extraClass = '') {
    const span = document.createElement('span');
    span.className = `pill ${extraClass}`.trim();
    span.textContent = text;
    return span;
  }

  function renderStats() {
    const s = state.summary || {};
    els.statTotalApps.textContent = s.totalApps ?? state.apps.length;
    els.statOnlineApps.textContent = s.onlineApps ?? 0;
    els.statEntryPoints.textContent = s.totalEntryPoints ?? 0;
    els.statFunctions.textContent = s.totalFunctions ?? 0;
    els.statPinned.textContent = s.pinnedCount ?? state.pinned.length;
  }

  function renderCategories() {
    els.categoryPills.innerHTML = '';
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `cat-pill ${state.category === 'all' ? 'is-active' : ''}`;
    allBtn.innerHTML = '';
    allBtn.appendChild(document.createTextNode('ทั้งหมด '));
    const allCount = document.createElement('span');
    allCount.className = 'cat-pill__count';
    allCount.textContent = String(state.apps.length);
    allBtn.appendChild(allCount);
    allBtn.addEventListener('click', () => {
      state.category = 'all';
      renderCategories();
      renderApps();
    });
    els.categoryPills.appendChild(allBtn);

    for (const cat of state.categories) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cat-pill ${state.category === cat.name ? 'is-active' : ''}`;
      btn.appendChild(document.createTextNode(`${cat.name} `));
      const cnt = document.createElement('span');
      cnt.className = 'cat-pill__count';
      cnt.textContent = String(cat.count);
      btn.appendChild(cnt);
      btn.addEventListener('click', () => {
        state.category = cat.name;
        renderCategories();
        renderApps();
      });
      els.categoryPills.appendChild(btn);
    }
  }

  function getFilteredApps() {
    const q = state.search.trim().toLowerCase();
    return state.apps.filter((app) => {
      if (state.category !== 'all' && app.group !== state.category) return false;
      if (state.source !== 'all' && app.source !== state.source) return false;
      if (!q) return true;
      const hay = [
        app.id,
        app.label,
        app.group,
        app.url,
        app.description,
        ...(app.entryPoints || []).map((e) => `${e.label} ${e.url}`),
        ...(app.functions || []).map((f) => `${f.name} ${f.description} ${f.endpoint}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  function renderApps() {
    const list = getFilteredApps();
    els.appsGrid.className = `apps-grid ${state.view === 'list' ? 'is-list' : ''}`;
    els.appsGrid.innerHTML = '';

    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'ไม่พบแอปที่ตรงกับเงื่อนไขการค้นหา';
      els.appsGrid.appendChild(empty);
      return;
    }

    for (const app of list) {
      const card = document.createElement('article');
      card.className = 'app-card';

      const head = document.createElement('div');
      head.className = 'app-card__head';

      const icon = document.createElement('div');
      icon.className = 'app-card__icon';
      icon.textContent = app.emoji || '🧩';

      const meta = document.createElement('div');
      meta.className = 'app-card__meta';

      const titleRow = document.createElement('div');
      titleRow.className = 'app-card__title-row';

      const dot = document.createElement('span');
      dot.className = `status-dot status-dot--${app.status || 'ready'}`;
      dot.title = app.status === 'online' ? 'Online' : (app.status === 'offline' ? 'Offline' : 'Ready');

      const title = document.createElement('h3');
      title.className = 'app-card__title';
      title.textContent = app.label;

      titleRow.appendChild(dot);
      titleRow.appendChild(title);

      const badges = document.createElement('div');
      badges.className = 'app-card__badges';
      badges.appendChild(makePill(sourceLabel(app.source), `pill--${app.source || 'builtin'}`));
      badges.appendChild(makePill(app.group || 'Apps'));
      if (app.badge && app.badge.text) {
        badges.appendChild(makePill(app.badge.text));
      }

      meta.appendChild(titleRow);
      meta.appendChild(badges);
      head.appendChild(icon);
      head.appendChild(meta);

      const desc = document.createElement('p');
      desc.className = 'app-card__desc';
      desc.textContent = app.description || app.url;

      const foot = document.createElement('div');
      foot.className = 'app-card__foot';

      const counts = document.createElement('span');
      counts.className = 'app-card__counts';
      const epCount = Array.isArray(app.entryPoints) ? app.entryPoints.length : 1;
      const fnCount = Array.isArray(app.functions) ? app.functions.length : 0;
      counts.textContent = `${epCount} ทางเข้า · ${fnCount} ฟังก์ชัน`;

      const btns = document.createElement('div');
      btns.className = 'app-card__btns';

      const openLink = document.createElement('a');
      openLink.className = 'btn btn--sm btn--primary';
      openLink.href = resolveAppUrl(app.url);
      if (String(app.url || '').startsWith('http')) {
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
      }
      openLink.textContent = 'เปิด';

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `btn btn--sm ${app.pinned ? 'btn--pinned' : ''}`;
      pinBtn.textContent = app.pinned ? '★ ปักหมุด' : '☆ ปักหมุด';
      pinBtn.addEventListener('click', () => togglePin(app));

      const inspectBtn = document.createElement('button');
      inspectBtn.type = 'button';
      inspectBtn.className = 'btn btn--sm';
      inspectBtn.textContent = 'รายละเอียด';
      inspectBtn.addEventListener('click', () => openInspector(app));

      btns.appendChild(openLink);
      if (state.role !== 'family') {
        btns.appendChild(pinBtn);
      }
      btns.appendChild(inspectBtn);

      foot.appendChild(counts);
      foot.appendChild(btns);

      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(foot);
      card.addEventListener('click', (e) => {
        if (window.innerWidth <= 640 && !e.target.closest('a, button')) {
          const targetUrl = resolveAppUrl(app.url);
          if (String(app.url || '').startsWith('http')) {
            window.open(targetUrl, '_blank', 'noopener,noreferrer');
          } else {
            window.location.href = targetUrl;
          }
        }
      });
      els.appsGrid.appendChild(card);
    }
  }

  async function togglePin(app) {
    const isPinned = state.pinned.includes(app.id);
    const nextPinned = isPinned
      ? state.pinned.filter((id) => id !== app.id)
      : [...state.pinned, app.id].slice(0, 12);

    try {
      const res = await fetch('/api/launcher', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinned: nextPinned }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'อัปเดตหมุดไม่สำเร็จ');
      state.pinned = data.pinned || nextPinned;
      const pinnedSet = new Set(state.pinned);
      state.apps = state.apps.map((a) => ({ ...a, pinned: pinnedSet.has(a.id) }));
      if (state.summary) state.summary.pinnedCount = state.pinned.length;
      renderStats();
      renderApps();
      if (state.selectedApp && state.selectedApp.id === app.id) {
        state.selectedApp.pinned = pinnedSet.has(app.id);
        els.inspectorPinBtn.textContent = state.selectedApp.pinned ? '★ เลิกปักหมุด' : '📌 ปักหมุด Launcher';
      }
      if (window.LabLauncher && typeof window.LabLauncher.refresh === 'function') {
        window.LabLauncher.refresh();
      }
      showToast(isPinned ? `ถอดหมุด "${app.label}" แล้ว` : `ปักหมุด "${app.label}" บน Launcher แล้ว`);
    } catch (err) {
      showToast(`ผิดพลาด: ${err.message}`);
    }
  }

  function openInspector(app) {
    state.selectedApp = app;
    els.inspectorTitle.textContent = `${app.emoji || '🧩'} ${app.label}`;
    els.inspectorDesc.textContent = app.description || 'ไม่มีคำอธิบายเพิ่มเติม';

    els.inspectorBadges.innerHTML = '';
    els.inspectorBadges.appendChild(makePill(sourceLabel(app.source), `pill--${app.source || 'builtin'}`));
    els.inspectorBadges.appendChild(makePill(app.group || 'Apps'));
    els.inspectorBadges.appendChild(makePill(`id: ${app.id}`));
    if (app.version) els.inspectorBadges.appendChild(makePill(`v${app.version}`));

    els.inspectorEntries.innerHTML = '';
    for (const ep of app.entryPoints || []) {
      const row = document.createElement('div');
      row.className = 'entry-item';
      const left = document.createElement('div');
      const title = document.createElement('div');
      title.style.fontWeight = '600';
      title.style.fontSize = '0.9rem';
      title.textContent = `${ep.label} (${String(ep.type || 'ui').toUpperCase()})`;
      const urlText = document.createElement('div');
      urlText.className = 'entry-item__url';
      urlText.textContent = ep.url;
      left.appendChild(title);
      left.appendChild(urlText);

      const go = document.createElement('a');
      go.className = 'btn btn--sm';
      go.href = resolveAppUrl(ep.url);
      if (String(ep.url || '').startsWith('http') || String(ep.url || '').startsWith(':')) {
        go.target = '_blank';
        go.rel = 'noopener noreferrer';
      }
      go.textContent = 'เปิด';
      row.appendChild(left);
      row.appendChild(go);
      els.inspectorEntries.appendChild(row);
    }

    els.inspectorFunctions.innerHTML = '';
    for (const fn of app.functions || []) {
      const row = document.createElement('div');
      row.className = 'fn-item';
      const left = document.createElement('div');
      const name = document.createElement('div');
      name.style.fontWeight = '600';
      name.style.fontSize = '0.9rem';
      name.textContent = fn.name;
      const desc = document.createElement('div');
      desc.style.fontSize = '0.82rem';
      desc.style.color = 'var(--muted)';
      desc.textContent = fn.description || '—';
      left.appendChild(name);
      left.appendChild(desc);

      const right = document.createElement('div');
      right.className = 'fn-item__endpoint';
      right.textContent = [fn.method, fn.endpoint].filter(Boolean).join(' ') || 'UI';
      row.appendChild(left);
      row.appendChild(right);
      els.inspectorFunctions.appendChild(row);
    }

    els.inspectorOpenBtn.href = resolveAppUrl(app.url);
    els.inspectorOpenBtn.target = String(app.url || '').startsWith('http') ? '_blank' : '_self';
    els.inspectorPinBtn.style.display = state.role === 'family' ? 'none' : 'inline-flex';
    els.inspectorPinBtn.textContent = app.pinned ? '★ เลิกปักหมุด' : '📌 ปักหมุด Launcher';
    els.inspectorDeleteBtn.style.display = (app.removable && state.role !== 'family') ? 'inline-flex' : 'none';

    els.inspectorModal.classList.add('is-open');
  }

  function closeModals() {
    els.inspectorModal.classList.remove('is-open');
    els.registerModal.classList.remove('is-open');
  }

  async function loadApps(refresh = false) {
    try {
      const res = await fetch(`/api/apps${refresh ? '?refresh=1' : ''}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'โหลดรายการแอปไม่สำเร็จ');
      state.apps = data.apps || [];
      state.pinned = data.pinned || [];
      state.categories = data.categories || [];
      state.summary = data.summary || null;
      state.role = data.role || 'admin';

      if (state.role === 'family' && els.openRegisterBtn) {
        els.openRegisterBtn.style.display = 'none';
      }

      renderStats();
      renderCategories();
      renderApps();
      if (refresh) showToast(`สแกนสำเร็จ: พบ ${state.apps.length} แอป`);
    } catch (err) {
      els.appsGrid.innerHTML = '';
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = `โหลดข้อมูลไม่สำเร็จ: ${err.message}`;
      els.appsGrid.appendChild(empty);
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    const fd = new FormData(els.registerForm);
    const fnLines = String(fd.get('functions') || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split('|').map((p) => p.trim());
        return {
          name: parts[0],
          description: parts[1] || '',
          endpoint: parts[2] || '',
          method: parts[2] ? 'GET' : '',
        };
      });

    const payload = {
      id: String(fd.get('id') || '').trim(),
      label: String(fd.get('label') || '').trim(),
      url: String(fd.get('url') || '').trim(),
      group: String(fd.get('group') || 'Apps').trim(),
      emoji: String(fd.get('emoji') || '🧩').trim(),
      version: String(fd.get('version') || '1.0.0').trim(),
      description: String(fd.get('description') || '').trim(),
      functions: fnLines,
      registeredBy: 'applications-ui',
    };

    try {
      const res = await fetch('/api/apps/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'ลงทะเบียนไม่สำเร็จ');
      closeModals();
      els.registerForm.reset();
      await loadApps(true);
      if (window.LabLauncher && typeof window.LabLauncher.refresh === 'function') {
        window.LabLauncher.refresh();
      }
      showToast(`ลงทะเบียน "${data.app.label}" เข้าสู่ระบบแล้ว`);
    } catch (err) {
      showToast(`ผิดพลาด: ${err.message}`);
    }
  }

  async function handleDeleteApp() {
    const app = state.selectedApp;
    if (!app || !app.removable) return;
    try {
      const res = await fetch(`/api/apps/${encodeURIComponent(app.id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'ถอดถอนไม่สำเร็จ');
      closeModals();
      await loadApps(true);
      if (window.LabLauncher && typeof window.LabLauncher.refresh === 'function') {
        window.LabLauncher.refresh();
      }
      showToast(`ถอดถอน "${app.label}" แล้ว`);
    } catch (err) {
      showToast(`ผิดพลาด: ${err.message}`);
    }
  }

  // Event wiring
  els.searchInput.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderApps();
  });

  els.sourceFilter.addEventListener('change', (e) => {
    state.source = e.target.value;
    renderApps();
  });

  document.querySelectorAll('.view-toggle__btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.view = btn.dataset.view || 'grid';
      document.querySelectorAll('.view-toggle__btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderApps();
    });
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      els.registerForm.style.display = tab === 'form' ? 'block' : 'none';
      els.registerGuide.style.display = tab === 'guide' ? 'block' : 'none';
    });
  });

  els.rescanBtn.addEventListener('click', () => loadApps(true));
  els.openRegisterBtn.addEventListener('click', () => els.registerModal.classList.add('is-open'));
  els.closeInspectorBtn.addEventListener('click', closeModals);
  els.closeRegisterBtn.addEventListener('click', closeModals);
  els.cancelRegisterBtn.addEventListener('click', closeModals);
  els.inspectorPinBtn.addEventListener('click', () => state.selectedApp && togglePin(state.selectedApp));
  els.inspectorDeleteBtn.addEventListener('click', handleDeleteApp);
  els.registerForm.addEventListener('submit', handleRegisterSubmit);

  [els.inspectorModal, els.registerModal].forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModals();
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModals();
    if (e.key === '/' && document.activeElement !== els.searchInput && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      e.preventDefault();
      els.searchInput.focus();
    }
  });

  loadApps(false);
})();
