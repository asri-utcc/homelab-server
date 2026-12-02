#!/usr/bin/env python3
"""ai_router_client.py — ให้สคริปต์อัตโนมัติ (โรงงานวิดีโอ, คลิปรายวัน, YouTube tuner ...) เลือกโมเดลผ่านสมองกลาง

แทนการเขียนชื่อโมเดลตายตัว:
    from ai_router_client import agy_attempts
    attempts, source = agy_attempts("video.script", fallback=[("gemini-4-neon-high", None)])
    for model, home in attempts: ...

- เรียก POST /api/ai-router/task-candidates (ไม่เรียกตัวคัดงาน → ไม่เสียโควตาเพิ่ม)
- สมองกลางเรียงผู้สมัครตามโควตา/ต้นทุน/คุณภาพของงานนั้น (ดู TASK_PROFILES ใน lab-dashboard/ai-router.js)
- ถ้าแดชบอร์ดไม่ตอบ → ใช้รายการ fallback ของสคริปต์เดิม งานไม่สะดุด
- home ของบัญชีหลัก (g1) ส่งกลับเป็น None ให้เหมือนรูปแบบเดิมของสคริปต์
"""
from __future__ import annotations

import json
import os
import urllib.request

ROUTER_BASE = os.environ.get("AI_ROUTER_URL", "http://172.17.0.1:8090").rstrip("/")
MAIN_HOME = "/home/dev"
DEFAULT_TIMEOUT = 15


def task_candidates(task: str, *, engines: tuple[str, ...] = ("agy",), tier: str | None = None,
                    timeout: int = DEFAULT_TIMEOUT) -> tuple[list[dict], dict]:
    """คืน (candidates, meta) · ล้มเหลว → ([], {"error": ...})"""
    body = {"task": task, "engines": list(engines)}
    if tier:
        body["tier"] = tier
    try:
        req = urllib.request.Request(
            f"{ROUTER_BASE}/api/ai-router/task-candidates",
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        # orchestrator แตกทีมในตัว (แพง) — งานอัตโนมัติแบบข้อความเดียวไม่ใช้
        cands = [c for c in (data.get("candidates") or []) if c.get("model") and "orchestrator" not in str(c.get("model"))]
        meta = {k: data.get(k) for k in ("task", "type", "tier", "label")}
        return cands, meta
    except Exception as exc:  # noqa: BLE001 — ห้ามทำให้สคริปต์ล้มเพราะสมองกลางไม่ตอบ
        return [], {"error": str(exc)[:200]}


def _norm_home(home: str | None) -> str | None:
    if not home or os.path.realpath(home) == os.path.realpath(MAIN_HOME):
        return None
    return home


def agy_attempts(task: str, *, fallback: list[tuple[str, str | None]] | None = None, tier: str | None = None,
                 max_router: int = 6) -> tuple[list[tuple[str, str | None]], str]:
    """ลำดับ (model, home) สำหรับเรียก agy CLI · ผู้สมัครจากสมองกลางก่อน แล้วต่อท้ายด้วย fallback เดิมที่ยังไม่ซ้ำ"""
    cands, meta = task_candidates(task, engines=("agy",), tier=tier)
    attempts: list[tuple[str, str | None]] = []
    seen = set()
    for c in cands[:max_router]:
        key = (c["model"], _norm_home(c.get("home")))
        if key not in seen:
            seen.add(key)
            attempts.append(key)
    for m, h in (fallback or []):
        key = (m, _norm_home(h))
        if key not in seen:
            seen.add(key)
            attempts.append(key)
    if cands:
        source = f"router {meta.get('task')} ({meta.get('type')}:{meta.get('tier')}) → {cands[0]['model']}@{cands[0].get('account')}"
    else:
        source = f"router unavailable ({meta.get('error', 'no candidates')}) → fallback"
    return attempts, source


if __name__ == "__main__":
    import sys

    t = sys.argv[1] if len(sys.argv) > 1 else "cron.default"
    att, src = agy_attempts(t, fallback=[("gemini-4-hydrogen-medium", None)])
    print(src)
    for m, h in att:
        print(f"  {m}  {h or 'g1'}")
