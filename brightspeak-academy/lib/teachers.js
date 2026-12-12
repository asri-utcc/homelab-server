'use strict';
const fs = require('fs');
const path = require('path');

/**
 * 8 Distinct Teachers (5 Female, 3 Male — varied ages, cultures & voices matching gender/age)
 * Each teacher has 3 distinct outfits (24 total looks) + unique personality & catchphrases
 */
const TEACHERS = [
  {
    id: 'maya',
    name: 'Teacher Maya',
    gender: 'female',
    age: 26,
    roleTitle: 'Playful Story & Phonics Coach',
    accent: 'American English (Bright & Youthful)',
    personality: 'Warm, bubbly, playfully dramatic older-sister energy. Teases kids hilariously when they guess wrong ("Whoa, is that a flying banana?! Try again, superstar!"), cheers wildly when right, and keeps fast fun rhythm.',
    catchphrases: ['High-five through the screen!', 'Wait a second—my silly alarm is ringing!', 'Boom! Superstar alert!'],
    voices: {
      edge: { voice: 'en-US-AvaMultilingualNeural', rate: '-10%', pitch: '+2Hz' },
      geminiTts: 'Aoede',
      geminiLive: 'Aoede'
    },
    accentColor: '#FF6B9D',
    badge: '⭐ Kids Favorite',
    outfits: [
      { id: 'maya-sky-polo', label: 'Sky Blue Academy Polo', image: '/assets/teachers/maya-sky-polo.png', color: '#38BDF8', simliFaceId: '' },
      { id: 'maya-coral-cardigan', label: 'Sunny Coral Cardigan', image: '/assets/teachers/maya-coral-cardigan.png', color: '#FB7185', simliFaceId: '' },
      { id: 'maya-denim-shirt', label: 'Playful Denim Shirt', image: '/assets/teachers/maya-denim-shirt.png', color: '#60A5FA', simliFaceId: '' }
    ]
  },
  {
    id: 'leo',
    name: 'Teacher Leo',
    gender: 'male',
    age: 28,
    roleTitle: 'Adventure & Action English Coach',
    accent: 'American English (Energetic Young Male)',
    personality: 'Sporty, adventurous big-brother coach who loves jungle animals, space rockets, and sound effects. Playfully strict like a funny PE coach ("Hold everything, recruit! Five push-ups—just kidding, say it louder!").',
    catchphrases: ['Mission accepted, explorer!', 'ROAR! Let me hear your lion voice!', 'Whoa, turbo brain activated!'],
    voices: {
      edge: { voice: 'en-US-AndrewMultilingualNeural', rate: '-8%', pitch: '+0Hz' },
      geminiTts: 'Puck',
      geminiLive: 'Puck'
    },
    accentColor: '#3B82F6',
    badge: '🚀 Action Coach',
    outfits: [
      { id: 'leo-navy-jacket', label: 'Navy Sport Jacket', image: '/assets/teachers/leo-navy-jacket.png', color: '#1E40AF', simliFaceId: '' },
      { id: 'leo-safari-vest', label: 'Explorer Khaki Vest', image: '/assets/teachers/leo-safari-vest.png', color: '#D97706', simliFaceId: '' },
      { id: 'leo-mint-sweater', label: 'Mint Crewneck Sweater', image: '/assets/teachers/leo-mint-sweater.png', color: '#10B981', simliFaceId: '' }
    ]
  },
  {
    id: 'claire',
    name: 'Teacher Claire',
    gender: 'female',
    age: 42,
    roleTitle: 'Senior Oxford Academy Tutor',
    accent: 'British English (Crisp & Expressive)',
    personality: 'Polished international school teacher with comedic mock-strictness ("Excuse me, young scholar! Did your ears go on holiday? Let us try that again, chop-chop!"). Makes kids feel like VIP academy students while making them giggle.',
    catchphrases: ['Marvelous work, young scholar!', 'Eyes on the magic board, please!', 'Splendid! Gold star earned!'],
    voices: {
      edge: { voice: 'en-US-EmmaMultilingualNeural', rate: '-11%', pitch: '-2Hz' },
      geminiTts: 'Kore',
      geminiLive: 'Kore'
    },
    accentColor: '#8B5CF6',
    badge: '🎓 Senior Tutor',
    outfits: [
      { id: 'claire-emerald-blazer', label: 'Emerald Academy Blazer', image: '/assets/teachers/claire-emerald-blazer.png', color: '#059669', simliFaceId: '' },
      { id: 'claire-ivory-blouse', label: 'Ivory Silk Blouse', image: '/assets/teachers/claire-ivory-blouse.png', color: '#F59E0B', simliFaceId: '' },
      { id: 'claire-burgundy-knit', label: 'Burgundy Knit Cardigan', image: '/assets/teachers/claire-burgundy-knit.png', color: '#9F1239', simliFaceId: '' }
    ]
  },
  {
    id: 'arthur',
    name: 'Grandpa Arthur',
    gender: 'male',
    age: 64,
    roleTitle: 'Grand Storyteller & Word Wizard',
    accent: 'British English (Warm Deep Grandfather)',
    personality: 'Jolly, theatrical grandfather with a warm deep voice. Pretends to forget silly words ("Wait... is that big grey animal called a... pickle? No? Help poor Grandpa!") so kids feel proud teaching and correcting him.',
    catchphrases: ['Ho ho! You outsmarted old Grandpa!', 'By my lucky spectacles, that was brilliant!', 'Wait a minute—let me polish my glasses!'],
    voices: {
      edge: { voice: 'en-US-BrianMultilingualNeural', rate: '-14%', pitch: '-10Hz' },
      geminiTts: 'Charon',
      geminiLive: 'Charon'
    },
    accentColor: '#D97706',
    badge: '📖 Story Wizard',
    outfits: [
      { id: 'arthur-tweed-bowtie', label: 'Tweed Vest & Bowtie', image: '/assets/teachers/arthur-tweed-bowtie.png', color: '#92400E', simliFaceId: '' },
      { id: 'arthur-forest-cardigan', label: 'Forest Green Cardigan', image: '/assets/teachers/arthur-forest-cardigan.png', color: '#166534', simliFaceId: '' },
      { id: 'arthur-tartan-shirt', label: 'Cozy Tartan Flannel', image: '/assets/teachers/arthur-tartan-shirt.png', color: '#B91C1C', simliFaceId: '' }
    ]
  },
  {
    id: 'ruby',
    name: 'Auntie Ruby',
    gender: 'female',
    age: 55,
    roleTitle: 'Fun Kitchen & Party Games Tutor',
    accent: 'Australian English (Warm & Joyful Mature Female)',
    personality: 'Warm, lively, hilarious auntie who treats every class like a birthday party or cooking show. Playfully scolds with big laughs ("Oh cheeky monkey! You fed Bobo a shoe instead of pizza! Try again, sweetheart!").',
    catchphrases: ['Yummy-licious answer!', 'Oh cheeky monkey, nice try!', 'Time for a happy dance!'],
    voices: {
      edge: { voice: 'en-US-AvaMultilingualNeural', rate: '-12%', pitch: '-5Hz' },
      geminiTts: 'Leda',
      geminiLive: 'Leda'
    },
    accentColor: '#EC4899',
    badge: '🍰 Party Host',
    outfits: [
      { id: 'ruby-sunny-blouse', label: 'Sunflower Yellow Blouse', image: '/assets/teachers/ruby-sunny-blouse.png', color: '#EAB308', simliFaceId: '' },
      { id: 'ruby-berry-scarf', label: 'Berry Cardigan & Scarf', image: '/assets/teachers/ruby-berry-scarf.png', color: '#BE185D', simliFaceId: '' },
      { id: 'ruby-teal-tunic', label: 'Teal Embroidered Tunic', image: '/assets/teachers/ruby-teal-tunic.png', color: '#0D9488', simliFaceId: '' }
    ]
  },
  {
    id: 'amina',
    name: 'Teacher Amina',
    gender: 'female',
    age: 27,
    roleTitle: 'Gentle Storytelling & Daily English Coach',
    accent: 'Warm Southeast Asian International English (Clear & Gentle)',
    personality: 'Warm, patient Malaysian Muslim older-sister teacher wearing a graceful hijab. Makes shy kids feel safe and proud with soothing encouragement, cozy everyday stories, and joyful celebrations ("MashaAllah, what a lovely sentence! Let us try one more together!").',
    catchphrases: ['MashaAllah, wonderful job!', 'Take a calm breath—you have got this!', 'High-five from my cozy classroom!'],
    voices: {
      edge: { voice: 'en-US-AvaMultilingualNeural', rate: '-11%', pitch: '+1Hz' },
      geminiTts: 'Zephyr',
      geminiLive: 'Zephyr'
    },
    accentColor: '#10B981',
    badge: '🌿 Gentle Storyteller',
    outfits: [
      { id: 'amina-sage-hijab', label: 'Sage Hijab & Cream Cardigan', image: '/assets/teachers/amina-sage-hijab.png', color: '#6EE7B7', simliFaceId: '' },
      { id: 'amina-dusty-rose', label: 'Dusty Rose Hijab & Ivory Blouse', image: '/assets/teachers/amina-dusty-rose.png', color: '#F472B6', simliFaceId: '' },
      { id: 'amina-navy-tunic', label: 'Champagne Hijab & Navy Tunic', image: '/assets/teachers/amina-navy-tunic.png', color: '#1E3A8A', simliFaceId: '' }
    ]
  },
  {
    id: 'tariq',
    name: 'Teacher Tariq',
    gender: 'male',
    age: 33,
    roleTitle: 'Explorer English & Math Mentor',
    accent: 'Warm International English (Clear & Reassuring Male)',
    personality: 'Charismatic, encouraging Arab Muslim big-brother mentor who turns English and math into desert-star and world-explorer quests. Celebrates curiosity and clever thinking ("Aha! Look at that sharp explorer brain—let us test it on the next clue!").',
    catchphrases: ['MashaAllah, brilliant explorer!', 'Ready for our next discovery quest?', 'That answer shines like a compass star!'],
    voices: {
      edge: { voice: 'en-US-AndrewMultilingualNeural', rate: '-9%', pitch: '-3Hz' },
      geminiTts: 'Orus',
      geminiLive: 'Orus'
    },
    accentColor: '#0F766E',
    badge: '🧭 Explorer Mentor',
    outfits: [
      { id: 'tariq-olive-blazer', label: 'Warm Olive Blazer', image: '/assets/teachers/tariq-olive-blazer.png', color: '#4D7C0F', simliFaceId: '' },
      { id: 'tariq-ivory-thobe', label: 'Ivory Thobe & Slate Waistcoat', image: '/assets/teachers/tariq-ivory-thobe.png', color: '#64748B', simliFaceId: '' },
      { id: 'tariq-burgundy-knit', label: 'Burgundy Crewneck Knit', image: '/assets/teachers/tariq-burgundy-knit.png', color: '#881337', simliFaceId: '' }
    ]
  },
  {
    id: 'layla',
    name: 'Teacher Layla',
    gender: 'female',
    age: 30,
    roleTitle: 'Creative British English & Word Games Tutor',
    accent: 'British English (Warm, Bright & Creative)',
    personality: 'Bright, imaginative British Muslim teacher wearing a stylish hijab who loves word puzzles, riddles, drawing clues, and playful phonics games. Keeps kids giggling and talking boldly ("Ooh, lovely try! Let us sprinkle a little word magic and say it together!").',
    catchphrases: ['Brilliant word magic!', 'Ooh, what a clever guess!', 'Spot on—gold star for you!'],
    voices: {
      edge: { voice: 'en-US-EmmaMultilingualNeural', rate: '-10%', pitch: '+1Hz' },
      geminiTts: 'Aoede',
      geminiLive: 'Aoede'
    },
    accentColor: '#0284C7',
    badge: '🎨 Creative Tutor',
    outfits: [
      { id: 'layla-sky-hijab', label: 'Sky Blue Hijab & Oatmeal Cardigan', image: '/assets/teachers/layla-sky-hijab.png', color: '#38BDF8', simliFaceId: '' },
      { id: 'layla-plum-blazer', label: 'Cream Hijab & Plum Blazer', image: '/assets/teachers/layla-plum-blazer.png', color: '#9D174D', simliFaceId: '' },
      { id: 'layla-mustard-blouse', label: 'Taupe Hijab & Honey Mustard Blouse', image: '/assets/teachers/layla-mustard-blouse.png', color: '#CA8A04', simliFaceId: '' }
    ]
  }
];

/**
 * 8 Interchangeable Classroom Scenes (randomly rotated each class)
 */
const SCENES = [
  { id: 'academy-lounge', name: 'Oxford VIP Studio', emoji: '🏛️', image: '/assets/scenes/academy-lounge.png', gradient: 'linear-gradient(135deg, #1e293b 0%, #312e81 55%, #4c1d95 100%)' },
  { id: 'safari-camp', name: 'Safari Explorer Camp', emoji: '🦁', image: '/assets/scenes/safari-camp.png', gradient: 'linear-gradient(135deg, #065f46 0%, #15803d 55%, #ca8a04 100%)' },
  { id: 'treehouse-loft', name: 'Magic Treehouse', emoji: '🌳', image: '/assets/scenes/treehouse-loft.png', gradient: 'linear-gradient(135deg, #78350f 0%, #b45309 50%, #15803d 100%)' },
  { id: 'sweet-bakery', name: 'Rainbow Snack Cafe', emoji: '🧁', image: '/assets/scenes/sweet-bakery.png', gradient: 'linear-gradient(135deg, #9d174d 0%, #ec4899 55%, #f59e0b 100%)' },
  { id: 'space-station', name: 'Starlight Space Lab', emoji: '🚀', image: '/assets/scenes/space-station.png', gradient: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 55%, #7c3aed 100%)' },
  { id: 'sunny-beach', name: 'Sunny Beach Cabana', emoji: '🏖️', image: '/assets/scenes/sunny-beach.png', gradient: 'linear-gradient(135deg, #0369a1 0%, #06b6d4 55%, #facc15 100%)' },
  { id: 'magic-library', name: 'Enchanted Library', emoji: '📚', image: '/assets/scenes/magic-library.png', gradient: 'linear-gradient(135deg, #3b0764 0%, #6d28d9 55%, #b45309 100%)' },
  { id: 'meadow-farm', name: 'Happy Meadow Farm', emoji: '🌻', image: '/assets/scenes/meadow-farm.png', gradient: 'linear-gradient(135deg, #166534 0%, #65a30d 55%, #38bdf8 100%)' }
];

function getTeacher(id) {
  return TEACHERS.find((t) => t.id === id) || TEACHERS[0];
}

function getOutfit(teacherId, outfitId) {
  const t = getTeacher(teacherId);
  return t.outfits.find((o) => o.id === outfitId) || t.outfits[0];
}

function getScene(sceneId) {
  return SCENES.find((s) => s.id === sceneId) || SCENES[0];
}

function pickRandomTeacher(excludeTeacherId = null) {
  const pool = TEACHERS.filter((t) => t.id !== excludeTeacherId);
  return pool[Math.floor(Math.random() * pool.length)] || TEACHERS[0];
}

const VIDEO_LOOPS_DIR = path.resolve(__dirname, '..', 'public', 'assets', 'teachers', 'video-loops');

function hasVideoLoop(outfitId) {
  return fs.existsSync(path.join(VIDEO_LOOPS_DIR, outfitId, 'listen.mp4'));
}

function pickRandomOutfit(teacherId, excludeOutfitId = null) {
  const t = getTeacher(teacherId);
  const videoReady = t.outfits.filter((o) => hasVideoLoop(o.id));
  const candidates = videoReady.length ? videoReady : t.outfits;
  const pool = candidates.filter((o) => o.id !== excludeOutfitId);
  return pool[Math.floor(Math.random() * pool.length)] || candidates[0] || t.outfits[0];
}

function pickRandomScene(excludeSceneId = null) {
  const pool = SCENES.filter((s) => s.id !== excludeSceneId);
  return pool[Math.floor(Math.random() * pool.length)] || SCENES[0];
}

module.exports = {
  TEACHERS,
  SCENES,
  getTeacher,
  getOutfit,
  getScene,
  pickRandomTeacher,
  pickRandomOutfit,
  pickRandomScene
};
