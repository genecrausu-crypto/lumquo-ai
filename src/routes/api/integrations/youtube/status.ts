import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { createIntegrationAdmin } from "@/lib/youtube-oauth.server";

export const Route = createFileRoute("/api/integrations/youtube/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = process.env["SUPABASE_URL"];
        const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
        const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
        if (!url || !key || !token || token.split(".").length !== 3)
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        const auth = createClient(url, key, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data, error: authError } = await auth.auth.getClaims(token);
        const userId = data?.claims?.sub;
        if (authError || typeof userId !== "string")
          return Response.json({ error: "Please sign in again." }, { status: 401 });
        const admin = createIntegrationAdmin();
        const { data: rows, error } = await admin.from("integration_connections")
          .select("id,status,account_label,connected_at")
          .eq("user_id", userId).eq("provider", "youtube")
          .eq("status", "connected").order("connected_at", { ascending: false });
        if (error) return Response.json({ error: "Connection status is unavailable." }, { status: 500 });
        return Response.json({ connections: rows ?? [] }, { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
