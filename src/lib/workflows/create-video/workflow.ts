import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { z } from "zod";
import { finishVideo, loadVideo, renderScene, saveStoryboard, storyboardRequest } from "./steps";

export const createVideoWorkflow = createWorkflow({
  id: "create-video",
  version: "v1",
  description: "Turns one person's video idea into a multi-scene animated story.",
  input: z.object({ videoId: z.string().uuid() }),
}).handler(async (ctx) => {
  const video = await ctx.step("load-video", () => loadVideo(ctx.input.videoId), {
    meta: {
      title: "Load the video request",
      description:
        "Reads the idea, animation style and number of scenes the person asked for in the video studio.",
    },
  });

  const storyboard = await ctx.llm(storyboardRequest(video), {
    id: "write-storyboard",
    meta: {
      title: "Write the storyboard",
      description: `Asks the AI to split the idea into 15-second scenes with a short narration line each.
- Keeps the same characters and look in every scene.
- Asks for stylized animation only, never realistic footage.
- Leaves out real people, brands and harmful content.`,
    },
  });

  const scenes = await ctx.step(
    "save-storyboard",
    () => saveStoryboard(ctx.input.videoId, storyboard),
    {
      meta: {
        title: "Save the scenes",
        description:
          "Saves each scene of the storyboard and the video's title. If the storyboard can't be read, every scene uses the original idea instead.",
      },
    },
  );

  let interrupted = false;
  try {
    for (const scene of scenes) {
      await ctx.step(`scene-${scene.id}`, () => renderScene(scene.id), {
        timeout: 600000,
        retry: { maxAttempts: 4, backoff: "fixed", baseMs: 15000 },
        meta: {
          title: "Create one scene",
          description: `Creates one 15-second animated clip with sound and saves it to the person's library.
- Only one clip is created at a time, so it waits when another is in progress.
- A scene the AI refuses or fails to create is skipped.
- Picks up the same clip again after an interruption instead of paying for a new one.`,
          group: { id: "scenes", label: "Scenes" },
        },
      });
    }
  } catch {
    interrupted = true;
  }

  await ctx.step("finish-video", () => finishVideo(ctx.input.videoId), {
    retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
    meta: {
      title: "Finish the video",
      description:
        "Marks the video as ready when at least one scene was created, or as failed when none were.",
    },
  });
  return { interrupted };
});
