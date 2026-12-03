# Papercut Craft (ลุคกระดาษตัดแปะ) + Foot-Locked Doodle Gait

> เพิ่มเมื่อ 2026-12-03 จากคลิป Heyjune Motion (สไตล์ papercut ในปกคลิป + สกิลฟรี `line-art-animation`)
> **ใช้เป็นชุดคอมโพเนนต์ (`components/fx`) ไม่ได้ลงทะเบียนเป็น `look-47`** เพื่อไม่ไปชนระบบ 46 สไตล์/`studio_job.py`/`StudioEngine` เดิม — เรียกใช้ในโปรเจกต์ Remotion ได้เลย
> สี/รูปทรงเป็นของเราเอง ไม่ลอกตัวละคร โลโก้ หรือฉากของต้นฉบับ

## 1) Papercut Kit — `src/components/fx/PapercutKit.tsx`

| Export | ทำอะไร | Props หลัก |
| :--- | :--- | :--- |
| `PAPERCUT_PALETTE` | พาเลตต์อุ่น: `navy #262F66`, `cream #F6E9CC`, `paper #FFFBEF`, `terracotta #C65A32`, `olive #7C8A4B`, `mustard #E0A93B`, `ink #33201C` | — |
| `PapercutSticker` | ห่อ **อะไรก็ได้** (SVG/รูป/ข้อความ) ด้วยขอบกระดาษขาว die-cut + เงาแข็ง + เอียงเล็กน้อย + ป๊อปด้วย spring | `border` (10), `shadow` ([6,10]), `rotate`, `startFrame` (ไม่ใส่ = โชว์ตลอด) |
| `PapercutCard` | การ์ดข้อความ (กรมท่า) ขอบเย็บประ + เกรนกระดาษ **ปรับขนาดฟอนต์ไทยให้พอดีกล่องอัตโนมัติ** (`fitThaiText`) | `text`, `width`, `fill`, `rotate`, `startFrame`, `maxLines`, `maxFontSize`, `minFontSize` |
| `PapercutBackdrop` | ฉากหลังเนินกระดาษซ้อนชั้น มีเงาแข็งขอบบน + พารัลแลกซ์ช้าๆ | `wall`, `layers[]`, `drift` |

กติกา (QA ก่อนส่งงาน):
- **ใช้กระดาษ 3 ชั้นขึ้นไปเท่านั้น** (backdrop → แผงภาพ → การ์ดข้อความ) ห้ามไล่สีเรนเดอร์ 3D / glow / เบลอ — เงาต้อง **แข็ง ไม่เบลอ** (hard offset)
- การ์ดข้อความ **1 ใบต่อซีน** ข้อความสั้น (ไม่เกิน 2 บรรทัด), `lineHeight ≥ 1.38` (มีในคอมโพเนนต์แล้ว)
- เคารพ Safe Zone 9:16 (`top ≥ 150`, `bottom ≥ 260`)
- ห้ามใส่ใบหน้าคนจริง/ตัวละครของเพจอื่น; เนื้อหาศาสนาให้ใช้ลวดลายนามธรรมตามกฎเดิม (ห้ามวาดท่านนบี ﷺ / ใบหน้ามนุษย์)
- ทุกอย่างขับด้วย `frame` เท่านั้น (ไม่มี `Math.random`, ไม่มี CSS transition)

ตัวอย่าง:
```tsx
import { PapercutBackdrop, PapercutCard, PapercutSticker } from '../../components/fx';

<PapercutBackdrop />
<PapercutCard text="อยากให้ Claude ทำ Animation เก่งขึ้น?" startFrame={4} width={900} />
<PapercutSticker rotate={1.5} startFrame={14}><svg .../></PapercutSticker>
```
ดูภาพจริงที่คอมโพสิชัน `FxShowcase` (`src/projects/fx-showcase/FxShowcase.tsx`).

## 2) Foot-Locked Gait — `src/components/fx/gait.ts` + `Person walk`

หลักคิดจาก `line-art-animation` ที่ทำให้ตัวละครเดิน "ไม่ไถล" และดูเหมือนวาดมือ:
1. **เท้าที่เหยียบพื้นอยู่ต้องนิ่งในโลก** — เทียบกับสะโพกมันจึงถอยหลังด้วยความเร็วเท่าที่ตัวเดินไปข้างหน้า (`travelPerFrame = stride / (duty × cycleFrames)`)
2. **ความสูงสะโพกคิดจากระยะที่ขายื่นถึง** — สูงสุดตอนขาตรงกลางก้าว ต่ำสุดตอนสองเท้ากางสุด (`hip dip`)
3. **เข่า 2-bone IK** งอไปทางที่เดิน
4. **แขนขาแบบเส้นปากกาคู่ ไม่ปิดหัวท้าย** (`penLimbPaths`, `strokeLinecap="butt"`) — ใช้กับธีม `stick` (`look-5` Ink Doodle)

วิธีใช้ใน Remotion:
```tsx
import { gaitTravelX } from '../../components/fx';
const opts = { frame, fps, cycleSec: 0.9, stride: 92, legLen: 144 };
const x = startX + gaitTravelX(opts) * scale;          // ต้องคูณ scale ของตัวละคร ไม่งั้นเท้าไถล
<Person ctx={ctx} x={x} y={groundY - 292 * scale} s={scale} legs walk={{ cycleSec: 0.9, stride: 92, frame }} pose="stand" facing={1} />
```
- `walk` ใช้ได้เฉพาะเมื่อ `legs` เปิด; **ไม่ใส่ `walk` = ขาแบบเดิมทุกพิกเซล** (ไม่กระทบ `look-5/7/8` และ shot เดิม)
- `pose="stand"` + `walk` = แขนแกว่งสวนกับขาอัตโนมัติ; pose อื่นๆ (point/present ฯลฯ) แขนคงตามเดิม
- เส้นฐานพื้น local ของ Person: stick = `y + 292·s`, blob = `y + 330·s`
- ส่ง `contact dots` ได้จาก `footLockedGait(opts).groundedL/groundedR` (ดูใน `FxShowcase`) เพื่อตรวจว่าเท้าไม่ไถล
- ข้อควรระวัง: `stride` ต้อง < `legLen × 1.7`; `cycleSec` 0.8–1.1 ดูเป็นธรรมชาติ

## 3) ต่อยอดได้ภายหลัง (ยังไม่ทำ)
- ลงทะเบียน Papercut เป็นสไตล์เต็มใน `studio_style_presets.json` + `styleDirector` (ต้องออกแบบ shot ต่อประเด็น)
- ฉากเปลี่ยนเวลา กลางวัน→กลางคืนแบบ `line-art-animation` (หน้าต่าง/โคมไฟสว่างเอง) สำหรับธีม ink
