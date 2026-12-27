import { canRevisitUploads, type UploadKind } from "@/lib/upload-rules";

/** How a sent file is stored inside a saved message. */
export type StoredFilePart = {
  type: "file";
  uploadId: string;
  kind: UploadKind;
  name: string;
  mediaType: string;
};

/** Files from earlier messages shown to the AI again are capped to keep replies affordable. */
export const MAX_REVISITED = { photo: 6, video: 2 } as const;

export function storedFileParts(parts: unknown): StoredFilePart[] {
  if (!Array.isArray(parts)) return [];
  const files: StoredFilePart[] = [];
  for (const part of parts as unknown[]) {
    if (typeof part !== "object" || part === null) continue;
    const value = part as Record<string, unknown>;
    const { uploadId, kind, name, mediaType } = value;
    if (
      value["type"] === "file" &&
      typeof uploadId === "string" &&
      (kind === "photo" || kind === "video") &&
      typeof name === "string" &&
      typeof mediaType === "string"
    )
      files.push({ type: "file", uploadId, kind, name, mediaType });
  }
  return files;
}

/**
 * Chooses which earlier files the AI may open again. Given newest first; a kind whose
 * allowance is used up is never reopened, so follow-ups cannot stretch the limit.
 */
export function pickRevisitable<T extends { id: string; kind: UploadKind }>(
  newestFirst: T[],
  left: { photo: number | null; video: number | null },
): Set<string> {
  const taken = { photo: 0, video: 0 };
  const allowed = new Set<string>();
  for (const file of newestFirst) {
    if (!canRevisitUploads(left[file.kind]) || taken[file.kind] >= MAX_REVISITED[file.kind])
      continue;
    taken[file.kind] += 1;
    allowed.add(file.id);
  }
  return allowed;
}
