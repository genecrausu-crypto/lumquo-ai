import { createClient } from "@supabase/supabase-js";
import {
  createIntegrationAdmin,
  decryptCredentials,
  encryptCredentials,
  type YouTubeCredentials,
} from "@/lib/youtube-oauth.server";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_BASE = "https://www.googleapis.com/youtube/v3/";

export type YouTubeConnectionContext = {
  userId: string;
  accessToken: string;
};

export async function getYouTubeConnection(request: Request) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!url || !key || !token || token.split(".").length !== 3) {
    throw new Response("Please sign in again.", { status: 401 });
  }
  const auth = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await auth.auth.getClaims(token);
  const userId = data?.claims?.sub;
  if (error || typeof userId !== "string") {
    throw new Response("Please sign in again.", { status: 401 });
  }

  const admin = createIntegrationAdmin();
  const { data: row, error: rowError } = await admin
    .from("integration_connections")
    .select("id,encrypted_credentials")
    .eq("user_id", userId)
    .eq("provider", "youtube")
    .eq("status", "connected")
    .order("connected_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (rowError) throw new Error("YouTube connection could not be loaded.");
  if (!row?.encrypted_credentials) {
    throw new Response("Connect your YouTube account first.", { status: 409 });
  }

  let credentials = decryptCredentials(row.encrypted_credentials);
  if (credentials.expires_at <= Date.now() + 60_000) {
    credentials = await refreshYouTubeCredentials(credentials);
    const { error: updateError } = await admin
      .from("integration_connections")
      .update({
        encrypted_credentials: encryptCredentials(credentials),
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("user_id", userId);
    if (updateError) throw new Error("Your YouTube session could not be renewed.");
  }
  return { userId, credentials };
}

async function refreshYouTubeCredentials(current: YouTubeCredentials): Promise<YouTubeCredentials> {
  const clientId = process.env["GOOGLE_CLIENT_ID"]?.trim();
  const clientSecret = process.env["GOOGLE_CLIENT_SECRET"]?.trim();
  if (!clientId || !clientSecret) throw new Error("Google OAuth is not configured.");
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: current.refresh_token,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const result = (await response.json()) as Record<string, unknown>;
  if (!response.ok || typeof result["access_token"] !== "string") {
    console.error("YouTube token refresh failed", {
      status: response.status,
      error: result["error"],
    });
    throw new Response("Your YouTube session expired. Disconnect and reconnect YouTube.", {
      status: 401,
    });
  }
  const expiresIn = typeof result["expires_in"] === "number" ? result["expires_in"] : 3600;
  return {
    ...current,
    access_token: result["access_token"],
    expires_at: Date.now() + expiresIn * 1000,
    token_type: typeof result["token_type"] === "string" ? result["token_type"] : current.token_type,
    scope: typeof result["scope"] === "string" ? result["scope"] : current.scope,
  };
}

export async function youtubeApi<T>(
  credentials: YouTubeCredentials,
  resource: "search" | "channels" | "videos",
  params: Record<string, string>,
): Promise<T> {
  const url = new URL(resource, API_BASE);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${credentials.access_token}` },
    signal: AbortSignal.timeout(12_000),
  });
  const result = (await response.json().catch(() => ({}))) as {
    error?: { message?: string; errors?: Array<{ reason?: string }> };
  } & T;
  if (!response.ok) {
    const reason = result["error"]?.errors?.[0]?.reason;
    console.error("YouTube Data API request failed", {
      resource,
      status: response.status,
      reason,
    });
    if (response.status === 401)
      throw new Response("YouTube authorization expired. Please reconnect your account.", {
        status: 401,
      });
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded")
      throw new Response("YouTube search quota has been reached. Try again tomorrow.", {
        status: 429,
      });
    throw new Response("YouTube could not complete that request. Please try again.", {
      status: response.status >= 500 ? 502 : 400,
    });
  }
  return result;
}
