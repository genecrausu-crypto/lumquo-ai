import { describe, expect, it } from "vitest";
import { deriveThreadTitle } from "@/lib/thread-title";

describe("Conversation titles", () => {
  it("uses keywords from the first message", () => {
    expect(deriveThreadTitle("Can you help me plan a vegetable garden in spring?")).toBe(
      "Help Plan Vegetable Garden Spring",
    );
  });

  it("keeps short prompts meaningful", () => {
    expect(deriveThreadTitle("Explain quantum computing")).toBe("Explain Quantum Computing");
  });

  it("gives an empty prompt a usable fallback", () => {
    expect(deriveThreadTitle("   ")).toBe("New conversation");
  });
});
