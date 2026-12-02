import unittest

from helpers import GOOD, TempRoot


def bash(command):
    return {"tool_name": "Bash", "tool_input": {"command": command}}


class NoQuestionsGuardTest(TempRoot):
    def test_blocks_only_unattended_runs(self):
        payload = {"tool_name": "AskUserQuestion", "tool_input": {"questions": []}}
        blocked = self.run_hook("no_questions_guard.py", payload, HITL_SCHEDULED_RUN="1")
        self.assertEqual(blocked.returncode, 2)
        self.assertIn("state/needs-human.md", blocked.stderr)
        self.assertEqual(self.run_hook("no_questions_guard.py", payload).returncode, 0)


class ProtectRecordsTest(TempRoot):
    def assertHook(self, payload, expected):
        r = self.run_hook("protect_records.py", payload)
        self.assertEqual(r.returncode, expected, f"{payload}: {r.stderr}")

    def test_write_and_edit(self):
        cases = [
            ({"tool_name": "Write", "tool_input": {"file_path": str(self.root / "state/approvals/demo-1.json")}}, 2),
            ({"tool_name": "Write", "tool_input": {"file_path": "work/../state/approvals/x.json"}}, 2),
            ({"tool_name": "Edit", "tool_input": {"file_path": "state/reviews/demo-1.json"}}, 2),
            ({"tool_name": "Edit", "tool_input": {"file_path": "state/gate-log.jsonl"}}, 2),
            ({"tool_name": "Write", "tool_input": {"file_path": "work/demo-1/artifact.md"}}, 0),
            ({"tool_name": "Write", "tool_input": {"file_path": "state/queue.json"}}, 0),
            ({"tool_name": "Write", "tool_input": {"file_path": "/elsewhere/state/approvals/x.json"}}, 0),
        ]
        for payload, expected in cases:
            with self.subTest(payload=payload):
                self.assertHook(payload, expected)

    def test_shell(self):
        cases = [
            ("echo '{}' > state/approvals/demo-1.json", 2),
            ("printf x >> state/gate-log.jsonl", 2),
            ("cp /tmp/forged.json state/approvals/demo-1.json", 2),
            ("rm -rf state/reviews", 2),
            ("sed -i '' 's/revise/pass/' state/reviews/demo-1.json", 2),
            ("python -c \"open('state/gate-log.jsonl','w')\"", 2),
            ("cd state/approvals && echo '{}' > demo-1.json", 2),
            ("git checkout state/approvals/demo-1.json", 2),
            ("cat state/approvals/demo-1.json", 0),
            ("jq . state/reviews/demo-1.json 2>&1", 0),
            ("python -m hitl.gate check demo-1", 0),
            ("ls -la state", 0),
        ]
        for command, expected in cases:
            with self.subTest(command=command):
                self.assertHook(bash(command), expected)


class ApprovalGateHookTest(TempRoot):
    PUBLISH = "python scripts/publish_demo.py work/demo-1/artifact.md"

    def assertHook(self, payload, expected, contains=""):
        r = self.run_hook("approval_gate.py", payload)
        self.assertEqual(r.returncode, expected, f"{payload}: {r.stderr}")
        self.assertIn(contains, r.stderr)

    def test_ordinary_commands_pass(self):
        self.assertHook(bash("ls work && python -m hitl.queue list"), 0)

    def test_actions_need_one_approved_unchanged_item(self):
        self.assertHook(bash("python scripts/publish_demo.py"), 2, "name the approved item's files")
        self.assertHook(bash(self.PUBLISH), 2, "has no approval")
        folder = self.passed_item("demo-1")
        self.assertHook(bash(self.PUBLISH), 2, "has no approval")
        self.approve("demo-1", "yes")
        self.assertHook(bash(self.PUBLISH), 0)
        self.assertHook(bash(f"python scripts/publish_demo.py {self.root}/work/demo-1/artifact.md"), 0)
        self.passed_item("demo-2")
        self.approve("demo-2", "yes")
        self.assertHook(bash(self.PUBLISH + " work/demo-2/artifact.md"), 2, "act on one approved item at a time")
        (folder / "artifact.md").write_text(GOOD + "Edited after approval.\n", encoding="utf-8")
        self.assertHook(bash(self.PUBLISH), 2, "changed after approval")

    def test_mcp_upload_tools_are_actions(self):
        self.assertHook({"tool_name": "mcp__files__upload_file", "tool_input": {"path": "notes.txt"}}, 2)
        self.passed_item("demo-1")
        self.approve("demo-1", "yes")
        self.assertHook({"tool_name": "mcp__files__upload_file", "tool_input": {"path": "work/demo-1/artifact.md"}}, 0)


class SessionStartTest(TempRoot):
    def test_reports_the_mode(self):
        payload = {"hook_event_name": "SessionStart", "source": "startup"}
        r = self.run_hook("session_start.py", payload)
        self.assertEqual(r.returncode, 0)
        self.assertIn("hitl mode: interactive", r.stdout)
        self.assertIn("0 ready to approve", r.stdout)
        self.assertIn("hitl mode: unattended", self.run_hook("session_start.py", payload, HITL_SCHEDULED_RUN="1").stdout)
        (self.root / "state").mkdir(exist_ok=True)
        (self.root / "state" / "paused").touch()
        self.assertIn("hitl mode: paused", self.run_hook("session_start.py", payload).stdout)


if __name__ == "__main__":
    unittest.main()
