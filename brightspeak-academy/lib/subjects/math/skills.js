'use strict';
// Math skills M0–M8 (ages 3–12). Every skill names the standard it comes from:
//   ECE   = หลักสูตรการศึกษาปฐมวัย พ.ศ. 2560 (อนุบาล) · CCSS = US Common Core K
//   ค x.y ป.n/k = ตัวชี้วัด หลักสูตรแกนกลางฯ 2551 ฉบับปรับปรุง 2560 (สสวท.)
// gen(r) returns the problem; the answer is always computed here, never by the AI teacher.
const K = require('./kit');

const { ITEMS, KIDS, fmt, numChoices, textChoices } = K;

function num(r, answer, mistakes = [], count = 3) {
  const choices = numChoices(r, answer, mistakes, count);
  return { choices, answer: choices.find((c) => c.value === answer).key, answerKind: 'number' };
}

const SHAPES_2D = {
  circle: { th: 'วงกลม', en: 'circle' },
  triangle: { th: 'สามเหลี่ยม', en: 'triangle' },
  square: { th: 'สี่เหลี่ยมจัตุรัส', en: 'square' },
  rectangle: { th: 'สี่เหลี่ยมผืนผ้า', en: 'rectangle' },
  oval: { th: 'วงรี', en: 'oval' }
};
const shapeChoice = (k) => ({ key: k, label: '', shape: k, accept: [SHAPES_2D[k].th, SHAPES_2D[k].en, SHAPES_2D[k].th.replace('สี่เหลี่ยม', '')] });
const sideChoice = (k, label, em) => ({ key: k, label, em, accept: k === 'left' ? ['ซ้าย', 'left'] : ['ขวา', 'right'] });
const SYMBOL_ACCEPT = { '>': ['มากกว่า', 'greater', 'more than', 'bigger'], '<': ['น้อยกว่า', 'less than', 'smaller', 'fewer'], '=': ['เท่ากับ', 'เท่ากัน', 'equal', 'same'] };
const symbolChoices = () => ['>', '<', '='].map((s) => ({ key: s, label: s, accept: SYMBOL_ACCEPT[s] }));
const cmpSym = (a, b) => (a > b ? '>' : a < b ? '<' : '=');

const COLORS = [
  { key: 'red', th: 'สีแดง', en: 'red', hex: '#ef4444' },
  { key: 'blue', th: 'สีน้ำเงิน', en: 'blue', hex: '#3b82f6' },
  { key: 'green', th: 'สีเขียว', en: 'green', hex: '#22c55e' },
  { key: 'orange', th: 'สีส้ม', en: 'orange', hex: '#f97316' }
];
const colorChoice = (c) => ({ key: c.key, label: c.th, swatch: c.hex, accept: [c.th, c.th.replace('สี', ''), c.en] });

const timeLabel = (h, m) => `${h}:${String(m).padStart(2, '0')}`;
const timeChoice = (h, m) => ({ key: timeLabel(h, m), label: timeLabel(h, m), value: h * 60 + m });

const pick2 = (r) => { const a = r.pick(ITEMS); let b = r.pick(ITEMS); while (b.em === a.em) b = r.pick(ITEMS); return [a, b]; };

const SKILLS = [
  // ───────────── M0 · อายุ 3–4 (อนุบาล 1) ─────────────
  {
    id: 'M0.count5', level: 0, strand: 'number', game: 'math-count-garden', std: 'ECE มฐ.10 นับ 1–5 · CCSS K.CC.5',
    title: { th: 'นับจำนวน 1–5', en: 'Count to 5' },
    gen(r) {
      const it = r.pick(ITEMS); const n = r.int(1, 5);
      return {
        sig: `${it.em}${n}`,
        th: `นับ${it.th}กันนะ มีกี่${it.cls}?`, en: `Count the ${it.pl}. How many?`,
        visual: { kind: 'objects', em: it.em, n, countTap: true },
        ...num(r, n, [n + 1, n - 1]),
        hints: [{ th: `แตะ${it.th}ทีละ${it.cls} แล้วนับไปด้วยกัน หนึ่ง สอง สาม...`, en: 'Tap each one and count: one, two, three...' }],
        explain: { th: `นับได้ ${n} ${it.cls}`, en: `There are ${n}.` }
      };
    }
  },
  {
    id: 'M0.subitize3', level: 0, strand: 'number', game: 'math-count-garden', std: 'ECE มฐ.10 · CCSS K.CC.4',
    title: { th: 'ดูแวบเดียวรู้จำนวน (1–3)', en: 'See it quick (1–3)' },
    gen(r) {
      const n = r.int(1, 3);
      return {
        sig: `d${n}`,
        th: 'ดูจุดแล้วบอกเลยนะ มีกี่จุด?', en: 'Look! How many dots?',
        visual: { kind: 'dots', n },
        ...num(r, n, [1, 2, 3, 4].filter((x) => x !== n)),
        hints: [{ th: 'ชี้ทีละจุดแล้วนับนะ', en: 'Point and count.' }],
        explain: { th: `มี ${n} จุด`, en: `${n} dots.` }
      };
    }
  },
  {
    id: 'M0.moreless5', level: 0, strand: 'number', game: 'math-more-less', std: 'ECE มฐ.10 เปรียบเทียบจำนวน · CCSS K.CC.6',
    title: { th: 'มากกว่า / น้อยกว่า', en: 'More or less' },
    gen(r) {
      const it = r.pick(ITEMS);
      let a = r.int(1, 5); let b = r.int(1, 5);
      while (Math.abs(a - b) < 2) { a = r.int(1, 5); b = r.int(1, 5); }
      const askMore = r.chance(0.6);
      const ans = (askMore ? a > b : a < b) ? 'left' : 'right';
      return {
        sig: `${a}-${b}-${askMore}`,
        th: `ฝั่งไหนมี${it.th}${askMore ? 'มากกว่า' : 'น้อยกว่า'}?`, en: `Which side has ${askMore ? 'more' : 'fewer'}?`,
        visual: { kind: 'compare', left: { em: it.em, n: a }, right: { em: it.em, n: b } },
        choices: [sideChoice('left', 'ฝั่งซ้าย', '👈'), sideChoice('right', 'ฝั่งขวา', '👉')],
        answer: ans, answerKind: 'choice',
        hints: [{ th: 'นับทีละฝั่งนะ ฝั่งซ้ายกี่อัน ฝั่งขวากี่อัน', en: 'Count each side.' }],
        explain: { th: `ซ้าย ${a} ขวา ${b}`, en: `Left ${a}, right ${b}.` }
      };
    }
  },
  {
    id: 'M0.shape3', level: 0, strand: 'geometry', game: 'math-shape-safari', std: 'ECE มฐ.10 รูปเรขาคณิต · CCSS K.G.2',
    title: { th: 'วงกลม สามเหลี่ยม สี่เหลี่ยม', en: 'Circle, triangle, square' },
    gen(r) {
      const keys = ['circle', 'triangle', 'square'];
      const k = r.pick(keys);
      return {
        sig: k,
        th: `แตะรูป${SHAPES_2D[k].th}`, en: `Tap the ${SHAPES_2D[k].en}!`,
        choices: r.shuffle(keys.map(shapeChoice)), answer: k, answerKind: 'choice',
        hints: [{ th: k === 'circle' ? 'วงกลมกลมๆ ไม่มีมุมเลย' : k === 'triangle' ? 'สามเหลี่ยมมี 3 มุม' : 'สี่เหลี่ยมจัตุรัสมี 4 ด้านยาวเท่ากัน', en: k === 'circle' ? 'Round, no corners.' : k === 'triangle' ? '3 corners.' : '4 equal sides.' }],
        explain: { th: `นี่คือรูป${SHAPES_2D[k].th}`, en: `This is a ${SHAPES_2D[k].en}.` }
      };
    }
  },
  {
    id: 'M0.bigsmall', level: 0, strand: 'measurement', game: 'math-measure-lab', std: 'ECE มฐ.10 ใหญ่–เล็ก · CCSS K.MD.2',
    title: { th: 'ใหญ่ / เล็ก', en: 'Big or small' },
    gen(r) {
      const it = r.pick(ITEMS); const askBig = r.chance(0.5);
      return {
        sig: `${it.em}${askBig}`,
        th: `${it.th}อันไหน${askBig ? 'ใหญ่กว่า' : 'เล็กกว่า'}?`, en: `Which one is ${askBig ? 'bigger' : 'smaller'}?`,
        choices: r.shuffle([
          { key: 'big', label: '', em: it.em, scale: 1.7, accept: ['ใหญ่', 'big'] },
          { key: 'small', label: '', em: it.em, scale: 0.75, accept: ['เล็ก', 'small'] }
        ]),
        answer: askBig ? 'big' : 'small', answerKind: 'choice',
        hints: [{ th: 'ดูให้ดีนะ อันไหนตัวโต อันไหนตัวจิ๋ว', en: 'Look closely!' }],
        explain: { th: askBig ? 'อันที่ใหญ่กว่า' : 'อันที่เล็กกว่า', en: askBig ? 'The big one.' : 'The small one.' }
      };
    }
  },
  {
    id: 'M0.patternAB', level: 0, strand: 'pattern', game: 'math-pattern-train', std: 'ECE มฐ.10 แบบรูป · ค 1.2 ป.1/1',
    title: { th: 'แบบรูป AB', en: 'AB patterns' },
    gen(r) {
      const [a, b] = pick2(r); const [c] = pick2(r).filter((x) => x.em !== a.em && x.em !== b.em).concat(ITEMS.filter((x) => x.em !== a.em && x.em !== b.em));
      const len = r.int(4, 5);
      const seq = Array.from({ length: len }, (_, i) => (i % 2 ? b.em : a.em));
      const nextEm = len % 2 ? b.em : a.em;
      const mk = (x) => ({ key: x.em, label: '', em: x.em, accept: [x.th, x.en] });
      return {
        sig: `${a.em}${b.em}${len}`,
        th: 'ตู้ต่อไปต้องเป็นอะไรนะ?', en: 'What comes next?',
        visual: { kind: 'pattern', seq: [...seq, '?'] },
        choices: r.shuffle([mk(a), mk(b), mk(c)]), answer: nextEm, answerKind: 'choice',
        hints: [{ th: `พูดตามจังหวะนะ ${a.th} ${b.th} ${a.th} ${b.th}...`, en: `Say it: ${a.en}, ${b.en}, ${a.en}, ${b.en}...` }],
        explain: { th: 'สลับกันไปเรื่อยๆ', en: 'They take turns.' }
      };
    }
  },

  // ───────────── M1 · อายุ 4–5 (อนุบาล 2) ─────────────
  {
    id: 'M1.count10', level: 1, strand: 'number', game: 'math-count-garden', std: 'ECE มฐ.10 นับ 1–10 · CCSS K.CC.5',
    title: { th: 'นับจำนวน 1–10', en: 'Count to 10' },
    gen(r) {
      const it = r.pick(ITEMS); const n = r.int(4, 10);
      return {
        sig: `${it.em}${n}`,
        th: `มี${it.th}กี่${it.cls}?`, en: `How many ${it.pl}?`,
        visual: { kind: 'objects', em: it.em, n, countTap: true },
        ...num(r, n, [n + 1, n - 1]),
        hints: [{ th: `แตะทีละ${it.cls} อันที่แตะแล้วจะมีเลขขึ้นมานะ`, en: 'Tap each one to count.' }],
        explain: { th: `นับได้ ${n} ${it.cls}`, en: `${n} ${it.pl}.` }
      };
    }
  },
  {
    id: 'M1.numeral10', level: 1, strand: 'number', game: 'math-count-garden', std: 'ECE มฐ.10 ตัวเลขฮินดูอารบิก/ไทย 0–10 · CCSS K.CC.3',
    title: { th: 'ตัวเลขกับจำนวน', en: 'Match the number' },
    gen(r) {
      const it = r.pick(ITEMS); const n = r.int(1, 9);
      const others = [n + 1, n - 1, n + 2].filter((x) => x >= 1 && x <= 10);
      const mk = (k) => ({ key: String(k), label: '', repeat: { em: it.em, n: k }, value: k });
      const choices = r.shuffle([mk(n), ...r.sample(others, 2).map(mk)]);
      return {
        sig: `${it.em}${n}`,
        th: `แตะกลุ่มที่มี${it.th} ${n} ${it.cls}`, en: `Find the group with ${n} ${K.plural(it, n)}.`,
        expr: String(n), choices, answer: String(n), answerKind: 'number',
        hints: [{ th: 'นับแต่ละกลุ่มดูนะ', en: 'Count each group.' }],
        explain: { th: `เลข ${n} คือ ${n} ${it.cls}`, en: `${n} means ${n}.` }
      };
    }
  },
  {
    id: 'M1.after10', level: 1, strand: 'number', game: 'math-count-garden', std: 'ECE มฐ.10 เรียงลำดับจำนวน · CCSS K.CC.2',
    title: { th: 'เลขถัดไป', en: 'What comes next?' },
    gen(r) {
      const n = r.int(1, 9);
      return {
        sig: `a${n}`,
        th: `นับต่อนะ ถัดจาก ${n} คือเลขอะไร?`, en: `What comes after ${n}?`,
        visual: { kind: 'numberline', from: 0, to: 10, hide: n + 1 },
        ...num(r, n + 1, [n - 1, n + 2, n]),
        hints: [{ th: `นับดังๆ ... ${Math.max(0, n - 2)}, ${n - 1}, ${n}, ...`, en: `Count: ${n - 1}, ${n}, ...` }],
        explain: { th: `${n} แล้วต่อด้วย ${n + 1}`, en: `After ${n} comes ${n + 1}.` }
      };
    }
  },
  {
    id: 'M1.compare10', level: 1, strand: 'number', game: 'math-more-less', std: 'ECE มฐ.10 · CCSS K.CC.7',
    title: { th: 'เลขไหนมากกว่า (ถึง 10)', en: 'Bigger number to 10' },
    gen(r) {
      let a = r.int(0, 10); let b = r.int(0, 10);
      while (a === b) b = r.int(0, 10);
      const askMore = r.chance(0.6); const ans = askMore ? Math.max(a, b) : Math.min(a, b);
      const it = r.pick(ITEMS);
      return {
        sig: `${Math.min(a, b)}-${Math.max(a, b)}-${askMore}`,
        th: `เลขไหน${askMore ? 'มากกว่า' : 'น้อยกว่า'}?`, en: `Which number is ${askMore ? 'bigger' : 'smaller'}?`,
        visual: { kind: 'compare', left: { em: it.em, n: a, label: String(a) }, right: { em: it.em, n: b, label: String(b) } },
        choices: r.shuffle([a, b]).map((v) => ({ key: String(v), label: String(v), value: v })), answer: String(ans), answerKind: 'number',
        hints: [{ th: 'ดูภาพใต้ตัวเลขนะ ฝั่งไหนมีเยอะกว่า', en: 'Look at the pictures.' }],
        explain: { th: `${Math.max(a, b)} มากกว่า ${Math.min(a, b)}`, en: `${Math.max(a, b)} is more than ${Math.min(a, b)}.` }
      };
    }
  },
  {
    id: 'M1.patternABC', level: 1, strand: 'pattern', game: 'math-pattern-train', std: 'ECE มฐ.10 แบบรูป · ค 1.2 ป.1/1',
    title: { th: 'แบบรูป AAB / ABC', en: 'AAB & ABC patterns' },
    gen(r) {
      const items = r.sample(ITEMS, 3);
      const unit = r.chance(0.5) ? [items[0], items[0], items[1]] : [items[0], items[1], items[2]];
      const len = r.int(5, 7);
      const seq = Array.from({ length: len }, (_, i) => unit[i % unit.length].em);
      const next = unit[len % unit.length];
      const pool = [...new Map([...unit, r.pick(ITEMS.filter((x) => !unit.includes(x)))].map((x) => [x.em, x])).values()];
      const mk = (x) => ({ key: x.em, label: '', em: x.em, accept: [x.th, x.en] });
      return {
        sig: `${unit.map((x) => x.em).join('')}${len}`,
        th: 'ต่อไปเป็นอะไร?', en: 'What comes next?',
        visual: { kind: 'pattern', seq: [...seq, '?'] },
        choices: textChoices(r, mk(next), pool.map(mk), 3), answer: next.em, answerKind: 'choice',
        hints: [{ th: `ชุดที่ซ้ำคือ ${unit.map((x) => x.th).join(' ')}`, en: `The repeating part is ${unit.map((x) => x.en).join(', ')}.` }],
        explain: { th: 'แบบรูปซ้ำทีละชุด', en: 'The group repeats.' }
      };
    }
  },
  {
    id: 'M1.shape5', level: 1, strand: 'geometry', game: 'math-shape-safari', std: 'ECE มฐ.10 · ค 2.2 ป.1/1 (วงรี สี่เหลี่ยมผืนผ้า)',
    title: { th: 'รูปเรขาคณิต 5 แบบ', en: '5 shapes' },
    gen(r) {
      const keys = Object.keys(SHAPES_2D);
      const k = r.pick(keys);
      return {
        sig: k,
        th: `อันไหนคือรูป${SHAPES_2D[k].th}?`, en: `Which one is the ${SHAPES_2D[k].en}?`,
        choices: textChoices(r, shapeChoice(k), keys.map(shapeChoice), 4), answer: k, answerKind: 'choice',
        hints: [{ th: { circle: 'กลมดิก ไม่มีมุม', oval: 'กลมยาวๆ เหมือนไข่', triangle: 'มี 3 ด้าน 3 มุม', square: '4 ด้านยาวเท่ากันหมด', rectangle: '4 ด้าน ด้านยาวคู่ ด้านสั้นคู่' }[k], en: 'Look at the sides and corners.' }],
        explain: { th: `รูป${SHAPES_2D[k].th}`, en: `The ${SHAPES_2D[k].en}.` }
      };
    }
  },

  // ───────────── M2 · อายุ 5–6 (อนุบาล 3) ─────────────
  {
    id: 'M2.count20', level: 2, strand: 'number', game: 'math-count-garden', std: 'ECE มฐ.10 นับ 1–20 · CCSS K.CC.5',
    title: { th: 'นับจำนวนถึง 20', en: 'Count to 20' },
    gen(r) {
      const it = r.pick(ITEMS); const n = r.int(11, 20);
      return {
        sig: `${it.em}${n}`,
        th: `มี${it.th}ทั้งหมดกี่${it.cls}? (นับทีละ 10 ก่อนนะ)`, en: `How many ${it.pl}? Count ten first!`,
        visual: { kind: 'tenframe', filled: n, em: it.em },
        ...num(r, n, [n + 1, n - 1, n + 10 <= 20 ? n + 10 : n - 10]),
        hints: [{ th: 'กรอบแรกเต็มแล้ว คือ 10 นับต่อจาก 10 นะ', en: 'The full frame is 10. Count on from 10.' }],
        explain: { th: `10 กับอีก ${n - 10} เป็น ${n}`, en: `10 and ${n - 10} more is ${n}.` }
      };
    }
  },
  {
    id: 'M2.add10', level: 2, strand: 'operations', game: 'math-story-sums', std: 'ECE มฐ.10 การรวมกลุ่ม · CCSS K.OA.2',
    title: { th: 'การบวกไม่เกิน 10 (ภาพ)', en: 'Adding within 10' },
    gen(r) {
      const it = r.pick(ITEMS); const a = r.int(1, 6); const b = r.int(1, 10 - a);
      const kid = r.pick(KIDS);
      return {
        sig: `${a}+${b}`,
        th: `${kid.th}มี${it.th} ${a} ${it.cls} ได้เพิ่มอีก ${b} ${it.cls} รวมเป็นกี่${it.cls}?`, en: `${kid.en} has ${a} ${K.plural(it, a)} and gets ${b} more. How many now?`,
        expr: `${a} + ${b} = ?`, visual: { kind: 'add', em: it.em, a, b },
        ...num(r, a + b, [a + b + 1, a + b - 1, Math.abs(a - b)]),
        hints: [{ th: `นับ${it.th}ทั้งสองกลุ่มรวมกันนะ`, en: 'Count both groups together.' }, { th: `เริ่มที่ ${a} แล้วนับต่ออีก ${b}`, en: `Start at ${a} and count on ${b}.` }],
        explain: { th: `${a} + ${b} = ${a + b}`, en: `${a} + ${b} = ${a + b}` }
      };
    }
  },
  {
    id: 'M2.sub10', level: 2, strand: 'operations', game: 'math-story-sums', std: 'ECE มฐ.10 การแยกกลุ่ม · CCSS K.OA.2',
    title: { th: 'การลบไม่เกิน 10 (ภาพ)', en: 'Taking away within 10' },
    gen(r) {
      const it = r.pick(ITEMS); const a = r.int(3, 10); const b = r.int(1, a - 1);
      return {
        sig: `${a}-${b}`,
        th: `มี${it.th} ${a} ${it.cls} หายไป ${b} ${it.cls} เหลือกี่${it.cls}?`, en: `${a} ${it.pl}, ${b} go away. How many are left?`,
        expr: `${a} − ${b} = ?`, visual: { kind: 'sub', em: it.em, a, b },
        ...num(r, a - b, [a - b + 1, a - b - 1, a + b]),
        hints: [{ th: 'นับเฉพาะอันที่ไม่ได้ขีดฆ่านะ', en: 'Count the ones that are not crossed out.' }],
        explain: { th: `${a} − ${b} = ${a - b}`, en: `${a} − ${b} = ${a - b}` }
      };
    }
  },
  {
    id: 'M2.make10', level: 2, strand: 'operations', game: 'math-ten-frame', std: 'CCSS K.OA.4 (เติมให้ครบ 10) · ค 1.1 ป.1/4',
    title: { th: 'เติมให้ครบ 10', en: 'Make 10' },
    gen(r) {
      const n = r.int(1, 9);
      return {
        sig: `m${n}`,
        th: `กรอบนี้มี ${n} ช่อง ต้องเติมอีกกี่ช่องถึงจะครบ 10?`, en: `${n} are filled. How many more make 10?`,
        expr: `${n} + ? = 10`, visual: { kind: 'tenframe', filled: n, em: '🔴' },
        ...num(r, 10 - n, [n, 10 - n + 1, 10 - n - 1]),
        hints: [{ th: 'นับช่องที่ยังว่างอยู่นะ', en: 'Count the empty boxes.' }],
        explain: { th: `${n} + ${10 - n} = 10`, en: `${n} + ${10 - n} = 10` }
      };
    }
  },
  {
    id: 'M2.longshort', level: 2, strand: 'measurement', game: 'math-measure-lab', std: 'ECE มฐ.10 ยาว–สั้น · ค 2.1 ป.1/1',
    title: { th: 'ยาวที่สุด / สั้นที่สุด', en: 'Longest & shortest' },
    gen(r) {
      const cols = r.sample(COLORS, 3);
      const lens = r.sample([3, 5, 7, 9, 10], 3);
      const bars = cols.map((c, i) => ({ key: c.key, len: lens[i], color: c.hex }));
      const askLong = r.chance(0.5);
      const target = bars.reduce((p, q) => ((askLong ? q.len > p.len : q.len < p.len) ? q : p));
      const tc = cols.find((c) => c.key === target.key);
      return {
        sig: `${lens.join('')}${askLong}`,
        th: `เส้นสีไหน${askLong ? 'ยาวที่สุด' : 'สั้นที่สุด'}?`, en: `Which line is the ${askLong ? 'longest' : 'shortest'}?`,
        visual: { kind: 'bars', bars },
        choices: r.shuffle(cols.map(colorChoice)), answer: tc.key, answerKind: 'choice',
        hints: [{ th: 'ดูปลายเส้นนะ ทุกเส้นเริ่มที่จุดเดียวกัน', en: 'They all start at the same place — look at the ends.' }],
        explain: { th: `${tc.th}${askLong ? 'ยาวที่สุด' : 'สั้นที่สุด'}`, en: `The ${tc.en} one.` }
      };
    }
  },
  {
    id: 'M2.pattern_num', level: 2, strand: 'pattern', game: 'math-pattern-train', std: 'ค 1.2 ป.1/1 แบบรูปเพิ่มขึ้น/ลดลงทีละ 1',
    title: { th: 'แบบรูปจำนวน', en: 'Number patterns' },
    gen(r) {
      const step = r.pick([1, 1, 2, -1]); const start = step < 0 ? r.int(8, 15) : r.int(0, 10);
      const seq = Array.from({ length: 5 }, (_, i) => start + i * step);
      const hide = r.int(2, 4); const ans = seq[hide];
      return {
        sig: `${start}${step}${hide}`,
        th: `เลขที่หายไปคืออะไร? (${step > 0 ? 'เพิ่มขึ้น' : 'ลดลง'}ทีละ ${Math.abs(step)})`, en: `What number is missing?`,
        visual: { kind: 'pattern', seq: seq.map((v, i) => (i === hide ? '?' : String(v))) },
        ...num(r, ans, [ans + step, ans - step, ans + 1]),
        hints: [{ th: `ดูว่าแต่ละตัว${step > 0 ? 'เพิ่ม' : 'ลด'}ทีละเท่าไร`, en: 'How much does it change each time?' }],
        explain: { th: `${seq.join(', ')}`, en: `${seq.join(', ')}` }
      };
    }
  },

  // ───────────── M3 · อายุ 6–7 (ป.1) ─────────────
  {
    id: 'M3.placevalue', level: 3, strand: 'number', game: 'math-block-builder', std: 'ค 1.1 ป.1/1 หลักสิบ หลักหน่วย',
    title: { th: 'หลักสิบ หลักหน่วย', en: 'Tens and ones' },
    gen(r) {
      const t = r.int(1, 9); const o = r.int(0, 9); const n = t * 10 + o;
      return {
        sig: `pv${n}`,
        th: `แท่งสิบ ${t} แท่ง กับก้อนหน่วย ${o} ก้อน เป็นจำนวนเท่าไร?`, en: `${t} tens and ${o} ones make what number?`,
        visual: { kind: 'blocks', hundreds: 0, tens: t, ones: o },
        ...num(r, n, [K.swapDigits(n), n + 10, n - 10, t + o].filter((x) => x !== null)),
        hints: [{ th: 'นับแท่งสิบก่อน สิบ ยี่สิบ สามสิบ... แล้วนับก้อนหน่วยต่อ', en: 'Count tens first: 10, 20, 30... then the ones.' }],
        explain: { th: `${t} สิบ กับ ${o} หน่วย = ${n}`, en: `${t} tens + ${o} ones = ${n}` }
      };
    }
  },
  {
    id: 'M3.compare100', level: 3, strand: 'number', game: 'math-more-less', std: 'ค 1.1 ป.1/2 ใช้เครื่องหมาย = ≠ > <',
    title: { th: 'เปรียบเทียบจำนวน (> < =)', en: 'Compare with > < =' },
    gen(r) {
      const a = r.int(10, 99); let b = r.chance(0.15) ? a : r.int(10, 99);
      if (r.chance(0.4) && a !== b) b = (a % 10) * 10 + Math.floor(a / 10) || b; // same digits swapped
      return {
        sig: `${a}?${b}`,
        th: `เติมเครื่องหมายให้ถูกนะ ${a} ☐ ${b}`, en: `${a} ☐ ${b} — which sign?`,
        expr: `${a} ☐ ${b}`,
        choices: symbolChoices(), answer: cmpSym(a, b), answerKind: 'choice',
        hints: [{ th: 'ดูหลักสิบก่อน ถ้าเท่ากันค่อยดูหลักหน่วย', en: 'Look at the tens first, then the ones.' }, { th: 'ปากจระเข้อ้าหาจำนวนที่มากกว่าเสมอ 🐊', en: 'The crocodile mouth opens to the bigger number.' }],
        explain: { th: `${a} ${cmpSym(a, b)} ${b}`, en: `${a} ${cmpSym(a, b)} ${b}` }
      };
    }
  },
  {
    id: 'M3.order', level: 3, strand: 'number', game: 'math-more-less', std: 'ค 1.1 ป.1/3 เรียงลำดับจำนวน 3–5 จำนวน',
    title: { th: 'มากที่สุด / น้อยที่สุด', en: 'Greatest & least' },
    gen(r) {
      const set = new Set(); while (set.size < 4) set.add(r.int(5, 99));
      const vals = [...set]; const askMax = r.chance(0.5);
      const ans = askMax ? Math.max(...vals) : Math.min(...vals);
      return {
        sig: vals.sort().join(',') + askMax,
        th: `จำนวนไหน${askMax ? 'มากที่สุด' : 'น้อยที่สุด'}?`, en: `Which is the ${askMax ? 'greatest' : 'least'}?`,
        choices: r.shuffle(vals).map((v) => ({ key: String(v), label: String(v), value: v })), answer: String(ans), answerKind: 'number',
        hints: [{ th: 'เทียบหลักสิบก่อนนะ', en: 'Compare the tens first.' }],
        explain: { th: `${ans} ${askMax ? 'มากที่สุด' : 'น้อยที่สุด'}`, en: `${ans}.` }
      };
    }
  },
  {
    id: 'M3.add100', level: 3, strand: 'operations', game: 'math-story-sums', std: 'ค 1.1 ป.1/5 โจทย์ปัญหาการบวก (ไม่เกิน 100)',
    title: { th: 'บวกไม่เกิน 100', en: 'Add within 100' },
    gen(r) {
      const regroup = r.chance(0.5);
      let a; let b;
      do { a = r.int(11, 69); b = r.int(3, 39); } while (a + b > 99 || (((a % 10) + (b % 10)) >= 10) !== regroup);
      const it = r.pick(ITEMS); const kid = r.pick(KIDS);
      const noCarry = Math.floor((a + b) / 10) * 10 - 10 + ((a + b) % 10);
      return {
        sig: `${a}+${b}`,
        th: `${kid.th}มี${it.th} ${a} ${it.cls} แม่ให้อีก ${b} ${it.cls} มีทั้งหมดกี่${it.cls}?`, en: `${kid.en} has ${a} ${it.pl} and gets ${b} more. How many altogether?`,
        expr: `${a} + ${b} = ?`, visual: { kind: 'blocks', hundreds: 0, tens: Math.floor(a / 10), ones: a % 10, plusTens: Math.floor(b / 10), plusOnes: b % 10 },
        ...num(r, a + b, [regroup ? noCarry : a + b + 10, a + b + 1, a + b - 1]),
        hints: [{ th: 'บวกหลักหน่วยก่อน แล้วค่อยบวกหลักสิบ', en: 'Add the ones first, then the tens.' }, regroup ? { th: `หลักหน่วย ${a % 10} + ${b % 10} = ${(a % 10) + (b % 10)} ครบสิบแล้ว ทด 1 ไปหลักสิบนะ`, en: `${a % 10} + ${b % 10} = ${(a % 10) + (b % 10)}: carry 1 ten!` } : { th: `หน่วย ${a % 10} + ${b % 10} สิบ ${Math.floor(a / 10)} + ${Math.floor(b / 10)}`, en: 'Ones, then tens.' }],
        explain: { th: `${a} + ${b} = ${a + b}`, en: `${a} + ${b} = ${a + b}` }
      };
    }
  },
  {
    id: 'M3.sub100', level: 3, strand: 'operations', game: 'math-story-sums', std: 'ค 1.1 ป.1/5 โจทย์ปัญหาการลบ (ไม่เกิน 100)',
    title: { th: 'ลบไม่เกิน 100', en: 'Subtract within 100' },
    gen(r) {
      const regroup = r.chance(0.5);
      let a; let b;
      do { a = r.int(20, 99); b = r.int(3, a - 5); } while (((a % 10) < (b % 10)) !== regroup);
      const it = r.pick(ITEMS);
      const flipErr = Math.abs(Math.floor(a / 10) - Math.floor(b / 10)) * 10 + Math.abs((a % 10) - (b % 10));
      return {
        sig: `${a}-${b}`,
        th: `มี${it.th} ${a} ${it.cls} แจกเพื่อนไป ${b} ${it.cls} เหลือกี่${it.cls}?`, en: `${a} ${it.pl}, you give away ${b}. How many are left?`,
        expr: `${a} − ${b} = ?`,
        ...num(r, a - b, [regroup ? flipErr : a - b + 10, a - b + 1, a - b - 1]),
        hints: [{ th: 'ลบหลักหน่วยก่อนนะ', en: 'Subtract the ones first.' }, regroup ? { th: `${a % 10} ลบ ${b % 10} ไม่พอ ขอยืมจากหลักสิบมา 1 สิบ`, en: `Not enough ones — borrow a ten.` } : { th: 'แล้วลบหลักสิบ', en: 'Then the tens.' }],
        explain: { th: `${a} − ${b} = ${a - b}`, en: `${a} − ${b} = ${a - b}` }
      };
    }
  },
  {
    id: 'M3.missing', level: 3, strand: 'operations', game: 'math-story-sums', std: 'ค 1.1 ป.1/4 หาค่าตัวไม่ทราบค่าในประโยคสัญลักษณ์',
    title: { th: 'หาตัวไม่ทราบค่า □', en: 'Find the missing number' },
    gen(r) {
      const add = r.chance(0.5); const a = r.int(2, 40); const b = r.int(2, 40);
      const expr = add ? `□ + ${b} = ${a + b}` : `${a + b} − □ = ${a}`;
      const ans = add ? a : b;
      return {
        sig: expr,
        th: `□ แทนเลขอะไร? ${expr}`, en: `What number goes in the box? ${expr}`,
        expr,
        ...num(r, ans, [a + b + b, ans + 1, ans - 1, add ? a + 2 * b : a + b + a]),
        hints: [{ th: add ? `เลขอะไรบวก ${b} แล้วได้ ${a + b}? ลองนับถอยหลังจาก ${a + b} ไป ${b}` : `${a + b} ลบเท่าไรเหลือ ${a}? ลองคิด ${a} + ? = ${a + b}`, en: add ? `What plus ${b} makes ${a + b}?` : `${a} + ? = ${a + b}` }],
        explain: { th: add ? `${a} + ${b} = ${a + b}` : `${a + b} − ${b} = ${a}`, en: add ? `${a} + ${b} = ${a + b}` : `${a + b} − ${b} = ${a}` }
      };
    }
  },
  {
    id: 'M3.pattern10', level: 3, strand: 'pattern', game: 'math-pattern-train', std: 'ค 1.2 ป.1/1 แบบรูปเพิ่ม/ลดทีละ 1 และทีละ 10',
    title: { th: 'แบบรูปทีละ 1 และทีละ 10', en: 'Count by 1s and 10s' },
    gen(r) {
      const step = r.pick([10, 10, -10, 1, -1, 5, 2]);
      const start = step > 0 ? r.int(1, 99 - step * 5) : r.int(Math.abs(step) * 5 + 1, 99);
      const seq = Array.from({ length: 5 }, (_, i) => start + i * step);
      const hide = r.int(1, 4); const ans = seq[hide];
      return {
        sig: `${start}${step}${hide}`,
        th: 'เลขที่หายไปคืออะไร?', en: 'What is the missing number?',
        visual: { kind: 'pattern', seq: seq.map((v, i) => (i === hide ? '?' : String(v))) },
        ...num(r, ans, [ans + 1, ans - 1, ans + step, ans - step]),
        hints: [{ th: 'ดูเลขสองตัวที่อยู่ติดกัน ต่างกันเท่าไร', en: 'How much does it go up or down?' }],
        explain: { th: `${step > 0 ? 'เพิ่ม' : 'ลด'}ทีละ ${Math.abs(step)}: ${seq.join(', ')}`, en: seq.join(', ') }
      };
    }
  },
  {
    id: 'M3.shape3d', level: 3, strand: 'geometry', game: 'math-shape-safari', std: 'ค 2.2 ป.1/1 ทรงกลม ทรงกระบอก กรวย ทรงสี่เหลี่ยมมุมฉาก',
    title: { th: 'รูปเรขาคณิตสามมิติ', en: '3D shapes' },
    gen(r) {
      const S = [
        { key: 'sphere', th: 'ทรงกลม', en: 'sphere', ems: ['⚽', '🏀', '🌍', '🍊'] },
        { key: 'cylinder', th: 'ทรงกระบอก', en: 'cylinder', ems: ['🥫', '🔋', '🪵'] },
        { key: 'cone', th: 'กรวย', en: 'cone', ems: ['🍦', '🎉'] },
        { key: 'cuboid', th: 'ทรงสี่เหลี่ยมมุมฉาก', en: 'cuboid', ems: ['📦', '🎁', '🧱'] }
      ];
      const s = r.pick(S); const em = r.pick(s.ems);
      const mk = (x) => ({ key: x.key, label: x.th, accept: [x.th, x.en] });
      return {
        sig: em,
        th: `${em} มีรูปร่างเป็นทรงอะไร?`, en: `What 3D shape is ${em}?`,
        visual: { kind: 'emoji', em },
        choices: textChoices(r, mk(s), S.map(mk), 3), answer: s.key, answerKind: 'choice',
        hints: [{ th: 'ลองนึกว่าถ้ากลิ้งได้ไหม มีมุมแหลมไหม', en: 'Can it roll? Does it have corners?' }],
        explain: { th: `${em} เป็น${s.th}`, en: `${em} is a ${s.en}.` }
      };
    }
  },
  {
    id: 'M3.length_cm', level: 3, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.1/1 วัดความยาวเป็นเซนติเมตร',
    title: { th: 'วัดความยาวเป็นเซนติเมตร', en: 'Measure in cm' },
    gen(r) {
      const cm = r.int(2, 12); const em = r.pick(['✏️', '🖍️', '🥕', '🐛', '🔑']);
      return {
        sig: `${em}${cm}`,
        th: 'สิ่งนี้ยาวกี่เซนติเมตร?', en: 'How many centimetres long is it?',
        visual: { kind: 'ruler', cm, em },
        ...num(r, cm, [cm + 1, cm - 1, cm + 2]),
        hints: [{ th: 'ดูว่าปลายอีกด้านตรงกับเลขอะไรบนไม้บรรทัด (เริ่มที่ 0)', en: 'It starts at 0. Where does it end?' }],
        explain: { th: `ยาว ${cm} เซนติเมตร`, en: `${cm} cm long.` }
      };
    }
  },
  {
    id: 'M3.pictograph', level: 3, strand: 'data', game: 'math-graph-detective', std: 'ค 3.1 ป.1/1 แผนภูมิรูปภาพ (1 รูปแทน 1 หน่วย)',
    title: { th: 'แผนภูมิรูปภาพ', en: 'Picture graphs' },
    gen(r) {
      const its = r.sample(ITEMS.slice(0, 9), 3); const counts = its.map(() => r.int(1, 8));
      const q = r.int(0, 2); const i = r.int(0, 2); let j = r.int(0, 2); while (j === i) j = r.int(0, 2);
      const rows = its.map((it, k) => ({ label: it.th, em: it.em, count: counts[k] }));
      let th; let en; let ans; let mistakes;
      if (q === 0) { th = `มี${its[i].th}กี่${its[i].cls}?`; en = `How many ${its[i].pl}?`; ans = counts[i]; mistakes = [counts[j], ans + 1]; }
      else if (q === 1) { const [x, y] = counts[i] >= counts[j] ? [i, j] : [j, i]; th = `${its[x].th}มากกว่า${its[y].th}กี่${its[x].cls}?`; en = `How many more ${its[x].pl} than ${its[y].pl}?`; ans = counts[x] - counts[y]; mistakes = [counts[x] + counts[y], counts[x]]; }
      else { th = `${its[i].th}กับ${its[j].th}รวมกันมีเท่าไร?`; en = `${its[i].pl} and ${its[j].pl} together?`; ans = counts[i] + counts[j]; mistakes = [Math.abs(counts[i] - counts[j]), ans + 1]; }
      return {
        sig: `${counts.join('')}${q}${i}${j}`,
        th, en, visual: { kind: 'pictograph', rows, key: 1 },
        ...num(r, ans, mistakes),
        hints: [{ th: 'นับรูปในแถวนั้นทีละรูปนะ (1 รูปแทน 1)', en: 'Count the pictures in that row.' }],
        explain: { th: `คำตอบคือ ${ans}`, en: `The answer is ${ans}.` }
      };
    }
  },

  // ───────────── M4 · อายุ 7–8 (ป.2) ─────────────
  {
    id: 'M4.placevalue1000', level: 4, strand: 'number', game: 'math-block-builder', std: 'ค 1.1 ป.2/1 จำนวนนับไม่เกิน 1,000',
    title: { th: 'ค่าประจำหลักถึง 1,000', en: 'Place value to 1,000' },
    gen(r) {
      const n = r.int(101, 999); const s = String(n); const pos = r.int(0, 2); const d = Number(s[pos]);
      if (d === 0) return this.gen(r);
      const value = d * 10 ** (2 - pos); const names = ['หลักร้อย', 'หลักสิบ', 'หลักหน่วย'];
      return {
        sig: `${n}@${pos}`,
        th: `เลข ${d} ใน ${n} อยู่${names[pos]} มีค่าเท่าไร?`, en: `In ${n}, what is the value of the ${d}?`,
        expr: String(n), visual: { kind: 'blocks', hundreds: Math.floor(n / 100), tens: Math.floor(n / 10) % 10, ones: n % 10 },
        ...num(r, value, [d, d * 10, d * 100].filter((v) => v !== value)),
        hints: [{ th: 'หลักหน่วยมีค่าเท่าตัวมันเอง หลักสิบคูณ 10 หลักร้อยคูณ 100', en: 'Ones ×1, tens ×10, hundreds ×100.' }],
        explain: { th: `${d} อยู่${names[pos]} มีค่า ${value}`, en: `The ${d} is worth ${value}.` }
      };
    }
  },
  {
    id: 'M4.compare1000', level: 4, strand: 'number', game: 'math-more-less', std: 'ค 1.1 ป.2/2 เปรียบเทียบจำนวนไม่เกิน 1,000',
    title: { th: 'เปรียบเทียบจำนวนถึง 1,000', en: 'Compare to 1,000' },
    gen(r) {
      const a = r.int(100, 999); const b = r.chance(0.5) ? a - (a % 100) + r.int(0, 99) : r.int(100, 999);
      return {
        sig: `${a}?${b}`,
        th: `${a} ☐ ${b} ใช้เครื่องหมายอะไร?`, en: `${a} ☐ ${b}`, expr: `${a} ☐ ${b}`,
        choices: symbolChoices(), answer: cmpSym(a, b), answerKind: 'choice',
        hints: [{ th: 'เทียบหลักร้อยก่อน ถ้าเท่ากันเทียบหลักสิบ แล้วหลักหน่วย', en: 'Hundreds, then tens, then ones.' }],
        explain: { th: `${a} ${cmpSym(a, b)} ${b}`, en: `${a} ${cmpSym(a, b)} ${b}` }
      };
    }
  },
  {
    id: 'M4.addsub1000', level: 4, strand: 'operations', game: 'math-story-sums', std: 'ค 1.1 ป.2/4, ป.2/8 บวกลบ และโจทย์ 2 ขั้นตอนไม่เกิน 1,000',
    title: { th: 'บวก–ลบ ไม่เกิน 1,000', en: 'Add & subtract to 1,000' },
    gen(r) {
      const add = r.chance(0.5); const a = r.int(120, 650); const b = r.int(35, add ? 999 - a : a - 20);
      const ans = add ? a + b : a - b;
      const kid = r.pick(KIDS);
      return {
        sig: `${a}${add ? '+' : '-'}${b}`,
        th: add ? `ร้านมีสมุด ${a} เล่ม ส่งมาเพิ่มอีก ${b} เล่ม รวมเป็นกี่เล่ม?` : `${kid.th}มีเงินออม ${a} บาท ซื้อของไป ${b} บาท เหลือกี่บาท?`,
        en: add ? `A shop has ${a} notebooks and gets ${b} more. How many now?` : `${kid.en} saved ${a} baht and spent ${b}. How much is left?`,
        expr: `${a} ${add ? '+' : '−'} ${b} = ?`,
        ...num(r, ans, add ? [ans - 10, ans + 10, ans - 100] : [ans + 10, ans - 10, ans + 100]),
        hints: [{ th: 'ตั้งหลักให้ตรงกัน หน่วยตรงหน่วย สิบตรงสิบ ร้อยตรงร้อย', en: 'Line up ones, tens and hundreds.' }],
        explain: { th: `${a} ${add ? '+' : '−'} ${b} = ${ans}`, en: `${a} ${add ? '+' : '−'} ${b} = ${ans}` }
      };
    }
  },
  {
    id: 'M4.mult', level: 4, strand: 'operations', game: 'math-array-garden', std: 'ค 1.1 ป.2/5 การคูณจำนวน 1 หลักกับไม่เกิน 2 หลัก',
    title: { th: 'การคูณ (กลุ่มเท่าๆ กัน)', en: 'Multiplication as groups' },
    gen(r) {
      const a = r.int(2, 9); const big = r.chance(0.3); const b = big ? r.int(11, 25) : r.int(2, 9);
      const it = r.pick(ITEMS);
      return {
        sig: `${a}x${b}`,
        th: `มี ${a} ถาด ถาดละ ${b} ${it.cls} มี${it.th}ทั้งหมดกี่${it.cls}?`, en: `${a} trays with ${b} ${it.pl} each. How many in all?`,
        expr: `${a} × ${b} = ?`, visual: a * b <= 45 ? { kind: 'array', rows: a, cols: b, em: it.em } : null,
        ...num(r, a * b, [a + b, a * b + a, a * b - b, a * (b + 1)]),
        hints: [{ th: `บวก ${b} ซ้ำกัน ${a} ครั้ง`, en: `Add ${b}, ${a} times.` }, { th: 'หรือใช้สูตรคูณแม่ ' + a, en: `Use the ${a} times table.` }],
        explain: { th: `${a} × ${b} = ${a * b}`, en: `${a} × ${b} = ${a * b}` }
      };
    }
  },
  {
    id: 'M4.div', level: 4, strand: 'operations', game: 'math-array-garden', std: 'ค 1.1 ป.2/6 การหาร (ตัวตั้งไม่เกิน 2 หลัก ตัวหาร 1 หลัก) ทั้งลงตัวและไม่ลงตัว',
    title: { th: 'การหาร (แบ่งเท่าๆ กัน)', en: 'Sharing equally' },
    gen(r) {
      const d = r.int(2, 9); const q = r.int(2, 9); const rem = r.chance(0.35) ? r.int(1, d - 1) : 0; const n = d * q + rem;
      const it = r.pick(ITEMS); const askRem = rem > 0 && r.chance(0.4);
      return {
        sig: `${n}/${d}${askRem}`,
        th: askRem ? `${it.th} ${n} ${it.cls} แบ่งให้เพื่อน ${d} คนเท่าๆ กัน จะเหลือเศษกี่${it.cls}?` : `${it.th} ${n} ${it.cls} แบ่งให้เพื่อน ${d} คนเท่าๆ กัน ได้คนละกี่${it.cls}?`,
        en: askRem ? `Share ${n} ${it.pl} among ${d} friends. How many are left over?` : `Share ${n} ${it.pl} among ${d} friends. How many each?`,
        expr: rem ? (askRem ? `${n} ÷ ${d} = ${q} เศษ □` : `${n} ÷ ${d} = □ เศษ ${rem}`) : `${n} ÷ ${d} = ?`, visual: n <= 40 ? { kind: 'objects', em: it.em, n } : null,
        ...num(r, askRem ? rem : q, askRem ? [q, rem + 1, d - rem] : [q + 1, q - 1, d, rem ? q + rem : q * 2]),
        hints: [{ th: `แม่ ${d} ตัวไหนใกล้ ${n} ที่สุดแต่ไม่เกิน?`, en: `Which ${d}× fact is closest to ${n}?` }],
        explain: { th: `${n} ÷ ${d} = ${q}${rem ? ` เศษ ${rem}` : ''}`, en: `${n} ÷ ${d} = ${q}${rem ? ` remainder ${rem}` : ''}` }
      };
    }
  },
  {
    id: 'M4.time', level: 4, strand: 'time', game: 'math-clock', std: 'ค 2.1 ป.2/1 บอกเวลา (ชั่วโมง นาที)',
    title: { th: 'อ่านเวลาบนนาฬิกา', en: 'Tell the time' },
    gen(r) {
      const h = r.int(1, 12); const m = r.pick([0, 30, 15, 45, 5, 10, 20, 25, 35, 40, 50, 55]);
      const opts = [timeChoice(h, m), timeChoice(h % 12 + 1, m), timeChoice(m / 5 === 0 ? 12 : m / 5, h * 5 % 60), timeChoice(h, (m + 30) % 60)];
      const uniq = [...new Map(opts.map((o) => [o.key, o])).values()];
      return {
        sig: timeLabel(h, m),
        th: 'นาฬิกาบอกเวลากี่โมงกี่นาที?', en: 'What time is it?',
        visual: { kind: 'clock', h, m },
        choices: textChoices(r, uniq[0], uniq.slice(1), 3), answer: timeLabel(h, m), answerKind: 'time',
        hints: [{ th: 'เข็มสั้นบอกชั่วโมง เข็มยาวบอกนาที (ช่องละ 5 นาที)', en: 'Short hand = hour, long hand = minutes (5 per number).' }],
        explain: { th: `${h} นาฬิกา ${m} นาที`, en: `It is ${timeLabel(h, m)}.` }
      };
    }
  },
  {
    id: 'M4.m_cm', level: 4, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.2/2–3 เมตรและเซนติเมตร',
    title: { th: 'เมตร ↔ เซนติเมตร', en: 'Metres and centimetres' },
    gen(r) {
      const m = r.int(1, 5); const cm = r.int(5, 95);
      return {
        sig: `${m}m${cm}`,
        th: `${m} เมตร ${cm} เซนติเมตร เท่ากับกี่เซนติเมตร?`, en: `${m} m ${cm} cm = how many cm?`,
        expr: `${m} ม. ${cm} ซม. = ? ซม.`,
        ...num(r, m * 100 + cm, [m * 10 + cm, m + cm, m * 1000 + cm]),
        hints: [{ th: '1 เมตร = 100 เซนติเมตร', en: '1 m = 100 cm' }],
        explain: { th: `${m} × 100 + ${cm} = ${m * 100 + cm}`, en: `${m * 100} + ${cm} = ${m * 100 + cm}` }
      };
    }
  },
  {
    id: 'M4.kg_khid', level: 4, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.2/4 กิโลกรัมและขีด',
    title: { th: 'กิโลกรัม ↔ ขีด', en: 'Kilograms and khid' },
    gen(r) {
      const kg = r.int(1, 6); const k = r.int(1, 9);
      return {
        sig: `${kg}kg${k}`,
        th: `ผลไม้หนัก ${kg} กิโลกรัม ${k} ขีด เท่ากับกี่ขีด?`, en: `${kg} kg ${k} khid = how many khid? (1 kg = 10 khid)`,
        expr: `${kg} กก. ${k} ขีด = ? ขีด`, visual: { kind: 'emoji', em: '⚖️' },
        ...num(r, kg * 10 + k, [kg + k, kg * 100 + k, kg * 1000 + k]),
        hints: [{ th: '1 กิโลกรัม = 10 ขีด', en: '1 kg = 10 khid' }],
        explain: { th: `${kg} × 10 + ${k} = ${kg * 10 + k} ขีด`, en: `${kg * 10 + k} khid` }
      };
    }
  },
  {
    id: 'M4.pictograph_key', level: 4, strand: 'data', game: 'math-graph-detective', std: 'ค 3.1 ป.2/1 แผนภูมิรูปภาพ (1 รูปแทน 2, 5, 10)',
    title: { th: 'แผนภูมิรูปภาพ 1 รูปแทนหลายหน่วย', en: 'Picture graphs with a key' },
    gen(r) {
      const key = r.pick([2, 5, 10]); const its = r.sample(ITEMS.slice(0, 9), 3); const counts = its.map(() => r.int(2, 6));
      const i = r.int(0, 2); const ans = counts[i] * key;
      return {
        sig: `${key}${counts.join('')}${i}`,
        th: `1 รูป แทน ${key} ${its[i].cls} มี${its[i].th}กี่${its[i].cls}?`, en: `Each picture means ${key}. How many ${its[i].pl}?`,
        visual: { kind: 'pictograph', rows: its.map((it, k) => ({ label: it.th, em: it.em, count: counts[k] })), key },
        ...num(r, ans, [counts[i], ans + key, ans - key]),
        hints: [{ th: `นับรูปก่อน แล้วคูณด้วย ${key}`, en: `Count the pictures, then times ${key}.` }],
        explain: { th: `${counts[i]} × ${key} = ${ans}`, en: `${counts[i]} × ${key} = ${ans}` }
      };
    }
  },
  {
    id: 'M4.polygon', level: 4, strand: 'geometry', game: 'math-shape-safari', std: 'ค 2.2 ป.2/1 รูปหลายเหลี่ยมและวงกลม',
    title: { th: 'รูปหลายเหลี่ยม (นับด้าน)', en: 'Polygons' },
    gen(r) {
      const sides = r.int(3, 8); const names = { 3: 'สามเหลี่ยม', 4: 'สี่เหลี่ยม', 5: 'ห้าเหลี่ยม', 6: 'หกเหลี่ยม', 7: 'เจ็ดเหลี่ยม', 8: 'แปดเหลี่ยม' };
      return {
        sig: `p${sides}`,
        th: 'รูปนี้มีกี่ด้าน?', en: 'How many sides?',
        visual: { kind: 'polygon', sides },
        ...num(r, sides, [sides + 1, sides - 1]),
        hints: [{ th: 'แตะนับทีละด้าน หรือนับมุมก็ได้ (จำนวนมุม = จำนวนด้าน)', en: 'Count the corners — same as the sides.' }],
        explain: { th: `รูป${names[sides]} มี ${sides} ด้าน`, en: `${sides} sides.` }
      };
    }
  },

  // ───────────── M5 · อายุ 8–9 (ป.3) ─────────────
  {
    id: 'M5.digitvalue', level: 5, strand: 'number', game: 'math-block-builder', std: 'ค 1.1 ป.3/1 จำนวนนับไม่เกิน 100,000',
    title: { th: 'ค่าประจำหลักถึง 100,000', en: 'Place value to 100,000' },
    gen(r) {
      const n = r.int(10000, 99999); const s = String(n); const pos = r.int(0, 3); const d = Number(s[pos]);
      if (d === 0) return this.gen(r);
      const value = d * 10 ** (4 - pos); const names = ['หลักหมื่น', 'หลักพัน', 'หลักร้อย', 'หลักสิบ'];
      return {
        sig: `${n}@${pos}`,
        th: `เลข ${d} ใน ${fmt(n)} อยู่${names[pos]} มีค่าเท่าไร?`, en: `In ${fmt(n)}, what is the ${d} worth?`, expr: fmt(n),
        ...num(r, value, [value * 10, value / 10, d].filter((v) => Number.isInteger(v) && v !== value)),
        hints: [{ th: 'นับหลักจากขวา: หน่วย สิบ ร้อย พัน หมื่น', en: 'From the right: ones, tens, hundreds, thousands, ten-thousands.' }],
        explain: { th: `${d} อยู่${names[pos]} มีค่า ${fmt(value)}`, en: `${fmt(value)}` }
      };
    }
  },
  {
    id: 'M5.mult', level: 5, strand: 'operations', game: 'math-array-garden', std: 'ค 1.1 ป.3/6 คูณ 1 หลัก × ไม่เกิน 4 หลัก, 2 หลัก × 2 หลัก',
    title: { th: 'การคูณหลายหลัก', en: 'Multi-digit multiplication' },
    gen(r) {
      const twoByTwo = r.chance(0.4); const a = twoByTwo ? r.int(12, 49) : r.int(2, 9); const b = twoByTwo ? r.int(11, 29) : r.int(102, 1500);
      const ans = a * b;
      return {
        sig: `${a}x${b}`,
        th: `${a} × ${fmt(b)} ได้เท่าไร?`, en: `What is ${a} × ${fmt(b)}?`, expr: `${a} × ${fmt(b)} = ?`,
        ...num(r, ans, [ans + 10, ans - 10, ans + a, twoByTwo ? a * (b % 10) + a * Math.floor(b / 10) : ans + 100]),
        hints: [{ th: twoByTwo ? `แยก ${b} เป็น ${Math.floor(b / 10) * 10} + ${b % 10} แล้วคูณทีละส่วน` : 'คูณทีละหลักจากหลักหน่วย อย่าลืมทด', en: twoByTwo ? `Split ${b} into ${Math.floor(b / 10) * 10} + ${b % 10}.` : 'Multiply each digit from the ones; carry!' }],
        explain: { th: `${a} × ${fmt(b)} = ${fmt(ans)}`, en: `${fmt(ans)}` }
      };
    }
  },
  {
    id: 'M5.div', level: 5, strand: 'operations', game: 'math-array-garden', std: 'ค 1.1 ป.3/7 การหาร ตัวตั้งไม่เกิน 4 หลัก ตัวหาร 1 หลัก',
    title: { th: 'การหารยาว (ตัวหาร 1 หลัก)', en: 'Division by 1 digit' },
    gen(r) {
      const d = r.int(2, 9); const q = r.int(12, 999); const n = d * q;
      return {
        sig: `${n}/${d}`,
        th: `${fmt(n)} ÷ ${d} ได้เท่าไร?`, en: `What is ${fmt(n)} ÷ ${d}?`, expr: `${fmt(n)} ÷ ${d} = ?`,
        ...num(r, q, [q + 1, q - 1, q * 10, Math.floor(q / 10) || q + 10]),
        hints: [{ th: 'หารยาวทีละหลักจากซ้าย: หาร คูณ ลบ ดึงลง', en: 'Long division: divide, multiply, subtract, bring down.' }, { th: `ตรวจคำตอบ: คำตอบ × ${d} ต้องได้ ${fmt(n)}`, en: `Check: answer × ${d} = ${fmt(n)}` }],
        explain: { th: `${fmt(n)} ÷ ${d} = ${fmt(q)} เพราะ ${fmt(q)} × ${d} = ${fmt(n)}`, en: `${fmt(q)}` }
      };
    }
  },
  {
    id: 'M5.fraction_read', level: 5, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.3/3 บอก อ่าน เขียนเศษส่วนแสดงปริมาณ',
    title: { th: 'อ่านเศษส่วนจากภาพ', en: 'Read a fraction' },
    gen(r) {
      const d = r.int(2, 8); const n = r.int(1, d - 1);
      const mk = (a, b) => ({ key: `${a}/${b}`, label: `${a}/${b}`, value: a / b });
      const opts = [mk(n, d), mk(d - n, d), mk(n, d + 1), mk(d, n)].filter((o, i, arr) => arr.findIndex((x) => Math.abs(x.value - o.value) < 1e-9) === i);
      return {
        sig: `${n}/${d}`,
        th: 'ส่วนที่ระบายสีคือเศษส่วนเท่าไรของพิซซ่า?', en: 'What fraction of the pizza is coloured?',
        visual: { kind: 'fraction', parts: d, shaded: n, style: r.chance(0.6) ? 'pie' : 'bar' },
        choices: textChoices(r, opts[0], opts.slice(1), 3), answer: `${n}/${d}`, answerKind: 'fraction',
        hints: [{ th: `แบ่งเป็นกี่ชิ้นเท่าๆ กัน (ตัวส่วน) ระบายสีกี่ชิ้น (ตัวเศษ)`, en: 'Bottom = equal pieces in all, top = coloured pieces.' }],
        explain: { th: `ระบาย ${n} จาก ${d} ชิ้น = ${n}/${d}`, en: `${n} of ${d} pieces = ${n}/${d}` }
      };
    }
  },
  {
    id: 'M5.fraction_compare', level: 5, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.3/4 เปรียบเทียบเศษส่วน',
    title: { th: 'เปรียบเทียบเศษส่วน', en: 'Compare fractions' },
    gen(r) {
      const sameDen = r.chance(0.5); let a; let b; let c; let d;
      if (sameDen) { b = d = r.int(3, 10); a = r.int(1, b - 1); c = r.int(1, b - 1); while (c === a) c = r.int(1, b - 1); }
      else { a = c = r.int(1, 3); b = r.int(a + 1, 10); d = r.int(a + 1, 10); while (d === b) d = r.int(a + 1, 10); }
      const sym = cmpSym(a / b, c / d);
      return {
        sig: `${a}/${b}?${c}/${d}`,
        th: `${a}/${b} ☐ ${c}/${d}`, en: `${a}/${b} ☐ ${c}/${d}`, expr: `${a}/${b} ☐ ${c}/${d}`,
        visual: { kind: 'fractions', items: [{ parts: b, shaded: a }, { parts: d, shaded: c }] },
        choices: symbolChoices(), answer: sym, answerKind: 'choice',
        hints: [sameDen ? { th: 'ตัวส่วนเท่ากัน ดูที่ตัวเศษ เศษมากกว่าก็มากกว่า', en: 'Same bottom: bigger top wins.' } : { th: 'ตัวเศษเท่ากัน ยิ่งแบ่งหลายชิ้น ชิ้นยิ่งเล็ก', en: 'Same top: more pieces means smaller pieces.' }],
        explain: { th: `${a}/${b} ${sym} ${c}/${d}`, en: `${a}/${b} ${sym} ${c}/${d}` }
      };
    }
  },
  {
    id: 'M5.fraction_addsub', level: 5, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.3/10 บวกลบเศษส่วนที่ตัวส่วนเท่ากัน',
    title: { th: 'บวก–ลบ เศษส่วนตัวส่วนเท่ากัน', en: 'Add & subtract like fractions' },
    gen(r) {
      const d = r.int(4, 12); const add = r.chance(0.5);
      let a = r.int(1, d - 2); let b = r.int(1, d - a - 1);
      if (!add) { a = r.int(2, d - 1); b = r.int(1, a - 1); }
      const n = add ? a + b : a - b;
      const mk = (x, y) => ({ key: `${x}/${y}`, label: `${x}/${y}`, value: x / y });
      const opts = [mk(n, d), mk(n, d * 2), mk(n + 1, d), mk(Math.max(1, n - 1), d)].filter((o, i, arr) => arr.findIndex((x) => Math.abs(x.value - o.value) < 1e-9) === i);
      return {
        sig: `${a}${add ? '+' : '-'}${b}/${d}`,
        th: `${a}/${d} ${add ? '+' : '−'} ${b}/${d} = ?`, en: `${a}/${d} ${add ? '+' : '−'} ${b}/${d} = ?`, expr: `${a}/${d} ${add ? '+' : '−'} ${b}/${d} = ?`,
        visual: { kind: 'fraction', parts: d, shaded: n, style: 'bar' },
        choices: textChoices(r, opts[0], opts.slice(1), 3), answer: `${n}/${d}`, answerKind: 'fraction',
        hints: [{ th: 'ตัวส่วนเท่ากัน บวก/ลบเฉพาะตัวเศษ ตัวส่วนคงเดิม', en: 'Same bottom: only add/subtract the tops.' }],
        explain: { th: `${a} ${add ? '+' : '−'} ${b} = ${n} ได้ ${n}/${d}`, en: `${n}/${d}` }
      };
    }
  },
  {
    id: 'M5.money', level: 5, strand: 'money', game: 'math-baht-shop', std: 'ค 2.1 ป.3/1 โจทย์ปัญหาเกี่ยวกับเงิน',
    title: { th: 'เงินและการทอนเงิน', en: 'Money and change' },
    gen(r) {
      const change = r.chance(0.5);
      if (change) {
        const price = r.int(12, 95); const paid = price <= 20 ? 20 : price <= 50 ? 50 : 100; const em = r.pick(['🧸', '📗', '🧃', '🍦', '🖍️']);
        return {
          sig: `c${price}${paid}`,
          th: `ซื้อของราคา ${price} บาท จ่ายธนบัตร ${paid} บาท ได้เงินทอนกี่บาท?`, en: `Something costs ${price} baht. You pay ${paid}. How much change?`,
          visual: { kind: 'price', em, price }, expr: `${paid} − ${price} = ?`,
          ...num(r, paid - price, [paid - price + 10, paid - price - 1, price]),
          hints: [{ th: `นับต่อจาก ${price} ไปให้ถึง ${paid}`, en: `Count up from ${price} to ${paid}.` }],
          explain: { th: `${paid} − ${price} = ${paid - price} บาท`, en: `${paid - price} baht` }
        };
      }
      const coins = Array.from({ length: r.int(3, 6) }, () => r.pick([1, 2, 5, 10, 10, 20]));
      const total = coins.reduce((a, b) => a + b, 0);
      return {
        sig: `t${coins.slice().sort().join(',')}`,
        th: 'เหรียญและธนบัตรทั้งหมดรวมกันกี่บาท?', en: 'How much money is there altogether?',
        visual: { kind: 'coins', items: coins.sort((a, b) => b - a) },
        ...num(r, total, [total + 1, total - 1, coins.length, total + 5]),
        hints: [{ th: 'นับเหรียญที่ค่ามากก่อน แล้วนับต่อ', en: 'Start with the biggest, then count on.' }],
        explain: { th: `${coins.join(' + ')} = ${total} บาท`, en: `${total} baht` }
      };
    }
  },
  {
    id: 'M5.duration', level: 5, strand: 'time', game: 'math-clock', std: 'ค 2.1 ป.3/2 โจทย์ปัญหาเกี่ยวกับเวลาและระยะเวลา',
    title: { th: 'ระยะเวลา', en: 'How long does it take?' },
    gen(r) {
      const h = r.int(7, 16); const m = r.pick([0, 15, 30, 45, 10, 20, 40]); const dur = r.pick([15, 20, 25, 30, 40, 45, 50, 60, 75, 90]);
      const end = h * 60 + m + dur; const eh = Math.floor(end / 60); const em = end % 60;
      return {
        sig: `${h}${m}${dur}`,
        th: `เริ่มเรียนเวลา ${timeLabel(h, m)} น. เลิกเวลา ${timeLabel(eh, em)} น. เรียนนานกี่นาที?`, en: `Class starts at ${timeLabel(h, m)} and ends at ${timeLabel(eh, em)}. How many minutes?`,
        visual: { kind: 'clock', h: eh > 12 ? eh - 12 : eh, m: em },
        ...num(r, dur, [dur + 10, dur - 5, dur + 60, Math.abs(em - m) || dur + 5]),
        hints: [{ th: `นับต่อจาก ${timeLabel(h, m)} ไปถึงชั่วโมงถัดไปก่อน แล้วนับต่อ`, en: 'Count up to the next hour, then on.' }],
        explain: { th: `${dur} นาที`, en: `${dur} minutes` }
      };
    }
  },
  {
    id: 'M5.mm_cm', level: 5, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.3/3–5 เซนติเมตร มิลลิเมตร กิโลเมตร',
    title: { th: 'มม. ซม. ม. กม.', en: 'mm, cm, m, km' },
    gen(r) {
      const kind = r.int(0, 1);
      if (kind === 0) {
        const cm = r.int(1, 15); const mm = r.int(1, 9);
        return {
          sig: `${cm}c${mm}`, th: `${cm} เซนติเมตร ${mm} มิลลิเมตร = กี่มิลลิเมตร?`, en: `${cm} cm ${mm} mm = how many mm?`, expr: `${cm} ซม. ${mm} มม. = ? มม.`,
          ...num(r, cm * 10 + mm, [cm * 100 + mm, cm + mm, cm * 10]),
          hints: [{ th: '1 เซนติเมตร = 10 มิลลิเมตร', en: '1 cm = 10 mm' }],
          explain: { th: `${cm} × 10 + ${mm} = ${cm * 10 + mm}`, en: `${cm * 10 + mm} mm` }
        };
      }
      const km = r.int(1, 9); const m = r.int(50, 950);
      return {
        sig: `${km}k${m}`, th: `${km} กิโลเมตร ${m} เมตร = กี่เมตร?`, en: `${km} km ${m} m = how many m?`, expr: `${km} กม. ${m} ม. = ? ม.`,
        ...num(r, km * 1000 + m, [km * 100 + m, km + m, km * 10000 + m]),
        hints: [{ th: '1 กิโลเมตร = 1,000 เมตร', en: '1 km = 1,000 m' }],
        explain: { th: `${fmt(km * 1000 + m)} เมตร`, en: `${fmt(km * 1000 + m)} m` }
      };
    }
  },
  {
    id: 'M5.l_ml', level: 5, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.3/11–13 ลิตรและมิลลิลิตร',
    title: { th: 'ลิตร ↔ มิลลิลิตร', en: 'Litres and millilitres' },
    gen(r) {
      const l = r.int(1, 5); const ml = r.pick([100, 200, 250, 300, 400, 500, 600, 750, 800]);
      return {
        sig: `${l}l${ml}`, th: `น้ำ ${l} ลิตร ${ml} มิลลิลิตร = กี่มิลลิลิตร?`, en: `${l} L ${ml} mL = how many mL?`, expr: `${l} ล. ${ml} มล. = ? มล.`,
        visual: { kind: 'emoji', em: '🧴' },
        ...num(r, l * 1000 + ml, [l * 100 + ml, l + ml, l * 10 + ml]),
        hints: [{ th: '1 ลิตร = 1,000 มิลลิลิตร', en: '1 L = 1,000 mL' }],
        explain: { th: `${fmt(l * 1000 + ml)} มิลลิลิตร`, en: `${fmt(l * 1000 + ml)} mL` }
      };
    }
  },
  {
    id: 'M5.symmetry', level: 5, strand: 'geometry', game: 'math-shape-safari', std: 'ค 2.2 ป.3/1 รูปที่มีแกนสมมาตรและจำนวนแกนสมมาตร',
    title: { th: 'แกนสมมาตร', en: 'Lines of symmetry' },
    gen(r) {
      const S = [{ shape: 'square', n: 4, th: 'สี่เหลี่ยมจัตุรัส' }, { shape: 'rectangle', n: 2, th: 'สี่เหลี่ยมผืนผ้า' }, { shape: 'triangle', n: 3, th: 'สามเหลี่ยมด้านเท่า' }, { shape: 'pentagon', n: 5, th: 'ห้าเหลี่ยมด้านเท่า' }, { shape: 'hexagon', n: 6, th: 'หกเหลี่ยมด้านเท่า' }, { shape: 'heart', n: 1, th: 'รูปหัวใจ' }];
      const s = r.pick(S);
      return {
        sig: s.shape, th: `${s.th}มีแกนสมมาตรกี่แกน?`, en: 'How many lines of symmetry?',
        visual: { kind: 'shape', shape: s.shape },
        ...num(r, s.n, [s.n + 1, s.n - 1, s.n * 2].filter((v) => v > 0)),
        hints: [{ th: 'แกนสมมาตรคือเส้นที่พับแล้วสองข้างทับกันพอดี', en: 'Fold it so both halves match exactly.' }],
        explain: { th: `${s.th}มี ${s.n} แกน`, en: `${s.n} lines.` }
      };
    }
  },
  {
    id: 'M5.table', level: 5, strand: 'data', game: 'math-graph-detective', std: 'ค 3.1 ป.3/2 ตารางทางเดียว',
    title: { th: 'อ่านตารางทางเดียว', en: 'Read a table' },
    gen(r) {
      const sports = r.sample(['ฟุตบอล', 'ว่ายน้ำ', 'แบดมินตัน', 'บาสเกตบอล', 'วิ่ง'], 4); const vals = sports.map(() => r.int(5, 40));
      const i = r.int(0, 3); let j = r.int(0, 3); while (j === i) j = r.int(0, 3);
      const total = r.chance(0.4);
      const ans = total ? vals.reduce((a, b) => a + b, 0) : Math.abs(vals[i] - vals[j]);
      return {
        sig: `${vals.join(',')}${i}${j}${total}`,
        th: total ? 'นักเรียนที่ตอบแบบสอบถามมีทั้งหมดกี่คน?' : `ชอบ${sports[i]}กับ${sports[j]}ต่างกันกี่คน?`, en: total ? 'How many students in total?' : `What is the difference between ${i + 1} and ${j + 1}?`,
        visual: { kind: 'table', head: ['กีฬาที่ชอบ', 'จำนวน (คน)'], rows: sports.map((s, k) => [s, String(vals[k])]) },
        ...num(r, ans, total ? [ans - 10, ans + 10, ans - 1] : [vals[i] + vals[j], ans + 1, ans + 10]),
        hints: [{ th: total ? 'บวกตัวเลขทุกแถว' : 'เอาค่ามากลบค่าน้อย', en: total ? 'Add every row.' : 'Bigger minus smaller.' }],
        explain: { th: `คำตอบ ${ans} คน`, en: `${ans}` }
      };
    }
  },

  // ───────────── M6 · อายุ 9–10 (ป.4) ─────────────
  {
    id: 'M6.round', level: 6, strand: 'number', game: 'math-rocket-sprint', std: 'ค 1.1 ป.4/7 ประมาณผลลัพธ์ (ค่าประมาณ)',
    title: { th: 'ค่าประมาณเป็นจำนวนเต็มสิบ ร้อย พัน', en: 'Rounding' },
    gen(r) {
      const to = r.pick([10, 100, 1000]); const n = r.int(to + 1, to * 99); const ans = Math.round(n / to) * to;
      return {
        sig: `${n}r${to}`,
        th: `ค่าประมาณของ ${fmt(n)} เป็นจำนวนเต็ม${{ 10: 'สิบ', 100: 'ร้อย', 1000: 'พัน' }[to]}คือเท่าไร?`, en: `Round ${fmt(n)} to the nearest ${to}.`,
        ...num(r, ans, [Math.floor(n / to) * to, Math.ceil(n / to) * to, ans + to].filter((v) => v !== ans)),
        hints: [{ th: 'ดูหลักถัดไปทางขวา ถ้า 5 ขึ้นไปปัดขึ้น ต่ำกว่า 5 ปัดทิ้ง', en: '5 or more rounds up.' }],
        explain: { th: `${fmt(n)} ≈ ${fmt(ans)}`, en: `${fmt(n)} ≈ ${fmt(ans)}` }
      };
    }
  },
  {
    id: 'M6.mult_multi', level: 6, strand: 'operations', game: 'math-array-garden', std: 'ค 1.1 ป.4/9 การคูณจำนวนหลายหลัก',
    title: { th: 'คูณจำนวนหลายหลัก', en: 'Long multiplication' },
    gen(r) {
      const a = r.int(105, 899); const b = r.int(12, 89); const ans = a * b;
      return {
        sig: `${a}x${b}`, th: `${a} × ${b} = ?`, en: `${a} × ${b} = ?`, expr: `${a} × ${b} = ?`,
        ...num(r, ans, [a * (b % 10) + a * Math.floor(b / 10), ans + 10, ans - 100, ans + a]),
        hints: [{ th: `คูณ ${a} × ${b % 10} ก่อน แล้ว ${a} × ${Math.floor(b / 10) * 10} แล้วบวกกัน`, en: `${a}×${b % 10} plus ${a}×${Math.floor(b / 10) * 10}` }],
        explain: { th: `${fmt(a * (b % 10))} + ${fmt(a * Math.floor(b / 10) * 10)} = ${fmt(ans)}`, en: fmt(ans) }
      };
    }
  },
  {
    id: 'M6.div_long', level: 6, strand: 'operations', game: 'math-array-garden', std: 'ค 1.1 ป.4/9 การหาร (ตัวหารไม่เกิน 2 หลัก)',
    title: { th: 'หารยาว (ตัวหาร 2 หลัก)', en: 'Long division by 2 digits' },
    gen(r) {
      const d = r.int(11, 48); const q = r.int(12, 250); const n = d * q;
      return {
        sig: `${n}/${d}`, th: `${fmt(n)} ÷ ${d} = ?`, en: `${fmt(n)} ÷ ${d} = ?`, expr: `${fmt(n)} ÷ ${d} = ?`,
        ...num(r, q, [q + 1, q - 1, q * 10, q + 10]),
        hints: [{ th: `ลองประมาณ ${d} ใกล้ ${Math.round(d / 10) * 10} ช่วยเดาผลหารก่อน`, en: `Estimate with ${Math.round(d / 10) * 10}.` }],
        explain: { th: `${fmt(q)} × ${d} = ${fmt(n)}`, en: fmt(q) }
      };
    }
  },
  {
    id: 'M6.mixed_numbers', level: 6, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.4/3 เศษเกินและจำนวนคละ',
    title: { th: 'เศษเกิน ↔ จำนวนคละ', en: 'Improper fractions & mixed numbers' },
    gen(r) {
      const d = r.int(2, 9); const w = r.int(1, 4); const rem = r.int(1, d - 1); const n = w * d + rem;
      const mk = (lbl, val) => ({ key: lbl, label: lbl, value: val });
      const opts = [mk(`${w} ${rem}/${d}`, n / d), mk(`${w + 1} ${rem}/${d}`, (n + d) / d), mk(`${rem} ${w}/${d}`, rem + w / d), mk(`${w} ${Math.min(d - 1, rem + 1)}/${d}`, w + Math.min(d - 1, rem + 1) / d)]
        .filter((o, i, arr) => arr.findIndex((x) => Math.abs(x.value - o.value) < 1e-9) === i);
      return {
        sig: `${n}/${d}`, th: `${n}/${d} เขียนเป็นจำนวนคละได้เท่าไร?`, en: `Write ${n}/${d} as a mixed number.`, expr: `${n}/${d} = ?`,
        visual: { kind: 'fractions', items: Array.from({ length: w + 1 }, (_, k) => ({ parts: d, shaded: k < w ? d : rem })) },
        choices: textChoices(r, opts[0], opts.slice(1), 3), answer: opts[0].key, answerKind: 'fraction',
        hints: [{ th: `${n} ÷ ${d} ได้เท่าไร เศษเท่าไร`, en: `${n} ÷ ${d} = ? remainder ?` }],
        explain: { th: `${n} ÷ ${d} = ${w} เศษ ${rem} จึงเป็น ${w} ${rem}/${d}`, en: `${w} ${rem}/${d}` }
      };
    }
  },
  {
    id: 'M6.fraction_addsub', level: 6, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.4/13 บวกลบเศษส่วนที่ตัวส่วนตัวหนึ่งเป็นพหุคูณของอีกตัว',
    title: { th: 'บวก–ลบ เศษส่วน (ตัวส่วนเป็นพหุคูณ)', en: 'Add fractions with related denominators' },
    gen(r) {
      const b = r.pick([2, 3, 4, 5]); const k = r.pick([2, 3]); const d = b * k; const a = r.int(1, b - 1); const c = r.int(1, d - 1);
      const add = r.chance(0.6) || a * k <= c;
      const top = add ? a * k + c : a * k - c;
      const [sn, sd] = K.simplify(top, d);
      const mk = (x, y) => ({ key: K.mixedLabel(x, y), label: K.mixedLabel(x, y), value: x / y });
      const opts = [mk(top, d), mk(add ? a + c : Math.abs(a - c), b + d), mk(top + 1, d), mk(add ? a + c : Math.abs(a - c) || 1, d)]
        .filter((o, i, arr) => arr.findIndex((x) => Math.abs(x.value - o.value) < 1e-9) === i);
      return {
        sig: `${a}/${b}${add ? '+' : '-'}${c}/${d}`, th: `${a}/${b} ${add ? '+' : '−'} ${c}/${d} = ?`, en: `${a}/${b} ${add ? '+' : '−'} ${c}/${d} = ?`, expr: `${a}/${b} ${add ? '+' : '−'} ${c}/${d} = ?`,
        choices: textChoices(r, opts[0], opts.slice(1), 3), answer: opts[0].key, answerKind: 'fraction',
        hints: [{ th: `ทำตัวส่วนให้เท่ากันก่อน: ${a}/${b} = ${a * k}/${d}`, en: `Make the bottoms the same: ${a}/${b} = ${a * k}/${d}` }, { th: 'ห้ามบวกตัวส่วนเข้าด้วยกันนะ', en: 'Never add the bottoms!' }],
        explain: { th: `${a * k}/${d} ${add ? '+' : '−'} ${c}/${d} = ${top}/${d}${sd !== d ? ` = ${K.mixedLabel(sn, sd)}` : ''}`, en: K.mixedLabel(sn, sd) }
      };
    }
  },
  {
    id: 'M6.decimal_place', level: 6, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.4/5 อ่านเขียนทศนิยมไม่เกิน 3 ตำแหน่ง',
    title: { th: 'ค่าประจำหลักของทศนิยม', en: 'Decimal place value' },
    gen(r) {
      const whole = r.int(1, 9); const digs = [r.int(1, 9), r.int(1, 9), r.int(1, 9)]; const pos = r.int(0, 2);
      const s = `${whole}.${digs.join('')}`; const d = digs[pos]; const value = Number((d / 10 ** (pos + 1)).toFixed(3));
      const names = ['ส่วนสิบ', 'ส่วนร้อย', 'ส่วนพัน'];
      return {
        sig: `${s}@${pos}`, th: `ใน ${s} เลข ${d} ตำแหน่งที่ ${pos + 1} หลังจุด มีค่าเท่าไร?`, en: `In ${s}, what is the value of digit ${pos + 1} after the point?`, expr: s,
        ...num(r, value, [d, Number((d / 10 ** (pos === 0 ? 2 : pos)).toFixed(3)), Number((d / 10 ** (pos + 2)).toFixed(4))].filter((v) => Math.abs(v - value) > 1e-9)),
        hints: [{ th: 'หลังจุด: ตำแหน่งที่ 1 = ส่วนสิบ, 2 = ส่วนร้อย, 3 = ส่วนพัน', en: 'Tenths, hundredths, thousandths.' }],
        explain: { th: `${d} อยู่ตำแหน่ง${names[pos]} มีค่า ${value}`, en: String(value) }
      };
    }
  },
  {
    id: 'M6.decimal_addsub', level: 6, strand: 'fractions', game: 'math-rocket-sprint', std: 'ค 1.1 ป.4/15 บวกลบทศนิยม',
    title: { th: 'บวก–ลบ ทศนิยม', en: 'Add & subtract decimals' },
    gen(r) {
      const a = r.int(105, 980) / 100; const b = r.int(15, 480) / 100; const add = r.chance(0.5) || a <= b;
      const ans = Number((add ? a + b : a - b).toFixed(2));
      return {
        sig: `${a}${add}${b}`, th: `${a.toFixed(2)} ${add ? '+' : '−'} ${b.toFixed(2)} = ?`, en: `${a.toFixed(2)} ${add ? '+' : '−'} ${b.toFixed(2)} = ?`, expr: `${a.toFixed(2)} ${add ? '+' : '−'} ${b.toFixed(2)} = ?`,
        ...num(r, ans, [Number((ans + 0.1).toFixed(2)), Number((ans - 1).toFixed(2)), Number((ans + 1).toFixed(2))]),
        hints: [{ th: 'ตั้งจุดทศนิยมให้ตรงกันก่อนบวกลบ', en: 'Line up the decimal points.' }],
        explain: { th: `= ${ans}`, en: `= ${ans}` }
      };
    }
  },
  {
    id: 'M6.angles', level: 6, strand: 'geometry', game: 'math-shape-safari', std: 'ค 2.2 ป.4/1 ชนิดของมุม',
    title: { th: 'ชนิดของมุม', en: 'Types of angles' },
    gen(r) {
      const T = [{ key: 'acute', th: 'มุมแหลม', en: 'acute', deg: () => r.pick([30, 40, 50, 60, 70]) }, { key: 'right', th: 'มุมฉาก', en: 'right', deg: () => 90 }, { key: 'obtuse', th: 'มุมป้าน', en: 'obtuse', deg: () => r.pick([110, 120, 135, 150]) }, { key: 'straight', th: 'มุมตรง', en: 'straight', deg: () => 180 }];
      const t = r.pick(T); const deg = t.deg();
      const mk = (x) => ({ key: x.key, label: x.th, accept: [x.th, x.en] });
      return {
        sig: `a${deg}`, th: `มุมนี้เป็นมุมชนิดใด? (${deg}°)`, en: `What type of angle is this? (${deg}°)`,
        visual: { kind: 'angle', deg },
        choices: textChoices(r, mk(t), T.map(mk), 3), answer: t.key, answerKind: 'choice',
        hints: [{ th: 'มุมแหลม < 90° · มุมฉาก = 90° · มุมป้าน 90°–180° · มุมตรง = 180°', en: 'acute < 90°, right = 90°, obtuse 90–180°, straight = 180°' }],
        explain: { th: `${deg}° เป็น${t.th}`, en: `${deg}° is ${t.en}.` }
      };
    }
  },
  {
    id: 'M6.rect', level: 6, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.4/3 ความยาวรอบรูปและพื้นที่สี่เหลี่ยมมุมฉาก',
    title: { th: 'ความยาวรอบรูป / พื้นที่ สี่เหลี่ยมมุมฉาก', en: 'Perimeter & area of rectangles' },
    gen(r) {
      const w = r.int(3, 15); const h = r.int(2, 12); const area = r.chance(0.5);
      const ans = area ? w * h : 2 * (w + h);
      return {
        sig: `${w}x${h}${area}`, th: `สี่เหลี่ยมผืนผ้ากว้าง ${h} ซม. ยาว ${w} ซม. มี${area ? 'พื้นที่กี่ตารางเซนติเมตร' : 'ความยาวรอบรูปกี่เซนติเมตร'}?`, en: `A ${w} cm by ${h} cm rectangle. What is its ${area ? 'area' : 'perimeter'}?`,
        visual: { kind: 'rect', w, h, unit: 'ซม.' },
        ...num(r, ans, area ? [2 * (w + h), w + h, ans + w] : [w * h, w + h, ans + 2]),
        hints: [{ th: area ? 'พื้นที่ = กว้าง × ยาว' : 'รอบรูป = ด้านทุกด้านบวกกัน = 2 × (กว้าง + ยาว)', en: area ? 'Area = width × length' : 'Perimeter = 2 × (width + length)' }],
        explain: { th: area ? `${h} × ${w} = ${ans} ตร.ซม.` : `2 × (${w} + ${h}) = ${ans} ซม.`, en: String(ans) }
      };
    }
  },
  {
    id: 'M6.barchart', level: 6, strand: 'data', game: 'math-graph-detective', std: 'ค 3.1 ป.4/1 แผนภูมิแท่ง',
    title: { th: 'อ่านแผนภูมิแท่ง', en: 'Read a bar chart' },
    gen(r) {
      const DAY = { 'จ.': 'จันทร์', 'อ.': 'อังคาร', 'พ.': 'พุธ', 'พฤ.': 'พฤหัสบดี', 'ศ.': 'ศุกร์' };
      const labels = r.sample(Object.keys(DAY), 4);
      const vals = r.sample([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 4).map((v) => v * 5); // all different, so two days never tie
      const i = r.int(0, 3); let j = r.int(0, 2); if (j >= i) j += 1;
      const diff = r.chance(0.5);
      const ans = diff ? Math.abs(vals[i] - vals[j]) : vals[i];
      return {
        sig: `${vals.join(',')}${i}${j}${diff}`,
        th: diff ? `วัน${DAY[labels[i]]}กับวัน${DAY[labels[j]]} ขายขนมได้ต่างกันกี่ชิ้น?` : `วัน${DAY[labels[i]]}ขายขนมได้กี่ชิ้น?`, en: diff ? 'What is the difference between the two days?' : 'How many were sold that day?',
        visual: { kind: 'barchart', bars: labels.map((l, k) => ({ label: l, value: vals[k] })), unit: 'ชิ้น' },
        ...num(r, ans, diff ? [vals[i] + vals[j], ans + 5, ans - 5] : [ans + 5, ans - 5, vals[j]]),
        hints: [{ th: 'ดูยอดแท่งแล้วลากไปอ่านค่าที่แกนตั้ง (ช่องละ 5)', en: 'Read across from the top of the bar (steps of 5).' }],
        explain: { th: `คำตอบ ${ans} ชิ้น`, en: String(ans) }
      };
    }
  },

  // ───────────── M7 · อายุ 10–11 (ป.5) ─────────────
  {
    id: 'M7.frac_to_dec', level: 7, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.5/1 เศษส่วนที่ตัวส่วนเป็นตัวประกอบของ 10, 100, 1,000 ในรูปทศนิยม',
    title: { th: 'เศษส่วน → ทศนิยม', en: 'Fractions to decimals' },
    gen(r) {
      const d = r.pick([2, 4, 5, 10, 20, 25, 50, 100]); let n = r.int(1, d - 1); const [sn, sd] = K.simplify(n, d); n = sn;
      const ans = Number((sn / sd).toFixed(3));
      return {
        sig: `${sn}/${sd}`, th: `${sn}/${sd} เขียนเป็นทศนิยมได้เท่าไร?`, en: `Write ${sn}/${sd} as a decimal.`, expr: `${sn}/${sd} = ?`,
        ...num(r, ans, [Number((sn / 10).toFixed(3)), Number((sd / 100).toFixed(3)), Number((ans + 0.1).toFixed(3)), Number((ans / 10).toFixed(3))]),
        hints: [{ th: `ทำตัวส่วนให้เป็น 10 หรือ 100: คูณทั้งเศษและส่วนด้วยจำนวนเดียวกัน`, en: 'Make the bottom 10 or 100.' }],
        explain: { th: `${sn}/${sd} = ${ans}`, en: String(ans) }
      };
    }
  },
  {
    id: 'M7.frac_ops', level: 7, strand: 'fractions', game: 'math-pizza-fractions', std: 'ค 1.1 ป.5/3–4 บวก ลบ คูณ หาร เศษส่วน',
    title: { th: 'บวก ลบ คูณ เศษส่วน', en: 'Fraction operations' },
    gen(r) {
      const op = r.pick(['+', '−', '×']); const b = r.pick([2, 3, 4, 5, 6]); let d = r.pick([2, 3, 4, 5, 6]); while (d === b) d = r.pick([2, 3, 4, 5, 6]);
      const a = r.int(1, b - 1); const c = r.int(1, d - 1);
      let top; let bot = op === '×' ? b * d : K.lcm(b, d);
      if (op === '×') top = a * c; else top = op === '+' ? a * (bot / b) + c * (bot / d) : a * (bot / b) - c * (bot / d);
      if (top <= 0) return this.gen(r);
      const val = top / bot;
      const mk = (x, y) => ({ key: K.mixedLabel(x, y), label: K.mixedLabel(x, y), value: x / y });
      const opts = [mk(top, bot), mk(op === '×' ? a * c : (op === '+' ? a + c : Math.abs(a - c)) || 1, op === '×' ? b + d : b + d), mk(op === '×' ? a * d : top + 1, op === '×' ? b * c : bot), mk(top, bot * 2)]
        .filter((o, i, arr) => arr.findIndex((x) => Math.abs(x.value - o.value) < 1e-9) === i);
      return {
        sig: `${a}/${b}${op}${c}/${d}`, th: `${a}/${b} ${op} ${c}/${d} = ? (ตอบแบบอย่างต่ำ)`, en: `${a}/${b} ${op} ${c}/${d} = ? (simplest form)`, expr: `${a}/${b} ${op} ${c}/${d} = ?`,
        choices: textChoices(r, opts[0], opts.slice(1), 3), answer: opts[0].key, answerKind: 'fraction',
        hints: [op === '×' ? { th: 'คูณเศษกับเศษ ส่วนกับส่วน แล้วทำให้เป็นเศษส่วนอย่างต่ำ', en: 'Top × top, bottom × bottom, then simplify.' } : { th: `ทำตัวส่วนให้เท่ากันก่อน (ค.ร.น. ของ ${b} กับ ${d} คือ ${bot})`, en: `Common denominator: ${bot}` }],
        explain: { th: `= ${K.mixedLabel(top, bot)}`, en: K.mixedLabel(top, bot) },
        value: val
      };
    }
  },
  {
    id: 'M7.decimal_muldiv', level: 7, strand: 'fractions', game: 'math-rocket-sprint', std: 'ค 1.1 ป.5/6–7 คูณ หาร ทศนิยม',
    title: { th: 'คูณ–หาร ทศนิยม', en: 'Multiply & divide decimals' },
    gen(r) {
      const mul = r.chance(0.5);
      if (mul) {
        const a = r.int(12, 95) / 10; const b = r.int(2, 9); const ans = Number((a * b).toFixed(2));
        return {
          sig: `${a}x${b}`, th: `${a} × ${b} = ?`, en: `${a} × ${b} = ?`, expr: `${a} × ${b} = ?`,
          ...num(r, ans, [Number((ans * 10).toFixed(2)), Number((ans / 10).toFixed(3)), Number((ans + 1).toFixed(2))]),
          hints: [{ th: 'คูณเหมือนจำนวนนับก่อน แล้วนับตำแหน่งทศนิยมใส่จุดกลับ', en: 'Multiply as whole numbers, then put the point back.' }],
          explain: { th: `= ${ans}`, en: String(ans) }
        };
      }
      const b = r.int(2, 9); const q = r.int(11, 95) / 10; const a = Number((b * q).toFixed(2));
      return {
        sig: `${a}/${b}`, th: `${a} ÷ ${b} = ?`, en: `${a} ÷ ${b} = ?`, expr: `${a} ÷ ${b} = ?`,
        ...num(r, q, [Number((q * 10).toFixed(2)), Number((q / 10).toFixed(3)), Number((q + 0.1).toFixed(2))]),
        hints: [{ th: 'หารเหมือนจำนวนนับ แล้ววางจุดทศนิยมตรงกับตัวตั้ง', en: 'Divide, keeping the point in line.' }],
        explain: { th: `= ${q}`, en: String(q) }
      };
    }
  },
  {
    id: 'M7.percent', level: 7, strand: 'money', game: 'math-baht-shop', std: 'ค 1.1 ป.5/9 โจทย์ปัญหาร้อยละไม่เกิน 2 ขั้นตอน',
    title: { th: 'ร้อยละ', en: 'Percent of' },
    gen(r) {
      const p = r.pick([10, 20, 25, 50, 5, 15, 30, 40, 75]); const base = r.pick([40, 60, 80, 120, 200, 240, 300, 400, 500, 800]);
      const ans = (p * base) / 100; if (!Number.isInteger(ans)) return this.gen(r);
      return {
        sig: `${p}%${base}`, th: `${p}% ของ ${base} บาท คือกี่บาท?`, en: `What is ${p}% of ${base} baht?`, expr: `${p}% × ${base} = ?`,
        ...num(r, ans, [base - ans, ans * 10, p, ans + 10]),
        hints: [{ th: `${p}% คือ ${p}/100 ของทั้งหมด`, en: `${p}% means ${p} out of 100.` }, { th: `10% ของ ${base} คือ ${base / 10}`, en: `10% of ${base} is ${base / 10}` }],
        explain: { th: `${base} × ${p}/100 = ${ans}`, en: String(ans) }
      };
    }
  },
  {
    id: 'M7.rule_of_three', level: 7, strand: 'money', game: 'math-baht-shop', std: 'ค 1.1 ป.5/2 บัญญัติไตรยางศ์',
    title: { th: 'บัญญัติไตรยางศ์', en: 'Unit rate problems' },
    gen(r) {
      const unit = r.int(3, 25); const a = r.int(2, 6); let b = r.int(2, 12); while (b === a) b = r.int(2, 12);
      const it = r.pick([{ th: 'ดินสอ', cls: 'แท่ง', en: 'pencils' }, { th: 'สมุด', cls: 'เล่ม', en: 'notebooks' }, { th: 'ขนมปัง', cls: 'ชิ้น', en: 'buns' }]);
      return {
        sig: `${unit}${a}${b}`, th: `${it.th} ${a} ${it.cls} ราคา ${unit * a} บาท ถ้าซื้อ ${b} ${it.cls} ต้องจ่ายกี่บาท?`, en: `${a} ${it.en} cost ${unit * a} baht. How much for ${b}?`,
        ...num(r, unit * b, [unit * a + b, unit * b + unit, unit * a * b]),
        hints: [{ th: `หาราคา 1 ${it.cls} ก่อน: ${unit * a} ÷ ${a}`, en: `Find the price of one first: ${unit * a} ÷ ${a}` }],
        explain: { th: `1 ${it.cls} = ${unit} บาท, ${b} ${it.cls} = ${unit * b} บาท`, en: String(unit * b) }
      };
    }
  },
  {
    id: 'M7.volume', level: 7, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.5/3 ปริมาตรทรงสี่เหลี่ยมมุมฉาก',
    title: { th: 'ปริมาตรทรงสี่เหลี่ยมมุมฉาก', en: 'Volume of a cuboid' },
    gen(r) {
      const w = r.int(2, 10); const l = r.int(2, 12); const h = r.int(2, 9);
      return {
        sig: `${w}${l}${h}`, th: `กล่องกว้าง ${w} ซม. ยาว ${l} ซม. สูง ${h} ซม. มีปริมาตรกี่ลูกบาศก์เซนติเมตร?`, en: `A box ${w} × ${l} × ${h} cm. What is its volume?`,
        visual: { kind: 'cuboid', w, l, h, unit: 'ซม.' },
        ...num(r, w * l * h, [w + l + h, w * l, 2 * (w * l + l * h + w * h)]),
        hints: [{ th: 'ปริมาตร = กว้าง × ยาว × สูง', en: 'Volume = width × length × height' }],
        explain: { th: `${w} × ${l} × ${h} = ${w * l * h} ลบ.ซม.`, en: String(w * l * h) }
      };
    }
  },
  {
    id: 'M7.parallelogram', level: 7, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.5/4 พื้นที่สี่เหลี่ยมด้านขนานและขนมเปียกปูน',
    title: { th: 'พื้นที่สี่เหลี่ยมด้านขนาน', en: 'Area of a parallelogram' },
    gen(r) {
      const b = r.int(4, 15); const h = r.int(3, 10); const slant = h + r.int(1, 3);
      return {
        sig: `${b}x${h}`, th: `สี่เหลี่ยมด้านขนาน ฐานยาว ${b} ซม. สูง ${h} ซม. (ด้านเอียงยาว ${slant} ซม.) มีพื้นที่กี่ตารางเซนติเมตร?`, en: `Parallelogram: base ${b} cm, height ${h} cm, slanted side ${slant} cm. Area?`,
        visual: { kind: 'parallelogram', b, h, slant, unit: 'ซม.' },
        ...num(r, b * h, [b * slant, 2 * (b + slant), (b * h) / 2].filter(Number.isInteger)),
        hints: [{ th: 'พื้นที่ = ฐาน × ความสูง (ใช้ความสูงตั้งฉาก ไม่ใช่ด้านเอียง)', en: 'Area = base × height (not the slanted side!)' }],
        explain: { th: `${b} × ${h} = ${b * h} ตร.ซม.`, en: String(b * h) }
      };
    }
  },
  {
    id: 'M7.linegraph', level: 7, strand: 'data', game: 'math-graph-detective', std: 'ค 3.1 ป.5/1 กราฟเส้น',
    title: { th: 'อ่านกราฟเส้น', en: 'Read a line graph' },
    gen(r) {
      const labels = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.']; const vals = labels.map(() => r.int(4, 20) * 5);
      const MONTH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม'];
      const i = r.int(0, 3); const ans = Math.abs(vals[i + 1] - vals[i]);
      if (ans === 0) return this.gen(r);
      return {
        sig: vals.join(',') + i, th: `กราฟแสดงยอดขายไอศกรีม จากเดือน${MONTH[i]}ถึงเดือน${MONTH[i + 1]} ยอดขาย${vals[i + 1] > vals[i] ? 'เพิ่มขึ้น' : 'ลดลง'}กี่ถ้วย?`, en: `Ice-cream cups sold: from month ${i + 1} to ${i + 2}, by how much did sales change?`,
        visual: { kind: 'linegraph', points: labels.map((l, k) => ({ label: l, value: vals[k] })), unit: 'ถ้วย' },
        ...num(r, ans, [vals[i + 1], vals[i], ans + 5]),
        hints: [{ th: 'อ่านค่าสองจุดแล้วเอามาลบกัน', en: 'Read both points and subtract.' }],
        explain: { th: `${Math.max(vals[i], vals[i + 1])} − ${Math.min(vals[i], vals[i + 1])} = ${ans}`, en: String(ans) }
      };
    }
  },

  // ───────────── M8 · อายุ 11–12 (ป.6) ─────────────
  {
    id: 'M8.ratio', level: 8, strand: 'ratio', game: 'math-rocket-sprint', std: 'ค 1.1 ป.6/2–3 อัตราส่วน และอัตราส่วนที่เท่ากัน',
    title: { th: 'อัตราส่วนที่เท่ากัน', en: 'Equivalent ratios' },
    gen(r) {
      let a = r.int(1, 9); let b = r.int(2, 9); [a, b] = K.simplify(a, b); if (a === b) return this.gen(r);
      const k = r.int(2, 8); const askFirst = r.chance(0.5);
      const ans = askFirst ? a * k : b * k;
      const expr = askFirst ? `${a} : ${b} = □ : ${b * k}` : `${a} : ${b} = ${a * k} : □`;
      return {
        sig: expr, th: `${expr} □ คือเท่าไร?`, en: `${expr}  What is □?`, expr,
        ...num(r, ans, [askFirst ? b * k - (b - a) : a * k + (b - a), askFirst ? a + k : b + k, ans + k]),
        hints: [{ th: `${askFirst ? b : a} คูณด้วยเท่าไรได้ ${askFirst ? b * k : a * k}? คูณอีกตัวด้วยจำนวนเดียวกัน`, en: `What was ${askFirst ? b : a} multiplied by? Do the same to the other.` }],
        explain: { th: `คูณด้วย ${k} ทั้งคู่: ${a * k} : ${b * k}`, en: `× ${k}: ${a * k} : ${b * k}` }
      };
    }
  },
  {
    id: 'M8.gcd', level: 8, strand: 'number', game: 'math-rocket-sprint', std: 'ค 1.1 ป.6/4 ห.ร.ม.',
    title: { th: 'ห.ร.ม.', en: 'Greatest common factor' },
    gen(r) {
      const g = r.int(2, 12); let x = r.int(2, 9); let y = r.int(2, 9); while (K.gcd(x, y) !== 1 || x === y) { x = r.int(2, 9); y = r.int(2, 9); }
      const a = g * x; const b = g * y;
      return {
        sig: `g${a},${b}`, th: `ห.ร.ม. ของ ${a} และ ${b} คือเท่าไร?`, en: `What is the GCF of ${a} and ${b}?`,
        ...num(r, g, [K.lcm(a, b), Math.min(a, b), g * 2 <= Math.min(a, b) ? g * 2 : g + 1, 1]),
        hints: [{ th: 'หาจำนวนที่มากที่สุดที่หารทั้งสองจำนวนลงตัว', en: 'Biggest number that divides both.' }],
        explain: { th: `${a} = ${g} × ${x}, ${b} = ${g} × ${y} ห.ร.ม. = ${g}`, en: String(g) }
      };
    }
  },
  {
    id: 'M8.lcm', level: 8, strand: 'number', game: 'math-rocket-sprint', std: 'ค 1.1 ป.6/5 ค.ร.น.',
    title: { th: 'ค.ร.น.', en: 'Least common multiple' },
    gen(r) {
      let a = r.int(3, 15); let b = r.int(3, 15); while (a === b || a % b === 0 || b % a === 0) { a = r.int(3, 15); b = r.int(3, 15); }
      const ans = K.lcm(a, b);
      return {
        sig: `l${Math.min(a, b)},${Math.max(a, b)}`, th: `ค.ร.น. ของ ${a} และ ${b} คือเท่าไร?`, en: `What is the LCM of ${a} and ${b}?`,
        ...num(r, ans, [a * b === ans ? ans * 2 : a * b, K.gcd(a, b), ans + Math.min(a, b)]),
        hints: [{ th: `ไล่พหุคูณของ ${Math.max(a, b)} จนเจอตัวที่ ${Math.min(a, b)} หารลงตัว`, en: `List multiples of ${Math.max(a, b)} until ${Math.min(a, b)} divides one.` }],
        explain: { th: `ค.ร.น. = ${ans}`, en: String(ans) }
      };
    }
  },
  {
    id: 'M8.discount', level: 8, strand: 'money', game: 'math-baht-shop', std: 'ค 1.1 ป.6/12 โจทย์ปัญหาร้อยละ (ลดราคา กำไร)',
    title: { th: 'ลดราคา / กำไร (ร้อยละ)', en: 'Discounts' },
    gen(r) {
      const price = r.pick([200, 250, 300, 400, 450, 500, 600, 800, 1200]); const p = r.pick([10, 15, 20, 25, 30, 40, 50]);
      const off = (price * p) / 100; if (!Number.isInteger(off)) return this.gen(r);
      const em = r.pick(['👟', '🎒', '🧸', '🎧', '⌚']);
      return {
        sig: `${price}-${p}`, th: `ของราคา ${price} บาท ลดราคา ${p}% ต้องจ่ายกี่บาท?`, en: `${price} baht with ${p}% off. How much do you pay?`,
        visual: { kind: 'price', em, price, discountPct: p },
        ...num(r, price - off, [off, price - p, price + off]),
        hints: [{ th: `หาส่วนลดก่อน: ${p}% ของ ${price}`, en: `First find ${p}% of ${price}.` }, { th: `ส่วนลด ${off} บาท แล้วเอาไปลบราคาเต็ม`, en: `Discount is ${off}. Subtract it.` }],
        explain: { th: `${price} − ${off} = ${price - off} บาท`, en: String(price - off) }
      };
    }
  },
  {
    id: 'M8.circle', level: 8, strand: 'measurement', game: 'math-measure-lab', std: 'ค 2.1 ป.6/3 ความยาวรอบรูปและพื้นที่วงกลม',
    title: { th: 'เส้นรอบวงและพื้นที่วงกลม (π = 22/7)', en: 'Circles (π = 22/7)' },
    gen(r) {
      const rad = r.pick([7, 14, 21, 28, 35]); const area = r.chance(0.5);
      const ans = area ? (22 * rad * rad) / 7 : (2 * 22 * rad) / 7;
      return {
        sig: `c${rad}${area}`, th: `วงกลมรัศมี ${rad} ซม. มี${area ? 'พื้นที่กี่ตารางเซนติเมตร' : 'ความยาวเส้นรอบวงกี่เซนติเมตร'}? (ใช้ π = 22/7)`, en: `Circle with radius ${rad} cm. ${area ? 'Area' : 'Circumference'}? (π = 22/7)`,
        visual: { kind: 'circle', r: rad, unit: 'ซม.' },
        ...num(r, ans, area ? [(2 * 22 * rad) / 7, (22 * rad) / 7, ans * 2] : [(22 * rad * rad) / 7, (22 * rad) / 7, ans * 2]),
        hints: [{ th: area ? 'พื้นที่ = π × r × r' : 'เส้นรอบวง = 2 × π × r', en: area ? 'Area = π × r²' : 'Circumference = 2πr' }],
        explain: { th: area ? `22/7 × ${rad} × ${rad} = ${fmt(ans)}` : `2 × 22/7 × ${rad} = ${fmt(ans)}`, en: fmt(ans) }
      };
    }
  },
  {
    id: 'M8.triangle', level: 8, strand: 'geometry', game: 'math-shape-safari', std: 'ค 2.2 ป.6/1 จำแนกรูปสามเหลี่ยมตามสมบัติ',
    title: { th: 'ชนิดของรูปสามเหลี่ยม', en: 'Classify triangles' },
    gen(r) {
      const byAngle = r.chance(0.5);
      if (byAngle) {
        const T = [{ key: 'right', th: 'สามเหลี่ยมมุมฉาก', en: 'right', a: () => { const x = r.int(20, 70); return [90, x, 90 - x]; } }, { key: 'acute', th: 'สามเหลี่ยมมุมแหลม', en: 'acute', a: () => { const x = r.int(50, 80); const y = r.int(50, 80); return 180 - x - y < 90 && 180 - x - y > 0 ? [x, y, 180 - x - y] : [60, 60, 60]; } }, { key: 'obtuse', th: 'สามเหลี่ยมมุมป้าน', en: 'obtuse', a: () => { const x = r.int(100, 140); const y = r.int(10, 180 - x - 10); return [x, y, 180 - x - y]; } }];
        const t = r.pick(T); const ang = t.a();
        const mk = (x) => ({ key: x.key, label: x.th, accept: [x.th, x.en] });
        return {
          sig: `ta${ang.join(',')}`, th: `สามเหลี่ยมที่มีมุม ${ang.join('°, ')}° เป็นสามเหลี่ยมชนิดใด?`, en: `A triangle with angles ${ang.join('°, ')}°. What type?`,
          choices: r.shuffle(T.map(mk)), answer: t.key, answerKind: 'choice',
          hints: [{ th: 'ดูมุมที่ใหญ่ที่สุด: = 90° มุมฉาก, > 90° มุมป้าน, ทุกมุม < 90° มุมแหลม', en: 'Look at the biggest angle.' }],
          explain: { th: t.th, en: t.en }
        };
      }
      const T = [{ key: 'equilateral', th: 'สามเหลี่ยมด้านเท่า', en: 'equilateral', s: () => { const x = r.int(3, 12); return [x, x, x]; } }, { key: 'isosceles', th: 'สามเหลี่ยมหน้าจั่ว', en: 'isosceles', s: () => { const x = r.int(4, 12); let y = r.int(3, 12); while (y === x || y >= 2 * x) y = r.int(3, 12); return [x, x, y]; } }, { key: 'scalene', th: 'สามเหลี่ยมด้านไม่เท่า', en: 'scalene', s: () => { const x = r.int(4, 8); return [x, x + 1, x + 2]; } }];
      const t = r.pick(T); const sides = r.shuffle(t.s());
      const mk = (x) => ({ key: x.key, label: x.th, accept: [x.th, x.en] });
      return {
        sig: `ts${sides.join(',')}`, th: `สามเหลี่ยมที่มีด้านยาว ${sides.join(', ')} ซม. เป็นสามเหลี่ยมชนิดใด?`, en: `A triangle with sides ${sides.join(', ')} cm. What type?`,
        choices: r.shuffle(T.map(mk)), answer: t.key, answerKind: 'choice',
        hints: [{ th: 'ดูว่ามีด้านยาวเท่ากันกี่ด้าน', en: 'How many sides are equal?' }],
        explain: { th: t.th, en: t.en }
      };
    }
  },
  {
    id: 'M8.pie', level: 8, strand: 'data', game: 'math-graph-detective', std: 'ค 3.1 ป.6/1 แผนภูมิรูปวงกลม',
    title: { th: 'แผนภูมิรูปวงกลม', en: 'Pie charts' },
    gen(r) {
      const total = r.pick([40, 60, 80, 120, 200]);
      const pcts = r.pick([[50, 25, 25], [40, 35, 25], [30, 30, 40], [20, 30, 50], [10, 40, 50], [25, 25, 50]]);
      const labels = r.sample(['ฟุตบอล', 'ว่ายน้ำ', 'ดนตรี', 'วาดรูป', 'อ่านหนังสือ'], 3);
      const i = r.int(0, 2); const ans = (total * pcts[i]) / 100;
      if (!Number.isInteger(ans)) return this.gen(r);
      return {
        sig: `${total}${pcts.join(',')}${i}`, th: `นักเรียน ${total} คน ชอบ${labels[i]} ${pcts[i]}% คิดเป็นกี่คน?`, en: `${total} students; ${pcts[i]}% like it. How many students?`,
        visual: { kind: 'piechart', slices: labels.map((l, k) => ({ label: l, pct: pcts[k] })) },
        ...num(r, ans, [pcts[i], total - ans, ans + 10]),
        hints: [{ th: `${pcts[i]}% ของ ${total} = ${total} × ${pcts[i]} ÷ 100`, en: `${pcts[i]}% of ${total}` }],
        explain: { th: `${total} × ${pcts[i]}/100 = ${ans} คน`, en: String(ans) }
      };
    }
  },
  {
    id: 'M8.nth_term', level: 8, strand: 'pattern', game: 'math-pattern-train', std: 'ค 1.2 ป.6/1 แก้ปัญหาเกี่ยวกับแบบรูป',
    title: { th: 'แบบรูป: หาพจน์ที่ n', en: 'Find the nth term' },
    gen(r) {
      const a = r.int(1, 12); const d = r.int(2, 9); const n = r.pick([8, 10, 12, 15, 20]);
      const seq = [0, 1, 2, 3].map((k) => a + k * d); const ans = a + (n - 1) * d;
      return {
        sig: `${a}${d}${n}`, th: `แบบรูป ${seq.join(', ')}, ... พจน์ที่ ${n} คือเท่าไร?`, en: `${seq.join(', ')}, ... What is term ${n}?`,
        visual: { kind: 'pattern', seq: [...seq.map(String), '…', `(${n}) ?`] },
        ...num(r, ans, [a + n * d, n * d, ans - d + 1]),
        hints: [{ th: `เพิ่มทีละ ${d} จากพจน์แรกต้องเพิ่มอีก ${n - 1} ครั้ง`, en: `Add ${d}, ${n - 1} times to the first term.` }],
        explain: { th: `${a} + (${n} − 1) × ${d} = ${ans}`, en: String(ans) }
      };
    }
  }
];

const SKILL_MAP = new Map(SKILLS.map((s) => [s.id, s]));

module.exports = { SKILLS, SKILL_MAP, timeLabel };
