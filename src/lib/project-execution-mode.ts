export type ProjectExecutionMode = "autonomous" | "test_checkpoints" | "approval_checkpoints";

export const PROJECT_EXECUTION_MODES: ReadonlyArray<{ id: ProjectExecutionMode; label: string; description: string }> = [
  { id: "autonomous", label: "Autonomous completion", description: "Continue through the agreed project scope without routine pauses. Stop only for blocked work, missing access, safety boundaries, or actions requiring separate approval." },
  { id: "test_checkpoints", label: "Pause for my testing", description: "Work through each major milestone, then pause and ask you to test the result before continuing." },
  { id: "approval_checkpoints", label: "Pause for my approval", description: "Finish a major milestone, present the result, and wait for your approval before starting the next one." },
];

/** Legacy projects default to the safest approval mode. */
export function resolveProjectExecutionMode(value: unknown): ProjectExecutionMode {
  return value === "autonomous" || value === "test_checkpoints" || value === "approval_checkpoints" ? value : "approval_checkpoints";
}
