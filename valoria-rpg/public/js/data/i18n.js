// Valoria Online — Localization Helper (English Primary + Optional Thai Toggle)

let currentLang = localStorage.getItem('valoria_lang') || 'en';

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  currentLang = lang === 'th' ? 'th' : 'en';
  localStorage.setItem('valoria_lang', currentLang);
  return currentLang;
}

export function t(en, th) {
  return currentLang === 'th' && th ? th : en;
}

export function pickName(obj) {
  if (!obj) return '';
  if (currentLang === 'th') return obj.th || obj.name || obj.en || '';
  return obj.en || obj.name || '';
}

export function pickDesc(obj) {
  if (!obj) return '';
  if (currentLang === 'th') return obj.descTh || obj.desc || obj.loreTh || obj.lore || '';
  return obj.descEn || obj.desc || obj.loreEn || obj.lore || '';
}

export function formatNum(n) {
  const v = Math.floor(Number(n) || 0);
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${(v / 1_000).toFixed(1)}k`;
  return v.toLocaleString('en-US');
}
