export const CHAT_MODELS = [
  {
    id: "openrouter-free",
    label: "Free Models",
    description: "Free-only OpenRouter router · $0 model inference · rate-limited · no paid fallback",
    provider: "OpenRouter",
    avatar: "muso",
    model: "openrouter/free",
    cost: "free",
    freeOnly: true,
  },
  {
    id: "muso",
    label: "Muso",
    description: "Fast everyday chat",
    provider: "Meta",
    avatar: "muso",
    model: "meta/muse-glimmer-1.5",
    cost: "low",
    freeOnly: false,
  },
  {
    id: "lumquo-1",
    label: "Lumquo 1.0",
    description: "Lumquo assistant · powered by GPT-6 Astra",
    provider: "OpenAI",
    avatar: "lumquo",
    model: "openai/gpt-6-astra",
    cost: "high",
    freeOnly: false,
  },
  {
    id: "astra-6-3",
    label: "GPT-6.3 Astra",
    description: "Latest flagship for demanding work",
    provider: "OpenAI",
    avatar: "openai",
    model: "openai/gpt-6.3-astra",
    cost: "high",
    freeOnly: false,
  },
] as const;

export type ChatModelId = (typeof CHAT_MODELS)[number]["id"];
export const DEFAULT_CHAT_MODEL: ChatModelId = "muso";

export function resolveChatModel(id: string | undefined, fallbackId: ChatModelId = DEFAULT_CHAT_MODEL) {
  return CHAT_MODELS.find((item) => item.id === id)
    ?? CHAT_MODELS.find((item) => item.id === fallbackId)
    ?? CHAT_MODELS[0];
}
