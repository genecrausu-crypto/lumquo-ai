export type SupportedGameId =
  | "7-days-to-die"
  | "minecraft-java"
  | "skyrim"
  | "fallout-4"
  | "gta-v";

export type ModExecutionSide = "client" | "server" | "both" | "unknown";
export type CompatibilityStatus = "confirmed" | "warning" | "incompatible";

export type ModDependency = {
  modId: string;
  optional?: boolean;
};

export type ModDescriptor = {
  id: string;
  gameId: SupportedGameId;
  version: string;
  supportedGameVersions?: readonly string[];
  dependencies: readonly ModDependency[];
  conflicts?: readonly string[];
  executionSide: ModExecutionSide;
};


export type InstalledModDependencySource = {
  folder: string;
  name: string | null;
  displayName?: string | null;
  metadataStatus: "read" | "unknown";
  dependencies: readonly { name: string; version: string | null }[];
};

export type InstalledModDependencyFinding = {
  name: string;
  declaredVersion: string | null;
  status: "found" | "not_found" | "ambiguous";
  matchedFolder: string | null;
};

export type InstalledModDependencyReport = {
  folder: string;
  status: "resolved" | "warning" | "unknown";
  message: string;
  dependencies: readonly InstalledModDependencyFinding[];
};

/**
 * Compare declared ModInfo dependency names with locally detected mod aliases.
 * This is a conservative name-only diagnostic; it does not verify version rules
 * or establish game, loading-order, security, or multiplayer compatibility.
 */
export function analyzeInstalledModDependencies(
  mods: readonly InstalledModDependencySource[],
): InstalledModDependencyReport[] {
  const aliases = new Map<string, Set<string>>();
  const normalize = (value: string | null | undefined) =>
    typeof value === "string" ? value.trim().toLocaleLowerCase("en-US") : "";

  for (const mod of mods) {
    for (const alias of [mod.folder, mod.name, mod.displayName]) {
      const key = normalize(alias);
      if (!key) continue;
      const folders = aliases.get(key) ?? new Set<string>();
      folders.add(mod.folder);
      aliases.set(key, folders);
    }
  }

  return mods.map((mod) => {
    if (mod.metadataStatus !== "read") {
      return {
        folder: mod.folder,
        status: "unknown",
        message: "ModInfo.xml metadata could not be read, so dependencies are unknown.",
        dependencies: [],
      };
    }

    const declared = Array.isArray(mod.dependencies)
      ? mod.dependencies.filter((item) => item && typeof item.name === "string" && item.name.trim()).slice(0, 100)
      : [];
    if (declared.length === 0) {
      return {
        folder: mod.folder,
        status: "unknown",
        message: "No dependency declarations were found; this does not prove the mod has no requirements.",
        dependencies: [],
      };
    }

    const dependencies = declared.map((dependency) => {
      const name = dependency.name.trim();
      const matches = aliases.get(normalize(name)) ?? new Set<string>();
      if (matches.size === 1) {
        return {
          name,
          declaredVersion: dependency.version,
          status: "found" as const,
          matchedFolder: [...matches][0] ?? null,
        };
      }
      return {
        name,
        declaredVersion: dependency.version,
        status: matches.size === 0 ? "not_found" as const : "ambiguous" as const,
        matchedFolder: null,
      };
    });
    const unresolved = dependencies.some((dependency) => dependency.status !== "found");
    return {
      folder: mod.folder,
      status: unresolved ? "warning" : "resolved",
      message: unresolved
        ? "One or more declared dependency names were not uniquely matched to a detected local mod."
        : "All declared dependency names matched a detected local mod. Version requirements are not checked.",
      dependencies,
    };
  });
}


export type ArchiveModDependencyFinding = {
  name: string;
  declaredVersion: string | null;
  status: "found_installed" | "found_in_archive" | "not_found" | "ambiguous";
  matchedFolder: string | null;
};

export type ArchiveModDependencyReport = {
  folder: string;
  status: "resolved" | "warning" | "unknown";
  message: string;
  dependencies: readonly ArchiveModDependencyFinding[];
};

/**
 * Check ZIP-declared dependency names against the installed inventory and
 * other mods in the same archive. This is exact name matching only; it does
 * not validate version constraints, game compatibility or load order.
 */
export function analyzeArchiveModDependencies(
  archiveMods: readonly InstalledModDependencySource[],
  installedMods: readonly InstalledModDependencySource[],
): ArchiveModDependencyReport[] {
  const aliases = new Map<string, Map<string, { folder: string; source: "installed" | "archive" }>>();
  const normalize = (value: string | null | undefined) =>
    typeof value === "string" ? value.trim().toLocaleLowerCase("en-US") : "";

  const addAliases = (mods: readonly InstalledModDependencySource[], source: "installed" | "archive") => {
    for (const mod of mods) {
      for (const alias of [mod.folder, mod.name, mod.displayName]) {
        const key = normalize(alias);
        if (!key) continue;
        const matches = aliases.get(key) ?? new Map<string, { folder: string; source: "installed" | "archive" }>();
        const folderKey = normalize(mod.folder);
        const previous = matches.get(folderKey);
        if (!previous || (previous.source === "archive" && source === "installed")) {
          matches.set(folderKey, { folder: mod.folder, source });
        }
        aliases.set(key, matches);
      }
    }
  };

  addAliases(installedMods, "installed");
  addAliases(archiveMods, "archive");

  return archiveMods.map((mod) => {
    if (mod.metadataStatus !== "read") {
      return {
        folder: mod.folder,
        status: "unknown",
        message: "ModInfo.xml metadata could not be read, so archive dependencies are unknown.",
        dependencies: [],
      };
    }

    const declared = Array.isArray(mod.dependencies)
      ? mod.dependencies.filter((item) => item && typeof item.name === "string" && item.name.trim()).slice(0, 100)
      : [];
    if (declared.length === 0) {
      return {
        folder: mod.folder,
        status: "unknown",
        message: "No dependency declarations were found; this does not prove the mod has no requirements.",
        dependencies: [],
      };
    }

    const selfFolder = normalize(mod.folder);
    const dependencies = declared.map((dependency) => {
      const name = dependency.name.trim();
      const matches = [...(aliases.get(normalize(name))?.values() ?? [])].filter(
        (match) => match.source !== "archive" || normalize(match.folder) !== selfFolder,
      );
      if (matches.length > 1) {
        return {
          name,
          declaredVersion: dependency.version,
          status: "ambiguous" as const,
          matchedFolder: null,
        };
      }
      const match = matches[0];
      if (!match) {
        return {
          name,
          declaredVersion: dependency.version,
          status: "not_found" as const,
          matchedFolder: null,
        };
      }
      return {
        name,
        declaredVersion: dependency.version,
        status: match.source === "installed" ? "found_installed" as const : "found_in_archive" as const,
        matchedFolder: match.folder,
      };
    });

    const unresolved = dependencies.some(
      (dependency) => dependency.status === "not_found" || dependency.status === "ambiguous",
    );
    return {
      folder: mod.folder,
      status: unresolved ? "warning" : "resolved",
      message: unresolved
        ? "One or more declared dependency names were not found or matched more than one mod."
        : "All declared dependency names were found in the installed inventory or this ZIP. Version requirements are not checked.",
      dependencies,
    };
  });
}

export type ModArchiveEntry = {
  path: string;
  sizeBytes: number;
  kind?: "file" | "directory";
  isSymlink?: boolean;
};

export type ModArchiveLimits = {
  maxEntries: number;
  maxExpandedBytes: number;
  maxEntryBytes: number;
  maxPathLength: number;
};

export const DEFAULT_MOD_ARCHIVE_LIMITS: Readonly<ModArchiveLimits> = Object.freeze({
  maxEntries: 2000,
  maxExpandedBytes: 2 * 1024 * 1024 * 1024,
  maxEntryBytes: 512 * 1024 * 1024,
  maxPathLength: 240,
});

export type ModArchiveValidation =
  | { valid: true; entries: readonly { path: string; sizeBytes: number; kind: "file" | "directory" }[]; expandedBytes: number }
  | {
      valid: false;
      reason:
        | "invalid_archive"
        | "too_many_entries"
        | "invalid_path"
        | "symlink_not_allowed"
        | "invalid_size"
        | "entry_too_large"
        | "archive_too_large"
        | "duplicate_path"
        | "destination_not_allowed"
        | "path_conflict";
    };

const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

/**
 * Validates untrusted archive metadata without extracting or writing files.
 * Paths are returned in normalized POSIX form for later allowlisted resolution.
 */
export function validateModArchiveEntries(
  input: unknown,
  allowedDestinationRoots: readonly string[],
  limits: ModArchiveLimits = DEFAULT_MOD_ARCHIVE_LIMITS,
): ModArchiveValidation {
  if (!Array.isArray(input) || !Array.isArray(allowedDestinationRoots) || allowedDestinationRoots.length === 0) {
    return { valid: false, reason: "invalid_archive" };
  }
  if (
    !Number.isInteger(limits.maxEntries) || limits.maxEntries < 1 ||
    !Number.isSafeInteger(limits.maxExpandedBytes) || limits.maxExpandedBytes < 0 ||
    !Number.isSafeInteger(limits.maxEntryBytes) || limits.maxEntryBytes < 0 ||
    !Number.isInteger(limits.maxPathLength) || limits.maxPathLength < 1
  ) {
    return { valid: false, reason: "invalid_archive" };
  }
  if (input.length > limits.maxEntries) {
    return { valid: false, reason: "too_many_entries" };
  }

  const roots: string[] = [];
  for (const rawRoot of allowedDestinationRoots) {
    if (typeof rawRoot !== "string") return { valid: false, reason: "destination_not_allowed" };
    const root = normalizeModArchivePath(rawRoot);
    if (!root || root !== rawRoot.replace(/\\/g, "/").replace(/\/$/, "")) {
      return { valid: false, reason: "destination_not_allowed" };
    }
    roots.push(root);
  }

  const seen = new Set<string>();
  const entries: { path: string; sizeBytes: number; kind: "file" | "directory" }[] = [];
  let expandedBytes = 0;

  for (const candidate of input) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return { valid: false, reason: "invalid_archive" };
    }
    const entry = candidate as Record<string, unknown>;
    if (entry["isSymlink"] === true) return { valid: false, reason: "symlink_not_allowed" };
    if (typeof entry["path"] !== "string") return { valid: false, reason: "invalid_path" };
    const path = normalizeModArchivePath(entry["path"]);
    if (!path || path.length > limits.maxPathLength) return { valid: false, reason: "invalid_path" };
    const lowerPath = path.toLocaleLowerCase("en-US");
    if (!roots.some((root) => lowerPath === root.toLocaleLowerCase("en-US") || lowerPath.startsWith(root.toLocaleLowerCase("en-US") + "/"))) {
      return { valid: false, reason: "destination_not_allowed" };
    }
    const kind = entry["kind"] === undefined ? "file" : entry["kind"];
    if (kind !== "file" && kind !== "directory") return { valid: false, reason: "invalid_archive" };
    const sizeBytes = entry["sizeBytes"];
    if (
      typeof sizeBytes !== "number" ||
      !Number.isSafeInteger(sizeBytes) ||
      sizeBytes < 0 ||
      (kind === "directory" && sizeBytes !== 0)
    ) {
      return { valid: false, reason: "invalid_size" };
    }
    if (kind === "file" && sizeBytes > limits.maxEntryBytes) {
      return { valid: false, reason: "entry_too_large" };
    }
    expandedBytes += sizeBytes;
    if (!Number.isSafeInteger(expandedBytes) || expandedBytes > limits.maxExpandedBytes) {
      return { valid: false, reason: "archive_too_large" };
    }
    const key = path.toLocaleLowerCase("en-US");
    if (seen.has(key)) return { valid: false, reason: "duplicate_path" };
    seen.add(key);
    entries.push({ path, sizeBytes, kind });
  }

  const files = new Set(entries.filter((entry) => entry.kind === "file").map((entry) => entry.path.toLocaleLowerCase("en-US")));
  for (const entry of entries) {
    const key = entry.path.toLocaleLowerCase("en-US");
    const segments = key.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      const parent = segments.slice(0, index).join("/");
      if (files.has(parent)) return { valid: false, reason: "path_conflict" };
    }
  }

  return { valid: true, entries, expandedBytes };
}

function normalizeModArchivePath(rawPath: string): string | undefined {
  if (!rawPath || rawPath.includes("\0")) return undefined;
  const path = rawPath.replace(/\\/g, "/");
  if (
    path.startsWith("/") ||
    path.startsWith("//") ||
    /^[a-z]:/i.test(path) ||
    path.includes(":")
  ) {
    return undefined;
  }
  const withoutTrailingSlash = path.endsWith("/") ? path.slice(0, -1) : path;
  const segments = withoutTrailingSlash.split("/");
  if (
    segments.length === 0 ||
    segments.some((segment) =>
      !segment ||
      segment === "." ||
      segment === ".." ||
      WINDOWS_RESERVED_NAME.test(segment) ||
      /[<>:"|?*\x00-\x1f]/.test(segment),
    )
  ) {
    return undefined;
  }
  return segments.join("/");
}

export type ModCompatibilityInput = {
  mod: ModDescriptor;
  gameId: SupportedGameId;
  gameVersion: string;
  installedModIds: readonly string[];
  targetSide: "client" | "server";
};

export type ModCompatibilityResult = {
  status: CompatibilityStatus;
  reasons: readonly string[];
};

/** Deterministic metadata-only compatibility check; it never contacts a game or server. */
export function evaluateModCompatibility(
  input: ModCompatibilityInput,
): ModCompatibilityResult {
  const reasons: string[] = [];
  if (input.mod.gameId !== input.gameId) {
    return { status: "incompatible", reasons: ["This mod targets a different game."] };
  }

  const installed = new Set(input.installedModIds.map((id) => id.toLocaleLowerCase("en-US")));
  for (const dependency of input.mod.dependencies) {
    const present = installed.has(dependency.modId.toLocaleLowerCase("en-US"));
    if (!present && !dependency.optional) {
      reasons.push(`Required dependency missing: ${dependency.modId}.`);
    } else if (!present && dependency.optional) {
      reasons.push(`Optional dependency not installed: ${dependency.modId}.`);
    }
  }

  for (const conflict of input.mod.conflicts ?? []) {
    if (installed.has(conflict.toLocaleLowerCase("en-US"))) {
      reasons.push(`Conflicts with installed mod: ${conflict}.`);
    }
  }

  if (
    input.mod.executionSide !== "unknown" &&
    input.mod.executionSide !== "both" &&
    input.mod.executionSide !== input.targetSide
  ) {
    reasons.push(`This mod is declared for the ${input.mod.executionSide}, not the ${input.targetSide}.`);
  } else if (input.mod.executionSide === "unknown") {
    reasons.push("The mod's client/server requirements are unknown.");
  }

  const supportedVersions = input.mod.supportedGameVersions;
  if (!supportedVersions?.length) {
    reasons.push("No verified supported game-version list is available.");
  } else if (!supportedVersions.includes(input.gameVersion)) {
    reasons.push(`Game version ${input.gameVersion} is not listed as supported.`);
  }

  if (reasons.some((reason) =>
    reason.startsWith("Required dependency missing:") ||
    reason.startsWith("Conflicts with installed mod:") ||
    reason.startsWith("This mod is declared for") ||
    reason.startsWith("Game version "),
  )) {
    return { status: "incompatible", reasons };
  }
  return reasons.length
    ? { status: "warning", reasons }
    : { status: "confirmed", reasons: ["Declared game version, dependencies and execution side match."] };
}


export type ModInstallPlanEntry = {
  path: string;
  sizeBytes: number;
  operation: "create" | "replace";
  backupRequired: boolean;
};

export type ModInstallPlan =
  | {
      status: "ready";
      entries: readonly ModInstallPlanEntry[];
      totalBytes: number;
      overwriteCount: number;
    }
  | {
      status: "blocked";
      reason: "invalid_archive" | "invalid_inventory" | "existing_file_conflict" | "path_conflict";
      conflicts: readonly string[];
    };

export type ModInstallPlanInput = {
  archiveEntries: unknown;
  allowedDestinationRoots: readonly string[];
  /** File paths reported by a future, permission-scoped desktop inventory. */
  existingFiles: readonly string[];
  /** Must be explicitly true to plan replacement of an existing file. */
  overwriteExisting?: boolean;
  limits?: ModArchiveLimits;
};

/**
 * Creates a metadata-only install preview. It never extracts archives, accesses
 * the filesystem, creates backups, or writes into a game directory.
 */
export function createModInstallPlan(input: ModInstallPlanInput): ModInstallPlan {
  const validation = validateModArchiveEntries(
    input.archiveEntries,
    input.allowedDestinationRoots,
    input.limits ?? DEFAULT_MOD_ARCHIVE_LIMITS,
  );
  if (!validation.valid) {
    return { status: "blocked", reason: "invalid_archive", conflicts: [validation.reason] };
  }
  if (!Array.isArray(input.existingFiles)) {
    return { status: "blocked", reason: "invalid_inventory", conflicts: ["Existing-file inventory is invalid."] };
  }

  const roots = input.allowedDestinationRoots.map((root) => normalizeModArchivePath(root)?.toLocaleLowerCase("en-US"));
  const existing = new Map<string, string>();
  for (const rawPath of input.existingFiles) {
    if (typeof rawPath !== "string") {
      return { status: "blocked", reason: "invalid_inventory", conflicts: ["Existing-file inventory contains a non-string path."] };
    }
    const normalized = normalizeModArchivePath(rawPath);
    if (!normalized || normalized.length > (input.limits ?? DEFAULT_MOD_ARCHIVE_LIMITS).maxPathLength) {
      return { status: "blocked", reason: "invalid_inventory", conflicts: [rawPath] };
    }
    const key = normalized.toLocaleLowerCase("en-US");
    if (!roots.some((root) => root && (key === root || key.startsWith(root + "/")))) {
      return { status: "blocked", reason: "invalid_inventory", conflicts: [rawPath] };
    }
    if (existing.has(key)) {
      return { status: "blocked", reason: "invalid_inventory", conflicts: [existing.get(key)!, rawPath] };
    }
    existing.set(key, normalized);
  }

  const archiveEntries = validation.entries.filter((entry) => entry.kind === "file");
  const pathConflicts: string[] = [];
  for (const entry of validation.entries) {
    const key = entry.path.toLocaleLowerCase("en-US");
    for (const [existingKey, existingPath] of existing) {
      const existingIsParent = key.startsWith(existingKey + "/");
      const archiveFileIsParent = entry.kind === "file" && existingKey.startsWith(key + "/");
      const directoryMatchesExistingFile = entry.kind === "directory" && existingKey === key;
      if (existingIsParent || archiveFileIsParent || directoryMatchesExistingFile) {
        pathConflicts.push(existingPath + " ↔ " + entry.path);
      }
    }
  }
  if (pathConflicts.length) {
    return { status: "blocked", reason: "path_conflict", conflicts: [...new Set(pathConflicts)] };
  }

  const conflicts = archiveEntries
    .filter((entry) => existing.has(entry.path.toLocaleLowerCase("en-US")))
    .map((entry) => entry.path);
  if (conflicts.length && input.overwriteExisting !== true) {
    return { status: "blocked", reason: "existing_file_conflict", conflicts };
  }

  const entries = archiveEntries.map((entry): ModInstallPlanEntry => {
    const replacing = existing.has(entry.path.toLocaleLowerCase("en-US"));
    return {
      path: entry.path,
      sizeBytes: entry.sizeBytes,
      operation: replacing ? "replace" : "create",
      backupRequired: replacing,
    };
  });

  return {
    status: "ready",
    entries,
    totalBytes: entries.reduce((total, entry) => total + entry.sizeBytes, 0),
    overwriteCount: conflicts.length,
  };
}



export type InstalledModManifestSource = {
  folder: string;
  name: string | null;
  version: string | null;
  metadataStatus: "read" | "unknown";
};

/**
 * Build a draft manifest from the user's locally inspected mod metadata.
 * Unknown metadata falls back to the folder name; execution side always stays
 * unknown because ModInfo.xml inspection does not establish client/server rules.
 */
export function createInstalledModManifest(
  mods: readonly InstalledModManifestSource[],
): ModManifestEntry[] {
  return mods.map((mod) => {
    const name = mod.metadataStatus === "read" ? mod.name?.trim() : "";
    const version = mod.metadataStatus === "read" ? mod.version?.trim() : "";
    return {
      modId: name || mod.folder.trim(),
      version: version || "unknown",
      executionSide: "unknown",
    };
  });
}

export type ModManifestEntry = {
  modId: string;
  version: string;
  executionSide: ModExecutionSide;
};

export type ModManifestComparison = {
  status: "matched" | "warning" | "differences" | "invalid";
  missingOnClient: readonly string[];
  missingOnServer: readonly string[];
  versionMismatches: readonly { modId: string; clientVersion: string; serverVersion: string }[];
  unknownVersion: readonly string[];
  unknownSide: readonly string[];
  sideMismatches: readonly { modId: string; clientSide: ModExecutionSide; serverSide: ModExecutionSide }[];
  reasons: readonly string[];
};

/** Compare user-supplied manifests only; this never connects to a remote server. */
export function compareModManifests(clientInput: unknown, serverInput: unknown): ModManifestComparison {
  const invalid = (reason: string): ModManifestComparison => ({
    status: "invalid", missingOnClient: [], missingOnServer: [],
    versionMismatches: [], unknownVersion: [], unknownSide: [], sideMismatches: [], reasons: [reason],
  });
  const normalize = (input: unknown): Map<string, ModManifestEntry> | undefined => {
    if (!Array.isArray(input) || input.length > 2000) return undefined;
    const entries = new Map<string, ModManifestEntry>();
    for (const candidate of input) {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return undefined;
      const item = candidate as Record<string, unknown>;
      if (typeof item["modId"] !== "string" ||
          !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(item["modId"]) ||
          typeof item["version"] !== "string" ||
          !/^[a-z0-9][a-z0-9.+_-]{0,63}$/i.test(item["version"]) ||
          !["client", "server", "both", "unknown"].includes(String(item["executionSide"]))) return undefined;
      const key = item["modId"].toLocaleLowerCase("en-US");
      if (entries.has(key)) return undefined;
      entries.set(key, {
        modId: item["modId"], version: item["version"],
        executionSide: item["executionSide"] as ModExecutionSide,
      });
    }
    return entries;
  };
  const client = normalize(clientInput), server = normalize(serverInput);
  if (!client || !server) return invalid("A manifest is malformed, contains duplicate IDs, or exceeds 2,000 entries.");
  const missingOnClient: string[] = [], missingOnServer: string[] = [], unknownSide: string[] = [];
  const versionMismatches: { modId: string; clientVersion: string; serverVersion: string }[] = [];
  const unknownVersion: string[] = [];
  const sideMismatches: { modId: string; clientSide: ModExecutionSide; serverSide: ModExecutionSide }[] = [];
  for (const [key, serverMod] of server) {
    const clientMod = client.get(key);
    if (!clientMod) {
      if (serverMod.executionSide === "server" || serverMod.executionSide === "both") missingOnClient.push(serverMod.modId);
      if (serverMod.executionSide === "unknown") unknownSide.push(serverMod.modId);
      continue;
    }
    const clientVersionUnknown = clientMod.version.toLocaleLowerCase("en-US") === "unknown";
    const serverVersionUnknown = serverMod.version.toLocaleLowerCase("en-US") === "unknown";
    if (clientVersionUnknown || serverVersionUnknown) {
      unknownVersion.push(serverMod.modId);
    } else if (clientMod.version !== serverMod.version) {
      versionMismatches.push({ modId: serverMod.modId, clientVersion: clientMod.version, serverVersion: serverMod.version });
    }
    if (clientMod.executionSide !== serverMod.executionSide) {
      sideMismatches.push({ modId: serverMod.modId, clientSide: clientMod.executionSide, serverSide: serverMod.executionSide });
    }
    if (clientMod.executionSide === "unknown" || serverMod.executionSide === "unknown") unknownSide.push(serverMod.modId);
  }
  for (const [key, clientMod] of client) {
    if (!server.has(key)) {
      if (clientMod.executionSide === "client" || clientMod.executionSide === "both") missingOnServer.push(clientMod.modId);
      if (clientMod.executionSide === "unknown") unknownSide.push(clientMod.modId);
    }
  }
  const reasons = [
    ...(missingOnClient.length ? ["Some server-required mods are absent from the client manifest."] : []),
    ...(missingOnServer.length ? ["Some client-required mods are absent from the server manifest."] : []),
    ...(versionMismatches.length ? ["One or more mod versions differ between manifests."] : []),
    ...(unknownVersion.length ? ["One or more mod versions are unknown, so version equality could not be verified."] : []),
    ...(unknownSide.length ? ["Some mod execution-side requirements are unknown."] : []),
    ...(sideMismatches.length ? ["Some mods have inconsistent client/server execution-side declarations."] : []),
  ];
  const hasConcreteDifferences = missingOnClient.length > 0 || missingOnServer.length > 0 || versionMismatches.length > 0;
  return {
    status: hasConcreteDifferences ? "differences" : (unknownSide.length || unknownVersion.length || sideMismatches.length) ? "warning" : "matched",
    missingOnClient: missingOnClient.sort((a, b) => a.localeCompare(b)),
    missingOnServer: missingOnServer.sort((a, b) => a.localeCompare(b)),
    versionMismatches: versionMismatches.sort((a, b) => a.modId.localeCompare(b.modId)),
    unknownVersion: [...new Set(unknownVersion)].sort((a, b) => a.localeCompare(b)),
    unknownSide: [...new Set(unknownSide)].sort((a, b) => a.localeCompare(b)),
    sideMismatches: sideMismatches.sort((a, b) => a.modId.localeCompare(b.modId)),
    reasons: reasons.length ? reasons : ["The supplied manifests match for the declared mod sides and versions."],
  };
}
