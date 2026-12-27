import { describe, expect, it } from "vitest";
import {
  buildProjectTaskFileRead,
  isSafeProjectFileReadPath,
  redactProjectSourceContent,
} from "./project-task-file-read";

describe("session project file reads", () => {
  it("rejects traversal and credential-oriented paths", () => {
    for (const path of ["", "../secrets.txt", "src/../../.env", ".env.local", "certs/service.pem", "private/credentials.json", "src\\config.ts"]) {
      expect(isSafeProjectFileReadPath(path)).toBe(false);
    }
    expect(isSafeProjectFileReadPath("src/game/server.lua")).toBe(true);
    expect(isSafeProjectFileReadPath("README.md")).toBe(true);
  });

  it("redacts common inline credentials and private keys without changing line count", () => {
    const source = [
      'const api_key = "super-secret-value";',
      'Authorization: "Bearer abc.def.ghi"',
      "-----BEGIN PRIVATE KEY-----",
      "private-key-material",
      "-----END PRIVATE KEY-----",
      "const value = 1;",
    ].join("\n");
    const result = redactProjectSourceContent(source);
    expect(result.redactionsApplied).toBeGreaterThanOrEqual(3);
    expect(result.content).not.toContain("super-secret-value");
    expect(result.content).not.toContain("private-key-material");
    expect(result.content.split("\n")).toHaveLength(source.split("\n").length);
  });

  it("pages a bounded source window with stable source line numbers", () => {
    const source = Array.from({ length: 250 }, (_, index) => `line-${index + 1}`).join("\n");
    const first = buildProjectTaskFileRead({
      path: "src/game.lua", version: 4, content: source, startLine: 1, maxLines: 100,
    });
    const second = buildProjectTaskFileRead({
      path: "src/game.lua", version: 4, content: source, startLine: 101, maxLines: 100,
    });
    expect(first.start_line).toBe(1);
    expect(first.end_line).toBe(100);
    expect(first.next_start_line).toBe(101);
    expect(first.content.split("\n")).toHaveLength(100);
    expect(second.start_line).toBe(101);
    expect(second.end_line).toBe(200);
    expect(second.next_start_line).toBe(201);
  });

  it("redacts unquoted bearer credentials and JWT-shaped tokens", () => {
    const source = [
      "Header value: Bearer abcdefghijklmnopqrstuvwxyz.abcdefghijklmnopqrstuv.abcdefghijklmnop",
      "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz123456",
      '"SUPABASE_SERVICE_ROLE_KEY": "service-role-secret-value"',
      "const session = 'eyJabcdefghijk.abcdefghijk.abcdefghijk';",
    ].join("\n");
    const result = redactProjectSourceContent(source);
    expect(result.redactionsApplied).toBe(4);
    expect(result.content).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(result.content).not.toContain("eyJabcdefghijk");
    expect(result.content).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
    expect(result.content).not.toContain("service-role-secret-value");
    expect(result.content).toContain("Bearer [REDACTED]");
    expect(result.content).toContain("OPENAI_API_KEY=[REDACTED]");
  });

  it("does not skip lines when a page reaches its character limit", () => {
    const source = Array.from({ length: 450 }, () => "x".repeat(500)).join("\\n");
    const result = buildProjectTaskFileRead({
      path: "src/large.ts", version: 1, content: source, maxLines: 450,
    });
    expect(result.end_line).toBe(79);
    expect(result.next_start_line).toBe(80);
    expect(result.line_truncated).toBe(false);
  });

  it("marks a single oversized source line as truncated", () => {
    const result = buildProjectTaskFileRead({
      path: "src/generated.ts", version: 1, content: "x".repeat(45000),
    });
    expect(result.content).toHaveLength(40000);
    expect(result.line_truncated).toBe(true);
    expect(result.end_line).toBe(1);
    expect(result.next_start_line).toBe(2);
  });

  it("caps line count and total response characters", () => {
    const hugeLines = Array.from({ length: 450 }, () => "x".repeat(500)).join("\n");
    const result = buildProjectTaskFileRead({
      path: "src/large.ts", version: 1, content: hugeLines, maxLines: 450,
    });
    expect(result.content.length).toBeLessThanOrEqual(40000);
    expect(result.end_line).toBeLessThan(400);
    expect(result.next_start_line).toBe((result.end_line ?? 0) + 1);
    expect(result.has_more).toBe(true);
  });
});
