'use strict';

/**
 * 10 Distinct Interactive Teaching & Game Modes
 * Each daily class (10-20 min) selects 3-4 varied activities matched to student level (1-6)
 */
const GAME_MODES = [
  {
    id: 'safari-ispy',
    name: 'Safari I-Spy Adventure',
    emoji: '🦁',
    minLevel: 1,
    maxLevel: 6,
    skill: 'Listening & Vocabulary',
    description: 'Teacher gives playful English clues; child taps the hidden animal or object in the storybook jungle.',
    items: [
      { id: 'lion', word: 'Lion', emoji: '🦁', x: 24, y: 66, clue1: 'Find the LION! Roar!', clue2: 'Find the big golden king of the jungle with a fluffy mane!' },
      { id: 'elephant', word: 'Elephant', emoji: '🐘', x: 70, y: 62, clue1: 'Tap the ELEPHANT!', clue2: 'Find the giant grey animal with a long trunk who sprays water!' },
      { id: 'monkey', word: 'Monkey', emoji: '🐒', x: 30, y: 28, clue1: 'Where is the MONKEY?', clue2: 'Look up in the tree for the cheeky animal who loves bananas!' },
      { id: 'giraffe', word: 'Giraffe', emoji: '🦒', x: 54, y: 36, clue1: 'Tap the tall GIRAFFE!', clue2: 'Find the tallest animal with spots and a super long neck!' },
      { id: 'parrot', word: 'Parrot', emoji: '🦜', x: 76, y: 22, clue1: 'Find the colorful PARROT!', clue2: 'Look in the sky for the bright bird who loves to talk!' },
      { id: 'crocodile', word: 'Crocodile', emoji: '🐊', x: 46, y: 78, clue1: 'Tap the green CROCODILE!', clue2: 'Find the snappy green reptile swimming in the pond!' },
      { id: 'binoculars', word: 'Binoculars', emoji: '🔭', x: 15, y: 46, clue1: 'Find the secret TELESCOPE!', clue2: 'Find the shiny explorer tool used to spot faraway animals!' }
    ]
  },
  {
    id: 'feed-bobo',
    name: 'Feed Bobo the Hungry Dragon',
    emoji: '🐉',
    minLevel: 1,
    maxLevel: 6,
    skill: 'Food Vocab & Polite Requests',
    description: 'Bobo the dragon orders yummy snacks; child drags or taps the matching food straight into Bobo’s mouth.',
    items: [
      { id: 'apple', word: 'Apple', emoji: '🍎', phrase: 'I would like a crunchy red APPLE, please!' },
      { id: 'pizza', word: 'Pizza', emoji: '🍕', phrase: 'Yum! Give Bobo a cheesy slice of PIZZA!' },
      { id: 'icecream', word: 'Ice Cream', emoji: '🍦', phrase: 'Bobo wants cold sweet ICE CREAM!' },
      { id: 'banana', word: 'Banana', emoji: '🍌', phrase: 'Feed Bobo a yellow BANANA!' },
      { id: 'donut', word: 'Donut', emoji: '🍩', phrase: 'Can Bobo have a pink DONUT, please?' },
      { id: 'juice', word: 'Orange Juice', emoji: '🧃', phrase: 'Bobo is thirsty! Give him JUICE!' }
    ]
  },
  {
    id: 'magic-room',
    name: 'Magic Treehouse Decorator',
    emoji: '🏠',
    minLevel: 1,
    maxLevel: 6,
    skill: 'Prepositions (in / on / under / by)',
    description: 'Child picks up toys and places them ON the bed, UNDER the table, IN the box, or BY the window following English instructions.',
    toys: [
      { id: 'rocket', word: 'Rocket', emoji: '🚀' },
      { id: 'cat', word: 'Cat', emoji: '🐱' },
      { id: 'ball', word: 'Ball', emoji: '⚽' },
      { id: 'teddy', word: 'Teddy Bear', emoji: '🧸' },
      { id: 'crown', word: 'Crown', emoji: '👑' }
    ],
    zones: [
      { id: 'on-bed', label: 'ON the bed', emoji: '🛏️', x: 22, y: 66 },
      { id: 'under-table', label: 'UNDER the table', emoji: '🪑', x: 52, y: 78 },
      { id: 'in-box', label: 'IN the toy box', emoji: '📦', x: 78, y: 68 },
      { id: 'by-window', label: 'BY the window', emoji: '🪟', x: 75, y: 28 }
    ]
  },
  {
    id: 'magic-wheel',
    name: 'Spin the Magic Action Wheel',
    emoji: '🎡',
    minLevel: 1,
    maxLevel: 6,
    skill: 'Speaking & TPR Movement',
    description: 'Spin the colorful wheel for hilarious speaking and action challenges — roar, count, act, and speak aloud!',
    missions: [
      { id: 'roar', label: 'Roar like a Lion & say "I am a big lion!"', emoji: '🦁', color: '#F59E0B' },
      { id: 'count', label: 'Count rockets 1 to 5 super fast!', emoji: '🚀', color: '#3B82F6' },
      { id: 'frog', label: 'Jump like a frog & say "I can jump!"', emoji: '🐸', color: '#10B981' },
      { id: 'food', label: 'Tell teacher your favorite food in English!', emoji: '🍕', color: '#EC4899' },
      { id: 'color', label: 'Show or name 2 things that are BLUE!', emoji: '💙', color: '#6366F1' },
      { id: 'weather', label: 'Say "Today is sunny / rainy" & act it out!', emoji: '☀️', color: '#EF4444' }
    ]
  },
  {
    id: 'choose-story',
    name: 'Choose-Your-Own Storybook',
    emoji: '📖',
    minLevel: 1,
    maxLevel: 6,
    skill: 'Comprehension & Creative Speaking',
    description: 'Teacher narrates an illustrated mini-adventure; child taps choices to steer the story and speak the hero’s lines!',
    chapters: [
      {
        scene: 'A little puppy finds a glowing golden key in the garden!',
        prompt: 'Where should the puppy go next?',
        choices: [
          { id: 'castle', label: 'Open the Magic Castle', emoji: '🏰', outcome: 'Inside the castle, a friendly dragon offers rainbow cupcakes!' },
          { id: 'rocket', label: 'Fly the Space Rocket', emoji: '🚀', outcome: 'Whoosh! The puppy blasts off to Cheese Moon!' },
          { id: 'boat', label: 'Sail the Pirate Boat', emoji: '⛵', outcome: 'Ahoy! The puppy meets a singing dolphin in the ocean!' }
        ]
      },
      {
        scene: 'Oh no! A silly penguin lost his shiny red hat in the wind!',
        prompt: 'What should our hero give the penguin?',
        choices: [
          { id: 'crown', label: 'A Golden Crown', emoji: '👑', outcome: 'Now he is King Penguin! Everyone bows and claps!' },
          { id: 'umbrella', label: 'A Rainbow Umbrella', emoji: '☂️', outcome: 'Woohoo! The penguin floats like a happy balloon!' },
          { id: 'scarf', label: 'A Warm Purple Scarf', emoji: '🧣', outcome: 'So cozy! The penguin does a happy ice dance!' }
        ]
      }
    ]
  },
  {
    id: 'balloon-pop',
    name: 'Balloon Pop Speed Rush',
    emoji: '🎈',
    minLevel: 1,
    maxLevel: 6,
    skill: 'Fast Listening & Word Recognition',
    description: 'Colorful balloons float up with pictures and words — pop the exact one teacher calls before the timer runs out!',
    sets: [
      [
        { id: 'sun', word: 'Sun', emoji: '☀️', color: '#F59E0B' },
        { id: 'star', word: 'Star', emoji: '⭐', color: '#8B5CF6' },
        { id: 'cloud', word: 'Cloud', emoji: '☁️', color: '#38BDF8' },
        { id: 'rainbow', word: 'Rainbow', emoji: '🌈', color: '#EC4899' },
        { id: 'moon', word: 'Moon', emoji: '🌙', color: '#6366F1' },
        { id: 'rain', word: 'Rain', emoji: '🌧️', color: '#0EA5E9' }
      ],
      [
        { id: 'car', word: 'Car', emoji: '🚗', color: '#EF4444' },
        { id: 'bus', word: 'Bus', emoji: '🚌', color: '#F59E0B' },
        { id: 'train', word: 'Train', emoji: '🚂', color: '#10B981' },
        { id: 'plane', word: 'Airplane', emoji: '✈️', color: '#3B82F6' },
        { id: 'bike', word: 'Bicycle', emoji: '🚲', color: '#EC4899' },
        { id: 'ship', word: 'Ship', emoji: '🚢', color: '#6366F1' }
      ]
    ]
  },
  {
    id: 'sentence-train',
    name: 'Sentence Express Train',
    emoji: '🚂',
    minLevel: 2,
    maxLevel: 6,
    skill: 'Sentence Building & Grammar',
    description: 'Tap train cars in the right order to build complete English sentences, then read the train aloud to make it choo-choo!',
    puzzles: [
      { level: 2, answer: ['I', 'like', 'red', 'apples'], emoji: '🍎' },
      { level: 2, answer: ['The', 'big', 'dog', 'can', 'jump'], emoji: '🐶' },
      { level: 3, answer: ['She', 'is', 'eating', 'sweet', 'ice cream'], emoji: '🍦' },
      { level: 4, answer: ['We', 'are', 'going', 'to', 'the', 'zoo'], emoji: '🦁' },
      { level: 5, answer: ['Yesterday', 'I', 'saw', 'a', 'tall', 'giraffe'], emoji: '🦒' }
    ]
  },
  {
    id: 'phonics-detective',
    name: 'Phonics Sound Detective',
    emoji: '🔎',
    minLevel: 1,
    maxLevel: 4,
    skill: 'Phonics & Pronunciation',
    description: 'Listen carefully to the starting phonics sound (/s/, /b/, /ch/, /sh/) and tap the matching picture clue!',
    rounds: [
      { sound: '/s/ "sss"', target: 'Snake', options: [{ word: 'Snake', emoji: '🐍' }, { word: 'Bear', emoji: '🐻' }, { word: 'Duck', emoji: '🦆' }] },
      { sound: '/b/ "buh"', target: 'Butterfly', options: [{ word: 'Cat', emoji: '🐱' }, { word: 'Butterfly', emoji: '🦋' }, { word: 'Fish', emoji: '🐟' }] },
      { sound: '/sh/ "shhh"', target: 'Shark', options: [{ word: 'Shark', emoji: '🦈' }, { word: 'Tiger', emoji: '🐯' }, { word: 'Frog', emoji: '🐸' }] },
      { sound: '/ch/ "chuh"', target: 'Cheese', options: [{ word: 'Apple', emoji: '🍎' }, { word: 'Cheese', emoji: '🧀' }, { word: 'Grape', emoji: '🍇' }] }
    ]
  },
  {
    id: 'mini-roleplay',
    name: 'VIP Mini-Theater Roleplay',
    emoji: '🎭',
    minLevel: 2,
    maxLevel: 6,
    skill: 'Real-Life Conversational Fluency',
    description: 'Step into a real-world scene (Ice Cream Shop, Toy Store, Zoo Guide) and act out a real conversation with teacher!',
    scenarios: [
      { id: 'icecream-shop', title: 'Sunny Ice Cream Shop', emoji: '🍨', teacherRole: 'Silly Ice Cream Shopkeeper', studentRole: 'VIP Customer', props: ['🍓 Strawberry', '🍫 Chocolate', '🥭 Mango', '🧁 Sprinkles'], starter: 'Welcome to Sunny Scoops! What flavor would you like today?' },
      { id: 'toy-store', title: 'Magic Toy Emporium', emoji: '🧸', teacherRole: 'Toy Inventor', studentRole: 'Young Explorer', props: ['🤖 Robot', '🦕 Dinosaur', '🎸 Guitar', '🛸 UFO'], starter: 'Hello shopper! Which awesome toy do you want to try?' },
      { id: 'zoo-ticket', title: 'Safari Ticket Booth', emoji: '🎟️', teacherRole: 'Safari Ranger', studentRole: 'VIP Visitor', props: ['🦁 Lions', '🐼 Pandas', '🐬 Dolphins', '🦒 Giraffes'], starter: 'Welcome to BrightSpeak Safari! Which animals do you want to visit first?' }
    ]
  },
  {
    id: 'boss-quiz',
    name: 'Crown Boss Review Show',
    emoji: '👑',
    minLevel: 1,
    maxLevel: 6,
    skill: 'Spaced-Repetition Mastery',
    description: 'Quiz-show showdown reviewing past tricky words & weak vocabulary to win the Golden Crown trophy!',
    defaultQuestions: [
      { q: 'Which animal has the longest neck?', answer: 'Giraffe', options: [{ word: 'Giraffe', emoji: '🦒' }, { word: 'Penguin', emoji: '🐧' }, { word: 'Frog', emoji: '🐸' }] },
      { q: 'What do you say when someone gives you a gift?', answer: 'Thank you!', options: [{ word: 'Thank you!', emoji: '🙏' }, { word: 'Good night!', emoji: '🌙' }, { word: 'Watch out!', emoji: '⚠️' }] },
      { q: 'Which one can fly in the sky?', answer: 'Airplane', options: [{ word: 'Train', emoji: '🚂' }, { word: 'Airplane', emoji: '✈️' }, { word: 'Ship', emoji: '🚢' }] }
    ]
  }
];

function getGameMode(id) {
  return GAME_MODES.find((g) => g.id === id) || GAME_MODES[0];
}

/**
 * Generates a daily 3-4 activity lesson plan (or Day-1 Placement Plan)
 */
function buildDailyLessonPlan(student, durationMin = 15) {
  const level = Math.max(1, Math.min(6, Number(student.level) || 1));
  const isPlacement = !student.placement_done;
  const activityCount = durationMin >= 18 ? 4 : 3;

  if (isPlacement) {
    return {
      isPlacement: true,
      title: 'Day 1 VIP Welcome & Fun Level Check',
      estimatedMin: durationMin,
      steps: [
        { step: 1, gameId: 'safari-ispy', name: 'Warm-up Safari I-Spy', goal: 'Test basic animal listening & simple words (Level 1-2)', rounds: 3 },
        { step: 2, gameId: 'feed-bobo', name: 'Bobo Snack Challenge', goal: 'Test polite phrases & food vocabulary (Level 2-3)', rounds: 3 },
        { step: 3, gameId: 'magic-wheel', name: 'Action & Speaking Check', goal: 'Evaluate speaking confidence & sentence length (Level 1-6)', rounds: 2 },
        { step: 4, gameId: 'mini-roleplay', name: 'Mini Conversation Check', goal: 'Measure conversational fluency for higher placement', rounds: 2 }
      ].slice(0, activityCount)
    };
  }

  // Filter eligible games for student's current level
  const eligible = GAME_MODES.filter((g) => level >= g.minLevel && level <= g.maxLevel);
  // Shuffle eligible games
  const shuffled = eligible.slice().sort(() => Math.random() - 0.5);
  const weakWords = (() => {
    try { return JSON.parse(student.weak_words_json || '[]'); } catch (_) { return []; }
  })();

  const picked = [];
  // Always open with an active visual/listening game
  const opener = shuffled.find((g) => ['safari-ispy', 'feed-bobo', 'balloon-pop', 'phonics-detective'].includes(g.id)) || shuffled[0];
  picked.push(opener);

  for (const g of shuffled) {
    if (picked.length >= activityCount - (weakWords.length > 0 ? 1 : 0)) break;
    if (picked.some((p) => p.id === g.id)) continue;
    if (g.id === 'boss-quiz') continue;
    picked.push(g);
  }

  if (weakWords.length > 0 && picked.length < activityCount) {
    picked.push(getGameMode('boss-quiz'));
  }
  while (picked.length < activityCount && shuffled.length > picked.length) {
    const next = shuffled.find((g) => !picked.some((p) => p.id === g.id));
    if (!next) break;
    picked.push(next);
  }

  return {
    isPlacement: false,
    title: `Level ${level} Daily VIP Adventure`,
    estimatedMin: durationMin,
    focusWeakWords: weakWords.slice(0, 4),
    steps: picked.map((g, idx) => ({
      step: idx + 1,
      gameId: g.id,
      name: g.name,
      emoji: g.emoji,
      skill: g.skill,
      goal: g.description,
      rounds: idx === 0 ? 3 : 3
    }))
  };
}

module.exports = {
  GAME_MODES,
  getGameMode,
  buildDailyLessonPlan
};
