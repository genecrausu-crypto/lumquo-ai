import { describe, expect, it } from "vitest";
import { validateSandboxFiles, SANDBOX_RUNNER_CONFIG } from "./sandbox-runner.server";

describe("sandbox runner input validation", () => {
  it("accepts bounded relative source files", () => {
    expect(validateSandboxFiles([{ path: "src/index.js", content: "console.log('ok')" }]).ok).toBe(true);
  });

  it.each(["../secret", "/etc/passwd", "src\\secret.js", "C:/secret.js", "src//file.js", "src/./file.js"])(
    "rejects unsafe path %s", (path) => {
      expect(validateSandboxFiles([{ path, content: "x" }]).ok).toBe(false);
    },
  );

  it("rejects duplicate paths", () => {
    expect(validateSandboxFiles([
      { path: "index.js", content: "a" },
      { path: "index.js", content: "b" },
    ])).toEqual({ ok: false, reason: "unsafe_path_or_file_size" });
  });

  it("enforces individual and aggregate byte limits", () => {
    expect(validateSandboxFiles([{ path: "large.js", content: "x".repeat(SANDBOX_RUNNER_CONFIG.maxFileBytes + 1) }]).ok).toBe(false);
    const files = Array.from({ length: 5 }, (_, i) => ({ path: "f" + i + ".js", content: "x".repeat(60_000) }));
    expect(validateSandboxFiles(files)).toEqual({ ok: false, reason: "total_size" });
  });

  it("rejects too many files", () => {
    const files = Array.from({ length: SANDBOX_RUNNER_CONFIG.maxFiles + 1 }, (_, i) => ({ path: "f" + i + ".txt", content: "x" }));
    expect(validateSandboxFiles(files)).toEqual({ ok: false, reason: "file_count" });
  });
});
