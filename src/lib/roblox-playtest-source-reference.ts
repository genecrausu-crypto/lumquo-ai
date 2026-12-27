export type RobloxSourceFileRevision = {
  id: string;
  path: string;
  content: string;
  version: number;
};

export type RobloxSourceReference = {
  file_id: string;
  source_path: string;
  version: number;
  line: number;
  studio_script_path: string;
};

function toStudioScriptPath(sourcePath: string): string | null {
  const match = /^src\/(server|client|shared)\/([A-Za-z0-9_./-]+)\.lua$/.exec(sourcePath);
  if (!match) return null;
  const area = match[1];
  const relative = match[2] ?? "";
  const segments = relative.split("/");
  if (segments.some((part) => !part || part === "." || part === "..")) return null;
  const last = segments.pop();
  if (!last) return null;
  const scriptName = last.replace(/\.(server|client)$/, "");
  if (!/^[A-Za-z0-9_.-]{1,80}$/.test(scriptName)) return null;
  const folder = area === "server" ? "ServerScriptService"
    : area === "client" ? "StarterPlayer.StarterPlayerScripts"
    : "ReplicatedStorage.Shared";
  return [folder, ...segments, scriptName].join(".");
}

/**
 * Resolves only explicit Roblox stack frames that map to one current Lumquo
 * source revision. Ambiguous names, stale/non-current files and invalid line
 * numbers are deliberately left unresolved.
 */
export function resolveRobloxPlaytestSourceReference(
  message: string,
  files: RobloxSourceFileRevision[],
): RobloxSourceReference | null {
  const framePattern = /Script ['"]([A-Za-z0-9_. -]{1,240})['"], Line (\d+)/g;
  for (const match of message.matchAll(framePattern)) {
    const studioPath = match[1];
    const lineText = match[2];
    if (!studioPath || !lineText) continue;
    const line = Number(lineText);
    if (!Number.isSafeInteger(line) || line < 1) continue;
    const candidates = files.flatMap((file) => {
      if (!file || typeof file.id !== "string" || typeof file.path !== "string"
        || typeof file.content !== "string" || !Number.isSafeInteger(file.version) || file.version < 1) return [];
      if (toStudioScriptPath(file.path) !== studioPath) return [];
      const lineCount = file.content.split("\n").length;
      if (line > lineCount) return [];
      return [{
        file_id: file.id,
        source_path: file.path,
        version: file.version,
        line,
        studio_script_path: studioPath,
      }];
    });
    if (candidates.length === 1) return candidates[0] ?? null;
  }
  return null;
}
