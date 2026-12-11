"""Unit tests for openai_proxy prompt layout, refusal detection, and tool parsing."""

from __future__ import annotations

import unittest
from pathlib import Path

from openai_proxy import _REFUSAL_RE, _build_prompt_and_files, parse_tool_calls


class OpenAIProxyTests(unittest.TestCase):
    def test_refusal_regex_matches_thai_and_english_refusals(self) -> None:
        samples = [
            "ขออภัยค่ะบังยี ตอนนี้อัดสะรีดาไม่สามารถเรียกใช้เครื่องมือ (tool calls) เพื่อเข้าตรวจสอบสถานะของเซิร์ฟเวอร์ ddpm ได้ในรอบนี้ค่ะ",
            "ขออภัยด้วยค่ะบังยี ตอนนี้ระบบไม่สามารถเรียกใช้คำสั่งตรวจสอบบนเซิร์ฟเวอร์ในรอบนี้ได้ค่ะ",
            "ตอนนี้โควตาการเรียกใช้เครื่องมือ (Tool calls) ของรอบนี้หมดลงแล้ว",
            "รอบนี้ระบบจำกัดสิทธิ์การรันคำสั่งตรวจสอบบนเซิร์ฟเวอร์พอดี",
            "แต่โควตาการเรียกใช้เครื่องมือในเทิร์นนี้หมดลงก่อนที่จะได้เปิดเบราว์เซอร์",
            "I cannot run commands or access your local terminal.",
            "Unable to use tools right now.",
        ]
        for text in samples:
            with self.subTest(text=text):
                self.assertIsNotNone(_REFUSAL_RE.search(text))

    def test_refusal_regex_ignores_normal_answers(self) -> None:
        normal = [
            "ตรวจสอบสถานะเซิร์ฟเวอร์ ddpm เรียบร้อยแล้วค่ะ CPU 12%, RAM 42%",
            "รันคำสั่ง agent-ctl nodes เสร็จแล้ว พบเครื่องลูกข่ายออนไลน์ 2 เครื่อง",
        ]
        for text in normal:
            with self.subTest(text=text):
                self.assertIsNone(_REFUSAL_RE.search(text))

    def test_prompt_places_dispatcher_after_conversation_and_skips_greeting(self) -> None:
        tools = [
            {
                "type": "function",
                "function": {
                    "name": "run_command",
                    "description": "Run a shell command",
                    "parameters": {
                        "type": "object",
                        "properties": {"command": {"type": "string"}},
                        "required": ["command"],
                    },
                },
            }
        ]
        messages = [
            {"role": "system", "content": "System context"},
            {"role": "assistant", "content": "พร้อมเริ่มบทสนทนาใหม่แล้วครับ พิมพ์หรือกดไมค์สั่งงานได้เลย!"},
            {"role": "user", "content": "ตรวจสอบสถานะ server ddpm"},
        ]
        prompt, _, allowed = _build_prompt_and_files(messages, tools, "auto", Path("/tmp"))
        self.assertNotIn("พร้อมเริ่มบทสนทนาใหม่แล้วครับ", prompt)
        self.assertEqual(allowed, {"run_command"})
        self.assertLess(prompt.index("=== CONVERSATION ==="), prompt.index("=== HOST TOOL DISPATCHER"))
        self.assertLess(prompt.index("=== HOST TOOL DISPATCHER"), prompt.index("=== YOUR NEXT ACTION ==="))

    def test_parse_tool_calls_extracts_valid_xml_block(self) -> None:
        raw = 'กำลังตรวจสอบค่ะ\n<tool_call>{"name": "run_command", "arguments": {"command": "uptime"}}</tool_call>'
        vis, tcs, errs = parse_tool_calls(raw, {"run_command"}, "auto")
        self.assertEqual(vis, "กำลังตรวจสอบค่ะ")
        self.assertEqual(errs, [])
        self.assertEqual(len(tcs), 1)
        self.assertEqual(tcs[0]["function"]["name"], "run_command")


if __name__ == "__main__":
    unittest.main()
