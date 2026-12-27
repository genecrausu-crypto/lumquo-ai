import type { PlanId } from "@/lib/plans";

export type UploadKind = "photo" | "video";

/** Free plan: this many photos and this many videos per window, counted separately. */
export const FREE_UPLOADS_PER_WINDOW = 8;
export const UPLOAD_WINDOW_DAYS = 3;
export const UPLOAD_WINDOW_MS = UPLOAD_WINDOW_DAYS * 86_400_000;
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;

export const UPLOAD_TYPES: Record<UploadKind, { mediaTypes: string[]; maxBytes: number }> = {
  photo: {
    mediaTypes: ["image/png", "image/jpeg", "image/webp", "image/gif"],
    maxBytes: 10 * 1024 * 1024,
  },
  video: {
    mediaTypes: ["video/mp4", "video/webm", "video/quicktime"],
    maxBytes: 50 * 1024 * 1024,
  },
};
export const UPLOAD_ACCEPT = [
  ...UPLOAD_TYPES.photo.mediaTypes,
  ...UPLOAD_TYPES.video.mediaTypes,
].join(",");

export function uploadKindFor(mediaType: string): UploadKind | null {
  if (UPLOAD_TYPES.photo.mediaTypes.includes(mediaType)) return "photo";
  if (UPLOAD_TYPES.video.mediaTypes.includes(mediaType)) return "video";
  return null;
}

/** What is wrong with a file before it is uploaded, or null when it can be attached. */
export function uploadFileProblem(mediaType: string, sizeBytes: number): string | null {
  const kind = uploadKindFor(mediaType);
  if (!kind) return "Lumquo accepts photos (PNG, JPG, WebP, GIF) and videos (MP4, WebM, MOV).";
  if (sizeBytes <= 0) return "That file is empty.";
  if (sizeBytes > UPLOAD_TYPES[kind].maxBytes)
    return kind === "photo" ? "Photos can be up to 10 MB." : "Videos can be up to 50 MB.";
  return null;
}

/** Uploads allowed per window for each kind; null means unlimited (owner and Pro). */
export function uploadAllowance(plan: PlanId, isOwner: boolean): number | null {
  if (isOwner || plan === "premium") return null;
  return plan === "plus" ? FREE_UPLOADS_PER_WINDOW * 3 : FREE_UPLOADS_PER_WINDOW;
}

export function uploadsLeft(allowance: number | null, used: number): number | null {
  return allowance === null ? null : Math.max(0, allowance - used);
}

/**
 * Files from earlier messages are only shown to the AI again while the person still has
 * uploads of that kind left, so a used-up allowance cannot be stretched with follow-ups.
 */
export function canRevisitUploads(left: number | null) {
  return left === null || left > 0;
}

export type UploadStatus = {
  unlimited: boolean;
  photosLeft: number | null;
  videosLeft: number | null;
};
