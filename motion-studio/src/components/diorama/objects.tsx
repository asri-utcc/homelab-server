/**
 * Diorama hero-object kit (look-47). Every object is built from the engine's convex primitives,
 * centered on (x, y), standing on z = 0, roughly `size` world units wide.
 * `build` (0..1) grows the object part by part (bottom → top), so any object can "assemble".
 */
import { DIO, box, cylinder, type Solid, type SolidStyle } from './engine';

export const DIORAMA_OBJECTS = [
  'tower',
  'building',
  'house',
  'mosque',
  'kaaba',
  'coins',
  'server',
  'phone',
  'tree',
  'pyramid',
  'factory',
  'books',
  'bridge',
] as const;

export type DioramaObject = (typeof DIORAMA_OBJECTS)[number];

export const DIORAMA_OBJECT_LABELS: Record<DioramaObject, string> = {
  tower: 'หอคอยบล็อกซ้อน (ค่าเริ่มต้น / แนวคิดทั่วไป)',
  building: 'ตึกสำนักงาน (บริษัท องค์กร เมือง)',
  house: 'บ้านหลังเล็ก (ครอบครัว ที่อยู่อาศัย)',
  mosque: 'มัสยิดโดม + หออะซาน (ศาสนา ชุมชนมุสลิม)',
  kaaba: 'กะอ์บะฮ์ผ้าคิสวะฮ์ดำแถบทอง (ฮัจญ์ อุมเราะฮ์ กิบลัต)',
  coins: 'กองเหรียญทอง (เงิน การลงทุน ราคา)',
  server: 'ตู้เซิร์ฟเวอร์ (ข้อมูล AI ไอที)',
  phone: 'สมาร์ตโฟน (แอป โซเชียล)',
  tree: 'ต้นไม้ (ธรรมชาติ การเติบโต)',
  pyramid: 'พีระมิดขั้นบันได (ประวัติศาสตร์ ลำดับชั้น)',
  factory: 'โรงงาน + ปล่องควัน (อุตสาหกรรม การผลิต)',
  books: 'กองหนังสือ (ความรู้ การเรียน)',
  bridge: 'สะพาน (การเชื่อมต่อ การเดินทาง)',
};

const KEYWORDS: Array<[RegExp, RegExp, DioramaObject]> = [
  // [Thai substrings, English whole words, object]
  [/กะอ์บะฮ์|กะบะฮ์|ฮัจญ์|อุมเราะฮ์|มักกะฮ์/, /\b(kaaba|hajj|umrah|makkah|mecca)\b/i, 'kaaba'],
  [/มัสยิด|ละหมาด|อิสลาม|ศาสนา|รอมฎอน/, /\b(mosque|islam|masjid)\b/i, 'mosque'],
  [/เงิน|บาท|ราคา|ลงทุน|หุ้น|ภาษี|รายได้|กำไร|ดอกเบี้ย/, /\b(money|price|invest\w*|crypto|bitcoin)\b/i, 'coins'],
  [/เซิร์ฟเวอร์|ข้อมูล|ดาต้า|เอไอ|คลาวด์|คอมพิวเตอร์/, /\b(AI|server|data|cloud|GPU|CPU)\b/, 'server'],
  [/มือถือ|แอป|โซเชียล|ไลน์|เฟซบุ๊ก|ติ๊กต็อก/, /\b(phone|app|apps|social)\b/i, 'phone'],
  [/ต้นไม้|ป่า|ธรรมชาติ|ปลูก|เติบโต/, /\b(tree|forest|grow\w*)\b/i, 'tree'],
  [/พีระมิด|อียิปต์|โบราณ|ประวัติศาสตร์|ฟาโรห์/, /\b(pyramids?|egypt|ancient)\b/i, 'pyramid'],
  [/โรงงาน|ผลิต|อุตสาหกรรม/, /\b(factory|manufactur\w*)\b/i, 'factory'],
  [/หนังสือ|เรียน|ความรู้|การศึกษา|อ่าน/, /\b(books?|study|learn\w*)\b/i, 'books'],
  [/สะพาน|เชื่อม|เดินทาง/, /\b(bridge|connect\w*)\b/i, 'bridge'],
  [/บ้าน|ครอบครัว|ที่อยู่|คอนโด/, /\b(house|home|family)\b/i, 'house'],
  [/ตึก|อาคาร|บริษัท|องค์กร|เมือง|ธนาคาร/, /\b(building|company|city|bank)\b/i, 'building'],
];

export function inferDioramaObject(text: string, fallback: DioramaObject = 'tower'): DioramaObject {
  for (const [th, en, obj] of KEYWORDS) {
    if (th.test(text) || en.test(text)) return obj;
  }
  return fallback;
}

export function normalizeDioramaObject(raw: unknown): DioramaObject | null {
  const k = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (DIORAMA_OBJECTS as readonly string[]).includes(k) ? (k as DioramaObject) : null;
}

/** sequential build: part i of n is built during [i/n, (i+1)/n] of `build` */
function partBuild(build: number, i: number, n: number): number {
  const t = build * n - i;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

export interface HeroOptions {
  x?: number;
  y?: number;
  /** footprint width in world units (default 200) */
  size?: number;
  build?: number;
  ghost?: number;
  accent?: string;
  keyPrefix?: string;
}

export function heroObject(kind: DioramaObject, o: HeroOptions = {}): Solid[] {
  const x = o.x ?? 0;
  const y = o.y ?? 0;
  const s = (o.size ?? 200) / 200;
  const b = o.build ?? 1;
  const g = o.ghost;
  const kp = o.keyPrefix ?? kind;
  const accent = o.accent ?? DIO.highlight;
  const st = (style: SolidStyle): SolidStyle => (g !== undefined ? { ...style, ghost: g } : style);
  const parts: Array<(pb: number) => Solid> = [];

  switch (kind) {
    case 'kaaba':
      parts.push((pb) => box(`${kp}-k`, x, y, 200 * s, 215 * s, 236 * s, st({ color: DIO.kiswa, topColor: '#3A332D', side: 'kiswa', doorFace: 0 }), { build: pb }));
      break;
    case 'building': {
      const floors = 6;
      for (let i = 0; i < floors; i++) {
        parts.push((pb) =>
          box(`${kp}-f${i}`, x, y, 170 * s, 150 * s, 44 * s, st({ color: i % 2 ? '#C9D3D8' : '#B7C4CB', side: 'planks', top: i === floors - 1 ? 'tiles' : 'plain' }), {
            build: pb,
            lift: i * 44 * s,
          }),
        );
      }
      break;
    }
    case 'house':
      parts.push((pb) => box(`${kp}-base`, x, y, 200 * s, 160 * s, 100 * s, st({ color: '#E7D2B0', side: 'brick', course: 12 }), { build: pb }));
      for (let i = 0; i < 4; i++) {
        parts.push((pb) =>
          box(`${kp}-roof${i}`, x, y, (220 - i * 48) * s, (176 - i * 38) * s, 22 * s, st({ color: '#B5523B', top: 'planks' }), { build: pb, lift: (100 + i * 22) * s }),
        );
      }
      break;
    case 'mosque':
      parts.push((pb) => box(`${kp}-hall`, x, y, 220 * s, 180 * s, 90 * s, st({ color: DIO.marble, side: 'marble' }), { build: pb }));
      parts.push((pb) => cylinder(`${kp}-drum`, x, y, 60 * s, 30 * s, st({ color: DIO.marble }), 20, { build: pb, lift: 90 * s }));
      for (let i = 0; i < 4; i++) {
        const r = 58 * Math.cos((i / 4) * (Math.PI / 2)) * s;
        parts.push((pb) => cylinder(`${kp}-dome${i}`, x, y, r, 14 * s, st({ color: '#4E8F68' }), 20, { build: pb, lift: (120 + i * 14) * s }));
      }
      parts.push((pb) => cylinder(`${kp}-min`, x + 140 * s, y + 60 * s, 16 * s, 220 * s, st({ color: DIO.marble }), 12, { build: pb }));
      parts.push((pb) => cylinder(`${kp}-mintop`, x + 140 * s, y + 60 * s, 12 * s, 24 * s, st({ color: accent }), 12, { build: pb, lift: 220 * s }));
      break;
    case 'coins': {
      const stacks: Array<[number, number, number]> = [
        [-60, 10, 7],
        [10, -20, 11],
        [75, 30, 5],
      ];
      stacks.forEach(([dx, dy, n], si) => {
        for (let i = 0; i < n; i++) {
          parts.push((pb) =>
            cylinder(`${kp}-c${si}-${i}`, x + dx * s, y + dy * s, 42 * s, 12 * s, st({ color: DIO.gold }), 18, { build: pb, lift: i * 12 * s }),
          );
        }
      });
      break;
    }
    case 'server':
      for (let i = 0; i < 3; i++) {
        parts.push((pb) =>
          box(`${kp}-rack${i}`, x + (i - 1) * 64 * s, y, 56 * s, 110 * s, 210 * s, st({ color: '#3B4148', side: 'planks', topColor: '#4A525B' }), { build: pb }),
        );
      }
      break;
    case 'phone':
      parts.push((pb) => box(`${kp}-body`, x, y, 120 * s, 18 * s, 230 * s, st({ color: '#2E2E33', side: 'plain' }), { build: pb }));
      parts.push((pb) => box(`${kp}-screen`, x, y - 10 * s, 104 * s, 3 * s, 200 * s, st({ color: '#7FB2D8' }), { build: pb, lift: 15 * s }));
      break;
    case 'tree':
      parts.push((pb) => cylinder(`${kp}-trunk`, x, y, 16 * s, 90 * s, st({ color: '#8B6B4A' }), 10, { build: pb }));
      for (let i = 0; i < 4; i++) {
        parts.push((pb) =>
          cylinder(`${kp}-leaf${i}`, x, y, (95 - i * 20) * s, 40 * s, st({ color: i % 2 ? '#6FA672' : '#5E9663' }), 16, { build: pb, lift: (80 + i * 36) * s }),
        );
      }
      break;
    case 'pyramid':
      for (let i = 0; i < 6; i++) {
        parts.push((pb) =>
          box(`${kp}-p${i}`, x, y, (230 - i * 38) * s, (230 - i * 38) * s, 34 * s, st({ color: DIO.sand, side: 'stone', course: 11 }), { build: pb, lift: i * 34 * s }),
        );
      }
      break;
    case 'factory':
      parts.push((pb) => box(`${kp}-hall`, x, y, 230 * s, 150 * s, 80 * s, st({ color: '#C4B49A', side: 'brick' }), { build: pb }));
      for (let i = 0; i < 3; i++) {
        parts.push((pb) =>
          box(`${kp}-saw${i}`, x + (i - 1) * 76 * s, y, 70 * s, 150 * s, 24 * s, st({ color: '#8E9AA3', top: 'planks' }), { build: pb, lift: 80 * s }),
        );
      }
      parts.push((pb) => cylinder(`${kp}-chim`, x + 90 * s, y + 50 * s, 18 * s, 210 * s, st({ color: '#A2563F', side: 'brick' }), 12, { build: pb }));
      break;
    case 'books': {
      const colors = ['#B5523B', '#3E7A57', '#3B5E8C', '#D6A63C', '#7A4E8C'];
      for (let i = 0; i < 5; i++) {
        parts.push((pb) =>
          box(`${kp}-b${i}`, x + ((i % 2) - 0.5) * 14 * s, y, (190 - i * 10) * s, 140 * s, 30 * s, st({ color: colors[i], top: 'plain' }), {
            build: pb,
            lift: i * 30 * s,
            spin: (i - 2) * 5,
          }),
        );
      }
      break;
    }
    case 'bridge':
      parts.push((pb) => box(`${kp}-pl`, x - 90 * s, y, 40 * s, 60 * s, 110 * s, st({ color: DIO.stone, side: 'stone' }), { build: pb }));
      parts.push((pb) => box(`${kp}-pr`, x + 90 * s, y, 40 * s, 60 * s, 110 * s, st({ color: DIO.stone, side: 'stone' }), { build: pb }));
      parts.push((pb) => box(`${kp}-deck`, x, y, 280 * s, 70 * s, 14 * s, st({ color: '#A88B66', top: 'planks' }), { build: pb, lift: 110 * s }));
      break;
    case 'tower':
    default: {
      const blocks: Array<[number, number, number, string]> = [
        [0, 0, 70, DIO.stone],
        [0, 0, 60, DIO.sand],
        [0, 0, 50, accent],
        [0, 0, 44, DIO.stone],
      ];
      let z = 0;
      blocks.forEach(([dx, dy, h, color], i) => {
        const w = (190 - i * 34) * s;
        const lift = z;
        parts.push((pb) => box(`${kp}-t${i}`, x + dx, y + dy, w, w, h * s, st({ color, side: i === 2 ? 'plain' : 'stone', course: 12 }), { build: pb, lift }));
        z += h * s;
      });
      break;
    }
  }

  const n = parts.length;
  return parts.map((mk, i) => mk(partBuild(b, i, n))).filter((sol) => (sol.build ?? 1) > 0);
}

/** approximate total height of a hero object (for placing tags above it) */
export function heroHeight(kind: DioramaObject, size = 200): number {
  const s = size / 200;
  const h: Record<DioramaObject, number> = {
    tower: 224,
    building: 264,
    house: 188,
    mosque: 244,
    kaaba: 236,
    coins: 132,
    server: 210,
    phone: 230,
    tree: 230,
    pyramid: 204,
    factory: 210,
    books: 150,
    bridge: 124,
  };
  return h[kind] * s;
}
