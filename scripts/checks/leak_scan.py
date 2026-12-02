#!/usr/bin/env python3
"""Leak scan (Rule 12): nothing private goes public.

    python scripts/checks/leak_scan.py [--root DIR] [--denylist FILE] [--git-log]

Scans the files git would publish (tracked files plus untracked ones .gitignore does not
exclude; without git, the tree minus .git, node_modules and test output) for:
- secrets: AWS access keys, GitHub tokens, Anthropic and OpenAI style keys, Stripe secret
  keys, Slack tokens, Google API keys, private key blocks;
- absolute home paths such as /Users/<name>/, /home/<name>/ or C:\\Users\\<name>\\;
- email addresses, except example domains, *.test, *.invalid, *.localhost and noreply ones;
- every term of --denylist FILE: one term per line, matched without case; a line starting
  "re:" is a regular expression; "#" starts a comment. Keep that file OUTSIDE the
  repository, since it lists exactly what must never appear in it. File paths are matched
  against it too.
--git-log also scans every commit of every branch: author, committer, message and diff.
Findings print as path:line: [kind] term, with the middle of the term masked.
Exit 0 when clean; 1 on findings.
"""
import argparse
import re
import subprocess
import sys
from pathlib import Path

PATTERNS = [
    ("aws-access-key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("github-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}")),
    ("anthropic-key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}")),
    ("openai-style-key", re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b")),
    ("stripe-secret-key", re.compile(r"\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}\b")),
    ("slack-token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("private-key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("home-path", re.compile(r"/(?:Users|home)/(?!(?:you|user|username|me|runner|example|shared|name|Shared)/)[A-Za-z0-9._-]+/")),
    ("home-path", re.compile(r"\b[A-Za-z]:\\Users\\(?!(?:you|user|username|Public)\\)[A-Za-z0-9._-]+\\")),
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")),
]
SKIP_DIRS = {".git", "node_modules", "test-results", "playwright-report", "blob-report", "__pycache__", ".venv", "venv"}
BINARY = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz", ".tgz", ".woff", ".woff2",
          ".ttf", ".otf", ".mp4", ".webm", ".pyc", ".sqlite", ".db"}


def email_allowed(address: str) -> bool:
    local, _, domain = address.lower().rpartition("@")
    return (local in ("noreply", "no-reply") or domain.endswith("noreply.github.com")
            or re.fullmatch(r"(?:[\w-]+\.)*example\.(?:com|org|net)", domain) is not None
            or domain.endswith((".example", ".test", ".invalid", ".localhost"))
            or address.lower() in ("git@github.com", "git@gitlab.com"))


def mask(term: str) -> str:
    term = term.strip()
    if len(term) <= 4:
        return term[:1] + "*" * (len(term) - 1)
    keep = 2 if len(term) < 12 else 4
    return term[:keep] + "*" * (len(term) - 2 * keep) + term[-keep:]


def load_denylist(path: str) -> list:
    rules = []
    for raw in Path(path).read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        rx = line[3:] if line.startswith("re:") else re.escape(line)
        rules.append(("denylist", re.compile(rx, re.I)))
    return rules


def files_to_scan(root: Path) -> list:
    try:
        inside = subprocess.run(["git", "rev-parse", "--is-inside-work-tree"], cwd=root,
                                capture_output=True, text=True).stdout.strip() == "true"
    except OSError:
        inside = False
    if inside:
        out = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                             cwd=root, capture_output=True, check=True).stdout.decode("utf-8", "replace")
        paths = [root / name for name in out.split("\0") if name]
    else:
        paths = [f for f in root.rglob("*") if not SKIP_DIRS.intersection(f.relative_to(root).parts)]
    return sorted(f for f in paths if f.is_file() and not SKIP_DIRS.intersection(f.relative_to(root).parts))


def read_text(path: Path):
    if path.suffix.lower() in BINARY:
        return None
    data = path.read_bytes()
    return None if b"\0" in data[:8192] else data.decode("utf-8", "replace")


def scan_line(where: str, line: str, rules: list) -> list:
    hits = []
    for kind, rx in rules:
        for m in rx.finditer(line):
            if kind == "email" and email_allowed(m.group(0)):
                continue
            hits.append(f"{where}: [{kind}] {mask(m.group(0))}")
    return hits


def git_log(root: Path) -> list:
    fmt = "commit %H%nauthor %an <%ae>%ncommitter %cn <%ce>%n%n%B"
    r = subprocess.run(["git", "log", "--all", "-p", "--no-color", f"--format={fmt}"], cwd=root,
                       capture_output=True)
    commit, rows = "?", []
    for line in r.stdout.decode("utf-8", "replace").splitlines():
        if re.fullmatch(r"commit [0-9a-f]{40}", line):
            commit = line[7:19]
        rows.append((f"git log {commit}", line))
    return rows


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=Path(__file__).resolve().parents[2])
    ap.add_argument("--denylist", help="file of private terms, kept outside the repository")
    ap.add_argument("--git-log", action="store_true", help="also scan every commit")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    deny = load_denylist(args.denylist) if args.denylist else []
    rules = PATTERNS + deny
    findings, files = [], files_to_scan(root)
    for f in files:
        rel = f.relative_to(root).as_posix()
        findings += [h.replace(f"{rel}:", f"{rel} (path):", 1) for h in scan_line(rel, rel, deny)]
        text = read_text(f)
        for n, line in enumerate((text or "").splitlines(), 1):
            findings += scan_line(f"{rel}:{n}", line, rules)
    if args.git_log:
        for where, line in git_log(root):
            findings += scan_line(where, line, rules)
    if findings:
        print("\n".join(findings))
        print(f"leak scan: {len(findings)} finding(s) in {len(files)} file(s)" + (" and the git log" if args.git_log else ""))
        return 1
    print(f"leak scan: clean ({len(files)} file(s)" + (", git log" if args.git_log else "")
          + (f", {len(deny)} denylist term(s)" if deny else "") + ")")
    return 0


if __name__ == "__main__":
    sys.exit(main())
