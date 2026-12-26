import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Image as ImageIcon, ShieldCheck, Video } from "lucide-react";
import {
  getCreativeProvider,
  getCreativeProviderReadiness,
  getCreativeProviders,
  type CreativeModality,
  type CreativeProviderStatus,
} from "@/lib/creative-provider-registry";

const statusLabels: Record<CreativeProviderStatus, string> = {
  manual: "Manual app workflow",
  not_connected: "Not connected",
  blocked: "Blocked on this PC",
};

const billingLabels = {
  consumer_app: "Consumer app · account/plan limits apply",
  paid_api: "Paid developer API · disabled",
  local_compute: "Local compute · unsupported hardware",
} as const;

export function CreativeProviderSelector() {
  const [modality, setModality] = useState<CreativeModality>("video");
  const [selectedIds, setSelectedIds] = useState<Record<CreativeModality, string>>({
    image: "gemini-nano-banana-3-app",
    video: "google-vids-manual",
  });
  const providers = getCreativeProviders(modality);
  const selectedId = selectedIds[modality];
  const selected = getCreativeProvider(selectedId);
  const readiness = selected ? getCreativeProviderReadiness(selected.id) : undefined;

  function selectProvider(providerId: string) {
    setSelectedIds((current) => ({ ...current, [modality]: providerId }));
  }

  return (
    <section
      aria-labelledby="creative-provider-title"
      className="rounded-2xl border border-border/80 bg-card/80 p-5 shadow-lg shadow-black/5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[0.24em] text-primary">
            Provider catalogue
          </p>
          <h2 id="creative-provider-title" className="mt-2 text-xl font-semibold tracking-tight">
            AI creation provider picker
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            Choose an image or video route to inspect its readiness. This is a preference preview;
            it does not switch the active generator or send a prompt.
          </p>
        </div>

        <div className="flex shrink-0 gap-2" aria-label="Creation type">
          <button
            type="button"
            aria-pressed={modality === "image"}
            onClick={() => setModality("image")}
            className={
              modality === "image"
                ? "inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"
                : "inline-flex h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium text-muted-foreground hover:bg-accent"
            }
          >
            <ImageIcon className="size-4" />
            Images
          </button>
          <button
            type="button"
            aria-pressed={modality === "video"}
            onClick={() => setModality("video")}
            className={
              modality === "video"
                ? "inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"
                : "inline-flex h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium text-muted-foreground hover:bg-accent"
            }
          >
            <Video className="size-4" />
            Videos
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <label className="block space-y-2 text-xs font-medium text-muted-foreground">
          <span>Provider option</span>
          <select
            aria-label="Provider option"
            value={selectedId}
            onChange={(event) => selectProvider(event.target.value)}
            className="h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
          >
            {providers.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name} · {statusLabels[provider.status]}
              </option>
            ))}
          </select>
          <span className="block text-[11px] leading-5">
            Selection is local to this screen and is not saved as an active model preference.
          </span>
        </label>

        {selected && readiness && (
          <div
            aria-live="polite"
            className="rounded-xl border border-border bg-background/70 p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium">
                {statusLabels[selected.status]}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {billingLabels[selected.billing]}
              </span>
            </div>
            <h3 className="mt-3 text-sm font-semibold text-foreground">{selected.name}</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{selected.summary}</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              {selected.requirements}
            </p>
            <p className="mt-3 rounded-lg bg-muted/60 p-3 text-xs leading-5 text-foreground">
              <strong>Readiness:</strong> {readiness.explanation}
              <br />
              <strong>Next step:</strong> {readiness.nextStep}
            </p>
            {selected.status === "manual" && (
              <div className="mt-3">
                {modality === "image" ? (
                  <Link to="/chat" className="text-xs font-medium text-primary hover:underline">
                    Open Lumquo Chat to upload the saved image
                  </Link>
                ) : (
                  <Link
                    to="/editor"
                    search={{ projectId: undefined }}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Open Lumquo Editor to import the exported clip
                  </Link>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 flex items-start gap-3 rounded-xl border border-border/70 bg-muted/30 p-3">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        <p className="text-xs leading-5 text-muted-foreground">
          No provider API is called here and no credentials are stored in the browser. Paid APIs
          remain disconnected and disabled. Free or included consumer-app usage is separate from
          developer API access.
        </p>
      </div>

      {modality === "image" ? (
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Lumquo&apos;s existing image-generation control remains separate in Chat and project
          workflows and uses the normal photo allowance only when you explicitly start it. This
          picker does not start generation or consume an allowance.
        </p>
      ) : (
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          The existing Video Studio below still creates a browser-drawn storyboard animation, not
          true AI-generated footage. Google Vids clips must be exported and imported manually.
        </p>
      )}
    </section>
  );
}
