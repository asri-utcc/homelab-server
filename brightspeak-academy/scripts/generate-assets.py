#!/usr/bin/env python3
"""
Generate missing BrightSpeak VIP Academy teacher outfits (with --ref face consistency)
and 8 virtual classroom scenes via Google Flow (0 credits) + clean transparent PNG cutouts.
"""
import glob
import json
import os
import subprocess
import sys
from collections import deque
from PIL import Image, ImageFilter

APP_DIR = "/home/dev/projects/brightspeak-academy"
T_DIR = os.path.join(APP_DIR, "public/assets/teachers")
S_DIR = os.path.join(APP_DIR, "public/assets/scenes")
TMP_DIR = "/tmp/brightspeak-flow-gen"
FLOW_BIN = "/home/dev/.local/bin/google-flow"

os.makedirs(T_DIR, exist_ok=True)
os.makedirs(S_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)


def white_to_alpha(src_path, dst_path):
    im = Image.open(src_path).convert("RGBA")
    im.thumbnail((768, 768), Image.LANCZOS)
    w, h = im.size
    px = im.load()
    visited = [[False] * w for _ in range(h)]
    q = deque()

    def is_bg(r, g, b):
        return r >= 228 and g >= 228 and b >= 228 and (max(r, g, b) - min(r, g, b)) <= 18

    for x in range(w):
        for y in (0, h - 1):
            if is_bg(*px[x, y][:3]):
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y][x] and is_bg(*px[x, y][:3]):
                visited[y][x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                if is_bg(*px[nx, ny][:3]):
                    visited[ny][nx] = True
                    q.append((nx, ny))
    alpha = Image.new("L", (w, h), 255)
    apx = alpha.load()
    for y in range(h):
        for x in range(w):
            if visited[y][x]:
                apx[x, y] = 0
            else:
                r, g, b, _ = px[x, y]
                if r >= 214 and g >= 214 and b >= 214 and any(
                    0 <= x + dx < w and 0 <= y + dy < h and visited[y + dy][x + dx]
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                ):
                    apx[x, y] = 85
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.9))
    im.putalpha(alpha)
    im.save(dst_path, "PNG", optimize=True)


def run_flow(prompt, out_file, aspect="1:1", ref_img=None, project_url=None):
    cmd = [FLOW_BIN, "generate", prompt, "--aspect", aspect, "--count", "1", "-o", out_file, "--compact"]
    if ref_img and os.path.exists(ref_img):
        cmd += ["--ref", ref_img]
    if project_url:
        cmd += ["--project-url", project_url]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=160)
    raw = (proc.stdout or "").strip()
    meta = {}
    for line in reversed(raw.splitlines()):
        line = line.strip()
        if line.startswith("{"):
            try:
                meta = json.loads(line)
                break
            except Exception:
                pass
    if proc.returncode != 0 or not os.path.exists(out_file):
        print(f"WARN flow failed ({proc.returncode}) for {os.path.basename(out_file)}: {raw[-240:] or proc.stderr[-240:]}", flush=True)
        return None, project_url
    return out_file, meta.get("projectUrl") or project_url


# Missing Teacher Outfits (preserving exact face via --ref!)
OUTFITS = [
    ("maya-denim-shirt.png", "maya-sky-polo.png",
     "Keep the EXACT SAME woman's face, smile, hair, pose, studio lighting, and plain pure white #FFFFFF background from the reference portrait. Change ONLY her clothing to a cheerful light-blue casual denim button-up shirt. Photorealistic waist-up webcam portrait, no text."),
    ("leo-safari-vest.png", "leo-navy-jacket.png",
     "Keep the EXACT SAME young man's face, smile, hair, pose, studio lighting, and plain pure white #FFFFFF background from the reference portrait. Change ONLY his clothing to a fun explorer khaki safari vest over a cream t-shirt. Photorealistic waist-up webcam portrait, no text."),
    ("leo-mint-sweater.png", "leo-navy-jacket.png",
     "Keep the EXACT SAME young man's face, smile, hair, pose, studio lighting, and plain pure white #FFFFFF background from the reference portrait. Change ONLY his clothing to a fresh mint-green crewneck knit sweater. Photorealistic waist-up webcam portrait, no text."),
    ("claire-ivory-blouse.png", "claire-emerald-blazer.png",
     "Keep the EXACT SAME 42-year-old woman's face, glasses, chestnut bob hair, warm smile, pose, studio lighting, and plain pure white #FFFFFF background from the reference portrait. Change ONLY her clothing to an elegant ivory silk collared blouse. Photorealistic waist-up webcam portrait, no text."),
    ("claire-burgundy-knit.png", "claire-emerald-blazer.png",
     "Keep the EXACT SAME 42-year-old woman's face, glasses, chestnut bob hair, warm smile, pose, studio lighting, and plain pure white #FFFFFF background from the reference portrait. Change ONLY her clothing to a refined burgundy buttoned knit cardigan over a white top. Photorealistic waist-up webcam portrait, no text."),
    ("arthur-tartan-shirt.png", "arthur-tweed-bowtie.png",
     "Keep the EXACT SAME 64-year-old grandfather's face, silver hair, beard, round spectacles, warm smile, pose, studio lighting, and plain pure white #FFFFFF background from the reference portrait. Change ONLY his clothing to a cozy red-and-navy tartan plaid flannel collared shirt. Photorealistic waist-up webcam portrait, no text."),
    ("ruby-teal-tunic.png", "ruby-sunny-blouse.png",
     "Keep the EXACT SAME 55-year-old cheerful woman's face, wavy hair, dimples, joyful smile, pose, studio lighting, and plain pure white #FFFFFF background from the reference portrait. Change ONLY her clothing to a cheerful teal-blue embroidered casual tunic blouse. Photorealistic waist-up webcam portrait, no text."),
]

SCENES = [
    ("safari-camp.png", "Sunny warm storybook-realistic African savanna view framed by a cozy wooden safari explorer tent, acacia trees and golden sunlight, softly blurred video-call virtual background, no people, no text."),
    ("treehouse-loft.png", "Warm cozy wooden treehouse classroom interior with fairy lights, green jungle leaves outside a round window, soft bokeh video-call background, no people, no text."),
    ("sweet-bakery.png", "Cheerful pastel storybook bakery cafe background with colorful cupcakes, wooden shelves, festive bunting flags, soft depth-of-field video-call backdrop, no people, no text."),
    ("space-station.png", "Playful colorful kids space observatory interior with glowing stars and colorful planets outside a big curved window, soft bokeh video-call backdrop, no people, no text."),
    ("sunny-beach.png", "Bright tropical beach cabana virtual background with turquoise ocean waves, palm leaves, warm golden sunshine, soft bokeh, no people, no text."),
    ("magic-library.png", "Enchanted cozy storybook library with warm glowing floating lanterns, tall wooden bookshelves filled with colorful books, soft bokeh video-call background, no people, no text."),
    ("meadow-farm.png", "Sunny green rolling meadow farm with a cute red barn, blooming sunflowers, blue sky and fluffy clouds, soft bokeh video-call backdrop, no people, no text."),
]


def main():
    proj = None
    # 1. Generate missing scenes first (16:9)
    for fname, prompt in SCENES:
        dst = os.path.join(S_DIR, fname)
        if os.path.exists(dst):
            print("SKIP scene:", fname, flush=True)
            continue
        tmp = os.path.join(TMP_DIR, fname)
        got, proj = run_flow(prompt, tmp, aspect="16:9", project_url=proj)
        if got:
            im = Image.open(got).convert("RGB")
            im.thumbnail((1280, 720), Image.LANCZOS)
            im.save(dst, "PNG", optimize=True)
            print("SAVED scene:", fname, flush=True)

    # 2. Generate missing teacher outfits (1:1 with --ref!)
    for fname, ref_name, prompt in OUTFITS:
        dst = os.path.join(T_DIR, fname)
        if os.path.exists(dst):
            print("SKIP outfit:", fname, flush=True)
            continue
        ref_path = os.path.join(T_DIR, ref_name)
        tmp = os.path.join(TMP_DIR, fname)
        got, proj = run_flow(prompt, tmp, aspect="1:1", ref_img=ref_path, project_url=proj)
        if got:
            white_to_alpha(got, dst)
            print("SAVED outfit:", fname, flush=True)


if __name__ == "__main__":
    main()
