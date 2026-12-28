import json
import subprocess
import sys
import stat
import zipfile
import tempfile
import unittest
from pathlib import Path

from mod_manager import ModInventoryError, create_mod_archive_preview, scan_mod_inventory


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


class ModArchivePreviewTests(unittest.TestCase):
    def make_game(self, root: Path) -> Path:
        game = root / "7 Days to Die"
        (game / "Mods" / "Example" / "Config").mkdir(parents=True)
        (game / "Mods" / "Example" / "ModInfo.xml").write_text("<xml/>", encoding="utf-8")
        (game / "Mods" / "Example" / "Config" / "settings.json").write_text("{}", encoding="utf-8")
        return game

    def make_archive(self, path: Path, entries: dict[str, str]) -> Path:
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            for name, value in entries.items():
                bundle.writestr(name, value)
        return path

    def test_plans_standard_single_mod_archive_and_preserves_relative_destinations(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {
                "ExampleMod/ModInfo.xml": "<xml/>",
                "ExampleMod/Config/items.xml": "<configs/>",
            })
            plan = create_mod_archive_preview(archive, game)
            self.assertEqual(plan.status, "ready")
            self.assertEqual(plan.game_id, "7-days-to-die")
            self.assertEqual(plan.mod_folders, ("Mods/ExampleMod",))
            self.assertEqual(
                [item.path for item in plan.files],
                ["Mods/ExampleMod/Config/items.xml", "Mods/ExampleMod/ModInfo.xml"],
            )
            self.assertTrue(plan.approval_required)
            self.assertEqual(plan.overwrite_count, 0)
            self.assertEqual(plan.total_bytes, len("<xml/>") + len("<configs/>"))
            self.assertFalse((game / "Mods").exists())

    def test_strips_common_archive_wrapper_and_reports_ignored_readme(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "wrapped.zip", {
                "Download/ExampleMod/ModInfo.xml": "<xml/>",
                "Download/ExampleMod/Config/items.xml": "<configs/>",
                "Download/README.txt": "manual instructions",
            })
            plan = create_mod_archive_preview(archive, game)
            self.assertEqual(plan.mod_folders, ("Mods/ExampleMod",))
            self.assertIn("Download/README.txt", plan.ignored_entries)
            self.assertTrue(all(item.path.startswith("Mods/ExampleMod/") for item in plan.files))

    def test_supports_multiple_mods_inside_one_common_wrapper(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "pack.zip", {
                "Release/ModA/ModInfo.xml": "<xml/>",
                "Release/ModA/Config/a.xml": "a",
                "Release/ModB/ModInfo.xml": "<xml/>",
                "Release/ModB/Config/b.xml": "b",
            })
            plan = create_mod_archive_preview(archive, game)
            self.assertEqual(plan.status, "ready")
            self.assertEqual(plan.mod_folders, ("Mods/ModA", "Mods/ModB"))
            self.assertEqual(plan.file_count, 4)

    def test_rejects_archive_without_a_modinfo_xml(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "not-a-mod.zip", {"folder/readme.txt": "hello"})
            with self.assertRaises(ModInventoryError):
                create_mod_archive_preview(archive, game)

    def test_rejects_traversal_and_reserved_archive_paths(self):
        for unsafe in ("../outside.txt", "Mod/../../outside.txt", "C:\\Mods\\evil.dll", "Mod/CON/config.xml"):
            with self.subTest(path=unsafe), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                game = root / "Game"
                game.mkdir()
                archive = self.make_archive(root / "unsafe.zip", {
                    "Mod/ModInfo.xml": "<xml/>",
                    unsafe: "bad",
                })
                with self.assertRaises(ModInventoryError):
                    create_mod_archive_preview(archive, game)

    def test_rejects_symlink_entries_in_zip_archives(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive_path = root / "symlink.zip"
            with zipfile.ZipFile(archive_path, "w") as bundle:
                bundle.writestr("Mod/ModInfo.xml", "<xml/>")
                link = zipfile.ZipInfo("Mod/link")
                link.create_system = 3
                link.external_attr = (stat.S_IFLNK | 0o777) << 16
                bundle.writestr(link, "outside.txt")
            with self.assertRaises(ModInventoryError):
                create_mod_archive_preview(archive_path, game)

    def test_existing_file_collision_requires_overwrite_and_marks_backup(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = self.make_game(root)
            archive = self.make_archive(root / "replacement.zip", {
                "Example/ModInfo.xml": "<new/>",
                "Example/Config/settings.json": '{"new":true}',
            })
            blocked = create_mod_archive_preview(archive, game)
            self.assertEqual(blocked.status, "blocked")
            self.assertEqual(blocked.reason, "existing_file_conflict")
            self.assertEqual(blocked.overwrite_count, 2)
            approved_preview = create_mod_archive_preview(archive, game, overwrite_existing=True)
            self.assertEqual(approved_preview.status, "ready")
            self.assertTrue(all(item.operation == "replace" and item.backup_required for item in approved_preview.files))

    def test_rejects_structural_file_directory_conflicts(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            (game / "Mods" / "Example").mkdir(parents=True)
            (game / "Mods" / "Example" / "Config").write_text("file", encoding="utf-8")
            archive = self.make_archive(root / "conflict.zip", {
                "Example/ModInfo.xml": "<xml/>",
                "Example/Config/blocks.xml": "<configs/>",
            })
            plan = create_mod_archive_preview(archive, game)
            self.assertEqual(plan.status, "blocked")
            self.assertEqual(plan.reason, "path_conflict")

    def test_cli_prints_preview_json_and_does_not_change_game_files(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "cli.zip", {
                "CliMod/ModInfo.xml": "<xml/>",
                "CliMod/Config/items.xml": "data",
            })
            before = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            script = Path(__file__).with_name("mod_manager.py")
            result = subprocess.run(
                [sys.executable, str(script), "plan", "--game-root", str(game), "--archive", str(archive)],
                capture_output=True, text=True, check=False,
            )
            after = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            self.assertEqual(result.returncode, 0, result.stderr)
            payload = json.loads(result.stdout)
            self.assertEqual(payload["status"], "ready")
            self.assertEqual(payload["mod_folders"], ["Mods/CliMod"])
            self.assertTrue(payload["approval_required"])
            self.assertEqual(before, after)

    def test_restricts_preview_destination_to_the_game_root_mods_folder(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {"Mod/ModInfo.xml": "<xml/>"})
            with self.assertRaises(ModInventoryError):
                create_mod_archive_preview(archive, game, "Mods/../../outside")




if __name__ == "__main__":
    unittest.main()
