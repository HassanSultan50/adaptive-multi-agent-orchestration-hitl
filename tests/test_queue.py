import unittest

from helpers import TempRoot
from hitl import queue


class QueueTest(TempRoot):
    def test_add_is_idempotent(self):
        item, created = queue.add("demo-1", "First")
        self.assertTrue(created)
        self.assertEqual(item["stage"], "new")
        again, created = queue.add("demo-1", "Other title")
        self.assertFalse(created)
        self.assertEqual(again["title"], "First")

    def test_bad_id_is_refused(self):
        for bad in ("Demo", "demo 1", "../x", ""):
            with self.assertRaises(queue.QueueError):
                queue.add(bad, "x")

    def test_main_line_keeps_history(self):
        queue.add("demo-1", "First")
        for stage in ("building", "built", "validated", "reviewed", "ready"):
            queue.move("demo-1", stage, note=f"to {stage}")
        item = queue.get("demo-1")
        self.assertEqual(item["stage"], "ready")
        self.assertEqual([h["stage"] for h in item["history"]],
                         ["new", "building", "built", "validated", "reviewed", "ready"])
        self.assertEqual(len(item["notes"]), 5)

    def test_jumps_are_refused(self):
        queue.add("demo-1", "First")
        with self.assertRaises(queue.QueueError) as e:
            queue.move("demo-1", "done")
        self.assertIn("not allowed", str(e.exception))

    def test_only_the_gate_sets_approved(self):
        queue.add("demo-1", "First")
        for stage in ("built", "validated", "reviewed"):
            queue.move("demo-1", stage)
        with self.assertRaises(queue.QueueError) as e:
            queue.move("demo-1", "approved")
        self.assertIn("approval is the human's", str(e.exception))
        r = self.run_cli("-m", "hitl.queue", "set", "demo-1", "--stage", "approved")
        self.assertEqual(r.returncode, 1)
        self.assertIn("REFUSED: approval is the human's", r.stdout)
        queue.move("demo-1", "approved", by_gate=True)
        self.assertEqual(queue.get("demo-1")["stage"], "approved")

    def test_final_stages_stay_final(self):
        queue.add("demo-1", "First")
        queue.move("demo-1", "withdrawn")
        with self.assertRaises(queue.QueueError):
            queue.move("demo-1", "building")

    def test_cli_add_list_summary(self):
        self.assertEqual(self.run_cli("-m", "hitl.queue", "add", "demo-1", "--title", "First").returncode, 0)
        self.assertEqual(self.run_cli("-m", "hitl.queue", "add", "demo-2", "--title", "Second").returncode, 0)
        self.assertEqual(self.run_cli("-m", "hitl.queue", "set", "demo-2", "--stage", "building").returncode, 0)
        listing = self.run_cli("-m", "hitl.queue", "list").stdout
        self.assertIn("demo-1", listing)
        self.assertIn("2 item(s)", listing)
        self.assertEqual(self.run_cli("-m", "hitl.queue", "summary", "--json").stdout.strip(),
                         '{"new": 1, "building": 1}')


if __name__ == "__main__":
    unittest.main()
