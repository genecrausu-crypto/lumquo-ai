import { describe, expect, it } from "vitest";
import { buildProjectTaskWorkPacket } from "./project-task-work-packet";

describe("project task work packet", () => {
  const base = {
    project: {
      id: "project-1",
      title: "Game project",
      description: "Build a small game.",
      metadata: {
        style_guide: "Bright low-poly",
        target_platform: "Roblox",
        execution_mode: "approval_checkpoints",
        private_key: "must-not-be-included",
      },
    },
    task: {
      id: "task-1",
      title: "Create a lobby",
      description: "Create the first playable lobby.",
      status: "claimed",
      assigned_to: "chatgpt",
      priority: 4,
      input: {
        acceptance: ["Spawn point", "Welcome sign"],
        api_key: "secret-value",
        supabase_service_role_key: "service-role-secret",
      },
      lease_expires_at: "2026-12-28T01:00:00.000Z",
    },
    requirements: [{
      title: "Accessible spawn",
      description: "Spawn must be easy to locate.",
      category: "functional",
      priority: "must",
      status: "accepted",
      acceptance_criteria: ["Visible from entry"],
    }],
    decisions: [{
      title: "Art direction",
      decision: "Use a bright low-poly style.",
      rationale: "Consistent with the brief.",
      alternatives: ["Realistic"],
      created_at: "2026-12-27T20:00:00.000Z",
    }],
    prerequisites: [{ task_id: "task-1", depends_on_task_id: "task-0" }],
    downstream: [{ task_id: "task-2", depends_on_task_id: "task-1" }],
    relatedTasks: [
      { id: "task-0", title: "Create scaffold", status: "completed" },
      { id: "task-2", title: "Add gameplay", status: "queued" },
    ],
    artifacts: [{
      name: "Lobby reference",
      kind: "image",
      media_type: "image/png",
      version: 2,
      checksum: "sha256:abc",
      created_by: "human",
      storage_path: "private/user/file.png",
      external_url: "https://private.example/signed",
      created_at: "2026-12-27T21:00:00.000Z",
    }],
    currentFiles: [{ path: "src/lobby.lua", version: 3, created_at: "2026-12-27T21:00:00.000Z" }],
  } as const;

  it("packages the brief, requirements, decisions and dependency state", () => {
    const packet = buildProjectTaskWorkPacket(base);
    expect(packet.project.memory.target_platform).toBe("Roblox");
    expect(packet.task.input).toEqual({
      acceptance: ["Spawn point", "Welcome sign"],
      api_key: "[redacted]",
      supabase_service_role_key: "[redacted]",
    });
    expect(packet.requirements[0]?.acceptance_criteria).toEqual(["Visible from entry"]);
    expect(packet.decisions[0]?.decision).toBe("Use a bright low-poly style.");
    expect(packet.dependencies.prerequisites[0]).toEqual({
      task_id: "task-0", title: "Create scaffold", status: "completed",
    });
    expect(packet.dependencies.downstream[0]?.status).toBe("queued");
    expect(packet.current_project_files[0]?.path).toBe("src/lobby.lua");
  });

  it("omits unapproved metadata and private artifact locators", () => {
    const packet = buildProjectTaskWorkPacket(base);
    expect(packet.project.memory).not.toHaveProperty("private_key");
    expect(packet.task.input).not.toHaveProperty("password");
    expect(packet.related_artifacts[0]).not.toHaveProperty("storage_path");
    expect(packet.related_artifacts[0]).not.toHaveProperty("external_url");
  });

  it("bounds returned collections and oversized task input", () => {
    const packet = buildProjectTaskWorkPacket({
      ...base,
      task: { ...base.task, input: { prompt: "x".repeat(14000) } },
      requirements: Array.from({ length: 40 }, (_, index) => ({ title: `Requirement ${index}` })),
      decisions: Array.from({ length: 30 }, (_, index) => ({ title: `Decision ${index}` })),
      artifacts: Array.from({ length: 40 }, (_, index) => ({ name: `Artifact ${index}` })),
      currentFiles: Array.from({ length: 60 }, (_, index) => ({ path: `file-${index}.ts` })),
    });
    expect(packet.task.input).toMatchObject({ prompt: expect.any(String) });
    expect((packet.task.input as { prompt: string }).prompt).toHaveLength(4000);
    expect(packet.requirements).toHaveLength(30);
    expect(packet.decisions).toHaveLength(20);
    expect(packet.related_artifacts).toHaveLength(30);
    expect(packet.current_project_files).toHaveLength(50);
  });
});
