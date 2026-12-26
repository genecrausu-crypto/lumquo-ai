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
