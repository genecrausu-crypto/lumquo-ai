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
    [
      withOAuthProtectedResource(),
      withSupabase({ auth: "user" }),
    ],
    async (req, { supabase }) => {
      const handler = createMcpHandler(() => {
        const server = new McpServer({
          name: "lumquo",
          version: "1.0.0",
        });

        registerReadTool(
          server,
          "get_profile",
          {
            title: "Get Lumquo profile",
            description:
              "Return the Lumquo account represented by the authenticated connection. Does not accept a user ID or account selector.",
            inputSchema: z.object({}),
            outputSchema: z.object({
              id: z.string().min(1),
              name: z.string().optional(),
              email: z.string().email().optional(),
              nickname: z.string().optional(),
            }),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
            _meta: { "openai/profile": true },
          },
          async () => {
            const { data, error } = await supabase.auth.getUser();
            if (error || !data.user) throw new Error("The connected Lumquo account could not be verified.");
            const { data: profile } = await supabase
              .from("profiles")
              .select("display_name")
              .eq("id", data.user.id)
              .maybeSingle();

            const name =
              profile?.display_name ||
              data.user.user_metadata?.full_name ||
              data.user.user_metadata?.name;
            return {
              id: data.user.id,
              ...(typeof name === "string" && name.trim() ? { name: name.trim() } : {}),
              ...(typeof data.user.email === "string" ? { email: data.user.email } : {}),
              ...(typeof name === "string" && name.trim() ? { nickname: name.trim() } : {}),
            };
          },
        );

        registerReadTool(
          server,
          "lumquo_list_chats",
          {
            title: "List Lumquo chats",
            description:
              "List recent chat threads belonging only to the authenticated Lumquo user. Optionally filter by words in the chat title.",
            inputSchema: z.object({
              search: z.string().trim().max(100).optional(),
              limit: z.number().int().min(1).max(50).default(20),
            }),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async ({ search, limit }) => {
            let query = supabase
              .from("threads")
              .select("id,title,created_at,updated_at")
              .order("updated_at", { ascending: false })
              .limit(limit);
            if (search) query = query.ilike("title", `%${search}%`);
            const { data, error } = await query;
            if (error) throw new Error("Lumquo chats could not be loaded.");
            return { chats: data ?? [], count: data?.length ?? 0 };
          },
        );

        registerReadTool(
          server,
          "lumquo_get_chat_messages",
          {
            title: "Read a Lumquo chat",
            description:
              "Read messages from one of the authenticated user's Lumquo chat threads. The thread must belong to the connected account.",
            inputSchema: z.object({
              thread_id: z.string().uuid(),
              limit: z.number().int().min(1).max(50).default(30),
            }),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async ({ thread_id, limit }) => {
            const { data: thread, error: threadError } = await supabase
              .from("threads")
              .select("id,title")
              .eq("id", thread_id)
              .maybeSingle();
            if (threadError || !thread) throw new Error("That chat was not found in the connected account.");
            const { data, error } = await supabase
              .from("messages")
              .select("id,role,parts,created_at")
              .eq("thread_id", thread_id)
              .order("created_at", { ascending: true })
              .limit(limit);
            if (error) throw new Error("Chat messages could not be loaded.");
            return { thread, messages: data ?? [], count: data?.length ?? 0 };
          },
        );

        registerReadTool(
          server,
          "lumquo_list_videos",
          {
            title: "List Lumquo videos",
            description:
              "List video projects belonging only to the authenticated Lumquo user. Returns project metadata, not private storage paths or access tokens.",
            inputSchema: z.object({
              limit: z.number().int().min(1).max(50).default(20),
            }),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async ({ limit }) => {
            const { data, error } = await supabase
              .from("videos")
              .select("id,title,prompt,style,duration_seconds,status,created_at,updated_at,kind,scene_count,scenes_done")
              .order("created_at", { ascending: false })
              .limit(limit);
            if (error) throw new Error("Lumquo videos could not be loaded.");
            return { videos: data ?? [], count: data?.length ?? 0 };
          },
        );

        return server;
      });

      return handler.fetch(req);
    },
  ),
);
