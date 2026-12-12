'use strict';
// Math levels M0–M8 mapped to real curricula:
//   หลักสูตรการศึกษาปฐมวัย พ.ศ. 2560 (อนุบาล 1–3) and หลักสูตรแกนกลางฯ 2551 ฉบับปรับปรุง 2560 (ป.1–ป.6, สสวท.),
//   cross-checked with US Common Core (K–6) and Singapore-style CPA teaching (Concrete → Pictorial → Abstract).

const LEVELS = [
  { level: 0, code: 'M0', ages: '3–4', grade: 'อนุบาล 1', th: 'นับ 1–5 · มาก/น้อย · รูปทรง · แบบรูป AB', std: 'หลักสูตรปฐมวัย 2560 มฐ.10' },
  { level: 1, code: 'M1', ages: '4–5', grade: 'อนุบาล 2', th: 'นับ 1–10 · ตัวเลข 0–10 · เปรียบเทียบ · แบบรูป', std: 'หลักสูตรปฐมวัย 2560 มฐ.10' },
  { level: 2, code: 'M2', ages: '5–6', grade: 'อนุบาล 3', th: 'นับถึง 20 · รวม/แยกกลุ่มไม่เกิน 10 · ครบ 10 · ยาว/สั้น', std: 'หลักสูตรปฐมวัย 2560 · CCSS K' },
  { level: 3, code: 'M3', ages: '6–7', grade: 'ป.1', th: 'จำนวนถึง 100 · บวกลบถึง 100 · > < = · ซม. · แผนภูมิรูปภาพ', std: 'ตัวชี้วัด ป.1 (ค 1.1–3.1)' },
  { level: 4, code: 'M4', ages: '7–8', grade: 'ป.2', th: 'ถึง 1,000 · คูณ หาร · เวลา · เมตร/กิโลกรัม', std: 'ตัวชี้วัด ป.2' },
  { level: 5, code: 'M5', ages: '8–9', grade: 'ป.3', th: 'ถึง 100,000 · คูณหารยาว · เศษส่วน · เงิน · ระยะเวลา · ลิตร', std: 'ตัวชี้วัด ป.3' },
  { level: 6, code: 'M6', ages: '9–10', grade: 'ป.4', th: 'ค่าประมาณ · จำนวนคละ · ทศนิยม · มุม · พื้นที่', std: 'ตัวชี้วัด ป.4' },
  { level: 7, code: 'M7', ages: '10–11', grade: 'ป.5', th: 'เศษส่วน↔ทศนิยม · ร้อยละ · บัญญัติไตรยางศ์ · ปริมาตร', std: 'ตัวชี้วัด ป.5' },
  { level: 8, code: 'M8', ages: '11–12', grade: 'ป.6', th: 'อัตราส่วน · ห.ร.ม./ค.ร.น. · ลดราคา · วงกลม · แผนภูมิวงกลม', std: 'ตัวชี้วัด ป.6' }
];

// Board "skins": every math game uses the same tested board engine, with its own look and teaching style
const MATH_GAME_MODES = [
  { id: 'math-count-garden', name: 'สวนนับเลข · Count & Tap', emoji: '🌼', minLevel: 0, maxLevel: 2, skill: 'การนับ · Counting', category: 'Math', description: 'แตะนับของทีละชิ้น แล้วบอกจำนวน' },
  { id: 'math-more-less', name: 'จระเข้หิวเลข · More or Less', emoji: '🐊', minLevel: 0, maxLevel: 4, skill: 'เปรียบเทียบจำนวน', category: 'Math', description: 'เปรียบเทียบจำนวน มากกว่า น้อยกว่า เท่ากับ' },
  { id: 'math-pattern-train', name: 'รถไฟแบบรูป · Pattern Train', emoji: '🚂', minLevel: 0, maxLevel: 8, skill: 'แบบรูป', category: 'Math', description: 'หาตู้รถไฟที่หายไปในแบบรูป' },
  { id: 'math-shape-safari', name: 'ซาฟารีรูปทรง · Shape Safari', emoji: '🔺', minLevel: 0, maxLevel: 8, skill: 'เรขาคณิต', category: 'Math', description: 'รูปเรขาคณิต มุม และสมมาตร' },
  { id: 'math-ten-frame', name: 'กรอบสิบมหัศจรรย์ · Ten-Frame', emoji: '🔟', minLevel: 2, maxLevel: 3, skill: 'จำนวนที่รวมกันได้ 10', category: 'Math', description: 'เติมให้ครบ 10' },
  { id: 'math-story-sums', name: 'โจทย์นิทาน · Story Sums', emoji: '📖', minLevel: 2, maxLevel: 4, skill: 'บวก ลบ โจทย์ปัญหา', category: 'Math', description: 'โจทย์ปัญหาการบวกลบจากเรื่องราวในชีวิตจริง' },
  { id: 'math-block-builder', name: 'บล็อกค่าประจำหลัก · Place Value', emoji: '🧱', minLevel: 3, maxLevel: 5, skill: 'ค่าประจำหลัก', category: 'Math', description: 'หลักหน่วย สิบ ร้อย พัน ด้วยบล็อก' },
  { id: 'math-array-garden', name: 'สวนคูณหาร · Multiply & Share', emoji: '🌱', minLevel: 4, maxLevel: 6, skill: 'คูณ หาร', category: 'Math', description: 'การคูณเป็นกลุ่มเท่าๆ กัน และการแบ่ง' },
  { id: 'math-pizza-fractions', name: 'พิซซ่าเศษส่วน · Pizza Fractions', emoji: '🍕', minLevel: 5, maxLevel: 8, skill: 'เศษส่วน ทศนิยม', category: 'Math', description: 'เศษส่วนและทศนิยมจากพิซซ่า' },
  { id: 'math-clock', name: 'นาฬิกาบอกเวลา · What Time?', emoji: '⏰', minLevel: 4, maxLevel: 5, skill: 'เวลา', category: 'Math', description: 'อ่านเวลาและหาระยะเวลา' },
  { id: 'math-baht-shop', name: 'ร้านค้าเงินบาท · Baht Shop', emoji: '🛒', minLevel: 5, maxLevel: 8, skill: 'เงิน ร้อยละ', category: 'Math', description: 'ซื้อของ ทอนเงิน ลดราคา' },
  { id: 'math-measure-lab', name: 'ห้องแล็บการวัด · Measure Lab', emoji: '📏', minLevel: 0, maxLevel: 8, skill: 'การวัด', category: 'Math', description: 'ความยาว น้ำหนัก ปริมาตร พื้นที่' },
  { id: 'math-graph-detective', name: 'นักสืบแผนภูมิ · Graph Detective', emoji: '📊', minLevel: 3, maxLevel: 8, skill: 'สถิติ แผนภูมิ', category: 'Math', description: 'อ่านแผนภูมิและตาราง' },
  { id: 'math-rocket-sprint', name: 'จรวดคิดเร็ว · Rocket Sprint', emoji: '🚀', minLevel: 6, maxLevel: 8, skill: 'คิดเลขเร็ว', category: 'Math', description: 'โจทย์คิดเร็ว ทบทวนทักษะ' }
].map((g) => ({ ...g, subject: 'math' }));

const MATH_GAME_IDS = new Set(MATH_GAME_MODES.map((g) => g.id));

function levelInfo(level) {
  return LEVELS[Math.max(0, Math.min(8, Number(level) || 0))];
}

// Start one grade BELOW the child's age band: foundations first, mastery promotes them quickly.
function defaultLevelForAge(age) {
  const a = Number(age);
  if (!Number.isFinite(a)) return 2;
  return Math.max(0, Math.min(8, Math.floor(a) - 4));
}

module.exports = { LEVELS, MATH_GAME_MODES, MATH_GAME_IDS, levelInfo, defaultLevelForAge };
