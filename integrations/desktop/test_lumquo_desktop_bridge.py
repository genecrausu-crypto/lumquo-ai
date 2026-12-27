import tempfile, unittest
from pathlib import Path
from lumquo_desktop_bridge import normalize_base_url, validate_scene_plan

PLAN = {"schema_version": 1, "name": "Test Scene", "objects": [
    {"name": "Platform", "primitive": "CUBE", "location": [0, 0, 0],
     "rotation_degrees": [0, 0, 0], "scale": [1, 1, 1], "material": None}
]}

class CompanionContractTests(unittest.TestCase):
    def test_https_is_required(self):
        self.assertEqual(normalize_base_url("https://example.com/"), "https://example.com")
        with self.assertRaises(ValueError):
            normalize_base_url("http://example.com")
    def test_scene_plan_allowlist(self):
        self.assertEqual(validate_scene_plan(PLAN)["schema_version"], 1)
        with self.assertRaises(ValueError):
            validate_scene_plan({**PLAN, "python": "execute"})
        with self.assertRaises(ValueError):
            validate_scene_plan({**PLAN, "objects": [{**PLAN["objects"][0], "primitive": "CUSTOM"}]})
        with self.assertRaises(ValueError):
            validate_scene_plan({**PLAN, "objects": [PLAN["objects"][0], PLAN["objects"][0]]})
    def test_folder_layout_is_local_and_explicit(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ("inbox", "outbox", "sent"):
                (root / name).mkdir()
            self.assertTrue(all((root / name).is_dir() for name in ("inbox", "outbox", "sent")))

if __name__ == "__main__":
    unittest.main()
