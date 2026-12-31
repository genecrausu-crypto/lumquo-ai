import type { CreativeModality } from "@/lib/creative-provider-registry";

/**
 * Normalized provider-neutral request accepted by a credentialed server-side adapter.
 * The browser must never call credentialed provider APIs directly or supply provider
 * credentials. Public no-key endpoints may use a separate, explicitly limited client flow.
 */

/**
 * Build the fixed public Pollinations Classic image URL.
 * This is a URL builder only: it performs no request and accepts no caller-supplied host,
 * headers, credentials, or arbitrary query parameters.
 */
export function buildPollinationsClassicImageUrl(
  rawPrompt: string,
  seed: number,
): string | undefined {
  if (
    typeof rawPrompt !== "string" ||
    !Number.isSafeInteger(seed) ||
    seed < 0
  ) {
    return undefined;
  }

  const prompt = rawPrompt.trim();
  if (!prompt || prompt.length > 1000) return undefined;

  const url = new URL(
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}`,
  );
  url.searchParams.set("width", "768");
  url.searchParams.set("height", "768");
  url.searchParams.set("seed", String(seed));
  url.searchParams.set("safe", "true");
  url.searchParams.set("private", "true");
  return url.toString();
}

export type CreativeProviderRequest = {
  prompt: string;
  aspectRatio?: "1:1" | "4:5" | "16:9" | "9:16";
  durationSeconds?: number;
};

export type CreativeProviderAsset = {
  assetUrl: string;
  mimeType: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
};

export type CreativeProviderRequestValidation =
  | { valid: true; request: CreativeProviderRequest }
  | { valid: false; reason: "invalid_request" | "invalid_prompt" | "invalid_aspect_ratio" | "invalid_duration" };

/**
 * Pure boundary validation for mock adapters and future server-side integrations.
 * It deliberately performs no network, credential, storage or billing operations.
 */
export function validateCreativeProviderRequest(
  input: unknown,
): CreativeProviderRequestValidation {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, reason: "invalid_request" };
  }

  const value = input as Record<string, unknown>;
  const rawPrompt = value["prompt"];
  if (typeof rawPrompt !== "string") {
    return { valid: false, reason: "invalid_prompt" };
  }
  const prompt = rawPrompt.trim();
  if (!prompt || prompt.length > 4000) {
    return { valid: false, reason: "invalid_prompt" };
  }

  const allowedAspectRatios = ["1:1", "4:5", "16:9", "9:16"] as const;
  const rawAspectRatio = value["aspectRatio"];
  let aspectRatio: NonNullable<CreativeProviderRequest["aspectRatio"]> | undefined;
  if (rawAspectRatio !== undefined) {
    if (
      typeof rawAspectRatio !== "string" ||
      !allowedAspectRatios.includes(rawAspectRatio as (typeof allowedAspectRatios)[number])
    ) {
      return { valid: false, reason: "invalid_aspect_ratio" };
    }
    aspectRatio = rawAspectRatio as NonNullable<CreativeProviderRequest["aspectRatio"]>;
  }

  const rawDurationSeconds = value["durationSeconds"];
  let durationSeconds: number | undefined;
  if (rawDurationSeconds !== undefined) {
    if (
      typeof rawDurationSeconds !== "number" ||
      !Number.isInteger(rawDurationSeconds) ||
      rawDurationSeconds < 1 ||
      rawDurationSeconds > 600
    ) {
      return { valid: false, reason: "invalid_duration" };
    }
    durationSeconds = rawDurationSeconds;
  }

  return {
    valid: true,
    request: {
      prompt,
      ...(aspectRatio === undefined ? {} : { aspectRatio }),
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
    },
  };
}

/**
 * Contract only. Any future implementation must be server-only, obtain credentials
 * from a server-managed secret store, verify per-request user consent and usage
 * approval, enforce provider-specific limits, and persist outputs privately.
 */
export interface CloudCreativeProviderAdapter {
  readonly providerId: string;
  readonly modality: CreativeModality;
  generate(
    request: CreativeProviderRequest,
    signal: AbortSignal,
  ): Promise<CreativeProviderAsset>;
}

/**
 * Deliberately empty until a provider is explicitly approved and safely integrated.
 * There are no network clients, secrets, or generation calls in this module.
 */
const cloudCreativeProviderAdapters: readonly CloudCreativeProviderAdapter[] =
  Object.freeze([]);

export function getCloudCreativeProviderAdapter(
  providerId: string,
): CloudCreativeProviderAdapter | undefined {
  return cloudCreativeProviderAdapters.find((adapter) => adapter.providerId === providerId);
}

export function getConnectedCloudCreativeAdapters(): readonly CloudCreativeProviderAdapter[] {
  return cloudCreativeProviderAdapters;
}
