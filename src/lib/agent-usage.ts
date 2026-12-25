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

export const SANDBOX_RUNNER_LIMITS = {
  vcpus: 1,
  memoryGb: 2,
  maxSessionMs: 5 * 60_000,
  networkPolicy: "deny-all",
  persistent: false,
} as const;

export function estimateMaximumSandboxCostMicroUsd(input: {
  cpuMicroUsdPerVcpuHour: number;
  memoryMicroUsdPerGbHour: number;
  creationMicroUsd: number;
  durationMs?: number;
}): number {
  const durationMs = input.durationMs ?? SANDBOX_RUNNER_LIMITS.maxSessionMs;
  const values = [
    input.cpuMicroUsdPerVcpuHour,
    input.memoryMicroUsdPerGbHour,
    input.creationMicroUsd,
    durationMs,
  ];
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0) || durationMs === 0) {
    throw new RangeError("Sandbox rates and duration must be non-negative safe integers.");
  }
  if (durationMs > SANDBOX_RUNNER_LIMITS.maxSessionMs) {
    throw new RangeError("Sandbox duration exceeds the initial five-minute profile.");
  }
  const hourMs = 3_600_000n;
  const billableMemoryMs = BigInt(Math.max(durationMs, 60_000));
  const cpuCost = (
    BigInt(SANDBOX_RUNNER_LIMITS.vcpus) * BigInt(durationMs) *
    BigInt(input.cpuMicroUsdPerVcpuHour) + hourMs - 1n
  ) / hourMs;
  const memoryCost = (
    BigInt(SANDBOX_RUNNER_LIMITS.memoryGb) * billableMemoryMs *
    BigInt(input.memoryMicroUsdPerGbHour) + hourMs - 1n
  ) / hourMs;
  const baseCost = cpuCost + memoryCost + BigInt(input.creationMicroUsd);
  const total = (baseCost * 120n + 99n) / 100n;
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("The estimated sandbox cost exceeds the safe integer range.");
  }
  return Number(total);
}


export function calculateActualSandboxCostMicroUsd(input: {
  activeCpuDurationMs: number;
  provisionedDurationMs: number;
  cpuMicroUsdPerVcpuHour: number;
  memoryMicroUsdPerGbHour: number;
  creationMicroUsd: number;
}): number {
  const values = [
    input.activeCpuDurationMs,
    input.provisionedDurationMs,
    input.cpuMicroUsdPerVcpuHour,
    input.memoryMicroUsdPerGbHour,
    input.creationMicroUsd,
  ];
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new RangeError("Sandbox usage and rates must be non-negative safe integers.");
  }
  if (
    input.activeCpuDurationMs > input.provisionedDurationMs ||
    input.provisionedDurationMs > SANDBOX_RUNNER_LIMITS.maxSessionMs
  ) {
    throw new RangeError("Sandbox usage metrics exceed the configured runner limits.");
  }
  const hourMs = 3_600_000n;
  const cpuCost = (
    BigInt(SANDBOX_RUNNER_LIMITS.vcpus) * BigInt(input.activeCpuDurationMs) *
    BigInt(input.cpuMicroUsdPerVcpuHour) + hourMs - 1n
  ) / hourMs;
  const billableMemoryMs = BigInt(Math.max(input.provisionedDurationMs, 60_000));
  const memoryCost = (
    BigInt(SANDBOX_RUNNER_LIMITS.memoryGb) * billableMemoryMs *
    BigInt(input.memoryMicroUsdPerGbHour) + hourMs - 1n
  ) / hourMs;
  const total = cpuCost + memoryCost + BigInt(input.creationMicroUsd);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Actual sandbox usage cost exceeds the safe integer range.");
  }
  return Number(total);
}
