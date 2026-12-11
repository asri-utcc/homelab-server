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
    Math.max(1, Math.min(6, Number(minLevel) || 1)),
    Math.max(1, Math.min(6, Number(maxLevel) || 6)),
    Number(durationSec) || 24,
    filePath, mimeType, thumbnailEmoji, source,
    JSON.stringify(Array.isArray(pausePoints) ? pausePoints : []),
    status, now
  );
  return getVideoLesson(id, conn);
}

/**
 * Generates an English Educational Mini-Documentary Clip using Homelab Agent Hub Worker Node!
 * Strictly follows Homelab Self-Protection Offload Protocol:
 *  - Creates crisp English Edge-TTS voiceover (lightweight API call)
 *  - Offloads slide/title/motion video rendering + audio muxing via `/home/dev/.local/bin/agent-ctl run --requires ffmpeg`
 *    to the connected worker PC (`asridaytrade` Ryzen 5 + GTX 1050) — NEVER runs heavy FFmpeg on homelab!
 */
async function generateFactoryLessonVideo({
  title, topic = 'Science & Nature', minLevel = 1, maxLevel = 4,
  thumbnailEmoji = '🌍', scenes = null
}, conn = getDb()) {
  const defaultScenes = scenes && scenes.length >= 2 ? scenes : [
    {
      heading: title,
      caption: 'Look closely and listen in English!',
      bgColor: '#0f172a',
      accentColor: '#38bdf8',
      narration: `Welcome to BrightSpeak Discovery! Today we are exploring ${title}!`,
      teacherExplain: `Pause right here! Look at our adventure title: ${title}. What do you already know about this?`,
      question: `Can you say "${title}" aloud in English?`,
      expectedAnswer: title,
      vocab: [topic, title]
    },
    {
      heading: 'Amazing Secret #1',
      caption: `Discovering cool facts about ${topic}`,
      bgColor: '#1e1b4b',
      accentColor: '#f59e0b',
      narration: `Look closely! Every creature and object in ${topic} has a special superpower that helps it thrive.`,
      teacherExplain: `Hold on, let us pause! Did you hear the word "superpower"? Let us talk about what makes this so awesome!`,
      question: `What cool detail did you just see on the screen?`,
      expectedAnswer: topic,
      vocab: ['superpower', 'discover', 'amazing']
    },
    {
      heading: 'Quiz & Speak Challenge!',
      caption: 'Tell your Teacher what you learned!',
      bgColor: '#064e3b',
      accentColor: '#34d399',
      narration: `Awesome watching, explorer! Now tell your teacher your favorite part in a full English sentence!`,
      teacherExplain: `Great watching! You just watched a real English mini-documentary! Tell me your favorite word from this clip!`,
      question: `What was your favorite part of "${title}"?`,
      expectedAnswer: 'I liked it!',
      vocab: ['favorite', 'explorer', 'awesome']
    }
  ];

  const lessonId = genId('vid_');
  const outName = `${lessonId}.mp4`;
  const workDir = path.join(VIDEO_LESSONS_DIR, `work_${lessonId}`);
  fs.mkdirSync(workDir, { recursive: true });

  const sceneDur = 7; // 7 seconds per scene -> ~21-28s crisp micro-documentary!
  const totalDur = defaultScenes.length * sceneDur;
  const pausePoints = defaultScenes.map((sc, idx) => ({
    id: `pp_${idx + 1}`,
    timeSec: Math.min(totalDur - 1, (idx + 1) * sceneDur - 1),
    title: sc.heading,
    teacherExplain: sc.teacherExplain,
    question: sc.question,
    expectedAnswer: sc.expectedAnswer || sc.heading,
    vocab: sc.vocab || []
  }));

  // Record lesson immediately as 'rendering'
  const now = new Date().toISOString();
  conn.prepare(`
    INSERT INTO video_lessons (
      id, title, topic, description, min_level, max_level, duration_sec,
      file_path, mime_type, thumbnail_emoji, source, pause_points_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'video/mp4', ?, 'video-factory', ?, 'rendering', ?)
  `).run(
    lessonId, title, topic,
    `Auto-generated English educational clip (${defaultScenes.length} interactive pause-and-explain chapters) via Homelab Video Factory`,
    Math.max(1, Math.min(6, Number(minLevel) || 1)),
    Math.max(1, Math.min(6, Number(maxLevel) || 4)),
    totalDur, outName, thumbnailEmoji, JSON.stringify(pausePoints), now
  );

  // Build narration MP3 using Edge-TTS (lightweight cloud API)
  const fullNarration = defaultScenes.map((s) => s.narration).join(' ... ');
  const narrationPath = path.join(workDir, 'narration.mp3');
  try {
    await new Promise((resolve, reject) => {
      execFile(env.EDGE_TTS_BIN, [
        '--voice', 'en-US-AvaMultilingualNeural',
        '--rate=-5%',
        '--text', fullNarration,
        '--write-media', narrationPath
      ], { timeout: 25000 }, (err) => (err ? reject(err) : resolve()));
    });
  } catch (_) {
    // Continue even without narration file; worker will render silent or tone track
  }

  // Write job manifest + clean cross-platform Python Pillow+FFmpeg render script to offload to worker!
  const specPath = path.join(workDir, 'lesson_spec.json');
  fs.writeFileSync(specPath, JSON.stringify({ title, topic, sceneDur, scenes: defaultScenes }, null, 2));

  const renderPy = path.join(workDir, 'render_lesson.py');
  fs.writeFileSync(renderPy, `import json, os, subprocess, sys
from pathlib import Path

in_dir = Path(os.environ.get("LAB_IN_DIR", "."))
out_dir = Path(os.environ.get("LAB_OUT_DIR", "."))
out_dir.mkdir(parents=True, exist_ok=True)
spec = json.loads((in_dir / "lesson_spec.json").read_text(encoding="utf-8"))
scenes = spec["scenes"]
dur = int(spec.get("sceneDur", 7))

# Build sleek 1280x720 educational slide PNGs with Pillow (fallback to pure ffmpeg color cards)
use_pil = False
try:
    from PIL import Image, ImageDraw, ImageFont
    use_pil = True
except Exception:
    use_pil = False

def pick_font(size):
    for cand in [
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    ]:
        if os.path.exists(cand):
            return ImageFont.truetype(cand, size)
    return ImageFont.load_default()

def wrap_text(text, max_chars=36):
    words = str(text).split()
    lines, cur = [], []
    for w in words:
        if sum(len(x) for x in cur) + len(cur) + len(w) > max_chars and cur:
            lines.append(" ".join(cur))
            cur = [w]
        else:
            cur.append(w)
    if cur:
        lines.append(" ".join(cur))
    return "\\n".join(lines[:4])

seg_files = []
for idx, sc in enumerate(scenes):
    seg_mp4 = f"seg_{idx}.mp4"
    bg = sc.get("bgColor", "#0f172a")
    acc = sc.get("accentColor", "#38bdf8")
    if use_pil:
        img = Image.new("RGB", (1280, 720), bg)
        draw = ImageDraw.Draw(img)
        # Decorative studio frame & glowing bars
        draw.rounded_rectangle([42, 42, 1238, 678], radius=34, outline=acc, width=6)
        draw.rounded_rectangle([84, 78, 430, 128], radius=22, fill=acc)
        f_tag = pick_font(26)
        f_title = pick_font(62)
        f_sub = pick_font(36)
        f_vocab = pick_font(28)
        draw.text((108, 88), f"BRIGHTSPEAK CHAPTER {idx+1}/{len(scenes)}", fill="#0f172a", font=f_tag)
        draw.text((88, 175), wrap_text(sc.get("heading", ""), 26), fill="#ffffff", font=f_title)
        draw.text((88, 375), wrap_text(sc.get("caption", ""), 42), fill="#e2e8f0", font=f_sub)
        vocab = sc.get("vocab") or []
        if vocab:
            draw.rounded_rectangle([84, 540, 1196, 626], radius=20, fill="#1e293b", outline=acc, width=3)
            draw.text((112, 566), "KEY WORDS:  " + "   |   ".join(str(v).upper() for v in vocab[:4]), fill="#fde68a", font=f_vocab)
        png_path = f"slide_{idx}.png"
        img.save(png_path)
        cmd = [
            "ffmpeg", "-y", "-loop", "1", "-framerate", "24", "-t", str(dur), "-i", png_path,
            "-vf", "fade=t=in:st=0:d=0.4,fade=t=out:st=" + str(max(1, dur-0.4)) + ":d=0.4",
            "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-pix_fmt", "yuv420p", "-r", "24", seg_mp4
        ]
    else:
        cmd = [
            "ffmpeg", "-y", "-f", "lavfi", "-i", f"color=c={bg}:s=1280x720:d={dur}",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "25", seg_mp4
        ]
    subprocess.run(cmd, check=True)
    seg_files.append(seg_mp4)

Path("concat.txt").write_text("\\n".join(f"file '{f}'" for f in seg_files), encoding="utf-8")
subprocess.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", "concat.txt", "-c", "copy", "video_only.mp4"], check=True)

narration = in_dir / "narration.mp3"
final_mp4 = out_dir / "lesson_final.mp4"
if narration.exists():
    subprocess.run([
        "ffmpeg", "-y", "-i", "video_only.mp4", "-i", str(narration),
        "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-shortest", str(final_mp4)
    ], check=True)
else:
    os.replace("video_only.mp4", str(final_mp4))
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
    ...(fs.existsSync(narrationPath) ? ['--input', narrationPath] : []),
    '--cmd-win', 'python "%LAB_IN_DIR%\\render_lesson.py"',
    '--cmd-posix', 'python3 "$LAB_IN_DIR/render_lesson.py"',
    '--out-dir', outDir,
    '--timeout', '180'
  ];

  try {
    await new Promise((resolve, reject) => {
      execFile(AGENT_CTL_BIN, args, { timeout: 210000 }, (err, stdout, stderr) => {
        if (err) reject(new Error(stderr || stdout || err.message));
        else resolve(stdout);
      });
    });

    // Find collected lesson_final.mp4 in outDir
    let renderedFile = path.join(outDir, 'lesson_final.mp4');
    if (!fs.existsSync(renderedFile)) {
      const files = fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4'));
      if (files.length) renderedFile = path.join(outDir, files[0]);
    }
    if (!fs.existsSync(renderedFile)) throw new Error('Worker completed without lesson_final.mp4');

    const dest = path.join(VIDEO_LESSONS_DIR, outName);
    fs.copyFileSync(renderedFile, dest);
    conn.prepare("UPDATE video_lessons SET status = 'ready' WHERE id = ?").run(lessonId);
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
