export type ProjectTaskResultMode = "text" | "code";

export type ProjectTaskResultReconciliationIssue = {
  code:
    | "summary_required"
    | "summary_too_long"
    | "output_not_object"
    | "output_not_serializable"
    | "output_too_large"
    | "mode_mismatch"
    | "files_required"
    | "file_count_invalid"
    | "file_invalid"
    | "path_invalid"
    | "path_duplicate"
    | "path_case_collision"
    | "content_too_large"
    | "text_contains_code_files"
    | "manifest_incomplete";
  message: string;
  path?: string;
};

export type ProjectTaskResultCurrentFile = {
  path: string;
  version: number;
};

export type ProjectTaskResultReconciliationInput = {
  outputMode: ProjectTaskResultMode;
  summary: string;
  output: unknown;
  currentFiles: readonly ProjectTaskResultCurrentFile[];
  manifestComplete?: boolean;
};

const MAX_OUTPUT_BYTES = 3 * 1024 * 1024;
const MAX_FILE_BYTES = 128 * 1024;
const MAX_FILES = 20;
const MAX_PATH_CHARACTERS = 240;

function objectValue(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function utf8Size(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function safeProjectPath(path: string): boolean {
  if ([...path].length < 1 || [...path].length > MAX_PATH_CHARACTERS) return false;
  if (path.startsWith("/") || path.endsWith("/") || path.includes("//")) return false;
  if (path.includes("\\") || path.includes(":") || /\p{Cc}/u.test(path)) return false;
  if (path.split("/").some((part) => part === "." || part === ".." || part.length === 0)) {
    return false;
  }
  if (/(^|\/)\.env($|\.)/i.test(path)) return false;
  if (/(^|\/)node_modules(\/|$)/i.test(path)) return false;
  if (/(^|\/)\.git(\/|$)/i.test(path)) return false;
  return true;
}

/**
 * Performs a bounded, read-only structural preflight before a session result is
 * submitted. It compares proposed code paths with the current file manifest but
 * never persists output, accepts a proposal, or writes project files.
 *
 * Database RPCs remain authoritative: the session lease and result contract are
 * checked again in PostgreSQL at submission and acceptance time.
 */
export function reconcileProjectTaskResult(
  input: ProjectTaskResultReconciliationInput,
) {
  const issues: ProjectTaskResultReconciliationIssue[] = [];
  const summary = typeof input.summary === "string" ? input.summary.trim() : "";
  const summaryLength = [...summary].length;

  if (summaryLength === 0) {
    issues.push({ code: "summary_required", message: "Add a non-empty result summary." });
  } else if (summaryLength > 4000) {
    issues.push({ code: "summary_too_long", message: "The result summary must be 4,000 characters or fewer." });
  }

  const output = objectValue(input.output);
  if (!output) {
    issues.push({ code: "output_not_object", message: "The result output must be a JSON object." });
  }

  let outputBytes = 0;
  if (output) {
    try {
      outputBytes = utf8Size(JSON.stringify(output));
      if (outputBytes > MAX_OUTPUT_BYTES) {
        issues.push({
          code: "output_too_large",
          message: "The result output exceeds the 3 MiB task-result limit.",
        });
      }
    } catch {
      issues.push({
        code: "output_not_serializable",
        message: "The result output could not be represented as bounded JSON.",
      });
    }
  }

  const proposedFiles: Array<{
    path: string;
    action: "new_file" | "new_revision";
    previous_version: number | null;
    next_version: number | null;
    content_bytes: number;
  }> = [];
  let totalContentBytes = 0;

  if (output && input.outputMode === "text") {
    if (output["mode"] === "code" || Object.prototype.hasOwnProperty.call(output, "files")) {
      issues.push({
        code: "text_contains_code_files",
        message: "A text task cannot submit a code mode or project-file bundle.",
      });
    }
  }

  if (output && input.outputMode === "code") {
    if (output["mode"] !== "code") {
      issues.push({
        code: "mode_mismatch",
        message: "A code task must submit output["mode"] = \"code\".",
      });
    }

    if (!Array.isArray(output["files"])) {
      issues.push({
        code: "files_required",
        message: "A code task must submit a files array.",
      });
    } else {
      if (output["files"].length < 1 || output["files"].length > MAX_FILES) {
        issues.push({
          code: "file_count_invalid",
          message: "A code proposal must contain between 1 and 20 files.",
        });
      }

      if (input.manifestComplete === false) {
        issues.push({
          code: "manifest_incomplete",
          message: "The current project-file manifest is incomplete; refresh it before reconciling code changes.",
        });
      }

      const currentByExact = new Map<string, ProjectTaskResultCurrentFile>();
      const currentByFolded = new Map<string, ProjectTaskResultCurrentFile>();
      for (const file of input.currentFiles) {
        currentByExact.set(file["path"], file);
        currentByFolded.set(file["path"].toLowerCase(), file);
      }

      const proposedPaths = new Set<string>();
      for (const value of output["files"].slice(0, MAX_FILES)) {
        const file = objectValue(value);
        if (!file || typeof file["path"] !== "string" || typeof file["content"] !== "string") {
          issues.push({
            code: "file_invalid",
            message: "Each proposed file must contain a string path and string content.",
          });
          continue;
        }

        const path = file["path"];
        if (!safeProjectPath(path)) {
          issues.push({
            code: "path_invalid",
            message: "The proposed file path is unsafe or outside the allowed project-relative path format.",
            path: path.slice(0, MAX_PATH_CHARACTERS),
          });
          continue;
        }

        const foldedPath = path.toLowerCase();
        if (proposedPaths.has(foldedPath)) {
          issues.push({
            code: "path_duplicate",
            message: "A proposal cannot include the same file path more than once, ignoring case.",
            path,
          });
          continue;
        }
        proposedPaths.add(foldedPath);

        const contentBytes = utf8Size(file["content"]);
        totalContentBytes += contentBytes;
        if (contentBytes > MAX_FILE_BYTES) {
          issues.push({
            code: "content_too_large",
            message: "Each proposed file must be 128 KiB or smaller after UTF-8 encoding.",
            path,
          });
          continue;
        }

        const exactCurrent = currentByExact.get(path);
        const foldedCurrent = currentByFolded.get(foldedPath);
        if (!exactCurrent && foldedCurrent) {
          issues.push({
            code: "path_case_collision",
            message: "The proposed path differs only by letter case from a current project file.",
            path,
          });
          continue;
        }

        proposedFiles.push({
          path,
          action: exactCurrent ? "new_revision" : "new_file",
          previous_version: exactCurrent?.version ?? null,
          next_version: exactCurrent ? exactCurrent.version + 1 : 1,
          content_bytes: contentBytes,
        });
      }
    }
  }

  return {
    output_mode: input.outputMode,
    ready_for_submission: issues.length === 0,
    issues,
    proposed_files: proposedFiles,
    file_count: proposedFiles.length,
    total_content_bytes: totalContentBytes,
    output_bytes: outputBytes,
    owner_review_required: true as const,
    project_files_written: false as const,
    auto_accept: false as const,
    validation_scope: "structural_only" as const,
    database_validation_remains_authoritative: true as const,
  };
}
