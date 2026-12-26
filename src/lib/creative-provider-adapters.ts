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
