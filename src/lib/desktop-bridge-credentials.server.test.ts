import { describe, expect, it } from "vitest";
import {
  createDesktopBridgeSecret,
  hashDesktopBridgeSecret,
  validateDesktopBridgeScopes,
  verifyDesktopBridgeSecret,
} from "./desktop-bridge-credentials.server";

describe("desktop bridge credential primitives", () => {
  it("creates unique high-entropy URL-safe credentials", () => {
    const first = createDesktopBridgeSecret();
    const second = createDesktopBridgeSecret();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
  });

  it("stores only a SHA-256 digest and verifies credentials safely", () => {
    const secret = createDesktopBridgeSecret();
    const digest = hashDesktopBridgeSecret(secret);
    expect(digest).toBeInstanceOf(Buffer);
    expect(digest.byteLength).toBe(32);
    expect(digest.toString("base64url")).not.toBe(secret);
    expect(verifyDesktopBridgeSecret(secret, digest)).toBe(true);
    expect(verifyDesktopBridgeSecret(createDesktopBridgeSecret(), digest)).toBe(false);
    expect(verifyDesktopBridgeSecret("invalid", digest)).toBe(false);
    expect(verifyDesktopBridgeSecret(secret, Buffer.alloc(31))).toBe(false);
  });

  it("rejects malformed or duplicate permission sets", () => {
    expect(validateDesktopBridgeScopes(["scene:read"])).toBe(true);
    expect(validateDesktopBridgeScopes(["scene:read", "artifact:write"])).toBe(true);
    expect(validateDesktopBridgeScopes([])).toBe(false);
    expect(validateDesktopBridgeScopes(["scene:read", "scene:read"])).toBe(false);
    expect(validateDesktopBridgeScopes(["account:admin"])).toBe(false);
    expect(validateDesktopBridgeScopes(["scene:read", "scene:write", "artifact:read", "artifact:write", "account:admin"])).toBe(false);
  });
});
