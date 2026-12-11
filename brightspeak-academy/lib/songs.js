'use strict';

/**
 * BrightSpeak Age & Level-Matched Sing-Along Song Library
 * - Covers Warmup Songs, Topic Songs (ABC, Phonics, Numbers, Animals, Weather, Space),
 *   and Mandatory Age/Level-Appropriate GOODBYE SONGS for the end of EVERY class!
 * - Each song includes Web Audio melody note sequences (note, beats) + synchronized karaoke lyrics + TPR actions!
 */

const SONGS = [
  // ── LEVEL 1–2 (Ages 3–6 / Starter) ────────────────────────────────────────
  {
    id: 'abc-rainbow',
    title: 'The Rainbow ABC Song',
    emoji: '🔤',
    phase: 'topic',
    minLevel: 1,
    maxLevel: 2,
    minAge: 3,
    maxAge: 7,
    bpm: 112,
    skill: 'Alphabet & Letter Sounds',
    lines: [
      { text: 'A - B - C - D - E - F - G!', action: '👏 Clap on every letter!', notes: ['C4', 'C4', 'G4', 'G4', 'A4', 'A4', 'G4'] },
      { text: 'H - I - J - K - L - M - N - O - P!', action: '🙌 Wave both hands high!', notes: ['F4', 'F4', 'E4', 'E4', 'D4', 'D4', 'C4'] },
      { text: 'Q - R - S ... T - U - V!', action: '🌟 Point to the stars!', notes: ['G4', 'G4', 'F4', 'F4', 'E4', 'E4', 'D4'] },
      { text: 'W - X ... Y and Z!', action: '🕺 Do a happy wiggle!', notes: ['G4', 'G4', 'F4', 'F4', 'E4', 'E4', 'D4'] },
      { text: 'Now I know my A - B - Cs!', action: '🎉 Shout YEAH!', notes: ['C4', 'C4', 'G4', 'G4', 'A4', 'A4', 'G4'] },
      { text: 'Next time won’t you sing with me!', action: '💖 Give Teacher a big smile!', notes: ['F4', 'F4', 'E4', 'E4', 'D4', 'D4', 'C4'] }
    ]
  },
  {
    id: 'hello-sunshine',
    title: 'Hello Sunshine! Warm-Up Song',
    emoji: '☀️',
    phase: 'warmup',
    minLevel: 1,
    maxLevel: 3,
    minAge: 3,
    maxAge: 8,
    bpm: 118,
    skill: 'Greetings & Feelings',
    lines: [
      { text: 'Hello, hello! How are you today?', action: '👋 Wave hello to Teacher!', notes: ['C4', 'E4', 'G4', 'G4', 'A4', 'G4'] },
      { text: 'I am happy, hip-hip hooray!', action: '😄 Show your biggest smile!', notes: ['F4', 'E4', 'D4', 'D4', 'E4', 'C4'] },
      { text: 'Clap your hands! One, two, three!', action: '👏 Clap 3 times fast!', notes: ['C4', 'E4', 'G4', 'C5', 'A4', 'G4'] },
      { text: 'Ready for English? Yes, sir-ee!', action: '👍 Show two thumbs up!', notes: ['F4', 'E4', 'D4', 'G4', 'C4'] }
    ]
  },
  {
    id: 'head-shoulders',
    title: 'Head, Shoulders, Knees & Toes',
    emoji: '🤸',
    phase: 'topic',
    minLevel: 1,
    maxLevel: 2,
    minAge: 3,
    maxAge: 7,
    bpm: 120,
    skill: 'Body Parts & TPR Movement',
    lines: [
      { text: 'Head, shoulders, knees and toes, knees and toes!', action: '👆 Touch head → shoulders → knees → toes!', notes: ['C4', 'E4', 'G4', 'G4', 'A4', 'G4', 'E4', 'C4'] },
      { text: 'Head, shoulders, knees and toes, knees and toes!', action: '⚡ A little bit faster!', notes: ['C4', 'E4', 'G4', 'G4', 'A4', 'G4', 'E4', 'C4'] },
      { text: 'Eyes and ears and mouth and nose!', action: '👀 Point to your face!', notes: ['F4', 'F4', 'E4', 'E4', 'D4', 'D4', 'G4'] },
      { text: 'Head, shoulders, knees and toes, knees and toes!', action: '🎉 Jump up at the end!', notes: ['C4', 'E4', 'G4', 'A4', 'G4', 'C5'] }
    ]
  },
  {
    id: 'counting-rocket',
    title: 'Blast-Off Counting Rocket (1 to 10)',
    emoji: '🚀',
    phase: 'topic',
    minLevel: 1,
    maxLevel: 2,
    minAge: 3,
    maxAge: 7,
    bpm: 116,
    skill: 'Numbers 1–10 & Finger Counting',
    lines: [
      { text: 'One, two, three — put your helmet on!', action: '👩‍🚀 Show 1-2-3 fingers!', notes: ['C4', 'D4', 'E4', 'C4', 'E4', 'G4'] },
      { text: 'Four, five, six — buckle up so strong!', action: '✋ Show 4-5-6 fingers!', notes: ['F4', 'G4', 'A4', 'F4', 'G4', 'E4'] },
      { text: 'Seven, eight, nine — start the engine roar!', action: '🔥 Wiggle like a rocket!', notes: ['G4', 'A4', 'B4', 'C5', 'G4', 'E4'] },
      { text: 'TEN! Nine, eight... BLAST OFF to the stars!', action: '🚀 Jump sky high!', notes: ['C5', 'B4', 'A4', 'G4', 'C5'] }
    ]
  },
  {
    id: 'animal-parade',
    title: 'Safari Animal Sounds Parade',
    emoji: '🦁',
    phase: 'topic',
    minLevel: 1,
    maxLevel: 3,
    minAge: 3,
    maxAge: 8,
    bpm: 118,
    skill: 'Animals & Action Verbs',
    lines: [
      { text: 'The big gold lion says ROAR, ROAR, ROAR!', action: '🦁 Make giant lion claws!', notes: ['G4', 'G4', 'G4', 'D4', 'E4', 'E4', 'D4'] },
      { text: 'The cheeky monkey jumps across the floor!', action: '🐒 Hop like a monkey!', notes: ['B4', 'B4', 'A4', 'A4', 'G4'] },
      { text: 'The little green frog goes RIBBIT, HOP!', action: '🐸 Leap up high!', notes: ['G4', 'G4', 'G4', 'D4', 'E4', 'E4', 'D4'] },
      { text: 'Dance with the animals — never stop!', action: '💃 Spin around once!', notes: ['B4', 'B4', 'A4', 'A4', 'G4'] }
    ]
  },
  {
    id: 'goodbye-butterfly',
    title: 'Bye-Bye Butterfly! (Goodbye Song · Starter)',
    emoji: '🦋',
    phase: 'goodbye',
    minLevel: 1,
    maxLevel: 2,
    minAge: 3,
    maxAge: 7,
    bpm: 108,
    skill: 'Polite Farewells & Celebration',
    lines: [
      { text: 'Bye-bye, bye-bye! Wave your hands up high!', action: '👋 Wave big like butterfly wings!', notes: ['C4', 'E4', 'G4', 'G4', 'A4', 'G4', 'E4'] },
      { text: 'You were a superstar in the bright blue sky!', action: '⭐ Make a star with your hands!', notes: ['F4', 'E4', 'D4', 'E4', 'F4', 'G4'] },
      { text: 'Thank you, Teacher! See you really soon!', action: '🙏 Give a sweet thank-you wave!', notes: ['C4', 'E4', 'G4', 'C5', 'A4', 'G4'] },
      { text: 'Bye-bye butterfly — have a happy afternoon!', action: '🦋 Blow a goodbye kiss / wave!', notes: ['F4', 'E4', 'D4', 'D4', 'C4'] }
    ]
  },

  // ── LEVEL 3–4 (Ages 6–9 / Explorer) ───────────────────────────────────────
  {
    id: 'phonics-beatbox',
    title: 'Phonics Rhythm Beatbox Rap',
    emoji: '🎧',
    phase: 'topic',
    minLevel: 2,
    maxLevel: 4,
    minAge: 5,
    maxAge: 10,
    bpm: 126,
    skill: 'Phonics Blends (SH, CH, TH, PH)',
    lines: [
      { text: 'SH says shhh — like SHARK and SHELL!', action: '🦈 Swim like a shark!', notes: ['C4', 'C4', 'G4', 'G4', 'F4', 'E4', 'C4'] },
      { text: 'CH says chuh — like CHEESE and CHAIR!', action: '🧀 Pretend to munch cheese!', notes: ['D4', 'D4', 'A4', 'A4', 'G4', 'F4', 'D4'] },
      { text: 'TH says thhh — like THINK and THREE!', action: '🤔 Tap your thinking cap!', notes: ['E4', 'E4', 'B4', 'B4', 'A4', 'G4', 'E4'] },
      { text: 'We rock the phonics beat — listen to me!', action: '🎤 Drop the imaginary mic!', notes: ['C5', 'G4', 'A4', 'G4', 'C5'] }
    ]
  },
  {
    id: 'days-week-boogie',
    title: '7 Days of the Week Boogie',
    emoji: '📅',
    phase: 'topic',
    minLevel: 2,
    maxLevel: 4,
    minAge: 5,
    maxAge: 10,
    bpm: 122,
    skill: 'Days of the Week & Routine',
    lines: [
      { text: 'Monday, Tuesday — wake up and shine!', action: '☀️ Stretch your arms wide!', notes: ['C4', 'E4', 'G4', 'A4', 'G4', 'E4'] },
      { text: 'Wednesday, Thursday — learning feels fine!', action: '📖 Pretend to flip a magic book!', notes: ['F4', 'A4', 'G4', 'F4', 'E4', 'D4'] },
      { text: 'Friday is fun day — hip-hip hooray!', action: '🎉 Fist pump twice!', notes: ['C4', 'E4', 'G4', 'C5', 'B4', 'A4'] },
      { text: 'Saturday and Sunday — time to go play!', action: '🕺 Freestyle dance move!', notes: ['G4', 'F4', 'E4', 'D4', 'C4'] }
    ]
  },
  {
    id: 'weather-groove',
    title: 'Sunny, Rainy, Snowy Groove',
    emoji: '🌈',
    phase: 'topic',
    minLevel: 2,
    maxLevel: 4,
    minAge: 5,
    maxAge: 10,
    bpm: 118,
    skill: 'Weather & Seasons Adjectives',
    lines: [
      { text: 'When it is SUNNY, put sunglasses on!', action: '😎 Make cool glasses with fingers!', notes: ['G4', 'E4', 'C4', 'D4', 'E4', 'G4'] },
      { text: 'When it is RAINY, open umbrellas strong!', action: '☂️ Hold up an invisible umbrella!', notes: ['A4', 'F4', 'D4', 'E4', 'F4', 'A4'] },
      { text: 'When it is WINDY, sway like a tree!', action: '🌬️ Sway left and right!', notes: ['G4', 'G4', 'F4', 'E4', 'D4', 'G4'] },
      { text: 'Look up for a RAINBOW — bright and free!', action: '🌈 Paint an arch in the air!', notes: ['C4', 'E4', 'G4', 'C5'] }
    ]
  },
  {
    id: 'goodbye-highfive',
    title: 'High-Five Goodbye! (Goodbye Song · Explorer)',
    emoji: '🙌',
    phase: 'goodbye',
    minLevel: 3,
    maxLevel: 4,
    minAge: 6,
    maxAge: 10,
    bpm: 120,
    skill: 'Reflection & Enthusiastic Farewell',
    lines: [
      { text: 'High-five to the camera! We crushed it today!', action: '✋ Give the screen a giant high-five!', notes: ['C4', 'E4', 'G4', 'C5', 'G4', 'E4'] },
      { text: 'New words, new games, and so much to say!', action: '💬 Point proudly to yourself!', notes: ['F4', 'A4', 'G4', 'F4', 'E4', 'D4'] },
      { text: 'Keep practicing English, keep shining bright!', action: '✨ Twinkle fingers like stars!', notes: ['E4', 'G4', 'A4', 'B4', 'C5', 'G4'] },
      { text: 'See you next class — goodbye and goodnight!', action: '👋 Peace sign & wave!', notes: ['A4', 'G4', 'F4', 'E4', 'C4'] }
    ]
  },

  // ── LEVEL 5–6 (Ages 9–12+ / Achiever & Genius) ────────────────────────────
  {
    id: 'space-discovery-anthem',
    title: 'Cosmic Discovery Anthem',
    emoji: '🌌',
    phase: 'topic',
    minLevel: 4,
    maxLevel: 6,
    minAge: 8,
    maxAge: 15,
    bpm: 128,
    skill: 'STEM Vocabulary & Future Tense',
    lines: [
      { text: 'We will launch beyond the gravity of Earth tonight!', action: '🚀 Salute like a mission commander!', notes: ['C4', 'G4', 'A4', 'G4', 'E4', 'G4', 'C5'] },
      { text: 'Past the rings of Saturn shining crystal bright!', action: '🪐 Draw Saturn’s rings in the air!', notes: ['D5', 'C5', 'A4', 'G4', 'F4', 'E4', 'D4'] },
      { text: 'Curious minds ask WHY and HOW the galaxies spin!', action: '🔭 Look through an imaginary telescope!', notes: ['E4', 'G4', 'A4', 'C5', 'B4', 'A4', 'G4'] },
      { text: 'With English as our compass, our adventures begin!', action: '🌟 Pump your fist in victory!', notes: ['F4', 'G4', 'A4', 'B4', 'C5'] }
    ]
  },
  {
    id: 'storyteller-rap',
    title: 'Past-to-Future Storyteller Groove',
    emoji: '🎙️',
    phase: 'topic',
    minLevel: 4,
    maxLevel: 6,
    minAge: 8,
    maxAge: 15,
    bpm: 124,
    skill: 'Tenses & Expressive Storytelling',
    lines: [
      { text: 'Yesterday I TRAVELED across a golden sea!', action: '⛵ Mime steering a captain’s wheel!', notes: ['C4', 'E4', 'G4', 'G4', 'A4', 'G4'] },
      { text: 'Today I am LEARNING new vocabulary!', action: '🧠 Tap your temple proudly!', notes: ['F4', 'F4', 'E4', 'E4', 'D4', 'C4'] },
      { text: 'Tomorrow I WILL SPEAK with confidence and pride!', action: '🎙️ Hold up your rockstar mic!', notes: ['G4', 'A4', 'B4', 'C5', 'A4', 'G4'] },
      { text: 'Every word’s a superpower right here inside!', action: '⚡ Strike a superhero pose!', notes: ['F4', 'E4', 'D4', 'G4', 'C5'] }
    ]
  },
  {
    id: 'goodbye-next-adventure',
    title: 'See You on the Next Adventure! (Goodbye · Achiever)',
    emoji: '🚀',
    phase: 'goodbye',
    minLevel: 5,
    maxLevel: 6,
    minAge: 9,
    maxAge: 15,
    bpm: 122,
    skill: 'Confident Fluency & Closing',
    lines: [
      { text: 'Mission accomplished — another level unlocked!', action: '🏆 Raise both arms like a champion!', notes: ['C4', 'G4', 'E4', 'G4', 'C5', 'B4'] },
      { text: 'Ideas shared, debates won, and fluency rocked!', action: '🔥 Double thumbs up!', notes: ['A4', 'G4', 'F4', 'E4', 'D4', 'G4'] },
      { text: 'Stay curious out there until we meet again!', action: '🧭 Salute Teacher!', notes: ['E4', 'G4', 'A4', 'C5', 'D5', 'C5'] },
      { text: 'See you next adventure, my brilliant English friend!', action: '👋 Cool wave & smile!', notes: ['B4', 'A4', 'G4', 'E4', 'C4'] }
    ]
  }
];

function getSong(id) {
  return SONGS.find((s) => s.id === id) || SONGS[0];
}

/**
 * Picks the exact age & level appropriate Goodbye Song for the end of EVERY class!
 */
function pickGoodbyeSong(level = 1, age = 7) {
  const lv = Math.max(1, Math.min(6, Number(level) || 1));
  const goodbyes = SONGS.filter((s) => s.phase === 'goodbye');
  const exact = goodbyes.find((s) => lv >= s.minLevel && lv <= s.maxLevel);
  if (exact) return exact;
  if (age <= 6) return getSong('goodbye-butterfly');
  if (age <= 9) return getSong('goodbye-highfive');
  return getSong('goodbye-next-adventure');
}

/**
 * Picks an age & level appropriate Topic / Warmup Song
 */
function pickTopicSong(level = 1, age = 7, excludeIds = []) {
  const lv = Math.max(1, Math.min(6, Number(level) || 1));
  const ex = new Set(excludeIds || []);
  let pool = SONGS.filter((s) => s.phase !== 'goodbye' && !ex.has(s.id) && lv >= s.minLevel && lv <= s.maxLevel);
  if (!pool.length) pool = SONGS.filter((s) => s.phase !== 'goodbye' && !ex.has(s.id));
  if (!pool.length) pool = SONGS.filter((s) => s.phase !== 'goodbye');
  return pool[Math.floor(Math.random() * pool.length)];
}

module.exports = {
  SONGS,
  getSong,
  pickGoodbyeSong,
  pickTopicSong
};
