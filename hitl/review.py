"""Review records: the validator's result, then the reviewer agent's (Rules 4 and 5).

state/reviews/<id>.json holds the latest validator block, the latest reviewer block and the
history of earlier ones. Each block carries the sha256 of every file in work/<id>/ as it was
judged, so an edit made afterwards makes the block stale instead of inheriting its pass.

    python -m hitl.review set-reviewer <id> --verdict pass|revise
        --scores '{"accuracy": 5, "completeness": 4, "clarity": 4, "fit": 5}'
        --fixes '["[condition] ...", "[optional] ..."]' [--weakest "..."]
    python -m hitl.review reset-rounds <id> --words "<the human's own words>"
    python -m hitl.review show <id>

The reviewer agent records its verdict with set-reviewer; validate.py records the validator
block. A reviewer verdict needs a validator pass on the same files. A pass needs every rubric
score at or above review.min_score and no [condition] fix. There are at most
review.max_rounds rounds; the next one is refused and the item goes to a human, who may
reset the count in their own words once they have given what was missing.
"""
from __future__ import annotations

import argparse
import json
import sys

from hitl import config, queue
from hitl.safe_json import StateFileError, atomic_save, load, locked

FIX_MARKS = ("[condition]", "[optional]")


class ReviewError(Exception):
    """A refused review operation; the message says why."""


class RoundLimitError(ReviewError):
    """The item used its review rounds; a human decides what happens next."""


def file_hashes(item_id: str, root=None) -> dict:
    """{path relative to work/<id>/: sha256} for every file of the item (dotfiles skipped)."""
    folder = config.paths(root).item_dir(item_id)
    if not folder.is_dir():
        return {}
    return {f.relative_to(folder).as_posix(): config.sha256(f)
            for f in sorted(folder.rglob("*"))
            if f.is_file() and not any(part.startswith(".") for part in f.relative_to(folder).parts)}


def _path(p, item_id: str):
    return p.reviews / f"{item_id}.json"


def load_record(item_id: str, root=None) -> dict:
    p = config.paths(root)
    return load(_path(p, item_id), {"id": item_id, "validator": None, "reviewer": None, "history": []})


def record_validator(item_id: str, status: str, findings: list, root=None) -> dict:
    p = config.paths(root)
    with locked(_path(p, item_id)):
        rec = load_record(item_id, root)
        if rec.get("validator"):
            rec["history"].append({"kind": "validator", **rec["validator"]})
        rec["validator"] = {"status": status, "findings": list(findings), "at": config.now(),
                            "sha256": file_hashes(item_id, root)}
        atomic_save(_path(p, item_id), rec)
    return rec


def rounds_used(rec: dict) -> int:
    """Reviewer rounds since the last reset by a human."""
    total = sum(1 for h in rec.get("history", []) if h.get("kind") == "reviewer") + (1 if rec.get("reviewer") else 0)
    return total - rec.get("round_base", 0)


def add_needs_human(item_id: str, text: str, root=None) -> None:
    """Append one open question for the human to state/needs-human.md (the packet lists it)."""
    p = config.paths(root)
    p.needs_human.parent.mkdir(parents=True, exist_ok=True)
    with locked(p.needs_human):
        new = not p.needs_human.exists()
        with open(p.needs_human, "a", encoding="utf-8") as f:
            if new:
                f.write("# Needs a human\n\nOne line per open question. Tick it when it is answered.\n\n")
            f.write(f"- [ ] {config.now()[:10]} {item_id}: {text}\n")


def _check_verdict(verdict: str, scores: dict, fixes: list, cfg: dict) -> None:
    rubric, min_score = cfg["review"]["rubric"], cfg["review"]["min_score"]
    if verdict not in ("pass", "revise"):
        raise ReviewError("verdict must be pass or revise")
    if not isinstance(scores, dict) or set(scores) != set(rubric):
        raise ReviewError(f"scores must cover exactly the rubric: {', '.join(rubric)}")
    if any(not isinstance(v, int) or not 1 <= v <= 5 for v in scores.values()):
        raise ReviewError("every score is a whole number from 1 to 5")
    if not isinstance(fixes, list) or any(not isinstance(f, str) or not f.startswith(FIX_MARKS) for f in fixes):
        raise ReviewError('fixes is a list of strings, each starting "[condition]" or "[optional]"')
    conditions = [f for f in fixes if f.startswith("[condition]")]
    if verdict == "pass":
        low = sorted(k for k, v in scores.items() if v < min_score)
        if low:
            raise ReviewError(f"a pass needs every score >= {min_score}; below: {', '.join(low)}")
        if conditions:
            raise ReviewError("a pass carries only [optional] fixes; a [condition] fix means revise")
    elif not conditions:
        raise ReviewError("a revise names what must change: at least one [condition] fix")


def record_reviewer(item_id: str, verdict: str, scores: dict, fixes: list, weakest: str | None = None,
                    root=None) -> tuple:
    """Record one reviewer round; returns (record, queue line)."""
    p = config.paths(root)
    _check_verdict(verdict, scores, fixes, p.cfg)
    with locked(_path(p, item_id)):
        rec = load_record(item_id, root)
        current = file_hashes(item_id, root)
        v = rec.get("validator")
        if not v or v.get("status") != "pass":
            raise ReviewError(f"the validator has not passed; run python -m hitl.validate {item_id} first (Rule 4)")
        if v.get("sha256") != current:
            raise ReviewError(f"files changed after the validator ran; run python -m hitl.validate {item_id} again (Rule 4)")
        n, limit = rounds_used(rec) + 1, p.cfg["review"]["max_rounds"]
        if n > limit:
            note = f"review round {n} refused: at most {limit} rounds (Rule 5)"
            line = queue.move_if_queued(item_id, "needs_human", note, root)
            add_needs_human(item_id, f"still not passing after {limit} review rounds; decide: give the missing facts, rewrite the brief, or withdraw it", root)
            raise RoundLimitError(f"{note}; the item needs a human ({line}; added to state/needs-human.md)")
        if rec.get("reviewer"):
            rec["history"].append({"kind": "reviewer", **rec["reviewer"]})
        rec["reviewer"] = {"round": n, "verdict": verdict, "scores": scores, "fixes": fixes,
                           "weakest_point": weakest or "", "at": config.now(), "sha256": current}
        atomic_save(_path(p, item_id), rec)
    stage = "reviewed" if verdict == "pass" else "revise"
    return rec, queue.move_if_queued(item_id, stage, f"review round {n}: {verdict}", root)


def reset_rounds(item_id: str, words: str, root=None) -> dict:
    """A human gives the item new review rounds, in their own words (logged in the record)."""
    if config.scheduled_run():
        raise ReviewError("a scheduled run cannot reset review rounds; that is the human's decision (Rule 5)")
    if not (words or "").strip():
        raise ReviewError('reset-rounds needs the human\'s own words: --words "<what they said>"')
    p = config.paths(root)
    with locked(_path(p, item_id)):
        rec = load_record(item_id, root)
        total = rounds_used(rec) + rec.get("round_base", 0)
        rec["round_base"] = total
        rec["history"].append({"kind": "reset", "at": config.now(), "words": words.strip()})
        atomic_save(_path(p, item_id), rec)
    return rec


def readiness(item_id: str, root=None) -> tuple:
    """(problems, current hashes). No problems means a human may approve the item."""
    rec, current = load_record(item_id, root), file_hashes(item_id, root)
    problems = []
    if not current:
        problems.append(f"work/{item_id}/ is missing or empty")
    v, r = rec.get("validator"), rec.get("reviewer")
    if not v:
        problems.append("the validator has not run")
    elif v.get("status") != "pass":
        problems.append("the validator has not passed")
    elif v.get("sha256") != current:
        problems.append("files changed after the validator ran")
    if not r:
        problems.append("no reviewer verdict yet")
    elif r.get("verdict") != "pass":
        problems.append(f"the reviewer's verdict is {r.get('verdict')} (round {r.get('round')})")
    elif r.get("sha256") != current:
        problems.append("files changed after the review")
    return problems, current


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m hitl.review", description="Reviewer verdicts and review records.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("set-reviewer", help="record one reviewer round")
    s.add_argument("id")
    s.add_argument("--verdict", required=True, choices=("pass", "revise"))
    s.add_argument("--scores", required=True, help="JSON object: rubric key -> 1..5")
    s.add_argument("--fixes", default="[]", help='JSON list of "[condition] ..." / "[optional] ..." strings')
    s.add_argument("--weakest", help="the weakest point, in one sentence")
    r = sub.add_parser("reset-rounds", help="a human gives the item new review rounds")
    r.add_argument("id")
    r.add_argument("--words", required=True, help="the human's own words")
    sh = sub.add_parser("show", help="the review record as JSON")
    sh.add_argument("id")
    args = ap.parse_args(argv)

    try:
        if args.cmd == "set-reviewer":
            try:
                scores, fixes = json.loads(args.scores), json.loads(args.fixes)
            except json.JSONDecodeError as e:
                print(f"REFUSED: --scores and --fixes must be JSON ({e})")
                return 2
            rec, line = record_reviewer(args.id, args.verdict, scores, fixes, args.weakest)
            r = rec["reviewer"]
            print(f"reviewer round {r['round']}: {r['verdict']} for {args.id}; {line}")
        elif args.cmd == "reset-rounds":
            reset_rounds(args.id, args.words)
            print(f"{args.id}: review rounds reset by the human; the next review is round 1")
        elif args.cmd == "show":
            print(json.dumps(load_record(args.id), indent=2, ensure_ascii=False))
    except (ReviewError, StateFileError) as e:
        print(f"REFUSED: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
