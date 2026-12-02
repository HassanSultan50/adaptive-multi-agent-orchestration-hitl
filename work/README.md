# work/

One folder per work item: `work/<id>/`. A builder agent writes it; the validator, the
reviewer agent and the human judge exactly these files, and the approval is bound to their
SHA-256 hashes. Change one byte after the approval and the gate refuses every outward
action until the item is validated, reviewed and approved again (Rule 2).

The default validator (`hitl.config.json` → `validator`) expects:

| File | Who writes it | What it is |
|---|---|---|
| `brief.md` | the human or a researcher agent | what to make, for whom, and what is out of scope |
| `artifact.md` | the builder agent | the thing to approve |

Change `required_files` and `checked_files` for your own domain. Everything in this folder
except this README is ignored by git.
