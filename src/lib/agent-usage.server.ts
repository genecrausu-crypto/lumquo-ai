import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import {
  calculateActualSandboxCostMicroUsd,
  calculateModelUsageCostMicroUsd,
  estimateMaximumModelCostMicroUsd,
  estimateMaximumSandboxCostMicroUsd,
  parsePositiveInteger,
  type AgentOutputMode,
} from "@/lib/agent-usage";

type ConfiguredRates = {
  inputPriceMicroUsdPerMillion: number;
  outputPriceMicroUsdPerMillion: number;
};

export type AgentUsageReservation = {
  id: string;
  reservedMicroUsd: number;
  rates: ConfiguredRates;
};

export type ModelTokenUsage = {
  inputTokens: number;
  outputTokens: number;
};

function configuredRates(): ConfiguredRates {
  const inputPriceMicroUsdPerMillion = parsePositiveInteger(
    process.env["LUMQUO_AGENT_INPUT_MICRO_USD_PER_1M_TOKENS"],
  );
  const outputPriceMicroUsdPerMillion = parsePositiveInteger(
    process.env["LUMQUO_AGENT_OUTPUT_MICRO_USD_PER_1M_TOKENS"],
  );
  if (!inputPriceMicroUsdPerMillion || !outputPriceMicroUsdPerMillion) {
    throw new Error("Provider pricing is not configured with verified integer rates.");
  }
  return { inputPriceMicroUsdPerMillion, outputPriceMicroUsdPerMillion };
}

function adminClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) throw new Error("Trusted usage accounting is not configured.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function reserveAgentTaskUsage(input: {
  userId: string;
  projectId: string;
  taskId: string;
  outputMode: AgentOutputMode;
}): Promise<AgentUsageReservation> {
  const rates = configuredRates();
  const reservedMicroUsd = estimateMaximumModelCostMicroUsd({
    outputMode: input.outputMode,
    ...rates,
  });
  const { data, error } = await adminClient().rpc("reserve_agent_usage", {
    p_user_id: input.userId,
    p_project_id: input.projectId,
    p_task_id: input.taskId,
    p_provider: "openrouter",
    p_operation: input.outputMode === "code" ? "code_generation" : "text_generation",
    p_reserved_micro_usd: reservedMicroUsd,
    p_idempotency_key: `agent-task:${input.taskId}:${randomUUID()}`,
    p_ttl_seconds: 900,
  });
  if (error) throw new Error("The usage budget rejected this task reservation.");
  const result = data as { reservation_id?: unknown } | null;
  if (!result || typeof result.reservation_id !== "string") {
    throw new Error("The usage budget returned an invalid reservation.");
  }
  return { id: result.reservation_id, reservedMicroUsd, rates };
}

export async function settleAgentTaskUsage(
  reservation: AgentUsageReservation,
  usage: ModelTokenUsage | null,
) {
  const actualMicroUsd = usage
    ? calculateModelUsageCostMicroUsd({ ...usage, ...reservation.rates })
    : reservation.reservedMicroUsd;
  const { error } = await adminClient().rpc("settle_agent_usage", {
    p_reservation_id: reservation.id,
    p_actual_micro_usd: actualMicroUsd,
  });
  if (error) throw new Error("The provider usage could not be settled against its reservation.");
}

export async function releaseAgentTaskUsage(reservation: AgentUsageReservation) {
  const { error } = await adminClient().rpc("release_agent_usage", {
    p_reservation_id: reservation.id,
  });
  if (error) throw new Error("The unused provider reservation could not be released.");
}


type SandboxUsageRates = {
  cpuMicroUsdPerVcpuHour: number;
  memoryMicroUsdPerGbHour: number;
  creationMicroUsd: number;
};

export type AgentSandboxUsageReservation = {
  id: string;
  reservedMicroUsd: number;
  rates: SandboxUsageRates;
};

function configuredSandboxRates(): SandboxUsageRates {
  const rates = {
    cpuMicroUsdPerVcpuHour: parsePositiveInteger(process.env["LUMQUO_SANDBOX_CPU_MICRO_USD_PER_VCPU_HOUR"]),
    memoryMicroUsdPerGbHour: parsePositiveInteger(process.env["LUMQUO_SANDBOX_MEMORY_MICRO_USD_PER_GB_HOUR"]),
    creationMicroUsd: parsePositiveInteger(process.env["LUMQUO_SANDBOX_CREATION_MICRO_USD"]),
  };
  if (!rates.cpuMicroUsdPerVcpuHour || !rates.memoryMicroUsdPerGbHour || !rates.creationMicroUsd) {
    throw new Error("Sandbox pricing is not configured with verified region-specific rates.");
  }
  return rates as SandboxUsageRates;
}

export async function reserveAgentSandboxUsage(input: {
  userId: string;
  projectId: string;
  taskId: string;
}): Promise<AgentSandboxUsageReservation> {
  const rates = configuredSandboxRates();
  const reservedMicroUsd = estimateMaximumSandboxCostMicroUsd(rates);
  const { data, error } = await adminClient().rpc("reserve_agent_usage", {
    p_user_id: input.userId,
    p_project_id: input.projectId,
    p_task_id: input.taskId,
    p_provider: "vercel_sandbox",
    p_operation: "static_syntax_check",
    p_reserved_micro_usd: reservedMicroUsd,
    p_idempotency_key: "sandbox-task:" + input.taskId + ":" + randomUUID(),
    p_ttl_seconds: 900,
  });
  if (error) throw new Error("The usage budget rejected this Sandbox reservation.");
  const result = data as { reservation_id?: unknown } | null;
  if (!result || typeof result.reservation_id !== "string") {
    throw new Error("The usage budget returned an invalid Sandbox reservation.");
  }
  return { id: result.reservation_id, reservedMicroUsd, rates };
}

export async function settleAgentSandboxUsage(
  reservation: AgentSandboxUsageReservation,
  metrics: { activeCpuDurationMs: number; provisionedDurationMs: number } | null,
) {
  const actualMicroUsd = metrics
    ? calculateActualSandboxCostMicroUsd({ ...metrics, ...reservation.rates })
    : reservation.reservedMicroUsd;
  const { error } = await adminClient().rpc("settle_agent_usage", {
    p_reservation_id: reservation.id,
    p_actual_micro_usd: actualMicroUsd,
  });
  if (error) throw new Error("Sandbox usage could not be settled against its reservation.");
}

export async function releaseAgentSandboxUsage(reservation: AgentSandboxUsageReservation) {
  const { error } = await adminClient().rpc("release_agent_usage", {
    p_reservation_id: reservation.id,
  });
  if (error) throw new Error("The unused Sandbox reservation could not be released.");
}
