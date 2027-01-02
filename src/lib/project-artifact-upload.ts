export type ProjectArtifactUploadKind = "source" | "document" | "build";

export const PROJECT_ARTIFACT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const PROJECT_ARTIFACT_UPLOAD_ACCEPT =
  ".txt,.md,.pdf,.json,.zip,.csv,.xml,.html,.css,.js,.ts,.py,.lua,.luau,.gd,.cs";

const FILE_TYPES: Record<string, { mediaType: string; kind: ProjectArtifactUploadKind }> = {
  txt: { mediaType: "text/plain", kind: "document" },
  md: { mediaType: "text/markdown", kind: "document" },
  pdf: { mediaType: "application/pdf", kind: "document" },
  json: { mediaType: "application/json", kind: "source" },
  zip: { mediaType: "application/zip", kind: "build" },
  csv: { mediaType: "text/csv", kind: "document" },
  xml: { mediaType: "application/xml", kind: "source" },
  html: { mediaType: "text/html", kind: "source" },
  css: { mediaType: "text/css", kind: "source" },
  js: { mediaType: "text/javascript", kind: "source" },
  ts: { mediaType: "text/plain", kind: "source" },
  py: { mediaType: "text/x-python", kind: "source" },
  lua: { mediaType: "text/plain", kind: "source" },
  luau: { mediaType: "text/plain", kind: "source" },
  gd: { mediaType: "text/plain", kind: "source" },
  cs: { mediaType: "text/plain", kind: "source" },
};

export type ProjectArtifactUploadDetails =
  | { ok: true; extension: string; mediaType: string; kind: ProjectArtifactUploadKind }
  | { ok: false; error: string };

/** Only non-executable project source/document/build formats are accepted here. */
export function projectArtifactUploadDetails(
  fileName: string,
  sizeBytes: number,
): ProjectArtifactUploadDetails {
  if (
    !fileName ||
    fileName.length > 240 ||
    /[\\/\u0000-\u001f]/.test(fileName) ||
    fileName.startsWith(".")
  ) {
    return { ok: false, error: "That file name is not supported." };
  }

  const extension = fileName.split(".").pop()?.trim().toLowerCase() ?? "";
  const type = FILE_TYPES[extension];
  if (!type) {
    return {
      ok: false,
      error: "Upload a source file, document or ZIP build in one of the supported formats.",
    };
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "That file is empty or has an invalid size." };
  }
  if (sizeBytes > PROJECT_ARTIFACT_UPLOAD_MAX_BYTES) {
    return { ok: false, error: "Project files can be up to 10 MB each." };
  }
  return { ok: true, extension, mediaType: type.mediaType, kind: type.kind };
}
