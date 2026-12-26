import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { getAccess } from "@/lib/access.server";
import { generateImageWithCloudflare, generateImageWithOpenRouter, OpenRouterError } from "@/lib/openrouter.server";
import { uploadAllowance, UPLOAD_WINDOW_DAYS } from "@/lib/upload-rules";
import { fingerprintFromHeaders, freeUploadsUsed, UPLOAD_BUCKET } from "@/lib/uploads.server";

const requestSchema = z.object({
  prompt: z.string().trim().min(3).max(1600),
  confirmed: z.literal(true),
  threadId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  taskId: z.string().uuid().optional(),
  artifactName: z.string().trim().min(1).max(240).optional(),
  sceneIndex: z.number().int().positive().max(100).optional(),
}).refine((value) => !value.taskId || Boolean(value.projectId));

function createUserClient(request: Request) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!url || !key || !token || token.split(".").length !== 3) return null;
  const supabase = createClient<Database>(url, key, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const headers = new Headers(input instanceof Request ? input.headers : undefined);
        if (init?.headers) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
        if (headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  return { supabase, token };
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

const BLOCKED_IMAGE_PROMPT = /\b(nud(?:e|ity)|naked|nsfw|porn\w*|sex(?:ual\w*|ting)?|erotic\w*|xxx|fetish\w*|hentai|deepfake|nonconsensual|revenge porn|gore|beheading|dismember\w*|torture|suicide|self-harm|fake (?:id|passport|license|bank statement)|forged? (?:document|signature)|phishing|scam)\b/i;

export const Route = createFileRoute("/api/mcp/images/create")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = createUserClient(request);
        if (!auth) return json({ error: "Please sign in again." }, 401);
        const { supabase } = auth;
        const { data: claims, error: authError } = await supabase.auth.getClaims(auth.token);
        const userId = claims?.claims.sub;
        if (authError || !userId) return json({ error: "Please sign in again." }, 401);

        let input: z.infer<typeof requestSchema>;
        try {
          input = requestSchema.parse(await request.json());
        } catch {
          return json({ error: "Provide an image prompt and explicit confirmation." }, 400);
        }
        if (BLOCKED_IMAGE_PROMPT.test(input.prompt.normalize("NFKC")))
          return json({ error: "Lumquo can’t create that type of image." }, 400);
        if (input.threadId) {
          const { data: thread, error: threadError } = await supabase.from("threads")
            .select("id,title").eq("id", input.threadId).eq("user_id", userId).maybeSingle();
          if (threadError || !thread) return json({ error: "This conversation could not be found." }, 404);
        }
        if (input.projectId) {
          const { data: project, error: projectError } = await supabase.from("agent_projects")
            .select("id,status").eq("id", input.projectId).maybeSingle();
          if (projectError || !project) return json({ error: "This project could not be found." }, 404);
          if (project.status !== "active") return json({ error: "Archived projects are read-only. Restore this project before generating images." }, 409);
          if (input.taskId) {
            const { data: task, error: taskError } = await supabase.from("agent_tasks")
              .select("id,project_id").eq("id", input.taskId).maybeSingle();
            if (taskError || !task || task.project_id !== input.projectId)
              return json({ error: "This task does not belong to the selected project." }, 400);
          }
        }

        const access = await getAccess(supabase, userId);
        const allowance = uploadAllowance(access.plan, access.isOwner);
        const fingerprint = await fingerprintFromHeaders((name) => request.headers.get(name));
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const id = crypto.randomUUID();
        const useCloudflare = Boolean(process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim() && process.env["CLOUDFLARE_API_TOKEN"]?.trim());
        if (input.threadId && !useCloudflare) return json({ error: "Cloudflare image generation is not configured yet. No paid fallback was used." }, 503);
        const extension = useCloudflare ? "jpg" : "png";
        const mediaType = useCloudflare ? "image/jpeg" : "image/png";
        const fileName = `lumquo-generated-image.${extension}`;
        const path = `${userId}/${id}.${extension}`;
        const plan = access.isOwner ? "owner" : access.plan;
        let artifactId: string | null = null;

        // Reserve an image slot before calling the provider to prevent parallel requests
        // from exceeding the account's normal photo allowance.
        const { error: reserveError } = await supabaseAdmin.from("chat_uploads").insert({
          id,
          user_id: userId,
          kind: "photo",
          name: fileName,
          media_type: mediaType,
          size_bytes: 0,
          storage_path: path,
          ...(input.threadId ? { thread_id: input.threadId } : {}),
          plan,
          device_id: fingerprint.deviceId,
          network_hash: fingerprint.networkHash,
        });
        if (reserveError) return json({ error: "Your image allowance could not be reserved." }, 500);

        const releaseReservation = async () => {
          if (artifactId) {
            await supabaseAdmin.from("agent_artifacts").delete().eq("id", artifactId).eq("user_id", userId);
          }
          await supabaseAdmin.from("chat_uploads").delete().eq("id", id).eq("user_id", userId);
          await supabaseAdmin.storage.from(UPLOAD_BUCKET).remove([path]);
        };

        if (input.projectId) {
          const artifactName = input.artifactName ?? fileName;
          const { data: latest, error: versionError } = await supabaseAdmin.from("agent_artifacts")
            .select("version").eq("project_id", input.projectId).eq("name", artifactName)
            .order("version", { ascending: false }).limit(1);
          if (versionError) {
            await releaseReservation();
            return json({ error: "Project artifact version could not be checked. No image was generated." }, 503);
          }
          const version = (latest?.[0]?.version ?? 0) + 1;
          const { data: artifact, error: artifactError } = await supabaseAdmin.from("agent_artifacts")
            .insert({
              project_id: input.projectId,
              task_id: input.taskId ?? null,
              user_id: userId,
              name: artifactName,
              kind: "image",
              media_type: mediaType,
              storage_path: path,
              version,
              created_by: "system",
              metadata: {
                status: "generating",
                ...(input.sceneIndex ? { scene_index: input.sceneIndex } : {}),
                provider: useCloudflare ? "cloudflare-workers-ai-flux-schnell" : "openrouter",
              },
            })
            .select("id").single();
          if (artifactError || !artifact) {
            await releaseReservation();
            return json({ error: "Project artifact storage is unavailable. No image was generated." }, 503);
          }
          artifactId = artifact.id;
        }

        if (allowance !== null) {
          let used = 0;
          try {
            if (access.plan === "standard") {
              used = await freeUploadsUsed(userId, "photo", fingerprint);
            } else {
              const since = new Date(Date.now() - UPLOAD_WINDOW_DAYS * 86_400_000).toISOString();
              const { count, error } = await supabaseAdmin.from("chat_uploads")
                .select("id", { count: "exact", head: true })
                .eq("user_id", userId).eq("kind", "photo").eq("plan", access.plan)
                .gte("created_at", since);
              if (error) throw error;
              used = count ?? 0;
            }
          } catch {
            await releaseReservation();
            return json({ error: "Your image allowance could not be checked." }, 500);
          }
          if (used > allowance) {
            await releaseReservation();
            return json({
              error: `You’ve used your ${allowance} photo generations/uploads for this ${UPLOAD_WINDOW_DAYS}-day window.`,
              code: "photo_limit",
              plan: access.plan,
              allowance,
            }, 429);
          }
        }

        try {
          const generateImage = useCloudflare ? generateImageWithCloudflare : generateImageWithOpenRouter;
          const bytes = await generateImage({
            // Keep policy wording out of the provider prompt: FLUX can misread negated safety terms as NSFW content.
            prompt: input.prompt,
            signal: request.signal,
          });
          const { error: uploadError } = await supabaseAdmin.storage.from(UPLOAD_BUCKET)
            .upload(path, bytes, { contentType: mediaType, upsert: false });
          if (uploadError) throw new Error("The generated image could not be saved.");
          const { error: updateError } = await supabaseAdmin.from("chat_uploads")
            .update({ size_bytes: bytes.byteLength })
            .eq("id", id).eq("user_id", userId);
          if (updateError) throw new Error("The generated image record could not be updated.");
          let artifactWarning: string | null = null;
          if (artifactId) {
            const { error: artifactUpdateError } = await supabaseAdmin.from("agent_artifacts")
              .update({
                metadata: {
                  status: "ready",
                  prompt: input.prompt,
                  ...(input.sceneIndex ? { scene_index: input.sceneIndex } : {}),
                  provider: useCloudflare ? "cloudflare-workers-ai-flux-schnell" : "openrouter",
                },
              })
              .eq("id", artifactId).eq("user_id", userId);
            // Do not discard a successfully generated image or refund its allowance
            // merely because the secondary project-metadata update failed.
            if (artifactUpdateError) artifactWarning = "Image generated, but project metadata could not be refreshed.";
          }
          const { data: signed, error: signError } = await supabaseAdmin.storage.from(UPLOAD_BUCKET)
            .createSignedUrl(path, 60 * 60 * 2);
          if (signError || !signed?.signedUrl) throw new Error("The generated image could not be opened.");
          if (input.threadId) {
            const { error: userMessageError } = await supabase.from("messages").insert({
              thread_id: input.threadId,
              user_id: userId,
              role: "user",
              parts: [{ type: "text", text: input.prompt }],
            });
            if (userMessageError) throw new Error("The image prompt could not be saved to this conversation.");
            const { error: assistantMessageError } = await supabase.from("messages").insert({
              thread_id: input.threadId,
              user_id: userId,
              role: "assistant",
              parts: [
                { type: "text", text: "", modelId: "lumquo-image" },
                {
                  type: "file",
                  uploadId: id,
                  kind: "photo",
                  name: fileName,
                  mediaType,
                },
              ],
            });
            if (assistantMessageError) throw new Error("The generated image could not be added to this conversation.");
            await supabase.from("threads").update({ updated_at: new Date().toISOString() })
              .eq("id", input.threadId).eq("user_id", userId);
          }
          return json({
            success: true,
            image: {
              id,
              name: fileName,
              media_type: mediaType,
              size_bytes: bytes.byteLength,
              url: signed.signedUrl,
              expires_in_seconds: 7200,
              ...(artifactId ? { artifact_id: artifactId } : {}),
            },
            ...(artifactWarning ? { warning: artifactWarning } : {}),
            plan: access.plan,
            allowance: allowance === null ? "unlimited" : allowance,
            provider: useCloudflare ? "cloudflare-workers-ai-flux-schnell" : "openrouter",
            message: "The image was generated and saved to the authenticated Lumquo account. It used the normal photo allowance.",
          }, 201);
        } catch (error) {
          await releaseReservation();
          if (error instanceof OpenRouterError) {
            const status = error.code === "rate_limited" ? 429 : error.code === "payment_required" ? 402 : 502;
            return json({ error: error.message, code: error.code }, status);
          }
          return json({ error: error instanceof Error ? error.message : "Image generation failed." }, 502);
        }
      },
    },
  },
});
