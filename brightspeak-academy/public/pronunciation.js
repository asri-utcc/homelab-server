/**
 * BrightSpeak Pronunciation Gate — a second, deterministic check on top of the Live teacher's ears.
 *
 * The Live model tends to praise every attempt ("bed" → child says "bod" → "Great job!"). Before a spoken
 * word is ticked ✓ the board now compares the target word with:
 *   - the child's own speech transcript (Gemini inputAudioTranscription, independent of the teacher), and
 *   - what the teacher reports it heard (`heard` argument of board_mark_spoken_correct).
 *
 * Strictness levels (admin sets a global default + per-child override):
 *   participation — any real attempt counts; a wrong word is still modelled once but never blocks the game
 *   gentle        — the word must be recognisable (same first sound, roughly the same shape)
 *   standard      — first sound, vowel and final consonant must match (d/t, g/k … voicing slips allowed)
 *   strict        — must be the exact word (homophones / plural -s allowed)
 *
 * Works in the browser (window.BrightSpeakPronunciation) and in Node (require) for unit tests.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.BrightSpeakPronunciation = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  const LEVELS = {
    participation: { id: 'participation', maxTries: 1, label: 'เน้นร่วมกิจกรรม (ยอมรับทุกความพยายาม)' },
    gentle: { id: 'gentle', maxTries: 2, label: 'ยืดหยุ่น (ฟังออกว่าเป็นคำนี้ก็ผ่าน)' },
    standard: { id: 'standard', maxTries: 3, label: 'มาตรฐาน (พยัญชนะต้น สระ เสียงท้ายต้องถูก)' },
    strict: { id: 'strict', maxTries: 3, label: 'เข้มงวด (ต้องออกเสียงตรงคำ)' }
  };
  const DEFAULT_LEVEL = 'standard';

  function normalizeLevel(level) {
    return LEVELS[level] ? level : DEFAULT_LEVEL;
  }

  const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

  // Same sound, different spelling (only words a child could plausibly be asked to say)
  const HOMOPHONE_GROUPS = [
    ['two', 'to', 'too'], ['four', 'for', 'fore'], ['eight', 'ate'], ['one', 'won'], ['see', 'sea'],
    ['bee', 'be'], ['pear', 'pair'], ['right', 'write'], ['son', 'sun'], ['flower', 'flour'], ['eye', 'i'],
    ['blue', 'blew'], ['nose', 'knows'], ['tea', 't'], ['night', 'knight'], ['hear', 'here'], ['meet', 'meat'],
    ['no', 'know'], ['red', 'read'], ['dear', 'deer'], ['tail', 'tale'], ['week', 'weak'], ['bear', 'bare'],
    ['hair', 'hare'], ['road', 'rode'], ['wood', 'would'], ['sail', 'sale'], ['ant', 'aunt'], ['whale', 'wail'],
    ['peace', 'piece'], ['mail', 'male'], ['plane', 'plain'], ['bye', 'by', 'buy'], ['new', 'knew'], ['hi', 'high']
  ];
  const HOMOPHONES = new Map();
  for (const g of HOMOPHONE_GROUPS) for (const w of g) HOMOPHONES.set(w, g[0]);

  // First-sound swaps typical for Thai learners — tolerated only at the lenient levels (r/l, v/w, z/s)
  const THAI_SWAPS = { r: 'l', l: 'r', v: 'w', w: 'v', z: 's', s: 'z' };

  const VOICING = { d: 't', t: 'd', g: 'k', k: 'g', b: 'p', p: 'b', v: 'f', f: 'v', z: 's', s: 'z', j: 'ch', ch: 'j' };

  function normalizeText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/\b(\d{1,2})\b/g, (m, n) => (Number(n) <= 20 ? NUMBER_WORDS[Number(n)] : m))
      .replace(/[’`]/g, "'")
      .replace(/[^a-z\u0E00-\u0E7F' -]+/g, ' ')
      .replace(/-/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function latinTokens(s) {
    return normalizeText(s).split(' ')
      .map((t) => t.replace(/^'+|'+$/g, '').replace(/'s$/, ''))
      .filter((t) => /^[a-z']+$/.test(t))
      .map((t) => t.replace(/'/g, ''))
      .filter(Boolean);
  }

  // Rough English sound key: fixes spellings that sound the same (ph/f, ck/k, soft c, silent k/w, doubles, final e)
  function soundKey(word) {
    let s = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!s) return '';
    const h = HOMOPHONES.get(s);
    if (h) s = h;
    s = s.replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/^wh/, 'w').replace(/^ps/, 's').replace(/mb$/, 'm');
    s = s.replace(/tch/g, 'ch').replace(/dge/g, 'j').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks');
    s = s.replace(/c(?=[eiy])/g, 's').replace(/c(?!h)/g, 'k');
    s = s.replace(/igh/g, 'i').replace(/gh$/, '');
    s = s.replace(/(.)\1+/g, '$1');
    if (s.length > 3 && /[^aeiou]e$/.test(s) && /[aeiouy]/.test(s.slice(0, -2))) s = s.slice(0, -1);
    return s;
  }

  // Split a sound key into consonant groups and vowel groups ("y" is a vowel unless it starts the word)
  function shape(key) {
    const cons = [];
    const vows = [];
    const parts = key.match(/[aeiou]+|[^aeiou]+/g) || [];
    parts.forEach((p, i) => {
      if (/^[aeiou]/.test(p)) { vows.push(p); return; }
      // a "y" after the first letter acts like a vowel (happy, my)
      if (p.includes('y') && !(i === 0 && p[0] === 'y')) {
        const [c, ...rest] = p.split('y');
        if (c) cons.push(c);
        vows.push('y');
        const tail = rest.join('');
        if (tail) cons.push(tail);
        return;
      }
      cons.push(p);
    });
    return { cons, vows, first: key[0] || '', last: cons.length && /[^aeiouy]$/.test(key) ? cons[cons.length - 1] : '' };
  }

  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length;
    const n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i += 1) {
      const cur = [i];
      for (let j = 1; j <= n; j += 1) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  function looseConsEqual(a, b) {
    return a === b || VOICING[a] === b;
  }

  function sameWord(cand, target) {
    if (cand === target) return true;
    const hc = HOMOPHONES.get(cand);
    if (hc && hc === HOMOPHONES.get(target)) return true;
    // plural / third-person -s slips ("cats" for "cat", "bus" isn't touched because both must be ≥ 3 letters)
    if (cand.length >= 3 && target.length >= 3) {
      if (cand === `${target}s` || cand === `${target}es` || target === `${cand}s` || target === `${cand}es`) return true;
    }
    return false;
  }

  /** Compare one heard string (letters, maybe several words) against the target. */
  function compare(candRaw, targetRaw) {
    const cand = latinTokens(candRaw).join('');
    const target = latinTokens(targetRaw).join('');
    if (!cand || !target) return null;
    const kc = soundKey(cand);
    const kt = soundKey(target);
    const exact = sameWord(cand, target) || (kc && kc === kt);
    const sc = shape(kc);
    const st = shape(kt);
    const ratio = 1 - lev(kc, kt) / Math.max(kc.length, kt.length, 1);
    const firstSame = sc.first === st.first;
    const firstLoose = firstSame || THAI_SWAPS[sc.first] === st.first;
    const skelLoose = sc.cons.length === st.cons.length && sc.cons.every((c, i) => looseConsEqual(c, st.cons[i]));
    const lastLoose = st.last ? looseConsEqual(sc.last, st.last) : !sc.last;
    const vowelsSame = sc.vows.join('|') === st.vows.join('|');
    return { cand, target, exact, ratio, firstSame, firstLoose, skelLoose, lastLoose, lastC: sc.last, vowelsSame, keyC: kc, keyT: kt };
  }

  function acceptedAt(cmp, level) {
    if (!cmp) return false;
    if (cmp.exact) return true;
    if (level === 'strict') return false;
    const longWord = cmp.keyT.length >= 6;
    const standardOk = (cmp.skelLoose && cmp.vowelsSame && cmp.firstSame)
      || (longWord && cmp.firstSame && cmp.ratio >= 0.85);
    if (level === 'standard') return standardOk;
    // gentle / participation: recognisable word
    return standardOk || (cmp.firstLoose && cmp.ratio >= 0.5) || (cmp.firstLoose && cmp.skelLoose);
  }

  function rank(cmp, level) {
    if (!cmp) return -1;
    return (cmp.exact ? 3 : 0) + (acceptedAt(cmp, level) ? 2 : 0) + cmp.ratio;
  }

  /** Best match of the target inside a free transcript ("um bed bed!", "it is a teddy bear"). */
  function bestMatch(target, text, level) {
    const toks = latinTokens(text);
    if (!toks.length) return null;
    const n = Math.max(1, latinTokens(target).length);
    let best = null;
    for (let size = Math.max(1, n - 1); size <= n + 1; size += 1) {
      for (let i = 0; i + size <= toks.length; i += 1) {
        const c = compare(toks.slice(i, i + size).join(' '), target);
        if (rank(c, level) > rank(best, level)) best = c;
      }
    }
    return best;
  }

  /** Thai-friendly diagnosis the teacher can use to coach the retry. */
  function diagnose(cmp) {
    if (!cmp) return { code: 'no_speech', en: 'No clear English attempt was heard.', th: 'ยังไม่ได้ยินเสียงชัดๆ' };
    if (cmp.exact) return { code: 'ok', en: 'Correct.', th: 'ถูกต้อง' };
    if (cmp.keyC.length < cmp.keyT.length * 0.7 && cmp.keyT.startsWith(cmp.keyC.slice(0, 2))) {
      return { code: 'incomplete', en: `Only part of the word was said ("${cmp.cand}" vs "${cmp.target}").`, th: 'พูดยังไม่ครบทั้งคำ' };
    }
    if (cmp.ratio < 0.4) return { code: 'different_word', en: `That sounded like a different word ("${cmp.cand}"), not "${cmp.target}".`, th: 'ฟังเป็นคำอื่น' };
    if (!cmp.firstSame) return { code: 'first_sound', en: `The first sound is different ("${cmp.cand}" vs "${cmp.target}").`, th: 'เสียงต้นคำยังไม่ตรง' };
    if (!cmp.vowelsSame) return { code: 'vowel', en: `The vowel sound is different ("${cmp.cand}" vs "${cmp.target}").`, th: 'เสียงสระกลางคำยังไม่ตรง' };
    if (!cmp.lastLoose) {
      return !cmp.lastC
        ? { code: 'final_dropped', en: `The final sound is missing ("${cmp.cand}" vs "${cmp.target}").`, th: 'อย่าลืมเสียงท้ายคำ' }
        : { code: 'final_sound', en: `The final sound is different ("${cmp.cand}" vs "${cmp.target}").`, th: 'เสียงท้ายคำยังไม่ตรง' };
    }
    if (!cmp.skelLoose) return { code: 'shape', en: `Some sounds are missing or extra ("${cmp.cand}" vs "${cmp.target}").`, th: 'ยังขาด/เกินบางเสียง' };
    return { code: 'close', en: `Very close but not exact ("${cmp.cand}" vs "${cmp.target}").`, th: 'ใกล้มากแล้ว' };
  }

  /** Only real words get gated (not song lines, sentences, letters or numbers-as-digits). */
  function isGateableTarget(target) {
    const t = String(target || '').trim();
    if (!/^[A-Za-z][A-Za-z' -]{1,30}$/.test(t)) return false;
    return latinTokens(t).length <= 3;
  }

  /**
   * judge(target, { transcript, heard, level, attempt })
   *   transcript — what the child's mic transcription heard (independent)
   *   heard      — what the teacher says it heard
   *   attempt    — 1-based attempt number for this word (after the current one)
   * Returns { accept, effort, verdict, source, heardText, diagnosis, maxTries, level }
   */
  function judge(target, opts = {}) {
    const level = normalizeLevel(opts.level);
    const L = LEVELS[level];
    const attempt = Math.max(1, Number(opts.attempt) || 1);
    const asr = bestMatch(target, opts.transcript, level);
    const model = bestMatch(target, opts.heard, level);
    const sources = [asr, model].filter(Boolean);
    const accepts = sources.map((c) => acceptedAt(c, level));
    // Lenient levels give the benefit of the doubt (any source accepts); standard/strict need every source to agree
    const lenient = level === 'participation' || level === 'gentle';
    let ok;
    if (!sources.length) ok = lenient;
    else ok = lenient ? accepts.some(Boolean) : accepts.every(Boolean);

    // Report the evidence that explains the decision (prefer the independent transcript)
    const shown = (!ok && asr && !acceptedAt(asr, level)) ? asr
      : (!ok && model && !acceptedAt(model, level)) ? model
        : (asr || model);
    const diagnosis = diagnose(shown);
    const exact = sources.length > 0 && sources.every((c) => c.exact);
    const base = {
      level,
      maxTries: L.maxTries,
      attempt,
      source: asr && model ? 'transcript+teacher' : asr ? 'transcript' : model ? 'teacher' : 'none',
      heardText: shown ? shown.cand : '',
      diagnosis
    };
    if (ok) return { ...base, accept: true, effort: false, verdict: exact ? 'correct' : 'close_enough' };
    // participation: never block — accept the try, flag it so the teacher models the word once
    if (level === 'participation') return { ...base, accept: true, effort: true, verdict: 'effort' };
    if (attempt >= L.maxTries) return { ...base, accept: true, effort: true, verdict: 'moved_on' };
    return { ...base, accept: false, effort: false, verdict: sources.length ? 'try_again' : 'no_speech' };
  }

  return { LEVELS, DEFAULT_LEVEL, normalizeLevel, judge, compare, bestMatch, soundKey, isGateableTarget, latinTokens };
});
