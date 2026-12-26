import { describe, expect, it } from "vitest";
import {
  createProjectSourceZip,
  PROJECT_SOURCE_EXPORT_MAX_BYTES,
} from "@/lib/project-source-export";

function readLocalEntries(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, string>();
  let offset = 0;

  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    entries.set(name, decoder.decode(bytes.subarray(dataStart, dataStart + size)));
    offset = dataStart + size;
  }

  return entries;
}

describe("project source ZIP export", () => {
  it("exports only current revisions and includes a manifest and safe README", async () => {
    const archive = createProjectSourceZip({
      projectTitle: "Roblox: Forest Survival",
      projectId: "project-1",
      exportedAt: "2026-12-26T20:00:00.000Z",
      files: [
        { path: "src/ServerScriptService/Zombies.server.lua", content: "print('v2')", version: 2, is_current: true },
        { path: "src/ServerScriptService/Zombies.server.lua", content: "print('v1')", version: 1, is_current: false },
        { path: "README.md", content: "Game notes", version: 1, is_current: true },
      ],
    });

    const bytes = new Uint8Array(await archive.blob.arrayBuffer());
    const entries = readLocalEntries(bytes);
    expect(archive.filename).toBe("roblox-forest-survival-source.zip");
    expect(archive.fileCount).toBe(2);
    expect(entries.get("src/ServerScriptService/Zombies.server.lua")).toBe("print('v2')");
    expect(entries.has("_lumquo/manifest.json")).toBe(true);
    expect(entries.get("_lumquo/manifest.json")).toContain('"version": 2');
    expect(entries.get("_lumquo/README.md")).toContain("has not executed or tested");
    expect(new DataView(bytes.buffer).getUint32(bytes.length - 22, true)).toBe(0x06054b50);
  });

  it("rejects unsafe paths, case-insensitive collisions and reserved export paths", () => {
    const base = { projectTitle: "Test", projectId: "project-2", exportedAt: "2026-12-26T20:00:00.000Z" };
    expect(() => createProjectSourceZip({
      ...base,
      files: [{ path: "../secret.txt", content: "no", version: 1, is_current: true }],
    })).toThrow("unsafe path");
    expect(() => createProjectSourceZip({
      ...base,
      files: [
        { path: "Source/Main.lua", content: "a", version: 1, is_current: true },
        { path: "source/main.lua", content: "b", version: 1, is_current: true },
      ],
    })).toThrow("duplicate file paths");
    expect(() => createProjectSourceZip({
      ...base,
      files: [{ path: "_lumquo/manifest.json", content: "fake", version: 1, is_current: true }],
    })).toThrow("reserved Lumquo");
  });

  it("rejects empty or oversized current source bundles", () => {
    const base = { projectTitle: "Test", projectId: "project-3" };
    expect(() => createProjectSourceZip({
      ...base,
      files: [{ path: "src/a.lua", content: "old", version: 1, is_current: false }],
    })).toThrow("no current project source files");
    expect(() => createProjectSourceZip({
      ...base,
      files: [{
        path: "src/a.lua",
        content: "x".repeat(PROJECT_SOURCE_EXPORT_MAX_BYTES + 1),
        version: 1,
        is_current: true,
      }],
    })).toThrow("limited to 30 MB");
  });
});
