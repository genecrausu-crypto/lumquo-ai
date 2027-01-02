import { describe, expect, it } from "vitest";
import { summarizeProjectExecutionSession } from "./project-execution-session-status";

const sessionId = "session-a";
const task = (
  id: string,
  status: string,
  assigned_to: string | null = "chatgpt",
  lease_expires_at: string | null = null,
) => ({
  id,
  title: `Task ${id}`,
  status,
  assigned_to,
  priority: 3,
  lease_owner: status === "claimed" ? "chatgpt" : null,
  lease_expires_at,
});
const claim = (task_id: string, execution_session_id = sessionId, actor = "chatgpt", event_type = "claimed") => ({
  task_id,
  actor,
  event_type,
  payload: { execution_session_id },
});

describe("project execution session status", () => {
  it("summarizes whole-plan progress, current wave and task status counts", () => {
    const result = summarizeProjectExecutionSession({
      sessionId,
      sessionStatus: "running",
      checkpoint: "routine",
      plannedTaskIds: ["done", "review", "queued", "other", "missing"],
      currentWaveTaskIds: ["review", "queued"],
      tasks: [
        task("done", "completed"),
        task("review", "review"),
        task("queued", "queued"),
        task("other", "queued", "blender"),
      ],
      claimEvents: [],
    });

    expect(result.planned_task_count).toBe(5);
    expect(result.loaded_task_count).toBe(4);
    expect(result.missing_task_ids).toEqual(["missing"]);
    expect(result.current_wave_task_count).toBe(2);
    expect(result.completed_task_count).toBe(1);
    expect(result.progress_percent).toBe(20);
    expect(result.status_counts["completed"]).toBe(1);
    expect(result.status_counts["review"]).toBe(1);
    expect(result.queued_for_chatgpt).toBe(1);
    expect(result.queued_for_other_executor).toBe(1);
    expect(result.awaiting_owner_review).toBe(1);
    expect(result.owner_intervention_required).toBe(true);
    expect(result.next_action).toBe("owner_intervention_required");
  });

  it("counts only ChatGPT claims tied to the same task and session", () => {
    const result = summarizeProjectExecutionSession({
      sessionId,
      sessionStatus: "running",
      checkpoint: "routine",
      plannedTaskIds: ["retry"],
      currentWaveTaskIds: ["retry"],
      tasks: [task("retry", "queued")],
      claimEvents: [
        claim("retry"),
        claim("retry"),
        claim("retry", "another-session"),
        claim("retry", sessionId, "human"),
        claim("retry", sessionId, "chatgpt", "note"),
        { task_id: "retry", actor: "chatgpt", event_type: "claimed", payload: "not-an-object" },
        { task_id: "retry", actor: "chatgpt", event_type: "claimed", payload: ["not", "an", "object"] },
      ],
    });

    expect(result.tasks[0]?.claim_attempts).toBe(2);
    expect(result.tasks[0]?.attempts_remaining).toBe(1);
    expect(result.tasks[0]?.retry_exhausted).toBe(false);
    expect(result.next_action).toBe("claim_next_chatgpt_task");
  });

  it("does not mistake dependency-blocked tasks for exhausted retries", () => {
    const result = summarizeProjectExecutionSession({
      sessionId,
      sessionStatus: "running",
      checkpoint: "routine",
      plannedTaskIds: ["prerequisite-wait"],
      currentWaveTaskIds: [],
      tasks: [task("prerequisite-wait", "blocked")],
      claimEvents: [],
    });

    expect(result.blocked_task_ids).toEqual(["prerequisite-wait"]);
    expect(result.owner_intervention_task_ids).toEqual([]);
    expect(result.owner_intervention_required).toBe(false);
    expect(result.next_action).toBe("inspect_remaining_plan");
  });

  it("marks an expired third lease as requiring owner intervention", () => {
    const result = summarizeProjectExecutionSession({
      sessionId,
      sessionStatus: "running",
      checkpoint: "routine",
      plannedTaskIds: ["expired"],
      currentWaveTaskIds: ["expired"],
      tasks: [task("expired", "claimed", "chatgpt", "2026-01-01T00:00:00.000Z")],
      claimEvents: [claim("expired"), claim("expired"), claim("expired")],
      now: Date.parse("2026-01-01T00:01:00.000Z"),
    });

    expect(result.expired_lease_task_ids).toEqual(["expired"]);
    expect(result.tasks[0]?.retry_exhausted).toBe(true);
    expect(result.tasks[0]?.owner_intervention_required).toBe(true);
    expect(result.next_action).toBe("owner_intervention_required");
  });

  it("prefers owner review over waiting when no other task is claimable", () => {
    const result = summarizeProjectExecutionSession({
      sessionId,
      sessionStatus: "running",
      checkpoint: "routine",
      plannedTaskIds: ["review"],
      currentWaveTaskIds: ["review"],
      tasks: [task("review", "review")],
      claimEvents: [],
    });

    expect(result.next_action).toBe("owner_review_required");
  });

  it("does not suggest task execution for a paused or empty session", () => {
    const paused = summarizeProjectExecutionSession({
      sessionId,
      sessionStatus: "paused",
      checkpoint: "milestone",
      plannedTaskIds: ["queued"],
      currentWaveTaskIds: ["queued"],
      tasks: [task("queued", "queued")],
      claimEvents: [],
    });
    const empty = summarizeProjectExecutionSession({
      sessionId,
      sessionStatus: "running",
      checkpoint: "routine",
      plannedTaskIds: [],
      currentWaveTaskIds: [],
      tasks: [],
      claimEvents: [],
    });

    expect(paused.next_action).toBe("session_not_running");
    expect(empty.planned_task_count).toBe(0);
    expect(empty.progress_percent).toBe(0);
    expect(empty.next_action).toBe("inspect_remaining_plan");
  });
});
