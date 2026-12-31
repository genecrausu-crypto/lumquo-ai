import { describe, expect, it, vi } from "vitest";
import {
  generatePollinationsClassicImage,
  PollinationsImageError,
} from "@/lib/pollinations-image.server";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43]);

describe("Pollinations Classic image generation boundary", () => {
  it("requests only the fixed no-key image endpoint and accepts a valid JPEG", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } }),
    );
    const result = await generatePollinationsClassicImage({
      prompt: "A cinematic city at sunrise",
      seed: 12,
      fetcher,
    });
    expect(Array.from(result)).toEqual(Array.from(jpeg));
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, options] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://image.pollinations.ai/prompt/A%20cinematic%20city%20at%20sunrise?width=768&height=768&seed=12&safe=true&private=true",
    );
    expect(options?.headers).toEqual({ Accept: "image/jpeg" });
  });

  it("surfaces the public per-IP cooldown without attempting another provider", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: "FREE_LIMIT" }), {
        status: 402,
        headers: { "content-type": "application/json", "retry-after": "45" },
      }),
    );
    await expect(generatePollinationsClassicImage({
      prompt: "A safe image",
      seed: 1,
      fetcher,
    })).rejects.toMatchObject({ code: "rate_limited", status: 402 });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("rejects unexpected content and invalid JPEG bytes", async () => {
    const htmlFetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("<html>not an image</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    await expect(generatePollinationsClassicImage({
      prompt: "A safe image",
      seed: 1,
      fetcher: htmlFetcher,
    })).rejects.toBeInstanceOf(PollinationsImageError);

    const badImageFetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );
    await expect(generatePollinationsClassicImage({
      prompt: "A safe image",
      seed: 1,
      fetcher: badImageFetcher,
    })).rejects.toMatchObject({ code: "provider_error" });
  });

  it("rejects oversized image responses before reading their body", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(jpeg, {
        status: 200,
        headers: { "content-type": "image/jpeg", "content-length": String(20 * 1024 * 1024 + 1) },
      }),
    );
    await expect(generatePollinationsClassicImage({
      prompt: "A safe image",
      seed: 1,
      fetcher,
    })).rejects.toMatchObject({ code: "provider_error" });
  });
});
