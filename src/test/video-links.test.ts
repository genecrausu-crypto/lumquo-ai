import { describe, expect, it } from "vitest";
import { approvedVideoLink, scamVideoProblem, videoLinksIn } from "@/lib/video-links";

describe("trusted video links", () => {
  it("blocks obvious scam promotions even on approved platforms", () => {
    expect(scamVideoProblem("Guaranteed profit: double your money")).toMatch(/scams/);
    expect(scamVideoProblem("A documentary about ocean wildlife")).toBeNull();
  });
  it("accepts only canonical YouTube video identifiers", () => {
    expect(approvedVideoLink("https://youtu.be/cXqWcScqpqc?si=abc")).toEqual({site:"youtube",url:"https://www.youtube.com/watch?v=cXqWcScqpqc"});
    expect(approvedVideoLink("https://youtube.com/shorts/cXqWcScqpqc")?.site).toBe("youtube");
    expect(approvedVideoLink("https://youtube.com/redirect?q=https://evil.test")).toBeNull();
  });
  it("blocks adult, scam, impersonation and private-network URLs", () => {
    for (const url of ["https://adult.test/video", "https://scam.test/video", "https://youtube.com.evil.test/watch?v=cXqWcScqpqc", "https://youtube.com@evil.test/video", "http://youtube.com/watch?v=cXqWcScqpqc", "https://127.0.0.1/video", "https://youtube.com:4430/watch?v=cXqWcScqpqc"])
      expect(approvedVideoLink(url)).toBeNull();
  });
  it("approves Vimeo and full TikTok video paths, not arbitrary redirects", () => {
    expect(approvedVideoLink("https://player.vimeo.com/video/123456")?.url).toBe("https://vimeo.com/123456");
    expect(approvedVideoLink("https://www.tiktok.com/@science/video/123456")?.site).toBe("tiktok");
    expect(approvedVideoLink("https://vm.tiktok.com/random")).toBeNull();
  });
  it("allows one video per message and leaves ordinary text alone", () => {
    expect(videoLinksIn("Watch https://youtu.be/cXqWcScqpqc.").links).toHaveLength(1);
    expect(videoLinksIn("https://youtu.be/cXqWcScqpqc https://vimeo.com/123").error).toMatch(/one video/);
    expect(videoLinksIn("Explain ocean wildlife")).toEqual({links:[],error:null});
  });
});
