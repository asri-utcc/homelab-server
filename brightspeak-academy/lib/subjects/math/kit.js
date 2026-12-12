'use strict';
// Shared building blocks for math problem generators: seeded RNG, counting items with Thai classifiers,
// number formatting and misconception-based distractors. Every answer is computed here, never by the AI.

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRng(seed) {
  const next = mulberry32(seed);
  const r = {
    next,
    int(lo, hi) { return lo + Math.floor(next() * (hi - lo + 1)); },
    pick(arr) { return arr[Math.floor(next() * arr.length)]; },
    chance(p) { return next() < p; },
    shuffle(arr) {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    sample(arr, n) { return r.shuffle(arr).slice(0, n); }
  };
  return r;
}

// Countable things with the correct Thai classifier (ลักษณนาม) and English plural
const ITEMS = [
  { em: '🍎', th: 'แอปเปิ้ล', cls: 'ลูก', en: 'apple', pl: 'apples' },
  { em: '🍌', th: 'กล้วย', cls: 'ลูก', en: 'banana', pl: 'bananas' },
  { em: '🍊', th: 'ส้ม', cls: 'ลูก', en: 'orange', pl: 'oranges' },
  { em: '🎈', th: 'ลูกโป่ง', cls: 'ลูก', en: 'balloon', pl: 'balloons' },
  { em: '⚽', th: 'ลูกบอล', cls: 'ลูก', en: 'ball', pl: 'balls' },
  { em: '🐟', th: 'ปลา', cls: 'ตัว', en: 'fish', pl: 'fish' },
  { em: '🐱', th: 'แมว', cls: 'ตัว', en: 'cat', pl: 'cats' },
  { em: '🐥', th: 'ลูกเจี๊ยบ', cls: 'ตัว', en: 'chick', pl: 'chicks' },
  { em: '🦋', th: 'ผีเสื้อ', cls: 'ตัว', en: 'butterfly', pl: 'butterflies' },
  { em: '🚗', th: 'รถ', cls: 'คัน', en: 'car', pl: 'cars' },
  { em: '⭐', th: 'ดาว', cls: 'ดวง', en: 'star', pl: 'stars' },
  { em: '🌸', th: 'ดอกไม้', cls: 'ดอก', en: 'flower', pl: 'flowers' },
  { em: '✏️', th: 'ดินสอ', cls: 'แท่ง', en: 'pencil', pl: 'pencils' },
  { em: '📘', th: 'หนังสือ', cls: 'เล่ม', en: 'book', pl: 'books' },
  { em: '🍪', th: 'คุกกี้', cls: 'ชิ้น', en: 'cookie', pl: 'cookies' },
  { em: '🥚', th: 'ไข่', cls: 'ฟอง', en: 'egg', pl: 'eggs' },
  { em: '🧁', th: 'คัพเค้ก', cls: 'ชิ้น', en: 'cupcake', pl: 'cupcakes' },
  { em: '🐸', th: 'กบ', cls: 'ตัว', en: 'frog', pl: 'frogs' }
];

const KIDS = [
  { th: 'น้องภูมิ', en: 'Poom' }, { th: 'น้องมีนา', en: 'Mina' }, { th: 'น้องต้นกล้า', en: 'Tonkla' },
  { th: 'น้องใบเตย', en: 'Baitoey' }, { th: 'น้องข้าวหอม', en: 'Khaohom' }, { th: 'น้องปลื้ม', en: 'Pluem' }
];

function plural(item, n) { return n === 1 ? item.en : item.pl; }

function fmt(n) {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return Math.abs(n) >= 10000 ? n.toLocaleString('en-US') : String(n);
  return String(Number(n.toFixed(3)));
}

function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; }
function lcm(a, b) { return Math.abs(a * b) / gcd(a, b); }

function simplify(n, d) { const g = gcd(n, d); return [n / g, d / g]; }
function fracLabel(n, d) {
  if (d === 1) return String(n);
  return `${n}/${d}`;
}
function mixedLabel(n, d) {
  const [sn, sd] = simplify(n, d);
  if (sd === 1) return String(sn);
  const w = Math.floor(sn / sd);
  const rem = sn - w * sd;
  return w > 0 ? `${w} ${rem}/${sd}` : `${rem}/${sd}`;
}

// Numeric answer choices: answer + realistic mistakes (+/-1, forgot to carry, swapped digits...),
// all distinct, non-negative and different from the answer.
function numChoices(r, answer, mistakes = [], count = 3) {
  const isInt = Number.isInteger(answer);
  const key = (v) => (isInt ? String(v) : String(Number(v.toFixed(3))));
  const seen = new Set([key(answer)]);
  const out = [answer];
  const ok = (v) => Number.isFinite(v) && v >= 0 && (!isInt || Number.isInteger(v)) && !seen.has(key(v));
  for (const m of r.shuffle(mistakes)) {
    if (out.length >= count) break;
    if (ok(m)) { seen.add(key(m)); out.push(m); }
  }
  const step = isInt ? 1 : (Math.abs(answer) < 1 ? 0.1 : 1);
  const fill = [answer + step, answer - step, answer + 2 * step, answer + 10 * step, answer - 2 * step, answer + 3 * step];
  for (const m of fill) {
    if (out.length >= count) break;
    if (ok(m)) { seen.add(key(m)); out.push(m); }
  }
  return r.shuffle(out).map((v) => ({ key: key(v), label: fmt(v), value: v }));
}

function swapDigits(n) {
  const s = String(n);
  if (s.length !== 2 || s[0] === s[1] || s[1] === '0') return null;
  return Number(s[1] + s[0]);
}

// Text choices ({ key, label, ...extra }) with the answer kept in, shuffled
function textChoices(r, answerChoice, others, count = 3) {
  const out = [answerChoice];
  for (const o of r.shuffle(others)) {
    if (out.length >= count) break;
    if (!out.some((x) => x.key === o.key)) out.push(o);
  }
  return r.shuffle(out);
}

module.exports = {
  makeRng, ITEMS, KIDS, plural, fmt, gcd, lcm, simplify, fracLabel, mixedLabel,
  numChoices, textChoices, swapDigits
};
