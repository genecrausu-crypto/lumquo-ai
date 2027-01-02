export const CHAT_MODELS = [
  {
    id: "openrouter-free",
    label: "Free Models",
    description: "Free-only model router · $0 inference · rate-limited · no paid fallback",
    provider: "OpenRouter",
    avatar: "muso",
    model: "openrouter/free",
    cost: "free",
    freeOnly: true,
    enabled: true,
  },
  {
    id: "muso",
    label: "Muso",
    description: "Muse Glimmer 1.5 · free API variant · rate-limited",
    provider: "Meta",
    avatar: "muso",
    model: "meta/muse-glimmer-1.5:free",
    cost: "free",
    freeOnly: true,
    enabled: true,
  },
  {
    id: "lumquo-1",
    label: "Lumquo 1.0",
    description: "GPT-6 Astra · paid API · disabled pending explicit approval",
    provider: "OpenAI",
    avatar: "lumquo",
    model: "openai/gpt-6-astra",
    cost: "paid",
    freeOnly: false,
    enabled: false,
  },
  {
    id: "astra-6-3",
    label: "GPT-6.3 Astra",
    description: "GPT-6.3 Astra · paid API · disabled pending explicit approval",
    provider: "OpenAI",
    avatar: "openai",
    model: "openai/gpt-6.3-astra",
    cost: "paid",
    freeOnly: false,
    enabled: false,
  },
] as const;

export type ChatModelId = (typeof CHAT_MODELS)[number]["id"];
export const DEFAULT_CHAT_MODEL: ChatModelId = "muso";

export function resolveChatModel(id: string | undefined, fallbackId: ChatModelId = DEFAULT_CHAT_MODEL) {
  return CHAT_MODELS.find((item) => item.id === id)
    ?? CHAT_MODELS.find((item) => item.id === fallbackId)
    ?? CHAT_MODELS[0];
}

/** Resolves only models that are explicitly enabled for use without paid approval. */
export function resolveSelectableChatModel(id: string | undefined) {
  return CHAT_MODELS.find((item) => item.id === id && item.enabled)
    ?? CHAT_MODELS.find((item) => item.id === DEFAULT_CHAT_MODEL && item.enabled)
    ?? CHAT_MODELS.find((item) => item.enabled)
    ?? CHAT_MODELS[0];
}
