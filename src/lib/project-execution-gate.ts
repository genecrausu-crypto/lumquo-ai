import type { ProjectExecutionMode } from "./project-execution-mode.ts";

export type ProjectExecutionCheckpoint = "routine" | "milestone";
export type ProjectExecutionRisk = "routine" | "paid" | "destructive" | "external" | "publish" | "sensitive";
export type ProjectExecutionGateDecision = "continue" | "pause_for_testing" | "pause_for_approval";

export type ProjectExecutionGateInput = {
  mode: ProjectExecutionMode;
  checkpoint: ProjectExecutionCheckpoint;
  risk?: ProjectExecutionRisk;
};

export type ProjectExecutionGateResult = {
  decision: ProjectExecutionGateDecision;
  reason: string;
  requiresExplicitApproval: boolean;
};

/**
 * Pure policy decision for an orchestrator checkpoint. Autonomous mode skips
 * routine pauses, but it never grants permission for paid, destructive,
 * publishing, sensitive, or other external actions.
 */
export function evaluateProjectExecutionGate(input: ProjectExecutionGateInput): ProjectExecutionGateResult {
  const validModes: readonly string[] = ["autonomous", "test_checkpoints", "approval_checkpoints"];
  const validCheckpoints: readonly string[] = ["routine", "milestone"];
  const validRisks: readonly string[] = ["routine", "paid", "destructive", "external", "publish", "sensitive"];
  if (!validModes.includes(input.mode) || !validCheckpoints.includes(input.checkpoint)
    || (input.risk !== undefined && !validRisks.includes(input.risk))) {
    return {
      decision: "pause_for_approval",
      reason: "The execution policy received an unknown mode, checkpoint or risk classification; owner approval is required by default.",
      requiresExplicitApproval: true,
    };
  }
  const risk = input.risk ?? "routine";
  if (risk !== "routine") {
    return {
      decision: "pause_for_approval",
      reason: `The ${risk} action requires separate explicit approval in every execution mode.`,
      requiresExplicitApproval: true,
    };
  }

  if (input.checkpoint === "milestone" && input.mode === "test_checkpoints") {
    return {
      decision: "pause_for_testing",
      reason: "A major milestone is ready for user testing before work continues.",
      requiresExplicitApproval: false,
    };
  }

  if (input.checkpoint === "milestone" && input.mode === "approval_checkpoints") {
    return {
      decision: "pause_for_approval",
      reason: "A major milestone is complete and awaits the owner's approval to continue.",
      requiresExplicitApproval: true,
    };
  }

  return {
    decision: "continue",
    reason: input.mode === "autonomous"
      ? "Routine work can continue within the already approved project scope."
      : "No configured user checkpoint is required at this step.",
    requiresExplicitApproval: false,
  };
}
