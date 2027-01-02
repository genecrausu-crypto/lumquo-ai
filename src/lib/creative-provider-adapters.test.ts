import { describe, expect, it } from "vitest";
import {
  buildPollinationsClassicImageUrl,
  validateCreativeProviderRequest,
} from "@/lib/creative-provider-adapters";

describe("creative provider request validation", () => {
  it("normalizes a valid request with optional fields", () => {
    expect(validateCreativeProviderRequest({
      prompt: "  Create a cinematic image  ",
      aspectRatio: "16:9",
      durationSeconds: 30,
    })).toEqual({
      valid: true,
      request: {
        prompt: "Create a cinematic image",
        aspectRatio: "16:9",
        durationSeconds: 30,
      },
    });
  });

  it("omits optional fields when they are not supplied", () => {
    expect(validateCreativeProviderRequest({ prompt: "A simple prompt" })).toEqual({
      valid: true,
      request: { prompt: "A simple prompt" },
    });
  });

  it("rejects malformed or oversized prompts", () => {
    expect(validateCreativeProviderRequest(null)).toEqual({
      valid: false,
      reason: "invalid_request",
    });
    expect(validateCreativeProviderRequest({ prompt: "  " })).toEqual({
      valid: false,
      reason: "invalid_prompt",
    });
    expect(validateCreativeProviderRequest({ prompt: "x".repeat(4001) })).toEqual({
      valid: false,
      reason: "invalid_prompt",
    });
  });

  it("rejects invalid aspect ratios and durations", () => {
    expect(validateCreativeProviderRequest({
      prompt: "test",
      aspectRatio: "2:3",
    })).toEqual({ valid: false, reason: "invalid_aspect_ratio" });
    expect(validateCreativeProviderRequest({
      prompt: "test",
      durationSeconds: 0,
    })).toEqual({ valid: false, reason: "invalid_duration" });
    expect(validateCreativeProviderRequest({
      prompt: "test",
      durationSeconds: 601,
    })).toEqual({ valid: false, reason: "invalid_duration" });
  });
});


describe("Pollinations Classic public URL boundary", () => {
  it("uses only the fixed provider origin and bounded image parameters", () => {
    const value = buildPollinationsClassicImageUrl("  a blocky game avatar  ", 42);
    expect(value).toBe(
      "https://image.pollinations.ai/prompt/a%20blocky%20game%20avatar?width=768&height=768&seed=42&safe=true&private=true",
    );
  });

  it("encodes prompt delimiters instead of allowing caller-controlled query parameters", () => {
    const value = buildPollinationsClassicImageUrl("cats?width=1&seed=9", 7);
    expect(value).toBe(
      "https://image.pollinations.ai/prompt/cats%3Fwidth%3D1%26seed%3D9?width=768&height=768&seed=7&safe=true&private=true",
    );
  });

  it("rejects empty, oversized and invalid-seed inputs without building a URL", () => {
    expect(buildPollinationsClassicImageUrl("  ", 1)).toBeUndefined();
    expect(buildPollinationsClassicImageUrl("x".repeat(1001), 1)).toBeUndefined();
    expect(buildPollinationsClassicImageUrl("valid prompt", -1)).toBeUndefined();
    expect(buildPollinationsClassicImageUrl("valid prompt", 1.5)).toBeUndefined();
  });
});
