import { describe, expect, it } from "vitest";
import { PLAN_CONFIG } from "@/lib/plans";
import {
  buildScenePrompt,
  isLengthAllowed,
  sceneCountFor,
  videoPromptProblem,
  videosLeftToday,
} from "@/lib/video-rules";

describe("video creation rules", () => {
  it("gives Standard 1 video a day of up to 1 minute", () => {
    expect(PLAN_CONFIG.standard.dailyVideoLimit).toBe(1);
    expect(videosLeftToday("standard", 1)).toBe(0);
    expect(isLengthAllowed("standard", 60)).toBe(true);
    expect(isLengthAllowed("standard", 120)).toBe(false);
  });
  it("gives Premium 2 videos a day of up to 8 minutes", () => {
    expect(PLAN_CONFIG.premium.dailyVideoLimit).toBe(2);
    expect(videosLeftToday("premium", 1)).toBe(1);
    expect(videosLeftToday("premium", 5)).toBe(0);
    expect(isLengthAllowed("premium", 480)).toBe(true);
    expect(isLengthAllowed("premium", 960)).toBe(false);
  });
  it("builds a video from 15-second scenes", () => {
    expect(sceneCountFor(15)).toBe(1);
    expect(sceneCountFor(60)).toBe(4);
    expect(sceneCountFor(480)).toBe(32);
  });
  it("refuses requests for footage that imitates reality", () => {
    expect(videoPromptProblem("a photorealistic city street at night")).not.toBeNull();
    expect(videoPromptProblem("a deepfake of a politician")).not.toBeNull();
  });
  it("refuses sexual or graphic ideas", () => {
    expect(videoPromptProblem("a nude figure dancing")).not.toBeNull();
    expect(videoPromptProblem("a gory battle")).not.toBeNull();
  });
  it("accepts an ordinary animated idea", () => {
    expect(videoPromptProblem("What if the Earth was -100°C for ten years?")).toBeNull();
  });
  it("always asks for clearly animated, non-photorealistic scenes", () => {
    expect(buildScenePrompt("an orca offering a fish", "illustrated")).toContain(
      "not photorealistic",
    );
  });
});
