import type { CreativeModality } from "@/lib/creative-provider-registry";

/**
 * Normalized provider-neutral request accepted by a credentialed server-side adapter.
 * The browser must never call credentialed provider APIs directly or supply provider
 * credentials. Public no-key endpoints may use a separate, explicitly limited client flow.
 */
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
  if (typeof value.prompt !== "string") {
    return { valid: false, reason: "invalid_prompt" };
  }
  const prompt = value.prompt.trim();
  if (!prompt || prompt.length > 4000) {
    return { valid: false, reason: "invalid_prompt" };
  }

  const allowedAspectRatios = ["1:1", "4:5", "16:9", "9:16"];
  if (
    value.aspectRatio !== undefined &&
    (typeof value.aspectRatio !== "string" || !allowedAspectRatios.includes(value.aspectRatio))
  ) {
    return { valid: false, reason: "invalid_aspect_ratio" };
  }

  if (
    value.durationSeconds !== undefined &&
    (typeof value.durationSeconds !== "number" ||
      !Number.isInteger(value.durationSeconds) ||
      value.durationSeconds < 1 ||
      value.durationSeconds > 600)
  ) {
    return { valid: false, reason: "invalid_duration" };
  }

  return {
    valid: true,
    request: {
      prompt,
      ...(value.aspectRatio === undefined
        ? {}
        : { aspectRatio: value.aspectRatio as CreativeProviderRequest["aspectRatio"] }),
      ...(value.durationSeconds === undefined ? {} : { durationSeconds: value.durationSeconds as number }),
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
