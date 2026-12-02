"""Configuration, paths and two small helpers shared by every module.

The root is $HITL_ROOT when set, otherwise the folder that holds the hitl package.
hitl.config.json at the root overrides DEFAULTS key by key; nested objects merge.
"""
from __future__ import annotations

import copy
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

DEFAULTS: dict = {
    "work_dir": "work",
    "facts_file": "facts/facts.md",
    "max_parallel_builders": 4,
    "review": {
        "min_score": 4,
        "max_rounds": 2,
        "rubric": {
            "accuracy": "Every claim is supported by the facts file; nothing is invented.",
            "completeness": "Everything the brief asks for is there.",
            "clarity": "A busy reader gets the point from the first lines.",
            "fit": "It suits the audience and the purpose the brief names.",
        },
    },
    "validator": {
        "required_files": ["brief.md", "artifact.md"],
        "checked_files": ["artifact.md"],
        "placeholder_patterns": [r"\bTODO\b", r"\bTBD\b", r"(?i)\[insert", r"\bXXX\b", r"(?i)lorem ipsum"],
        "banned_terms": [],
        "claim_terms": [],
        "max_chars": 20000,
    },
    "actions": [
        {
            "name": "publish-demo",
            "pattern": r"scripts/publish_demo\.py",
            "description": "copies an approved artifact to published/<id>/",
        }
    ],
}


def resolve_root(explicit: str | os.PathLike | None = None) -> Path:
    if explicit:
        return Path(explicit).resolve()
    env = os.environ.get("HITL_ROOT")
    return Path(env).resolve() if env else Path(__file__).resolve().parents[1]


def _merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _merge(out[key], value)
        else:
            out[key] = copy.deepcopy(value)
    return out


def load_config(root: Path) -> dict:
    path = Path(root) / "hitl.config.json"
    if not path.exists():
        return copy.deepcopy(DEFAULTS)
    try:
        return _merge(DEFAULTS, json.loads(path.read_text(encoding="utf-8")))
    except json.JSONDecodeError as e:
        raise SystemExit(f"{path} is not valid JSON: {e}") from e


class Paths:
    """Every file and folder the modules use, resolved against one root."""

    def __init__(self, root: Path, cfg: dict):
        self.root = root
        self.cfg = cfg
        self.state = root / "state"
        self.work = root / cfg["work_dir"]
        self.facts = root / cfg["facts_file"]
        self.queue = self.state / "queue.json"
        self.reviews = self.state / "reviews"
        self.approvals = self.state / "approvals"
        self.gate_log = self.state / "gate-log.jsonl"
        self.packets = self.state / "review-packets"
        self.incidents = self.state / "incidents.jsonl"
        self.needs_human = self.state / "needs-human.md"
        self.paused = self.state / "paused"
        self.rulebook = root / "RULEBOOK.md"

    def item_dir(self, item_id: str) -> Path:
        return self.work / item_id


def paths(explicit_root: str | os.PathLike | None = None) -> Paths:
    root = resolve_root(explicit_root)
    return Paths(root, load_config(root))


def now() -> str:
    """UTC time, ISO 8601, to the second."""
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def local_day(timestamp: str) -> str:
    """The local calendar date of a stored UTC timestamp."""
    try:
        return datetime.fromisoformat(timestamp).astimezone().date().isoformat()
    except (TypeError, ValueError):
        return str(timestamp)[:10]


def sha256(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def scheduled_run() -> bool:
    """True inside an unattended run (scripts/schedule/run.sh exports HITL_SCHEDULED_RUN=1)."""
    return bool(os.environ.get("HITL_SCHEDULED_RUN"))
