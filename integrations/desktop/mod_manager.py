#!/usr/bin/env python3
"""Read-only, bounded inventory of a user-selected game's mod folder.

This module does not download, extract, install, update, delete, or launch anything.
The user must explicitly run it and select the game root on their own computer.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import stat
import sys
import zipfile
from dataclasses import asdict, dataclass
from pathlib import Path, PurePosixPath
from typing import Any

MAX_FILES = 2_000
MAX_ENTRIES = 10_000
MAX_DIRECTORY_DEPTH = 32
MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024
MAX_FILE_BYTES = 512 * 1024 * 1024
MAX_RELATIVE_PATH = 240
_REPARSE_POINT = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)


class ModInventoryError(ValueError):
    """Raised when a selected mod folder cannot be inventoried safely."""


@dataclass(frozen=True)
class InventoryEntry:
    path: str
    size_bytes: int


@dataclass(frozen=True)
class ModInventory:
    schema_version: int
    files: tuple[InventoryEntry, ...]
    file_count: int
    total_bytes: int


def _safe_relative_parts(value: str) -> tuple[str, ...]:
    if not isinstance(value, str) or not value or "\x00" in value:
        raise ModInventoryError("Mod folder must be a non-empty relative path.")
    normalized = value.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized) or ":" in normalized:
        raise ModInventoryError("Absolute paths and drive-qualified mod folders are not allowed.")
    parts = tuple(normalized.split("/"))
    if any(part in ("", ".", "..") or re.search(r'[<>:"|?*\x00-\x1f]', part) for part in parts):
        raise ModInventoryError("Mod folder contains an unsafe path segment.")
    if len(normalized) > MAX_RELATIVE_PATH:
        raise ModInventoryError("Mod folder path is too long.")
    return parts


def _is_reparse_point(info: os.stat_result) -> bool:
    attributes = getattr(info, "st_file_attributes", 0)
    return bool(attributes & _REPARSE_POINT)


def _selected_game_root(value: str) -> Path:
    selected = Path(value).expanduser()
    try:
        if selected.is_symlink():
            raise ModInventoryError("Selected game folder cannot be a symbolic link.")
        resolved = selected.resolve(strict=True)
        if selected.absolute() != resolved:
            raise ModInventoryError("Selected game folder cannot traverse a symbolic-link path.")
        info = resolved.stat()
    except OSError as exc:
        raise ModInventoryError("Selected game folder is not accessible.") from exc
    if not stat.S_ISDIR(info.st_mode) or _is_reparse_point(info):
        raise ModInventoryError("Selected game folder must be a normal directory.")
    return resolved


def scan_mod_inventory(
    game_root: str | os.PathLike[str],
    mod_directory: str = "Mods",
    *,
    max_files: int = MAX_FILES,
    max_entries: int = MAX_ENTRIES,
    max_directory_depth: int = MAX_DIRECTORY_DEPTH,
    max_total_bytes: int = MAX_TOTAL_BYTES,
    max_file_bytes: int = MAX_FILE_BYTES,
) -> ModInventory:
    """Return a bounded list of regular files under one explicitly selected mod folder."""
    if (
        not isinstance(max_files, int) or isinstance(max_files, bool) or max_files < 1
        or not isinstance(max_entries, int) or isinstance(max_entries, bool) or max_entries < 1
        or not isinstance(max_directory_depth, int) or isinstance(max_directory_depth, bool) or max_directory_depth < 0
        or not isinstance(max_total_bytes, int) or isinstance(max_total_bytes, bool) or max_total_bytes < 0
        or not isinstance(max_file_bytes, int) or isinstance(max_file_bytes, bool) or max_file_bytes < 0
    ):
        raise ModInventoryError("Inventory limits are invalid.")

    root = _selected_game_root(os.fspath(game_root))
    parts = _safe_relative_parts(mod_directory)
    mod_root = root
    for part in parts:
        mod_root = mod_root / part
        try:
            info = mod_root.lstat()
        except OSError as exc:
            raise ModInventoryError("Selected mod folder does not exist or cannot be accessed.") from exc
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("Mod folder path contains a link or non-directory component.")

    files: list[InventoryEntry] = []
    total_bytes = 0
    visited_entries = 0

    def walk(directory: Path, depth: int) -> None:
        nonlocal total_bytes, visited_entries
        try:
            with os.scandir(directory) as iterator:
                for item in iterator:
                    # Enforce the global bound as each entry is discovered. Do not
                    # materialize or sort an untrusted directory before checking it.
                    visited_entries += 1
                    if visited_entries > max_entries:
                        raise ModInventoryError("Mod folder contains too many files and directories.")
                    if not item.name or item.name in (".", "..") or any(ord(char) < 32 for char in item.name):
                        raise ModInventoryError("A mod entry has an unsafe name.")
                    try:
                        info = item.stat(follow_symlinks=False)
                    except OSError as exc:
                        raise ModInventoryError("A mod entry could not be inspected safely.") from exc
                    if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info):
                        raise ModInventoryError("Symbolic links and reparse points are not allowed in mod folders.")
                    child = Path(item.path)
                    if stat.S_ISDIR(info.st_mode):
                        if depth >= max_directory_depth:
                            raise ModInventoryError("Mod folder nesting exceeds the supported depth.")
                        walk(child, depth + 1)
                        continue
                    if not stat.S_ISREG(info.st_mode):
                        raise ModInventoryError("Non-regular files are not allowed in mod folders.")
                    relative = child.relative_to(root).as_posix()
                    if len(relative) > MAX_RELATIVE_PATH:
                        raise ModInventoryError("A mod file path exceeds the supported length.")
                    if info.st_size < 0 or info.st_size > max_file_bytes:
                        raise ModInventoryError("A mod file exceeds the per-file size limit.")
                    if len(files) >= max_files:
                        raise ModInventoryError("Mod folder contains too many files.")
                    total_bytes += info.st_size
                    if total_bytes > max_total_bytes:
                        raise ModInventoryError("Mod folder exceeds the total inventory size limit.")
                    files.append(InventoryEntry(path=relative, size_bytes=info.st_size))
        except OSError as exc:
            raise ModInventoryError("A mod folder could not be read.") from exc

    walk(mod_root, 0)
    files.sort(key=lambda entry: entry.path.casefold())
    return ModInventory(
        schema_version=1,
        files=tuple(files),
        file_count=len(files),
        total_bytes=total_bytes,
    )



MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024
MAX_ARCHIVE_COMPRESSION_RATIO = 1000


@dataclass(frozen=True)
class PlannedInstallFile:
    path: str
    size_bytes: int
    operation: str
    backup_required: bool


@dataclass(frozen=True)
class ModInstallPreview:
    schema_version: int
    game_id: str
    status: str
    reason: str | None
    mod_folders: tuple[str, ...]
    files: tuple[PlannedInstallFile, ...]
    ignored_entries: tuple[str, ...]
    conflicts: tuple[str, ...]
    file_count: int
    total_bytes: int
    overwrite_count: int
    approval_required: bool


def _safe_archive_entry_path(raw_path: str, is_directory: bool) -> tuple[str, ...]:
    if not isinstance(raw_path, str) or not raw_path or "\x00" in raw_path:
        raise ModInventoryError("Archive contains an empty or invalid path.")
    normalized = raw_path.replace("\\", "/")
    directory = is_directory or normalized.endswith("/")
    normalized = normalized.rstrip("/")
    if (
        not normalized
        or normalized.startswith("/")
        or normalized.startswith("//")
        or re.match(r"^[A-Za-z]:", normalized)
        or ":" in normalized
        or len(normalized) > MAX_RELATIVE_PATH
    ):
        raise ModInventoryError("Archive contains an absolute, drive-qualified, or overlong path.")
    parts = tuple(normalized.split("/"))
    for part in parts:
        if (
            not part
            or part in (".", "..")
            or re.search(r'[<>:"|?*\x00-\x1f]', part)
            or re.match(r"^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$", part, re.IGNORECASE)
        ):
            raise ModInventoryError("Archive contains an unsafe path segment.")
    if directory and normalized.count("/") >= MAX_DIRECTORY_DEPTH + 1:
        raise ModInventoryError("Archive directory nesting exceeds the supported depth.")
    return parts


def _archive_regular_file(archive_path: str | os.PathLike[str]) -> Path:
    selected = Path(archive_path).expanduser()
    try:
        if selected.is_symlink():
            raise ModInventoryError("Selected archive cannot be a symbolic link.")
        resolved = selected.resolve(strict=True)
        if selected.absolute() != resolved:
            raise ModInventoryError("Selected archive path cannot traverse a symbolic-link path.")
        info = resolved.stat()
    except OSError as exc:
        raise ModInventoryError("Selected archive is not accessible.") from exc
    if not stat.S_ISREG(info.st_mode) or _is_reparse_point(info):
        raise ModInventoryError("Selected archive must be a regular file.")
    if info.st_size <= 0 or info.st_size > MAX_ARCHIVE_BYTES:
        raise ModInventoryError("Archive file is empty or exceeds the 1 GiB limit.")
    if resolved.suffix.casefold() != ".zip":
        raise ModInventoryError("The first installer preview supports ZIP archives only.")
    return resolved


def _existing_mod_files(game_root: Path, mod_directory: str) -> tuple[str, ...]:
    parts = _safe_relative_parts(mod_directory)
    if len(parts) != 1 or parts[0].casefold() != "mods":
        raise ModInventoryError("7 Days to Die installs are restricted to the game-root Mods folder.")
    current = game_root
    for part in parts:
        current = current / part
        try:
            info = current.lstat()
        except FileNotFoundError:
            return ()
        except OSError as exc:
            raise ModInventoryError("The selected Mods folder could not be inspected.") from exc
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("The Mods destination must be a normal directory, not a link or file.")
    inventory = scan_mod_inventory(game_root, mod_directory)
    return tuple(entry.path for entry in inventory.files)


def create_mod_archive_preview(
    archive_path: str | os.PathLike[str],
    game_root: str | os.PathLike[str],
    mod_directory: str = "Mods",
    *,
    overwrite_existing: bool = False,
) -> ModInstallPreview:
    """Inspect one ZIP and return a dry-run plan; this function never extracts or writes files."""
    if not isinstance(overwrite_existing, bool):
        raise ModInventoryError("Overwrite choice is invalid.")
    root = _selected_game_root(os.fspath(game_root))
    existing_files = _existing_mod_files(root, mod_directory)
    archive = _archive_regular_file(archive_path)

    try:
        with zipfile.ZipFile(archive, "r") as bundle:
            infos = bundle.infolist()
            if not infos or len(infos) > MAX_FILES:
                raise ModInventoryError("Archive is empty or contains too many entries.")
            records: list[tuple[tuple[str, ...], bool, int]] = []
            seen: set[str] = set()
            total_expanded = 0
            for info in infos:
                is_directory = info.is_dir()
                parts = _safe_archive_entry_path(info.filename, is_directory)
                mode = (info.external_attr >> 16) & 0xFFFF
                file_type = stat.S_IFMT(mode)
                if file_type == stat.S_IFLNK:
                    raise ModInventoryError("Symbolic links are not allowed in mod archives.")
                if file_type not in (0, stat.S_IFREG, stat.S_IFDIR):
                    raise ModInventoryError("Archive contains a special file type.")
                if info.flag_bits & 0x1:
                    raise ModInventoryError("Encrypted ZIP entries are not supported.")
                if not isinstance(info.file_size, int) or info.file_size < 0:
                    raise ModInventoryError("Archive contains an invalid expanded file size.")
                if is_directory:
                    if info.file_size != 0:
                        raise ModInventoryError("Archive directory entries must be empty.")
                else:
                    if info.file_size > MAX_FILE_BYTES:
                        raise ModInventoryError("An archive file exceeds the 512 MiB limit.")
                    total_expanded += info.file_size
                    if total_expanded > MAX_TOTAL_BYTES:
                        raise ModInventoryError("Archive exceeds the 2 GiB expanded-size limit.")
                    if info.compress_size == 0 and info.file_size > 0:
                        raise ModInventoryError("Archive contains an invalid compressed-size entry.")
                    if info.compress_size > 0 and info.file_size / info.compress_size > MAX_ARCHIVE_COMPRESSION_RATIO:
                        raise ModInventoryError("Archive contains a suspicious compression ratio.")
                key = "/".join(parts).casefold()
                if key in seen:
                    raise ModInventoryError("Archive contains duplicate case-insensitive paths.")
                seen.add(key)
                records.append((parts, is_directory, info.file_size))

            file_keys = {"/".join(parts).casefold() for parts, is_dir, _ in records if not is_dir}
            for parts, _, _ in records:
                segments = [part.casefold() for part in parts]
                for index in range(1, len(segments)):
                    if "/".join(segments[:index]) in file_keys:
                        raise ModInventoryError("Archive contains a file/directory path conflict.")

            mod_info_parents = [
                parts[:-1]
                for parts, is_directory, _ in records
                if not is_directory and parts[-1].casefold() == "modinfo.xml"
            ]
            if not mod_info_parents:
                raise ModInventoryError("No ModInfo.xml was found. Each 7 Days to Die mod needs its own folder containing ModInfo.xml.")

            # Strip only common archive wrapper folders, keeping the final
            # parent folder that actually contains ModInfo.xml as the mod folder.
            common_prefix: list[str] = []
            max_strip = min(len(parent) for parent in mod_info_parents) - 1
            for index in range(max(0, max_strip)):
                candidate = mod_info_parents[0][index]
                if all(parent[index].casefold() == candidate.casefold() for parent in mod_info_parents):
                    common_prefix.append(candidate)
                else:
                    break
            prefix_length = len(common_prefix)
            mod_roots: dict[str, str] = {}
            for parent in mod_info_parents:
                remaining = parent[prefix_length:]
                if len(remaining) != 1:
                    raise ModInventoryError("Each ModInfo.xml must be at the root of its mod folder; archive layout is ambiguous.")
                mod_roots[remaining[0].casefold()] = remaining[0]
            if not mod_roots:
                raise ModInventoryError("The archive does not contain a valid mod folder.")

            planned: list[PlannedInstallFile] = []
            ignored: list[str] = []
            for parts, is_directory, size_bytes in records:
                if prefix_length:
                    if len(parts) < prefix_length or any(
                        parts[index].casefold() != common_prefix[index].casefold()
                        for index in range(prefix_length)
                    ):
                        ignored.append("/".join(parts))
                        continue
                    relative = parts[prefix_length:]
                else:
                    relative = parts
                if not relative:
                    continue
                root_name = mod_roots.get(relative[0].casefold())
                if root_name is None:
                    ignored.append("/".join(parts))
                    continue
                if is_directory:
                    continue
                if len(relative) < 2:
                    raise ModInventoryError("A mod file must be inside its ModInfo.xml folder.")
                destination = "/".join(("Mods", root_name, *relative[1:]))
                planned.append(PlannedInstallFile(
                    path=destination,
                    size_bytes=size_bytes,
                    operation="create",
                    backup_required=False,
                ))

            if not planned:
                raise ModInventoryError("No files were found inside the detected mod folders.")
            planned.sort(key=lambda item: item.path.casefold())

            existing_by_key = {path.casefold(): path for path in existing_files}
            structural_conflicts: set[str] = set()
            exact_conflicts: set[str] = set()
            resolved_plan: list[PlannedInstallFile] = []
            for item in planned:
                key = item.path.casefold()
                existing_path = existing_by_key.get(key)
                if existing_path is not None:
                    exact_conflicts.add(existing_path + " ↔ " + item.path)
                    resolved_plan.append(PlannedInstallFile(
                        path=item.path,
                        size_bytes=item.size_bytes,
                        operation="replace",
                        backup_required=True,
                    ))
                    continue
                for existing_path in existing_files:
                    existing_key = existing_path.casefold()
                    if key.startswith(existing_key + "/") or existing_key.startswith(key + "/"):
                        structural_conflicts.add(existing_path + " ↔ " + item.path)
                resolved_plan.append(item)

            conflicts = tuple(sorted(structural_conflicts | (exact_conflicts if not overwrite_existing else set())))
            if structural_conflicts:
                status, reason = "blocked", "path_conflict"
            elif exact_conflicts and not overwrite_existing:
                status, reason = "blocked", "existing_file_conflict"
            else:
                status, reason = "ready", None

            return ModInstallPreview(
                schema_version=1,
                game_id="7-days-to-die",
                status=status,
                reason=reason,
                mod_folders=tuple("Mods/" + name for name in sorted(mod_roots.values(), key=str.casefold)),
                files=tuple(resolved_plan),
                ignored_entries=tuple(sorted(ignored, key=str.casefold)),
                conflicts=conflicts,
                file_count=len(resolved_plan),
                total_bytes=sum(item.size_bytes for item in resolved_plan),
                overwrite_count=len(exact_conflicts),
                approval_required=True,
            )
    except ModInventoryError:
        raise
    except (OSError, zipfile.BadZipFile, zipfile.LargeZipFile, RuntimeError, ValueError) as exc:
        raise ModInventoryError("The selected ZIP archive could not be inspected safely.") from exc

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Safe, read-only Game Mod Manager tools for a selected game folder.")
    commands = parser.add_subparsers(dest="command", required=True)
    inventory = commands.add_parser("inventory", help="List bounded mod-file metadata without changing files.")
    inventory.add_argument("--game-root", required=True, help="Exact game installation folder selected by you.")
    inventory.add_argument("--mod-dir", default="Mods", help="Relative mod folder inside the selected game folder.")
    preview = commands.add_parser("plan", help="Preview a 7 Days to Die ZIP install without extracting or writing files.")
    preview.add_argument("--game-root", required=True, help="Exact game installation folder selected by you.")
    preview.add_argument("--archive", required=True, help="ZIP archive selected by you.")
    preview.add_argument("--mod-dir", default="Mods", help="Must be the game-root Mods folder.")
    preview.add_argument(
        "--overwrite-existing",
        action="store_true",
        help="Preview replacements and mark every overwritten file as requiring a backup.",
    )
    args = parser.parse_args(argv)
    try:
        if args.command == "inventory":
            result = scan_mod_inventory(args.game_root, args.mod_dir)
        else:
            result = create_mod_archive_preview(
                args.archive,
                args.game_root,
                args.mod_dir,
                overwrite_existing=args.overwrite_existing,
            )
    except ModInventoryError as exc:
        print(json.dumps({"error": str(exc)}, separators=(",", ":")), file=sys.stderr)
        return 2
    print(json.dumps(asdict(result), indent=2))
    if args.command == "plan" and result.status == "blocked":
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
