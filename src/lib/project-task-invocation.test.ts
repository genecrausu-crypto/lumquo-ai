import { describe, expect, it } from "vitest";
import { buildSessionTaskInvocation } from "./project-task-invocation";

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
      concurrency: 1,
      task_ids: ["task-1"],
      continue_only_after_submission: true,
      result_requires_owner_review: true,
    });
    expect(result.permitted_operations).toContain("prepare_bounded_code_proposal");
    expect(result.prohibited_operations).toContain("write_project_files_before_owner_acceptance");
    expect(result.prohibited_operations).toContain("invoke_paid_or_metered_providers");
    expect(result.result_contract).toMatchObject({ mode: "code" });
    expect(result.next_tool).toBe("lumquo_submit_session_task_result");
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
