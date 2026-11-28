#!/usr/bin/env python3
"""Mirror the clips already published on YouTube to the Facebook Page (Reels <=90s, else normal video).

Run with the youtube venv python (needs the YouTube API for titles/descriptions):
  /home/dev/.local/share/lab-social/venv/bin/python fb_backlog.py [--dry-run] [--only YT_ID] [--delay 20]

State: /home/dev/.gemini/outputs/video-studio/facebook_posted.json  (youtubeId -> facebook post). Already-posted clips are skipped.
"""
import argparse, json, re, subprocess, sys, time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, "/home/dev/projects/homelab-server/youtube-upload")
VIDEOS = Path("/home/dev/.gemini/outputs/videos")
STATE = Path("/home/dev/.gemini/outputs/video-studio/facebook_posted.json")
FB = "/home/dev/.local/bin/fb-upload"

# youtubeId -> local master file (verified by duration against the YouTube copy)
MANIFEST = {
    "4ZWhl9SrmvI": "studio_mwt7hjnj-40a519_v2.mp4",
    "xc6pLfmP80U": "studio_mwtn3ge4-0ab61a.mp4",
    "lGklyrMHgJg": "cpu_how_it_works.mp4",
    "6gXMVzM4Ozk": "studio_mwtphjfz-f7d35f.mp4",
    "8v8diru7YsY": "studio_mwt5mc6y-9def46.mp4",
    "h18YDpXVjnk": "root-canal-explainer.mp4",
    "RSb4J0wFqQk": "solar_panel_explainer.mp4",
    "o_Mk5E0OxMU": "studio_daily-news-20261127.mp4",
}
# already on the page before this script existed
SEED = {"4ZWhl9SrmvI": {"id": "1177773544752847", "url": "https://www.facebook.com/reel/1177773544752847"}}


def load():
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save(d):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", default="")
    ap.add_argument("--delay", type=int, default=20)
    a = ap.parse_args()

    state = load()
    for k, v in SEED.items():
        state.setdefault(k, {**v, "postedAt": "seed", "mode": "reel"})
    if not a.dry_run:
        save(state)

    import yt_upload as y
    snippets = {r["id"]: r["snippet"] for r in y.service().videos().list(part="snippet", id=",".join(MANIFEST)).execute()["items"]}

    todo = [k for k in MANIFEST if k not in state and (not a.only or k == a.only)]
    print(f"to post: {len(todo)} / {len(MANIFEST)}  (already posted: {len(MANIFEST) - len(todo)})")
    for n, yt_id in enumerate(todo, 1):
        f = VIDEOS / MANIFEST[yt_id]
        sn = snippets.get(yt_id)
        if not f.exists() or not sn:
            print(f"[skip] {yt_id}: missing file or YouTube snippet"); continue
        title = re.sub(r"\s*#shorts\b", "", sn["title"], flags=re.I).strip()[:100]
        desc = re.sub(r"\s*#shorts\b", "", sn.get("description", ""), flags=re.I).strip()
        print(f"[{n}/{len(todo)}] {yt_id} -> {f.name} | {title}")
        if a.dry_run:
            continue
        r = subprocess.run([FB, "upload", str(f), "--title", title, "--description", desc[:2200], "--privacy", "public", "--mode", "auto"],
                           capture_output=True, text=True, timeout=1200)
        out = None
        for line in reversed((r.stdout or "").strip().splitlines()):
            if line.startswith("{"):
                try:
                    out = json.loads(line); break
                except Exception:
                    pass
        if r.returncode == 0 and out and out.get("url"):
            state[yt_id] = {"id": out["id"], "url": out["url"], "mode": out.get("mode"), "postedAt": datetime.now(timezone.utc).isoformat()}
            save(state)
            print(f"   OK {out['mode']}: {out['url']}")
        else:
            print(f"   FAIL: {(r.stderr or r.stdout).strip().splitlines()[-1][:300] if (r.stderr or r.stdout) else r.returncode}")
        if n < len(todo):
            time.sleep(a.delay)


if __name__ == "__main__":
    main()
