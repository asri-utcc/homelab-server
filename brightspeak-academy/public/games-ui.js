'use strict';

/**
 * BrightSpeak Interactive 10-Game Renderer
 * Touch-first (iPad Landscape + Mobile Portrait) with instant feedback & teacher callback
 */
window.BrightSpeakGames = (function () {
  let state = {
    gameId: 'safari-ispy',
    round: 0,
    target: null,
    selectedToy: null,
    placedToys: {},
    trainWords: [],
    wheelAngle: 0,
    onEvent: null
  };

  function emit(evt) {
    if (typeof state.onEvent === 'function') state.onEvent(evt);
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

  function render(container, gameDef, opts = {}) {
    state.gameId = gameDef.id;
    state.round = opts.round || 0;
    state.onEvent = opts.onEvent || null;
    container.innerHTML = '';

    const setPrompt = (txt) => {
      const el = document.getElementById('board-game-prompt');
      if (el) el.textContent = txt;
    };

    // 1. SAFARI I-SPY
    if (gameDef.id === 'safari-ispy') {
      const items = gameDef.items || [];
      const target = items[state.round % items.length];
      state.target = target;
      setPrompt(target.clue1);
      const stage = document.createElement('div');
      stage.className = 'safari-stage';
      items.forEach((it) => {
        const btn = document.createElement('button');
        btn.className = 'safari-item';
        btn.style.left = `${it.x}%`;
        btn.style.top = `${it.y}%`;
        btn.innerHTML = `<span class="em">${it.emoji}</span><span class="wd">${it.word}</span>`;
        btn.onclick = () => {
          const correct = it.id === target.id;
          if (correct) { btn.classList.add('found'); burstConfetti(); }
          emit({ gameId: gameDef.id, action: 'tap_item', chosen: it.word, expected: target.word, correct });
        };
        stage.appendChild(btn);
      });
      container.appendChild(stage);
      return;
    }

    // 2. FEED BOBO THE HUNGRY DRAGON
    if (gameDef.id === 'feed-bobo') {
      const items = gameDef.items || [];
      const target = items[state.round % items.length];
      state.target = target;
      setPrompt(target.phrase);
      const wrap = document.createElement('div');
      wrap.className = 'bobo-stage';
      const bobo = document.createElement('div');
      bobo.className = 'bobo-dragon';
      bobo.innerHTML = '🐉<div style="font-size:.9rem;font-weight:700;color:#92400e">Bobo the Dragon</div>';
      const order = document.createElement('div');
      order.className = 'bobo-order';
      order.textContent = `🍽️ "${target.phrase}"`;
      const grid = document.createElement('div');
      grid.className = 'food-grid';
      items.forEach((f) => {
        const card = document.createElement('button');
        card.className = 'food-card';
        card.innerHTML = `<span class="em">${f.emoji}</span><span>${f.word}</span>`;
        card.onclick = () => {
          const correct = f.id === target.id;
          bobo.className = `bobo-dragon ${correct ? 'happy' : 'yuck'}`;
          bobo.innerHTML = correct ? '🐉😋<div style="font-size:.9rem;font-weight:700;color:#047857">Yummy!</div>' : '🐉😝<div style="font-size:.9rem;font-weight:700;color:#b91c1c">Blegh! Not that!</div>';
          if (correct) burstConfetti();
          emit({ gameId: gameDef.id, action: 'feed_bobo', chosen: f.word, expected: target.word, correct });
        };
        grid.appendChild(card);
      });
      wrap.append(bobo, order, grid);
      container.appendChild(wrap);
      return;
    }

    // 3. MAGIC TREEHOUSE ROOM DECORATOR (Prepositions)
    if (gameDef.id === 'magic-room') {
      const toys = gameDef.toys || [];
      const zones = gameDef.zones || [];
      const targetToy = toys[state.round % toys.length];
      const targetZone = zones[state.round % zones.length];
      state.target = { toy: targetToy, zone: targetZone };
      state.selectedToy = targetToy;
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
        tb.className = `toy-btn ${t.id === state.selectedToy.id ? 'selected' : ''}`;
        tb.innerHTML = `<span>${t.emoji}</span><span style="font-size:.82rem">${t.word}</span>`;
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

    // 4. SPIN THE MAGIC ACTION WHEEL
    if (gameDef.id === 'magic-wheel') {
      const missions = gameDef.missions || [];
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
        }, 1200);
      };
      wrap.append(disc, banner, btn);
      container.appendChild(wrap);
      return;
    }

    // 5. CHOOSE-YOUR-OWN STORYBOOK
    if (gameDef.id === 'choose-story') {
      const ch = (gameDef.chapters || [])[state.round % (gameDef.chapters || []).length];
      setPrompt(ch.prompt);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.style.padding = '10px';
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

    // 6. BALLOON POP SPEED RUSH
    if (gameDef.id === 'balloon-pop') {
      const sets = gameDef.sets || [];
      const set = sets[state.round % sets.length];
      const target = set[(state.round * 2) % set.length];
      state.target = target;
      setPrompt(`Pop the ${target.word.toUpperCase()} balloon before time runs out!`);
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

    // 7. SENTENCE EXPRESS TRAIN
    if (gameDef.id === 'sentence-train') {
      const puzzles = gameDef.puzzles || [];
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

    // 8. PHONICS SOUND DETECTIVE
    if (gameDef.id === 'phonics-detective') {
      const r = (gameDef.rounds || [])[state.round % (gameDef.rounds || []).length];
      setPrompt(`Which picture starts with the sound ${r.sound}?`);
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

    // 9. VIP MINI-THEATER ROLEPLAY
    if (gameDef.id === 'mini-roleplay') {
      const sc = (gameDef.scenarios || [])[state.round % (gameDef.scenarios || []).length];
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
        btn.innerHTML = `<span style="font-size:1.2rem">${prop}</span><div class="muted" style="font-size:.76rem">Tap & Say!</div>`;
        btn.onclick = () => {
          burstConfetti(12);
          emit({ gameId: gameDef.id, action: 'roleplay_prop', chosen: `I would like ${prop}, please!`, expected: prop, correct: true });
        };
        grid.appendChild(btn);
      });
      wrap.append(stage, grid);
      container.appendChild(wrap);
      return;
    }

    // 10. CROWN BOSS REVIEW QUIZ SHOW
    if (gameDef.id === 'boss-quiz') {
      const qs = gameDef.defaultQuestions || [];
      const q = qs[state.round % qs.length];
      setPrompt(`👑 BOSS QUESTION: ${q.q}`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const qCard = document.createElement('div');
      qCard.className = 'card';
      qCard.style.background = 'linear-gradient(135deg, #312e81, #4f46e5)';
      qCard.style.color = '#fff';
      qCard.innerHTML = `<div style="font-size:.82rem;color:#fde68a;font-weight:700">👑 GOLDEN CROWN SHOWDOWN</div><div style="font-size:1.25rem;font-weight:700;margin-top:6px">${q.q}</div>`;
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
    }
  }

  return { render, burstConfetti };
})();
