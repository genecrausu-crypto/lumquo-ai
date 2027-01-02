import { describe, expect, it } from "vitest";
import { createRobloxObbyBlenderScenePlan } from "@/lib/roblox-obby-blender-plan";

const checkpoints = [
  [0, 4, 0],
  [0, 4, 48],
  [24, 4, 96],
  [48, 4, 144],
] as const;
const finishPosition = [48, 4, 192] as const;

describe("Roblox obby Blender scene plan", () => {
  it("creates a valid v1 plan with the course pads and connecting jumps", () => {
    const plan = createRobloxObbyBlenderScenePlan({ checkpoints, finishPosition });
    expect(plan.schema_version).toBe(1);
    expect(plan.name).toBe("Lumquo Roblox Obby Blockout");
    expect(plan.objects).toHaveLength(13);
    expect(plan.objects[0]?.name).toBe("Start Platform");
    expect(plan.objects[0]?.location).toEqual([0, 0, 4]);
    expect(plan.objects[0]?.scale).toEqual([9, 9, 1]);
    expect(plan.objects.at(-1)?.name).toBe("Path 4 Step 2");
    expect(plan.objects.every((object) => object.primitive === "CUBE")).toBe(true);
    expect(plan.objects.every((object) => object.material.base_color.startsWith("#"))).toBe(true);
  });

  it("uses Blender's Z-up coordinate convention and follows the Roblox course layout", () => {
    const plan = createRobloxObbyBlenderScenePlan({ checkpoints, finishPosition });
    expect(plan.objects.find((object) => object.name === "Checkpoint 2")?.location).toEqual([0, 48, 4]);
    expect(plan.objects.find((object) => object.name === "Finish Platform")?.location).toEqual([48, 192, 4]);
  });

  it("rejects too few checkpoints and unsafe numeric coordinates", () => {
    expect(() => createRobloxObbyBlenderScenePlan({
      checkpoints: [[0, 0, 0]],
      finishPosition,
    })).toThrow("2–20 checkpoints");
    expect(() => createRobloxObbyBlenderScenePlan({
      checkpoints: [[0, 0, Number.POSITIVE_INFINITY], [0, 0, 10]],
      finishPosition,
    })).toThrow("finite values");
  });
});
