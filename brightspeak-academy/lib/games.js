'use strict';
const { pickFreshObjects, OBJECT_BANK, CATEGORIES, withArticle } = require('./object-bank');
const { SONGS, pickGoodbyeSong, pickTopicSong } = require('./songs');
const { getAllSettings } = require('./db');
const { STORIES } = require('./stories');
const { pickClassroomPhonicsRound } = require('./phonics');

function shuffled(arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}


function resolveCurriculumLevel(student, conn = null) {
  const rawLv = Number.isFinite(Number(student && student.level)) ? Math.max(0, Math.min(6, Number(student.level))) : 1;
  if (!conn) return rawLv;
  try {
    return require('./subjects').resolveEnglishLevel(student, conn);
  } catch (_) {
    return rawLv;
  }
}

/**
 * 23 Curated Thai-Kid-First Interactive Teaching, Game, Sing-Along & Video Theater Modes!
 * - 17 proven, instant-grasp ESL games (refactored with Monster Boss Battle & Gacha Blind Box)
 * - +4 brand-new Thai-kid favorites: Claw Machine Catch, Whack-a-Word Arcade, Boba & Snack Chef, Dress-Up Mali
 * - +Sing-Along Karaoke Studio & VIP Video Theater
 */
const GAME_MODES = [
  // ── CORE VISUAL & ACTION GAMES ────────────────────────────────────────────
  {
    id: 'safari-ispy',
    name: 'Explorer I-Spy Adventure',
    emoji: '🦁',
    minLevel: 0, maxLevel: 6,
    skill: 'Listening & Vocabulary',
    category: 'Listening',
    description: 'Teacher gives level-matched English clues; child taps the hidden fresh object in the adventure scene.'
  },
  {
    id: 'feed-bobo',
    name: 'Feed Mali the Baby Elephant',
    emoji: '🐘',
    minLevel: 0, maxLevel: 5,
    skill: 'Food Vocab & Polite Requests',
    category: 'Vocabulary',
    description: 'Cute baby elephant Mali is hungry! Learn yummy everyday foods & Thai favorites first, then feed Mali!'
  },
  {
    id: 'claw-machine',
    name: 'Claw Machine Toy Catch',
    emoji: '🕹️',
    minLevel: 0, maxLevel: 6,
    skill: 'Active Listening & Word Catch',
    category: 'Listening',
    description: 'Aim the arcade claw to grab the exact plushie capsule matching Teacher’s English word or clue!'
  },
  {
    id: 'whack-a-word',
    name: 'Whack-a-Word Arcade',
    emoji: '🔨',
    minLevel: 0, maxLevel: 5,
    skill: 'Fast Listening & Reaction',
    category: 'Listening',
    description: 'Cute moles pop out of garden burrows holding picture signs — bonk the mole matching Teacher’s word!'
  },
  {
    id: 'boba-chef',
    name: 'Boba & Thai Snack Chef',
    emoji: '🧋',
    minLevel: 0, maxLevel: 6,
    skill: 'Food, Drinks & Following Orders',
    category: 'Vocabulary',
    description: 'Mix yummy Thai milk tea, smoothies, and toppings step-by-step to serve happy animal customers!'
  },
  {
    id: 'dress-up-mali',
    name: 'Dress-Up Mali Studio',
    emoji: '👒',
    minLevel: 0, maxLevel: 5,
    skill: 'Clothes, Colors & Accessories',
    category: 'Vocabulary',
    description: 'Style Mali the Baby Elephant with hats, sunglasses, outfits, and accessories following English requests!'
  },
  {
    id: 'balloon-pop',
    name: 'Balloon Pop Speed Rush',
    emoji: '🎈',
    minLevel: 0, maxLevel: 6,
    skill: 'Fast Listening & Word Recognition',
    category: 'Listening',
    description: 'Pop the exact floating balloon matching Teacher’s English clue!'
  },
  {
    id: 'magic-room',
    name: 'Magic Treehouse Decorator',
    emoji: '🏠',
    minLevel: 0, maxLevel: 5,
    skill: 'Prepositions (in / on / under / by)',
    category: 'Grammar',
    description: 'Place fresh toys ON the bed, UNDER the table, IN the box, or BY the window following English instructions.'
  },
  {
    id: 'memory-flip',
    name: 'Picture-Word Memory Flip',
    emoji: '🃏',
    minLevel: 0, maxLevel: 5,
    skill: 'Reading & Sight-Word Matching',
    category: 'Memory',
    description: 'Flip 3D cards on the velvet table to match each picture to its exact English word and read it aloud!'
  },
  {
    id: 'baamboozle-boxes',
    name: 'Gacha Blind Box Surprise',
    emoji: '🎁',
    minLevel: 0, maxLevel: 6,
    skill: 'Speaking & Art-Toy Blind Box Fun',
    category: 'Speaking',
    description: 'Unbox pastel Gacha Blind Boxes for cute English speaking tasks, +2 Bonus Stars, and silly-voice surprises!'
  },
  {
    id: 'magic-wheel',
    name: 'Spin the Magic Action Wheel',
    emoji: '🎡',
    minLevel: 1, maxLevel: 6,
    skill: 'Speaking & TPR Movement',
    category: 'Speaking',
    description: 'Spin the carnival wheel for fun level-scaled speaking, acting, and quick-thinking challenges!'
  },
  {
    id: 'mini-roleplay',
    name: 'VIP Mini-Theater Roleplay',
    emoji: '🎭',
    minLevel: 1, maxLevel: 6,
    skill: 'Real-Life Conversational Fluency',
    category: 'Speaking',
    description: 'Step into real-world Thai & global shops (Fruit Stand, Ice Cream Shop, Vet Clinic, Space Control) and order in English!'
  },
  {
    id: 'choose-story',
    name: 'Choose-Your-Own Storybook',
    emoji: '📖',
    minLevel: 1, maxLevel: 6,
    skill: 'Comprehension & Creative Speaking',
    category: 'Storytelling',
    description: 'Steer an illustrated adventure story by picking paths and speaking the hero’s lines aloud!'
  },
  {
    id: 'phonics-detective',
    name: 'Phonics Sound Detective',
    emoji: '🔎',
    minLevel: 1, maxLevel: 4,
    skill: 'Phonics & Pronunciation',
    category: 'Phonics',
    description: 'Listen to the starting phonics sound (/s/, /ch/, /sh/, /b/) and tap the matching big picture card!'
  },
  {
    id: 'word-bingo',
    name: 'Clue-Master English Bingo',
    emoji: '🎯',
    minLevel: 1, maxLevel: 6,
    skill: 'Listening to Definitions & Clues',
    category: 'Listening',
    description: 'Listen to Teacher’s English clue and stamp 3 in a row to shout BINGO!'
  },
  {
    id: 'odd-one-out',
    name: 'Odd One Out Detective',
    emoji: '🕵️',
    minLevel: 0, maxLevel: 6,
    skill: 'Critical Thinking & Categorizing',
    category: 'Logic',
    description: 'Spot which of the 4 big picture cards does NOT belong in the group!'
  },
  {
    id: 'category-sorter',
    name: 'Category Sorting Factory',
    emoji: '🏭',
    minLevel: 0, maxLevel: 6,
    skill: 'Categorization & Concept Vocabulary',
    category: 'Logic',
    description: 'Sort incoming objects into the right category bins fast (Animals vs Food, Ocean vs Space)!'
  },
  {
    id: 'big-bigger-biggest',
    name: 'Order It! Comparatives Race',
    emoji: '📏',
    minLevel: 1, maxLevel: 6,
    skill: 'Comparatives & Superlatives',
    category: 'Grammar',
    description: 'Arrange 3–4 objects from smallest to BIGGEST on the podium and speak the comparative sentence!'
  },
  {
    id: 'sentence-train',
    name: 'Sentence Express Train',
    emoji: '🚂',
    minLevel: 2, maxLevel: 6,
    skill: 'Sentence Building & Grammar',
    category: 'Grammar',
    description: 'Tap train cars in the right grammatical order, then read the completed sentence aloud!'
  },
  {
    id: 'spelling-bees',
    name: 'Alphabet Soup Spelling Bee',
    emoji: '🐝',
    minLevel: 2, maxLevel: 6,
    skill: 'Spelling & Letter Sequencing',
    category: 'Phonics',
    description: 'Tap scrambled golden letter tiles in the right order to spell the picture word!'
  },
  {
    id: 'boss-quiz',
    name: 'Monster Boss Battle',
    emoji: '👾',
    minLevel: 1, maxLevel: 6,
    skill: 'Spaced-Repetition Mastery Battle',
    category: 'Review',
    description: 'Defeat the goofy 3-HP Monster Boss by tapping the right English word to fire Star Beams!'
  },

  // ── +2 SPECIAL CORE CLASSROOM MODES ───────────────────────────────────────
  {
    id: 'sing-along',
    name: 'Sing-Along Karaoke Studio',
    emoji: '🎵',
    minLevel: 0, maxLevel: 6,
    skill: 'Rhythm, Pronunciation & Joyful Singing',
    category: 'Music',
    description: 'Sing age- and level-matched English songs (ABC, Phonics Rap, Space Anthem, and the Goodbye Song finale)!'
  },
  {
    id: 'video-theater',
    name: 'VIP Video Theater (Watch & Explain)',
    emoji: '📽️',
    minLevel: 0, maxLevel: 6,
    skill: 'Real-World Listening & Documentary Q&A',
    category: 'Video',
    description: 'Watch short animated lessons from Homelab Video Factory — Teacher pauses at key moments to explain & ask fun questions!'
  },
  {
    id: 'story-theater',
    name: 'Interactive Storybook Theater',
    emoji: '📚',
    minLevel: 1, maxLevel: 6,
    skill: 'Interactive Reading, Tap Vocab & Comprehension',
    category: 'Storytelling',
    description: 'Monkey-Stories-style illustrated picture book: tap hidden objects in the scene, read word-by-word with karaoke highlight, and beat the post-story quiz!'
  },
  {
    id: 'phonics-blender',
    name: 'Phonics Blending Train',
    emoji: '🚂',
    minLevel: 1, maxLevel: 5,
    skill: 'Synthetic Phonics Blending & Decoding',
    category: 'Phonics',
    description: 'Tap each phoneme car (c · a · t) and blend them together like a train to unlock the picture word!'
  }
];

function getGameMode(id) {
  return GAME_MODES.find((g) => g.id === id) || GAME_MODES[0];
}

const ROLEPLAY_SCENARIOS = [
  { id: 'thai-fruit-stand', minLevel: 1, title: 'Thai Fruit & Smoothie Stand', emoji: '🥭', teacherRole: 'Friendly Fruit Seller', studentRole: 'VIP Customer', props: ['🥭 Mango Smoothie', '🍉 Watermelon Juice', '🥥 Fresh Coconut', '🍌 Banana Shake'], starter: 'สวัสดี! Welcome to our Fruit Stand! Which yummy fruit drink would you like?' },
  { id: 'icecream-shop', minLevel: 1, title: 'Sunny Ice Cream Shop', emoji: '🍨', teacherRole: 'Silly Scoop Shopkeeper', studentRole: 'VIP Customer', props: ['🍓 Strawberry Scoop', '🍫 Chocolate Cone', '🥭 Mango Sorbet', '🧁 Rainbow Sprinkles'], starter: 'Welcome to Sunny Scoops! What yummy flavor would you like today?' },
  { id: 'thai-snack-shop', minLevel: 1, title: 'Happy School Snack Shop', emoji: '🍜', teacherRole: 'Cheerful Chef', studentRole: 'Hungry VIP Kid', props: ['🍚 Mango Sticky Rice', '🍗 Fried Chicken', '🍜 Noodle Soup', '🍛 Fried Rice'], starter: 'Hello! Everything smells so yummy! What would you like to eat today?' },
  { id: 'toy-store', minLevel: 1, title: 'Magic Toy Emporium', emoji: '🧸', teacherRole: 'Toy Inventor', studentRole: 'Young Explorer', props: ['🤖 Helper Robot', '🦕 Giant Dino', '🎸 Electric Guitar', '🚗 Race Car'], starter: 'Hello VIP shopper! Which awesome toy do you want to try first?' },
  { id: 'zoo-ticket', minLevel: 2, title: 'Happy Zoo Adventure', emoji: '🐘', teacherRole: 'Zoo Guide', studentRole: 'VIP Explorer', props: ['🐘 Baby Elephant', '🦁 Lion Park', '🐼 Bamboo Panda', '🦒 Tall Giraffe'], starter: 'Welcome to the Zoo! Which cute animal should we visit first?' },
  { id: 'vet-clinic', minLevel: 2, title: 'Happy Paws Vet Clinic', emoji: '🩺', teacherRole: 'Head Veterinarian', studentRole: 'Pet Helper', props: ['🐶 Sleepy Puppy', '🐱 Sneezing Kitten', '🐢 Shy Turtle', '🐰 Fluffy Rabbit'], starter: 'Doctor helper! Our animal friends need a checkup — who should we help first?' },
  { id: 'space-control', minLevel: 3, title: 'Galaxy Mission Control', emoji: '🚀', teacherRole: 'Flight Director', studentRole: 'Astronaut Captain', props: ['🔴 Land on Mars', '🪐 Orbit Saturn', '🛰️ Fix Satellite', '☄️ Dodge Comet'], starter: 'Captain on deck! Countdown complete — what is our first mission command?' },
  { id: 'world-airport', minLevel: 4, title: 'International Departure Gate', emoji: '🛫', teacherRole: 'Airline Captain', studentRole: 'World Traveler', props: ['🗼 Fly to Paris', '🗻 Visit Tokyo', '🔺 Explore Egypt', '🗽 Tour New York'], starter: 'Passport please, traveler! Where in the world are you flying today and why?' }
];

const STORY_CHAPTERS = [
  { minLevel: 1, scene: 'Mali the Baby Elephant finds a big yellow Tuk-Tuk waiting at the park!', prompt: 'Where should Mali ride today?', choices: [{ id: 'beach', label: 'Go to the Sunny Beach', emoji: '🏖️', outcome: 'Yay! Mali splashes in the cool waves and drinks fresh coconut!' }, { id: 'market', label: 'Visit the Fruit Market', emoji: '🥭', outcome: 'Yummy! Mali shares sweet mango and sticky rice with friends!' }, { id: 'zoo', label: 'Play at the Animal Park', emoji: '🦒', outcome: 'Hooray! A tall giraffe plays hide-and-seek with Mali!' }] },
  { minLevel: 1, scene: 'A little puppy discovers a glowing golden key in the garden!', prompt: 'Where should the puppy go next?', choices: [{ id: 'castle', label: 'Open the Magic Door', emoji: '🏰', outcome: 'Inside, friendly animals share rainbow cupcakes!' }, { id: 'rocket', label: 'Fly the Toy Rocket', emoji: '🚀', outcome: 'Whoosh! The puppy blasts off to Cheese Moon!' }, { id: 'boat', label: 'Sail the Little Boat', emoji: '⛵', outcome: 'Ahoy! A singing dolphin leaps beside the boat!' }] },
  { minLevel: 1, scene: 'Oh no! A cute penguin lost his shiny red hat in the snow!', prompt: 'What should our hero give the penguin?', choices: [{ id: 'crown', label: 'A Golden Crown', emoji: '👑', outcome: 'Now he is King Penguin and everyone cheers!' }, { id: 'umbrella', label: 'A Rainbow Umbrella', emoji: '☂️', outcome: 'Woohoo! The penguin floats gently like a balloon!' }, { id: 'scarf', label: 'A Cozy Purple Scarf', emoji: '🧣', outcome: 'So warm! The penguin does a happy dance!' }] },
  { minLevel: 3, scene: 'Your solar submarine dives into a glowing underwater coral city!', prompt: 'Who greets you at the bubble gate?', choices: [{ id: 'octopus', label: 'Professor Octopus', emoji: '🐙', outcome: 'She juggles eight glowing pearls while teaching ocean secrets!' }, { id: 'turtle', label: 'Captain Sea Turtle', emoji: '🐢', outcome: 'He invites you onto a current expressway around the reef!' }, { id: 'narwhal', label: 'Sir Narwhal', emoji: '🐳', outcome: 'He guides you through an iceberg tunnel lit by blue algae!' }] },
  { minLevel: 4, scene: 'Your classroom time-machine lands 70 million years in the past!', prompt: 'A curious baby dinosaur trots toward your backpack — what do you do?', choices: [{ id: 'snack', label: 'Offer a Crunchy Leaf Snack', emoji: '🌿', outcome: 'Instant best friends! The baby dino leads you to a sparkling valley!' }, { id: 'camera', label: 'Snap a Documentary Photo', emoji: '📷', outcome: 'Click! You capture the world’s first dinosaur selfie for the museum!' }, { id: 'music', label: 'Play a Cheerful Guitar Tune', emoji: '🎸', outcome: 'The whole herd starts stomping in rhythm to your melody!' }] }
];

const SENTENCE_PUZZLES = [
  { level: 2, answer: ['I', 'like', 'red', 'apples'], emoji: '🍎' },
  { level: 2, answer: ['The', 'big', 'dog', 'can', 'jump'], emoji: '🐶' },
  { level: 2, answer: ['My', 'blue', 'cat', 'is', 'happy'], emoji: '🐱' },
  { level: 3, answer: ['She', 'is', 'eating', 'sweet', 'ice cream'], emoji: '🍦' },
  { level: 3, answer: ['The', 'tall', 'giraffe', 'eats', 'green', 'leaves'], emoji: '🦒' },
  { level: 4, answer: ['We', 'are', 'flying', 'to', 'the', 'moon'], emoji: '🚀' },
  { level: 4, answer: ['An', 'octopus', 'has', 'eight', 'clever', 'arms'], emoji: '🐙' },
  { level: 5, answer: ['Yesterday', 'I', 'discovered', 'a', 'glowing', 'fossil'], emoji: '🦴' },
  { level: 5, answer: ['Scientists', 'use', 'telescopes', 'to', 'study', 'galaxies'], emoji: '🔭' },
  { level: 6, answer: ['Although', 'it', 'rained,', 'we', 'explored', 'the', 'museum'], emoji: '🏛️' }
];

const WHEEL_MISSIONS = [
  { minLevel: 1, label: 'Roar like a Lion & say "I am a brave lion!"', emoji: '🦁', color: '#F59E0B' },
  { minLevel: 1, label: 'Count backwards from 5 to 1 then shout BLAST OFF!', emoji: '🚀', color: '#3B82F6' },
  { minLevel: 1, label: 'Jump like a frog & say "I can jump high!"', emoji: '🐸', color: '#10B981' },
  { minLevel: 1, label: 'Tell Teacher your favorite food in a full sentence!', emoji: '🍕', color: '#EC4899' },
  { minLevel: 1, label: 'Find or name 2 things near you that are BLUE!', emoji: '💙', color: '#6366F1' },
  { minLevel: 2, label: 'Act out today’s weather & say "Today is ___!"', emoji: '☀️', color: '#EF4444' },
  { minLevel: 3, label: 'Invent a brand-new superhero name & superpower in English!', emoji: '🦸', color: '#8B5CF6' },
  { minLevel: 4, label: 'Give Teacher a 10-second mini-tour of your dream treehouse!', emoji: '🌳', color: '#14B8A6' },
  { minLevel: 5, label: 'Explain in 2 English sentences why oceans or space are amazing!', emoji: '🌌', color: '#0EA5E9' }
];

// ── THAI-KID FAVORITE BANKS (Boba Chef, Dress-Up Mali, Monster Boss) ──────
const BOBA_CUSTOMERS = [
  { name: 'Mali the Elephant', thaiName: 'น้องช้างมะลิ', emoji: '🐘' },
  { name: 'Mochi the Cat', thaiName: 'น้องแมวโมจิ', emoji: '🐱' },
  { name: 'Khao the Puppy', thaiName: 'น้องหมาข้าวปั้น', emoji: '🐶' },
  { name: 'Pao the Panda', thaiName: 'น้องแพนด้าเปา', emoji: '🐼' }
];

const BOBA_BASES = [
  { id: 'milk-tea', word: 'Milk Tea', th: 'ชานม', emoji: '🧋', color: '#d99b66' },
  { id: 'fresh-milk', word: 'Fresh Milk', th: 'นมสด', emoji: '🥛', color: '#fef3c7' },
  { id: 'green-tea', word: 'Green Tea', th: 'ชาเขียว', emoji: '🍵', color: '#86efac' },
  { id: 'soda', word: 'Sparkling Soda', th: 'โซดาซ่า', emoji: '🫧', color: '#7dd3fc' }
];

const BOBA_FLAVORS = [
  { id: 'strawberry', word: 'Strawberry', th: 'สตรอว์เบอร์รี', emoji: '🍓', color: '#fda4af' },
  { id: 'mango', word: 'Mango', th: 'มะม่วงสุก', emoji: '🥭', color: '#fcd34d' },
  { id: 'chocolate', word: 'Chocolate', th: 'ช็อกโกแลต', emoji: '🍫', color: '#92400e' },
  { id: 'banana', word: 'Banana', th: 'กล้วยหอม', emoji: '🍌', color: '#fef08a' },
  { id: 'melon', word: 'Watermelon', th: 'แตงโม', emoji: '🍉', color: '#fb7185' }
];

const BOBA_TOPPINGS = [
  { id: 'boba', word: 'Boba Pearls', th: 'ไข่มุกหนึบ', emoji: '⚫', color: '#292524' },
  { id: 'ice-cream', word: 'Ice Cream', th: 'ไอศกรีม', emoji: '🍨', color: '#f9a8d4' },
  { id: 'whip', word: 'Whipped Cream', th: 'วิปครีม', emoji: '🍦', color: '#ffffff' },
  { id: 'pudding', word: 'Egg Pudding', th: 'พุดดิ้ง', emoji: '🍮', color: '#fbbf24' },
  { id: 'honey', word: 'Sweet Honey', th: 'น้ำผึ้ง', emoji: '🍯', color: '#f59e0b' }
];

const DRESSUP_SLOTS = [
  {
    slot: 'hat',
    slotTh: 'หมวก / เครื่องหัว',
    items: [
      { id: 'crown', word: 'Golden Crown', th: 'มงกุฎทอง', emoji: '👑', color: '#fef08a' },
      { id: 'cap', word: 'Blue Cap', th: 'หมวกแก๊ป', emoji: '🧢', color: '#bfdbfe' },
      { id: 'wizard', word: 'Magic Hat', th: 'หมวกพ่อมด', emoji: '🎩', color: '#ddd6fe' },
      { id: 'sunhat', word: 'Sun Hat', th: 'หมวกกันแดด', emoji: '👒', color: '#fed7aa' }
    ]
  },
  {
    slot: 'eyes',
    slotTh: 'แว่นตาสุดเท่',
    items: [
      { id: 'sunglasses', word: 'Cool Sunglasses', th: 'แว่นกันแดด', emoji: '🕶️', color: '#cbd5e1' },
      { id: 'glasses', word: 'Smart Glasses', th: 'แว่นตาเรียน', emoji: '👓', color: '#e0e7ff' },
      { id: 'goggles', word: 'Swim Goggles', th: 'แว่นว่ายน้ำ', emoji: '🥽', color: '#bae6fd' }
    ]
  },
  {
    slot: 'outfit',
    slotTh: 'ชุดและเสื้อผ้า',
    items: [
      { id: 'tshirt', word: 'Blue T-Shirt', th: 'เสื้อยืดฟ้า', emoji: '👕', color: '#93c5fd' },
      { id: 'dress', word: 'Party Dress', th: 'ชุดกระโปรง', emoji: '👗', color: '#fbcfe8' },
      { id: 'coat', word: 'Cozy Jacket', th: 'เสื้อแจ็กเก็ต', emoji: '🧥', color: '#fde68a' },
      { id: 'scarf', word: 'Red Scarf', th: 'ผ้าพันคอ', emoji: '🧣', color: '#fecaca' }
    ]
  },
  {
    slot: 'accessory',
    slotTh: 'ของถือคู่ใจ',
    items: [
      { id: 'wand', word: 'Magic Wand', th: 'ไม้กายสิทธิ์', emoji: '🪄', color: '#f5d0fe' },
      { id: 'guitar', word: 'Rock Guitar', th: 'กีตาร์', emoji: '🎸', color: '#fecdd3' },
      { id: 'bag', word: 'School Bag', th: 'กระเป๋านักเรียน', emoji: '🎒', color: '#bbf7d0' },
      { id: 'umbrella', word: 'Rainbow Umbrella', th: 'ร่มสายรุ้ง', emoji: '☂️', color: '#c7d2fe' }
    ]
  }
];

const MONSTER_BOSSES = [
  { name: 'Giggle Slime', thaiName: 'บอสสไลม์จอมกวน', emoji: '👾', color: '#8b5cf6', maxHp: 3 },
  { name: 'Chomp Dino', thaiName: 'บอสไดโนเสาร์หิวคำศัพท์', emoji: '🦖', color: '#10b981', maxHp: 3 },
  { name: 'Captain Robo', thaiName: 'บอสหุ่นยนต์อวกาศ', emoji: '🤖', color: '#3b82f6', maxHp: 3 }
];

/**
 * Dynamically hydrates a game step with FRESH, LEVEL-MATCHED, NON-REPEATING objects from `object-bank.js`!
 */
function hydrateGamePayload(gameId, student, conn = null, extra = {}) {
  const level = resolveCurriculumLevel(student, conn);
  const age = Number(student.age) || 7;
  const studentId = student.id || null;
  const fresh = (count, categories = null, excludeIds = []) =>
    pickFreshObjects(studentId, { level, count, categories, excludeIds, markSeen: Boolean(studentId), conn });

  const clueFor = (o) => (level === 0 ? `Tap ${o.word}!` : level <= 2 ? o.clueEasy : level <= 4 ? o.clueMid : o.clueHard);

  switch (gameId) {
    case 'safari-ispy': {
      const themes = level === 0
        ? [
          { title: 'My First Animals & Colors', cats: ['animals', 'colors_shapes_math'] },
          { title: 'My First Yummy Foods', cats: ['food'] },
          { title: 'Everyday First Words', cats: ['home', 'nature', 'vehicles'] }
        ]
        : level <= 2
          ? [
            { title: 'Happy Zoo & Nature', cats: ['animals', 'nature'] },
            { title: 'Yummy Market & Fruit', cats: ['food', 'home'] },
            { title: 'Beach & Ocean Friends', cats: ['ocean', 'animals'] }
          ]
          : [
            { title: 'Wild Safari & Nature', cats: ['animals', 'nature', 'insects_garden'] },
            { title: 'Deep Ocean Discovery', cats: ['ocean', 'animals'] },
            { title: 'World City & Vehicles', cats: ['places_city', 'vehicles', 'world_culture'] },
            { title: 'Cosmic Space Station', cats: ['space', 'tech_inventions'] }
          ];
      const theme = themes[Math.floor(Math.random() * themes.length)];
      // Always even count (4 or 6) so cards fill 2x2 or 3x2 grids symmetrically with zero awkward corner holes!
      const objs = fresh(level === 0 ? 4 : 6, theme.cats);
      const coords = [[22, 28], [50, 24], [78, 28], [22, 72], [50, 74], [78, 72]];
      return {
        themeTitle: theme.title,
        introStory: `Welcome to ${theme.title}! Let us meet the pictures together first, then play I-Spy!`,
        items: objs.map((o, i) => ({
          id: o.id, word: o.word, th: o.th || '', emoji: o.emoji, x: coords[i][0], y: coords[i][1],
          clue1: clueFor(o), clue2: o.clueMid, fact: o.fact
        }))
      };
    }

    case 'feed-bobo': {
      const foods = fresh(level === 0 ? 4 : 6, ['food']);
      const mascots = [
        { name: 'Mali the Baby Elephant', thaiName: 'น้องช้างมะลิ', emoji: '🐘', happyEmoji: '🐘💖', yuckEmoji: '🐘😅' },
        { name: 'Mochi the Hungry Cat', thaiName: 'น้องแมวโมจิ', emoji: '🐱', happyEmoji: '😻', yuckEmoji: '🙀' },
        { name: 'Khao the Happy Puppy', thaiName: 'น้องหมาข้าวปั้น', emoji: '🐶', happyEmoji: '🐶💛', yuckEmoji: '🐶😅' }
      ];
      const mascot = mascots[Math.floor(Math.random() * mascots.length)];
      return {
        mascot,
        introStory: `Say hi to ${mascot.name} (${mascot.thaiName})! ${mascot.thaiName} is super hungry — let us learn the yummy food names first, then feed ${mascot.name}!`,
        items: foods.map((f) => ({
          id: f.id, word: f.word, th: f.th || '', emoji: f.emoji,
          phrase: level <= 2
            ? `I want ${f.word.toUpperCase()}, please!`
            : `${mascot.name} wants ${withArticle(f.desc)}! (${f.word})`
        }))
      };
    }

    case 'magic-room': {
      const toys = fresh(4, ['home', 'animals', 'sports_music', 'food']);
      return {
        introStory: 'Let us decorate our cozy treehouse room! First look at the items and places, then put them in the right spot!',
        toys: toys.map((t) => ({ id: t.id, word: t.word, th: t.th || '', emoji: t.emoji })),
        zones: [
          { id: 'on-bed', label: 'ON the bed', th: 'บนเตียง', emoji: '🛏️', x: 24, y: 66 },
          { id: 'under-table', label: 'UNDER the table', th: 'ใต้โต๊ะ', emoji: '🪑', x: 52, y: 74 },
          { id: 'in-box', label: 'IN the box', th: 'ในกล่อง', emoji: '📦', x: 78, y: 66 },
          { id: 'by-window', label: 'BY the window', th: 'ริมหน้าต่าง', emoji: '🪟', x: 75, y: 28 }
        ]
      };
    }

    case 'magic-wheel': {
      const pool = WHEEL_MISSIONS.filter((m) => m.minLevel <= level);
      return { missions: pool.slice(-6) };
    }

    case 'choose-story': {
      const chs = STORY_CHAPTERS.filter((c) => c.minLevel <= level);
      return { chapters: chs.length ? chs : STORY_CHAPTERS.slice(0, 2) };
    }

    case 'balloon-pop': {
      const colors = ['#F59E0B', '#8B5CF6', '#38BDF8', '#EC4899', '#10B981', '#EF4444'];
      const bCount = level === 0 ? 4 : 6;
      const set1 = fresh(bCount);
      const set2 = fresh(bCount, null, set1.map((x) => x.id));
      return {
        sets: [set1, set2].map((s) => s.map((o, i) => ({ id: o.id, word: o.word, th: o.th || '', emoji: o.emoji, color: colors[i % colors.length], clue: clueFor(o) })))
      };
    }

    case 'sentence-train': {
      const puz = SENTENCE_PUZZLES.filter((p) => p.level <= Math.max(2, level) && p.level >= Math.max(2, level - 2));
      return { puzzles: puz.length ? puz : SENTENCE_PUZZLES.slice(0, 4) };
    }

    case 'phonics-detective': {
      // Each round: 1 target + 2 pictures that start with a DIFFERENT sound and letter,
      // otherwise "Find the picture that starts with /b/" can have two right answers.
      const objs = fresh(16);
      const rounds = [];
      const used = new Set();
      for (const target of objs) {
        if (rounds.length >= 4) break;
        if (used.has(target.id)) continue;
        const others = objs.filter((o) => !used.has(o.id) && o.id !== target.id
          && o.phonics !== target.phonics && o.word[0].toLowerCase() !== target.word[0].toLowerCase());
        const distractors = [];
        for (const o of others) {
          if (distractors.length >= 2) break;
          if (distractors.some((d) => d.phonics === o.phonics)) continue;
          distractors.push(o);
        }
        if (distractors.length < 2) continue;
        [target, ...distractors].forEach((o) => used.add(o.id));
        rounds.push({
          sound: `${target.phonics} "${target.word.slice(0, 2).toLowerCase()}..."`,
          target: target.word,
          options: shuffled([target, ...distractors]).map((o) => ({ word: o.word, th: o.th || '', emoji: o.emoji }))
        });
      }
      return { rounds };
    }

    case 'mini-roleplay': {
      const sc = ROLEPLAY_SCENARIOS.filter((s) => s.minLevel <= Math.max(1, level));
      return { scenarios: sc.slice(-3) };
    }

    case 'boss-quiz': {
      const objs = fresh(9);
      const boss = MONSTER_BOSSES[Math.floor(Math.random() * MONSTER_BOSSES.length)];
      const questions = [];
      for (let i = 0; i + 2 < objs.length; i += 3) {
        const target = objs[i];
        const opts = shuffled([objs[i], objs[i + 1], objs[i + 2]]);
        // Short, punchy kid-friendly battle clue (never a long unreadable paragraph for Lv.1-2!)
        const battleClue = level <= 1
          ? `Find: "${target.word}"!`
          : level <= 3
            ? (target.clueEasy || `Find the ${target.word}!`)
            : `Which one is ${withArticle(target.desc)}?`;
        questions.push({
          q: battleClue,
          answer: target.word,
          answerTh: target.th || '',
          options: opts.map((o) => ({ word: o.word, th: o.th || '', emoji: o.emoji }))
        });
      }
      return { boss, defaultQuestions: questions };
    }

    // ── 4 BRAND-NEW THAI-KID FAVORITE GAMES ──────────────────────────────────
    case 'claw-machine': {
      const capColors = ['#f472b6', '#38bdf8', '#fbbf24', '#a78bfa', '#34d399', '#fb923c'];
      const count = level === 0 ? 4 : 6;
      const toys = fresh(count, level <= 1 ? ['animals', 'food', 'home', 'vehicles'] : null);
      return {
        introStory: 'Welcome to the Claw Machine Arcade! Learn the toy capsules first, then aim the claw to catch them!',
        items: toys.map((o, i) => ({
          id: o.id,
          word: o.word,
          th: o.th || '',
          emoji: o.emoji,
          capsuleColor: capColors[i % capColors.length],
          clue1: level <= 1 ? `Catch the ${o.word}!` : clueFor(o)
        }))
      };
    }

    case 'whack-a-word': {
      const holeCount = level === 0 ? 4 : 6;
      const pool = fresh(Math.max(12, holeCount * 2));
      const rounds = [];
      for (let r = 0; r < 4; r += 1) {
        const target = pool[r % pool.length];
        if (!target) break;
        const distractors = shuffled(pool.filter((o) => o.id !== target.id)).slice(0, holeCount - 1);
        const holes = shuffled([target, ...distractors]).map((o) => ({
          id: o.id,
          word: o.word,
          th: o.th || '',
          emoji: o.emoji
        }));
        rounds.push({
          targetWord: target.word,
          targetTh: target.th || '',
          targetEmoji: target.emoji,
          clue: level <= 1 ? `Bonk: ${target.word}!` : clueFor(target),
          holes
        });
      }
      return { rounds };
    }

    case 'boba-chef': {
      const customers = shuffled(BOBA_CUSTOMERS);
      const orders = [];
      const includeBase = level >= 2;
      for (let i = 0; i < 3; i += 1) {
        const customer = customers[i % customers.length];
        const base = BOBA_BASES[(i + Math.floor(Math.random() * BOBA_BASES.length)) % BOBA_BASES.length];
        const flavor = BOBA_FLAVORS[(i + Math.floor(Math.random() * BOBA_FLAVORS.length)) % BOBA_FLAVORS.length];
        const topping = BOBA_TOPPINGS[(i + Math.floor(Math.random() * BOBA_TOPPINGS.length)) % BOBA_TOPPINGS.length];
        const pickChoices = (arr, expected) => shuffled([expected, ...shuffled(arr.filter((x) => x.id !== expected.id)).slice(0, 2)]);
        const steps = [];
        if (includeBase) {
          steps.push({
            kind: 'base',
            label: 'Step 1 · Choose Drink Base',
            labelTh: 'ขั้นที่ 1 · เลือกน้ำเบส',
            expected: base,
            choices: pickChoices(BOBA_BASES, base)
          });
        }
        steps.push({
          kind: 'flavor',
          label: includeBase ? 'Step 2 · Add Yummy Flavor' : 'Step 1 · Add Yummy Flavor',
          labelTh: includeBase ? 'ขั้นที่ 2 · เติมรสชาติ' : 'ขั้นที่ 1 · เลือกรสชาติ',
          expected: flavor,
          choices: pickChoices(BOBA_FLAVORS, flavor)
        });
        steps.push({
          kind: 'topping',
          label: includeBase ? 'Step 3 · Add Topping!' : 'Step 2 · Add Topping!',
          labelTh: includeBase ? 'ขั้นที่ 3 · ใส่ท็อปปิ้ง!' : 'ขั้นที่ 2 · ใส่ท็อปปิ้ง!',
          expected: topping,
          choices: pickChoices(BOBA_TOPPINGS, topping)
        });
        const orderEn = includeBase
          ? `${flavor.word} ${base.word} + ${topping.word}`
          : `${flavor.word} Drink + ${topping.word}`;
        const orderTh = includeBase
          ? `${base.th}${flavor.th} ใส่${topping.th}`
          : `น้ำ${flavor.th} ใส่${topping.th}`;
        orders.push({
          customer,
          orderEn,
          orderTh,
          defaultBaseColor: base.color,
          steps
        });
      }
      return { orders };
    }

    case 'dress-up-mali': {
      const rounds = DRESSUP_SLOTS.map((slotDef) => {
        const expected = slotDef.items[Math.floor(Math.random() * slotDef.items.length)];
        const others = shuffled(slotDef.items.filter((x) => x.id !== expected.id)).slice(0, 2);
        const choices = shuffled([expected, ...others]);
        return {
          slot: slotDef.slot,
          slotTh: slotDef.slotTh,
          expectedId: expected.id,
          expectedWord: expected.word,
          expectedTh: expected.th,
          expectedEmoji: expected.emoji,
          command: `Put on the ${expected.word}!`,
          commandTh: `ใส่ "${expected.th}" ให้น้องช้างมะลิหน่อย!`,
          choices
        };
      });
      return {
        mascot: { name: 'Mali the Baby Elephant', thaiName: 'น้องช้างมะลิ', emoji: '🐘' },
        rounds
      };
    }

    // ── CURATED CLASSIC GAMES ───────────────────────────────────────────────
    case 'odd-one-out': {
      // Lv.0–1 only use categories that have enough first words (pictures a 4-year-old knows)
      const pairs = level <= 1
        ? [['animals', 'food'], ['food', 'vehicles'], ['animals', 'home'], ['food', 'body_clothes']]
        : [['animals', 'food'], ['ocean', 'space'], ['vehicles', 'nature'], ['sports_music', 'home'], ['jobs', 'dinosaurs_fantasy']];
      const rounds = [];
      const offset = Math.floor(Math.random() * pairs.length);
      for (let r = 0; r < 3; r += 1) {
        const [mainCat, oddCat] = pairs[(r + offset) % pairs.length];
        const trio = fresh(3, [mainCat]);
        const intruder = fresh(1, [oddCat], trio.map((o) => o.id))[0];
        if (trio.length < 3 || !intruder || trio.some((o) => o.category !== mainCat) || intruder.category !== oddCat) continue;
        const cards = shuffled([...trio, intruder]);
        rounds.push({
          mainCategory: mainCat.replace(/_/g, ' '),
          oddWord: intruder.word,
          oddReason: `${intruder.word} belongs to ${oddCat.replace(/_/g, ' ')}, while the other 3 are ${mainCat.replace(/_/g, ' ')}!`,
          cards: cards.map((c) => ({ id: c.id, word: c.word, th: c.th || '', emoji: c.emoji, category: c.category }))
        });
      }
      return { rounds };
    }

    case 'memory-flip': {
      const pairsCount = level <= 2 ? 4 : 6;
      const items = fresh(pairsCount);
      return { items: items.map((o) => ({ id: o.id, word: o.word, th: o.th || '', emoji: o.emoji })) };
    }

    case 'category-sorter': {
      const catPairs = level <= 1 ? [
        { a: 'animals', aLabel: '🐾 Animals', b: 'food', bLabel: '🍽️ Food' },
        { a: 'vehicles', aLabel: '🚗 Vehicles', b: 'food', bLabel: '🍽️ Food' },
        { a: 'animals', aLabel: '🐾 Animals', b: 'home', bLabel: '🏠 Home' }
      ] : [
        { a: 'animals', aLabel: '🐾 Animals', b: 'food', bLabel: '🍽️ Food' },
        { a: 'ocean', aLabel: '🌊 Ocean', b: 'space', bLabel: '🚀 Space' },
        { a: 'vehicles', aLabel: '🚗 Vehicles', b: 'nature', bLabel: '🌿 Nature' },
        { a: 'home', aLabel: '🏠 Home', b: 'sports_music', bLabel: '🎸 Sports & Music' }
      ];
      const pair = catPairs[Math.floor(Math.random() * catPairs.length)];
      const listA = fresh(3, [pair.a]).filter((o) => o.category === pair.a);
      const listB = fresh(3, [pair.b], listA.map((o) => o.id)).filter((o) => o.category === pair.b);
      return {
        bins: [{ id: pair.a, label: pair.aLabel }, { id: pair.b, label: pair.bLabel }],
        items: shuffled([...listA, ...listB]).map((o) => ({ id: o.id, word: o.word, th: o.th || '', emoji: o.emoji, bin: o.category }))
      };
    }

    case 'word-bingo': {
      const items = fresh(9);
      return {
        grid: items.map((o) => ({ id: o.id, word: o.word, th: o.th || '', emoji: o.emoji, clue: clueFor(o) }))
      };
    }

    case 'baamboozle-boxes': {
      const objs = fresh(6);
      const boxes = [
        ...objs.map((o, i) => ({
          num: i + 1, type: 'question', word: o.word, th: o.th || '', emoji: o.emoji,
          prompt: level <= 1 ? `Say "${o.word}!" loudly!` : `Say a fun sentence about ${o.emoji} ${o.word}!`,
          points: 10
        })),
        { num: 7, type: 'bonus', prompt: '🌟 SECRET RARE! Free +2 Bonus Stars! High-five Teacher!', emoji: '🌟', points: 20 },
        { num: 8, type: 'twist', prompt: '🤖 ROBOT VOICE! Say your next English word like a robot!', emoji: '🤖', points: 15 },
        { num: 9, type: 'bonus', prompt: '🎉 HAPPY DANCE! Do a 3-second victory dance for +2 Stars!', emoji: '💃', points: 20 }
      ].sort(() => Math.random() - 0.5).map((b, idx) => ({ ...b, num: idx + 1 }));
      return { boxes };
    }

    case 'big-bigger-biggest': {
      // Pick 3-4 objects with STRICTLY distinct sizeRank so ordering is unambiguous!
      const candidates = fresh(24);
      const byRank = new Map();
      for (const c of candidates) {
        if (!byRank.has(c.sizeRank)) byRank.set(c.sizeRank, c);
      }
      const unique = [...byRank.values()].sort(() => Math.random() - 0.5).slice(0, level >= 4 ? 4 : 3);
      const ordered = unique.slice().sort((a, b) => a.sizeRank - b.sizeRank);
      return {
        instruction: 'Tap from SMALLEST → BIGGEST, then say "___ is bigger than ___!"',
        ordered: ordered.map((o) => ({ id: o.id, word: o.word, th: o.th || '', emoji: o.emoji, sizeRank: o.sizeRank }))
      };
    }

    case 'spelling-bees': {
      const pool = fresh(20).filter((o) => /^[a-z]+$/i.test(o.word) && o.word.length >= (level <= 2 ? 3 : 4) && o.word.length <= (level <= 2 ? 5 : level <= 4 ? 7 : 10));
      const picks = (pool.length >= 3 ? pool : OBJECT_BANK.filter((o) => /^[a-z]{3,6}$/i.test(o.word))).slice(0, 4);
      return {
        words: picks.map((o) => ({ id: o.id, word: o.word.toUpperCase(), th: o.th || '', emoji: o.emoji, hint: o.desc }))
      };
    }

    case 'sing-along': {
      const song = extra.song || (extra.phase === 'goodbye' ? pickGoodbyeSong(level, age) : pickTopicSong(level, age));
      return { song, allSongs: SONGS.filter((s) => s.minLevel <= level + 1 && s.maxLevel >= Math.max(1, level - 1)) };
    }

    case 'video-theater': {
      return { videoLesson: extra.videoLesson || null };
    }

    case 'story-theater': {
      const pool = STORIES.filter((s) => level >= s.minLevel && level <= s.maxLevel + 1);
      const list = pool.length ? pool : STORIES;
      const picked = extra.story || list[Math.floor(Math.random() * list.length)];
      return {
        story: {
          id: picked.id,
          title: picked.title,
          titleTh: picked.titleTh,
          coverEmoji: picked.coverEmoji,
          themeColor: picked.themeColor,
          sceneStyle: picked.sceneStyle,
          pages: picked.pages.slice(0, 3),
          comprehension: picked.comprehension.slice(0, 2)
        }
      };
    }

    case 'phonics-blender': {
      return pickClassroomPhonicsRound(level);
    }

    default:
      return {};
  }
}

/**
 * Generates a fresh, non-repeating daily lesson plan:
 * - Avoids games played in the last session using `student_seen_games`
 * - Includes 3–4 varied games + optional Sing-Along / Video Theater + MANDATORY age/level-matched Goodbye Song finale!
 */
// Rough minutes a young learner needs per activity (teacher intro + play + victory screen).
// Used to size each lesson plan to the booked duration so a fast learner can finish early
// instead of the teacher inventing filler games to burn the clock.
const GAME_EST_MIN = {
  'safari-ispy': 3, 'feed-bobo': 3, 'claw-machine': 3, 'whack-a-word': 2.5,
  'boba-chef': 3, 'dress-up-mali': 2.5, 'balloon-pop': 2.5, 'magic-room': 3.5,
  'memory-flip': 3, 'choose-story': 3, 'mini-roleplay': 3, 'magic-wheel': 2.5,
  'word-bingo': 3, 'baamboozle-boxes': 3, 'big-bigger-biggest': 1.5, 'boss-quiz': 2.5
};
const DEFAULT_GAME_EST_MIN = 2.5;
const WARMUP_EST_MIN = 1.5;
const TOPIC_SONG_EST_MIN = 2;
const GOODBYE_EST_MIN = 1.5;
const MIN_CORE_GAMES = 2;
const MAX_CORE_GAMES = 6;

function estimateGameMin(gameId) {
  return GAME_EST_MIN[gameId] || DEFAULT_GAME_EST_MIN;
}

function sumEstMin(steps) {
  return Math.round(steps.reduce((acc, st) => acc + (Number(st.estMin) || 0), WARMUP_EST_MIN) * 10) / 10;
}

function buildDailyLessonPlan(student, durationMin = 15, conn = null, availableVideos = []) {
  const level = resolveCurriculumLevel(student, conn);
  const age = Number(student.age) || 7;
  const isPlacement = !student.placement_done;
  const songLv = Math.max(1, level);
  const goodbyeSong = pickGoodbyeSong(songLv, age);
  const topicSong = pickTopicSong(songLv, age);

  if (isPlacement) {
    const steps = level === 0
      ? [
        { step: 1, gameId: 'safari-ispy', name: 'My First Words I-Spy', emoji: '🦁', skill: 'First Words & Listening', goal: 'Learn 4 ultra-basic first English words gently!', rounds: 3, payload: hydrateGamePayload('safari-ispy', student, conn) },
        { step: 2, gameId: 'feed-bobo', name: 'Feed Mali the Baby Elephant', emoji: '🐘', skill: 'Basic Food Words', goal: 'Meet 4 easy everyday foods and feed Mali!', rounds: 3, payload: hydrateGamePayload('feed-bobo', student, conn) },
        { step: 3, gameId: 'balloon-pop', name: 'Balloon Pop First Words', emoji: '🎈', skill: 'Easy Word Recognition', goal: 'Pop balloons matching easy first English words!', rounds: 3, payload: hydrateGamePayload('balloon-pop', student, conn) },
        { step: 4, gameId: 'sing-along', name: `Goodbye Song: ${goodbyeSong.title}`, emoji: '🎵', skill: 'Joyful Farewell Song', goal: 'Sing the age-appropriate Goodbye Song together to end class!', rounds: 1, isGoodbye: true, payload: hydrateGamePayload('sing-along', student, conn, { song: goodbyeSong }) }
      ]
      : [
        { step: 1, gameId: 'safari-ispy', name: 'Warm-up Explorer I-Spy', emoji: '🦁', skill: 'Listening & Vocab', goal: 'Check basic listening & simple vocabulary (Lv 1–2)', rounds: 3, payload: hydrateGamePayload('safari-ispy', student, conn) },
        { step: 2, gameId: 'feed-bobo', name: 'Feed Mali the Baby Elephant', emoji: '🐘', skill: 'Food Vocab', goal: 'Practice easy everyday food vocabulary', rounds: 3, payload: hydrateGamePayload('feed-bobo', student, conn) },
        { step: 3, gameId: 'balloon-pop', name: 'Balloon Pop Speed Rush', emoji: '🎈', skill: 'Word Recognition', goal: 'Fun listening & quick tap check', rounds: 3, payload: hydrateGamePayload('balloon-pop', student, conn) },
        { step: 4, gameId: 'sing-along', name: `Goodbye Song: ${goodbyeSong.title}`, emoji: '🎵', skill: 'Joyful Farewell Song', goal: 'Sing the age-appropriate Goodbye Song together to end class!', rounds: 1, isGoodbye: true, payload: hydrateGamePayload('sing-along', student, conn, { song: goodbyeSong }) }
      ];
    for (const st of steps) st.estMin = st.isGoodbye ? GOODBYE_EST_MIN : estimateGameMin(st.gameId);
    return {
      isPlacement: true,
      title: level === 0 ? 'Starter VIP Welcome · First English Words' : 'Day 1 VIP Welcome & Fun Level Check',
      bookedMin: durationMin,
      estimatedMin: sumEstMin(steps),
      goodbyeSongId: goodbyeSong.id,
      steps
    };
  }

  // Pick games NOT recently played by this student!
  let recentGames = new Set();
  if (student.id && conn) {
    try {
      const rows = conn.prepare('SELECT game_id FROM student_seen_games WHERE student_id = ? ORDER BY last_played_at DESC LIMIT 6').all(student.id);
      recentGames = new Set(rows.map((r) => r.game_id));
    } catch (_) { /* ignore */ }
  }

  const eligible = GAME_MODES.filter((g) => !['sing-along', 'video-theater'].includes(g.id) && level >= g.minLevel && level <= g.maxLevel);
  const freshGames = eligible.filter((g) => !recentGames.has(g.id)).sort(() => Math.random() - 0.5);
  const olderGames = eligible.filter((g) => recentGames.has(g.id)).sort(() => Math.random() - 0.5);
  const orderedPool = [...freshGames, ...olderGames];

  // Only include Video Theater if a video genuinely matches the student's effective curriculum level!
  // (Prevents forcing Lv.1–4 space videos onto Starter Lv.0 beginners — Lv.0 gets a fun Starter Topic Song instead!)
  const levelVideos = (availableVideos || []).filter((v) => v.status === 'ready' && level >= v.min_level && level <= v.max_level);
  // Rotate clips: skip ones this child saw in recent classes, otherwise they'd get the same video every day
  let recentVideoIds = new Set();
  if (student.id && conn && levelVideos.length > 1) {
    try {
      const rows = conn.prepare("SELECT lesson_plan_json FROM bookings WHERE student_id = ? AND lesson_plan_json IS NOT NULL ORDER BY scheduled_start_iso DESC LIMIT 8").all(student.id);
      for (const r of rows) {
        const steps = (JSON.parse(r.lesson_plan_json).steps || []);
        for (const st of steps) {
          const vid = st.payload && st.payload.videoLesson && st.payload.videoLesson.id;
          if (vid) recentVideoIds.add(vid);
        }
      }
    } catch (_) { /* ignore */ }
  }
  const unseenVideos = levelVideos.filter((v) => !recentVideoIds.has(v.id));
  const videoPool = unseenVideos.length ? unseenVideos : levelVideos;
  const matchedVideo = videoPool.length ? videoPool[Math.floor(Math.random() * videoPool.length)] : null;
  const videoEstMin = matchedVideo ? Math.max(2, Math.ceil((Number(matchedVideo.duration_sec) || 60) / 60) + 1.5) : 0;
  const includeTopicSong = !matchedVideo && level <= 3 && durationMin >= 12;

  // Size the core game list to the booked minutes (finite plan — finishing early is fine!)
  const coreBudgetMin = durationMin - WARMUP_EST_MIN - GOODBYE_EST_MIN - videoEstMin - (includeTopicSong ? TOPIC_SONG_EST_MIN : 0);
  const picked = [];
  const usedCategories = new Set();
  let usedMin = 0;
  const fits = (g) => picked.length < MIN_CORE_GAMES || usedMin + estimateGameMin(g.id) <= coreBudgetMin + 0.5;

  // Pick diverse skill categories so no two activities feel the same!
  for (const g of orderedPool) {
    if (picked.length >= MAX_CORE_GAMES) break;
    if (usedCategories.has(g.category) && orderedPool.length > MAX_CORE_GAMES + 2) continue;
    if (!fits(g)) continue;
    picked.push(g);
    usedCategories.add(g.category);
    usedMin += estimateGameMin(g.id);
  }
  for (const g of orderedPool) {
    if (picked.length >= MAX_CORE_GAMES) break;
    if (picked.some((p) => p.id === g.id) || !fits(g)) continue;
    picked.push(g);
    usedMin += estimateGameMin(g.id);
  }

  // Record played games for anti-repetition
  if (student.id && conn) {
    const nowIso = new Date().toISOString();
    try {
      const stmt = conn.prepare(`
        INSERT INTO student_seen_games (student_id, game_id, played_count, last_played_at)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(student_id, game_id) DO UPDATE SET played_count = played_count + 1, last_played_at = excluded.last_played_at
      `);
      for (const g of picked) stmt.run(student.id, g.id, nowIso);
    } catch (_) { /* ignore */ }
  }

  const steps = picked.map((g, idx) => ({
    step: idx + 1,
    gameId: g.id,
    name: g.name,
    emoji: g.emoji,
    skill: g.skill,
    goal: g.description,
    rounds: 3,
    estMin: estimateGameMin(g.id),
    payload: hydrateGamePayload(g.id, student, conn)
  }));

  if (matchedVideo) {
    steps.push({
      step: steps.length + 1,
      gameId: 'video-theater',
      name: `Video Theater: ${matchedVideo.title}`,
      emoji: '📽️',
      skill: 'Watch · Pause · Explain',
      goal: `Watch "${matchedVideo.title}" with Teacher pausing at key moments to explain and quiz!`,
      rounds: 1,
      estMin: videoEstMin,
      payload: hydrateGamePayload('video-theater', student, conn, { videoLesson: matchedVideo })
    });
  } else if (includeTopicSong) {
    // Younger learners also love a mid-class Topic Song (like ABC / Counting / Phonics Rap)!
    steps.push({
      step: steps.length + 1,
      gameId: 'sing-along',
      name: `Sing-Along: ${topicSong.title}`,
      emoji: topicSong.emoji,
      skill: topicSong.skill,
      goal: `Sing "${topicSong.title}" aloud with fun actions!`,
      rounds: 1,
      estMin: TOPIC_SONG_EST_MIN,
      payload: hydrateGamePayload('sing-along', student, conn, { song: topicSong })
    });
  }

  // ALWAYS end EVERY class with the Age & Level-Matched Goodbye Song!
  steps.push({
    step: steps.length + 1,
    gameId: 'sing-along',
    name: `Goodbye Finale: ${goodbyeSong.title}`,
    emoji: '🎵',
    skill: 'Class Closing Song',
    goal: `Sing "${goodbyeSong.title}" together to wrap up class warmly!`,
    rounds: 1,
    isGoodbye: true,
    estMin: GOODBYE_EST_MIN,
    payload: hydrateGamePayload('sing-along', student, conn, { song: goodbyeSong })
  });

  const weakWords = (() => {
    try { return JSON.parse(student.weak_words_json || '[]'); } catch (_) { return []; }
  })();

  return {
    isPlacement: false,
    title: level === 0 ? 'Starter Level 0 · First English Words' : `Level ${level} Daily VIP Adventure`,
    bookedMin: durationMin,
    estimatedMin: sumEstMin(steps),
    focusWeakWords: weakWords.slice(0, 4),
    goodbyeSongId: goodbyeSong.id,
    steps
  };
}

module.exports = {
  GAME_MODES,
  getGameMode,
  hydrateGamePayload,
  buildDailyLessonPlan,
  resolveCurriculumLevel,
  estimateGameMin
};
