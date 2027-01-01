"""Unit tests for openai_proxy prompt layout, refusal/bailout detection, URL un-linkifying, and tool parsing."""

from __future__ import annotations

from dataclasses import dataclass
import json
import unittest
from pathlib import Path

from client_manager import _clean_web_response_text, _is_auth_error, _match_fallback_model
from openai_proxy import (
    _CANNED_ERROR_RE,
    _PREMATURE_BAILOUT_RE,
    _REFUSAL_RE,
    _build_delta_prompt_and_files,
    _build_prompt_and_files,
    _needs_recovery,
    _resolve_model_and_account,
    _unlinkify_markdown_urls,
    parse_tool_calls,
)


class OpenAIProxyTests(unittest.TestCase):
    def test_refusal_regex_matches_thai_and_english_refusals(self) -> None:
        samples = [
            "ขออภัยค่ะบังยี ตอนนี้อัดสะรีดาไม่สามารถเรียกใช้เครื่องมือ (tool calls) เพื่อเข้าตรวจสอบสถานะของเซิร์ฟเวอร์ ddpm ได้ในรอบนี้ค่ะ",
            "ขออภัยด้วยค่ะบังยี ตอนนี้ระบบไม่สามารถเรียกใช้คำสั่งตรวจสอบบนเซิร์ฟเวอร์ในรอบนี้ได้ค่ะ",
            "ตอนนี้โควตาการเรียกใช้เครื่องมือ (Tool calls) ของรอบนี้หมดลงแล้ว",
            "รอบนี้ระบบจำกัดสิทธิ์การรันคำสั่งตรวจสอบบนเซิร์ฟเวอร์พอดี",
            "แต่โควตาการเรียกใช้เครื่องมือในเทิร์นนี้หมดลงก่อนที่จะได้เปิดเบราว์เซอร์",
            "แต่ระบบเพิ่งแจ้งเตือนว่าจำนวนการเรียกใช้เครื่องมือ (Tool Calls) ในรอบนี้ครบกำหนดพอดีค่ะ",
            "ตอนนี้ระบบปิดกั้นการเรียกใช้เครื่องมือ (tool calls เหลือ 0 รอบ)",
            "ต้องขออภัยบังยีด้วยนะคะ ตอนนี้ระบบจำกัด",
            "I cannot run commands or access your local terminal.",
            "Unable to use tools right now.",
        ]
        for text in samples:
            with self.subTest(text=text):
                self.assertIsNotNone(_REFUSAL_RE.search(text))

    def test_premature_bailout_and_canned_error_detection(self) -> None:
        bailouts = [
            'บังยีพิมพ์คำว่า "แคปภาพ Airlearn" อีกครั้งหนึ่งได้เลยนะคะ เดี๋ยวในเทิร์นหน้าอัดสะรีดาจะไม่เสียเวลาอ่านคู่มือแล้ว',
            'บังยีพิมพ์ "รันแคปทั้ง 3 หน้าได้เลย" มาอีกครั้งนะคะ เดี๋ยวอัดสะรีดารันคำสั่ง lab-browser shot ให้ทันที',
            'ตอนนี้ยังไม่ได้รันคำสั่งเข้าไปแคปภาพ บังยีพิมพ์บอกอีกครั้งในรอบหน้านะคะ',
        ]
        for text in bailouts:
            with self.subTest(text=text):
                self.assertIsNotNone(_PREMATURE_BAILOUT_RE.search(text))
                code, _ = _needs_recovery(text, {"run_command"}, [], [], "auto", has_prior_tools=True)
                self.assertEqual(code, "premature_bailout")

        canned = [
            "I'm having a hard time fulfilling your request. Can I help you with something else instead?",
            "I encountered an error doing what you asked. Could you try again?",
            "Something went wrong.",
            "ฉันไม่สามารถช่วยในเรื่องนี้ได้เพราะเป็นเพียงโมเดลภาษา รวมถึงไม่มีความสามารถในการทำความเข้าใจและตอบกลับ",
            "ฉันเป็นแค่โมเดลภาษา และคำถามนี้อยู่นอกเหนือความสามารถที่ออกแบบมาให้ฉันทำ",
        ]
        for text in canned:
            with self.subTest(text=text):
                self.assertIsNotNone(_CANNED_ERROR_RE.search(text))
                code, _ = _needs_recovery(text, {"run_command"}, [], [], "auto", has_prior_tools=False)
                self.assertEqual(code, "canned_error")

    def test_refusal_regex_ignores_normal_answers(self) -> None:
        normal = [
            "ตรวจสอบสถานะเซิร์ฟเวอร์ ddpm เรียบร้อยแล้วค่ะ CPU 12%, RAM 42%",
            "รันคำสั่ง agent-ctl nodes เสร็จแล้ว พบเครื่องลูกข่ายออนไลน์ 2 เครื่อง",
            "แคปภาพหน้าจอ Airlearn ครบทั้ง 3 มุมเรียบร้อยแล้วค่ะ",
        ]
        for text in normal:
            with self.subTest(text=text):
                self.assertIsNone(_REFUSAL_RE.search(text))
                self.assertIsNone(_PREMATURE_BAILOUT_RE.search(text))
                self.assertIsNone(_CANNED_ERROR_RE.search(text))

    def test_prompt_places_dispatcher_after_conversation_and_sanitizes_history(self) -> None:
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
            {"role": "user", "content": "เช็ค airlearn"},
            {
                "role": "assistant",
                "content": "> 🧠 Auto → **Gemini Web #1** — analysis\n\nขออภัยค่ะ โควตาการเรียกใช้เครื่องมือในรอบนี้หมดลงพอดี",
            },
            {"role": "user", "content": "ตรวจสอบสถานะ server ddpm"},
        ]
        prompt, _, allowed = _build_prompt_and_files(messages, tools, "auto", Path("/tmp"))
        self.assertNotIn("พร้อมเริ่มบทสนทนาใหม่แล้วครับ", prompt)
        self.assertNotIn("โควตาการเรียกใช้เครื่องมือ", prompt)
        self.assertNotIn("🧠 Auto →", prompt)
        # Ensure zero pink-elephant negative quota wording in the dispatcher
        self.assertNotIn("โควตาเครื่องมือหมด", prompt)
        self.assertNotIn("ระบบจำกัดสิทธิ์", prompt)
        self.assertEqual(allowed, {"run_command"})
        self.assertLess(prompt.index("=== CONVERSATION ==="), prompt.index("=== HOST TOOL DISPATCHER"))
        self.assertLess(prompt.index("=== HOST TOOL DISPATCHER"), prompt.index("=== YOUR NEXT ACTION ==="))

    def test_unlinkify_markdown_urls_inside_tool_calls(self) -> None:
        raw = (
            '<tool_call>{"name": "run_command", "arguments": {"command": '
            '"/home/dev/.local/bin/lab-browser shot [https://www.airlearn.com](https://www.airlearn.com) --out /tmp/a.png"}}</tool_call>'
        )
        vis, tcs, errs = parse_tool_calls(raw, {"run_command"}, "auto")
        self.assertEqual(vis, "")
        self.assertEqual(errs, [])
        self.assertEqual(len(tcs), 1)
        args = json.loads(tcs[0]["function"]["arguments"])
        self.assertEqual(
            args["command"],
            "/home/dev/.local/bin/lab-browser shot https://www.airlearn.com --out /tmp/a.png",
        )
        # Legitimate descriptive Markdown links remain untouched
        self.assertEqual(
            _unlinkify_markdown_urls("Read [Airlearn Docs](https://www.airlearn.com) now"),
            "Read [Airlearn Docs](https://www.airlearn.com) now",
        )

    def test_parse_tool_calls_handles_xml_fenced_and_multi_json(self) -> None:
        raw = 'กำลังตรวจสอบค่ะ\n<tool_call>{"name": "run_command", "arguments": {"command": "uptime",}}</tool_call>'
        vis, tcs, errs = parse_tool_calls(raw, {"run_command"}, "auto")
        self.assertEqual(vis, "กำลังตรวจสอบค่ะ")
        self.assertEqual(errs, [])
        self.assertEqual(len(tcs), 1)
        self.assertEqual(tcs[0]["function"]["name"], "run_command")

        fenced = '```json\n{"tool": "read_file", "parameters": {"path": "/tmp/a.txt"}}\n```'
        vis2, tcs2, errs2 = parse_tool_calls(fenced, {"read_file", "run_command"}, "auto")
        self.assertEqual(vis2, "")
        self.assertEqual(errs2, [])
        self.assertEqual(len(tcs2), 1)
        self.assertEqual(tcs2[0]["function"]["name"], "read_file")

        multi_arr = '<tool_call>[{"name": "read_file", "arguments": {"path": "a"}}, {"name": "read_file", "arguments": {"path": "b"}}]</tool_call>'
        _, tcs3, errs3 = parse_tool_calls(multi_arr, {"read_file"}, "auto")
        self.assertEqual(errs3, [])
        self.assertEqual(len(tcs3), 2)

    def test_delta_prompt_builder_formats_tool_results(self) -> None:
        delta, imgs = _build_delta_prompt_and_files(
            [
                {"role": "assistant", "content": None, "tool_calls": [{"id": "c1", "function": {"name": "read_file", "arguments": "{}"}}]},
                {"role": "tool", "name": "read_file", "content": "line 1: hello"},
            ],
            {"run_command", "read_file"},
            step_num=2,
            tmp_dir=Path("/tmp"),
        )
        self.assertEqual(imgs, [])
        self.assertIn("[Orchestrator Step 2/60 Output]", delta)
        self.assertIn('<tool_result name="read_file">', delta)
        self.assertIn("line 1: hello", delta)

    def test_is_auth_error_classifies_properly(self) -> None:
        self.assertTrue(_is_auth_error(RuntimeError("Account status UNAUTHENTICATED (1016)")))
        self.assertTrue(_is_auth_error(RuntimeError("HTTP 401 expired __Secure-1PSID")))
        self.assertFalse(_is_auth_error(RuntimeError("The connection to Gemini was lost while generating")))
        self.assertFalse(_is_auth_error(TimeoutError("timed out after 45s")))

    def test_model_fallback_handles_thai_helium_rename_and_missing_carbon(self) -> None:
        @dataclass
        class FakeModel:
            model_id: str
            model_name: str
            display_name: str
            description: str
            aliases: list[str]

        models = [
            FakeModel("8c46e95b1a07cecc", "gemini-อัตโนมัติ", "อัตโนมัติ", "ปรับตามความต้องการของคุณ", ["อัตโนมัติ"]),
            FakeModel("56fdd199312815e2", "gemini-ฮีเลียม", "ความช่วยเหลือในเรื่องทั่วๆ ไป", "ฮีเลียม", ["ฮีเลียม"]),
            FakeModel("e6fa609c3fa255c0", "gemini-neon", "การวิเคราะห์ที่เจาะลึกยิ่งขึ้น", "Neon", ["neon"]),
        ]
        for alias in ("gemini-4-hydrogen", "hydrogen", "helium", "Helium4p0", "ฮีเลียม", "flash", "fast"):
            matched = _match_fallback_model(models, alias)
            self.assertIsNotNone(matched, alias)
            self.assertEqual(matched.model_id, "56fdd199312815e2")

        for alias in ("gemini-neon", "thinking", "e6fa609c3fa255c0", "gemini-carbon", "pro", "coding"):
            matched = _match_fallback_model(models, alias)
            self.assertIsNotNone(matched, alias)
            self.assertEqual(matched.model_id, "e6fa609c3fa255c0")

        self.assertIsNone(_match_fallback_model(models, "gemini-nonexistent"))
        self.assertEqual(_resolve_model_and_account("gemini-web-hydrogen"), ("acc1", "56fdd199312815e2"))
        self.assertEqual(_resolve_model_and_account("gemini-web-acc2-helium"), ("acc2", "56fdd199312815e2"))
        self.assertEqual(_resolve_model_and_account("gemini-web-acc2-neon"), ("acc2", "e6fa609c3fa255c0"))


class CleanWebResponseTextTests(unittest.TestCase):
    def test_agent_image_tag_becomes_caption(self) -> None:
        raw = 'ก่อน\n<Image alt="Flipper Zero device" src="image_agent_tag_7659369882016957680"/>\nหลัง'
        self.assertEqual(_clean_web_response_text(raw), "ก่อน\n\n🖼️ Flipper Zero device\n\nหลัง")

    def test_single_quoted_alt_and_reversed_attribute_order(self) -> None:
        self.assertEqual(_clean_web_response_text("<Image alt='x y' src=\"image_agent_tag_1\"/>"), "🖼️ x y")
        self.assertEqual(_clean_web_response_text('<Image src="image_agent_tag_1" alt="x y"></Image> t'), "🖼️ x y\n\n t")

    def test_empty_alt_does_not_crash_and_drops_tag(self) -> None:
        self.assertEqual(_clean_web_response_text('a <Image alt="" src="image_agent_tag_1"/> b'), "a  b")
        self.assertEqual(_clean_web_response_text("a <Image alt='' src=\"image_agent_tag_1\"/> b"), "a  b")

    def test_whitespace_alt_and_missing_alt_drop_tag(self) -> None:
        self.assertEqual(_clean_web_response_text('a <Image alt="   " src="image_agent_tag_1"/> b'), "a  b")
        self.assertEqual(_clean_web_response_text('a <Image src="image_agent_tag_1"/> b'), "a  b")

    def test_code_fence_and_normal_image_tags_untouched(self) -> None:
        fenced = 'code:\n```jsx\n<Image alt="a" src="image_agent_tag_9"/>\n```\nok'
        self.assertEqual(_clean_web_response_text(fenced), fenced)
        normal = 'normal <Image src="/logo.png" /> stays'
        self.assertEqual(_clean_web_response_text(normal), normal)
        self.assertEqual(_clean_web_response_text(None), "")

    def test_elicitations_still_stripped_alongside_image_tag(self) -> None:
        raw = 'x<ElicitationsGroup a="1"><Elicitation/></ElicitationsGroup>y <Image alt="z" src="image_agent_tag_2"/>'
        self.assertEqual(_clean_web_response_text(raw), "xy \n\n🖼️ z")


if __name__ == "__main__":
    unittest.main()
