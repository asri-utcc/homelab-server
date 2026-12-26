// 4 Strategic Maps, 5 Campaign Missions, and Fortress Defense Wave Specs

export const MAP_COLS = 56;
export const MAP_ROWS = 40;

export const MAPS = {
  twin_bridges: {
    id: 'twin_bridges',
    name: 'สะพานคู่ชี้ชะตา',
    enName: 'Twin Iron Bridges',
    desc: 'แม่น้ำใหญ่แบ่งสมรภูมิ มีสะพานเหล็ก 2 แห่งและเกาะคริสตัลกลางน้ำ เหมาะวางป้อมดักสะพาน!',
    theme: 'temperate',
    windAngle: 0.35,
    playerStart: { tx: 7, ty: 20 },
    enemyStart: { tx: 48, ty: 20 },
    oilDerricks: [
      { tx: 27, ty: 6 },
      { tx: 27, ty: 32 }
    ],
    oreClusters: [
      { tx: 5, ty: 10, r: 3, type: 'gold' },
      { tx: 5, ty: 29, r: 3, type: 'gold' },
      { tx: 50, ty: 10, r: 3, type: 'gold' },
      { tx: 50, ty: 29, r: 3, type: 'gold' },
      { tx: 27, ty: 19, r: 3, type: 'gem' },
      { tx: 16, ty: 5, r: 2, type: 'gold' },
      { tx: 39, ty: 34, r: 2, type: 'gold' }
    ],
    build(grid) {
      // Winding river down the middle (cols 25..30)
      for (let y = 0; y < MAP_ROWS; y++) {
        const offset = Math.round(Math.sin(y * 0.16) * 2);
        const cx = 27 + offset;
        for (let dx = -2; dx <= 2; dx++) {
          const x = cx + dx;
          if (x >= 0 && x < MAP_COLS) grid[y][x] = 3; // water
        }
      }
      // Central crystal island
      fillRect(grid, 24, 16, 31, 23, 1); // high ground island
      // North & South bridges + Island bridges
      fillRect(grid, 22, 10, 33, 12, 4);
      fillRect(grid, 22, 27, 33, 29, 4);
      fillRect(grid, 20, 19, 25, 20, 4);
      fillRect(grid, 30, 19, 35, 20, 4);

      // High ground tactical ridges overlooking bridges
      fillRect(grid, 14, 12, 19, 17, 1);
      fillRect(grid, 14, 22, 19, 27, 1);
      fillRect(grid, 36, 12, 41, 17, 1);
      fillRect(grid, 36, 22, 41, 27, 1);

      // Roads connecting bases to bridges
      fillRect(grid, 10, 11, 22, 11, 6);
      fillRect(grid, 10, 28, 22, 28, 6);
      fillRect(grid, 33, 11, 45, 11, 6);
      fillRect(grid, 33, 28, 45, 28, 6);

      // Ambush forests near flanks
      paintBlob(grid, 18, 6, 3, 2);
      paintBlob(grid, 18, 33, 3, 2);
      paintBlob(grid, 37, 6, 3, 2);
      paintBlob(grid, 37, 33, 3, 2);
      paintBlob(grid, 13, 19, 2, 2);
      paintBlob(grid, 42, 19, 2, 2);

      // Rocky cliffs at edges
      paintBlob(grid, 23, 2, 2, 5);
      paintBlob(grid, 32, 37, 2, 5);
    }
  },

  red_cliffs: {
    id: 'red_cliffs',
    name: 'หุบเขาเพลิงผาแดง',
    enName: 'Red Cliffs Valley',
    desc: 'ป่าทึบและหุบผาแดงเหมาะซุ่มโจมตีและใช้กลยุทธ์ไฟเผาทัพตามทิศลม!',
    theme: 'autumn',
    windAngle: 0.08,
    playerStart: { tx: 7, ty: 31 },
    enemyStart: { tx: 48, ty: 8 },
    oilDerricks: [
      { tx: 14, ty: 11 },
      { tx: 41, ty: 28 },
      { tx: 27, ty: 19 }
    ],
    oreClusters: [
      { tx: 5, ty: 23, r: 3, type: 'gold' },
      { tx: 15, ty: 35, r: 3, type: 'gold' },
      { tx: 50, ty: 16, r: 3, type: 'gold' },
      { tx: 40, ty: 4, r: 3, type: 'gold' },
      { tx: 27, ty: 13, r: 2, type: 'gem' },
      { tx: 28, ty: 26, r: 2, type: 'gem' }
    ],
    build(grid) {
      // Diagonal cliffs creating 3 strategic corridors (North, Center Valley, South)
      for (let i = 0; i < 14; i++) {
        paintBlob(grid, 18 + Math.floor(i * 0.5), 18 + Math.floor(i * 0.6), 1.6, 5);
        paintBlob(grid, 31 + Math.floor(i * 0.5), 8 + Math.floor(i * 0.6), 1.6, 5);
      }
      // Small diagonal stream with bridges
      for (let y = 14; y <= 26; y++) {
        const x = Math.round(28 + (20 - y) * 0.8);
        fillRect(grid, x - 1, y, x + 1, y, 3);
      }
      fillRect(grid, 25, 19, 30, 21, 4);
      fillRect(grid, 20, 24, 24, 25, 4);
      fillRect(grid, 32, 14, 36, 15, 4);

      // High ground plateaus
      fillRect(grid, 12, 8, 18, 14, 1);
      fillRect(grid, 37, 25, 43, 31, 1);

      // Dense flammable autumn forests in the valley!
      paintBlob(grid, 22, 14, 4, 2);
      paintBlob(grid, 33, 24, 4, 2);
      paintBlob(grid, 26, 7, 3, 2);
      paintBlob(grid, 29, 32, 3, 2);
      paintBlob(grid, 15, 22, 3, 2);
      paintBlob(grid, 40, 17, 3, 2);
    }
  },

  highland_fortress: {
    id: 'highland_fortress',
    name: 'ป้อมปราการที่ราบสูง',
    enName: 'Highland Bastion',
    desc: 'ฐานทัพตั้งอยู่บนที่ราบสูงมีทางขึ้นเพียง 2 ช่อง เหมาะสุดขีดสำหรับออกแบบป้อมปราการไร้พ่าย!',
    theme: 'desert',
    windAngle: -0.4,
    playerStart: { tx: 8, ty: 20 },
    enemyStart: { tx: 47, ty: 20 },
    oilDerricks: [
      { tx: 27, ty: 10 },
      { tx: 27, ty: 29 }
    ],
    oreClusters: [
      { tx: 4, ty: 11, r: 3, type: 'gold' },
      { tx: 4, ty: 28, r: 3, type: 'gold' },
      { tx: 51, ty: 11, r: 3, type: 'gold' },
      { tx: 51, ty: 28, r: 3, type: 'gold' },
      { tx: 27, ty: 19, r: 3, type: 'gem' }
    ],
    build(grid) {
      // Player plateau on West, Enemy plateau on East
      fillRect(grid, 2, 6, 17, 33, 1);
      fillRect(grid, 38, 6, 53, 33, 1);
      // Natural cliff walls bordering plateaus with 2 chokepoint ramps each!
      for (let y = 5; y <= 34; y++) {
        if ((y >= 11 && y <= 14) || (y >= 25 && y <= 28)) continue; // ramps!
        grid[y][18] = 5;
        grid[y][37] = 5;
      }
      // Ramps (roads)
      fillRect(grid, 16, 12, 21, 13, 6);
      fillRect(grid, 16, 26, 21, 27, 6);
      fillRect(grid, 34, 12, 39, 13, 6);
      fillRect(grid, 34, 26, 39, 27, 6);
      // Central crossroads & oasis lake
      paintBlob(grid, 27, 5, 2.5, 3);
      paintBlob(grid, 27, 34, 2.5, 3);
      paintBlob(grid, 23, 19, 2.4, 2);
      paintBlob(grid, 32, 19, 2.4, 2);
    }
  },

  crystal_crossroads: {
    id: 'crystal_crossroads',
    name: 'ชุมทางคริสตัลสามทัพ',
    enName: 'Crystal Crossroads',
    desc: 'แผนที่เปิดกว้างรอบด้าน มีบ่อคริสตัลและบ่อน้ำมัน 4 จุด วัดฝีมือทั้งสร้างฐานและการโอบตี!',
    theme: 'tundra',
    windAngle: 0.7,
    playerStart: { tx: 8, ty: 31 },
    enemyStart: { tx: 47, ty: 8 },
    oilDerricks: [
      { tx: 9, ty: 9 },
      { tx: 46, ty: 30 },
      { tx: 27, ty: 19 }
    ],
    oreClusters: [
      { tx: 5, ty: 24, r: 3, type: 'gold' },
      { tx: 16, ty: 35, r: 3, type: 'gold' },
      { tx: 50, ty: 15, r: 3, type: 'gold' },
      { tx: 39, ty: 4, r: 3, type: 'gold' },
      { tx: 22, ty: 15, r: 2, type: 'gem' },
      { tx: 33, ty: 24, r: 2, type: 'gem' }
    ],
    build(grid) {
      // Cross roads
      fillRect(grid, 5, 19, 50, 20, 6);
      fillRect(grid, 27, 4, 28, 35, 6);
      // Central high ground fort pad
      fillRect(grid, 24, 16, 31, 23, 1);
      // Corner lakes & forests
      paintBlob(grid, 19, 9, 2.5, 3);
      paintBlob(grid, 36, 30, 2.5, 3);
      paintBlob(grid, 16, 22, 3, 2);
      paintBlob(grid, 39, 17, 3, 2);
      paintBlob(grid, 22, 29, 3, 2);
      paintBlob(grid, 33, 10, 3, 2);
      paintBlob(grid, 19, 14, 1.8, 5);
      paintBlob(grid, 36, 25, 1.8, 5);
    }
  }
};

export const CAMPAIGN_MISSIONS = [
  {
    id: 1,
    code: 'OP-01',
    title: 'สะพานเหล็กชี้ชะตา',
    subtitle: 'ตั้งฐานที่มั่น คุมสะพาน และทำลายค่ายหน้าด่านพยัคฆ์แดง',
    mapId: 'twin_bridges',
    playerFaction: 'solar',
    enemyFaction: 'crimson',
    difficulty: 'easy',
    startCredits: 2200,
    enemyStartCredits: 1300,
    fogOfWar: true,
    superweapons: false,
    briefing: 'กองทัพพยัคฆ์แดงกำลังรุกคืบข้ามสะพานคู่ จงสร้างโรงไฟฟ้า โรงถลุงแร่ วางกำแพงและป้อมปืนคุมหัวสะพาน แล้วนำกองรถถังบุกทำลายฐานบัญชาการของศัตรู!',
    tips: [
      'สร้างโรงไฟฟ้า + โรงถลุงแร่ก่อน เพื่อไม่ให้ไฟตกและมีเงินไหลต่อเนื่อง',
      'ใช้กำแพงลากเป็นแนวหน้าหัวสะพาน พร้อมป้อมบังเกอร์/ป้อมจรวดดักยิง'
    ]
  },
  {
    id: 2,
    code: 'OP-02',
    title: 'เพลิงผาแดง',
    subtitle: 'บัญชาการราชวงศ์มังกรหยก ใช้ป่าซุ่มและอัคคีเผาทัพศัตรู',
    mapId: 'red_cliffs',
    playerFaction: 'jade',
    enemyFaction: 'solar',
    difficulty: 'normal',
    startCredits: 2400,
    enemyStartCredits: 1800,
    fogOfWar: true,
    superweapons: false,
    briefing: 'พันธมิตรสุริยันยกทัพใหญ่เข้าหุบผาแดง ใช้หอเพลิงมังกร กระบวนทัพสามก๊ก และเสนาธิการจูกัดจุดไฟตามทิศลมเผาผลาญแนวรุกศัตรู!',
    tips: [
      'ยึดบ่อน้ำมันกลางหุบเขาด้วยวิศวกร (+18 เงิน/วินาที)',
      'กดใช้สกิล "อัคคีผาแดง" ของแม่ทัพใส่ป่าที่ศัตรูเดินผ่าน!'
    ]
  },
  {
    id: 3,
    code: 'OP-03',
    title: 'ป้อมปราการไร้พ่าย (ศึกตั้งรับ 8 ระลอก)',
    subtitle: 'ออกแบบค่ายกลบนที่ราบสูง ต้านทัพข้าศึก 8 ระลอกใหญ่ให้ครบ!',
    mapId: 'highland_fortress',
    mode: 'defense',
    totalWaves: 8,
    prepSeconds: 45,
    playerFaction: 'crimson',
    enemyFaction: 'solar',
    difficulty: 'normal',
    startCredits: 3600,
    fogOfWar: false,
    superweapons: true,
    briefing: 'ศัตรูระดมพล 8 ระลอกบุกชิงที่ราบสูง! นายท่านมีเวลา 45 วินาทีในการออกแบบกำแพง ประตูกล หอสายฟ้าเทสลา และปืนใหญ่ป้อมปราการ รักษา HQ ให้อยู่รอดจนจบระลอกที่ 8!',
    tips: [
      'ปิดช่องทางขึ้น 2 ช่องด้วยกำแพง + ประตูกล + หอสายฟ้าเทสลาและป้อมจรวด',
      'กดอัปเกรดป้อมเป็น Lv.2-3 และวางปืนใหญ่ด้านหลังกำแพงเพื่อยิงข้ามแนว!'
    ]
  },
  {
    id: 4,
    code: 'OP-04',
    title: 'ศึกช้างศึกสุวรรณภูมิ ปะทะ โชกุน',
    subtitle: 'นำทัพช้างศึกศรีอยุธยาชิงชุมทางคริสตัลจากทัพม้าซามูไร!',
    mapId: 'crystal_crossroads',
    playerFaction: 'siam',
    enemyFaction: 'shogun',
    difficulty: 'hard',
    startCredits: 2600,
    enemyStartCredits: 2400,
    fogOfWar: true,
    superweapons: true,
    briefing: 'กองทัพม้าซามูไรโชกุนบุกยึดชุมทางคริสตัล! นำสมเด็จจอมทัพสุวรรณภูมิทรงช้างศึก ตั้งป้อมปืนใหญ่นารายณ์ทอง และส่งกองช้างศึกหุ้มเกราะบดขยี้ค่ายศัตรู!',
    tips: [
      'สร้างศูนย์วิจัย T3 เพื่อปลดล็อก "กองช้างศึกหุ้มเกราะ" และ "อสุนีบาตพญาครุฑ"',
      'ใช้กองทหารม้าหุ้มเกราะประกบช้างศึกเพื่อคุ้มกันจากทหารจรวด'
    ]
  },
  {
    id: 5,
    code: 'OP-05',
    title: 'มหาศึกพิชิต 6 อารยธรรม',
    subtitle: 'สุลต่านทะเลทรายทอง ปะทะ จักรวรรดิอัศวินเหล็ก ศึกชี้ชะตาแผ่นดิน!',
    mapId: 'twin_bridges',
    playerFaction: 'sultan',
    enemyFaction: 'crimson',
    difficulty: 'commander',
    startCredits: 3200,
    enemyStartCredits: 3200,
    fogOfWar: true,
    superweapons: true,
    briefing: 'ศึกชี้ชะตาครั้งสุดท้าย! สุลต่านศอลาฮุดดีนนำกองม้ามัมลุคและหอไฟกรีกปะทะปราสาทอัศวินเหล็ก จงประสานทุกยุทธวิธี คุมเกาะคริสตัลกลางน้ำ และพิชิตชัยชนะสมบูรณ์แบบ!',
    tips: [
      'รีบตั้งเรดาร์และป้อมต้านอากาศกันเฮลิคอปเตอร์ลอบตีโรงไฟฟ้า',
      'ใช้ปืนใหญ่ออตโตมันยักษ์ถล่มศูนย์อาวุธมหาประลัยหรือแนวป้อมหนาแน่นของศัตรู'
    ]
  }
];

function fillRect(grid, x1, y1, x2, y2, val) {
  for (let y = Math.max(0, y1); y <= Math.min(MAP_ROWS - 1, y2); y++) {
    for (let x = Math.max(0, x1); x <= Math.min(MAP_COLS - 1, x2); x++) {
      grid[y][x] = val;
    }
  }
}

function paintBlob(grid, cx, cy, r, val) {
  const rr = r * r;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(MAP_ROWS - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(MAP_COLS - 1, Math.ceil(cx + r)); x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= rr) {
        if (grid[y][x] !== 4) grid[y][x] = val;
      }
    }
  }
}

export function generateMapData(mapId) {
  const def = MAPS[mapId] || MAPS.twin_bridges;
  const grid = Array.from({ length: MAP_ROWS }, () => new Uint8Array(MAP_COLS));
  def.build(grid);

  // Ensure clean flat ground around start positions (7x7 safe build pad)
  const clearPad = (pos) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = pos.tx + dx, y = pos.ty + dy;
        if (x >= 1 && x < MAP_COLS - 1 && y >= 1 && y < MAP_ROWS - 1) {
          if (grid[y][x] !== 1) grid[y][x] = 0;
        }
      }
    }
  };
  clearPad(def.playerStart);
  clearPad(def.enemyStart);

  // Build ore map
  const ore = [];
  const oreSet = new Set();
  for (const cluster of def.oreClusters) {
    const r = cluster.r;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r + 0.5) {
          const tx = cluster.tx + dx;
          const ty = cluster.ty + dy;
          if (tx < 1 || tx >= MAP_COLS - 1 || ty < 1 || ty >= MAP_ROWS - 1) continue;
          const t = grid[ty][tx];
          if (t === 3 || t === 5 || t === 4) continue;
          const key = `${tx},${ty}`;
          if (oreSet.has(key)) continue;
          oreSet.add(key);
          if (t === 2) grid[ty][tx] = 0; // clear forest on ore
          const isGem = cluster.type === 'gem';
          ore.push({
            tx, ty,
            type: cluster.type,
            amount: isGem ? 2600 : 1400,
            maxAmount: isGem ? 2600 : 1400
          });
        }
      }
    }
  }

  return {
    def,
    cols: MAP_COLS,
    rows: MAP_ROWS,
    grid,
    ore,
    oilDerricks: def.oilDerricks.map(d => ({ ...d }))
  };
}
