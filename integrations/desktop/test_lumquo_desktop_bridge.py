import http.client, io, json, tempfile, threading, unittest
from pathlib import Path
from unittest.mock import patch
from http.server import ThreadingHTTPServer
import mod_manager
from lumquo_desktop_bridge import normalize_base_url, validate_scene_plan, make_local_handler, verify_plan_checksum, validate_roblox_script, validate_roblox_playtest_log, _receive_mod_zip, main

PLAN = {"schema_version": 1, "name": "Test Scene", "objects": [
    {"name": "Platform", "primitive": "CUBE", "location": [0, 0, 0],
     "rotation_degrees": [0, 0, 0], "scale": [1, 1, 1], "material": None}
]}

class CompanionContractTests(unittest.TestCase):
    def test_https_site_origin_is_required(self):
        self.assertEqual(normalize_base_url("https://example.com/"), "https://example.com")
        self.assertEqual(normalize_base_url("https://EXAMPLE.COM:443/"), "https://example.com")
        self.assertEqual(normalize_base_url("https://example.com:8443"), "https://example.com:8443")
        self.assertEqual(normalize_base_url("https://[::1]:8443"), "https://[::1]:8443")
        for unsafe in (
            "http://example.com",
            "https://example.com/app",
            "https://example.com/?next=/",
            "https://example.com#fragment",
            "https://user@example.com",
            "https://example.com:99999",
            "https://example.com:",
            "https://example.com:0",
            "https://example.com" + chr(13) + chr(10) + "X-Test: injected",
            " https://example.com",
        ):
            with self.subTest(url=unsafe), self.assertRaises(ValueError):
                normalize_base_url(unsafe)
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



class GameModManagerLocalBridgeTests(unittest.TestCase):
    def setUp(self):
        self.token = "local-secret-token-value-that-is-long-enough"
        self.origin = "https://lumquo.example"
        self.game = mod_manager.SteamGameInstall(
            id="7-days-to-die",
            installation_id="7dtd-0123456789abcdef",
            name="7 Days to Die",
            path="/local/steamapps/common/7 Days To Die",
            mods_directory_exists=True,
            steam_library="/local/Steam",
        )
        self.server = ThreadingHTTPServer(
            ("127.0.0.1", 0),
            make_local_handler(self.origin, None, self.token),
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        request_headers = {"X-Lumquo-Local-Token": self.token, "Origin": self.origin}
        request_headers.update(headers or {})
        connection.request(method, path, body=body, headers=request_headers)
        response = connection.getresponse()
        payload = response.read()
        result = json.loads(payload) if payload and response.getheader("Content-Type", "").startswith("application/json") else None
        status = response.status
        response_headers = dict(response.getheaders())
        connection.close()
        return status, result, response_headers


    def test_local_mod_manager_routes_work_without_cloud_pairing_credential(self):
        with patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)):
            status, body, _ = self.request("GET", "/v1/mod-manager/games")
        self.assertEqual(status, 200)
        self.assertEqual(body["games"][0]["installation_id"], self.game.installation_id)

    def test_install_list_route_exposes_only_sanitized_recovery_summaries(self):
        recovery = ({
            "install_id": "a" * 32,
            "recovery_type": "install",
            "status": "rollback_required",
            "failed_file_count": 1,
            "failed_files": ["config.xml"],
            "failed_files_truncated": False,
        },)
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.list_managed_mod_installs", return_value=()) as installs,
            patch("lumquo_desktop_bridge.mod_manager.list_mod_install_recovery_records", return_value=recovery) as recoveries,
        ):
            status, body, _ = self.request(
                "GET",
                "/v1/mod-manager/installs?installation_id=" + self.game.installation_id,
            )
        self.assertEqual(status, 200)
        self.assertEqual(body["installs"], [])
        self.assertEqual(body["recovery_records"], list(recovery))
        self.assertFalse(body["recovery_records_truncated"])
        self.assertNotIn("path", body["recovery_records"][0])
        installs.assert_called_once_with(self.game.path)
        recoveries.assert_called_once_with(self.game.path)

    def test_install_list_route_caps_recovery_records_and_reports_truncation(self):
        recovery = tuple({
            "install_id": f"{index:032x}",
            "recovery_type": "install",
            "status": "rollback_required",
            "failed_file_count": 1,
            "failed_files": [f"file-{index}.xml"],
            "failed_files_truncated": False,
        } for index in range(51))
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.list_managed_mod_installs", return_value=()),
            patch("lumquo_desktop_bridge.mod_manager.list_mod_install_recovery_records", return_value=recovery),
        ):
            status, body, _ = self.request(
                "GET",
                "/v1/mod-manager/installs?installation_id=" + self.game.installation_id,
            )

        self.assertEqual(status, 200)
        self.assertEqual(len(body["recovery_records"]), 50)
        self.assertEqual(body["recovery_records"], list(recovery[:50]))
        self.assertTrue(body["recovery_records_truncated"])

    def test_cloud_backed_routes_remain_disabled_without_device_pairing(self):
        with patch("lumquo_desktop_bridge.request_json") as cloud:
            status, body, _ = self.request("GET", "/v1/roblox/scripts")
        self.assertEqual(status, 403)
        self.assertIn("paired Lumquo desktop device", body["error"])
        cloud.assert_not_called()

    def test_exact_lumquo_origin_preflight_is_allowed(self):
        status, _, headers = self.request(
            "OPTIONS",
            "/v1/mod-manager/games",
            headers={
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "x-lumquo-local-token",
            },
        )
        self.assertEqual(status, 204)
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), self.origin)
        self.assertIn("X-Lumquo-Local-Token", headers.get("Access-Control-Allow-Headers", ""))

    def test_untrusted_web_origin_is_rejected(self):
        status, _, _ = self.request(
            "OPTIONS",
            "/v1/mod-manager/games",
            headers={
                "Origin": "https://attacker.example",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "x-lumquo-local-token",
            },
        )
        self.assertEqual(status, 403)

    def test_untrusted_origin_cannot_call_local_api_even_with_valid_token(self):
        for origin in ("https://attacker.example", "null"):
            with self.subTest(origin=origin):
                status, _, headers = self.request(
                    "GET",
                    "/v1/mod-manager/games",
                    headers={"Origin": origin},
                )
                self.assertEqual(status, 403)
                self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_game_list_returns_only_steam_registered_7dtd_paths(self):
        with patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)):
            status, body, headers = self.request("GET", "/v1/mod-manager/games")
        self.assertEqual(status, 200)
        self.assertEqual(body["games"][0]["installation_id"], self.game.installation_id)
        self.assertNotIn("path", body["games"][0])
        self.assertNotIn("steam_library", body["games"][0])
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), self.origin)

    def test_inventory_uses_only_discovered_installation_id(self):
        inventory = mod_manager.ModInventory(
            schema_version=1,
            files=(mod_manager.InventoryEntry(path="Mods/Example/ModInfo.xml", size_bytes=7),),
            file_count=1,
            total_bytes=7,
        )
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.scan_mod_inventory", return_value=inventory) as scan,
        ):
            status, body, _ = self.request("GET", "/v1/mod-manager/inventory?installation_id=" + self.game.installation_id)
        self.assertEqual(status, 200)
        self.assertEqual(body["inventory"]["files"][0]["path"], "Mods/Example/ModInfo.xml")
        self.assertNotIn("path", body["game"])
        scan.assert_called_once_with(self.game.path)



    def test_mod_metadata_route_returns_only_read_only_metadata_for_discovered_game(self):
        inspection = {"schema_version": 1, "mods": [{"folder": "Example", "name": "Example Mod", "version": "1.0", "dependencies": [], "metadata_status": "read", "warnings": []}], "mod_count": 1}
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.inspect_installed_mods", return_value=inspection) as inspect,
        ):
            status, body, _ = self.request("GET", "/v1/mod-manager/mods?installation_id=" + self.game.installation_id)
        self.assertEqual(status, 200)
        self.assertEqual(body["inspection"], inspection)
        self.assertNotIn("path", body["game"])
        inspect.assert_called_once_with(self.game.path)

    def test_mod_metadata_route_returns_empty_result_when_game_has_no_mods_folder(self):
        game_without_mods = mod_manager.SteamGameInstall(
            id="7-days-to-die", installation_id="7dtd-0123456789abcdef",
            name="7 Days to Die", path="/local/game", mods_directory_exists=False,
            steam_library="/local/Steam",
        )
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(game_without_mods,)),
            patch("lumquo_desktop_bridge.mod_manager.inspect_installed_mods") as inspect,
        ):
            status, body, _ = self.request("GET", "/v1/mod-manager/mods?installation_id=" + game_without_mods.installation_id)
        self.assertEqual(status, 200)
        self.assertEqual(body["inspection"], {"schema_version": 1, "mods": [], "mod_count": 0})
        inspect.assert_not_called()

    def test_inventory_returns_empty_list_when_game_has_no_mods_folder(self):
        game_without_mods = mod_manager.SteamGameInstall(
            id="7-days-to-die",
            installation_id="7dtd-0123456789abcdef",
            name="7 Days to Die",
            path="/local/steamapps/common/7 Days To Die",
            mods_directory_exists=False,
            steam_library="/local/Steam",
        )
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(game_without_mods,)),
            patch("lumquo_desktop_bridge.mod_manager.scan_mod_inventory") as scan,
        ):
            status, body, _ = self.request(
                "GET", "/v1/mod-manager/inventory?installation_id=" + game_without_mods.installation_id
            )
        self.assertEqual(status, 200)
        self.assertEqual(body["inventory"], {"schema_version": 1, "files": [], "file_count": 0, "total_bytes": 0})
        scan.assert_not_called()

    def test_rejects_arbitrary_game_paths_and_duplicate_query_parameters(self):
        with patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)):
            status, _, _ = self.request(
                "GET",
                "/v1/mod-manager/inventory?installation_id=" + self.game.installation_id + "&path=C%3A%5C",
            )
            self.assertEqual(status, 400)
            status, _, _ = self.request(
                "GET",
                "/v1/mod-manager/inventory?installation_id=" + self.game.installation_id
                + "&installation_id=" + self.game.installation_id,
            )
            self.assertEqual(status, 400)

    def test_zip_preview_receives_bounded_temp_archive_and_detected_game_only(self):
        preview = mod_manager.ModInstallPreview(
            schema_version=1,
            game_id="7-days-to-die",
            status="ready",
            reason=None,
            mod_folders=("Mods/Example",),
            files=(mod_manager.PlannedInstallFile(
                path="Mods/Example/ModInfo.xml",
                archive_path="Example/ModInfo.xml",
                size_bytes=7,
                operation="create",
                backup_required=False,
            ),),
            ignored_entries=(),
            conflicts=(),
            file_count=1,
            total_bytes=7,
            overwrite_count=0,
            approval_required=True,
        )
        observed = {}

        def preview_archive(archive, game_root, overwrite_existing=False):
            archive = Path(archive)
            observed.update({
                "archive_exists": archive.is_file(),
                "archive_bytes": archive.read_bytes(),
                "game_root": game_root,
                "overwrite_existing": overwrite_existing,
            })
            return preview

        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.create_mod_archive_preview", side_effect=preview_archive),
        ):
            status, body, _ = self.request(
                "POST",
                "/v1/mod-manager/plan?installation_id=" + self.game.installation_id + "&overwrite_existing=false",
                body=b"PK\x03\x04fake-zip",
                headers={"Content-Type": "application/zip"},
            )
        self.assertEqual(status, 200)
        self.assertEqual(body["preview"]["status"], "ready")
        self.assertTrue(observed["archive_exists"])
        self.assertEqual(observed["archive_bytes"], b"PK\x03\x04fake-zip")
        self.assertEqual(observed["game_root"], self.game.path)
        self.assertFalse(observed["overwrite_existing"])

    def test_install_requires_exact_approval_and_never_uses_cloud_or_arbitrary_paths(self):
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.install_mod_archive") as install,
        ):
            status, _, _ = self.request(
                "POST",
                "/v1/mod-manager/install?installation_id=" + self.game.installation_id,
                body=b"PK\x03\x04fake-zip",
                headers={"Content-Type": "application/zip"},
            )
            self.assertEqual(status, 403)
            install.assert_not_called()

    def test_approved_install_calls_local_installer_and_cleans_temp_archive(self):
        result = mod_manager.ModInstallResult(
            status="installed", install_id="0123456789abcdef0123456789abcdef",
            game_id="7-days-to-die", installed_files=("Mods/Example/ModInfo.xml",),
            installed_bytes=7, backup_count=0, restart_required=True,
        )
        observed = {}

        def install_archive(archive, game_root, overwrite_existing=False, approved=False):
            archive = Path(archive)
            observed.update({
                "path": str(archive),
                "exists": archive.is_file(),
                "bytes": archive.read_bytes(),
                "game_root": game_root,
                "overwrite": overwrite_existing,
                "approved": approved,
            })
            return result

        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.install_mod_archive", side_effect=install_archive),
        ):
            status, body, _ = self.request(
                "POST",
                "/v1/mod-manager/install?installation_id=" + self.game.installation_id + "&overwrite_existing=true",
                body=b"PK\x03\x04fake-zip",
                headers={
                    "Content-Type": "application/zip",
                    "X-Lumquo-Install-Approval": "INSTALL 7 DAYS TO DIE",
                },
            )
        self.assertEqual(status, 201)
        self.assertEqual(body["installation"]["install_id"], result.install_id)
        self.assertTrue(observed["exists"])
        self.assertEqual(observed["bytes"], b"PK\x03\x04fake-zip")
        self.assertEqual(observed["game_root"], self.game.path)
        self.assertTrue(observed["overwrite"])
        self.assertTrue(observed["approved"])
        self.assertFalse(Path(observed["path"]).exists())

    def test_approved_uninstall_calls_manifest_scoped_local_uninstaller(self):
        result = mod_manager.ModUninstallResult(
            status="uninstalled", install_id="0123456789abcdef0123456789abcdef",
            game_id="7-days-to-die", removed_files=("Mods/Example/ModInfo.xml",),
            restored_files=0, retained_backups=0,
        )
        body = json.dumps({
            "installation_id": self.game.installation_id,
            "install_id": result.install_id,
        })
        with (
            patch("lumquo_desktop_bridge.mod_manager.discover_7dtd_installations", return_value=(self.game,)),
            patch("lumquo_desktop_bridge.mod_manager.uninstall_mod_install", return_value=result) as uninstall,
        ):
            status, response, _ = self.request(
                "POST", "/v1/mod-manager/uninstall", body=body,
                headers={
                    "Content-Type": "application/json",
                    "X-Lumquo-Install-Approval": "UNINSTALL 7 DAYS TO DIE",
                },
            )
        self.assertEqual(status, 200)
        self.assertEqual(response["uninstall"]["status"], "uninstalled")
        uninstall.assert_called_once_with(self.game.path, result.install_id, approved=True)



class DesktopBridgeServeCommandTests(unittest.TestCase):
    def test_serve_starts_local_server_without_cloud_device_pairing(self):
        with (
            patch("lumquo_desktop_bridge.keyring_module") as keyring,
            patch("lumquo_desktop_bridge.serve_local") as serve,
        ):
            keyring.return_value.get_password.return_value = None
            result = main(["--url", "https://lumquo.example", "serve", "--port", "8877"])
        self.assertEqual(result, 0)
        serve.assert_called_once_with("https://lumquo.example", None, 8877)

    def test_serve_reuses_paired_cloud_device_credential_when_present(self):
        with (
            patch("lumquo_desktop_bridge.keyring_module") as keyring,
            patch("lumquo_desktop_bridge.serve_local") as serve,
        ):
            keyring.return_value.get_password.return_value = "device-credential"
            result = main(["--url", "https://lumquo.example", "serve"])
        self.assertEqual(result, 0)
        serve.assert_called_once_with("https://lumquo.example", "device-credential", 8765)



class ModArchiveUploadBoundaryTests(unittest.TestCase):
    def make_handler(self, body=b"", content_length=None, content_type="application/zip", transfer_encoding=None):
        headers = {}
        if content_length is not None:
            headers["Content-Length"] = content_length
        if content_type is not None:
            headers["Content-Type"] = content_type
        if transfer_encoding is not None:
            headers["Transfer-Encoding"] = transfer_encoding
        return type("FakeHandler", (), {"headers": headers, "rfile": io.BytesIO(body)})()

    def test_receives_exact_bounded_zip_body(self):
        payload = b"PK\\x03\\x04test archive bytes"
        handler = self.make_handler(
            body=payload,
            content_length=str(len(payload)),
            content_type="application/zip; charset=binary",
        )
        archive = _receive_mod_zip(handler)
        try:
            self.assertTrue(archive.is_file())
            self.assertEqual(archive.read_bytes(), payload)
        finally:
            archive.unlink(missing_ok=True)

    def test_rejects_chunked_and_non_zip_uploads_before_creating_temp_files(self):
        cases = (
            self.make_handler(body=b"PK", content_length="2", transfer_encoding="chunked"),
            self.make_handler(body=b"PK", content_length="2", content_type="application/octet-stream"),
        )
        for handler in cases:
            with self.subTest(headers=handler.headers), patch("lumquo_desktop_bridge.tempfile.mkstemp") as create_temp:
                with self.assertRaises(ValueError):
                    _receive_mod_zip(handler)
                create_temp.assert_not_called()

    def test_rejects_missing_malformed_empty_and_oversized_content_lengths(self):
        invalid_lengths = (None, "", "0", "-1", "+2", "1.5", " 2", "1" * 11,
                           str(mod_manager.MAX_ARCHIVE_BYTES + 1))
        for length in invalid_lengths:
            handler = self.make_handler(body=b"PK", content_length=length)
            with self.subTest(content_length=length), patch("lumquo_desktop_bridge.tempfile.mkstemp") as create_temp:
                with self.assertRaises(ValueError):
                    _receive_mod_zip(handler)
                create_temp.assert_not_called()

    def test_truncated_upload_removes_partial_temporary_archive(self):
        with tempfile.TemporaryDirectory() as temporary:
            real_mkstemp = tempfile.mkstemp

            def create_temp(**kwargs):
                return real_mkstemp(dir=temporary, **kwargs)

            handler = self.make_handler(body=b"PK", content_length="4")
            with patch("lumquo_desktop_bridge.tempfile.mkstemp", side_effect=create_temp):
                with self.assertRaisesRegex(ValueError, "ended before Content-Length"):
                    _receive_mod_zip(handler)

            self.assertEqual(list(Path(temporary).iterdir()), [])

if __name__ == "__main__":
    unittest.main()
