import { describe, expect, it } from "vitest";
import { pickRevisitable } from "@/lib/chat-attachments";
import {
  FREE_UPLOADS_PER_WINDOW,
  UPLOAD_WINDOW_DAYS,
  uploadAllowance,
  uploadFileProblem,
  uploadsLeft,
} from "@/lib/upload-rules";

describe("chat upload rules", () => {
  it("gives Free 8 and Plus 24 photos and videos every 3 days", () => {
    expect(FREE_UPLOADS_PER_WINDOW).toBe(8);
    expect(UPLOAD_WINDOW_DAYS).toBe(3);
    expect(uploadAllowance("standard", false)).toBe(8);
    expect(uploadAllowance("plus", false)).toBe(24);
    expect(uploadsLeft(8, 3)).toBe(5);
    expect(uploadsLeft(8, 11)).toBe(0);
  });
  it("gives Pro and the owner unlimited uploads", () => {
    expect(uploadAllowance("premium", false)).toBeNull();
    expect(uploadAllowance("standard", true)).toBeNull();
    expect(uploadsLeft(null, 500)).toBeNull();
  });
  it("accepts photos and videos only", () => {
    expect(uploadFileProblem("image/jpeg", 1000)).toBeNull();
    expect(uploadFileProblem("video/mp4", 1000)).toBeNull();
    expect(uploadFileProblem("application/pdf", 1000)).not.toBeNull();
  });
  it("stops reopening earlier files once that kind of upload is used up", () => {
    const files = [
      { id: "p1", kind: "photo" as const },
      { id: "v1", kind: "video" as const },
    ];
    expect([...pickRevisitable(files, { photo: 0, video: 3 })]).toEqual(["v1"]);
    expect(pickRevisitable(files, { photo: 0, video: 0 }).size).toBe(0);
    expect(pickRevisitable(files, { photo: null, video: null }).size).toBe(2);
  });
});
