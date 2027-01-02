export type TextModelProviderBilling = "paid_api" | "free_public_api" | "consumer_app";
export type TextModelProviderStatus = "available" | "not_connected" | "manual" | "blocked";

export type TextModelProvider = {
  id: string;
  name: string;
  provider: string;
  modelApiId: string;
  servedVersion: string;
  baseUrl: string;
  billing: TextModelProviderBilling;
  status: TextModelProviderStatus;
  enabledByDefault: false;
  selectableInChat: false;
  autoFallbackAllowed: false;
  canGenerateInLumquo: false;
  supportsVision: boolean;
  supportsToolCalls: boolean;
  contextTokens: number;
  maxOutputTokens: number;
  pricing: {
    currency: "USD";
    unit: "per_1m_tokens";
    inputCacheHitOffPeak: number;
    inputCacheHitPeak: number;
    inputCacheMissOffPeak: number;
    inputCacheMissPeak: number;
    outputOffPeak: number;
    outputPeak: number;
    peakHoursUtc: string;
  };
  verifiedAt: string;
  sourceUrls: readonly string[];
  summary: string;
  requirements: string;
};

export const TEXT_MODEL_PROVIDERS = [
  {
    id: "deepseek-v4-1-flash",
    name: "DeepSeek V4.1 Flash",
    provider: "DeepSeek",
    modelApiId: "deepseek-flash",
    servedVersion: "DeepSeek-V4.1-Flash-1214",
    baseUrl: "https://api.deepseek.com",
    billing: "paid_api",
    status: "not_connected",
    enabledByDefault: false,
    selectableInChat: false,
    autoFallbackAllowed: false,
    canGenerateInLumquo: false,
    supportsVision: true,
    supportsToolCalls: true,
    contextTokens: 1_000_000,
    maxOutputTokens: 384_000,
    pricing: {
      currency: "USD",
      unit: "per_1m_tokens",
      inputCacheHitOffPeak: 0.003,
      inputCacheHitPeak: 0.006,
      inputCacheMissOffPeak: 0.15,
      inputCacheMissPeak: 0.3,
      outputOffPeak: 0.6,
      outputPeak: 1.2,
      peakHoursUtc: "01:00–04:00 and 06:00–10:00 UTC, Monday–Friday, excluding Chinese public holidays",
    },
    verifiedAt: "2026-12-28",
    sourceUrls: [
      "https://api-docs.deepseek.com/quick_start/pricing/",
      "https://api-docs.deepseek.com/updates/",
    ],
    summary:
      "Mapped for future evaluation. The official deepseek-flash API alias currently serves DeepSeek-V4.1-Flash-1214, updated December 14, 2026.",
    requirements:
      "The official API is metered and is not a permanently free API. This catalogue entry is disconnected, excluded from the chat selector and free-only route, and cannot be invoked or used as an automatic fallback. No API key, provider credential, account balance or paid usage is configured. The free consumer app is a separate manual service and does not provide Lumquo with a free developer API.",
  },
] as const satisfies readonly TextModelProvider[];

export type TextModelProviderId = (typeof TEXT_MODEL_PROVIDERS)[number]["id"];

export function getTextModelProvider(id: string): TextModelProvider | undefined {
  return TEXT_MODEL_PROVIDERS.find((provider) => provider.id === id);
}

export function getTextModelProviderReadiness(id: string) {
  const provider = getTextModelProvider(id);
  if (!provider) {
    return {
      state: "unknown" as const,
      selectableInChat: false,
      canGenerateInLumquo: false,
      explanation: "This text-model provider is not in the reviewed catalogue.",
    };
  }

  return {
    state: provider.status,
    billing: provider.billing,
    selectableInChat: provider.selectableInChat,
    canGenerateInLumquo: provider.canGenerateInLumquo,
    explanation: provider.requirements,
  };
}
