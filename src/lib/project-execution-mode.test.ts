import { describe, expect, it } from "vitest";
import { PROJECT_EXECUTION_MODES, resolveProjectExecutionMode } from "./project-execution-mode";

describe("project execution modes", () => {
  it("offers the three supported modes", () => {
    expect(PROJECT_EXECUTION_MODES.map((mode) => mode.id)).toEqual(["autonomous", "test_checkpoints", "approval_checkpoints"]);
  });
  it("defaults missing or invalid values to approval checkpoints", () => {
    expect(resolveProjectExecutionMode(undefined)).toBe("approval_checkpoints");
    expect(resolveProjectExecutionMode("unexpected")).toBe("approval_checkpoints");
  });
  it("preserves valid saved values", () => {
    expect(resolveProjectExecutionMode("autonomous")).toBe("autonomous");
    expect(resolveProjectExecutionMode("test_checkpoints")).toBe("test_checkpoints");
    expect(resolveProjectExecutionMode("approval_checkpoints")).toBe("approval_checkpoints");
  });
});
