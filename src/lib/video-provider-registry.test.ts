import { describe, expect, it } from "vitest";
import {
  getVideoProvider,
  getVideoProvidersByStatus,
  VIDEO_PROVIDERS,
} from "@/lib/video-provider-registry";

describe("video provider registry", () => {
  it("uses unique IDs and complete provider descriptions", () => {
    const ids = VIDEO_PROVIDERS.map((provider) => provider.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const provider of VIDEO_PROVIDERS) {
      expect(provider.name.trim()).not.toBe("");
      expect(provider.summary.trim()).not.toBe("");
      expect(provider.requirements.trim()).not.toBe("");
    }
  });

  it("keeps every external provider disabled until explicitly configured", () => {
    expect(VIDEO_PROVIDERS.every((provider) => provider.enabledByDefault === false)).toBe(true);
    expect(getVideoProvider("gemini-omni-api")?.billing).toBe("paid_api");
    expect(getVideoProvider("kling-api")?.status).toBe("not_connected");
  });

  it("does not describe Google Vids manual export as a Lumquo API integration", () => {
    const googleVids = getVideoProvider("google-vids-manual");
    expect(googleVids?.status).toBe("manual");
    expect(googleVids?.billing).toBe("free_app");
    expect(googleVids?.requirements).toContain("not a developer API");
    expect(googleVids?.requirements).toContain("January 31, 2027");
  });

  it("marks the LTX local route incompatible with the current 4 GB RX 580", () => {
    const ltx = getVideoProvider("ltx-local");
    expect(ltx?.kind).toBe("local");
    expect(ltx?.userHardwareCompatible).toBe(false);
    expect(ltx?.status).toBe("blocked");
    expect(ltx?.requirements).toContain("4 GB Radeon RX 580");
  });

  it("supports filtering by connection status", () => {
    expect(getVideoProvidersByStatus("not_connected").every((provider) => provider.status === "not_connected")).toBe(true);
  });
});
