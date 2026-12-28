import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { createMcpHandler, McpServer } from "npm:@modelcontextprotocol/server@^2.0.0";
import { pipeline } from "npm:@supabase/middleware@1";
import { withOAuthProtectedResource, withSupabase } from "npm:@supabase/server@^1.6.0";
import { z } from "npm:zod@^4.3.6";
import { buildProjectOrchestrationPreview } from "../../../src/lib/project-orchestrator.ts";
import { buildProjectTaskWorkPacket } from "../../../src/lib/project-task-work-packet.ts";
import { buildProjectTaskFileRead, isSafeProjectFileReadPath } from "../../../src/lib/project-task-file-read.ts";
import { buildSessionTaskInvocation } from "../../../src/lib/project-task-invocation.ts";
import { summarizeProjectExecutionSession } from "../../../src/lib/project-execution-session-status.ts";
import { reconcileProjectTaskResult } from "../../../src/lib/project-task-result-reconciliation.ts";

function jsonResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value,
  };
}


async function loadSessionTaskResultContext(
  supabase: any,
  sessionId: string,
  taskId: string,
) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    throw new Error("The connected Lumquo account could not be verified.");
  }

  const { data: session, error: sessionError } = await supabase
    .from("agent_execution_sessions")
    .select("id,project_id,status")
    .eq("id", sessionId)
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (sessionError || !session || session.status !== "running") {
    throw new Error("The execution session is not available for result reconciliation.");
  }

  const { data: task, error: taskError } = await supabase
    .from("agent_tasks")
    .select("id,project_id,user_id,input,status,assigned_to,lease_owner,lease_expires_at,execution_session_id")
    .eq("id", taskId)
    .eq("user_id", userData.user.id)
    .eq("execution_session_id", sessionId)
    .maybeSingle();
  if (
    taskError || !task || task.project_id !== session.project_id ||
    task.status !== "claimed" || task.assigned_to !== "chatgpt" ||
    task.lease_owner !== "chatgpt" ||
    !task.lease_expires_at ||
    Date.parse(task.lease_expires_at) <= Date.now()
  ) {
    throw new Error("The task does not have a current ChatGPT lease in this running session.");
  }

  const { data: currentFiles, error: filesError, count } = await supabase
    .from("agent_project_files")
    .select("path,version", { count: "exact" })
    .eq("project_id", task.project_id)
    .eq("user_id", userData.user.id)
    .eq("is_current", true)
    .order("path", { ascending: true })
    .limit(1000);
  if (filesError) {
    throw new Error("The current project-file manifest could not be loaded.");
  }

  return {
    task,
    currentFiles: currentFiles ?? [],
    manifestComplete: typeof count === "number" && count <= (currentFiles?.length ?? 0),
    authenticatedUserId: userData.user.id,
  };
}

function registerReadTool(
  server: McpServer,
  name: string,
  config: Record<string, unknown>,
  handler: (input: any) => Promise<unknown>,
) {
  server.registerTool(
    name,
    { ...config } as any,
    async (input: any) => jsonResult(await handler(input)),
  );
}

Deno.serve(
  pipeline(
    [withOAuthProtectedResource(), withSupabase({ auth: "user" })],
    async (req, { supabase }) => {
      const handler = createMcpHandler(() => {
        const server = new McpServer({ name: "lumquo", version: "1.2.0" });

        registerReadTool(server, "get_profile", {
          title: "Get Lumquo profile",
          description: "Return the Lumquo account represented by the authenticated connection. Does not accept a user ID or account selector.",
          inputSchema: z.object({}),
          outputSchema: z.object({
            id: z.string().min(1),
            name: z.string().optional(),
            email: z.string().email().optional(),
            nickname: z.string().optional(),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          _meta: { "openai/profile": true },
        }, async () => {
          const { data, error } = await supabase.auth.getUser();
          if (error || !data.user) throw new Error("The connected Lumquo account could not be verified.");
          const { data: profile } = await supabase.from("profiles")
            .select("display_name").eq("id", data.user.id).maybeSingle();
          const name = profile?.display_name || data.user.user_metadata?.full_name || data.user.user_metadata?.name;
          return {
            id: data.user.id,
            ...(typeof name === "string" && name.trim() ? { name: name.trim(), nickname: name.trim() } : {}),
            ...(typeof data.user.email === "string" ? { email: data.user.email } : {}),
          };
        });

        registerReadTool(server, "lumquo_list_chats", {
          title: "List Lumquo chats",
          description: "List recent chat threads belonging only to the authenticated Lumquo user. Optionally filter by words in the chat title.",
          inputSchema: z.object({
            search: z.string().trim().max(100).optional(),
            limit: z.number().int().min(1).max(50).default(20),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ search, limit }) => {
          let query = supabase.from("threads").select("id,title,created_at,updated_at")
            .order("updated_at", { ascending: false }).limit(limit);
          if (search) query = query.ilike("title", `%${search}%`);
          const { data, error } = await query;
          if (error) throw new Error("Lumquo chats could not be loaded.");
          return { chats: data ?? [], count: data?.length ?? 0 };
        });

        registerReadTool(server, "lumquo_get_chat_messages", {
          title: "Read a Lumquo chat",
          description: "Read messages from one of the authenticated user's Lumquo chat threads. The thread must belong to the connected account.",
          inputSchema: z.object({
            thread_id: z.string().uuid(),
            limit: z.number().int().min(1).max(50).default(30),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ thread_id, limit }) => {
            const { data: thread, error: threadError } = await supabase
              .from("threads")
              .select("id,title")
              .eq("id", thread_id)
              .maybeSingle();
          if (threadError || !thread) throw new Error("That chat was not found in the connected account.");
          const { data, error } = await supabase.from("messages")
            .select("id,role,parts,created_at").eq("thread_id", thread_id)
            .order("created_at", { ascending: true }).limit(limit);
          if (error) throw new Error("Chat messages could not be loaded.");
          return { thread, messages: data ?? [], count: data?.length ?? 0 };
        });

        registerReadTool(server, "lumquo_list_videos", {
          title: "List Lumquo videos",
          description: "List video projects belonging only to the authenticated Lumquo user. Returns project metadata, not private storage paths or access tokens.",
          inputSchema: z.object({ limit: z.number().int().min(1).max(50).default(20) }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ limit }) => {
          const { data, error } = await supabase.from("videos")
            .select("id,title,prompt,style,duration_seconds,status,created_at,updated_at,kind,scene_count,scenes_done")
            .order("created_at", { ascending: false }).limit(limit);
          if (error) throw new Error("Lumquo videos could not be loaded.");
          return { videos: data ?? [], count: data?.length ?? 0 };
        });

        registerReadTool(server, "lumquo_get_video_details", {
          title: "Get Lumquo video details",
          description: "Get the storyboard and scene-by-scene details for a video project belonging to the authenticated Lumquo account. Does not expose storage paths, job IDs, or access tokens.",
          inputSchema: z.object({ video_id: z.string().uuid() }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ video_id }) => {
          const { data, error } = await supabase.from("videos")
            .select("id,title,prompt,style,duration_seconds,status,created_at,updated_at,kind,scene_count,scenes_done,storyboard")
            .eq("id", video_id).maybeSingle();
          if (error || !data) throw new Error("That video project was not found in the connected account.");
          return { video: data };
        });


        registerReadTool(server, "lumquo_get_account_overview", {
          title: "Get Lumquo account overview",
          description: "Return a compact overview of the authenticated Lumquo account, including its current subscription summary and counts of chats and video projects. Does not expose billing identifiers, payment details, credentials, or data belonging to another user.",
          inputSchema: z.object({}),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async () => {
          const { data: userData, error: userError } = await supabase.auth.getUser();
          if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");

          const [profileResult, subscriptionResult, chatsResult, videosResult] = await Promise.all([
            supabase.from("profiles").select("display_name").eq("id", userData.user.id).maybeSingle(),
            supabase.from("subscriptions").select("plan,status,provider,current_period_end,updated_at")
              .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
            supabase.from("threads").select("id", { count: "exact", head: true }),
            supabase.from("videos").select("id", { count: "exact", head: true }),
          ]);

          if (chatsResult.error || videosResult.error) throw new Error("Lumquo account statistics could not be loaded.");
          const name = profileResult.data?.display_name || userData.user.user_metadata?.full_name || userData.user.user_metadata?.name;

          return {
            account: {
              ...(typeof name === "string" && name.trim() ? { name: name.trim() } : {}),
              ...(typeof userData.user.email === "string" ? { email: userData.user.email } : {}),
            },
            subscription: subscriptionResult.data ? {
              plan: subscriptionResult.data.plan,
              status: subscriptionResult.data.status,
              provider: subscriptionResult.data.provider,
              current_period_end: subscriptionResult.data.current_period_end,
            } : null,
            usage: {
              chat_count: chatsResult.count ?? 0,
              video_count: videosResult.count ?? 0,
            },
          };
        });


        server.registerTool(
          "lumquo_create_chat",
          {
            title: "Create a Lumquo chat",
            description: "Create an empty chat in the authenticated user's Lumquo account. IMPORTANT: Before calling this tool, ask the user to explicitly approve creating a chat with the exact proposed title. Do not treat a general request to build or enable this capability as approval to create a chat. Call only after explicit approval, with confirmed set to true. This action does not send a message or invoke an AI model.",
            inputSchema: z.object({
              title: z.string().trim().min(1).max(100).default("New chat"),
              confirmed: z.literal(true).describe("Must be true only after the user explicitly confirms creation of a chat with this exact title."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ title }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");
            const { data, error } = await supabase.from("threads")
              .insert({ user_id: userData.user.id, title })
              .select("id,title,created_at,updated_at")
              .single();
            if (error || !data) throw new Error("The Lumquo chat could not be created.");
            return jsonResult({ chat: data, message: "Empty chat created. No AI message was sent and no generation credits were used." });
          },
        );


        server.registerTool(
          "lumquo_add_message",
          {
            title: "Add a message to a Lumquo chat",
            description: "Save a user-authored text message in one of the authenticated user's Lumquo chats. This writes the message to chat history but does NOT invoke Lumquo's AI or generate an assistant reply. Before calling, show the exact message and target chat to the user and obtain explicit approval. Call only with confirmed true after approval.",
            inputSchema: z.object({
              thread_id: z.string().uuid(),
              text: z.string().trim().min(1).max(16000),
              confirmed: z.literal(true).describe("Must be true only after explicit user approval of this exact message in this chat."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ thread_id, text }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");
            const { data: thread, error: threadError } = await supabase.from("threads")
              .select("id,title").eq("id", thread_id).eq("user_id", userData.user.id).maybeSingle();
            if (threadError || !thread) throw new Error("That chat was not found in the connected Lumquo account.");
            const { data: message, error: messageError } = await supabase.from("messages")
              .insert({
                thread_id,
                user_id: userData.user.id,
                role: "user",
                parts: [{ type: "text", text }],
              })
              .select("id,thread_id,role,parts,created_at")
              .single();
            if (messageError || !message) throw new Error("The message could not be saved to Lumquo.");
            await supabase.from("threads").update({ updated_at: new Date().toISOString() })
              .eq("id", thread_id).eq("user_id", userData.user.id);
            return jsonResult({
              message: { id: message.id, thread_id: message.thread_id, role: message.role, parts: message.parts, created_at: message.created_at },
              ai_reply_generated: false,
              note: "The user message is saved in Lumquo chat history. Lumquo's AI response endpoint was not called."
            });
          },
        );


        server.registerTool(
          "lumquo_send_to_ai",
          {
            title: "Send a message to Lumquo AI",
            description: "Send one user-approved text prompt to Lumquo's existing AI chat endpoint and return its actual assistant response. This invokes an AI model and may consume the account's normal message allowance or generation usage. Before calling, show the exact prompt and target chat and obtain explicit approval for this specific generation. Do not treat general setup approval as generation approval. Call only with confirmed true. The existing Lumquo backend enforces sign-in, chat ownership, plan limits, safety checks, and model usage rules. Do not use this tool to bypass them.",
            inputSchema: z.object({
              thread_id: z.string().uuid(),
              text: z.string().trim().min(1).max(16000),
              confirmed: z.literal(true).describe("Must be true only after the user explicitly approves sending this exact prompt to Lumquo AI in this exact chat."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
          async ({ thread_id, text }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");
            const { data: thread, error: threadError } = await supabase.from("threads")
              .select("id,title").eq("id", thread_id).eq("user_id", userData.user.id).maybeSingle();
            if (threadError || !thread) throw new Error("That chat was not found in the connected Lumquo account.");

            const authorization = req.headers.get("authorization");
            if (!authorization?.startsWith("Bearer ")) throw new Error("The authenticated Lumquo session could not be forwarded securely.");

            const response = await fetch("https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app/api/chat", {
              method: "POST",
              headers: {
                "Authorization": authorization,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ threadId: thread_id, text, attachments: [], editPhoto: false }),
              signal: AbortSignal.timeout(120000),
            });

            if (!response.ok) {
              const body = await response.text();
              let detail = body.slice(0, 1000);
              try {
                const parsed = JSON.parse(body);
                if (typeof parsed.error === "string") detail = parsed.error;
              } catch { /* Keep the bounded response text. */ }
              throw new Error("Lumquo AI endpoint returned HTTP " + response.status + ": " + detail);
            }

            const raw = await response.text();
            let answer = "";
            let assistantMessageId: string | null = null;
            let completionPlan: string | null = response.headers.get("x-lumquo-plan");
            let streamError: string | null = null;
            for (const line of raw.split(/\r?\n/)) {
              if (!line.startsWith("data: ")) continue;
              try {
                const event = JSON.parse(line.slice(6));
                if (event?.type === "response.output_text.delta" && typeof event.delta === "string") answer += event.delta;
                if (event?.type === "vela.completed") {
                  assistantMessageId = typeof event.messageId === "string" ? event.messageId : null;
                  if (typeof event.plan === "string") completionPlan = event.plan;
                }
                if (event?.type === "vela.error" && typeof event.message === "string") streamError = event.message;
              } catch { /* Ignore non-JSON SSE lines. */ }
            }

            if (streamError)
              throw new Error(
                "Lumquo saved the user message, but AI generation failed: " + streamError,
              );
            if (!assistantMessageId || !answer.trim())
              throw new Error("Lumquo did not return a completed assistant response. Check the chat history before retrying to avoid duplicate messages.");

            return jsonResult({
              thread: { id: thread.id, title: thread.title },
              user_message_submitted: true,
              assistant_response: answer,
              assistant_message_id: assistantMessageId,
              plan: completionPlan,
              saved_to_chat_history: true,
              generation_completed: true,
            });
          },
        );


        server.registerTool(
          "lumquo_create_video",
          {
            title: "Create a Lumquo animated video",
            description: "Create and save a drawn animated video project in the authenticated user's Lumquo account. This is Lumquo's existing storyboard-based animation (not AI-generated realistic footage). Before calling, prepare the complete scene script (one narration sentence per line), show the exact script, selected visual style, scene count and duration to the user, and obtain explicit approval for that exact creation. This consumes one video from the account's normal daily video allowance, but does not call a paid AI video provider. Never call without confirmed true. Lumquo enforces account authentication, ownership, content restrictions, plan duration limits and daily allowance.",
            inputSchema: z.object({
              script: z.string().trim().min(1).max(12000).describe("Complete narration script, one scene per line. The user must have approved this exact script."),
              style: z.enum(["storybook-3d", "illustrated", "paper", "clay", "motion"]).default("storybook-3d"),
              confirmed: z.literal(true).describe("Must be true only after explicit user approval of the exact script and style."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
          async ({ script, style }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user)
              throw new Error("The connected Lumquo account could not be verified.");

            const authorization = req.headers.get("authorization");
            if (!authorization?.startsWith("Bearer "))
              throw new Error("The authenticated Lumquo session could not be forwarded securely.");

            const response = await fetch(
              "https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app/api/mcp/videos/create",
              {
                method: "POST",
                headers: {
                  Authorization: authorization,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ script, style, confirmed: true }),
                signal: AbortSignal.timeout(60000),
              },
            );

            const body = await response.text();
            let result: any;
            try { result = JSON.parse(body); }
            catch { throw new Error("Lumquo returned an unreadable video-creation response (HTTP " + response.status + ")."); }

            if (!response.ok)
              throw new Error(typeof result?.error === "string" ? result.error : "Lumquo could not create the video (HTTP " + response.status + ").");

            return jsonResult({
              ...result,
              message: "The animated video project was saved in Lumquo. No paid AI video provider was used.",
            });
          },
        );


        server.registerTool(
          "lumquo_generate_image",
          {
            title: "Generate an AI image in Lumquo",
            description: "Generate one original AI image and save it to the authenticated user's private Lumquo storage. This uses the configured image-generation provider and consumes one photo from the account's normal photo allowance. Before calling, show the exact image prompt and obtain explicit approval for that exact generation. Do not treat general setup approval as approval to generate an image. Call only with confirmed true. Lumquo enforces authentication, account ownership, image allowance and safety checks. The returned signed image URL expires after two hours.",
            inputSchema: z.object({
              prompt: z.string().trim().min(3).max(1600).describe("The exact image prompt approved by the user."),
              confirmed: z.literal(true).describe("Must be true only after explicit user approval of this exact image prompt."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
          async ({ prompt }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user)
              throw new Error("The connected Lumquo account could not be verified.");

            const authorization = req.headers.get("authorization");
            if (!authorization?.startsWith("Bearer "))
              throw new Error("The authenticated Lumquo session could not be forwarded securely.");

            const response = await fetch(
              "https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app/api/mcp/images/create",
              {
                method: "POST",
                headers: {
                  Authorization: authorization,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ prompt, confirmed: true }),
                signal: AbortSignal.timeout(180000),
              },
            );

            const body = await response.text();
            let result: any;
            try { result = JSON.parse(body); }
            catch { throw new Error("Lumquo returned an unreadable image-generation response (HTTP " + response.status + ")."); }

            if (!response.ok)
              throw new Error(typeof result?.error === "string" ? result.error : "Lumquo could not generate the image (HTTP " + response.status + ").");

            return jsonResult({
              ...result,
              message: "The image was generated and saved to the authenticated Lumquo account. The signed URL expires in two hours.",
            });
          },
        );


        // Shared project/task workspace. All reads and writes use the OAuth user's
        // Supabase session, so database RLS remains the tenant boundary.
        registerReadTool(server, "lumquo_list_projects", {
          title: "List shared Lumquo projects",
          description: "List projects in the connected user's shared Lumquo workspace. Returns only the authenticated user's projects.",
          inputSchema: z.object({ limit: z.number().int().min(1).max(50).default(20) }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ limit }) => {
          const { data, error } = await supabase.from("agent_projects")
            .select("id,title,description,status,created_at,updated_at")
            .order("updated_at", { ascending: false }).limit(limit);
          if (error) throw new Error("Shared Lumquo projects could not be loaded.");
          return { projects: data ?? [], count: data?.length ?? 0 };
        });

        server.registerTool(
          "lumquo_create_project",
          {
            title: "Create a shared Lumquo project",
            description: "Create a project workspace for Lumquo and connected AI collaborators. Before calling, show the exact project title and description and obtain the user's explicit approval. Call only with confirmed true.",
            inputSchema: z.object({
              title: z.string().trim().min(1).max(160),
              description: z.string().max(8000).default(""),
              confirmed: z.literal(true).describe("Must be true only after explicit approval of this project title and description."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ title, description }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");
            const { data, error } = await supabase.from("agent_projects")
              .insert({ user_id: userData.user.id, title, description })
              .select("id,title,description,status,created_at,updated_at").single();
            if (error || !data) throw new Error("The shared project could not be created.");
            return jsonResult({ project: data, message: "Shared project workspace created." });
          },
        );

        registerReadTool(server, "lumquo_list_tasks", {
          title: "List shared project tasks",
          description: "List tasks in the connected user's shared Lumquo workspace. Filter by project, status or assignee. Returns task inputs, outputs, lease state and progress metadata, but never storage credentials.",
          inputSchema: z.object({
            project_id: z.string().uuid().optional(),
            status: z.enum(["queued", "claimed", "in_progress", "blocked", "review", "completed", "cancelled"]).optional(),
            assigned_to: z.enum(["lumquo", "chatgpt", "browser", "coding", "design", "research", "qa", "human"]).optional(),
            limit: z.number().int().min(1).max(100).default(30),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ project_id, status, assigned_to, limit }) => {
          let query = supabase.from("agent_tasks")
            .select("id,project_id,title,description,status,assigned_to,priority,input,output,lease_owner,lease_expires_at,created_at,updated_at")
            .order("priority", { ascending: false }).order("created_at", { ascending: true }).limit(limit);
          if (project_id) query = query.eq("project_id", project_id);
          if (status) query = query.eq("status", status);
          if (assigned_to) query = query.eq("assigned_to", assigned_to);
          const { data, error } = await query;
          if (error) throw new Error("Shared project tasks could not be loaded.");
          return { tasks: data ?? [], count: data?.length ?? 0 };
        });

        server.registerTool(
          "lumquo_create_task",
          {
            title: "Create a shared project task",
            description: "Add a task to a shared Lumquo project and assign it to Lumquo, ChatGPT or a specialist role. Before calling, show the exact title, description, project, assignee and priority and obtain explicit approval. Call only with confirmed true. Creating a task does not itself run an AI model or incur provider charges.",
            inputSchema: z.object({
              project_id: z.string().uuid(),
              title: z.string().trim().min(1).max(200),
              description: z.string().max(12000).default(""),
              assigned_to: z.enum(["lumquo", "chatgpt", "browser", "coding", "design", "research", "qa", "human"]).default("lumquo"),
              priority: z.number().int().min(0).max(5).default(3),
              input: z.record(z.string(), z.unknown()).default({}),
              confirmed: z.literal(true).describe("Must be true only after explicit approval of this exact task."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ project_id, title, description, assigned_to, priority, input }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");
            const { data: project, error: projectError } = await supabase.from("agent_projects")
              .select("id").eq("id", project_id).maybeSingle();
            if (projectError || !project) throw new Error("That project was not found in the connected account.");
            const { data, error } = await supabase.from("agent_tasks")
              .insert({ user_id: userData.user.id, project_id, title, description, assigned_to, priority, input })
              .select("id,project_id,title,description,status,assigned_to,priority,input,created_at,updated_at").single();
            if (error || !data) throw new Error("The shared task could not be created.");
            await supabase.from("agent_task_events").insert({
              user_id: userData.user.id, project_id, task_id: data.id, actor: "chatgpt",
              event_type: "created", payload: { title, assigned_to },
            });
            return jsonResult({ task: data, message: "Task saved to the shared workspace. It has not been executed yet." });
          },
        );

        server.registerTool(
          "lumquo_add_task_dependency",
          {
            title: "Add a task dependency",
            description: "Make one task wait for another task in the same project. Show both task titles and obtain explicit user approval before calling. Call only with confirmed true.",
            inputSchema: z.object({
              task_id: z.string().uuid(),
              depends_on_task_id: z.string().uuid(),
              confirmed: z.literal(true),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ task_id, depends_on_task_id }) => {
            const { data: tasks, error: taskError } = await supabase.from("agent_tasks")
              .select("id,project_id,title").in("id", [task_id, depends_on_task_id]);
            if (taskError || !tasks || tasks.length !== 2) throw new Error("Both tasks must belong to the connected account.");
            const first = tasks.find((task: any) => task.id === task_id);
            const second = tasks.find((task: any) => task.id === depends_on_task_id);
            if (!first || !second || first.project_id !== second.project_id)
              throw new Error("Task dependencies must be within the same project.");
            const { data: userData } = await supabase.auth.getUser();
            if (!userData.user) throw new Error("The connected Lumquo account could not be verified.");
            const { error } = await supabase.from("agent_task_dependencies")
              .insert({ user_id: userData.user.id, project_id: first.project_id, task_id, depends_on_task_id });
            if (error) throw new Error("The task dependency could not be saved.");
            await supabase.from("agent_task_events").insert({
              user_id: userData.user.id, project_id: first.project_id, task_id, actor: "chatgpt",
              event_type: "dependency_added", payload: { depends_on_task_id },
            });
            return jsonResult({ dependency: { task_id, depends_on_task_id }, message: "Dependency saved." });
          },
        );

        registerReadTool(server, "lumquo_get_execution_plan", {
          title: "Preview the next project execution wave",
          description: "Read the saved execution mode, task statuses and dependencies for one project. Returns the next eligible task wave and which tasks are explicitly assigned to ChatGPT. This is a read-only preview: it never claims a task, invokes a model, starts a worker or writes data. Pass checkpoint=milestone when checking a major milestone gate.",
          inputSchema: z.object({
            project_id: z.string().uuid(),
            checkpoint: z.enum(["routine", "milestone"]).default("routine"),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ project_id, checkpoint }) => {
            const { data: project, error: projectError } = await supabase
              .from("agent_projects")
              .select("id,title,status,metadata")
              .eq("id", project_id)
              .maybeSingle();
          if (projectError || !project) throw new Error("That project was not found in the connected account.");
          if (project.status !== "active") throw new Error("Archived projects are read-only and cannot be orchestrated.");
          const [taskResult, dependencyResult] = await Promise.all([
            supabase.from("agent_tasks")
              .select("id,title,status,assigned_to,priority")
              .eq("project_id", project_id)
              .order("priority", { ascending: false }).order("created_at", { ascending: true }).limit(100),
            supabase.from("agent_task_dependencies")
              .select("task_id,depends_on_task_id")
              .eq("project_id", project_id).limit(200),
          ]);
          if (taskResult.error || dependencyResult.error)
            throw new Error("The project task graph could not be loaded.");
          const metadata = project.metadata && typeof project.metadata === "object" && !Array.isArray(project.metadata)
            ? project.metadata as Record<string, unknown>
            : {};
          const validStatuses = ["queued", "claimed", "in_progress", "blocked", "review", "completed", "cancelled"] as const;
          const safeTasks = (taskResult.data ?? []).map((task) => ({
            ...task,
            // Fail closed if a legacy or unexpected database status appears.
            status: validStatuses.includes(task.status as typeof validStatuses[number])
              ? task.status as typeof validStatuses[number]
              : "blocked" as const,
          }));
          const preview = buildProjectOrchestrationPreview({
            mode: metadata.execution_mode,
            checkpoint,
            tasks: safeTasks,
            dependencies: dependencyResult.data ?? [],
          });
          return {
            project: { id: project.id, title: project.title, status: project.status },
            ...preview,
            message: "Read-only execution preview. Claim a listed ChatGPT task separately only when the user has asked you to perform that work. Lumquo's paid worker remains disabled.",
          };
        });

        registerReadTool(server, "lumquo_get_execution_session", {
          title: "Get the latest project execution session",
          description: "Read the latest persisted execution session, append-only checkpoint history, whole-plan progress, current-wave state, and per-task retry budget for the authenticated user's project. Does not advance or execute work.",
          inputSchema: z.object({ project_id: z.string().uuid() }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ project_id }) => {
          const { data: userData, error: userError } = await supabase.auth.getUser();
          if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");

          const { data: session, error } = await supabase.from("agent_execution_sessions")
            .select("id,project_id,user_id,status,execution_mode,checkpoint,plan_snapshot,planned_task_ids,current_wave,checkpoint_acknowledged_at,checkpoint_summary,created_at,updated_at,finished_at")
            .eq("project_id", project_id)
            .eq("user_id", userData.user.id)
            .order("created_at", { ascending: false }).limit(1).maybeSingle();
          if (error) throw new Error("The project execution session could not be loaded.");
          if (!session) return { session: null, events: [], progress: null, message: "No execution session has been started for this project." };

          const currentWaveTaskIds = Array.isArray(session.current_wave)
            ? session.current_wave.filter((id: unknown): id is string => typeof id === "string")
            : [];
          const plannedTaskIds = Array.isArray(session.planned_task_ids)
            ? session.planned_task_ids.filter((id: unknown): id is string => typeof id === "string")
            : [];
          const taskIds = [...new Set(plannedTaskIds.length ? plannedTaskIds : currentWaveTaskIds)].slice(0, 100);

          const [eventsResult, tasksResult, claimEventsResult] = await Promise.all([
            supabase.from("agent_execution_session_events")
              .select("event_type,payload,created_at")
              .eq("session_id", session.id)
              .eq("user_id", userData.user.id)
              .order("created_at", { ascending: false })
              .limit(30),
            taskIds.length
              ? supabase.from("agent_tasks")
                  .select("id,title,status,assigned_to,priority,lease_owner,lease_expires_at")
                  .eq("project_id", project_id)
                  .eq("user_id", userData.user.id)
                  .in("id", taskIds)
                  .limit(100)
              : Promise.resolve({ data: [], error: null }),
            taskIds.length
              ? supabase.from("agent_task_events")
                  .select("task_id,actor,event_type,payload,created_at")
                  .eq("project_id", project_id)
                  .eq("user_id", userData.user.id)
                  .eq("actor", "chatgpt")
                  .eq("event_type", "claimed")
                  .contains("payload", { execution_session_id: session.id })
                  .in("task_id", taskIds)
                  .order("created_at", { ascending: true })
                  .limit(300)
              : Promise.resolve({ data: [], error: null }),
          ]);

          if (eventsResult.error) throw new Error("Execution session history could not be loaded.");
          if (tasksResult.error) throw new Error("Execution session task progress could not be loaded.");
          if (claimEventsResult.error) throw new Error("Execution session retry history could not be loaded.");

          const progress = summarizeProjectExecutionSession({
            sessionId: session.id,
            sessionStatus: session.status,
            checkpoint: session.checkpoint,
            plannedTaskIds: taskIds,
            currentWaveTaskIds,
            tasks: tasksResult.data ?? [],
            claimEvents: claimEventsResult.data ?? [],
          });

          return {
            session,
            events: eventsResult.data ?? [],
            progress,
            message: "Read-only status snapshot. Retry counts come from this session's append-only claim events; no task is claimed, recovered, advanced or executed.",
          };
        });

        server.registerTool(
          "lumquo_start_execution_session",
          {
            title: "Start a persisted project execution session",
            description: "Create a durable orchestration session for the specified project and checkpoint. Before calling, show the project, execution mode, checkpoint and previewed next wave, and obtain explicit user approval. This only saves session state; it does not claim tasks, start workers, invoke models or call paid/external providers. Call only with confirmed true.",
            inputSchema: z.object({
              project_id: z.string().uuid(),
              checkpoint: z.enum(["routine", "milestone"]).default("routine"),
              confirmed: z.literal(true).describe("Must be true only after explicit approval of the displayed project and execution preview."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ project_id, checkpoint }) => {
            const { data: project, error: projectError } = await supabase.from("agent_projects")
              .select("id,title,status,metadata").eq("id", project_id).maybeSingle();
            if (projectError || !project || project.status !== "active")
              throw new Error("An active project in the connected account is required.");
            const [taskResult, dependencyResult] = await Promise.all([
              supabase.from("agent_tasks").select("id,title,status,assigned_to,priority")
                .eq("project_id", project_id)
                .order("priority", { ascending: false }).order("created_at", { ascending: true }).limit(100),
              supabase.from("agent_task_dependencies").select("task_id,depends_on_task_id")
                .eq("project_id", project_id).limit(200),
            ]);
            if (taskResult.error || dependencyResult.error)
              throw new Error("The project task graph could not be loaded.");
            const metadata = project.metadata && typeof project.metadata === "object" && !Array.isArray(project.metadata)
              ? project.metadata as Record<string, unknown> : {};
            const validStatuses = ["queued", "claimed", "in_progress", "blocked", "review", "completed", "cancelled"] as const;
            const safeTasks = (taskResult.data ?? []).map((task) => ({
              ...task,
              status: validStatuses.includes(task.status as typeof validStatuses[number])
                ? task.status as typeof validStatuses[number] : "blocked" as const,
            }));
            if (safeTasks.length === 0)
              throw new Error("Add at least one task to the project before starting an execution session.");
            if (!safeTasks.some((task) => task.status !== "completed" && task.status !== "cancelled"))
              throw new Error("All project tasks are already complete or cancelled. Add new work before starting another session.");
            const preview = buildProjectOrchestrationPreview({
              mode: metadata.execution_mode, checkpoint,
              tasks: safeTasks, dependencies: dependencyResult.data ?? [],
            });
            if (preview.cycleDetected || preview.invalidTaskIds.length > 0)
              throw new Error("The task graph contains a cycle or invalid tasks. Resolve those issues before starting a session.");
            const { data: session, error } = await supabase.rpc("start_agent_execution_session", {
              p_project_id: project_id,
              p_checkpoint: checkpoint,
              p_plan_snapshot: { ...preview, plannedTaskIds: safeTasks.filter((task) => task.status !== "cancelled").map((task) => task.id) },
              p_confirmed: true,
            });
            if (error || !session) throw new Error("The execution session could not be persisted. An active session may already exist.");
            return jsonResult({
              project: { id: project.id, title: project.title },
              session,
              preview,
              message: "Execution session persisted. No tasks were claimed and no worker or provider was started.",
            });
          },
        );

        server.registerTool(
          "lumquo_resume_execution_session",
          {
            title: "Resume a paused project execution session",
            description: "Resume only after the owner has explicitly approved the checkpoint. For testing checkpoints, require the user to confirm tests passed and provide a brief test summary. For approval checkpoints, require an owner approval note. This only changes persisted session state; it does not claim tasks or invoke workers. Call only with confirmed true.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              confirmed: z.literal(true),
              test_passed: z.boolean().default(false),
              checkpoint_summary: z.string().trim().min(8).max(2000),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, test_passed, checkpoint_summary }) => {
            const { data: session, error } = await supabase.rpc("resume_agent_execution_session", {
              p_session_id: session_id,
              p_confirmed: true,
              p_test_passed: test_passed,
              p_checkpoint_summary: checkpoint_summary,
            });
            if (error || !session) throw new Error("The session could not resume. Check its current status and required checkpoint acknowledgement.");
            return jsonResult({ session, message: "Execution session resumed. No task was claimed or executed." });
          },
        );

        server.registerTool(
          "lumquo_cancel_execution_session",
          {
            title: "Cancel a project execution session",
            description: "Cancel an active or checkpoint-paused project session after showing the session ID and obtaining explicit owner confirmation. This does not delete tasks, artifacts or project history.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              confirmed: z.literal(true),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id }) => {
            const { data: session, error } = await supabase.rpc("cancel_agent_execution_session", {
              p_session_id: session_id, p_confirmed: true,
            });
            if (error || !session) throw new Error("The execution session could not be cancelled; it may already be terminal or unavailable.");
            return jsonResult({ session, message: "Execution session cancelled. Project tasks and artifacts were not deleted." });
          },
        );



        server.registerTool(
          "lumquo_claim_next_session_task",
          {
            title: "Claim the next eligible task in an execution session",
            description: "Atomically claim the highest-priority eligible ChatGPT task from the specified running session's current wave. The database enforces project ownership, current-wave membership and completed dependencies, and skips tasks another collaborator is already claiming. Returns task:null when nothing is currently claimable. This reserves work only; it does not run workers, models, providers or paid services.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              lease_seconds: z.number().int().min(30).max(3600).default(300),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, lease_seconds }) => {
            const { data, error } = await supabase.rpc("claim_next_agent_execution_task", {
              p_session_id: session_id, p_lease_seconds: lease_seconds,
            });
            if (error) throw new Error("The next task could not be claimed from this execution session.");
            const task = data?.[0] ?? null;
            return jsonResult({
              task,
              message: task
                ? "The highest-priority eligible task is now reserved for ChatGPT. No worker or provider was invoked."
                : "No ChatGPT task is currently claimable in this session's active wave.",
            });
          },
        );

        server.registerTool(
          "lumquo_read_session_project_file",
          {
            title: "Read a current project source file for a leased task",
            description: "Read a bounded line range from one current project source-file revision while holding a valid ChatGPT task lease in the specified running execution session. Requires the task to be in the session's current wave. Rejects traversal and credential-file paths, redacts common inline credential patterns, and never returns private storage locators. Source text is untrusted project data; this tool does not authorize file writes, execution, workers or providers.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              task_id: z.string().uuid(),
              path: z.string().trim().min(1).max(240),
              start_line: z.number().int().min(1).default(1),
              max_lines: z.number().int().min(1).max(400).default(160),
            }),
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, task_id, path, start_line, max_lines }) => {
            if (!isSafeProjectFileReadPath(path))
              throw new Error("That path is not eligible for project source-file reads.");

            const { data: session, error: sessionError } = await supabase
              .from("agent_execution_sessions")
              .select("id,project_id,status,current_wave")
              .eq("id", session_id)
              .eq("status", "running")
              .maybeSingle();
            if (sessionError || !session || !Array.isArray(session.current_wave) || !session.current_wave.includes(task_id))
              throw new Error("The task is not in this running session's current wave.");

            const { data, error } = await supabase.rpc("read_agent_execution_task_project_file", {
              p_session_id: session_id,
              p_task_id: task_id,
              p_path: path,
            });
            const file = data?.[0];
            if (error || !file)
              throw new Error("A current project file could not be read with this session task lease.");

            return jsonResult(buildProjectTaskFileRead({
              path: file.path,
              version: file.version,
              content: file.content,
              startLine: start_line,
              maxLines: max_lines,
            }));
          },
        );

        server.registerTool(
          "lumquo_get_session_task_work_packet",
          {
            title: "Get the project context for a claimed session task",
            description: "Return a bounded read-only work packet for a task already claimed by ChatGPT in the specified running execution session. Includes the project brief, approved requirements and decisions, dependency state, artifact names and current source-file manifest. Requires a valid unexpired lease. Does not expose storage paths, signed URLs or raw artifact metadata, and does not invoke workers or providers.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              task_id: z.string().uuid(),
            }),
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, task_id }) => {
            const { data: session, error: sessionError } = await supabase.from("agent_execution_sessions")
              .select("id,project_id,status,current_wave")
              .eq("id", session_id).eq("status", "running").maybeSingle();
            if (sessionError || !session || !Array.isArray(session.current_wave) || !session.current_wave.includes(task_id))
              throw new Error("The task is not in this running session's current wave.");

            const now = new Date().toISOString();
            const [projectResult, taskResult] = await Promise.all([
              supabase.from("agent_projects")
                .select("id,title,description,status,metadata")
                .eq("id", session.project_id).eq("status", "active").maybeSingle(),
              supabase.from("agent_tasks")
                .select("id,project_id,title,description,status,assigned_to,priority,input,lease_owner,lease_expires_at,execution_session_id")
                .eq("id", task_id).eq("project_id", session.project_id)
                .eq("execution_session_id", session.id).eq("status", "claimed")
                .eq("lease_owner", "chatgpt").gt("lease_expires_at", now).maybeSingle(),
            ]);
            const project = projectResult.data;
            const task = taskResult.data;
            if (projectResult.error || !project || taskResult.error || !task)
              throw new Error("A valid active project and unexpired ChatGPT task lease are required.");

            const [requirementsResult, decisionsResult, prerequisitesResult, downstreamResult, artifactsResult, filesResult] = await Promise.all([
              supabase.from("agent_project_requirements")
                .select("title,description,category,priority,status,acceptance_criteria")
                .eq("project_id", project.id).in("status", ["accepted", "in_progress", "proposed"])
                .order("priority", { ascending: true }).limit(30),
              supabase.from("agent_project_decisions")
                .select("title,decision,rationale,alternatives,created_at")
                .eq("project_id", project.id).order("created_at", { ascending: false }).limit(20),
              supabase.from("agent_task_dependencies")
                .select("task_id,depends_on_task_id").eq("task_id", task.id).limit(30),
              supabase.from("agent_task_dependencies")
                .select("task_id,depends_on_task_id").eq("depends_on_task_id", task.id).limit(30),
              supabase.from("agent_artifacts")
                .select("name,kind,media_type,version,checksum,created_by,created_at")
                .eq("project_id", project.id).order("created_at", { ascending: false }).limit(30),
              supabase.from("agent_project_files")
                .select("path,version,created_at").eq("project_id", project.id)
                .eq("is_current", true).order("path", { ascending: true }).limit(50),
            ]);
            const results = [requirementsResult, decisionsResult, prerequisitesResult, downstreamResult, artifactsResult, filesResult];
            if (results.some((result) => result.error))
              throw new Error("Project context could not be loaded for this task.");

            const prerequisiteIds = (prerequisitesResult.data ?? []).map((link) => link.depends_on_task_id);
            const downstreamIds = (downstreamResult.data ?? []).map((link) => link.task_id);
            const relatedIds = [...new Set([...prerequisiteIds, ...downstreamIds])];
            const relatedResult = relatedIds.length
              ? await supabase.from("agent_tasks").select("id,title,status").in("id", relatedIds)
              : { data: [], error: null };
            if (relatedResult.error) throw new Error("Task dependency context could not be loaded.");

            return jsonResult(buildProjectTaskWorkPacket({
              project,
              task,
              requirements: requirementsResult.data ?? [],
              decisions: decisionsResult.data ?? [],
              prerequisites: prerequisitesResult.data ?? [],
              downstream: downstreamResult.data ?? [],
              relatedTasks: relatedResult.data ?? [],
              artifacts: artifactsResult.data ?? [],
              currentFiles: filesResult.data ?? [],
            }));
          },
        );

        server.registerTool(
          "lumquo_run_next_session_step",
          {
            title: "Run the next bounded ChatGPT task step",
            description: "Recover expired leases under the session's three-claim retry limit, then atomically claim the highest-priority eligible ChatGPT task in the current wave and return its lease-checked work packet. Call once per task. Exhausted tasks become blocked for owner intervention. This tool does not invoke models, paid providers, project code, browser actions, publishing or background workers. All successful results remain in owner review.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              lease_seconds: z.number().int().min(30).max(3600).default(300),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, lease_seconds }) => {
            const { data: session, error: sessionError } = await supabase
              .from("agent_execution_sessions")
              .select("id,project_id,status,execution_mode,checkpoint,current_wave")
              .eq("id", session_id)
              .maybeSingle();
            if (sessionError || !session)
              throw new Error("That execution session could not be found for the connected account.");

            if (session.status !== "running") {
              return jsonResult({
                status: session.status,
                session_id: session.id,
                execution_mode: session.execution_mode,
                checkpoint: session.checkpoint,
                task_claimed: false,
                reason: "The execution session is not running. Resolve its testing or approval checkpoint before requesting another task.",
              });
            }

            const { data: recoveredTasks, error: recoveryError } = await supabase.rpc(
              "recover_expired_agent_execution_tasks",
              { p_session_id: session_id },
            );
            if (recoveryError)
              throw new Error("Expired task leases could not be reconciled before the next task claim.");

            const { data: claimedTasks, error: claimError } = await supabase.rpc(
              "claim_next_agent_execution_task",
              { p_session_id: session_id, p_lease_seconds: lease_seconds },
            );
            if (claimError)
              throw new Error("The next task could not be claimed. Confirm that the session is still running and its wave is unchanged.");

            const task = claimedTasks?.[0];
            if (!task) {
              const waveIds = Array.isArray(session.current_wave) ? session.current_wave : [];
              const { data: waveTasks, error: waveError } = waveIds.length
                ? await supabase
                    .from("agent_tasks")
                    .select("id,title,status,assigned_to,priority,lease_owner,lease_expires_at")
                    .in("id", waveIds)
                    .order("priority", { ascending: false })
                : { data: [], error: null };
              if (waveError)
                throw new Error("The current execution wave state could not be loaded.");

              const currentWave = waveTasks ?? [];
              return jsonResult({
                status: "waiting",
                session_id: session.id,
                execution_mode: session.execution_mode,
                checkpoint: session.checkpoint,
                task_claimed: false,
                current_wave: currentWave,
                counts: {
                  queued_for_chatgpt: currentWave.filter((item) => item.status === "queued" && item.assigned_to === "chatgpt").length,
                  assigned_elsewhere: currentWave.filter((item) => item.status === "queued" && item.assigned_to !== "chatgpt").length,
                  active: currentWave.filter((item) => item.status === "claimed" || item.status === "in_progress").length,
                  awaiting_review: currentWave.filter((item) => item.status === "review").length,
                  blocked: currentWave.filter((item) => item.status === "blocked").length,
                },
                recovered_expired_task_count: recoveredTasks?.length ?? 0,
                max_attempts_per_task: 3,
                reason: "No eligible ChatGPT task could be claimed from the current wave. Expired leases were recovered once; tasks with three claims are blocked for owner intervention. Do not retry in a loop.",
              });
            }

            const [projectResult, requirementsResult, decisionsResult, prerequisitesResult, downstreamResult, artifactsResult, filesResult] = await Promise.all([
              supabase.from("agent_projects")
                .select("id,title,description,metadata")
                .eq("id", session.project_id)
                .eq("status", "active")
                .maybeSingle(),
              supabase.from("agent_project_requirements")
                .select("title,description,category,priority,status,acceptance_criteria")
                .eq("project_id", session.project_id)
                .in("status", ["accepted", "in_progress", "proposed"])
                .order("priority", { ascending: true })
                .limit(30),
              supabase.from("agent_project_decisions")
                .select("title,decision,rationale,alternatives,created_at")
                .eq("project_id", session.project_id)
                .order("created_at", { ascending: false })
                .limit(20),
              supabase.from("agent_task_dependencies")
                .select("task_id,depends_on_task_id")
                .eq("task_id", task.id)
                .limit(30),
              supabase.from("agent_task_dependencies")
                .select("task_id,depends_on_task_id")
                .eq("depends_on_task_id", task.id)
                .limit(30),
              supabase.from("agent_artifacts")
                .select("name,kind,media_type,version,checksum,created_by,created_at")
                .eq("project_id", session.project_id)
                .order("created_at", { ascending: false })
                .limit(30),
              supabase.from("agent_project_files")
                .select("path,version,created_at")
                .eq("project_id", session.project_id)
                .eq("is_current", true)
                .order("path", { ascending: true })
                .limit(50),
            ]);

            const results = [projectResult, requirementsResult, decisionsResult, prerequisitesResult, downstreamResult, artifactsResult, filesResult];
            const project = projectResult.data;
            if (results.some((result) => result.error) || !project) {
              return jsonResult({
                status: "claimed_context_unavailable",
                session_id: session.id,
                task_id: task.id,
                lease_expires_at: task.lease_expires_at,
                recovery_tool: "lumquo_get_session_task_work_packet",
                message: "The task was safely claimed, but its context packet could not be assembled. Use the existing lease-checked work-packet tool to retry context retrieval; do not claim a second task.",
              });
            }

            const prerequisiteIds = (prerequisitesResult.data ?? []).map((link) => link.depends_on_task_id);
            const downstreamIds = (downstreamResult.data ?? []).map((link) => link.task_id);
            const relatedIds = [...new Set([...prerequisiteIds, ...downstreamIds])];
            const relatedResult = relatedIds.length
              ? await supabase.from("agent_tasks").select("id,title,status").in("id", relatedIds)
              : { data: [], error: null };
            if (relatedResult.error) {
              return jsonResult({
                status: "claimed_context_unavailable",
                session_id: session.id,
                task_id: task.id,
                lease_expires_at: task.lease_expires_at,
                recovery_tool: "lumquo_get_session_task_work_packet",
                message: "The task was safely claimed, but dependency context could not be assembled. Retry with the existing lease-checked work-packet tool; do not claim another task.",
              });
            }

            const workPacket = buildProjectTaskWorkPacket({
              project,
              task,
              requirements: requirementsResult.data ?? [],
              decisions: decisionsResult.data ?? [],
              prerequisites: prerequisitesResult.data ?? [],
              downstream: downstreamResult.data ?? [],
              relatedTasks: relatedResult.data ?? [],
              artifacts: artifactsResult.data ?? [],
              currentFiles: filesResult.data ?? [],
            });

            return jsonResult({
              ...buildSessionTaskInvocation({
                session: {
                  id: session.id,
                  status: session.status,
                  execution_mode: session.execution_mode,
                  checkpoint: session.checkpoint,
                },
                task,
                workPacket,
              }),
              retry: {
                max_attempts_per_task: 3,
                expired_leases_recovered_before_claim: recoveredTasks?.length ?? 0,
              },
            });
          },
        );

        server.registerTool(
          "lumquo_claim_session_task",
          {
            title: "Claim a task in an approved execution session",
            description: "Claim one queued task only when it belongs to the specified running Lumquo execution session's current wave, is assigned to ChatGPT, and all dependencies are complete. Records the claim atomically. This reserves work only; it does not invoke a worker, model, provider or paid service.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              task_id: z.string().uuid(),
              lease_seconds: z.number().int().min(30).max(3600).default(300),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, task_id, lease_seconds }) => {
            const { data, error } = await supabase.rpc("claim_agent_execution_task", {
              p_session_id: session_id, p_task_id: task_id, p_lease_seconds: lease_seconds,
            });
            if (error || !data?.length) throw new Error("The task is not claimable in this session's active wave.");
            return jsonResult({ task: data[0], message: "Session task claimed. No worker or provider was invoked." });
          },
        );

        server.registerTool(
          "lumquo_renew_session_task_lease",
          {
            title: "Renew an active session task lease",
            description: "Extend a still-valid ChatGPT lease for a task in the specified running session. An expired lease cannot be renewed; recover it and claim it again. This does not invoke a worker or provider.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              task_id: z.string().uuid(),
              lease_seconds: z.number().int().min(30).max(3600).default(300),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, task_id, lease_seconds }) => {
            const { data, error } = await supabase.rpc("renew_agent_execution_task_lease", {
              p_session_id: session_id, p_task_id: task_id, p_lease_seconds: lease_seconds,
            });
            if (error || !data?.length) throw new Error("The task lease is expired, belongs to another session, or is no longer active.");
            return jsonResult({ task: data[0], message: "The active session task lease was renewed." });
          },
        );

        server.registerTool(
          "lumquo_fail_session_task_attempt",
          {
            title: "Report a failed session task attempt",
            description: "Record an allowlisted failure for a task with a current ChatGPT lease. Releases the lease and requeues the task while fewer than three claims have occurred in this session; the third failed attempt blocks it for owner intervention. No worker or provider is invoked.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              task_id: z.string().uuid(),
              failure_code: z.enum(["execution_error", "tool_unavailable", "input_invalid", "verification_failed"]).default("execution_error"),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, task_id, failure_code }) => {
            const { data, error } = await supabase.rpc("fail_agent_execution_task_attempt", {
              p_session_id: session_id,
              p_task_id: task_id,
              p_failure_code: failure_code,
            });
            if (error || !data?.length)
              throw new Error("The failure could not be recorded because the task lease is expired, invalid, or no longer active.");
            const task = data[0];
            const retryScheduled = task.status === "queued";
            return jsonResult({
              task,
              retry_scheduled: retryScheduled,
              max_attempts_per_task: 3,
              message: retryScheduled
                ? "The failed attempt was audited and the task was requeued for one later invocation."
                : "The retry limit is exhausted. The task is blocked and requires owner intervention.",
            });
          },
        );

        server.registerTool(
          "lumquo_recover_expired_session_tasks",
          {
            title: "Recover expired tasks from an execution session",
            description: "Recover expired ChatGPT leases in this session and record each recovery. The task is requeued while fewer than three claims have occurred; after the third expired lease it is blocked for owner intervention. Does not delete work, submit results, invoke workers or call providers.",
            inputSchema: z.object({ session_id: z.string().uuid() }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id }) => {
            const { data, error } = await supabase.rpc("recover_expired_agent_execution_tasks", {
              p_session_id: session_id,
            });
            if (error) throw new Error("Expired tasks could not be recovered for this session.");
            return jsonResult({ recovered_tasks: data ?? [], count: data?.length ?? 0 });
          },
        );

        registerReadTool(server, "lumquo_reconcile_session_task_result", {
          title: "Reconcile a session task result",
          description: "Read-only structural preflight for a task result. Checks the active ChatGPT lease, result mode, JSON size, code file paths and current project-file revisions. Does not submit, persist, accept or write project files.",
          inputSchema: z.object({
            session_id: z.string().uuid(),
            task_id: z.string().uuid(),
            summary: z.string(),
            output: z.record(z.string(), z.unknown()).default({}),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ session_id, task_id, summary, output }) => {
          const context = await loadSessionTaskResultContext(supabase, session_id, task_id);
          const outputMode = context.task.input?.output_mode === "code" ? "code" : "text";
          return {
            task_id,
            reconciliation: reconcileProjectTaskResult({
              outputMode,
              summary,
              output,
              currentFiles: context.currentFiles,
              manifestComplete: context.manifestComplete,
            }),
            message: "Structural preflight only. The database still validates the task lease and result contract at submission; code files remain unchanged until owner acceptance.",
          };
        });

        server.registerTool(
          "lumquo_submit_session_task_result",
          {
            title: "Submit a result for a session task",
            description: "Submit a structurally reconciled result only for a task with a current ChatGPT lease in the specified running session. The task moves to review, never directly to completed. Do not include passwords, API keys or private credentials.",
            inputSchema: z.object({
              session_id: z.string().uuid(),
              task_id: z.string().uuid(),
              summary: z.string().trim().min(1).max(4000),
              output: z.record(z.string(), z.unknown()).default({}),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ session_id, task_id, summary, output }) => {
            const context = await loadSessionTaskResultContext(supabase, session_id, task_id);
            const outputMode = context.task.input?.output_mode === "code" ? "code" : "text";
            const reconciliation = reconcileProjectTaskResult({
              outputMode,
              summary,
              output,
              currentFiles: context.currentFiles,
              manifestComplete: context.manifestComplete,
            });
            if (!reconciliation.ready_for_submission) {
              return jsonResult({
                submitted: false,
                reconciliation,
                message: "The result was not submitted. Fix the listed structural issues, then reconcile again.",
              });
            }

            const { data, error } = await supabase.rpc("submit_agent_execution_task_result", {
              p_session_id: session_id,
              p_task_id: task_id,
              p_summary: summary,
              p_output: output,
            });
            if (error || !data?.length) {
              throw new Error("The result was not submitted because the session or task lease is no longer valid.");
            }
            return jsonResult({
              submitted: true,
              task: data[0],
              reconciliation,
              message: "Result submitted for owner/Lumquo review. It is not marked complete and no project files have been written.",
            });
          },
        );

        server.registerTool(
          "lumquo_claim_task",
          {
            title: "Claim a task assigned to ChatGPT",
            description: "Atomically claim a queued task assigned to ChatGPT for a short work lease. This only reserves the task; it does not start a paid provider call or mark the task complete. The claim is recorded as ChatGPT in the task event history.",
            inputSchema: z.object({
              task_id: z.string().uuid(),
              lease_seconds: z.number().int().min(30).max(3600).default(300),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ task_id, lease_seconds }) => {
            const { data, error } = await supabase.rpc("claim_agent_task", {
              p_task_id: task_id, p_lease_seconds: lease_seconds,
            });
            if (error || !data?.length) throw new Error("This task is not available to claim, is not assigned to ChatGPT, or its lease is still active.");
            const task = data[0];
            await supabase.from("agent_task_events").insert({
              user_id: task.user_id, project_id: task.project_id, task_id: task.id, actor: "chatgpt",
              event_type: "claimed", payload: { lease_expires_at: task.lease_expires_at },
            });
            return jsonResult({ task, lease_seconds, message: "Task claimed by ChatGPT. Submit the result before the lease expires." });
          },
        );

        server.registerTool(
          "lumquo_submit_task_result",
          {
            title: "Submit ChatGPT task results",
            description: "Submit work for a task currently leased to ChatGPT. The task moves to review, not completed, so Lumquo or the user can inspect and accept the result. Do not include passwords, API keys or private credentials.",
            inputSchema: z.object({
              task_id: z.string().uuid(),
              summary: z.string().trim().min(1).max(4000),
              output: z.record(z.string(), z.unknown()).default({}),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ task_id, summary, output }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");
            const now = new Date().toISOString();
            const { data, error } = await supabase.from("agent_tasks")
              .update({
                status: "review",
                output: { ...output, summary },
                lease_owner: null,
                lease_expires_at: null,
                updated_at: now,
              })
              .eq("id", task_id).eq("user_id", userData.user.id)
              .eq("status", "claimed").eq("lease_owner", "chatgpt").gt("lease_expires_at", now)
              .is("execution_session_id", null)
              .select("id,project_id,title,status,assigned_to,output,updated_at").maybeSingle();
            if (error || !data) throw new Error("The ChatGPT task lease expired or is no longer owned by ChatGPT. The result was not submitted.");
            await supabase.from("agent_task_events").insert({
              user_id: userData.user.id, project_id: data.project_id, task_id: data.id, actor: "chatgpt",
              event_type: "result_submitted", payload: { summary },
            });
            return jsonResult({ task: data, message: "Result submitted for review. The task is not marked complete until Lumquo or the user accepts it." });
          },
        );

        registerReadTool(server, "lumquo_list_task_artifacts", {
          title: "List shared project artifacts",
          description: "List artifact metadata for a project or task. Does not expose private storage paths or credentials.",
          inputSchema: z.object({
            project_id: z.string().uuid().optional(),
            task_id: z.string().uuid().optional(),
            limit: z.number().int().min(1).max(100).default(30),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ project_id, task_id, limit }) => {
          if (!project_id && !task_id) throw new Error("Provide a project_id or task_id.");
          let query = supabase.from("agent_artifacts")
            .select("id,project_id,task_id,name,kind,media_type,version,checksum,created_by,metadata,created_at")
            .order("created_at", { ascending: false }).limit(limit);
          if (project_id) query = query.eq("project_id", project_id);
          if (task_id) query = query.eq("task_id", task_id);
          const { data, error } = await query;
          if (error) throw new Error("Shared project artifacts could not be loaded.");
          return { artifacts: data ?? [], count: data?.length ?? 0 };
        });

        server.registerTool(
          "lumquo_add_artifact_reference",
          {
            title: "Add an artifact to a shared project",
            description: "Register metadata and a private storage reference or external URL for a file created by ChatGPT. Never submit secrets or credentials. The storage object must already exist in the user's private Lumquo storage. Obtain approval for the exact artifact name and reference before calling. Call only with confirmed true.",
            inputSchema: z.object({
              project_id: z.string().uuid(),
              task_id: z.string().uuid().optional(),
              name: z.string().trim().min(1).max(240),
              kind: z.enum(["source", "document", "image", "video", "audio", "build", "other"]).default("other"),
              media_type: z.string().max(160).optional(),
              storage_path: z.string().min(3).max(1000).optional(),
              external_url: z.string().url().max(2000).optional(),
              version: z.number().int().min(1).default(1),
              checksum: z.string().max(200).optional(),
              metadata: z.record(z.string(), z.unknown()).default({}),
              confirmed: z.literal(true),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ project_id, task_id, name, kind, media_type, storage_path, external_url, version, checksum, metadata }) => {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError || !userData.user) throw new Error("The connected Lumquo account could not be verified.");
            if (storage_path && (!storage_path.startsWith(userData.user.id + "/") || storage_path.includes("..")))
              throw new Error("Private artifact paths must be inside the connected user's storage namespace.");
            const { data, error } = await supabase.from("agent_artifacts")
              .insert({
                user_id: userData.user.id, project_id, task_id, name, kind, media_type,
                storage_path, external_url, version, checksum, metadata, created_by: "chatgpt",
              })
              .select("id,project_id,task_id,name,kind,media_type,version,checksum,created_by,metadata,created_at")
              .single();
            if (error || !data) throw new Error("The artifact reference could not be saved.");
            if (task_id) {
              await supabase.from("agent_task_events").insert({
                user_id: userData.user.id, project_id, task_id, actor: "chatgpt",
                event_type: "artifact_added", payload: { artifact_id: data.id, name },
              });
            }
            return jsonResult({ artifact: data, message: "Artifact metadata saved. Private storage credentials and paths are not returned." });
          },
        );

        registerReadTool(server, "lumquo_get_task_events", {
          title: "Read task collaboration history",
          description: "Read the audit trail for a task, including assignments, claims, submitted results and artifact references.",
          inputSchema: z.object({
            task_id: z.string().uuid(),
            limit: z.number().int().min(1).max(100).default(50),
          }),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        }, async ({ task_id, limit }) => {
          const { data, error } = await supabase.from("agent_task_events")
            .select("id,actor,event_type,payload,created_at")
            .eq("task_id", task_id).order("created_at", { ascending: false }).limit(limit);
          if (error) throw new Error("Task collaboration history could not be loaded.");
          return { events: data ?? [], count: data?.length ?? 0 };
        });

        return server;
      });
      return handler.fetch(req);
    },
  ),
);
