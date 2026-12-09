import { downloadVideo, GatewayError, generateVideo, getVideo } from "@lovable.dev/ai-gateway";
import { z } from "zod";
import { buildScenePrompt, SCENE_SECONDS, styleLook, VIDEO_SYSTEM_RULES } from "@/lib/video-rules";

const BUCKET = "videos";
const STEP_BUDGET_MS = 8.5 * 60_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function loadVideo(videoId: string) {
  const db = await admin();
  const { data, error } = await db
    .from("videos")
    .select("prompt,style,scene_count")
    .eq("id", videoId)
    .single();
  if (error || !data) throw new Error("Video request not found");
  return { prompt: data.prompt, style: data.style, sceneCount: data.scene_count };
}

export function storyboardRequest(video: { prompt: string; style: string; sceneCount: number }) {
  return {
    model: "openai/gpt-6-astra",
    maxTokens: 12_000,
    system: `You are a storyboard writer for short animated explainer videos. ${VIDEO_SYSTEM_RULES} Reply with JSON only.`,
    prompt: `Write a storyboard of exactly ${video.sceneCount} scenes, each ${SCENE_SECONDS} seconds long, for this idea:\n"""${video.prompt}"""\n\nThe look is ${styleLook(video.style)}.\nEach scene is created separately by a video model that sees only that scene's text, so every scene must fully re-describe the recurring characters, setting and colors in the same words. Each scene text has under 90 words: what is seen and how it moves, then "A calm narrator says: <one sentence of at most 28 words>" with no quotation marks. The narration should flow from scene to scene as one story with a hook at the start and a satisfying ending.\n\nReturn only JSON in this shape: {"title":"short title","scenes":["scene 1 text","scene 2 text"]}`,
  };
}

const storyboardSchema = z.object({
  title: z.string().min(1).max(120),
  scenes: z.array(z.string().min(10)).min(1),
});

export async function saveStoryboard(videoId: string, storyboard: string) {
  const db = await admin();
  const { data: video, error } = await db
    .from("videos")
    .select("user_id,prompt,scene_count")
    .eq("id", videoId)
    .single();
  if (error || !video) throw new Error("Video request not found");

  const { data: existing } = await db
    .from("video_scenes")
    .select("id,position")
    .eq("video_id", videoId)
    .order("position");
  if (existing?.length) return existing.map((scene) => ({ id: scene.id }));

  let title: string | null = null;
  let texts: string[] = [];
  try {
    const start = storyboard.indexOf("{");
    const end = storyboard.lastIndexOf("}");
    const parsed = storyboardSchema.parse(JSON.parse(storyboard.slice(start, end + 1)));
    title = parsed.title;
    texts = parsed.scenes.slice(0, video.scene_count);
  } catch (parseError) {
    console.error("Storyboard could not be read", videoId, parseError);
  }
  while (texts.length < video.scene_count)
    texts.push(`${video.prompt} (part ${texts.length + 1} of ${video.scene_count})`);

  const { data: saved, error: saveError } = await db
    .from("video_scenes")
    .insert(
      texts.map((prompt, position) => ({
        video_id: videoId,
        user_id: video.user_id,
        position,
        prompt,
      })),
    )
    .select("id,position");
  if (saveError || !saved) throw new Error("Scenes could not be saved");
  if (title) await db.from("videos").update({ title }).eq("id", videoId);
  return saved.sort((a, b) => a.position - b.position).map((scene) => ({ id: scene.id }));
}

const jobSchema = z.object({
  id: z.string(),
  status: z.enum(["queued", "in_progress", "completed", "failed"]),
});

export async function renderScene(sceneId: string) {
  const started = Date.now();
  const db = await admin();
  const { data: scene, error } = await db
    .from("video_scenes")
    .select("id,video_id,user_id,position,prompt,status,job_id")
    .eq("id", sceneId)
    .single();
  if (error || !scene) throw new Error("Scene not found");
  if (scene.status === "completed" || scene.status === "failed") return { status: scene.status };

  const { data: video } = await db
    .from("videos")
    .select("style,status")
    .eq("id", scene.video_id)
    .maybeSingle();
  // The person deleted the video while it was being created.
  if (!video) return { status: "skipped" };

  const setScene = (values: { status?: string; job_id?: string; storage_path?: string }) =>
    db
      .from("video_scenes")
      .update({ ...values, updated_at: new Date().toISOString() })
      .eq("id", sceneId);

  let jobId = scene.job_id;
  while (!jobId) {
    try {
      const job = await generateVideo({
        model: "google/gemini-omni-1.2-flash",
        input: buildScenePrompt(scene.prompt, video.style),
        response_format: {
          type: "video",
          duration: `${SCENE_SECONDS}s`,
          resolution: "720p",
          aspect_ratio: "16:9",
        },
      });
      jobId = job.id;
      await setScene({ status: "pending", job_id: job.id });
    } catch (startError) {
      if (startError instanceof GatewayError && startError.code === "rate_limited") {
        // Another clip is being created; wait for the slot instead of failing.
        if (Date.now() - started > STEP_BUDGET_MS) throw startError;
        await wait(20_000);
        continue;
      }
      if (startError instanceof GatewayError && startError.code === "request_rejected") {
        console.error("Scene refused", sceneId, startError.toJSON());
        await setScene({ status: "failed" });
        return { status: "failed" };
      }
      throw startError;
    }
  }

  const activeJob: string = jobId;
  while (true) {
    const job = jobSchema.parse(await getVideo(activeJob));
    if (job.status === "failed") {
      console.error("Scene failed", sceneId, job);
      await setScene({ status: "failed" });
      return { status: "failed" };
    }
    if (job.status === "completed") break;
    if (Date.now() - started > STEP_BUDGET_MS) throw new Error("Scene is still being created");
    await wait(10_000);
  }

  const file = await (await downloadVideo(activeJob)).blob();
  const path = `${scene.user_id}/${scene.video_id}/${scene.position}.mp4`;
  const { error: uploadError } = await db.storage
    .from(BUCKET)
    .upload(path, file, { contentType: "video/mp4", upsert: true });
  if (uploadError) throw new Error(`Scene could not be saved: ${uploadError.message}`);
  await setScene({ status: "completed", storage_path: path });

  const { count } = await db
    .from("video_scenes")
    .select("id", { count: "exact", head: true })
    .eq("video_id", scene.video_id)
    .eq("status", "completed");
  await db
    .from("videos")
    .update({ scenes_done: count ?? 0, updated_at: new Date().toISOString() })
    .eq("id", scene.video_id);
  return { status: "completed" };
}

export async function finishVideo(videoId: string) {
  const db = await admin();
  const { count } = await db
    .from("video_scenes")
    .select("id", { count: "exact", head: true })
    .eq("video_id", videoId)
    .eq("status", "completed");
  const done = count ?? 0;
  await db
    .from("videos")
    .update({
      status: done > 0 ? "completed" : "failed",
      scenes_done: done,
      error:
        done > 0 ? null : "This video couldn’t be created. Try describing the idea differently.",
      updated_at: new Date().toISOString(),
    })
    .eq("id", videoId);
  return { scenes: done };
}
