import { sceneSeconds, type AnimatedScene } from "@/lib/animated-video";
import { videoContentProblem } from "@/lib/video-rules";

/** An uploaded clip, photo, or editable scene from a saved Lumquo video. */
export type EditorClip = {
  id: string;
  kind: "video" | "photo" | "animated";
  name: string;
  url: string;
  /** Full length of the source video in seconds; 0 for photos. */
  duration: number;
  start: number;
  end: number;
  photoSeconds: number;
  text: string;
  textPosition: "top" | "middle" | "bottom";
  scene?: AnimatedScene;
  style?: string;
};

export function drawnClips(scenes: AnimatedScene[], style: string): EditorClip[] {
  return scenes.map((scene, index) => ({
    id: crypto.randomUUID(), kind: "animated", name: `Scene ${index + 1}`, url: "",
    duration: sceneSeconds(), start: 0, end: sceneSeconds(), photoSeconds: 0,
    text: scene.narration, textPosition: "bottom", scene, style,
  }));
}

export function editorContentProblem(clips: EditorClip[]) {
  return videoContentProblem(clips.map((clip) => `${clip.text} ${clip.scene?.narration ?? ""} ${clip.scene?.heading ?? ""}`).join("\n"));
}

export const MIN_CLIP_SECONDS = 0.3;
export const DEFAULT_PHOTO_SECONDS = 4;

/** How long a clip plays in the finished video. */
export function clipLength(clip: EditorClip) {
  return clip.kind === "photo" ? clip.photoSeconds : Math.max(0, clip.end - clip.start);
}

export function totalLength(clips: EditorClip[]) {
  return clips.reduce((sum, clip) => sum + clipLength(clip), 0);
}

/** Finds which clip plays at a moment of the finished video, and how far into it. */
export function locate(clips: EditorClip[], time: number) {
  let offset = 0;
  for (let index = 0; index < clips.length; index++) {
    const length = clipLength(clips[index]!);
    if (time < offset + length) return { index, local: Math.max(0, time - offset), offset };
    offset += length;
  }
  return null;
}

/** Keeps a trim inside the video and never shorter than the minimum. */
export function clampTrim(start: number, end: number, duration: number): [number, number] {
  const from = Math.min(Math.max(0, start), Math.max(0, duration - MIN_CLIP_SECONDS));
  const to = Math.min(duration, Math.max(end, from + MIN_CLIP_SECONDS));
  return [from, to];
}

export function moveClip(clips: EditorClip[], index: number, by: -1 | 1) {
  const target = index + by;
  if (target < 0 || target >= clips.length) return clips;
  const next = [...clips];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export function formatTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
