import { createStoredZip } from "@/lib/stored-zip";
import { createShortManifest, createShortSrt, exportFileBaseName, splitShortScenes } from "@/lib/shorts-export";

export const SHORT_PACKAGE_MAX_BYTES = 30 * 1024 * 1024;

export type ShortSceneVisual = {
  sceneIndex: number;
  contentType: string;
  bytes: Uint8Array;
};

const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export function createShortFactoryPackageZip(input: {
  projectTitle: string;
  projectId: string;
  script: string;
  visualStyle: string;
  targetPlatform?: string;
  visuals: ShortSceneVisual[];
  exportedAt?: string;
}): { filename: string; blob: Blob; bytes: Uint8Array; visualCount: number; missingSceneIndexes: number[]; totalBytes: number } {
  const scenes = splitShortScenes(input.script);
  if (!scenes.length) throw new Error("Add a scene-by-scene script before exporting the Short package.");
  if (scenes.length > 100) throw new Error("A Short package can contain up to 100 scenes.");

  const seenScenes = new Set<number>();
  const files: Array<{ path: string; bytes: Uint8Array }> = [];
  const includedVisuals: Array<{ scene: number; path: string; media_type: string; size_bytes: number }> = [];
  let visualBytes = 0;

  for (const visual of input.visuals) {
    if (!Number.isInteger(visual.sceneIndex) || visual.sceneIndex < 1 || visual.sceneIndex > scenes.length) {
      throw new Error("A scene image is mapped to an invalid scene number.");
    }
    if (seenScenes.has(visual.sceneIndex)) {
      throw new Error("A Short package cannot contain two images for the same scene.");
    }
    seenScenes.add(visual.sceneIndex);

    const mediaType = visual.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
    const extension = IMAGE_TYPES[mediaType];
    if (!extension) {
      throw new Error("Scene " + visual.sceneIndex + " has an unsupported image format. Use PNG, JPEG or WebP.");
    }
    if (!(visual.bytes instanceof Uint8Array) || visual.bytes.byteLength === 0) {
      throw new Error("Scene " + visual.sceneIndex + " has an empty image file.");
    }

    const path = "visuals/scene-" + String(visual.sceneIndex).padStart(2, "0") + "." + extension;
    files.push({ path, bytes: visual.bytes });
    visualBytes += visual.bytes.byteLength;
    includedVisuals.push({
      scene: visual.sceneIndex,
      path,
      media_type: mediaType,
      size_bytes: visual.bytes.byteLength,
    });
  }

  const missingSceneIndexes = scenes.map((_, index) => index + 1).filter((scene) => !seenScenes.has(scene));
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const encoder = new TextEncoder();
  const baseManifest = createShortManifest({
    projectTitle: input.projectTitle,
    script: input.script,
    visualStyle: input.visualStyle,
    ...(input.targetPlatform !== undefined ? { targetPlatform: input.targetPlatform } : {}),
  });
  const manifest = {
    ...baseManifest,
    package_format: "lumquo-short-factory-package",
    package_version: 1,
    project_id: input.projectId,
    exported_at: exportedAt,
    included_scene_visuals: includedVisuals,
    missing_scene_visuals: missingSceneIndexes,
    total_visual_bytes: visualBytes,
    rendering_note: "This package includes a script, timed caption file, scene manifest and only the visual assets already saved in this project. It is not a rendered video or AI-generated footage.",
  };
  const readme = [
    "# " + input.projectTitle,
    "",
    "Lumquo YouTube Short project package",
    "Exported: " + exportedAt,
    "",
    "Contents: script.txt, captions.srt, project.json and any scene images that were already saved in this project.",
    "Missing visual scene numbers: " + (missingSceneIndexes.length ? missingSceneIndexes.join(", ") : "none"),
    "",
    "This is an editable creation package, not a rendered video. Voiceover and true AI-generated footage are not included.",
  ].join("\n") + "\n";

  files.push(
    { path: "script.txt", bytes: encoder.encode(input.script.trim() + "\n") },
    { path: "captions.srt", bytes: encoder.encode(createShortSrt(input.script)) },
    { path: "project.json", bytes: encoder.encode(JSON.stringify(manifest, null, 2) + "\n") },
    { path: "README.md", bytes: encoder.encode(readme) },
  );

  const archive = createStoredZip(files, { maxBytes: SHORT_PACKAGE_MAX_BYTES, maxFiles: 104 });
  return {
    filename: exportFileBaseName(input.projectTitle) + "-short-package.zip",
    blob: archive.blob,
    bytes: archive.bytes,
    visualCount: includedVisuals.length,
    missingSceneIndexes,
    totalBytes: archive.totalBytes,
  };
}
