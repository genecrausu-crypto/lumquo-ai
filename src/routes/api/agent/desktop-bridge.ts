import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  createDesktopBridgeSecret,
  hashDesktopBridgeSecret,
  validateDesktopBridgeScopes,
} from "@/lib/desktop-bridge-credentials.server";

const requestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_challenge"),
    project_id: z.string().uuid(),
    device_label: z.string().trim().min(1).max(80),
    scopes: z.array(z.string()).min(1).max(4),
  }),
  z.object({
    action: z.literal("approve_pairing"),
    challenge: z.string().min(40).max(128),
    scopes: z.array(z.string()).min(1).max(4),
    confirmed: z.literal(true),
  }),
  z.object({
    action: z.literal("list_devices"),
    project_id: z.string().uuid(),
  }),
  z.object({
    action: z.literal("revoke_device"),
    device_id: z.string().uuid(),
    confirmed: z.literal(true),
  }),
]);

async function getUserClient(request: Request) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!url || !key || !token || token.split(".").length !== 3) return null;
  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || typeof data?.claims?.sub !== "string") return null;
  return supabase;
}

export const Route = createFileRoute("/api/agent/desktop-bridge")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const supabase = await getUserClient(request);
        if (!supabase) return Response.json({ error: "Please sign in again." }, { status: 401 });
        let body: unknown;
        try { body = await request.json(); } catch {
          return Response.json({ error: "Invalid request body." }, { status: 400 });
        }
        const parsed = requestSchema.safeParse(body);
        if (!parsed.success) return Response.json({ error: "Invalid desktop bridge request." }, { status: 400 });
        const action = parsed.data;

        if (action.action === "create_challenge") {
          if (!validateDesktopBridgeScopes(action.scopes))
            return Response.json({ error: "Choose only supported, unique permissions." }, { status: 400 });
          const challenge = createDesktopBridgeSecret();
          const { data, error } = await supabase.rpc("create_desktop_bridge_pairing_challenge" as never, {
            p_project_id: action.project_id,
            p_challenge_hash: hashDesktopBridgeSecret(challenge),
            p_device_label: action.device_label,
            p_requested_scopes: action.scopes,
          } as never);
          if (error) {
            const status = error.message.includes("RATE_LIMITED") ? 429
              : error.message.includes("PROJECT_NOT_FOUND") ? 404 : 400;
            return Response.json({ error: status === 429
              ? "Too many pending pairing requests. Wait for one to expire."
              : "The pairing request could not be created." }, { status });
          }
          return Response.json({
            challenge,
            project_id: action.project_id,
            device_label: action.device_label,
            scopes: action.scopes,
            expires_in_seconds: 600,
            note: "Display this code only to the intended desktop companion. It is valid once for ten minutes.",
          }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "approve_pairing") {
          if (!validateDesktopBridgeScopes(action.scopes))
            return Response.json({ error: "Choose only supported, unique permissions." }, { status: 400 });
          const credential = createDesktopBridgeSecret();
          const { data, error } = await supabase.rpc("approve_desktop_bridge_pairing" as never, {
            p_challenge_hash: hashDesktopBridgeSecret(action.challenge),
            p_credential_hash: hashDesktopBridgeSecret(credential),
            p_approved_scopes: action.scopes,
            p_device_expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          } as never);
          if (error) {
            const status = error.message.includes("PROJECT_NOT_FOUND") ? 404
              : error.message.includes("SCOPE_ESCALATION") ? 403 : 409;
            return Response.json({ error: status === 403
              ? "The approved permissions exceed the original request."
              : "The pairing code is invalid, expired, already used, or the project is no longer active." }, { status });
          }
          const device = Array.isArray(data) ? data[0] : data;
          if (!device) return Response.json({ error: "Pairing did not return a device record." }, { status: 500 });
          return Response.json({
            device,
            credential,
            warning: "Copy this credential into the companion's operating-system secure store now. It will not be shown again.",
          }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }

        if (action.action === "list_devices") {
          const { data, error } = await supabase.rpc("list_desktop_bridge_devices" as never, {
            p_project_id: action.project_id,
          } as never);
          if (error) return Response.json({ error: "Device access is not available on this deployment yet." }, { status: 503 });
          return Response.json({ devices: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
        }

        const { data, error } = await supabase.rpc("revoke_desktop_bridge_device" as never, {
          p_device_id: action.device_id,
        } as never);
        if (error) return Response.json({ error: "That device could not be revoked." }, { status: 404 });
        return Response.json({ revoked: data === true }, { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
