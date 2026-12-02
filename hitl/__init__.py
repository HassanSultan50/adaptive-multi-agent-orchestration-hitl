"""hitl: a small reference implementation of human-in-the-loop multi-agent orchestration.

Agents build, a validator and a reviewer agent judge, and a human approves the exact files
before anything outward happens. Every module is both a library and a command line tool:

    python -m hitl.queue       the staged work queue
    python -m hitl.validate    the deterministic validator
    python -m hitl.review      the reviewer agent's verdicts (two rounds at most)
    python -m hitl.gate        the human's approval, bound to file hashes
    python -m hitl.packet      the review packet the human reads
    python -m hitl.incidents   incidents that become rules

State lives under <root>/state, where <root> is $HITL_ROOT or the folder holding this package.
Standard library only; Python 3.10 or newer.
"""

__version__ = "0.1.0"
