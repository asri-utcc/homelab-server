'use strict';
const { getDb } = require('./db');

const EMOJI_TO_SPRITE = {
  '🦁': 'avatar-lion',
  '🦄': 'avatar-unicorn',
  '🦊': 'avatar-fox',
  '🐼': 'avatar-panda',
  '🐘': 'avatar-elephant',
  '🦕': 'avatar-dino',
  '🐱': 'avatar-cat',
  '🚀': 'avatar-astronaut',
  '🐰': 'avatar-astronaut'
};

const SHOP_ITEMS = [
  // Starter & Unlockable Illustrated 3D Avatar / Companion Sprites
  {
    id: 'avatar-lion',
    category: 'companion',
    name: 'ลีโอ สิงโตนักปราชญ์',
    enName: 'Leo Scholar',
    emoji: '🦁',
    sprite: '/assets/sprites/avatar-lion.png',
    cost: 0,
    rarity: 'starter',
    tagline: 'คู่หูสิงโตน้อยผ้าพันคอทองสุดกล้าหาญ'
  },
  {
    id: 'avatar-unicorn',
    category: 'companion',
    name: 'สตาร์ ยูนิคอร์นสายรุ้ง',
    enName: 'Starry Unicorn',
    emoji: '🦄',
    sprite: '/assets/sprites/avatar-unicorn.png',
    cost: 0,
    rarity: 'starter',
    tagline: 'ยูนิคอร์นพาสเทลผู้รักการผจญภัย'
  },
  {
    id: 'avatar-fox',
    category: 'companion',
    name: 'ฟ็อกซี่ นักสำรวจน้อย',
    enName: 'Fox Explorer',
    emoji: '🦊',
    sprite: '/assets/sprites/avatar-fox.png',
    cost: 15,
    rarity: 'common',
    tagline: 'จิ้งจอกน้อยสะพายเป้พร้อมตะลุยทุกด่าน'
  },
  {
    id: 'avatar-panda',
    category: 'companion',
    name: 'แพนด้า แว่นทองอัจฉริยะ',
    enName: 'Professor Panda',
    emoji: '🐼',
    sprite: '/assets/sprites/avatar-panda.png',
    cost: 20,
    rarity: 'common',
    tagline: 'แพนด้าจอมคิดเลขและสะกดคำสุดแม่น'
  },
  {
    id: 'avatar-elephant',
    category: 'companion',
    name: 'น้องช้างมะลิ มงกุฎทอง',
    enName: 'Mali Elephant',
    emoji: '🐘',
    sprite: '/assets/sprites/avatar-elephant.png',
    cost: 25,
    rarity: 'rare',
    tagline: 'ช้างน้อยขวัญใจเด็กไทย ร่าเริงสุดๆ'
  },
  {
    id: 'avatar-cat',
    category: 'companion',
    name: 'น้องแมวโมจิ โบว์หวาน',
    enName: 'Mochi Kitten',
    emoji: '🐱',
    sprite: '/assets/sprites/avatar-cat.png',
    cost: 25,
    rarity: 'rare',
    tagline: 'เหมียวน้อยตาโตผู้รักการออกเสียงชัดๆ'
  },
  {
    id: 'avatar-dino',
    category: 'companion',
    name: 'ไดโน มินต์เพื่อนซี้',
    enName: 'Minty Dino',
    emoji: '🦕',
    sprite: '/assets/sprites/avatar-dino.png',
    cost: 35,
    rarity: 'epic',
    tagline: 'ไดโนเสาร์ใจดีที่ชอบช่วยเชียร์ตอนตอบถูก'
  },
  {
    id: 'avatar-astronaut',
    category: 'companion',
    name: 'กัปตันบันนี่ อวกาศ',
    enName: 'Astro Bunny',
    emoji: '🚀',
    sprite: '/assets/sprites/avatar-astronaut.png',
    cost: 50,
    rarity: 'legendary',
    tagline: 'นักบินอวกาศระดับตำนาน พิชิตดาวทั้งจักรวาล!'
  },

  // VIP Pass Card Frames
  {
    id: 'frame-classic',
    category: 'frame',
    name: 'กรอบทองออกซ์ฟอร์ด',
    enName: 'Oxford Gold',
    emoji: '👑',
    previewBg: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 60%, #7c2d12 100%)',
    cost: 0,
    rarity: 'starter',
    tagline: 'บัตรนักเรียน VIP สุดคลาสสิก'
  },
  {
    id: 'frame-emerald',
    category: 'frame',
    name: 'กรอบป่ามหัศจรรย์',
    enName: 'Enchanted Forest',
    emoji: '🌿',
    previewBg: 'linear-gradient(135deg, #064e3b 0%, #047857 55%, #0d9488 100%)',
    cost: 20,
    rarity: 'common',
    tagline: 'ธีมธรรมชาติสดชื่น สบายตา'
  },
  {
    id: 'frame-sunset',
    category: 'frame',
    name: 'กรอบสายรุ้งตะวันตก',
    enName: 'Rainbow Sunset',
    emoji: '🌈',
    previewBg: 'linear-gradient(135deg, #9d174d 0%, #ec4899 50%, #f59e0b 100%)',
    cost: 30,
    rarity: 'rare',
    tagline: 'สีสันสดใส เติมพลังทุกครั้งที่เปิดล็อบบี้'
  },
  {
    id: 'frame-galaxy',
    category: 'frame',
    name: 'กรอบกาแล็กซีดวงดาว',
    enName: 'Starlight Galaxy',
    emoji: '🌌',
    previewBg: 'linear-gradient(135deg, #0f172a 0%, #3730a3 50%, #7c3aed 100%)',
    cost: 45,
    rarity: 'epic',
    tagline: 'ประกายแสงดาวแห่งจักรวาลนักสำรวจ'
  },
  {
    id: 'frame-royal',
    category: 'frame',
    name: 'กรอบมงกุฎเพชรราชา',
    enName: 'Royal Diamond',
    emoji: '💎',
    previewBg: 'linear-gradient(135deg, #78350f 0%, #d97706 48%, #f59e0b 100%)',
    cost: 80,
    rarity: 'legendary',
    tagline: 'เกียรติยศสูงสุดของนักเรียน VIP แชมเปี้ยน!'
  },

  // Collectible StoryWorld Stickers (can be placed in Sticker World Album!)
  {
    id: 'stk_shop_rainbow',
    category: 'sticker',
    name: 'สติกเกอร์สายรุ้งวิเศษ',
    enName: 'Magic Rainbow',
    emoji: '🌈',
    cost: 0,
    rarity: 'starter',
    tagline: 'สติกเกอร์เริ่มต้นสำหรับแต่งสมุดนิทาน'
  },
  {
    id: 'stk_shop_star',
    category: 'sticker',
    name: 'สติกเกอร์ดาวตกทองคำ',
    enName: 'Shooting Star',
    emoji: '🌠',
    cost: 0,
    rarity: 'starter',
    tagline: 'ติดบนท้องฟ้าในสมุดสติกเกอร์ได้เลย'
  },
  {
    id: 'stk_shop_unicorn',
    category: 'sticker',
    name: 'ยูนิคอร์นเมฆนุ่ม',
    enName: 'Cloud Unicorn',
    emoji: '🦄',
    cost: 8,
    rarity: 'common',
    tagline: 'สติกเกอร์ยูนิคอร์นสุดฮิตสำหรับแต่งฉาก'
  },
  {
    id: 'stk_shop_boba',
    category: 'sticker',
    name: 'ชานมไข่มุกซูเปอร์',
    enName: 'Super Boba Cup',
    emoji: '🧋',
    cost: 8,
    rarity: 'common',
    tagline: 'ของโปรดเด็กไทย แปะที่ไหนก็น่ารัก'
  },
  {
    id: 'stk_shop_dino',
    category: 'sticker',
    name: 'ไดโนเสาร์ปาร์ตี้',
    enName: 'Party Dino',
    emoji: '🦖',
    cost: 12,
    rarity: 'rare',
    tagline: 'พี่ไดโนใจดีพร้อมเดินเล่นในฉากของหนู'
  },
  {
    id: 'stk_shop_mermaid',
    category: 'sticker',
    name: 'นางเงือกไข่มุก',
    enName: 'Pearl Mermaid',
    emoji: '🧜‍♀️',
    cost: 15,
    rarity: 'rare',
    tagline: 'เหมาะสุดๆ สำหรับฉากใต้ท้องทะเล!'
  },
  {
    id: 'stk_shop_ufo',
    category: 'sticker',
    name: 'จานบินเพื่อนรัก',
    enName: 'Friendly UFO',
    emoji: '🛸',
    cost: 18,
    rarity: 'epic',
    tagline: 'ยานอวกาศสีสวยสำหรับฉากกาแล็กซี'
  },
  {
    id: 'stk_shop_trophy',
    category: 'sticker',
    name: 'ถ้วยแชมป์นักอ่าน',
    enName: 'Reading Champion',
    emoji: '🏆',
    cost: 25,
    rarity: 'legendary',
    tagline: 'เกียรติยศของนักอ่านนิทานตัวจริง!'
  }
];

const SHOP_ITEM_MAP = new Map(SHOP_ITEMS.map((it) => [it.id, it]));

function resolveAvatarSprite(student) {
  if (student && student.avatar_sprite && SHOP_ITEM_MAP.has(student.avatar_sprite)) {
    return student.avatar_sprite;
  }
  const byEmoji = student && EMOJI_TO_SPRITE[student.avatar_emoji];
  return byEmoji || 'avatar-lion';
}

function getSpriteUrl(spriteId) {
  const it = SHOP_ITEM_MAP.get(spriteId);
  return it && it.sprite ? it.sprite : '/assets/sprites/avatar-lion.png';
}

function getOwnedItemIds(studentId, conn = getDb()) {
  const owned = new Set(SHOP_ITEMS.filter((it) => it.cost === 0).map((it) => it.id));
  try {
    const rows = conn.prepare('SELECT item_id FROM student_shop_items WHERE student_id = ?').all(studentId);
    for (const r of rows) owned.add(r.item_id);
  } catch (_) {}
  return owned;
}

function computeBadges(student, conn = getDb()) {
  const totalStars = Number(student.total_stars) || 0;
  const streak = Number(student.streak_days) || 0;
  let masteredCount = 0;
  try { masteredCount = JSON.parse(student.mastered_words_json || '[]').length; } catch (_) {}

  const clsRow = conn.prepare(`
    SELECT
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS total_done,
      SUM(CASE WHEN status = 'completed' AND subject = 'english' THEN 1 ELSE 0 END) AS en_done,
      SUM(CASE WHEN status = 'completed' AND subject = 'math' THEN 1 ELSE 0 END) AS math_done
    FROM bookings WHERE student_id = ?
  `).get(student.id) || {};
  const totalDone = Number(clsRow.total_done) || 0;
  const mathDone = Number(clsRow.math_done) || 0;

  let enrolledCount = 0;
  try {
    const enr = conn.prepare("SELECT COUNT(*) AS n FROM student_enrollments WHERE student_id = ? AND status = 'enrolled'").get(student.id);
    enrolledCount = Number(enr && enr.n) || 0;
  } catch (_) {}

  let mathMastered = 0;
  try {
    const mm = conn.prepare("SELECT COUNT(*) AS n FROM student_skill_mastery WHERE student_id = ? AND subject_id = 'math' AND mastery >= 0.7").get(student.id);
    mathMastered = Number(mm && mm.n) || 0;
  } catch (_) {}

  let storiesCompleted = 0;
  try {
    const sr = conn.prepare('SELECT COUNT(*) AS n FROM student_story_progress WHERE student_id = ? AND completed_count >= 1').get(student.id);
    storiesCompleted = Number(sr && sr.n) || 0;
  } catch (_) {}

  let phonicsCompleted = 0;
  try {
    const pr = conn.prepare('SELECT COUNT(*) AS n FROM student_phonics_progress WHERE student_id = ? AND blends_completed >= 1').get(student.id);
    phonicsCompleted = Number(pr && pr.n) || 0;
  } catch (_) {}

  const badges = [
    { id: 'first_class', emoji: '🎓', title: 'ก้าวแรกนักเรียนรู้', desc: 'เรียนจบคาบแรกสำเร็จ', earned: totalDone >= 1, progress: `${Math.min(totalDone, 1)}/1 คาบ` },
    { id: 'story_lover', emoji: '📖', title: 'นักอ่านนิทานตัวยง', desc: 'อ่านนิทานโต้ตอบจบ 3 เรื่อง', earned: storiesCompleted >= 3, progress: `${Math.min(storiesCompleted, 3)}/3 เรื่อง` },
    { id: 'phonics_star', emoji: '🚂', title: 'เซียนผสมเสียงโฟนิกส์', desc: 'ผ่านด่าน Phonics 2 ยูนิต', earned: phonicsCompleted >= 2, progress: `${Math.min(phonicsCompleted, 2)}/2 ด่าน` },
    { id: 'streak_3', emoji: '🔥', title: 'ไฟลุก 3 วันติด', desc: 'เรียนต่อเนื่อง 3 วัน', earned: streak >= 3, progress: `${Math.min(streak, 3)}/3 วัน` },
    { id: 'streak_7', emoji: '⚡', title: 'ซูเปอร์วินัย 7 วัน', desc: 'เรียนต่อเนื่อง 7 วัน', earned: streak >= 7, progress: `${Math.min(streak, 7)}/7 วัน` },
    { id: 'stars_25', emoji: '⭐', title: 'นักล่าดาว 25 ดวง', desc: 'สะสมครบ 25 ดาว', earned: totalStars >= 25, progress: `${Math.min(totalStars, 25)}/25 ⭐` },
    { id: 'stars_100', emoji: '👑', title: 'แชมป์ดาวร้อยดวง', desc: 'สะสมครบ 100 ดาว', earned: totalStars >= 100, progress: `${Math.min(totalStars, 100)}/100 ⭐` },
    { id: 'words_10', emoji: '📚', title: 'คลังศัพท์ 10 คำ', desc: 'จำศัพท์อังกฤษได้ 10 คำ', earned: masteredCount >= 10, progress: `${Math.min(masteredCount, 10)}/10 คำ` },
    { id: 'dual_scholar', emoji: '🌟', title: 'นักเรียน 2 วิชา', desc: 'ลงทะเบียนทั้งอังกฤษ & คณิต', earned: enrolledCount >= 2, progress: `${Math.min(enrolledCount, 2)}/2 วิชา` },
    { id: 'math_hero', emoji: '🧮', title: 'นักคิดคณิตศาสตร์', desc: 'จบคาบคณิตหรือเชี่ยวชาญ 3 ทักษะ', earned: mathDone >= 1 || mathMastered >= 3, progress: mathDone >= 1 ? 'ปลดล็อกแล้ว!' : `${mathMastered}/3 ทักษะ` }
  ];
  return badges;
}

function getStudentRewardsState(studentId, conn = getDb()) {
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const ownedSet = getOwnedItemIds(stu.id, conn);
  const avatarSprite = resolveAvatarSprite(stu);
  // Make sure the student's current default sprite is always unlocked for free
  ownedSet.add(avatarSprite);

  const totalStars = Math.max(0, Number(stu.total_stars) || 0);
  const starsSpent = Math.max(0, Number(stu.stars_spent) || 0);
  const availableStars = Math.max(0, totalStars - starsSpent);
  const equippedFrame = SHOP_ITEM_MAP.has(stu.equipped_frame) ? stu.equipped_frame : 'frame-classic';
  const equippedCompanion = stu.equipped_companion && SHOP_ITEM_MAP.has(stu.equipped_companion)
    ? stu.equipped_companion
    : avatarSprite;

  return {
    studentId: stu.id,
    totalStars,
    starsSpent,
    availableStars,
    avatarSprite,
    avatarSpriteUrl: getSpriteUrl(avatarSprite),
    equippedCompanion,
    equippedCompanionUrl: getSpriteUrl(equippedCompanion),
    equippedFrame,
    ownedIds: [...ownedSet],
    items: SHOP_ITEMS.map((it) => ({
      ...it,
      owned: ownedSet.has(it.id),
      canAfford: availableStars >= it.cost
    })),
    badges: computeBadges(stu, conn)
  };
}

function buyShopItem(studentId, itemId, conn = getDb()) {
  const item = SHOP_ITEM_MAP.get(String(itemId || ''));
  if (!item) throw Object.assign(new Error('ไม่พบไอเทมนี้ในร้านรางวัลครับ'), { status: 404 });

  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const owned = getOwnedItemIds(stu.id, conn);
  if (owned.has(item.id)) {
    return { alreadyOwned: true, item, state: getStudentRewardsState(stu.id, conn) };
  }

  // Atomic check-and-deduct so concurrent requests can never overspend stars!
  const upd = conn.prepare(`
    UPDATE students
    SET stars_spent = stars_spent + ?
    WHERE id = ? AND (total_stars - stars_spent) >= ?
  `).run(item.cost, stu.id, item.cost);

  if (!upd.changes) {
    const avail = Math.max(0, (Number(stu.total_stars) || 0) - (Number(stu.stars_spent) || 0));
    throw Object.assign(
      new Error(`ดาวไม่พอครับ! ต้องใช้ ${item.cost} ⭐ (ตอนนี้มี ${avail} ⭐ — เข้าเรียนเพิ่มเพื่อสะสมดาวนะ!)`),
      { status: 400, code: 'insufficient_stars' }
    );
  }

  conn.prepare(`
    INSERT OR IGNORE INTO student_shop_items (student_id, item_id, cost_stars, purchased_at)
    VALUES (?, ?, ?, ?)
  `).run(stu.id, item.id, item.cost, new Date().toISOString());

  // Auto-equip newly unlocked item for instant joy!
  if (item.category === 'companion') {
    conn.prepare('UPDATE students SET avatar_sprite = ?, equipped_companion = ?, avatar_emoji = ? WHERE id = ?')
      .run(item.id, item.id, item.emoji || stu.avatar_emoji, stu.id);
  } else if (item.category === 'frame') {
    conn.prepare('UPDATE students SET equipped_frame = ? WHERE id = ?')
      .run(item.id, stu.id);
  }

  return { alreadyOwned: false, item, state: getStudentRewardsState(stu.id, conn) };
}

function equipShopItem(studentId, { itemId = null, avatarSprite = null, companionSprite = null, frameId = null } = {}, conn = getDb()) {
  const stu = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!stu) throw Object.assign(new Error('Student not found'), { status: 404 });

  const owned = getOwnedItemIds(stu.id, conn);
  owned.add(resolveAvatarSprite(stu));

  const targetId = itemId || avatarSprite || companionSprite || frameId;
  if (!targetId || !SHOP_ITEM_MAP.has(targetId)) {
    throw Object.assign(new Error('ไม่พบไอเทมที่ต้องการสวมใส่'), { status: 400 });
  }
  if (!owned.has(targetId)) {
    throw Object.assign(new Error('ยังไม่ได้ปลดล็อกไอเทมนี้ครับ กรุณาแลกด้วยดาวก่อนนะ!'), { status: 403 });
  }

  const item = SHOP_ITEM_MAP.get(targetId);
  if (item.category === 'companion') {
    conn.prepare('UPDATE students SET avatar_sprite = ?, equipped_companion = ?, avatar_emoji = ? WHERE id = ?')
      .run(item.id, item.id, item.emoji || stu.avatar_emoji, stu.id);
  } else if (item.category === 'frame') {
    conn.prepare('UPDATE students SET equipped_frame = ? WHERE id = ?')
      .run(item.id, stu.id);
  }

  return getStudentRewardsState(stu.id, conn);
}

module.exports = {
  SHOP_ITEMS,
  SHOP_ITEM_MAP,
  EMOJI_TO_SPRITE,
  resolveAvatarSprite,
  getSpriteUrl,
  getOwnedItemIds,
  computeBadges,
  getStudentRewardsState,
  buyShopItem,
  equipShopItem
};
