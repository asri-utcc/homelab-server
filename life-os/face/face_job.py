"""Face job (runs on an Agent Hub worker, never on homelab): SCRFD det_10g + ArcFace w600k_r50 via onnxruntime.

Input  (LAB_IN_DIR): imgs/*.jpg — camwatch events "<event_id>.jpg", enrollment photos "enroll-<x>.jpg"
Output (LAB_OUT_DIR): faces.json [{img, i, box, face_px, score, blur, frontal, emb[512]}] + thumbs/<img>_<i>.jpg
"""
import glob, json, os, urllib.request, zipfile
import numpy as np, cv2, onnxruntime as ort

ind, outd, cache = os.environ["LAB_IN_DIR"], os.environ["LAB_OUT_DIR"], os.environ["LAB_CACHE_DIR"]
mdir = os.path.join(cache, "buffalo_l")
if not os.path.exists(os.path.join(mdir, "w600k_r50.onnx")):
    print("LAB_PROGRESS 3 downloading buffalo_l", flush=True)
    z = os.path.join(cache, "buffalo_l.zip")
    urllib.request.urlretrieve("https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip", z)
    os.makedirs(mdir, exist_ok=True); zipfile.ZipFile(z).extractall(mdir)
    for p in glob.glob(os.path.join(mdir, "**", "*.onnx"), recursive=True):
        os.replace(p, os.path.join(mdir, os.path.basename(p)))
so = ort.SessionOptions(); so.intra_op_num_threads = 4
det = ort.InferenceSession(os.path.join(mdir, "det_10g.onnx"), so, providers=["CPUExecutionProvider"])
rec = ort.InferenceSession(os.path.join(mdir, "w600k_r50.onnx"), so, providers=["CPUExecutionProvider"])
ARC = np.array([[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]], np.float32)


def detect(img, size=1280, thr=0.45):
    h, w = img.shape[:2]; s = size / max(h, w)
    nh, nw = int(h * s), int(w * s)
    pad = np.zeros((size, size, 3), np.uint8); pad[:nh, :nw] = cv2.resize(img, (nw, nh))
    blob = cv2.dnn.blobFromImage(pad, 1 / 128, (size, size), (127.5, 127.5, 127.5), swapRB=True)
    outs = det.run(None, {det.get_inputs()[0].name: blob})
    boxes, kpss, scores = [], [], []
    for i, st in enumerate((8, 16, 32)):
        sc, bb, kp = outs[i][:, 0] if outs[i].ndim == 2 else outs[i][0][:, 0], outs[i + 3], outs[i + 6]
        if bb.ndim == 3: bb, kp = bb[0], kp[0]
        fh, fw = size // st, size // st
        c = np.stack(np.mgrid[:fh, :fw][::-1], -1).reshape(-1, 2).astype(np.float32) * st
        c = np.repeat(c, 2, 0)
        keep = np.where(sc >= thr)[0]
        bb, kp = bb * st, kp * st
        b = np.stack([c[:, 0] - bb[:, 0], c[:, 1] - bb[:, 1], c[:, 0] + bb[:, 2], c[:, 1] + bb[:, 3]], -1)
        k = np.stack([c[:, i % 2] + kp[:, i] for i in range(10)], -1).reshape(-1, 5, 2)
        boxes.append(b[keep]); kpss.append(k[keep]); scores.append(sc[keep])
    b, k, sc = np.concatenate(boxes) / s, np.concatenate(kpss) / s, np.concatenate(scores)
    if not len(sc):
        return []
    idx = cv2.dnn.NMSBoxes([[x1, y1, x2 - x1, y2 - y1] for x1, y1, x2, y2 in b], sc.tolist(), thr, 0.4)
    return [(b[i], k[i], float(sc[i])) for i in np.array(idx).reshape(-1)]


def embed(img, kps):
    M, _ = cv2.estimateAffinePartial2D(kps.astype(np.float32), ARC, method=cv2.LMEDS)
    face = cv2.warpAffine(img, M, (112, 112))
    blob = cv2.dnn.blobFromImage(face, 1 / 127.5, (112, 112), (127.5, 127.5, 127.5), swapRB=True)
    e = rec.run(None, {rec.get_inputs()[0].name: blob})[0][0]
    return e / np.linalg.norm(e), face


def frontal(k):
    """1.0 = nose centred between the eyes, 0.5 = nose over one eye (3/4 view), 0 = full profile."""
    (lx, _), (rx, _), (nx, _) = k[0], k[1], k[2]
    span = abs(rx - lx) + 1e-6
    return float(max(0.0, 1 - abs((nx - lx) / span - 0.5)))


imgs = sorted(glob.glob(os.path.join(ind, "**", "*.jpg"), recursive=True))
rows = []
os.makedirs(os.path.join(outd, "thumbs"), exist_ok=True)
for n, p in enumerate(imgs):
    im = cv2.imdecode(np.fromfile(p, np.uint8), cv2.IMREAD_COLOR)
    if im is None:
        continue
    name = os.path.basename(p)[:-4]
    # HA cloud snapshots are 640x360 — upscale so small faces still reach the detector's anchors
    scale = 3.0 if im.shape[1] <= 900 else (2.0 if im.shape[1] <= 1400 else 1.0)
    work = cv2.resize(im, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC) if scale != 1 else im
    faces = detect(work, size=min(2560, -(-max(work.shape[:2]) // 32) * 32), thr=0.35)
    for j, (b, k, sc) in enumerate(faces):
        e, aligned = embed(work, k)
        x1, y1, x2, y2 = (b / scale).astype(int)
        fw, fh = x2 - x1, y2 - y1
        # human-friendly thumb: face + 60% margin from the original frame
        mx, my = int(fw * 0.6), int(fh * 0.6)
        crop = im[max(0, y1 - my):min(im.shape[0], y2 + my), max(0, x1 - mx):min(im.shape[1], x2 + mx)]
        if crop.size:
            crop = cv2.resize(crop, (160, int(160 * crop.shape[0] / max(1, crop.shape[1]))), interpolation=cv2.INTER_CUBIC)
            cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 88])[1].tofile(os.path.join(outd, "thumbs", f"{name}_{j}.jpg"))
        rows.append({"img": name, "i": j, "box": [int(x1), int(y1), int(x2), int(y2)], "face_px": int(fw),
                     "score": round(sc, 3), "blur": round(float(cv2.Laplacian(cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()), 1),
                     "frontal": round(frontal(k), 3), "emb": [round(float(v), 5) for v in e]})
    print(f"LAB_PROGRESS {5 + int(90 * (n + 1) / max(1, len(imgs)))} {name} faces={len(faces)}", flush=True)
with open(os.path.join(outd, "faces.json"), "w", encoding="utf-8") as f:
    json.dump({"images": len(imgs), "faces": rows}, f, ensure_ascii=False)
print("LAB_PROGRESS 100 done", flush=True)
