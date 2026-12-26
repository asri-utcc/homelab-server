'use strict';
const { getDb, genId, bkkDateKey } = require('./db');
const { callGatewayBrain } = require('./ai-engine');
const { OBJECT_BANK } = require('./object-bank');

const DAILY_CUSTOM_STORY_LIMIT = 3;

const HERO_CHOICES = [
  { id: 'lion', nameEn: 'Leo the Lion', nameTh: 'สิงโตลีโอ', emoji: '🦁' },
  { id: 'unicorn', nameEn: 'Starry Unicorn', nameTh: 'ยูนิคอร์นสตาร์', emoji: '🦄' },
  { id: 'cat', nameEn: 'Mochi the Cat', nameTh: 'น้องแมวโมจิ', emoji: '🐱' },
  { id: 'elephant', nameEn: 'Mali the Elephant', nameTh: 'น้องช้างมะลิ', emoji: '🐘' },
  { id: 'fox', nameEn: 'Foxy Explorer', nameTh: 'จิ้งจอกฟ็อกซี่', emoji: '🦊' },
  { id: 'dino', nameEn: 'Minty Dino', nameTh: 'ไดโนมินต์', emoji: '🦕' },
  { id: 'panda', nameEn: 'Professor Panda', nameTh: 'แพนด้าอัจฉริยะ', emoji: '🐼' },
  { id: 'astronaut', nameEn: 'Captain Bunny', nameTh: 'กัปตันบันนี่', emoji: '🐰' }
];

const PLACE_CHOICES = [
  { id: 'space', nameEn: 'Starry Space Station', nameTh: 'สถานีอวกาศดวงดาว', emoji: '🚀', sceneStyle: 'space', skyMood: 'night', themeColor: '#6366f1' },
  { id: 'ocean', nameEn: 'Glowing Coral Reef', nameTh: 'ปะการังใต้ท้องทะเล', emoji: '🐳', sceneStyle: 'ocean', skyMood: 'underwater', themeColor: '#0ea5e9' },
  { id: 'castle', nameEn: 'Rainbow Cloud Castle', nameTh: 'ปราสาทสายรุ้งบนเมฆ', emoji: '🏰', sceneStyle: 'castle', skyMood: 'magic', themeColor: '#8b5cf6' },
  { id: 'kitchen', nameEn: 'Sweet Boba Bakery', nameTh: 'ร้านขนมและชานมไข่มุก', emoji: '🧁', sceneStyle: 'kitchen', skyMood: 'sunny', themeColor: '#ec4899' },
  { id: 'farm', nameEn: 'Sunny Green Farm', nameTh: 'ฟาร์มสีเขียวแสนสุข', emoji: '🌻', sceneStyle: 'farm', skyMood: 'morning', themeColor: '#10b981' },
  { id: 'meadow', nameEn: 'Safari Adventure Camp', nameTh: 'แคมป์ซาฟารีทุ่งหญ้า', emoji: '🏕️', sceneStyle: 'meadow', skyMood: 'sunny', themeColor: '#f59e0b' }
];

const MAGIC_ITEM_CHOICES = [
  { id: 'boba', nameEn: 'Magic Boba Cup', nameTh: 'แก้วชานมวิเศษ', emoji: '🧋' },
  { id: 'key', nameEn: 'Golden Key', nameTh: 'กุญแจทองคำ', emoji: '🔑' },
  { id: 'wand', nameEn: 'Rainbow Wand', nameTh: 'คทาสายรุ้ง', emoji: '🪄' },
  { id: 'crown', nameEn: 'Starlight Crown', nameTh: 'มงกุฎแสงดาว', emoji: '👑' },
  { id: 'bike', nameEn: 'Flying Bicycle', nameTh: 'จักรยานเหาะได้', emoji: '🚲' },
  { id: 'clock', nameEn: 'Talking Clock', nameTh: 'นาฬิกาพูดได้', emoji: '🕰️' }
];

function findById(list, id) {
  return list.find((x) => x.id === id) || list[0];
}

function getWordMeta(word) {
  const key = String(word || '').toLowerCase().trim();
  const hit = OBJECT_BANK.find((o) => String(o.word || '').toLowerCase() === key);
  if (hit) return { word: hit.word, th: hit.th || hit.word, emoji: hit.emoji || '⭐' };
  return { word: key, th: key, emoji: '⭐' };
}

function buildTemplateStory({ id, student, hero, place, item, weakWordObjs }) {
  const nick = String(student.nickname || 'Hero').trim();
  const w1 = weakWordObjs[0] || { word: 'star', th: 'ดวงดาว', emoji: '⭐' };
  const w2 = weakWordObjs[1] || { word: 'friend', th: 'เพื่อน', emoji: '🤝' };
  const w3 = weakWordObjs[2] || { word: 'happy', th: 'มีความสุข', emoji: '😊' };
  const title = `${nick} & The ${item.nameEn}`;
  const titleTh = `${nick} กับ${item.nameTh}ที่${place.nameTh}`;

  const pages = [
    {
      pageNo: 1,
      scene: place.sceneStyle,
      skyMood: place.skyMood,
      text: `One bright day, ${nick} and ${hero.nameEn} arrived at the ${place.nameEn}.`,
      th: `วันหนึ่งที่สดใส ${nick} และ${hero.nameTh}เดินทางมาถึง${place.nameTh}`,
      hotspots: [
        { id: 'c1_h1', x: 26, y: 58, emoji: hero.emoji, word: hero.nameEn.split(' ').pop().toLowerCase(), th: hero.nameTh, anim: 'bounce', sfx: 'pop', say: `${hero.nameEn} is ready to explore!` },
        { id: 'c1_h2', x: 64, y: 40, emoji: place.emoji, word: place.sceneStyle, th: place.nameTh, anim: 'pulse', sfx: 'chime', say: `Welcome to the ${place.nameEn}!` },
        { id: 'c1_h3', x: 76, y: 68, emoji: item.emoji, word: item.id, th: item.nameTh, anim: 'wiggle', sfx: 'sparkle', say: `A glowing ${item.nameEn}!` }
      ]
    },
    {
      pageNo: 2,
      scene: place.sceneStyle,
      skyMood: place.skyMood,
      text: `They found a shiny ${item.nameEn}! Right beside it was a friendly ${w1.word}.`,
      th: `พวกเขาเจอ${item.nameTh}วิบวับ และข้างๆ กันมี${w1.th}สุดน่ารักอยู่ด้วย`,
      hotspots: [
        { id: 'c2_h1', x: 30, y: 52, emoji: item.emoji, word: item.id, th: item.nameTh, anim: 'spin', sfx: 'sparkle', say: `Look at the ${item.nameEn}!` },
        { id: 'c2_h2', x: 62, y: 50, emoji: w1.emoji, word: w1.word, th: w1.th, anim: 'bounce', sfx: 'chime', say: `Hello, ${w1.word}!` },
        { id: 'c2_h3', x: 46, y: 30, emoji: '✨', word: 'magic', th: 'เวทมนตร์', anim: 'float', sfx: 'sparkle', say: 'Sparkling magic everywhere!' }
      ]
    },
    {
      pageNo: 3,
      scene: place.sceneStyle,
      skyMood: 'magic',
      text: `"Let us use the ${item.nameEn} together!" said ${hero.nameEn}. Suddenly a ${w2.word} appeared!`,
      th: `"มาใช้${item.nameTh}ด้วยกันเถอะ!" ${hero.nameTh}พูด ทันใดนั้น${w2.th}ก็ปรากฏตัวขึ้น!`,
      hotspots: [
        { id: 'c3_h1', x: 28, y: 46, emoji: hero.emoji, word: hero.nameEn.split(' ').pop().toLowerCase(), th: hero.nameTh, anim: 'wiggle', sfx: 'boing', say: 'Let us try it together!' },
        { id: 'c3_h2', x: 68, y: 54, emoji: w2.emoji, word: w2.word, th: w2.th, anim: 'bounce', sfx: 'pop', say: `Surprise! A ${w2.word}!` },
        { id: 'c3_h3', x: 48, y: 70, emoji: '🌈', word: 'rainbow', th: 'สายรุ้ง', anim: 'pulse', sfx: 'chime', say: 'A bright rainbow bridge!' }
      ]
    },
    {
      pageNo: 4,
      scene: place.sceneStyle,
      skyMood: 'sunset',
      text: `${nick} smiled and shared the magic with every ${w2.word} and ${w1.word} around.`,
      th: `${nick}ยิ้มกว้างและแบ่งปันความสุขให้กับ${w2.th}และ${w1.th}ทุกตัวรอบๆ`,
      hotspots: [
        { id: 'c4_h1', x: 26, y: 60, emoji: w1.emoji, word: w1.word, th: w1.th, anim: 'float', sfx: 'chime', say: `Thank you for the ${w1.word}!` },
        { id: 'c4_h2', x: 52, y: 48, emoji: item.emoji, word: item.id, th: item.nameTh, anim: 'spin', sfx: 'sparkle', say: `The ${item.nameEn} glows warmly.` },
        { id: 'c4_h3', x: 75, y: 58, emoji: w3.emoji, word: w3.word, th: w3.th, anim: 'bounce', sfx: 'pop', say: `Everyone feels ${w3.word}!` }
      ]
    },
    {
      pageNo: 5,
      scene: place.sceneStyle,
      skyMood: 'night',
      text: `Hooray! ${nick} and ${hero.nameEn} cheered under the stars. What a ${w3.word} adventure!`,
      th: `เย้! ${nick}และ${hero.nameTh}ร้องไชโยใต้แสงดาว เป็นการผจญภัยที่สนุกสุดๆ ไปเลย!`,
      hotspots: [
        { id: 'c5_h1', x: 30, y: 56, emoji: hero.emoji, word: hero.nameEn.split(' ').pop().toLowerCase(), th: hero.nameTh, anim: 'bounce', sfx: 'fanfare', say: 'High five, Superstar!' },
        { id: 'c5_h2', x: 56, y: 34, emoji: '🌙', word: 'moon', th: 'ดวงจันทร์', anim: 'float', sfx: 'chime', say: 'Goodnight, shining moon!' },
        { id: 'c5_h3', x: 74, y: 62, emoji: '🏆', word: 'hero', th: 'ฮีโร่', anim: 'pulse', sfx: 'sparkle', say: `${nick} is our story hero!` }
      ]
    }
  ];

  const vocab = [
    { word: item.id, th: item.nameTh, emoji: item.emoji },
    w1,
    w2,
    w3
  ].filter((v, idx, arr) => v && v.word && arr.findIndex((x) => x.word.toLowerCase() === v.word.toLowerCase()) === idx);

  const comprehension = [
    {
      id: 'cq1',
      type: 'tap-vocab',
      promptEn: `Tap the "${w1.word}"!`,
      promptTh: `แตะภาพคำว่า "${w1.th}"`,
      targetWord: w1.word,
      options: [
        { word: w1.word, emoji: w1.emoji, th: w1.th, correct: true },
        { word: item.id, emoji: item.emoji, th: item.nameTh, correct: false },
        { word: 'apple', emoji: '🍎', th: 'แอปเปิล', correct: false },
        { word: 'cloud', emoji: '☁️', th: 'ก้อนเมฆ', correct: false }
      ].sort(() => Math.random() - 0.5)
    },
    {
      id: 'cq2',
      type: 'story-quiz',
      promptEn: `Where did ${nick} and ${hero.nameEn} go?`,
      promptTh: `${nick}กับ${hero.nameTh}ไปผจญภัยที่ไหน?`,
      options: [
        { label: place.nameEn, emoji: place.emoji, correct: true },
        { label: 'Sleepy School Bus', emoji: '🚌', correct: false },
        { label: 'Quiet Supermarket', emoji: '🛒', correct: false }
      ].sort(() => Math.random() - 0.5)
    },
    {
      id: 'cq3',
      type: 'fill-blank',
      sentenceBefore: `${nick} found a glowing`,
      sentenceAfter: 'and shared it with friends.',
      thHint: `${nick}เจอ${item.nameTh}วิบวับแล้วแบ่งปันกับเพื่อนๆ`,
      answer: item.nameEn,
      options: [
        { word: item.nameEn, emoji: item.emoji, correct: true },
        { word: 'Old Shoe', emoji: '👟', correct: false },
        { word: 'Heavy Rock', emoji: '🪨', correct: false }
      ].sort(() => Math.random() - 0.5)
    }
  ];

  return {
    id,
    isCustom: true,
    title,
    titleTh,
    levelBand: (Number(student.level) || 1) <= 1 ? 'starter' : ((Number(student.level) || 1) <= 3 ? 'explorer' : 'hero'),
    minLevel: 0,
    maxLevel: 6,
    coverEmoji: item.emoji,
    themeColor: place.themeColor,
    sceneStyle: place.sceneStyle,
    voiceTeacherId: 'maya',
    summaryTh: `นิทานส่วนตัวของ${nick} กับ${hero.nameTh}ที่${place.nameTh} (ฝึกคำว่า ${vocab.slice(0, 3).map((v) => v.word).join(', ')})`,
    vocab,
    rewardSticker: {
      id: `stk_custom_${id.slice(-8)}`,
      emoji: hero.emoji,
      name: `ตราผู้แต่งเรื่อง ${nick}`,
      enName: `${nick}'s Story Badge`,
      rarity: 'epic',
      storyId: id
    },
    pages,
    comprehension
  };
}

function normalizeAiStory(raw, fallback) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.pages) || raw.pages.length < 3) return null;
  const pages = raw.pages.slice(0, 5).map((pg, idx) => {
    const fbPage = fallback.pages[Math.min(idx, fallback.pages.length - 1)];
    const text = String(pg.text || fbPage.text).replace(/\s+/g, ' ').trim().slice(0, 260);
    const th = String(pg.th || fbPage.th).trim().slice(0, 260);
    const rawHs = Array.isArray(pg.hotspots) && pg.hotspots.length >= 2 ? pg.hotspots.slice(0, 3) : fbPage.hotspots;
    const spots = [[26, 56], [54, 42], [75, 64]];
    const anims = ['bounce', 'spin', 'wiggle', 'float', 'pulse'];
    const sfxList = ['pop', 'chime', 'sparkle', 'boing'];
    const hotspots = rawHs.map((h, hi) => ({
      id: `c${idx + 1}_h${hi + 1}`,
      x: spots[hi % spots.length][0],
      y: spots[hi % spots.length][1],
      emoji: String(h.emoji || '✨').slice(0, 6),
      word: String(h.word || 'star').replace(/[^a-zA-Z0-9 -]/g, '').trim().slice(0, 20) || 'star',
      th: String(h.th || h.word || 'ดาว').trim().slice(0, 30),
      anim: anims[(idx + hi) % anims.length],
      sfx: sfxList[(idx + hi) % sfxList.length],
      say: String(h.say || `${h.word || 'Look'}!`).trim().slice(0, 90)
    }));
    return {
      pageNo: idx + 1,
      scene: fallback.sceneStyle,
      skyMood: ['morning', 'sunny', 'sunset', 'night', 'magic', 'underwater'].includes(pg.skyMood) ? pg.skyMood : fbPage.skyMood,
      text,
      th,
      hotspots
    };
  });
  return {
    ...fallback,
    title: String(raw.title || fallback.title).trim().slice(0, 60),
    titleTh: String(raw.titleTh || fallback.titleTh).trim().slice(0, 80),
    summaryTh: String(raw.summaryTh || fallback.summaryTh).trim().slice(0, 140),
    pages,
    aiGenerated: true
  };
}

async function createCustomStory(student, { heroId, placeId, itemId, useAi = true } = {}, conn = getDb()) {
  const dateKey = bkkDateKey();
  const countRow = conn.prepare('SELECT COUNT(*) AS n FROM student_custom_stories WHERE student_id = ? AND date_key = ?').get(student.id, dateKey);
  if ((Number(countRow && countRow.n) || 0) >= DAILY_CUSTOM_STORY_LIMIT) {
    throw Object.assign(
      new Error(`วันนี้สร้างนิทานครบ ${DAILY_CUSTOM_STORY_LIMIT} เรื่องแล้วครับ กลับมาแต่งเรื่องใหม่พรุ่งนี้นะ!`),
      { status: 429, code: 'daily_story_limit' }
    );
  }

  const hero = findById(HERO_CHOICES, heroId);
  const place = findById(PLACE_CHOICES, placeId);
  const item = findById(MAGIC_ITEM_CHOICES, itemId);

  let weakWords = [];
  try { weakWords = JSON.parse(student.weak_words_json || '[]'); } catch (_) {}
  const pickedWeak = weakWords.filter(Boolean).slice(0, 3).map(getWordMeta);

  const id = genId('cstory_');
  const fallback = buildTemplateStory({ id, student, hero, place, item, weakWordObjs: pickedWeak });

  let finalStory = fallback;
  if (useAi && process.env.BRIGHTSPEAK_DISABLE_AI_STORY !== '1') {
    try {
      const lv = Math.max(0, Math.min(6, Number(student.level) || 1));
      const wordRange = lv <= 1 ? '8-12 words' : (lv <= 3 ? '12-18 words' : '16-26 words');
      const weakHint = pickedWeak.length ? pickedWeak.map((w) => w.word).join(', ') : 'smile, friend, bright';
      const prompt = [
        `Write a joyful 5-page children's English storybook for a Thai child named "${student.nickname}" (age ${student.age || 7}, CEFR level ${lv}).`,
        `Hero: ${hero.nameEn} (${hero.emoji}). Setting: ${place.nameEn} (${place.emoji}). Magic item: ${item.nameEn} (${item.emoji}).`,
        `Weave in these English practice words naturally: ${weakHint}.`,
        `Each page text should be ${wordRange}. Provide natural Thai translation ("th") and 3 cute tappable hotspots per page.`,
        `Return ONLY strict JSON with schema:`,
        `{"title":"...","titleTh":"...","summaryTh":"...","pages":[{"text":"...","th":"...","skyMood":"sunny|morning|sunset|night|magic|underwater","hotspots":[{"word":"...","th":"...","emoji":"...","say":"..."}]}]}`
      ].join('\n');
      const res = await callGatewayBrain({
        messages: [{ role: 'user', content: prompt }],
        sessionId: `custom-story-${student.id}-${id}`,
        model: 'gemini-hydrogen:low',
        jsonMode: true
      });
      const normalized = normalizeAiStory(res && res.parsed, fallback);
      if (normalized) finalStory = normalized;
    } catch (_) {
      // Seamless fallback to curated dynamic template so kids never hit an error screen
    }
  }

  const nowIso = new Date().toISOString();
  conn.prepare(`
    INSERT INTO student_custom_stories (
      id, student_id, title, title_th, hero_id, place_id, magic_item_id,
      weak_words_json, story_json, date_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    student.id,
    finalStory.title,
    finalStory.titleTh,
    hero.id,
    place.id,
    item.id,
    JSON.stringify(pickedWeak.map((w) => w.word)),
    JSON.stringify(finalStory),
    dateKey,
    nowIso
  );

  return {
    story: { ...finalStory, pageCount: finalStory.pages.length, hotspotCount: finalStory.pages.reduce((a, p) => a + p.hotspots.length, 0), createdAt: nowIso },
    remainingToday: Math.max(0, DAILY_CUSTOM_STORY_LIMIT - ((Number(countRow && countRow.n) || 0) + 1))
  };
}

function listCustomStories(studentId, conn = getDb()) {
  try {
    const rows = conn.prepare('SELECT * FROM student_custom_stories WHERE student_id = ? ORDER BY created_at DESC LIMIT 20').all(studentId);
    return rows.map((r) => {
      try {
        const s = JSON.parse(r.story_json);
        return {
          ...s,
          id: r.id,
          isCustom: true,
          pageCount: Array.isArray(s.pages) ? s.pages.length : 0,
          hotspotCount: Array.isArray(s.pages) ? s.pages.reduce((a, p) => a + ((p.hotspots || []).length), 0) : 0,
          createdAt: r.created_at
        };
      } catch (_) {
        return null;
      }
    }).filter(Boolean);
  } catch (_) {
    return [];
  }
}

function getCustomStoryById(studentId, storyId, conn = getDb()) {
  try {
    const row = conn.prepare('SELECT * FROM student_custom_stories WHERE id = ? AND student_id = ?').get(storyId, studentId);
    if (!row) return null;
    const s = JSON.parse(row.story_json);
    return { ...s, id: row.id, isCustom: true, createdAt: row.created_at };
  } catch (_) {
    return null;
  }
}

function deleteCustomStory(studentId, storyId, conn = getDb()) {
  const r = conn.prepare('DELETE FROM student_custom_stories WHERE id = ? AND student_id = ?').run(storyId, studentId);
  return { deleted: r.changes > 0 };
}

function getRemainingCustomStoryQuota(studentId, conn = getDb()) {
  try {
    const dateKey = bkkDateKey();
    const row = conn.prepare('SELECT COUNT(*) AS n FROM student_custom_stories WHERE student_id = ? AND date_key = ?').get(studentId, dateKey);
    return Math.max(0, DAILY_CUSTOM_STORY_LIMIT - (Number(row && row.n) || 0));
  } catch (_) {
    return DAILY_CUSTOM_STORY_LIMIT;
  }
}

module.exports = {
  DAILY_CUSTOM_STORY_LIMIT,
  HERO_CHOICES,
  PLACE_CHOICES,
  MAGIC_ITEM_CHOICES,
  createCustomStory,
  listCustomStories,
  getCustomStoryById,
  deleteCustomStory,
  getRemainingCustomStoryQuota
};
