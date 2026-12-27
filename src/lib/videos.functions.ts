import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getAccess } from "@/lib/access.server";
import {
  MAX_SCRIPT_LENGTH,
  maxScenesFor,
  parseScript,
  sceneSeconds,
  scriptProblem,
  storedScenes,
  type AnimatedScene,
  type VideoKind,
} from "@/lib/animated-video";
import { videoAllowance, type PlanId } from "@/lib/plans";
import { MAX_VIDEO_PROMPT_LENGTH, VIDEO_STYLE_IDS } from "@/lib/video-rules";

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
  kind: VideoKind;
  /** The drawn scenes of an "animated" video; empty for AI video. */
  scenes: AnimatedScene[];
};

export type VideoStudio = {
  videos: VideoItem[];
  plan: PlanId;
  /** null when the account has no daily limit (the app owner). */
  dailyLimit: number | null;
  maxSeconds: number;
  usedToday: number;
  /** Most scenes one drawn video may have. */
  maxScenes: number;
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
    const { plan, isOwner } = await getAccess(supabase, userId);
    const allowance = videoAllowance(plan, isOwner);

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
      dailyLimit: allowance.dailyLimit,
      maxSeconds: allowance.maxSeconds,
      maxScenes: maxScenesFor(allowance.maxSeconds),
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
        kind: row.kind === "animated" ? "animated" : "ai",
        scenes: row.kind === "animated" ? storedScenes(row.storyboard) : [],
        clips: (scenes ?? []).flatMap((scene) => {
          const url =
            scene.video_id === row.id && scene.storage_path ? urls.get(scene.storage_path) : null;
          return url ? [url] : [];
        }),
      })),
    };
  });

export type CreateVideoResult =
  | { ok: true; videoId: string; projectArtifactSaved?: boolean; warning?: string }
  | { ok: false; error: string; upgrade?: true };

/** Saves a video drawn in the browser from the person's own script: no AI, nothing to wait for. */
export const createVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) =>
    z
      .object({
        script: z.string().trim().min(1).max(MAX_SCRIPT_LENGTH),
        style: z.enum(VIDEO_STYLE_IDS),
        projectId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<CreateVideoResult> => {
    const { supabase, userId } = context;
    const { plan, isOwner } = await getAccess(supabase, userId);
    const allowance = videoAllowance(plan, isOwner);
    const upgrade = plan === "standard" && !isOwner ? { upgrade: true as const } : {};

    if (data.projectId) {
      const { data: project, error: projectError } = await supabase.from("agent_projects")
        .select("id,status").eq("id", data.projectId).eq("user_id", userId).maybeSingle();
      if (projectError || !project) return { ok: false, error: "The selected project could not be found." };
      if (project.status !== "active") return { ok: false, error: "Archived projects are read-only. Restore this project before creating a storyboard." };
    }

    const scenes = parseScript(data.script);
    const maxScenes = maxScenesFor(allowance.maxSeconds);
    const problem = scriptProblem(data.script, maxScenes);
    if (problem)
      return { ok: false, error: problem, ...(scenes.length > maxScenes ? upgrade : {}) };

    const { count, error } = await supabase
      .from("videos")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .neq("status", "failed")
      .gte("created_at", startOfUtcDay());
    if (error) return { ok: false, error: "Your video allowance could not be checked." };
    const dailyLimit = allowance.dailyLimit;
    if (dailyLimit !== null && (count ?? 0) >= dailyLimit)
      return {
        ok: false,
        ...upgrade,
        error: `You’ve created today’s ${dailyLimit} videos. Your allowance refreshes tomorrow.`,
      };

    const first = scenes[0];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: savedVideo, error: saveError } = await supabaseAdmin.from("videos").insert({
      user_id: userId,
      kind: "animated",
      prompt: data.script.slice(0, MAX_VIDEO_PROMPT_LENGTH),
      title: (first?.heading || first?.narration || "Drawn video").slice(0, 80),
      style: data.style,
      storyboard: scenes,
      status: "completed",
      duration_seconds: scenes.length * sceneSeconds(),
      scene_count: scenes.length,
      scenes_done: scenes.length,
    }).select("id").single();
    if (saveError || !savedVideo) return { ok: false, error: "The video couldn’t be saved." };

    if (!data.projectId) return { ok: true, videoId: savedVideo.id };

    const { data: latestArtifact, error: versionError } = await supabaseAdmin.from("agent_artifacts")
      .select("version").eq("project_id", data.projectId).eq("name", "Drawn storyboard video")
      .order("version", { ascending: false }).limit(1);
    if (versionError) return {
      ok: true,
      videoId: savedVideo.id,
      warning: "The storyboard was created, but its project reference could not be checked.",
    };

    const { error: artifactError } = await supabaseAdmin.from("agent_artifacts").insert({
      project_id: data.projectId,
      user_id: userId,
      name: "Drawn storyboard video",
      kind: "video",
      external_url: "/videos",
      version: (latestArtifact?.[0]?.version ?? 0) + 1,
      created_by: "system",
      metadata: {
        video_id: savedVideo.id,
        style: data.style,
        duration_seconds: scenes.length * sceneSeconds(),
        scene_count: scenes.length,
        render_type: "browser-drawn-storyboard",
      },
    });
    return artifactError
      ? { ok: true, videoId: savedVideo.id, warning: "The storyboard was created, but the project reference could not be saved." }
      : { ok: true, videoId: savedVideo.id, projectArtifactSaved: true };
  });

export const deleteVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => z.object({ id: z.string().uuid() }).parse(input))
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
