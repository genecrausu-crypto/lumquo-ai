import { describe, expect, it } from "vitest";
import {
  analyzeArchiveModDependencies,
  analyzeInstalledModDependencies,
  compareModManifests,
  createInstalledModManifest,
  createModInstallPlan,
  evaluateModCompatibility,
  validateModArchiveEntries,
  type ModDescriptor,
} from "@/lib/game-mod-manager";

const limits = {
  maxEntries: 10,
  maxExpandedBytes: 100,
  maxEntryBytes: 80,
  maxPathLength: 80,
};

describe("mod archive validation", () => {
  it("accepts bounded entries beneath an explicit destination root", () => {
    expect(
      validateModArchiveEntries(
        [
          { path: "Mods/Example/ModInfo.xml", sizeBytes: 20 },
          { path: "Mods/Example/Config/", sizeBytes: 0, kind: "directory" },
        ],
        ["Mods"],
        limits,
      ),
    ).toEqual({
      valid: true,
      entries: [
        { path: "Mods/Example/ModInfo.xml", sizeBytes: 20, kind: "file" },
        { path: "Mods/Example/Config", sizeBytes: 0, kind: "directory" },
      ],
      expandedBytes: 20,
    });
  });

  it.each([
    ["parent traversal", "../Mods/evil.dll"],
    ["nested traversal", "Mods/../outside.dll"],
    ["absolute POSIX path", "/Mods/evil.dll"],
    ["Windows drive path", "C:\\Mods\\evil.dll"],
    ["UNC path", "\\\\server\\share\\evil.dll"],
    ["alternate data stream", "Mods/file.txt:stream"],
    ["reserved device name", "Mods/CON/config.txt"],
    ["control character", `Mods/bad${String.fromCharCode(1)}name.txt`],
  ])("rejects %s", (_label, path) => {
    expect(
      validateModArchiveEntries([{ path, sizeBytes: 1 }], ["Mods"], limits),
    ).toEqual({ valid: false, reason: "invalid_path" });
  });

  it("rejects symlinks, duplicate case-insensitive paths and destination escapes", () => {
    expect(
      validateModArchiveEntries(
        [{ path: "Mods/link", sizeBytes: 0, isSymlink: true }],
        ["Mods"],
        limits,
      ),
    ).toEqual({ valid: false, reason: "symlink_not_allowed" });
    expect(
      validateModArchiveEntries(
        [{ path: "Mods/A.txt", sizeBytes: 1 }, { path: "mods/a.TXT", sizeBytes: 1 }],
        ["Mods"],
        limits,
      ),
    ).toEqual({ valid: false, reason: "duplicate_path" });
    expect(
      validateModArchiveEntries([{ path: "Other/file.dll", sizeBytes: 1 }], ["Mods"], limits),
    ).toEqual({ valid: false, reason: "destination_not_allowed" });
  });

  it("rejects entry-count, per-file and total expanded-size overflows", () => {
    expect(
      validateModArchiveEntries(
        Array.from({ length: 11 }, (_, i) => ({ path: `Mods/${i}.txt`, sizeBytes: 1 })),
        ["Mods"],
        limits,
      ),
    ).toEqual({ valid: false, reason: "too_many_entries" });
    expect(
      validateModArchiveEntries([{ path: "Mods/large.bin", sizeBytes: 81 }], ["Mods"], limits),
    ).toEqual({ valid: false, reason: "entry_too_large" });
    expect(
      validateModArchiveEntries(
        [{ path: "Mods/a.bin", sizeBytes: 60 }, { path: "Mods/b.bin", sizeBytes: 41 }],
        ["Mods"],
        limits,
      ),
    ).toEqual({ valid: false, reason: "archive_too_large" });
  });

  it("rejects an archive file that is also used as a parent directory", () => {
    expect(
      validateModArchiveEntries(
        [
          { path: "Mods/Example/config", sizeBytes: 1 },
          { path: "Mods/Example/config/settings.json", sizeBytes: 1 },
        ],
        ["Mods"],
        limits,
      ),
    ).toEqual({ valid: false, reason: "path_conflict" });
  });

  it("rejects invalid metadata and invalid destination roots", () => {
    expect(validateModArchiveEntries(null, ["Mods"], limits)).toEqual({
      valid: false,
      reason: "invalid_archive",
    });
    expect(
      validateModArchiveEntries([{ path: "Mods/a", sizeBytes: -1 }], ["Mods"], limits),
    ).toEqual({ valid: false, reason: "invalid_size" });
    expect(
      validateModArchiveEntries([{ path: "Mods/a", sizeBytes: 1 }], ["../Mods"], limits),
    ).toEqual({ valid: false, reason: "destination_not_allowed" });
  });
});

describe("mod compatibility evaluation", () => {
  const baseMod: ModDescriptor = {
    id: "example",
    gameId: "7-days-to-die",
    version: "1.0.0",
    supportedGameVersions: ["2.0"],
    dependencies: [{ modId: "core" }],
    conflicts: ["conflicting-mod"],
    executionSide: "both",
  };

  it("confirms a matching game version, dependency set and side", () => {
    expect(
      evaluateModCompatibility({
        mod: baseMod,
        gameId: "7-days-to-die",
        gameVersion: "2.0",
        installedModIds: ["core"],
        targetSide: "client",
      }).status,
    ).toBe("confirmed");
  });

  it("marks missing required dependencies, conflicts and version mismatches incompatible", () => {
    expect(
      evaluateModCompatibility({
        mod: baseMod,
        gameId: "7-days-to-die",
        gameVersion: "2.0",
        installedModIds: [],
        targetSide: "client",
      }).status,
    ).toBe("incompatible");
    expect(
      evaluateModCompatibility({
        mod: baseMod,
        gameId: "7-days-to-die",
        gameVersion: "2.0",
        installedModIds: ["core", "conflicting-mod"],
        targetSide: "client",
      }).status,
    ).toBe("incompatible");
    expect(
      evaluateModCompatibility({
        mod: baseMod,
        gameId: "7-days-to-die",
        gameVersion: "1.0",
        installedModIds: ["core"],
        targetSide: "client",
      }).status,
    ).toBe("incompatible");
  });

  it("warns rather than guessing when optional or client/server metadata is missing", () => {
    const uncertain: ModDescriptor = {
      ...baseMod,
      dependencies: [{ modId: "optional-pack", optional: true }],
      supportedGameVersions: [],
      executionSide: "unknown",
    };
    const result = evaluateModCompatibility({
      mod: uncertain,
      gameId: "7-days-to-die",
      gameVersion: "2.0",
      installedModIds: [],
      targetSide: "server",
    });
    expect(result.status).toBe("warning");
    expect(result.reasons).toContain("The mod's client/server requirements are unknown.");
  });

  it("rejects a mod for a different game or execution side", () => {
    expect(
      evaluateModCompatibility({
        mod: baseMod,
        gameId: "minecraft-java",
        gameVersion: "2.0",
        installedModIds: ["core"],
        targetSide: "client",
      }).status,
    ).toBe("incompatible");

    expect(
      evaluateModCompatibility({
        mod: { ...baseMod, executionSide: "server" },
        gameId: "7-days-to-die",
        gameVersion: "2.0",
        installedModIds: ["core"],
        targetSide: "client",
      }).status,
    ).toBe("incompatible");
  });
});


describe("mod install dry-run planning", () => {
  const archiveEntries = [
    { path: "Mods/Example/ModInfo.xml", sizeBytes: 20 },
    { path: "Mods/Example/Config/settings.json", sizeBytes: 10 },
    { path: "Mods/Example/Config", sizeBytes: 0, kind: "directory" as const },
  ];

  it("plans new files without performing filesystem operations", () => {
    expect(createModInstallPlan({
      archiveEntries,
      allowedDestinationRoots: ["Mods"],
      existingFiles: [],
    })).toEqual({
      status: "ready",
      entries: [
        { path: "Mods/Example/ModInfo.xml", sizeBytes: 20, operation: "create", backupRequired: false },
        { path: "Mods/Example/Config/settings.json", sizeBytes: 10, operation: "create", backupRequired: false },
      ],
      totalBytes: 30,
      overwriteCount: 0,
    });
  });

  it("blocks overwrites unless replacement was explicitly selected", () => {
    const input = {
      archiveEntries: [{ path: "Mods/Example/ModInfo.xml", sizeBytes: 20 }],
      allowedDestinationRoots: ["Mods"],
      existingFiles: ["Mods/Example/ModInfo.xml"],
    };
    expect(createModInstallPlan(input)).toEqual({
      status: "blocked",
      reason: "existing_file_conflict",
      conflicts: ["Mods/Example/ModInfo.xml"],
    });
    expect(createModInstallPlan({ ...input, overwriteExisting: true })).toEqual({
      status: "ready",
      entries: [
        { path: "Mods/Example/ModInfo.xml", sizeBytes: 20, operation: "replace", backupRequired: true },
      ],
      totalBytes: 20,
      overwriteCount: 1,
    });
  });

  it("rejects unvalidated archives and unsafe existing-file inventories", () => {
    expect(createModInstallPlan({
      archiveEntries: [{ path: "../outside.dll", sizeBytes: 1 }],
      allowedDestinationRoots: ["Mods"],
      existingFiles: [],
    })).toMatchObject({ status: "blocked", reason: "invalid_archive" });
    expect(createModInstallPlan({
      archiveEntries: [{ path: "Mods/Example/file.dll", sizeBytes: 1 }],
      allowedDestinationRoots: ["Mods"],
      existingFiles: ["../outside.dll"],
    })).toMatchObject({ status: "blocked", reason: "invalid_inventory" });
  });

  it("blocks file-versus-directory path collisions", () => {
    expect(createModInstallPlan({
      archiveEntries: [{ path: "Mods/Example/config/settings.json", sizeBytes: 1 }],
      allowedDestinationRoots: ["Mods"],
      existingFiles: ["Mods/Example/config"],
    })).toMatchObject({ status: "blocked", reason: "path_conflict" });
    expect(createModInstallPlan({
      archiveEntries: [{ path: "Mods/Example/config", sizeBytes: 1 }],
      allowedDestinationRoots: ["Mods"],
      existingFiles: ["Mods/Example/config/settings.json"],
    })).toMatchObject({ status: "blocked", reason: "path_conflict" });
    expect(createModInstallPlan({
      archiveEntries: [{ path: "Mods/Example/config", sizeBytes: 0, kind: "directory" }],
      allowedDestinationRoots: ["Mods"],
      existingFiles: ["Mods/Example/config"],
    })).toMatchObject({ status: "blocked", reason: "path_conflict" });
  });

  it("rejects case-insensitive duplicate entries in the existing inventory", () => {
    expect(createModInstallPlan({
      archiveEntries: [{ path: "Mods/Example/file.dll", sizeBytes: 1 }],
      allowedDestinationRoots: ["Mods"],
      existingFiles: ["Mods/Example/file.dll", "mods/example/FILE.DLL"],
    })).toMatchObject({ status: "blocked", reason: "invalid_inventory" });
  });
});



describe("installed mod dependency diagnostics", () => {
  const mod = (
    folder: string,
    name: string,
    displayName: string | null,
    dependencies: { name: string; version: string | null }[],
  ) => ({
    folder,
    name,
    displayName,
    metadataStatus: "read" as const,
    dependencies,
  });

  it("resolves dependency names case-insensitively against folder and metadata aliases", () => {
    const reports = analyzeInstalledModDependencies([
      mod("Core", "SCore", "Server Core", []),
      mod("Expansion", "ExpansionPack", "Expansion", [{ name: "score", version: "2.0" }]),
    ]);
    expect(reports[1]).toMatchObject({
      folder: "Expansion",
      status: "resolved",
      dependencies: [{
        name: "score",
        declaredVersion: "2.0",
        status: "found",
        matchedFolder: "Core",
      }],
    });
    expect(reports[1]?.message).toContain("Version requirements are not checked");
  });

  it("warns when a declared dependency is not detected locally", () => {
    const [report] = analyzeInstalledModDependencies([
      mod("Example", "Example", null, [{ name: "MissingCore", version: "1.4" }]),
    ]);
    expect(report).toMatchObject({
      status: "warning",
      dependencies: [{
        name: "MissingCore",
        declaredVersion: "1.4",
        status: "not_found",
        matchedFolder: null,
      }],
    });
  });

  it("marks ambiguous aliases and unavailable or absent metadata as unknown", () => {
    const reports = analyzeInstalledModDependencies([
      mod("CoreA", "SharedCore", null, []),
      mod("CoreB", "sharedcore", null, []),
      mod("Consumer", "Consumer", null, [{ name: "SharedCore", version: null }]),
      {
        folder: "Unread",
        name: "Unread",
        metadataStatus: "unknown" as const,
        dependencies: [],
      },
      mod("NoDependencies", "NoDependencies", null, []),
    ]);
    expect(reports[2]).toMatchObject({
      status: "warning",
      dependencies: [{ status: "ambiguous", matchedFolder: null }],
    });
    expect(reports[3]).toMatchObject({ status: "unknown", dependencies: [] });
    expect(reports[4]).toMatchObject({ status: "unknown", dependencies: [] });
  });
});



describe("archive dependency presence diagnostics", () => {
  const mod = (
    folder: string,
    name: string,
    displayName: string | null,
    dependencies: { name: string; version: string | null }[],
  ) => ({
    folder,
    name,
    displayName,
    metadataStatus: "read" as const,
    dependencies,
  });

  it("finds dependencies in the installed inventory or elsewhere in the same ZIP", () => {
    const reports = analyzeArchiveModDependencies(
      [
        mod("Expansion", "Expansion", "Expansion Pack", [
          { name: "CoreMod", version: "2.0" },
          { name: "SharedLib", version: "1.1" },
        ]),
        mod("Core", "CoreMod", null, []),
      ],
      [mod("Shared", "SharedLib", "Shared Library", [])],
    );
    expect(reports[0]).toMatchObject({
      status: "resolved",
      dependencies: [
        { name: "CoreMod", status: "found_in_archive", matchedFolder: "Core", declaredVersion: "2.0" },
        { name: "SharedLib", status: "found_installed", matchedFolder: "Shared", declaredVersion: "1.1" },
      ],
    });
    expect(reports[0]?.message).toContain("Version requirements are not checked");
  });

  it("warns about missing and ambiguous dependency names without guessing", () => {
    const reports = analyzeArchiveModDependencies(
      [mod("Expansion", "Expansion", null, [
        { name: "MissingCore", version: null },
        { name: "SharedCore", version: "1.0" },
      ])],
      [
        mod("CoreA", "SharedCore", null, []),
        mod("CoreB", "sharedcore", null, []),
      ],
    );
    expect(reports[0]).toMatchObject({
      status: "warning",
      dependencies: [
        { name: "MissingCore", status: "not_found", matchedFolder: null },
        { name: "SharedCore", status: "ambiguous", matchedFolder: null },
      ],
    });
  });

  it("treats unavailable or empty archive metadata as unknown and avoids self-matching", () => {
    const reports = analyzeArchiveModDependencies(
      [
        mod("Self", "Self", null, [{ name: "Self", version: null }]),
        {
          folder: "Unread",
          name: "Unread",
          metadataStatus: "unknown" as const,
          dependencies: [],
        },
        mod("NoDependencies", "NoDependencies", null, []),
      ],
      [],
    );
    expect(reports[0]).toMatchObject({
      status: "warning",
      dependencies: [{ status: "not_found", matchedFolder: null }],
    });
    expect(reports[1]).toMatchObject({ status: "unknown", dependencies: [] });
    expect(reports[2]).toMatchObject({ status: "unknown", dependencies: [] });
  });

  it("prefers an installed match when the same mod folder is also included in the ZIP", () => {
    const [report] = analyzeArchiveModDependencies(
      [
        mod("Expansion", "Expansion", null, [{ name: "CoreMod", version: "1.0" }]),
        mod("Core", "CoreMod", null, []),
      ],
      [mod("Core", "CoreMod", null, [])],
    );
    expect(report?.dependencies[0]).toMatchObject({
      status: "found_installed",
      matchedFolder: "Core",
      declaredVersion: "1.0",
    });
  });
});

describe("draft manifest from the local installed mod list", () => {
  it("uses readable metadata where available and marks unknown fields conservatively", () => {
    expect(createInstalledModManifest([
      { folder: "0-SCore", name: "SCore", version: "2.1.0", metadataStatus: "read" },
      { folder: "ExamplePack", name: "ExamplePack", version: null, metadataStatus: "read" },
      { folder: "UnreadMod", name: "UnreadMod", version: null, metadataStatus: "unknown" },
    ])).toEqual([
      { modId: "SCore", version: "2.1.0", executionSide: "unknown" },
      { modId: "ExamplePack", version: "unknown", executionSide: "unknown" },
      { modId: "UnreadMod", version: "unknown", executionSide: "unknown" },
    ]);
  });

  it("does not silently remove duplicate IDs or invent normalized metadata", () => {
    const draft = createInstalledModManifest([
      { folder: "CoreA", name: "SharedCore", version: "1.0", metadataStatus: "read" },
      { folder: "CoreB", name: "SharedCore", version: "1.0", metadataStatus: "read" },
    ]);
    expect(draft).toHaveLength(2);
    expect(compareModManifests(draft, []).status).toBe("invalid");
  });
});

describe("multiplayer mod manifest comparison", () => {
  it("reports required mods missing from the opposite manifest", () => {
    expect(compareModManifests(
      [{ modId: "client-only", version: "1.0", executionSide: "client" }],
      [{ modId: "server-only", version: "2.0", executionSide: "server" }],
    )).toMatchObject({ status: "differences", missingOnClient: ["server-only"], missingOnServer: ["client-only"] });
  });
  it("reports unknown versions as unverifiable instead of a version mismatch", () => {
    const report = compareModManifests(
      [{ modId: "shared", version: "unknown", executionSide: "unknown" }],
      [{ modId: "shared", version: "1.2.0", executionSide: "both" }],
    );
    expect(report).toMatchObject({
      status: "warning",
      versionMismatches: [],
      unknownVersion: ["shared"],
      unknownSide: ["shared"],
    });
    expect(report.reasons).toContain(
      "One or more mod versions are unknown, so version equality could not be verified.",
    );
  });

  it("reports version mismatches and confirms matching shared mods", () => {
    expect(compareModManifests(
      [{ modId: "shared", version: "1.0", executionSide: "both" }],
      [{ modId: "SHARED", version: "1.1", executionSide: "both" }],
    )).toMatchObject({ status: "differences", versionMismatches: [{ modId: "SHARED", clientVersion: "1.0", serverVersion: "1.1" }] });
    expect(compareModManifests(
      [{ modId: "shared", version: "1.0", executionSide: "both" }],
      [{ modId: "shared", version: "1.0", executionSide: "both" }],
    ).status).toBe("matched");
  });
  it("warns about unknown sides and rejects malformed or duplicate manifests", () => {
    const unknown = compareModManifests(
      [{ modId: "mystery", version: "1.0", executionSide: "unknown" }],
      [{ modId: "mystery", version: "1.0", executionSide: "unknown" }],
    );
    expect(unknown.unknownSide).toEqual(["mystery"]);
    expect(unknown.status).toBe("warning");
    const inconsistent = compareModManifests(
      [{ modId: "shared", version: "1.0", executionSide: "client" }],
      [{ modId: "shared", version: "1.0", executionSide: "both" }],
    );
    expect(inconsistent.status).toBe("warning");
    expect(inconsistent.sideMismatches).toEqual([{ modId: "shared", clientSide: "client", serverSide: "both" }]);
    expect(compareModManifests(
      [{ modId: "same", version: "1.0", executionSide: "both" }, { modId: "SAME", version: "1.0", executionSide: "both" }], [],
    ).status).toBe("invalid");
    expect(compareModManifests([{ modId: "../bad", version: "1", executionSide: "both" }], []).status).toBe("invalid");
  });
});
