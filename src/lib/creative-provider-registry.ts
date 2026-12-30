export type CreativeModality = "image" | "video";
export type CreativeProviderStatus = "manual" | "not_connected" | "blocked" | "free_limited";
export type CreativeProviderBilling = "consumer_app" | "paid_api" | "metered_api" | "local_compute" | "free_public_api";

export type CreativeProvider = {
  id: string;
  name: string;
  modality: CreativeModality;
  kind: "cloud" | "local";
  status: CreativeProviderStatus;
  billing: CreativeProviderBilling;
  enabledByDefault: false;
  canGenerateInLumquo: boolean;
  summary: string;
  requirements: string;
};

/**
 * Catalogue of manual consumer-app workflows, a limited public no-key route,
 * and disconnected credentialed APIs. Only the explicitly free public endpoint
 * is callable from the browser; credentialed provider adapters remain server-side.
 */
export const CREATIVE_PROVIDERS = [
  {
    id: "pollinations-classic-image",
    name: "Pollinations Classic · free image",
    modality: "image",
    kind: "cloud",
    status: "free_limited",
    billing: "free_public_api",
    enabledByDefault: false,
    canGenerateInLumquo: true,
    summary:
      "Generate one image directly from Lumquo through Pollinations' public no-key Classic endpoint.",
    requirements:
      "No account, API key or payment is required. Limited to one image every 45 seconds per IP, scaled within 768×768, with a Pollinations watermark. Availability and quality are not guaranteed; prompts are sent directly to Pollinations.",
  },

  {
    id: "cloudflare-workers-ai-flux-schnell",
    name: "Cloudflare Workers AI · FLUX.1 schnell",
    modality: "image",
    kind: "cloud",
    status: "not_connected",
    billing: "metered_api",
    enabledByDefault: false,
    canGenerateInLumquo: false,
    summary:
      "Potential cloud image route with a daily free Workers AI allocation; requires a Cloudflare account and a server-side integration.",
    requirements:
      "Cloudflare Workers Free includes 10,000 AI Neurons per day. Workers Paid charges $0.011 per 1,000 Neurons above that daily allocation; Free-plan requests fail after the quota is exhausted. Requires account configuration and a server-side API token or Workers AI binding. No adapter or credentials are configured, and this route remains disabled.",
  },
  {
    id: "gemini-nano-banana-3-app",
    name: "Gemini app · Nano Banana 3",
    modality: "image",
    kind: "cloud",
    status: "manual",
    billing: "consumer_app",
    enabledByDefault: false,
    canGenerateInLumquo: false,
    summary:
      "Create an image in the Gemini consumer app, save it, then upload it to Lumquo Chat or a project.",
    requirements:
      "Consumer-app access and any free usage limits depend on your Google account and current plan. This is a manual app workflow, not a free Gemini developer API.",
  },
  {
    id: "gemini-nano-banana-3-api",
    name: "Gemini API · Nano Banana 3",
    modality: "image",
    kind: "cloud",
    status: "not_connected",
    billing: "paid_api",
    enabledByDefault: false,
    canGenerateInLumquo: false,
    summary: "Potential cloud image adapter for Nano Banana 3.",
    requirements:
      "Paid developer API route. No adapter is registered; credentials and paid usage are not configured or approved.",
  },
  {
    id: "google-vids-manual",
    name: "Google Vids · manual import",
    modality: "video",
    kind: "cloud",
    status: "manual",
    billing: "consumer_app",
    enabledByDefault: false,
    canGenerateInLumquo: false,
    summary:
      "Create a clip in the Google Vids consumer app, export it, then import it into the Lumquo Editor. Google announced a temporary allowance of up to 25 AI videos per month through January 31, 2027; account eligibility and rollout may vary.",
    requirements:
      "Any free consumer-app quota is governed by the Google account and plan. This is manual export/import, not a Lumquo API or a free developer API.",
  },
  {
    id: "gemini-omni-video-api",
    name: "Gemini video API · Omni 1.2 Flash",
    modality: "video",
    kind: "cloud",
    status: "not_connected",
    billing: "paid_api",
    enabledByDefault: false,
    canGenerateInLumquo: false,
    summary: "Potential cloud video-generation adapter.",
    requirements:
      "Paid developer API route. No adapter is registered; credentials and paid usage are not configured or approved.",
  },
  {
    id: "kling-video-api",
    name: "Kling video API",
    modality: "video",
    kind: "cloud",
    status: "not_connected",
    billing: "paid_api",
    enabledByDefault: false,
    canGenerateInLumquo: false,
    summary: "Optional premium cloud video provider candidate.",
    requirements:
      "Requires a provider integration, server-side credentials and explicit approval of any usage charges. Nothing is connected.",
  },
  {
    id: "ltx-2-5-local",
    name: "LTX-2.5 local generation",
    modality: "video",
    kind: "local",
    status: "blocked",
    billing: "local_compute",
    enabledByDefault: false,
    canGenerateInLumquo: false,
    summary: "Optional self-hosted open-model route for compatible hardware only.",
    requirements:
      "Not supported on this machine: the known 4 GB Radeon RX 580 is below the supported LTX Desktop GPU requirements. Lumquo must not use this PC for model inference.",
  },
] as const satisfies readonly CreativeProvider[];

export type CreativeProviderId = (typeof CREATIVE_PROVIDERS)[number]["id"];

export function getCreativeProviders(modality: CreativeModality): CreativeProvider[] {
  return CREATIVE_PROVIDERS.filter((provider) => provider.modality === modality);
}

export function getCreativeProvider(id: string): CreativeProvider | undefined {
  return CREATIVE_PROVIDERS.find((provider) => provider.id === id);
}

export type CreativeProviderReadiness = {
  state: CreativeProviderStatus | "unknown";
  canGenerateInLumquo: boolean;
  explanation: string;
  nextStep: string;
};

/**
 * Static preflight information, not a live health check or provider connection test.
 */
export function getCreativeProviderReadiness(id: string): CreativeProviderReadiness {
  const provider = getCreativeProvider(id);

  if (!provider) {
    return {
      state: "unknown",
      canGenerateInLumquo: false,
      explanation: "This provider is not in the approved catalogue.",
      nextStep: "Choose a listed provider option.",
    };
  }

  if (provider.status === "free_limited") {
    return {
      state: "free_limited",
      canGenerateInLumquo: true,
      explanation:
        "A no-key public image endpoint is available, but it is heavily rate-limited and may be temporarily unavailable.",
      nextStep:
        "Enter a prompt and generate one image. Allow at least 45 seconds between requests from the same IP.",
    };
  }

  if (provider.status === "manual") {
    return {
      state: "manual",
      canGenerateInLumquo: false,
      explanation: "Manual consumer-app workflow only. Lumquo cannot call this route.",
      nextStep:
        provider.modality === "image"
          ? "Generate and save the image in the Gemini app, then upload it in Lumquo Chat or a project."
          : "Generate and export the clip in Google Vids, then import it into the Lumquo Editor.",
    };
  }

  if (provider.status === "blocked") {
    return {
      state: "blocked",
      canGenerateInLumquo: false,
      explanation: "Local generation is blocked for the known 4 GB Radeon RX 580.",
      nextStep: "Use a cloud consumer app manually, or wait until a compatible provider is explicitly approved.",
    };
  }

  return {
    state: "not_connected",
    canGenerateInLumquo: false,
    explanation: "No provider adapter is registered. This API is disconnected and disabled.",
    nextStep: "No action is available until the owner explicitly approves a provider and its usage costs.",
  };
}
