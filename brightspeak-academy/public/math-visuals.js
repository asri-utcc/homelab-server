'use strict';
// BrightSpeak Game Studio v3 — Rich Concrete → Pictorial → Abstract Math Visuals
// Pure crisp inline SVG/HTML manipulatives (real pizza slices, wooden clock, railway train,
// Thai baht bills & coins, 3D Base-10 blocks, tactile counting stones). Zero external deps.
window.BrightSpeakMathVisuals = (function () {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, lo = 0, hi = 1e9) => Math.max(lo, Math.min(hi, Number(v) || 0));
  const PALETTE = ['#f97316', '#3b82f6', '#10b981', '#a855f7', '#ef4444', '#eab308'];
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

  function shapeSvg(shape, size = 110, color = '#6366f1') {
    const s = size; const c = s / 2;
    const fill = `fill="${color}" fill-opacity="0.92" stroke="#1e1b4b" stroke-width="3.5" stroke-linejoin="round"`;
    const shine = 'fill="rgba(255,255,255,0.28)"';
    const body = {
      circle: `<circle cx="${c}" cy="${c}" r="${c - 8}" ${fill}/><ellipse cx="${c - s * 0.14}" cy="${c - s * 0.16}" rx="${s * 0.14}" ry="${s * 0.08}" transform="rotate(-25 ${c - s * 0.14} ${c - s * 0.16})" ${shine}/>`,
      oval: `<ellipse cx="${c}" cy="${c}" rx="${c - 7}" ry="${c * 0.56}" ${fill}/>`,
      triangle: `<polygon points="${polygonPoints(3, c, c + 8, c - 8)}" ${fill}/>`,
      square: `<rect x="11" y="11" width="${s - 22}" height="${s - 22}" rx="8" ${fill}/>`,
      rectangle: `<rect x="6" y="${s * 0.24}" width="${s - 12}" height="${s * 0.52}" rx="8" ${fill}/>`,
      pentagon: `<polygon points="${polygonPoints(5, c, c + 4, c - 8)}" ${fill}/>`,
      hexagon: `<polygon points="${polygonPoints(6, c, c, c - 8, 0)}" ${fill}/>`,
      heart: `<path d="M${c} ${s - 10} C ${s * 0.05} ${s * 0.55}, ${s * 0.1} ${s * 0.12}, ${c} ${s * 0.32} C ${s * 0.9} ${s * 0.12}, ${s * 0.95} ${s * 0.55}, ${c} ${s - 10} Z" ${fill}/>`
    }[shape] || `<circle cx="${c}" cy="${c}" r="${c - 8}" ${fill}/>`;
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
    const W = 520; const pad = 28; const step = (W - pad * 2) / (to - from);
    let ticks = '';
    for (let x = from; x <= to; x += 1) {
      const px = pad + (x - from) * step;
      const hidden = v.hide === x;
      ticks += `<line x1="${px}" y1="30" x2="${px}" y2="48" stroke="#334155" stroke-width="3" stroke-linecap="round"/>`;
      ticks += hidden
        ? `<rect x="${px - 16}" y="54" width="32" height="28" rx="8" fill="#fef08a" stroke="#d97706" stroke-width="2.5"/><text x="${px}" y="74" text-anchor="middle" font-size="18" font-weight="900" fill="#92400e">?</text>`
        : `<text x="${px}" y="74" text-anchor="middle" font-size="17" font-weight="800" fill="#1e293b">${x}</text>`;
    }
    return `<svg class="mv-svg" viewBox="0 0 ${W} 94" style="max-width:540px"><line x1="${pad - 12}" y1="39" x2="${W - pad + 12}" y2="39" stroke="#334155" stroke-width="4" stroke-linecap="round"/>${ticks}</svg>`;
  }

  function ruler(v) {
    const cm = num(v.cm, 1, 15); const W = 520; const unit = (W - 36) / 15;
    let ticks = '';
    for (let i = 0; i <= 15; i += 1) {
      const x = 18 + i * unit;
      ticks += `<line x1="${x}" y1="78" x2="${x}" y2="56" stroke="#78350f" stroke-width="2.5"/><text x="${x}" y="102" text-anchor="middle" font-size="13" font-weight="800" fill="#78350f">${i}</text>`;
      if (i < 15) ticks += `<line x1="${x + unit / 2}" y1="78" x2="${x + unit / 2}" y2="66" stroke="#92400e" stroke-width="1.5"/>`;
    }
    const len = cm * unit;
    return `<svg class="mv-svg" viewBox="0 0 ${W} 114" style="max-width:540px">
      <rect x="18" y="16" width="${len}" height="28" rx="12" fill="#fb923c" stroke="#9a3412" stroke-width="2.5"/>
      <text x="${18 + len / 2}" y="37" text-anchor="middle" font-size="22">${esc(v.em || '✏️')}</text>
      <rect x="8" y="54" width="${W - 16}" height="56" rx="10" fill="#fef3c7" stroke="#d97706" stroke-width="3"/>${ticks}</svg>`;
  }

  function clock(v) {
    const h = num(v.h, 1, 12); const m = num(v.m, 0, 59);
    const minA = (m / 60) * 2 * Math.PI - Math.PI / 2;
    const hourA = ((h % 12) / 12 + m / 720) * 2 * Math.PI - Math.PI / 2;
    let nums = '';
    for (let i = 1; i <= 12; i += 1) {
      const a = (i / 12) * 2 * Math.PI - Math.PI / 2;
      nums += `<text x="${110 + 76 * Math.cos(a)}" y="${117 + 76 * Math.sin(a)}" text-anchor="middle" font-size="19" font-weight="900" fill="#1e1b4b">${i}</text>`;
    }
    let mins = '';
    for (let i = 0; i < 60; i += 1) {
      const a = (i / 60) * 2 * Math.PI;
      const isFive = i % 5 === 0;
      const r1 = isFive ? 89 : 93;
      mins += `<line x1="${110 + r1 * Math.cos(a)}" y1="${110 + r1 * Math.sin(a)}" x2="${110 + 97 * Math.cos(a)}" y2="${110 + 97 * Math.sin(a)}" stroke="${isFive ? '#4f46e5' : '#94a3b8'}" stroke-width="${isFive ? 3 : 1.3}" stroke-linecap="round"/>`;
    }
    return `<svg class="mv-svg mv-clock" viewBox="0 0 220 220">
      <defs>
        <radialGradient id="clkFace" cx="40%" cy="32%" r="70%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#eef2ff"/>
        </radialGradient>
      </defs>
      <circle cx="110" cy="110" r="105" fill="#4f46e5" stroke="#fbbf24" stroke-width="5"/>
      <circle cx="110" cy="110" r="98" fill="url(#clkFace)"/>
      ${mins}${nums}
      <line x1="110" y1="110" x2="${110 + 50 * Math.cos(hourA)}" y2="${110 + 50 * Math.sin(hourA)}" stroke="#1e293b" stroke-width="9" stroke-linecap="round"/>
      <line x1="110" y1="110" x2="${110 + 78 * Math.cos(minA)}" y2="${110 + 78 * Math.sin(minA)}" stroke="#ef4444" stroke-width="5.5" stroke-linecap="round"/>
      <circle cx="110" cy="110" r="9" fill="#fbbf24" stroke="#1e293b" stroke-width="3"/></svg>
      <div class="mv-legend">เข็มสั้นสีดำ = ชั่วโมง · เข็มยาวสีแดง = นาที</div>`;
  }

  // Mouth-watering Illustrated SVG Pizza (crust, melted cheese, pepperoni & basil!)
  function pizzaSvg(parts, shaded, size = 216) {
    const p = num(parts, 1, 16);
    const sh = num(shaded, 0, p);
    const c = size / 2;
    const trayR = c - 4;
    const crustR = c - 12;
    const cheeseR = c - 24;

    let slices = '';
    for (let i = 0; i < p; i += 1) {
      const a0 = (i / p) * 2 * Math.PI - Math.PI / 2;
      const a1 = ((i + 1) / p) * 2 * Math.PI - Math.PI / 2;
      const mid = (a0 + a1) / 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const isFilled = i < sh;

      const slicePath = (rad) => (p === 1
        ? `<circle cx="${c}" cy="${c}" r="${rad}"/>`
        : `M${c} ${c} L${(c + rad * Math.cos(a0)).toFixed(1)} ${(c + rad * Math.sin(a0)).toFixed(1)} A${rad} ${rad} 0 ${large} 1 ${(c + rad * Math.cos(a1)).toFixed(1)} ${(c + rad * Math.sin(a1)).toFixed(1)} Z`);

      if (isFilled) {
        if (p === 1) {
          slices += `<circle cx="${c}" cy="${c}" r="${crustR}" fill="#d97706" stroke="#92400e" stroke-width="3"/>`;
          slices += `<circle cx="${c}" cy="${c}" r="${cheeseR}" fill="#fde047" stroke="#f59e0b" stroke-width="2"/>`;
        } else {
          slices += `<path d="${slicePath(crustR)}" fill="#d97706" stroke="#92400e" stroke-width="2.5"/>`;
          slices += `<path d="${slicePath(cheeseR)}" fill="#fde047" stroke="#f59e0b" stroke-width="1.5"/>`;
        }
        // Rich pepperoni + basil toppings spread naturally across the slice
        const pepR = p <= 4 ? 11 : (p <= 8 ? 8.5 : 6);
        const span = a1 - a0;
        const spots = p <= 3
          ? [[0.58, -0.28], [0.58, 0.28], [0.34, 0], [0.72, 0]]
          : (p <= 6 ? [[0.60, -0.14], [0.58, 0.18], [0.34, 0]] : [[0.60, 0], [0.34, 0.08]]);
        spots.forEach(([rf, af]) => {
          const ang = mid + span * af;
          const px = (c + cheeseR * rf * Math.cos(ang)).toFixed(1);
          const py = (c + cheeseR * rf * Math.sin(ang)).toFixed(1);
          slices += `<circle cx="${px}" cy="${py}" r="${pepR}" fill="#dc2626" stroke="#991b1b" stroke-width="1.6"/>`;
          slices += `<circle cx="${(Number(px) - pepR * 0.25).toFixed(1)}" cy="${(Number(py) - pepR * 0.25).toFixed(1)}" r="${(pepR * 0.22).toFixed(1)}" fill="rgba(255,255,255,0.45)"/>`;
        });
        if (p <= 8) {
          const basilSpots = p <= 3 ? [[0.46, -0.18], [0.46, 0.20]] : [[0.48, 0.14]];
          basilSpots.forEach(([rf, af]) => {
            const ang = mid + span * af;
            const bx = (c + cheeseR * rf * Math.cos(ang)).toFixed(1);
            const by = (c + cheeseR * rf * Math.sin(ang)).toFixed(1);
            slices += `<ellipse cx="${bx}" cy="${by}" rx="${Math.max(5, pepR * 0.65)}" ry="${Math.max(3, pepR * 0.36)}" transform="rotate(${Math.round((ang * 180) / Math.PI)} ${bx} ${by})" fill="#16a34a" stroke="#14532d" stroke-width="1"/>`;
          });
        }
      } else {
        slices += p === 1
          ? `<circle cx="${c}" cy="${c}" r="${crustR}" fill="#fef3c7" fill-opacity="0.55" stroke="#b45309" stroke-width="2" stroke-dasharray="6 4"/>`
          : `<path d="${slicePath(crustR)}" fill="#fffbeb" fill-opacity="0.72" stroke="#b45309" stroke-width="2" stroke-dasharray="5 4"/>`;
      }
    }

    return `<svg class="mv-svg mv-frac-pizza" viewBox="0 0 ${size} ${size}" style="max-width:${size}px" aria-label="พิซซ่า ${sh} จาก ${p} ชิ้น">
      <circle cx="${c}" cy="${c}" r="${trayR}" fill="#92400e" stroke="#78350f" stroke-width="3"/>
      <circle cx="${c}" cy="${c}" r="${trayR - 5}" fill="#b45309"/>
      ${slices}
      <circle cx="${c}" cy="${c}" r="4" fill="#78350f"/>
    </svg>`;
  }

  function fractionSvg(parts, shaded, style = 'pie', size = 210, opts = {}) {
    const p = num(parts, 1, 24); const sh = num(shaded, 0, p);
    // In Pizza Fractions game, ALWAYS render an appetizing pizza when parts <= 12!
    if ((opts.gameId === 'math-pizza-fractions' || style !== 'bar') && p <= 12) {
      return pizzaSvg(p, sh, size);
    }
    if (style === 'bar') {
      const W = 340; const w = W / p;
      return `<svg class="mv-svg mv-frac-bar" viewBox="0 0 ${W + 8} 68" style="max-width:${W + 8}px">
        <rect x="2" y="4" width="${W + 4}" height="60" rx="12" fill="#78350f"/>
        ${Array.from({ length: p }, (_, i) => `
          <rect x="${4 + i * w}" y="7" width="${w - 2}" height="54" rx="6" fill="${i < sh ? '#f97316' : '#fff7ed'}" stroke="#9a3412" stroke-width="2.5"/>
          ${i < sh ? `<rect x="${7 + i * w}" y="11" width="${Math.max(4, w - 8)}" height="12" rx="4" fill="rgba(255,255,255,0.28)"/>` : ''}
        `).join('')}
      </svg>`;
    }
    return pizzaSvg(p, sh, size);
  }

  const COIN_STYLE = { 1: ['#e2e8f0', '#334155'], 2: ['#fde047', '#854d0e'], 5: ['#f1f5f9', '#1e293b'], 10: ['#fbbf24', '#78350f'] };
  const NOTE_STYLE = { 20: '#86efac', 50: '#93c5fd', 100: '#fca5a5', 500: '#c4b5fd', 1000: '#e7e5e4' };
  function coins(items) {
    return `<div class="mv-row center wrap">${(items || []).slice(0, 12).map((v) => {
      const val = Number(v);
      if (NOTE_STYLE[val]) return `<div class="mv-note" style="background:${NOTE_STYLE[val]}">฿${val}</div>`;
      const [bg, fg] = COIN_STYLE[val] || ['#e5e7eb', '#111'];
      return `<div class="mv-coin" style="background:${bg};color:${fg}">${val}฿</div>`;
    }).join('')}</div><div class="mv-legend">เหรียญและธนบัตรไทย (บาท)</div>`;
  }

  function barChart(bars, unit, line = false) {
    const max = Math.max(...bars.map((b) => num(b.value)), 1);
    const top = Math.ceil(max / 5) * 5 + 5;
    const W = 460; const H = 225; const left = 44; const base = 192; const plotH = 166;
    const bw = (W - left - 14) / bars.length;
    let grid = '';
    for (let y = 0; y <= top; y += 5) {
      const py = base - (y / top) * plotH;
      if (y % (top > 60 ? 10 : 5) === 0) grid += `<line x1="${left}" y1="${py}" x2="${W - 8}" y2="${py}" stroke="#cbd5e1" stroke-dasharray="4 4"/><text x="${left - 8}" y="${py + 4}" text-anchor="end" font-size="12" font-weight="700" fill="#475569">${y}</text>`;
    }
    let marks = ''; let path = '';
    bars.forEach((b, i) => {
      const x = left + i * bw + bw / 2; const h = (num(b.value) / top) * plotH;
      if (line) {
        path += `${i ? 'L' : 'M'}${x} ${base - h} `;
        marks += `<circle cx="${x}" cy="${base - h}" r="6.5" fill="#ef4444" stroke="#fff" stroke-width="2.5"/>`;
      } else {
        marks += `<rect x="${x - bw * 0.32}" y="${base - h}" width="${bw * 0.64}" height="${h}" rx="7" fill="${PALETTE[i % PALETTE.length]}"/>`;
      }
      marks += `<text x="${x}" y="${base + 20}" text-anchor="middle" font-size="14" font-weight="800" fill="#1e293b">${esc(b.label)}</text>`;
    });
    return `<svg class="mv-svg" viewBox="0 0 ${W} ${H}" style="max-width:480px">${grid}<line x1="${left}" y1="${base}" x2="${W - 8}" y2="${base}" stroke="#334155" stroke-width="3"/>${line ? `<path d="${path}" fill="none" stroke="#ef4444" stroke-width="3.5"/>` : ''}${marks}</svg>${unit ? `<div class="mv-legend">แกนตั้ง: จำนวน (${esc(unit)})</div>` : ''}`;
  }

  function angle(deg) {
    const d = num(deg, 1, 180); const a = (-d * Math.PI) / 180;
    const cx = 115; const cy = 128; const L = 100;
    const arcR = 34; const large = d > 180 ? 1 : 0;
    return `<svg class="mv-svg" viewBox="0 0 240 150" style="max-width:260px">
      <line x1="${cx}" y1="${cy}" x2="${cx + L}" y2="${cy}" stroke="#1e293b" stroke-width="6" stroke-linecap="round"/>
      <line x1="${cx}" y1="${cy}" x2="${cx + L * Math.cos(a)}" y2="${cy + L * Math.sin(a)}" stroke="#1e293b" stroke-width="6" stroke-linecap="round"/>
      ${d === 90 ? `<rect x="${cx}" y="${cy - 22}" width="22" height="22" fill="rgba(239,68,68,0.16)" stroke="#ef4444" stroke-width="3.5"/>` : `<path d="M${cx + arcR} ${cy} A${arcR} ${arcR} 0 ${large} 0 ${cx + arcR * Math.cos(a)} ${cy + arcR * Math.sin(a)}" fill="none" stroke="#ef4444" stroke-width="4"/>`}
      <circle cx="${cx}" cy="${cy}" r="6" fill="#4f46e5"/></svg>`;
  }

  function pie(slices) {
    let acc = 0; const c = 90; const rr = 82; let paths = ''; let legend = '';
    slices.forEach((s, i) => {
      const pct = num(s.pct, 0, 100); const a0 = (acc / 100) * 2 * Math.PI - Math.PI / 2; acc += pct; const a1 = (acc / 100) * 2 * Math.PI - Math.PI / 2;
      const large = pct > 50 ? 1 : 0; const mid = (a0 + a1) / 2;
      paths += `<path d="M${c} ${c} L${c + rr * Math.cos(a0)} ${c + rr * Math.sin(a0)} A${rr} ${rr} 0 ${large} 1 ${c + rr * Math.cos(a1)} ${c + rr * Math.sin(a1)} Z" fill="${PALETTE[i % PALETTE.length]}" stroke="#fff" stroke-width="3"/>`;
      paths += `<text x="${c + rr * 0.6 * Math.cos(mid)}" y="${c + rr * 0.6 * Math.sin(mid) + 5}" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">${pct}%</text>`;
      legend += `<span class="mv-key"><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(s.label)}</span>`;
    });
    return `<div class="mv-row center wrap"><svg class="mv-svg" viewBox="0 0 180 180" style="max-width:190px">${paths}</svg><div class="mv-keys">${legend}</div></div>`;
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
        return `<div class="mv-train-wrap"><div class="mv-train">${(v.seq || []).map((x) => `<div class="mv-car ${x === '?' ? 'missing' : ''}">${esc(x === '?' ? '❓' : x)}</div>`).join('')}<div class="mv-engine">🚂</div></div><div class="mv-train-track"></div></div>`;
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
        return `<div class="mv-row center"><svg class="mv-svg" viewBox="0 0 180 180" style="max-width:190px"><polygon points="${polygonPoints(num(v.sides, 3, 12), 90, 92, 78)}" fill="#a5b4fc" stroke="#312e81" stroke-width="4.5" stroke-linejoin="round"/></svg></div>`;
      case 'shape': return `<div class="mv-row center">${shapeSvg(v.shape, 175)}</div>`;
      case 'fraction': return `<div class="mv-row center">${fractionSvg(v.parts, v.shaded, v.style, 212, opts)}</div>`;
      case 'fractions': return `<div class="mv-row center wrap">${(v.items || []).slice(0, 6).map((f) => fractionSvg(f.parts, f.shaded, 'pie', 136, opts)).join('')}</div>`;
      case 'coins': return coins(v.items);
      case 'table':
        return `<table class="mv-table"><thead><tr>${(v.head || []).map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${(v.rows || []).map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      case 'barchart': return barChart(v.bars || [], v.unit);
      case 'linegraph': return barChart(v.points || [], v.unit, true);
      case 'angle': return `<div class="mv-row center">${angle(v.deg)}</div>`;
      case 'rect':
        return `<svg class="mv-svg" viewBox="0 0 320 190" style="max-width:340px"><rect x="48" y="28" width="${Math.min(240, 16 * num(v.w, 1, 15))}" height="${Math.min(130, 12 * num(v.h, 1, 12))}" rx="6" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="3.5"/><text x="${48 + Math.min(240, 16 * num(v.w, 1, 15)) / 2}" y="20" text-anchor="middle" font-size="16" font-weight="800">${num(v.w)} ${esc(v.unit)}</text><text x="40" y="${28 + Math.min(130, 12 * num(v.h, 1, 12)) / 2}" text-anchor="end" font-size="16" font-weight="800">${num(v.h)} ${esc(v.unit)}</text></svg>`;
      case 'parallelogram':
        return `<svg class="mv-svg" viewBox="0 0 330 175" style="max-width:340px"><polygon points="80,30 295,30 245,142 30,142" fill="#bbf7d0" stroke="#15803d" stroke-width="3.5" stroke-linejoin="round"/><line x1="80" y1="30" x2="80" y2="142" stroke="#ef4444" stroke-width="2.5" stroke-dasharray="6 4"/><text x="138" y="164" text-anchor="middle" font-size="15" font-weight="800">ฐาน ${num(v.b)} ${esc(v.unit)}</text><text x="88" y="92" font-size="14" fill="#b91c1c" font-weight="800">สูง ${num(v.h)}</text><text x="285" y="92" font-size="13" fill="#475569">${num(v.slant)}</text></svg>`;
      case 'cuboid':
        return `<svg class="mv-svg" viewBox="0 0 320 195" style="max-width:340px"><polygon points="48,72 208,72 208,172 48,172" fill="#fde68a" stroke="#92400e" stroke-width="3.5" stroke-linejoin="round"/><polygon points="48,72 98,30 258,30 208,72" fill="#fef3c7" stroke="#92400e" stroke-width="3.5" stroke-linejoin="round"/><polygon points="208,72 258,30 258,130 208,172" fill="#fcd34d" stroke="#92400e" stroke-width="3.5" stroke-linejoin="round"/><text x="128" y="190" text-anchor="middle" font-size="15" font-weight="800">ยาว ${num(v.l)} ${esc(v.unit)}</text><text x="268" y="160" font-size="14" font-weight="800">กว้าง ${num(v.w)}</text><text x="8" y="126" font-size="14" font-weight="800">สูง ${num(v.h)}</text></svg>`;
      case 'circle':
        return `<svg class="mv-svg" viewBox="0 0 190 190" style="max-width:200px"><circle cx="95" cy="95" r="82" fill="#e0e7ff" stroke="#4338ca" stroke-width="4"/><line x1="95" y1="95" x2="177" y2="95" stroke="#ef4444" stroke-width="4" stroke-linecap="round"/><circle cx="95" cy="95" r="5" fill="#1e293b"/><text x="136" y="84" text-anchor="middle" font-size="15" font-weight="800" fill="#b91c1c">r = ${num(v.r)} ${esc(v.unit)}</text></svg>`;
      case 'piechart': return pie(v.slices || []);
      case 'price':
        return `<div class="mv-price"><span class="mv-price-em">${esc(v.em)}</span><span class="mv-price-tag">฿${num(v.price)}${v.discountPct ? `<b class="mv-sale">ลด ${num(v.discountPct)}%</b>` : ''}</span></div>`;
      case 'emoji': return `<div class="mv-row center"><span class="mv-hero-em">${esc(v.em)}</span></div>`;
      default: return '';
    }
  }

  // Inner HTML for an answer button (number, shape, colour swatch, emoji group, sized emoji)
  function choiceHtml(c, opts = {}) {
    if (c.shape) return shapeSvg(c.shape, 74);
    if (c.repeat) return `<div class="mv-objects tiny">${emojiRow(c.repeat.em, c.repeat.n)}</div>`;
    const parts = [];
    if (c.swatch) parts.push(`<span class="mv-swatch" style="background:${esc(c.swatch)}"></span>`);
    if (c.em) {
      const sc = Math.max(0.55, Math.min(1.65, Number(c.scale) || 1));
      parts.push(`<span class="mv-choice-em" style="font-size:clamp(${(1.25 * sc).toFixed(2)}rem, ${(4.2 * sc).toFixed(2)}cqh, ${(2.35 * sc).toFixed(2)}rem)">${esc(c.em)}</span>`);
    }
    if (c.label) {
      parts.push(`<span class="mv-choice-label">${esc(c.label)}</span>`);
      if (opts.thaiNumerals && /\d/.test(c.label) && !c.swatch) parts.push(`<span class="mv-thai-num">${esc(toThai(c.label))}</span>`);
    }
    return parts.join('');
  }

  return { render, choiceHtml, toThai, shapeSvg, pizzaSvg };
}());
