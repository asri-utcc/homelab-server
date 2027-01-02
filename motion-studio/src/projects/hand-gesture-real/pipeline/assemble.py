# Build each scene clip (30 fps, 1280x720, exact frame count) from Flow clips per spec.json, then analyze.py runs.
import json, os, subprocess, sys
IN, OUT, WORK = os.environ["LAB_IN_DIR"], os.environ["LAB_OUT_DIR"], os.environ["LAB_WORK_DIR"]
def find(name):
    for r, _, fs in os.walk(IN):
        if name in fs: return os.path.join(r, name)
    raise SystemExit("missing " + name)
spec = json.load(open(find("spec.json"), encoding="utf-8"))
ff = "ffmpeg"
tmp = os.path.join(WORK, "segs"); os.makedirs(tmp, exist_ok=True)
VF_TAIL = "fps=30,scale=1280:720:flags=lanczos,setsar=1,format=yuv420p"
def run(args):
    r = subprocess.run([ff, "-v", "error", "-y"] + args, capture_output=True, text=True)
    if r.returncode: print(r.stderr); raise SystemExit("ffmpeg failed")
for si, sc in enumerate(spec["scenes"]):
    print(f"LAB_PROGRESS {int(50*si/len(spec['scenes']))} assemble {sc['id']}", flush=True)
    parts = []
    for k, seg in enumerate(sc["segs"]):
        p = os.path.join(tmp, f"{sc['id']}_{k:03d}.mp4"); src = find(seg["clip"] + ".mp4")
        if seg["k"] == "H":
            t = seg["at"]
            run(["-ss", str(t), "-i", src, "-frames:v", "1", "-an", os.path.join(tmp, "h.png")])
            run(["-loop", "1", "-t", str(seg["sec"]), "-i", os.path.join(tmp, "h.png"), "-vf", VF_TAIL, "-c:v", "libx264", "-crf", "16", "-preset", "veryfast", p])
        else:
            vf = f"trim=start={seg['a']}:end={seg['b']},setpts=PTS-STARTPTS" + (",reverse" if seg["k"] == "R" else "") + f",setpts=PTS/{seg['sp']}," + VF_TAIL
            run(["-i", src, "-vf", vf, "-an", "-c:v", "libx264", "-crf", "16", "-preset", "veryfast", p])
        parts.append(p)
    lst = os.path.join(tmp, sc["id"] + ".txt")
    open(lst, "w").write("".join(f"file '{p.replace(os.sep, '/')}'\n" for p in parts))
    out = os.path.join(OUT, sc["id"] + ".mp4")
    run(["-f", "concat", "-safe", "0", "-i", lst, "-vf", "tpad=stop_mode=clone:stop_duration=30,fps=30", "-frames:v", str(sc["frames"]), "-an", "-c:v", "libx264", "-crf", "19", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out])
    print(sc["id"], "ok", flush=True)
