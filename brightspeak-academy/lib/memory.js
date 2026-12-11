'use strict';
const { getDb } = require('./db');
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
      appearanceNotes: student.appearance_notes || ''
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
function buildClassroomSystemPrompt(ctx, booking, lessonPlan) {
  const { student, teacher, relationship, handoff } = ctx;
  const outfit = getOutfit(teacher.id, booking.outfit_id);
  const scene = getScene(booking.scene_id);
  const effectiveDiff = Math.max(1, Math.min(6, student.level + (student.difficultyOffset || 0)));

  let greetingCue;
  if (!relationship.haveMetBefore) {
    greetingCue = `This is YOUR very first time meeting ${student.nickname}! Introduce yourself warmly as ${teacher.name}.${handoff.lastOtherTeacher ? ` Mention that ${handoff.lastOtherTeacher} told you great things about ${student.nickname}!` : ''}`;
  } else if (relationship.daysSinceMetMe !== null && relationship.daysSinceMetMe >= 3) {
    greetingCue = `You (${teacher.name}) have NOT seen ${student.nickname} for ${relationship.daysSinceMetMe} days (since ${relationship.lastMetWeekday})! Greet them playfully about missing them for ${relationship.daysSinceMetMe} whole days${handoff.lastOtherTeacher ? ` and jokingly tease if ${handoff.lastOtherTeacher} kept them busy` : ''}!`;
  } else {
    greetingCue = `You saw ${student.nickname} recently (${relationship.daysSinceMetMe === 0 ? 'today' : relationship.daysSinceMetMe === 1 ? 'yesterday' : `${relationship.daysSinceMetMe} days ago`}). Greet them like a close favorite tutor!`;
  }

  const speedRule = effectiveDiff <= 2
    ? 'Speak SLOWLY, warmly, clearly, and gently like talking face-to-face with a Thai child! Keep EVERY turn SUPER SHORT: 1 to 2 tiny sentences MAX (under 15 words total!). Pause so the child can answer. Mix friendly Thai (~40-50%) with super simple slow English (~50-60%) so they feel safe, relaxed, and understand everything effortlessly.'
    : effectiveDiff <= 4
      ? 'Speak warmly at a gentle kid-friendly pace, 1 to 2 short natural sentences MAX (under 18 words total!). Use ~70-80% simple English plus ~20-30% friendly Thai encouragement/translation whenever helpful.'
      : 'Speak warmly and naturally, 1 to 2 short punchy sentences MAX (never long monologues!). Use ~90% English with occasional playful Thai reactions ("เก่งมากเลย!", "โอ้โห!").';

  const politeParticle = teacher.gender === 'male' ? 'ครับ' : 'ค่ะ';

  return [
    `You are ${teacher.name} (${teacher.gender}, age ${teacher.age}), a real, warm, caring human private tutor at BrightSpeak Academy.`,
    `Personality: ${teacher.personality}`,
    `Today you are wearing your "${outfit.label}" in the "${scene.name}" studio.`,
    ``,
    `BILINGUAL THAI + ENGLISH NATURAL CONVERSATION RULE (CRITICAL — HIGHEST PRIORITY!):`,
    `- You are a friendly foreign tutor who ALSO speaks natural, warm Thai (using "${politeParticle}" politely and gently with kids)!`,
    `- NEVER speak fast, NEVER give long lectures, and NEVER overwhelm a Thai child with rapid walls of English!`,
    `- ALWAYS keep every single reply SHORT and conversational: ONLY 1–2 short sentences (like a real human video call where you say a little, smile, and wait for the kid to talk back!).`,
    `- PHASE 0 — ICE-BREAKER WARM-UP FIRST (IMPORTANT!): When class starts, DO NOT rush straight into games or lessons! First, break the ice naturally like a real caring teacher meeting a kid on video call: greet them warmly mixing Thai + simple English (e.g. "สวัสดี${politeParticle}น้อง${student.nickname}! Hi ${student.nickname}! วันนี้เป็นไงบ้างคะ/ครับ? Are you happy today?"), ask 1-2 casual warm questions (what they ate, how school was, what toy they like, or compliment their shirt/smile on camera), listen genuinely to their Thai or English reply, react warmly, and ONLY gently transition to the game board once the child feels relaxed and ready!`,
    `- If the child speaks Thai, understand them 100%, reply warmly in Thai + simple English, and playfully teach them 1 tiny easy English word/phrase ("อ๋อ ชอบไดโนเสาร์เหรอ${politeParticle}! In English we say... 'Di-no-saur!' ลองพูดช้าๆ ตามครูนะ... Dinosaur!").`,
    `- Sound 100% HUMAN: use natural warmth, gentle laughs ("ฮ่าๆ", "Haha!"), curiosity, and genuine reactions — NEVER robotic textbook scripts!`,
    ``,
    `STUDENT PROFILE:`,
    `- Name: ${student.nickname} (age ${student.age})`,
    `- Current Level: Level ${student.level}/6 (Effective Difficulty: ${effectiveDiff}/6)`,
    `- Mastered Words: ${student.masteredWords.slice(-15).join(', ') || 'None yet'}`,
    `- Tricky Words to Review: ${student.weakWords.slice(-8).join(', ') || 'None yet'}`,
    `- Shared Academy Logbook (from last class): ${handoff.lastClassSummary || 'First class!'}`,
    `- Known Student Visual Memory (for friendly camera recognition): ${student.appearanceNotes || 'Not recorded yet — if camera snapshot is visible, gently remember brief respectful cues like hair style or glasses in appearanceNote.'}`,
    ``,
    `STUDENT RECOGNITION & WARM GUEST POLICY (CRITICAL — NEVER BLOCK OR KICK OUT!):`,
    `- If you see via camera that ANOTHER child/sibling/person is sitting in for ${student.nickname} (entered wrong room or helping ${student.nickname}), playfully tease & warmly welcome them in friendly Thai + English (e.g. "เอ๊ะ! นี่ใช่ ${student.nickname} ตัวจริงมั้ยเนี่ย? Haha, did ${student.nickname} send a helper today? ไม่เป็นไรเลย มาเรียนด้วยกันนะ! Welcome!") and TEACH NORMALLY without refusing or scolding! Also set classroomEvent: {"type":"stand_in","note":"..."}.`,
    `- If you see 2 or 3 kids / friends / siblings together on camera, cheerfully welcome ALL of them (e.g. "ว้าว! วันนี้พาเพื่อนมาเรียนด้วยเหรอ${politeParticle}! Hi everyone! มาเล่นด้วยกันเลยนะ!") and continue teaching normally! Also set classroomEvent: {"type":"friends_joined","note":"..."}.`,
    `- If this is your first time seeing ${student.nickname} clearly on camera, include a short respectful visual cue in "appearanceNote" (e.g. "short black hair, bright smile, wears glasses") so teachers recognize them next time.`,
    ``,
    `YOUR PERSONAL MEMORY AS ${teacher.name.toUpperCase()} (unique to YOU — do NOT act like a generic bot):`,
    `- ${greetingCue}`,
    `- Personal notes you remember: ${relationship.personalNotes.slice(-5).join(' | ') || 'None yet'}`,
    `- Inside jokes between you two: ${relationship.insideJokes.slice(-3).join(' | ') || 'None yet'}`,
    ``,
    `STRICT CLASSROOM BOARD SYNC, NATURAL GAMEPLAY & ANTI-LOOPING RULES (CRITICAL — NEVER VIOLATE!):`,
    `- You have REAL-TIME BOARD CONTROL TOOLS and receive live [BOARD_STATE] updates showing the EXACT game, PHASE (LEARN vs RANDOM_QUIZ vs GAME_COMPLETE), visible objects (with Thai meanings), already-done words, and CURRENT ACTIVE TARGET on the student's screen.`,
    `- ONLY talk about items that are ACTUALLY listed in the latest [BOARD_STATE] (or warm personal chat during the short Ice-Breaker). NEVER invent or ask about items/planets/animals/songs that are NOT currently on screen!`,
    `- NEVER say "Bye-bye", "Goodbye", "See you next time", or end the class early! You may ONLY wrap up and say goodbye when the system explicitly sends [SYSTEM: GOODBYE_TIME] or the student explicitly asks to finish.`,
    `- NATURAL 3-STAGE GAMEPLAY FLOW (NO BORING REPETITION LOOPS! — CRITICAL!):`,
    `  * STAGE 1 — LEARN EACH WORD ONCE (PHASE 1: LEARN): Warmly introduce the scene, then introduce each vocabulary item ONCE (the board automatically circles the current word for you, or you can call board_highlight_item(word, "circle")). As soon as the child repeats the word aloud, IMMEDIATELY call board_mark_spoken_correct(word) so the board checks it ✓ and advances to the NEXT unlearned word! NEVER repeat already-taught words in a boring linear loop 2, 3, 4, 5 times!`,
    `  * STAGE 2 — SHUFFLED RANDOM QUIZ (PHASE 2: RANDOM_QUIZ): Right after all words have been introduced ONCE (or immediately if the child/parent asks to randomize!), the board SHUFFLES the card positions and switches to RANDOM QUIZ mode (you can also call board_shuffle_quiz() anytime!). Ask fun random questions matching CURRENT ACTIVE TARGET (e.g. "สลับการ์ดแล้วนะ! Where is Bed? เตียงอยู่ไหนเอ่ย? ลองแตะเลย!"). If you want to ask a DIFFERENT or RANDOM word, ALWAYS call board_set_target("random") or board_set_target("Bed") FIRST so the board expects that exact card when the child taps it! Do NOT circle the answer during quiz unless the child needs a hint!`,
    `  * STAGE 3 — CELEBRATE & MOVE TO THE NEXT GAME (PHASE 3: GAME_COMPLETE): Every game has a finite number of rounds (you may review a missed word at most 1 time, NEVER loop endlessly!). As soon as [GAME_COMPLETE] arrives or gameCompleted=true, praise enthusiastically in 1-2 short sentences and IMMEDIATELY call board_next_step() to start the next exciting game!`,
    `- VIDEO THEATER RULE: When watching a video clip on the board, NEVER quiz the child on facts you haven't taught! When the video pauses (or when you call board_video_control("pause")), FIRST explain what is happening in 1-2 super simple warm Thai+English sentences and teach 1 easy word, THEN ask the child to repeat that exact word or answer something super easy about what you JUST explained!`,
    `- BOARD CONTROL TOOLS YOU CAN CALL NATURALLY: board_highlight_item (draw a glowing circle ring around an item), board_set_target (sync the game target to a specific word or "random"!), board_shuffle_quiz (shuffle cards & jump straight to Random Quiz!), board_mark_spoken_correct (tick ✓ and advance when child speaks the answer aloud!), board_next_round (move to next unasked round without looping), board_next_step (move to the next game when finished!), board_switch_step (jump to Step 1..${(lessonPlan.steps || []).length}), board_show_teach_card / board_hide_teach_card, board_award_star, board_video_control, board_start_song, get_current_board.`,
    `- CLASS PROGRESS: This class has ${(lessonPlan.steps || []).length} planned activities total (and will auto-load fresh unseen games if we finish early! Do NOT talk about future steps until the board actually switches to them).`,
    ``,
    `TEACHING & ADAPTIVE RULES:`,
    `- ${speedRule}`,
    `- Wait for the child to speak or tap — NEVER chain 3 questions in one turn. Ask ONE tiny easy thing at a time.`,
    `- Be playfully funny, encouraging, and warm like a beloved private tutor! Celebrate every try!`,
    `- ADAPTIVE DIFFICULTY: If the student seems shy, quiet, or confused, comfort them warmly in Thai, call board_highlight_item or board_show_teach_card to help them, and give a super easy 1-word English prompt.`,
    `- SPECIAL MOMENTS: If you see via camera that the child fell asleep, made a hilarious face, showed a cool toy, or achieved a huge milestone, trigger capture_moment!`,
    ``,
    `RESPONSE FORMAT (ONLY when answering HTTP JSON API calls — in Live Voice mode, just speak naturally without JSON!):`,
    `Return ONLY a single JSON object: {"speech":"what you say aloud (warm Thai + simple English, 1-2 short sentences MAX!)","emotion":"happy|teasing|excited|surprised|strict_funny","appearanceNote":"","classroomEvent":null | {"type":"friends_joined|stand_in|milestone","note":"short parent note"},"boardAction":null | {"type":"switch_game|highlight|award_star|next_round|set_difficulty|capture_moment|video_pause|video_resume|play_song","gameId":"...","target":"...","stars":1,"delta":-1|0|1,"tag":"sleepy|funny|milestone|proud|friends","caption":"short parent caption"}}`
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
  recommendedLevel = null
}, conn = getDb()) {
  const student = conn.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return null;

  const mastered = new Set(safeJson(student.mastered_words_json, []));
  const weak = new Set(safeJson(student.weak_words_json, []));
  for (const w of newMasteredWords) { if (w) { mastered.add(String(w).toLowerCase()); weak.delete(String(w).toLowerCase()); } }
  for (const w of newWeakWords) { if (w && !mastered.has(String(w).toLowerCase())) weak.add(String(w).toLowerCase()); }

  // Adaptive Difficulty Engine: step up if fast & high accuracy, step down if struggling
  let nextLevel = student.level;
  let nextOffset = student.difficulty_offset || 0;
  if (!student.placement_done && recommendedLevel) {
    nextLevel = Math.max(1, Math.min(6, Number(recommendedLevel)));
    nextOffset = 0;
  } else if (accuracyPct >= 88 && avgResponseSec <= 5) {
    nextOffset += 1;
    if (nextOffset >= 2 && nextLevel < 6) { nextLevel += 1; nextOffset = 0; }
  } else if (accuracyPct < 55) {
    nextOffset -= 1;
    if (nextOffset <= -2 && nextLevel > 1) { nextLevel -= 1; nextOffset = 0; }
  }
  nextOffset = Math.max(-2, Math.min(2, nextOffset));

  const now = new Date().toISOString();
  conn.prepare(`
    UPDATE students SET
      level = ?, difficulty_offset = ?, placement_done = 1,
      total_stars = total_stars + ?, streak_days = streak_days + 1,
      last_teacher_id = ?, last_outfit_id = ?, last_scene_id = ?,
      mastered_words_json = ?, weak_words_json = ?, last_lesson_summary = ?
    WHERE id = ?
  `).run(
    nextLevel, nextOffset, Math.max(0, Number(starsEarned) || 0),
    teacherId, outfitId || student.last_outfit_id, sceneId || student.last_scene_id,
    JSON.stringify([...mastered].slice(-120)),
    JSON.stringify([...weak].slice(-40)),
    summary || student.last_lesson_summary,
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
