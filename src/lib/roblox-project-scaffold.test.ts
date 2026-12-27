import { describe, expect, it } from "vitest";
import { createRobloxProjectScaffold } from "@/lib/roblox-project-scaffold";

describe("Roblox Rojo project scaffold", () => {
  it("creates a valid Rojo DataModel tree and editable obby source files", () => {
    const scaffold = createRobloxProjectScaffold("Forest Obby");
    const byPath = new Map(scaffold.files.map((file) => [file.path, file.content]));
    const project = JSON.parse(byPath.get("default.project.json")!);
    const blenderPlanContent = byPath.get("blender/obby-blockout.scene.json")!;
    const blenderPlan = JSON.parse(blenderPlanContent);

    expect(scaffold.projectName).toBe("Forest Obby");
    expect(project.name).toBe("Forest Obby");
    expect(blenderPlan.schema_version).toBe(1);
    expect(blenderPlan.objects).toHaveLength(13);
    expect(blenderPlanContent.endsWith("\n")).toBe(true);
    expect(project.tree.$className).toBe("DataModel");
    expect(project.tree.ServerScriptService.$path).toBe("src/server");
    expect(project.tree.ReplicatedStorage.Shared.$path).toBe("src/shared");
    expect(project.tree.StarterPlayer.StarterPlayerScripts.$path).toBe("src/client");
    expect(byPath.has("src/server/Bootstrap.server.lua")).toBe(true);
    expect(byPath.has("src/server/Obby.server.lua")).toBe(true);
    expect(byPath.has("src/client/Bootstrap.client.lua")).toBe(true);
    expect(byPath.has("src/shared/GameConfig.lua")).toBe(true);
  });

  it("keeps progression server-owned and documents the unverified Studio boundary", () => {
    const scaffold = createRobloxProjectScaffold("Test Game");
    const server = scaffold.files.find((file) => file.path === "src/server/Obby.server.lua")!.content;
    const client = scaffold.files.find((file) => file.path === "src/client/Bootstrap.client.lua")!.content;
    const readme = scaffold.files.find((file) => file.path === "README.md")!.content;

    expect(server).toContain('player:SetAttribute("Checkpoint", checkpointIndex)');
    expect(server).toContain("finishPad.Touched");
    expect(client).toContain("progressEvent.OnClientEvent");
    expect(readme).toContain("not a verified playable release");
    expect(readme).toContain("No place has been published");
  });

  it("rejects empty, oversized and control-character project names", () => {
    expect(() => createRobloxProjectScaffold("  ")).toThrow("Project name");
    expect(() => createRobloxProjectScaffold("x".repeat(81))).toThrow("Project name");
    expect(() => createRobloxProjectScaffold("bad\nname")).toThrow("Project name");
    expect(() => createRobloxProjectScaffold("\nname")).toThrow("Project name");
  });
});
