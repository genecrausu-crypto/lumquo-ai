import { cn } from "@/lib/utils";

export function LumquoMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={cn("size-8", className)} viewBox="0 0 40 40" fill="none">
      <path
        d="M30.28 15.9A12 12 0 1 1 23.1 8.72"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M26.5 27.5L33.5 34.5"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <circle cx="28.6" cy="10.4" r="2.7" fill="currentColor" />
    </svg>
  );
}

export function LumquoLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-sidebar-foreground">
      <LumquoMark className="size-7 text-sidebar-primary" />
      {!compact && (
        <span className="font-display text-[1.75rem] leading-none tracking-[-0.03em]">Lumquo</span>
      )}
    </span>
  );
}
