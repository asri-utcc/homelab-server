/**
 * PDF Studio — Interactive Editor, Security & Forms Tools
 * Runs 100% in the browser (PDFLib + PDF.js + Tesseract.js) except protect/unlock worker ops.
 */
(function () {
  'use strict';

  const STORAGE_SIG_KEY = 'pdfstudio.signatures';
  const FONT_CACHE = new WeakMap();
  const FONT_VARIANT_CACHE = new WeakMap(); // pdfDoc -> Map(key -> embeddedFont)
  const FONT_BYTES_CACHE = new Map(); // url -> Promise<ArrayBuffer>

  const FONT_PROFILES = {
    sarabun: {
      id: 'sarabun',
      label: 'สารบรรณ (Laksaman)',
      cssFamily: '"PdfStudioSarabun", "TH Sarabun New", "Sarabun", sans-serif',
      regular: '/vendor/pdf-studio/fonts/sarabun.ttf',
      bold: '/vendor/pdf-studio/fonts/sarabun-bold.ttf',
      italic: '/vendor/pdf-studio/fonts/sarabun-italic.ttf',
    },
    sans: {
      id: 'sans',
      label: 'ไร้หัว (Garuda)',
      cssFamily: '"PdfStudioSans", "Noto Sans Thai", sans-serif',
      regular: '/vendor/pdf-studio/fonts/sans.ttf',
      bold: '/vendor/pdf-studio/fonts/sans-bold.ttf',
      italic: '/vendor/pdf-studio/fonts/sans-italic.ttf',
    },
    serif: {
      id: 'serif',
      label: 'มีหัว (Norasi)',
      cssFamily: '"PdfStudioSerif", "Noto Serif Thai", serif',
      regular: '/vendor/pdf-studio/fonts/serif.ttf',
      bold: '/vendor/pdf-studio/fonts/serif-bold.ttf',
      italic: '/vendor/pdf-studio/fonts/serif-italic.ttf',
    },
  };

  let _measureCtx = null;
  function getMeasureCtx() {
    if (!_measureCtx) {
      const c = document.createElement('canvas');
      _measureCtx = c.getContext('2d');
    }
    return _measureCtx;
  }

  function getFontProfile(id) {
    return FONT_PROFILES[id] || FONT_PROFILES.sarabun;
  }

  function detectLineFontStyle(ln) {
    const hint = `${ln.fontName || ''} ${ln.fontFamilyHint || ''}`;
    const bold = /bold|heavy|black|demi|semibold/i.test(hint);
    const italic = /italic|oblique/i.test(hint);
    let fontFamily = 'sarabun';
    if (/serif|times|norasi|kinnari|georgia/i.test(hint) && !/sans/i.test(hint)) {
      fontFamily = 'serif';
    } else if (/garuda|arial|helvetica|tahoma|prompt|kanit|sukhumvit|noto\s*sans/i.test(hint)) {
      fontFamily = 'sans';
    } else {
      fontFamily = 'sarabun';
    }
    return { fontFamily, bold, italic };
  }

  function measureTextWidthPt(text, fontSizePt, fontFamily, bold, italic) {
    const ctx2d = getMeasureCtx();
    const prof = getFontProfile(fontFamily);
    ctx2d.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${fontSizePt}px ${prof.cssFamily}`;
    return ctx2d.measureText(String(text || '')).width;
  }

  function fitFontSizeToWidth(text, targetWidthPt, rawFontSizePt, fontFamily, bold, italic) {
    const baseSize = Math.max(6, Math.min(96, Number(rawFontSizePt) || 14));
    const str = String(text || '').trim();
    if (!str || !targetWidthPt || targetWidthPt <= 0) return Math.round(baseSize * 2) / 2;
    const measured = measureTextWidthPt(str, baseSize, fontFamily, bold, italic);
    if (!measured || measured <= 0) return Math.round(baseSize * 2) / 2;
    const ratio = targetWidthPt / measured;
    let fitted = baseSize;
    if (ratio < 0.96 || ratio > 1.15) {
      fitted = baseSize * Math.max(0.52, Math.min(1.12, ratio));
    }
    return Math.max(6, Math.min(96, Math.round(fitted * 2) / 2));
  }

  function createTextReplaceFromLine(pInfo, ln, ed) {
    const style = detectLineFontStyle(ln);
    const fittedSize = fitFontSizeToWidth(ln.str, ln.w, ln.fontSize, style.fontFamily, style.bold, style.italic);
    let bgColor = '#ffffff';
    if (pInfo && pInfo.canvas && pInfo.viewport) {
      try {
        const v1 = pInfo.viewport.convertToViewportPoint(ln.x, ln.y);
        const v2 = pInfo.viewport.convertToViewportPoint(ln.x + ln.w, ln.y + ln.h);
        const dprX = pInfo.canvas.width / (pInfo.viewport.width || 1);
        const dprY = pInfo.canvas.height / (pInfo.viewport.height || 1);
        const sx = Math.min(v1[0], v2[0]) * dprX;
        const sy = Math.min(v1[1], v2[1]) * dprY;
        const sw = Math.abs(v2[0] - v1[0]) * dprX;
        const sh = Math.abs(v2[1] - v1[1]) * dprY;
        bgColor = sampleEdgeColor(pInfo.canvas, sx, sy, sw, sh);
      } catch (_) {}
    }
    const measuredW = measureTextWidthPt(ln.str, fittedSize, style.fontFamily, style.bold, style.italic);
    const boxW = Math.max(ln.w + 10, measuredW + 14, 44);
    const boxH = Math.max(ln.h + 2, fittedSize * 1.38 + 4, 18);
    return {
      type: 'text-replace',
      pageIndex: pInfo.pageIndex,
      x: ln.x,
      y: ln.y,
      w: boxW,
      h: boxH,
      origRect: { x: ln.x, y: ln.y, w: ln.w, h: ln.h },
      text: ln.str,
      fontSize: fittedSize,
      fontFamily: style.fontFamily,
      bold: style.bold,
      italic: style.italic,
      color: (ed && ed.toolState && ed.toolState.color) || '#111827',
      bgColor,
    };
  }

  const STAMP_PRESETS = [
    { id: 'approved', label: 'อนุมัติ', color: '#15803d' },
    { id: 'paid', label: 'ชำระแล้ว', color: '#1d4ed8' },
    { id: 'urgent', label: 'ด่วน', color: '#dc2626' },
    { id: 'confidential', label: 'ลับ', color: '#991b1b' },
    { id: 'certified', label: 'สำเนาถูกต้อง', color: '#1e40af' },
    { id: 'rejected', label: 'ปฏิเสธ', color: '#b91c1c' },
    { id: 'draft', label: 'ร่าง', color: '#475569' },
  ];

  // ============================================================
  // Scoped Styles for PageEditor & Interactive Tool Panels
  // ============================================================
  function ensureStyles() {
    if (document.getElementById('pdfstudio-edit-styles')) return;
    const style = document.createElement('style');
    style.id = 'pdfstudio-edit-styles';
    style.textContent = `
      .pe-root { display:flex; flex-direction:column; height:calc(100vh - 150px); min-height:540px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:12px; overflow:hidden; font-family:inherit; color:#0f172a; position:relative; }
      .pe-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:8px 12px; background:#ffffff; border-bottom:1px solid #e2e8f0; z-index:20; }
      .pe-tb-group { display:inline-flex; align-items:center; gap:4px; padding-right:8px; margin-right:4px; border-right:1px solid #e2e8f0; }
      .pe-tb-group:last-child { border-right:none; margin-right:0; padding-right:0; }
      .pe-btn { display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border:1px solid #cbd5e1; border-radius:7px; background:#fff; color:#1e293b; font-size:13px; cursor:pointer; transition:all .15s; white-space:nowrap; }
      .pe-btn:hover:not(:disabled) { background:#f8fafc; border-color:#94a3b8; }
      .pe-btn.active { background:#e11d48; color:#fff; border-color:#e11d48; }
      .pe-btn.primary { background:#2563eb; color:#fff; border-color:#2563eb; }
      .pe-btn.primary:hover:not(:disabled) { background:#1d4ed8; }
      .pe-btn.danger { color:#dc2626; border-color:#fecaca; }
      .pe-btn.danger:hover:not(:disabled) { background:#fef2f2; }
      .pe-btn:disabled { opacity:.45; cursor:not-allowed; }
      .pe-input, .pe-select { padding:4px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px; background:#fff; color:#0f172a; }
      .pe-input-sm { width:64px; }
      .pe-color { width:30px; height:28px; padding:1px; border:1px solid #cbd5e1; border-radius:6px; cursor:pointer; background:#fff; }
      .pe-label { font-size:12px; color:#475569; display:inline-flex; align-items:center; gap:4px; }
      .pe-note { padding:6px 12px; background:#fffbeb; border-bottom:1px solid #fde68a; color:#92400e; font-size:12.5px; display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .pe-props { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:6px 12px; background:#f8fafc; border-bottom:1px solid #e2e8f0; font-size:12.5px; min-height:36px; }
      .pe-body { display:flex; flex:1; min-height:0; overflow:hidden; position:relative; }
      .pe-thumbs { width:152px; flex-shrink:0; background:#e2e8f0; border-right:1px solid #cbd5e1; overflow-y:auto; padding:10px 8px; display:flex; flex-direction:column; gap:10px; }
      .pe-thumbs.collapsed { display:none; }
      .pe-thumb-item { display:flex; flex-direction:column; align-items:center; gap:4px; padding:6px; border-radius:8px; cursor:pointer; border:2px solid transparent; background:rgba(255,255,255,.55); transition:all .15s; }
      .pe-thumb-item:hover { background:#fff; }
      .pe-thumb-item.active { border-color:#e11d48; background:#fff; box-shadow:0 2px 6px rgba(225,29,72,.15); }
      .pe-thumb-box { width:112px; min-height:140px; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,.12); display:flex; align-items:center; justify-content:center; overflow:hidden; }
      .pe-thumb-box canvas { width:100%; height:auto; display:block; }
      .pe-thumb-num { font-size:11.5px; color:#334155; font-weight:600; }
      .pe-stage-wrap { flex:1; overflow:auto; padding:18px 20px 64px; display:flex; flex-direction:column; align-items:center; gap:20px; position:relative; }
      .pe-page-card { display:flex; flex-direction:column; align-items:center; gap:6px; }
      .pe-page-hdr { font-size:12px; color:#64748b; font-weight:600; }
      .pe-page-stage { position:relative; background:#fff; box-shadow:0 4px 16px rgba(15,23,42,.12); user-select:none; touch-action:none; }
      .pe-page-stage canvas.pe-canvas { display:block; width:100%; height:100%; pointer-events:none; }
      .pe-svg-layer { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; }
      .pe-overlay { position:absolute; inset:0; width:100%; height:100%; z-index:5; }
      .pe-overlay.drawing { cursor:crosshair; }
      .pe-text-hit { position:absolute; border:1px dashed rgba(37,99,235,.45); background:rgba(59,130,246,.05); cursor:text; transition:background .12s, border-color .12s; box-sizing:border-box; z-index:2; }
      .pe-text-hit:hover { border-color:#2563eb; background:rgba(59,130,246,.14); }
      .pe-obj { position:absolute; box-sizing:border-box; cursor:move; z-index:6; border:1.5px dashed transparent; }
      .pe-obj:hover { border-color:rgba(37,99,235,.65); }
      .pe-obj.selected { border:1.5px solid #2563eb; z-index:10; box-shadow:0 0 0 1px rgba(37,99,235,.2); }
      .pe-obj-inner { width:100%; height:100%; overflow:hidden; position:relative; box-sizing:border-box; }
      .pe-obj-del { position:absolute; top:-11px; right:-11px; width:22px; height:22px; border-radius:50%; background:#dc2626; color:#fff; border:2px solid #fff; font-size:12px; line-height:1; display:none; align-items:center; justify-content:center; cursor:pointer; z-index:20; box-shadow:0 1px 4px rgba(0,0,0,.25); padding:0; }
      .pe-obj.selected .pe-obj-del { display:flex; }
      .pe-obj-drag { position:absolute; top:-11px; left:-11px; width:22px; height:22px; border-radius:50%; background:#2563eb; color:#fff; border:2px solid #fff; font-size:11px; line-height:1; display:none; align-items:center; justify-content:center; cursor:grab; z-index:20; box-shadow:0 1px 4px rgba(0,0,0,.25); padding:0; user-select:none; }
      .pe-obj-drag:active { cursor:grabbing; }
      .pe-obj.is-text.selected .pe-obj-drag { display:flex; }
      .pe-handle { position:absolute; width:10px; height:10px; background:#fff; border:2px solid #2563eb; border-radius:2px; display:none; z-index:15; }
      .pe-obj.selected .pe-handle { display:block; }
      .pe-handle.nw { left:-6px; top:-6px; cursor:nwse-resize; }
      .pe-handle.ne { right:-6px; top:-6px; cursor:nesw-resize; }
      .pe-handle.sw { left:-6px; bottom:-6px; cursor:nesw-resize; }
      .pe-handle.se { right:-6px; bottom:-6px; cursor:nwse-resize; }
      .pe-rubber { position:absolute; border:2px dashed #e11d48; background:rgba(225,29,72,.1); pointer-events:none; z-index:30; }
      .pe-crop-shade { position:absolute; inset:0; pointer-events:none; z-index:4; }
      .pe-bottombar { position:absolute; bottom:12px; left:50%; transform:translateX(-50%); display:flex; align-items:center; gap:8px; padding:6px 14px; background:rgba(15,23,42,.88); color:#fff; border-radius:999px; font-size:12.5px; z-index:25; box-shadow:0 4px 14px rgba(0,0,0,.25); }
      .pe-bottombar button { background:transparent; border:none; color:#fff; cursor:pointer; font-size:14px; padding:2px 6px; border-radius:4px; }
      .pe-bottombar button:hover { background:rgba(255,255,255,.15); }
      .pe-inline-ta { width:100%; height:100%; border:none; outline:none; resize:none; padding:1px 3px; margin:0; font-family:inherit; background:transparent; box-sizing:border-box; overflow:hidden; line-height:1.2; cursor:text; }
      .pe-obj.is-text .pe-obj-inner { overflow:visible; }
      /* Modal */
      .pe-modal-bg { position:fixed; inset:0; background:rgba(15,23,42,.55); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px; }
      .pe-modal { background:#fff; border-radius:14px; width:100%; max-width:540px; max-height:90vh; overflow:auto; box-shadow:0 20px 50px rgba(0,0,0,.3); color:#0f172a; }
      .pe-modal-hdr { display:flex; align-items:center; justify-content:space-between; padding:14px 18px; border-bottom:1px solid #e2e8f0; font-weight:700; font-size:15px; }
      .pe-modal-body { padding:16px 18px; display:flex; flex-direction:column; gap:12px; }
      .pe-modal-ftr { display:flex; justify-content:flex-end; gap:8px; padding:12px 18px; border-top:1px solid #e2e8f0; background:#f8fafc; }
      .pe-tabs { display:flex; gap:6px; border-bottom:1px solid #e2e8f0; padding-bottom:8px; }
      .pe-tab { padding:6px 12px; border-radius:7px; border:1px solid #cbd5e1; background:#fff; cursor:pointer; font-size:13px; }
      .pe-tab.active { background:#2563eb; color:#fff; border-color:#2563eb; }
      .pe-sig-pad { width:100%; height:180px; border:2px dashed #cbd5e1; border-radius:10px; background:#fff; touch-action:none; cursor:crosshair; display:block; }
      .pe-sig-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(120px,1fr)); gap:8px; }
      .pe-sig-card { position:relative; border:2px solid #e2e8f0; border-radius:8px; padding:6px; background:#fff; cursor:pointer; display:flex; align-items:center; justify-content:center; height:64px; }
      .pe-sig-card.active { border-color:#e11d48; background:#fff1f2; }
      .pe-sig-card img { max-width:100%; max-height:100%; object-fit:contain; }
      .pe-sig-card .del { position:absolute; top:2px; right:2px; width:18px; height:18px; border-radius:50%; background:#ef4444; color:#fff; border:none; font-size:11px; cursor:pointer; line-height:1; }
      /* Metadata & Fill-Form panels */
      .pe-card { background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:18px; color:#0f172a; }
      .pe-form-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(240px,1fr)); gap:12px; }
      .pe-field { display:flex; flex-direction:column; gap:5px; }
      .pe-field label { font-size:13px; font-weight:600; color:#334155; }
      .pe-field input[type="text"], .pe-field textarea, .pe-field select { padding:8px 10px; border:1px solid #cbd5e1; border-radius:8px; font-size:13.5px; font-family:inherit; background:#fff; color:#0f172a; }
      .pe-fill-split { display:grid; grid-template-columns:minmax(300px, 1fr) minmax(300px, 420px); gap:16px; align-items:start; }
      .pe-fill-preview { background:#e2e8f0; border-radius:12px; padding:14px; max-height:72vh; overflow:auto; display:flex; flex-direction:column; gap:12px; align-items:center; }
      .pe-fill-preview canvas { max-width:100%; height:auto; background:#fff; box-shadow:0 2px 8px rgba(0,0,0,.12); }
      .pe-fill-panel { background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; max-height:72vh; overflow:auto; display:flex; flex-direction:column; gap:12px; }
      @media (max-width: 820px) {
        .pe-thumbs { position:absolute; left:0; top:0; bottom:0; z-index:22; box-shadow:4px 0 18px rgba(0,0,0,.2); }
        .pe-fill-split { grid-template-columns:1fr; }
      }
    `;
    document.head.appendChild(style);
  }

  // ============================================================
  // General Helpers
  // ============================================================
  let uidCounter = 1;
  function uid(prefix) {
    return (prefix || 'o') + '_' + Date.now().toString(36) + '_' + (uidCounter++);
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function baseName(name) {
    return String(name || 'document.pdf').replace(/\.pdf$/i, '');
  }

  function outName(orig, suffix) {
    return baseName(orig) + '-' + suffix + '.pdf';
  }

  function notify(ctx, msg, type) {
    if (ctx && typeof ctx.toast === 'function') {
      ctx.toast(msg, type || 'info');
    }
  }

  function setProgress(ctx, pct, msg) {
    if (ctx && typeof ctx.progress === 'function') {
      ctx.progress(pct, msg);
    }
  }

  function hexToRgb01(hex) {
    const clean = String(hex || '#000000').replace('#', '').trim();
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const n = parseInt(full, 16) || 0;
    return {
      r: ((n >> 16) & 255) / 255,
      g: ((n >> 8) & 255) / 255,
      b: (n & 255) / 255,
    };
  }

  function toPdfRgb(PDFLib, hex) {
    const c = hexToRgb01(hex);
    return PDFLib.rgb(c.r, c.g, c.b);
  }

  function rgbToHex(r, g, b) {
    const h = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
  }

  function todayThaiDate() {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear() + 543;
    return dd + '/' + mm + '/' + yyyy;
  }

  function dataUrlToUint8(dataUrl) {
    const parts = String(dataUrl).split(',');
    const bin = atob(parts[1] || '');
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function canvasToBlobSafe(ctx, canvas, type, quality) {
    if (ctx && typeof ctx.canvasToBlob === 'function') {
      return await ctx.canvasToBlob(canvas, type || 'image/png', quality);
    }
    return await new Promise((resolve, reject) => {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('แปลงภาพจาก canvas ไม่สำเร็จ'))), type || 'image/png', quality);
    });
  }

  async function readFileAsArrayBuffer(file) {
    if (file instanceof ArrayBuffer) return file;
    if (file instanceof Uint8Array) return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    if (file && typeof file.arrayBuffer === 'function') return await file.arrayBuffer();
    throw new Error('ไม่สามารถอ่านข้อมูลไฟล์ได้');
  }

  async function loadPdfSafe(ctx, fileOrBuf, opts) {
    if (ctx && typeof ctx.loadPdf === 'function') {
      return await ctx.loadPdf(fileOrBuf, opts);
    }
    const buf = await readFileAsArrayBuffer(fileOrBuf);
    const PDFLib = (ctx && ctx.PDFLib) || window.PDFLib;
    return await PDFLib.PDFDocument.load(buf, Object.assign({ ignoreEncryption: true }, opts || {}));
  }

  async function openPdfjsSafe(ctx, fileOrBuf, opts) {
    if (ctx && typeof ctx.openPdfjs === 'function') {
      return await ctx.openPdfjs(fileOrBuf, opts);
    }
    const pdfjs = await ctx.getPdfjs();
    const buf = await readFileAsArrayBuffer(fileOrBuf);
    return await pdfjs.getDocument(Object.assign({ data: new Uint8Array(buf) }, opts || {})).promise;
  }

  async function getPdfFont(ctx, pdfDoc, fontFamily, bold, italic) {
    const prof = getFontProfile(fontFamily || 'sarabun');
    const variant = bold ? 'bold' : (italic ? 'italic' : 'regular');
    const key = prof.id + ':' + variant;
    let docMap = FONT_VARIANT_CACHE.get(pdfDoc);
    if (!docMap) {
      docMap = new Map();
      FONT_VARIANT_CACHE.set(pdfDoc, docMap);
    }
    if (docMap.has(key)) return docMap.get(key);

    const url = prof[variant] || prof.regular;
    try {
      if (window.fontkit && typeof pdfDoc.registerFontkit === 'function') {
        pdfDoc.registerFontkit(window.fontkit);
      }
      if (!FONT_BYTES_CACHE.has(url)) {
        FONT_BYTES_CACHE.set(url, fetch(url).then(r => {
          if (!r.ok) throw new Error('Font fetch failed: ' + url);
          return r.arrayBuffer();
        }));
      }
      const bytes = await FONT_BYTES_CACHE.get(url);
      const embedded = await pdfDoc.embedFont(bytes, { subset: false });
      // Prime sara aa (U+0E32) in pdf-lib ToUnicode map before any sara am (U+0E33) decomposition
      try { embedded.encodeText('อา'); } catch (_) {}
      docMap.set(key, embedded);
      return embedded;
    } catch (err) {
      console.warn('getPdfFont fallback for', key, err);
      return await getThaiFont(ctx, pdfDoc);
    }
  }

  async function getThaiFont(ctx, pdfDoc) {
    if (FONT_CACHE.has(pdfDoc)) return FONT_CACHE.get(pdfDoc);
    let font = null;
    try {
      if (window.fontkit && typeof pdfDoc.registerFontkit === 'function') {
        pdfDoc.registerFontkit(window.fontkit);
        const url = FONT_PROFILES.sarabun.regular;
        if (!FONT_BYTES_CACHE.has(url)) {
          FONT_BYTES_CACHE.set(url, fetch(url).then(r => {
            if (!r.ok) throw new Error('Font fetch failed');
            return r.arrayBuffer();
          }));
        }
        font = await pdfDoc.embedFont(await FONT_BYTES_CACHE.get(url), { subset: false });
      }
    } catch (_) {}
    if (!font && ctx && typeof ctx.embedThaiFont === 'function') {
      try {
        font = await ctx.embedThaiFont(pdfDoc);
      } catch (e) {
        console.warn('embedThaiFont failed, trying fallback:', e);
      }
    }
    if (!font) {
      const PDFLib = (ctx && ctx.PDFLib) || window.PDFLib;
      font = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);
    }
    FONT_CACHE.set(pdfDoc, font);
    return font;
  }

  function parsePageRanges(spec, totalPages) {
    const s = String(spec || '').trim();
    if (!s) {
      return Array.from({ length: totalPages }, (_, i) => i);
    }
    const set = new Set();
    for (const part of s.split(',')) {
      const p = part.trim();
      if (!p) continue;
      const m = p.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        const a = Math.max(1, parseInt(m[1], 10));
        const b = Math.min(totalPages, parseInt(m[2], 10));
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(i - 1);
      } else if (/^\d+$/.test(p)) {
        const n = parseInt(p, 10);
        if (n >= 1 && n <= totalPages) set.add(n - 1);
      }
    }
    return Array.from(set).sort((a, b) => a - b);
  }

  function wrapLines(text, font, fontSize, maxWidth) {
    const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    if (!maxWidth || maxWidth <= 0) return rawLines;
    const out = [];
    for (const raw of rawLines) {
      if (!raw) { out.push(''); continue; }
      let cur = '';
      for (const ch of Array.from(raw)) {
        const next = cur + ch;
        let w = 0;
        try { w = font.widthOfTextAtSize(next, fontSize); } catch (_) { w = next.length * fontSize * 0.5; }
        if (w > maxWidth && cur.length > 0) {
          out.push(cur);
          cur = ch;
        } else {
          cur = next;
        }
      }
      if (cur) out.push(cur);
    }
    return out;
  }

  function drawBoxText(page, text, rect, opts) {
    const { font, size, color, opacity, lineHeightFactor } = opts;
    const fSize = Math.max(6, Number(size) || 14);
    const lh = fSize * (lineHeightFactor || 1.25);
    const padX = opts.padX != null ? opts.padX : 2;
    const padY = opts.padY != null ? opts.padY : 2;
    const maxW = Math.max(10, rect.w - padX * 2);
    const normalized = String(text || '').replace(/\t/g, '    ').replace(/[\u200B-\u200D\uFEFF\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
    const lines = wrapLines(normalized, font, fSize, opts.wrap !== false ? maxW : 0);
    let y = rect.y + rect.h - padY - fSize * 0.88;
    for (const line of lines) {
      if (line.length > 0) {
        try {
          page.drawText(line, {
            x: rect.x + padX,
            y,
            size: fSize,
            font,
            color,
            opacity: opacity != null ? opacity : 1,
          });
        } catch (err) {
          // Keep all glyphs supported by the embedded font (Thai + ASCII) and drop only unencodable ones
          let safe = '';
          for (const ch of Array.from(line)) {
            try {
              font.encodeText(ch);
              safe += ch;
            } catch (_) {
              safe += ' ';
            }
          }
          if (safe.trim()) {
            page.drawText(safe, {
              x: rect.x + padX,
              y,
              size: fSize,
              font,
              color,
              opacity: opacity != null ? opacity : 1,
            });
          }
        }
      }
      y -= lh;
    }
  }

  function sampleEdgeColor(canvas, sx, sy, sw, sh) {
    const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    const cw = canvas.width;
    const ch = canvas.height;
    const x0 = Math.max(0, Math.min(cw - 1, Math.floor(sx)));
    const y0 = Math.max(0, Math.min(ch - 1, Math.floor(sy)));
    const x1 = Math.max(x0 + 1, Math.min(cw, Math.ceil(sx + sw)));
    const y1 = Math.max(y0 + 1, Math.min(ch, Math.ceil(sy + sh)));
    const pts = [];
    const stepX = Math.max(1, Math.floor((x1 - x0) / 16));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 16));
    for (let x = x0; x < x1; x += stepX) {
      pts.push([x, Math.max(0, y0 - 1)], [x, Math.min(ch - 1, y1)]);
    }
    for (let y = y0; y < y1; y += stepY) {
      pts.push([Math.max(0, x0 - 1), y], [Math.min(cw - 1, x1), y]);
    }
    let rs = [], gs = [], bs = [];
    for (const [px, py] of pts) {
      const d = ctx2d.getImageData(px, py, 1, 1).data;
      if (d[3] > 20) {
        rs.push(d[0]); gs.push(d[1]); bs.push(d[2]);
      }
    }
    if (!rs.length) return '#ffffff';
    rs.sort((a, b) => a - b);
    gs.sort((a, b) => a - b);
    bs.sort((a, b) => a - b);
    const mid = Math.floor(rs.length / 2);
    return rgbToHex(rs[mid], gs[mid], bs[mid]);
  }

  async function runOcrSafe(ctx, canvas, lang) {
    const targetLang = lang || 'tha+eng';
    if (ctx && typeof ctx.ocr === 'function') {
      try {
        const res = await ctx.ocr(canvas, targetLang);
        if (typeof res === 'string') return res.trim();
        if (res && typeof res.text === 'string') return res.text.trim();
        if (res && res.data && typeof res.data.text === 'string') return res.data.text.trim();
      } catch (e1) {
        const res2 = await ctx.ocr(canvas, { lang: targetLang });
        if (typeof res2 === 'string') return res2.trim();
        if (res2 && typeof res2.text === 'string') return res2.text.trim();
        if (res2 && res2.data && typeof res2.data.text === 'string') return res2.data.text.trim();
      }
    }
    if (ctx && ctx.ocr && typeof ctx.ocr.recognize === 'function') {
      const res = await ctx.ocr.recognize(canvas, targetLang);
      if (typeof res === 'string') return res.trim();
      if (res && typeof res.text === 'string') return res.text.trim();
      if (res && res.data && typeof res.data.text === 'string') return res.data.text.trim();
    }
    if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') {
      const worker = await window.Tesseract.createWorker(targetLang, 1, {
        workerPath: '/vendor/pdf-studio/tesseract/worker.min.js',
        corePath: '/vendor/pdf-studio/tesseract/core',
        langPath: '/vendor/pdf-studio/tesseract/lang',
      });
      try {
        const r = await worker.recognize(canvas);
        return (r && r.data && r.data.text ? r.data.text : '').trim();
      } finally {
        await worker.terminate();
      }
    }
    throw new Error('ระบบ OCR ยังไม่พร้อมใช้งาน');
  }

  async function callWorkerConvert(ctx, op, file, opts) {
    if (ctx && ctx.worker && typeof ctx.worker.convert === 'function') {
      const src = Function.prototype.toString.call(ctx.worker.convert);
      const m = src.match(/^[^(]*\(([^)]*)\)/);
      const params = m ? m[1].split(',').map(s => s.trim()).filter(Boolean) : [];
      let res;
      if (params.length === 1 && params[0].startsWith('{')) {
        res = await ctx.worker.convert({ op, file, opts: opts || {} });
      } else if (params[0] && /file|blob|buf/i.test(params[0])) {
        res = await ctx.worker.convert(file, op, opts || {});
      } else {
        res = await ctx.worker.convert(op, file, opts || {});
      }
      if (Array.isArray(res)) return res;
      if (res && res.blob) return [res];
      if (res instanceof Blob) return [{ name: outName(file.name, op), blob: res }];
      return res;
    }
    // Direct API fallback per blueprint spec
    const qs = new URLSearchParams({ op, name: file.name || 'input.pdf' });
    if (opts && Object.keys(opts).length) {
      qs.set('opts', JSON.stringify(opts));
    }
    const resp = await fetch('/api/pdf-studio/convert?' + qs.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) {
      const err = new Error(data.error || ('ส่งงานไปยังเครื่องลูกข่ายไม่สำเร็จ (' + resp.status + ')'));
      err.code = data.code || (resp.status === 503 ? 'NO_NODE' : 'WORKER_ERROR');
      throw err;
    }
    const jobId = data.jobId;
    while (true) {
      await new Promise(r => setTimeout(r, 1200));
      const stResp = await fetch('/api/pdf-studio/jobs/' + encodeURIComponent(jobId));
      const st = await stResp.json();
      if (st.progress != null) {
        let msg = 'เครื่องลูกข่ายกำลังประมวลผล...';
        if (st.message && /setup|install/i.test(st.message)) {
          msg = 'กำลังติดตั้งชุดเครื่องมือบนเครื่องลูกข่าย (ครั้งแรก ~1-2 นาที)...';
        }
        setProgress(ctx, Math.round(st.progress), msg);
      }
      if (st.status === 'failed') throw new Error(st.error || 'งานบนเครื่องลูกข่ายล้มเหลว');
      if (st.status === 'done') {
        const filesOut = [];
        for (const item of (st.outputs || [])) {
          const fResp = await fetch(item.url || ('/api/pdf-studio/jobs/' + encodeURIComponent(jobId) + '/file/' + encodeURIComponent(item.name)));
          if (!fResp.ok) throw new Error('ดาวน์โหลดผลลัพธ์ไม่สำเร็จ');
          filesOut.push({ name: item.name, blob: await fResp.blob() });
        }
        return filesOut;
      }
    }
  }

  function appendPageAnnotation(pdfDoc, PDFLib, page, annotDict) {
    const annotRef = pdfDoc.context.register(annotDict);
    const annotsKey = PDFLib.PDFName.of('Annots');
    let annots = page.node.lookup(annotsKey);
    if (!annots || typeof annots.push !== 'function') {
      annots = pdfDoc.context.obj([]);
      page.node.set(annotsKey, annots);
    }
    annots.push(annotRef);
    return annotRef;
  }

  function roundedRectSvgPath(w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    return [
      `M ${rad} 0`,
      `L ${w - rad} 0`,
      `Q ${w} 0 ${w} ${rad}`,
      `L ${w} ${h - rad}`,
      `Q ${w} ${h} ${w - rad} ${h}`,
      `L ${rad} ${h}`,
      `Q 0 ${h} 0 ${h - rad}`,
      `L 0 ${rad}`,
      `Q 0 0 ${rad} 0`,
      'Z',
    ].join(' ');
  }

  function extractTextLines(textContent) {
    const styles = textContent.styles || {};
    const rawItems = [];
    for (const item of (textContent.items || [])) {
      if (!item || !item.str || !item.str.trim()) continue;
      const tr = item.transform || [12, 0, 0, 12, 0, 0];
      const fontSize = Math.hypot(tr[2], tr[3]) || Math.hypot(tr[0], tr[1]) || item.height || 12;
      const tx = tr[4];
      const ty = tr[5];
      const w = item.width > 0 ? item.width : Math.max(fontSize * 0.5 * item.str.length, 6);
      const st = styles[item.fontName] || {};
      rawItems.push({
        str: item.str,
        tx,
        ty,
        x: tx,
        y: ty - fontSize * 0.30,
        w,
        h: fontSize * 1.36,
        fontSize,
        fontName: item.fontName || '',
        fontFamilyHint: st.fontFamily || '',
      });
    }
    rawItems.sort((a, b) => {
      if (Math.abs(b.ty - a.ty) > Math.max(a.fontSize, b.fontSize) * 0.45) {
        return b.ty - a.ty;
      }
      return a.x - b.x;
    });
    const groups = [];
    for (const it of rawItems) {
      let merged = false;
      for (let i = groups.length - 1; i >= Math.max(0, groups.length - 6); i--) {
        const g = groups[i];
        const refSize = Math.max(g.fontSize, it.fontSize);
        const sameLine = Math.abs(g.ty - it.ty) <= refSize * 0.45;
        const gap = it.x - (g.x + g.w);
        if (sameLine && gap >= -refSize * 0.5 && gap <= refSize * 1.8) {
          const sep = (gap > refSize * 0.22 && !g.str.endsWith(' ') && !it.str.startsWith(' ')) ? ' ' : '';
          g.str += sep + it.str;
          const right = Math.max(g.x + g.w, it.x + it.w);
          const bottom = Math.min(g.y, it.y);
          const top = Math.max(g.y + g.h, it.y + it.h);
          g.x = Math.min(g.x, it.x);
          g.y = bottom;
          g.w = right - g.x;
          g.h = top - bottom;
          if (it.str.length > g._domLen) {
            g._domLen = it.str.length;
            g.fontName = it.fontName;
            g.fontFamilyHint = it.fontFamilyHint;
          }
          g.fontSize = Math.max(g.fontSize, it.fontSize);
          g.items.push(it);
          merged = true;
          break;
        }
      }
      if (!merged) {
        groups.push({
          str: it.str,
          tx: it.tx,
          ty: it.ty,
          x: it.x,
          y: it.y,
          w: it.w,
          h: it.h,
          fontSize: it.fontSize,
          fontName: it.fontName,
          fontFamilyHint: it.fontFamilyHint,
          _domLen: it.str.length,
          items: [it],
        });
      }
    }
    for (const g of groups) {
      g.str = g.str.replace(/\u0E33\u0E32/g, '\u0E33');
    }
    return groups;
  }

  // ============================================================
  // Shared PageEditor Class (Lazy Canvas + PDF-Point Overlays)
  // ============================================================
  class PageEditor {
    constructor(containerEl, ctx, config) {
      ensureStyles();
      this.el = containerEl;
      this.ctx = ctx;
      this.cfg = config || {};
      this.file = ctx.files && ctx.files[0];
      this.pdfjsDoc = null;
      this.numPages = 0;
      this.scale = this.cfg.initialScale || 1.5;
      this.pages = []; // [{ pageIndex, pageNum, cardEl, stageEl, canvasWrap, overlayEl, svgEl, thumbEl, viewport, renderedScale, canvas }]
      this.objects = [];
      this.imageStore = new Map(); // imgId -> { dataUrl, mime }
      this.selectedId = null;
      this.activeAction = this.cfg.defaultAction || 'select';
      this.history = [[]];
      this.historyIdx = 0;
      this.currentPageIdx = 0;
      this.destroyed = false;
      this.pageObserver = null;
      this.thumbObserver = null;
      this.dragState = null;
      this._boundKeyDown = this._onKeyDown.bind(this);
      this._boundPointerMove = this._onPointerMove.bind(this);
      this._boundPointerUp = this._onPointerUp.bind(this);
      this.toolState = Object.assign({
        color: '#dc2626',
        fillColor: '#ffffff',
        useFill: false,
        fontSize: 15,
        strokeWidth: 2,
        opacity: 1,
      }, this.cfg.initialState || {});
    }

    async init() {
      if (!this.file) throw new Error('ไม่พบไฟล์ PDF');
      this.el.innerHTML = '';
      this.root = document.createElement('div');
      this.root.className = 'pe-root';

      // Top toolbar
      this.toolbarEl = document.createElement('div');
      this.toolbarEl.className = 'pe-toolbar';
      this.root.appendChild(this.toolbarEl);

      // Optional info note
      if (this.cfg.noteText) {
        const note = document.createElement('div');
        note.className = 'pe-note';
        note.innerHTML = '<span>ℹ️ ' + this._esc(this.cfg.noteText) + '</span>';
        this.root.appendChild(note);
      }

      // Dynamic properties bar
      this.propsEl = document.createElement('div');
      this.propsEl.className = 'pe-props';
      this.root.appendChild(this.propsEl);

      // Main body (thumbs + stage)
      const body = document.createElement('div');
      body.className = 'pe-body';

      this.thumbsEl = document.createElement('div');
      this.thumbsEl.className = 'pe-thumbs';
      if (window.innerWidth <= 820) this.thumbsEl.classList.add('collapsed');
      body.appendChild(this.thumbsEl);

      this.stageWrapEl = document.createElement('div');
      this.stageWrapEl.className = 'pe-stage-wrap';
      body.appendChild(this.stageWrapEl);

      this.root.appendChild(body);

      // Bottom floating bar
      this.bottomBarEl = document.createElement('div');
      this.bottomBarEl.className = 'pe-bottombar';
      this.bottomBarEl.innerHTML = `
        <button type="button" data-nav="prev" title="หน้าก่อนหน้า">◀</button>
        <span data-nav="page-info">หน้า 1 / 1</span>
        <button type="button" data-nav="next" title="หน้าถัดไป">▶</button>
        <span style="opacity:.4">|</span>
        <button type="button" data-zoom="out" title="ซูมออก">−</button>
        <span data-zoom="label">${Math.round(this.scale * 100)}%</span>
        <button type="button" data-zoom="in" title="ซูมเข้า">+</button>
        <button type="button" data-zoom="fit" title="พอดีหน้าจอ">พอดี</button>
      `;
      this.bottomBarEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.nav === 'prev') this.scrollToPage(Math.max(0, this.currentPageIdx - 1));
        if (btn.dataset.nav === 'next') this.scrollToPage(Math.min(this.numPages - 1, this.currentPageIdx + 1));
        if (btn.dataset.zoom === 'out') this.setScale(Math.max(0.6, +(this.scale - 0.25).toFixed(2)));
        if (btn.dataset.zoom === 'in') this.setScale(Math.min(3.0, +(this.scale + 0.25).toFixed(2)));
        if (btn.dataset.zoom === 'fit') this.fitWidth();
      });
      this.root.appendChild(this.bottomBarEl);
      this.el.appendChild(this.root);

      this.renderToolbar();
      this.renderPropsBar();

      // Open PDF via PDF.js
      this.pdfjsDoc = await openPdfjsSafe(this.ctx, this.file);
      this.numPages = this.pdfjsDoc.numPages;

      // Get first page size for placeholders
      const p1 = await this.pdfjsDoc.getPage(1);
      const vp1 = p1.getViewport({ scale: this.scale });
      const defW = vp1.width;
      const defH = vp1.height;

      this.pages = [];
      for (let i = 0; i < this.numPages; i++) {
        const pageNum = i + 1;
        // Thumbnail
        const thumbItem = document.createElement('div');
        thumbItem.className = 'pe-thumb-item' + (i === 0 ? ' active' : '');
        thumbItem.dataset.pageIndex = String(i);
        thumbItem.innerHTML = `<div class="pe-thumb-box"><span style="font-size:11px;color:#94a3b8">${pageNum}</span></div><span class="pe-thumb-num">หน้า ${pageNum}</span>`;
        thumbItem.addEventListener('click', () => this.scrollToPage(i));
        this.thumbsEl.appendChild(thumbItem);

        // Main page card
        const cardEl = document.createElement('div');
        cardEl.className = 'pe-page-card';
        cardEl.dataset.pageIndex = String(i);

        const hdrEl = document.createElement('div');
        hdrEl.className = 'pe-page-hdr';
        hdrEl.textContent = 'หน้า ' + pageNum + ' / ' + this.numPages;
        cardEl.appendChild(hdrEl);

        const stageEl = document.createElement('div');
        stageEl.className = 'pe-page-stage';
        stageEl.style.width = defW + 'px';
        stageEl.style.height = defH + 'px';

        const canvasSlot = document.createElement('div');
        canvasSlot.style.cssText = 'position:absolute;inset:0;';
        stageEl.appendChild(canvasSlot);

        const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svgEl.setAttribute('class', 'pe-svg-layer');
        stageEl.appendChild(svgEl);

        const overlayEl = document.createElement('div');
        overlayEl.className = 'pe-overlay';
        overlayEl.dataset.pageIndex = String(i);
        stageEl.appendChild(overlayEl);

        cardEl.appendChild(stageEl);
        this.stageWrapEl.appendChild(cardEl);

        const pageInfo = {
          pageIndex: i,
          pageNum,
          cardEl,
          stageEl,
          canvasSlot,
          svgEl,
          overlayEl,
          thumbEl: thumbItem,
          viewport: null,
          canvas: null,
          renderedScale: 0,
          thumbRendered: false,
          rendering: false,
          textHitsLoaded: false,
        };
        this.pages.push(pageInfo);
        this._bindOverlayEvents(pageInfo);
      }

      this._updateBottomBar();
      this._setupObservers();
      window.addEventListener('keydown', this._boundKeyDown);
      window.addEventListener('pointermove', this._boundPointerMove);
      window.addEventListener('pointerup', this._boundPointerUp);
      window.addEventListener('pointercancel', this._boundPointerUp);

      if (typeof this.cfg.onReady === 'function') {
        await this.cfg.onReady(this);
      }
      return this;
    }

    _esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    _setupObservers() {
      if (this.pageObserver) this.pageObserver.disconnect();
      if (this.thumbObserver) this.thumbObserver.disconnect();

      this.pageObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const idx = Number(entry.target.dataset.pageIndex);
          const pInfo = this.pages[idx];
          if (!pInfo) continue;
          if (entry.isIntersecting) {
            if (entry.intersectionRatio > 0.25) {
              this.currentPageIdx = idx;
              this._highlightThumb(idx);
              this._updateBottomBar();
            }
            this.ensurePageRendered(pInfo);
          }
        }
      }, {
        root: this.stageWrapEl,
        rootMargin: '320px 0px',
        threshold: [0.01, 0.3],
      });

      this.thumbObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = Number(entry.target.dataset.pageIndex);
          const pInfo = this.pages[idx];
          if (pInfo && !pInfo.thumbRendered) {
            this._renderThumb(pInfo);
          }
        }
      }, { root: this.thumbsEl, rootMargin: '150px 0px' });

      for (const p of this.pages) {
        this.pageObserver.observe(p.cardEl);
        this.thumbObserver.observe(p.thumbEl);
      }
    }

    async _renderThumb(pInfo) {
      if (this.destroyed || pInfo.thumbRendered) return;
      pInfo.thumbRendered = true;
      try {
        const { canvas } = await this.ctx.renderPage(this.pdfjsDoc, pInfo.pageNum, 0.24);
        if (this.destroyed) return;
        const box = pInfo.thumbEl.querySelector('.pe-thumb-box');
        if (box) {
          box.innerHTML = '';
          box.appendChild(canvas);
        }
      } catch (_) {}
    }

    async ensurePageRendered(pInfo) {
      if (this.destroyed || pInfo.rendering) return;
      if (pInfo.renderedScale === this.scale && pInfo.viewport) return;
      pInfo.rendering = true;
      const targetScale = this.scale;
      try {
        const { canvas, viewport } = await this.ctx.renderPage(this.pdfjsDoc, pInfo.pageNum, targetScale);
        if (this.destroyed) return;
        pInfo.viewport = viewport;
        pInfo.canvas = canvas;
        pInfo.renderedScale = targetScale;
        canvas.className = 'pe-canvas';
        pInfo.stageEl.style.width = viewport.width + 'px';
        pInfo.stageEl.style.height = viewport.height + 'px';
        pInfo.canvasSlot.innerHTML = '';
        pInfo.canvasSlot.appendChild(canvas);
        pInfo.svgEl.setAttribute('viewBox', `0 0 ${viewport.width} ${viewport.height}`);
        this.renderPageObjects(pInfo.pageIndex);
        if (typeof this.cfg.onPageRendered === 'function') {
          await this.cfg.onPageRendered(pInfo, this);
        }
      } catch (err) {
        console.error('renderPage error:', err);
      } finally {
        pInfo.rendering = false;
      }
    }

    _highlightThumb(idx) {
      for (const p of this.pages) {
        p.thumbEl.classList.toggle('active', p.pageIndex === idx);
      }
    }

    _updateBottomBar() {
      const pi = this.bottomBarEl.querySelector('[data-nav="page-info"]');
      const zl = this.bottomBarEl.querySelector('[data-zoom="label"]');
      if (pi) pi.textContent = `หน้า ${this.currentPageIdx + 1} / ${this.numPages || 1}`;
      if (zl) zl.textContent = Math.round(this.scale * 100) + '%';
    }

    scrollToPage(idx) {
      const p = this.pages[idx];
      if (!p) return;
      this.currentPageIdx = idx;
      this._highlightThumb(idx);
      this._updateBottomBar();
      p.cardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    async setScale(newScale) {
      if (Math.abs(newScale - this.scale) < 0.01) return;
      this.scale = newScale;
      this._updateBottomBar();
      for (const p of this.pages) {
        if (p.viewport) {
          const ratio = newScale / p.renderedScale;
          p.stageEl.style.width = (p.viewport.width * ratio) + 'px';
          p.stageEl.style.height = (p.viewport.height * ratio) + 'px';
        }
      }
      // Re-render visible pages
      const cur = this.pages[this.currentPageIdx];
      if (cur) await this.ensurePageRendered(cur);
      for (let d = 1; d <= 2; d++) {
        if (this.pages[this.currentPageIdx - d]) this.ensurePageRendered(this.pages[this.currentPageIdx - d]);
        if (this.pages[this.currentPageIdx + d]) this.ensurePageRendered(this.pages[this.currentPageIdx + d]);
      }
    }

    async fitWidth() {
      const p = this.pages[this.currentPageIdx] || this.pages[0];
      if (!p || !this.pdfjsDoc) return;
      const pdfPage = await this.pdfjsDoc.getPage(p.pageNum);
      const vp1 = pdfPage.getViewport({ scale: 1 });
      const avail = Math.max(300, this.stageWrapEl.clientWidth - 48);
      const target = Math.max(0.6, Math.min(2.5, +(avail / vp1.width).toFixed(2)));
      this.setScale(target);
    }

    // ---- Coordinate conversion using PDF.js viewport.convertToPdfPoint ----
    clientToViewport(pInfo, clientX, clientY) {
      const rect = pInfo.overlayEl.getBoundingClientRect();
      const sx = pInfo.viewport.width / (rect.width || 1);
      const sy = pInfo.viewport.height / (rect.height || 1);
      return {
        vx: Math.max(0, Math.min(pInfo.viewport.width, (clientX - rect.left) * sx)),
        vy: Math.max(0, Math.min(pInfo.viewport.height, (clientY - rect.top) * sy)),
      };
    }

    viewportRectToPdfRect(pInfo, vx1, vy1, vx2, vy2) {
      const p1 = pInfo.viewport.convertToPdfPoint(vx1, vy1);
      const p2 = pInfo.viewport.convertToPdfPoint(vx2, vy2);
      return {
        x: Math.min(p1[0], p2[0]),
        y: Math.min(p1[1], p2[1]),
        w: Math.abs(p2[0] - p1[0]),
        h: Math.abs(p2[1] - p1[1]),
      };
    }

    pdfRectToCssPct(pInfo, r) {
      const v1 = pInfo.viewport.convertToViewportPoint(r.x, r.y);
      const v2 = pInfo.viewport.convertToViewportPoint(r.x + r.w, r.y + r.h);
      const left = Math.min(v1[0], v2[0]);
      const top = Math.min(v1[1], v2[1]);
      const width = Math.abs(v2[0] - v1[0]);
      const height = Math.abs(v2[1] - v1[1]);
      return {
        left: (left / pInfo.viewport.width) * 100,
        top: (top / pInfo.viewport.height) * 100,
        width: (width / pInfo.viewport.width) * 100,
        height: (height / pInfo.viewport.height) * 100,
      };
    }

    // ---- Toolbar & Properties ----
    setAction(act) {
      this.activeAction = act;
      this.renderToolbar();
      this.renderPropsBar();
      for (const p of this.pages) {
        p.overlayEl.classList.toggle('drawing', act !== 'select');
      }
    }

    renderToolbar() {
      if (this.cfg.customToolbar) {
        this.toolbarEl.style.display = 'none';
        if (typeof this.cfg.onStateChange === 'function') this.cfg.onStateChange(this);
        return;
      }
      const tb = this.toolbarEl;
      tb.innerHTML = '';

      // Group 1: Sidebar toggle + Undo/Redo
      const g1 = document.createElement('div');
      g1.className = 'pe-tb-group';
      const btnThumb = this._mkBtn('📑 หน้า', () => this.thumbsEl.classList.toggle('collapsed'), false, 'ซ่อน/แสดงแถบหน้า');
      const btnUndo = this._mkBtn('↶ ย้อนกลับ', () => this.undo(), false, 'ย้อนกลับ (Ctrl+Z)');
      btnUndo.disabled = this.historyIdx <= 0;
      const btnRedo = this._mkBtn('↷ ทำซ้ำ', () => this.redo(), false, 'ทำซ้ำ (Ctrl+Y)');
      btnRedo.disabled = this.historyIdx >= this.history.length - 1;
      g1.append(btnThumb, btnUndo, btnRedo);
      tb.appendChild(g1);

      // Group 2: Tool actions
      if (this.cfg.actions && this.cfg.actions.length) {
        const g2 = document.createElement('div');
        g2.className = 'pe-tb-group';
        for (const act of this.cfg.actions) {
          const b = this._mkBtn(act.label, () => {
            if (typeof act.onClick === 'function') {
              act.onClick(this);
            } else {
              this.setAction(act.id);
            }
          }, this.activeAction === act.id, act.title || act.label);
          g2.appendChild(b);
        }
        tb.appendChild(g2);
      }

      // Group 3: Extra custom toolbar controls
      if (typeof this.cfg.renderToolbarExtra === 'function') {
        const g3 = document.createElement('div');
        g3.className = 'pe-tb-group';
        this.cfg.renderToolbarExtra(g3, this);
        if (g3.childNodes.length) tb.appendChild(g3);
      }

      // Group 4: Delete selected
      const gDel = document.createElement('div');
      gDel.className = 'pe-tb-group';
      const btnDel = this._mkBtn('🗑️ ลบที่เลือก', () => this.deleteSelected(), false, 'ลบวัตถุที่เลือก (Delete)');
      btnDel.classList.add('danger');
      btnDel.disabled = !this.selectedId;
      gDel.appendChild(btnDel);
      tb.appendChild(gDel);
    }

    renderPropsBar() {
      this.propsEl.innerHTML = '';
      if (typeof this.cfg.renderProps === 'function') {
        this.cfg.renderProps(this.propsEl, this.getSelected(), this);
      }
      this.propsEl.style.display = this.propsEl.childNodes.length ? 'flex' : 'none';
    }

    _mkBtn(label, onClick, active, title) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pe-btn' + (active ? ' active' : '');
      b.textContent = label;
      if (title) b.title = title;
      b.addEventListener('click', onClick);
      return b;
    }

    // ---- Object & History Management ----
    _cloneObjects() {
      return JSON.parse(JSON.stringify(this.objects));
    }

    pushHistory() {
      this.history = this.history.slice(0, this.historyIdx + 1);
      this.history.push(this._cloneObjects());
      if (this.history.length > 60) {
        this.history.shift();
      } else {
        this.historyIdx++;
      }
      this.renderToolbar();
    }

    undo() {
      if (this.historyIdx <= 0) return;
      this.historyIdx--;
      this.objects = JSON.parse(JSON.stringify(this.history[this.historyIdx]));
      if (this.selectedId && !this.objects.find(o => o.id === this.selectedId)) {
        this.selectedId = null;
      }
      this.renderAllObjects();
      this.renderToolbar();
      this.renderPropsBar();
    }

    redo() {
      if (this.historyIdx >= this.history.length - 1) return;
      this.historyIdx++;
      this.objects = JSON.parse(JSON.stringify(this.history[this.historyIdx]));
      this.renderAllObjects();
      this.renderToolbar();
      this.renderPropsBar();
    }

    addObject(obj, selectIt) {
      if (!obj.id) obj.id = uid(obj.type || 'obj');
      this.objects.push(obj);
      if (selectIt !== false) this.selectedId = obj.id;
      this.pushHistory();
      this.renderPageObjects(obj.pageIndex);
      this.renderPropsBar();
      return obj;
    }

    updateObject(id, patch, commitHistory) {
      const obj = this.objects.find(o => o.id === id);
      if (!obj) return;
      Object.assign(obj, patch);
      if ((obj.type === 'text' || obj.type === 'text-replace') && (patch.fontSize != null || patch.fontFamily != null || patch.bold != null || patch.italic != null)) {
        const lines = String(obj.text || '').replace(/\r\n/g, '\n').split('\n');
        const fSize = Math.max(6, Number(obj.fontSize) || 14);
        let maxW = 0;
        for (const l of lines) {
          const lw = measureTextWidthPt(l, fSize, obj.fontFamily || 'sarabun', !!obj.bold, !!obj.italic);
          if (lw > maxW) maxW = lw;
        }
        const minOrigW = obj.origRect ? obj.origRect.w : 0;
        const minOrigH = obj.origRect ? obj.origRect.h : 0;
        const neededW = Math.max(minOrigW + 4, maxW + 14, 36);
        const neededH = Math.max(minOrigH + 2, lines.length * fSize * 1.28 + 6, 18);
        if (neededW > obj.w) obj.w = neededW;
        if (neededH > obj.h) {
          obj.y = Math.max(0, obj.y - (neededH - obj.h));
          obj.h = neededH;
        }
      }
      if (commitHistory) this.pushHistory();
      this.renderPageObjects(obj.pageIndex);
      if (this.selectedId === id) this.renderPropsBar();
    }

    getSelected() {
      return this.objects.find(o => o.id === this.selectedId) || null;
    }

    selectObject(id) {
      const prev = this.getSelected();
      this.selectedId = id || null;
      if (prev) this.renderPageObjects(prev.pageIndex);
      const cur = this.getSelected();
      if (cur && (!prev || prev.pageIndex !== cur.pageIndex)) {
        this.renderPageObjects(cur.pageIndex);
      }
      this.renderToolbar();
      this.renderPropsBar();
    }

    focusTextObject(id, selectAll) {
      const obj = this.objects.find(o => o.id === id);
      if (!obj) return;
      const pInfo = this.pages[obj.pageIndex];
      if (!pInfo || !pInfo.overlayEl) return;
      const ta = pInfo.overlayEl.querySelector(`.pe-obj[data-obj-id="${id}"] textarea.pe-inline-ta`);
      if (!ta) return;
      ta.focus();
      try {
        if (selectAll) {
          ta.select();
        } else {
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      } catch (_) {}
    }

    deleteObject(id) {
      const idx = this.objects.findIndex(o => o.id === id);
      if (idx === -1) return;
      const pageIndex = this.objects[idx].pageIndex;
      this.objects.splice(idx, 1);
      if (this.selectedId === id) this.selectedId = null;
      this.pushHistory();
      this.renderPageObjects(pageIndex);
      this.renderPropsBar();
    }

    deleteSelected() {
      if (this.selectedId) this.deleteObject(this.selectedId);
    }

    storeImage(dataUrl, mime) {
      const id = uid('img');
      this.imageStore.set(id, { dataUrl, mime: mime || 'image/png' });
      return id;
    }

    getImage(imgId) {
      return this.imageStore.get(imgId) || null;
    }

    // ---- Overlay Pointer Interactions ----
    _bindOverlayEvents(pInfo) {
      pInfo.overlayEl.addEventListener('pointerdown', (e) => {
        if (!pInfo.viewport) return;
        // Ignore clicks on object controls or inline textarea
        if (e.target.closest('.pe-obj-del') || e.target.closest('textarea') || e.target.closest('input')) return;

        // Resize handle?
        const handleEl = e.target.closest('.pe-handle');
        if (handleEl) {
          const objEl = handleEl.closest('.pe-obj');
          const obj = this.objects.find(o => o.id === objEl.dataset.objId);
          if (!obj) return;
          e.preventDefault();
          e.stopPropagation();
          this.selectObject(obj.id);
          const startVp = this.clientToViewport(pInfo, e.clientX, e.clientY);
          const v1 = pInfo.viewport.convertToViewportPoint(obj.x, obj.y);
          const v2 = pInfo.viewport.convertToViewportPoint(obj.x + obj.w, obj.y + obj.h);
          this.dragState = {
            kind: 'resize',
            corner: handleEl.dataset.corner,
            pInfo,
            obj,
            startVp,
            origBoxVp: {
              l: Math.min(v1[0], v2[0]),
              t: Math.min(v1[1], v2[1]),
              r: Math.max(v1[0], v2[0]),
              b: Math.max(v1[1], v2[1]),
            },
            moved: false,
          };
          return;
        }

        // Move existing object?
        const objEl = e.target.closest('.pe-obj');
        if (objEl) {
          const obj = this.objects.find(o => o.id === objEl.dataset.objId);
          if (!obj) return;
          e.preventDefault();
          e.stopPropagation();
          this.selectObject(obj.id);
          const startVp = this.clientToViewport(pInfo, e.clientX, e.clientY);
          const v1 = pInfo.viewport.convertToViewportPoint(obj.x, obj.y);
          const v2 = pInfo.viewport.convertToViewportPoint(obj.x + obj.w, obj.y + obj.h);
          this.dragState = {
            kind: 'move',
            pInfo,
            obj,
            startVp,
            origObj: JSON.parse(JSON.stringify(obj)),
            origBoxVp: {
              l: Math.min(v1[0], v2[0]),
              t: Math.min(v1[1], v2[1]),
              r: Math.max(v1[0], v2[0]),
              b: Math.max(v1[1], v2[1]),
            },
            moved: false,
          };
          return;
        }

        // Click on empty overlay
        if (e.target.closest('.pe-text-hit')) return;

        if (this.activeAction === 'select') {
          this.selectObject(null);
          return;
        }

        // Custom click-to-place mode?
        if (typeof this.cfg.onOverlayClick === 'function' && this.cfg.clickActions && this.cfg.clickActions.includes(this.activeAction)) {
          const vp = this.clientToViewport(pInfo, e.clientX, e.clientY);
          const pt = pInfo.viewport.convertToPdfPoint(vp.vx, vp.vy);
          this.cfg.onOverlayClick(pInfo, { x: pt[0], y: pt[1], vx: vp.vx, vy: vp.vy }, this);
          return;
        }

        // Freehand draw mode
        if (this.activeAction === 'freehand') {
          e.preventDefault();
          const vp = this.clientToViewport(pInfo, e.clientX, e.clientY);
          const pt = pInfo.viewport.convertToPdfPoint(vp.vx, vp.vy);
          const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
          pl.setAttribute('fill', 'none');
          pl.setAttribute('stroke', this.toolState.color || '#dc2626');
          pl.setAttribute('stroke-width', String((this.toolState.strokeWidth || 2) * this.scale));
          pl.setAttribute('stroke-linecap', 'round');
          pl.setAttribute('stroke-linejoin', 'round');
          pl.setAttribute('points', `${vp.vx},${vp.vy}`);
          pInfo.svgEl.appendChild(pl);
          this.dragState = {
            kind: 'freehand',
            pInfo,
            polyline: pl,
            vpPoints: [[vp.vx, vp.vy]],
            pdfPoints: [{ x: pt[0], y: pt[1] }],
          };
          return;
        }

        // Rubber-band rectangle / line / arrow draw
        e.preventDefault();
        const startVp = this.clientToViewport(pInfo, e.clientX, e.clientY);
        const rubber = document.createElement('div');
        rubber.className = 'pe-rubber';
        pInfo.overlayEl.appendChild(rubber);
        this.dragState = {
          kind: 'draw',
          pInfo,
          startVp,
          curVp: startVp,
          rubber,
        };
      });
    }

    _onPointerMove(e) {
      const ds = this.dragState;
      if (!ds) return;
      const pInfo = ds.pInfo;
      if (!pInfo || !pInfo.viewport) return;

      if (ds.kind === 'freehand') {
        const vp = this.clientToViewport(pInfo, e.clientX, e.clientY);
        const last = ds.vpPoints[ds.vpPoints.length - 1];
        if (Math.hypot(vp.vx - last[0], vp.vy - last[1]) < 2.5) return;
        ds.vpPoints.push([vp.vx, vp.vy]);
        const pt = pInfo.viewport.convertToPdfPoint(vp.vx, vp.vy);
        ds.pdfPoints.push({ x: pt[0], y: pt[1] });
        ds.polyline.setAttribute('points', ds.vpPoints.map(p => p[0] + ',' + p[1]).join(' '));
        return;
      }

      if (ds.kind === 'draw') {
        const curVp = this.clientToViewport(pInfo, e.clientX, e.clientY);
        ds.curVp = curVp;
        const l = Math.min(ds.startVp.vx, curVp.vx);
        const t = Math.min(ds.startVp.vy, curVp.vy);
        const w = Math.abs(curVp.vx - ds.startVp.vx);
        const h = Math.abs(curVp.vy - ds.startVp.vy);
        ds.rubber.style.left = (l / pInfo.viewport.width) * 100 + '%';
        ds.rubber.style.top = (t / pInfo.viewport.height) * 100 + '%';
        ds.rubber.style.width = (w / pInfo.viewport.width) * 100 + '%';
        ds.rubber.style.height = (h / pInfo.viewport.height) * 100 + '%';
        return;
      }

      if (ds.kind === 'move') {
        const curVp = this.clientToViewport(pInfo, e.clientX, e.clientY);
        const dx = curVp.vx - ds.startVp.vx;
        const dy = curVp.vy - ds.startVp.vy;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) ds.moved = true;
        const b = ds.origBoxVp;
        const pdfRect = this.viewportRectToPdfRect(pInfo, b.l + dx, b.t + dy, b.r + dx, b.b + dy);
        const dPdfX = pdfRect.x - ds.origObj.x;
        const dPdfY = pdfRect.y - ds.origObj.y;
        ds.obj.x = pdfRect.x;
        ds.obj.y = pdfRect.y;
        ds.obj.w = pdfRect.w;
        ds.obj.h = pdfRect.h;
        if (ds.obj.type === 'line' || ds.obj.type === 'arrow') {
          ds.obj.x1 = ds.origObj.x1 + dPdfX;
          ds.obj.y1 = ds.origObj.y1 + dPdfY;
          ds.obj.x2 = ds.origObj.x2 + dPdfX;
          ds.obj.y2 = ds.origObj.y2 + dPdfY;
        }
        if (ds.obj.type === 'freehand' && ds.origObj.points) {
          ds.obj.points = ds.origObj.points.map(pt => ({ x: pt.x + dPdfX, y: pt.y + dPdfY }));
        }
        this.renderPageObjects(pInfo.pageIndex);
        return;
      }

      if (ds.kind === 'resize') {
        const curVp = this.clientToViewport(pInfo, e.clientX, e.clientY);
        ds.moved = true;
        let { l, t, r, b } = ds.origBoxVp;
        if (ds.corner.includes('w')) l = Math.min(r - 12, curVp.vx);
        if (ds.corner.includes('e')) r = Math.max(l + 12, curVp.vx);
        if (ds.corner.includes('n')) t = Math.min(b - 12, curVp.vy);
        if (ds.corner.includes('s')) b = Math.max(t + 12, curVp.vy);
        const pdfRect = this.viewportRectToPdfRect(pInfo, l, t, r, b);
        const oldW = ds.obj.w || 1;
        const oldH = ds.obj.h || 1;
        const oldX = ds.obj.x;
        const oldY = ds.obj.y;
        ds.obj.x = pdfRect.x;
        ds.obj.y = pdfRect.y;
        ds.obj.w = Math.max(6, pdfRect.w);
        ds.obj.h = Math.max(6, pdfRect.h);
        if (ds.obj.type === 'line' || ds.obj.type === 'arrow') {
          ds.obj.x1 = ds.obj.x + ((ds.obj.x1 - oldX) / oldW) * ds.obj.w;
          ds.obj.y1 = ds.obj.y + ((ds.obj.y1 - oldY) / oldH) * ds.obj.h;
          ds.obj.x2 = ds.obj.x + ((ds.obj.x2 - oldX) / oldW) * ds.obj.w;
          ds.obj.y2 = ds.obj.y + ((ds.obj.y2 - oldY) / oldH) * ds.obj.h;
        }
        if (ds.obj.type === 'freehand' && ds.obj.points) {
          ds.obj.points = ds.obj.points.map(pt => ({
            x: ds.obj.x + ((pt.x - oldX) / oldW) * ds.obj.w,
            y: ds.obj.y + ((pt.y - oldY) / oldH) * ds.obj.h,
          }));
        }
        this.renderPageObjects(pInfo.pageIndex);
      }
    }

    async _onPointerUp() {
      const ds = this.dragState;
      if (!ds) return;
      this.dragState = null;
      const pInfo = ds.pInfo;

      if (ds.kind === 'freehand') {
        ds.polyline.remove();
        if (ds.pdfPoints.length >= 2) {
          const xs = ds.pdfPoints.map(p => p.x);
          const ys = ds.pdfPoints.map(p => p.y);
          const minX = Math.min(...xs), maxX = Math.max(...xs);
          const minY = Math.min(...ys), maxY = Math.max(...ys);
          this.addObject({
            type: 'freehand',
            pageIndex: pInfo.pageIndex,
            x: minX,
            y: minY,
            w: Math.max(4, maxX - minX),
            h: Math.max(4, maxY - minY),
            points: ds.pdfPoints,
            color: this.toolState.color || '#dc2626',
            strokeWidth: Number(this.toolState.strokeWidth) || 2,
            opacity: Number(this.toolState.opacity) || 1,
          });
        }
        return;
      }

      if (ds.kind === 'draw') {
        ds.rubber.remove();
        const vx1 = ds.startVp.vx, vy1 = ds.startVp.vy;
        const vx2 = ds.curVp.vx, vy2 = ds.curVp.vy;
        const vpW = Math.abs(vx2 - vx1);
        const vpH = Math.abs(vy2 - vy1);
        const p1 = pInfo.viewport.convertToPdfPoint(vx1, vy1);
        const p2 = pInfo.viewport.convertToPdfPoint(vx2, vy2);
        let pdfRect = this.viewportRectToPdfRect(pInfo, vx1, vy1, vx2, vy2);
        // Click without dragging -> default size
        if (vpW < 8 && vpH < 8) {
          const defW = 140, defH = 34;
          pdfRect = this.viewportRectToPdfRect(pInfo, vx1, vy1, vx1 + defW, vy1 + defH);
        }
        if (typeof this.cfg.onDrawComplete === 'function') {
          await this.cfg.onDrawComplete({
            action: this.activeAction,
            pInfo,
            pdfRect,
            p1: { x: p1[0], y: p1[1] },
            p2: { x: p2[0], y: p2[1] },
            vpRect: {
              x: Math.min(vx1, vx2),
              y: Math.min(vy1, vy2),
              w: Math.max(10, vpW),
              h: Math.max(10, vpH),
            },
          }, this);
        }
        return;
      }

      if ((ds.kind === 'move' || ds.kind === 'resize') && ds.moved) {
        this.pushHistory();
        this.renderPropsBar();
      }
    }

    _onKeyDown(e) {
      if (this.destroyed) return;
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      const isEditing = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isEditing) {
        e.preventDefault();
        if (e.shiftKey) this.redo(); else this.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isEditing) {
        e.preventDefault();
        this.redo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isEditing && this.selectedId) {
        e.preventDefault();
        this.deleteSelected();
      }
    }

    // ---- Rendering Overlay Objects ----
    renderAllObjects() {
      for (const p of this.pages) {
        if (p.viewport) this.renderPageObjects(p.pageIndex);
      }
    }

    renderPageObjects(pageIndex) {
      const pInfo = this.pages[pageIndex];
      if (!pInfo || !pInfo.viewport) return;

      // Remove existing .pe-obj and .pe-crop-shade (preserve .pe-text-hit)
      pInfo.overlayEl.querySelectorAll('.pe-obj, .pe-crop-shade').forEach(n => n.remove());
      pInfo.svgEl.innerHTML = '';

      const pageObjs = this.objects.filter(o => o.pageIndex === pageIndex);

      // Crop shading if crop mode
      if (typeof this.cfg.renderPageDecor === 'function') {
        this.cfg.renderPageDecor(pInfo, pageObjs, this);
      }

      for (const obj of pageObjs) {
        // Draw SVG strokes for line/arrow/freehand
        if (obj.type === 'freehand' && obj.points && obj.points.length >= 2) {
          const ptsStr = obj.points.map(pt => {
            const v = pInfo.viewport.convertToViewportPoint(pt.x, pt.y);
            return v[0] + ',' + v[1];
          }).join(' ');
          const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
          pl.setAttribute('fill', 'none');
          pl.setAttribute('stroke', obj.color || '#dc2626');
          pl.setAttribute('stroke-width', String((obj.strokeWidth || 2) * this.scale));
          pl.setAttribute('stroke-opacity', String(obj.opacity != null ? obj.opacity : 1));
          pl.setAttribute('stroke-linecap', 'round');
          pl.setAttribute('stroke-linejoin', 'round');
          pl.setAttribute('points', ptsStr);
          pInfo.svgEl.appendChild(pl);
        } else if (obj.type === 'line' || obj.type === 'arrow') {
          const v1 = pInfo.viewport.convertToViewportPoint(obj.x1, obj.y1);
          const v2 = pInfo.viewport.convertToViewportPoint(obj.x2, obj.y2);
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('x1', v1[0]); line.setAttribute('y1', v1[1]);
          line.setAttribute('x2', v2[0]); line.setAttribute('y2', v2[1]);
          line.setAttribute('stroke', obj.color || '#dc2626');
          line.setAttribute('stroke-width', String((obj.strokeWidth || 2) * this.scale));
          line.setAttribute('stroke-linecap', 'round');
          pInfo.svgEl.appendChild(line);
          if (obj.type === 'arrow') {
            const ang = Math.atan2(v2[1] - v1[1], v2[0] - v1[0]);
            const headLen = Math.max(10, (obj.strokeWidth || 2) * 4) * this.scale;
            const a1 = [v2[0] - headLen * Math.cos(ang - 0.45), v2[1] - headLen * Math.sin(ang - 0.45)];
            const a2 = [v2[0] - headLen * Math.cos(ang + 0.45), v2[1] - headLen * Math.sin(ang + 0.45)];
            const head = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
            head.setAttribute('fill', 'none');
            head.setAttribute('stroke', obj.color || '#dc2626');
            head.setAttribute('stroke-width', String((obj.strokeWidth || 2) * this.scale));
            head.setAttribute('stroke-linecap', 'round');
            head.setAttribute('stroke-linejoin', 'round');
            head.setAttribute('points', `${a1[0]},${a1[1]} ${v2[0]},${v2[1]} ${a2[0]},${a2[1]}`);
            pInfo.svgEl.appendChild(head);
          }
        }

        const pct = this.pdfRectToCssPct(pInfo, obj);
        const div = document.createElement('div');
        const isTextObj = obj.type === 'text' || obj.type === 'text-replace';
        div.className = 'pe-obj' + (isTextObj ? ' is-text' : '') + (obj.id === this.selectedId ? ' selected' : '');
        div.dataset.objId = obj.id;
        div.style.left = pct.left + '%';
        div.style.top = pct.top + '%';
        div.style.width = Math.max(pct.width, 1.2) + '%';
        div.style.height = Math.max(pct.height, 1.2) + '%';

        const inner = document.createElement('div');
        inner.className = 'pe-obj-inner';
        this._renderObjVisual(inner, obj, pInfo, div);
        div.appendChild(inner);

        // Drag handle for text boxes (since textarea fills inner area)
        if (isTextObj) {
          const drag = document.createElement('div');
          drag.className = 'pe-obj-drag';
          drag.textContent = '⠿';
          drag.title = 'ลากเพื่อย้ายตำแหน่งข้อความ';
          div.appendChild(drag);
        }

        // Delete button
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'pe-obj-del';
        del.textContent = '×';
        del.title = 'ลบ';
        del.addEventListener('click', (e) => {
          e.stopPropagation();
          this.deleteObject(obj.id);
        });
        div.appendChild(del);

        // 4 Corner resize handles
        for (const c of ['nw', 'ne', 'sw', 'se']) {
          const h = document.createElement('div');
          h.className = 'pe-handle ' + c;
          h.dataset.corner = c;
          div.appendChild(h);
        }
        pInfo.overlayEl.appendChild(div);
      }
    }

    _renderObjVisual(inner, obj, pInfo, wrapperEl) {
      if (typeof this.cfg.renderObject === 'function') {
        if (this.cfg.renderObject(inner, obj, pInfo, this) === true) return;
      }
      const scale = this.scale;
      if (obj.type === 'text' || obj.type === 'text-replace') {
        const prof = getFontProfile(obj.fontFamily || 'sarabun');
        inner.style.background = obj.bgColor || 'transparent';
        const ta = document.createElement('textarea');
        ta.className = 'pe-inline-ta';
        ta.spellcheck = false;
        ta.value = obj.text || '';
        ta.style.color = obj.color || '#111827';
        ta.style.fontFamily = prof.cssFamily;
        ta.style.fontWeight = obj.bold ? '700' : '400';
        ta.style.fontStyle = obj.italic ? 'italic' : 'normal';
        const fSizePt = Math.max(6, Number(obj.fontSize) || 14);
        ta.style.fontSize = Math.max(8, fSizePt * scale) + 'px';
        ta.style.lineHeight = '1.2';
        const isSingleLineReplace = obj.type === 'text-replace' && !String(obj.text || '').includes('\n');
        ta.style.whiteSpace = isSingleLineReplace ? 'pre' : 'pre-wrap';

        const syncBoxSize = () => {
          if (!wrapperEl || !pInfo || !pInfo.viewport) return;
          const val = ta.value || '';
          const lines = val.replace(/\r\n/g, '\n').split('\n');
          const multi = lines.length > 1;
          ta.style.whiteSpace = (!multi && obj.type === 'text-replace') ? 'pre' : 'pre-wrap';
          let maxLineW = 0;
          for (const l of lines) {
            const lw = measureTextWidthPt(l, fSizePt, obj.fontFamily || 'sarabun', !!obj.bold, !!obj.italic);
            if (lw > maxLineW) maxLineW = lw;
          }
          const minOrigW = obj.origRect ? obj.origRect.w : 0;
          const minOrigH = obj.origRect ? obj.origRect.h : 0;
          const neededW = Math.max(minOrigW + 4, maxLineW + 14, 36);
          const neededH = Math.max(minOrigH + 2, lines.length * fSizePt * 1.28 + 6, 18);
          let changed = false;
          if (neededW > obj.w) {
            obj.w = neededW;
            changed = true;
          }
          if (neededH > obj.h) {
            // Keep top edge anchored when growing downward (PDF Y goes up)
            const dh = neededH - obj.h;
            obj.y = Math.max(0, obj.y - dh);
            obj.h = neededH;
            changed = true;
          }
          if (changed) {
            const pct = this.pdfRectToCssPct(pInfo, obj);
            wrapperEl.style.left = pct.left + '%';
            wrapperEl.style.top = pct.top + '%';
            wrapperEl.style.width = Math.max(pct.width, 1.2) + '%';
            wrapperEl.style.height = Math.max(pct.height, 1.2) + '%';
          }
        };

        ta.addEventListener('focus', () => {
          if (this.selectedId !== obj.id) {
            this.selectedId = obj.id;
            pInfo.overlayEl.querySelectorAll('.pe-obj').forEach(el => {
              el.classList.toggle('selected', el.dataset.objId === obj.id);
            });
            this.renderToolbar();
            this.renderPropsBar();
          }
        });
        ta.addEventListener('input', () => {
          obj.text = ta.value;
          syncBoxSize();
        });
        ta.addEventListener('blur', () => {
          if (obj.text !== undefined) this.pushHistory();
        });
        inner.appendChild(ta);
      } else if (obj.type === 'whiteout') {
        inner.style.background = obj.bgColor || '#ffffff';
        inner.style.border = '1px dashed #94a3b8';
      } else if (obj.type === 'rect') {
        inner.style.border = `${Math.max(1, (obj.strokeWidth || 2) * scale)}px solid ${obj.color || '#dc2626'}`;
        inner.style.background = obj.useFill ? (obj.fillColor || '#ffffff') : 'transparent';
        inner.style.opacity = String(obj.opacity != null ? obj.opacity : 1);
      } else if (obj.type === 'ellipse') {
        inner.style.border = `${Math.max(1, (obj.strokeWidth || 2) * scale)}px solid ${obj.color || '#dc2626'}`;
        inner.style.borderRadius = '50%';
        inner.style.background = obj.useFill ? (obj.fillColor || '#ffffff') : 'transparent';
        inner.style.opacity = String(obj.opacity != null ? obj.opacity : 1);
      } else if (obj.type === 'image' || obj.type === 'signature') {
        const imgRec = this.getImage(obj.imgId);
        if (imgRec) {
          const im = document.createElement('img');
          im.src = imgRec.dataUrl;
          im.style.cssText = 'width:100%;height:100%;object-fit:contain;pointer-events:none;display:block;';
          inner.appendChild(im);
        }
        if (obj.type === 'signature' && obj.showDate) {
          const dt = document.createElement('div');
          dt.textContent = obj.dateText || todayThaiDate();
          dt.style.cssText = `position:absolute;bottom:0;left:0;right:0;text-align:center;font-size:${Math.max(9, 10 * scale)}px;color:#1e293b;background:rgba(255,255,255,.7);`;
          inner.appendChild(dt);
        }
      } else if (obj.type === 'highlight') {
        inner.style.background = obj.color || '#fde047';
        inner.style.opacity = String(obj.opacity != null ? obj.opacity : 0.38);
      } else if (obj.type === 'underline') {
        inner.style.borderBottom = `${Math.max(2, (obj.strokeWidth || 2) * scale)}px solid ${obj.color || '#2563eb'}`;
      } else if (obj.type === 'strikeout') {
        const bar = document.createElement('div');
        bar.style.cssText = `position:absolute;left:0;right:0;top:50%;height:${Math.max(2, (obj.strokeWidth || 2) * scale)}px;background:${obj.color || '#dc2626'};transform:translateY(-50%);`;
        inner.appendChild(bar);
      } else if (obj.type === 'note') {
        inner.style.cssText = 'display:flex;align-items:center;justify-content:center;background:#fef08a;border:1.5px solid #ca8a04;border-radius:6px;font-size:16px;box-shadow:0 2px 5px rgba(0,0,0,.15);';
        inner.title = obj.text || 'โน้ตย่อ';
        inner.textContent = '💬';
      } else if (obj.type === 'stamp') {
        const ang = obj.angle || 0;
        const col = obj.color || '#dc2626';
        inner.style.cssText = `display:flex;flex-direction:column;align-items:center;justify-content:center;border:3px double ${col};border-radius:10px;color:${col};font-weight:800;opacity:${obj.opacity != null ? obj.opacity : 0.85};transform:rotate(${-ang}deg);text-align:center;padding:2px 6px;`;
        if (obj.imgId) {
          const imgRec = this.getImage(obj.imgId);
          if (imgRec) {
            inner.style.border = 'none';
            inner.innerHTML = `<img src="${imgRec.dataUrl}" style="width:100%;height:100%;object-fit:contain;pointer-events:none;">`;
          }
        } else {
          const main = document.createElement('div');
          main.textContent = obj.text || 'อนุมัติ';
          main.style.fontSize = Math.max(11, Math.min(26, obj.h * 0.42 * scale)) + 'px';
          inner.appendChild(main);
          if (obj.includeDate) {
            const sub = document.createElement('div');
            sub.textContent = obj.dateText || todayThaiDate();
            sub.style.fontSize = Math.max(8, Math.min(13, obj.h * 0.22 * scale)) + 'px';
            inner.appendChild(sub);
          }
        }
      } else if (obj.type === 'hyperlink') {
        inner.style.cssText = 'background:rgba(37,99,235,.12);border:1.5px dashed #2563eb;display:flex;align-items:flex-end;justify-content:flex-start;padding:2px 4px;font-size:11px;color:#1d4ed8;font-weight:600;';
        inner.textContent = obj.linkMode === 'page' ? ('🔗 ไปหน้า ' + (obj.targetPage || 1)) : ('🔗 ' + (obj.url || 'https://...'));
      } else if (obj.type === 'redact') {
        inner.style.cssText = `background:${obj.color || '#000000'};display:flex;align-items:center;justify-content:center;color:#fff;font-size:${Math.max(9, 10 * scale)}px;font-weight:700;`;
        if (obj.label) inner.textContent = obj.label;
      } else if (obj.type === 'crop') {
        inner.style.cssText = 'border:2px solid #e11d48;background:transparent;';
      } else if (obj.type && obj.type.startsWith('form-')) {
        inner.style.cssText = 'background:rgba(59,130,246,.12);border:1.5px solid #2563eb;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:11px;color:#1e3a8a;font-weight:600;padding:2px 4px;text-align:center;';
        const icons = {
          'form-textfield': '🔤 ',
          'form-multiline': '📝 ',
          'form-checkbox': '☑️ ',
          'form-radio': '🔘 ',
          'form-dropdown': '🔽 ',
          'form-signature': '✍️ ',
          'form-req-sig': '✍️ ลายเซ็น ',
          'form-req-name': '👤 ชื่อ-สกุล ',
          'form-req-date': '📅 วันที่ ',
        };
        inner.textContent = (icons[obj.type] || '') + (obj.fieldLabel || obj.fieldName || '');
      }
    }

    // ---- Shared PDF Export for Standard Drawing Objects ----
    async drawStandardObjects(pdfDoc, objects) {
      const PDFLib = this.ctx.PDFLib || window.PDFLib;
      const thaiFont = await getThaiFont(this.ctx, pdfDoc);
      const pages = pdfDoc.getPages();
      const embeddedImgs = new Map();

      const getEmbeddedImg = async (imgId) => {
        if (embeddedImgs.has(imgId)) return embeddedImgs.get(imgId);
        const rec = this.getImage(imgId);
        if (!rec) return null;
        const bytes = dataUrlToUint8(rec.dataUrl);
        let img;
        if (rec.mime && rec.mime.includes('jpeg') || rec.dataUrl.startsWith('data:image/jpeg')) {
          img = await pdfDoc.embedJpg(bytes);
        } else {
          img = await pdfDoc.embedPng(bytes);
        }
        embeddedImgs.set(imgId, img);
        return img;
      };

      for (const obj of objects) {
        const page = pages[obj.pageIndex];
        if (!page) continue;
        const { height: pageHeight } = page.getSize();

        if (obj.type === 'whiteout') {
          page.drawRectangle({
            x: obj.x, y: obj.y, width: obj.w, height: obj.h,
            color: toPdfRgb(PDFLib, obj.bgColor || '#ffffff'),
          });
        } else if (obj.type === 'text-replace') {
          const r = obj.origRect || obj;
          const bgRgb = toPdfRgb(PDFLib, obj.bgColor || '#ffffff');
          page.drawRectangle({
            x: r.x - 1.5, y: r.y - 1.5, width: r.w + 3, height: r.h + 3,
            color: bgRgb,
          });
          if (obj.bgColor && obj.bgColor !== 'transparent' && (obj.w > r.w + 2 || obj.h > r.h + 2)) {
            page.drawRectangle({
              x: obj.x, y: obj.y, width: obj.w, height: obj.h,
              color: bgRgb,
            });
          }
          if (obj.text && obj.text.trim()) {
            const fnt = await getPdfFont(this.ctx, pdfDoc, obj.fontFamily || 'sarabun', !!obj.bold, !!obj.italic);
            const hasNewline = String(obj.text).includes('\n');
            drawBoxText(page, obj.text, obj, {
              font: fnt,
              size: obj.fontSize || 13,
              color: toPdfRgb(PDFLib, obj.color || '#111827'),
              lineHeightFactor: 1.2,
              padX: 2,
              padY: 1,
              wrap: hasNewline,
            });
          }
        } else if (obj.type === 'text') {
          if (obj.bgColor && obj.bgColor !== 'transparent') {
            page.drawRectangle({
              x: obj.x, y: obj.y, width: obj.w, height: obj.h,
              color: toPdfRgb(PDFLib, obj.bgColor),
            });
          }
          if (obj.text) {
            const fnt = await getPdfFont(this.ctx, pdfDoc, obj.fontFamily || 'sarabun', !!obj.bold, !!obj.italic);
            drawBoxText(page, obj.text, obj, {
              font: fnt,
              size: obj.fontSize || 15,
              color: toPdfRgb(PDFLib, obj.color || '#111827'),
              lineHeightFactor: 1.2,
              padX: 2,
              padY: 1,
            });
          }
        } else if (obj.type === 'rect') {
          const opts = {
            x: obj.x, y: obj.y, width: obj.w, height: obj.h,
            borderColor: toPdfRgb(PDFLib, obj.color || '#dc2626'),
            borderWidth: Number(obj.strokeWidth) || 2,
            opacity: obj.opacity != null ? obj.opacity : 1,
            borderOpacity: obj.opacity != null ? obj.opacity : 1,
          };
          if (obj.useFill) opts.color = toPdfRgb(PDFLib, obj.fillColor || '#ffffff');
          page.drawRectangle(opts);
        } else if (obj.type === 'ellipse') {
          const opts = {
            x: obj.x + obj.w / 2,
            y: obj.y + obj.h / 2,
            xScale: obj.w / 2,
            yScale: obj.h / 2,
            borderColor: toPdfRgb(PDFLib, obj.color || '#dc2626'),
            borderWidth: Number(obj.strokeWidth) || 2,
            opacity: obj.opacity != null ? obj.opacity : 1,
            borderOpacity: obj.opacity != null ? obj.opacity : 1,
          };
          if (obj.useFill) opts.color = toPdfRgb(PDFLib, obj.fillColor || '#ffffff');
          page.drawEllipse(opts);
        } else if (obj.type === 'line' || obj.type === 'arrow') {
          const col = toPdfRgb(PDFLib, obj.color || '#dc2626');
          const sw = Number(obj.strokeWidth) || 2;
          page.drawLine({
            start: { x: obj.x1, y: obj.y1 },
            end: { x: obj.x2, y: obj.y2 },
            thickness: sw,
            color: col,
          });
          if (obj.type === 'arrow') {
            const ang = Math.atan2(obj.y2 - obj.y1, obj.x2 - obj.x1);
            const hl = Math.max(8, sw * 4);
            page.drawLine({
              start: { x: obj.x2, y: obj.y2 },
              end: { x: obj.x2 - hl * Math.cos(ang - 0.45), y: obj.y2 - hl * Math.sin(ang - 0.45) },
              thickness: sw,
              color: col,
            });
            page.drawLine({
              start: { x: obj.x2, y: obj.y2 },
              end: { x: obj.x2 - hl * Math.cos(ang + 0.45), y: obj.y2 - hl * Math.sin(ang + 0.45) },
              thickness: sw,
              color: col,
            });
          }
        } else if (obj.type === 'image' || obj.type === 'signature') {
          const img = await getEmbeddedImg(obj.imgId);
          if (img) {
            const boxH = obj.type === 'signature' && obj.showDate ? obj.h * 0.78 : obj.h;
            const boxY = obj.type === 'signature' && obj.showDate ? obj.y + obj.h * 0.22 : obj.y;
            const iw = img.width || obj.w;
            const ih = img.height || boxH;
            const fit = Math.min(obj.w / iw, boxH / ih);
            const dw = iw * fit;
            const dh = ih * fit;
            const dx = obj.x + (obj.w - dw) / 2;
            const dy = boxY + (boxH - dh) / 2;
            page.drawImage(img, { x: dx, y: dy, width: dw, height: dh });
          }
          if (obj.type === 'signature' && obj.showDate) {
            const dtText = obj.dateText || todayThaiDate();
            const fSize = Math.max(8, Math.min(13, obj.h * 0.18));
            let tw = 40;
            try { tw = thaiFont.widthOfTextAtSize(dtText, fSize); } catch (_) {}
            page.drawText(dtText, {
              x: obj.x + Math.max(0, (obj.w - tw) / 2),
              y: obj.y + 2,
              size: fSize,
              font: thaiFont,
              color: toPdfRgb(PDFLib, '#1e293b'),
            });
          }
        } else if (obj.type === 'highlight') {
          page.drawRectangle({
            x: obj.x, y: obj.y, width: obj.w, height: obj.h,
            color: toPdfRgb(PDFLib, obj.color || '#fde047'),
            opacity: obj.opacity != null ? obj.opacity : 0.35,
          });
        } else if (obj.type === 'underline') {
          page.drawLine({
            start: { x: obj.x, y: obj.y + 1 },
            end: { x: obj.x + obj.w, y: obj.y + 1 },
            thickness: Number(obj.strokeWidth) || 2,
            color: toPdfRgb(PDFLib, obj.color || '#2563eb'),
          });
        } else if (obj.type === 'strikeout') {
          const midY = obj.y + obj.h / 2;
          page.drawLine({
            start: { x: obj.x, y: midY },
            end: { x: obj.x + obj.w, y: midY },
            thickness: Number(obj.strokeWidth) || 2,
            color: toPdfRgb(PDFLib, obj.color || '#dc2626'),
          });
        } else if (obj.type === 'freehand' && obj.points && obj.points.length >= 2) {
          // pdf-lib drawSvgPath flips SVG Y relative to opts.y, so sy = pageHeight - py maps back to py
          const d = obj.points.map((pt, idx) => (idx === 0 ? 'M ' : 'L ') + pt.x.toFixed(2) + ' ' + (pageHeight - pt.y).toFixed(2)).join(' ');
          page.drawSvgPath(d, {
            x: 0,
            y: pageHeight,
            borderColor: toPdfRgb(PDFLib, obj.color || '#dc2626'),
            borderWidth: Number(obj.strokeWidth) || 2,
            borderOpacity: obj.opacity != null ? obj.opacity : 1,
          });
        } else if (obj.type === 'note') {
          const contents = PDFLib.PDFHexString
            ? PDFLib.PDFHexString.fromText(obj.text || 'โน้ตย่อ')
            : PDFLib.PDFString.of(obj.text || 'Note');
          const author = PDFLib.PDFHexString
            ? PDFLib.PDFHexString.fromText('PDF Studio')
            : PDFLib.PDFString.of('PDF Studio');
          const annotDict = pdfDoc.context.obj({
            Type: PDFLib.PDFName.of('Annot'),
            Subtype: PDFLib.PDFName.of('Text'),
            Rect: [obj.x, obj.y, obj.x + Math.max(20, obj.w), obj.y + Math.max(20, obj.h)],
            Contents: contents,
            T: author,
            Name: PDFLib.PDFName.of('Comment'),
            C: [1, 0.85, 0.2],
            F: 4,
            Open: false,
          });
          appendPageAnnotation(pdfDoc, PDFLib, page, annotDict);
        } else if (obj.type === 'stamp') {
          if (obj.imgId) {
            const img = await getEmbeddedImg(obj.imgId);
            if (img) {
              page.drawImage(img, {
                x: obj.x, y: obj.y, width: obj.w, height: obj.h,
                opacity: obj.opacity != null ? obj.opacity : 0.85,
                rotate: PDFLib.degrees(obj.angle || 0),
              });
            }
          } else {
            const col = toPdfRgb(PDFLib, obj.color || '#dc2626');
            const op = obj.opacity != null ? obj.opacity : 0.85;
            const cx = obj.x + obj.w / 2;
            const cy = obj.y + obj.h / 2;
            const hasOps = PDFLib.pushGraphicsState && PDFLib.translate && PDFLib.rotateDegrees && PDFLib.popGraphicsState;
            if (hasOps) {
              page.pushOperators(
                PDFLib.pushGraphicsState(),
                PDFLib.translate(cx, cy),
                PDFLib.rotateDegrees(obj.angle || 0)
              );
              const outerD = roundedRectSvgPath(obj.w, obj.h, Math.min(10, obj.h * 0.22));
              page.drawSvgPath(outerD, {
                x: -obj.w / 2, y: obj.h / 2,
                borderColor: col, borderWidth: 2.2, borderOpacity: op,
              });
              const ins = 3.5;
              if (obj.w > 16 && obj.h > 14) {
                const innerD = roundedRectSvgPath(obj.w - ins * 2, obj.h - ins * 2, Math.min(7, (obj.h - ins * 2) * 0.2));
                page.drawSvgPath(innerD, {
                  x: -obj.w / 2 + ins, y: obj.h / 2 - ins,
                  borderColor: col, borderWidth: 0.9, borderOpacity: op,
                });
              }
              const mainText = obj.text || 'อนุมัติ';
              let mainSize = Math.max(10, Math.min(28, obj.h * (obj.includeDate ? 0.38 : 0.48)));
              try {
                const mw = thaiFont.widthOfTextAtSize(mainText, mainSize);
                if (mw > obj.w - 14) mainSize = Math.max(8, mainSize * ((obj.w - 14) / mw));
              } catch (_) {}
              let tw = mainText.length * mainSize * 0.45;
              try { tw = thaiFont.widthOfTextAtSize(mainText, mainSize); } catch (_) {}
              const mainY = obj.includeDate ? (obj.h * 0.04) : (-mainSize * 0.34);
              page.drawText(mainText, {
                x: -tw / 2, y: mainY, size: mainSize, font: thaiFont, color: col, opacity: op,
              });
              if (obj.includeDate) {
                const dTxt = obj.dateText || todayThaiDate();
                const dSize = Math.max(7, Math.min(12, obj.h * 0.22));
                let dw = dTxt.length * dSize * 0.45;
                try { dw = thaiFont.widthOfTextAtSize(dTxt, dSize); } catch (_) {}
                page.drawText(dTxt, {
                  x: -dw / 2, y: -obj.h * 0.32, size: dSize, font: thaiFont, color: col, opacity: op,
                });
              }
              page.pushOperators(PDFLib.popGraphicsState());
            } else {
              page.drawRectangle({
                x: obj.x, y: obj.y, width: obj.w, height: obj.h,
                borderColor: col, borderWidth: 2, borderOpacity: op,
              });
              drawBoxText(page, obj.text || 'อนุมัติ', obj, { font: thaiFont, size: 16, color: col, opacity: op });
            }
          }
        }
      }
    }

    destroy() {
      this.destroyed = true;
      if (this.pageObserver) this.pageObserver.disconnect();
      if (this.thumbObserver) this.thumbObserver.disconnect();
      window.removeEventListener('keydown', this._boundKeyDown);
      window.removeEventListener('pointermove', this._boundPointerMove);
      window.removeEventListener('pointerup', this._boundPointerUp);
      window.removeEventListener('pointercancel', this._boundPointerUp);
      if (this.pdfjsDoc && typeof this.pdfjsDoc.destroy === 'function') {
        try { this.pdfjsDoc.destroy(); } catch (_) {}
      }
      this.el.innerHTML = '';
    }
  }

  // ============================================================
  // Signature Storage & Creator Modal Helper
  // ============================================================
  function loadSavedSignatures() {
    try {
      const raw = localStorage.getItem(STORAGE_SIG_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveSignaturesList(list) {
    try {
      localStorage.setItem(STORAGE_SIG_KEY, JSON.stringify(list.slice(0, 12)));
    } catch (_) {}
  }

  function trimTransparentCanvas(srcCanvas) {
    const w = srcCanvas.width, h = srcCanvas.height;
    const ctx2d = srcCanvas.getContext('2d', { willReadFrequently: true });
    const data = ctx2d.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = 0, maxY = 0, found = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 15) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          found = true;
        }
      }
    }
    if (!found) return srcCanvas;
    const pad = 8;
    const x0 = Math.max(0, minX - pad), y0 = Math.max(0, minY - pad);
    const cw = Math.min(w - x0, (maxX - minX) + pad * 2 + 1);
    const ch = Math.min(h - y0, (maxY - minY) + pad * 2 + 1);
    const out = document.createElement('canvas');
    out.width = cw; out.height = ch;
    out.getContext('2d').drawImage(srcCanvas, x0, y0, cw, ch, 0, 0, cw, ch);
    return out;
  }

  function openSignatureModal(onCreate) {
    ensureStyles();
    const bg = document.createElement('div');
    bg.className = 'pe-modal-bg';
    bg.innerHTML = `
      <div class="pe-modal">
        <div class="pe-modal-hdr">
          <span>✍️ สร้างลายเซ็นใหม่</span>
          <button type="button" class="pe-btn" data-close="1">✕</button>
        </div>
        <div class="pe-modal-body">
          <div class="pe-tabs">
            <button type="button" class="pe-tab active" data-tab="draw">วาดลายเซ็น</button>
            <button type="button" class="pe-tab" data-tab="type">พิมพ์ชื่อ</button>
            <button type="button" class="pe-tab" data-tab="upload">อัปโหลดรูป</button>
          </div>
          <div data-panel="draw">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap;">
              <label class="pe-label">สีหมึก: <input type="color" class="pe-color" data-sig="color" value="#1e3a8a"></label>
              <label class="pe-label">ความหนา: <input type="range" min="1" max="8" value="3" data-sig="width"></label>
              <button type="button" class="pe-btn" data-sig="clear">ล้างกระดาน</button>
            </div>
            <canvas class="pe-sig-pad" width="500" height="180"></canvas>
          </div>
          <div data-panel="type" style="display:none;">
            <div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
              <input type="text" class="pe-input" style="flex:1;" placeholder="พิมพ์ชื่อ-นามสกุล หรือลายเซ็น..." data-type="text" value="ลายเซ็นของฉัน">
              <input type="color" class="pe-color" data-type="color" value="#1e3a8a">
            </div>
            <canvas class="pe-sig-pad" data-type="canvas" width="500" height="150"></canvas>
          </div>
          <div data-panel="upload" style="display:none;">
            <div style="display:flex;flex-direction:column;gap:8px;">
              <input type="file" accept="image/png,image/jpeg,image/webp" data-up="file" class="pe-input">
              <label class="pe-label">เกณฑ์ลบพื้นหลังขาว (Threshold): <input type="range" min="120" max="250" value="220" data-up="thresh"> <span data-up="tval">220</span></label>
              <canvas class="pe-sig-pad" data-up="canvas" width="500" height="160"></canvas>
            </div>
          </div>
        </div>
        <div class="pe-modal-ftr">
          <button type="button" class="pe-btn" data-close="1">ยกเลิก</button>
          <button type="button" class="pe-btn primary" data-save="1">บันทึกลายเซ็น</button>
        </div>
      </div>
    `;
    document.body.appendChild(bg);

    let mode = 'draw';
    const onModalKey = (e) => { if (e.key === 'Escape') close(); };
    const close = () => {
      document.removeEventListener('keydown', onModalKey);
      bg.remove();
    };
    document.addEventListener('keydown', onModalKey);
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    bg.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));

    // Tabs
    bg.querySelectorAll('.pe-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        mode = tab.dataset.tab;
        bg.querySelectorAll('.pe-tab').forEach(t => t.classList.toggle('active', t === tab));
        bg.querySelectorAll('[data-panel]').forEach(p => { p.style.display = p.dataset.panel === mode ? '' : 'none'; });
        if (mode === 'type') renderTyped();
      });
    });

    // Draw pad
    const drawCanvas = bg.querySelector('[data-panel="draw"] canvas');
    const dctx = drawCanvas.getContext('2d');
    const sigColor = bg.querySelector('[data-sig="color"]');
    const sigWidth = bg.querySelector('[data-sig="width"]');
    let drawing = false;
    let hasDraw = false;
    const getPos = (ev) => {
      const r = drawCanvas.getBoundingClientRect();
      return {
        x: (ev.clientX - r.left) * (drawCanvas.width / r.width),
        y: (ev.clientY - r.top) * (drawCanvas.height / r.height),
      };
    };
    drawCanvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      drawCanvas.setPointerCapture(e.pointerId);
      drawing = true;
      hasDraw = true;
      const p = getPos(e);
      dctx.beginPath();
      dctx.moveTo(p.x, p.y);
      dctx.strokeStyle = sigColor.value;
      dctx.lineWidth = Number(sigWidth.value) || 3;
      dctx.lineCap = 'round';
      dctx.lineJoin = 'round';
    });
    drawCanvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = getPos(e);
      dctx.lineTo(p.x, p.y);
      dctx.stroke();
    });
    drawCanvas.addEventListener('pointerup', () => { drawing = false; });
    drawCanvas.addEventListener('pointercancel', () => { drawing = false; });
    bg.querySelector('[data-sig="clear"]').addEventListener('click', () => {
      dctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
      hasDraw = false;
    });

    // Type tab
    const typeInput = bg.querySelector('[data-type="text"]');
    const typeColor = bg.querySelector('[data-type="color"]');
    const typeCanvas = bg.querySelector('[data-type="canvas"]');
    const renderTyped = () => {
      const tc = typeCanvas.getContext('2d');
      tc.clearRect(0, 0, typeCanvas.width, typeCanvas.height);
      const txt = typeInput.value.trim() || ' ';
      tc.save();
      tc.fillStyle = typeColor.value;
      tc.font = 'italic 600 46px "Sarabun", "Noto Sans Thai", "TH Sarabun New", Georgia, serif';
      tc.textAlign = 'center';
      tc.textBaseline = 'middle';
      tc.transform(1, 0, -0.18, 1, 0, 0);
      tc.fillText(txt, typeCanvas.width / 2 + 12, typeCanvas.height / 2);
      tc.restore();
    };
    typeInput.addEventListener('input', renderTyped);
    typeColor.addEventListener('input', renderTyped);

    // Upload tab
    const upFile = bg.querySelector('[data-up="file"]');
    const upThresh = bg.querySelector('[data-up="thresh"]');
    const upTval = bg.querySelector('[data-up="tval"]');
    const upCanvas = bg.querySelector('[data-up="canvas"]');
    let loadedImg = null;
    const renderUpload = () => {
      if (!loadedImg) return;
      const uc = upCanvas.getContext('2d', { willReadFrequently: true });
      uc.clearRect(0, 0, upCanvas.width, upCanvas.height);
      const scale = Math.min(upCanvas.width / loadedImg.width, upCanvas.height / loadedImg.height);
      const dw = loadedImg.width * scale;
      const dh = loadedImg.height * scale;
      const dx = (upCanvas.width - dw) / 2;
      const dy = (upCanvas.height - dh) / 2;
      uc.drawImage(loadedImg, dx, dy, dw, dh);
      const thresh = Number(upThresh.value) || 220;
      const imgData = uc.getImageData(0, 0, upCanvas.width, upCanvas.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (lum >= thresh) {
          d[i + 3] = 0;
        } else if (lum >= thresh - 25) {
          d[i + 3] = Math.round(d[i + 3] * ((thresh - lum) / 25));
        }
      }
      uc.putImageData(imgData, 0, 0);
    };
    upFile.addEventListener('change', () => {
      const f = upFile.files && upFile.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const im = new Image();
        im.onload = () => { loadedImg = im; renderUpload(); };
        im.src = reader.result;
      };
      reader.readAsDataURL(f);
    });
    upThresh.addEventListener('input', () => {
      upTval.textContent = upThresh.value;
      renderUpload();
    });

    // Save button
    bg.querySelector('[data-save]').addEventListener('click', () => {
      let srcCanvas = null;
      if (mode === 'draw') {
        if (!hasDraw) { alert('กรุณาวาดลายเซ็นก่อนบันทึกครับ'); return; }
        srcCanvas = drawCanvas;
      } else if (mode === 'type') {
        if (!typeInput.value.trim()) { alert('กรุณาพิมพ์ชื่อก่อนบันทึกครับ'); return; }
        renderTyped();
        srcCanvas = typeCanvas;
      } else {
        if (!loadedImg) { alert('กรุณาเลือกไฟล์รูปภาพลายเซ็นก่อนครับ'); return; }
        renderUpload();
        srcCanvas = upCanvas;
      }
      const trimmed = trimTransparentCanvas(srcCanvas);
      const dataUrl = trimmed.toDataURL('image/png');
      onCreate({ id: uid('sig'), dataUrl, createdAt: Date.now() });
      close();
    });
  }

  // ============================================================
  // Register All 18 Tools into window.PdfStudio
  // ============================================================
  function registerAll(PdfStudio) {
    if (!PdfStudio || PdfStudio.__editToolsRegistered) return;
    PdfStudio.__editToolsRegistered = true;

    // ----------------------------------------------------------
    // GROUP: 'edit' (8 tools)
    // ----------------------------------------------------------

    // 1. edit-text
    PdfStudio.registerTool({
      id: 'edit-text',
      group: 'edit',
      label: 'แก้ไขข้อความ',
      desc: 'คลิกแก้ไขข้อความเดิมบนหน้า PDF พร้อมเลือกสีพื้นทับข้อความ',
      icon: '📝',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'select',
          noteText: 'หมายเหตุ: การแก้ไขข้อความทำงานแบบวาดพื้นสีทับข้อความเดิม แล้ววางข้อความใหม่ทับด้านบน — คลิกที่กรอบเส้นประเพื่อแก้ไข หรือเลือกปุ่ม "เพิ่มข้อความ"',
          actions: [
            { id: 'select', label: '🖱️ เลือก/คลิกแก้ข้อความ' },
            { id: 'text', label: '➕ เพิ่มข้อความใหม่' },
          ],
          initialState: { color: '#111827', fillColor: '#ffffff', fontSize: 13 },
          async onPageRendered(pInfo, ed) {
            if (pInfo.textHitsLoaded) return;
            pInfo.textHitsLoaded = true;
            try {
              const pdfPage = await ed.pdfjsDoc.getPage(pInfo.pageNum);
              const tc = await pdfPage.getTextContent();
              const lines = extractTextLines(tc);
              for (const ln of lines) {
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
                  const created = ed.addObject(createTextReplaceFromLine(pInfo, ln, ed));
                  ed.focusTextObject(created.id);
                });
                pInfo.overlayEl.appendChild(hit);
              }
            } catch (e) {
              console.warn('textContent error:', e);
            }
          },
          onDrawComplete({ pdfRect, pInfo }, ed) {
            const created = ed.addObject({
              type: 'text',
              pageIndex: pInfo.pageIndex,
              x: pdfRect.x, y: pdfRect.y,
              w: Math.max(pdfRect.w, 120), h: Math.max(pdfRect.h, 28),
              text: 'พิมพ์ข้อความที่นี่',
              fontSize: Number(ed.toolState.fontSize) || 14,
              fontFamily: ed.toolState.fontFamily || 'sarabun',
              bold: !!ed.toolState.bold,
              italic: !!ed.toolState.italic,
              color: ed.toolState.color || '#111827',
              bgColor: ed.toolState.fillColor || '#ffffff',
            });
            ed.setAction('select');
            ed.focusTextObject(created.id, true);
          },
          renderProps(bar, sel, ed) {
            const fFam = sel ? (sel.fontFamily || 'sarabun') : (ed.toolState.fontFamily || 'sarabun');
            const fSize = sel ? (sel.fontSize || 13) : (ed.toolState.fontSize || 13);
            const isBold = sel ? !!sel.bold : !!ed.toolState.bold;
            const isItalic = sel ? !!sel.italic : !!ed.toolState.italic;
            const col = sel ? (sel.color || '#111827') : (ed.toolState.color || '#111827');
            const bg = sel ? (sel.bgColor || '#ffffff') : (ed.toolState.fillColor || '#ffffff');
            const fontOpts = Object.values(FONT_PROFILES).map(p =>
              `<option value="${p.id}" ${fFam === p.id ? 'selected' : ''}>${p.label}</option>`
            ).join('');
            bar.innerHTML = `
              <label class="pe-label">ฟอนต์: <select class="pe-select" data-p="ff">${fontOpts}</select></label>
              <label class="pe-label">ขนาด: <input type="number" step="0.5" class="pe-input pe-input-sm" min="6" max="96" value="${fSize}" data-p="size"></label>
              <button type="button" class="pe-btn ${isBold ? 'active' : ''}" data-p="bold" title="ตัวหนา"><b>B</b></button>
              <button type="button" class="pe-btn ${isItalic ? 'active' : ''}" data-p="italic" title="ตัวเอียง"><i>I</i></button>
              <label class="pe-label">สีข้อความ: <input type="color" class="pe-color" value="${col}" data-p="color"></label>
              <label class="pe-label">สีพื้นทับ: <input type="color" class="pe-color" value="${bg}" data-p="bg"></label>
            `;
            bar.querySelector('[data-p="ff"]').addEventListener('change', (e) => {
              ed.toolState.fontFamily = e.target.value;
              if (sel) ed.updateObject(sel.id, { fontFamily: e.target.value }, true);
            });
            bar.querySelector('[data-p="size"]').addEventListener('change', (e) => {
              const v = Math.max(6, Math.min(96, Number(e.target.value) || 13));
              ed.toolState.fontSize = v;
              if (sel) ed.updateObject(sel.id, { fontSize: v }, true);
            });
            bar.querySelector('[data-p="bold"]').addEventListener('click', () => {
              const next = !isBold;
              ed.toolState.bold = next;
              if (sel) ed.updateObject(sel.id, { bold: next }, true);
              else ed.renderPropsBar();
            });
            bar.querySelector('[data-p="italic"]').addEventListener('click', () => {
              const next = !isItalic;
              ed.toolState.italic = next;
              if (sel) ed.updateObject(sel.id, { italic: next }, true);
              else ed.renderPropsBar();
            });
            bar.querySelector('[data-p="color"]').addEventListener('input', (e) => {
              ed.toolState.color = e.target.value;
              if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
            });
            bar.querySelector('[data-p="bg"]').addEventListener('input', (e) => {
              ed.toolState.fillColor = e.target.value;
              if (sel) ed.updateObject(sel.id, { bgColor: e.target.value }, true);
            });
          },
        });
        await editor.init();
        return {
          async apply() {
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            await editor.drawStandardObjects(pdfDoc, editor.objects);
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'edited-text'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 2. edit-file
    PdfStudio.registerTool({
      id: 'edit-file',
      group: 'edit',
      label: 'แก้ไขไฟล์',
      desc: 'เพิ่มข้อความ รูปภาพ รูปทรง เส้น ลูกศร และกล่องทับขาวลงบนหน้า PDF',
      icon: '✏️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const imgPicker = document.createElement('input');
        imgPicker.type = 'file';
        imgPicker.accept = 'image/png,image/jpeg';
        imgPicker.style.display = 'none';

        const editor = new PageEditor(el, ctx, {
          defaultAction: 'text',
          actions: [
            { id: 'select', label: '🖱️ เลือก' },
            { id: 'text', label: '🔤 ข้อความ' },
            { id: 'image', label: '🖼️ แทรกรูป', onClick: () => imgPicker.click() },
            { id: 'rect', label: '▭ สี่เหลี่ยม' },
            { id: 'ellipse', label: '◯ วงกลม' },
            { id: 'line', label: '╱ เส้น' },
            { id: 'arrow', label: '↗ ลูกศร' },
            { id: 'whiteout', label: '⬜ ทับขาว' },
          ],
          initialState: { color: '#dc2626', fillColor: '#ffffff', useFill: false, fontSize: 16, strokeWidth: 2 },
          onDrawComplete({ action, pInfo, pdfRect, p1, p2 }, ed) {
            if (action === 'text') {
              const created = ed.addObject({
                type: 'text', pageIndex: pInfo.pageIndex,
                x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 130), h: Math.max(pdfRect.h, 30),
                text: 'ข้อความใหม่', fontSize: ed.toolState.fontSize, fontFamily: ed.toolState.fontFamily || 'sarabun',
                color: ed.toolState.color, bgColor: 'transparent',
              });
              ed.setAction('select');
              ed.focusTextObject(created.id, true);
            } else if (action === 'rect' || action === 'ellipse') {
              ed.addObject({
                type: action, pageIndex: pInfo.pageIndex,
                x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 30), h: Math.max(pdfRect.h, 24),
                color: ed.toolState.color, fillColor: ed.toolState.fillColor, useFill: ed.toolState.useFill,
                strokeWidth: ed.toolState.strokeWidth, opacity: 1,
              });
            } else if (action === 'line' || action === 'arrow') {
              ed.addObject({
                type: action, pageIndex: pInfo.pageIndex,
                x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 12), h: Math.max(pdfRect.h, 12),
                x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
                color: ed.toolState.color, strokeWidth: ed.toolState.strokeWidth,
              });
            } else if (action === 'whiteout') {
              ed.addObject({
                type: 'whiteout', pageIndex: pInfo.pageIndex,
                x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 30), h: Math.max(pdfRect.h, 18),
                bgColor: ed.toolState.fillColor || '#ffffff',
              });
            }
          },
          renderProps(bar, sel, ed) {
            const col = sel ? (sel.color || ed.toolState.color) : ed.toolState.color;
            const fill = sel ? (sel.fillColor || sel.bgColor || ed.toolState.fillColor) : ed.toolState.fillColor;
            const useFill = sel ? !!sel.useFill : !!ed.toolState.useFill;
            const sw = sel ? (sel.strokeWidth || 2) : ed.toolState.strokeWidth;
            const fs = sel ? (sel.fontSize || 16) : ed.toolState.fontSize;
            bar.innerHTML = `
              <label class="pe-label">สีหลัก/เส้น: <input type="color" class="pe-color" value="${col}" data-p="color"></label>
              <label class="pe-label">สีพื้น/ทับ: <input type="color" class="pe-color" value="${fill}" data-p="fill"></label>
              <label class="pe-label"><input type="checkbox" ${useFill ? 'checked' : ''} data-p="useFill"> เติมสีรูปทรง</label>
              <label class="pe-label">ความหนาเส้น: <input type="number" class="pe-input pe-input-sm" min="1" max="20" value="${sw}" data-p="sw"></label>
              <label class="pe-label">ขนาดตัวอักษร: <input type="number" class="pe-input pe-input-sm" min="6" max="96" value="${fs}" data-p="fs"></label>
            `;
            bar.querySelector('[data-p="color"]').addEventListener('input', (e) => {
              ed.toolState.color = e.target.value;
              if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
            });
            bar.querySelector('[data-p="fill"]').addEventListener('input', (e) => {
              ed.toolState.fillColor = e.target.value;
              if (sel) ed.updateObject(sel.id, sel.type === 'whiteout' ? { bgColor: e.target.value } : { fillColor: e.target.value }, true);
            });
            bar.querySelector('[data-p="useFill"]').addEventListener('change', (e) => {
              ed.toolState.useFill = e.target.checked;
              if (sel) ed.updateObject(sel.id, { useFill: e.target.checked }, true);
            });
            bar.querySelector('[data-p="sw"]').addEventListener('change', (e) => {
              const v = Number(e.target.value) || 2;
              ed.toolState.strokeWidth = v;
              if (sel) ed.updateObject(sel.id, { strokeWidth: v }, true);
            });
            bar.querySelector('[data-p="fs"]').addEventListener('change', (e) => {
              const v = Number(e.target.value) || 16;
              ed.toolState.fontSize = v;
              if (sel) ed.updateObject(sel.id, { fontSize: v }, true);
            });
          },
        });
        await editor.init();
        editor.root.appendChild(imgPicker);

        imgPicker.addEventListener('change', () => {
          const f = imgPicker.files && imgPicker.files[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            const im = new Image();
            im.onload = () => {
              const imgId = editor.storeImage(reader.result, f.type);
              const aspect = im.width / (im.height || 1);
              const w = 160;
              const h = Math.max(30, Math.round(w / aspect));
              editor.addObject({
                type: 'image',
                pageIndex: editor.currentPageIdx,
                x: 80, y: 200, w, h, imgId,
              });
              editor.setAction('select');
              notify(ctx, 'แทรกรูปภาพลงในหน้า ' + (editor.currentPageIdx + 1) + ' แล้ว ลากปรับตำแหน่งได้ครับ', 'success');
            };
            im.src = reader.result;
          };
          reader.readAsDataURL(f);
          imgPicker.value = '';
        });

        return {
          async apply() {
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            await editor.drawStandardObjects(pdfDoc, editor.objects);
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'edited'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 3. annotate
    PdfStudio.registerTool({
      id: 'annotate',
      group: 'edit',
      label: 'ใส่คำอธิบายประกอบ',
      desc: 'ไฮไลต์ ขีดเส้นใต้ ขีดฆ่า โน้ตย่อ (PDF Comment) และวาดมือเปล่า',
      icon: '🖍️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'highlight',
          clickActions: ['note'],
          actions: [
            { id: 'select', label: '🖱️ เลือก' },
            { id: 'highlight', label: '🖍️ ไฮไลต์' },
            { id: 'underline', label: 'U̲ ขีดเส้นใต้' },
            { id: 'strikeout', label: 'S̶ ขีดฆ่า' },
            { id: 'note', label: '💬 โน้ตย่อ' },
            { id: 'freehand', label: '✒️ วาดมือเปล่า' },
          ],
          initialState: { color: '#fde047', strokeWidth: 2.5, opacity: 0.45 },
          onOverlayClick(pInfo, pt, ed) {
            const txt = window.prompt('ข้อความโน้ตย่อ (Comment):', 'บันทึกเพิ่มเติม...');
            if (txt === null) return;
            ed.addObject({
              type: 'note', pageIndex: pInfo.pageIndex,
              x: pt.x - 12, y: pt.y - 12, w: 24, h: 24,
              text: txt || 'โน้ตย่อ',
            });
            ed.setAction('select');
          },
          onDrawComplete({ action, pInfo, pdfRect }, ed) {
            if (action === 'highlight') {
              ed.addObject({
                type: 'highlight', pageIndex: pInfo.pageIndex,
                x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 30), h: Math.max(pdfRect.h, 12),
                color: ed.toolState.color || '#fde047', opacity: Number(ed.toolState.opacity) || 0.38,
              });
            } else if (action === 'underline' || action === 'strikeout') {
              ed.addObject({
                type: action, pageIndex: pInfo.pageIndex,
                x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 30), h: Math.max(pdfRect.h, 12),
                color: ed.toolState.color === '#fde047' ? '#dc2626' : ed.toolState.color,
                strokeWidth: Number(ed.toolState.strokeWidth) || 2,
              });
            }
          },
          renderProps(bar, sel, ed) {
            const col = sel ? (sel.color || ed.toolState.color) : ed.toolState.color;
            const sw = sel ? (sel.strokeWidth || 2.5) : ed.toolState.strokeWidth;
            const op = sel ? (sel.opacity != null ? sel.opacity : 0.45) : ed.toolState.opacity;
            let html = `
              <label class="pe-label">สี: <input type="color" class="pe-color" value="${col}" data-p="color"></label>
              <label class="pe-label">ความหนา: <input type="number" class="pe-input pe-input-sm" min="1" max="16" step="0.5" value="${sw}" data-p="sw"></label>
              <label class="pe-label">ความทึบ: <input type="range" min="0.15" max="1" step="0.05" value="${op}" data-p="op"></label>
            `;
            if (sel && sel.type === 'note') {
              html += `<label class="pe-label" style="flex:1;">ข้อความโน้ต: <input type="text" class="pe-input" style="flex:1;min-width:180px;" value="${ed._esc(sel.text || '')}" data-p="noteText"></label>`;
            }
            bar.innerHTML = html;
            bar.querySelector('[data-p="color"]').addEventListener('input', (e) => {
              ed.toolState.color = e.target.value;
              if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
            });
            bar.querySelector('[data-p="sw"]').addEventListener('change', (e) => {
              const v = Number(e.target.value) || 2;
              ed.toolState.strokeWidth = v;
              if (sel) ed.updateObject(sel.id, { strokeWidth: v }, true);
            });
            bar.querySelector('[data-p="op"]').addEventListener('input', (e) => {
              const v = Number(e.target.value) || 0.45;
              ed.toolState.opacity = v;
              if (sel) ed.updateObject(sel.id, { opacity: v }, true);
            });
            const nt = bar.querySelector('[data-p="noteText"]');
            if (nt) {
              nt.addEventListener('input', (e) => { sel.text = e.target.value; });
              nt.addEventListener('blur', () => ed.pushHistory());
            }
          },
        });
        await editor.init();
        return {
          async apply() {
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            await editor.drawStandardObjects(pdfDoc, editor.objects);
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'annotated'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 4. crop
    PdfStudio.registerTool({
      id: 'crop',
      group: 'edit',
      label: 'ครอบตัด',
      desc: 'ลากกำหนดกรอบตัดขอบหน้ากระดาษ เลือกใช้เฉพาะหน้าหรือทุกหน้าได้',
      icon: '✂️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const state = { applyAll: false, setMediaBox: true };
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'crop',
          noteText: 'ลากกรอบบนหน้าที่ต้องการครอบตัด พื้นที่นอกกรอบสีเข้มจะถูกตัดออกเมื่อบันทึก',
          actions: [
            { id: 'crop', label: '✂️ ลากกรอบครอบตัด' },
            { id: 'select', label: '🖱️ ปรับขนาดกรอบ' },
          ],
          onDrawComplete({ pInfo, pdfRect }, ed) {
            // Keep only one crop box per page
            ed.objects = ed.objects.filter(o => o.pageIndex !== pInfo.pageIndex);
            ed.addObject({
              type: 'crop', pageIndex: pInfo.pageIndex,
              x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 30), h: Math.max(pdfRect.h, 30),
            });
            ed.setAction('select');
          },
          renderPageDecor(pInfo, pageObjs, ed) {
            const crop = pageObjs.find(o => o.type === 'crop');
            if (!crop) return;
            const pct = ed.pdfRectToCssPct(pInfo, crop);
            const shade = document.createElement('div');
            shade.className = 'pe-crop-shade';
            const r = Math.min(100, pct.left + pct.width);
            const b = Math.min(100, pct.top + pct.height);
            shade.style.background = 'rgba(15,23,42,0.45)';
            shade.style.clipPath = `polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% ${pct.top}%, ${pct.left}% ${pct.top}%, ${pct.left}% ${b}%, ${r}% ${b}%, ${r}% ${pct.top}%, 0% ${pct.top}%)`;
            pInfo.overlayEl.appendChild(shade);
          },
          renderProps(bar, sel, ed) {
            bar.innerHTML = `
              <label class="pe-label"><input type="checkbox" ${state.applyAll ? 'checked' : ''} data-p="all"> ใช้กรอบหน้าปัจจุบันกับทุกหน้า</label>
              <label class="pe-label"><input type="checkbox" ${state.setMediaBox ? 'checked' : ''} data-p="mb"> ปรับ MediaBox ด้วย (ตัดขนาดหน้าจริง)</label>
              <button type="button" class="pe-btn" data-p="reset">รีเซ็ตกรอบทั้งหมด</button>
              <span style="color:#64748b;font-size:12px;">${sel ? `กรอบ: ${Math.round(sel.w)} × ${Math.round(sel.h)} pt` : 'ยังไม่ได้ลากกรอบ'}</span>
            `;
            bar.querySelector('[data-p="all"]').addEventListener('change', (e) => { state.applyAll = e.target.checked; });
            bar.querySelector('[data-p="mb"]').addEventListener('change', (e) => { state.setMediaBox = e.target.checked; });
            bar.querySelector('[data-p="reset"]').addEventListener('click', () => {
              ed.objects = [];
              ed.selectedId = null;
              ed.pushHistory();
              ed.renderAllObjects();
              ed.renderPropsBar();
            });
          },
        });
        await editor.init();
        return {
          async apply() {
            if (!editor.objects.length) {
              throw new Error('กรุณาลากกรอบครอบตัดอย่างน้อย 1 หน้าก่อนบันทึกครับ');
            }
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            const pages = pdfDoc.getPages();
            const master = editor.getSelected() || editor.objects.find(o => o.pageIndex === editor.currentPageIdx) || editor.objects[0];
            for (let i = 0; i < pages.length; i++) {
              const crop = state.applyAll ? master : editor.objects.find(o => o.pageIndex === i);
              if (!crop) continue;
              pages[i].setCropBox(crop.x, crop.y, crop.w, crop.h);
              if (state.setMediaBox) {
                pages[i].setMediaBox(crop.x, crop.y, crop.w, crop.h);
              }
            }
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'cropped'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 5. create-form
    PdfStudio.registerTool({
      id: 'create-form',
      group: 'edit',
      label: 'สร้าง PDF แบบกรอกข้อมูลได้',
      desc: 'วางช่องข้อความ ช่องทำเครื่องหมาย Radio Dropdown และช่องลายเซ็น',
      icon: '📋',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        let fieldSeq = 1;
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'form-textfield',
          actions: [
            { id: 'select', label: '🖱️ เลือก' },
            { id: 'form-textfield', label: '🔤 ช่องข้อความ' },
            { id: 'form-multiline', label: '📝 หลายบรรทัด' },
            { id: 'form-checkbox', label: '☑️ เช็กบ็อกซ์' },
            { id: 'form-radio', label: '🔘 Radio' },
            { id: 'form-dropdown', label: '🔽 Dropdown' },
            { id: 'form-signature', label: '✍️ ช่องลายเซ็น' },
          ],
          onDrawComplete({ action, pInfo, pdfRect }, ed) {
            const isSmall = action === 'form-checkbox' || action === 'form-radio';
            const n = fieldSeq++;
            ed.addObject({
              type: action,
              pageIndex: pInfo.pageIndex,
              x: pdfRect.x,
              y: pdfRect.y,
              w: isSmall ? Math.max(16, Math.min(pdfRect.w, 28)) : Math.max(pdfRect.w, 120),
              h: isSmall ? Math.max(16, Math.min(pdfRect.h, 28)) : (action === 'form-multiline' ? Math.max(pdfRect.h, 60) : Math.max(pdfRect.h, 24)),
              fieldName: action === 'form-radio' ? 'radio_group_1' : (action.replace('form-', '') + '_' + n),
              optionValue: action === 'form-radio' ? ('ตัวเลือก_' + n) : '',
              choicesText: action === 'form-dropdown' ? 'ตัวเลือก 1, ตัวเลือก 2, ตัวเลือก 3' : '',
            });
            ed.setAction('select');
          },
          renderProps(bar, sel, ed) {
            if (!sel) {
              bar.innerHTML = '<span class="pe-label">เลือกเครื่องมือด้านบนแล้วลากวางฟิลด์ลงบนหน้ากระดาษ หรือคลิกที่ฟิลด์เพื่อตั้งชื่อ</span>';
              return;
            }
            let html = `<label class="pe-label">ชื่อฟิลด์ (${sel.type === 'form-radio' ? 'ชื่อกลุ่ม Radio' : 'Field Name'}): <input type="text" class="pe-input" value="${ed._esc(sel.fieldName || '')}" data-p="name"></label>`;
            if (sel.type === 'form-radio') {
              html += `<label class="pe-label">ค่าตัวเลือก: <input type="text" class="pe-input" value="${ed._esc(sel.optionValue || '')}" data-p="optVal"></label>`;
            }
            if (sel.type === 'form-dropdown') {
              html += `<label class="pe-label" style="flex:1;">รายการตัวเลือก (คั่นด้วย ,): <input type="text" class="pe-input" style="flex:1;min-width:200px;" value="${ed._esc(sel.choicesText || '')}" data-p="choices"></label>`;
            }
            bar.innerHTML = html;
            bar.querySelector('[data-p="name"]').addEventListener('input', (e) => {
              sel.fieldName = e.target.value;
              ed.renderPageObjects(sel.pageIndex);
            });
            const ov = bar.querySelector('[data-p="optVal"]');
            if (ov) ov.addEventListener('input', (e) => { sel.optionValue = e.target.value; });
            const ch = bar.querySelector('[data-p="choices"]');
            if (ch) ch.addEventListener('input', (e) => { sel.choicesText = e.target.value; });
          },
        });
        await editor.init();
        return {
          async apply() {
            const PDFLib = ctx.PDFLib || window.PDFLib;
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            const thaiFont = await getThaiFont(ctx, pdfDoc);
            const form = pdfDoc.getForm();
            const pages = pdfDoc.getPages();
            const usedNames = new Set(form.getFields().map(f => f.getName()));
            const radioGroups = {};
            const uniqueName = (base) => {
              let name = (base || 'field').trim() || 'field';
              let i = 1;
              while (usedNames.has(name)) { name = base + '_' + (i++); }
              usedNames.add(name);
              return name;
            };

            for (const obj of editor.objects) {
              const page = pages[obj.pageIndex];
              if (!page) continue;
              const box = { x: obj.x, y: obj.y, width: obj.w, height: obj.h, borderWidth: 1, borderColor: PDFLib.rgb(0.25, 0.45, 0.85) };
              if (obj.type === 'form-textfield' || obj.type === 'form-multiline') {
                const tf = form.createTextField(uniqueName(obj.fieldName || 'text'));
                if (obj.type === 'form-multiline') tf.enableMultiline();
                tf.addToPage(page, Object.assign({}, box, { font: thaiFont }));
              } else if (obj.type === 'form-checkbox') {
                const cb = form.createCheckBox(uniqueName(obj.fieldName || 'check'));
                cb.addToPage(page, box);
              } else if (obj.type === 'form-radio') {
                const gName = (obj.fieldName || 'radio_group').trim();
                let rg = radioGroups[gName];
                if (!rg) {
                  rg = form.createRadioGroup(uniqueName(gName));
                  radioGroups[gName] = rg;
                }
                rg.addOptionToPage(obj.optionValue || uid('opt'), page, box);
              } else if (obj.type === 'form-dropdown') {
                const dd = form.createDropdown(uniqueName(obj.fieldName || 'dropdown'));
                const opts = String(obj.choicesText || 'ตัวเลือก 1, ตัวเลือก 2').split(',').map(s => s.trim()).filter(Boolean);
                dd.addOptions(opts.length ? opts : ['ตัวเลือก 1']);
                dd.addToPage(page, Object.assign({}, box, { font: thaiFont }));
              } else if (obj.type === 'form-signature') {
                page.drawRectangle({
                  x: obj.x, y: obj.y, width: obj.w, height: obj.h,
                  borderColor: PDFLib.rgb(0.4, 0.4, 0.5), borderWidth: 1, color: PDFLib.rgb(0.98, 0.99, 1),
                });
                page.drawText('ลงชื่อ / ลายเซ็น', {
                  x: obj.x + 4, y: obj.y + obj.h - 11, size: 8, font: thaiFont, color: PDFLib.rgb(0.4, 0.45, 0.55),
                });
                const sf = form.createTextField(uniqueName(obj.fieldName || 'signature'));
                sf.addToPage(page, { x: obj.x + 2, y: obj.y + 2, width: Math.max(20, obj.w - 4), height: Math.max(14, obj.h - 14), font: thaiFont, borderWidth: 0 });
              }
            }
            try { form.updateFieldAppearances(thaiFont); } catch (_) {}
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'fillable-form'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 6. stamp
    PdfStudio.registerTool({
      id: 'stamp',
      group: 'edit',
      label: 'เพิ่มตราประทับ',
      desc: 'ตราประทับสำเร็จรูป (อนุมัติ ชำระแล้ว ด่วน ลับ ฯลฯ) ข้อความ หรือรูปกำหนดเอง',
      icon: '🔖',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const stampImgPicker = document.createElement('input');
        stampImgPicker.type = 'file';
        stampImgPicker.accept = 'image/png,image/jpeg';
        stampImgPicker.style.display = 'none';

        const cfg = {
          text: STAMP_PRESETS[0].label,
          color: STAMP_PRESETS[0].color,
          includeDate: true,
          angle: 12,
          opacity: 0.85,
          customImgId: null,
        };

        const editor = new PageEditor(el, ctx, {
          defaultAction: 'place-stamp',
          clickActions: ['place-stamp'],
          noteText: 'เลือกตราประทับที่ต้องการแล้วคลิกลงบนหน้า PDF เพื่อประทับตรา (ลากย้ายและย่อขยายได้)',
          actions: [
            { id: 'place-stamp', label: '🔖 คลิกวางตราประทับ' },
            { id: 'select', label: '🖱️ เลือก/ย้าย' },
          ],
          onOverlayClick(pInfo, pt, ed) {
            ed.addObject({
              type: 'stamp',
              pageIndex: pInfo.pageIndex,
              x: pt.x - 75, y: pt.y - 28, w: 150, h: 56,
              text: cfg.text,
              color: cfg.color,
              includeDate: cfg.includeDate,
              dateText: todayThaiDate(),
              angle: cfg.angle,
              opacity: cfg.opacity,
              imgId: cfg.customImgId,
            });
            ed.setAction('select');
          },
          renderProps(bar, sel, ed) {
            const presetBtns = STAMP_PRESETS.map(p =>
              `<button type="button" class="pe-btn" data-preset="${p.id}" style="border-color:${p.color};color:${p.color};font-weight:700;">${p.label}</button>`
            ).join('');
            bar.innerHTML = `
              <div style="display:flex;flex-wrap:wrap;gap:5px;width:100%;margin-bottom:4px;">${presetBtns}
                <button type="button" class="pe-btn" data-p="img">🖼️ รูปตราประทับ</button>
              </div>
              <label class="pe-label">ข้อความตรา: <input type="text" class="pe-input" style="width:140px;" value="${ed._esc(sel ? (sel.text || '') : cfg.text)}" data-p="text"></label>
              <label class="pe-label">สี: <input type="color" class="pe-color" value="${sel ? (sel.color || cfg.color) : cfg.color}" data-p="color"></label>
              <label class="pe-label"><input type="checkbox" ${(sel ? sel.includeDate : cfg.includeDate) ? 'checked' : ''} data-p="date"> ใส่วันที่</label>
              <label class="pe-label">เอียง: <input type="range" min="-45" max="45" value="${sel ? (sel.angle || 0) : cfg.angle}" data-p="angle"></label>
              <label class="pe-label">ทึบ: <input type="range" min="0.2" max="1" step="0.05" value="${sel ? (sel.opacity || 0.85) : cfg.opacity}" data-p="op"></label>
            `;
            bar.querySelectorAll('[data-preset]').forEach(btn => {
              btn.addEventListener('click', () => {
                const p = STAMP_PRESETS.find(x => x.id === btn.dataset.preset);
                if (!p) return;
                cfg.text = p.label; cfg.color = p.color; cfg.customImgId = null;
                if (sel && sel.type === 'stamp') {
                  ed.updateObject(sel.id, { text: p.label, color: p.color, imgId: null }, true);
                } else {
                  ed.setAction('place-stamp');
                  ed.renderPropsBar();
                }
              });
            });
            bar.querySelector('[data-p="img"]').addEventListener('click', () => stampImgPicker.click());
            bar.querySelector('[data-p="text"]').addEventListener('input', (e) => {
              cfg.text = e.target.value; cfg.customImgId = null;
              if (sel) ed.updateObject(sel.id, { text: e.target.value, imgId: null }, false);
            });
            bar.querySelector('[data-p="color"]').addEventListener('input', (e) => {
              cfg.color = e.target.value;
              if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
            });
            bar.querySelector('[data-p="date"]').addEventListener('change', (e) => {
              cfg.includeDate = e.target.checked;
              if (sel) ed.updateObject(sel.id, { includeDate: e.target.checked, dateText: todayThaiDate() }, true);
            });
            bar.querySelector('[data-p="angle"]').addEventListener('input', (e) => {
              cfg.angle = Number(e.target.value) || 0;
              if (sel) ed.updateObject(sel.id, { angle: cfg.angle }, true);
            });
            bar.querySelector('[data-p="op"]').addEventListener('input', (e) => {
              cfg.opacity = Number(e.target.value) || 0.85;
              if (sel) ed.updateObject(sel.id, { opacity: cfg.opacity }, true);
            });
          },
        });
        await editor.init();
        editor.root.appendChild(stampImgPicker);

        stampImgPicker.addEventListener('change', () => {
          const f = stampImgPicker.files && stampImgPicker.files[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => {
            cfg.customImgId = editor.storeImage(r.result, f.type);
            editor.setAction('place-stamp');
            notify(ctx, 'เลือกรูปตราประทับแล้ว คลิกลงบนหน้าเพื่อวางได้เลยครับ', 'success');
          };
          r.readAsDataURL(f);
          stampImgPicker.value = '';
        });

        return {
          async apply() {
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            await editor.drawStandardObjects(pdfDoc, editor.objects);
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'stamped'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 7. hyperlink
    PdfStudio.registerTool({
      id: 'hyperlink',
      group: 'edit',
      label: 'เพิ่มไฮเปอร์ลิงก์',
      desc: 'ลากกรอบแทรกลิงก์ URL ภายนอกหรือข้ามไปยังหน้าอื่นในเอกสาร',
      icon: '🔗',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const cfg = { linkMode: 'uri', url: 'https://', targetPage: 1, showUnderline: true };
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'hyperlink',
          noteText: 'ลากกรอบครอบข้อความหรือบริเวณที่ต้องการให้คลิกเปิดลิงก์ได้ แล้วกำหนด URL หรือเลขหน้าปลายทาง',
          actions: [
            { id: 'hyperlink', label: '🔗 ลากกรอบลิงก์' },
            { id: 'select', label: '🖱️ เลือก/แก้ไข' },
          ],
          onDrawComplete({ pInfo, pdfRect }, ed) {
            ed.addObject({
              type: 'hyperlink',
              pageIndex: pInfo.pageIndex,
              x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 40), h: Math.max(pdfRect.h, 16),
              linkMode: cfg.linkMode,
              url: cfg.url,
              targetPage: cfg.targetPage,
              showUnderline: cfg.showUnderline,
            });
            ed.setAction('select');
          },
          renderProps(bar, sel, ed) {
            const mode = sel ? (sel.linkMode || 'uri') : cfg.linkMode;
            const url = sel ? (sel.url || 'https://') : cfg.url;
            const tp = sel ? (sel.targetPage || 1) : cfg.targetPage;
            const ul = sel ? !!sel.showUnderline : cfg.showUnderline;
            bar.innerHTML = `
              <label class="pe-label">ชนิดลิงก์:
                <select class="pe-select" data-p="mode">
                  <option value="uri" ${mode === 'uri' ? 'selected' : ''}>เปิดเว็บ (URL)</option>
                  <option value="page" ${mode === 'page' ? 'selected' : ''}>ไปหน้าที่ N</option>
                </select>
              </label>
              ${mode === 'uri'
                ? `<label class="pe-label" style="flex:1;">URL: <input type="text" class="pe-input" style="flex:1;min-width:200px;" value="${ed._esc(url)}" data-p="url" placeholder="https://example.com"></label>`
                : `<label class="pe-label">หน้าปลายทาง (1-${ed.numPages || 1}): <input type="number" class="pe-input pe-input-sm" min="1" max="${ed.numPages || 999}" value="${tp}" data-p="page"></label>`
              }
              <label class="pe-label"><input type="checkbox" ${ul ? 'checked' : ''} data-p="ul"> ขีดเส้นใต้ลิงก์</label>
            `;
            bar.querySelector('[data-p="mode"]').addEventListener('change', (e) => {
              cfg.linkMode = e.target.value;
              if (sel) ed.updateObject(sel.id, { linkMode: e.target.value }, true);
              else ed.renderPropsBar();
            });
            const uEl = bar.querySelector('[data-p="url"]');
            if (uEl) uEl.addEventListener('input', (e) => {
              cfg.url = e.target.value;
              if (sel) { sel.url = e.target.value; ed.renderPageObjects(sel.pageIndex); }
            });
            const pEl = bar.querySelector('[data-p="page"]');
            if (pEl) pEl.addEventListener('change', (e) => {
              cfg.targetPage = Math.max(1, Number(e.target.value) || 1);
              if (sel) ed.updateObject(sel.id, { targetPage: cfg.targetPage }, true);
            });
            bar.querySelector('[data-p="ul"]').addEventListener('change', (e) => {
              cfg.showUnderline = e.target.checked;
              if (sel) ed.updateObject(sel.id, { showUnderline: e.target.checked }, true);
            });
          },
        });
        await editor.init();
        return {
          async apply() {
            const PDFLib = ctx.PDFLib || window.PDFLib;
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            const pages = pdfDoc.getPages();
            for (const obj of editor.objects) {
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
              appendPageAnnotation(pdfDoc, PDFLib, page, annotDict);
              if (obj.showUnderline) {
                page.drawLine({
                  start: { x: obj.x, y: obj.y + 1 },
                  end: { x: obj.x + obj.w, y: obj.y + 1 },
                  thickness: 1,
                  color: PDFLib.rgb(0.11, 0.35, 0.85),
                });
              }
            }
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'links'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 8. edit-image-text
    PdfStudio.registerTool({
      id: 'edit-image-text',
      group: 'edit',
      label: 'แก้ไขข้อความในรูปภาพ',
      desc: 'ลากครอบข้อความในไฟล์สแกน/รูปภาพ เพื่อ OCR อ่านข้อความ แก้ไข และวางทับเนียนๆ',
      icon: '🖼️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'ocr-box',
          noteText: 'ลากกรอบครอบข้อความในรูปภาพ ระบบจะอ่านข้อความด้วย OCR (ไทย+อังกฤษ) และดูดสีพื้นขอบอัตโนมัติให้ท่านแก้ไขได้ทันที',
          actions: [
            { id: 'ocr-box', label: '🔍 ลากครอบข้อความเพื่อ OCR' },
            { id: 'select', label: '🖱️ เลือก/แก้ไข' },
          ],
          initialState: { color: '#111827', fontSize: 13 },
          async onDrawComplete({ pInfo, pdfRect, vpRect }, ed) {
            if (!pInfo.canvas) return;
            const c = pInfo.canvas;
            const scaleX = c.width / pInfo.viewport.width;
            const scaleY = c.height / pInfo.viewport.height;
            const sx = Math.max(0, Math.floor(vpRect.x * scaleX));
            const sy = Math.max(0, Math.floor(vpRect.y * scaleY));
            const sw = Math.max(10, Math.min(c.width - sx, Math.ceil(vpRect.w * scaleX)));
            const sh = Math.max(10, Math.min(c.height - sy, Math.ceil(vpRect.h * scaleY)));

            const bgColor = sampleEdgeColor(c, sx, sy, sw, sh);
            const cropCanvas = document.createElement('canvas');
            // Upscale crop 2x for cleaner OCR recognition
            cropCanvas.width = sw * 2;
            cropCanvas.height = sh * 2;
            const c2 = cropCanvas.getContext('2d');
            c2.imageSmoothingEnabled = true;
            c2.drawImage(c, sx, sy, sw, sh, 0, 0, sw * 2, sh * 2);

            notify(ctx, 'กำลังอ่านข้อความในบริเวณที่เลือกด้วย OCR...', 'info');
            let detected = '';
            try {
              detected = await runOcrSafe(ctx, cropCanvas, 'tha+eng');
            } catch (err) {
              notify(ctx, 'OCR อ่านไม่สำเร็จ สามารถพิมพ์ข้อความเองได้ครับ: ' + err.message, 'warn');
            }

            ed.addObject({
              type: 'text-replace',
              pageIndex: pInfo.pageIndex,
              x: pdfRect.x, y: pdfRect.y,
              w: Math.max(pdfRect.w, 40), h: Math.max(pdfRect.h, 18),
              origRect: { x: pdfRect.x, y: pdfRect.y, w: pdfRect.w, h: pdfRect.h },
              text: detected || 'พิมพ์ข้อความที่ต้องการแก้',
              fontSize: Math.max(9, Math.min(28, Math.round(pdfRect.h * 0.58))),
              color: ed.toolState.color || '#111827',
              bgColor,
            });
            ed.setAction('select');
            if (detected) notify(ctx, 'อ่านข้อความเรียบร้อย แก้ไขในกรอบได้เลยครับ', 'success');
          },
          renderProps(bar, sel, ed) {
            const fs = sel ? (sel.fontSize || 13) : 13;
            const col = sel ? (sel.color || '#111827') : '#111827';
            const bg = sel ? (sel.bgColor || '#ffffff') : '#ffffff';
            bar.innerHTML = `
              <label class="pe-label">ขนาดฟอนต์: <input type="number" class="pe-input pe-input-sm" min="6" max="96" value="${fs}" data-p="fs"></label>
              <label class="pe-label">สีข้อความ: <input type="color" class="pe-color" value="${col}" data-p="col"></label>
              <label class="pe-label">สีพื้นหลังที่ดูดได้: <input type="color" class="pe-color" value="${bg}" data-p="bg"></label>
            `;
            bar.querySelector('[data-p="fs"]').addEventListener('change', (e) => {
              if (sel) ed.updateObject(sel.id, { fontSize: Number(e.target.value) || 13 }, true);
            });
            bar.querySelector('[data-p="col"]').addEventListener('input', (e) => {
              ed.toolState.color = e.target.value;
              if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
            });
            bar.querySelector('[data-p="bg"]').addEventListener('input', (e) => {
              if (sel) ed.updateObject(sel.id, { bgColor: e.target.value }, true);
            });
          },
        });
        await editor.init();
        return {
          async apply() {
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            await editor.drawStandardObjects(pdfDoc, editor.objects);
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'ocr-edited'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // ----------------------------------------------------------
    // GROUP: 'security' (8 tools)
    // ----------------------------------------------------------

    // 9. sign
    PdfStudio.registerTool({
      id: 'sign',
      group: 'security',
      label: 'ลงนาม',
      desc: 'วาด พิมพ์ หรืออัปโหลดลายเซ็น (ลบพื้นขาวอัตโนมัติ) พร้อมใส่วันที่กำกับ',
      icon: '✍️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        let savedSigs = loadSavedSignatures();
        let activeSig = savedSigs[0] || null;
        let showDate = true;

        const editor = new PageEditor(el, ctx, {
          defaultAction: activeSig ? 'place-sig' : 'select',
          clickActions: ['place-sig'],
          noteText: 'สร้างหรือเลือกลายเซ็นด้านบน แล้วคลิกบนตำแหน่งในหน้า PDF เพื่อวางลายเซ็น (เก็บลายเซ็นไว้ในเครื่องของท่านอัตโนมัติ)',
          actions: [
            { id: 'place-sig', label: '✍️ คลิกวางลายเซ็น' },
            { id: 'select', label: '🖱️ เลือก/ย่อขยาย' },
          ],
          renderToolbarExtra(grp, ed) {
            const btnNew = ed._mkBtn('➕ สร้างลายเซ็นใหม่', () => {
              openSignatureModal((sig) => {
                savedSigs.unshift(sig);
                saveSignaturesList(savedSigs);
                activeSig = sig;
                ed.setAction('place-sig');
                ed.renderPropsBar();
                notify(ctx, 'บันทึกลายเซ็นแล้ว คลิกลงบนหน้า PDF เพื่อวางได้เลยครับ', 'success');
              });
            });
            btnNew.classList.add('primary');
            grp.appendChild(btnNew);
          },
          onOverlayClick(pInfo, pt, ed) {
            if (!activeSig) {
              openSignatureModal((sig) => {
                savedSigs.unshift(sig);
                saveSignaturesList(savedSigs);
                activeSig = sig;
                ed.renderPropsBar();
              });
              return;
            }
            const imgId = ed.storeImage(activeSig.dataUrl, 'image/png');
            ed.addObject({
              type: 'signature',
              pageIndex: pInfo.pageIndex,
              x: pt.x - 70, y: pt.y - 30, w: 140, h: 60,
              imgId,
              showDate,
              dateText: todayThaiDate(),
            });
            ed.setAction('select');
          },
          renderProps(bar, sel, ed) {
            bar.style.flexDirection = 'column';
            bar.style.alignItems = 'stretch';
            const row1 = document.createElement('div');
            row1.style.cssText = 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;';
            row1.innerHTML = `
              <label class="pe-label"><input type="checkbox" ${(sel ? sel.showDate : showDate) ? 'checked' : ''} data-p="date"> แสดงวันที่กำกับใต้ลายเซ็น (${todayThaiDate()})</label>
              <span style="font-size:12px;color:#64748b;">ลายเซ็นที่บันทึกไว้ (${savedSigs.length}):</span>
            `;
            row1.querySelector('[data-p="date"]').addEventListener('change', (e) => {
              showDate = e.target.checked;
              if (sel && sel.type === 'signature') {
                ed.updateObject(sel.id, { showDate, dateText: todayThaiDate() }, true);
              }
            });
            bar.appendChild(row1);

            if (savedSigs.length) {
              const grid = document.createElement('div');
              grid.className = 'pe-sig-grid';
              for (const sig of savedSigs) {
                const card = document.createElement('div');
                card.className = 'pe-sig-card' + (activeSig && activeSig.id === sig.id ? ' active' : '');
                card.innerHTML = `<img src="${sig.dataUrl}" alt="ลายเซ็น"><button type="button" class="del" title="ลบลายเซ็นนี้">×</button>`;
                card.addEventListener('click', (e) => {
                  if (e.target.closest('.del')) {
                    savedSigs = savedSigs.filter(s => s.id !== sig.id);
                    saveSignaturesList(savedSigs);
                    if (activeSig && activeSig.id === sig.id) activeSig = savedSigs[0] || null;
                    ed.renderPropsBar();
                    return;
                  }
                  activeSig = sig;
                  ed.setAction('place-sig');
                  ed.renderPropsBar();
                });
                grid.appendChild(card);
              }
              bar.appendChild(grid);
            }
          },
        });
        await editor.init();
        return {
          async apply() {
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            await editor.drawStandardObjects(pdfDoc, editor.objects);
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'signed'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 10. request-sign
    PdfStudio.registerTool({
      id: 'request-sign',
      group: 'security',
      label: 'ขอลายเซ็น',
      desc: 'วางช่องลายเซ็น ชื่อ และวันที่เป็นฟอร์มกรอกได้ เพื่อส่งต่อให้ผู้อื่นลงนาม',
      icon: '📨',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        let signerLabel = 'ผู้ลงนาม 1';
        let seq = 1;
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'form-req-sig',
          noteText: 'หมายเหตุ: ระบบจะสร้างไฟล์ PDF ที่มีช่องฟอร์มสำหรับส่งต่อให้ผู้รับเปิดกรอกและลงนามได้ทันที (ไม่มีการส่งอีเมลออกจากเซิร์ฟเวอร์)',
          actions: [
            { id: 'form-req-sig', label: '✍️ วางช่องลายเซ็น' },
            { id: 'form-req-name', label: '👤 วางช่องชื่อ-สกุล' },
            { id: 'form-req-date', label: '📅 วางช่องวันที่' },
            { id: 'select', label: '🖱️ เลือก/ย้าย' },
          ],
          onDrawComplete({ action, pInfo, pdfRect }, ed) {
            const n = seq++;
            const prefix = action === 'form-req-sig' ? 'signature' : (action === 'form-req-name' ? 'signer_name' : 'sign_date');
            ed.addObject({
              type: action,
              pageIndex: pInfo.pageIndex,
              x: pdfRect.x, y: pdfRect.y,
              w: Math.max(pdfRect.w, action === 'form-req-date' ? 110 : 160),
              h: Math.max(pdfRect.h, action === 'form-req-sig' ? 44 : 26),
              fieldName: prefix + '_' + n,
              fieldLabel: signerLabel,
            });
            ed.setAction('select');
          },
          renderProps(bar, sel, ed) {
            const lbl = sel ? (sel.fieldLabel || signerLabel) : signerLabel;
            bar.innerHTML = `
              <label class="pe-label">บทบาท/ชื่อผู้ลงนาม: <input type="text" class="pe-input" value="${ed._esc(lbl)}" data-p="signer" placeholder="เช่น ผู้ลงนาม 1, พยาน"></label>
            `;
            bar.querySelector('[data-p="signer"]').addEventListener('input', (e) => {
              signerLabel = e.target.value;
              if (sel) { sel.fieldLabel = e.target.value; ed.renderPageObjects(sel.pageIndex); }
            });
          },
        });
        await editor.init();
        return {
          async apply() {
            const PDFLib = ctx.PDFLib || window.PDFLib;
            const pdfDoc = await loadPdfSafe(ctx, ctx.files[0]);
            const thaiFont = await getThaiFont(ctx, pdfDoc);
            const form = pdfDoc.getForm();
            const pages = pdfDoc.getPages();
            const used = new Set(form.getFields().map(f => f.getName()));
            let idx = 1;
            for (const obj of editor.objects) {
              const page = pages[obj.pageIndex];
              if (!page) continue;
              let fname = obj.fieldName || ('req_' + idx++);
              while (used.has(fname)) fname += '_' + (idx++);
              used.add(fname);
              const tag = obj.type === 'form-req-sig'
                ? ('ลายเซ็น: ' + (obj.fieldLabel || ''))
                : (obj.type === 'form-req-name' ? ('ชื่อ-สกุล: ' + (obj.fieldLabel || '')) : ('วันที่: ' + (obj.fieldLabel || '')));
              page.drawRectangle({
                x: obj.x, y: obj.y, width: obj.w, height: obj.h,
                color: PDFLib.rgb(0.97, 0.98, 1),
                borderColor: PDFLib.rgb(0.15, 0.39, 0.92),
                borderWidth: 1,
              });
              page.drawText(tag, {
                x: obj.x + 3, y: obj.y + obj.h + 2, size: 8, font: thaiFont, color: PDFLib.rgb(0.15, 0.39, 0.92),
              });
              const tf = form.createTextField(fname);
              tf.addToPage(page, {
                x: obj.x + 2, y: obj.y + 2,
                width: Math.max(16, obj.w - 4), height: Math.max(14, obj.h - 4),
                font: thaiFont, borderWidth: 0,
              });
            }
            try { form.updateFieldAppearances(thaiFont); } catch (_) {}
            const bytes = await pdfDoc.save();
            return [{ name: outName(ctx.files[0].name, 'sign-request'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 11. redact (TRUE rasterization of redacted pages, vector preserved for untouched pages)
    PdfStudio.registerTool({
      id: 'redact',
      group: 'security',
      label: 'ลบข้อมูล (Redact)',
      desc: 'ปิดทับและลบข้อมูลละเอียดอ่อนถาวร (ไม่สามารถคัดลอกข้อความใต้แถบดำได้)',
      icon: '⬛',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        const cfg = { color: '#000000', label: '' };
        const editor = new PageEditor(el, ctx, {
          defaultAction: 'redact',
          noteText: 'ความปลอดภัยสูง: หน้าที่มีแถบปิดทับจะถูกแปลงเป็นภาพความละเอียด 2x และลบข้อความเดิมออกถาวร ส่วนหน้าอื่นยังคงความคมชัดแบบเวกเตอร์',
          actions: [
            { id: 'redact', label: '⬛ ลากกล่องปิดทับ' },
            { id: 'select', label: '🖱️ เลือก/ปรับขนาด' },
          ],
          onDrawComplete({ pInfo, pdfRect }, ed) {
            ed.addObject({
              type: 'redact',
              pageIndex: pInfo.pageIndex,
              x: pdfRect.x, y: pdfRect.y, w: Math.max(pdfRect.w, 18), h: Math.max(pdfRect.h, 10),
              color: cfg.color,
              label: cfg.label,
            });
          },
          renderProps(bar, sel, ed) {
            bar.innerHTML = `
              <input type="text" class="pe-input" style="min-width:180px;" placeholder="ค้นหาคำเพื่อปิดทับทุกหน้า..." data-p="search">
              <button type="button" class="pe-btn primary" data-p="find">🔍 ค้นหาและปิดทับ</button>
              <label class="pe-label">สีแถบ: <input type="color" class="pe-color" value="${sel ? (sel.color || '#000000') : cfg.color}" data-p="color"></label>
              <label class="pe-label">ข้อความบนแถบ: <input type="text" class="pe-input" style="width:120px;" placeholder="(ไม่บังคับ)" value="${ed._esc(sel ? (sel.label || '') : cfg.label)}" data-p="lbl"></label>
            `;
            const searchIn = bar.querySelector('[data-p="search"]');
            const doSearch = async () => {
              const q = searchIn.value.trim().toLowerCase();
              if (!q) return;
              let found = 0;
              for (let pIdx = 0; pIdx < ed.numPages; pIdx++) {
                const pdfPage = await ed.pdfjsDoc.getPage(pIdx + 1);
                const tc = await pdfPage.getTextContent();
                const lines = extractTextLines(tc);
                for (const ln of lines) {
                  const hay = ln.str.toLowerCase();
                  let pos = 0;
                  while ((pos = hay.indexOf(q, pos)) !== -1) {
                    const ratioStart = pos / Math.max(1, ln.str.length);
                    const ratioLen = q.length / Math.max(1, ln.str.length);
                    ed.objects.push({
                      id: uid('redact'),
                      type: 'redact',
                      pageIndex: pIdx,
                      x: ln.x + ln.w * ratioStart - 1,
                      y: ln.y - 1,
                      w: Math.max(12, ln.w * ratioLen + 2),
                      h: Math.max(10, ln.h + 2),
                      color: cfg.color,
                      label: cfg.label,
                    });
                    found++;
                    pos += q.length;
                  }
                }
              }
              if (found > 0) {
                ed.pushHistory();
                ed.renderAllObjects();
                notify(ctx, `พบและสร้างกล่องปิดทับคำว่า "${searchIn.value.trim()}" จำนวน ${found} จุดแล้วครับ`, 'success');
              } else {
                notify(ctx, `ไม่พบคำว่า "${searchIn.value.trim()}" ในเอกสารนี้`, 'warn');
              }
            };
            bar.querySelector('[data-p="find"]').addEventListener('click', doSearch);
            searchIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
            bar.querySelector('[data-p="color"]').addEventListener('input', (e) => {
              cfg.color = e.target.value;
              if (sel) ed.updateObject(sel.id, { color: e.target.value }, true);
            });
            bar.querySelector('[data-p="lbl"]').addEventListener('input', (e) => {
              cfg.label = e.target.value;
              if (sel) { sel.label = e.target.value; ed.renderPageObjects(sel.pageIndex); }
            });
          },
        });
        await editor.init();
        return {
          async apply() {
            if (!editor.objects.length) {
              throw new Error('กรุณาลากกล่องปิดทับหรือค้นหาคำที่ต้องการลบก่อนครับ');
            }
            const PDFLib = ctx.PDFLib || window.PDFLib;
            const srcDoc = await loadPdfSafe(ctx, ctx.files[0]);
            const outDoc = await PDFLib.PDFDocument.create();
            const srcPages = srcDoc.getPages();
            const byPage = new Map();
            for (const o of editor.objects) {
              if (!byPage.has(o.pageIndex)) byPage.set(o.pageIndex, []);
              byPage.get(o.pageIndex).push(o);
            }

            for (let i = 0; i < srcPages.length; i++) {
              setProgress(ctx, Math.round(((i + 1) / srcPages.length) * 90), `กำลังประมวลผลหน้า ${i + 1}/${srcPages.length}...`);
              const boxes = byPage.get(i);
              if (!boxes || !boxes.length) {
                // Keep untouched pages 100% vector
                const [copied] = await outDoc.copyPages(srcDoc, [i]);
                outDoc.addPage(copied);
              } else {
                // Render page at 2x, paint solid redactions on canvas, embed as image into fresh page
                const { canvas, viewport } = await ctx.renderPage(editor.pdfjsDoc, i + 1, 2);
                const c2d = canvas.getContext('2d');
                for (const b of boxes) {
                  const v1 = viewport.convertToViewportPoint(b.x, b.y);
                  const v2 = viewport.convertToViewportPoint(b.x + b.w, b.y + b.h);
                  const rx = Math.min(v1[0], v2[0]) - 1;
                  const ry = Math.min(v1[1], v2[1]) - 1;
                  const rw = Math.abs(v2[0] - v1[0]) + 2;
                  const rh = Math.abs(v2[1] - v1[1]) + 2;
                  c2d.fillStyle = b.color || '#000000';
                  c2d.fillRect(rx, ry, rw, rh);
                  if (b.label) {
                    c2d.fillStyle = '#ffffff';
                    c2d.font = `bold ${Math.max(12, Math.min(24, rh * 0.55))}px sans-serif`;
                    c2d.textAlign = 'center';
                    c2d.textBaseline = 'middle';
                    c2d.fillText(b.label, rx + rw / 2, ry + rh / 2);
                  }
                }
                const blob = await canvasToBlobSafe(ctx, canvas, 'image/png');
                const imgBytes = await blob.arrayBuffer();
                const embedded = await outDoc.embedPng(imgBytes);
                const { width, height } = srcPages[i].getSize();
                const newPage = outDoc.addPage([width, height]);
                newPage.drawImage(embedded, { x: 0, y: 0, width, height });
              }
            }
            setProgress(ctx, 100, 'บันทึกเอกสารเรียบร้อย');
            const bytes = await outDoc.save();
            return [{ name: outName(ctx.files[0].name, 'redacted'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { editor.destroy(); },
        };
      },
    });

    // 12. watermark (form-based)
    PdfStudio.registerTool({
      id: 'watermark',
      group: 'security',
      label: 'ลายน้ำ',
      desc: 'เพิ่มลายน้ำข้อความภาษาไทยหรือรูปภาพ ปรับมุม ความโปร่งใส ตำแหน่ง และช่วงหน้า',
      icon: '💧',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: false,
      options: [
        {
          key: 'mode', label: 'ชนิดลายน้ำ', type: 'select', default: 'text',
          choices: [
            { value: 'text', label: 'ข้อความ (รองรับภาษาไทย)' },
            { value: 'image', label: 'รูปภาพ (PNG/JPG)' },
          ],
        },
        { key: 'text', label: 'ข้อความลายน้ำ', type: 'text', default: 'เอกสารลับ — ห้ามเผยแพร่' },
        { key: 'imageFile', label: 'ไฟล์รูปลายน้ำ (ใช้เมื่อเลือกชนิดรูปภาพ)', type: 'file' },
        { key: 'color', label: 'สีข้อความ', type: 'color', default: '#dc2626' },
        { key: 'fontSize', label: 'ขนาดตัวอักษร / สเกลรูป (%)', type: 'number', default: 42, min: 10, max: 160, step: 2 },
        { key: 'opacity', label: 'ความโปร่งใส (0.05 - 1)', type: 'range', default: 0.25, min: 0.05, max: 1, step: 0.05 },
        { key: 'angle', label: 'มุมหมุน (องศา)', type: 'range', default: -45, min: -180, max: 180, step: 5 },
        {
          key: 'position', label: 'ตำแหน่ง', type: 'select', default: 'center',
          choices: [
            { value: 'center', label: 'กึ่งกลางหน้า' },
            { value: 'tile', label: 'ปูซ้ำเต็มทั้งหน้า (Tile)' },
            { value: 'top-left', label: 'บนซ้าย' },
            { value: 'top-center', label: 'บนกลาง' },
            { value: 'top-right', label: 'บนขวา' },
            { value: 'middle-left', label: 'กลางซ้าย' },
            { value: 'middle-right', label: 'กลางขวา' },
            { value: 'bottom-left', label: 'ล่างซ้าย' },
            { value: 'bottom-center', label: 'ล่างกลาง' },
            { value: 'bottom-right', label: 'ล่างขวา' },
          ],
        },
        { key: 'pages', label: 'ช่วงหน้า (เว้นว่าง = ทุกหน้า เช่น 1-3, 5)', type: 'text', default: '' },
      ],
      async run(ctx) {
        const PDFLib = ctx.PDFLib || window.PDFLib;
        const opts = ctx.opts || {};
        const file = ctx.files[0];
        const pdfDoc = await loadPdfSafe(ctx, file);
        const pages = pdfDoc.getPages();
        const indices = parsePageRanges(opts.pages, pages.length);
        const opacity = Math.max(0.05, Math.min(1, Number(opts.opacity) || 0.25));
        const angle = Number(opts.angle != null ? opts.angle : -45);
        const pos = opts.position || 'center';

        let thaiFont = null;
        let img = null;
        if (opts.mode === 'image') {
          const imgFile = opts.imageFile instanceof FileList ? opts.imageFile[0] : (Array.isArray(opts.imageFile) ? opts.imageFile[0] : opts.imageFile);
          if (!imgFile) throw new Error('กรุณาเลือกไฟล์รูปลายน้ำก่อนครับ');
          const ab = await readFileAsArrayBuffer(imgFile);
          img = (imgFile.type && imgFile.type.includes('jpeg')) || /\.jpe?g$/i.test(imgFile.name || '')
            ? await pdfDoc.embedJpg(ab)
            : await pdfDoc.embedPng(ab);
        } else {
          thaiFont = await getThaiFont(ctx, pdfDoc);
        }

        const text = String(opts.text || 'เอกสารลับ');
        const fontSize = Math.max(10, Number(opts.fontSize) || 42);
        const color = toPdfRgb(PDFLib, opts.color || '#dc2626');

        const getAnchor = (pw, ph, bw, bh, key) => {
          const m = 40;
          const map = {
            'top-left': [m, ph - m - bh],
            'top-center': [(pw - bw) / 2, ph - m - bh],
            'top-right': [pw - m - bw, ph - m - bh],
            'middle-left': [m, (ph - bh) / 2],
            'center': [(pw - bw) / 2, (ph - bh) / 2],
            'middle-right': [pw - m - bw, (ph - bh) / 2],
            'bottom-left': [m, m],
            'bottom-center': [(pw - bw) / 2, m],
            'bottom-right': [pw - m - bw, m],
          };
          return map[key] || map.center;
        };

        for (const i of indices) {
          const page = pages[i];
          const { width: pw, height: ph } = page.getSize();
          if (img) {
            const scalePct = Math.max(10, Math.min(160, Number(opts.fontSize) || 40)) / 100;
            const targetW = pw * scalePct * 0.6;
            const targetH = (img.height / (img.width || 1)) * targetW;
            if (pos === 'tile') {
              const stepX = Math.max(targetW + 40, pw / 3);
              const stepY = Math.max(targetH + 40, ph / 3);
              for (let x = 20; x < pw; x += stepX) {
                for (let y = 20; y < ph; y += stepY) {
                  page.drawImage(img, { x, y, width: targetW, height: targetH, opacity, rotate: PDFLib.degrees(angle) });
                }
              }
            } else {
              const [ax, ay] = getAnchor(pw, ph, targetW, targetH, pos);
              page.drawImage(img, { x: ax, y: ay, width: targetW, height: targetH, opacity, rotate: PDFLib.degrees(angle) });
            }
          } else {
            let tw = text.length * fontSize * 0.5;
            try { tw = thaiFont.widthOfTextAtSize(text, fontSize); } catch (_) {}
            const drawOne = (cx, cy) => {
              const rad = (angle * Math.PI) / 180;
              const rx = cx - (tw / 2) * Math.cos(rad) + (fontSize * 0.35) * Math.sin(rad);
              const ry = cy - (tw / 2) * Math.sin(rad) - (fontSize * 0.35) * Math.cos(rad);
              page.drawText(text, {
                x: rx, y: ry, size: fontSize, font: thaiFont, color, opacity, rotate: PDFLib.degrees(angle),
              });
            };
            if (pos === 'tile') {
              const stepX = Math.max(tw * 0.85 + 60, pw / 2.5);
              const stepY = Math.max(fontSize * 3 + 70, ph / 3.5);
              for (let x = 60; x < pw + 40; x += stepX) {
                for (let y = 60; y < ph + 40; y += stepY) {
                  drawOne(x, y);
                }
              }
            } else {
              const [ax, ay] = getAnchor(pw, ph, tw, fontSize, pos);
              drawOne(ax + tw / 2, ay + fontSize / 2);
            }
          }
        }
        const bytes = await pdfDoc.save();
        return [{ name: outName(file.name, 'watermarked'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
      },
    });

    // 13. protect (worker op)
    PdfStudio.registerTool({
      id: 'protect',
      group: 'security',
      label: 'ตั้งรหัสผ่าน PDF',
      desc: 'เข้ารหัสไฟล์ PDF ด้วยรหัสผ่านเปิดไฟล์และรหัสผ่านเจ้าของ (ประมวลผลบนเครื่องลูกข่าย)',
      icon: '🔒',
      accept: ['pdf'],
      multiple: false,
      engine: 'worker',
      interactive: false,
      options: [
        { key: 'userPassword', label: 'รหัสผ่านสำหรับเปิดไฟล์ (User Password)', type: 'password', default: '' },
        { key: 'ownerPassword', label: 'รหัสผ่านเจ้าของสำหรับจำกัดสิทธิ์แก้ไข (Owner Password)', type: 'password', default: '' },
      ],
      async run(ctx) {
        const opts = ctx.opts || {};
        const userPassword = String(opts.userPassword || '');
        const ownerPassword = String(opts.ownerPassword || '');
        if (!userPassword && !ownerPassword) {
          throw new Error('กรุณาระบุรหัสผ่านอย่างน้อย 1 ช่องครับ');
        }
        setProgress(ctx, 10, 'กำลังส่งงานเข้ารหัสไปยังเครื่องลูกข่าย...');
        return await callWorkerConvert(ctx, 'protect', ctx.files[0], { userPassword, ownerPassword });
      },
    });

    // 14. unlock (browser-first for owner-only lock, then worker op)
    PdfStudio.registerTool({
      id: 'unlock',
      group: 'security',
      label: 'ปลดล็อก PDF',
      desc: 'ปลดรหัสผ่านหรือสิทธิ์จำกัดการพิมพ์/แก้ไข (ลองในเบราว์เซอร์ก่อน และใช้เครื่องลูกข่ายหากมีรหัสเปิดไฟล์)',
      icon: '🔓',
      accept: ['pdf'],
      multiple: false,
      engine: 'worker',
      interactive: false,
      options: [
        { key: 'password', label: 'รหัสผ่านเปิดไฟล์ (เว้นว่างได้หากติดเฉพาะสิทธิ์แก้ไข)', type: 'password', default: '' },
      ],
      async run(ctx) {
        const file = ctx.files[0];
        const password = String((ctx.opts && ctx.opts.password) || '');
        // Browser-first attempt when no user password is required (owner-password only)
        if (!password) {
          try {
            setProgress(ctx, 20, 'กำลังตรวจสอบและลองปลดล็อกในเบราว์เซอร์...');
            const buf = await readFileAsArrayBuffer(file);
            // Verify it opens without a user password in PDF.js
            const checkDoc = await openPdfjsSafe(ctx, buf);
            if (checkDoc && typeof checkDoc.destroy === 'function') checkDoc.destroy();
            const pdfDoc = await loadPdfSafe(ctx, buf, { ignoreEncryption: true });
            const saved = await pdfDoc.save();
            // Verify saved PDF is readable
            const verifyDoc = await openPdfjsSafe(ctx, saved);
            if (verifyDoc && typeof verifyDoc.destroy === 'function') verifyDoc.destroy();
            setProgress(ctx, 100, 'ปลดล็อกในเบราว์เซอร์สำเร็จ');
            notify(ctx, 'ปลดล็อกสิทธิ์เจ้าของไฟล์ในเบราว์เซอร์เรียบร้อย (ไม่ต้องส่งขึ้นเซิร์ฟเวอร์)', 'success');
            return [{ name: outName(file.name, 'unlocked'), blob: new Blob([saved], { type: 'application/pdf' }) }];
          } catch (browserErr) {
            // Fall through to worker op for encrypted streams / user password
            console.info('Browser unlock fallback to worker:', browserErr && browserErr.message);
          }
        }
        setProgress(ctx, 25, 'กำลังส่งไฟล์ไปปลดล็อกบนเครื่องลูกข่าย...');
        return await callWorkerConvert(ctx, 'unlock', file, { password });
      },
    });

    // 15. metadata
    PdfStudio.registerTool({
      id: 'metadata',
      group: 'security',
      label: 'แก้ไขข้อมูลเมตา',
      desc: 'ดู แก้ไข หรือล้างข้อมูลเมตา (Title, Author, Subject, Keywords, Creator, Producer)',
      icon: '🏷️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        ensureStyles();
        const file = ctx.files[0];
        const pdfDoc = await loadPdfSafe(ctx, file);
        const state = {
          title: pdfDoc.getTitle() || '',
          author: pdfDoc.getAuthor() || '',
          subject: pdfDoc.getSubject() || '',
          keywords: pdfDoc.getKeywords() || '',
          creator: pdfDoc.getCreator() || '',
          producer: pdfDoc.getProducer() || '',
          clearAll: false,
        };
        const cDate = pdfDoc.getCreationDate();
        const mDate = pdfDoc.getModificationDate();

        el.innerHTML = '';
        const card = document.createElement('div');
        card.className = 'pe-card';
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
            <div>
              <h3 style="margin:0 0 4px;font-size:16px;">🏷️ ข้อมูลเมตาของเอกสาร</h3>
              <div style="font-size:12.5px;color:#64748b;">
                ไฟล์: <b>${escHtml(file.name)}</b> · ${pdfDoc.getPageCount()} หน้า
                ${cDate ? ' · สร้างเมื่อ: ' + cDate.toLocaleString('th-TH') : ''}
                ${mDate ? ' · แก้ล่าสุด: ' + mDate.toLocaleString('th-TH') : ''}
              </div>
            </div>
            <button type="button" class="pe-btn danger" data-act="clear">🧹 ล้างข้อมูลเมตาทั้งหมด</button>
          </div>
          <div class="pe-form-grid">
            <div class="pe-field"><label>ชื่อเรื่อง (Title)</label><input type="text" data-k="title"></div>
            <div class="pe-field"><label>ผู้เขียน (Author)</label><input type="text" data-k="author"></div>
            <div class="pe-field"><label>หัวข้อ (Subject)</label><input type="text" data-k="subject"></div>
            <div class="pe-field"><label>คำสำคัญ (Keywords, คั่นด้วย ,)</label><input type="text" data-k="keywords"></div>
            <div class="pe-field"><label>โปรแกรมสร้าง (Creator)</label><input type="text" data-k="creator"></div>
            <div class="pe-field"><label>ตัวผลิต PDF (Producer)</label><input type="text" data-k="producer"></div>
          </div>
        `;
        el.appendChild(card);

        const inputs = {};
        for (const k of ['title', 'author', 'subject', 'keywords', 'creator', 'producer']) {
          const inp = card.querySelector(`[data-k="${k}"]`);
          inp.value = state[k];
          inp.addEventListener('input', () => {
            state[k] = inp.value;
            state.clearAll = false;
          });
          inputs[k] = inp;
        }
        card.querySelector('[data-act="clear"]').addEventListener('click', () => {
          state.clearAll = true;
          for (const k of Object.keys(inputs)) {
            state[k] = '';
            inputs[k].value = '';
          }
          notify(ctx, 'ล้างช่องข้อมูลเมตาแล้ว กด "💾 บันทึกเสร็จสิ้น" เพื่อยืนยันครับ', 'info');
        });

        return {
          async apply() {
            const outDoc = await loadPdfSafe(ctx, file);
            if (state.clearAll) {
              outDoc.setTitle('');
              outDoc.setAuthor('');
              outDoc.setSubject('');
              outDoc.setKeywords([]);
              outDoc.setCreator('');
              outDoc.setProducer('');
            } else {
              outDoc.setTitle(state.title);
              outDoc.setAuthor(state.author);
              outDoc.setSubject(state.subject);
              const kws = state.keywords.split(',').map(s => s.trim()).filter(Boolean);
              outDoc.setKeywords(kws);
              outDoc.setCreator(state.creator);
              outDoc.setProducer(state.producer);
            }
            const bytes = await outDoc.save();
            return [{ name: outName(file.name, 'metadata'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() { el.innerHTML = ''; },
        };
      },
    });

    // 16. flatten
    PdfStudio.registerTool({
      id: 'flatten',
      group: 'security',
      label: 'ทำให้ฟอร์มแบน (Flatten)',
      desc: 'รวมช่องแบบฟอร์มให้กลายเป็นเนื้อหาคงที่แก้ไม่ได้ และเลือกเอา Annotations ออกได้',
      icon: '🧱',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: false,
      options: [
        { key: 'flattenForm', label: 'ทำให้ช่องแบบฟอร์มแบนเป็นเนื้อหาคงที่ (Form Flatten)', type: 'checkbox', default: true },
        { key: 'removeAnnotations', label: 'ลบคำอธิบายประกอบ / โน้ต / ลิงก์ทั้งหมด (Annotations)', type: 'checkbox', default: false },
      ],
      async run(ctx) {
        const PDFLib = ctx.PDFLib || window.PDFLib;
        const opts = ctx.opts || {};
        const file = ctx.files[0];
        const pdfDoc = await loadPdfSafe(ctx, file);
        const thaiFont = await getThaiFont(ctx, pdfDoc);

        if (opts.flattenForm !== false) {
          try {
            const form = pdfDoc.getForm();
            try { form.updateFieldAppearances(thaiFont); } catch (_) {}
            form.flatten();
          } catch (e) {
            console.info('No form to flatten or already flat:', e && e.message);
          }
        }
        if (opts.removeAnnotations) {
          const annotsKey = PDFLib.PDFName.of('Annots');
          for (const page of pdfDoc.getPages()) {
            page.node.delete(annotsKey);
          }
        }
        const bytes = await pdfDoc.save();
        return [{ name: outName(file.name, 'flattened'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
      },
    });

    // ----------------------------------------------------------
    // GROUP: 'forms' (2 tools)
    // ----------------------------------------------------------

    // 17. fill-form
    PdfStudio.registerTool({
      id: 'fill-form',
      group: 'forms',
      label: 'กรอกแบบฟอร์ม PDF',
      desc: 'อ่านช่องฟอร์มทั้งหมดในไฟล์ PDF ให้กรอกง่ายๆ รองรับภาษาไทย พร้อมตัวเลือกทำให้แบน',
      icon: '✍️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      interactive: true,
      async mount(el, ctx) {
        ensureStyles();
        const PDFLib = ctx.PDFLib || window.PDFLib;
        const file = ctx.files[0];
        const pdfDoc = await loadPdfSafe(ctx, file);
        let fields = [];
        try {
          const form = pdfDoc.getForm();
          fields = form.getFields();
        } catch (err) {
          console.warn('No readable AcroForm:', err);
          fields = [];
        }

        el.innerHTML = '';
        const wrap = document.createElement('div');
        wrap.className = 'pe-fill-split';

        // Left: PDF Preview
        const previewCol = document.createElement('div');
        previewCol.className = 'pe-fill-preview';
        wrap.appendChild(previewCol);

        // Right: Form Fields Panel
        const formCol = document.createElement('div');
        formCol.className = 'pe-fill-panel';
        wrap.appendChild(formCol);
        el.appendChild(wrap);

        let pdfjsDoc = null;
        let destroyed = false;
        (async () => {
          try {
            pdfjsDoc = await openPdfjsSafe(ctx, file);
            for (let p = 1; p <= pdfjsDoc.numPages; p++) {
              if (destroyed) return;
              const { canvas } = await ctx.renderPage(pdfjsDoc, p, 1.15);
              if (destroyed) return;
              const lbl = document.createElement('div');
              lbl.style.cssText = 'font-size:12px;color:#475569;font-weight:600;';
              lbl.textContent = `หน้า ${p} / ${pdfjsDoc.numPages}`;
              previewCol.append(lbl, canvas);
            }
          } catch (e) {
            previewCol.innerHTML = '<div style="color:#64748b;font-size:13px;">ไม่สามารถแสดงตัวอย่างหน้าได้</div>';
          }
        })();

        let flattenAfter = false;
        const hdr = document.createElement('div');
        hdr.innerHTML = `
          <h3 style="margin:0 0 6px;font-size:16px;">📋 กรอกข้อมูลแบบฟอร์ม (${fields.length} ช่อง)</h3>
          <label class="pe-label" style="margin-bottom:4px;">
            <input type="checkbox" data-p="flatten"> ทำให้แบบฟอร์มแบนหลังกรอก (ล็อกไม่ให้แก้ต่อได้)
          </label>
        `;
        hdr.querySelector('[data-p="flatten"]').addEventListener('change', (e) => { flattenAfter = e.target.checked; });
        formCol.appendChild(hdr);

        const bindings = [];
        if (!fields.length) {
          const empty = document.createElement('div');
          empty.style.cssText = 'padding:14px;background:#fefce8;border:1px solid #fde047;border-radius:8px;color:#854d0e;font-size:13.5px;';
          empty.textContent = 'ไม่พบช่องแบบฟอร์ม (AcroForm) ในไฟล์ PDF นี้ ท่านสามารถใช้เครื่องมือ "สร้าง PDF แบบกรอกข้อมูลได้" หรือ "แก้ไขไฟล์" เพื่อพิมพ์ข้อความลงบนเอกสารแทนได้ครับ';
          formCol.appendChild(empty);
        } else {
          for (const field of fields) {
            const name = field.getName();
            const row = document.createElement('div');
            row.className = 'pe-field';
            const lbl = document.createElement('label');
            lbl.textContent = name;
            row.appendChild(lbl);

            const ctorName = field.constructor && field.constructor.name;
            if (field instanceof PDFLib.PDFTextField || ctorName === 'PDFTextField') {
              const isMulti = typeof field.isMultiline === 'function' && field.isMultiline();
              const inp = document.createElement(isMulti ? 'textarea' : 'input');
              if (!isMulti) inp.type = 'text'; else inp.rows = 3;
              inp.value = field.getText() || '';
              row.appendChild(inp);
              bindings.push({ kind: 'text', name, get: () => inp.value });
            } else if (field instanceof PDFLib.PDFCheckBox || ctorName === 'PDFCheckBox') {
              const boxLbl = document.createElement('label');
              boxLbl.style.cssText = 'display:flex;align-items:center;gap:8px;font-weight:400;cursor:pointer;';
              const cb = document.createElement('input');
              cb.type = 'checkbox';
              cb.checked = field.isChecked();
              boxLbl.append(cb, document.createTextNode('เลือก / ทำเครื่องหมาย'));
              row.appendChild(boxLbl);
              bindings.push({ kind: 'checkbox', name, get: () => cb.checked });
            } else if (field instanceof PDFLib.PDFRadioGroup || ctorName === 'PDFRadioGroup') {
              const opts = field.getOptions();
              const cur = field.getSelected();
              const rgName = uid('rg');
              const grp = document.createElement('div');
              grp.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;';
              for (const opt of opts) {
                const rl = document.createElement('label');
                rl.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-weight:400;cursor:pointer;';
                const r = document.createElement('input');
                r.type = 'radio'; r.name = rgName; r.value = opt;
                if (cur === opt) r.checked = true;
                rl.append(r, document.createTextNode(opt));
                grp.appendChild(rl);
              }
              row.appendChild(grp);
              bindings.push({
                kind: 'radio', name,
                get: () => {
                  const checked = grp.querySelector('input:checked');
                  return checked ? checked.value : '';
                },
              });
            } else if (field instanceof PDFLib.PDFDropdown || ctorName === 'PDFDropdown') {
              const sel = document.createElement('select');
              const blank = document.createElement('option');
              blank.value = ''; blank.textContent = '-- เลือกรายการ --';
              sel.appendChild(blank);
              const selected = field.getSelected() || [];
              for (const opt of field.getOptions()) {
                const o = document.createElement('option');
                o.value = opt; o.textContent = opt;
                if (selected.includes(opt)) o.selected = true;
                sel.appendChild(o);
              }
              row.appendChild(sel);
              bindings.push({ kind: 'dropdown', name, get: () => sel.value });
            } else if (field instanceof PDFLib.PDFOptionList || ctorName === 'PDFOptionList') {
              const sel = document.createElement('select');
              sel.multiple = true;
              sel.size = Math.min(5, Math.max(3, field.getOptions().length));
              const selected = field.getSelected() || [];
              for (const opt of field.getOptions()) {
                const o = document.createElement('option');
                o.value = opt; o.textContent = opt;
                if (selected.includes(opt)) o.selected = true;
                sel.appendChild(o);
              }
              row.appendChild(sel);
              bindings.push({
                kind: 'optionlist', name,
                get: () => Array.from(sel.selectedOptions).map(o => o.value),
              });
            }
            formCol.appendChild(row);
          }
        }

        return {
          async apply() {
            const outDoc = await loadPdfSafe(ctx, file);
            const thaiFont = await getThaiFont(ctx, outDoc);
            const outForm = outDoc.getForm();
            for (const b of bindings) {
              try {
                if (b.kind === 'text') {
                  outForm.getTextField(b.name).setText(b.get());
                } else if (b.kind === 'checkbox') {
                  const cb = outForm.getCheckBox(b.name);
                  if (b.get()) cb.check(); else cb.uncheck();
                } else if (b.kind === 'radio') {
                  const v = b.get();
                  if (v) outForm.getRadioGroup(b.name).select(v);
                } else if (b.kind === 'dropdown') {
                  const v = b.get();
                  if (v) outForm.getDropdown(b.name).select(v);
                } else if (b.kind === 'optionlist') {
                  const vals = b.get();
                  if (vals.length) outForm.getOptionList(b.name).select(vals);
                }
              } catch (err) {
                console.warn('Fill field error:', b.name, err);
              }
            }
            try { outForm.updateFieldAppearances(thaiFont); } catch (_) {}
            if (flattenAfter) {
              try { outForm.flatten(); } catch (_) {}
            }
            const bytes = await outDoc.save();
            return [{ name: outName(file.name, 'filled'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
          },
          destroy() {
            destroyed = true;
            if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
              try { pdfjsDoc.destroy(); } catch (_) {}
            }
            el.innerHTML = '';
          },
        };
      },
    });

    // 18. form-library (accept: [] — generates fresh fillable Thai A4 PDF forms)
    PdfStudio.registerTool({
      id: 'form-library',
      group: 'forms',
      label: 'คลังแบบฟอร์มสำเร็จรูป',
      desc: 'สร้างแบบฟอร์ม PDF A4 ภาษาไทยที่กรอกได้จริง (ใบเสร็จ ใบแจ้งหนี้ ใบลา ใบสมัครงาน ใบเบิกจ่าย หนังสือมอบอำนาจ)',
      icon: '📚',
      accept: [],
      multiple: false,
      engine: 'browser',
      interactive: false,
      options: [
        {
          key: 'template', label: 'เลือกแบบฟอร์ม', type: 'select', default: 'receipt',
          choices: [
            { value: 'receipt', label: 'ใบเสร็จรับเงิน' },
            { value: 'invoice', label: 'ใบแจ้งหนี้/ใบวางบิล' },
            { value: 'leave', label: 'ใบลา (ลาป่วย/ลากิจ/พักร้อน)' },
            { value: 'job-application', label: 'ใบสมัครงาน' },
            { value: 'expense', label: 'แบบฟอร์มขออนุมัติเบิกจ่าย' },
            { value: 'power-of-attorney', label: 'หนังสือมอบอำนาจ' },
          ],
        },
        { key: 'orgName', label: 'ชื่อบริษัท / หน่วยงาน (หัวเอกสาร)', type: 'text', default: 'บริษัท / หน่วยงานของท่าน' },
        { key: 'orgAddress', label: 'ที่อยู่ / โทรศัพท์ (ไม่บังคับ)', type: 'text', default: '' },
        { key: 'docNo', label: 'เลขที่เอกสารเริ่มต้น (ไม่บังคับ)', type: 'text', default: '' },
      ],
      async run(ctx) {
        const PDFLib = ctx.PDFLib || window.PDFLib;
        const opts = ctx.opts || {};
        const tpl = opts.template || 'receipt';
        const orgName = String(opts.orgName || 'บริษัท / หน่วยงานของท่าน').trim();
        const orgAddr = String(opts.orgAddress || '').trim();
        const docNo = String(opts.docNo || '').trim();

        const pdfDoc = await PDFLib.PDFDocument.create();
        const thaiFont = await getThaiFont(ctx, pdfDoc);
        const form = pdfDoc.getForm();
        const page = pdfDoc.addPage([595.28, 841.89]); // A4
        const W = 595.28, H = 841.89, M = 42;
        const dark = PDFLib.rgb(0.08, 0.12, 0.22);
        const muted = PDFLib.rgb(0.4, 0.46, 0.55);
        const accent = PDFLib.rgb(0.82, 0.12, 0.28);
        const lineCol = PDFLib.rgb(0.78, 0.82, 0.88);
        const fillBg = PDFLib.rgb(0.96, 0.97, 0.99);

        const drawHeader = (title, subtitle) => {
          page.drawRectangle({ x: 0, y: H - 10, width: W, height: 10, color: accent });
          page.drawText(orgName, { x: M, y: H - 40, size: 15, font: thaiFont, color: dark });
          if (orgAddr) {
            page.drawText(orgAddr, { x: M, y: H - 56, size: 10, font: thaiFont, color: muted });
          }
          let tw = title.length * 10;
          try { tw = thaiFont.widthOfTextAtSize(title, 20); } catch (_) {}
          page.drawText(title, { x: W - M - tw, y: H - 42, size: 20, font: thaiFont, color: accent });
          if (subtitle) {
            let sw = subtitle.length * 5;
            try { sw = thaiFont.widthOfTextAtSize(subtitle, 10); } catch (_) {}
            page.drawText(subtitle, { x: W - M - sw, y: H - 58, size: 10, font: thaiFont, color: muted });
          }
          page.drawLine({ start: { x: M, y: H - 70 }, end: { x: W - M, y: H - 70 }, thickness: 1.2, color: lineCol });
        };

        const addTF = (name, x, y, w, h, defVal, multiline) => {
          const tf = form.createTextField(name);
          if (multiline) tf.enableMultiline();
          if (defVal) tf.setText(defVal);
          tf.addToPage(page, {
            x, y, width: w, height: h, font: thaiFont,
            borderWidth: 0.8, borderColor: lineCol, backgroundColor: PDFLib.rgb(1, 1, 1),
          });
          return tf;
        };

        const addLabeledField = (label, name, x, y, w, h, defVal, multiline) => {
          page.drawText(label, { x, y: y + h + 4, size: 10, font: thaiFont, color: dark });
          return addTF(name, x, y, w, h, defVal, multiline);
        };

        const addCB = (label, name, x, y) => {
          const cb = form.createCheckBox(name);
          cb.addToPage(page, { x, y, width: 14, height: 14, borderWidth: 1, borderColor: dark });
          page.drawText(label, { x: x + 20, y: y + 2, size: 11, font: thaiFont, color: dark });
        };

        const drawSigRow = (y, leftLbl, rightLbl, prefix) => {
          const p = prefix || 'sig';
          const colW = (W - M * 2 - 30) / 2;
          const x1 = M, x2 = M + colW + 30;
          page.drawText(leftLbl, { x: x1, y: y + 58, size: 10.5, font: thaiFont, color: dark });
          addTF(p + '_left', x1, y + 28, colW, 24, '');
          page.drawText('วันที่:', { x: x1, y: y + 6, size: 10, font: thaiFont, color: muted });
          addTF(p + '_left_date', x1 + 36, y, colW - 36, 20, todayThaiDate());

          page.drawText(rightLbl, { x: x2, y: y + 58, size: 10.5, font: thaiFont, color: dark });
          addTF(p + '_right', x2, y + 28, colW, 24, '');
          page.drawText('วันที่:', { x: x2, y: y + 6, size: 10, font: thaiFont, color: muted });
          addTF(p + '_right_date', x2 + 36, y, colW - 36, 20, todayThaiDate());
        };

        const drawItemTable = (startY, rowsCount) => {
          const cols = [
            { title: 'ลำดับ', w: 40 },
            { title: 'รายการ', w: 255 },
            { title: 'จำนวน', w: 58 },
            { title: 'ราคาต่อหน่วย', w: 78 },
            { title: 'จำนวนเงิน (บาท)', w: W - M * 2 - 431 },
          ];
          const hdrH = 24, rowH = 26;
          page.drawRectangle({ x: M, y: startY - hdrH, width: W - M * 2, height: hdrH, color: fillBg, borderColor: lineCol, borderWidth: 1 });
          let cx = M;
          for (const c of cols) {
            page.drawText(c.title, { x: cx + 5, y: startY - 16, size: 10, font: thaiFont, color: dark });
            cx += c.w;
            page.drawLine({ start: { x: cx, y: startY }, end: { x: cx, y: startY - hdrH - rowH * rowsCount }, thickness: 0.7, color: lineCol });
          }
          for (let r = 0; r < rowsCount; r++) {
            const ry = startY - hdrH - (r + 1) * rowH;
            page.drawRectangle({ x: M, y: ry, width: W - M * 2, height: rowH, borderColor: lineCol, borderWidth: 0.7 });
            let rx = M;
            addTF(`row_${r + 1}_no`, rx + 2, ry + 3, cols[0].w - 4, rowH - 6, String(r + 1)); rx += cols[0].w;
            addTF(`row_${r + 1}_desc`, rx + 2, ry + 3, cols[1].w - 4, rowH - 6, ''); rx += cols[1].w;
            addTF(`row_${r + 1}_qty`, rx + 2, ry + 3, cols[2].w - 4, rowH - 6, ''); rx += cols[2].w;
            addTF(`row_${r + 1}_unit`, rx + 2, ry + 3, cols[3].w - 4, rowH - 6, ''); rx += cols[3].w;
            addTF(`row_${r + 1}_amt`, rx + 2, ry + 3, cols[4].w - 4, rowH - 6, '');
          }
          const sumY = startY - hdrH - rowsCount * rowH - 28;
          page.drawText('รวมเป็นเงินทั้งสิ้น (บาท):', { x: W - M - 235, y: sumY + 6, size: 11, font: thaiFont, color: dark });
          addTF('grand_total', W - M - 115, sumY, 115, 22, '');
          page.drawText('ตัวอักษร:', { x: M, y: sumY + 6, size: 10, font: thaiFont, color: dark });
          addTF('total_words', M + 52, sumY, 220, 22, '');
          return sumY;
        };

        let fileSlug = tpl;
        if (tpl === 'receipt' || tpl === 'invoice') {
          const isRec = tpl === 'receipt';
          drawHeader(isRec ? 'ใบเสร็จรับเงิน' : 'ใบแจ้งหนี้ / ใบวางบิล', isRec ? 'RECEIPT' : 'INVOICE / BILLING');
          addLabeledField('เลขที่เอกสาร', 'doc_no', W - M - 170, H - 116, 170, 22, docNo || (isRec ? 'RC-' : 'INV-'));
          addLabeledField('วันที่ออกเอกสาร', 'doc_date', W - M - 170, H - 156, 170, 22, todayThaiDate());
          addLabeledField(isRec ? 'ได้รับเงินจาก (ชื่อลูกค้า/บริษัท)' : 'เรียน (ชื่อลูกค้า/บริษัท)', 'customer_name', M, H - 116, 315, 22, '');
          addLabeledField('ที่อยู่ / เลขประจำตัวผู้เสียภาษี', 'customer_addr', M, H - 176, 315, 42, '', true);
          if (!isRec) {
            addLabeledField('กำหนดชำระเงิน', 'due_date', W - M - 170, H - 196, 170, 22, '');
          }
          const afterY = drawItemTable(H - 220, 8);
          addLabeledField('หมายเหตุ / ช่องทางการชำระเงิน', 'remarks', M, afterY - 68, W - M * 2, 46, '', true);
          drawSigRow(70, isRec ? 'ผู้รับเงิน' : 'ผู้วางบิล / ผู้จัดทำ', isRec ? 'ผู้จ่ายเงิน' : 'ผู้รับวางบิล');
          fileSlug = isRec ? 'receipt-form' : 'invoice-form';
        } else if (tpl === 'leave') {
          drawHeader('ใบลา', 'LEAVE REQUEST FORM');
          addLabeledField('เลขที่เอกสาร', 'doc_no', W - M - 160, H - 116, 160, 22, docNo);
          addLabeledField('วันที่เขียนใบลา', 'write_date', M, H - 116, 170, 22, todayThaiDate());
          addLabeledField('ชื่อ-นามสกุล พนักงาน', 'emp_name', M, H - 164, 280, 24, '');
          addLabeledField('ตำแหน่ง / แผนก', 'emp_dept', M + 295, H - 164, W - M * 2 - 295, 24, '');

          page.drawText('ประเภทการลา:', { x: M, y: H - 198, size: 11, font: thaiFont, color: dark });
          addCB('ลาป่วย', 'leave_sick', M + 95, H - 202);
          addCB('ลากิจ', 'leave_personal', M + 185, H - 202);
          addCB('ลาพักร้อน', 'leave_vacation', M + 270, H - 202);
          addCB('ลาอื่นๆ', 'leave_other', M + 375, H - 202);

          addLabeledField('ตั้งแต่วันที่', 'date_from', M, H - 256, 160, 24, '');
          addLabeledField('ถึงวันที่', 'date_to', M + 175, H - 256, 160, 24, '');
          addLabeledField('รวมจำนวน (วัน)', 'total_days', M + 350, H - 256, W - M * 2 - 350, 24, '');
          addLabeledField('เหตุผลการลา', 'reason', M, H - 356, W - M * 2, 76, '', true);
          addLabeledField('เบอร์โทรศัพท์ติดต่อระหว่างลา', 'contact_phone', M, H - 404, 240, 24, '');
          addLabeledField('ผู้ปฏิบัติงานแทน (ถ้ามี)', 'backup_person', M + 255, H - 404, W - M * 2 - 255, 24, '');

          page.drawRectangle({ x: M, y: H - 510, width: W - M * 2, height: 80, color: fillBg, borderColor: lineCol, borderWidth: 1 });
          page.drawText('ความเห็นของผู้บังคับบัญชา / ผู้อนุมัติ:', { x: M + 10, y: H - 448, size: 11, font: thaiFont, color: dark });
          addCB('อนุมัติ', 'mgr_approve', M + 20, H - 472);
          addCB('ไม่อนุมัติ', 'mgr_reject', M + 120, H - 472);
          addTF('mgr_comment', M + 20, H - 502, W - M * 2 - 40, 22, '');

          drawSigRow(90, 'ลงชื่อผู้ขอลา', 'ลงชื่อผู้อนุมัติ');
          fileSlug = 'leave-request-form';
        } else if (tpl === 'job-application') {
          drawHeader('ใบสมัครงาน', 'JOB APPLICATION FORM');
          page.drawRectangle({ x: W - M - 88, y: H - 178, width: 88, height: 100, borderColor: lineCol, borderWidth: 1, color: fillBg });
          page.drawText('ติดรูปถ่าย', { x: W - M - 68, y: H - 126, size: 10, font: thaiFont, color: muted });
          page.drawText('1 - 2 นิ้ว', { x: W - M - 64, y: H - 142, size: 9, font: thaiFont, color: muted });

          addLabeledField('ตำแหน่งที่สมัคร', 'position', M, H - 116, 260, 24, '');
          addLabeledField('เงินเดือนที่คาดหวัง (บาท)', 'salary', M + 275, H - 116, 130, 24, '');
          addLabeledField('ชื่อ-นามสกุล (ไทย)', 'full_name', M, H - 164, 260, 24, '');
          addLabeledField('วัน/เดือน/ปี เกิด', 'dob', M + 275, H - 164, 130, 24, '');
          addLabeledField('เลขบัตรประชาชน', 'id_card', M, H - 212, 180, 24, '');
          addLabeledField('เบอร์โทรศัพท์', 'phone', M + 195, H - 212, 140, 24, '');
          addLabeledField('อีเมล', 'email', M + 350, H - 212, W - M * 2 - 350, 24, '');
          addLabeledField('ที่อยู่ปัจจุบัน', 'address', M, H - 278, W - M * 2, 46, '', true);

          addLabeledField('ประวัติการศึกษา (วุฒิการศึกษา / สถาบัน / สาขา / เกรดเฉลี่ย)', 'education', M, H - 372, W - M * 2, 72, '', true);
          addLabeledField('ประวัติการทำงาน (บริษัท / ตำแหน่ง / ระยะเวลา / หน้าที่รับผิดชอบ)', 'experience', M, H - 486, W - M * 2, 92, '', true);
          addLabeledField('ทักษะความสามารถพิเศษ / ภาษา / คอมพิวเตอร์', 'skills', M, H - 578, W - M * 2, 70, '', true);
          addLabeledField('บุคคลอ้างอิงที่ติดต่อได้ (ชื่อ-สกุล / ความสัมพันธ์ / โทรศัพท์)', 'reference', M, H - 646, W - M * 2, 46, '', true);

          drawSigRow(70, 'ลงชื่อผู้สมัครงาน', 'เจ้าหน้าที่ฝ่ายบุคคล (ผู้รับสมัคร)');
          fileSlug = 'job-application-form';
        } else if (tpl === 'expense') {
          drawHeader('แบบฟอร์มขออนุมัติเบิกจ่าย', 'EXPENSE REIMBURSEMENT');
          addLabeledField('เลขที่ใบเบิก', 'doc_no', W - M - 160, H - 116, 160, 22, docNo || 'EXP-');
          addLabeledField('วันที่ขอเบิก', 'req_date', W - M - 160, H - 156, 160, 22, todayThaiDate());
          addLabeledField('ชื่อผู้ขอเบิก', 'requester', M, H - 116, 325, 22, '');
          addLabeledField('แผนก / โครงการ', 'department', M, H - 156, 325, 22, '');
          addLabeledField('วัตถุประสงค์ในการเบิกจ่าย', 'purpose', M, H - 202, W - M * 2, 26, '');

          const afterY = drawItemTable(H - 224, 7);
          addLabeledField('ช่องทางรับเงิน (ชื่อธนาคาร / เลขที่บัญชี / พร้อมเพย์)', 'bank_account', M, afterY - 62, W - M * 2, 40, '', true);
          drawSigRow(75, 'ผู้ขอเบิกจ่าย', 'ผู้อนุมัติจ่ายเงิน');
          fileSlug = 'expense-approval-form';
        } else {
          // power-of-attorney
          drawHeader('หนังสือมอบอำนาจ', 'POWER OF ATTORNEY');
          addLabeledField('เขียนที่', 'written_at', M, H - 116, 260, 22, '');
          addLabeledField('วันที่', 'doc_date', W - M - 180, H - 116, 180, 22, todayThaiDate());
          addLabeledField('ข้าพเจ้า (ผู้มอบอำนาจ)', 'grantor_name', M, H - 162, 280, 24, '');
          addLabeledField('เลขบัตรประชาชนผู้มอบอำนาจ', 'grantor_id', M + 295, H - 162, W - M * 2 - 295, 24, '');
          addLabeledField('ที่อยู่ผู้มอบอำนาจ', 'grantor_addr', M, H - 216, W - M * 2, 34, '', true);

          addLabeledField('ขอมอบอำนาจให้ (ผู้รับมอบอำนาจ)', 'grantee_name', M, H - 266, 280, 24, '');
          addLabeledField('เลขบัตรประชาชนผู้รับมอบอำนาจ', 'grantee_id', M + 295, H - 266, W - M * 2 - 295, 24, '');
          addLabeledField('ที่อยู่ผู้รับมอบอำนาจ', 'grantee_addr', M, H - 320, W - M * 2, 34, '', true);

          addLabeledField('รายละเอียดและขอบเขตอำนาจที่มอบหมายให้ดำเนินการแทน', 'scope_details', M, H - 472, W - M * 2, 128, '', true);

          page.drawText('การใดที่ผู้รับมอบอำนาจได้กระทำไปภายในขอบเขตแห่งหนังสือมอบอำนาจฉบับนี้ ให้ถือเสมือนหนึ่งข้าพเจ้าได้กระทำด้วยตนเองทุกประการ', {
            x: M, y: H - 504, size: 9.5, font: thaiFont, color: muted,
          });
          drawSigRow(200, 'ลงชื่อผู้มอบอำนาจ', 'ลงชื่อผู้รับมอบอำนาจ', 'sig_party');
          drawSigRow(75, 'ลงชื่อพยานคนที่ 1', 'ลงชื่อพยานคนที่ 2', 'sig_witness');
          fileSlug = 'power-of-attorney-form';
        }

        try { form.updateFieldAppearances(thaiFont); } catch (_) {}
        const bytes = await pdfDoc.save();
        return [{ name: fileSlug + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
      },
    });
  }

  // Expose edit kit for full-page Document Workspace
  function exposeKit(PdfStudio) {
    PdfStudio._editKit = {
      PageEditor,
      openSignatureModal,
      STAMP_PRESETS,
      FONT_PROFILES,
      extractTextLines,
      createTextReplaceFromLine,
      detectLineFontStyle,
      fitFontSizeToWidth,
      sampleEdgeColor,
      loadPdfSafe,
      openPdfjsSafe,
      appendPageAnnotation,
      toPdfRgb,
      hexToRgb01,
      outName,
      todayThaiDate,
      uid,
      notify,
    };
  }

  // Bootstrap registration whether core.js loaded before or after this script
  if (window.PdfStudio) {
    exposeKit(window.PdfStudio);
    registerAll(window.PdfStudio);
  } else {
    window.addEventListener('pdfstudio:ready', function () {
      exposeKit(window.PdfStudio);
      registerAll(window.PdfStudio);
    }, { once: true });
  }
})();
