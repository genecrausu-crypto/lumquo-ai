import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from mod_manager import ModInventoryError, scan_mod_inventory


class ModInventoryTests(unittest.TestCase):
    def make_game(self, root: Path) -> Path:
        game = root / "7 Days to Die"
        (game / "Mods" / "Example" / "Config").mkdir(parents=True)
        (game / "Mods" / "Example" / "ModInfo.xml").write_text("<xml/>", encoding="utf-8")
        (game / "Mods" / "Example" / "Config" / "settings.json").write_text("{}", encoding="utf-8")
        return game

    def test_scans_only_selected_mod_folder_and_returns_relative_metadata(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = self.make_game(root)
            (game / "unrelated.txt").write_text("must not be included", encoding="utf-8")
            result = scan_mod_inventory(game)
            self.assertEqual(result.schema_version, 1)
            self.assertEqual(result.file_count, 2)
            self.assertEqual(
                [entry.path for entry in result.files],
                ["Mods/Example/Config/settings.json", "Mods/Example/ModInfo.xml"],
            )
            self.assertEqual(result.total_bytes, 8)
            self.assertNotIn(str(game), repr(result))

    def test_supports_a_user_selected_relative_mod_directory(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = self.make_game(root)
            result = scan_mod_inventory(game, "Mods/Example/Config")
            self.assertEqual([entry.path for entry in result.files], ["Mods/Example/Config/settings.json"])

    def test_rejects_absolute_traversal_and_invalid_mod_folder_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            for unsafe in ("../outside", "Mods/../../outside", "/tmp/mods", "C:\\Mods", "Mods//Example", "Mods/./Example"):
                with self.subTest(path=unsafe), self.assertRaises(ModInventoryError):
                    scan_mod_inventory(game, unsafe)

    def test_rejects_missing_or_non_directory_mod_folder(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, "Missing")
            (game / "Mods" / "not-a-folder").write_text("file", encoding="utf-8")
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, "Mods/not-a-folder")

    def test_rejects_symlinked_mod_entries_without_following_them(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = self.make_game(root)
            outside = root / "outside.txt"
            outside.write_text("private", encoding="utf-8")
            link = game / "Mods" / "Example" / "outside-link"
            try:
                link.symlink_to(outside)
            except (OSError, NotImplementedError):
                self.skipTest("Symbolic links are unavailable in this environment")
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game)

    def test_rejects_symlinked_mod_directory(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = self.make_game(root)
            outside = root / "outside"
            outside.mkdir()
            try:
                (game / "Mods" / "linked").symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("Symbolic links are unavailable in this environment")
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, "Mods/linked")

    def test_enforces_file_count_and_file_size_limits(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_files=1)
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_entries=1)
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_file_bytes=1)

    def test_enforces_directory_nesting_limit(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_directory_depth=1)

    def test_enforces_total_inventory_size_limit(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_total_bytes=2)

    def test_rejects_invalid_limits(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_files=0)
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_total_bytes=-1)
            with self.assertRaises(ModInventoryError):
                scan_mod_inventory(game, max_file_bytes=-1)

    def test_scanner_is_read_only(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            before = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            # The function is intentionally read-only; the CLI delegates to this same scanner.
            result = scan_mod_inventory(game)
            after = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            self.assertEqual(before, after)
            self.assertEqual(result.file_count, 2)


    def test_cli_returns_machine_readable_inventory_json(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            script = Path(__file__).with_name("mod_manager.py")
            result = subprocess.run(
                [
                    sys.executable,
                    str(script),
                    "inventory",
                    "--game-root",
                    str(game),
                    "--mod-dir",
                    "Mods",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            payload = json.loads(result.stdout)
            self.assertEqual(payload["schema_version"], 1)
            self.assertEqual(payload["file_count"], 2)
            self.assertEqual(payload["total_bytes"], 8)
            self.assertEqual(
                [entry["path"] for entry in payload["files"]],
                [
                    "Mods/Example/Config/settings.json",
                    "Mods/Example/ModInfo.xml",
                ],
            )
            self.assertNotIn(str(game), result.stdout)

    def test_cli_returns_structured_error_without_changing_files(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            script = Path(__file__).with_name("mod_manager.py")
            before = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            result = subprocess.run(
                [
                    sys.executable,
                    str(script),
                    "inventory",
                    "--game-root",
                    str(game),
                    "--mod-dir",
                    "../outside",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            after = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stderr).keys(), {"error"})
            self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
