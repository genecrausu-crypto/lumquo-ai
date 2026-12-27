import { describe, expect, it } from "vitest";
import { reconcileProjectTaskResult } from "./project-task-result-reconciliation";

describe("session task result reconciliation", () => {
  const currentFiles = [
    { path: "src/app.ts", version: 3 },
    { path: "README.md", version: 1 },
  ];

  it("classifies new files and new immutable revisions without exposing content", () => {
    const result = reconcileProjectTaskResult({
      outputMode: "code",
      summary: "Implement the next feature.",
      output: {
        mode: "code",
        files: [
          { path: "src/app.ts", content: "export const app = true;" },
          { path: "src/new.ts", content: "export const next = true;" },
        ],
      },
      currentFiles,
    });

    expect(result.ready_for_submission).toBe(true);
    expect(result.proposed_files).toEqual([
      {
        path: "src/app.ts",
        action: "new_revision",
        previous_version: 3,
        next_version: 4,
        content_bytes: 24,
      },
      {
        path: "src/new.ts",
        action: "new_file",
        previous_version: null,
        next_version: 1,
        content_bytes: 25,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("export const");
    expect(result.project_files_written).toBe(false);
    expect(result.auto_accept).toBe(false);
    expect(result.owner_review_required).toBe(true);
    expect(result.validation_scope).toBe("structural_only");
  });

  it.each([
    "../escape.ts",
    "/absolute.ts",
    "src//double.ts",
    "src/./relative.ts",
    "src/../escape.ts",
    "src/.env.local",
    "node_modules/pkg/index.js",
    ".git/config",
    "src\\unsafe.ts",
    "C:temp.ts",
  ])("rejects unsafe code path %s", (path) => {
    const result = reconcileProjectTaskResult({
      outputMode: "code",
      summary: "Review this proposal.",
      output: { mode: "code", files: [{ path, content: "x" }] },
      currentFiles: [],
    });

    expect(result.ready_for_submission).toBe(false);
    expect(result.issues.some((issue) => issue.code === "path_invalid")).toBe(true);
  });

  it("rejects duplicate paths without regard to case", () => {
    const result = reconcileProjectTaskResult({
      outputMode: "code",
      summary: "Duplicate path test.",
      output: {
        mode: "code",
        files: [
          { path: "src/App.ts", content: "one" },
          { path: "src/app.ts", content: "two" },
        ],
      },
      currentFiles: [],
    });

    expect(result.issues.some((issue) => issue.code === "path_duplicate")).toBe(true);
  });

  it("rejects a proposed path that collides with an existing path by case only", () => {
    const result = reconcileProjectTaskResult({
      outputMode: "code",
      summary: "Case collision test.",
      output: { mode: "code", files: [{ path: "readme.md", content: "new" }] },
      currentFiles,
    });

    expect(result.issues.some((issue) => issue.code === "path_case_collision")).toBe(true);
  });

  it("rejects missing or excessive code files", () => {
    const missing = reconcileProjectTaskResult({
      outputMode: "code",
      summary: "Missing bundle.",
      output: { mode: "code" },
      currentFiles: [],
    });
    const excessive = reconcileProjectTaskResult({
      outputMode: "code",
      summary: "Too many files.",
      output: {
        mode: "code",
        files: Array.from({ length: 21 }, (_, i) => ({
          path: `src/file-${i}.ts`,
          content: "x",
        })),
      },
      currentFiles: [],
    });

    expect(missing.issues.some((issue) => issue.code === "files_required")).toBe(true);
    expect(excessive.issues.some((issue) => issue.code === "file_count_invalid")).toBe(true);
  });

  it("enforces the 128 KiB UTF-8 file limit", () => {
    const result = reconcileProjectTaskResult({
      outputMode: "code",
      summary: "Unicode content limit.",
      output: {
        mode: "code",
        files: [{ path: "src/unicode.txt", content: "é".repeat(65537) }],
      },
      currentFiles: [],
    });

    expect(result.issues.some((issue) => issue.code === "content_too_large")).toBe(true);
  });

  it("does not allow code bundles in text results", () => {
    const result = reconcileProjectTaskResult({
      outputMode: "text",
      summary: "Text result.",
      output: { files: [{ path: "src/a.ts", content: "code" }] },
      currentFiles: [],
    });

    expect(result.ready_for_submission).toBe(false);
    expect(result.issues.some((issue) => issue.code === "text_contains_code_files")).toBe(true);
  });

  it("requires a summary and a complete manifest for code reconciliation", () => {
    const result = reconcileProjectTaskResult({
      outputMode: "code",
      summary: " ",
      output: { mode: "code", files: [{ path: "src/a.ts", content: "code" }] },
      currentFiles: [],
      manifestComplete: false,
    });

    expect(result.issues.map((issue) => issue.code)).toContain("summary_required");
    expect(result.issues.map((issue) => issue.code)).toContain("manifest_incomplete");
  });

  it("blocks non-object and oversized results before database submission", () => {
    const invalid = reconcileProjectTaskResult({
      outputMode: "text",
      summary: "Invalid JSON shape.",
      output: ["not", "an", "object"],
      currentFiles: [],
    });
    const oversized = reconcileProjectTaskResult({
      outputMode: "text",
      summary: "Oversized.",
      output: { text: "x".repeat(3 * 1024 * 1024 + 1) },
      currentFiles: [],
    });

    expect(invalid.issues.some((issue) => issue.code === "output_not_object")).toBe(true);
    expect(oversized.issues.some((issue) => issue.code === "output_too_large")).toBe(true);
  });

  it("permits a bounded text result without any project-file writes", () => {
    const result = reconcileProjectTaskResult({
      outputMode: "text",
      summary: "A completed text deliverable.",
      output: { deliverable: { title: "Short brief" } },
      currentFiles,
    });

    expect(result.ready_for_submission).toBe(true);
    expect(result.proposed_files).toEqual([]);
    expect(result.project_files_written).toBe(false);
  });
});
