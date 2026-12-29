import { describe, expect, it } from "vitest";
import { GAME_MOD_SOURCES, getGameModSources } from "@/lib/game-mod-catalogue";

describe("7 Days to Die mod source catalogue", () => {
  it("contains unique, HTTPS-only source links", () => {
    const ids = GAME_MOD_SOURCES.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const source of GAME_MOD_SOURCES) {
      const url = new URL(source.url);
      expect(url.protocol).toBe("https:");
      expect(url.username).toBe("");
      expect(url.password).toBe("");
      expect(source.name.trim()).not.toBe("");
      expect(source.description.trim()).not.toBe("");
    }
  });

  it("keeps every source as manual discovery and requires author review", () => {
    expect(GAME_MOD_SOURCES.every((source) => source.access === "manual")).toBe(true);
    expect(GAME_MOD_SOURCES.every((source) => source.requiresAuthorReview)).toBe(true);
  });

  it("returns a fresh list without exposing a mutable catalogue array", () => {
    const first = getGameModSources();
    const second = getGameModSources();
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });
});
