import { describe, expect, it } from "vitest";
import { maxScenesFor, parseScript, parseSceneLine, sceneSeconds, scriptProblem } from "@/lib/animated-video";
import { PLAN_CONFIG, videoAllowance } from "@/lib/plans";
import { videoPromptProblem, videosLeftToday } from "@/lib/video-rules";

describe("video creation rules", () => {
  it("gives Standard 5 videos each day of up to 1 minute (4 scenes)", () => {
    expect(PLAN_CONFIG.standard.dailyVideoLimit).toBe(5);
    expect(videosLeftToday("standard", 4)).toBe(1);
    expect(videosLeftToday("standard", 5)).toBe(0);
    expect(maxScenesFor(videoAllowance("standard", false).maxSeconds)).toBe(4);
  });
  it("plays 4 scenes for 1 minute and 32 scenes for 8 minutes", () => {
    expect(sceneSeconds() * 4).toBe(60);
    expect(sceneSeconds() * 32).toBe(480);
  });
  it("gives Premium 10 videos a day of up to 8 minutes (32 scenes)", () => {
    expect(PLAN_CONFIG.premium.dailyVideoLimit).toBe(10);
    expect(videosLeftToday("premium", 9)).toBe(1);
    expect(videosLeftToday("premium", 10)).toBe(0);
    expect(maxScenesFor(videoAllowance("premium", false).maxSeconds)).toBe(32);
  });
  it("turns each non-empty script line into one scene", () => {
    const scenes = parseScript(
      "1. A whale swims in the ocean.\n\nThen it snows. | snow | 🐧 | Winter",
    );
    expect(scenes).toHaveLength(2);
    expect(scenes[0]?.narration).toBe("A whale swims in the ocean.");
    expect(scenes[0]?.setting).toBe("ocean");
    expect(scenes[1]).toMatchObject({ setting: "snow", heading: "Winter" });
    expect(scenes[1]?.figures[0]?.figure).toBe("🐧");
    expect(parseSceneLine("  ", 0)).toBeNull();
  });
  it("refuses a script with more scenes than the plan allows", () => {
    const five = Array.from({ length: 5 }, (_, i) => `Scene number ${i} happens.`).join("\n");
    expect(scriptProblem(five, 4)).toMatch(/up to 4 scenes/);
    expect(scriptProblem(five, 32)).toBeNull();
    expect(scriptProblem("", 4)).toMatch(/at least one scene/);
  });
  it("refuses requests for footage that imitates reality and harmful content", () => {
    expect(videoPromptProblem("a photorealistic city street")).toMatch(/stylized animation/);
    expect(scriptProblem("A friendly robot waves.\nShow real footage of a deepfake.", 4)).toMatch(
      /stylized animation/,
    );
    expect(videoPromptProblem("a gory battle")).toMatch(/graphic or harmful/);
    expect(videoPromptProblem("a paper boat sailing down a river")).toBeNull();
  });
});
