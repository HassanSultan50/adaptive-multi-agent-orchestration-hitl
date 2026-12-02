"""Shared test helpers. Every test runs in its own temporary HITL_ROOT, never the repo's state/."""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from hitl import gate, queue, review, validate  # noqa: E402

FACTS = "# Facts\n\n- Example Widget 2.1 adds CSV export and a dark mode.\n- It runs on Linux and macOS.\n"
CONFIG = {"validator": {"claim_terms": ["CSV export", "PDF export", "dark mode", "Windows"],
                        "banned_terms": ["revolutionary"]}}
GOOD = "Example Widget 2.1 adds CSV export and a dark mode for the report.\n"
SCORES = {"accuracy": 5, "completeness": 4, "clarity": 4, "fit": 5}


class TempRoot(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self._saved = {k: os.environ.get(k) for k in ("HITL_ROOT", "HITL_SCHEDULED_RUN")}
        os.environ["HITL_ROOT"] = str(self.root)
        os.environ.pop("HITL_SCHEDULED_RUN", None)
        (self.root / "facts").mkdir()
        (self.root / "facts" / "facts.md").write_text(FACTS, encoding="utf-8")
        (self.root / "hitl.config.json").write_text(json.dumps(CONFIG), encoding="utf-8")

    def tearDown(self):
        for key, value in self._saved.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self._tmp.cleanup()

    def make_item(self, item_id="demo-1", artifact=GOOD, stage="built"):
        queue.add(item_id, "Release notes for Example Widget 2.1")
        folder = self.root / "work" / item_id
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "brief.md").write_text("Write three sentences of release notes.\n", encoding="utf-8")
        (folder / "artifact.md").write_text(artifact, encoding="utf-8")
        if stage:
            queue.move(item_id, stage)
        return folder

    def passed_item(self, item_id="demo-1"):
        folder = self.make_item(item_id)
        status, findings, _ = validate.run(item_id)
        self.assertEqual(status, "pass", findings)
        review.record_reviewer(item_id, "pass", dict(SCORES), ["[optional] Name the release date."], "No release date.")
        return folder

    def approve(self, item_id="demo-1", words="yes"):
        """The human's chat approval, entered as an agent would; quiet in test output."""
        with contextlib.redirect_stdout(io.StringIO()):
            return gate.approve_from_chat(item_id, words)

    def env(self, **extra):
        env = {k: v for k, v in os.environ.items() if k not in ("HITL_SCHEDULED_RUN", "CLAUDE_PROJECT_DIR")}
        env["HITL_ROOT"] = str(self.root)
        env.update(extra)
        return env

    def run_cli(self, *args, stdin_text="", **extra_env):
        return subprocess.run([sys.executable, *args], cwd=REPO, env=self.env(**extra_env), input=stdin_text,
                              text=True, capture_output=True, timeout=60)

    def run_hook(self, name, payload, **extra_env):
        return self.run_cli(str(REPO / ".claude" / "hooks" / name), stdin_text=json.dumps(payload), **extra_env)
