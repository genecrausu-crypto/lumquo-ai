import { describe, expect, it } from "vitest";
import { validateDesktopBridgeScenePlan } from "@/lib/desktop-bridge-scene-plan";

const validPlan = {
  schema_version: 1,
  name: "Bridge Test Scene",
  objects: [{
    name: "Main Platform", primitive: "CUBE",
    location: [0, 0, 2], rotation_degrees: [0, 0, 0], scale: [2, 2, 0.5],
    material: { name: "Platform", base_color: "#B8C7D9", metallic: 0.1, roughness: 0.7 },
  }],
};

describe("desktop bridge scene plan validation", () => {
  it("accepts bounded Blender v1 primitive plans", () => {
    expect(validateDesktopBridgeScenePlan(validPlan).objects).toHaveLength(1);
  });
  it("rejects extra fields and unsupported primitives", () => {
    expect(() => validateDesktopBridgeScenePlan({ ...validPlan, objects: [{ ...validPlan.objects[0], python: "run" }] })).toThrow();
    expect(() => validateDesktopBridgeScenePlan({ ...validPlan, objects: [{ ...validPlan.objects[0], primitive: "CUSTOM" }] })).toThrow();
  });
  it("rejects duplicate names and unsafe transforms", () => {
    expect(() => validateDesktopBridgeScenePlan({ ...validPlan, objects: [validPlan.objects[0], validPlan.objects[0]] })).toThrow("unique");
    expect(() => validateDesktopBridgeScenePlan({ ...validPlan, objects: [{ ...validPlan.objects[0], location: [0, Number.POSITIVE_INFINITY, 0] }] })).toThrow();
    expect(() => validateDesktopBridgeScenePlan({ ...validPlan, objects: [{ ...validPlan.objects[0], scale: [0, 1, 1] }] })).toThrow();
  });
  it("limits plans to 100 objects", () => {
    expect(() => validateDesktopBridgeScenePlan({ ...validPlan, objects: Array.from({ length: 101 }, (_, i) => ({ ...validPlan.objects[0], name: `Object ${i}` })) })).toThrow();
  });
});
