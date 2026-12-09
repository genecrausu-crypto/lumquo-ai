import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getPlanConfig, resolvePlan, type PlanId } from "@/lib/plans";
import {
  isLengthAllowed,
  MAX_VIDEO_PROMPT_LENGTH,
  sceneCountFor,
  VIDEO_STYLE_IDS,
  videoPromptProblem,
} from "@/lib/video-rules";
import { createVideoWorkflow } from "@/lib/workflows/create-video/workflow";

const BUCKET = "videos";
const STALE_VIDEO_MS = 6 * 60 * 60_000;

export type VideoItem = {
  id: string;
  title: string;
  prompt: string;
  style: string;
  durationSeconds: number;
  status: "pending" | "completed" | "failed";
  sceneCount: number;
  scenesDone: number;
  error: string | null;
  createdAt: string;
  /** Finished scenes in story order. */
  clips: string[];
};

export type VideoStudio = {
  videos: VideoItem[];
  plan: PlanId;
  dailyLimit: number;
  maxSeconds: number;
  usedToday: number;
};

function startOfUtcDay() {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  return start.toISOString();
}

export const listVideos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<VideoStudio> => {
    const { supabase, userId } = context;
    const { data: subscription } = await supabase
      .from("subscriptions")
      .select("plan,status,current_period_end")
      .eq("user_id", userId)
      .maybeSingle();
    const plan = resolvePlan(subscription);
    const config = getPlanConfig(plan);

    const { data: rows, error } = await supabase
      .from("videos")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error("Your videos could not be loaded.");
    const videos = rows ?? [];

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // A video whose creation stopped for good should not block the person forever.
    for (const video of videos) {
      if (video.status !== "pending" || Date.now() - Date.parse(video.updated_at) < STALE_VIDEO_MS)
        continue;
      video.status = video.scenes_done > 0 ? "completed" : "failed";
      video.error = video.scenes_done > 0 ? null : "This video took too long to create.";
      await supabaseAdmin
        .from("videos")
        .update({ status: video.status, error: video.error })
        .eq("id", video.id);
    }

    const ids = videos.map((video) => video.id);
    const { data: scenes } = ids.length
      ? await supabase
          .from("video_scenes")
          .select("video_id,position,storage_path")
          .in("video_id", ids)
          .eq("status", "completed")
          .order("position")
      : { data: [] };
    const paths = (scenes ?? []).flatMap((scene) =>
      scene.storage_path ? [scene.storage_path] : [],
    );
    const urls = new Map<string, string>();
    if (paths.length) {
      const { data: signed } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUrls(paths, 2 * 60 * 60);
      const publicBase: unknown = import.meta.env["VITE_SUPABASE_URL"];
      for (const item of signed ?? []) {
        if (!item.path || !item.signedUrl) continue;
        const url = new URL(item.signedUrl);
        urls.set(
          item.path,
          typeof publicBase === "string" && publicBase
            ? `${publicBase.replace(/\/+$/, "")}${url.pathname}${url.search}`
            : item.signedUrl,
        );
      }
    }

    const dayStart = startOfUtcDay();
    return {
      plan,
      dailyLimit: config.dailyVideoLimit,
      maxSeconds: config.maxVideoSeconds,
      usedToday: videos.filter((row) => row.status !== "failed" && row.created_at >= dayStart)
        .length,
      videos: videos.map((row) => ({
        id: row.id,
        title: row.title ?? row.prompt,
        prompt: row.prompt,
        style: row.style,
        durationSeconds: row.duration_seconds,
        status:
          row.status === "completed" ? "completed" : row.status === "failed" ? "failed" : "pending",
        sceneCount: row.scene_count,
        scenesDone: row.scenes_done,
        error: row.error,
        createdAt: row.created_at,
        clips: (scenes ?? []).flatMap((scene) => {
          const url =
            scene.video_id === row.id && scene.storage_path ? urls.get(scene.storage_path) : null;
          return url ? [url] : [];
        }),
      })),
    };
  });

export type CreateVideoResult = { ok: true } | { ok: false; error: string; upgrade?: true };

export const createVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        prompt: z.string().trim().min(1).max(MAX_VIDEO_PROMPT_LENGTH),
        style: z.enum(VIDEO_STYLE_IDS),
        durationSeconds: z.number().int().positive(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<CreateVideoResult> => {
    const { supabase, userId } = context;
    const problem = videoPromptProblem(data.prompt);
    if (problem) return { ok: false, error: problem };

    const { data: subscription } = await supabase
      .from("subscriptions")
      .select("plan,status,current_period_end")
      .eq("user_id", userId)
      .maybeSingle();
    const plan = resolvePlan(subscription);
    const config = getPlanConfig(plan);
    if (!isLengthAllowed(plan, data.durationSeconds))
      return {
        ok: false,
        ...(plan === "standard" ? { upgrade: true as const } : {}),
        error:
          plan === "standard"
            ? "Standard videos can be up to 1 minute. Premium creates videos up to 8 minutes."
            : "That video length isn’t available.",
      };

    const { data: recent, error } = await supabase
      .from("videos")
      .select("status,created_at")
      .eq("user_id", userId)
      .neq("status", "failed")
      .gte("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString());
    if (error) return { ok: false, error: "Your video allowance could not be checked." };
    if ((recent ?? []).some((row) => row.status !== "completed"))
      return {
        ok: false,
        error: "Your previous video is still being created. Please wait for it.",
      };
    const dayStart = startOfUtcDay();
    if ((recent ?? []).filter((row) => row.created_at >= dayStart).length >= config.dailyVideoLimit)
      return {
        ok: false,
        ...(plan === "standard" ? { upgrade: true as const } : {}),
        error:
          config.dailyVideoLimit === 1
            ? "You’ve created today’s video. Your allowance refreshes tomorrow."
            : `You’ve created today’s ${config.dailyVideoLimit} videos. Your allowance refreshes tomorrow.`,
      };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: video, error: saveError } = await supabaseAdmin
      .from("videos")
      .insert({
        user_id: userId,
        prompt: data.prompt,
        style: data.style,
        duration_seconds: data.durationSeconds,
        scene_count: sceneCountFor(data.durationSeconds),
      })
      .select("id")
      .single();
    if (saveError || !video) return { ok: false, error: "The video couldn’t be started." };

    try {
      const { startRun } = await import("@lovable.dev/workflows-sdk");
      await startRun(
        createVideoWorkflow,
        { videoId: video.id },
        { idempotencyKey: `video:${video.id}` },
      );
    } catch (startError) {
      console.error("Starting video creation failed", video.id, startError);
      await supabaseAdmin
        .from("videos")
        .update({ status: "failed", error: "The video couldn’t be started. Please try again." })
        .eq("id", video.id);
      return { ok: false, error: "The video couldn’t be started. Please try again." };
    }
    return { ok: true };
  });

export const deleteVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    const { supabase, userId } = context;
    const { data: scenes } = await supabase
      .from("video_scenes")
      .select("storage_path")
      .eq("video_id", data.id)
      .eq("user_id", userId);
    const paths = (scenes ?? []).flatMap((scene) =>
      scene.storage_path ? [scene.storage_path] : [],
    );
    if (paths.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.storage.from(BUCKET).remove(paths);
    }
    const { error } = await supabase
      .from("videos")
      .delete()
      .eq("id", data.id)
      .eq("user_id", userId);
    return { ok: !error };
  });
