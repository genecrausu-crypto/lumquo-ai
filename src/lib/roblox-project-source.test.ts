import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { mapRobloxProjectSourceFile } from "@/lib/roblox-project-source";

describe("Roblox project source mapping", () => {
  it("maps server, client, and shared Luau files to safe Studio destinations", () => {
    expect(mapRobloxProjectSourceFile("src/server/Obby.server.lua", "print('server')")).toMatchObject({ name: "Obby", script_class: "Script", target_service: "ServerScriptService" });
    expect(mapRobloxProjectSourceFile("src/client/Hud.client.lua", "print('client')")).toMatchObject({ name: "Hud", script_class: "LocalScript", target_service: "StarterPlayerScripts" });
    expect(mapRobloxProjectSourceFile("src/shared/Config.lua", "return {}")).toMatchObject({ name: "Config", script_class: "ModuleScript", target_service: "ReplicatedStorage" });
  });

  it("checksums the exact source sent to Studio", () => {
    const source = "return { speed = 16 }";
    expect(mapRobloxProjectSourceFile("src/shared/Config.lua", source)?.checksum)
      .toBe(createHash("sha256").update(source, "utf8").digest("hex"));
  });

  it("rejects traversal, unsupported roots, and unsafe path segments", () => {
    for (const path of ["../server/Bad.lua", "src/server/../Bad.lua", "src/server//Bad.lua", "src/server/./Bad.lua", "src/plugins/Bad.lua", "src/server/Bad.txt", "src/server/Bad\\name.lua"]) {
      expect(mapRobloxProjectSourceFile(path, "print('x')"), path).toBeNull();
    }
  });

  it("rejects empty, NUL-containing, and oversized source while allowing the size boundary", () => {
    expect(mapRobloxProjectSourceFile("src/server/Empty.lua", "")).toBeNull();
    expect(mapRobloxProjectSourceFile("src/server/Nul.lua", "bad\0source")).toBeNull();
    expect(mapRobloxProjectSourceFile("src/server/Large.lua", "x".repeat(64 * 1024 + 1))).toBeNull();
    expect(mapRobloxProjectSourceFile("src/server/Boundary.lua", "x".repeat(64 * 1024))).not.toBeNull();
  });

  it("rejects unsafe script names and excessive paths", () => {
    expect(mapRobloxProjectSourceFile("src/server/bad<script>.lua", "print('x')")).toBeNull();
    expect(mapRobloxProjectSourceFile("src/server/" + "x".repeat(240) + ".lua", "print('x')")).toBeNull();
  });
});
