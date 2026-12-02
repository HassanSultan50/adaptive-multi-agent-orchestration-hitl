"""The deterministic validator for one work item (Rules 1 and 4).

Cheap, exact checks run before the reviewer agent, so the agent spends its tokens on
judgement and never on a placeholder left behind.

    python -m hitl.validate <id>

Checks work/<id>/ against hitl.config.json "validator":
- required_files exist;
- checked_files carry no placeholder (placeholder_patterns are regular expressions; add
  (?i) to make one ignore case) and no banned term;
- every claim term that appears in a checked file also appears in the facts file, the single
  source of truth (a presence check: the reviewer judges meaning);
- checked files stay under max_chars.
The result is recorded with the file hashes in state/reviews/<id>.json, and the queue item
moves to validated (pass) or revise (fail). Exit 0 on pass, 1 on fail.
"""
from __future__ import annotations

import argparse
import re
import sys

from hitl import config, queue, review


def findings_for(item_id: str, root=None) -> list:
    p = config.paths(root)
    rules = p.cfg["validator"]
    folder = p.item_dir(item_id)
    if not folder.is_dir():
        return [f"{folder.relative_to(p.root).as_posix()}/ does not exist"]
    found = [f"{name}: required file missing" for name in rules["required_files"] if not (folder / name).is_file()]
    facts_name = p.facts.relative_to(p.root).as_posix()
    facts = p.facts.read_text(encoding="utf-8").lower() if p.facts.exists() else None
    if rules["claim_terms"] and facts is None:
        found.append(f"{facts_name} is missing, so no claim can be checked against it")
        facts = ""
    for name in rules["checked_files"]:
        path = folder / name
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        if len(text) > rules["max_chars"]:
            found.append(f"{name}: {len(text)} characters, the limit is {rules['max_chars']}")
        for n, line in enumerate(text.splitlines(), 1):
            for pattern in rules["placeholder_patterns"]:
                m = re.search(pattern, line)
                if m:
                    found.append(f"{name}:{n}: placeholder {m.group(0)!r}")
            for term in rules["banned_terms"]:
                if re.search(rf"(?i)\b{re.escape(term)}\b", line):
                    found.append(f"{name}:{n}: banned term {term!r}")
            for term in rules["claim_terms"]:
                if re.search(rf"(?i)\b{re.escape(term)}\b", line) and term.lower() not in facts:
                    found.append(f"{name}:{n}: {term!r} is not in {facts_name}; add the fact there first, or drop the claim")
    return found


def run(item_id: str, root=None) -> tuple:
    """(status, findings, queue line); records the validator block."""
    queue.check_id(item_id)
    found = findings_for(item_id, root)
    status = "fail" if found else "pass"
    review.record_validator(item_id, status, found, root)
    line = queue.move_if_queued(item_id, "validated" if status == "pass" else "revise",
                                f"validator: {status}", root)
    return status, found, line


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m hitl.validate", description="Validate one work item.")
    ap.add_argument("id")
    item_id = ap.parse_args(argv).id
    try:
        status, found, line = run(item_id)
    except queue.QueueError as e:
        print(f"REFUSED: {e}")
        return 2
    if status == "pass":
        print(f"validator: pass ({item_id}); {line}")
        return 0
    print(f"validator: FAIL ({item_id}, {len(found)} finding(s)); {line}")
    for f in found:
        print(f"- {f}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
