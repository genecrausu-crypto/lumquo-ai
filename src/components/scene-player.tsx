import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Plays a story's scenes one after another as a single video. */
export function ScenePlayer({ clips, title }: { clips: string[]; title: string }) {
  const [index, setIndex] = useState(0);
  const autoplay = useRef(false);
  const ref = useRef<HTMLVideoElement>(null);
  const current = Math.min(index, clips.length - 1);

  useEffect(() => {
    if (autoplay.current) void ref.current?.play().catch(() => undefined);
  }, [current]);

  function go(next: number, play: boolean) {
    autoplay.current = play;
    setIndex(next);
  }

  return (
    <div>
      <video
        ref={ref}
        key={current}
        src={clips[current]}
        controls
        playsInline
        preload="metadata"
        aria-label={`${title}, scene ${current + 1} of ${clips.length}`}
        className="aspect-video w-full bg-background"
        onEnded={() => {
          if (current < clips.length - 1) go(current + 1, true);
          else go(0, false);
        }}
      />
      {clips.length > 1 && (
        <div className="flex gap-1 px-4 pt-3">
          {clips.map((clip, position) => (
            <button
              key={clip}
              type="button"
              aria-label={`Play scene ${position + 1}`}
              aria-current={position === current}
              onClick={() => go(position, true)}
              className="group h-4 flex-1"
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
      )}
    </div>
  );
}
