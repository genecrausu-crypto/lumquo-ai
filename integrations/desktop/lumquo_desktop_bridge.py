#!/usr/bin/env python3
"""Lumquo Desktop Bridge: bounded scene-plan folder sync for Blender."""
from __future__ import annotations
import argparse, getpass, hashlib, json, re, shutil, sys, time, urllib.error, urllib.parse, urllib.request, hmac, secrets, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

MAX_PLAN_BYTES = 256 * 1024
MAX_ROBLOX_SCRIPT_BYTES = 64 * 1024
MAX_ROBLOX_LOG_BYTES = 24 * 1024
MAX_ROBLOX_LOG_ENTRIES = 80
SERVICE = "Lumquo Desktop Bridge"
SAFE_NAME = re.compile(r"^[A-Za-z0-9 _.-]{1,240}$")

def normalize_base_url(value: str) -> str:
    parsed = urllib.parse.urlparse(value)
    if parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password:
        raise ValueError("Lumquo URL must use HTTPS.")
    return value.rstrip("/")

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

def make_local_handler(base_url: str, credential: str, local_token: str):
    endpoint = base_url + "/api/agent/desktop-bridge/device"
    class Handler(BaseHTTPRequestHandler):
        server_version = "LumquoBridge/1"
        def log_message(self, fmt, *args):
            return
        def _authorized(self):
            host = self.headers.get("Host", "")
            if host not in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"):
                self.send_error(403); return False
            origin = self.headers.get("Origin")
            if origin and origin not in ("http://127.0.0.1", "http://localhost"):
                self.send_error(403); return False
            supplied = self.headers.get("X-Lumquo-Local-Token", "")
            if not hmac.compare_digest(supplied, local_token):
                self.send_error(401); return False
            return True
        def _json(self, status, value):
            payload = json.dumps(value, separators=(",", ":"), allow_nan=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(payload)
        def do_GET(self):
            if self.path not in ("/v1/scene-plans", "/v1/roblox/scripts", "/v1/roblox/playtest-logs"):
                self.send_error(404); return
            if not self._authorized(): return
            try:
                if self.path == "/v1/roblox/scripts":
                    listing = request_json(endpoint, credential, {"action":"list_roblox_scripts"})
                    response = {"scripts": []}
                    for item in listing.get("scripts", []):
                        if not isinstance(item, dict):
                            continue
                        if isinstance(item.get("source"), str):
                            raw = item["source"].encode("utf-8")
                        elif isinstance(item.get("download_url"), str):
                            parsed = urllib.parse.urlparse(item["download_url"])
                            if parsed.scheme != "https" or not parsed.netloc:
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
                plans = []
                for item in listing.get("scene_plans", []):
                    if not isinstance(item, dict) or not isinstance(item.get("download_url"), str):
                        continue
                    parsed = urllib.parse.urlparse(item["download_url"])
                    if parsed.scheme != "https" or not parsed.netloc:
                        continue
                    with urllib.request.urlopen(urllib.request.Request(item["download_url"], headers={"Accept":"application/json"}), timeout=30) as response:
                        raw = response.read(MAX_PLAN_BYTES + 1)
                    if len(raw) > MAX_PLAN_BYTES: continue
                    verify_plan_checksum(raw, item.get("checksum"))
                    plan = validate_scene_plan(json.loads(raw.decode("utf-8")))
                    plans.append({"id":item.get("id"),"name":item.get("name"),"version":item.get("version"),"plan":plan})
                response = {"scene_plans": []}
                for plan_item in plans:
                    candidate = {"scene_plans": response["scene_plans"] + [plan_item]}
                    if len(json.dumps(candidate, separators=(",", ":")).encode()) > MAX_LOCAL_RESPONSE_BYTES:
                        break
                    response["scene_plans"].append(plan_item)
                self._json(200, response)
            except Exception:
                self._json(503, {"error":"Lumquo desktop artifacts could not be retrieved."})
        def do_POST(self):
            if self.path not in ("/v1/scene-plans", "/v1/roblox/scripts"):
                self.send_error(404); return
            if not self._authorized(): return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if self.path == "/v1/roblox/playtest-logs":
                    if length < 1 or length > MAX_ROBLOX_LOG_BYTES + 8192:
                        self._json(413, {"error":"Playtest log exceeds the allowed limit."}); return
                    raw = self.rfile.read(length)
                    body = json.loads(raw.decode("utf-8"))
                    if not isinstance(body, dict) or set(body) != {"name", "entries"}:
                        self._json(400, {"error":"Expected name and entries."}); return
                    log_data = validate_roblox_playtest_log(body["name"], body["entries"])
                    result = request_json(endpoint, credential, {"action":"upload_roblox_playtest_log", **log_data})
                    self._json(201, result)
                    return
                if self.path == "/v1/roblox/scripts":
                    if length < 1 or length > MAX_ROBLOX_SCRIPT_BYTES + 8192:
                        self._json(413, {"error":"Request size is outside the allowed limit."}); return
                    raw = self.rfile.read(length)
                    body = json.loads(raw.decode("utf-8"))
                    if not isinstance(body, dict) or set(body) != {"name","script_class","target_service","source"}:
                        self._json(400, {"error":"Expected name, script_class, target_service and source."}); return
                    script = validate_roblox_script(body["name"], body["script_class"], body["target_service"], body["source"])
                    result = request_json(endpoint, credential, {"action":"upload_roblox_script", **script})
                    self._json(201, result)
                    return
                if length < 1 or length > MAX_PLAN_BYTES + 8192:
                    self._json(413, {"error":"Request size is outside the allowed limit."}); return
                raw = self.rfile.read(length)
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict) or set(body) != {"name","plan"}:
                    self._json(400, {"error":"Expected name and plan."}); return
                name = body["name"]
                if not isinstance(name, str) or not SAFE_NAME.fullmatch(name):
                    self._json(400, {"error":"Invalid artifact name."}); return
                plan = validate_scene_plan(body["plan"])
                request_result = request_json(endpoint, credential, {"action":"upload_scene_plan","name":name,"plan":plan})
                self._json(201, request_result)
            except (ValueError, UnicodeError, json.JSONDecodeError):
                self._json(400, {"error":"Invalid scene-plan JSON."})
            except Exception:
                self._json(503, {"error":"Lumquo scene plan upload failed."})
    return Handler

def serve_local(base_url: str, credential: str, port: int = 8765):
    if not 1024 <= port <= 65535:
        raise ValueError("Local bridge port must be between 1024 and 65535.")
    token = secrets.token_urlsafe(32)
    keyring_module().set_password(LOCAL_SERVICE, base_url, token)
    server = ThreadingHTTPServer(("127.0.0.1", port), make_local_handler(base_url, credential, token))
    server.daemon_threads = True
    print(f"Lumquo local bridge listening on 127.0.0.1:{port}")
    print("Paste this local-only token into the Blender add-on preferences (shown once):")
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

def main() -> int:
    parser = argparse.ArgumentParser(description="Sync validated Blender scene plans with Lumquo.")
    parser.add_argument("--url", required=True, help="Lumquo HTTPS application URL")
    parser.add_argument("--folder", default=str(Path.home() / "LumquoBridge"))
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("pair", help="Store a one-time credential in the OS credential store")
    serve = commands.add_parser("serve", help="Start a localhost-only Blender connection")
    serve.add_argument("--port", type=int, default=8765)
    sync = commands.add_parser("sync", help="Synchronize scene-plan folders")
    sync.add_argument("--watch", action="store_true")
    sync.add_argument("--interval", type=int, default=15)
    args = parser.parse_args()
    try:
        base_url = normalize_base_url(args.url)
        if args.command == "pair":
            credential = getpass.getpass("Paste one-time Lumquo device credential (hidden): ").strip()
            if not re.fullmatch(r"[A-Za-z0-9_-]{43}", credential):
                raise ValueError("Invalid device credential format.")
            keyring_module().set_password(SERVICE, base_url, credential)
            print("Credential saved in the OS credential store.")
            return 0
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
