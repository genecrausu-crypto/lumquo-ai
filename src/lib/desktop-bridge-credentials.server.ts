import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const DESKTOP_BRIDGE_SCOPES = [
  "scene:read",
  "scene:write",
  "artifact:read",
  "artifact:write",
] as const;

export type DesktopBridgeScope = (typeof DESKTOP_BRIDGE_SCOPES)[number];

const CREDENTIAL_BYTES = 32;
const SHA256_BYTES = 32;

/** Create a high-entropy, URL-safe one-time secret. Never log or persist the raw value. */
export function createDesktopBridgeSecret(): string {
  return randomBytes(CREDENTIAL_BYTES).toString("base64url");
}

/** Hash a presented device secret for storage or lookup. */
export function hashDesktopBridgeSecret(secret: string): Buffer {
  if (typeof secret !== "string" || secret.length < 40 || secret.length > 128) {
    throw new Error("Invalid desktop bridge credential.");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

/** Compare a presented secret to a stored SHA-256 digest without timing leaks. */
export function verifyDesktopBridgeSecret(secret: string, storedHash: Uint8Array): boolean {
  if (!(storedHash instanceof Uint8Array) || storedHash.byteLength !== SHA256_BYTES) return false;
  let candidate: Buffer;
  try {
    candidate = hashDesktopBridgeSecret(secret);
  } catch {
    return false;
  }
  return timingSafeEqual(candidate, Buffer.from(storedHash));
}

/** Validate a non-empty, duplicate-free permission set against the narrow allowlist. */
export function validateDesktopBridgeScopes(
  scopes: readonly string[],
): scopes is DesktopBridgeScope[] {
  return scopes.length >= 1
    && scopes.length <= DESKTOP_BRIDGE_SCOPES.length
    && new Set(scopes).size === scopes.length
    && scopes.every((scope) => (DESKTOP_BRIDGE_SCOPES as readonly string[]).includes(scope));
}
