'use strict';

/**
 * BrightSpeak Interactive 28-Mode Classroom Renderer
 * - 10 Core Games (hydrated dynamically from 280+ Non-Repeating Object Bank)
 * - +16 Research-Backed Interactive ESL Edutainment Games
 * - +Sing-Along Karaoke Studio (Built-in Web Audio API Melody Synthesizer + Bouncing Lyrics)
 * - +VIP Video Theater (Watch -> Auto-Pause at Cue Points -> Teacher Explains & Quizzes -> Resume!)
 */
window.BrightSpeakGames = (function () {
  let state = {
    gameId: 'safari-ispy',
    gameName: '',
    round: 0,
    target: null,
    selectedToy: null,
    placedToys: {},
    trainWords: [],
    wheelAngle: 0,
    onEvent: null,
    cleanupFns: [],
    activeVideoEl: null,
    activeVideoPauseOverlay: null,
    activeSongStartBtn: null,
    containerEl: null,
    currentSnapshot: null
  };

  function runCleanups() {
    while (state.cleanupFns.length) {
      const fn = state.cleanupFns.pop();
      try { fn(); } catch (_) {}
    }
    state.activeVideoEl = null;
    state.activeVideoPauseOverlay = null;
    state.activeSongStartBtn = null;
    hideTeachCard();
  }

  function playSfx(kind = 'tap') {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const actx = (window.BrightSpeakLive && window.BrightSpeakLive.unlockAudio()) || new AC();
      const now = actx.currentTime + 0.01;
      const notes = kind === 'correct' ? [['C5', 0, 0.12], ['E5', 0.09, 0.12], ['G5', 0.18, 0.24]]
        : kind === 'star' ? [['E5', 0, 0.1], ['G5', 0.09, 0.1], ['C5', 0.18, 0.1], ['E5', 0.26, 0.28]]
        : kind === 'try' ? [['E4', 0, 0.12], ['C4', 0.1, 0.18]]
        : [['G4', 0, 0.08]];
      const freqMap = { C4: 261.6, D4: 293.7, E4: 329.6, G4: 392.0, C5: 523.3, E5: 659.3, G5: 784.0 };
      notes.forEach(([n, off, dur]) => {
        const osc = actx.createOscillator();
        const gain = actx.createGain();
        osc.type = kind === 'try' ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freqMap[n] || 440, now + off);
        gain.gain.setValueAtTime(0.001, now + off);
        gain.gain.exponentialRampToValueAtTime(0.16, now + off + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + off + dur);
        osc.connect(gain);
        gain.connect(actx.destination);
        osc.start(now + off);
        osc.stop(now + off + dur + 0.02);
      });
    } catch (_) {}
  }

  function highlightWord(word) {
    if (!state.containerEl || !word) return false;
    const needle = String(word).trim().toLowerCase();
    state.containerEl.querySelectorAll('.teacher-spotlight-item').forEach((el) => el.classList.remove('teacher-spotlight-item'));
    const candidates = Array.from(state.containerEl.querySelectorAll('[data-word]'));
    const match = candidates.find((el) => el.dataset.word.toLowerCase() === needle)
      || candidates.find((el) => el.dataset.word.toLowerCase().includes(needle) || needle.includes(el.dataset.word.toLowerCase()));
    if (!match) return false;
    match.classList.add('teacher-spotlight-item');
    try { match.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
    playSfx('tap');
    clearTimeout(match._hlT);
    match._hlT = setTimeout(() => match.classList.remove('teacher-spotlight-item'), 7000);
    return true;
  }

  function showTeachCard({ word = '', thaiHint = '', exampleSentence = '', emoji = '' } = {}) {
    if (!state.containerEl || !word) return false;
    hideTeachCard();
    // Auto-find matching emoji & Thai gloss from current board snapshot if omitted!
    let foundEmoji = emoji;
    let foundTh = thaiHint;
    if (state.currentSnapshot && Array.isArray(state.currentSnapshot.visibleItems)) {
      const m = state.currentSnapshot.visibleItems.find((it) => it.word.toLowerCase() === String(word).toLowerCase());
      if (m) {
        if (!foundEmoji) foundEmoji = m.emoji;
        if (!foundTh) foundTh = m.th || '';
      }
    }
    const overlay = document.createElement('div');
    overlay.id = 'board-teach-spotlight';
    overlay.className = 'teach-spotlight-overlay';
    overlay.innerHTML = `
      <div class="teach-spotlight-card">
        <div class="teach-spotlight-badge">✨ คุณครูสอนคำนี้ก่อนนะ! · LEARN THIS WORD</div>
        <div class="teach-spotlight-emoji">${foundEmoji || '🌟'}</div>
        <div class="teach-spotlight-word">${word}</div>
        ${foundTh ? `<div class="teach-spotlight-th">🇹🇭 ${foundTh}</div>` : ''}
        ${exampleSentence ? `<div class="teach-spotlight-ex">"${exampleSentence}"</div>` : ''}
        <button type="button" class="btn btn-gold btn-lg mt-sm" id="btn-close-teach-card">👍 เข้าใจแล้ว! ไปเล่นกันเลย</button>
      </div>
    `;
    overlay.onclick = (e) => {
      if (e.target === overlay || e.target.id === 'btn-close-teach-card') hideTeachCard();
    };
    state.containerEl.appendChild(overlay);
    playSfx('tap');
    return true;
  }

  function hideTeachCard() {
    const el = document.getElementById('board-teach-spotlight');
    if (el) el.remove();
  }

  function startSong() {
    if (state.activeSongStartBtn) {
      state.activeSongStartBtn.click();
      return true;
    }
    return false;
  }

  function getBoardState() {
    const snap = state.currentSnapshot ? { ...state.currentSnapshot } : { gameId: state.gameId, gameName: state.gameName, round: state.round + 1 };
    const promptEl = document.getElementById('board-game-prompt');
    if (promptEl && promptEl.textContent) snap.boardPrompt = promptEl.textContent.trim();
    if ((!snap.visibleItems || !snap.visibleItems.length) && state.containerEl) {
      const btns = Array.from(state.containerEl.querySelectorAll('button')).slice(0, 12);
      snap.visibleItems = btns
        .map((b) => ({ word: (b.dataset.word || b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48) }))
        .filter((x) => x.word);
    }
    return snap;
  }

  function emit(evt) {
    if (typeof state.onEvent === 'function') state.onEvent(evt);
  }

  function apiBase() {
    return window.location.pathname.startsWith('/brightspeak') ? '/brightspeak' : '';
  }

  function burstConfetti(count = 24) {
    const root = document.getElementById('confetti-root');
    if (!root) return;
    const colors = ['#f59e0b', '#ec4899', '#38bdf8', '#10b981', '#8b5cf6', '#ef4444'];
    for (let i = 0; i < count; i += 1) {
      const el = document.createElement('div');
      el.className = 'confetti-piece';
      el.style.left = `${Math.random() * 100}%`;
      el.style.top = `${Math.random() * 20}%`;
      el.style.background = colors[i % colors.length];
      el.style.animationDuration = `${0.9 + Math.random() * 0.9}s`;
      root.appendChild(el);
      setTimeout(() => el.remove(), 1900);
    }
  }

  // Cheerful Web Audio API Note Synthesizer for Sing-Along Karaoke Songs!
  const NOTE_FREQ = {
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25
  };

  function playNote(actx, noteName, startTime, durationSec) {
    const freq = NOTE_FREQ[noteName] || 392;
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.18, startTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + durationSec);
    osc.connect(gain);
    gain.connect(actx.destination);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  function controlVideo(action) {
    if (!state.activeVideoEl) return;
    if (action === 'pause') {
      state.activeVideoEl.pause();
    } else if (action === 'resume' || action === 'play') {
      if (state.activeVideoPauseOverlay) state.activeVideoPauseOverlay.classList.add('hidden');
      state.activeVideoEl.play().catch(() => {});
    }
  }

  function render(container, gameDef, opts = {}) {
    runCleanups();
    state.containerEl = container;
    state.gameId = gameDef.id;
    state.gameName = gameDef.name;
    state.round = opts.round || 0;
    state.onEvent = opts.onEvent || null;
    const payload = opts.payload || gameDef || {};
    state.currentSnapshot = {
      gameId: gameDef.id,
      gameName: gameDef.name,
      round: state.round + 1,
      introStory: payload.introStory || gameDef.description || '',
      visibleItems: [],
      currentTarget: null
    };
    container.innerHTML = '';

    const setPrompt = (txt) => {
      const el = document.getElementById('board-game-prompt');
      if (el) el.textContent = txt;
    };

    // ── 1. EXPLORER I-SPY ADVENTURE (BIG CLEAR CARDS!) ──────────────────────
    if (gameDef.id === 'safari-ispy') {
      const items = payload.items || [];
      if (!items.length) return;
      const target = items[state.round % items.length];
      state.target = target;
      state.currentSnapshot.themeTitle = payload.themeTitle || 'Explorer Adventure';
      state.currentSnapshot.visibleItems = items.map((i) => ({ word: i.word, th: i.th || '', emoji: i.emoji }));
      state.currentSnapshot.currentTarget = { word: target.word, th: target.th || '', clue: target.clue1 };
      setPrompt(`${payload.themeTitle ? `[${payload.themeTitle}] ` : ''}${target.clue1}`);
      const stage = document.createElement('div');
      stage.className = 'safari-stage safari-grid-stage';
      items.forEach((it) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'safari-item safari-big-card';
        btn.dataset.word = it.word;
        btn.innerHTML = `<span class="em">${it.emoji}</span><span class="wd">${it.word}</span>${it.th ? `<span class="th-sub">${it.th}</span>` : ''}`;
        btn.onclick = () => {
          const correct = it.id === target.id;
          if (correct) { btn.classList.add('found'); playSfx('correct'); burstConfetti(); }
          else { btn.classList.add('shake-miss'); playSfx('try'); setTimeout(() => btn.classList.remove('shake-miss'), 450); }
          emit({ gameId: gameDef.id, action: 'tap_item', chosen: it.word, expected: target.word, correct });
        };
        stage.appendChild(btn);
      });
      container.appendChild(stage);
      return;
    }

    // ── 2. FEED MALI THE BABY ELEPHANT (THAI-FRIENDLY BIG & FUN!) ───────────
    if (gameDef.id === 'feed-bobo') {
      const items = payload.items || [];
      if (!items.length) return;
      const target = items[state.round % items.length];
      state.target = target;
      const mascot = payload.mascot || { name: 'Mali the Baby Elephant', thaiName: 'น้องช้างมะลิ', emoji: '🐘', happyEmoji: '🐘💖', yuckEmoji: '🐘😅' };
      state.currentSnapshot.mascot = mascot.name;
      state.currentSnapshot.visibleItems = items.map((f) => ({ word: f.word, th: f.th || '', emoji: f.emoji }));
      state.currentSnapshot.currentTarget = { word: target.word, th: target.th || '', clue: target.phrase };
      setPrompt(`🍽️ ${mascot.thaiName}: "${target.phrase}"`);

      const wrap = document.createElement('div');
      wrap.className = 'bobo-stage';

      const heroRow = document.createElement('div');
      heroRow.className = 'mascot-hero-row';
      const bobo = document.createElement('div');
      bobo.className = 'bobo-dragon';
      bobo.innerHTML = `<div class="mascot-em">${mascot.emoji}</div><div class="mascot-nm">${mascot.thaiName}</div>`;
      const order = document.createElement('div');
      order.className = 'bobo-order';
      order.innerHTML = `<div class="order-en">🍽️ "${target.phrase}"</div>${target.th ? `<div class="order-th">คำใบ้: อยากกิน <b>${target.th}</b> จังเลย!</div>` : ''}`;
      heroRow.append(bobo, order);

      const grid = document.createElement('div');
      grid.className = 'food-grid';
      items.forEach((f) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'food-card';
        card.dataset.word = f.word;
        card.innerHTML = `<span class="em">${f.emoji}</span><span class="wd">${f.word}</span>${f.th ? `<span class="th-sub">${f.th}</span>` : ''}`;
        card.onclick = () => {
          const correct = f.id === target.id;
          bobo.className = `bobo-dragon ${correct ? 'happy' : 'yuck'}`;
          bobo.innerHTML = correct
            ? `<div class="mascot-em">${mascot.happyEmoji}</div><div class="mascot-nm" style="color:#047857">Yummy! อร่อยมาก!</div>`
            : `<div class="mascot-em">${mascot.yuckEmoji}</div><div class="mascot-nm" style="color:#b91c1c">ลองอันอื่นดูนะ!</div>`;
          if (correct) { card.classList.add('found'); playSfx('correct'); burstConfetti(); }
          else { card.classList.add('shake-miss'); playSfx('try'); setTimeout(() => card.classList.remove('shake-miss'), 450); }
          emit({ gameId: gameDef.id, action: 'feed_bobo', chosen: f.word, expected: target.word, correct });
        };
        grid.appendChild(card);
      });
      wrap.append(heroRow, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 3. MAGIC TREEHOUSE DECORATOR ────────────────────────────────────────
    if (gameDef.id === 'magic-room') {
      const toys = payload.toys || [];
      const zones = payload.zones || [];
      if (!toys.length || !zones.length) return;
      const targetToy = toys[state.round % toys.length];
      const targetZone = zones[state.round % zones.length];
      state.selectedToy = targetToy;
      state.currentSnapshot.visibleItems = toys.map((t) => ({ word: t.word, th: t.th || '', emoji: t.emoji }));
      state.currentSnapshot.currentTarget = { word: targetToy.word, th: targetToy.th || '', clue: `Put the ${targetToy.word} ${targetZone.label}` };
      setPrompt(`Put the ${targetToy.word.toUpperCase()} ${targetZone.label}!`);
      const wrap = document.createElement('div');
      wrap.className = 'room-stage';
      const scene = document.createElement('div');
      scene.className = 'room-scene';
      zones.forEach((z) => {
        const zBtn = document.createElement('button');
        zBtn.className = 'room-zone';
        zBtn.style.left = `${z.x}%`;
        zBtn.style.top = `${z.y}%`;
        const placed = state.placedToys[z.id] ? ` + ${state.placedToys[z.id]}` : '';
        zBtn.innerHTML = `<div style="font-size:1.8rem">${z.emoji}${placed}</div><div style="font-size:.76rem;font-weight:700">${z.label}</div>`;
        zBtn.onclick = () => {
          const chosenToy = state.selectedToy || targetToy;
          const correct = chosenToy.id === targetToy.id && z.id === targetZone.id;
          if (correct) {
            state.placedToys[z.id] = chosenToy.emoji;
            zBtn.innerHTML = `<div style="font-size:1.8rem">${z.emoji} ${chosenToy.emoji}</div><div style="font-size:.76rem;font-weight:700;color:#059669">✓ ${z.label}</div>`;
            burstConfetti();
          }
          emit({ gameId: gameDef.id, action: 'place_toy', chosen: `${chosenToy.word} ${z.label}`, expected: `${targetToy.word} ${targetZone.label}`, correct });
        };
        scene.appendChild(zBtn);
      });
      const tray = document.createElement('div');
      tray.className = 'toy-tray';
      toys.forEach((t) => {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.dataset.word = t.word;
        tb.className = `toy-btn ${t.id === state.selectedToy.id ? 'selected' : ''}`;
        tb.innerHTML = `<span class="em">${t.emoji}</span><span>${t.word}</span>${t.th ? `<span class="th-sub">${t.th}</span>` : ''}`;
        tb.onclick = () => {
          state.selectedToy = t;
          tray.querySelectorAll('.toy-btn').forEach((x) => x.classList.remove('selected'));
          tb.classList.add('selected');
        };
        tray.appendChild(tb);
      });
      wrap.append(scene, tray);
      container.appendChild(wrap);
      return;
    }

    // ── 4. SPIN THE MAGIC ACTION WHEEL ──────────────────────────────────────
    if (gameDef.id === 'magic-wheel') {
      const missions = payload.missions || [];
      setPrompt('Tap SPIN and complete the fun speaking mission!');
      const wrap = document.createElement('div');
      wrap.className = 'wheel-stage';
      const disc = document.createElement('div');
      disc.className = 'wheel-disc';
      disc.innerHTML = '<div class="wheel-center">🎡</div>';
      const banner = document.createElement('div');
      banner.className = 'mission-banner';
      banner.textContent = '✨ Tap SPIN to get your VIP speaking mission!';
      const btn = document.createElement('button');
      btn.className = 'btn btn-gold btn-lg';
      btn.textContent = '🎡 SPIN THE WHEEL!';
      btn.onclick = () => {
        const pick = missions[Math.floor(Math.random() * missions.length)];
        state.wheelAngle += 720 + Math.floor(Math.random() * 360);
        disc.style.transform = `rotate(${state.wheelAngle}deg)`;
        setTimeout(() => {
          banner.innerHTML = `<div style="font-size:2rem">${pick.emoji}</div><div>${pick.label}</div>`;
          burstConfetti(18);
          emit({ gameId: gameDef.id, action: 'wheel_mission', chosen: pick.label, expected: pick.label, correct: true, isMilestone: true });
        }, 1100);
      };
      wrap.append(disc, banner, btn);
      container.appendChild(wrap);
      return;
    }

    // ── 5. CHOOSE-YOUR-OWN STORYBOOK ────────────────────────────────────────
    if (gameDef.id === 'choose-story') {
      const chs = payload.chapters || [];
      if (!chs.length) return;
      const ch = chs[state.round % chs.length];
      setPrompt(ch.prompt);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const box = document.createElement('div');
      box.className = 'card';
      box.innerHTML = `<div style="font-size:1.15rem;font-weight:700;color:#1e1b4b">📖 ${ch.scene}</div><div class="muted mt-xs">${ch.prompt}</div>`;
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      ch.choices.forEach((c) => {
        const card = document.createElement('button');
        card.className = 'choice-card';
        card.innerHTML = `<span class="em">${c.emoji}</span><div>${c.label}</div>`;
        card.onclick = () => {
          box.innerHTML = `<div style="font-size:1.2rem;font-weight:700;color:#047857">${c.emoji} ${c.outcome}</div><div class="muted mt-xs">Tell Teacher what happens next!</div>`;
          burstConfetti();
          emit({ gameId: gameDef.id, action: 'story_choice', chosen: c.label, expected: c.label, correct: true });
        };
        grid.appendChild(card);
      });
      wrap.append(box, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 6. BALLOON POP SPEED RUSH ───────────────────────────────────────────
    if (gameDef.id === 'balloon-pop') {
      const sets = payload.sets || [];
      if (!sets.length) return;
      const set = sets[state.round % sets.length];
      const target = set[(state.round * 2) % set.length];
      setPrompt(target.clue || `Pop the ${target.word.toUpperCase()} balloon!`);
      const grid = document.createElement('div');
      grid.className = 'balloon-stage';
      set.forEach((b) => {
        const btn = document.createElement('button');
        btn.className = 'balloon-btn';
        btn.style.background = b.color;
        btn.innerHTML = `<span class="em">${b.emoji}</span><span>${b.word}</span>`;
        btn.onclick = () => {
          const correct = b.id === target.id;
          if (correct) { btn.classList.add('popped'); burstConfetti(); }
          emit({ gameId: gameDef.id, action: 'pop_balloon', chosen: b.word, expected: target.word, correct });
        };
        grid.appendChild(btn);
      });
      container.appendChild(grid);
      return;
    }

    // ── 7. SENTENCE EXPRESS TRAIN ───────────────────────────────────────────
    if (gameDef.id === 'sentence-train') {
      const puzzles = payload.puzzles || [];
      if (!puzzles.length) return;
      const puz = puzzles[state.round % puzzles.length];
      state.trainWords = [];
      setPrompt(`Tap the words in order to build the ${puz.emoji} sentence!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const track = document.createElement('div');
      track.className = 'train-track';
      track.innerHTML = '<span style="font-size:1.8rem">🚂</span>';
      const bank = document.createElement('div');
      bank.className = 'row gap-sm';
      const scrambled = puz.answer.slice().sort(() => Math.random() - 0.5);
      const redraw = () => {
        track.innerHTML = '<span style="font-size:1.8rem">🚂</span>';
        state.trainWords.forEach((w, idx) => {
          const c = document.createElement('button');
          c.className = 'train-car placed';
          c.textContent = w;
          c.onclick = () => { state.trainWords.splice(idx, 1); redraw(); };
          track.appendChild(c);
        });
        if (state.trainWords.length === puz.answer.length) {
          const built = state.trainWords.join(' ');
          const expected = puz.answer.join(' ');
          const correct = built === expected;
          if (correct) burstConfetti();
          emit({ gameId: gameDef.id, action: 'build_sentence', chosen: built, expected, correct, isMilestone: correct });
        }
      };
      scrambled.forEach((w) => {
        const b = document.createElement('button');
        b.className = 'train-car';
        b.textContent = w;
        b.onclick = () => { state.trainWords.push(w); redraw(); };
        bank.appendChild(b);
      });
      const resetBtn = document.createElement('button');
      resetBtn.className = 'btn btn-ghost btn-sm';
      resetBtn.textContent = '↺ Reset Train';
      resetBtn.onclick = () => { state.trainWords = []; redraw(); };
      wrap.append(track, bank, resetBtn);
      container.appendChild(wrap);
      return;
    }

    // ── 8. PHONICS SOUND DETECTIVE ──────────────────────────────────────────
    if (gameDef.id === 'phonics-detective') {
      const rounds = payload.rounds || [];
      if (!rounds.length) return;
      const r = rounds[state.round % rounds.length];
      setPrompt(`Which fresh picture starts with the sound ${r.sound}?`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      const badge = document.createElement('div');
      badge.className = 'bobo-order';
      badge.style.fontSize = '1.35rem';
      badge.textContent = `🔎 Sound Clue: ${r.sound}`;
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      r.options.forEach((o) => {
        const card = document.createElement('button');
        card.className = 'choice-card';
        card.innerHTML = `<span class="em">${o.emoji}</span><div>${o.word}</div>`;
        card.onclick = () => {
          const correct = o.word === r.target;
          if (correct) burstConfetti();
          emit({ gameId: gameDef.id, action: 'phonics_pick', chosen: o.word, expected: r.target, correct });
        };
        grid.appendChild(card);
      });
      wrap.append(badge, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 9. VIP MINI-THEATER ROLEPLAY ────────────────────────────────────────
    if (gameDef.id === 'mini-roleplay') {
      const scs = payload.scenarios || [];
      if (!scs.length) return;
      const sc = scs[state.round % scs.length];
      setPrompt(`${sc.emoji} ${sc.title} — Speak aloud with Teacher!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const stage = document.createElement('div');
      stage.className = 'card';
      stage.innerHTML = `
        <div style="font-size:1.3rem;font-weight:700">${sc.emoji} ${sc.title}</div>
        <div class="row gap-sm mt-xs">
          <span class="status-chip">Teacher: ${sc.teacherRole}</span>
          <span class="status-chip completed">You: ${sc.studentRole}</span>
        </div>
        <p class="mt-sm" style="font-weight:600;color:#1e1b4b">"${sc.starter}"</p>
      `;
      const grid = document.createElement('div');
      grid.className = 'food-grid';
      sc.props.forEach((prop) => {
        const btn = document.createElement('button');
        btn.className = 'food-card';
        btn.innerHTML = `<span style="font-size:1.15rem">${prop}</span><div class="muted" style="font-size:.76rem">Tap & Speak!</div>`;
        btn.onclick = () => {
          burstConfetti(12);
          emit({ gameId: gameDef.id, action: 'roleplay_prop', chosen: `I choose ${prop}, please!`, expected: prop, correct: true });
        };
        grid.appendChild(btn);
      });
      wrap.append(stage, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 10. CROWN BOSS REVIEW QUIZ SHOW ─────────────────────────────────────
    if (gameDef.id === 'boss-quiz') {
      const qs = payload.defaultQuestions || [];
      if (!qs.length) return;
      const q = qs[state.round % qs.length];
      setPrompt(`👑 BOSS QUESTION: ${q.q}`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const qCard = document.createElement('div');
      qCard.className = 'card quiz-hero';
      qCard.innerHTML = `<div style="font-size:.82rem;color:#fde68a;font-weight:700">👑 GOLDEN CROWN SHOWDOWN</div><div style="font-size:1.2rem;font-weight:700;margin-top:6px">${q.q}</div>`;
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      q.options.forEach((o) => {
        const card = document.createElement('button');
        card.className = 'choice-card';
        card.innerHTML = `<span class="em">${o.emoji}</span><div>${o.word}</div>`;
        card.onclick = () => {
          const correct = o.word === q.answer;
          if (correct) burstConfetti(35);
          emit({ gameId: gameDef.id, action: 'boss_quiz', chosen: o.word, expected: q.answer, correct, isMilestone: correct });
        };
        grid.appendChild(card);
      });
      wrap.append(qCard, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 11. ODD ONE OUT DETECTIVE ───────────────────────────────────────────
    if (gameDef.id === 'odd-one-out') {
      const rounds = payload.rounds || [];
      if (!rounds.length) return;
      const r = rounds[state.round % rounds.length];
      setPrompt('🕵️ Tap the ONE object that does NOT belong — then tell Teacher WHY!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const grid = document.createElement('div');
      grid.className = 'grid-2 gap-sm';
      const hintBox = document.createElement('div');
      hintBox.className = 'bobo-order';
      hintBox.textContent = '🔍 3 of these belong to the same group — spot the sneaky intruder!';
      r.cards.forEach((c) => {
        const btn = document.createElement('button');
        btn.className = 'choice-card';
        btn.innerHTML = `<span class="em">${c.emoji}</span><div style="font-weight:700">${c.word}</div>`;
        btn.onclick = () => {
          const correct = c.word === r.oddWord;
          if (correct) {
            btn.style.borderColor = '#10b981';
            btn.style.background = '#ecfdf5';
            hintBox.textContent = `🎉 YES! ${r.oddReason}`;
            burstConfetti();
          }
          emit({ gameId: gameDef.id, action: 'odd_one_out', chosen: c.word, expected: r.oddWord, correct });
        };
        grid.appendChild(btn);
      });
      wrap.append(hintBox, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 12. KIM'S MAGIC MEMORY TRAY ─────────────────────────────────────────
    if (gameDef.id === 'kims-memory-tray') {
      const items = payload.items || [];
      if (!items.length) return;
      const missing = items[state.round % items.length];
      let phase = 'study';
      let sec = payload.studySeconds || 5;
      setPrompt(`🎩 Memorize all ${items.length} objects in ${sec} seconds!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const banner = document.createElement('div');
      banner.className = 'bobo-order';
      const tray = document.createElement('div');
      tray.className = 'food-grid';
      const guessArea = document.createElement('div');
      guessArea.className = 'row gap-xs hidden';
      guessArea.style.flexWrap = 'wrap';

      const drawTray = () => {
        tray.innerHTML = '';
        items.forEach((it) => {
          const card = document.createElement('div');
          card.className = 'food-card';
          if (phase === 'guess' && it.id === missing.id) {
            card.style.background = '#fef3c7';
            card.style.border = '2px dashed #f59e0b';
            card.innerHTML = '<span class="em">❓</span><span style="color:#b45309">VANISHED!</span>';
          } else {
            card.innerHTML = `<span class="em">${it.emoji}</span><span>${it.word}</span>`;
          }
          tray.appendChild(card);
        });
      };

      drawTray();
      banner.textContent = `👀 Study closely! Magic blanket drops in ${sec}s...`;
      const tid = setInterval(() => {
        sec -= 1;
        if (sec > 0) {
          banner.textContent = `👀 Study closely! Magic blanket drops in ${sec}s...`;
        } else {
          clearInterval(tid);
          phase = 'guess';
          drawTray();
          banner.textContent = '✨ ABRACADABRA! One object vanished — which one is MISSING?!';
          setPrompt('🎩 Shout or tap the missing object!');
          guessArea.classList.remove('hidden');
          guessArea.innerHTML = '';
          items.slice().sort(() => Math.random() - 0.5).forEach((it) => {
            const gb = document.createElement('button');
            gb.className = 'btn btn-secondary btn-sm';
            gb.textContent = `${it.emoji} ${it.word}`;
            gb.onclick = () => {
              const correct = it.id === missing.id;
              if (correct) burstConfetti();
              emit({ gameId: gameDef.id, action: 'kims_missing', chosen: it.word, expected: missing.word, correct });
            };
            guessArea.appendChild(gb);
          });
        }
      }, 1000);
      state.cleanupFns.push(() => clearInterval(tid));
      wrap.append(banner, tray, guessArea);
      container.appendChild(wrap);
      return;
    }

    // ── 13. MYSTERY GUESS WHO?! ─────────────────────────────────────────────
    if (gameDef.id === 'guess-who-grid') {
      const cards = payload.cards || [];
      if (!cards.length) return;
      const secret = cards[state.round % cards.length];
      setPrompt('❓ Ask Yes/No clues to eliminate cards — then tap the SECRET card!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      const clueLog = document.createElement('div');
      clueLog.className = 'bobo-order';
      clueLog.textContent = `🕵️ Secret Hint: Belongs to "${secret.category.replace('_', ' ')}" · Starts with ${secret.phonics}`;
      const grid = document.createElement('div');
      grid.className = 'bingo-grid';
      cards.forEach((c) => {
        const btn = document.createElement('button');
        btn.className = 'bingo-cell';
        btn.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${c.word}</span><span class="mini-tag">${c.category.split('_')[0]}</span>`;
        btn.onclick = () => {
          const correct = c.id === secret.id;
          if (correct) {
            btn.classList.add('stamped');
            burstConfetti(30);
            clueLog.textContent = `🎉 CAUGHT IT! It was ${secret.emoji} ${secret.word} (${secret.desc})!`;
          } else {
            btn.classList.add('crossed');
          }
          emit({ gameId: gameDef.id, action: 'guess_who', chosen: c.word, expected: secret.word, correct });
        };
        grid.appendChild(btn);
      });
      wrap.append(clueLog, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 14. PICTURE-WORD MEMORY FLIP ────────────────────────────────────────
    if (gameDef.id === 'memory-flip') {
      const items = payload.items || [];
      if (!items.length) return;
      setPrompt('🃏 Flip 2 cards to match each picture with its English word!');
      const deck = [];
      items.forEach((it) => {
        deck.push({ pairId: it.id, kind: 'pic', display: it.emoji, word: it.word });
        deck.push({ pairId: it.id, kind: 'word', display: it.word, word: it.word });
      });
      deck.sort(() => Math.random() - 0.5);
      let flipped = [];
      let matched = 0;
      const grid = document.createElement('div');
      grid.className = 'memory-grid';
      deck.forEach((cardData) => {
        const btn = document.createElement('button');
        btn.className = 'memory-card';
        btn.innerHTML = '<span>❓</span>';
        btn.onclick = () => {
          if (btn.classList.contains('matched') || btn.classList.contains('open') || flipped.length >= 2) return;
          btn.classList.add('open');
          btn.innerHTML = cardData.kind === 'pic' ? `<span style="font-size:2rem">${cardData.display}</span>` : `<span style="font-weight:800;font-size:.95rem">${cardData.display}</span>`;
          flipped.push({ btn, data: cardData });
          if (flipped.length === 2) {
            const [a, b] = flipped;
            if (a.data.pairId === b.data.pairId && a.data.kind !== b.data.kind) {
              a.btn.classList.add('matched');
              b.btn.classList.add('matched');
              matched += 1;
              flipped = [];
              burstConfetti(16);
              emit({ gameId: gameDef.id, action: 'memory_match', chosen: a.data.word, expected: a.data.word, correct: true, stayRound: matched < items.length });
            } else {
              setTimeout(() => {
                a.btn.classList.remove('open'); a.btn.innerHTML = '<span>❓</span>';
                b.btn.classList.remove('open'); b.btn.innerHTML = '<span>❓</span>';
                flipped = [];
              }, 850);
            }
          }
        };
        grid.appendChild(btn);
      });
      container.appendChild(grid);
      return;
    }

    // ── 15. CATEGORY SORTING FACTORY ────────────────────────────────────────
    if (gameDef.id === 'category-sorter') {
      const bins = payload.bins || [];
      const items = payload.items || [];
      if (!bins.length || !items.length) return;
      const item = items[state.round % items.length];
      setPrompt(`🏭 Which bin does "${item.word}" belong in? Tap the bin and say it aloud!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      const conveyor = document.createElement('div');
      conveyor.className = 'card quiz-hero';
      conveyor.style.textAlign = 'center';
      conveyor.innerHTML = `<div style="font-size:3.2rem">${item.emoji}</div><div style="font-size:1.35rem;font-weight:800">${item.word}</div>`;
      const binRow = document.createElement('div');
      binRow.className = 'grid-2 gap-md';
      bins.forEach((b) => {
        const btn = document.createElement('button');
        btn.className = 'choice-card';
        btn.style.padding = '22px';
        btn.innerHTML = `<div style="font-size:1.35rem;font-weight:800">${b.label}</div><div class="muted text-sm">Tap to sort here!</div>`;
        btn.onclick = () => {
          const correct = item.bin === b.id;
          if (correct) burstConfetti();
          emit({ gameId: gameDef.id, action: 'sort_category', chosen: `${item.word} -> ${b.label}`, expected: `${item.word} -> ${item.bin}`, correct });
        };
        binRow.appendChild(btn);
      });
      wrap.append(conveyor, binRow);
      container.appendChild(wrap);
      return;
    }

    // ── 16. 3-SLOT PHONICS WORD SPINNER ─────────────────────────────────────
    if (gameDef.id === 'phonics-spinner') {
      const onsets = payload.onsets || ['c', 'b', 'h', 'm', 's'];
      const vowels = payload.vowels || ['a', 'e', 'i', 'o', 'u'];
      const endings = payload.endings || ['t', 'p', 'n', 'g'];
      const realSet = new Set(payload.realWords || ['cat', 'hat', 'pig', 'dog', 'sun']);
      let cur = [onsets[0], vowels[0], endings[0]];
      setPrompt('🎰 Spin the 3 phonics reels, read the word aloud, and decide: REAL or SILLY MONSTER?!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      const reels = document.createElement('div');
      reels.className = 'row center gap-sm';
      const drawReels = () => {
        reels.innerHTML = cur.map((ch) => `<div class="phonics-reel">${ch.toUpperCase()}</div>`).join('');
      };
      drawReels();
      const spinBtn = document.createElement('button');
      spinBtn.className = 'btn btn-gold btn-lg';
      spinBtn.textContent = '🎰 SPIN PHONICS REELS!';
      spinBtn.onclick = () => {
        cur = [
          onsets[Math.floor(Math.random() * onsets.length)],
          vowels[Math.floor(Math.random() * vowels.length)],
          endings[Math.floor(Math.random() * endings.length)]
        ];
        drawReels();
      };
      const judgeRow = document.createElement('div');
      judgeRow.className = 'row center gap-sm';
      const btnReal = document.createElement('button');
      btnReal.className = 'btn btn-primary';
      btnReal.textContent = '✅ REAL English Word!';
      const btnSilly = document.createElement('button');
      btnSilly.className = 'btn btn-secondary';
      btnSilly.textContent = '👾 SILLY Monster Word!';
      const judge = (pickedReal) => {
        const w = cur.join('');
        const isReal = realSet.has(w);
        const correct = pickedReal === isReal;
        if (correct) burstConfetti();
        emit({ gameId: gameDef.id, action: 'phonics_spin', chosen: `${w.toUpperCase()} (${pickedReal ? 'Real' : 'Silly'})`, expected: `${w.toUpperCase()} (${isReal ? 'Real' : 'Silly'})`, correct });
      };
      btnReal.onclick = () => judge(true);
      btnSilly.onclick = () => judge(false);
      judgeRow.append(btnReal, btnSilly);
      wrap.append(reels, spinBtn, judgeRow);
      container.appendChild(wrap);
      return;
    }

    // ── 17. TEACHER SAYS! ACTION CHALLENGE (TPR) ────────────────────────────
    if (gameDef.id === 'simon-says-tpr') {
      const rounds = payload.rounds || [];
      if (!rounds.length) return;
      const r = rounds[state.round % rounds.length];
      setPrompt('🕺 Obey ONLY if it starts with "Teacher says..." — otherwise FREEZE!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      const card = document.createElement('div');
      card.className = 'card quiz-hero';
      card.style.textAlign = 'center';
      card.innerHTML = `<div style="font-size:3rem">${r.emoji}</div><div style="font-size:1.35rem;font-weight:800;margin-top:6px">"${r.command}"</div>`;
      const row = document.createElement('div');
      row.className = 'grid-2 gap-md';
      const bDo = document.createElement('button');
      bDo.className = 'choice-card';
      bDo.innerHTML = '<span class="em">⚡</span><div>DO IT NOW!</div>';
      const bFreeze = document.createElement('button');
      bFreeze.className = 'choice-card';
      bFreeze.innerHTML = '<span class="em">🧊</span><div>TRICK! FREEZE!</div>';
      bDo.onclick = () => {
        const correct = Boolean(r.isTeacherSays);
        if (correct) burstConfetti();
        emit({ gameId: gameDef.id, action: 'simon_says', chosen: 'Did action', expected: r.isTeacherSays ? 'Do action' : 'Freeze!', correct });
      };
      bFreeze.onclick = () => {
        const correct = !r.isTeacherSays;
        if (correct) burstConfetti();
        emit({ gameId: gameDef.id, action: 'simon_says', chosen: 'Froze!', expected: r.isTeacherSays ? 'Do action' : 'Freeze!', correct });
      };
      row.append(bDo, bFreeze);
      wrap.append(card, row);
      container.appendChild(wrap);
      return;
    }

    // ── 18. ROLL-A-STORY MAGIC DICE ─────────────────────────────────────────
    if (gameDef.id === 'story-dice') {
      const dice = payload.dice || [];
      if (!dice.length) return;
      setPrompt('🎲 Roll the 3 Story Dice and invent a hilarious English sentence with Teacher!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      let rolled = dice.map((d) => d.faces[0]);
      const row = document.createElement('div');
      row.className = 'choice-grid';
      const drawDice = () => {
        row.innerHTML = '';
        dice.forEach((d, i) => {
          const el = document.createElement('div');
          el.className = 'story-die';
          el.innerHTML = `<div class="muted text-xs">${d.label}</div><div style="font-size:2.6rem">${rolled[i].emoji}</div><div style="font-weight:800">${rolled[i].word}</div>`;
          row.appendChild(el);
        });
      };
      drawDice();
      const btn = document.createElement('button');
      btn.className = 'btn btn-gold btn-lg';
      btn.textContent = '🎲 ROLL ALL 3 DICE!';
      btn.onclick = () => {
        rolled = dice.map((d) => d.faces[Math.floor(Math.random() * d.faces.length)]);
        drawDice();
        burstConfetti(16);
        const combo = rolled.map((r) => `${r.emoji} ${r.word}`).join(' + ');
        emit({ gameId: gameDef.id, action: 'roll_story_dice', chosen: combo, expected: combo, correct: true, isMilestone: true });
      };
      wrap.append(row, btn);
      container.appendChild(wrap);
      return;
    }

    // ── 19. CLUE-MASTER ENGLISH BINGO ───────────────────────────────────────
    if (gameDef.id === 'word-bingo') {
      const cells = payload.grid || [];
      if (!cells.length) return;
      let stamped = new Set();
      let order = cells.slice().sort(() => Math.random() - 0.5);
      let idx = 0;
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      const clueBar = document.createElement('div');
      clueBar.className = 'bobo-order';
      const updateClue = () => {
        const cur = order[idx % order.length];
        clueBar.textContent = `🎯 BINGO CLUE: ${cur.clue}`;
        setPrompt(cur.clue);
      };
      updateClue();
      const grid = document.createElement('div');
      grid.className = 'bingo-grid';
      const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
      cells.forEach((c, i) => {
        const btn = document.createElement('button');
        btn.className = 'bingo-cell';
        btn.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${c.word}</span>`;
        btn.onclick = () => {
          const cur = order[idx % order.length];
          const correct = c.id === cur.id;
          if (correct) {
            btn.classList.add('stamped');
            stamped.add(i);
            idx += 1;
            const hasBingo = wins.some((line) => line.every((k) => stamped.has(k)));
            burstConfetti(hasBingo ? 40 : 12);
            if (hasBingo) {
              clueBar.textContent = '🏆 BINGO!! THREE IN A ROW!! SUPERSTAR!';
              emit({ gameId: gameDef.id, action: 'bingo_win', chosen: `BINGO (${c.word})`, expected: cur.word, correct: true, isMilestone: true });
            } else {
              updateClue();
              emit({ gameId: gameDef.id, action: 'bingo_stamp', chosen: c.word, expected: cur.word, correct: true, stayRound: true });
            }
          } else {
            emit({ gameId: gameDef.id, action: 'bingo_miss', chosen: c.word, expected: cur.word, correct: false });
          }
        };
        grid.appendChild(btn);
      });
      wrap.append(clueBar, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 20. MYSTERY BOX SHOWDOWN (BAAMBOOZLE STYLE) ─────────────────────────
    if (gameDef.id === 'baamboozle-boxes') {
      const boxes = payload.boxes || [];
      setPrompt('🎁 Pick any Mystery Box for a speaking challenge, +2 Bonus Stars, or funny twist!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      const reveal = document.createElement('div');
      reveal.className = 'bobo-order';
      reveal.textContent = '✨ Tap a numbered Mystery Box below!';
      const grid = document.createElement('div');
      grid.className = 'bingo-grid';
      boxes.forEach((bx) => {
        const btn = document.createElement('button');
        btn.className = 'mystery-box-btn';
        btn.innerHTML = `<span style="font-size:1.6rem;font-weight:900">${bx.num}</span><span class="mini-tag">🎁 OPEN</span>`;
        btn.onclick = () => {
          if (btn.classList.contains('opened')) return;
          btn.classList.add('opened');
          btn.innerHTML = `<span class="em">${bx.emoji}</span><span class="wd">+${bx.points} pts</span>`;
          reveal.textContent = `${bx.emoji} Box #${bx.num}: ${bx.prompt}`;
          burstConfetti(bx.type === 'bonus' ? 30 : 14);
          emit({ gameId: gameDef.id, action: 'open_mystery_box', chosen: bx.prompt, expected: bx.word || bx.type, correct: true, stayRound: true });
        };
        grid.appendChild(btn);
      });
      wrap.append(reveal, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 21. ORDER IT! COMPARATIVES RACE ─────────────────────────────────────
    if (gameDef.id === 'big-bigger-biggest') {
      const ordered = payload.ordered || [];
      if (!ordered.length) return;
      const scrambled = ordered.slice().sort(() => Math.random() - 0.5);
      let picked = [];
      setPrompt(payload.instruction || '📏 Tap from SMALLEST → BIGGEST!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const slots = document.createElement('div');
      slots.className = 'train-track';
      slots.innerHTML = '<span class="muted">Smallest → Biggest:</span>';
      const row = document.createElement('div');
      row.className = 'choice-grid';
      const redraw = () => {
        slots.innerHTML = '<span style="font-weight:700">📏 Order:</span> ' + picked.map((p) => `<span class="train-car placed">${p.emoji} ${p.word}</span>`).join(' < ');
        if (picked.length === ordered.length) {
          const correct = picked.every((p, i) => p.id === ordered[i].id);
          if (correct) burstConfetti(28);
          emit({ gameId: gameDef.id, action: 'order_comparatives', chosen: picked.map((p) => p.word).join(' < '), expected: ordered.map((p) => p.word).join(' < '), correct });
          if (!correct) setTimeout(() => { picked = []; redraw(); }, 900);
        }
      };
      scrambled.forEach((o) => {
        const btn = document.createElement('button');
        btn.className = 'choice-card';
        btn.innerHTML = `<span class="em">${o.emoji}</span><div>${o.word}</div>`;
        btn.onclick = () => {
          if (picked.some((p) => p.id === o.id)) return;
          picked.push(o);
          redraw();
        };
        row.appendChild(btn);
      });
      wrap.append(slots, row);
      container.appendChild(wrap);
      return;
    }

    // ── 22. ACT IT OUT! CHARADES STUDIO ─────────────────────────────────────
    if (gameDef.id === 'emoji-charades') {
      const cards = payload.cards || [];
      if (!cards.length) return;
      const card = cards[state.round % cards.length];
      setPrompt('🎬 Act this out in front of the camera so Teacher can guess — then shout the English word!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      const stage = document.createElement('div');
      stage.className = 'card quiz-hero';
      stage.style.textAlign = 'center';
      stage.innerHTML = `<div style="font-size:.82rem;color:#fde68a">🎬 SECRET CHARADES CARD</div><div style="font-size:4rem;margin:8px 0">${card.emoji}</div><div style="font-size:1.5rem;font-weight:900">${card.word}</div><div style="opacity:.85;margin-top:4px">${card.hint}</div>`;
      const btn = document.createElement('button');
      btn.className = 'btn btn-gold btn-lg';
      btn.textContent = '🎭 I Acted It Out! Ask Teacher to Guess!';
      btn.onclick = () => {
        burstConfetti();
        emit({ gameId: gameDef.id, action: 'charades_act', chosen: `Acted out "${card.word}" on camera!`, expected: card.word, correct: true, isMilestone: true });
      };
      wrap.append(stage, btn);
      container.appendChild(wrap);
      return;
    }

    // ── 23. ALPHABET SOUP SPELLING BEE ──────────────────────────────────────
    if (gameDef.id === 'spelling-bees') {
      const words = payload.words || [];
      if (!words.length) return;
      const wObj = words[state.round % words.length];
      const letters = wObj.word.split('');
      const scrambled = letters.map((ch, i) => ({ ch, i })).sort(() => Math.random() - 0.5);
      let built = [];
      setPrompt(`🐝 Spell the word for ${wObj.emoji}! (${wObj.hint})`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      const pic = document.createElement('div');
      pic.style.fontSize = '3.2rem';
      pic.textContent = wObj.emoji;
      const slotBar = document.createElement('div');
      slotBar.className = 'row center gap-xs';
      const tileBar = document.createElement('div');
      tileBar.className = 'row center gap-xs';
      tileBar.style.flexWrap = 'wrap';

      const redraw = () => {
        slotBar.innerHTML = letters.map((_, idx) => `<div class="spell-slot">${built[idx] ? built[idx].ch : '_'}</div>`).join('');
        if (built.length === letters.length) {
          const word = built.map((b) => b.ch).join('');
          const correct = word === wObj.word;
          if (correct) burstConfetti();
          emit({ gameId: gameDef.id, action: 'spell_word', chosen: word, expected: wObj.word, correct });
          if (!correct) setTimeout(() => { built = []; tileBar.querySelectorAll('button').forEach((x) => { x.disabled = false; }); redraw(); }, 900);
        }
      };
      redraw();
      scrambled.forEach((tile) => {
        const b = document.createElement('button');
        b.className = 'train-car';
        b.style.fontSize = '1.25rem';
        b.style.minWidth = '46px';
        b.textContent = tile.ch;
        b.onclick = () => {
          b.disabled = true;
          built.push(tile);
          redraw();
        };
        tileBar.appendChild(b);
      });
      const clearBtn = document.createElement('button');
      clearBtn.className = 'btn btn-ghost btn-sm';
      clearBtn.textContent = '↺ Clear Letters';
      clearBtn.onclick = () => { built = []; tileBar.querySelectorAll('button').forEach((x) => { x.disabled = false; }); redraw(); };
      wrap.append(pic, slotBar, tileBar, clearBtn);
      container.appendChild(wrap);
      return;
    }

    // ── 24. TRUE OR SILLY?! FACT BLASTER ────────────────────────────────────
    if (gameDef.id === 'true-or-silly') {
      const list = payload.statements || [];
      if (!list.length) return;
      const item = list[state.round % list.length];
      setPrompt('🤪 Is Teacher’s statement TRUE or totally SILLY?!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const card = document.createElement('div');
      card.className = 'card quiz-hero';
      card.style.textAlign = 'center';
      card.innerHTML = `<div style="font-size:3rem">${item.emoji}</div><div style="font-size:1.3rem;font-weight:800;margin-top:6px">"${item.statement}"</div>`;
      const row = document.createElement('div');
      row.className = 'grid-2 gap-md';
      const bTrue = document.createElement('button');
      bTrue.className = 'choice-card';
      bTrue.innerHTML = '<span class="em">✅</span><div>TRUE FACT!</div>';
      const bSilly = document.createElement('button');
      bSilly.className = 'choice-card';
      bSilly.innerHTML = '<span class="em">🤪</span><div>SILLY JOKE!</div>';
      const check = (ans) => {
        const correct = ans === Boolean(item.isTrue);
        if (correct) burstConfetti();
        card.innerHTML += `<div style="margin-top:10px;color:#fde68a;font-weight:700">${item.fix}</div>`;
        emit({ gameId: gameDef.id, action: 'true_or_silly', chosen: ans ? 'TRUE' : 'SILLY', expected: item.isTrue ? 'TRUE' : 'SILLY', correct });
      };
      bTrue.onclick = () => check(true);
      bSilly.onclick = () => check(false);
      row.append(bTrue, bSilly);
      wrap.append(card, row);
      container.appendChild(wrap);
      return;
    }

    // ── 25. STOP THE BUS! CATEGORIES BLITZ ──────────────────────────────────
    if (gameDef.id === 'stop-the-bus') {
      const letter = payload.letter || 'S';
      const choices = payload.choices || [];
      setPrompt(`🚌 Tap ALL pictures starting with the magic letter "${letter}" to STOP THE BUS!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const header = document.createElement('div');
      header.className = 'bobo-order';
      header.innerHTML = `🚌 MAGIC LETTER: <b style="font-size:1.5rem;color:#4f46e5">"${letter}"</b> — Find all matching words!`;
      const grid = document.createElement('div');
      grid.className = 'food-grid';
      let foundNeeded = choices.filter((c) => c.startsWithLetter).length;
      let foundNow = 0;
      choices.forEach((c) => {
        const btn = document.createElement('button');
        btn.className = 'food-card';
        btn.innerHTML = `<span class="em">${c.emoji}</span><span>${c.word}</span>`;
        btn.onclick = () => {
          const correct = Boolean(c.startsWithLetter);
          if (correct && !btn.classList.contains('found-bus')) {
            btn.classList.add('found-bus');
            btn.style.background = '#d1fae5';
            foundNow += 1;
            burstConfetti(14);
            emit({ gameId: gameDef.id, action: 'stop_the_bus', chosen: c.word, expected: `Starts with ${letter}`, correct: true, stayRound: foundNow < foundNeeded });
          } else if (!correct) {
            emit({ gameId: gameDef.id, action: 'stop_the_bus', chosen: c.word, expected: `Starts with ${letter}`, correct: false });
          }
        };
        grid.appendChild(btn);
      });
      wrap.append(header, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 26. 3-CLUE TREASURE RIDDLE VAULT ────────────────────────────────────
    if (gameDef.id === 'riddle-vault') {
      const rounds = payload.rounds || [];
      if (!rounds.length) return;
      const r = rounds[state.round % rounds.length];
      let revealed = 1;
      setPrompt('🔐 Unlock the Treasure Vault! Fewer clues = MORE bonus stars!');
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      const cluesBox = document.createElement('div');
      cluesBox.className = 'card quiz-hero';
      const drawClues = () => {
        cluesBox.innerHTML = '<div style="font-size:.82rem;color:#fde68a;font-weight:700">🔐 TREASURE RIDDLE VAULT</div>' +
          r.clues.slice(0, revealed).map((cl) => `<div style="margin-top:6px;font-weight:700">• ${cl}</div>`).join('');
      };
      drawClues();
      const moreBtn = document.createElement('button');
      moreBtn.className = 'btn btn-ghost btn-sm';
      moreBtn.textContent = '💡 Reveal Next Clue';
      moreBtn.onclick = () => {
        if (revealed < r.clues.length) { revealed += 1; drawClues(); }
      };
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      r.options.forEach((o) => {
        const card = document.createElement('button');
        card.className = 'choice-card';
        card.innerHTML = `<span class="em">${o.emoji}</span><div>${o.word}</div>`;
        card.onclick = () => {
          const correct = o.word === r.answer;
          if (correct) burstConfetti(32);
          emit({ gameId: gameDef.id, action: 'riddle_vault', chosen: o.word, expected: r.answer, correct, isMilestone: correct });
        };
        grid.appendChild(card);
      });
      wrap.append(cluesBox, moreBtn, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 27. SING-ALONG KARAOKE STUDIO (ABC, TOPIC & MANDATORY GOODBYE SONG!) ─
    if (gameDef.id === 'sing-along') {
      const song = payload.song || { title: 'Rainbow ABC Song', emoji: '🎵', bpm: 112, lines: [{ text: 'A B C D E F G!', action: '👏 Clap!', notes: ['C4','E4','G4'] }] };
      state.currentSnapshot.songTitle = song.title;
      state.currentSnapshot.visibleItems = (song.lines || []).slice(0, 4).map((ln) => ({ word: ln.text, emoji: song.emoji }));
      state.currentSnapshot.currentTarget = { word: song.title, clue: `Sing-along song: ${song.title}` };
      setPrompt(`🎵 Sing aloud with Teacher! ${song.title}`);
      const wrap = document.createElement('div');
      wrap.className = 'karaoke-stage';
      let playing = false;
      let lineIdx = 0;
      let timers = [];
      let synthCtx = null;

      const header = document.createElement('div');
      header.className = 'karaoke-header';
      header.innerHTML = `
        <div style="font-size:2.1rem">${song.emoji}</div>
        <div>
          <div style="font-size:1.2rem;font-weight:800">${song.title}</div>
          <div style="font-size:.82rem;opacity:.85">🎯 ${song.skill || 'Sing-Along English'} · Lv.${song.minLevel || 1}–${song.maxLevel || 6}</div>
        </div>
      `;

      const lyricsBox = document.createElement('div');
      lyricsBox.className = 'karaoke-lyrics';
      const actionBadge = document.createElement('div');
      actionBadge.className = 'karaoke-action';
      const drawLines = () => {
        lyricsBox.innerHTML = '';
        (song.lines || []).forEach((ln, i) => {
          const div = document.createElement('div');
          div.className = `karaoke-line ${i === lineIdx ? 'active' : i < lineIdx ? 'done' : ''}`;
          div.textContent = ln.text;
          lyricsBox.appendChild(div);
        });
        const active = song.lines[lineIdx] || song.lines[0];
        actionBadge.textContent = active ? `🤸 Action: ${active.action}` : '';
      };
      drawLines();

      const stopSong = () => {
        playing = false;
        timers.forEach((t) => clearTimeout(t));
        timers = [];
        if (synthCtx) { try { synthCtx.close(); } catch (_) {} synthCtx = null; }
      };
      state.cleanupFns.push(stopSong);

      const controls = document.createElement('div');
      controls.className = 'row center gap-sm mt-sm';
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'btn btn-gold btn-lg';
      playBtn.textContent = '▶️ Start Music & Sing Along!';
      state.activeSongStartBtn = playBtn;
      const finishBtn = document.createElement('button');
      finishBtn.className = 'btn btn-primary';
      finishBtn.textContent = '🌟 We Sang It Together!';

      playBtn.onclick = () => {
        if (playing) {
          stopSong();
          playBtn.textContent = '▶️ Start Music & Sing Along!';
          return;
        }
        playing = true;
        lineIdx = 0;
        playBtn.textContent = '⏹ Stop Music';
        try { synthCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {}
        const beatMs = Math.round((60 / (song.bpm || 115)) * 1000);
        let offsetMs = 0;
        (song.lines || []).forEach((ln, idx) => {
          const notes = ln.notes || ['C4', 'E4', 'G4', 'C5'];
          const lineDurMs = Math.max(2400, notes.length * beatMs * 0.85);
          const tid = setTimeout(() => {
            if (!playing) return;
            lineIdx = idx;
            drawLines();
            if (synthCtx) {
              const now = synthCtx.currentTime + 0.04;
              notes.forEach((n, ni) => playNote(synthCtx, n, now + ni * (beatMs / 1000) * 0.78, (beatMs / 1000) * 0.7));
            }
          }, offsetMs);
          timers.push(tid);
          offsetMs += lineDurMs;
        });
        timers.push(setTimeout(() => {
          stopSong();
          playBtn.textContent = '🔁 Sing Again!';
          burstConfetti(35);
          emit({ gameId: gameDef.id, action: 'sing_along_complete', chosen: `Sang "${song.title}"`, expected: song.title, correct: true, isMilestone: true, stayRound: true });
        }, offsetMs + 400));
      };

      finishBtn.onclick = () => {
        stopSong();
        burstConfetti(30);
        emit({ gameId: gameDef.id, action: 'sing_along_complete', chosen: `Sang "${song.title}"`, expected: song.title, correct: true, isMilestone: true, stayRound: true });
      };

      controls.append(playBtn, finishBtn);
      wrap.append(header, lyricsBox, actionBadge, controls);
      container.appendChild(wrap);
      return;
    }

    // ── 28. VIP VIDEO THEATER (WATCH -> AUTO-PAUSE -> TEACHER EXPLAINS -> RESUME!) ──
    if (gameDef.id === 'video-theater') {
      const vl = payload.videoLesson;
      if (!vl) {
        container.innerHTML = `<div class="card center" style="padding:28px;text-align:center"><div style="font-size:3rem">📽️</div><h3>ยังไม่มีคลิปรายการในห้องเรียน</h3><p class="muted mt-xs">ผู้ปกครอง/แอดมินสามารถสร้างคลิปบทเรียนจากโรงงานวิดีโอ (Video Factory) ได้ในหน้า Super Admin</p></div>`;
        return;
      }
      state.currentSnapshot.videoTitle = vl.title;
      state.currentSnapshot.videoTopic = vl.topic;
      state.currentSnapshot.visibleItems = (vl.pausePoints || []).map((pp) => ({ word: pp.title, emoji: vl.thumbnailEmoji || '📽️', clue: pp.teacherExplain }));
      state.currentSnapshot.currentTarget = { word: vl.title, clue: `Educational video about ${vl.topic}. Explain first before asking!` };
      setPrompt(`📽️ Video Theater: "${vl.title}" — กดเล่นคลิปแล้วฟังคุณครูอธิบายสนุกๆ กันนะ!`);
      const wrap = document.createElement('div');
      wrap.className = 'video-theater-stage';

      const screenWrap = document.createElement('div');
      screenWrap.className = 'video-screen-wrap';

      const video = document.createElement('video');
      video.className = 'theater-video';
      video.playsInline = true;
      video.controls = false;
      if (vl.streamUrl) video.src = `${apiBase()}${vl.streamUrl}`;
      state.activeVideoEl = video;

      // Teacher Pause & Explain Spotlight Overlay!
      const overlay = document.createElement('div');
      overlay.className = 'theater-explain-overlay hidden';
      state.activeVideoPauseOverlay = overlay;

      screenWrap.append(video, overlay);

      const pausePoints = Array.isArray(vl.pausePoints) ? vl.pausePoints : [];
      const triggeredCueIds = new Set();

      const triggerCuePause = (cue, manual = false) => {
        video.pause();
        const vocabHtml = (cue.vocab || []).map((v) => `<span class="vocab-pill">${v}</span>`).join('');
        overlay.innerHTML = `
          <div class="explain-card">
            <div class="explain-badge">⏸ TEACHER PAUSE & EXPLAIN</div>
            <h4>${cue.title || vl.title}</h4>
            <p class="explain-text">${cue.teacherExplain}</p>
            ${vocabHtml ? `<div class="row center gap-xs mt-xs">${vocabHtml}</div>` : ''}
            <div class="explain-q">❓ ${cue.question || 'What did you see in this scene?'}</div>
            <div class="row center gap-sm mt-sm">
              <button class="btn btn-gold" id="btn-theater-resume">▶️ Resume Video</button>
              <button class="btn btn-primary" id="btn-theater-answer">⭐ I Answered Teacher!</button>
            </div>
          </div>
        `;
        overlay.classList.remove('hidden');
        overlay.querySelector('#btn-theater-resume').onclick = () => {
          overlay.classList.add('hidden');
          video.play().catch(() => {});
        };
        overlay.querySelector('#btn-theater-answer').onclick = () => {
          burstConfetti(18);
          overlay.classList.add('hidden');
          video.play().catch(() => {});
          emit({ gameId: gameDef.id, action: 'video_quiz_answered', chosen: cue.expectedAnswer || cue.title, expected: cue.expectedAnswer || cue.title, correct: true, stayRound: true });
        };
        emit({
          gameId: gameDef.id,
          action: manual ? 'video_manual_pause' : 'video_cue_pause',
          chosen: `Paused "${vl.title}" at ${Math.round(video.currentTime)}s (${cue.title})`,
          expected: cue.expectedAnswer || cue.title,
          teacherCueText: `VIDEO PAUSED at "${cue.title}". Key words on screen: ${(cue.vocab || [vl.topic]).join(', ')}. FIRST gently explain what is in this scene in 1-2 short warm Thai+English sentences and teach 1 easy word from those key words. DO NOT quiz the child on anything you have not explained yet!`,
          correct: true,
          stayRound: true,
          noScore: true
        });
      };

      // Timeline + Cue Pins
      const cueBar = document.createElement('div');
      cueBar.className = 'theater-cue-bar';
      pausePoints.forEach((pp, i) => {
        const pin = document.createElement('button');
        pin.className = 'cue-pin-btn';
        pin.textContent = `📌 ${pp.timeSec}s · ${pp.title}`;
        pin.onclick = () => {
          try { video.currentTime = Math.max(0, pp.timeSec - 0.2); } catch (_) {}
          triggeredCueIds.add(pp.id || i);
          triggerCuePause(pp, true);
        };
        cueBar.appendChild(pin);
      });

      const ctrlBar = document.createElement('div');
      ctrlBar.className = 'row between center gap-xs mt-xs';
      const btnPlay = document.createElement('button');
      btnPlay.className = 'btn btn-gold btn-sm';
      btnPlay.textContent = '▶️ Play Clip';
      const btnPauseAsk = document.createElement('button');
      btnPauseAsk.className = 'btn btn-primary btn-sm';
      btnPauseAsk.textContent = '⏸ Pause & Teacher Explain';
      const timeLbl = document.createElement('span');
      timeLbl.className = 'muted text-sm';
      timeLbl.textContent = `0:00 / 0:${String(Math.round(vl.durationSec || 21)).padStart(2, '0')}`;

      btnPlay.onclick = () => {
        if (video.paused) {
          overlay.classList.add('hidden');
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      };
      btnPauseAsk.onclick = () => {
        const t = Math.round(video.currentTime || 0);
        const nearest = pausePoints.find((pp) => Math.abs(pp.timeSec - t) <= 4) || {
          title: `Scene at ${t}s`,
          teacherExplain: `Let us pause right at ${t} seconds! Look carefully at the screen in "${vl.title}"!`,
          question: 'What English words can you spot or describe in this scene?',
          expectedAnswer: vl.topic,
          vocab: [vl.topic]
        };
        triggerCuePause(nearest, true);
      };

      video.onplay = () => { btnPlay.textContent = '⏸ Pause'; };
      video.onpause = () => { btnPlay.textContent = '▶️ Play Clip'; };
      video.ontimeupdate = () => {
        const cur = Math.floor(video.currentTime || 0);
        const dur = Math.floor(video.duration || vl.durationSec || 21);
        timeLbl.textContent = `${Math.floor(cur / 60)}:${String(cur % 60).padStart(2, '0')} / ${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')}`;
        // Note: No blind jarring auto-pause! Teacher can pause via board_video_control("pause") or student/parent can tap any Chapter Pin or Pause button.
      };

      ctrlBar.append(btnPlay, btnPauseAsk, timeLbl);
      wrap.append(screenWrap, ctrlBar, cueBar);
      container.appendChild(wrap);
    }
  }

  return {
    render,
    burstConfetti,
    controlVideo,
    highlightWord,
    showTeachCard,
    hideTeachCard,
    startSong,
    getBoardState,
    playSfx
  };
})();
