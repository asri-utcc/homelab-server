/* ═══════════════════════════════════════════════════════════════════════════
   Wahid Guided Workout Player — Fullscreen Zero-Clutter Studio Experience
   Inspired by Leap Fitness / Nike Training Club / Apple Fitness+ Floor-Test UX:
   - Clean bright studio canvas (switchable Light/Dark) readable from 2 meters
   - Segmented top progress bar, vertical quick-tool rail (Theme, Voice, Beat,
     Like, Speed 0.75X / 1.0X / 1.25X)
   - Giant tabular countdown/rep display (`00:30`), full-width green CTA button
     with live inner progress fill (`⏸ หยุดชั่วคราว`), `< ก่อนหน้า` / `ข้าม >`
   - Zero-Tap Auto-Flow: Get Ready (5s) -> Active Work -> Rest Screen (+20s /
     Skip + Next Exercise Live Preview) -> Finish Celebration (auto-saves)
   - Built-in Web Audio beep/whistle/metronome + Thai Web Speech voice coach
   - Automatic WahidWakeLock screen-on protection throughout session
   ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  const SPEED_STEPS = [0.75, 1.0, 1.25];

  // Built-in Quick Burn / Mobility Programs (in addition to Phase 1-3 plans)
  const QUICK_PROGRAMS = {
    fat_burn_7: {
      id: 'fat_burn_7',
      title: '🔥 เผาไขมัน 7 นาที (Fat Burn Express)',
      kind: 'cardio',
      restSec: 15,
      exercises: [
        { animKey: 'jumping_jack', name: 'กระโดดตบเบาๆ (Jumping Jack)', mode: 'time', durationSec: 30, sets: 1, reps: '30 วิ', muscles: ['ทั้งตัว', 'หัวใจ'], kneeSafe: 'ถ้าเจ็บเข่า ให้ก้าวแตะสลับซ้าย-ขวาแทนการกระโดด', breath: 'หายใจเป็นจังหวะสม่ำเสมอ', mistake: 'อย่ากลั้นหายใจและลงเท้าเบาๆ' },
        { animKey: 'chair_squat', name: 'ลุก-นั่งสควอท (Squat)', mode: 'time', durationSec: 35, sets: 1, reps: '35 วิ', muscles: ['ต้นขา', 'สะโพก'], kneeSafe: 'ดันสะโพกไปหลัง เข่าไม่เลยปลายเท้ามากเกินไป', breath: 'หายใจเข้าลง · เป่าออกขึ้น', mistake: 'อย่าหุบเข่าเข้าหากัน' },
        { animKey: 'mountain_climber', name: 'ท่านักปีนเขา (Mountain Climber)', mode: 'time', durationSec: 30, sets: 1, reps: '30 วิ', muscles: ['หน้าท้อง', 'หัวใจ', 'ไหล่'], kneeSafe: 'คุมจังหวะช้า-กลาง ไม่ต้องกระแทกแรง วางมือบนโต๊ะได้ถ้ายังหนัก', breath: 'เป่าลมออกทุกครั้งที่ดึงเข่าเข้าอก', mistake: 'อย่าโด่งก้นสูงหรือปล่อยหลังล่างแอ่น' },
        { animKey: 'incline_pushup', name: 'วิดพื้นเอียง (Incline Push-up)', mode: 'time', durationSec: 30, sets: 1, reps: '30 วิ', muscles: ['หน้าอก', 'แขน', 'แกนกลาง'], kneeSafe: 'วางมือบนโต๊ะหรือโซฟาที่มั่นคง ลดภาระข้อมือ', breath: 'หายใจเข้าลง · เป่าออกดันขึ้น', mistake: 'เกร็งลำตัวตรงเป็นเส้นเดียว' },
        { animKey: 'glute_bridge', name: 'ยกสะโพก (Glute Bridge)', mode: 'time', durationSec: 35, sets: 1, reps: '35 วิ', muscles: ['สะโพก', 'ต้นขาหลัง'], kneeSafe: 'นอนหงายไร้แรงกดข้อเข่า 100%', breath: 'เป่าออกตอนยกสะโพกขึ้น', mistake: 'ดันด้วยส้นเท้า ไม่แอ่นหลังล่าง' },
        { animKey: 'high_knees', name: 'เดินยกเข่าสูง (High Knees)', mode: 'time', durationSec: 30, sets: 1, reps: '30 วิ', muscles: ['หัวใจ', 'หน้าท้องล่าง', 'ต้นขา'], kneeSafe: 'เดินย่ำยกเข่าสูงแบบไม่กระโดดก็เผาไขมันได้เยี่ยม', breath: 'หายใจเข้า-ออกสม่ำเสมอ', mistake: 'อย่าย่นหลัง ยืดอกตรง' },
        { animKey: 'incline_plank', name: 'แพลงก์ค้างนิ่ง (Plank)', mode: 'time', durationSec: 30, sets: 1, reps: '30 วิ', muscles: ['แกนกลางลำตัว', 'หน้าท้อง'], kneeSafe: 'ลดแรงกดหลังล่าง เหมาะกับช่วงลดพุง', breath: 'หายใจลึกสม่ำเสมอ ห้ามกลั้น', mistake: 'อย่าปล่อยสะโพกตก' },
      ],
    },
    knee_safe_10: {
      id: 'knee_safe_10',
      title: '🦵 ถนอมเข่า & แกนกลาง 10 นาที',
      kind: 'strength',
      restSec: 20,
      exercises: [
        { animKey: 'chair_squat', name: 'ลุก-นั่งเก้าอี้ (Chair Squat)', mode: 'time', durationSec: 40, sets: 1, reps: '40 วิ', muscles: ['ต้นขาหน้า', 'สะโพก'], kneeSafe: 'เก้าอี้ช่วยจำกัดมุมงอเข่าปลอดภัยสูงสุด', breath: 'หายใจเข้าลง · เป่าออกขึ้น', mistake: 'ห้ามทิ้งก้นกระแทกเก้าอี้' },
        { animKey: 'wall_pushup', name: 'วิดพื้นกับผนัง (Wall Push-up)', mode: 'time', durationSec: 35, sets: 1, reps: '35 วิ', muscles: ['หน้าอก', 'ไหล่', 'หลังแขน'], kneeSafe: 'ไร้แรงกดข้อเข่าและข้อมือ', breath: 'หายใจเข้าโน้ม · เป่าออกดัน', mistake: 'ลำตัวตรงเป็นแผ่นไม้' },
        { animKey: 'glute_bridge', name: 'ยกสะโพก (Glute Bridge)', mode: 'time', durationSec: 40, sets: 1, reps: '40 วิ', muscles: ['สะโพก', 'หลังล่าง'], kneeSafe: 'สร้างกล้ามสะโพกพยุงหัวเข่า', breath: 'เป่าออกตอนยกขึ้น', mistake: 'บีบก้นค้าง 2 วินาที' },
        { animKey: 'dead_bug', name: 'Dead Bug (แกนกลาง)', mode: 'time', durationSec: 40, sets: 1, reps: '40 วิ', muscles: ['หน้าท้องชั้นลึก'], kneeSafe: 'ปลอดภัยต่อหลังล่างกว่าซิทอัพมาก', breath: 'เป่าลมออกยาวๆ ตอนเหยียดขา', mistake: 'กดหลังล่างแนบเสื่อตลอด' },
        { animKey: 'bent_row', name: 'ดึงเป้/ขวดน้ำ (Bent-over Row)', mode: 'time', durationSec: 40, sets: 1, reps: '40 วิ', muscles: ['หลังบน', 'สะบัก'], kneeSafe: 'มืออีกข้างยันโต๊ะพยุงตัว', breath: 'เป่าออกตอนดึงศอกขึ้น', mistake: 'อย่ากระชากด้วยไหล่' },
        { animKey: 'incline_plank', name: 'แพลงก์กับโต๊ะ (Incline Plank)', mode: 'time', durationSec: 35, sets: 1, reps: '35 วิ', muscles: ['แกนกลาง'], kneeSafe: 'ถนอมหลังล่างและข้อมือ', breath: 'หายใจปกติไม่กลั้น', mistake: 'อย่าให้สะโพกห้อย' },
      ],
    },
  };

  function injectStyles() {
    if (document.getElementById('wahid-guided-player-css')) return;
    const st = document.createElement('style');
    st.id = 'wahid-guided-player-css';
    st.textContent = `
      .wgp-overlay {
        position: fixed; inset: 0; z-index: 9990;
        display: flex; flex-direction: column;
        font-family: "Noto Sans Thai", system-ui, -apple-system, sans-serif;
        background: #F8FAFC; color: #0F172A;
        user-select: none; -webkit-user-select: none;
        padding-top: env(safe-area-inset-top);
        padding-bottom: env(safe-area-inset-bottom);
        transition: background 0.25s ease, color 0.25s ease;
      }
      .wgp-overlay.dark { background: #0B1220; color: #F1F5F9; }

      .wgp-prog-bar {
        display: flex; gap: 4px; padding: 10px 14px 4px;
      }
      .wgp-prog-seg {
        flex: 1; height: 4px; border-radius: 999px;
        background: rgba(15, 23, 42, 0.12); overflow: hidden;
      }
      .wgp-overlay.dark .wgp-prog-seg { background: rgba(255, 255, 255, 0.14); }
      .wgp-prog-seg > i {
        display: block; height: 100%; width: 0%; background: #00B894;
        transition: width 0.25s linear;
      }
      .wgp-prog-seg.done > i { width: 100%; }

      .wgp-stage-area {
        position: relative; flex: 1; min-height: 240px;
        display: flex; align-items: center; justify-content: center;
        padding: 4px 12px;
      }
      .wgp-stage-host {
        width: 100%; max-width: 560px; height: 100%; min-height: 230px; max-height: 400px;
      }

      .wgp-back {
        position: absolute; top: 8px; left: 14px; z-index: 5;
        width: 40px; height: 40px; border-radius: 50%; border: 0;
        background: rgba(15, 23, 42, 0.08); color: #334155;
        font-size: 20px; font-weight: 700; cursor: pointer;
        display: grid; place-items: center;
      }
      .wgp-overlay.dark .wgp-back { background: rgba(255, 255, 255, 0.12); color: #E2E8F0; }

      .wgp-tools {
        position: absolute; top: 8px; right: 14px; z-index: 5;
        display: flex; flex-direction: column; gap: 8px;
      }
      .wgp-tool-btn {
        width: 38px; height: 38px; border-radius: 50%; border: 0;
        background: rgba(15, 23, 42, 0.08); color: #475569;
        font-size: 13px; font-weight: 800; cursor: pointer;
        display: grid; place-items: center; transition: transform 0.12s, background 0.18s;
      }
      .wgp-tool-btn:active { transform: scale(0.92); }
      .wgp-tool-btn.on { background: rgba(0, 184, 148, 0.18); color: #009475; }
      .wgp-overlay.dark .wgp-tool-btn { background: rgba(255, 255, 255, 0.12); color: #CBD5E1; }
      .wgp-overlay.dark .wgp-tool-btn.on { background: rgba(16, 217, 152, 0.22); color: #6EE7B7; }

      .wgp-sheet-panel {
        background: #FFFFFF;
        border-radius: 28px 28px 0 0;
        box-shadow: 0 -8px 30px rgba(15, 23, 42, 0.06);
        padding: 20px 20px 18px;
        max-width: 600px; width: 100%; margin: 0 auto;
      }
      .wgp-overlay.dark .wgp-sheet-panel {
        background: #131D31;
        box-shadow: 0 -8px 30px rgba(0, 0, 0, 0.45);
      }

      .wgp-ex-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
      }
      .wgp-ex-name {
        font-size: 20px; font-weight: 800; line-height: 1.25;
        display: flex; align-items: center; gap: 6px;
      }
      .wgp-help-btn {
        width: 24px; height: 24px; border-radius: 50%;
        border: 1.5px solid rgba(100, 116, 139, 0.45);
        background: transparent; color: #64748B;
        font-size: 12px; font-weight: 800; cursor: pointer; flex: none;
      }
      .wgp-meta-pill {
        font-size: 11.5px; font-weight: 700; padding: 4px 10px; border-radius: 999px;
        background: rgba(0, 184, 148, 0.12); color: #009475; white-space: nowrap;
      }
      .wgp-overlay.dark .wgp-meta-pill { background: rgba(16, 217, 152, 0.16); color: #6EE7B7; }

      .wgp-timer {
        font-size: 62px; font-weight: 900; line-height: 1.05;
        letter-spacing: -0.02em; font-variant-numeric: tabular-nums;
        margin: 8px 0 18px;
      }
      .wgp-timer-sub {
        font-size: 13px; font-weight: 600; color: #64748B; margin-top: -12px; margin-bottom: 16px;
      }
      .wgp-overlay.dark .wgp-timer-sub { color: #94A3B8; }

      /* Full-width CTA button with live inner progress fill (signature Leap Fitness UX) */
      .wgp-main-cta {
        position: relative; width: 100%; height: 60px; border-radius: 16px;
        border: 0; overflow: hidden; cursor: pointer;
        background: #E2E8F0; color: #0F172A;
        font-size: 17px; font-weight: 800; font-family: inherit;
        display: flex; align-items: center; justify-content: center; gap: 8px;
        box-shadow: 0 6px 18px rgba(0, 184, 148, 0.22);
      }
      .wgp-overlay.dark .wgp-main-cta { background: #1E293B; color: #F8FAFC; }
      .wgp-main-cta-fill {
        position: absolute; left: 0; top: 0; bottom: 0; width: 0%;
        background: linear-gradient(90deg, #00B894, #00CEC9);
        transition: width 0.25s linear;
      }
      .wgp-main-cta-label {
        position: relative; z-index: 2; color: #0F172A;
        display: inline-flex; align-items: center; gap: 8px;
        text-shadow: 0 1px 0 rgba(255, 255, 255, 0.35);
      }
      .wgp-overlay.dark .wgp-main-cta-label { color: #FFFFFF; text-shadow: 0 1px 3px rgba(0,0,0,0.45); }
      .wgp-main-cta.solid { background: linear-gradient(90deg, #00B894, #00CEC9); }
      .wgp-main-cta.solid .wgp-main-cta-label { color: #FFFFFF; text-shadow: none; }

      .wgp-nav-row {
        display: flex; align-items: center; justify-content: space-between;
        margin-top: 14px; padding-top: 8px;
      }
      .wgp-nav-btn {
        flex: 1; background: none; border: 0; padding: 10px 8px;
        font-size: 14px; font-weight: 700; color: #64748B; cursor: pointer;
        font-family: inherit;
      }
      .wgp-nav-btn:disabled { opacity: 0.32; cursor: default; }
      .wgp-nav-sep { width: 1px; height: 22px; background: rgba(100, 116, 139, 0.22); }
      .wgp-overlay.dark .wgp-nav-btn { color: #CBD5E1; }

      /* Rest Screen */
      .wgp-rest-wrap {
        flex: 1; display: flex; flex-direction: column; align-items: center;
        justify-content: center; padding: 20px; text-align: center; gap: 14px;
      }
      .wgp-rest-badge {
        font-size: 13px; font-weight: 800; letter-spacing: 0.04em;
        padding: 5px 14px; border-radius: 999px;
        background: rgba(14, 165, 233, 0.14); color: #0284C7;
      }
      .wgp-overlay.dark .wgp-rest-badge { color: #7DD3FC; }
      .wgp-rest-next-card {
        width: 100%; max-width: 440px; border-radius: 20px; padding: 12px;
        background: #FFFFFF; border: 1px solid rgba(15, 23, 42, 0.08);
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06); text-align: left;
      }
      .wgp-overlay.dark .wgp-rest-next-card {
        background: #131D31; border-color: rgba(148, 163, 184, 0.16);
      }

      /* Info Modal inside player */
      .wgp-info-modal {
        position: absolute; inset: 0; z-index: 20;
        background: rgba(15, 23, 42, 0.52); display: flex; align-items: flex-end; justify-content: center;
      }
      .wgp-info-card {
        width: 100%; max-width: 560px; max-height: 78vh; overflow-y: auto;
        background: #FFFFFF; color: #0F172A; border-radius: 24px 24px 0 0;
        padding: 20px 20px calc(22px + env(safe-area-inset-bottom));
      }
      .wgp-overlay.dark .wgp-info-card { background: #131D31; color: #F1F5F9; }
      .wgp-info-row {
        padding: 10px 12px; border-radius: 12px; margin-bottom: 8px;
        background: rgba(15, 23, 42, 0.04); font-size: 13.5px; line-height: 1.55;
      }
      .wgp-overlay.dark .wgp-info-row { background: rgba(255, 255, 255, 0.06); }
    `;
    document.head.appendChild(st);
  }

  // Lightweight Web Audio Synthesizer (zero network needed)
  let _actx = null;
  function tone(freq = 660, dur = 0.09, vol = 0.14, type = 'sine') {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!_actx) _actx = new AC();
      if (_actx.state === 'suspended') _actx.resume();
      const o = _actx.createOscillator();
      const g = _actx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, _actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, _actx.currentTime + dur);
      o.connect(g); g.connect(_actx.destination);
      o.start(); o.stop(_actx.currentTime + dur);
    } catch (_) {}
  }

  function speakThai(text, enabled) {
    if (!enabled || !text || typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'th-TH';
      u.rate = 1.04;
      speechSynthesis.speak(u);
    } catch (_) {}
  }

  function fmtMmSs(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  // Convert any exercise item (from Phase 1-3 or Quick Program) into normalized player steps
  function normalizeQueue(exercises = [], defaultRestSec = 25) {
    const queue = [];
    for (const ex of exercises) {
      const repsStr = String(ex.reps || '10 ครั้ง');
      const isTime = ex.mode === 'time' || /วิ/.test(repsStr);
      const secMatch = repsStr.match(/(\d+)/);
      const numVal = secMatch ? Number(secMatch[1]) : 30;
      const durationSec = ex.durationSec || (isTime ? numVal : Math.max(24, numVal * 3));
      const sets = Math.max(1, Number(ex.sets) || 1);
      for (let s = 1; s <= sets; s++) {
        queue.push({
          ...ex,
          setNum: s,
          totalSets: sets,
          isTime,
          targetReps: isTime ? 0 : numVal,
          durationSec,
          restSec: Number(ex.restSec) || defaultRestSec,
        });
      }
    }
    return queue;
  }

  function launch(opts = {}) {
    injectStyles();
    const existing = document.getElementById('wahid-guided-player');
    if (existing) existing.remove();

    const queue = normalizeQueue(opts.exercises || [], opts.restSec || 25);
    if (!queue.length) return;

    const state = {
      title: opts.title || 'คลาสออกกำลังกาย',
      kind: opts.kind || 'strength',
      idx: Math.min(queue.length - 1, Math.max(0, Number(opts.startIdx) || 0)),
      phase: 'ready', // 'ready' | 'work' | 'rest' | 'done'
      paused: false,
      theme: localStorage.getItem('wgp_theme') || 'light',
      voiceOn: localStorage.getItem('wgp_voice') !== '0',
      beatOn: localStorage.getItem('wgp_beat') === '1',
      speedIdx: 1, // 1.0X
      liked: new Set(),
      remSec: 5,
      totalSec: 5,
      startedAt: Date.now(),
      completedSteps: 0,
      estKcal: 0,
      stageCtrl: null,
      tickTimer: null,
      beatTimer: null,
      lastSpokenSec: -1,
      exitArmedUntil: 0,
      lastTickAt: 0,
    };

    const root = document.createElement('div');
    root.id = 'wahid-guided-player';
    root.className = `wgp-overlay ${state.theme === 'dark' ? 'dark' : ''}`;
    document.body.appendChild(root);

    // Keep screen awake for the entire guided workout!
    window.WahidWakeLock?.acquire('guided_workout_player', 'คลาสออกกำลังกายเต็มจอ');

    function cleanupStage() {
      if (state.stageCtrl) {
        try { state.stageCtrl.cleanup(); } catch (_) {}
        state.stageCtrl = null;
      }
    }

    function stopTimers() {
      if (state.tickTimer) { clearInterval(state.tickTimer); state.tickTimer = null; }
      if (state.beatTimer) { clearInterval(state.beatTimer); state.beatTimer = null; }
    }

    function closePlayer(force = false) {
      // ไม่พึ่ง confirm() (บาง WebView ไม่มี dialog → คืน false จนออกไม่ได้) → แตะปุ่มออกซ้ำภายใน 3 วิแทน
      if (!force && state.phase !== 'done' && state.completedSteps > 0 && !(state.exitArmedUntil > Date.now())) {
        state.exitArmedUntil = Date.now() + 3000;
        const back = root.querySelector('#wgpBack');
        if (back) {
          back.textContent = 'แตะอีกครั้งเพื่อออก (ยังไม่บันทึก)';
          back.style.width = 'auto';
          back.style.padding = '0 12px';
          back.style.fontSize = '13px';
          setTimeout(() => { if (root.isConnected && state.exitArmedUntil <= Date.now()) render(); }, 3100);
        }
        return;
      }
      stopTimers();
      cleanupStage();
      try { speechSynthesis?.cancel?.(); } catch (_) {}
      window.WahidWakeLock?.release('guided_workout_player');
      root.remove();
    }

    function startBeatLoop() {
      if (state.beatTimer) clearInterval(state.beatTimer);
      if (!state.beatOn) return;
      const ms = Math.round(600 / SPEED_STEPS[state.speedIdx]);
      state.beatTimer = setInterval(() => {
        if (!state.paused && state.phase === 'work') tone(240, 0.04, 0.06, 'triangle');
      }, ms);
    }

    function enterPhase(phase, customSec = null) {
      state.phase = phase;
      state.paused = false;
      state.lastSpokenSec = -1;
      const cur = queue[state.idx];

      if (phase === 'ready') {
        state.totalSec = customSec || 5;
        state.remSec = state.totalSec;
        speakThai(`เตรียมตัว ท่า ${cur.name.replace(/\([^)]*\)/g, '')}`, state.voiceOn);
      } else if (phase === 'work') {
        state.totalSec = cur.durationSec;
        state.remSec = state.totalSec;
        tone(880, 0.16, 0.18, 'triangle');
        speakThai(`เริ่ม ${cur.name.replace(/\([^)]*\)/g, '')} ${cur.isTime ? `${cur.durationSec} วินาที` : `${cur.reps}`}`, state.voiceOn);
      } else if (phase === 'rest') {
        state.totalSec = Math.min(45, customSec || cur.restSec || 20);
        state.remSec = state.totalSec;
        tone(520, 0.14, 0.14);
        const nxt = queue[state.idx];
        speakThai(`พัก ${state.totalSec} วินาที ท่าต่อไป ${nxt ? nxt.name.replace(/\([^)]*\)/g, '') : ''}`, state.voiceOn);
      } else if (phase === 'done') {
        stopTimers();
        tone(660, 0.12, 0.16); setTimeout(() => tone(880, 0.14, 0.18), 130); setTimeout(() => tone(1046, 0.25, 0.2), 270);
        speakThai('ยอดเยี่ยมมาก จบคลาสออกกำลังกายครบแล้ว', state.voiceOn);
      }
      render();
      startBeatLoop();
    }

    function advanceStep(countAsDone = true) {
      const cur = queue[state.idx];
      if (countAsDone && cur) {
        state.completedSteps++;
        state.estKcal += Number(cur.kcalPerSet) || 14;
      }
      if (state.idx + 1 >= queue.length) {
        enterPhase('done');
      } else {
        state.idx++;
        enterPhase('rest', Math.min(30, cur?.restSec || 20));
      }
    }

    function ensureTickLoop() {
      if (state.tickTimer) clearInterval(state.tickTimer);
      state.lastTickAt = performance.now();
      state.tickTimer = setInterval(() => {
        // ใช้เวลาจริงที่ผ่านไป (แท็บถูกหน่วง timer ตอนจอดับ/สลับแอป เวลาจะไม่เพี้ยน) · จำกัด 1 วิ/tick กันข้ามท่ารวด
        const nowT = performance.now();
        const dt = Math.min(1, Math.max(0, (nowT - state.lastTickAt) / 1000));
        state.lastTickAt = nowT;
        if (state.paused || state.phase === 'done') return;
        const speedMul = state.phase === 'work' ? SPEED_STEPS[state.speedIdx] : 1;
        state.remSec -= dt * speedMul;
        const secCeil = Math.ceil(state.remSec);

        // 3-2-1 audio countdown cues
        if (secCeil <= 3 && secCeil >= 1 && secCeil !== state.lastSpokenSec) {
          state.lastSpokenSec = secCeil;
          tone(secCeil === 1 ? 880 : 620, 0.08, 0.15);
          if (state.voiceOn) speakThai(String(secCeil), true);
        }
        // Halfway motivation cue during work
        if (state.phase === 'work' && secCeil === Math.floor(state.totalSec / 2) && secCeil !== state.lastSpokenSec && state.totalSec >= 20) {
          state.lastSpokenSec = secCeil;
          speakThai('ครึ่งทางแล้ว สู้ต่อ', state.voiceOn);
        }

        if (state.remSec <= 0) {
          if (state.phase === 'ready' || state.phase === 'rest') {
            enterPhase('work');
          } else if (state.phase === 'work') {
            advanceStep(true);
          }
          return;
        }
        updateLiveTickDom();
      }, 200);
    }

    function updateLiveTickDom() {
      const pct = Math.min(100, Math.max(0, ((state.totalSec - state.remSec) / Math.max(1, state.totalSec)) * 100));
      const timerEl = root.querySelector('#wgpTimer');
      if (timerEl) timerEl.textContent = fmtMmSs(state.remSec);
      const fillEl = root.querySelector('#wgpCtaFill');
      if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
      const curSeg = root.querySelector(`.wgp-prog-seg[data-seg="${state.idx}"] > i`);
      if (curSeg && state.phase === 'work') curSeg.style.width = `${pct.toFixed(1)}%`;
      const repSub = root.querySelector('#wgpRepSub');
      const cur = queue[state.idx];
      if (repSub && cur && !cur.isTime && state.phase === 'work') {
        const repNow = Math.min(cur.targetReps, Math.max(1, Math.ceil((pct / 100) * cur.targetReps)));
        repSub.textContent = `จังหวะช่วยนับ: ครั้งที่ ${repNow} / ${cur.targetReps} · เซ็ต ${cur.setNum}/${cur.totalSets}`;
      }
    }

    function openInfoSheet(ex) {
      state.paused = true;
      state.stageCtrl?.setPaused(true);
      updatePauseBtnUi();
      const m = document.createElement('div');
      m.className = 'wgp-info-modal';
      m.innerHTML = `
        <div class="wgp-info-card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <b style="font-size:17px;">${ex.name}</b>
            <button type="button" id="wgpInfoClose" style="border:0;background:rgba(100,116,139,0.16);width:32px;height:32px;border-radius:50%;font-size:16px;cursor:pointer;color:inherit;">✕</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
            ${(ex.muscles || []).map((mu) => `<span class="wgp-meta-pill">💪 ${mu}</span>`).join('')}
          </div>
          <div class="wgp-info-row"><b>🦵 ถนอมข้อเข่า &amp; ท่าถูก:</b><br>${ex.kneeSafe || 'รักษาแกนกลางนิ่ง เคลื่อนไหวคุมจังหวะ'}</div>
          <div class="wgp-info-row"><b>🌬️ การหายใจ:</b><br>${ex.breath || 'หายใจเข้าตอนผ่อนแรง · เป่าออกตอนออกแรง'}</div>
          <div class="wgp-info-row"><b>⚠️ ข้อควรระวัง:</b><br>${ex.mistake || 'ไม่กลั้นหายใจและไม่กระชากข้อต่อ'}</div>
          <button type="button" id="wgpInfoResume" class="wgp-main-cta solid" style="margin-top:10px;height:52px;">
            <span class="wgp-main-cta-label">▶ กลับไปออกกำลังต่อ</span>
          </button>
        </div>`;
      const dismiss = () => {
        m.remove();
        state.paused = false;
        state.stageCtrl?.setPaused(false);
        updatePauseBtnUi();
      };
      m.addEventListener('click', (e) => { if (e.target === m) dismiss(); });
      m.querySelector('#wgpInfoClose').onclick = dismiss;
      m.querySelector('#wgpInfoResume').onclick = dismiss;
      root.appendChild(m);
    }

    function updatePauseBtnUi() {
      const lbl = root.querySelector('#wgpCtaLabel');
      if (lbl && state.phase === 'work') {
        lbl.innerHTML = state.paused ? '▶ ทำต่อ' : '⏸ หยุดชั่วคราว';
      }
    }

    function render() {
      cleanupStage();
      root.className = `wgp-overlay ${state.theme === 'dark' ? 'dark' : ''}`;
      const cur = queue[state.idx];

      const segHtml = `<div class="wgp-prog-bar">${queue.map((_, i) =>
        `<div class="wgp-prog-seg ${i < state.idx ? 'done' : ''}" data-seg="${i}"><i style="width:${i < state.idx ? 100 : 0}%"></i></div>`
      ).join('')}</div>`;

      // ── DONE SCREEN ──
      if (state.phase === 'done') {
        const mins = Math.max(1, Math.round((Date.now() - state.startedAt) / 60000));
        root.innerHTML = `${segHtml}
          <div class="wgp-rest-wrap">
            <div style="font-size:64px;">🏆</div>
            <div style="font-size:26px;font-weight:900;">จบคลาสเรียบร้อย!</div>
            <div style="font-size:14px;opacity:0.75;">${state.title}</div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;width:100%;max-width:420px;margin:8px 0;">
              <div class="wgp-rest-next-card" style="text-align:center;"><b style="font-size:22px;color:#00B894;">${state.completedSteps}</b><div style="font-size:11.5px;opacity:0.7;">เซ็ตที่ทำ</div></div>
              <div class="wgp-rest-next-card" style="text-align:center;"><b style="font-size:22px;color:#0EA5E9;">${mins} น.</b><div style="font-size:11.5px;opacity:0.7;">เวลาจริง</div></div>
              <div class="wgp-rest-next-card" style="text-align:center;"><b style="font-size:22px;color:#F59E0B;">~${Math.round(state.estKcal)}</b><div style="font-size:11.5px;opacity:0.7;">kcal</div></div>
            </div>
            <button type="button" id="wgpSaveFinish" class="wgp-main-cta solid" style="max-width:420px;" ${state.completedSteps ? '' : 'disabled'}>
              <span class="wgp-main-cta-label">${state.completedSteps ? '✅ บันทึกผลลงระบบสุขภาพ &amp; ปิด' : 'ข้ามทุกท่า — ไม่มีผลให้บันทึก'}</span>
            </button>
            <div id="wgpSaveErr" style="font-size:12.5px;color:#EF4444;min-height:16px;"></div>
            <button type="button" id="wgpCloseOnly" class="wgp-nav-btn">ปิดโดยไม่บันทึก</button>
          </div>`;
        root.querySelector('#wgpSaveFinish').onclick = async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          if (!state.completedSteps) return;
          try {
            const r = await fetch('/api/weight/workouts', {
              method: 'POST', credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ kind: state.kind, minutes: mins, kcal: Math.round(state.estKcal), note: `${state.title} (${state.completedSteps} เซ็ต)` }),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
          } catch (err) {
            // บันทึกไม่ติด → อย่าปิดทิ้ง ให้กดลองใหม่ได้ (ผลคลาสยังอยู่)
            btn.disabled = false;
            const el = root.querySelector('#wgpSaveErr');
            if (el) el.textContent = `❌ บันทึกไม่สำเร็จ (${err.message}) — ตรวจเน็ตแล้วกดอีกครั้ง`;
            return;
          }
          try { if (typeof opts.onComplete === 'function') opts.onComplete({ minutes: mins, steps: state.completedSteps, kcal: state.estKcal }); } catch (_) {}
          closePlayer(true);
        };
        root.querySelector('#wgpCloseOnly').onclick = () => closePlayer(true);
        return;
      }

      // ── REST SCREEN ──
      if (state.phase === 'rest') {
        root.innerHTML = `${segHtml}
          <div style="position:relative;padding:6px 14px;">
            <button type="button" class="wgp-back" id="wgpBack" style="position:static;">←</button>
          </div>
          <div class="wgp-rest-wrap">
            <span class="wgp-rest-badge">💧 พักหายใจ &amp; จิบน้ำ</span>
            <div class="wgp-timer" id="wgpTimer" style="margin:0;">${fmtMmSs(state.remSec)}</div>
            <div style="display:flex;gap:10px;width:100%;max-width:360px;">
              <button type="button" id="wgpAdd20" style="flex:1;height:48px;border-radius:14px;border:1.5px solid rgba(14,165,233,0.4);background:rgba(14,165,233,0.1);color:inherit;font-size:15px;font-weight:800;cursor:pointer;">+20 วิ</button>
              <button type="button" id="wgpSkipRest" class="wgp-main-cta solid" style="flex:1.4;height:48px;"><span class="wgp-main-cta-label">ข้ามพัก ▶</span></button>
            </div>
            <div class="wgp-rest-next-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span style="font-size:12px;font-weight:700;opacity:0.65;">ท่าต่อไป (${state.idx + 1}/${queue.length})</span>
                <span class="wgp-meta-pill">${cur.isTime ? `${cur.durationSec} วิ` : cur.reps}</span>
              </div>
              <div style="font-size:16px;font-weight:800;margin-bottom:8px;">${cur.name}</div>
              <div id="wgpRestPreview"></div>
            </div>
          </div>`;
        root.querySelector('#wgpBack').onclick = () => closePlayer(false);
        root.querySelector('#wgpAdd20').onclick = () => { state.remSec += 20; state.totalSec += 20; updateLiveTickDom(); };
        root.querySelector('#wgpSkipRest').onclick = () => enterPhase('work');
        if (window.WahidStudio2D) {
          state.stageCtrl = window.WahidStudio2D.mountStage(root.querySelector('#wgpRestPreview'), cur.animKey, {
            height: 155, theme: state.theme, speed: SPEED_STEPS[state.speedIdx], showBreathHud: false,
          });
        }
        return;
      }

      // ── READY / ACTIVE WORK SCREEN (Exact Leap Fitness Studio Layout) ──
      const isReady = state.phase === 'ready';
      const spd = SPEED_STEPS[state.speedIdx];
      const liked = state.liked.has(cur.animKey);
      root.innerHTML = `${segHtml}
        <div class="wgp-stage-area">
          <button type="button" class="wgp-back" id="wgpBack" aria-label="ออก">←</button>
          <div class="wgp-tools">
            <button type="button" class="wgp-tool-btn" id="wgpTheme" title="สลับสว่าง/มืด">${state.theme === 'dark' ? '☀️' : '🌙'}</button>
            <button type="button" class="wgp-tool-btn ${state.voiceOn ? 'on' : ''}" id="wgpVoice" title="เสียงโค้ช">${state.voiceOn ? '🔊' : '🔇'}</button>
            <button type="button" class="wgp-tool-btn ${state.beatOn ? 'on' : ''}" id="wgpBeat" title="จังหวะบีท">🎵</button>
            <button type="button" class="wgp-tool-btn ${liked ? 'on' : ''}" id="wgpLike" title="ชอบท่านี้">👍</button>
            <button type="button" class="wgp-tool-btn on" id="wgpSpeed" title="ความเร็ว">${spd === 1 ? '1.0X' : `${spd}X`}</button>
          </div>
          <div class="wgp-stage-host" id="wgpStageHost"></div>
        </div>

        <div class="wgp-sheet-panel">
          <div class="wgp-ex-head">
            <div class="wgp-ex-name">
              <span>${cur.name.replace(/\s*\([^)]*\)/g, '')}</span>
              <button type="button" class="wgp-help-btn" id="wgpHelp" title="ดูวิธีทำและข้อควรระวัง">?</button>
            </div>
            <span class="wgp-meta-pill">${isReady ? 'เตรียมตัว!' : `ท่า ${state.idx + 1}/${queue.length}`}</span>
          </div>
          <div class="wgp-timer" id="wgpTimer">${fmtMmSs(state.remSec)}</div>
          <div class="wgp-timer-sub" id="wgpRepSub">${isReady ? `เซ็ต ${cur.setNum}/${cur.totalSets} · ${cur.reps} — จัดท่าให้พร้อมเลย` : (cur.isTime ? `เซ็ต ${cur.setNum}/${cur.totalSets} · ทำต่อเนื่องคุมจังหวะ` : `จังหวะช่วยนับ: เป้า ${cur.reps} · เซ็ต ${cur.setNum}/${cur.totalSets}`)}</div>

          <button type="button" class="wgp-main-cta ${isReady ? 'solid' : ''}" id="wgpMainCta">
            <div class="wgp-main-cta-fill" id="wgpCtaFill"></div>
            <span class="wgp-main-cta-label" id="wgpCtaLabel">${isReady ? '▶ เริ่มเลยทันที' : '⏸ หยุดชั่วคราว'}</span>
          </button>

          <div class="wgp-nav-row">
            <button type="button" class="wgp-nav-btn" id="wgpPrev" ${state.idx === 0 ? 'disabled' : ''}>⏮ ก่อนหน้า</button>
            <div class="wgp-nav-sep"></div>
            <button type="button" class="wgp-nav-btn" id="wgpNext">ข้าม ⏭</button>
          </div>
        </div>`;

      // Mount crisp 2D Studio Animator
      const stageHost = root.querySelector('#wgpStageHost');
      if (window.WahidStudio2D && stageHost) {
        const h = Math.max(220, Math.min(360, window.innerHeight * 0.42));
        state.stageCtrl = window.WahidStudio2D.mountStage(stageHost, cur.animKey, {
          height: Math.round(h),
          theme: state.theme,
          speed: spd,
          radius: 20,
          showBreathHud: true,
        });
      }

      // Wire controls
      root.querySelector('#wgpBack').onclick = () => closePlayer(false);
      root.querySelector('#wgpHelp').onclick = () => openInfoSheet(cur);
      root.querySelector('#wgpTheme').onclick = () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem('wgp_theme', state.theme);
        root.className = `wgp-overlay ${state.theme === 'dark' ? 'dark' : ''}`;
        root.querySelector('#wgpTheme').textContent = state.theme === 'dark' ? '☀️' : '🌙';
        state.stageCtrl?.setTheme(state.theme);
      };
      root.querySelector('#wgpVoice').onclick = (e) => {
        state.voiceOn = !state.voiceOn;
        localStorage.setItem('wgp_voice', state.voiceOn ? '1' : '0');
        e.currentTarget.textContent = state.voiceOn ? '🔊' : '🔇';
        e.currentTarget.classList.toggle('on', state.voiceOn);
      };
      root.querySelector('#wgpBeat').onclick = (e) => {
        state.beatOn = !state.beatOn;
        localStorage.setItem('wgp_beat', state.beatOn ? '1' : '0');
        e.currentTarget.classList.toggle('on', state.beatOn);
        startBeatLoop();
      };
      root.querySelector('#wgpLike').onclick = (e) => {
        if (state.liked.has(cur.animKey)) state.liked.delete(cur.animKey);
        else state.liked.add(cur.animKey);
        e.currentTarget.classList.toggle('on', state.liked.has(cur.animKey));
        tone(740, 0.07, 0.12);
      };
      root.querySelector('#wgpSpeed').onclick = (e) => {
        state.speedIdx = (state.speedIdx + 1) % SPEED_STEPS.length;
        const ns = SPEED_STEPS[state.speedIdx];
        e.currentTarget.textContent = ns === 1 ? '1.0X' : `${ns}X`;
        state.stageCtrl?.setSpeed(ns);
        startBeatLoop();
      };
      root.querySelector('#wgpMainCta').onclick = () => {
        if (state.phase === 'ready') {
          enterPhase('work');
        } else {
          state.paused = !state.paused;
          state.stageCtrl?.setPaused(state.paused);
          updatePauseBtnUi();
        }
      };
      root.querySelector('#wgpPrev').onclick = () => {
        if (state.idx > 0) {
          state.idx--;
          enterPhase('work');
        }
      };
      root.querySelector('#wgpNext').onclick = () => advanceStep(false);
    }

    ensureTickLoop();
    enterPhase('ready', 5);
  }

  function launchQuickProgram(programId, onComplete) {
    const p = QUICK_PROGRAMS[programId];
    if (!p) return;
    launch({
      title: p.title,
      kind: p.kind,
      restSec: p.restSec,
      exercises: p.exercises,
      onComplete,
    });
  }

  global.WahidWorkoutPlayer = {
    launch,
    launchQuickProgram,
    QUICK_PROGRAMS,
  };
})(window);
