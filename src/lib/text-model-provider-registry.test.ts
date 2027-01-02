import { describe, expect, it } from "vitest";
import {
  TEXT_MODEL_PROVIDERS,
  getTextModelProvider,
  getTextModelProviderReadiness,
} from "@/lib/text-model-provider-registry";

describe("text-model provider catalogue", () => {
  it("uses unique provider IDs and complete model metadata", () => {
    const ids = TEXT_MODEL_PROVIDERS.map((provider) => provider.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const provider of TEXT_MODEL_PROVIDERS) {
      expect(provider.name.trim()).not.toBe("");
      expect(provider.modelApiId.trim()).not.toBe("");
      expect(provider.baseUrl.startsWith("https://")).toBe(true);
      expect(provider.sourceUrls.length).toBeGreaterThan(0);
    }
  });

  it("maps DeepSeek V4.1 Flash to the official API alias and latest verified serving version", () => {
    const deepseek = getTextModelProvider("deepseek-v4-1-flash");
    expect(deepseek).toMatchObject({
      provider: "DeepSeek",
      modelApiId: "deepseek-flash",
      servedVersion: "DeepSeek-V4.1-Flash-1214",
      baseUrl: "https://api.deepseek.com",
      verifiedAt: "2026-12-28",
      supportsVision: true,
      supportsToolCalls: true,
      contextTokens: 1_000_000,
      maxOutputTokens: 384_000,
    });
  });

  it("keeps the metered DeepSeek API disconnected, non-selectable and unavailable to fallback", () => {
    const deepseek = getTextModelProvider("deepseek-v4-1-flash");
    expect(deepseek).toMatchObject({
      billing: "paid_api",
      status: "not_connected",
      enabledByDefault: false,
      selectableInChat: false,
      autoFallbackAllowed: false,
      canGenerateInLumquo: false,
    });

    const readiness = getTextModelProviderReadiness("deepseek-v4-1-flash");
    expect(readiness.state).toBe("not_connected");
    expect(readiness.selectableInChat).toBe(false);
    expect(readiness.canGenerateInLumquo).toBe(false);
  });

  it("records the official metered token rates in USD per million tokens", () => {
    const pricing = getTextModelProvider("deepseek-v4-1-flash")!.pricing;
    expect(pricing).toMatchObject({
      currency: "USD",
      unit: "per_1m_tokens",
      inputCacheHitOffPeak: 0.003,
      inputCacheHitPeak: 0.006,
      inputCacheMissOffPeak: 0.15,
      inputCacheMissPeak: 0.3,
      outputOffPeak: 0.6,
      outputPeak: 1.2,
    });
  });

  it("fails closed for unknown text-model providers", () => {
    expect(getTextModelProvider("not-a-provider")).toBeUndefined();
    expect(getTextModelProviderReadiness("not-a-provider")).toMatchObject({
      state: "unknown",
      selectableInChat: false,
      canGenerateInLumquo: false,
    });
  });
});
