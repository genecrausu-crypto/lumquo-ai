import type { createRobloxPlaytestReview } from "@/lib/roblox-playtest-review";

type RobloxPlaytestReview = ReturnType<typeof createRobloxPlaytestReview>;

/** Creates a review handoff, not a code patch. */
export function createRobloxRepairReviewPacket(review: RobloxPlaytestReview, sourceLogArtifactId: string) {
  const linkedDiagnostics = review.diagnostics.filter((diagnostic) => diagnostic.source_reference !== null);
  return {
    schema_version: 1 as const,
    packet_type: "roblox_repair_review_packet" as const,
    status: "awaiting_owner_review" as const,
    generated_by: "deterministic_rules" as const,
    source_log_artifact_id: sourceLogArtifactId,
    linked_diagnostic_count: linkedDiagnostics.length,
    proposals: linkedDiagnostics.map((diagnostic) => ({
      diagnostic_entry_index: diagnostic.entry_index,
      severity: diagnostic.level,
      category: diagnostic.category,
      message: diagnostic.message,
      summary: diagnostic.summary,
      investigation_steps: diagnostic.investigation_steps,
      source: diagnostic.source_reference,
      requested_review: [
        "Open the exact source file revision identified below; do not substitute a newer revision.",
        "Inspect the reported line and surrounding control flow before proposing a change.",
        "Prepare a minimal unified diff as a separate proposal; do not apply it.",
        "Add focused tests or a Studio reproduction plan and explain remaining uncertainty.",
      ],
      proposed_diff: null,
    })),
    safety: {
      source_modified: false as const,
      code_executed: false as const,
      proposed_code_changes: 0 as const,
      requires_owner_approval: true as const,
      note: "This packet is review context only. It contains no generated patch and cannot be applied. Any later repair must be a separate revision and explicitly approved.",
    },
  };
}
