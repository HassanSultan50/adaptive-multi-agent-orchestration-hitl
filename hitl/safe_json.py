"""Atomic JSON state (Rule 8).

A crash, a killed run or a full disk never leaves a half-written state file: atomic_save
writes a temporary file beside the target, flushes it to disk and renames it over the
target in one step. load never hides a corrupt file behind a default: it raises, and
nothing is overwritten. locked() serialises read-modify-write cycles between processes,
so two agents moving queue items at the same moment do not lose each other's change.
"""
from __future__ import annotations

import copy
import json
import os
import tempfile
from contextlib import contextmanager
from pathlib import Path

try:  # POSIX; on Windows the lock and the append lock are no-ops
    import fcntl
except ImportError:  # pragma: no cover
    fcntl = None

_MISSING = object()


class StateFileError(RuntimeError):
    """A state file is missing (and no default was given) or is not valid JSON."""


def load(path, default=_MISSING):
    """The parsed file; a deep copy of `default` when the file does not exist."""
    p = Path(path)
    if not p.exists():
        if default is _MISSING:
            raise StateFileError(f"{p} does not exist")
        return copy.deepcopy(default)
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise StateFileError(
            f"{p} is not valid JSON ({e}); restore it from git or a backup. Nothing was overwritten."
        ) from e


def atomic_write_text(path, text: str) -> None:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{p.name}.", suffix=".part", dir=p.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, p)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    _fsync_dir(p.parent)


def atomic_save(path, data) -> None:
    atomic_write_text(path, json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def _fsync_dir(folder: Path) -> None:
    """Make the rename itself durable where the platform allows it."""
    try:
        fd = os.open(folder, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


@contextmanager
def locked(path):
    """Hold an exclusive lock on <path>.lock for a read-modify-write of `path`."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p.with_name(f".{p.name}.lock"), "a", encoding="utf-8") as lock:
        if fcntl:
            fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            yield
        finally:
            if fcntl:
                fcntl.flock(lock, fcntl.LOCK_UN)


def append_jsonl(path, row: dict) -> None:
    """Append one JSON object as one line, under an exclusive lock."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "a", encoding="utf-8") as f:
        if fcntl:
            fcntl.flock(f, fcntl.LOCK_EX)
        try:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())
        finally:
            if fcntl:
                fcntl.flock(f, fcntl.LOCK_UN)


def read_jsonl(path) -> list:
    p = Path(path)
    if not p.exists():
        return []
    rows = []
    for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
        if line.strip():
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as e:
                raise StateFileError(f"{p}:{n} is not valid JSON ({e})") from e
    return rows
