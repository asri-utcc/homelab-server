#!/usr/bin/env python3
"""ทดสอบ ai_router_client.py (เซิร์ฟเวอร์ปลอม · ไม่เรียก AI):  python3 test_ai_router_client.py"""
import http.server
import json
import os
import threading
import unittest

import ai_router_client as arc


class _Handler(http.server.BaseHTTPRequestHandler):
    calls: list = []

    def do_POST(self):  # noqa: N802
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
        _Handler.calls.append((self.path, body))
        out = {
            "ok": True, "task": body.get("task"), "type": "chat", "tier": body.get("tier") or "high", "label": "t",
            "candidates": [
                {"model": "gemini-4-hydrogen-high", "engine": "agy", "account": "g1", "home": "/home/dev"},
                {"model": "gemini-4-neon-high", "engine": "agy", "account": "g2", "home": "/home/dev/.agy-profiles/acc2"},
            ],
        }
        data = json.dumps(out).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):  # quiet
        pass


class ClientTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = http.server.HTTPServer(("127.0.0.1", 0), _Handler)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def test_router_first_then_fallback_dedup_and_main_home_none(self):
        arc.ROUTER_BASE = self.base
        att, src = arc.agy_attempts("video.script", fallback=[("gemini-4-neon-high", "/home/dev/.agy-profiles/acc2"), ("gemini-3.8-flash-medium", None)])
        self.assertEqual(att, [
            ("gemini-4-hydrogen-high", None),                       # g1 → None แบบสคริปต์เดิม
            ("gemini-4-neon-high", "/home/dev/.agy-profiles/acc2"),  # ไม่ซ้ำกับ fallback
            ("gemini-3.8-flash-medium", None),
        ])
        self.assertIn("router video.script", src)
        path, body = _Handler.calls[-1]
        self.assertEqual(path, "/api/ai-router/task-candidates")
        self.assertEqual(body["engines"], ["agy"])

    def test_tier_override_is_sent(self):
        arc.ROUTER_BASE = self.base
        arc.agy_attempts("cron.health", tier="high")
        self.assertEqual(_Handler.calls[-1][1]["tier"], "high")

    def test_router_down_uses_fallback(self):
        arc.ROUTER_BASE = "http://127.0.0.1:9"  # ไม่มีใครฟัง
        att, src = arc.agy_attempts("video.script", fallback=[("gemini-4-neon-high", None)])
        self.assertEqual(att, [("gemini-4-neon-high", None)])
        self.assertIn("fallback", src)


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    unittest.main(verbosity=1)
