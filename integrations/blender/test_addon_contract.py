import pathlib
import unittest

SOURCE = pathlib.Path(__file__).with_name("lumquo_scene_builder.py").read_text(encoding="utf-8")

class BlenderAddonContractTests(unittest.TestCase):
    def test_no_dynamic_execution_or_network_client(self):
        for token in ("exec(", "eval(", "subprocess", "socket", "requests."):
            self.assertNotIn(token, SOURCE)

    def test_live_transport_is_loopback_and_token_authenticated(self):
        self.assertIn('LOCAL_BRIDGE_URL="http://127.0.0.1:8765"', SOURCE)
        self.assertIn("X-Lumquo-Local-Token", SOURCE)
        self.assertIn("urllib.request.urlopen(request,timeout=30)", SOURCE)
        self.assertIn("lumquo.pull_live", SOURCE)
        self.assertIn("lumquo.push_live", SOURCE)

    def test_contract_is_bounded_and_allowlisted(self):
        for token in ('"schema_version"', "MAX_OBJECTS=100", "MAX_FILE_BYTES=256*1024", "ALLOWED_PRIMITIVES", "validate_plan(plan)"):
            self.assertIn(token, SOURCE)

    def test_partial_object_creation_is_rolled_back(self):
        self.assertIn("before=set(bpy.data.objects)", SOURCE)
        self.assertIn("for created in set(bpy.data.objects)-before:", SOURCE)
        self.assertIn("bpy.data.objects.remove(created,do_unlink=True)", SOURCE)

    def test_round_trip_export_is_allowlisted_and_bounded(self):
        for token in ("lumquo_primitive", "selected_scene_plan", "MAX_OBJECTS", "MAX_FILE_BYTES", "validate_plan(plan)", "lumquo.export_scene"):
            self.assertIn(token, SOURCE)
        self.assertIn("Export Selected to Lumquo", SOURCE)
        self.assertIn('open(path,"x"', SOURCE)
        self.assertIn("obj.matrix_world.decompose()", SOURCE)
        self.assertIn("mirrored or zero world scale", SOURCE)

    def test_source_compiles_without_importing_blender(self):
        compile(SOURCE, "lumquo_scene_builder.py", "exec")

if __name__ == "__main__":
    unittest.main()
