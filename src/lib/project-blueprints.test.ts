import { describe, expect, it } from "vitest";
import {
  PROJECT_BLUEPRINTS,
  getProjectBlueprint,
  instantiateProjectBlueprint,
  type ProjectBlueprintId,
} from "@/lib/project-blueprints";

describe("project blueprints", () => {
  it("provides unique, non-empty starter templates", () => {
    const ids = PROJECT_BLUEPRINTS.map((blueprint) => blueprint.id);
    expect(ids).toEqual(["youtube_short", "game_project", "website_app", "general_project"]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const blueprint of PROJECT_BLUEPRINTS) {
      expect(blueprint.label.trim().length).toBeGreaterThan(0);
      expect(blueprint.steps.length).toBeGreaterThan(1);
      expect(blueprint.steps.every((step) => Boolean(step.title.trim() && step.description.trim()))).toBe(true);
      expect(blueprint.steps.every((step) => step.specialist_role.trim().length > 0)).toBe(true);
    }
  });

  it("keeps every dependency within the same ordered plan and avoids cycles", () => {
    for (const blueprint of PROJECT_BLUEPRINTS) {
      blueprint.steps.forEach((step, index) => {
        for (const dependencyIndex of step.dependsOn) {
          expect(Number.isInteger(dependencyIndex)).toBe(true);
          expect(dependencyIndex).toBeGreaterThanOrEqual(0);
          expect(dependencyIndex).toBeLessThan(index);
        }
      });
    }
  });

  it("includes the shared project brief in each generated task", () => {
    const brief = "A funny 30-second deep-sea science video.";
    const tasks = instantiateProjectBlueprint("youtube_short", brief);
    expect(tasks).toHaveLength(getProjectBlueprint("youtube_short").steps.length);
    expect(tasks.every((task) => task.description.includes(brief))).toBe(true);
  });

  it("routes code proposals to ChatGPT for review instead of the paused paid worker", () => {
    for (const id of ["game_project", "website_app"] as const) {
      const codeTasks = instantiateProjectBlueprint(id).filter((task) => task.output_mode === "code");
      expect(codeTasks.length).toBeGreaterThan(0);
      expect(codeTasks.every((task) => task.assigned_to === "chatgpt" && task.specialist_role === "coder")).toBe(true);
    }
    const game = instantiateProjectBlueprint("game_project");
    expect(game.some((task) => task.title.toLowerCase().includes("test") && task.assigned_to === "human")).toBe(true);
  });

  it("plans a Blender-to-Roblox asset handoff without pretending the connectors are available", () => {
    const game = instantiateProjectBlueprint("game_project");
    const blenderPlan = game.findIndex((task) => task.title === "Create the Blender asset production plan");
    const blenderAssets = game.findIndex((task) => task.title === "Create and validate Blender assets");
    const studioAssembly = game.findIndex((task) => task.title === "Integrate assets and assemble the playable scene");
    const runtimeTests = game.findIndex((task) => task.title === "Create the test plan and resolve defects");

    expect(blenderPlan).toBeGreaterThan(-1);
    expect(blenderAssets).toBe(blenderPlan + 1);
    expect(game[blenderPlan]?.specialist_role).toBe("3d_artist");
    expect(game[blenderPlan]?.assigned_to).toBe("chatgpt");
    expect(game[blenderAssets]?.assigned_to).toBe("human");
    expect(game[blenderAssets]?.dependsOn).toEqual([blenderPlan]);
    expect(game[studioAssembly]?.dependsOn).toContain(blenderAssets);
    expect(game[studioAssembly]?.description).toContain("Roblox Studio");
    expect(game[studioAssembly]?.description).toContain("real permission-scoped Studio integration");
    expect(game[runtimeTests]?.dependsOn).toEqual([studioAssembly]);
  });

  it("does not inject an empty brief or mutate the source template dependencies", () => {
    const blueprintId: ProjectBlueprintId = "general_project";
    const original = getProjectBlueprint(blueprintId).steps[1]!.dependsOn.slice();
    const tasks = instantiateProjectBlueprint(blueprintId, "  ");
    tasks[1]!.dependsOn.push(99);
    expect(tasks[1]!.description).not.toContain("Project brief (source of truth)");
    expect(getProjectBlueprint(blueprintId).steps[1]!.dependsOn).toEqual(original);
  });
});
