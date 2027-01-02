export type ProjectTaskStatus =
  | "queued"
  | "claimed"
  | "in_progress"
  | "blocked"
  | "review"
  | "completed"
  | "cancelled";

export type ProjectTaskLike = { id: string; status: ProjectTaskStatus };
export type ProjectTaskDependencyLike = {
  task_id: string;
  depends_on_task_id: string;
};

export type ProjectTaskReadiness = {
  state: "ready" | "waiting" | "blocked" | "active" | "review" | "completed" | "cancelled" | "invalid";
  label: string;
  explanation: string;
};

/**
 * Describes whether a task is eligible to start based only on its persisted status
 * and dependency graph. This is a read-only planner: it never claims or executes work.
 */
export function getProjectTaskReadiness<T extends ProjectTaskLike>(
  task: T,
  tasks: readonly T[],
  dependencies: readonly ProjectTaskDependencyLike[],
): ProjectTaskReadiness {
  if (task.status === "completed") {
    return { state: "completed", label: "Completed", explanation: "This task is complete." };
  }
  if (task.status === "cancelled") {
    return { state: "cancelled", label: "Cancelled", explanation: "This task was cancelled." };
  }
  if (task.status === "review") {
    return { state: "review", label: "In review", explanation: "A result is awaiting owner review." };
  }
  if (task.status === "claimed" || task.status === "in_progress") {
    return { state: "active", label: "Active", explanation: "This task has already been claimed or started." };
  }
  if (task.status === "blocked") {
    return { state: "blocked", label: "Blocked", explanation: "This task is explicitly blocked and needs attention." };
  }

  const taskDependencies = dependencies.filter((dependency) => dependency.task_id === task.id);
  if (taskDependencies.length === 0) {
    return { state: "ready", label: "Ready", explanation: "No prerequisites are required; this task can be claimed when an approved executor is available." };
  }

  const taskById = new Map(tasks.map((candidate) => [candidate.id, candidate]));
  const prerequisites = taskDependencies.map((dependency) => taskById.get(dependency.depends_on_task_id));
  if (prerequisites.some((prerequisite) => !prerequisite)) {
    return { state: "invalid", label: "Invalid dependency", explanation: "A prerequisite is missing from this project view. Refresh the workspace and inspect the dependency graph." };
  }
  if (prerequisites.some((prerequisite) => prerequisite?.status === "blocked" || prerequisite?.status === "cancelled")) {
    return { state: "blocked", label: "Blocked", explanation: "At least one prerequisite is blocked or cancelled; resolve it before this task can proceed." };
  }
  const unresolvedCount = prerequisites.filter((prerequisite) => prerequisite?.status !== "completed").length;
  if (unresolvedCount > 0) {
    return { state: "waiting", label: "Waiting", explanation: `${unresolvedCount} prerequisite${unresolvedCount === 1 ? " is" : "s are"} not complete yet.` };
  }
  return { state: "ready", label: "Ready", explanation: "All prerequisites are complete; this task can be claimed when an approved executor is available." };
}


export type ProjectExecutionPlan<T extends ProjectTaskLike> = {
  /** Independent waves of queued tasks whose prerequisites are already complete. */
  readyWaves: T[][];
  waiting: T[];
  blocked: T[];
  invalid: T[];
  active: T[];
  review: T[];
  completed: T[];
  cancelled: T[];
  /** True when queued tasks contain a dependency cycle. */
  hasCycle: boolean;
  /** Always false: this planner never claims or executes tasks. */
  executionStarted: false;
};

/**
 * Creates a deterministic, read-only execution proposal. Only queued tasks enter
 * readyWaves; active, review and terminal tasks are reported separately.
 * No database writes, worker calls, retries or external tool invocations occur.
 */
export function buildProjectExecutionPlan<T extends ProjectTaskLike>(
  tasks: readonly T[],
  dependencies: readonly ProjectTaskDependencyLike[],
): ProjectExecutionPlan<T> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const plan: ProjectExecutionPlan<T> = {
    readyWaves: [],
    waiting: [],
    blocked: [],
    invalid: [],
    active: [],
    review: [],
    completed: [],
    cancelled: [],
    hasCycle: false,
    executionStarted: false,
  };

  const queued = tasks.filter((task) => task.status === "queued");
  for (const task of tasks) {
    const readiness = getProjectTaskReadiness(task, tasks, dependencies);
    if (readiness.state === "blocked") plan.blocked.push(task);
    else if (readiness.state === "invalid") plan.invalid.push(task);
    else if (readiness.state === "active") plan.active.push(task);
    else if (readiness.state === "review") plan.review.push(task);
    else if (readiness.state === "completed") plan.completed.push(task);
    else if (readiness.state === "cancelled") plan.cancelled.push(task);
  }

  const remaining = new Set(queued.filter((task) => {
    const state = getProjectTaskReadiness(task, tasks, dependencies).state;
    return state === "ready" || state === "waiting";
  }).map((task) => task.id));
  // A prerequisite included in an earlier proposed wave is considered resolved
  // for planning the next wave, without changing its persisted task status.
  const resolvedIds = new Set(tasks.filter((task) => task.status === "completed").map((task) => task.id));

  while (remaining.size > 0) {
    const wave = queued.filter((task) => remaining.has(task.id)).filter((task) =>
      dependencies
        .filter((dependency) => dependency.task_id === task.id)
        .every((dependency) => resolvedIds.has(dependency.depends_on_task_id)),
    );
    if (wave.length === 0) break;
    plan.readyWaves.push(wave);
    for (const task of wave) {
      remaining.delete(task.id);
      resolvedIds.add(task.id);
    }
  }

  for (const task of queued) {
    if (!remaining.has(task.id)) continue;
    const missing = dependencies.some((dependency) =>
      dependency.task_id === task.id && !byId.has(dependency.depends_on_task_id),
    );
    const upstreamBlocked = dependencies.some((dependency) => {
      if (dependency.task_id !== task.id) return false;
      const prerequisite = byId.get(dependency.depends_on_task_id);
      return prerequisite?.status === "blocked" || prerequisite?.status === "cancelled";
    });
    if (missing) plan.invalid.push(task);
    else if (upstreamBlocked) plan.blocked.push(task);
    else plan.waiting.push(task);
  }

  // Detect an actual directed cycle among unresolved queued tasks. A simple
  // edge check would incorrectly label a chain ending at an active prerequisite
  // as a cycle, so use a three-colour depth-first traversal instead.
  const unresolvedIds = new Set(plan.waiting.map((task) => task.id));
  const dependencyIdsByTask = new Map<string, string[]>();
  for (const dependency of dependencies) {
    if (!unresolvedIds.has(dependency.task_id) || !unresolvedIds.has(dependency.depends_on_task_id)) continue;
    const adjacent = dependencyIdsByTask.get(dependency.task_id) ?? [];
    adjacent.push(dependency.depends_on_task_id);
    dependencyIdsByTask.set(dependency.task_id, adjacent);
  }
  const visitState = new Map<string, "visiting" | "visited">();
  const visit = (id: string): boolean => {
    const state = visitState.get(id);
    if (state === "visiting") return true;
    if (state === "visited") return false;
    visitState.set(id, "visiting");
    for (const prerequisiteId of dependencyIdsByTask.get(id) ?? []) {
      if (visit(prerequisiteId)) return true;
    }
    visitState.set(id, "visited");
    return false;
  };
  plan.hasCycle = [...unresolvedIds].some((id) => visit(id));
  return plan;
}
