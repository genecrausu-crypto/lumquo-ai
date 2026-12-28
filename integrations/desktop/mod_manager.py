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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Read-only inventory of a selected game's mod folder.")
    commands = parser.add_subparsers(dest="command", required=True)
    inventory = commands.add_parser("inventory", help="List bounded mod-file metadata without changing files.")
    inventory.add_argument("--game-root", required=True, help="Exact game installation folder selected by you.")
    inventory.add_argument("--mod-dir", default="Mods", help="Relative mod folder inside the selected game folder.")
    args = parser.parse_args(argv)
    try:
        result = scan_mod_inventory(args.game_root, args.mod_dir)
    except ModInventoryError as exc:
        print(json.dumps({"error": str(exc)}, separators=(",", ":")), file=sys.stderr)
        return 2
    print(json.dumps(asdict(result), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
