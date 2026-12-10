import { describe, expect, it } from "vitest";
import {
  formatPremiumPrice,
  getPlanConfig,
  PLAN_CONFIG,
  PREMIUM_MONTHLY_PRICE,
  videoAllowance,
} from "@/lib/plans";

describe("Lumquo plan rules", () => {
  it("prices Premium at $11.99 per month", () => {
    expect(PREMIUM_MONTHLY_PRICE).toBe(11.99);
    expect(formatPremiumPrice()).toBe("$11.99");
  });

  it("limits Standard to 20 messages per day", () => {
    expect(PLAN_CONFIG.standard.dailyMessageLimit).toBe(20);
  });

  it("limits Premium to 500 messages per day", () => {
    expect(PLAN_CONFIG.premium.dailyMessageLimit).toBe(500);
  });

  it("uses deeper reasoning for Premium than Standard", () => {
    expect(PLAN_CONFIG.standard.reasoningEffort).toBe("low");
    expect(PLAN_CONFIG.premium.reasoningEffort).toBe("high");
  });

  it("never treats an unknown plan as Premium", () => {
    expect(getPlanConfig("unexpected").id).toBe("standard");
  });

  it("gives the owner unlimited daily videos while Standard gets 5 and Premium gets 10", () => {
    expect(videoAllowance("standard", true).dailyLimit).toBeNull();
    expect(videoAllowance("standard", false).dailyLimit).toBe(5);
    expect(videoAllowance("premium", false).dailyLimit).toBe(10);
  });
});
