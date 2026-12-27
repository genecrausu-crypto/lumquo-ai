import http.client, json, tempfile, threading, unittest
from pathlib import Path
from unittest.mock import patch
from http.server import ThreadingHTTPServer
from lumquo_desktop_bridge import normalize_base_url, validate_scene_plan, make_local_handler, verify_plan_checksum, validate_roblox_script, validate_roblox_playtest_log

PLAN = {"schema_version": 1, "name": "Test Scene", "objects": [
    {"name": "Platform", "primitive": "CUBE", "location": [0, 0, 0],
     "rotation_degrees": [0, 0, 0], "scale": [1, 1, 1], "material": None}
]}

class CompanionContractTests(unittest.TestCase):
    def test_https_is_required(self):
        self.assertEqual(normalize_base_url("https://example.com/"), "https://example.com")
        with self.assertRaises(ValueError):
            normalize_base_url("http://example.com")
    def test_download_checksum_verification(self):
        import hashlib
        payload = json.dumps(PLAN, separators=(",", ":")).encode("utf-8")
        checksum = hashlib.sha256(payload).hexdigest()
        verify_plan_checksum(payload, checksum)
        with self.assertRaises(RuntimeError):
            verify_plan_checksum(payload + b" ", checksum)
        with self.assertRaises(RuntimeError):
            verify_plan_checksum(payload, None)

    def test_roblox_script_contract(self):
        valid = validate_roblox_script("Checkpoint", "Script", "ServerScriptService", "print('safe to review')")
        self.assertEqual(valid["name"], "Checkpoint")
        mapped = validate_roblox_script("GameConfig", "ModuleScript", "ReplicatedStorage", "return {}", "src/shared/GameConfig.lua")
        self.assertEqual(mapped["source_path"], "src/shared/GameConfig.lua")
        for unsafe_path in (
            "src/shared/../GameConfig.lua",
            "src/shared/./GameConfig.lua",
            "src/shared//GameConfig.lua",
            "src/shared\\GameConfig.lua",
            "src/shared/bad<script>.lua",
            "src/shared/" + "x" * 241 + ".lua",
        ):
            with self.subTest(path=unsafe_path), self.assertRaises(ValueError):
                validate_roblox_script("Bad", "ModuleScript", "ReplicatedStorage", "return {}", unsafe_path)
        with self.assertRaises(ValueError):
            validate_roblox_script("Bad", "LocalScript", "ServerScriptService", "print('x')")
        with self.assertRaises(ValueError):
            validate_roblox_script("Bad", "Script", "ServerScriptService", "print('x')\0")
        with self.assertRaises(ValueError):
            validate_roblox_script("Bad", "Script", "ServerScriptService", "x" * (64 * 1024 + 1))

    def test_studio_plugin_imports_only_disabled_review_scripts(self):
        plugin_path = Path(__file__).parents[1] / "roblox" / "LumquoStudioPlugin.lua"
        source = plugin_path.read_text(encoding="utf-8")
        self.assertIn("http://127.0.0.1:8765", source)
        self.assertIn("imported.Disabled = true", source)
        self.assertIn("Lumquo Review", source)
        self.assertIn("item.source_path", source)
        self.assertIn("source path does not match", source)
        self.assertIn('string.find(item.source_path, "//", 1, true)', source)
        self.assertIn('LogService.MessageOut:Connect', source)
        self.assertIn('MAX_LOG_ENTRIES = 80', source)
        self.assertIn('MAX_LOG_BYTES = 24 * 1024', source)
        self.assertIn('REDACTED_API_KEY', source)
        self.assertIn('REDACTED_GITHUB_TOKEN', source)
        self.assertIn('REDACTED_JWT', source)
        self.assertIn('Upload captured playtest log', source)
        self.assertIn('Clear captured playtest log', source)
        self.assertIn('stopErrorCapture()', source)
        self.assertIn('string.split(relative, "/")', source)
        self.assertIn('segment == ".."', source)
        self.assertIn('segment == "."', source)
        self.assertNotIn("loadstring(", source.lower())

    def test_scene_plan_allowlist(self):
        self.assertEqual(validate_scene_plan(PLAN)["schema_version"], 1)
        with self.assertRaises(ValueError):
            validate_scene_plan({**PLAN, "python": "execute"})
        with self.assertRaises(ValueError):
            validate_scene_plan({**PLAN, "objects": [{**PLAN["objects"][0], "primitive": "CUSTOM"}]})
        with self.assertRaises(ValueError):
            validate_scene_plan({**PLAN, "objects": [PLAN["objects"][0], PLAN["objects"][0]]})

    def test_local_api_requires_loopback_token(self):
        token = "local-secret-token-value-that-is-long-enough"
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_local_handler("https://example.com", "device-secret", token))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
            connection.request("GET", "/v1/scene-plans", headers={"X-Lumquo-Local-Token": "wrong"})
            response = connection.getresponse()
            self.assertEqual(response.status, 401)
            response.read()
            connection.close()
            with patch("lumquo_desktop_bridge.request_json", return_value={"scene_plans": []}):
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request("GET", "/v1/scene-plans", headers={"X-Lumquo-Local-Token": token})
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(json.loads(response.read()), {"scene_plans": []})
                connection.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_local_api_lists_roblox_scripts_without_cloud_credentials(self):
        token = "local-secret-token-value-that-is-long-enough"
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_local_handler("https://example.com", "device-secret", token))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch("lumquo_desktop_bridge.request_json", return_value={"scripts": []}):
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request("GET", "/v1/roblox/scripts", headers={"X-Lumquo-Local-Token": token})
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(json.loads(response.read()), {"scripts": []})
                connection.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_local_api_returns_checksummed_inline_roblox_project_file(self):
        import hashlib
        token = "local-secret-token-value-that-is-long-enough"
        source = "return { Version = 1 }"
        item = {
            "id": "test-id", "name": "GameConfig", "version": 1,
            "script_class": "ModuleScript", "target_service": "ReplicatedStorage",
            "source_path": "src/shared/GameConfig.lua", "source": source,
            "checksum": hashlib.sha256(source.encode("utf-8")).hexdigest(),
        }
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_local_handler("https://example.com", "device-secret", token))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch("lumquo_desktop_bridge.request_json", return_value={"scripts": [item]}):
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request("GET", "/v1/roblox/scripts", headers={"X-Lumquo-Local-Token": token})
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                result = json.loads(response.read())
                self.assertEqual(result["scripts"][0]["source"], source)
                self.assertEqual(result["scripts"][0]["source_path"], "src/shared/GameConfig.lua")
                connection.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_local_api_uploads_reviewed_roblox_source(self):
        token = "local-secret-token-value-that-is-long-enough"
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_local_handler("https://example.com", "device-secret", token))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        body = {"name": "Checkpoint", "script_class": "Script", "target_service": "ServerScriptService", "source": "print('review me')"}
        try:
            with patch("lumquo_desktop_bridge.request_json", return_value={"artifact": {"id": "test"}}) as cloud:
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request("POST", "/v1/roblox/scripts", body=json.dumps(body), headers={"X-Lumquo-Local-Token": token, "Content-Type": "application/json"})
                response = connection.getresponse()
                self.assertEqual(response.status, 201)
                self.assertEqual(json.loads(response.read()), {"artifact": {"id": "test"}})
                cloud.assert_called_once()
                connection.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_local_api_rejects_non_loopback_host_header(self):
        token = "local-secret-token-value-that-is-long-enough"
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_local_handler("https://example.com", "device-secret", token))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
            connection.request("GET", "/v1/scene-plans", headers={"Host": "attacker.example", "X-Lumquo-Local-Token": token})
            response = connection.getresponse()
            self.assertEqual(response.status, 403)
            response.read()
            connection.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_folder_layout_is_local_and_explicit(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ("inbox", "outbox", "sent"):
                (root / name).mkdir()
            self.assertTrue(all((root / name).is_dir() for name in ("inbox", "outbox", "sent")))

    def test_validate_roblox_playtest_log_accepts_bounded_error_and_warning_entries(self):
        result = validate_roblox_playtest_log("Roblox Playtest Log 2026-12-27 12-00-00", [{"level": "error", "message": "attempt to index nil"}, {"level": "warning", "message": "deprecated API"}])
        self.assertEqual(len(result["entries"]), 2)

    def test_validate_roblox_playtest_log_rejects_invalid_or_oversized_entries(self):
        cases = [
            ("Roblox Playtest Log 2026-12-27", [{"level": "info", "message": "not allowed"}]),
            ("bad-name", [{"level": "error", "message": "oops"}]),
            ("Roblox Playtest Log 2026-12-27", [{"level": "error", "message": "x" * 501}]),
            ("Roblox Playtest Log 2026-12-27", [{"level": "error", "message": "x"}] * 81),
        ]
        for name, entries in cases:
            with self.subTest(name=name, count=len(entries)):
                with self.assertRaises(ValueError): validate_roblox_playtest_log(name, entries)

    def test_local_api_uploads_validated_roblox_playtest_log(self):
        token = "local-secret-token-value-that-is-long-enough"
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_local_handler("https://example.com", "device-secret", token))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        body = {"name": "Roblox Playtest Log 2026-12-27", "entries": [{"level": "error", "message": "attempt to index nil"}]}
        thread.start()
        try:
            with patch("lumquo_desktop_bridge.request_json", return_value={"artifact": {"id": "test"}}) as cloud:
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request("POST", "/v1/roblox/playtest-logs", body=json.dumps(body), headers={"X-Lumquo-Local-Token": token, "Content-Type": "application/json"})
                response = connection.getresponse()
                self.assertEqual(response.status, 201)
                cloud.assert_called_once()
                self.assertEqual(cloud.call_args.args[2]["action"], "upload_roblox_playtest_log")
                connection.close()
        finally:
            server.shutdown(); server.server_close(); thread.join(timeout=2)

    def test_local_api_rejects_invalid_roblox_playtest_log_without_cloud_upload(self):
        token = "local-secret-token-value-that-is-long-enough"
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_local_handler("https://example.com", "device-secret", token))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        body = {"name": "Roblox Playtest Log 2026-12-27", "entries": [{"level": "info", "message": "not permitted"}]}
        thread.start()
        try:
            with patch("lumquo_desktop_bridge.request_json") as cloud:
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request("POST", "/v1/roblox/playtest-logs", body=json.dumps(body), headers={"X-Lumquo-Local-Token": token, "Content-Type": "application/json"})
                response = connection.getresponse()
                self.assertEqual(response.status, 400)
                cloud.assert_not_called()
                connection.close()
        finally:
            server.shutdown(); server.server_close(); thread.join(timeout=2)

if __name__ == "__main__":
    unittest.main()
