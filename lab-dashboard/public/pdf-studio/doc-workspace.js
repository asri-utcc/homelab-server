/**
 * PDF Studio — Full-Page Document Workspace (Viewer + All-in-One Editor)
 * Replaces the modal viewer for PDF files with a dedicated full-screen editor
 * reusing PageEditor, openSignatureModal, STAMP_PRESETS, and PDFLib export.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  let activeSession = null;
  let addMenuEl = null;

  function closeAddMenu() {
    if (addMenuEl) {
      addMenuEl.remove();
      addMenuEl = null;
    }
    document.removeEventListener('pointerdown', onAddMenuOutside, true);
  }
  function onAddMenuOutside(e) {
    if (addMenuEl && !addMenuEl.contains(e.target)) closeAddMenu();
  }

  function makeToolBtn(id, icon, label, title, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ps-doc-tool';
    b.dataset.docTool = id;
    b.title = title || label;
    b.innerHTML = `<span class="ps-doc-tool-ico" aria-hidden="true">${icon}</span><span class="ps-doc-tool-lbl">${label}</span>`;
    b.addEventListener('click', onClick);
    return b;
  }

  function makeDivider() {
    const d = document.createElement('span');
    d.className = 'ps-doc-div';
    d.setAttribute('aria-hidden', 'true');
    return d;
  }

  function initWorkspace(PdfStudio) {
    async function closeDocument(force) {
      closeAddMenu();
      if (!activeSession) {
        document.body.classList.remove('ps-in-doc');
        const v = $('view-document');
        if (v) v.hidden = true;
        return true;
      }
      if (!force && activeSession.isDirty()) {
        if (!confirm('มีการแก้ไขที่ยังไม่ได้บันทึก ต้องการออกจากหน้านี้โดยไม่บันทึกหรือไม่?')) {
          return false;
        }
      }
      if (activeSession.editor) {
        try { activeSession.editor.destroy(); } catch (_) {}
      }
      if (activeSession.printFrame) {
        activeSession.printFrame.remove();
      }
      if (activeSession.printUrl) {
        URL.revokeObjectURL(activeSession.printUrl);
      }
      document.removeEventListener('keydown', activeSession.onKey);
      activeSession = null;
      document.body.classList.remove('ps-in-doc');
      const v = $('view-document');
      if (v) v.hidden = true;
      const stage = $('doc-stage');
      if (stage) stage.innerHTML = '';
      const sb = $('doc-searchbar');
      if (sb) sb.hidden = true;
      return true;
    }

    async function openDocument(item) {
      if (!item || !item.blob) return;
      const kit = PdfStudio._editKit;
      if (!kit || !kit.PageEditor) {
        PdfStudio.notify && PdfStudio.notify('กำลังโหลดชุดเครื่องมือแก้ไข กรุณาลองอีกครั้งครับ', 'warn');
        return;
      }

      await closeDocument(true);

      // Hide other views & enter full-screen document mode
      const vh = $('view-home');
      const vt = $('view-tool');
      const vd = $('view-document');
      if (vh) vh.hidden = true;
      if (vt) vt.hidden = true;
      if (vd) vd.hidden = false;
      document.body.classList.add('ps-in-doc');
      if (location.hash !== '#doc') {
        history.pushState(null, '', '#doc');
      }

      const stage = $('doc-stage');
      stage.innerHTML = '<div style="padding:48px;text-align:center;color:#64748b;font-size:15px;">กำลังเปิดเอกสาร...</div>';

      const currentItem = {
        id: item.id || null,
        name: item.name || 'document.pdf',
        blob: item.blob,
        size: item.size || item.blob.size,
        kind: item.kind || 'original',
        toolLabel: item.toolLabel || '',
        createdAt: item.createdAt || Date.now(),
      };

      const state = {
        mode: 'select', // ribbon mode: select | text | edit-text | freehand | shape | highlight | stamp | hyperlink | note | redact
        shapeSub: 'rect', // line | arrow | rect | ellipse | whiteout
        highlightSub: 'highlight', // highlight | underline | strikeout
        stampPreset: kit.STAMP_PRESETS[0],
        stampCustomText: '',
        stampAngle: -14,
        stampIncludeDate: true,
        linkMode: 'url',
        linkUrl: 'https://',
        linkTargetPage: 1,
        linkUnderline: true,
        redactColor: '#000000',
        redactLabel: '',
        pageModified: false,
        searchMatches: [],
        searchIdx: -1,
        searchSeq: 0,
        textHitSeq: 0,
      };

      const imgPicker = document.createElement('input');
      imgPicker.type = 'file';
      imgPicker.accept = 'image/png,image/jpeg,image/webp';
      imgPicker.hidden = true;

      const pdfAppendPicker = document.createElement('input');
      pdfAppendPicker.type = 'file';
      pdfAppendPicker.accept = '.pdf,application/pdf';
      pdfAppendPicker.hidden = true;

      const session = {
        item: currentItem,
        state,
        editor: null,
        printFrame: null,
        printUrl: null,
        isDirty() {
          const objs = this.editor ? this.editor.objects.length : 0;
          return objs > 0 || state.pageModified;
        },
        onKey(e) {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
            e.preventDefault();
            toggleSearchBar(true);
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            const btn = $('doc-btn-done');
            if (btn && !btn.disabled) btn.click();
          } else if (e.key === 'Escape') {
            const sb = $('doc-searchbar');
            if (sb && !sb.hidden) toggleSearchBar(false);
          }
        },
      };
      activeSession = session;
      document.addEventListener('keydown', session.onKey);

      function updateHeader(rebuildMore) {
        $('doc-title').textContent = currentItem.name;
        const pages = session.editor ? session.editor.numPages : 0;
        const pageTxt = pages ? `${pages} หน้า · ` : '';
        $('doc-meta').textContent = `${pageTxt}${PdfStudio.utils.formatBytes(currentItem.size || currentItem.blob.size)}`;
        const dirty = session.isDirty();
        $('doc-dirty-badge').hidden = !dirty;
        const doneBtn = $('doc-btn-done');
        if (doneBtn) {
          doneBtn.textContent = dirty ? '✓ บันทึกและเสร็จสิ้น' : '✓ เสร็จสิ้น';
        }
        const moreSlot = $('doc-more-slot');
        if (moreSlot && (rebuildMore || !moreSlot.childNodes.length) && PdfStudio.makeNextButton) {
          moreSlot.innerHTML = '';
          const getLatestItem = async () => {
            if (!session.isDirty()) return currentItem;
            const res = await exportEditedBlob();
            return { ...currentItem, blob: res.blob, name: res.name, size: res.blob.size };
          };
          getLatestItem.itemName = currentItem.name;
          const btn = PdfStudio.makeNextButton(getLatestItem, '🧰 เครื่องมืออื่น ▾');
          moreSlot.appendChild(btn);
        }
      }

      function updateRibbonState() {
        const ed = session.editor;
        document.querySelectorAll('#doc-ribbon [data-doc-tool]').forEach((b) => {
          const id = b.dataset.docTool;
          if (id === 'undo') {
            b.disabled = !ed || ed.historyIdx <= 0;
          } else if (id === 'redo') {
            b.disabled = !ed || ed.historyIdx >= ed.history.length - 1;
          } else if (id === 'search') {
            const sb = $('doc-searchbar');
            b.classList.toggle('is-active', sb && !sb.hidden);
          } else {
            b.classList.toggle('is-active', state.mode === id);
          }
        });
        updateHeader();
      }

      async function populateTextHits(pInfo, ed, seq) {
        if (!pInfo || !pInfo.viewport) return;
        pInfo.overlayEl.querySelectorAll('.pe-text-hit').forEach((n) => n.remove());
        if (state.mode !== 'edit-text') return;
        const mySeq = seq != null ? seq : state.textHitSeq;
        try {
          if (!pInfo._cachedTextLines) {
            const pdfPage = await ed.pdfjsDoc.getPage(pInfo.pageNum);
            const tc = await pdfPage.getTextContent();
            pInfo._cachedTextLines = kit.extractTextLines(tc);
          }
          if (state.mode !== 'edit-text' || mySeq !== state.textHitSeq || activeSession !== session || ed.destroyed) {
            return;
          }
          pInfo.overlayEl.querySelectorAll('.pe-text-hit').forEach((n) => n.remove());
          for (const ln of pInfo._cachedTextLines) {
            const pct = ed.pdfRectToCssPct(pInfo, ln);
            const hit = document.createElement('div');
            hit.className = 'pe-text-hit';
            hit.style.left = pct.left + '%';
            hit.style.top = pct.top + '%';
            hit.style.width = Math.max(pct.width, 1.5) + '%';
            hit.style.height = Math.max(pct.height, 1.2) + '%';
            hit.title = 'คลิกเพื่อแก้ไข: ' + ln.str;
            hit.addEventListener('click', (e) => {
              e.stopPropagation();
              const existing = ed.objects.find((o) =>
                o.type === 'text-replace' &&
                o.pageIndex === pInfo.pageIndex &&
                o.origRect &&
                Math.abs(o.origRect.x - ln.x) < 2 &&
                Math.abs(o.origRect.y - ln.y) < 2
              );
              if (existing) {
                ed.selectObject(existing.id);
                ed.focusTextObject(existing.id);
                return;
              }
              const objData = kit.createTextReplaceFromLine
                ? kit.createTextReplaceFromLine(pInfo, ln, ed)
                : {
                    type: 'text-replace',
                    pageIndex: pInfo.pageIndex,
                    x: ln.x,
                    y: ln.y,
                    w: Math.max(ln.w + 10, 44),
                    h: Math.max(ln.h + 2, 18),
                    origRect: { x: ln.x, y: ln.y, w: ln.w, h: ln.h },
                    text: ln.str,
                    fontSize: Math.max(8, Math.round(ln.fontSize)),
                    fontFamily: 'sarabun',
                    color: ed.toolState.color || '#111827',
                    bgColor: ed.toolState.fillColor || '#ffffff',
                  };
              const created = ed.addObject(objData);
              ed.focusTextObject(created.id);
            });
            pInfo.overlayEl.appendChild(hit);
          }
        } catch (err) {
          console.warn('textContent error:', err);
        }
      }

      async function refreshAllTextHits() {
        const ed = session.editor;
        if (!ed) return;
        const seq = ++state.textHitSeq;
        for (const p of ed.pages) {
          if (p.viewport) await populateTextHits(p, ed, seq);
        }
      }

      function getPageCenteredBox(ed, boxW, boxH) {
        const pInfo = ed.pages[ed.currentPageIdx] || ed.pages[0];
        if (pInfo && pInfo.viewport) {
          const vp = pInfo.viewport;
          const pCenter = vp.convertToPdfPoint(vp.width / 2, vp.height / 2);
          const pTL = vp.convertToPdfPoint(0, 0);
          const pBR = vp.convertToPdfPoint(vp.width, vp.height);
          const minX = Math.min(pTL[0], pBR[0]);
          const maxX = Math.max(pTL[0], pBR[0]);
          const minY = Math.min(pTL[1], pBR[1]);
          const maxY = Math.max(pTL[1], pBR[1]);
          const w = Math.min(boxW, Math.max(40, (maxX - minX) * 0.7));
          const h = Math.min(boxH, Math.max(24, (maxY - minY) * 0.5));
          return {
            x: Math.max(minX + 8, Math.min(maxX - w - 8, pCenter[0] - w / 2)),
            y: Math.max(minY + 8, Math.min(maxY - h - 8, pCenter[1] - h / 2)),
            w,
            h,
          };
        }
        return { x: 100, y: 160, w: boxW, h: boxH };
      }

      function setMode(mode) {
        const ed = session.editor;
        if (!ed) return;
        state.mode = mode;
        let peAction = 'select';
        if (mode === 'select' || mode === 'edit-text') peAction = 'select';
        else if (mode === 'text') peAction = 'text';
        else if (mode === 'freehand') peAction = 'freehand';
        else if (mode === 'shape') peAction = state.shapeSub;
        else if (mode === 'highlight') peAction = state.highlightSub;
        else if (mode === 'stamp') peAction = 'stamp';
        else if (mode === 'hyperlink') peAction = 'hyperlink';
        else if (mode === 'note') peAction = 'note';
        else if (mode === 'redact') peAction = 'redact';

        ed.setAction(peAction);
        refreshAllTextHits();
        updateRibbonState();
      }

      function buildRibbon() {
        const left = $('doc-ribbon-tools');
        const right = $('doc-ribbon-utils');
        left.innerHTML = '';
        right.innerHTML = '';

        left.append(
          makeToolBtn('undo', '↩️', 'เลิกทำ', 'เลิกทำ (Ctrl+Z)', () => session.editor && session.editor.undo()),
          makeToolBtn('redo', '↪️', 'ทำซ้ำ', 'ทำซ้ำ (Ctrl+Y)', () => session.editor && session.editor.redo()),
          makeDivider(),
          makeToolBtn('select', '🖱️', 'เลือก', 'เลือก / ย้าย / ปรับขนาดวัตถุ', () => setMode('select')),
          makeToolBtn('text', '🔤', 'เพิ่มข้อความ', 'ลากเพื่อวางกล่องข้อความใหม่', () => setMode('text')),
          makeToolBtn('edit-text', '✏️', 'แก้ไขข้อความ', 'คลิกที่กรอบข้อความเดิมบนหน้า PDF เพื่อแก้ไข', () => setMode('edit-text')),
          makeToolBtn('signature', '✍️', 'ลงนาม', 'วาด พิมพ์ หรือเลือกลายเซ็นวางลงเอกสาร', () => {
            kit.openSignatureModal((sig) => {
              const ed = session.editor;
              if (!ed) return;
              const imgId = ed.storeImage(sig.dataUrl, 'image/png');
              const box = getPageCenteredBox(ed, 170, 64);
              ed.addObject({
                type: 'signature',
                pageIndex: ed.currentPageIdx,
                x: box.x,
                y: box.y,
                w: box.w,
                h: box.h,
                imgId,
                showDate: false,
                dateText: kit.todayThaiDate(),
              });
              setMode('select');
            });
          }),
          makeToolBtn('freehand', '✒️', 'วาด', 'วาดเส้นด้วยมือเปล่า', () => setMode('freehand')),
          makeToolBtn('shape', '📐', 'เส้น/รูป', 'เส้น ลูกศร สี่เหลี่ยม วงกลม ทับขาว', () => setMode('shape')),
          makeToolBtn('highlight', '🖍️', 'ไฮไลต์', 'ไฮไลต์ ขีดเส้นใต้ ขีดฆ่า', () => setMode('highlight')),
          makeToolBtn('image', '🖼️', 'ภาพ', 'แทรกรูปภาพลงในหน้า PDF', () => imgPicker.click()),
          makeToolBtn('stamp', '🔖', 'แสตมป์', 'วางตราประทับ (อนุมัติ, ด่วน, สำเนาถูกต้อง ฯลฯ)', () => setMode('stamp')),
          makeToolBtn('hyperlink', '🔗', 'ลิงก์', 'เพิ่มลิงก์เปิดเว็บหรือข้ามหน้า', () => setMode('hyperlink')),
          makeToolBtn('note', '💬', 'หมายเหตุ', 'แปะโน้ตย่อบนหน้าเอกสาร', () => setMode('note')),
          makeToolBtn('redact', '⬛', 'เซ็นเซอร์', 'ปิดทับข้อมูลลับด้วยแถบสีดำ', () => setMode('redact'))
        );

        right.append(
          makeToolBtn('pages', '📑', 'จัดการหน้า', 'จัดเรียง หมุน แยก หรือลบหลายหน้าพร้อมกัน', async () => {
            const exported = await getCurrentFileForTransfer();
            await closeDocument(true);
            PdfStudio.openTool('page-manager', [exported]);
          }),
          makeToolBtn('print', '🖨️', 'พิมพ์', 'พิมพ์เอกสาร PDF', () => printCurrentPdf()),
          makeToolBtn('search', '🔍', 'ค้นหา', 'ค้นหาคำในเอกสาร (Ctrl+F)', () => {
            const sb = $('doc-searchbar');
            toggleSearchBar(sb.hidden);
          })
        );
      }

      async function exportEditedBlob() {
        const ed = session.editor;
        if (!ed || !ed.objects.length) {
          return { blob: currentItem.blob, name: currentItem.name, changed: state.pageModified };
        }
        const ctx = PdfStudio.buildCtx({ files: [new File([currentItem.blob], currentItem.name, { type: 'application/pdf' })] });
        const PDFLib = window.PDFLib;
        const pdfDoc = await kit.loadPdfSafe(ctx, ctx.files[0]);

        const stdObjs = ed.objects.filter((o) => o.type !== 'hyperlink' && o.type !== 'redact');
        const linkObjs = ed.objects.filter((o) => o.type === 'hyperlink');
        const redactObjs = ed.objects.filter((o) => o.type === 'redact');

        if (stdObjs.length) {
          await ed.drawStandardObjects(pdfDoc, stdObjs);
        }

        const pages = pdfDoc.getPages();
        for (const obj of linkObjs) {
          const page = pages[obj.pageIndex];
          if (!page) continue;
          const rect = [obj.x, obj.y, obj.x + obj.w, obj.y + obj.h];
          let annotDict;
          if (obj.linkMode === 'page') {
            const targetIdx = Math.max(0, Math.min(pages.length - 1, (Number(obj.targetPage) || 1) - 1));
            annotDict = pdfDoc.context.obj({
              Type: PDFLib.PDFName.of('Annot'),
              Subtype: PDFLib.PDFName.of('Link'),
              Rect: rect,
              Border: [0, 0, 0],
              Dest: [pages[targetIdx].ref, PDFLib.PDFName.of('Fit')],
            });
          } else {
            const href = String(obj.url || 'https://example.com').trim();
            annotDict = pdfDoc.context.obj({
              Type: PDFLib.PDFName.of('Annot'),
              Subtype: PDFLib.PDFName.of('Link'),
              Rect: rect,
              Border: [0, 0, 0],
              A: pdfDoc.context.obj({
                Type: PDFLib.PDFName.of('Action'),
                S: PDFLib.PDFName.of('URI'),
                URI: PDFLib.PDFString.of(href),
              }),
            });
          }
          kit.appendPageAnnotation(pdfDoc, PDFLib, page, annotDict);
          if (obj.showUnderline) {
            page.drawLine({
              start: { x: obj.x, y: obj.y + 1 },
              end: { x: obj.x + obj.w, y: obj.y + 1 },
              thickness: 1,
              color: PDFLib.rgb(0.11, 0.35, 0.85),
            });
          }
        }

        if (redactObjs.length) {
          let thaiFont = null;
          try { thaiFont = await ctx.embedThaiFont(pdfDoc); } catch (_) {}
          for (const obj of redactObjs) {
            const page = pages[obj.pageIndex];
            if (!page) continue;
            page.drawRectangle({
              x: obj.x,
              y: obj.y,
              width: obj.w,
              height: obj.h,
              color: kit.toPdfRgb(PDFLib, obj.color || '#000000'),
              opacity: 1,
            });
            if (obj.label && thaiFont) {
              const sz = Math.max(8, Math.min(14, obj.h * 0.55));
              page.drawText(String(obj.label), {
                x: obj.x + 4,
                y: obj.y + Math.max(2, (obj.h - sz) / 2),
                size: sz,
                font: thaiFont,
                color: PDFLib.rgb(1, 1, 1),
              });
            }
          }
        }

        const bytes = await pdfDoc.save();
        const blob = new Blob([bytes], { type: 'application/pdf' });
        const outName = kit.outName(currentItem.name, 'edited');
        return { blob, name: outName, changed: true };
      }

      async function getCurrentFileForTransfer() {
        const res = await exportEditedBlob();
        return new File([res.blob], res.name, { type: 'application/pdf' });
      }

      async function printCurrentPdf() {
        try {
          const res = await exportEditedBlob();
          if (session.printUrl) URL.revokeObjectURL(session.printUrl);
          if (session.printFrame) session.printFrame.remove();
          session.printUrl = URL.createObjectURL(res.blob);
          const fr = document.createElement('iframe');
          fr.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
          fr.src = session.printUrl;
          fr.onload = () => {
            try {
              fr.contentWindow.focus();
              fr.contentWindow.print();
            } catch (_) {
              window.open(session.printUrl, '_blank', 'noopener');
            }
          };
          document.body.appendChild(fr);
          session.printFrame = fr;
        } catch (err) {
          PdfStudio.notify && PdfStudio.notify('ไม่สามารถสั่งพิมพ์ได้: ' + (err.message || err), 'error');
        }
      }

      // ---- In-document Search ----
      function clearSearchHighlights() {
        const ed = session.editor;
        if (!ed) return;
        for (const p of ed.pages) {
          p.overlayEl.querySelectorAll('.ps-doc-search-hit').forEach((n) => n.remove());
        }
      }

      function renderSearchHighlights() {
        clearSearchHighlights();
        const ed = session.editor;
        if (!ed || !state.searchMatches.length) return;
        state.searchMatches.forEach((m, idx) => {
          const pInfo = ed.pages[m.pageIndex];
          if (!pInfo || !pInfo.viewport) return;
          const pct = ed.pdfRectToCssPct(pInfo, m.rect);
          const el = document.createElement('div');
          el.className = 'ps-doc-search-hit' + (idx === state.searchIdx ? ' is-current' : '');
          el.style.left = pct.left + '%';
          el.style.top = pct.top + '%';
          el.style.width = Math.max(pct.width, 1.2) + '%';
          el.style.height = Math.max(pct.height, 1.2) + '%';
          pInfo.overlayEl.appendChild(el);
        });
      }

      async function runSearch(query) {
        const ed = session.editor;
        const status = $('doc-search-status');
        const mySeq = ++state.searchSeq;
        state.searchMatches = [];
        state.searchIdx = -1;
        clearSearchHighlights();
        const q = String(query || '').trim().toLowerCase();
        if (!q || !ed || ed.destroyed) {
          if (status) status.textContent = '';
          return;
        }
        if (status) status.textContent = 'กำลังค้นหา...';
        const matches = [];
        for (let i = 0; i < ed.numPages; i++) {
          if (mySeq !== state.searchSeq || activeSession !== session || ed.destroyed) return;
          const pInfo = ed.pages[i];
          if (!pInfo) continue;
          if (!pInfo._cachedTextLines) {
            const pdfPage = await ed.pdfjsDoc.getPage(i + 1);
            if (mySeq !== state.searchSeq || activeSession !== session || ed.destroyed) return;
            const tc = await pdfPage.getTextContent();
            pInfo._cachedTextLines = kit.extractTextLines(tc);
          }
          for (const ln of pInfo._cachedTextLines) {
            const hay = ln.str.toLowerCase();
            let pos = 0;
            while ((pos = hay.indexOf(q, pos)) !== -1) {
              const rStart = pos / Math.max(1, ln.str.length);
              const rLen = q.length / Math.max(1, ln.str.length);
              matches.push({
                pageIndex: i,
                rect: {
                  x: ln.x + ln.w * rStart,
                  y: ln.y,
                  w: Math.max(10, ln.w * rLen),
                  h: Math.max(10, ln.h),
                },
              });
              pos += q.length;
            }
          }
        }
        if (mySeq !== state.searchSeq || activeSession !== session || ed.destroyed) return;
        state.searchMatches = matches;
        if (!state.searchMatches.length) {
          if (status) status.textContent = 'ไม่พบคำนี้';
          return;
        }
        jumpSearch(0);
      }

      function jumpSearch(idx) {
        const ed = session.editor;
        if (!ed || !state.searchMatches.length) return;
        const len = state.searchMatches.length;
        state.searchIdx = ((idx % len) + len) % len;
        const m = state.searchMatches[state.searchIdx];
        $('doc-search-status').textContent = `${state.searchIdx + 1} / ${len}`;
        ed.scrollToPage(m.pageIndex);
        ed.ensurePageRendered(ed.pages[m.pageIndex]).then(() => renderSearchHighlights());
      }

      function toggleSearchBar(show) {
        const sb = $('doc-searchbar');
        sb.hidden = !show;
        if (show) {
          const inp = $('doc-search-input');
          inp.focus();
          inp.select();
        } else {
          state.searchMatches = [];
          state.searchIdx = -1;
          clearSearchHighlights();
          $('doc-search-status').textContent = '';
        }
        updateRibbonState();
      }

      // ---- Page Operations in Sidebar (+ Add Page, Rotate, Delete) ----
      async function mutatePagesAndReload(mutatorFn, toastMsg) {
        try {
          const base = await exportEditedBlob();
          const ctx = PdfStudio.buildCtx({ files: [new File([base.blob], currentItem.name, { type: 'application/pdf' })] });
          const pdfDoc = await kit.loadPdfSafe(ctx, ctx.files[0]);
          const changed = await mutatorFn(pdfDoc, window.PDFLib);
          if (changed === false) return;
          const bytes = await pdfDoc.save();
          currentItem.blob = new Blob([bytes], { type: 'application/pdf' });
          currentItem.size = currentItem.blob.size;
          state.pageModified = true;
          await mountEditor();
          if (toastMsg && PdfStudio.notify) PdfStudio.notify(toastMsg, 'success');
        } catch (err) {
          PdfStudio.notify && PdfStudio.notify('ไม่สามารถแก้ไขหน้าได้: ' + (err.message || err), 'error');
        }
      }

      function enhanceSidebar(ed) {
        // Add "+ เพิ่มหน้า" button at top of thumbnail column
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'ps-doc-thumb-add';
        addBtn.textContent = '+ เพิ่มหน้า ▾';
        addBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeAddMenu();
          const menu = document.createElement('div');
          menu.className = 'ps-doc-add-menu';
          const r = addBtn.getBoundingClientRect();
          menu.style.left = r.left + 'px';
          menu.style.top = (r.bottom + 4) + 'px';

          const bBlank = document.createElement('button');
          bBlank.type = 'button';
          bBlank.textContent = '📄 เพิ่มหน้าเปล่า (A4)';
          bBlank.addEventListener('click', () => {
            closeAddMenu();
            mutatePagesAndReload((doc) => {
              doc.addPage([595.28, 841.89]);
            }, 'เพิ่มหน้าเปล่า A4 ต่อท้ายเอกสารแล้วครับ');
          });

          const bInsertPdf = document.createElement('button');
          bInsertPdf.type = 'button';
          bInsertPdf.textContent = '📑 แทรกหน้าจากไฟล์ PDF อื่น';
          bInsertPdf.addEventListener('click', () => {
            closeAddMenu();
            pdfAppendPicker.click();
          });

          menu.append(bBlank, bInsertPdf);
          document.body.appendChild(menu);
          addMenuEl = menu;
          setTimeout(() => document.addEventListener('pointerdown', onAddMenuOutside, true), 0);
        });
        ed.thumbsEl.prepend(addBtn);

        // Add subtle hover Rotate / Delete actions to each thumbnail
        ed.pages.forEach((pInfo) => {
          const ops = document.createElement('div');
          ops.className = 'ps-doc-thumb-ops';

          const btnRot = document.createElement('button');
          btnRot.type = 'button';
          btnRot.className = 'ps-doc-thumb-op is-rot';
          btnRot.title = 'หมุนหน้านี้ 90°';
          btnRot.textContent = '↻';
          btnRot.addEventListener('click', (e) => {
            e.stopPropagation();
            mutatePagesAndReload((doc, PDFLib) => {
              const pg = doc.getPages()[pInfo.pageIndex];
              if (!pg) return false;
              const cur = pg.getRotation().angle || 0;
              pg.setRotation(PDFLib.degrees((cur + 90) % 360));
            }, `หมุนหน้า ${pInfo.pageNum} แล้วครับ`);
          });

          const btnDel = document.createElement('button');
          btnDel.type = 'button';
          btnDel.className = 'ps-doc-thumb-op';
          btnDel.title = 'ลบหน้านี้';
          btnDel.textContent = '🗑️';
          btnDel.addEventListener('click', (e) => {
            e.stopPropagation();
            if (ed.numPages <= 1) {
              PdfStudio.notify && PdfStudio.notify('ไม่สามารถลบหน้าสุดท้ายของเอกสารได้ครับ', 'warn');
              return;
            }
            if (!confirm(`ต้องการลบหน้า ${pInfo.pageNum} ออกจากเอกสารนี้ใช่หรือไม่?`)) return;
            mutatePagesAndReload((doc) => {
              doc.removePage(pInfo.pageIndex);
            }, `ลบหน้า ${pInfo.pageNum} แล้วครับ`);
          });

          ops.append(btnRot, btnDel);
          pInfo.thumbEl.appendChild(ops);
        });
      }

      // ---- Mount / Remount PageEditor ----
      async function mountEditor() {
        if (session.editor) {
          try { session.editor.destroy(); } catch (_) {}
          session.editor = null;
        }
        state.mode = 'select';
        state.searchSeq++;
        state.textHitSeq++;
        state.searchMatches = [];
        state.searchIdx = -1;
        const stEl = $('doc-search-status');
        if (stEl) stEl.textContent = '';
        const fileObj = new File([currentItem.blob], currentItem.name, { type: 'application/pdf' });
        const ctx = PdfStudio.buildCtx({ files: [fileObj] });

        const editor = new kit.PageEditor(stage, ctx, {
          customToolbar: true,
          defaultAction: 'select',
          initialScale: 1.35,
          initialState: {
            color: '#111827',
            fillColor: '#ffffff',
            useFill: false,
            fontSize: 14,
            fontFamily: 'sarabun',
            bold: false,
            italic: false,
            strokeWidth: 2,
            opacity: 1,
          },
          onStateChange() {
            updateRibbonState();
          },
          async onPageRendered(pInfo, ed) {
            if (state.mode === 'edit-text') {
              await populateTextHits(pInfo, ed);
            }
            if (state.searchMatches.length) {
              renderSearchHighlights();
            }
          },
          onDrawComplete({ action, pInfo, pdfRect, p1, p2, points }, ed) {
            if (action === 'text') {
              const created = ed.addObject({
                type: 'text',
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 140),
                h: Math.max(pdfRect.h, 30),
                text: 'พิมพ์ข้อความที่นี่',
                fontSize: Number(ed.toolState.fontSize) || 14,
                fontFamily: ed.toolState.fontFamily || 'sarabun',
                bold: !!ed.toolState.bold,
                italic: !!ed.toolState.italic,
                color: ed.toolState.color || '#111827',
                bgColor: 'transparent',
              });
              setMode('select');
              ed.focusTextObject(created.id, true);
            } else if (action === 'rect' || action === 'ellipse') {
              ed.addObject({
                type: action,
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 30),
                h: Math.max(pdfRect.h, 24),
                color: ed.toolState.color || '#dc2626',
                fillColor: ed.toolState.fillColor || '#ffffff',
                useFill: !!ed.toolState.useFill,
                strokeWidth: Number(ed.toolState.strokeWidth) || 2,
                opacity: 1,
              });
            } else if (action === 'line' || action === 'arrow') {
              ed.addObject({
                type: action,
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 12),
                h: Math.max(pdfRect.h, 12),
                x1: p1.x,
                y1: p1.y,
                x2: p2.x,
                y2: p2.y,
                color: ed.toolState.color || '#dc2626',
                strokeWidth: Number(ed.toolState.strokeWidth) || 2,
              });
            } else if (action === 'whiteout') {
              ed.addObject({
                type: 'whiteout',
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 30),
                h: Math.max(pdfRect.h, 18),
                bgColor: ed.toolState.fillColor || '#ffffff',
              });
            } else if (action === 'freehand' && points && points.length >= 2) {
              ed.addObject({
                type: 'freehand',
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 10),
                h: Math.max(pdfRect.h, 10),
                points,
                color: ed.toolState.color || '#dc2626',
                strokeWidth: Number(ed.toolState.strokeWidth) || 2,
              });
            } else if (action === 'highlight' || action === 'underline' || action === 'strikeout') {
              const defColor = action === 'highlight' ? '#facc15' : '#dc2626';
              ed.addObject({
                type: action,
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 28),
                h: Math.max(pdfRect.h, action === 'highlight' ? 14 : 10),
                color: ed.toolState.highlightColor || defColor,
                opacity: action === 'highlight' ? 0.42 : 0.95,
              });
            } else if (action === 'stamp') {
              const preset = state.stampPreset || kit.STAMP_PRESETS[0];
              ed.addObject({
                type: 'stamp',
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 130),
                h: Math.max(pdfRect.h, 52),
                text: state.stampCustomText.trim() || preset.label,
                color: preset.color,
                angle: state.stampAngle,
                includeDate: state.stampIncludeDate,
                dateText: kit.todayThaiDate(),
                opacity: 0.85,
              });
              setMode('select');
            } else if (action === 'hyperlink') {
              ed.addObject({
                type: 'hyperlink',
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 60),
                h: Math.max(pdfRect.h, 20),
                linkMode: state.linkMode,
                url: state.linkUrl,
                targetPage: state.linkTargetPage,
                showUnderline: state.linkUnderline,
              });
              setMode('select');
            } else if (action === 'note') {
              ed.addObject({
                type: 'note',
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: 28,
                h: 28,
                text: 'หมายเหตุ...',
                color: '#f59e0b',
              });
              setMode('select');
            } else if (action === 'redact') {
              ed.addObject({
                type: 'redact',
                pageIndex: pInfo.pageIndex,
                x: pdfRect.x,
                y: pdfRect.y,
                w: Math.max(pdfRect.w, 32),
                h: Math.max(pdfRect.h, 16),
                color: state.redactColor,
                label: state.redactLabel,
              });
            }
          },
          renderProps(bar, sel, ed) {
            bar.innerHTML = '';
            const left = document.createElement('div');
            left.className = 'ps-doc-props-left';
            const right = document.createElement('div');
            right.className = 'ps-doc-props-right';

            const activeType = sel ? sel.type : state.mode;

            if (activeType === 'text' || activeType === 'text-replace' || state.mode === 'edit-text') {
              const profiles = kit.FONT_PROFILES || {
                sarabun: { id: 'sarabun', label: 'สารบรรณ (Laksaman)' },
                sans: { id: 'sans', label: 'ไร้หัว (Garuda)' },
                serif: { id: 'serif', label: 'มีหัว (Norasi)' },
              };
              const fFam = sel ? (sel.fontFamily || 'sarabun') : (ed.toolState.fontFamily || 'sarabun');
              const fSize = sel ? (sel.fontSize || 14) : (ed.toolState.fontSize || 14);
              const isBold = sel ? !!sel.bold : !!ed.toolState.bold;
              const isItalic = sel ? !!sel.italic : !!ed.toolState.italic;
              const col = sel ? (sel.color || '#111827') : (ed.toolState.color || '#111827');
              const hasBg = sel ? (sel.bgColor && sel.bgColor !== 'transparent') : (state.mode === 'edit-text');
              const bg = sel ? (sel.bgColor && sel.bgColor !== 'transparent' ? sel.bgColor : '#ffffff') : (ed.toolState.fillColor || '#ffffff');
              const fontOpts = Object.values(profiles).map((p) =>
                `<option value="${p.id}" ${fFam === p.id ? 'selected' : ''}>${p.label}</option>`
              ).join('');
              const hint = state.mode === 'edit-text' && !sel ? '<span class="ps-muted">คลิกที่กรอบเส้นประสีฟ้าบนหน้ากระดาษเพื่อแก้ข้อความเดิม</span>' : '';
              left.innerHTML = `
                <label class="pe-label">ฟอนต์: <select class="pe-select" data-p="ff">${fontOpts}</select></label>
                <span class="pe-label">ขนาด:
                  <button type="button" class="pe-btn" data-p="fs-dec" title="ลดขนาดตัวอักษร" style="padding:2px 7px;">−</button>
                  <input type="number" step="0.5" class="pe-input pe-input-sm" min="6" max="96" value="${fSize}" data-p="fs">
                  <button type="button" class="pe-btn" data-p="fs-inc" title="เพิ่มขนาดตัวอักษร" style="padding:2px 7px;">+</button>
                </span>
                <button type="button" class="pe-btn ${isBold ? 'active' : ''}" data-p="bold" title="ตัวหนา"><b>B</b></button>
                <button type="button" class="pe-btn ${isItalic ? 'active' : ''}" data-p="italic" title="ตัวเอียง"><i>I</i></button>
                <label class="pe-label">สีข้อความ: <input type="color" class="pe-color" value="${col}" data-p="col"></label>
                <label class="pe-label"><input type="checkbox" ${hasBg ? 'checked' : ''} data-p="bg-on"> พื้นหลัง: <input type="color" class="pe-color" value="${bg}" data-p="bg"></label>
                ${hint}
              `;
              const applyFontSize = (v) => {
                const clamped = Math.max(6, Math.min(96, Math.round(v * 2) / 2));
                ed.toolState.fontSize = clamped;
                if (sel) ed.updateObject(sel.id, { fontSize: clamped }, true);
                else ed.renderPropsBar();
              };
              left.querySelector('[data-p="ff"]').addEventListener('change', (e) => {
                ed.toolState.fontFamily = e.target.value;
                if (sel) ed.updateObject(sel.id, { fontFamily: e.target.value }, true);
              });
              left.querySelector('[data-p="fs"]').addEventListener('change', (e) => {
                applyFontSize(Number(e.target.value) || 14);
              });
              left.querySelector('[data-p="fs-dec"]').addEventListener('click', () => applyFontSize((Number(fSize) || 14) - 0.5));
              left.querySelector('[data-p="fs-inc"]').addEventListener('click', () => applyFontSize((Number(fSize) || 14) + 0.5));
              left.querySelector('[data-p="bold"]').addEventListener('click', () => {
                const next = !isBold;
                ed.toolState.bold = next;
                if (sel) ed.updateObject(sel.id, { bold: next }, true);
                else ed.renderPropsBar();
              });
              left.querySelector('[data-p="italic"]').addEventListener('click', () => {
                const next = !isItalic;
                ed.toolState.italic = next;
                if (sel) ed.updateObject(sel.id, { italic: next }, true);
                else ed.renderPropsBar();
              });
              left.querySelector('[data-p="col"]').addEventListener('input', (e) => {
                ed.toolState.color = e.target.value;
                if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
              });
              left.querySelector('[data-p="bg-on"]').addEventListener('change', (e) => {
                const colVal = left.querySelector('[data-p="bg"]').value || '#ffffff';
                if (sel) ed.updateObject(sel.id, { bgColor: e.target.checked ? colVal : 'transparent' }, true);
              });
              left.querySelector('[data-p="bg"]').addEventListener('input', (e) => {
                ed.toolState.fillColor = e.target.value;
                const chk = left.querySelector('[data-p="bg-on"]');
                if (chk) chk.checked = true;
                if (sel) ed.updateObject(sel.id, { bgColor: e.target.value }, true);
              });
            } else if (state.mode === 'shape' || ['rect', 'ellipse', 'line', 'arrow', 'whiteout'].includes(activeType)) {
              const col = sel ? (sel.color || '#dc2626') : (ed.toolState.color || '#dc2626');
              const fill = sel ? (sel.fillColor || sel.bgColor || '#ffffff') : (ed.toolState.fillColor || '#ffffff');
              const sw = sel ? (sel.strokeWidth || 2) : (ed.toolState.strokeWidth || 2);
              const useFill = sel ? !!sel.useFill : !!ed.toolState.useFill;
              const shapes = [
                { id: 'line', lbl: '╱ เส้น' },
                { id: 'arrow', lbl: '↗ ลูกศร' },
                { id: 'rect', lbl: '▭ สี่เหลี่ยม' },
                { id: 'ellipse', lbl: '◯ วงกลม' },
                { id: 'whiteout', lbl: '⬜ ทับขาว' },
              ];
              const btnsHtml = shapes.map((s) => `<button type="button" class="pe-btn ${state.shapeSub === s.id ? 'active' : ''}" data-shape="${s.id}">${s.lbl}</button>`).join('');
              left.innerHTML = `
                ${btnsHtml}
                <label class="pe-label">สีเส้น: <input type="color" class="pe-color" value="${col}" data-p="col"></label>
                <label class="pe-label">สีพื้น: <input type="color" class="pe-color" value="${fill}" data-p="fill"></label>
                <label class="pe-label"><input type="checkbox" ${useFill ? 'checked' : ''} data-p="uf"> เติมสี</label>
                <label class="pe-label">หนา: <input type="number" class="pe-input pe-input-sm" min="1" max="20" value="${sw}" data-p="sw"></label>
              `;
              left.querySelectorAll('[data-shape]').forEach((b) => b.addEventListener('click', () => {
                state.shapeSub = b.dataset.shape;
                setMode('shape');
              }));
              left.querySelector('[data-p="col"]').addEventListener('input', (e) => {
                ed.toolState.color = e.target.value;
                if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
              });
              left.querySelector('[data-p="fill"]').addEventListener('input', (e) => {
                ed.toolState.fillColor = e.target.value;
                if (sel) ed.updateObject(sel.id, sel.type === 'whiteout' ? { bgColor: e.target.value } : { fillColor: e.target.value }, true);
              });
              left.querySelector('[data-p="uf"]').addEventListener('change', (e) => {
                ed.toolState.useFill = e.target.checked;
                if (sel) ed.updateObject(sel.id, { useFill: e.target.checked }, true);
              });
              left.querySelector('[data-p="sw"]').addEventListener('change', (e) => {
                const v = Number(e.target.value) || 2;
                ed.toolState.strokeWidth = v;
                if (sel) ed.updateObject(sel.id, { strokeWidth: v }, true);
              });
            } else if (state.mode === 'freehand' || activeType === 'freehand') {
              const col = sel ? (sel.color || '#dc2626') : (ed.toolState.color || '#dc2626');
              const sw = sel ? (sel.strokeWidth || 2) : (ed.toolState.strokeWidth || 2);
              left.innerHTML = `
                <label class="pe-label">สีปากกา: <input type="color" class="pe-color" value="${col}" data-p="col"></label>
                <label class="pe-label">ความหนาเส้น: <input type="number" class="pe-input pe-input-sm" min="1" max="24" value="${sw}" data-p="sw"></label>
              `;
              left.querySelector('[data-p="col"]').addEventListener('input', (e) => {
                ed.toolState.color = e.target.value;
                if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
              });
              left.querySelector('[data-p="sw"]').addEventListener('change', (e) => {
                const v = Number(e.target.value) || 2;
                ed.toolState.strokeWidth = v;
                if (sel) ed.updateObject(sel.id, { strokeWidth: v }, true);
              });
            } else if (state.mode === 'highlight' || ['highlight', 'underline', 'strikeout'].includes(activeType)) {
              const col = sel ? (sel.color || '#facc15') : (ed.toolState.highlightColor || '#facc15');
              const modes = [
                { id: 'highlight', lbl: '🖍️ ไฮไลต์' },
                { id: 'underline', lbl: 'U̲ ขีดเส้นใต้' },
                { id: 'strikeout', lbl: 'S̶ ขีดฆ่า' },
              ];
              left.innerHTML = `
                ${modes.map((m) => `<button type="button" class="pe-btn ${state.highlightSub === m.id ? 'active' : ''}" data-hl="${m.id}">${m.lbl}</button>`).join('')}
                <label class="pe-label">สี: <input type="color" class="pe-color" value="${col}" data-p="col"></label>
              `;
              left.querySelectorAll('[data-hl]').forEach((b) => b.addEventListener('click', () => {
                state.highlightSub = b.dataset.hl;
                if (!ed.toolState.highlightColor) {
                  ed.toolState.highlightColor = state.highlightSub === 'highlight' ? '#facc15' : '#dc2626';
                }
                setMode('highlight');
              }));
              left.querySelector('[data-p="col"]').addEventListener('input', (e) => {
                ed.toolState.highlightColor = e.target.value;
                if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
              });
            } else if (state.mode === 'stamp' || activeType === 'stamp') {
              const selStamp = sel && sel.type === 'stamp' ? sel : null;
              const matchedPreset = selStamp
                ? (kit.STAMP_PRESETS.find((p) => p.label === selStamp.text) || state.stampPreset)
                : state.stampPreset;
              const txtVal = selStamp ? (selStamp.text || '') : state.stampCustomText;
              const dtVal = selStamp ? !!selStamp.includeDate : state.stampIncludeDate;
              const opts = kit.STAMP_PRESETS.map((p) => `<option value="${p.id}" ${matchedPreset.id === p.id ? 'selected' : ''}>${p.label}</option>`).join('');
              left.innerHTML = `
                <label class="pe-label">แบบตราประทับ: <select class="pe-select" data-p="preset">${opts}</select></label>
                <label class="pe-label">ข้อความเอง: <input type="text" class="pe-input" style="width:120px" placeholder="ไม่ระบุใช้ค่าบน" value="${ed._esc(txtVal)}" data-p="txt"></label>
                <label class="pe-label"><input type="checkbox" ${dtVal ? 'checked' : ''} data-p="dt"> ใส่วันที่</label>
                <span class="ps-muted">ลากกรอบบนหน้ากระดาษเพื่อวางแสตมป์</span>
              `;
              left.querySelector('[data-p="preset"]').addEventListener('change', (e) => {
                const found = kit.STAMP_PRESETS.find((x) => x.id === e.target.value);
                if (found) {
                  state.stampPreset = found;
                  if (sel && sel.type === 'stamp') ed.updateObject(sel.id, { text: found.label, color: found.color }, true);
                }
              });
              left.querySelector('[data-p="txt"]').addEventListener('input', (e) => {
                state.stampCustomText = e.target.value;
                if (sel && sel.type === 'stamp' && e.target.value.trim()) ed.updateObject(sel.id, { text: e.target.value.trim() }, true);
              });
              left.querySelector('[data-p="dt"]').addEventListener('change', (e) => {
                state.stampIncludeDate = e.target.checked;
                if (sel && sel.type === 'stamp') ed.updateObject(sel.id, { includeDate: e.target.checked }, true);
              });
            } else if (state.mode === 'hyperlink' || activeType === 'hyperlink') {
              const modeVal = sel ? (sel.linkMode || state.linkMode) : state.linkMode;
              const urlVal = sel ? (sel.url || state.linkUrl) : state.linkUrl;
              const pageVal = sel ? (sel.targetPage || state.linkTargetPage) : state.linkTargetPage;
              const ulVal = sel ? !!sel.showUnderline : state.linkUnderline;
              left.innerHTML = `
                <label class="pe-label">ประเภท:
                  <select class="pe-select" data-p="lm">
                    <option value="url" ${modeVal === 'url' ? 'selected' : ''}>เปิดเว็บ (URL)</option>
                    <option value="page" ${modeVal === 'page' ? 'selected' : ''}>ข้ามไปหน้า</option>
                  </select>
                </label>
                ${modeVal === 'page'
                  ? `<label class="pe-label">หน้าปลายทาง: <input type="number" class="pe-input pe-input-sm" min="1" max="${ed.numPages || 999}" value="${pageVal}" data-p="pg"></label>`
                  : `<label class="pe-label">URL: <input type="url" class="pe-input" style="width:220px" value="${ed._esc(urlVal)}" data-p="url"></label>`}
                <label class="pe-label"><input type="checkbox" ${ulVal ? 'checked' : ''} data-p="ul"> ขีดเส้นใต้สีน้ำเงิน</label>
                <span class="ps-muted">ลากครอบพื้นที่ที่ต้องการใส่ลิงก์</span>
              `;
              left.querySelector('[data-p="lm"]').addEventListener('change', (e) => {
                state.linkMode = e.target.value;
                if (sel && sel.type === 'hyperlink') ed.updateObject(sel.id, { linkMode: e.target.value }, true);
                ed.renderPropsBar && ed.renderPropsBar();
              });
              const uInp = left.querySelector('[data-p="url"]');
              if (uInp) uInp.addEventListener('input', (e) => {
                state.linkUrl = e.target.value;
                if (sel && sel.type === 'hyperlink') ed.updateObject(sel.id, { url: e.target.value }, true);
              });
              const pInp = left.querySelector('[data-p="pg"]');
              if (pInp) pInp.addEventListener('change', (e) => {
                const v = Math.max(1, Number(e.target.value) || 1);
                state.linkTargetPage = v;
                if (sel && sel.type === 'hyperlink') ed.updateObject(sel.id, { targetPage: v }, true);
              });
              left.querySelector('[data-p="ul"]').addEventListener('change', (e) => {
                state.linkUnderline = e.target.checked;
                if (sel && sel.type === 'hyperlink') ed.updateObject(sel.id, { showUnderline: e.target.checked }, true);
              });
            } else if (state.mode === 'note' || activeType === 'note') {
              const txt = sel && sel.type === 'note' ? (sel.text || '') : '';
              left.innerHTML = sel && sel.type === 'note'
                ? `<label class="pe-label">ข้อความหมายเหตุ: <input type="text" class="pe-input" style="width:280px" value="${ed._esc(txt)}" data-p="nt"></label>`
                : `<span class="ps-muted">คลิกหรือลากบนหน้าเอกสารเพื่อแปะโน้ตหมายเหตุ</span>`;
              const nt = left.querySelector('[data-p="nt"]');
              if (nt) {
                nt.addEventListener('input', (e) => { sel.text = e.target.value; ed.renderPageObjects(sel.pageIndex); });
                nt.addEventListener('blur', () => ed.pushHistory());
              }
            } else if (state.mode === 'redact' || activeType === 'redact') {
              const col = sel ? (sel.color || state.redactColor) : state.redactColor;
              const lbl = sel ? (sel.label || '') : state.redactLabel;
              left.innerHTML = `
                <label class="pe-label">สีแถบปิดทับ: <input type="color" class="pe-color" value="${col}" data-p="col"></label>
                <label class="pe-label">ข้อความบนแถบ (ถ้ามี): <input type="text" class="pe-input" style="width:140px" placeholder="เช่น ปกปิด" value="${ed._esc(lbl)}" data-p="lbl"></label>
                <span class="ps-muted">ลากกรอบปิดทับข้อมูลที่ต้องการซ่อนถาวร</span>
              `;
              left.querySelector('[data-p="col"]').addEventListener('input', (e) => {
                state.redactColor = e.target.value;
                if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
              });
              left.querySelector('[data-p="lbl"]').addEventListener('input', (e) => {
                state.redactLabel = e.target.value;
                if (sel) ed.updateObject(sel.id, { label: e.target.value }, true);
              });
            } else if (sel && sel.type === 'signature') {
              left.innerHTML = `
                <label class="pe-label"><input type="checkbox" ${sel.showDate ? 'checked' : ''} data-p="sd"> แสดงวันที่ใต้ลายเซ็น (${ed._esc(sel.dateText || kit.todayThaiDate())})</label>
              `;
              left.querySelector('[data-p="sd"]').addEventListener('change', (e) => {
                ed.updateObject(sel.id, { showDate: e.target.checked, dateText: sel.dateText || kit.todayThaiDate() }, true);
              });
            } else {
              left.innerHTML = `<span class="ps-muted">เลือกเครื่องมือด้านบนเพื่อแก้ไขเอกสาร หรือคลิกวัตถุบนหน้าเพื่อปรับตำแหน่งและขนาด</span>`;
            }

            // Right side: count + delete selected (like PDFAid's right trash button)
            const cnt = ed.objects.length;
            if (cnt > 0) {
              const badge = document.createElement('span');
              badge.className = 'ps-muted';
              badge.textContent = `เพิ่ม/แก้ไข ${cnt} รายการ`;
              right.appendChild(badge);
            }
            const btnSidebar = document.createElement('button');
            btnSidebar.type = 'button';
            btnSidebar.className = 'pe-btn';
            btnSidebar.title = 'ซ่อน/แสดงแถบหน้าด้านซ้าย';
            btnSidebar.textContent = '◧ แถบหน้า';
            btnSidebar.addEventListener('click', () => ed.thumbsEl.classList.toggle('collapsed'));

            const btnDel = document.createElement('button');
            btnDel.type = 'button';
            btnDel.className = 'pe-btn danger';
            btnDel.title = 'ลบรายการที่เลือก (Delete)';
            btnDel.textContent = '🗑️';
            btnDel.disabled = !sel;
            btnDel.addEventListener('click', () => ed.deleteSelected());

            right.append(btnSidebar, btnDel);
            bar.append(left, right);
          },
        });

        await editor.init();
        editor.root.append(imgPicker, pdfAppendPicker);
        session.editor = editor;
        enhanceSidebar(editor);
        updateRibbonState();
        updateHeader(true);
      }

      // Image upload handler
      imgPicker.addEventListener('change', () => {
        const f = imgPicker.files && imgPicker.files[0];
        if (!f || !session.editor) return;
        const reader = new FileReader();
        reader.onload = () => {
          const im = new Image();
          im.onload = () => {
            const ed = session.editor;
            const imgId = ed.storeImage(reader.result, f.type);
            const aspect = im.width / (im.height || 1);
            const w = 160;
            const h = Math.max(30, Math.round(w / aspect));
            const box = getPageCenteredBox(ed, w, h);
            ed.addObject({
              type: 'image',
              pageIndex: ed.currentPageIdx,
              x: box.x,
              y: box.y,
              w: box.w,
              h: box.h,
              imgId,
            });
            setMode('select');
            PdfStudio.notify && PdfStudio.notify(`แทรกรูปลงหน้า ${ed.currentPageIdx + 1} แล้ว ลากปรับตำแหน่งได้ครับ`, 'success');
          };
          im.src = reader.result;
        };
        reader.readAsDataURL(f);
        imgPicker.value = '';
      });

      // Append another PDF handler
      pdfAppendPicker.addEventListener('change', async () => {
        const f = pdfAppendPicker.files && pdfAppendPicker.files[0];
        pdfAppendPicker.value = '';
        if (!f) return;
        await mutatePagesAndReload(async (doc) => {
          const buf = await f.arrayBuffer();
          let other;
          try {
            other = await window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
          } catch (_) {
            throw new Error(`ไม่สามารถเปิดไฟล์ "${f.name}" ได้ (ไฟล์อาจเสียหายหรือติดรหัสผ่าน)`);
          }
          const copied = await doc.copyPages(other, other.getPageIndices());
          copied.forEach((p) => doc.addPage(p));
        }, `แทรกหน้าจาก "${f.name}" ต่อท้ายเอกสารแล้วครับ`);
      });

      // Wire topbar & search buttons (replace handlers cleanly per open)
      const bindClick = (id, fn) => {
        const el = $(id);
        if (!el) return;
        const clone = el.cloneNode(true);
        el.replaceWith(clone);
        clone.addEventListener('click', fn);
      };

      bindClick('doc-btn-back', async () => {
        if (await closeDocument(false)) {
          PdfStudio.showHome();
        }
      });

      bindClick('doc-btn-download', async () => {
        try {
          const res = await exportEditedBlob();
          PdfStudio.utils.triggerDownload(res.blob, res.name);
        } catch (err) {
          PdfStudio.notify && PdfStudio.notify('ดาวน์โหลดไม่สำเร็จ: ' + (err.message || err), 'error');
        }
      });

      bindClick('doc-btn-done', async () => {
        const btn = $('doc-btn-done');
        if (!session.isDirty()) {
          if (await closeDocument(true)) PdfStudio.showHome();
          return;
        }
        try {
          btn.disabled = true;
          btn.textContent = 'กำลังบันทึก...';
          const res = await exportEditedBlob();
          if (PdfStudio.saveToLibrary) {
            await PdfStudio.saveToLibrary(res.blob, res.name, 'แก้ไขเอกสาร');
          }
          currentItem.blob = res.blob;
          currentItem.name = res.name;
          currentItem.size = res.blob.size;
          currentItem.kind = 'result';
          currentItem.toolLabel = 'แก้ไขเอกสาร';
          currentItem.createdAt = Date.now();
          state.pageModified = false;
          await mountEditor();
          PdfStudio.notify && PdfStudio.notify(`บันทึก "${res.name}" ลงในไฟล์ของฉันแล้วครับ`, 'success');
        } catch (err) {
          PdfStudio.notify && PdfStudio.notify('บันทึกไม่สำเร็จ: ' + (err.message || err), 'error');
        } finally {
          btn.disabled = false;
          updateHeader();
        }
      });

      // Search controls
      const sInp = $('doc-search-input');
      const sInpClone = sInp.cloneNode(true);
      sInp.replaceWith(sInpClone);
      let sTimer = null;
      sInpClone.addEventListener('input', () => {
        clearTimeout(sTimer);
        sTimer = setTimeout(() => runSearch(sInpClone.value), 250);
      });
      sInpClone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (state.searchMatches.length) jumpSearch(state.searchIdx + (e.shiftKey ? -1 : 1));
          else runSearch(sInpClone.value);
        }
      });
      bindClick('doc-search-prev', () => jumpSearch(state.searchIdx - 1));
      bindClick('doc-search-next', () => jumpSearch(state.searchIdx + 1));
      bindClick('doc-search-close', () => toggleSearchBar(false));

      buildRibbon();
      await mountEditor();
    }

    PdfStudio.openDocument = openDocument;
    PdfStudio.closeDocument = closeDocument;
  }

  if (window.PdfStudio) {
    initWorkspace(window.PdfStudio);
  } else {
    window.addEventListener('pdfstudio:ready', () => initWorkspace(window.PdfStudio), { once: true });
  }
})();
