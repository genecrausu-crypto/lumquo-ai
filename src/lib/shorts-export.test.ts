import { describe, expect, it } from "vitest";
import {
  createShortManifest,
  createShortSrt,
  exportFileBaseName,
  splitShortScenes,
} from "@/lib/shorts-export";

describe("YouTube Short exports", () => {
  it("splits non-empty narration lines into ordered scenes", () => {
    expect(splitShortScenes(" first line \r\n\n second line ")).toEqual(["first line", "second line"]);
  });

  it("creates valid SRT timing for 15-second storyboard scenes", () => {
    expect(createShortSrt("Opening hook\nThe reveal")).toBe(
      "1\n00:00:00,000 --> 00:00:15,000\nOpening hook\n\n" +
      "2\n00:00:15,000 --> 00:00:30,000\nThe reveal",
    );
  });

  it("handles long durations and invalid scene durations safely", () => {
    expect(createShortSrt("A\nB", 30)).toContain("00:00:30,000 --> 00:01:00,000");
    expect(createShortSrt("A", Number.NaN)).toContain("00:00:00,000 --> 00:00:15,000");
  });

  it("creates filesystem-safe project names", () => {
    expect(exportFileBaseName("Deep Sea: Why Fish Glow!")).toBe("deep-sea-why-fish-glow");
    expect(exportFileBaseName("💙")).toBe("lumquo-short");
  });

  it("produces a truthful manifest with scene and asset mapping", () => {
    const manifest = createShortManifest({
      projectTitle: "Deep Sea Short",
      script: "Hook\nReveal",
      visualStyle: "illustrated",
      targetPlatform: "YouTube Shorts",
    });
    expect(manifest.scene_count).toBe(2);
    expect(manifest.estimated_duration_seconds).toBe(30);
    expect(manifest.scenes[1]?.visual_asset_name).toBe("Scene 02 visual");
    expect(manifest.rendering_note).toContain("does not claim");
  });
});
