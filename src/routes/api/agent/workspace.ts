import { createFileRoute } from "@tanstack/react-router";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import { createRobloxProjectScaffold } from "@/lib/roblox-project-scaffold";
import { buildProjectOrchestrationPreview } from "@/lib/project-orchestrator";
import { summarizeProjectExecutionSession } from "@/lib/project-execution-session-status";

type AuthenticatedClient = {
  supabase: SupabaseClient<Database>;
  userId: string;
};

async function getAuthenticatedClient(request: Request): Promise<AuthenticatedClient | Response> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!url || !key || !token || token.split(".").length !== 3)
    return Response.json({ error: "Please sign in again." }, { status: 401 });

  const supabase = createClient<Database>(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getClaims(token);
  const userId = data?.claims?.sub;
  if (error || typeof userId !== "string")
    return Response.json({ error: "Please sign in again." }, { status: 401 });

  return { supabase, userId };
}

function schemaUnavailable(error: { code?: string } | null) {
  return error?.code === "PGRST205" || error?.code === "PGRST204" || error?.code === "42P01" || error?.code === "42703";
}

const PROJECT_ARTIFACT_BUCKET = "agent-project-artifacts";

const createProjectSchema = z.object({
  action: z.literal("create_project"),
  title: z.string().trim().min(1).max(160),
  description: z.string().max(8000).default(""),
  confirmed: z.literal(true),
});

const projectMemorySchema = z.object({
  style_guide: z.string().max(8000).default(""),
  target_platform: z.string().max(200).default(""),
  success_criteria: z.string().max(4000).default(""),
  constraints: z.string().max(4000).default(""),
  blueprint_id: z.enum(["youtube_short", "game_project", "website_app", "general_project"]).default("youtube_short"),
  short_script: z.string().max(12000).default(""),
  short_visual_style: z.enum(["storybook-3d", "illustrated", "paper", "clay", "motion"]).default("illustrated"),
  execution_mode: z.enum(["autonomous", "test_checkpoints", "approval_checkpoints"]).default("approval_checkpoints"),
});

const updateProjectSchema = z.object({
  action: z.literal("update_project"),
  project_id: z.string().uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(8000).default(""),
  status: z.enum(["active", "archived"]).optional(),
  metadata: projectMemorySchema,
  confirmed: z.literal(true),
});

const addArtifactSchema = z.object({
  action: z.literal("add_artifact"),
  project_id: z.string().uuid(),
  task_id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(240),
  kind: z.enum(["source", "document", "image", "video", "audio", "build", "other"]).default("other"),
  media_type: z.string().max(160).optional(),
  external_url: z.string().trim().url().max(2000).optional(),
  storage_path: z.string().trim().min(3).max(1000).optional(),
  size_bytes: z.number().int().positive().max(10 * 1024 * 1024).optional(),
  checksum: z.string().max(200).optional(),
  confirmed: z.literal(true),
}).superRefine((value, context) => {
  const hasExternalUrl = value.external_url !== undefined;
  const hasStoragePath = value.storage_path !== undefined;
  if (hasExternalUrl === hasStoragePath) {
    context.addIssue({
      code: "custom",
      path: ["external_url"],
      message: "Add exactly one HTTPS link or private uploaded file.",
    });
  }
  if (hasStoragePath) {
    if (value.size_bytes === undefined || !value.media_type) {
      context.addIssue({
        code: "custom",
        path: ["size_bytes"],
        message: "Private uploads must include their verified size and media type.",
      });
    }
    if (!["source", "document", "build"].includes(value.kind)) {
      context.addIssue({
        code: "custom",
        path: ["kind"],
        message: "Private project uploads must be source files, documents or ZIP builds.",
      });
    }
  } else if (value.size_bytes !== undefined) {
    context.addIssue({
      code: "custom",
      path: ["size_bytes"],
      message: "External links cannot include an upload size.",
    });
  }
});

const createTaskSchema = z.object({
  action: z.literal("create_task"),
  project_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(12000).default(""),
  assigned_to: z.enum(["lumquo", "chatgpt", "browser", "coding", "design", "research", "qa", "human"]),
  priority: z.number().int().min(0).max(5).default(3),
  output_mode: z.enum(["text", "code"]).default("text"),
  specialist_role: z.enum([
    "planner", "writer", "researcher", "designer", "illustrator", "architect",
    "coder", "audio_producer", "video_editor", "integrator", "qa", "publisher", "builder",
  ]).optional(),
  confirmed: z.literal(true),
});

const blueprintPlanTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(12000),
  assigned_to: z.enum(["lumquo", "chatgpt", "human"]),
  priority: z.number().int().min(0).max(5),
  output_mode: z.enum(["text", "code"]),
  specialist_role: z.enum([
    "planner", "writer", "researcher", "designer", "illustrator", "architect",
    "coder", "audio_producer", "video_editor", "integrator", "qa", "publisher", "builder",
  ]),
  depends_on: z.array(z.number().int().min(0).max(29)).max(30),
});

const createBlueprintPlanSchema = z.object({
  action: z.literal("create_blueprint_plan"),
  project_id: z.string().uuid(),
  tasks: z.array(blueprintPlanTaskSchema).min(1).max(30),
  confirmed: z.literal(true),
}).superRefine((value, context) => {
  value.tasks.forEach((task, index) => {
    const seen = new Set<number>();
    for (const dependencyIndex of task.depends_on) {
      if (dependencyIndex >= index) {
        context.addIssue({
          code: "custom",
          path: ["tasks", index, "depends_on"],
          message: "Blueprint dependencies must point to an earlier task.",
        });
      }
      if (seen.has(dependencyIndex)) {
        context.addIssue({
          code: "custom",
          path: ["tasks", index, "depends_on"],
          message: "A blueprint task cannot repeat the same dependency.",
        });
      }
      seen.add(dependencyIndex);
    }
  });
});

const restoreProjectFileSchema = z.object({
  action: z.literal("restore_project_file"),
  file_id: z.string().uuid(),
  confirmed: z.literal(true),
});

const addDependencySchema = z.object({
  action: z.literal("add_dependency"),
  task_id: z.string().uuid(),
  depends_on_task_id: z.string().uuid(),
  confirmed: z.literal(true),
});

const reviewTaskSchema = z.object({
  action: z.literal("review_task"),
  task_id: z.string().uuid(),
  decision: z.enum(["accept", "rework"]),
  confirmed: z.literal(true),
});

const startExecutionSessionSchema = z.object({
  action: z.literal("start_execution_session"),
  project_id: z.string().uuid(),
  checkpoint: z.enum(["routine", "milestone"]).default("routine"),
  confirmed: z.literal(true),
});

const resumeExecutionSessionSchema = z.object({
  action: z.literal("resume_execution_session"),
  session_id: z.string().uuid(),
  test_passed: z.boolean().default(false),
  checkpoint_summary: z.string().trim().min(8).max(2000),
  confirmed: z.literal(true),
});

const cancelExecutionSessionSchema = z.object({
  action: z.literal("cancel_execution_session"),
  session_id: z.string().uuid(),
  confirmed: z.literal(true),
});

const getExecutionSessionStatusSchema = z.object({
  action: z.literal("get_execution_session_status"),
  session_id: z.string().uuid(),
});


const createRequirementSchema = z.object({
  action: z.literal("create_requirement"),
  project_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(6000).default(""),
  category: z.enum(["functional", "non_functional", "technical", "design", "security", "accessibility", "performance", "content", "constraint"]),
  priority: z.enum(["must", "should", "could", "wont"]).default("should"),
  acceptance_criteria: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  confirmed: z.literal(true),
});

const updateRequirementSchema = z.object({
  action: z.literal("update_requirement"),
  requirement_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(6000).optional(),
  category: z.enum(["functional", "non_functional", "technical", "design", "security", "accessibility", "performance", "content", "constraint"]).optional(),
  priority: z.enum(["must", "should", "could", "wont"]).optional(),
  status: z.enum(["proposed", "accepted", "in_progress", "satisfied", "rejected", "deferred"]).optional(),
  acceptance_criteria: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
  confirmed: z.literal(true),
}).refine((value) => [
  value.title, value.description, value.category, value.priority, value.status, value.acceptance_criteria,
].some((item) => item !== undefined), "Provide at least one requirement field to update.");

const addDecisionSchema = z.object({
  action: z.literal("add_decision"),
  project_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  decision: z.string().trim().min(1).max(6000),
  rationale: z.string().max(6000).default(""),
  alternatives: z.array(z.string().trim().min(1).max(500)).max(12).default([]),
  supersedes_id: z.string().uuid().optional(),
  confirmed: z.literal(true),
});

const createRobloxStarterSchema = z.object({
  action: z.literal("create_roblox_starter"),
  title: z.string().trim().min(1).max(160),
  confirmed: z.literal(true),
});

const actionSchema = z.discriminatedUnion("action", [
  createProjectSchema,
  createRobloxStarterSchema,
  updateProjectSchema,
  addArtifactSchema,
  restoreProjectFileSchema,
  createTaskSchema,
  createBlueprintPlanSchema,
  addDependencySchema,
  reviewTaskSchema,
  startExecutionSessionSchema,
  resumeExecutionSessionSchema,
  cancelExecutionSessionSchema,
  getExecutionSessionStatusSchema,
  createRequirementSchema,
  updateRequirementSchema,
  addDecisionSchema,
]);

export const Route = createFileRoute("/api/agent/workspace")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await getAuthenticatedClient(request);
        if (auth instanceof Response) return auth;

        const [projectsResult, tasksResult, filesResult, artifactsResult, dependenciesResult, eventsResult, projectHistoryResult, requirementsResult, decisionsResult, executionSessionsResult, executionSessionEventsResult] = await Promise.all([
          auth.supabase.from("agent_projects")
            .select("id,title,description,status,metadata,created_at,updated_at")
            .order("updated_at", { ascending: false }).limit(50),
          auth.supabase.from("agent_tasks")
            .select("id,project_id,title,description,status,assigned_to,priority,input,output,lease_owner,lease_expires_at,created_at,updated_at")
            .order("priority", { ascending: false }).order("created_at", { ascending: false }).limit(100),
          auth.supabase.from("agent_project_files")
            .select("id,project_id,task_id,path,content,version,is_current,created_at")
            .order("path").order("version", { ascending: false }).limit(80),
          auth.supabase.from("agent_artifacts")
            .select("id,project_id,task_id,name,kind,media_type,external_url,storage_path,version,checksum,created_by,metadata,created_at")
            .order("created_at", { ascending: false }).limit(100),
          auth.supabase.from("agent_task_dependencies")
            .select("project_id,task_id,depends_on_task_id,created_at")
            .order("created_at").limit(200),
          auth.supabase.from("agent_task_events")
            .select("id,project_id,task_id,actor,event_type,payload,created_at")
            .order("created_at", { ascending: false }).limit(150),
          auth.supabase.from("agent_project_events")
            .select("id,project_id,user_id,actor,event_type,payload,created_at")
            .order("created_at", { ascending: false }).limit(150),
          auth.supabase.from("agent_project_requirements")
            .select("id,project_id,user_id,title,description,category,priority,status,acceptance_criteria,created_by,created_at,updated_at")
            .order("created_at", { ascending: false }).limit(200),
          auth.supabase.from("agent_project_decisions")
            .select("id,project_id,user_id,title,decision,rationale,alternatives,supersedes_id,created_by,created_at")
            .order("created_at", { ascending: false }).limit(200),
          auth.supabase.from("agent_execution_sessions")
            .select("id,project_id,status,execution_mode,checkpoint,plan_snapshot,planned_task_ids,current_wave,checkpoint_acknowledged_at,checkpoint_summary,created_at,updated_at,finished_at")
            .order("updated_at", { ascending: false }).limit(50),
          auth.supabase.from("agent_execution_session_events")
            .select("id,session_id,project_id,user_id,event_type,payload,created_at")
            .order("created_at", { ascending: false }).limit(150),
        ]);

        const requirementsSchemaMissing = schemaUnavailable(requirementsResult.error);
        const decisionsSchemaMissing = schemaUnavailable(decisionsResult.error);
        const executionSessionsSchemaMissing = schemaUnavailable(executionSessionsResult.error)
          || schemaUnavailable(executionSessionEventsResult.error);
        if (schemaUnavailable(projectsResult.error) || schemaUnavailable(tasksResult.error) || schemaUnavailable(filesResult.error) || schemaUnavailable(artifactsResult.error) || schemaUnavailable(dependenciesResult.error) || schemaUnavailable(eventsResult.error) || schemaUnavailable(projectHistoryResult.error)) {
          return Response.json(
            { error: "The shared workspace database migration has not been enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
        if (projectsResult.error || tasksResult.error || filesResult.error || artifactsResult.error || dependenciesResult.error || eventsResult.error || projectHistoryResult.error
          || (requirementsResult.error && !requirementsSchemaMissing)
          || (decisionsResult.error && !decisionsSchemaMissing)
          || (executionSessionsResult.error && !executionSessionsSchemaMissing)
          || (executionSessionEventsResult.error && !executionSessionsSchemaMissing)) {
          return Response.json({ error: "The shared workspace could not be loaded." }, { status: 500 });
        }

        const artifactRows = artifactsResult.data ?? [];
        const artifactBuckets = ["chat-uploads", PROJECT_ARTIFACT_BUCKET] as const;
        const signedArtifactEntries = await Promise.all(artifactBuckets.map(async (bucket) => {
          const paths = artifactRows.flatMap((artifact) => {
            const metadata = artifact.metadata && typeof artifact.metadata === "object" && !Array.isArray(artifact.metadata)
              ? artifact.metadata as Record<string, unknown>
              : {};
            const artifactBucket = metadata["storage_bucket"] === PROJECT_ARTIFACT_BUCKET
              ? PROJECT_ARTIFACT_BUCKET
              : "chat-uploads";
            return artifact.storage_path && artifactBucket === bucket ? [artifact.storage_path] : [];
          });
          if (!paths.length) return [];
          const { data } = await auth.supabase.storage.from(bucket).createSignedUrls(paths, 60 * 60);
          return (data ?? []).flatMap((item) =>
            item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : [],
          );
        }));
        const signedUrlByPath = new Map(signedArtifactEntries.flat());
        const safeArtifacts = artifactRows.map((artifact) => {
          const { storage_path, ...visible } = artifact;
          return {
            ...visible,
            signed_url: storage_path ? signedUrlByPath.get(storage_path) ?? null : null,
          };
        });

        return Response.json(
          { projects: projectsResult.data ?? [], tasks: tasksResult.data ?? [], files: filesResult.data ?? [], artifacts: safeArtifacts, dependencies: dependenciesResult.data ?? [], events: eventsResult.data ?? [], projectHistory: projectHistoryResult.data ?? [], requirements: requirementsSchemaMissing ? [] : requirementsResult.data ?? [], decisions: decisionsSchemaMissing ? [] : decisionsResult.data ?? [], requirementsReady: !requirementsSchemaMissing && !decisionsSchemaMissing, executionSessions: executionSessionsSchemaMissing ? [] : executionSessionsResult.data ?? [], executionSessionEvents: executionSessionsSchemaMissing ? [] : executionSessionEventsResult.data ?? [], executionSessionsReady: !executionSessionsSchemaMissing },
          { headers: { "Cache-Control": "private, no-store" } },
        );
      },

      POST: async ({ request }) => {
        const auth = await getAuthenticatedClient(request);
        if (auth instanceof Response) return auth;

        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return Response.json({ error: "Invalid request body." }, { status: 400 });
        }
        const parsed = actionSchema.safeParse(raw);
        if (!parsed.success) {
          return Response.json({ error: "The workspace action is invalid or missing explicit confirmation." }, { status: 400 });
        }

        const action = parsed.data;
        if (action.action === "get_execution_session_status") {
          const { data: session, error: sessionError } = await auth.supabase.from("agent_execution_sessions")
            .select("id,project_id,user_id,status,checkpoint,planned_task_ids,current_wave")
            .eq("id", action.session_id)
            .eq("user_id", auth.userId)
            .maybeSingle();
          if (schemaUnavailable(sessionError))
            return Response.json({ error: "Execution sessions are not available on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (sessionError) return Response.json({ error: "The execution session could not be loaded." }, { status: 500 });
          if (!session) return Response.json({ error: "That execution session was not found in your account." }, { status: 404 });

          const plannedTaskIds = Array.isArray(session.planned_task_ids)
            ? session.planned_task_ids.filter((id): id is string => typeof id === "string")
            : [];
          const currentWaveTaskIds = Array.isArray(session.current_wave)
            ? session.current_wave.filter((id): id is string => typeof id === "string")
            : [];
          const taskIds = [...new Set(plannedTaskIds.length ? plannedTaskIds : currentWaveTaskIds)].slice(0, 100);

          const [tasksResult, claimEventsResult] = taskIds.length
            ? await Promise.all([
                auth.supabase.from("agent_tasks")
                  .select("id,title,status,assigned_to,priority,lease_owner,lease_expires_at")
                  .eq("project_id", session.project_id)
                  .eq("user_id", auth.userId)
                  .in("id", taskIds)
                  .limit(100),
                auth.supabase.from("agent_task_events")
                  .select("task_id,actor,event_type,payload,created_at")
                  .eq("project_id", session.project_id)
                  .eq("user_id", auth.userId)
                  .eq("actor", "chatgpt")
                  .eq("event_type", "claimed")
                  .contains("payload", { execution_session_id: session.id })
                  .in("task_id", taskIds)
                  .order("created_at", { ascending: true })
                  .limit(300),
              ])
            : [
                { data: [], error: null },
                { data: [], error: null },
              ];
          if (schemaUnavailable(tasksResult.error) || schemaUnavailable(claimEventsResult.error))
            return Response.json({ error: "Execution-session task history is not available on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (tasksResult.error || claimEventsResult.error)
            return Response.json({ error: "Execution-session progress could not be calculated." }, { status: 500 });

          const progress = summarizeProjectExecutionSession({
            sessionId: session.id,
            sessionStatus: session.status,
            checkpoint: session.checkpoint,
            plannedTaskIds: taskIds,
            currentWaveTaskIds,
            tasks: tasksResult.data ?? [],
            claimEvents: claimEventsResult.data ?? [],
          });
          return Response.json(
            { executionSessionProgress: progress },
            { headers: { "Cache-Control": "private, no-store" } },
          );
        }

        if (action.action === "start_execution_session") {
          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("id,title,status,metadata").eq("id", action.project_id).maybeSingle();
          if (schemaUnavailable(projectError))
            return Response.json({ error: "Execution sessions are not available on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (projectError || !project) return Response.json({ error: "That project was not found." }, { status: 404 });
          if (project.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before starting a session." }, { status: 409 });

          const [taskResult, dependencyResult] = await Promise.all([
            auth.supabase.from("agent_tasks").select("id,title,status,assigned_to,priority")
              .eq("project_id", action.project_id)
              .order("priority", { ascending: false }).order("created_at", { ascending: true }).limit(100),
            auth.supabase.from("agent_task_dependencies").select("task_id,depends_on_task_id")
              .eq("project_id", action.project_id).limit(200),
          ]);
          if (schemaUnavailable(taskResult.error) || schemaUnavailable(dependencyResult.error))
            return Response.json({ error: "The project task graph is not available on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (taskResult.error || dependencyResult.error)
            return Response.json({ error: "The project task graph could not be loaded." }, { status: 500 });

          const safeTasks = (taskResult.data ?? []).map((task) => ({
            ...task,
            status: (["queued", "claimed", "in_progress", "blocked", "review", "completed", "cancelled"] as const)
              .includes(task.status as "queued" | "claimed" | "in_progress" | "blocked" | "review" | "completed" | "cancelled")
              ? task.status as "queued" | "claimed" | "in_progress" | "blocked" | "review" | "completed" | "cancelled"
              : "blocked" as const,
          }));
          if (safeTasks.length === 0)
            return Response.json({ error: "Add at least one task to the project before starting an execution session." }, { status: 409 });
          if (!safeTasks.some((task) => task.status !== "completed" && task.status !== "cancelled"))
            return Response.json({ error: "All project tasks are already complete or cancelled. Add new work before starting another session." }, { status: 409 });

          const metadata = project.metadata && typeof project.metadata === "object" && !Array.isArray(project.metadata)
            ? project.metadata as Record<string, unknown> : {};
          const preview = buildProjectOrchestrationPreview({
            mode: metadata["execution_mode"],
            checkpoint: action.checkpoint,
            tasks: safeTasks,
            dependencies: dependencyResult.data ?? [],
          });
          if (preview.cycleDetected || preview.invalidTaskIds.length > 0)
            return Response.json({ error: "The task graph contains a cycle or invalid tasks. Resolve those issues before starting a session." }, { status: 409 });

          const planSnapshot = {
            ...preview,
            plannedTaskIds: safeTasks.filter((task) => task.status !== "cancelled").map((task) => task.id),
          };
          const { data: session, error } = await auth.supabase.rpc("start_agent_execution_session", {
            p_project_id: action.project_id,
            p_checkpoint: action.checkpoint,
            p_plan_snapshot: planSnapshot,
            p_confirmed: true,
          });
          if (schemaUnavailable(error) || error?.code === "PGRST202")
            return Response.json({ error: "Execution sessions are not available on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !session)
            return Response.json({ error: "The execution session could not be started. An active session may already exist." }, { status: 409 });
          return Response.json({ session, preview }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "resume_execution_session") {
          const { data: session, error } = await auth.supabase.rpc("resume_agent_execution_session", {
            p_session_id: action.session_id,
            p_confirmed: true,
            p_test_passed: action.test_passed,
            p_checkpoint_summary: action.checkpoint_summary,
          });
          if (schemaUnavailable(error) || error?.code === "PGRST202")
            return Response.json({ error: "Execution sessions are not available on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !session)
            return Response.json({ error: "The session could not resume. Check its checkpoint acknowledgement and current state." }, { status: 409 });
          return Response.json({ session }, { headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "cancel_execution_session") {
          const { data: session, error } = await auth.supabase.rpc("cancel_agent_execution_session", {
            p_session_id: action.session_id,
            p_confirmed: true,
          });
          if (schemaUnavailable(error) || error?.code === "PGRST202")
            return Response.json({ error: "Execution sessions are not available on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !session)
            return Response.json({ error: "The session could not be cancelled; it may already be terminal or unavailable." }, { status: 409 });
          return Response.json({ session }, { headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "create_roblox_starter") {
          let scaffold: ReturnType<typeof createRobloxProjectScaffold>;
          try {
            scaffold = createRobloxProjectScaffold(action.title);
          } catch (error) {
            return Response.json({ error: error instanceof Error ? error.message : "The Roblox starter could not be generated." }, { status: 400 });
          }

          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .insert({
              user_id: auth.userId,
              title: scaffold.projectName,
              description: "Generated Roblox obby starter with a matching Blender scene plan.",
              metadata: { platform: "roblox", blueprint: "obby", scaffold_version: 1 },
            })
            .select("id,title,status,created_at").single();
          if (schemaUnavailable(projectError)) return Response.json({ error: "The shared workspace migration is not enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (projectError || !project) return Response.json({ error: "The Roblox project could not be created." }, { status: 500 });

          const { data: task, error: taskError } = await auth.supabase.from("agent_tasks")
            .insert({
              user_id: auth.userId,
              project_id: project.id,
              title: "Generate Roblox obby starter source",
              description: "Initial generated source package. Review in Roblox Studio before treating it as playable.",
              status: "completed",
              assigned_to: "human",
              input: { output_mode: "code", scaffold: "roblox-obby-v1" },
              output: { files: scaffold.files.map((file) => ({ path: file.path, content: file.content })) },
            })
            .select("id").single();
          if (taskError || !task) {
            await auth.supabase.from("agent_projects").delete().eq("id", project.id);
            return Response.json({ error: "The Roblox starter task could not be created. The empty project was rolled back." }, { status: 500 });
          }

          const fileRows = scaffold.files.map((file) => ({
            user_id: auth.userId,
            project_id: project.id,
            task_id: task.id,
            path: file.path,
            content: file.content,
            version: 1,
            is_current: true,
          }));
          const { error: filesError } = await auth.supabase.from("agent_project_files").insert(fileRows);
          if (filesError) {
            await auth.supabase.from("agent_projects").delete().eq("id", project.id);
            return Response.json({ error: "The Roblox source files could not be saved. The incomplete project was rolled back." }, { status: 500 });
          }

          await auth.supabase.from("agent_task_events").insert({
            user_id: auth.userId, project_id: project.id, task_id: task.id,
            actor: "human", event_type: "created",
            payload: { kind: "roblox_scaffold_created", file_count: scaffold.files.length, scaffold_version: 1 },
          });
          return Response.json({
            project,
            task_id: task.id,
            files: scaffold.files.map(({ path }) => path),
            note: "Source files are saved as version 1. Roblox Studio execution and play-testing are not connected.",
          }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "create_project") {
          const { data, error } = await auth.supabase.from("agent_projects")
            .insert({ user_id: auth.userId, title: action.title, description: action.description })
            .select("id,title,description,status,metadata,created_at,updated_at").single();
          if (schemaUnavailable(error)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !data) return Response.json({ error: "The project could not be created." }, { status: 500 });
          return Response.json({ project: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "update_project") {
          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("id,title,status,metadata").eq("id", action.project_id).maybeSingle();
          if (schemaUnavailable(projectError)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (projectError || !project) return Response.json({ error: "That project was not found in your workspace." }, { status: 404 });
          if (project.status === "archived" && action.status !== "active") {
            return Response.json({ error: "Archived projects are read-only. Restore the project before changing its details." }, { status: 409 });
          }

          const existingMetadata = project.metadata && typeof project.metadata === "object" && !Array.isArray(project.metadata)
            ? project.metadata as Record<string, unknown>
            : {};
          const { data, error } = await auth.supabase.from("agent_projects")
            .update({
              ...(action.title ? { title: action.title } : {}),
              description: action.description,
              ...(action.status ? { status: action.status } : {}),
              metadata: { ...existingMetadata, ...action.metadata },
              updated_at: new Date().toISOString(),
            })
            .eq("id", action.project_id)
            .select("id,title,description,status,metadata,created_at,updated_at").single();
          if (schemaUnavailable(error)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !data) return Response.json({ error: "Project memory could not be saved." }, { status: 500 });
          return Response.json({ project: data }, { headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "create_blueprint_plan") {
          const { data, error } = await auth.supabase.rpc("create_agent_blueprint_plan", {
            p_project_id: action.project_id,
            p_tasks: action.tasks,
          });
          if (schemaUnavailable(error) || error?.code === "PGRST202") {
            return Response.json({
              error: "Atomic blueprint creation is not available on this deployment yet.",
              code: "WORKSPACE_NOT_READY",
            }, { status: 503 });
          }
          if (error) {
            if (error.message.includes("ARCHIVED_PROJECT_READ_ONLY")) {
              return Response.json({ error: "Archived projects are read-only. Restore the project before creating a plan." }, { status: 409 });
            }
            if (error.message.includes("AGENT_PROJECT_NOT_FOUND")) {
              return Response.json({ error: "That project was not found in your workspace." }, { status: 404 });
            }
            return Response.json({ error: "The complete project plan could not be saved. No partial task graph was committed." }, { status: 400 });
          }
          return Response.json({ plan: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "create_task") {
          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("id,status").eq("id", action.project_id).maybeSingle();
          if (schemaUnavailable(projectError)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (projectError || !project) return Response.json({ error: "That project was not found in your workspace." }, { status: 404 });
          if (project.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before adding tasks." }, { status: 409 });

          const { data, error } = await auth.supabase.from("agent_tasks")
            .insert({
              user_id: auth.userId, project_id: action.project_id, title: action.title,
              description: action.description, assigned_to: action.assigned_to, priority: action.priority,
              input: {
                output_mode: action.output_mode,
                ...(action.specialist_role ? { specialist_role: action.specialist_role } : {}),
              },
            })
            .select("id,project_id,title,description,status,assigned_to,priority,created_at,updated_at").single();
          if (schemaUnavailable(error)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !data) return Response.json({ error: "The task could not be created." }, { status: 500 });

          await auth.supabase.from("agent_task_events").insert({
            user_id: auth.userId, project_id: action.project_id, task_id: data.id,
            actor: "human", event_type: "created", payload: { title: action.title, assigned_to: action.assigned_to },
          });
          return Response.json({ task: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "create_requirement") {
          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("id,status").eq("id", action.project_id).maybeSingle();
          if (schemaUnavailable(projectError)) return Response.json({ error: "The requirements migration is not enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (projectError || !project) return Response.json({ error: "That project was not found in your workspace." }, { status: 404 });
          if (project.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before adding requirements." }, { status: 409 });

          const { data, error } = await auth.supabase.from("agent_project_requirements")
            .insert({
              project_id: action.project_id,
              user_id: auth.userId,
              title: action.title,
              description: action.description,
              category: action.category,
              priority: action.priority,
              acceptance_criteria: action.acceptance_criteria,
              created_by: "human",
            })
            .select("id,project_id,user_id,title,description,category,priority,status,acceptance_criteria,created_by,created_at,updated_at")
            .single();
          if (schemaUnavailable(error)) return Response.json({ error: "The requirements migration is not enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !data) return Response.json({ error: "The requirement could not be saved." }, { status: 500 });
          return Response.json({ requirement: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "update_requirement") {
          const { data: requirement, error: requirementError } = await auth.supabase.from("agent_project_requirements")
            .select("id,project_id").eq("id", action.requirement_id).maybeSingle();
          if (schemaUnavailable(requirementError)) return Response.json({ error: "The requirements migration is not enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (requirementError || !requirement) return Response.json({ error: "That requirement could not be found." }, { status: 404 });
          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("status").eq("id", requirement.project_id).maybeSingle();
          if (projectError || !project) return Response.json({ error: "The project could not be found." }, { status: 404 });
          if (project.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before updating requirements." }, { status: 409 });

          const patch = {
            ...(action.title !== undefined ? { title: action.title } : {}),
            ...(action.description !== undefined ? { description: action.description } : {}),
            ...(action.category !== undefined ? { category: action.category } : {}),
            ...(action.priority !== undefined ? { priority: action.priority } : {}),
            ...(action.status !== undefined ? { status: action.status } : {}),
            ...(action.acceptance_criteria !== undefined ? { acceptance_criteria: action.acceptance_criteria } : {}),
          };
          const { data, error } = await auth.supabase.from("agent_project_requirements")
            .update(patch).eq("id", action.requirement_id)
            .select("id,project_id,user_id,title,description,category,priority,status,acceptance_criteria,created_by,created_at,updated_at")
            .single();
          if (schemaUnavailable(error)) return Response.json({ error: "The requirements migration is not enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !data) return Response.json({ error: "The requirement could not be updated." }, { status: 500 });
          return Response.json({ requirement: data }, { headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "add_decision") {
          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("id,status").eq("id", action.project_id).maybeSingle();
          if (schemaUnavailable(projectError)) return Response.json({ error: "The decisions migration is not enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (projectError || !project) return Response.json({ error: "That project was not found in your workspace." }, { status: 404 });
          if (project.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before adding decisions." }, { status: 409 });
          if (action.supersedes_id) {
            const { data: previous, error: previousError } = await auth.supabase.from("agent_project_decisions")
              .select("id").eq("id", action.supersedes_id).eq("project_id", action.project_id).maybeSingle();
            if (previousError || !previous) return Response.json({ error: "The decision being superseded must belong to this project." }, { status: 400 });
          }

          const { data, error } = await auth.supabase.from("agent_project_decisions")
            .insert({
              project_id: action.project_id,
              user_id: auth.userId,
              title: action.title,
              decision: action.decision,
              rationale: action.rationale,
              alternatives: action.alternatives,
              supersedes_id: action.supersedes_id ?? null,
              created_by: "human",
            })
            .select("id,project_id,user_id,title,decision,rationale,alternatives,supersedes_id,created_by,created_at")
            .single();
          if (schemaUnavailable(error)) return Response.json({ error: "The decisions migration is not enabled on this deployment yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (error || !data) return Response.json({ error: "The decision could not be saved." }, { status: 500 });
          return Response.json({ decision: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "add_artifact") {
          let parsedUrl: URL | null = null;
          if (action.external_url) {
            parsedUrl = new URL(action.external_url);
            if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
              return Response.json({ error: "Artifact links must use HTTPS and cannot embed login credentials." }, { status: 400 });
            }
          }
          if (action.storage_path) {
            const expectedPrefix = `${auth.userId}/${action.project_id}/`;
            if (!action.storage_path.startsWith(expectedPrefix)
              || action.storage_path.split("/").length !== 3
              || action.storage_path.includes("..")
              || action.storage_path.includes("\\")) {
              return Response.json({ error: "The private file path does not belong to this project." }, { status: 400 });
            }
          }

          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("id,status").eq("id", action.project_id).maybeSingle();
          if (schemaUnavailable(projectError)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (projectError || !project) return Response.json({ error: "That project was not found in your workspace." }, { status: 404 });
          if (project.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before adding artifacts." }, { status: 409 });

          if (action.task_id) {
            const { data: task, error: taskError } = await auth.supabase.from("agent_tasks")
              .select("id,project_id").eq("id", action.task_id).maybeSingle();
            if (schemaUnavailable(taskError)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
            if (taskError || !task || task.project_id !== action.project_id)
              return Response.json({ error: "The selected task must belong to this project." }, { status: 400 });
          }

          if (action.storage_path) {
            const { data: signedFile, error: fileError } = await auth.supabase.storage
              .from(PROJECT_ARTIFACT_BUCKET)
              .createSignedUrl(action.storage_path, 60);
            if (fileError || !signedFile?.signedUrl) {
              return Response.json({ error: "The uploaded private file could not be verified. Upload it again." }, { status: 400 });
            }
          }

          // The unique database index is authoritative. If concurrent requests race
          // while choosing the next version, retry only on a version collision.
          for (let attempt = 0; attempt < 5; attempt += 1) {
            const { data: versions, error: versionsError } = await auth.supabase.from("agent_artifacts")
              .select("version").eq("project_id", action.project_id).eq("name", action.name)
              .order("version", { ascending: false }).limit(1);
            if (versionsError) return Response.json({ error: "The current artifact version could not be checked." }, { status: 500 });
            const nextVersion = (versions?.[0]?.version ?? 0) + 1;

            const { data, error } = await auth.supabase.from("agent_artifacts")
              .insert({
                project_id: action.project_id,
                task_id: action.task_id ?? null,
                user_id: auth.userId,
                name: action.name,
                kind: action.kind,
                media_type: action.media_type || null,
                external_url: parsedUrl?.toString() ?? null,
                storage_path: action.storage_path ?? null,
                version: nextVersion,
                checksum: action.checksum || null,
                created_by: "human",
                metadata: action.storage_path
                  ? { storage_bucket: PROJECT_ARTIFACT_BUCKET, upload_size_bytes: action.size_bytes }
                  : {},
              })
              .select("id,project_id,task_id,name,kind,media_type,external_url,version,checksum,created_by,metadata,created_at")
              .single();

            if (!error && data) {
              return Response.json({ artifact: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
            }
            if (error?.code === "23505" && attempt < 4) continue;
            if (schemaUnavailable(error)) return Response.json({ error: "The artifact table is not enabled on this deployment.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
            if (error?.code === "23505") {
              return Response.json({ error: "Another artifact version was saved at the same time. Please retry." }, { status: 409 });
            }
            return Response.json({ error: "The artifact reference could not be saved." }, { status: 500 });
          }

          return Response.json({ error: "The artifact version could not be saved after repeated conflicts." }, { status: 409 });
        }

        if (action.action === "restore_project_file") {
          const { data: sourceFile, error: sourceFileError } = await auth.supabase.from("agent_project_files")
            .select("project_id").eq("id", action.file_id).maybeSingle();
          if (schemaUnavailable(sourceFileError)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (sourceFileError || !sourceFile) return Response.json({ error: "That project file revision could not be found." }, { status: 404 });
          const { data: fileProject, error: fileProjectError } = await auth.supabase.from("agent_projects")
            .select("status").eq("id", sourceFile.project_id).maybeSingle();
          if (fileProjectError || !fileProject) return Response.json({ error: "The project could not be found." }, { status: 404 });
          if (fileProject.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before restoring files." }, { status: 409 });
          const { data, error } = await auth.supabase.rpc("restore_agent_project_file", {
            p_file_id: action.file_id,
          });
          if (schemaUnavailable(error) || error?.code === "PGRST202") {
            return Response.json({
              error: "Project file revision restore is not available on this deployment yet.",
              code: "WORKSPACE_NOT_READY",
            }, { status: 503 });
          }
          if (error || !data) {
            return Response.json({ error: "That project file revision could not be restored." }, { status: 404 });
          }
          return Response.json({ file: data }, { headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "add_dependency") {
          const { data: tasks, error: tasksError } = await auth.supabase.from("agent_tasks")
            .select("id,project_id").in("id", [action.task_id, action.depends_on_task_id]);
          if (schemaUnavailable(tasksError)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
          if (tasksError || !tasks || tasks.length !== 2)
            return Response.json({ error: "Both tasks must belong to your workspace." }, { status: 404 });
          const task = tasks.find((item) => item.id === action.task_id);
          const dependency = tasks.find((item) => item.id === action.depends_on_task_id);
          if (!task || !dependency || task.project_id !== dependency.project_id)
            return Response.json({ error: "Dependencies must be between tasks in the same project." }, { status: 400 });
          const { data: project, error: projectError } = await auth.supabase.from("agent_projects")
            .select("status").eq("id", task.project_id).maybeSingle();
          if (projectError || !project) return Response.json({ error: "The project could not be found." }, { status: 404 });
          if (project.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before changing dependencies." }, { status: 409 });

          const { error } = await auth.supabase.from("agent_task_dependencies").insert({
            user_id: auth.userId, project_id: task.project_id,
            task_id: action.task_id, depends_on_task_id: action.depends_on_task_id,
          });
          if (error?.code === "23505") return Response.json({ error: "That dependency already exists." }, { status: 409 });
          if (error) return Response.json({ error: error.message.includes("cycle") ? "That dependency would create a cycle." : "The dependency could not be saved." }, { status: 400 });
          await auth.supabase.from("agent_task_events").insert({
            user_id: auth.userId, project_id: task.project_id, task_id: action.task_id,
            actor: "human", event_type: "dependency_added", payload: { depends_on_task_id: action.depends_on_task_id },
          });
          return Response.json({ success: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        const { data: taskForReview, error: taskLookupError } = await auth.supabase.from("agent_tasks")
          .select("id,project_id,input,assigned_to").eq("id", action.task_id).eq("status", "review").maybeSingle();
        if (schemaUnavailable(taskLookupError)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
        if (taskLookupError || !taskForReview)
          return Response.json({ error: "That task is no longer waiting for review." }, { status: 409 });
        const { data: reviewProject, error: reviewProjectError } = await auth.supabase.from("agent_projects")
          .select("status").eq("id", taskForReview.project_id).maybeSingle();
        if (reviewProjectError || !reviewProject) return Response.json({ error: "The project could not be found." }, { status: 404 });
        if (reviewProject.status !== "active") return Response.json({ error: "Archived projects are read-only. Restore the project before reviewing tasks." }, { status: 409 });

        if (action.decision === "accept"
            && taskForReview.input && typeof taskForReview.input === "object" && !Array.isArray(taskForReview.input)
            && taskForReview.input["output_mode"] === "code") {
          const { data: accepted, error: acceptError } = await auth.supabase.rpc("accept_agent_code_task", { p_task_id: action.task_id });
          if (acceptError || !accepted)
            return Response.json({ error: "The code files could not be accepted. Check the proposal and try again." }, { status: 409 });
          const { data: updatedTask, error: updatedTaskError } = await auth.supabase.from("agent_tasks")
            .select("id,project_id,title,status,assigned_to,output,updated_at")
            .eq("id", action.task_id).maybeSingle();
          if (updatedTaskError || !updatedTask)
            return Response.json({ error: "The files were accepted, but the task summary could not be refreshed." }, { status: 500 });
          return Response.json({ task: updatedTask, accepted }, { headers: { "Cache-Control": "no-store" } });
        }

        const nextStatus = action.decision === "accept" ? "completed" : "queued";
        const update = await auth.supabase.from("agent_tasks")
          .update({
            status: nextStatus,
            ...(action.decision === "rework" ? { assigned_to: taskForReview.assigned_to } : {}),
            lease_owner: null,
            lease_expires_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", action.task_id).eq("status", "review")
          .select("id,project_id,title,status,assigned_to,output,updated_at").maybeSingle();
        if (schemaUnavailable(update.error)) return Response.json({ error: "The shared workspace database migration is not enabled yet.", code: "WORKSPACE_NOT_READY" }, { status: 503 });
        if (update.error || !update.data) return Response.json({ error: "That task is no longer waiting for review." }, { status: 409 });
        await auth.supabase.from("agent_task_events").insert({
          user_id: auth.userId, project_id: update.data.project_id, task_id: update.data.id,
          actor: "human", event_type: "reviewed", payload: { decision: action.decision, requeued_to: action.decision === "rework" ? taskForReview.assigned_to : null },
        });
        return Response.json({ task: update.data }, { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
