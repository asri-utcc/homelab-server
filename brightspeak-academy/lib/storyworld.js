'use strict';
const { getDb, bkkDateKey } = require('./db');
const { STORIES, STORY_MAP, STORY_STICKERS, getStory } = require('./stories');
const { PHONICS_UNITS, PHONICS_UNIT_MAP, PHONICS_STICKERS, getPhonicsUnit } = require('./phonics');
const { SHOP_ITEMS, getOwnedItemIds } = require('./rewards');
const customStoryMod = require('./custom-story');

const STICKER_SCENES = [
  {
    id: 'scene-meadow',
    title: 'ทุ่งหญ้าผจญภัย',
    enTitle: 'Sunny Meadow',
    emoji: '🌻',
    bgClass: 'scene-meadow',
    description: 'ทุ่งหญ้าสีเขียว ก้อนเมฆขาว และสายรุ้งแสนสดใส'
  },
  {
    id: 'scene-ocean',
    title: 'ใต้ทะเลมหัศจรรย์',
    enTitle: 'Coral Reef',
    emoji: '🐠',
    bgClass: 'scene-ocean',
    description: 'ปะการังหลากสี ฟองอากาศระยิบระยับใต้ท้องทะเล'
  },
  {
    id: 'scene-space',
    title: 'อวกาศดวงดาว',
    enTitle: 'Starry Galaxy',
    emoji: '🌌',
    bgClass: 'scene-space',
    description: 'ดาวเคราะห์น้อย ดวงจันทร์สีทอง และกาแล็กซีแสนกว้างใหญ่'
  }
];

const STICKER_SCENE_MAP = new Map(STICKER_SCENES.map((s) => [s.id, s]));

const PET_SPEECHES = [
  { en: 'You are amazing! Keep reading!', th: 'หนูเก่งมากเลย! อ่านต่อกันนะ!' },
  { en: 'Yay! I love learning with you!', th: 'เย้! ชอบเรียนกับหนูที่สุดเลย!' },
  { en: 'Let us explore a new story!', th: 'ไปผจญภัยในนิทานเรื่องใหม่กันเถอะ!' },
  { en: 'High five, Superstar!', th: 'ไฮไฟว์เลย ซูเปอร์สตาร์!' },
  { en: 'Yummy! That gives me super energy!', th: 'อร่อยจัง! ได้พลังเต็มเปี่ยมเลย!' },
  { en: 'Can we blend some phonics words?', th: 'ไปต่อรถไฟผสมเสียงโฟนิกส์กันไหม?' }
];

function getAllStickersCatalog() {
  const shopStickers = SHOP_ITEMS.filter((it) => it.category === 'sticker').map((it) => ({
    id: it.id,
    emoji: it.emoji,
    name: it.name,
    enName: it.enName,
    rarity: it.rarity,
    source: it.cost === 0 ? 'starter' : 'shop',
    unlockHint: it.cost === 0 ? 'สติกเกอร์เริ่มต้นฟรี' : `แลกในร้านรางวัล (${it.cost} ⭐)`
  }));
  const storyStickers = STORY_STICKERS.map((s) => {
    const st = STORY_MAP.get(s.storyId);
    return {
      id: s.id,
      emoji: s.emoji,
      name: s.name,
      enName: s.enName,
      rarity: s.rarity || 'rare',
      source: 'story',
      storyId: s.storyId,
      unlockHint: st ? `อ่านนิทาน "${st.titleTh}" จบเพื่อปลดล็อก` : 'อ่านนิทานจบเพื่อปลดล็อก'
    };
  });
  const phonicsStickers = PHONICS_STICKERS.map((s) => {
    const u = PHONICS_UNIT_MAP.get(s.unitId);
    return {
      id: s.id,
      emoji: s.emoji,
      name: s.name,
      enName: s.enName,
      rarity: s.rarity || 'rare',
      source: 'phonics',
      unitId: s.unitId,
      unlockHint: u ? `ผ่านด่านโฟนิกส์ "${u.titleTh}"` : 'ผ่านด่านโฟนิกส์เพื่อปลดล็อก'
    };
  });
  return [...shopStickers, ...storyStickers, ...phonicsStickers];
}

function buildAdventureMapNodes() {
  // Interleave stories & phonics into a winding Monkey-Stories-style progression path!
  const nodes = [];
  let step = 1;
  const pushStory = (id) => {
    const s = STORY_MAP.get(id);
    if (s) nodes.push({ order: step++, kind: 'story', refId: s.id, emoji: s.coverEmoji, title: s.titleTh, sub: s.title, color: s.themeColor, band: s.levelBand });
  };
  const pushPhonics = (id) => {
    const u = PHONICS_UNIT_MAP.get(id);
    if (u) nodes.push({ order: step++, kind: 'phonics', refId: u.id, emoji: u.badgeEmoji, title: u.titleTh, sub: u.title, color: u.color, band: `Lv.${u.minLevel}-${u.maxLevel}` });
  };
  pushStory('bobo-banana-picnic');
  pushPhonics('cvc-short');
  pushStory('sunny-farm-morning');
  pushStory('splash-ocean-friends');
  pushPhonics('magic-digraphs');
  pushStory('luna-rainbow-kitchen');
  pushPhonics('super-blends');
  pushStory('shy-little-dragon');
  pushPhonics('r-controlled');
  pushStory('captain-milo-space');
  pushPhonics('long-magic-e');
  pushStory('detective-fox-bell');
  pushPhonics('vowel-teams');
  pushStory('magic-clock-shop');
  return nodes;
}

function getStoryWorldCatalog() {
  return {
    stories: STORIES.map((s) => ({
      id: s.id,
      title: s.title,
      titleTh: s.titleTh,
      levelBand: s.levelBand,
      minLevel: s.minLevel,
      maxLevel: s.maxLevel,
      coverEmoji: s.coverEmoji,
      themeColor: s.themeColor,
      sceneStyle: s.sceneStyle,
      voiceTeacherId: s.voiceTeacherId,
      summaryTh: s.summaryTh,
      pageCount: s.pages.length,
      hotspotCount: s.pages.reduce((acc, p) => acc + (p.hotspots ? p.hotspots.length : 0), 0),
      vocab: s.vocab,
      rewardSticker: s.rewardSticker,
      pages: s.pages,
      comprehension: s.comprehension
    })),
    phonicsUnits: PHONICS_UNITS,
    adventureMap: buildAdventureMapNodes(),
    customStoryChoices: {
      heroes: customStoryMod.HERO_CHOICES,
      places: customStoryMod.PLACE_CHOICES,
      magicItems: customStoryMod.MAGIC_ITEM_CHOICES,
      dailyLimit: customStoryMod.DAILY_CUSTOM_STORY_LIMIT
    },
    stickerScenes: STICKER_SCENES,
    stickers: getAllStickersCatalog()
  };
}

function getOrCreateDailyQuest(studentId, conn = getDb(), nowMs = Date.now()) {
  const dateKey = bkkDateKey(nowMs);
  let row = conn.prepare('SELECT * FROM student_daily_quests WHERE student_id = ? AND date_key = ?').get(studentId, dateKey);
  if (!row) {
    const nowIso = new Date(nowMs).toISOString();
    conn.prepare(`
      INSERT OR IGNORE INTO student_daily_quests (student_id, date_key, stories_read, phonics_played, hotspots_tapped, pet_fed, bonus_claimed, updated_at)
      VALUES (?, ?, 0, 0, 0, 0, 0, ?)
    `).run(studentId, dateKey, nowIso);
    row = conn.prepare('SELECT * FROM student_daily_quests WHERE student_id = ? AND date_key = ?').get(studentId, dateKey);
  }
  const tasks = [
    {
      id: 'read_story',
      emoji: '📖',
      title: 'อ่านนิทานโต้ตอบ 1 เรื่อง',
      current: Math.min(1, Number(row.stories_read) || 0),
      target: 1,
      done: (Number(row.stories_read) || 0) >= 1
    },
    {
      id: 'tap_hotspots',
      emoji: '🔍',
      title: 'แตะค้นหาคำลับ 3 จุด',
      current: Math.min(3, Number(row.hotspots_tapped) || 0),
      target: 3,
      done: (Number(row.hotspots_tapped) || 0) >= 3
    },
    {
      id: 'play_phonics',
      emoji: '🚂',
      title: 'ผสมเสียงโฟนิกส์ 1 รอบ',
      current: Math.min(1, Number(row.phonics_played) || 0),
      target: 1,
      done: (Number(row.phonics_played) || 0) >= 1
    }
  ];
  const completedCount = tasks.filter((t) => t.done).length;
  const allDone = completedCount === tasks.length;
  return {
    dateKey,
    tasks,
    completedCount,
    totalCount: tasks.length,
    allDone,
    bonusStars: 5,
    bonusClaimed: Boolean(row.bonus_claimed),
    canClaimBonus: allDone && !row.bonus_claimed
  };
}

function computePetState(student) {
  const xp = Math.max(0, Number(student.pet_xp) || 0);
  const level = Math.floor(xp / 40) + 1;
  const xpIntoLevel = xp % 40;
  const xpForNext = 40;
  const happiness = Math.max(20, Math.min(100, Number(student.pet_happiness ?? 80)));
  const mood = happiness >= 85 ? 'ecstatic' : (happiness >= 60 ? 'happy' : 'hungry');
  const moodLabel = mood === 'ecstatic' ? 'มีความสุขสุดๆ ✨' : (mood === 'happy' ? 'อารมณ์ดี พร้อมลุย!' : 'หิวขนมแล้ว ลูบหัวหรือให้อาหารหน่อยนะ');
  return {
    happiness,
    xp,
    level,
    xpIntoLevel,
    xpForNext,
    mood,
    moodLabel,
    lastFedAt: student.pet_last_fed_at || ''
  };
}

function getStudentStoryWorldState(studentId, conn = getDb()) {
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const storyRows = conn.prepare('SELECT * FROM student_story_progress WHERE student_id = ?').all(studentId);
  const storyProgress = {};
  const unlockedStickerIds = new Set();

  // Shop/starter stickers
  const ownedShop = getOwnedItemIds(studentId, conn);
  for (const it of SHOP_ITEMS) {
    if (it.category === 'sticker' && ownedShop.has(it.id)) unlockedStickerIds.add(it.id);
  }

  for (const r of storyRows) {
    storyProgress[r.story_id] = {
      storyId: r.story_id,
      pagesRead: Number(r.pages_read) || 0,
      hotspotsFound: Number(r.hotspots_found) || 0,
      completedCount: Number(r.completed_count) || 0,
      bestQuizScore: Number(r.best_quiz_score) || 0,
      starsEarned: Number(r.stars_earned) || 0,
      stickerUnlocked: Boolean(r.sticker_unlocked),
      lastReadAt: r.last_read_at
    };
    if (r.sticker_unlocked) {
      const st = STORY_MAP.get(r.story_id);
      if (st && st.rewardSticker) unlockedStickerIds.add(st.rewardSticker.id);
    }
  }

  const phonicsRows = conn.prepare('SELECT * FROM student_phonics_progress WHERE student_id = ?').all(studentId);
  const phonicsProgress = {};
  for (const r of phonicsRows) {
    phonicsProgress[r.unit_id] = {
      unitId: r.unit_id,
      blendsCompleted: Number(r.blends_completed) || 0,
      bestScore: Number(r.best_score) || 0,
      starsEarned: Number(r.stars_earned) || 0,
      stickerUnlocked: Boolean(r.sticker_unlocked),
      lastPlayedAt: r.last_played_at
    };
    if (r.sticker_unlocked) {
      const u = PHONICS_UNIT_MAP.get(r.unit_id);
      if (u && u.rewardSticker) unlockedStickerIds.add(u.rewardSticker.id);
    }
  }

  const sceneRows = conn.prepare('SELECT * FROM student_sticker_scenes WHERE student_id = ?').all(studentId);
  const stickerScenesState = {};
  for (const sc of STICKER_SCENES) stickerScenesState[sc.id] = [];
  for (const r of sceneRows) {
    try {
      const arr = JSON.parse(r.placements_json || '[]');
      if (Array.isArray(arr)) stickerScenesState[r.scene_id] = arr;
    } catch (_) {}
  }

  const allStickers = getAllStickersCatalog().map((s) => ({
    ...s,
    unlocked: unlockedStickerIds.has(s.id)
  }));

  const storiesCompletedCount = Object.values(storyProgress).filter((p) => p.completedCount > 0).length;
  const phonicsCompletedCount = Object.values(phonicsProgress).filter((p) => p.blendsCompleted > 0).length;

  return {
    studentId,
    storiesCompletedCount,
    totalStories: STORIES.length,
    phonicsCompletedCount,
    totalPhonicsUnits: PHONICS_UNITS.length,
    storyProgress,
    phonicsProgress,
    customStories: customStoryMod.listCustomStories(studentId, conn),
    customStoryRemainingToday: customStoryMod.getRemainingCustomStoryQuota(studentId, conn),
    unlockedStickerIds: [...unlockedStickerIds],
    stickers: allStickers,
    stickerScenes: stickerScenesState,
    dailyQuest: getOrCreateDailyQuest(studentId, conn),
    pet: computePetState(stu)
  };
}

function recordStoryProgress(studentId, storyId, payload = {}, conn = getDb()) {
  const story = getStory(storyId) || customStoryMod.getCustomStoryById(studentId, storyId, conn);
  if (!story) throw Object.assign(new Error('Story not found'), { status: 404 });
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const nowIso = new Date().toISOString();
  const dateKey = bkkDateKey();
  const pagesRead = Math.max(0, Math.min(story.pages.length, Math.round(Number(payload.pagesRead) || 0)));
  const hotspotsFound = Math.max(0, Math.min(50, Math.round(Number(payload.hotspotsFound) || 0)));
  const newHotspots = Math.max(0, Math.min(20, Math.round(Number(payload.newHotspots) || 0)));
  const completed = Boolean(payload.completed);
  const quizScore = Math.max(0, Math.min(story.comprehension.length, Math.round(Number(payload.quizScore) || 0)));

  const existing = conn.prepare('SELECT * FROM student_story_progress WHERE student_id = ? AND story_id = ?').get(studentId, storyId);
  const prevCompleted = existing ? Number(existing.completed_count) || 0 : 0;
  const prevSticker = existing ? Boolean(existing.sticker_unlocked) : false;
  const prevLastRewardDate = existing && existing.last_reward_date ? String(existing.last_reward_date) : '';

  // Ensure daily quest row exists before checking daily reward caps
  getOrCreateDailyQuest(studentId, conn);
  const questRow = conn.prepare('SELECT * FROM student_daily_quests WHERE student_id = ? AND date_key = ?').get(studentId, dateKey) || {};
  const prevStoriesReadToday = Number(questRow.stories_read) || 0;
  const prevHotspotsToday = Number(questRow.hotspots_tapped) || 0;

  // Anti-farming star reward logic:
  // - First completion ever: 3-5 stars (based on post-story quiz score) + exclusive sticker
  // - Replay: +1 star max ONCE per story per Bangkok day, capped at 3 rewarded stories/day
  let starsAwarded = 0;
  let alreadyRewardedToday = false;
  let rewardCapReached = false;
  let newlyUnlockedSticker = null;
  if (completed) {
    if (prevLastRewardDate === dateKey) {
      alreadyRewardedToday = true;
      starsAwarded = 0;
    } else if (prevCompleted === 0) {
      starsAwarded = 3 + Math.min(2, quizScore);
    } else if (prevStoriesReadToday < 3) {
      starsAwarded = 1;
    } else {
      rewardCapReached = true;
      starsAwarded = 0;
    }
    if (!prevSticker && story.rewardSticker) newlyUnlockedSticker = story.rewardSticker;
  }

  const nextCompleted = prevCompleted + (completed ? 1 : 0);
  const nextStickerUnlocked = prevSticker || completed ? 1 : 0;
  const nextLastRewardDate = starsAwarded > 0 ? dateKey : prevLastRewardDate;

  conn.prepare(`
    INSERT INTO student_story_progress (
      student_id, story_id, pages_read, hotspots_found, completed_count,
      best_quiz_score, stars_earned, sticker_unlocked, last_reward_date, last_read_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, story_id) DO UPDATE SET
      pages_read = MAX(pages_read, excluded.pages_read),
      hotspots_found = MAX(hotspots_found, excluded.hotspots_found),
      completed_count = excluded.completed_count,
      best_quiz_score = MAX(best_quiz_score, excluded.best_quiz_score),
      stars_earned = stars_earned + excluded.stars_earned,
      sticker_unlocked = MAX(sticker_unlocked, excluded.sticker_unlocked),
      last_reward_date = excluded.last_reward_date,
      last_read_at = excluded.last_read_at
  `).run(
    studentId, storyId, pagesRead, hotspotsFound, nextCompleted,
    quizScore, starsAwarded, nextStickerUnlocked, nextLastRewardDate, nowIso
  );

  // Award stars & pet XP (only when not capped/already rewarded)
  if (starsAwarded > 0) {
    conn.prepare('UPDATE students SET total_stars = total_stars + ?, pet_xp = pet_xp + ?, pet_happiness = MIN(100, pet_happiness + 8) WHERE id = ?')
      .run(starsAwarded, completed ? 15 : 5, studentId);
  } else if (!completed && newHotspots > 0 && prevHotspotsToday < 10) {
    conn.prepare('UPDATE students SET pet_xp = pet_xp + ? WHERE id = ?')
      .run(Math.min(6, newHotspots * 2), studentId);
  }

  // Also enrich mastered words gently when story is completed
  if (completed && Array.isArray(story.vocab)) {
    let mastered = [];
    try { mastered = JSON.parse(stu.mastered_words_json || '[]'); } catch (_) {}
    const set = new Set(mastered.map((w) => String(w).toLowerCase()));
    for (const v of story.vocab) {
      if (v && v.word) set.add(String(v.word).toLowerCase());
    }
    conn.prepare('UPDATE students SET mastered_words_json = ? WHERE id = ?').run(JSON.stringify([...set].slice(-120)), studentId);
  }

  // Update Daily Quest
  if (completed || newHotspots > 0) {
    conn.prepare(`
      UPDATE student_daily_quests
      SET stories_read = stories_read + ?,
          hotspots_tapped = hotspots_tapped + ?,
          updated_at = ?
      WHERE student_id = ? AND date_key = ?
    `).run(completed ? 1 : 0, newHotspots, nowIso, studentId, dateKey);
  }

  return {
    starsAwarded,
    alreadyRewardedToday,
    rewardCapReached,
    newlyUnlockedSticker,
    state: getStudentStoryWorldState(studentId, conn)
  };
}

function recordPhonicsProgress(studentId, unitId, payload = {}, conn = getDb()) {
  const unit = getPhonicsUnit(unitId);
  if (!unit) throw Object.assign(new Error('Phonics unit not found'), { status: 404 });
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const nowIso = new Date().toISOString();
  const dateKey = bkkDateKey();
  const score = Math.max(0, Math.min(10, Math.round(Number(payload.score) || 0)));
  const total = Math.max(1, Math.min(10, Math.round(Number(payload.total) || unit.words.length)));

  const existing = conn.prepare('SELECT * FROM student_phonics_progress WHERE student_id = ? AND unit_id = ?').get(studentId, unitId);
  const prevCount = existing ? Number(existing.blends_completed) || 0 : 0;
  const prevSticker = existing ? Boolean(existing.sticker_unlocked) : false;
  const prevLastRewardDate = existing && existing.last_reward_date ? String(existing.last_reward_date) : '';

  getOrCreateDailyQuest(studentId, conn);
  const questRow = conn.prepare('SELECT * FROM student_daily_quests WHERE student_id = ? AND date_key = ?').get(studentId, dateKey) || {};
  const prevPhonicsPlayedToday = Number(questRow.phonics_played) || 0;

  // Anti-farming logic:
  // - Must pass quiz (>= 50%) to earn stars or unlock sticker
  // - First pass ever: 4 stars + sticker
  // - Replay pass: +2 stars max ONCE per unit per Bangkok day, capped at 3 rewarded plays/day
  const passed = score >= Math.ceil(total * 0.5);
  let starsAwarded = 0;
  let alreadyRewardedToday = false;
  let rewardCapReached = false;
  if (passed) {
    if (prevLastRewardDate === dateKey) {
      alreadyRewardedToday = true;
      starsAwarded = 0;
    } else if (!prevSticker) {
      starsAwarded = 4;
    } else if (prevPhonicsPlayedToday < 3) {
      starsAwarded = 2;
    } else {
      rewardCapReached = true;
      starsAwarded = 0;
    }
  }
  const newlyUnlockedSticker = (!prevSticker && passed && unit.rewardSticker) ? unit.rewardSticker : null;
  const nextLastRewardDate = starsAwarded > 0 ? dateKey : prevLastRewardDate;

  conn.prepare(`
    INSERT INTO student_phonics_progress (
      student_id, unit_id, blends_completed, best_score, stars_earned, sticker_unlocked, last_reward_date, last_played_at
    ) VALUES (?, ?, 1, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, unit_id) DO UPDATE SET
      blends_completed = blends_completed + 1,
      best_score = MAX(best_score, excluded.best_score),
      stars_earned = stars_earned + excluded.stars_earned,
      sticker_unlocked = MAX(sticker_unlocked, excluded.sticker_unlocked),
      last_reward_date = excluded.last_reward_date,
      last_played_at = excluded.last_played_at
  `).run(studentId, unitId, score, starsAwarded, (prevSticker || passed) ? 1 : 0, nextLastRewardDate, nowIso);

  if (starsAwarded > 0) {
    conn.prepare('UPDATE students SET total_stars = total_stars + ?, pet_xp = pet_xp + 12, pet_happiness = MIN(100, pet_happiness + 6) WHERE id = ?')
      .run(starsAwarded, studentId);
  }

  conn.prepare(`
    UPDATE student_daily_quests
    SET phonics_played = phonics_played + 1, updated_at = ?
    WHERE student_id = ? AND date_key = ?
  `).run(nowIso, studentId, dateKey);

  return {
    passed,
    starsAwarded,
    alreadyRewardedToday,
    rewardCapReached,
    newlyUnlockedSticker,
    state: getStudentStoryWorldState(studentId, conn)
  };
}

function saveStickerScene(studentId, sceneId, placements = [], conn = getDb()) {
  if (!STICKER_SCENE_MAP.has(sceneId)) {
    throw Object.assign(new Error('Invalid sticker scene'), { status: 400 });
  }
  const sw = getStudentStoryWorldState(studentId, conn);
  const allowedIds = new Set(sw.unlockedStickerIds);
  const cleanList = (Array.isArray(placements) ? placements : []).slice(0, 30)
    .filter((p) => p && allowedIds.has(String(p.stickerId || '')))
    .map((p) => ({
      uid: String(p.uid || `${p.stickerId}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 40),
      stickerId: String(p.stickerId),
      emoji: String(p.emoji || '⭐').slice(0, 8),
      x: Math.max(4, Math.min(96, Number(p.x) || 50)),
      y: Math.max(8, Math.min(92, Number(p.y) || 50)),
      scale: Math.max(0.6, Math.min(2.0, Number(p.scale) || 1)),
      rot: Math.max(-45, Math.min(45, Number(p.rot) || 0))
    }));

  const nowIso = new Date().toISOString();
  conn.prepare(`
    INSERT INTO student_sticker_scenes (student_id, scene_id, placements_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(student_id, scene_id) DO UPDATE SET
      placements_json = excluded.placements_json,
      updated_at = excluded.updated_at
  `).run(studentId, sceneId, JSON.stringify(cleanList), nowIso);

  return {
    sceneId,
    placements: cleanList,
    state: getStudentStoryWorldState(studentId, conn)
  };
}

function interactWithPet(studentId, action = 'pet', conn = getDb()) {
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const nowIso = new Date().toISOString();
  const dateKey = bkkDateKey();
  const isFeed = action === 'feed';
  const happyBoost = isFeed ? 15 : 8;

  // Cap daily pet XP gains at 10 interactions/day while keeping speech & happiness fun
  getOrCreateDailyQuest(studentId, conn);
  const questRow = conn.prepare('SELECT pet_interactions FROM student_daily_quests WHERE student_id = ? AND date_key = ?').get(studentId, dateKey) || {};
  const prevInteractions = Number(questRow.pet_interactions) || 0;
  const xpCapReached = prevInteractions >= 10;
  const xpBoost = xpCapReached ? 0 : (isFeed ? 8 : 4);

  conn.prepare(`
    UPDATE students
    SET pet_happiness = MIN(100, pet_happiness + ?),
        pet_xp = pet_xp + ?,
        pet_last_fed_at = CASE WHEN ? THEN ? ELSE pet_last_fed_at END
    WHERE id = ?
  `).run(happyBoost, xpBoost, isFeed ? 1 : 0, nowIso, studentId);

  conn.prepare(`
    UPDATE student_daily_quests
    SET pet_fed = pet_fed + ?,
        pet_interactions = pet_interactions + 1,
        updated_at = ?
    WHERE student_id = ? AND date_key = ?
  `).run(isFeed ? 1 : 0, nowIso, studentId, dateKey);

  const fresh = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  const speech = PET_SPEECHES[Math.floor(Math.random() * PET_SPEECHES.length)];
  return {
    action: isFeed ? 'feed' : 'pet',
    xpAwarded: xpBoost,
    xpCapReached,
    speech,
    pet: computePetState(fresh),
    dailyQuest: getOrCreateDailyQuest(studentId, conn)
  };
}

function claimDailyQuestBonus(studentId, conn = getDb()) {
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const quest = getOrCreateDailyQuest(studentId, conn);
  if (!quest.allDone) {
    throw Object.assign(new Error('ทำภารกิจวันนี้ให้ครบทั้ง 3 อย่างก่อนรับกล่องสมบัตินะครับ!'), { status: 400 });
  }
  if (quest.bonusClaimed) {
    return { alreadyClaimed: true, starsAwarded: 0, state: getStudentStoryWorldState(studentId, conn) };
  }

  const nowIso = new Date().toISOString();
  const upd = conn.prepare(`
    UPDATE student_daily_quests
    SET bonus_claimed = 1, updated_at = ?
    WHERE student_id = ? AND date_key = ? AND bonus_claimed = 0
  `).run(nowIso, studentId, quest.dateKey);

  if (!upd.changes) {
    return { alreadyClaimed: true, starsAwarded: 0, state: getStudentStoryWorldState(studentId, conn) };
  }

  conn.prepare('UPDATE students SET total_stars = total_stars + ?, pet_xp = pet_xp + 20, pet_happiness = 100 WHERE id = ?')
    .run(quest.bonusStars, studentId);

  return {
    alreadyClaimed: false,
    starsAwarded: quest.bonusStars,
    state: getStudentStoryWorldState(studentId, conn)
  };
}

module.exports = {
  STICKER_SCENES,
  getAllStickersCatalog,
  getStoryWorldCatalog,
  getOrCreateDailyQuest,
  computePetState,
  getStudentStoryWorldState,
  recordStoryProgress,
  recordPhonicsProgress,
  saveStickerScene,
  interactWithPet,
  claimDailyQuestBonus
};
