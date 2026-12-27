import { resolveRobloxPlaytestSourceReference, type RobloxSourceFileRevision } from "@/lib/roblox-playtest-source-reference";

export type RobloxPlaytestEntry = {
  level: "error" | "warning";
  message: string;
};

export type RobloxDiagnosticCategory =
  | "nil_reference"
  | "missing_dependency"
  | "invalid_call"
  | "missing_member"
  | "permission_or_asset"
  | "runtime_error";

export type RobloxDiagnostic = {
  entry_index: number;
  level: RobloxPlaytestEntry["level"];
  message: string;
  category: RobloxDiagnosticCategory;
  summary: string;
  investigation_steps: string[];
  automatic_fix_available: false;
  source_reference: ReturnType<typeof resolveRobloxPlaytestSourceReference>;
};

const DIAGNOSTIC_RULES: Array<{
  category: RobloxDiagnosticCategory;
  pattern: RegExp;
  summary: string;
  steps: string[];
}> = [
  {
    category: "nil_reference",
    pattern: /attempt to index nil|index nil with/i,
    summary: "Code tried to access a value that was nil.",
    steps: [
      "Inspect the object lookup immediately before the reported line.",
      "Check whether the object exists at runtime and whether it may load later.",
      "Add an explicit nil guard or wait for the intended instance where appropriate.",
    ],
  },
  {
    category: "missing_dependency",
    pattern: /infinite yield possible|yield.*timed out|waitforchild/i,
    summary: "A waited-for instance or dependency may be missing or named differently.",
    steps: [
      "Confirm the expected instance exists in the correct Roblox service.",
      "Check spelling, capitalization and the order in which the instance is created.",
      "Confirm the code is running on the intended server or client side.",
    ],
  },
  {
    category: "invalid_call",
    pattern: /attempt to call|is not a function|expected function/i,
    summary: "Code attempted to call a value that is not callable.",
    steps: [
      "Inspect the value being called and confirm it is a function.",
      "Check module return values and method names.",
      "Verify the call uses the correct colon or dot syntax.",
    ],
  },
  {
    category: "missing_member",
    pattern: /not a valid member of|is not a valid member/i,
    summary: "Code referenced a member that does not exist on the instance.",
    steps: [
      "Check the instance class and the exact member name.",
      "Confirm the instance is the object you expect, not a similarly named object.",
      "Use the documented API for that instance class.",
    ],
  },
  {
    category: "permission_or_asset",
    pattern: /http\s*(401|403)|not authorized|permission denied|asset.*not.*permitted/i,
    summary: "A request or asset access may be blocked by permissions or ownership.",
    steps: [
      "Verify the experience owner and asset permissions.",
      "Check whether the API or asset is available to this experience.",
      "Do not place private credentials in scripts or Output messages.",
    ],
  },
];

function cleanMessage(message: string): string {
  return message
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|sb_secret_[A-Za-z0-9_-]{12,})\b/g, "[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED]")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .slice(0, 500);
}

/**
 * Creates a deterministic triage report from Studio Output.
 * This is diagnostic guidance only: it never edits source or executes code.
 */
export function createRobloxPlaytestReview(entries: RobloxPlaytestEntry[], sourceFiles: RobloxSourceFileRevision[] = []) {
  const boundedEntries = entries.slice(0, 80);
  const diagnostics: RobloxDiagnostic[] = boundedEntries.map((entry, entryIndex) => {
    const message = cleanMessage(entry.message);
    const match = DIAGNOSTIC_RULES.find((rule) => rule.pattern.test(message));
    return {
      entry_index: entryIndex,
      level: entry.level,
      message,
      source_reference: resolveRobloxPlaytestSourceReference(message, sourceFiles),
      category: match?.category ?? "runtime_error",
      summary: match?.summary ?? "Studio reported a runtime issue that needs manual inspection.",
      investigation_steps: match?.steps ?? [
        "Open the matching Output entry in Roblox Studio and inspect its stack trace.",
        "Locate the first project-owned script in the stack trace.",
        "Reproduce the issue after making one reviewed change at a time.",
      ],
      automatic_fix_available: false as const,
    };
  });

  return {
    schema_version: 1 as const,
    report_type: "roblox_playtest_triage" as const,
    generated_by: "deterministic_rules" as const,
    source_entry_count: boundedEntries.length,
    error_count: boundedEntries.filter((entry) => entry.level === "error").length,
    warning_count: boundedEntries.filter((entry) => entry.level === "warning").length,
    diagnostics,
    safety: {
      source_modified: false as const,
      code_executed: false as const,
      requires_human_review: true as const,
      note: "This report groups common Output patterns and suggests investigation steps. It does not identify a confirmed root cause or generate an approved code fix.",
    },
  };
}
