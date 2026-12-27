import { describe, expect, it } from "vitest";
import { groupProjectArtifacts } from "@/lib/project-artifacts";

describe("project artifact version history", () => {
  it("groups revisions by name, newest version first, and sorts groups by latest activity", () => {
    const grouped = groupProjectArtifacts([
      { id: "script-v1", name: "Script", version: 1, created_at: "2026-12-01T10:00:00Z" },
      { id: "thumb-v1", name: "Thumbnail", version: 1, created_at: "2026-12-03T10:00:00Z" },
      { id: "script-v3", name: "Script", version: 3, created_at: "2026-12-04T10:00:00Z" },
      { id: "script-v2", name: "Script", version: 2, created_at: "2026-12-02T10:00:00Z" },
    ]);

    expect(grouped.map((group) => group.name)).toEqual(["Script", "Thumbnail"]);
    expect(grouped[0]?.latest.id).toBe("script-v3");
    expect(grouped[0]?.versions.map((version) => version.id)).toEqual([
      "script-v3",
      "script-v2",
      "script-v1",
    ]);
  });

  it("ignores invalid records and leaves the input array unchanged", () => {
    const artifacts = [
      { id: "valid", name: "Asset", version: 1, created_at: "2026-12-01T10:00:00Z" },
      { id: "empty", name: "  ", version: 1, created_at: "2026-12-02T10:00:00Z" },
      { id: "invalid", name: "Asset", version: 0, created_at: "2026-12-03T10:00:00Z" },
    ];
    const before = artifacts.map((artifact) => artifact.id);

    expect(groupProjectArtifacts(artifacts).map((group) => group.latest.id)).toEqual(["valid"]);
    expect(artifacts.map((artifact) => artifact.id)).toEqual(before);
  });
});
