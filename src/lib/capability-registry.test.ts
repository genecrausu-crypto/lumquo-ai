import { describe, expect, it } from "vitest";
import {
  getCapabilitiesByCategory,
  getCapabilityCounts,
  LUMQUO_CAPABILITIES,
} from "@/lib/capability-registry";

describe("Lumquo capability registry", () => {
  it("uses unique IDs and complete user-facing descriptions", () => {
    const ids = LUMQUO_CAPABILITIES.map((capability) => capability.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const capability of LUMQUO_CAPABILITIES) {
      expect(capability.name.trim().length).toBeGreaterThan(0);
      expect(capability.summary.trim().length).toBeGreaterThan(0);
      expect(capability.boundary.trim().length).toBeGreaterThan(0);
    }
  });

  it("marks unavailable execution integrations explicitly", () => {
    for (const id of ["browser_operator", "game_engine_execution", "game_mod_manager", "background_orchestration", "true_video_generation", "voice_audio"]) {
      expect(LUMQUO_CAPABILITIES.find((capability) => capability.id === id)?.status).toBe("not_connected");
    }
  });

  it("keeps the Game Mod Manager unavailable until the desktop companion is verified", () => {
    const capability = LUMQUO_CAPABILITIES.find((item) => item.id === "game_mod_manager");
    expect(capability?.status).toBe("not_connected");
    expect(capability?.boundary).toContain("desktop companion");
    expect(capability?.boundary).toContain("No local files are currently read or changed");
  });

  it("marks the initial Roblox source-transfer layer as limited, not full engine execution", () => {
    expect(LUMQUO_CAPABILITIES.find((capability) => capability.id === "roblox_source_transfer")?.status).toBe("limited");
    expect(LUMQUO_CAPABILITIES.find((capability) => capability.id === "game_engine_execution")?.status).toBe("not_connected");
  });

  it("describes scoped task work packets without claiming background execution", () => {
    const collaboration = LUMQUO_CAPABILITIES.find((capability) => capability.id === "chatgpt_collaboration");
    expect(collaboration?.summary).toContain("lease-checked work packet");
    expect(collaboration?.boundary).toContain("permanent background worker");
  });

  it("documents lease-scoped project source reads for active collaboration", () => {
    const collaboration = LUMQUO_CAPABILITIES.find((capability) => capability.id === "chatgpt_collaboration");
    expect(collaboration?.summary).toContain("read current project source revisions");
    expect(collaboration?.boundary).toContain("permanent background worker");
  });

  it("keeps paid worker and ChatGPT collaboration limitations visible", () => {
    expect(LUMQUO_CAPABILITIES.find((capability) => capability.id === "lumquo_task_worker")?.status).toBe("limited");
    expect(LUMQUO_CAPABILITIES.find((capability) => capability.id === "chatgpt_collaboration")?.status).toBe("limited");
  });

  it("supports category filtering and accurate status counts", () => {
    expect(getCapabilitiesByCategory("creation").every((item) => item.category === "creation")).toBe(true);
    const counts = getCapabilityCounts();
    expect(counts.available + counts.limited + counts.not_connected).toBe(LUMQUO_CAPABILITIES.length);
  });
});
