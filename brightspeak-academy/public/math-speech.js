'use strict';
// Spoken-answer checker for math boards (browser + Node tests).
// The teacher (LLM) never decides right/wrong itself: it passes what the child said to board_check_answer,
// and this file compares it with the answer the server generated.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BrightSpeakMathSpeech = api;
}(typeof self !== 'undefined' ? self : this, function () {
  const TH_DIGITS = { 'ศูนย์': 0, 'หนึ่ง': 1, 'เอ็ด': 1, 'สอง': 2, 'ยี่': 2, 'สาม': 3, 'สี่': 4, 'ห้า': 5, 'หก': 6, 'เจ็ด': 7, 'แปด': 8, 'เก้า': 9 };
  const TH_UNITS = { 'สิบ': 10, 'ร้อย': 100, 'พัน': 1000, 'หมื่น': 10000, 'แสน': 100000, 'ล้าน': 1000000 };
  const TH_WORDS = Object.keys(TH_DIGITS).concat(Object.keys(TH_UNITS)).sort((a, b) => b.length - a.length);
  const EN_SMALL = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const EN_SCALE = { hundred: 100, thousand: 1000, million: 1000000 };
  const EN_FRAC = { half: 2, halves: 2, third: 3, thirds: 3, quarter: 4, quarters: 4, fourth: 4, fourths: 4, fifth: 5, fifths: 5, sixth: 6, sixths: 6, eighth: 8, eighths: 8, tenth: 10, tenths: 10 };

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)))
      .replace(/(\d),(?=\d{3}\b)/g, '$1')
      .replace(/[“”"'!?]/g, ' ')
      .trim();
  }

  // Thai number words → number (สิบเอ็ด = 11, ยี่สิบห้า = 25, ร้อยสอง = 102)
  function thaiRunToNumber(run) {
    let total = 0; let current = 0; let i = 0; let any = false;
    while (i < run.length) {
      const w = TH_WORDS.find((x) => run.startsWith(x, i));
      if (!w) return null;
      i += w.length; any = true;
      if (w in TH_DIGITS) { current = TH_DIGITS[w]; continue; }
      const unit = TH_UNITS[w];
      if (unit === 1000000) { total = (total + (current || (total ? 0 : 1))) * unit; current = 0; continue; }
      total += (current || 1) * unit;
      current = 0;
    }
    return any ? total + current : null;
  }

  // Splits a normalized string into tokens: numbers and the connector words we care about
  function tokenize(text) {
    const s = normalize(text);
    const tokens = [];
    const re = /(\d+(?:\.\d+)?)|([a-z]+)|([฀-๿]+)|([:/.])/g;
    let m;
    while ((m = re.exec(s))) {
      if (m[1]) tokens.push({ num: Number(m[1]) });
      else if (m[2]) tokens.push({ en: m[2] });
      else if (m[3]) {
        // Thai has no spaces: peel off number runs inside a longer Thai string
        let rest = m[3];
        while (rest) {
          let j = 0;
          while (j < rest.length && !TH_WORDS.some((w) => rest.startsWith(w, j))) j += 1;
          if (j > 0) { tokens.push({ th: rest.slice(0, j) }); rest = rest.slice(j); continue; }
          let k = 0;
          for (;;) {
            const w = TH_WORDS.find((x) => rest.startsWith(x, k));
            if (!w) break;
            k += w.length;
          }
          const n = thaiRunToNumber(rest.slice(0, k));
          if (n !== null) tokens.push({ num: n, thNum: true });
          rest = rest.slice(k);
        }
      } else tokens.push({ sym: m[4] });
    }
    // Merge English number words ("twenty five", "one hundred and two")
    const out = [];
    let acc = null; let cur = 0;
    const flush = () => { if (acc !== null) { out.push({ num: acc + cur }); acc = null; cur = 0; } };
    for (const t of tokens) {
      if (t.en && (t.en in EN_SMALL || t.en in EN_SCALE || (t.en === 'and' && acc !== null))) {
        if (t.en in EN_SMALL) {
          const v = EN_SMALL[t.en];
          // "twenty five" / "one hundred two" continue a number; "eight thirty" is two numbers
          const continues = acc !== null && ((cur >= 20 && cur % 10 === 0 && cur < 100 && v < 10) || (cur > 0 && cur % 100 === 0 && v < 100) || (cur === 0 && acc > 0 && v < 1000));
          if (!continues) { flush(); acc = 0; cur = 0; }
          cur += v;
          continue;
        }
        if (acc === null) { acc = 0; cur = 0; }
        if (t.en === 'and') continue;
        else if (t.en in EN_SCALE) {
          const sc = EN_SCALE[t.en];
          if (sc >= 1000) { acc = (acc + (cur || 1)) * sc; cur = 0; } else cur = (cur || 1) * sc;
        }
        continue;
      }
      flush();
      out.push(t);
    }
    flush();
    return out;
  }

  function parseSpoken(text) {
    const toks = tokenize(text);
    const nums = [];
    let fraction = null; let decimal = null; let time = null;
    const isWord = (t, list) => t && ((t.th && list.some((w) => t.th.includes(w))) || (t.en && list.includes(t.en)) || (t.sym && list.includes(t.sym)));
    for (let i = 0; i < toks.length; i += 1) {
      const t = toks[i];
      if (t.num === undefined) continue;
      nums.push(t.num);
      const nx = toks[i + 1]; const nn = toks[i + 2];
      // a/b · "สามส่วนสี่" · "three over four" · "one third"
      if (nn && nn.num !== undefined && isWord(nx, ['ส่วน', 'over', '/', 'ใน'])) {
        // Thai "หนึ่งในสี่" is read top-first; "ใน" works the same way. A number just before it
        // ("2 1/3", "สองและหนึ่งส่วนสาม", "two and one over three") is the whole part.
        const p1 = toks[i - 1]; const p2 = toks[i - 2];
        const whole = p1 && p1.num !== undefined ? p1.num : (p2 && p2.num !== undefined && isWord(p1, ['และ', 'and', 'กับ']) ? p2.num : 0);
        fraction = { n: t.num, d: nn.num, whole };
      }
      if (nx && nx.en && EN_FRAC[nx.en]) fraction = { n: t.num, d: EN_FRAC[nx.en] };
      // 3.5 · "สามจุดห้า" · "three point five"
      if (nn && nn.num !== undefined && isWord(nx, ['จุด', 'point'])) decimal = Number(`${t.num}.${String(nn.num)}`);
      if (Number.isFinite(t.num) && !Number.isInteger(t.num)) decimal = t.num;
      // 8:30 · "แปดโมงครึ่ง" · "แปดนาฬิกาสามสิบนาที" · "eight thirty"
      if (isWord(nx, [':', 'โมง', 'นาฬิกา', "o'clock", 'oclock'])) {
        const mins = nn && nn.num !== undefined ? nn.num : (isWord(nn, ['ครึ่ง']) || (nx.th && nx.th.includes('ครึ่ง')) ? 30 : 0);
        time = { h: t.num, m: mins };
      }
    }
    if (!fraction && toks.some((t) => t.en === 'half' || (t.th && t.th.includes('ครึ่งหนึ่ง')))) fraction = { n: 1, d: 2 };
    if (!time && nums.length === 2 && toks.some((t) => t.sym === ':')) time = { h: nums[0], m: nums[1] };
    return { nums, fraction, decimal, time, text: normalize(text) };
  }

  const close = (a, b) => Math.abs(a - b) < 1e-6;

  // → { verdict: 'correct' | 'wrong' | 'unclear', heard, choiceKey }
  function checkSpoken(problem, text) {
    const said = parseSpoken(text);
    const choices = problem.choices || [];
    const answer = choices.find((c) => c.key === problem.answer) || {};
    const flat = said.text.replace(/\s+/g, '');
    const kind = problem.answerKind;

    // Word answers (shapes, sides, colours, > < =, angle names): longest matching word wins
    const wordHits = [];
    for (const c of choices) {
      for (const w of [c.label, ...(c.accept || [])].filter((x) => x && String(x).length > 1 && !/^[\d/:. ]+$/.test(String(x)))) {
        const ww = normalize(w).replace(/\s+/g, '');
        if (ww && flat.includes(ww)) wordHits.push({ key: c.key, len: ww.length });
      }
    }
    if (wordHits.length) {
      const best = wordHits.sort((a, b) => b.len - a.len)[0];
      return { verdict: best.key === problem.answer ? 'correct' : 'wrong', heard: said.text, choiceKey: best.key };
    }
    if (kind === 'choice' && said.nums.length) {
      // e.g. symbols typed as text, or numeric choice labels
      const hit = choices.find((c) => String(c.label).trim() === String(said.nums[said.nums.length - 1]));
      if (hit) return { verdict: hit.key === problem.answer ? 'correct' : 'wrong', heard: said.text, choiceKey: hit.key };
    }
    if (kind === 'time' && said.time) {
      const [ah, am] = String(problem.answer).split(':').map(Number);
      const ok = (said.time.h % 12) === (ah % 12) && said.time.m === am;
      return { verdict: ok ? 'correct' : 'wrong', heard: said.text };
    }
    if (kind === 'fraction') {
      const target = Number.isFinite(answer.value) ? answer.value : null;
      let val = null;
      if (said.fraction && said.fraction.d) val = (said.fraction.whole || 0) + said.fraction.n / said.fraction.d; else if (said.decimal !== null) val = said.decimal;
      else if (said.nums.length === 1) val = said.nums[0];
      if (val === null || target === null) return { verdict: 'unclear', heard: said.text };
      return { verdict: close(val, target) ? 'correct' : 'wrong', heard: said.text };
    }
    if (kind === 'number') {
      const target = Number.isFinite(answer.value) ? answer.value : Number(problem.answer);
      let val = said.decimal !== null ? said.decimal : (said.nums.length ? said.nums[said.nums.length - 1] : null);
      if (val === null) return { verdict: 'unclear', heard: said.text };
      return { verdict: close(val, target) ? 'correct' : 'wrong', heard: said.text };
    }
    return { verdict: 'unclear', heard: said.text };
  }

  return { normalize, parseSpoken, checkSpoken, thaiRunToNumber };
}));
