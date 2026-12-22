import { describe, expect, it } from "vitest";
import { canEditSavedPhoto, editedPhotoParts, isOwnedPhotoPath, photoEditProblem } from "@/lib/photo-edits";

describe("chat photo editing", () => {
  it("requires instructions and exactly one available photo", () => {
    expect(photoEditProblem("", 1)).toMatch(/Describe/);
    expect(photoEditProblem("Make it brighter", 0)).toMatch(/Attach/);
    expect(photoEditProblem("Make it brighter", 2)).toMatch(/one photo/);
    expect(photoEditProblem("Make it brighter", 1)).toBeNull();
  });
  it("does not let an edited result bypass the original photo allowance", () => {
    expect(canEditSavedPhoto("photo1", new Set())).toBe(false);
    expect(canEditSavedPhoto("photo1", new Set(["photo1"]))).toBe(true);
  });
  it("accepts only the caller's own conversation output path", () => {
    const path = "owner/thread/12345678-1234-1234-1234-123456789abc.png";
    expect(isOwnedPhotoPath(path, "owner", "thread")).toBe(true);
    expect(isOwnedPhotoPath(path, "other", "thread")).toBe(false);
    expect(isOwnedPhotoPath(path, "owner", "other")).toBe(false);
    expect(isOwnedPhotoPath("owner/thread/../secret.png", "owner", "thread")).toBe(false);
  });
  it("ignores invalid saved photo parts", () => {
    expect(editedPhotoParts([{ type: "edited-photo", path: "x" }])).toEqual([]);
  });
});