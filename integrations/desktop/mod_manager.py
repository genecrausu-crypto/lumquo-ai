#!/usr/bin/env python3
"""Permission-scoped 7 Days to Die mod inventory and approved ZIP manager.

Discovery, inventory, archive preview and metadata inspection are read-only.
Archive installation and uninstall require separate explicit approvals. This
module never downloads mods, executes mod code, launches the game, or sends
game paths or ZIP contents to a cloud API.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import tempfile
import zipfile
import uuid
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any, BinaryIO, Iterator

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


def _is_unsafe_windows_segment(part: str) -> bool:
    if part.endswith((".", " ")):
        return True
    device_stem = part.split(".", 1)[0].rstrip(" .").casefold()
    reserved = {"con", "prn", "aux", "nul", "conin$", "conout$"}
    return device_stem in reserved or re.fullmatch(r"(?:com|lpt)[1-9¹²³]", device_stem) is not None


def _safe_relative_parts(value: str) -> tuple[str, ...]:
    if not isinstance(value, str) or not value or "\x00" in value:
        raise ModInventoryError("Mod folder must be a non-empty relative path.")
    normalized = value.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized) or ":" in normalized:
        raise ModInventoryError("Absolute paths and drive-qualified mod folders are not allowed.")
    parts = tuple(normalized.split("/"))
    if any(
        part in ("", ".", "..")
        or re.search(r'[<>:"|?*\x00-\x1f]', part)
        or _is_unsafe_windows_segment(part)
        for part in parts
    ):
        raise ModInventoryError("Mod folder contains an unsafe path segment.")
    if len(normalized) > MAX_RELATIVE_PATH:
        raise ModInventoryError("Mod folder path is too long.")
    return parts


def _is_reparse_point(info: os.stat_result) -> bool:
    attributes = getattr(info, "st_file_attributes", 0)
    return bool(attributes & _REPARSE_POINT)


def _resolve_path_rejecting_reparse_components(
    path: Path,
    *,
    strict: bool = True,
) -> Path:
    """Resolve a path while rejecting symlink/reparse components but allowing Windows 8.3 aliases."""
    absolute = Path(os.path.abspath(os.fspath(path.expanduser())))
    if not absolute.anchor:
        raise OSError("Path is not absolute.")

    def inspect_existing(candidate: Path) -> tuple[Path, tuple[str, ...]]:
        current = Path(candidate.anchor)
        root_info = current.lstat()
        if stat.S_ISLNK(root_info.st_mode) or _is_reparse_point(root_info):
            raise OSError("Path contains a symbolic-link or reparse-point component.")

        components = candidate.parts[1:]
        for index, component in enumerate(components):
            current = current / component
            try:
                info = current.lstat()
            except FileNotFoundError:
                return current.parent, components[index:]
            if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info):
                raise OSError("Path contains a symbolic-link or reparse-point component.")
            if index < len(components) - 1 and not stat.S_ISDIR(info.st_mode):
                raise NotADirectoryError(os.fspath(current))
        return current, ()

    existing_prefix, missing_parts = inspect_existing(absolute)
    if strict and missing_parts:
        raise FileNotFoundError(os.fspath(absolute))

    resolved_prefix = existing_prefix.resolve(strict=True)
    # Re-check both spellings after resolution. Windows 8.3 short names may
    # resolve to long names; accept them only when both identify the same object.
    rechecked_prefix, rechecked_missing = inspect_existing(existing_prefix)
    if rechecked_missing or rechecked_prefix != existing_prefix:
        raise OSError("Path changed while its existing components were being checked.")
    resolved_check, resolved_missing = inspect_existing(resolved_prefix)
    if resolved_missing or resolved_check != resolved_prefix:
        raise OSError("Resolved path changed while its components were being checked.")
    if not os.path.samestat(existing_prefix.stat(), resolved_prefix.stat()):
        raise OSError("Path resolution changed the selected filesystem object.")

    resolved = resolved_prefix.joinpath(*missing_parts)
    if strict and missing_parts:
        raise FileNotFoundError(os.fspath(absolute))
    return resolved





STEAM_APP_ID_7DTD = "251570"


@dataclass(frozen=True)
class SteamGameInstall:
    id: str
    installation_id: str
    name: str
    path: str
    mods_directory_exists: bool
    steam_library: str


def _steam_root_candidates() -> list[Path]:
    candidates: list[Path] = []
    for variable in ("PROGRAMFILES(X86)", "PROGRAMFILES"):
        value = os.environ.get(variable)
        if value:
            candidates.append(Path(value) / "Steam")
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        candidates.append(Path(local_app_data) / "Steam")
    candidates.extend([
        Path("C:/Program Files (x86)/Steam"),
        Path("C:/Program Files/Steam"),
        Path.home() / "AppData/Local/Steam",
        Path.home() / ".steam/steam",
        Path.home() / ".local/share/Steam",
        Path("/Applications/Steam.app/Contents/MacOS"),
    ])
    unique: dict[str, Path] = {}
    for candidate in candidates:
        try:
            key = os.path.normcase(str(candidate.expanduser().absolute()))
        except OSError:
            continue
        unique.setdefault(key, candidate.expanduser())
    return list(unique.values())


def _read_bounded_regular_text(path: Path, *, max_bytes: int) -> str:
    """Read bounded UTF-8 metadata through a checked descriptor and safe path chain."""
    with _open_checked_regular_file(path, max_bytes=max_bytes) as (source, _):
        contents = source.read(max_bytes + 1)
    if len(contents) > max_bytes:
        raise OSError("Steam metadata file exceeds its read limit.")
    return contents.decode("utf-8", errors="strict")


def _steam_library_paths(steam_root: Path) -> list[Path]:
    libraries = [steam_root]
    vdf = steam_root / "steamapps" / "libraryfolders.vdf"
    try:
        safe_vdf = _resolve_path_rejecting_reparse_components(vdf)
        source = _read_bounded_regular_text(safe_vdf, max_bytes=1024 * 1024)
    except (OSError, UnicodeError):
        return libraries
    for raw_path in re.findall(r'"path"\s+"((?:[^"\\]|\\.)*)"', source, flags=re.IGNORECASE):
        value = raw_path.replace("\\\\", "\\").replace('\\"', '"')
        if not value or "\x00" in value:
            continue
        candidate = Path(value).expanduser()
        if len(libraries) >= 20:
            break
        if not any(os.path.normcase(str(candidate)) == os.path.normcase(str(existing)) for existing in libraries):
            libraries.append(candidate)
    return libraries


def discover_7dtd_installations(
    steam_roots: list[str | os.PathLike[str]] | None = None,
) -> tuple[SteamGameInstall, ...]:
    """Find only Steam-registered 7 Days to Die installs; never search arbitrary disks."""
    roots = [Path(item).expanduser() for item in steam_roots] if steam_roots is not None else _steam_root_candidates()
    libraries: dict[str, Path] = {}
    for steam_root in roots[:20]:
        try:
            resolved_root = _resolve_path_rejecting_reparse_components(steam_root)
            info = resolved_root.stat()
            if not stat.S_ISDIR(info.st_mode):
                continue
        except OSError:
            continue
        for library in _steam_library_paths(resolved_root):
            try:
                library_resolved = _resolve_path_rejecting_reparse_components(library)
                library_info = library_resolved.stat()
            except OSError:
                continue
            if not stat.S_ISDIR(library_info.st_mode) or _is_reparse_point(library_info):
                continue
            libraries.setdefault(os.path.normcase(str(library_resolved)), library_resolved)

    found: dict[str, SteamGameInstall] = {}
    for library in libraries.values():
        manifest = library / "steamapps" / f"appmanifest_{STEAM_APP_ID_7DTD}.acf"
        try:
            safe_manifest = _resolve_path_rejecting_reparse_components(manifest)
            contents = _read_bounded_regular_text(safe_manifest, max_bytes=256 * 1024)
        except (OSError, UnicodeError):
            continue
        app_id = re.search(r'"appid"\s+"([0-9]+)"', contents, flags=re.IGNORECASE)
        install_dir = re.search(r'"installdir"\s+"([^"\\]+)"', contents, flags=re.IGNORECASE)
        if not app_id or app_id.group(1) != STEAM_APP_ID_7DTD or not install_dir:
            continue
        folder_name = install_dir.group(1)
        try:
            folder_parts = _safe_relative_parts(folder_name)
        except ModInventoryError:
            continue
        if len(folder_parts) != 1:
            continue
        folder_name = folder_parts[0]
        common = library / "steamapps" / "common"
        selected = common / folder_name
        try:
            common_resolved = _resolve_path_rejecting_reparse_components(common)
            selected_resolved = _resolve_path_rejecting_reparse_components(selected)
            info = selected_resolved.stat()
            if common_resolved not in selected_resolved.parents or not stat.S_ISDIR(info.st_mode):
                continue
        except OSError:
            continue
        mods = selected_resolved / "Mods"
        try:
            mods_info = mods.lstat()
            mods_exists = stat.S_ISDIR(mods_info.st_mode) and not stat.S_ISLNK(mods_info.st_mode) and not _is_reparse_point(mods_info)
        except OSError:
            mods_exists = False
        key = os.path.normcase(str(selected_resolved))
        found[key] = SteamGameInstall(
            id="7-days-to-die",
            installation_id="7dtd-" + hashlib.sha256(key.encode("utf-8")).hexdigest()[:16],
            name="7 Days to Die",
            path=str(selected_resolved),
            mods_directory_exists=mods_exists,
            steam_library=str(library),
        )
    return tuple(sorted(found.values(), key=lambda item: os.path.normcase(item.path)))



def _selected_game_root(value: str) -> Path:
    selected = Path(value).expanduser()
    try:
        resolved = _resolve_path_rejecting_reparse_components(selected)
        info = resolved.stat()
    except OSError as exc:
        raise ModInventoryError(
            "Selected game folder is not accessible or traverses a symbolic-link/reparse-point path."
        ) from exc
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


MAX_MOD_METADATA_BYTES = 128 * 1024
MAX_INSPECTED_MODS = 200


def _unknown_mod_metadata(folder: str, warning: str) -> dict[str, Any]:
    return {
        "folder": folder,
        "name": folder,
        "display_name": None,
        "author": None,
        "version": None,
        "description": None,
        "dependencies": [],
        "metadata_status": "unknown",
        "warnings": [warning],
    }


def _parse_modinfo_xml_bytes(raw: bytes, folder: str) -> dict[str, Any]:
    """Parse bounded, untrusted ModInfo XML into display-only metadata."""
    if len(raw) > MAX_MOD_METADATA_BYTES:
        return _unknown_mod_metadata(folder, "ModInfo.xml exceeds the metadata inspection size limit.")

    try:
        xml_text = raw.decode("utf-8-sig", errors="strict")
        upper = xml_text.upper()
        if "<!DOCTYPE" in upper or "<!ENTITY" in upper:
            raise ModInventoryError("XML document types and entity declarations are not accepted.")
        root_element = ET.fromstring(xml_text)
        fields: dict[str, str] = {}
        dependencies: list[dict[str, str | None]] = []
        for element in root_element.iter():
            tag = element.tag.rsplit("}", 1)[-1].casefold() if isinstance(element.tag, str) else ""
            value = element.attrib.get("value") or element.attrib.get("Value")
            if tag in {"name", "displayname", "author", "version", "description"} and value:
                fields.setdefault(tag, value[:2000])
            if tag == "dependency":
                dependency_name = element.attrib.get("name") or element.attrib.get("Name")
                dependency_version = element.attrib.get("version") or element.attrib.get("Version")
                if dependency_name:
                    dependencies.append({
                        "name": dependency_name[:200],
                        "version": dependency_version[:100] if dependency_version else None,
                    })
                    if len(dependencies) > 100:
                        raise ModInventoryError("A mod declares too many dependencies.")

        record: dict[str, Any] = {
            "folder": folder,
            "name": fields.get("name") or fields.get("displayname") or folder,
            "display_name": fields.get("displayname"),
            "author": fields.get("author"),
            "version": fields.get("version"),
            "description": fields.get("description"),
            "dependencies": dependencies,
            "metadata_status": "read",
            "warnings": [],
        }
        if not fields.get("version"):
            record["warnings"].append("Version is not declared in ModInfo.xml.")
        if not dependencies:
            record["warnings"].append(
                "No dependency declarations were found; this does not prove the mod has no requirements."
            )
        return record
    except (ET.ParseError, UnicodeError):
        return _unknown_mod_metadata(folder, "ModInfo.xml is not valid UTF-8 XML.")
    except ModInventoryError as exc:
        return _unknown_mod_metadata(folder, str(exc))


def inspect_installed_mods(
    game_root: str | os.PathLike[str],
    mod_directory: str = "Mods",
    *,
    max_mods: int = MAX_INSPECTED_MODS,
    max_metadata_bytes: int = MAX_MOD_METADATA_BYTES,
) -> dict[str, Any]:
    """Read bounded ModInfo.xml metadata from the selected local Mods folder.

    This is read-only. It never imports mod code, follows links, contacts a
    network service, or treats metadata as proof of game-version compatibility.
    """
    if (
        not isinstance(max_mods, int) or isinstance(max_mods, bool) or not 1 <= max_mods <= MAX_INSPECTED_MODS
        or not isinstance(max_metadata_bytes, int) or isinstance(max_metadata_bytes, bool)
        or not 1 <= max_metadata_bytes <= MAX_MOD_METADATA_BYTES
    ):
        raise ModInventoryError("Mod metadata inspection limits are invalid.")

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

    inventory = scan_mod_inventory(root, mod_directory)
    candidates: dict[str, str] = {}
    for entry in inventory.files:
        path_parts = entry.path.split("/")
        if path_parts[-1].casefold() != "modinfo.xml":
            continue
        relative_parts = path_parts[len(parts):]
        if len(relative_parts) == 2:
            candidates.setdefault(relative_parts[0].casefold(), relative_parts[0])

    if len(candidates) > max_mods:
        raise ModInventoryError("Mods folder contains too many mod metadata files to inspect.")

    def read_metadata(mod_name: str) -> bytes:
        folder = mod_root / mod_name
        try:
            folder_info = folder.lstat()
            if stat.S_ISLNK(folder_info.st_mode) or _is_reparse_point(folder_info) or not stat.S_ISDIR(folder_info.st_mode):
                raise ModInventoryError("A mod folder changed or became unsafe during inspection.")
            metadata_path = next(
                (folder / item.name for item in folder.iterdir() if item.name.casefold() == "modinfo.xml"),
                folder / "ModInfo.xml",
            )
            metadata_path = _resolve_path_rejecting_reparse_components(metadata_path)
            info = metadata_path.lstat()
            if not stat.S_ISREG(info.st_mode):
                raise ModInventoryError("A mod metadata file is not a regular file.")
            if info.st_size < 0 or info.st_size > max_metadata_bytes:
                raise ModInventoryError("A mod metadata file exceeds the inspection size limit.")
            try:
                with _open_checked_regular_file(metadata_path, max_bytes=max_metadata_bytes) as (source, _):
                    contents = source.read(max_metadata_bytes + 1)
            except OSError as exc:
                raise ModInventoryError("A mod metadata file changed or became unsafe during inspection.") from exc
            if len(contents) > max_metadata_bytes:
                raise ModInventoryError("A mod metadata file exceeds the inspection size limit.")
            return contents
        except ModInventoryError:
            raise
        except OSError as exc:
            raise ModInventoryError("A mod metadata file could not be read safely.") from exc

    mods: list[dict[str, Any]] = []
    for mod_name in sorted(candidates.values(), key=str.casefold):
        record: dict[str, Any] = {
            "folder": mod_name, "name": mod_name, "display_name": None,
            "author": None, "version": None, "description": None,
            "dependencies": [], "metadata_status": "unknown", "warnings": [],
        }
        try:
            record = _parse_modinfo_xml_bytes(read_metadata(mod_name), mod_name)
        except ModInventoryError as exc:
            record["warnings"].append(str(exc))
        mods.append(record)

    return {"schema_version": 1, "mods": mods, "mod_count": len(mods)}



MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024
MAX_ARCHIVE_COMPRESSION_RATIO = 1000
MAX_MANAGED_INSTALL_HISTORY_ENTRIES = 1000


@dataclass(frozen=True)
class PlannedInstallFile:
    path: str
    archive_path: str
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
    archive_mods: tuple[dict[str, Any], ...] = ()
    archive_mod_metadata_truncated: bool = False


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
            or _is_unsafe_windows_segment(part)
        ):
            raise ModInventoryError("Archive contains an unsafe path segment.")
    if len(parts) - 1 > MAX_DIRECTORY_DEPTH:
        raise ModInventoryError("Archive entry nesting exceeds the supported depth.")
    return parts


@contextmanager
def _open_checked_regular_file(
    path: Path,
    *,
    max_bytes: int | None = None,
) -> Iterator[tuple[BinaryIO, os.stat_result]]:
    """Open one bounded regular file, verify its parent chain and bind reads to its identity."""
    safe_path = _resolve_path_rejecting_reparse_components(path)
    info = safe_path.lstat()
    if (
        stat.S_ISLNK(info.st_mode)
        or _is_reparse_point(info)
        or not stat.S_ISREG(info.st_mode)
        or info.st_size < 0
        or (max_bytes is not None and info.st_size > max_bytes)
    ):
        raise OSError("Selected file is not a bounded regular file.")

    flags = (
        os.O_RDONLY
        | getattr(os, "O_BINARY", 0)
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
    )
    descriptor = os.open(safe_path, flags)
    try:
        opened = os.fstat(descriptor)
        if (
            not stat.S_ISREG(opened.st_mode)
            or _is_reparse_point(opened)
            or not os.path.samestat(info, opened)
            or opened.st_size < 0
            or (max_bytes is not None and opened.st_size > max_bytes)
        ):
            raise OSError("Selected file changed or became unsafe while opening.")
        try:
            rechecked_path = _resolve_path_rejecting_reparse_components(safe_path)
            rechecked_info = rechecked_path.stat()
        except OSError as exc:
            raise OSError("Selected file parent path changed or became unsafe while opening.") from exc
        if not os.path.samestat(opened, rechecked_info):
            raise OSError("Selected file parent path changed while opening.")

        source = os.fdopen(descriptor, "rb")
        descriptor = -1
        with source:
            yield source, opened
    finally:
        if descriptor >= 0:
            os.close(descriptor)


def _copy_checked_regular_file(
    source_path: Path,
    target_path: Path,
    *,
    max_bytes: int = MAX_FILE_BYTES,
) -> None:
    """Copy from one checked source descriptor into a new, checked regular file."""
    target = Path(target_path)
    target_parent = _resolve_path_rejecting_reparse_components(target.parent)
    parent_identity = target_parent.stat()
    flags = (
        os.O_WRONLY
        | os.O_CREAT
        | os.O_EXCL
        | getattr(os, "O_BINARY", 0)
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
    )
    destination_descriptor: int | None = None
    destination_identity: os.stat_result | None = None
    try:
        with _open_checked_regular_file(Path(source_path), max_bytes=max_bytes) as (source, source_info):
            destination_descriptor = os.open(target, flags, 0o600)
            destination_identity = os.fstat(destination_descriptor)
            if (
                not stat.S_ISREG(destination_identity.st_mode)
                or _is_reparse_point(destination_identity)
            ):
                raise OSError("Copy destination is not a new regular file.")

            checked_parent = _resolve_path_rejecting_reparse_components(target.parent)
            checked_target = _resolve_path_rejecting_reparse_components(target)
            if (
                not os.path.samestat(parent_identity, checked_parent.stat())
                or not os.path.samestat(destination_identity, checked_target.stat())
            ):
                raise OSError("Copy destination path changed while it was being created.")

            copied = 0
            while True:
                chunk = source.read(1024 * 1024)
                if not chunk:
                    break
                copied += len(chunk)
                if copied > max_bytes or copied > source_info.st_size:
                    raise OSError("Copy source exceeded its validated size.")
                view = memoryview(chunk)
                while view:
                    written = os.write(destination_descriptor, view)
                    if written <= 0:
                        raise OSError("Copy destination stopped accepting data.")
                    view = view[written:]

            source_after = os.fstat(source.fileno())
            if (
                copied != source_info.st_size
                or not os.path.samestat(source_info, source_after)
                or source_after.st_size != source_info.st_size
            ):
                raise OSError("Copy source changed while it was being read.")

            os.fsync(destination_descriptor)
            checked_parent = _resolve_path_rejecting_reparse_components(target.parent)
            checked_target = _resolve_path_rejecting_reparse_components(target)
            if (
                not os.path.samestat(parent_identity, checked_parent.stat())
                or not os.path.samestat(destination_identity, checked_target.stat())
            ):
                raise OSError("Copy destination path changed while data was being written.")
    except BaseException:
        if destination_identity is not None:
            try:
                checked_parent = _resolve_path_rejecting_reparse_components(target.parent)
                if os.path.samestat(parent_identity, checked_parent.stat()):
                    current = target.lstat()
                    if (
                        stat.S_ISREG(current.st_mode)
                        and not _is_reparse_point(current)
                        and os.path.samestat(destination_identity, current)
                    ):
                        target.unlink()
            except OSError:
                pass
        raise
    finally:
        if destination_descriptor is not None:
            os.close(destination_descriptor)


def _archive_regular_file(archive_path: str | os.PathLike[str]) -> Path:
    selected = Path(archive_path).expanduser()
    try:
        resolved = _resolve_path_rejecting_reparse_components(selected)
        if resolved.suffix.casefold() != ".zip":
            raise ModInventoryError("The first installer preview supports ZIP archives only.")
        with _open_checked_regular_file(resolved, max_bytes=MAX_ARCHIVE_BYTES) as (_, info):
            if info.st_size <= 0:
                raise ModInventoryError("Archive file is empty or exceeds the 1 GiB limit.")
    except ModInventoryError:
        raise
    except OSError as exc:
        raise ModInventoryError("Selected archive is inaccessible or is not a bounded regular file.") from exc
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
        with _open_checked_regular_file(archive, max_bytes=MAX_ARCHIVE_BYTES) as (archive_source, _), zipfile.ZipFile(archive_source, "r") as bundle:
            infos = bundle.infolist()
            if not infos or len(infos) > MAX_FILES:
                raise ModInventoryError("Archive is empty or contains too many entries.")
            records: list[tuple[tuple[str, ...], bool, int, str]] = []
            seen: set[str] = set()
            total_expanded = 0
            for info in infos:
                mode = (info.external_attr >> 16) & 0xFFFF
                file_type = stat.S_IFMT(mode)
                is_directory = info.is_dir() or file_type == stat.S_IFDIR
                parts = _safe_archive_entry_path(info.filename, is_directory)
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
                records.append((parts, is_directory, info.file_size, info.filename))

            file_keys = {"/".join(parts).casefold() for parts, is_dir, _, _ in records if not is_dir}
            for parts, _, _, _ in records:
                segments = [part.casefold() for part in parts]
                for index in range(1, len(segments)):
                    if "/".join(segments[:index]) in file_keys:
                        raise ModInventoryError("Archive contains a file/directory path conflict.")

            mod_info_parents = [
                parts[:-1]
                for parts, is_directory, _, _ in records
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

            archive_info_by_path = {info.filename: info for info in infos}
            mod_info_archive_paths: dict[str, str] = {}
            for parts, is_directory, _, archive_entry_path in records:
                relative = parts[prefix_length:]
                if (
                    not is_directory
                    and len(relative) == 2
                    and relative[-1].casefold() == "modinfo.xml"
                ):
                    mod_info_archive_paths[relative[0].casefold()] = archive_entry_path

            ordered_mod_roots = sorted(mod_roots.values(), key=str.casefold)
            archive_mod_metadata_truncated = len(ordered_mod_roots) > MAX_INSPECTED_MODS
            archive_mods: list[dict[str, Any]] = []
            for folder in ordered_mod_roots[:MAX_INSPECTED_MODS]:
                entry_path = mod_info_archive_paths.get(folder.casefold())
                archive_info = archive_info_by_path.get(entry_path or "")
                if archive_info is None:
                    metadata = _unknown_mod_metadata(
                        folder,
                        "ModInfo.xml was not available for metadata inspection.",
                    )
                elif archive_info.file_size > MAX_MOD_METADATA_BYTES:
                    metadata = _unknown_mod_metadata(
                        folder,
                        "ModInfo.xml exceeds the metadata inspection size limit; the install preview remains available.",
                    )
                else:
                    with bundle.open(archive_info, "r") as metadata_source:
                        raw_metadata = metadata_source.read(MAX_MOD_METADATA_BYTES + 1)
                    if len(raw_metadata) > MAX_MOD_METADATA_BYTES:
                        metadata = _unknown_mod_metadata(
                            folder,
                            "ModInfo.xml exceeds the metadata inspection size limit; the install preview remains available.",
                        )
                    else:
                        metadata = _parse_modinfo_xml_bytes(raw_metadata, folder)
                archive_mods.append(metadata)

            planned: list[PlannedInstallFile] = []
            ignored: list[str] = []
            for parts, is_directory, size_bytes, archive_entry_path in records:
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
                    archive_path=archive_entry_path,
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
                        archive_path=item.archive_path,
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
                archive_mods=tuple(archive_mods),
                archive_mod_metadata_truncated=archive_mod_metadata_truncated,
            )
    except ModInventoryError:
        raise
    except (OSError, zipfile.BadZipFile, zipfile.LargeZipFile, RuntimeError, ValueError) as exc:
        raise ModInventoryError("The selected ZIP archive could not be inspected safely.") from exc


@dataclass(frozen=True)
class ModInstallResult:
    status: str
    install_id: str
    game_id: str
    installed_files: tuple[str, ...]
    installed_bytes: int
    backup_count: int
    restart_required: bool


def _default_state_directory() -> Path:
    if os.name == "nt":
        return Path.home() / "AppData" / "Local" / "Lumquo" / "GameModManager"
    return Path.home() / ".local" / "state" / "lumquo" / "game-mod-manager"


def _game_state_folder(game_root: Path, state_directory: str | os.PathLike[str] | None) -> Path:
    base = Path(state_directory).expanduser() if state_directory is not None else _default_state_directory()
    try:
        resolved = _resolve_path_rejecting_reparse_components(base, strict=False)
        if resolved.exists():
            info = resolved.lstat()
            if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
                raise ModInventoryError("The installer state folder contains a link or non-directory component.")
    except ModInventoryError:
        raise
    except OSError as exc:
        raise ModInventoryError("The installer state folder contains a link or non-directory component.") from exc
    if resolved == game_root or game_root in resolved.parents:
        raise ModInventoryError("Backups and install records must be stored outside the game folder.")
    game_key = hashlib.sha256(str(game_root).casefold().encode("utf-8")).hexdigest()[:20]
    return resolved / game_key


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with _open_checked_regular_file(path, max_bytes=MAX_ARCHIVE_BYTES) as (source, _):
        while True:
            chunk = source.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def _ensure_safe_directory_chain(path: Path) -> Path:
    """Create a directory path one component at a time, refusing links/reparse points."""
    absolute = path.absolute()
    parts = absolute.parts
    if not parts:
        raise ModInventoryError("The installer state folder path is invalid.")
    current = Path(parts[0])
    for part in parts[1:]:
        current = current / part
        try:
            current.mkdir()
        except FileExistsError:
            pass
        except OSError as exc:
            raise ModInventoryError("The installer state folder could not be created safely.") from exc
        try:
            info = current.lstat()
        except OSError as exc:
            raise ModInventoryError("The installer state folder could not be inspected safely.") from exc
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("The installer state folder contains a link or non-directory component.")
    return absolute


def _remove_install_state_folder_safely(install_folder: Path) -> None:
    """Remove only a real install directory beneath a fully checked state path."""
    try:
        absolute_parent = install_folder.parent.absolute()
        parts = absolute_parent.parts
        current = Path(parts[0])
        for part in parts[1:]:
            current = current / part
            info = current.lstat()
            if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
                return
        info = install_folder.lstat()
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            return
        shutil.rmtree(install_folder)
    except OSError:
        return


def _create_install_state_folders(state_game_folder: Path, install_id: str) -> tuple[Path, Path]:
    safe_state_folder = _ensure_safe_directory_chain(state_game_folder)
    installs_root = safe_state_folder / "installs"
    try:
        installs_root.mkdir()
    except FileExistsError:
        pass
    except OSError as exc:
        raise ModInventoryError("The installer records folder could not be created safely.") from exc
    for folder in (installs_root,):
        try:
            info = folder.lstat()
        except OSError as exc:
            raise ModInventoryError("The installer records folder could not be inspected safely.") from exc
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("The installer records folder contains a link or non-directory component.")

    install_folder = installs_root / install_id
    backup_folder = install_folder / "backups"
    created_install_folder = False
    try:
        install_folder.mkdir()
        created_install_folder = True
        info = install_folder.lstat()
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("The new install record folder is unsafe.")
        backup_folder.mkdir()
        info = backup_folder.lstat()
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("The new backup folder is unsafe.")
    except ModInventoryError:
        if created_install_folder:
            _remove_install_state_folder_safely(install_folder)
        raise
    except OSError as exc:
        if created_install_folder:
            _remove_install_state_folder_safely(install_folder)
        raise ModInventoryError("The new install record folders could not be created safely.") from exc
    return install_folder, backup_folder


def _write_json_atomically(path: Path, payload: dict[str, Any]) -> None:
    temporary = path.with_name(path.name + ".tmp-" + uuid.uuid4().hex)
    try:
        with temporary.open("x", encoding="utf-8", newline="\n") as output:
            json.dump(payload, output, ensure_ascii=False, indent=2)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            pass


def _ensure_install_destination(game_root: Path, relative_path: str) -> tuple[Path, list[Path]]:
    parts = _safe_relative_parts(relative_path)
    if len(parts) < 3 or parts[0].casefold() != "mods":
        raise ModInventoryError("Install destination is outside an allowed mod folder.")
    current = game_root
    created: list[Path] = []
    for part in parts[:-1]:
        candidate = current / part
        try:
            info = candidate.lstat()
        except FileNotFoundError:
            try:
                candidate.mkdir()
                created.append(candidate)
                info = candidate.lstat()
            except FileExistsError:
                info = candidate.lstat()
        except OSError as exc:
            raise ModInventoryError("A destination folder could not be inspected safely.") from exc
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("A destination path contains a link or non-directory component.")
        current = candidate
    return current / parts[-1], created


def _remove_empty_created_directories(directories: list[Path]) -> None:
    for directory in reversed(directories):
        try:
            directory.rmdir()
        except OSError:
            continue


def _rollback_installed_files(applied: list[tuple[Path, Path | None, str | None]]) -> list[str]:
    """Restore only verified backups; never overwrite a live file with tampered recovery data."""
    failures: list[str] = []
    for destination, backup, expected_backup_sha256 in reversed(applied):
        try:
            if backup is not None:
                backup_info = backup.lstat()
                if (
                    stat.S_ISLNK(backup_info.st_mode)
                    or _is_reparse_point(backup_info)
                    or not stat.S_ISREG(backup_info.st_mode)
                ):
                    raise OSError("Original-file backup is not a regular file.")
                if not expected_backup_sha256 or _sha256_file(backup) != expected_backup_sha256:
                    raise OSError("Original-file backup checksum mismatch.")
                temporary = destination.with_name("." + destination.name + ".lumquo-restore-" + uuid.uuid4().hex)
                try:
                    _copy_checked_regular_file(backup, temporary)
                    if _sha256_file(temporary) != expected_backup_sha256:
                        raise OSError("Temporary recovery copy checksum mismatch.")
                    os.replace(temporary, destination)
                    if _sha256_file(destination) != expected_backup_sha256:
                        raise OSError("Restored original-file checksum mismatch.")
                finally:
                    temporary.unlink(missing_ok=True)
            else:
                destination.unlink(missing_ok=True)
        except OSError:
            failures.append(destination.name)
    return failures


def _stage_archive_files(
    archive: Path,
    preview: ModInstallPreview,
    staging_root: Path,
) -> dict[str, str]:
    hashes: dict[str, str] = {}
    total_written = 0
    with _open_checked_regular_file(archive, max_bytes=MAX_ARCHIVE_BYTES) as (archive_source, _), zipfile.ZipFile(archive_source, "r") as bundle:
        infos = {item.filename: item for item in bundle.infolist()}
        for planned in preview.files:
            info = infos.get(planned.archive_path)
            if info is None or info.is_dir() or info.file_size != planned.size_bytes:
                raise ModInventoryError("The ZIP archive changed after its installation preview.")
            stage_file = staging_root.joinpath(*_safe_relative_parts(planned.path))
            stage_file.parent.mkdir(parents=True, exist_ok=True)
            digest = hashlib.sha256()
            written = 0
            with bundle.open(info, "r") as source, stage_file.open("xb") as target:
                while True:
                    chunk = source.read(1024 * 1024)
                    if not chunk:
                        break
                    written += len(chunk)
                    total_written += len(chunk)
                    if written > MAX_FILE_BYTES or total_written > MAX_TOTAL_BYTES or written > planned.size_bytes:
                        raise ModInventoryError("Archive expanded beyond its validated size limits.")
                    digest.update(chunk)
                    target.write(chunk)
            if written != planned.size_bytes:
                raise ModInventoryError("An archive entry did not match its declared expanded size.")
            hashes[planned.path] = digest.hexdigest()
    return hashes


def install_mod_archive(
    archive_path: str | os.PathLike[str],
    game_root: str | os.PathLike[str],
    mod_directory: str = "Mods",
    *,
    overwrite_existing: bool = False,
    approved: bool = False,
    state_directory: str | os.PathLike[str] | None = None,
) -> ModInstallResult:
    """Stage and install a validated ZIP after explicit approval; keep backups outside the game folder."""
    if approved is not True:
        raise ModInventoryError("A separate explicit install approval is required.")
    root = _selected_game_root(os.fspath(game_root))
    archive = _archive_regular_file(archive_path)
    archive_stat = archive.stat()
    archive_signature = (archive_stat.st_size, archive_stat.st_mtime_ns)
    archive_checksum = _sha256_file(archive)
    preview = create_mod_archive_preview(archive, root, mod_directory, overwrite_existing=overwrite_existing)
    if preview.status != "ready":
        raise ModInventoryError("Installation is blocked by existing file conflicts. Review the plan before retrying.")

    state_game_folder = _game_state_folder(root, state_directory)
    install_id = uuid.uuid4().hex
    install_folder = state_game_folder / "installs" / install_id
    backup_folder = install_folder / "backups"
    stage_root: Path | None = None
    applied: list[tuple[Path, Path | None, str | None]] = []
    created_directories: list[Path] = []
    manifest_files: list[dict[str, Any]] = []
    install_state_created = False
    try:
        install_folder, backup_folder = _create_install_state_folders(state_game_folder, install_id)
        install_state_created = True
        stage_root = Path(tempfile.mkdtemp(prefix=".lumquo-mod-stage-", dir=root))
        staged_hashes = _stage_archive_files(archive, preview, stage_root)

        archive_stat_after = archive.stat()
        if (
            _sha256_file(archive) != archive_checksum
            or (archive_stat_after.st_size, archive_stat_after.st_mtime_ns) != archive_signature
        ):
            raise ModInventoryError("The selected archive changed while it was being staged.")

        refreshed = create_mod_archive_preview(
            archive, root, mod_directory, overwrite_existing=overwrite_existing
        )
        if refreshed.status != "ready" or refreshed.files != preview.files:
            raise ModInventoryError("The game Mods folder changed after preview; run a new preview before installing.")

        backup_count = 0
        for index, planned in enumerate(preview.files):
            staged_file = stage_root.joinpath(*_safe_relative_parts(planned.path))
            if not staged_file.is_file() or staged_file.is_symlink():
                raise ModInventoryError("A staged mod file is missing or unsafe.")
            destination, new_directories = _ensure_install_destination(root, planned.path)
            created_directories.extend(new_directories)
            try:
                destination_info = destination.lstat()
                destination_exists = True
            except FileNotFoundError:
                destination_info = None
                destination_exists = False
            except OSError as exc:
                raise ModInventoryError("An install destination could not be inspected.") from exc

            backup_file: Path | None = None
            original_checksum: str | None = None
            if destination_exists:
                if (
                    destination_info is None
                    or stat.S_ISLNK(destination_info.st_mode)
                    or _is_reparse_point(destination_info)
                    or not stat.S_ISREG(destination_info.st_mode)
                    or planned.operation != "replace"
                ):
                    raise ModInventoryError("An install destination changed or is not a regular file.")
                backup_file = backup_folder / f"{index:04d}.bak"
                original_checksum = _sha256_file(destination)
                _copy_checked_regular_file(destination, backup_file)
                if _sha256_file(backup_file) != original_checksum:
                    raise ModInventoryError("An existing file backup did not pass its checksum check.")
                backup_count += 1
            elif planned.operation == "replace":
                raise ModInventoryError("A file selected for replacement is no longer present.")

            os.replace(staged_file, destination)
            applied.append((destination, backup_file, original_checksum))
            installed_checksum = _sha256_file(destination)
            if installed_checksum != staged_hashes[planned.path]:
                raise ModInventoryError("An installed file did not match its staged checksum.")
            manifest_files.append({
                "path": planned.path,
                "size_bytes": planned.size_bytes,
                "installed_sha256": installed_checksum,
                "backup_file": f"backups/{index:04d}.bak" if backup_file is not None else None,
                "original_sha256": original_checksum,
            })

        manifest = {
            "schema_version": 1,
            "status": "installed",
            "install_id": install_id,
            "game_id": "7-days-to-die",
            "game_root": str(root),
            "created_at": datetime.now(timezone.utc).isoformat(),
            "archive_sha256": archive_checksum,
            "files": manifest_files,
        }
        _write_json_atomically(install_folder / "manifest.json", manifest)
        return ModInstallResult(
            status="installed",
            install_id=install_id,
            game_id="7-days-to-die",
            installed_files=tuple(item.path for item in preview.files),
            installed_bytes=preview.total_bytes,
            backup_count=backup_count,
            restart_required=True,
        )
    except Exception as exc:
        rollback_failures = _rollback_installed_files(applied)
        _remove_empty_created_directories(created_directories)
        if rollback_failures:
            recovery = {
                "schema_version": 1,
                "status": "rollback_required",
                "install_id": install_id,
                "game_id": "7-days-to-die",
                "files": manifest_files,
                "rollback_failures": rollback_failures,
            }
            try:
                _write_json_atomically(install_folder / "recovery.json", recovery)
            except Exception:
                pass
            raise ModInventoryError("Installation failed and automatic rollback was incomplete. Keep the saved backups for recovery.") from exc
        if install_state_created:
            _remove_install_state_folder_safely(install_folder)
        if isinstance(exc, ModInventoryError):
            raise
        raise ModInventoryError("Installation failed; all completed file changes were rolled back.") from exc
    finally:
        if stage_root is not None:
            shutil.rmtree(stage_root, ignore_errors=True)


@dataclass(frozen=True)
class ModUninstallResult:
    status: str
    install_id: str
    game_id: str
    removed_files: tuple[str, ...]
    restored_files: int
    retained_backups: int


def _safe_install_folder(game_root: Path, install_id: str, state_directory: str | os.PathLike[str] | None) -> Path:
    if not isinstance(install_id, str) or not re.fullmatch(r"[a-f0-9]{32}", install_id):
        raise ModInventoryError("Install ID is invalid.")
    state_root = _game_state_folder(game_root, state_directory)
    installs_root = state_root / "installs"
    install_folder = installs_root / install_id
    for folder in (state_root, installs_root, install_folder):
        try:
            info = folder.lstat()
        except OSError as exc:
            raise ModInventoryError("The selected Lumquo install record does not exist.") from exc
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("The selected Lumquo install record contains an unsafe folder.")
    return install_folder


def _load_mod_install_manifest(
    game_root: Path,
    install_id: str,
    state_directory: str | os.PathLike[str] | None = None,
) -> tuple[Path, dict[str, Any]]:
    install_folder = _safe_install_folder(game_root, install_id, state_directory)
    manifest_path = install_folder / "manifest.json"
    try:
        info = manifest_path.lstat()
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISREG(info.st_mode):
            raise ModInventoryError("The install manifest is not a regular file.")
        max_manifest_bytes = 1024 * 1024
        if info.st_size <= 0 or info.st_size > max_manifest_bytes:
            raise ModInventoryError("The install manifest is empty or exceeds its size limit.")
        # Re-check the opened file identity after lstat so a path swapped to a
        # symlink or another file between validation and open is refused.
        # Read at most one byte beyond the limit even if the file grows later.
        with manifest_path.open("rb") as source:
            opened_info = os.fstat(source.fileno())
            if (
                not stat.S_ISREG(opened_info.st_mode)
                or _is_reparse_point(opened_info)
                or not os.path.samestat(info, opened_info)
            ):
                raise ModInventoryError("The install manifest changed while it was being opened.")
            if opened_info.st_size <= 0 or opened_info.st_size > max_manifest_bytes:
                raise ModInventoryError("The install manifest is empty or exceeds its size limit.")
            raw_payload = source.read(max_manifest_bytes + 1)
        if not raw_payload or len(raw_payload) > max_manifest_bytes:
            raise ModInventoryError("The install manifest is empty or exceeds its size limit.")
        payload = json.loads(raw_payload.decode("utf-8"))
    except ModInventoryError:
        raise
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise ModInventoryError("The install manifest could not be read safely.") from exc
    if not isinstance(payload, dict) or payload.get("schema_version") != 1:
        raise ModInventoryError("The install manifest schema is unsupported.")
    if payload.get("install_id") != install_id or payload.get("game_id") != "7-days-to-die":
        raise ModInventoryError("The install manifest does not match this 7 Days to Die install.")
    if os.path.normcase(str(payload.get("game_root", ""))) != os.path.normcase(str(game_root)):
        raise ModInventoryError("The install manifest belongs to a different game folder.")
    if payload.get("status") != "installed":
        raise ModInventoryError("This mod install is not currently marked as installed.")
    files = payload.get("files")
    if not isinstance(files, list) or not files or len(files) > MAX_FILES:
        raise ModInventoryError("The install manifest has an invalid file list.")
    return install_folder, payload


def _checked_installed_file(game_root: Path, relative_path: str) -> Path:
    parts = _safe_relative_parts(relative_path)
    if len(parts) < 3 or parts[0].casefold() != "mods":
        raise ModInventoryError("The install manifest contains a destination outside the game Mods folder.")
    current = game_root
    for part in parts[:-1]:
        current = current / part
        try:
            info = current.lstat()
        except OSError as exc:
            raise ModInventoryError("An installed mod folder is missing or inaccessible.") from exc
        if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
            raise ModInventoryError("An installed mod path contains a link or non-directory component.")
    destination = current / parts[-1]
    try:
        info = destination.lstat()
    except OSError as exc:
        raise ModInventoryError("An installed mod file is missing or inaccessible.") from exc
    if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISREG(info.st_mode):
        raise ModInventoryError("An installed mod destination is not a normal file.")
    return destination


def _checked_backup_file(install_folder: Path, relative_path: str) -> Path:
    if not isinstance(relative_path, str) or not re.fullmatch(r"backups/[0-9]{4}\.bak", relative_path):
        raise ModInventoryError("The install manifest contains an invalid backup reference.")
    backup_folder = install_folder / "backups"
    try:
        folder_info = backup_folder.lstat()
        backup = install_folder / relative_path
        backup_info = backup.lstat()
    except OSError as exc:
        raise ModInventoryError("A required original-file backup is missing.") from exc
    if (
        stat.S_ISLNK(folder_info.st_mode) or _is_reparse_point(folder_info)
        or not stat.S_ISDIR(folder_info.st_mode)
        or stat.S_ISLNK(backup_info.st_mode) or _is_reparse_point(backup_info)
        or not stat.S_ISREG(backup_info.st_mode)
    ):
        raise ModInventoryError("A required original-file backup is unsafe.")
    return backup


def _rollback_uninstall_files(applied: list[tuple[Path, Path, str]]) -> list[str]:
    failures: list[str] = []
    for destination, snapshot, expected_hash in reversed(applied):
        temporary = destination.with_name("." + destination.name + ".lumquo-uninstall-rollback-" + uuid.uuid4().hex)
        try:
            _copy_checked_regular_file(snapshot, temporary)
            if _sha256_file(temporary) != expected_hash:
                raise OSError("Uninstall rollback snapshot checksum mismatch.")
            os.replace(temporary, destination)
            if _sha256_file(destination) != expected_hash:
                raise OSError("Uninstall rollback verification failed.")
        except OSError:
            failures.append(destination.name)
        finally:
            temporary.unlink(missing_ok=True)
    return failures



def list_managed_mod_installs(
    game_root: str | os.PathLike[str],
    state_directory: str | os.PathLike[str] | None = None,
) -> tuple[dict[str, Any], ...]:
    """Return bounded summaries of active installs owned by this local mod manager."""
    root = _selected_game_root(os.fspath(game_root))
    state_root = _game_state_folder(root, state_directory)
    installs_root = state_root / "installs"
    try:
        info = installs_root.lstat()
    except FileNotFoundError:
        return ()
    except OSError as exc:
        raise ModInventoryError("Managed mod installs could not be listed.") from exc
    if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info) or not stat.S_ISDIR(info.st_mode):
        raise ModInventoryError("Managed mod install history contains an unsafe folder.")
    summaries: list[dict[str, Any]] = []
    entries: list[Path] = []
    try:
        # Bound directory enumeration itself, not just the number of records
        # returned. Sorting an attacker-controlled, unbounded directory first
        # would otherwise defeat the response-size limit.
        with os.scandir(installs_root) as iterator:
            for item in iterator:
                if len(entries) >= MAX_MANAGED_INSTALL_HISTORY_ENTRIES:
                    raise ModInventoryError("Managed mod install history contains too many entries to inspect safely.")
                entries.append(installs_root / item.name)
    except ModInventoryError:
        raise
    except OSError as exc:
        raise ModInventoryError("Managed mod installs could not be listed.") from exc
    entries.sort(key=lambda item: item.name)
    for entry in entries[:200]:
        if not re.fullmatch(r"[a-f0-9]{32}", entry.name):
            continue
        try:
            _, manifest = _load_mod_install_manifest(root, entry.name, state_directory)
        except ModInventoryError:
            continue
        paths = manifest["files"]
        summaries.append({
            "install_id": entry.name,
            "game_id": manifest["game_id"],
            "created_at": manifest.get("created_at"),
            "file_count": len(paths),
            "backup_count": sum(item.get("backup_file") is not None for item in paths if isinstance(item, dict)),
            "mod_folders": sorted({
                "/".join(item["path"].split("/")[:2])
                for item in paths
                if isinstance(item, dict) and isinstance(item.get("path"), str)
            }),
        })
    return tuple(summaries)




MAX_RECOVERY_RECORD_BYTES = 256 * 1024
MAX_RECOVERY_RECORDS = 50
MAX_RECOVERY_FILE_SAMPLES = 10


def _read_recovery_record(
    install_folder: Path,
    install_id: str,
    filename: str,
    recovery_type: str,
    expected_status: str,
) -> dict[str, Any] | None:
    record_path = install_folder / filename
    try:
        info = record_path.lstat()
    except FileNotFoundError:
        return None
    except OSError:
        return {
            "install_id": install_id,
            "recovery_type": recovery_type,
            "status": "record_unreadable",
            "failed_file_count": None,
            "failed_files": [],
            "failed_files_truncated": False,
        }

    def unreadable() -> dict[str, Any]:
        return {
            "install_id": install_id,
            "recovery_type": recovery_type,
            "status": "record_unreadable",
            "failed_file_count": None,
            "failed_files": [],
            "failed_files_truncated": False,
        }

    if (
        stat.S_ISLNK(info.st_mode)
        or _is_reparse_point(info)
        or not stat.S_ISREG(info.st_mode)
        or info.st_size <= 0
        or info.st_size > MAX_RECOVERY_RECORD_BYTES
    ):
        return unreadable()

    try:
        with _open_checked_regular_file(record_path, max_bytes=MAX_RECOVERY_RECORD_BYTES) as (source, _):
            raw_payload = source.read(MAX_RECOVERY_RECORD_BYTES + 1)
        if not raw_payload or len(raw_payload) > MAX_RECOVERY_RECORD_BYTES:
            return unreadable()
        payload = json.loads(raw_payload.decode("utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        return unreadable()

    if (
        not isinstance(payload, dict)
        or payload.get("schema_version") != 1
        or payload.get("install_id") != install_id
        or payload.get("game_id") != "7-days-to-die"
        or payload.get("status") != expected_status
    ):
        return None

    rollback_failures = payload.get("rollback_failures")
    if not isinstance(rollback_failures, list) or not rollback_failures or len(rollback_failures) > MAX_FILES:
        return unreadable()

    safe_names: list[str] = []
    for value in rollback_failures:
        if not isinstance(value, str) or len(value) > MAX_RELATIVE_PATH:
            continue
        try:
            parts = _safe_relative_parts(value)
        except ModInventoryError:
            continue
        if len(parts) != 1:
            continue
        if value not in safe_names:
            safe_names.append(value)

    return {
        "install_id": install_id,
        "recovery_type": recovery_type,
        "status": expected_status,
        "failed_file_count": len(rollback_failures),
        "failed_files": safe_names[:MAX_RECOVERY_FILE_SAMPLES],
        "failed_files_truncated": len(safe_names) > MAX_RECOVERY_FILE_SAMPLES,
    }


def list_mod_install_recovery_records(
    game_root: str | os.PathLike[str],
    state_directory: str | os.PathLike[str] | None = None,
) -> tuple[dict[str, Any], ...]:
    """Return bounded, read-only summaries of install/uninstall rollback records."""
    root = _selected_game_root(os.fspath(game_root))
    state_root = _game_state_folder(root, state_directory)
    installs_root = state_root / "installs"
    try:
        safe_installs_root = _resolve_path_rejecting_reparse_components(installs_root)
        info = safe_installs_root.lstat()
    except FileNotFoundError:
        return ()
    except OSError as exc:
        raise ModInventoryError("Managed mod recovery history could not be inspected safely.") from exc
    if not stat.S_ISDIR(info.st_mode) or _is_reparse_point(info):
        raise ModInventoryError("Managed mod recovery history contains an unsafe folder.")

    entries: list[Path] = []
    try:
        with os.scandir(safe_installs_root) as iterator:
            for item in iterator:
                if len(entries) >= MAX_MANAGED_INSTALL_HISTORY_ENTRIES:
                    raise ModInventoryError("Managed mod install history contains too many entries to inspect safely.")
                entries.append(safe_installs_root / item.name)
    except ModInventoryError:
        raise
    except OSError as exc:
        raise ModInventoryError("Managed mod recovery history could not be listed.") from exc

    entries.sort(key=lambda item: item.name)
    records: list[dict[str, Any]] = []
    for entry in entries:
        if not re.fullmatch(r"[a-f0-9]{32}", entry.name):
            continue
        try:
            install_folder = _safe_install_folder(root, entry.name, state_directory)
        except ModInventoryError:
            continue
        for filename, recovery_type, expected_status in (
            ("recovery.json", "install", "rollback_required"),
            ("uninstall-recovery.json", "uninstall", "uninstall_rollback_required"),
        ):
            summary = _read_recovery_record(
                install_folder,
                entry.name,
                filename,
                recovery_type,
                expected_status,
            )
            if summary is not None:
                records.append(summary)
                if len(records) > MAX_RECOVERY_RECORDS:
                    return tuple(records[:MAX_RECOVERY_RECORDS + 1])
    return tuple(records)



def uninstall_mod_install(
    game_root: str | os.PathLike[str],
    install_id: str,
    *,
    approved: bool = False,
    state_directory: str | os.PathLike[str] | None = None,
) -> ModUninstallResult:
    """Remove only unchanged files owned by one Lumquo install manifest, restoring its saved originals."""
    if approved is not True:
        raise ModInventoryError("A separate explicit uninstall approval is required.")
    root = _selected_game_root(os.fspath(game_root))
    install_folder, manifest = _load_mod_install_manifest(root, install_id, state_directory)
    seen: set[str] = set()
    checked: list[tuple[Path, str, Path | None, str, str | None]] = []
    retained_backups = 0

    # Verify the complete manifest before changing any game file.
    for item in manifest["files"]:
        if not isinstance(item, dict):
            raise ModInventoryError("The install manifest contains an invalid file record.")
        relative = item.get("path")
        installed_hash = item.get("installed_sha256")
        if (
            not isinstance(relative, str)
            or not isinstance(installed_hash, str)
            or not re.fullmatch(r"[a-f0-9]{64}", installed_hash)
        ):
            raise ModInventoryError("The install manifest contains an invalid file path or checksum.")
        key = relative.casefold()
        if key in seen:
            raise ModInventoryError("The install manifest contains duplicate file paths.")
        seen.add(key)
        destination = _checked_installed_file(root, relative)
        if _sha256_file(destination) != installed_hash:
            raise ModInventoryError(
                "An installed file has changed since Lumquo installed it; uninstall was stopped to protect your newer changes."
            )

        backup_reference = item.get("backup_file")
        backup: Path | None = None
        original_hash = item.get("original_sha256")
        if backup_reference is None:
            if original_hash is not None:
                raise ModInventoryError("The install manifest has an inconsistent backup checksum.")
        else:
            if not isinstance(original_hash, str) or not re.fullmatch(r"[a-f0-9]{64}", original_hash):
                raise ModInventoryError("The install manifest contains an invalid original-file checksum.")
            backup = _checked_backup_file(install_folder, backup_reference)
            if _sha256_file(backup) != original_hash:
                raise ModInventoryError("An original-file backup failed checksum verification.")
            retained_backups += 1
        checked.append((destination, installed_hash, backup, relative, original_hash))

    stage_root: Path | None = None
    applied: list[tuple[Path, Path, str]] = []
    try:
        stage_root = Path(tempfile.mkdtemp(prefix=".lumquo-mod-uninstall-", dir=root))
        snapshots: list[Path] = []
        for index, (destination, installed_hash, _, _, _) in enumerate(checked):
            snapshot = stage_root / f"{index:04d}.current"
            _copy_checked_regular_file(destination, snapshot)
            if _sha256_file(snapshot) != installed_hash:
                raise ModInventoryError("An installed file changed while the uninstall was being prepared.")
            snapshots.append(snapshot)

        for (destination, installed_hash, backup, _, original_hash), snapshot in zip(checked, snapshots, strict=True):
            if backup is None:
                destination.unlink()
            else:
                temporary = destination.with_name("." + destination.name + ".lumquo-uninstall-restore-" + uuid.uuid4().hex)
                try:
                    _copy_checked_regular_file(backup, temporary)
                    if _sha256_file(temporary) != original_hash:
                        raise ModInventoryError("A restored original file failed checksum verification.")
                    os.replace(temporary, destination)
                finally:
                    temporary.unlink(missing_ok=True)
            applied.append((destination, snapshot, installed_hash))

        updated_manifest = dict(manifest)
        updated_manifest["status"] = "uninstalled"
        updated_manifest["uninstalled_at"] = datetime.now(timezone.utc).isoformat()
        updated_manifest["uninstalled_files"] = [relative for _, _, _, relative, _ in checked]
        _write_json_atomically(install_folder / "manifest.json", updated_manifest)
        return ModUninstallResult(
            status="uninstalled",
            install_id=install_id,
            game_id="7-days-to-die",
            removed_files=tuple(relative for _, _, _, relative, _ in checked),
            restored_files=retained_backups,
            retained_backups=retained_backups,
        )
    except Exception as exc:
        rollback_failures = _rollback_uninstall_files(applied)
        if rollback_failures:
            recovery = {
                "schema_version": 1,
                "status": "uninstall_rollback_required",
                "install_id": install_id,
                "game_id": "7-days-to-die",
                "rollback_failures": rollback_failures,
            }
            try:
                _write_json_atomically(install_folder / "uninstall-recovery.json", recovery)
            except Exception:
                pass
            raise ModInventoryError("Uninstall failed and automatic recovery was incomplete. Keep the saved backups for manual recovery.") from exc
        if isinstance(exc, ModInventoryError):
            raise
        raise ModInventoryError("Uninstall failed; completed file changes were rolled back.") from exc
    finally:
        if stage_root is not None:
            shutil.rmtree(stage_root, ignore_errors=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Safe, user-approved Game Mod Manager tools for a selected game folder.")
    commands = parser.add_subparsers(dest="command", required=True)
    inventory = commands.add_parser("inventory", help="List bounded mod-file metadata without changing files.")
    inventory.add_argument("--game-root", required=True, help="Exact game installation folder selected by you.")
    inventory.add_argument("--mod-dir", default="Mods", help="Relative mod folder inside the selected game folder.")
    preview = commands.add_parser("plan", help="Preview a 7 Days to Die ZIP install without extracting or writing files.")
    preview.add_argument("--game-root", required=True, help="Exact game installation folder selected by you.")
    preview.add_argument("--archive", required=True, help="ZIP archive selected by you.")
    preview.add_argument("--mod-dir", default="Mods", help="Must be the game-root Mods folder.")
    preview.add_argument("--overwrite-existing", action="store_true", help="Preview replacements and mark backup requirements.")
    install = commands.add_parser("install", help="Interactively approve and stage a 7 Days to Die ZIP installation.")
    install.add_argument("--game-root", required=True, help="Exact game installation folder selected by you.")
    install.add_argument("--archive", required=True, help="ZIP archive selected by you.")
    install.add_argument("--mod-dir", default="Mods", help="Must be the game-root Mods folder.")
    install.add_argument("--overwrite-existing", action="store_true", help="Back up and replace matching existing files after approval.")
    uninstall = commands.add_parser("uninstall", help="Preview and explicitly approve uninstall of one Lumquo-managed mod install.")
    uninstall.add_argument("--game-root", required=True, help="Exact game installation folder selected by you.")
    uninstall.add_argument("--install-id", required=True, help="Install ID printed after a successful Lumquo installation.")
    args = parser.parse_args(argv)
    try:
        if args.command == "inventory":
            result = scan_mod_inventory(args.game_root, args.mod_dir)
            print(json.dumps(asdict(result), indent=2))
            return 0
        if args.command == "plan":
            result = create_mod_archive_preview(
                args.archive, args.game_root, args.mod_dir,
                overwrite_existing=args.overwrite_existing,
            )
            print(json.dumps(asdict(result), indent=2))
            return 3 if result.status == "blocked" else 0
        if args.command == "uninstall":
            root = _selected_game_root(os.fspath(args.game_root))
            install_folder, manifest = _load_mod_install_manifest(root, args.install_id)
            print("Uninstall preview:")
            print(json.dumps({
                "install_id": args.install_id,
                "game_id": manifest["game_id"],
                "files": [item.get("path") for item in manifest["files"]],
                "files_to_restore": sum(item.get("backup_file") is not None for item in manifest["files"]),
                "files_to_remove": sum(item.get("backup_file") is None for item in manifest["files"]),
            }, indent=2))
            print("Only unchanged Lumquo-managed files will be removed; original files will be restored from verified backups.")
            try:
                confirmation = input('Type "UNINSTALL 7 DAYS TO DIE" to approve: ')
            except EOFError:
                confirmation = ""
            if confirmation.strip() != "UNINSTALL 7 DAYS TO DIE":
                print(json.dumps({"status": "cancelled", "files_changed": False}, indent=2))
                return 4
            result = uninstall_mod_install(args.game_root, args.install_id, approved=True)
            print(json.dumps(asdict(result), indent=2))
            return 0

        preview_result = create_mod_archive_preview(
            args.archive, args.game_root, args.mod_dir,
            overwrite_existing=args.overwrite_existing,
        )
        print("Installation preview:")
        print(json.dumps(asdict(preview_result), indent=2))
        if preview_result.status != "ready":
            return 3
        print("This operation will write files into the selected game's Mods folder.")
        print("Existing files listed for replacement will be backed up outside the game folder.")
        try:
            confirmation = input('Type "INSTALL 7 DAYS TO DIE" to approve this installation: ')
        except EOFError:
            confirmation = ""
        if confirmation.strip() != "INSTALL 7 DAYS TO DIE":
            print(json.dumps({"status": "cancelled", "files_changed": False}, indent=2))
            return 4
        installed = install_mod_archive(
            args.archive, args.game_root, args.mod_dir,
            overwrite_existing=args.overwrite_existing, approved=True,
        )
        print(json.dumps(asdict(installed), indent=2))
        return 0
    except ModInventoryError as exc:
        print(json.dumps({"error": str(exc)}, separators=(",", ":")), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
