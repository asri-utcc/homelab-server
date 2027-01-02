/* ═══════════════════════════════════════════════════════════════════════════
   Wahid Behavioral Science Pro — Evidence-Based Weight & Habit Engine (2024–2026)
   Synthesizes global meta-analyses (MDPI 2024 Habit Automaticity, Implementation
   Intentions, Choice Architecture / Environment Design, Affective Reinforcement):
   1. Now Focus Engine: 1 context-aware next-best-action based on real-time data
   2. Environment Architect: 6-point daily home/desk environment setup checklist
   3. 66-Day Habit Automaticity Gauge + Weekly Grace Shield + Non-Scale Victories
   ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  const ENV_ITEMS = [
    { id: 'water_desk', ico: '💧', title: 'วางขวดน้ำ 500 มล. ใกล้มือ', sub: 'ดื่มก่อนมื้ออาหารลดแคลอรีอัตโนมัติ (Davy RCT)' },
    { id: 'snack_hidden', ico: '🚪', title: 'เก็บขนม/น้ำหวานพ้นสายตา', sub: 'Out of Sight = ลดแรงกระตุ้นกินจุบจิบได้ ~40%' },
    { id: 'glp1_order', ico: '🥗', title: 'กินเรียงลำดับ ผัก → โปรตีน → ข้าว', sub: 'ลดน้ำตาลพุ่ง & กระตุ้นฮอร์โมนอิ่ม GLP-1 ธรรมชาติ' },
    { id: 'gear_ready', ico: '👟', title: 'วางรองเท้า/เสื่อโยคะไว้พร้อมใช้', sub: 'ลดแรงเสียดทานเหลือ 20 วินาที (20-Second Rule)' },
    { id: 'kitchen_closed', ico: '🌙', title: 'ปิดครัวตามเวลา (แปรงฟัน/น้ำเปล่า)', sub: 'ตัดวงจรหิวดึกและช่วยให้ฮอร์โมนหลับทำงานเต็มที่' },
    { id: 'sleep_zone', ico: '📵', title: 'ลดจอ 30 นาทีก่อนนอน', sub: 'นอนพอ 7+ ชม. ลดฮอร์โมนหิว Ghrelin วันพรุ่งนี้' },
  ];

  const NSV_PRESETS = [
    '🛡️ ชนะหิวดึกได้',
    '👖 กางเกง/เข็มขัดหลวมขึ้น',
    '⚡ บ่ายนี้ไม่ง่วง พลังงานดี',
    '🏋️ ออกกำลังกายจบคลาส',
    '💧 ดื่มน้ำครบเป้า',
    '😴 หลับลึก ตื่นสดชื่น',
  ];

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function readJson(k, fb) {
    try { return JSON.parse(localStorage.getItem(k) || 'null') ?? fb; } catch (_) { return fb; }
  }
  function writeJson(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {}
  }

  function getEnvDone() {
    return new Set(readJson(`wbp_env_${todayKey()}`, []));
  }
  function toggleEnvItem(id) {
    const set = getEnvDone();
    if (set.has(id)) set.delete(id); else set.add(id);
    writeJson(`wbp_env_${todayKey()}`, [...set]);
    return set;
  }

  function getNsvList() {
    return readJson('wbp_nsv_log', []);
  }
  function addNsv(text) {
    const clean = String(text || '').trim();
    if (!clean) return getNsvList();
    const list = getNsvList();
    list.unshift({ date: todayKey(), text: clean, ts: Date.now() });
    writeJson('wbp_nsv_log', list.slice(0, 30));
    return list;
  }

  // โล่เก็บฝั่งเซิร์ฟเวอร์ (/api/weight/grace) เพื่อให้สตรีคจริงไม่แตก และตรงกันทุกเครื่อง
  async function useGraceShield() {
    const r = await fetch('/api/weight/grace', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j.grace;
  }

  // Compute single highest-impact "Now Focus" action based on clock + real health state
  function computeNowFocus(D, AI_DASH) {
    const hr = new Date().getHours();
    const eaten = D?.eaten || { kcal: 0, protein: 0 };
    const tgt = D?.targets || { kcal: 1800, protein: 120, waterMl: 3000 };
    const water = Number(D?.water || 0);
    const steps = Number(D?.steps || 0);
    const stepGoal = Number(D?.stepGoal || 7000);
    const meals = D?.meals || [];
    const workouts = D?.workouts || [];
    const weighed = !!D?.weighedToday;
    const isWorkoutDay = !!D?.strength?.isToday;
    const hasStrength = workouts.some((w) => w.kind === 'strength');

    // Late night guard (20:30 - 04:59)
    const min = new Date().getMinutes();
    if ((hr === 20 && min >= 30) || hr > 20 || hr < 5) {
      return {
        tone: 'rose',
        tag: '🌙 โหมดปิดครัว & พักฟื้น',
        title: eaten.kcal > tgt.kcal ? 'ปิดครัวคืนนี้เลย — ดื่มน้ำอุ่นและเตรียมนอน' : 'คุมคืนนี้ให้อยู่หมัด ถ้าหิวดึกกด SOS 90 วิ',
        desc: 'การหลับลึกช่วยกดฮอร์โมนหิว Ghrelin พรุ่งนี้เช้าและเร่งเผาไขมันระหว่างหลับ',
        ctaLabel: '🆘 เปิดหิวดึก SOS',
        ctaAction: 'sos',
      };
    }

    // Morning routine (05:00 - 10:30)
    if (hr >= 5 && hr < 11) {
      if (!weighed) {
        return {
          tone: 'cyan',
          tag: '🌅 ภารกิจเช้า (1 นาที)',
          title: 'ชั่งน้ำหนักตอนเช้า + ดื่มน้ำ 500 มล. แรกของวัน',
          desc: 'ชั่งเวลาเดิมทุกเช้าช่วยให้กราฟแนวโน้มแม่นยำ และน้ำ 500 มล. ปลุกระบบเผาผลาญทันที',
          ctaLabel: '💧 +500 มล. ทันที',
          ctaAction: 'water500',
        };
      }
      if (water < 500) {
        return {
          tone: 'cyan',
          tag: '💧 เติมน้ำรับเช้า',
          title: 'ดื่มน้ำ 500 มล. ก่อนมื้อเช้า 20–30 นาที',
          desc: 'งานวิจัย Davy RCT พบว่าดื่มน้ำก่อนอาหารช่วยอิ่มไวและลดแคลอรีมื้อนั้นได้อัตโนมัติ',
          ctaLabel: '💧 บันทึก +500 มล.',
          ctaAction: 'water500',
        };
      }
    }

    // Workout prompt in afternoon/evening (ก่อนปิดครัว 20:30)
    if (hr >= 15 && hr <= 20 && isWorkoutDay && !hasStrength) {
      return {
        tone: 'emerald',
        tag: '🏋️ คิวออกกำลังกายวันนี้',
        title: 'เริ่มคลาสเวท 2D เต็มจอ — วางมือถือแล้วทำตามได้เลย',
        desc: 'เล่นเวทช่วยรักษากล้ามเนื้อขณะลดน้ำหนัก ทำให้ระบบเผาผลาญไม่ตกและรูปร่างกระชับไว',
        ctaLabel: '▶️ เริ่มคลาสเต็มจอ',
        ctaAction: 'start_workout',
      };
    }

    // Protein gap check
    if (meals.length > 0 && eaten.protein < tgt.protein * 0.55 && hr >= 12) {
      const needP = Math.max(10, Math.round(tgt.protein - eaten.protein));
      return {
        tone: 'amber',
        tag: '🥩 เติมโปรตีนกันหิว',
        title: `โปรตีนยังขาดอีก ${needP} ก. — มื้อถัดไปเน้นไข่/อกไก่/ปลา`,
        desc: 'โปรตีนถึงเป้าช่วยอิ่มนานขึ้น 2 เท่าและลดอาการโหยตอนดึกได้ชัดเจน',
        ctaLabel: '⌨️ บันทึกมื้อถัดไป',
        ctaAction: 'log_meal',
      };
    }

    // Steps gap check
    if (steps < stepGoal * 0.65 && hr >= 14) {
      const needS = Math.max(500, stepGoal - steps);
      return {
        tone: 'emerald',
        tag: '🚶 เติมก้าว NEAT',
        title: `เดินย่อยเบาๆ 15 นาที (ขาดอีก ${needS.toLocaleString('th-TH')} ก้าว)`,
        desc: 'การเดินหลังอาหาร 15 นาทีช่วยดึงน้ำตาลเข้ากล้ามเนื้อ (GLUT4) ไม่สะสมเป็นพุง',
        ctaLabel: '▶️ เผาไขมัน 7 นาที',
        ctaAction: 'quick_burn',
      };
    }

    // Default frictionless meal log prompt
    return {
      tone: 'emerald',
      tag: '✨ จังหวะกำลังดี',
      title: meals.length === 0 ? 'ถ่ายรูปหรือพิมพ์มื้อแรกของวันนี้ใน 1 แตะ' : 'รักษาโมเมนตัมวันนี้ — เหลืองบกินได้อีก ' + Math.max(0, tgt.kcal - eaten.kcal).toLocaleString('th-TH') + ' kcal',
      desc: 'บันทึกสม่ำเสมอไม่ต้องเป๊ะ 100% — แค่รู้ตัวทุกมื้อก็ลดน้ำหนักได้มากกว่าคนไม่บันทึก 2 เท่า',
      ctaLabel: meals.length === 0 ? '📸 ถ่ายรูปมื้ออาหาร' : '▶️ เริ่มคลาสออกกำลัง',
      ctaAction: meals.length === 0 ? 'photo_meal' : 'start_workout',
    };
  }

  function renderNowFocus(el, D, AI_DASH, handlers = {}) {
    if (!el) return;
    const f = computeNowFocus(D, AI_DASH);
    const toneStyles = {
      emerald: 'background:linear-gradient(135deg,rgba(16,217,152,0.14),rgba(14,165,233,0.08));border-color:rgba(16,217,152,0.42);',
      cyan: 'background:linear-gradient(135deg,rgba(14,165,233,0.14),rgba(16,217,152,0.06));border-color:rgba(56,189,248,0.42);',
      amber: 'background:linear-gradient(135deg,rgba(245,176,65,0.14),rgba(15,23,42,0.2));border-color:rgba(245,176,65,0.42);',
      rose: 'background:linear-gradient(135deg,rgba(244,79,109,0.15),rgba(15,23,42,0.25));border-color:rgba(244,79,109,0.45);',
    };
    el.innerHTML = `
      <div class="wbp-focus" style="border:1px solid;border-radius:18px;padding:13px 14px;${toneStyles[f.tone] || toneStyles.emerald}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">
          <span style="font-size:11.5px;font-weight:800;letter-spacing:0.01em;opacity:0.9;">${f.tag}</span>
          <span style="font-size:10.5px;opacity:0.7;">ภารกิจเดียวตอนนี้</span>
        </div>
        <div style="font-size:15px;font-weight:800;line-height:1.35;margin-bottom:4px;">${f.title}</div>
        <div style="font-size:12px;opacity:0.8;line-height:1.45;margin-bottom:10px;">${f.desc}</div>
        <button type="button" class="wbp-focus-cta" data-action="${f.ctaAction}" style="width:100%;min-height:40px;border-radius:12px;border:0;background:linear-gradient(90deg,#00B894,#0EA5E9);color:#04130E;font-weight:800;font-size:13.5px;cursor:pointer;font-family:inherit;">${f.ctaLabel}</button>
      </div>`;
    el.querySelector('.wbp-focus-cta')?.addEventListener('click', () => {
      if (typeof handlers[f.ctaAction] === 'function') handlers[f.ctaAction]();
    });
  }

  function renderEnvironmentCard(el, onUpdate) {
    if (!el) return;
    const done = getEnvDone();
    const pct = Math.round((done.size / ENV_ITEMS.length) * 100);
    el.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;">
        <div>
          <b style="font-size:13.5px;">🏡 จัดสิ่งแวดล้อมให้ผอมอัตโนมัติ</b>
          <div style="font-size:11.5px;opacity:0.72;">ออกแบบรอบตัวให้ทำดีได้ง่ายโดยไม่ต้องฝืนใจ</div>
        </div>
        <span style="font-size:12px;font-weight:800;padding:4px 10px;border-radius:999px;background:rgba(16,217,152,0.16);color:#6EE7B7;white-space:nowrap;">${pct}% (${done.size}/${ENV_ITEMS.length})</span>
      </div>
      <div style="height:6px;border-radius:999px;background:rgba(148,163,184,0.16);overflow:hidden;margin-bottom:10px;">
        <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#10D998,#38BDF8);transition:width 0.3s ease;"></div>
      </div>
      <div style="display:grid;gap:6px;">
        ${ENV_ITEMS.map((it) => {
          const on = done.has(it.id);
          return `<button type="button" data-env-id="${it.id}" style="display:flex;align-items:center;gap:10px;text-align:left;padding:9px 10px;border-radius:12px;border:1px solid ${on ? 'rgba(16,217,152,0.45)' : 'rgba(148,163,184,0.16)'};background:${on ? 'rgba(16,217,152,0.10)' : 'rgba(255,255,255,0.03)'};color:inherit;cursor:pointer;font-family:inherit;">
            <span style="font-size:18px;flex:none;">${on ? '✅' : it.ico}</span>
            <span style="flex:1;min-width:0;">
              <b style="display:block;font-size:12.5px;${on ? 'text-decoration:line-through;opacity:0.78;' : ''}">${it.title}</b>
              <small style="display:block;font-size:11px;opacity:0.68;line-height:1.35;">${it.sub}</small>
            </span>
          </button>`;
        }).join('')}
      </div>`;
    el.querySelectorAll('[data-env-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleEnvItem(btn.dataset.envId);
        renderEnvironmentCard(el, onUpdate);
        if (typeof onUpdate === 'function') onUpdate();
      });
    });
  }

  function renderHabit66Card(el, progress = {}, onUpdate) {
    if (!el) return;
    const streak = Number(progress.streak || 0);
    const best = Math.max(streak, Number(progress.bestStreak || 0));
    const habitDays = progress.habitDays != null ? Number(progress.habitDays) : (progress.history || []).filter((h) => h.points >= 20).length;
    const daysDone = Math.min(66, Math.max(streak, habitDays));
    const pct = Math.min(100, Math.round((daysDone / 66) * 100));
    const stage = daysDone >= 46 ? 'เฟส 3 · นิสัยเริ่มอัตโนมัติแล้ว!' : (daysDone >= 22 ? 'เฟส 2 · กำลังสร้างร่องสมอง' : 'เฟส 1 · วางรากฐาน 21 วันแรก');
    const shield = progress.grace || { available: false };
    const nsvs = getNsvList().slice(0, 4);

    el.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
        <div>
          <b style="font-size:13.5px;">🧠 เส้นทางนิสัยอัตโนมัติ 66 วัน</b>
          <div style="font-size:11px;opacity:0.72;">งานวิจัย MDPI 2024: นิสัยสุขภาพจะติดตัวอัตโนมัติราววันที่ 66</div>
        </div>
        <span style="font-size:12px;font-weight:800;color:#6EE7B7;white-space:nowrap;">${daysDone}/66 วัน</span>
      </div>
      <div style="height:8px;border-radius:999px;background:rgba(148,163,184,0.18);overflow:hidden;margin-bottom:6px;">
        <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#10D998,#38BDF8,#A78BFA);transition:width 0.35s ease;"></div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:11px;opacity:0.75;margin-bottom:10px;">
        <span>${stage}</span>
        <span>สตรีค ${streak} วัน (ดีสุด ${best})</span>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:12px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.25);margin-bottom:10px;">
        <div style="font-size:11.5px;line-height:1.4;">
          <b>🛡️ โล่กันสตรีคแตก (Grace Shield)</b>
          <div style="opacity:0.75;">${shield.available ? 'มี 1 สิทธิ์ทุก 7 วัน — เมื่อวานลืมบันทึก? กดใช้โล่ สตรีคไม่แตก' : `ใช้โล่ไปแล้ว — ใช้ได้อีกครั้ง ${shield.nextAvailable ? shield.nextAvailable.slice(5) : 'รอบหน้า'}`}</div>
        </div>
        <button type="button" id="wbpUseShield" ${shield.available ? '' : 'disabled'} style="flex:none;padding:6px 10px;border-radius:10px;border:1px solid rgba(56,189,248,0.45);background:${shield.available ? 'rgba(56,189,248,0.2)' : 'transparent'};color:inherit;font-size:11.5px;font-weight:700;cursor:${shield.available ? 'pointer' : 'default'};opacity:${shield.available ? 1 : 0.45};">${shield.available ? 'ใช้โล่' : 'ใช้แล้ว'}</button>
      </div>
      <div style="font-size:12px;font-weight:700;margin-bottom:6px;">✨ ชัยชนะนอกตาชั่ง (Non-Scale Victories)</div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
        ${NSV_PRESETS.map((txt) => `<button type="button" class="wbp-nsv-add" data-nsv="${txt}" style="padding:4px 9px;border-radius:999px;border:1px solid rgba(148,163,184,0.22);background:rgba(255,255,255,0.04);color:inherit;font-size:11px;cursor:pointer;font-family:inherit;">+ ${txt}</button>`).join('')}
      </div>
      ${nsvs.length ? `<div style="display:grid;gap:4px;">${nsvs.map((n) => `<div style="font-size:11.5px;padding:5px 8px;border-radius:8px;background:rgba(16,217,152,0.08);display:flex;justify-content:space-between;"><span>${n.text}</span><small style="opacity:0.6;">${n.date.slice(5)}</small></div>`).join('')}</div>` : '<div style="font-size:11.5px;opacity:0.65;">แตะปุ่มด้านบนเพื่อเก็บชัยชนะเล็กๆ วันนี้ — สมองจำรางวัลบวกได้ดีกว่าตัวเลขตาชั่ง!</div>'}
    `;

    el.querySelector('#wbpUseShield')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const g = await useGraceShield();
        const note = document.createElement('div');
        note.style.cssText = 'font-size:11.5px;color:#6EE7B7;margin-top:6px;';
        note.textContent = `🛡️ ใช้โล่กับวันที่ ${g.date.slice(5)} แล้ว — สตรีคต่อเนื่อง`;
        btn.closest('div').after(note);
        if (typeof onUpdate === 'function') onUpdate();
      } catch (err) {
        btn.disabled = false;
        const note = document.createElement('div');
        note.style.cssText = 'font-size:11.5px;color:#FCA5A5;margin-top:6px;';
        note.textContent = '❌ ' + err.message;
        btn.closest('div').after(note);
      }
    });
    el.querySelectorAll('.wbp-nsv-add').forEach((b) => {
      b.addEventListener('click', () => {
        addNsv(b.dataset.nsv);
        renderHabit66Card(el, progress, onUpdate);
      });
    });
  }

  global.WahidBehaviorPro = {
    computeNowFocus,
    renderNowFocus,
    renderEnvironmentCard,
    renderHabit66Card,
    ENV_ITEMS,
  };
})(window);
