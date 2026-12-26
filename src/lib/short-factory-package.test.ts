import { describe, expect, it } from "vitest";
import { collectAvailableShortSceneVisuals, createShortFactoryPackageZip } from "@/lib/short-factory-package";

function readLocalEntries(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, Uint8Array>();
  let offset = 0;

  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    entries.set(name, bytes.subarray(dataStart, dataStart + size));
    offset = dataStart + size;
  }

  return entries;
}

describe("YouTube Short Factory package", () => {
  it("bundles the script, timed captions, manifest and saved scene visuals", () => {
    const archive = createShortFactoryPackageZip({
      projectTitle: "Deep Sea Stories",
      projectId: "project-1",
      script: "Opening hook\nThe glowing fish reveal",
      visualStyle: "illustrated",
      targetPlatform: "YouTube Shorts",
      exportedAt: "2026-12-26T20:00:00.000Z",
      visuals: [
        { sceneIndex: 2, contentType: "image/webp", bytes: new Uint8Array([1, 2, 3]) },
        { sceneIndex: 1, contentType: "image/png", bytes: new Uint8Array([4, 5, 6]) },
      ],
    });

    const entries = readLocalEntries(archive.bytes);
    const decoder = new TextDecoder();
    expect(archive.filename).toBe("deep-sea-stories-short-package.zip");
    expect(archive.visualCount).toBe(2);
    expect(archive.missingSceneIndexes).toEqual([]);
    expect(decoder.decode(entries.get("script.txt"))).toContain("Opening hook");
    expect(decoder.decode(entries.get("captions.srt"))).toContain("00:00:15,000");
    expect(decoder.decode(entries.get("project.json"))).toContain('"visuals/scene-02.webp"');
    expect(entries.get("visuals/scene-01.png")).toEqual(new Uint8Array([4, 5, 6]));
    expect(entries.get("visuals/scene-02.webp")).toEqual(new Uint8Array([1, 2, 3]));
    expect(entries.has("README.md")).toBe(true);
    expect(new DataView(archive.bytes.buffer).getUint32(archive.bytes.length - 22, true)).toBe(0x06054b50);
  });

  it("reports visual scenes that have not been generated without inventing them", () => {
    const archive = createShortFactoryPackageZip({
      projectTitle: "No visual yet",
      projectId: "project-2",
      script: "Scene one\nScene two",
      visualStyle: "paper",
      visuals: [],
    });
    expect(archive.missingSceneIndexes).toEqual([1, 2]);
    const entries = readLocalEntries(archive.bytes);
    expect(new TextDecoder().decode(entries.get("project.json"))).toContain('"missing_scene_visuals": [');
    expect(new TextDecoder().decode(entries.get("project.json"))).toContain('    1,\n    2');
  });

  it("rejects images mapped to invalid or duplicate scenes and unsupported media types", () => {
    const base = { projectTitle: "Bad package", projectId: "project-3", script: "One scene", visualStyle: "motion" };
    expect(() => createShortFactoryPackageZip({
      ...base,
      visuals: [{ sceneIndex: 2, contentType: "image/png", bytes: new Uint8Array([1]) }],
    })).toThrow("invalid scene number");
    expect(() => createShortFactoryPackageZip({
      ...base,
      visuals: [
        { sceneIndex: 1, contentType: "image/png", bytes: new Uint8Array([1]) },
        { sceneIndex: 1, contentType: "image/png", bytes: new Uint8Array([2]) },
      ],
    })).toThrow("two images");
    expect(() => createShortFactoryPackageZip({
      ...base,
      visuals: [{ sceneIndex: 1, contentType: "image/gif", bytes: new Uint8Array([1]) }],
    })).toThrow("unsupported image format");
  });
});

describe("saved scene visual downloads", () => {
  it("keeps a package export working when an image link is stale or unreachable", async () => {
    const result = await collectAvailableShortSceneVisuals([
      { sceneIndex: 1, url: "https://example.test/one.png", contentType: "image/png" },
      { sceneIndex: 2, url: "https://example.test/two.png", contentType: "image/jpeg" },
      { sceneIndex: 3, url: "https://example.test/three.gif", contentType: "image/gif" },
    ], async (url) => {
      if (url.endsWith("two.png")) throw new Error("expired signed URL");
      return {
        ok: true,
        headers: { get: () => "image/png" },
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      } as Response;
    });

    expect(result.visuals.map((visual) => visual.sceneIndex)).toEqual([1]);
    expect(result.unavailableSceneIndexes).toEqual([2, 3]);

    const archive = createShortFactoryPackageZip({
      projectTitle: "Partial visual package",
      projectId: "project-4",
      script: "Scene one\\nScene two\\nScene three",
      visualStyle: "illustrated",
      visuals: result.visuals,
    });
    expect(archive.visualCount).toBe(1);
    expect(archive.missingSceneIndexes).toEqual([2, 3]);
  });

  it("skips an image that would exceed the remaining package image budget", async () => {
    const result = await collectAvailableShortSceneVisuals([
      { sceneIndex: 1, url: "https://example.test/one.png", contentType: "image/png" },
      { sceneIndex: 2, url: "https://example.test/two.png", contentType: "image/png" },
    ], async () => ({
      ok: true,
      headers: { get: () => "image/png" },
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as Response), 4);

    expect(result.visuals.map((visual) => visual.sceneIndex)).toEqual([1]);
    expect(result.unavailableSceneIndexes).toEqual([2]);
  });

  it("rejects duplicated scene sources instead of silently choosing one", async () => {
    const fetcher = async () => {
      throw new Error("Duplicate scenes must be rejected before downloading.");
    };
    await expect(collectAvailableShortSceneVisuals([
      { sceneIndex: 1, url: "https://example.test/one.png" },
      { sceneIndex: 1, url: "https://example.test/duplicate.png" },
    ], fetcher)).rejects.toThrow("two images");
  });
});
