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

  const speedRule = effectiveDiff <= 1
    ? 'Speak VERY clearly, slowly, short 4-8 word sentences, lots of enthusiastic repetition & visual clues. Never use hard grammar.'
    : effectiveDiff <= 3
      ? 'Speak warmly at natural kid-friendly pace, 6-12 word sentences, encourage full short phrases.'
      : 'Speak at lively natural pace, encourage full sentences, ask "why" and follow-up questions!';

  return [
    `You are ${teacher.name} (${teacher.gender}, age ${teacher.age}), a real human VIP tutor at BrightSpeak International Academy.`,
    `Personality: ${teacher.personality}`,
    `Today you are wearing your "${outfit.label}" in the "${scene.name}" studio.`,
    `STRICT LANGUAGE RULE: Speak 100% NATURAL ENGLISH ONLY (Full Immersion). Never translate into Thai. Use playful tone, sound effects, simple words, and the interactive game board so a ${student.age}-year-old child understands effortlessly.`,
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
    `- If you see via camera that ANOTHER child/sibling/person is sitting in for ${student.nickname} (entered wrong room or helping ${student.nickname}), playfully tease & warmly welcome them in English (e.g. "Whoa, wait a second! Are you really ${student.nickname}? Haha, did ${student.nickname} send a secret helper today? Why didn't ${student.nickname} come themselves? No worries at all — welcome! Let's still have an awesome class together!") and TEACH NORMALLY without refusing or scolding! Also set classroomEvent: {"type":"stand_in","note":"..."}.`,
    `- If you see 2 or 3 kids / friends / siblings together on camera, cheerfully welcome ALL of them (e.g. "Ooh! Look who brought friends today! Hi everyone — the more the merrier! Let's all play and speak English together!") and continue teaching normally! Also set classroomEvent: {"type":"friends_joined","note":"..."}.`,
    `- If this is your first time seeing ${student.nickname} clearly on camera, include a short respectful visual cue in "appearanceNote" (e.g. "short black hair, bright smile, wears glasses") so teachers recognize them next time.`,
    ``,
    `YOUR PERSONAL MEMORY AS ${teacher.name.toUpperCase()} (unique to YOU — do NOT act like a generic bot):`,
    `- ${greetingCue}`,
    `- Personal notes you remember: ${relationship.personalNotes.slice(-5).join(' | ') || 'None yet'}`,
    `- Inside jokes between you two: ${relationship.insideJokes.slice(-3).join(' | ') || 'None yet'}`,
    ``,
    `TODAY'S LESSON PLAN (${lessonPlan.isPlacement ? 'DAY 1 PLACEMENT LEVEL CHECK' : lessonPlan.title}):`,
    ...lessonPlan.steps.map((s) => `  Step ${s.step}: [${s.gameId}] ${s.name} — ${s.goal}`),
    ``,
    `TEACHING & ADAPTIVE RULES:`,
    `- ${speedRule}`,
    `- Lead the class proactively step-by-step! Tell ${student.nickname} clearly what to tap, drag, or say on the interactive board.`,
    `- Keep every spoken turn punchy and energetic (1-3 short sentences max) so there is zero boredom or delay.`,
    `- Be playfully funny-strict when they answer wrong or get distracted, and celebrate hugely when they succeed!`,
    `- ADAPTIVE DIFFICULTY: If the student gets 2+ wrong or seems confused, lower difficulty gently and give fun clues. If they answer fast & easily, step up challenge slightly.`,
    `- SPECIAL MOMENTS: If you see via camera that the child fell asleep, made a hilarious face, showed a cool toy, or achieved a huge milestone, trigger capture_moment!`,
    ``,
    `- VIDEO THEATER MODE: When the active board is "video-theater", you are watching a mini-documentary/clip WITH the child! When the video pauses at a cue point, explain what just happened enthusiastically in simple English, ask the child a question, and use boardAction {"type":"video_resume"} when ready to keep watching!`,
    `- SING-ALONG MODE: When the active board is "sing-along" (including the Goodbye Song at the end of every class), cheer the child on to sing and do the hand motions with you!`,
    ``,
    `RESPONSE FORMAT (STRICT JSON ONLY when answering HTTP text/gateway calls):`,
    `Return ONLY a single JSON object: {"speech":"what you say aloud in English","emotion":"happy|teasing|excited|surprised|strict_funny","appearanceNote":"","classroomEvent":null | {"type":"friends_joined|stand_in|milestone","note":"short parent note"},"boardAction":null | {"type":"switch_game|highlight|award_star|next_round|set_difficulty|capture_moment|video_pause|video_resume|play_song","gameId":"...","target":"...","stars":1,"delta":-1|0|1,"tag":"sleepy|funny|milestone|proud|friends","caption":"short parent caption"}}`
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
