import os
import unittest

from helpers import GOOD, SCORES, TempRoot
from hitl import queue, review, validate

CONDITION = ["[condition] Line 1: say which report gains the dark mode."]


class ReviewTest(TempRoot):
    def test_no_verdict_before_the_validator_passes(self):
        self.make_item()
        with self.assertRaises(review.ReviewError) as e:
            review.record_reviewer("demo-1", "pass", dict(SCORES), [])
        self.assertIn("validator has not passed", str(e.exception))

    def test_no_verdict_on_files_changed_after_the_validator(self):
        folder = self.make_item()
        validate.run("demo-1")
        (folder / "artifact.md").write_text(GOOD + "More.\n", encoding="utf-8")
        with self.assertRaises(review.ReviewError) as e:
            review.record_reviewer("demo-1", "pass", dict(SCORES), [])
        self.assertIn("files changed after the validator ran", str(e.exception))

    def test_verdict_shape_is_enforced(self):
        self.make_item()
        validate.run("demo-1")
        low = dict(SCORES, clarity=3)
        cases = [("pass", low, [], "every score >= 4"),
                 ("pass", dict(SCORES), CONDITION, "only [optional] fixes"),
                 ("revise", dict(SCORES), ["[optional] nicer"], "at least one [condition]"),
                 ("pass", dict(SCORES), ["no mark"], "starting"),
                 ("pass", {"accuracy": 5}, [], "exactly the rubric")]
        for verdict, scores, fixes, message in cases:
            with self.subTest(message=message), self.assertRaises(review.ReviewError) as e:
                review.record_reviewer("demo-1", verdict, scores, fixes)
            self.assertIn(message, str(e.exception))

    def _revise_round(self, folder, n):
        if n > 1:
            queue.move("demo-1", "building")
            (folder / "artifact.md").write_text(GOOD + f"Fix {n}.\n", encoding="utf-8")
            queue.move("demo-1", "built")
        self.assertEqual(validate.run("demo-1")[0], "pass")
        return review.record_reviewer("demo-1", "revise", dict(SCORES, clarity=2), CONDITION)

    def test_two_rounds_then_a_human(self):
        folder = self.make_item()
        rec, _ = self._revise_round(folder, 1)
        self.assertEqual((rec["reviewer"]["round"], queue.get("demo-1")["stage"]), (1, "revise"))
        rec, _ = self._revise_round(folder, 2)
        self.assertEqual(rec["reviewer"]["round"], 2)
        with self.assertRaises(review.RoundLimitError):
            self._revise_round(folder, 3)
        self.assertEqual(queue.get("demo-1")["stage"], "needs_human")
        self.assertIn("demo-1: still not passing after 2 review rounds",
                      (self.root / "state" / "needs-human.md").read_text(encoding="utf-8"))

    def test_the_human_can_reset_rounds_in_their_own_words(self):
        folder = self.make_item()
        self._revise_round(folder, 1)
        self._revise_round(folder, 2)
        with self.assertRaises(review.ReviewError):
            review.reset_rounds("demo-1", "  ")
        os.environ["HITL_SCHEDULED_RUN"] = "1"
        with self.assertRaises(review.ReviewError):
            review.reset_rounds("demo-1", "go again")
        del os.environ["HITL_SCHEDULED_RUN"]
        review.reset_rounds("demo-1", "I added the date to the brief, review it again")
        queue.move("demo-1", "building")
        (folder / "artifact.md").write_text(GOOD + "Out on 1 March.\n", encoding="utf-8")
        queue.move("demo-1", "built")
        validate.run("demo-1")
        rec, line = review.record_reviewer("demo-1", "pass", dict(SCORES), [])
        self.assertEqual(rec["reviewer"]["round"], 1)
        self.assertEqual(queue.get("demo-1")["stage"], "reviewed")
        self.assertEqual(rec["history"][-1]["kind"], "reviewer")
        self.assertTrue(any(h["kind"] == "reset" and "brief" in h["words"] for h in rec["history"]))

    def test_readiness(self):
        folder = self.passed_item()
        self.assertEqual(review.readiness("demo-1")[0], [])
        (folder / "artifact.md").write_text(GOOD + "Edited.\n", encoding="utf-8")
        self.assertIn("files changed after the validator ran", review.readiness("demo-1")[0])

    def test_cli_rejects_bad_json(self):
        self.make_item()
        r = self.run_cli("-m", "hitl.review", "set-reviewer", "demo-1", "--verdict", "pass", "--scores", "{nope")
        self.assertEqual(r.returncode, 2)


if __name__ == "__main__":
    unittest.main()
