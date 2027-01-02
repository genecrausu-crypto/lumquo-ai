import { describe, expect, it } from "vitest";
import { buildProjectOrchestrationPreview } from "./project-orchestrator";

const task = (id: string, assigned_to = "chatgpt", status: "queued" | "completed" = "queued") => ({
  id, title: `Task ${id}`, assigned_to, priority: 3, status,
});
const dependency = (task_id: string, depends_on_task_id: string) => ({ task_id, depends_on_task_id });

describe("project orchestration preview", () => {
  it("joins dependency waves with explicit ChatGPT claim candidates", () => {
    const result = buildProjectOrchestrationPreview({
      mode: "autonomous", checkpoint: "routine",
      tasks: [task("chatgpt-a"), task("owner-a", "human"), task("chatgpt-b")],
      dependencies: [dependency("chatgpt-b", "chatgpt-a")],
    });
    expect(result.decision).toBe("continue");
    expect(result.nextWave.map((item) => item.id)).toEqual(["chatgpt-a", "owner-a"]);
    expect(result.chatgptClaimCandidates).toEqual(["chatgpt-a"]);
    expect(result.otherReadyAssignments).toEqual([{ task_id: "owner-a", assigned_to: "human" }]);
    expect(result.executionStarted).toBe(false);
  });

  it("does not expose claim candidates when the milestone gate pauses", () => {
    const tasks = [task("a")];
    const testing = buildProjectOrchestrationPreview({ mode: "test_checkpoints", checkpoint: "milestone", tasks, dependencies: [] });
    const approval = buildProjectOrchestrationPreview({ mode: "approval_checkpoints", checkpoint: "milestone", tasks, dependencies: [] });
    expect(testing.decision).toBe("pause_for_testing");
    expect(approval.decision).toBe("pause_for_approval");
    expect(testing.chatgptClaimCandidates).toEqual([]);
    expect(approval.chatgptClaimCandidates).toEqual([]);
  });

  it("defaults unknown persisted modes to approval checkpoints", () => {
    const result = buildProjectOrchestrationPreview({ mode: "unexpected", checkpoint: "milestone", tasks: [task("a")], dependencies: [] });
    expect(result.mode).toBe("approval_checkpoints");
    expect(result.decision).toBe("pause_for_approval");
  });

  it("keeps downstream tasks waiting until their prerequisites complete", () => {
    const result = buildProjectOrchestrationPreview({
      mode: "autonomous", checkpoint: "routine",
      tasks: [task("first", "chatgpt", "completed"), task("second")],
      dependencies: [dependency("second", "first")],
    });
    expect(result.nextWave.map((item) => item.id)).toEqual(["second"]);
    expect(result.chatgptClaimCandidates).toEqual(["second"]);
  });

  it("reports cycles and never schedules their tasks", () => {
    const result = buildProjectOrchestrationPreview({
      mode: "autonomous", checkpoint: "routine", tasks: [task("a"), task("b")],
      dependencies: [dependency("a", "b"), dependency("b", "a")],
    });
    expect(result.cycleDetected).toBe(true);
    expect(result.nextWave).toEqual([]);
    expect(result.waitingTaskIds.sort()).toEqual(["a", "b"]);
  });
});
