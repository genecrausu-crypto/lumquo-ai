import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error } = await supabaseAdmin
            .from("threads")
            .select("id", { count: "exact", head: true });
          if (error) throw error;

          return Response.json(
            { status: "ok", checks: { database: "ok" } },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch {
          return Response.json(
            { status: "degraded", checks: { database: "unavailable" } },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
