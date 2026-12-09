#!/usr/bin/env python3
"""Build the Colab notebook that runs tela (MiniMax-H3) behind a token-protected
Cloudflare quick tunnel for the lab-dashboard /colab-video page.

Usage: python3 scripts/build-tela-notebook.py [out.ipynb]
"""
import json
import sys
from pathlib import Path

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / 'colab-video' / 'Tela_MiniMaxH3_Studio.ipynb'

INTRO = """# 🎬 Tela MiniMax-H3 Studio (Homelab)

Notebook นี้เปิด **tela** (MiniMax-H3 INT4 + Pika Flex 6-step) บน GPU ของ Colab แล้วส่งลิงก์ Tunnel แบบมี Token กลับไปที่หน้า **`/colab-video`** บน lab-dashboard อัตโนมัติผ่าน Google Drive

**วิธีใช้**
1. เมนู **รันไทม์ → เปลี่ยนประเภทรันไทม์ → GPU `L4`** (T4 / A100 / H100 ใช้ไม่ได้ — tela รองรับเฉพาะ `sm_86` / `sm_89` / `sm_120`)
2. กด **รันไทม์ → เรียกใช้ทั้งหมด** (Run all) แล้วกดอนุญาต Google Drive เมื่อมีป๊อปอัป
3. รอจนเซลล์สุดท้ายขึ้น `✅ READY` แล้วไปที่หน้า `/colab-video` กด **ค้นหา Colab** — เชื่อมต่ออัตโนมัติ
4. ไม่ได้ใช้งานเกิน `IDLE_SHUTDOWN_MIN` นาที → ปิดรันไทม์เองเพื่อประหยัด Compute Units (L4 ≈ 1.7–1.9 CU/ชม.)

ครั้งแรกจะโหลดโมเดล ~32 GB จาก HuggingFace ลงดิสก์ของ Colab (ใช้เวลาประมาณ 3–8 นาที)
"""

CONFIG = r'''#@title ⚙️ 1) ตั้งค่า
USE_DRIVE = True          #@param {type:"boolean"}
IDLE_SHUTDOWN_MIN = 30    #@param {type:"integer"}
CRF = 18                  #@param {type:"integer"}
SPARK = True              #@param {type:"boolean"}
TELA_VERSION = "latest"   #@param {type:"string"}

import os
os.environ["TELA_MODELS"] = "/content/tela-models"
os.environ["PATH"] = os.path.expanduser("~/.local/bin") + ":" + os.environ["PATH"]
DRIVE_DIR = "/content/drive/MyDrive/TelaStudio"
if USE_DRIVE:
    from google.colab import drive
    drive.mount("/content/drive")
    os.makedirs(DRIVE_DIR + "/outputs", exist_ok=True)
print("ok — models dir:", os.environ["TELA_MODELS"])
'''

INSTALL = r'''#@title 🧰 2) ตรวจ GPU + ติดตั้ง tela
import re, subprocess, os, sys

def sh(cmd, check=True):
    print("$", cmd)
    r = subprocess.run(cmd, shell=True, text=True, capture_output=True)
    out = (r.stdout or "") + (r.stderr or "")
    print(out[-4000:])
    if check and r.returncode != 0:
        raise RuntimeError(f"command failed ({r.returncode}): {cmd}")
    return out

smi = sh("nvidia-smi --query-gpu=name,compute_cap,memory.total,driver_version --format=csv,noheader", check=False)
if "NVIDIA" not in smi and "L4" not in smi:
    raise SystemExit("❌ ไม่พบ GPU — เปลี่ยนรันไทม์เป็น GPU L4 ก่อน")
cap = (re.search(r",\s*(\d+\.\d+)\s*,", smi) or [None, "0"])[1]
if cap not in ("8.6", "8.9", "12.0", "12.1"):
    raise SystemExit(f"❌ GPU compute capability {cap} ไม่รองรับ (ต้อง L4 = 8.9) — รันไทม์ → เปลี่ยนประเภทรันไทม์ → L4")

full = sh("nvidia-smi", check=False)
m = re.search(r"CUDA Version:\s*(\d+)\.(\d+)", full)
drv = (int(m.group(1)), int(m.group(2))) if m else (0, 0)
print("Driver CUDA:", drv)
TELA_CUDA = "cu134" if drv >= (13, 0) else "cu128"
if drv < (12, 8):
    # L4 is a datacenter GPU, so NVIDIA forward-compat libs can run CUDA 12.8 userspace on an older driver
    print("⚠️ ไดรเวอร์ต่ำกว่า CUDA 12.8 — ติดตั้ง cuda-compat-12-8 (forward compatibility)")
    sh("apt-get -qq update && apt-get -qq install -y cuda-compat-12-8", check=False)
    compat = "/usr/local/cuda-12.8/compat"
    if not os.path.isdir(compat):
        raise SystemExit("❌ ติดตั้ง cuda-compat ไม่สำเร็จ — ไดรเวอร์ Colab ต่ำเกินไปสำหรับ tela")
    os.environ["LD_LIBRARY_PATH"] = compat + ":" + os.environ.get("LD_LIBRARY_PATH", "")

sh(f"curl -fsSL https://raw.githubusercontent.com/sfumato-ai/tela/main/install.sh | TELA_CUDA={TELA_CUDA} TELA_VERSION={TELA_VERSION} sh", check=False)
sh("tela --version || tela doctor | head -5", check=False)
sh("pip -q install -U 'huggingface_hub[hf_xet]' hf_transfer", check=False)
if not os.path.exists("/content/cloudflared"):
    sh("curl -fsSL -o /content/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 && chmod +x /content/cloudflared")
print("✅ install done")
'''

WEIGHTS = r'''#@title 📦 3) โหลดโมเดล MiniMax-H3 INT4 (~32 GB, ครั้งแรกของรันไทม์)
import os, shutil, time
from concurrent.futures import ThreadPoolExecutor
os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
os.environ["HF_XET_HIGH_PERFORMANCE"] = "1"
from huggingface_hub import hf_hub_download

ROOT = os.environ["TELA_MODELS"]
FILES = [
    ("sfumato-ai/MiniMax-H3-INT4", "text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors", "text_encoders"),
    ("sfumato-ai/MiniMax-H3-INT4", "dit/minimax-h3-ref2va-int4.safetensors", "diffusion_models"),
    ("Comfy-Org/MiniMax-H3", "vae/minimax_h3_video_vae_int8_convrot.safetensors", "vae"),
    ("Comfy-Org/MiniMax-H3", "vae/minimax_h3_audio_vae_fp32.safetensors", "vae"),
    ("Pika-Labs/Pika-H3-Flex", "comfy/loras/pika_h3_flex_ref2va_comfy_bf16.safetensors", "loras"),
]

def fetch(item):
    repo, path, sub = item
    dst = os.path.join(ROOT, sub, os.path.basename(path))
    if os.path.exists(dst) and os.path.getsize(dst) > 1_000_000:
        return f"skip {os.path.basename(dst)}"
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    t = time.time()
    src = hf_hub_download(repo, path, local_dir="/content/hf_dl")
    shutil.move(src, dst)
    return f"done {os.path.basename(dst)} {os.path.getsize(dst)/1e9:.1f} GB in {time.time()-t:.0f}s"

with ThreadPoolExecutor(3) as ex:
    for msg in ex.map(fetch, FILES):
        print(msg)
shutil.rmtree("/content/hf_dl", ignore_errors=True)
print("✅ weights ready")
'''

SERVE = r'''#@title 🚀 4) เปิด tela serve + Tunnel แล้วรอรับงาน (ปล่อยเซลล์นี้รันค้างไว้)
import http.server, socketserver, threading, subprocess, urllib.request, urllib.error
import json, os, re, secrets, time, uuid, shutil

TELA_PORT, PROXY_PORT = 8765, 8000
TELA = f"http://127.0.0.1:{TELA_PORT}"
TOKEN = secrets.token_urlsafe(24)
REF_DIR = "/content/tela_refs"; os.makedirs(REF_DIR, exist_ok=True)
STATE = {"last": time.time(), "started": time.time(), "shutdown": False, "url": None}
GPU = subprocess.run("nvidia-smi --query-gpu=name,memory.total --format=csv,noheader", shell=True, text=True, capture_output=True).stdout.strip()

# --- tela serve ---
cmd = ["tela", "serve", "--checkpoint", "minimax-h3-ref2va-int4.safetensors",
       "--quant", "dit=w4a8", "--quant", "vae-video-dec=int8",
       "--lora", "pika_h3_flex_ref2va_comfy_bf16.safetensors:1.0:branch",
       "--crf", str(CRF), "--listen", f"127.0.0.1:{TELA_PORT}"]
if SPARK:
    cmd += ["--spark", "on"]
tela_log = open("/content/tela-serve.log", "w")
tela_proc = subprocess.Popen(cmd, stdout=tela_log, stderr=subprocess.STDOUT, env=os.environ.copy())
print("starting:", " ".join(cmd))
for _ in range(240):
    try:
        urllib.request.urlopen(TELA + "/health", timeout=3).read()
        break
    except Exception:
        if tela_proc.poll() is not None:
            print(open("/content/tela-serve.log").read()[-3000:])
            raise SystemExit("❌ tela serve หยุดทำงาน — ดู log ด้านบน")
        time.sleep(2)
print("tela health:", urllib.request.urlopen(TELA + "/health", timeout=5).read().decode()[:400])

# --- token proxy (the only thing exposed through the tunnel) ---
def tail(path, n=60):
    try:
        return "".join(open(path, errors="replace").readlines()[-n:])
    except Exception as e:
        return str(e)

class Proxy(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def _send(self, code, body, ctype="application/json"):
        if not isinstance(body, (bytes, bytearray)):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else None
    def _route(self, method):
        tok = self.headers.get("X-Tela-Token") or self.headers.get("Authorization", "").replace("Bearer ", "")
        if not secrets.compare_digest(tok or "", TOKEN):
            return self._send(401, {"error": "unauthorized"})
        path = self.path
        if path not in ("/health", "/_ctl/ping") and not path.startswith("/_ctl/logs"):
            STATE["last"] = time.time()
        try:
            if path.startswith("/_ctl/"):
                return self._ctl(method, path)
            return self._forward(method, path)
        except Exception as e:
            return self._send(502, {"error": f"{type(e).__name__}: {e}"})
    def _ctl(self, method, path):
        if path == "/_ctl/ping":
            return self._send(200, {"ok": True, "gpu": GPU, "uptime_s": int(time.time() - STATE["started"]),
                                    "idle_s": int(time.time() - STATE["last"]), "idle_limit_min": IDLE_SHUTDOWN_MIN,
                                    "tela_alive": tela_proc.poll() is None})
        if path.startswith("/_ctl/logs"):
            return self._send(200, {"log": tail("/content/tela-serve.log")})
        if path.startswith("/_ctl/upload") and method in ("PUT", "POST"):
            name = re.sub(r"[^A-Za-z0-9._-]", "_", (path.split("name=", 1) + [""])[1].split("&")[0])[-80:] or "ref.bin"
            dst = os.path.join(REF_DIR, f"{uuid.uuid4().hex[:10]}_{name}")
            with open(dst, "wb") as f:
                f.write(self._body() or b"")
            return self._send(200, {"path": dst, "bytes": os.path.getsize(dst)})
        if path == "/_ctl/shutdown" and method == "POST":
            STATE["shutdown"] = True
            return self._send(200, {"ok": True, "message": "runtime will be released"})
        return self._send(404, {"error": "unknown ctl"})
    def _forward(self, method, path):
        body = self._body() if method in ("POST", "PUT") else None
        hdrs = {k: v for k, v in self.headers.items() if k.lower() in ("content-type", "accept")}
        req = urllib.request.Request(TELA + path, data=body, method=method, headers=hdrs)
        try:
            resp = urllib.request.urlopen(req, timeout=600)
            code, data, ctype = resp.status, resp.read(), resp.headers.get("Content-Type", "application/octet-stream")
        except urllib.error.HTTPError as e:
            code, data, ctype = e.code, e.read(), e.headers.get("Content-Type", "application/json")
        if USE_DRIVE and code == 200 and re.match(r"^/v1/videos/[^/]+/content", path):
            vid = path.split("/")[3]
            try:
                with open(f"{DRIVE_DIR}/outputs/{vid}.mp4", "wb") as f:
                    f.write(data)
            except Exception as e:
                print("drive backup failed:", e)
        return self._send(code, data, ctype)
    def do_GET(self): self._route("GET")
    def do_POST(self): self._route("POST")
    def do_PUT(self): self._route("PUT")
    def do_DELETE(self): self._route("DELETE")

class TServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
proxy = TServer(("127.0.0.1", PROXY_PORT), Proxy)
threading.Thread(target=proxy.serve_forever, daemon=True).start()

# --- Cloudflare quick tunnel ---
cf = subprocess.Popen(["/content/cloudflared", "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{PROXY_PORT}"],
                      stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
def watch_cf():
    for line in cf.stdout:
        m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
        if m and not STATE["url"]:
            STATE["url"] = m.group(0)
threading.Thread(target=watch_cf, daemon=True).start()
for _ in range(60):
    if STATE["url"]:
        break
    time.sleep(1)
if not STATE["url"]:
    raise SystemExit("❌ เปิด Cloudflare tunnel ไม่สำเร็จ")

def publish(extra=None):
    info = {"url": STATE["url"], "token": TOKEN, "gpu": GPU, "started": int(STATE["started"]),
            "updated": int(time.time()), "idle_limit_min": IDLE_SHUTDOWN_MIN, "stopped": False}
    info.update(extra or {})
    if USE_DRIVE:
        with open(f"{DRIVE_DIR}/endpoint.json", "w") as f:
            json.dump(info, f)
publish()
print("\n" + "=" * 70)
print("✅ READY —", GPU)
print("หน้าเว็บ lab-dashboard → /colab-video → กด 'ค้นหา Colab' (อ่านจาก Drive อัตโนมัติ)")
print("หรือวางค่านี้ในช่อง 'เชื่อมต่อด้วยมือ':")
print(f"   {STATE['url']}#{TOKEN}")
print("=" * 70 + "\n")

# --- keep-alive / idle shutdown loop ---
def busy():
    try:
        h = json.loads(urllib.request.urlopen(TELA + "/health", timeout=5).read())
        return any(isinstance(v, (int, float)) and v > 0 and any(k in key for k in ("queue", "active", "running", "pending"))
                   for key, v in _flatten(h).items())
    except Exception:
        return False
def _flatten(d, pre=""):
    out = {}
    for k, v in (d.items() if isinstance(d, dict) else []):
        key = f"{pre}{k}".lower()
        if isinstance(v, dict):
            out.update(_flatten(v, key + "."))
        else:
            out[key] = v
    return out

last_pub = time.time()
try:
    while True:
        time.sleep(5)
        if busy():
            STATE["last"] = time.time()
        idle_min = (time.time() - STATE["last"]) / 60
        if tela_proc.poll() is not None:
            print("❌ tela serve exited:\n", tail("/content/tela-serve.log"))
            STATE["shutdown"] = True
        if STATE["shutdown"] or (IDLE_SHUTDOWN_MIN > 0 and idle_min >= IDLE_SHUTDOWN_MIN):
            print(f"🛑 ปิดรันไทม์ (idle {idle_min:.0f} นาที / สั่งปิด)")
            publish({"stopped": True})
            time.sleep(3)
            from google.colab import runtime
            runtime.unassign()
            break
        if time.time() - last_pub > 300:
            publish(); last_pub = time.time()
except KeyboardInterrupt:
    publish({"stopped": True})
    print("หยุดแล้ว (รันไทม์ยังเปิดอยู่ — อย่าลืมปิดเพื่อไม่ให้เสีย CU)")
'''


def code(src):
    return {"cell_type": "code", "metadata": {"cellView": "form"}, "execution_count": None, "outputs": [],
            "source": src.strip("\n").splitlines(keepends=True)}


nb = {
    "nbformat": 4, "nbformat_minor": 0,
    "metadata": {
        "colab": {"provenance": [], "gpuType": "L4", "name": "Tela_MiniMaxH3_Studio.ipynb"},
        "accelerator": "GPU",
        "kernelspec": {"name": "python3", "display_name": "Python 3"},
        "language_info": {"name": "python"},
    },
    "cells": [
        {"cell_type": "markdown", "metadata": {}, "source": INTRO.strip("\n").splitlines(keepends=True)},
        code(CONFIG), code(INSTALL), code(WEIGHTS), code(SERVE),
    ],
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(nb, ensure_ascii=False, indent=1), encoding="utf-8")
for c in nb["cells"]:
    if c["cell_type"] == "code":
        compile("".join(l for l in c["source"] if not l.lstrip().startswith("!")), "<cell>", "exec")
print(OUT)
