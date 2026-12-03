"""Unit tests for wx_job.py pure functions (stdlib only, no torch/numpy)."""

import importlib.util
import math
import os
import sys
import unittest

_JOB_PATH = os.path.join(os.path.dirname(__file__), "wx_job.py")
_SPEC = importlib.util.spec_from_file_location("wx_job", _JOB_PATH)
wx_job = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(wx_job)


class TestWxJob(unittest.TestCase):
    def test_no_heavy_imports_on_load(self):
        self.assertNotIn("torch", sys.modules)
        self.assertNotIn("numpy", sys.modules)

    def test_fmt_ts(self):
        self.assertEqual(wx_job.fmt_ts(0, ","), "00:00:00,000")
        self.assertEqual(wx_job.fmt_ts(-5, "."), "00:00:00.000")
        self.assertEqual(wx_job.fmt_ts(None, ","), "00:00:00,000")
        self.assertEqual(wx_job.fmt_ts(3661.25, ","), "01:01:01,250")
        self.assertEqual(wx_job.fmt_ts(62.5, "."), "00:01:02.500")

    def test_thai_words_from_chars(self):
        text = "สวัสดีครับ"
        chars = [
            {"char": ch, "start": i * 0.1, "end": (i + 1) * 0.1, "score": 0.9}
            for i, ch in enumerate(text)
        ]
        words = wx_job.thai_words_from_chars(chars, lambda t: ["สวัสดี", "ครับ"])
        self.assertEqual(len(words), 2)
        self.assertEqual(words[0]["word"], "สวัสดี")
        self.assertAlmostEqual(words[0]["start"], 0.0)
        self.assertAlmostEqual(words[0]["end"], 0.6)
        self.assertEqual(words[1]["word"], "ครับ")
        self.assertAlmostEqual(words[1]["start"], 0.6)
        self.assertAlmostEqual(words[1]["end"], 1.0)

    def test_thai_words_from_chars_with_nan(self):
        text = "สวัสดีครับ"
        chars = [
            {"char": ch, "start": float("nan") if i < 6 else i * 0.1, "end": float("nan") if i < 6 else (i + 1) * 0.1}
            for i, ch in enumerate(text)
        ]
        words = wx_job.thai_words_from_chars(chars, lambda t: ["สวัสดี", "ครับ"])
        self.assertIsNone(words[0]["start"])
        self.assertIsNone(words[0]["end"])
        self.assertAlmostEqual(words[1]["start"], 0.6)

    def test_fill_missing_times(self):
        words = [
            {"word": "a", "start": 1.0, "end": 1.5},
            {"word": "b", "start": None, "end": None},
            {"word": "c", "start": None, "end": None},
            {"word": "d", "start": 2.5, "end": 3.0},
        ]
        filled = wx_job.fill_missing_times(words, 0.0, 4.0)
        self.assertAlmostEqual(filled[1]["start"], 1.5)
        self.assertAlmostEqual(filled[1]["end"], 2.0)
        self.assertAlmostEqual(filled[2]["start"], 2.0)
        self.assertAlmostEqual(filled[2]["end"], 2.5)

    def test_make_windows(self):
        wins = wx_job.make_windows([(0.0, 0.2), (1.0, 2.0), (3.0, 6.0)], win=1.5, hop=0.75, min_len=0.4)
        self.assertIn((1.0, 2.0), wins)
        self.assertTrue(all(e - s >= 0.4 - 1e-6 for s, e in wins))
        self.assertFalse(any(s == 0.0 for s, _ in wins))

    def test_smooth_labels(self):
        self.assertEqual(wx_job.smooth_labels([0, 0, 1, 0, 0], min_run=2), [0, 0, 0, 0, 0])

    def test_relabel_in_order(self):
        self.assertEqual(
            wx_job.relabel_in_order([2, 2, 0, 2, 5]),
            ["SPEAKER_00", "SPEAKER_00", "SPEAKER_01", "SPEAKER_00", "SPEAKER_02"],
        )

    def test_merge_turns(self):
        wins = [(0.0, 1.5), (0.75, 2.25), (1.5, 3.0)]
        labels = ["SPEAKER_00", "SPEAKER_00", "SPEAKER_01"]
        turns = wx_job.merge_turns(wins, labels)
        self.assertEqual(len(turns), 2)
        self.assertAlmostEqual(turns[0]["start"], 0.0)
        self.assertAlmostEqual(turns[0]["end"], 1.875)
        self.assertAlmostEqual(turns[1]["start"], 1.875)
        self.assertAlmostEqual(turns[1]["end"], 3.0)

    def test_choose_diarize_engine(self):
        self.assertEqual(wx_job.choose_diarize_engine("off", True), "off")
        self.assertEqual(wx_job.choose_diarize_engine("ecapa", False), "ecapa")
        self.assertEqual(wx_job.choose_diarize_engine("auto", True), "pyannote")
        self.assertEqual(wx_job.choose_diarize_engine("auto", False), "ecapa")
        self.assertEqual(wx_job.choose_diarize_engine("pyannote", True), "pyannote")
        with self.assertRaises(ValueError):
            wx_job.choose_diarize_engine("pyannote", False)

    def test_split_cues_and_build_srt(self):
        segs = [{
            "start": 0.0,
            "end": 3.0,
            "speaker": "SPEAKER_00",
            "words": [
                {"word": "hello", "start": 0.0, "end": 1.0},
                {"word": "world", "start": 1.0, "end": 2.0},
                {"word": "again", "start": 2.0, "end": 3.0},
            ],
        }]
        cues = wx_job.split_cues(segs, max_chars=12, max_dur=6.0, joiner=" ")
        self.assertTrue(all(len(c["text"]) <= 12 for c in cues))
        srt = wx_job.build_srt(cues)
        self.assertIn("1\n00:00:00,000 --> 00:00:02,000\n[SPEAKER_00] hello world", srt)

    def test_clean_json(self):
        cleaned = wx_job.clean_json({"a": float("nan"), "b": [1.0, float("inf")]})
        self.assertIsNone(cleaned["a"])
        self.assertIsNone(cleaned["b"][1])
        self.assertEqual(cleaned["b"][0], 1.0)


if __name__ == "__main__":
    unittest.main()
