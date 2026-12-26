import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowUpRight, Clapperboard, Trash2, MessageSquare, Scissors } from "lucide-react";
import { toast } from "sonner";
import { LumquoLogo } from "@/components/lumquo-logo";
import { CreativeProviderSelector } from "@/components/creative-provider-selector";
import { AnimatedPlayer } from "@/components/animated-player";
import { ScenePlayer } from "@/components/scene-player";
import { UpgradeDialog } from "@/components/upgrade-dialog";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MAX_SCRIPT_LENGTH, parseScript, sceneSeconds, scriptProblem } from "@/lib/animated-video";
import { VIDEO_STYLES, type VideoStyleId } from "@/lib/video-rules";
import { createVideo, deleteVideo, listVideos, type VideoItem } from "@/lib/videos.functions";

export const Route = createFileRoute("/_authenticated/videos")({
  head: () => ({
    meta: [
      { title: "Video studio — Lumquo" },
      {
        name: "description",
        content: "Turn a short script into a scene-by-scene animated storyboard, drawn right in your browser.",
      },
      { property: "og:title", content: "Lumquo video studio" },
      {
        property: "og:description",
        content: "Write one sentence per scene and watch it become a browser-drawn animated storyboard.",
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
  const [script, setScript] = useState("");
  const [style, setStyle] = useState<VideoStyleId>(VIDEO_STYLES[0].id);
  const [formError, setFormError] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [videoToDelete, setVideoToDelete] = useState<VideoItem | null>(null);

  const studio = useQuery({ queryKey: ["videos"], queryFn: () => load() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["videos"] });

  const createMutation = useMutation({
    mutationFn: () => create({ data: { script: script.trim(), style } }),
    onSuccess: (result) => {
      if (result.ok) {
        setScript("");
        setFormError(null);
        toast.success("Your video is ready.");
      } else {
        setFormError(result.error);
        if (result.upgrade) setUpgradeOpen(true);
      }
      void refresh();
    },
    onError: () => setFormError("The video couldn’t be saved. Please try again."),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => {
      setVideoToDelete(null);
      void refresh();
      toast.success("Video deleted.");
    },
    onError: () => toast.error("The video couldn’t be deleted. Please try again."),
  });

  const data = studio.data;
  const plan = data?.plan ?? "standard";
  const maxScenes = data?.maxScenes ?? 4;
  const sceneCount = parseScript(script).length;
  const unlimited = data?.dailyLimit === null;
  const left =
    data && data.dailyLimit !== null ? Math.max(0, data.dailyLimit - data.usedToday) : null;

  function submit() {
    const problem = scriptProblem(script, maxScenes);
    if (problem) return setFormError(problem);
    setFormError(null);
    createMutation.mutate();
  }

  return (
    <main className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-4 border-b border-border/60 bg-background/85 px-5 backdrop-blur-xl sm:px-8">
        <Link to="/" aria-label="Lumquo home">
          <LumquoLogo />
        </Link>
        <nav aria-label="Workspace navigation" className="flex items-center gap-1 rounded-xl border border-border/70 bg-card/70 p-1">
          <Link to="/chat" className="flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <MessageSquare className="size-3.5" /><span className="hidden sm:inline">Chat</span>
          </Link>
          <Link to="/videos" aria-current="page" className="flex h-9 items-center gap-2 rounded-lg bg-primary/10 px-3 text-xs font-semibold text-primary">
            <Clapperboard className="size-3.5" /><span className="hidden sm:inline">Studio</span>
          </Link>
          <Link to="/editor" search={{ projectId: undefined }} className="flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <Scissors className="size-3.5" /><span className="hidden sm:inline">Editor</span>
          </Link>
        </nav>
      </header>

      <div className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <section className="pt-10 sm:pt-14">
          <p className="text-[10px] font-medium uppercase tracking-[0.28em] text-primary">
            Video studio
          </p>
          <h1 className="mt-3 max-w-2xl font-display text-4xl tracking-[-0.035em] sm:text-5xl">
            Give an idea <em className="font-normal text-primary">motion.</em>
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
            Your script, animated in your browser. No AI video credits. No adult or graphic content.
          </p>
        </section>

        <div className="mt-8">
          <CreativeProviderSelector />
        </div>

        <section className="mx-auto mt-9 max-w-4xl rounded-2xl border border-border/80 bg-card/90 p-5 shadow-2xl shadow-black/10 sm:p-7">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor="video-script" className="text-xs font-medium text-muted-foreground">
              Your script — one scene per line
            </label>
            <span
              className={cn(
                "shrink-0 text-xs text-muted-foreground",
                sceneCount > maxScenes && "text-destructive",
              )}
            >
              {sceneCount} of {maxScenes} scenes
            </span>
          </div>
          <Textarea
            id="video-script"
            value={script}
            maxLength={MAX_SCRIPT_LENGTH}
            onChange={(event) => setScript(event.target.value)}
            placeholder={
              "What if it was −100°C for ten years?\nThe oceans would freeze from the top down.\nPenguins would be the last ones smiling."
            }
            className="mt-2 min-h-36 resize-y border-border bg-background text-base"
          />
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            {sceneCount * sceneSeconds()} seconds · More lines make a longer story.
            Each line is 15 seconds: 4 lines = 1 minute; 32 lines = 8 minutes.
          </p>
          {sceneCount === 1 && (
            <p className="mt-2 text-xs leading-5 text-primary">
              One line makes a 15-second scene, not a full story. Add more lines to continue it.
            </p>
          )}
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            <Link to="/chat" className="text-primary hover:underline">
              Need a script? Ask Lumquo in chat
            </Link>
          </p>
          <details className="mt-3 text-xs leading-5 text-muted-foreground">
            <summary className="cursor-pointer">Script tips</summary>
            <p className="mt-2">
              Write the narration, not just a question. Keep each line short enough to read in
              15 seconds. Lumquo chooses the setting and figures, or specify them:
              <span className="text-foreground"> sentence | ocean | 🐋 | title</span>.
            </p>
          </details>

          <p className="mt-6 text-xs font-medium text-muted-foreground">Look</p>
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

          {formError && (
            <p role="alert" className="mt-5 text-sm leading-6 text-destructive">
              {formError}
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {unlimited
                ? `Unlimited videos · up to ${data?.maxSeconds ?? 480} seconds (${maxScenes} scenes)`
                : left === null
                  ? "Checking today’s allowance…"
                  : `${left} of ${data?.dailyLimit} videos left today · up to ${data?.maxSeconds ?? 60} seconds (${maxScenes} scenes) · resets daily at midnight UTC`}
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
              disabled={createMutation.isPending || left === 0 || !script.trim()}
              onClick={submit}
            >
              <Clapperboard className="size-4" />
              {createMutation.isPending ? "Saving…" : "Create video"}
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
              Nothing here yet. Your first video will appear here as soon as you create it.
            </p>
          ) : (
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              {data.videos.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  deleting={deleteMutation.isPending && deleteMutation.variables === video.id}
                  onDelete={() => setVideoToDelete(video)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
      <AlertDialog open={videoToDelete !== null} onOpenChange={(open) => {
        if (!open && !deleteMutation.isPending) setVideoToDelete(null);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this video?</AlertDialogTitle>
            <AlertDialogDescription>
              “{videoToDelete?.title}” will be permanently deleted. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (videoToDelete) deleteMutation.mutate(videoToDelete.id);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete video"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
      {video.scenes.length > 0 ? (
        <AnimatedPlayer scenes={video.scenes} style={video.style} title={video.title} />
      ) : video.clips.length > 0 ? (
        <ScenePlayer clips={video.clips} title={video.title} />
      ) : (
        <div className="grid aspect-video place-items-center bg-secondary px-6 text-center text-sm text-muted-foreground">
          {video.status === "failed"
            ? (video.error ?? "This video couldn’t be created.")
            : "This video was never finished."}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 p-4">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium">{video.title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {style} ·{" "}
            {video.status === "failed"
              ? "Not created"
              : `${video.sceneCount} ${video.sceneCount === 1 ? "scene" : "scenes"} · ${video.scenes.length ? video.scenes.length * sceneSeconds() : video.durationSeconds} seconds`}
          </p>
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
