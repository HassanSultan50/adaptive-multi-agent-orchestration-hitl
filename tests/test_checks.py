import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from helpers import REPO, TempRoot

from hitl.safe_json import atomic_save

RULE_OK = """### Rule 1. One source of truth
Text.
*Why:* a reason.
*Enforced by:* `hitl/validate.py`.
"""


def run(*args, cwd=REPO):
    return subprocess.run([sys.executable, *args], cwd=cwd, capture_output=True, text=True, timeout=120)


class RulebookCheckTest(unittest.TestCase):
    def check(self, text):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "hitl").mkdir()
            (root / "hitl" / "validate.py").write_text("", encoding="utf-8")
            (root / "RULEBOOK.md").write_text(text, encoding="utf-8")
            return run("scripts/checks/rulebook_check.py", "--root", str(root))

    def test_the_repository_rulebook_is_sound(self):
        r = run("scripts/checks/rulebook_check.py")
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_a_sound_rule_passes(self):
        self.assertEqual(self.check(RULE_OK).returncode, 0)

    def test_problems_are_found(self):
        cases = {
            "no *Why:* line": RULE_OK.replace("*Why:* a reason.\n", ""),
            "does not exist": RULE_OK.replace("hitl/validate.py", "hitl/missing.py"),
            "names no file": RULE_OK.replace("`hitl/validate.py`", "the validator"),
            "more than once": RULE_OK + "\n" + RULE_OK,
            "retired and must not be reused": RULE_OK + "\n## Retired numbers\n\n- Rule 1: old (retired 2026-01-01)\n",
        }
        for message, text in cases.items():
            with self.subTest(message=message):
                r = self.check(text)
                self.assertEqual(r.returncode, 1)
                self.assertIn(message, r.stdout)


class LeakScanTest(unittest.TestCase):
    def scan(self, files, denylist=None):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "repo"
            root.mkdir()
            for name, text in files.items():
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text(text, encoding="utf-8")
            args = ["scripts/checks/leak_scan.py", "--root", str(root)]
            if denylist:
                deny = Path(tmp) / "denylist.txt"
                deny.write_text(denylist, encoding="utf-8")
                args += ["--denylist", str(deny)]
            return run(*args)

    def test_clean_tree(self):
        r = self.scan({"README.md": "Write to shopper@example.test or noreply@example.com; git@github.com:org/repo.git\n"})
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_secrets_paths_emails_and_denylist(self):
        fake_key = "AKIA" + "Q" * 16                     # built here so this file holds no key
        fake_token = "gh" + "p_" + "a1" * 18
        files = {
            "config.txt": f"key={fake_key}\ntoken={fake_token}\n",
            "notes.md": "see /Us" + "ers/alice/projects/x and write to alice" + "@" + "corp-mail.com\n",
            "zanzibar-plan.md": "The Zanzibar launch.\n",
            "id_rsa": "-----BEGIN " + "OPENSSH PRIVATE KEY-----\n",
        }
        r = self.scan(files, denylist="# private terms\nzanzibar\nre:launch\\b\n")
        self.assertEqual(r.returncode, 1)
        for kind in ("aws-access-key", "github-token", "home-path", "email", "private-key", "denylist"):
            self.assertIn(f"[{kind}]", r.stdout)
        self.assertIn("zanzibar-plan.md (path)", r.stdout)
        self.assertNotIn(fake_key, r.stdout)
        self.assertNotIn("alice" + "@", r.stdout)

    def test_the_repository_is_clean(self):
        r = run("scripts/checks/leak_scan.py")
        self.assertEqual(r.returncode, 0, r.stdout)


class HooksCheckTest(unittest.TestCase):
    def test_the_repository_hooks_are_wired_and_bite(self):
        r = run("scripts/checks/hooks_check.py")
        self.assertEqual(r.returncode, 0, r.stdout)


class StateCheckTest(TempRoot):
    def check(self):
        return self.run_cli("scripts/checks/state_check.py", "--root", str(self.root))

    def test_fresh_state_passes(self):
        self.assertEqual(self.check().returncode, 0)

    def test_real_approval_passes_and_forged_one_fails(self):
        self.passed_item()
        self.approve("demo-1", "yes")
        self.assertEqual(self.check().returncode, 0, self.check().stdout)
        atomic_save(self.root / "state" / "approvals" / "demo-2.json",
                    {"id": "demo-2", "status": "approved", "approved_by": "human", "confirmation": "tty",
                     "sha256": {"artifact.md": "0" * 64}})
        r = self.check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("no matching approval in gate-log.jsonl", r.stdout)

    def test_corrupt_queue_fails(self):
        (self.root / "state").mkdir()
        (self.root / "state" / "queue.json").write_text("{", encoding="utf-8")
        r = self.check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("not valid JSON", r.stdout)


if __name__ == "__main__":
    unittest.main()
