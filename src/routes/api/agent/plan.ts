import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  AGENT_WORKER_LIMITS,
  SANDBOX_RUNNER_LIMITS,
  estimateMaximumModelCostMicroUsd,
  estimateMaximumSandboxCostMicroUsd,
  parsePositiveInteger,
} from "@/lib/agent-usage";

const requestSchema = z.object({ task_id: z.string().uuid() });

function schemaUnavailable(error: { code?: string } | null) {
  return error?.code === "PGRST205" || error?.code === "42P01";
}

export const Route = createFileRoute("/api/agent/plan")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = process.env["SUPABASE_URL"];
        const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
        const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
        if (!url || !key || !token || token.split(".").length !== 3) {
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        }

        const supabase = createClient(url, key, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: claims, error: authError } = await supabase.auth.getClaims(token);
        const userId = claims?.claims?.sub;
        if (authError || typeof userId !== "string") {
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        }

        let input: z.infer<typeof requestSchema>;
        try {
          input = requestSchema.parse(await request.json());
        } catch {
          return Response.json({ error: "A valid task ID is required." }, { status: 400 });
        }

        const { data: task, error: taskError } = await supabase.from("agent_tasks")
          .select("id,project_id,title,description,input,status,assigned_to,lease_owner,lease_expires_at")
          .eq("id", input.task_id)
          .eq("assigned_to", "lumquo")
          .maybeSingle();
        if (schemaUnavailable(taskError)) {
          return Response.json({ error: "The workspace and budget migrations are not enabled on this deployment.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
        }
        if (taskError || !task) {
          return Response.json({ error: "That task was not found in your workspace." }, { status: 404 });
        }
        if (
          task.status !== "queued" &&
          !(task.status === "claimed" && task.lease_owner === "lumquo" &&
            task.lease_expires_at && new Date(task.lease_expires_at).getTime() < Date.now())
        ) {
          return Response.json({ error: "This task is not currently available to run." }, { status: 409 });
        }

        const taskInput = task.input && typeof task.input === "object" && !Array.isArray(task.input)
          ? task.input as Record<string, unknown>
          : {};
        const outputMode = taskInput["output_mode"] === "code" ? "code" : "text";
        const inputBytes = new TextEncoder().encode(JSON.stringify(taskInput)).length;
        if (task.title.length > 200 || task.description.length > 4_000 || inputBytes > 8_000) {
          return Response.json({ error: "This task exceeds the current worker input limits." }, { status: 413 });
        }

        const { data: project, error: projectError } = await supabase.from("agent_projects")
          .select("title,description").eq("id", task.project_id).maybeSingle();
        if (projectError || !project) {
          return Response.json({ error: "The parent project could not be loaded." }, { status: 404 });
        }
        if (project.title.length > 160 || project.description.length > 2_000) {
          return Response.json({ error: "The project exceeds the current worker context limits." }, { status: 413 });
        }

        const { data: links, error: linksError } = await supabase.from("agent_task_dependencies")
          .select("depends_on_task_id").eq("task_id", task.id);
        if (linksError) {
          return Response.json({ error: "Task dependencies could not be checked." }, { status: 500 });
        }
        const dependencyIds = (links ?? []).map((link) => link.depends_on_task_id);
        let dependenciesReady = true;
        if (dependencyIds.length) {
          const { data: dependencies, error } = await supabase.from("agent_tasks")
            .select("id,status").in("id", dependencyIds);
          if (error) {
            return Response.json({ error: "Task dependencies could not be checked." }, { status: 500 });
          }
          dependenciesReady = (dependencies ?? []).length === dependencyIds.length &&
            (dependencies ?? []).every((dependency) => dependency.status === "completed");
        }

        const [budgetResult, usageResult] = await Promise.all([
          supabase.from("agent_usage_budgets")
            .select("enabled,per_run_limit_micro_usd,daily_limit_micro_usd,monthly_limit_micro_usd")
            .eq("user_id", userId).maybeSingle(),
          supabase.from("agent_usage_reservations")
            .select("status,reserved_micro_usd,actual_micro_usd,expires_at,created_at")
            .gte("created_at", new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString())
            .in("status", ["reserved", "settled"]).limit(1000),
        ]);
        if (schemaUnavailable(budgetResult.error) || schemaUnavailable(usageResult.error)) {
          return Response.json({ error: "The usage budget migration is not enabled on this deployment.", code: "BUDGET_NOT_READY" }, { status: 503 });
        }
        if (budgetResult.error || usageResult.error) {
          return Response.json({ error: "The usage budget could not be checked." }, { status: 500 });
        }

        const inputRate = parsePositiveInteger(process.env["LUMQUO_AGENT_INPUT_MICRO_USD_PER_1M_TOKENS"]);
        const outputRate = parsePositiveInteger(process.env["LUMQUO_AGENT_OUTPUT_MICRO_USD_PER_1M_TOKENS"]);
        const estimatedMaximumMicroUsd = inputRate && outputRate
          ? estimateMaximumModelCostMicroUsd({
              outputMode,
              inputPriceMicroUsdPerMillion: inputRate,
              outputPriceMicroUsdPerMillion: outputRate,
            })
          : null;

        const sandboxCpuRate = parsePositiveInteger(
          process.env["LUMQUO_SANDBOX_CPU_MICRO_USD_PER_VCPU_HOUR"],
        );
        const sandboxMemoryRate = parsePositiveInteger(
          process.env["LUMQUO_SANDBOX_MEMORY_MICRO_USD_PER_GB_HOUR"],
        );
        const sandboxCreationRate = parsePositiveInteger(
          process.env["LUMQUO_SANDBOX_CREATION_MICRO_USD"],
        );
        const futureSandboxEstimate = outputMode === "code" &&
          sandboxCpuRate && sandboxMemoryRate && sandboxCreationRate
          ? estimateMaximumSandboxCostMicroUsd({
              cpuMicroUsdPerVcpuHour: sandboxCpuRate,
              memoryMicroUsdPerGbHour: sandboxMemoryRate,
              creationMicroUsd: sandboxCreationRate,
            })
          : null;

        const now = Date.now();
        const todayStart = new Date(Date.UTC(
          new Date(now).getUTCFullYear(),
          new Date(now).getUTCMonth(),
          new Date(now).getUTCDate(),
        )).getTime();
        const monthStart = new Date(Date.UTC(
          new Date(now).getUTCFullYear(),
          new Date(now).getUTCMonth(),
          1,
        )).getTime();
        let dailyCommitted = 0;
        let monthlyCommitted = 0;
        for (const reservation of usageResult.data ?? []) {
          const createdAt = new Date(reservation.created_at).getTime();
          const committed = reservation.status === "reserved"
            ? (new Date(reservation.expires_at).getTime() > now ? Number(reservation.reserved_micro_usd) : 0)
            : Number(reservation.actual_micro_usd);
          if (createdAt >= todayStart) dailyCommitted += committed;
          if (createdAt >= monthStart) monthlyCommitted += committed;
        }

        const budget = budgetResult.data;
        const usageHistoryComplete = (usageResult.data?.length ?? 0) < 1000;
        const dailyRemaining = budget && usageHistoryComplete ? Math.max(0, Number(budget.daily_limit_micro_usd) - dailyCommitted) : 0;
        const monthlyRemaining = budget && usageHistoryComplete ? Math.max(0, Number(budget.monthly_limit_micro_usd) - monthlyCommitted) : 0;
        const reasons: string[] = ["execution_gate_closed"];
        if (!usageHistoryComplete) reasons.push("usage_history_requires_pagination");
        if (!dependenciesReady) reasons.push("dependencies_incomplete");
        if (!budget?.enabled) reasons.push("budget_disabled");
        if (estimatedMaximumMicroUsd === null) reasons.push("provider_pricing_not_configured");
        if (estimatedMaximumMicroUsd !== null && budget) {
          if (estimatedMaximumMicroUsd > Number(budget.per_run_limit_micro_usd)) reasons.push("per_run_limit_exceeded");
          if (estimatedMaximumMicroUsd > dailyRemaining) reasons.push("daily_limit_exceeded");
          if (estimatedMaximumMicroUsd > monthlyRemaining) reasons.push("monthly_limit_exceeded");
        }

        return Response.json({
          dry_run: true,
          execution_started: false,
          eligible: reasons.length === 0,
          reasons,
          task: { id: task.id, title: task.title, output_mode: outputMode },
          model: "muso",
          resource_profile: {
            max_input_tokens: AGENT_WORKER_LIMITS.maxInputTokens,
            max_output_tokens: outputMode === "code"
              ? AGENT_WORKER_LIMITS.maxCodeOutputTokens
              : AGENT_WORKER_LIMITS.maxTextOutputTokens,
            safety_margin_percent: AGENT_WORKER_LIMITS.safetyMarginPercent,
            sandbox: null,
            filesystem_access: false,
            shell_access: false,
            network_access: false,
            background_execution: false,
          },
          cost_estimate: estimatedMaximumMicroUsd === null
            ? null
            : { currency: "USD", maximum_micro_usd: estimatedMaximumMicroUsd },
          future_sandbox_profile: outputMode === "code" ? {
            vcpus: SANDBOX_RUNNER_LIMITS.vcpus,
            memory_gb: SANDBOX_RUNNER_LIMITS.memoryGb,
            maximum_session_ms: SANDBOX_RUNNER_LIMITS.maxSessionMs,
            network_policy: SANDBOX_RUNNER_LIMITS.networkPolicy,
            persistent: SANDBOX_RUNNER_LIMITS.persistent,
            active: false,
          } : null,
          future_sandbox_cost_estimate: futureSandboxEstimate === null
            ? null
            : { currency: "USD", maximum_micro_usd: futureSandboxEstimate },
          budget: budget ? {
            enabled: budget.enabled,
            per_run_limit_micro_usd: Number(budget.per_run_limit_micro_usd),
            daily_remaining_micro_usd: dailyRemaining,
            monthly_remaining_micro_usd: monthlyRemaining,
          } : { enabled: false, per_run_limit_micro_usd: 0, daily_remaining_micro_usd: 0, monthly_remaining_micro_usd: 0 },
          message: "This is a read-only estimate. No model was called, no usage was reserved, and no sandbox was created.",
        }, { headers: { "Cache-Control": "private, no-store" } });
      },
    },
  },
});
