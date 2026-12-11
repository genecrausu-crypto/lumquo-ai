import { clipLength, editorContentProblem, locate, totalLength, type EditorClip } from "@/lib/editor-timeline";
import { drawScene } from "@/lib/animated-draw";

export const EDIT_W = 1280;
export const EDIT_H = 720;

const RECORDING_TYPES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export function recordingType() {
  if (typeof MediaRecorder === "undefined") return null;
  return RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

/**
 * Plays and records an edit entirely on the person's device: clips are drawn
 * onto one canvas and their sound is mixed with the music track.
 */
export class EditorPlayer {
  private clips: EditorClip[] = [];
  private videos = new Map<string, HTMLVideoElement>();
  private photos = new Map<string, HTMLImageElement>();
  private music: HTMLAudioElement | null = null;
  private audio: AudioContext | null = null;
  private master: GainNode | null = null;
  private clipGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private wired = new WeakSet<HTMLMediaElement>();
  private volumes = { clips: 1, music: 0.6 };
  private index = 0;
  private raf = 0;
  private last = 0;
  private finish: (() => void) | null = null;
  time = 0;
  playing = false;
  onChange: (time: number, playing: boolean) => void = () => undefined;

  constructor(private canvas: HTMLCanvasElement) {
    this.raf = requestAnimationFrame(this.frame);
  }

  setClips(clips: EditorClip[]) {
    const keep = new Set(clips.map((clip) => clip.id));
    for (const [id, video] of this.videos)
      if (!keep.has(id)) {
        video.pause();
        video.removeAttribute("src");
        this.videos.delete(id);
      }
    for (const id of this.photos.keys()) if (!keep.has(id)) this.photos.delete(id);
    for (const clip of clips) {
      if (clip.kind === "video" && !this.videos.has(clip.id)) {
        const video = document.createElement("video");
        video.src = clip.url;
        video.preload = "auto";
        video.playsInline = true;
        this.videos.set(clip.id, video);
        if (this.audio) this.wire(video, this.clipGain);
      } else if (clip.kind === "photo" && !this.photos.has(clip.id)) {
        const photo = new Image();
        photo.src = clip.url;
        this.photos.set(clip.id, photo);
      }
    }
    this.clips = clips;
    this.seek(Math.min(this.time, totalLength(clips)));
  }

  setMusic(url: string | null) {
    this.music?.pause();
    this.music = null;
    if (!url) return;
    this.music = new Audio(url);
    this.music.loop = true;
    if (this.audio) this.wire(this.music, this.musicGain);
    else this.music.volume = this.volumes.music;
    if (this.playing) this.startMusic();
  }

  setVolumes(clips: number, music: number) {
    this.volumes = { clips, music };
    if (this.clipGain) this.clipGain.gain.value = clips;
    if (this.musicGain) this.musicGain.gain.value = music;
    if (!this.audio) {
      for (const video of this.videos.values()) video.volume = clips;
      if (this.music) this.music.volume = music;
    }
  }

  private wire(element: HTMLMediaElement, gain: GainNode | null) {
    if (!this.audio || !gain || this.wired.has(element)) return;
    this.wired.add(element);
    element.volume = 1;
    this.audio.createMediaElementSource(element).connect(gain);
  }

  /** Sound is routed through one mixer so it can be recorded; needs a click first. */
  private mixer() {
    if (!this.audio) {
      this.audio = new AudioContext();
      this.master = this.audio.createGain();
      this.master.connect(this.audio.destination);
      this.clipGain = this.audio.createGain();
      this.musicGain = this.audio.createGain();
      this.clipGain.connect(this.master);
      this.musicGain.connect(this.master);
      this.clipGain.gain.value = this.volumes.clips;
      this.musicGain.gain.value = this.volumes.music;
      for (const video of this.videos.values()) this.wire(video, this.clipGain);
      if (this.music) this.wire(this.music, this.musicGain);
    }
    void this.audio.resume();
    return this.audio;
  }

  private startMusic() {
    const music = this.music;
    if (!music) return;
    if (Number.isFinite(music.duration) && music.duration > 0)
      music.currentTime = this.time % music.duration;
    void music.play().catch(() => undefined);
  }

  private pauseMedia() {
    for (const video of this.videos.values()) video.pause();
    this.music?.pause();
  }

  private enter(index: number, local: number) {
    this.index = index;
    const clip = this.clips[index];
    for (const [id, video] of this.videos) if (id !== clip?.id) video.pause();
    if (!clip) return;
    if (clip.kind === "video") {
      const video = this.videos.get(clip.id);
      if (video) {
        video.currentTime = clip.start + local;
        if (this.playing) void video.play().catch(() => undefined);
      }
    }
  }

  play() {
    if (!this.clips.length) return;
    this.mixer();
    if (this.time >= totalLength(this.clips) - 0.05) this.seek(0);
    this.playing = true;
    const spot = locate(this.clips, this.time);
    this.enter(spot?.index ?? 0, spot?.local ?? 0);
    this.startMusic();
    this.onChange(this.time, true);
  }

  pause() {
    this.playing = false;
    this.pauseMedia();
    this.onChange(this.time, false);
    this.finish?.();
  }

  seek(time: number) {
    const total = totalLength(this.clips);
    this.time = Math.min(Math.max(0, time), total);
    const spot = locate(this.clips, Math.min(this.time, Math.max(0, total - 0.01)));
    this.enter(spot?.index ?? 0, spot?.local ?? 0);
    if (this.playing) this.startMusic();
    this.onChange(this.time, this.playing);
  }

  private frame = (now: number) => {
    const step = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const clip = this.clips[this.index];
    if (this.playing && clip) {
      const before = this.clips.slice(0, this.index).reduce((sum, item) => sum + clipLength(item), 0);
      const length = clipLength(clip);
      let local: number;
      if (clip.kind === "video") {
        const video = this.videos.get(clip.id);
        local = video ? video.currentTime - clip.start : length;
        if (video?.ended) local = length;
      } else local = this.time - before + step;
      if (local >= length - 0.02) {
        if (this.index + 1 < this.clips.length) {
          this.time = before + length;
          this.enter(this.index + 1, 0);
        } else {
          this.time = before + length;
          this.pause();
        }
      } else this.time = before + Math.max(0, local);
      this.onChange(this.time, this.playing);
    }
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private draw() {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, EDIT_W, EDIT_H);
    const clip = this.clips[this.index];
    if (!clip) return;
    if (clip.kind === "animated" && clip.scene) {
      const before = this.clips.slice(0, this.index).reduce((sum, item) => sum + clipLength(item), 0);
      drawScene(ctx, clip.scene, clip.start + Math.max(0, this.time - before), clip.style ?? "illustrated", this.index);
    }
    const video = this.videos.get(clip.id);
    const photo = this.photos.get(clip.id);
    const source = video && video.readyState >= 2 ? video : photo?.complete ? photo : null;
    const width = video ? video.videoWidth : (photo?.naturalWidth ?? 0);
    const height = video ? video.videoHeight : (photo?.naturalHeight ?? 0);
    if (source && width && height) {
      const scale = Math.min(EDIT_W / width, EDIT_H / height);
      ctx.drawImage(
        source,
        (EDIT_W - width * scale) / 2,
        (EDIT_H - height * scale) / 2,
        width * scale,
        height * scale,
      );
    }
    const text = clip.text.trim();
    if (!text) return;
    ctx.font = '700 58px ui-sans-serif, system-ui, "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > EDIT_W - 160) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    const block = lines.length * 72;
    const top =
      clip.textPosition === "top"
        ? 90
        : clip.textPosition === "middle"
          ? (EDIT_H - block) / 2 + 36
          : EDIT_H - 70 - block + 72;
    ctx.lineJoin = "round";
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.fillStyle = "#ffffff";
    lines.forEach((value, row) => {
      ctx.strokeText(value, EDIT_W / 2, top + row * 72);
      ctx.fillText(value, EDIT_W / 2, top + row * 72);
    });
  }

  /** Plays the edit once from the start and returns it as one video file. */
  async record(): Promise<Blob | null> {
    const type = recordingType();
    if (!type || !this.clips.length || editorContentProblem(this.clips)) return null;
    const audio = this.mixer();
    const sound = audio.createMediaStreamDestination();
    this.master?.connect(sound);
    const stream = new MediaStream([
      ...this.canvas.captureStream(30).getVideoTracks(),
      ...sound.stream.getAudioTracks(),
    ]);
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) parts.push(event.data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    this.pause();
    this.seek(0);
    recorder.start(500);
    const ended = new Promise<void>((resolve) => {
      this.finish = resolve;
    });
    this.play();
    await ended;
    this.finish = null;
    const complete = this.time >= totalLength(this.clips) - 0.1;
    recorder.stop();
    await stopped;
    this.master?.disconnect(sound);
    for (const track of stream.getTracks()) track.stop();
    return complete ? new Blob(parts, { type: type.split(";")[0] ?? type }) : null;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.playing = false;
    this.pauseMedia();
    this.finish?.();
    void this.audio?.close();
  }
}
