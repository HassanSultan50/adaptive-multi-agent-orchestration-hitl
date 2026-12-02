#!/usr/bin/env python3
"""The quick start's outward action: publish an approved artifact (Rules 2 and 9).

    python scripts/publish_demo.py work/<id>/<file> [work/<id>/<file> ...]

Copies the files to published/<id>/ only after the gate check passes for exactly these
files of exactly one item. In a real project this is the deploy, the upload or the send.
The shape stays the same: check the gate first, act on one item, print the proof.
"""
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hitl import config, gate  # noqa: E402


def main(argv) -> int:
    if not argv:
        print(__doc__)
        return 2
    p = config.paths()
    work = p.cfg["work_dir"].strip("/")
    refs = []
    for arg in argv:
        norm = arg.replace("\\", "/")
        if f"{work}/" not in norm:
            print(f"REFUSED: {arg} is not inside {work}/<id>/")
            return 2
        item_id, _, name = norm.split(f"{work}/", 1)[1].partition("/")
        if not name:
            print(f"REFUSED: name a file of the item, not the folder: {arg}")
            return 2
        refs.append((item_id, name))
    ids = {item_id for item_id, _ in refs}
    if len(ids) != 1:
        print(f"REFUSED: one approved item per action (Rule 9); got {', '.join(sorted(ids))}")
        return 1
    item_id = ids.pop()
    ok, msg = gate.check(item_id, [name for _, name in refs])
    if not ok:
        print(f"REFUSED: {msg}")
        return 1
    dest = p.root / "published" / item_id
    proof = []
    for _, name in refs:
        target = dest / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p.item_dir(item_id) / name, target)
        proof.append(f"published/{item_id}/{name} (sha256 {config.sha256(target)[:12]})")
    print(f"published {item_id}: " + ", ".join(proof))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
