import { Buffer } from "node:buffer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { editImageWithOpenRouter, OpenRouterError } from "@/lib/openrouter.server";

const validPng = "iVBORw0KGgo="; // PNG file signature for adapter contract tests.

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["OPENROUTER_API_KEY"];
  delete process.env["OPENROUTER_IMAGE_MODEL"];
});

function configureImageProvider() {
  process.env["OPENROUTER_API_KEY"] = "test-key";
  process.env["OPENROUTER_IMAGE_MODEL"] = "test/image-editor";
}

function imageBlob(type: string): Blob {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const blob = new Blob([bytes], { type });
  // JSDOM's Blob omits arrayBuffer(); the real server-side Node Blob supports it.
  Object.defineProperty(blob, "arrayBuffer", {
    configurable: true,
    value: async () => bytes.slice().buffer,
  });
  return blob;
}

describe("OpenRouter photo-editing adapter", () => {
  it("sends one supplied reference image and explicitly requests PNG output", async () => {
    configureImageProvider();
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ data: [{ b64_json: validPng }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await editImageWithOpenRouter({
      image: imageBlob("image/jpeg"),
      prompt: "Make the photo brighter.",
      signal: new AbortController().signal,
    });

    expect([...result]).toEqual([...Buffer.from(validPng, "base64")]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://openrouter.ai/api/v1/images");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer test-key");
    const request = JSON.parse(init.body as string);
    expect(request).toMatchObject({
      model: "test/image-editor",
      prompt: "Make the photo brighter.",
      output_format: "png",
      response_format: "b64_json",
      n: 1,
    });
    expect(request.input_references).toEqual([
      {
        type: "image_url",
        image_url: { url: "data:image/jpeg;base64,/9j/2Q==" },
      },
    ]);
  });

  it("fails closed when the image model is not configured", async () => {
    process.env["OPENROUTER_API_KEY"] = "test-key";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      editImageWithOpenRouter({ image: imageBlob("image/png"), prompt: "Edit" }),
    ).rejects.toMatchObject({ name: "OpenRouterError", code: "configuration" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects non-image source files without making a provider request", async () => {
    configureImageProvider();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      editImageWithOpenRouter({
        image: new Blob(["not an image"], { type: "text/plain" }),
        prompt: "Edit",
      }),
    ).rejects.toMatchObject({ name: "OpenRouterError", code: "provider_error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects provider output that is not a PNG before it can be saved as one", async () => {
    configureImageProvider();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ data: [{ b64_json: Buffer.from("not a PNG").toString("base64") }] }),
      ),
    );

    await expect(
      editImageWithOpenRouter({ image: imageBlob("image/png"), prompt: "Edit" }),
    ).rejects.toMatchObject({
      name: "OpenRouterError",
      code: "provider_error",
      message: "The edited photo was not returned as a valid PNG image.",
    });
  });

  it("preserves provider payment errors without attempting a paid fallback", async () => {
    configureImageProvider();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ error: { message: "Payment required" } }, { status: 402 }),
      ),
    );

    await expect(
      editImageWithOpenRouter({ image: imageBlob("image/png"), prompt: "Edit" }),
    ).rejects.toMatchObject({
      name: "OpenRouterError",
      code: "payment_required",
      status: 402,
    } satisfies Partial<OpenRouterError>);
  });
});
