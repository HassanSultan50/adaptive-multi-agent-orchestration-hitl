import unittest

from helpers import TempRoot
from hitl import incidents

FIELDS = dict(what="A publish ran twice", impact="two copies went out", cause="no lock around the action",
              proposed_rule="one approved item per outward action", enforcement=".claude/hooks/approval_gate.py")


class IncidentsTest(TempRoot):
    def test_add_list_close_with_a_rule(self):
        n = incidents.add(**FIELDS)
        self.assertEqual(n, 1)
        self.assertEqual([i["n"] for i in incidents.open_incidents()], [1])
        with self.assertRaises(incidents.IncidentError) as e:
            incidents.close(1, rule=13)
        self.assertIn("RULEBOOK.md has no '### Rule 13.", str(e.exception))
        (self.root / "RULEBOOK.md").write_text("### Rule 13. One item per action\n", encoding="utf-8")
        self.assertEqual(incidents.close(1, rule=13), "incident #1 closed by Rule 13")
        self.assertEqual(incidents.open_incidents(), [])
        self.assertEqual(incidents.all_incidents()[0]["status"], "closed")
        with self.assertRaises(incidents.IncidentError):
            incidents.close(1, declined="again")

    def test_decline(self):
        incidents.add(**FIELDS)
        incidents.add(**dict(FIELDS, what="Second"))
        self.assertEqual(incidents.close(2, declined="a one-off"), "incident #2 declined: a one-off")
        self.assertEqual([i["n"] for i in incidents.open_incidents()], [1])

    def test_every_field_is_needed(self):
        with self.assertRaises(incidents.IncidentError):
            incidents.add(**dict(FIELDS, cause=" "))

    def test_cli(self):
        args = []
        for key, value in FIELDS.items():
            args += [f"--{key.replace('_', '-')}", value]
        self.assertEqual(self.run_cli("-m", "hitl.incidents", "add", *args).returncode, 0)
        r = self.run_cli("-m", "hitl.incidents", "list", "--open")
        self.assertIn("#1 [open] A publish ran twice", r.stdout)
        self.assertEqual(self.run_cli("-m", "hitl.incidents", "close", "1").returncode, 1)


if __name__ == "__main__":
    unittest.main()
