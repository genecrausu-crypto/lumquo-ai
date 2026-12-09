/** One item in the editor: a video with a kept range, or a photo shown for a while. */
export type EditorClip = {
  id: string;
  kind: "video" | "photo";
  name: string;
  url: string;
  /** Full length of the source video in seconds; 0 for photos. */
  duration: number;
  start: number;
  end: number;
  photoSeconds: number;
  text: string;
  textPosition: "top" | "middle" | "bottom";
};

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
