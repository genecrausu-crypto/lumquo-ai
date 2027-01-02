import { describe, expect, it } from "vitest";
import {
  CREATIVE_PROVIDERS,
  getCreativeProvider,
  getCreativeProviderReadiness,
  getCreativeProviders,
} from "@/lib/creative-provider-registry";
import {
  getCloudCreativeProviderAdapter,
  getConnectedCloudCreativeAdapters,
} from "@/lib/creative-provider-adapters";

describe("creative provider catalogue and readiness", () => {
  it("uses unique IDs and complete descriptions", () => {
    const ids = CREATIVE_PROVIDERS.map((provider) => provider.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const provider of CREATIVE_PROVIDERS) {
      expect(provider.name.trim()).not.toBe("");
      expect(provider.summary.trim()).not.toBe("");
      expect(provider.requirements.trim()).not.toBe("");
    }
  });

  it("keeps every option disabled by default and only whitelists the free public route", () => {
    expect(CREATIVE_PROVIDERS.every((provider) => provider.enabledByDefault === false)).toBe(true);
    expect(
      CREATIVE_PROVIDERS.filter((provider) => provider.canGenerateInLumquo).map((provider) => provider.id),
    ).toEqual(["pollinations-classic-image"]);
  });

  it("exposes the limited no-key Pollinations image route without enabling it by default", () => {
    const pollinations = getCreativeProvider("pollinations-classic-image");
    expect(pollinations?.status).toBe("free_limited");
    expect(pollinations?.billing).toBe("free_public_api");
    expect(pollinations?.canGenerateInLumquo).toBe(true);
    expect(pollinations?.enabledByDefault).toBe(false);
    expect(pollinations?.requirements).toContain("one image every 45 seconds per IP");
    expect(pollinations?.requirements).toContain("768");
    expect(getCreativeProviderReadiness("pollinations-classic-image").canGenerateInLumquo).toBe(true);
  });

  it("records Cloudflare's free daily allocation without treating the API as no-key or enabling it", () => {
    const cloudflare = getCreativeProvider("cloudflare-workers-ai-flux-schnell");
    expect(cloudflare?.billing).toBe("metered_api");
    expect(cloudflare?.status).toBe("not_connected");
    expect(cloudflare?.enabledByDefault).toBe(false);
    expect(cloudflare?.canGenerateInLumquo).toBe(false);
    expect(cloudflare?.requirements).toContain("10,000 AI Neurons per day");
    expect(cloudflare?.requirements).toContain("$0.011 per 1,000 Neurons");
    expect(getCloudCreativeProviderAdapter("cloudflare-workers-ai-flux-schnell")).toBeUndefined();
  });

  it("separates consumer-app access from paid developer APIs", () => {
    const geminiApp = getCreativeProvider("gemini-nano-banana-3-app");
    const googleVids = getCreativeProvider("google-vids-manual");
    const geminiApi = getCreativeProvider("gemini-nano-banana-3-api");

    expect(geminiApp?.billing).toBe("consumer_app");
    expect(geminiApp?.status).toBe("manual");
    expect(geminiApp?.requirements).toContain("not a free Gemini developer API");
    expect(googleVids?.billing).toBe("consumer_app");
    expect(googleVids?.status).toBe("manual");
    expect(googleVids?.requirements).toContain("not a Lumquo API");
    expect(geminiApi?.billing).toBe("paid_api");
    expect(geminiApi?.status).toBe("not_connected");
  });

  it("keeps paid cloud providers disconnected", () => {
    const paidProviders = CREATIVE_PROVIDERS.filter(
      (provider) => provider.billing === "paid_api",
    );
    expect(paidProviders.length).toBeGreaterThan(0);
    expect(paidProviders.every((provider) => provider.status === "not_connected")).toBe(true);
    expect(paidProviders.every((provider) => !provider.canGenerateInLumquo)).toBe(true);
  });

  it("blocks local video generation on the known 4 GB RX 580", () => {
    const ltx = getCreativeProvider("ltx-2-5-local");
    expect(ltx?.kind).toBe("local");
    expect(ltx?.status).toBe("blocked");
    expect(ltx?.billing).toBe("local_compute");
    expect(ltx?.requirements).toContain("4 GB Radeon RX 580");
    expect(getCreativeProviderReadiness("ltx-2-5-local").state).toBe("blocked");
  });

  it("returns distinct readiness explanations for manual, paid and unknown routes", () => {
    expect(getCreativeProviderReadiness("google-vids-manual").state).toBe("manual");
    expect(getCreativeProviderReadiness("google-vids-manual").canGenerateInLumquo).toBe(false);
    expect(getCreativeProviderReadiness("gemini-omni-video-api").state).toBe("not_connected");
    expect(getCreativeProviderReadiness("unknown-provider").state).toBe("unknown");
  });

  it("filters providers by image or video capability", () => {
    expect(getCreativeProviders("image").every((provider) => provider.modality === "image")).toBe(true);
    expect(getCreativeProviders("video").every((provider) => provider.modality === "video")).toBe(true);
  });

  it("has no registered cloud adapters and cannot resolve a provider call", () => {
    expect(getConnectedCloudCreativeAdapters()).toEqual([]);
    expect(getCloudCreativeProviderAdapter("gemini-nano-banana-3-api")).toBeUndefined();
    expect(getCloudCreativeProviderAdapter("gemini-omni-video-api")).toBeUndefined();
  });
});
