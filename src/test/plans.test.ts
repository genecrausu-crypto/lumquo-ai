import { describe, expect, it } from "vitest";
import { formatPlanPrice, getPlanConfig, messageAllowance, PLAN_CONFIG, PLAN_FEATURES, resolvePlan, videoAllowance } from "@/lib/plans";

describe("Lumquo plan rules", () => {
  it("does not impose a visible daily chat-message quota on any plan", () => {
    expect(messageAllowance("standard", false)).toBeNull();
    expect(messageAllowance("plus", false)).toBeNull();
    expect(messageAllowance("premium", false)).toBeNull();
    expect(messageAllowance("premium", true)).toBeNull();
  });
  it("defines Free, Plus and Pro at the intended monthly prices", () => {
    expect(PLAN_CONFIG.standard.monthlyPrice).toBe(0);
    expect(PLAN_CONFIG.plus.monthlyPrice).toBe(4.99);
    expect(PLAN_CONFIG.premium.monthlyPrice).toBe(14.99);
    expect(formatPlanPrice("standard")).toBe("Free");
    expect(formatPlanPrice("plus")).toBe("$4.99");
    expect(formatPlanPrice("premium")).toBe("$14.99");
  });
  it("makes Pro strictly more capable than Plus and Free", () => {
    expect(PLAN_CONFIG.premium.dailyVideoLimit).toBeGreaterThan(PLAN_CONFIG.plus.dailyVideoLimit);
    expect(PLAN_CONFIG.plus.dailyVideoLimit).toBeGreaterThan(PLAN_CONFIG.standard.dailyVideoLimit);
    expect(PLAN_CONFIG.premium.maxVideoSeconds).toBeGreaterThan(PLAN_CONFIG.plus.maxVideoSeconds);
    expect(PLAN_CONFIG.plus.maxVideoSeconds).toBeGreaterThan(PLAN_CONFIG.standard.maxVideoSeconds);
    expect(PLAN_CONFIG.premium.reasoningEffort).toBe("high");
    expect(PLAN_FEATURES.premium.length).toBeGreaterThan(PLAN_FEATURES.plus.length);
  });
  it("never treats an unknown plan as paid", () => {
    expect(getPlanConfig("unexpected").id).toBe("standard");
    expect(resolvePlan({ plan: "unexpected", status: "active", current_period_end: null })).toBe("standard");
  });
  it("only resolves an active, unexpired Plus or Pro subscription", () => {
    expect(resolvePlan({ plan: "plus", status: "active", current_period_end: null })).toBe("plus");
    expect(resolvePlan({ plan: "premium", status: "active", current_period_end: null })).toBe("premium");
    expect(resolvePlan({ plan: "premium", status: "canceled", current_period_end: null })).toBe("standard");
    expect(resolvePlan(null)).toBe("standard");
  });
  it("keeps distinct video allowances across all three plans", () => {
    expect(videoAllowance("standard", false)).toEqual({ dailyLimit: 5, maxSeconds: 60 });
    expect(videoAllowance("plus", false)).toEqual({ dailyLimit: 10, maxSeconds: 180 });
    expect(videoAllowance("premium", false)).toEqual({ dailyLimit: 20, maxSeconds: 480 });
    expect(videoAllowance("standard", true).dailyLimit).toBeNull();
  });
});
