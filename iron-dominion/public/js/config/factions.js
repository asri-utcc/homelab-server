// Factions, Hero Commanders, Superweapons, and Tech Upgrades
// Fusion of Red Alert asymmetrical military warfare & Three Kingdoms strategic doctrines

export const FACTIONS = {
  jade: {
    id: 'jade',
    archStyle: 'chinese',
    civLabel: 'จีนสามก๊ก • ปราสาทเก๋งหยก',
    name: 'ราชวงศ์มังกรหยก',
    enName: 'Jade Dynasty',
    motto: 'กลยุทธ์สามก๊ก เพลิงผาแดง ค่ายกลไร้พ่าย',
    color: '#239e6d',
    accent: '#ffd166',
    dark: '#144d36',
    emblem: '🐉',
    bonuses: {
      rangeMult: 1.05,
      powerMult: 1.05,
      armorMult: 1.05,
      costMult: 0.96,
      formationMult: 1.35,
      fireMult: 1.35
    },
    traits: [
      'สถาปัตยกรรมเก๋งจีนหลังคาหยก • โบนัสกระบวนทัพ +35%',
      'อาวุธไฟแรงขึ้น 35% จุดไฟเผาป่าตามทิศลมได้',
      'หอเพลิงมังกร + รถจรวดจูกัด + แม่ทัพขงเบ้งทรงอาชา'
    ],
    uniqueDefense: 'flame_tower',
    uniqueUnit: 'zhuge_rocket',
    hero: {
      id: 'hero_zhuge',
      name: 'เสนาธิการจูกัด',
      title: 'มังกรหลับผู้หยั่งรู้ฟ้าดิน',
      mount: 'horse',
      skills: [
        {
          id: 'red_cliffs_fire',
          name: 'อัคคีผาแดง',
          desc: 'จุดพายุเพลิงพัดตามทิศลม เผาทัพ ป้อม และทำลายขวัญศัตรู',
          cooldown: 34,
          icon: '🔥'
        },
        {
          id: 'eight_trigrams',
          name: 'ค่ายกลแปดทิศ',
          desc: 'ฟื้นเลือด 35% + ฟื้นขวัญเต็ม + ลดดาเมจ 40% ให้ทัพในรัศมี',
          cooldown: 40,
          icon: '☯'
        }
      ]
    },
    superweapon: {
      id: 'dragon_firestorm',
      name: 'ค่ายกลเพลิงฟ้ามังกร',
      desc: 'ถล่มด้วยอุกกาบาตเพลิง 6 ลูกต่อเนื่อง สร้างทะเลไฟลุกลามตามลม',
      cooldown: 130,
      radius: 240,
      damage: 1350,
      color: '#ff9d2e'
    }
  },

  siam: {
    id: 'siam',
    archStyle: 'siam',
    civLabel: 'ศรีอยุธยา • พระปรางค์ทองคำ',
    name: 'อาณาจักรศรีอยุธยา',
    enName: 'Golden Siam',
    motto: 'ช้างศึกทรงเครื่อง กำแพงใบเสมา เกรียงไกรสุวรรณภูมิ',
    color: '#d99a26',
    accent: '#ffe27a',
    dark: '#6e450a',
    emblem: '🐘',
    bonuses: {
      rangeMult: 1.04,
      powerMult: 1.08,
      armorMult: 1.16,
      costMult: 0.97,
      formationMult: 1.2,
      fireMult: 1.1
    },
    traits: [
      'สถาปัตยกรรมอยุธยาช่อฟ้า-พระปรางค์ทอง • เกราะป้อมและทัพ +16%',
      'แม่ทัพทรงช้างศึก 3D + กองช้างศึกหุ้มเกราะทะลวงกำแพง',
      'ป้อมปืนใหญ่นารายณ์ทอง + พายุอสุนีบาตสุวรรณภูมิ'
    ],
    uniqueDefense: 'naga_cannon',
    uniqueUnit: 'war_elephant',
    hero: {
      id: 'hero_siam',
      name: 'สมเด็จจอมทัพสุวรรณภูมิ',
      title: 'ราชันย์ช้างศึกแห่งอโยธยา',
      mount: 'elephant',
      skills: [
        {
          id: 'golden_blessing',
          name: 'ขวัญชัยอโยธยา',
          desc: 'ปลุกขวัญทัพรอบช้างศึกเต็ม 100% + โล่ทองคำลดดาเมจ 55% และฟื้นพลัง 30%',
          cooldown: 36,
          icon: '👑'
        },
        {
          id: 'elephant_charge',
          name: 'คชสารทะลวงค่าย',
          desc: 'ระดมแรงกระแทกและปืนใหญ่หลวงถล่มจุดเป้าหมาย ทำลายขวัญศัตรูทั้งแถบ',
          cooldown: 28,
          icon: '🐘'
        }
      ]
    },
    superweapon: {
      id: 'garuda_storm',
      name: 'อสุนีบาตพญาครุฑ',
      desc: 'เรียกสายฟ้าสีทองฟาดถล่มพื้นที่เป้าหมายอย่างแม่นยำและรุนแรง',
      cooldown: 132,
      radius: 230,
      damage: 1520,
      color: '#ffd659'
    }
  },

  solar: {
    id: 'solar',
    archStyle: 'roman',
    civLabel: 'โรมันสุริยัน • วิหารหินอ่อน',
    name: 'จักรวรรดิโรมันสุริยัน',
    enName: 'Solar Imperium',
    motto: 'ระเบียบวินัยเหล็กกล้า ลำแสงแห่งวิหารสุริยัน',
    color: '#2e86de',
    accent: '#7cd4ff',
    dark: '#193b66',
    emblem: '☀',
    bonuses: {
      rangeMult: 1.12,
      powerMult: 1.15,
      armorMult: 1.06,
      costMult: 1.0,
      formationMult: 1.15,
      fireMult: 1.0
    },
    traits: [
      'สถาปัตยกรรมโรมันเสาหินอ่อน-โดมทอง • ระยะยิงไกล +12%',
      'กำลังผลิตโรงไฟฟ้า +15% • ทหารโล่สคูทุมโรมัน',
      'หอเลเซอร์ปริซึมชิ่งพลัง + รถถังปริซึม + แม่ทัพม้าขาว'
    ],
    uniqueDefense: 'prism_tower',
    uniqueUnit: 'prism_tank',
    hero: {
      id: 'hero_aurelia',
      name: 'จอมพลออเรเลีย',
      title: 'แม่ทัพแสงสุริยันแห่งโรม',
      mount: 'horse',
      skills: [
        {
          id: 'aegis_shield',
          name: 'โล่โครโนเอจิส',
          desc: 'สร้างเกราะพลังงานให้หน่วยรอบตัว 7 วินาที (-60% ดาเมจ)',
          cooldown: 38,
          icon: '🛡'
        },
        {
          id: 'precision_salvo',
          name: 'ลำแสงพิพากษา',
          desc: 'ยิงลำแสงเจาะเกราะถล่มจุดเป้าหมายจากฟ้า',
          cooldown: 28,
          icon: '⚡'
        }
      ]
    },
    superweapon: {
      id: 'ion_cannon',
      name: 'ปืนใหญ่วงโคจรสุริยัน',
      desc: 'ยิงลำแสงไอออนจากอวกาศทำลายฐานและทัพในรัศมีกว้าง',
      cooldown: 135,
      radius: 215,
      damage: 1480,
      color: '#5ecbff'
    }
  },

  crimson: {
    id: 'crimson',
    archStyle: 'gothic',
    civLabel: 'อัศวินเหล็ก • ปราสาทโกธิก',
    name: 'จักรวรรดิอัศวินเหล็ก',
    enName: 'Iron Syndicate',
    motto: 'ปราสาทศิลา เกราะอัศวินเหล็ก บดขยี้ทุกแนวรับ',
    color: '#d63e32',
    accent: '#ff8a6b',
    dark: '#631a15',
    emblem: '★',
    bonuses: {
      rangeMult: 1.0,
      powerMult: 1.0,
      armorMult: 1.18,
      costMult: 0.92,
      formationMult: 1.0,
      fireMult: 1.0
    },
    traits: [
      'ปราสาทศิลาโกธิกหอคอยสูง • เกราะรถถังและสิ่งก่อสร้าง +18%',
      'ต้นทุนสร้างกองทัพลดลง 8% • อัศวินเกราะเต็มตัว',
      'หอสายฟ้าเทสลาทะลุเกราะ + รถถังคู่ Apocalypse'
    ],
    uniqueDefense: 'tesla_coil',
    uniqueUnit: 'apocalypse_tank',
    hero: {
      id: 'hero_volkov',
      name: 'จอมพลโวลคอฟ',
      title: 'ราชสีห์อัศวินเกราะดำ',
      mount: 'horse',
      skills: [
        {
          id: 'iron_curtain',
          name: 'ม่านเหล็กอมตะ',
          desc: 'ให้ทัพรอบตัวเป็นอมตะชั่วคราว 6 วินาที!',
          cooldown: 45,
          icon: '⬛'
        },
        {
          id: 'siege_barrage',
          name: 'ห่าปืนใหญ่ทะลวงค่าย',
          desc: 'ระดมยิงระเบิดแรงสูงปูพรมพื้นที่เป้าหมาย',
          cooldown: 30,
          icon: '💥'
        }
      ]
    },
    superweapon: {
      id: 'nuclear_missile',
      name: 'ขีปนาวุธนิวเคลียร์',
      desc: 'ทำลายล้างวงกว้างและทิ้งเขตกัมมันตรังสีเผาผลาญต่อเนื่อง',
      cooldown: 150,
      radius: 250,
      damage: 1700,
      color: '#ff5c33'
    }
  },

  shogun: {
    id: 'shogun',
    archStyle: 'japanese',
    civLabel: 'ญี่ปุ่นซามูไร • ปราสาทเท็นชู',
    name: 'โชกุนอาทิตย์อุทัย',
    enName: 'Shogunate Dawn',
    motto: 'รวดเร็วดังสายลม ดุดันดั่งเปลวเพลิง มั่นคงดั่งขุนเขา',
    color: '#c43354',
    accent: '#ffb3c6',
    dark: '#571124',
    emblem: '⛩️',
    bonuses: {
      rangeMult: 1.08,
      powerMult: 1.06,
      armorMult: 1.04,
      costMult: 0.95,
      formationMult: 1.25,
      fireMult: 1.12
    },
    traits: [
      'ปราสาทซามูไรเท็นชู-ซุ้มโทริอิ-ซากุระ • กระบวนทัพ +25%',
      'นักรบซามูไรหมวกคาบูโตะธงหลัง + ทหารม้าทาเคดะความเร็วสูง',
      'หอปืนคาบศิลาอัสนี + พายุซากุระดาบสวรรค์'
    ],
    uniqueDefense: 'shogun_tower',
    uniqueUnit: 'samurai_cavalry',
    hero: {
      id: 'hero_takeda',
      name: 'โชกุนทาเคดะ',
      title: 'พยัคฆ์แห่งไคผู้ไร้พ่าย',
      mount: 'horse',
      skills: [
        {
          id: 'bushido_aura',
          name: 'จิตวิญญาณบูชิโด',
          desc: 'ฟื้นพลัง 30% + ฟื้นขวัญเต็ม + โล่คุ้มกัน 6 วินาทีให้ทัพรอบโชกุน',
          cooldown: 35,
          icon: '⚔'
        },
        {
          id: 'blade_storm',
          name: 'พายุคาตานะอัสนี',
          desc: 'ฟาดคลื่นดาบและระเบิดเพลิงถล่มแนวศัตรูในพื้นที่เป้าหมายอย่างเฉียบคม',
          cooldown: 26,
          icon: '🌸'
        }
      ]
    },
    superweapon: {
      id: 'divine_wind',
      name: 'พายุซากุระดาบสวรรค์',
      desc: 'เรียกพายุสายฟ้าและคมดาบถล่มล้างพื้นที่ศัตรู 5 ระลอกซ้อน',
      cooldown: 128,
      radius: 235,
      damage: 1460,
      color: '#ff6b9d'
    }
  },

  sultan: {
    id: 'sultan',
    archStyle: 'arabian',
    civLabel: 'อาหรับ-ออตโตมัน • โดมเทอร์ควอยซ์',
    name: 'สุลต่านทะเลทรายทอง',
    enName: 'Desert Sultanate',
    motto: 'ม้าศึกอาหรับดั่งสายลม โดมทองแห่งปัญญาและไฟกรีก',
    color: '#1299a8',
    accent: '#ffe07d',
    dark: '#0a4a54',
    emblem: '☪',
    bonuses: {
      rangeMult: 1.1,
      powerMult: 1.05,
      armorMult: 1.04,
      costMult: 0.94,
      formationMult: 1.12,
      fireMult: 1.28
    },
    traits: [
      'พระราชวังหินทราย-โดมเทอร์ควอยซ์-หอสุเหร่า • อาวุธไฟ +28%',
      'ระยะยิงไกล +10% • กองม้ามัมลุคอาหรับเจาะเกราะว่องไว',
      'หอไฟกรีกสุลต่าน + ปืนใหญ่ออตโตมันยักษ์'
    ],
    uniqueDefense: 'siphon_tower',
    uniqueUnit: 'mamluk_cavalry',
    hero: {
      id: 'hero_saladin',
      name: 'สุลต่านศอลาฮุดดีน',
      title: 'อินทรีแห่งทะเลทรายทอง',
      mount: 'horse',
      skills: [
        {
          id: 'desert_ambush',
          name: 'พายุทรายคุ้มทัพ',
          desc: 'กางเกราะทรายทองลดดาเมจ 55% นาน 7 วินาที + ฟื้นพลังทัพรอบสุลต่าน',
          cooldown: 36,
          icon: '🌙'
        },
        {
          id: 'crescent_salvo',
          name: 'ฝนไฟกรีกจันทรา',
          desc: 'ระดมยิงเปลวไฟกรีกเผาผลาญพื้นที่เป้าหมายและทำลายขวัญข้าศึก',
          cooldown: 29,
          icon: '🔥'
        }
      ]
    },
    superweapon: {
      id: 'great_bombard',
      name: 'ปืนใหญ่ออตโตมันยักษ์',
      desc: 'ยิงกระสุนปืนใหญ่เพลิงขนาดมหึมา 5 ลูกถล่มป้อมปราการเป็นจุณ',
      cooldown: 136,
      radius: 245,
      damage: 1580,
      color: '#2de2e6'
    }
  }
};

export const TECH_UPGRADES = [
  {
    id: 'composite_armor',
    name: 'เกราะคอมโพสิต',
    desc: 'เพิ่มพลังชีวิตยูนิตและป้อมปราการ +18%',
    cost: 650,
    reqTier: 2,
    icon: '🛡',
    maxLevel: 2
  },
  {
    id: 'depleted_shells',
    name: 'กระสุนเจาะเกราะ',
    desc: 'เพิ่มพลังโจมตียูนิตและป้อมปราการ +18%',
    cost: 700,
    reqTier: 2,
    icon: '🎯',
    maxLevel: 2
  },
  {
    id: 'overclock_logistics',
    name: 'ระบบขนส่งเทอร์โบ',
    desc: 'รถขุดแร่ขนแร่ได้มากขึ้น +25% และผลิตยูนิตไวขึ้น 18%',
    cost: 600,
    reqTier: 1,
    icon: '⚙',
    maxLevel: 2
  },
  {
    id: 'art_of_war',
    name: 'พิชัยสงครามสามก๊ก',
    desc: 'เพิ่มความเร็วเคลื่อนที่ +14%, โบนัสที่สูง/ป่า และขวัญกำลังใจแข็งแกร่งขึ้น',
    cost: 550,
    reqTier: 1,
    icon: '📜',
    maxLevel: 2
  },
  {
    id: 'fortress_masonry',
    name: 'วิศวกรรมป้อมปราการ',
    desc: 'กำแพง ประตู และป้อมปราการอึดขึ้น +35% และซ่อมแซมตัวเองช้าๆ',
    cost: 600,
    reqTier: 2,
    icon: '🏰',
    maxLevel: 2
  }
];

export const TACTICAL_POWERS = [
  {
    id: 'recon_drone',
    name: 'โดรนลาดตระเวน',
    desc: 'เปิดหมอกสงครามและตรวจหน่วยซุ่มในพื้นที่เป้าหมาย 16 วินาที',
    cooldown: 35,
    cost: 0,
    reqBuilding: 'radar',
    icon: '📡',
    radius: 280
  },
  {
    id: 'paratroopers',
    name: 'กองหนุนพลร่ม',
    desc: 'ส่งทหารราบ 3 นาย + ทหารจรวด 2 นายลงจุดยุทธศาสตร์ทันที',
    cooldown: 55,
    cost: 250,
    reqBuilding: 'barracks',
    icon: '🪂',
    radius: 90
  },
  {
    id: 'field_repair',
    name: 'นาโนซ่อมฉุกเฉิน',
    desc: 'ฟื้นฟูพลังชีวิตยูนิตและป้อมในพื้นที่เป้าหมาย 45%',
    cooldown: 45,
    cost: 180,
    reqBuilding: 'hq',
    icon: '🔧',
    radius: 170
  },
  {
    id: 'napalm_strike',
    name: 'ทิ้งระเบิดเพลิง',
    desc: 'เครื่องบินทิ้งพรมเพลิงเผาป่าและทัพศัตรู ลุกลามตามทิศลม!',
    cooldown: 65,
    cost: 350,
    reqBuilding: 'tech_center',
    icon: '🔥',
    radius: 150
  }
];

export const FORMATIONS = [
  {
    id: 'standard',
    name: 'มาตรฐาน',
    short: 'ปกติ',
    icon: '⊞',
    desc: 'สมดุลทั้งความเร็ว การยิง และการป้องกัน',
    speedMult: 1.0,
    dmgMult: 1.0,
    armorMult: 1.0,
    splashResist: 1.0,
    spacing: 34
  },
  {
    id: 'wedge',
    name: 'ลิ่มทะลวง',
    short: 'ลิ่ม',
    icon: '▲',
    desc: 'เร็ว +22%, ตีแรง +20%, เกราะลด 12% เหมาะเจาะแนวรับ',
    speedMult: 1.22,
    dmgMult: 1.2,
    armorMult: 0.88,
    splashResist: 1.1,
    spacing: 30
  },
  {
    id: 'phalanx',
    name: 'กำแพงเหล็ก',
    short: 'โล่',
    icon: '■',
    desc: 'รับดาเมจลดลง 28%, ขวัญมั่นคง, ช้าลง 18% เหมาะตั้งรับสะพาน',
    speedMult: 0.82,
    dmgMult: 0.96,
    armorMult: 1.38,
    splashResist: 0.95,
    spacing: 28
  },
  {
    id: 'dispersed',
    name: 'กระจายแนว',
    short: 'กระจาย',
    icon: '✳',
    desc: 'ลดดาเมจระเบิด/ปืนใหญ่/นิวเคลียร์ 55% เหมาะต้านไฟและปืนใหญ่',
    speedMult: 1.04,
    dmgMult: 1.0,
    armorMult: 1.0,
    splashResist: 0.45,
    spacing: 56
  }
];
