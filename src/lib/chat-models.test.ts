import { describe, expect, it } from "vitest";
import { CHAT_MODELS, DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/chat-models";

describe("chat model catalogue", () => {
  it("offers a free-only OpenRouter route without changing the existing default", () => {
    const free = resolveChatModel("openrouter-free");
    expect(free.model).toBe("openrouter/free");
    expect(free.freeOnly).toBe(true);
    expect(free.cost).toBe("free");
    expect(DEFAULT_CHAT_MODEL).toBe("muso");
  });

  it("marks both free chat routes as free-only and keeps paid models disabled", () => {
    expect(CHAT_MODELS.filter((model) => model.freeOnly).map((model) => model.id)).toEqual([
      "openrouter-free",
      "muso",
    ]);
    expect(CHAT_MODELS.filter((model) => model.cost === "paid").every((model) => !model.enabled)).toBe(true);
  });

  it("resolves unknown model ids to the existing safe default", () => {
    expect(resolveChatModel("not-a-real-model").id).toBe(DEFAULT_CHAT_MODEL);
  });
});
