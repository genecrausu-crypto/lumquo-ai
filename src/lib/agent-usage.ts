export type AgentOutputMode = "text" | "code";

export const AGENT_WORKER_LIMITS = {
  maxInputTokens: 12_000,
  maxTextOutputTokens: 1_200,
  maxCodeOutputTokens: 3_500,
  safetyMarginPercent: 20,
  maxConcurrentPerUser: 1,
  maxConcurrentGlobal: 2,
  sandbox: null,
} as const;

export function parsePositiveInteger(value: string | undefined): number | null {
  if (!value || !/^[1-9][0-9]*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function estimateMaximumModelCostMicroUsd(input: {
  outputMode: AgentOutputMode;
  inputPriceMicroUsdPerMillion: number;
  outputPriceMicroUsdPerMillion: number;
}): number {
  const outputTokens = input.outputMode === "code"
    ? AGENT_WORKER_LIMITS.maxCodeOutputTokens
    : AGENT_WORKER_LIMITS.maxTextOutputTokens;
  const million = 1_000_000n;
  const inputCost = (
    BigInt(AGENT_WORKER_LIMITS.maxInputTokens) * BigInt(input.inputPriceMicroUsdPerMillion) +
    million - 1n
  ) / million;
  const outputCost = (
    BigInt(outputTokens) * BigInt(input.outputPriceMicroUsdPerMillion) +
    million - 1n
  ) / million;
  const baseCost = inputCost + outputCost;
  const total = (baseCost * BigInt(100 + AGENT_WORKER_LIMITS.safetyMarginPercent) + 99n) / 100n;
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("The estimated usage cost exceeds the safe integer range.");
  }
  return Number(total);
}

export function calculateModelUsageCostMicroUsd(input: {
  inputTokens: number;
  outputTokens: number;
  inputPriceMicroUsdPerMillion: number;
  outputPriceMicroUsdPerMillion: number;
}): number {
  const values = [
    input.inputTokens,
    input.outputTokens,
    input.inputPriceMicroUsdPerMillion,
    input.outputPriceMicroUsdPerMillion,
  ];
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new RangeError("Token usage and provider rates must be non-negative safe integers.");
  }
  const million = 1_000_000n;
  const inputCost = (
    BigInt(input.inputTokens) * BigInt(input.inputPriceMicroUsdPerMillion) + million - 1n
  ) / million;
  const outputCost = (
    BigInt(input.outputTokens) * BigInt(input.outputPriceMicroUsdPerMillion) + million - 1n
  ) / million;
  const total = inputCost + outputCost;
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("The actual usage cost exceeds the safe integer range.");
  }
  return Number(total);
}
