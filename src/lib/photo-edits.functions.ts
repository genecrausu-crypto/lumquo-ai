import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { EDITED_PHOTO_BUCKET, editedPhotoParts, isOwnedPhotoPath } from "@/lib/photo-edits";

/** Sign only an edited output saved in the caller's own conversation. */
export const getEditedPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    threadId: z.string().uuid(), messageId: z.string().uuid(),
  }).parse(input))
  .handler(async ({ context, data }): Promise<{ url: string; name: string }> => {
    const { data: message, error } = await context.supabase.from("messages")
      .select("parts").eq("id", data.messageId).eq("thread_id", data.threadId)
      .eq("user_id", context.userId).eq("role", "assistant").single();
    const photo = editedPhotoParts(message?.parts)[0];
    if (error || !photo || !isOwnedPhotoPath(photo.path, context.userId, data.threadId))
      throw new Error("This edited photo is not available.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error: signError } = await supabaseAdmin.storage
      .from(EDITED_PHOTO_BUCKET).createSignedUrl(photo.path, 15 * 60);
    if (signError || !signed) throw new Error("This edited photo could not be opened.");
    const publicBase: unknown = import.meta.env["VITE_SUPABASE_URL"];
    const url = new URL(signed.signedUrl);
    return { name: photo.name, url: typeof publicBase === "string" && publicBase
      ? `${publicBase.replace(/\/+$/, "")}${url.pathname}${url.search}` : signed.signedUrl };
  });