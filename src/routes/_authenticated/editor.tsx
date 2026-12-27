import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  MessageSquare,
  Clapperboard,
  Scissors,
  ArrowUp,
  Download,
  Film,
  ImageIcon,
  Music,
  Pause,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { LumquoLogo } from "@/components/lumquo-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { deliverFile } from "@/lib/download";
import { EDIT_H, EDIT_W, EditorPlayer, recordingType } from "@/lib/editor-player";
import {
  clampTrim,
  clipLength,
  DEFAULT_PHOTO_SECONDS,
  drawnClips,
  editorContentProblem,
  formatTime,
  moveClip,
  totalLength,
  type EditorClip,
} from "@/lib/editor-timeline";
import { cn } from "@/lib/utils";
import { listVideos, type VideoItem } from "@/lib/videos.functions";
import { sceneSeconds } from "@/lib/animated-video";
import { latestSceneAssets, splitShortScenes } from "@/lib/shorts-export";

export const Route = createFileRoute("/_authenticated/editor")({
  validateSearch: (search: Record<string, unknown>) => ({
    projectId: typeof search["projectId"] === "string" ? search["projectId"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Video editor — Lumquo" },
      {
        name: "description",
        content: "Trim and join your clips, add text, photos and music — free, on your own device.",
      },
      { property: "og:title", content: "Lumquo video editor" },
      {
        property: "og:description",
        content: "A free video editor that works in your browser. Nothing is uploaded.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: EditorPage,
});

const POSITIONS = [
  { id: "top", label: "Top" },
  { id: "middle", label: "Middle" },
  { id: "bottom", label: "Bottom" },
] as const;

function videoDuration(url: string) {
  return new Promise<number>((resolve) => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration)) return resolve(probe.duration);
      // Some recordings only report their length after jumping to the end.
      probe.ondurationchange = () => {
        if (Number.isFinite(probe.duration)) resolve(probe.duration);
      };
      probe.currentTime = 1e7;
    };
    probe.onerror = () => resolve(0);
    probe.src = url;
  });
}

function EditorPage() {
  const { projectId } = Route.useSearch();
  const loadVideos = useServerFn(listVideos);
  const library = useQuery({ queryKey: ["videos"], queryFn: () => loadVideos() });
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<EditorPlayer | null>(null);
  const [clips, setClips] = useState<EditorClip[]>([]);
  const [music, setMusic] = useState<{ name: string; url: string } | null>(null);
  const [clipVolume, setClipVolume] = useState(100);
  const [musicVolume, setMusicVolume] = useState(60);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ blob: Blob; name: string } | null>(null);
  const total = totalLength(clips);
  const [canRecord, setCanRecord] = useState(false);
  const [loadingProjectAssets, setLoadingProjectAssets] = useState(false);
  const [projectAssetsImported, setProjectAssetsImported] = useState(0);
  const contentProblem = editorContentProblem(clips);
  useEffect(() => setCanRecord(recordingType() !== null), []);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    const localUrls: string[] = [];
    async function importProjectImages() {
      setLoadingProjectAssets(true);
      setProjectAssetsImported(0);
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error("Please sign in again.");
        const response = await fetch("/api/agent/workspace", {
          headers: { Authorization: "Bearer " + token },
        });
        const data = await response.json() as {
          error?: string;
          projects?: Array<{
            id: string;
            metadata?: Record<string, unknown>;
          }>;
          artifacts?: Array<{
            id: string;
            project_id: string;
            name: string;
            kind: string;
            version: number;
            signed_url?: string | null;
            metadata?: Record<string, unknown>;
          }>;
        };
        if (!response.ok) throw new Error(data.error ?? "Project assets could not be loaded.");
        const project = (data.projects ?? []).find((item) => item.id === projectId);
        const script = typeof project?.metadata?.["short_script"] === "string" ? project.metadata["short_script"] : "";
        const narrationByScene = splitShortScenes(script);
        const assets = latestSceneAssets((data.artifacts ?? [])
          .filter((artifact) => artifact.project_id === projectId && artifact.kind === "image" && artifact.signed_url));
        const imported: EditorClip[] = [];
        for (const { asset, sceneIndex } of assets) {
          if (!asset.signed_url) continue;
          const imageResponse = await fetch(asset.signed_url);
          if (!imageResponse.ok) continue;
          const blob = await imageResponse.blob();
          const url = URL.createObjectURL(blob);
          localUrls.push(url);
          imported.push({
            id: "project-artifact-" + asset.id,
            kind: "photo",
            name: asset.name,
            url,
            duration: 0,
            start: 0,
            end: 0,
            photoSeconds: sceneSeconds(),
            text: narrationByScene[sceneIndex - 1] ?? "",
            textPosition: "bottom",
          });
        }
        if (cancelled) return;
        if (imported.length) {
          setProjectAssetsImported(imported.length);
          setClips((current) => [...current, ...imported]);
          toast.success("Imported " + imported.length + " project scene visuals into the editor.");
        } else {
          toast.message("No project scene images were available to import.");
        }
      } catch (error) {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "Project images could not be imported.");
      } finally {
        if (!cancelled) setLoadingProjectAssets(false);
      }
    }
    void importProjectImages();
    return () => {
      cancelled = true;
      for (const url of localUrls) URL.revokeObjectURL(url);
    };
  }, [projectId]);

  useEffect(() => {
    if (!canvas.current) return;
    const instance = new EditorPlayer(canvas.current);
    let shown = 0;
    instance.onChange = (now, isPlaying) => {
      setPlaying(isPlaying);
      // Updating the clock a few times a second keeps the page smooth.
      if (!isPlaying || performance.now() - shown > 150) {
        shown = performance.now();
        setTime(now);
      }
    };
    player.current = instance;
    return () => instance.destroy();
  }, []);
  useEffect(() => player.current?.setClips(clips), [clips]);
  useEffect(() => player.current?.setMusic(music?.url ?? null), [music]);
  useEffect(
    () => player.current?.setVolumes(clipVolume / 100, musicVolume / 100),
    [clipVolume, musicVolume],
  );

  function change(next: EditorClip[] | ((current: EditorClip[]) => EditorClip[])) {
    setResult(null);
    setClips(next);
  }
  const update = (id: string, values: Partial<EditorClip>) =>
    change((current) => current.map((clip) => (clip.id === id ? { ...clip, ...values } : clip)));

  function addLumquoVideo(video: VideoItem) {
    const added = drawnClips(video.scenes, video.style);
    const problem = editorContentProblem(added);
    if (problem) return void toast.error(problem);
    change((current) => [...current, ...added]);
    toast.success(`Added ${added.length} scenes. Your original video stays unchanged.`);
  }

  async function addFiles(files: FileList | null) {
    const added: EditorClip[] = [];
    for (const file of Array.from(files ?? [])) {
      const url = URL.createObjectURL(file);
      const base = {
        id: crypto.randomUUID(),
        name: file.name,
        url,
        text: "",
        textPosition: "bottom" as const,
        photoSeconds: DEFAULT_PHOTO_SECONDS,
      };
      if (file.type.startsWith("image/"))
        added.push({ ...base, kind: "photo", duration: 0, start: 0, end: 0 });
      else if (file.type.startsWith("video/")) {
        const duration = await videoDuration(url);
        if (duration > 0) added.push({ ...base, kind: "video", duration, start: 0, end: duration });
        else {
          URL.revokeObjectURL(url);
          toast.error(`${file.name} can’t be played by this browser.`);
        }
      }
    }
    if (added.length) change((current) => [...current, ...added]);
  }

  async function save() {
    if (!player.current) return;
    if (contentProblem) return void toast.error(contentProblem);
    setSaving(true);
    setResult(null);
    try {
      const blob = await player.current.record();
      if (!blob) {
        toast.error("Saving was stopped before the video finished.");
        return;
      }
      setResult({ blob, name: `lumquo-edit.${blob.type.includes("mp4") ? "mp4" : "webm"}` });
    } catch {
      toast.error("This edit could not be saved by your browser.");
    } finally {
      setSaving(false);
    }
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
          <Link to="/videos" className="flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <Clapperboard className="size-3.5" /><span className="hidden sm:inline">Studio</span>
          </Link>
          <Link to="/editor" search={{ projectId }} aria-current="page" className="flex h-9 items-center gap-2 rounded-lg bg-primary/10 px-3 text-xs font-semibold text-primary">
            <Scissors className="size-3.5" /><span className="hidden sm:inline">Editor</span>
          </Link>
        </nav>
      </header>

      <div className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <section className="pt-9 sm:pt-12">
          <p className="text-[10px] font-medium uppercase tracking-[0.28em] text-primary">
            Video editor · free
          </p>
          <h1 className="mt-4 font-display text-4xl tracking-[-0.025em] sm:text-5xl">
            Cut it <em className="font-normal text-primary">your way.</em>
          </h1>
          {projectId && (
            <p role="status" className="mt-3 text-xs text-muted-foreground">
              {loadingProjectAssets
                ? "Importing project images into this browser…"
                : projectAssetsImported > 0
                  ? projectAssetsImported + " project scene images imported. Add narration, captions or music, then export locally."
                  : "No project scene images were imported."}
            </p>
          )}
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
            Trim and join your clips, add photos, text and music. Everything happens on your device:
            nothing is uploaded and no AI is involved.
          </p>
        </section>

        <section className="mt-8 rounded-2xl border border-border/80 bg-card/90 p-5 shadow-xl shadow-black/10">
          <h2 className="font-display text-2xl">Your Lumquo videos</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            Add a saved story as editable scenes. Trim, reorder, change text, and add music.
            Originals stay unchanged. Browser narration is not included in exported files; add music
            or your own recorded narration as an audio file.
          </p>
          {library.isPending ? <p className="mt-4 text-sm text-muted-foreground">Loading your videos…</p> :
            library.isError ? <p role="alert" className="mt-4 text-sm text-destructive">Your videos couldn’t be loaded.</p> :
            !library.data?.videos.some((video) => video.scenes.length > 0) ?
              <p className="mt-4 text-sm text-muted-foreground">Create a story in the Video studio to add it here.</p> :
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {library.data.videos.filter((video) => video.scenes.length > 0).map((video) => (
                  <div key={video.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{video.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{video.scenes.length} scenes</p>
                    </div>
                    <Button variant="outline" size="sm" disabled={saving} aria-label={`Add ${video.title} to edit`} onClick={() => addLumquoVideo(video)}>Add to edit</Button>
                  </div>
                ))}
              </div>
          }
        </section>

        <section className="mt-8 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-2xl shadow-black/10">
          <div className="relative">
            <canvas
              ref={canvas}
              width={EDIT_W}
              height={EDIT_H}
              role="img"
              aria-label="Preview of your edit"
              className="block aspect-video w-full bg-black"
            />
            {!clips.length && (
              <label className="absolute inset-0 grid cursor-pointer place-items-center text-center text-sm text-muted-foreground hover:text-foreground">
                <span>
                  <Plus className="mx-auto mb-3 size-8 text-primary" />
                  Add your first video or photo
                </span>
                <input
                  type="file"
                  accept="video/*,image/*"
                  multiple
                  className="sr-only"
                  onChange={(event) => {
                    void addFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 p-4">
            <Button
              size="icon"
              className="rounded-full"
              aria-label={playing ? "Pause" : "Play"}
              disabled={!clips.length || saving}
              onClick={() => (playing ? player.current?.pause() : player.current?.play())}
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </Button>
            <Slider
              aria-label="Position in the video"
              min={0}
              max={Math.max(total, 0.1)}
              step={0.05}
              value={[Math.min(time, total)]}
              disabled={!clips.length || saving}
              onValueChange={([value]) => player.current?.seek(value ?? 0)}
            />
            <p className="text-xs tabular-nums text-muted-foreground">
              {formatTime(time)} / {formatTime(total)}
            </p>
          </div>
        </section>

        <section className="mt-10">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <h2 className="font-display text-2xl tracking-[-0.02em]">Clips</h2>
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <label className="cursor-pointer">
                <Plus className="size-3.5" /> Add videos or photos
                <input
                  type="file"
                  accept="video/*,image/*"
                  multiple
                  className="sr-only"
                  disabled={saving}
                  onChange={(event) => {
                    void addFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
            </Button>
          </div>
          {!clips.length ? (
            <p className="mt-4 rounded-2xl border border-border p-8 text-center text-sm text-muted-foreground">
              Your clips play in the order they appear here. Add two or more to join them.
            </p>
          ) : (
            <ol className="mt-4 space-y-3">
              {clips.map((clip, index) => (
                <li key={clip.id} className="rounded-2xl border border-border bg-card p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                    <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
                      {clip.kind !== "photo" ? (
                        <Film className="size-4 shrink-0 text-primary" />
                      ) : (
                        <ImageIcon className="size-4 shrink-0 text-primary" />
                      )}
                      <span className="truncate">
                        {index + 1}. {clip.name}
                      </span>
                      <span className="shrink-0 text-xs font-normal text-muted-foreground">
                        {clipLength(clip).toFixed(1)} sec
                      </span>
                    </p>
                    <div className="flex shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Move ${clip.name} earlier`}
                        disabled={index === 0 || saving}
                        onClick={() => change((current) => moveClip(current, index, -1))}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Move ${clip.name} later`}
                        disabled={index === clips.length - 1 || saving}
                        onClick={() => change((current) => moveClip(current, index, 1))}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground"
                        aria-label={`Remove ${clip.name}`}
                        disabled={saving}
                        onClick={() => {
                          if (clip.url) URL.revokeObjectURL(clip.url);
                          change((current) => current.filter((item) => item.id !== clip.id));
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      {clip.kind !== "photo" ? (
                        <>
                          <p className="text-xs text-muted-foreground">
                            Keep from {formatTime(clip.start)} to {formatTime(clip.end)}
                          </p>
                          <Slider
                            className="mt-3"
                            aria-label={`Trim ${clip.name}`}
                            min={0}
                            max={clip.duration}
                            step={0.1}
                            minStepsBetweenThumbs={3}
                            value={[clip.start, clip.end]}
                            disabled={saving}
                            onValueChange={([from = 0, to = clip.duration]) => {
                              const [start, end] = clampTrim(from, to, clip.duration);
                              update(clip.id, { start, end });
                            }}
                          />
                          {clip.kind === "animated" && (
                            <div className="mt-3 grid grid-cols-2 gap-2">
                              <Input type="number" min={0} max={clip.duration} step={0.1}
                                aria-label={`Start of ${clip.name}`} value={clip.start} disabled={saving}
                                onChange={(event) => { const [start, end] = clampTrim(Number(event.target.value), clip.end, clip.duration); update(clip.id, { start, end }); }} />
                              <Input type="number" min={0.3} max={clip.duration} step={0.1}
                                aria-label={`End of ${clip.name}`} value={clip.end} disabled={saving}
                                onChange={(event) => { const [start, end] = clampTrim(clip.start, Number(event.target.value), clip.duration); update(clip.id, { start, end }); }} />
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="text-xs text-muted-foreground">
                            Show for {clip.photoSeconds} seconds
                          </p>
                          <Slider
                            className="mt-3"
                            aria-label={`Seconds to show ${clip.name}`}
                            min={1}
                            max={15}
                            step={1}
                            value={[clip.photoSeconds]}
                            disabled={saving}
                            onValueChange={([value]) => update(clip.id, { photoSeconds: value ?? 4 })}
                          />
                        </>
                      )}
                    </div>
                    <div>
                      <Input
                        aria-label={`Text on ${clip.name}`}
                        placeholder="Text on this clip (optional)"
                        maxLength={120}
                        value={clip.text}
                        disabled={saving}
                        onChange={(event) => update(clip.id, { text: event.target.value })}
                      />
                      {clip.text.trim() && (
                        <div className="mt-2 flex gap-1.5">
                          {POSITIONS.map((position) => (
                            <button
                              key={position.id}
                              type="button"
                              aria-pressed={clip.textPosition === position.id}
                              onClick={() => update(clip.id, { textPosition: position.id })}
                              className={cn(
                                "rounded-full border border-border px-3 py-1 text-xs transition-colors hover:border-primary/50",
                                clip.textPosition === position.id && "border-primary bg-accent",
                              )}
                            >
                              {position.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="mt-10 rounded-2xl border border-border bg-card p-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <Music className="size-4 shrink-0 text-primary" />
              <span className="truncate">{music ? music.name : "Music"}</span>
            </p>
            {music ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => {
                  URL.revokeObjectURL(music.url);
                  setResult(null);
                  setMusic(null);
                }}
              >
                Remove music
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <label className="cursor-pointer">
                  <Plus className="size-3.5" /> Add music
                  <input
                    type="file"
                    accept="audio/*"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        setResult(null);
                        setMusic({ name: file.name, url: URL.createObjectURL(file) });
                      }
                      event.target.value = "";
                    }}
                  />
                </label>
              </Button>
            )}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Sound of your clips · {clipVolume}%</p>
              <Slider
                className="mt-3"
                aria-label="Volume of your clips"
                min={0}
                max={100}
                step={5}
                value={[clipVolume]}
                onValueChange={([value]) => {
                  setResult(null);
                  setClipVolume(value ?? 100);
                }}
              />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Music · {musicVolume}%</p>
              <Slider
                className="mt-3"
                aria-label="Volume of the music"
                min={0}
                max={100}
                step={5}
                disabled={!music}
                value={[musicVolume]}
                onValueChange={([value]) => {
                  setResult(null);
                  setMusicVolume(value ?? 60);
                }}
              />
            </div>
          </div>
        </section>

        <section className="mt-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
          <p className="min-w-0 text-xs leading-5 text-muted-foreground" role="status">
            {contentProblem ? contentProblem : !canRecord
              ? "This browser can’t save videos. Try Chrome, Edge, Firefox or a recent Safari."
              : saving
                ? `Saving… ${formatTime(time)} of ${formatTime(total)}. The video plays through once — keep this tab open.`
                : result
                  ? "Your video is ready."
                  : "Saving plays the video through once, so it takes as long as the video is."}
          </p>
          {saving ? (
            <Button variant="outline" className="rounded-full" onClick={() => player.current?.pause()}>
              Stop
            </Button>
          ) : result ? (
            <Button
              className="rounded-full px-6"
              onClick={() => void deliverFile(result.blob, result.name)}
            >
              <Download className="size-4" /> Download video
            </Button>
          ) : (
            <Button
              className="rounded-full px-6"
              disabled={!clips.length || !canRecord || Boolean(contentProblem)}
              onClick={() => void save()}
            >
              Save video
            </Button>
          )}
        </section>
      </div>
    </main>
  );
}
