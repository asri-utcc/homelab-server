/* health-settings-studio.js — Wahid Bio-OS Unified Flexible Settings Studio
 * ศูนย์ปรับแต่งทุกการตั้งค่าของระบบสุขภาพ, โภชนาการ, AI โค้ช, โทรเตือน, เวท, นิสัย และแอนิเมชัน
 * ออกแบบให้ยืดหยุ่นสูงสุด: 1-Click Presets, Live Formula Preview, Instant Search, Sticky Unsaved Bar,
 * Toggle Switches, Sliders + Steppers, Day Pills, Time Chips, Habits Inline Editor, Export/Import JSON
 */
(function () {
  'use strict';

  const DOW_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const ACTIVITY_FACTORS = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };
  const PACE_DEFICITS = { gentle: 500, standard: 750, fast: 1000 };
  const HABIT_ICONS = ['🌙', '💧', '🥩', '📸', '🚶', '🚫', '🏋️', '🥗', '🍵', '🧘', '⚖️', '🎯', '🔥', '✨'];
  const HABIT_CATEGORIES = [
    ['sleep', 'การนอน'],
    ['hydration', 'น้ำดื่ม'],
    ['nutrition', 'โภชนาการ'],
    ['tracking', 'การบันทึก'],
    ['movement', 'การเคลื่อนไหว'],
    ['fasting', 'คุมเวลา/IF'],
    ['custom', 'กำหนดเอง'],
  ];

  const SECTIONS = [
    { id: 'goals', icon: '🎯', label: 'เป้าหมาย & โภชนาการ', keywords: 'น้ำหนัก แคลอรี โปรตีน คาร์บ ไขมัน น้ำดื่ม ใยอาหาร ขาดดุล เป้าหมาย bmr tdee ส่วนสูง อายุ' },
    { id: 'ai', icon: '🧠', label: 'AI โค้ช & อาหารส่วนตัว', keywords: 'ai โมเดล gemini บุคลิก วาฮิด ฮาลาล อาหาร แพ้ ชอบ คำสั่ง โรคประจำตัว ข้อจำกัด' },
    { id: 'calls', icon: '📞', label: 'โทรเตือน & กฎเงื่อนไข', keywords: 'โทร แจ้งเตือน telegram push quiet เงียบ ขับรถ driving กฎ trigger นอน เช้า อาหาร ก้าว เวท น้ำ ดึก สรุป' },
    { id: 'sleep', icon: '🌙', label: 'การนอน & คะแนน', keywords: 'นอน circadian readiness น้ำหนัก คะแนน เข้านอน ดึก ชั่วโมง เป้านอน' },
    { id: 'fitness', icon: '🏋️', label: 'เวท ก้าวเดิน & ถือศีลอด', keywords: 'เวท ออกกำลังกาย phase พัก ก้าวเดิน ถือศีลอด if ละศีลอด iftar แจ้งเตือนมือถือ อ่านออกเสียง' },
    { id: 'habits', icon: '✅', label: 'พันธสัญญานิสัย', keywords: 'นิสัย habit สตรีค แต้ม เพิ่ม แก้ไข ลบ กู้คืน' },
    { id: 'experience', icon: '🎨', label: 'แอนิเมชัน เสียง & โปรไฟล์', keywords: 'แอนิเมชัน motion เสียง หายใจ sos 4-7-8 box แท็บ รีเฟรช โปรไฟล์ ชื่อ วันเกิด กรุ๊ปเลือด ฉุกเฉิน มือถือ คอมพิวเตอร์ อุปกรณ์ โหมด แสดงผล อัตโนมัติ' },
    { id: 'backup', icon: '💾', label: 'สำรอง นำเข้า & รีเซ็ต', keywords: 'สำรอง export import json รีเซ็ต ค่าเริ่มต้น คืนค่า' },
  ];

  const TRIGGER_SPECS = [
    { key: 'bedtimeGuard', icon: '🌙', name: 'เตือนเข้านอน (แก้พฤติกรรมนอนดึก)', desc: 'เตือนให้วางมือถือและเข้านอนเพื่อคุมฮอร์โมนหิว Ghrelin', param: 'time', paramLabel: 'เวลา', extraBool: { key: 'allowQuiet', label: 'ทะลุช่วงงดรบกวน' } },
    { key: 'morningAccountability', icon: '☀️', name: 'เช็กอินตอนเช้า', desc: 'เตือนเมื่อยังไม่ชั่ง S400 หรือเมื่อคืนหลับสั้นกว่าเกณฑ์', param: 'time', paramLabel: 'เวลา', extraNum: { key: 'shortSleepMin', label: 'ถือว่านอนน้อย (< นาที)', min: 180, max: 480, step: 15 } },
    { key: 'mealLogRescue', icon: '📸', name: 'กู้บันทึกมื้ออาหาร', desc: 'เตือนเมื่อถึงเวลาบ่ายแล้วยังไม่มีบันทึกมื้ออาหาร (ข้ามวันถือศีลอด)', param: 'time', paramLabel: 'เวลา' },
    { key: 'stepRescue', icon: '🚶', name: 'กู้ก้าวเดินตอนเย็น', desc: 'เตือนออกไปเดินเมื่อก้าวเดินยังต่ำกว่าเกณฑ์ที่ตั้งไว้', param: 'time', paramLabel: 'เวลา', extraNum: { key: 'minStepPct', label: 'เตือนเมื่อเดินต่ำกว่า (%)', min: 15, max: 95, step: 5 } },
    { key: 'workoutCall', icon: '🏋️', name: 'ชวนเล่นเวทตามนัด', desc: 'เตือนหลังเลยเวลานัดวันเล่นเวทแล้วยังไม่ได้บันทึกเวท', param: 'offsetMin', paramLabel: 'เลยนัด (นาที)', min: 5, max: 180, step: 5 },
    { key: 'lateNightEatGuard', icon: '🚫', name: 'เตือนกินมื้อดึกทันที', desc: 'แจ้งเตือนทันทีเมื่อบันทึกอาหารหลังเวลาปิดครัว', param: 'afterHm', paramLabel: 'หลังเวลา' },
    { key: 'calorieOverrun', icon: '⚠️', name: 'เตือนแคลอรีเกินเป้า', desc: 'แจ้งเตือนทันทีเมื่อแคลอรีรวมแตะสัดส่วนที่กำหนด', param: 'thresholdPct', paramLabel: 'เกณฑ์ (%)', min: 90, max: 160, step: 1 },
    { key: 'hydrationWatch', icon: '💧', name: 'เตือนดื่มน้ำตามรอบเวลา', desc: 'ตรวจระดับน้ำดื่มตามช่วงเวลาที่กำหนด (เพิ่ม/ลบเวลาได้)', isTimes: true },
    { key: 'nightlyDigest', icon: '📊', name: 'สรุปคะแนนสุขภาพรายวัน', desc: 'ส่งรายงาน Metabolic Readiness + แคลอรี + การนอนประจำวัน', param: 'time', paramLabel: 'เวลา' },
  ];

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('th-TH', { maximumFractionDigits: d, minimumFractionDigits: 0 }));
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function host() {
    return window.WahidBioOS || null;
  }
  function toast(msg, ms = 3200) {
    const h = host();
    if (h && typeof h.toast === 'function') return h.toast(msg, ms);
    if (window.LabUX && typeof window.LabUX.toast === 'function') return window.LabUX.toast(msg, { duration: ms });
    console.log('[SettingsStudio]', msg);
  }
  async function api(url, opts = {}) {
    const h = host();
    if (h && typeof h.api === 'function') return h.api(url, opts);
    const res = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
    });
    const j = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!res.ok || j.ok === false) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }

  // ── Studio State ──────────────────────────────────────────────────────────
  let BUNDLE = null; // Last saved server state
  let DRAFT = null;  // Live editable draft { profile, weightSettings, coachSettings }
  let activeSection = 'goals';
  let searchQuery = '';
  let editingHabitId = null;
  let saving = false;
  let mounted = false;

  function rootEl() {
    return document.getElementById('settings-studio-root');
  }

  function buildDraftFromBundle(b) {
    return {
      profile: clone(b.profile || {}),
      weightSettings: clone(b.weightSettings || {}),
      coachSettings: clone(b.coachSettings || {}),
    };
  }

  function countDirtyFields() {
    if (!BUNDLE || !DRAFT) return 0;
    let count = 0;
    const diffObj = (a, b) => {
      if (a === b) return;
      if (a == null && b == null) return;
      if (Array.isArray(a) || Array.isArray(b)) {
        if (JSON.stringify(a || []) !== JSON.stringify(b || [])) count += 1;
        return;
      }
      if (typeof a === 'object' && typeof b === 'object' && a && b) {
        const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
        for (const k of keys) diffObj(a[k], b[k]);
        return;
      }
      if (String(a ?? '') !== String(b ?? '')) count += 1;
    };
    diffObj(BUNDLE.weightSettings, DRAFT.weightSettings);
    diffObj(BUNDLE.coachSettings, DRAFT.coachSettings);
    const profKeys = ['display_name', 'birth_date', 'blood_type', 'sleep_goal_min', 'emergency_contact', 'health_notes'];
    for (const k of profKeys) {
      if (String((BUNDLE.profile || {})[k] ?? '') !== String((DRAFT.profile || {})[k] ?? '')) count += 1;
    }
    return count;
  }

  // ── Real-time Client-Side Target Simulation (0ms Live Preview) ────────────
  function computeLiveTargets(ws) {
    const curWeight = Number((BUNDLE && BUNDLE.targets && BUNDLE.targets.weightUsed) || ws.startWeightKg || 100);
    const height = Number(ws.heightCm) || 172;
    const age = Number(ws.age) || 35;
    const sex = ws.sex === 'female' ? 'female' : 'male';
    const bmr = 10 * curWeight + 6.25 * height - 5 * age + (sex === 'female' ? -161 : 5);
    const act = ACTIVITY_FACTORS[ws.activity] || 1.375;
    const tdee = bmr * act;
    const rawDeficit = ws.pace === 'custom' ? (Number(ws.customDeficitKcal) || 650) : (PACE_DEFICITS[ws.pace] || 750);
    const deficit = Math.min(rawDeficit, tdee * 0.35);
    const minKcal = Number(ws.minKcal) || 1500;
    let kcal = ws.manualKcalTarget ? Number(ws.manualKcalTarget) : Math.max(minKcal, tdee - deficit);
    kcal = Math.round(kcal / 10) * 10;
    const goalKg = Number(ws.goalWeightKg) || 80;
    const protein = Math.round(Math.min(goalKg, curWeight) * (Number(ws.proteinPerKgGoal) || 1.6));
    const fatPct = Math.min(45, Math.max(15, Number(ws.fatPct) || 28));
    const fat = Math.round((kcal * (fatPct / 100)) / 9);
    const carb = Math.max(60, Math.round((kcal - protein * 4 - fat * 9) / 4));
    const mlPerKg = Math.min(45, Math.max(25, Number(ws.waterMlPerKg) || 33));
    const waterMl = ws.waterGoalMode === 'fixed' && ws.waterGoalMl
      ? Math.round(Number(ws.waterGoalMl) / 50) * 50
      : Math.min(4000, Math.max(1800, Math.round((curWeight * mlPerKg) / 250) * 250));
    const weeklyKg = Math.round((((tdee - kcal) * 7) / 7700) * 100) / 100;
    const toGo = Math.max(0, curWeight - goalKg);
    let etaLabel = 'ถึงเป้าแล้ว';
    if (toGo > 0 && weeklyKg > 0.05) {
      const days = Math.ceil((toGo / weeklyKg) * 7);
      const dt = new Date(Date.now() + days * 86400000);
      etaLabel = `${dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })} (~${Math.round(days / 30 * 10) / 10} ด.)`;
    } else if (toGo > 0) {
      etaLabel = 'คงน้ำหนัก';
    }
    return {
      bmr: Math.round(bmr),
      tdee: Math.round(tdee),
      kcal,
      deficit: Math.round(tdee - kcal),
      protein,
      carb,
      fat,
      fiber: Number(ws.fiberGoalG) || 30,
      waterMl,
      weeklyKg,
      etaLabel,
      curWeight,
      goalKg,
    };
  }

  // ── Helper Builders for Clean Controls ────────────────────────────────────
  function swHtml(attr, checked, label, sub = '') {
    return `<label class="st-switch-row">
      <div class="st-switch-text">
        <b>${esc(label)}</b>
        ${sub ? `<small>${esc(sub)}</small>` : ''}
      </div>
      <span class="st-switch">
        <input type="checkbox" ${attr} ${checked ? 'checked' : ''}>
        <span class="st-switch-track"></span>
      </span>
    </label>`;
  }

  function sliderHtml({ bind, label, val, min, max, step = 1, unit = '', hint = '' }) {
    return `<div class="st-slider-field">
      <div class="st-slider-head">
        <label>${esc(label)}</label>
        <div class="st-stepper">
          <button type="button" class="st-step-btn" data-step-dir="-1" data-step-bind="${esc(bind)}" data-step-val="${step}" data-min="${min}" data-max="${max}" aria-label="ลด">−</button>
          <strong data-val-display="${esc(bind)}">${esc(val)}${unit ? ' ' + esc(unit) : ''}</strong>
          <button type="button" class="st-step-btn" data-step-dir="1" data-step-bind="${esc(bind)}" data-step-val="${step}" data-min="${min}" data-max="${max}" aria-label="เพิ่ม">+</button>
        </div>
      </div>
      <input type="range" class="st-range" data-bind="${esc(bind)}" min="${min}" max="${max}" step="${step}" value="${esc(val)}" data-unit="${esc(unit)}">
      ${hint ? `<div class="st-hint">${esc(hint)}</div>` : ''}
    </div>`;
  }

  function dayPillsHtml(bind, selectedDays = []) {
    const set = new Set((selectedDays || []).map(Number));
    return `<div class="st-day-pills" data-days-bind="${esc(bind)}">
      ${DOW_TH.map((lbl, idx) => `<button type="button" class="st-day-pill ${set.has(idx) ? 'on' : ''}" data-dow="${idx}">${lbl}</button>`).join('')}
    </div>`;
  }

  function formatPauseRemaining(untilTs) {
    if (!untilTs || untilTs <= Date.now()) return '';
    const diffMin = Math.max(1, Math.round((untilTs - Date.now()) / 60000));
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    const dtStr = new Date(untilTs).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `อีก ${h > 0 ? `${h} ชม. ` : ''}${m} นาที (ถึง ${dtStr})`;
  }

  // ── Deep Path Getter/Setter on DRAFT ──────────────────────────────────────
  function getByPath(obj, pathStr) {
    return pathStr.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
  }
  function setByPath(obj, pathStr, val) {
    const parts = pathStr.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  }

  // ── Render Live Preview Ribbon + Sticky Save Bar Only (Fast, No Refocus Loss) ──
  function refreshLiveHud() {
    if (!DRAFT) return;
    const lt = computeLiveTargets(DRAFT.weightSettings);
    const rib = document.getElementById('st-live-ribbon');
    if (rib) {
      const pctP = Math.round((lt.protein * 4 / Math.max(1, lt.kcal)) * 100);
      const pctC = Math.round((lt.carb * 4 / Math.max(1, lt.kcal)) * 100);
      const pctF = Math.max(0, 100 - pctP - pctC);
      rib.innerHTML = `
        <div class="st-ribbon-item"><span>เป้าพลังงาน/วัน</span><b style="color:var(--jade);">${fmt(lt.kcal)} kcal</b><small>TDEE ≈ ${fmt(lt.tdee)} · ขาดดุล ${fmt(lt.deficit)}</small></div>
        <div class="st-ribbon-item"><span>มาโคร (P / C / F)</span><b>${lt.protein} / ${lt.carb} / ${lt.fat} ก.</b><small>${pctP}% / ${pctC}% / ${pctF}% · ใยอาหาร ${lt.fiber} ก.</small></div>
        <div class="st-ribbon-item"><span>เป้าน้ำดื่ม</span><b style="color:var(--cyan);">${fmt(lt.waterMl)} มล.</b><small>${DRAFT.weightSettings.waterGoalMode === 'fixed' ? 'กำหนดเอง' : `${DRAFT.weightSettings.waterMlPerKg || 33} มล./กก.`}</small></div>
        <div class="st-ribbon-item"><span>อัตราลดคาดการณ์</span><b style="color:var(--amber);">${lt.weeklyKg > 0 ? '−' + lt.weeklyKg : lt.weeklyKg} กก./สัปดาห์</b><small>ถึง ${lt.goalKg} กก.: ${esc(lt.etaLabel)}</small></div>
      `;
    }

    // Update Readiness weights bar if visible
    const wBar = document.getElementById('st-weights-bar');
    if (wBar && DRAFT.coachSettings && DRAFT.coachSettings.readinessWeights) {
      const rw = DRAFT.coachSettings.readinessWeights;
      const tot = Math.max(1, Object.values(rw).reduce((a, b) => a + Number(b || 0), 0));
      const parts = [
        ['sleep', '#7C83FD', 'นอน'],
        ['circadian', '#22D3EE', 'เวลานอน'],
        ['nutrition', '#14D498', 'อาหาร'],
        ['movement', '#F5A623', 'ขยับตัว'],
        ['hydration', '#38BDF8', 'น้ำ/นิสัย'],
      ];
      wBar.innerHTML = `<div class="st-weight-stack">${parts.map(([k, col, lbl]) => {
        const pct = Math.round(((Number(rw[k]) || 0) / tot) * 100);
        return pct > 0 ? `<div style="width:${pct}%;background:${col};" title="${lbl}: ${pct}%"></div>` : '';
      }).join('')}</div>
      <div class="st-weight-legend">${parts.map(([k, col, lbl]) => {
        const pct = Math.round(((Number(rw[k]) || 0) / tot) * 100);
        return `<span><i style="background:${col};"></i>${lbl} <b>${pct}%</b></span>`;
      }).join('')}</div>`;
    }

    // Update Sticky Unsaved Bar
    const dirty = countDirtyFields();
    const bar = document.getElementById('st-sticky-save');
    if (bar) {
      bar.classList.toggle('show', dirty > 0);
      const cntEl = document.getElementById('st-dirty-count');
      if (cntEl) cntEl.textContent = `มีการปรับแต่ง ${dirty} รายการที่ยังไม่บันทึก`;
    }
  }

  // ── Section Renderers ─────────────────────────────────────────────────────
  function renderSectionGoals() {
    const ws = DRAFT.weightSettings;
    const isCustomPace = ws.pace === 'custom';
    const isFixedWater = ws.waterGoalMode === 'fixed';
    return `
      <div class="st-card" data-search="น้ำหนัก เป้าหมาย ส่วนสูง อายุ เพศ วันเริ่ม ขาดดุล กิจกรรม">
        <div class="st-card-head">
          <div>
            <h3>🎯 ข้อมูลร่างกาย &amp; เป้าหมายลดน้ำหนัก</h3>
            <p>ปรับน้ำหนักเป้าหมาย ความเร็วในการลด และระดับกิจกรรม — แถบด้านบนจะคำนวณแคลอรีให้สดๆ ทันที</p>
          </div>
          <button type="button" class="btn btn--sm" data-reset-scope="weight">↺ คืนค่าหมวดนี้</button>
        </div>

        <div class="form-grid" style="margin-bottom:14px;">
          <div class="field"><label>อายุ (ปี)</label><input type="number" min="15" max="95" data-bind="weightSettings.age" value="${esc(ws.age ?? '')}" placeholder="เช่น 34"></div>
          <div class="field"><label>เพศ</label><select data-bind="weightSettings.sex">
            <option value="male" ${ws.sex !== 'female' ? 'selected' : ''}>ชาย</option>
            <option value="female" ${ws.sex === 'female' ? 'selected' : ''}>หญิง</option>
          </select></div>
          <div class="field"><label>ส่วนสูง (ซม.)</label><input type="number" min="120" max="230" step="0.5" data-bind="weightSettings.heightCm" value="${esc(ws.heightCm ?? 172)}"></div>
          <div class="field"><label>น้ำหนักเริ่มต้น (กก.)</label><input type="number" min="30" max="300" step="0.1" data-bind="weightSettings.startWeightKg" value="${esc(ws.startWeightKg ?? 104)}"></div>
          <div class="field"><label>วันเริ่มโปรแกรม</label><input type="date" data-bind="weightSettings.startDate" value="${esc(ws.startDate || '')}"></div>
          <div class="field"><label>ระดับกิจกรรมประจำวัน</label><select data-bind="weightSettings.activity">
            ${Object.entries(BUNDLE.activityLevels || {}).map(([k, v]) => `<option value="${k}" ${ws.activity === k ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}
          </select></div>
        </div>

        ${sliderHtml({ bind: 'weightSettings.goalWeightKg', label: 'น้ำหนักเป้าหมาย (กก.)', val: ws.goalWeightKg ?? 80, min: 45, max: 140, step: 0.5, unit: 'กก.', hint: 'ระบบจะใช้ค่านี้คำนวณโปรตีนเป้าหมายและเส้นทางลดน้ำหนักบน Bio-Twin' })}

        <div class="form-grid" style="margin-top:12px;">
          <div class="field"><label>ความเร็วในการลดน้ำหนัก</label><select data-bind="weightSettings.pace" data-rerender="1">
            ${Object.entries(BUNDLE.paces || {}).map(([k, v]) => `<option value="${k}" ${ws.pace === k ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}
          </select></div>
          <div class="field"><label>แคลอรีต่ำสุดที่อนุญาต (kcal/วัน)</label><input type="number" min="1200" max="2500" step="50" data-bind="weightSettings.minKcal" value="${esc(ws.minKcal ?? 1500)}"></div>
          <div class="field"><label>กำหนดเป้าแคลอรีเอง (เว้นว่าง = คำนวณอัตโนมัติ)</label><input type="number" min="1200" max="4000" step="50" data-bind="weightSettings.manualKcalTarget" value="${esc(ws.manualKcalTarget ?? '')}" placeholder="อัตโนมัติจาก TDEE"></div>
        </div>

        ${isCustomPace ? `<div style="margin-top:12px;">${sliderHtml({ bind: 'weightSettings.customDeficitKcal', label: 'กำหนดพลังงานขาดดุลเอง (Deficit)', val: ws.customDeficitKcal ?? 650, min: 200, max: 1200, step: 25, unit: 'kcal/วัน', hint: 'ลด 500 kcal/วัน ≈ 0.45 กก./สัปดาห์ · ลด 750 kcal/วัน ≈ 0.68 กก./สัปดาห์' })}</div>` : ''}
      </div>

      <div class="st-card" data-search="โปรตีน คาร์บ ไขมัน มาโคร ใยอาหาร น้ำดื่ม">
        <div class="st-card-head">
          <div>
            <h3>🥩 สัดส่วนมาโคร &amp; เป้าน้ำดื่มประจำวัน</h3>
            <p>เลือกสูตรมาโครด่วนหรือเลื่อนปรับโปรตีน ไขมัน ใยอาหาร และเป้าน้ำดื่มได้อิสระ</p>
          </div>
          <div class="st-chip-group">
            <button type="button" class="chip-btn" data-macro-preset="balanced">⚖️ สมดุล</button>
            <button type="button" class="chip-btn" data-macro-preset="high_protein">💪 โปรตีนสูง</button>
            <button type="button" class="chip-btn" data-macro-preset="low_carb">🥑 คาร์บต่ำ</button>
          </div>
        </div>

        <div class="st-grid-2">
          ${sliderHtml({ bind: 'weightSettings.proteinPerKgGoal', label: 'โปรตีน (กรัม ต่อ นน.เป้าหมาย 1 กก.)', val: ws.proteinPerKgGoal ?? 1.6, min: 1.0, max: 2.4, step: 0.1, unit: 'ก./กก.', hint: 'แนะนำ 1.5–1.8 ก./กก. เพื่ออิ่มนานและรักษามวลกล้ามเนื้อ' })}
          ${sliderHtml({ bind: 'weightSettings.fatPct', label: 'สัดส่วนไขมันดี (% ของพลังงาน)', val: ws.fatPct ?? 28, min: 15, max: 45, step: 1, unit: '%', hint: 'พลังงานที่เหลือจากโปรตีนและไขมันจะจัดเป็นคาร์โบไฮเดรตอัตโนมัติ' })}
        </div>

        <div class="st-grid-2" style="margin-top:10px;">
          ${sliderHtml({ bind: 'weightSettings.fiberGoalG', label: 'เป้าใยอาหาร (Fiber)', val: ws.fiberGoalG ?? 30, min: 15, max: 60, step: 1, unit: 'ก./วัน' })}
          <div class="field">
            <label>วิธีคำนวณเป้าน้ำดื่มต่อวัน</label>
            <select data-bind="weightSettings.waterGoalMode" data-rerender="1">
              <option value="auto" ${!isFixedWater ? 'selected' : ''}>อัตโนมัติตามน้ำหนักตัว (มล./กก.)</option>
              <option value="fixed" ${isFixedWater ? 'selected' : ''}>กำหนดเป้าน้ำดื่มเอง (มล./วัน)</option>
            </select>
            <div style="margin-top:10px;">
              ${isFixedWater
                ? sliderHtml({ bind: 'weightSettings.waterGoalMl', label: 'เป้าน้ำดื่มต่อวัน', val: ws.waterGoalMl ?? 3000, min: 1500, max: 5000, step: 100, unit: 'มล.' })
                : sliderHtml({ bind: 'weightSettings.waterMlPerKg', label: 'สูตรน้ำดื่มตามน้ำหนักตัว', val: ws.waterMlPerKg ?? 33, min: 25, max: 45, step: 1, unit: 'มล./กก.' })}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderSectionAi() {
    const cs = DRAFT.coachSettings;
    const ap = cs.aiPreferences || {};
    const tones = [
      { id: 'firm_butler', icon: '🎩', name: 'พ่อบ้านเข้มงวดห่วงใย (แนะนำ)', sample: '“ขออนุญาตเรียนเตือนตรงๆ ครับนายท่าน คืนนี้นอนก่อน 23:30 น. เพื่อคุมฮอร์โมนหิวนะครับ”' },
      { id: 'strict_coach', icon: '🔥', name: 'โค้ชสายตรงไปตรงมา เข้มวินัย', sample: '“ตอนนี้ขาดอีก 3,200 ก้าวครับนายท่าน ลุกไปเดินเร็ว 20 นาทีเดี๋ยวนี้เลยครับ!”' },
      { id: 'gentle', icon: '🌱', name: 'อบอุ่นให้กำลังใจ ค่อยเป็นค่อยไป', sample: '“วันนี้ทำได้ดีมากแล้วครับนายท่าน เหลือแค่ดื่มน้ำเพิ่มอีก 1 แก้วก่อนมื้อเย็นครับ”' },
    ];
    return `
      <div class="st-card" data-search="บุคลิก วาฮิด โมเดล gemini ai โค้ช">
        <div class="st-card-head">
          <div>
            <h3>🎩 บุคลิกและโมเดล AI ของพ่อบ้านวาฮิด</h3>
            <p>กำหนดน้ำเสียงในการตักเตือนและโมเดล Gemini ที่ใช้ประมวลผลแผนลดน้ำหนัก</p>
          </div>
        </div>

        <div class="st-tone-grid">
          ${tones.map((t) => `<button type="button" class="st-tone-card ${cs.tone === t.id ? 'active' : ''}" data-pick-tone="${t.id}">
            <div class="st-tone-title">${t.icon} ${esc(t.name)}</div>
            <div class="st-tone-sample">${esc(t.sample)}</div>
          </button>`).join('')}
        </div>

        <div class="form-grid" style="margin-top:12px;">
          <div class="field">
            <label>โมเดล AI ประมวลผลสุขภาพ</label>
            <select data-bind="coachSettings.aiPreferences.model">
              <option value="auto" ${ap.model === 'auto' ? 'selected' : ''}>⚡ อัตโนมัติ (แนะนำ: Gemini 2.5 Flash พร้อม Fallback)</option>
              <option value="gemini-2.5-flash" ${ap.model === 'gemini-2.5-flash' ? 'selected' : ''}>🧠 Gemini 2.5 Flash (วิเคราะห์ละเอียดสูงสุด)</option>
              <option value="gemini-2.5-flash-lite" ${ap.model === 'gemini-2.5-flash-lite' ? 'selected' : ''}>🚀 Gemini 2.5 Flash-Lite (เร็วมาก ประหยัดโควต้า)</option>
              <option value="gemini-3.1-flash-lite" ${ap.model === 'gemini-3.1-flash-lite' ? 'selected' : ''}>✨ Gemini 3.1 Flash-Lite</option>
            </select>
          </div>
          <div class="field">
            <label>สไตล์อาหารสำหรับแผนเมนู &amp; โหมด SOS</label>
            <select data-bind="coachSettings.aiPreferences.dietaryStyle">
              ${Object.entries(BUNDLE.dietaryStyles || {}).map(([k, v]) => `<option value="${k}" ${ap.dietaryStyle === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="st-card" data-search="อาหาร ฮาลาล แพ้ ห้าม ชอบ ข้อจำกัด คำสั่งพิเศษ">
        <div class="st-card-head">
          <div>
            <h3>🍛 กฎอาหารส่วนตัว ข้อจำกัดร่างกาย &amp; คำสั่งพิเศษถึงวาฮิด</h3>
            <p>วาฮิดจะนำข้อมูลเหล่านี้ไปใช้วิเคราะห์ แชท และจัดเมนูทดแทนทุกครั้งโดยอัตโนมัติ</p>
          </div>
        </div>

        <div class="form-grid">
          <div class="field">
            <label>อาหารที่ห้าม / แพ้ / ไม่ชอบกิน</label>
            <input type="text" data-bind="coachSettings.aiPreferences.avoidFoods" value="${esc(ap.avoidFoods || '')}" placeholder="เช่น หมู, แอลกอฮอล์, ของทอด, กะทิ, กุ้ง">
          </div>
          <div class="field">
            <label>เมนูสุขภาพที่ชอบ (ให้วาฮิดแนะนำบ่อยๆ)</label>
            <input type="text" data-bind="coachSettings.aiPreferences.favoriteFoods" value="${esc(ap.favoriteFoods || '')}" placeholder="เช่น อกไก่ย่างขมิ้น, ปลานึ่งมะนาว, ไข่ต้ม">
          </div>
        </div>

        <div class="field" style="margin-top:10px;">
          <label>ข้อจำกัดร่างกาย / โรคประจำตัว (เพื่อความปลอดภัยในการแนะนำ)</label>
          <input type="text" data-bind="coachSettings.aiPreferences.healthConditions" value="${esc(ap.healthConditions || '')}" placeholder="เช่น ถนอมข้อเข่า, เลี่ยงท่ากระโดด, กรดไหลย้อน">
        </div>

        <div class="field" style="margin-top:10px;">
          <label>คำสั่งพิเศษถึงพ่อบ้านวาฮิด (Prompt เสริมส่วนตัว)</label>
          <textarea rows="3" data-bind="coachSettings.aiPreferences.customInstruction" placeholder="เช่น เวลาเตือนตอนเย็นให้ช่วยคิดเมนูร้านอาหารตามสั่งใกล้บ้านที่แคลต่ำ และเตือนให้ดื่มน้ำก่อนนอนไม่ดึกเกินไป">${esc(ap.customInstruction || '')}</textarea>
        </div>
      </div>
    `;
  }

  function renderSectionCalls() {
    const cs = DRAFT.coachSettings;
    const tr = cs.triggers || {};
    return `
      <div class="st-card" data-search="โทร แจ้งเตือน telegram driving ขับรถ เงียบ quiet วัน ห่างสาย">
        <div class="st-card-head">
          <div>
            <h3>📞 สวิตช์ควบคุมช่องทาง &amp; ความปลอดภัยการโทร</h3>
            <p>ควบคุมช่องทางการแจ้งเตือน ช่วงเวลางดรบกวน วันที่เปิดใช้งาน และการป้องกันโทรขณะขับรถ</p>
          </div>
          <button type="button" class="btn btn--sm" data-reset-scope="coach">↺ คืนค่าหมวดนี้</button>
        </div>

        <div class="st-grid-2">
          ${swHtml('data-bind="coachSettings.enabled"', cs.enabled, 'เปิดระบบ AI เฝ้าระวังและเตือนอัตโนมัติ', 'สวิตช์หลักของระบบตักเตือนทุกข้อ')}
          ${swHtml('data-bind="coachSettings.callsEnabled"', cs.callsEnabled, 'อนุญาตให้วาฮิดโทรเข้ามือถือนายท่าน', 'โทรแบบโหมด Lite ฟรี ฿0/สาย')}
          ${swHtml('data-bind="coachSettings.telegramEnabled"', cs.telegramEnabled, 'ส่งคำเตือนและสรุปเข้า Telegram', 'รับข้อความแจ้งเตือนพร้อมลิงก์เปิดเร็ว')}
          ${swHtml('data-bind="coachSettings.mirrorCallToTelegram"', cs.mirrorCallToTelegram !== false, 'ส่งสรุป Telegram คู่กับทุกสายโทร', 'เผื่อไม่ได้รับสาย จะยังเห็นข้อความเตือน')}
          ${swHtml('data-bind="coachSettings.drivingGuard"', cs.drivingGuard, 'งดโทรกวนอัตโนมัติขณะขับรถ', 'ตรวจจากความเร็ว GPS แบบเรียลไทม์')}
        </div>

        <div class="st-grid-2" style="margin-top:14px;">
          ${sliderHtml({ bind: 'coachSettings.minCallCooldownMin', label: 'เว้นระยะห่างระหว่างสายอัตโนมัติ', val: cs.minCallCooldownMin ?? 90, min: 15, max: 480, step: 15, unit: 'นาที', hint: 'ป้องกันการโทรติดๆ กันเกินไป (สายที่กดโทรเองไม่ติดระยะห่างนี้)' })}
          ${sliderHtml({ bind: 'coachSettings.drivingSpeedKmh', label: 'ความเร็วที่ถือว่ากำลังขับรถ', val: cs.drivingSpeedKmh ?? 20, min: 10, max: 80, step: 5, unit: 'กม./ชม.', hint: 'ถ้าความเร็ว GPS สูงกว่านี้จะเลื่อนสายโทรอัตโนมัติทันที' })}
        </div>

        <div class="form-grid" style="margin-top:12px;">
          <div class="field"><label>เริ่มช่วงงดรบกวน (Quiet Hours)</label><input type="time" data-bind="coachSettings.quietStart" value="${esc(cs.quietStart || '23:30')}"></div>
          <div class="field"><label>สิ้นสุดช่วงงดรบกวน</label><input type="time" data-bind="coachSettings.quietEnd" value="${esc(cs.quietEnd || '06:30')}"></div>
        </div>

        <div style="margin-top:12px;">
          <label style="display:block;font-size:11.5px;color:var(--muted);margin-bottom:6px;">วันที่อนุญาตให้ระบบโทรและเตือนอัตโนมัติ (แตะเพื่อเปิด/ปิดรายวัน)</label>
          ${dayPillsHtml('coachSettings.activeDays', cs.activeDays || [0, 1, 2, 3, 4, 5, 6])}
        </div>
      </div>

      <div class="st-card" data-search="กฎ เงื่อนไข trigger เข้านอน เช้า อาหาร ก้าว เวท ดึก แคลอรี น้ำ สรุป ทดสอบ">
        <div class="st-card-head">
          <div>
            <h3>⚙️ ปรับแต่งกฎการตักเตือนครบทั้ง 9 ข้อ</h3>
            <p>เลือกเปิด/ปิด ตั้งเวลา เกณฑ์เงื่อนไข ช่องทางยกระดับ และกดทดสอบแต่ละกฎได้ทันที</p>
          </div>
        </div>

        <div class="st-triggers-list">
          ${TRIGGER_SPECS.map((sp) => {
            const cfg = tr[sp.key] || {};
            let paramControl = '';
            if (sp.isTimes) {
              const times = Array.isArray(cfg.times) ? cfg.times : ['10:30', '14:00', '16:30'];
              paramControl = `<div class="st-time-chips-wrap">
                <div class="st-time-chips">
                  ${times.map((t) => `<span class="st-time-chip">${esc(t)} <button type="button" data-rm-time="coachSettings.triggers.${sp.key}.times" data-time-val="${esc(t)}" aria-label="ลบเวลา">×</button></span>`).join('')}
                </div>
                <div class="st-add-time-row">
                  <input type="time" class="st-mini-input" data-new-time-input="${sp.key}" value="18:00">
                  <button type="button" class="btn btn--sm" data-add-time="coachSettings.triggers.${sp.key}.times" data-src-input="${sp.key}">+ เพิ่มเวลา</button>
                </div>
              </div>`;
            } else if (sp.param === 'time' || sp.param === 'afterHm') {
              paramControl = `<div class="st-inline-field"><small>${esc(sp.paramLabel)}</small><input type="time" class="st-mini-input" data-bind="coachSettings.triggers.${sp.key}.${sp.param}" value="${esc(cfg[sp.param] || '')}"></div>`;
            } else if (sp.param) {
              paramControl = `<div class="st-inline-field"><small>${esc(sp.paramLabel)}</small><input type="number" class="st-mini-input" min="${sp.min || 0}" max="${sp.max || 999}" step="${sp.step || 1}" data-bind="coachSettings.triggers.${sp.key}.${sp.param}" value="${esc(cfg[sp.param] ?? '')}"></div>`;
            }

            let extraControl = '';
            if (sp.extraBool) {
              extraControl = `<label class="st-mini-check"><input type="checkbox" data-bind="coachSettings.triggers.${sp.key}.${sp.extraBool.key}" ${cfg[sp.extraBool.key] ? 'checked' : ''}> ${esc(sp.extraBool.label)}</label>`;
            }
            if (sp.extraNum) {
              extraControl = `<div class="st-inline-field"><small>${esc(sp.extraNum.label)}</small><input type="number" class="st-mini-input" min="${sp.extraNum.min}" max="${sp.extraNum.max}" step="${sp.extraNum.step}" data-bind="coachSettings.triggers.${sp.key}.${sp.extraNum.key}" value="${esc(cfg[sp.extraNum.key] ?? '')}"></div>`;
            }

            return `<div class="st-trigger-card ${cfg.enabled ? '' : 'is-off'}">
              <div class="st-trigger-top">
                <label class="st-trigger-title">
                  <span class="st-switch st-switch--sm">
                    <input type="checkbox" data-bind="coachSettings.triggers.${sp.key}.enabled" data-rerender="1" ${cfg.enabled ? 'checked' : ''}>
                    <span class="st-switch-track"></span>
                  </span>
                  <span><b>${sp.icon} ${esc(sp.name)}</b><small>${esc(sp.desc)}</small></span>
                </label>
                <div class="st-trigger-actions">
                  <select class="st-chan-select" data-bind="coachSettings.triggers.${sp.key}.channel">
                    <option value="call" ${cfg.channel === 'call' ? 'selected' : ''}>📞 โทรหาเลย</option>
                    <option value="telegram" ${cfg.channel === 'telegram' ? 'selected' : ''}>✈️ Telegram + Push</option>
                    <option value="push" ${cfg.channel === 'push' ? 'selected' : ''}>🔔 แจ้งเตือนแอป</option>
                    <option value="off" ${cfg.channel === 'off' ? 'selected' : ''}>ปิด</option>
                  </select>
                  <button type="button" class="btn btn--sm" data-test-trigger="${sp.key}" title="ทดสอบส่งเตือนกฎนี้ทันที">🧪 ทดสอบ</button>
                </div>
              </div>
              <div class="st-trigger-params">
                ${paramControl}
                ${extraControl}
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderSectionSleep() {
    const cs = DRAFT.coachSettings;
    const prof = DRAFT.profile;
    const rw = cs.readinessWeights || { sleep: 25, circadian: 20, nutrition: 25, movement: 18, hydration: 12 };
    const sleepGoalMin = Number(prof.sleep_goal_min) || 450;
    const sleepGoalH = Math.round((sleepGoalMin / 60) * 10) / 10;
    return `
      <div class="st-card" data-search="การนอน เวลานอน ดึก เป้านอน circadian">
        <div class="st-card-head">
          <div>
            <h3>🌙 เกณฑ์การนอนและนาฬิกาชีวิต (Circadian)</h3>
            <p>ปรับเวลานอนเป้าหมายและเกณฑ์ตรวจจับการนอนดึกให้เข้ากับตารางชีวิตจริงของนายท่าน</p>
          </div>
        </div>

        <div class="st-grid-2">
          ${sliderHtml({ bind: 'profile.sleep_goal_min', label: `เป้านอนต่อคืน (${sleepGoalH} ชม.)`, val: sleepGoalMin, min: 300, max: 600, step: 15, unit: 'นาที', hint: 'แนะนำ 420–480 นาที (7–8 ชม.) เพื่อคุมฮอร์โมนหิวและฟื้นฟูกล้ามเนื้อ' })}
          ${sliderHtml({ bind: 'coachSettings.shortSleepMin', label: 'เกณฑ์ถือว่า "นอนสั้น"', val: cs.shortSleepMin ?? 360, min: 240, max: 540, step: 15, unit: 'นาที', hint: 'ถ้าหลับหลักน้อยกว่านี้ระบบจะติดธงเตือนความเสี่ยงหิวพุ่ง' })}
        </div>

        <div class="form-grid" style="margin-top:12px;">
          <div class="field">
            <label>เป้าหมายเวลาเข้านอน (Bedtime Target)</label>
            <input type="time" data-bind="coachSettings.bedtimeTarget" value="${esc(cs.bedtimeTarget || '23:30')}">
          </div>
          <div class="field">
            <label>เวลาที่เริ่มนับว่า "เข้านอนดึก"</label>
            <input type="time" data-bind="coachSettings.lateBedtimeHm" value="${esc(cs.lateBedtimeHm || '00:30')}">
          </div>
        </div>
      </div>

      <div class="st-card" data-search="คะแนน readiness น้ำหนัก สูตรคำนวณ">
        <div class="st-card-head">
          <div>
            <h3>🧬 น้ำหนักคะแนน Metabolic Readiness (ปรับได้เอง)</h3>
            <p>กำหนดว่าคะแนนความพร้อม 0–100 ของนายท่านจะให้ความสำคัญกับเรื่องใดมากที่สุด (ระบบปรับเป็น 100% ให้อัตโนมัติ)</p>
          </div>
          <div class="st-chip-group">
            <button type="button" class="chip-btn" data-rw-preset="balanced">⚖️ สมดุล</button>
            <button type="button" class="chip-btn" data-rw-preset="cut">🔥 เน้นคุมอาหาร</button>
            <button type="button" class="chip-btn" data-rw-preset="sleep">🌙 เน้นแก้นอนดึก</button>
          </div>
        </div>

        <div id="st-weights-bar" style="margin-bottom:14px;"></div>

        <div class="st-grid-2">
          ${sliderHtml({ bind: 'coachSettings.readinessWeights.sleep', label: '🌙 การนอนหลับ', val: rw.sleep ?? 25, min: 0, max: 60, step: 1, unit: 'ส่วน' })}
          ${sliderHtml({ bind: 'coachSettings.readinessWeights.circadian', label: '🕰️ เวลานอน (Circadian)', val: rw.circadian ?? 20, min: 0, max: 60, step: 1, unit: 'ส่วน' })}
          ${sliderHtml({ bind: 'coachSettings.readinessWeights.nutrition', label: '🍽️ โภชนาการ & โปรตีน', val: rw.nutrition ?? 25, min: 0, max: 60, step: 1, unit: 'ส่วน' })}
          ${sliderHtml({ bind: 'coachSettings.readinessWeights.movement', label: '🚶 ก้าวเดิน & เวท', val: rw.movement ?? 18, min: 0, max: 60, step: 1, unit: 'ส่วน' })}
          ${sliderHtml({ bind: 'coachSettings.readinessWeights.hydration', label: '💧 น้ำดื่ม & นิสัย', val: rw.hydration ?? 12, min: 0, max: 60, step: 1, unit: 'ส่วน' })}
        </div>
      </div>
    `;
  }

  function renderSectionFitness() {
    const ws = DRAFT.weightSettings;
    const rem = ws.reminders || {};
    const isFixedSteps = ws.stepGoalMode === 'fixed';
    const waterTimes = Array.isArray(rem.waterTimes) ? rem.waterTimes : ['11:00', '15:00'];
    return `
      <div class="st-card" data-search="เวท ออกกำลังกาย phase พัก ก้าวเดิน">
        <div class="st-card-head">
          <div>
            <h3>🏋️ โปรแกรมเวทถนอมข้อเข่า &amp; เป้าก้าวเดิน</h3>
            <p>เลือกวันเล่นเวท ปรับระดับความหนัก Phase เองได้ทันที และกำหนดสูตรเป้าก้าวเดิน</p>
          </div>
        </div>

        <div style="margin-bottom:12px;">
          <label style="display:block;font-size:11.5px;color:var(--muted);margin-bottom:6px;">วันเล่นเวทประจำสัปดาห์</label>
          ${dayPillsHtml('weightSettings.workoutDays', ws.workoutDays || [1, 3, 5])}
        </div>

        <div class="form-grid" style="margin-bottom:12px;">
          <div class="field"><label>เวลาเตือนเล่นเวท</label><input type="time" data-bind="weightSettings.workoutTime" value="${esc(ws.workoutTime || '18:00')}"></div>
          <div class="field">
            <label>ระดับโปรแกรมเวท (Phase)</label>
            <select data-bind="weightSettings.strengthPhaseOverride">
              <option value="auto" ${ws.strengthPhaseOverride === 'auto' ? 'selected' : ''}>⚡ อัตโนมัติตามสัปดาห์ (12 สัปดาห์)</option>
              <option value="1" ${String(ws.strengthPhaseOverride) === '1' ? 'selected' : ''}>🟢 ล็อก Phase 1 — วางฐาน (ถนอมเข่าสูงสุด)</option>
              <option value="2" ${String(ws.strengthPhaseOverride) === '2' ? 'selected' : ''}>🟡 ล็อก Phase 2 — เพิ่มปริมาณ (3 เซ็ต)</option>
              <option value="3" ${String(ws.strengthPhaseOverride) === '3' ? 'selected' : ''}>🔴 ล็อก Phase 3 — ความแข็งแรง (เป้ถ่วง)</option>
            </select>
          </div>
        </div>

        ${sliderHtml({ bind: 'weightSettings.workoutRestSec', label: 'เวลานับถอยหลังพักระหว่างเซ็ต (ในสตูดิโอแอนิเมชัน)', val: ws.workoutRestSec ?? 60, min: 20, max: 180, step: 5, unit: 'วินาที' })}

        <div class="st-divider"></div>

        <div class="form-grid" style="margin-bottom:10px;">
          <div class="field">
            <label>โหมดเป้าก้าวเดินรายวัน</label>
            <select data-bind="weightSettings.stepGoalMode" data-rerender="1">
              <option value="auto" ${!isFixedSteps ? 'selected' : ''}>📈 อัตโนมัติ (ค่อยๆ เพิ่มจากค่าเฉลี่ยจริง)</option>
              <option value="fixed" ${isFixedSteps ? 'selected' : ''}>🎯 กำหนดเป้าคงที่เอง</option>
            </select>
          </div>
        </div>

        ${isFixedSteps
          ? sliderHtml({ bind: 'weightSettings.stepGoal', label: 'เป้าก้าวเดินต่อวัน', val: ws.stepGoal ?? 9000, min: 2000, max: 25000, step: 500, unit: 'ก้าว' })
          : `<div class="st-grid-2">
              ${sliderHtml({ bind: 'weightSettings.stepAutoIncrement', label: 'เพิ่มเป้าหมายสัปดาห์ละ', val: ws.stepAutoIncrement ?? 500, min: 100, max: 1500, step: 100, unit: 'ก้าว' })}
              ${sliderHtml({ bind: 'weightSettings.stepGoalMax', label: 'เพดานก้าวสูงสุด', val: ws.stepGoalMax ?? 11000, min: 5000, max: 25000, step: 500, unit: 'ก้าว' })}
            </div>`}
      </div>

      <div class="st-card" data-search="ถือศีลอด if ละศีลอด iftar แจ้งเตือนมือถือ อ่านออกเสียง">
        <div class="st-card-head">
          <div>
            <h3>🕌 วันถือศีลอด / IF &amp; แจ้งเตือนบนแอปมือถือ (/weight)</h3>
            <p>กำหนดวันถือศีลอดและปรับเวลาแจ้งเตือนพื้นฐานบนมือถือทุกช่วงเวลา</p>
          </div>
          <button type="button" class="btn btn--sm" id="st-test-mobile-notify">🧪 ทดสอบเตือนมือถือ</button>
        </div>

        <div style="margin-bottom:12px;">
          <label style="display:block;font-size:11.5px;color:var(--muted);margin-bottom:6px;">วันถือศีลอด / IF (ข้ามเตือนมื้อกลางวัน และเตือนก่อนละศีลอดอัตโนมัติ)</label>
          ${dayPillsHtml('weightSettings.fastingDays', ws.fastingDays || [])}
        </div>

        <div class="form-grid" style="margin-bottom:12px;">
          <div class="field"><label>เวลาเตือนก่อนละศีลอด (Iftar)</label><input type="time" data-bind="weightSettings.iftarTime" value="${esc(ws.iftarTime || '17:40')}"></div>
        </div>

        <div class="st-grid-2" style="margin-bottom:12px;">
          ${swHtml('data-bind="weightSettings.remindersEnabled"', ws.remindersEnabled, 'เปิดแจ้งเตือนโค้ชบนแอปมือถือ', 'แจ้งเตือนชั่งน้ำหนัก, มื้ออาหาร, เดิน และสรุปเย็น')}
          ${swHtml('data-bind="weightSettings.voiceReminders"', ws.voiceReminders, 'ให้มือถืออ่านแจ้งเตือนออกเสียง (TTS)', 'เสียงพูดเตือนเมื่อถึงเวลานัด')}
        </div>

        <div class="form-grid">
          <div class="field"><label>⚖️ เตือนชั่งน้ำหนักเช้า</label><input type="time" data-bind="weightSettings.reminders.weighIn" value="${esc(rem.weighIn || '')}"></div>
          <div class="field"><label>📸 เตือนยังไม่บันทึกมื้อ</label><input type="time" data-bind="weightSettings.reminders.mealNudge" value="${esc(rem.mealNudge || '')}"></div>
          <div class="field"><label>🚶 เตือนชวนเดินเย็น</label><input type="time" data-bind="weightSettings.reminders.stepsNudge" value="${esc(rem.stepsNudge || '')}"></div>
          <div class="field"><label>🍽️ เตือนบันทึกมื้อเย็น</label><input type="time" data-bind="weightSettings.reminders.dinnerNudge" value="${esc(rem.dinnerNudge || '')}"></div>
          <div class="field"><label>📊 สรุปคะแนนประจำวัน</label><input type="time" data-bind="weightSettings.reminders.eveningSummary" value="${esc(rem.eveningSummary || '')}"></div>
          <div class="field"><label>🗓️ รายงานประจำสัปดาห์ (อาทิตย์)</label><input type="time" data-bind="weightSettings.reminders.weeklyReport" value="${esc(rem.weeklyReport || '')}"></div>
        </div>

        <div style="margin-top:12px;">
          ${swHtml('data-bind="weightSettings.reminders.water"', rem.water, 'เตือนดื่มน้ำบนแอปมือถือ', 'เลือกเวลาที่ต้องการให้เตือนด้านล่าง')}
          <div class="st-time-chips-wrap" style="margin-top:8px;">
            <div class="st-time-chips">
              ${waterTimes.map((t) => `<span class="st-time-chip">${esc(t)} <button type="button" data-rm-time="weightSettings.reminders.waterTimes" data-time-val="${esc(t)}">×</button></span>`).join('')}
            </div>
            <div class="st-add-time-row">
              <input type="time" class="st-mini-input" data-new-time-input="wl_water" value="17:00">
              <button type="button" class="btn btn--sm" data-add-time="weightSettings.reminders.waterTimes" data-src-input="wl_water">+ เพิ่มเวลา</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderSectionHabits() {
    const habits = (BUNDLE && BUNDLE.habits) || [];
    return `
      <div class="st-card" data-search="นิสัย habit พันธสัญญา แก้ไข ลบ เพิ่ม สตรีค แต้ม">
        <div class="st-card-head">
          <div>
            <h3>✅ จัดการพันธสัญญานิสัยรายวัน (${habits.length} ข้อ)</h3>
            <p>แก้ไขชื่อ ไอคอน เวลาเป้าหมาย วิธีแทนที่พฤติกรรม แต้มสะสม หรือสร้างนิสัยใหม่ให้ตรงชีวิตประจำวัน</p>
          </div>
          <button type="button" class="btn btn--sm" id="st-reset-habits">↺ กู้คืนนิสัยเริ่มต้น 6 ข้อ</button>
        </div>

        <div class="st-habits-editor-list">
          ${habits.map((h) => {
            if (editingHabitId === h.id) {
              return `<div class="st-habit-edit-box" data-edit-habit-form="${h.id}">
                <div class="st-icon-picker">
                  ${HABIT_ICONS.map((ic) => `<button type="button" class="st-ico-btn ${h.icon === ic ? 'on' : ''}" data-pick-hicon="${ic}">${ic}</button>`).join('')}
                </div>
                <input type="hidden" name="icon" value="${esc(h.icon || '✅')}">
                <div class="form-grid" style="margin-top:8px;">
                  <div class="field" style="grid-column:1/-1;"><label>ชื่อนิสัย</label><input name="title" value="${esc(h.title)}"></div>
                  <div class="field"><label>หมวดหมู่</label><select name="category">${HABIT_CATEGORIES.map(([k, l]) => `<option value="${k}" ${h.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
                  <div class="field"><label>เวลาเป้าหมาย</label><input name="targetTime" type="time" value="${esc(h.targetTime || '')}"></div>
                  <div class="field"><label>แต้มรางวัล (5–50)</label><input name="points" type="number" min="5" max="50" step="5" value="${esc(h.points || 15)}"></div>
                  <div class="field" style="grid-column:1/-1;"><label>ตัวกระตุ้น (เมื่อไหร่ต้องทำ)</label><input name="triggerCue" value="${esc(h.triggerCue || '')}"></div>
                  <div class="field" style="grid-column:1/-1;"><label>วิธีแทนที่พฤติกรรมเดิม</label><input name="replacement" value="${esc(h.replacement || '')}"></div>
                </div>
                <div style="display:flex;gap:8px;margin-top:10px;">
                  <button type="button" class="btn btn--primary btn--sm" data-save-habit="${h.id}">💾 บันทึกนิสัยนี้</button>
                  <button type="button" class="btn btn--sm" data-cancel-habit>ยกเลิก</button>
                </div>
              </div>`;
            }
            return `<div class="st-habit-item">
              <div class="st-habit-main">
                <div class="st-habit-head">
                  <span class="st-habit-ico">${esc(h.icon)}</span>
                  <b>${esc(h.title)}</b>
                  <span class="pill pill--ok">+${h.points} แต้ม</span>
                  ${h.targetTime ? `<span class="pill">🕒 ${esc(h.targetTime)}</span>` : ''}
                  ${h.streak > 0 ? `<span class="pill pill--warn">🔥 ${h.streak} วัน</span>` : ''}
                </div>
                ${h.replacement ? `<div class="muted" style="font-size:11.5px;margin-top:4px;"><b>แทนที่:</b> ${esc(h.replacement)}</div>` : ''}
              </div>
              <div style="display:flex;gap:6px;flex:none;">
                <button type="button" class="btn btn--sm" data-edit-habit="${h.id}">✏️ แก้ไข</button>
                <button type="button" class="btn btn--sm btn--coral" data-del-habit="${h.id}" data-del-title="${esc(h.title)}">🗑️</button>
              </div>
            </div>`;
          }).join('')}
        </div>

        <div class="st-divider"></div>
        <h4 style="margin:0 0 8px;font-size:13.5px;color:#6EE7B7;">+ เพิ่มพันธสัญญานิสัยใหม่</h4>
        <div id="st-new-habit-form">
          <div class="st-icon-picker" style="margin-bottom:8px;">
            ${HABIT_ICONS.map((ic, idx) => `<button type="button" class="st-ico-btn ${idx === 11 ? 'on' : ''}" data-pick-new-hicon="${ic}">${ic}</button>`).join('')}
          </div>
          <input type="hidden" id="st-nh-icon" value="🎯">
          <div class="form-grid">
            <div class="field" style="grid-column:1/-1;"><label>ชื่อนิสัยที่อยากสร้าง</label><input id="st-nh-title" placeholder="เช่น งดชานมไข่มุกและน้ำหวานทั้งสัปดาห์"></div>
            <div class="field"><label>หมวดหมู่</label><select id="st-nh-cat">${HABIT_CATEGORIES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
            <div class="field"><label>เวลาเป้าหมาย (ไม่บังคับ)</label><input id="st-nh-time" type="time"></div>
            <div class="field"><label>แต้มรางวัล</label><input id="st-nh-points" type="number" min="5" max="50" step="5" value="15"></div>
            <div class="field" style="grid-column:1/-1;"><label>วิธีแทนที่เมื่ออยากทำพฤติกรรมเดิม</label><input id="st-nh-replace" placeholder="เช่น เปลี่ยนเป็นชาเขียวไม่หวานหรือโซดามะนาว"></div>
          </div>
          <button type="button" class="btn btn--primary" id="st-btn-create-habit" style="margin-top:10px;">✨ สร้างนิสัยใหม่</button>
        </div>
      </div>
    `;
  }

  function renderSectionExperience() {
    const up = (DRAFT.coachSettings && DRAFT.coachSettings.uiPreferences) || {};
    const prof = DRAFT.profile || {};
    return `
      <div class="st-card" data-search="แอนิเมชัน motion เสียง หายใจ sos 4-7-8 box แท็บ รีเฟรช">
        <div class="st-card-head">
          <div>
            <h3>🎨 แอนิเมชัน เสียงเตือน &amp; รูปแบบการแสดงผล</h3>
            <p>ปรับระดับความเคลื่อนไหวของ Bio-Twin และท่าเวท โหมดเสียง และจังหวะหายใจ SOS (มีผลทันที)</p>
          </div>
        </div>

        <div class="form-grid" style="margin-bottom:12px;">
          <div class="field">
            <label>ระดับแอนิเมชันภาพเคลื่อนไหว</label>
            <select data-bind="coachSettings.uiPreferences.animationMode" data-live-anim="1">
              <option value="full" ${up.animationMode === 'full' ? 'selected' : ''}>✨ เต็มรูปแบบ (60fps เคลื่อนไหวครบทุกจุด)</option>
              <option value="subtle" ${up.animationMode === 'subtle' ? 'selected' : ''}>🌿 นุ่มนวล (ลดความแรงแสงและสี)</option>
              <option value="reduced" ${up.animationMode === 'reduced' ? 'selected' : ''}>🧘 ลดการเคลื่อนไหว (นิ่ง สบายตา ประหยัดแบต)</option>
            </select>
          </div>
          <div class="field">
            <label>รูปแบบวงแหวนหายใจโหมดหิวดึก SOS</label>
            <select data-bind="coachSettings.uiPreferences.sosBreathing">
              ${Object.entries(BUNDLE.sosProtocols || {}).map(([k, v]) => `<option value="${k}" ${up.sosBreathing === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>แท็บเริ่มต้นเมื่อเปิดหน้า /health</label>
            <select data-bind="coachSettings.uiPreferences.defaultTab">
              <option value="command" ${up.defaultTab === 'command' ? 'selected' : ''}>🧬 ศูนย์บัญชาการ AI</option>
              <option value="studio" ${up.defaultTab === 'studio' ? 'selected' : ''}>🏋️ สตูดิโอแอนิเมชัน</option>
              <option value="body" ${up.defaultTab === 'body' ? 'selected' : ''}>⚖️ เครื่องชั่ง S400 &amp; ร่างกาย</option>
              <option value="calls" ${up.defaultTab === 'calls' ? 'selected' : ''}>📞 โทรเตือน &amp; แก้พฤติกรรม</option>
              <option value="settings" ${up.defaultTab === 'settings' ? 'selected' : ''}>⚙️ ตั้งค่าทั้งหมด</option>
              <option value="vault" ${up.defaultTab === 'vault' ? 'selected' : ''}>🗺️ แผนที่ GPS &amp; อุปกรณ์</option>
            </select>
          </div>
          <div class="field">
            <label>รอบอัปเดตข้อมูลสดอัตโนมัติ (วินาที · 0 = ปิด)</label>
            <input type="number" min="0" max="300" step="15" data-bind="coachSettings.uiPreferences.autoRefreshSec" value="${esc(up.autoRefreshSec ?? 45)}">
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <div style="flex:1;min-width:240px;">
            ${swHtml('data-bind="coachSettings.uiPreferences.workoutSound"', up.workoutSound !== false, 'เปิดเสียงสัญญาณนับถอยหลังในสตูดิโอเวท', 'เสียงติ๊งเตือนเมื่อเริ่มเซ็ตและหมดเวลาพัก')}
          </div>
          <button type="button" class="btn btn--sm" id="st-test-beep">🔊 ทดสอบเสียง</button>
        </div>
      </div>

      ${(() => {
        const dm = window.WahidDeviceMode;
        const info = dm ? dm.getInfo() : { isMobile: false, isNativeAndroid: false, pref: 'auto' };
        const devLabel = info.isNativeAndroid ? 'แอป Homelab Android (มือถือ)' : (info.isMobile ? 'มือถือ (Mobile)' : 'คอมพิวเตอร์ (Desktop)');
        return `
      <div class="st-card" data-search="มือถือ คอมพิวเตอร์ อุปกรณ์ โหมด แสดงผล อัตโนมัติ mobile desktop">
        <div class="st-card-head">
          <div>
            <h3>📱 โหมดการแสดงผลอัตโนมัติ (มือถือ / คอมพิวเตอร์)</h3>
            <p>อุปกรณ์ปัจจุบันที่ตรวจพบ: <b style="color:#6EE7B7;">${esc(devLabel)}</b> — เมื่อเลือก “อัตโนมัติ” ระบบจะสลับเข้าโหมดมือถือให้อัตโนมัติทุกครั้งที่นายท่านเปิดจากมือถือครับ</p>
          </div>
        </div>
        <div class="st-chip-group" style="margin-bottom:8px;">
          <button type="button" class="chip-btn ${info.pref === 'auto' ? 'active' : ''}" data-device-pref="auto">🤖 อัตโนมัติตามอุปกรณ์ (แนะนำ)</button>
          <button type="button" class="chip-btn ${info.pref === 'mobile' ? 'active' : ''}" data-device-pref="mobile">📱 โหมดมือถือเสมอ (/weight)</button>
          <button type="button" class="chip-btn ${info.pref === 'desktop' ? 'active' : ''}" data-device-pref="desktop">🖥️ ศูนย์เต็มเสมอ (/health)</button>
        </div>
        <div class="st-hint">บันทึกไว้ในอุปกรณ์นี้ทันที ไม่ต้องกดปุ่มบันทึกด้านล่าง — แตะ “📱 โหมดมือถือเสมอ” จะสลับเข้าโหมดมือถือทันที</div>
      </div>`;
      })()}

      <div class="st-card" data-search="โปรไฟล์ ชื่อ วันเกิด กรุ๊ปเลือด ฉุกเฉิน บันทึกสุขภาพ">
        <div class="st-card-head">
          <div>
            <h3>👤 ข้อมูลส่วนตัวนายท่าน (Personal Vault)</h3>
            <p>เชื่อมตรงกับฐานข้อมูลส่วนตัว SQLite และซิงก์ส่วนสูง/เป้านอนกับแผนลดน้ำหนักอัตโนมัติ</p>
          </div>
        </div>
        <div class="form-grid">
          <div class="field"><label>ชื่อเรียก</label><input data-bind="profile.display_name" value="${esc(prof.display_name || '')}"></div>
          <div class="field"><label>วันเกิด (YYYY-MM-DD)</label><input type="date" data-bind="profile.birth_date" value="${esc(prof.birth_date || '')}"></div>
          <div class="field"><label>กรุ๊ปเลือด</label><input data-bind="profile.blood_type" value="${esc(prof.blood_type || '')}" placeholder="เช่น O, A, B, AB"></div>
          <div class="field"><label>ผู้ติดต่อฉุกเฉิน</label><input data-bind="profile.emergency_contact" value="${esc(prof.emergency_contact || '')}"></div>
        </div>
        <div class="field" style="margin-top:10px;">
          <label>บันทึกสุขภาพส่วนตัว</label>
          <textarea rows="2" data-bind="profile.health_notes">${esc(prof.health_notes || '')}</textarea>
        </div>
      </div>
    `;
  }

  function renderSectionBackup() {
    return `
      <div class="st-card" data-search="สำรอง export import json คืนค่า รีเซ็ต">
        <div class="st-card-head">
          <div>
            <h3>💾 สำรองและนำเข้าการตั้งค่า (JSON)</h3>
            <p>เก็บสำเนาการตั้งค่าทั้งหมดไว้ในเครื่อง หรือย้ายสูตรการตั้งค่ากลับมาใช้ใหม่ในคลิกเดียว</p>
          </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn--primary" id="st-btn-export">📤 ดาวน์โหลดการตั้งค่า (.json)</button>
          <label class="btn" style="cursor:pointer;">
            📥 นำเข้าจากไฟล์ .json
            <input type="file" id="st-file-import" accept="application/json,.json" hidden>
          </label>
          <button type="button" class="btn" id="st-btn-print-summary">🖨️ รายงานสุขภาพสำหรับแพทย์ (PDF)</button>
        </div>
      </div>

      <div class="st-card" data-search="csv excel รายงาน ส่งออก ประวัติ น้ำหนัก อาหาร ออกกำลัง นิสัย">
        <div class="st-card-head">
          <div>
            <h3>📊 ส่งออกประวัติสุขภาพเป็นไฟล์ CSV (เปิดใน Excel ได้ทันที)</h3>
            <p>รองรับภาษาไทย (UTF-8 BOM) สำหรับวิเคราะห์ต่อหรือนำติดตัวไปพบแพทย์</p>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a class="btn btn--sm" href="/api/health-ai/export/csv?kind=weights" download>⚖️ ประวัติน้ำหนัก &amp; S400 (.csv)</a>
          <a class="btn btn--sm" href="/api/health-ai/export/csv?kind=meals" download>🍽️ ประวัติมื้ออาหาร (.csv)</a>
          <a class="btn btn--sm" href="/api/health-ai/export/csv?kind=workouts" download>🏋️ ประวัติออกกำลังกาย (.csv)</a>
          <a class="btn btn--sm" href="/api/health-ai/export/csv?kind=habits" download>✅ ประวัตินิสัย (.csv)</a>
        </div>
      </div>

      <div class="st-card" style="border-color:rgba(242,84,107,0.32);" data-search="รีเซ็ต ค่าเริ่มต้น ล้างค่า">
        <div class="st-card-head">
          <div>
            <h3>↺ รีเซ็ตกลับค่าเริ่มต้น (เลือกได้เฉพาะหมวด)</h3>
            <p>ข้อมูลประวัติอาหาร น้ำหนัก และสุขภาพในฐานข้อมูลจะไม่ถูกลบ — รีเซ็ตเฉพาะค่าการตั้งค่าเท่านั้น</p>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn--sm" data-reset-scope="weight">↺ รีเซ็ตเฉพาะเป้าลดน้ำหนัก</button>
          <button type="button" class="btn btn--sm" data-reset-scope="coach">↺ รีเซ็ตเฉพาะ AI &amp; โทรเตือน</button>
          <button type="button" class="btn btn--sm" data-reset-scope="habits">↺ กู้คืนนิสัยเริ่มต้น 6 ข้อ</button>
          <button type="button" class="btn btn--sm btn--coral" data-reset-scope="all">⚠️ รีเซ็ตการตั้งค่าทั้งหมด</button>
        </div>
      </div>
    `;
  }

  function renderActiveBody() {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      // Search mode: render ALL sections matching the keyword
      const allHtml = [
        renderSectionGoals(),
        renderSectionAi(),
        renderSectionCalls(),
        renderSectionSleep(),
        renderSectionFitness(),
        renderSectionHabits(),
        renderSectionExperience(),
        renderSectionBackup(),
      ].join('');
      const tmp = document.createElement('div');
      tmp.innerHTML = allHtml;
      const matched = [...tmp.querySelectorAll('.st-card')].filter((card) => {
        const hay = ((card.dataset.search || '') + ' ' + (card.textContent || '')).toLowerCase();
        return hay.includes(q);
      });
      if (!matched.length) {
        return `<div class="st-card" style="text-align:center;padding:28px;">
          <div style="font-size:28px;margin-bottom:6px;">🔎</div>
          <b>ไม่พบการตั้งค่าที่ตรงกับ "${esc(searchQuery)}"</b>
          <div class="muted" style="margin-top:4px;">ลองค้นหาด้วยคำสั้นๆ เช่น นอน, น้ำ, โทร, โปรตีน, ฮาลาล, ก้าว, เวท</div>
          <button type="button" class="btn btn--sm" id="st-clear-search-empty" style="margin-top:10px;">ล้างคำค้นหา</button>
        </div>`;
      }
      return `<div class="muted" style="font-size:12px;margin-bottom:8px;">พบ ${matched.length} หมวดย่อยที่ตรงกับ "${esc(searchQuery)}"</div>`
        + matched.map((c) => c.outerHTML).join('');
    }
    switch (activeSection) {
      case 'goals': return renderSectionGoals();
      case 'ai': return renderSectionAi();
      case 'calls': return renderSectionCalls();
      case 'sleep': return renderSectionSleep();
      case 'fitness': return renderSectionFitness();
      case 'habits': return renderSectionHabits();
      case 'experience': return renderSectionExperience();
      case 'backup': return renderSectionBackup();
      default: return renderSectionGoals();
    }
  }

  // ── Full Studio Render ────────────────────────────────────────────────────
  function renderStudio() {
    const root = rootEl();
    if (!root || !BUNDLE || !DRAFT) return;

    const pausedUntil = DRAFT.coachSettings && DRAFT.coachSettings.pauseUntil;
    const isPaused = pausedUntil && pausedUntil > Date.now();

    root.innerHTML = `
      <!-- Top Studio Header: Search + Pause Control -->
      <div class="st-top-bar">
        <div class="st-search-wrap">
          <span class="st-search-ico">🔍</span>
          <input type="search" id="st-search-input" value="${esc(searchQuery)}" placeholder="ค้นหาการตั้งค่า เช่น นอน, โทรเตือน, น้ำ, โปรตีน, ฮาลาล, ก้าว, แอนิเมชัน…" autocomplete="off" data-lpignore="true">
          ${searchQuery ? `<button type="button" class="st-search-clear" id="st-search-clear" aria-label="ล้างค้นหา">✕</button>` : ''}
        </div>
        <div class="st-pause-actions">
          ${isPaused
            ? `<span class="pill pill--warn">⏸ พักเตือนชั่วคราว · ${esc(formatPauseRemaining(pausedUntil))}</span>
               <button type="button" class="btn btn--primary btn--sm" data-pause-hours="0">▶ กลับมาเปิดทันที</button>`
            : `<button type="button" class="btn btn--sm" data-pause-hours="24" title="หยุดการโทรและแจ้งเตือนอัตโนมัติ 24 ชม.">⏸ พักเตือน 24 ชม.</button>
               <button type="button" class="btn btn--sm" data-pause-hours="72" title="โหมดเดินทาง/พักผ่อน 3 วัน">✈️ พัก 3 วัน</button>`}
        </div>
      </div>

      <!-- 1-Click Presets Carousel -->
      <div class="st-presets-box">
        <div class="st-presets-head">
          <b>⚡ สูตรตั้งค่าด่วน 1 คลิก (Presets)</b>
          <span class="muted">แตะเพื่อปรับชุดการตั้งค่าให้เหมาะกับเป้าหมายช่วงนี้ทันที แล้วปรับละเอียดต่อได้ทุกช่อง</span>
        </div>
        <div class="st-presets-grid">
          ${(BUNDLE.presets || []).map((pr) => `<button type="button" class="st-preset-card" data-apply-preset="${esc(pr.id)}">
            <div class="st-preset-top"><span>${pr.icon}</span><b>${esc(pr.name)}</b></div>
            <div class="st-preset-desc">${esc(pr.summary)}</div>
          </button>`).join('')}
        </div>
      </div>

      <!-- Real-Time Live Impact Preview Ribbon -->
      <div class="st-live-ribbon" id="st-live-ribbon"></div>

      <!-- Split-Rail Studio Workspace -->
      <div class="st-workspace">
        <aside class="st-rail" aria-label="หมวดการตั้งค่า">
          ${SECTIONS.map((sec) => `<button type="button" class="st-rail-btn ${!searchQuery && activeSection === sec.id ? 'active' : ''}" data-st-sec="${sec.id}">
            <span>${sec.icon}</span><b>${esc(sec.label)}</b>
          </button>`).join('')}
        </aside>
        <div class="st-content" id="st-content-pane">
          ${renderActiveBody()}
        </div>
      </div>

      <!-- Sticky Unsaved Changes Bar -->
      <div class="st-sticky-save" id="st-sticky-save" role="region" aria-live="polite">
        <div class="st-sticky-info">
          <span class="st-dirty-dot"></span>
          <b id="st-dirty-count">มีการเปลี่ยนแปลงที่ยังไม่บันทึก</b>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button type="button" class="btn btn--sm" id="st-btn-discard">↩ ย้อนกลับ</button>
          <button type="button" class="btn btn--primary" id="st-btn-save-all">💾 บันทึกทั้งหมด</button>
        </div>
      </div>
    `;

    bindStudioEvents();
    refreshLiveHud();
  }

  // ── Bind Interactive Events ───────────────────────────────────────────────
  function bindStudioEvents() {
    const root = rootEl();
    if (!root) return;

    // Search filter (preserve focus seamlessly)
    const sInp = document.getElementById('st-search-input');
    if (sInp) {
      sInp.addEventListener('input', () => {
        const pos = sInp.selectionStart;
        searchQuery = sInp.value;
        const pane = document.getElementById('st-content-pane');
        if (pane) {
          pane.innerHTML = renderActiveBody();
          bindContentEvents();
          refreshLiveHud();
        }
        // Toggle active rail state
        root.querySelectorAll('[data-st-sec]').forEach((b) => {
          b.classList.toggle('active', !searchQuery.trim() && b.dataset.stSec === activeSection);
        });
        try { sInp.setSelectionRange(pos, pos); } catch (_) {}
      });
    }
    document.getElementById('st-search-clear')?.addEventListener('click', () => {
      searchQuery = '';
      renderStudio();
    });

    // Rail Navigation
    root.querySelectorAll('[data-st-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        searchQuery = '';
        activeSection = btn.dataset.stSec;
        renderStudio();
      });
    });

    // Pause Quick Actions
    root.querySelectorAll('[data-pause-hours]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const hours = Number(btn.dataset.pauseHours || 0);
        try {
          const out = await api('/api/health-ai/pause', { method: 'POST', body: { hours, reason: hours >= 72 ? 'travel' : 'rest' } });
          BUNDLE = out;
          DRAFT = buildDraftFromBundle(out);
          toast(hours > 0 ? `⏸ พักการโทรและเตือนอัตโนมัติ ${hours} ชม. เรียบร้อยครับ` : '▶ กลับมาเปิดระบบเตือนตามปกติแล้วครับ!');
          renderStudio();
          host()?.reload?.();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });

    // 1-Click Presets
    root.querySelectorAll('[data-apply-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.applyPreset;
        const preset = (BUNDLE.presets || []).find((p) => p.id === id);
        if (!preset) return;
        btn.disabled = true;
        try {
          const out = await api('/api/health-ai/presets/apply', { method: 'POST', body: { presetId: id } });
          BUNDLE = out;
          DRAFT = buildDraftFromBundle(out);
          toast(`⚡ ใช้สูตร "${preset.icon} ${preset.name}" เรียบร้อยแล้วครับนายท่าน!`);
          renderStudio();
          host()?.reload?.();
        } catch (err) {
          toast('❌ ' + err.message);
          btn.disabled = false;
        }
      });
    });

    // Sticky Save & Discard
    document.getElementById('st-btn-discard')?.addEventListener('click', () => {
      DRAFT = buildDraftFromBundle(BUNDLE);
      if (window.WahidBioAnim && DRAFT.coachSettings?.uiPreferences?.animationMode) {
        window.WahidBioAnim.setAnimationMode(DRAFT.coachSettings.uiPreferences.animationMode);
      }
      toast('↩ คืนค่าที่ยังไม่บันทึกกลับเป็นค่าเดิมแล้วครับ');
      renderStudio();
    });

    document.getElementById('st-btn-save-all')?.addEventListener('click', saveAllDraft);

    bindContentEvents();
  }

  function bindContentEvents() {
    const pane = document.getElementById('st-content-pane');
    if (!pane) return;

    document.getElementById('st-clear-search-empty')?.addEventListener('click', () => {
      searchQuery = '';
      renderStudio();
    });

    // Generic data-bind inputs/selects/textareas/checkboxes/ranges
    pane.querySelectorAll('[data-bind]').forEach((el) => {
      const bindPath = el.dataset.bind;
      const updateFromEl = () => {
        let val;
        if (el.type === 'checkbox') val = el.checked;
        else if (el.type === 'number' || el.type === 'range') {
          val = el.value === '' ? null : Number(el.value);
        } else {
          val = el.value;
        }
        setByPath(DRAFT, bindPath, val);

        // Live sync display readout if slider
        const disp = pane.querySelector(`[data-val-display="${CSS.escape(bindPath)}"]`);
        if (disp) {
          const unit = el.dataset.unit || '';
          disp.textContent = `${val}${unit ? ' ' + unit : ''}`;
        }
        // Keep bedtimeTarget & bedtimeGuard.time synced softly
        if (bindPath === 'coachSettings.bedtimeTarget' && val) {
          setByPath(DRAFT, 'coachSettings.triggers.bedtimeGuard.time', val);
        }
        // Apply animation mode live
        if (el.dataset.liveAnim === '1' && window.WahidBioAnim) {
          window.WahidBioAnim.setAnimationMode(val);
        }
        if (el.dataset.rerender === '1') {
          pane.innerHTML = renderActiveBody();
          bindContentEvents();
        }
        refreshLiveHud();
      };
      el.addEventListener(el.type === 'range' || el.type === 'text' || el.tagName === 'TEXTAREA' ? 'input' : 'change', updateFromEl);
    });

    // Slider +/- Stepper Buttons
    pane.querySelectorAll('[data-step-bind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bindPath = btn.dataset.stepBind;
        const dir = Number(btn.dataset.stepDir);
        const step = Number(btn.dataset.stepVal || 1);
        const min = Number(btn.dataset.min);
        const max = Number(btn.dataset.max);
        const cur = Number(getByPath(DRAFT, bindPath) ?? min);
        const raw = cur + dir * step;
        const next = Math.round(Math.min(max, Math.max(min, raw)) * 100) / 100;
        setByPath(DRAFT, bindPath, next);
        const rng = pane.querySelector(`input[type="range"][data-bind="${CSS.escape(bindPath)}"]`);
        if (rng) rng.value = String(next);
        const disp = pane.querySelector(`[data-val-display="${CSS.escape(bindPath)}"]`);
        if (disp) {
          const unit = (rng && rng.dataset.unit) || '';
          disp.textContent = `${next}${unit ? ' ' + unit : ''}`;
        }
        refreshLiveHud();
      });
    });

    // Day-of-Week Pills
    pane.querySelectorAll('[data-days-bind]').forEach((wrap) => {
      const bindPath = wrap.dataset.daysBind;
      wrap.querySelectorAll('[data-dow]').forEach((b) => {
        b.addEventListener('click', () => {
          b.classList.toggle('on');
          const dows = [...wrap.querySelectorAll('[data-dow].on')].map((x) => Number(x.dataset.dow)).sort();
          setByPath(DRAFT, bindPath, dows);
          refreshLiveHud();
        });
      });
    });

    // Tone Cards
    pane.querySelectorAll('[data-pick-tone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        DRAFT.coachSettings.tone = btn.dataset.pickTone;
        pane.querySelectorAll('[data-pick-tone]').forEach((x) => x.classList.toggle('active', x === btn));
        refreshLiveHud();
      });
    });

    // Macro Quick Presets
    pane.querySelectorAll('[data-macro-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.macroPreset;
        if (p === 'balanced') { DRAFT.weightSettings.proteinPerKgGoal = 1.6; DRAFT.weightSettings.fatPct = 28; }
        else if (p === 'high_protein') { DRAFT.weightSettings.proteinPerKgGoal = 1.9; DRAFT.weightSettings.fatPct = 24; }
        else if (p === 'low_carb') { DRAFT.weightSettings.proteinPerKgGoal = 1.8; DRAFT.weightSettings.fatPct = 36; }
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
        refreshLiveHud();
      });
    });

    // Readiness Weight Presets
    pane.querySelectorAll('[data-rw-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.rwPreset;
        if (p === 'balanced') DRAFT.coachSettings.readinessWeights = { sleep: 25, circadian: 20, nutrition: 25, movement: 18, hydration: 12 };
        else if (p === 'cut') DRAFT.coachSettings.readinessWeights = { sleep: 18, circadian: 14, nutrition: 36, movement: 22, hydration: 10 };
        else if (p === 'sleep') DRAFT.coachSettings.readinessWeights = { sleep: 32, circadian: 26, nutrition: 20, movement: 12, hydration: 10 };
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
        refreshLiveHud();
      });
    });

    // Dynamic Time Chips (Remove / Add)
    pane.querySelectorAll('[data-rm-time]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pathStr = btn.dataset.rmTime;
        const val = btn.dataset.timeVal;
        const arr = (getByPath(DRAFT, pathStr) || []).filter((t) => t !== val);
        setByPath(DRAFT, pathStr, arr);
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
        refreshLiveHud();
      });
    });
    pane.querySelectorAll('[data-add-time]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pathStr = btn.dataset.addTime;
        const src = pane.querySelector(`[data-new-time-input="${CSS.escape(btn.dataset.srcInput)}"]`);
        const hm = src && src.value;
        if (!/^\d{2}:\d{2}$/.test(String(hm || ''))) return toast('เลือกเวลาที่ถูกต้องก่อนครับ');
        const cur = Array.isArray(getByPath(DRAFT, pathStr)) ? getByPath(DRAFT, pathStr) : [];
        if (cur.length >= 6) return toast('เพิ่มได้สูงสุด 6 เวลาต่อวันครับ');
        const next = [...new Set([...cur, hm])].sort();
        setByPath(DRAFT, pathStr, next);
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
        refreshLiveHud();
      });
    });

    // Test Single Trigger
    pane.querySelectorAll('[data-test-trigger]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.testTrigger;
        btn.disabled = true;
        try {
          toast(`🧪 กำลังทดสอบกฎ "${key}"…`);
          const r = await api('/api/health-ai/triggers/test', { method: 'POST', body: { triggerKey: key } });
          toast(`✅ ทดสอบกฎสำเร็จ (ช่องทาง: ${r.channel || 'telegram'})`);
          host()?.reload?.();
        } catch (err) {
          toast('❌ ทดสอบไม่สำเร็จ: ' + err.message);
        } finally {
          btn.disabled = false;
        }
      });
    });

    // Test Mobile Weight Notification
    document.getElementById('st-test-mobile-notify')?.addEventListener('click', async () => {
      try {
        await api('/api/weight/test-notify', { method: 'POST', body: {} });
        toast('🔔 ส่งแจ้งเตือนทดสอบไปยังมือถือแล้วครับ');
      } catch (err) { toast('❌ ' + err.message); }
    });

    // Test Beep Sound
    document.getElementById('st-test-beep')?.addEventListener('click', () => {
      host()?.beep?.(780, 180, true);
    });

    // Device Display Mode Preference (Auto / Mobile / Desktop)
    pane.querySelectorAll('[data-device-pref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pref = btn.dataset.devicePref;
        const dm = window.WahidDeviceMode;
        if (!dm) return;
        dm.setPref(pref);
        pane.querySelectorAll('[data-device-pref]').forEach((x) => x.classList.toggle('active', x === btn));
        if (pref === 'mobile') {
          toast('📱 ตั้งค่าเปิดโหมดมือถือเสมอ — กำลังสลับเข้าโหมดมือถือครับ…');
          setTimeout(() => dm.navigateToMobile(), 300);
        } else if (pref === 'auto') {
          toast('🤖 ตั้งเป็นโหมดอัตโนมัติตามอุปกรณ์แล้วครับ (มือถือ → โหมดมือถือ · คอมฯ → ศูนย์เต็ม)');
        } else {
          toast('🖥️ ตั้งค่าเปิดศูนย์เต็ม Bio-OS เสมอเรียบร้อยครับ');
        }
      });
    });

    // Habits Inline Edit / Create / Delete / Reset
    pane.querySelectorAll('[data-edit-habit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingHabitId = Number(btn.dataset.editHabit);
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
      });
    });
    pane.querySelectorAll('[data-cancel-habit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingHabitId = null;
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
      });
    });
    pane.querySelectorAll('[data-pick-hicon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const box = btn.closest('[data-edit-habit-form]');
        if (!box) return;
        box.querySelector('input[name="icon"]').value = btn.dataset.pickHicon;
        box.querySelectorAll('[data-pick-hicon]').forEach((x) => x.classList.toggle('on', x === btn));
      });
    });
    pane.querySelectorAll('[data-save-habit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.saveHabit);
        const box = btn.closest('[data-edit-habit-form]');
        if (!box) return;
        const getVal = (n) => box.querySelector(`[name="${n}"]`)?.value ?? '';
        try {
          const out = await api(`/api/health-ai/habits/${id}`, {
            method: 'POST',
            body: {
              title: getVal('title'),
              icon: getVal('icon'),
              category: getVal('category'),
              targetTime: getVal('targetTime'),
              points: Number(getVal('points') || 15),
              triggerCue: getVal('triggerCue'),
              replacement: getVal('replacement'),
            },
          });
          BUNDLE.habits = out.habits;
          editingHabitId = null;
          toast('💾 แก้ไขพันธสัญญานิสัยเรียบร้อยแล้วครับ');
          pane.innerHTML = renderActiveBody();
          bindContentEvents();
          host()?.reload?.();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });
    pane.querySelectorAll('[data-del-habit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.delHabit);
        const title = btn.dataset.delTitle || 'นิสัยนี้';
        if (!confirm(`ลบนิสัย "${title}" ออกจากรายการใช่ไหมครับ?`)) return;
        try {
          const out = await api(`/api/health-ai/habits/${id}`, { method: 'DELETE' });
          BUNDLE.habits = out.habits;
          toast('🗑️ ลบนิสัยแล้วครับ');
          pane.innerHTML = renderActiveBody();
          bindContentEvents();
          host()?.reload?.();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });
    pane.querySelectorAll('[data-pick-new-hicon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = document.getElementById('st-nh-icon');
        if (inp) inp.value = btn.dataset.pickNewHicon;
        pane.querySelectorAll('[data-pick-new-hicon]').forEach((x) => x.classList.toggle('on', x === btn));
      });
    });
    document.getElementById('st-btn-create-habit')?.addEventListener('click', async () => {
      const title = (document.getElementById('st-nh-title')?.value || '').trim();
      if (!title) return toast('กรุณาพิมพ์ชื่อนิสัยก่อนครับ');
      try {
        const out = await api('/api/health-ai/habits', {
          method: 'POST',
          body: {
            title,
            icon: document.getElementById('st-nh-icon')?.value || '🎯',
            category: document.getElementById('st-nh-cat')?.value || 'custom',
            targetTime: document.getElementById('st-nh-time')?.value || '',
            points: Number(document.getElementById('st-nh-points')?.value || 15),
            replacement: document.getElementById('st-nh-replace')?.value || '',
          },
        });
        BUNDLE.habits = out.habits;
        toast('✨ สร้างพันธสัญญานิสัยใหม่เรียบร้อยแล้วครับ');
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
        host()?.reload?.();
      } catch (err) { toast('❌ ' + err.message); }
    });
    document.getElementById('st-reset-habits')?.addEventListener('click', async () => {
      try {
        const out = await api('/api/health-ai/habits/reset-defaults', { method: 'POST', body: {} });
        BUNDLE.habits = out.habits;
        toast('↺ กู้คืนนิสัยเริ่มต้น 6 ข้อเรียบร้อยแล้วครับ');
        pane.innerHTML = renderActiveBody();
        bindContentEvents();
        host()?.reload?.();
      } catch (err) { toast('❌ ' + err.message); }
    });

    // Reset Scopes
    pane.querySelectorAll('[data-reset-scope]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const scope = btn.dataset.resetScope;
        const labels = { weight: 'เป้าลดน้ำหนักและโภชนาการ', coach: 'ระบบ AI และโทรเตือน', habits: 'นิสัยเริ่มต้น 6 ข้อ', all: 'การตั้งค่าทั้งหมด' };
        if (!confirm(`ต้องการรีเซ็ต "${labels[scope] || scope}" กลับเป็นค่าเริ่มต้นใช่ไหมครับ?`)) return;
        try {
          const out = await api('/api/health-ai/settings/reset', { method: 'POST', body: { scope } });
          BUNDLE = out;
          DRAFT = buildDraftFromBundle(out);
          toast(`↺ รีเซ็ต ${labels[scope] || scope} เรียบร้อยแล้วครับ`);
          renderStudio();
          host()?.reload?.();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });

    // Export / Import JSON
    document.getElementById('st-btn-export')?.addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        schema: 'wahid-bio-os-settings-v2',
        profile: DRAFT.profile,
        weightSettings: DRAFT.weightSettings,
        coachSettings: DRAFT.coachSettings,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wahid-health-settings-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('📤 ดาวน์โหลดไฟล์สำรองการตั้งค่าแล้วครับ');
    });

    document.getElementById('st-btn-print-summary')?.addEventListener('click', () => {
      if (typeof window.WahidBioPrintReport === 'function') window.WahidBioPrintReport();
      else toast('⚠️ กรุณาเปิดจากหน้าหลัก /health เพื่อพิมพ์รายงานครับ');
    });

    document.getElementById('st-file-import')?.addEventListener('change', async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || (!parsed.weightSettings && !parsed.coachSettings)) {
          throw new Error('ไฟล์ JSON ไม่ใช่รูปแบบการตั้งค่าของ Wahid Bio-OS ครับ');
        }
        const out = await api('/api/health-ai/all-settings', {
          method: 'POST',
          body: {
            profile: parsed.profile,
            weightSettings: parsed.weightSettings,
            coachSettings: parsed.coachSettings,
          },
        });
        BUNDLE = out;
        DRAFT = buildDraftFromBundle(out);
        toast('📥 นำเข้าการตั้งค่าจากไฟล์ JSON เรียบร้อยแล้วครับ!');
        renderStudio();
        host()?.reload?.();
      } catch (err) {
        toast('❌ นำเข้าไม่สำเร็จ: ' + err.message);
      } finally {
        ev.target.value = '';
      }
    });
  }

  // ── Save All Draft Changes Atomically ─────────────────────────────────────
  async function saveAllDraft() {
    if (saving || !DRAFT) return;
    saving = true;
    const btn = document.getElementById('st-btn-save-all');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก…'; }
    try {
      const out = await api('/api/health-ai/all-settings', {
        method: 'POST',
        body: {
          profile: {
            display_name: DRAFT.profile.display_name,
            birth_date: DRAFT.profile.birth_date,
            blood_type: DRAFT.profile.blood_type,
            sleep_goal_min: Number(DRAFT.profile.sleep_goal_min) || 450,
            emergency_contact: DRAFT.profile.emergency_contact,
            health_notes: DRAFT.profile.health_notes,
          },
          weightSettings: DRAFT.weightSettings,
          coachSettings: DRAFT.coachSettings,
        },
      });
      BUNDLE = out;
      DRAFT = buildDraftFromBundle(out);
      toast('💾 บันทึกการตั้งค่าทั้งหมดและซิงก์ระบบเรียบร้อยแล้วครับนายท่าน!');
      renderStudio();
      host()?.reload?.();
    } catch (err) {
      toast('❌ บันทึกไม่สำเร็จ: ' + err.message);
    } finally {
      saving = false;
      if (btn) { btn.disabled = false; btn.textContent = '💾 บันทึกทั้งหมด'; }
    }
  }

  // ── Public Loader & Keyboard Shortcut (Ctrl/Cmd + S) ──────────────────────
  async function loadStudio({ force = false, section = null } = {}) {
    if (section && SECTIONS.some((s) => s.id === section)) activeSection = section;
    if (!force && countDirtyFields() > 0) return; // Don't clobber unsaved user edits during background refresh
    try {
      const data = await api('/api/health-ai/all-settings');
      BUNDLE = data;
      DRAFT = buildDraftFromBundle(data);
      renderStudio();
    } catch (err) {
      const root = rootEl();
      if (root) root.innerHTML = `<div class="deck">❌ โหลดการตั้งค่าไม่สำเร็จ: ${esc(err.message)}</div>`;
    }
  }

  if (!mounted) {
    mounted = true;
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        const pane = document.querySelector('[data-bio-pane="settings"]');
        if (pane && pane.classList.contains('active') && countDirtyFields() > 0) {
          e.preventDefault();
          saveAllDraft();
        }
      }
    });
  }

  window.WahidSettingsStudio = {
    load: loadStudio,
    openSection: (sec) => {
      activeSection = sec || 'goals';
      searchQuery = '';
      host()?.switchTab?.('settings');
      if (BUNDLE) renderStudio();
      else loadStudio({ force: true, section: activeSection });
    },
    isDirty: () => countDirtyFields() > 0,
  };
})();
