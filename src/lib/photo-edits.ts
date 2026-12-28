import { z } from "zod";

export const EDITED_PHOTO_PREFIX = "edited:";
export const EDITED_PHOTO_BUCKET = "edited-photos";
/** Paid image-edit requests stay off until the owner explicitly approves the provider and cost. */
export const PHOTO_EDITING_ENABLED = false;
export const editedPhotoSchema = z.object({
  type: z.literal("edited-photo"),
  path: z.string(),
  sourceUploadId: z.string().uuid(),
  name: z.literal("lumquo-edited-photo.png"),
});
export type EditedPhotoPart = z.infer<typeof editedPhotoSchema>;

export function editedPhotoParts(parts: unknown): EditedPhotoPart[] {
  if (!Array.isArray(parts)) return [];
  return parts.flatMap((part: unknown) => {
    const parsed = editedPhotoSchema.safeParse(part);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Outputs never grant a fresh upload allowance; the original must still be accessible. */
export function canEditSavedPhoto(sourceUploadId: string, reopened: Set<string>) {
  return reopened.has(sourceUploadId);
}

export function photoEditProblem(text: string, photoCount: number): string | null {
  if (!text.trim()) return "Describe what you want to change in the photo.";
  if (photoCount === 0) return "Attach a photo first, or use a photo still available in this conversation.";
  if (photoCount > 1) return "Edit one photo at a time. Attach just the photo you want to change.";
  return null;
}

export function isOwnedPhotoPath(path: string, userId: string, threadId: string) {
  const prefix = `${userId}/${threadId}/`;
  return path.startsWith(prefix) && /^[\da-f-]{36}\.png$/.test(path.slice(prefix.length));
}