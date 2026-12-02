import tempfile
import unittest
from pathlib import Path

import helpers  # noqa: F401  (puts the repo on sys.path)
from hitl.safe_json import StateFileError, append_jsonl, atomic_save, load, read_jsonl


class SafeJsonTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def test_roundtrip_leaves_no_temporary_file(self):
        path = self.dir / "state" / "queue.json"
        atomic_save(path, {"a": 1, "text": "äö"})
        self.assertEqual(load(path), {"a": 1, "text": "äö"})
        self.assertEqual(sorted(p.name for p in path.parent.iterdir()), ["queue.json"])

    def test_missing_file_gives_a_copy_of_the_default(self):
        default = {"items": []}
        value = load(self.dir / "nope.json", default)
        value["items"].append(1)
        self.assertEqual(default, {"items": []})

    def test_missing_file_without_default_raises(self):
        with self.assertRaises(StateFileError):
            load(self.dir / "nope.json")

    def test_corrupt_file_raises_and_is_left_alone(self):
        path = self.dir / "queue.json"
        path.write_text("{oops", encoding="utf-8")
        with self.assertRaises(StateFileError):
            load(path, {})
        self.assertEqual(path.read_text(encoding="utf-8"), "{oops")

    def test_jsonl_append_and_read(self):
        path = self.dir / "log.jsonl"
        append_jsonl(path, {"n": 1})
        append_jsonl(path, {"n": 2})
        self.assertEqual(read_jsonl(path), [{"n": 1}, {"n": 2}])
        with open(path, "a", encoding="utf-8") as f:
            f.write("not json\n")
        with self.assertRaises(StateFileError):
            read_jsonl(path)


if __name__ == "__main__":
    unittest.main()
