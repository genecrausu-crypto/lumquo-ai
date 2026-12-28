export const PROJECT_EXECUTION_SESSION_MAX_ATTEMPTS = 3;

export type ExecutionSessionProgressTaskInput = {
  id: string;
  title: string;
  status: string;
  assigned_to: string | null;
  priority: number | null;
  lease_owner?: string | null;
  lease_expires_at?: string | null;
};

export type ExecutionSessionClaimEventInput = {
  task_id: string;
  actor: string;
  event_type: string;
  payload?: unknown;
};

export type ExecutionSessionProgressTask = ExecutionSessionProgressTaskInput & {
  is_current_wave: boolean;
  claim_attempts: number;
  attempts_remaining: number;
  retry_exhausted: boolean;
  lease_active: boolean;
  lease_expired: boolean;
  owner_intervention_required: boolean;
};

export type ProjectExecutionTaskStatusCounts = {
  queued: number;
  blocked: number;
  claimed: number;
  in_progress: number;
  review: number;
  completed: number;
  cancelled: number;
  other: number;
};

export type ProjectExecutionSessionProgress = {
  session_id: string;
  session_status: string;
  checkpoint: string;
  planned_task_count: number;
  loaded_task_count: number;
  missing_task_ids: string[];
  current_wave_task_count: number;
  progress_percent: number;
  completed_task_count: number;
  resolved_task_count: number;
  remaining_task_count: number;
  status_counts: ProjectExecutionTaskStatusCounts;
  queued_for_chatgpt: number;
  queued_for_other_executor: number;
  active_leases: number;
  awaiting_owner_review: number;
  owner_intervention_required: boolean;
  owner_intervention_task_ids: string[];
  blocked_task_ids: string[];
  expired_lease_task_ids: string[];
  owner_review_task_ids: string[];
  next_action:
    | "session_not_running"
    | "owner_intervention_required"
    | "claim_next_chatgpt_task"
    | "wait_for_active_task"
    | "wait_for_other_executor"
    | "owner_review_required"
    | "inspect_remaining_plan";
  tasks: ExecutionSessionProgressTask[];
};

/**
 * Builds a read-only progress snapshot from the approved task plan and the
 * append-only claim history. Claim attempts are scoped to this session only.
 */
export function summarizeProjectExecutionSession(input: {
  sessionId: string;
  sessionStatus: string;
  checkpoint: string;
  plannedTaskIds: readonly string[];
  currentWaveTaskIds: readonly string[];
  tasks: readonly ExecutionSessionProgressTaskInput[];
  claimEvents: readonly ExecutionSessionClaimEventInput[];
  now?: number;
}): ProjectExecutionSessionProgress {
  const now = input.now ?? Date.now();
  const currentWave = new Set(input.currentWaveTaskIds);
  const planned = [...new Set(input.plannedTaskIds)];
  const claimCounts = new Map<string, number>();

  for (const event of input.claimEvents) {
    const payload = event.payload;
    const eventSessionId = payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)["execution_session_id"]
      : undefined;
    if (
      event.actor !== "chatgpt" ||
      event.event_type !== "claimed" ||
      eventSessionId !== input.sessionId
    ) {
      continue;
    }
    claimCounts.set(event.task_id, (claimCounts.get(event.task_id) ?? 0) + 1);
  }

  const taskById = new Map(input.tasks.map((task) => [task.id, task]));
  const tasks = planned.flatMap((id): ExecutionSessionProgressTask[] => {
    const task = taskById.get(id);
    if (!task) return [];

    const claimAttempts = claimCounts.get(id) ?? 0;
    const leaseExpiry = task.lease_expires_at ? Date.parse(task.lease_expires_at) : Number.NaN;
    const hasLeaseExpiry = Number.isFinite(leaseExpiry);
    const leaseActive = task.status === "claimed" && hasLeaseExpiry && leaseExpiry > now;
    const leaseExpired = task.status === "claimed" && hasLeaseExpiry && leaseExpiry <= now;
    const retryExhausted = claimAttempts >= PROJECT_EXECUTION_SESSION_MAX_ATTEMPTS;
    const ownerInterventionRequired =
      (task.status === "blocked" && retryExhausted) ||
      ((task.status === "queued" || leaseExpired) && retryExhausted);

    return [{
      ...task,
      is_current_wave: currentWave.has(id),
      claim_attempts: claimAttempts,
      attempts_remaining: Math.max(0, PROJECT_EXECUTION_SESSION_MAX_ATTEMPTS - claimAttempts),
      retry_exhausted: retryExhausted,
      lease_active: leaseActive,
      lease_expired: leaseExpired,
      owner_intervention_required: ownerInterventionRequired,
    }];
  });

  const statusCounts: ProjectExecutionTaskStatusCounts = {
    queued: 0,
    blocked: 0,
    claimed: 0,
    in_progress: 0,
    review: 0,
    completed: 0,
    cancelled: 0,
    other: 0,
  };

  for (const task of tasks) {
    if (Object.prototype.hasOwnProperty.call(statusCounts, task.status)) {
      const status = task.status as keyof ProjectExecutionTaskStatusCounts;
      statusCounts[status] = (statusCounts[status] ?? 0) + 1;
    } else {
      statusCounts.other += 1;
    }
  }

  const completedTaskCount = statusCounts.completed;
  const resolvedTaskCount = statusCounts.completed + statusCounts.cancelled;
  const queuedForChatGPT = tasks.filter((task) => task.status === "queued" && task.assigned_to === "chatgpt").length;
  const queuedForOtherExecutor = tasks.filter((task) => task.status === "queued" && task.assigned_to !== "chatgpt").length;
  const activeLeases = tasks.filter((task) => task.lease_active || task.status === "in_progress").length;
  const ownerReviewTaskIds = tasks.filter((task) => task.status === "review").map((task) => task.id);
  const ownerInterventionTaskIds = tasks.filter((task) => task.owner_intervention_required).map((task) => task.id);
  const blockedTaskIds = tasks.filter((task) => task.status === "blocked").map((task) => task.id);
  const expiredLeaseTaskIds = tasks.filter((task) => task.lease_expired).map((task) => task.id);
  const missingTaskIds = planned.filter((id) => !taskById.has(id));
  const remainingTaskCount = Math.max(0, planned.length - resolvedTaskCount);

  let nextAction: ProjectExecutionSessionProgress["next_action"];
  if (input.sessionStatus !== "running") {
    nextAction = "session_not_running";
  } else if (ownerInterventionTaskIds.length > 0) {
    nextAction = "owner_intervention_required";
  } else if (queuedForChatGPT > 0) {
    nextAction = "claim_next_chatgpt_task";
  } else if (activeLeases > 0) {
    nextAction = "wait_for_active_task";
  } else if (queuedForOtherExecutor > 0) {
    nextAction = "wait_for_other_executor";
  } else if (ownerReviewTaskIds.length > 0) {
    nextAction = "owner_review_required";
  } else {
    nextAction = "inspect_remaining_plan";
  }

  return {
    session_id: input.sessionId,
    session_status: input.sessionStatus,
    checkpoint: input.checkpoint,
    planned_task_count: planned.length,
    loaded_task_count: tasks.length,
    missing_task_ids: missingTaskIds,
    current_wave_task_count: tasks.filter((task) => task.is_current_wave).length,
    progress_percent: planned.length === 0 ? 0 : Math.round((completedTaskCount / planned.length) * 100),
    completed_task_count: completedTaskCount,
    resolved_task_count: resolvedTaskCount,
    remaining_task_count: remainingTaskCount,
    status_counts: statusCounts,
    queued_for_chatgpt: queuedForChatGPT,
    queued_for_other_executor: queuedForOtherExecutor,
    active_leases: activeLeases,
    awaiting_owner_review: ownerReviewTaskIds.length,
    owner_intervention_required: ownerInterventionTaskIds.length > 0 || missingTaskIds.length > 0,
    owner_intervention_task_ids: ownerInterventionTaskIds,
    blocked_task_ids: blockedTaskIds,
    expired_lease_task_ids: expiredLeaseTaskIds,
    owner_review_task_ids: ownerReviewTaskIds,
    next_action: missingTaskIds.length > 0 && nextAction === "inspect_remaining_plan"
      ? "owner_intervention_required"
      : nextAction,
    tasks,
  };
}
