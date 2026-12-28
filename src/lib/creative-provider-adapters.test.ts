import { describe, expect, it } from "vitest";
import { validateCreativeProviderRequest } from "@/lib/creative-provider-adapters";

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
