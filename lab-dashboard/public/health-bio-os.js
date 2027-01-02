/* health-bio-os.js — Wahid Bio-OS Unified Health, Weight & AI Behavioral Coach Controller */
(function () {
  'use strict';

  const isNative = Boolean(window.HomelabAndroid) || /HomelabAndroid/i.test(navigator.userAgent || '');
  if (isNative) document.documentElement.classList.add('is-native');

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('th-TH', { maximumFractionDigits: d, minimumFractionDigits: 0 }));

  function toast(msg, ms = 3400) {
    if (window.LabUX && typeof window.LabUX.toast === 'function') {
      window.LabUX.toast(msg, { duration: ms });
      return;
    }
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), ms);
  }

  async function api(url, opts = {}) {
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

  function relTime(ts) {
    if (!ts) return 'ยังไม่เคยซิงก์';
    const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (sec < 60) return `${sec} วิที่แล้ว`;
    if (sec < 3600) return `${Math.floor(sec / 60)} นาทีที่แล้ว`;
    if (sec < 86400) return `${Math.floor(sec / 3600)} ชม.ที่แล้ว`;
    return `${Math.floor(sec / 86400)} วันที่แล้ว`;
  }
  function fmtMin(m) {
    if (m == null || !isFinite(m)) return '—';
    const h = Math.floor(m / 60);
    const r = Math.round(m % 60);
    return h > 0 ? `${h} ชม. ${r} น.` : `${r} น.`;
  }
  function fmtTimeHM(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function bangkokDateStr(offsetDays = 0) {
    const d = new Date(Date.now() + 7 * 3600 * 1000 + offsetDays * 86400 * 1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  function shiftDateStr(ymd, deltaDays) {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return bangkokDateStr(deltaDays);
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  // ── App State ─────────────────────────────────────────────────────────────
  let DASH = null;
  let activeTab = 'command';
  let activePhaseView = 0;
  let selectedExIdx = 0;
  let bioTwinMode = '3d'; // '3d' | '2d'
  let studioMode = '2d_studio';  // '2d_studio' | '3d' | '2d'
  let studio2dStage = null;
  let bio3dStage = null;
  let studio3dStage = null;
  let workoutGameCtrl = null;
  let studioGameExKey = '';
  let bio3dSimRaf = null;
  let workoutPlayer = { active: false, exIdx: 0, setNum: 1, mode: 'work', timerSec: 0, interval: null, sound: true };
  let stopBreathingFn = null;
  let mealDraft = null;
  let autoRefreshTimer = null;
  let initialTabApplied = false;

  function openMyAvatarStudio() {
    if (!window.WahidGamify || !DASH) return;
    const p = DASH.weight?.progress || {};
    window.WahidGamify.openAvatarStudioModal({
      avatarProfile: DASH.avatar || {},
      currentKg: p.currentKg || 103.2,
      goalKg: p.goalKg || 80.0,
      startKg: p.startKg || 104.0,
      onUpdated: (newProf) => {
        if (DASH) DASH.avatar = newProf;
        if (bio3dStage) {
          bio3dStage.loadModel(newProf.glbUrl, newProf.isCustomGlb ? '🎭 3D ส่วนตัว' : '🧬 3D Bio-Twin');
          bio3dStage.applyDna(newProf.dna);
        }
        if (studio3dStage) {
          studio3dStage.loadModel(newProf.glbUrl);
          studio3dStage.applyDna(newProf.dna);
        }
        loadDashboard();
      },
    });
  }
  $('btn-open-avatar-studio')?.addEventListener('click', openMyAvatarStudio);

  window.addEventListener('wahid-avatar3d-ready', () => {
    if (!DASH) return;
    if (bioTwinMode === '3d' && !bio3dStage) renderBioTwinHero();
    if (studioMode === '3d' && activeTab === 'studio' && !studio3dStage) renderStudioTab();
  });

  function renderBioTwinHero() {
    const host = $('bio-twin-stage');
    if (!host || !DASH) return;
    const { weight: w, overview: ov, forensics: f, avatar: av } = DASH;
    const latestBody = (w.weightLogs || []).find((x) => x.body)?.body || null;
    const latestHr = ov?.today?.heartRate?.latest || latestBody?.heartRate || f?.sensors?.hrHistoricalAvg || 76;
    const currentKg = Number(w.progress.currentKg || 103.2);
    const goalKg = Number(w.progress.goalKg || 80.0);
    const startKg = Number(w.progress.startKg || Math.max(currentKg, 104));
    const heightCm = Number(w.settings.heightCm || 172);

    if (bio3dSimRaf) { cancelAnimationFrame(bio3dSimRaf); bio3dSimRaf = null; }

    if (bioTwinMode === '3d' && window.WahidAvatar3D) {
      const minSlider = Math.min(goalKg, currentKg - 1);
      const maxSlider = Math.max(currentKg, startKg);
      if (bio3dStage) { try { bio3dStage.cleanup(); } catch (_) {} bio3dStage = null; }
      host.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:20px;background:linear-gradient(155deg,rgba(12,18,29,0.96),rgba(10,24,32,0.92));border:1px solid rgba(16,217,152,0.28);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
            <div style="display:flex;gap:5px;">
              <button type="button" class="chip-btn active" data-bt-mode="3d" style="padding:4px 10px;font-size:11.5px;">🧬 3D ตัวผม</button>
              <button type="button" class="chip-btn" data-bt-mode="2d" style="padding:4px 10px;font-size:11.5px;">🫀 สแกน ECG</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${av?.futurePortraitUrl ? `<button type="button" class="chip-btn" id="bt-view-future" style="padding:4px 9px;font-size:11.5px;border-color:rgba(245,176,65,0.45);color:#FDE68A;">✨ ภาพร่าง ${goalKg} กก.</button>` : ''}
              <button type="button" class="chip-btn" id="bt-customize-3d" style="padding:4px 10px;font-size:11.5px;border-color:rgba(56,189,248,0.45);color:#BAE6FD;">📸 อัปโหลดรูป / ปรับ 3D</button>
            </div>
          </div>
          <div id="bio-twin-3d-canvas"></div>
          <div style="padding:10px 12px;border-radius:14px;background:rgba(7,12,22,0.72);border:1px solid rgba(148,163,184,0.14);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;margin-bottom:6px;">
              <span>จำลองสัดส่วน 3D: <strong id="bt3d-kg-val" style="color:#6EE7B7;font-size:13.5px;">${currentKg.toFixed(1)} กก.</strong> <span class="muted" id="bt3d-bmi-val">(BMI ${(currentKg / ((heightCm / 100) ** 2)).toFixed(1)})</span></span>
              <button type="button" class="btn btn--sm btn--primary" id="bt3d-play-sim" style="padding:4px 10px;min-height:28px;font-size:11.5px;">▶ จำลองสู่ ${goalKg} กก.</button>
            </div>
            <input type="range" id="bt3d-weight-slider" min="${minSlider}" max="${maxSlider}" step="0.5" value="${currentKg}" style="width:100%;accent-color:#10D998;cursor:pointer;">
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:4px;">
              <span style="color:#10D998;font-weight:700;">🏆 เป้า ${goalKg} กก.</span>
              <span id="bt3d-knee-val">ลดแรงกดเข่าได้อีก −${Math.round(Math.max(0, currentKg - goalKg) * 40) / 10} กก./ก้าว</span>
              <span>เริ่ม ${maxSlider.toFixed(1)} กก.</span>
            </div>
          </div>
        </div>`;

      bio3dStage = window.WahidAvatar3D.mountAvatarStage($('bio-twin-3d-canvas'), {
        glbUrl: av?.glbUrl,
        dna: av?.dna,
        currentKg,
        goalKg,
        startKg,
        height: 360,
        animKey: 'idle',
        badge: av?.isCustomGlb ? '🎭 3D ส่วนตัว (MPFB2)' : '🧬 3D Bio-Twin',
      });

      const slider = $('bt3d-weight-slider');
      const syncSlider = (kg) => {
        const bmi = kg / ((heightCm / 100) ** 2);
        const knee = Math.round(Math.max(0, startKg - kg) * 40) / 10;
        if ($('bt3d-kg-val')) $('bt3d-kg-val').textContent = `${kg.toFixed(1)} กก.`;
        if ($('bt3d-bmi-val')) $('bt3d-bmi-val').textContent = `(BMI ${bmi.toFixed(1)})`;
        if ($('bt3d-knee-val')) $('bt3d-knee-val').textContent = `เข่าเบาลง −${knee} กก./ก้าว`;
        bio3dStage?.setWeightKg(kg, goalKg, startKg);
      };
      slider?.addEventListener('input', () => syncSlider(Number(slider.value)));
      $('bt3d-play-sim')?.addEventListener('click', () => {
        if (bio3dSimRaf) { cancelAnimationFrame(bio3dSimRaf); bio3dSimRaf = null; }
        const from = Number(slider.value);
        const to = Math.abs(from - goalKg) < 0.8 ? currentKg : goalKg;
        const t0 = performance.now();
        const dur = 2400;
        if (window.WahidGamify) window.WahidGamify.playSfx('combo');
        const step = (now) => {
          const u = Math.min(1, (now - t0) / dur);
          const e = u * u * (3 - 2 * u);
          const kg = from + (to - from) * e;
          if (slider) slider.value = kg.toFixed(1);
          syncSlider(kg);
          if (u < 1) bio3dSimRaf = requestAnimationFrame(step);
          else {
            bio3dSimRaf = null;
            if (to <= goalKg + 0.5) bio3dStage?.triggerCelebration();
          }
        };
        bio3dSimRaf = requestAnimationFrame(step);
      });
      host.querySelectorAll('[data-bt-mode]').forEach((b) => b.addEventListener('click', () => {
        bioTwinMode = b.dataset.btMode;
        renderBioTwinHero();
      }));
      $('bt-customize-3d')?.addEventListener('click', openMyAvatarStudio);
      $('bt-view-future')?.addEventListener('click', openMyAvatarStudio);
      return;
    }

    // 2D Holographic ECG Scanner Mode (also clean fallback)
    if (bio3dStage) { try { bio3dStage.cleanup(); } catch (_) {} bio3dStage = null; }
    host.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;">
      <div style="display:flex;gap:5px;">
        <button type="button" class="chip-btn" data-bt-mode="3d" style="padding:4px 10px;font-size:11.5px;">🧬 3D ตัวผม</button>
        <button type="button" class="chip-btn active" data-bt-mode="2d" style="padding:4px 10px;font-size:11.5px;">🫀 สแกน ECG</button>
      </div>
      <button type="button" class="chip-btn" id="bt-customize-2d" style="padding:4px 10px;font-size:11.5px;border-color:rgba(56,189,248,0.45);color:#BAE6FD;">📸 อัปโหลดรูป / ปรับ 3D</button>
    </div><div id="bio-twin-2d-inner"></div>`;
    host.querySelectorAll('[data-bt-mode]').forEach((b) => b.addEventListener('click', () => {
      bioTwinMode = b.dataset.btMode;
      renderBioTwinHero();
    }));
    $('bt-customize-2d')?.addEventListener('click', openMyAvatarStudio);
    WahidBioAnim.renderBioTwin($('bio-twin-2d-inner'), {
      currentKg,
      startKg,
      goalKg,
      heightCm,
      fatPct: latestBody ? latestBody.fatPct : null,
      muscleKg: latestBody ? latestBody.muscleKg : null,
      visceralFat: latestBody ? latestBody.visceralFat : null,
      heartRate: latestHr,
      targetWeeklyKg: w.targets.expectedWeeklyKg,
      science: DASH.science || null,
      sleep: f.sleep || {},
    });
  }

  // ── Workspace Tab Switcher ────────────────────────────────────────────────
  function switchTab(tab) {
    const valid = ['command', 'studio', 'body', 'calls', 'settings', 'vault'];
    if (!valid.includes(tab)) tab = 'command';
    const prevTab = activeTab;
    activeTab = tab;
    document.querySelectorAll('[data-bio-tab]').forEach((b) => b.classList.toggle('active', b.dataset.bioTab === tab));
    document.querySelectorAll('[data-bio-pane]').forEach((p) => p.classList.toggle('active', p.dataset.bioPane === tab));
    history.replaceState(null, '', `#${tab}`);
    if (tab === 'studio') {
      window.WahidWakeLock?.acquire('desktop_studio_tab', 'สตูดิโอออกกำลังกาย');
      setTimeout(() => { if (DASH) renderStudioTab(false); }, 30);
    } else {
      window.WahidWakeLock?.release('desktop_studio_tab');
      if (!workoutGameCtrl?.isTimerRunning?.()) window.WahidWakeLock?.release('workout_game');
      if (workoutPlayer.mode !== 'rest') window.WahidWakeLock?.release('desktop_workout_player');
    }
    if (prevTab === 'vault' && tab !== 'vault') {
      stopPlayback();
    }
    if (tab === 'settings' && window.WahidSettingsStudio) {
      window.WahidSettingsStudio.load();
    }
    if (tab === 'vault' && travelMap) {
      setTimeout(() => { travelMap.invalidateSize(); fitMapToTravel(false); }, 80);
    }
  }
  document.querySelectorAll('[data-bio-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.bioTab)));
  $('btn-open-settings-top')?.addEventListener('click', () => switchTab('settings'));
  $('btn-open-adv-calls-settings')?.addEventListener('click', () => {
    if (window.WahidSettingsStudio) window.WahidSettingsStudio.openSection('calls');
    else switchTab('settings');
  });

  // ── WebAudio Soft Coaching Chime ──────────────────────────────────────────
  function beep(freq = 660, ms = 140, forceSound = false) {
    if (!forceSound && !workoutPlayer.sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.08, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + ms / 1000);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + ms / 1000 + 0.02);
      setTimeout(() => ac.close().catch(() => {}), ms + 80);
    } catch (_) {}
  }

  function applyUiPreferences(cs) {
    const up = (cs && cs.uiPreferences) || {};
    if (window.WahidBioAnim && typeof window.WahidBioAnim.setAnimationMode === 'function') {
      window.WahidBioAnim.setAnimationMode(up.animationMode || 'full');
    }
    workoutPlayer.sound = up.workoutSound !== false;
    const sec = up.autoRefreshSec === 0 ? 0 : Math.max(15, Number(up.autoRefreshSec) || 45);
    if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer = null; }
    if (sec > 0) {
      autoRefreshTimer = setInterval(() => {
        if (activeTab === 'settings' && window.WahidSettingsStudio?.isDirty?.()) return;
        loadDashboard();
      }, sec * 1000);
    }
    if (!initialTabApplied) {
      initialTabApplied = true;
      const hashTab = (location.hash || '').replace('#', '').trim();
      if (hashTab) switchTab(hashTab);
      else if (up.defaultTab && up.defaultTab !== 'command') switchTab(up.defaultTab);
    }
  }

  // ── Load Full Unified Bio-OS Dashboard ────────────────────────────────────
  async function loadDashboard() {
    try {
      DASH = await api('/api/health-ai/dashboard');
      if (!activePhaseView && DASH.exerciseGuides) activePhaseView = DASH.exerciseGuides.currentPhase || 1;
      applyUiPreferences(DASH.coachSettings);
      renderAll();
      if (activeTab === 'settings' && window.WahidSettingsStudio && !window.WahidSettingsStudio.isDirty()) {
        window.WahidSettingsStudio.load();
      }
    } catch (err) {
      toast('❌ โหลดข้อมูล Bio-OS ไม่สำเร็จ: ' + err.message);
      if ($('ai-headline')) {
        $('ai-headline').textContent = 'กำลังรอเซิร์ฟเวอร์อัปเดตเครื่องยนต์ Bio-OS AI รุ่นล่าสุด…';
      }
      if ($('ai-meta-line')) {
        $('ai-meta-line').innerHTML = `รายละเอียด: ${esc(err.message)} · <a href="/weight?view=mobile" style="color:#6EE7B7;font-weight:700;">สลับไปโหมดมือถือ (/weight)</a> หรือกดปุ่ม ↻ เพื่อลองใหม่`;
      }
      // Best-effort fallback for basic personal overview & weight summary
      try {
        const [ov, wt] = await Promise.all([
          api('/api/personal/overview').catch(() => null),
          api('/api/weight/today').catch(() => null),
        ]);
        if (wt && $('page-sub')) {
          $('page-sub').textContent = `น้ำหนัก ${wt.progress.currentKg} → ${wt.progress.goalKg} กก. · งบเหลือ ${fmt(Math.max(0, wt.remainingKcal))} kcal`;
        }
        if (ov) renderVaultTab(ov);
      } catch (_) {}
    }
  }

  function renderAll() {
    if (!DASH) return;
    renderTopbar();
    renderCommandTab();
    renderStudioTab();
    renderBodyTab();
    renderCallsTab();
    renderVaultTab(DASH.overview);
  }

  function renderTopbar() {
    const p = DASH.profile || {};
    const w = DASH.weight;
    const r = DASH.readiness;
    $('page-title').textContent = `Wahid Bio-OS · ${p.display_name || 'นายท่าน'}`;
    $('page-sub').textContent = `น้ำหนัก ${w.progress.currentKg} → ${w.progress.goalKg} กก. · ความพร้อม ${r.score}/100 (เกรด ${r.grade}) · งบเหลือ ${fmt(Math.max(0, w.remainingKcal))} kcal`;
    const badge = $('live-readiness-pill');
    if (badge) {
      badge.textContent = `🧬 Readiness ${r.score}/100 · เกรด ${r.grade}`;
      badge.className = 'pill ' + (r.status === 'optimal' ? 'pill--ok' : r.status === 'caution' ? 'pill--warn' : 'pill--coral');
    }
    const syncPill = $('last-health-sync');
    if (syncPill && DASH.overview && DASH.overview.counts) {
      syncPill.textContent = DASH.overview.counts.lastHealthSyncAt
        ? `ซิงก์นาฬิกา ${relTime(DASH.overview.counts.lastHealthSyncAt)}`
        : 'รอซิงก์ Health Connect';
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 1: COMMAND & AI COACH
  // ═══════════════════════════════════════════════════════════════════════════
  function renderCommandTab() {
    const { weight: w, forensics: f, readiness: r, risks, habits, aiAnalysis: ai, overview: ov } = DASH;
    const latestBody = (w.weightLogs || []).find((x) => x.body)?.body || null;
    const latestHr = ov?.today?.heartRate?.latest || latestBody?.heartRate || f.sensors.hrHistoricalAvg || 76;

    // 1. Wahid AI Orb
    WahidBioAnim.renderWahidOrb($('wahid-orb'), { status: r.status, thinking: false, size: 52 });

    // 1b. Interactive RPG Gamification Arena (Streak Flame + Level/XP + Visceral Boss HP + Daily Quests)
    if (window.WahidGamify && DASH.gamify && $('gamify-arena-host')) {
      window.WahidGamify.renderGamifyArena($('gamify-arena-host'), DASH.gamify, {
        onClaimed: () => {
          bio3dStage?.triggerCelebration();
          loadDashboard();
        },
      });
    }

    // 2. Bio-Twin 3D Personal Avatar OR Holographic ECG Scanner
    renderBioTwinHero();

    // 2b. Borderless Global Science Telemetry Rail
    renderScienceRail();

    // 2c. Behavioral Science Pro (Now Focus + Environment Architect + 66-Day Habit Automaticity)
    if (window.WahidBehaviorPro) {
      WahidBehaviorPro.renderNowFocus($('cmd-now-focus'), w, DASH, {
        sos: () => openCravingSos(),
        water500: () => addWaterMl(500),
        start_workout: () => launchDesktopGuidedClass(0),
        quick_burn: () => window.WahidWorkoutPlayer?.launchQuickProgram('fat_burn_7', () => loadDashboard()),
        log_meal: () => $('btn-open-meal-2')?.click(),
        photo_meal: () => $('btn-open-meal-2')?.click(),
      });
      WahidBehaviorPro.renderEnvironmentCard($('cmd-env-architect'));
      WahidBehaviorPro.renderHabit66Card($('cmd-habit-66'), w.progress, () => loadDashboard());
    }

    // 3. Readiness Score & 5 Sub-Bars
    const subLabels = [
      ['sleep', '🌙 การนอนหลับ', '#7C83FD'],
      ['circadian', '🕰️ เวลานอน (Circadian)', '#22D3EE'],
      ['nutrition', '🍽️ โภชนาการ & โปรตีน', '#14D498'],
      ['movement', '🚶 ก้าวเดิน & เวท', '#F5A623'],
      ['hydration', '💧 น้ำดื่ม & นิสัย', '#38BDF8'],
    ];
    $('readiness-score-num').textContent = String(r.score);
    $('readiness-grade').textContent = `เกรด ${r.grade}`;
    $('readiness-subbars').innerHTML = subLabels.map(([k, lbl, col]) => {
      const v = r.subScores[k] ?? 0;
      return `<div class="subbar-row">
        <div class="subbar-head"><span>${lbl}</span><b>${v}%</b></div>
        <div class="bar-track"><div class="bar-fill" style="width:${v}%;background:${col};"></div></div>
      </div>`;
    }).join('');

    // 4. AI Headline & Next-30-Min Mission
    $('ai-headline').textContent = ai.headline || 'กำลังวิเคราะห์พฤติกรรมสุขภาพของนายท่าน…';
    $('ai-meta-line').textContent = ai.isFallback
      ? 'วิเคราะห์ทันทีจากฐานข้อมูลจริง — กด "วิเคราะห์ลึกด้วย AI" เพื่อให้ Gemini 2.5 Flash ออกแผนเฉพาะวันนี้'
      : `วิเคราะห์โดย ${ai.model || 'Gemini AI'} · ${relTime(ai.ts)}`;
    const na = ai.nextActionNow || { title: 'ดื่มน้ำ 1 แก้ว', detail: '', durationMin: 5 };
    $('next-mission-box').innerHTML = `
      <div class="mission-eyebrow">🎯 ภารกิจสำคัญที่สุดใน ${na.durationMin || 15} นาทีนี้</div>
      <div class="mission-title">${esc(na.title)}</div>
      <div class="mission-desc">${esc(na.detail)}</div>
    `;

    // 5. Tough-Love Butler Warning
    $('ai-tough-love').innerHTML = `
      <div class="warn-head">🎩 คำตักเตือนจากพ่อบ้านวาฮิด</div>
      <div class="warn-body">${esc(ai.toughLoveWarning || '')}</div>
    `;

    // 6. Behavioral Risk Radar Strip
    $('risk-radar-grid').innerHTML = (risks || []).map((rk) => {
      const cls = rk.severity === 'critical' ? 'risk-crit' : rk.severity === 'warn' ? 'risk-warn' : rk.severity === 'ok' ? 'risk-ok' : 'risk-info';
      return `<div class="risk-card ${cls}">
        <div class="risk-top"><span class="risk-ico">${rk.icon}</span><b>${esc(rk.title)}</b></div>
        <div class="risk-metric">${esc(rk.metric)}</div>
        <div class="risk-why">${esc(rk.why)}</div>
        <button type="button" class="btn btn--sm" data-risk-action="${esc(rk.actionType)}">${esc(rk.actionLabel)}</button>
      </div>`;
    }).join('');
    $('risk-radar-grid').querySelectorAll('[data-risk-action]').forEach((btn) => {
      btn.addEventListener('click', () => handleAction(btn.dataset.riskAction));
    });

    // 7. Calorie Orbital Ring + Macros + Today's Meals
    const over = w.eaten.kcal > w.targets.kcal;
    const pct = Math.min(1, w.eaten.kcal / Math.max(1, w.targets.kcal));
    const rad = 52, circ = 2 * Math.PI * rad;
    $('cmd-kcal-ring').innerHTML = `
      <svg width="128" height="128" viewBox="0 0 128 128">
        <circle cx="64" cy="64" r="${rad}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="11"/>
        <circle cx="64" cy="64" r="${rad}" fill="none" stroke="${over ? '#F2546B' : '#14D498'}" stroke-width="11" stroke-linecap="round"
          transform="rotate(-90 64 64)" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${(circ * (1 - pct)).toFixed(1)}" style="transition:stroke-dashoffset .5s ease;"/>
        <text x="64" y="60" text-anchor="middle" font-size="22" font-weight="800" fill="${over ? '#F2546B' : '#F1EFEA'}">${fmt(Math.abs(w.remainingKcal))}</text>
        <text x="64" y="76" text-anchor="middle" font-size="10.5" fill="#8E9BAE">${over ? 'kcal เกินเป้า' : 'kcal เหลือ'}</text>
        <text x="64" y="91" text-anchor="middle" font-size="9.5" fill="#64748B">${fmt(w.eaten.kcal)}/${fmt(w.targets.kcal)}</text>
      </svg>`;
    const macroBar = (lbl, val, tgt, col) => `
      <div class="subbar-row">
        <div class="subbar-head"><span>${lbl}</span><b>${fmt(val)} / ${fmt(tgt)} ก.</b></div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, (val / Math.max(1, tgt)) * 100)}%;background:${col};"></div></div>
      </div>`;
    $('cmd-macros').innerHTML =
      macroBar('🥩 โปรตีน', w.eaten.protein, w.targets.protein, '#14D498') +
      macroBar('🍚 คาร์บ', w.eaten.carb, w.targets.carb, '#F5A623') +
      macroBar('🧈 ไขมัน', w.eaten.fat, w.targets.fat, '#7C83FD');

    // 7b. Quick Frequent Meals (1-Tap Re-log) + Today's Meals (with Photo Thumbnail & Delete)
    const freqBox = $('cmd-frequent-meals');
    if (freqBox) {
      const freqs = w.frequent || [];
      freqBox.innerHTML = freqs.length
        ? `<span class="muted" style="font-size:11.5px;align-self:center;">⚡ กินบ่อย:</span>` + freqs.slice(0, 6).map((fm, i) =>
            `<button type="button" class="chip-btn" data-relog-idx="${i}" style="font-size:11.5px;padding:4px 9px;">${esc(fm.title)} · ${fmt(fm.kcal)}</button>`
          ).join('')
        : '';
      freqBox.querySelectorAll('[data-relog-idx]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const fm = freqs[Number(btn.dataset.relogIdx)];
          if (!fm) return;
          try {
            await api('/api/weight/meals', {
              method: 'POST',
              body: { title: fm.title, items: fm.items || [{ name: fm.title, kcal: fm.kcal, protein: fm.protein, carb: fm.carb, fat: fm.fat }], source: 'frequent' },
            });
            toast(`⚡ บันทึก "${fm.title}" ซ้ำแล้วครับ!`);
            loadDashboard();
          } catch (err) { toast('❌ ' + err.message); }
        });
      });
    }

    $('cmd-meals-list').innerHTML = w.meals.length
      ? w.meals.map((m) => {
          const portionLine = (m.items || []).slice(0, 3).map((it) => `${it.name}${it.portion ? ` (${it.portion})` : ''}`).join(' · ');
          return `<div class="mini-meal" style="align-items:center;gap:10px;">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;">
            ${m.photoUrl
              ? `<a href="${esc(m.photoUrl)}" target="_blank" rel="noopener" title="เปิดรูปอาหารขนาดเต็ม" style="flex:none;"><img src="${esc(m.photoUrl)}" alt="" loading="lazy" style="width:42px;height:42px;border-radius:9px;object-fit:cover;border:1px solid var(--border);display:block;"></a>`
              : `<span style="width:36px;height:36px;border-radius:9px;background:var(--surface-2);display:grid;place-items:center;font-size:17px;flex:none;">${m.icon}</span>`}
            <div style="min-width:0;flex:1;">
              <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(m.title)}</div>
              <small class="muted">${esc(m.mealTh || '')} ${m.time} · P${fmt(m.protein)} C${fmt(m.carb)} F${fmt(m.fat)}</small>
              ${portionLine ? `<div class="muted" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;">${esc(portionLine)}</div>` : ''}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex:none;">
            <b style="color:var(--jade);font-size:13px;">${fmt(m.kcal)} kcal</b>
            <button type="button" class="btn btn--sm btn--ghost" data-edit-meal="${m.id}" title="แก้ไขมื้อนี้" style="padding:3px 7px;color:#7DD3FC;">แก้</button>
            <button type="button" class="btn btn--sm btn--ghost" data-del-meal="${m.id}" title="ลบมื้อนี้" style="padding:3px 7px;color:#FDA4AF;">ลบ</button>
          </div>
        </div>`;
        }).join('')
      : '<div class="muted" style="font-size:12px;">ยังไม่มีบันทึกอาหารวันนี้ — กด "📸 ถ่ายรูปอาหาร" หรือ "⌨️ พิมพ์เมนู" ได้เลยครับ</div>';
    $('cmd-meals-list').querySelectorAll('[data-edit-meal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const meal = (w.meals || []).find((x) => String(x.id) === String(btn.dataset.editMeal));
        if (meal) openEditMealModal(meal);
      });
    });
    $('cmd-meals-list').querySelectorAll('[data-del-meal]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('ต้องการลบรายการอาหารมื้อนี้ใช่ไหมครับ?')) return;
        try {
          await api(`/api/weight/meals/${btn.dataset.delMeal}`, { method: 'DELETE' });
          toast('🗑️ ลบมื้ออาหารแล้วครับ');
          loadDashboard();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });

    // 7c. Live IF Fasting Timer & 7-Day Weekly Progress Report
    renderFastingCard();
    renderWeeklyReportCard();

    // 8. Animated Liquid Hydration Glass (2D Spring-Wave Fluid Physics)
    WahidBioAnim.renderLiquidWater($('cmd-water-vessel'), { ml: w.water, targetMl: w.targets.waterMl });
    $('cmd-water-label').textContent = `${fmt(w.water)} / ${fmt(w.targets.waterMl)} มล.`;

    // 8b. Natural GLP-1 4-Step Pre-Meal Protocol
    const glpSteps = DASH.science?.glp1?.preMealProtocol || [];
    if ($('glp1-protocol-list')) {
      $('glp1-protocol-list').innerHTML = glpSteps.map((s) => `
        <div class="glp-step-row ${s.done ? 'done' : ''}">
          <div class="glp-badge">${s.done ? '✓' : s.step}</div>
          <div>
            <div style="font-size:13px;font-weight:700;color:var(--ink);">${esc(s.title)}</div>
            <div class="muted" style="font-size:11.5px;margin-top:2px;">${esc(s.science)}</div>
          </div>
        </div>`).join('');
    }

    // 9. Circadian Sleep vs Hormone Curves Dial
    WahidBioAnim.renderCircadianDial($('circadian-dial-box'), f.sleep, DASH.science?.circadian || null);

    // 9b. Science Pillars Knowledge Strip
    const pillars = DASH.science?.pillars || [];
    if ($('science-pillars-grid')) {
      $('science-pillars-grid').innerHTML = pillars.map((pl) => `
        <div class="pillar-card">
          <div class="pillar-badge">${esc(pl.badge)}</div>
          <div class="pillar-title">${esc(pl.title)}</div>
          <div class="pillar-body">${esc(pl.finding)}</div>
        </div>`).join('');
    }

    // 10. Root Causes + Halal Meal Recommendations from AI
    $('ai-root-causes').innerHTML = (ai.rootCauses || []).map((rc) => `
      <div class="cause-row">
        <div class="cause-title">🔍 ${esc(rc.title)}</div>
        <div class="cause-ev">${esc(rc.evidence)}</div>
        <div class="cause-fix">👉 ${esc(rc.fix)}</div>
      </div>`).join('') || '<div class="muted">กดวิเคราะห์ด้วย AI เพื่อดูรายละเอียดเชิงลึกครับ</div>';

    $('ai-halal-plan').innerHTML = (ai.mealPlanToday || []).map((mp) => `
      <div class="meal-rec-card">
        <div class="meal-rec-top"><b>${esc(mp.slot)}</b><span class="pill pill--ok">${fmt(mp.kcal)} kcal · โปรตีน ${fmt(mp.protein)} ก.</span></div>
        <div class="meal-rec-name">${esc(mp.menu)}</div>
        <div class="muted" style="font-size:11.5px;">${esc(mp.why)}</div>
      </div>`).join('');

    // 11. Habit Contracts
    renderHabitsList(habits);

    // 12. Coach Chat History
    renderChatMessages(DASH.chatHistory || []);
  }

  function renderHabitsList(habits = []) {
    const doneCnt = habits.filter((h) => h.doneToday).length;
    $('habits-summary-pill').textContent = `${doneCnt} / ${habits.length} สำเร็จวันนี้`;
    $('habits-list').innerHTML = habits.map((h) => `
      <div class="habit-row ${h.doneToday ? 'done' : ''}">
        <button type="button" class="habit-check" data-toggle-habit="${h.id}" aria-label="ทำสำเร็จ">${h.doneToday ? '✓' : ''}</button>
        <div class="habit-body">
          <div class="habit-title">${esc(h.icon)} ${esc(h.title)} ${h.streak > 0 ? `<span class="pill pill--ok">🔥 ${h.streak} วัน</span>` : ''}</div>
          ${h.replacement ? `<div class="habit-sub"><b>วิธีแทนที่:</b> ${esc(h.replacement)}</div>` : ''}
        </div>
        <span class="muted" style="font-size:11px;white-space:nowrap;">+${h.points} แต้ม</span>
      </div>`).join('');
    $('habits-list').querySelectorAll('[data-toggle-habit]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const out = await api('/api/health-ai/habits/toggle', { method: 'POST', body: { habitId: Number(b.dataset.toggleHabit) } });
          if (out.done && window.WahidGamify) {
            window.WahidGamify.playSfx('combo');
            window.WahidGamify.haptic(20);
            window.WahidGamify.floatPopup(b, '+20 XP · ⚔️ −50 DMG!', '#10D998');
            bio3dStage?.triggerCelebration();
          }
          toast(out.done ? `✅ เยี่ยมมากครับ! ทำนิสัย "${out.title}" สำเร็จแล้ว` : `↩ ยกเลิกติ๊ก "${out.title}"`);
          loadDashboard();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });
  }

  function renderChatMessages(msgs = []) {
    const box = $('coach-chat-log');
    if (!box) return;
    if (!msgs.length) {
      box.innerHTML = `<div class="chat-msg assistant"><b>🎩 วาฮิด:</b> สวัสดีครับนายท่าน ถามบ่าวได้เลยครับ เช่น "มื้อเย็นนี้กินอะไรดีให้ไม่เกินงบ?", "ทำไมน้ำหนักยังนิ่ง?", หรือ "คืนนี้จัดเวลานอนยังไงดี?"</div>`;
      return;
    }
    box.innerHTML = msgs.map((m) => `
      <div class="chat-msg ${m.role === 'user' ? 'user' : 'assistant'}">
        <b>${m.role === 'user' ? '👤 นายท่าน' : '🎩 วาฮิด'}</b> <small class="muted">${esc(m.time || '')}</small>
        <div style="margin-top:3px;white-space:pre-wrap;">${esc(m.content)}</div>
      </div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 2: ANIMATED EXERCISE STUDIO & ACTIVITY
  // ═══════════════════════════════════════════════════════════════════════════
  function launchDesktopGuidedClass(startIdx = 0) {
    if (!window.WahidWorkoutPlayer || !DASH) return;
    const list = (DASH.exerciseGuides?.all || []).filter((x) => x.phase === activePhaseView);
    if (!list.length) {
      window.WahidWorkoutPlayer.launchQuickProgram('knee_safe_10', () => loadDashboard());
      return;
    }
    window.WahidWorkoutPlayer.launch({
      title: `🏋️ เวท Phase ${activePhaseView} · สตูดิโอ 2D`,
      kind: 'strength',
      exercises: list,
      startIdx,
      onComplete: () => { toast('🏆 บันทึกคลาสออกกำลังกายเรียบร้อย!'); loadDashboard(); },
    });
  }

  function renderStudioTab(forceGameRemount = false) {
    const { weight: w, exerciseGuides: eg, overview: ov } = DASH;
    const phases = [
      { id: 1, label: 'Phase 1 · วางฐาน (สัปดาห์ 1–4)' },
      { id: 2, label: 'Phase 2 · เพิ่มปริมาณ (สัปดาห์ 5–8)' },
      { id: 3, label: 'Phase 3 · ความแข็งแรง (สัปดาห์ 9–12)' },
    ];
    $('studio-phase-pills').innerHTML = phases.map((p) =>
      `<button type="button" class="chip-btn ${activePhaseView === p.id ? 'active' : ''}" data-pick-phase="${p.id}">${p.label}${eg.currentPhase === p.id ? ' ★' : ''}</button>`
    ).join('');
    $('studio-phase-pills').querySelectorAll('[data-pick-phase]').forEach((b) => {
      b.addEventListener('click', () => {
        activePhaseView = Number(b.dataset.pickPhase);
        selectedExIdx = 0;
        stopWorkoutTimer();
        renderStudioTab(true);
      });
    });

    const list = (eg.all || []).filter((x) => x.phase === activePhaseView);
    if (!list.length) return;
    if (selectedExIdx >= list.length) selectedExIdx = 0;
    const cur = list[selectedExIdx];

    // Hero Animated Exercise Stage: 2D Studio Pro (default) OR 3D Avatar OR 2D Biomechanics
    const heroBox = $('studio-hero-anim');
    const av = DASH.avatar || {};
    const prog = w.progress || {};
    if (studio3dStage && studioMode !== '3d') { try { studio3dStage.cleanup(); } catch (_) {} studio3dStage = null; }
    if (studio2dStage && studioMode !== '2d_studio') { try { studio2dStage.cleanup(); } catch (_) {} studio2dStage = null; }

    const modeBarHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button type="button" class="chip-btn ${studioMode === '2d_studio' ? 'active' : ''}" data-st-mode="2d_studio" style="padding:4px 10px;font-size:11.5px;">🎨 2D สตูดิโอ (แนะนำ)</button>
          <button type="button" class="chip-btn ${studioMode === '3d' ? 'active' : ''}" data-st-mode="3d" style="padding:4px 10px;font-size:11.5px;">🧬 อวาตาร์ 3D</button>
          <button type="button" class="chip-btn ${studioMode === '2d' ? 'active' : ''}" data-st-mode="2d" style="padding:4px 10px;font-size:11.5px;">📐 ชีวกลศาสตร์</button>
        </div>
        <button type="button" class="chip-btn" id="st-fullscreen-play" style="padding:4px 10px;font-size:11.5px;border-color:rgba(16,217,152,0.5);color:#6EE7B7;">▶️ เล่นเต็มจอ</button>
      </div>`;

    const bindModeButtons = () => {
      heroBox.querySelectorAll('[data-st-mode]').forEach((b) => b.addEventListener('click', () => {
        studioMode = b.dataset.stMode;
        if (studio3dStage) { try { studio3dStage.cleanup(); } catch (_) {} studio3dStage = null; }
        if (studio2dStage) { try { studio2dStage.cleanup(); } catch (_) {} studio2dStage = null; }
        renderStudioTab();
      }));
      heroBox.querySelector('#st-fullscreen-play')?.addEventListener('click', () => launchDesktopGuidedClass(selectedExIdx));
    };

    if (studioMode === '2d_studio' && window.WahidStudio2D && heroBox) {
      if (!heroBox.querySelector('#studio-2d-pro-host')) {
        heroBox.innerHTML = `${modeBarHtml}<div id="studio-2d-pro-host"></div>`;
        bindModeButtons();
        studio2dStage = window.WahidStudio2D.mountStage($('studio-2d-pro-host'), cur.animKey, {
          height: 330,
          theme: 'light',
          badge: `ท่าที่ ${selectedExIdx + 1}/${list.length} · ${cur.sets}×${cur.reps}`,
        });
      } else {
        studio2dStage?.setExercise(cur.animKey, `ท่าที่ ${selectedExIdx + 1}/${list.length} · ${cur.sets}×${cur.reps}`);
      }
    } else if (studioMode === '3d' && window.WahidAvatar3D && heroBox) {
      if (!heroBox.querySelector('#studio-3d-host')) {
        heroBox.innerHTML = `${modeBarHtml}<div id="studio-3d-host"></div>`;
        bindModeButtons();
        studio3dStage = window.WahidAvatar3D.mountAvatarStage($('studio-3d-host'), {
          glbUrl: av.glbUrl,
          dna: av.dna,
          currentKg: prog.currentKg || 103.2,
          goalKg: prog.goalKg || 80.0,
          startKg: prog.startKg || 104.0,
          height: 360,
          animKey: cur.animKey,
          badge: `ท่าที่ ${selectedExIdx + 1}/${list.length} · ${cur.sets}×${cur.reps}`,
        });
      } else {
        studio3dStage?.setExercise(cur.animKey, `ท่าที่ ${selectedExIdx + 1}/${list.length} · ${cur.sets}×${cur.reps}`);
      }
    } else if (heroBox) {
      heroBox.innerHTML = `${modeBarHtml}<div id="studio-2d-inner"></div>`;
      bindModeButtons();
      if (WahidBioAnim.mountExerciseStage) {
        WahidBioAnim.mountExerciseStage($('studio-2d-inner'), cur.animKey, {
          badge: `ท่าที่ ${selectedExIdx + 1}/${list.length} · ${cur.sets} เซ็ต × ${cur.reps}`,
          tempo: cur.tempo,
          interactive: true,
          showBreathHud: true,
        });
      }
    }

    // Wire Fullscreen Guided Player header buttons (idempotent)
    if ($('btn-launch-guided-studio') && !$('btn-launch-guided-studio')._bound) {
      $('btn-launch-guided-studio')._bound = true;
      $('btn-launch-guided-studio').addEventListener('click', () => launchDesktopGuidedClass(0));
      $('btn-launch-fatburn-studio')?.addEventListener('click', () => window.WahidWorkoutPlayer?.launchQuickProgram('fat_burn_7', () => loadDashboard()));
      $('btn-launch-kneesafe-studio')?.addEventListener('click', () => window.WahidWorkoutPlayer?.launchQuickProgram('knee_safe_10', () => loadDashboard()));
    }

    // Mount Interactive Guided Workout Game Console right beside the 3D Avatar!
    // Preserve active rep/rest countdown across 45s auto-refresh if user stays on the same exercise
    const keepRunningGame = !forceGameRemount && workoutGameCtrl && studioGameExKey === cur.animKey && workoutGameCtrl.isActive?.();
    if (!keepRunningGame) {
      if (workoutGameCtrl) { try { workoutGameCtrl.destroy(); } catch (_) {} workoutGameCtrl = null; }
      studioGameExKey = cur.animKey;
      if (window.WahidGamify && $('studio-workout-game-host')) {
        workoutGameCtrl = window.WahidGamify.mountWorkoutGameBar($('studio-workout-game-host'), {
          exercise: cur,
          onCelebrate: () => studio3dStage?.triggerCelebration(),
          onSetCompleted: (j) => {
            if (DASH && j.gamify) DASH.gamify = j.gamify;
            if ($('gamify-arena-host') && j.gamify) window.WahidGamify.renderGamifyArena($('gamify-arena-host'), j.gamify);
          },
          onWaterSip: () => loadDashboard(),
          onExerciseCompleted: () => {
            toast(`🏆 จบท่า "${cur.name}" ครบทุกเซ็ตแล้วครับ! ไปท่าถัดไปได้เลย`);
          },
        });
      }
    }
    $('studio-hero-info').innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <h3 style="margin:0;font-size:17px;color:var(--ink);">${esc(cur.name)}</h3>
        <span class="pill pill--ok">🔥 ~${cur.kcalPerSet * cur.sets} kcal</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0;">
        ${(cur.muscles || []).map((m) => `<span class="pill pill--cyan">💪 ${esc(m)}</span>`).join('')}
      </div>
      <div class="studio-cues">
        <div><b>🦵 ความปลอดภัยข้อเข่า:</b> ${esc(cur.kneeSafe)}</div>
        <div><b>🌬️ การหายใจ:</b> ${esc(cur.breath)}</div>
        <div><b>⚠️ ข้อควรระวัง:</b> ${esc(cur.mistake)}</div>
      </div>`;

    updateWorkoutPlayerHud(cur, list);

    // Exercise Selector Cards with Mini Live Animations
    $('studio-ex-grid').innerHTML = list.map((ex, i) => `
      <div class="ex-tile ${i === selectedExIdx ? 'active' : ''}" data-select-ex="${i}">
        ${WahidBioAnim.renderExerciseSvg(ex.animKey, { badge: `${i + 1}. ${ex.sets}×${ex.reps}` })}
        <div class="ex-tile-title">${esc(ex.name)}</div>
        <div class="muted" style="font-size:11px;">${esc(ex.tempo)}</div>
      </div>`).join('');
    $('studio-ex-grid').querySelectorAll('[data-select-ex]').forEach((card) => {
      card.addEventListener('click', () => {
        selectedExIdx = Number(card.dataset.selectEx);
        workoutPlayer.exIdx = selectedExIdx;
        workoutPlayer.setNum = 1;
        renderStudioTab(true);
      });
    });

    // Walking Stride & 7-day Watch Charts
    const stepPct = Math.min(100, Math.round((w.steps / Math.max(1, w.stepGoal)) * 100));
    $('studio-steps-val').textContent = `${fmt(w.steps)} / ${fmt(w.stepGoal)} ก้าว (${stepPct}%)`;
    $('studio-steps-bar').style.width = `${stepPct}%`;
    const need = Math.max(0, w.stepGoal - w.steps);
    const sSync = w.stepsSync || DASH.overview?.today?.stepsSync || null;
    const syncHint = sSync && sSync.lastStepSampleTs
      ? ` · ก้าวล่าสุด ${relTime(sSync.lastStepSampleTs)}${sSync.truncatedSyncSuspected ? ' ⚠️ แอปมือถือรุ่นเก่ายังไม่ซิงก์วันนี้' : ''}`
      : '';
    $('studio-steps-sub').textContent = need > 0
      ? `ขาดอีก ${fmt(need)} ก้าว ≈ เดินเร็ว ${Math.ceil(need / 110)} นาที · เฉลี่ย 7 วัน ${fmt(DASH.forensics.movement.recent7dAvgSteps)} ก้าว${syncHint}`
      : `🎉 ถึงเป้าก้าวเดินวันนี้แล้วครับ!${syncHint}`;

    // Zone 2 Consensus & NEAT Deficit Card
    const z2 = DASH.science?.zone2Neat;
    if ($('studio-zone2-card') && z2) {
      $('studio-zone2-card').innerHTML = `
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <b>❤️ เป้า Zone 2: <span style="color:#6EE7B7;">${esc(z2.zone2BpmRange)}</span></b>
          <span class="pill ${z2.muscleProtection.status === 'optimal' ? 'pill--ok' : 'pill--warn'}">${esc(z2.muscleProtection.label)}</span>
        </div>
        <div class="muted" style="margin-bottom:5px;">🗣️ <b>Talk Test (VT1):</b> ${esc(z2.talkTestCue)}</div>
        ${z2.hiddenNeatLossKcalDay > 0 ? `<div style="color:#FDE68A;">📉 <b>NEAT ที่หายไปจากก้าวที่ลดลง:</b> −${fmt(z2.hiddenNeatLossKcalDay)} kcal/วัน (−${fmt(z2.hiddenNeatLossKcalWeek)} kcal/สัปดาห์)</div>` : `<div style="color:#6EE7B7;">🔥 พลังงานก้าวเดินวันนี้ ~${fmt(z2.todayStepKcal)} / ${fmt(z2.goalStepKcal)} kcal</div>`}
      `;
    }

    const trends = (ov && ov.trends7d) || [];
    const maxS = Math.max(w.stepGoal || 8000, ...trends.map((x) => x.steps || 0), 1000);
    $('studio-steps-chart').innerHTML = trends.map((x) => {
      const h = Math.max(6, Math.round(((x.steps || 0) / maxS) * 100));
      return `<div class="chart-col"><div class="chart-num">${x.steps >= 1000 ? (x.steps / 1000).toFixed(1) + 'k' : (x.steps || 0)}</div>
        <div class="chart-bar" style="height:${h}%;background:linear-gradient(180deg,#14D498,#0891B2);"></div>
        <div class="chart-day">${x.date.slice(5)}</div></div>`;
    }).join('');

    // Today's Logged Workouts with Delete
    const woBox = $('studio-workouts-today');
    if (woBox) {
      const KIND = { strength: '🏋️ เวท', walk: '🚶 เดิน', cardio: '🚴 คาร์ดิโอ', sport: '⚽ กีฬา', other: '✨ อื่นๆ' };
      const listWo = w.workouts || [];
      woBox.innerHTML = listWo.length
        ? listWo.map((wo) => `<div class="mini-meal">
            <span><b>${KIND[wo.kind] || esc(wo.kind)}</b> ${wo.minutes ? `${fmt(wo.minutes)} นาที` : ''} ${wo.note ? `<small class="muted">· ${esc(wo.note)}</small>` : ''}</span>
            <button type="button" class="btn btn--sm btn--ghost" data-del-wo="${wo.id}" style="padding:3px 8px;color:#FDA4AF;">ลบ</button>
          </div>`).join('')
        : '<div class="muted" style="font-size:12px;">ยังไม่มีการบันทึกออกกำลังกายวันนี้ครับ</div>';
      woBox.querySelectorAll('[data-del-wo]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('ต้องการลบรายการออกกำลังกายนี้ใช่ไหมครับ?')) return;
          try {
            await api(`/api/weight/workouts/${btn.dataset.delWo}`, { method: 'DELETE' });
            toast('🗑️ ลบรายการออกกำลังกายแล้วครับ');
            loadDashboard();
          } catch (err) { toast('❌ ' + err.message); }
        });
      });
    }
  }

  // ── Live Intermittent Fasting Timer Card + 7-Day Weekly Report ────────────
  let fastingTickTimer = null;
  function fmtHms(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }
  function renderFastingCard() {
    const body = $('cmd-fasting-body');
    const pill = $('fast-status-pill');
    if (!body || !DASH) return;
    const f = DASH.fasting || {};
    const active = !!f.active;
    const targetHours = Number(f.targetHours) || 16;
    const targetSec = Math.round(targetHours * 3600);
    const presets = f.presets || [
      { hours: 12, label: '12:12' },
      { hours: 14, label: '14:10' },
      { hours: 16, label: '16:8' },
      { hours: 18, label: '18:6' },
      { hours: 13.5, label: '🌙 ซุนนะฮ์' },
    ];
    if (pill) {
      pill.textContent = active ? (f.targetReached ? '🎉 ครบเป้าแล้ว!' : `กำลังอด · ${f.pct || 0}%`) : 'ช่วงรับประทาน';
      pill.className = 'pill ' + (active ? (f.targetReached ? 'pill--ok' : 'pill--cyan') : 'pill--indigo');
    }
    const rad = 46, circ = 2 * Math.PI * rad;
    const pct = Math.min(100, f.pct || 0);
    const ph = f.phase || { icon: '🥗', title: 'ช่วงรับประทาน', desc: '', color: '#38BDF8' };
    body.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
        <svg width="112" height="112" viewBox="0 0 112 112" style="flex:none;">
          <circle cx="56" cy="56" r="${rad}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="10"/>
          <circle id="fast-ring-arc" cx="56" cy="56" r="${rad}" fill="none" stroke="${esc(ph.color || '#10D998')}" stroke-width="10" stroke-linecap="round"
            transform="rotate(-90 56 56)" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${(circ * (1 - pct / 100)).toFixed(1)}" style="transition:stroke-dashoffset .5s ease;"/>
          <text id="fast-clock-text" x="56" y="54" text-anchor="middle" font-size="16" font-weight="800" fill="#F1EFEA">${active ? fmtHms(f.elapsedSec) : `${targetHours}:00:00`}</text>
          <text id="fast-sub-text" x="56" y="70" text-anchor="middle" font-size="10" fill="#8E9BAE">${active ? (f.targetReached ? 'เกินเป้า 🎉' : `เหลือ ${fmtHms(f.remainingSec)}`) : `เป้า ${targetHours} ชม.`}</text>
        </svg>
        <div style="flex:1;min-width:190px;">
          <div style="font-weight:700;font-size:13.5px;color:${esc(ph.color || '#6EE7B7')};">${ph.icon} ${esc(ph.title)}</div>
          <div class="muted" style="font-size:12px;line-height:1.5;margin:4px 0 8px;">${esc(ph.desc || '')}</div>
          ${active && f.startedAt ? `<div style="font-size:11.5px;color:var(--ink-soft);margin-bottom:8px;">เริ่ม: <b>${fmtTimeHM(f.startedAt)} น.</b> · ครบเป้า: <b>${fmtTimeHM(f.endsAt)} น.</b></div>` : ''}
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:9px;">
            ${presets.map((pr) => `<button type="button" class="chip-btn ${Number(pr.hours) === targetHours ? 'active' : ''}" data-fast-preset="${pr.hours}" style="padding:3px 9px;font-size:11px;">${esc(pr.label.replace(/^IF\s+/, '').split(' ·')[0])}</button>`).join('')}
          </div>
          <div style="display:flex;gap:7px;flex-wrap:wrap;">
            ${active
              ? `<button type="button" class="btn btn--primary btn--sm" id="btn-fast-stop">✅ จบการอด (บันทึก)</button>
                 <button type="button" class="btn btn--ghost btn--sm" id="btn-fast-cancel">✕ ยกเลิก</button>`
              : `<button type="button" class="btn btn--primary btn--sm" id="btn-fast-start">▶️ เริ่มจับเวลา ${esc(f.label || `IF ${targetHours}`)}</button>`}
          </div>
        </div>
      </div>
      ${(f.history || []).length ? `<div class="muted" style="font-size:11.5px;margin-top:10px;padding-top:8px;border-top:1px solid var(--border);">🏆 จบรอบสำเร็จ <b>${f.completedCount || 0}</b> ครั้ง · ล่าสุด: ${esc(f.history[0].date)} (${f.history[0].actualHours} ชม. ${f.history[0].completed ? '✅' : '⚠️'})</div>` : ''}
    `;
    body.querySelectorAll('[data-fast-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const out = await api('/api/health-ai/fasting', { method: 'POST', body: { action: 'target', targetHours: Number(btn.dataset.fastPreset) } });
          DASH.fasting = out.fasting;
          renderFastingCard();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });
    $('btn-fast-start')?.addEventListener('click', async () => {
      try {
        const out = await api('/api/health-ai/fasting', { method: 'POST', body: { action: 'start', targetHours } });
        DASH.fasting = out.fasting;
        toast('⏳ เริ่มจับเวลาอดอาหารแล้ว ซิงก์กับมือถืออัตโนมัติครับ!');
        renderFastingCard();
      } catch (err) { toast('❌ ' + err.message); }
    });
    $('btn-fast-stop')?.addEventListener('click', async () => {
      try {
        const out = await api('/api/health-ai/fasting', { method: 'POST', body: { action: 'stop' } });
        DASH.fasting = out.fasting;
        toast('✅ จบรอบอดอาหารและบันทึกเรียบร้อยแล้วครับ!');
        loadDashboard();
      } catch (err) { toast('❌ ' + err.message); }
    });
    $('btn-fast-cancel')?.addEventListener('click', async () => {
      if (!confirm('ยกเลิกการจับเวลารอบนี้โดยไม่บันทึกใช่ไหมครับ?')) return;
      try {
        const out = await api('/api/health-ai/fasting', { method: 'POST', body: { action: 'cancel' } });
        DASH.fasting = out.fasting;
        renderFastingCard();
      } catch (err) { toast('❌ ' + err.message); }
    });

    if (fastingTickTimer) clearInterval(fastingTickTimer);
    if (active && f.startedAt) {
      fastingTickTimer = setInterval(() => {
        if (!DASH?.fasting?.active) { clearInterval(fastingTickTimer); return; }
        const elap = Math.max(0, Math.floor((Date.now() - DASH.fasting.startedAt) / 1000));
        const rem = Math.max(0, targetSec - elap);
        const p2 = Math.min(100, (elap / Math.max(1, targetSec)) * 100);
        const arc = $('fast-ring-arc'), ck = $('fast-clock-text'), sb = $('fast-sub-text');
        if (ck) ck.textContent = fmtHms(elap);
        if (sb) sb.textContent = elap >= targetSec ? 'เกินเป้า 🎉' : `เหลือ ${fmtHms(rem)}`;
        if (arc) arc.setAttribute('stroke-dashoffset', (circ * (1 - p2 / 100)).toFixed(1));
      }, 1000);
    }
  }

  function renderWeeklyReportCard() {
    const body = $('cmd-weekly-body');
    const pill = $('weekly-range-pill');
    if (!body || !DASH) return;
    const wr = DASH.weeklyReport;
    if (!wr) { body.innerHTML = '<div class="muted">ยังไม่มีข้อมูลสรุปสัปดาห์ครับ</div>'; return; }
    if (pill) pill.textContent = `${wr.from.slice(5)} → ${wr.to.slice(5)}`;
    const deltaText = wr.trendDeltaKg == null ? 'รอชั่งเพิ่ม' : `${wr.trendDeltaKg > 0 ? '+' : ''}${wr.trendDeltaKg} กก.`;
    const deltaColor = wr.trendDeltaKg == null ? '#94A3B8' : wr.trendDeltaKg <= 0 ? '#10D998' : '#F2546B';
    const tile = (ico, lbl, val, sub, col) => `
      <div style="padding:10px 11px;border-radius:11px;background:var(--surface-2);border:1px solid var(--border);">
        <div class="muted" style="font-size:11px;">${ico} ${lbl}</div>
        <div style="font-size:17px;font-weight:800;color:${col || 'var(--ink)'};margin:2px 0;">${val}</div>
        <div class="muted" style="font-size:10.5px;">${sub}</div>
      </div>`;
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
        ${tile('📸', 'วันบันทึกอาหาร', `${wr.loggedDays}/7`, '≥2 มื้อ/วัน', wr.loggedDays >= 5 ? '#10D998' : '#F5A623')}
        ${tile('🔥', 'เฉลี่ย kcal/วัน', wr.avgKcal ? fmt(wr.avgKcal) : '—', `เป้า ${fmt(wr.targetKcal)}`, wr.avgKcal && wr.avgKcal <= wr.targetKcal + 100 ? '#10D998' : '#F5A623')}
        ${tile('⚖️', 'เปลี่ยน 7 วัน', deltaText, `แนวโน้ม ${wr.currentKg ?? '—'} กก.`, deltaColor)}
        ${tile('🎯', 'วันคุมแคลสำเร็จ', `${wr.onTargetDays}/7`, 'ไม่เกินเป้า +100', wr.onTargetDays >= 4 ? '#10D998' : '#94A3B8')}
        ${tile('🥩', 'วันโปรตีนถึง', `${wr.proteinDays}/7`, '≥85% ของเป้า', wr.proteinDays >= 4 ? '#38BDF8' : '#94A3B8')}
        ${tile('🚶', 'ก้าวเฉลี่ย/วัน', fmt(wr.avgSteps), `ออกกำลัง ${wr.workouts} ครั้ง`, wr.avgSteps >= 6000 ? '#10D998' : '#F5A623')}
      </div>
      <div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:10px;">
        <a class="btn btn--sm btn--ghost" href="/api/health-ai/export/csv?kind=weights" download>📥 Export น้ำหนัก CSV</a>
        <a class="btn btn--sm btn--ghost" href="/api/health-ai/export/csv?kind=meals" download>📥 Export อาหาร CSV</a>
        <button type="button" class="btn btn--sm" id="btn-cmd-print-report">🖨️ รายงานพบแพทย์</button>
      </div>
    `;
    $('btn-cmd-print-report')?.addEventListener('click', openClinicalPrintReport);
  }

  async function openClinicalPrintReport() {
    try {
      const r = await api('/api/health-ai/export/summary');
      const a = r.anthropometrics || {};
      const bm = a.bodyMetrics || {};
      const mm = r.metabolicModel || {};
      const wr = r.weeklyReport || {};
      const sl = r.sleep7d || {};
      const mv = r.movement7d || {};
      const w = window.open('', '_blank', 'width=860,height=920');
      if (!w) { toast('⚠️ กรุณาอนุญาต Pop-up เพื่อพิมพ์รายงานครับ'); return; }
      w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>รายงานสุขภาพ ${esc(r.date)}</title>
        <style>body{font-family:'Sarabun','Noto Sans Thai',sans-serif;color:#111827;padding:28px;max-width:780px;margin:auto;line-height:1.55}
        h1{margin:0 0 4px;font-size:22px;color:#065f46}h2{font-size:15px;margin:18px 0 8px;border-bottom:2px solid #d1fae5;padding-bottom:4px;color:#047857}
        .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.box{border:1px solid #d1d5db;border-radius:8px;padding:10px;background:#f9fafb}
        .box b{display:block;font-size:18px;color:#111827}.box small{color:#6b7280}ul{margin:6px 0;padding-left:20px}
        @media print{.noprint{display:none}}</style></head><body>
        <div class="noprint" style="text-align:right;margin-bottom:10px"><button onclick="window.print()" style="padding:8px 16px;font-size:14px;cursor:pointer">🖨️ พิมพ์ / บันทึกเป็น PDF</button></div>
        <h1>รายงานสรุปสุขภาพประจำตัว — Wahid Bio-OS</h1>
        <div>ชื่อ: <b>${esc(r.patient.name)}</b> · หมู่เลือด: <b>${esc(r.patient.bloodType)}</b> · ส่วนสูง: <b>${r.patient.heightCm} ซม.</b> · วันที่รายงาน: <b>${esc(r.date)}</b></div>
        <h2>1. สัดส่วนร่างกาย &amp; องค์ประกอบ</h2>
        <div class="grid">
          <div class="box"><small>น้ำหนักปัจจุบัน / เป้าหมาย</small><b>${a.currentKg ?? '—'} → ${a.goalKg ?? '—'} กก.</b><small>ลดแล้ว ${a.lostKg ?? 0} กก.</small></div>
          <div class="box"><small>ดัชนีมวลกาย (BMI)</small><b>${a.bmi ?? '—'}</b><small>${esc(a.bmiClass || '')}</small></div>
          <div class="box"><small>รอบเอว / WHtR</small><b>${bm.hasWaist ? `${bm.latestWaistCm} ซม. (${bm.whtr})` : 'ยังไม่บันทึก'}</b><small>เป้า &lt; ${bm.targetWaistCm ?? '—'} ซม.</small></div>
        </div>
        <h2>2. แบบจำลองเผาผลาญ (Hall / NIDDK) &amp; โภชนาการ 7 วัน</h2>
        <div class="grid">
          <div class="box"><small>TDEE บำรุงปัจจุบัน</small><b>${mm.effectiveTdeeNow ?? '—'} kcal</b><small>เป้ากิน ${mm.targetKcal ?? '—'} kcal</small></div>
          <div class="box"><small>เฉลี่ย 7 วัน (${wr.loggedDays ?? 0}/7 วัน)</small><b>${wr.avgKcal ?? '—'} kcal</b><small>คุมเป้า ${wr.onTargetDays ?? 0} วัน · โปรตีนถึง ${wr.proteinDays ?? 0} วัน</small></div>
          <div class="box"><small>ความพร้อม (Readiness)</small><b>${r.readiness?.score ?? '—'}/100 (${r.readiness?.grade ?? '—'})</b><small>แนวโน้ม 7 วัน: ${wr.trendDeltaKg ?? '—'} กก.</small></div>
        </div>
        <h2>3. การนอนหลับ &amp; การเคลื่อนไหว 7 วัน</h2>
        <div class="grid">
          <div class="box"><small>เวลานอนเฉลี่ย</small><b>${sl.avgMainSleepMin ? (sl.avgMainSleepMin / 60).toFixed(1) + ' ชม.' : '—'}</b><small>เข้านอนเฉลี่ย ${sl.avgBedtimeHm || '—'} น.</small></div>
          <div class="box"><small>หนี้การนอน / Ghrelin</small><b>${sl.sleepDebtHours7d ?? 0} ชม.</b><small>ความเสี่ยงหิวพุ่ง +${sl.ghrelinRiskPct ?? 0}%</small></div>
          <div class="box"><small>ก้าวเดินเฉลี่ย 7 วัน</small><b>${mv.avgSteps7d ?? 0} ก้าว</b><small>ออกกำลังกาย ${mv.workouts7d ?? 0} ครั้ง</small></div>
        </div>
        <h2>4. ความเสี่ยงพฤติกรรมที่ตรวจพบ</h2>
        <ul>${(r.topRisks || []).map((x) => `<li><b>${esc(x.title)}</b> (${esc(x.metric)}) — ${esc(x.why)}</li>`).join('') || '<li>ไม่มีความเสี่ยงสำคัญ</li>'}</ul>
        <p style="margin-top:24px;color:#6b7280;font-size:12px;">สร้างอัตโนมัติโดยระบบ Wahid Bio-OS v4.0 · ข้อมูลเพื่อประกอบการปรึกษาแพทย์ ไม่ใช่การวินิจฉัยโรคโดยตรง</p>
      </body></html>`);
      w.document.close();
    } catch (err) { toast('❌ เปิดรายงานไม่สำเร็จ: ' + err.message); }
  }
  window.WahidBioPrintReport = openClinicalPrintReport;

  function updateWorkoutPlayerHud(cur, list) {
    const st = $('player-status-text');
    const tm = $('player-timer-num');
    if (!st || !tm) return;
    if (!workoutPlayer.active) {
      st.textContent = `พร้อมเริ่ม: เซ็ต ${workoutPlayer.setNum}/${cur.sets} · พักระหว่างเซ็ต ${cur.restSec} วิ`;
      tm.textContent = `${cur.restSec}s`;
    } else if (workoutPlayer.mode === 'rest') {
      st.textContent = `😮‍💨 พักหายใจ — เตรียมเซ็ตถัดไป (${cur.name})`;
      tm.textContent = `${workoutPlayer.timerSec}s`;
    } else {
      st.textContent = `🔥 กำลังฝึกเซ็ต ${workoutPlayer.setNum}/${cur.sets} — ทำตามจังหวะแอนิเมชัน`;
      tm.textContent = `เซ็ต ${workoutPlayer.setNum}/${cur.sets}`;
    }
  }

  function stopWorkoutTimer() {
    if (workoutPlayer.interval) clearInterval(workoutPlayer.interval);
    workoutPlayer.interval = null;
    workoutPlayer.active = false;
    workoutPlayer.mode = 'work';
    window.WahidWakeLock?.release('desktop_workout_player');
  }

  $('btn-player-start')?.addEventListener('click', () => {
    const list = (DASH?.exerciseGuides?.all || []).filter((x) => x.phase === activePhaseView);
    const cur = list[selectedExIdx];
    if (!cur) return;
    workoutPlayer.active = true;
    workoutPlayer.mode = 'work';
    window.WahidWakeLock?.acquire('desktop_workout_player', 'จับเวลาออกกำลังกาย');
    beep(740, 140);
    updateWorkoutPlayerHud(cur, list);
    toast(`🔥 เริ่มเซ็ตที่ ${workoutPlayer.setNum}: ${cur.name}`);
  });

  $('btn-player-rest')?.addEventListener('click', () => {
    const list = (DASH?.exerciseGuides?.all || []).filter((x) => x.phase === activePhaseView);
    const cur = list[selectedExIdx];
    if (!cur) return;
    stopWorkoutTimer();
    workoutPlayer.active = true;
    workoutPlayer.mode = 'rest';
    workoutPlayer.timerSec = cur.restSec || 60;
    window.WahidWakeLock?.acquire('desktop_workout_player', 'นับถอยหลังพักเซ็ต');
    beep(520, 120);
    updateWorkoutPlayerHud(cur, list);
    workoutPlayer.interval = setInterval(() => {
      workoutPlayer.timerSec -= 1;
      if (workoutPlayer.timerSec <= 3 && workoutPlayer.timerSec > 0) beep(620, 90);
      if (workoutPlayer.timerSec <= 0) {
        stopWorkoutTimer();
        beep(880, 260);
        if (workoutPlayer.setNum < cur.sets) {
          workoutPlayer.setNum += 1;
          toast(`🔔 หมดเวลาพัก! เริ่มเซ็ตที่ ${workoutPlayer.setNum}/${cur.sets} ได้เลยครับ`);
        } else if (selectedExIdx + 1 < list.length) {
          selectedExIdx += 1;
          workoutPlayer.setNum = 1;
          toast(`✅ ครบทุกเซ็ต! ไปท่าถัดไป: ${list[selectedExIdx].name}`);
          renderStudioTab(true);
          return;
        } else {
          toast('🏆 ครบทุกท่าแล้วครับ! กดปุ่มบันทึกเวทได้เลย');
        }
      }
      updateWorkoutPlayerHud(cur, list);
    }, 1000);
  });

  $('btn-player-next')?.addEventListener('click', () => {
    const list = (DASH?.exerciseGuides?.all || []).filter((x) => x.phase === activePhaseView);
    if (!list.length) return;
    stopWorkoutTimer();
    selectedExIdx = (selectedExIdx + 1) % list.length;
    workoutPlayer.setNum = 1;
    renderStudioTab(true);
  });

  $('btn-log-strength-done')?.addEventListener('click', async () => {
    try {
      await api('/api/weight/workouts', { method: 'POST', body: { kind: 'strength', minutes: 25, note: `Phase ${activePhaseView} Animated Studio` } });
      beep(880, 200);
      toast('🏆 บันทึกการฝึกเวทวันนี้เรียบร้อย (+20 แต้ม) ยอดเยี่ยมมากครับนายท่าน!');
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  $('btn-log-walk-done')?.addEventListener('click', async () => {
    const mins = Number($('walk-mins-input')?.value || 20);
    try {
      await api('/api/weight/workouts', { method: 'POST', body: { kind: 'walk', minutes: mins, note: 'เดินเร็วเผาผลาญไขมัน' } });
      toast(`🚶 บันทึกการเดิน ${mins} นาทีเรียบร้อยแล้วครับ!`);
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 3: BODY & XIAOMI S400 SCALE LAB
  // ═══════════════════════════════════════════════════════════════════════════
  function renderBodyTab() {
    const { weight: w, trajectory: tr } = DASH;
    const hm = DASH.science?.hallModel || null;
    const p = w.progress;
    WahidBioAnim.renderJourneyTrack($('journey-track-stage'), {
      startKg: p.startKg, currentKg: p.currentKg, goalKg: p.goalKg,
    });
    if (hm && hm.kneeRelief) {
      if ($('body-knee-pill')) $('body-knee-pill').textContent = `เข่าเบาลงสูงสุด −${hm.kneeRelief.totalAtGoalPerStepKg} กก./ก้าว`;
      if ($('body-knee-note')) $('body-knee-note').textContent = `🦵 ${hm.kneeRelief.summary}`;
    }

    // S400 BLE Status (PC Bridge + Mobile Scanner)
    const ble = (w.scale && w.scale.ble) || {};
    const pcRec = (ble.receivers || []).find((r) => r.host && r.host.toLowerCase() !== 'android') || null;
    const ps = ble.phoneScanner || null;
    const pcOnline = pcRec ? pcRec.online : ble.bridgeOnline;
    const pcDegraded = pcRec ? pcRec.degraded : ble.bridgeDegraded;
    const phoneScanning = !!(ps && !ps.legacyApp && ps.scanning);
    const anyOnline = !!(pcOnline || phoneScanning);
    const pillCls = (anyOnline && !pcDegraded) ? 'pill--ok' : 'pill--warn';
    const pillTxt = pcDegraded ? '● ตัวรับ PC ค้าง' : anyOnline ? '● พร้อมรับค่าน้ำหนัก' : '● ตัวรับออฟไลน์';
    const phoneTxt = ps
      ? (ps.legacyApp
        ? `📱 มือถือ v${esc(ps.appVersion || '?')}: ควรอัปเดตเป็น v1.11.2 (แก้สแกน BLE หลับ)`
        : `📱 มือถือ (${esc(ps.scanMode || 'balanced')}): ${ps.scanning ? '● กำลังสแกน' : !ps.permissionGranted ? '⚠️ ขาดสิทธิ์ BLE' : '● หยุดสแกน'}${ps.lastSeenAt ? ` · พบล่าสุด ${relTime(ps.lastSeenAt)}${ps.lastRssi != null ? ` (${ps.lastRssi} dBm)` : ''}` : ''}`)
      : '';
    $('s400-status-box').innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <b>⚖️ เครื่องชั่งอัจฉริยะ Xiaomi S400 (BLE Bridge)</b>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="pill ${pillCls}">${pillTxt}</span>
          <button type="button" class="btn btn--sm" id="btn-s400-boost">⚡ เร่งสแกนบนมือถือ (60 วิ)</button>
        </div>
      </div>
      <div class="muted" style="margin-top:6px;font-size:12px;">
        ${ble.lastWeight ? `ล่าสุดจากเครื่องชั่ง: <b style="color:var(--ink);">${ble.lastWeight.kg} กก.</b> (${relTime(ble.lastWeight.ts)})` : 'ขึ้นชั่งเท้าเปล่าให้ค่าไหลเข้าอัตโนมัติ (ปิดแอป Xiaomi Home ไว้ระหว่างชั่ง)'}
        · 💻 ${esc((pcRec && pcRec.host) || ble.bridgeHost || 'AsriDayTrade')}${pcRec && pcRec.mode ? ` (${esc(pcRec.mode)})` : ''}
        ${ble.rssi != null ? ` · สัญญาณ ${ble.rssi} dBm${ble.rssi < -90 ? ' (⚠️ อ่อน — ควรวางใกล้ตัวรับ)' : ''}` : ''}
      </div>
      ${phoneTxt ? `<div class="muted" style="margin-top:4px;font-size:12px;">${phoneTxt}</div>` : ''}
      ${ble.missedWeighIns > 0 ? `<div style="margin-top:4px;font-size:12px;color:var(--amber);">⚠️ เครื่องชั่งนับรอบเพิ่ม ${ble.missedWeighIns} ครั้งแต่จับแพ็กเก็ตน้ำหนักไม่ทัน — แนะนำปิดแอป Xiaomi Home ระหว่างชั่ง หรือกดปุ่มเร่งสแกนบนมือถือ</div>` : ''}`;
    const boostBtn = $('btn-s400-boost');
    if (boostBtn) {
      boostBtn.addEventListener('click', async () => {
        boostBtn.disabled = true;
        boostBtn.textContent = '⚡ กำลังสั่งสแกน…';
        try {
          const A = window.HomelabAndroid;
          if (A && typeof A.boostScaleScan === 'function') {
            A.boostScaleScan(60);
            toast('⚡ เปิดโหมดสแกนแรง 60 วิบนมือถือแล้ว — ขึ้นชั่งได้เลย!');
          } else {
            const res = await api('/api/personal/scale/boost', { method: 'POST', body: JSON.stringify({ seconds: 60 }) });
            toast(res && res.ok ? '⚡ สั่งมือถือเร่งสแกน S400 60 วิแล้ว — ขึ้นชั่งได้เลย!' : `⚠️ ${(res && res.error) || 'สั่งไม่สำเร็จ'}`);
          }
        } catch (err) {
          toast(`⚠️ ${err.message || 'สั่งเร่งสแกนไม่สำเร็จ'}`);
        } finally {
          boostBtn.disabled = false;
          boostBtn.textContent = '⚡ เร่งสแกนบนมือถือ (60 วิ)';
        }
      });
    }

    // WHtR Clinical Waist-to-Height Ratio Card
    const bm = DASH.bodyMetrics || null;
    if ($('body-whtr-body') && bm) {
      const wPill = $('body-whtr-pill');
      if (wPill) {
        wPill.textContent = bm.hasWaist ? `WHtR ${bm.whtr}` : 'รอบันทึกเอว';
        wPill.className = 'pill ' + (bm.riskKey === 'healthy' ? 'pill--ok' : bm.riskKey === 'caution' ? 'pill--warn' : bm.riskKey === 'high' ? 'pill--coral' : 'pill--indigo');
      }
      const posPct = bm.hasWaist ? Math.max(0, Math.min(100, ((bm.whtr - 0.35) / 0.35) * 100)) : 0;
      $('body-whtr-body').innerHTML = `
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
          <div style="font-size:14px;font-weight:700;color:${esc(bm.riskColor)};">${bm.hasWaist ? `รอบเอว ${bm.latestWaistCm} ซม. / ส่วนสูง ${bm.heightCm} ซม. = ${bm.whtr}` : `เป้าหมายรอบเอว < ${bm.targetWaistCm} ซม.`}</div>
          <div class="muted" style="font-size:12px;">${esc(bm.riskLabel)}${bm.hasWaist && bm.lostWaistCm ? ` · ลดไปแล้ว ${bm.lostWaistCm > 0 ? '−' + bm.lostWaistCm : '+' + Math.abs(bm.lostWaistCm)} ซม.` : ''}</div>
        </div>
        <div style="position:relative;height:14px;border-radius:999px;background:linear-gradient(90deg,#10D998 0%,#10D998 42.8%,#F5A623 42.8%,#F5A623 71.4%,#F2546B 71.4%,#F2546B 100%);margin-bottom:6px;">
          ${bm.hasWaist ? `<div style="position:absolute;top:-4px;left:calc(${posPct.toFixed(1)}% - 4px);width:8px;height:22px;border-radius:4px;background:#fff;box-shadow:0 0 8px rgba(0,0,0,0.6);"></div>` : ''}
        </div>
        <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);margin-bottom:6px;">
          <span>0.35 ดีมาก</span><span>0.50 เกณฑ์ปลอดภัย (&lt;${bm.targetWaistCm} ซม.)</span><span>0.60 เสี่ยงสูง</span><span>0.70+</span>
        </div>
        <div class="muted" style="font-size:12.5px;line-height:1.5;">💡 ${esc(bm.advice)}</div>
      `;
    }

    // 12-Metric Body Composition Matrix
    const latestWithBody = (w.weightLogs || []).find((x) => x.body);
    if (latestWithBody && latestWithBody.body) {
      const b = latestWithBody.body;
      const items = [
        ['ไขมันในร่างกาย', b.fatPct, '%', b.fatPct >= 25 ? 'warn' : 'ok'],
        ['มวลไขมัน', b.fatKg, 'กก.', ''],
        ['มวลกล้ามเนื้อ', b.muscleKg, 'กก.', 'ok'],
        ['กล้ามเนื้อลาย', b.skeletalMuscleKg, 'กก.', ''],
        ['ไขมันในช่องท้อง', b.visceralFat, 'ระดับ', b.visceralFat >= 13 ? 'crit' : b.visceralFat >= 10 ? 'warn' : 'ok'],
        ['น้ำในร่างกาย', b.waterPct, '%', ''],
        ['โปรตีนร่างกาย', b.proteinPct, '%', ''],
        ['มวลกระดูก', b.boneKg, 'กก.', ''],
        ['น้ำหนักไร้ไขมัน (LBM)', b.leanKg, 'กก.', ''],
        ['เผาผลาญพื้นฐาน (BMR)', b.bmr, 'kcal', 'ok'],
        ['อายุร่างกาย', b.bodyAge, 'ปี', ''],
        ['น้ำหนักอุดมคติ', b.idealKg, 'กก.', 'ok'],
      ].filter((x) => x[1] != null);
      $('s400-body-matrix').innerHTML = items.map(([k, v, u, tone]) => `
        <div class="comp-tile ${tone ? 'tone-' + tone : ''}">
          <div class="comp-k">${k}</div>
          <div class="comp-v">${v} <small>${u}</small></div>
        </div>`).join('') + (!b.z250 ? `<div class="muted" style="grid-column:1/-1;font-size:11.5px;margin-top:4px;">💡 รอบล่าสุดได้ค่า z50 (${b.z50}Ω) — ยืนนิ่งบนเครื่องชั่งเพิ่มอีก 5 วินาทีจนหน้าจอแสดงครบเพื่อรับค่า z250 ครบทั้ง 12 ช่องครับ</div>` : '');
    } else {
      $('s400-body-matrix').innerHTML = '<div class="muted" style="grid-column:1/-1;font-size:12px;">ยืนเท้าเปล่าบนเครื่องชั่ง Xiaomi S400 เพื่อสแกนองค์ประกอบร่างกายทั้ง 12 ค่าอัตโนมัติครับ</div>';
    }

    // Trajectory Forecast
    $('trajectory-grid').innerHTML = (tr.milestonesSim || []).map((m) => `
      <div class="kv">
        <div class="kv-k">อีก ${m.days} วัน (${m.date.slice(5)})</div>
        <div class="kv-v" style="color:var(--jade);">${m.optimalKg} กก.</div>
        <div class="muted" style="font-size:11px;">แบบช้า: ${m.gentleKg} กก.</div>
      </div>`).join('');

    // Interactive Hall/NIDDK + MATADOR Dynamic Trajectory Canvas
    if (WahidBioAnim.renderHallTrajectoryCanvas) {
      WahidBioAnim.renderHallTrajectoryCanvas($('body-weight-chart'), {
        weights: w.weights || [],
        hallModel: hm,
        goalKg: p.goalKg,
      });
    } else {
      $('body-weight-chart').innerHTML = buildWeightChartSvg(w.weights || [], p.goalKg);
    }
    if (hm) {
      if ($('hall-plateau-pill')) {
        const lbl = hm.plateauStatus === 'plateau_detected' ? '⚠️ ตรวจพบจุดตัน' : hm.plateauStatus === 'fast_loss' ? '⚡ ลดเร็ว ระวังเสียกล้าม' : '✓ ลดเสถียรตามกรอบ';
        $('hall-plateau-pill').textContent = lbl;
        $('hall-plateau-pill').className = 'pill ' + (hm.plateauStatus === 'plateau_detected' ? 'pill--warn' : 'pill--ok');
      }
      if ($('hall-matador-box')) {
        $('hall-matador-box').innerHTML = `
          <div style="font-weight:700;color:var(--ink);margin-bottom:4px;">🔬 วินิจฉัย Hall / NIDDK &amp; MATADOR Diet Break</div>
          <div style="color:var(--ink-soft);margin-bottom:6px;">${esc(hm.plateauMessage)}</div>
          <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--muted);">
            <span>Adaptive Drop: <b style="color:#FDE68A;">−${hm.adaptiveThermogenesisKcal} kcal/วัน</b></span>
            <span>TDEE บำรุงปัจจุบัน: <b style="color:#6EE7B7;">${fmt(hm.effectiveTdeeNow)} kcal</b></span>
            <span>TDEE ตอนถึง ${hm.goalKg} กก.: <b style="color:#7DD3FC;">${fmt(hm.goalMaintenanceKcal)} kcal</b></span>
          </div>
          <div class="muted" style="margin-top:6px;font-size:11.5px;">💡 <b>MATADOR Protocol:</b> ${esc(hm.dietBreak.protocol)} — ${esc(hm.dietBreak.scienceBenefit)}</div>
        `;
      }
    }

    // Weight History
    $('body-weight-hist').innerHTML = (w.weightLogs || []).slice(0, 15).map((r) => `
      <div class="mini-meal">
        <span><b>${r.kg} กก.</b> ${r.waist_cm ? `· เอว ${r.waist_cm} ซม.` : ''} <small class="muted">${new Date(r.ts).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${r.source === 'scale_ble' ? '⚖️ S400' : '✍️ เอง'}</small></span>
        <button type="button" class="btn btn--sm" data-del-weight="${r.id}">ลบ</button>
      </div>`).join('') || '<div class="muted">ยังไม่มีประวัติชั่งน้ำหนัก</div>';
    $('body-weight-hist').querySelectorAll('[data-del-weight]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/api/weight/weights/${b.dataset.delWeight}`, { method: 'DELETE' });
          toast('🗑️ ลบบันทึกน้ำหนักแล้วครับ');
          loadDashboard();
        } catch (err) { toast('❌ ' + err.message); }
      });
    });
  }

  function buildWeightChartSvg(pts, goal) {
    if (!pts.length) return '<div class="muted">บันทึกน้ำหนักอย่างน้อย 1 ครั้งเพื่อเริ่มกราฟครับ</div>';
    const W = 560, H = 200, L = 38, R = 12, T = 14, B = 24;
    const vals = pts.flatMap((p) => [p.kg, p.trend]).concat([goal]);
    let lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
    if (hi - lo > 30) lo = Math.floor(Math.min(...pts.map((p) => p.kg)) - 2);
    const t0 = new Date(pts[0].date).getTime();
    const t1 = Math.max(t0 + 86400000, new Date(pts[pts.length - 1].date).getTime());
    const x = (d) => L + ((new Date(d).getTime() - t0) / (t1 - t0)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - T - B);
    const grid = [];
    const step = Math.max(1, Math.round((hi - lo) / 5));
    for (let v = Math.ceil(lo); v <= hi; v += step) {
      grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(148,163,184,0.12)"/><text x="${L - 6}" y="${y(v) + 4}" fill="#64748B" font-size="10" text-anchor="end">${v}</text>`);
    }
    const goalLine = goal >= lo ? `<line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" stroke="#F5A623" stroke-dasharray="5 4"/><text x="${W - R}" y="${y(goal) - 4}" fill="#F5A623" font-size="10" text-anchor="end">เป้า ${goal} กก.</text>` : '';
    const trend = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.trend).toFixed(1)}`).join(' ');
    const dots = pts.map((p) => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="3.4" fill="${p.kg > p.trend ? '#F2546B' : '#14D498'}"/>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" width="100%">${grid.join('')}${goalLine}<path d="${trend}" fill="none" stroke="#14D498" stroke-width="2.6" stroke-linecap="round"/>${dots}</svg>`;
  }

  $('btn-body-save-weight')?.addEventListener('click', async () => {
    const kg = $('body-w-kg')?.value;
    const waistCm = $('body-w-waist')?.value || null;
    if (!kg) return toast('กรอกน้ำหนักก่อนครับ');
    try {
      await api('/api/weight/weights', { method: 'POST', body: { kg, waistCm } });
      $('body-w-kg').value = '';
      $('body-w-waist').value = '';
      toast('⚖️ บันทึกน้ำหนักเรียบร้อย (+10 แต้ม)!');
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 4: PROACTIVE CALLS & BEHAVIOR INTERVENTION ENGINE
  // ═══════════════════════════════════════════════════════════════════════════
  function renderCallsTab() {
    renderIfThenPlans(DASH.ifThenPlans || []);
    const s = DASH.coachSettings;
    $('cs-enabled').checked = !!s.enabled;
    $('cs-callsEnabled').checked = !!s.callsEnabled;
    $('cs-telegramEnabled').checked = !!s.telegramEnabled;
    $('cs-drivingGuard').checked = !!s.drivingGuard;
    $('cs-tone').value = s.tone || 'firm_butler';
    $('cs-bedtimeTarget').value = s.bedtimeTarget || '23:30';
    $('cs-cooldown').value = s.minCallCooldownMin || 90;

    const triggerMeta = [
      ['bedtimeGuard', '🌙 โทรเตือนเข้านอน (แก้พฤติกรรมนอนตี 2–4)', 'time'],
      ['morningAccountability', '☀️ เช็กอินเช้า (ถ้านอนน้อย <5.5 ชม. หรือยังไม่ชั่ง S400)', 'time'],
      ['mealLogRescue', '📸 กู้บันทึกอาหาร (ถ้าเลยบ่ายแล้วยัง 0 มื้อ)', 'time'],
      ['stepRescue', '🚶 กู้ก้าวเดินตอนเย็น (ถ้าเดินไม่ถึงครึ่งเป้า)', 'time'],
      ['workoutCall', '🏋️ โทรชวนเล่นเวท (ถ้าเลยเวลานัดวันเล่นเวท)', 'offsetMin'],
      ['lateNightEatGuard', '🚫 เตือนกินดึกทันที (เมื่อบันทึกมื้อหลังเวลา)', 'afterHm'],
      ['calorieOverrun', '⚠️ เตือนแคลอรีเกินเป้า (% ของเป้าวัน)', 'thresholdPct'],
      ['nightlyDigest', '📊 ส่งรายงานคะแนนรายวันเข้า Telegram', 'time'],
    ];

    $('triggers-matrix').innerHTML = triggerMeta.map(([key, label, paramKey]) => {
      const cfg = (s.triggers && s.triggers[key]) || {};
      const val = cfg[paramKey] ?? '';
      const inputHtml = paramKey === 'time' || paramKey === 'afterHm'
        ? `<input type="time" data-tr-param="${key}:${paramKey}" value="${esc(val)}" style="width:110px;">`
        : `<input type="number" data-tr-param="${key}:${paramKey}" value="${esc(val)}" style="width:82px;">`;
      return `<div class="trigger-row">
        <label style="display:flex;align-items:center;gap:8px;flex:1;min-width:210px;cursor:pointer;">
          <input type="checkbox" data-tr-en="${key}" ${cfg.enabled ? 'checked' : ''} style="width:auto;accent-color:var(--jade);">
          <span>${label}</span>
        </label>
        <div style="display:flex;align-items:center;gap:6px;">
          ${inputHtml}
          <select data-tr-ch="${key}" style="width:128px;">
            <option value="call" ${cfg.channel === 'call' ? 'selected' : ''}>📞 โทรหาเลย</option>
            <option value="telegram" ${cfg.channel === 'telegram' ? 'selected' : ''}>✈️ Telegram+Push</option>
            <option value="push" ${cfg.channel === 'push' ? 'selected' : ''}>🔔 แจ้งเตือนแอป</option>
            <option value="off" ${cfg.channel === 'off' ? 'selected' : ''}>ปิด</option>
          </select>
        </div>
      </div>`;
    }).join('');

    // Intervention History Log
    const items = DASH.interventions || [];
    $('interventions-log').innerHTML = items.length ? items.map((it) => `
      <div class="int-row">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
          <b>${esc(it.title)}</b>
          <span class="pill ${it.channel === 'call' ? 'pill--coral' : it.channel === 'telegram' ? 'pill--cyan' : 'pill--ok'}">${esc(it.channel.toUpperCase())} · ${esc(it.status)}</span>
        </div>
        <div class="muted" style="font-size:12px;margin-top:3px;">${esc(it.message)}</div>
        <div class="muted" style="font-size:10.5px;margin-top:3px;">🕒 ${esc(it.date)} ${esc(it.time)} น. · trigger: ${esc(it.triggerKey)}</div>
      </div>`).join('')
      : '<div class="muted" style="font-size:12px;">ยังไม่มีประวัติการตักเตือนหรือโทรติดตาม — ลองกดปุ่มทดสอบด้านบนได้เลยครับ</div>';
  }

  $('btn-save-coach-settings')?.addEventListener('click', async () => {
    const triggers = {};
    document.querySelectorAll('[data-tr-en]').forEach((el) => {
      const k = el.dataset.trEn;
      triggers[k] = triggers[k] || {};
      triggers[k].enabled = el.checked;
    });
    document.querySelectorAll('[data-tr-ch]').forEach((el) => {
      const k = el.dataset.trCh;
      triggers[k] = triggers[k] || {};
      triggers[k].channel = el.value;
    });
    document.querySelectorAll('[data-tr-param]').forEach((el) => {
      const [k, pk] = el.dataset.trParam.split(':');
      triggers[k] = triggers[k] || {};
      triggers[k][pk] = el.type === 'number' ? Number(el.value) : el.value;
    });
    const body = {
      enabled: $('cs-enabled').checked,
      callsEnabled: $('cs-callsEnabled').checked,
      telegramEnabled: $('cs-telegramEnabled').checked,
      drivingGuard: $('cs-drivingGuard').checked,
      tone: $('cs-tone').value,
      bedtimeTarget: $('cs-bedtimeTarget').value,
      minCallCooldownMin: Number($('cs-cooldown').value || 90),
      triggers,
    };
    try {
      await api('/api/health-ai/settings', { method: 'POST', body });
      toast('💾 บันทึกกฎโทรเตือนและแก้พฤติกรรมแล้วครับนายท่าน');
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  async function triggerCallNow(reason) {
    try {
      toast('📞 กำลังสั่งวาฮิดโทรเข้ามือถือนายท่าน…');
      const r = await api('/api/health-ai/call-now', { method: 'POST', body: { reason } });
      const act = r.callRes && r.callRes.action ? r.callRes.action : r.channel;
      toast(`📞 ส่งคำสั่งสายเรียบร้อย (${act}) — ตรวจสอบที่มือถือได้เลยครับ!`);
      loadDashboard();
    } catch (err) { toast('❌ โทรไม่สำเร็จ: ' + err.message); }
  }

  document.querySelectorAll('[data-call-now]').forEach((b) => {
    b.addEventListener('click', () => triggerCallNow(b.dataset.callNow));
  });

  $('btn-send-tg-digest')?.addEventListener('click', async () => {
    try {
      toast('✈️ กำลังส่งรายงานสุขภาพเข้า Telegram…');
      await api('/api/health-ai/telegram-digest', { method: 'POST', body: {} });
      toast('✅ ส่งรายงานสรุปเข้า Telegram เรียบร้อยแล้วครับ!');
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  // ── Shared Action Router ──────────────────────────────────────────────────
  async function handleAction(action) {
    if (action === 'open_sos') return openCravingSos();
    if (action === 'open_studio') return switchTab('studio');
    if (action === 'open_body') return switchTab('body');
    if (action === 'open_calls') return switchTab('calls');
    if (action === 'open_meal') return openMealModal();
    if (action === 'call_now') return triggerCallNow('coaching');
    if (action === 'add_water') return addWaterMl(250);
  }

  async function addWaterMl(ml, anchorEl = null) {
    try {
      const r = await api('/api/weight/water', { method: 'POST', body: { ml } });
      if (window.WahidGamify) {
        window.WahidGamify.playSfx('water');
        window.WahidGamify.haptic(18);
        window.WahidGamify.floatPopup(anchorEl || $('cmd-water-vessel'), `💧 +${ml} มล. · +10 XP!`, '#38BDF8');
      }
      toast(`💧 บันทึกน้ำแล้ว (รวมวันนี้ ${fmt(r.water)} มล.)`);
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  }
  document.querySelectorAll('[data-water-ml]').forEach((b) => {
    b.addEventListener('click', (e) => addWaterMl(Number(b.dataset.waterMl), e.currentTarget));
  });

  // ── v3.0 Global Science Rail, 5-Mode AI Protocols & If-Then Armor ────────
  function renderScienceRail() {
    const sc = DASH?.science;
    if (!sc) return;
    if ($('sci-glp1-score')) {
      $('sci-glp1-score').textContent = `${sc.glp1.score}/100`;
      $('sci-glp1-score').style.color = sc.glp1.score >= 70 ? '#10D998' : sc.glp1.score >= 45 ? '#F5B041' : '#F44F6D';
    }
    if ($('sci-glp1-grade')) $('sci-glp1-grade').textContent = `เกรด ${sc.glp1.grade}`;
    if ($('sci-glp1-sub')) $('sci-glp1-sub').textContent = `เป้ามื้อหน้า โปรตีน ~${sc.glp1.nextMealProteinTargetG} ก. · ผัก+เนื้อก่อนข้าว`;

    if ($('sci-circ-close')) $('sci-circ-close').textContent = `ปิดครัว ${sc.circadian.windows.kitchenCloseHm} น.`;
    if ($('sci-circ-phase')) {
      $('sci-circ-phase').textContent = sc.circadian.phaseTitle.split('(')[0].trim();
      $('sci-circ-phase').style.color = sc.circadian.phaseColor;
    }
    if ($('sci-circ-sub')) {
      $('sci-circ-sub').textContent = sc.circadian.minutesToKitchenClose != null
        ? `เหลืออีก ${fmtMin(sc.circadian.minutesToKitchenClose)} ก่อนปิดครัว · คาเฟอีนตัด ${sc.circadian.windows.caffeineCutoffHm} น.`
        : `โซนปิดครัว/เผาไขมัน · Social Jetlag ${sc.circadian.socialJetlagHours} ชม.`;
    }

    const topR = sc.riskForecast?.highestRisk;
    if (topR) {
      if ($('sci-risk-pct')) {
        $('sci-risk-pct').textContent = `${topR.probabilityPct}%`;
        $('sci-risk-pct').style.color = topR.probabilityPct >= 65 ? '#F44F6D' : '#F5B041';
      }
      if ($('sci-risk-win')) $('sci-risk-win').textContent = topR.window;
      if ($('sci-risk-title')) $('sci-risk-title').textContent = `${topR.icon} ${topR.title}`;
    }

    if ($('sci-knee-relief')) $('sci-knee-relief').textContent = `−${sc.hallModel.kneeRelief.totalAtGoalPerStepKg} กก./ก้าว`;
    if ($('sci-z2-bpm')) $('sci-z2-bpm').textContent = `Z2 ${sc.zone2Neat.zone2BpmRange}`;
    if ($('sci-knee-sub')) $('sci-knee-sub').textContent = `ลดแรงกระแทกเข่า ~${fmt(sc.hallModel.kneeRelief.dailyTonsAtGoal)} ตัน/วัน เมื่อถึง ${sc.hallModel.goalKg} กก.`;
  }

  async function runAiProtocolMode(mode) {
    const outBox = $('ai-protocol-output');
    document.querySelectorAll('[data-run-proto]').forEach((b) => b.classList.toggle('active', b.dataset.runProto === mode));
    if (outBox) {
      outBox.classList.add('show');
      outBox.innerHTML = '<div class="muted" style="padding:8px 0;">⏳ วาฮิดกำลังประมวลผลแผนเฉพาะทางด้วย Gemini AI + ข้อมูลเซ็นเซอร์จริง…</div>';
      outBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    try {
      const r = await api('/api/health-ai/ai-protocol', { method: 'POST', body: { mode } });
      const pr = r.protocol || {};
      if (outBox) {
        outBox.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <b style="font-size:15px;color:#6EE7B7;">${esc(pr.title || 'แผนเฉพาะทางจากวาฮิด')}</b>
            <span class="pill pill--cyan">${esc(r.model || 'AI')}</span>
          </div>
          <div style="font-size:13.5px;color:var(--ink);margin-bottom:8px;line-height:1.55;">${esc(pr.verdict || '')}</div>
          ${pr.scienceNote ? `<div class="muted" style="font-size:12px;margin-bottom:10px;padding:8px 10px;border-radius:10px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.22);">🔬 <b>หลักฐานวิทยาศาสตร์:</b> ${esc(pr.scienceNote)}</div>` : ''}
          <div style="margin-bottom:10px;">
            ${(pr.steps || []).map((st, idx) => `<div class="proto-step"><div class="proto-step-num">${idx + 1}</div><div>${esc(st)}</div></div>`).join('')}
          </div>
          ${pr.halalRescueMenu ? `<div style="padding:9px 12px;border-radius:10px;background:rgba(16,217,152,0.10);border:1px solid rgba(16,217,152,0.3);font-size:12.5px;color:#A7F3D0;">🍛 <b>เมนูฮาลาลแนะนำ:</b> ${esc(pr.halalRescueMenu)}</div>` : ''}
        `;
      }
      toast('✅ วาฮิดจัดแผนเฉพาะทางให้เรียบร้อยแล้วครับนายท่าน');
    } catch (err) {
      if (outBox) outBox.innerHTML = `<div class="muted">❌ ${esc(err.message)}</div>`;
      toast('❌ ' + err.message);
    }
  }
  document.querySelectorAll('[data-run-proto]').forEach((b) => {
    b.addEventListener('click', () => {
      if (activeTab !== 'command') switchTab('command');
      runAiProtocolMode(b.dataset.runProto);
    });
  });

  function renderIfThenPlans(plans = []) {
    const box = $('ifthen-list');
    if (!box) return;
    const totalWins = plans.reduce((a, p) => a + (p.winsCount || 0), 0);
    if ($('ifthen-wins-pill')) $('ifthen-wins-pill').textContent = `ชนะสิ่งเร้าสะสม ${totalWins} ครั้ง`;
    box.innerHTML = plans.map((p) => `
      <div class="ifthen-row">
        <div style="flex:1;min-width:0;">
          <div class="ifthen-if">${esc(p.icon)} ${esc(p.ifTrigger)}</div>
          <div class="ifthen-then">👉 <b>แล้วจะ:</b> ${esc(p.thenAction)}</div>
        </div>
        <div class="ifthen-actions">
          <button type="button" class="btn btn--sm btn--primary" data-ifthen-win="${p.id}">🏆 ชนะแล้ว (${p.winsCount})</button>
          <button type="button" class="btn btn--sm btn--ghost" data-ifthen-del="${p.id}">ลบ</button>
        </div>
      </div>`).join('') || '<div class="muted">ยังไม่มีแผน If-Then เพิ่มด้านล่างได้เลยครับ</div>';

    box.querySelectorAll('[data-ifthen-win]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await api('/api/health-ai/if-then/win', { method: 'POST', body: { id: Number(b.dataset.ifthenWin) } });
        beep(840, 140);
        toast('🏆 สุดยอดครับนายท่าน! ชนะสิ่งเร้าได้อีก 1 ครั้ง — สมองกำลังสร้างนิสัยใหม่อัตโนมัติ!');
        loadDashboard();
      } catch (err) { toast('❌ ' + err.message); }
    }));
    box.querySelectorAll('[data-ifthen-del]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await api(`/api/health-ai/if-then/${b.dataset.ifthenDel}`, { method: 'DELETE' });
        toast('🗑️ ลบแผน If-Then แล้วครับ');
        loadDashboard();
      } catch (err) { toast('❌ ' + err.message); }
    }));
  }

  $('btn-add-ifthen')?.addEventListener('click', async () => {
    const ifT = ($('ifthen-if-input')?.value || '').trim();
    const thenA = ($('ifthen-then-input')?.value || '').trim();
    if (!ifT || !thenA) return toast('กรอกทั้งเงื่อนไข "ถ้า…" และวิธีรับมือ "แล้วจะ…" ก่อนครับ');
    try {
      await api('/api/health-ai/if-then', { method: 'POST', body: { ifTrigger: ifT, thenAction: thenA, icon: '🛡️' } });
      $('ifthen-if-input').value = '';
      $('ifthen-then-input').value = '';
      toast('🛡️ เพิ่มเกราะพฤติกรรม If-Then เรียบร้อยแล้วครับ!');
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  // ── Run Deep AI Behavioral Analysis ───────────────────────────────────────
  async function runDeepAiAnalysis() {
    const btn = $('btn-run-ai-analyze');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ AI กำลังวิเคราะห์ 14 วัน…'; }
    WahidBioAnim.renderWahidOrb($('wahid-orb'), { status: 'optimal', thinking: true, size: 58 });
    try {
      const out = await api('/api/health-ai/analyze', { method: 'POST', body: { force: true } });
      toast(`🧬 วิเคราะห์เสร็จสิ้น (${out.model || 'AI'})!`);
      await loadDashboard();
    } catch (err) {
      toast('❌ วิเคราะห์ไม่สำเร็จ: ' + err.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🤖 วิเคราะห์ลึกด้วย AI'; }
    }
  }
  $('btn-run-ai-analyze')?.addEventListener('click', runDeepAiAnalysis);

  // ── Interactive AI Coach Chat ─────────────────────────────────────────────
  async function sendCoachChat(textOverride = '') {
    const inp = $('coach-chat-input');
    const msg = (textOverride || (inp && inp.value) || '').trim();
    if (!msg) return;
    if (inp && !textOverride) inp.value = '';
    const sendBtn = $('btn-coach-send');
    if (sendBtn) sendBtn.disabled = true;
    const log = $('coach-chat-log');
    if (log) {
      log.innerHTML += `<div class="chat-msg user"><b>👤 นายท่าน</b><div style="margin-top:3px;">${esc(msg)}</div></div>
        <div class="chat-msg assistant" id="chat-typing"><b>🎩 วาฮิด</b><div style="margin-top:3px;">กำลังประมวลผลข้อมูลสุขภาพล่าสุด…</div></div>`;
      log.scrollTop = log.scrollHeight;
    }
    try {
      const out = await api('/api/health-ai/chat', { method: 'POST', body: { message: msg } });
      renderChatMessages(out.messages || []);
      if (Array.isArray(out.quickReplies) && $('coach-quick-replies')) {
        $('coach-quick-replies').innerHTML = out.quickReplies.map((q) =>
          `<button type="button" class="chip-btn" data-quick-ask="${esc(q)}">${esc(q)}</button>`
        ).join('');
        bindQuickAsk();
      }
    } catch (err) {
      $('chat-typing')?.remove();
      toast('❌ ' + err.message);
    } finally {
      if (sendBtn) sendBtn.disabled = false;
    }
  }
  function bindQuickAsk() {
    document.querySelectorAll('[data-quick-ask]').forEach((b) => {
      b.addEventListener('click', () => sendCoachChat(b.dataset.quickAsk));
    });
  }
  bindQuickAsk();
  $('btn-coach-send')?.addEventListener('click', () => sendCoachChat());
  $('coach-chat-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); sendCoachChat(); }
  });

  // ── Add Custom Habit ──────────────────────────────────────────────────────
  $('btn-add-habit')?.addEventListener('click', async () => {
    const inp = $('new-habit-input');
    const title = (inp && inp.value || '').trim();
    if (!title) return toast('พิมพ์ชื่อนิสัยใหม่ก่อนครับ');
    try {
      await api('/api/health-ai/habits', { method: 'POST', body: { title, icon: '🎯' } });
      inp.value = '';
      toast('✨ เพิ่มพันธสัญญานิสัยใหม่แล้วครับ');
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  // ── Craving SOS Animated Breathing Modal ──────────────────────────────────
  async function openCravingSos() {
    const modal = $('sos-modal');
    if (!modal) return;
    modal.classList.add('open');
    window.WahidWakeLock?.acquire('desktop_sos_modal', 'หิวดึก SOS');
    if (stopBreathingFn) stopBreathingFn();
    const sosKey = DASH?.coachSettings?.uiPreferences?.sosBreathing || '4-7-8';
    const proto = (DASH?.sosProtocols && DASH.sosProtocols[sosKey]) || null;
    stopBreathingFn = WahidBioAnim.mountCravingBreathing($('sos-breath-stage'), {
      protocol: proto,
      onComplete: () => { toast('✨ หายใจครบทุกรอบแล้วครับ! ความอยากอาหารจะลดลงชัดเจน'); },
    });
    await fetchSosAdvice('');
  }
  function closeCravingSos() {
    if (stopBreathingFn) { stopBreathingFn(); stopBreathingFn = null; }
    window.WahidWakeLock?.release('desktop_sos_modal');
    $('sos-modal')?.classList.remove('open');
  }
  async function fetchSosAdvice(craving) {
    $('sos-swaps-box').innerHTML = '<div class="muted">⏳ วาฮิดกำลังจัดเมนูฮาลาลแคลต่ำทดแทนให้…</div>';
    try {
      const r = await api('/api/health-ai/craving-sos', { method: 'POST', body: { craving } });
      $('sos-peptalk').textContent = r.pepTalk;
      $('sos-swaps-box').innerHTML = (r.swaps || []).map((s) => `
        <div class="meal-rec-card">
          <div class="meal-rec-top"><b>${esc(s.name)}</b><span class="pill pill--ok">${fmt(s.kcal)} kcal · ประหยัด ${fmt(s.savesKcal)}</span></div>
          <div class="muted" style="font-size:11.5px;">โปรตีน ${fmt(s.protein)} ก. — ${esc(s.why)}</div>
        </div>`).join('');
    } catch (err) {
      $('sos-swaps-box').innerHTML = `<div class="muted">⚠️ ${esc(err.message)}</div>`;
    }
  }
  $('btn-open-sos')?.addEventListener('click', openCravingSos);
  $('btn-close-sos')?.addEventListener('click', closeCravingSos);
  $('sos-modal')?.addEventListener('click', (e) => { if (e.target.id === 'sos-modal') closeCravingSos(); });
  $('btn-sos-find-swap')?.addEventListener('click', () => fetchSosAdvice($('sos-craving-input')?.value || ''));
  $('btn-sos-water')?.addEventListener('click', () => addWaterMl(300));
  $('btn-sos-call')?.addEventListener('click', () => { closeCravingSos(); triggerCallNow('craving_sos'); });

  // ── Quick Meal Logger Modal (Text or Photo AI inside /health) ─────────────
  let lastDesktopPhotoDataUrl = '';
  let lastDesktopFoodText = '';
  const MEAL_TYPE_MAP = {
    breakfast: { th: 'มื้อเช้า', icon: '🌅' },
    lunch: { th: 'มื้อกลางวัน', icon: '☀️' },
    dinner: { th: 'มื้อเย็น', icon: '🌙' },
    snack: { th: 'ของว่าง', icon: '🍪' },
    drink: { th: 'เครื่องดื่ม', icon: '🥤' },
  };
  function desktopGuessMealType() {
    const h = new Date().getHours();
    return h >= 5 && h < 10 ? 'breakfast' : h >= 11 && h < 14 ? 'lunch' : h >= 17 && h < 21 ? 'dinner' : 'snack';
  }
  function desktopFmtQty(q) {
    if (q == null || !Number.isFinite(Number(q))) return '';
    const r = Math.round(Number(q) * 100) / 100;
    return Number.isInteger(r) ? String(r) : String(r);
  }
  function openMealModal() {
    if ($('meal-modal-title')) $('meal-modal-title').textContent = '📸 บันทึกอาหารด้วย AI (รูปหรือข้อความ)';
    if ($('meal-input-panel')) $('meal-input-panel').style.display = '';
    if ($('meal-pre-type')) $('meal-pre-type').value = '';
    $('meal-modal')?.classList.add('open');
    $('meal-review-box').innerHTML = '';
    mealDraft = null;
    lastDesktopPhotoDataUrl = '';
    lastDesktopFoodText = '';
  }
  function openEditMealModal(meal) {
    if ($('meal-modal-title')) $('meal-modal-title').textContent = '✏️ แก้ไขรายการอาหารและปริมาณ';
    if ($('meal-input-panel')) $('meal-input-panel').style.display = 'none';
    $('meal-modal')?.classList.add('open');
    lastDesktopPhotoDataUrl = '';
    lastDesktopFoodText = '';
    const items = (meal.items && meal.items.length)
      ? meal.items
      : [{ name: meal.title, qty: 1, unit: 'จาน', portion: '1 จาน', grams: null, kcal: meal.kcal, protein: meal.protein, carb: meal.carb, fat: meal.fat, fiber: meal.fiber || 0 }];
    renderMealDraft({ title: meal.title, mealType: meal.mealType, items, confidence: meal.confidence, photo: '' }, meal.source || 'manual', meal);
  }
  function closeMealModal() { $('meal-modal')?.classList.remove('open'); mealDraft = null; }
  $('btn-open-meal')?.addEventListener('click', openMealModal);
  $('btn-open-meal-2')?.addEventListener('click', openMealModal);
  $('btn-close-meal')?.addEventListener('click', closeMealModal);
  $('meal-modal')?.addEventListener('click', (e) => { if (e.target.id === 'meal-modal') closeMealModal(); });

  async function shrinkPhoto(file, max = 1280) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
      const sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * sc);
      c.height = Math.round(img.naturalHeight * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82);
    } finally { URL.revokeObjectURL(url); }
  }

  $('meal-photo-file')?.addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    $('meal-review-box').innerHTML = '<div class="muted">⏳ กำลังให้ AI Vision วิเคราะห์รูปอาหาร…</div>';
    try {
      const dataUrl = await shrinkPhoto(f);
      lastDesktopPhotoDataUrl = dataUrl;
      lastDesktopFoodText = '';
      const preType = $('meal-pre-type')?.value || '';
      const r = await api('/api/weight/estimate', { method: 'POST', body: { image: dataUrl, mimeType: 'image/jpeg', ...(preType ? { mealType: preType } : {}) } });
      renderMealDraft(r, 'photo');
    } catch (err) { $('meal-review-box').innerHTML = `<div class="muted">❌ ${esc(err.message)}</div>`; }
  });

  async function runDesktopTextEstimate() {
    const text = ($('meal-text-input')?.value || '').trim();
    if (!text) return toast('พิมพ์ชื่ออาหารก่อนครับ');
    lastDesktopFoodText = text;
    lastDesktopPhotoDataUrl = '';
    const preType = $('meal-pre-type')?.value || '';
    $('meal-review-box').innerHTML = '<div class="muted">⏳ AI กำลังแยกปริมาณและคำนวณแคลอรี…</div>';
    try {
      const r = await api('/api/weight/estimate', { method: 'POST', body: preType ? { text, mealType: preType } : { text } });
      renderMealDraft(r, 'text');
    } catch (err) { $('meal-review-box').innerHTML = `<div class="muted">❌ ${esc(err.message)}</div>`; }
  }
  $('btn-meal-estimate-text')?.addEventListener('click', runDesktopTextEstimate);
  $('meal-text-input')?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); runDesktopTextEstimate(); } });

  function renderMealDraft(r, source, existing = null) {
    const resolvedMealType = existing ? existing.mealType : ((r && r.mealType) || desktopGuessMealType());
    mealDraft = {
      id: existing ? existing.id : null,
      title: r.title || '',
      mealType: resolvedMealType,
      mealTypeSource: existing ? '' : (r.mealTypeSource || ''),
      photo: r.photo || '',
      source: existing ? existing.source : source,
      model: r.model || '',
      confidence: r.confidence,
      upfLevel: r.upfLevel || 'moderate',
      satietyScore: r.satietyScore ?? null,
      foodOrderTip: r.foodOrderTip || '',
      tip: r.tip || '',
      assumptions: Array.isArray(r.assumptions) ? r.assumptions : [],
      warnings: Array.isArray(r.warnings) ? r.warnings : [],
      scale: 1,
      items: (r.items || []).map((x) => ({
        ...x,
        qty: x.qty != null && Number(x.qty) > 0 ? Number(x.qty) : 1,
        unit: x.unit || x.portion || 'ชิ้น',
        grams: x.grams != null ? Number(x.grams) : null,
        kcal: Number(x.kcal || 0),
        protein: Number(x.protein || 0),
        carb: Number(x.carb || 0),
        fat: Number(x.fat || 0),
        fiber: Number(x.fiber || 0),
        assumed: Boolean(x.assumed),
      })),
    };

    const srcBadge = mealDraft.mealTypeSource === 'text' ? '<span class="m-tag-src">✨ จับจากข้อความ</span>'
      : mealDraft.mealTypeSource === 'user' ? '<span class="m-tag-src">✅ ตามที่เลือก</span>'
      : mealDraft.mealTypeSource === 'ai' ? '<span class="m-tag-src">🤖 AI จับมื้อ</span>'
      : mealDraft.mealTypeSource === 'time' ? '<span class="m-tag-src time">🕒 เดาจากเวลา</span>' : '';
    const typeOpts = Object.entries(MEAL_TYPE_MAP).map(([k, v]) => `<option value="${k}" ${k === mealDraft.mealType ? 'selected' : ''}>${v.icon} ${v.th}</option>`).join('');
    const canReAnalyze = !existing && Boolean(lastDesktopPhotoDataUrl || lastDesktopFoodText);

    $('meal-review-box').innerHTML = `
      <div class="meal-rec-card" style="border-color:rgba(16,217,152,0.45);margin-bottom:0;">
        ${canReAnalyze ? `<div style="display:flex;gap:6px;margin-bottom:8px;">
          <input id="dm-rehint" placeholder='บอกเพิ่ม/แก้ให้ AI คำนวณใหม่ เช่น "แผ่นหนา 2 แผ่น / ทาเนยด้วย"' style="flex:1;font-size:12.5px;">
          <button type="button" class="btn btn--sm" id="btn-dm-recalc">🔄 คำนวณใหม่</button>
        </div>` : ''}
        <div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;align-items:center;">
          <input id="dm-title" value="${esc(mealDraft.title)}" placeholder="ชื่อมื้อ" style="flex:1;min-width:170px;font-weight:700;">
          <select id="dm-type" style="width:auto;">${typeOpts}</select>
          ${srcBadge}
        </div>
        ${mealDraft.assumptions.length ? `<div class="m-assump-box"><b style="color:#7DD3FC;">🔎 AI ตีความปริมาณดังนี้ (ปรับจำนวนแต่ละชิ้นได้ด้านล่าง):</b><br>${mealDraft.assumptions.map((a) => `• ${esc(a)}`).join('<br>')}</div>` : ''}
        ${mealDraft.warnings.length ? `<div class="m-warn-box">⚠️ ${mealDraft.warnings.map((w) => esc(w)).join('<br>⚠️ ')}</div>` : ''}
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin:6px 0 8px;">
          <span class="muted" style="font-size:11px;">สัดส่วนทั้งมื้อ:</span>
          ${[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => `<button type="button" class="chip-btn ${s === 1 ? 'active' : ''}" data-dm-scale="${s}" style="font-size:11px;padding:3px 8px;">${s === 1 ? 'ทั้งหมด' : '×' + s}</button>`).join('')}
          ${mealDraft.confidence != null ? `<span class="muted" style="font-size:11px;margin-left:auto;">มั่นใจ ${Math.round(mealDraft.confidence * 100)}%</span>` : ''}
        </div>
        <div id="dm-items"></div>
        <button type="button" class="btn btn--sm btn--ghost" id="btn-dm-add-item" style="margin-top:6px;">+ เพิ่มรายการ</button>
        <div id="dm-totals" style="margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(16,217,152,0.08);border:1px solid rgba(16,217,152,0.28);font-size:12.5px;"></div>
        ${mealDraft.foodOrderTip ? `<div style="font-size:12px;color:#7DD3FC;margin-top:6px;">🥗 <b>ลำดับการกิน:</b> ${esc(mealDraft.foodOrderTip)}</div>` : ''}
        ${mealDraft.tip ? `<div style="font-size:12px;color:#6EE7B7;margin-top:5px;">💡 ${esc(mealDraft.tip)}</div>` : ''}
        <div style="display:flex;gap:8px;margin-top:10px;">
          <button type="button" class="btn btn--primary" id="btn-confirm-meal-save" style="flex:1;">💾 ${existing ? 'บันทึกการแก้ไข' : 'บันทึกมื้อนี้เลย'}</button>
          <button type="button" class="btn btn--ghost" id="btn-cancel-meal-draft">ยกเลิก</button>
        </div>
      </div>`;

    const paintDraftItems = () => {
      const sc = mealDraft.scale;
      $('dm-items').innerHTML = mealDraft.items.map((it, i) => {
        const gDisp = it.grams ? Math.round(it.grams * sc) : null;
        return `<div class="m-item-card" data-idx="${i}">
          <div class="m-item-top">
            <input data-f="name" value="${esc(it.name)}" placeholder="ชื่ออาหาร">
            ${it.assumed ? '<span class="m-tag-assump">เดาปริมาณ</span>' : ''}
            <button type="button" class="btn btn--sm btn--ghost" data-act="del" style="color:#FDA4AF;padding:2px 7px;">✕</button>
          </div>
          <div class="m-item-sub">
            <div class="m-qty-box" title="ปรับจำนวน แคลอรีและกรัมจะปรับตามอัตโนมัติ">
              <button type="button" data-act="minus">−</button>
              <input class="m-qty" data-f="qty" type="number" step="0.25" min="0.25" value="${desktopFmtQty((it.qty || 1) * sc)}">
              <button type="button" data-act="plus">+</button>
              <input class="m-unit" data-f="unit" value="${esc(it.unit || 'ชิ้น')}" placeholder="หน่วย">
            </div>
            ${gDisp ? `<span class="muted" style="font-size:11px;">≈${gDisp} ก.</span>` : ''}
            <div class="m-num" style="margin-left:auto;">
              <input data-f="kcal" type="number" value="${Math.round(it.kcal * sc)}"><span>kcal</span>
            </div>
            <div class="m-num">
              <span style="color:var(--jade)">P</span><input data-f="protein" type="number" step="0.5" style="width:42px;" value="${Math.round(it.protein * sc * 10) / 10}">
            </div>
          </div>
        </div>`;
      }).join('');

      const tot = mealDraft.items.reduce((a, it) => ({
        kcal: a.kcal + it.kcal * sc,
        protein: a.protein + it.protein * sc,
        carb: a.carb + (it.carb || 0) * sc,
        fat: a.fat + (it.fat || 0) * sc,
      }), { kcal: 0, protein: 0, carb: 0, fat: 0 });
      const upfLabel = mealDraft.upfLevel === 'whole_food' ? '🌿 อาหารธรรมชาติ' : mealDraft.upfLevel === 'ultra_processed' ? '⚠️ เสี่ยง UPF' : '🍽️ ปานกลาง';
      $('dm-totals').innerHTML = `<b style="font-size:15px;color:var(--jade);">${fmt(tot.kcal)} kcal</b> · โปรตีน ${fmt(tot.protein)} ก. · คาร์บ ${fmt(tot.carb)} ก. · ไขมัน ${fmt(tot.fat)} ก. · ${upfLabel}${mealDraft.satietyScore ? ` · อิ่ม ${mealDraft.satietyScore}/100` : ''}`;

      const scaleByQty = (idx, nextQty) => {
        const it = mealDraft.items[idx];
        const q = Number(nextQty);
        if (!it || !Number.isFinite(q) || q <= 0) return;
        const oldQ = it.qty > 0 ? it.qty : 1;
        const ratio = q / oldQ;
        it.qty = Math.round(q * 100) / 100;
        it.kcal = Math.round(it.kcal * ratio * 10) / 10;
        it.protein = Math.round(it.protein * ratio * 10) / 10;
        it.carb = Math.round((it.carb || 0) * ratio * 10) / 10;
        it.fat = Math.round((it.fat || 0) * ratio * 10) / 10;
        it.fiber = Math.round((it.fiber || 0) * ratio * 10) / 10;
        if (it.grams > 0) it.grams = Math.max(1, Math.round(it.grams * ratio));
        it.portion = `${desktopFmtQty(it.qty)} ${it.unit || ''}`.trim();
        it.assumed = false;
        paintDraftItems();
      };

      $('dm-items').querySelectorAll('.m-item-card').forEach((row) => {
        const idx = Number(row.dataset.idx);
        row.querySelector('[data-act="del"]')?.addEventListener('click', () => { mealDraft.items.splice(idx, 1); paintDraftItems(); });
        row.querySelector('[data-act="minus"]')?.addEventListener('click', () => {
          const cur = mealDraft.items[idx].qty || 1;
          const step = cur <= 1.5 || !Number.isInteger(cur) ? 0.5 : 1;
          scaleByQty(idx, Math.max(0.25, Math.round((cur - step) * 100) / 100));
        });
        row.querySelector('[data-act="plus"]')?.addEventListener('click', () => {
          const cur = mealDraft.items[idx].qty || 1;
          const step = cur < 2 ? 0.5 : 1;
          scaleByQty(idx, Math.round((cur + step) * 100) / 100);
        });
        row.querySelector('[data-f="name"]')?.addEventListener('change', (e) => { mealDraft.items[idx].name = e.target.value; });
        row.querySelector('[data-f="unit"]')?.addEventListener('change', (e) => {
          mealDraft.items[idx].unit = e.target.value.trim();
          mealDraft.items[idx].portion = `${desktopFmtQty(mealDraft.items[idx].qty || 1)} ${mealDraft.items[idx].unit}`.trim();
        });
        row.querySelector('[data-f="qty"]')?.addEventListener('change', (e) => { scaleByQty(idx, Number(e.target.value) / mealDraft.scale); });
        row.querySelector('[data-f="kcal"]')?.addEventListener('change', (e) => {
          const it = mealDraft.items[idx];
          const next = Math.max(0, Number(e.target.value || 0) / mealDraft.scale);
          if (it.kcal > 0 && next > 0) {
            const ratio = next / it.kcal;
            it.carb = Math.round((it.carb || 0) * ratio * 10) / 10;
            it.fat = Math.round((it.fat || 0) * ratio * 10) / 10;
            if (it.grams) it.grams = Math.max(1, Math.round(it.grams * ratio));
          }
          it.kcal = next;
          paintDraftItems();
        });
        row.querySelector('[data-f="protein"]')?.addEventListener('change', (e) => {
          mealDraft.items[idx].protein = Math.max(0, Number(e.target.value || 0) / mealDraft.scale);
          paintDraftItems();
        });
      });
    };

    paintDraftItems();

    $('meal-review-box').querySelectorAll('[data-dm-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mealDraft.scale = Number(btn.dataset.dmScale) || 1;
        $('meal-review-box').querySelectorAll('[data-dm-scale]').forEach((b) => b.classList.toggle('active', b === btn));
        paintDraftItems();
      });
    });
    $('btn-dm-add-item')?.addEventListener('click', () => {
      mealDraft.items.push({ name: '', qty: 1, unit: 'ชิ้น', portion: '1 ชิ้น', grams: null, kcal: 0, protein: 0, carb: 0, fat: 0, fiber: 0, assumed: false });
      paintDraftItems();
    });
    $('btn-dm-recalc')?.addEventListener('click', async () => {
      const hint = ($('dm-rehint')?.value || '').trim();
      if (!hint) return toast('กรอกรายละเอียดเพิ่มเติมก่อนครับ');
      const curType = $('dm-type')?.value || '';
      $('meal-review-box').innerHTML = `<div class="muted">⏳ กำลังให้ AI คำนวณใหม่ตามคำใบ้ "${esc(hint)}"…</div>`;
      try {
        const body = lastDesktopPhotoDataUrl
          ? { image: lastDesktopPhotoDataUrl, mimeType: 'image/jpeg', hint, mealType: curType }
          : { text: lastDesktopFoodText, hint, mealType: curType };
        const nr = await api('/api/weight/estimate', { method: 'POST', body });
        renderMealDraft(nr, lastDesktopPhotoDataUrl ? 'photo' : 'text');
      } catch (err) { toast('❌ คำนวณใหม่ไม่สำเร็จ: ' + err.message); }
    });
    $('btn-cancel-meal-draft')?.addEventListener('click', closeMealModal);
    $('btn-confirm-meal-save')?.addEventListener('click', async () => {
      const sc = mealDraft.scale;
      const items = mealDraft.items.filter((it) => it.name || it.kcal).map((it) => {
        const scaledQty = it.qty != null ? Math.round(it.qty * sc * 100) / 100 : null;
        return {
          ...it,
          qty: scaledQty,
          portion: scaledQty != null && it.unit ? `${desktopFmtQty(scaledQty)} ${it.unit}`.trim() : it.portion,
          grams: it.grams ? Math.round(it.grams * sc) : null,
          kcal: it.kcal * sc,
          protein: it.protein * sc,
          carb: (it.carb || 0) * sc,
          fat: (it.fat || 0) * sc,
          fiber: (it.fiber || 0) * sc,
        };
      });
      if (!items.length) return toast('ยังไม่มีรายการอาหารครับ');
      const payload = {
        title: $('dm-title')?.value || mealDraft.title,
        mealType: $('dm-type')?.value || mealDraft.mealType,
        items,
        photo: mealDraft.photo || '',
        source: mealDraft.source,
        aiModel: mealDraft.model,
        confidence: mealDraft.confidence,
      };
      try {
        const isEdit = Boolean(mealDraft.id);
        await api(isEdit ? `/api/weight/meals/${mealDraft.id}` : '/api/weight/meals', { method: 'POST', body: payload });
        closeMealModal();
        toast(isEdit ? '✏️ บันทึกการแก้ไขมื้ออาหารแล้วครับ!' : '🍽️ บันทึกอาหารเรียบร้อย (+5 แต้ม)!');
        loadDashboard();
      } catch (err) { toast('❌ ' + err.message); }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 5: DEVICES, GPS TRAVEL MAP, PROFILE & PHONE VAULT (100% preserved)
  // ═══════════════════════════════════════════════════════════════════════════
  let travelMap = null, tileLayers = null, activeTileKey = 'dark', routeGroup = null;
  let stopMarkers = [], playMarker = null, playTimer = null, travelData = null;
  let selectedDate = bangkokDateStr(0), activeTimelineTab = 'stops', lastRenderedPointSig = '';
  const geocodeMemo = new Map();

  function initTravelMap() {
    if (travelMap || typeof window.L === 'undefined' || !$('travel-map')) return;
    travelMap = L.map('travel-map', { center: [6.3530, 101.5137], zoom: 12, zoomControl: true, preferCanvas: true });
    tileLayers = {
      dark: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }),
      street: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }),
      sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '&copy; Esri' }),
    };
    tileLayers.dark.addTo(travelMap);
    $('travel-map').classList.add('map-dark-tiles');
    routeGroup = L.layerGroup().addTo(travelMap);
  }
  function setMapLayer(key) {
    if (!travelMap || !tileLayers || !tileLayers[key]) return;
    if (tileLayers[activeTileKey]) travelMap.removeLayer(tileLayers[activeTileKey]);
    activeTileKey = key;
    tileLayers[key].addTo(travelMap);
    $('travel-map').classList.toggle('map-dark-tiles', key === 'dark');
    document.querySelectorAll('[data-layer]').forEach((b) => b.classList.toggle('active', b.dataset.layer === key));
  }
  function stopPlayback() {
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
    if (playMarker && travelMap) { travelMap.removeLayer(playMarker); playMarker = null; }
    window.WahidWakeLock?.release('desktop_map_playback');
    $('map-play-hud')?.classList.remove('show');
    if ($('btn-map-play')) $('btn-map-play').textContent = '▶ เล่นเส้นทาง';
  }
  function startPlayback() {
    if (!travelData || !travelData.points || travelData.points.length < 2) return toast('ℹ️ วันนี้มีพิกัดน้อยกว่า 2 จุดครับ');
    if (playTimer) { stopPlayback(); return; }
    initTravelMap();
    window.WahidWakeLock?.acquire('desktop_map_playback', 'เล่นเส้นทาง GPS');
    const pts = travelData.points;
    let idx = 0;
    const icon = L.divIcon({ className: '', html: '<div class="gps-pin-play"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
    playMarker = L.marker([pts[0].lat, pts[0].lng], { icon, zIndexOffset: 1000 }).addTo(travelMap);
    $('map-play-hud')?.classList.add('show');
    $('btn-map-play').textContent = '⏸ หยุดเล่น';
    const stepFn = () => {
      const p = pts[idx];
      playMarker.setLatLng([p.lat, p.lng]);
      travelMap.panTo([p.lat, p.lng], { animate: true, duration: 0.45 });
      $('map-play-text').textContent = `▶ จุด ${idx + 1}/${pts.length} · ${fmtTimeHM(p.ts)} น.${p.speed_kmh != null ? ` · ${p.speed_kmh} กม./ชม.` : ''} · 🔋${p.battery_pct ?? '—'}%`;
      idx += 1;
      if (idx >= pts.length) {
        clearInterval(playTimer);
        playTimer = null;
        window.WahidWakeLock?.release('desktop_map_playback');
        $('btn-map-play').textContent = '▶ เล่นอีกครั้ง';
      }
    };
    stepFn();
    playTimer = setInterval(stepFn, Math.max(220, Math.min(850, Math.round(9000 / pts.length))));
  }
  function buildStopPopupHtml(s) {
    const place = s.placeName || (s.wifiSsid ? `Wi-Fi: ${s.wifiSsid}` : `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`);
    const timeRange = s.arrivedAt === s.departedAt ? `${fmtTimeHM(s.arrivedAt)} น.` : `${fmtTimeHM(s.arrivedAt)} – ${fmtTimeHM(s.departedAt)} น. (${fmtMin(s.durationMin)})`;
    return `<div style="min-width:190px;"><div style="font-weight:800;color:#67e8f9;margin-bottom:3px;">จุดที่ ${s.index}: ${esc(place)}</div><div>🕒 ${esc(timeRange)}</div><div>${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}</div><div style="margin-top:6px;"><a href="https://maps.google.com/?q=${s.lat},${s.lng}" target="_blank" style="color:#6ee7b7;font-weight:700;text-decoration:none;">🗺️ เปิด Google Maps ↗</a></div></div>`;
  }
  function fitMapToTravel(animate = true) {
    if (!travelMap || !travelData) return;
    const pts = travelData.points || [];
    if (!pts.length) {
      const lp = travelData.summary && travelData.summary.latestPoint;
      if (lp && lp.lat != null) travelMap.setView([lp.lat, lp.lng], 15, { animate });
      return;
    }
    if (pts.length === 1) { travelMap.setView([pts[0].lat, pts[0].lng], 16, { animate }); return; }
    const b = L.latLngBounds(pts.map((p) => [p.lat, p.lng]));
    if (b.getNorthEast().distanceTo(b.getSouthWest()) < 80) travelMap.setView(b.getCenter(), 16, { animate });
    else travelMap.fitBounds(b, { padding: [36, 36], maxZoom: 17, animate });
  }
  function focusLatestPoint() {
    const lp = travelData?.summary?.latestPoint;
    if (travelMap && lp && lp.lat != null) {
      travelMap.setView([lp.lat, lp.lng], 16, { animate: true });
      const last = stopMarkers[stopMarkers.length - 1];
      if (last) last.marker.openPopup();
    }
  }
  async function resolveStopPlaceNames(stops) {
    for (const s of stops) {
      if (s.placeName) continue;
      const key = `${s.lat.toFixed(3)},${s.lng.toFixed(3)}`;
      if (geocodeMemo.has(key)) { s.placeName = geocodeMemo.get(key); continue; }
      try {
        const g = await api(`/api/personal/geocode?lat=${encodeURIComponent(s.lat)}&lng=${encodeURIComponent(s.lng)}`);
        if (g.label) {
          geocodeMemo.set(key, g.label);
          s.placeName = g.label;
          const el = document.querySelector(`[data-stop-place="${s.index}"]`);
          if (el) el.textContent = g.label;
        }
      } catch (_) {}
    }
  }
  function renderTimelineList() {
    const el = $('travel-timeline-list');
    if (!el || !travelData) return;
    const stops = travelData.stops || [], segs = travelData.segments || [], pts = travelData.points || [];
    if (!pts.length) { el.innerHTML = `<div class="travel-empty">📭 ยังไม่มีบันทึกพิกัด GPS ในวันที่ ${esc(travelData.date)}</div>`; return; }
    if (activeTimelineTab === 'stops') {
      const parts = [];
      stops.forEach((s, idx) => {
        const place = s.placeName || s.wifiSsid || `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`;
        parts.push(`<div class="stop-card" data-focus-stop="${s.index}">
          <div class="stop-num ${s.isCurrent ? 'live' : ''}">${s.index}</div>
          <div class="stop-body">
            <div class="stop-place" data-stop-place="${s.index}">${esc(place)}</div>
            <div class="stop-time">${fmtTimeHM(s.arrivedAt)} – ${fmtTimeHM(s.departedAt)} น. ${s.durationMin > 0 ? `(${fmtMin(s.durationMin)})` : ''}</div>
            ${s.savedPlace ? '' : `<button type="button" class="stop-save-btn" data-save-stop="${s.index}">⭐ ปักเป็นสถานที่ประจำ</button>`}
          </div></div>`);
        if (segs[idx]) parts.push(`<div class="seg-bridge">🚗 เดินทาง <b>${segs[idx].distanceKm.toFixed(2)} กม.</b> · ${fmtMin(segs[idx].durationMin)}</div>`);
      });
      el.innerHTML = parts.join('');
      el.querySelectorAll('[data-save-stop]').forEach((btn) => btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const st = stops.find((x) => x.index === Number(btn.dataset.saveStop));
        if (st) openPlaceModal({ lat: st.lat, lng: st.lng, name: st.placeName || st.wifiSsid || '' });
      }));
      el.querySelectorAll('[data-focus-stop]').forEach((card) => card.addEventListener('click', () => {
        const found = stopMarkers.find((m) => m.stopIndex === Number(card.dataset.focusStop));
        if (found && travelMap) { travelMap.setView(found.marker.getLatLng(), Math.max(travelMap.getZoom(), 16), { animate: true }); found.marker.openPopup(); }
      }));
    } else {
      el.innerHTML = [...pts].reverse().map((p) => `<div class="raw-pt-row">
        <div><b>🕒 ${fmtTimeHM(p.ts)} น.</b> · ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</div>
        <span class="pill">🔋 ${p.battery_pct ?? '—'}%</span></div>`).join('');
    }
  }
  async function loadTravel(dateStr = selectedDate, { forceFit = false } = {}) {
    selectedDate = dateStr || bangkokDateStr(0);
    stopPlayback();
    try {
      const d = await api(`/api/personal/travel?date=${encodeURIComponent(selectedDate)}`);
      initTravelMap();
      travelData = d;
      const sum = d.summary || {}, pts = d.points || [], stops = d.stops || [];
      if ($('travel-date-picker')) $('travel-date-picker').value = d.date;
      $('travel-date-pill').textContent = `${d.date} · ${pts.length} พิกัด · ${stops.length} จุดแวะ`;
      $('tk-dist').textContent = `${(sum.totalDistanceKm || 0).toFixed(2)} กม.`;
      $('tk-stops').textContent = `${sum.totalStops || 0} แห่ง`;
      $('tk-moving').textContent = sum.totalMovingMin > 0 ? fmtMin(sum.totalMovingMin) : 'อยู่กับที่';
      const lp = sum.latestPoint;
      const lastStop = stops[stops.length - 1];
      $('tk-latest-place').textContent = lastStop ? (lastStop.placeName || lastStop.wifiSsid || `${lastStop.lat.toFixed(4)}, ${lastStop.lng.toFixed(4)}`) : (lp ? `${lp.lat.toFixed(4)}, ${lp.lng.toFixed(4)}` : 'ยังไม่มีพิกัด');

      const sig = `${d.date}:${pts.length}:${pts.length ? pts[pts.length - 1].ts : 0}`;
      const changed = sig !== lastRenderedPointSig;
      lastRenderedPointSig = sig;
      if (travelMap && routeGroup) {
        routeGroup.clearLayers();
        stopMarkers = [];
        if (pts.length >= 2) {
          const ll = pts.map((p) => [p.lat, p.lng]);
          L.polyline(ll, { color: '#14D498', weight: 6, opacity: 0.24 }).addTo(routeGroup);
          L.polyline(ll, { color: '#22D3EE', weight: 3, opacity: 0.92 }).addTo(routeGroup);
        }
        if (lp && lp.lat != null) {
          const liveIcon = L.divIcon({ className: '', html: '<div class="gps-pin-live"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
          L.marker([lp.lat, lp.lng], { icon: liveIcon, zIndexOffset: 700 }).addTo(routeGroup);
        }
        renderSavedPlacesChips(d.savedPlaces || []);
        for (const sp of (d.savedPlaces || [])) {
          L.circle([sp.lat, sp.lng], { radius: Number(sp.radius_m) || 150, color: '#7C83FD', weight: 1.2, dashArray: '4 4', fillOpacity: 0.08 }).addTo(routeGroup);
          const spIcon = L.divIcon({ className: '', html: `<div class="gps-pin-saved">${esc(sp.icon || '📍')} ${esc(sp.name)}</div>`, iconSize: [110, 22], iconAnchor: [55, 11] });
          L.marker([sp.lat, sp.lng], { icon: spIcon, zIndexOffset: 420 }).addTo(routeGroup);
        }
        for (const s of stops) {
          const icon = L.divIcon({ className: '', html: `<div class="gps-pin-stop">${s.index}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
          const mk = L.marker([s.lat, s.lng], { icon, zIndexOffset: 500 }).bindPopup(buildStopPopupHtml(s)).addTo(routeGroup);
          stopMarkers.push({ stopIndex: s.index, stop: s, marker: mk });
        }
        if (forceFit || changed) setTimeout(() => { travelMap.invalidateSize(); fitMapToTravel(false); }, 60);
      }
      renderTimelineList();
      if (stops.length) resolveStopPlaceNames(stops);
    } catch (_) {}
  }

  function renderSavedPlacesChips(places = []) {
    const wrap = $('saved-places-chips');
    if (!wrap) return;
    wrap.innerHTML = places.length ? places.map((sp) => `
      <span class="place-chip" data-lat="${sp.lat}" data-lng="${sp.lng}">
        <span>${esc(sp.icon || '📍')} ${esc(sp.name)}</span>
        <span class="del-x" data-del-place="${esc(sp.id)}">×</span>
      </span>`).join('') : '<span class="muted" style="font-size:11.5px;">ยังไม่มีสถานที่ประจำ</span>';
    wrap.querySelectorAll('[data-del-place]').forEach((x) => x.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      try { await api(`/api/personal/places?id=${encodeURIComponent(x.dataset.delPlace)}`, { method: 'DELETE' }); toast('🗑️ ลบสถานที่ประจำแล้ว'); loadTravel(selectedDate); } catch (e) { toast('❌ ' + e.message); }
    }));
  }

  function openPlaceModal({ lat = '', lng = '', name = '' } = {}) {
    const f = $('place-form');
    if (!f) return;
    f.reset();
    f.elements.name.value = name || '';
    f.elements.lat.value = lat !== '' ? Number(lat).toFixed(6) : '';
    f.elements.lng.value = lng !== '' ? Number(lng).toFixed(6) : '';
    f.elements.radius_m.value = 180;
    $('place-modal')?.classList.add('open');
  }

  function renderVaultTab(ov) {
    if (!ov) return;
    const p = ov.profile || {}, t = ov.today || {}, tele = ov.latestTelemetry;
    const hr = t.heartRate || {};
    $('v-steps').textContent = fmt(t.steps || 0);
    $('v-hr').textContent = hr.latest ? `${hr.latest} bpm` : '—';
    $('v-sleep').textContent = t.sleep ? fmtMin(t.sleep.duration_min) : '—';
    $('v-cal').textContent = (t.activeCalories || t.totalCalories) ? `${fmt(t.activeCalories || t.totalCalories)} kcal` : '—';

    const pv = $('phone-vitals');
    if (pv && tele) {
      $('tele-age').textContent = `อัปเดต ${relTime(tele.ts)}`;
      pv.innerHTML = `
        <div class="kv"><div class="kv-k">🔋 แบตเตอรี่</div><div class="kv-v">${tele.battery_pct ?? '—'}% ${tele.is_charging ? '⚡' : ''}</div></div>
        <div class="kv"><div class="kv-k">📶 เครือข่าย</div><div class="kv-v">${esc(tele.network_type || '—')}${tele.wifi_ssid ? ' · ' + esc(tele.wifi_ssid) : ''}</div></div>
        <div class="kv"><div class="kv-k">🧠 RAM</div><div class="kv-v">${tele.ram_used_mb && tele.ram_total_mb ? `${(tele.ram_used_mb / 1024).toFixed(1)}/${(tele.ram_total_mb / 1024).toFixed(1)} GB` : '—'}</div></div>
        <div class="kv"><div class="kv-k">💾 พื้นที่ว่าง</div><div class="kv-v">${tele.storage_free_gb != null ? `${tele.storage_free_gb.toFixed(1)} GB` : '—'}</div></div>`;
    }

    const devEl = $('device-list');
    if (devEl) {
      devEl.innerHTML = (ov.devices || []).map((dev) => {
        const ico = dev.device_type === 'watch' ? '⌚' : dev.device_type === 'ring' ? '💍' : '📱';
        return `<div class="dev-row"><div class="dev-left"><div class="dev-ico">${ico}</div><div>
          <div class="dev-name">${esc(dev.name)}</div>
          <div class="dev-meta">${esc(dev.brand || dev.ecosystem || '')}${dev.last_seen_at ? ' · ' + relTime(dev.last_seen_at) : ''}</div>
        </div></div><span class="pill ${dev.connected ? 'pill--ok' : ''}">${dev.connected ? 'ออนไลน์' : 'ออฟไลน์'}</span></div>`;
      }).join('');
    }

    const form = $('profile-form');
    if (form) {
      for (const k of ['display_name', 'birth_date', 'height_cm', 'weight_kg', 'blood_type', 'daily_step_goal', 'sleep_goal_min', 'emergency_contact', 'health_notes']) {
        if (form.elements[k] && document.activeElement !== form.elements[k]) form.elements[k].value = p[k] ?? '';
      }
      $('bmi-line').textContent = p.bmi ? `BMI ปัจจุบัน: ${p.bmi}` : '';
    }
  }

  // Bind Vault Controls
  $('travel-date-picker')?.addEventListener('change', (e) => { if (e.target.value) loadTravel(e.target.value, { forceFit: true }); });
  $('btn-day-prev')?.addEventListener('click', () => loadTravel(shiftDateStr(selectedDate, -1), { forceFit: true }));
  $('btn-day-next')?.addEventListener('click', () => loadTravel(shiftDateStr(selectedDate, 1), { forceFit: true }));
  $('btn-day-today')?.addEventListener('click', () => loadTravel(bangkokDateStr(0), { forceFit: true }));
  $('btn-day-yesterday')?.addEventListener('click', () => loadTravel(bangkokDateStr(-1), { forceFit: true }));
  document.querySelectorAll('[data-layer]').forEach((b) => b.addEventListener('click', () => setMapLayer(b.dataset.layer)));
  $('btn-map-fit')?.addEventListener('click', () => fitMapToTravel(true));
  $('btn-map-latest')?.addEventListener('click', focusLatestPoint);
  $('btn-map-play')?.addEventListener('click', startPlayback);
  $('btn-map-stop-play')?.addEventListener('click', stopPlayback);
  $('tab-stops')?.addEventListener('click', () => { activeTimelineTab = 'stops'; $('tab-stops').classList.add('active'); $('tab-raw').classList.remove('active'); renderTimelineList(); });
  $('tab-raw')?.addEventListener('click', () => { activeTimelineTab = 'raw'; $('tab-raw').classList.add('active'); $('tab-stops').classList.remove('active'); renderTimelineList(); });
  $('btn-add-place')?.addEventListener('click', () => {
    const lp = travelData?.summary?.latestPoint;
    openPlaceModal({ lat: lp ? lp.lat : 6.3530, lng: lp ? lp.lng : 101.5137 });
  });
  $('btn-place-cancel')?.addEventListener('click', () => $('place-modal')?.classList.remove('open'));
  $('place-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/api/personal/places', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
      $('place-modal')?.classList.remove('open');
      toast('⭐ บันทึกสถานที่ประจำเรียบร้อยแล้วครับ');
      loadTravel(selectedDate);
    } catch (err) { toast('❌ ' + err.message); }
  });

  $('profile-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/api/personal/profile', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
      toast('💾 บันทึกข้อมูลส่วนตัวลง SQLite เรียบร้อยขอรับ');
      loadDashboard();
    } catch (err) { toast('❌ ' + err.message); }
  });

  // Phone OCR Search
  async function runPhoneSearch() {
    const src = $('phone-src-select')?.value || 'photos';
    const q = ($('phone-query-input')?.value || '').trim();
    const date = ($('phone-date-input')?.value || '').trim();
    const outEl = $('phone-search-results');
    if (!outEl) return;
    outEl.innerHTML = '<div class="muted">⏳ กำลังค้นหา…</div>';
    try {
      if (src === 'index') {
        const sp = new URLSearchParams({ q, limit: '20' });
        if (date) { sp.set('dateFrom', date); sp.set('dateTo', date); }
        const data = await api(`/api/personal/phone/photos/index?${sp.toString()}`);
        outEl.innerHTML = (data.items || []).map((p) => `<div class="phone-item"><b>📸 ${esc(p.displayName || p.mediaId)}</b><div class="muted">${esc(p.summaryText || (p.ocrText || '').slice(0, 160))}</div></div>`).join('') || '<div class="muted">ไม่พบรายการ</div>';
      } else if (src === 'photos') {
        const data = await api('/api/personal/phone/photos/search', { method: 'POST', body: { query: q, date, autoInspect: true, maxInspect: 2, caller: 'web' } });
        const list = [...(data.inspectedPhotos || []), ...(data.indexedMatches || [])].slice(0, 10);
        outEl.innerHTML = list.map((p) => `<div class="phone-item"><b>🔎 ${esc(p.displayName || p.mediaId)}</b><div class="muted">${esc(p.answer || p.summary || p.summaryText || '')}</div></div>`).join('') || '<div class="muted">ไม่พบรูปที่ตรงกัน</div>';
      } else {
        const data = await api('/api/personal/phone/search', { method: 'POST', body: { source: src, query: q, date, limit: 20, caller: 'web' } });
        const items = (data.data && data.data.items) || [];
        outEl.innerHTML = items.map((it) => `<div class="phone-item"><b>${esc(it.title || it.displayName || it.name || 'รายการ')}</b><div class="muted">${esc(it.body || it.path || '')}</div></div>`).join('') || '<div class="muted">ไม่พบรายการ</div>';
      }
    } catch (err) { outEl.innerHTML = `<div class="muted">❌ ${esc(err.message)}</div>`; }
  }
  $('btn-phone-search')?.addEventListener('click', runPhoneSearch);

  // Native & Global Topbar Buttons
  const goMobileClick = (ev) => {
    if (window.WahidDeviceMode) {
      ev.preventDefault();
      window.WahidDeviceMode.navigateToMobile();
    }
  };
  $('btn-switch-mobile')?.addEventListener('click', goMobileClick);
  $('btn-mobile-banner-back')?.addEventListener('click', goMobileClick);
  $('btn-refresh')?.addEventListener('click', () => { toast('↻ กำลังอัปเดตข้อมูลล่าสุด…'); loadDashboard(); loadTravel(selectedDate); });
  async function waitNativeHealthSync(maxWaitMs = 9000) {
    if (!(window.HomelabAndroid && typeof window.HomelabAndroid.triggerSyncNow === 'function')) {
      return { ok: false, reason: 'no_bridge' };
    }
    const readOverview = async () => {
      try {
        const r = await fetch('/api/personal/overview', { credentials: 'same-origin', cache: 'no-store' });
        return r.ok ? await r.json() : null;
      } catch { return null; }
    };
    const before = await readOverview();
    const beforeSyncAt = Number(before?.counts?.lastHealthSyncAt || 0);
    const beforeSteps = Number(before?.today?.steps || 0);
    try { window.HomelabAndroid.triggerSyncNow(); } catch {}
    const deadline = Date.now() + maxWaitMs;
    const minWaitUntil = Date.now() + 2400;
    let latest = before;
    while (Date.now() < deadline) {
      await new Promise((res) => setTimeout(res, 1000));
      const cur = await readOverview();
      if (cur) {
        latest = cur;
        const curSyncAt = Number(cur?.counts?.lastHealthSyncAt || 0);
        const curSteps = Number(cur?.today?.steps || 0);
        if ((curSyncAt > beforeSyncAt) || (curSteps !== beforeSteps && Date.now() >= minWaitUntil)) {
          return { ok: true, updated: true, steps: curSteps, lastHealthSyncAt: curSyncAt };
        }
      }
    }
    return {
      ok: true,
      updated: false,
      steps: Number(latest?.today?.steps ?? DASH?.weight?.steps ?? 0),
      lastHealthSyncAt: Number(latest?.counts?.lastHealthSyncAt || beforeSyncAt),
    };
  }
  async function triggerLiveHealthSync(btnEl) {
    const prevText = btnEl ? btnEl.textContent : '';
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ ซิงก์...'; }
    const hasNativeBridge = !!(window.HomelabAndroid && typeof window.HomelabAndroid.triggerSyncNow === 'function');
    try {
      let res = null;
      let data = {};
      try {
        const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ac ? setTimeout(() => ac.abort(), 14000) : null;
        res = await fetch('/api/personal/health/sync-now', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ daysBack: 2, caller: hasNativeBridge ? 'android_web' : 'web' }),
          ...(ac ? { signal: ac.signal } : {}),
        });
        if (timer) clearTimeout(timer);
        data = await res.json().catch(() => ({}));
      } catch (fetchErr) {
        res = null;
        data = { error: fetchErr?.name === 'AbortError' ? 'หมดเวลารอการตอบกลับจากมือถือ' : (fetchErr?.message || 'เชื่อมต่อไม่สำเร็จ') };
      }

      if (res && res.ok && data.ok) {
        await loadDashboard();
        const steps = typeof DASH?.weight?.steps === 'number'
          ? fmt(DASH.weight.steps)
          : (data.today && typeof data.today.steps === 'number' ? fmt(data.today.steps) : '—');
        toast(`✅ ซิงก์ก้าวเดินล่าสุดแล้ว (${steps} ก้าว)`);
        return;
      }

      if (hasNativeBridge) {
        const nat = await waitNativeHealthSync(9000);
        await loadDashboard();
        const steps = typeof DASH?.weight?.steps === 'number' ? fmt(DASH.weight.steps) : fmt(nat.steps || 0);
        if (data.needsAppUpdate) {
          toast(`✅ ซิงก์ผ่านแอปแล้ว (${steps} ก้าว) · แนะนำอัปเดต Homelab v1.10.1+`);
        } else {
          toast(`✅ ซิงก์ก้าวเดินล่าสุดแล้ว (${steps} ก้าว)`);
        }
        return;
      }

      if (res && res.status === 404) {
        await loadDashboard();
        toast('⏳ เซิร์ฟเวอร์กำลังรอคิวรีสตาร์ตเปิดปุ่มซิงก์สด — ลองใหม่อีกสักครู่ หรือกดซิงก์ในแอปมือถือ');
      } else if (data.needsAppUpdate) {
        toast('⚠️ แอปมือถือรุ่นเก่ายังไม่รองรับซิงก์สด — กดอัปเดต Homelab v1.10.1+ ก่อนนะ');
      } else {
        toast(data.error ? `⚠️ ${data.error}` : '⚠️ ซิงก์จากมือถือไม่สำเร็จ (ลองเปิดแอป Homelab)');
      }
    } catch (err) {
      toast(`⚠️ ${err.message || 'ซิงก์ไม่สำเร็จ'}`);
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevText; }
    }
  }
  $('btn-sync-now')?.addEventListener('click', (e) => triggerLiveHealthSync(e.currentTarget));
  $('btn-sync-steps-studio')?.addEventListener('click', (e) => triggerLiveHealthSync(e.currentTarget));
  $('btn-hc-perm')?.addEventListener('click', () => {
    if (window.HomelabAndroid && typeof window.HomelabAndroid.requestHealthConnectPermissions === 'function') {
      window.HomelabAndroid.requestHealthConnectPermissions();
    }
  });
  $('btn-app-settings')?.addEventListener('click', () => {
    if (window.HomelabAndroid && typeof window.HomelabAndroid.openAppSettings === 'function') {
      window.HomelabAndroid.openAppSettings();
    }
  });

  // Expose bridge for Settings Studio & companion tools
  window.WahidBioOS = {
    reload: loadDashboard,
    toast,
    api,
    beep,
    switchTab,
    getDash: () => DASH,
  };

  // Boot
  const hashTab = (location.hash || '').replace('#', '').trim();
  if (hashTab) { initialTabApplied = true; switchTab(hashTab); }
  loadDashboard();
  loadTravel(selectedDate, { forceFit: true });
})();
