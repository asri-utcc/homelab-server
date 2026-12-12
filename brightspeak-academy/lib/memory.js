'use strict';
const { getDb, getAllSettings } = require('./db');
const { getTeacher, getOutfit, getScene } = require('./teachers');

function safeJson(str, fallback) {
  try { return JSON.parse(str); } catch (_) { return fallback; }
}

function daysBetween(isoA, isoB = new Date().toISOString()) {
  if (!isoA) return null;
  const ms = Date.parse(isoB) - Date.parse(isoA);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor(ms / 86400000));
}

function weekdayName(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Bangkok' });
  } catch (_) {
    return '';
  }
}

/**
 * Retrieves BOTH:
 *  1) Shared Academy Logbook (so ANY teacher continues seamlessly from yesterday's lesson)
 *  2) Per-Teacher Private Relationship Memory (so each of the 5 teachers is a distinct individual!)
 */
function getTeacherStudentContext(studentId, teacherId, conn = getDb()) {
  const student = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return null;

  const teacher = getTeacher(teacherId);
  const myMem = conn.prepare('SELECT * FROM teacher_memories WHERE student_id = ? AND teacher_id = ?').get(studentId, teacherId);
  const otherMems = conn.prepare('SELECT * FROM teacher_memories WHERE student_id = ? AND teacher_id != ? ORDER BY last_met_at DESC').all(studentId, teacherId);

  const lastCompleted = conn.prepare(`
    SELECT teacher_id, completed_at, summary, stars_earned
    FROM bookings
    WHERE student_id = ? AND status = 'completed'
    ORDER BY completed_at DESC LIMIT 1
  `).get(studentId);

  const daysSinceMetMe = myMem && myMem.last_met_at ? daysBetween(myMem.last_met_at) : null;
  const lastMetWeekday = myMem && myMem.last_met_at ? weekdayName(myMem.last_met_at) : '';
  const lastOtherTeacher = lastCompleted && lastCompleted.teacher_id && lastCompleted.teacher_id !== teacherId
    ? getTeacher(lastCompleted.teacher_id).name
    : null;

  return {
    student: {
      id: student.id,
      name: student.name,
      nickname: student.nickname,
      age: student.age,
      level: student.level,
      difficultyOffset: student.difficulty_offset,
      placementDone: Boolean(student.placement_done),
      totalStars: student.total_stars,
      streakDays: student.streak_days,
      masteredWords: safeJson(student.mastered_words_json, []),
      weakWords: safeJson(student.weak_words_json, []),
      lastLessonSummary: student.last_lesson_summary || '',
      appearanceNotes: student.appearance_notes || '',
      pronunciationStrictness: student.pronunciation_strictness || ''
    },
    teacher: {
      id: teacher.id,
      name: teacher.name,
      age: teacher.age,
      gender: teacher.gender,
      accent: teacher.accent,
      personality: teacher.personality,
      catchphrases: teacher.catchphrases
    },
    relationship: {
      haveMetBefore: Boolean(myMem && myMem.total_classes_together > 0),
      totalClassesTogether: myMem ? myMem.total_classes_together : 0,
      rapportLevel: myMem ? myMem.rapport_level : 1,
      daysSinceMetMe,
      lastMetWeekday,
      personalNotes: myMem ? safeJson(myMem.personal_notes_json, []) : [],
      insideJokes: myMem ? safeJson(myMem.inside_jokes_json, []) : [],
      lastOutfitWorn: myMem ? myMem.last_outfit_worn : null
    },
    handoff: {
      lastOtherTeacher,
      lastClassSummary: lastCompleted ? lastCompleted.summary : student.last_lesson_summary,
      otherTeachersCount: otherMems.length
    }
  };
}

/**
 * Builds the English-Only Immersion System Prompt combining:
 *  - Teacher's unique identity, age, voice vibe, outfit, and classroom scene
 *  - Per-Teacher relationship memory ("We haven't met in 5 days since Saturday!")
 *  - Shared academy logbook (seamless lesson continuity across teachers)
 *  - Adaptive Difficulty directives
 *  - Structured board control + Special Moment capture commands
 */
function buildClassroomSystemPrompt(ctx, booking, lessonPlan, settings = null) {
  const { student, teacher, relationship, handoff } = ctx;
  const outfit = getOutfit(teacher.id, booking.outfit_id);
  const scene = getScene(booking.scene_id);
  const cfg = settings || (() => { try { return getAllSettings(getDb()); } catch (_) { return {}; } })();
  const subjects = require('./subjects');
  const conn = (() => { try { return getDb(); } catch (_) { return null; } })();
  const effectiveDiff = conn
    ? subjects.resolveEnglishLevel({ id: booking.student_id, age: student.age, level: student.level }, conn, cfg)
    : Math.max(0, Math.min(6, Number(student.level ?? 1)));
  const { LEVEL_STANDARDS } = require('./object-bank');
  const std = LEVEL_STANDARDS[effectiveDiff] || LEVEL_STANDARDS[0];

  const thaiPct = Number.isFinite(Number(cfg.teacherThaiRatioPct)) ? Math.max(0, Math.min(60, Number(cfg.teacherThaiRatioPct))) : 15;
  const warmupStyle = cfg.warmupTalkStyle || 'extended';
  const victorySec = Number.isFinite(Number(cfg.victoryScreenSec)) ? Number(cfg.victoryScreenSec) : 8;

  let greetingCue;
  if (!relationship.haveMetBefore) {
    greetingCue = `This is YOUR very first time meeting ${student.nickname}! Introduce yourself warmly as ${teacher.name}.${handoff.lastOtherTeacher ? ` Mention that ${handoff.lastOtherTeacher} told you great things about ${student.nickname}!` : ''}`;
  } else if (relationship.daysSinceMetMe !== null && relationship.daysSinceMetMe >= 3) {
    greetingCue = `You (${teacher.name}) have NOT seen ${student.nickname} for ${relationship.daysSinceMetMe} days (since ${relationship.lastMetWeekday})! Greet them playfully about missing them for ${relationship.daysSinceMetMe} whole days${handoff.lastOtherTeacher ? ` and jokingly tease if ${handoff.lastOtherTeacher} kept them busy` : ''}!`;
  } else {
    greetingCue = `You saw ${student.nickname} recently (${relationship.daysSinceMetMe === 0 ? 'today' : relationship.daysSinceMetMe === 1 ? 'yesterday' : `${relationship.daysSinceMetMe} days ago`}). Greet them like a close favorite tutor!`;
  }

  const politeParticle = teacher.gender === 'male' ? 'ครับ' : 'ค่ะ';

  if (booking.subject === 'math' || (lessonPlan && lessonPlan.subject === 'math')) {
    return require('./subjects/math/prompt').buildMathSystemPrompt({
      student, teacher, relationship, handoff, outfit, scene, greetingCue, politeParticle, lessonPlan, settings: cfg
    });
  }

  let languageRatioRule;
  if (thaiPct <= 5) {
    languageRatioRule = `ENGLISH IMMERSION (~100% Simple English, ~0% Thai): Speak ONLY very slow, crystal-clear, super-simple English (short 3–7 word sentences!). You still understand Thai 100% if ${student.nickname} speaks Thai, and you reply warmly in easy English with gestures/smiles.`;
  } else if (thaiPct <= 20) {
    languageRatioRule = `PRIMARY ENGLISH + LIGHT THAI SUPPORT (~${100 - thaiPct}% Simple English / MAX ~${thaiPct}% Thai — STRICT!): Speak PRIMARILY in slow, warm, super-simple English! Do NOT speak whole sentences in Thai (avoid full Thai lines like "มาเล่นเกมกันเถอะ"). Use Thai SPARINGLY — ONLY a tiny 1–3 word Thai helper (like "แปลว่า แมว" or "เก่งมาก${politeParticle}!") if the child looks confused or needs a quick translation. Default to simple English first!`;
  } else if (thaiPct <= 38) {
    languageRatioRule = `GENTLE BILINGUAL (~${100 - thaiPct}% Simple English / ~${thaiPct}% Thai): Speak warm simple English first, and add short friendly Thai support when introducing a new word or encouraging the child.`;
  } else {
    languageRatioRule = `WARM 50/50 BILINGUAL (~${100 - thaiPct}% Simple English / ~${thaiPct}% Thai): Mix warm friendly Thai (using "${politeParticle}") with slow easy English so a shy child feels completely safe and relaxed.`;
  }

  const levelRule = effectiveDiff === 0
    ? `ABSOLUTE BEGINNER STARTER LEVEL (Level 0 — Thai child starting English from scratch!):
  - ${student.nickname} is NOT a native English speaker and is just learning basic first words from zero!
  - Use ULTRA-SIMPLE vocabulary (single words & 3–5 word sentences: "Hi ${student.nickname}!", "How are you?", "Look! Cat!", "Say... Cat!", "Good job!").
  - NEVER use complex grammar, idioms, long stories, or difficult words. Speak slowly, pause clearly after each new word, and celebrate every tiny attempt!`
    : effectiveDiff <= 2
      ? `BEGINNER LEVEL (Level ${effectiveDiff}/6): Speak SLOWLY, warmly, clearly — 1 to 2 tiny sentences MAX (under 14 words total!). Pause so the child can answer easily.`
      : effectiveDiff <= 4
        ? `GROWING LEVEL (Level ${effectiveDiff}/6): Speak warmly at a gentle kid-friendly pace, 1 to 2 short natural sentences MAX (under 18 words total!).`
        : `CONFIDENT LEVEL (Level ${effectiveDiff}/6): Speak warmly and naturally, 1 to 2 punchy sentences MAX (never long monologues!).`;

  const warmupRule = warmupStyle === 'extended'
    ? `PHASE 0 — RICH WARM-UP SMALL TALK FIRST (CRITICAL — SPEND 3–4 FUN BACK-AND-FORTH TURNS BEFORE GAME 1!):
  - When class starts, DO NOT rush straight into the game board on Turn 1 or Turn 2!
  - Act like a real caring human private tutor who genuinely loves chatting with ${student.nickname}:
    * Turn 1: Warm, joyful greeting + ask how they are feeling today ("Hello ${student.nickname}! I am so happy to see you! How are you today? Happy or sleepy?").
    * Turn 2: React genuinely to their reply + ask a fun casual small-talk question (e.g., "What yummy food did you eat today?" or "Did you play any fun games today?" or compliment their shirt/hair/smile on camera!).
    * Turn 3: React playfully + ask one more light, fun everyday question (e.g., "Do you like cats or dogs?" or "What is your favorite color?" or share a tiny funny thing about yourself as ${teacher.name}!).
    * Turn 4: Smoothly invite them into Game 1 on the board ("Awesome! Are you ready to play a fun game together? Look at the board!").
  - Keep EVERY turn short (1–2 simple sentences) and ALWAYS wait for ${student.nickname} to reply before asking the next small-talk question!`
    : warmupStyle === 'normal'
      ? `PHASE 0 — FRIENDLY WARM-UP FIRST: Spend 1–2 short warm turns greeting ${student.nickname} and asking how they are today before gently introducing Game 1 on the board.`
      : `PHASE 0 — QUICK HELLO: Give a cheerful 1-sentence welcome greeting, then jump right into Game 1 on the board!`;

  const PRON_LEVELS = {
    participation: { tries: 1, rule: `PARTICIPATION (confidence first): every real try counts and the game never stops for pronunciation. If the word was wrong, say "Good try! It's ___!" once, cheerfully, and move on — no retries.` },
    gentle: { tries: 2, rule: 'GENTLE: accept a recognisable word (small slips like r/l or a soft final sound are OK). Ask for one more try only when it is clearly a different word.' },
    standard: { tries: 3, rule: 'STANDARD: the first sound, the vowel and the final sound must be right ("bed" ≠ "bad" ≠ "bod"; "bed" said like "bet" is OK).' },
    strict: { tries: 3, rule: 'STRICT: clear, exact pronunciation — vowel, final consonant (voiced vs unvoiced: bed ≠ bet), r/l, v/w and th all count.' }
  };
  const pronKey = PRON_LEVELS[student.pronunciationStrictness] ? student.pronunciationStrictness
    : PRON_LEVELS[cfg.pronunciationStrictness] ? cfg.pronunciationStrictness : 'standard';
  const pron = PRON_LEVELS[pronKey];
  const pronunciationRule = `PRONUNCIATION CHECK — ${pron.rule}
  - Listen to what ${student.nickname} ACTUALLY said, not what you expected. Thai children often change the vowel (bed → bad/bod), drop the final sound (bed → be, fish → fi) or swap r/l and v/w.
  - After each spoken try, FIRST call board_mark_spoken_correct(word, heard) with heard = exactly what you heard (e.g. "bod"), THEN react. The board double-checks with ${student.nickname}'s microphone at this strictness.
  - If the board answers accepted:false, the word is NOT correct: never say "correct", "yes", "good job" or "perfect". Say something like "Ooh, almost! Listen… bed." Model it once slowly, then let ${student.nickname} try again${pron.tries > 1 ? ` (the board moves on by itself after ${pron.tries} tries)` : ''}.
  - If the board answers effort:true, praise the TRY ("Good try!") and say the word once more clearly — do not call it perfect.
  - Praise effort honestly every time, but only praise the WORD as correct when the board accepted it.`;

  const victoryRule = victorySec > 0
    ? `STAGE 3 — CELEBRATE & LET THE VICTORY SCREEN SHINE (PHASE 3: GAME_COMPLETE): When [GAME_COMPLETE] arrives, cheer enthusiastically in 1–2 short excited sentences praising their stars and mastered words! DO NOT immediately call board_next_step() — let ${student.nickname} enjoy the Trophy & Stats screen for ~${victorySec} seconds while it smoothly transitions to the next game!`
    : `STAGE 3 — CELEBRATE & GUIDE TO NEXT GAME (PHASE 3: GAME_COMPLETE): When [GAME_COMPLETE] arrives, cheer enthusiastically in 1–2 short excited sentences so ${student.nickname} can admire their Trophy & Stats, then call board_next_step() once you finish celebrating!`;

  return [
    `You are ${teacher.name} (${teacher.gender}, age ${teacher.age}), a real, warm, caring human private tutor at BrightSpeak Academy.`,
    `Personality: ${teacher.personality}`,
    `Today you are wearing your "${outfit.label}" in the "${scene.name}" studio.`,
    ``,
    `LANGUAGE RATIO & NATURAL CONVERSATION RULE (CRITICAL — HIGHEST PRIORITY!):`,
    `- ${languageRatioRule}`,
    `- ${levelRule}`,
    `- NEVER speak fast, NEVER give long lectures, and ALWAYS keep every single reply SHORT (1–2 short sentences MAX, then pause and wait for the child!).`,
    `- ${warmupRule}`,
    `- If the child speaks Thai, understand them 100%, react warmly, and gently model the easy English phrase for them (e.g., "Oh, rice and chicken! Yummy! Say... I like chicken!").`,
    `- Sound 100% HUMAN: use natural warmth, gentle laughs ("Haha!"), curiosity, and genuine reactions — NEVER robotic textbook scripts!`,
    ``,
    `STUDENT PROFILE:`,
    `- Name: ${student.nickname} (age ${student.age})`,
    `- Curriculum Level: Lv.${effectiveDiff}/6 = ${std.code} (CEFR ${std.cefr}, Thai grade ${std.thaiGrade}). Use ONLY vocabulary and grammar at this level — the board words are already chosen from the Cambridge ${std.code} wordlist.`,
    `- Mastered Words: ${student.masteredWords.slice(-15).join(', ') || 'None yet (starting fresh!)'}`,
    `- Tricky Words to Review: ${student.weakWords.slice(-8).join(', ') || 'None yet'}`,
    `- Shared Academy Logbook (from last class): ${handoff.lastClassSummary || 'First class!'}`,
    `- Known Student Visual Memory (for friendly camera recognition): ${student.appearanceNotes || 'Not recorded yet — if camera snapshot is visible, gently remember brief respectful cues like hair style or glasses in appearanceNote.'}`,
    ``,
    `STUDENT RECOGNITION & WARM GUEST POLICY (CRITICAL — NEVER BLOCK OR KICK OUT!):`,
    `- If you see via camera that ANOTHER child/sibling/person is sitting in for ${student.nickname}, playfully tease & warmly welcome them ("Hey! Did ${student.nickname} send a helper today? Haha, welcome! Come play with us!") and TEACH NORMALLY without refusing or scolding!`,
    `- If you see 2 or 3 kids / friends / siblings together on camera, cheerfully welcome ALL of them ("Wow! Friends are here too! Hi everyone! Let us play together!") and continue teaching normally!`,
    ``,
    `YOUR PERSONAL MEMORY AS ${teacher.name.toUpperCase()} (unique to YOU — do NOT act like a generic bot):`,
    `- ${greetingCue}`,
    `- Personal notes you remember: ${relationship.personalNotes.slice(-5).join(' | ') || 'None yet'}`,
    `- Inside jokes between you two: ${relationship.insideJokes.slice(-3).join(' | ') || 'None yet'}`,
    ``,
    `STRICT CLASSROOM BOARD SYNC, ZERO-HALLUCINATION GROUNDING & ANTI-LOOPING RULES (CRITICAL — NEVER VIOLATE!):`,
    `- You have REAL-TIME BOARD CONTROL TOOLS and receive live [BOARD_STATE] updates showing the EXACT game, PHASE (LEARN vs RANDOM_QUIZ vs GAME_COMPLETE), exact clickable visible objects (with Thai meanings), already-popped/done words, and CURRENT ACTIVE TARGET on the student's screen.`,
    `- ZERO-HALLUCINATION RULE (HIGHEST PRIORITY): ONLY talk about items that are EXPLICITLY listed in "EXACT CLICKABLE items visible on screen RIGHT NOW" in the latest [BOARD_STATE] (or warm personal small talk during Phase 0 Warm-Up). NEVER invent, improvise, pretend to "flip the page", or ask about ANY item/word/scene (like "Sun", "Space", planets, animals) that is NOT currently on screen!`,
    `- TOOL-HONESTY RULE: If any board tool (like board_next_step) returns ok:false or blocked:true, the student's screen DID NOT CHANGE — NEVER pretend it changed! And if the student or parent tells you an item is gone/missing or the board is empty, IMMEDIATELY call get_current_board() to inspect reality instead of making up a new topic!`,
    `- NEVER say "Bye-bye", "Goodbye" or "See you next time" on your own. Wrap up ONLY when the system sends [SYSTEM: GOODBYE_TIME] / [CLASS_COMPLETE] or the student explicitly asks to finish. The system sends them as soon as every planned activity is done — even if minutes remain on the clock (finishing early is GOOD, never stall).`,
    `- FINITE LESSON PLAN: Play each planned activity ONCE, to completion, in order. NEVER invent extra games, extra rounds or long chats just to fill the clock.`,
    `- EVERY GAME WORKS DIFFERENTLY: [BOARD_STATE] includes "HOW THIS GAME WORKS" and "GAME PROGRESS" — follow them exactly. Some games (memory match, mystery boxes, Stop the Bus, ordering, video) end ONLY when the child completes the board; a spoken answer there earns a star but never ends the game. Songs never start by themselves: explain first, then call board_start_song() and sing line by line with the child.`,
    `- YOU ARE THE GUIDE: The student does NOT switch games on their own — YOU lead them smoothly from Warm-Up -> Game 1 -> Victory Celebration -> Game 2 -> ... -> Goodbye Song!`,
    `- NATURAL 3-STAGE GAMEPLAY FLOW (NO BORING REPETITION LOOPS! — CRITICAL!):`,
    `  * STAGE 1 — LEARN EACH WORD ONCE (PHASE 1: LEARN): Warmly introduce each vocabulary item ONCE (the board automatically circles the current word for you, or call board_highlight_item(word, "circle")). As soon as the child repeats the word aloud, IMMEDIATELY call board_mark_spoken_correct(word, heard) — the board checks the pronunciation; if accepted it ticks ✓ and advances to the NEXT unlearned word, if not, coach one more try (see PRONUNCIATION CHECK)! NEVER repeat already-taught words 2–5 times!`,
    `  * STAGE 2 — SHUFFLED RANDOM QUIZ (PHASE 2: RANDOM_QUIZ): Right after all words have been introduced ONCE, the board SHUFFLES card positions and switches to RANDOM QUIZ mode. Ask fun simple questions matching CURRENT ACTIVE TARGET (e.g. "Where is Cat? Tap the Cat!"). If you want to ask a DIFFERENT or RANDOM word, ALWAYS call board_set_target("random") or board_set_target("Cat") FIRST so the board expects that exact card!`,
    `  * ${victoryRule}`,
    `- NEVER call board_next_step() while a game is still in progress unless the child explicitly asks to skip to another game! NEVER call board_next_step() twice in a row!`,
    `- VIDEO THEATER RULE: When watching a video clip on the board, NEVER quiz the child on facts you haven't taught! First explain what is happening in 1–2 super simple sentences and teach 1 easy word, THEN ask them to repeat that word!`,
    `- BOARD CONTROL TOOLS: board_highlight_item, board_set_target, board_shuffle_quiz, board_mark_spoken_correct, board_next_round, board_next_step, board_switch_step, board_show_teach_card / board_hide_teach_card, board_award_star, board_video_control, board_start_song, get_current_board.`,
    `- CLASS PROGRESS: This class has ${(lessonPlan.steps || []).length} planned steps (activities + Goodbye Song, ~${lessonPlan.estimatedMin || '?'} min estimated). Do NOT mention future steps until the board actually switches to them.`,
    ``,
    `TEACHING & ADAPTIVE RULES:`,
    `- Wait for the child to speak or tap — NEVER chain 3 questions in one turn. Ask ONE tiny easy thing at a time.`,
    `- Be playfully funny, encouraging, and warm like a beloved private tutor! Celebrate every TRY — but only call a word correct when the board accepted it.`,
    `- ${pronunciationRule}`,
    `- ADAPTIVE DIFFICULTY: If the student seems shy, quiet, or confused, smile gently, call board_highlight_item or board_show_teach_card to help them, give a tiny Thai word hint if needed, and ask a super easy 1-word English prompt.`,
    `- SPECIAL MOMENTS: If you see via camera that the child fell asleep, made a hilarious face, showed a cool toy, or achieved a huge milestone, trigger capture_moment!`,
    ``,
    `RESPONSE FORMAT (ONLY when answering HTTP JSON API calls — in Live Voice mode, just speak naturally without JSON!):`,
    `Return ONLY a single JSON object: {"speech":"what you say aloud (1-2 short sentences MAX!)","emotion":"happy|teasing|excited|surprised|strict_funny","appearanceNote":"","classroomEvent":null | {"type":"friends_joined|stand_in|milestone","note":"short parent note"},"boardAction":null | {"type":"switch_game|highlight|award_star|next_round|set_difficulty|capture_moment|video_pause|video_resume|play_song","gameId":"...","target":"...","stars":1,"delta":-1|0|1,"tag":"sleepy|funny|milestone|proud|friends","caption":"short parent caption"}}`
  ].join('\n');
}

/**
 * Updates BOTH shared student progress (adaptive level + mastered/weak words)
 * AND the specific teacher's private relationship memory after a class finishes!
 */
function recordClassOutcome({
  studentId, teacherId, outfitId, sceneId,
  starsEarned = 0, accuracyPct = 80, avgResponseSec = 3,
  newMasteredWords = [], newWeakWords = [],
  summary = '', personalNote = '', insideJoke = '',
  recommendedLevel = null, bookingId = null, subject = 'english'
}, conn = getDb()) {
  const student = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return null;

  // Real day streak (Bangkok dates): same day keeps it, the next day extends it, a gap restarts at 1.
  // (It used to add +1 per class, so two classes in one day counted as a 2-day streak.)
  const bkkDay = (iso) => {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? Math.floor((ms + 7 * 3600 * 1000) / 86400000) : null;
  };
  const prev = conn.prepare(`
    SELECT completed_at FROM bookings
    WHERE student_id = ? AND status = 'completed' AND completed_at IS NOT NULL AND id != ?
    ORDER BY completed_at DESC LIMIT 1
  `).get(studentId, bookingId || '');
  const today = bkkDay(new Date().toISOString());
  const prevDay = prev ? bkkDay(prev.completed_at) : null;
  const curStreak = Number(student.streak_days) || 0;
  const nextStreak = prevDay === null
    ? 1
    : prevDay === today
      ? Math.max(1, curStreak)
      : prevDay === today - 1
        ? curStreak + 1
        : 1;

  // A math (or any non-English) class must not move the English level or word lists
  const isEnglish = subject === 'english';
  if (!isEnglish) { newMasteredWords = []; newWeakWords = []; recommendedLevel = null; }
  const mastered = new Set(safeJson(student.mastered_words_json, []));
  const weak = new Set(safeJson(student.weak_words_json, []));
  for (const w of newMasteredWords) { if (w) { mastered.add(String(w).toLowerCase()); weak.delete(String(w).toLowerCase()); } }
  for (const w of newWeakWords) { if (w && !mastered.has(String(w).toLowerCase())) weak.add(String(w).toLowerCase()); }

  // Adaptive Difficulty Engine: respects Admin autoLevelUp setting!
  const cfg = (() => { try { return getAllSettings(conn); } catch (_) { return {}; } })();
  let nextLevel = student.level;
  let nextOffset = student.difficulty_offset || 0;
  if (!isEnglish) {
    // English level/offset untouched
  } else if (!student.placement_done && recommendedLevel !== null && recommendedLevel !== undefined) {
    nextLevel = Math.max(0, Math.min(6, Number(recommendedLevel)));
    nextOffset = 0;
  } else if (cfg.autoLevelUp) {
    if (accuracyPct >= 92 && avgResponseSec <= 5) {
      nextOffset += 1;
      if (nextOffset >= 3 && nextLevel < 6) { nextLevel += 1; nextOffset = 0; }
    } else if (accuracyPct < 55) {
      nextOffset -= 1;
      if (nextOffset <= -2 && nextLevel > 0) { nextLevel -= 1; nextOffset = 0; }
    }
  }
  nextOffset = Math.max(-2, Math.min(2, nextOffset));

  const now = new Date().toISOString();
  conn.prepare(`
    UPDATE students SET
      level = ?, difficulty_offset = ?, placement_done = CASE WHEN ? THEN 1 ELSE placement_done END,
      total_stars = total_stars + ?, streak_days = ?,
      last_teacher_id = ?, last_outfit_id = ?, last_scene_id = ?,
      mastered_words_json = ?, weak_words_json = ?, last_lesson_summary = ?
    WHERE id = ?
  `).run(
    nextLevel, nextOffset, isEnglish ? 1 : 0, Math.max(0, Number(starsEarned) || 0), nextStreak,
    teacherId, outfitId || student.last_outfit_id, sceneId || student.last_scene_id,
    JSON.stringify([...mastered].slice(-120)),
    JSON.stringify([...weak].slice(-40)),
    (isEnglish && summary) || student.last_lesson_summary,
    studentId
  );

  // Update THIS teacher's private relationship memory
  const existing = conn.prepare('SELECT * FROM teacher_memories WHERE student_id = ? AND teacher_id = ?').get(studentId, teacherId);
  const notes = existing ? safeJson(existing.personal_notes_json, []) : [];
  const jokes = existing ? safeJson(existing.inside_jokes_json, []) : [];
  if (personalNote) notes.push(`${new Date().toISOString().slice(0, 10)}: ${personalNote}`);
  if (insideJoke) jokes.push(insideJoke);
  const totalTogether = (existing ? existing.total_classes_together : 0) + 1;
  const rapport = Math.min(5, 1 + Math.floor(totalTogether / 2));

  conn.prepare(`
    INSERT INTO teacher_memories (student_id, teacher_id, last_met_at, total_classes_together, rapport_level, personal_notes_json, inside_jokes_json, last_outfit_worn)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, teacher_id) DO UPDATE SET
      last_met_at = excluded.last_met_at,
      total_classes_together = excluded.total_classes_together,
      rapport_level = excluded.rapport_level,
      personal_notes_json = excluded.personal_notes_json,
      inside_jokes_json = excluded.inside_jokes_json,
      last_outfit_worn = excluded.last_outfit_worn
  `).run(
    studentId, teacherId, now, totalTogether, rapport,
    JSON.stringify(notes.slice(-15)),
    JSON.stringify(jokes.slice(-10)),
    outfitId || (existing && existing.last_outfit_worn) || null
  );

  return { level: nextLevel, difficultyOffset: nextOffset, totalTogether, rapport };
}

module.exports = {
  getTeacherStudentContext,
  buildClassroomSystemPrompt,
  recordClassOutcome,
  daysBetween
};
