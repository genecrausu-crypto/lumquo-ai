import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import {
  createIntegrationAdmin,
  decryptCredentials,
  revokeGoogleToken,
} from "@/lib/youtube-oauth.server";

export const Route = createFileRoute("/api/integrations/youtube/disconnect")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = process.env["SUPABASE_URL"];
        const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
        const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
        if (!url || !key || !token || token.split(".").length !== 3) {
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        }
        const auth = createClient(url, key, {
          global: { headers: { Authorization: "Bearer " + token } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data, error: authError } = await auth.auth.getClaims(token);
        const userId = data?.claims?.sub;
        if (authError || typeof userId !== "string") {
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        }

        const admin = createIntegrationAdmin();
        const { data: rows, error } = await admin
          .from("integration_connections")
          .select("id,encrypted_credentials")
          .eq("user_id", userId)
          .eq("provider", "youtube")
          .eq("status", "connected");
        if (error) {
          return Response.json(
            { error: "The connection could not be removed." },
            { status: 500 },
          );
        }

        for (const row of rows ?? []) {
          try {
            if (row.encrypted_credentials) {
              const credentials = decryptCredentials(row.encrypted_credentials);
              await revokeGoogleToken(credentials.refresh_token);
            }
          } catch (revokeError) {
            console.error("YouTube token revocation failed", revokeError);
          }

          const { error: updateError } = await admin
            .from("integration_connections")
            .update({
              status: "disconnected",
              encrypted_credentials: null,
              credential_key_version: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", row.id)
            .eq("user_id", userId);
          if (updateError) {
            return Response.json(
              { error: "The connection could not be removed." },
              { status: 500 },
            );
          }
        }
        return Response.json({ success: true });
      },
    },
  },
});
