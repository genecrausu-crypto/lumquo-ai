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
  const inputCost = Math.ceil(
    (AGENT_WORKER_LIMITS.maxInputTokens * input.inputPriceMicroUsdPerMillion) / 1_000_000,
  );
  const outputCost = Math.ceil(
    (outputTokens * input.outputPriceMicroUsdPerMillion) / 1_000_000,
  );
  const baseCost = inputCost + outputCost;
  return Math.ceil(
    (baseCost * (100 + AGENT_WORKER_LIMITS.safetyMarginPercent)) / 100,
  );
}
