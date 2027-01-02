import { buildProjectExecutionPlan, type ProjectTaskDependencyLike, type ProjectTaskLike, type ProjectTaskStatus } from "./project-task-readiness.ts";
import { evaluateProjectExecutionGate, type ProjectExecutionCheckpoint } from "./project-execution-gate.ts";
import { resolveProjectExecutionMode, type ProjectExecutionMode } from "./project-execution-mode.ts";

export type OrchestrationTask = ProjectTaskLike & {
  title: string;
  assigned_to: string;
  priority: number;
};

export type ProjectOrchestrationPreview = {
  mode: ProjectExecutionMode;
  checkpoint: ProjectExecutionCheckpoint;
  decision: "continue" | "pause_for_testing" | "pause_for_approval";
  reason: string;
  nextWave: Array<Pick<OrchestrationTask, "id" | "title" | "status" | "assigned_to" | "priority">>;
  chatgptClaimCandidates: string[];
  otherReadyAssignments: Array<{ task_id: string; assigned_to: string }>;
  waitingTaskIds: string[];
  blockedTaskIds: string[];
  invalidTaskIds: string[];
  cycleDetected: boolean;
  executionStarted: false;
};

/**
 * Joins the deterministic dependency planner to the persisted project mode.
 * This is a read-only proposal: it never claims tasks, invokes tools, or writes state.
 */
export function buildProjectOrchestrationPreview(input: {
  mode: unknown;
  checkpoint: ProjectExecutionCheckpoint;
  tasks: readonly OrchestrationTask[];
  dependencies: readonly ProjectTaskDependencyLike[];
}): ProjectOrchestrationPreview {
  const mode = resolveProjectExecutionMode(input.mode);
  const gate = evaluateProjectExecutionGate({ mode, checkpoint: input.checkpoint });
  const plan = buildProjectExecutionPlan(input.tasks, input.dependencies);
  const nextWave = gate.decision === "continue" ? (plan.readyWaves[0] ?? []) : [];

  return {
    mode,
    checkpoint: input.checkpoint,
    decision: gate.decision,
    reason: gate.reason,
    nextWave: nextWave.map(({ id, title, status, assigned_to, priority }) => ({ id, title, status, assigned_to, priority })),
    // ChatGPT may claim only tasks explicitly assigned to ChatGPT. The MCP claim
    // operation remains a separate, user-invoked step with its own atomic lease.
    chatgptClaimCandidates: nextWave.filter((task) => task.assigned_to === "chatgpt").map((task) => task.id),
    otherReadyAssignments: nextWave
      .filter((task) => task.assigned_to !== "chatgpt")
      .map((task) => ({ task_id: task.id, assigned_to: task.assigned_to })),
    waitingTaskIds: plan.waiting.map((task) => task.id),
    blockedTaskIds: plan.blocked.map((task) => task.id),
    invalidTaskIds: plan.invalid.map((task) => task.id),
    cycleDetected: plan.hasCycle,
    executionStarted: false,
  };
}
