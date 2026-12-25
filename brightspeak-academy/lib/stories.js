'use strict';

/**
 * BrightSpeak VIP Academy — Interactive Storybooks Library (Monkey Stories Style)
 * 8 curated stories across Starter, Explorer, and Hero levels:
 *  - 5 illustrated pages per story (40 pages total)
 *  - 3–4 interactive animated hotspots per page with Web Audio SFX & spoken lines
 *  - 3 post-story comprehension mini-games (tap-vocab, story-quiz, fill-blank)
 *  - 8 unique collectible reward stickers
 */

const STORIES = [
  // ── 1. STARTER (Level 0–1) ─────────────────────────────────────────────────
  {
    id: 'bobo-banana-picnic',
    title: "Bobo's Banana Picnic",
    titleTh: 'ปิกนิกกล้วยหอมของโบโบ้',
    levelBand: 'starter',
    minLevel: 0,
    maxLevel: 1,
    coverEmoji: '🍌',
    themeColor: '#f59e0b',
    sceneStyle: 'meadow',
    voiceTeacherId: 'maya',
    summaryTh: 'ลิงน้อยโบโบ้จัดปิกนิกผลไม้ในทุ่งหญ้ากับเพื่อนสัตว์แสนน่ารัก',
    rewardSticker: {
      id: 'stk_bobo_banana',
      emoji: '🍌',
      name: 'มงกุฎกล้วยหอมของโบโบ้',
      enName: "Bobo's Golden Banana",
      rarity: 'rare',
      storyId: 'bobo-banana-picnic'
    },
    vocab: [
      { word: 'monkey', th: 'ลิง', emoji: '🐒' },
      { word: 'banana', th: 'กล้วย', emoji: '🍌' },
      { word: 'basket', th: 'ตะกร้า', emoji: '🧺' },
      { word: 'rabbit', th: 'กระต่าย', emoji: '🐰' },
      { word: 'sun', th: 'พระอาทิตย์', emoji: '☀️' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'meadow',
        skyMood: 'morning',
        text: 'Bobo the little monkey wakes up happy. Today is a sunny picnic day!',
        th: 'โบโบ้ลิงน้อยตื่นขึ้นมาอย่างมีความสุข วันนี้เป็นวันปิกนิกที่แดดสดใส!',
        hotspots: [
          { id: 'p1_sun', x: 78, y: 24, emoji: '☀️', word: 'sun', th: 'พระอาทิตย์', anim: 'spin', sfx: 'chime', say: 'Good morning, bright yellow sun!' },
          { id: 'p1_monkey', x: 35, y: 62, emoji: '🐒', word: 'monkey', th: 'ลิง', anim: 'bounce', sfx: 'boing', say: 'Hi! I am Bobo the monkey!' },
          { id: 'p1_flower', x: 64, y: 74, emoji: '🌼', word: 'flower', th: 'ดอกไม้', anim: 'wiggle', sfx: 'pop', say: 'Pretty yellow flowers bloom!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'meadow',
        skyMood: 'sunny',
        text: 'He packs sweet yellow bananas into his big brown picnic basket.',
        th: 'เขาจัดกล้วยหอมสีเหลืองแสนหวานใส่ลงในตะกร้าปิกนิกใบใหญ่สีน้ำตาล',
        hotspots: [
          { id: 'p2_banana', x: 26, y: 58, emoji: '🍌', word: 'banana', th: 'กล้วย', anim: 'bounce', sfx: 'pop', say: 'Yummy sweet yellow bananas!' },
          { id: 'p2_basket', x: 54, y: 66, emoji: '🧺', word: 'basket', th: 'ตะกร้า', anim: 'wiggle', sfx: 'boing', say: 'The picnic basket is full!' },
          { id: 'p2_apple', x: 79, y: 54, emoji: '🍎', word: 'apple', th: 'แอปเปิล', anim: 'pulse', sfx: 'sparkle', say: 'One crunchy red apple too!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'meadow',
        skyMood: 'sunny',
        text: 'Hop, hop, hop! Fluffy Rabbit comes to join the fun picnic.',
        th: 'กระโดด ดึ๋ง ดึ๋ง! กระต่ายขนปุยมาร่วมวงปิกนิกแสนสนุกด้วยคน',
        hotspots: [
          { id: 'p3_rabbit', x: 30, y: 64, emoji: '🐰', word: 'rabbit', th: 'กระต่าย', anim: 'bounce', sfx: 'boing', say: 'Hop, hop! Hello, Bobo!' },
          { id: 'p3_butterfly', x: 62, y: 30, emoji: '🦋', word: 'butterfly', th: 'ผีเสื้อ', anim: 'float', sfx: 'sparkle', say: 'A blue butterfly flies by!' },
          { id: 'p3_strawberry', x: 74, y: 70, emoji: '🍓', word: 'strawberry', th: 'สตรอว์เบอร์รี', anim: 'pulse', sfx: 'pop', say: 'Sweet red strawberries!' },
          { id: 'p3_cloud', x: 24, y: 24, emoji: '☁️', word: 'cloud', th: 'ก้อนเมฆ', anim: 'float', sfx: 'chime', say: 'A soft white cloud!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'meadow',
        skyMood: 'sunny',
        text: 'Bobo shares his bananas. One for Rabbit and one for Bear!',
        th: 'โบโบ้แบ่งกล้วยให้เพื่อนๆ หนึ่งลูกให้กระต่าย และอีกหนึ่งลูกให้พี่หมี!',
        hotspots: [
          { id: 'p4_bear', x: 72, y: 58, emoji: '🐻', word: 'bear', th: 'หมี', anim: 'wiggle', sfx: 'boing', say: 'Thank you, Bobo! Yummy!' },
          { id: 'p4_banana', x: 48, y: 68, emoji: '🍌', word: 'banana', th: 'กล้วย', anim: 'spin', sfx: 'sparkle', say: 'Sharing bananas is so fun!' },
          { id: 'p4_bird', x: 24, y: 34, emoji: '🐦', word: 'bird', th: 'นก', anim: 'float', sfx: 'chime', say: 'Tweet, tweet! Happy song!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'meadow',
        skyMood: 'sunset',
        text: 'They sing and laugh together. Sharing with friends feels so good!',
        th: 'พวกเขาช่วยกันร้องเพลงและหัวเราะ การแบ่งปันกับเพื่อนช่างมีความสุขจริงๆ!',
        hotspots: [
          { id: 'p5_monkey', x: 28, y: 62, emoji: '🐒', word: 'monkey', th: 'ลิง', anim: 'bounce', sfx: 'chime', say: 'Hooray! Best picnic ever!' },
          { id: 'p5_music', x: 54, y: 32, emoji: '🎵', word: 'music', th: 'ดนตรี', anim: 'float', sfx: 'sparkle', say: 'La la la! Happy picnic song!' },
          { id: 'p5_heart', x: 78, y: 52, emoji: '💛', word: 'friend', th: 'เพื่อน', anim: 'pulse', sfx: 'chime', say: 'Best friends share together!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the banana!',
        promptTh: 'แตะภาพคำว่า banana (กล้วย)',
        targetWord: 'banana',
        options: [
          { word: 'banana', emoji: '🍌', th: 'กล้วย', correct: true },
          { word: 'basket', emoji: '🧺', th: 'ตะกร้า', correct: false },
          { word: 'rabbit', emoji: '🐰', th: 'กระต่าย', correct: false },
          { word: 'sun', emoji: '☀️', th: 'พระอาทิตย์', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'Who joins Bobo for the picnic?',
        promptTh: 'ใครมาร่วมปิกนิกกับโบโบ้?',
        options: [
          { label: 'Rabbit & Bear', emoji: '🐰', correct: true },
          { label: 'A big shark', emoji: '🦈', correct: false },
          { label: 'An alien', emoji: '👽', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'Bobo packs sweet bananas in his',
        sentenceAfter: '.',
        thHint: 'โบโบ้เก็บกล้วยใส่ไว้ในอะไรนะ?',
        answer: 'basket',
        options: [
          { word: 'basket', emoji: '🧺', correct: true },
          { word: 'rocket', emoji: '🚀', correct: false },
          { word: 'clock', emoji: '🕰️', correct: false }
        ]
      }
    ]
  },

  // ── 2. STARTER (Level 0–1) ─────────────────────────────────────────────────
  {
    id: 'sunny-farm-morning',
    title: 'Sunny Farm Morning',
    titleTh: 'เช้าวันสดใสที่ฟาร์มแสนสุข',
    levelBand: 'starter',
    minLevel: 0,
    maxLevel: 1,
    coverEmoji: '🐮',
    themeColor: '#10b981',
    sceneStyle: 'farm',
    voiceTeacherId: 'chloe',
    summaryTh: 'ตื่นเช้าไปทักทายแม่วัว ลูกเป็ด และลูกไก่ในฟาร์มสีเขียว',
    rewardSticker: {
      id: 'stk_sunny_cow',
      emoji: '🐮',
      name: 'แม่วัวใจดีแห่งฟาร์ม',
      enName: 'Happy Farm Cow',
      rarity: 'rare',
      storyId: 'sunny-farm-morning'
    },
    vocab: [
      { word: 'cow', th: 'วัว', emoji: '🐮' },
      { word: 'duck', th: 'เป็ด', emoji: '🦆' },
      { word: 'chick', th: 'ลูกไก่', emoji: '🐥' },
      { word: 'barn', th: 'โรงนา', emoji: '🏚️' },
      { word: 'milk', th: 'นม', emoji: '🥛' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'farm',
        skyMood: 'morning',
        text: 'Cock-a-doodle-doo! The red rooster wakes up the green farm.',
        th: 'เอ้กอี๊เอ้กเอ้ก! เจ้าไก่โต้งสีแดงปลุกทุกคนในฟาร์มสีเขียวให้ตื่นนอน',
        hotspots: [
          { id: 'p1_rooster', x: 26, y: 56, emoji: '🐓', word: 'rooster', th: 'ไก่โต้ง', anim: 'wiggle', sfx: 'boing', say: 'Cock-a-doodle-doo! Wake up!' },
          { id: 'p1_sun', x: 80, y: 24, emoji: '🌞', word: 'morning', th: 'ตอนเช้า', anim: 'spin', sfx: 'chime', say: 'Good morning, green farm!' },
          { id: 'p1_barn', x: 56, y: 52, emoji: '🏡', word: 'barn', th: 'โรงนา', anim: 'pulse', sfx: 'pop', say: 'The cozy farm house!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'farm',
        skyMood: 'sunny',
        text: 'Moo, moo! Gentle Cow eats green grass by the fence.',
        th: 'มอ มอ! แม่วัวใจดีกำลังเคี้ยวหญ้าสีเขียวอยู่ข้างรั้ว',
        hotspots: [
          { id: 'p2_cow', x: 34, y: 60, emoji: '🐮', word: 'cow', th: 'วัว', anim: 'wiggle', sfx: 'boing', say: 'Moo! Hello, little friend!' },
          { id: 'p2_grass', x: 60, y: 76, emoji: '🌿', word: 'grass', th: 'หญ้า', anim: 'float', sfx: 'pop', say: 'Fresh green grass!' },
          { id: 'p2_milk', x: 78, y: 56, emoji: '🥛', word: 'milk', th: 'นม', anim: 'bounce', sfx: 'sparkle', say: 'Fresh milk for breakfast!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'farm',
        skyMood: 'sunny',
        text: 'Quack, quack! Yellow Duck swims happily in the blue pond.',
        th: 'ก้าบ ก้าบ! เป็ดน้อยสีเหลืองว่ายน้ำเล่นอย่างมีความสุขในสระสีฟ้า',
        hotspots: [
          { id: 'p3_duck', x: 46, y: 64, emoji: '🦆', word: 'duck', th: 'เป็ด', anim: 'float', sfx: 'splash', say: 'Quack, quack! Splash in the pond!' },
          { id: 'p3_frog', x: 74, y: 72, emoji: '🐸', word: 'frog', th: 'กบ', anim: 'bounce', sfx: 'boing', say: 'Ribbit! I love water!' },
          { id: 'p3_water', x: 24, y: 70, emoji: '💧', word: 'pond', th: 'สระน้ำ', anim: 'pulse', sfx: 'splash', say: 'Cool blue pond water!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'farm',
        skyMood: 'sunny',
        text: 'Peep, peep! Three cute baby chicks chase a shiny bug.',
        th: 'จิ๊บ จิ๊บ! ลูกเจี๊ยบน้อยน่ารักสามตัววิ่งไล่ตามแมลงตัวจิ๋วสีสดใส',
        hotspots: [
          { id: 'p4_chick', x: 32, y: 68, emoji: '🐥', word: 'chick', th: 'ลูกไก่', anim: 'bounce', sfx: 'pop', say: 'Peep, peep! Look at us!' },
          { id: 'p4_ladybug', x: 64, y: 64, emoji: '🐞', word: 'bug', th: 'แมลง', anim: 'wiggle', sfx: 'sparkle', say: 'A tiny red ladybug!' },
          { id: 'p4_corn', x: 78, y: 42, emoji: '🌽', word: 'corn', th: 'ข้าวโพด', anim: 'pulse', sfx: 'pop', say: 'Sweet golden corn!' },
          { id: 'p4_sheep', x: 22, y: 44, emoji: '🐑', word: 'sheep', th: 'แกะ', anim: 'wiggle', sfx: 'boing', say: 'Baa! Soft fluffy sheep!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'farm',
        skyMood: 'sunset',
        text: 'Everyone waves goodbye to the sun. What a happy farm day!',
        th: 'ทุกตัวโบกมือบ๊ายบายพระอาทิตย์ ช่างเป็นวันที่แสนสุขในฟาร์มจริงๆ!',
        hotspots: [
          { id: 'p5_tractor', x: 28, y: 66, emoji: '🚜', word: 'tractor', th: 'รถแทรกเตอร์', anim: 'wiggle', sfx: 'boing', say: 'Chug, chug! Time to rest!' },
          { id: 'p5_cow', x: 66, y: 60, emoji: '🐮', word: 'cow', th: 'วัว', anim: 'bounce', sfx: 'chime', say: 'Moo! See you tomorrow!' },
          { id: 'p5_rainbow', x: 52, y: 26, emoji: '🌈', word: 'rainbow', th: 'รุ้งกินน้ำ', anim: 'float', sfx: 'sparkle', say: 'Look! A pretty rainbow!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the duck!',
        promptTh: 'แตะภาพคำว่า duck (เป็ด)',
        targetWord: 'duck',
        options: [
          { word: 'duck', emoji: '🦆', th: 'เป็ด', correct: true },
          { word: 'cow', emoji: '🐮', th: 'วัว', correct: false },
          { word: 'chick', emoji: '🐥', th: 'ลูกไก่', correct: false },
          { word: 'milk', emoji: '🥛', th: 'นม', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'What does the gentle cow eat?',
        promptTh: 'แม่วัวใจดีกินอะไรเป็นอาหาร?',
        options: [
          { label: 'Green grass', emoji: '🌿', correct: true },
          { label: 'Ice cream', emoji: '🍦', correct: false },
          { label: 'Cupcakes', emoji: '🧁', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'Yellow Duck swims happily in the',
        sentenceAfter: '.',
        thHint: 'เป็ดน้อยสีเหลืองว่ายน้ำเล่นที่ไหนนะ?',
        answer: 'pond',
        options: [
          { word: 'pond', emoji: '💧', correct: true },
          { word: 'castle', emoji: '🏰', correct: false },
          { word: 'moon', emoji: '🌙', correct: false }
        ]
      }
    ]
  },

  // ── 3. STARTER (Level 0–2) ─────────────────────────────────────────────────
  {
    id: 'splash-ocean-friends',
    title: 'Splash! Ocean Friends',
    titleTh: 'ซ่า! เพื่อนรักใต้ท้องทะเล',
    levelBand: 'starter',
    minLevel: 0,
    maxLevel: 2,
    coverEmoji: '🐳',
    themeColor: '#0ea5e9',
    sceneStyle: 'ocean',
    voiceTeacherId: 'maya',
    summaryTh: 'ปลาวาฬน้อยชวนเพื่อนปลาและเต่าทะเลเล่นซ่อนแอบในแนวปะการัง',
    rewardSticker: {
      id: 'stk_splash_whale',
      emoji: '🐳',
      name: 'วาฬน้อยพ่นน้ำแสนซน',
      enName: 'Splashy Blue Whale',
      rarity: 'rare',
      storyId: 'splash-ocean-friends'
    },
    vocab: [
      { word: 'whale', th: 'ปลาวาฬ', emoji: '🐳' },
      { word: 'fish', th: 'ปลา', emoji: '🐠' },
      { word: 'turtle', th: 'เต่าทะเล', emoji: '🐢' },
      { word: 'coral', th: 'ปะการัง', emoji: '🪸' },
      { word: 'crab', th: 'ปู', emoji: '🦀' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'ocean',
        skyMood: 'underwater',
        text: 'Splash! Wally the baby whale blows shiny bubbles in the sea.',
        th: 'ซ่า! วอลลี่วาฬน้อยพ่นฟองอากาศวิบวับในท้องทะเลสีคราม',
        hotspots: [
          { id: 'p1_whale', x: 44, y: 54, emoji: '🐳', word: 'whale', th: 'ปลาวาฬ', anim: 'float', sfx: 'splash', say: 'Splash! I am Wally the whale!' },
          { id: 'p1_bubble', x: 66, y: 28, emoji: '🫧', word: 'bubble', th: 'ฟองอากาศ', anim: 'float', sfx: 'pop', say: 'Pop, pop! Shiny bubbles!' },
          { id: 'p1_shell', x: 24, y: 74, emoji: '🐚', word: 'shell', th: 'เปลือกหอย', anim: 'pulse', sfx: 'chime', say: 'A pretty pink sea shell!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'ocean',
        skyMood: 'underwater',
        text: 'Let us play hide-and-seek! Little Fish hides behind bright coral.',
        th: 'มาเล่นซ่อนแอบกันเถอะ! ปลาน้อยแอบอยู่หลังปะการังสีสวย',
        hotspots: [
          { id: 'p2_fish', x: 68, y: 56, emoji: '🐠', word: 'fish', th: 'ปลา', anim: 'wiggle', sfx: 'splash', say: 'Peek-a-boo! You found me!' },
          { id: 'p2_coral', x: 54, y: 70, emoji: '🪸', word: 'coral', th: 'ปะการัง', anim: 'pulse', sfx: 'sparkle', say: 'Colorful coral reef!' },
          { id: 'p2_starfish', x: 24, y: 72, emoji: '⭐', word: 'starfish', th: 'ปลาดาว', anim: 'spin', sfx: 'chime', say: 'A bright ocean star!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'ocean',
        skyMood: 'underwater',
        text: 'Slowly, slowly, Green Turtle paddles past the tall seaweed.',
        th: 'ช้าๆ นะ เต่าทะเลสีเขียวค่อยๆ พายครีบผ่านสาหร่ายทะเลต้นสูง',
        hotspots: [
          { id: 'p3_turtle', x: 42, y: 52, emoji: '🐢', word: 'turtle', th: 'เต่าทะเล', anim: 'float', sfx: 'splash', say: 'Swim, swim! Hello friends!' },
          { id: 'p3_crab', x: 76, y: 76, emoji: '🦀', word: 'crab', th: 'ปู', anim: 'wiggle', sfx: 'boing', say: 'Click, clack! Red crab!' },
          { id: 'p3_jelly', x: 22, y: 34, emoji: '🪼', word: 'jellyfish', th: 'แมงกะพรุน', anim: 'float', sfx: 'sparkle', say: 'Glowing pink jellyfish!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'ocean',
        skyMood: 'underwater',
        text: 'Eight wiggling arms! Friendly Octopus gives everyone a big hug.',
        th: 'แปดแขนดุ๊กดิ๊ก! พี่หมึกยักษ์ใจดีกอดทักทายเพื่อนๆ ทุกคนอย่างอบอุ่น',
        hotspots: [
          { id: 'p4_octopus', x: 50, y: 50, emoji: '🐙', word: 'octopus', th: 'หมึกยักษ์', anim: 'wiggle', sfx: 'boing', say: 'Eight arms for big hugs!' },
          { id: 'p4_dolphin', x: 22, y: 32, emoji: '🐬', word: 'dolphin', th: 'โลมา', anim: 'bounce', sfx: 'splash', say: 'Wheee! Happy dolphin jump!' },
          { id: 'p4_fish', x: 78, y: 62, emoji: '🐡', word: 'pufferfish', th: 'ปลาปักเป้า', anim: 'pulse', sfx: 'pop', say: 'Puff, puff! Round fish!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'ocean',
        skyMood: 'magic',
        text: 'They dance in a bubble circle. Ocean friends are the best!',
        th: 'พวกเขาร่วมกันเต้นรำในวงฟองอากาศ เพื่อนรักใต้ท้องทะเลน่ารักที่สุดเลย!',
        hotspots: [
          { id: 'p5_whale', x: 34, y: 56, emoji: '🐳', word: 'whale', th: 'ปลาวาฬ', anim: 'bounce', sfx: 'splash', say: 'Splash! Thank you, friends!' },
          { id: 'p5_pearl', x: 72, y: 70, emoji: '🦪', word: 'pearl', th: 'ไข่มุก', anim: 'pulse', sfx: 'sparkle', say: 'A shiny magic pearl!' },
          { id: 'p5_bubble', x: 56, y: 28, emoji: '🫧', word: 'bubble', th: 'ฟองอากาศ', anim: 'float', sfx: 'chime', say: 'Bubbles dance in the sea!' },
          { id: 'p5_turtle', x: 78, y: 44, emoji: '🐢', word: 'turtle', th: 'เต่าทะเล', anim: 'float', sfx: 'splash', say: 'See you next swim!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the turtle!',
        promptTh: 'แตะภาพคำว่า turtle (เต่าทะเล)',
        targetWord: 'turtle',
        options: [
          { word: 'turtle', emoji: '🐢', th: 'เต่าทะเล', correct: true },
          { word: 'whale', emoji: '🐳', th: 'ปลาวาฬ', correct: false },
          { word: 'crab', emoji: '🦀', th: 'ปู', correct: false },
          { word: 'fish', emoji: '🐠', th: 'ปลา', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'Who gives everyone a big eight-arm hug?',
        promptTh: 'ใครมีแปดแขนและกอดทักทายเพื่อนทุกคน?',
        options: [
          { label: 'Friendly Octopus', emoji: '🐙', correct: true },
          { label: 'Little Monkey', emoji: '🐒', correct: false },
          { label: 'Red Rooster', emoji: '🐓', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'Little Fish hides behind bright',
        sentenceAfter: '.',
        thHint: 'ปลาน้อยแอบอยู่หลังอะไรใต้ทะเล?',
        answer: 'coral',
        options: [
          { word: 'coral', emoji: '🪸', correct: true },
          { word: 'banana', emoji: '🍌', correct: false },
          { word: 'tractor', emoji: '🚜', correct: false }
        ]
      }
    ]
  },

  // ── 4. EXPLORER (Level 1–3) ────────────────────────────────────────────────
  {
    id: 'luna-rainbow-kitchen',
    title: "Luna's Rainbow Kitchen",
    titleTh: 'ครัวสายรุ้งของน้องลูน่า',
    levelBand: 'explorer',
    minLevel: 1,
    maxLevel: 3,
    coverEmoji: '🧁',
    themeColor: '#ec4899',
    sceneStyle: 'kitchen',
    voiceTeacherId: 'chloe',
    summaryTh: 'เชฟลูน่าทำคัพเค้กสายรุ้งและน้ำผลไม้สูตรพิเศษให้เพื่อนชิม',
    rewardSticker: {
      id: 'stk_luna_cupcake',
      emoji: '🧁',
      name: 'คัพเค้กสายรุ้งเชฟลูน่า',
      enName: "Luna's Rainbow Cupcake",
      rarity: 'epic',
      storyId: 'luna-rainbow-kitchen'
    },
    vocab: [
      { word: 'cupcake', th: 'คัพเค้ก', emoji: '🧁' },
      { word: 'spoon', th: 'ช้อน', emoji: '🥄' },
      { word: 'berry', th: 'เบอร์รี', emoji: '🫐' },
      { word: 'juice', th: 'น้ำผลไม้', emoji: '🧃' },
      { word: 'oven', th: 'เตาอบ', emoji: '♨️' },
      { word: 'apron', th: 'ผ้ากันเปื้อน', emoji: '👩‍🍳' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'kitchen',
        skyMood: 'morning',
        text: 'Chef Luna ties on her pink apron and washes her hands. Today she wants to bake colorful rainbow cupcakes!',
        th: 'เชฟลูน่าผูกผ้ากันเปื้อนสีชมพูและล้างมือให้สะอาด วันนี้เธออยากอบคัพเค้กสายรุ้งหลากสี!',
        hotspots: [
          { id: 'p1_chef', x: 32, y: 58, emoji: '👩‍🍳', word: 'apron', th: 'ผ้ากันเปื้อน', anim: 'bounce', sfx: 'chime', say: 'Hello! Welcome to my rainbow kitchen!' },
          { id: 'p1_bowl', x: 64, y: 68, emoji: '🥣', word: 'bowl', th: 'ชามผสม', anim: 'wiggle', sfx: 'pop', say: 'A big mixing bowl is ready!' },
          { id: 'p1_egg', x: 82, y: 54, emoji: '🥚', word: 'egg', th: 'ไข่ไก่', anim: 'pulse', sfx: 'boing', say: 'Fresh eggs make fluffy cakes!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'kitchen',
        skyMood: 'sunny',
        text: 'She scoops sweet flour with a silver spoon and stirs in bright red strawberries and blue berries.',
        th: 'เธอตักแป้งหวานด้วยช้อนสีเงิน แล้วคนผสมกับสตรอว์เบอร์รีสีแดงและบลูเบอร์รีสีฟ้า',
        hotspots: [
          { id: 'p2_spoon', x: 48, y: 62, emoji: '🥄', word: 'spoon', th: 'ช้อน', anim: 'spin', sfx: 'boing', say: 'Stir, stir, stir with a shiny spoon!' },
          { id: 'p2_berry', x: 24, y: 66, emoji: '🫐', word: 'berry', th: 'เบอร์รี', anim: 'bounce', sfx: 'pop', say: 'Juicy blue berries go inside!' },
          { id: 'p2_strawberry', x: 76, y: 64, emoji: '🍓', word: 'strawberry', th: 'สตรอว์เบอร์รี', anim: 'wiggle', sfx: 'sparkle', say: 'Sweet red strawberries turn it pink!' },
          { id: 'p2_honey', x: 68, y: 34, emoji: '🍯', word: 'honey', th: 'น้ำผึ้ง', anim: 'float', sfx: 'chime', say: 'A drop of golden honey!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'kitchen',
        skyMood: 'sunny',
        text: 'Ding! The warm oven rings when the cupcakes rise tall and fluffy like soft little clouds.',
        th: 'ติ๊ง! เตาอบอุ่นๆ ส่งเสียงเตือนเมื่อคัพเค้กฟูนุ่มสูงขึ้นมาราวกับก้อนเมฆน้อย',
        hotspots: [
          { id: 'p3_oven', x: 34, y: 58, emoji: '⏲️', word: 'oven', th: 'เตาอบ', anim: 'wiggle', sfx: 'chime', say: 'Ding! The timer says they are ready!' },
          { id: 'p3_cupcake', x: 66, y: 62, emoji: '🧁', word: 'cupcake', th: 'คัพเค้ก', anim: 'bounce', sfx: 'sparkle', say: 'Warm, fluffy rainbow cupcakes!' },
          { id: 'p3_gloves', x: 80, y: 36, emoji: '🧤', word: 'mittens', th: 'ถุงมือกันร้อน', anim: 'pulse', sfx: 'pop', say: 'Use oven mittens to stay safe!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'kitchen',
        skyMood: 'magic',
        text: 'Next, Luna squeezes sweet oranges into cold glasses of juice and adds starry rainbow sprinkles on top.',
        th: 'ต่อมา ลูน่าคั้นส้มหวานใส่แก้วน้ำผลไม้เย็นฉ่ำ และโรยเกล็ดน้ำตาลสายรุ้งรูปดาวไว้ด้านบน',
        hotspots: [
          { id: 'p4_orange', x: 24, y: 64, emoji: '🍊', word: 'orange', th: 'ส้ม', anim: 'spin', sfx: 'pop', say: 'Fresh sweet oranges!' },
          { id: 'p4_juice', x: 50, y: 66, emoji: '🧃', word: 'juice', th: 'น้ำผลไม้', anim: 'bounce', sfx: 'splash', say: 'Cool, tasty fruit juice!' },
          { id: 'p4_sparkle', x: 76, y: 48, emoji: '✨', word: 'sprinkles', th: 'เกล็ดน้ำตาล', anim: 'pulse', sfx: 'sparkle', say: 'Magic rainbow sprinkles everywhere!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'kitchen',
        skyMood: 'sunset',
        text: 'Her friends clap with joy when they taste the rainbow treats. Cooking with love makes every bite magical!',
        th: 'เพื่อนๆ ตบมือดีใจเมื่อได้ชิมขนมสายรุ้ง การทำอาหารด้วยใจรักทำให้ทุกคำแสนวิเศษ!',
        hotspots: [
          { id: 'p5_cupcake', x: 48, y: 62, emoji: '🧁', word: 'cupcake', th: 'คัพเค้ก', anim: 'bounce', sfx: 'sparkle', say: 'Mmm! Best rainbow cupcake ever!' },
          { id: 'p5_cat', x: 24, y: 64, emoji: '🐱', word: 'friend', th: 'เพื่อน', anim: 'wiggle', sfx: 'chime', say: 'Yum! Thank you, Chef Luna!' },
          { id: 'p5_rainbow', x: 74, y: 32, emoji: '🌈', word: 'rainbow', th: 'สายรุ้ง', anim: 'float', sfx: 'chime', say: 'A sweet rainbow party!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the cupcake!',
        promptTh: 'แตะภาพคำว่า cupcake (คัพเค้ก)',
        targetWord: 'cupcake',
        options: [
          { word: 'cupcake', emoji: '🧁', th: 'คัพเค้ก', correct: true },
          { word: 'spoon', emoji: '🥄', th: 'ช้อน', correct: false },
          { word: 'juice', emoji: '🧃', th: 'น้ำผลไม้', correct: false },
          { word: 'berry', emoji: '🫐', th: 'เบอร์รี', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'What drink does Chef Luna make with oranges?',
        promptTh: 'เชฟลูน่าคั้นส้มทำเครื่องดื่มอะไร?',
        options: [
          { label: 'Fruit juice', emoji: '🧃', correct: true },
          { label: 'Hot soup', emoji: '🍲', correct: false },
          { label: 'Green tea', emoji: '🍵', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'Luna stirs the sweet mix with a silver',
        sentenceAfter: '.',
        thHint: 'ลูน่าใช้อะไรคนส่วนผสมให้เข้ากัน?',
        answer: 'spoon',
        options: [
          { word: 'spoon', emoji: '🥄', correct: true },
          { word: 'whale', emoji: '🐳', correct: false },
          { word: 'rocket', emoji: '🚀', correct: false }
        ]
      }
    ]
  },

  // ── 5. EXPLORER (Level 2–4) ────────────────────────────────────────────────
  {
    id: 'shy-little-dragon',
    title: 'The Shy Little Dragon',
    titleTh: 'มังกรน้อยขี้อายกับงานเทศกาล',
    levelBand: 'explorer',
    minLevel: 2,
    maxLevel: 4,
    coverEmoji: '🐉',
    themeColor: '#8b5cf6',
    sceneStyle: 'castle',
    voiceTeacherId: 'leo',
    summaryTh: 'มังกรน้อยไม่กล้าพ่นไฟ แต่ความใจดีของเขาช่วยจุดโคมไฟได้ทั้งเมือง',
    rewardSticker: {
      id: 'stk_shy_dragon',
      emoji: '🐉',
      name: 'มังกรน้อยจุดโคมวิเศษ',
      enName: 'Lantern Dragon Pip',
      rarity: 'epic',
      storyId: 'shy-little-dragon'
    },
    vocab: [
      { word: 'dragon', th: 'มังกร', emoji: '🐉' },
      { word: 'castle', th: 'ปราสาท', emoji: '🏰' },
      { word: 'lantern', th: 'โคมไฟ', emoji: '🏮' },
      { word: 'spark', th: 'ประกายไฟ', emoji: '✨' },
      { word: 'crown', th: 'มงกุฎ', emoji: '👑' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'castle',
        skyMood: 'sunset',
        text: 'Near the tall stone castle, Pip the little purple dragon hides behind a bush because he feels shy.',
        th: 'ใกล้ปราสาทหินหลังใหญ่ พิพมังกรน้อยสีม่วงแอบอยู่หลังพุ่มไม้เพราะเขารู้สึกขี้อาย',
        hotspots: [
          { id: 'p1_dragon', x: 30, y: 66, emoji: '🐉', word: 'dragon', th: 'มังกร', anim: 'wiggle', sfx: 'boing', say: 'Oh dear, everyone is looking at me!' },
          { id: 'p1_castle', x: 70, y: 46, emoji: '🏰', word: 'castle', th: 'ปราสาท', anim: 'pulse', sfx: 'chime', say: 'The grand stone castle on the hill!' },
          { id: 'p1_flag', x: 72, y: 24, emoji: '🚩', word: 'flag', th: 'ธง', anim: 'wiggle', sfx: 'pop', say: 'Festival flags wave in the wind!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'castle',
        skyMood: 'sunset',
        text: 'Tonight is the Lantern Festival, and all the townspeople hang pretty paper lanterns around the square.',
        th: 'คืนนี้มีงานเทศกาลโคมไฟ ชาวเมืองทุกคนช่วยกันแขวนโคมกระดาษแสนสวยไว้รอบลานกว้าง',
        hotspots: [
          { id: 'p2_lantern', x: 46, y: 34, emoji: '🏮', word: 'lantern', th: 'โคมไฟ', anim: 'float', sfx: 'chime', say: 'Red paper lanterns hang high!' },
          { id: 'p2_drum', x: 24, y: 70, emoji: '🥁', word: 'drum', th: 'กลอง', anim: 'bounce', sfx: 'boing', say: 'Boom, boom! Festival drums!' },
          { id: 'p2_balloon', x: 78, y: 38, emoji: '🎈', word: 'balloon', th: 'ลูกโป่ง', anim: 'float', sfx: 'pop', say: 'Colorful festival balloons!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'castle',
        skyMood: 'night',
        text: 'Oh no! A chilly wind blows out every match, and the dark town needs gentle sparks to light the lanterns.',
        th: 'โอ๊ะโอ! ลมเย็นพัดไม้ขีดไฟดับหมดเลย เมืองที่มืดมิดต้องการประกายไฟอุ่นๆ มาจุดโคม',
        hotspots: [
          { id: 'p3_wind', x: 24, y: 32, emoji: '💨', word: 'wind', th: 'ลม', anim: 'float', sfx: 'splash', say: 'Whoosh! The chilly night wind blows!' },
          { id: 'p3_moon', x: 78, y: 24, emoji: '🌙', word: 'moon', th: 'พระจันทร์', anim: 'pulse', sfx: 'chime', say: 'The silver moon watches quietly.' },
          { id: 'p3_candle', x: 52, y: 66, emoji: '🕯️', word: 'candle', th: 'เทียน', anim: 'wiggle', sfx: 'pop', say: 'The little candle went out!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'castle',
        skyMood: 'magic',
        text: 'Pip takes a deep breath to help his neighbors. One tiny golden spark glows warmly from his nose!',
        th: 'พิพสูดหายใจลึกเพื่อช่วยเพื่อนบ้าน ประกายไฟสีทองเล็กๆ สว่างอบอุ่นออกมาจากจมูกของเขา!',
        hotspots: [
          { id: 'p4_dragon', x: 34, y: 62, emoji: '🐉', word: 'dragon', th: 'มังกร', anim: 'bounce', sfx: 'sparkle', say: 'Puff! I can do this to help!' },
          { id: 'p4_spark', x: 56, y: 48, emoji: '✨', word: 'spark', th: 'ประกายไฟ', anim: 'spin', sfx: 'sparkle', say: 'Tiny golden sparks glow bright!' },
          { id: 'p4_lantern', x: 76, y: 36, emoji: '🏮', word: 'lantern', th: 'โคมไฟ', anim: 'float', sfx: 'chime', say: 'One by one, the lanterns light up!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'castle',
        skyMood: 'magic',
        text: 'Soon the whole castle shines like golden stars. The king gives brave Pip a shiny flower crown!',
        th: 'ไม่นานปราสาททั้งหลังก็สว่างไสวราวกับดวงดาวสีทอง พระราชาสวมมงกุฎดอกไม้ให้พิพผู้กล้าหาญ!',
        hotspots: [
          { id: 'p5_crown', x: 46, y: 36, emoji: '👑', word: 'crown', th: 'มงกุฎ', anim: 'bounce', sfx: 'sparkle', say: 'A special crown for brave Pip!' },
          { id: 'p5_firework', x: 76, y: 26, emoji: '🎆', word: 'fireworks', th: 'ดอกไม้ไฟ', anim: 'pulse', sfx: 'chime', say: 'Hooray! The festival shines bright!' },
          { id: 'p5_dragon', x: 28, y: 64, emoji: '🐉', word: 'dragon', th: 'มังกร', anim: 'wiggle', sfx: 'boing', say: 'Kindness makes me brave!' },
          { id: 'p5_castle', x: 72, y: 60, emoji: '🏰', word: 'castle', th: 'ปราสาท', anim: 'pulse', sfx: 'chime', say: 'A warm, glowing castle night!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the lantern!',
        promptTh: 'แตะภาพคำว่า lantern (โคมไฟ)',
        targetWord: 'lantern',
        options: [
          { word: 'lantern', emoji: '🏮', th: 'โคมไฟ', correct: true },
          { word: 'castle', emoji: '🏰', th: 'ปราสาท', correct: false },
          { word: 'dragon', emoji: '🐉', th: 'มังกร', correct: false },
          { word: 'crown', emoji: '👑', th: 'มงกุฎ', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'How does Pip help the town during the dark night?',
        promptTh: 'พิพช่วยชาวเมืองในคืนที่มืดได้อย่างไร?',
        options: [
          { label: 'Lights lanterns with gentle sparks', emoji: '✨', correct: true },
          { label: 'Hides all the drums', emoji: '🥁', correct: false },
          { label: 'Eats the balloons', emoji: '🎈', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'The king gives brave Pip a shiny',
        sentenceAfter: '.',
        thHint: 'พระราชาให้อะไรแก่พิพเป็นรางวัล?',
        answer: 'crown',
        options: [
          { word: 'crown', emoji: '👑', correct: true },
          { word: 'banana', emoji: '🍌', correct: false },
          { word: 'duck', emoji: '🦆', correct: false }
        ]
      }
    ]
  },

  // ── 6. EXPLORER (Level 2–4) ────────────────────────────────────────────────
  {
    id: 'captain-milo-space',
    title: 'Captain Milo in Space',
    titleTh: 'กัปตันไมโลตะลุยอวกาศ',
    levelBand: 'explorer',
    minLevel: 2,
    maxLevel: 4,
    coverEmoji: '🚀',
    themeColor: '#6366f1',
    sceneStyle: 'space',
    voiceTeacherId: 'leo',
    summaryTh: 'ขึ้นจรวดสีเงินไปสำรวจดวงจันทร์ ดาวเสาร์ และเพื่อนมนุษย์ต่างดาวใจดี',
    rewardSticker: {
      id: 'stk_milo_rocket',
      emoji: '🚀',
      name: 'จรวดสีเงินกัปตันไมโล',
      enName: "Milo's Star Rocket",
      rarity: 'epic',
      storyId: 'captain-milo-space'
    },
    vocab: [
      { word: 'rocket', th: 'จรวด', emoji: '🚀' },
      { word: 'moon', th: 'ดวงจันทร์', emoji: '🌕' },
      { word: 'planet', th: 'ดาวเคราะห์', emoji: '🪐' },
      { word: 'star', th: 'ดวงดาว', emoji: '🌟' },
      { word: 'alien', th: 'มนุษย์ต่างดาว', emoji: '👽' },
      { word: 'helmet', th: 'หมวกอวกาศ', emoji: '🧑‍🚀' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'space',
        skyMood: 'night',
        text: 'Three, two, one, blast off! Captain Milo puts on his round helmet and zooms up in a silver rocket.',
        th: 'สาม สอง หนึ่ง ปล่อยตัว! กัปตันไมโลสวมหมวกอวกาศทรงกลมแล้วพุ่งทะยานขึ้นฟ้าด้วยจรวดสีเงิน',
        hotspots: [
          { id: 'p1_rocket', x: 48, y: 54, emoji: '🚀', word: 'rocket', th: 'จรวด', anim: 'bounce', sfx: 'boing', say: 'Zoom! Silver rocket blasting off!' },
          { id: 'p1_helmet', x: 24, y: 60, emoji: '🧑‍🚀', word: 'helmet', th: 'หมวกอวกาศ', anim: 'wiggle', sfx: 'pop', say: 'Space helmet locked and ready!' },
          { id: 'p1_earth', x: 78, y: 70, emoji: '🌍', word: 'earth', th: 'โลก', anim: 'spin', sfx: 'chime', say: 'Bye-bye, blue planet Earth!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'space',
        skyMood: 'night',
        text: 'First stop is the bright yellow moon. Milo bounces high like a kangaroo because space feels super light!',
        th: 'จุดหมายแรกคือดวงจันทร์สีเหลืองสว่าง ไมโลกระโดดตัวลอยสูงราวกับจิงโจ้เพราะในอวกาศตัวเบาสุดๆ!',
        hotspots: [
          { id: 'p2_moon', x: 56, y: 56, emoji: '🌕', word: 'moon', th: 'ดวงจันทร์', anim: 'pulse', sfx: 'chime', say: 'Welcome to the bright yellow moon!' },
          { id: 'p2_star', x: 22, y: 28, emoji: '🌟', word: 'star', th: 'ดวงดาว', anim: 'spin', sfx: 'sparkle', say: 'Twinkle, twinkle, golden star!' },
          { id: 'p2_flag', x: 78, y: 52, emoji: '🚩', word: 'flag', th: 'ธง', anim: 'wiggle', sfx: 'pop', say: 'Captain Milo plants a tiny flag!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'space',
        skyMood: 'magic',
        text: 'Next, the rocket glides past colorful Saturn with its icy rings and counts five sparkling shooting stars.',
        th: 'ถัดไป จรวดลอยผ่านดาวเสาร์หลากสีที่มีวงแหวนน้ำแข็ง และนับดาวตกวิบวับได้ถึงห้าดวง',
        hotspots: [
          { id: 'p3_planet', x: 42, y: 48, emoji: '🪐', word: 'planet', th: 'ดาวเคราะห์', anim: 'float', sfx: 'sparkle', say: 'Look at Saturn and its shiny rings!' },
          { id: 'p3_comet', x: 76, y: 30, emoji: '☄️', word: 'comet', th: 'ดาวหาง', anim: 'bounce', sfx: 'chime', say: 'Whoosh! A fast shooting star!' },
          { id: 'p3_telescope', x: 24, y: 70, emoji: '🔭', word: 'telescope', th: 'กล้องโทรทรรศน์', anim: 'wiggle', sfx: 'pop', say: 'Look closer through the telescope!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'space',
        skyMood: 'magic',
        text: 'Beep-boop! A friendly green alien waves from a purple saucer and shares sweet moon-berry cookies.',
        th: 'บี๊บ-บู๊บ! มนุษย์ต่างดาวตัวเขียวใจดีโบกมือทักทายจากจานบินสีม่วง พร้อมแบ่งคุกกี้มูนเบอร์รีให้ชิม',
        hotspots: [
          { id: 'p4_alien', x: 34, y: 56, emoji: '👽', word: 'alien', th: 'มนุษย์ต่างดาว', anim: 'wiggle', sfx: 'boing', say: 'Beep-boop! Welcome, space friend!' },
          { id: 'p4_ufo', x: 66, y: 38, emoji: '🛸', word: 'saucer', th: 'จานบิน', anim: 'float', sfx: 'sparkle', say: 'Spinning purple flying saucer!' },
          { id: 'p4_cookie', x: 74, y: 72, emoji: '🍪', word: 'cookie', th: 'คุกกี้', anim: 'bounce', sfx: 'pop', say: 'Sweet crunchy moon cookies!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'space',
        skyMood: 'night',
        text: 'Captain Milo waves goodbye to the stars and flies safely home to tell everyone about his adventure.',
        th: 'กัปตันไมโลโบกมือลาดวงดาวแล้วขับจรวดกลับบ้านอย่างปลอดภัย เพื่อเล่าเรื่องผจญภัยให้ทุกคนฟัง',
        hotspots: [
          { id: 'p5_rocket', x: 46, y: 52, emoji: '🚀', word: 'rocket', th: 'จรวด', anim: 'float', sfx: 'chime', say: 'Flying safely back to Earth!' },
          { id: 'p5_earth', x: 76, y: 66, emoji: '🌍', word: 'earth', th: 'โลก', anim: 'pulse', sfx: 'sparkle', say: 'Home sweet home, Planet Earth!' },
          { id: 'p5_star', x: 22, y: 30, emoji: '🌟', word: 'star', th: 'ดวงดาว', anim: 'spin', sfx: 'chime', say: 'See you soon, shiny stars!' },
          { id: 'p5_alien', x: 26, y: 70, emoji: '👽', word: 'alien', th: 'มนุษย์ต่างดาว', anim: 'wiggle', sfx: 'boing', say: 'Bye-bye, Captain Milo!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the planet!',
        promptTh: 'แตะภาพคำว่า planet (ดาวเคราะห์)',
        targetWord: 'planet',
        options: [
          { word: 'planet', emoji: '🪐', th: 'ดาวเคราะห์', correct: true },
          { word: 'rocket', emoji: '🚀', th: 'จรวด', correct: false },
          { word: 'moon', emoji: '🌕', th: 'ดวงจันทร์', correct: false },
          { word: 'alien', emoji: '👽', th: 'มนุษย์ต่างดาว', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'What treat does the friendly alien share with Milo?',
        promptTh: 'มนุษย์ต่างดาวใจดีแบ่งขนมอะไรให้ไมโล?',
        options: [
          { label: 'Moon-berry cookies', emoji: '🍪', correct: true },
          { label: 'Salty pizza', emoji: '🍕', correct: false },
          { label: 'Yellow bananas', emoji: '🍌', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'Captain Milo flies to the moon in a silver',
        sentenceAfter: '.',
        thHint: 'กัปตันไมโลนั่งอะไรขึ้นไปบนดวงจันทร์?',
        answer: 'rocket',
        options: [
          { word: 'rocket', emoji: '🚀', correct: true },
          { word: 'tractor', emoji: '🚜', correct: false },
          { word: 'basket', emoji: '🧺', correct: false }
        ]
      }
    ]
  },

  // ── 7. HERO (Level 3–6) ────────────────────────────────────────────────────
  {
    id: 'detective-fox-bell',
    title: 'Detective Fox & The Missing Bell',
    titleTh: 'นักสืบจิ้งจอกกับกระดิ่งที่หายไป',
    levelBand: 'hero',
    minLevel: 3,
    maxLevel: 6,
    coverEmoji: '🦊',
    themeColor: '#ea580c',
    sceneStyle: 'town',
    voiceTeacherId: 'oliver',
    summaryTh: 'นักสืบจิ้งจอกตามหารอยเท้าเพื่อนำกระดิ่งทองคืนให้หอนาฬิกาของเมือง',
    rewardSticker: {
      id: 'stk_detective_fox',
      emoji: '🦊',
      name: 'แว่นขยายทองนักสืบจิ้งจอก',
      enName: 'Detective Fox Badge',
      rarity: 'legendary',
      storyId: 'detective-fox-bell'
    },
    vocab: [
      { word: 'detective', th: 'นักสืบ', emoji: '🦊' },
      { word: 'bell', th: 'กระดิ่ง', emoji: '🔔' },
      { word: 'footprint', th: 'รอยเท้า', emoji: '🐾' },
      { word: 'magnifier', th: 'แว่นขยาย', emoji: '🔍' },
      { word: 'squirrel', th: 'กระรอก', emoji: '🐿️' },
      { word: 'clocktower', th: 'หอนาฬิกา', emoji: '🕰️' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'town',
        skyMood: 'morning',
        text: 'Early this morning, the town clocktower stays completely silent because its golden bell is missing! Clever Detective Fox grabs his notebook and steps out to solve the mystery.',
        th: 'เช้าตรู่วันนี้ หอนาฬิกาประจำเมืองเงียบสนิทเพราะกระดิ่งสีทองหายไป! นักสืบจิ้งจอกผู้ชาญฉลาดคว้าสมุดบันทึกแล้วก้าวเท้าออกไปไขปริศนาทันที',
        hotspots: [
          { id: 'p1_fox', x: 30, y: 64, emoji: '🦊', word: 'detective', th: 'นักสืบ', anim: 'bounce', sfx: 'chime', say: 'Never fear! Detective Fox is on the case!' },
          { id: 'p1_tower', x: 74, y: 38, emoji: '🏛️', word: 'clocktower', th: 'หอนาฬิกา', anim: 'pulse', sfx: 'pop', say: 'The tall town tower is missing its bell!' },
          { id: 'p1_notebook', x: 52, y: 70, emoji: '📓', word: 'notebook', th: 'สมุดบันทึก', anim: 'wiggle', sfx: 'boing', say: 'Write down every tiny clue carefully!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'town',
        skyMood: 'sunny',
        text: 'Detective Fox peers through his shiny magnifier and spots tiny muddy footprints near the bakery door. The trail winds past the fountain toward the tall oak tree.',
        th: 'นักสืบจิ้งจอกส่องผ่านแว่นขยายวิบวับและพบรอยเท้าเปื้อนโคลนเล็กๆ ใกล้ประตูร้านเบเกอรี่ รอยเท้านั้นทอดยาวผ่านน้ำพุไปยังต้นโอ๊กใหญ่',
        hotspots: [
          { id: 'p2_magnifier', x: 28, y: 54, emoji: '🔍', word: 'magnifier', th: 'แว่นขยาย', anim: 'spin', sfx: 'sparkle', say: 'Aha! Look closely through the magnifier!' },
          { id: 'p2_footprint', x: 56, y: 74, emoji: '🐾', word: 'footprint', th: 'รอยเท้า', anim: 'pulse', sfx: 'pop', say: 'Tiny muddy footprints lead to the oak tree!' },
          { id: 'p2_bakery', x: 78, y: 50, emoji: '🥐', word: 'bakery', th: 'ร้านเบเกอรี่', anim: 'wiggle', sfx: 'chime', say: 'Warm croissants smell delicious outside!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'town',
        skyMood: 'sunny',
        text: 'Inside a cozy tree hollow, playful Squirrel holds the shiny golden bell like a mirror! He thought it was a bright brass acorn for his winter collection.',
        th: 'ในโพรงไม้อันอบอุ่น เจ้ากระรอกขี้เล่นกำลังถือกระดิ่งทองแวววาวไว้ส่องแทนกระจก! มันนึกว่าเป็นลูกโอ๊กทองเหลืองแสนสวยสำหรับเก็บสะสมหน้าหนาว',
        hotspots: [
          { id: 'p3_squirrel', x: 34, y: 54, emoji: '🐿️', word: 'squirrel', th: 'กระรอก', anim: 'bounce', sfx: 'boing', say: 'Oh! I thought this shiny bell was a golden nut!' },
          { id: 'p3_bell', x: 64, y: 56, emoji: '🔔', word: 'bell', th: 'กระดิ่ง', anim: 'wiggle', sfx: 'chime', say: 'Ding-dong! Found the missing golden bell!' },
          { id: 'p3_acorn', x: 80, y: 74, emoji: '🌰', word: 'acorn', th: 'ลูกโอ๊ก', anim: 'pulse', sfx: 'pop', say: 'Real acorns belong in the squirrel basket!' },
          { id: 'p3_tree', x: 22, y: 32, emoji: '🌳', word: 'oak tree', th: 'ต้นโอ๊ก', anim: 'float', sfx: 'sparkle', say: 'A shady green oak tree in the park!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'town',
        skyMood: 'sunset',
        text: 'Instead of scolding him, Detective Fox smiles kindly and trades a basket of sweet hazelnuts for the bell. Together, they climb the tower stairs before sunset.',
        th: 'แทนที่จะดุ นักสืบจิ้งจอกกลับยิ้มอย่างใจดีและแลกกระดิ่งด้วยตะกร้าถั่วเฮเซลนัทแสนอร่อย จากนั้นทั้งคู่ก็ช่วยกันเดินขึ้นบันไดหอนาฬิกาก่อนพระอาทิตย์ตก',
        hotspots: [
          { id: 'p4_fox', x: 28, y: 60, emoji: '🦊', word: 'detective', th: 'นักสืบ', anim: 'wiggle', sfx: 'chime', say: 'Here are real nuts for you, little friend!' },
          { id: 'p4_bell', x: 56, y: 44, emoji: '🔔', word: 'bell', th: 'กระดิ่ง', anim: 'bounce', sfx: 'sparkle', say: 'Carrying the golden bell safely back up!' },
          { id: 'p4_basket', x: 78, y: 68, emoji: '🧺', word: 'hazelnuts', th: 'ถั่วเฮเซลนัท', anim: 'pulse', sfx: 'pop', say: 'A fair and kind trade!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'town',
        skyMood: 'magic',
        text: 'Ding, dong, ding! The golden bell rings across the cheerful town once more, and everyone cheers for Detective Fox and his helpful new squirrel assistant.',
        th: 'หง่าง เหง่ง หง่าง! กระดิ่งทองก้องกังวานไปทั่วเมืองที่แสนสุขอีกครั้ง และทุกคนก็ปรบมือให้กำลังใจนักสืบจิ้งจอกกับผู้ช่วยกระรอกคนใหม่',
        hotspots: [
          { id: 'p5_bell', x: 50, y: 32, emoji: '🔔', word: 'bell', th: 'กระดิ่ง', anim: 'wiggle', sfx: 'chime', say: 'Ding-dong! The town clock rings again!' },
          { id: 'p5_fox', x: 30, y: 64, emoji: '🦊', word: 'detective', th: 'นักสืบ', anim: 'bounce', sfx: 'sparkle', say: 'Case closed with kindness and teamwork!' },
          { id: 'p5_squirrel', x: 74, y: 64, emoji: '🐿️', word: 'squirrel', th: 'กระรอก', anim: 'bounce', sfx: 'boing', say: 'I am Detective Squirrel now!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the magnifier!',
        promptTh: 'แตะภาพคำว่า magnifier (แว่นขยาย)',
        targetWord: 'magnifier',
        options: [
          { word: 'magnifier', emoji: '🔍', th: 'แว่นขยาย', correct: true },
          { word: 'bell', emoji: '🔔', th: 'กระดิ่ง', correct: false },
          { word: 'footprint', emoji: '🐾', th: 'รอยเท้า', correct: false },
          { word: 'squirrel', emoji: '🐿️', th: 'กระรอก', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'Why did Squirrel take the golden bell?',
        promptTh: 'ทำไมเจ้ากระรอกถึงหยิบกระดิ่งสีทองไป?',
        options: [
          { label: 'He thought it was a bright acorn', emoji: '🌰', correct: true },
          { label: 'He wanted to bake cupcakes', emoji: '🧁', correct: false },
          { label: 'He needed it for his rocket', emoji: '🚀', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'Detective Fox followed tiny muddy',
        sentenceAfter: 'to the oak tree.',
        thHint: 'นักสืบจิ้งจอกตามรอยอะไรไปที่ต้นโอ๊ก?',
        answer: 'footprints',
        options: [
          { word: 'footprints', emoji: '🐾', correct: true },
          { word: 'bubbles', emoji: '🫧', correct: false },
          { word: 'cupcakes', emoji: '🧁', correct: false }
        ]
      }
    ]
  },

  // ── 8. HERO (Level 4–6) ────────────────────────────────────────────────────
  {
    id: 'magic-clock-shop',
    title: 'The Magic Clock Shop',
    titleTh: 'ร้านนาฬิกาวิเศษข้ามเวลา',
    levelBand: 'hero',
    minLevel: 4,
    maxLevel: 6,
    coverEmoji: '🕰️',
    themeColor: '#0d9488',
    sceneStyle: 'workshop',
    voiceTeacherId: 'oliver',
    summaryTh: 'เด็กหญิงค้นพบนาฬิกาที่ย้อนเวลาไปฟังเสียงดนตรีในฤดูกาลต่างๆ ได้',
    rewardSticker: {
      id: 'stk_magic_clock',
      emoji: '🕰️',
      name: 'นาฬิกาสี่ฤดูกาลแห่งเวทมนตร์',
      enName: 'Four-Seasons Timepiece',
      rarity: 'legendary',
      storyId: 'magic-clock-shop'
    },
    vocab: [
      { word: 'clock', th: 'นาฬิกา', emoji: '🕰️' },
      { word: 'gear', th: 'เฟือง', emoji: '⚙️' },
      { word: 'key', th: 'กุญแจ', emoji: '🗝️' },
      { word: 'season', th: 'ฤดูกาล', emoji: '🌸' },
      { word: 'melody', th: 'ทำนองเพลง', emoji: '🎶' },
      { word: 'snowflake', th: 'เกล็ดหิมะ', emoji: '❄️' }
    ],
    pages: [
      {
        pageNo: 1,
        scene: 'workshop',
        skyMood: 'morning',
        text: 'Clara steps into her grandfather’s quiet workshop filled with ticking wooden clocks and shiny brass gears. On the middle shelf rests a dusty timepiece shaped like four colorful seasons.',
        th: 'คลาร่าก้าวเข้าไปในห้องช่างแสนสงบของคุณปู่ที่เต็มไปด้วยนาฬิกาไม้เดินติ๊กต็อกและเฟืองทองเหลืองแวววาว บนชั้นวางกลางห้องมีนาฬิการูปสี่ฤดูกาลสีสันสดใสวางอยู่',
        hotspots: [
          { id: 'p1_clock', x: 50, y: 48, emoji: '🕰️', word: 'clock', th: 'นาฬิกา', anim: 'pulse', sfx: 'chime', say: 'Tick-tock! A secret four-seasons clock!' },
          { id: 'p1_gear', x: 24, y: 66, emoji: '⚙️', word: 'gear', th: 'เฟือง', anim: 'spin', sfx: 'pop', say: 'Tiny golden gears spin smoothly!' },
          { id: 'p1_key', x: 78, y: 64, emoji: '🗝️', word: 'key', th: 'กุญแจ', anim: 'wiggle', sfx: 'sparkle', say: 'An antique brass winding key!' }
        ]
      },
      {
        pageNo: 2,
        scene: 'workshop',
        skyMood: 'sunny',
        text: 'When Clara turns the brass key to Spring, pink cherry blossoms swirl through the air around her. Cheerful songbirds sing a bright morning melody while gentle rain taps the window.',
        th: 'เมื่อคลาร่าหมุนกุญแจทองเหลืองไปที่ฤดูใบไม้ผลิ กลีบดอกซากุระสีชมพูก็โปรยปรายรอบตัวเธอ นกน้อยร่าเริงขับขานทำนองเพลงยามเช้าขณะสายฝนโปรยปรายเบาๆ ข้างหน้าต่าง',
        hotspots: [
          { id: 'p2_blossom', x: 30, y: 44, emoji: '🌸', word: 'season', th: 'ฤดูกาล', anim: 'float', sfx: 'sparkle', say: 'Spring blossoms dance in the breeze!' },
          { id: 'p2_bird', x: 64, y: 36, emoji: '🐦', word: 'melody', th: 'ทำนองเพลง', anim: 'bounce', sfx: 'chime', say: 'Tweet, tweet! A sweet spring melody!' },
          { id: 'p2_rain', x: 78, y: 66, emoji: '🌦️', word: 'spring', th: 'ฤดูใบไม้ผลิ', anim: 'pulse', sfx: 'splash', say: 'Soft spring rain brings green leaves!' }
        ]
      },
      {
        pageNo: 3,
        scene: 'workshop',
        skyMood: 'sunset',
        text: 'One more gentle click carries the shop straight into golden Autumn! Crisp orange leaves rustle softly like violins while warm cinnamon tea steams beside the wooden workbench.',
        th: 'คลิกเบาๆ อีกหนึ่งครั้งก็พาร้านนาฬิกาเข้าสู่ฤดูใบไม้ร่วงสีทอง! ใบไม้สีส้มกรอบแกรบส่งเสียงดุจไวโอลิน ขณะที่ชาร้อนกลิ่นอบเชยส่งไอกรุ่นข้างโต๊ะทำงานไม้',
        hotspots: [
          { id: 'p3_leaf', x: 32, y: 48, emoji: '🍁', word: 'autumn', th: 'ฤดูใบไม้ร่วง', anim: 'float', sfx: 'sparkle', say: 'Crisp orange leaves float gently down!' },
          { id: 'p3_violin', x: 62, y: 58, emoji: '🎻', word: 'melody', th: 'ทำนองเพลง', anim: 'wiggle', sfx: 'chime', say: 'Warm autumn strings play softly!' },
          { id: 'p3_tea', x: 80, y: 72, emoji: '🍵', word: 'tea', th: 'ชาร้อน', anim: 'pulse', sfx: 'pop', say: 'Cozy warm tea on a cool evening!' }
        ]
      },
      {
        pageNo: 4,
        scene: 'workshop',
        skyMood: 'magic',
        text: 'Next comes peaceful Winter! Silvery snowflakes drift from the ceiling, chiming like crystal bells whenever they touch the golden clock gears.',
        th: 'ถัดมาคือฤดูหนาวอันเงียบสงบ! เกล็ดหิมะสีเงินโปรยปรายลงมาจากเพดาน ส่งเสียงกังวานราวกับกระดิ่งแก้วทุกครั้งที่แตะโดนเฟืองนาฬิกาสีทอง',
        hotspots: [
          { id: 'p4_snow', x: 46, y: 34, emoji: '❄️', word: 'snowflake', th: 'เกล็ดหิมะ', anim: 'spin', sfx: 'sparkle', say: 'Crystal snowflakes chime like little bells!' },
          { id: 'p4_gear', x: 26, y: 66, emoji: '⚙️', word: 'gear', th: 'เฟือง', anim: 'spin', sfx: 'chime', say: 'Snowflakes ring on the golden gears!' },
          { id: 'p4_snowman', x: 76, y: 64, emoji: '⛄', word: 'winter', th: 'ฤดูหนาว', anim: 'bounce', sfx: 'boing', say: 'A tiny smiling winter snowman!' }
        ]
      },
      {
        pageNo: 5,
        scene: 'workshop',
        skyMood: 'magic',
        text: 'Grandfather smiles as the shop fills with music from every season of the year. Clara learns that every single moment holds its own special song if we listen closely.',
        th: 'คุณปู่ยิ้มอย่างอบอุ่นเมื่อทั้งร้านอบอวลด้วยเสียงดนตรีจากทุกฤดูกาลตลอดปี คลาร่าได้เรียนรู้ว่าทุกช่วงเวลามีบทเพลงแสนพิเศษซ่อนอยู่เสมอหากเราตั้งใจฟัง',
        hotspots: [
          { id: 'p5_clock', x: 48, y: 48, emoji: '🕰️', word: 'clock', th: 'นาฬิกา', anim: 'pulse', sfx: 'chime', say: 'Every season has its own sweet song!' },
          { id: 'p5_music', x: 24, y: 34, emoji: '🎶', word: 'melody', th: 'ทำนองเพลง', anim: 'float', sfx: 'sparkle', say: 'Music from all four seasons together!' },
          { id: 'p5_grandpa', x: 76, y: 62, emoji: '👴', word: 'grandfather', th: 'คุณปู่', anim: 'wiggle', sfx: 'chime', say: 'Listen closely to every wonderful moment!' },
          { id: 'p5_key', x: 26, y: 72, emoji: '🗝️', word: 'key', th: 'กุญแจ', anim: 'spin', sfx: 'pop', say: 'Keep the magic key safe, Clara!' }
        ]
      }
    ],
    comprehension: [
      {
        id: 'q1',
        type: 'tap-vocab',
        promptEn: 'Tap the snowflake!',
        promptTh: 'แตะภาพคำว่า snowflake (เกล็ดหิมะ)',
        targetWord: 'snowflake',
        options: [
          { word: 'snowflake', emoji: '❄️', th: 'เกล็ดหิมะ', correct: true },
          { word: 'clock', emoji: '🕰️', th: 'นาฬิกา', correct: false },
          { word: 'gear', emoji: '⚙️', th: 'เฟือง', correct: false },
          { word: 'key', emoji: '🗝️', th: 'กุญแจ', correct: false }
        ]
      },
      {
        id: 'q2',
        type: 'story-quiz',
        promptEn: 'What happens when Clara turns the brass key on the special clock?',
        promptTh: 'เกิดอะไรขึ้นเมื่อคลาร่าหมุนกุญแจทองเหลืองที่นาฬิกาวิเศษ?',
        options: [
          { label: 'She hears music and sees different seasons', emoji: '🎶', correct: true },
          { label: 'The shop turns into a swimming pool', emoji: '🏊', correct: false },
          { label: 'All the clocks fly to Mars', emoji: '🚀', correct: false }
        ]
      },
      {
        id: 'q3',
        type: 'fill-blank',
        sentenceBefore: 'Silvery snowflakes chime when they touch the golden',
        sentenceAfter: '.',
        thHint: 'เกล็ดหิมะส่งเสียงกังวานเมื่อแตะโดนชิ้นส่วนใดของนาฬิกา?',
        answer: 'gears',
        options: [
          { word: 'gears', emoji: '⚙️', correct: true },
          { word: 'bananas', emoji: '🍌', correct: false },
          { word: 'cupcakes', emoji: '🧁', correct: false }
        ]
      }
    ]
  }
];

const STORY_STICKERS = STORIES.map(s => s.rewardSticker);
const STORY_MAP = new Map(STORIES.map(s => [s.id, s]));

function getStory(id) {
  return STORY_MAP.get(id) || null;
}

function listStories(levelBand = null) {
  if (!levelBand) return STORIES.slice();
  return STORIES.filter(s => s.levelBand === levelBand);
}

module.exports = {
  STORIES,
  STORY_MAP,
  getStory,
  listStories,
  STORY_STICKERS
};
