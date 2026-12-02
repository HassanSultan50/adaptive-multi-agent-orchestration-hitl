import json
import os
import select
import subprocess
import sys
import time
import unittest

from helpers import GOOD, REPO, TempRoot
from hitl import gate, queue
from hitl.safe_json import read_jsonl


class GateTest(TempRoot):
    def approval(self):
        return json.loads((self.root / "state" / "approvals" / "demo-1.json").read_text(encoding="utf-8"))

    def gate_log(self):
        return read_jsonl(self.root / "state" / "gate-log.jsonl")

    def test_approve_needs_a_terminal(self):
        self.passed_item()
        r = self.run_cli("-m", "hitl.gate", "approve", "demo-1")
        self.assertEqual(r.returncode, gate.EXIT_NO_TTY, r.stdout)
        self.assertIn("needs a person at a terminal", r.stdout)
        self.assertFalse((self.root / "state" / "approvals" / "demo-1.json").exists())
        self.assertEqual(self.gate_log()[-1]["event"], "refused")

    def test_not_ready_is_refused(self):
        self.make_item()
        r = self.run_cli("-m", "hitl.gate", "approve-from-chat", "demo-1", "--words", "yes")
        self.assertEqual(r.returncode, gate.EXIT_BLOCKED)
        self.assertIn("the validator has not run", r.stdout)

    def test_approve_from_chat_records_the_words(self):
        self.passed_item()
        r = self.run_cli("-m", "hitl.gate", "approve-from-chat", "demo-1", "--words", "Yes, publish it")
        self.assertEqual(r.returncode, 0, r.stdout)
        a = self.approval()
        self.assertEqual((a["approved_by"], a["confirmation"], a["entered_by"], a["words"]),
                         ("human", "chat", "agent", "Yes, publish it"))
        self.assertEqual(sorted(a["sha256"]), ["artifact.md", "brief.md"])
        self.assertEqual(queue.get("demo-1")["stage"], "approved")
        self.assertEqual(self.gate_log()[-1]["event"], "approved")
        self.assertTrue(gate.check("demo-1")[0])

    def test_scheduled_runs_never_approve(self):
        self.passed_item()
        for args in (("approve", "demo-1"), ("approve-from-chat", "demo-1", "--words", "yes")):
            r = self.run_cli("-m", "hitl.gate", *args, HITL_SCHEDULED_RUN="1")
            self.assertEqual(r.returncode, gate.EXIT_SCHEDULED, r.stdout)
        self.assertFalse((self.root / "state" / "approvals" / "demo-1.json").exists())

    def test_stale_review_is_refused(self):
        folder = self.passed_item()
        (folder / "artifact.md").write_text(GOOD + "Changed after the review.\n", encoding="utf-8")
        self.assertEqual(self.approve("demo-1", "yes"), gate.EXIT_BLOCKED)

    def test_check_follows_the_bytes(self):
        folder = self.passed_item()
        self.approve("demo-1", "yes")
        self.assertTrue(gate.check("demo-1", ["work/demo-1/artifact.md"])[0])
        self.assertFalse(gate.check("demo-1", ["other.md"])[0])
        (folder / "notes.txt").write_text("extra", encoding="utf-8")
        ok, msg = gate.check("demo-1")
        self.assertFalse(ok)
        self.assertIn("notes.txt was not part of what the human approved", msg)
        (folder / "notes.txt").unlink()
        (folder / "artifact.md").write_text(GOOD + "One more line.\n", encoding="utf-8")
        ok, msg = gate.check("demo-1", ["artifact.md"])
        self.assertFalse(ok)
        self.assertIn("changed after approval", msg)
        self.assertEqual(self.run_cli("-m", "hitl.gate", "check", "demo-1").returncode, 1)

    def test_revoke(self):
        self.passed_item()
        self.approve("demo-1", "yes")
        self.assertEqual(self.run_cli("-m", "hitl.gate", "revoke", "demo-1", "--reason", "wrong date").returncode, 0)
        ok, msg = gate.check("demo-1")
        self.assertFalse(ok)
        self.assertIn("revoked (wrong date)", msg)
        self.assertEqual(queue.get("demo-1")["stage"], "revise")

    def test_pending(self):
        folder = self.passed_item()
        self.assertEqual(gate.pending(), ["ready to approve: demo-1  Release notes for Example Widget 2.1"])
        self.approve("demo-1", "yes")
        self.assertEqual(gate.pending(), [])
        (folder / "artifact.md").write_text("changed\n", encoding="utf-8")
        self.assertTrue(gate.pending()[0].startswith("approval void: demo-1"))

    @unittest.skipUnless(hasattr(os, "openpty"), "needs a pseudo-terminal")
    def test_typed_approval_at_a_terminal(self):
        self.passed_item()
        master, slave = os.openpty()
        proc = subprocess.Popen([sys.executable, "-m", "hitl.gate", "approve", "demo-1"], cwd=REPO, env=self.env(),
                                stdin=slave, stdout=slave, stderr=slave, close_fds=True)
        os.close(slave)
        out = read_until(master, "to approve")
        os.write(master, b"approve demo-1\n")
        code = proc.wait(timeout=30)
        out += read_until(master, None)
        os.close(master)
        self.assertEqual(code, 0, out)
        self.assertIn("Reviewer:  round 1, pass", out)
        a = self.approval()
        self.assertEqual((a["confirmation"], a["entered_by"], a["phrase"]), ("tty", "human", "approve demo-1"))


def read_until(fd, marker, timeout=20):
    data, end = b"", time.time() + timeout
    while time.time() < end and (marker is None or marker.encode() not in data):
        ready, _, _ = select.select([fd], [], [], 0.5)
        if not ready:
            if marker is None:
                break
            continue
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        data += chunk
    return data.decode("utf-8", "replace")


class PublishDemoTest(TempRoot):
    def publish(self):
        return self.run_cli("scripts/publish_demo.py", "work/demo-1/artifact.md")

    def test_publishes_only_what_was_approved(self):
        folder = self.passed_item()
        r = self.publish()
        self.assertEqual(r.returncode, 1)
        self.assertIn("REFUSED", r.stdout)
        self.approve("demo-1", "yes")
        r = self.publish()
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual((self.root / "published" / "demo-1" / "artifact.md").read_text(encoding="utf-8"), GOOD)
        (folder / "artifact.md").write_text(GOOD + "Sneaky edit.\n", encoding="utf-8")
        self.assertEqual(self.publish().returncode, 1)

    def test_one_item_per_action(self):
        self.passed_item("demo-1")
        self.passed_item("demo-2")
        r = self.run_cli("scripts/publish_demo.py", "work/demo-1/artifact.md", "work/demo-2/artifact.md")
        self.assertEqual(r.returncode, 1)
        self.assertIn("one approved item per action", r.stdout)


if __name__ == "__main__":
    unittest.main()
