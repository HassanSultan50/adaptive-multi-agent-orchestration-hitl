"""The approval gate (Rules 2, 3 and 7): nothing outward happens to a work item unless a human
approved exactly these files.

    python -m hitl.gate approve <id>
        At a terminal. Shows the item, the validator and reviewer results and the file
        hashes; the human types "approve <id>". An agent's shell has no terminal, so an
        agent cannot take this path.
    python -m hitl.gate approve-from-chat <id> --words "<the human's own words>"
        The human approved in their own words in a live conversation; the session enters it
        and the record says so (confirmation chat, entered_by agent, the words). Refused in a
        scheduled run. Never on an agent's own judgement, a subagent's report or a page.
    python -m hitl.gate check <id> [file ...]
        Exit 0 only if a human approved the item and every approved file (or each file given)
        is byte for byte what they approved. Hooks and outward actions call this.
    python -m hitl.gate pending
    python -m hitl.gate revoke <id> --reason "..."

Readiness for approval: the validator and the reviewer both passed on the current files.
Every approval, refusal and revocation is appended to state/gate-log.jsonl.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from hitl import config, queue, review
from hitl.safe_json import StateFileError, append_jsonl, atomic_save, load

EXIT_OK, EXIT_BLOCKED, EXIT_USAGE, EXIT_NO_TTY, EXIT_ABORTED, EXIT_SCHEDULED = 0, 1, 2, 3, 4, 5


def _record_path(p, item_id: str) -> Path:
    return p.approvals / f"{item_id}.json"


def _log(p, event: str, item_id: str, **extra) -> None:
    append_jsonl(p.gate_log, {"at": config.now(), "event": event, "id": item_id, **extra})


def _refuse(p, item_id: str, reason: str, code: int, **extra) -> int:
    print(f"NOT APPROVED: {reason}")
    _log(p, "refused", item_id, reason=reason, **extra)
    return code


def _approve(p, item_id: str, hashes: dict, confirmation: str, entered_by: str, **extra) -> int:
    rec = review.load_record(item_id, p.root)
    line = queue.move_if_queued(item_id, "approved", f"approved by the human ({confirmation})", p.root, by_gate=True)
    if line.startswith("queue: stage unchanged"):
        return _refuse(p, item_id, line, EXIT_BLOCKED)
    atomic_save(_record_path(p, item_id), {
        "id": item_id, "status": "approved", "approved_at": config.now(), "approved_by": "human",
        "confirmation": confirmation, "entered_by": entered_by, **extra,
        "review_round": rec["reviewer"]["round"], "sha256": hashes,
    })
    _log(p, "approved", item_id, confirmation=confirmation, entered_by=entered_by, **extra)
    return EXIT_OK


def _describe(item_id: str, p, hashes: dict) -> str:
    item = queue.get(item_id, p.root) or {}
    rec = review.load_record(item_id, p.root)
    v, r = rec["validator"], rec["reviewer"]
    scores = ", ".join(f"{k} {s}" for k, s in r["scores"].items())
    lines = [f"Item:      {item_id}  {item.get('title', '')}",
             f"Validator: {v['status']} ({v['at']})",
             f"Reviewer:  round {r['round']}, {r['verdict']}; {scores}"]
    if r.get("weakest_point"):
        lines.append(f"Weakest:   {r['weakest_point']}")
    lines += [f"Optional:  {f}" for f in r.get("fixes", [])]
    lines.append("Files:")
    lines += [f"  {name:<28} sha256 {digest[:16]}" for name, digest in hashes.items()]
    return "\n".join(lines)


def approve(item_id: str, root=None, stdin=None, stdout=None) -> int:
    stdin, stdout = stdin or sys.stdin, stdout or sys.stdout
    p = config.paths(root)
    if config.scheduled_run():
        return _refuse(p, item_id, "a scheduled run never approves (Rule 7)", EXIT_SCHEDULED)
    problems, hashes = review.readiness(item_id, p.root)
    if problems:
        return _refuse(p, item_id, "; ".join(problems), EXIT_BLOCKED)
    if not (stdin.isatty() and stdout.isatty()):
        return _refuse(p, item_id, "approval needs a person at a terminal (Rule 3). "
                       f"Ask the human to run: python -m hitl.gate approve {item_id}", EXIT_NO_TTY)
    print(_describe(item_id, p, hashes))
    phrase = f"approve {item_id}"
    try:
        typed = input(f'Type "{phrase}" to approve, anything else to abort: ').strip()
    except EOFError:
        typed = ""
    if typed != phrase:
        print("ABORTED: nothing was approved.")
        _log(p, "aborted", item_id)
        return EXIT_ABORTED
    code = _approve(p, item_id, hashes, "tty", "human", phrase=typed)
    if code == EXIT_OK:
        print(f"APPROVED by you: {item_id} ({len(hashes)} file(s) hashed)")
    return code


def approve_from_chat(item_id: str, words: str, root=None) -> int:
    p = config.paths(root)
    if config.scheduled_run():
        return _refuse(p, item_id, "a scheduled run never approves; only the human's words in a live conversation count (Rule 7)",
                       EXIT_SCHEDULED, words=words)
    if not (words or "").strip():
        print('NOT APPROVED: approve-from-chat needs the human\'s own words: --words "<what they said>"')
        return EXIT_USAGE
    problems, hashes = review.readiness(item_id, p.root)
    if problems:
        return _refuse(p, item_id, "; ".join(problems), EXIT_BLOCKED, words=words)
    code = _approve(p, item_id, hashes, "chat", "agent", words=words.strip())
    if code == EXIT_OK:
        print(f"APPROVED from the human's words in chat, entered by the agent: {item_id} ({len(hashes)} file(s) hashed)")
    return code


def _relative(p, item_id: str, name: str) -> str:
    norm = name.replace("\\", "/")
    marker = f"{p.cfg['work_dir'].rstrip('/')}/{item_id}/"
    return norm.split(marker, 1)[1] if marker in norm else norm.removeprefix("./")


def check(item_id: str, files=(), root=None) -> tuple:
    """(ok, message): approved by a human and unchanged since, for all files or the ones given."""
    p = config.paths(root)
    path = _record_path(p, item_id)
    if not path.exists():
        return False, (f"{item_id} has no approval (Rules 2 and 3): validate, review, then the human approves "
                       f"(python -m hitl.gate approve {item_id})")
    try:
        a = load(path)
    except StateFileError as e:
        return False, str(e)
    if a.get("status") != "approved":
        return False, f"{item_id}'s approval is {a.get('status')}" + (f" ({a['revoke_reason']})" if a.get("revoke_reason") else "")
    if a.get("approved_by") != "human":
        return False, f"{item_id} was not approved by a human"
    approved, current = a.get("sha256") or {}, review.file_hashes(item_id, p.root)
    names = [_relative(p, item_id, f) for f in files] or sorted(set(approved) | set(current))
    for name in names:
        if name not in approved:
            return False, f"{name} was not part of what the human approved for {item_id}"
        if current.get(name) != approved[name]:
            return False, (f"{name} changed after approval (or is missing); re-validate, re-review "
                           f"and ask the human again")
    return True, f"OK: {item_id} approved by the human ({a.get('confirmation')}, {a.get('approved_at')})"


def pending(root=None) -> list:
    lines = []
    for item in queue.items(root):
        if item["stage"] in ("reviewed", "ready"):
            problems, _ = review.readiness(item["id"], root)
            lines.append(f"ready to approve: {item['id']}  {item['title']}" if not problems
                         else f"not ready: {item['id']}: {'; '.join(problems)}")
        elif item["stage"] == "approved":
            ok, msg = check(item["id"], root=root)
            if not ok:
                lines.append(f"approval void: {item['id']}: {msg}")
    return lines


def revoke(item_id: str, reason: str, root=None) -> int:
    p = config.paths(root)
    path = _record_path(p, item_id)
    if not path.exists():
        print(f"nothing to revoke: {item_id} has no approval")
        return EXIT_BLOCKED
    a = load(path)
    a.update(status="revoked", revoked_at=config.now(), revoke_reason=reason)
    atomic_save(path, a)
    _log(p, "revoked", item_id, reason=reason)
    print(f"REVOKED: {item_id}; {queue.move_if_queued(item_id, 'revise', f'approval revoked: {reason}', p.root)}")
    return EXIT_OK


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m hitl.gate", description="The human's approval, bound to file hashes.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("approve", help="approve at a terminal").add_argument("id")
    c = sub.add_parser("approve-from-chat", help="enter the human's approval given in chat")
    c.add_argument("id")
    c.add_argument("--words", required=True, help="the human's own words")
    k = sub.add_parser("check", help="exit 0 only if approved and unchanged")
    k.add_argument("id")
    k.add_argument("files", nargs="*")
    sub.add_parser("pending", help="what waits for the human")
    r = sub.add_parser("revoke", help="withdraw an approval")
    r.add_argument("id")
    r.add_argument("--reason", required=True)
    args = ap.parse_args(argv)

    if args.cmd != "pending":
        try:
            queue.check_id(args.id)
        except queue.QueueError as e:
            print(f"REFUSED: {e}")
            return EXIT_USAGE
    if args.cmd == "approve":
        return approve(args.id)
    if args.cmd == "approve-from-chat":
        return approve_from_chat(args.id, args.words)
    if args.cmd == "check":
        ok, msg = check(args.id, args.files)
        print(msg if ok else f"BLOCKED: {msg}")
        return EXIT_OK if ok else EXIT_BLOCKED
    if args.cmd == "pending":
        print("\n".join(pending()) or "nothing waits for approval")
        return EXIT_OK
    return revoke(args.id, args.reason)


if __name__ == "__main__":
    sys.exit(main())
