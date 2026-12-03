import glob, os, shutil, subprocess, sys
inp, out, work = os.environ["LAB_IN_DIR"], os.environ["LAB_OUT_DIR"], os.environ["LAB_WORK_DIR"]
scene_file = next(p for p in sorted(glob.glob(os.path.join(inp, "*.py"))) if not p.endswith("run_manim.py"))
quality = os.environ.get("MANIM_Q", "l")   # l=480p15 m=720p30 h=1080p60 k=4k
scene = os.environ.get("MANIM_SCENE", "ParabolaU")
print("LAB_PROGRESS 20 Rendering Manim scene...", flush=True)
cmd = [sys.executable, "-m", "manim", f"-q{quality}", "--media_dir", os.path.join(work, "media"), scene_file, scene]
r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
print((r.stdout or '')[-2500:])
mp4s = glob.glob(os.path.join(work, "media", "videos", "**", "*.mp4"), recursive=True)
mp4s = [p for p in mp4s if "partial_movie_files" not in p]
for p in mp4s:
    shutil.copy(p, os.path.join(out, os.path.basename(p)))
print("LAB_PROGRESS 100 Done" if mp4s else "NO_MP4", flush=True)
sys.exit(0 if mp4s else 1)
