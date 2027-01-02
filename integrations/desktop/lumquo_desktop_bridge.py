#!/usr/bin/env python3
"""Lumquo Desktop Bridge: bounded scene-plan folder sync for Blender."""
from __future__ import annotations
import argparse, getpass, hashlib, json, os, re, shutil, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, hmac, secrets, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from dataclasses import asdict

import mod_manager

MAX_PLAN_BYTES = 256 * 1024
MAX_ROBLOX_SCRIPT_BYTES = 64 * 1024
MAX_ROBLOX_LOG_BYTES = 24 * 1024
MAX_ROBLOX_LOG_ENTRIES = 80
SERVICE = "Lumquo Desktop Bridge"
SAFE_NAME = re.compile(r"^[A-Za-z0-9 _.-]{1,240}$")

def normalize_base_url(value: str) -> str:
    if not isinstance(value, str) or not value or value != value.strip() or any(
        ord(character) <= 32 or ord(character) == 127 for character in value
    ):
        raise ValueError("Lumquo URL must be a clean HTTPS site origin.")
    try:
        parsed = urllib.parse.urlparse(value)
        # Accessing port validates malformed and out-of-range explicit ports.
        _ = parsed.port
    except ValueError as exc:
        raise ValueError("Lumquo URL contains an invalid host or port.") from exc
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or not parsed.netloc
        or parsed.username
        or parsed.password
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
        or "?" in value
        or "#" in value
    ):
        raise ValueError("Lumquo URL must be an HTTPS site origin without credentials, path, query or fragment.")
    hostname = parsed.hostname
    if not hostname or "%" in hostname or parsed.netloc.endswith(":"):
        raise ValueError("Lumquo URL contains an invalid hostname or empty port.")
    if ":" in hostname:
        normalized_host = "[" + hostname.lower() + "]"
    else:
        try:
            normalized_host = hostname.encode("idna").decode("ascii").lower()
        except UnicodeError as exc:
            raise ValueError("Lumquo URL contains an invalid hostname.") from exc
    port = parsed.port
    if port == 0:
        raise ValueError("Lumquo URL port must be between 1 and 65535.")
    if port is not None and port != 443:
        normalized_host += ":" + str(port)
    return "https://" + normalized_host

def validate_scene_plan(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict) or set(data) - {"schema_version", "name", "objects"}:
        raise ValueError("Unsupported scene-plan fields.")
    if data.get("schema_version") != 1:
        raise ValueError("Only scene-plan schema version 1 is supported.")
    if not isinstance(data.get("name", "Lumquo Scene"), str) or not re.fullmatch(r"[A-Za-z0-9 _.-]{1,64}", data.get("name", "Lumquo Scene")):
        raise ValueError("Invalid scene name.")
    objects = data.get("objects")
    if not isinstance(objects, list) or not 1 <= len(objects) <= 100:
        raise ValueError("A scene plan must contain 1–100 objects.")
    allowed = {"CUBE", "UV_SPHERE", "ICO_SPHERE", "CYLINDER", "CONE", "PLANE"}
    names = set()
    for item in objects:
        if not isinstance(item, dict) or set(item) - {"name", "primitive", "location", "rotation_degrees", "scale", "material"}:
            raise ValueError("Unsupported object fields.")
        name, primitive = item.get("name"), item.get("primitive")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9 _.-]{1,64}", name) or name in names:
            raise ValueError("Object names must be safe and unique.")
        if primitive not in allowed:
            raise ValueError("Unsupported Blender primitive.")
        names.add(name)
    return data

def validate_roblox_script(name: Any, script_class: Any, target_service: Any, source: Any, source_path: Any = None) -> dict[str, Any]:
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9 _.-]{1,80}", name):
        raise ValueError("Invalid Roblox script name.")
    if script_class not in ("Script", "LocalScript", "ModuleScript"):
        raise ValueError("Unsupported Roblox script class.")
    if target_service not in ("ServerScriptService", "ServerStorage", "StarterPlayerScripts", "ReplicatedStorage"):
        raise ValueError("Unsupported Roblox destination.")
    compatible = (
        script_class == "Script" and target_service in ("ServerScriptService", "ServerStorage")
        or script_class == "LocalScript" and target_service == "StarterPlayerScripts"
        or script_class == "ModuleScript" and target_service in ("ReplicatedStorage", "ServerStorage")
    )
    if not compatible:
        raise ValueError("Roblox script class and destination are incompatible.")
    if not isinstance(source, str) or not source.strip() or "\0" in source:
        raise ValueError("Roblox script source must be non-empty UTF-8 text without NUL bytes.")
    if len(source.encode("utf-8")) > MAX_ROBLOX_SCRIPT_BYTES:
        raise ValueError("Roblox script source exceeds 64 KB.")
    result = {"name": name, "script_class": script_class, "target_service": target_service, "source": source}
    if source_path is not None:
        match = re.fullmatch(r"src/(server|client|shared)/([A-Za-z0-9_./-]+\.lua)", source_path) if isinstance(source_path, str) and len(source_path) <= 240 else None
        if not match:
            raise ValueError("Invalid Roblox project source path.")
        root, relative = match.groups()
        if any(part in ("", ".", "..") for part in relative.split("/")):
            raise ValueError("Unsafe Roblox project source path.")
        expected = {
            "server": ("Script", "ServerScriptService"),
            "client": ("LocalScript", "StarterPlayerScripts"),
            "shared": ("ModuleScript", "ReplicatedStorage"),
        }[root]
        if (script_class, target_service) != expected:
            raise ValueError("Roblox project source path does not match its script class and destination.")
        result["source_path"] = source_path
    return result


def validate_roblox_playtest_log(name: Any, entries: Any) -> dict[str, Any]:
    if not isinstance(name, str) or not re.fullmatch(r"Roblox Playtest Log [A-Za-z0-9 _:-]{1,48}", name):
        raise ValueError("Invalid Roblox playtest log name.")
    if not isinstance(entries, list) or not 1 <= len(entries) <= MAX_ROBLOX_LOG_ENTRIES:
        raise ValueError("A playtest log must contain 1–80 entries.")
    clean_entries = []
    total = 0
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {"level", "message"}:
            raise ValueError("Unsupported playtest log entry.")
        level, message = entry.get("level"), entry.get("message")
        if level not in ("error", "warning") or not isinstance(message, str) or not message.strip():
            raise ValueError("Invalid playtest log entry.")
        if len(message) > 500 or any(ord(char) < 32 and char != "\t" for char in message):
            raise ValueError("Playtest log message is too long or contains control characters.")
        total += len(message.encode("utf-8")) + len(level) + 32
        if total > MAX_ROBLOX_LOG_BYTES:
            raise ValueError("Playtest log exceeds 24 KB.")
        clean_entries.append({"level": level, "message": message})
    return {"name": name, "entries": clean_entries}

def keyring_module():
    try:
        import keyring
        return keyring
    except ImportError as exc:
        raise RuntimeError("Install OS credential-store support: python -m pip install keyring") from exc

def request_json(url: str, credential: str, body: dict[str, Any]) -> dict[str, Any]:
    payload = json.dumps(body, separators=(",", ":"), allow_nan=False).encode()
    req = urllib.request.Request(url, data=payload, method="POST", headers={
        "Authorization": "Bearer " + credential, "Content-Type": "application/json", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            result = json.loads(response.read(MAX_PLAN_BYTES + 65536).decode())
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Lumquo HTTP {exc.code}: {exc.read(2048).decode('utf-8', 'replace')}") from exc
    if not isinstance(result, dict):
        raise RuntimeError("Unexpected Lumquo response.")
    return result

def verify_plan_checksum(payload: bytes, expected_checksum: Any) -> None:
    if not isinstance(expected_checksum, str) or not re.fullmatch(r"[0-9a-f]{64}", expected_checksum):
        raise RuntimeError("Artifact is missing a valid SHA-256 checksum.")
    actual = hashlib.sha256(payload).hexdigest()
    if not hmac.compare_digest(actual, expected_checksum):
        raise RuntimeError("Downloaded artifact failed its SHA-256 integrity check.")

def download_plan(url: str, destination: Path, expected_checksum: str) -> bool:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise RuntimeError("Refusing non-HTTPS download URL.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        return False
    with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=30) as response:
        payload = response.read(MAX_PLAN_BYTES + 1)
    if len(payload) > MAX_PLAN_BYTES:
        raise RuntimeError("Downloaded scene plan exceeds 256 KB.")
    verify_plan_checksum(payload, expected_checksum)
    plan = validate_scene_plan(json.loads(payload.decode("utf-8")))
    normalized = (json.dumps(plan, indent=2, allow_nan=False) + "\n").encode()
    try:
        with destination.open("xb") as handle:
            handle.write(normalized)
    except FileExistsError:
        return False
    return True

def sync_once(base_url: str, root: Path, credential: str) -> tuple[int, int]:
    endpoint = base_url + "/api/agent/desktop-bridge/device"
    inbox, outbox, sent = root / "inbox", root / "outbox", root / "sent"
    for folder in (inbox, outbox, sent):
        folder.mkdir(parents=True, exist_ok=True)
    listing = request_json(endpoint, credential, {"action": "list_scene_plans"})
    received = 0
    for artifact in listing.get("scene_plans", []):
        if not isinstance(artifact, dict):
            continue
        artifact_id, url = str(artifact.get("id", "")), artifact.get("download_url")
        if re.fullmatch(r"[0-9a-fA-F-]{36}", artifact_id) and isinstance(url, str):
            if download_plan(url, inbox / (artifact_id + ".json"), artifact.get("checksum")):
                received += 1
    uploaded = 0
    for source in sorted(outbox.glob("*.json")):
        if source.is_symlink() or not source.is_file() or source.stat().st_size > MAX_PLAN_BYTES:
            continue
        if not SAFE_NAME.fullmatch(source.stem):
            print("Skipped unsafe filename: " + source.name, file=sys.stderr)
            continue
        try:
            plan = validate_scene_plan(json.loads(source.read_text(encoding="utf-8")))
            request_json(endpoint, credential, {"action": "upload_scene_plan", "name": source.stem, "plan": plan})
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError, RuntimeError) as exc:
            print(f"Upload failed for {source.name}: {exc}", file=sys.stderr)
            continue
        destination = sent / source.name
        index = 1
        while destination.exists():
            destination = sent / f"{source.stem}-{index}{source.suffix}"
            index += 1
        shutil.move(str(source), str(destination))
        uploaded += 1
    return received, uploaded


LOCAL_SERVICE = "Lumquo Desktop Bridge Local"
MAX_LOCAL_RESPONSE_BYTES = 512 * 1024
MAX_MOD_ARCHIVE_UPLOAD_BYTES = mod_manager.MAX_ARCHIVE_BYTES
LOCAL_ALLOWED_ORIGINS = {"http://127.0.0.1", "http://localhost"}


def _local_mod_installation(installation_id: Any) -> mod_manager.SteamGameInstall:
    if not isinstance(installation_id, str) or not re.fullmatch(r"7dtd-[a-f0-9]{16}", installation_id):
        raise ValueError("Invalid Steam installation ID.")
    for item in mod_manager.discover_7dtd_installations():
        if hmac.compare_digest(item.installation_id, installation_id):
            return item
    raise LookupError("7 Days to Die is not currently registered as installed in Steam.")


def _local_mod_query(path: str, *, allowed: set[str]) -> dict[str, str]:
    parsed = urllib.parse.urlsplit(path)
    if parsed.fragment:
        raise ValueError("URL fragments are not supported.")
    values = urllib.parse.parse_qs(parsed.query, keep_blank_values=True, strict_parsing=True)
    if set(values) - allowed or any(len(items) != 1 or not items[0] for items in values.values()):
        raise ValueError("Invalid or repeated query parameters.")
    return {key: items[0] for key, items in values.items()}


def _local_mod_overwrite(values: dict[str, str]) -> bool:
    selected = values.get("overwrite_existing", "false")
    if selected not in ("true", "false"):
        raise ValueError("overwrite_existing must be true or false.")
    return selected == "true"


def _receive_mod_zip(handler: BaseHTTPRequestHandler) -> Path:
    transfer_encoding = handler.headers.get("Transfer-Encoding")
    if transfer_encoding:
        raise ValueError("Chunked archive uploads are not supported.")
    content_type = handler.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
    if content_type != "application/zip":
        raise ValueError("Upload must use application/zip.")
    raw_length = handler.headers.get("Content-Length", "")
    if not re.fullmatch(r"[0-9]{1,10}", raw_length):
        raise ValueError("A valid Content-Length header is required.")
    length = int(raw_length)
    if length < 1 or length > MAX_MOD_ARCHIVE_UPLOAD_BYTES:
        raise ValueError("ZIP archive upload is empty or exceeds the 1 GiB limit.")

    descriptor, name = tempfile.mkstemp(prefix="lumquo-7dtd-", suffix=".zip")
    archive = Path(name)
    written = 0
    try:
        with os.fdopen(descriptor, "wb") as target:
            while written < length:
                chunk = handler.rfile.read(min(1024 * 1024, length - written))
                if not chunk:
                    raise ValueError("ZIP archive upload ended before Content-Length bytes were received.")
                written += len(chunk)
                target.write(chunk)
            target.flush()
            os.fsync(target.fileno())
        return archive
    except Exception:
        try:
            os.close(descriptor)
        except OSError:
            pass
        archive.unlink(missing_ok=True)
        raise


def _local_origin_for(base_url: str) -> str:
    parsed = urllib.parse.urlsplit(base_url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError("The desktop bridge requires the configured HTTPS Lumquo origin.")
    return f"{parsed.scheme}://{parsed.netloc}"


def make_local_handler(base_url: str, credential: str | None, local_token: str):
    endpoint = base_url + "/api/agent/desktop-bridge/device"
    app_origin = _local_origin_for(base_url)

    class Handler(BaseHTTPRequestHandler):
        server_version = "LumquoBridge/1"

        def log_message(self, fmt, *args):
            return

        def _loopback_host(self):
            host = self.headers.get("Host", "")
            if host not in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"):
                self.send_error(403)
                return False
            return True

        def _origin_allowed(self):
            origin = self.headers.get("Origin")
            return origin is None or origin in LOCAL_ALLOWED_ORIGINS or origin == app_origin

        def _authorized(self):
            if not self._loopback_host():
                return False
            if not self._origin_allowed():
                self.send_error(403)
                return False
            supplied = self.headers.get("X-Lumquo-Local-Token", "")
            if not hmac.compare_digest(supplied, local_token):
                self.send_error(401)
                return False
            return True

        def _json(self, status, value):
            payload = json.dumps(value, separators=(",", ":"), allow_nan=False).encode()
            if len(payload) > MAX_LOCAL_RESPONSE_BYTES:
                status = 413
                payload = b'{"error":"Local response exceeds the allowed size."}'
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            origin = self.headers.get("Origin")
            if origin == app_origin or origin in LOCAL_ALLOWED_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.end_headers()
            self.wfile.write(payload)

        def do_OPTIONS(self):
            if not self._loopback_host():
                return
            origin = self.headers.get("Origin")
            requested_method = self.headers.get("Access-Control-Request-Method", "")
            requested_headers = {
                item.strip().lower()
                for item in self.headers.get("Access-Control-Request-Headers", "").split(",")
                if item.strip()
            }
            allowed_headers = {"content-type", "x-lumquo-local-token", "x-lumquo-install-approval"}
            if (
                origin not in (LOCAL_ALLOWED_ORIGINS | {app_origin})
                or requested_method not in ("GET", "POST")
                or not requested_headers.issubset(allowed_headers)
            ):
                self.send_error(403)
                return
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Lumquo-Local-Token, X-Lumquo-Install-Approval")
            self.send_header("Access-Control-Max-Age", "300")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            parsed = urllib.parse.urlsplit(self.path)
            route = parsed.path
            legacy_routes = {"/v1/scene-plans", "/v1/roblox/scripts"}
            mod_routes = {
                "/v1/mod-manager/games",
                "/v1/mod-manager/inventory",
                "/v1/mod-manager/mods",
                "/v1/mod-manager/installs",
            }
            if route not in legacy_routes | mod_routes:
                self.send_error(404)
                return
            if not self._authorized():
                return
            try:
                if route in mod_routes:
                    if route == "/v1/mod-manager/games":
                        if parsed.query:
                            raise ValueError("The game list does not accept query parameters.")
                        games = [
                            {
                                "id": item.id,
                                "installation_id": item.installation_id,
                                "name": item.name,
                                "mods_directory_exists": item.mods_directory_exists,
                            }
                            for item in mod_manager.discover_7dtd_installations()
                        ]
                        self._json(200, {"games": games})
                        return

                    values = _local_mod_query(self.path, allowed={"installation_id"})
                    if set(values) != {"installation_id"}:
                        raise ValueError("A Steam installation ID is required.")
                    game = _local_mod_installation(values["installation_id"])
                    if route == "/v1/mod-manager/inventory":
                        if game.mods_directory_exists:
                            inventory = asdict(mod_manager.scan_mod_inventory(game.path))
                        else:
                            inventory = {"schema_version": 1, "files": [], "file_count": 0, "total_bytes": 0}
                        self._json(200, {
                            "game": {"id": game.id, "installation_id": game.installation_id, "name": game.name},
                            "inventory": inventory,
                        })
                    elif route == "/v1/mod-manager/mods":
                        if game.mods_directory_exists:
                            inspection = mod_manager.inspect_installed_mods(game.path)
                        else:
                            inspection = {"schema_version": 1, "mods": [], "mod_count": 0}
                        self._json(200, {
                            "game": {"id": game.id, "installation_id": game.installation_id, "name": game.name},
                            "inspection": inspection,
                        })
                    else:
                        installs = mod_manager.list_managed_mod_installs(game.path)
                        recovery_rows = mod_manager.list_mod_install_recovery_records(game.path)
                        recovery_records_truncated = len(recovery_rows) > mod_manager.MAX_RECOVERY_RECORDS
                        self._json(200, {
                            "game": {"id": game.id, "installation_id": game.installation_id, "name": game.name},
                            "installs": installs,
                            "recovery_records": recovery_rows[:mod_manager.MAX_RECOVERY_RECORDS],
                            "recovery_records_truncated": recovery_records_truncated,
                        })
                    return

                if not credential:
                    self._json(403, {"error":"This action requires a paired Lumquo desktop device. Local Game Mod Manager routes remain available."})
                    return
                if parsed.query:
                    self.send_error(400)
                    return
                if route == "/v1/roblox/scripts":
                    listing = request_json(endpoint, credential, {"action":"list_roblox_scripts"})
                    response = {"scripts": []}
                    for item in listing.get("scripts", []):
                        if not isinstance(item, dict):
                            continue
                        if isinstance(item.get("source"), str):
                            raw = item["source"].encode("utf-8")
                        elif isinstance(item.get("download_url"), str):
                            parsed_url = urllib.parse.urlparse(item["download_url"])
                            if parsed_url.scheme != "https" or not parsed_url.netloc:
                                continue
                            with urllib.request.urlopen(urllib.request.Request(item["download_url"], headers={"Accept":"text/plain"}), timeout=30) as remote:
                                raw = remote.read(MAX_ROBLOX_SCRIPT_BYTES + 1)
                        else:
                            continue
                        if len(raw) > MAX_ROBLOX_SCRIPT_BYTES:
                            continue
                        verify_plan_checksum(raw, item.get("checksum"))
                        source = raw.decode("utf-8")
                        script = validate_roblox_script(item.get("name"), item.get("script_class"), item.get("target_service"), source, item.get("source_path"))
                        script.update({"id": item.get("id"), "version": item.get("version")})
                        candidate = {"scripts": response["scripts"] + [script]}
                        if len(json.dumps(candidate, separators=(",", ":")).encode()) > MAX_LOCAL_RESPONSE_BYTES:
                            break
                        response["scripts"].append(script)
                    self._json(200, response)
                    return
                listing = request_json(endpoint, credential, {"action":"list_scene_plans"})
                response = {"scene_plans": []}
                for item in listing.get("scene_plans", []):
                    if not isinstance(item, dict) or not isinstance(item.get("download_url"), str):
                        continue
                    parsed_url = urllib.parse.urlparse(item["download_url"])
                    if parsed_url.scheme != "https" or not parsed_url.netloc:
                        continue
                    with urllib.request.urlopen(urllib.request.Request(item["download_url"], headers={"Accept":"application/json"}), timeout=30) as remote:
                        raw = remote.read(MAX_PLAN_BYTES + 1)
                    if len(raw) > MAX_PLAN_BYTES:
                        continue
                    verify_plan_checksum(raw, item.get("checksum"))
                    plan = validate_scene_plan(json.loads(raw.decode("utf-8")))
                    plan_item = {"id":item.get("id"),"name":item.get("name"),"version":item.get("version"),"plan":plan}
                    candidate = {"scene_plans": response["scene_plans"] + [plan_item]}
                    if len(json.dumps(candidate, separators=(",", ":")).encode()) > MAX_LOCAL_RESPONSE_BYTES:
                        break
                    response["scene_plans"].append(plan_item)
                self._json(200, response)
            except (ValueError, LookupError, OSError, RuntimeError):
                self._json(400, {"error":"The requested local game or artifact is unavailable or invalid."})
            except Exception:
                self._json(503, {"error":"Lumquo desktop artifacts could not be retrieved."})

        def do_POST(self):
            parsed = urllib.parse.urlsplit(self.path)
            route = parsed.path
            legacy_routes = {"/v1/scene-plans", "/v1/roblox/scripts", "/v1/roblox/playtest-logs"}
            mod_routes = {
                "/v1/mod-manager/plan",
                "/v1/mod-manager/install",
                "/v1/mod-manager/uninstall",
            }
            if route not in legacy_routes | mod_routes:
                self.send_error(404)
                return
            if not self._authorized():
                return
            try:
                if route in ("/v1/mod-manager/plan", "/v1/mod-manager/install"):
                    values = _local_mod_query(self.path, allowed={"installation_id", "overwrite_existing"})
                    if set(values) - {"installation_id", "overwrite_existing"} or "installation_id" not in values:
                        raise ValueError("A Steam installation ID is required.")
                    overwrite = _local_mod_overwrite(values)
                    if route == "/v1/mod-manager/install":
                        approval = self.headers.get("X-Lumquo-Install-Approval", "")
                        if not hmac.compare_digest(approval, "INSTALL 7 DAYS TO DIE"):
                            self._json(403, {"error":"Explicit local installation approval is required."})
                            return
                    game = _local_mod_installation(values["installation_id"])
                    archive = _receive_mod_zip(self)
                    try:
                        if route == "/v1/mod-manager/plan":
                            result = mod_manager.create_mod_archive_preview(
                                archive, game.path, overwrite_existing=overwrite
                            )
                            self._json(200, {"preview": asdict(result)})
                        else:
                            result = mod_manager.install_mod_archive(
                                archive, game.path, overwrite_existing=overwrite, approved=True
                            )
                            self._json(201, {"installation": asdict(result)})
                    finally:
                        archive.unlink(missing_ok=True)
                    return

                if route == "/v1/mod-manager/uninstall":
                    if parsed.query:
                        raise ValueError("Uninstall does not accept query parameters.")
                    approval = self.headers.get("X-Lumquo-Install-Approval", "")
                    if not hmac.compare_digest(approval, "UNINSTALL 7 DAYS TO DIE"):
                        self._json(403, {"error":"Explicit local uninstall approval is required."})
                        return
                    length = self.headers.get("Content-Length", "")
                    if not re.fullmatch(r"[0-9]{1,6}", length) or not 1 <= int(length) <= 4096:
                        self._json(413, {"error":"Uninstall request is empty or exceeds the allowed limit."})
                        return
                    body = json.loads(self.rfile.read(int(length)).decode("utf-8"))
                    if not isinstance(body, dict) or set(body) != {"installation_id", "install_id"}:
                        self._json(400, {"error":"Expected installation_id and install_id."})
                        return
                    game = _local_mod_installation(body["installation_id"])
                    result = mod_manager.uninstall_mod_install(
                        game.path, body["install_id"], approved=True
                    )
                    self._json(200, {"uninstall": asdict(result)})
                    return

                if not credential:
                    self._json(403, {"error":"This action requires a paired Lumquo desktop device. Local Game Mod Manager routes remain available."})
                    return
                length = int(self.headers.get("Content-Length", "0"))
                if route == "/v1/roblox/playtest-logs":
                    if length < 1 or length > MAX_ROBLOX_LOG_BYTES + 8192:
                        self._json(413, {"error":"Playtest log exceeds the allowed limit."})
                        return
                    raw = self.rfile.read(length)
                    body = json.loads(raw.decode("utf-8"))
                    if not isinstance(body, dict) or set(body) != {"name", "entries"}:
                        self._json(400, {"error":"Expected name and entries."})
                        return
                    log_data = validate_roblox_playtest_log(body["name"], body["entries"])
                    result = request_json(endpoint, credential, {"action":"upload_roblox_playtest_log", **log_data})
                    self._json(201, result)
                    return
                if route == "/v1/roblox/scripts":
                    if length < 1 or length > MAX_ROBLOX_SCRIPT_BYTES + 8192:
                        self._json(413, {"error":"Request size is outside the allowed limit."})
                        return
                    raw = self.rfile.read(length)
                    body = json.loads(raw.decode("utf-8"))
                    if not isinstance(body, dict) or set(body) != {"name","script_class","target_service","source"}:
                        self._json(400, {"error":"Expected name, script_class, target_service and source."})
                        return
                    script = validate_roblox_script(body["name"], body["script_class"], body["target_service"], body["source"])
                    result = request_json(endpoint, credential, {"action":"upload_roblox_script", **script})
                    self._json(201, result)
                    return
                if length < 1 or length > MAX_PLAN_BYTES + 8192:
                    self._json(413, {"error":"Request size is outside the allowed limit."})
                    return
                raw = self.rfile.read(length)
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict) or set(body) != {"name","plan"}:
                    self._json(400, {"error":"Expected name and plan."})
                    return
                name = body["name"]
                if not isinstance(name, str) or not SAFE_NAME.fullmatch(name):
                    self._json(400, {"error":"Invalid artifact name."})
                    return
                plan = validate_scene_plan(body["plan"])
                request_result = request_json(endpoint, credential, {"action":"upload_scene_plan","name":name,"plan":plan})
                self._json(201, request_result)
            except (ValueError, UnicodeError, json.JSONDecodeError):
                self._json(400, {"error":"Invalid request payload."})
            except Exception:
                self._json(503, {"error":"Lumquo desktop action failed."})

    return Handler

def serve_local(base_url: str, credential: str | None, port: int = 8765):
    if not 1024 <= port <= 65535:
        raise ValueError("Local bridge port must be between 1024 and 65535.")
    token = secrets.token_urlsafe(32)
    keyring_module().set_password(LOCAL_SERVICE, base_url, token)
    server = ThreadingHTTPServer(("127.0.0.1", port), make_local_handler(base_url, credential, token))
    server.daemon_threads = True
    print(f"Lumquo local bridge listening on 127.0.0.1:{port}")
    print("Paste this local-only token into Lumquo Game Mod Manager or Blender preferences (shown once):")
    print(token)
    print("Keep this process running while Blender uses the live connection. Press Ctrl+C to stop.")
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        server.server_close()
        keyring_module().delete_password(LOCAL_SERVICE, base_url)

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Lumquo desktop companion for local Game Mod Manager and paired app integrations.")
    parser.add_argument("--url", required=True, help="Lumquo HTTPS application URL")
    parser.add_argument("--folder", default=str(Path.home() / "LumquoBridge"))
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("pair", help="Store a one-time credential for cloud-backed desktop actions.")
    serve = commands.add_parser("serve", help="Start the localhost companion for Game Mod Manager and paired desktop actions.")
    serve.add_argument("--port", type=int, default=8765)
    sync = commands.add_parser("sync", help="Synchronize scene-plan folders.")
    sync.add_argument("--watch", action="store_true")
    sync.add_argument("--interval", type=int, default=15)
    args = parser.parse_args(argv)
    try:
        base_url = normalize_base_url(args.url)
        if args.command == "pair":
            credential = getpass.getpass("Paste one-time Lumquo device credential (hidden): ").strip()
            if not re.fullmatch(r"[A-Za-z0-9_-]{43}", credential):
                raise ValueError("Invalid device credential format.")
            keyring_module().set_password(SERVICE, base_url, credential)
            print("Credential saved in the OS credential store.")
            return 0
        if args.command == "serve":
            # Pairing is optional for local 7DTD mod management. Cloud-backed
            # Blender/Roblox routes remain blocked unless a device is paired.
            credential = keyring_module().get_password(SERVICE, base_url)
            serve_local(base_url, credential, args.port)
            return 0
        if args.command == "sync":
            if args.interval < 5:
                raise ValueError("Polling interval must be at least 5 seconds.")
            credential = keyring_module().get_password(SERVICE, base_url)
            if not credential:
                raise RuntimeError("No stored credential. Run the pair command first.")
            while True:
                try:
                    received, uploaded = sync_once(base_url, Path(args.folder).expanduser().resolve(), credential)
                    print(f"Sync complete: {received} downloaded, {uploaded} uploaded.")
                except (OSError, RuntimeError, ValueError) as exc:
                    print(f"Sync error: {exc}", file=sys.stderr)
                if not args.watch:
                    break
                time.sleep(args.interval)
    except (RuntimeError, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
