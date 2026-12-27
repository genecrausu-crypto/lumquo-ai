import { describe, expect, it } from "vitest";
import { getProjectTaskReadiness, type ProjectTaskLike } from "@/lib/project-task-readiness";

const task = (id: string, status: ProjectTaskLike["status"] = "queued"): ProjectTaskLike => ({ id, status });
const dependency = (task_id: string, depends_on_task_id: string) => ({ task_id, depends_on_task_id });

describe("project task readiness", () => {
  it("marks a queued task without prerequisites as ready", () => {
    expect(getProjectTaskReadiness(task("a"), [task("a")], []).state).toBe("ready");
  });

  it("waits until every prerequisite is completed", () => {
    const result = getProjectTaskReadiness(
      task("c"),
      [task("a", "completed"), task("b", "review"), task("c")],
      [dependency("c", "a"), dependency("c", "b")],
    );
    expect(result.state).toBe("waiting");
    expect(result.explanation).toContain("1 prerequisite");
  });

  it("blocks when a prerequisite is blocked or cancelled", () => {
    expect(getProjectTaskReadiness(task("b"), [task("a", "blocked"), task("b")], [dependency("b", "a")]).state).toBe("blocked");
    expect(getProjectTaskReadiness(task("b"), [task("a", "cancelled"), task("b")], [dependency("b", "a")]).state).toBe("blocked");
  });

  it("flags missing dependency references instead of treating them as ready", () => {
    expect(getProjectTaskReadiness(task("b"), [task("b")], [dependency("b", "missing")]).state).toBe("invalid");
  });

  it("preserves active, review and terminal task states", () => {
    expect(getProjectTaskReadiness(task("a", "claimed"), [task("a")], []).state).toBe("active");
    expect(getProjectTaskReadiness(task("a", "in_progress"), [task("a")], []).state).toBe("active");
    expect(getProjectTaskReadiness(task("a", "review"), [task("a")], []).state).toBe("review");
    expect(getProjectTaskReadiness(task("a", "completed"), [task("a")], []).state).toBe("completed");
    expect(getProjectTaskReadiness(task("a", "cancelled"), [task("a")], []).state).toBe("cancelled");
  });

  it("does not mutate task or dependency inputs", () => {
    const tasks = [task("a", "completed"), task("b")];
    const dependencies = [dependency("b", "a")];
    getProjectTaskReadiness(tasks[1]!, tasks, dependencies);
    expect(tasks).toEqual([task("a", "completed"), task("b")]);
    expect(dependencies).toEqual([dependency("b", "a")]);
  });
});


describe("project execution plan", () => {
  it("groups independent tasks into ordered ready waves without executing them", async () => {
    const { buildProjectExecutionPlan } = await import("@/lib/project-task-readiness");
    const tasks = [task("a"), task("b"), task("c"), task("d")];
    const plan = buildProjectExecutionPlan(tasks, [dependency("c", "a"), dependency("d", "b")]);
    expect(plan.readyWaves.map((wave) => wave.map((item) => item.id))).toEqual([["a", "b"], ["c", "d"]]);
    expect(plan.executionStarted).toBe(false);
    expect(plan.hasCycle).toBe(false);
  });

  it("separates waiting, blocked and invalid tasks", async () => {
    const { buildProjectExecutionPlan } = await import("@/lib/project-task-readiness");
    const tasks = [task("done", "completed"), task("held", "blocked"), task("waiter"), task("blocked-child"), task("missing-child")];
    const plan = buildProjectExecutionPlan(tasks, [
      dependency("waiter", "done"),
      dependency("blocked-child", "held"),
      dependency("missing-child", "unknown"),
    ]);
    expect(plan.readyWaves.flat().map((item) => item.id)).toEqual(["waiter"]);
    expect(plan.blocked.map((item) => item.id)).toContain("blocked-child");
    expect(plan.invalid.map((item) => item.id)).toContain("missing-child");
    expect(plan.completed.map((item) => item.id)).toContain("done");
  });

  it("detects queued dependency cycles without scheduling their tasks", async () => {
    const { buildProjectExecutionPlan } = await import("@/lib/project-task-readiness");
    const tasks = [task("a"), task("b")];
    const plan = buildProjectExecutionPlan(tasks, [dependency("a", "b"), dependency("b", "a")]);
    expect(plan.readyWaves).toEqual([]);
    expect(plan.waiting).toHaveLength(2);
    expect(plan.hasCycle).toBe(true);
  });

  it("does not mistake a queued chain ending at an active prerequisite for a cycle", async () => {
    const { buildProjectExecutionPlan } = await import("@/lib/project-task-readiness");
    const tasks = [task("active", "in_progress"), task("middle"), task("leaf")];
    const plan = buildProjectExecutionPlan(tasks, [dependency("middle", "active"), dependency("leaf", "middle")]);
    expect(plan.readyWaves).toEqual([]);
    expect(plan.waiting.map((item) => item.id)).toEqual(["middle", "leaf"]);
    expect(plan.hasCycle).toBe(false);
  });

  it("detects a cycle even when unrelated tasks are also waiting", async () => {
    const { buildProjectExecutionPlan } = await import("@/lib/project-task-readiness");
    const tasks = [task("a"), task("b"), task("unrelated"), task("active", "in_progress")];
    const plan = buildProjectExecutionPlan(tasks, [
      dependency("a", "b"), dependency("b", "a"), dependency("unrelated", "active"),
    ]);
    expect(plan.hasCycle).toBe(true);
  });
});
