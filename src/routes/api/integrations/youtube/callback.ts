import { createFileRoute } from "@tanstack/react-router";
import {
  createIntegrationAdmin,
  encryptCredentials,
  exchangeGoogleCode,
  oauthCookie,
  readOAuthCookie,
  verifyOAuthState,
} from "@/lib/youtube-oauth.server";

function finish(origin: string, result: "connected" | "error") {
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL("/integrations?youtube=" + result, origin).toString(),
      "Set-Cookie": oauthCookie("", 0),
      "Cache-Control": "no-store",
    },
  });
}

export const Route = createFileRoute("/api/integrations/youtube/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const origin = new URL(request.url).origin;
        try {
          const params = new URL(request.url).searchParams;
          if (params.has("error")) return finish(origin, "error");
          const code = params.get("code");
          const state = params.get("state");
          if (!code || !state) return finish(origin, "error");

          const { userId, verifier } = verifyOAuthState(state, readOAuthCookie(request));
          const credentials = await exchangeGoogleCode(code, verifier, origin);
          const channelResponse = await fetch(
            "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
            {
              headers: { Authorization: "Bearer " + credentials.access_token },
              signal: AbortSignal.timeout(12_000),
            },
          );
          if (!channelResponse.ok) {
            throw new Error("Could not read the authorized YouTube channel.");
          }
          const channelData = (await channelResponse.json()) as {
            items?: Array<{ id?: string; snippet?: { title?: string } }>;
          };
          const channel = channelData.items?.[0];
          if (!channel?.id) {
            throw new Error("No YouTube channel was found for this Google account.");
          }

          const admin = createIntegrationAdmin();
          const { error } = await admin
            .from("integration_connections")
            .upsert(
              {
                user_id: userId,
                provider: "youtube",
                status: "connected",
                account_label: channel.snippet?.title ?? "YouTube channel",
                external_account_id: channel.id,
                scopes: credentials.scope.split(" "),
                encrypted_credentials: encryptCredentials(credentials),
                credential_key_version: 1,
                metadata: { channel_id: channel.id },
                connected_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
              { onConflict: "user_id,provider,external_account_id" },
            );
          if (error) throw error;
          return finish(origin, "connected");
        } catch (error) {
          console.error("YouTube OAuth callback failed", error);
          return finish(origin, "error");
        }
      },
    },
  },
});
