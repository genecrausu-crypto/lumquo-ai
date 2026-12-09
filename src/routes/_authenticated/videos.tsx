import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowLeft, ArrowUpRight, Clapperboard, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { LumquoLogo } from "@/components/lumquo-logo";
import { ScenePlayer } from "@/components/scene-player";
import { UpgradeDialog } from "@/components/upgrade-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  MAX_VIDEO_PROMPT_LENGTH,
  VIDEO_LENGTHS,
  VIDEO_STYLES,
  videoPromptProblem,
  type VideoStyleId,
} from "@/lib/video-rules";
import { createVideo, deleteVideo, listVideos, type VideoItem } from "@/lib/videos.functions";

export const Route = createFileRoute("/_authenticated/videos")({
  head: () => ({
    meta: [
      { title: "Video studio — Lumquo" },
      {
        name: "description",
        content: "Turn an idea into a short animated story with Lumquo's video studio.",
      },
      { property: "og:title", content: "Lumquo video studio" },
      {
        property: "og:description",
        content: "Describe an idea and watch it become a multi-scene animated video.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: VideoStudioPage,
});

function VideoStudioPage() {
  const queryClient = useQueryClient();
  const load = useServerFn(listVideos);
  const create = useServerFn(createVideo);
  const remove = useServerFn(deleteVideo);
  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState<VideoStyleId>(VIDEO_STYLES[0].id);
  const [seconds, setSeconds] = useState<number>(30);
  const [formError, setFormError] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const studio = useQuery({
    queryKey: ["videos"],
    queryFn: () => load(),
    refetchInterval: (query) =>
      query.state.data?.videos.some((video) => video.status === "pending") ? 8000 : false,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["videos"] });

  const createMutation = useMutation({
    mutationFn: () => create({ data: { prompt: prompt.trim(), style, durationSeconds: seconds } }),
    onSuccess: (result) => {
      if (result.ok) {
        setPrompt("");
        setFormError(null);
        toast.success("Your video is being created.");
      } else {
        setFormError(result.error);
        if (result.upgrade) setUpgradeOpen(true);
      }
      void refresh();
    },
    onError: () => setFormError("The video couldn’t be started. Please try again."),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => void refresh(),
  });

  const data = studio.data;
  const plan = data?.plan ?? "standard";
  const maxSeconds = data?.maxSeconds ?? 60;
  const unlimited = data?.dailyLimit === null;
  const left =
    data && data.dailyLimit !== null ? Math.max(0, data.dailyLimit - data.usedToday) : null;
  const busy = data?.videos.some((video) => video.status === "pending") ?? false;

  function submit() {
    const problem = videoPromptProblem(prompt);
    if (problem) return setFormError(problem);
    setFormError(null);
    createMutation.mutate();
  }

  return (
    <main className="min-h-dvh bg-background">
      <header className="mx-auto flex h-20 max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link to="/" aria-label="Lumquo home">
          <LumquoLogo />
        </Link>
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link to="/chat">
            <ArrowLeft className="size-3.5" /> Back to chat
          </Link>
        </Button>
      </header>

      <div className="mx-auto max-w-5xl px-5 pb-24 sm:px-8">
        <section className="pt-8 text-center sm:pt-14">
          <p className="text-[10px] font-medium uppercase tracking-[0.28em] text-primary">
            Video studio
          </p>
          <h1 className="mt-4 font-display text-4xl tracking-[-0.025em] sm:text-6xl">
            Give an idea <em className="font-normal text-primary">motion.</em>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-muted-foreground">
            Describe a question or a story. Lumquo writes the scenes, narrates them and animates
            each one — always as stylized animation, never imitation footage.
          </p>
        </section>

        <section className="mx-auto mt-10 max-w-3xl rounded-3xl border border-border bg-card p-5 shadow-xl sm:p-7">
          <label htmlFor="video-idea" className="text-xs font-medium text-muted-foreground">
            Your idea
          </label>
          <Textarea
            id="video-idea"
            value={prompt}
            maxLength={MAX_VIDEO_PROMPT_LENGTH}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="What if it was −100°C for ten years?"
            className="mt-2 min-h-24 resize-none border-border bg-background text-base"
          />

          <p className="mt-6 text-xs font-medium text-muted-foreground">Animation style</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {VIDEO_STYLES.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={style === item.id}
                onClick={() => setStyle(item.id)}
                className={cn(
                  "rounded-xl border border-border p-3 text-left transition-colors hover:border-primary/50",
                  style === item.id && "border-primary bg-accent",
                )}
              >
                <span className="block text-sm font-medium">{item.name}</span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {item.description}
                </span>
              </button>
            ))}
          </div>

          <p className="mt-6 text-xs font-medium text-muted-foreground">Length</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {VIDEO_LENGTHS.map((length) => {
              const locked = length.seconds > maxSeconds;
              return (
                <button
                  key={length.seconds}
                  type="button"
                  aria-pressed={seconds === length.seconds}
                  aria-label={locked ? `${length.label} (Premium)` : length.label}
                  onClick={() => (locked ? setUpgradeOpen(true) : setSeconds(length.seconds))}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full border border-border px-3.5 py-2 text-xs transition-colors hover:border-primary/50",
                    seconds === length.seconds && "border-primary bg-accent",
                    locked && "text-muted-foreground",
                  )}
                >
                  {locked && <Lock className="size-3" />}
                  {length.label}
                </button>
              );
            })}
          </div>

          {formError && (
            <p role="alert" className="mt-5 text-sm leading-6 text-destructive">
              {formError}
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {unlimited
                ? `Unlimited videos · up to ${maxSeconds / 60} min`
                : left === null
                  ? "Checking today’s allowance…"
                  : `${left} of ${data?.dailyLimit} ${data?.dailyLimit === 1 ? "video" : "videos"} left today · up to ${maxSeconds / 60} min`}
              {plan === "standard" && !unlimited && (
                <button
                  type="button"
                  className="ml-2 inline-flex items-center gap-1 text-primary hover:underline"
                  onClick={() => setUpgradeOpen(true)}
                >
                  Get more with Premium <ArrowUpRight className="size-3" />
                </button>
              )}
            </p>
            <Button
              className="rounded-full px-6"
              disabled={createMutation.isPending || busy || left === 0 || !prompt.trim()}
              onClick={submit}
            >
              <Clapperboard className="size-4" />
              {createMutation.isPending ? "Starting…" : busy ? "Video in progress" : "Create video"}
            </Button>
          </div>
        </section>

        <section className="mt-16">
          <h2 className="font-display text-3xl tracking-[-0.02em]">Your videos</h2>
          {studio.isLoading ? (
            <p className="mt-6 text-sm text-muted-foreground">Opening your library…</p>
          ) : studio.isError ? (
            <p role="alert" className="mt-6 text-sm text-destructive">
              Your videos could not be loaded. Please refresh the page.
            </p>
          ) : !data?.videos.length ? (
            <p className="mt-6 rounded-2xl border border-border p-8 text-center text-sm text-muted-foreground">
              Nothing here yet. Your first video will appear the moment its first scene is ready.
            </p>
          ) : (
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              {data.videos.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  deleting={deleteMutation.isPending && deleteMutation.variables === video.id}
                  onDelete={() => deleteMutation.mutate(video.id)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
      <UpgradeDialog open={upgradeOpen} onOpenChange={setUpgradeOpen} plan={plan} />
    </main>
  );
}

function VideoCard({
  video,
  deleting,
  onDelete,
}: {
  video: VideoItem;
  deleting: boolean;
  onDelete: () => void;
}) {
  const style = VIDEO_STYLES.find((item) => item.id === video.style)?.name ?? "Animation";
  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card">
      {video.clips.length > 0 ? (
        <ScenePlayer clips={video.clips} title={video.title} />
      ) : (
        <div className="grid aspect-video place-items-center bg-secondary px-6 text-center text-sm text-muted-foreground">
          {video.status === "failed"
            ? (video.error ?? "This video couldn’t be created.")
            : "Writing the storyboard and animating the first scene…"}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 p-4">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium">{video.title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {style} ·{" "}
            {video.status === "pending"
              ? `Scene ${Math.min(video.scenesDone + 1, video.sceneCount)} of ${video.sceneCount} in progress`
              : video.status === "failed"
                ? "Not created"
                : `${video.scenesDone} ${video.scenesDone === 1 ? "scene" : "scenes"} · ${video.scenesDone * 15} sec`}
          </p>
          {video.status === "pending" && (
            <div
              role="progressbar"
              aria-label="Video progress"
              aria-valuemin={0}
              aria-valuemax={video.sceneCount}
              aria-valuenow={video.scenesDone}
              className="mt-3 h-1 overflow-hidden rounded-full bg-secondary"
            >
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${(video.scenesDone / video.sceneCount) * 100}%` }}
              />
            </div>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Delete ${video.title}`}
          disabled={deleting}
          className="size-8 text-muted-foreground"
          onClick={onDelete}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </article>
  );
}
