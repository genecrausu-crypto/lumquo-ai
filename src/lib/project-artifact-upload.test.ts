import { describe, expect, it } from "vitest";
import {
  PROJECT_ARTIFACT_UPLOAD_MAX_BYTES,
  projectArtifactUploadDetails,
} from "@/lib/project-artifact-upload";

describe("private project artifact uploads", () => {
  it("classifies source, document and build files without accepting media uploads", () => {
    expect(projectArtifactUploadDetails("movement.luau", 120)).toMatchObject({
      ok: true,
      mediaType: "text/plain",
      kind: "source",
    });
    expect(projectArtifactUploadDetails("design.pdf", 120)).toMatchObject({
      ok: true,
      mediaType: "application/pdf",
      kind: "document",
    });
    expect(projectArtifactUploadDetails("game-build.zip", 120)).toMatchObject({
      ok: true,
      mediaType: "application/zip",
      kind: "build",
    });
    expect(projectArtifactUploadDetails("thumbnail.png", 120).ok).toBe(false);
    expect(projectArtifactUploadDetails("clip.mp4", 120).ok).toBe(false);
  });

  it("rejects empty, oversized and unsafe filenames", () => {
    expect(projectArtifactUploadDetails("readme.md", 0).ok).toBe(false);
    expect(projectArtifactUploadDetails(
      "readme.md",
      PROJECT_ARTIFACT_UPLOAD_MAX_BYTES + 1,
    )).toMatchObject({ ok: false });
    expect(projectArtifactUploadDetails("../script.lua", 100).ok).toBe(false);
    expect(projectArtifactUploadDetails("bad.exe", 100).ok).toBe(false);
    expect(projectArtifactUploadDetails(".env", 100).ok).toBe(false);
  });
});
