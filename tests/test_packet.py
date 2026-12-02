import unittest
from datetime import date

from helpers import GOOD, SCORES, TempRoot
from hitl import incidents, packet, queue, review, validate


class PacketTest(TempRoot):
    def setUp(self):
        super().setUp()
        self.ready_dir = self.passed_item("demo-1")
        self.make_item("demo-2")
        validate.run("demo-2")
        review.record_reviewer("demo-2", "revise", dict(SCORES, fit=2), ["[condition] Say who the notes are for."])
        queue.add("demo-3", "Stuck item")
        queue.move("demo-3", "needs_human", note="the brief contradicts the facts")
        review.add_needs_human("demo-3", "Is the dark mode on by default? (options: yes / no)")
        incidents.add(what="A draft was edited after review", impact="the review no longer matched",
                      cause="no hash on the review", proposed_rule="bind reviews to file hashes",
                      enforcement="hitl/review.py")

    def text(self):
        return packet.build().read_text(encoding="utf-8")

    def test_build_lists_every_section(self):
        text = self.text()
        self.assertIn(f"# Review packet {date.today().isoformat()}", text)
        self.assertIn("## 1. Ready to approve (1)", text)
        self.assertIn("<!-- ready: demo-1 -->", text)
        self.assertIn("`python -m hitl.gate approve demo-1`", text)
        self.assertIn("approve-from-chat demo-1", text)
        self.assertIn("- Weakest point: No release date.", text)
        self.assertIn("## 2. Revise (1)", text)
        self.assertIn("[condition] Say who the notes are for.", text)
        self.assertIn("## 3. Needs a human (2)", text)
        self.assertIn("demo-3: Is the dark mode on by default?", text)
        self.assertIn("## 5. Rule proposals (1)", text)
        self.assertIn("bind reviews to file hashes", text)
        self.assertEqual(queue.get("demo-1")["stage"], "ready")

    def test_check_flags_what_is_no_longer_waiting(self):
        self.text()
        self.assertEqual(packet.stale(), [])
        self.approve("demo-1", "Approved, ship it")
        self.assertEqual(packet.stale(), ["demo-1: now approved"])
        text = self.text()
        self.assertIn("## 1. Ready to approve (0)", text)
        self.assertIn('approved demo-1 in chat: "Approved, ship it"', text)
        self.assertEqual(packet.stale(), [])

    def test_check_flags_an_edit_after_review(self):
        self.text()
        (self.ready_dir / "artifact.md").write_text(GOOD + "Edited.\n", encoding="utf-8")
        self.assertEqual(packet.stale(),
                         ["demo-1: files changed after the validator ran; files changed after the review"])
        r = self.run_cli("-m", "hitl.packet", "check")
        self.assertEqual(r.returncode, 1)

    def test_cli(self):
        r = self.run_cli("-m", "hitl.packet", "build")
        self.assertEqual(r.returncode, 0)
        self.assertIn(f"state/review-packets/{date.today().isoformat()}.md", r.stdout)
        self.assertEqual(self.run_cli("-m", "hitl.packet", "check").returncode, 0)


if __name__ == "__main__":
    unittest.main()
