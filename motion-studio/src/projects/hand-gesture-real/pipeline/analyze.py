# Run MediaPipe HandLandmarker over each clip; emit per-frame landmarks as the live page would see them.
import glob, json, os, urllib.request
import cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision

IN, OUT, CACHE = os.environ["LAB_IN_DIR"], os.environ["LAB_OUT_DIR"], os.environ["LAB_CACHE_DIR"]
model = os.path.join(CACHE, "hand_landmarker.task")
if not os.path.exists(model):
    urllib.request.urlretrieve("https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task", model)

clips = sorted(glob.glob(os.path.join(IN, "**", "*.mp4"), recursive=True))
for n, path in enumerate(clips):
    name = os.path.splitext(os.path.basename(path))[0]
    print(f"LAB_PROGRESS {int(100*n/len(clips))} {name}", flush=True)
    opts = vision.HandLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=model),
        running_mode=vision.RunningMode.VIDEO, num_hands=2,
        min_hand_detection_confidence=0.5, min_hand_presence_confidence=0.5, min_tracking_confidence=0.5)
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 24
    frames = []
    with vision.HandLandmarker.create_from_options(opts) as lm:
        i = 0
        while True:
            ok, img = cap.read()
            if not ok: break
            raw = cv2.flip(img, 1)  # clips are mirror view; the live page feeds raw camera frames
            res = lm.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(raw, cv2.COLOR_BGR2RGB)), int(i * 1000 / fps))
            hands = []
            for k, pts in enumerate(res.hand_landmarks):
                hands.append({"label": res.handedness[k][0].category_name, "score": round(res.handedness[k][0].score, 3),
                              "landmarks": [{"x": round(p.x, 5), "y": round(p.y, 5), "z": round(p.z, 5)} for p in pts]})
            frames.append({"t": round(i * 1000 / fps, 1), "hands": hands})
            i += 1
    json.dump({"clip": name, "fps": fps, "frames": frames}, open(os.path.join(OUT, name + ".json"), "w"))
    print(name, len(frames), "frames", sum(1 for f in frames if f["hands"]), "with hands", flush=True)
print("LAB_PROGRESS 100 done", flush=True)
