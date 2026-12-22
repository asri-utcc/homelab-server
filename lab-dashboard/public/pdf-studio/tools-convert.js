(function () {
  'use strict';

  const S = window.PdfStudio;
  if (!S) return;

  async function rasterizePdfToPdf(ctx, { dpi = 150, quality = 0.7, grayscale = false }) {
    const f = ctx.files[0];
    const pdfjsDoc = await ctx.openPdfjs(f);
    try {
      const outDoc = await ctx.PDFLib.PDFDocument.create();
      const scale = dpi / 72;

      for (let p = 1; p <= pdfjsDoc.numPages; p++) {
        if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        ctx.progress(Math.round((p / pdfjsDoc.numPages) * 90), `กำลังประมวลผลหน้า ${p}/${pdfjsDoc.numPages}...`);
        const { canvas, viewport } = await ctx.renderPage(pdfjsDoc, p, scale);

        if (grayscale) {
          const c2d = canvas.getContext('2d');
          const imgData = c2d.getImageData(0, 0, canvas.width, canvas.height);
          const d = imgData.data;
          for (let i = 0; i < d.length; i += 4) {
            const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            d[i] = d[i + 1] = d[i + 2] = g;
          }
          c2d.putImageData(imgData, 0, 0);
        }

        const jpgBlob = await ctx.canvasToBlob(canvas, 'image/jpeg', quality);
        const jpgImg = await outDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
        const ptW = viewport.width / scale;
        const ptH = viewport.height / scale;
        const page = outDoc.addPage([ptW, ptH]);
        page.drawImage(jpgImg, { x: 0, y: 0, width: ptW, height: ptH });
      }
      return outDoc.save({ useObjectStreams: true });
    } finally {
      if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
        try { pdfjsDoc.destroy(); } catch (_) {}
      }
    }
  }

  async function loadImageElement(file) {
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => rej(new Error('ไม่สามารถอ่านรูปภาพ ' + file.name));
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /* ==================== COMPRESS GROUP ==================== */
  S.registerTool({
    id: 'compress',
    group: 'compress',
    label: 'บีบอัด PDF',
    desc: 'ลดขนาดไฟล์ PDF ให้เล็กลงพร้อมแสดงเปอร์เซ็นต์ที่ประหยัดได้',
    icon: '🗜️',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'level',
        label: 'ระดับการบีบอัด',
        type: 'select',
        default: 'balanced',
        choices: [
          { value: 'lossless', label: 'ไม่เสียความคมชัด (จัดโครงสร้าง + ลบ Metadata)' },
          { value: 'balanced', label: 'สมดุล (150 DPI · แนะนำ)' },
          { value: 'strong', label: 'บีบอัดสูงสุด (96 DPI · ไฟล์เล็กสุด)' },
        ],
      },
      { key: 'useWorker', label: 'ส่งเครื่องลูกข่าย (Ghostscript คุณภาพสูง)', type: 'checkbox', default: false },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      if (ctx.opts.useWorker) {
        const gsLevel = ctx.opts.level === 'strong' ? 'screen' : (ctx.opts.level === 'lossless' ? 'printer' : 'ebook');
        return ctx.worker.convert(f, 'compress-max', { level: gsLevel });
      }

      let bytes;
      if (ctx.opts.level === 'lossless') {
        ctx.progress(40, 'กำลังจัดโครงสร้างไฟล์ใหม่...');
        const doc = await ctx.loadPdf(f);
        doc.setTitle('');
        doc.setAuthor('');
        doc.setSubject('');
        doc.setKeywords([]);
        doc.setProducer('');
        doc.setCreator('');
        bytes = await doc.save({ useObjectStreams: true });
      } else if (ctx.opts.level === 'strong') {
        bytes = await rasterizePdfToPdf(ctx, { dpi: 96, quality: 0.5 });
      } else {
        bytes = await rasterizePdfToPdf(ctx, { dpi: 150, quality: 0.7 });
      }

      return [{
        name: `${ctx.utils.baseName(f.name)}_compressed.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  S.registerTool({
    id: 'grayscale',
    group: 'compress',
    label: 'แปลง PDF เป็นขาวดำ',
    desc: 'เปลี่ยนเอกสารสีให้เป็นโทนสีเทาเพื่อประหยัดหมึกและลดขนาดไฟล์',
    icon: '⬛',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      { key: 'dpi', label: 'ความละเอียด (DPI)', type: 'number', default: 150, min: 72, max: 300 },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const bytes = await rasterizePdfToPdf(ctx, {
        dpi: parseInt(ctx.opts.dpi, 10) || 150,
        quality: 0.75,
        grayscale: true,
      });
      return [{
        name: `${ctx.utils.baseName(f.name)}_grayscale.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* ==================== OCR & SCAN GROUP ==================== */
  S.registerTool({
    id: 'ocr-searchable',
    group: 'ocr',
    label: 'OCR (ทำให้ PDF ค้นหาข้อความได้)',
    desc: 'ตรวจจับข้อความไทย+อังกฤษจากเอกสารสแกนและฝังชั้นข้อความที่คัดลอกได้',
    icon: '🔍',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'lang',
        label: 'ภาษาในเอกสาร',
        type: 'select',
        default: 'tha+eng',
        choices: [
          { value: 'tha+eng', label: 'ไทย + อังกฤษ (แนะนำ)' },
          { value: 'tha', label: 'ภาษาไทยเท่านั้น' },
          { value: 'eng', label: 'ภาษาอังกฤษเท่านั้น' },
        ],
      },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const pdfjsDoc = await ctx.openPdfjs(f);
      try {
        const outDoc = await ctx.PDFLib.PDFDocument.create();
        const font = await ctx.embedThaiFont(outDoc);
        const scale = 2.0;

        for (let p = 1; p <= pdfjsDoc.numPages; p++) {
          if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const basePct = Math.round(((p - 1) / pdfjsDoc.numPages) * 90);
          ctx.progress(basePct, `กำลังทำ OCR หน้า ${p}/${pdfjsDoc.numPages}...`);

          const { canvas, viewport } = await ctx.renderPage(pdfjsDoc, p, scale);
          const jpgBlob = await ctx.canvasToBlob(canvas, 'image/jpeg', 0.85);
          const jpgImg = await outDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));

          const ptW = viewport.width / scale;
          const ptH = viewport.height / scale;
          const page = outDoc.addPage([ptW, ptH]);
          page.drawImage(jpgImg, { x: 0, y: 0, width: ptW, height: ptH });

          const data = await ctx.ocr(canvas, ctx.opts.lang || 'tha+eng', (pct) => {
            ctx.progress(basePct + Math.round((pct / 100) * (90 / pdfjsDoc.numPages)), `OCR หน้า ${p}/${pdfjsDoc.numPages} (${pct}%)`);
          });

          for (const word of (data.words || [])) {
            const text = (word.text || '').trim();
            if (!text || !word.bbox) continue;
            const x = word.bbox.x0 / scale;
            const h = Math.max(6, (word.bbox.y1 - word.bbox.y0) / scale);
            const y = ptH - (word.bbox.y1 / scale);
            try {
              page.drawText(text, { x, y, size: h * 0.85, font, opacity: 0 });
            } catch {
              // Skip unencodable glyphs gracefully
            }
          }
        }

        const bytes = await outDoc.save();
        return [{
          name: `${ctx.utils.baseName(f.name)}_ocr.pdf`,
          blob: new Blob([bytes], { type: 'application/pdf' }),
        }];
      } finally {
        if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
          try { pdfjsDoc.destroy(); } catch (_) {}
        }
      }
    },
  });

  S.registerTool({
    id: 'image-to-text',
    group: 'ocr',
    label: 'ข้อความจากรูปภาพ (OCR)',
    desc: 'แยกข้อความภาษาไทยและอังกฤษจากรูปภาพหรือ PDF สแกนเป็นไฟล์ .txt',
    icon: '🔤',
    accept: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      {
        key: 'lang',
        label: 'ภาษาที่ต้องการอ่าน',
        type: 'select',
        default: 'tha+eng',
        choices: [
          { value: 'tha+eng', label: 'ไทย + อังกฤษ' },
          { value: 'tha', label: 'ภาษาไทย' },
          { value: 'eng', label: 'ภาษาอังกฤษ' },
        ],
      },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const ext = ctx.utils.extOf(f.name);
      const chunks = [];

      if (ext === 'pdf') {
        const pdfjsDoc = await ctx.openPdfjs(f);
        try {
          for (let p = 1; p <= pdfjsDoc.numPages; p++) {
            if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            ctx.progress(Math.round((p / pdfjsDoc.numPages) * 90), `กำลังอ่านหน้า ${p}/${pdfjsDoc.numPages}...`);
            const { canvas } = await ctx.renderPage(pdfjsDoc, p, 2.0);
            const data = await ctx.ocr(canvas, ctx.opts.lang || 'tha+eng');
            chunks.push(`--- หน้า ${p} ---\n${(data.text || '').trim()}`);
          }
        } finally {
          if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
            try { pdfjsDoc.destroy(); } catch (_) {}
          }
        }
      } else {
        ctx.progress(20, 'กำลังวิเคราะห์รูปภาพ...');
        const data = await ctx.ocr(f, ctx.opts.lang || 'tha+eng', (pct) => {
          ctx.progress(20 + Math.round(pct * 0.75), `กำลังอ่านข้อความ (${pct}%)`);
        });
        chunks.push((data.text || '').trim());
      }

      return [{
        name: `${ctx.utils.baseName(f.name)}.txt`,
        blob: new Blob([chunks.join('\n\n')], { type: 'text/plain;charset=utf-8' }),
      }];
    },
  });

  S.registerTool({
    id: 'pdf-to-text',
    group: 'ocr',
    label: 'แยกข้อความจาก PDF',
    desc: 'ดึงข้อความทั้งหมดในไฟล์ PDF ออกมาเป็นไฟล์ .txt อย่างรวดเร็ว',
    icon: '📄',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [],
    async run(ctx) {
      const f = ctx.files[0];
      const pdfjsDoc = await ctx.openPdfjs(f);
      try {
        const out = [];
        for (let p = 1; p <= pdfjsDoc.numPages; p++) {
          ctx.progress(Math.round((p / pdfjsDoc.numPages) * 95), `กำลังดึงข้อความหน้า ${p}/${pdfjsDoc.numPages}...`);
          const page = await pdfjsDoc.getPage(p);
          const tc = await page.getTextContent();
          const line = tc.items.map((it) => it.str).join(' ');
          out.push(`--- หน้า ${p} ---\n${line}`);
        }
        return [{
          name: `${ctx.utils.baseName(f.name)}.txt`,
          blob: new Blob([out.join('\n\n')], { type: 'text/plain;charset=utf-8' }),
        }];
      } finally {
        if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
          try { pdfjsDoc.destroy(); } catch (_) {}
        }
      }
    },
  });

  S.registerTool({
    id: 'scan-enhance',
    group: 'ocr',
    label: 'ปรับปรุงเอกสารสแกน',
    desc: 'ปรับภาพสแกนหรือ PDF ให้คมชัดขึ้น (ขาวดำ/เพิ่มความต่างสี)',
    icon: '✨',
    accept: ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
    multiple: true,
    engine: 'browser',
    options: [
      { key: 'contrast', label: 'ความคมชัด (Contrast)', type: 'range', default: 40, min: 0, max: 100, step: 5 },
      { key: 'bwThreshold', label: 'แปลงเป็นขาวดำคมชัด (Threshold)', type: 'checkbox', default: false },
    ],
    async run(ctx) {
      const outDoc = await ctx.PDFLib.PDFDocument.create();
      const contrast = Number(ctx.opts.contrast ?? 40);
      const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
      const doThresh = !!ctx.opts.bwThreshold;

      function enhanceCanvas(canvas) {
        const c2d = canvas.getContext('2d');
        const imgData = c2d.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          g = factor * (g - 128) + 128;
          g = Math.max(0, Math.min(255, g));
          if (doThresh) g = g > 145 ? 255 : 0;
          d[i] = d[i + 1] = d[i + 2] = g;
        }
        c2d.putImageData(imgData, 0, 0);
      }

      for (const f of ctx.files) {
        const ext = ctx.utils.extOf(f.name);
        if (ext === 'pdf') {
          const pdfjsDoc = await ctx.openPdfjs(f);
          try {
            const scale = 2.0;
            for (let p = 1; p <= pdfjsDoc.numPages; p++) {
              if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
              const { canvas, viewport } = await ctx.renderPage(pdfjsDoc, p, scale);
              enhanceCanvas(canvas);
              const blob = await ctx.canvasToBlob(canvas, 'image/jpeg', 0.85);
              const img = await outDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
              const ptW = viewport.width / scale;
              const ptH = viewport.height / scale;
              const page = outDoc.addPage([ptW, ptH]);
              page.drawImage(img, { x: 0, y: 0, width: ptW, height: ptH });
            }
          } finally {
            if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
              try { pdfjsDoc.destroy(); } catch (_) {}
            }
          }
        } else {
          const imgEl = await loadImageElement(f);
          const c = document.createElement('canvas');
          c.width = imgEl.naturalWidth || imgEl.width;
          c.height = imgEl.naturalHeight || imgEl.height;
          const c2d = c.getContext('2d');
          c2d.fillStyle = '#ffffff';
          c2d.fillRect(0, 0, c.width, c.height);
          c2d.drawImage(imgEl, 0, 0);
          enhanceCanvas(c);
          const blob = await ctx.canvasToBlob(c, 'image/jpeg', 0.85);
          const img = await outDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          const page = outDoc.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }
      }

      const bytes = await outDoc.save();
      return [{
        name: `${ctx.utils.baseName(ctx.files[0].name)}_enhanced.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  /* ==================== CONVERT GROUP (BROWSER) ==================== */
  function registerPdfToImage(id, label, mime, ext) {
    S.registerTool({
      id,
      group: 'convert',
      label,
      desc: `แปลงทุกหน้าของไฟล์ PDF เป็นรูปภาพ ${ext.toUpperCase()}`,
      icon: '🖼️',
      accept: ['pdf'],
      multiple: false,
      engine: 'browser',
      options: [
        {
          key: 'dpi',
          label: 'ความละเอียด (DPI)',
          type: 'select',
          default: '150',
          choices: [
            { value: '96', label: '96 DPI (เว็บ/ส่งไว)' },
            { value: '150', label: '150 DPI (มาตรฐาน)' },
            { value: '300', label: '300 DPI (คมชัดสำหรับพิมพ์)' },
          ],
        },
      ],
      async run(ctx) {
        const f = ctx.files[0];
        const pdfjsDoc = await ctx.openPdfjs(f);
        try {
          const scale = (parseInt(ctx.opts.dpi, 10) || 150) / 72;
          const base = ctx.utils.baseName(f.name);
          const outputs = [];
          for (let p = 1; p <= pdfjsDoc.numPages; p++) {
            if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            ctx.progress(Math.round((p / pdfjsDoc.numPages) * 95), `กำลังแปลงหน้า ${p}/${pdfjsDoc.numPages}...`);
            const { canvas } = await ctx.renderPage(pdfjsDoc, p, scale);
            const blob = await ctx.canvasToBlob(canvas, mime, 0.9);
            outputs.push({ name: `${base}_page${p}.${ext}`, blob });
          }
          return outputs;
        } finally {
          if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
            try { pdfjsDoc.destroy(); } catch (_) {}
          }
        }
      },
    });
  }

  registerPdfToImage('pdf-to-jpg', 'PDF เป็น JPG', 'image/jpeg', 'jpg');
  registerPdfToImage('pdf-to-png', 'PDF เป็น PNG', 'image/png', 'png');

  S.registerTool({
    id: 'images-to-pdf',
    group: 'convert',
    label: 'รูปภาพเป็น PDF',
    desc: 'รวมรูปภาพ JPG, PNG, WebP, GIF, BMP เป็นไฟล์ PDF เดียว',
    icon: '🏞️',
    accept: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'],
    multiple: true,
    engine: 'browser',
    options: [
      {
        key: 'pageSize',
        label: 'ขนาดหน้า',
        type: 'select',
        default: 'fit',
        choices: [
          { value: 'fit', label: 'พอดีกับขนาดรูปภาพ' },
          { value: 'A4', label: 'A4 แนวตั้ง' },
          { value: 'Letter', label: 'Letter' },
        ],
      },
      { key: 'margin', label: 'ขอบกระดาษ (pt)', type: 'number', default: 12, min: 0, max: 100 },
    ],
    async run(ctx) {
      const outDoc = await ctx.PDFLib.PDFDocument.create();
      const margin = parseInt(ctx.opts.margin, 10) || 0;

      for (let i = 0; i < ctx.files.length; i++) {
        if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const f = ctx.files[i];
        ctx.progress(Math.round(((i + 1) / ctx.files.length) * 90), `กำลังเพิ่ม ${f.name}...`);
        const imgEl = await loadImageElement(f);
        const c = document.createElement('canvas');
        c.width = imgEl.naturalWidth || imgEl.width;
        c.height = imgEl.naturalHeight || imgEl.height;
        const c2d = c.getContext('2d');
        c2d.fillStyle = '#ffffff';
        c2d.fillRect(0, 0, c.width, c.height);
        c2d.drawImage(imgEl, 0, 0);
        const blob = await ctx.canvasToBlob(c, 'image/jpeg', 0.9);
        const embedded = await outDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));

        if (ctx.opts.pageSize === 'fit') {
          const page = outDoc.addPage([embedded.width + margin * 2, embedded.height + margin * 2]);
          page.drawImage(embedded, { x: margin, y: margin, width: embedded.width, height: embedded.height });
        } else {
          const [pw, ph] = ctx.PDFLib.PageSizes[ctx.opts.pageSize] || ctx.PDFLib.PageSizes.A4;
          const page = outDoc.addPage([pw, ph]);
          const maxW = Math.max(10, pw - margin * 2);
          const maxH = Math.max(10, ph - margin * 2);
          const scale = Math.min(maxW / embedded.width, maxH / embedded.height);
          const dw = embedded.width * scale;
          const dh = embedded.height * scale;
          page.drawImage(embedded, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
        }
      }

      const bytes = await outDoc.save();
      return [{
        name: `${ctx.utils.baseName(ctx.files[0].name)}.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  S.registerTool({
    id: 'txt-to-pdf',
    group: 'convert',
    label: 'TXT เป็น PDF',
    desc: 'แปลงไฟล์ข้อความ (.txt) เป็น PDF พร้อมรองรับภาษาไทย',
    icon: '📃',
    accept: ['txt', 'md', 'csv', 'log'],
    multiple: false,
    engine: 'browser',
    options: [
      { key: 'fontSize', label: 'ขนาดตัวอักษร', type: 'number', default: 12, min: 8, max: 32 },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const text = await f.text();
      const doc = await ctx.PDFLib.PDFDocument.create();
      const font = await ctx.embedThaiFont(doc);
      const size = parseInt(ctx.opts.fontSize, 10) || 12;
      const [pw, ph] = ctx.PDFLib.PageSizes.A4;
      const margin = 42;
      const maxWidth = pw - margin * 2;
      const lineHeight = size * 1.45;

      const lines = [];
      const sanitizeLine = (s) => {
        const normalized = s.replace(/\t/g, '    ').replace(/[\u200B-\u200D\uFEFF\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
        let safe = '';
        for (const ch of Array.from(normalized)) {
          try {
            font.widthOfTextAtSize(ch, size);
            safe += ch;
          } catch {
            safe += ' ';
          }
        }
        return safe;
      };
      for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
        const cleanLine = sanitizeLine(rawLine);
        if (!cleanLine) { lines.push(''); continue; }
        let cur = '';
        for (const ch of Array.from(cleanLine)) {
          const test = cur + ch;
          if (font.widthOfTextAtSize(test, size) > maxWidth && cur) {
            lines.push(cur);
            cur = ch;
          } else {
            cur = test;
          }
        }
        if (cur) lines.push(cur);
      }

      let page = doc.addPage([pw, ph]);
      let y = ph - margin - size;
      for (const line of lines) {
        if (y < margin) {
          page = doc.addPage([pw, ph]);
          y = ph - margin - size;
        }
        if (line) page.drawText(line, { x: margin, y, size, font });
        y -= lineHeight;
      }

      const bytes = await doc.save();
      return [{
        name: `${ctx.utils.baseName(f.name)}.pdf`,
        blob: new Blob([bytes], { type: 'application/pdf' }),
      }];
    },
  });

  S.registerTool({
    id: 'pdf-to-html',
    group: 'convert',
    label: 'PDF เป็น HTML',
    desc: 'แปลง PDF เป็นหน้าเว็บ HTML (เลือกฝังรูปภาพหรือข้อความได้)',
    icon: '🌐',
    accept: ['pdf'],
    multiple: false,
    engine: 'browser',
    options: [
      { key: 'includeImages', label: 'ฝังภาพแต่ละหน้าลงใน HTML', type: 'checkbox', default: true },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const pdfjsDoc = await ctx.openPdfjs(f);
      try {
        const parts = [
          '<!doctype html><html lang="th"><head><meta charset="utf-8">',
          `<title>${ctx.utils.escapeHtml(f.name)}</title>`,
          '<style>body{font-family:sans-serif;max-width:900px;margin:24px auto;padding:0 16px;background:#f5f5f5}.page{background:#fff;padding:20px;margin-bottom:20px;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,.1)}img{max-width:100%;height:auto;display:block;margin-bottom:12px}pre{white-space:pre-wrap;font-family:inherit;line-height:1.6}</style>',
          '</head><body>',
        ];

        for (let p = 1; p <= pdfjsDoc.numPages; p++) {
          if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
          ctx.progress(Math.round((p / pdfjsDoc.numPages) * 95), `กำลังแปลงหน้า ${p}/${pdfjsDoc.numPages}...`);
          const page = await pdfjsDoc.getPage(p);
          const tc = await page.getTextContent();
          const text = tc.items.map((it) => it.str).join(' ');
          let imgTag = '';
          if (ctx.opts.includeImages) {
            const { canvas } = await ctx.renderPage(pdfjsDoc, p, 1.3);
            imgTag = `<img src="${canvas.toDataURL('image/jpeg', 0.82)}" alt="Page ${p}" />`;
          }
          parts.push(`<section class="page"><h3>หน้า ${p}</h3>${imgTag}<pre>${ctx.utils.escapeHtml(text)}</pre></section>`);
        }
        parts.push('</body></html>');

        return [{
          name: `${ctx.utils.baseName(f.name)}.html`,
          blob: new Blob([parts.join('\n')], { type: 'text/html;charset=utf-8' }),
        }];
      } finally {
        if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
          try { pdfjsDoc.destroy(); } catch (_) {}
        }
      }
    },
  });

  /* ==================== CONVERT GROUP (WORKER) ==================== */
  function registerWorkerTool({ id, label, desc, icon, accept, op, options }) {
    S.registerTool({
      id,
      group: 'convert',
      label,
      desc,
      icon,
      accept,
      multiple: false,
      engine: 'worker',
      options: options || [],
      async run(ctx) {
        return ctx.worker.convert(ctx.files[0], op, ctx.opts);
      },
    });
  }

  registerWorkerTool({
    id: 'word-to-pdf',
    label: 'Word เป็น PDF',
    desc: 'แปลงไฟล์ DOC, DOCX, ODT, RTF เป็น PDF ผ่านเครื่องลูกข่าย',
    icon: '📘',
    accept: ['doc', 'docx', 'odt', 'rtf'],
    op: 'office2pdf',
  });

  registerWorkerTool({
    id: 'excel-to-pdf',
    label: 'Excel เป็น PDF',
    desc: 'แปลงไฟล์ XLS, XLSX, ODS, CSV เป็น PDF ผ่านเครื่องลูกข่าย',
    icon: '📗',
    accept: ['xls', 'xlsx', 'ods', 'csv'],
    op: 'office2pdf',
  });

  registerWorkerTool({
    id: 'ppt-to-pdf',
    label: 'PowerPoint เป็น PDF',
    desc: 'แปลงไฟล์ PPT, PPTX, ODP เป็น PDF ผ่านเครื่องลูกข่าย',
    icon: '📙',
    accept: ['ppt', 'pptx', 'odp'],
    op: 'office2pdf',
  });

  registerWorkerTool({
    id: 'pdf-to-word',
    label: 'PDF เป็น Word',
    desc: 'แปลงไฟล์ PDF เป็นเอกสาร Word (.docx) ที่แก้ไขได้',
    icon: '📝',
    accept: ['pdf'],
    op: 'pdf2docx',
  });

  registerWorkerTool({
    id: 'pdf-to-excel',
    label: 'PDF เป็น Excel',
    desc: 'ดึงตารางจาก PDF เป็นสเปรดชีต Excel (.xlsx)',
    icon: '📊',
    accept: ['pdf'],
    op: 'pdf2xlsx',
  });

  registerWorkerTool({
    id: 'pdf-to-ppt',
    label: 'PDF เป็น PowerPoint',
    desc: 'แปลงหน้า PDF เป็นสไลด์ PowerPoint (.pptx)',
    icon: '📽️',
    accept: ['pdf'],
    op: 'pdf2pptx',
  });

  registerWorkerTool({
    id: 'pdf-to-epub',
    label: 'PDF เป็น EPUB',
    desc: 'แปลงไฟล์ PDF เป็นหนังสืออิเล็กทรอนิกส์ EPUB',
    icon: '📖',
    accept: ['pdf'],
    op: 'pdf2epub',
  });

  registerWorkerTool({
    id: 'epub-to-pdf',
    label: 'EPUB เป็น PDF',
    desc: 'แปลงไฟล์ EPUB เป็นเอกสาร PDF',
    icon: '📚',
    accept: ['epub'],
    op: 'epub2pdf',
  });

  registerWorkerTool({
    id: 'pdf-to-svg',
    label: 'PDF เป็น SVG',
    desc: 'แปลงหน้า PDF เป็นภาพเวกเตอร์ SVG คมชัดทุกขนาด',
    icon: '✒️',
    accept: ['pdf'],
    op: 'pdf2svg',
  });

  registerWorkerTool({
    id: 'dxf-to-pdf',
    label: 'DXF เป็น PDF',
    desc: 'แปลงแบบแปลน CAD (.dxf) เป็น PDF',
    icon: '📐',
    accept: ['dxf'],
    op: 'dxf2pdf',
  });

  registerWorkerTool({
    id: 'dwg-to-pdf',
    label: 'DWG เป็น PDF',
    desc: 'แปลงไฟล์ AutoCAD (.dwg) เป็น PDF (ต้องมี ODA File Converter บนเครื่องลูกข่าย — หากไม่มีแนะนำแปลงเป็น DXF ก่อน)',
    icon: '🏗️',
    accept: ['dwg'],
    op: 'dwg2pdf',
  });

  registerWorkerTool({
    id: 'pdf-to-pdfa',
    label: 'PDF เป็น PDF/A',
    desc: 'แปลงเอกสารเป็นมาตรฐาน PDF/A สำหรับจัดเก็บระยะยาว',
    icon: '🏛️',
    accept: ['pdf'],
    op: 'pdf2pdfa',
  });

  registerWorkerTool({
    id: 'repair-pdf',
    label: 'ซ่อมแซมไฟล์ PDF',
    desc: 'กู้คืนและซ่อมแซมโครงสร้างไฟล์ PDF ที่เสียหายหรือเปิดไม่ได้',
    icon: '🔧',
    accept: ['pdf'],
    op: 'repair',
  });
})();
