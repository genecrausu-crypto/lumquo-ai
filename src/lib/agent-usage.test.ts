import { describe, expect, it } from "vitest";
import {
  AGENT_WORKER_LIMITS,
  calculateModelUsageCostMicroUsd,
  estimateMaximumModelCostMicroUsd,
  parsePositiveInteger,
} from "./agent-usage";

describe("agent usage planning", () => {
  it("parses only positive safe integer provider rates", () => {
    expect(parsePositiveInteger("2500000")).toBe(2500000);
    expect(parsePositiveInteger("0")).toBeNull();
    expect(parsePositiveInteger("-1")).toBeNull();
    expect(parsePositiveInteger("2.5")).toBeNull();
    expect(parsePositiveInteger("9007199254740992")).toBeNull();
    expect(parsePositiveInteger(undefined)).toBeNull();
  });

  it("estimates the maximum text-task cost with a safety margin", () => {
    expect(estimateMaximumModelCostMicroUsd({
      outputMode: "text",
      inputPriceMicroUsdPerMillion: 2_000_000,
      outputPriceMicroUsdPerMillion: 6_000_000,
    })).toBe(37_440);
  });

  it("uses the larger code output cap for coding tasks", () => {
    expect(estimateMaximumModelCostMicroUsd({
      outputMode: "code",
      inputPriceMicroUsdPerMillion: 2_000_000,
      outputPriceMicroUsdPerMillion: 6_000_000,
    })).toBe(54_000);
    expect(AGENT_WORKER_LIMITS.maxCodeOutputTokens).toBeGreaterThan(
      AGENT_WORKER_LIMITS.maxTextOutputTokens,
    );
  });


  it("calculates actual token usage without the reservation safety margin", () => {
    expect(calculateModelUsageCostMicroUsd({
      inputTokens: 12_000,
      outputTokens: 1_200,
      inputPriceMicroUsdPerMillion: 2_000_000,
      outputPriceMicroUsdPerMillion: 6_000_000,
    })).toBe(31_200);
  });

  it("rounds fractional micro-dollar charges up instead of under-reserving", () => {
    expect(estimateMaximumModelCostMicroUsd({
      outputMode: "text",
      inputPriceMicroUsdPerMillion: 1,
      outputPriceMicroUsdPerMillion: 1,
    })).toBe(3);
  });
});
