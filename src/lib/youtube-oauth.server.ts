import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke";
const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const COOKIE = "lumquo_youtube_oauth";
const COOKIE_TTL = 10 * 60;

export type YouTubeCredentials = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  token_type: string;
  scope: string;
};

function keyBytes(): Buffer {
  const raw = process.env["INTEGRATION_TOKEN_ENCRYPTION_KEY"]?.trim();
  if (!raw) throw new Error("YouTube integration encryption is not configured.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("YouTube integration encryption key must be 32 bytes (base64).");
  }
  return key;
}

function stateSigningKey(): Buffer {
  return createHmac("sha256", keyBytes()).update("lumquo-youtube-oauth-state-v1").digest();
}

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function youtubeCallbackUrl(origin: string): string {
  return new URL("/api/integrations/youtube/callback", origin).toString();
}

export function createOAuthStart(userId: string, origin: string) {
  const nonce = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const expires = Math.floor(Date.now() / 1000) + COOKIE_TTL;
  const payload = b64url(JSON.stringify({ uid: userId, nonce, exp: expires }));
  const signature = createHmac("sha256", stateSigningKey()).update(payload).digest("base64url");
  const state = payload + "." + signature;
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const params = new URLSearchParams({
    client_id: process.env["GOOGLE_CLIENT_ID"] ?? "",
    redirect_uri: youtubeCallbackUrl(origin),
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return {
    url: GOOGLE_AUTH + "?" + params.toString(),
    cookie: nonce + "." + verifier,
  };
}

export function verifyOAuthState(state: string, cookie: string | undefined) {
  const [payload, signature] = state.split(".");
  if (!payload || !signature || !cookie) {
    throw new Error("The YouTube connection expired. Please try again.");
  }
  const expected = createHmac("sha256", stateSigningKey()).update(payload).digest("base64url");
  if (!safeEqual(signature, expected)) {
    throw new Error("The YouTube connection could not be verified.");
  }
  let data: { uid: string; nonce: string; exp: number };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new Error("The YouTube connection could not be verified.");
  }
  const [cookieNonce, verifier] = cookie.split(".");
  if (
    !data.uid ||
    !data.nonce ||
    !data.exp ||
    data.exp < Date.now() / 1000 ||
    !cookieNonce ||
    !verifier ||
    !safeEqual(data.nonce, cookieNonce)
  ) {
    throw new Error("The YouTube connection expired. Please try again.");
  }
  return { userId: data.uid, verifier };
}

export function oauthCookie(value: string, maxAge = COOKIE_TTL): string {
  return (
    COOKIE +
    "=" +
    value +
    "; Path=/api/integrations/youtube; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
    maxAge
  );
}

export function readOAuthCookie(request: Request): string | undefined {
  const raw = request.headers.get("cookie") ?? "";
  const entry = raw
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(COOKIE + "="));
  return entry?.slice(COOKIE.length + 1);
}

export function encryptCredentials(credentials: YouTubeCredentials): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(credentials), "utf8"),
    cipher.final(),
  ]);
  const payload = Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), encrypted]);
  return "\\x" + payload.toString("hex");
}

export function decryptCredentials(value: string | Uint8Array): YouTubeCredentials {
  const payload =
    typeof value === "string"
      ? Buffer.from(value.startsWith("\\x") ? value.slice(2) : value, "hex")
      : Buffer.from(value);
  if (payload.length < 30 || payload[0] !== 1) {
    throw new Error("Stored YouTube credentials are invalid.");
  }
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(), payload.subarray(1, 13));
  decipher.setAuthTag(payload.subarray(13, 29));
  const json = Buffer.concat([decipher.update(payload.subarray(29)), decipher.final()]).toString(
    "utf8",
  );
  return JSON.parse(json) as YouTubeCredentials;
}

export function createIntegrationAdmin() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) throw new Error("Integration storage is not configured.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function exchangeGoogleCode(code: string, verifier: string, origin: string) {
  const clientId = process.env["GOOGLE_CLIENT_ID"]?.trim();
  const clientSecret = process.env["GOOGLE_CLIENT_SECRET"]?.trim();
  if (!clientId || !clientSecret) throw new Error("Google OAuth is not configured yet.");
  const response = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: youtubeCallbackUrl(origin),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const result = (await response.json()) as Record<string, unknown>;
  if (
    !response.ok ||
    typeof result["access_token"] !== "string" ||
    typeof result["refresh_token"] !== "string" ||
    typeof result["expires_in"] !== "number"
  ) {
    console.error("Google OAuth token exchange failed", {
      status: response.status,
      error: result["error"],
    });
    throw new Error(
      "Google did not return a renewable YouTube connection. Please try connecting again.",
    );
  }
  const scope = typeof result["scope"] === "string" ? result["scope"] : "";
  if (!scope.split(" ").includes(YOUTUBE_SCOPE)) {
    throw new Error("YouTube read-only permission was not granted.");
  }
  return {
    access_token: result["access_token"],
    refresh_token: result["refresh_token"],
    expires_at: Date.now() + result["expires_in"] * 1000,
    token_type: typeof result["token_type"] === "string" ? result["token_type"] : "Bearer",
    scope,
  } satisfies YouTubeCredentials;
}

export async function revokeGoogleToken(token: string) {
  await fetch(GOOGLE_REVOKE, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(10_000),
  });
}
