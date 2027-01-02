export function splitShortScenes(script: string): string[] {
  return script.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function timestamp(totalMilliseconds: number): string {
  const safe = Math.max(0, Math.floor(totalMilliseconds));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const milliseconds = safe % 1000;
  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0"),
  ].join(":") + "," + String(milliseconds).padStart(3, "0");
}

/** One caption cue per narration scene, using the current 15-second storyboard timing. */
export function createShortSrt(script: string, secondsPerScene = 15): string {
  const safeDuration = Number.isFinite(secondsPerScene) && secondsPerScene > 0
    ? secondsPerScene
    : 15;
  return splitShortScenes(script).map((scene, index) => {
    const start = timestamp(index * safeDuration * 1000);
    const end = timestamp((index + 1) * safeDuration * 1000);
    return `${index + 1}\n${start} --> ${end}\n${scene}`;
  }).join("\n\n");
}

export function exportFileBaseName(projectTitle: string): string {
  const slug = projectTitle
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "lumquo-short";
}

export function createShortManifest(input: {
  projectTitle: string;
  script: string;
  visualStyle: string;
  targetPlatform?: string;
}) {
  const scenes = splitShortScenes(input.script);
  return {
    format: "lumquo-short-project",
    version: 1,
    project_title: input.projectTitle,
    target_platform: input.targetPlatform || "YouTube Shorts",
    visual_style: input.visualStyle,
    estimated_scene_duration_seconds: 15,
    estimated_duration_seconds: scenes.length * 15,
    scene_count: scenes.length,
    scenes: scenes.map((narration, index) => ({
      scene: index + 1,
      narration,
      visual_asset_name: `Scene ${String(index + 1).padStart(2, "0")} visual`,
      caption_start_seconds: index * 15,
      caption_end_seconds: (index + 1) * 15,
    })),
    rendering_note: "This manifest describes a storyboard/editing package. It does not claim voiceover or true AI-generated footage exists.",
  };
}

export type VersionedSceneAsset = {
  version: number;
  metadata?: Record<string, unknown> | null;
};

/** Keep the newest version of each scene and return it in storyboard order. */
export function latestSceneAssets<T extends VersionedSceneAsset>(
  assets: T[],
): Array<{ asset: T; sceneIndex: number }> {
  const latest = new Map<number, T>();
  for (const asset of assets) {
    const sceneIndex = Number(asset.metadata?.["scene_index"]);
    if (!Number.isInteger(sceneIndex) || sceneIndex < 1) continue;
    const current = latest.get(sceneIndex);
    if (!current || asset.version > current.version) latest.set(sceneIndex, asset);
  }
  return [...latest.entries()]
    .sort(([a], [b]) => a - b)
    .map(([sceneIndex, asset]) => ({ asset, sceneIndex }));
}
