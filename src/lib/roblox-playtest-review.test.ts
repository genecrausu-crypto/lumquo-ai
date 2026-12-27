import { describe, expect, it } from "vitest";
import { createRobloxPlaytestReview } from "@/lib/roblox-playtest-review";

describe("Roblox playtest review", () => {
  it("classifies common Studio errors with cautious investigation steps", () => {
    const report = createRobloxPlaytestReview([
      { level: "error", message: "attempt to index nil with 'Parent'" },
      { level: "warning", message: "Infinite yield possible on WaitForChild" },
      { level: "error", message: "Something unexpected happened" },
    ]);

    expect(report.error_count).toBe(2);
    expect(report.warning_count).toBe(1);
    expect(report.diagnostics.map((item) => item.category)).toEqual([
      "nil_reference",
      "missing_dependency",
      "runtime_error",
    ]);
    expect(report.diagnostics.every((item) => item.automatic_fix_available === false)).toBe(true);
  });

  it("redacts common secrets and control characters from report text", () => {
    const report = createRobloxPlaytestReview([
      { level: "error", message: "failed sk-abcdefghijklmnop\u0007 request" },
    ]);
    expect(report.diagnostics[0]?.summary).not.toContain("sk-");
    expect(report.safety.requires_human_review).toBe(true);
    expect(report.diagnostics[0]?.message).toContain("[REDACTED]");
    expect(report.diagnostics[0]?.message).not.toContain("sk-");
  });

  it("preserves sanitized Output text so a human can inspect the evidence", () => {
    const report = createRobloxPlaytestReview([
      { level: "error", message: "attempt to index nil with Parent" },
    ]);
    expect(report.diagnostics[0]?.message).toBe("attempt to index nil with Parent");
  });

  it("bounds reports to the Studio capture limit", () => {
    const report = createRobloxPlaytestReview(
      Array.from({ length: 90 }, () => ({ level: "warning" as const, message: "warning" })),
    );
    expect(report.source_entry_count).toBe(80);
    expect(report.diagnostics).toHaveLength(80);
  });
});
