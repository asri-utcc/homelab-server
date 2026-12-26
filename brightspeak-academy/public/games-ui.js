'use strict';

/**
 * BrightSpeak Interactive 28-Mode Classroom Game Engine v2
 * - Structured 2-Phase Vocab Gameplay: Stage 1 (Learn & Repeat ONCE) -> Stage 2 (Shuffled Random Quiz) -> Stage 3 (Victory & Auto-Next Game!)
 * - Finite Non-Repeating Fisher-Yates Queues across ALL 28 modes (ZERO infinite modulo looping!)
 * - Full Two-Way Teacher Control: board_set_target (exact or random), board_shuffle_quiz, board_circle_item, board_mark_spoken_correct, board_next_round
 * - Micro-review cap: missed words may get at most 1 retry, never endless loops
 */
window.BrightSpeakGames = (function () {
  const TWO_PHASE_GAMES = new Set(['safari-ispy', 'feed-bobo', 'balloon-pop', 'magic-room', 'claw-machine']);
  // Progress comes from the board's own mechanic (pairs, boxes, ordering, clip) —
  // a spoken answer earns a star but can NEVER end these games early.
  const SELF_PACED_GAMES = new Set(['memory-flip', 'baamboozle-boxes', 'big-bigger-biggest', 'video-theater', 'story-theater', 'phonics-blender']);
  // A tap reveals something to talk about (mission, story outcome, roleplay) — the round
  // waits for the teacher (board_mark_spoken_correct / board_next_round) or the child's "next" button.
  const TALK_ROUND_GAMES = new Set(['magic-wheel', 'choose-story', 'mini-roleplay']);
  const ROLEPLAY_PROPS_PER_SCENE = 2;

  // Teacher-facing rules for every game, sent inside [BOARD_STATE] so the teacher runs each board its own way.
  const HOW_TO_PLAY = {
    'safari-ispy': 'Learn phase: say each circled word once, child repeats, call board_mark_spoken_correct(word). Quiz phase: ask for CURRENT ACTIVE TARGET; child taps it.',
    'feed-bobo': 'Learn phase: say each food once, child repeats, call board_mark_spoken_correct(word). Quiz phase: ask the child to feed Mali the CURRENT ACTIVE TARGET by tapping it.',
    'claw-machine': 'Learn phase: introduce each plushie capsule once, child repeats. Quiz phase: call out the CURRENT ACTIVE TARGET so the child taps to drop the arcade claw and catch it!',
    'whack-a-word': 'Say the target word loudly and playfully ("Quick! Bonk the ___!"); child taps the mole holding that picture sign.',
    'boba-chef': 'Play the happy customer ordering the drink shown on screen; guide the child step by step (base, flavor, topping) and praise when served!',
    'dress-up-mali': 'Give the fashion request on screen ("Put on the Golden Crown!"); child taps the matching item to dress Mali live on stage.',
    'balloon-pop': 'Learn phase: say each balloon word once. Quiz phase: child pops the CURRENT ACTIVE TARGET; popped balloons disappear — never ask a popped word again.',
    'magic-room': 'Learn phase: say each toy once. Quiz phase: give the CURRENT ACTIVE TARGET instruction (toy + place, e.g. "Put the teddy ON the bed") and let the child place it.',
    'magic-wheel': 'Child taps SPIN to reveal a speaking mission. Do that mission together in 1-2 tiny turns, then call board_mark_spoken_correct() to go to the next spin. Do NOT skip the mission.',
    'choose-story': 'Read the scene in one simple sentence and let the child tap a choice. React to the outcome shown, ask ONE tiny question, then call board_next_round() for the next chapter.',
    'sentence-train': 'Child taps word cars in the right order to build the sentence. Read the finished sentence together.',
    'phonics-detective': 'Say the target sound slowly; child taps the picture that starts with it.',
    'mini-roleplay': 'You play your role, the child picks props and says "I want ..., please". After 2 props the board moves to the next scene (or call board_next_round()).',
    'boss-quiz': 'Monster Boss Battle! Read the short clue with exciting game-show energy; each right tap fires a Star Beam that knocks 1 heart off the boss HP!',
    'odd-one-out': 'Child taps the one picture that does not belong; praise and say the word together.',
    'memory-flip': 'Classic memory match: the child flips 2 cards at a time to match a picture with its English word. Encourage and name each card that flips. The game ends ONLY when ALL pairs are matched on the board — saying a word aloud earns a star but does NOT finish the game. Never ask the child to "find" a word that is already matched.',
    'category-sorter': 'Child sorts each item into the right basket.',
    'word-bingo': 'Read the clue; child taps the matching cell (or says it — call board_mark_spoken_correct to stamp it). 3 in a row = BINGO = game ends.',
    'baamboozle-boxes': 'Gacha Blind Box! Child opens one pastel box at a time; do that box\'s fun mini speaking task together. Ends after 4 boxes. board_mark_spoken_correct only awards a star.',
    'big-bigger-biggest': 'Child taps the cards from smallest to biggest. Say "big, bigger, biggest" together.',
    'spelling-bees': 'Say the word slowly; child taps the letters in order.',
    'sing-along': 'The music does NOT start on its own. First explain the song in ONE short sentence and teach the first line. When the child is ready, call board_start_song(). Then sing line by line: chant the highlighted line slowly with rhythm, the child sings it back, then call board_mark_spoken_correct() for the next line. Ends after the last line.',
    'video-theater': 'Call board_video_control("play"). The clip pauses at teaching points: explain simply, teach 1 word, then resume. The activity ends when the clip finishes.',
    'story-theater': 'Monkey-Stories style illustrated storybook! Read the current page sentence slowly with warm expression, invite the child to tap hidden hotspots in the picture ("Can you tap the banana?"), then guide them to flip pages and beat the mini comprehension quiz at the end.',
    'phonics-blender': 'Synthetic Phonics Blending Train! Say each phoneme tile slowly (e.g. "kuh... aah... tuh..."), invite the child to tap each train car and press Blend, then celebrate and repeat the full word together!'
  };

  // One rule set for every math board (the skins differ only in pictures and topic)
  const MATH_HOW_TO_PLAY = 'MATH BOARD: one problem at a time. NEVER calculate or judge by yourself — the correct answer and the hints are in [BOARD_STATE] MATH PROBLEM. Read the problem simply (use the picture first: Concrete → Pictorial → Abstract). The child taps an answer or says it: when they SAY it, call board_check_answer(spoken) and follow its result. Wrong answer → never tell the answer: 1st miss = one guiding question; 2nd = board_show_hint(); 3rd = board_show_hint() again and solve it together step by step. Give the child 5–10 seconds to think. The board ends by itself after the last problem.';
  // Results of every math problem in this class (sent to the server at the end for per-skill mastery)
  let mathLog = [];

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

  let stopSeq = 0;

  // Delayed board actions (complete game, shuffle to quiz, redraw) must only touch the game that
  // scheduled them: if the step changed meanwhile (timer, teacher, Goodbye jump, or stopAll) the callback is dropped,
  // otherwise e.g. a memory-match's "all pairs done" timer would instantly complete the NEXT game.
  function later(fn, ms) {
    const owner = session;
    const seq = stopSeq;
    return setTimeout(() => {
      if (session !== owner || stopSeq !== seq) return;
      fn();
    }, ms);
  }

  function mascotSpriteUrl(mascot) {
    const nm = String((mascot && (mascot.name || mascot.thaiName)) || '').toLowerCase();
    const em = String((mascot && mascot.emoji) || '');
    if (nm.includes('elephant') || nm.includes('mali') || nm.includes('ช้าง') || em.includes('🐘')) {
      return `${apiBase()}/assets/sprites/avatar-elephant.png`;
    }
    if (nm.includes('cat') || nm.includes('mochi') || nm.includes('แมว') || em.includes('🐱')) {
      return `${apiBase()}/assets/sprites/avatar-cat.png`;
    }
    if (nm.includes('panda') || em.includes('🐼')) return `${apiBase()}/assets/sprites/avatar-panda.png`;
    if (nm.includes('lion') || em.includes('🦁')) return `${apiBase()}/assets/sprites/avatar-lion.png`;
    if (nm.includes('dino') || em.includes('🦖')) return `${apiBase()}/assets/sprites/avatar-dino.png`;
    return '';
  }

  function escHtml(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function clearVictoryTimer() {
    if (state.activeVictoryTimer) {
      clearInterval(state.activeVictoryTimer);
      state.activeVictoryTimer = null;
    }
  }

  function runCleanups() {
    stopSeq += 1;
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
        <div class="teach-spotlight-emoji">${escHtml(foundEmoji || '🌟')}</div>
        <div class="teach-spotlight-word">${escHtml(word)}</div>
        ${foundTh ? `<div class="teach-spotlight-th">🇹🇭 ${escHtml(foundTh)}</div>` : ''}
        ${exampleSentence ? `<div class="teach-spotlight-ex">"${escHtml(exampleSentence)}"</div>` : ''}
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

  // Gentle melody hint for one lyric line (shared unlocked AudioContext keeps iPad Safari happy)
  function playSongLine(song, line) {
    if (!line) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const actx = (window.BrightSpeakLive && window.BrightSpeakLive.unlockAudio()) || (AC ? new AC() : null);
      if (!actx) return;
      const beatSec = 60 / ((song && song.bpm) || 112);
      const now = actx.currentTime + 0.05;
      (line.notes || ['C4', 'E4', 'G4', 'C5']).forEach((n, i) => playNote(actx, n, now + i * beatSec * 0.78, beatSec * 0.7));
    } catch (_) { /* melody is decoration only */ }
  }

  // Song starts only on purpose: the child's start button or the teacher's board_start_song()
  function beginSong(fromTeacher) {
    if (session.gameId !== 'sing-along' || session.phase === 'completed') return false;
    if (session.extraState.started) return true;
    session.extraState.started = true;
    session.quizIndex = 0;
    burstConfetti(18);
    drawCurrentState();
    if (!fromTeacher) {
      const first = session.quizQueue[0];
      emit({
        gameId: session.gameId, action: 'song_start', chosen: 'Ready to sing', expected: '',
        correct: true, noScore: true, stayRound: true,
        teacherCueText: `The child is ready and the song has started! Line 1 is highlighted: "${first ? first.word : ''}"${first && first.action ? ` (action: ${first.action})` : ''}. Sing/chant this line slowly with rhythm, invite the child to sing it back, then call board_mark_spoken_correct().`
      });
    }
    return true;
  }

  function startSong() {
    return beginSong(true);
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
    if (session.isMath) {
      // Problem ids mean nothing to the teacher — show the problem itself instead
      snap.remainingWords = [];
      snap.completedWords = [];
      snap.taughtWords = [];
      const q = session.phase === 'quiz' ? getActiveQuizItem() : null;
      if (q) {
        const ex = session.extraState;
        const hintsShown = ex.hints[q.id] || 0;
        snap.mathProblem = {
          number: `${session.quizIndex + 1}/${session.totalQuizRounds}`,
          skill: q.skillTitle ? q.skillTitle.th : '',
          prompt: q.prompt,
          expr: q.expr || '',
          answer: q.answerLabel,
          choices: q.choices.map((c) => c.label || (c.accept && c.accept[0]) || c.key),
          wrongTries: ex.tries[q.id] || 0,
          ruledOut: (ex.wrongKeys[q.id] || []).map((k) => { const c = q.choices.find((x) => x.key === k); return c ? (c.label || (c.accept && c.accept[0]) || c.key) : k; }),
          hintsShown,
          nextHint: q.hints[hintsShown] ? q.hints[hintsShown].th : '',
          explain: q.explain ? q.explain.th : ''
        };
      }
      if (session.extraState.lastSolved) snap.lastSolved = session.extraState.lastSolved;
      snap.progressNote = `Math board: problem ${Math.min(session.quizIndex + 1, session.totalQuizRounds)} of ${session.totalQuizRounds}. It ends by itself after the last problem.`;
    }
    snap.nextStepInfo = state.nextStepInfo || null;
    snap.answerPending = Boolean(session.roundLocked);
    snap.howToPlay = getHowToPlay(session.gameId);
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
    session.isMath = gameDef.subject === 'math';
    if (session.isMath) {
      session.quizQueue = (payload.problems || []).map((pr) => ({ ...pr, word: pr.id }));
      session.totalQuizRounds = Math.max(1, session.quizQueue.length);
      session.extraState = { tries: {}, hints: {}, wrongKeys: {}, counted: {}, logged: {}, lastSolved: null };
    } else if (id === 'safari-ispy' || id === 'feed-bobo' || id === 'claw-machine') {
      const items = (payload.items || []).slice();
      session.phase = 'learn';
      session.displayItems = items.slice();
      session.learnQueue = items.slice();
      session.learnIndex = 0;
      session.quizQueue = shuffleAvoidFirst(items, items[items.length - 1] && items[items.length - 1].word);
      session.totalQuizRounds = Math.min(items.length, 5);
      if (id === 'claw-machine') session.extraState = { clawPosPct: 50, clawDropping: false };
    } else if (id === 'whack-a-word') {
      session.quizQueue = fisherYates(payload.rounds || []).slice(0, 4);
      session.totalQuizRounds = session.quizQueue.length;
    } else if (id === 'boba-chef') {
      session.quizQueue = (payload.orders || []).slice(0, 3);
      session.totalQuizRounds = session.quizQueue.length;
      session.extraState = { stepIdx: 0, pickedBase: null, pickedFlavor: null, pickedTopping: null };
    } else if (id === 'dress-up-mali') {
      session.quizQueue = (payload.rounds || []).slice(0, 4);
      session.totalQuizRounds = session.quizQueue.length;
      session.extraState = { worn: {} };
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
    } else if (id === 'category-sorter') {
      const items = fisherYates(payload.items || []).slice(0, 5);
      session.displayItems = items;
      session.quizQueue = items;
      session.totalQuizRounds = items.length;
    } else if (id === 'spelling-bees') {
      session.quizQueue = fisherYates(payload.words || []).slice(0, 3);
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
    } else if (id === 'baamboozle-boxes') {
      session.totalQuizRounds = Math.min(4, (payload.boxes || []).length || 4);
      session.extraState = { openedNums: new Set(), lastReveal: '🎁 แตะเลือกกล่องสุ่มกาชาปองที่อยากแกะได้เลย!' };
    } else if (id === 'word-bingo') {
      const cells = (payload.grid || []).slice();
      session.displayItems = cells;
      session.quizQueue = fisherYates(cells);
      session.totalQuizRounds = 3; // 3-in-a-row win
      session.extraState = { stamped: new Set() };
    } else if (id === 'memory-flip') {
      const items = (payload.items || []).slice();
      const deck = [];
      items.forEach((it) => {
        deck.push({ pairId: it.id, kind: 'pic', display: it.emoji, word: it.word });
        deck.push({ pairId: it.id, kind: 'word', display: it.word, word: it.word });
      });
      session.totalQuizRounds = items.length;
      session.extraState = { deck: fisherYates(deck), matchedPairs: new Set(), openIdx: [] };
    } else if (id === 'big-bigger-biggest') {
      session.totalQuizRounds = 1;
      session.extraState = { scrambled: fisherYates(payload.ordered || []), picked: [] };
    } else if (id === 'sing-along') {
      const lines = ((payload.song && payload.song.lines) || []).slice();
      session.quizQueue = lines.map((ln, idx) => ({ ...ln, word: ln.text, lineNo: idx + 1 }));
      session.totalQuizRounds = Math.max(1, lines.length);
      session.extraState = { started: false };
    } else {
      session.totalQuizRounds = 1;
    }
  }

  function getHowToPlay(gameId) {
    if (session.isMath && session.gameId === gameId) return MATH_HOW_TO_PLAY;
    return HOW_TO_PLAY[gameId] || '';
  }

  function isSelfPaced() {
    return SELF_PACED_GAMES.has(session.gameId);
  }

  // Per-round reveal (spun mission, story outcome, rolled dice, acted charade) survives re-renders
  function getRoundReveal() {
    const r = session.extraState.reveal;
    return r && r.round === session.quizIndex ? r : null;
  }

  function setRoundReveal(data) {
    session.extraState.reveal = { ...data, round: session.quizIndex };
  }

  // Child-facing "next" button for talk rounds; the teacher can also advance with board_mark_spoken_correct / board_next_round
  function buildContinueButton(label = 'ไปข้อต่อไป →') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-lg continue-round-btn';
    btn.textContent = label;
    btn.onclick = () => {
      if (session.roundLocked) return;
      session.roundLocked = true;
      const res = advanceRound({ notifyTeacher: true });
      if (res && !res.gameCompleted) {
        const b = getBoardState();
        const t = b.currentTarget;
        emit({
          gameId: session.gameId, action: 'continue_round', chosen: 'Next', expected: '',
          correct: true, noScore: true, stayRound: true,
          teacherCueText: session.gameId === 'sing-along'
            ? `Next song line (${b.round}/${b.totalRounds}): "${t ? t.word : ''}". Sing/chant it slowly together, then call board_mark_spoken_correct().`
            : `The child pressed NEXT. The board moved to round ${b.round}/${b.totalRounds}${t ? ` ("${t.word}")` : ''}. Introduce this new round in 1 short sentence.`
        });
      }
    };
    return btn;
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

  // Identifies "this exact question" — changes whenever the round, phase, target or game changes
  function getRoundToken() {
    const ct = session.customTarget ? String(session.customTarget.word || '') : '';
    return `${session.key}|${session.phase}|${session.quizIndex}|${ct}`;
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

  const BINGO_LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

  // Transition Stage 1 (Learn) -> Stage 2 (Shuffled Random Quiz!)
  function transitionToRandomQuiz(notifyTeacher = true) {
    if (session.isMath || isSelfPaced() || session.gameId === 'sing-along' || TALK_ROUND_GAMES.has(session.gameId)) {
      // Nothing to shuffle — re-rendering would only throw away the child's progress
      return getBoardState();
    }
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
        teacherCueText: next && next.isClassEnd
          ? `[CLASS_COMPLETE] The student finished "${session.gameName}" — that was the LAST planned activity, so today's class is DONE (finishing early is great!). Praise ONE thing they did well and say a warm, short goodbye. Do NOT start any new game or question — the class closes by itself in a few seconds.`
          : `[GAME_COMPLETE] YAY! The student FINISHED ALL ROUNDS of "${session.gameName}"! DO NOT ask any more questions from this finished game! ${autoNote}`
      });
    }
    return getBoardState();
  }

  // Advance round cleanly (called after correct tap OR by Teacher's board_next_round / board_mark_spoken_correct)
  function advanceRound(opts = {}) {
    if (session.phase === 'completed') {
      return { ok: true, gameCompleted: true, phase: 'completed', nextStep: state.nextStepInfo, board: getBoardState() };
    }
    if (isSelfPaced() && !opts.force) {
      return {
        ok: false,
        blocked: true,
        reason: `"${session.gameName}" has no question rounds to skip — it finishes by itself when the child completes the board.`,
        howToPlay: getHowToPlay(session.gameId),
        board: getBoardState()
      };
    }
    if (session.gameId === 'sing-along' && !session.extraState.started) {
      return { ok: false, blocked: true, reason: 'The song has not started yet. Explain the song first, then call board_start_song().', board: getBoardState() };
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
    // A delayed "advance after the correct tap" must not fire if the round already moved on
    // (e.g. the teacher heard the child and called board_mark_spoken_correct in the meantime) —
    // otherwise the next question is skipped unasked.
    if (opts.expectRoundToken !== undefined && opts.expectRoundToken !== getRoundToken()) {
      return { ok: false, stale: true, gameCompleted: false, phase: session.phase, board: getBoardState() };
    }
    if (curWord) session.completedWords.add(String(curWord).toLowerCase());
    if (session.isMath && cur) logMathResult(cur, false);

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
    if (session.isMath) {
      return { ok: false, error: 'Math boards have no picture targets. Use board_check_answer(spoken) and board_show_hint().', board: getBoardState() };
    }
    if (session.phase === 'completed') {
      return { ok: false, error: 'Game is already complete — call board_next_step() to start the next game!', gameCompleted: true };
    }
    if (isSelfPaced() || session.gameId === 'sing-along') {
      return { ok: false, error: `"${session.gameName}" has no single target to set.`, howToPlay: getHowToPlay(session.gameId), board: getBoardState() };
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

  // ── PRONUNCIATION GATE ─────────────────────────────────────────────────
  // Quiz rounds where the spoken answer IS the target word
  const SPOKEN_WORD_QUIZ_GAMES = new Set(['safari-ispy', 'feed-bobo', 'claw-machine', 'whack-a-word', 'dress-up-mali',
    'balloon-pop', 'magic-room', 'phonics-detective', 'boss-quiz', 'odd-one-out', 'word-bingo']);

  // Returns null when the spoken word may be accepted, or the "try again" tool result when it may not.
  // speech = { heard, transcript, level } from the classroom; the decision is kept in session.lastPronunciation.
  function pronunciationGate(target, speech) {
    session.lastPronunciation = null;
    const P = window.BrightSpeakPronunciation;
    if (!P || !speech || !P.isGateableTarget(target)) return null;
    const tries = session.pronTries || (session.pronTries = {});
    const key = `${session.gameId}|${session.phase}|${session.quizIndex}|${String(target).toLowerCase()}`;
    const attempt = (tries[key] || 0) + 1;
    const v = P.judge(target, { transcript: speech.transcript, heard: speech.heard, level: speech.level, attempt });
    session.lastPronunciation = { ...v, target };
    if (v.accept) {
      delete tries[key];
      return null;
    }
    tries[key] = attempt;
    playSfx('try');
    const kid = 'the child';
    return {
      ok: false,
      accepted: false,
      pronunciation: { verdict: v.verdict, target, childSaid: v.heardText || '(unclear)', attempt, maxTries: v.maxTries, level: v.level, problem: v.diagnosis.en, thaiTip: v.diagnosis.th },
      instruction: v.verdict === 'no_speech'
        ? `The board did NOT hear a clear attempt at "${target}". Do NOT praise it as correct. Kindly ask ${kid} to say "${target}" again, loud and clear.`
        : `NOT correct yet — the board did NOT tick "${target}". ${v.diagnosis.en} Do NOT say "correct", "yes", "good job" or "perfect". Say something warm like "Ooh, almost! Listen… ${target}." Model it once slowly (stretch the tricky sound, a tiny Thai tip if useful: ${v.diagnosis.th}), then ask ${kid} to try again (try ${attempt + 1} of ${v.maxTries}). Call board_mark_spoken_correct again after the new try.`,
      board: getBoardState()
    };
  }

  // Note for the teacher when a word was let through as "good try" rather than as correct
  function pronunciationNote() {
    const v = session.lastPronunciation;
    if (!v || !v.accept) return {};
    if (!v.effort) return { pronunciation: { verdict: v.verdict, target: v.target, level: v.level } };
    return {
      pronunciation: { verdict: v.verdict, target: v.target, childSaid: v.heardText || '', effort: true, level: v.level, problem: v.diagnosis.en },
      note: `Accepted as a GOOD TRY, not as perfect (${v.diagnosis.en}). Praise the effort ("Good try!"), say "${v.target}" once more clearly, and move on — do NOT call it perfect.`
    };
  }

  // Teacher Tool: board_mark_spoken_correct(word, heard) — when child answers by VOICE instead of tapping!
  // speech (from the classroom): { heard, transcript, level } — feeds the pronunciation gate.
  function markSpokenCorrect(word, speech = null) {
    if (session.phase === 'completed') {
      return { ok: true, gameCompleted: true, board: getBoardState() };
    }
    // Math: a spoken answer is CHECKED, never just accepted
    if (session.isMath) return checkMathAnswer(word);
    session.lastPronunciation = null;
    const needle = String(word || '').trim().toLowerCase();
    if (isSelfPaced()) return markSelfPacedSpoken(needle, word, speech);
    if (session.gameId === 'word-bingo') return markBingoSpoken(speech);
    if (session.gameId === 'sing-along' && !session.extraState.started) {
      return { ok: false, notStarted: true, reason: 'The song has not started yet. Call board_start_song() when the child is ready to sing.', board: getBoardState() };
    }
    const gateable = session.gameId !== 'sing-along' && !TALK_ROUND_GAMES.has(session.gameId);

    if (session.phase === 'learn') {
      const match = (needle && session.learnQueue.find((it) => it.word && it.word.toLowerCase() === needle)) || getActiveLearnItem();
      if (gateable && match && match.word) {
        const blocked = pronunciationGate(match.word, speech);
        if (blocked) return blocked;
      }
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
          ...pronunciationNote(),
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
        ...pronunciationNote(),
        board: getBoardState()
      };
    }

    // Quiz phase: award star, confetti, and advance to next random question!
    if (session.roundLocked) {
      // The child already tapped the right answer and the board is advancing by itself — counting the
      // spoken answer too would skip the next question and double the star.
      return { ok: true, alreadyAnswered: true, awardedStar: false, gameCompleted: false, note: 'The child already answered this one by tapping — the board is moving to the next question by itself. Just praise them.', board: getBoardState() };
    }
    const cur = getActiveQuizItem();
    const matchedWord = (cur && (cur.word || cur.target || cur.targetWord || cur.expectedWord || cur.answer || cur.oddWord)) || word || '';
    if (gateable && SPOKEN_WORD_QUIZ_GAMES.has(session.gameId) && typeof matchedWord === 'string') {
      const blocked = pronunciationGate(matchedWord, speech);
      if (blocked) return blocked;
    }
    if (session.gameId === 'dress-up-mali' && cur && cur.slot) {
      const worn = session.extraState.worn || (session.extraState.worn = {});
      worn[cur.slot] = { word: cur.expectedWord, th: cur.expectedTh, emoji: cur.expectedEmoji };
    }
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
      ...pronunciationNote(),
      ...res
    };
  }

  function awardSpokenStar() {
    session.starsInGame += 1;
    session.attemptsInGame += 1;
    session.correctInGame += 1;
    playSfx('correct');
    burstConfetti(16);
  }

  // Spoken answers in self-paced games: star only (board completes only when the child finishes all pairs/boxes/slots).
  function markSelfPacedSpoken(_needle, rawWord) {
    awardSpokenStar();
    return {
      ok: true,
      awardedStar: true,
      markedWord: rawWord || '',
      gameCompleted: false,
      note: `Star awarded for speaking! "${session.gameName}" is NOT finished — it only ends when the child completes the board. Keep playing.`,
      howToPlay: getHowToPlay(session.gameId),
      board: getBoardState()
    };
  }

  // Bingo by voice: stamp the current clue's cell, then check for 3-in-a-row
  function markBingoSpoken(speech = null) {
    const cur = getActiveQuizItem();
    const cells = session.displayItems;
    const stamped = session.extraState.stamped || (session.extraState.stamped = new Set());
    const idx = cur ? cells.findIndex((c) => c.id === cur.id) : -1;
    if (idx < 0) return { ok: false, error: 'No active bingo clue', board: getBoardState() };
    const blocked = pronunciationGate(cells[idx].word, speech);
    if (blocked) return blocked;
    stamped.add(idx);
    awardSpokenStar();
    if (BINGO_LINES.some((line) => line.every((k) => stamped.has(k)))) {
      session.completedWords.add(cells[idx].word.toLowerCase());
      enterCompletedPhase(false);
      return { ok: true, awardedStar: true, markedWord: cells[idx].word, gameCompleted: true, phase: 'completed', ...pronunciationNote(), board: getBoardState() };
    }
    const res = advanceRound({ notifyTeacher: false });
    return { ok: true, awardedStar: true, markedWord: cells[idx].word, ...pronunciationNote(), ...res };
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
    const isClassEnd = Boolean(next && next.isClassEnd);
    const nextWord = isClassEnd ? 'สรุปผลการเรียน' : 'ด่านต่อไป';
    const rawWords = [...new Set([...session.completedWords, ...session.taughtWords])];
    const itemLookup = new Map((session.displayItems || []).map((it) => [String(it.word || '').toLowerCase(), it]));
    const wordsMeta = session.isMath
      ? (session.quizQueue || []).slice(0, 8).map((pr) => ({
        word: pr.expr ? String(pr.expr).replace('?', pr.answerLabel || pr.answer) : String(pr.answerLabel || pr.answer || ''),
        emoji: '✅',
        th: ''
      })).filter((m) => m.word)
      : rawWords.slice(0, 8).map((w) => {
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
    let totalTicks = Math.max(isClassEnd ? 10 : 3, configuredSec);
    let remainingTicks = totalTicks;
    let paused = false;
    let fired = false;

    const trophyUrl = `${apiBase()}/assets/sprites/trophy-gold.png`;
    const unitWord = session.isMath ? 'ข้อ' : 'คำ';
    const unitLabel = session.isMath ? 'โจทย์ที่พิชิตได้' : 'คำศัพท์ที่พิชิตได้';
    const wordsHeading = session.isMath ? '🔢 คำตอบที่ทำได้ในด่านนี้:' : '📚 คำศัพท์ที่เรียนและตอบถูกในด่านนี้:';

    const card = document.createElement('div');
    card.className = 'game-complete-card';
    card.innerHTML = `
      <div class="gc-ribbon">
        <span class="gc-ribbon-pill">${isClassEnd ? '🎓 เรียนครบทุกบทแล้ว! · CLASS COMPLETE!' : '🎉 จบเกมแล้ว! · STAGE CLEAR!'}</span>
        <span class="gc-game-pill">${escHtml(session.gameEmoji || '🎮')} ${escHtml(session.gameName)}</span>
      </div>

      <div class="gc-hero">
        <div class="gc-trophy-wrap">
          <div class="gc-trophy-glow"></div>
          <div class="gc-trophy"><img class="gc-trophy-img" src="${trophyUrl}" alt="Trophy" onerror="this.replaceWith(document.createTextNode('🏆'))" /></div>
          <div class="gc-stars-row">${'⭐'.repeat(starRank)}${'☆'.repeat(3 - starRank)}</div>
        </div>
        <h3 class="gc-title">${rankTitle}</h3>
        <div class="gc-subtitle">ผ่านด่าน <b>${escHtml(session.gameName)}</b> ครบทุกข้อแล้ว มาดูสถิติความเก่งกันเลย!</div>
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
          <div class="gc-stat-val">${wordsMeta.length || Math.max(1, session.totalQuizRounds)} ${unitWord}</div>
          <div class="gc-stat-lbl">${unitLabel}</div>
        </div>
      </div>

      ${wordsMeta.length ? `
        <div class="gc-words-wrap">
          <div class="gc-words-heading">${wordsHeading}</div>
          <div class="gc-words">${wordsMeta.map((m) => `<span class="gc-word-chip"><span>${escHtml(m.emoji)}</span> <b>${escHtml(m.word)}</b>${m.th ? ` <small>(${escHtml(m.th)})</small>` : ''}</span>`).join('')}</div>
        </div>
      ` : ''}

      <div class="gc-next-banner">
        <div class="gc-next-info">
          <span class="gc-next-kicker">${isClassEnd ? 'วันนี้เรียนครบทุกกิจกรรมแล้ว' : 'ด่านต่อไปที่กำลังจะเล่น'}</span>
          <b class="gc-next-name">${next ? `${next.emoji} ${next.name}` : '🎓 จบคลาส'}</b>
        </div>
        <div class="gc-next-controls">
          ${autoEnabled ? `<button type="button" class="btn btn-ghost btn-xs" id="btn-gc-pause">⏸ ดูสถิติต่อ</button>` : ''}
          <button type="button" class="btn btn-gold btn-sm" id="btn-gc-next">${isClassEnd ? 'จบคลาส · ดูสรุปผล 🎓' : 'ไปด่านต่อไปเลย →'}</button>
        </div>
      </div>

      ${autoEnabled ? `
        <div class="gc-progress-wrap">
          <div class="gc-progress-track"><div class="gc-progress-fill" id="gc-progress-fill" style="width:100%"></div></div>
          <div class="gc-countdown" id="gc-countdown-lbl">⏳ กำลังเปิด${nextWord}ใน <b>${remainingTicks}</b> วินาที...</div>
        </div>
      ` : `
        <div class="gc-countdown" id="gc-countdown-lbl">👩‍🏫 ฟังคุณครูชมและรอคุณครูพาไป${nextWord}นะ!</div>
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
            ? '⏸ พักดูรางวัลอยู่ — กดปุ่มสีทองเมื่อพร้อมค่ะ'
            : `⏳ กำลังเปิด${nextWord}ใน <b>${remainingTicks}</b> วินาที...`;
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
          if (lbl) lbl.innerHTML = `🗣️ รอคุณครูพูดจบก่อน แล้วไป${nextWord}กันเลย...`;
          return;
        }
        remainingTicks -= 1;
        if (fill) fill.style.width = `${Math.max(0, Math.round((remainingTicks / totalTicks) * 100))}%`;
        if (remainingTicks <= 0) {
          triggerNextOnce();
        } else if (lbl) {
          lbl.innerHTML = `⏳ กำลังเปิด${nextWord}ใน <b>${remainingTicks}</b> วินาที...`;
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
  // ── MATH BOARD (all math skins) ───────────────────────────────────────────
  function mathChoiceName(c) {
    return c ? (c.label || (c.accept && c.accept[0]) || c.key) : '';
  }

  function logMathResult(q, correct) {
    const ex = session.extraState;
    if (!q || !q.id || !ex.logged || ex.logged[q.id]) return;
    ex.logged[q.id] = true;
    mathLog.push({ skillId: q.skillId, correct: Boolean(correct), wrongTries: ex.tries[q.id] || 0, hintsUsed: ex.hints[q.id] || 0 });
  }

  function mathLadderCue(q, n) {
    if (n <= 1) return 'Do NOT say the answer. Ask ONE small guiding question about the picture (count or look together), then let the child try again.';
    if (n === 2) return 'Do NOT say the answer. Call board_show_hint() now and say the hint in simple words.';
    return 'Call board_show_hint() again, then work it out TOGETHER step by step, and let the child tap or say the final answer themselves.';
  }

  function markMathCorrect(q, btn) {
    const ex = session.extraState;
    session.roundLocked = true;
    session.starsInGame += 1;
    logMathResult(q, true);
    ex.lastSolved = { prompt: q.prompt.th, answer: q.answerLabel, explain: q.explain ? q.explain.th : '' };
    if (btn) btn.classList.add('correct');
    const box = state.containerEl && state.containerEl.querySelector('.math-explain');
    if (box && q.explain) { box.textContent = `✅ ${q.explain.th}`; box.classList.remove('hidden'); }
    playSfx('correct');
    burstConfetti(26);
  }

  function markMathWrong(q, choice) {
    const ex = session.extraState;
    ex.tries[q.id] = (ex.tries[q.id] || 0) + 1;
    if (choice) {
      const list = ex.wrongKeys[q.id] || (ex.wrongKeys[q.id] = []);
      if (!list.includes(choice.key)) list.push(choice.key);
    }
    playSfx('try');
    return ex.tries[q.id];
  }

  function checkMathAnswer(spoken) {
    if (!session.isMath) return { ok: false, error: 'This board is not a math board.' };
    if (session.phase === 'completed') return { ok: true, gameCompleted: true, board: getBoardState() };
    if (session.roundLocked) {
      return { ok: true, alreadyAnswered: true, note: 'The child already tapped the right answer — the board is moving on by itself. Just praise them.', board: getBoardState() };
    }
    const q = getActiveQuizItem();
    if (!q) return { ok: false, error: 'No active problem', board: getBoardState() };
    const speech = window.BrightSpeakMathSpeech;
    const res = speech ? speech.checkSpoken(q, spoken) : { verdict: 'unclear', heard: String(spoken || '') };
    if (res.verdict === 'correct') {
      const btn = state.containerEl && state.containerEl.querySelector(`.math-choice[data-key="${CSS.escape(q.answer)}"]`);
      markMathCorrect(q, btn);
      session.correctInGame += 1;
      session.attemptsInGame += 1;
      const solved = session.extraState.lastSolved;
      const adv = advanceRound({ notifyTeacher: false });
      return {
        ok: true, correct: true, heard: res.heard, awardedStar: true, markedWord: q.answerLabel, solved, ...adv,
        instruction: adv.gameCompleted
          ? 'Correct! That was the last problem — celebrate warmly.'
          : 'Correct! Praise in one short sentence, explain the solution in one sentence (see "solved"), then read the NEW problem in [BOARD_STATE].'
      };
    }
    if (res.verdict === 'wrong') {
      const choice = res.choiceKey ? q.choices.find((c) => c.key === res.choiceKey) : null;
      const n = markMathWrong(q, choice);
      session.attemptsInGame += 1;
      drawCurrentState();
      return { ok: true, correct: false, heard: res.heard, wrongTries: n, instruction: mathLadderCue(q, n), board: getBoardState() };
    }
    return {
      ok: true, correct: false, unclear: true, heard: res.heard,
      instruction: 'No clear answer was heard. Ask the child to say just the answer again, or to tap it on the board. Do NOT say the answer.',
      board: getBoardState()
    };
  }

  function showMathHint() {
    if (!session.isMath || session.phase !== 'quiz') return { ok: false, error: 'No math problem on the board.' };
    const q = getActiveQuizItem();
    if (!q) return { ok: false, error: 'No active problem' };
    const ex = session.extraState;
    const total = (q.hints || []).length;
    ex.hints[q.id] = Math.min((ex.hints[q.id] || 0) + 1, total + 1);
    const lvl = ex.hints[q.id];
    drawCurrentState();
    if (lvl > total) {
      return {
        ok: true, level: lvl, noMoreHints: true,
        walkthrough: q.explain ? q.explain.th : '',
        instruction: 'All hints are shown. Walk through the solution TOGETHER step by step, but let the child say or tap the final answer.',
        board: getBoardState()
      };
    }
    return { ok: true, level: lvl, hint: q.hints[lvl - 1].th, hintEn: q.hints[lvl - 1].en, moreHints: lvl < total, board: getBoardState() };
  }

  // ── GAME STUDIO v3 HELPERS: THEMED FULL-BLEED WORLDS & BESPOKE SVG PROPS ──
  const MATH_WORLD_MAP = {
    'math-count-garden':    { world: 'gs-world-honey',    dark: false },
    'math-more-less':       { world: 'gs-world-lagoon',   dark: false },
    'math-pattern-train':   { world: 'gs-world-train',    dark: false },
    'math-shape-safari':    { world: 'gs-world-safari',   dark: false },
    'math-ten-frame':       { world: 'gs-world-bakery',   dark: false },
    'math-story-sums':      { world: 'gs-world-storybook',dark: false },
    'math-block-builder':   { world: 'gs-world-space',    dark: true  },
    'math-array-garden':    { world: 'gs-world-honey',    dark: false },
    'math-pizza-fractions': { world: 'gs-world-pizza',    dark: false },
    'math-clock':           { world: 'gs-world-space',    dark: true  },
    'math-baht-shop':       { world: 'gs-world-shop',     dark: false },
    'math-measure-lab':     { world: 'gs-world-shop',     dark: false },
    'math-graph-detective': { world: 'gs-world-detective',dark: false },
    'math-rocket-sprint':   { world: 'gs-world-space',    dark: true  }
  };

  function createStage(worldCls, extraCls = '', dark = false) {
    const el = document.createElement('div');
    el.className = `gs-stage ${worldCls}${dark ? ' gs-dark' : ''}${extraCls ? ` ${extraCls}` : ''}`;
    return el;
  }

  const BALLOON_STRING_SVG = `<svg class="gs-balloon-string" viewBox="0 0 24 38" aria-hidden="true"><path d="M12 0 Q18 10 10 19 T14 38" fill="none" stroke="rgba(71,85,105,0.75)" stroke-width="2.4" stroke-linecap="round"/></svg>`;

  const TRAIN_ENGINE_SVG = `<svg width="78" height="62" viewBox="0 0 78 62" aria-hidden="true" style="flex-shrink:0;filter:drop-shadow(0 5px 8px rgba(15,23,42,.22))">
    <rect x="6" y="10" width="12" height="16" rx="3" fill="#475569" stroke="#1e293b" stroke-width="2"/>
    <ellipse cx="12" cy="7" rx="8" ry="4" fill="#e2e8f0"/>
    <rect x="10" y="22" width="38" height="24" rx="7" fill="#ef4444" stroke="#991b1b" stroke-width="2.5"/>
    <rect x="42" y="10" width="28" height="36" rx="6" fill="#f59e0b" stroke="#92400e" stroke-width="2.5"/>
    <rect x="48" y="16" width="16" height="13" rx="3" fill="#bae6fd" stroke="#0369a1" stroke-width="2"/>
    <rect x="38" y="6" width="36" height="6" rx="3" fill="#b91c1c"/>
    <polygon points="4,46 12,34 12,46" fill="#64748b"/>
    <circle cx="22" cy="49" r="9" fill="#1e293b" stroke="#fbbf24" stroke-width="3"/>
    <circle cx="54" cy="49" r="10" fill="#1e293b" stroke="#fbbf24" stroke-width="3"/>
  </svg>`;

  function buildWheelSvg(missions) {
    let items = (missions && missions.length ? missions : [
      { emoji: '🦁', label: 'Roar!' }, { emoji: '💃', label: 'Dance!' },
      { emoji: '🎤', label: 'Sing!' }, { emoji: '👏', label: 'Clap!' },
      { emoji: '🚀', label: 'Jump!' }, { emoji: '🌟', label: 'Wave!' }
    ]).slice(0, 8);
    if (items.length <= 3) items = items.concat(items);
    const n = items.length;
    const colors = ['#f59e0b', '#3b82f6', '#10b981', '#ec4899', '#6366f1', '#ef4444', '#14b8a6', '#f97316'];
    const cx = 160; const cy = 160; const r = 148;
    let wedges = '';
    for (let i = 0; i < n; i += 1) {
      const a0 = (i / n) * 2 * Math.PI - Math.PI / 2;
      const a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2;
      const mid = (a0 + a1) / 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const x0 = (cx + r * Math.cos(a0)).toFixed(1);
      const y0 = (cy + r * Math.sin(a0)).toFixed(1);
      const x1 = (cx + r * Math.cos(a1)).toFixed(1);
      const y1 = (cy + r * Math.sin(a1)).toFixed(1);
      wedges += `<path d="M${cx} ${cy} L${x0} ${y0} A${r} ${r} 0 ${large} 1 ${x1} ${y1} Z" fill="${colors[i % colors.length]}" stroke="#ffffff" stroke-width="3"/>`;
      const ex = (cx + r * 0.68 * Math.cos(mid)).toFixed(1);
      const ey = (cy + r * 0.68 * Math.sin(mid) + 8).toFixed(1);
      wedges += `<text x="${ex}" y="${ey}" text-anchor="middle" font-size="28">${escHtml(items[i].emoji || '✨')}</text>`;
      const pegX = (cx + (r - 6) * Math.cos(a0)).toFixed(1);
      const pegY = (cy + (r - 6) * Math.sin(a0)).toFixed(1);
      wedges += `<circle cx="${pegX}" cy="${pegY}" r="5" fill="#fef08a" stroke="#92400e" stroke-width="2"/>`;
    }
    return `<svg viewBox="0 0 320 320" width="100%" height="100%" aria-hidden="true">
      ${wedges}
      <circle cx="${cx}" cy="${cy}" r="34" fill="#fffbeb" stroke="#f59e0b" stroke-width="6"/>
      <text x="${cx}" y="${cy + 11}" text-anchor="middle" font-size="28">🎡</text>
    </svg>`;
  }

  const GIFT_PALETTE = [
    'linear-gradient(145deg, #ef4444, #b91c1c)',
    'linear-gradient(145deg, #3b82f6, #1d4ed8)',
    'linear-gradient(145deg, #10b981, #047857)',
    'linear-gradient(145deg, #8b5cf6, #5b21b6)',
    'linear-gradient(145deg, #f97316, #c2410c)',
    'linear-gradient(145deg, #ec4899, #be185d)',
    'linear-gradient(145deg, #06b6d4, #0e7490)',
    'linear-gradient(145deg, #6366f1, #3730a3)',
    'linear-gradient(145deg, #eab308, #a16207)'
  ];

  function renderMathBoard(container, gameDef, payload) {
    const MV = window.BrightSpeakMathVisuals;
    const q = getActiveQuizItem();
    if (!q || !MV) { enterCompletedPhase(true); return; }
    const ex = session.extraState;
    const lang = payload.lang || 'th';
    const wrongKeys = ex.wrongKeys[q.id] || [];
    const hintsShown = ex.hints[q.id] || 0;
    const cur = session.quizIndex + 1;
    const tot = Math.max(1, session.totalQuizRounds);
    const promptTxt = lang === 'en' ? q.prompt.en : q.prompt.th;
    state.currentSnapshot.visibleItems = q.choices.filter((c) => !wrongKeys.includes(c.key)).map((c) => ({ word: mathChoiceName(c) }));
    state.currentSnapshot.currentTarget = { word: q.answerLabel, clue: promptTxt };
    setPrompt(`${gameDef.emoji} ข้อ ${cur}/${tot}: ${promptTxt}`);

    const theme = MATH_WORLD_MAP[gameDef.id] || { world: 'gs-world-honey', dark: false };
    const wrap = createStage(theme.world, 'gs-math-stage', theme.dark);
    wrap.appendChild(buildPhaseBar({ leftText: `${gameDef.emoji} ${escHtml(payload.levelCode || '')} · ข้อ ${cur}/${tot}`, pct: (session.quizIndex / tot) * 100 }));

    const card = document.createElement('div');
    card.className = 'gs-math-qcard';
    card.innerHTML = `
      <div class="math-q-text">${escHtml(promptTxt)}</div>
      ${lang === 'bilingual' && q.prompt.en ? `<div class="math-q-sub">${escHtml(q.prompt.en)}</div>` : ''}
      ${q.expr ? `<div class="math-expr">${escHtml(q.expr)}</div>${payload.showThaiNumerals && /\d/.test(q.expr) ? `<div class="math-expr-th">${escHtml(MV.toThai(q.expr))}</div>` : ''}` : ''}
    `;
    wrap.appendChild(card);

    const vis = document.createElement('div');
    vis.className = 'gs-math-visual-arena';
    if (q.visual) {
      vis.innerHTML = MV.render(q.visual, { gameId: gameDef.id });
      const counted = ex.counted[q.id] || (ex.counted[q.id] = []);
      vis.querySelectorAll('.mv-count-btn').forEach((b) => {
        const idx = Number(b.dataset.countIdx);
        const pos = counted.indexOf(idx);
        if (pos >= 0) { b.classList.add('counted'); b.querySelector('.mv-count-num').textContent = String(pos + 1); }
        b.onclick = () => {
          if (counted.includes(idx)) return;
          counted.push(idx);
          b.classList.add('counted');
          b.querySelector('.mv-count-num').textContent = String(counted.length);
          playSfx('tap');
        };
      });
    } else {
      // Visual hero medallion for mental-math sprint questions so center arena stays rich!
      vis.innerHTML = `<div class="mv-hero-em">${escHtml(gameDef.emoji || '🚀')}</div><div class="mv-legend" style="font-size:1rem;font-weight:800">คิดให้ไว แล้วแตะคำตอบที่ถูกต้องด้านล่างเลย!</div>`;
    }
    wrap.appendChild(vis);

    if (hintsShown > 0) {
      const hint = q.hints[Math.min(hintsShown, q.hints.length) - 1];
      const hb = document.createElement('div');
      hb.className = 'math-hint';
      hb.textContent = hintsShown > q.hints.length ? '🤝 มาคิดด้วยกันทีละขั้นนะ' : `💡 ${lang === 'en' ? hint.en : hint.th}`;
      wrap.appendChild(hb);
    }

    const grid = document.createElement('div');
    grid.className = `gs-math-choices math-choices n${q.choices.length}`;
    q.choices.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-card math-choice';
      btn.dataset.key = c.key;
      btn.dataset.word = mathChoiceName(c);
      btn.innerHTML = MV.choiceHtml(c, { thaiNumerals: payload.showThaiNumerals });
      if (wrongKeys.includes(c.key)) { btn.disabled = true; btn.classList.add('wrong'); }
      btn.onclick = () => {
        if (session.roundLocked || btn.disabled) return;
        if (c.key === q.answer) {
          markMathCorrect(q, btn);
          emit({ gameId: gameDef.id, action: 'math_answer', chosen: mathChoiceName(c), expected: q.answerLabel, correct: true });
          return;
        }
        const n = markMathWrong(q, c);
        btn.disabled = true;
        btn.classList.add('wrong');
        state.currentSnapshot.visibleItems = q.choices.filter((x) => !(ex.wrongKeys[q.id] || []).includes(x.key)).map((x) => ({ word: mathChoiceName(x) }));
        emit({
          gameId: gameDef.id, action: 'math_answer', chosen: mathChoiceName(c), expected: q.answerLabel, correct: false,
          teacherCueText: `[MATH_TRY_AGAIN] The child tapped "${mathChoiceName(c)}" — not right (wrong try ${n}). ${mathLadderCue(q, n)}`
        });
      };
      grid.appendChild(btn);
    });
    wrap.appendChild(grid);

    const explain = document.createElement('div');
    explain.className = 'math-explain hidden';
    wrap.appendChild(explain);
    container.appendChild(wrap);
  }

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

    if (session.isMath) {
      renderMathBoard(container, gameDef, payload);
      return;
    }

    // ── 1. EXPLORER I-SPY ADVENTURE (2-PHASE: LEARN ONCE -> SHUFFLED RANDOM QUIZ!) ──
    if (gameDef.id === 'safari-ispy') {
      const items = session.displayItems;
      if (!items.length) { enterCompletedPhase(true); return; }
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

      const wrap = createStage('gs-world-safari', 'gs-safari');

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
      stage.className = `gs-card-grid ${items.length <= 4 ? 'gs-cols-2' : 'gs-cols-3'} ${isLearn ? 'learn-mode' : 'quiz-mode'}`;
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
              later(() => transitionToRandomQuiz(true), 650);
            } else {
              later(() => {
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
            later(() => { btn.classList.remove('shake-miss'); drawCurrentState(); }, 460);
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
      if (!items.length) { enterCompletedPhase(true); return; }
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

      const wrap = createStage('gs-world-bakery', 'gs-bakery');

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
          rightButtons: [{ label: '🔀 สุ่มเมนูอื่น', className: 'btn btn-ghost btn-xs', onClick: () => {
            const r = setTarget('random');
            if (r.ok && r.target) {
              emit({
                gameId: gameDef.id, action: 'shuffle_target', chosen: r.target, expected: r.target,
                correct: true, noScore: true, stayRound: true,
                teacherCueText: `The child shuffled the menu! The NEW food target is "${r.target}"${r.thai ? ` (${r.thai})` : ''}. Ask the child to feed ${mascot.name} the "${r.target}" in 1 short fun sentence!`
              });
            }
          } }]
        }));
      }

      const heroRow = document.createElement('div');
      heroRow.className = 'mascot-hero-row';
      const bobo = document.createElement('div');
      bobo.className = 'bobo-dragon';
      const mSprite = mascotSpriteUrl(mascot);
      const renderMascotFace = (moodEmoji, labelHtml) => {
        if (mSprite) {
          const badge = moodEmoji ? `<span class="mascot-mood-badge">${moodEmoji}</span>` : '';
          return `<div class="mascot-sprite-wrap"><img class="mascot-sprite-img" src="${mSprite}" alt="${escHtml(mascot.thaiName)}" onerror="this.replaceWith(document.createTextNode('${escHtml(mascot.emoji)}'))" />${badge}</div><div class="mascot-nm">${labelHtml}</div>`;
        }
        return `<div class="mascot-em">${moodEmoji || mascot.emoji}</div><div class="mascot-nm">${labelHtml}</div>`;
      };
      bobo.innerHTML = renderMascotFace('', escHtml(mascot.thaiName));
      const order = document.createElement('div');
      order.className = 'bobo-order';
      order.innerHTML = isLearn
        ? `<div class="order-en">🎓 พูดตามครูนะ: <b>${target.emoji} ${target.word}</b></div>${target.th ? `<div class="order-th">🇹🇭 แปลว่า <b>${target.th}</b></div>` : ''}`
        : `<div class="order-en">🍽️ "${target.phrase}"</div>${session.showHintForCurrent && target.th ? `<div class="order-th">💡 คำใบ้: อยากกิน <b>${target.th}</b> จังเลย!</div>` : '<div class="order-th">ลองฟังแล้วแตะอาหารที่ถูกต้องให้ถูกใจน้องนะ!</div>'}`;
      heroRow.append(bobo, order);

      const grid = document.createElement('div');
      grid.className = 'food-grid';
      if (items.length <= 4) grid.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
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
              later(() => transitionToRandomQuiz(true), 650);
            } else {
              later(() => {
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
            ? renderMascotFace('💖', '<span style="color:#047857">Yummy! อร่อยมาก!</span>')
            : renderMascotFace('😅', '<span style="color:#b91c1c">ลองอันอื่นดูนะ!</span>');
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
            later(() => { card.classList.remove('shake-miss'); drawCurrentState(); }, 500);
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
      if (!toys.length || !zones.length) { enterCompletedPhase(true); return; }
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

      const wrap = createStage('gs-world-treehouse', 'gs-room');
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
          if (session.roundLocked) return;
          if (isLearn) {
            session.roundLocked = true;
            session.taughtWords.add(wKey);
            session.lastTaughtWord = t.word;
            playSfx('correct');
            const nextL = getActiveLearnItem();
            if (!nextL) later(() => transitionToRandomQuiz(true), 500);
            else {
              later(() => {
                drawCurrentState();
                emit({
                  gameId: gameDef.id, action: 'learn_word', chosen: t.word, expected: t.word,
                  correct: true, noScore: true, stayRound: true,
                  teacherCueText: `Nice! Child learned "${t.word}". Now introduce "${nextL.word}" (${nextL.th || ''}) in 1 short sentence!`
                });
              }, 350);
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
      if (session.quizIndex >= totQ) { enterCompletedPhase(true); return; }
      const nextPick = missions[session.quizIndex] || missions[0];
      const reveal = getRoundReveal();
      state.currentSnapshot.visibleItems = missions.map((m) => ({ word: m.label, emoji: m.emoji }));
      state.currentSnapshot.currentTarget = reveal
        ? { word: reveal.label, clue: 'Mission revealed — do it together now!' }
        : { word: 'Spin the wheel', clue: 'Wait for the child to tap SPIN' };
      setPrompt(reveal
        ? `🎡 ภารกิจ (${curQ}/${totQ}): ${reveal.label} — ทำกับคุณครูเลย!`
        : `🎡 หมุนวงล้อ (${curQ}/${totQ}): แตะ SPIN แล้วทำภารกิจกับคุณครู!`);
      const wrap = createStage('gs-world-carnival');
      wrap.appendChild(buildPhaseBar({ leftText: `🎡 วงล้อภารกิจ (รอบที่ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const layout = document.createElement('div');
      layout.className = 'gs-wheel-layout';
      const mount = document.createElement('div');
      mount.className = 'gs-wheel-mount';
      const pointer = document.createElement('div');
      pointer.className = 'gs-wheel-pointer';
      const disc = document.createElement('div');
      disc.className = 'gs-wheel-svg-wrap';
      disc.style.transform = `rotate(${state.wheelAngle}deg)`;
      disc.innerHTML = buildWheelSvg(missions);
      mount.append(pointer, disc);

      const panel = document.createElement('div');
      panel.className = 'gs-wheel-panel';
      if (reveal) {
        panel.innerHTML = `<div class="gs-wheel-mission-em">${reveal.emoji}</div><div class="gs-wheel-mission-txt">${escHtml(reveal.label)}</div>`;
        panel.appendChild(buildContinueButton('✅ ทำภารกิจแล้ว · หมุนต่อ →'));
        layout.append(mount, panel);
        wrap.appendChild(layout);
        container.appendChild(wrap);
        return;
      }
      panel.innerHTML = '<div class="gs-wheel-mission-em">🎪</div><div class="gs-wheel-mission-txt">แตะปุ่มหมุนวงล้อ เพื่อสุ่มภารกิจพูดภาษาอังกฤษสนุกๆ!</div>';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gs-big-btn';
      btn.textContent = '🎡 SPIN THE WHEEL!';
      btn.onclick = () => {
        if (btn.disabled) return;
        btn.disabled = true;
        const pick = nextPick || missions[Math.floor(Math.random() * missions.length)];
        state.wheelAngle += 720 + Math.floor(Math.random() * 360);
        disc.style.transform = `rotate(${state.wheelAngle}deg)`;
        playSfx('shuffle');
        const roundAtSpin = session.quizIndex;
        later(() => {
          if (session.gameId !== 'magic-wheel' || session.quizIndex !== roundAtSpin || session.phase === 'completed') return;
          setRoundReveal({ label: pick.label, emoji: pick.emoji });
          burstConfetti(18);
          playSfx('correct');
          drawCurrentState();
          emit({
            gameId: gameDef.id, action: 'wheel_mission', chosen: pick.label, expected: pick.label, correct: true, isMilestone: true, stayRound: true,
            teacherCueText: `The wheel landed on the mission "${pick.label}". Do this mission together with the child in 1-2 tiny turns (model it first, then let them try). When they have done it, call board_mark_spoken_correct() to go to the next spin.`
          });
        }, 1050);
      };
      panel.appendChild(btn);
      layout.append(mount, panel);
      wrap.appendChild(layout);
      container.appendChild(wrap);
      return;
    }

    // ── 5. CHOOSE-YOUR-OWN STORYBOOK (FINITE CHAPTERS!) ─────────────────────
    if (gameDef.id === 'choose-story') {
      const ch = getActiveQuizItem();
      if (!ch) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      const reveal = getRoundReveal();
      state.currentSnapshot.visibleItems = (ch.choices || []).map((c) => ({ word: c.label, emoji: c.emoji }));
      state.currentSnapshot.currentTarget = reveal
        ? { word: reveal.label, clue: `Outcome shown: ${reveal.outcome}` }
        : { word: ch.prompt, clue: ch.scene };
      setPrompt(`📖 นิทานเลือกทาง (${curQ}/${totQ}): ${ch.prompt}`);
      const wrap = createStage('gs-world-storybook');
      wrap.appendChild(buildPhaseBar({ leftText: `📖 นิทานผจญภัย (ตอนที่ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const box = document.createElement('div');
      box.className = 'gs-banner';
      if (reveal) {
        box.innerHTML = `<div style="font-size:1.35rem;font-weight:900;color:#047857">${reveal.emoji} ${reveal.outcome}</div><div class="muted mt-xs">เล่าให้คุณครูฟังหน่อย ว่าเกิดอะไรขึ้น?</div>`;
        const arena = document.createElement('div');
        arena.className = 'gs-arena-center';
        arena.append(box, buildContinueButton(curQ >= totQ ? '📖 จบนิทาน →' : '📖 ไปตอนต่อไป →'));
        wrap.appendChild(arena);
        container.appendChild(wrap);
        return;
      }
      box.innerHTML = `<div style="font-size:1.25rem;font-weight:900;color:#1e1b4b">📖 ${ch.scene}</div><div style="color:#475569;margin-top:4px;font-size:.98rem">${ch.prompt}</div>`;
      const grid = document.createElement('div');
      grid.className = `gs-card-grid ${ch.choices.length === 2 ? 'gs-cols-2' : 'gs-cols-3'}`;
      ch.choices.forEach((c) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'choice-card';
        card.dataset.word = c.label;
        card.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${c.label}</span>`;
        card.onclick = () => {
          if (getRoundReveal()) return;
          setRoundReveal({ label: c.label, emoji: c.emoji, outcome: c.outcome });
          playSfx('correct');
          burstConfetti();
          drawCurrentState();
          emit({
            gameId: gameDef.id, action: 'story_choice', chosen: c.label, expected: c.label, correct: true, stayRound: true,
            teacherCueText: `The child chose "${c.label}". The story outcome on screen: "${c.outcome}". React with delight, ask ONE tiny question about it, then call board_next_round() for the next chapter.`
          });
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
      if (!items.length) { enterCompletedPhase(true); return; }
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

      const wrap = createStage('gs-world-sky-meadow');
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
          rightButtons: [{ label: '🔀 สุ่มคำใหม่', className: 'btn btn-ghost btn-xs', onClick: () => {
            const r = setTarget('random');
            if (r.ok && r.target) {
              emit({
                gameId: gameDef.id, action: 'shuffle_target', chosen: r.target, expected: r.target,
                correct: true, noScore: true, stayRound: true,
                teacherCueText: `The child shuffled to a new balloon! The NEW target balloon is "${r.target}"${r.thai ? ` (${r.thai})` : ''}. Ask them to pop "${r.target}" in 1 short fun sentence!`
              });
            }
          } }]
        }));
      }

      const grid = document.createElement('div');
      grid.className = 'gs-balloon-sky';
      const defaultBalloonColors = ['#f43f5e', '#8b5cf6', '#0ea5e9', '#ec4899', '#10b981', '#f97316'];
      items.forEach((b, bIdx) => {
        const wKey = b.word.toLowerCase();
        const isPopped = !isLearn && session.completedWords.has(wKey) && b.id !== target.id;
        const isTaught = session.taughtWords.has(wKey);
        const isActiveLearn = isLearn && target.id === b.id;
        const holder = document.createElement('div');
        holder.className = `gs-balloon-wrap${isPopped ? ' is-popped' : ''}`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `gs-balloon-btn balloon-btn${isActiveLearn ? ' teacher-circle-item' : ''}${isPopped ? ' popped' : ''}${(isLearn && isTaught) ? ' learned-card' : ''}`;
        btn.dataset.word = b.word;
        if (isPopped) btn.disabled = true;
        btn.style.background = b.color || defaultBalloonColors[bIdx % defaultBalloonColors.length];
        btn.innerHTML = `${isActiveLearn ? '<span class="teacher-circle-ring" aria-hidden="true"></span>' : ''}<span class="em">${b.emoji}</span><span class="wd">${b.word}</span>${(isLearn || session.showHintForCurrent) && b.th ? `<span class="th-pill">${b.th}</span>` : ''}`;
        btn.onclick = () => {
          if (session.roundLocked || isPopped) return;
          if (isLearn) {
            session.roundLocked = true;
            session.taughtWords.add(wKey);
            session.lastTaughtWord = b.word;
            session.customTarget = null;
            playSfx('correct');
            const nextL = getActiveLearnItem();
            if (!nextL) later(() => transitionToRandomQuiz(true), 500);
            else {
              later(() => {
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
            holder.classList.add('is-popped');
            btn.disabled = true;
            playSfx('correct');
            burstConfetti(24);
          } else {
            session.showHintForCurrent = true;
            btn.classList.add('shake-miss');
            playSfx('try');
            later(() => { btn.classList.remove('shake-miss'); drawCurrentState(); }, 460);
          }
          emit({ gameId: gameDef.id, action: 'pop_balloon', chosen: b.word, expected: target.word, correct });
        };
        holder.appendChild(btn);
        holder.insertAdjacentHTML('beforeend', BALLOON_STRING_SVG);
        grid.appendChild(holder);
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
      const bankItems = fisherYates(puz.answer.map((w, i) => ({ id: i, word: w })));
      const placed = [];
      const bankBtns = new Map();
      state.currentSnapshot.visibleItems = puz.answer.map((w) => ({ word: w, emoji: puz.emoji }));
      state.currentSnapshot.currentTarget = { word: puz.answer.join(' '), clue: `Build the ${puz.emoji} sentence` };
      setPrompt(`🚂 ต่อประโยค (${curQ}/${totQ}): แตะคำเรียงให้เป็นประโยค ${puz.emoji}!`);
      const wrap = createStage('gs-world-train');
      wrap.appendChild(buildPhaseBar({ leftText: `🚂 รถไฟต่อประโยค (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const arena = document.createElement('div');
      arena.className = 'gs-train-arena';
      const cluePill = document.createElement('div');
      cluePill.className = 'gs-train-clue-pill';
      cluePill.innerHTML = `<span class="em">${puz.emoji || '🚂'}</span><span class="txt">แตะคำด้านล่าง เพื่อต่อขบวนรถไฟประโยค (${puz.answer.length} ตู้)</span>`;

      const railScene = document.createElement('div');
      railScene.className = 'gs-railway-scene';
      const track = document.createElement('div');
      track.className = 'gs-railway-cars';
      const rails = document.createElement('div');
      rails.className = 'gs-railway-rails';
      railScene.append(track, rails);

      const dock = document.createElement('div');
      dock.className = 'gs-dock';
      const syncBankDisabled = () => {
        const usedIds = new Set(placed.map((p) => p.id));
        bankBtns.forEach((btn, id) => { btn.disabled = usedIds.has(id); });
      };
      const redraw = () => {
        state.trainWords = placed.map((p) => p.word);
        track.innerHTML = TRAIN_ENGINE_SVG;
        placed.forEach((item, idx) => {
          const c = document.createElement('button');
          c.type = 'button';
          c.className = 'gs-wagon';
          c.textContent = item.word;
          c.onclick = () => {
            if (session.roundLocked) return;
            placed.splice(idx, 1);
            redraw();
          };
          track.appendChild(c);
        });
        for (let g = placed.length; g < puz.answer.length; g += 1) {
          const gh = document.createElement('div');
          gh.className = 'gs-wagon-ghost';
          gh.textContent = `#${g + 1}`;
          track.appendChild(gh);
        }
        syncBankDisabled();
        if (placed.length === puz.answer.length) {
          const built = placed.map((p) => p.word).join(' ');
          const expected = puz.answer.join(' ');
          const correct = built === expected;
          session.roundLocked = true;
          if (correct) {
            session.starsInGame += 1;
            playSfx('correct');
            burstConfetti();
          } else {
            playSfx('try');
            railScene.classList.add('shake-miss');
            later(() => {
              railScene.classList.remove('shake-miss');
              placed.length = 0;
              session.roundLocked = false;
              redraw();
            }, 900);
          }
          emit({ gameId: gameDef.id, action: 'build_sentence', chosen: built, expected, correct, isMilestone: correct });
        }
      };
      bankItems.forEach((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gs-word-tile';
        b.dataset.word = item.word;
        b.textContent = item.word;
        b.onclick = () => {
          if (session.roundLocked || b.disabled) return;
          placed.push(item);
          playSfx('tap');
          redraw();
        };
        bankBtns.set(item.id, b);
        dock.appendChild(b);
      });
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-ghost btn-sm';
      resetBtn.textContent = '↺ เรียงใหม่';
      resetBtn.onclick = () => {
        if (session.roundLocked) return;
        placed.length = 0;
        redraw();
      };
      dock.appendChild(resetBtn);
      redraw();
      arena.append(cluePill, railScene, dock);
      wrap.appendChild(arena);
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
      const wrap = createStage('gs-world-detective');
      wrap.appendChild(buildPhaseBar({ leftText: `🔎 โฟนิกส์ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const badge = document.createElement('div');
      badge.className = 'gs-banner';
      badge.style.fontSize = '1.4rem';
      badge.innerHTML = `🔎 Sound Clue: <span style="color:#4f46e5">${escHtml(r.sound)}</span>`;
      const grid = document.createElement('div');
      grid.className = 'gs-card-grid gs-cols-3';
      r.options.forEach((o) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'choice-card';
        card.dataset.word = o.word;
        card.innerHTML = `<span class="em">${o.emoji}</span><span class="wd">${escHtml(o.word)}</span>${o.th ? `<span class="th-sub">${escHtml(o.th)}</span>` : ''}`;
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
      const reveal = getRoundReveal() || { props: [] };
      const used = reveal.props;
      const sceneDone = used.length >= ROLEPLAY_PROPS_PER_SCENE;
      state.currentSnapshot.visibleItems = sc.props.map((pr) => ({ word: pr, emoji: sc.emoji }));
      state.currentSnapshot.currentTarget = { word: sc.title, clue: sc.starter };
      state.currentSnapshot.progressNote = `Scene ${curQ}/${totQ}: child picked ${used.length}/${ROLEPLAY_PROPS_PER_SCENE} props${used.length ? ` (${used.join(', ')})` : ''}.`;
      setPrompt(`${sc.emoji} ${sc.title} (${curQ}/${totQ}) — แสดงบทบาทสมมติกับคุณครู!`);
      const wrap = createStage('gs-world-theater', '', true);
      wrap.appendChild(buildPhaseBar({ leftText: `🎭 บทบาทสมมติ (ฉากที่ ${curQ}/${totQ} · เลือกแล้ว ${used.length}/${ROLEPLAY_PROPS_PER_SCENE})`, pct: ((session.quizIndex + used.length / ROLEPLAY_PROPS_PER_SCENE) / totQ) * 100 }));
      const stage = document.createElement('div');
      stage.className = 'gs-banner';
      stage.innerHTML = `
        <div style="font-size:1.35rem;font-weight:900">${sc.emoji} ${sc.title}</div>
        <div class="row center gap-sm mt-xs">
          <span class="status-chip">👩‍🏫 Teacher: ${sc.teacherRole}</span>
          <span class="status-chip completed">🧒 You: ${sc.studentRole}</span>
        </div>
        <p class="mt-xs" style="font-weight:700;color:#4338ca;font-size:1.05rem">"${sc.starter}"</p>
      `;
      const grid = document.createElement('div');
      grid.className = `gs-card-grid ${sc.props.length <= 4 ? 'gs-cols-2' : 'gs-cols-3'}`;
      sc.props.forEach((prop) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const picked = used.includes(prop);
        btn.className = `choice-card${picked ? ' found-bus' : ''}`;
        if (picked) btn.style.background = '#d1fae5';
        btn.disabled = picked || sceneDone;
        btn.dataset.word = prop;
        const parts = String(prop).trim().split(/\s+/);
        const leadEm = parts.length > 1 ? parts[0] : sc.emoji;
        const labelTxt = parts.length > 1 ? parts.slice(1).join(' ') : prop;
        btn.innerHTML = `<span class="em">${escHtml(leadEm)}</span><span class="wd">${escHtml(labelTxt)}</span><span class="th-sub">${picked ? '✓ สั่งแล้ว!' : '🎭 แตะแล้วพูดเลย!'}</span>`;
        btn.onclick = () => {
          if (btn.disabled) return;
          const nextUsed = used.concat(prop);
          setRoundReveal({ props: nextUsed });
          playSfx('correct');
          burstConfetti(14);
          drawCurrentState();
          const done = nextUsed.length >= ROLEPLAY_PROPS_PER_SCENE;
          emit({
            gameId: gameDef.id, action: 'roleplay_prop', chosen: `I choose ${prop}, please!`, expected: prop, correct: true, stayRound: true,
            teacherCueText: done
              ? `The child chose "${prop}" — that completes this scene. Stay in your role and react in 1 short sentence, then call board_next_round() to go to the next scene.`
              : `In the role-play the child chose "${prop}". Stay in your role (${sc.teacherRole}): help them say "I want ${prop}, please!" and react in 1 short sentence.`
          });
        };
        grid.appendChild(btn);
      });
      wrap.append(stage, grid);
      if (sceneDone) wrap.appendChild(buildContinueButton(curQ >= totQ ? '🎭 จบบทบาทสมมติ →' : '🎭 ไปฉากต่อไป →'));
      container.appendChild(wrap);
      return;
    }

    // ── 10. MONSTER BOSS BATTLE (3-HP STAR BEAM SHOWDOWN!) ──────────────────
    if (gameDef.id === 'boss-quiz') {
      const q = getActiveQuizItem();
      if (!q) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      const boss = payload.boss || { name: 'Giggle Slime', thaiName: 'บอสสไลม์จอมกวน', emoji: '👾', maxHp: totQ };
      const hpLeft = Math.max(1, totQ - session.quizIndex);
      const heartsHtml = Array.from({ length: totQ }, (_, idx) => (idx < hpLeft ? '❤️' : '🖤')).join('');
      state.currentSnapshot.visibleItems = q.options.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: q.answer, clue: q.q };
      setPrompt(`👾 ศึกตีบอส (${curQ}/${totQ}): ${q.q}`);
      const wrap = createStage('gs-world-treasure', '', true);
      wrap.appendChild(buildPhaseBar({ leftText: `👾 ศึกตีบอสมอนสเตอร์ · พลังบอสเหลือ ${hpLeft}/${totQ} ❤️`, pct: (session.quizIndex / totQ) * 100 }));
      const bossCard = document.createElement('div');
      bossCard.className = 'gs-boss-banner';
      bossCard.innerHTML = `
        <div class="gs-boss-avatar">${boss.emoji}</div>
        <div class="gs-boss-info">
          <div class="gs-boss-hp-row">
            <span class="gs-boss-name">${escHtml(boss.name)} (${escHtml(boss.thaiName)})</span>
            <span class="gs-boss-hearts" aria-label="HP ${hpLeft}/${totQ}">${heartsHtml}</span>
          </div>
          <div class="gs-boss-clue">⚡ ${escHtml(q.q)}</div>
        </div>
      `;
      const grid = document.createElement('div');
      grid.className = 'gs-card-grid gs-cols-3';
      q.options.forEach((o) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'choice-card';
        card.dataset.word = o.word;
        card.innerHTML = `<span class="em">${o.emoji}</span><span class="wd">${escHtml(o.word)}</span>${o.th ? `<span class="th-sub">${escHtml(o.th)}</span>` : ''}`;
        card.onclick = () => {
          if (session.roundLocked) return;
          const correct = o.word === q.answer;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            card.style.borderColor = '#10b981';
            card.style.background = '#ecfdf5';
            playSfx('correct');
            burstConfetti(32);
          } else {
            card.classList.add('shake-miss');
            later(() => card.classList.remove('shake-miss'), 420);
            playSfx('try');
          }
          emit({ gameId: gameDef.id, action: 'boss_quiz', chosen: o.word, expected: q.answer, correct, isMilestone: correct });
        };
        grid.appendChild(card);
      });
      wrap.append(bossCard, grid);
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
      const wrap = createStage('gs-world-detective');
      wrap.appendChild(buildPhaseBar({ leftText: `🕵️ หาตัวไม่เข้าพวก (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const grid = document.createElement('div');
      grid.className = 'gs-card-grid gs-cols-2';
      const hintBox = document.createElement('div');
      hintBox.className = 'gs-banner';
      hintBox.textContent = '🔍 3 อย่างอยู่กลุ่มเดียวกัน — แตะหา 1 ตัวที่ไม่เข้าพวกให้เจอ!';
      r.cards.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card';
        btn.dataset.word = c.word;
        btn.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${escHtml(c.word)}</span>${c.th ? `<span class="th-sub">${escHtml(c.th)}</span>` : ''}`;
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

    // ── 12. CLAW MACHINE TOY CATCH (2-PHASE ARCADE CLAW FOR THAI KIDS!) ─────
    if (gameDef.id === 'claw-machine') {
      const items = session.displayItems;
      if (!items.length) { enterCompletedPhase(true); return; }
      const isLearn = session.phase === 'learn';
      const target = isLearn ? getActiveLearnItem() : getActiveQuizItem();
      if (!target) {
        if (isLearn) { transitionToRandomQuiz(true); return; }
        enterCompletedPhase(true);
        return;
      }

      const cs = session.extraState || (session.extraState = { clawPosPct: 50, clawDropping: false });
      const cols = items.length <= 4 ? 2 : 3;
      const activeIdx = items.findIndex((x) => x.id === target.id);
      const colPos = (idx) => {
        const colIdx = idx % cols;
        return Math.round(((colIdx + 0.5) / cols) * 100);
      };
      if (isLearn && activeIdx >= 0) cs.clawPosPct = colPos(activeIdx);

      state.currentSnapshot.visibleItems = items.map((x) => ({ word: x.word, th: x.th || '', emoji: x.emoji }));
      state.currentSnapshot.currentTarget = {
        word: target.word,
        th: target.th || '',
        clue: isLearn ? `Learn capsule toy: ${target.word}` : (target.clue1 || `Catch the ${target.word}!`)
      };

      const wrap = createStage('gs-world-claw');
      if (isLearn) {
        const doneN = session.taughtWords.size;
        const totN = session.learnQueue.length;
        setPrompt(`🕹️ รู้จักตุ๊กตาในตู้ (${doneN + 1}/${totN}): พูดตามครู "${target.word}" (${target.th || ''}) แล้วแตะเลย!`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🕹️ ช่วงที่ 1/2 · รู้จักตุ๊กตาในตู้คีบ (${doneN}/${totN})`,
          pct: (doneN / Math.max(1, totN)) * 100,
          rightButtons: [{ label: '🎯 เริ่มคีบเลย!', className: 'btn btn-gold btn-xs', onClick: () => transitionToRandomQuiz(true) }]
        }));
      } else {
        const qp = getQuizProgress();
        setPrompt(`🕹️ คีบตุ๊กตา (${qp.current}/${qp.total}): ${target.clue1 || `Catch "${target.word}"!`}`);
        wrap.appendChild(buildPhaseBar({
          leftText: `🕹️ ช่วงที่ 2/2 · บังคับขาคีบจับตุ๊กตา (ตัวที่ ${qp.current}/${qp.total})`,
          pct: qp.pct,
          rightButtons: [{ label: '🔀 สุ่มตัวใหม่', className: 'btn btn-ghost btn-xs', onClick: () => {
            const r = setTarget('random');
            if (r.ok && r.target) {
              emit({
                gameId: gameDef.id, action: 'shuffle_target', chosen: r.target, expected: r.target,
                correct: true, noScore: true, stayRound: true,
                teacherCueText: `The child shuffled the claw machine target! NEW target is "${r.target}"${r.thai ? ` (${r.thai})` : ''}. Ask them to catch "${r.target}"!`
              });
            }
          } }]
        }));
      }

      const cabinet = document.createElement('div');
      cabinet.className = 'gs-claw-cabinet';
      cabinet.innerHTML = `<div class="gs-claw-marquee">${isLearn ? `✨ ตู้คีบคำศัพท์ · แตะ "${escHtml(target.word)}" เพื่อพูดตามครู! ✨` : `🕹️ CLAW MISSION: "${escHtml(target.clue1 || `Catch ${target.word}!`)}" 🎯`}</div>`;

      const rail = document.createElement('div');
      rail.className = 'gs-claw-rail';
      const rig = document.createElement('div');
      rig.className = `gs-claw-rig${cs.clawDropping ? ' dropping' : ''}`;
      rig.style.left = `${cs.clawPosPct || 50}%`;
      rig.innerHTML = `
        <div class="gs-claw-carriage"></div>
        <div class="gs-claw-cable"></div>
        <svg class="gs-claw-svg" viewBox="0 0 80 56" aria-hidden="true">
          <rect x="28" y="0" width="24" height="12" rx="5" fill="#f59e0b" stroke="#78350f" stroke-width="3"/>
          <path d="M30 12 L10 34 L22 50" fill="none" stroke="#475569" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M50 12 L70 34 L58 50" fill="none" stroke="#475569" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="40" cy="14" r="6" fill="#fde047" stroke="#78350f" stroke-width="2.5"/>
        </svg>
      `;
      rail.appendChild(rig);

      const pit = document.createElement('div');
      pit.className = `gs-claw-pit${cols === 2 ? ' cols-2' : ''}`;
      items.forEach((it, idx) => {
        const wKey = it.word.toLowerCase();
        const isTaught = session.taughtWords.has(wKey);
        const isActiveTarget = !isLearn && target && target.id === it.id;
        const isCaught = !isLearn && session.completedWords.has(wKey) && !isActiveTarget;
        const isActiveLearn = isLearn && target.id === it.id;
        const showTh = isLearn || session.showHintForCurrent;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `gs-capsule-btn${isActiveLearn ? ' teacher-circle-item active-learn-card' : ''}${isCaught ? ' caught' : ''}${isLearn && isTaught ? ' learned-card' : ''}`;
        btn.dataset.word = it.word;
        btn.disabled = isCaught;
        const capBg = `radial-gradient(circle at 32% 28%, #ffffff 0%, ${it.capsuleColor || '#f472b6'}44 65%, ${it.capsuleColor || '#f472b6'}99 100%)`;
        btn.innerHTML = `
          ${isLearn ? (isTaught ? '<span class="card-status-badge done">✓</span>' : (isActiveLearn ? '<span class="card-status-badge focus">🗣️ พูดตาม</span>' : '')) : ''}
          ${isActiveLearn ? '<span class="teacher-circle-ring" aria-hidden="true"></span>' : ''}
          <div class="gs-capsule-dome" style="background:${capBg}">${it.emoji}</div>
          <span class="wd">${escHtml(it.word)}</span>
          ${showTh && it.th ? `<span class="th-sub">${escHtml(it.th)}</span>` : ''}
        `;
        btn.onclick = () => {
          if (session.roundLocked || isCaught) return;
          if (isLearn) {
            session.roundLocked = true;
            session.taughtWords.add(wKey);
            session.lastTaughtWord = it.word;
            session.customTarget = null;
            playSfx('correct');
            const nextL = getActiveLearnItem();
            if (!nextL) later(() => transitionToRandomQuiz(true), 600);
            else {
              later(() => {
                drawCurrentState();
                emit({
                  gameId: gameDef.id, action: 'learn_word', chosen: it.word, expected: it.word,
                  correct: true, noScore: true, stayRound: true,
                  teacherCueText: `Awesome! The child learned "${it.word}". Now introduce the NEXT circled capsule "${nextL.word}"${nextL.th ? ` (${nextL.th})` : ''} in 1 short sentence!`
                });
              }, 480);
            }
            return;
          }

          // Move & drop the SVG claw over this column!
          cs.clawPosPct = colPos(idx);
          rig.style.left = `${cs.clawPosPct}%`;
          rig.classList.add('dropping');
          const correct = it.id === target.id;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            playSfx('correct');
            later(() => {
              btn.classList.add('caught');
              rig.classList.remove('dropping');
              burstConfetti(26);
              emit({ gameId: gameDef.id, action: 'claw_catch', chosen: it.word, expected: target.word, correct: true });
            }, 420);
          } else {
            session.showHintForCurrent = true;
            maybeScheduleSingleRetry(target);
            playSfx('try');
            later(() => {
              rig.classList.remove('dropping');
              btn.classList.add('shake-miss');
              later(() => { btn.classList.remove('shake-miss'); drawCurrentState(); }, 420);
            }, 340);
            emit({ gameId: gameDef.id, action: 'claw_catch', chosen: it.word, expected: target.word, correct: false });
          }
        };
        pit.appendChild(btn);
      });

      cabinet.append(rail, pit);
      wrap.appendChild(cabinet);
      container.appendChild(wrap);
      return;
    }

    // ── 13. WHACK-A-WORD ARCADE (4-ROUND GARDEN MOLE BONK!) ─────────────────
    if (gameDef.id === 'whack-a-word') {
      const r = getActiveQuizItem();
      if (!r) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      state.currentSnapshot.visibleItems = (r.holes || []).map((h) => ({ word: h.word, th: h.th || '', emoji: h.emoji }));
      state.currentSnapshot.currentTarget = { word: r.targetWord, th: r.targetTh || '', clue: r.clue };
      setPrompt(`🔨 ตีตัวตุ่น (${curQ}/${totQ}): ${r.clue}`);
      const wrap = createStage('gs-world-whack');
      wrap.appendChild(buildPhaseBar({ leftText: `🔨 ตีตัวตุ่นคำศัพท์ (รอบที่ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const banner = document.createElement('div');
      banner.className = 'gs-banner';
      banner.innerHTML = `🔨 <span style="color:#b45309">${escHtml(r.clue)}</span>${session.showHintForCurrent && r.targetTh ? ` <span style="color:#4f46e5">(${escHtml(r.targetTh)})</span>` : ''}`;
      const grid = document.createElement('div');
      grid.className = `gs-whack-grid${(r.holes || []).length <= 4 ? ' cols-2' : ''}`;
      (r.holes || []).forEach((h) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gs-mole-btn';
        btn.dataset.word = h.word;
        btn.innerHTML = `
          <div class="gs-mole-card">
            <span class="gs-mole-ears">🐹 BONK ME!</span>
            <span class="em">${h.emoji}</span>
            <span class="wd">${escHtml(h.word)}</span>
            ${session.showHintForCurrent && h.th ? `<span class="th-sub">${escHtml(h.th)}</span>` : ''}
          </div>
          <div class="gs-mole-mound"></div>
        `;
        btn.onclick = () => {
          if (session.roundLocked) return;
          const correct = h.word === r.targetWord;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            btn.classList.add('bonked');
            const tag = btn.querySelector('.gs-mole-ears');
            if (tag) tag.textContent = '💥 BONK!! +1 ⭐';
            playSfx('correct');
            burstConfetti(24);
          } else {
            session.showHintForCurrent = true;
            btn.classList.add('shake-miss');
            playSfx('try');
            later(() => { btn.classList.remove('shake-miss'); drawCurrentState(); }, 450);
          }
          emit({ gameId: gameDef.id, action: 'whack_mole', chosen: h.word, expected: r.targetWord, correct });
        };
        grid.appendChild(btn);
      });
      wrap.append(banner, grid);
      container.appendChild(wrap);
      return;
    }

    // ── 14. BOBA & THAI SNACK CHEF (LIVE ANIMATED SVG BOBA CUP!) ────────────
    if (gameDef.id === 'boba-chef') {
      const order = getActiveQuizItem();
      if (!order) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      const bs = session.extraState || (session.extraState = { stepIdx: 0, pickedBase: null, pickedFlavor: null, pickedTopping: null });
      const steps = order.steps || [];
      const curStepIdx = Math.min(bs.stepIdx || 0, Math.max(0, steps.length - 1));
      const step = steps[curStepIdx];
      if (!step) { enterCompletedPhase(true); return; }

      state.currentSnapshot.visibleItems = (step.choices || []).map((c) => ({ word: c.word, th: c.th || '', emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: step.expected.word, th: step.expected.th || '', clue: `${order.orderEn} — ${step.label}: pick ${step.expected.word}` };
      setPrompt(`🧋 ออร์เดอร์ที่ ${curQ}/${totQ}: ${order.orderEn} (${order.orderTh}) — ${step.labelTh}`);

      const wrap = createStage('gs-world-boba');
      wrap.appendChild(buildPhaseBar({ leftText: `🧋 ร้านชานมไข่มุก (แก้วที่ ${curQ}/${totQ} · ขั้น ${curStepIdx + 1}/${steps.length})`, pct: ((session.quizIndex + curStepIdx / Math.max(1, steps.length)) / totQ) * 100 }));

      // Live SVG Cup that visually fills as the child adds base -> flavor -> topping!
      const liquidColor = (bs.pickedFlavor && bs.pickedFlavor.color) || (bs.pickedBase && bs.pickedBase.color) || (steps.length === 2 ? order.defaultBaseColor : '#f1f5f9');
      const fillLevel = bs.pickedTopping ? 140 : bs.pickedFlavor ? 124 : bs.pickedBase ? 92 : (steps.length === 2 ? 78 : 26);
      const liquidY = 204 - fillLevel;
      const topId = bs.pickedTopping && bs.pickedTopping.id;
      const bobaPearls = topId === 'boba'
        ? '<g fill="#292524"><circle cx="62" cy="192" r="9"/><circle cx="82" cy="195" r="9"/><circle cx="102" cy="193" r="9"/><circle cx="122" cy="195" r="9"/><circle cx="72" cy="176" r="8.5"/><circle cx="94" cy="178" r="8.5"/><circle cx="114" cy="176" r="8.5"/></g>'
        : '';
      const topOverlay = topId === 'whip'
        ? '<path d="M46 66 Q68 32 92 44 Q116 32 138 66 Z" fill="#ffffff" stroke="#fbcfe8" stroke-width="3"/>'
        : topId === 'ice-cream'
          ? '<circle cx="92" cy="56" r="26" fill="#f9a8d4" stroke="#ec4899" stroke-width="3"/><circle cx="84" cy="48" r="6" fill="rgba(255,255,255,0.55)"/>'
          : topId === 'pudding'
            ? '<path d="M58 188 L66 164 L118 164 L126 188 Z" fill="#fbbf24" stroke="#b45309" stroke-width="3"/>'
            : topId === 'honey'
              ? '<path d="M50 74 Q70 96 92 78 Q114 96 134 74 L134 62 L50 62 Z" fill="#f59e0b" opacity="0.88"/>'
              : '';
      const flavorBadge = bs.pickedFlavor ? `<text x="92" y="138" text-anchor="middle" font-size="42">${bs.pickedFlavor.emoji}</text>` : '';

      const cupSvg = `
        <svg class="gs-boba-svg" viewBox="0 0 184 226" aria-label="Boba Cup">
          <rect x="85" y="6" width="16" height="90" rx="6" fill="#ec4899" stroke="#9d174d" stroke-width="3" transform="rotate(8 92 50)"/>
          <path d="M42 64 L54 204 Q56 214 92 214 Q128 214 130 204 L142 64 Z" fill="rgba(255,255,255,0.85)" stroke="#94a3b8" stroke-width="4"/>
          <clipPath id="bobaCupClip"><path d="M46 68 L57 201 Q59 209 92 209 Q125 209 127 201 L138 68 Z"/></clipPath>
          <g clip-path="url(#bobaCupClip)">
            <rect x="40" y="${liquidY}" width="104" height="${fillLevel + 12}" fill="${liquidColor}" opacity="0.92"/>
            ${bobaPearls}
            ${flavorBadge}
          </g>
          ${topOverlay}
          <ellipse cx="92" cy="64" rx="52" ry="11" fill="#fde68a" stroke="#d97706" stroke-width="3.5"/>
          <ellipse cx="92" cy="64" rx="44" ry="6" fill="rgba(255,255,255,0.5)"/>
        </svg>
      `;

      const arena = document.createElement('div');
      arena.className = 'gs-boba-arena';

      const leftPanel = document.createElement('div');
      leftPanel.className = 'gs-boba-cup-panel';
      leftPanel.innerHTML = `
        <div class="gs-boba-customer">
          <span class="em">${order.customer.emoji}</span>
          <div>
            <div class="ord-en">"${escHtml(order.orderEn)}"</div>
            <div class="ord-th">${escHtml(order.customer.thaiName)} สั่ง: ${escHtml(order.orderTh)}</div>
          </div>
        </div>
        ${cupSvg}
      `;

      const rightPanel = document.createElement('div');
      rightPanel.className = 'gs-boba-right';
      const stepBar = document.createElement('div');
      stepBar.className = 'gs-boba-step-bar';
      stepBar.innerHTML = `<div class="st-en">✨ ${escHtml(step.label)}</div><div class="st-th">${escHtml(step.labelTh)} — เลือก "${escHtml(step.expected.word)}" (${escHtml(step.expected.th)})</div>`;

      const grid = document.createElement('div');
      grid.className = 'gs-card-grid gs-cols-3';
      (step.choices || []).forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card';
        btn.dataset.word = c.word;
        btn.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${escHtml(c.word)}</span><span class="th-sub">${escHtml(c.th)}</span>`;
        btn.onclick = () => {
          if (session.roundLocked) return;
          const correct = c.id === step.expected.id;
          if (correct) {
            if (step.kind === 'base') bs.pickedBase = c;
            else if (step.kind === 'flavor') bs.pickedFlavor = c;
            else bs.pickedTopping = c;
            playSfx('correct');
            if (curStepIdx + 1 < steps.length) {
              bs.stepIdx = curStepIdx + 1;
              burstConfetti(14);
              drawCurrentState();
              emit({
                gameId: gameDef.id, action: 'boba_step', chosen: c.word, expected: step.expected.word,
                correct: true, stayRound: true,
                teacherCueText: `Yum! The child added "${c.word}". Praise briefly and ask for the next ingredient: "${steps[curStepIdx + 1].expected.word}"!`
              });
            } else {
              session.roundLocked = true;
              session.starsInGame += 1;
              drawCurrentState();
              session.roundLocked = true;
              burstConfetti(32);
              bs.stepIdx = 0;
              bs.pickedBase = null;
              bs.pickedFlavor = null;
              bs.pickedTopping = null;
              emit({ gameId: gameDef.id, action: 'boba_serve', chosen: order.orderEn, expected: order.orderEn, correct: true, isMilestone: true });
            }
          } else {
            btn.classList.add('shake-miss');
            playSfx('try');
            later(() => btn.classList.remove('shake-miss'), 420);
            emit({ gameId: gameDef.id, action: 'boba_step', chosen: c.word, expected: step.expected.word, correct: false });
          }
        };
        grid.appendChild(btn);
      });

      rightPanel.append(stepBar, grid);
      arena.append(leftPanel, rightPanel);
      wrap.appendChild(arena);
      container.appendChild(wrap);
      return;
    }

    // ── 15. DRESS-UP MALI STUDIO (LIVE LAYERED MASCOT BOUTIQUE!) ────────────
    if (gameDef.id === 'dress-up-mali') {
      const r = getActiveQuizItem();
      if (!r) { enterCompletedPhase(true); return; }
      const curQ = session.quizIndex + 1;
      const totQ = Math.max(1, session.totalQuizRounds);
      const worn = session.extraState.worn || (session.extraState.worn = {});
      state.currentSnapshot.visibleItems = (r.choices || []).map((c) => ({ word: c.word, th: c.th || '', emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: r.expectedWord, th: r.expectedTh || '', clue: r.command };
      setPrompt(`👒 แต่งตัวน้องช้างมะลิ (${curQ}/${totQ}): ${r.command} (${r.commandTh})`);

      const wrap = createStage('gs-world-dressup');
      wrap.appendChild(buildPhaseBar({ leftText: `👒 แต่งตัวน้องช้างมะลิ (ส่วนที่ ${curQ}/${totQ} · ${r.slotTh})`, pct: (session.quizIndex / totQ) * 100 }));

      const arena = document.createElement('div');
      arena.className = 'gs-dressup-arena';

      const maliSprite = mascotSpriteUrl(payload.mascot || { name: 'Mali', emoji: '🐘' });
      const boutique = document.createElement('div');
      boutique.className = 'gs-mali-boutique';
      const wornLayers = ['hat', 'eyes', 'outfit', 'accessory']
        .filter((s) => worn[s])
        .map((s) => `<span class="gs-wear-slot gs-wear-${s}" aria-label="${escHtml(worn[s].word)}">${worn[s].emoji}</span>`)
        .join('');
      const wornPills = Object.values(worn)
        .map((w) => `<span class="gs-worn-pill">${w.emoji} ${escHtml(w.word)}</span>`)
        .join('') || '<span class="gs-worn-pill">✨ พร้อมแต่งตัวแล้ว!</span>';

      boutique.innerHTML = `
        <div class="gs-mali-figure">
          ${maliSprite ? `<img class="gs-mali-sprite" src="${maliSprite}" alt="น้องช้างมะลิ" onerror="this.replaceWith(document.createTextNode('🐘'))"/>` : '<div style="font-size:7rem">🐘</div>'}
          ${wornLayers}
        </div>
        <div class="gs-mali-pedestal"></div>
        <div class="gs-mali-worn-pills">${wornPills}</div>
      `;

      const rightCol = document.createElement('div');
      rightCol.className = 'gs-boba-right';
      const cmdBanner = document.createElement('div');
      cmdBanner.className = 'gs-banner';
      cmdBanner.style.borderColor = '#a855f7';
      cmdBanner.innerHTML = `<div style="font-size:1.25rem;color:#581c87">👒 "${escHtml(r.command)}"</div><div style="font-size:.9rem;color:#7e22ce;margin-top:2px">${escHtml(r.commandTh)}</div>`;

      const grid = document.createElement('div');
      grid.className = 'gs-card-grid gs-cols-3';
      (r.choices || []).forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card';
        btn.dataset.word = c.word;
        btn.innerHTML = `<span class="em">${c.emoji}</span><span class="wd">${escHtml(c.word)}</span><span class="th-sub">${escHtml(c.th)}</span>`;
        btn.onclick = () => {
          if (session.roundLocked) return;
          const correct = c.id === r.expectedId;
          if (correct) {
            session.roundLocked = true;
            session.starsInGame += 1;
            worn[r.slot] = c;
            drawCurrentState();
            session.roundLocked = true;
            playSfx('correct');
            burstConfetti(26);
          } else {
            btn.classList.add('shake-miss');
            playSfx('try');
            later(() => btn.classList.remove('shake-miss'), 420);
          }
          emit({ gameId: gameDef.id, action: 'dress_up_mali', chosen: c.word, expected: r.expectedWord, correct, isMilestone: correct });
        };
        grid.appendChild(btn);
      });

      rightCol.append(cmdBanner, grid);
      arena.append(boutique, rightCol);
      wrap.appendChild(arena);
      container.appendChild(wrap);
      return;
    }

    // ── 14. PICTURE-WORD MEMORY FLIP (COMPLETES WHEN ALL PAIRS MATCHED!) ────
    if (gameDef.id === 'memory-flip') {
      const items = payload.items || [];
      const ms = session.extraState;
      if (!items.length || !ms.deck) { enterCompletedPhase(true); return; }
      const matchedWords = items.filter((it) => ms.matchedPairs.has(it.id)).map((it) => it.word);
      const leftWords = items.filter((it) => !ms.matchedPairs.has(it.id)).map((it) => it.word);
      state.currentSnapshot.round = matchedWords.length + 1;
      state.currentSnapshot.totalRounds = items.length;
      state.currentSnapshot.visibleItems = items.filter((it) => !ms.matchedPairs.has(it.id)).map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: 'Match all pairs', clue: 'Flip 2 cards to match a picture with its English word' };
      state.currentSnapshot.progressNote = `Memory match: ${matchedWords.length}/${items.length} pairs matched${matchedWords.length ? ` (${matchedWords.join(', ')})` : ''}. Still face-down: ${leftWords.join(', ') || 'none'}. The game ends ONLY when every pair is matched.`;
      setPrompt(`🃏 เปิดไพ่ทีละ 2 ใบ จับคู่รูปกับคำศัพท์ให้ครบ ${items.length} คู่!`);
      const wrap = createStage('gs-world-card-table', '', true);
      wrap.appendChild(buildPhaseBar({ leftText: `🃏 จับคู่การ์ด (${matchedWords.length}/${items.length} คู่)`, pct: (matchedWords.length / items.length) * 100 }));
      const grid = document.createElement('div');
      grid.className = 'gs-memory-arena';
      const cardFrontHtml = (cd) => (cd.kind === 'pic'
        ? `<span class="gs-flip-pic">${cd.display}</span><span class="gs-flip-kind">🖼️ PICTURE</span>`
        : `<span class="gs-flip-word">${escHtml(cd.display)}</span><span class="gs-flip-kind">🔤 WORD</span>`);
      const btns = [];
      ms.openIdx = [];
      ms.deck.forEach((cardData, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isMatched = ms.matchedPairs.has(cardData.pairId);
        btn.className = `gs-flip-card flip-card${isMatched ? ' matched open' : ''}`;
        btn.dataset.word = cardData.word;
        btn.innerHTML = `
          <div class="gs-flip-inner">
            <div class="gs-flip-face gs-flip-back">
              <span class="gs-card-corner tl">✦</span>
              <div class="gs-card-emblem">✨</div>
              <span class="gs-card-corner br">✦</span>
            </div>
            <div class="gs-flip-face gs-flip-front">
              ${cardFrontHtml(cardData)}
            </div>
          </div>
        `;
        if (isMatched) btn.disabled = true;
        btn.onclick = () => {
          if (btn.disabled || btn.classList.contains('open') || ms.openIdx.length >= 2) return;
          btn.classList.add('open');
          playSfx('tap');
          ms.openIdx.push(idx);
          if (ms.openIdx.length < 2) return;
          const [ia, ib] = ms.openIdx;
          const ca = ms.deck[ia];
          const cb = ms.deck[ib];
          if (ca.pairId === cb.pairId && ca.kind !== cb.kind) {
            ms.matchedPairs.add(ca.pairId);
            session.completedWords.add(ca.word.toLowerCase());
            session.starsInGame += 1;
            playSfx('correct');
            burstConfetti(16);
            const allDone = ms.matchedPairs.size >= items.length;
            const left = items.filter((it) => !ms.matchedPairs.has(it.id)).length;
            emit({
              gameId: gameDef.id, action: 'memory_match', chosen: ca.word, expected: ca.word, correct: true, stayRound: true,
              teacherCueText: allDone ? '' : `MATCH! The child matched the "${ca.word}" pair (${ms.matchedPairs.size}/${items.length}). Praise and say "${ca.word}" together, then invite them to flip 2 more cards — ${left} pair${left === 1 ? '' : 's'} still face-down. The game is NOT over yet.`
            });
            if (allDone) later(() => enterCompletedPhase(true), 900);
            else later(() => { if (session.phase !== 'completed') drawCurrentState(); }, 700);
          } else {
            playSfx('try');
            later(() => {
              [ia, ib].forEach((k) => {
                const el = btns[k];
                if (el && !el.disabled) el.classList.remove('open');
              });
              ms.openIdx = [];
            }, 900);
          }
        };
        btns.push(btn);
        grid.appendChild(btn);
      });
      const footer = document.createElement('div');
      footer.className = 'gs-memory-footer';
      footer.innerHTML = `✨ พลิกไพ่จับคู่รูปภาพกับคำศัพท์ · จับคู่ได้แล้ว <b>${matchedWords.length} / ${items.length}</b> คู่`;
      wrap.append(grid, footer);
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
      const wrap = createStage('gs-world-shop');
      wrap.appendChild(buildPhaseBar({ leftText: `🏭 โรงงานแยกหมวดหมู่ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const conveyor = document.createElement('div');
      conveyor.className = 'gs-conveyor-stage';
      conveyor.innerHTML = `<div style="font-size:4.2rem;line-height:1">${item.emoji}</div><div style="font-size:1.5rem;font-weight:900;margin-top:4px">${item.word}</div><div class="gs-conveyor-belt"></div>`;
      const binRow = document.createElement('div');
      binRow.className = 'gs-card-grid gs-cols-2';
      bins.forEach((b, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `gs-crate-btn gs-crate-${idx % 2}`;
        btn.dataset.word = b.label;
        btn.innerHTML = `<span style="font-size:2.4rem">📦</span><div style="font-size:1.5rem;font-weight:900">${b.label}</div><div style="font-size:.9rem;opacity:.92">แตะเพื่อใส่ลังนี้!</div>`;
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

    // ── 19. CLUE-MASTER ENGLISH BINGO (COMPLETES ON BINGO!) ─────────────────
    if (gameDef.id === 'word-bingo') {
      const cells = session.displayItems;
      if (!cells.length) { enterCompletedPhase(true); return; }
      const stamped = session.extraState.stamped || (session.extraState.stamped = new Set());
      const cur = getActiveQuizItem();
      if (!cur) { enterCompletedPhase(true); return; }
      state.currentSnapshot.visibleItems = cells.map((c) => ({ word: c.word, emoji: c.emoji }));
      state.currentSnapshot.currentTarget = { word: cur.word, clue: cur.clue };
      const wrap = createStage('gs-world-card-table', '', true);
      wrap.appendChild(buildPhaseBar({ leftText: `🎯 บิงโกภาษาอังกฤษ (ปั๊มแล้ว ${stamped.size} ช่อง · เรียง 3 ช่องชนะ!)`, pct: Math.min(100, (stamped.size / 3) * 100) }));
      const clueBar = document.createElement('div');
      clueBar.className = 'gs-banner';
      clueBar.textContent = `🎯 BINGO CLUE: ${cur.clue}`;
      setPrompt(cur.clue);
      const board = document.createElement('div');
      board.className = 'gs-bingo-board';
      board.innerHTML = '<div class="gs-bingo-letters"><span>B</span><span>I</span><span>N</span><span>G</span><span>O</span></div>';
      const grid = document.createElement('div');
      grid.className = 'gs-bingo-grid';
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
              later(() => enterCompletedPhase(true), 1100);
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
      board.appendChild(grid);
      wrap.append(clueBar, board);
      container.appendChild(wrap);
      return;
    }

    // ── 20. GACHA BLIND BOX SURPRISE (ART TOY EDITION — COMPLETES AFTER 4 BOXES!) ─
    if (gameDef.id === 'baamboozle-boxes') {
      const boxes = payload.boxes || [];
      if (!boxes.length) { enterCompletedPhase(true); return; }
      const openedNums = session.extraState.openedNums || (session.extraState.openedNums = new Set());
      const goalBoxes = Math.min(4, boxes.length);
      state.currentSnapshot.visibleItems = boxes.map((b) => ({ word: b.word || `Box ${b.num}`, emoji: b.emoji }));
      state.currentSnapshot.currentTarget = { word: `Open ${goalBoxes - openedNums.size} more boxes`, clue: 'Pick any numbered Gacha Blind Box!' };
      setPrompt(`🎁 กล่องสุ่มกาชาปอง (${openedNums.size}/${goalBoxes}): แตะแกะกล่องสุ่มที่อยากลุ้นเลย!`);
      const wrap = createStage('gs-world-carnival');
      wrap.appendChild(buildPhaseBar({ leftText: `🎁 กล่องสุ่มกาชาปอง (แกะแล้ว ${openedNums.size}/${goalBoxes})`, pct: (openedNums.size / Math.max(1, goalBoxes)) * 100 }));
      const reveal = document.createElement('div');
      reveal.className = 'gs-banner';
      reveal.textContent = session.extraState.lastReveal || '🎁 แตะเลือกกล่องสุ่ม Art Toy ที่อยากแกะลุ้นได้เลย!';
      const grid = document.createElement('div');
      grid.className = 'gs-mystery-grid';
      boxes.forEach((bx, bIdx) => {
        const isOpen = openedNums.has(bx.num);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `gs-gift-box mystery-box mystery-box-btn${isOpen ? ' opened' : ''}`;
        if (!isOpen) btn.style.background = GIFT_PALETTE[bIdx % GIFT_PALETTE.length];
        btn.dataset.word = bx.word || `Box ${bx.num}`;
        btn.innerHTML = isOpen
          ? `<span class="em">${bx.emoji}</span><span class="wd">${escHtml(bx.word || `+${bx.points} ⭐`)}</span>`
          : `<span class="gs-gift-num">${bx.num}</span><span class="gs-gift-tag">🎀 BLIND BOX</span>`;
        btn.onclick = () => {
          if (session.roundLocked || openedNums.has(bx.num)) return;
          openedNums.add(bx.num);
          session.starsInGame += 1;
          session.extraState.lastReveal = `${bx.emoji} Box #${bx.num}: ${bx.prompt}`;
          playSfx('correct');
          burstConfetti(bx.type === 'bonus' ? 30 : 14);
          if (openedNums.size >= goalBoxes) {
            session.roundLocked = true;
            drawCurrentState();
            session.roundLocked = true;
            emit({ gameId: gameDef.id, action: 'open_mystery_box', chosen: bx.prompt, expected: bx.word || bx.type, correct: true, stayRound: true });
            later(() => enterCompletedPhase(true), 2000);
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
      if (!ordered.length) { enterCompletedPhase(true); return; }
      const bs = session.extraState;
      const scrambled = bs.scrambled && bs.scrambled.length ? bs.scrambled : ordered;
      state.currentSnapshot.visibleItems = ordered.map((o) => ({ word: o.word, emoji: o.emoji }));
      state.currentSnapshot.currentTarget = { word: ordered.map((o) => o.word).join(' < '), clue: payload.instruction };
      state.currentSnapshot.progressNote = `Placed ${bs.picked.length}/${ordered.length} in order so far.`;
      setPrompt(payload.instruction || '📏 แตะเรียงจาก เล็กที่สุด → ใหญ่ที่สุด!');
      const wrap = createStage('gs-world-sky-meadow');
      wrap.appendChild(buildPhaseBar({ leftText: `📏 เรียงลำดับขนาด (เรียงแล้ว ${bs.picked.length}/${ordered.length})`, pct: (bs.picked.length / Math.max(1, ordered.length)) * 100 }));
      const slots = document.createElement('div');
      slots.className = 'gs-podium-row';
      const row = document.createElement('div');
      row.className = 'gs-card-grid gs-cols-3';
      const labels = ['1 · SMALLEST', '2 · BIGGER', '3 · BIGGEST'];
      const redraw = () => {
        slots.innerHTML = [0, 1, 2].map((idx) => {
          const p = bs.picked[idx];
          return `<div class="gs-podium-step s${idx + 1}${p ? ' filled' : ''}">
            <div style="font-size:.76rem;opacity:.85">${labels[idx] || `#${idx + 1}`}</div>
            ${p ? `<div style="font-size:2.2rem;line-height:1">${p.emoji}</div><div>${escHtml(p.word)}</div>` : '<div style="font-size:1.4rem;opacity:.45">?</div>'}
          </div>`;
        }).join('');
        state.currentSnapshot.progressNote = `Placed ${bs.picked.length}/${ordered.length} in order so far.`;
      };
      const checkOrder = () => {
        if (bs.picked.length !== ordered.length) return;
        const correct = bs.picked.every((p, i) => p.id === ordered[i].id);
        emit({ gameId: gameDef.id, action: 'order_comparatives', chosen: bs.picked.map((p) => p.word).join(' < '), expected: ordered.map((p) => p.word).join(' < '), correct, stayRound: true });
        if (correct) {
          session.roundLocked = true;
          session.starsInGame += 1;
          session.completedWords.add(ordered.map((o) => o.word).join(' < ').toLowerCase());
          playSfx('correct');
          burstConfetti(28);
          later(() => enterCompletedPhase(true), 1200);
        } else {
          playSfx('try');
          later(() => { bs.picked = []; drawCurrentState(); }, 900);
        }
      };
      scrambled.forEach((o) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card';
        btn.dataset.word = o.word;
        btn.innerHTML = `<span class="em">${o.emoji}</span><span class="wd">${escHtml(o.word)}</span>${o.th ? `<span class="th-sub">${escHtml(o.th)}</span>` : ''}`;
        if (bs.picked.some((p) => p.id === o.id)) btn.disabled = true;
        btn.onclick = () => {
          if (session.roundLocked || bs.picked.some((p) => p.id === o.id)) return;
          bs.picked.push(o);
          btn.disabled = true;
          playSfx('tap');
          redraw();
          checkOrder();
        };
        row.appendChild(btn);
      });
      redraw();
      wrap.append(slots, row);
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
      setPrompt(`🐝 สะกดคำ (${curQ}/${totQ}): สะกดคำของ ${wObj.emoji}! (${wObj.th || wObj.hint})`);
      const wrap = createStage('gs-world-honey');
      wrap.appendChild(buildPhaseBar({ leftText: `🐝 สะกดคำศัพท์ (ข้อ ${curQ}/${totQ})`, pct: (session.quizIndex / totQ) * 100 }));
      const arena = document.createElement('div');
      arena.className = 'gs-arena-center';
      const hero = document.createElement('div');
      hero.className = 'gs-honey-hero';
      hero.innerHTML = `<div class="gs-honey-medallion">${wObj.emoji}</div><div class="gs-banner" style="padding:7px 18px;font-size:.98rem">💡 ${escHtml(wObj.th ? `${wObj.th} · ` : '')}${escHtml(wObj.hint || 'Spell the word!')}</div>`;
      const slotBar = document.createElement('div');
      slotBar.className = 'gs-spell-slots';
      const tileBar = document.createElement('div');
      tileBar.className = 'gs-dock';

      const redraw = () => {
        slotBar.innerHTML = letters.map((_, idx) => `<div class="gs-spell-slot${built[idx] ? ' filled' : ''}">${built[idx] ? built[idx].ch : '_'}</div>`).join('');
        if (built.length === letters.length) {
          const word = built.map((b) => b.ch).join('');
          const correct = word === wObj.word;
          session.roundLocked = true;
          if (correct) {
            session.starsInGame += 1;
            playSfx('correct');
            burstConfetti();
          } else {
            playSfx('try');
            later(() => {
              session.roundLocked = false;
              built = [];
              tileBar.querySelectorAll('button.gs-letter-tile').forEach((x) => { x.disabled = false; });
              redraw();
            }, 900);
          }
          emit({ gameId: gameDef.id, action: 'spell_word', chosen: word, expected: wObj.word, correct });
        }
      };
      redraw();
      scrambled.forEach((tile) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gs-letter-tile';
        b.textContent = tile.ch;
        b.onclick = () => {
          if (session.roundLocked || b.disabled) return;
          b.disabled = true;
          built.push(tile);
          playSfx('tap');
          redraw();
        };
        tileBar.appendChild(b);
      });
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn-ghost btn-sm';
      clearBtn.textContent = '↺ ล้าง';
      clearBtn.onclick = () => {
        if (session.roundLocked) return;
        built = [];
        tileBar.querySelectorAll('button.gs-letter-tile').forEach((x) => { x.disabled = false; });
        redraw();
      };
      tileBar.appendChild(clearBtn);
      arena.append(hero, slotBar);
      wrap.append(arena, tileBar);
      container.appendChild(wrap);
      return;
    }

    // ── 27. SING-ALONG KARAOKE STUDIO ───────────────────────────────────────
    if (gameDef.id === 'sing-along') {
      const song = payload.song || { title: 'Rainbow ABC Song', emoji: '🎵', bpm: 112, lines: [{ text: 'A B C D E F G!', action: '👏 Clap!', notes: ['C4','E4','G4'] }] };
      const lines = song.lines || [];
      const started = Boolean(session.extraState.started);
      const lineIdx = Math.min(session.quizIndex, Math.max(0, lines.length - 1));
      const active = lines[lineIdx];
      state.currentSnapshot.songTitle = song.title;
      state.currentSnapshot.round = started ? lineIdx + 1 : 0;
      state.currentSnapshot.totalRounds = lines.length;
      state.currentSnapshot.visibleItems = lines.map((ln) => ({ word: ln.text, emoji: song.emoji }));
      state.currentSnapshot.currentTarget = started && active
        ? { word: active.text, clue: `Line ${lineIdx + 1}/${lines.length} — action: ${active.action || 'sing'}` }
        : { word: song.title, clue: 'NOT STARTED — explain the song first, then call board_start_song()' };
      state.currentSnapshot.progressNote = started
        ? `Singing line ${lineIdx + 1}/${lines.length}: "${active ? active.text : ''}". Sing it slowly, the child sings it back, then call board_mark_spoken_correct().`
        : 'Song is waiting on the intro screen (music is OFF). Explain it first; start with board_start_song() when the child is ready.';
      setPrompt(started
        ? `🎵 ร้องตามคุณครูทีละท่อน (${lineIdx + 1}/${lines.length})`
        : `🎵 ${song.title} — ฟังคุณครูเล่าก่อน แล้วค่อยเริ่มร้องพร้อมกัน!`);

      const stageOuter = createStage('gs-world-theater', '', true);
      const wrap = document.createElement('div');
      wrap.className = 'karaoke-stage';
      const header = document.createElement('div');
      header.className = 'karaoke-header';
      header.innerHTML = `
        <div style="font-size:2.1rem">${song.emoji}</div>
        <div>
          <div style="font-size:1.2rem;font-weight:800">${song.title}</div>
          <div style="font-size:.82rem;opacity:.85">🎯 ${song.skill || 'Sing-Along English'} · ${started ? `ท่อนที่ ${lineIdx + 1}/${lines.length}` : 'รอเริ่มเพลง'}</div>
        </div>
      `;
      const lyricsBox = document.createElement('div');
      lyricsBox.className = 'karaoke-lyrics';
      lines.forEach((ln, i) => {
        const div = document.createElement('div');
        div.className = `karaoke-line ${started && i === lineIdx ? 'active' : started && i < lineIdx ? 'done' : ''}`;
        div.dataset.word = ln.text;
        div.textContent = `${started && i < lineIdx ? '✓ ' : ''}${ln.text}`;
        lyricsBox.appendChild(div);
      });

      const controls = document.createElement('div');
      controls.className = 'row center gap-sm mt-sm';
      if (!started) {
        const intro = document.createElement('div');
        intro.className = 'karaoke-action';
        intro.textContent = '👩‍🏫 ฟังคุณครูอธิบายเพลงก่อนนะ — พร้อมเมื่อไหร่ค่อยกดเริ่มร้องด้วยกัน!';
        const startBtn = document.createElement('button');
        startBtn.type = 'button';
        startBtn.className = 'btn btn-gold btn-lg';
        startBtn.textContent = '▶️ พร้อมแล้ว! เริ่มร้องเพลง';
        startBtn.onclick = () => beginSong(false);
        state.activeSongStartBtn = startBtn;
        controls.append(startBtn);
        wrap.append(header, lyricsBox, intro, controls);
        stageOuter.appendChild(wrap);
        container.appendChild(stageOuter);
        const clsScene = wrap.querySelector('.sw-scene-canvas');
        if (clsScene && sw && sw.attachParallax) sw.attachParallax(clsScene);
        return;
      }

      const actionBadge = document.createElement('div');
      actionBadge.className = 'karaoke-action';
      actionBadge.textContent = active ? `🤸 Action: ${active.action || 'Sing!'}` : '';
      const replayBtn = document.createElement('button');
      replayBtn.type = 'button';
      replayBtn.className = 'btn btn-ghost btn-sm';
      replayBtn.textContent = '🔁 ฟังทำนองท่อนนี้';
      replayBtn.onclick = () => playSongLine(song, active);
      const isLast = lineIdx >= lines.length - 1;
      controls.append(replayBtn, buildContinueButton(isLast ? '🌟 ร้องจบเพลงแล้ว!' : '✅ ร้องท่อนนี้แล้ว →'));
      wrap.append(header, lyricsBox, actionBadge, controls);
      stageOuter.appendChild(wrap);
      container.appendChild(stageOuter);
      if (session.extraState.lastPlayedLine !== lineIdx) {
        session.extraState.lastPlayedLine = lineIdx;
        playSongLine(song, active);
      }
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
      const stageOuter = createStage('gs-world-theater', '', true);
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
      // Each chapter pauses by itself once so the teacher explains it — persisted across redraws
      const firedCues = session.extraState.firedCues || (session.extraState.firedCues = new Set());
      const triggerCuePause = (cue, manual = false) => {
        video.pause();
        if (cue.id) firedCues.add(cue.id);
        const vocabHtml = (cue.vocab || []).map((v) => `<span class="vocab-pill">${escHtml(v)}</span>`).join('');
        overlay.innerHTML = `
          <div class="explain-card">
            <div class="explain-badge">⏸ TEACHER PAUSE & EXPLAIN</div>
            <h4>${escHtml(cue.title || vl.title)}</h4>
            <p class="explain-text">${escHtml(cue.teacherExplain)}</p>
            ${vocabHtml ? `<div class="row center gap-xs mt-xs">${vocabHtml}</div>` : ''}
            <div class="explain-q">❓ ${escHtml(cue.question || 'What did you see in this scene?')}</div>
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
      const totalSec = Math.round(vl.durationSec || 21);
      timeLbl.textContent = `0:00 / ${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}`;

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

      video.onerror = () => {
        if (session.gameId !== 'video-theater' || session.phase === 'completed') return;
        overlay.innerHTML = `
          <div class="explain-card">
            <div class="explain-badge">📽️ VIDEO FALLBACK</div>
            <h4>${escHtml(vl.title)}</h4>
            <p class="explain-text">วิดีโอนี้โหลดไม่ได้ชั่วคราว มาคุยคำศัพท์เรื่อง "${escHtml(vl.topic)}" กับคุณครูแทน หรือไปด่านต่อไปได้เลยค่ะ!</p>
            <div class="row center gap-sm mt-sm">
              <button type="button" class="btn btn-gold" id="btn-theater-skip">ไปด่านต่อไป →</button>
            </div>
          </div>
        `;
        overlay.classList.remove('hidden');
        const skipBtn = overlay.querySelector('#btn-theater-skip');
        if (skipBtn) skipBtn.onclick = () => enterCompletedPhase(true);
      };
      video.onended = () => {
        if (session.gameId !== 'video-theater' || session.phase === 'completed') return;
        session.completedWords.add(String(vl.topic || vl.title).toLowerCase());
        later(() => enterCompletedPhase(true), 1200);
      };
      video.onplay = () => { btnPlay.textContent = '⏸ Pause'; };
      video.onpause = () => { btnPlay.textContent = '▶️ Play Clip'; };
      video.ontimeupdate = () => {
        if (!video.paused) {
          const due = pausePoints.find((pp) => pp.id && !firedCues.has(pp.id) && video.currentTime >= pp.timeSec && video.currentTime - pp.timeSec < 2);
          if (due) triggerCuePause(due);
        }
        const cur = Math.floor(video.currentTime || 0);
        const dur = Math.floor(video.duration || vl.durationSec || 21);
        timeLbl.textContent = `${Math.floor(cur / 60)}:${String(cur % 60).padStart(2, '0')} / ${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')}`;
      };

      ctrlBar.append(btnPlay, btnPauseAsk, timeLbl);
      wrap.append(screenWrap, ctrlBar, cueBar);
      stageOuter.appendChild(wrap);
      container.appendChild(stageOuter);
      return;
    }

    // ── 29. INTERACTIVE STORYBOOK THEATER (Monkey-Stories Style!) ──────────
    if (gameDef.id === 'story-theater') {
      const st = payload.story;
      if (!st || !Array.isArray(st.pages) || !st.pages.length) {
        container.innerHTML = '<div class="card center" style="padding:24px;text-align:center">📖 กำลังเตรียมนิทาน...</div>';
        return;
      }
      const ex = session.extraState;
      if (ex.pageIdx === undefined) ex.pageIdx = 0;
      if (!ex.foundHotspots) ex.foundHotspots = new Set();
      if (ex.mode === undefined) ex.mode = 'pages'; // 'pages' | 'quiz'
      if (ex.quizIdx === undefined) ex.quizIdx = 0;

      const stageOuter = createStage('gs-world-safari', '', true);
      const sw = window.BrightSpeakStoryWorld;

      if (ex.mode === 'pages') {
        const pg = st.pages[ex.pageIdx] || st.pages[0];
        const hotspots = pg.hotspots || [];
        state.currentSnapshot.visibleItems = hotspots.map((h) => ({ word: h.word, emoji: h.emoji, clue: h.say }));
        state.currentSnapshot.currentTarget = { word: hotspots[0] ? hotspots[0].word : st.title, clue: pg.text };
        setPrompt(`📚 ${st.title} (${ex.pageIdx + 1}/${st.pages.length}) — แตะวัตถุในฉากแล้วอ่านตามคุณครู!`);

        const wrap = document.createElement('div');
        wrap.className = 'stack gap-sm';
        wrap.style.width = '100%';
        const sceneSvg = sw && sw.buildSceneSvg ? sw.buildSceneSvg(pg.scene || st.sceneStyle, pg.skyMood || 'sunny') : '';
        wrap.innerHTML = `
          <div class="sw-scene-canvas" style="min-height:210px;max-height:255px">
            ${sceneSvg}
            <div class="sw-scene-hud">
              <span class="sw-discover-pill">📖 หน้า ${ex.pageIdx + 1}/${st.pages.length}</span>
              <span class="sw-discover-pill">🔍 พบแล้ว ${hotspots.filter((h) => ex.foundHotspots.has(h.id)).length}/${hotspots.length}</span>
            </div>
            ${hotspots.map((h) => `
              <button type="button" class="sw-hotspot ${ex.foundHotspots.has(h.id) ? 'discovered' : ''}" style="left:${h.x}%;top:${h.y}%" data-cls-hs="${escHtml(h.id)}">
                <span class="em">${escHtml(h.emoji)}</span>
              </button>
            `).join('')}
            <div id="cls-story-callout"></div>
          </div>
          <div class="sw-text-paper" style="padding:12px 14px">
            <div style="font-size:1.18rem;font-weight:800;color:#1c2541">${escHtml(pg.text)}</div>
            <div class="muted text-xs mt-xs">🇹🇭 ${escHtml(pg.th || '')}</div>
          </div>
          <div class="row between center gap-xs">
            <button type="button" class="btn btn-gold btn-sm" id="cls-st-speak">🔊 ฟังเสียงอ่าน</button>
            <button type="button" class="btn btn-primary btn-sm" id="cls-st-next">
              ${ex.pageIdx === st.pages.length - 1 ? '🎮 ทำควิซท้ายเรื่อง →' : 'หน้าถัดไป ▶'}
            </button>
          </div>
        `;
        wrap.querySelectorAll('[data-cls-hs]').forEach((btn) => {
          btn.onclick = () => {
            const h = hotspots.find((x) => x.id === btn.dataset.clsHs);
            if (!h) return;
            ex.foundHotspots.add(h.id);
            btn.classList.add('discovered');
            playSfx('pop');
            const c = wrap.querySelector('#cls-story-callout');
            if (c) {
              c.innerHTML = `<div class="sw-hotspot-callout"><span class="sw-callout-em">${escHtml(h.emoji)}</span><div><span class="sw-callout-word">${escHtml(h.word)}</span><span class="sw-callout-th">${escHtml(h.th)}</span><div class="sw-callout-say">${escHtml(h.say)}</div></div></div>`;
            }
            if (sw && sw.speakText) sw.speakText(`${h.word}! ${h.say}`, { pace: 'slow' });
            emit({ gameId: gameDef.id, action: 'hotspot_tap', chosen: h.word, expected: h.word, correct: true, stayRound: true });
          };
        });
        wrap.querySelector('#cls-st-speak').onclick = () => {
          if (sw && sw.speakText) sw.speakText(pg.text, { pace: 'slow' });
        };
        wrap.querySelector('#cls-st-next').onclick = () => {
          playSfx('chime');
          if (ex.pageIdx < st.pages.length - 1) {
            ex.pageIdx += 1;
            drawCurrentState();
          } else {
            ex.mode = 'quiz';
            ex.quizIdx = 0;
            drawCurrentState();
          }
        };
        stageOuter.appendChild(wrap);
        container.appendChild(stageOuter);
        const clsScene = wrap.querySelector('.sw-scene-canvas');
        if (clsScene && sw && sw.attachParallax) sw.attachParallax(clsScene);
        return;
      }

      // Comprehension quiz phase inside classroom
      const qs = st.comprehension || [];
      const q = qs[ex.quizIdx];
      if (!q) {
        enterCompletedPhase(true);
        return;
      }
      setPrompt(`🎮 ควิซท้ายนิทาน (${ex.quizIdx + 1}/${qs.length}) — เลือกคำตอบที่ถูกต้อง!`);
      const qWrap = document.createElement('div');
      qWrap.className = 'sw-quiz-box';
      qWrap.style.width = '100%';
      qWrap.innerHTML = `
        <h3>${escHtml(q.promptEn || `${q.sentenceBefore || ''} _____ ${q.sentenceAfter || ''}`)}</h3>
        <div class="muted text-sm">${escHtml(q.promptTh || q.thHint || '')}</div>
        <div class="sw-quiz-options">
          ${(q.options || []).map((o, i) => `
            <button type="button" class="sw-quiz-opt" data-cls-qopt="${i}">
              <span class="em">${escHtml(o.emoji || '✨')}</span>
              <span>${escHtml(o.word || o.label || '')}</span>
            </button>
          `).join('')}
        </div>
      `;
      qWrap.querySelectorAll('[data-cls-qopt]').forEach((btn) => {
        btn.onclick = () => {
          const o = q.options[Number(btn.dataset.clsQopt)];
          if (o && o.correct) {
            btn.classList.add('correct');
            burstConfetti(18);
            playSfx('chime');
            emit({ gameId: gameDef.id, action: 'story_quiz_correct', chosen: o.word || o.label, expected: o.word || o.label, correct: true, stayRound: true });
            later(() => {
              ex.quizIdx += 1;
              if (ex.quizIdx >= qs.length) enterCompletedPhase(true);
              else drawCurrentState();
            }, 800);
          } else {
            btn.classList.add('wrong');
            playSfx('wrong');
            later(() => btn.classList.remove('wrong'), 450);
          }
        };
      });
      stageOuter.appendChild(qWrap);
      container.appendChild(stageOuter);
      return;
    }

    // ── 30. PHONICS BLENDING TRAIN (Synthetic Phonics!) ────────────────────
    if (gameDef.id === 'phonics-blender') {
      const words = Array.isArray(payload.words) ? payload.words : [];
      if (!words.length) {
        container.innerHTML = '<div class="card center" style="padding:24px;text-align:center">🚂 กำลังเตรียมรถไฟโฟนิกส์...</div>';
        return;
      }
      const ex = session.extraState;
      if (ex.wordIdx === undefined) ex.wordIdx = 0;
      if (!ex.tapped) ex.tapped = new Set();
      if (ex.blended === undefined) ex.blended = false;
      const w = words[ex.wordIdx];
      if (!w) {
        enterCompletedPhase(true);
        return;
      }
      state.currentSnapshot.visibleItems = words.map((x) => ({ word: x.word, emoji: x.emoji, clue: x.phonemes.map((p) => p.sound).join(' + ') }));
      state.currentSnapshot.currentTarget = { word: w.word, emoji: w.emoji, clue: `Blend ${w.phonemes.map((p) => p.tile).join('-')} to make ${w.word}` };
      setPrompt(`🚂 Phonics Blending Train (${ex.wordIdx + 1}/${words.length}) — แตะโบกี้ทีละเสียงแล้วกด Blend!`);

      const stageOuter = createStage('gs-world-phonics', '', true);
      const sw = window.BrightSpeakStoryWorld;
      const box = document.createElement('div');
      box.className = 'sw-train-stage';
      box.style.width = '100%';
      box.innerHTML = `
        <div class="sw-train-cars ${ex.blended ? 'blended' : ''}">
          ${w.phonemes.map((ph, i) => `
            <button type="button" class="sw-phoneme-car ${ex.tapped.has(i) ? 'tapped' : ''}" data-cls-ph="${i}">
              <span>${escHtml(ph.tile)}</span>
              <small>${escHtml(ph.sound)}</small>
            </button>
          `).join('')}
        </div>
        <div class="row center gap-sm">
          <button type="button" class="btn btn-gold btn-lg" id="cls-ph-blend">🚂 ${ex.blended ? `ฟังคำเต็ม: ${escHtml(w.word)}` : 'ผสมเสียงรวมคำ! (Blend!)'}</button>
          ${ex.blended ? `<button type="button" class="btn btn-primary btn-lg" id="cls-ph-next">${ex.wordIdx === words.length - 1 ? '🏆 จบด่าน!' : 'คำถัดไป ▶'}</button>` : ''}
        </div>
        ${ex.blended ? `
          <div class="sw-blend-reveal">
            <span class="em">${escHtml(w.emoji)}</span>
            <div style="text-align:left">
              <div style="font-size:1.5rem;font-weight:900">${escHtml(w.word)} <span style="color:#7c3aed;font-size:0.95rem">${escHtml(w.ipa || '')}</span></div>
              <div style="color:#059669;font-weight:700">🇹🇭 ${escHtml(w.th)}</div>
            </div>
          </div>
        ` : ''}
      `;
      box.querySelectorAll('[data-cls-ph]').forEach((btn) => {
        btn.onclick = () => {
          const i = Number(btn.dataset.clsPh);
          ex.tapped.add(i);
          btn.classList.add('tapped');
          playSfx('pop');
          if (sw && sw.speakText) sw.speakText(w.phonemes[i].speak || w.phonemes[i].tile, { pace: 'slow' });
        };
      });
      box.querySelector('#cls-ph-blend').onclick = () => {
        w.phonemes.forEach((_, i) => ex.tapped.add(i));
        ex.blended = true;
        playSfx('chime');
        burstConfetti(18);
        if (sw && sw.speakText) sw.speakText(`${w.phonemes.map((p) => p.speak).join(', ')}. ${w.word}!`, { pace: 'slow' });
        emit({ gameId: gameDef.id, action: 'phonics_blended', chosen: w.word, expected: w.word, correct: true, stayRound: true });
        drawCurrentState();
      };
      const nextBtn = box.querySelector('#cls-ph-next');
      if (nextBtn) {
        nextBtn.onclick = () => {
          ex.wordIdx += 1;
          ex.tapped = new Set();
          ex.blended = false;
          if (ex.wordIdx >= words.length) enterCompletedPhase(true);
          else drawCurrentState();
        };
      }
      stageOuter.appendChild(box);
      container.appendChild(stageOuter);
      return;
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
    getRoundToken,
    stopAll: () => runCleanups(),
    playSfx,
    checkMathAnswer,
    showMathHint,
    getMathLog: () => mathLog.slice(),
    resetMathLog: (entries = []) => { mathLog = Array.isArray(entries) ? entries.slice(0, 200) : []; }
  };
})();
