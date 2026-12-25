(function () {
  'use strict';

  const BASE_PATH = window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function api(path, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase();
    const sep = path.includes('?') ? '&' : '?';
    const url = `${BASE_PATH}${path}${method === 'GET' ? `${sep}_t=${Date.now()}` : ''}`;
    const res = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  // ==================== WEB AUDIO SFX ENGINE ====================
  let audioCtx = null;
  function getAudioCtx() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTone(freq, dur = 0.14, type = 'sine', vol = 0.14, delay = 0) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function playSfx(kind = 'pop') {
    try {
      if (kind === 'pop') { playTone(520, 0.08, 'sine', 0.16); playTone(780, 0.1, 'triangle', 0.12, 0.05); }
      else if (kind === 'chime') { playTone(659, 0.12, 'sine', 0.14); playTone(880, 0.16, 'sine', 0.14, 0.07); playTone(1174, 0.22, 'triangle', 0.12, 0.14); }
      else if (kind === 'boing') { playTone(240, 0.12, 'triangle', 0.16); playTone(460, 0.18, 'sine', 0.14, 0.06); }
      else if (kind === 'sparkle') { [880, 1046, 1318, 1568].forEach((f, i) => playTone(f, 0.12, 'sine', 0.11, i * 0.055)); }
      else if (kind === 'splash') { playTone(380, 0.09, 'sine', 0.14); playTone(620, 0.11, 'sine', 0.12, 0.05); playTone(490, 0.14, 'triangle', 0.1, 0.1); }
      else if (kind === 'pageFlip') { playTone(360, 0.06, 'triangle', 0.09); playTone(520, 0.07, 'sine', 0.08, 0.04); }
      else if (kind === 'fanfare') { [523, 659, 784, 1046].forEach((f, i) => playTone(f, 0.18, 'triangle', 0.16, i * 0.09)); }
      else if (kind === 'wrong') { playTone(260, 0.16, 'sawtooth', 0.09); playTone(195, 0.22, 'sawtooth', 0.09, 0.11); }
      else { playTone(580, 0.1, 'sine', 0.12); }
    } catch (_) {}
  }

  // ==================== SMART NARRATOR (FREE EDGE-TTS + KARAOKE SYNC) ====================
  const ttsBlobCache = new Map();
  let activeAudio = null;
  let karaokeTimer = null;
  let speechSeq = 0;

  function stopNarration() {
    speechSeq += 1;
    if (karaokeTimer) { clearTimeout(karaokeTimer); karaokeTimer = null; }
    if (activeAudio) {
      try { activeAudio.pause(); activeAudio.src = ''; } catch (_) {}
      activeAudio = null;
    }
    try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (_) {}
  }

  async function fetchTtsUrl(text, teacherId = 'maya', pace = 'normal') {
    const key = `${teacherId}|${pace}|${text}`;
    if (ttsBlobCache.has(key)) return ttsBlobCache.get(key);
    const res = await fetch(`${BASE_PATH}/api/tts/speak`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, teacherId, pace })
    });
    if (!res.ok) throw new Error('tts_unavailable');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    ttsBlobCache.set(key, url);
    if (ttsBlobCache.size > 80) {
      const firstKey = ttsBlobCache.keys().next().value;
      URL.revokeObjectURL(ttsBlobCache.get(firstKey));
      ttsBlobCache.delete(firstKey);
    }
    return url;
  }

  function runWordHighlight(words, totalDurationMs, seq, onWordIndex) {
    if (!words || !words.length || !onWordIndex) return;
    const weights = words.map((w) => Math.max(2.5, String(w).replace(/[^a-zA-Z]/g, '').length + 1.5));
    const sum = weights.reduce((a, b) => a + b, 0);
    let idx = 0;
    const step = () => {
      if (seq !== speechSeq) return;
      onWordIndex(idx);
      const ms = Math.max(150, (weights[idx] / sum) * totalDurationMs);
      idx += 1;
      if (idx < words.length) {
        karaokeTimer = setTimeout(step, ms);
      }
    };
    step();
  }

  async function speakText(text, { teacherId = 'maya', pace = 'normal', words = null, onWordIndex = null, onEnd = null } = {}) {
    stopNarration();
    const mySeq = speechSeq;
    const clean = String(text || '').trim();
    if (!clean) { if (onEnd) onEnd(); return; }

    try {
      const url = await fetchTtsUrl(clean, teacherId, pace);
      if (mySeq !== speechSeq) return;
      const audio = new Audio(url);
      activeAudio = audio;
      audio.onloadedmetadata = () => {
        if (mySeq !== speechSeq) return;
        const durMs = Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration * 1000
          : Math.max(1400, clean.split(/\s+/).length * (pace === 'normal' ? 420 : 540));
        if (words) runWordHighlight(words, durMs, mySeq, onWordIndex);
      };
      audio.onended = () => {
        if (mySeq !== speechSeq) return;
        if (onWordIndex) onWordIndex(-1);
        if (onEnd) onEnd();
      };
      audio.onerror = () => {
        if (mySeq !== speechSeq) return;
        fallbackBrowserSpeak(clean, pace, words, mySeq, onWordIndex, onEnd);
      };
      await audio.play();
    } catch (_) {
      if (mySeq !== speechSeq) return;
      fallbackBrowserSpeak(clean, pace, words, mySeq, onWordIndex, onEnd);
    }
  }

  function fallbackBrowserSpeak(text, pace, words, seq, onWordIndex, onEnd) {
    if (!('speechSynthesis' in window)) {
      if (onEnd) setTimeout(onEnd, 1200);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = pace === 'bedtime' ? 0.72 : (pace === 'slow' ? 0.78 : 0.92);
      const estMs = Math.max(1200, text.split(/\s+/).length * (pace === 'normal' ? 430 : 560));
      u.onstart = () => { if (words) runWordHighlight(words, estMs, seq, onWordIndex); };
      u.onend = () => {
        if (seq !== speechSeq) return;
        if (onWordIndex) onWordIndex(-1);
        if (onEnd) onEnd();
      };
      window.speechSynthesis.speak(u);
    } catch (_) {
      if (onEnd) onEnd();
    }
  }

  // ==================== ILLUSTRATED STORYBOOK SVG SCENES ====================
  function buildSceneSvg(scene = 'meadow', skyMood = 'sunny') {
    const skies = {
      morning: ['#7dd3fc', '#fde68a'],
      sunny: ['#38bdf8', '#bae6fd'],
      sunset: ['#fb7185', '#fde68a'],
      night: ['#0f172a', '#312e81'],
      magic: ['#4c1d95', '#a855f7'],
      underwater: ['#0284c7', '#0e7490']
    };
    const [topC, botC] = skies[skyMood] || skies.sunny;
    const isNight = skyMood === 'night' || skyMood === 'magic' || scene === 'space';

    const starsSvg = isNight
      ? `<g fill="#fef9c3" opacity="0.85">
          <circle cx="95" cy="48" r="3"/><circle cx="210" cy="75" r="2.2"/><circle cx="330" cy="40" r="3.4"/>
          <circle cx="480" cy="66" r="2.5"/><circle cx="620" cy="36" r="3"/><circle cx="720" cy="84" r="2.6"/>
          <circle cx="145" cy="118" r="2"/><circle cx="560" cy="108" r="2.4"/>
        </g>`
      : `<g fill="#ffffff" opacity="0.82">
          <ellipse cx="160" cy="76" rx="46" ry="20"/><ellipse cx="195" cy="72" rx="34" ry="17"/><ellipse cx="130" cy="79" rx="28" ry="14"/>
          <ellipse cx="590" cy="64" rx="52" ry="22"/><ellipse cx="632" cy="62" rx="36" ry="17"/>
        </g>`;

    const sunOrMoon = isNight
      ? `<circle cx="695" cy="78" r="36" fill="#fef08a"/><circle cx="712" cy="70" r="30" fill="${topC}"/>`
      : `<circle cx="695" cy="74" r="38" fill="#fde047" opacity="0.95"/><circle cx="695" cy="74" r="52" fill="#fde047" opacity="0.22"/>`;

    let midFg = '';
    if (scene === 'ocean') {
      midFg = `
        <path d="M0,335 Q180,300 400,335 T800,330 L800,450 L0,450 Z" fill="#fde68a"/>
        <path d="M0,375 Q220,350 480,382 T800,370 L800,450 L0,450 Z" fill="#f59e0b" opacity="0.45"/>
        <g stroke="#22c55e" stroke-width="10" stroke-linecap="round" fill="none" opacity="0.85">
          <path d="M72,380 Q58,310 82,250"/><path d="M104,385 Q122,330 96,278"/>
          <path d="M708,382 Q690,320 718,255"/><path d="M742,390 Q758,340 734,290"/>
        </g>
        <g fill="#f472b6" opacity="0.8">
          <circle cx="150" cy="348" r="24"/><circle cx="176" cy="356" r="18"/><circle cx="640" cy="352" r="26"/>
        </g>
        <g fill="#ffffff" opacity="0.35">
          <circle cx="240" cy="140" r="10"/><circle cx="255" cy="108" r="6"/>
          <circle cx="540" cy="170" r="12"/><circle cx="560" cy="128" r="7"/>
        </g>`;
    } else if (scene === 'space') {
      midFg = `
        <circle cx="175" cy="150" r="46" fill="#fb923c" opacity="0.9"/>
        <ellipse cx="175" cy="150" rx="82" ry="18" fill="none" stroke="#fde68a" stroke-width="7" transform="rotate(-14 175 150)"/>
        <circle cx="635" cy="175" r="28" fill="#38bdf8" opacity="0.85"/>
        <path d="M0,355 Q240,295 480,340 T800,330 L800,450 L0,450 Z" fill="#334155"/>
        <ellipse cx="220" cy="390" rx="44" ry="14" fill="#1e293b"/>
        <ellipse cx="585" cy="382" rx="58" ry="18" fill="#1e293b"/>`;
    } else if (scene === 'kitchen') {
      midFg = `
        <rect x="0" y="0" width="800" height="295" fill="#fff1f2"/>
        <rect x="260" y="34" width="280" height="146" rx="18" fill="${topC}" stroke="#f472b6" stroke-width="10"/>
        <line x1="400" y1="34" x2="400" y2="180" stroke="#f472b6" stroke-width="8"/>
        <line x1="260" y1="107" x2="540" y2="107" stroke="#f472b6" stroke-width="8"/>
        <rect x="0" y="295" width="800" height="155" fill="#fed7aa"/>
        <rect x="0" y="285" width="800" height="24" fill="#fb923c"/>
        <path d="M40,355 L760,355" stroke="#ffffff" stroke-width="4" stroke-dasharray="14 12" opacity="0.7"/>`;
    } else if (scene === 'castle') {
      midFg = `
        <path d="M0,305 Q200,235 420,285 T800,275 L800,450 L0,450 Z" fill="#4ade80"/>
        <path d="M0,355 Q240,315 520,360 T800,345 L800,450 L0,450 Z" fill="#22c55e"/>
        <rect x="295" y="135" width="210" height="165" rx="8" fill="#e9d5ff" stroke="#7c3aed" stroke-width="5"/>
        <rect x="265" y="100" width="56" height="200" fill="#ddd6fe" stroke="#7c3aed" stroke-width="5"/>
        <rect x="479" y="100" width="56" height="200" fill="#ddd6fe" stroke="#7c3aed" stroke-width="5"/>
        <polygon points="255,102 293,48 331,102" fill="#f43f5e"/>
        <polygon points="469,102 507,48 545,102" fill="#f43f5e"/>
        <path d="M372,300 L372,240 A28,28 0 0,1 428,240 L428,300 Z" fill="#78350f"/>`;
    } else if (scene === 'town' || scene === 'workshop') {
      midFg = `
        <rect x="0" y="295" width="800" height="155" fill="#cbd5e1"/>
        <rect x="52" y="150" width="145" height="155" rx="10" fill="#fed7aa" stroke="#ea580c" stroke-width="5"/>
        <polygon points="42,155 124,96 208,155" fill="#ea580c"/>
        <rect x="330" y="88" width="140" height="218" rx="10" fill="#fef3c7" stroke="#b45309" stroke-width="5"/>
        <circle cx="400" cy="158" r="34" fill="#ffffff" stroke="#b45309" stroke-width="6"/>
        <line x1="400" y1="158" x2="400" y2="136" stroke="#1e293b" stroke-width="5" stroke-linecap="round"/>
        <line x1="400" y1="158" x2="418" y2="165" stroke="#ea580c" stroke-width="4" stroke-linecap="round"/>
        <rect x="595" y="162" width="155" height="144" rx="10" fill="#bae6fd" stroke="#0284c7" stroke-width="5"/>
        <polygon points="585,166 672,108 760,166" fill="#0284c7"/>`;
    } else if (scene === 'farm') {
      midFg = `
        <path d="M0,280 Q210,220 430,275 T800,260 L800,450 L0,450 Z" fill="#86efac"/>
        <path d="M0,335 Q260,305 520,340 T800,325 L800,450 L0,450 Z" fill="#4ade80"/>
        <rect x="530" y="168" width="180" height="128" rx="8" fill="#ef4444" stroke="#991b1b" stroke-width="5"/>
        <polygon points="518,172 620,108 722,172" fill="#b91c1c"/>
        <rect x="592" y="226" width="56" height="70" fill="#fef2f2" stroke="#991b1b" stroke-width="4"/>
        <line x1="592" y1="226" x2="648" y2="296" stroke="#991b1b" stroke-width="4"/>
        <line x1="648" y1="226" x2="592" y2="296" stroke="#991b1b" stroke-width="4"/>
        <path d="M25,310 L470,310 M25,332 L470,332" stroke="#fef3c7" stroke-width="7" stroke-linecap="round"/>`;
    } else {
      // meadow default
      midFg = `
        <path d="M0,295 Q190,220 410,285 T800,270 L800,450 L0,450 Z" fill="#86efac"/>
        <path d="M0,348 Q240,305 520,355 T800,335 L800,450 L0,450 Z" fill="#22c55e"/>
        <path d="M120,325 Q390,345 480,450 L360,450 Q310,365 90,342 Z" fill="#fde68a" opacity="0.72"/>
        <rect x="82" y="218" width="24" height="90" rx="6" fill="#92400e"/>
        <circle cx="94" cy="196" r="46" fill="#16a34a"/>
        <circle cx="64" cy="212" r="30" fill="#22c55e"/>
        <circle cx="126" cy="212" r="30" fill="#22c55e"/>`;
    }

    return `<svg class="sw-scene-svg" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="swSky_${scene}_${skyMood}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${topC}"/>
          <stop offset="100%" stop-color="${botC}"/>
        </linearGradient>
      </defs>
      <rect width="800" height="450" fill="url(#swSky_${scene}_${skyMood})"/>
      ${scene !== 'kitchen' ? starsSvg + sunOrMoon : ''}
      ${midFg}
    </svg>`;
  }

  // ==================== SHARED CATALOG & STATE ====================
  let swCatalog = null;
  let swState = null;
  let activeStudent = null;
  let onStarsChangedCb = () => {};

  async function ensureCatalog() {
    if (swCatalog) return swCatalog;
    swCatalog = await api('/api/storyworld/catalog');
    return swCatalog;
  }

  async function loadStudentState(student) {
    activeStudent = student;
    const [cat, stRes] = await Promise.all([
      ensureCatalog(),
      api(`/api/students/${student.id}/storyworld`)
    ]);
    swCatalog = cat;
    swState = stRes.storyWorld;
    return swState;
  }

  function showToast(msg) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function burstStars(count = 26) {
    if (window.BrightSpeakGames && typeof window.BrightSpeakGames.burstConfetti === 'function') {
      window.BrightSpeakGames.burstConfetti(count);
    }
  }

  function openSwModal(title, sub, { dark = false } = {}) {
    const backdrop = document.getElementById('modal-storyworld');
    const dialog = document.getElementById('sw-modal-dialog');
    const tEl = document.getElementById('sw-modal-title');
    const sEl = document.getElementById('sw-modal-sub');
    if (tEl) tEl.textContent = title;
    if (sEl) sEl.textContent = sub || '';
    if (dialog) dialog.classList.toggle('bedtime-dark', Boolean(dark));
    if (backdrop) backdrop.classList.remove('hidden');
  }

  function closeSwModal() {
    stopNarration();
    stopBedtimeTimer();
    const curtain = document.getElementById('sw-dim-curtain');
    if (curtain) curtain.remove();
    const backdrop = document.getElementById('modal-storyworld');
    if (backdrop) backdrop.classList.add('hidden');
  }

  // ==================== 1. LOBBY COMPANION + DAILY QUEST + 4 PORTALS ====================
  async function mountLobbyWidgets(student, { onStarsChanged = () => {} } = {}) {
    activeStudent = student;
    onStarsChangedCb = onStarsChanged;
    const root = document.getElementById('stu-storyworld-root');
    if (!root) return;
    try {
      await loadStudentState(student);
      renderLobbyWidgets(root);
    } catch (err) {
      root.innerHTML = '';
      console.warn('StoryWorld lobby mount skipped:', err.message);
    }
  }

  function renderLobbyWidgets(root) {
    if (!root || !swState || !activeStudent) return;
    const pet = swState.pet;
    const quest = swState.dailyQuest;
    const unlockedCount = (swState.unlockedStickerIds || []).length;
    const totalStickers = (swState.stickers || []).length;
    const spriteUrl = activeStudent.avatarSpriteUrl || activeStudent.equippedCompanionUrl || '';
    const cleanSpriteUrl = spriteUrl ? `${BASE_PATH}${spriteUrl.startsWith('/') ? spriteUrl : '/' + spriteUrl}` : '';

    root.innerHTML = `
      <div class="sw-lobby-band">
        <!-- Interactive Companion Corner -->
        <div class="sw-pet-card">
          <button type="button" class="sw-pet-stage" id="sw-pet-stage-btn" title="แตะลูบหัวคู่หู!">
            ${cleanSpriteUrl
              ? `<img src="${esc(cleanSpriteUrl)}" alt="${esc(activeStudent.nickname)}" class="sw-pet-img" />`
              : `<span style="font-size:3rem">${esc(activeStudent.avatarEmoji || '🦁')}</span>`}
          </button>
          <div class="sw-pet-info">
            <div class="sw-pet-head">
              <b>🐾 คู่หูของหนู</b>
              <span class="sw-pet-lvl">Lv.${pet.level}</span>
              <span class="muted text-xs">❤️ ${pet.happiness}%</span>
            </div>
            <div class="sw-pet-bubble" id="sw-pet-bubble">${esc(pet.moodLabel)}</div>
            <div class="sw-pet-meters" title="XP คู่หู ${pet.xpIntoLevel}/${pet.xpForNext}">
              <span class="text-xs muted">XP</span>
              <div class="sw-meter-track"><div class="sw-meter-fill" style="width:${Math.round((pet.xpIntoLevel / pet.xpForNext) * 100)}%"></div></div>
              <span class="text-xs muted">${pet.xpIntoLevel}/${pet.xpForNext}</span>
            </div>
            <div class="sw-pet-actions">
              <button type="button" class="sw-mini-btn" id="sw-btn-pet">🤚 ลูบหัว</button>
              <button type="button" class="sw-mini-btn" id="sw-btn-feed">🍓 ให้อาหาร</button>
            </div>
          </div>
        </div>

        <!-- Daily Adventure Quest -->
        <div class="sw-quest-card">
          <div class="sw-quest-head">
            <h4>🎯 ภารกิจสนุกวันนี้</h4>
            <span class="sw-free-badge">${quest.completedCount}/${quest.totalCount} สำเร็จ</span>
          </div>
          <div class="sw-quest-list">
            ${quest.tasks.map((t) => `
              <div class="sw-quest-item ${t.done ? 'done' : ''}">
                <span>${t.done ? '✅' : t.emoji} ${esc(t.title)}</span>
                <span class="sw-quest-prog">${t.current}/${t.target}</span>
              </div>
            `).join('')}
          </div>
          ${quest.canClaimBonus
            ? `<button type="button" class="sw-claim-btn" id="sw-btn-claim-quest">🎁 เปิดกล่องสมบัติรับโบนัส +${quest.bonusStars} ⭐!</button>`
            : (quest.bonusClaimed
              ? '<div class="text-xs" style="color:#047857;font-weight:700;text-align:center">🎉 รับโบนัสภารกิจวันนี้ครบแล้ว เก่งมากครับ!</div>'
              : '<div class="text-xs muted" style="text-align:center">ทำครบทั้ง 3 ภารกิจ รับกล่องสมบัติโบนัส +5 ⭐ ฟรีทุกวัน!</div>')}
        </div>
      </div>

      <!-- 4 Monkey-Stories-Inspired Adventure Portals -->
      <section class="sw-world-section">
        <div class="sw-world-head">
          <h3>🌈 อาณาจักรนิทาน &amp; โฟนิกส์ <span class="sw-free-badge">เล่นฟรีทุกวัน 0 ฿</span></h3>
          <span class="muted text-xs">อ่านนิทานโต้ตอบ · ผสมเสียงโฟนิกส์ · ฟังนิทานก่อนนอน · สะสมสติกเกอร์</span>
        </div>
        <div class="sw-portals-grid">
          <button type="button" class="sw-portal stories" id="sw-open-stories">
            <span class="sw-portal-ico">📖</span>
            <span class="sw-portal-title">คลังนิทานมีชีวิต</span>
            <span class="sw-portal-sub">แตะของในภาพมีเสียง + อ่านทีละคำ + มินิเกม</span>
            <span class="sw-portal-pill">อ่านจบ ${swState.storiesCompletedCount}/${swState.totalStories} เรื่อง</span>
          </button>

          <button type="button" class="sw-portal phonics" id="sw-open-phonics">
            <span class="sw-portal-ico">🚂</span>
            <span class="sw-portal-title">รถไฟผสมเสียง</span>
            <span class="sw-portal-sub">Phonics Blending ลากเสียงรวมคำแบบเจ้าของภาษา</span>
            <span class="sw-portal-pill">ผ่านแล้ว ${swState.phonicsCompletedCount}/${swState.totalPhonicsUnits} ด่าน</span>
          </button>

          <button type="button" class="sw-portal bedtime" id="sw-open-bedtime">
            <span class="sw-portal-ico">🌙</span>
            <span class="sw-portal-title">นิทานเสียงก่อนนอน</span>
            <span class="sw-portal-sub">ฟังต่อเนื่อง + Sleep Timer + จอมืดถนอมสายตา</span>
            <span class="sw-portal-pill">🎧 ${swState.totalStories} เรื่อง</span>
          </button>

          <button type="button" class="sw-portal stickers" id="sw-open-stickers">
            <span class="sw-portal-ico">✨</span>
            <span class="sw-portal-title">สมุดสติกเกอร์</span>
            <span class="sw-portal-sub">แปะสติกเกอร์สร้างโลกนิทานของหนูเอง</span>
            <span class="sw-portal-pill">ปลดล็อก ${unlockedCount}/${totalStickers} ชิ้น</span>
          </button>
        </div>
      </section>
    `;

    const doPet = async (action) => {
      playSfx(action === 'feed' ? 'chime' : 'pop');
      const stage = document.getElementById('sw-pet-stage-btn');
      if (stage) {
        stage.classList.remove('happy-jump');
        void stage.offsetWidth;
        stage.classList.add('happy-jump');
        const h = document.createElement('span');
        h.className = 'sw-pet-hearts';
        h.textContent = action === 'feed' ? '🍓✨' : '💖';
        stage.appendChild(h);
        setTimeout(() => h.remove(), 900);
      }
      try {
        const r = await api(`/api/students/${activeStudent.id}/pet/interact`, {
          method: 'POST',
          body: JSON.stringify({ action })
        });
        swState.pet = r.pet;
        swState.dailyQuest = r.dailyQuest;
        const bub = document.getElementById('sw-pet-bubble');
        if (bub && r.speech) {
          bub.innerHTML = `<b>"${esc(r.speech.en)}"</b><br/><span class="muted text-xs">${esc(r.speech.th)}</span>`;
          speakText(r.speech.en, { teacherId: 'maya', pace: 'normal' });
        }
        setTimeout(() => renderLobbyWidgets(root), 1800);
      } catch (err) { showToast(`❌ ${err.message}`); }
    };

    document.getElementById('sw-pet-stage-btn').onclick = () => doPet('pet');
    document.getElementById('sw-btn-pet').onclick = () => doPet('pet');
    document.getElementById('sw-btn-feed').onclick = () => doPet('feed');

    const claimBtn = document.getElementById('sw-btn-claim-quest');
    if (claimBtn) {
      claimBtn.onclick = async () => {
        claimBtn.disabled = true;
        try {
          const r = await api(`/api/students/${activeStudent.id}/quests/claim`, { method: 'POST' });
          playSfx('fanfare');
          burstStars(40);
          swState = r.state;
          if (r.student) activeStudent = r.student;
          showToast(`🎁 เย้! รับโบนัสภารกิจประจำวัน +${r.starsAwarded} ⭐ สำเร็จ!`);
          onStarsChangedCb(r.student);
          renderLobbyWidgets(root);
        } catch (err) {
          showToast(`❌ ${err.message}`);
          claimBtn.disabled = false;
        }
      };
    }

    document.getElementById('sw-open-stories').onclick = () => openStoryLibrary();
    document.getElementById('sw-open-phonics').onclick = () => openPhonicsLab();
    document.getElementById('sw-open-bedtime').onclick = () => openBedtimePlayer();
    document.getElementById('sw-open-stickers').onclick = () => openStickerAlbum();
  }

  // ==================== 2. INTERACTIVE STORYBOOK LIBRARY & READER ====================
  async function openStoryLibrary(filterBand = 'all') {
    await ensureCatalog();
    openSwModal('📖 คลังนิทานมีชีวิต (Interactive Storybooks)', 'แตะสิ่งของในภาพเพื่อค้นหาคำศัพท์ · ไฮไลต์อ่านทีละคำ · มินิเกมหลังจบเรื่อง');
    const body = document.getElementById('sw-modal-body');
    const stories = swCatalog.stories || [];
    const filtered = filterBand === 'all' ? stories : stories.filter((s) => s.levelBand === filterBand);
    const progMap = (swState && swState.storyProgress) || {};

    const bandLabels = { all: '🌟 ทั้งหมด', starter: '🌱 Starter (Lv.0–1)', explorer: '🧭 Explorer (Lv.2–3)', hero: '🦸 Hero (Lv.4–6)' };

    body.innerHTML = `
      <div class="sw-filter-row">
        ${Object.entries(bandLabels).map(([k, lbl]) => `
          <button type="button" class="sw-filter-chip ${filterBand === k ? 'active' : ''}" data-sw-band="${k}">${lbl}</button>
        `).join('')}
      </div>
      <div class="sw-book-shelf">
        ${filtered.map((s) => {
          const pr = progMap[s.id];
          const done = pr && pr.completedCount > 0;
          return `
            <button type="button" class="sw-book-card" data-sw-story="${esc(s.id)}">
              <div class="sw-book-cover" style="background:linear-gradient(135deg, ${esc(s.themeColor)}22, ${esc(s.themeColor)}66)">
                <span class="sw-book-band">${esc(s.levelBand.toUpperCase())}</span>
                ${done ? '<span class="sw-book-done-badge">✓ อ่านจบแล้ว</span>' : ''}
                <span>${esc(s.coverEmoji)}</span>
              </div>
              <div class="sw-book-body">
                <div class="sw-book-title">${esc(s.title)}</div>
                <div class="sw-book-title-th">${esc(s.titleTh)}</div>
                <div class="sw-book-desc">${esc(s.summaryTh)}</div>
                <div class="sw-book-foot">
                  <span>📄 ${s.pageCount} หน้า · 🔍 ${s.hotspotCount} จุดลับ</span>
                  <span>${s.rewardSticker ? esc(s.rewardSticker.emoji) : '⭐'}</span>
                </div>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;

    body.querySelectorAll('[data-sw-band]').forEach((b) => {
      b.onclick = () => openStoryLibrary(b.dataset.swBand);
    });
    body.querySelectorAll('[data-sw-story]').forEach((b) => {
      b.onclick = () => {
        const story = stories.find((x) => x.id === b.dataset.swStory);
        if (story) openStoryReader(story);
      };
    });
  }

  function openStoryReader(story) {
    stopNarration();
    let pageIdx = 0;
    let showTh = true;
    let pace = 'normal';
    let autoRead = false;
    const foundHotspots = new Set();
    let unsyncedHotspots = 0;
    let activeCallout = null;

    openSwModal(`${story.coverEmoji} ${story.title}`, `${story.titleTh} · แตะวัตถุในฉากเพื่อค้นหาคำศัพท์ลับ!`);
    const body = document.getElementById('sw-modal-body');

    const syncHotspotsNow = async () => {
      if (!activeStudent || unsyncedHotspots <= 0) return;
      const delta = unsyncedHotspots;
      unsyncedHotspots = 0;
      try {
        const r = await api(`/api/students/${activeStudent.id}/stories/${story.id}/progress`, {
          method: 'POST',
          body: JSON.stringify({ pagesRead: pageIdx + 1, hotspotsFound: foundHotspots.size, newHotspots: delta, completed: false })
        });
        swState = r.state;
        renderLobbyWidgets(document.getElementById('stu-storyworld-root'));
      } catch (_) {}
    };

    const drawPage = (autoSpeakThisPage = false) => {
      stopNarration();
      const page = story.pages[pageIdx];
      const words = String(page.text || '').split(/\s+/).filter(Boolean);
      const pageHotspots = page.hotspots || [];
      const pageFoundCount = pageHotspots.filter((h) => foundHotspots.has(h.id)).length;

      body.innerHTML = `
        <div class="sw-reader-wrap">
          <div class="sw-reader-bar">
            <button type="button" class="btn btn-ghost btn-sm" id="sw-back-lib">← กลับคลังนิทาน</button>
            <div class="sw-page-dots">
              ${story.pages.map((_, i) => `<span class="sw-page-dot ${i === pageIdx ? 'active' : (i < pageIdx ? 'read' : '')}"></span>`).join('')}
              <span class="muted text-xs" style="margin-left:6px">หน้า ${pageIdx + 1}/${story.pages.length}</span>
            </div>
            <div class="row gap-xs center">
              <button type="button" class="btn btn-ghost btn-sm" id="sw-toggle-pace">${pace === 'slow' ? '🐢 ช้า' : '🐇 ปกติ'}</button>
              <button type="button" class="btn btn-ghost btn-sm" id="sw-toggle-th">${showTh ? '🇹🇭 ซ่อนแปล' : '🇹🇭 ดูแปล'}</button>
            </div>
          </div>

          <div class="sw-scene-canvas" id="sw-scene-canvas">
            ${buildSceneSvg(page.scene || story.sceneStyle, page.skyMood || 'sunny')}
            <div class="sw-scene-hud">
              <span class="sw-discover-pill">🔍 ค้นพบในหน้านี้ ${pageFoundCount}/${pageHotspots.length}</span>
              <span class="sw-discover-pill">👆 แตะวัตถุในภาพได้เลย!</span>
            </div>
            ${pageHotspots.map((h) => `
              <button type="button"
                class="sw-hotspot ${foundHotspots.has(h.id) ? 'discovered' : ''}"
                style="left:${h.x}%; top:${h.y}%"
                data-hs-id="${esc(h.id)}"
                title="${esc(h.word)}">
                <span class="em">${esc(h.emoji)}</span>
              </button>
            `).join('')}
            ${activeCallout ? `
              <div class="sw-hotspot-callout" id="sw-callout-box">
                <span class="sw-callout-em">${esc(activeCallout.emoji)}</span>
                <div>
                  <div><span class="sw-callout-word">${esc(activeCallout.word)}</span><span class="sw-callout-th">${esc(activeCallout.th)}</span></div>
                  <div class="sw-callout-say">${esc(activeCallout.say)}</div>
                </div>
              </div>
            ` : ''}
          </div>

          <div class="sw-text-paper">
            <div class="sw-karaoke-words" id="sw-karaoke-words">
              ${words.map((w, i) => `<button type="button" class="sw-word-tok" data-w-idx="${i}" data-w-raw="${esc(w)}">${esc(w)}</button>`).join('')}
            </div>
            ${showTh ? `<div class="sw-th-hint">🇹🇭 ${esc(page.th || '')}</div>` : ''}
          </div>

          <div class="sw-reader-controls">
            <button type="button" class="btn btn-ghost" id="sw-prev-page" ${pageIdx === 0 ? 'disabled' : ''}>◀ หน้าก่อน</button>
            <div class="row gap-xs center">
              <button type="button" class="btn btn-gold" id="sw-read-page">🔊 อ่านหน้านี้ให้ฟัง</button>
              <button type="button" class="btn ${autoRead ? 'btn-primary' : 'btn-secondary'}" id="sw-auto-read">
                ${autoRead ? '⏸️ หยุดอ่านอัตโนมัติ' : '▶️ อ่านอัตโนมัติ'}
              </button>
            </div>
            <button type="button" class="btn btn-primary" id="sw-next-page">
              ${pageIdx === story.pages.length - 1 ? '🎮 เล่นมินิเกมจบเรื่อง →' : 'หน้าถัดไป ▶'}
            </button>
          </div>
        </div>
      `;

      const highlightWord = (idx) => {
        body.querySelectorAll('.sw-word-tok').forEach((el) => {
          el.classList.toggle('speaking', Number(el.dataset.wIdx) === idx);
        });
      };

      const readCurrentPage = () => {
        speakText(page.text, {
          teacherId: story.voiceTeacherId || 'maya',
          pace,
          words,
          onWordIndex: highlightWord,
          onEnd: () => {
            if (autoRead) {
              if (pageIdx < story.pages.length - 1) {
                pageIdx += 1;
                activeCallout = null;
                playSfx('pageFlip');
                drawPage(true);
              } else {
                autoRead = false;
                syncHotspotsNow();
                openPostStoryQuiz(story, foundHotspots.size);
              }
            }
          }
        });
      };

      body.querySelectorAll('.sw-hotspot').forEach((btn) => {
        btn.onclick = () => {
          const hs = pageHotspots.find((x) => x.id === btn.dataset.hsId);
          if (!hs) return;
          const isNew = !foundHotspots.has(hs.id);
          foundHotspots.add(hs.id);
          if (isNew) unsyncedHotspots += 1;
          btn.classList.add('discovered');
          btn.classList.remove('anim-bounce', 'anim-spin', 'anim-wiggle', 'anim-float', 'anim-pulse');
          void btn.offsetWidth;
          btn.classList.add(`anim-${hs.anim || 'bounce'}`);
          playSfx(hs.sfx || 'pop');
          activeCallout = hs;
          const existing = document.getElementById('sw-callout-box');
          if (existing) existing.remove();
          const canvas = document.getElementById('sw-scene-canvas');
          if (canvas) {
            const box = document.createElement('div');
            box.className = 'sw-hotspot-callout';
            box.id = 'sw-callout-box';
            box.innerHTML = `
              <span class="sw-callout-em">${esc(hs.emoji)}</span>
              <div>
                <div><span class="sw-callout-word">${esc(hs.word)}</span><span class="sw-callout-th">${esc(hs.th)}</span></div>
                <div class="sw-callout-say">${esc(hs.say)}</div>
              </div>
            `;
            canvas.appendChild(box);
          }
          const pill = body.querySelector('.sw-discover-pill');
          if (pill) {
            const cnt = pageHotspots.filter((h) => foundHotspots.has(h.id)).length;
            pill.textContent = `🔍 ค้นพบในหน้านี้ ${cnt}/${pageHotspots.length}`;
          }
          speakText(`${hs.word}! ${hs.say}`, { teacherId: story.voiceTeacherId || 'maya', pace });
          if (unsyncedHotspots >= 2) syncHotspotsNow();
        };
      });

      body.querySelectorAll('.sw-word-tok').forEach((tok) => {
        tok.onclick = () => {
          const cleanWord = String(tok.dataset.wRaw || '').replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
          if (!cleanWord) return;
          playSfx('pop');
          highlightWord(Number(tok.dataset.wIdx));
          speakText(cleanWord, {
            teacherId: story.voiceTeacherId || 'maya',
            pace: 'slow',
            onEnd: () => highlightWord(-1)
          });
        };
      });

      document.getElementById('sw-back-lib').onclick = () => {
        stopNarration();
        syncHotspotsNow();
        openStoryLibrary();
      };
      document.getElementById('sw-toggle-pace').onclick = () => {
        pace = pace === 'normal' ? 'slow' : 'normal';
        drawPage(false);
      };
      document.getElementById('sw-toggle-th').onclick = () => {
        showTh = !showTh;
        drawPage(false);
      };
      document.getElementById('sw-read-page').onclick = () => {
        autoRead = false;
        readCurrentPage();
      };
      document.getElementById('sw-auto-read').onclick = () => {
        autoRead = !autoRead;
        if (autoRead) {
          drawPage(true);
        } else {
          stopNarration();
          drawPage(false);
        }
      };
      document.getElementById('sw-prev-page').onclick = () => {
        if (pageIdx > 0) {
          pageIdx -= 1;
          activeCallout = null;
          playSfx('pageFlip');
          drawPage(false);
        }
      };
      document.getElementById('sw-next-page').onclick = () => {
        syncHotspotsNow();
        if (pageIdx < story.pages.length - 1) {
          pageIdx += 1;
          activeCallout = null;
          playSfx('pageFlip');
          drawPage(autoRead);
        } else {
          autoRead = false;
          openPostStoryQuiz(story, foundHotspots.size);
        }
      };

      if (autoSpeakThisPage) readCurrentPage();
    };

    drawPage(false);
  }

  function openPostStoryQuiz(story, hotspotsFoundCount) {
    stopNarration();
    const qs = story.comprehension || [];
    let qIdx = 0;
    let score = 0;
    let locked = false;

    openSwModal(`🎮 มินิเกมหลังจบเรื่อง: ${story.title}`, 'ตอบคำถามสนุกๆ 3 ข้อเพื่อรับดาวและสติกเกอร์ประจำนิทาน!');
    const body = document.getElementById('sw-modal-body');

    const drawQ = () => {
      if (qIdx >= qs.length) {
        finishStoryAndCelebrate(story, score, qs.length, hotspotsFoundCount);
        return;
      }
      locked = false;
      const q = qs[qIdx];
      let headerHtml = '';
      if (q.type === 'tap-vocab') {
        headerHtml = `
          <div class="muted text-xs">มินิเกม ${qIdx + 1}/${qs.length} · จับคู่คำศัพท์จากนิทาน</div>
          <h3>${esc(q.promptEn)}</h3>
          <div class="muted">${esc(q.promptTh)}</div>
          <div><button type="button" class="btn btn-gold btn-sm mt-xs" id="sw-q-speak">🔊 ฟังเสียงคำถาม</button></div>
        `;
      } else if (q.type === 'story-quiz') {
        headerHtml = `
          <div class="muted text-xs">มินิเกม ${qIdx + 1}/${qs.length} · คำถามความเข้าใจเนื้อเรื่อง</div>
          <h3>${esc(q.promptEn)}</h3>
          <div class="muted">${esc(q.promptTh)}</div>
          <div><button type="button" class="btn btn-gold btn-sm mt-xs" id="sw-q-speak">🔊 ฟังคำถาม</button></div>
        `;
      } else {
        headerHtml = `
          <div class="muted text-xs">มินิเกม ${qIdx + 1}/${qs.length} · เติมคำที่หายไปในประโยค</div>
          <h3 style="font-size:1.35rem">${esc(q.sentenceBefore)} <span style="color:#ff6b35;border-bottom:3px dashed #ff6b35;padding:0 10px">_____</span> ${esc(q.sentenceAfter)}</h3>
          <div class="muted">🇹🇭 ${esc(q.thHint || '')}</div>
        `;
      }

      body.innerHTML = `
        <div class="sw-quiz-box">
          ${headerHtml}
          <div class="sw-quiz-options">
            ${(q.options || []).map((opt, idx) => `
              <button type="button" class="sw-quiz-opt" data-opt-idx="${idx}">
                <span class="em">${esc(opt.emoji || '✨')}</span>
                <span>${esc(opt.word || opt.label || '')}</span>
                ${opt.th ? `<span class="muted text-xs">${esc(opt.th)}</span>` : ''}
              </button>
            `).join('')}
          </div>
        </div>
      `;

      const speakBtn = document.getElementById('sw-q-speak');
      if (speakBtn) {
        speakBtn.onclick = () => speakText(q.promptEn || q.targetWord || '', { teacherId: story.voiceTeacherId || 'maya', pace: 'slow' });
      }
      if (q.promptEn) speakText(q.promptEn, { teacherId: story.voiceTeacherId || 'maya', pace: 'slow' });

      body.querySelectorAll('.sw-quiz-opt').forEach((btn) => {
        btn.onclick = () => {
          if (locked) return;
          const opt = q.options[Number(btn.dataset.optIdx)];
          if (opt && opt.correct) {
            locked = true;
            score += 1;
            btn.classList.add('correct');
            playSfx('chime');
            burstStars(14);
            setTimeout(() => { qIdx += 1; drawQ(); }, 850);
          } else {
            btn.classList.add('wrong');
            playSfx('wrong');
            setTimeout(() => btn.classList.remove('wrong'), 450);
          }
        };
      });
    };

    drawQ();
  }

  async function finishStoryAndCelebrate(story, score, total, hotspotsFound) {
    playSfx('fanfare');
    burstStars(42);
    const body = document.getElementById('sw-modal-body');
    body.innerHTML = '<div class="muted" style="padding:32px;text-align:center">⏳ กำลังบันทึกรางวัลและสติกเกอร์...</div>';
    let res = { starsAwarded: 0, newlyUnlockedSticker: null };
    if (activeStudent) {
      try {
        res = await api(`/api/students/${activeStudent.id}/stories/${story.id}/progress`, {
          method: 'POST',
          body: JSON.stringify({
            pagesRead: story.pages.length,
            hotspotsFound,
            newHotspots: 0,
            completed: true,
            quizScore: score
          })
        });
        swState = res.state;
        if (res.student) activeStudent = res.student;
        onStarsChangedCb(res.student);
        renderLobbyWidgets(document.getElementById('stu-storyworld-root'));
      } catch (_) {}
    }

    const stk = res.newlyUnlockedSticker || story.rewardSticker;
    const starChipText = res.starsAwarded > 0
      ? `⭐ รับเพิ่ม +${res.starsAwarded} ดาว`
      : (res.alreadyRewardedToday
        ? '✨ วันนี้รับดาวจากเรื่องนี้แล้ว · กลับมาเล่นรับใหม่พรุ่งนี้นะ!'
        : (res.rewardCapReached ? '✨ ครบโควตาดาวนิทานวันนี้แล้ว · ฝึกอ่านต่อได้ตลอดเลย!' : '⭐ อ่านจบสำเร็จ!'));
    body.innerHTML = `
      <div class="sw-victory-card">
        <div style="font-size:4.2rem">🏆</div>
        <h2>ยอดเยี่ยมมาก! อ่านจบ "${esc(story.titleTh)}" แล้ว!</h2>
        <div class="row center gap-sm" style="justify-content:center;flex-wrap:wrap">
          <span class="shop-wallet-pill gold">${starChipText}</span>
          <span class="shop-wallet-pill">🎮 มินิเกม ${score}/${total}</span>
          <span class="shop-wallet-pill">🔍 ค้นพบ ${hotspotsFound} จุด</span>
        </div>
        ${stk ? `
          <div class="sw-sticker-unlock-box">
            <span class="sw-sticker-unlock-em">${esc(stk.emoji)}</span>
            <div style="text-align:left">
              <div class="text-xs" style="color:#047857;font-weight:800">${res.newlyUnlockedSticker ? '✨ ปลดล็อกสติกเกอร์ใหม่!' : '✨ สติกเกอร์ประจำนิทาน (สะสมแล้ว)'}</div>
              <b>${esc(stk.name)}</b>
              <div class="muted text-xs">${esc(stk.enName)} · เอาไปแปะในสมุดสติกเกอร์ได้เลย!</div>
            </div>
          </div>
        ` : ''}
        <div class="row center gap-sm mt-sm" style="justify-content:center;flex-wrap:wrap">
          <button type="button" class="btn btn-primary" id="sw-win-stickers">✨ ไปแปะสติกเกอร์เลย</button>
          <button type="button" class="btn btn-gold" id="sw-win-library">📖 อ่านเรื่องอื่นต่อ</button>
          <button type="button" class="btn btn-ghost" id="sw-win-close">กลับหน้าแรก</button>
        </div>
      </div>
    `;
    document.getElementById('sw-win-stickers').onclick = () => openStickerAlbum();
    document.getElementById('sw-win-library').onclick = () => openStoryLibrary();
    document.getElementById('sw-win-close').onclick = () => closeSwModal();
  }

  // ==================== 3. PHONICS BLENDING TRAIN LAB ====================
  async function openPhonicsLab() {
    await ensureCatalog();
    openSwModal('🚂 โรงงานผสมเสียงโฟนิกส์ (Monkey Phonics Lab)', 'เลือกด่านเพื่อต่อรถไฟผสมเสียงทีละหน่วยเสียง + ควิซทายคำรับสติกเกอร์!');
    const body = document.getElementById('sw-modal-body');
    const units = swCatalog.phonicsUnits || [];
    const progMap = (swState && swState.phonicsProgress) || {};

    body.innerHTML = `
      <div class="sw-phonics-units">
        ${units.map((u) => {
          const pr = progMap[u.id];
          const done = pr && pr.blendsCompleted > 0;
          return `
            <button type="button" class="sw-unit-card" data-ph-unit="${esc(u.id)}" style="border-top:6px solid ${esc(u.color)}">
              <div class="row between center">
                <span style="font-size:2.4rem">${esc(u.badgeEmoji)}</span>
                ${done ? `<span class="status-chip completed">✓ ผ่านแล้ว (${pr.bestScore}/${u.words.length})</span>` : `<span class="status-chip">Lv.${u.minLevel}–${u.maxLevel}</span>`}
              </div>
              <div style="font-weight:800;font-size:1.04rem;color:#1c2541">${esc(u.title)}</div>
              <div style="font-weight:700;font-size:0.86rem;color:${esc(u.color)}">${esc(u.titleTh)}</div>
              <div class="muted text-xs">${esc(u.descriptionTh)}</div>
              <div class="row between center mt-xs text-xs" style="font-weight:700;color:#475569">
                <span>🔤 ${u.words.length} คำฝึกผสมเสียง</span>
                <span>รางวัล ${esc(u.rewardSticker.emoji)}</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;

    body.querySelectorAll('[data-ph-unit]').forEach((b) => {
      b.onclick = () => {
        const unit = units.find((x) => x.id === b.dataset.phUnit);
        if (unit) openPhonicsUnitPlayer(unit);
      };
    });
  }

  function openPhonicsUnitPlayer(unit) {
    stopNarration();
    let wordIdx = 0;
    let phase = 'train'; // 'train' -> 'quiz' -> 'done'
    let tappedSet = new Set();
    let blended = false;
    let speechMsg = '';
    let quizIdx = 0;
    let quizScore = 0;

    openSwModal(`${unit.badgeEmoji} ${unit.title}`, `${unit.titleTh} · แตะโบกี้ทีละเสียงแล้วกดรวมคำ!`);
    const body = document.getElementById('sw-modal-body');

    const drawTrain = () => {
      const w = unit.words[wordIdx];
      const allTapped = tappedSet.size >= w.phonemes.length;

      body.innerHTML = `
        <div class="stack gap-sm">
          <div class="row between center">
            <button type="button" class="btn btn-ghost btn-sm" id="ph-back">← เลือกด่านอื่น</button>
            <span class="status-chip">คำที่ ${wordIdx + 1} / ${unit.words.length}</span>
            <button type="button" class="btn btn-secondary btn-sm" id="ph-skip-quiz">🎯 ไปทายคำเลย</button>
          </div>

          <div class="sw-train-stage">
            <div class="muted text-sm" style="font-weight:700">
              ${blended ? '🎉 ผสมเสียงสำเร็จแล้ว!' : '👇 แตะโบกี้ทีละตู้เพื่อฟังเสียงโฟนิกส์ แล้วกดปุ่มผสมเสียง!'}
            </div>

            <div class="sw-train-cars ${blended ? 'blended' : ''}" id="ph-cars">
              ${w.phonemes.map((ph, idx) => `
                <button type="button" class="sw-phoneme-car ${tappedSet.has(idx) ? 'tapped' : ''}" data-ph-idx="${idx}">
                  <span>${esc(ph.tile)}</span>
                  <small>${esc(ph.sound)}</small>
                </button>
              `).join('')}
            </div>

            <div class="row center gap-sm" style="justify-content:center;flex-wrap:wrap">
              <button type="button" class="btn btn-gold btn-lg" id="ph-blend-btn">
                🚂 ${blended ? `ฟังซ้ำ: "${esc(w.word)}"` : 'ผสมเสียงรวมคำ! (Blend!)'}
              </button>
              ${blended ? `<button type="button" class="btn btn-secondary" id="ph-mic-btn">🎙️ ลองออกเสียง</button>` : ''}
            </div>

            ${blended ? `
              <div class="sw-blend-reveal">
                <span class="em">${esc(w.emoji)}</span>
                <div style="text-align:left">
                  <div style="font-size:1.45rem;font-weight:900;color:#1c2541">${esc(w.word)} <span style="font-size:0.95rem;color:#7c3aed">${esc(w.ipa)}</span></div>
                  <div style="font-weight:700;color:#059669">🇹🇭 ${esc(w.th)}</div>
                  <div class="text-sm" style="color:#334155;margin-top:2px">"${esc(w.exampleEn)}"</div>
                  <div class="muted text-xs">${esc(w.exampleTh)}</div>
                </div>
              </div>
              ${speechMsg ? `<div class="status-chip completed">${esc(speechMsg)}</div>` : ''}
            ` : ''}

            <div class="row center gap-sm" style="justify-content:center">
              <button type="button" class="btn btn-ghost btn-sm" id="ph-prev" ${wordIdx === 0 ? 'disabled' : ''}>◀ คำก่อนหน้า</button>
              <button type="button" class="btn btn-primary" id="ph-next">
                ${wordIdx === unit.words.length - 1 ? '🎯 เข้าควิซทายเสียงรับสติกเกอร์ →' : 'คำถัดไป ▶'}
              </button>
            </div>
          </div>
        </div>
      `;

      body.querySelectorAll('.sw-phoneme-car').forEach((btn) => {
        btn.onclick = () => {
          const i = Number(btn.dataset.phIdx);
          const ph = w.phonemes[i];
          tappedSet.add(i);
          btn.classList.add('tapped');
          playSfx('pop');
          speakText(ph.speak || ph.tile, { teacherId: 'maya', pace: 'slow' });
        };
      });

      document.getElementById('ph-blend-btn').onclick = () => {
        w.phonemes.forEach((_, i) => tappedSet.add(i));
        blended = true;
        playSfx('chime');
        burstStars(12);
        drawTrain();
        const blendText = `${w.phonemes.map((p) => p.speak).join(', ')}. ${w.word}! ${w.exampleEn}`;
        speakText(blendText, { teacherId: 'maya', pace: 'slow' });
      };

      const micBtn = document.getElementById('ph-mic-btn');
      if (micBtn) {
        micBtn.onclick = () => {
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SR) {
            showToast('เบราว์เซอร์นี้ไม่รองรับไมค์ตรวจเสียง ลองออกเสียงตามดังๆ ได้เลยครับ!');
            return;
          }
          const rec = new SR();
          rec.lang = 'en-US';
          rec.interimResults = false;
          micBtn.disabled = true;
          micBtn.textContent = '🎤 กำลังฟัง... พูดเลย!';
          rec.onresult = (ev) => {
            const heard = String(ev.results?.[0]?.[0]?.transcript || '').toLowerCase();
            const matched = heard.includes(w.word.toLowerCase());
            if (matched) {
              playSfx('fanfare');
              burstStars(16);
              speechMsg = `🌟 เยี่ยมมาก! ระบบได้ยิน "${heard}" ชัดแจ๋ว!`;
            } else {
              playSfx('pop');
              speechMsg = `👏 เก่งมากที่กล้าพูด! (ได้ยิน "${heard}" — ลองพูด "${w.word}" อีกรอบได้นะ)`;
            }
            drawTrain();
          };
          rec.onerror = () => {
            micBtn.disabled = false;
            micBtn.textContent = '🎙️ ลองออกเสียง';
          };
          rec.start();
        };
      }

      document.getElementById('ph-back').onclick = () => openPhonicsLab();
      document.getElementById('ph-skip-quiz').onclick = () => { phase = 'quiz'; drawQuiz(); };
      document.getElementById('ph-prev').onclick = () => {
        if (wordIdx > 0) { wordIdx -= 1; tappedSet = new Set(); blended = false; speechMsg = ''; drawTrain(); }
      };
      document.getElementById('ph-next').onclick = () => {
        if (wordIdx < unit.words.length - 1) {
          wordIdx += 1; tappedSet = new Set(); blended = false; speechMsg = '';
          playSfx('pageFlip');
          drawTrain();
        } else {
          phase = 'quiz';
          drawQuiz();
        }
      };

      if (allTapped && !blended) {
        const b = document.getElementById('ph-blend-btn');
        if (b) b.classList.add('sw-claim-btn');
      }
    };

    const drawQuiz = () => {
      const quizWords = unit.words.slice(0, 4);
      if (quizIdx >= quizWords.length) {
        finishPhonics(unit, quizScore, quizWords.length);
        return;
      }
      const target = quizWords[quizIdx];
      const opts = [
        { word: target.word, emoji: target.emoji, th: target.th, correct: true },
        ...(target.distractors || []).slice(0, 2).map((d) => ({ ...d, correct: false }))
      ].sort(() => Math.random() - 0.5);
      let locked = false;

      body.innerHTML = `
        <div class="sw-quiz-box">
          <div class="muted text-xs">ควิซฟังเสียงผสมคำ ${quizIdx + 1}/${quizWords.length}</div>
          <h3>🚂 เสียง "${target.phonemes.map((p) => p.sound).join(' + ')}" คือคำไหน?</h3>
          <div><button type="button" class="btn btn-gold" id="ph-q-hear">🔊 ฟังเสียงโฟนิกส์</button></div>
          <div class="sw-quiz-options">
            ${opts.map((o, i) => `
              <button type="button" class="sw-quiz-opt" data-ph-opt="${i}">
                <span class="em">${esc(o.emoji)}</span>
                <span>${esc(o.word)}</span>
                <span class="muted text-xs">${esc(o.th)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;

      const sayPrompt = () => speakText(`${target.phonemes.map((p) => p.speak).join(', ')}. ${target.word}`, { teacherId: 'maya', pace: 'slow' });
      document.getElementById('ph-q-hear').onclick = sayPrompt;
      sayPrompt();

      body.querySelectorAll('[data-ph-opt]').forEach((btn) => {
        btn.onclick = () => {
          if (locked) return;
          const o = opts[Number(btn.dataset.phOpt)];
          if (o && o.correct) {
            locked = true;
            quizScore += 1;
            btn.classList.add('correct');
            playSfx('chime');
            burstStars(14);
            setTimeout(() => { quizIdx += 1; drawQuiz(); }, 800);
          } else {
            btn.classList.add('wrong');
            playSfx('wrong');
            setTimeout(() => btn.classList.remove('wrong'), 450);
          }
        };
      });
    };

    const finishPhonics = async (u, score, total) => {
      playSfx('fanfare');
      burstStars(38);
      let res = { starsAwarded: 0, newlyUnlockedSticker: null };
      if (activeStudent) {
        try {
          res = await api(`/api/students/${activeStudent.id}/phonics/${u.id}/complete`, {
            method: 'POST',
            body: JSON.stringify({ score, total })
          });
          swState = res.state;
          if (res.student) activeStudent = res.student;
          onStarsChangedCb(res.student);
          renderLobbyWidgets(document.getElementById('stu-storyworld-root'));
        } catch (_) {}
      }
      const stk = res.newlyUnlockedSticker || u.rewardSticker;
      const passedQuiz = res.passed !== false && score >= Math.ceil(total * 0.5);
      const phStarText = res.starsAwarded > 0
        ? `⭐ รับเพิ่ม +${res.starsAwarded} ดาว`
        : (!passedQuiz
          ? '💪 อีกนิดเดียว! ตอบถูกอย่างน้อยครึ่งหนึ่งเพื่อรับดาวนะ'
          : (res.alreadyRewardedToday
            ? '✨ วันนี้รับดาวจากด่านนี้แล้ว · ฝึกออกเสียงซ้ำได้ตลอด!'
            : (res.rewardCapReached ? '✨ ครบโควตาดาวโฟนิกส์วันนี้แล้ว · กลับมาเก็บใหม่พรุ่งนี้นะ!' : '⭐ ฝึกจบแล้ว!')));
      body.innerHTML = `
        <div class="sw-victory-card">
          <div style="font-size:4rem">${passedQuiz ? '🚂🌟' : '🚂💪'}</div>
          <h2>${passedQuiz ? `ผ่านด่าน "${esc(u.titleTh)}" แล้ว!` : `เก่งมากที่ลองเล่น "${esc(u.titleTh)}"!`}</h2>
          <div class="row center gap-sm" style="justify-content:center;flex-wrap:wrap">
            <span class="shop-wallet-pill gold">${phStarText}</span>
            <span class="shop-wallet-pill">🎯 คะแนนควิซ ${score}/${total}</span>
          </div>
          ${stk ? `
            <div class="sw-sticker-unlock-box">
              <span class="sw-sticker-unlock-em">${esc(stk.emoji)}</span>
              <div style="text-align:left">
                <div class="text-xs" style="color:#047857;font-weight:800">${res.newlyUnlockedSticker ? '✨ ปลดล็อกสติกเกอร์โฟนิกส์ใหม่!' : '✨ สติกเกอร์ประจำด่าน'}</div>
                <b>${esc(stk.name)}</b>
              </div>
            </div>
          ` : ''}
          <div class="row center gap-sm mt-sm" style="justify-content:center">
            <button type="button" class="btn btn-primary" id="ph-win-stk">✨ ไปสมุดสติกเกอร์</button>
            <button type="button" class="btn btn-gold" id="ph-win-more">🚂 เล่นด่านอื่นต่อ</button>
          </div>
        </div>
      `;
      document.getElementById('ph-win-stk').onclick = () => openStickerAlbum();
      document.getElementById('ph-win-more').onclick = () => openPhonicsLab();
    };

    drawTrain();
  }

  // ==================== 4. BEDTIME AUDIOBOOK PLAYER + SLEEP TIMER ====================
  let sleepInterval = null;
  let sleepEndsAt = 0;
  let sleepMode = 'off'; // 'off' | 'end-of-story' | 'minutes'

  function stopBedtimeTimer() {
    if (sleepInterval) { clearInterval(sleepInterval); sleepInterval = null; }
    sleepEndsAt = 0;
    sleepMode = 'off';
  }

  async function openBedtimePlayer() {
    await ensureCatalog();
    stopNarration();
    stopBedtimeTimer();
    const stories = swCatalog.stories || [];
    let storyIdx = 0;
    let pageIdx = 0;
    let playing = false;

    openSwModal('🌙 นิทานเสียงก่อนนอน (Bedtime Audiobooks)', 'ฟังนิทานภาษาอังกฤษเสียงนุ่มนวล · ตั้งเวลาปิดอัตโนมัติ · โหมดจอมืดถนอมสายตา', { dark: true });
    const body = document.getElementById('sw-modal-body');

    const updateTimerText = () => {
      const el = document.getElementById('bt-timer-status');
      const dimEl = document.getElementById('sw-dim-timer');
      let txt = '⏰ ตัวตั้งเวลาปิด: ปิดอยู่';
      if (sleepMode === 'end-of-story') txt = '⏰ จะหยุดเมื่อจบเรื่องนี้';
      else if (sleepMode === 'minutes' && sleepEndsAt > Date.now()) {
        const sec = Math.max(0, Math.ceil((sleepEndsAt - Date.now()) / 1000));
        const m = Math.floor(sec / 60);
        const s = String(sec % 60).padStart(2, '0');
        txt = `⏰ ปิดอัตโนมัติใน ${m}:${s}`;
      }
      if (el) el.textContent = txt;
      if (dimEl) dimEl.textContent = txt;
    };

    const setSleepTimer = (mode, mins = 0) => {
      stopBedtimeTimer();
      sleepMode = mode;
      if (mode === 'minutes' && mins > 0) {
        sleepEndsAt = Date.now() + mins * 60 * 1000;
        sleepInterval = setInterval(() => {
          updateTimerText();
          if (Date.now() >= sleepEndsAt) {
            playing = false;
            stopNarration();
            stopBedtimeTimer();
            const curtain = document.getElementById('sw-dim-curtain');
            if (curtain) curtain.remove();
            showToast('🌙 ครบเวลานอนแล้ว หยุดนิทานเสียงให้เรียบร้อยครับ ฝันดีนะ!');
            draw();
          }
        }, 1000);
      }
      updateTimerText();
    };

    const playCurrentStep = () => {
      if (!playing) return;
      const st = stories[storyIdx];
      const pg = st && st.pages[pageIdx];
      if (!st || !pg) { playing = false; draw(); return; }
      draw();
      speakText(pg.text, {
        teacherId: st.voiceTeacherId || 'maya',
        pace: 'bedtime',
        onEnd: () => {
          if (!playing) return;
          if (pageIdx < st.pages.length - 1) {
            pageIdx += 1;
            setTimeout(playCurrentStep, 900);
          } else if (sleepMode === 'end-of-story') {
            playing = false;
            stopBedtimeTimer();
            showToast('🌙 จบนิทานเรื่องนี้แล้ว ฝันดีนะครับ!');
            draw();
          } else {
            storyIdx = (storyIdx + 1) % stories.length;
            pageIdx = 0;
            setTimeout(playCurrentStep, 1400);
          }
        }
      });
    };

    const openDimCurtain = () => {
      const existing = document.getElementById('sw-dim-curtain');
      if (existing) existing.remove();
      const st = stories[storyIdx];
      const div = document.createElement('div');
      div.id = 'sw-dim-curtain';
      div.className = 'sw-dim-curtain';
      div.innerHTML = `
        <div class="sw-dim-moon">🌙✨</div>
        <h3 style="color:#fde68a;font-weight:700">โหมดถนอมสายตาก่อนนอน</h3>
        <div style="color:#cbd5e1;font-size:0.95rem">กำลังเล่น: ${esc(st ? st.titleTh : '')}</div>
        <div id="sw-dim-timer" style="color:#94a3b8;font-size:0.86rem"></div>
        <div class="row center gap-sm mt-md">
          <button type="button" class="btn btn-gold" id="sw-dim-toggle-play">${playing ? '⏸️ พักเสียง' : '▶️ เล่นต่อ'}</button>
          <button type="button" class="btn btn-ghost" style="color:#fff;background:rgba(255,255,255,0.14)" id="sw-dim-exit">💡 เปิดหน้าจอปกติ</button>
        </div>
      `;
      document.body.appendChild(div);
      updateTimerText();
      document.getElementById('sw-dim-toggle-play').onclick = () => {
        playing = !playing;
        if (playing) playCurrentStep();
        else stopNarration();
        document.getElementById('sw-dim-toggle-play').textContent = playing ? '⏸️ พักเสียง' : '▶️ เล่นต่อ';
      };
      document.getElementById('sw-dim-exit').onclick = () => div.remove();
    };

    const draw = () => {
      const st = stories[storyIdx] || stories[0];
      const pg = st.pages[pageIdx] || st.pages[0];
      body.innerHTML = `
        <div class="sw-bedtime-shell">
          <div class="sw-bedtime-now">
            <div class="sw-bedtime-cover">${esc(st.coverEmoji)}</div>
            <h3 style="color:#fde68a">${esc(st.title)}</h3>
            <div style="color:#cbd5e1;font-size:0.9rem">${esc(st.titleTh)} · หน้า ${pageIdx + 1}/${st.pages.length}</div>
            <div class="sw-bedtime-line">${esc(pg.text)}</div>
            <div style="color:#94a3b8;font-size:0.82rem;margin-top:6px">🇹🇭 ${esc(pg.th)}</div>

            <div class="sw-bedtime-controls">
              <button type="button" class="btn btn-ghost" style="color:#fff;background:rgba(255,255,255,0.12)" id="bt-prev">⏮️ เรื่องก่อน</button>
              <button type="button" class="btn btn-gold btn-lg" id="bt-play">${playing ? '⏸️ หยุดชั่วคราว' : '▶️ เล่นนิทานเสียง'}</button>
              <button type="button" class="btn btn-ghost" style="color:#fff;background:rgba(255,255,255,0.12)" id="bt-next">⏭️ เรื่องถัดไป</button>
              <button type="button" class="btn btn-primary" id="bt-dim">🌙 พักหน้าจอถนอมสายตา</button>
            </div>

            <div class="sw-bedtime-timer-row">
              <span class="text-xs" style="color:#cbd5e1" id="bt-timer-status"></span>
            </div>
            <div class="sw-bedtime-timer-row">
              <button type="button" class="sw-timer-chip ${sleepMode === 'off' ? 'active' : ''}" data-tm="off">ไม่ตั้งเวลา</button>
              <button type="button" class="sw-timer-chip ${sleepMode === 'end-of-story' ? 'active' : ''}" data-tm="end-of-story">จบเรื่องนี้</button>
              <button type="button" class="sw-timer-chip" data-tm="5">5 นาที</button>
              <button type="button" class="sw-timer-chip" data-tm="10">10 นาที</button>
              <button type="button" class="sw-timer-chip" data-tm="15">15 นาที</button>
              <button type="button" class="sw-timer-chip" data-tm="30">30 นาที</button>
            </div>
          </div>

          <div class="sw-bedtime-playlist">
            ${stories.map((s, idx) => `
              <button type="button" class="sw-audio-row ${idx === storyIdx ? 'active' : ''}" data-bt-idx="${idx}">
                <span style="font-size:1.8rem">${esc(s.coverEmoji)}</span>
                <div style="min-width:0">
                  <div style="font-weight:700;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.title)}</div>
                  <div style="font-size:0.75rem;color:#94a3b8">${esc(s.titleTh)}</div>
                </div>
              </button>
            `).join('')}
          </div>
        </div>
      `;

      updateTimerText();
      document.getElementById('bt-play').onclick = () => {
        playing = !playing;
        if (playing) playCurrentStep();
        else { stopNarration(); draw(); }
      };
      document.getElementById('bt-prev').onclick = () => {
        storyIdx = (storyIdx - 1 + stories.length) % stories.length;
        pageIdx = 0;
        if (playing) playCurrentStep(); else draw();
      };
      document.getElementById('bt-next').onclick = () => {
        storyIdx = (storyIdx + 1) % stories.length;
        pageIdx = 0;
        if (playing) playCurrentStep(); else draw();
      };
      document.getElementById('bt-dim').onclick = () => openDimCurtain();
      body.querySelectorAll('[data-tm]').forEach((b) => {
        b.onclick = () => {
          const v = b.dataset.tm;
          if (v === 'off' || v === 'end-of-story') setSleepTimer(v);
          else setSleepTimer('minutes', Number(v));
          draw();
        };
      });
      body.querySelectorAll('[data-bt-idx]').forEach((b) => {
        b.onclick = () => {
          storyIdx = Number(b.dataset.btIdx);
          pageIdx = 0;
          playing = true;
          playCurrentStep();
        };
      });
    };

    draw();
  }

  // ==================== 5. STICKER WORLD ALBUM (INTERACTIVE DRAG & SAVE) ====================
  async function openStickerAlbum(initialSceneId = 'scene-meadow') {
    await ensureCatalog();
    if (activeStudent) await loadStudentState(activeStudent);
    const scenes = swCatalog.stickerScenes || [];
    let currentSceneId = initialSceneId;
    let placements = ((swState && swState.stickerScenes && swState.stickerScenes[currentSceneId]) || []).map((p) => ({ ...p }));
    let selectedUid = null;

    openSwModal('✨ สมุดสติกเกอร์ของฉัน (Sticker World Album)', 'แตะสติกเกอร์ด้านล่างเพื่อวางลงฉาก · ลากย้ายตำแหน่ง · กดบันทึกเก็บไว้ดูได้ตลอด!');
    const body = document.getElementById('sw-modal-body');

    const saveCurrentScene = async (silent = false) => {
      if (!activeStudent) return;
      try {
        const r = await api(`/api/students/${activeStudent.id}/stickers/scene`, {
          method: 'POST',
          body: JSON.stringify({ sceneId: currentSceneId, placements })
        });
        swState = r.state;
        if (!silent) {
          playSfx('chime');
          showToast('💾 บันทึกฉากสติกเกอร์เรียบร้อยแล้วครับ!');
        }
      } catch (err) {
        if (!silent) showToast(`❌ ${err.message}`);
      }
    };

    const draw = () => {
      const stickers = (swState && swState.stickers) || [];
      const unlocked = stickers.filter((s) => s.unlocked);
      const selObj = placements.find((p) => p.uid === selectedUid) || null;

      body.innerHTML = `
        <div class="sw-sticker-scene-bar">
          <div class="row gap-xs center">
            ${scenes.map((sc) => `
              <button type="button" class="sw-filter-chip ${sc.id === currentSceneId ? 'active' : ''}" data-sc-id="${esc(sc.id)}">
                ${esc(sc.emoji)} ${esc(sc.title)}
              </button>
            `).join('')}
          </div>
          <div class="row gap-xs center">
            <button type="button" class="btn btn-ghost btn-sm" id="stk-clear">🧹 ล้างฉาก</button>
            <button type="button" class="btn btn-gold btn-sm" id="stk-save">💾 บันทึกฉาก</button>
          </div>
        </div>

        <div class="sw-sticker-canvas ${esc(currentSceneId)}" id="stk-canvas">
          ${placements.map((p) => `
            <div class="sw-placed-sticker ${p.uid === selectedUid ? 'selected' : ''}"
              data-uid="${esc(p.uid)}"
              style="left:${p.x}%; top:${p.y}%; transform:translate(-50%,-50%) scale(${p.scale || 1}) rotate(${p.rot || 0}deg)">
              ${esc(p.emoji)}
            </div>
          `).join('')}
          ${!placements.length ? '<div style="position:absolute;inset:0;display:grid;place-items:center;pointer-events:none"><span class="sw-discover-pill">👆 แตะสติกเกอร์ด้านล่างเพื่อเอามาแปะบนฉากนี้เลย!</span></div>' : ''}
        </div>

        ${selObj ? `
          <div class="row center between gap-xs mt-xs" style="background:#f8fafc;padding:8px 12px;border-radius:14px;border:1.5px solid #e2e8f0">
            <span class="text-sm"><b>กำลังเลือก:</b> ${esc(selObj.emoji)} (ลากบนฉากเพื่อย้ายได้)</span>
            <div class="row gap-xs">
              <button type="button" class="btn btn-ghost btn-xs" id="stk-smaller">➖ ย่อ</button>
              <button type="button" class="btn btn-ghost btn-xs" id="stk-bigger">➕ ขยาย</button>
              <button type="button" class="btn btn-ghost btn-xs" id="stk-rot">🔄 หมุน</button>
              <button type="button" class="btn btn-danger btn-xs" id="stk-del">🗑️ เอาออก</button>
            </div>
          </div>
        ` : ''}

        <div class="row between center mt-sm">
          <b class="text-sm">ถาดสติกเกอร์ของหนู (ปลดล็อกแล้ว ${unlocked.length}/${stickers.length})</b>
          <span class="muted text-xs">อ่านนิทาน · ผ่านโฟนิกส์ · หรือแลกในร้านรางวัลเพื่อสะสมเพิ่ม!</span>
        </div>

        <div class="sw-sticker-tray">
          ${stickers.map((s) => `
            <button type="button" class="sw-tray-item ${s.unlocked ? '' : 'locked'}" data-tray-id="${esc(s.id)}" title="${esc(s.unlockHint)}">
              <span class="em">${s.unlocked ? esc(s.emoji) : '🔒'}</span>
              <span class="nm">${esc(s.name)}</span>
              ${!s.unlocked ? `<span class="text-xs muted" style="font-size:0.64rem">${esc(s.unlockHint)}</span>` : ''}
            </button>
          `).join('')}
        </div>
      `;

      body.querySelectorAll('[data-sc-id]').forEach((b) => {
        b.onclick = async () => {
          await saveCurrentScene(true);
          currentSceneId = b.dataset.scId;
          placements = ((swState && swState.stickerScenes && swState.stickerScenes[currentSceneId]) || []).map((p) => ({ ...p }));
          selectedUid = null;
          draw();
        };
      });

      document.getElementById('stk-save').onclick = () => saveCurrentScene(false);
      document.getElementById('stk-clear').onclick = () => {
        placements = [];
        selectedUid = null;
        playSfx('pop');
        draw();
      };

      if (selObj) {
        document.getElementById('stk-smaller').onclick = () => { selObj.scale = Math.max(0.65, Number((selObj.scale - 0.2).toFixed(2))); draw(); };
        document.getElementById('stk-bigger').onclick = () => { selObj.scale = Math.min(1.9, Number((selObj.scale + 0.2).toFixed(2))); draw(); };
        document.getElementById('stk-rot').onclick = () => { selObj.rot = ((selObj.rot || 0) + 15) > 45 ? -30 : (selObj.rot || 0) + 15; draw(); };
        document.getElementById('stk-del').onclick = () => {
          placements = placements.filter((p) => p.uid !== selObj.uid);
          selectedUid = null;
          draw();
        };
      }

      body.querySelectorAll('[data-tray-id]').forEach((b) => {
        b.onclick = () => {
          const stk = stickers.find((x) => x.id === b.dataset.trayId);
          if (!stk) return;
          if (!stk.unlocked) {
            showToast(`🔒 ${stk.unlockHint}`);
            return;
          }
          if (placements.length >= 25) return showToast('ฉากนี้มีสติกเกอร์เต็ม 25 ชิ้นแล้วครับ!');
          const uid = `${stk.id}_${Date.now().toString(36)}`;
          placements.push({
            uid,
            stickerId: stk.id,
            emoji: stk.emoji,
            x: 24 + Math.round(Math.random() * 52),
            y: 26 + Math.round(Math.random() * 48),
            scale: 1,
            rot: 0
          });
          selectedUid = uid;
          playSfx('sparkle');
          draw();
        };
      });

      // Drag placement on canvas (Pointer Events — works seamlessly on iPad touch + mouse!)
      const canvas = document.getElementById('stk-canvas');
      if (canvas) {
        let dragging = null;
        canvas.querySelectorAll('.sw-placed-sticker').forEach((el) => {
          el.onpointerdown = (ev) => {
            ev.stopPropagation();
            const uid = el.dataset.uid;
            selectedUid = uid;
            dragging = placements.find((p) => p.uid === uid) || null;
            el.setPointerCapture(ev.pointerId);
            canvas.querySelectorAll('.sw-placed-sticker').forEach((n) => n.classList.toggle('selected', n.dataset.uid === uid));
          };
          el.onpointermove = (ev) => {
            if (!dragging || dragging.uid !== el.dataset.uid) return;
            const rect = canvas.getBoundingClientRect();
            const nx = Math.max(6, Math.min(94, ((ev.clientX - rect.left) / rect.width) * 100));
            const ny = Math.max(10, Math.min(90, ((ev.clientY - rect.top) / rect.height) * 100));
            dragging.x = Math.round(nx);
            dragging.y = Math.round(ny);
            el.style.left = `${dragging.x}%`;
            el.style.top = `${dragging.y}%`;
          };
          el.onpointerup = () => {
            if (dragging) {
              dragging = null;
              draw();
            }
          };
        });
      }
    };

    draw();
  }

  // Bind modal close button safely
  document.addEventListener('click', (ev) => {
    const closeBtn = ev.target.closest('[data-close-modal="modal-storyworld"]');
    if (closeBtn) closeSwModal();
    if (ev.target && ev.target.id === 'modal-storyworld') closeSwModal();
  });

  window.BrightSpeakStoryWorld = {
    mountLobbyWidgets,
    openStoryLibrary,
    openPhonicsLab,
    openBedtimePlayer,
    openStickerAlbum,
    buildSceneSvg,
    playSfx,
    speakText,
    stopNarration
  };
})();
