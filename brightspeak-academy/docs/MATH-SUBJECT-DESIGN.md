# BrightSpeak — วิชาคณิตศาสตร์ (อายุ 3–12 ปี) + โครงสร้างรองรับหลายวิชา/หลายภาษา

> เอกสารออกแบบสำหรับส่งต่อให้ AI ผู้พัฒนา (implementation hand-off)
> สถานะ: **Design only — ยังไม่มีโค้ดวิชาคณิต** · ฐานโค้ดอ้างอิง commit หลัง v14 (2026-12-12)
> อ่านส่วน "บทเรียนจากวิชาอังกฤษ" (§11) ก่อนเขียนโค้ดทุกครั้ง — บั๊กทุกข้อในนั้นเคยเกิดจริงแล้ว

---

## 0. สรุปสั้น

| หัวข้อ | การตัดสินใจ |
|---|---|
| โครงสร้าง | สร้าง **Subject Registry** (`lib/subjects/`) — แต่ละวิชาเป็นปลั๊กอินที่มีหลักสูตร, เกม, ตัวสร้างโจทย์, prompt ครู ของตัวเอง ห้ามใส่ `if (subject === 'math')` กระจายทั่วโค้ด |
| อังกฤษเดิม | ย้ายเข้า registry เป็น subject `english` แบบ **ไม่เปลี่ยนพฤติกรรม** (wrapper รอบ `lib/games.js`, `lib/object-bank.js`) |
| ระดับ | Math มี 9 ระดับ `M0–M8` (อายุ 3–12) แยกจากระดับอังกฤษ `Lv.0–6` เก็บต่อวิชาในตาราง `student_subject_progress` |
| คำตอบที่ถูก | **คำนวณโดยเซิร์ฟเวอร์เสมอ (deterministic generator)** — ห้ามให้ LLM คิดเลขหรือตัดสินถูก/ผิดเอง ครูอ่านคำตอบจาก `[BOARD_STATE]` เท่านั้น |
| วิธีสอน | CPA (Concrete → Pictorial → Abstract แบบ Singapore Math) + ภาษาไทยเป็นหลักสำหรับเด็กเล็ก (ปรับได้ในแอดมิน) |
| ครู | ใช้ครู/อวาตาร์/Gemini Live ชุดเดิม เปลี่ยนแค่ "prompt pack" และชุดเครื่องมือกระดาน |
| ภาษาอื่นในอนาคต | วิชาภาษาเป็น **Language Pack** (`lang-en`, `lang-zh`, `lang-ja`…) ใช้เครื่องยนต์เกมคำศัพท์ร่วมกัน ต่างกันที่คลังคำ เสียงพูด และกฎ phonics |

---

## 1. เป้าหมาย / ไม่ใช่เป้าหมาย

**เป้าหมาย**
1. เด็กกดเลือก "🔢 คณิตศาสตร์" ได้จาก Student Lobby และจองคาบคณิตในปฏิทินเดียวกับอังกฤษ
2. หลักสูตรครอบคลุมอายุ 3–12 ปี สอดคล้องหลักสูตร สสวท. (อนุบาล–ป.6) และ Common Core K–6
3. ทุกโจทย์มีคำตอบที่ตรวจได้ 100% โดยโค้ด ไม่มีโจทย์กำกวม ไม่มีโจทย์ที่ตอบได้สองแบบ
4. ปรับระดับอัตโนมัติรายทักษะ (skill-level mastery) ไม่ใช่แค่ระดับรวม
5. เพิ่มวิชาใหม่ (วิทยาศาสตร์, ภาษาจีน ฯลฯ) ได้โดยเพิ่มโฟลเดอร์เดียว + ลงทะเบียน

**ไม่ใช่เป้าหมาย (รอบแรก)**
- ไม่ทำ handwriting recognition (เด็กตอบด้วยการแตะ/พูด/ลากเท่านั้น)
- ไม่ทำวิดีโอสอนคณิตอัตโนมัติจาก LLM (ใช้ Video Factory แบบ scene spec เหมือนอังกฤษได้ในเฟส 4)
- ไม่เปลี่ยนระบบจอง/ค่าใช้จ่าย/ครู นอกจากเพิ่มฟิลด์ `subject`

---

## 2. สถาปัตยกรรม Multi-Subject

### 2.1 โครงไฟล์ใหม่

```
lib/subjects/
  index.js                 # registry: getSubject(id), listSubjects(), DEFAULT_SUBJECT = 'english'
  english/
    index.js               # wrapper: re-export ของเดิมจาก lib/games.js + lib/object-bank.js
  math/
    index.js               # subject definition (ดู 2.2)
    curriculum.js          # LEVELS M0–M8, SKILLS (id, strand, level, prereqs)
    generators.js          # ตัวสร้างโจทย์แบบ deterministic ต่อ skill
    games.js               # MATH_GAME_MODES + hydrateMathPayload()
    plan.js                # buildMathLessonPlan() (ใช้กติกา time-budget เดียวกับอังกฤษ)
    prompt.js              # buildMathPromptPack() — กฎครูคณิต
    placement.js           # แบบทดสอบวัดระดับ 8–10 ข้อ
public/subjects/
  math-games.js            # renderer ของเกมคณิต ลงทะเบียนผ่าน BrightSpeakGames.registerRenderer()
  math-visuals.js          # ten-frame, number line, base-10 blocks, clock, coins (SVG ล้วน ไม่มีรูปภายนอก)
docs/MATH-SUBJECT-DESIGN.md
test/math.test.js
```

### 2.2 Subject interface (สัญญาที่ทุกวิชาต้องมี)

```js
// lib/subjects/math/index.js
module.exports = {
  id: 'math',
  label: { th: 'คณิตศาสตร์', en: 'Math' },
  emoji: '🔢',
  kind: 'skill',                    // 'language' | 'skill'
  levels: LEVELS,                   // [{ id: 0, code: 'M0', ageMin: 3, ageMax: 4, title: {...} }, …]
  defaultLevelForAge(age) {},       // ใช้ตอนยังไม่ทำ placement
  gameModes: MATH_GAME_MODES,       // รูปแบบเดียวกับ GAME_MODES ของอังกฤษ + field `skills: [...]`
  buildLessonPlan(student, progress, durationMin, conn, opts) {},  // คืน { title, steps[], estimatedMin, … } รูปเดียวกับอังกฤษ
  hydratePayload(gameId, student, progress, conn, extra) {},
  buildPromptPack(ctx) {},          // คืน { roleRules, languageRule, boardRules, toolRules } เป็น string
  placement: { buildTest(student), scoreTest(answers) },
  recordOutcome(studentId, bookingId, events, conn) {}             // อัปเดต mastery รายทักษะ
};
```

`lib/subjects/index.js` เป็นที่เดียวที่รู้จักทุกวิชา:

```js
const SUBJECTS = { english: require('./english'), math: require('./math') };
function getSubject(id) { return SUBJECTS[id] || SUBJECTS.english; }
```

### 2.3 การเปลี่ยนฐานข้อมูล (migration แบบ `ALTER … try/catch` ตามแพทเทิร์นเดิมใน `lib/db.js`)

```sql
ALTER TABLE bookings ADD COLUMN subject TEXT NOT NULL DEFAULT 'english';

CREATE TABLE IF NOT EXISTS student_subject_progress (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  difficulty_offset INTEGER NOT NULL DEFAULT 0,
  placement_done INTEGER NOT NULL DEFAULT 0,
  last_lesson_summary TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (student_id, subject_id)
);

CREATE TABLE IF NOT EXISTS student_skill_mastery (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,                -- เช่น 'M2.add.within20'
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,      -- ถูกติดกันล่าสุด
  mastery REAL NOT NULL DEFAULT 0,        -- 0..1 (EWMA, ดู §6)
  last_seen_at TEXT,
  next_review_at TEXT,                    -- spaced repetition
  PRIMARY KEY (student_id, subject_id, skill_id)
);

ALTER TABLE student_seen_games ADD COLUMN subject_id TEXT NOT NULL DEFAULT 'english';
-- (ต้องเปลี่ยน PK เป็น (student_id, subject_id, game_id) → สร้างตารางใหม่แล้ว copy ข้อมูล เพราะ SQLite แก้ PK ไม่ได้)
```

- ข้อมูลอังกฤษเดิม (`students.level`, `placement_done`, `mastered_words_json`) **ไม่ต้องย้าย** — `english` wrapper อ่านจากคอลัมน์เดิมต่อไป ส่วนวิชาใหม่ใช้ `student_subject_progress`
- `ai-engine`/ค่าใช้จ่าย/telemetry ไม่ต้องแก้ ได้ subject ผ่าน `booking.subject` อยู่แล้ว (เพิ่มคอลัมน์ subject ในหน้า 💰 ค่าใช้จ่ายรายคาบ)

### 2.4 จุดที่ต้องแก้ในโค้ดเดิม (จุดเดียวต่อเรื่อง)

| ไฟล์ | การเปลี่ยน |
|---|---|
| `lib/booking.js` `createBooking()` | รับ `subject` (validate ด้วย `getSubject`) เก็บลง `bookings.subject` ; double-booking rule เดิมใช้ข้ามวิชา (เด็กเรียนได้ทีละคาบ) |
| `lib/booking.js` `startClassSession()` | `getSubject(b.subject).buildLessonPlan(...)` แทน `buildDailyLessonPlan` |
| `lib/memory.js` `buildClassroomSystemPrompt()` | ส่วนบุคลิกครู/ความจำ/greeting ใช้ร่วม; ส่วนกฎการสอน+กระดานดึงจาก `subject.buildPromptPack(ctx)` |
| `server.js` `/api/classroom/:id/complete` | เรียก `subject.recordOutcome()` เพิ่มจาก `recordClassOutcome` เดิม |
| `server.js` booking APIs | รับ/คืน `subject`; เพิ่ม `GET /api/subjects` (รายชื่อวิชา+ระดับของเด็ก) |
| `public/app.js` Lobby | การ์ดเลือกวิชา (ดู §8) + chip วิชาบนปฏิทิน/ประวัติ |
| `public/games-ui.js` | เพิ่ม `registerRenderer(gameId, fn)` + `registerHowToPlay(gameId, text)` แล้วให้ `render()` เช็ค registry ก่อนชุด `if (gameDef.id === …)` เดิม |
| `public/classroom.js` | เพิ่มเครื่องมือ Live `board_check_answer` / `board_show_hint` (§7) ; เลือก `ctx.subject` ไปแสดงบนหัวห้องเรียน |

---

## 3. หลักสูตรคณิตศาสตร์ M0–M8

อ้างอิง: สสวท. ตัวชี้วัดคณิตศาสตร์ อนุบาล–ป.6 (หลักสูตร 2560), Common Core K–6, แนว CPA ของ Singapore Math
ระดับ = ค่าเริ่มต้นตามอายุ แต่ placement / mastery ปรับขึ้นลงได้อิสระ

| ระดับ | อายุ (เทียบชั้น) | Strand หลัก | ทักษะ (skill id ตัวอย่าง) |
|---|---|---|---|
| **M0** | 3–4 (อ.1) | จำนวน, รูปร่าง | `M0.count.to5` นับ 1–5 ด้วยการแตะ · `M0.subitize.3` เห็นแล้วรู้ทันทีว่ามี 1–3 · `M0.compare.moreless` มาก/น้อยกว่า (ภาพ) · `M0.shape.basic` วงกลม/สามเหลี่ยม/สี่เหลี่ยม · `M0.size.bigsmall` ใหญ่/เล็ก · `M0.pattern.AB` แบบรูป AB |
| **M1** | 4–5 (อ.2) | จำนวน 0–10 | `M1.count.to10` · `M1.numeral.read10` อ่านเลข ๐–๑๐ และ 0–10 · `M1.match.qty-numeral` จับคู่จำนวนกับตัวเลข · `M1.order.1to10` เรียงลำดับ · `M1.pattern.ABC/AAB` · `M1.position` บน/ล่าง/ใน/นอก/หน้า/หลัง |
| **M2** | 5–6 (อ.3) | บวกลบเบื้องต้น | `M2.add.within5` (ภาพ) · `M2.sub.within5` (ภาพ, "หายไป") · `M2.compose.10` คู่ที่รวมได้ 10 (ten-frame) · `M2.count.to20` · `M2.measure.longshort` ยาว/สั้น สูง/เตี้ย · `M2.time.daynight` |
| **M3** | 6–7 (ป.1) | จำนวน ≤100, บวกลบ ≤20 | `M3.placevalue.tens-ones` · `M3.add.within20` · `M3.sub.within20` · `M3.compare.symbols` (<, >, =) · `M3.skip.2-5-10` · `M3.measure.nonstandard` · `M3.money.coins` เหรียญ 1/2/5/10 บาท · `M3.wordproblem.1step` |
| **M4** | 7–8 (ป.2) | บวกลบ ≤1,000, เริ่มคูณ | `M4.add.regroup` บวกมีทด · `M4.sub.regroup` ลบมีกระจาย · `M4.mult.groups` คูณจากกลุ่ม/อาร์เรย์ · `M4.time.clock-hour-half` · `M4.measure.cm-m` · `M4.money.change` ทอนเงิน · `M4.data.pictograph` |
| **M5** | 8–9 (ป.3) | สูตรคูณ, หาร | `M5.mult.tables2-10` · `M5.div.sharing` หารแบบแบ่งเท่าๆ กัน · `M5.fraction.unit` 1/2, 1/3, 1/4 (พิซซ่า) · `M5.time.5min` · `M5.measure.kg-g, l-ml` · `M5.data.bar` · `M5.wordproblem.2step` |
| **M6** | 9–10 (ป.4) | จำนวนใหญ่, เศษส่วน | `M6.placevalue.100k` · `M6.mult.2x1digit` · `M6.div.remainder` · `M6.fraction.equivalent` · `M6.fraction.compare` · `M6.decimal.tenths` · `M6.geometry.angles` (มุมฉาก/แหลม/ป้าน) · `M6.perimeter` |
| **M7** | 10–11 (ป.5) | ทศนิยม, ร้อยละ | `M7.fraction.add-sub` · `M7.decimal.ops` · `M7.percent.intro` · `M7.area.rect-tri` · `M7.volume.cuboid` · `M7.data.line` · `M7.wordproblem.multistep` |
| **M8** | 11–12 (ป.6) | อัตราส่วน, พีชคณิตเบื้องต้น | `M8.ratio` · `M8.percent.discount` (ลดราคาในร้าน) · `M8.gcd-lcm` ห.ร.ม./ค.ร.น. · `M8.equation.onestep` (□ + 7 = 15) · `M8.circle` · `M8.data.mean` · `M8.logic.puzzle` |

**กติกาหลักสูตร**
- ทุก skill มี `prereqs` (เช่น `M3.add.within20` ต้องผ่าน `M2.compose.10`) — plan จะไม่เลือก skill ที่ prereq ยังไม่ถึง mastery 0.6
- ระดับ M0–M2 **ห้ามมีตัวเลขเกิน 10 ในรูปตัวเลข** ต้องมีภาพประกอบทุกข้อ (เด็กยังอ่านไม่คล่อง)
- เงินใช้เหรียญ/ธนบัตรไทยจริง (1, 2, 5, 10 บาท; 20, 50, 100 บาท) วาดเป็น SVG
- เลขไทย (๐–๙) แสดงคู่กับเลขอารบิกที่ M1–M3 (ตั้งค่าได้ `showThaiNumerals`)

---

## 4. ตัวสร้างโจทย์ (Problem Generators) — หัวใจของความแม่นยำ

### 4.1 รูปแบบ

```js
// lib/subjects/math/generators.js
// generate(skillId, { rng, difficulty }) -> Problem
{
  id: 'p_…',                      // unique ต่อคาบ
  skillId: 'M3.add.within20',
  prompt: { th: 'มีแอปเปิ้ล 8 ลูก ได้เพิ่มอีก 5 ลูก รวมเป็นกี่ลูก?', en: '8 apples and 5 more. How many?' },
  answer: 13,                     // number | string | number[] (สำหรับเรียงลำดับ)
  answerType: 'int',              // 'int' | 'decimal' | 'fraction' | 'choice' | 'order' | 'time' | 'money'
  choices: [12, 13, 14],          // ตัวลวงจาก misconception (4.2) — ห้ามซ้ำ ห้ามเท่ากับคำตอบ
  visual: { kind: 'ten-frame', a: 8, b: 5, item: '🍎' },   // สิ่งที่ฝั่งจอวาด (§5)
  hints: [                        // ครูให้ทีละขั้น ไม่เฉลยทันที
    { th: 'เติม 8 ให้เต็ม 10 ก่อน ต้องเติมอีกกี่ลูก?', en: 'Make 10 first!' },
    { th: '8 + 2 = 10 แล้วเหลืออีก 3', en: '10 and 3 more' }
  ],
  explain: { th: '8 + 5 = 8 + 2 + 3 = 10 + 3 = 13', en: '8 + 5 = 13' },
  speakable: ['thirteen', 'สิบสาม', '13']   // คำที่ยอมรับเมื่อเด็กพูดตอบ
}
```

### 4.2 กติกาที่ generator ต้องรับประกัน (เขียนเป็น unit test ทุกข้อ)
1. **คำตอบเดียว**: ตัวเลือกทั้งหมดต้องต่างกันและมีถูกเพียงข้อเดียว (ตรวจด้วยการคำนวณซ้ำใน test)
2. **ตัวลวงมีเหตุผล**: มาจากความผิดพลาดที่เด็กทำจริง เช่น บวก ±1 (นับเกิน/ขาด), ลืมทด (`27+15 → 32`), สลับหลัก (`31 ↔ 13`), เศษส่วนบวกส่วน (`1/2+1/3 → 2/5`)
3. **ขอบเขตตัวเลข** ตรงระดับ — ไม่มีผลลบติดลบก่อน M8, ไม่มีหารไม่ลงตัวก่อน `M6.div.remainder`
4. **ไม่ซ้ำในคาบเดียว** (เก็บ set ของ `(skillId, operands)`) และ **ไม่ซ้ำข้อเดิมจาก 3 คาบล่าสุด**
5. **seeded RNG** (`mulberry32(seed)`) — seed เก็บใน lesson plan เพื่อให้รีโหลดหน้า (resume) ได้โจทย์ชุดเดิม
6. ข้อความโจทย์ภาษาไทยใช้ลักษณนามถูกต้อง (`ลูก`, `ตัว`, `คัน`, `ใบ`, `เล่ม`) — เก็บใน `ITEM_BANK` ของคณิต: `{ emoji:'🍎', th:'แอปเปิ้ล', classifier:'ลูก', en:'apple', enPlural:'apples' }`
7. ภาษาอังกฤษใช้ plural ถูก (`1 apple`, `2 apples`, `1 fish`, `2 fish`)

### 4.3 คำตอบด้วยเสียง
- ฝั่งเซิร์ฟเวอร์มี `normalizeSpokenNumber(text, lang)` แปลง "สิบสาม", "thirteen", "13", "สิบ-สาม" → 13 ; เศษส่วน "ครึ่งหนึ่ง"/"one half" → 1/2 ; เวลา "บ่ายสองโมง"/"two o'clock"
- ครู (LLM) **ไม่ตัดสินเอง** — เรียก `board_check_answer({ spoken })` แล้วพูดตามผลที่ได้ (ดู §7)

---

## 5. เกมคณิต (Game Modes)

ทุกเกมใช้ engine เดิม: 2 เฟส **Learn (ครูสาธิต CPA) → Quiz (สุ่มลำดับ)**, หน้าถ้วยรางวัล, round token, `later()`
แต่ละเกมระบุ skill ที่ใช้ได้; plan เลือกเกมจาก skill ที่ควรฝึกวันนั้น (ไม่ใช่สุ่มเกมก่อนแล้วค่อยหา skill)

| gameId | ชื่อ | ระดับ | Skills | กลไก (ตรวจด้วยโค้ด) |
|---|---|---|---|---|
| `count-tap` | Count & Tap Garden 🌼 | M0–M2 | count.*, subitize | แตะของทีละชิ้น ตัวเลขเด้งขึ้น 1,2,3… แล้วเลือก/พูดจำนวนรวม |
| `more-or-less` | Hungry Crocodile 🐊 | M0–M3 | compare.* | สองกอง เลือกกองที่ "มากกว่า"; M3 ลากสัญลักษณ์ < > = |
| `shape-safari` | Shape Safari 🔺 | M0–M2, M6 | shape.*, angles | หาของในฉากที่เป็นรูปทรงนั้น (ใช้ SVG ฉากเดิมได้) |
| `pattern-train` | Pattern Train 🚂 | M0–M2 | pattern.* | เติมตู้รถไฟถัดไปของแบบรูป AB/ABC/AAB/เพิ่มทีละ n |
| `ten-frame` | Ten-Frame Builder 🔟 | M1–M3 | compose.10, add.within20 | เติมจุดใน ten-frame ให้ครบ / "make 10" |
| `number-line-hop` | Frog Hop Number Line 🐸 | M2–M6 | add/sub, skip, decimal.tenths | กดให้กบกระโดดตามโจทย์ แล้วเลือกจุดที่หยุด |
| `base10-blocks` | Block Builder 🧱 | M3–M6 | placevalue.*, add/sub.regroup | ลากแท่งสิบ/ก้อนหน่วย สร้างจำนวน; แลก 10 หน่วย = 1 แท่ง (ทด) |
| `add-sub-story` | Story Sums 📖 | M2–M7 | wordproblem.* | โจทย์เรื่องสั้น + bar model ที่เติมตัวเลขได้ |
| `array-garden` | Multiplication Garden 🌱 | M4–M6 | mult.groups, mult.tables | ปลูกต้นไม้เป็นแถว×คอลัมน์ แล้วตอบผลคูณ |
| `share-the-snacks` | Fair Share Party 🍪 | M5–M6 | div.sharing, div.remainder | ลากขนมแจกเพื่อนให้เท่ากัน ที่เหลือคือเศษ |
| `pizza-fractions` | Pizza Fractions 🍕 | M5–M7 | fraction.* | แตะชิ้นพิซซ่าให้ได้เศษส่วนตามสั่ง / เทียบสองถาด |
| `clock-time` | What Time Is It? ⏰ | M2–M5 | time.* | หมุนเข็มนาฬิกา SVG ให้ตรงเวลา / อ่านเวลา |
| `baht-shop` | Little Baht Shop 🛒 | M3–M8 | money.*, percent.discount | ร้านค้า: จ่ายเหรียญให้พอดี / ทอนเงิน / ลดราคา % |
| `measure-lab` | Measure Lab 📏 | M2–M7 | measure.*, perimeter, area, volume | ไม้บรรทัด/ตาชั่ง/ถ้วยตวง แบบลากอ่านค่า |
| `graph-reader` | Graph Detective 📊 | M4–M8 | data.* | อ่านกราฟรูปภาพ/แท่ง/เส้น แล้วตอบคำถาม; M8 หาค่าเฉลี่ย |
| `mental-sprint` | Rocket Mental Math 🚀 | M3–M8 | ทุก skill ที่ mastery ≥ 0.7 | 5 ข้อเร็ว (ไม่มีจับเวลาบีบใน M3–M4) ใช้ทบทวน spaced review |
| `equation-balance` | Balance Scale ⚖️ | M7–M8 | equation.onestep | ตาชั่งสองข้าง หาค่า □ ให้สมดุล |
| `math-sing-along` | Counting Songs 🎵 | M0–M2 | count | ใช้ engine sing-along เดิม (เพลงนับเลข 1–10, Ten Little Fingers) |

**Payload ทุกเกม** = `{ problems: Problem[], learnItems: Problem[] (2 ข้อแรกให้ครูสาธิต), visualsConfig }`
ฝั่งจอใช้ `problem.visual` วาดเท่านั้น — ห้ามคำนวณคำตอบฝั่ง client ใหม่

---

## 6. Lesson Plan & Mastery

### 6.1 buildMathLessonPlan(student, progress, durationMin)
ใช้ค่าเวลาแบบเดียวกับอังกฤษ (`WARMUP_EST_MIN`, `GOODBYE_EST_MIN`, plan จบได้ก่อนเวลา) แล้ว:
1. **Review 1 เกม**: skill ที่ `next_review_at <= now` (spaced repetition) — ถ้าไม่มีให้ข้าม
2. **New/Practice 1–3 เกม**: skill ระดับปัจจุบันที่ prereq ผ่านแล้วและ mastery < 0.8 เรียงจาก mastery ต่ำสุด
3. **Fun finisher**: `mental-sprint` (M3+) หรือ `math-sing-along` (M0–M2)
4. **Goodbye** (ใช้ของเดิม)
- 10 นาที ≈ 2 เกม + goodbye ; 15 นาที ≈ 3 เกม + finisher + goodbye ; 20 นาที ≈ 4 เกม + finisher + goodbye
- เก็บ `seed` ใน plan เพื่อ resume

### 6.2 Mastery update (ทำใน `recordOutcome` และ real-time ระหว่างคาบ)
```
mastery_new = mastery_old * 0.7 + (correct ? 1 : 0) * 0.3        // EWMA
ใช้ hint แล้วถูก = นับเป็น 0.5
next_review_at = now + [1, 2, 4, 7, 14, 30][min(streak, 5)] วัน   // ผิด → streak = 0, ทบทวนพรุ่งนี้
```
- **เลื่อนระดับ**: skill หลักของระดับ (`core: true`) ≥ 80% มี mastery ≥ 0.8 → ขึ้นระดับ (แจ้งผู้ปกครองทาง Telegram แบบเดิม)
- **ลดความยากในคาบ**: ผิดติดกัน 2 ข้อใน skill เดียว → generator ใช้ `difficulty - 1` และครูกลับไปใช้ภาพ (Concrete/Pictorial)
- **ยากขึ้นในคาบ**: ถูก 4 ข้อติดโดยไม่ใช้ hint → `difficulty + 1`

### 6.3 Placement (คาบแรกของวิชา)
8–10 ข้อ เริ่มที่ระดับตามอายุ: ถูก 2 ข้อติด → ขึ้น 1 ระดับ, ผิด 2 ข้อติด → ลง 1 ระดับ (binary-search แบบ adaptive) ใช้เกม `count-tap`, `number-line-hop`, `add-sub-story` เท่านั้น จบด้วยการตั้ง `progress.level`

---

## 7. ครูคณิต: Prompt Pack & Live Tools

### 7.1 กฎใน prompt (ต่อท้าย persona/ความจำเดิม)
1. **NEVER CALCULATE.** คำตอบที่ถูกอยู่ใน `[BOARD_STATE].currentProblem.answer` เท่านั้น ห้ามคิดเลขเอง ห้ามพูดตัวเลขที่ไม่ได้อยู่บนกระดาน
2. **NEVER JUDGE BY YOURSELF.** เด็กพูดคำตอบ → เรียก `board_check_answer` ก่อนพูดว่าถูก/ผิด
3. **CPA**: ข้อใหม่ทุก skill → อธิบายด้วยของจริง/ภาพก่อน (“นับแอปเปิ้ลบนจอด้วยกันนะ”) แล้วค่อยใช้ตัวเลข
4. **Hint ladder**: ผิดครั้งแรก → ถามนำ (Socratic) ; ผิดครั้งที่สอง → `board_show_hint(1)` ; ครั้งที่สาม → `board_show_hint(2)` แล้วทำด้วยกัน ห้ามเฉลยทันที
5. **ภาษา**: ค่าเริ่มต้น `mathInstructionLang = 'th'` สำหรับ M0–M4 (คำศัพท์คณิตภาษาอังกฤษสอดแทรก เช่น "plus", "equals"), `'bilingual'` M5–M8 ; ปรับได้ในแอดมิน
6. **ไม่รั่วข้อถัดไป** และ **TOOL-HONESTY** เหมือนอังกฤษ: ถ้า tool ถูก block ห้ามแกล้งพูดว่าเปลี่ยนแล้ว
7. ประโยคสั้น 1–2 ประโยคต่อเทิร์น รอเด็กคิด (เด็กเล็กต้องการเวลา 5–10 วินาที — อย่าเร่ง)

### 7.2 เครื่องมือใหม่ (เพิ่มใน `classroom.js` tool list)
| tool | args | ผล |
|---|---|---|
| `board_check_answer` | `{ spoken: string }` | client normalize → เทียบ `answer` → `{ correct, normalized, expected?: (เฉพาะเมื่อ attempts ≥ 3), hintAvailable }` ; ถ้าถูก ทำงานเหมือนแตะถูก (ดาว, round token, advance) |
| `board_show_hint` | `{ level: 1\|2 }` | แสดง hint บนจอ + คืนข้อความ hint ให้ครูพูด |
| `board_show_visual` | `{ kind: 'concrete'\|'pictorial'\|'abstract' }` | สลับมุมมองของโจทย์เดียวกัน (CPA) |
- เครื่องมือเดิมที่ใช้ต่อได้: `board_next_step`, `board_next_round`, `board_award_star`, `board_highlight_item`, `board_start_song`
- เครื่องมือเฉพาะคำศัพท์ (`board_show_teach_card`, `board_mark_spoken_correct`) **ไม่ส่ง** ให้ครูคณิต — เครื่องมือเป็นส่วนหนึ่งของ subject (`subject.liveTools`)

### 7.3 `[BOARD_STATE]` ของคณิต
```json
{ "subject": "math", "game": "ten-frame", "phase": "quiz", "round": "3/6",
  "currentProblem": { "prompt": "...", "answer": 13, "visual": "...", "attempts": 1, "hintsShown": 0 },
  "answerPending": false, "howToPlay": "..." }
```

---

## 8. UI/UX

- **Student Lobby**: การ์ดใหญ่ 2 ใบด้านบน "🗣️ English" / "🔢 คณิตศาสตร์" แสดงระดับ (Lv.0 / M2), ดาวสะสมแยกวิชา, ปุ่ม "เข้าเรียน" ของคาบถัดไปในวิชานั้น
- **ปฏิทินจอง**: ตอนเลือกเวลา มี segmented control เลือกวิชา; จุดบนวันในปฏิทินแยกสี (อังกฤษ = ฟ้า, คณิต = ส้ม) ; สรุปเดือนนับแยกวิชา
- **ห้องเรียน**: badge วิชาบนหัว ; กระดานคณิตใช้ตัวเลขขนาดใหญ่ ≥ 48px ; ปุ่มตอบ ≥ 64px (นิ้วเด็ก 3 ขวบบน iPad)
- **Parent portal**: แท็บ "ทักษะคณิต" — heatmap ทักษะต่อ strand (จำนวน/การดำเนินการ/การวัด/เรขาคณิต/ข้อมูล), ทักษะที่ต้องทบทวน, ประวัติระดับ
- **Admin knobs** (ใน settings เดิม): `mathInstructionLang`, `showThaiNumerals`, `mathHintPolicy` (`ladder`|`immediate`), `mathSprintTimer` (on/off), `mathMaxGamesPerClass`

---

## 9. รองรับภาษาอื่นในอนาคต (Language Packs)

วิชาภาษาใหม่ไม่ต้องเขียนเกมใหม่ — ใช้ engine คำศัพท์เดียวกับอังกฤษ:

```
lib/subjects/lang/
  engine.js            # ย้าย logic จาก lib/games.js ที่ไม่ผูกกับภาษาอังกฤษมาไว้ที่นี่ (เฟสหลัง)
  packs/en.js          # { code:'en', voice:'en-US-…', ttsRate, phonics: onsetSound(), articles: withArticle(), objectBank, songs }
  packs/zh.js          # { code:'zh', voice:'zh-CN-XiaoxiaoNeural', pinyin+tones แทน phonics, measure words, objectBank(zh, pinyin, th) }
```
- subject id: `english` (คงไว้เพื่อ backward-compat) , `chinese`, `japanese` …
- Object bank แยก **ภาพ/แนวคิด** (emoji, category, sizeRank) ออกจาก **คำในแต่ละภาษา** (`labels: { en, zh, th, ja }`) — ใช้ภาพชุดเดียวกันทุกภาษา
- เกมที่ผูกกับตัวอักษรละติน (`phonics-detective`, `stop-the-bus`, `word-bingo` แบบสะกด) ประกาศ `requires: ['latin-alphabet']` และ plan จะไม่เลือกให้ภาษาที่ไม่รองรับ
- ครู: persona เดิม + `languagePack.teacherRules` (เช่น จีน: ออกเสียง 4 เสียงวรรณยุกต์, สอน pinyin หลัง M… )

---

## 10. แผนการพัฒนา (เฟส) + เกณฑ์รับงาน

| เฟส | งาน | เกณฑ์ผ่าน |
|---|---|---|
| **1. Registry** | `lib/subjects/` + english wrapper + `bookings.subject` + `student_subject_progress` + `GET /api/subjects` | test เดิม 14 ข้อผ่านทั้งหมดโดยไม่แก้ test ; คาบอังกฤษทำงานเหมือนเดิมทุกอย่าง |
| **2. Math core** | curriculum.js, generators.js (M0–M4 ก่อน), 6 เกมแรก: `count-tap`, `more-or-less`, `ten-frame`, `number-line-hop`, `pattern-train`, `add-sub-story` + `math-visuals.js` | `test/math.test.js`: สุ่ม 2,000 โจทย์ต่อ skill → คำตอบถูก 100%, ตัวเลือกไม่ซ้ำ, ไม่มีถูกสองข้อ, เลขอยู่ในขอบเขตระดับ |
| **3. Classroom** | prompt pack, `board_check_answer`, `board_show_hint`, Lobby/calendar subject picker, placement | ทดสอบใน Chromium ด้วย mock Live (แบบที่ใช้กับอังกฤษ): ตอบด้วยเสียง "สิบสาม" → ถูก ; ตอบผิด 3 ครั้ง → hint 1, hint 2 ; 0 console errors ทั้ง iPad landscape / mobile |
| **4. M5–M8** | generators + เกมที่เหลือ, parent skill heatmap, spaced review | mastery/level-up unit tests ; รายงานผู้ปกครองแสดงถูก |
| **5. Content** | วิดีโอคณิตผ่าน `scripts/seed-video-lessons.js` แพทเทิร์นเดียวกัน (เช่น "Counting 1–10", "Make 10", "Telling Time") | คลิปมี pause point ตรงท้ายทุกฉาก, เสียงไม่ถูกตัด |

**ห้ามข้าม**: ทุกเฟสต้อง deploy ตามขั้นตอนเดิม (copy repo → live dir, bump `?v=` ใน `index.html`, `pm2 restart 8`) และ commit/push + แจ้ง Telegram

---

## 11. บทเรียนจากวิชาอังกฤษ (ต้องทำตั้งแต่แรก)

บั๊กเหล่านี้เกิดจริงในวิชาอังกฤษและแก้แล้ว — เกมคณิตต้องใช้กลไกเดียวกัน:

1. **Timer รั่วข้ามด่าน** → ทุก `setTimeout` ในเกมต้องใช้ `later(fn, ms)` (ผูกกับ session ปัจจุบัน) และทุก `setInterval` ต้องลงทะเบียนใน cleanups ; `runCleanups()` ก่อน `initSession()` เสมอ
2. **แตะถูก + ครูกด mark ถูกพร้อมกัน = ข้ามข้อ** → ใช้ `getRoundToken()` / `expectRoundToken` และ `session.roundLocked` ระหว่างฉลอง
3. **กระดานว่างแต่ครูยังถาม** → ถ้าไม่มีสิ่งที่ตอบได้บนจอ ต้อง `enterCompletedPhase` ทันที ; `visibleItems` ต้องมีเฉพาะของที่ยังกดได้
4. **ครูมโน** → ห้ามส่งชื่อเกมถัดไปใน `[BOARD_STATE]` ก่อนจบเกม ; tool ที่ถูก block ต้องคืน snapshot ปัจจุบัน
5. **เกมจบเร็วเกินเพราะนับคำตอบจากเสียงซ้ำ** (memory-flip เคยจบหลังจับคู่ 1 ชุด) → เกมที่มีหลายขั้นต้องใช้ `stayRound: true` และจบเมื่อเงื่อนไขของเกมครบจริงเท่านั้น
6. **XSS** → ข้อความทุกชิ้นที่มาจาก payload/AI ต้องผ่าน `escHtml()` ก่อนใส่ `innerHTML`
7. **Gemini Live หลุดทุก ~10 นาที** → ใช้ session resumption ใน `live-engine.js` ที่มีอยู่แล้ว ห้ามสร้าง connection ใหม่เอง
8. **รีโหลดกลางคาบ** → plan เก็บใน `bookings.lesson_plan_json` + progress ใน localStorage (`bs_class_progress_<bookingId>`) ; generator ต้อง seeded เพื่อให้ได้โจทย์ชุดเดิม
9. **ระดับ 0 ถูก clamp เป็น 1** (`Number(x) || 1`) → ใช้ `??` หรือ `Number.isFinite` เสมอเมื่อ 0 เป็นค่าที่ถูกต้อง
10. **ภาพซ้ำในกระดานเดียว** → เด็กที่อ่านไม่ออกแยกไม่ได้ ; ของในโจทย์คณิตหนึ่งข้อใช้ emoji ชนิดเดียว แต่ตัวเลือกต่างข้อต้องไม่ใช้ภาพที่สับสนกัน
