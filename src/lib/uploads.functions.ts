import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getAccess } from "@/lib/access.server";
import {
  uploadAllowance,
  uploadFileProblem,
  uploadKindFor,
  UPLOAD_WINDOW_DAYS,
  type UploadStatus,
} from "@/lib/upload-rules";
import {
  freeUploadsUsed,
  requestFingerprint,
  signedUploadUrls,
  UPLOAD_BUCKET,
  uploadStatus,
} from "@/lib/uploads.server";

export const getUploadStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UploadStatus> => {
    const access = await getAccess(context.supabase, context.userId);
    return uploadStatus(context.userId, access, await requestFingerprint());
  });

export type PrepareUploadResult =
  | { ok: true; id: string; path: string; token: string }
  | { ok: false; error: string; upgrade?: true };

/** Reserves one upload against the allowance and returns a one-time upload link. */
export const prepareUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        name: z.string().trim().min(1).max(200),
        mediaType: z.string().max(100),
        sizeBytes: z.number().int().nonnegative(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<PrepareUploadResult> => {
    const { supabase, userId } = context;
    const problem = uploadFileProblem(data.mediaType, data.sizeBytes);
    const kind = uploadKindFor(data.mediaType);
    if (problem || !kind) return { ok: false, error: problem ?? "That file can’t be attached." };

    const access = await getAccess(supabase, userId);
    const allowance = uploadAllowance(access.plan, access.isOwner);
    const fingerprint = await requestFingerprint();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const id = crypto.randomUUID();
    const extension = data.mediaType.split("/")[1]?.replace("quicktime", "mov") ?? "bin";
    const path = `${userId}/${id}.${extension}`;

    const { error: saveError } = await supabaseAdmin.from("chat_uploads").insert({
      id,
      user_id: userId,
      kind,
      name: data.name,
      media_type: data.mediaType,
      size_bytes: data.sizeBytes,
      storage_path: path,
      plan: access.isOwner ? "owner" : access.plan,
      device_id: fingerprint.deviceId,
      network_hash: fingerprint.networkHash,
    });
    if (saveError) return { ok: false, error: "The file couldn’t be attached. Please try again." };

    const release = () => supabaseAdmin.from("chat_uploads").delete().eq("id", id);
    // Counted after reserving, so two uploads started together cannot both slip past the limit.
    if (allowance !== null) {
      let used: number;
      try {
        used = await freeUploadsUsed(userId, kind, fingerprint);
      } catch {
        await release();
        return { ok: false, error: "Your upload allowance could not be checked." };
      }
      if (used > allowance) {
        await release();
        return {
          ok: false,
          upgrade: true,
          error: `You’ve used your ${allowance} free ${kind} uploads for these ${UPLOAD_WINDOW_DAYS} days. Premium uploads are unlimited.`,
        };
      }
    }

    const { data: signed, error: signError } = await supabaseAdmin.storage
      .from(UPLOAD_BUCKET)
      .createSignedUploadUrl(path);
    if (signError || !signed) {
      await release();
      return { ok: false, error: "The file couldn’t be attached. Please try again." };
    }
    return { ok: true, id, path, token: signed.token };
  });

/** Removes a file that was attached but never sent; sent files stay counted. */
export const discardUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("chat_uploads")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .is("thread_id", null)
      .select("storage_path")
      .maybeSingle();
    if (row) await supabaseAdmin.storage.from(UPLOAD_BUCKET).remove([row.storage_path]);
    return { ok: Boolean(row) };
  });

/** Viewing links for the person's own sent files. */
export const getUploadUrls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ids: z.array(z.string().uuid()).max(200) }).parse(input))
  .handler(async ({ context, data }): Promise<Record<string, string>> => {
    if (!data.ids.length) return {};
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("chat_uploads")
      .select("id,storage_path")
      .eq("user_id", context.userId)
      .in("id", data.ids);
    const urls = await signedUploadUrls(
      (rows ?? []).map((row) => row.storage_path),
      2 * 60 * 60,
    );
    const result: Record<string, string> = {};
    for (const row of rows ?? []) {
      const url = urls.get(row.storage_path);
      if (url) result[row.id] = url;
    }
    return result;
  });
