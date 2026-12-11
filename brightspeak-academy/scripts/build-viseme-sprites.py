import json
import os
from pathlib import Path
import cv2
import numpy as np
import mediapipe as mp

IN_DIR = Path(os.environ.get("LAB_IN_DIR", "."))
OUT_DIR = Path(os.environ.get("LAB_OUT_DIR", "."))
OUT_DIR.mkdir(parents=True, exist_ok=True)
VIS_DIR = OUT_DIR / "visemes"
VIS_DIR.mkdir(parents=True, exist_ok=True)

TEACHER_OUTFITS = {
    "maya": ["maya-sky-polo", "maya-coral-cardigan", "maya-denim-shirt"],
    "leo": ["leo-navy-jacket", "leo-safari-vest", "leo-mint-sweater"],
    "claire": ["claire-emerald-blazer", "claire-ivory-blouse", "claire-burgundy-knit"],
    "arthur": ["arthur-tweed-bowtie", "arthur-forest-cardigan", "arthur-tartan-shirt"],
    "ruby": ["ruby-sunny-blouse", "ruby-berry-scarf", "ruby-teal-tunic"],
}

# For each teacher: exact 4 source files for [closed, smile, open, round]
TEACHER_SOURCES = {
    "maya":   ["maya_closed.png",   "maya-sky-polo.png",        "maya_open.png",   "maya_round.png"],
    "leo":    ["leo_closed.png",    "leo-navy-jacket.png",      "leo_open.png",    "leo_round.png"],
    "claire": ["claire-emerald-blazer.png", "claire_smile.png", "claire_open.png", "claire_round.png"],
    "arthur": ["arthur-tweed-bowtie.png",   "arthur_smile.png", "arthur_open.png", "arthur_round.png"],
    "ruby":   ["ruby_closed.png",   "ruby-sunny-blouse.png",    "ruby_open.png",   "ruby_round.png"],
}

# Stable upper-face landmarks (eyes + nose bridge) that NEVER move when mouth opens!
ANCHOR_IDX = [33, 133, 362, 263, 168, 1]

mp_face_mesh = mp.solutions.face_mesh.FaceMesh(
    static_image_mode=True,
    max_num_faces=1,
    refine_landmarks=True,
    min_detection_confidence=0.3,
)

def load_rgba(path: Path):
    img = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise FileNotFoundError(f"Missing image: {path}")
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGRA)
    elif img.shape[2] == 3:
        alpha = np.full((img.shape[0], img.shape[1], 1), 255, dtype=np.uint8)
        img = np.concatenate([img, alpha], axis=2)
    return img

def detect_landmarks(rgba):
    # Composite over white so FaceMesh always detects cleanly on transparent PNGs
    bgr = rgba[:, :, :3].astype(np.float32)
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    comp = (bgr * a + 255.0 * (1.0 - a)).astype(np.uint8)
    rgb = cv2.cvtColor(comp, cv2.COLOR_BGR2RGB)
    res = mp_face_mesh.process(rgb)
    if not res.multi_face_landmarks:
        return None
    lm = res.multi_face_landmarks[0].landmark
    h, w = rgba.shape[:2]
    pts = np.array([[p.x * w, p.y * h] for p in lm], dtype=np.float32)
    return pts

def make_feather_mask(h, w):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cy, cx = h * 0.48, w * 0.50
    ry, rx = h * 0.42, w * 0.42
    dist = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
    # 1.0 inside inner 0.64 radius, smooth cosine falloff to 0.0 at 1.0
    mask = np.clip((1.0 - dist) / 0.36, 0.0, 1.0)
    mask = 0.5 - 0.5 * np.cos(mask * np.pi)
    mask = cv2.GaussianBlur(mask, (0, 0), sigmaX=max(2.0, w * 0.03), sigmaY=max(2.0, h * 0.03))
    # Ensure exact 0 at outer border to guarantee zero hard edges!
    mask[0:2, :] = 0
    mask[-2:, :] = 0
    mask[:, 0:2] = 0
    mask[:, -2:] = 0
    return np.clip(mask, 0.0, 1.0)

def color_match_ring(src_bgr, dst_bgr, mask):
    # Match subtle brightness/color on the outer transition ring (0.08 < mask < 0.55)
    ring = (mask > 0.08) & (mask < 0.55)
    if np.count_nonzero(ring) < 40:
        return src_bgr
    out = src_bgr.astype(np.float32)
    dst_f = dst_bgr.astype(np.float32)
    for c in range(3):
        s_mean = float(out[:, :, c][ring].mean())
        d_mean = float(dst_f[:, :, c][ring].mean())
        shift = np.clip(d_mean - s_mean, -18.0, 18.0)
        out[:, :, c] = np.clip(out[:, :, c] + shift, 0, 255)
    return out.astype(np.uint8)

# Build lookup index of all input PNGs recursively so folder nesting never fails
FILE_INDEX = {p.name: p for p in IN_DIR.rglob("*.png")}

def find_img(fname: str) -> Path:
    if fname in FILE_INDEX:
        return FILE_INDEX[fname]
    raise FileNotFoundError(f"Missing image in LAB_IN_DIR: {fname} (found {len(FILE_INDEX)} pngs)")

# Preload raw source images & landmarks
src_cache = {}
for teacher, files in TEACHER_SOURCES.items():
    src_cache[teacher] = []
    for fname in files:
        fpath = find_img(fname)
        rgba = load_rgba(fpath)
        pts = detect_landmarks(rgba)
        if pts is None:
            raise RuntimeError(f"FaceMesh failed on source {fname}")
        src_cache[teacher].append((fname, rgba, pts))
    print(f"[loaded] {teacher}: {len(files)} AI viseme sources OK", flush=True)

manifest = {}
preview_rows = []

for teacher, outfits in TEACHER_OUTFITS.items():
    sources = src_cache[teacher]
    for outfit_idx, outfit_id in enumerate(outfits):
        base_rgba = load_rgba(find_img(f"{outfit_id}.png"))
        base_h, base_w = base_rgba.shape[:2]
        base_pts = detect_landmarks(base_rgba)
        if base_pts is None:
            print(f"[warn] FaceMesh failed on {outfit_id}, skipping", flush=True)
            continue

        # Define generous mouth + lower-jaw ROI from base portrait landmarks
        ml = base_pts[61]
        mr = base_pts[291]
        nose_base = base_pts[2]   # subnasale (just under nose)
        chin = base_pts[152]      # chin tip
        mouth_w = float(np.linalg.norm(mr - ml))
        cx = float((ml[0] + mr[0]) * 0.5)

        x0 = max(0, int(round(cx - mouth_w * 1.15)))
        x1 = min(base_w, int(round(cx + mouth_w * 1.15)))
        y0 = max(0, int(round(nose_base[1] - mouth_w * 0.14)))
        y1 = min(base_h, int(round(chin[1] + mouth_w * 0.36)))
        rw = max(32, x1 - x0)
        rh = max(32, y1 - y0)

        # Target patch dimensions (capped cleanly at 256px width for fast iPad loading!)
        pw = min(256, rw)
        ph = max(32, int(round(rh * (pw / float(rw)))))
        feather = make_feather_mask(rh, rw)

        base_roi_bgr = base_rgba[y0:y1, x0:x1, :3]
        base_roi_alpha = base_rgba[y0:y1, x0:x1, 3].astype(np.float32) / 255.0

        dst_anchors = base_pts[ANCHOR_IDX]
        patches = []
        preview_tiles = []

        for s_idx, (fname, s_rgba, s_pts) in enumerate(sources):
            src_anchors = s_pts[ANCHOR_IDX]
            M, _ = cv2.estimateAffinePartial2D(src_anchors, dst_anchors, method=cv2.LMEDS)
            if M is None:
                M = np.array([[1, 0, 0], [0, 1, 0]], dtype=np.float32)
            warped_bgr = cv2.warpAffine(
                s_rgba[:, :, :3], M, (base_w, base_h),
                flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
            )
            roi_bgr = warped_bgr[y0:y1, x0:x1]
            roi_bgr = color_match_ring(roi_bgr, base_roi_bgr, feather)

            # Combine feathered mask with portrait opacity (allow gentle chin drop inside neck/body)
            alpha_f = feather * np.clip(base_roi_alpha * 1.15, 0.0, 1.0)
            alpha_u8 = np.clip(alpha_f * 255.0, 0, 255).astype(np.uint8)

            patch_rgba = np.dstack([roi_bgr, alpha_u8])
            if (pw, ph) != (rw, rh):
                patch_rgba = cv2.resize(patch_rgba, (pw, ph), interpolation=cv2.INTER_AREA)
            patches.append(patch_rgba)

            # Build verification composite for the primary outfit of each teacher
            if outfit_idx == 0:
                comp = base_rgba.copy()
                a3 = (alpha_u8.astype(np.float32) / 255.0)[:, :, None]
                comp[y0:y1, x0:x1, :3] = (roi_bgr * a3 + base_roi_bgr * (1.0 - a3)).astype(np.uint8)
                # Crop face portrait square around head for crisp preview inspection
                eye_y = float((base_pts[33][1] + base_pts[263][1]) * 0.5)
                face_sz = int(mouth_w * 5.2)
                fx0 = max(0, int(cx - face_sz * 0.5))
                fy0 = max(0, int(eye_y - face_sz * 0.42))
                fx1 = min(base_w, fx0 + face_sz)
                fy1 = min(base_h, fy0 + face_sz)
                crop = comp[fy0:fy1, fx0:fx1]
                # Flatten on soft studio gradient background
                bg = np.full((crop.shape[0], crop.shape[1], 3), (235, 240, 248), dtype=np.uint8)
                ca = (crop[:, :, 3:4].astype(np.float32) / 255.0)
                flat = (crop[:, :, :3] * ca + bg * (1.0 - ca)).astype(np.uint8)
                tile = cv2.resize(flat, (240, 240), interpolation=cv2.INTER_AREA)
                labels = ["CLOSED", "SMILE", "OPEN (AH)", "ROUND (OH)"]
                cv2.putText(tile, f"{teacher.upper()} - {labels[s_idx]}", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (30, 41, 59), 2, cv2.LINE_AA)
                preview_tiles.append(tile)

        sprite = np.hstack(patches)
        sprite_path = VIS_DIR / f"{outfit_id}.png"
        cv2.imwrite(str(sprite_path), sprite, [cv2.IMWRITE_PNG_COMPRESSION, 6])

        manifest[outfit_id] = {
            "sprite": f"/assets/teachers/visemes/{outfit_id}.png",
            "frames": ["closed", "smile", "open", "round"],
            "frameW": pw,
            "frameH": ph,
            "box": {
                "x": round(x0 / float(base_w), 5),
                "y": round(y0 / float(base_h), 5),
                "w": round(rw / float(base_w), 5),
                "h": round(rh / float(base_h), 5),
            },
        }
        print(f"[sprite] {outfit_id}.png ({pw*4}x{ph}) OK", flush=True)

        if outfit_idx == 0 and preview_tiles:
            preview_rows.append(np.hstack(preview_tiles))

(VIS_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
if preview_rows:
    sheet = np.vstack(preview_rows)
    cv2.imwrite(str(OUT_DIR / "viseme_preview_sheet.png"), sheet)
    print(f"[preview] viseme_preview_sheet.png {sheet.shape[1]}x{sheet.shape[0]} OK", flush=True)

print(f"DONE: Built {len(manifest)}/15 aligned AI viseme sprites!", flush=True)
