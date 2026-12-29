import hashlib
import json
import os
import subprocess
import sys
import tempfile
import stat
import zipfile
import unittest
from unittest import mock
from pathlib import Path

from mod_manager import MAX_INSPECTED_MODS, MAX_MOD_METADATA_BYTES, MAX_RECOVERY_RECORD_BYTES, _copy_checked_regular_file, MAX_RECOVERY_RECORDS, ModInventoryError, create_mod_archive_preview, discover_7dtd_installations, install_mod_archive, inspect_installed_mods, list_managed_mod_installs, list_mod_install_recovery_records, scan_mod_inventory, uninstall_mod_install


class ModMetadataInspectionTests(unittest.TestCase):
    def make_game(self, root: Path) -> Path:
        game = root / "7 Days to Die"
        mods = game / "Mods"
        (mods / "Alpha").mkdir(parents=True)
        (mods / "Alpha" / "ModInfo.xml").write_text(
            '<xml><Name value="Alpha Mod"/><DisplayName value="Alpha Display"/><Author value="Tester"/><Version value="1.2.3"/><Description value="Example description"/><Dependencies><Dependency name="Harmony" version="2.4"/></Dependencies></xml>',
            encoding="utf-8",
        )
        (mods / "Broken").mkdir()
        (mods / "Broken" / "ModInfo.xml").write_text("<xml><Name", encoding="utf-8")
        (mods / "NoMetadata").mkdir()
        (mods / "NoMetadata" / "readme.txt").write_text("Not a mod manifest", encoding="utf-8")
        return game

    def test_reads_bounded_modinfo_fields_and_dependencies_without_changing_files(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            before = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            result = inspect_installed_mods(game)
            after = sorted(path.relative_to(game).as_posix() for path in game.rglob("*"))
            self.assertEqual(before, after)
            self.assertEqual(result["mod_count"], 2)
            alpha = next(item for item in result["mods"] if item["folder"] == "Alpha")
            self.assertEqual(alpha["name"], "Alpha Mod")
            self.assertEqual(alpha["display_name"], "Alpha Display")
            self.assertEqual(alpha["author"], "Tester")
            self.assertEqual(alpha["version"], "1.2.3")
            self.assertEqual(alpha["dependencies"], [{"name": "Harmony", "version": "2.4"}])
            self.assertEqual(alpha["metadata_status"], "read")
            broken = next(item for item in result["mods"] if item["folder"] == "Broken")
            self.assertEqual(broken["metadata_status"], "unknown")
            self.assertTrue(broken["warnings"])

    def test_rejects_doctype_entity_declarations_without_expanding_them(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            metadata = game / "Mods" / "Alpha" / "ModInfo.xml"
            metadata.write_text('<!DOCTYPE xml [<!ENTITY x "expanded">]><xml><Name value="&x;"/></xml>', encoding="utf-8")
            result = inspect_installed_mods(game)
            alpha = next(item for item in result["mods"] if item["folder"] == "Alpha")
            self.assertEqual(alpha["metadata_status"], "unknown")
            self.assertTrue(any("entity" in warning.lower() for warning in alpha["warnings"]))

    def test_reports_metadata_file_over_size_limit_as_unknown(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            result = inspect_installed_mods(game, max_metadata_bytes=10)
            alpha = next(item for item in result["mods"] if item["folder"] == "Alpha")
            self.assertEqual(alpha["metadata_status"], "unknown")
            self.assertTrue(any("size limit" in warning for warning in alpha["warnings"]))

    def test_rejects_invalid_inspection_limits(self):
        with tempfile.TemporaryDirectory() as temporary:
            game = self.make_game(Path(temporary))
            with self.assertRaises(ModInventoryError):
                inspect_installed_mods(game, max_mods=0)
            with self.assertRaises(ModInventoryError):
                inspect_installed_mods(game, max_metadata_bytes=0)

    def test_rejects_modinfo_path_replacement_between_check_and_open(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = self.make_game(root)
            metadata = game / "Mods" / "Alpha" / "ModInfo.xml"
            original_open = os.open
            swapped = False

            def swap_before_open(path, flags, *args, **kwargs):
                nonlocal swapped
                if Path(path).resolve() == metadata.resolve() and not swapped:
                    swapped = True
                    displaced = metadata.with_name("ModInfo.original")
                    os.replace(metadata, displaced)
                    metadata.write_text('<xml><Name value="replacement"/></xml>', encoding="utf-8")
                return original_open(path, flags, *args, **kwargs)

            with mock.patch("mod_manager.os.open", side_effect=swap_before_open):
                result = inspect_installed_mods(game)
            alpha = next(item for item in result["mods"] if item["folder"] == "Alpha")
            self.assertEqual(alpha["metadata_status"], "unknown")
            self.assertTrue(any("changed or became unsafe" in warning for warning in alpha["warnings"]))

    def test_rejects_symlinked_modinfo_file(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = self.make_game(root)
            metadata = game / "Mods" / "Alpha" / "ModInfo.xml"
            outside = root / "outside.xml"
            outside.write_text('<xml><Name value="outside"/></xml>', encoding="utf-8")
            metadata.unlink()
            try:
                metadata.symlink_to(outside)
            except (OSError, NotImplementedError):
                self.skipTest("Symbolic links are unavailable in this environment")
            with self.assertRaises(ModInventoryError):
                inspect_installed_mods(game)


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
            for unsafe in (
                "../outside",
                "Mods/../../outside",
                "/tmp/mods",
                "C:\\Mods",
                "Mods//Example",
                "Mods/./Example",
                "Mods/TrailingDot.",
                "Mods/TrailingSpace ",
                "Mods/CON",
                "Mods/NUL.txt",
                "Mods/COM1.log",
                "Mods/LPT³",
                "Mods/CON .txt",
            ):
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

    def test_rejects_archive_path_replaced_with_symlink_between_check_and_open(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {"Example/ModInfo.xml": "<xml/>"})
            replacement = self.make_archive(root / "replacement.zip", {"Injected/ModInfo.xml": "<xml/>"})
            original_open = os.open
            swapped = False

            def swap_before_open(path, flags, *args, **kwargs):
                nonlocal swapped
                if Path(path).resolve() == archive.resolve() and not swapped:
                    swapped = True
                    displaced = archive.with_name("mod.original.zip")
                    os.replace(archive, displaced)
                    try:
                        archive.symlink_to(replacement)
                    except (OSError, NotImplementedError):
                        self.skipTest("Symbolic links are unavailable in this environment")
                return original_open(path, flags, *args, **kwargs)

            with mock.patch("mod_manager.os.open", side_effect=swap_before_open):
                with self.assertRaises(ModInventoryError):
                    create_mod_archive_preview(archive, game)

            self.assertTrue(swapped)
            self.assertFalse((game / "Mods").exists())

    def test_rejects_archive_parent_replaced_with_symlink_between_check_and_open(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive_parent = root / "archive-source"
            archive_parent.mkdir()
            archive = self.make_archive(
                archive_parent / "mod.zip",
                {"Example/ModInfo.xml": "<original/>"},
            )
            replacement_parent = root / "replacement-source"
            replacement_parent.mkdir()
            self.make_archive(
                replacement_parent / "mod.zip",
                {"Injected/ModInfo.xml": "<replacement/>"},
            )
            original_open = os.open
            swapped = False

            def swap_parent_before_open(path, flags, *args, **kwargs):
                nonlocal swapped
                if Path(path).resolve() == archive.resolve() and not swapped:
                    swapped = True
                    displaced = root / "archive-source-original"
                    archive_parent.rename(displaced)
                    try:
                        archive_parent.symlink_to(replacement_parent, target_is_directory=True)
                    except (OSError, NotImplementedError):
                        self.skipTest("Directory symlinks are unavailable in this environment")
                return original_open(path, flags, *args, **kwargs)

            with mock.patch("mod_manager.os.open", side_effect=swap_parent_before_open):
                with self.assertRaises(ModInventoryError):
                    create_mod_archive_preview(archive, game)

            self.assertTrue(swapped)
            self.assertFalse((game / "Mods").exists())
            self.assertTrue((root / "archive-source-original" / "mod.zip").is_file())
            self.assertTrue((replacement_parent / "mod.zip").is_file())

    def test_checked_copy_rejects_source_path_swapped_to_symlink_before_open(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "selected.zip"
            source.write_bytes(b"selected archive bytes")
            replacement = root / "replacement.zip"
            replacement.write_bytes(b"replacement archive bytes")
            target = root / "backup.bin"
            original_open = os.open
            swapped = False

            def swap_before_source_open(path, flags, *args, **kwargs):
                nonlocal swapped
                candidate = Path(path)
                try:
                    same_parent = os.path.samefile(candidate.parent, source.parent)
                except OSError:
                    same_parent = False
                if candidate.name.casefold() == source.name.casefold() and same_parent and not swapped:
                    swapped = True
                    displaced = root / "selected.original.zip"
                    os.replace(source, displaced)
                    try:
                        source.symlink_to(replacement)
                    except (OSError, NotImplementedError):
                        self.skipTest("File symlinks are unavailable in this environment")
                return original_open(path, flags, *args, **kwargs)

            with mock.patch("mod_manager.os.open", side_effect=swap_before_source_open):
                with self.assertRaises(OSError):
                    _copy_checked_regular_file(source, target)

            self.assertTrue(swapped)
            self.assertFalse(target.exists())
            self.assertEqual((root / "selected.original.zip").read_bytes(), b"selected archive bytes")
            self.assertEqual(replacement.read_bytes(), b"replacement archive bytes")

    def test_checked_copy_refuses_symlinked_destination_parent(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "source.bin"
            source.write_bytes(b"backup")
            outside = root / "outside"
            outside.mkdir()
            redirected = root / "backup-link"
            try:
                redirected.symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("Directory symlinks are unavailable in this environment")

            with self.assertRaises(OSError):
                _copy_checked_regular_file(source, redirected / "copy.bin")
            self.assertFalse((outside / "copy.bin").exists())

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

    def test_preview_reads_bounded_modinfo_metadata_and_declared_dependencies(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            metadata = (
                '<xml><Name value="ExampleMod"/><DisplayName value="Example Mod"/>'
                '<Author value="Lumquo Test"/><Version value="2.1.0"/>'
                '<Description value="Preview-only metadata"/>'
                '<Dependencies><Dependency name="CoreMod" version="1.4.0"/></Dependencies></xml>'
            )
            archive = self.make_archive(root / "mod.zip", {
                "Release/ExampleMod/ModInfo.xml": metadata,
                "Release/ExampleMod/Config/items.xml": "<configs/>",
            })

            preview = create_mod_archive_preview(archive, game)

            self.assertEqual(preview.status, "ready")
            self.assertEqual(len(preview.archive_mods), 1)
            self.assertEqual(preview.archive_mods[0]["folder"], "ExampleMod")
            self.assertEqual(preview.archive_mods[0]["name"], "ExampleMod")
            self.assertEqual(preview.archive_mods[0]["display_name"], "Example Mod")
            self.assertEqual(preview.archive_mods[0]["author"], "Lumquo Test")
            self.assertEqual(preview.archive_mods[0]["version"], "2.1.0")
            self.assertEqual(
                preview.archive_mods[0]["dependencies"],
                [{"name": "CoreMod", "version": "1.4.0"}],
            )
            self.assertEqual(preview.archive_mods[0]["metadata_status"], "read")
            self.assertFalse(preview.archive_mod_metadata_truncated)
            self.assertFalse((game / "Mods").exists())

    def test_preview_keeps_install_available_when_archive_metadata_exceeds_limit(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            varied_text = "abcdefghijklmnopqrstuvwxyz0123456789" * 4000
            metadata = f'<xml><Name value="LargeMod"/><Description value="{varied_text}"/></xml>'
            self.assertGreater(len(metadata.encode("utf-8")), MAX_MOD_METADATA_BYTES)
            archive = self.make_archive(root / "large-mod.zip", {
                "LargeMod/ModInfo.xml": metadata,
            })

            preview = create_mod_archive_preview(archive, game)

            self.assertEqual(preview.status, "ready")
            self.assertEqual(len(preview.archive_mods), 1)
            self.assertEqual(preview.archive_mods[0]["metadata_status"], "unknown")
            self.assertTrue(any("exceeds the metadata inspection size limit" in warning for warning in preview.archive_mods[0]["warnings"]))

    def test_preview_keeps_install_available_for_malformed_and_rejected_xml_metadata(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            too_many_dependencies = "".join(
                f'<Dependency name="Dependency{index}" version="1.0"/>'
                for index in range(101)
            )
            archive = self.make_archive(root / "untrusted-metadata.zip", {
                "Malformed/ModInfo.xml": '<xml><Name value="Broken"></xml>',
                "DtdMod/ModInfo.xml": '<!DOCTYPE xml [<!ENTITY x "blocked">]><xml><Name value="DtdMod"/></xml>',
                "TooMany/ModInfo.xml": f"<xml><Dependencies>{too_many_dependencies}</Dependencies></xml>",
            })

            preview = create_mod_archive_preview(archive, game)

            self.assertEqual(preview.status, "ready")
            self.assertEqual(len(preview.archive_mods), 3)
            by_folder = {item["folder"]: item for item in preview.archive_mods}
            self.assertEqual(by_folder["Malformed"]["metadata_status"], "unknown")
            self.assertTrue(any("not valid UTF-8 XML" in warning for warning in by_folder["Malformed"]["warnings"]))
            self.assertEqual(by_folder["DtdMod"]["metadata_status"], "unknown")
            self.assertTrue(any("DOCTYPE" in warning or "entity declarations" in warning for warning in by_folder["DtdMod"]["warnings"]))
            self.assertEqual(by_folder["TooMany"]["metadata_status"], "unknown")
            self.assertTrue(any("too many dependencies" in warning for warning in by_folder["TooMany"]["warnings"]))
            self.assertFalse((game / "Mods").exists())

    def test_preview_caps_archive_metadata_inspection_and_reports_truncation(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            entries = {
                f"Pack/Mod{index:03d}/ModInfo.xml": f'<xml><Name value="Mod{index:03d}"/></xml>'
                for index in range(MAX_INSPECTED_MODS + 1)
            }
            archive = self.make_archive(root / "many-mods.zip", entries)

            preview = create_mod_archive_preview(archive, game)

            self.assertEqual(preview.status, "ready")
            self.assertEqual(len(preview.archive_mods), MAX_INSPECTED_MODS)
            self.assertTrue(preview.archive_mod_metadata_truncated)

    def test_rejects_archive_without_a_modinfo_xml(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "not-a-mod.zip", {"folder/readme.txt": "hello"})
            with self.assertRaises(ModInventoryError):
                create_mod_archive_preview(archive, game)

    def test_rejects_traversal_and_reserved_archive_paths(self):
        for unsafe in (
            "../outside.txt",
            "Mod/../../outside.txt",
            "C:\\Mods\\evil.dll",
            "Mod/CON/config.xml",
            "Mod/NUL.txt",
            "Mod/COM1/config.xml",
            "Mod/LPT²/output.txt",
            "Mod/Folder./config.xml",
            "Mod/Folder /config.xml",
            "Mod/CON .txt",
        ):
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




class ModArchiveInstallTests(unittest.TestCase):
    def make_archive(self, path: Path, entries: dict[str, str]) -> Path:
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            for name, value in entries.items():
                bundle.writestr(name, value)
        return path

    def test_requires_explicit_approval_and_never_touches_game_files_without_it(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {
                "Example/ModInfo.xml": "<xml/>",
                "Example/Config/items.xml": "<items/>",
            })
            with self.assertRaises(ModInventoryError):
                install_mod_archive(archive, game, state_directory=root / "state")
            self.assertFalse((game / "Mods").exists())

    def test_refuses_symlinked_install_state_parent_without_writing_through_it(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            state = root / "state"
            state.mkdir()
            outside = root / "outside-state"
            outside.mkdir()
            game_key = hashlib.sha256(str(game.resolve()).casefold().encode("utf-8")).hexdigest()[:20]
            try:
                (state / game_key).symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("Directory symlinks are unavailable in this environment")
            archive = self.make_archive(root / "mod.zip", {"Example/ModInfo.xml": "<xml/>"})
            with self.assertRaisesRegex(ModInventoryError, "link or non-directory"):
                install_mod_archive(archive, game, approved=True, state_directory=state)
            self.assertFalse((outside / "installs").exists())
            self.assertFalse((game / "Mods").exists())

    def test_failed_state_validation_never_removes_preexisting_external_install_folder(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            state = root / "state"
            state.mkdir()
            outside = root / "outside-state"
            outside.mkdir()

            game_key = hashlib.sha256(str(game.resolve()).casefold().encode("utf-8")).hexdigest()[:20]
            install_id = "a" * 32
            redirected_install = outside / "installs" / install_id
            redirected_install.mkdir(parents=True)
            marker = redirected_install / "owner-data.txt"
            marker.write_text("pre-existing external data", encoding="utf-8")

            try:
                (state / game_key).symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("Directory symlinks are unavailable in this environment")

            archive = self.make_archive(root / "mod.zip", {"Example/ModInfo.xml": "<xml/>"})
            with mock.patch("mod_manager.uuid.uuid4", return_value=mock.Mock(hex=install_id)):
                with self.assertRaisesRegex(ModInventoryError, "link or non-directory"):
                    install_mod_archive(archive, game, approved=True, state_directory=state)

            self.assertTrue(marker.is_file())
            self.assertEqual(marker.read_text(encoding="utf-8"), "pre-existing external data")
            self.assertTrue(redirected_install.is_dir())
            self.assertFalse((game / "Mods").exists())

    def test_installs_to_mods_folder_and_writes_manifest_outside_game(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {
                "Download/Example/ModInfo.xml": "<xml/>",
                "Download/Example/Config/items.xml": "<items/>",
                "Download/readme.txt": "not installed",
            })
            state = root / "app-state"
            result = install_mod_archive(archive, game, approved=True, state_directory=state)
            self.assertEqual(result.status, "installed")
            self.assertEqual(result.game_id, "7-days-to-die")
            self.assertEqual(result.backup_count, 0)
            self.assertTrue(result.restart_required)
            self.assertEqual((game / "Mods" / "Example" / "ModInfo.xml").read_text(encoding="utf-8"), "<xml/>")
            self.assertEqual((game / "Mods" / "Example" / "Config" / "items.xml").read_text(encoding="utf-8"), "<items/>")
            self.assertFalse((game / "Mods" / "readme.txt").exists())
            manifests = list(state.rglob("manifest.json"))
            self.assertEqual(len(manifests), 1)
            manifest = json.loads(manifests[0].read_text(encoding="utf-8"))
            self.assertEqual(manifest["status"], "installed")
            self.assertEqual(manifest["game_root"], str(game.resolve()))
            self.assertEqual(len(manifest["files"]), 2)
            self.assertTrue(all(item["installed_sha256"] for item in manifest["files"]))
            self.assertFalse(any(path.name.startswith(".lumquo-mod-stage-") for path in game.iterdir()))

    def test_overwrites_only_after_opt_in_and_keeps_external_backups(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            (game / "Mods" / "Example" / "Config").mkdir(parents=True)
            (game / "Mods" / "Example" / "ModInfo.xml").write_text("<old/>", encoding="utf-8")
            (game / "Mods" / "Example" / "Config" / "items.xml").write_text("<old-items/>", encoding="utf-8")
            archive = self.make_archive(root / "replacement.zip", {
                "Example/ModInfo.xml": "<new/>",
                "Example/Config/items.xml": "<new-items/>",
            })
            with self.assertRaises(ModInventoryError):
                install_mod_archive(archive, game, approved=True, state_directory=root / "state")
            self.assertEqual((game / "Mods" / "Example" / "ModInfo.xml").read_text(encoding="utf-8"), "<old/>")
            result = install_mod_archive(
                archive, game, overwrite_existing=True, approved=True, state_directory=root / "state"
            )
            self.assertEqual(result.backup_count, 2)
            self.assertEqual((game / "Mods" / "Example" / "ModInfo.xml").read_text(encoding="utf-8"), "<new/>")
            manifest = list((root / "state").rglob("manifest.json"))
            self.assertEqual(len(manifest), 1)
            payload = json.loads(manifest[0].read_text(encoding="utf-8"))
            backups = [item["backup_file"] for item in payload["files"]]
            self.assertTrue(all(backups))
            backup_root = manifest[0].parent
            old_contents = sorted((backup_root / item).read_text(encoding="utf-8") for item in backups)
            self.assertEqual(old_contents, ["<old-items/>", "<old/>"])

    def test_failed_install_rolls_back_files_already_applied(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {
                "Example/ModInfo.xml": "<xml/>",
                "Example/Config/items.xml": "<items/>",
            })
            original_replace = os.replace
            staged_replacements = 0

            def fail_second_staged_replace(source, destination):
                nonlocal staged_replacements
                if ".lumquo-mod-stage-" in str(source):
                    staged_replacements += 1
                    if staged_replacements == 2:
                        raise OSError("simulated second-file failure")
                return original_replace(source, destination)

            with mock.patch("mod_manager.os.replace", side_effect=fail_second_staged_replace):
                with self.assertRaises(ModInventoryError):
                    install_mod_archive(archive, game, approved=True, state_directory=root / "state")
            self.assertFalse((game / "Mods" / "Example" / "ModInfo.xml").exists())
            self.assertFalse((game / "Mods" / "Example" / "Config" / "items.xml").exists())
            self.assertFalse((game / "Mods").exists())
            self.assertFalse(any(path.name.startswith(".lumquo-mod-stage-") for path in game.iterdir()))

    def test_failed_install_does_not_restore_a_tampered_backup(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            (game / "Mods" / "Example" / "Config").mkdir(parents=True)
            (game / "Mods" / "Example" / "ModInfo.xml").write_text("<original/>", encoding="utf-8")
            (game / "Mods" / "Example" / "Config" / "items.xml").write_text("<original-items/>", encoding="utf-8")
            archive = self.make_archive(root / "mod.zip", {
                "Example/ModInfo.xml": "<new/>",
                "Example/Config/items.xml": "<new-items/>",
            })
            state = root / "state"
            original_replace = os.replace
            staged_replacements = 0

            def tamper_backup_then_fail_second_replace(source, destination):
                nonlocal staged_replacements
                if ".lumquo-mod-stage-" in str(source):
                    staged_replacements += 1
                    if staged_replacements == 2:
                        # First planned replacement is Config/items.xml; target its exact backup.
                        backup = next(state.rglob("0000.bak"))
                        backup.write_text("<tampered/>", encoding="utf-8")
                        raise OSError("simulated second-file failure")
                return original_replace(source, destination)

            with mock.patch("mod_manager.os.replace", side_effect=tamper_backup_then_fail_second_replace):
                with self.assertRaisesRegex(ModInventoryError, "rollback was incomplete"):
                    install_mod_archive(
                        archive, game, overwrite_existing=True, approved=True, state_directory=state
                    )
            # The live file remains the newly installed version; corrupted backup data is never restored over it.
            self.assertEqual((game / "Mods" / "Example" / "Config" / "items.xml").read_text(encoding="utf-8"), "<new-items/>")
            recovery = list(state.rglob("recovery.json"))
            self.assertEqual(len(recovery), 1)
            recovery_payload = json.loads(recovery[0].read_text(encoding="utf-8"))
            self.assertEqual(recovery_payload["status"], "rollback_required")
            self.assertIn("items.xml", recovery_payload["rollback_failures"])

    def test_failed_install_does_not_restore_a_symlinked_backup(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            (game / "Mods" / "Example" / "Config").mkdir(parents=True)
            (game / "Mods" / "Example" / "ModInfo.xml").write_text("<original/>", encoding="utf-8")
            (game / "Mods" / "Example" / "Config" / "items.xml").write_text("<original-items/>", encoding="utf-8")
            archive = self.make_archive(root / "mod.zip", {"Example/ModInfo.xml": "<new/>", "Example/Config/items.xml": "<new-items/>"})
            state = root / "state"
            original_replace = os.replace
            staged_replacements = 0

            def replace_backup_with_symlink_then_fail(source, destination):
                nonlocal staged_replacements
                if ".lumquo-mod-stage-" in str(source):
                    staged_replacements += 1
                    if staged_replacements == 2:
                        backup = next(state.rglob("0000.bak"))
                        outside = root / "outside.txt"
                        outside.write_text("<outside-secret/>", encoding="utf-8")
                        backup.unlink()
                        try:
                            backup.symlink_to(outside)
                        except (OSError, NotImplementedError):
                            self.skipTest("Symbolic links are unavailable in this environment")
                        raise OSError("simulated second-file failure")
                return original_replace(source, destination)

            with mock.patch("mod_manager.os.replace", side_effect=replace_backup_with_symlink_then_fail):
                with self.assertRaisesRegex(ModInventoryError, "rollback was incomplete"):
                    install_mod_archive(archive, game, overwrite_existing=True, approved=True, state_directory=state)
            self.assertEqual((game / "Mods" / "Example" / "Config" / "items.xml").read_text(encoding="utf-8"), "<new-items/>")
            self.assertEqual((root / "outside.txt").read_text(encoding="utf-8"), "<outside-secret/>")
            recovery = list(state.rglob("recovery.json"))
            self.assertEqual(len(recovery), 1)
            recovery_payload = json.loads(recovery[0].read_text(encoding="utf-8"))
            self.assertEqual(recovery_payload["status"], "rollback_required")
            self.assertIn("items.xml", recovery_payload["rollback_failures"])

    def test_rejects_backup_directory_inside_game_root(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {"Example/ModInfo.xml": "<xml/>"})
            with self.assertRaises(ModInventoryError):
                install_mod_archive(
                    archive, game, approved=True, state_directory=game / "LumquoBackups"
                )
            self.assertFalse((game / "Mods").exists())

    def test_cli_install_requires_the_exact_confirmation_phrase(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {
                "Example/ModInfo.xml": "<xml/>",
                "Example/Config/items.xml": "<items/>",
            })
            script = Path(__file__).with_name("mod_manager.py")
            result = subprocess.run(
                [sys.executable, str(script), "install", "--game-root", str(game), "--archive", str(archive)],
                input="no\n", capture_output=True, text=True, check=False,
            )
            self.assertEqual(result.returncode, 4)
            self.assertIn('"files_changed": false', result.stdout)
            self.assertFalse((game / "Mods").exists())




class ModArchiveUninstallTests(unittest.TestCase):
    def make_archive(self, path: Path, entries: dict[str, str]) -> Path:
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            for name, value in entries.items():
                bundle.writestr(name, value)
        return path

    def install_simple_mod(self, root: Path) -> tuple[Path, Path, Path, str]:
        game = root / "Game"
        game.mkdir()
        archive = self.make_archive(root / "mod.zip", {
            "Example/ModInfo.xml": "<new/>",
            "Example/Config/items.xml": "<new-items/>",
        })
        state = root / "state"
        result = install_mod_archive(archive, game, approved=True, state_directory=state)
        return game, archive, state, result.install_id

    def test_uninstalls_only_files_recorded_by_lumquo_and_marks_manifest(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game, _, state, install_id = self.install_simple_mod(root)
            result = uninstall_mod_install(game, install_id, approved=True, state_directory=state)
            self.assertEqual(result.status, "uninstalled")
            self.assertEqual(result.game_id, "7-days-to-die")
            self.assertEqual(len(result.removed_files), 2)
            self.assertFalse((game / "Mods" / "Example" / "ModInfo.xml").exists())
            self.assertFalse((game / "Mods" / "Example" / "Config" / "items.xml").exists())
            manifest = list(state.rglob("manifest.json"))
            self.assertEqual(len(manifest), 1)
            payload = json.loads(manifest[0].read_text(encoding="utf-8"))
            self.assertEqual(payload["status"], "uninstalled")
            self.assertEqual(len(payload["uninstalled_files"]), 2)
            self.assertFalse(any(path.name.startswith(".lumquo-mod-uninstall-") for path in game.iterdir()))

    def test_restores_original_files_from_verified_backups(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            (game / "Mods" / "Example" / "Config").mkdir(parents=True)
            (game / "Mods" / "Example" / "ModInfo.xml").write_text("<original/>", encoding="utf-8")
            (game / "Mods" / "Example" / "Config" / "items.xml").write_text("<original-items/>", encoding="utf-8")
            archive = self.make_archive(root / "replacement.zip", {
                "Example/ModInfo.xml": "<new/>",
                "Example/Config/items.xml": "<new-items/>",
            })
            state = root / "state"
            installed = install_mod_archive(
                archive, game, overwrite_existing=True, approved=True, state_directory=state
            )
            result = uninstall_mod_install(game, installed.install_id, approved=True, state_directory=state)
            self.assertEqual(result.restored_files, 2)
            self.assertEqual((game / "Mods" / "Example" / "ModInfo.xml").read_text(encoding="utf-8"), "<original/>")
            self.assertEqual((game / "Mods" / "Example" / "Config" / "items.xml").read_text(encoding="utf-8"), "<original-items/>")

    def test_refuses_manifest_path_swap_between_metadata_check_and_open(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game, _, state, install_id = self.install_simple_mod(root)
            manifest_path = next(state.rglob("manifest.json"))
            original_open = Path.open
            swapped = False

            def swap_before_open(path, *args, **kwargs):
                nonlocal swapped
                if path.resolve() == manifest_path.resolve() and not swapped:
                    swapped = True
                    displaced = manifest_path.with_name("manifest.original")
                    os.replace(manifest_path, displaced)
                    manifest_path.write_text(displaced.read_text(encoding="utf-8"), encoding="utf-8")
                return original_open(path, *args, **kwargs)

            with mock.patch.object(Path, "open", swap_before_open):
                with self.assertRaisesRegex(ModInventoryError, "changed while it was being opened"):
                    uninstall_mod_install(game, install_id, approved=True, state_directory=state)
            self.assertTrue((game / "Mods" / "Example" / "ModInfo.xml").exists())
            self.assertTrue((game / "Mods" / "Example" / "Config" / "items.xml").exists())

    def test_refuses_to_remove_files_changed_after_install(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game, _, state, install_id = self.install_simple_mod(root)
            changed = game / "Mods" / "Example" / "Config" / "items.xml"
            changed.write_text("<user-edit/>", encoding="utf-8")
            with self.assertRaises(ModInventoryError):
                uninstall_mod_install(game, install_id, approved=True, state_directory=state)
            self.assertEqual(changed.read_text(encoding="utf-8"), "<user-edit/>")
            self.assertEqual((game / "Mods" / "Example" / "ModInfo.xml").read_text(encoding="utf-8"), "<new/>")

    def test_requires_explicit_uninstall_approval(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game, _, state, install_id = self.install_simple_mod(root)
            with self.assertRaises(ModInventoryError):
                uninstall_mod_install(game, install_id, state_directory=state)
            self.assertTrue((game / "Mods" / "Example" / "ModInfo.xml").exists())

    def test_rejects_a_modified_or_invalid_backup_before_changing_any_game_file(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            (game / "Mods" / "Example").mkdir(parents=True)
            (game / "Mods" / "Example" / "ModInfo.xml").write_text("<original/>", encoding="utf-8")
            archive = self.make_archive(root / "replacement.zip", {"Example/ModInfo.xml": "<new/>"})
            state = root / "state"
            installed = install_mod_archive(
                archive, game, overwrite_existing=True, approved=True, state_directory=state
            )
            backup = next(state.rglob("*.bak"))
            backup.write_text("<tampered-backup/>", encoding="utf-8")
            with self.assertRaises(ModInventoryError):
                uninstall_mod_install(game, installed.install_id, approved=True, state_directory=state)
            self.assertEqual((game / "Mods" / "Example" / "ModInfo.xml").read_text(encoding="utf-8"), "<new/>")

    def test_rolls_back_partial_uninstall_when_a_restore_step_fails(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            (game / "Mods" / "Example" / "Config").mkdir(parents=True)
            (game / "Mods" / "Example" / "ModInfo.xml").write_text("<original/>", encoding="utf-8")
            (game / "Mods" / "Example" / "Config" / "items.xml").write_text("<original-items/>", encoding="utf-8")
            archive = self.make_archive(root / "replacement.zip", {
                "Example/ModInfo.xml": "<new/>",
                "Example/Config/items.xml": "<new-items/>",
            })
            state = root / "state"
            installed = install_mod_archive(
                archive, game, overwrite_existing=True, approved=True, state_directory=state
            )
            original_replace = os.replace
            restore_attempts = 0

            def fail_second_restore(source, destination):
                nonlocal restore_attempts
                if ".lumquo-uninstall-restore-" in str(source):
                    restore_attempts += 1
                    if restore_attempts == 2:
                        raise OSError("simulated restore failure")
                return original_replace(source, destination)

            with mock.patch("mod_manager.os.replace", side_effect=fail_second_restore):
                with self.assertRaises(ModInventoryError):
                    uninstall_mod_install(game, installed.install_id, approved=True, state_directory=state)
            self.assertEqual((game / "Mods" / "Example" / "ModInfo.xml").read_text(encoding="utf-8"), "<new/>")
            self.assertEqual((game / "Mods" / "Example" / "Config" / "items.xml").read_text(encoding="utf-8"), "<new-items/>")
            manifest = list(state.rglob("manifest.json"))
            self.assertEqual(json.loads(manifest[0].read_text(encoding="utf-8"))["status"], "installed")

    def test_cli_uninstall_requires_exact_confirmation(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            game = root / "Game"
            game.mkdir()
            archive = self.make_archive(root / "mod.zip", {
                "Example/ModInfo.xml": "<new/>",
            })
            installed = install_mod_archive(archive, game, approved=True)
            install_id = installed.install_id
            script = Path(__file__).with_name("mod_manager.py")
            result = subprocess.run(
                [
                    sys.executable, str(script), "uninstall",
                    "--game-root", str(game),
                    "--install-id", install_id,
                ],
                input="no\n", capture_output=True, text=True, check=False,
            )
            self.assertEqual(result.returncode, 4)
            self.assertIn('"files_changed": false', result.stdout)
            self.assertTrue((game / "Mods" / "Example" / "ModInfo.xml").exists())




class SteamGameDiscoveryTests(unittest.TestCase):
    def make_steam_library(self, root: Path, folder_name: str = "7 Days To Die") -> Path:
        steam_root = root / "Steam"
        apps = steam_root / "steamapps"
        (apps / "common" / folder_name).mkdir(parents=True)
        (apps / "appmanifest_251570.acf").write_text(
            '"AppState" { "appid" "251570" "installdir" "' + folder_name + '" }',
            encoding="utf-8",
        )
        return steam_root

    def test_discovers_only_registered_7dtd_game_using_app_manifest(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            found = discover_7dtd_installations([steam])
            self.assertEqual(len(found), 1)
            self.assertEqual(found[0].id, "7-days-to-die")
            self.assertRegex(found[0].installation_id, r"^7dtd-[a-f0-9]{16}$")
            self.assertEqual(found[0].name, "7 Days to Die")
            self.assertEqual(Path(found[0].path), (steam / "steamapps" / "common" / "7 Days To Die").resolve())
            self.assertFalse(found[0].mods_directory_exists)

    def test_reads_secondary_steam_library_from_libraryfolders_vdf(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root, "SteamMainGame")
            secondary = root / "Steam Library Two"
            (secondary / "steamapps" / "common" / "7 Days To Die").mkdir(parents=True)
            (secondary / "steamapps" / "appmanifest_251570.acf").write_text(
                '"AppState" { "appid" "251570" "installdir" "7 Days To Die" }',
                encoding="utf-8",
            )
            (steam / "steamapps" / "libraryfolders.vdf").write_text(
                '"libraryfolders" { "0" { "path" "' + str(steam).replace("\\", "\\\\") +
                '" } "1" { "path" "' + str(secondary).replace("\\", "\\\\") + '" } }',
                encoding="utf-8",
            )
            found = discover_7dtd_installations([steam])
            self.assertEqual(len(found), 2)
            self.assertIn(str((secondary / "steamapps" / "common" / "7 Days To Die").resolve()), [item.path for item in found])

    def test_ignores_libraryfolders_path_replaced_with_symlink_between_check_and_open(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root, "SteamMainGame")
            secondary = root / "SecondaryLibrary"
            (secondary / "steamapps" / "common" / "SecondaryGame").mkdir(parents=True)
            (secondary / "steamapps" / "appmanifest_251570.acf").write_text(
                '"AppState" { "appid" "251570" "installdir" "SecondaryGame" }',
                encoding="utf-8",
            )
            injected = root / "InjectedLibrary"
            (injected / "steamapps" / "common" / "InjectedGame").mkdir(parents=True)
            (injected / "steamapps" / "appmanifest_251570.acf").write_text(
                '"AppState" { "appid" "251570" "installdir" "InjectedGame" }',
                encoding="utf-8",
            )

            vdf = steam / "steamapps" / "libraryfolders.vdf"
            vdf.write_text(
                '"libraryfolders" { "1" { "path" "' + str(secondary).replace(chr(92), chr(92) * 2) + '" } }',
                encoding="utf-8",
            )
            replacement = root / "replacement-libraryfolders.vdf"
            replacement.write_text(
                '"libraryfolders" { "1" { "path" "' + str(injected).replace(chr(92), chr(92) * 2) + '" } }',
                encoding="utf-8",
            )
            original_open = os.open
            swapped = False

            def swap_before_open(path, flags, *args, **kwargs):
                nonlocal swapped
                if Path(path).resolve() == vdf.resolve() and not swapped:
                    swapped = True
                    displaced = vdf.with_name("libraryfolders.original.vdf")
                    os.replace(vdf, displaced)
                    try:
                        vdf.symlink_to(replacement)
                    except (OSError, NotImplementedError):
                        self.skipTest("Symbolic links are unavailable in this environment")
                return original_open(path, flags, *args, **kwargs)

            with mock.patch("mod_manager.os.open", side_effect=swap_before_open):
                found = discover_7dtd_installations([steam])

            paths = {item.path for item in found}
            self.assertTrue(swapped)
            self.assertIn(str((steam / "steamapps" / "common" / "SteamMainGame").resolve()), paths)
            self.assertNotIn(str((secondary / "steamapps" / "common" / "SecondaryGame").resolve()), paths)
            self.assertNotIn(str((injected / "steamapps" / "common" / "InjectedGame").resolve()), paths)

    def test_ignores_appmanifest_path_replaced_with_symlink_between_check_and_open(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            injected = steam / "steamapps" / "common" / "InjectedGame"
            injected.mkdir()
            manifest = steam / "steamapps" / "appmanifest_251570.acf"
            replacement = root / "replacement-appmanifest.acf"
            replacement.write_text(
                '"AppState" { "appid" "251570" "installdir" "InjectedGame" }',
                encoding="utf-8",
            )
            original_open = os.open
            swapped = False

            def swap_before_open(path, flags, *args, **kwargs):
                nonlocal swapped
                if Path(path).resolve() == manifest.resolve() and not swapped:
                    swapped = True
                    displaced = manifest.with_name("appmanifest.original.acf")
                    os.replace(manifest, displaced)
                    try:
                        manifest.symlink_to(replacement)
                    except (OSError, NotImplementedError):
                        self.skipTest("Symbolic links are unavailable in this environment")
                return original_open(path, flags, *args, **kwargs)

            with mock.patch("mod_manager.os.open", side_effect=swap_before_open):
                found = discover_7dtd_installations([steam])

            self.assertTrue(swapped)
            self.assertEqual(found, ())
            self.assertTrue(injected.is_dir())

    def test_ignores_wrong_appid_missing_game_and_symlinked_install(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            manifest = steam / "steamapps" / "appmanifest_251570.acf"
            manifest.write_text('"AppState" { "appid" "999" "installdir" "7 Days To Die" }', encoding="utf-8")
            self.assertEqual(discover_7dtd_installations([steam]), ())
            manifest.write_text('"AppState" { "appid" "251570" "installdir" "../outside" }', encoding="utf-8")
            self.assertEqual(discover_7dtd_installations([steam]), ())

    def test_bounds_managed_install_history_directory_enumeration(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            game = steam / "steamapps" / "common" / "7 Days To Die"
            (game / "Mods").mkdir()
            game_key = hashlib.sha256(str(game.resolve()).casefold().encode("utf-8")).hexdigest()[:20]
            installs = root / "state" / game_key / "installs"
            installs.mkdir(parents=True)
            for index in range(1000):
                (installs / f"untrusted-{index:04d}").mkdir()
            self.assertEqual(list_managed_mod_installs(game, root / "state"), ())
            (installs / "untrusted-1000").mkdir()
            with self.assertRaisesRegex(ModInventoryError, "too many entries"):
                list_managed_mod_installs(game, root / "state")

    def test_lists_bounded_install_and_uninstall_recovery_records(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            game = steam / "steamapps" / "common" / "7 Days To Die"
            (game / "Mods").mkdir()
            state = root / "state"
            game_key = hashlib.sha256(str(game.resolve()).casefold().encode("utf-8")).hexdigest()[:20]
            installs = state / game_key / "installs"
            install_id = "a" * 32
            uninstall_id = "b" * 32
            install_folder = installs / install_id
            uninstall_folder = installs / uninstall_id
            install_folder.mkdir(parents=True)
            uninstall_folder.mkdir()
            (install_folder / "backups").mkdir()

            (install_folder / "recovery.json").write_text(json.dumps({
                "schema_version": 1,
                "status": "rollback_required",
                "install_id": install_id,
                "game_id": "7-days-to-die",
                "files": [{"path": "Mods/Example/config.xml", "backup_file": "backups/0000.bak"}],
                "rollback_failures": [
                    "config.xml", "../private.txt", "secret.txt", "CON.txt",
                    "settings.xml", "another.xml", "third.xml", "fourth.xml",
                    "fifth.xml", "sixth.xml", "seventh.xml", "eighth.xml",
                ],
            }), encoding="utf-8")
            (uninstall_folder / "uninstall-recovery.json").write_text(json.dumps({
                "schema_version": 1,
                "status": "uninstall_rollback_required",
                "install_id": uninstall_id,
                "game_id": "7-days-to-die",
                "rollback_failures": ["existing-mod.xml"],
            }), encoding="utf-8")

            records = list_mod_install_recovery_records(game, state)
            self.assertEqual(len(records), 2)
            install_record = next(item for item in records if item["install_id"] == install_id)
            uninstall_record = next(item for item in records if item["install_id"] == uninstall_id)
            self.assertEqual(install_record["status"], "rollback_required")
            self.assertEqual(install_record["failed_file_count"], 12)
            self.assertEqual(
                install_record["failed_files"],
                ["config.xml", "secret.txt", "settings.xml", "another.xml", "third.xml", "fourth.xml",
                 "fifth.xml", "sixth.xml", "seventh.xml", "eighth.xml"],
            )
            self.assertFalse(install_record["failed_files_truncated"])
            self.assertEqual(uninstall_record["recovery_type"], "uninstall")
            self.assertEqual(uninstall_record["failed_files"], ["existing-mod.xml"])
            self.assertNotIn("path", install_record)
            self.assertNotIn("game_root", install_record)

    def test_reports_unreadable_recovery_records_without_following_symlinks(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            game = steam / "steamapps" / "common" / "7 Days To Die"
            (game / "Mods").mkdir()
            state = root / "state"
            game_key = hashlib.sha256(str(game.resolve()).casefold().encode("utf-8")).hexdigest()[:20]
            installs = state / game_key / "installs"
            malformed_id = "c" * 32
            oversized_id = "d" * 32
            symlink_id = "e" * 32
            for install_id in (malformed_id, oversized_id, symlink_id):
                (installs / install_id).mkdir(parents=True)

            (installs / malformed_id / "recovery.json").write_text("{not-json", encoding="utf-8")
            (installs / oversized_id / "recovery.json").write_bytes(b"x" * (MAX_RECOVERY_RECORD_BYTES + 1))
            outside = root / "outside-recovery.json"
            outside.write_text(json.dumps({
                "schema_version": 1,
                "status": "rollback_required",
                "install_id": symlink_id,
                "game_id": "7-days-to-die",
                "rollback_failures": ["external.txt"],
            }), encoding="utf-8")
            try:
                (installs / symlink_id / "recovery.json").symlink_to(outside)
            except (OSError, NotImplementedError):
                self.skipTest("File symlinks are unavailable in this environment")

            records = list_mod_install_recovery_records(game, state)
            unreadable_ids = {item["install_id"] for item in records if item["status"] == "record_unreadable"}
            self.assertEqual(unreadable_ids, {malformed_id, oversized_id, symlink_id})
            for item in records:
                self.assertEqual(item["failed_files"], [])

    def test_finds_recovery_record_after_more_than_two_hundred_install_folders(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            game = steam / "steamapps" / "common" / "7 Days To Die"
            (game / "Mods").mkdir()
            state = root / "state"
            game_key = hashlib.sha256(str(game.resolve()).casefold().encode("utf-8")).hexdigest()[:20]
            installs = state / game_key / "installs"
            installs.mkdir(parents=True)
            for index in range(200):
                (installs / f"{index:032x}").mkdir()
            last_id = "f" * 32
            last_folder = installs / last_id
            last_folder.mkdir()
            (last_folder / "recovery.json").write_text(json.dumps({
                "schema_version": 1,
                "status": "rollback_required",
                "install_id": last_id,
                "game_id": "7-days-to-die",
                "rollback_failures": ["late-rollback.xml"],
            }), encoding="utf-8")

            records = list_mod_install_recovery_records(game, state)
            self.assertEqual(len(records), 1)
            self.assertEqual(records[0]["install_id"], last_id)
            self.assertEqual(records[0]["failed_files"], ["late-rollback.xml"])

    def test_recovery_list_returns_fifty_plus_one_sentinel_to_signal_truncation(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            game = steam / "steamapps" / "common" / "7 Days To Die"
            (game / "Mods").mkdir()
            state = root / "state"
            game_key = hashlib.sha256(str(game.resolve()).casefold().encode("utf-8")).hexdigest()[:20]
            installs = state / game_key / "installs"
            installs.mkdir(parents=True)

            for index in range(MAX_RECOVERY_RECORDS + 1):
                install_id = f"{index:032x}"
                install_folder = installs / install_id
                install_folder.mkdir()
                (install_folder / "recovery.json").write_text(json.dumps({
                    "schema_version": 1,
                    "status": "rollback_required",
                    "install_id": install_id,
                    "game_id": "7-days-to-die",
                    "rollback_failures": ["manual-recovery.xml"],
                }), encoding="utf-8")

            records = list_mod_install_recovery_records(game, state)
            self.assertEqual(len(records), MAX_RECOVERY_RECORDS + 1)
            self.assertEqual(records[0]["install_id"], f"{0:032x}")
            self.assertEqual(records[-1]["install_id"], f"{MAX_RECOVERY_RECORDS:032x}")
            self.assertTrue(all(item["status"] == "rollback_required" for item in records))

    def test_lists_only_active_valid_lumquo_install_manifests(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            steam = self.make_steam_library(root)
            game = steam / "steamapps" / "common" / "7 Days To Die"
            (game / "Mods").mkdir()
            archive = root / "mod.zip"
            with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
                bundle.writestr("Example/ModInfo.xml", "<xml/>")
            from mod_manager import install_mod_archive
            installed = install_mod_archive(archive, game, approved=True, state_directory=root / "state")
            rows = list_managed_mod_installs(game, root / "state")
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["install_id"], installed.install_id)
            self.assertEqual(rows[0]["file_count"], 1)
            self.assertEqual(rows[0]["mod_folders"], ["Mods/Example"])
            result = uninstall_mod_install(game, installed.install_id, approved=True, state_directory=root / "state")
            self.assertEqual(result.status, "uninstalled")
            self.assertEqual(list_managed_mod_installs(game, root / "state"), ())




if __name__ == "__main__":
    unittest.main()
