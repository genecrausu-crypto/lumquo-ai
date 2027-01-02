import { describe, expect, it } from "vitest";
import { buildSessionTaskInvocation } from "./project-task-invocation";
import { buildProjectToolPlan, evaluateProjectTool, PROJECT_TOOL_REGISTRY } from "./project-tool-registry";

const session = {
  id: "session-1",
  status: "running",
  execution_mode: "autonomous",
  checkpoint: "routine",
};

const task = (input: unknown = { output_mode: "text" }) => ({
  id: "task-1",
  title: "Build a project feature",
  description: "Implement the accepted task scope.",
  status: "claimed",
  assigned_to: "chatgpt",
  priority: 4,
  input,
  lease_expires_at: "2026-12-28T13:00:00.000Z",
});

describe("session task invocation envelope", () => {
  it("limits a code invocation to one task and owner-reviewed code proposals", () => {
    const result = buildSessionTaskInvocation({
      session,
      task: task({ output_mode: "code", specialist_role: "coder" }),
      workPacket: { project: { title: "Test project" } },
    });

    expect(result.status).toBe("claimed");
    expect(result.task.output_mode).toBe("code");
    expect(result.task.specialist_role).toBe("coder");
    expect(result.execution_scope).toEqual({
      tasks_per_invocation: 1,
      task_ids: ["task-1"],
      continue_only_after_submission: true,
      max_attempts_per_task: 3,
      failure_must_be_reported: true,
      result_requires_owner_review: true,
    });
    expect(result.permitted_operations).toContain("prepare_bounded_code_proposal");
    expect(result.prohibited_operations).toContain("write_project_files_before_owner_acceptance");
    expect(result.prohibited_operations).toContain("invoke_paid_or_metered_providers");
    expect(result.result_contract).toMatchObject({ mode: "code" });
    expect(result.result_preflight_tool).toBe("lumquo_reconcile_session_task_result");
    expect(result.failure_tool).toBe("lumquo_fail_session_task_attempt");
    expect(result.max_attempts_per_task).toBe(3);
    expect(result.instructions.some((instruction) => instruction.includes("third failed attempt"))).toBe(true);
    expect(result.next_tool).toBe("lumquo_submit_session_task_result");
    expect(result.tool_plan.dispatch_performed).toBe(false);
    expect(result.tool_plan.selected_tools.map((tool) => tool.id)).toContain("lumquo.project.read_current_files");
    expect(result.tool_plan.selected_tools.map((tool) => tool.id)).toContain("lumquo.project.submit_task_result");
    expect(result.tool_plan.selected_tools.map((tool) => tool.id)).not.toContain("lumquo.task_worker.paid");
  });

  it("keeps text tasks from acquiring code-file permissions", () => {
    const result = buildSessionTaskInvocation({
      session,
      task: task({ output_mode: "text", specialist_role: "writer" }),
      workPacket: { task: { title: "Write a project brief" } },
    });

    expect(result.task.output_mode).toBe("text");
    expect(result.permitted_operations).not.toContain("prepare_bounded_code_proposal");
    expect(result.result_contract).not.toHaveProperty("mode");
    expect(result.prohibited_operations).toContain("publish_or_deploy_external_changes");
  });

  it("defaults unknown output modes to the safer text result contract", () => {
    const result = buildSessionTaskInvocation({
      session,
      task: task({ output_mode: "unknown", files: ["should-not-be-treated-as-code"] }),
      workPacket: null,
    });

    expect(result.task.output_mode).toBe("text");
    expect(result.permitted_operations).not.toContain("prepare_bounded_code_proposal");
  });

  it("rejects sessions or tasks that are not actively leased to ChatGPT", () => {
    expect(() => buildSessionTaskInvocation({
      session: { ...session, status: "paused_approval" },
      task: task(),
      workPacket: null,
    })).toThrow("running execution session");

    expect(() => buildSessionTaskInvocation({
      session,
      task: { ...task(), status: "review" },
      workPacket: null,
    })).toThrow("claimed ChatGPT task");

    expect(() => buildSessionTaskInvocation({
      session,
      task: { ...task(), assigned_to: "human" },
      workPacket: null,
    })).toThrow("claimed ChatGPT task");

    expect(() => buildSessionTaskInvocation({
      session,
      task: { ...task(), lease_expires_at: null },
      workPacket: null,
    })).toThrow("claimed ChatGPT task");
  });
});


describe("permission-aware project tool registry", () => {
  const context = {
    outputMode: "code" as const,
    sessionStatus: "running",
    authenticated: true,
  };

  it("selects only available, free and session-scoped tools", () => {
    const plan = buildProjectToolPlan(context);

    expect(plan.selected_tools.map((tool) => tool.id)).toEqual([
      "lumquo.project.read_current_files",
      "lumquo.project.reconcile_task_result",
      "lumquo.project.report_task_failure",
      "lumquo.project.submit_task_result",
    ]);
    expect(plan.dispatch_performed).toBe(false);
    expect(plan.permitted_operations).toEqual([
      "read_current_project_files",
      "preview_result_reconciliation",
      "report_session_task_failure",
      "submit_result_for_owner_review",
    ]);
  });

  it("never silently enables paid, disconnected, metered or owner-initiated adapters", () => {
    const plan = buildProjectToolPlan(context);
    const reasons = new Map(plan.blocked_tools.map((tool) => [tool.id, tool.reason]));

    expect(reasons.get("lumquo.task_worker.paid")).toBe("disabled");
    expect(reasons.get("lumquo.media.generate_video")).toBe("not_connected");
    expect(reasons.get("lumquo.media.generate_image")).toBe("owner_initiated_only");
    expect(reasons.get("lumquo.roblox.studio_transfer")).toBe("owner_initiated_only");
    expect(reasons.get("lumquo.blender.scene_bridge")).toBe("owner_initiated_only");
    expect(reasons.get("lumquo.browser.operate")).toBe("not_connected");
    expect(reasons.get("lumquo.external.publish")).toBe("not_connected");
  });

  it("allows text tasks to submit results but never grants source-file read access", () => {
    const plan = buildProjectToolPlan({
      outputMode: "text",
      sessionStatus: "running",
      authenticated: true,
    });

    expect(plan.selected_tools.map((tool) => tool.id)).toEqual([
      "lumquo.project.reconcile_task_result",
      "lumquo.project.report_task_failure",
      "lumquo.project.submit_task_result",
    ]);
    expect(plan.permitted_operations).not.toContain("read_current_project_files");
  });

  it("blocks every adapter outside a running, authenticated session", () => {
    const paused = buildProjectToolPlan({ ...context, sessionStatus: "paused_approval" });
    expect(paused.selected_tools).toHaveLength(0);
    expect(paused.blocked_tools.every((tool) => tool.reason === "session_not_running")).toBe(true);

    const unauthenticated = buildProjectToolPlan({ ...context, authenticated: false });
    expect(unauthenticated.selected_tools).toHaveLength(0);
    expect(unauthenticated.blocked_tools.find((tool) => tool.id === "lumquo.project.read_current_files")?.reason)
      .toBe("authentication_required");
  });

  it("keeps every registry entry explicitly bounded and never marks an external tool session-scoped", () => {
    expect(PROJECT_TOOL_REGISTRY.length).toBeGreaterThan(8);
    const approvalMisconfigured = {
      ...PROJECT_TOOL_REGISTRY.find((tool) => tool.permission === "owner_approval")!,
      status: "available" as const,
      runPolicy: "session_scoped" as const,
    };
    expect(evaluateProjectTool(approvalMisconfigured, context)).toMatchObject({
      id: approvalMisconfigured.id,
      eligible: false,
      reason: "owner_approval_required",
      operations: [],
    });
    for (const tool of PROJECT_TOOL_REGISTRY) {
      expect(tool.maxConcurrency).toBeGreaterThan(0);
      expect(tool.boundary.length).toBeGreaterThan(10);
      if (tool.permission === "owner_approval") {
        expect(tool.runPolicy).not.toBe("session_scoped");
      }
      if (tool.permission === "external" || tool.permission === "destructive") {
        expect(tool.runPolicy).not.toBe("session_scoped");
      }
      if (tool.costClass !== "free") {
        expect(tool.runPolicy).not.toBe("session_scoped");
      }
    }
  });
});
