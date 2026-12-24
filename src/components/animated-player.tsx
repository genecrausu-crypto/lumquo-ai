import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { drawScene, STAGE_H, STAGE_W } from "@/lib/animated-draw";
import { sceneSeconds, type AnimatedScene } from "@/lib/animated-video";
import { cn } from "@/lib/utils";

const PLAY_EVENT = "lumquo-player-play";

/** Plays a drawn story: the app draws every scene and the browser's voice reads it. */
export function AnimatedPlayer({
  scenes,
  style,
  title,
}: {
  scenes: AnimatedScene[];
  style: string;
  title: string;
}) {
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const elapsed = useRef(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(true);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const current = Math.min(index, scenes.length - 1);
  const scene = scenes[current];
  const narration = scene?.narration ?? "";

  // Only one story talks at a time.
  useEffect(() => {
    const stop = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setPlaying(false);
    };
    window.addEventListener(PLAY_EVENT, stop);
    return () => window.removeEventListener(PLAY_EVENT, stop);
  }, [id]);

  // Load installed browser voices; prefer a natural/online voice in the browser language.
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const refresh = () => setAvailableVoices(synth.getVoices());
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => synth.removeEventListener("voiceschanged", refresh);
  }, []);

  // Narration: use the best installed voice available on this device.
  useEffect(() => {
    if (!playing) return;
    elapsed.current = 0;
    const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
    if (!voice || !synth) return;
    const line = new SpeechSynthesisUtterance(narration);
    const language = navigator.language.split("-")[0]?.toLowerCase();
    const ranked = [...availableVoices].sort((left, right) => {
      const score = (item: SpeechSynthesisVoice) =>
        (/(natural|neural|online|enhanced|premium)/i.test(item.name) ? 4 : 0) +
        (language && item.lang.toLowerCase().startsWith(language) ? 2 : 0) +
        (item.default ? 1 : 0);
      return score(right) - score(left);
    });
    if (ranked[0]) line.voice = ranked[0];
    line.rate = 0.96;
    line.pitch = 1.02;
    synth.cancel();
    synth.speak(line);
    return () => {
      synth.cancel();
    };
  }, [playing, current, voice, narration, availableVoices]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !scene) return;
    if (!playing) {
      drawScene(ctx, scene, 3, style, current);
      return;
    }
    const duration = sceneSeconds();
    let last = performance.now();
    let raf = requestAnimationFrame(function frame(now) {
      elapsed.current += Math.min(0.1, (now - last) / 1000);
      last = now;
      drawScene(ctx, scene, elapsed.current, style, current);
      const done = elapsed.current >= duration;
      if (!done) raf = requestAnimationFrame(frame);
      else if (current < scenes.length - 1) setIndex(current + 1);
      else {
        setPlaying(false);
        setIndex(0);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, current, scene, style, scenes.length]);

  function play(position: number) {
    window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: id }));
    setIndex(position);
    setPlaying(true);
  }

  if (!scene) return null;
  return (
    <div>
      <div className="relative">
        <canvas
          ref={canvas}
          width={STAGE_W}
          height={STAGE_H}
          role="img"
          aria-label={`${title}, scene ${current + 1} of ${scenes.length}`}
          className="block aspect-video w-full bg-background"
        />
        <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent px-5 pb-4 pt-10 text-center text-sm leading-6 text-white sm:text-base">
          {scene.narration}
        </p>
        {!playing && (
          <button
            type="button"
            aria-label={`Play ${title}`}
            onClick={() => play(current)}
            className="absolute inset-0 grid place-items-center bg-black/25 transition-colors hover:bg-black/10"
          >
            <span className="grid size-16 place-items-center rounded-full bg-primary text-primary-foreground shadow-xl">
              <Play className="size-7 translate-x-0.5" />
            </span>
          </button>
        )}
      </div>
      <div className="flex items-center gap-2 px-4 pt-3">
        <button
          type="button"
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => (playing ? setPlaying(false) : play(current))}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <button
          type="button"
          aria-label={voice ? "Turn narration voice off" : "Turn narration voice on"}
          aria-pressed={voice}
          onClick={() => setVoice(!voice)}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {voice ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
        </button>
        <div className="flex min-w-0 flex-1 gap-1">
          {scenes.map((item, position) => (
            <button
              key={`${position}-${item.narration}`}
              type="button"
              aria-label={`Play scene ${position + 1}`}
              aria-current={position === current}
              onClick={() => play(position)}
              className="group h-4 min-w-0 flex-1"
            >
              <span
                className={cn(
                  "block h-1 rounded-full bg-secondary transition-colors group-hover:bg-primary/60",
                  position === current && "bg-primary",
                )}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
