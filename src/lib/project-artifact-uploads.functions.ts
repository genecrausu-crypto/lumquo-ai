import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { projectArtifactUploadDetails } from "@/lib/project-artifact-upload";

const PROJECT_ARTIFACT_BUCKET = "agent-project-artifacts";

export type PrepareProjectArtifactUploadResult =
  | { ok: true; path: string; token: string; mediaType: string; kind: "source" | "document" | "build" }
  | { ok: false; error: string };

/** Creates a short-lived private upload token after verifying the active project and file. */
export const prepareProjectArtifactUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) =>
    z.object({
      projectId: z.string().uuid(),
      fileName: z.string().trim().min(1).max(240),
      sizeBytes: z.number().int().positive().max(10 * 1024 * 1024),
    }).parse(input),
  )
  .handler(async ({ context, data }): Promise<PrepareProjectArtifactUploadResult> => {
    const details = projectArtifactUploadDetails(data.fileName, data.sizeBytes);
    if (!details.ok) return details;

    const { data: project, error: projectError } = await context.supabase
      .from("agent_projects")
      .select("id,status")
      .eq("id", data.projectId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (projectError || !project) {
      return { ok: false, error: "The selected project could not be found. Check that the workspace is enabled." };
    }
    if (project.status !== "active") {
      return { ok: false, error: "Archived projects are read-only. Restore the project before uploading files." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const path = `${context.userId}/${data.projectId}/${crypto.randomUUID()}.${details.extension}`;
    const { data: signed, error: signError } = await supabaseAdmin.storage
      .from(PROJECT_ARTIFACT_BUCKET)
      .createSignedUploadUrl(path);
    if (signError || !signed) {
      return { ok: false, error: "Private project uploads are not enabled on this deployment yet." };
    }

    return {
      ok: true,
      path,
      token: signed.token,
      mediaType: details.mediaType,
      kind: details.kind,
    };
  });

/** Removes an uploaded object if artifact registration failed and the user still owns it. */
export const discardProjectArtifactUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => z.object({ path: z.string().min(3).max(1000) }).parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    const parts = data.path.split("/");
    if (
      parts.length !== 3 ||
      parts[0] !== context.userId ||
      !/^[0-9a-f-]{36}$/i.test(parts[1] ?? "") ||
      !/^[0-9a-f-]{36}\.(txt|md|pdf|json|zip|csv|xml|html|css|js|ts|py|lua|luau|gd|cs)$/i.test(parts[2] ?? "")
    ) {
      return { ok: false };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: artifact, error: artifactError } = await supabaseAdmin
      .from("agent_artifacts")
      .select("id")
      .eq("user_id", context.userId)
      .eq("storage_path", data.path)
      .maybeSingle();
    if (artifact || (artifactError && artifactError.code !== "42P01" && artifactError.code !== "PGRST205")) {
      return { ok: false };
    }

    const { error } = await supabaseAdmin.storage.from(PROJECT_ARTIFACT_BUCKET).remove([data.path]);
    return { ok: !error };
  });
