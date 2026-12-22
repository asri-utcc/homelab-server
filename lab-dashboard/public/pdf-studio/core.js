(function () {
  'use strict';

  const GROUPS = {
    edit: {
      id: 'edit',
      label: 'แก้ไข',
      icon: '✏️',
      desc: 'ทำการเปลี่ยนแปลงเนื้อหาและเค้าโครงของไฟล์ของคุณ',
    },
    organize: {
      id: 'organize',
      label: 'จัดหน้า รวม แยก',
      icon: '🗂️',
      desc: 'จัดระเบียบและปรับโครงสร้างหน้าของคุณ',
    },
    compress: {
      id: 'compress',
      label: 'บีบอัด',
      icon: '🗜️',
      desc: 'ลดขนาดไฟล์ PDF และปรับโทนสีให้เหมาะสม',
    },
    ocr: {
      id: 'ocr',
      label: 'สแกน / อ่านข้อความ',
      icon: '🔍',
      desc: 'แยกข้อความจากรูปภาพและเอกสารสแกน (ไทย + อังกฤษ)',
    },
    security: {
      id: 'security',
      label: 'ลายเซ็น / รหัสผ่าน',
      icon: '🛡️',
      desc: 'เพิ่มลายเซ็น ลายน้ำ และปกป้องไฟล์ของคุณ',
    },
    forms: {
      id: 'forms',
      label: 'แบบฟอร์ม',
      icon: '📋',
      desc: 'สร้าง กรอก และเลือกใช้เทมเพลตแบบฟอร์ม',
    },
    convert: {
      id: 'convert',
      label: 'แปลงไฟล์',
      icon: '🔄',
      desc: 'แปลงไฟล์ PDF รูปภาพ และเอกสารข้ามฟอร์แมต',
    },
  };

  const POPULAR_IDS = ['merge', 'compress', 'page-manager', 'edit-text', 'sign', 'pdf-to-word', 'images-to-pdf', 'word-to-pdf'];
  const GROUP_ORDER = ['organize', 'edit', 'convert', 'compress', 'security', 'ocr', 'forms'];

  /** Everyday words people type when they don't know the tool name. */
  const KEYWORDS = {
    merge: 'รวม ต่อไฟล์ รวมไฟล์ combine join',
    split: 'แยก ตัด แบ่ง แบ่งไฟล์',
    rotate: 'หมุน กลับหัว ตะแคง แนวนอน',
    'page-manager': 'ลบหน้า สลับหน้า เรียงหน้า จัดหน้า ย้ายหน้า เพิ่มหน้าว่าง',
    'delete-pages': 'ลบหน้า ตัดหน้า เอาหน้าออก',
    'extract-pages': 'เลือกบางหน้า เอาบางหน้า คัดหน้า',
    'page-numbers': 'เลขหน้า ใส่เลข',
    compress: 'ลดขนาด ไฟล์ใหญ่ ไฟล์เล็ก บีบ ย่อ ส่งเมล size',
    grayscale: 'ขาวดำ สีเทา ประหยัดหมึก',
    'ocr-searchable': 'สแกน ค้นหาคำ อ่านไม่ได้ copy ไม่ได้',
    'image-to-text': 'อ่านข้อความ ดึงข้อความ รูปเป็นข้อความ คัดลอกข้อความ',
    'pdf-to-text': 'ดึงข้อความ คัดลอก txt',
    'scan-enhance': 'สแกน ภาพชัด คมชัด มือถือถ่ายเอกสาร',
    'images-to-pdf': 'รูป ภาพ รูปถ่าย jpg png รูปเป็น pdf',
    'pdf-to-jpg': 'รูป ภาพ jpg แปลงเป็นรูป',
    'pdf-to-png': 'รูป ภาพ png แปลงเป็นรูป',
    'word-to-pdf': 'word เวิร์ด docx doc',
    'pdf-to-word': 'word เวิร์ด docx แก้ใน word',
    'excel-to-pdf': 'excel เอ็กเซล ตาราง xlsx',
    'pdf-to-excel': 'excel เอ็กเซล ตาราง xlsx',
    'ppt-to-pdf': 'powerpoint พาวเวอร์พอยต์ สไลด์ pptx',
    'pdf-to-ppt': 'powerpoint พาวเวอร์พอยต์ สไลด์ pptx',
    'edit-text': 'แก้คำ แก้ไข พิมพ์ทับ แก้ข้อความ พิมพ์ผิด',
    'edit-file': 'เพิ่มข้อความ ใส่รูป วาด แก้ไข',
    annotate: 'ไฮไลต์ ขีดเส้น คอมเมนต์ โน้ต',
    sign: 'ลายเซ็น เซ็น เซ็นชื่อ signature',
    'request-sign': 'ให้คนอื่นเซ็น ช่องเซ็น',
    redact: 'ปิดบัง ซ่อนข้อมูล ถมดำ เลขบัตร',
    watermark: 'ลายน้ำ โลโก้ สำเนา',
    protect: 'รหัสผ่าน ล็อก ใส่รหัส กันคนเปิด',
    unlock: 'ปลดรหัส ลืมรหัส ถอดรหัส ปลดล็อก',
    'fill-form': 'กรอก ฟอร์ม แบบฟอร์ม',
    'form-library': 'แบบฟอร์ม ใบลา ใบเสร็จ',
    crop: 'ตัดขอบ ครอบ',
    stamp: 'ตรายาง ตราประทับ อนุมัติ',
    'repair-pdf': 'ไฟล์เสีย เปิดไม่ได้ ซ่อม',
    'resize-pages': 'a4 ขนาดกระดาษ',
  };

  const tools = new Map();
  const toolOrder = [];

  let pdfjsPromise = null;
  let thaiFontBytesPromise = null;
  let tesseractScriptPromise = null;
  let tesseractWorker = null;
  let tesseractWorkerLang = null;
  let capabilitiesCache = null;

  const state = {
    currentToolId: null,
    activeGroup: null,
    files: [],
    homeFiles: [],
    results: [],
    abortController: null,
    mountedEditor: null,
  };

  const $ = (id) => document.getElementById(id);

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const val = bytes / Math.pow(1024, i);
    return (val >= 100 || i === 0 ? Math.round(val) : val.toFixed(1)) + ' ' + units[i];
  }

  function formatDate(ts) {
    try {
      return new Date(ts).toLocaleString('th-TH', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  function extOf(name) {
    const idx = (name || '').lastIndexOf('.');
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
  }

  function baseName(name) {
    const idx = (name || '').lastIndexOf('.');
    return idx > 0 ? name.slice(0, idx) : (name || 'document');
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function notify(msg, type) {
    if (window.LabUX && typeof window.LabUX.toast === 'function') {
      window.LabUX.toast(msg, type);
    }
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'output.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /* ==================== IndexedDB Recent Files ==================== */
  const DB_NAME = 'pdf-studio';
  const STORE_NAME = 'recent';
  const MAX_RECENT_FILES = 80;
  const MAX_RECENT_BYTES = 400 * 1024 * 1024;
  let libFilter = 'all';
  let libQuery = '';
  let libExpanded = false;
  const LIB_PREVIEW = 5;

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB not supported'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function fileSig(f) {
    return `${f.name}|${f.size}|${f.lastModified || 0}`;
  }

  /** Save user-uploaded originals into the library (deduped, skips files opened from the library). */
  async function saveOriginalFiles(files) {
    const list = Array.from(files || []).filter((f) => f && !f._libId && f.size <= 50 * 1024 * 1024);
    if (!list.length) return;
    try {
      const existing = new Set((await listRecentFiles()).filter((r) => r.kind === 'original').map((r) => r.sig));
      const fresh = list.filter((f) => !existing.has(fileSig(f)));
      if (!fresh.length) return;
      await saveRecentFiles(fresh.map((f) => ({ name: f.name, blob: f, sig: fileSig(f) })), 'อัปโหลด', { kind: 'original' });
    } catch {
      // ignore
    }
  }

  async function saveRecentFiles(items, toolLabel, meta) {
    if (!items || !items.length) return;
    meta = meta || {};
    const sources = (meta.sources || []).map((f) => f && f.name).filter(Boolean);
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of items) {
        if (!item.blob || item.blob.size > 50 * 1024 * 1024) continue;
        store.add({
          name: item.name,
          toolLabel: toolLabel || 'PDF Studio',
          size: item.blob.size,
          createdAt: Date.now(),
          blob: item.blob,
          kind: meta.kind || 'result',
          sig: item.sig || '',
          sources,
        });
      }
      await new Promise((res, rej) => {
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
      await pruneRecentDb(db);
      db.close();
      renderRecentFiles();
    } catch {
      // Ignore storage quota errors silently
    }
  }

  async function pruneRecentDb(db) {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const all = await new Promise((res) => {
      const r = store.getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => res([]);
    });
    all.sort((a, b) => b.createdAt - a.createdAt);
    let totalBytes = 0;
    for (let i = 0; i < all.length; i++) {
      totalBytes += all[i].size || 0;
      if (i >= MAX_RECENT_FILES || totalBytes > MAX_RECENT_BYTES) {
        store.delete(all[i].id);
      }
    }
  }

  async function listRecentFiles() {
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const all = await new Promise((res) => {
        const r = store.getAll();
        r.onsuccess = () => res(r.result || []);
        r.onerror = () => res([]);
      });
      db.close();
      return all.sort((a, b) => b.createdAt - a.createdAt);
    } catch {
      return [];
    }
  }

  async function deleteRecentFile(id) {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await new Promise((res) => { tx.oncomplete = res; });
    db.close();
    renderRecentFiles();
  }

  async function clearAllRecentFiles() {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    await new Promise((res) => { tx.oncomplete = res; });
    db.close();
    renderRecentFiles();
  }

  async function renderRecentFiles() {
    const all = await listRecentFiles();
    const emptyEl = $('recent-empty');
    const wrapEl = $('recent-table-wrap');
    const tbody = $('recent-tbody');
    const clearBtn = $('btn-clear-recent');
    const toolbar = $('recent-toolbar');
    if (!tbody) return;

    const q = libQuery.trim().toLowerCase();
    const items = all.filter((it) => {
      const kind = it.kind || 'result';
      if (libFilter !== 'all' && kind !== libFilter) return false;
      return !q || (it.name || '').toLowerCase().includes(q);
    });
    if (toolbar) toolbar.hidden = !all.length;
    const countEl = $('recent-count');
    if (countEl) {
      const bytes = all.reduce((sum, it) => sum + (it.size || 0), 0);
      countEl.textContent = `${all.length} ไฟล์ · ${formatBytes(bytes)}`;
    }
    const badge = $('lib-badge');
    if (badge) { badge.hidden = !all.length; badge.textContent = String(all.length); }

    if (!items.length) {
      emptyEl.hidden = false;
      emptyEl.textContent = all.length ? 'ไม่พบไฟล์ที่ค้นหา' : 'ยังไม่มีไฟล์ — เมื่อเลือกไฟล์หรือทำงานเสร็จ ไฟล์จะมาอยู่ที่นี่ให้อัตโนมัติ';
      wrapEl.hidden = true;
      clearBtn.hidden = !all.length;
      tbody.innerHTML = '';
      return;
    }

    emptyEl.hidden = true;
    wrapEl.hidden = false;
    clearBtn.hidden = false;
    tbody.innerHTML = '';

    const shown = (libExpanded || q) ? items : items.slice(0, LIB_PREVIEW);
    for (const item of shown) {
      const isOrig = (item.kind || 'result') === 'original';
      const ext = extOf(item.name || '');
      const viewable = isViewable(item.name) && item.blob;
      const from = (item.sources && item.sources.length) ? ` · จาก ${escapeHtml(item.sources.slice(0, 2).join(', '))}${item.sources.length > 2 ? ' …' : ''}` : '';
      const li = document.createElement('li');
      li.className = 'ps-lib-item';
      li.innerHTML = `
        <button type="button" class="ps-lib-open" ${viewable ? '' : 'disabled'} title="${viewable ? 'เปิดอ่าน' : ''}">
          <span class="ps-lib-ico">${fileIcon(ext)}</span>
          <span class="ps-lib-text">
            <span class="ps-lib-title">${escapeHtml(item.name)}</span>
            <span class="ps-lib-meta"><span class="ps-lib-kind ${isOrig ? 'is-orig' : 'is-result'}">${isOrig ? 'ต้นฉบับ' : '✓ ' + escapeHtml(item.toolLabel || 'ทำเสร็จแล้ว')}</span>
              ${formatBytes(item.size)} · ${formatDate(item.createdAt)}${from}</span>
          </span>
        </button>
        <div class="ps-lib-actions">
          ${viewable ? '<button type="button" class="ps-btn ps-btn-primary ps-btn-sm" data-view>👁️ เปิดดู</button>' : ''}
          <button type="button" class="ps-btn ps-btn-secondary ps-btn-sm" data-dl title="ดาวน์โหลด">⬇️ ดาวน์โหลด</button>
          <button type="button" class="ps-btn ps-btn-ghost ps-btn-sm" data-del title="ลบออกจากรายการ" aria-label="ลบ">🗑️</button>
        </div>
      `;
      if (viewable) {
        li.querySelector('.ps-lib-open').addEventListener('click', () => openViewer(item));
        li.querySelector('[data-view]').addEventListener('click', () => openViewer(item));
      }
      li.querySelector('[data-dl]').addEventListener('click', () => {
        if (item.blob) triggerDownload(item.blob, item.name);
      });
      if (item.blob && nextToolIdsFor(item.name).length) {
        li.querySelector('.ps-lib-actions').insertBefore(makeNextButton(item, '✏️ ทำต่อ ▾'), li.querySelector('[data-dl]'));
      }
      li.querySelector('[data-del]').addEventListener('click', () => {
        if (confirm(`ลบ "${item.name}" ออกจากไฟล์ของฉัน?`)) deleteRecentFile(item.id);
      });
      tbody.appendChild(li);
    }
    if (shown.length < items.length) {
      const more = document.createElement('li');
      more.className = 'ps-lib-more';
      more.innerHTML = `<button type="button" class="ps-btn ps-btn-secondary">ดูไฟล์ทั้งหมด (${items.length}) ▾</button>`;
      more.querySelector('button').addEventListener('click', () => { libExpanded = true; renderRecentFiles(); });
      tbody.appendChild(more);
    }
  }

  function isViewable(name) {
    return ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'txt'].includes(extOf(name || ''));
  }

  function fileIcon(ext) {
    if (ext === 'pdf') return '📕';
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) return '🖼️';
    if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return '📘';
    if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) return '📗';
    if (['ppt', 'pptx', 'odp'].includes(ext)) return '📙';
    if (ext === 'zip') return '📦';
    return '📄';
  }

  /* ==================== File Viewer (เปิดอ่านในระบบ) ==================== */
  let viewerUrl = null;
  let viewerItem = null;

  function openViewer(item) {
    if (!item || !item.blob) return;
    const ext = extOf(item.name || '');
    if (ext === 'pdf' && window.PdfStudio && typeof window.PdfStudio.openDocument === 'function') {
      closeViewer();
      window.PdfStudio.openDocument(item);
      return;
    }
    closeViewer();
    viewerItem = item;
    const type = ext === 'pdf' ? 'application/pdf' : (item.blob.type || '');
    const blob = item.blob.type === type || !type ? item.blob : new Blob([item.blob], { type });
    viewerUrl = URL.createObjectURL(blob);
    $('viewer-title').textContent = item.name;
    const isOrig = (item.kind || 'result') === 'original';
    $('viewer-meta').textContent = `${isOrig ? 'ต้นฉบับ' : 'แก้ไขแล้ว · ' + (item.toolLabel || '')} · ${formatBytes(item.size)} · ${formatDate(item.createdAt)}`;
    const body = $('viewer-body');
    body.innerHTML = '';
    if (ext === 'pdf') {
      renderPdfViewer(item, body);
    } else if (ext === 'txt') {
      const fr = document.createElement('iframe');
      fr.className = 'ps-viewer-frame';
      fr.title = item.name;
      fr.src = viewerUrl;
      body.appendChild(fr);
    } else {
      const img = document.createElement('img');
      img.className = 'ps-viewer-img';
      img.alt = item.name;
      img.src = viewerUrl;
      body.appendChild(img);
    }
    const editSlot = $('viewer-edit-slot');
    editSlot.innerHTML = '';
    if (nextToolIdsFor(item.name).length) editSlot.appendChild(makeNextButton(item, '✏️ แก้ไขไฟล์นี้ ▾'));
    $('viewer-modal').hidden = false;
    document.addEventListener('keydown', onViewerKey);
  }

  let viewerSession = 0;
  let viewerDoc = null;
  let viewerObserver = null;
  let viewerZoom = 1;

  /** Render PDF pages with pdf.js (works on mobile too, where iframes can't show PDFs); pages render lazily as they scroll into view. */
  async function renderPdfViewer(item, body) {
    const session = ++viewerSession;
    viewerZoom = 1;
    body.classList.add('is-pdf');
    body.innerHTML = '<div class="ps-viewer-loading">กำลังเปิดไฟล์...</div>';
    $('viewer-zoom').hidden = false;
    try {
      const doc = await openPdfjs(item.blob);
      if (session !== viewerSession) { doc.destroy(); return; }
      viewerDoc = doc;
      $('viewer-pages').textContent = `${doc.numPages} หน้า`;
      await layoutPdfPages(session);
    } catch (err) {
      if (session !== viewerSession) return;
      body.innerHTML = `<div class="ps-viewer-loading">เปิดไฟล์ไม่ได้: ${escapeHtml((err && err.message) || '')}</div>`;
    }
  }

  async function layoutPdfPages(session) {
    const body = $('viewer-body');
    const doc = viewerDoc;
    if (!doc) return;
    if (viewerObserver) viewerObserver.disconnect();
    const first = await doc.getPage(1);
    const base = first.getViewport({ scale: 1 });
    const width = Math.min(body.clientWidth - 32, 900) * viewerZoom;
    const scale = width / base.width;
    body.innerHTML = '';
    viewerObserver = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting || en.target.dataset.done) continue;
        en.target.dataset.done = '1';
        const no = Number(en.target.dataset.page);
        renderPage(doc, no, scale * Math.min(2, window.devicePixelRatio || 1)).then(({ canvas }) => {
          if (session !== viewerSession) return;
          canvas.className = 'ps-viewer-canvas';
          en.target.replaceChildren(canvas);
        }).catch(() => { en.target.textContent = `หน้า ${no} แสดงไม่ได้`; });
      }
    }, { root: body, rootMargin: '600px 0px' });
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = document.createElement('div');
      pg.className = 'ps-viewer-page';
      pg.dataset.page = String(i);
      pg.style.width = width + 'px';
      pg.style.aspectRatio = `${base.width} / ${base.height}`;
      const lab = document.createElement('div');
      lab.className = 'ps-viewer-pageno';
      lab.textContent = `${i} / ${doc.numPages}`;
      const wrap = document.createElement('div');
      wrap.className = 'ps-viewer-pagewrap';
      wrap.append(pg, lab);
      body.appendChild(wrap);
      viewerObserver.observe(pg);
    }
  }

  function zoomViewer(delta) {
    if (!viewerDoc) return;
    viewerZoom = Math.max(0.5, Math.min(3, viewerZoom + delta));
    $('viewer-zoom-label').textContent = Math.round(viewerZoom * 100) + '%';
    layoutPdfPages(viewerSession);
  }

  function closeViewer() {
    viewerSession++;
    if (viewerObserver) { viewerObserver.disconnect(); viewerObserver = null; }
    if (viewerDoc) { viewerDoc.destroy(); viewerDoc = null; }
    const zoomEl = $('viewer-zoom');
    if (zoomEl) zoomEl.hidden = true;
    const lbl = $('viewer-zoom-label');
    if (lbl) lbl.textContent = '100%';
    const pagesEl = $('viewer-pages');
    if (pagesEl) pagesEl.textContent = '';
    const vb = $('viewer-body');
    if (vb) vb.classList.remove('is-pdf');
    const modal = $('viewer-modal');
    if (modal) modal.hidden = true;
    const body = $('viewer-body');
    if (body) body.innerHTML = '';
    if (viewerUrl) URL.revokeObjectURL(viewerUrl);
    viewerUrl = null;
    viewerItem = null;
    closeNextMenu();
    document.removeEventListener('keydown', onViewerKey);
  }

  function onViewerKey(e) {
    if (e.key === 'Escape' && !nextMenuEl) closeViewer();
  }

  /* ==================== Next-step actions (แก้ไขต่อ) ==================== */
  const NEXT_PDF_TOOLS = [
    'page-manager', 'delete-pages', 'extract-pages', 'split', 'rotate', 'merge',
    'edit-text', 'annotate', 'sign', 'watermark', 'page-numbers', 'compress', 'protect',
  ];
  const NEXT_IMAGE_TOOLS = ['images-to-pdf', 'merge'];
  let nextMenuEl = null;

  function toFile(item) {
    if (typeof File !== 'undefined' && item instanceof File) return item;
    const blob = item.blob || item;
    const f = new File([blob], item.name || 'document.pdf', { type: blob.type || 'application/pdf' });
    f._libId = item.id || 'result';
    return f;
  }

  function nextToolIdsFor(name) {
    const ext = extOf(name || '');
    if (ext === 'pdf') return NEXT_PDF_TOOLS;
    if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return NEXT_IMAGE_TOOLS;
    return [];
  }

  function closeNextMenu() {
    if (nextMenuEl) {
      nextMenuEl.remove();
      nextMenuEl = null;
      document.removeEventListener('mousedown', onNextMenuOutside, true);
      document.removeEventListener('keydown', onNextMenuKey, true);
    }
  }
  function onNextMenuOutside(e) {
    if (nextMenuEl && !nextMenuEl.contains(e.target) && !e.target.closest('[data-next-anchor]')) closeNextMenu();
  }
  function onNextMenuKey(e) {
    if (e.key === 'Escape') closeNextMenu();
  }

  function openNextMenu(anchor, item) {
    const reopen = nextMenuEl && nextMenuEl.dataset.anchorId === anchor.dataset.nextAnchor;
    closeNextMenu();
    if (reopen) return;
    const itemName = typeof item === 'function' ? (item.itemName || 'document.pdf') : item.name;
    const ids = nextToolIdsFor(itemName).filter((id) => tools.has(id));
    if (!ids.length) return;
    const menu = document.createElement('div');
    menu.className = 'ps-next-menu';
    menu.dataset.anchorId = anchor.dataset.nextAnchor;
    menu.innerHTML = '<div class="ps-next-menu-head">เปิดไฟล์นี้ต่อด้วย...</div>';
    for (const id of ids) {
      const t = tools.get(id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ps-next-menu-item';
      b.innerHTML = `<span>${t.icon || '📄'}</span><span>${escapeHtml(t.label)}</span>`;
      b.addEventListener('click', async () => {
        closeNextMenu();
        if (viewerItem) closeViewer();
        const resolved = typeof item === 'function' ? await item() : item;
        if (resolved) openTool(id, [toFile(resolved)]);
      });
      menu.appendChild(b);
    }
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = Math.min(Math.max(8, r.right - mw), window.innerWidth - mw - 8);
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    nextMenuEl = menu;
    document.addEventListener('mousedown', onNextMenuOutside, true);
    document.addEventListener('keydown', onNextMenuKey, true);
  }

  let nextAnchorSeq = 0;
  function makeNextButton(item, label) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ps-btn ps-btn-secondary ps-btn-sm';
    b.dataset.nextAnchor = String(++nextAnchorSeq);
    b.textContent = label || '✏️ แก้ไขต่อ ▾';
    b.addEventListener('click', () => openNextMenu(b, item));
    return b;
  }

  /** Render quick "continue editing" actions for output files into a container. */
  function renderNextActions(container, outputs, withView) {
    container.innerHTML = '';
    const pdfs = (outputs || []).filter((o) => o && o.blob && extOf(o.name) === 'pdf');
    if (!pdfs.length) { container.hidden = true; return; }
    container.hidden = false;
    const target = pdfs[0];
    const lab = document.createElement('span');
    lab.className = 'ps-next-label';
    lab.textContent = pdfs.length > 1 ? `ทำต่อกับ ${target.name}:` : 'ทำต่อกับไฟล์นี้:';
    container.appendChild(lab);
    if (withView && isViewable(target.name)) {
      const v = document.createElement('button');
      v.type = 'button';
      v.className = 'ps-btn ps-btn-secondary ps-btn-sm';
      v.textContent = '👁️ เปิดดู';
      v.addEventListener('click', () => openViewer(resultItem(target)));
      container.appendChild(v);
    }
    for (const [id, text] of [['page-manager', '📑 ลบ / จัดเรียงหน้า'], ['compress', '🗜️ บีบอัด'], ['edit-text', '✏️ แก้ไขข้อความ'], ['sign', '✍️ ลงนาม']]) {
      if (!tools.has(id)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = id === 'page-manager' ? 'ps-btn ps-btn-primary ps-btn-sm' : 'ps-btn ps-btn-secondary ps-btn-sm';
      b.textContent = text;
      b.addEventListener('click', () => openTool(id, [toFile(target)]));
      container.appendChild(b);
    }
    container.appendChild(makeNextButton(target, 'เครื่องมืออื่น ▾'));
  }

  function resultItem(out, toolLabel) {
    return { name: out.name, blob: out.blob, kind: 'result', toolLabel: toolLabel || '', size: out.blob ? out.blob.size : 0, createdAt: Date.now() };
  }

  /* ==================== Password Prompt ==================== */
  function askPassword(message) {
    return new Promise((resolve) => {
      const modal = $('password-modal');
      const desc = $('pw-modal-desc');
      const input = $('pw-modal-input');
      const btnOk = $('pw-modal-ok');
      const btnCancel = $('pw-modal-cancel');

      desc.textContent = message || 'กรุณากรอกรหัสผ่านเพื่อเปิดไฟล์ PDF';
      input.value = '';
      modal.hidden = false;
      setTimeout(() => input.focus(), 30);

      function cleanup(val) {
        modal.hidden = true;
        btnOk.removeEventListener('click', onOk);
        btnCancel.removeEventListener('click', onCancel);
        input.removeEventListener('keydown', onKey);
        resolve(val);
      }
      function onOk() { cleanup(input.value); }
      function onCancel() { cleanup(null); }
      function onKey(e) {
        if (e.key === 'Enter') onOk();
        if (e.key === 'Escape') onCancel();
      }
      btnOk.addEventListener('click', onOk);
      btnCancel.addEventListener('click', onCancel);
      input.addEventListener('keydown', onKey);
    });
  }

  /* ==================== Core Helpers for Tools (ctx) ==================== */
  async function toUint8Array(fileOrBuf) {
    if (fileOrBuf instanceof Uint8Array) return fileOrBuf;
    if (fileOrBuf instanceof ArrayBuffer) return new Uint8Array(fileOrBuf);
    if (fileOrBuf && typeof fileOrBuf.arrayBuffer === 'function') {
      return new Uint8Array(await fileOrBuf.arrayBuffer());
    }
    throw new Error('รูปแบบข้อมูลไฟล์ไม่ถูกต้อง');
  }

  async function getPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = import('/vendor/pdf-studio/pdfjs/pdf.min.mjs').then((mod) => {
        const lib = mod.default || mod;
        if (lib.GlobalWorkerOptions) {
          lib.GlobalWorkerOptions.workerSrc = '/vendor/pdf-studio/pdfjs/pdf.worker.min.mjs';
        }
        return lib;
      });
    }
    return pdfjsPromise;
  }

  async function loadPdf(fileOrBuf, opts) {
    const bytes = await toUint8Array(fileOrBuf);
    const loadOpts = { ignoreEncryption: true };
    if (opts && opts.password) loadOpts.password = opts.password;
    const doc = await window.PDFLib.PDFDocument.load(bytes, loadOpts);
    if (window.fontkit && typeof doc.registerFontkit === 'function') {
      doc.registerFontkit(window.fontkit);
    }
    return doc;
  }

  async function openPdfjs(fileOrBuf, opts) {
    const pdfjs = await getPdfjs();
    const bytes = await toUint8Array(fileOrBuf);
    let password = opts && opts.password ? opts.password : undefined;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const task = pdfjs.getDocument({
          data: bytes.slice(),
          password,
          cMapUrl: '/vendor/pdf-studio/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/vendor/pdf-studio/pdfjs/standard_fonts/',
        });
        return await task.promise;
      } catch (err) {
        const isPwErr = err && (err.name === 'PasswordException' || /password/i.test(err.message || ''));
        if (!isPwErr) throw err;
        const msg = err.code === 2
          ? 'รหัสผ่านไม่ถูกต้อง กรุณากรอกใหม่อีกครั้ง'
          : 'ไฟล์ PDF นี้ถูกเข้ารหัส กรุณากรอกรหัสผ่านเพื่อเปิด';
        const entered = await askPassword(msg);
        if (entered === null) {
          throw new Error('ยกเลิกการเปิดไฟล์ที่ป้องกันด้วยรหัสผ่าน');
        }
        password = entered;
      }
    }
    throw new Error('ไม่สามารถเปิดไฟล์ PDF ได้ (รหัสผ่านไม่ถูกต้อง)');
  }

  async function renderPage(pdfjsDoc, pageNo1Based, scale = 1.5) {
    const page = await pdfjsDoc.getPage(pageNo1Based);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx2d = canvas.getContext('2d', { alpha: false });
    ctx2d.fillStyle = '#ffffff';
    ctx2d.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx2d, viewport }).promise;
    return { canvas, viewport };
  }

  function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.85) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('ไม่สามารถแปลงภาพจากแคนวาสได้'));
      }, type, quality);
    });
  }

  async function embedThaiFont(pdfDoc) {
    if (!thaiFontBytesPromise) {
      thaiFontBytesPromise = fetch('/vendor/pdf-studio/fonts/sarabun.ttf').then((r) => {
        if (!r.ok) throw new Error('ไม่สามารถโหลดฟอนต์ภาษาไทยได้');
        return r.arrayBuffer();
      });
    }
    const fontBytes = await thaiFontBytesPromise;
    if (window.fontkit && typeof pdfDoc.registerFontkit === 'function') {
      pdfDoc.registerFontkit(window.fontkit);
    }
    const font = await pdfDoc.embedFont(fontBytes, { subset: false });
    try { font.encodeText('อา'); } catch (_) {}
    return font;
  }

  function loadTesseractScript() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!tesseractScriptPromise) {
      tesseractScriptPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/vendor/pdf-studio/tesseract/tesseract.min.js';
        s.onload = () => resolve(window.Tesseract);
        s.onerror = () => reject(new Error('ไม่สามารถโหลด Tesseract.js ได้'));
        document.head.appendChild(s);
      });
    }
    return tesseractScriptPromise;
  }

  async function ocr(imageSource, lang = 'tha+eng', onProgress) {
    const Tesseract = await loadTesseractScript();
    if (!tesseractWorker || tesseractWorkerLang !== lang) {
      if (tesseractWorker) {
        try { await tesseractWorker.terminate(); } catch {}
      }
      tesseractWorker = await Tesseract.createWorker(lang, 1, {
        workerPath: '/vendor/pdf-studio/tesseract/worker.min.js',
        corePath: '/vendor/pdf-studio/tesseract/core',
        langPath: '/vendor/pdf-studio/tesseract/lang',
        gzip: true,
        logger: (m) => {
          if (typeof onProgress === 'function' && m && typeof m.progress === 'number') {
            onProgress(Math.round(m.progress * 100), m.status || 'กำลังวิเคราะห์ข้อความ...');
          }
        },
      });
      tesseractWorkerLang = lang;
    }
    const result = await tesseractWorker.recognize(imageSource);
    return result.data;
  }

  /* ==================== Worker Client ==================== */
  async function fetchCapabilities(force = false) {
    if (capabilitiesCache && !force) return capabilitiesCache;
    try {
      const res = await fetch('/api/pdf-studio/capabilities');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      capabilitiesCache = await res.json();
    } catch {
      capabilitiesCache = { ok: false, nodes: [], ops: [], maxUploadMb: 200 };
    }
    updateWorkerStatusPill(capabilitiesCache);
    return capabilitiesCache;
  }

  function updateWorkerStatusPill(caps) {
    const pill = $('worker-status-pill');
    if (!pill) return;
    const onlineNodes = (caps && Array.isArray(caps.nodes)) ? caps.nodes.filter((n) => n.online) : [];
    pill.classList.remove('online', 'offline');
    if (onlineNodes.length > 0) {
      pill.classList.add('online');
      pill.querySelector('.ps-status-text').textContent = `ลูกข่ายพร้อม (${onlineNodes.length})`;
    } else {
      pill.classList.add('offline');
      pill.querySelector('.ps-status-text').textContent = 'ลูกข่ายออฟไลน์';
    }
  }

  async function workerConvert(file, op, opts, onProgress, signal) {
    if (!file) throw new Error('กรุณาเลือกไฟล์ก่อนส่งแปลง');
    if (typeof onProgress === 'function') onProgress(10, 'กำลังอัปโหลดไฟล์ไปยังเครื่องลูกข่าย...');

    const qs = new URLSearchParams({
      op,
      name: file.name || 'input',
      opts: JSON.stringify(opts || {}),
    });

    const uploadRes = await fetch('/api/pdf-studio/convert?' + qs.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
      signal,
    });

    let uploadData = {};
    try { uploadData = await uploadRes.json(); } catch {}

    if (uploadRes.status === 503 || uploadData.code === 'NO_NODE') {
      throw new Error('ไม่มีเครื่องลูกข่ายออนไลน์ในขณะนี้ (503 NO_NODE) กรุณาเปิดเครื่องลูกข่ายใน Homelab Agent Hub แล้วลองใหม่');
    }
    if (!uploadRes.ok || !uploadData.ok) {
      throw new Error(uploadData.error || `ส่งงานไม่สำเร็จ (HTTP ${uploadRes.status})`);
    }

    const jobId = uploadData.jobId;
    if (typeof onProgress === 'function') onProgress(25, 'เครื่องลูกข่ายกำลังประมวลผล...');

    while (true) {
      if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
      await new Promise((r) => setTimeout(r, 2000));
      if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');

      const pollRes = await fetch(`/api/pdf-studio/jobs/${encodeURIComponent(jobId)}`, { signal });
      const job = await pollRes.json().catch(() => ({}));
      if (!pollRes.ok || !job.ok) {
        throw new Error(job.error || 'ไม่สามารถติดตามสถานะงานได้');
      }
      if (job.status === 'failed') {
        throw new Error(job.error || 'เครื่องลูกข่ายประมวลผลไม่สำเร็จ');
      }
      if (typeof onProgress === 'function') {
        const pct = Math.max(15, Math.min(92, job.progress || 50));
        let msg = job.status === 'queued' ? 'กำลังรอคิวบนเครื่องลูกข่าย...' : 'กำลังแปลงไฟล์บนเครื่องลูกข่าย...';
        if (job.message && typeof job.message === 'string') {
          if (/setup|install/i.test(job.message)) {
            msg = 'กำลังติดตั้งชุดเครื่องมือบนเครื่องลูกข่าย (ครั้งแรกอาจใช้เวลา ~1-2 นาที)...';
          } else {
            msg = job.message.slice(0, 120);
          }
        }
        onProgress(pct, msg);
      }
      if (job.status === 'done') {
        const outputs = [];
        for (const out of (job.outputs || [])) {
          const url = out.url || `/api/pdf-studio/jobs/${encodeURIComponent(jobId)}/file/${encodeURIComponent(out.name)}`;
          const fRes = await fetch(url, { signal });
          if (!fRes.ok) throw new Error(`ดาวน์โหลดผลลัพธ์ ${out.name} ไม่สำเร็จ`);
          const blob = await fRes.blob();
          outputs.push({ name: out.name, blob });
        }
        if (typeof onProgress === 'function') onProgress(100, 'เสร็จสมบูรณ์');
        return outputs;
      }
    }
  }

  /* ==================== Registration & UI Rendering ==================== */
  function registerTool(def) {
    if (!def || !def.id) return;
    if (!tools.has(def.id)) toolOrder.push(def.id);
    tools.set(def.id, def);
    if (document.readyState !== 'loading') queueHomeRender();
  }

  function getToolsByGroup(groupId) {
    return toolOrder.map((id) => tools.get(id)).filter((t) => t && t.group === groupId);
  }

  let homeGroup = 'all';
  let homeRenderQueued = false;

  /** Tool cards are re-rendered as tool scripts register (tools-edit.js is deferred). */
  function queueHomeRender() {
    if (homeRenderQueued) return;
    homeRenderQueued = true;
    requestAnimationFrame(() => {
      homeRenderQueued = false;
      renderPopularStrip();
      renderAllTools();
    });
  }

  function toolCard(t, opts) {
    opts = opts || {};
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ps-tcard' + (opts.big ? ' is-big' : '');
    btn.innerHTML = `
      <span class="ps-tcard-ico" aria-hidden="true">${t.icon || '📄'}</span>
      <span class="ps-tcard-body">
        <span class="ps-tcard-name">${escapeHtml(t.label)}</span>
        <span class="ps-tcard-desc">${escapeHtml(t.desc || '')}</span>
        ${t.engine === 'worker' ? '<span class="ps-tcard-tag">ต้องใช้เครื่องลูกข่าย</span>' : ''}
      </span>`;
    btn.addEventListener('click', () => openTool(t.id, opts.files));
    return btn;
  }

  function renderPopularStrip() {
    const strip = $('popular-tools');
    if (!strip) return;
    strip.innerHTML = '';
    for (const id of POPULAR_IDS) {
      const t = tools.get(id);
      if (t) strip.appendChild(toolCard(t, { big: true }));
    }
  }

  function renderAllTools() {
    const chips = $('group-chips');
    const grid = $('all-tools');
    if (!chips || !grid) return;
    chips.innerHTML = '';
    for (const gid of ['all'].concat(GROUP_ORDER)) {
      const g = GROUPS[gid];
      const n = gid === 'all' ? toolOrder.length : getToolsByGroup(gid).length;
      if (!n) continue;
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'ps-chip' + (homeGroup === gid ? ' is-active' : '');
      c.textContent = gid === 'all' ? `ทั้งหมด (${n})` : `${g.icon} ${g.label} (${n})`;
      c.addEventListener('click', () => { homeGroup = gid; renderAllTools(); });
      chips.appendChild(c);
    }
    $('all-tools-count').textContent = `${toolOrder.length} อย่าง`;
    grid.innerHTML = '';
    const groups = homeGroup === 'all' ? GROUP_ORDER : [homeGroup];
    for (const gid of groups) {
      const list = getToolsByGroup(gid);
      if (!list.length) continue;
      if (homeGroup === 'all') {
        const h = document.createElement('div');
        h.className = 'ps-tgroup-head';
        h.textContent = `${GROUPS[gid].icon} ${GROUPS[gid].label}`;
        grid.appendChild(h);
      }
      for (const t of list) grid.appendChild(toolCard(t));
    }
  }

  function searchTools(query) {
    const q = (query || '').trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    const scored = [];
    for (const id of toolOrder) {
      const t = tools.get(id);
      if (!t) continue;
      const name = t.label.toLowerCase();
      const hay = [name, (t.desc || '').toLowerCase(), t.id, (KEYWORDS[t.id] || '').toLowerCase(), (GROUPS[t.group] ? GROUPS[t.group].label : '')].join(' ');
      if (!words.every((w) => hay.includes(w))) continue;
      const score = (name.includes(q) ? 3 : 0) + ((KEYWORDS[t.id] || '').toLowerCase().includes(q) ? 2 : 0) + (POPULAR_IDS.includes(id) ? 1 : 0);
      scored.push({ t, score });
    }
    // Description-only hits are noisy ("เซ็น" ⊂ "เปอร์เซ็นต์"), so drop them when better matches exist.
    const best = scored.some((x) => x.score >= 2);
    return scored.filter((x) => !best || x.score >= 2).sort((a, b) => b.score - a.score).map((x) => x.t);
  }

  function showHome(skipHash) {
    if (window.PdfStudio && typeof window.PdfStudio.closeDocument === 'function') {
      window.PdfStudio.closeDocument(true);
    }
    cleanupMountedEditor();
    state.currentToolId = null;
    state.files = [];
    $('view-home').hidden = false;
    $('view-tool').hidden = true;
    document.title = 'PDF Studio — จัดการไฟล์ PDF ง่ายๆ';
    if (!skipHash && location.hash !== '#home' && location.hash !== '') {
      history.pushState(null, '', '#home');
    }
    renderRecentFiles();
  }

  function cleanupMountedEditor() {
    if (state.mountedEditor && typeof state.mountedEditor.destroy === 'function') {
      try { state.mountedEditor.destroy(); } catch {}
    }
    state.mountedEditor = null;
    const ed = $('editor');
    if (ed) ed.innerHTML = '';
  }

  function acceptAttrForTool(def) {
    if (!def.accept || !def.accept.length) return '';
    return def.accept.map((e) => (e.startsWith('.') ? e : '.' + e)).join(',');
  }

  async function openTool(toolId, preloadFiles) {
    const def = tools.get(toolId);
    if (!def) {
      notify('ไม่พบเครื่องมือที่เลือก', 'error');
      showHome();
      return;
    }

    if (window.PdfStudio && typeof window.PdfStudio.closeDocument === 'function') {
      window.PdfStudio.closeDocument(true);
    }
    cleanupMountedEditor();
    closeNextMenu();
    state.currentToolId = toolId;
    state.results = [];
    const nb1 = $('interactive-next'); if (nb1) { nb1.hidden = true; nb1.innerHTML = ''; }
    const nb2 = $('tool-results-next'); if (nb2) { nb2.hidden = true; nb2.innerHTML = ''; }
    if (Array.isArray(preloadFiles)) {
      state.files = preloadFiles.slice();
    } else {
      state.files = [];
    }

    if (location.hash !== `#tool=${toolId}`) {
      history.pushState(null, '', `#tool=${toolId}`);
    }

    $('view-home').hidden = true;
    $('view-tool').hidden = false;
    document.title = `${def.label} — PDF Studio`;
    window.scrollTo(0, 0);
    $('tool-icon').textContent = def.icon || '📄';
    $('tool-title').textContent = def.label;
    $('tool-desc').textContent = def.desc || '';

    const badge = $('tool-engine-badge');
    if (def.engine === 'worker') {
      badge.className = 'ps-badge ps-badge-worker';
      badge.textContent = '🖥️ ใช้เครื่องลูกข่าย';
      const caps = await fetchCapabilities();
      const online = (caps.nodes || []).filter((n) => n.online);
      const notice = $('tool-worker-notice');
      if (online.length === 0) {
        notice.hidden = false;
        notice.textContent = '⚠️ ตอนนี้เครื่องลูกข่ายปิดอยู่ งานนี้จะยังทำไม่ได้ — เปิดเครื่องลูกข่ายก่อนแล้วลองใหม่';
      } else {
        notice.hidden = false;
        notice.textContent = '✅ เครื่องลูกข่ายพร้อมทำงาน';
      }
    } else {
      badge.className = 'ps-badge ps-badge-browser';
      badge.textContent = '🔒 ทำในเครื่องคุณ';
      $('tool-worker-notice').hidden = true;
    }

    if (def.interactive) {
      $('standard-workspace').hidden = true;
      $('interactive-workspace').hidden = false;
      setupInteractiveTool(def);
    } else {
      $('standard-workspace').hidden = false;
      $('interactive-workspace').hidden = true;
      setupStandardTool(def);
    }
  }

  /* ==================== Steps (1 เลือกไฟล์ → 2 ตั้งค่า → 3 ผลลัพธ์) ==================== */
  function setStep(n, labels) {
    const ol = $('tool-steps');
    if (!ol) return;
    ol.querySelectorAll('li').forEach((li) => {
      const k = Number(li.dataset.step);
      li.classList.toggle('is-done', k < n);
      li.classList.toggle('is-active', k === n);
      if (labels && labels[k - 1]) li.querySelector('span').textContent = labels[k - 1];
    });
  }

  /** "Pick from my files" shortcut under a dropzone, so people don't have to re-upload. */
  async function renderRecentPicker(afterEl, pickerId, def, onPick) {
    let box = $(pickerId);
    if (!box) {
      box = document.createElement('div');
      box.id = pickerId;
      box.className = 'ps-recent-pick';
      afterEl.parentNode.insertBefore(box, afterEl.nextSibling);
    }
    box.innerHTML = '';
    box.hidden = true;
    if (!toolNeedsFile(def)) return;
    const accept = (def.accept || []).map((a) => a.toLowerCase().replace(/^\./, ''));
    const seen = new Set();
    const items = (await listRecentFiles()).filter((it) => {
      const k = `${it.name}|${it.size}`;
      if (!it.blob || !accept.includes(extOf(it.name)) || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 6);
    if (!items.length || state.currentToolId !== def.id || state.files.length) return;
    const lab = document.createElement('div');
    lab.className = 'ps-muted';
    lab.textContent = 'หรือเลือกจากไฟล์ของฉัน:';
    box.appendChild(lab);
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ps-pick-chip';
      b.title = it.name;
      b.innerHTML = `${fileIcon(extOf(it.name))} <span>${escapeHtml(it.name)}</span>`;
      b.addEventListener('click', () => onPick(toFile(it)));
      box.appendChild(b);
    }
    box.hidden = false;
  }

  /* ==================== Standard Tool UI ==================== */
  function toolNeedsFile(def) {
    return !Array.isArray(def.accept) || def.accept.length > 0;
  }

  function setupStandardTool(def) {
    const needsFile = toolNeedsFile(def);
    const input = $('tool-file-input');
    input.accept = acceptAttrForTool(def);
    input.multiple = !!def.multiple;

    const dropzone = $('tool-dropzone');
    if (dropzone) dropzone.hidden = !needsFile;
    if (!needsFile) {
      state.files = [];
      const previewCard = $('tool-preview-card');
      if (previewCard) previewCard.hidden = true;
    }

    const acceptLabel = (def.accept && def.accept.length)
      ? def.accept.map((x) => x.toUpperCase()).join(', ')
      : 'ทุกไฟล์';
    $('tool-drop-sub').textContent = `รองรับ: ${acceptLabel}${def.multiple ? ' (เลือกได้หลายไฟล์)' : ' (1 ไฟล์)'}`;

    $('tool-results-card').hidden = true;
    $('tool-error-box').hidden = true;
    $('tool-progress-wrap').hidden = true;

    $('btn-run-tool').textContent = `▶ ${def.runLabel || def.label}`;
    $('btn-add-more-files').hidden = !def.multiple;
    renderToolOptions(def);
    renderToolFilesList(def);
    renderRecentPicker($('tool-dropzone'), 'tool-recent-pick', def, (f) => {
      state.files = def.multiple ? state.files.concat([f]) : [f];
      renderToolFilesList(def);
    });
  }

  function renderToolOptions(def) {
    const form = $('tool-options-form');
    form.innerHTML = '';
    const opts = def.options || [];
    if (!opts.length) {
      form.innerHTML = '<div class="ps-muted">ไม่ต้องตั้งค่าอะไร กดปุ่มด้านล่างได้เลย</div>';
      return;
    }

    for (const o of opts) {
      const wrap = document.createElement('div');
      wrap.className = 'ps-field' + (o.type === 'checkbox' ? ' ps-field-row' : '');
      const id = `opt-${o.key}`;

      if (o.type === 'checkbox') {
        wrap.innerHTML = `
          <label class="ps-label" for="${id}">${escapeHtml(o.label)}</label>
          <input type="checkbox" id="${id}" data-opt="${escapeHtml(o.key)}" ${o.default ? 'checked' : ''} />
        `;
      } else if (o.type === 'select') {
        const choicesHtml = (o.choices || []).map((c) =>
          `<option value="${escapeHtml(c.value)}" ${c.value === o.default ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
        ).join('');
        wrap.innerHTML = `
          <label class="ps-label" for="${id}">${escapeHtml(o.label)}</label>
          <select class="ps-select" id="${id}" data-opt="${escapeHtml(o.key)}">${choicesHtml}</select>
        `;
      } else if (o.type === 'textarea') {
        wrap.innerHTML = `
          <label class="ps-label" for="${id}">${escapeHtml(o.label)}</label>
          <textarea class="ps-textarea" id="${id}" data-opt="${escapeHtml(o.key)}" rows="3" placeholder="${escapeHtml(o.placeholder || '')}">${escapeHtml(o.default ?? '')}</textarea>
        `;
      } else if (o.type === 'range') {
        wrap.innerHTML = `
          <label class="ps-label" for="${id}">${escapeHtml(o.label)}</label>
          <div class="ps-range-wrap">
            <input type="range" id="${id}" data-opt="${escapeHtml(o.key)}" min="${o.min ?? 0}" max="${o.max ?? 100}" step="${o.step ?? 1}" value="${o.default ?? 50}" />
            <span id="${id}-val" class="ps-muted">${o.default ?? 50}</span>
          </div>
        `;
        const rangeEl = wrap.querySelector('input');
        const valEl = wrap.querySelector(`#${id}-val`);
        rangeEl.addEventListener('input', () => { valEl.textContent = rangeEl.value; });
      } else if (o.type === 'file') {
        wrap.innerHTML = `
          <label class="ps-label" for="${id}">${escapeHtml(o.label)}</label>
          <input type="file" class="ps-input" id="${id}" data-opt="${escapeHtml(o.key)}" ${o.accept ? `accept="${escapeHtml(o.accept)}"` : ''} />
        `;
      } else {
        const type = ['number', 'color', 'password', 'text'].includes(o.type) ? o.type : 'text';
        wrap.innerHTML = `
          <label class="ps-label" for="${id}">${escapeHtml(o.label)}</label>
          <input type="${type}" class="ps-input" id="${id}" data-opt="${escapeHtml(o.key)}"
            value="${escapeHtml(o.default ?? '')}"
            ${o.min !== undefined ? `min="${o.min}"` : ''}
            ${o.max !== undefined ? `max="${o.max}"` : ''}
            ${o.step !== undefined ? `step="${o.step}"` : ''}
            placeholder="${escapeHtml(o.placeholder || '')}" />
        `;
      }
      form.appendChild(wrap);
    }
  }

  function readToolOptions(def) {
    const out = {};
    for (const o of (def.options || [])) {
      const el = document.querySelector(`[data-opt="${o.key}"]`);
      if (!el) {
        out[o.key] = o.default;
        continue;
      }
      if (o.type === 'checkbox') out[o.key] = !!el.checked;
      else if (o.type === 'number' || o.type === 'range') out[o.key] = Number(el.value);
      else if (o.type === 'file') out[o.key] = el.files && el.files[0] ? el.files[0] : null;
      else out[o.key] = el.value;
    }
    return out;
  }

  function renderToolFilesList(def) {
    const card = $('tool-files-card');
    const list = $('tool-files-list');
    const countEl = $('tool-files-count');
    const runBtn = $('btn-run-tool');

    const needsFile = toolNeedsFile(def);
    countEl.textContent = state.files.length;
    const hasFiles = state.files.length > 0;
    card.hidden = !needsFile || !hasFiles;
    runBtn.disabled = needsFile && !hasFiles;
    // Progressive disclosure: settings only appear once there is something to work on.
    $('tool-options-card').hidden = needsFile && !hasFiles;
    $('tool-dropzone').hidden = !needsFile || hasFiles;
    const pick = $('tool-recent-pick');
    if (pick && hasFiles) pick.hidden = true;
    if ($('tool-results-card').hidden) setStep(needsFile && !hasFiles ? 1 : 2);
    list.innerHTML = '';

    let dragIdx = -1;
    state.files.forEach((file, idx) => {
      const li = document.createElement('li');
      li.className = 'ps-file-item';
      if (def.multiple) li.draggable = true;

      li.innerHTML = `
        <div class="ps-file-meta">
          <div class="ps-file-name">${def.multiple ? '⠿ ' : ''}${escapeHtml(file.name)}</div>
          <div class="ps-file-sub">${formatBytes(file.size)}<span data-pages></span></div>
        </div>
        <div class="ps-file-actions">
          ${def.multiple && idx > 0 ? `<button type="button" class="ps-icon-btn" data-up="${idx}" title="เลื่อนขึ้น">↑</button>` : ''}
          ${def.multiple && idx < state.files.length - 1 ? `<button type="button" class="ps-icon-btn" data-down="${idx}" title="เลื่อนลง">↓</button>` : ''}
          <button type="button" class="ps-icon-btn" data-rm="${idx}" title="เอาออก">✕</button>
        </div>
      `;

      if (def.multiple) {
        li.addEventListener('dragstart', () => { dragIdx = idx; li.classList.add('dragging'); });
        li.addEventListener('dragend', () => { li.classList.remove('dragging'); });
        li.addEventListener('dragover', (e) => e.preventDefault());
        li.addEventListener('drop', (e) => {
          e.preventDefault();
          if (dragIdx < 0 || dragIdx === idx) return;
          const [moved] = state.files.splice(dragIdx, 1);
          state.files.splice(idx, 0, moved);
          renderToolFilesList(def);
        });
      }

      const upBtn = li.querySelector('[data-up]');
      if (upBtn) upBtn.addEventListener('click', () => {
        [state.files[idx - 1], state.files[idx]] = [state.files[idx], state.files[idx - 1]];
        renderToolFilesList(def);
      });
      const downBtn = li.querySelector('[data-down]');
      if (downBtn) downBtn.addEventListener('click', () => {
        [state.files[idx], state.files[idx + 1]] = [state.files[idx + 1], state.files[idx]];
        renderToolFilesList(def);
      });
      li.querySelector('[data-rm]').addEventListener('click', () => {
        state.files.splice(idx, 1);
        renderToolFilesList(def);
      });
      list.appendChild(li);
      fillPageCount(file, li.querySelector('[data-pages]'));
    });

    updateFilesTotal();
    renderFirstFilePreview();
  }

  const pageCountCache = new WeakMap();
  async function getPageCount(file) {
    if (extOf(file.name) !== 'pdf') return pageCountCache.has(file) ? pageCountCache.get(file) : null;
    if (pageCountCache.has(file)) return pageCountCache.get(file);
    try {
      const doc = await loadPdf(file);
      const n = doc.getPageCount();
      pageCountCache.set(file, n);
      return n;
    } catch {
      return null;
    }
  }
  async function fillPageCount(file, span) {
    if (!span) return;
    const n = await getPageCount(file);
    if (n) span.textContent = ` · ${n} หน้า`;
    updateFilesTotal();
  }
  async function updateFilesTotal() {
    const el = $('tool-files-total');
    if (!el) return;
    const def = tools.get(state.currentToolId);
    const pdfs = state.files.filter((f) => extOf(f.name) === 'pdf');
    if (!def || !def.multiple || pdfs.length < 2) { el.hidden = !(def && def.multiple && state.files.length === 1); el.textContent = 'ต้องการไฟล์อย่างน้อย 2 ไฟล์ — กด "+ เพิ่มไฟล์"'; return; }
    const counts = await Promise.all(state.files.map(getPageCount));
    if (counts.some((c) => !c)) { el.hidden = true; return; }
    const total = counts.reduce((a, b) => a + b, 0);
    el.hidden = false;
    el.textContent = `รวมทั้งหมด ${total} หน้า — รวมไฟล์เสร็จแล้วกด "ลบ / จัดเรียงหน้า" เพื่อเอาหน้าที่ไม่ต้องการออกได้ทันที`;
  }

  let previewSeq = 0;
  async function renderFirstFilePreview() {
    const seq = ++previewSeq;
    const card = $('tool-preview-card');
    const box = $('tool-preview-box');
    const meta = $('tool-preview-meta');
    if (!state.files.length) {
      card.hidden = true;
      box.innerHTML = '';
      return;
    }

    const first = state.files[0];
    const ext = extOf(first.name);
    if (ext === 'pdf') {
      card.hidden = false;
      box.innerHTML = '<span class="ps-muted">กำลังสร้างตัวอย่าง...</span>';
      meta.textContent = '';
      let doc = null;
      try {
        doc = await openPdfjs(first);
        if (seq !== previewSeq) return;
        meta.textContent = `${doc.numPages} หน้า`;
        const { canvas } = await renderPage(doc, 1, 0.7);
        if (seq !== previewSeq) return;
        box.innerHTML = '';
        box.appendChild(canvas);
      } catch {
        if (seq === previewSeq) card.hidden = true;
      } finally {
        if (doc && typeof doc.destroy === 'function') {
          try { doc.destroy(); } catch (_) {}
        }
      }
    } else if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
      card.hidden = false;
      meta.textContent = formatBytes(first.size);
      const url = URL.createObjectURL(first);
      box.innerHTML = '';
      const img = document.createElement('img');
      img.src = url;
      img.onload = () => URL.revokeObjectURL(url);
      img.onerror = () => URL.revokeObjectURL(url);
      box.appendChild(img);
    } else {
      card.hidden = true;
      box.innerHTML = '';
    }
  }

  async function runActiveStandardTool() {
    const def = tools.get(state.currentToolId);
    if (!def) return;
    const needsFile = toolNeedsFile(def);
    if (needsFile && !state.files.length) return;

    const runBtn = $('btn-run-tool');
    const cancelBtn = $('btn-cancel-tool');
    const progWrap = $('tool-progress-wrap');
    const progFill = $('tool-progress-fill');
    const progText = $('tool-progress-text');
    const errBox = $('tool-error-box');
    const resCard = $('tool-results-card');

    errBox.hidden = true;
    resCard.hidden = true;
    progWrap.hidden = false;
    progFill.style.width = '5%';
    progText.textContent = 'กำลังเริ่มทำงาน...';

    const ac = new AbortController();
    state.abortController = ac;
    runBtn.disabled = true;
    cancelBtn.hidden = false;

    const inputTotalBytes = state.files.reduce((s, f) => s + (f.size || 0), 0);

    const ctx = buildCtx({
      files: state.files.slice(),
      opts: readToolOptions(def),
      signal: ac.signal,
      onProgress: (pct, msg) => {
        progFill.style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
        if (msg) progText.textContent = msg;
      },
    });

    try {
      const outputs = await def.run(ctx);
      if (ac.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      state.results = Array.isArray(outputs) ? outputs : [];
      progFill.style.width = '100%';
      progText.textContent = 'เสร็จสมบูรณ์';
      renderResults(state.results, inputTotalBytes, def.label);
      setStep(3);
      progWrap.hidden = true;
      $('tool-results-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
      await saveRecentFiles(state.results, def.label, { sources: ctx.files || state.files });
      notify(`${def.label} เสร็จสมบูรณ์`, 'success');
    } catch (err) {
      if (err && err.name === 'AbortError') {
        progText.textContent = 'ยกเลิกการทำงานแล้ว';
      } else {
        errBox.hidden = false;
        errBox.textContent = (err && err.message) ? err.message : 'เกิดข้อผิดพลาดระหว่างประมวลผล';
        progWrap.hidden = true;
      }
    } finally {
      state.abortController = null;
      runBtn.disabled = needsFile && state.files.length === 0;
      cancelBtn.hidden = true;
    }
  }

  function renderResults(outputs, inputTotalBytes, toolLabel) {
    const card = $('tool-results-card');
    const list = $('tool-results-list');
    const summary = $('tool-results-summary');
    const zipBtn = $('btn-download-all-zip');

    card.hidden = false;
    list.innerHTML = '';

    const outTotalBytes = outputs.reduce((s, o) => s + (o.blob ? o.blob.size : 0), 0);
    let summaryText = `ได้ ${outputs.length} ไฟล์ (${formatBytes(outTotalBytes)}) · เก็บไว้ใน "ไฟล์ของฉัน" แล้ว`;
    if (inputTotalBytes > 0 && outputs.length === 1 && state.files.length === 1 && outTotalBytes < inputTotalBytes) {
      const savedPct = Math.round(((inputTotalBytes - outTotalBytes) / inputTotalBytes) * 100);
      if (savedPct > 0) summaryText += ` — ลดขนาดลง ${savedPct}%`;
    }
    summary.textContent = summaryText;
    zipBtn.hidden = outputs.length <= 1;

    for (const out of outputs) {
      const li = document.createElement('li');
      li.className = 'ps-result-item';
      li.innerHTML = `
        <div class="ps-file-meta">
          <div class="ps-file-name">${escapeHtml(out.name)}</div>
          <div class="ps-file-sub">${formatBytes(out.blob ? out.blob.size : 0)} · ${escapeHtml(toolLabel)}</div>
        </div>
        <div class="ps-file-actions">
          ${isViewable(out.name) ? '<button type="button" class="ps-btn ps-btn-secondary" data-view>👁️ เปิดดู</button>' : ''}
          <button type="button" class="ps-btn ps-btn-primary" data-dl>⬇️ ดาวน์โหลด</button>
        </div>
      `;
      li.querySelector('[data-dl]').addEventListener('click', () => triggerDownload(out.blob, out.name));
      const vb = li.querySelector('[data-view]');
      if (vb) vb.addEventListener('click', () => openViewer(resultItem(out, toolLabel)));
      list.appendChild(li);
    }

    let next = $('tool-results-next');
    if (!next) {
      next = document.createElement('div');
      next.id = 'tool-results-next';
      next.className = 'ps-next-bar';
      list.parentNode.insertBefore(next, list.nextSibling);
    }
    renderNextActions(next, outputs);
  }

  /* ==================== Interactive Tool UI ==================== */
  function setupInteractiveTool(def) {
    const input = $('interactive-file-input');
    input.accept = acceptAttrForTool(def);
    input.multiple = !!def.multiple;

    const acceptLabel = (def.accept && def.accept.length)
      ? def.accept.map((x) => x.toUpperCase()).join(', ')
      : 'PDF';
    $('interactive-drop-sub').textContent = `รองรับ: ${acceptLabel}`;
    $('interactive-error').hidden = true;
    setStep(1, ['เลือกไฟล์', 'แก้ไขบนหน้ากระดาษ', 'กด "💾 บันทึกเสร็จสิ้น"']);
    renderRecentPicker($('interactive-empty'), 'interactive-recent-pick', def, (f) => {
      state.files = [f];
      mountInteractiveFile(def, f);
    });

    if (state.files.length > 0) {
      mountInteractiveFile(def, state.files[0]);
    } else {
      $('interactive-empty').hidden = false;
      $('interactive-active').hidden = true;
    }
  }

  async function mountInteractiveFile(def, file) {
    cleanupMountedEditor();
    $('interactive-empty').hidden = true;
    const ip = $('interactive-recent-pick'); if (ip) ip.hidden = true;
    $('interactive-active').hidden = false;
    setStep(2, ['เลือกไฟล์', 'แก้ไขบนหน้ากระดาษ', 'กด "💾 บันทึกเสร็จสิ้น"']);
    $('interactive-filename').textContent = file.name;
    $('interactive-status').textContent = 'กำลังโหลดตัวแก้ไข...';
    $('interactive-error').hidden = true;

    const ctx = buildCtx({
      files: state.files.length ? state.files.slice() : [file],
      opts: {},
      signal: new AbortController().signal,
      onProgress: (pct, msg) => {
        $('interactive-status').textContent = msg || `${pct}%`;
      },
    });

    try {
      state.mountedEditor = await def.mount($('editor'), ctx);
      $('interactive-status').textContent = 'แก้ไขได้เลย เสร็จแล้วกดปุ่มแดง →';
    } catch (err) {
      $('interactive-error').hidden = false;
      $('interactive-error').textContent = (err && err.message) ? err.message : 'ไม่สามารถเปิดไฟล์ในเครื่องมือนี้ได้';
      $('interactive-status').textContent = '';
    }
  }

  function buildCtx({ files, opts, signal, onProgress }) {
    return {
      files,
      opts,
      signal,
      PDFLib: window.PDFLib,
      JSZip: window.JSZip,
      fontkit: window.fontkit,
      getPdfjs,
      loadPdf,
      openPdfjs,
      renderPage,
      canvasToBlob,
      embedThaiFont,
      ocr,
      askPassword,
      progress: onProgress || (() => {}),
      worker: {
        convert: (file, op, wOpts) => workerConvert(file, op, wOpts, onProgress, signal),
        capabilities: () => fetchCapabilities(true),
      },
      utils: { formatBytes, extOf, baseName, escapeHtml },
    };
  }

  /* ==================== Search & Home File Drop ==================== */
  function renderSearchDropdown(query) {
    const dd = $('search-results');
    const q = (query || '').trim().toLowerCase();
    if (!q) {
      dd.hidden = true;
      dd.innerHTML = '';
      return;
    }

    const matches = searchTools(q).slice(0, 10);

    dd.innerHTML = '';
    if (!matches.length) {
      dd.innerHTML = '<div class="ps-empty-state">ไม่พบ — ลองคำอื่น เช่น "รวม", "ลดขนาด", "เซ็น", "word"</div>';
    } else {
      for (const t of matches) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ps-flyout-item';
        btn.innerHTML = `
          <span class="ps-flyout-item-ico">${t.icon || '📄'}</span>
          <div class="ps-flyout-item-body">
            <div class="ps-flyout-item-name">${escapeHtml(t.label)}</div>
            <div class="ps-flyout-item-desc">${escapeHtml(GROUPS[t.group]?.label || '')} · ${escapeHtml(t.desc || '')}</div>
          </div>
        `;
        btn.addEventListener('click', () => {
          dd.hidden = true;
          $('tool-search').value = '';
          openTool(t.id, state.homeFiles.length && !$('view-home').hidden ? state.homeFiles : undefined);
        });
        dd.appendChild(btn);
      }
    }
    dd.hidden = false;
  }

  function handleHomeFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (!arr.length) return;
    state.homeFiles = arr;
    saveOriginalFiles(arr);

    const exts = arr.map((f) => extOf(f.name));
    const pdfCount = exts.filter((e) => e === 'pdf').length;
    const names = arr.map((f) => f.name);
    $('home-picked-summary').textContent = `ได้รับ ${arr.length} ไฟล์: ${names.slice(0, 3).join(', ')}${arr.length > 3 ? ' …' : ''}`;

    const IMG = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
    let ranked;
    if (exts.every((e) => IMG.includes(e))) ranked = ['images-to-pdf', 'image-to-text', 'scan-enhance', 'merge'];
    else if (pdfCount >= 2) ranked = ['merge'];
    else if (pdfCount === 1) ranked = ['page-manager', 'compress', 'edit-text', 'sign', 'pdf-to-word', 'split', 'rotate', 'protect'];
    else ranked = [];
    const usable = (t) => t && (!t.accept || !t.accept.length ? false : exts.every((e) => t.accept.map((a) => a.toLowerCase().replace(/^\./, '')).includes(e)));
    // With several files, lead with tools that actually take several files (merge, images → PDF).
    const fits = (t) => usable(t) && (arr.length === 1 || t.multiple);
    const top = ranked.map((id) => tools.get(id)).filter(fits);
    for (const id of toolOrder) {
      const t = tools.get(id);
      if (top.length >= 8) break;
      if (fits(t) && !top.includes(t)) top.push(t);
    }
    const rest = toolOrder.map((id) => tools.get(id)).filter((t) => usable(t) && !top.includes(t));

    const grid = $('home-suggested-tools');
    grid.innerHTML = '';
    if (arr.length === 1 && pdfCount === 1 && window.PdfStudio && typeof window.PdfStudio.openDocument === 'function') {
      const openCard = document.createElement('button');
      openCard.type = 'button';
      openCard.className = 'ps-tcard is-big';
      openCard.innerHTML = `
        <span class="ps-tcard-ico" aria-hidden="true">📄</span>
        <span class="ps-tcard-body">
          <span class="ps-tcard-name">เปิดดูและแก้ไขเอกสาร (เต็มหน้าจอ)</span>
          <span class="ps-tcard-desc">เปิดอ่าน แก้ไขข้อความ ลงนาม ไฮไลต์ แสตมป์ วาด และจัดการหน้าในหน้าเดียว</span>
        </span>
      `;
      openCard.addEventListener('click', () => {
        const f = state.homeFiles[0];
        window.PdfStudio.openDocument({ name: f.name, blob: f, size: f.size, kind: 'original', createdAt: Date.now() });
      });
      grid.appendChild(openCard);
    }
    for (const t of top) grid.appendChild(toolCard(t, { files: state.homeFiles }));
    if (!top.length) grid.innerHTML = '<div class="ps-empty-state">ยังไม่มีเครื่องมือที่รองรับไฟล์ชนิดนี้</div>';
    const more = $('btn-home-more-tools');
    more.hidden = !rest.length;
    more.textContent = `ดูเครื่องมืออื่นที่ใช้กับไฟล์นี้ได้ (${rest.length}) ▾`;
    more.onclick = () => {
      for (const t of rest) grid.appendChild(toolCard(t, { files: state.homeFiles }));
      more.hidden = true;
    };
    $('home-file-actions').hidden = false;
    $('home-file-actions').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ==================== Wire DOM Events ==================== */
  function wireDropzone(el, inputEl, onFiles) {
    el.addEventListener('click', (e) => {
      if (e.target === inputEl) return;
      inputEl.click();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inputEl.click();
      }
    });
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.classList.add('dragover');
    });
    el.addEventListener('dragleave', () => el.classList.remove('dragover'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        onFiles(e.dataTransfer.files);
      }
    });
    inputEl.addEventListener('change', () => {
      if (inputEl.files && inputEl.files.length) {
        onFiles(inputEl.files);
        inputEl.value = '';
      }
    });
  }

  function init() {
    $('brand-link').addEventListener('click', (e) => {
      e.preventDefault();
      showHome();
    });
    $('btn-back-home').addEventListener('click', () => showHome());
    $('btn-go-library').addEventListener('click', () => {
      if ($('view-home').hidden) showHome();
      libExpanded = true;
      renderRecentFiles();
      requestAnimationFrame(() => $('library').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    });

    document.addEventListener('click', (e) => {
      const sr = $('search-results');
      if (!sr.hidden && !sr.contains(e.target) && e.target !== $('tool-search')) {
        sr.hidden = true;
      }
    });
    $('tool-search').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = $('search-results').querySelector('button');
        if (first) first.click();
      }
      if (e.key === 'Escape') { $('search-results').hidden = true; e.target.blur(); }
    });

    $('tool-search').addEventListener('input', (e) => renderSearchDropdown(e.target.value));
    $('tool-search').addEventListener('focus', (e) => {
      if (e.target.value.trim()) renderSearchDropdown(e.target.value);
    });

    wireDropzone($('home-dropzone'), $('home-file-input'), handleHomeFiles);
    $('btn-clear-home-files').addEventListener('click', () => {
      state.homeFiles = [];
      $('home-file-actions').hidden = true;
    });
    $('btn-add-more-files').addEventListener('click', () => $('tool-file-input').click());
    $('btn-run-again').addEventListener('click', () => {
      const def = tools.get(state.currentToolId);
      if (!def) return;
      state.files = [];
      setupStandardTool(def);
    });

    wireDropzone($('tool-dropzone'), $('tool-file-input'), (fl) => {
      const def = tools.get(state.currentToolId);
      if (!def) return;
      const incoming = Array.from(fl);
      state.files = def.multiple ? state.files.concat(incoming) : [incoming[0]];
      saveOriginalFiles(incoming);
      renderToolFilesList(def);
    });

    $('btn-clear-tool-files').addEventListener('click', () => {
      const def = tools.get(state.currentToolId);
      state.files = [];
      if (def) renderToolFilesList(def);
    });

    $('btn-run-tool').addEventListener('click', runActiveStandardTool);
    $('btn-cancel-tool').addEventListener('click', () => {
      if (state.abortController) state.abortController.abort();
    });

    $('btn-download-all-zip').addEventListener('click', async () => {
      if (!state.results.length || !window.JSZip) return;
      const zip = new window.JSZip();
      const used = new Set();
      for (const r of state.results) {
        let name = r.name || 'file';
        if (used.has(name)) {
          const dot = name.lastIndexOf('.');
          const stem = dot > 0 ? name.slice(0, dot) : name;
          const ext = dot > 0 ? name.slice(dot) : '';
          let k = 2;
          while (used.has(`${stem}_${k}${ext}`)) k++;
          name = `${stem}_${k}${ext}`;
        }
        used.add(name);
        zip.file(name, r.blob);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      triggerDownload(blob, `${state.currentToolId || 'pdf-studio'}-results.zip`);
    });

    wireDropzone($('interactive-empty'), $('interactive-file-input'), (fl) => {
      const def = tools.get(state.currentToolId);
      if (!def || !fl.length) return;
      state.files = Array.from(fl);
      saveOriginalFiles(state.files);
      mountInteractiveFile(def, state.files[0]);
    });
    $('btn-interactive-change-file').addEventListener('click', () => $('interactive-file-input').click());

    $('btn-interactive-save').addEventListener('click', async () => {
      const def = tools.get(state.currentToolId);
      if (!def || !state.mountedEditor || typeof state.mountedEditor.apply !== 'function') return;
      const saveBtn = $('btn-interactive-save');
      const errBox = $('interactive-error');
      errBox.hidden = true;
      saveBtn.disabled = true;
      $('interactive-status').textContent = 'กำลังบันทึก...';
      try {
        const outputs = await state.mountedEditor.apply();
        if (outputs && outputs.length) {
          for (const out of outputs) triggerDownload(out.blob, out.name);
          await saveRecentFiles(outputs, def.label, { sources: state.files });
          notify(`บันทึก ${def.label} เรียบร้อย`, 'success');
          const nextBar = $('interactive-next');
          if (nextBar) renderNextActions(nextBar, outputs, true);
          setStep(3, ['เลือกไฟล์', 'แก้ไขบนหน้ากระดาษ', 'บันทึกแล้ว ✓']);
        }
        $('interactive-status').textContent = 'บันทึกแล้ว · ดาวน์โหลดให้แล้วและเก็บไว้ใน "ไฟล์ของฉัน"';
      } catch (err) {
        errBox.hidden = false;
        errBox.textContent = (err && err.message) ? err.message : 'บันทึกไม่สำเร็จ';
        $('interactive-status').textContent = '';
      } finally {
        saveBtn.disabled = false;
      }
    });

    $('btn-clear-recent').addEventListener('click', () => {
      if (confirm('ล้างไฟล์ทั้งหมดในคลัง? (ลบออกจากเบราว์เซอร์นี้ถาวร)')) clearAllRecentFiles();
    });
    $('viewer-close').addEventListener('click', closeViewer);
    $('viewer-zoom-in').addEventListener('click', () => zoomViewer(0.25));
    $('viewer-zoom-out').addEventListener('click', () => zoomViewer(-0.25));
    $('viewer-modal').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) closeViewer(); });
    $('viewer-download').addEventListener('click', () => { if (viewerItem) triggerDownload(viewerItem.blob, viewerItem.name); });
    $('viewer-newtab').addEventListener('click', () => { if (viewerUrl) window.open(viewerUrl, '_blank', 'noopener'); });

    // Video Guide Modal
    const guideModal = $('guide-modal');
    const guideVideo = $('guide-video');
    const guideChapters = $('guide-chapters');
    const updateActiveChapter = (sec) => {
      if (!guideChapters) return;
      const btns = Array.from(guideChapters.querySelectorAll('.ps-guide-chap'));
      let activeBtn = btns[0] || null;
      for (const b of btns) {
        const s = Number(b.dataset.seek || 0);
        if (sec + 0.3 >= s) activeBtn = b;
      }
      btns.forEach((b) => b.classList.toggle('is-active', b === activeBtn));
    };
    const openGuideModal = (startSec) => {
      if (!guideModal || !guideVideo) return;
      guideModal.hidden = false;
      if (Number.isFinite(startSec) && startSec >= 0) {
        const applySeek = () => {
          try { guideVideo.currentTime = startSec; } catch (_) {}
          updateActiveChapter(startSec);
          guideVideo.play().catch(() => {});
        };
        if (guideVideo.readyState >= 1) applySeek();
        else guideVideo.addEventListener('loadedmetadata', applySeek, { once: true });
      } else {
        updateActiveChapter(guideVideo.currentTime || 0);
        guideVideo.play().catch(() => {});
      }
    };
    const closeGuideModal = () => {
      if (!guideModal || guideModal.hidden) return;
      if (guideVideo) {
        try { guideVideo.pause(); } catch (_) {}
      }
      guideModal.hidden = true;
    };
    if ($('btn-open-guide')) $('btn-open-guide').addEventListener('click', () => openGuideModal());
    if ($('home-guide-btn')) $('home-guide-btn').addEventListener('click', () => openGuideModal(0));
    if ($('doc-btn-guide')) $('doc-btn-guide').addEventListener('click', () => openGuideModal(52));
    if ($('guide-close')) $('guide-close').addEventListener('click', closeGuideModal);
    if (guideModal) {
      guideModal.addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) closeGuideModal(); });
    }
    if (guideVideo) {
      guideVideo.addEventListener('timeupdate', () => updateActiveChapter(guideVideo.currentTime || 0));
    }
    if (guideChapters) {
      guideChapters.addEventListener('click', (e) => {
        const btn = e.target.closest('.ps-guide-chap');
        if (!btn || !guideVideo) return;
        const sec = Number(btn.dataset.seek || 0);
        openGuideModal(sec);
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && guideModal && !guideModal.hidden) {
        e.preventDefault();
        closeGuideModal();
      }
    });
    document.querySelectorAll('[data-lib-filter]').forEach((b) => b.addEventListener('click', () => {
      libFilter = b.dataset.libFilter;
      document.querySelectorAll('[data-lib-filter]').forEach((x) => x.classList.toggle('is-active', x === b));
      renderRecentFiles();
    }));
    $('recent-search').addEventListener('input', (e) => { libQuery = e.target.value; renderRecentFiles(); });

    window.addEventListener('hashchange', handleHashRoute);
    renderPopularStrip();
    renderAllTools();
    renderRecentFiles();
    fetchCapabilities();
    handleHashRoute();
  }

  function handleHashRoute() {
    const h = location.hash || '';
    const m = h.match(/^#tool=([a-z0-9-]+)$/i);
    if (m && tools.has(m[1])) {
      openTool(m[1]);
    } else {
      showHome(true);
    }
  }

  window.PdfStudio = {
    GROUPS,
    registerTool,
    openTool,
    showHome,
    buildCtx,
    makeNextButton,
    notify,
    async saveToLibrary(blob, name, toolLabel) {
      await saveRecentFiles([{ blob, name }], toolLabel || 'แก้ไขเอกสาร', { kind: 'result' });
    },
    getTools: () => toolOrder.map((id) => tools.get(id)),
    getTool: (id) => tools.get(id),
    utils: { formatBytes, extOf, baseName, escapeHtml, triggerDownload },
  };
  window.dispatchEvent(new Event('pdfstudio:ready'));

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
