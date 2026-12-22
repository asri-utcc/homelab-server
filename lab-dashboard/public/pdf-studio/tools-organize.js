(function () {
  'use strict';

  const S = window.PdfStudio;
  if (!S) return;

  function parsePageRanges(spec, totalPages) {
    const clean = (spec || '').trim();
    if (!clean) return [];
    const pages = [];
    for (const part of clean.split(',')) {
      const p = part.trim();
      if (!p) continue;
      const m = p.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        const a = Math.max(1, Math.min(totalPages, parseInt(m[1], 10)));
        const b = Math.max(1, Math.min(totalPages, parseInt(m[2], 10)));
        const step = a <= b ? 1 : -1;
        for (let i = a; step > 0 ? i <= b : i >= b; i += step) pages.push(i - 1);
      } else if (/^\d+$/.test(p)) {
        const n = parseInt(p, 10);
        if (n >= 1 && n <= totalPages) pages.push(n - 1);
      }
    }
    return pages;
  }

  function parseRangeGroups(spec, totalPages) {
    const groups = [];
    for (const part of (spec || '').split(',')) {
      const idxs = parsePageRanges(part, totalPages);
      if (idxs.length) groups.push(idxs);
    }
    return groups;
  }

  async function imageFileToPngBytes(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error('ไม่สามารถอ่านไฟล์รูปภาพ ' + file.name));
        i.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /* 1. Merge */
  S.registerTool({
    id: 'merge',
    group: 'organize',
    label: 'รวมไฟล์ PDF',
    desc: 'รวมไฟล์ PDF หลายไฟล์ (และรูปภาพ) เป็นไฟล์เดียว พร้อมลากเรียงลำดับ',
    icon: '🧩',
    accept: ['pdf', 'jpg', 'jpeg', 'png', 'webp'],
    multiple: true,
    engine: 'browser',
    options: [
      { key: 'outName', label: 'ชื่อไฟล์ผลลัพธ์', type: 'text', default: 'merged.pdf' },
    ],
    async run(ctx) {
      const outDoc = await ctx.PDFLib.PDFDocument.create();
      const total = ctx.files.length;
      for (let i = 0; i < total; i++) {
        if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const f = ctx.files[i];
        ctx.progress(Math.round((i / total) * 90), `กำลังรวมไฟล์ ${f.name}...`);
        const ext = ctx.utils.extOf(f.name);
        if (ext === 'pdf') {
          const src = await ctx.loadPdf(f);
          const copied = await outDoc.copyPages(src, src.getPageIndices());
          copied.forEach((p) => outDoc.addPage(p));
        } else {
          const pngBytes = await imageFileToPngBytes(f);
          const img = await outDoc.embedPng(pngBytes);
          const page = outDoc.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }
      }
      ctx.progress(95, 'กำลังบันทึกไฟล์...');
      const bytes = await outDoc.save();
      const name = (ctx.opts.outName || 'merged.pdf').replace(/\.pdf$/i, '') + '.pdf';
      return [{ name, blob: new Blob([bytes], { type: 'application/pdf' }) }];
    },
  });

  /* 2. Split */
  S.registerTool({
    id: 'split',
    group: 'organize',
    label: 'แยกไฟล์ PDF',
    desc: 'แบ่งไฟล์ออกเป็นหลายไฟล์ตามช่วงหน้า ทุก N หน้า หรือแยกทุกหน้า',
    icon: '✂️',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'mode',
        label: 'รูปแบบการแยก',
        type: 'select',
        default: 'every-page',
        choices: [
          { value: 'every-page', label: 'แยกทุกหน้า (หน้าละ 1 ไฟล์)' },
          { value: 'every-n', label: 'แยกทุกๆ N หน้า' },
          { value: 'ranges', label: 'แยกตามช่วงหน้า (เช่น 1-3,4-6)' },
        ],
      },
      { key: 'nPages', label: 'จำนวนหน้าต่อไฟล์ (โหมดทุก N หน้า)', type: 'number', default: 2, min: 1, max: 500 },
      { key: 'ranges', label: 'ช่วงหน้า (โหมดตามช่วง คั่นด้วยจุลภาค)', type: 'text', default: '1-2,3-4', placeholder: '1-3,4-6' },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const src = await ctx.loadPdf(f);
      const total = src.getPageCount();
      const base = ctx.utils.baseName(f.name);
      let groups = [];

      if (ctx.opts.mode === 'ranges') {
        groups = parseRangeGroups(ctx.opts.ranges, total);
        if (!groups.length) throw new Error('กรุณาระบุช่วงหน้าให้ถูกต้อง เช่น 1-3,4-6');
      } else if (ctx.opts.mode === 'every-n') {
        const step = Math.max(1, parseInt(ctx.opts.nPages, 10) || 1);
        for (let i = 0; i < total; i += step) {
          const g = [];
          for (let j = i; j < Math.min(total, i + step); j++) g.push(j);
          groups.push(g);
        }
      } else {
        for (let i = 0; i < total; i++) groups.push([i]);
      }

      const outputs = [];
      for (let gi = 0; gi < groups.length; gi++) {
        if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        ctx.progress(Math.round(((gi + 1) / groups.length) * 95), `กำลังสร้างส่วนที่ ${gi + 1}/${groups.length}...`);
        const outDoc = await ctx.PDFLib.PDFDocument.create();
        const copied = await outDoc.copyPages(src, groups[gi]);
        copied.forEach((p) => outDoc.addPage(p));
        const bytes = await outDoc.save();
        outputs.push({
          name: `${base}_part${gi + 1}.pdf`,
          blob: new Blob([bytes], { type: 'application/pdf' }),
        });
      }
      return outputs;
    },
  });

  /* 3. Rotate */
  S.registerTool({
    id: 'rotate',
    group: 'organize',
    label: 'หมุนหน้า PDF',
    desc: 'เปลี่ยนการวางแนวหน้ากระดาษ 90°, 180° หรือ 270°',
    icon: '🔃',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'angle',
        label: 'มุมที่ต้องการหมุน (ตามเข็มนาฬิกา)',
        type: 'select',
        default: '90',
        choices: [
          { value: '90', label: '90° ตามเข็มนาฬิกา' },
          { value: '180', label: '180° กลับหัว' },
          { value: '270', label: '270° (90° ทวนเข็มนาฬิกา)' },
        ],
      },
      { key: 'pages', label: 'หน้าที่ต้องการหมุน (เว้นว่าง = ทุกหน้า)', type: 'text', default: '', placeholder: 'เช่น 1,3-5' },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const doc = await ctx.loadPdf(f);
      const total = doc.getPageCount();
      const angle = parseInt(ctx.opts.angle, 10) || 90;
      const targets = (ctx.opts.pages || '').trim()
        ? new Set(parsePageRanges(ctx.opts.pages, total))
        : new Set(doc.getPageIndices());

      const pages = doc.getPages();
      pages.forEach((p, idx) => {
        if (targets.has(idx)) {
          const cur = p.getRotation().angle || 0;
          p.setRotation(ctx.PDFLib.degrees((cur + angle) % 360));
        }
      });

      const bytes = await doc.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_rotated.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* 4. Page Manager (Interactive) */
  S.registerTool({
    id: 'page-manager',
    group: 'organize',
    label: 'ลบ / จัดเรียงหน้า',
    desc: 'ลากเรียงลำดับ หมุน ลบ ทำซ้ำ แทรกหน้าว่าง หรือแทรกจาก PDF อื่น',
    icon: '📑',
    accept: ['pdf'],
    multiple: false,
    interactive: true,
    engine: 'browser',
    async mount(el, ctx) {
      const mainFile = ctx.files[0];
      const sources = [{ file: mainFile, doc: await ctx.loadPdf(mainFile) }];
      const pdfjsMain = await ctx.openPdfjs(mainFile);
      const openedPdfjs = [pdfjsMain];

      // Each item: { srcIdx, pageIdx, rot, blank, thumbUrl }
      const items = [];
      for (let p = 1; p <= pdfjsMain.numPages; p++) {
        ctx.progress(Math.round((p / pdfjsMain.numPages) * 100), `กำลังสร้างภาพตัวอย่างหน้า ${p}/${pdfjsMain.numPages}...`);
        const { canvas } = await ctx.renderPage(pdfjsMain, p, 0.45);
        items.push({
          srcIdx: 0,
          pageIdx: p - 1,
          rot: 0,
          blank: false,
          thumbUrl: canvas.toDataURL('image/jpeg', 0.75),
        });
      }

      el.innerHTML = `
        <div class="ps-pm-toolbar">
          <div class="ps-pm-row">
            <strong class="ps-pm-summary" data-act="summary"></strong>
            <button type="button" class="ps-btn ps-btn-ghost ps-btn-sm" data-act="sel-all">☑ เลือกทั้งหมด</button>
            <button type="button" class="ps-btn ps-btn-ghost ps-btn-sm" data-act="sel-none">☐ ล้างการเลือก</button>
            <button type="button" class="ps-btn ps-btn-danger ps-btn-sm" data-act="del-sel" disabled>🗑️ ลบที่เลือก</button>
            <button type="button" class="ps-btn ps-btn-ghost ps-btn-sm" data-act="undo" disabled>↶ เลิกทำ</button>
          </div>
          <div class="ps-pm-row">
            <label class="ps-pm-range">
              <span>ลบตามเลขหน้า</span>
              <input type="text" class="ps-input" data-act="range" placeholder="เช่น 3,4,9-10" autocomplete="off" />
            </label>
            <button type="button" class="ps-btn ps-btn-secondary ps-btn-sm" data-act="del-range">ลบหน้าเหล่านี้</button>
            <span class="ps-pm-sep"></span>
            <button type="button" class="ps-btn ps-btn-secondary ps-btn-sm" data-act="add-blank">➕ แทรกหน้าว่าง</button>
            <button type="button" class="ps-btn ps-btn-secondary ps-btn-sm" data-act="add-pdf">📄 แทรกจาก PDF อื่น</button>
            <button type="button" class="ps-btn ps-btn-secondary ps-btn-sm" data-act="reverse">⇅ กลับลำดับ</button>
            <input type="file" accept=".pdf" hidden data-act="file-input" />
          </div>
          <div class="ps-pm-msg ps-muted" data-act="msg">คลิกที่ภาพหน้าเพื่อเลือก แล้วกด "ลบที่เลือก" — หรือพิมพ์เลขหน้าที่ต้องการลบ แล้วกด "💾 บันทึกเสร็จสิ้น" ด้านบน</div>
        </div>
        <div class="ps-pm-grid" data-act="grid"></div>
      `;

      const $a = (k) => el.querySelector(`[data-act="${k}"]`);
      const grid = $a('grid');
      const extraInput = $a('file-input');
      const msgEl = $a('msg');
      let dragIdx = -1;
      const undoStack = [];

      function say(text, bad) {
        msgEl.textContent = text;
        msgEl.classList.toggle('ps-pm-msg-bad', !!bad);
      }
      function snapshot() {
        undoStack.push(items.map((it) => ({ ...it })));
        if (undoStack.length > 50) undoStack.shift();
      }
      function selCount() { return items.filter((it) => it.sel).length; }
      function deleteWhere(pred, doneText) {
        const keep = items.filter((it, i) => !pred(it, i));
        if (keep.length === items.length) { say('ไม่มีหน้าที่ตรงกับที่ระบุ', true); return; }
        if (!keep.length) { say('ลบทุกหน้าไม่ได้ ต้องเหลืออย่างน้อย 1 หน้า', true); return; }
        const removed = items.length - keep.length;
        snapshot();
        items.splice(0, items.length, ...keep);
        say(`${doneText(removed)} · เหลือ ${items.length} หน้า`);
        renderGrid();
      }

      function renderGrid() {
        grid.innerHTML = '';
        $a('summary').textContent = `${items.length} หน้า` + (selCount() ? ` · เลือก ${selCount()}` : '');
        const delBtn = $a('del-sel');
        delBtn.disabled = selCount() === 0;
        delBtn.textContent = selCount() ? `🗑️ ลบที่เลือก (${selCount()})` : '🗑️ ลบที่เลือก';
        $a('undo').disabled = undoStack.length === 0;
        items.forEach((item, idx) => {
          const card = document.createElement('div');
          card.className = 'ps-pm-card' + (item.sel ? ' selected' : '');
          card.draggable = true;
          card.innerHTML = `
            <label class="ps-pm-check" title="เลือกหน้านี้"><input type="checkbox" ${item.sel ? 'checked' : ''} /></label>
            <div class="ps-pm-thumb">
              ${item.blank
                ? '<span class="ps-muted">หน้าว่าง</span>'
                : `<img src="${item.thumbUrl}" style="transform: rotate(${item.rot}deg)" alt="หน้า ${idx + 1}" />`}
            </div>
            <div class="ps-pm-foot">
              <strong>หน้า ${idx + 1}</strong>
              <div class="ps-pm-btns">
                <button type="button" class="ps-icon-btn" data-op="rot" title="หมุน 90°">↻</button>
                <button type="button" class="ps-icon-btn" data-op="dup" title="ทำซ้ำ">⧉</button>
                <button type="button" class="ps-icon-btn" data-op="del" title="ลบหน้านี้">✕</button>
              </div>
            </div>
          `;

          card.addEventListener('dragstart', () => { dragIdx = idx; card.classList.add('dragging'); });
          card.addEventListener('dragend', () => card.classList.remove('dragging'));
          card.addEventListener('dragover', (e) => e.preventDefault());
          card.addEventListener('drop', (e) => {
            e.preventDefault();
            if (dragIdx < 0 || dragIdx === idx) return;
            snapshot();
            const [moved] = items.splice(dragIdx, 1);
            items.splice(idx, 0, moved);
            renderGrid();
          });

          const toggle = () => { item.sel = !item.sel; renderGrid(); };
          card.querySelector('.ps-pm-thumb').addEventListener('click', toggle);
          card.querySelector('.ps-pm-check input').addEventListener('change', toggle);
          card.querySelector('[data-op="rot"]').addEventListener('click', () => {
            snapshot();
            item.rot = (item.rot + 90) % 360;
            renderGrid();
          });
          card.querySelector('[data-op="dup"]').addEventListener('click', () => {
            snapshot();
            items.splice(idx + 1, 0, { ...item, sel: false });
            renderGrid();
          });
          card.querySelector('[data-op="del"]').addEventListener('click', () => {
            deleteWhere((it) => it === item, () => `ลบหน้า ${idx + 1} แล้ว`);
          });

          grid.appendChild(card);
        });
      }

      $a('sel-all').addEventListener('click', () => { items.forEach((it) => { it.sel = true; }); renderGrid(); });
      $a('sel-none').addEventListener('click', () => { items.forEach((it) => { it.sel = false; }); renderGrid(); });
      $a('del-sel').addEventListener('click', () => {
        deleteWhere((it) => it.sel, (n) => `ลบ ${n} หน้าแล้ว`);
      });
      function runRangeDelete() {
        const input = $a('range');
        const spec = input.value.trim();
        if (!spec) { say('พิมพ์เลขหน้าที่ต้องการลบก่อน เช่น 3,4 หรือ 9-10', true); return; }
        const set = new Set(parsePageRanges(spec, items.length));
        if (!set.size) { say(`ไม่พบเลขหน้าที่ถูกต้อง (มีหน้า 1-${items.length})`, true); return; }
        deleteWhere((it, i) => set.has(i), (n) => `ลบ ${n} หน้าแล้ว`);
        input.value = '';
      }
      $a('del-range').addEventListener('click', runRangeDelete);
      $a('range').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runRangeDelete(); } });
      $a('undo').addEventListener('click', () => {
        const prev = undoStack.pop();
        if (!prev) return;
        items.splice(0, items.length, ...prev);
        say(`เลิกทำแล้ว · ตอนนี้มี ${items.length} หน้า`);
        renderGrid();
      });
      $a('add-blank').addEventListener('click', () => {
        snapshot();
        items.push({ srcIdx: -1, pageIdx: -1, rot: 0, blank: true, thumbUrl: '' });
        renderGrid();
      });
      $a('reverse').addEventListener('click', () => {
        snapshot();
        items.reverse();
        renderGrid();
      });
      $a('add-pdf').addEventListener('click', () => extraInput.click());
      extraInput.addEventListener('change', async () => {
        const f = extraInput.files && extraInput.files[0];
        extraInput.value = '';
        if (!f) return;
        try {
          const doc = await ctx.loadPdf(f);
          const pdfjsDoc = await ctx.openPdfjs(f);
          openedPdfjs.push(pdfjsDoc);
          snapshot();
          const srcIdx = sources.length;
          sources.push({ file: f, doc });
          for (let p = 1; p <= pdfjsDoc.numPages; p++) {
            const { canvas } = await ctx.renderPage(pdfjsDoc, p, 0.45);
            items.push({
              srcIdx,
              pageIdx: p - 1,
              rot: 0,
              blank: false,
              thumbUrl: canvas.toDataURL('image/jpeg', 0.75),
            });
          }
          say(`แทรก ${pdfjsDoc.numPages} หน้าจาก "${f.name}" แล้ว`);
          renderGrid();
        } catch (err) {
          say('ไม่สามารถแทรกไฟล์ PDF นี้ได้: ' + ((err && err.message) || 'ไฟล์เสียหายหรือติดรหัสผ่าน'), true);
        }
      });

      renderGrid();

      return {
        async apply() {
          const outDoc = await ctx.PDFLib.PDFDocument.create();
          for (const item of items) {
            if (item.blank) {
              outDoc.addPage([595.28, 841.89]);
            } else {
              const srcDoc = sources[item.srcIdx].doc;
              const [copied] = await outDoc.copyPages(srcDoc, [item.pageIdx]);
              if (item.rot) {
                const cur = copied.getRotation().angle || 0;
                copied.setRotation(ctx.PDFLib.degrees((cur + item.rot) % 360));
              }
              outDoc.addPage(copied);
            }
          }
          const bytes = await outDoc.save();
          return [{
            name: `${ctx.utils.baseName(mainFile.name)}_organized.pdf`,
            blob: new Blob([bytes], { type: 'application/pdf' }),
          }];
        },
        destroy() {
          for (const d of openedPdfjs) {
            if (d && typeof d.destroy === 'function') {
              try { d.destroy(); } catch (_) {}
            }
          }
          openedPdfjs.length = 0;
          el.innerHTML = '';
        },
      };
    },
  });

  /* 5. Delete Pages */
  S.registerTool({
    id: 'delete-pages',
    group: 'organize',
    label: 'ลบหน้า',
    desc: 'ลบหน้าที่ไม่ต้องการออกจากไฟล์ PDF',
    icon: '🗑️',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      { key: 'pages', label: 'หน้าที่ต้องการลบ (เช่น 2,4-6)', type: 'text', default: '1', placeholder: '1,3-5' },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const src = await ctx.loadPdf(f);
      const total = src.getPageCount();
      const delSet = new Set(parsePageRanges(ctx.opts.pages, total));
      const keep = [];
      for (let i = 0; i < total; i++) {
        if (!delSet.has(i)) keep.push(i);
      }
      if (!keep.length) throw new Error('ไม่สามารถลบทุกหน้าออกจากเอกสารได้');
      const out = await ctx.PDFLib.PDFDocument.create();
      const copied = await out.copyPages(src, keep);
      copied.forEach((p) => out.addPage(p));
      const bytes = await out.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_deleted.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* 6. Extract Pages */
  S.registerTool({
    id: 'extract-pages',
    group: 'organize',
    label: 'ดึงหน้า PDF',
    desc: 'คัดแยกเฉพาะหน้าที่ต้องการออกมาเป็นไฟล์ใหม่',
    icon: '📤',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      { key: 'pages', label: 'หน้าที่ต้องการดึง (เช่น 1-3,5)', type: 'text', default: '1', placeholder: '1-3,5' },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const src = await ctx.loadPdf(f);
      const keep = parsePageRanges(ctx.opts.pages, src.getPageCount());
      if (!keep.length) throw new Error('ไม่พบหน้าที่ระบุในเอกสาร');
      const out = await ctx.PDFLib.PDFDocument.create();
      const copied = await out.copyPages(src, keep);
      copied.forEach((p) => out.addPage(p));
      const bytes = await out.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_extracted.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* 7. Reverse Pages */
  S.registerTool({
    id: 'reverse',
    group: 'organize',
    label: 'กลับลำดับหน้า',
    desc: 'เรียงลำดับหน้าจากหน้าสุดท้ายมาหน้าแรก',
    icon: '🔄',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [],
    async run(ctx) {
      const f = ctx.files[0];
      const src = await ctx.loadPdf(f);
      const indices = src.getPageIndices().reverse();
      const out = await ctx.PDFLib.PDFDocument.create();
      const copied = await out.copyPages(src, indices);
      copied.forEach((p) => out.addPage(p));
      const bytes = await out.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_reversed.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* 8. Page Numbers */
  S.registerTool({
    id: 'page-numbers',
    group: 'organize',
    label: 'ใส่เลขหน้า',
    desc: 'เพิ่มเลขหน้าลงในตำแหน่งที่ต้องการ (รองรับภาษาไทย)',
    icon: '🔢',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'position',
        label: 'ตำแหน่งเลขหน้า',
        type: 'select',
        default: 'bottom-center',
        choices: [
          { value: 'bottom-center', label: 'ล่างกลาง' },
          { value: 'bottom-right', label: 'ล่างขวา' },
          { value: 'bottom-left', label: 'ล่างซ้าย' },
          { value: 'top-center', label: 'บนกลาง' },
          { value: 'top-right', label: 'บนขวา' },
          { value: 'top-left', label: 'บนซ้าย' },
        ],
      },
      { key: 'format', label: 'รูปแบบข้อความ', type: 'text', default: 'หน้า {n}/{total}', placeholder: '{n} หรือ {n}/{total}' },
      { key: 'startNum', label: 'เริ่มนับจากเลข', type: 'number', default: 1, min: 1 },
      { key: 'fontSize', label: 'ขนาดตัวอักษร', type: 'number', default: 11, min: 6, max: 48 },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const doc = await ctx.loadPdf(f);
      const font = await ctx.embedThaiFont(doc);
      const pages = doc.getPages();
      const total = pages.length;
      const start = parseInt(ctx.opts.startNum, 10) || 1;
      const size = parseInt(ctx.opts.fontSize, 10) || 11;
      const fmt = ctx.opts.format || '{n}';
      const pos = ctx.opts.position || 'bottom-center';

      pages.forEach((page, i) => {
        const { width, height } = page.getSize();
        const text = fmt.replace(/\{n\}/g, String(start + i)).replace(/\{total\}/g, String(start + total - 1));
        const tw = font.widthOfTextAtSize(text, size);
        const margin = 24;
        let x = (width - tw) / 2;
        if (pos.endsWith('left')) x = margin;
        else if (pos.endsWith('right')) x = width - tw - margin;
        const y = pos.startsWith('top') ? height - margin - size : margin;
        page.drawText(text, { x, y, size, font, color: ctx.PDFLib.rgb(0.15, 0.15, 0.15) });
      });

      const bytes = await doc.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_numbered.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* 9. Header & Footer */
  S.registerTool({
    id: 'header-footer',
    group: 'organize',
    label: 'หัวกระดาษ / ท้ายกระดาษ',
    desc: 'เพิ่มข้อความหัวกระดาษและท้ายกระดาษภาษาไทย/อังกฤษทุกหน้า',
    icon: '📝',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      { key: 'header', label: 'ข้อความหัวกระดาษ (Header)', type: 'text', default: '', placeholder: 'เว้นว่างหากไม่ต้องการ' },
      { key: 'footer', label: 'ข้อความท้ายกระดาษ (Footer)', type: 'text', default: '', placeholder: 'เว้นว่างหากไม่ต้องการ' },
      { key: 'fontSize', label: 'ขนาดตัวอักษร', type: 'number', default: 10, min: 6, max: 36 },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const doc = await ctx.loadPdf(f);
      const font = await ctx.embedThaiFont(doc);
      const size = parseInt(ctx.opts.fontSize, 10) || 10;
      const header = (ctx.opts.header || '').trim();
      const footer = (ctx.opts.footer || '').trim();
      if (!header && !footer) throw new Error('กรุณากรอกข้อความหัวกระดาษหรือท้ายกระดาษอย่างน้อย 1 ช่อง');

      for (const page of doc.getPages()) {
        const { width, height } = page.getSize();
        if (header) {
          const w = font.widthOfTextAtSize(header, size);
          page.drawText(header, { x: (width - w) / 2, y: height - 24 - size, size, font });
        }
        if (footer) {
          const w = font.widthOfTextAtSize(footer, size);
          page.drawText(footer, { x: (width - w) / 2, y: 20, size, font });
        }
      }

      const bytes = await doc.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_hf.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* 10. N-Up */
  S.registerTool({
    id: 'n-up',
    group: 'organize',
    label: 'รวมหลายหน้าลงแผ่นเดียว (N-Up)',
    desc: 'จัดวาง 2 หรือ 4 หน้าลงในกระดาษ A4 แผ่นเดียว',
    icon: '🪟',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'perPage',
        label: 'จำนวนหน้าต่อแผ่น',
        type: 'select',
        default: '2',
        choices: [
          { value: '2', label: '2 หน้าต่อแผ่น (แนวนอน)' },
          { value: '4', label: '4 หน้าต่อแผ่น (2×2)' },
        ],
      },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const src = await ctx.loadPdf(f);
      const out = await ctx.PDFLib.PDFDocument.create();
      const n = parseInt(ctx.opts.perPage, 10) === 4 ? 4 : 2;
      const srcPages = src.getPages();
      const embedded = await out.embedPages(srcPages);

      const sheetW = n === 2 ? 841.89 : 595.28;
      const sheetH = n === 2 ? 595.28 : 841.89;
      const cols = 2;
      const rows = n === 2 ? 1 : 2;
      const cellW = sheetW / cols;
      const cellH = sheetH / rows;
      const pad = 12;

      for (let i = 0; i < embedded.length; i += n) {
        const sheet = out.addPage([sheetW, sheetH]);
        for (let k = 0; k < n && i + k < embedded.length; k++) {
          const ep = embedded[i + k];
          const col = k % cols;
          const row = Math.floor(k / cols);
          const scale = Math.min((cellW - pad * 2) / ep.width, (cellH - pad * 2) / ep.height);
          const dw = ep.width * scale;
          const dh = ep.height * scale;
          const x = col * cellW + (cellW - dw) / 2;
          const y = sheetH - (row + 1) * cellH + (cellH - dh) / 2;
          sheet.drawPage(ep, { x, y, width: dw, height: dh });
        }
      }

      const bytes = await out.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_${n}up.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* 11. Resize Pages */
  S.registerTool({
    id: 'resize-pages',
    group: 'organize',
    label: 'ปรับขนาดหน้ากระดาษ',
    desc: 'ปรับขนาดทุกหน้าให้เป็น A4, A3, A5, Letter หรือ Legal แบบพอดีหน้า',
    icon: '📐',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'size',
        label: 'ขนาดกระดาษปลายทาง',
        type: 'select',
        default: 'A4',
        choices: [
          { value: 'A4', label: 'A4 (210 × 297 mm)' },
          { value: 'A3', label: 'A3 (297 × 420 mm)' },
          { value: 'A5', label: 'A5 (148 × 210 mm)' },
          { value: 'Letter', label: 'Letter (8.5 × 11 in)' },
          { value: 'Legal', label: 'Legal (8.5 × 14 in)' },
        ],
      },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const src = await ctx.loadPdf(f);
      const out = await ctx.PDFLib.PDFDocument.create();
      const target = ctx.PDFLib.PageSizes[ctx.opts.size] || ctx.PDFLib.PageSizes.A4;
      const [tw, th] = target;
      const embedded = await out.embedPages(src.getPages());

      for (const ep of embedded) {
        const page = out.addPage([tw, th]);
        const scale = Math.min(tw / ep.width, th / ep.height);
        const dw = ep.width * scale;
        const dh = ep.height * scale;
        page.drawPage(ep, { x: (tw - dw) / 2, y: (th - dh) / 2, width: dw, height: dh });
      }

      const bytes = await out.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}_${ctx.opts.size || 'A4'}.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });
})();
