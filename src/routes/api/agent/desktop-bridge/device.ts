import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { validateDesktopBridgeScenePlan } from "@/lib/desktop-bridge-scene-plan";
import { mapRobloxProjectSourceFile } from "@/lib/roblox-project-source";
import { createRobloxPlaytestReview } from "@/lib/roblox-playtest-review";
import { createRobloxRepairReviewPacket } from "@/lib/roblox-repair-review-packet";

const MAX_PLAN_BYTES = 256 * 1024;
const MAX_ROBLOX_LOG_BYTES = 24 * 1024;
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list_scene_plans") }),
  z.object({ action: z.literal("upload_scene_plan"), name: z.string().trim().min(1).max(240), plan: z.unknown() }),
  z.object({ action: z.literal("list_roblox_scripts") }),
  z.object({ action: z.literal("upload_roblox_script"), name: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9 _.-]+$/), script_class: z.enum(["Script", "LocalScript", "ModuleScript"]), target_service: z.enum(["ServerScriptService", "ServerStorage", "StarterPlayerScripts", "ReplicatedStorage"]), source: z.string().min(1).max(64 * 1024) }),
  z.object({ action: z.literal("upload_roblox_playtest_log"), name: z.string().trim().min(1).max(80).regex(/^Roblox Playtest Log [A-Za-z0-9 _:-]+$/), entries: z.array(z.object({ level: z.enum(["error", "warning"]), message: z.string().min(1).max(500).refine((value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) }).strict()).min(1).max(80) }),
]);
type DeviceIdentity = { device_id: string; user_id: string; project_id: string; label: string; scopes: string[]; expires_at: string };

async function readBoundedBody(request: Request, maximumBytes: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

async function authenticateDevice(request: Request) {
  const credential = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!credential) return null;
  const digest = createHash("sha256").update(credential, "utf8").digest("hex");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // The generated Database type predates the desktop-bridge tables and RPC. Keep this
  // narrowly scoped server-only adapter until Supabase types are regenerated.
  const admin = supabaseAdmin as unknown as SupabaseClient<any>;
  const { data, error } = await admin.rpc("authenticate_desktop_bridge_device", {
    p_credential_hash: `\\x${digest}`,
  });
  if (error || !Array.isArray(data) || data.length !== 1) return null;
  const device = data[0] as DeviceIdentity;
  if (!device?.device_id || !device.user_id || !device.project_id || !Array.isArray(device.scopes)) return null;
  return { supabaseAdmin: admin, device };
}

export const Route = createFileRoute("/api/agent/desktop-bridge/device")({
  server: { handlers: {
    POST: async ({ request }) => {
      const auth = await authenticateDevice(request);
      if (!auth) return Response.json({ error: "Invalid, expired, revoked, or unavailable device credential." }, { status: 401 });
      let rawBody: string | null;
      try { rawBody = await readBoundedBody(request, MAX_PLAN_BYTES + 16 * 1024); }
      catch { return Response.json({ error: "Invalid request body." }, { status: 400 }); }
      if (rawBody === null) return Response.json({ error: "Request is too large." }, { status: 413 });
      let body: unknown;
      try { body = JSON.parse(rawBody); } catch { return Response.json({ error: "Invalid JSON request." }, { status: 400 }); }
      const parsed = requestSchema.safeParse(body);
      if (!parsed.success) return Response.json({ error: "Invalid desktop bridge action." }, { status: 400 });

      if (parsed.data.action === "list_scene_plans") {
        if (!auth.device.scopes.includes("scene:read")) return Response.json({ error: "This device is not permitted to read scene plans." }, { status: 403 });
        const { data, error } = await auth.supabaseAdmin.from("agent_artifacts")
          .select("id,name,media_type,storage_path,version,checksum,created_at")
          .eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id)
          .contains("metadata", { asset_type: "scene_plan" }).order("created_at", { ascending: false }).limit(50);
        if (error) return Response.json({ error: "Scene plans could not be listed." }, { status: 503 });
        const artifacts = (data ?? []).filter((item, index, all) =>
          all.findIndex((candidate) => candidate.name === item.name) === index,
        );
        const paths = artifacts.flatMap((item) => item.storage_path ? [item.storage_path] : []);
        const signed = paths.length
          ? await auth.supabaseAdmin.storage.from("agent-project-artifacts").createSignedUrls(paths, 300)
          : { data: [], error: null };
        if (signed.error) return Response.json({ error: "Scene plan download links could not be created." }, { status: 503 });
        const urls = new Map((signed.data ?? []).map((item) => [item.path, item.signedUrl]));
        const { error: auditError } = await auth.supabaseAdmin.from("desktop_bridge_device_events").insert({
          user_id: auth.device.user_id, project_id: auth.device.project_id, device_id: auth.device.device_id,
          event_type: "scene_plan_sent", metadata: { artifact_count: artifacts.length },
        });
        if (auditError) return Response.json({ error: "Scene plan access could not be recorded safely." }, { status: 503 });
        return Response.json({
          project_id: auth.device.project_id,
          scene_plans: artifacts.map((item) => ({ id: item.id, name: item.name, media_type: item.media_type, version: item.version, checksum: item.checksum, created_at: item.created_at, download_url: item.storage_path ? urls.get(item.storage_path) ?? null : null })),
        }, { headers: { "Cache-Control": "no-store" } });
      }

      if (parsed.data.action === "list_roblox_scripts") {
        if (!auth.device.scopes.includes("artifact:read")) return Response.json({ error: "This device is not permitted to read Roblox scripts." }, { status: 403 });
        const { data, error } = await auth.supabaseAdmin.from("agent_artifacts")
          .select("id,name,media_type,storage_path,version,checksum,created_at,metadata")
          .eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id)
          .contains("metadata", { asset_type: "roblox_script" }).order("created_at", { ascending: false }).limit(50);
        if (error) return Response.json({ error: "Roblox scripts could not be listed." }, { status: 503 });
        const artifacts = (data ?? []).filter((item, index, all) =>
          all.findIndex((candidate) => candidate.name === item.name) === index,
        );
        const paths = artifacts.flatMap((item) => item.storage_path ? [item.storage_path] : []);
        const signed = paths.length
          ? await auth.supabaseAdmin.storage.from("agent-project-artifacts").createSignedUrls(paths, 300)
          : { data: [], error: null };
        if (signed.error) return Response.json({ error: "Roblox script download links could not be created." }, { status: 503 });
        const urls = new Map((signed.data ?? []).map((item) => [item.path, item.signedUrl]));
        const scripts: Array<{
          id: string;
          name: string;
          version: number;
          checksum: string | null;
          script_class: string;
          target_service: string;
          download_url?: string;
          source?: string;
          source_path?: string;
        }> = artifacts.flatMap((item) => {
          const metadata = item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)
            ? item.metadata as Record<string, unknown> : {};
          const scriptClass = metadata["script_class"];
          const targetService = metadata["target_service"];
          const downloadUrl = item.storage_path ? urls.get(item.storage_path) : null;
          if (!downloadUrl || !["Script", "LocalScript", "ModuleScript"].includes(String(scriptClass))
            || !["ServerScriptService", "ServerStorage", "StarterPlayerScripts", "ReplicatedStorage"].includes(String(targetService))) return [];
          return [{ id: item.id, name: item.name, version: item.version, checksum: item.checksum,
            script_class: String(scriptClass), target_service: String(targetService), download_url: downloadUrl }];
        });
        scripts.splice(6);
        const { data: projectFiles, error: projectFilesError } = await auth.supabaseAdmin.from("agent_project_files")
          .select("id,path,content,version,created_at")
          .eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id)
          .eq("is_current", true).like("path", "src/%.lua")
          .order("created_at", { ascending: false }).limit(50);
        if (projectFilesError) return Response.json({ error: "Roblox project source files could not be listed." }, { status: 503 });
        let sourceBytes = 0;
        for (const file of projectFiles ?? []) {
          const mapped = mapRobloxProjectSourceFile(file.path, file.content);
          if (!mapped) continue;
          const bytes = Buffer.byteLength(mapped.source, "utf8");
          if (sourceBytes + bytes > 192 * 1024) continue;
          scripts.push({
            id: file.id, name: mapped.name, version: file.version,
            checksum: mapped.checksum, script_class: mapped.script_class,
            target_service: mapped.target_service, source: mapped.source,
            source_path: mapped.source_path,
          });
          sourceBytes += bytes;
          if (scripts.length >= 12) break;
        }
        const { error: auditError } = await auth.supabaseAdmin.from("desktop_bridge_device_events").insert({
          user_id: auth.device.user_id, project_id: auth.device.project_id, device_id: auth.device.device_id,
          event_type: "artifact_downloaded", metadata: { asset_type: "roblox_script", artifact_count: scripts.length },
        });
        if (auditError) return Response.json({ error: "Roblox script access could not be recorded safely." }, { status: 503 });
        return Response.json({ project_id: auth.device.project_id, scripts }, { headers: { "Cache-Control": "no-store" } });
      }

      if (parsed.data.action === "upload_roblox_script") {
        if (!auth.device.scopes.includes("artifact:write")) return Response.json({ error: "This device is not permitted to upload Roblox scripts." }, { status: 403 });
        const { name, script_class, target_service, source } = parsed.data;
        const compatible = script_class === "Script"
          ? target_service === "ServerScriptService" || target_service === "ServerStorage"
          : script_class === "LocalScript"
            ? target_service === "StarterPlayerScripts"
            : target_service === "ReplicatedStorage" || target_service === "ServerStorage";
        if (!compatible || source.includes("\0") || Buffer.byteLength(source, "utf8") > 64 * 1024) {
          return Response.json({ error: "Roblox script class, destination, or source is not supported." }, { status: 400 });
        }
        const path = `${auth.device.user_id}/${auth.device.project_id}/roblox/${randomUUID()}.lua`;
        const checksum = createHash("sha256").update(source, "utf8").digest("hex");
        const { error: uploadError } = await auth.supabaseAdmin.storage.from("agent-project-artifacts")
          .upload(path, Buffer.from(source, "utf8"), { contentType: "text/plain", cacheControl: "0", upsert: false });
        if (uploadError) return Response.json({ error: "Roblox script upload failed." }, { status: 503 });
        let artifact: { id: string; name: string; version: number; created_at: string } | null = null;
        let artifactError: { code?: string } | null = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const { data: latest, error: latestError } = await auth.supabaseAdmin.from("agent_artifacts")
            .select("version").eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id)
            .eq("name", name).order("version", { ascending: false }).limit(1).maybeSingle();
          if (latestError) { artifactError = latestError; break; }
          const result = await auth.supabaseAdmin.from("agent_artifacts").insert({
            user_id: auth.device.user_id, project_id: auth.device.project_id, name,
            kind: "source", media_type: "text/plain", storage_path: path, version: (latest?.version ?? 0) + 1,
            checksum, created_by: "system",
            metadata: { asset_type: "roblox_script", script_class, target_service, source: "desktop_bridge", device_id: auth.device.device_id },
          }).select("id,name,version,created_at").single();
          if (!result.error && result.data) { artifact = result.data; artifactError = null; break; }
          artifactError = result.error;
          if (result.error?.code !== "23505") break;
        }
        if (artifactError || !artifact) {
          await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path]);
          return Response.json({ error: "Roblox script metadata could not be saved." }, { status: 503 });
        }
        const { error: auditError } = await auth.supabaseAdmin.from("desktop_bridge_device_events").insert({
          user_id: auth.device.user_id, project_id: auth.device.project_id, device_id: auth.device.device_id,
          event_type: "artifact_uploaded", metadata: { artifact_id: artifact.id, asset_type: "roblox_script", script_class, target_service, bytes: Buffer.byteLength(source, "utf8") },
        });
        if (auditError) {
          await auth.supabaseAdmin.from("agent_artifacts").delete().eq("id", artifact.id)
            .eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
          await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path]);
          return Response.json({ error: "Roblox script upload could not be recorded safely." }, { status: 503 });
        }
        return Response.json({ artifact }, { status: 201, headers: { "Cache-Control": "no-store" } });
      }

      if (parsed.data.action === "upload_roblox_playtest_log") {
        if (!auth.device.scopes.includes("artifact:write")) return Response.json({ error: "This device is not permitted to upload Roblox playtest logs." }, { status: 403 });
        const encoded = JSON.stringify({ schema_version: 1, entries: parsed.data.entries });
        const bytes = Buffer.byteLength(encoded, "utf8");
        if (bytes > MAX_ROBLOX_LOG_BYTES) return Response.json({ error: "Roblox playtest log exceeds 24 KB." }, { status: 413 });
        const path = auth.device.user_id + "/" + auth.device.project_id + "/roblox-playtest-logs/" + randomUUID() + ".json";
        const checksum = createHash("sha256").update(encoded, "utf8").digest("hex");
        const { error: uploadError } = await auth.supabaseAdmin.storage.from("agent-project-artifacts").upload(path, Buffer.from(encoded, "utf8"), { contentType: "application/json", cacheControl: "0", upsert: false });
        if (uploadError) return Response.json({ error: "Roblox playtest log upload failed." }, { status: 503 });
        let artifact: { id: string; name: string; version: number; created_at: string } | null = null;
        let artifactError: { code?: string } | null = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const { data: latest, error: latestError } = await auth.supabaseAdmin.from("agent_artifacts").select("version").eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id).eq("name", parsed.data.name).order("version", { ascending: false }).limit(1).maybeSingle();
          if (latestError) { artifactError = latestError; break; }
          const result = await auth.supabaseAdmin.from("agent_artifacts").insert({ user_id: auth.device.user_id, project_id: auth.device.project_id, name: parsed.data.name, kind: "document", media_type: "application/json", storage_path: path, version: (latest?.version ?? 0) + 1, checksum, created_by: "system", metadata: { asset_type: "roblox_playtest_log", schema_version: 1, source: "roblox_studio_plugin", device_id: auth.device.device_id, entry_count: parsed.data.entries.length, bytes } }).select("id,name,version,created_at").single();
          if (!result.error && result.data) { artifact = result.data; artifactError = null; break; }
          artifactError = result.error; if (result.error?.code !== "23505") break;
        }
        if (artifactError || !artifact) { await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path]); return Response.json({ error: "Roblox playtest log metadata could not be saved." }, { status: 503 }); }
        const { data: currentSourceFiles, error: sourceFilesError } = await auth.supabaseAdmin.from("agent_project_files")
          .select("id,path,content,version")
          .eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id)
          .eq("is_current", true).like("path", "src/%.lua").limit(100);
        if (sourceFilesError) {
          await auth.supabaseAdmin.from("agent_artifacts").delete().eq("id", artifact.id).eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
          await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path]);
          return Response.json({ error: "Current Roblox source revisions could not be checked for stack-trace references." }, { status: 503 });
        }
        const review = createRobloxPlaytestReview(parsed.data.entries, currentSourceFiles ?? []);
        const repairPacket = createRobloxRepairReviewPacket(review, artifact.id);
        const reviewEncoded = JSON.stringify(review);
        const reviewBytes = Buffer.byteLength(reviewEncoded, "utf8");
        const reviewName = parsed.data.name.replace("Roblox Playtest Log", "Roblox Playtest Review");
        const reviewPath = auth.device.user_id + "/" + auth.device.project_id + "/roblox-playtest-reviews/" + randomUUID() + ".json";
        const reviewChecksum = createHash("sha256").update(reviewEncoded, "utf8").digest("hex");
        const { error: reviewUploadError } = await auth.supabaseAdmin.storage.from("agent-project-artifacts").upload(reviewPath, Buffer.from(reviewEncoded, "utf8"), { contentType: "application/json", cacheControl: "0", upsert: false });
        if (reviewUploadError) {
          await auth.supabaseAdmin.from("agent_artifacts").delete().eq("id", artifact.id).eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
          await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path]);
          return Response.json({ error: "Roblox playtest review could not be stored." }, { status: 503 });
        }
        let reviewArtifact: { id: string; name: string; version: number; created_at: string } | null = null;
        let reviewArtifactError: { code?: string } | null = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const { data: latest, error: latestError } = await auth.supabaseAdmin.from("agent_artifacts").select("version").eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id).eq("name", reviewName).order("version", { ascending: false }).limit(1).maybeSingle();
          if (latestError) { reviewArtifactError = latestError; break; }
          const result = await auth.supabaseAdmin.from("agent_artifacts").insert({ user_id: auth.device.user_id, project_id: auth.device.project_id, name: reviewName, kind: "document", media_type: "application/json", storage_path: reviewPath, version: (latest?.version ?? 0) + 1, checksum: reviewChecksum, created_by: "system", metadata: { asset_type: "roblox_playtest_review", schema_version: 1, source: "deterministic_rules", source_log_artifact_id: artifact.id, error_count: review.error_count, warning_count: review.warning_count, diagnostic_count: review.diagnostics.length, source_reference_count: review.diagnostics.filter((item) => item.source_reference !== null).length, requires_human_review: true } }).select("id,name,version,created_at").single();
          if (!result.error && result.data) { reviewArtifact = result.data; reviewArtifactError = null; break; }
          reviewArtifactError = result.error; if (result.error?.code !== "23505") break;
        }
        if (reviewArtifactError || !reviewArtifact) {
          await auth.supabaseAdmin.from("agent_artifacts").delete().eq("id", artifact.id).eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
          await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path, reviewPath]);
          return Response.json({ error: "Roblox playtest review metadata could not be saved." }, { status: 503 });
        }
        let repairPacketArtifact: { id: string; name: string; version: number; created_at: string } | null = null;
        let repairPacketPath: string | null = null;
        if (repairPacket.linked_diagnostic_count > 0) {
          const packetName = parsed.data.name.replace("Roblox Playtest Log", "Roblox Repair Review Packet");
          repairPacketPath = auth.device.user_id + "/" + auth.device.project_id + "/roblox-repair-review-packets/" + randomUUID() + ".json";
          const packetEncoded = JSON.stringify(repairPacket);
          const packetChecksum = createHash("sha256").update(packetEncoded, "utf8").digest("hex");
          const { error: packetUploadError } = await auth.supabaseAdmin.storage.from("agent-project-artifacts").upload(repairPacketPath, Buffer.from(packetEncoded, "utf8"), { contentType: "application/json", cacheControl: "0", upsert: false });
          if (packetUploadError) {
            await auth.supabaseAdmin.from("agent_artifacts").delete().in("id", [artifact.id, reviewArtifact.id]).eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
            await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path, reviewPath]);
            return Response.json({ error: "Roblox repair review packet could not be stored." }, { status: 503 });
          }
          let packetArtifactError: { code?: string } | null = null;
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const { data: latest, error: latestError } = await auth.supabaseAdmin.from("agent_artifacts").select("version").eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id).eq("name", packetName).order("version", { ascending: false }).limit(1).maybeSingle();
            if (latestError) { packetArtifactError = latestError; break; }
            const result = await auth.supabaseAdmin.from("agent_artifacts").insert({
              user_id: auth.device.user_id, project_id: auth.device.project_id, name: packetName,
              kind: "document", media_type: "application/json", storage_path: repairPacketPath,
              version: (latest?.version ?? 0) + 1, checksum: packetChecksum, created_by: "system",
              metadata: { asset_type: "roblox_repair_review_packet", schema_version: 1, source_log_artifact_id: artifact.id, source_review_artifact_id: reviewArtifact.id, linked_diagnostic_count: repairPacket.linked_diagnostic_count, proposed_code_changes: 0, requires_owner_approval: true },
            }).select("id,name,version,created_at").single();
            if (!result.error && result.data) { repairPacketArtifact = result.data; packetArtifactError = null; break; }
            packetArtifactError = result.error;
            if (result.error?.code !== "23505") break;
          }
          if (packetArtifactError || !repairPacketArtifact) {
            await auth.supabaseAdmin.from("agent_artifacts").delete().in("id", [artifact.id, reviewArtifact.id]).eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
            await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path, reviewPath, repairPacketPath]);
            return Response.json({ error: "Roblox repair review packet metadata could not be saved." }, { status: 503 });
          }
        }
        const { error: auditError } = await auth.supabaseAdmin.from("desktop_bridge_device_events").insert({ user_id: auth.device.user_id, project_id: auth.device.project_id, device_id: auth.device.device_id, event_type: "artifact_uploaded", metadata: { artifact_id: artifact.id, review_artifact_id: reviewArtifact.id, repair_packet_artifact_id: repairPacketArtifact?.id ?? null, asset_type: "roblox_playtest_log", review_asset_type: "roblox_playtest_review", entry_count: parsed.data.entries.length, error_count: review.error_count, warning_count: review.warning_count, bytes, review_bytes: reviewBytes, repair_packet_diagnostic_count: repairPacket.linked_diagnostic_count } });
        if (auditError) {
          await auth.supabaseAdmin.from("agent_artifacts").delete().in("id", [artifact.id, reviewArtifact.id, ...(repairPacketArtifact ? [repairPacketArtifact.id] : [])]).eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
          await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path, reviewPath, ...(repairPacketPath ? [repairPacketPath] : [])]);
          return Response.json({ error: "Roblox playtest upload could not be recorded safely." }, { status: 503 });
        }
        return Response.json({ artifact, review: reviewArtifact, repair_packet: repairPacketArtifact, diagnostics: { errors: review.error_count, warnings: review.warning_count, count: review.diagnostics.length, linked_source_locations: repairPacket.linked_diagnostic_count } }, { status: 201, headers: { "Cache-Control": "no-store" } });
      }
      if (!auth.device.scopes.includes("scene:write")) return Response.json({ error: "This device is not permitted to upload scene plans." }, { status: 403 });
      let plan;
      try { plan = validateDesktopBridgeScenePlan(parsed.data.plan); }
      catch { return Response.json({ error: "Scene plan does not match the supported Blender schema." }, { status: 400 }); }
      const encoded = JSON.stringify(plan);
      const bytes = Buffer.byteLength(encoded, "utf8");
      if (bytes > MAX_PLAN_BYTES) return Response.json({ error: "Scene plan exceeds 256 KB." }, { status: 413 });

      const path = `${auth.device.user_id}/${auth.device.project_id}/desktop-bridge/${randomUUID()}.json`;
      const { error: uploadError } = await auth.supabaseAdmin.storage.from("agent-project-artifacts")
        .upload(path, Buffer.from(encoded, "utf8"), { contentType: "application/json", cacheControl: "0", upsert: false });
      if (uploadError) return Response.json({ error: "Scene plan upload failed." }, { status: 503 });

      let artifact: { id: string; name: string; version: number; created_at: string } | null = null;
      let artifactError: { code?: string } | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const { data: latest, error: latestError } = await auth.supabaseAdmin.from("agent_artifacts")
          .select("version").eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id)
          .eq("name", parsed.data.name).order("version", { ascending: false }).limit(1).maybeSingle();
        if (latestError) { artifactError = latestError; break; }
        const nextVersion = (latest?.version ?? 0) + 1;
        const result = await auth.supabaseAdmin.from("agent_artifacts").insert({
          user_id: auth.device.user_id, project_id: auth.device.project_id, name: parsed.data.name,
          kind: "document", media_type: "application/json", storage_path: path, version: nextVersion,
          checksum: createHash("sha256").update(encoded, "utf8").digest("hex"), created_by: "system",
          metadata: { asset_type: "scene_plan", schema_version: 1, source: "desktop_bridge", device_id: auth.device.device_id, object_count: plan.objects.length },
        }).select("id,name,version,created_at").single();
        if (!result.error && result.data) { artifact = result.data; artifactError = null; break; }
        artifactError = result.error;
        if (result.error?.code !== "23505") break;
      }
      if (artifactError || !artifact) {
        await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path]);
        return Response.json({ error: "Scene plan metadata could not be saved." }, { status: 503 });
      }
      const { error: auditError } = await auth.supabaseAdmin.from("desktop_bridge_device_events").insert({
        user_id: auth.device.user_id, project_id: auth.device.project_id, device_id: auth.device.device_id,
        event_type: "scene_plan_received", metadata: { artifact_id: artifact.id, object_count: plan.objects.length, bytes },
      });
      if (auditError) {
        await auth.supabaseAdmin.from("agent_artifacts").delete().eq("id", artifact.id)
          .eq("user_id", auth.device.user_id).eq("project_id", auth.device.project_id);
        await auth.supabaseAdmin.storage.from("agent-project-artifacts").remove([path]);
        return Response.json({ error: "Scene plan upload could not be recorded safely." }, { status: 503 });
      }
      return Response.json({ artifact }, { status: 201, headers: { "Cache-Control": "no-store" } });
    },
  }},
});
