import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { createOAuthStart, oauthCookie } from "@/lib/youtube-oauth.server";

export const Route = createFileRoute("/api/integrations/youtube/start")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const clientId = process.env["GOOGLE_CLIENT_ID"]?.trim();
        if (!clientId || !process.env["GOOGLE_CLIENT_SECRET"]?.trim() ||
            !process.env["INTEGRATION_TOKEN_ENCRYPTION_KEY"]?.trim()) {
          return Response.json({ error: "YouTube connection is not configured yet." }, { status: 503 });
        }
        const url = process.env["SUPABASE_URL"];
        const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
        const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
        if (!url || !key || !token || token.split(".").length !== 3) {
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        }
        const supabase = createClient(url, key, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data, error } = await supabase.auth.getClaims(token);
        const userId = data?.claims?.sub;
        if (error || typeof userId !== "string") {
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        }
        try {
          const start = createOAuthStart(userId, new URL(request.url).origin);
          return Response.json(
            { url: start.url },
            { headers: { "Set-Cookie": oauthCookie(start.cookie), "Cache-Control": "no-store" } },
          );
        } catch {
          return Response.json({ error: "YouTube connection could not be started." }, { status: 503 });
        }
      },
    },
  },
});
