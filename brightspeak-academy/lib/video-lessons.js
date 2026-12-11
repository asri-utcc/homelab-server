'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { getDb, genId, DATA_DIR } = require('./db');
const env = require('./env');

const VIDEO_LESSONS_DIR = path.join(DATA_DIR, 'video-lessons');
const FACTORY_OUTPUTS_DIR = '/home/dev/.gemini/outputs/videos';
const AGENT_CTL_BIN = '/home/dev/.local/bin/agent-ctl';

fs.mkdirSync(VIDEO_LESSONS_DIR, { recursive: true });

function safeParseJson(str, fallback) {
  try { return JSON.parse(str); } catch (_) { return fallback; }
}

function formatVideoLesson(row) {
  if (!row) return null;
  const fullPath = row.file_path && path.isAbsolute(row.file_path)
    ? row.file_path
    : (row.file_path ? path.join(VIDEO_LESSONS_DIR, row.file_path) : '');
  const exists = Boolean(fullPath && fs.existsSync(fullPath));
  return {
    id: row.id,
    title: row.title,
    topic: row.topic,
    description: row.description,
    minLevel: row.min_level,
    maxLevel: row.max_level,
    min_level: row.min_level,
    max_level: row.max_level,
    durationSec: row.duration_sec,
    thumbnailEmoji: row.thumbnail_emoji || '🎬',
    source: row.source,
    status: row.status,
    hasFile: exists,
    streamUrl: exists ? `/api/video-lessons/${row.id}/stream` : null,
    pausePoints: safeParseJson(row.pause_points_json, []),
    createdAt: row.created_at
  };
}

function listVideoLessons(conn = getDb()) {
  const rows = conn.prepare('SELECT * FROM video_lessons ORDER BY created_at DESC').all();
  return rows.map(formatVideoLesson);
}

function getVideoLesson(id, conn = getDb()) {
  const row = conn.prepare('SELECT * FROM video_lessons WHERE id = ?').get(id);
  if (!row) return null;
  const fullPath = row.file_path && path.isAbsolute(row.file_path)
    ? row.file_path
    : (row.file_path ? path.join(VIDEO_LESSONS_DIR, row.file_path) : '');
  return { ...formatVideoLesson(row), fullPath, mimeType: row.mime_type || 'video/mp4' };
}

function deleteVideoLesson(id, conn = getDb()) {
  const row = conn.prepare('SELECT * FROM video_lessons WHERE id = ?').get(id);
  if (!row) return false;
  if (row.file_path && !path.isAbsolute(row.file_path)) {
    const full = path.join(VIDEO_LESSONS_DIR, row.file_path);
    if (fs.existsSync(full)) {
      try { fs.unlinkSync(full); } catch (_) {}
    }
  }
  conn.prepare('DELETE FROM video_lessons WHERE id = ?').run(id);
  return true;
}

/**
 * Lists MP4 videos available in the Homelab Video Factory output folder (`/home/dev/.gemini/outputs/videos`)
 */
function listFactoryOutputFiles() {
  const results = [];
  const scan = (dir, depth = 0) => {
    if (depth > 2 || !fs.existsSync(dir)) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        scan(full, depth + 1);
      } else if (e.isFile() && /\.(mp4|webm)$/i.test(e.name)) {
        try {
          const st = fs.statSync(full);
          results.push({
            name: e.name,
            relPath: path.relative(FACTORY_OUTPUTS_DIR, full),
            fullPath: full,
            sizeMb: Number((st.size / (1024 * 1024)).toFixed(2)),
            mtime: st.mtime.toISOString()
          });
        } catch (_) {}
      }
    }
  };
  scan(FACTORY_OUTPUTS_DIR, 0);
  return results.sort((a, b) => b.mtime.localeCompare(a.mtime)).slice(0, 40);
}

/**
 * Registers an existing Video Factory MP4 (or generated MP4) as an interactive BrightSpeak Video Lesson
 * with Teacher Pause-and-Explain Cue Points!
 */
function saveVideoLesson({
  title, topic = 'Discovery', description = '', minLevel = 1, maxLevel = 6,
  durationSec = 24, filePath = '', mimeType = 'video/mp4', thumbnailEmoji = '🎬',
  source = 'video-factory', pausePoints = [], status = 'ready'
}, conn = getDb()) {
  const id = genId('vid_');
  const now = new Date().toISOString();
  conn.prepare(`
    INSERT INTO video_lessons (
      id, title, topic, description, min_level, max_level, duration_sec,
      file_path, mime_type, thumbnail_emoji, source, pause_points_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, title, topic, description,
    clampLevel(minLevel, 1),
    Math.max(clampLevel(minLevel, 1), clampLevel(maxLevel, 6)),
    Number(durationSec) || 24,
    filePath, mimeType, thumbnailEmoji, source,
    JSON.stringify(Array.isArray(pausePoints) ? pausePoints : []),
    status, now
  );
  return getVideoLesson(id, conn);
}

function clampLevel(v, fallback) {
  const n = Number(v);
  return Math.max(0, Math.min(6, Number.isFinite(n) ? Math.round(n) : fallback));
}

function runFile(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs }, (err, stdout, stderr) => (err ? reject(new Error(stderr || stdout || err.message)) : resolve(String(stdout))));
  });
}

// ffprobe only reads the container header — cheap enough to run on homelab
async function probeDurationSec(file) {
  try {
    const out = await runFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], 10000);
    const d = parseFloat(out);
    return Number.isFinite(d) && d > 0 ? d : 0;
  } catch (_) { return 0; }
}

/**
 * Generates an English Educational Mini-Documentary Clip using Homelab Agent Hub Worker Node!
 * Strictly follows Homelab Self-Protection Offload Protocol:
 *  - Creates one Edge-TTS voiceover per scene (lightweight API call); each scene lasts as long as its narration,
 *    so narration is never cut off and the teacher's pause points land exactly at the end of each scene
 *  - Offloads slide rendering + encoding + audio muxing via `/home/dev/.local/bin/agent-ctl run --requires ffmpeg`
 *    to the connected worker PC (`asridaytrade` Ryzen 5 + GTX 1050) — NEVER runs heavy FFmpeg on homelab!
 */
async function generateFactoryLessonVideo({
  title, topic = 'Science & Nature', minLevel = 1, maxLevel = 4,
  thumbnailEmoji = '🌍', scenes = null, description = ''
}, conn = getDb()) {
  const lvMin = clampLevel(minLevel, 1);
  const lvMax = Math.max(lvMin, clampLevel(maxLevel, 4));
  const defaultScenes = scenes && scenes.length >= 2 ? scenes : [
    {
      heading: title,
      caption: 'Look closely and listen in English!',
      emoji: thumbnailEmoji,
      bgColor: '#0f172a',
      accentColor: '#38bdf8',
      narration: `Welcome to BrightSpeak Discovery! Today we are exploring ${title}!`,
      teacherExplain: `Pause right here! Look at our adventure title: ${title}. What do you already know about this?`,
      question: `Can you say "${title}" aloud in English?`,
      expectedAnswer: title,
      vocab: [topic, title]
    },
    {
      heading: 'Quiz & Speak Challenge!',
      caption: 'Tell your Teacher what you learned!',
      emoji: '🗣️',
      bgColor: '#064e3b',
      accentColor: '#34d399',
      narration: `Awesome watching, explorer! Now tell your teacher your favorite part!`,
      teacherExplain: `Great watching! Tell me your favorite word from this clip!`,
      question: `What was your favorite part of "${title}"?`,
      expectedAnswer: 'I liked it!',
      vocab: ['favorite', 'explorer']
    }
  ];

  const lessonId = genId('vid_');
  const outName = `${lessonId}.mp4`;
  const workDir = path.join(VIDEO_LESSONS_DIR, `work_${lessonId}`);
  fs.mkdirSync(workDir, { recursive: true });

  // Record lesson immediately as 'rendering'
  const now = new Date().toISOString();
  conn.prepare(`
    INSERT INTO video_lessons (
      id, title, topic, description, min_level, max_level, duration_sec,
      file_path, mime_type, thumbnail_emoji, source, pause_points_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'video/mp4', ?, 'video-factory', '[]', 'rendering', ?)
  `).run(
    lessonId, title, topic,
    description || `Auto-generated English educational clip (${defaultScenes.length} interactive pause-and-explain chapters) via Homelab Video Factory`,
    lvMin, lvMax, defaultScenes.length * 7, outName, thumbnailEmoji, now
  );

  // Starter / Lv.1 children need a much slower voice
  const rate = lvMin <= 0 ? '-22%' : lvMin <= 1 ? '-15%' : lvMin <= 3 ? '-8%' : '-3%';
  const inputs = [];
  const specScenes = [];
  let t = 0;
  const pausePoints = [];
  for (let idx = 0; idx < defaultScenes.length; idx += 1) {
    const sc = defaultScenes[idx];
    const audioName = `scene_${idx}.mp3`;
    const audioPath = path.join(workDir, audioName);
    let audioSec = 0;
    if (sc.narration) {
      try {
        await runFile(env.EDGE_TTS_BIN, ['--voice', 'en-US-AvaMultilingualNeural', `--rate=${rate}`, '--text', String(sc.narration), '--write-media', audioPath], 30000);
        audioSec = await probeDurationSec(audioPath);
      } catch (_) { audioSec = 0; }
    }
    const hasAudio = audioSec > 0 && fs.existsSync(audioPath);
    if (hasAudio) inputs.push(audioPath);
    const dur = Math.round(Math.max(5, audioSec + 1.6) * 10) / 10;
    specScenes.push({ ...sc, dur, audio: hasAudio ? audioName : null });
    t += dur;
    pausePoints.push({
      id: `pp_${idx + 1}`,
      timeSec: Math.max(1, Math.round((t - 0.6) * 10) / 10),
      title: sc.heading,
      teacherExplain: sc.teacherExplain,
      question: sc.question,
      expectedAnswer: sc.expectedAnswer || sc.heading,
      vocab: sc.vocab || []
    });
  }
  const totalDur = Math.round(t);
  conn.prepare('UPDATE video_lessons SET duration_sec = ?, pause_points_json = ? WHERE id = ?').run(totalDur, JSON.stringify(pausePoints), lessonId);

  const specPath = path.join(workDir, 'lesson_spec.json');
  fs.writeFileSync(specPath, JSON.stringify({ title, topic, scenes: specScenes }, null, 2));

  const renderPy = path.join(workDir, 'render_lesson.py');
  fs.writeFileSync(renderPy, `import json, os, subprocess
from pathlib import Path

in_dir = Path(os.environ.get("LAB_IN_DIR", "."))
out_dir = Path(os.environ.get("LAB_OUT_DIR", "."))
out_dir.mkdir(parents=True, exist_ok=True)
spec = json.loads((in_dir / "lesson_spec.json").read_text(encoding="utf-8"))
scenes = spec["scenes"]

from PIL import Image, ImageDraw, ImageFont

def pick_font(size, emoji=False):
    cands = ["C:/Windows/Fonts/seguiemj.ttf", "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"] if emoji else [
        "C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
    for cand in cands:
        if os.path.exists(cand):
            try:
                return ImageFont.truetype(cand, size)
            except Exception:
                pass
    return None if emoji else ImageFont.load_default()

def wrap_text(text, max_chars):
    words = str(text or "").split()
    lines, cur = [], []
    for w in words:
        if cur and len(" ".join(cur + [w])) > max_chars:
            lines.append(" ".join(cur))
            cur = [w]
        else:
            cur.append(w)
    if cur:
        lines.append(" ".join(cur))
    return "\\n".join(lines[:3])

f_tag, f_title, f_sub, f_vocab = pick_font(26), pick_font(64), pick_font(36), pick_font(30)
f_emoji = pick_font(109, emoji=True)

seg_files = []
for idx, sc in enumerate(scenes):
    bg = sc.get("bgColor", "#0f172a")
    acc = sc.get("accentColor", "#38bdf8")
    dur = float(sc.get("dur", 7))
    img = Image.new("RGB", (1280, 720), bg)
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([42, 42, 1238, 678], radius=34, outline=acc, width=6)
    draw.rounded_rectangle([84, 78, 470, 128], radius=22, fill=acc)
    draw.text((108, 88), f"BRIGHTSPEAK  {idx+1}/{len(scenes)}", fill="#0f172a", font=f_tag)
    emoji = sc.get("emoji")
    text_w = 26
    if emoji and f_emoji is not None:
        try:
            # Big picture on the right: pre-readers follow the picture, not the text
            # A line break in the emoji string = grid rows, so things to count stay big
            layer = Image.new("RGBA", (1400, 900), (0, 0, 0, 0))
            ImageDraw.Draw(layer).multiline_text((20, 20), emoji, font=f_emoji, embedded_color=True, spacing=24, align="center")
            box = layer.getbbox()
            if box:
                layer = layer.crop(box)
                scale = min(380 / layer.width, 380 / layer.height)
                layer = layer.resize((max(1, int(layer.width * scale)), max(1, int(layer.height * scale))), Image.LANCZOS)
                img.paste(layer, (790 + (380 - layer.width) // 2, 130 + (380 - layer.height) // 2), layer)
            text_w = 18
        except Exception:
            pass
    draw.text((88, 170), wrap_text(sc.get("heading", ""), text_w), fill="#ffffff", font=f_title, spacing=10)
    draw.text((88, 410), wrap_text(sc.get("caption", ""), 32 if text_w < 26 else 46), fill="#e2e8f0", font=f_sub, spacing=8)
    vocab = sc.get("vocab") or []
    if vocab:
        draw.rounded_rectangle([84, 556, 1196, 636], radius=20, fill="#1e293b", outline=acc, width=3)
        draw.text((112, 578), "   |   ".join(str(v).upper() for v in vocab[:4]), fill="#fde68a", font=f_vocab)
    png = f"slide_{idx}.png"
    img.save(png)
    seg = f"seg_{idx}.mp4"
    fade_out = max(0.5, dur - 0.4)
    vf = f"fade=t=in:st=0:d=0.4,fade=t=out:st={fade_out:.2f}:d=0.4"
    audio = sc.get("audio")
    cmd = ["ffmpeg", "-y", "-loop", "1", "-framerate", "24", "-i", png]
    if audio and (in_dir / audio).exists():
        cmd += ["-i", str(in_dir / audio), "-af", "adelay=500|500,apad"]
    else:
        cmd += ["-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono"]
    cmd += ["-t", f"{dur:.2f}", "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage",
            "-pix_fmt", "yuv420p", "-r", "24", "-c:a", "aac", "-b:a", "128k", "-ar", "24000", "-ac", "1", seg]
    subprocess.run(cmd, check=True)
    seg_files.append(seg)

Path("concat.txt").write_text("\\n".join(f"file '{f}'" for f in seg_files), encoding="utf-8")
final_mp4 = out_dir / "lesson_final.mp4"
subprocess.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", "concat.txt", "-c", "copy", "-movflags", "+faststart", str(final_mp4)], check=True)
print("LAB_PROGRESS 100 Render finished:", final_mp4, flush=True)
`);

  // Offload rendering to Homelab Agent Hub worker node (`asridaytrade`)!
  const outDir = path.join(workDir, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const args = [
    'run',
    '--name', `brightspeak-video-${lessonId}`,
    '--requires', 'python,ffmpeg',
    '--cache-key', 'brightspeak-vid-pil-v1',
    '--setup', 'pip install -q pillow',
    '--input', renderPy,
    '--input', specPath,
    ...inputs.flatMap((f) => ['--input', f]),
    '--cmd-win', 'python "%LAB_IN_DIR%\\render_lesson.py"',
    '--cmd-posix', 'python3 "$LAB_IN_DIR/render_lesson.py"',
    '--out-dir', outDir,
    '--timeout', '300'
  ];

  try {
    await runFile(AGENT_CTL_BIN, args, 340000);

    let renderedFile = path.join(outDir, 'lesson_final.mp4');
    if (!fs.existsSync(renderedFile)) {
      const files = fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4'));
      if (files.length) renderedFile = path.join(outDir, files[0]);
    }
    if (!fs.existsSync(renderedFile)) throw new Error('Worker completed without lesson_final.mp4');

    const dest = path.join(VIDEO_LESSONS_DIR, outName);
    fs.copyFileSync(renderedFile, dest);
    const realDur = await probeDurationSec(dest);
    conn.prepare("UPDATE video_lessons SET status = 'ready', duration_sec = ? WHERE id = ?").run(Math.round(realDur) || totalDur, lessonId);
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
    return getVideoLesson(lessonId, conn);
  } catch (err) {
    conn.prepare("UPDATE video_lessons SET status = 'failed', description = ? WHERE id = ?").run(
      `Render failed: ${String(err.message || err).slice(0, 220)}`, lessonId
    );
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
    throw err;
  }
}

module.exports = {
  VIDEO_LESSONS_DIR,
  FACTORY_OUTPUTS_DIR,
  listVideoLessons,
  getVideoLesson,
  deleteVideoLesson,
  listFactoryOutputFiles,
  saveVideoLesson,
  generateFactoryLessonVideo
};
