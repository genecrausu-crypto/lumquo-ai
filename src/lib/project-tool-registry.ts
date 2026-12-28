export type ProjectToolStatus = "available" | "limited" | "not_connected" | "disabled";
export type ProjectTaskOutputMode = "text" | "code";
export type ProjectToolPermission = "read_only" | "session_write" | "owner_approval" | "external" | "destructive";
export type ProjectToolCostClass = "free" | "allowance_bound" | "paid" | "unknown";
export type ProjectToolRunPolicy = "session_scoped" | "owner_initiated" | "owner_approval" | "disabled";

export type ProjectToolDefinition = {
  id: string;
  name: string;
  adapter: "mcp" | "provider" | "desktop" | "browser" | "game_engine";
  status: ProjectToolStatus;
  taskModes: readonly ProjectTaskOutputMode[];
  capabilities: readonly string[];
  operations: readonly string[];
  permission: ProjectToolPermission;
  costClass: ProjectToolCostClass;
  authRequired: boolean;
  runPolicy: ProjectToolRunPolicy;
  maxConcurrency: number;
  timeoutMs: number | null;
  retryPolicy: "none" | "bounded_idempotent";
  boundary: string;
};

export const PROJECT_TOOL_REGISTRY: readonly ProjectToolDefinition[] = [
  {
    id: "lumquo.project.read_current_files",
    name: "Read current project source files",
    adapter: "mcp",
    status: "available",
    taskModes: ["code"],
    capabilities: ["project.source.read"],
    operations: ["read_current_project_files"],
    permission: "read_only",
    costClass: "free",
    authRequired: true,
    runPolicy: "session_scoped",
    maxConcurrency: 1,
    timeoutMs: 10000,
    retryPolicy: "bounded_idempotent",
    boundary: "Reads only current project revisions after the database validates the active session, wave and ChatGPT lease; credential-shaped text is redacted.",
  },
  {
    id: "lumquo.project.reconcile_task_result",
    name: "Reconcile a session task result",
    adapter: "mcp",
    status: "available",
    taskModes: ["text", "code"],
    capabilities: ["project.task.result.reconcile"],
    operations: ["preview_result_reconciliation"],
    permission: "read_only",
    costClass: "free",
    authRequired: true,
    runPolicy: "session_scoped",
    maxConcurrency: 1,
    timeoutMs: 10000,
    retryPolicy: "bounded_idempotent",
    boundary: "Performs a lease-checked, read-only structural preflight against the current project-file manifest. It never submits, accepts or writes files; PostgreSQL remains authoritative.",
  },
  {
    id: "lumquo.project.report_task_failure",
    name: "Report a failed session task attempt",
    adapter: "mcp",
    status: "available",
    taskModes: ["text", "code"],
    capabilities: ["project.task.retry"],
    operations: ["report_session_task_failure"],
    permission: "session_write",
    costClass: "free",
    authRequired: true,
    runPolicy: "session_scoped",
    maxConcurrency: 1,
    timeoutMs: 10000,
    retryPolicy: "none",
    boundary: "Requires the current unexpired ChatGPT task lease. Records an allowlisted failure code, releases the lease, and requeues only while fewer than three claims have occurred in this session; exhaustion blocks the task for owner intervention.",
  },
  {
    id: "lumquo.project.submit_task_result",
    name: "Submit a task result for review",
    adapter: "mcp",
    status: "available",
    taskModes: ["text", "code"],
    capabilities: ["project.task.submit_review"],
    operations: ["submit_result_for_owner_review"],
    permission: "session_write",
    costClass: "free",
    authRequired: true,
    runPolicy: "session_scoped",
    maxConcurrency: 1,
    timeoutMs: 10000,
    retryPolicy: "none",
    boundary: "Requires a current session task lease; moves the task to review and never accepts code or marks work complete.",
  },
  {
    id: "lumquo.project.register_artifact_reference",
    name: "Register a project artifact reference",
    adapter: "mcp",
    status: "limited",
    taskModes: ["text", "code"],
    capabilities: ["project.artifact.register"],
    operations: ["register_artifact_reference"],
    permission: "owner_approval",
    costClass: "free",
    authRequired: true,
    runPolicy: "owner_approval",
    maxConcurrency: 1,
    timeoutMs: 10000,
    retryPolicy: "none",
    boundary: "The MCP action exists, but requires explicit confirmation for the exact artifact name and reference; it is not an automatic task-session operation.",
  },
  {
    id: "lumquo.media.generate_image",
    name: "Generate an image",
    adapter: "provider",
    status: "limited",
    taskModes: ["text", "code"],
    capabilities: ["media.image.generate"],
    operations: ["generate_image"],
    permission: "owner_approval",
    costClass: "allowance_bound",
    authRequired: true,
    runPolicy: "owner_initiated",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "An existing image endpoint is available through explicit user-facing flows and normal account allowances; task sessions cannot trigger it automatically.",
  },
  {
    id: "lumquo.media.generate_video",
    name: "Generate true AI video",
    adapter: "provider",
    status: "not_connected",
    taskModes: ["text", "code"],
    capabilities: ["media.video.generate"],
    operations: ["generate_video"],
    permission: "owner_approval",
    costClass: "unknown",
    authRequired: true,
    runPolicy: "disabled",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "No verified video-generation API is connected to the project pipeline; storyboard animation is not a substitute.",
  },
  {
    id: "lumquo.audio.generate_voice",
    name: "Generate voiceover or audio",
    adapter: "provider",
    status: "not_connected",
    taskModes: ["text", "code"],
    capabilities: ["media.audio.generate"],
    operations: ["generate_audio"],
    permission: "owner_approval",
    costClass: "unknown",
    authRequired: true,
    runPolicy: "disabled",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "No verified text-to-speech or audio-generation adapter is connected.",
  },
  {
    id: "lumquo.browser.operate",
    name: "Operate an authorized browser",
    adapter: "browser",
    status: "not_connected",
    taskModes: ["text", "code"],
    capabilities: ["browser.navigate", "browser.interact"],
    operations: ["operate_browser"],
    permission: "external",
    costClass: "unknown",
    authRequired: true,
    runPolicy: "disabled",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "No paired browser runtime is connected; logged-in websites and external actions cannot be operated by this session.",
  },
  {
    id: "lumquo.roblox.studio_transfer",
    name: "Transfer reviewed sources to Roblox Studio",
    adapter: "desktop",
    status: "limited",
    taskModes: ["text", "code"],
    capabilities: ["roblox.source.transfer"],
    operations: ["transfer_reviewed_roblox_sources"],
    permission: "owner_approval",
    costClass: "free",
    authRequired: true,
    runPolicy: "owner_initiated",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "The paired companion and Studio plugin are implemented, but real Studio runtime transfer is not yet verified; imports remain disabled for scripts until reviewed.",
  },
  {
    id: "lumquo.blender.scene_bridge",
    name: "Send a scene plan to Blender",
    adapter: "desktop",
    status: "limited",
    taskModes: ["text", "code"],
    capabilities: ["blender.scene.plan"],
    operations: ["send_blender_scene_plan"],
    permission: "owner_approval",
    costClass: "free",
    authRequired: true,
    runPolicy: "owner_initiated",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "A permission-scoped primitive scene-plan bridge exists, but Blender runtime execution and model/mesh workflows remain unverified.",
  },
  {
    id: "lumquo.game_engine.run_tests",
    name: "Run game-engine tests",
    adapter: "game_engine",
    status: "not_connected",
    taskModes: ["text", "code"],
    capabilities: ["game_engine.test"],
    operations: ["run_game_engine_tests"],
    permission: "external",
    costClass: "unknown",
    authRequired: true,
    runPolicy: "disabled",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "No Roblox Studio, Unity or Godot runtime is connected to this task session.",
  },
  {
    id: "lumquo.task_worker.paid",
    name: "Paid Lumquo task worker",
    adapter: "provider",
    status: "disabled",
    taskModes: ["text", "code"],
    capabilities: ["project.task.execute_paid"],
    operations: ["invoke_paid_task_worker"],
    permission: "owner_approval",
    costClass: "paid",
    authRequired: true,
    runPolicy: "disabled",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "Paid execution is deliberately paused. No worker, sandbox, metered model or reservation is activated by this registry.",
  },
  {
    id: "lumquo.external.publish",
    name: "Publish or deploy an external project",
    adapter: "provider",
    status: "not_connected",
    taskModes: ["text", "code"],
    capabilities: ["external.publish"],
    operations: ["publish_external_project"],
    permission: "external",
    costClass: "unknown",
    authRequired: true,
    runPolicy: "disabled",
    maxConcurrency: 1,
    timeoutMs: null,
    retryPolicy: "none",
    boundary: "External publishing and deployment are not part of task-session execution and require a separately verified integration and explicit owner approval.",
  },
];

export type ProjectToolDecisionReason =
  | "ready"
  | "not_applicable"
  | "session_not_running"
  | "authentication_required"
  | "disabled"
  | "not_connected"
  | "owner_approval_required"
  | "owner_initiated_only"
  | "limited"
  | "non_free_cost"
  | "external_permission_blocked"
  | "destructive_permission_blocked";

export type ProjectToolDecision = {
  id: string;
  status: ProjectToolStatus;
  eligible: boolean;
  reason: ProjectToolDecisionReason;
  operations: readonly string[];
};

export type ProjectToolPlanInput = {
  outputMode: ProjectTaskOutputMode;
  sessionStatus: string;
  authenticated: boolean;
};

export function evaluateProjectTool(
  tool: ProjectToolDefinition,
  context: ProjectToolPlanInput,
): ProjectToolDecision {
  const block = (reason: ProjectToolDecisionReason): ProjectToolDecision => ({
    id: tool.id,
    status: tool.status,
    eligible: false,
    reason,
    operations: [],
  });

  if (!tool.taskModes.includes(context.outputMode)) return block("not_applicable");
  if (context.sessionStatus !== "running") return block("session_not_running");
  if (tool.status === "not_connected") return block("not_connected");
  if (tool.status === "disabled" || tool.runPolicy === "disabled") return block("disabled");
  if (tool.runPolicy === "owner_initiated") return block("owner_initiated_only");
  if (tool.permission === "owner_approval" || tool.runPolicy === "owner_approval") return block("owner_approval_required");
  if (tool.status === "limited") return block("limited");
  if (tool.costClass !== "free") return block("non_free_cost");
  if (tool.permission === "external") return block("external_permission_blocked");
  if (tool.permission === "destructive") return block("destructive_permission_blocked");
  if (tool.authRequired && !context.authenticated) return block("authentication_required");

  return {
    id: tool.id,
    status: tool.status,
    eligible: true,
    reason: "ready",
    operations: tool.operations,
  };
}

/**
 * Creates a permission-aware plan for the current task. This is descriptive only:
 * it never dispatches an adapter, changes provider settings or starts external work.
 */
export function buildProjectToolPlan(context: ProjectToolPlanInput) {
  const decisions = PROJECT_TOOL_REGISTRY.map((tool) => evaluateProjectTool(tool, context));
  const selected = decisions.filter((decision) => decision.eligible);

  return {
    selected_tools: selected.map(({ id, operations }) => ({ id, operations })),
    blocked_tools: decisions
      .filter((decision) => !decision.eligible)
      .map(({ id, status, reason }) => ({ id, status, reason })),
    permitted_operations: [...new Set(selected.flatMap((decision) => decision.operations))],
    dispatch_performed: false as const,
    policy: "Only free, available, session-scoped, authenticated operations are eligible. Limited, unconnected, paid, owner-initiated, external and destructive tools remain blocked.",
  };
}
