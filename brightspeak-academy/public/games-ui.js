'use strict';

/**
 * BrightSpeak Interactive 28-Mode Classroom Game Engine v2
 * - Structured 2-Phase Vocab Gameplay: Stage 1 (Learn & Repeat ONCE) -> Stage 2 (Shuffled Random Quiz) -> Stage 3 (Victory & Auto-Next Game!)
 * - Finite Non-Repeating Fisher-Yates Queues across ALL 28 modes (ZERO infinite modulo looping!)
 * - Full Two-Way Teacher Control: board_set_target (exact or random), board_shuffle_quiz, board_circle_item, board_mark_spoken_correct, board_next_round
 * - Micro-review cap: missed words may get at most 1 retry, never endless loops
 */
window.BrightSpeakGames = (function () {
  const TWO_PHASE_GAMES = new Set(['safari-ispy', 'feed-bobo', 'balloon-pop', 'magic-room']);

  let state = {
    gameId: 'safari-ispy',
    gameName: '',
    gameDef: null,
    payload: {},
    stepKey: '',
    onEvent: null,
    onRequestNextStep: null,
    onRequestReplay: null,
    nextStepInfo: null,
    victoryDisplaySec: 8,
    hideStudentBoardControls: true,
    isTeacherSpeakingFn: null,
    cleanupFns: [],
    activeVictoryTimer: null,
    activeVideoEl: null,
    activeVideoPauseOverlay: null,
    activeSongStartBtn: null,
    containerEl: null,
    currentSnapshot: null,
    wheelAngle: 0,
    placedToys: {},
    selectedToy: null,
    trainWords: []
  };

  let session = createEmptySession();

  function createEmptySession() {
    return {
      key: '',
      gameId: '',
      gameName: '',
      gameEmoji: '🎮',
      supportsLearnPhase: false,
      phase: 'quiz', // 'learn' | 'quiz' | 'completed'
      displayItems: [], // visual order on screen (shuffled when entering quiz!)
      learnQueue: [],   // items to introduce ONCE in learn phase
      learnIndex: 0,
      taughtWords: new Set(),
      quizQueue: [],    // Fisher-Yates randomized round targets (finite!)
      quizIndex: 0,
      totalQuizRounds: 0,
      completedWords: new Set(),
      retriedWords: new Set(),
      customTarget: null,
      showHintForCurrent: false,
      starsInGame: 0,
      correctInGame: 0,
      attemptsInGame: 0,
      completedAtMs: 0,
      lastTaughtWord: null,
      roundLocked: false,
      // Stateful multi-action games (bingo, boxes, memory-flip, stop-the-bus, etc.)
      extraState: {}
    };
  }

  function fisherYates(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function shuffleAvoidFirst(arr, avoidWord, keyFn = (x) => x.word) {
    const out = fisherYates(arr);
    if (avoidWord && out.length > 1 && String(keyFn(out[0])).toLowerCase() === String(avoidWord).toLowerCase()) {
      const swapIdx = 1 + Math.floor(Math.random() * (out.length - 1));
      const tmp = out[0];
      out[0] = out[swapIdx];
      out[swapIdx] = tmp;
    }
    return out;
  }

  function clearVictoryTimer() {
    if (state.activeVictoryTimer) {
      clearInterval(state.activeVictoryTimer);
      state.activeVictoryTimer = null;
    }
  }

  function runCleanups() {
    clearVictoryTimer();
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
        : kind === 'fanfare' ? [['C5', 0, 0.11], ['E5', 0.1, 0.11], ['G5', 0.2, 0.14], ['C6', 0.34, 0.34]]
        : kind === 'shuffle' ? [['G4', 0, 0.07], ['C5', 0.07, 0.07], ['E5', 0.14, 0.12]]
        : kind === 'try' ? [['E4', 0, 0.12], ['C4', 0.1, 0.18]]
        : [['G4', 0, 0.08]];
      const freqMap = { C4: 261.6, D4: 293.7, E4: 329.6, G4: 392.0, C5: 523.3, E5: 659.3, G5: 784.0, C6: 1046.5 };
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

  function highlightWord(word, style = 'circle') {
    if (!state.containerEl || !word) return false;
    const needle = String(word).trim().toLowerCase();
    state.containerEl.querySelectorAll('.teacher-spotlight-item, .teacher-circle-item').forEach((el) => {
      el.classList.remove('teacher-spotlight-item', 'teacher-circle-item');
      const ring = el.querySelector('.teacher-circle-ring');
      if (ring) ring.remove();
    });
    const candidates = Array.from(state.containerEl.querySelectorAll('[data-word]'));
    const match = candidates.find((el) => (el.dataset.word || '').toLowerCase() === needle)
      || candidates.find((el) => (el.dataset.word || '').toLowerCase().includes(needle) || needle.includes((el.dataset.word || '').toLowerCase()));
    if (!match) return false;
    if (style === 'circle') {
      match.classList.add('teacher-circle-item');
      const ring = document.createElement('span');
      ring.className = 'teacher-circle-ring';
      ring.setAttribute('aria-hidden', 'true');
      match.appendChild(ring);
    } else {
      match.classList.add('teacher-spotlight-item');
    }
    try { match.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
    playSfx('tap');
    clearTimeout(match._hlT);
    match._hlT = setTimeout(() => {
      match.classList.remove('teacher-spotlight-item', 'teacher-circle-item');
      const r = match.querySelector('.teacher-circle-ring');
      if (r) r.remove();
    }, 12000);
    return true;
  }

  function showTeachCard({ word = '', thaiHint = '', exampleSentence = '', emoji = '' } = {}) {
    if (!state.containerEl || !word) return false;
    hideTeachCard();
    let foundEmoji = emoji;
    let foundTh = thaiHint;
    const allItems = (session.displayItems && session.displayItems.length)
      ? session.displayItems
      : ((state.currentSnapshot && state.currentSnapshot.visibleItems) || []);
    const m = allItems.find((it) => it && it.word && it.word.toLowerCase() === String(word).toLowerCase());
    if (m) {
      if (!foundEmoji) foundEmoji = m.emoji;
      if (!foundTh) foundTh = m.th || '';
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
    const snap = state.currentSnapshot
      ? { ...state.currentSnapshot }
      : { gameId: state.gameId, gameName: state.gameName, round: 1 };
    snap.phase = session.phase;
    snap.supportsLearnPhase = session.supportsLearnPhase;
    snap.taughtWords = [...session.taughtWords];
    snap.completedWords = [...session.completedWords];
    if (session.phase === 'learn') {
      snap.round = Math.min(session.learnQueue.length, session.taughtWords.size + 1);
      snap.totalRounds = session.learnQueue.length;
      snap.remainingWords = session.learnQueue
        .map((x) => x.word)
        .filter((w) => w && !session.taughtWords.has(w.toLowerCase()));
    } else if (session.phase === 'quiz') {
      const qp = getQuizProgress();
      snap.round = qp.current;
      snap.totalRounds = qp.total;
      snap.remainingWords = session.quizQueue
        .slice(session.quizIndex)
        .map((x) => (x && (x.word || x.target || x.answer || x.oddWord || x.command || x.title || x.label)) || '')
        .filter(Boolean);
    } else {
      snap.round = Math.max(1, session.totalQuizRounds);
      snap.totalRounds = Math.max(1, session.totalQuizRounds);
      snap.remainingWords = [];
    }
    snap.nextStepInfo = state.nextStepInfo || null;
    const promptEl = document.getElementById('board-game-prompt');
    if (promptEl && promptEl.textContent) snap.boardPrompt = promptEl.textContent.trim();
    // Filter out any popped/hidden items in balloon-pop quiz phase so AI ONLY sees clickable items!
    if (session.gameId === 'balloon-pop' && session.phase === 'quiz' && Array.isArray(snap.visibleItems)) {
      snap.visibleItems = snap.visibleItems.filter((it) => it && it.word && !session.completedWords.has(String(it.word).toLowerCase()));
    }
    if (state.containerEl) {
      const clickableEls = Array.from(state.containerEl.querySelectorAll('button[data-word]')).filter((b) => (
        !b.disabled && !b.classList.contains('popped') && !b.classList.contains('hidden')
      ));
      snap.clickableCount = clickableEls.length;
      if (!snap.visibleItems || !snap.visibleItems.length) {
        const btns = clickableEls.length
          ? clickableEls.slice(0, 12)
          : Array.from(state.containerEl.querySelectorAll('button')).filter((b) => !b.disabled && !b.classList.contains('popped')).slice(0, 12);
        snap.visibleItems = btns
          .map((b) => ({ word: (b.dataset.word || b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48) }))
          .filter((x) => x.word);
      }
    }
    return snap;
  }

  function emit(evt) {
    if (evt && !evt.noScore) {
      session.attemptsInGame += 1;
      if (evt.correct) session.correctInGame += 1;
    }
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

  function setPrompt(txt) {
    const el = document.getElementById('board-game-prompt');
    if (el) el.textContent = txt;
  }

  // ── SESSION INITIALIZATION (Finite & Randomized per Game!) ────────────────
  function initSession(stepKey, gameDef, payload) {
    runCleanups();
    session = createEmptySession();
    session.key = stepKey;
    session.gameId = gameDef.id;
    session.gameName = gameDef.name;
    session.gameEmoji = gameDef.emoji || '🎮';
    session.supportsLearnPhase = TWO_PHASE_GAMES.has(gameDef.id);
    state.placedToys = {};
    state.selectedToy = null;
    state.trainWords = [];

    const id = gameDef.id;
    if (id === 'safari-ispy' || id === 'feed-bobo') {
      const items = (payload.items || []).slice();
      session.phase = 'learn';
      session.displayItems = items.slice();
      session.learnQueue = items.slice();
      session.learnIndex = 0;
      session.quizQueue = shuffleAvoidFirst(items, items[items.length - 1] && items[items.length - 1].word);
      session.totalQuizRounds = Math.min(items.length, 5);
    } else if (id === 'balloon-pop') {
      const sets = payload.sets || [];
      const items = (sets[0] || []).slice(0, 6);
      session.phase = 'learn';
      session.displayItems = items.slice();
      session.learnQueue = items.slice();
      session.learnIndex = 0;
      session.quizQueue = shuffleAvoidFirst(items, items[items.length - 1] && items[items.length - 1].word);
      session.totalQuizRounds = Math.min(items.length, 5);
    } else if (id === 'magic-room') {
      const toys = (payload.toys || []).slice();
      const zones = (payload.zones || []).slice();
      session.phase = 'learn';
      session.displayItems = toys.slice();
      session.learnQueue = toys.slice();
      session.learnIndex = 0;
      const shuffledToys = shuffleAvoidFirst(toys, toys[toys.length - 1] && toys[toys.length - 1].word);
      const shuffledZones = fisherYates(zones);
      session.quizQueue = shuffledToys.map((t, idx) => ({
        word: t.word,
        th: t.th || '',
        emoji: t.emoji,
        toy: t,
        zone: shuffledZones[idx % shuffledZones.length]
      }));
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'phonics-detective') {
      session.quizQueue = fisherYates(payload.rounds || []).slice(0, 4);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'boss-quiz') {
      session.quizQueue = fisherYates(payload.defaultQuestions || []).slice(0, 3);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'odd-one-out') {
      session.quizQueue = fisherYates(payload.rounds || []).slice(0, 3);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'kims-memory-tray') {
      const items = (payload.items || []).slice();
      session.displayItems = items;
      session.quizQueue = fisherYates(items).slice(0, Math.min(3, items.length));
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'guess-who-grid') {
      const cards = (payload.cards || []).slice();
      session.displayItems = cards;
      session.quizQueue = fisherYates(cards).slice(0, Math.min(3, cards.length));
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'category-sorter') {
      const items = fisherYates(payload.items || []).slice(0, 5);
      session.displayItems = items;
      session.quizQueue = items;
      session.totalQuizRounds = items.length;
    } else if (id === 'simon-says-tpr') {
      session.quizQueue = fisherYates(payload.rounds || []).slice(0, 4);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'emoji-charades') {
      session.quizQueue = fisherYates(payload.cards || []).slice(0, 3);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'spelling-bees') {
      session.quizQueue = fisherYates(payload.words || []).slice(0, 3);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'true-or-silly') {
      session.quizQueue = fisherYates(payload.statements || []).slice(0, 4);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'riddle-vault') {
      session.quizQueue = fisherYates(payload.rounds || []).slice(0, 3);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'sentence-train') {
      session.quizQueue = fisherYates(payload.puzzles || []).slice(0, 3);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'choose-story') {
      session.quizQueue = fisherYates(payload.chapters || []).slice(0, 2);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'mini-roleplay') {
      session.quizQueue = fisherYates(payload.scenarios || []).slice(0, 2);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'magic-wheel') {
      session.quizQueue = fisherYates(payload.missions || []).slice(0, 3);
      session.totalQuizRounds = Math.max(1, Math.min(3, session.quizQueue.length || 3));
    } else if (id === 'phonics-spinner') {
      session.totalQuizRounds = 3;
      session.quizQueue = [{ word: 'Spin 1' }, { word: 'Spin 2' }, { word: 'Spin 3' }];
    } else if (id === 'story-dice') {
      session.totalQuizRounds = 2;
      session.quizQueue = [{ word: 'Story Roll 1' }, { word: 'Story Roll 2' }];
    } else if (id === 'baamboozle-boxes') {
      session.totalQuizRounds = Math.min(4, (payload.boxes || []).length || 4);
      session.extraState = { openedNums: new Set(), lastReveal: '✨ แตะเลือกกล่องปริศนาที่อยากเปิดได้เลย!' };
    } else if (id === 'word-bingo') {
      const cells = (payload.grid || []).slice();
      session.displayItems = cells;
      session.quizQueue = fisherYates(cells);
      session.totalQuizRounds = 3; // 3-in-a-row win
      session.extraState = { stamped: new Set() };
    } else {
      session.totalQuizRounds = 1;
    }
  }

  function getActiveLearnItem() {
    if (!session.learnQueue.length) return null;
    if (session.customTarget) return session.customTarget;
    for (let i = 0; i < session.learnQueue.length; i += 1) {
      const idx = (session.learnIndex + i) % session.learnQueue.length;
      const item = session.learnQueue[idx];
      if (item && !session.taughtWords.has(String(item.word || '').toLowerCase())) {
        session.learnIndex = idx;
        return item;
      }
    }
    return null;
  }

  function getQuizProgress() {
    const done = Math.max(session.quizIndex, session.completedWords.size);
    const remaining = Math.max(0, session.quizQueue.length - session.quizIndex);
    const total = Math.max(1, session.totalQuizRounds || (done + remaining));
    const current = Math.min(total, done + 1);
    const pct = Math.min(100, Math.round((done / total) * 100));
    return { done, current, total, pct };
  }

  function getActiveQuizItem() {
    if (session.customTarget) return session.customTarget;
    if (!session.quizQueue.length) return null;
    if (session.quizIndex >= session.quizQueue.length) return null;
    return session.quizQueue[session.quizIndex];
  }

  // Transition Stage 1 (Learn) -> Stage 2 (Shuffled Random Quiz!)
  function transitionToRandomQuiz(notifyTeacher = true) {
    if (!session.supportsLearnPhase) {
      // For single-phase games, shuffle remaining quiz items
      const rem = session.quizQueue.slice(session.quizIndex);
      if (rem.length > 1) {
        const curWord = rem[0] && (rem[0].word || rem[0].target || rem[0].answer || rem[0].oddWord);
        const reshuffled = shuffleAvoidFirst(rem, curWord, (x) => (x && (x.word || x.target || x.answer || x.oddWord)) || '');
        session.quizQueue = [...session.quizQueue.slice(0, session.quizIndex), ...reshuffled];
      }
      session.customTarget = null;
      session.showHintForCurrent = false;
      playSfx('shuffle');
      drawCurrentState();
      return getBoardState();
    }

    session.phase = 'quiz';
    session.customTarget = null;
    session.showHintForCurrent = false;
    session.completedWords = new Set();
    session.retriedWords = new Set();
    session.quizIndex = 0;

    // Shuffle VISUAL layout on screen so child must actually think & find!
    if (session.displayItems.length > 1) {
      const beforeOrder = session.displayItems.map((x) => x.word).join(',');
      let shuffled = fisherYates(session.displayItems);
      if (shuffled.map((x) => x.word).join(',') === beforeOrder) {
        shuffled = shuffled.slice(1).concat(shuffled[0]);
      }
      session.displayItems = shuffled;
    }

    // Build randomized NON-REPEATING quiz queue (different from Learn order!)
    if (session.gameId === 'magic-room') {
      const toys = shuffleAvoidFirst(session.displayItems, session.lastTaughtWord);
      const zones = fisherYates(state.payload.zones || []);
      session.quizQueue = toys.map((t, idx) => ({
        word: t.word,
        th: t.th || '',
        emoji: t.emoji,
        toy: t,
        zone: zones[idx % zones.length]
      }));
      session.totalQuizRounds = session.quizQueue.length;
    } else {
      const shuffledQ = shuffleAvoidFirst(session.displayItems, session.lastTaughtWord);
      session.quizQueue = shuffledQ.slice(0, Math.min(shuffledQ.length, 5));
      session.totalQuizRounds = session.quizQueue.length;
    }

    playSfx('shuffle');
    burstConfetti(18);
    drawCurrentState();

    const firstTarget = getActiveQuizItem();
    if (notifyTeacher && firstTarget) {
      emit({
        gameId: session.gameId,
        action: 'phase_quiz_start',
        chosen: 'Started Random Quiz',
        expected: firstTarget.word || '',
        correct: true,
        noScore: true,
        stayRound: true,
        teacherCueText: `Awesome! Learn Phase is DONE — NEVER repeat the linear vocabulary list again! The board just SHUFFLED all picture positions and switched to RANDOM QUIZ Mode (Question 1/${session.totalQuizRounds}). The NEW random target is "${firstTarget.word}"${firstTarget.th ? ` (${firstTarget.th})` : ''}. Cheerfully tell the child we shuffled the cards and playfully ask them to find "${firstTarget.word}" (e.g. "สลับการ์ดแล้วนะ! Where is ${firstTarget.word}? อันไหนคือ ${firstTarget.word} นะ? ลองแตะเลย!")!`
      });
    }
    return getBoardState();
  }

  function enterCompletedPhase(notifyTeacher = true) {
    if (session.phase === 'completed') return getBoardState();
    session.phase = 'completed';
    session.completedAtMs = Date.now();
    session.customTarget = null;
    playSfx('fanfare');
    burstConfetti(48);
    drawCurrentState();

    if (notifyTeacher) {
      const next = state.nextStepInfo;
      const nextLabel = next ? `"${next.name}" (${next.emoji})` : 'the next fun game';
      const autoNote = state.victoryDisplaySec > 0
        ? `The Victory Trophy screen is celebrating on screen right now for ${state.victoryDisplaySec} seconds before smoothly entering ${nextLabel}. DO NOT rush or call board_next_step() immediately — first cheer warmly for the child's stars and mastered words!`
        : `The Victory Trophy screen is on screen! Celebrate warmly in 1-2 short excited sentences, then call board_next_step() when ready to start ${nextLabel}!`;
      emit({
        gameId: session.gameId,
        action: 'game_completed',
        chosen: `Completed ${session.gameName}`,
        expected: session.gameName,
        correct: true,
        noScore: true,
        stayRound: true,
        isGameComplete: true,
        teacherCueText: `[GAME_COMPLETE] YAY! The student FINISHED ALL ROUNDS of "${session.gameName}"! DO NOT ask any more questions from this finished game! ${autoNote}`
      });
    }
    return getBoardState();
  }

  // Advance round cleanly (called after correct tap OR by Teacher's board_next_round / board_mark_spoken_correct)
  function advanceRound(opts = {}) {
    if (session.phase === 'completed') {
      return { ok: true, gameCompleted: true, phase: 'completed', nextStep: state.nextStepInfo, board: getBoardState() };
    }

    // Stage 1: Learn Phase -> mark current word taught and move to next unlearned word, or transition to Shuffled Random Quiz!
    if (session.phase === 'learn') {
      const cur = getActiveLearnItem();
      if (cur && cur.word) {
        session.taughtWords.add(cur.word.toLowerCase());
        session.lastTaughtWord = cur.word;
      }
      session.customTarget = null;
      const nextLearn = getActiveLearnItem();
      if (!nextLearn) {
        transitionToRandomQuiz(opts.notifyTeacher !== false);
        return {
          ok: true,
          phaseChanged: 'quiz',
          phase: 'quiz',
          gameCompleted: false,
          board: getBoardState()
        };
      }
      drawCurrentState();
      return {
        ok: true,
        phase: 'learn',
        gameCompleted: false,
        nextTarget: nextLearn.word,
        board: getBoardState()
      };
    }

    // Stage 2: Quiz Phase -> advance to next randomized target OR finish the game!
    const cur = getActiveQuizItem();
    const curWord = cur && (cur.word || cur.target || cur.answer || cur.oddWord || cur.command || cur.title || cur.label);
    if (curWord) session.completedWords.add(String(curWord).toLowerCase());

    if (session.customTarget) {
      // Remove customTarget from remaining queue if present so it isn't asked twice!
      const cw = String(session.customTarget.word || '').toLowerCase();
      session.quizQueue = session.quizQueue.filter((q, idx) => idx < session.quizIndex || String((q && q.word) || '').toLowerCase() !== cw);
      session.customTarget = null;
    } else {
      session.quizIndex += 1;
    }
    session.showHintForCurrent = false;

    // Skip any items already completed (e.g. via custom target earlier, or popped balloons!)
    while (session.quizIndex < session.quizQueue.length) {
      const cand = session.quizQueue[session.quizIndex];
      const candW = cand && (cand.word || cand.target || cand.answer || cand.oddWord);
      const alreadyDone = candW && session.completedWords.has(String(candW).toLowerCase());
      if (alreadyDone && (session.gameId === 'balloon-pop' || !cand._isRetry)) {
        session.quizIndex += 1;
      } else {
        break;
      }
    }

    // Hard safety invariant for balloon-pop: if ALL balloons have been popped, finish immediately!
    const allBalloonsPopped = session.gameId === 'balloon-pop'
      && session.displayItems.length > 0
      && session.displayItems.every((b) => b && b.word && session.completedWords.has(String(b.word).toLowerCase()));

    if (allBalloonsPopped || session.quizIndex >= session.quizQueue.length) {
      enterCompletedPhase(opts.notifyTeacher !== false);
      return {
        ok: true,
        gameCompleted: true,
        phase: 'completed',
        nextStep: state.nextStepInfo,
        board: getBoardState()
      };
    }

    drawCurrentState();
    return {
      ok: true,
      gameCompleted: false,
      phase: 'quiz',
      board: getBoardState()
    };
  }

  // Schedule at most 1 quick micro-review retry for a missed word (NEVER on vanishing-object games like balloon-pop!)
  function maybeScheduleSingleRetry(item) {
    if (!item || !item.word) return;
    if (session.gameId === 'balloon-pop') return;
    const key = item.word.toLowerCase();
    if (session.retriedWords.has(key)) return;
    // Cap total retries per game at 1 so games finish cleanly and naturally
    if (session.retriedWords.size >= 1) return;
    session.retriedWords.add(key);
    session.quizQueue.push({ ...item, _isRetry: true });
    session.totalQuizRounds = session.quizQueue.length;
  }

  // Teacher Tool: board_set_target(word | "random", { mode, circleHint })
  function setTarget(wordOrRandom, opts = {}) {
    if (session.phase === 'completed') {
      return { ok: false, error: 'Game is already complete — call board_next_step() to start the next game!', gameCompleted: true };
    }
    const mode = opts.mode || session.phase;
    if (mode === 'quiz' && session.phase === 'learn') {
      // Switch to quiz mode cleanly without losing visual clarity
      session.phase = 'quiz';
      session.completedWords = new Set();
      session.quizIndex = 0;
    }

    const pool = session.displayItems.length
      ? session.displayItems
      : (session.quizQueue.length ? session.quizQueue : []);
    if (!pool.length) return { ok: false, error: 'No selectable items on this board' };

    let chosen = null;
    const raw = String(wordOrRandom || 'random').trim().toLowerCase();
    if (!raw || raw === 'random' || raw === 'สุ่ม') {
      const doneSet = session.phase === 'learn' ? session.taughtWords : session.completedWords;
      const curTarget = session.phase === 'learn' ? getActiveLearnItem() : getActiveQuizItem();
      const curW = curTarget && curTarget.word ? curTarget.word.toLowerCase() : '';
      let candidates = pool.filter((it) => it && it.word && !doneSet.has(it.word.toLowerCase()) && it.word.toLowerCase() !== curW);
      if (!candidates.length) candidates = pool.filter((it) => it && it.word && !doneSet.has(it.word.toLowerCase()));
      if (!candidates.length) {
        // Everything already done!
        if (session.phase === 'learn') {
          transitionToRandomQuiz(false);
          return { ok: true, phaseChanged: 'quiz', board: getBoardState() };
        }
        enterCompletedPhase(false);
        return { ok: true, gameCompleted: true, board: getBoardState() };
      }
      chosen = candidates[Math.floor(Math.random() * candidates.length)];
    } else {
      chosen = pool.find((it) => it && it.word && it.word.toLowerCase() === raw)
        || pool.find((it) => it && it.word && (it.word.toLowerCase().includes(raw) || raw.includes(it.word.toLowerCase())));
    }

    if (!chosen) {
      return { ok: false, error: `Item "${wordOrRandom}" not found on current board`, visibleWords: pool.map((x) => x.word) };
    }

    // For magic-room, wrap toy + zone
    if (session.gameId === 'magic-room' && session.phase === 'quiz' && !chosen.toy) {
      const zones = state.payload.zones || [];
      const z = zones[Math.floor(Math.random() * zones.length)] || { id: 'on-bed', label: 'ON the bed', emoji: '🛏️' };
      session.customTarget = { word: chosen.word, th: chosen.th || '', emoji: chosen.emoji, toy: chosen, zone: z };
    } else {
      session.customTarget = chosen;
    }
    // If teacher explicitly re-targets a popped balloon in quiz phase, unpop it so it is clickable!
    if (session.gameId === 'balloon-pop' && session.phase === 'quiz' && chosen.word) {
      session.completedWords.delete(chosen.word.toLowerCase());
    }
    session.showHintForCurrent = false;
    drawCurrentState();
    if (opts.circleHint) {
      highlightWord(chosen.word, 'circle');
    }
    return {
      ok: true,
      phase: session.phase,
      target: chosen.word,
      thai: chosen.th || '',
      board: getBoardState()
    };
  }

  // Teacher Tool: board_mark_spoken_correct(word) — when child answers by VOICE instead of tapping!
  function markSpokenCorrect(word) {
    if (session.phase === 'completed') {
      return { ok: true, gameCompleted: true, board: getBoardState() };
    }
    const needle = String(word || '').trim().toLowerCase();

    if (session.phase === 'learn') {
      const match = (needle && session.learnQueue.find((it) => it.word && it.word.toLowerCase() === needle)) || getActiveLearnItem();
      if (match && match.word) {
        session.taughtWords.add(match.word.toLowerCase());
        session.lastTaughtWord = match.word;
      }
      playSfx('correct');
      session.customTarget = null;
      const nextLearn = getActiveLearnItem();
      if (!nextLearn) {
        transitionToRandomQuiz(false);
        return {
          ok: true,
          phaseChanged: 'quiz',
          phase: 'quiz',
          message: 'All words learned once! Switched to SHUFFLED RANDOM QUIZ mode!',
          board: getBoardState()
        };
      }
      drawCurrentState();
      return {
        ok: true,
        phase: 'learn',
        markedWord: match ? match.word : word,
        nextWord: nextLearn.word,
        board: getBoardState()
      };
    }

    // Quiz phase: award star, confetti, and advance to next random question!
    const cur = getActiveQuizItem();
    const matchedWord = (cur && (cur.word || cur.target || cur.answer || cur.oddWord)) || word || '';
    session.starsInGame += 1;
    session.attemptsInGame += 1;
    session.correctInGame += 1;
    playSfx('correct');
    burstConfetti(24);
    const res = advanceRound({ notifyTeacher: false });
    return {
      ok: true,
      markedWord: matchedWord,
      awardedStar: true,
      ...res
    };
  }

  // ── SHARED UI COMPONENTS: PHASE PROGRESS BAR & GAME COMPLETE SCREEN ───────
  function buildPhaseBar({ leftText, pct, rightButtons = [] }) {
    const bar = document.createElement('div');
    bar.className = 'game-phase-bar';
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    bar.innerHTML = `
      <div class="phase-info">
        <span class="phase-label">${leftText}</span>
        <div class="phase-track"><div class="phase-fill" style="width:${safePct}%"></div></div>
      </div>
      <div class="phase-actions"></div>
    `;
    const actWrap = bar.querySelector('.phase-actions');
    if (!state.hideStudentBoardControls) {
      rightButtons.forEach((b) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = b.className || 'btn btn-gold btn-xs';
        btn.textContent = b.label;
        btn.onclick = b.onClick;
        actWrap.appendChild(btn);
      });
    }
    return bar;
  }

  function renderGameComplete(container) {
    setPrompt(`🏆 ยินดีด้วย! จบด่าน "${session.gameName}" สำเร็จแล้ว!`);
    state.currentSnapshot = {
      gameId: session.gameId,
      gameName: session.gameName,
      phase: 'completed',
      round: session.totalQuizRounds,
      totalRounds: session.totalQuizRounds,
      visibleItems: [],
      currentTarget: null
    };
    const next = state.nextStepInfo;
    const rawWords = [...new Set([...session.completedWords, ...session.taughtWords])];
    const itemLookup = new Map((session.displayItems || []).map((it) => [String(it.word || '').toLowerCase(), it]));
    const wordsMeta = rawWords.slice(0, 8).map((w) => {
      const m = itemLookup.get(String(w).toLowerCase());
      const pretty = m ? m.word : (w.charAt(0).toUpperCase() + w.slice(1));
      return {
        word: pretty,
        emoji: (m && m.emoji) || '✨',
        th: (m && m.th) || ''
      };
    });

    const totalStarsEarned = Math.max(2, (session.starsInGame || session.completedWords.size || 0) + 2);
    const accPct = session.attemptsInGame > 0
      ? Math.min(100, Math.round((session.correctInGame / session.attemptsInGame) * 100))
      : 100;
    const starRank = accPct >= 90 ? 3 : accPct >= 70 ? 2 : 1;
    const rankTitle = starRank === 3
      ? 'สุดยอดแชมป์ประจำด่าน! · Super Star!'
      : starRank === 2 ? 'เก่งมากเลย! · Great Explorer!' : 'ทำได้ดีมาก! · Nice Try!';

    const configuredSec = Number.isFinite(Number(state.victoryDisplaySec)) ? Number(state.victoryDisplaySec) : 8;
    const autoEnabled = configuredSec > 0;
    let totalTicks = Math.max(3, configuredSec);
    let remainingTicks = totalTicks;
    let paused = false;
    let fired = false;

    const card = document.createElement('div');
    card.className = 'game-complete-card';
    card.innerHTML = `
      <div class="gc-ribbon">
        <span class="gc-ribbon-pill">🎉 จบเกมแล้ว! · STAGE CLEAR!</span>
        <span class="gc-game-pill">${session.gameEmoji || '🎮'} ${session.gameName}</span>
      </div>

      <div class="gc-hero">
        <div class="gc-trophy-wrap">
          <div class="gc-trophy-glow"></div>
          <div class="gc-trophy">🏆</div>
          <div class="gc-stars-row">${'⭐'.repeat(starRank)}${'☆'.repeat(3 - starRank)}</div>
        </div>
        <h3 class="gc-title">${rankTitle}</h3>
        <div class="gc-subtitle">ผ่านด่าน <b>${session.gameName}</b> ครบทุกข้อแล้ว มาดูสถิติความเก่งกันเลย!</div>
      </div>

      <div class="gc-stats-grid">
        <div class="gc-stat-box gold">
          <div class="gc-stat-val">+${totalStarsEarned} ⭐</div>
          <div class="gc-stat-lbl">ดาวที่ได้ในด่านนี้</div>
        </div>
        <div class="gc-stat-box mint">
          <div class="gc-stat-val">${accPct}%</div>
          <div class="gc-stat-lbl">ความแม่นยำ</div>
        </div>
        <div class="gc-stat-box indigo">
          <div class="gc-stat-val">${wordsMeta.length || Math.max(1, session.totalQuizRounds)} คำ</div>
          <div class="gc-stat-lbl">คำศัพท์ที่พิชิตได้</div>
        </div>
      </div>

      ${wordsMeta.length ? `
        <div class="gc-words-wrap">
          <div class="gc-words-heading">📚 คำศัพท์ที่เรียนและตอบถูกในด่านนี้:</div>
          <div class="gc-words">${wordsMeta.map((m) => `<span class="gc-word-chip"><span>${m.emoji}</span> <b>${m.word}</b>${m.th ? ` <small>(${m.th})</small>` : ''}</span>`).join('')}</div>
        </div>
      ` : ''}

      <div class="gc-next-banner">
        <div class="gc-next-info">
          <span class="gc-next-kicker">ด่านต่อไปที่กำลังจะเล่น</span>
          <b class="gc-next-name">${next ? `${next.emoji} ${next.name}` : '🎲 เกมใหม่สุดสนุก'}</b>
        </div>
        <div class="gc-next-controls">
          ${autoEnabled ? `<button type="button" class="btn btn-ghost btn-xs" id="btn-gc-pause">⏸ ดูสถิติต่อ</button>` : ''}
          <button type="button" class="btn btn-gold btn-sm" id="btn-gc-next">ไปด่านต่อไปเลย →</button>
        </div>
      </div>

      ${autoEnabled ? `
        <div class="gc-progress-wrap">
          <div class="gc-progress-track"><div class="gc-progress-fill" id="gc-progress-fill" style="width:100%"></div></div>
          <div class="gc-countdown" id="gc-countdown-lbl">⏳ กำลังเปิดด่านต่อไปใน <b>${remainingTicks}</b> วินาที...</div>
        </div>
      ` : `
        <div class="gc-countdown" id="gc-countdown-lbl">👩‍🏫 ฟังคุณครูชมและรอคุณครูพาไปด่านต่อไปนะ!</div>
      `}
    `;
    container.appendChild(card);

    let localTimerId = null;
    const stopLocalTimer = () => {
      if (localTimerId) {
        clearInterval(localTimerId);
        localTimerId = null;
      }
      if (state.activeVictoryTimer === localTimerId) {
        state.activeVictoryTimer = null;
      }
      clearVictoryTimer();
    };

    const triggerNextOnce = () => {
      if (fired) return;
      fired = true;
      stopLocalTimer();
      if (typeof state.onRequestNextStep === 'function') state.onRequestNextStep();
    };

    const nextBtn = card.querySelector('#btn-gc-next');
    if (nextBtn) nextBtn.onclick = () => triggerNextOnce();

    const pauseBtn = card.querySelector('#btn-gc-pause');
    const lbl = card.querySelector('#gc-countdown-lbl');
    const fill = card.querySelector('#gc-progress-fill');

    if (pauseBtn) {
      pauseBtn.onclick = () => {
        paused = !paused;
        pauseBtn.textContent = paused ? '▶️ นับถอยหลังต่อ' : '⏸ ดูสถิติต่อ';
        if (lbl) {
          lbl.innerHTML = paused
            ? '⏸ พักดูรางวัลอยู่ — กด "ไปด่านต่อไปเลย" เมื่อพร้อมค่ะ'
            : `⏳ กำลังเปิดด่านต่อไปใน <b>${remainingTicks}</b> วินาที...`;
        }
      };
    }

    if (autoEnabled) {
      localTimerId = setInterval(() => {
        // Safety: if session moved on or already fired, self-terminate immediately!
        if (fired || session.phase !== 'completed') {
          clearInterval(localTimerId);
          localTimerId = null;
          return;
        }
        if (paused) return;
        // Wait gently if teacher is mid-sentence during the final second!
        const teacherTalking = typeof state.isTeacherSpeakingFn === 'function' && state.isTeacherSpeakingFn();
        if (remainingTicks <= 1 && teacherTalking) {
          if (lbl) lbl.innerHTML = '🗣️ รอคุณครูพูดชมจบก่อน แล้วไปด่านต่อไปกันเลย...';
          return;
        }
        remainingTicks -= 1;
        if (fill) fill.style.width = `${Math.max(0, Math.round((remainingTicks / totalTicks) * 100))}%`;
        if (remainingTicks <= 0) {
          triggerNextOnce();
        } else if (lbl) {
          lbl.innerHTML = `⏳ กำลังเปิดด่านต่อไปใน <b>${remainingTicks}</b> วินาที...`;
        }
      }, 1000);
      state.activeVictoryTimer = localTimerId;
      state.cleanupFns.push(() => {
        fired = true;
        clearInterval(localTimerId);
        localTimerId = null;
      });
    }
  }

  // ── MAIN RENDER DISPATCHER ────────────────────────────────────────────────
  function render(container, gameDef, opts = {}) {
    runCleanups();
    state.containerEl = container;
    state.gameId = gameDef.id;
    state.gameName = gameDef.name;
    state.gameDef = gameDef;
    state.payload = opts.payload || gameDef || {};
    state.onEvent = opts.onEvent || null;
    state.onRequestNextStep = opts.onRequestNextStep || null;
    state.onRequestReplay = opts.onRequestReplay || null;
    state.nextStepInfo = opts.nextStepInfo || null;
    if (opts.victoryDisplaySec !== undefined) state.victoryDisplaySec = Number(opts.victoryDisplaySec);
    if (opts.hideStudentBoardControls !== undefined) state.hideStudentBoardControls = Boolean(opts.hideStudentBoardControls);
    if (typeof opts.isTeacherSpeakingFn === 'function') state.isTeacherSpeakingFn = opts.isTeacherSpeakingFn;

    const stepKey = opts.stepKey || `${gameDef.id}:${opts.stepIndex || 0}`;
    if (opts.forceReset || session.key !== stepKey) {
      state.stepKey = stepKey;
      initSession(stepKey, gameDef, state.payload);
    }

    drawCurrentState();
  }

  function drawCurrentState() {
    const container = state.containerEl;
    const gameDef = state.gameDef;
    const payload = state.payload || {};
    if (!container || !gameDef) return;

    runCleanups();
    session.roundLocked = false;
    container.innerHTML = '';

    if (session.phase === 'completed') {
      renderGameComplete(container);
      return;
    }

    state.currentSnapshot = {
      gameId: gameDef.id,
      gameName: gameDef.name,
      phase: session.phase,
      round: session.phase === 'learn' ? session.taughtWords.size + 1 : session.quizIndex + 1,
      totalRounds: session.phase === 'learn' ? session.learnQueue.length : session.totalQuizRounds,
      introStory: payload.introStory || gameDef.description || '',
      visibleItems: [],
      currentTarget: null
    };

    // ── 1. EXPLORER I-SPY ADVENTURE (2-PHASE: LEARN ONCE -> SHUFFLED RANDOM QUIZ!) ──
    if (gameDef.id === 'safari-ispy') {
      const items = session.displayItems;
      if (!items.length) return;
      const isLearn = session.phase === 'learn';
      const target = isLearn ? getActiveLearnItem() : getActiveQuizItem();
      if (!target) {
        if (isLearn) { transitionToRandomQuiz(true); return; }
        enterCompletedPhase(true);
        return;
      }

      state.currentSnapshot.themeTitle = payload.themeTitle || 'Explorer Adventure';
      state.currentSnapshot.visibleItems = items.map((i) => ({ word: i.word, th: i.th || '', emoji: i.emoji }));
      state.currentSnapshot.currentTarget = {
        word: target.word,
        th: target.th || '',
        clue: isLearn ? `Learn & repeat once: ${target.word} (${target.th || ''})` : target.clue1
      };

      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      wrap.style.height = '100%';

      if (isLearn) {
        const doneN = session.taughtWords.size;
        const totN = session.learnQueue.length;
        setPrompt(`🎓 รู้จักคำศัพท์ (${doneN + 1}/${totN}): ลองพูดตามครู "${target.word}"${target.th ? ` (${target.th})` : ''} แล้วแตะการ์ดได้เลย!`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎓 ช่วงที่ 1/2 · ฝึกพูดตามครู (${doneN}/${totN})`,
          pct: (doneN / Math.max(1, totN)) * 100,
          rightButtons: [
            { label: '🎲 สุ่มทายเลย!', className: 'btn btn-gold btn-xs', onClick: () => transitionToRandomQuiz(true) }
          ]
        }));
      } else {
        const qp = getQuizProgress();
        setPrompt(session.showHintForCurrent
          ? `💡 คำใบ้: หา "${target.word}" (${target.th || target.clue1})!`
          : `🎲 สุ่มทาย (${qp.current}/${qp.total}): Where is "${target.word}"? — ${target.clue1}`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎲 ช่วงที่ 2/2 · สุ่มทายสนุกๆ (ข้อ ${qp.current}/${qp.total})`,
          pct: qp.pct,
          rightButtons: [
            { label: '🔀 สุ่มคำใหม่', className: 'btn btn-ghost btn-xs', onClick: () => {
              const r = setTarget('random');
              if (r.ok && r.target) {
                emit({
                  gameId: gameDef.id, action: 'shuffle_target', chosen: r.target, expected: r.target,
                  correct: true, noScore: true, stayRound: true,
                  teacherCueText: `The child asked for a new random question! The NEW target on screen is "${r.target}"${r.thai ? ` (${r.thai})` : ''}. Ask the child to find "${r.target}" in 1 short fun Thai+English sentence!`
                });
              }
            } }
          ]
        }));
      }

      const stage = document.createElement('div');
      stage.className = `safari-stage safari-grid-stage ${isLearn ? 'learn-mode' : 'quiz-mode'}`;
      items.forEach((it) => {
        const wKey = it.word.toLowerCase();
        const isTaught = session.taughtWords.has(wKey);
        const isActiveTarget = !isLearn && target && target.id === it.id;
        const isDone = session.completedWords.has(wKey) && !isActiveTarget;
        const isActiveLearn = isLearn && target.id === it.id;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `safari-item safari-big-card${isActiveLearn ? ' teacher-circle-item active-learn-card' : ''}${(!isLearn && isDone) ? ' quiz-done-card' : ''}${(isLearn && isTaught) ? ' learned-card' : ''}`;
        btn.dataset.word = it.word;
        const showTh = isLearn || session.showHintForCurrent || isDone;
        const badgeHtml = isLearn
          ? (isTaught ? '<span class="card-status-badge done">✓</span>' : (isActiveLearn ? '<span class="card-status-badge focus">🗣️ พูดตาม</span>' : ''))
          : (isDone ? '<span class="card-status-badge done">⭐</span>' : '');
        btn.innerHTML = `
          ${badgeHtml}
          ${isActiveLearn ? '<span class="teacher-circle-ring" aria-hidden="true"></span>' : ''}
          <span class="em">${it.emoji}</span>
          <span class="wd">${it.word}</span>
          ${showTh && it.th ? `<span class="th-sub">${it.th}</span>` : ''}
        `;

        btn.onclick = () => {
          if (session.roundLocked) return;
          if (isLearn) {
            session.roundLocked = true;
            session.taughtWords.add(wKey);
            session.lastTaughtWord = it.word;
            session.customTarget = null;
            playSfx('correct');
            btn.classList.add('found');
            const nextLearn = getActiveLearnItem();
            if (!nextLearn) {
              setTimeout(() => transitionToRandomQuiz(true), 650);
            } else {
              setTimeout(() => {
                drawCurrentState();
                emit({
                  gameId: gameDef.id, action: 'learn_word', chosen: it.word, expected: it.word,
                  correct: true, noScore: true, stayRound: true,
                  teacherCueText: `Great! The child practiced "${it.word}" (${session.taughtWords.size}/${session.learnQueue.length} learned). DO NOT repeat "${it.word}" again! Now introduce the NEXT circled word "${nextLearn.word}"${nextLearn.th ? ` (${nextLearn.th})` : ''} in 1 super short warm sentence!`
                });
              }, 550);
            }
            return;
          }

          const correct = it.id === target.id;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            btn.classList.add('found');
            playSfx('correct');
            burstConfetti(22);
            emit({ gameId: gameDef.id, action: 'tap_item', chosen: it.word, expected: target.word, correct: true });
          } else {
            session.showHintForCurrent = true;
            maybeScheduleSingleRetry(target);
            btn.classList.add('shake-miss');
            playSfx('try');
            setTimeout(() => { btn.classList.remove('shake-miss'); drawCurrentState(); }, 460);
            emit({ gameId: gameDef.id, action: 'tap_item', chosen: it.word, expected: target.word, correct: false });
          }
        };
        stage.appendChild(btn);
      });
      wrap.appendChild(stage);
      container.appendChild(wrap);
      return;
    }

    // ── 2. FEED MALI THE BABY ELEPHANT (2-PHASE: LEARN FOODS -> RANDOM FEED!) ──
    if (gameDef.id === 'feed-bobo') {
      const items = session.displayItems;
      if (!items.length) return;
      const isLearn = session.phase === 'learn';
      const target = isLearn ? getActiveLearnItem() : getActiveQuizItem();
      if (!target) {
        if (isLearn) { transitionToRandomQuiz(true); return; }
        enterCompletedPhase(true);
        return;
      }

      const mascot = payload.mascot || { name: 'Mali the Baby Elephant', thaiName: 'น้องช้างมะลิ', emoji: '🐘', happyEmoji: '🐘💖', yuckEmoji: '🐘😅' };
      state.currentSnapshot.mascot = mascot.name;
      state.currentSnapshot.visibleItems = items.map((f) => ({ word: f.word, th: f.th || '', emoji: f.emoji }));
      state.currentSnapshot.currentTarget = {
        word: target.word,
        th: target.th || '',
        clue: isLearn ? `Learn food once: ${target.word} (${target.th || ''})` : target.phrase
      };

      const wrap = document.createElement('div');
      wrap.className = 'bobo-stage';

      if (isLearn) {
        const doneN = session.taughtWords.size;
        const totN = session.learnQueue.length;
        setPrompt(`🎓 รู้จักเมนูอาหาร (${doneN + 1}/${totN}): "${target.word}" (${target.th || ''}) — พูดตามครูแล้วแตะเลย!`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎓 ช่วงที่ 1/2 · รู้จักอาหารก่อนป้อน (${doneN}/${totN})`,
          pct: (doneN / Math.max(1, totN)) * 100,
          rightButtons: [{ label: '🎲 สุ่มป้อนเลย!', className: 'btn btn-gold btn-xs', onClick: () => transitionToRandomQuiz(true) }]
        }));
      } else {
        const qp = getQuizProgress();
        setPrompt(`🍽️ สุ่มป้อน ${mascot.thaiName} (${qp.current}/${qp.total}): "${target.phrase}"`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎲 ช่วงที่ 2/2 · สุ่มป้อน${mascot.thaiName} (ข้อ ${qp.current}/${qp.total})`,
          pct: qp.pct,
          rightButtons: [{ label: '🔀 สุ่มเมนูอื่น', className: 'btn btn-ghost btn-xs', onClick: () => setTarget('random') }]
        }));
      }

      const heroRow = document.createElement('div');
      heroRow.className = 'mascot-hero-row';
      const bobo = document.createElement('div');
      bobo.className = 'bobo-dragon';
      bobo.innerHTML = `<div class="mascot-em">${mascot.emoji}</div><div class="mascot-nm">${mascot.thaiName}</div>`;
      const order = document.createElement('div');
      order.className = 'bobo-order';
      order.innerHTML = isLearn
        ? `<div class="order-en">🎓 พูดตามครูนะ: <b>${target.emoji} ${target.word}</b></div>${target.th ? `<div class="order-th">🇹🇭 แปลว่า <b>${target.th}</b></div>` : ''}`
        : `<div class="order-en">🍽️ "${target.phrase}"</div>${session.showHintForCurrent && target.th ? `<div class="order-th">💡 คำใบ้: อยากกิน <b>${target.th}</b> จังเลย!</div>` : '<div class="order-th">ลองฟังแล้วแตะอาหารที่ถูกต้องให้ถูกใจน้องนะ!</div>'}`;
      heroRow.append(bobo, order);

      const grid = document.createElement('div');
      grid.className = 'food-grid';
      items.forEach((f) => {
        const wKey = f.word.toLowerCase();
        const isTaught = session.taughtWords.has(wKey);
        const isActiveTarget = !isLearn && target && target.id === f.id;
        const isDone = session.completedWords.has(wKey) && !isActiveTarget;
        const isActiveLearn = isLearn && target.id === f.id;
        const showTh = isLearn || session.showHintForCurrent || isDone;

        const card = document.createElement('button');
        card.type = 'button';
        card.className = `food-card${isActiveLearn ? ' teacher-circle-item active-learn-card' : ''}${(!isLearn && isDone) ? ' quiz-done-card' : ''}${(isLearn && isTaught) ? ' learned-card' : ''}`;
        card.dataset.word = f.word;
        card.innerHTML = `
          ${isLearn ? (isTaught ? '<span class="card-status-badge done">✓</span>' : (isActiveLearn ? '<span class="card-status-badge focus">🗣️ พูดตาม</span>' : '')) : (isDone ? '<span class="card-status-badge done">⭐</span>' : '')}
          ${isActiveLearn ? '<span class="teacher-circle-ring" aria-hidden="true"></span>' : ''}
          <span class="em">${f.emoji}</span>
          <span class="wd">${f.word}</span>
          ${showTh && f.th ? `<span class="th-sub">${f.th}</span>` : ''}
        `;
        card.onclick = () => {
          if (session.roundLocked) return;
          if (isLearn) {
            session.roundLocked = true;
            session.taughtWords.add(wKey);
            session.lastTaughtWord = f.word;
            session.customTarget = null;
            playSfx('correct');
            card.classList.add('found');
            const nextLearn = getActiveLearnItem();
            if (!nextLearn) {
              setTimeout(() => transitionToRandomQuiz(true), 650);
            } else {
              setTimeout(() => {
                drawCurrentState();
                emit({
                  gameId: gameDef.id, action: 'learn_word', chosen: f.word, expected: f.word,
                  correct: true, noScore: true, stayRound: true,
                  teacherCueText: `Awesome! The child learned "${f.word}". DO NOT repeat "${f.word}"! Now introduce the NEXT circled food "${nextLearn.word}"${nextLearn.th ? ` (${nextLearn.th})` : ''} in 1 short fun sentence!`
                });
              }, 550);
            }
            return;
          }

          const correct = f.id === target.id;
          bobo.className = `bobo-dragon ${correct ? 'happy' : 'yuck'}`;
          bobo.innerHTML = correct
            ? `<div class="mascot-em">${mascot.happyEmoji}</div><div class="mascot-nm" style="color:#047857">Yummy! อร่อยมาก!</div>`
            : `<div class="mascot-em">${mascot.yuckEmoji}</div><div class="mascot-nm" style="color:#b91c1c">ลองอันอื่นดูนะ!</div>`;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            card.classList.add('found');
            playSfx('correct');
            burstConfetti(22);
            emit({ gameId: gameDef.id, action: 'feed_bobo', chosen: f.word, expected: target.word, correct: true });
          } else {
            session.showHintForCurrent = true;
            maybeScheduleSingleRetry(target);
            card.classList.add('shake-miss');
            playSfx('try');
            setTimeout(() => { card.classList.remove('shake-miss'); drawCurrentState(); }, 500);
            emit({ gameId: gameDef.id, action: 'feed_bobo', chosen: f.word, expected: target.word, correct: false });
          }
        };
        grid.appendChild(card);
      });
      wrap.append(heroRow, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 3. MAGIC TREEHOUSE DECORATOR (2-PHASE: LEARN TOYS -> RANDOM PLACEMENT!) ──
    if (gameDef.id === 'magic-room') {
      const toys = session.displayItems;
      const zones = payload.zones || [];
      if (!toys.length || !zones.length) return;
      const isLearn = session.phase === 'learn';
      const target = isLearn ? getActiveLearnItem() : getActiveQuizItem();
      if (!target) {
        if (isLearn) { transitionToRandomQuiz(true); return; }
        enterCompletedPhase(true);
        return;
      }

      const targetToy = isLearn ? target : (target.toy || target);
      const targetZone = isLearn ? zones[0] : (target.zone || zones[0]);
      state.selectedToy = targetToy;
      state.currentSnapshot.visibleItems = toys.map((t) => ({ word: t.word, th: t.th || '', emoji: t.emoji }));
      state.currentSnapshot.currentTarget = {
        word: targetToy.word,
        th: targetToy.th || '',
        clue: isLearn ? `Learn item: ${targetToy.word}` : `Put the ${targetToy.word} ${targetZone.label}`
      };

      const wrap = document.createElement('div');
      wrap.className = 'room-stage';
      if (isLearn) {
        const doneN = session.taughtWords.size;
        const totN = session.learnQueue.length;
        setPrompt(`🎓 รู้จักของแต่งห้อง (${doneN + 1}/${totN}): "${targetToy.word}" (${targetToy.th || ''}) — แตะแล้วพูดตามครูนะ!`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎓 ช่วงที่ 1/2 · รู้จักของแต่งห้อง (${doneN}/${totN})`,
          pct: (doneN / Math.max(1, totN)) * 100,
          rightButtons: [{ label: '🎲 เริ่มวางของเลย!', className: 'btn btn-gold btn-xs', onClick: () => transitionToRandomQuiz(true) }]
        }));
      } else {
        const curQ = session.quizIndex + 1;
        const totQ = Math.max(1, session.totalQuizRounds);
        setPrompt(`🏠 สุ่มจัดห้อง (${curQ}/${totQ}): Put the ${targetToy.word.toUpperCase()} ${targetZone.label}!`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎲 ช่วงที่ 2/2 · วางของตามคำสั่ง (ข้อ ${curQ}/${totQ})`,
          pct: (session.quizIndex / totQ) * 100
        }));
      }

      const scene = document.createElement('div');
      scene.className = 'room-scene';
      zones.forEach((z) => {
        const zBtn = document.createElement('button');
        zBtn.type = 'button';
        zBtn.className = 'room-zone';
        zBtn.dataset.word = z.label;
        zBtn.style.left = `${z.x}%`;
        zBtn.style.top = `${z.y}%`;
        const placed = state.placedToys[z.id] ? ` + ${state.placedToys[z.id]}` : '';
        zBtn.innerHTML = `<div style="font-size:1.8rem">${z.emoji}${placed}</div><div style="font-size:.76rem;font-weight:700">${z.label}</div>`;
        zBtn.onclick = () => {
          if (session.roundLocked) return;
          if (isLearn) {
            transitionToRandomQuiz(true);
            return;
          }
          const chosenToy = state.selectedToy || targetToy;
          const correct = chosenToy.id === targetToy.id && z.id === targetZone.id;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            state.placedToys[z.id] = chosenToy.emoji;
            zBtn.innerHTML = `<div style="font-size:1.8rem">${z.emoji} ${chosenToy.emoji}</div><div style="font-size:.76rem;font-weight:700;color:#059669">✓ ${z.label}</div>`;
            playSfx('correct');
            burstConfetti();
          } else {
            playSfx('try');
          }
          emit({ gameId: gameDef.id, action: 'place_toy', chosen: `${chosenToy.word} ${z.label}`, expected: `${targetToy.word} ${targetZone.label}`, correct });
        };
        scene.appendChild(zBtn);
      });

      const tray = document.createElement('div');
      tray.className = 'toy-tray';
      toys.forEach((t) => {
        const wKey = t.word.toLowerCase();
        const isTaught = session.taughtWords.has(wKey);
        const isActiveLearn = isLearn && targetToy.id === t.id;
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.dataset.word = t.word;
        tb.className = `toy-btn ${t.id === state.selectedToy.id ? 'selected' : ''}${isActiveLearn ? ' teacher-circle-item' : ''}${isLearn && isTaught ? ' learned-card' : ''}`;
        tb.innerHTML = `${isActiveLearn ? '<span class="teacher-circle-ring" aria-hidden="true"></span>' : ''}<span class="em">${t.emoji}</span><span>${t.word}</span>${t.th ? `<span class="th-sub">${t.th}</span>` : ''}`;
        tb.onclick = () => {
          if (isLearn) {
            session.taughtWords.add(wKey);
            session.lastTaughtWord = t.word;
            playSfx('correct');
            const nextL = getActiveLearnItem();
            if (!nextL) setTimeout(() => transitionToRandomQuiz(true), 500);
            else {
              drawCurrentState();
              emit({
                gameId: gameDef.id, action: 'learn_word', chosen: t.word, expected: t.word,
                correct: true, noScore: true, stayRound: true,
                teacherCueText: `Nice! Child learned "${t.word}". Now introduce "${nextL.word}" (${nextL.th || ''}) in 1 short sentence!`
              });
            }
            return;
          }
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

    // ── 4. SPIN THE MAGIC ACTION WHEEL (FINITE 3 SPINS!) ────────────────────
    if (gameDef.id === 'magic-wheel') {
      const missions = session.quizQueue.length ? session.quizQueue : (payload.missions || []);
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      const nextPick = missions[session.quizIndex] || missions[0];
      state.currentSnapshot.visibleItems = missions.map((m) => ({ word: m.label, emoji: m.emoji }));
      state.currentSnapshot.currentTarget = nextPick ? { word: nextPick.label, clue: 'Spin the wheel for a fun speaking mission!' } : null;
      setPrompt(`🎡 หมุนวงล้อ (${curQ}/${totQ}): แตะ SPIN แล้วทำภารกิจกับคุณครู!`);
      const wrap = document.createElement('div');
      wrap.className = 'wheel-stage';
      wrap.appendChild(buildPhaseBar({ leftText: `🎡 วงล้อภารกิจ (รอบที่ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const disc = document.createElement('div');
      disc.className = 'wheel-disc';
      disc.innerHTML = '<div class="wheel-center">🎡</div>';
      const banner = document.createElement('div');
      banner.className = 'mission-banner';
      banner.textContent = '✨ แตะปุ่ม SPIN เพื่อสุ่มภารกิจพูดภาษาอังกฤษ!';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-gold btn-lg';
      btn.textContent = '🎡 SPIN THE WHEEL!';
      btn.onclick = () => {
        btn.disabled = true;
        const pick = nextPick || missions[Math.floor(Math.random() * missions.length)];
        state.wheelAngle += 720 + Math.floor(Math.random() * 360);
        disc.style.transform = `rotate(${state.wheelAngle}deg)`;
        playSfx('shuffle');
        setTimeout(() => {
          banner.innerHTML = `<div style="font-size:2rem">${pick.emoji}</div><div>${pick.label}</div>`;
          burstConfetti(18);
          playSfx('correct');
          emit({ gameId: gameDef.id, action: 'wheel_mission', chosen: pick.label, expected: pick.label, correct: true, isMilestone: true });
        }, 1050);
      };
      wrap.append(disc, banner, btn);
      container.appendChild(wrap);
      return;
    }

    // ── 5. CHOOSE-YOUR-OWN STORYBOOK (FINITE CHAPTERS!) ─────────────────────
    if (gameDef.id === 'choose-story') {
      const ch = getActiveQuizItem();
      if (!ch) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = (ch.choices || []).map((c) => ({ word: c.label, emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: ch.prompt, clue: ch.scene };
      setPrompt(`📖 นิทานเลือกทาง (${curQ}/${totQ}): ${ch.prompt}`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.appendChild(buildPhaseBar({ leftText: `📖 นิทานผจญภัย (ตอนที่ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const box = document.createElement('div');
      box.className = 'card';
      box.innerHTML = `<div style="font-size:1.15rem;font-weight:700;color:#1e1b4b">📖 ${ch.scene}</div><div class="muted mt-xs">${ch.prompt}</div>`;
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      ch.choices.forEach((c) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'choice-card';
        card.dataset.word = c.label;
        card.innerHTML = `<span class="em">${c.emoji}</span><div>${c.label}</div>`;
        card.onclick = () => {
          box.innerHTML = `<div style="font-size:1.2rem;font-weight:700;color:#047857">${c.emoji} ${c.outcome}</div><div class="muted mt-xs">Tell Teacher what happens next!</div>`;
          playSfx('correct');
          burstConfetti();
          emit({ gameId: gameDef.id, action: 'story_choice', chosen: c.label, expected: c.label, correct: true });
        };
        grid.appendChild(card);
      });
      wrap.append(box, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 6. BALLOON POP SPEED RUSH (2-PHASE: LEARN -> SHUFFLED RANDOM POP!) ──
    if (gameDef.id === 'balloon-pop') {
      const items = session.displayItems;
      if (!items.length) return;
      const isLearn = session.phase === 'learn';

      // Hard safety guard in Quiz phase: NEVER render an empty/unclickable board!
      if (!isLearn) {
        while (session.quizIndex < session.quizQueue.length) {
          const cand = session.quizQueue[session.quizIndex];
          if (cand && cand.word && session.completedWords.has(cand.word.toLowerCase())) {
            session.quizIndex += 1;
          } else {
            break;
          }
        }
        const unpoppedCheck = items.filter((b) => b && b.word && !session.completedWords.has(b.word.toLowerCase()));
        if (!unpoppedCheck.length) {
          enterCompletedPhase(true);
          return;
        }
      }

      let target = isLearn ? getActiveLearnItem() : getActiveQuizItem();
      if (!target) {
        if (isLearn) { transitionToRandomQuiz(true); return; }
        enterCompletedPhase(true);
        return;
      }

      // Guarantee active target balloon is ALWAYS unpopped & clickable!
      if (!isLearn && target.word && session.completedWords.has(target.word.toLowerCase())) {
        session.completedWords.delete(target.word.toLowerCase());
      }

      const visibleBalloons = isLearn
        ? items
        : items.filter((b) => b && b.word && (!session.completedWords.has(b.word.toLowerCase()) || b.id === target.id));

      // Report ONLY ACTUALLY VISIBLE & CLICKABLE balloons to the AI teacher!
      state.currentSnapshot.visibleItems = visibleBalloons.map((b) => ({ word: b.word, th: b.th || '', emoji: b.emoji }));
      state.currentSnapshot.currentTarget = { word: target.word, th: target.th || '', clue: target.clue || `Pop ${target.word}!` };

      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      if (isLearn) {
        const doneN = session.taughtWords.size;
        const totN = session.learnQueue.length;
        setPrompt(`🎓 รู้จักลูกโป่งคำศัพท์ (${doneN + 1}/${totN}): พูดตามครู "${target.word}"${target.th ? ` (${target.th})` : ''} แล้วแตะลูกโป่ง!`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎓 ช่วงที่ 1/2 · ฝึกพูดก่อนเจาะ (${doneN}/${totN})`,
          pct: (doneN / Math.max(1, totN)) * 100,
          rightButtons: [{ label: '🎈 สุ่มเจาะเลย!', className: 'btn btn-gold btn-xs', onClick: () => transitionToRandomQuiz(true) }]
        }));
      } else {
        const poppedN = items.length - visibleBalloons.length;
        const totN = Math.max(1, items.length);
        const curNum = Math.min(totN, poppedN + 1);
        setPrompt(session.showHintForCurrent && target.th
          ? `💡 คำใบ้: เจาะลูกโป่ง "${target.word}" (${target.th})!`
          : `🎈 สุ่มเจาะลูกโป่ง (${curNum}/${totN}): ${target.clue || `Pop the ${target.word.toUpperCase()} balloon!`}`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🎈 ช่วงที่ 2/2 · สุ่มเจาะลูกโป่ง (ข้อ ${curNum}/${totN} · เหลือ ${visibleBalloons.length} ลูก)`,
          pct: (poppedN / totN) * 100,
          rightButtons: [{ label: '🔀 สุ่มคำใหม่', className: 'btn btn-ghost btn-xs', onClick: () => setTarget('random') }]
        }));
      }

      const grid = document.createElement('div');
      grid.className = 'balloon-stage';
      items.forEach((b) => {
        const wKey = b.word.toLowerCase();
        const isPopped = !isLearn && session.completedWords.has(wKey) && b.id !== target.id;
        const isTaught = session.taughtWords.has(wKey);
        const isActiveLearn = isLearn && target.id === b.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `balloon-btn${isActiveLearn ? ' teacher-circle-item' : ''}${isPopped ? ' popped' : ''}${(isLearn && isTaught) ? ' learned-card' : ''}`;
        btn.dataset.word = b.word;
        if (isPopped) btn.disabled = true;
        btn.style.background = b.color || '#6366f1';
        btn.innerHTML = `${isActiveLearn ? '<span class="teacher-circle-ring" aria-hidden="true"></span>' : ''}<span class="em">${b.emoji}</span><span>${b.word}</span>${(isLearn || session.showHintForCurrent) && b.th ? `<span style="display:block;font-size:.76rem;opacity:.92;margin-top:2px">${b.th}</span>` : ''}`;
        btn.onclick = () => {
          if (session.roundLocked || isPopped) return;
          if (isLearn) {
            session.roundLocked = true;
            session.taughtWords.add(wKey);
            session.lastTaughtWord = b.word;
            session.customTarget = null;
            playSfx('correct');
            const nextL = getActiveLearnItem();
            if (!nextL) setTimeout(() => transitionToRandomQuiz(true), 500);
            else {
              setTimeout(() => {
                drawCurrentState();
                emit({
                  gameId: gameDef.id, action: 'learn_word', chosen: b.word, expected: b.word,
                  correct: true, noScore: true, stayRound: true,
                  teacherCueText: `Great! Child practiced "${b.word}". Now introduce "${nextL.word}"${nextL.th ? ` (${nextL.th})` : ''} in 1 short sentence!`
                });
              }, 360);
            }
            return;
          }
          const correct = b.id === target.id;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            btn.classList.add('popped');
            btn.disabled = true;
            playSfx('correct');
            burstConfetti(24);
          } else {
            session.showHintForCurrent = true;
            btn.classList.add('shake-miss');
            playSfx('try');
            setTimeout(() => { btn.classList.remove('shake-miss'); drawCurrentState(); }, 460);
          }
          emit({ gameId: gameDef.id, action: 'pop_balloon', chosen: b.word, expected: target.word, correct });
        };
        grid.appendChild(btn);
      });
      wrap.appendChild(grid);
      container.appendChild(wrap);
      return;
    }

    // ── 7. SENTENCE EXPRESS TRAIN (FINITE PUZZLES!) ─────────────────────────
    if (gameDef.id === 'sentence-train') {
      const puz = getActiveQuizItem();
      if (!puz) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.trainWords = [];
      state.currentSnapshot.visibleItems = puz.answer.map((w) => ({ word: w, emoji: puz.emoji }));
      state.currentSnapshot.currentTarget = { word: puz.answer.join(' '), clue: `Build the ${puz.emoji} sentence` };
      setPrompt(`🚂 ต่อประโยค (${curQ}/${totQ}): แตะคำเรียงให้เป็นประโยค ${puz.emoji}!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.appendChild(buildPhaseBar({ leftText: `🚂 รถไฟต่อประโยค (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const track = document.createElement('div');
      track.className = 'train-track';
      track.innerHTML = '<span style="font-size:1.8rem">🚂</span>';
      const bank = document.createElement('div');
      bank.className = 'row gap-sm';
      const scrambled = fisherYates(puz.answer);
      const redraw = () => {
        track.innerHTML = '<span style="font-size:1.8rem">🚂</span>';
        state.trainWords.forEach((w, idx) => {
          const c = document.createElement('button');
          c.type = 'button';
          c.className = 'train-car placed';
          c.textContent = w;
          c.onclick = () => { state.trainWords.splice(idx, 1); redraw(); };
          track.appendChild(c);
        });
        if (state.trainWords.length === puz.answer.length) {
          const built = state.trainWords.join(' ');
          const expected = puz.answer.join(' ');
          const correct = built === expected;
          if (correct) { playSfx('correct'); burstConfetti(); } else playSfx('try');
          emit({ gameId: gameDef.id, action: 'build_sentence', chosen: built, expected, correct, isMilestone: correct });
        }
      };
      scrambled.forEach((w) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'train-car';
        b.dataset.word = w;
        b.textContent = w;
        b.onclick = () => { state.trainWords.push(w); redraw(); };
        bank.appendChild(b);
      });
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-ghost btn-sm';
      resetBtn.textContent = '↺ Reset Train';
      resetBtn.onclick = () => { state.trainWords = []; redraw(); };
      wrap.append(track, bank, resetBtn);
      container.appendChild(wrap);
      return;
    }

    // ── 8. PHONICS SOUND DETECTIVE (FINITE SHUFFLED ROUNDS!) ────────────────
    if (gameDef.id === 'phonics-detective') {
      const r = getActiveQuizItem();
      if (!r) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = r.options.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: r.target, clue: `Starts with sound ${r.sound}` };
      setPrompt(`🔎 นักสืบเสียงโฟนิกส์ (${curQ}/${totQ}): รูปไหนขึ้นต้นด้วยเสียง ${r.sound}?`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      wrap.appendChild(buildPhaseBar({ leftText: `🔎 โฟนิกส์ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const badge = document.createElement('div');
      badge.className = 'bobo-order';
      badge.style.fontSize = '1.35rem';
      badge.textContent = `🔎 Sound Clue: ${r.sound}`;
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      r.options.forEach((o) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'choice-card';
        card.dataset.word = o.word;
        card.innerHTML = `<span class="em">${o.emoji}</span><div>${o.word}</div>`;
        card.onclick = () => {
          if (session.roundLocked) return;
          const correct = o.word === r.target;
          if (correct) { session.roundLocked = true; session.starsInGame += 1; playSfx('correct'); burstConfetti(); } else playSfx('try');
          emit({ gameId: gameDef.id, action: 'phonics_pick', chosen: o.word, expected: r.target, correct });
        };
        grid.appendChild(card);
      });
      wrap.append(badge, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 9. VIP MINI-THEATER ROLEPLAY (FINITE SCENARIOS!) ────────────────────
    if (gameDef.id === 'mini-roleplay') {
      const sc = getActiveQuizItem();
      if (!sc) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = sc.props.map((pr) => ({ word: pr, emoji: sc.emoji }));
      state.currentSnapshot.currentTarget = { word: sc.title, clue: sc.starter };
      setPrompt(`${sc.emoji} ${sc.title} (${curQ}/${totQ}) — แสดงบทบาทสมมติกับคุณครู!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.appendChild(buildPhaseBar({ leftText: `🎭 บทบาทสมมติ (ฉากที่ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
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
        btn.type = 'button';
        btn.className = 'food-card';
        btn.dataset.word = prop;
        btn.innerHTML = `<span style="font-size:1.15rem">${prop}</span><div class="muted" style="font-size:.76rem">Tap & Speak!</div>`;
        btn.onclick = () => {
          playSfx('correct');
          burstConfetti(14);
          emit({ gameId: gameDef.id, action: 'roleplay_prop', chosen: `I choose ${prop}, please!`, expected: prop, correct: true });
        };
        grid.appendChild(btn);
      });
      wrap.append(stage, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 10. CROWN BOSS REVIEW QUIZ SHOW (FINITE SHUFFLED!) ──────────────────
    if (gameDef.id === 'boss-quiz') {
      const q = getActiveQuizItem();
      if (!q) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = q.options.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: q.answer, clue: q.q };
      setPrompt(`👑 บอสควิซ (${curQ}/${totQ}): ${q.q}`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.appendChild(buildPhaseBar({ leftText: `👑 บอสชิงมงกุฎ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const qCard = document.createElement('div');
      qCard.className = 'card quiz-hero';
      qCard.innerHTML = `<div style="font-size:.82rem;color:#fde68a;font-weight:700">👑 GOLDEN CROWN SHOWDOWN</div><div style="font-size:1.2rem;font-weight:700;margin-top:6px">${q.q}</div>`;
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      q.options.forEach((o) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'choice-card';
        card.dataset.word = o.word;
        card.innerHTML = `<span class="em">${o.emoji}</span><div>${o.word}</div>`;
        card.onclick = () => {
          if (session.roundLocked) return;
          const correct = o.word === q.answer;
          if (correct) { session.roundLocked = true; session.starsInGame += 1; playSfx('correct'); burstConfetti(30); } else playSfx('try');
          emit({ gameId: gameDef.id, action: 'boss_quiz', chosen: o.word, expected: q.answer, correct, isMilestone: correct });
        };
        grid.appendChild(card);
      });
      wrap.append(qCard, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 11. ODD ONE OUT DETECTIVE (FINITE SHUFFLED!) ────────────────────────
    if (gameDef.id === 'odd-one-out') {
      const r = getActiveQuizItem();
      if (!r) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = r.cards.map((c) => ({ word: c.word, emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: r.oddWord, clue: r.oddReason };
      setPrompt(`🕵️ หาตัวแปลกปลอม (${curQ}/${totQ}): อันไหนไม่เข้าพวกนะ?`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.appendChild(buildPhaseBar({ leftText: `🕵️ หาตัวไม่เข้าพวก (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const grid = document.createElement('div');
      grid.className = 'grid-2 gap-sm';
      const hintBox = document.createElement('div');
      hintBox.className = 'bobo-order';
      hintBox.textContent = '🔍 3 อย่างอยู่กลุ่มเดียวกัน — หา 1 ตัวที่ไม่เข้าพวกให้เจอ!';
      r.cards.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card';
        btn.dataset.word = c.word;
        btn.innerHTML = `<span class="em">${c.emoji}</span><div style="font-weight:700">${c.word}</div>`;
        btn.onclick = () => {
          if (session.roundLocked) return;
          const correct = c.word === r.oddWord;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            btn.style.borderColor = '#10b981';
            btn.style.background = '#ecfdf5';
            hintBox.textContent = `🎉 YES! ${r.oddReason}`;
            playSfx('correct');
            burstConfetti();
          } else {
            playSfx('try');
          }
          emit({ gameId: gameDef.id, action: 'odd_one_out', chosen: c.word, expected: r.oddWord, correct });
        };
        grid.appendChild(btn);
      });
      wrap.append(hintBox, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 12. KIM'S MAGIC MEMORY TRAY (FINITE SHUFFLED!) ──────────────────────
    if (gameDef.id === 'kims-memory-tray') {
      const items = session.displayItems;
      const missing = getActiveQuizItem();
      if (!items.length || !missing) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = items.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: missing.word, clue: `Missing vanished item: ${missing.word}` };
      let phase = 'study';
      let sec = payload.studySeconds || 5;
      setPrompt(`🎩 ถาดความจำ (${curQ}/${totQ}): จำของทั้ง ${items.length} อย่างใน ${sec} วินาที!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.appendChild(buildPhaseBar({ leftText: `🎩 ถาดความจำวิเศษ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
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
            card.innerHTML = '<span class="em">❓</span><span style="color:#b45309">หายไปไหนนะ?!</span>';
          } else {
            card.innerHTML = `<span class="em">${it.emoji}</span><span>${it.word}</span>`;
          }
          tray.appendChild(card);
        });
      };

      drawTray();
      banner.textContent = `👀 จ้องดีๆ นะ! ผ้าวิเศษจะคลุมใน ${sec} วิ...`;
      const tid = setInterval(() => {
        sec -= 1;
        if (sec > 0) {
          banner.textContent = `👀 จ้องดีๆ นะ! ผ้าวิเศษจะคลุมใน ${sec} วิ...`;
        } else {
          clearInterval(tid);
          phase = 'guess';
          drawTray();
          banner.textContent = '✨ โอมเพี้ยง! มี 1 ชิ้นหายไป — ชิ้นไหนหายไปเอ่ย?!';
          setPrompt('🎩 บอกหรือแตะของที่หายไป!');
          guessArea.classList.remove('hidden');
          guessArea.innerHTML = '';
          fisherYates(items).forEach((it) => {
            const gb = document.createElement('button');
            gb.type = 'button';
            gb.className = 'btn btn-secondary btn-sm';
            gb.dataset.word = it.word;
            gb.textContent = `${it.emoji} ${it.word}`;
            gb.onclick = () => {
              const correct = it.id === missing.id;
              if (correct) { playSfx('correct'); burstConfetti(); } else playSfx('try');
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

    // ── 13. MYSTERY GUESS WHO?! (FINITE SHUFFLED!) ──────────────────────────
    if (gameDef.id === 'guess-who-grid') {
      const cards = session.displayItems;
      const secret = getActiveQuizItem();
      if (!cards.length || !secret) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = cards.map((c) => ({ word: c.word, emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: secret.word, clue: `Category ${secret.category}, starts with ${secret.phonics}` };
      setPrompt(`❓ ทายซิใครเอ่ย (${curQ}/${totQ}): แตะการ์ดลับตามคำใบ้!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      wrap.appendChild(buildPhaseBar({ leftText: `❓ ปริศนาทายตัวลับ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const clueLog = document.createElement('div');
      clueLog.className = 'bobo-order';
      clueLog.textContent = `🕵️ คำใบ้ลับ: กลุ่ม "${secret.category.replace('_', ' ')}" · ขึ้นต้นเสียง ${secret.phonics}`;
      const grid = document.createElement('div');
      grid.className = 'bingo-grid';
      cards.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bingo-cell';
        btn.dataset.word = c.word;
        btn.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${c.word}</span><span class="mini-tag">${c.category.split('_')[0]}</span>`;
        btn.onclick = () => {
          const correct = c.id === secret.id;
          if (correct) {
            btn.classList.add('stamped');
            playSfx('correct');
            burstConfetti(28);
            clueLog.textContent = `🎉 ถูกต้อง! คือ ${secret.emoji} ${secret.word} (${secret.desc})!`;
          } else {
            btn.classList.add('crossed');
            playSfx('try');
          }
          emit({ gameId: gameDef.id, action: 'guess_who', chosen: c.word, expected: secret.word, correct });
        };
        grid.appendChild(btn);
      });
      wrap.append(clueLog, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 14. PICTURE-WORD MEMORY FLIP (COMPLETES WHEN ALL PAIRS MATCHED!) ────
    if (gameDef.id === 'memory-flip') {
      const items = payload.items || [];
      if (!items.length) return;
      state.currentSnapshot.visibleItems = items.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: 'Match all pairs', clue: 'Flip 2 cards to match picture and English word' };
      setPrompt('🃏 เปิดไพ่จับคู่รูปภาพกับคำศัพท์ภาษาอังกฤษให้ครบ!');
      const deck = [];
      items.forEach((it) => {
        deck.push({ pairId: it.id, kind: 'pic', display: it.emoji, word: it.word });
        deck.push({ pairId: it.id, kind: 'word', display: it.word, word: it.word });
      });
      const shuffledDeck = fisherYates(deck);
      let flipped = [];
      let matched = 0;
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      const progHolder = document.createElement('div');
      const drawProg = () => {
        progHolder.innerHTML = '';
        progHolder.appendChild(buildPhaseBar({ leftText: `🃏 จับคู่การ์ด (${matched}/${items.length} คู่)`, pct: (matched / items.length) * 100 }));
      };
      drawProg();
      const grid = document.createElement('div');
      grid.className = 'memory-grid';
      shuffledDeck.forEach((cardData) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'memory-card';
        btn.dataset.word = cardData.word;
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
              session.completedWords.add(a.data.word.toLowerCase());
              flipped = [];
              drawProg();
              playSfx('correct');
              burstConfetti(16);
              if (matched >= items.length) {
                emit({ gameId: gameDef.id, action: 'memory_match', chosen: a.data.word, expected: a.data.word, correct: true, stayRound: true });
                setTimeout(() => enterCompletedPhase(true), 900);
              } else {
                emit({ gameId: gameDef.id, action: 'memory_match', chosen: a.data.word, expected: a.data.word, correct: true, stayRound: true });
              }
            } else {
              playSfx('try');
              setTimeout(() => {
                a.btn.classList.remove('open'); a.btn.innerHTML = '<span>❓</span>';
                b.btn.classList.remove('open'); b.btn.innerHTML = '<span>❓</span>';
                flipped = [];
              }, 800);
            }
          }
        };
        grid.appendChild(btn);
      });
      wrap.append(progHolder, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 15. CATEGORY SORTING FACTORY (FINITE SHUFFLED!) ─────────────────────
    if (gameDef.id === 'category-sorter') {
      const bins = payload.bins || [];
      const item = getActiveQuizItem();
      if (!bins.length || !item) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = bins.map((b) => ({ word: b.label, emoji: '📦' }));
      state.currentSnapshot.currentTarget = { word: item.word, clue: `Sort "${item.word}" into the right bin` };
      setPrompt(`🏭 แยกหมวดหมู่ (${curQ}/${totQ}): "${item.word}" อยู่ถังไหนเอ่ย?`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      wrap.appendChild(buildPhaseBar({ leftText: `🏭 โรงงานแยกหมวดหมู่ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const conveyor = document.createElement('div');
      conveyor.className = 'card quiz-hero';
      conveyor.style.textAlign = 'center';
      conveyor.innerHTML = `<div style="font-size:3.2rem">${item.emoji}</div><div style="font-size:1.35rem;font-weight:800">${item.word}</div>`;
      const binRow = document.createElement('div');
      binRow.className = 'grid-2 gap-md';
      bins.forEach((b) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card';
        btn.dataset.word = b.label;
        btn.style.padding = '22px';
        btn.innerHTML = `<div style="font-size:1.35rem;font-weight:800">${b.label}</div><div class="muted text-sm">แตะเพื่อใส่ถังนี้!</div>`;
        btn.onclick = () => {
          if (session.roundLocked) return;
          const correct = item.bin === b.id;
          if (correct) { session.roundLocked = true; session.starsInGame += 1; playSfx('correct'); burstConfetti(); } else playSfx('try');
          emit({ gameId: gameDef.id, action: 'sort_category', chosen: `${item.word} -> ${b.label}`, expected: `${item.word} -> ${item.bin}`, correct });
        };
        binRow.appendChild(btn);
      });
      wrap.append(conveyor, binRow);
      container.appendChild(wrap);
      return;
    }

    // ── 16. 3-SLOT PHONICS WORD SPINNER (FINITE 3 SPINS!) ───────────────────
    if (gameDef.id === 'phonics-spinner') {
      const onsets = payload.onsets || ['c', 'b', 'h', 'm', 's'];
      const vowels = payload.vowels || ['a', 'e', 'i', 'o', 'u'];
      const endings = payload.endings || ['t', 'p', 'n', 'g'];
      const realSet = new Set(payload.realWords || ['cat', 'hat', 'pig', 'dog', 'sun']);
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      let cur = [
        onsets[Math.floor(Math.random() * onsets.length)],
        vowels[Math.floor(Math.random() * vowels.length)],
        endings[Math.floor(Math.random() * endings.length)]
      ];
      state.currentSnapshot.currentTarget = { word: cur.join('').toUpperCase(), clue: 'Blend the 3 sounds: REAL or SILLY word?' };
      setPrompt(`🎰 สล็อตผสมเสียง (${curQ}/${totQ}): อ่านออกเสียงแล้วทายว่าคำจริงหรือคำมอนสเตอร์!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      wrap.appendChild(buildPhaseBar({ leftText: `🎰 ผสมเสียงโฟนิกส์ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const reels = document.createElement('div');
      reels.className = 'row center gap-sm';
      const drawReels = () => {
        reels.innerHTML = cur.map((ch) => `<div class="phonics-reel">${ch.toUpperCase()}</div>`).join('');
        state.currentSnapshot.currentTarget = { word: cur.join('').toUpperCase(), clue: 'Real English word or Silly Monster word?' };
      };
      drawReels();
      const spinBtn = document.createElement('button');
      spinBtn.type = 'button';
      spinBtn.className = 'btn btn-gold btn-lg';
      spinBtn.textContent = '🎰 SPIN PHONICS REELS!';
      spinBtn.onclick = () => {
        cur = [
          onsets[Math.floor(Math.random() * onsets.length)],
          vowels[Math.floor(Math.random() * vowels.length)],
          endings[Math.floor(Math.random() * endings.length)]
        ];
        playSfx('shuffle');
        drawReels();
      };
      const judgeRow = document.createElement('div');
      judgeRow.className = 'row center gap-sm';
      const btnReal = document.createElement('button');
      btnReal.type = 'button';
      btnReal.className = 'btn btn-primary';
      btnReal.textContent = '✅ REAL English Word!';
      const btnSilly = document.createElement('button');
      btnSilly.type = 'button';
      btnSilly.className = 'btn btn-secondary';
      btnSilly.textContent = '👾 SILLY Monster Word!';
      const judge = (pickedReal) => {
        const w = cur.join('');
        const isReal = realSet.has(w);
        const correct = pickedReal === isReal;
        if (correct) { playSfx('correct'); burstConfetti(); } else playSfx('try');
        emit({ gameId: gameDef.id, action: 'phonics_spin', chosen: `${w.toUpperCase()} (${pickedReal ? 'Real' : 'Silly'})`, expected: `${w.toUpperCase()} (${isReal ? 'Real' : 'Silly'})`, correct });
      };
      btnReal.onclick = () => judge(true);
      btnSilly.onclick = () => judge(false);
      judgeRow.append(btnReal, btnSilly);
      wrap.append(reels, spinBtn, judgeRow);
      container.appendChild(wrap);
      return;
    }

    // ── 17. TEACHER SAYS! ACTION CHALLENGE (FINITE SHUFFLED!) ───────────────
    if (gameDef.id === 'simon-says-tpr') {
      const r = getActiveQuizItem();
      if (!r) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = [{ word: 'DO IT NOW!', emoji: '⚡' }, { word: 'TRICK! FREEZE!', emoji: '🧊' }];
      state.currentSnapshot.currentTarget = { word: r.command, clue: r.isTeacherSays ? 'Teacher says -> Do it!' : 'No Teacher says -> Freeze!' };
      setPrompt(`🕺 Teacher Says (${curQ}/${totQ}): ทำตามเฉพาะตอนมีคำว่า "Teacher says..."!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      wrap.appendChild(buildPhaseBar({ leftText: `🕺 Teacher Says! (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const card = document.createElement('div');
      card.className = 'card quiz-hero';
      card.style.textAlign = 'center';
      card.innerHTML = `<div style="font-size:3rem">${r.emoji}</div><div style="font-size:1.35rem;font-weight:800;margin-top:6px">"${r.command}"</div>`;
      const row = document.createElement('div');
      row.className = 'grid-2 gap-md';
      const bDo = document.createElement('button');
      bDo.type = 'button';
      bDo.className = 'choice-card';
      bDo.dataset.word = 'DO IT NOW!';
      bDo.innerHTML = '<span class="em">⚡</span><div>DO IT NOW!</div>';
      const bFreeze = document.createElement('button');
      bFreeze.type = 'button';
      bFreeze.className = 'choice-card';
      bFreeze.dataset.word = 'TRICK! FREEZE!';
      bFreeze.innerHTML = '<span class="em">🧊</span><div>TRICK! FREEZE!</div>';
      bDo.onclick = () => {
        if (session.roundLocked) return;
        const correct = Boolean(r.isTeacherSays);
        if (correct) { session.roundLocked = true; session.starsInGame += 1; playSfx('correct'); burstConfetti(); } else playSfx('try');
        emit({ gameId: gameDef.id, action: 'simon_says', chosen: 'Did action', expected: r.isTeacherSays ? 'Do action' : 'Freeze!', correct });
      };
      bFreeze.onclick = () => {
        if (session.roundLocked) return;
        const correct = !r.isTeacherSays;
        if (correct) { session.roundLocked = true; session.starsInGame += 1; playSfx('correct'); burstConfetti(); } else playSfx('try');
        emit({ gameId: gameDef.id, action: 'simon_says', chosen: 'Froze!', expected: r.isTeacherSays ? 'Do action' : 'Freeze!', correct });
      };
      row.append(bDo, bFreeze);
      wrap.append(card, row);
      container.appendChild(wrap);
      return;
    }

    // ── 18. ROLL-A-STORY MAGIC DICE (FINITE 2 ROLLS!) ───────────────────────
    if (gameDef.id === 'story-dice') {
      const dice = payload.dice || [];
      if (!dice.length) return;
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      setPrompt(`🎲 ลูกเต๋าแต่งนิทาน (${curQ}/${totQ}): ทอยลูกเต๋าแล้วแต่งประโยคสนุกๆ กับครู!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      wrap.appendChild(buildPhaseBar({ leftText: `🎲 ลูกเต๋านิทาน (รอบที่ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      let rolled = dice.map((d) => d.faces[Math.floor(Math.random() * d.faces.length)]);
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
        state.currentSnapshot.visibleItems = rolled.map((r) => ({ word: r.word, emoji: r.emoji }));
        state.currentSnapshot.currentTarget = { word: rolled.map((r) => r.word).join(' + '), clue: 'Make a funny story sentence!' };
      };
      drawDice();
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-gold btn-lg';
      btn.textContent = '🎲 ROLL ALL 3 DICE!';
      btn.onclick = () => {
        rolled = dice.map((d) => d.faces[Math.floor(Math.random() * d.faces.length)]);
        drawDice();
        playSfx('correct');
        burstConfetti(16);
        const combo = rolled.map((r) => `${r.emoji} ${r.word}`).join(' + ');
        emit({ gameId: gameDef.id, action: 'roll_story_dice', chosen: combo, expected: combo, correct: true, isMilestone: true });
      };
      wrap.append(row, btn);
      container.appendChild(wrap);
      return;
    }

    // ── 19. CLUE-MASTER ENGLISH BINGO (COMPLETES ON BINGO!) ─────────────────
    if (gameDef.id === 'word-bingo') {
      const cells = session.displayItems;
      if (!cells.length) return;
      const stamped = session.extraState.stamped || (session.extraState.stamped = new Set());
      const cur = getActiveQuizItem();
      if (!cur) { enterCompletedPhase(true); return; }
      state.currentSnapshot.visibleItems = cells.map((c) => ({ word: c.word, emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: cur.word, clue: cur.clue };
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      wrap.appendChild(buildPhaseBar({ leftText: `🎯 บิงโกภาษาอังกฤษ (ปั๊มแล้ว ${stamped.size} ช่อง · เรียง 3 ช่องชนะ!)`, pct: Math.min(100, (stamped.size / 3) * 100) }));
      const clueBar = document.createElement('div');
      clueBar.className = 'bobo-order';
      clueBar.textContent = `🎯 BINGO CLUE: ${cur.clue}`;
      setPrompt(cur.clue);
      const grid = document.createElement('div');
      grid.className = 'bingo-grid';
      const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
      cells.forEach((c, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `bingo-cell${stamped.has(i) ? ' stamped' : ''}`;
        btn.dataset.word = c.word;
        btn.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${c.word}</span>`;
        btn.onclick = () => {
          if (session.roundLocked) return;
          const correct = c.id === cur.id;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            stamped.add(i);
            session.completedWords.add(c.word.toLowerCase());
            btn.classList.add('stamped');
            const hasBingo = wins.some((line) => line.every((k) => stamped.has(k)));
            playSfx('correct');
            burstConfetti(hasBingo ? 40 : 12);
            if (hasBingo) {
              clueBar.textContent = '🏆 BINGO!! เรียงครบ 3 ช่องแล้ว!!';
              emit({ gameId: gameDef.id, action: 'bingo_win', chosen: `BINGO (${c.word})`, expected: cur.word, correct: true, isMilestone: true, stayRound: true });
              setTimeout(() => enterCompletedPhase(true), 1100);
            } else {
              emit({ gameId: gameDef.id, action: 'bingo_stamp', chosen: c.word, expected: cur.word, correct: true });
            }
          } else {
            playSfx('try');
            emit({ gameId: gameDef.id, action: 'bingo_miss', chosen: c.word, expected: cur.word, correct: false });
          }
        };
        grid.appendChild(btn);
      });
      wrap.append(clueBar, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 20. MYSTERY BOX SHOWDOWN (COMPLETES AFTER 4 BOXES!) ─────────────────
    if (gameDef.id === 'baamboozle-boxes') {
      const boxes = payload.boxes || [];
      const openedNums = session.extraState.openedNums || (session.extraState.openedNums = new Set());
      const goalBoxes = Math.min(4, boxes.length);
      state.currentSnapshot.visibleItems = boxes.map((b) => ({ word: b.word || `Box ${b.num}`, emoji: b.emoji }));
      state.currentSnapshot.currentTarget = { word: `Open ${goalBoxes - openedNums.size} more boxes`, clue: 'Pick any numbered mystery box!' };
      setPrompt(`🎁 กล่องปริศนา (${openedNums.size}/${goalBoxes}): เลือกเปิดกล่องสนุกๆ เลย!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      wrap.appendChild(buildPhaseBar({ leftText: `🎁 กล่องปริศนา (เปิดแล้ว ${openedNums.size}/${goalBoxes})`, pct: (openedNums.size / Math.max(1, goalBoxes)) * 100 }));
      const reveal = document.createElement('div');
      reveal.className = 'bobo-order';
      reveal.textContent = session.extraState.lastReveal || '✨ แตะเลือกกล่องปริศนาได้เลย!';
      const grid = document.createElement('div');
      grid.className = 'bingo-grid';
      boxes.forEach((bx) => {
        const isOpen = openedNums.has(bx.num);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `mystery-box-btn${isOpen ? ' opened' : ''}`;
        btn.dataset.word = bx.word || `Box ${bx.num}`;
        btn.innerHTML = isOpen
          ? `<span class="em">${bx.emoji}</span><span class="wd">+${bx.points} pts</span>`
          : `<span style="font-size:1.6rem;font-weight:900">${bx.num}</span><span class="mini-tag">🎁 OPEN</span>`;
        btn.onclick = () => {
          if (openedNums.has(bx.num)) return;
          openedNums.add(bx.num);
          session.extraState.lastReveal = `${bx.emoji} Box #${bx.num}: ${bx.prompt}`;
          playSfx('correct');
          burstConfetti(bx.type === 'bonus' ? 30 : 14);
          if (openedNums.size >= goalBoxes) {
            drawCurrentState();
            emit({ gameId: gameDef.id, action: 'open_mystery_box', chosen: bx.prompt, expected: bx.word || bx.type, correct: true, stayRound: true });
            setTimeout(() => enterCompletedPhase(true), 2000);
          } else {
            drawCurrentState();
            emit({ gameId: gameDef.id, action: 'open_mystery_box', chosen: bx.prompt, expected: bx.word || bx.type, correct: true, stayRound: true });
          }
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
      const scrambled = fisherYates(ordered);
      let picked = [];
      state.currentSnapshot.visibleItems = ordered.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: ordered.map((o) => o.word).join(' < '), clue: payload.instruction };
      setPrompt(payload.instruction || '📏 แตะเรียงจาก เล็กที่สุด → ใหญ่ที่สุด!');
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
          if (correct) { playSfx('correct'); burstConfetti(28); } else playSfx('try');
          emit({ gameId: gameDef.id, action: 'order_comparatives', chosen: picked.map((p) => p.word).join(' < '), expected: ordered.map((p) => p.word).join(' < '), correct });
          if (!correct) setTimeout(() => { picked = []; redraw(); }, 900);
        }
      };
      scrambled.forEach((o) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card';
        btn.dataset.word = o.word;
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

    // ── 22. ACT IT OUT! CHARADES STUDIO (FINITE 3 CARDS!) ───────────────────
    if (gameDef.id === 'emoji-charades') {
      const card = getActiveQuizItem();
      if (!card) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = [{ word: card.word, emoji: card.emoji }];
      state.currentSnapshot.currentTarget = { word: card.word, clue: card.hint };
      setPrompt(`🎬 ทายท่าทาง (${curQ}/${totQ}): ทำท่าหน้ากล้องให้คุณครูทายแล้วพูดคำศัพท์!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      wrap.appendChild(buildPhaseBar({ leftText: `🎬 ใบ้ท่าทาง (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const stage = document.createElement('div');
      stage.className = 'card quiz-hero';
      stage.style.textAlign = 'center';
      stage.innerHTML = `<div style="font-size:.82rem;color:#fde68a">🎬 SECRET CHARADES CARD</div><div style="font-size:4rem;margin:8px 0">${card.emoji}</div><div style="font-size:1.5rem;font-weight:900">${card.word}</div><div style="opacity:.85;margin-top:4px">${card.hint}</div>`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-gold btn-lg';
      btn.textContent = '🎭 ทำท่าเสร็จแล้ว! ให้คุณครูทายเลย!';
      btn.onclick = () => {
        playSfx('correct');
        burstConfetti();
        emit({ gameId: gameDef.id, action: 'charades_act', chosen: `Acted out "${card.word}" on camera!`, expected: card.word, correct: true, isMilestone: true });
      };
      wrap.append(stage, btn);
      container.appendChild(wrap);
      return;
    }

    // ── 23. ALPHABET SOUP SPELLING BEE (FINITE 3 WORDS!) ────────────────────
    if (gameDef.id === 'spelling-bees') {
      const wObj = getActiveQuizItem();
      if (!wObj) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      const letters = wObj.word.split('');
      const scrambled = fisherYates(letters.map((ch, i) => ({ ch, i })));
      let built = [];
      state.currentSnapshot.visibleItems = [{ word: wObj.word, emoji: wObj.emoji }];
      state.currentSnapshot.currentTarget = { word: wObj.word, clue: wObj.hint };
      setPrompt(`🐝 สะกดคำ (${curQ}/${totQ}): สะกดคำของ ${wObj.emoji}! (${wObj.hint})`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md center';
      wrap.appendChild(buildPhaseBar({ leftText: `🐝 สะกดคำศัพท์ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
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
          if (correct) { playSfx('correct'); burstConfetti(); } else playSfx('try');
          emit({ gameId: gameDef.id, action: 'spell_word', chosen: word, expected: wObj.word, correct });
          if (!correct) setTimeout(() => { built = []; tileBar.querySelectorAll('button').forEach((x) => { x.disabled = false; }); redraw(); }, 900);
        }
      };
      redraw();
      scrambled.forEach((tile) => {
        const b = document.createElement('button');
        b.type = 'button';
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
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn-ghost btn-sm';
      clearBtn.textContent = '↺ Clear Letters';
      clearBtn.onclick = () => { built = []; tileBar.querySelectorAll('button').forEach((x) => { x.disabled = false; }); redraw(); };
      wrap.append(pic, slotBar, tileBar, clearBtn);
      container.appendChild(wrap);
      return;
    }

    // ── 24. TRUE OR SILLY?! FACT BLASTER (FINITE SHUFFLED!) ─────────────────
    if (gameDef.id === 'true-or-silly') {
      const item = getActiveQuizItem();
      if (!item) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = [{ word: 'TRUE FACT!', emoji: '✅' }, { word: 'SILLY JOKE!', emoji: '🤪' }];
      state.currentSnapshot.currentTarget = { word: item.isTrue ? 'TRUE' : 'SILLY', clue: item.statement };
      setPrompt(`🤪 จริงหรือมั่ว (${curQ}/${totQ}): ประโยคนี้จริงหรือขำๆ?!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      wrap.appendChild(buildPhaseBar({ leftText: `🤪 จริงหรือมั่ว?! (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const card = document.createElement('div');
      card.className = 'card quiz-hero';
      card.style.textAlign = 'center';
      card.innerHTML = `<div style="font-size:3rem">${item.emoji}</div><div style="font-size:1.3rem;font-weight:800;margin-top:6px">"${item.statement}"</div>`;
      const row = document.createElement('div');
      row.className = 'grid-2 gap-md';
      const bTrue = document.createElement('button');
      bTrue.type = 'button';
      bTrue.className = 'choice-card';
      bTrue.dataset.word = 'TRUE FACT!';
      bTrue.innerHTML = '<span class="em">✅</span><div>TRUE FACT!</div>';
      const bSilly = document.createElement('button');
      bSilly.type = 'button';
      bSilly.className = 'choice-card';
      bSilly.dataset.word = 'SILLY JOKE!';
      bSilly.innerHTML = '<span class="em">🤪</span><div>SILLY JOKE!</div>';
      const check = (ans) => {
        const correct = ans === Boolean(item.isTrue);
        if (correct) { playSfx('correct'); burstConfetti(); } else playSfx('try');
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

    // ── 25. STOP THE BUS! CATEGORIES BLITZ (COMPLETES WHEN ALL FOUND!) ──────
    if (gameDef.id === 'stop-the-bus') {
      const letter = payload.letter || 'S';
      const choices = payload.choices || [];
      state.currentSnapshot.visibleItems = choices.map((c) => ({ word: c.word, emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: `Starts with ${letter}`, clue: `Tap all words starting with "${letter}"` };
      setPrompt(`🚌 หยุดรถบัส! แตะทุกรูปที่ขึ้นต้นด้วยตัว "${letter}"!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-md';
      const header = document.createElement('div');
      header.className = 'bobo-order';
      header.innerHTML = `🚌 MAGIC LETTER: <b style="font-size:1.5rem;color:#4f46e5">"${letter}"</b> — หาคำที่ขึ้นต้นด้วยตัวนี้ให้ครบ!`;
      const grid = document.createElement('div');
      grid.className = 'food-grid';
      const foundNeeded = choices.filter((c) => c.startsWithLetter).length;
      let foundNow = 0;
      choices.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'food-card';
        btn.dataset.word = c.word;
        btn.innerHTML = `<span class="em">${c.emoji}</span><span>${c.word}</span>`;
        btn.onclick = () => {
          const correct = Boolean(c.startsWithLetter);
          if (correct && !btn.classList.contains('found-bus')) {
            btn.classList.add('found-bus');
            btn.style.background = '#d1fae5';
            foundNow += 1;
            session.completedWords.add(c.word.toLowerCase());
            playSfx('correct');
            burstConfetti(14);
            if (foundNow >= foundNeeded) {
              emit({ gameId: gameDef.id, action: 'stop_the_bus', chosen: c.word, expected: `Starts with ${letter}`, correct: true, stayRound: true });
              setTimeout(() => enterCompletedPhase(true), 900);
            } else {
              emit({ gameId: gameDef.id, action: 'stop_the_bus', chosen: c.word, expected: `Starts with ${letter}`, correct: true, stayRound: true });
            }
          } else if (!correct) {
            playSfx('try');
            emit({ gameId: gameDef.id, action: 'stop_the_bus', chosen: c.word, expected: `Starts with ${letter}`, correct: false });
          }
        };
        grid.appendChild(btn);
      });
      wrap.append(header, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 26. 3-CLUE TREASURE RIDDLE VAULT (FINITE SHUFFLED!) ─────────────────
    if (gameDef.id === 'riddle-vault') {
      const r = getActiveQuizItem();
      if (!r) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      let revealed = 1;
      state.currentSnapshot.visibleItems = r.options.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: r.answer, clue: r.clues[0] };
      setPrompt(`🔐 ไขรหัสหีบสมบัติ (${curQ}/${totQ}): ทายจากคำใบ้ให้ถูก!`);
      const wrap = document.createElement('div');
      wrap.className = 'stack gap-sm';
      wrap.appendChild(buildPhaseBar({ leftText: `🔐 หีบสมบัติปริศนา (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const cluesBox = document.createElement('div');
      cluesBox.className = 'card quiz-hero';
      const drawClues = () => {
        cluesBox.innerHTML = '<div style="font-size:.82rem;color:#fde68a;font-weight:700">🔐 TREASURE RIDDLE VAULT</div>' +
          r.clues.slice(0, revealed).map((cl) => `<div style="margin-top:6px;font-weight:700">• ${cl}</div>`).join('');
      };
      drawClues();
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'btn btn-ghost btn-sm';
      moreBtn.textContent = '💡 เปิดคำใบ้ถัดไป';
      moreBtn.onclick = () => {
        if (revealed < r.clues.length) { revealed += 1; drawClues(); }
      };
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      r.options.forEach((o) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'choice-card';
        card.dataset.word = o.word;
        card.innerHTML = `<span class="em">${o.emoji}</span><div>${o.word}</div>`;
        card.onclick = () => {
          const correct = o.word === r.answer;
          if (correct) { playSfx('correct'); burstConfetti(32); } else playSfx('try');
          emit({ gameId: gameDef.id, action: 'riddle_vault', chosen: o.word, expected: r.answer, correct, isMilestone: correct });
        };
        grid.appendChild(card);
      });
      wrap.append(cluesBox, moreBtn, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 27. SING-ALONG KARAOKE STUDIO ───────────────────────────────────────
    if (gameDef.id === 'sing-along') {
      const song = payload.song || { title: 'Rainbow ABC Song', emoji: '🎵', bpm: 112, lines: [{ text: 'A B C D E F G!', action: '👏 Clap!', notes: ['C4','E4','G4'] }] };
      state.currentSnapshot.songTitle = song.title;
      state.currentSnapshot.visibleItems = (song.lines || []).slice(0, 4).map((ln) => ({ word: ln.text, emoji: song.emoji }));
      state.currentSnapshot.currentTarget = { word: song.title, clue: `Sing-along song: ${song.title}` };
      setPrompt(`🎵 ร้องเพลงพร้อมคุณครู! ${song.title}`);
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
      finishBtn.type = 'button';
      finishBtn.className = 'btn btn-primary';
      finishBtn.textContent = '🌟 ร้องจบแล้ว!';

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

    // ── 28. VIP VIDEO THEATER ───────────────────────────────────────────────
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

      const overlay = document.createElement('div');
      overlay.className = 'theater-explain-overlay hidden';
      state.activeVideoPauseOverlay = overlay;

      screenWrap.append(video, overlay);

      const pausePoints = Array.isArray(vl.pausePoints) ? vl.pausePoints : [];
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
              <button type="button" class="btn btn-gold" id="btn-theater-resume">▶️ Resume Video</button>
              <button type="button" class="btn btn-primary" id="btn-theater-answer">⭐ I Answered Teacher!</button>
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

      const cueBar = document.createElement('div');
      cueBar.className = 'theater-cue-bar';
      pausePoints.forEach((pp) => {
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'cue-pin-btn';
        pin.textContent = `📌 ${pp.timeSec}s · ${pp.title}`;
        pin.onclick = () => {
          try { video.currentTime = Math.max(0, pp.timeSec - 0.2); } catch (_) {}
          triggerCuePause(pp, true);
        };
        cueBar.appendChild(pin);
      });

      const ctrlBar = document.createElement('div');
      ctrlBar.className = 'row between center gap-xs mt-xs';
      const btnPlay = document.createElement('button');
      btnPlay.type = 'button';
      btnPlay.className = 'btn btn-gold btn-sm';
      btnPlay.textContent = '▶️ Play Clip';
      const btnPauseAsk = document.createElement('button');
      btnPauseAsk.type = 'button';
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
      };

      ctrlBar.append(btnPlay, btnPauseAsk, timeLbl);
      wrap.append(screenWrap, ctrlBar, cueBar);
      container.appendChild(wrap);
    }
  }

  return {
    render,
    advanceRound,
    shuffleToQuiz: () => transitionToRandomQuiz(false),
    setTarget,
    markSpokenCorrect,
    burstConfetti,
    controlVideo,
    highlightWord,
    showTeachCard,
    hideTeachCard,
    startSong,
    getBoardState,
    isCompleted: () => session.phase === 'completed',
    getCompletedAtMs: () => session.completedAtMs || 0,
    stopAll: () => runCleanups(),
    playSfx
  };
})();
