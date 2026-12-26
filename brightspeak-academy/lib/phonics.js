'use strict';

/**
 * BrightSpeak VIP Academy — Monkey Phonics Blending Lab
 * 4 Progressive Phonics Units (24 blended words total) with phoneme train tiles,
 * rhyme families, Thai/English examples, distractors, and unit reward stickers.
 */

const PHONICS_UNITS = [
  {
    id: 'cvc-short',
    title: 'CVC Sound Train',
    titleTh: 'รถไฟผสมเสียงคำสั้น (CVC)',
    badgeEmoji: '🚂',
    color: '#f59e0b',
    minLevel: 0,
    maxLevel: 2,
    descriptionTh: 'ฝึกแยกและรวมเสียงพยัญชนะ+สระเสียงสั้น เช่น c-a-t → cat',
    rewardSticker: {
      id: 'stk_phonics_train',
      emoji: '🚂',
      name: 'รถไฟโฟนิกส์ทองคำ',
      enName: 'Golden Phonics Train',
      rarity: 'rare',
      unitId: 'cvc-short'
    },
    words: [
      {
        id: 'cat',
        word: 'cat',
        th: 'แมว',
        emoji: '🐱',
        ipa: '/kæt/',
        rhymeFamily: '-at',
        phonemes: [
          { tile: 'c', sound: '/k/', speak: 'kuh' },
          { tile: 'a', sound: '/æ/', speak: 'aah' },
          { tile: 't', sound: '/t/', speak: 'tuh' }
        ],
        exampleEn: 'A cute cat sits on a mat.',
        exampleTh: 'แมวน่ารักนั่งอยู่บนเสื่อ',
        distractors: [
          { word: 'hat', emoji: '🎩', th: 'หมวก' },
          { word: 'bat', emoji: '🦇', th: 'ค้างคาว' }
        ],
        rhymesWith: ['hat', 'bat', 'mat']
      },
      {
        id: 'dog',
        word: 'dog',
        th: 'สุนัข',
        emoji: '🐶',
        ipa: '/dɒɡ/',
        rhymeFamily: '-og',
        phonemes: [
          { tile: 'd', sound: '/d/', speak: 'duh' },
          { tile: 'o', sound: '/ɒ/', speak: 'ooh' },
          { tile: 'g', sound: '/ɡ/', speak: 'guh' }
        ],
        exampleEn: 'The happy dog jumps over a log.',
        exampleTh: 'สุนัขแสนสุขกระโดดข้ามขอนไม้',
        distractors: [
          { word: 'frog', emoji: '🐸', th: 'กบ' },
          { word: 'log', emoji: '🪵', th: 'ขอนไม้' }
        ],
        rhymesWith: ['log', 'frog', 'fog']
      },
      {
        id: 'sun',
        word: 'sun',
        th: 'พระอาทิตย์',
        emoji: '☀️',
        ipa: '/sʌn/',
        rhymeFamily: '-un',
        phonemes: [
          { tile: 's', sound: '/s/', speak: 'sss' },
          { tile: 'u', sound: '/ʌ/', speak: 'uh' },
          { tile: 'n', sound: '/n/', speak: 'nnn' }
        ],
        exampleEn: 'The bright sun shines for fun.',
        exampleTh: 'พระอาทิตย์สดใสส่องแสงอย่างสนุกสนาน',
        distractors: [
          { word: 'bun', emoji: '🥐', th: 'ขนมปังก้อน' },
          { word: 'run', emoji: '🏃', th: 'วิ่ง' }
        ],
        rhymesWith: ['bun', 'run', 'fun']
      },
      {
        id: 'pig',
        word: 'pig',
        th: 'หมู',
        emoji: '🐷',
        ipa: '/pɪɡ/',
        rhymeFamily: '-ig',
        phonemes: [
          { tile: 'p', sound: '/p/', speak: 'puh' },
          { tile: 'i', sound: '/ɪ/', speak: 'ih' },
          { tile: 'g', sound: '/ɡ/', speak: 'guh' }
        ],
        exampleEn: 'A pink pig loves to dig.',
        exampleTh: 'หมูสีชมพูชอบขุดดิน',
        distractors: [
          { word: 'wig', emoji: '💇', th: 'วิกผม' },
          { word: 'fig', emoji: '🫐', th: 'ลูกมะเดื่อ' }
        ],
        rhymesWith: ['big', 'dig', 'wig']
      },
      {
        id: 'bed',
        word: 'bed',
        th: 'เตียงนอน',
        emoji: '🛏️',
        ipa: '/bed/',
        rhymeFamily: '-ed',
        phonemes: [
          { tile: 'b', sound: '/b/', speak: 'buh' },
          { tile: 'e', sound: '/e/', speak: 'eh' },
          { tile: 'd', sound: '/d/', speak: 'duh' }
        ],
        exampleEn: 'I sleep on a soft red bed.',
        exampleTh: 'ฉันนอนหลับบนเตียงสีแดงนุ่มๆ',
        distractors: [
          { word: 'red', emoji: '🟥', th: 'สีแดง' },
          { word: 'sled', emoji: '🛷', th: 'เลื่อนหิมะ' }
        ],
        rhymesWith: ['red', 'sled', 'fed']
      },
      {
        id: 'hat',
        word: 'hat',
        th: 'หมวก',
        emoji: '🎩',
        ipa: '/hæt/',
        rhymeFamily: '-at',
        phonemes: [
          { tile: 'h', sound: '/h/', speak: 'huh' },
          { tile: 'a', sound: '/æ/', speak: 'aah' },
          { tile: 't', sound: '/t/', speak: 'tuh' }
        ],
        exampleEn: 'Look at the tall magic hat!',
        exampleTh: 'ดูหมวกวิเศษใบสูงใบนั้นสิ!',
        distractors: [
          { word: 'cat', emoji: '🐱', th: 'แมว' },
          { word: 'rat', emoji: '🐭', th: 'หนู' }
        ],
        rhymesWith: ['cat', 'bat', 'rat']
      }
    ]
  },
  {
    id: 'magic-digraphs',
    title: 'Magic Digraphs',
    titleTh: 'คู่เสียงมหัศจรรย์ (sh, ch, th, wh)',
    badgeEmoji: '✨',
    color: '#8b5cf6',
    minLevel: 1,
    maxLevel: 3,
    descriptionTh: 'ตัวอักษร 2 ตัวจับมือกันเกิดเสียงใหม่ เช่น sh-i-p → ship',
    rewardSticker: {
      id: 'stk_phonics_wand',
      emoji: '🪄',
      name: 'คทาเวทมนตร์โฟนิกส์',
      enName: 'Magic Digraph Wand',
      rarity: 'rare',
      unitId: 'magic-digraphs'
    },
    words: [
      {
        id: 'ship',
        word: 'ship',
        th: 'เรือใหญ่',
        emoji: '🚢',
        ipa: '/ʃɪp/',
        rhymeFamily: '-ip',
        phonemes: [
          { tile: 'sh', sound: '/ʃ/', speak: 'shh' },
          { tile: 'i', sound: '/ɪ/', speak: 'ih' },
          { tile: 'p', sound: '/p/', speak: 'puh' }
        ],
        exampleEn: 'The big ship sails on the sea.',
        exampleTh: 'เรือลำใหญ่แล่นไปบนท้องทะเล',
        distractors: [
          { word: 'chip', emoji: '🍟', th: 'มันฝรั่งแผ่น' },
          { word: 'lip', emoji: '👄', th: 'ริมฝีปาก' }
        ],
        rhymesWith: ['chip', 'trip', 'dip']
      },
      {
        id: 'fish',
        word: 'fish',
        th: 'ปลา',
        emoji: '🐟',
        ipa: '/fɪʃ/',
        rhymeFamily: '-ish',
        phonemes: [
          { tile: 'f', sound: '/f/', speak: 'fff' },
          { tile: 'i', sound: '/ɪ/', speak: 'ih' },
          { tile: 'sh', sound: '/ʃ/', speak: 'shh' }
        ],
        exampleEn: 'A blue fish swims in the dish.',
        exampleTh: 'ปลาสีฟ้าว่ายน้ำอยู่ในชาม',
        distractors: [
          { word: 'dish', emoji: '🍽️', th: 'จาน' },
          { word: 'wish', emoji: '🌠', th: 'อธิษฐาน' }
        ],
        rhymesWith: ['dish', 'wish', 'swish']
      },
      {
        id: 'chick',
        word: 'chick',
        th: 'ลูกเจี๊ยบ',
        emoji: '🐥',
        ipa: '/tʃɪk/',
        rhymeFamily: '-ick',
        phonemes: [
          { tile: 'ch', sound: '/tʃ/', speak: 'chuh' },
          { tile: 'i', sound: '/ɪ/', speak: 'ih' },
          { tile: 'ck', sound: '/k/', speak: 'kuh' }
        ],
        exampleEn: 'The yellow chick says cheep-cheep!',
        exampleTh: 'ลูกเจี๊ยบสีเหลืองร้องจิ๊บๆ!',
        distractors: [
          { word: 'stick', emoji: '🪵', th: 'กิ่งไม้' },
          { word: 'brick', emoji: '🧱', th: 'ก้อนอิฐ' }
        ],
        rhymesWith: ['kick', 'stick', 'quick']
      },
      {
        id: 'whale',
        word: 'whale',
        th: 'วาฬ',
        emoji: '🐳',
        ipa: '/weɪl/',
        rhymeFamily: '-ale',
        phonemes: [
          { tile: 'wh', sound: '/w/', speak: 'wuh' },
          { tile: 'a', sound: '/eɪ/', speak: 'ay' },
          { tile: 'l', sound: '/l/', speak: 'lll' },
          { tile: 'e', sound: '(magic-e)', speak: 'magic e' }
        ],
        exampleEn: 'A giant whale splashes in the waves.',
        exampleTh: 'วาฬยักษ์สาดน้ำท่ามกลางเกลียวคลื่น',
        distractors: [
          { word: 'snail', emoji: '🐌', th: 'หอยทาก' },
          { word: 'tail', emoji: '🦊', th: 'หาง' }
        ],
        rhymesWith: ['tail', 'sail', 'pale']
      },
      {
        id: 'cheese',
        word: 'cheese',
        th: 'ชีส',
        emoji: '🧀',
        ipa: '/tʃiːz/',
        rhymeFamily: '-eese',
        phonemes: [
          { tile: 'ch', sound: '/tʃ/', speak: 'chuh' },
          { tile: 'ee', sound: '/iː/', speak: 'eee' },
          { tile: 'se', sound: '/z/', speak: 'zzz' }
        ],
        exampleEn: 'Say cheese and smile with please!',
        exampleTh: 'พูดว่าชีสแล้วยิ้มกว้างๆ นะ!',
        distractors: [
          { word: 'bees', emoji: '🐝', th: 'ผึ้ง' },
          { word: 'trees', emoji: '🌳', th: 'ต้นไม้' }
        ],
        rhymesWith: ['please', 'breeze', 'freeze']
      },
      {
        id: 'shell',
        word: 'shell',
        th: 'เปลือกหอย',
        emoji: '🐚',
        ipa: '/ʃel/',
        rhymeFamily: '-ell',
        phonemes: [
          { tile: 'sh', sound: '/ʃ/', speak: 'shh' },
          { tile: 'e', sound: '/e/', speak: 'eh' },
          { tile: 'll', sound: '/l/', speak: 'lll' }
        ],
        exampleEn: 'I found a pink shell by the bell.',
        exampleTh: 'ฉันเจอเปลือกหอยสีชมพูข้างกระดิ่ง',
        distractors: [
          { word: 'bell', emoji: '🔔', th: 'กระดิ่ง' },
          { word: 'well', emoji: '🪣', th: 'บ่อน้ำ' }
        ],
        rhymesWith: ['bell', 'well', 'tell']
      }
    ]
  },
  {
    id: 'super-blends',
    title: 'Super Consonant Blends',
    titleTh: 'พลังเสียงควบกล้ำ (st, tr, fr, fl, cr, gr)',
    badgeEmoji: '⚡',
    color: '#10b981',
    minLevel: 2,
    maxLevel: 4,
    descriptionTh: 'ควบเสียงพยัญชนะให้ลื่นไหลเหมือนเจ้าของภาษา เช่น st-a-r → star',
    rewardSticker: {
      id: 'stk_phonics_bolt',
      emoji: '⚡',
      name: 'สายฟ้าเสียงควบ',
      enName: 'Super Blend Bolt',
      rarity: 'epic',
      unitId: 'super-blends'
    },
    words: [
      {
        id: 'star',
        word: 'star',
        th: 'ดวงดาว',
        emoji: '⭐',
        ipa: '/stɑːr/',
        rhymeFamily: '-ar',
        phonemes: [
          { tile: 'st', sound: '/st/', speak: 'stuh' },
          { tile: 'a', sound: '/ɑː/', speak: 'aah' },
          { tile: 'r', sound: '/r/', speak: 'rrr' }
        ],
        exampleEn: 'A gold star shines very far.',
        exampleTh: 'ดาวสีทองส่องประกายอยู่ไกลแสนไกล',
        distractors: [
          { word: 'car', emoji: '🚗', th: 'รถยนต์' },
          { word: 'jar', emoji: '🫙', th: 'ขวดโหล' }
        ],
        rhymesWith: ['car', 'jar', 'far']
      },
      {
        id: 'tree',
        word: 'tree',
        th: 'ต้นไม้',
        emoji: '🌳',
        ipa: '/triː/',
        rhymeFamily: '-ee',
        phonemes: [
          { tile: 'tr', sound: '/tr/', speak: 'truh' },
          { tile: 'ee', sound: '/iː/', speak: 'eee' }
        ],
        exampleEn: 'A tall green tree waves at me.',
        exampleTh: 'ต้นไม้สีเขียวต้นสูงโบกมือให้ฉัน',
        distractors: [
          { word: 'bee', emoji: '🐝', th: 'ผึ้ง' },
          { word: 'key', emoji: '🔑', th: 'กุญแจ' }
        ],
        rhymesWith: ['bee', 'see', 'free']
      },
      {
        id: 'frog',
        word: 'frog',
        th: 'กบ',
        emoji: '🐸',
        ipa: '/frɒɡ/',
        rhymeFamily: '-og',
        phonemes: [
          { tile: 'fr', sound: '/fr/', speak: 'fruh' },
          { tile: 'o', sound: '/ɒ/', speak: 'ooh' },
          { tile: 'g', sound: '/ɡ/', speak: 'guh' }
        ],
        exampleEn: 'The green frog hops on a log.',
        exampleTh: 'กบสีเขียวกระโดดขึ้นบนขอนไม้',
        distractors: [
          { word: 'dog', emoji: '🐶', th: 'สุนัข' },
          { word: 'fog', emoji: '🌫️', th: 'หมอก' }
        ],
        rhymesWith: ['dog', 'log', 'fog']
      },
      {
        id: 'flag',
        word: 'flag',
        th: 'ธง',
        emoji: '🚩',
        ipa: '/flæɡ/',
        rhymeFamily: '-ag',
        phonemes: [
          { tile: 'fl', sound: '/fl/', speak: 'fluh' },
          { tile: 'a', sound: '/æ/', speak: 'aah' },
          { tile: 'g', sound: '/ɡ/', speak: 'guh' }
        ],
        exampleEn: 'We wave the bright flag by the bag.',
        exampleTh: 'พวกเราโบกธงสดใสข้างกระเป๋า',
        distractors: [
          { word: 'bag', emoji: '👜', th: 'กระเป๋า' },
          { word: 'tag', emoji: '🏷️', th: 'ป้ายชื่อ' }
        ],
        rhymesWith: ['bag', 'tag', 'wag']
      },
      {
        id: 'crab',
        word: 'crab',
        th: 'ปู',
        emoji: '🦀',
        ipa: '/kræb/',
        rhymeFamily: '-ab',
        phonemes: [
          { tile: 'cr', sound: '/kr/', speak: 'kruh' },
          { tile: 'a', sound: '/æ/', speak: 'aah' },
          { tile: 'b', sound: '/b/', speak: 'buh' }
        ],
        exampleEn: 'A red crab walks on the sand.',
        exampleTh: 'ปูสีแดงเดินอยู่บนหาดทราย',
        distractors: [
          { word: 'cab', emoji: '🚕', th: 'รถแท็กซี่' },
          { word: 'lab', emoji: '🧪', th: 'ห้องทดลอง' }
        ],
        rhymesWith: ['cab', 'grab', 'lab']
      },
      {
        id: 'grape',
        word: 'grape',
        th: 'องุ่น',
        emoji: '🍇',
        ipa: '/ɡreɪp/',
        rhymeFamily: '-ape',
        phonemes: [
          { tile: 'gr', sound: '/ɡr/', speak: 'gruh' },
          { tile: 'a', sound: '/eɪ/', speak: 'ay' },
          { tile: 'p', sound: '/p/', speak: 'puh' },
          { tile: 'e', sound: '(magic-e)', speak: 'magic e' }
        ],
        exampleEn: 'This sweet purple grape is great!',
        exampleTh: 'องุ่นสีม่วงหวานฉ่ำลูกนี้อร่อยมาก!',
        distractors: [
          { word: 'tape', emoji: '📼', th: 'เทป' },
          { word: 'cape', emoji: '🦸', th: 'ผ้าคลุม' }
        ],
        rhymesWith: ['cape', 'tape', 'shape']
      }
    ]
  },
  {
    id: 'long-magic-e',
    title: 'Long Vowels & Magic-E',
    titleTh: 'สระเสียงยาว & พลัง Magic-E',
    badgeEmoji: '👑',
    color: '#ec4899',
    minLevel: 2,
    maxLevel: 6,
    descriptionTh: 'รู้จักตัว E วิเศษท้ายคำที่เปลี่ยนเสียงสระให้ยาวขึ้น เช่น c-a-k-e → cake',
    rewardSticker: {
      id: 'stk_phonics_crown',
      emoji: '👑',
      name: 'มงกุฎราชันย์โฟนิกส์',
      enName: 'Magic-E Crown',
      rarity: 'legendary',
      unitId: 'long-magic-e'
    },
    words: [
      {
        id: 'cake',
        word: 'cake',
        th: 'เค้ก',
        emoji: '🎂',
        ipa: '/keɪk/',
        rhymeFamily: '-ake',
        phonemes: [
          { tile: 'c', sound: '/k/', speak: 'kuh' },
          { tile: 'a', sound: '/eɪ/', speak: 'ay' },
          { tile: 'k', sound: '/k/', speak: 'kuh' },
          { tile: 'e', sound: '(magic-e)', speak: 'magic e' }
        ],
        exampleEn: 'We bake a sweet birthday cake!',
        exampleTh: 'พวกเราอบเค้กวันเกิดแสนหวาน!',
        distractors: [
          { word: 'snake', emoji: '🐍', th: 'งู' },
          { word: 'lake', emoji: '🏞️', th: 'ทะเลสาบ' }
        ],
        rhymesWith: ['bake', 'lake', 'snake']
      },
      {
        id: 'bike',
        word: 'bike',
        th: 'จักรยาน',
        emoji: '🚲',
        ipa: '/baɪk/',
        rhymeFamily: '-ike',
        phonemes: [
          { tile: 'b', sound: '/b/', speak: 'buh' },
          { tile: 'i', sound: '/aɪ/', speak: 'eye' },
          { tile: 'k', sound: '/k/', speak: 'kuh' },
          { tile: 'e', sound: '(magic-e)', speak: 'magic e' }
        ],
        exampleEn: 'I like to ride my shiny bike.',
        exampleTh: 'ฉันชอบปั่นจักรยานคันเงาวับของฉัน',
        distractors: [
          { word: 'kite', emoji: '🪁', th: 'ว่าว' },
          { word: 'hike', emoji: '🥾', th: 'เดินป่า' }
        ],
        rhymesWith: ['like', 'hike', 'mike']
      },
      {
        id: 'kite',
        word: 'kite',
        th: 'ว่าว',
        emoji: '🪁',
        ipa: '/kaɪt/',
        rhymeFamily: '-ite',
        phonemes: [
          { tile: 'k', sound: '/k/', speak: 'kuh' },
          { tile: 'i', sound: '/aɪ/', speak: 'eye' },
          { tile: 't', sound: '/t/', speak: 'tuh' },
          { tile: 'e', sound: '(magic-e)', speak: 'magic e' }
        ],
        exampleEn: 'The bright kite flies high in the sky!',
        exampleTh: 'ว่าวสีสดใสลอยสูงขึ้นไปบนท้องฟ้า!',
        distractors: [
          { word: 'bike', emoji: '🚲', th: 'จักรยาน' },
          { word: 'bite', emoji: '🍎', th: 'กัด' }
        ],
        rhymesWith: ['bite', 'white', 'bright']
      },
      {
        id: 'rose',
        word: 'rose',
        th: 'ดอกกุหลาบ',
        emoji: '🌹',
        ipa: '/roʊz/',
        rhymeFamily: '-ose',
        phonemes: [
          { tile: 'r', sound: '/r/', speak: 'rrr' },
          { tile: 'o', sound: '/oʊ/', speak: 'oh' },
          { tile: 's', sound: '/z/', speak: 'zzz' },
          { tile: 'e', sound: '(magic-e)', speak: 'magic e' }
        ],
        exampleEn: 'Smell the red rose with your nose!',
        exampleTh: 'ดมดอกกุหลาบสีแดงด้วยจมูกของเธอสิ!',
        distractors: [
          { word: 'nose', emoji: '👃', th: 'จมูก' },
          { word: 'hose', emoji: '🚿', th: 'สายยาง' }
        ],
        rhymesWith: ['nose', 'hose', 'pose']
      },
      {
        id: 'cube',
        word: 'cube',
        th: 'ลูกบาศก์',
        emoji: '🧊',
        ipa: '/kjuːb/',
        rhymeFamily: '-ube',
        phonemes: [
          { tile: 'c', sound: '/k/', speak: 'kuh' },
          { tile: 'u', sound: '/juː/', speak: 'yoo' },
          { tile: 'b', sound: '/b/', speak: 'buh' },
          { tile: 'e', sound: '(magic-e)', speak: 'magic e' }
        ],
        exampleEn: 'An ice cube slides down the tube.',
        exampleTh: 'ก้อนน้ำแข็งสี่เหลี่ยมไถลลงมาในท่อ',
        distractors: [
          { word: 'tube', emoji: '🧪', th: 'หลอด' },
          { word: 'dice', emoji: '🎲', th: 'ลูกเต๋า' }
        ],
        rhymesWith: ['tube', 'rube']
      },
      {
        id: 'train',
        word: 'train',
        th: 'รถไฟ',
        emoji: '🚆',
        ipa: '/treɪn/',
        rhymeFamily: '-ain',
        phonemes: [
          { tile: 'tr', sound: '/tr/', speak: 'truh' },
          { tile: 'ai', sound: '/eɪ/', speak: 'ay' },
          { tile: 'n', sound: '/n/', speak: 'nnn' }
        ],
        exampleEn: 'The fast train speeds through the rain!',
        exampleTh: 'รถไฟความเร็วสูงวิ่งฝ่าสายฝน!',
        distractors: [
          { word: 'rain', emoji: '🌧️', th: 'ฝน' },
          { word: 'brain', emoji: '🧠', th: 'สมอง' }
        ],
        rhymesWith: ['rain', 'brain', 'chain']
      }
    ]
  },
  {
    id: 'r-controlled',
    title: 'Bossy-R Adventure',
    titleTh: 'พลังตัว R เปลี่ยนเสียงสระ (ar, or, ir, ur)',
    badgeEmoji: '🚗',
    color: '#0ea5e9',
    minLevel: 2,
    maxLevel: 5,
    descriptionTh: 'เรียนรู้เมื่อตัว R ต่อท้ายสระ เสียงสระจะเปลี่ยนใหม่ เช่น c-ar → car, b-ir-d → bird',
    rewardSticker: {
      id: 'stk_phonics_car',
      emoji: '🏎️',
      name: 'รถแข่ง Bossy-R',
      enName: 'Bossy-R Racer',
      rarity: 'epic',
      unitId: 'r-controlled'
    },
    words: [
      {
        id: 'car',
        word: 'car',
        th: 'รถยนต์',
        emoji: '🚗',
        ipa: '/kɑːr/',
        rhymeFamily: '-ar',
        phonemes: [
          { tile: 'c', sound: '/k/', speak: 'kuh' },
          { tile: 'ar', sound: '/ɑːr/', speak: 'are' }
        ],
        exampleEn: 'The fast red car drives very far.',
        exampleTh: 'รถสีแดงคันเร็วขับไปได้ไกลมาก',
        distractors: [
          { word: 'star', emoji: '⭐', th: 'ดวงดาว' },
          { word: 'jar', emoji: '🫙', th: 'โหลแก้ว' }
        ],
        rhymesWith: ['star', 'far', 'jar']
      },
      {
        id: 'park',
        word: 'park',
        th: 'สวนสาธารณะ',
        emoji: '🏞️',
        ipa: '/pɑːrk/',
        rhymeFamily: '-ark',
        phonemes: [
          { tile: 'p', sound: '/p/', speak: 'puh' },
          { tile: 'ar', sound: '/ɑːr/', speak: 'are' },
          { tile: 'k', sound: '/k/', speak: 'kuh' }
        ],
        exampleEn: 'We love to play in the sunny park.',
        exampleTh: 'พวกเราชอบไปเล่นในสวนสาธารณะแดดอุ่น',
        distractors: [
          { word: 'bark', emoji: '🐕', th: 'เห่า' },
          { word: 'dark', emoji: '🌑', th: 'มืด' }
        ],
        rhymesWith: ['bark', 'dark', 'mark']
      },
      {
        id: 'corn',
        word: 'corn',
        th: 'ข้าวโพด',
        emoji: '🌽',
        ipa: '/kɔːrn/',
        rhymeFamily: '-orn',
        phonemes: [
          { tile: 'c', sound: '/k/', speak: 'kuh' },
          { tile: 'or', sound: '/ɔːr/', speak: 'or' },
          { tile: 'n', sound: '/n/', speak: 'nnn' }
        ],
        exampleEn: 'Sweet yellow corn is yummy to eat.',
        exampleTh: 'ข้าวโพดสีเหลืองหวานอร่อยมาก',
        distractors: [
          { word: 'horn', emoji: '📯', th: 'แตร' },
          { word: 'born', emoji: '👶', th: 'เกิด' }
        ],
        rhymesWith: ['horn', 'born', 'thorn']
      },
      {
        id: 'fork',
        word: 'fork',
        th: 'ส้อม',
        emoji: '🍴',
        ipa: '/fɔːrk/',
        rhymeFamily: '-ork',
        phonemes: [
          { tile: 'f', sound: '/f/', speak: 'fff' },
          { tile: 'or', sound: '/ɔːr/', speak: 'or' },
          { tile: 'k', sound: '/k/', speak: 'kuh' }
        ],
        exampleEn: 'I eat noodles with a shiny fork.',
        exampleTh: 'หนูกินก๋วยเตี๋ยวด้วยส้อมเงางาม',
        distractors: [
          { word: 'cork', emoji: '🍾', th: 'จุกไม้ก๊อก' },
          { word: 'pork', emoji: '🥩', th: 'เนื้อหมู' }
        ],
        rhymesWith: ['cork', 'pork', 'stork']
      },
      {
        id: 'bird',
        word: 'bird',
        th: 'นก',
        emoji: '🐦',
        ipa: '/bɜːrd/',
        rhymeFamily: '-ird',
        phonemes: [
          { tile: 'b', sound: '/b/', speak: 'buh' },
          { tile: 'ir', sound: '/ɜːr/', speak: 'err' },
          { tile: 'd', sound: '/d/', speak: 'duh' }
        ],
        exampleEn: 'A tiny blue bird sings in the tree.',
        exampleTh: 'นกสีฟ้าตัวน้อยร้องเพลงบนต้นไม้',
        distractors: [
          { word: 'girl', emoji: '👧', th: 'เด็กผู้หญิง' },
          { word: 'fish', emoji: '🐟', th: 'ปลา' }
        ],
        rhymesWith: ['third', 'word', 'heard']
      },
      {
        id: 'surf',
        word: 'surf',
        th: 'เล่นเซิร์ฟ',
        emoji: '🏄',
        ipa: '/sɜːrf/',
        rhymeFamily: '-urf',
        phonemes: [
          { tile: 's', sound: '/s/', speak: 'sss' },
          { tile: 'ur', sound: '/ɜːr/', speak: 'err' },
          { tile: 'f', sound: '/f/', speak: 'fff' }
        ],
        exampleEn: 'Watch the puppy surf on the waves!',
        exampleTh: 'ดูลูกหมาน้อยเล่นเซิร์ฟบนเกลียวคลื่นสิ!',
        distractors: [
          { word: 'turn', emoji: '🔄', th: 'หมุน' },
          { word: 'curl', emoji: '➰', th: 'ม้วน' }
        ],
        rhymesWith: ['turf']
      }
    ]
  },
  {
    id: 'vowel-teams',
    title: 'Dream Vowel Teams',
    titleTh: 'คู่สระพลังเสียงยาว (ee, ea, oa, ai, oo)',
    badgeEmoji: '⛵',
    color: '#14b8a6',
    minLevel: 3,
    maxLevel: 6,
    descriptionTh: 'สระ 2 ตัวเดินจับมือกันออกเสียงยาวชัดเจน เช่น b-oa-t → boat, m-oo-n → moon',
    rewardSticker: {
      id: 'stk_phonics_boat',
      emoji: '⛵',
      name: 'เรือใบคู่สระ',
      enName: 'Vowel Team Sailboat',
      rarity: 'legendary',
      unitId: 'vowel-teams'
    },
    words: [
      {
        id: 'bee',
        word: 'bee',
        th: 'ผึ้ง',
        emoji: '🐝',
        ipa: '/biː/',
        rhymeFamily: '-ee',
        phonemes: [
          { tile: 'b', sound: '/b/', speak: 'buh' },
          { tile: 'ee', sound: '/iː/', speak: 'ee' }
        ],
        exampleEn: 'The busy bee visits a yellow flower.',
        exampleTh: 'ผึ้งน้อยขยันบินไปหาน้ำหวานจากดอกไม้สีเหลือง',
        distractors: [
          { word: 'tree', emoji: '🌳', th: 'ต้นไม้' },
          { word: 'sea', emoji: '🌊', th: 'ทะเล' }
        ],
        rhymesWith: ['tree', 'see', 'sea']
      },
      {
        id: 'leaf',
        word: 'leaf',
        th: 'ใบไม้',
        emoji: '🍃',
        ipa: '/liːf/',
        rhymeFamily: '-eaf',
        phonemes: [
          { tile: 'l', sound: '/l/', speak: 'lll' },
          { tile: 'ea', sound: '/iː/', speak: 'ee' },
          { tile: 'f', sound: '/f/', speak: 'fff' }
        ],
        exampleEn: 'A green leaf floats down the stream.',
        exampleTh: 'ใบไม้สีเขียวลอยไปตามสายน้ำ',
        distractors: [
          { word: 'read', emoji: '📖', th: 'อ่าน' },
          { word: 'bean', emoji: '🫘', th: 'ถั่ว' }
        ],
        rhymesWith: ['beef', 'chief', 'reef']
      },
      {
        id: 'boat',
        word: 'boat',
        th: 'เรือ',
        emoji: '⛵',
        ipa: '/boʊt/',
        rhymeFamily: '-oat',
        phonemes: [
          { tile: 'b', sound: '/b/', speak: 'buh' },
          { tile: 'oa', sound: '/oʊ/', speak: 'oh' },
          { tile: 't', sound: '/t/', speak: 'tuh' }
        ],
        exampleEn: 'We sail a little boat across the lake.',
        exampleTh: 'พวกเราแล่นเรือลำน้อยข้ามทะเลสาบ',
        distractors: [
          { word: 'goat', emoji: '🐐', th: 'แพะ' },
          { word: 'coat', emoji: '🧥', th: 'เสื้อโค้ต' }
        ],
        rhymesWith: ['goat', 'coat', 'float']
      },
      {
        id: 'rain',
        word: 'rain',
        th: 'ฝน',
        emoji: '🌧️',
        ipa: '/reɪn/',
        rhymeFamily: '-ain',
        phonemes: [
          { tile: 'r', sound: '/r/', speak: 'rrr' },
          { tile: 'ai', sound: '/eɪ/', speak: 'ay' },
          { tile: 'n', sound: '/n/', speak: 'nnn' }
        ],
        exampleEn: 'The soft rain brings a bright rainbow.',
        exampleTh: 'ฝนตกเบาๆ พาสายรุ้งสดใสมาด้วย',
        distractors: [
          { word: 'train', emoji: '🚆', th: 'รถไฟ' },
          { word: 'tail', emoji: '🐒', th: 'หาง' }
        ],
        rhymesWith: ['train', 'chain', 'pain']
      },
      {
        id: 'moon',
        word: 'moon',
        th: 'ดวงจันทร์',
        emoji: '🌙',
        ipa: '/muːn/',
        rhymeFamily: '-oon',
        phonemes: [
          { tile: 'm', sound: '/m/', speak: 'mmm' },
          { tile: 'oo', sound: '/uː/', speak: 'ooo' },
          { tile: 'n', sound: '/n/', speak: 'nnn' }
        ],
        exampleEn: 'The glowing moon shines at bedtime.',
        exampleTh: 'ดวงจันทร์ส่องแสงอ่อนๆ เวลาก่อนนอน',
        distractors: [
          { word: 'spoon', emoji: '🥄', th: 'ช้อน' },
          { word: 'star', emoji: '⭐', th: 'ดาว' }
        ],
        rhymesWith: ['spoon', 'soon', 'noon']
      },
      {
        id: 'book',
        word: 'book',
        th: 'หนังสือ',
        emoji: '📘',
        ipa: '/bʊk/',
        rhymeFamily: '-ook',
        phonemes: [
          { tile: 'b', sound: '/b/', speak: 'buh' },
          { tile: 'oo', sound: '/ʊ/', speak: 'uh' },
          { tile: 'k', sound: '/k/', speak: 'kuh' }
        ],
        exampleEn: 'Open your magic book and read with me!',
        exampleTh: 'เปิดหนังสือวิเศษแล้วอ่านไปด้วยกันนะ!',
        distractors: [
          { word: 'look', emoji: '👀', th: 'มอง' },
          { word: 'cook', emoji: '👨‍🍳', th: 'ทำอาหาร' }
        ],
        rhymesWith: ['look', 'cook', 'hook']
      }
    ]
  }
];

const PHONICS_STICKERS = PHONICS_UNITS.map((u) => u.rewardSticker);

const PHONICS_UNIT_MAP = new Map(PHONICS_UNITS.map((u) => [u.id, u]));

/**
 * Retrieve a phonics unit by id.
 * @param {string} id
 * @returns {object|null}
 */
function getPhonicsUnit(id) {
  return PHONICS_UNIT_MAP.get(id) || null;
}

/**
 * Return all phonics units.
 * @returns {Array<object>}
 */
function listPhonicsUnits() {
  return PHONICS_UNITS;
}

/**
 * Pick 1 phonics unit suited to the student's level and 3 shuffled words
 * for 1-on-1 classroom `phonics-blender` mode.
 * @param {number} [level=1]
 * @returns {object}
 */
function pickClassroomPhonicsRound(level = 1) {
  const numLevel = Number.isFinite(Number(level)) ? Number(level) : 1;
  const eligible = PHONICS_UNITS.filter(
    (u) => numLevel >= u.minLevel && numLevel <= u.maxLevel
  );
  const pool = eligible.length ? eligible : PHONICS_UNITS;
  const unit = pool[Math.floor(Math.random() * pool.length)];

  const wordsCopy = unit.words.slice();
  for (let i = wordsCopy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [wordsCopy[i], wordsCopy[j]] = [wordsCopy[j], wordsCopy[i]];
  }

  return {
    mode: 'phonics-blender',
    unitId: unit.id,
    title: unit.title,
    titleTh: unit.titleTh,
    badgeEmoji: unit.badgeEmoji,
    color: unit.color,
    rewardSticker: unit.rewardSticker,
    unit,
    words: wordsCopy.slice(0, 3)
  };
}

module.exports = {
  PHONICS_UNITS,
  PHONICS_UNIT_MAP,
  PHONICS_STICKERS,
  getPhonicsUnit,
  listPhonicsUnits,
  pickClassroomPhonicsRound
};
