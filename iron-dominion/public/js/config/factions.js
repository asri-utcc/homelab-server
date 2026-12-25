// Factions, Hero Commanders, Superweapons, and Tech Upgrades
// Fusion of Red Alert asymmetrical military warfare & Three Kingdoms strategic doctrines

export const FACTIONS = {
  solar: {
    id: 'solar',
    name: 'พันธมิตรสุริยัน',
    enName: 'Solar Vanguard',
    motto: 'เทคโนโลยีเหนือชั้น แม่นยำดุจลำแสง',
    color: '#3b8ce0',
    accent: '#7cd4ff',
    dark: '#193b66',
    emblem: '☀',
    bonuses: {
      rangeMult: 1.12,
      powerMult: 1.15,
      armorMult: 1.0,
      costMult: 1.0,
      formationMult: 1.0,
      fireMult: 1.0
    },
    traits: [
      'ระยะยิงป้อมและยานเกราะ +12%',
      'กำลังผลิตโรงไฟฟ้า +15%',
      'หอเลเซอร์ปริซึมชิ่งพลังเมื่อวางใกล้กัน'
    ],
    uniqueDefense: 'prism_tower',
    uniqueUnit: 'prism_tank',
    hero: {
      id: 'hero_aurelia',
      name: 'จอมพลออเรเลีย',
      title: 'แม่ทัพแสงสุริยัน',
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
      radius: 210,
      damage: 1450,
      color: '#5ecbff'
    }
  },

  crimson: {
    id: 'crimson',
    name: 'จักรวรรดิพยัคฆ์แดง',
    enName: 'Crimson Syndicate',
    motto: 'เหล็กกล้ามหาศาล บดขยี้ทุกแนวรับ',
    color: '#d94436',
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
      'เกราะรถถังและสิ่งก่อสร้าง +18%',
      'ต้นทุนสร้างกองทัพลดลง 8%',
      'หอสายฟ้าเทสลาทะลุเกราะ + รถถังคู่ Apocalypse'
    ],
    uniqueDefense: 'tesla_coil',
    uniqueUnit: 'apocalypse_tank',
    hero: {
      id: 'hero_volkov',
      name: 'จอมพลโวลคอฟ',
      title: 'ราชสีห์หุ้มเกราะ',
      skills: [
        {
          id: 'iron_curtain',
          name: 'ม่านเหล็กอมตะ',
          desc: 'ให้รถถังรอบตัวเป็นอมตะชั่วคราว 6 วินาที!',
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

  jade: {
    id: 'jade',
    name: 'ราชวงศ์มังกรหยก',
    enName: 'Jade Dynasty',
    motto: 'กลยุทธ์สามก๊ก เพลิงผาแดง ค่ายกลไร้พ่าย',
    color: '#2ca372',
    accent: '#ffd166',
    dark: '#144d36',
    emblem: '龍',
    bonuses: {
      rangeMult: 1.05,
      powerMult: 1.05,
      armorMult: 1.05,
      costMult: 0.96,
      formationMult: 1.35,
      fireMult: 1.35
    },
    traits: [
      'โบนัสกระบวนทัพ +35% และฟื้นขวัญกำลังใจเร็ว 2 เท่า',
      'อาวุธไฟแรงขึ้น 35% จุดไฟเผาป่าตามทิศลมได้',
      'หอเพลิงมังกร + รถจรวดจูกัด + แม่ทัพขงเบ้ง'
    ],
    uniqueDefense: 'flame_tower',
    uniqueUnit: 'zhuge_rocket',
    hero: {
      id: 'hero_zhuge',
      name: 'เสนาธิการจูกัด',
      title: 'มังกรหลับผู้หยั่งรู้ฟ้าดิน',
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
