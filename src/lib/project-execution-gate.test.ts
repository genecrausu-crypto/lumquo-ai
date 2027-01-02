import { describe, expect, it } from "vitest";
import { evaluateProjectExecutionGate } from "./project-execution-gate";

describe("project execution gate", () => {
  it("continues routine autonomous work without a milestone pause", () => {
    expect(evaluateProjectExecutionGate({ mode: "autonomous", checkpoint: "routine" }).decision).toBe("continue");
    expect(evaluateProjectExecutionGate({ mode: "autonomous", checkpoint: "milestone" }).decision).toBe("continue");
  });

  it("pauses for user testing at major milestones in test mode", () => {
    const result = evaluateProjectExecutionGate({ mode: "test_checkpoints", checkpoint: "milestone" });
    expect(result.decision).toBe("pause_for_testing");
    expect(result.requiresExplicitApproval).toBe(false);
  });

  it("waits for owner approval at major milestones in approval mode", () => {
    const result = evaluateProjectExecutionGate({ mode: "approval_checkpoints", checkpoint: "milestone" });
    expect(result.decision).toBe("pause_for_approval");
    expect(result.requiresExplicitApproval).toBe(true);
  });

  it.each(["paid", "destructive", "external", "publish", "sensitive"] as const)(
    "requires separate approval for %s actions even in autonomous mode",
    (risk) => {
      const result = evaluateProjectExecutionGate({ mode: "autonomous", checkpoint: "routine", risk });
      expect(result.decision).toBe("pause_for_approval");
      expect(result.requiresExplicitApproval).toBe(true);
    },
  );

  it("does not pause for routine steps in checkpoint modes before a milestone", () => {
    expect(evaluateProjectExecutionGate({ mode: "test_checkpoints", checkpoint: "routine" }).decision).toBe("continue");
    expect(evaluateProjectExecutionGate({ mode: "approval_checkpoints", checkpoint: "routine" }).decision).toBe("continue");
  });

  it("fails closed when runtime policy inputs are unknown", () => {
    const unknownMode = evaluateProjectExecutionGate({ mode: "unexpected" as never, checkpoint: "routine" });
    const unknownCheckpoint = evaluateProjectExecutionGate({ mode: "autonomous", checkpoint: "unexpected" as never });
    const unknownRisk = evaluateProjectExecutionGate({ mode: "autonomous", checkpoint: "routine", risk: "unclassified" as never });
    for (const result of [unknownMode, unknownCheckpoint, unknownRisk]) {
      expect(result.decision).toBe("pause_for_approval");
      expect(result.requiresExplicitApproval).toBe(true);
    }
  });
});
