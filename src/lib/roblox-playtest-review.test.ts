import { describe, expect, it } from "vitest";
import { createRobloxPlaytestReview } from "@/lib/roblox-playtest-review";
import { resolveRobloxPlaytestSourceReference } from "@/lib/roblox-playtest-source-reference";
import { createRobloxRepairReviewPacket } from "@/lib/roblox-repair-review-packet";

describe("Roblox playtest review", () => {
  it("classifies common Studio errors with cautious investigation steps", () => {
    const report = createRobloxPlaytestReview([
      { level: "error", message: "attempt to index nil with 'Parent'" },
      { level: "warning", message: "Infinite yield possible on WaitForChild" },
      { level: "error", message: "Something unexpected happened" },
    ]);
    expect(report.error_count).toBe(2);
    expect(report.warning_count).toBe(1);
    expect(report.diagnostics.map((item) => item.category)).toEqual(["nil_reference", "missing_dependency", "runtime_error"]);
    expect(report.diagnostics.every((item) => item.automatic_fix_available === false)).toBe(true);
  });

  it("redacts common secrets and control characters from report text", () => {
    const report = createRobloxPlaytestReview([{ level: "error", message: "failed sk-abcdefghijklmnop\u0007 request" }]);
    expect(report.diagnostics[0]?.message).toContain("[REDACTED]");
    expect(report.diagnostics[0]?.message).not.toContain("sk-");
    expect(report.safety.requires_human_review).toBe(true);
  });

  it("preserves sanitized Output text so a human can inspect the evidence", () => {
    const report = createRobloxPlaytestReview([{ level: "error", message: "attempt to index nil with Parent" }]);
    expect(report.diagnostics[0]?.message).toBe("attempt to index nil with Parent");
  });

  it("links an explicit Studio stack frame to one current source revision", () => {
    const reference = resolveRobloxPlaytestSourceReference(
      "attempt to index nil\nScript 'ServerScriptService.Obby', Line 2",
      [{ id: "file-1", path: "src/server/Obby.server.lua", content: "first\nsecond\nthird", version: 3 }],
    );
    expect(reference).toEqual({
      file_id: "file-1", source_path: "src/server/Obby.server.lua", version: 3,
      line: 2, studio_script_path: "ServerScriptService.Obby",
    });
  });

  it("maps Rojo client and shared paths to their Studio hierarchy", () => {
    expect(resolveRobloxPlaytestSourceReference("Script 'StarterPlayer.StarterPlayerScripts.Hud', Line 1", [
      { id: "c", path: "src/client/Hud.client.lua", content: "print('ok')", version: 1 },
    ])?.source_path).toBe("src/client/Hud.client.lua");
    expect(resolveRobloxPlaytestSourceReference("Script 'ReplicatedStorage.Shared.Config', Line 1", [
      { id: "s", path: "src/shared/Config.lua", content: "return {}", version: 2 },
    ])?.version).toBe(2);
  });

  it("does not guess when a frame is ambiguous or its line is outside the file", () => {
    const files = [
      { id: "a", path: "src/server/Obby.server.lua", content: "one\ntwo", version: 1 },
      { id: "b", path: "src/server/Obby.server.lua", content: "one\ntwo", version: 2 },
    ];
    expect(resolveRobloxPlaytestSourceReference("Script 'ServerScriptService.Obby', Line 1", files)).toBeNull();
    expect(resolveRobloxPlaytestSourceReference("Script 'ServerScriptService.Obby', Line 3", [files[0]!])).toBeNull();
  });

  it("includes the verified file revision and line in the triage report", () => {
    const report = createRobloxPlaytestReview(
      [{ level: "error", message: "attempt to index nil\nScript 'ServerScriptService.Obby', Line 2" }],
      [{ id: "file-7", path: "src/server/Obby.server.lua", content: "first\nsecond", version: 7 }],
    );
    expect(report.diagnostics[0]?.source_reference?.version).toBe(7);
    expect(report.diagnostics[0]?.source_reference?.line).toBe(2);
  });

  it("creates a review-only repair packet with exact immutable source references", () => {
    const report = createRobloxPlaytestReview([{ level: "error", message: "attempt to index nil\\nScript 'ServerScriptService.Obby', Line 2" }], [{ id: "file-9", path: "src/server/Obby.server.lua", content: "first\\nsecond", version: 9 }]);
    const packet = createRobloxRepairReviewPacket(report, "log-artifact-1");
    expect(packet.status).toBe("awaiting_owner_review");
    expect(packet.source_log_artifact_id).toBe("log-artifact-1");
    expect(packet.proposals[0]?.source?.file_id).toBe("file-9");
    expect(packet.proposals[0]?.source?.version).toBe(9);
    expect(packet.proposals[0]?.proposed_diff).toBeNull();
    expect(packet.safety.source_modified).toBe(false);
    expect(packet.safety.code_executed).toBe(false);
    expect(packet.safety.requires_owner_approval).toBe(true);
  });

  it("does not create repair proposals for unlinked diagnostics", () => {
    const report = createRobloxPlaytestReview([{ level: "error", message: "unknown runtime issue" }]);
    const packet = createRobloxRepairReviewPacket(report, "log-artifact-2");
    expect(packet.linked_diagnostic_count).toBe(0);
    expect(packet.proposals).toEqual([]);
  });
  it("bounds reports to the Studio capture limit", () => {
    const report = createRobloxPlaytestReview(
      Array.from({ length: 90 }, () => ({ level: "warning" as const, message: "warning" })),
    );
    expect(report.source_entry_count).toBe(80);
    expect(report.diagnostics).toHaveLength(80);
  });
});
