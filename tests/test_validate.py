import unittest

from helpers import GOOD, TempRoot
from hitl import queue, review, validate


class ValidateTest(TempRoot):
    def test_pass_records_hashes_and_moves_the_queue(self):
        self.make_item()
        status, findings, _ = validate.run("demo-1")
        self.assertEqual((status, findings), ("pass", []))
        self.assertEqual(queue.get("demo-1")["stage"], "validated")
        block = review.load_record("demo-1")["validator"]
        self.assertEqual(sorted(block["sha256"]), ["artifact.md", "brief.md"])

    def test_placeholder_fails(self):
        self.make_item(artifact=GOOD + "TODO: add the date\n")
        status, findings, _ = validate.run("demo-1")
        self.assertEqual(status, "fail")
        self.assertIn("placeholder 'TODO'", findings[0])
        self.assertEqual(queue.get("demo-1")["stage"], "revise")

    def test_lowercase_todo_in_prose_is_fine(self):
        self.make_item(artifact=GOOD + "It keeps your todo list in CSV export too.\n")
        self.assertEqual(validate.run("demo-1")[0], "pass")

    def test_banned_term_fails(self):
        self.make_item(artifact=GOOD + "A revolutionary release.\n")
        self.assertIn("banned term 'revolutionary'", validate.run("demo-1")[1][0])

    def test_claim_missing_from_the_facts_fails(self):
        self.make_item(artifact=GOOD + "It also adds PDF export.\n")
        status, findings, _ = validate.run("demo-1")
        self.assertEqual(status, "fail")
        self.assertIn("'PDF export' is not in facts/facts.md", findings[0])

    def test_required_file_missing_fails(self):
        folder = self.make_item()
        (folder / "brief.md").unlink()
        self.assertIn("brief.md: required file missing", validate.run("demo-1")[1])

    def test_cli_exit_codes(self):
        self.make_item()
        self.assertEqual(self.run_cli("-m", "hitl.validate", "demo-1").returncode, 0)
        (self.root / "work" / "demo-1" / "artifact.md").write_text("Now on Windows.\n", encoding="utf-8")
        r = self.run_cli("-m", "hitl.validate", "demo-1")
        self.assertEqual(r.returncode, 1)
        self.assertIn("'Windows' is not in facts/facts.md", r.stdout)


if __name__ == "__main__":
    unittest.main()
