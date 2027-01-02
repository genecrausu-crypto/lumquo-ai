import { createHash } from "node:crypto";

export type RobloxProjectSource = {
  source_path: string;
  name: string;
  script_class: "Script" | "LocalScript" | "ModuleScript";
  target_service: "ServerScriptService" | "StarterPlayerScripts" | "ReplicatedStorage";
  checksum: string;
  source: string;
};

const MAX_ROBLOX_SOURCE_BYTES = 64 * 1024;

/** Maps a current Lumquo .lua project file to a safe Studio import descriptor. */
export function mapRobloxProjectSourceFile(path: string, source: string): RobloxProjectSource | null {
  if (typeof path !== "string" || path.length > 240 || typeof source !== "string") return null;
  if (!source.length || source.includes("\0") || Buffer.byteLength(source, "utf8") > MAX_ROBLOX_SOURCE_BYTES) return null;

  const match = /^src\/(server|client|shared)\/([A-Za-z0-9_./-]+)\.lua$/.exec(path);
  if (!match) return null;
  const area = match[1];
  const relativePath = match[2] ?? "";
  const segments = relativePath.split("/");
  if (segments.some((part) => !part || part === "." || part === "..")) return null;

  const fileName = segments.at(-1)?.replace(/\.lua$/, "") ?? "";
  const name = fileName.replace(/\.(server|client)$/, "");
  if (!/^[A-Za-z0-9 _.-]{1,80}$/.test(name)) return null;

  const script_class = area === "server" ? "Script" : area === "client" ? "LocalScript" : "ModuleScript";
  const target_service = area === "server" ? "ServerScriptService"
    : area === "client" ? "StarterPlayerScripts" : "ReplicatedStorage";
  return {
    source_path: path, name, script_class, target_service,
    checksum: createHash("sha256").update(source, "utf8").digest("hex"), source,
  };
}
