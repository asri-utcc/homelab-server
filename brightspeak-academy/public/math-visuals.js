'use strict';
// Pictures for math boards (Concrete → Pictorial → Abstract). Pure SVG/HTML — no external images.
// Every visual is drawn from server-generated numbers; nothing here computes an answer.
window.BrightSpeakMathVisuals = (function () {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, lo = 0, hi = 1e9) => Math.max(lo, Math.min(hi, Number(v) || 0));
  const PALETTE = ['#f97316', '#3b82f6', '#22c55e', '#a855f7', '#ef4444', '#eab308'];
  const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
  const toThai = (s) => String(s).replace(/\d/g, (d) => THAI_DIGITS[d]);

  function emojiRow(em, n, cls = '') {
    return Array.from({ length: num(n, 0, 60) }, () => `<span class="mv-em ${cls}">${esc(em)}</span>`).join('');
  }

  function polygonPoints(sides, cx, cy, rad, rot = -Math.PI / 2) {
    return Array.from({ length: sides }, (_, i) => {
      const a = rot + (i * 2 * Math.PI) / sides;
      return `${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
  }

  function shapeSvg(shape, size = 90, color = '#6366f1') {
    const s = size; const c = s / 2;
    const fill = `fill="${color}" fill-opacity="0.85" stroke="#312e81" stroke-width="3"`;
    const body = {
      circle: `<circle cx="${c}" cy="${c}" r="${c - 6}" ${fill}/>`,
      oval: `<ellipse cx="${c}" cy="${c}" rx="${c - 6}" ry="${c * 0.55}" ${fill}/>`,
      triangle: `<polygon points="${polygonPoints(3, c, c + 6, c - 6)}" ${fill}/>`,
      square: `<rect x="10" y="10" width="${s - 20}" height="${s - 20}" ${fill}/>`,
      rectangle: `<rect x="4" y="${s * 0.25}" width="${s - 8}" height="${s * 0.5}" ${fill}/>`,
      pentagon: `<polygon points="${polygonPoints(5, c, c + 3, c - 6)}" ${fill}/>`,
      hexagon: `<polygon points="${polygonPoints(6, c, c, c - 6, 0)}" ${fill}/>`,
      heart: `<path d="M${c} ${s - 10} C ${s * 0.05} ${s * 0.55}, ${s * 0.1} ${s * 0.12}, ${c} ${s * 0.32} C ${s * 0.9} ${s * 0.12}, ${s * 0.95} ${s * 0.55}, ${c} ${s - 10} Z" ${fill}/>`
    }[shape] || `<circle cx="${c}" cy="${c}" r="${c - 6}" ${fill}/>`;
    return `<svg class="mv-shape" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}" aria-hidden="true">${body}</svg>`;
  }

  function tenFrame(filled, em) {
    const frames = Math.max(1, Math.ceil(num(filled, 0, 100) / 10));
    let html = '';
    for (let f = 0; f < frames; f += 1) {
      html += '<div class="mv-tenframe">';
      for (let i = 0; i < 10; i += 1) {
        const on = f * 10 + i < filled;
        html += `<div class="mv-cell ${on ? 'on' : ''}">${on ? esc(em || '🔴') : ''}</div>`;
      }
      html += '</div>';
    }
    return `<div class="mv-tenframes">${html}</div>`;
  }

  function blocks(v) {
    const hund = Array.from({ length: num(v.hundreds, 0, 9) }, () => '<div class="mv-hund"></div>').join('');
    const tens = Array.from({ length: num(v.tens, 0, 9) }, () => '<div class="mv-ten"></div>').join('');
    const ones = Array.from({ length: num(v.ones, 0, 9) }, () => '<div class="mv-one"></div>').join('');
    const group = (h, t, o) => `<div class="mv-blocks">${h}${t}<div class="mv-ones">${o}</div></div>`;
    let html = group(hund, tens, ones);
    if (v.plusTens !== undefined) {
      const t2 = Array.from({ length: num(v.plusTens, 0, 9) }, () => '<div class="mv-ten alt"></div>').join('');
      const o2 = Array.from({ length: num(v.plusOnes, 0, 9) }, () => '<div class="mv-one alt"></div>').join('');
      html += `<div class="mv-op">+</div>${group('', t2, o2)}`;
    }
    return `<div class="mv-row center">${html}</div><div class="mv-legend">▮ แท่งสิบ = 10 · ▪ ก้อนหน่วย = 1${v.hundreds ? ' · ▦ แผ่นร้อย = 100' : ''}</div>`;
  }

  function numberLine(v) {
    const from = num(v.from, -1000, 1000); const to = num(v.to, from + 1, from + 20);
    const W = 460; const pad = 24; const step = (W - pad * 2) / (to - from);
    let ticks = '';
    for (let x = from; x <= to; x += 1) {
      const px = pad + (x - from) * step;
      const hidden = v.hide === x;
      ticks += `<line x1="${px}" y1="30" x2="${px}" y2="44" stroke="#334155" stroke-width="2"/>`;
      ticks += hidden
        ? `<rect x="${px - 13}" y="50" width="26" height="24" rx="6" fill="#fde68a" stroke="#f59e0b"/><text x="${px}" y="67" text-anchor="middle" font-size="16" font-weight="700">?</text>`
        : `<text x="${px}" y="68" text-anchor="middle" font-size="16" font-weight="700" fill="#1e293b">${x}</text>`;
    }
    return `<svg class="mv-svg" viewBox="0 0 ${W} 84"><line x1="${pad - 10}" y1="37" x2="${W - pad + 10}" y2="37" stroke="#334155" stroke-width="3"/>${ticks}</svg>`;
  }

  function ruler(v) {
    const cm = num(v.cm, 1, 15); const W = 480; const unit = (W - 30) / 15;
    let ticks = '';
    for (let i = 0; i <= 15; i += 1) {
      const x = 15 + i * unit;
      ticks += `<line x1="${x}" y1="70" x2="${x}" y2="52" stroke="#78350f" stroke-width="2"/><text x="${x}" y="90" text-anchor="middle" font-size="12" fill="#78350f">${i}</text>`;
      if (i < 15) ticks += `<line x1="${x + unit / 2}" y1="70" x2="${x + unit / 2}" y2="60" stroke="#78350f" stroke-width="1"/>`;
    }
    const len = cm * unit;
    return `<svg class="mv-svg" viewBox="0 0 ${W} 100">
      <rect x="15" y="22" width="${len}" height="22" rx="10" fill="#fbbf24" stroke="#b45309" stroke-width="2"/>
      <text x="${15 + len / 2}" y="40" text-anchor="middle" font-size="18">${esc(v.em || '✏️')}</text>
      <rect x="6" y="50" width="${W - 12}" height="46" rx="6" fill="#fef3c7" stroke="#d97706"/>${ticks}</svg>`;
  }

  function clock(v) {
    const h = num(v.h, 1, 12); const m = num(v.m, 0, 59);
    const minA = (m / 60) * 2 * Math.PI - Math.PI / 2; const hourA = ((h % 12) / 12 + m / 720) * 2 * Math.PI - Math.PI / 2;
    let nums = '';
    for (let i = 1; i <= 12; i += 1) {
      const a = (i / 12) * 2 * Math.PI - Math.PI / 2;
      nums += `<text x="${100 + 72 * Math.cos(a)}" y="${106 + 72 * Math.sin(a)}" text-anchor="middle" font-size="18" font-weight="700" fill="#1e293b">${i}</text>`;
    }
    let mins = '';
    for (let i = 0; i < 60; i += 1) {
      const a = (i / 60) * 2 * Math.PI; const r1 = i % 5 ? 86 : 82;
      mins += `<line x1="${100 + r1 * Math.cos(a)}" y1="${100 + r1 * Math.sin(a)}" x2="${100 + 90 * Math.cos(a)}" y2="${100 + 90 * Math.sin(a)}" stroke="#64748b" stroke-width="${i % 5 ? 1 : 2.5}"/>`;
    }
    return `<svg class="mv-svg mv-clock" viewBox="0 0 200 200">
      <circle cx="100" cy="100" r="94" fill="#fff" stroke="#4f46e5" stroke-width="6"/>${mins}${nums}
      <line x1="100" y1="100" x2="${100 + 46 * Math.cos(hourA)}" y2="${100 + 46 * Math.sin(hourA)}" stroke="#1e293b" stroke-width="8" stroke-linecap="round"/>
      <line x1="100" y1="100" x2="${100 + 74 * Math.cos(minA)}" y2="${100 + 74 * Math.sin(minA)}" stroke="#ef4444" stroke-width="5" stroke-linecap="round"/>
      <circle cx="100" cy="100" r="6" fill="#1e293b"/></svg>
      <div class="mv-legend">เข็มสั้นสีดำ = ชั่วโมง · เข็มยาวสีแดง = นาที</div>`;
  }

  function fractionSvg(parts, shaded, style = 'pie', size = 130) {
    const p = num(parts, 1, 24); const sh = num(shaded, 0, p);
    if (style === 'bar') {
      const W = 260; const w = W / p;
      return `<svg class="mv-svg mv-frac" viewBox="0 0 ${W + 4} 50" style="max-width:${W + 4}px">${Array.from({ length: p }, (_, i) => `<rect x="${2 + i * w}" y="4" width="${w}" height="42" fill="${i < sh ? '#f97316' : '#fff7ed'}" stroke="#9a3412" stroke-width="2"/>`).join('')}</svg>`;
    }
    const c = size / 2; const rr = c - 6;
    if (p === 1) return `<svg class="mv-svg mv-frac" viewBox="0 0 ${size} ${size}" style="max-width:${size}px"><circle cx="${c}" cy="${c}" r="${rr}" fill="${sh ? '#f97316' : '#fff7ed'}" stroke="#9a3412" stroke-width="2"/></svg>`;
    let slices = '';
    for (let i = 0; i < p; i += 1) {
      const a0 = (i / p) * 2 * Math.PI - Math.PI / 2; const a1 = ((i + 1) / p) * 2 * Math.PI - Math.PI / 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      slices += `<path d="M${c} ${c} L${c + rr * Math.cos(a0)} ${c + rr * Math.sin(a0)} A${rr} ${rr} 0 ${large} 1 ${c + rr * Math.cos(a1)} ${c + rr * Math.sin(a1)} Z" fill="${i < sh ? '#f97316' : '#fff7ed'}" stroke="#9a3412" stroke-width="2"/>`;
    }
    return `<svg class="mv-svg mv-frac" viewBox="0 0 ${size} ${size}" style="max-width:${size}px">${slices}</svg>`;
  }

  const COIN_STYLE = { 1: ['#cbd5e1', '#475569'], 2: ['#fde047', '#a16207'], 5: ['#e2e8f0', '#334155'], 10: ['#fbbf24', '#92400e'] };
  const NOTE_STYLE = { 20: '#86efac', 50: '#93c5fd', 100: '#fca5a5', 500: '#c4b5fd', 1000: '#d6d3d1' };
  function coins(items) {
    return `<div class="mv-row center wrap">${(items || []).slice(0, 12).map((v) => {
      const val = Number(v);
      if (NOTE_STYLE[val]) return `<div class="mv-note" style="background:${NOTE_STYLE[val]}">฿${val}</div>`;
      const [bg, fg] = COIN_STYLE[val] || ['#e5e7eb', '#111'];
      return `<div class="mv-coin" style="background:${bg};color:${fg}">${val}</div>`;
    }).join('')}</div><div class="mv-legend">เหรียญและธนบัตรไทย (บาท)</div>`;
  }

  function barChart(bars, unit, line = false) {
    const max = Math.max(...bars.map((b) => num(b.value)), 1);
    const top = Math.ceil(max / 5) * 5 + 5;
    const W = 420; const H = 220; const left = 40; const base = 190; const plotH = 170;
    const bw = (W - left - 10) / bars.length;
    let grid = '';
    for (let y = 0; y <= top; y += 5) {
      const py = base - (y / top) * plotH;
      if (y % (top > 60 ? 10 : 5) === 0) grid += `<line x1="${left}" y1="${py}" x2="${W - 5}" y2="${py}" stroke="#e2e8f0"/><text x="${left - 6}" y="${py + 4}" text-anchor="end" font-size="11" fill="#475569">${y}</text>`;
    }
    let marks = ''; let path = '';
    bars.forEach((b, i) => {
      const x = left + i * bw + bw / 2; const h = (num(b.value) / top) * plotH;
      if (line) {
        path += `${i ? 'L' : 'M'}${x} ${base - h} `;
        marks += `<circle cx="${x}" cy="${base - h}" r="5" fill="#ef4444"/>`;
      } else {
        marks += `<rect x="${x - bw * 0.32}" y="${base - h}" width="${bw * 0.64}" height="${h}" rx="4" fill="${PALETTE[i % PALETTE.length]}"/>`;
      }
      marks += `<text x="${x}" y="${base + 18}" text-anchor="middle" font-size="13" fill="#1e293b">${esc(b.label)}</text>`;
    });
    return `<svg class="mv-svg" viewBox="0 0 ${W} ${H}">${grid}<line x1="${left}" y1="${base}" x2="${W - 5}" y2="${base}" stroke="#334155" stroke-width="2"/>${line ? `<path d="${path}" fill="none" stroke="#ef4444" stroke-width="3"/>` : ''}${marks}</svg>${unit ? `<div class="mv-legend">แกนตั้ง: จำนวน (${esc(unit)})</div>` : ''}`;
  }

  function angle(deg) {
    const d = num(deg, 1, 180); const a = (-d * Math.PI) / 180;
    const cx = 110; const cy = 120; const L = 95;
    const arcR = 30; const large = d > 180 ? 1 : 0;
    return `<svg class="mv-svg" viewBox="0 0 230 140">
      <line x1="${cx}" y1="${cy}" x2="${cx + L}" y2="${cy}" stroke="#1e293b" stroke-width="5" stroke-linecap="round"/>
      <line x1="${cx}" y1="${cy}" x2="${cx + L * Math.cos(a)}" y2="${cy + L * Math.sin(a)}" stroke="#1e293b" stroke-width="5" stroke-linecap="round"/>
      ${d === 90 ? `<rect x="${cx}" y="${cy - 20}" width="20" height="20" fill="none" stroke="#ef4444" stroke-width="3"/>` : `<path d="M${cx + arcR} ${cy} A${arcR} ${arcR} 0 ${large} 0 ${cx + arcR * Math.cos(a)} ${cy + arcR * Math.sin(a)}" fill="none" stroke="#ef4444" stroke-width="3"/>`}
      <circle cx="${cx}" cy="${cy}" r="5" fill="#1e293b"/></svg>`;
  }

  function pie(slices) {
    let acc = 0; const c = 80; const rr = 74; let paths = ''; let legend = '';
    slices.forEach((s, i) => {
      const pct = num(s.pct, 0, 100); const a0 = (acc / 100) * 2 * Math.PI - Math.PI / 2; acc += pct; const a1 = (acc / 100) * 2 * Math.PI - Math.PI / 2;
      const large = pct > 50 ? 1 : 0; const mid = (a0 + a1) / 2;
      paths += `<path d="M${c} ${c} L${c + rr * Math.cos(a0)} ${c + rr * Math.sin(a0)} A${rr} ${rr} 0 ${large} 1 ${c + rr * Math.cos(a1)} ${c + rr * Math.sin(a1)} Z" fill="${PALETTE[i % PALETTE.length]}" stroke="#fff" stroke-width="2"/>`;
      paths += `<text x="${c + rr * 0.6 * Math.cos(mid)}" y="${c + rr * 0.6 * Math.sin(mid) + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#fff">${pct}%</text>`;
      legend += `<span class="mv-key"><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(s.label)}</span>`;
    });
    return `<div class="mv-row center wrap"><svg class="mv-svg" viewBox="0 0 160 160" style="max-width:170px">${paths}</svg><div class="mv-keys">${legend}</div></div>`;
  }

  function render(v, opts = {}) {
    if (!v || !v.kind) return '';
    switch (v.kind) {
      case 'objects':
        return `<div class="mv-objects ${v.countTap ? 'counting' : ''}">${Array.from({ length: num(v.n, 0, 60) }, (_, i) => (v.countTap
          ? `<button type="button" class="mv-count-btn" data-count-idx="${i}" aria-label="นับ"><span>${esc(v.em)}</span><b class="mv-count-num"></b></button>`
          : `<span class="mv-em">${esc(v.em)}</span>`)).join('')}</div>`;
      case 'dots':
        return `<div class="mv-dots">${Array.from({ length: num(v.n, 0, 10) }, () => '<span class="mv-dot"></span>').join('')}</div>`;
      case 'compare': {
        const side = (g) => `<div class="mv-side">${g.label !== undefined ? `<div class="mv-big-num">${esc(g.label)}</div>` : ''}<div class="mv-objects small">${emojiRow(g.em, g.n)}</div></div>`;
        return `<div class="mv-compare">${side(v.left)}<div class="mv-vs">🐊</div>${side(v.right)}</div>`;
      }
      case 'pattern':
        return `<div class="mv-train">${(v.seq || []).map((x) => `<div class="mv-car ${x === '?' ? 'missing' : ''}">${esc(x === '?' ? '❓' : x)}</div>`).join('')}<div class="mv-engine">🚂</div></div>`;
      case 'add':
        return `<div class="mv-compare"><div class="mv-objects small">${emojiRow(v.em, v.a)}</div><div class="mv-op">+</div><div class="mv-objects small">${emojiRow(v.em, v.b)}</div></div>`;
      case 'sub':
        return `<div class="mv-objects">${emojiRow(v.em, num(v.a) - num(v.b))}${emojiRow(v.em, v.b, 'crossed')}</div>`;
      case 'tenframe':
        return tenFrame(num(v.filled, 0, 100), v.em);
      case 'array':
        return `<div class="mv-array" style="grid-template-columns:repeat(${num(v.cols, 1, 12)}, auto)">${emojiRow(v.em, num(v.rows, 1, 10) * num(v.cols, 1, 12))}</div>`;
      case 'bars':
        return `<div class="mv-bars">${(v.bars || []).map((b) => `<div class="mv-barline" style="width:${num(b.len, 1, 10) * 9}%;background:${esc(b.color)}"></div>`).join('')}</div>`;
      case 'blocks': return blocks(v);
      case 'numberline': return numberLine(v);
      case 'ruler': return ruler(v);
      case 'clock': return clock(v);
      case 'pictograph':
        return `<div class="mv-picto">${(v.rows || []).map((r) => `<div class="mv-picto-row"><span class="mv-picto-label">${esc(r.label)}</span><span>${emojiRow(r.em, r.count)}</span></div>`).join('')}<div class="mv-legend">1 รูป แทน ${num(v.key, 1, 1000)} หน่วย</div></div>`;
      case 'polygon':
        return `<div class="mv-row center"><svg class="mv-svg" viewBox="0 0 160 160" style="max-width:170px"><polygon points="${polygonPoints(num(v.sides, 3, 12), 80, 82, 70)}" fill="#a5b4fc" stroke="#312e81" stroke-width="4"/></svg></div>`;
      case 'shape': return `<div class="mv-row center">${shapeSvg(v.shape, 150)}</div>`;
      case 'fraction': return `<div class="mv-row center">${fractionSvg(v.parts, v.shaded, v.style)}</div>`;
      case 'fractions': return `<div class="mv-row center wrap">${(v.items || []).slice(0, 6).map((f) => fractionSvg(f.parts, f.shaded, 'pie', 110)).join('')}</div>`;
      case 'coins': return coins(v.items);
      case 'table':
        return `<table class="mv-table"><thead><tr>${(v.head || []).map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${(v.rows || []).map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      case 'barchart': return barChart(v.bars || [], v.unit);
      case 'linegraph': return barChart(v.points || [], v.unit, true);
      case 'angle': return `<div class="mv-row center">${angle(v.deg)}</div>`;
      case 'rect':
        return `<svg class="mv-svg" viewBox="0 0 300 180" style="max-width:320px"><rect x="40" y="25" width="${Math.min(240, 16 * num(v.w, 1, 15))}" height="${Math.min(130, 12 * num(v.h, 1, 12))}" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="3"/><text x="${40 + Math.min(240, 16 * num(v.w, 1, 15)) / 2}" y="18" text-anchor="middle" font-size="15" font-weight="700">${num(v.w)} ${esc(v.unit)}</text><text x="32" y="${25 + Math.min(130, 12 * num(v.h, 1, 12)) / 2}" text-anchor="end" font-size="15" font-weight="700">${num(v.h)} ${esc(v.unit)}</text></svg>`;
      case 'parallelogram':
        return `<svg class="mv-svg" viewBox="0 0 320 170" style="max-width:330px"><polygon points="80,30 290,30 240,140 30,140" fill="#bbf7d0" stroke="#15803d" stroke-width="3"/><line x1="80" y1="30" x2="80" y2="140" stroke="#ef4444" stroke-width="2" stroke-dasharray="6 4"/><text x="135" y="160" text-anchor="middle" font-size="14" font-weight="700">ฐาน ${num(v.b)} ${esc(v.unit)}</text><text x="86" y="92" font-size="13" fill="#b91c1c" font-weight="700">สูง ${num(v.h)}</text><text x="282" y="92" font-size="12" fill="#475569">${num(v.slant)}</text></svg>`;
      case 'cuboid':
        return `<svg class="mv-svg" viewBox="0 0 300 190" style="max-width:320px"><polygon points="40,70 200,70 200,170 40,170" fill="#fde68a" stroke="#92400e" stroke-width="3"/><polygon points="40,70 90,30 250,30 200,70" fill="#fef3c7" stroke="#92400e" stroke-width="3"/><polygon points="200,70 250,30 250,130 200,170" fill="#fcd34d" stroke="#92400e" stroke-width="3"/><text x="120" y="186" text-anchor="middle" font-size="14" font-weight="700">ยาว ${num(v.l)} ${esc(v.unit)}</text><text x="262" y="160" font-size="13" font-weight="700">กว้าง ${num(v.w)}</text><text x="8" y="124" font-size="13" font-weight="700">สูง ${num(v.h)}</text></svg>`;
      case 'circle':
        return `<svg class="mv-svg" viewBox="0 0 180 180" style="max-width:190px"><circle cx="90" cy="90" r="80" fill="#e0e7ff" stroke="#4338ca" stroke-width="3"/><line x1="90" y1="90" x2="170" y2="90" stroke="#ef4444" stroke-width="3"/><circle cx="90" cy="90" r="4" fill="#1e293b"/><text x="130" y="82" text-anchor="middle" font-size="14" font-weight="700" fill="#b91c1c">r = ${num(v.r)} ${esc(v.unit)}</text></svg>`;
      case 'piechart': return pie(v.slices || []);
      case 'price':
        return `<div class="mv-price"><span class="mv-price-em">${esc(v.em)}</span><span class="mv-price-tag">฿${num(v.price)}${v.discountPct ? `<b class="mv-sale">ลด ${num(v.discountPct)}%</b>` : ''}</span></div>`;
      case 'emoji': return `<div class="mv-row center"><span class="mv-hero-em">${esc(v.em)}</span></div>`;
      default: return '';
    }
  }

  // Inner HTML for an answer button (number, shape, colour swatch, emoji group, sized emoji)
  function choiceHtml(c, opts = {}) {
    if (c.shape) return shapeSvg(c.shape, 72);
    if (c.repeat) return `<div class="mv-objects tiny">${emojiRow(c.repeat.em, c.repeat.n)}</div>`;
    const parts = [];
    if (c.swatch) parts.push(`<span class="mv-swatch" style="background:${esc(c.swatch)}"></span>`);
    if (c.em) parts.push(`<span class="mv-choice-em" style="font-size:${(2.2 * (Number(c.scale) || 1)).toFixed(2)}rem">${esc(c.em)}</span>`);
    if (c.label) {
      parts.push(`<span class="mv-choice-label">${esc(c.label)}</span>`);
      if (opts.thaiNumerals && /\d/.test(c.label) && !c.swatch) parts.push(`<span class="mv-thai-num">${esc(toThai(c.label))}</span>`);
    }
    return parts.join('');
  }

  return { render, choiceHtml, toThai, shapeSvg };
}());
