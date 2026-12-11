#!/usr/bin/env node
'use strict';
/**
 * Seeds the curriculum Video Theater library (Lv.0–6) through the Video Factory.
 * Narration = Edge-TTS (light API call); rendering is offloaded to an Agent Hub worker by
 * generateFactoryLessonVideo — nothing heavy runs on homelab.
 *
 *   node scripts/seed-video-lessons.js            # create every clip that doesn't exist yet
 *   node scripts/seed-video-lessons.js --list     # show which clips exist
 *   node scripts/seed-video-lessons.js --only "Colors All Around"
 *
 * Run it from the LIVE app dir (/home/dev/projects/brightspeak-academy) so it writes to the live DB.
 */
const { getDb } = require('../lib/db');
const videoLessons = require('../lib/video-lessons');

const C = {
  navy: ['#0f172a', '#38bdf8'], plum: ['#2e1065', '#f472b6'], forest: ['#052e16', '#4ade80'],
  ocean: ['#082f49', '#22d3ee'], sun: ['#422006', '#facc15'], berry: ['#4a044e', '#e879f9'], slate: ['#1e293b', '#fb923c']
};
function scene(color, emoji, heading, caption, narration, teacherExplain, question, expectedAnswer, vocab) {
  const [bgColor, accentColor] = C[color];
  return { bgColor, accentColor, emoji, heading, caption, narration, teacherExplain, question, expectedAnswer, vocab };
}

const CURRICULUM = [
  // ── Starter Lv.0 (Thai kids 3–6 meeting English for the first time: one word per scene, slow voice) ──
  {
    title: 'Colors All Around', topic: 'Colors', minLevel: 0, maxLevel: 1, thumbnailEmoji: '🎨',
    scenes: [
      scene('plum', '🍎', 'Red', 'An apple is red.', 'Red. Red. The apple is red.', 'This is RED — สีแดง. The apple is red!', 'Can you say "red"?', 'red', ['red', 'apple']),
      scene('ocean', '🐳', 'Blue', 'The whale is blue.', 'Blue. Blue. The whale is blue.', 'This is BLUE — สีน้ำเงิน. The whale is blue!', 'Can you say "blue"?', 'blue', ['blue', 'whale']),
      scene('sun', '🌞', 'Yellow', 'The sun is yellow.', 'Yellow. Yellow. The sun is yellow.', 'This is YELLOW — สีเหลือง. The sun is yellow!', 'Can you say "yellow"?', 'yellow', ['yellow', 'sun']),
      scene('forest', '🐸', 'Green', 'The frog is green.', 'Green. Green. The frog is green.', 'This is GREEN — สีเขียว. The frog is green!', 'Can you say "green"?', 'green', ['green', 'frog']),
      scene('navy', '🌈', 'Red, blue, yellow, green!', 'Point to a color near you!', 'Red, blue, yellow, green. Can you find a color in your room?', 'Look around your room. Point to something RED!', 'What color is it?', 'red', ['red', 'blue', 'yellow', 'green'])
    ]
  },
  {
    title: 'Count with Me: 1 to 5', topic: 'Numbers', minLevel: 0, maxLevel: 1, thumbnailEmoji: '🔢',
    scenes: [
      scene('sun', '⭐', 'One', 'One star.', 'One. One star.', 'ONE — หนึ่ง. Show me one finger!', 'How many stars?', 'one', ['one']),
      scene('ocean', '🐟🐟', 'Two', 'Two fish.', 'One, two. Two fish.', 'TWO — สอง. Show me two fingers!', 'How many fish?', 'two', ['two']),
      scene('forest', '🌳🌳\n🌳', 'Three', 'Three trees.', 'One, two, three. Three trees.', 'THREE — สาม. Count with me: one, two, three!', 'How many trees?', 'three', ['three']),
      scene('plum', '🎈🎈\n🎈🎈', 'Four', 'Four balloons.', 'One, two, three, four. Four balloons.', 'FOUR — สี่. Count the balloons with your finger!', 'How many balloons?', 'four', ['four']),
      scene('slate', '🖐️', 'Five', 'Five fingers!', 'One, two, three, four, five. Five fingers! High five!', 'FIVE — ห้า. Give me a high five!', 'How many fingers on your hand?', 'five', ['five', 'high five'])
    ]
  },
  {
    title: 'Hello, Animals!', topic: 'Animals', minLevel: 0, maxLevel: 1, thumbnailEmoji: '🐶',
    scenes: [
      scene('slate', '🐶', 'Dog', 'Woof woof!', 'Dog. The dog says woof woof!', 'DOG — หมา. The dog says "woof woof"!', 'What does the dog say?', 'woof woof', ['dog']),
      scene('plum', '🐱', 'Cat', 'Meow!', 'Cat. The cat says meow!', 'CAT — แมว. The cat says "meow"!', 'Can you say "cat"?', 'cat', ['cat']),
      scene('ocean', '🐦', 'Bird', 'Tweet tweet!', 'Bird. The bird can fly. Tweet tweet!', 'BIRD — นก. Flap your arms like a bird!', 'Can you say "bird"?', 'bird', ['bird', 'fly']),
      scene('navy', '🐟', 'Fish', 'Swim, swim!', 'Fish. The fish can swim.', 'FISH — ปลา. Move your hand like a fish swimming!', 'Can you say "fish"?', 'fish', ['fish', 'swim']),
      scene('forest', '🐶🐱\n🐦🐟', 'Dog, cat, bird, fish!', 'Which one do you like?', 'Dog, cat, bird, fish. Which animal do you like?', 'Which animal do you like best? Say "I like ..."', 'Which animal do you like?', 'I like dogs', ['dog', 'cat', 'bird', 'fish'])
    ]
  },
  {
    title: 'Yummy Fruits', topic: 'Food', minLevel: 0, maxLevel: 1, thumbnailEmoji: '🍌',
    scenes: [
      scene('plum', '🍎', 'Apple', 'A red apple.', 'Apple. A red apple. Yum!', 'APPLE — แอปเปิ้ล. Pretend to bite an apple!', 'Can you say "apple"?', 'apple', ['apple']),
      scene('sun', '🍌', 'Banana', 'A yellow banana.', 'Banana. A yellow banana. Yum!', 'BANANA — กล้วย. Peel the banana with your hands!', 'Can you say "banana"?', 'banana', ['banana']),
      scene('slate', '🍊', 'Orange', 'An orange orange!', 'Orange. An orange is orange!', 'ORANGE — ส้ม. It is a fruit AND a color!', 'Can you say "orange"?', 'orange', ['orange']),
      scene('berry', '🍇', 'Grapes', 'Purple grapes.', 'Grapes. Purple grapes. Yum yum!', 'GRAPES — องุ่น. Count the grapes with me!', 'Can you say "grapes"?', 'grapes', ['grapes']),
      scene('forest', '🍎🍌\n🍊🍇', 'I like bananas!', 'What fruit do you like?', 'Apple, banana, orange, grapes. I like bananas! What do you like?', 'Say "I like ..." with your favourite fruit!', 'What fruit do you like?', 'I like apples', ['I like', 'fruit'])
    ]
  },

  // ── Lv.1–2: short sentences ──
  {
    title: 'Head, Hands and Feet', topic: 'My Body', minLevel: 1, maxLevel: 2, thumbnailEmoji: '🧍',
    scenes: [
      scene('navy', '🙂', 'This is my head.', 'Touch your head!', 'This is my head. Touch your head!', 'HEAD — หัว. Touch your head!', 'Where is your head?', 'This is my head', ['head']),
      scene('sun', '👀', 'These are my eyes.', 'Blink, blink!', 'These are my eyes. I can see with my eyes. Blink, blink!', 'EYES — ตา. We SEE with our eyes!', 'What do you see with?', 'eyes', ['eyes', 'see']),
      scene('plum', '👐', 'These are my hands.', 'Clap, clap!', 'These are my hands. Clap your hands! Clap, clap!', 'HANDS — มือ. Clap your hands two times!', 'Can you clap your hands?', 'clap', ['hands', 'clap']),
      scene('forest', '🦶', 'These are my feet.', 'Stamp, stamp!', 'These are my feet. Stamp your feet! Stamp, stamp!', 'FEET — เท้า. Stamp your feet!', 'Can you stamp your feet?', 'stamp', ['feet', 'stamp']),
      scene('slate', '🧍', 'Head, eyes, hands, feet!', 'Touch and say!', 'Head, eyes, hands, feet. Touch and say with your teacher!', 'Let us play: I say a body word, you touch it!', 'Touch your ... feet!', 'feet', ['head', 'eyes', 'hands', 'feet'])
    ]
  },
  {
    title: 'What Is the Weather Today?', topic: 'Weather', minLevel: 1, maxLevel: 3, thumbnailEmoji: '🌦️',
    scenes: [
      scene('sun', '☀️', 'It is sunny.', 'Wear a hat!', 'It is sunny today. The sun is hot. Wear a hat!', 'SUNNY — แดดออก. When it is sunny, we wear a hat.', 'What do you wear when it is sunny?', 'a hat', ['sunny', 'hot', 'hat']),
      scene('ocean', '🌧️', 'It is rainy.', 'Take an umbrella!', 'It is rainy today. Drip, drop! Take an umbrella!', 'RAINY — ฝนตก. We take an umbrella!', 'What do you take when it is rainy?', 'an umbrella', ['rainy', 'umbrella']),
      scene('navy', '☁️', 'It is cloudy.', 'Grey clouds in the sky.', 'It is cloudy today. I see big grey clouds.', 'CLOUDY — มีเมฆมาก. Can you see clouds outside now?', 'Is it cloudy now?', 'yes', ['cloudy', 'clouds']),
      scene('forest', '🌬️', 'It is windy.', 'Whoosh!', 'It is windy today. The trees go whoosh!', 'WINDY — ลมแรง. Wave your arms like trees in the wind!', 'What sound does the wind make?', 'whoosh', ['windy', 'wind']),
      scene('plum', '🌦️', 'What is the weather today?', 'Look out the window!', 'What is the weather today? Look out the window and tell your teacher!', 'Look outside. Say "It is ... today."', 'What is the weather today?', 'It is sunny', ['weather', 'today'])
    ]
  },

  // ── Lv.2–4: routines & sequencing ──
  {
    title: 'My Morning Routine', topic: 'Daily Routine', minLevel: 2, maxLevel: 4, thumbnailEmoji: '⏰',
    scenes: [
      scene('sun', '⏰', 'I wake up.', 'Good morning!', 'First, I wake up at seven o’clock. Good morning!', 'FIRST: wake up — ตื่นนอน. What time do YOU wake up?', 'What time do you wake up?', 'I wake up at seven', ['wake up', 'first']),
      scene('ocean', '🪥', 'I brush my teeth.', 'Brush, brush, brush!', 'Next, I brush my teeth. Brush, brush, brush!', 'NEXT: brush my teeth — แปรงฟัน. Show me how you brush!', 'What do you do next?', 'I brush my teeth', ['brush', 'teeth', 'next']),
      scene('forest', '🍳', 'I eat breakfast.', 'Eggs and rice!', 'Then, I eat breakfast. I eat eggs and rice.', 'THEN: eat breakfast — กินข้าวเช้า. What do you eat for breakfast?', 'What do you eat for breakfast?', 'I eat eggs', ['breakfast', 'then']),
      scene('plum', '🎒', 'I go to school.', 'Bye bye, Mom!', 'Finally, I go to school. Bye bye, Mom!', 'FINALLY: go to school — ไปโรงเรียน. How do you go to school?', 'How do you go to school?', 'by car', ['school', 'finally']),
      scene('navy', '1️⃣2️⃣\n3️⃣4️⃣', 'First, next, then, finally!', 'Tell your morning!', 'First, next, then, finally. Now tell your teacher about your morning!', 'Use FIRST, NEXT, THEN, FINALLY to tell me your morning!', 'What do you do first in the morning?', 'First, I wake up', ['first', 'next', 'then', 'finally'])
    ]
  },

  // ── Lv.3–5: science ──
  {
    title: 'How Does a Plant Grow?', topic: 'Plants & Science', minLevel: 3, maxLevel: 5, thumbnailEmoji: '🌱',
    scenes: [
      scene('slate', '🌰', 'It starts as a seed.', 'A tiny seed in the soil.', 'Every plant starts as a tiny seed. We put the seed in the soil.', 'SEED — เมล็ด. A big tree starts from a tiny seed!', 'Where do we put the seed?', 'in the soil', ['seed', 'soil']),
      scene('ocean', '💧', 'It needs water.', 'Rain helps it grow.', 'The seed needs water to grow. Rain gives the seed a drink.', 'Plants drink WATER through their roots.', 'What does a seed need?', 'water', ['water', 'roots']),
      scene('sun', '☀️', 'It needs sunlight.', 'Leaves love the sun.', 'The plant needs sunlight too. Its green leaves turn sunlight into food.', 'LEAVES use SUNLIGHT to make food for the plant.', 'What do leaves need?', 'sunlight', ['sunlight', 'leaves']),
      scene('forest', '🌸', 'It grows a flower.', 'From seed to flower!', 'Day by day, the plant grows taller. Then it grows a beautiful flower.', 'Seed, then sprout, then plant, then flower!', 'What grows at the end?', 'a flower', ['grow', 'flower', 'taller']),
      scene('navy', '🌱', 'Seed, water, sun, flower!', 'Explain it to your teacher!', 'A seed needs water and sunlight to grow into a flower. Can you explain it to your teacher?', 'Can you tell me the plant story in 3 steps?', 'What does a plant need to grow?', 'water and sunlight', ['seed', 'water', 'sunlight', 'flower'])
    ]
  },
  {
    title: 'Our Planet Earth', topic: 'Earth & Geography', minLevel: 4, maxLevel: 6, thumbnailEmoji: '🌍',
    scenes: [
      scene('ocean', '🌍', 'Earth is our home.', 'The blue planet.', 'Earth is our home. From space, it looks blue because oceans cover most of it.', 'Oceans cover about seventy percent of Earth — that is why it looks blue!', 'Why does Earth look blue?', 'because of the oceans', ['planet', 'ocean', 'cover']),
      scene('forest', '🗺️', 'Seven continents', 'Big pieces of land.', 'The land is divided into seven continents. We live in Asia, the biggest continent.', 'CONTINENT — ทวีป. Thailand is in Asia!', 'Which continent do you live on?', 'Asia', ['continent', 'Asia', 'land']),
      scene('slate', '🏔️', 'Mountains and rivers', 'Earth has many shapes.', 'Earth has tall mountains, long rivers and hot deserts. Mount Everest is the tallest mountain.', 'Mountains, rivers, deserts — Earth has many landforms.', 'What is the tallest mountain?', 'Mount Everest', ['mountain', 'river', 'desert']),
      scene('navy', '🔄', 'Earth spins.', 'Day and night.', 'Earth spins around once every day. When our side faces the Sun, it is day. When it faces away, it is night.', 'Earth SPINS — that is why we have day and night!', 'Why do we have day and night?', 'because Earth spins', ['spin', 'day', 'night']),
      scene('sun', '💚', 'Let us take care of Earth!', 'What can you do?', 'Earth is the only home we have. How can you help take care of it?', 'Tell me ONE thing you can do to help our planet.', 'How can you help Earth?', 'I can save water', ['take care', 'save', 'help'])
    ]
  },
  {
    title: 'Recycling Heroes', topic: 'Environment', minLevel: 5, maxLevel: 6, thumbnailEmoji: '♻️',
    scenes: [
      scene('slate', '🗑️', 'Where does rubbish go?', 'Too much waste!', 'Every day, people throw away a huge amount of rubbish. Much of it ends up in landfills or in the ocean.', 'LANDFILL — บ่อขยะ. A lot of rubbish ends up there for hundreds of years.', 'Where does a lot of rubbish end up?', 'in landfills', ['rubbish', 'landfill', 'waste']),
      scene('forest', '♻️', 'Reduce, reuse, recycle', 'The three Rs.', 'Heroes follow the three Rs: reduce, reuse and recycle.', 'Reduce = use less. Reuse = use again. Recycle = make into something new.', 'What are the three Rs?', 'reduce, reuse, recycle', ['reduce', 'reuse', 'recycle']),
      scene('ocean', '🧴', 'Plastic becomes new things.', 'Bottles into T-shirts!', 'Did you know? Recycled plastic bottles can be turned into T-shirts, bags and even playgrounds.', 'Recycled bottles can become clothes. Amazing, right?', 'What can plastic bottles become?', 'T-shirts', ['plastic', 'bottle', 'turn into']),
      scene('sun', '🦸', 'You can be a hero!', 'Small steps, big change.', 'If every child recycles one bottle a day, that is millions of bottles saved. Small steps make a big change.', 'Small steps make a BIG change.', 'What will you recycle this week?', 'I will recycle bottles', ['hero', 'change', 'save']),
      scene('navy', '💬', 'Your hero plan', 'Explain in full sentences.', 'Now tell your teacher your recycling hero plan. Use because in your answer!', 'Make a plan: "I will ... because ..."', 'Why is recycling important?', 'because it protects the ocean', ['because', 'important', 'protect'])
    ]
  }
];

async function main() {
  const conn = getDb();
  const argv = process.argv.slice(2);
  const existing = videoLessons.listVideoLessons(conn);
  const readyTitles = new Set(existing.filter((v) => v.status === 'ready' && v.hasFile).map((v) => v.title));
  if (argv.includes('--list')) {
    for (const c of CURRICULUM) console.log(`${readyTitles.has(c.title) ? '✅' : '⬜'} Lv.${c.minLevel}-${c.maxLevel}  ${c.title}`);
    return;
  }
  const onlyIdx = argv.indexOf('--only');
  const only = onlyIdx >= 0 ? argv[onlyIdx + 1] : null;
  const todo = CURRICULUM.filter((c) => (!only || c.title === only) && !readyTitles.has(c.title));
  // Drop stale failed/rendering rows for the clips we are about to (re)make
  for (const v of existing) {
    if (v.status !== 'ready' && todo.some((c) => c.title === v.title)) videoLessons.deleteVideoLesson(v.id, conn);
  }
  let ok = 0;
  for (const c of todo) {
    process.stdout.write(`🎬 ${c.title} (Lv.${c.minLevel}-${c.maxLevel}) ... `);
    try {
      const v = await videoLessons.generateFactoryLessonVideo({
        ...c, description: `BrightSpeak curriculum clip · ${c.topic} · ${c.scenes.length} pause-and-explain chapters`
      }, conn);
      ok += 1;
      console.log(`✅ ${v.id} ${v.durationSec}s`);
    } catch (err) {
      console.log(`❌ ${String(err.message || err).split('\n')[0].slice(0, 200)}`);
    }
  }
  console.log(`Done: ${ok}/${todo.length} created`);
}

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1); });
}

module.exports = { CURRICULUM };
