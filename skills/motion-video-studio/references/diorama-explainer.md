# look-47 · Diorama Explainer (ไดโอรามาเล่าเรื่อง)

> เพิ่มเมื่อ 2026-12-07 · ถอดแบบจาก Reel ของเพจอียิปต์ **إزاي ده؟** ("เป็นไปได้ยังไง?") ตอน
> *"إزاي تصلي جوّه الكعبة من غير ما تدخلها؟"* (facebook.com/reel/1133670819425373 · ยาว ~57 วิ แล้ววนซ้ำ)
> คลิปตัวอย่างแรกของสไตล์นี้: `DioramaHijrIsmail` (`src/projects/diorama-hijr/`)

## 1. ถอดแบบคลิปต้นฉบับ — เขาเดินคลิปยังไง

| ช่วง | เวลา (ต้นฉบับ) | เนื้อหา | ภาพ |
|---|---|---|---|
| Hook | 0–3 วิ | คำถามชวนสงสัย "ละหมาดในกะอ์บะฮ์โดยไม่ต้องเข้าไปได้ยังไง?" | กะอ์บะฮ์สมบูรณ์บนลานมะฏอฟ คนตัวจิ๋วเดินรอบ |
| Bridge | 3–6 วิ | "มาเล่าตั้งแต่ต้น" | ตัดกลับอดีต พื้นทราย บล็อกลอย |
| Story | 6–30 วิ | กำแพงหินไม่มีหลังคา → กุเรชรื้อ-สร้างใหม่ → ใช้แต่ทรัพย์ฮะลาล → เงินไม่พอ | **วัตถุชิ้นเดียวเปลี่ยนรูปตามเรื่อง**: กำแพงเตี้ย → รื้อ → ก่ออิฐขึ้นทีละชั้น |
| Reveal | 30–42 วิ | ฐานเดิมสี่เหลี่ยมผืนผ้า → สร้างสั้นลง + กำแพงครึ่งวงกลม → "≈3 ม. คือส่วนหนึ่งของกะอ์บะฮ์" | ฐานเดิมแบบโปร่ง (x-ray) เส้นวัดระยะแดง ป้ายตัวเลข "١.٣١ م" "٨.٤٦ م" |
| Twist/History | 42–50 วิ | นบีอยากคืนแต่กลัวฟิตนะฮ์ → ฮ.ศ. 64 สร้างคืน → ถูกปรับกลับ → อิมามมาลิกห้ามแตะ | ตัวอาคารยืด-หดกลับ กล้องหมุนรอบ |
| Rule | 50–55 วิ | วันนี้ละหมาดในฮิจรฺ = ละหมาดในกะอ์บะฮ์ / ข้างนอกกำแพงไม่ใช่ | ✕ สีแดงบนพื้น คนเดินผิดทาง |
| CTA | 55–57 วิ | "กดไลก์ แชร์ ให้คนที่จะไปอุมเราะฮ์" | ดึงกล้องออกกว้าง |

**จังหวะ:** ซับ 1 ท่อน ≈ 1.5–3 วิ, ภาพเปลี่ยน "สถานะ" ทุก 3–6 วิ แต่ **ไม่ตัดภาพ** — กล้องลอยต่อเนื่องในโลกเดียว
**หัวใจ:** คนดู "เห็น" ประวัติศาสตร์เกิดขึ้นบนโมเดลจำลอง แทนการอ่านตัวหนังสือ

## 2. ไวยากรณ์ภาพ (Visual Grammar)

| องค์ประกอบ | สเปก |
|---|---|
| พื้นหลัง | กระดาษครีม `#EFE6D3` + เกรน feTurbulence (α≈0.09) + วิกเนตต์ `#D6C6A6` ขอบ |
| พื้นโลก | ลานกระเบื้อง `#F1EADC` เส้น `rgba(58,48,38,.13)` ทุก 46 หน่วย / ทราย `#E6D7B8` (ฉากอดีต) / วงแหวนเส้นประจางบนพื้น |
| วัตถุ | ทรงตัน convex (กล่อง ปริซึม ทรงกระบอก ผนังโค้ง) แสง lambert จากซ้ายบน เส้นขอบหมึก `#3A3026` ~2px เงาพื้นเฉียง α 0.1 |
| ผิว | `brick` (ชั้นอิฐ + รอยต่อสลับ), `stone`, `kiswa` (ดำ + แถบทอง 62–69% + ประตูทอง), `marble`, `planks`; หลังคา `tiles`/`planks`/`open` |
| คน | หมากแคปซูลไร้หน้า (ขาว = ชุดอิห์รอม, น้ำตาลเข้ม, แดง = ตัวอย่างที่ผิด) |
| ป้าย | แคปซูลขาว `#FFFDF7` ขอบหมึก 2.5px เงาแข็ง 6px — โทน `gold` `#F2B630` สำหรับชื่อเฉพาะ, `red` `#C0392B` สำหรับข้อห้าม |
| เส้นวัดระยะ | แดงเส้นประ 10/7 + ขีดปลาย + ป้ายค่ากลางเส้น (วาดยืดออก 18 เฟรม) |
| เครื่องหมาย | ✕ แดง / ✓ เขียว `#3E8E5A` เด้ง easeOutBack |
| X-ray | `ghost` 0..1 → โปร่ง + เส้นประ ใช้โชว์ "ฐานเดิม/ส่วนที่มองไม่เห็น" |
| ซับไตเติล | การ์ดขาวมุมโค้ง 26 ฟอนต์ Noto Sans Thai 800 ~52px คำสำคัญมี **แถบมาร์กเกอร์เหลืองวิ่งจากซ้าย** (subtitle mode `card`) |
| แท็กซีรีส์ | ป้ายเล็กมุมบน (ต้นฉบับ "إزاي ده؟" → ของเรา "รู้หรือไม่ ?") |

**ข้อห้าม:** glow/neon/gradient ฉูดฉาด · วัตถุหลักหลายชิ้นแย่งซีน · ใบหน้ามนุษย์ (ห้ามวาดท่านนบี ﷺ/เศาะหาบะฮ์เด็ดขาด) · ข้อความยาวบนจอ · เฟรมดำ/ตัดแข็ง

## 3. การเคลื่อนไหว (Motion)

1. **ก่อร่าง (build):** `build` 0→1, เปิด `courses: true` ให้ขึ้นทีละแถวอิฐ; วัตถุหลายชิ้นใช้ `heroObject(kind, {build})` ประกอบจากล่างขึ้นบนทีละชิ้น
2. **รื้อ:** `build` 1→0 + debris ลอยขึ้น
3. **ต่อเติม/หด:** interpolate footprint (เช่น `leftX` ของกะอ์บะฮ์) — ใช้เล่า "ก่อน/หลัง" ในวัตถุเดียว
4. **กล้องต่อเนื่อง:** keyframe `yaw / pitch / zoom / target` (`cameraAt`) — easeInOutCubic, zoom แบบเรขาคณิต; **keyframe แรกของซีนถัดไป = keyframe สุดท้ายของซีนก่อน** จะได้ one-take
5. **เปลี่ยนยุค:** paper-flash สีกระดาษ 12 เฟรม (ไม่ใช่ fade ดำ)
6. **ป้าย/✓✕/เส้นวัด ผูกกับคิวซับ:** `cueF(starts, i)` = เฟรมเริ่มของซับท่อนที่ i → ป้ายเด้งตรงคำที่พูด; ใช้ `until` ให้ป้ายหายก่อนป้ายใหม่ (กันซ้อน)
7. **คนเดินเฏาะวาฟ:** `ringWalkers()` เดินทวนเข็มนาฬิกา (มองจากบน) ด้วยความเร็วสุ่มแบบ deterministic

## 4. เอนจิน (`src/components/diorama/`)

```ts
import { DioramaScene, DioramaCaption, DioramaSeriesTag, box, cylinder, arcWall,
         cameraAt, ringWalkers, DIO } from '../../components/diorama/engine';
import { heroObject, heroHeight, inferDioramaObject } from '../../components/diorama/objects';

// พิกัด: x → ขวา, y → ลึกเข้าไป, z → ขึ้น (1 ม. ≈ 20 หน่วย)
const cam = cameraAt(localFrame, [
  { at: 0,   yaw: 10, pitch: 60, zoom: 0.7, target: [0, 0, 40] },
  { at: dur, yaw: 35, pitch: 38, zoom: 1.1, target: [-80, 0, 60] },
], { yaw: 30, pitch: 38, zoom: 1, target: [0,0,60], cx: 540, cy: 860 });

<DioramaScene width={1080} height={1920} frame={frame} fps={fps} camera={cam}
  solids={[ box('k', 0, 0, 220, 240, 260, { color: DIO.kiswa, side: 'kiswa', doorFace: 0 }),
            ...arcWall('hijr', -110, 0, 178, 164, 98, 262, 28, { color: DIO.marble }) ]}
  pawns={ringWalkers(40, 0, 0, 300, 560, frame, 9, fps, 'tw').map((p, i) => ({ key: `p${i}`, pos: p }))}
  ground={{ tile: 46, extent: 2200, plazaColor: '#F1EADC', rings: [{ cx: 0, cy: 0, r: 330 }] }}
  debris={{ count: 20, seed: 'd', radius: 500 }}
  overlays={[{ kind: 'dim', from: [-170,120,6], to: [-110,120,6], text: '≈ 3 ม.', appear: 90 },
             { kind: 'tag', at: [-200,0,40], text: 'ฮิจรฺอิสมาอีล', tone: 'gold', appear: 60, until: 150 },
             { kind: 'mark', at: [-180,0,60], mark: 'x', appear: 200 }]}
/>
<DioramaCaption cues={cues} frame={frame} fps={fps} bottom={330} />
```

| API | หน้าที่ |
|---|---|
| `box / cylinder / arcWall` | ทรงตัน convex (arcWall แตกเป็นท่อนเพื่อให้ painter's sort ถูก) · `build`, `courses`, `lift`, `spin`, `outlineOnly` |
| `SolidStyle` | `color, topColor, side, top, ghost, opacity, course, doorFace, emphasis` (emphasis = กรอบประเหลืองรอบวัตถุ) |
| `Overlay` | `tag` · `dim` · `mark` · `arrow` (โค้งรอบจุดศูนย์กลาง) · `pin` (หมุด + เส้นชี้) — ทุกตัวมี `appear` และ `until` |
| `heroObject(kind)` | คลังวัตถุ 13 แบบ: `tower building house mosque kaaba coins server phone tree pyramid factory books bridge` |
| `inferDioramaObject(text)` | เดาวัตถุจากคีย์เวิร์ดไทย/อังกฤษ (เงิน→coins, มัสยิด→mosque ...) |

ทุกอย่าง deterministic (ใช้ `random(seed)` ของ Remotion) — ไม่มี WebGL จึงเรนเดอร์บนลูกข่ายทุกเครื่องได้

## 5. ใช้ผ่านโรงงานวิดีโอ (`/video-studio`, StyleDirector)

`styleId: "look-47"` → `src/studio/styleDirector/batchS.tsx` (v2 — 2027-01-02) · ซับไตเติลโหมด `card` อัตโนมัติ

**กฎเหล็ก v2 (แก้ปัญหากล่องสี่เหลี่ยมซ้อนซ้ำซาก):**
- **ทุกช็อตใช้ AI-drawn `scene.storyProps` เป็นพระเอกเสมอ** (`heroObject()` กล่อง 3D เป็นแค่ fallback สุดท้ายเมื่อไม่มี `storyProps` เท่านั้น)
- **ห้ามใช้ `diorama-measure-stat` ในซีนที่ไม่มี `stat.value` จริง** และห้าม regex ดึงเลขหะดีษ/ปีจาก `subtitle`/`source` มาเป็น stat มั่วอีกต่อไป (แก้บั๊ก `2,743`)
- **ปลดล็อก `scene_props.py`** ให้เจนวัตถุเฉพาะเรื่องสำหรับ `look-47` แม้มี `source` (และถ้ามี `propBrief` แม้มี `arabic`) — คงกฎห้ามวาดใบหน้าบุคคลเสมอ
- **ยกเลิกแท่นสี่เหลี่ยม `box('plinth')` และลูกบาศก์ `debris` ลอยรก** — เปลี่ยนเป็นฐาน `island` / `archpad` / `disc` / `oval` และ 4 เลย์เอาต์หลากหลาย

| shot | ใช้เมื่อ |
|---|---|
| `diorama-build-title` | ซีนเปิด — วัตถุจริงตั้งบนเกาะ/แท่นวงกลมพร้อมเส้นวงโคจรและของประกอบ |
| `diorama-prop-hero` | วัตถุเฉพาะเรื่อง 4 เลย์เอาต์สลับอัตโนมัติ (กลางเกาะ / ซ้าย-ขวา / วงเรดาร์) — ใช้ซ้ำได้ |
| `diorama-cutaway-lens` | แว่นขยายผ่าตัดขวางซูมกลไก/รายละเอียดสำคัญ — ใช้ซ้ำได้ |
| `diorama-flow-path` | เส้นทางกระบวนการ S-curve เชื่อมวัตถุ 2–3 ชิ้นด้วยลูกศรประ — ใช้ซ้ำได้ |
| `diorama-stage-diorama` | เวทีเกาะไดโอรามาเล่าเหตุการณ์ ฉากหลังภูเขากระดาษ + มีมิติหน้า-หลัง — ใช้ซ้ำได้ |
| `diorama-steps-stack` | `steps`/`bullets` — วัตถุหลักคู่โหนดตัวเลขวงกลมเชื่อมเส้นประ |
| `diorama-measure-stat` | `stat` (เฉพาะที่มี `stat.value` จริง) — เส้นวัดระยะแดง / หน้าปัดครึ่งวงกลม / เกจแนวนอน |
| `diorama-compare-twin` | `compare` — แท่นวงรีคู่เทียบ 2 วัตถุต่างกันจริง + VS + ✓/✕ |
| `diorama-xray-reveal` | `quote`/สรุป — วัตถุจริง + วงสแกนทองเผยแกนภายใน/รายละเอียดสำคัญ + หมุดป้าย |

## 6. ทำคลิปเฉพาะเรื่อง (bespoke) — แนะนำสำหรับเรื่องสถาปัตยกรรม/ประวัติศาสตร์

ดูต้นแบบ `src/projects/diorama-hijr/HijrIsmail.tsx`:
1. เขียน `script.json` (Hook → "เล่าตั้งแต่ต้น" → เรื่องทีละสถานะ → เฉลย → กฎ/ข้อควรรู้ → CTA) ซับท่อนสั้น 1 คำไฮไลต์
2. `motion-studio tts script.json -o /tmp/<slug> --voice gemini:Charon --style religious` (ศาสนา) หรือ `documentary`
3. ออกแบบ "โลกเดียว" (ค่าคงที่ตำแหน่ง/ขนาด) แล้วเขียน `Builder` ต่อซีน → คืน `{ solids, pawns, ground, debris, overlays, camKeys }`
4. ผูกป้ายกับ `cueF(starts, i)` — **นับ index ซับใหม่ทุกครั้งที่แยก/รวมท่อนซับ**
5. ภาพนิ่งตรวจ: `motion-studio render <Comp> --still N --props timeline.json` (ไม่กี่เฟรม) → MP4 เต็ม offload อัตโนมัติ
6. `mix --bgm dawn_ambient` (ศาสนา) หรือ `story_cinematic`

## 7. เช็กลิสต์ QA เฉพาะสไตล์

- [ ] ป้ายไม่ซ้อนกัน (ใช้ `until` / ย้าย anchor / `dy`)
- [ ] กล้องต่อเนื่องข้ามซีน (keyframe ปลาย = ต้นซีนถัดไป) ไม่มีกระตุก
- [ ] ขอบพื้นลาน (`extent`) ไม่โผล่ในเฟรม
- [ ] วัตถุหลักกว้าง ≥ 40% ของเฟรม (StyleDirector ใช้ `Z = 2.15`)
- [ ] ไม่มีอะไรใต้ y=1420 นอกจากการ์ดซับ · ไม่มีใบหน้าคน
- [ ] เนื้อหาศาสนา: แหล่งอ้างอิงบนจอทุกซีนที่อ้างหลักฐาน + ปิดด้วย วัลลอฮุอะอฺลัม

## Story Props — วาดวัตถุใหม่ตามเนื้อหา (2026-12-15)
สไตล์นี้กำหนด **โลก/โทนสี/วิธีวาด** เท่านั้น — วัตถุในภาพต้องมาจากเรื่องที่เล่า ห้ามยัดหัวข้อเทค/ประวัติศาสตร์ลงภาพอุปมาเดิม (เมือง-ฝน, กล่องหล่น, เรือ, ต้นกล้า, ตะเกียง, มัสยิด)
- โรงงาน: `direction.propBrief` ต่อซีน → `scripts/scene_props.py` ให้ AI วาด 1–3 วัตถุ (hero/held/extra, กรอบ 400×400) ตามไวยากรณ์ภาพของสไตล์ → `scene.storyProps` → ช็อต `diorama-prop-hero` / `sil-prop-scene` / `parable-prop-stage` (ใช้ซ้ำได้)
- คลิปไม่ใช่ศาสนา: ภาพอุปมาเดิมได้ไม่เกิน 1 ซีน, look-48 เปลี่ยนมัสยิดเป็นศาลากลาง+หอนาฬิกา (`worldTheme: secular`)
- สคริปต์เก่าที่ไม่มี propBrief: `plan_prop_briefs` ให้ AI วางใหม่จากคำบรรยาย; วาดซ้ำ: `venv/bin/python scripts/scene_props.py --job <dir> --force`
- คลิป bespoke ก็ใช้ `<StoryProp>` จาก `src/components/storyprops` ได้ — ต้องวาดวัตถุใหม่ทุกเรื่อง
