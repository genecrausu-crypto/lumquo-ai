import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import {
  MAX_SCRIPT_LENGTH,
  maxScenesFor,
  parseScript,
  sceneSeconds,
  scriptProblem,
} from "@/lib/animated-video";
import { getAccess } from "@/lib/access.server";
import { videoAllowance, type PlanId } from "@/lib/plans";
import { MAX_VIDEO_PROMPT_LENGTH, VIDEO_STYLE_IDS } from "@/lib/video-rules";

const requestSchema = z.object({
  script: z.string().trim().min(1).max(MAX_SCRIPT_LENGTH),
  style: z.enum(VIDEO_STYLE_IDS),
  confirmed: z.literal(true),
});

function createUserClient(request: Request) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!url || !key || !token || token.split(".").length !== 3) return null;

  const supabase = createClient<Database>(url, key, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const headers = new Headers(input instanceof Request ? input.headers : undefined);
        if (init?.headers)
          new Headers(init.headers).forEach((value, name) => headers.set(name, value));
        if (headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  return { supabase, token };
}

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export const Route = createFileRoute("/api/mcp/videos/create")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = createUserClient(request);
        if (!auth) return json({ error: "Please sign in again." }, 401);

        const { supabase, token } = auth;
        const { data: claims, error: authError } = await supabase.auth.getClaims(token);
        const userId = claims?.claims.sub;
        if (authError || !userId) return json({ error: "Please sign in again." }, 401);

        let input: z.infer<typeof requestSchema>;
        try {
          input = requestSchema.parse(await request.json());
        } catch {
          return json(
            { error: "Provide a script, supported style, and explicit confirmation." },
            400,
          );
        }

        const scenes = parseScript(input.script);
        const { plan, isOwner } = await getAccess(supabase, userId);
        const allowance = videoAllowance(plan as PlanId, isOwner);
        const maxScenes = maxScenesFor(allowance.maxSeconds);
        const problem = scriptProblem(input.script, maxScenes);
        if (problem) return json({ error: problem, maxScenes }, 400);

        const { count, error: countError } = await supabase
          .from("videos")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .neq("status", "failed")
          .gte("created_at", new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString());

        if (countError)
          return json({ error: "Your video allowance could not be checked." }, 500);
        if (allowance.dailyLimit !== null && (count ?? 0) >= allowance.dailyLimit) {
          return json(
            {
              error: `You’ve created today’s ${allowance.dailyLimit} videos. Your allowance refreshes tomorrow.`,
              code: "daily_limit",
              plan,
            },
            429,
          );
        }

        const first = scenes[0];
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: video, error: saveError } = await supabaseAdmin
          .from("videos")
          .insert({
            user_id: userId,
            kind: "animated",
            prompt: input.script.slice(0, MAX_VIDEO_PROMPT_LENGTH),
            title: (first?.heading || first?.narration || "Drawn video").slice(0, 80),
            style: input.style,
            storyboard: scenes,
            status: "completed",
            duration_seconds: scenes.length * sceneSeconds(),
            scene_count: scenes.length,
            scenes_done: scenes.length,
          })
          .select("id,title,duration_seconds,scene_count,style,created_at")
          .single();

        if (saveError || !video)
          return json({ error: "The video couldn’t be saved." }, 500);

        return json(
          {
            success: true,
            video: {
              id: video.id,
              title: video.title,
              durationSeconds: video.duration_seconds,
              sceneCount: video.scene_count,
              style: video.style,
              createdAt: video.created_at,
              kind: "animated",
            },
            plan,
            scenes,
            note: "This is a Lumquo drawn animation storyboard, not AI-generated footage.",
          },
          201,
        );
      },
    },
  },
});
