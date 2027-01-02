export type VideoProviderStatus = "manual" | "planned" | "not_connected" | "blocked";
export type VideoProviderBilling = "free_app" | "local_compute" | "paid_api" | "unknown";

export type VideoProvider = {
  id: string;
  name: string;
  kind: "cloud" | "local";
  status: VideoProviderStatus;
  billing: VideoProviderBilling;
  enabledByDefault: false;
  summary: string;
  requirements: string;
  userHardwareCompatible?: boolean;
};

/**
 * Honest provider inventory for the Video Studio roadmap.
 * This is metadata only: it never calls a provider, reads credentials or starts a job.
 */
export const VIDEO_PROVIDERS: VideoProvider[] = [
  {
    id: "google-vids-manual",
    name: "Google Vids (manual import)",
    kind: "cloud",
    status: "manual",
    billing: "free_app",
    enabledByDefault: false,
    summary:
      "Use the Google Vids consumer app for a limited no-cost AI video allowance, then manually export and import the clip into Lumquo.",
    requirements:
      "Google announced a temporary offer of up to 25 AI videos per month through January 31, 2027 for personal Google and Google Workspace accounts; the normal allowance is lower and account eligibility/rollout may vary. This is a consumer-app allowance, not a developer API or automated Lumquo integration. Manual export/import only.",
  },
  {
    id: "gemini-omni-api",
    name: "Google Gemini video API",
    kind: "cloud",
    status: "not_connected",
    billing: "paid_api",
    enabledByDefault: false,
    summary:
      "Potential cloud video-generation provider for a future Lumquo adapter.",
    requirements:
      "Requires an approved Google API project, credentials and paid API usage. Must remain disabled until the owner explicitly approves costs.",
  },
  {
    id: "ltx-local",
    name: "LTX local video generation",
    kind: "local",
    status: "blocked",
    billing: "local_compute",
    enabledByDefault: false,
    summary:
      "Optional self-hosted route for compatible hardware only; unavailable on the known user PC.",
    requirements:
      "The supported LTX Desktop route requires a compatible NVIDIA GPU and substantially more dedicated VRAM than this owner's 4 GB Radeon RX 580. Do not offer it as a working local option on that machine.",
    userHardwareCompatible: false,
  },
  {
    id: "kling-api",
    name: "Kling video API",
    kind: "cloud",
    status: "not_connected",
    billing: "paid_api",
    enabledByDefault: false,
    summary:
      "Optional premium cloud provider candidate for a later integration.",
    requirements:
      "Requires provider access, credentials and potentially paid usage. No connection or generation is enabled.",
  },
];

export function getVideoProvider(id: string): VideoProvider | undefined {
  return VIDEO_PROVIDERS.find((provider) => provider.id === id);
}

export function getVideoProvidersByStatus(status: VideoProviderStatus): VideoProvider[] {
  return VIDEO_PROVIDERS.filter((provider) => provider.status === status);
}
