import { describe, expect, it } from "vitest";
import { createRobloxProjectScaffold } from "@/lib/roblox-project-scaffold";

describe("Roblox Rojo project scaffold", () => {
  it("creates a valid Rojo DataModel tree and editable starter source files", () => {
    const scaffold = createRobloxProjectScaffold("Forest Obby");
    const byPath = new Map(scaffold.files.map((file) => [file.path, file.content]));
    const project = JSON.parse(byPath.get("default.project.json")!);

    expect(scaffold.projectName).toBe("Forest Obby");
    expect(project.name).toBe("Forest Obby");
    expect(project.tree.$className).toBe("DataModel");
    expect(project.tree.ServerScriptService.$path).toBe("src/server");
    expect(project.tree.ReplicatedStorage.Shared.$path).toBe("src/shared");
    expect(project.tree.StarterPlayer.StarterPlayerScripts.$path).toBe("src/client");
    expect(byPath.has("src/server/Bootstrap.server.lua")).toBe(true);
    expect(byPath.has("src/client/Bootstrap.client.lua")).toBe(true);
    expect(byPath.has("src/shared/GameConfig.lua")).toBe(true);
  });

  it("keeps the scaffold explicit about server authority and unverified Studio execution", () => {
    const scaffold = createRobloxProjectScaffold("Test Game");
    const server = scaffold.files.find((file) => file.path.endsWith(".server.lua"))!.content;
    const readme = scaffold.files.find((file) => file.path === "README.md")!.content;

    expect(server).toContain("authoritative game state on the server");
    expect(readme).toContain("has not been run or tested in Roblox Studio");
    expect(readme).toContain("No place has been published");
  });

  it("rejects empty, oversized and control-character project names", () => {
    expect(() => createRobloxProjectScaffold("  ")).toThrow("Project name");
    expect(() => createRobloxProjectScaffold("x".repeat(81))).toThrow("Project name");
    expect(() => createRobloxProjectScaffold("bad\nname")).toThrow("Project name");
  });
});
