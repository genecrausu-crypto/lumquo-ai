import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { createMcpHandler, McpServer } from "npm:@modelcontextprotocol/server@^2.0.0";
import { pipeline } from "npm:@supabase/middleware@1";
import { withOAuthProtectedResource, withSupabase } from "npm:@supabase/server@^1.6.0";
import { z } from "npm:zod@^4.3.6";

const READ_SCHEMES = [{ type: "oauth2", scopes: ["openid", "email", "profile"] }];

function jsonResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value,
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
    { ...config, securitySchemes: READ_SCHEMES } as any,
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
          const { data: thread, error: threadError } = await supabase.from("threads")
            .select("id,title").eq("id", thread_id).maybeSingle();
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
            securitySchemes: READ_SCHEMES,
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
            securitySchemes: READ_SCHEMES,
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
            securitySchemes: READ_SCHEMES,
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

            if (streamError) throw new Error("Lumquo saved the user message, but AI generation failed: " + streamError);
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
            securitySchemes: READ_SCHEMES,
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
            securitySchemes: READ_SCHEMES,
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

        return server;
      });
      return handler.fetch(req);
    },
  ),
);
