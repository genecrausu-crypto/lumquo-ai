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
