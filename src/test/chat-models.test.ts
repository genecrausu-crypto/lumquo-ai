import { describe, expect, it } from "vitest";
import {
  CHAT_MODELS,
  DEFAULT_CHAT_MODEL,
  resolveChatModel,
  resolveSelectableChatModel,
} from "@/lib/chat-models";
import { PHOTO_EDITING_ENABLED } from "@/lib/photo-edits";

describe("chat model availability and cost safety", () => {
  it("defaults to the free Muse Glimmer API variant", () => {
    const muso = resolveChatModel(DEFAULT_CHAT_MODEL);
    expect(DEFAULT_CHAT_MODEL).toBe("muso");
    expect(muso.model).toBe("meta/muse-glimmer-1.5:free");
    expect(muso.cost).toBe("free");
    expect(muso.freeOnly).toBe(true);
    expect(muso.enabled).toBe(true);
  });

  it("keeps the free router available with no paid fallback", () => {
    const router = resolveSelectableChatModel("openrouter-free");
    expect(router.model).toBe("openrouter/free");
    expect(router.freeOnly).toBe(true);
    expect(router.enabled).toBe(true);
  });

  it("does not restore a previously selected paid model", () => {
    expect(resolveSelectableChatModel("astra-6-3").id).toBe(DEFAULT_CHAT_MODEL);
    expect(resolveSelectableChatModel("lumquo-1").id).toBe(DEFAULT_CHAT_MODEL);
  });

  it("keeps paid Astra models disabled until approval", () => {
    const paidModels = CHAT_MODELS.filter((model) => model.cost === "paid");
    expect(paidModels.length).toBeGreaterThan(0);
    expect(paidModels.every((model) => !model.enabled)).toBe(true);
  });

  it("preserves historical model labels for already-saved messages", () => {
    expect(resolveChatModel("astra-6-3").label).toContain("GPT-6.3 Astra");
  });

  it("keeps paid photo editing disabled by default", () => {
    expect(PHOTO_EDITING_ENABLED).toBe(false);
  });
});
