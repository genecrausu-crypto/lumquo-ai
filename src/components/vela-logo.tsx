import { cn } from "@/lib/utils";

export function VelaMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={cn("size-8", className)}
      viewBox="0 0 40 40"
      fill="none"
    >
      <path
        d="M20 4C20 12.8 12.8 20 4 20C12.8 20 20 27.2 20 36C20 27.2 27.2 20 36 20C27.2 20 20 12.8 20 4Z"
        fill="currentColor"
      />
      <path
        d="M31.5 4.5C31.5 8.1 28.6 11 25 11C28.6 11 31.5 13.9 31.5 17.5C31.5 13.9 34.4 11 38 11C34.4 11 31.5 8.1 31.5 4.5Z"
        fill="currentColor"
        opacity="0.48"
      />
    </svg>
  );
}

export function VelaLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-sidebar-foreground">
      <VelaMark className="size-7 text-sidebar-primary" />
      {!compact && (
        <span className="font-display text-[1.75rem] leading-none tracking-[-0.03em]">
          Vela
        </span>
      )}
    </span>
  );
}
